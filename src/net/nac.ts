/* 802.1X / MAB with RADIUS (v45). Per switch port with `authentication port-control auto` (ifaces[p].auth):
   - methods in order (default dot1x then MAB): 802.1X needs `dot1x system-auth-control`, `aaa new-model`, an
     `aaa authentication dot1x` list with a RADIUS group and an endpoint supplicant (net.host.dot1x); no supplicant → EAPOL
     timeout → next method; MAB sends the endpoint MAC as the identity.
   - RADIUS: each server in turn must be reachable from the switch (real UDP 1812 exchange through the simulated network),
     run a RADIUS service, list the switch as a client with the same shared key (a wrong key = silently discarded, like a
     dead server). Access-Accept may carry a VLAN (Tunnel-Private-Group-ID, applied with `aaa authorization network`).
   - Outcomes: authorized (assigned or configured VLAN), auth-fail VLAN on reject, critical VLAN when every server is dead,
     guest VLAN when the endpoint never spoke EAPOL, otherwise unauthorized — the port then drops everything but EAPOL.
   Pure: the engine supplies reachability and endpoint lookup and applies the outcome to the forwarding plane. */
import type {Board,Device} from '../board.ts';

export type AuthCfg={control?:'auto'|'force-authorized'|'force-unauthorized';dot1x?:boolean;mab?:boolean;hostMode?:string;order?:('dot1x'|'mab')[];guestVlan?:number;failVlan?:number;/** Access-Rejects before the auth-fail VLAN (`authentication event retry N`, default 3) */failRetry?:number;criticalVlan?:number;/** `dot1x timeout tx-period N` (default 30 s): the EAPOL wait before MAB is (max-reauth-req 2 + 1) × tx-period (citation A053, Cisco) */txPeriod?:number};
export type AuthStatus='authorized'|'unauthorized'|'guest'|'auth-fail'|'critical'|'force-authorized'|'disabled';
export type AuthSession={port:string;mac:string;user?:string;method:'dot1x'|'mab'|'none';status:AuthStatus;vlan?:number;server?:string;reason:string;/** failed attempts before the auth-fail VLAN */attempts?:number;
 /** machine-readable cause for diagnose */cause?:'no-endpoint'|'no-supplicant'|'system-auth-off'|'no-aaa-method'|'radius-unreachable'|'radius-key'|'radius-no-service'|'bad-credentials'|'unknown-user'|'mab-unknown'|'force-unauthorized'|'no-method';
 /** per-server attempts (why each failed) */tries?:{server:string;ip:string;ok:boolean;why?:string}[]};
type Srv={name:string;ip:string;key:string};
type RadiusDb={clients:{ip:string;key:string}[];users:{user:string;password:string;vlan?:number}[];mab:{mac:string;vlan?:number}[]};
export const authOf=(d:Device,p:string)=>((d.net?.ifaces?.[p] as {auth?:AuthCfg}|undefined)?.auth);
export const hasAuthPorts=(b:Board)=>b.devices.some(d=>Object.values(d.net?.ifaces??{}).some(f=>{const a=(f as {auth?:AuthCfg}).auth;return !!a&&a.control!==undefined&&a.control!=='force-authorized';}));
const normMac=(m:string)=>m.toLowerCase().replace(/[^0-9a-f]/g,'');
export function radiusServersOf(d:Device):Srv[]{const n=d.net as {radius?:{servers?:Srv[]};aaa?:{radius?:Srv[]}}|undefined;
 /* one `radius server NAME` block is one server: a later definition with the same name (typed at the CLI) replaces the earlier one in place */
 const out:Srv[]=[];for(const s of [...(n?.radius?.servers??[]),...(n?.aaa?.radius??[])]){if(!s||!s.ip)continue;const i=s.name?out.findIndex(x=>x.name===s.name):-1;if(i>=0)out[i]={...out[i],...s};else out.push(s);}return out;}
/** what a RADIUS server device holds: `services.radius` (v45) or the older `services.aaa` (RADIUS enabled) */
export function radiusDbOf(d:Device):RadiusDb|undefined{const s=d.net?.services as {radius?:Partial<RadiusDb>;aaa?:{enabled?:boolean;radius?:boolean;clients?:{ip:string;key:string}[];users?:{name:string;password:string;vlan?:number}[];mab?:{mac:string;vlan?:number}[]}}|undefined;
 if(s?.radius)return {clients:s.radius.clients??[],users:s.radius.users??[],mab:s.radius.mab??[]};
 if(s?.aaa?.enabled&&s.aaa.radius!==false)return {clients:s.aaa.clients??[],users:(s.aaa.users??[]).map(u=>({user:u.name,password:u.password,...(u.vlan!==undefined?{vlan:u.vlan}:{})})),mab:(s.aaa.mab??[]).map(m=>({mac:m.mac,...(m.vlan!==undefined?{vlan:m.vlan}:{})}))};return undefined;}
export type NacEnv={/** switch → server address: real UDP 1812 request/response; ok or why it failed */reach:(sw:Device,ip:string)=>{ok:boolean;why?:string;src?:string};
 /** device that owns an address (the RADIUS server) */owner:(ip:string)=>Device|undefined;
 /** the endpoint plugged into a switch port, and its MAC */endpoint:(sw:Device,port:string)=>{dev:Device;mac:string}|undefined;
 /** the access VLAN configured on the port */accessVlan:(sw:Device,port:string)=>number|undefined};

export function computeNac(b:Board,env:NacEnv):Map<string,AuthSession[]>{const out=new Map<string,AuthSession[]>();
 for(const sw of b.devices){const ports=Object.keys(sw.net?.ifaces??{}).filter(p=>{const a=authOf(sw,p);return !!a&&a.control!==undefined;});if(!ports.length)continue;
  const n=sw.net as {aaa?:{newModel?:boolean;dot1x?:string[]};dot1xSystemAuth?:boolean}|undefined;const servers=radiusServersOf(sw);
  const sysAuth=!!n?.dot1xSystemAuth;const aaaOk=!!n?.aaa?.newModel&&(n?.aaa?.dot1x??[]).some(m=>/^group /.test(m));const authz=!!(sw.net as {aaa?:{authz?:unknown}}|undefined)?.aaa?.authz;
  const L:AuthSession[]=[];
  /** one RADIUS transaction: first live server answers (Accept with VLAN / Reject); all dead → critical */
  const ask=(id:{user?:string;password?:string;mac?:string}):{res:'accept'|'reject'|'dead';vlan?:number;server?:string;why:string;tries:NonNullable<AuthSession['tries']>;cause?:AuthSession['cause']}=>{const tries:NonNullable<AuthSession['tries']>=[];let lastCause:AuthSession['cause']='radius-unreachable';
   for(const s of servers){const r=env.reach(sw,s.ip);if(!r.ok){tries.push({server:s.name,ip:s.ip,ok:false,why:`unreachable — ${r.why??'no reply'}`});continue;}
    const dev=env.owner(s.ip);const db=dev?radiusDbOf(dev):undefined;if(!db){tries.push({server:s.name,ip:s.ip,ok:false,why:`${dev?.name??s.ip} runs no RADIUS service (UDP 1812 port unreachable)`});lastCause='radius-no-service';continue;}
    const cl=db.clients.find(c=>c.ip===r.src)??db.clients.find(c=>c.ip==='0.0.0.0'||c.ip==='any');if(!cl){tries.push({server:s.name,ip:s.ip,ok:false,why:`${dev!.name} has no RADIUS client entry for ${sw.name} (${r.src}) — request discarded`});lastCause='radius-key';continue;}
    /* wrong shared secret (A057): an EAP request carries a Message-Authenticator the server cannot verify → silently discarded (the
       switch then treats the server as dead); a MAB / PAP request has none, so the server decrypts a garbled password → Access-Reject */
    if(cl.key!==s.key){if(id.mac!==undefined){tries.push({server:s.name,ip:s.ip,ok:false,why:'shared secret mismatch — answered with Access-Reject (the MAB password decrypts to garbage)'});return {res:'reject',server:s.name,why:`Access-Reject from ${dev!.name}: shared secret mismatch between ${sw.name} and ${dev!.name} (the MAB request has no Message-Authenticator, so its PAP password decrypts to garbage)`,tries,cause:'radius-key'};}
     tries.push({server:s.name,ip:s.ip,ok:false,why:`shared secret mismatch between ${sw.name} and ${dev!.name} — the server silently discards the EAP request (bad Message-Authenticator)`});lastCause='radius-key';continue;}
    tries.push({server:s.name,ip:s.ip,ok:true});
    if(id.mac!==undefined){const e=db.mab.find(m=>normMac(m.mac)===normMac(id.mac!))??db.users.find(u=>normMac(u.user)===normMac(id.mac!)&&normMac(u.user).length===12);
     return e?{res:'accept',vlan:e.vlan,server:s.name,why:`Access-Accept from ${dev!.name}`,tries}:{res:'reject',server:s.name,why:`Access-Reject from ${dev!.name}: MAC ${id.mac} is not in the MAB database`,tries,cause:'mab-unknown'};}
    const u=db.users.find(x=>x.user===id.user);if(!u)return {res:'reject',server:s.name,why:`Access-Reject from ${dev!.name}: unknown user ${id.user}`,tries,cause:'unknown-user'};
    if(u.password!==id.password)return {res:'reject',server:s.name,why:`Access-Reject from ${dev!.name}: wrong password for ${id.user}`,tries,cause:'bad-credentials'};
    return {res:'accept',vlan:u.vlan,server:s.name,why:`Access-Accept from ${dev!.name}`,tries};}
   return {res:'dead',why:servers.length?`no RADIUS server answered (${tries.map(t=>`${t.server}: ${t.why}`).join('; ')})`:'no RADIUS server configured',tries,cause:servers.length?lastCause:'radius-unreachable'};};
  for(const p of ports){const a=authOf(sw,p)!;const ep=env.endpoint(sw,p);const base={port:p,mac:ep?.mac??''};
   if(a.control==='force-authorized'){L.push({...base,method:'none',status:'force-authorized',vlan:env.accessVlan(sw,p),reason:'port-control force-authorized'});continue;}
   if(a.control==='force-unauthorized'){L.push({...base,method:'none',status:'unauthorized',reason:'port-control force-unauthorized',cause:'force-unauthorized'});continue;}
   if(!ep){L.push({...base,method:'none',status:'unauthorized',reason:'no endpoint connected',cause:'no-endpoint'});continue;}
   const order=a.order?.length?a.order:['dot1x','mab'];const notes:string[]=[];let done:AuthSession|undefined;let spokeEapol=false;let deadSeen:ReturnType<typeof ask>|undefined;
   for(const m of order){
    if(m==='dot1x'){if(a.dot1x===false)continue;if(!sysAuth){notes.push('802.1X is globally off (dot1x system-auth-control)');continue;}
     const supp=(ep.dev.net?.host as {dot1x?:{user:string;password:string;eap?:string}}|undefined)?.dot1x;if(!supp){notes.push(`${ep.dev.name} has no 802.1X supplicant — EAPOL timed out (3 × ${a.txPeriod??30} s)`);continue;}
     spokeEapol=true;if(!aaaOk){done={...base,method:'dot1x',user:supp.user,status:'unauthorized',reason:'no AAA method for 802.1X (aaa new-model + aaa authentication dot1x default group radius)',cause:'no-aaa-method'};break;}
     const r=ask({user:supp.user,password:supp.password});
     if(r.res==='accept'){done={...base,method:'dot1x',user:supp.user,status:'authorized',vlan:(authz?r.vlan:undefined)??env.accessVlan(sw,p),server:r.server,reason:`${r.why}${r.vlan!==undefined?authz?` — VLAN ${r.vlan} assigned`:` (VLAN ${r.vlan} ignored: no aaa authorization network)`:''}`,tries:r.tries};break;}
     /* the supplicant retries; the restricted VLAN applies after `authentication event retry N` attempts (default 3, range 1-3; A055) */
     const att=Math.max(1,Math.min(3,a.failRetry??3));
     if(r.res==='reject'){done=a.failVlan!==undefined?{...base,method:'dot1x',user:supp.user,status:'auth-fail',vlan:a.failVlan,server:r.server,attempts:att,reason:`${r.why} — ${att} failed attempt${att>1?'s':''} (authentication event retry ${att}), then the auth-fail VLAN ${a.failVlan}`,cause:r.cause,tries:r.tries}:{...base,method:'dot1x',user:supp.user,status:'unauthorized',server:r.server,reason:r.why,cause:r.cause,tries:r.tries};break;}
     deadSeen=r;break;}
    if(m==='mab'){if(!a.mab)continue;if(!aaaOk&&!(sw.net as {aaa?:{newModel?:boolean}}|undefined)?.aaa?.newModel){notes.push('MAB needs aaa new-model');continue;}
     const r=ask({mac:ep.mac});
     if(r.res==='accept'){done={...base,method:'mab',status:'authorized',vlan:(authz?r.vlan:undefined)??env.accessVlan(sw,p),server:r.server,reason:`MAB ${r.why}${r.vlan!==undefined&&authz?` — VLAN ${r.vlan} assigned`:''}`,tries:r.tries};break;}
     if(r.res==='reject'){notes.push(r.why);if(!done)done={...base,method:'mab',status:'unauthorized',server:r.server,reason:r.why,cause:r.cause,tries:r.tries};continue;}
     deadSeen=r;break;}}
   if(done&&done.status!=='unauthorized'){L.push(done);continue;}
   if(deadSeen){L.push(a.criticalVlan!==undefined?{...base,method:spokeEapol?'dot1x':'mab',status:'critical',vlan:a.criticalVlan,reason:`${deadSeen.why} — critical VLAN ${a.criticalVlan}`,cause:deadSeen.cause,tries:deadSeen.tries}:{...base,method:spokeEapol?'dot1x':'mab',status:'unauthorized',reason:deadSeen.why,cause:deadSeen.cause,tries:deadSeen.tries});continue;}
   /* MAB rejected because of a wrong shared secret (A057): the port stays unauthorized — the guest VLAN is not an outage fallback
      and the auth-fail VLAN is for rejected 802.1X supplicants */
   if(done&&done.method==='mab'&&done.status==='unauthorized'&&done.cause==='radius-key'){L.push(done);continue;} /* an unknown MAC still falls back to the guest VLAN when one is configured (Cisco MAB guide) */
   if(!spokeEapol&&a.guestVlan!==undefined){L.push({...base,method:'none',status:'guest',vlan:a.guestVlan,reason:`${notes.join('; ')||'no EAPOL from the endpoint'} — guest VLAN ${a.guestVlan}`,...(done?.cause?{cause:done.cause}:{})});continue;}
   L.push(done??{...base,method:'none',status:'unauthorized',reason:notes.join('; ')||'no authentication method enabled on the port',cause:notes.some(x=>/supplicant/.test(x))?'no-supplicant':notes.some(x=>/system-auth/.test(x))?'system-auth-off':'no-method'});}
  out.set(sw.id,L);}
 return out;}
/** The forwarding-plane effect: authorized/guest/fail/critical ports move to their VLAN; unauthorized ports carry only EAPOL. */
export function applyNac(b:Board,s:Map<string,AuthSession[]>):Board{if(!s.size)return b;
 return {...b,devices:b.devices.map(d=>{const L=s.get(d.id);if(!L)return d;const x={...d,portProfiles:{...(d.portProfiles??{})},net:{...d.net!,ifaces:{...(d.net!.ifaces??{})}}};
  for(const a of L){if(a.status==='force-authorized')continue;if(a.vlan!==undefined&&a.status!=='unauthorized'){const pr=x.portProfiles[a.port];x.portProfiles[a.port]={...(pr??{mode:'access'}),mode:'access',vlan:a.vlan} as never;continue;}
   x.net.ifaces[a.port]={...(x.net.ifaces[a.port]??{}),nacBlocked:`802.1X: port unauthorized — ${a.reason} (only EAPOL is forwarded)`} as never;}
  return x as Device;})};}
