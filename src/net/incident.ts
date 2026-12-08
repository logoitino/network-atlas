/* Troubleshooting drills (v43): makeIncident plants 1–3 realistic faults on a working build, writes the ticket a user
   would file (symptoms only), and keeps the ground truth — root cause, where, the fix as CLI-agent intents and a pure
   apply — for scoring. Faults are checked against the engine before they are accepted: each planted fault must actually
   break an expectation that worked (diagnoseGoal), except intermittent ones, which are scheduled (periodic or under load).
   timeToIdentify replays the learner's evidence trail and finds the first item that pointed at each root cause. */
import type {Board,Device,Cable} from '../board.ts';
import {at} from '../board.ts';
import {buildCtx,hostAddressOf,isHostDev,isL2Port,shortIf,ifName,isRouterDev} from './topology.ts';
import {portProfile} from '../switching.ts';
import {inferGoals,diagnoseGoal,type Goal,type Diagnosis,type FixIntent} from './diagnose.ts';
import {injectFault,clearFault,catalogEntry,type Cause} from './faults.ts';
import {portOptic} from '../cabling.ts';

export type Difficulty='easy'|'medium'|'hard';
export type Domain='physical'|'l2'|'l3'|'services'|'policy'|'optics'|'power'|'intermittent'|'any';
export type PlantedFault={id:string;domain:Exclude<Domain,'any'>;cause:string;layer:0|1|2|3|4|7;device:string;port?:string;
 /** one line for the post-incident review: what was wrong and where */rootCause:string;
 /** strings / commands whose output shows it (signatures for timeToIdentify) */signatures:RegExp[];
 fix:{label:string;intents:FixIntent[];apply:(b:Board)=>Board};
 intermittent?:{kind:'periodic';periodS:number;downS:number}|{kind:'load';thresholdPct:number}};
export type Incident={id:string;seed:number;difficulty:Difficulty;domain:Domain;board:Board;
 ticket:{title:string;body:string;reporter:string;priority:'P1'|'P2'|'P3'|'P4';openedAt:string;affected:string[]};
 /** the expectations that worked before the incident (scoring: all must pass again) */goals:{goal:Goal;label:string}[];
 truth:PlantedFault[];
 /** what a pro would look at first, per fault (commands are generic; the CLI renders them per vendor) */hints:string[]};

// ------------------------------------------------------------------ deterministic RNG
function rng(seed:number){let a=seed>>>0;return ()=>{a=(a+0x6D2B79F5)>>>0;let t=a;t=Math.imul(t^(t>>>15),t|1);t^=t+Math.imul(t^(t>>>7),t|61);return ((t^(t>>>14))>>>0)/4294967296;};}
const pick=<T,>(r:()=>number,xs:readonly T[]):T|undefined=>xs.length?xs[Math.floor(r()*xs.length)]:undefined;
const shuffle=<T,>(r:()=>number,xs:readonly T[]):T[]=>{const a=[...xs];for(let i=a.length-1;i>0;i--){const j=Math.floor(r()*(i+1));[a[i],a[j]]=[a[j],a[i]];}return a;};

// ------------------------------------------------------------------ helpers
const clone=(b:Board):Board=>structuredClone(b);
const edit=(b:Board,id:string,f:(d:Device)=>void):Board=>{const x=clone(b);const d=x.devices.find(y=>y.id===id);if(d)f(d);return x;};
const pn=(d:Device,p:string)=>{try{return shortIf(ifName(d,p));}catch{return p;}};
const cablesOf=(b:Board,id:string)=>b.cables.filter(c=>c.a.device===id||c.b.device===id);
const far=(c:Cable,id:string,p?:string)=>c.a.device===id&&(!p||c.a.port===p)?c.b:c.a;
/** the switch port a host hangs off */
function accessOf(b:Board,h:Device){for(const cb of cablesOf(b,h.id)){const o=far(cb,h.id);const sw=at(b,o.device);if(sw?.kind==='switch'&&isL2Port(sw,o.port))return {sw,port:o.port,hostPort:cb.a.device===h.id?cb.a.port:cb.b.port};}return undefined;}
/** switch-to-switch / switch-to-router links on a path */
function pathLinks(b:Board,path:Diagnosis['path']):{a:Device;ap:string;z:Device;zp:string;cable:Cable}[]{const out:ReturnType<typeof pathLinks>=[];const ids=(path??[]).map(p=>p.device);
 for(let i=0;i+1<ids.length;i++){const cb=b.cables.find(c=>(c.a.device===ids[i]&&c.b.device===ids[i+1])||(c.b.device===ids[i]&&c.a.device===ids[i+1]));if(!cb)continue;const a=at(b,ids[i])!,z=at(b,ids[i+1])!;
  const ap=cb.a.device===a.id?cb.a.port:cb.b.port,zp=cb.a.device===a.id?cb.b.port:cb.a.port;out.push({a,ap,z,zp,cable:cb});}return out;}

type Ctx={b:Board;goal:Goal;label:string;path:NonNullable<Diagnosis['path']>;r:()=>number};
type Planter={domain:Exclude<Domain,'any'>;level:Difficulty;run:(x:Ctx)=>{board:Board;fault:Omit<PlantedFault,'id'|'domain'>}|undefined};
const srcHost=(x:Ctx)=>{const g=x.goal;const id=g.kind==='reach'||g.kind==='redundancy'?g.from:g.kind==='internet'?g.host:g.kind==='getDhcp'?g.host:undefined;return id?at(x.b,id):undefined;};

// ------------------------------------------------------------------ planters (each returns the broken board + the truth)
const PLANTERS:Planter[]=[
 // ---- physical
 {domain:'physical',level:'easy',run:x=>{const h=srcHost(x);const a=h&&accessOf(x.b,h);if(!a)return;const sw=a.sw,p=a.port;
  return {board:edit(x.b,sw.id,d=>{d.disabled=[...d.disabled,p];}),fault:{cause:'port-shutdown',layer:1,device:sw.id,port:p,rootCause:`${sw.name} ${pn(sw,p)} (${h!.name}'s port) was administratively shut down`,signatures:[/administratively down|disabled|shutdown|SNMP_TRAP_LINK_DOWN|ifAdminStatus down/i,new RegExp(pn(sw,p).replace(/[/]/g,'\\/'))],
   fix:{label:`Enable ${sw.name} ${pn(sw,p)}`,intents:[{device:sw.id,intent:'no-shutdown',params:{port:p}}],apply:b=>edit(b,sw.id,d=>{d.disabled=d.disabled.filter(q=>q!==p);})}}};}},
 {domain:'physical',level:'medium',run:x=>{const l=pick(x.r,pathLinks(x.b,x.path).filter(k=>k.cable.media==='copper'&&k.a.kind==='switch'));if(!l)return;
  return {board:edit(x.b,l.a.id,d=>{d.net={...(d.net??{}),ifaces:{...(d.net?.ifaces??{}),[l.ap]:{...(d.net?.ifaces?.[l.ap]??{}),speed:'100',duplex:'full'}}} as never;}),
   fault:{cause:'duplex-mismatch',layer:1,device:l.a.id,port:l.ap,rootCause:`${l.a.name} ${pn(l.a,l.ap)} hard-set to 100/full while ${l.z.name} auto-negotiates: duplex mismatch (late collisions, CRC), throughput collapses`,signatures:[/duplex|late collision|CRC|runts|half/i],
    fix:{label:`Set ${l.a.name} ${pn(l.a,l.ap)} back to auto speed/duplex`,intents:[{device:l.a.id,intent:'speed-duplex',params:{port:l.ap,speed:'auto',duplex:'auto'}}],apply:b=>edit(b,l.a.id,d=>{const f=d.net?.ifaces?.[l.ap] as {speed?:string;duplex?:string}|undefined;if(f){delete f.speed;delete f.duplex;}})}}};}},
 // ---- layer 2
 {domain:'l2',level:'easy',run:x=>{const h=srcHost(x);const a=h&&accessOf(x.b,h);if(!a)return;const pr=portProfile(a.sw,a.port);if(pr.mode!=='access')return;const vlans=Object.keys(a.sw.net?.vlans??{}).map(Number).filter(v=>v!==pr.vlan&&v!==1);const v=pick(x.r,vlans);if(v===undefined)return;
  return {board:edit(x.b,a.sw.id,d=>{d.portProfiles={...d.portProfiles,[a.port]:{mode:'access',vlan:v}};}),fault:{cause:'wrong-access-vlan',layer:2,device:a.sw.id,port:a.port,rootCause:`${a.sw.name} ${pn(a.sw,a.port)} (${h!.name}) moved to access VLAN ${v}; ${h!.name}'s network is VLAN ${pr.vlan}`,signatures:[/access vlan|vlan brief|switchport|VLAN\s*\d+/i,new RegExp(pn(a.sw,a.port).replace(/[/]/g,'\\/'))],
   fix:{label:`Put ${a.sw.name} ${pn(a.sw,a.port)} back in VLAN ${pr.vlan}`,intents:[{device:a.sw.id,intent:'access-port',params:{port:a.port,vlan:pr.vlan}}],apply:b=>edit(b,a.sw.id,d=>{d.portProfiles={...d.portProfiles,[a.port]:{mode:'access',vlan:pr.vlan}};})}}};}},
 {domain:'l2',level:'medium',run:x=>{const h=srcHost(x);const a=h&&accessOf(x.b,h);if(!a)return;const pr=portProfile(a.sw,a.port);if(pr.mode!=='access')return;const v=pr.vlan;
  const ups=cablesOf(x.b,a.sw.id).map(c=>c.a.device===a.sw.id?c.a.port:c.b.port).filter(p=>isL2Port(a.sw,p)&&portProfile(a.sw,p).mode==='trunk'&&(portProfile(a.sw,p) as {allowed:number[]}).allowed.includes(v));if(!ups.length)return;
  const before=Object.fromEntries(ups.map(p=>[p,portProfile(a.sw,p)]));
  return {board:edit(x.b,a.sw.id,d=>{for(const p of ups){const t=before[p] as {mode:'trunk';allowed:number[]};d.portProfiles={...d.portProfiles,[p]:{mode:'trunk',allowed:t.allowed.filter(q=>q!==v)}};}}),
   fault:{cause:'trunk-pruned',layer:2,device:a.sw.id,port:ups[0],rootCause:`VLAN ${v} was removed from the allowed list of ${a.sw.name}'s uplink trunk${ups.length>1?'s':''} (${ups.map(p=>pn(a.sw,p)).join(', ')})`,signatures:[/trunk|allowed vlan|interfaces trunk|vlan members/i],
    fix:{label:`Allow VLAN ${v} again on ${ups.map(p=>`${a.sw.name} ${pn(a.sw,p)}`).join(' and ')}`,intents:ups.map(p=>({device:a.sw.id,intent:'trunk-port',params:{port:p,vlans:(before[p] as {allowed:number[]}).allowed}})),apply:b=>edit(b,a.sw.id,d=>{for(const p of ups)d.portProfiles={...d.portProfiles,[p]:before[p]};})}}};}},
 {domain:'l2',level:'hard',run:x=>{const l=pick(x.r,pathLinks(x.b,x.path).filter(k=>k.a.kind==='switch'&&k.z.kind==='switch'));if(!l)return;
  return {board:edit(x.b,l.a.id,d=>{d.net={...(d.net??{}),ifaces:{...(d.net?.ifaces??{}),[l.ap]:{...(d.net?.ifaces?.[l.ap]??{}),portfast:true,bpduguard:true}}} as never;}),
   fault:{cause:'bpduguard-errdisable',layer:2,device:l.a.id,port:l.ap,rootCause:`PortFast + BPDU guard were enabled on the inter-switch port ${l.a.name} ${pn(l.a,l.ap)}; ${l.z.name}'s BPDUs err-disabled it`,signatures:[/err-?disable|bpdu ?guard|BLOCK_BPDUGUARD/i],
    fix:{label:`Remove PortFast/BPDU guard from ${l.a.name} ${pn(l.a,l.ap)} and recover it`,intents:[{device:l.a.id,intent:'bpduguard',params:{port:l.ap,enable:false}},{device:l.a.id,intent:'portfast',params:{port:l.ap,enable:false}},{device:l.a.id,intent:'errdisable-recover',params:{port:l.ap}}],
     apply:b=>edit(b,l.a.id,d=>{const f=d.net?.ifaces?.[l.ap] as {portfast?:boolean;bpduguard?:boolean}|undefined;if(f){delete f.portfast;delete f.bpduguard;}})}}};}},
 // ---- layer 3
 {domain:'l3',level:'easy',run:x=>{const h=srcHost(x);if(!h||!h.net?.host||h.net.host.mode!=='static'||!h.net.host.gateway)return;const g=h.net.host.gateway;const parts=g.split('.');const c0=buildCtx(x.b);const used=new Set([...c0.ifs.values()].flat().map(i=>i.ip));
  const wrong=[250,249,248,247,200,99].map(k=>`${parts[0]}.${parts[1]}.${parts[2]}.${k}`).find(ip=>!used.has(ip)&&ip!==g);if(!wrong)return; /* an address nobody owns: a typo'd gateway */
  return {board:edit(x.b,h.id,d=>{d.net!.host={...d.net!.host!,gateway:wrong} as never;}),fault:{cause:'wrong-gateway',layer:3,device:h.id,rootCause:`${h.name}'s default gateway was changed to ${wrong} (should be ${g})`,signatures:[/gateway|ipconfig|ip route|route print|default/i],
   fix:{label:`Set ${h.name}'s gateway back to ${g}`,intents:[{device:h.id,intent:'host-ip',params:{ip:h.net.host.ip,mask:h.net.host.mask,gateway:g}}],apply:b=>edit(b,h.id,d=>{d.net!.host={...d.net!.host!,gateway:g} as never;})}}};}},
 {domain:'l3',level:'medium',run:x=>{const rs=x.path.map(p=>at(x.b,p.device)!).filter(d=>d&&isRouterDev(d)&&(d.net?.routes?.length??0)>0);const d0=pick(x.r,rs);if(!d0)return;const idx=Math.floor(x.r()*d0.net!.routes!.length);const rt=d0.net!.routes![idx];const all=d0.net!.routes!;const gone=all.filter(q=>q.prefix===rt.prefix&&q.mask===rt.mask); /* the route and its floating backups (someone cleaned up the config) */
  const tb=edit(x.b,d0.id,d=>{d.net!.routes=d.net!.routes!.filter(q=>!(q.prefix===rt.prefix&&q.mask===rt.mask));});
  return {board:tb,fault:{cause:'missing-route',layer:3,device:d0.id,rootCause:`The static route${gone.length>1?'s':''} ${rt.prefix}/${rt.mask} (${gone.map(q=>`via ${q.nextHop??'interface'}${q.ad?` AD ${q.ad}`:''}`).join(', ')}) ${gone.length>1?'were':'was'} deleted on ${d0.name}`,signatures:[/ip route|routing table|show route|no route|Network not in table|traceroute/i],
   fix:{label:`Restore ip route ${rt.prefix} ${rt.mask} ${rt.nextHop??''} on ${d0.name}`,intents:gone.map(q=>({device:d0.id,intent:q.ad?'floating-route':q.prefix==='0.0.0.0'?'default-route':'static-route',params:{prefix:q.prefix,mask:q.mask,nextHop:q.nextHop,...(q.ad?{distance:q.ad}:{})}})),apply:b=>edit(b,d0.id,d=>{d.net!.routes=[...(d.net!.routes??[]),...gone.map(q=>({...q}))];})}}};}},
 {domain:'l3',level:'hard',run:x=>{const c=buildCtx(x.b);const pairs:{d:Device;port:string;peer:Device}[]=[];for(const p of x.path){const d=at(x.b,p.device);if(!d||!d.net?.ospf)continue;for(const a of c.adj.get(d.id)??[])if(a.me.port&&a.me.kind==='phys')pairs.push({d,port:a.me.port,peer:a.nbr.dev});}
  const k=pick(x.r,pairs);if(!k)return;const old=(k.d.net?.ifaces?.[k.port] as {mtu?:number}|undefined)?.mtu;
  return {board:edit(x.b,k.d.id,d=>{const f=(d.net!.ifaces??={})[k.port]??={};(f as {mtu?:number}).mtu=9000;}),fault:{cause:'ospf-mtu',layer:3,device:k.d.id,port:k.port,rootCause:`Interface MTU on ${k.d.name} ${pn(k.d,k.port)} changed to 9000; ${k.peer.name} is 1500 — OSPF neighbors stick in EXSTART, routes are lost`,signatures:[/EXSTART|EXCHANGE|mtu|ospf neighbor|ADJCHG/i],
   fix:{label:`Set MTU ${old??1500} on ${k.d.name} ${pn(k.d,k.port)}`,intents:[{device:k.d.id,intent:'interface-mtu',params:{port:k.port,mtu:old??1500}}],apply:b=>edit(b,k.d.id,d=>{const f=d.net?.ifaces?.[k.port] as {mtu?:number}|undefined;if(f){if(old===undefined)delete f.mtu;else f.mtu=old;}})}}};}},
 // ---- services
 {domain:'services',level:'medium',run:x=>{const h=srcHost(x);if(!h)return;const a=hostAddressOf(h);if(a.mode!=='dhcp'&&!h.net?.lease)return;const srv=x.b.devices.find(d=>(d.net?.dhcpPools??[]).some(p=>a.ip&&p.mask&&sameNetLoose(a.ip,p.network,p.mask)));if(!srv)return;
  const pools=srv.net!.dhcpPools!;const i=pools.findIndex(p=>a.ip&&sameNetLoose(a.ip,p.network,p.mask));const pool=pools[i];
  const tb=edit(x.b,srv.id,d=>{d.net!.dhcpPools=pools.filter((_,k)=>k!==i);});const tb2=edit(tb,h.id,d=>{delete (d.net as {lease?:unknown}).lease;});
  return {board:tb2,fault:{cause:'dhcp-pool-removed',layer:7,device:srv.id,rootCause:`DHCP pool ${pool.name} (${pool.network}) was deleted on ${srv.name}; ${h.name}'s lease expired and it has no address`,signatures:[/dhcp|binding|pool|169\.254|ipconfig|lease/i],
   fix:{label:`Recreate DHCP pool ${pool.name} on ${srv.name}`,intents:[{device:srv.id,intent:'dhcp-pool',params:{poolName:pool.name,network:pool.network,net:pool.network,mask:pool.mask,gateway:pool.gateway,dns:pool.dns}}],apply:b=>edit(b,srv.id,d=>{const p=[...(d.net!.dhcpPools??[])];p.splice(i,0,pool);d.net!.dhcpPools=p;})}}};}},
 // ---- policy
 {domain:'policy',level:'medium',run:x=>{const rs=x.path.map(p=>at(x.b,p.device)!).filter(d=>d&&(d.kind==='router'||d.kind==='firewall'||isRouterDev(d)));const d0=pick(x.r,rs);if(!d0)return;const p0=x.path.find(p=>p.device===d0.id)?.inPort;if(!p0||!d0.net?.ifaces?.[p0])return;
  const h=srcHost(x);const sip=h?hostAddressOf(h).ip:undefined;if(!sip)return;const name='HELPDESK-TEMP';
  const tb=edit(x.b,d0.id,d=>{const n=d.net!;n.acls={...(n.acls??{}),[name]:{type:'extended',rules:[{seq:10,action:'deny',proto:'ip',src:`host ${sip}`,dst:'any'},{seq:20,action:'permit',proto:'ip',src:'any',dst:'any'}]}} as never;(n.ifaces![p0] as {aclIn?:string}).aclIn=name;});
  return {board:tb,fault:{cause:'acl-deny',layer:4,device:d0.id,port:p0,rootCause:`A temporary access list ${name} on ${d0.name} ${pn(d0,p0)} (in) denies ${h!.name} (${sip})`,signatures:[/access-list|access list|ACL|denied|filter|firewall/i],
   fix:{label:`Remove ${name} from ${d0.name} ${pn(d0,p0)}`,intents:[{device:d0.id,intent:'acl-remove',params:{port:p0,dir:'in',aclName:name}}],apply:b=>edit(b,d0.id,d=>{delete (d.net!.ifaces![p0] as {aclIn?:string}).aclIn;delete (d.net!.acls as Record<string,unknown>)[name];})}}};}},
 // ---- optics / FEC
 {domain:'optics',level:'hard',run:x=>{const ls=pathLinks(x.b,x.path).filter(k=>k.cable.media==='fiber'&&portOptic(k.a,k.ap)&&portOptic(k.a,k.ap)!=='empty');const l=pick(x.r,ls);if(!l)return;
  return {board:edit(x.b,l.a.id,d=>{const f=(d.net!.ifaces??={})[l.ap]??={};(f as {fec?:string}).fec='none';}),fault:{cause:'fec-mismatch',layer:1,device:l.a.id,port:l.ap,rootCause:`FEC was turned off on ${l.a.name} ${pn(l.a,l.ap)}; ${l.z.name} still runs the optic's default — the link never locks`,signatures:[/fec|forward error|PCS|link failure/i],
   fix:{label:`Set FEC back to auto on ${l.a.name} ${pn(l.a,l.ap)}`,intents:[{device:l.a.id,intent:'interface-fec',params:{port:l.ap,mode:'auto'}}],apply:b=>edit(b,l.a.id,d=>{const f=d.net?.ifaces?.[l.ap] as {fec?:string}|undefined;if(f)delete f.fec;})}}};}},
 // ---- power / thermal (fault catalogue)
 {domain:'power',level:'medium',run:x=>catFault(x,'psu-loss',d=>d.kind==='switch'&&x.path.some(p=>p.device===d.id),0,[/power supply|PSU|environment|PLATFORM|powered off|dark/i])},
 // ---- intermittent (fault catalogue + schedule)
 {domain:'intermittent',level:'hard',run:x=>{const l=pick(x.r,pathLinks(x.b,x.path).filter(k=>k.cable.media==='fiber'));if(!l)return;const r=catFaultCable(x,'dirty-connector',l.cable,[/CRC|flap|Rx power|optical|dirty|LINK-3-UPDOWN|SFF8472/i]);
  if(r)r.fault.intermittent={kind:'periodic',periodS:120,downS:8};return r;}},
 {domain:'intermittent',level:'hard',run:x=>{const sws=x.path.map(p=>at(x.b,p.device)!).filter(d=>d?.kind==='switch');const d0=pick(x.r,sws);if(!d0)return;const r=catFault(x,'microburst',d=>d.id===d0.id,2,[/output drops|discard|buffer|microburst|queue/i]);if(r)r.fault.intermittent={kind:'load',thresholdPct:30};return r;}},
];
function sameNetLoose(ip:string,net:string,mask:string){const n=(s:string)=>s.split('.').reduce((a,b)=>(a<<8)+Number(b),0)>>>0;return (n(ip)&n(mask))>>>0===(n(net)&n(mask))>>>0;}
function catFault(x:Ctx,cause:Cause,which:(d:Device)=>boolean,layer:0|1|2|3|4|7,sigs:RegExp[]){const d=pick(x.r,x.b.devices.filter(which));if(!d)return;let b:Board;try{b=injectFault(x.b,cause,{device:d.id});}catch{return;}const e=catalogEntry(cause);const id=(b as {netFaults?:{id:string}[]}).netFaults!.at(-1)!.id;
 return {board:b,fault:{cause,layer:(e?.layer??layer) as 0|1|2|3|4|7,device:d.id,rootCause:`${e.title} on ${d.name}`,signatures:sigs,fix:{label:`Clear: ${e.title} on ${d.name}`,intents:[] as FixIntent[],apply:(bb:Board)=>clearFault(bb,id)}} as Omit<PlantedFault,'id'|'domain'>};}
function catFaultCable(x:Ctx,cause:Cause,cb:Cable,sigs:RegExp[]){let b:Board;try{b=injectFault(x.b,cause,{cable:cb.id});}catch{return;}const e=catalogEntry(cause);const id=(b as {netFaults?:{id:string}[]}).netFaults!.at(-1)!.id;const a=at(x.b,cb.a.device)!;
 return {board:b,fault:{cause,layer:(e?.layer??1) as 0|1|2|3|4|7,device:a.id,port:cb.a.port,rootCause:`${e.title} on the ${a.name} ${pn(a,cb.a.port)} ↔ ${at(x.b,cb.b.device)?.name} link`,signatures:sigs,fix:{label:`Clean / replace the connector (${a.name} ${pn(a,cb.a.port)})`,intents:[] as FixIntent[],apply:(bb:Board)=>clearFault(bb,id)}} as Omit<PlantedFault,'id'|'domain'>};}

// ------------------------------------------------------------------ the drill
const PEOPLE=['Priya (Finance)','Marcus (Front desk)','Dana (Engineering)','Lee (Sales)','Sam (Warehouse)','Alex (HR)'];
function ticketFor(b:Board,g:{goal:Goal;label:string},faults:PlantedFault[],difficulty:Difficulty,r:()=>number):Incident['ticket']{
 const N=(id:string)=>at(b,id)?.name??id;const who=pick(r,PEOPLE)!;const hh=8+Math.floor(r()*9),mm=Math.floor(r()*60);const when=`${String(hh).padStart(2,'0')}:${String(mm).padStart(2,'0')}`;
 const G=g.goal;const host=G.kind==='reach'||G.kind==='redundancy'?N(G.from):G.kind==='internet'||G.kind==='getDhcp'?N(G.host):'';
 const inter=faults.some(f=>f.intermittent);const vague=difficulty==='hard';
 const what=G.kind==='internet'?(vague?'the internet is really slow or just stops':`${host} can't get to any websites`):G.kind==='getDhcp'?`${host} says "no network" and has a 169.254 address`:G.kind==='reach'?(typeof G.to==='string'?`${host} can't reach ${N(G.to)}`:`${host} can't reach ${G.to.ip}`):`${g.label} is not working`;
 const onlyInter=faults.every(f=>f.intermittent),load=faults.some(f=>f.intermittent?.kind==='load');
 const what2=onlyInter?(load?`${host} gets very slow and calls drop when the office is busy — fine early in the morning`:`${host} keeps dropping off the network for a few seconds every couple of minutes`):what;
 const body=[`Hi IT — ${what2}${inter&&!onlyInter?' — and it comes and goes, every few minutes it drops out':''}. Started around ${when}.`,vague?'A couple of people nearby say theirs is fine, others not sure. We did not change anything.':`It was working this morning. Nothing changed on our side.`,inter?'Restarting the PC did not help for long.':'Already restarted the PC.'].join(' ');
 const prio:Incident['ticket']['priority']=faults.some(f=>f.domain==='power'||f.layer===0)?'P1':G.kind==='internet'?'P2':'P3';
 return {title:vague?`Network problems — ${host||'office'}`:`${host}: ${what2}`,body,reporter:who,priority:prio,openedAt:when,affected:host?[host]:[]};}

export function makeIncident(board:Board,opts:{difficulty?:Difficulty;domain?:Domain;seed?:number}={}):Incident|undefined{
 const difficulty=opts.difficulty??'medium',domain=opts.domain??'any',seed=opts.seed??1;const r=rng(seed);
 const goals=inferGoals(board).map(g=>({...g,d:diagnoseGoal(board,undefined,g.goal)})).filter(g=>g.d.ok&&(g.goal.kind==='reach'||g.goal.kind==='internet'||g.goal.kind==='getDhcp'));
 if(!goals.length)return undefined;
 const want=difficulty==='easy'?1:difficulty==='medium'?1:2+Math.floor(r()*2);
 const levelOk=(p:Planter)=>difficulty==='hard'?true:difficulty==='medium'?p.level!=='hard':p.level==='easy';
 const pool=PLANTERS.filter(p=>(domain==='any'||p.domain===domain)&&levelOk(p));if(!pool.length)return undefined;
 let b=board;const truth:PlantedFault[]=[];const used=new Set<string>();
 for(const g of shuffle(r,goals)){if(truth.length>=want)break;
  for(const p of shuffle(r,pool)){if(truth.length>=want)break;if(used.has(p.domain+p.level)&&truth.length)continue;
   const x:Ctx={b,goal:g.goal,label:g.label,path:diagnoseGoal(b,undefined,g.goal).path??g.d.path??[],r};let res:ReturnType<Planter['run']>;try{res=p.run(x);}catch{res=undefined;}if(!res)continue;
   // accept only faults that really break the expectation (intermittent ones are scheduled, not permanent)
   if(!res.fault.intermittent&&diagnoseGoal(res.board,undefined,g.goal).ok)continue;
   if(truth.some(t=>t.device===res!.fault.device&&t.port===res!.fault.port))continue;
   /* a catalogue fault restores its device snapshot when cleared: never share a device with another planted fault */
   const cat=(f:{fix:{intents:FixIntent[]}})=>!f.fix.intents.length;if(truth.some(t=>t.device===res!.fault.device&&(cat(t)||cat(res!.fault))))continue;
   b=res.board;used.add(p.domain+p.level);truth.push({...res.fault,id:`f${truth.length+1}`,domain:p.domain});}}
 if(!truth.length)return undefined;
 const affected=goals.filter(g=>!diagnoseGoal(b,undefined,g.goal).ok);const main=affected[0]??goals[0];
 const hints=truth.map(f=>f.layer<=1?'Start at the physical layer: interface status, errors, transceiver light levels, the event log.':f.layer===2?'Check the access port and trunks: VLAN membership, trunk allowed lists, err-disabled ports, spanning tree.':f.layer===3?'Follow the routing: the host gateway, the routing table on each hop, neighbor adjacencies.':f.layer===4?'Look for filters on the path: access lists, firewall policy, NAT.':f.layer===7?'Check the service: DHCP bindings and pools, DNS, the server itself.':'Check the hardware: power supplies, fans, temperatures.');
 return {id:`inc-${seed}-${difficulty}-${domain}`,seed,difficulty,domain,board:b,ticket:ticketFor(b,main,truth,difficulty,r),goals:goals.map(g=>({goal:g.goal,label:g.label})),truth,hints};}

/** The incident's board at a moment: intermittent faults are only active in their window (periodic) or above the load. */
export function incidentAt(inc:Incident,tS:number,loadPct=0):Board{let b=inc.board;
 for(const f of inc.truth){const it=f.intermittent;if(!it)continue;const active=it.kind==='periodic'?(tS%it.periodS)<it.downS:loadPct>=it.thresholdPct;if(!active)b=f.fix.apply(b);}return b;}
/** Scoring: every expectation that worked before works again, and each planted fault is gone (its fix is a no-op). */
export function scoreIncident(inc:Incident,b:Board):{solved:boolean;passing:number;total:number;remaining:PlantedFault[]}{
 const res=inc.goals.map(g=>diagnoseGoal(b,undefined,g.goal).ok);const passing=res.filter(Boolean).length;
 /* catalogue faults (intermittent, power) stay on the board until cleared; config faults are judged by the expectations */
 const nf=((b as {netFaults?:{cause:string;target:{device?:string;cable?:string}}[]}).netFaults)??[];
 const remaining=inc.truth.filter(f=>nf.some(n=>n.cause===f.cause&&(n.target.device===f.device||!!n.target.cable)));
 return {solved:passing===res.length&&!remaining.length,passing,total:res.length,remaining};}

/** Post-incident review: for each root cause, the first piece of evidence (a command's output, an event, a view) that pointed at it. */
export type Evidence={t:number;source:'cli'|'event'|'view'|'check';device?:string;port?:string;text:string};
export function timeToIdentify(inc:Incident,trail:readonly Evidence[],startT=trail[0]?.t??0):{fault:PlantedFault;first?:Evidence;elapsedS?:number;why?:string}[]{
 return inc.truth.map(f=>{const dev=at(inc.board,f.device);const names=[f.device,dev?.name].filter(Boolean).map(s=>String(s).toLowerCase());
  const hit=[...trail].sort((a,b)=>a.t-b.t).find(e=>{const onDev=e.device?names.includes(e.device.toLowerCase()):names.some(n=>e.text.toLowerCase().includes(n));const onPort=!f.port||!e.port||e.port===f.port;return onDev&&onPort&&f.signatures.some(re=>re.test(e.text));});
  return hit?{fault:f,first:hit,elapsedS:Math.max(0,Math.round((hit.t-startT)/1000)),why:`${hit.source==='event'?'The event':hit.source==='cli'?'The command output':'What you looked at'} on ${dev?.name??f.device}${hit.port?` ${pn(dev!,hit.port)}`:''} shows ${f.rootCause.split(/[;:—]/)[0].toLowerCase()}`}:{fault:f};});}
void isHostDev;
