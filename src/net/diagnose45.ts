/* v45 diagnosis for the deeper protocols: BGP (next hop, route reflection), MPLS L3VPN (LDP, VPNv4, route-targets),
   802.1X / MAB (RADIUS reachability, key, credentials, MAB entries, global switches) and multicast (RP, PIM on the RPF path).
   Each fault names the device / port, explains why, and carries a fix as intents plus a pure apply (the test oracle). */
import type {Board,Device} from '../board.ts';
import type {GuideTarget} from '../learn/howto.ts';
import {createNetRuntime} from './engine.ts';
import {buildCtx,ifName} from './topology.ts';
import {vrfsOf} from './l3vpn.ts';
import {radiusServersOf,radiusDbOf} from './nac.ts';
import {actionPhrase,commandsFor} from '../cli/intents.ts';

export type ProtoArea='bgp'|'vpn'|'nac'|'mcast';
type FixIntent={device:string;intent:string;params:Record<string,unknown>};
export type ProtoFault={id:string;layer:'network'|'service'|'datalink';severity:'error'|'warning';title:string;why:{beginner:string;expert:string};evidence:string[];targets:GuideTarget[];
 fix?:{label:string;intents:FixIntent[];gui?:string[];apply?:(b:Board)=>Board}};
const clone=(b:Board):Board=>structuredClone(b);
const edit=(id:string,f:(d:Device)=>void)=>(b:Board):Board=>{const x=clone(b);const d=x.devices.find(y=>y.id===id);if(d)f(d);return x;};
const tDev=(id:string):GuideTarget=>({kind:'device',deviceId:id});
const tPort=(id:string,p:string):GuideTarget=>({kind:'port',deviceId:id,slot:p});
/** exactly the configuration lines the fix types (the card shows what Type it sends) */
const typed=(d:Device,intent:string,params:Record<string,unknown>)=>{try{const r=commandsFor(d,intent as never,params as never);return r.kind==='cli'?` (${r.body.map(l=>l.trim()).filter(l=>l&&l!=='exit').join('; ')})`:'';}catch{return '';}};
const say=(d:Device|undefined,intent:string,params:Record<string,unknown>,plain:string)=>{if(!d)return plain;try{const ph=actionPhrase(d,intent as never,params as never);return ph?`${plain} (${ph})`:plain;}catch{return plain;}};
type Nbr={ip:string;remoteAs:number;nextHopSelf?:boolean;routeReflectorClient?:boolean;sendCommunity?:string;updateSource?:string};
const bgpOf=(d:Device)=>d.net?.bgp as unknown as {asn:number;neighbors:Nbr[]}|undefined;

export function protocolAreas(b:Board):ProtoArea[]{const a=new Set<ProtoArea>();for(const d of b.devices){const n=d.net as Record<string,unknown>|undefined;if(!n)continue;
 const g=bgpOf(d);if(g&&(g.neighbors??[]).some(x=>x.remoteAs===g.asn))a.add('bgp');if(Object.keys(vrfsOf(d)).length||Object.values(d.net?.ifaces??{}).some(f=>(f as {mpls?:boolean}).mpls))a.add('vpn');
 if(Object.values(d.net?.ifaces??{}).some(f=>{const x=(f as {auth?:{control?:string}}).auth;return !!x?.control&&x.control!=='force-authorized';}))a.add('nac');
 if(n.multicastRouting||((d.net?.host as {igmpJoins?:string[]}|undefined)?.igmpJoins?.length))a.add('mcast');}return [...a];}
export const areaLabel:Record<ProtoArea,string>={bgp:'BGP: iBGP next hops resolve and every router learns the routes',vpn:'MPLS L3VPN: LDP, VPNv4 sessions and route-targets line up',nac:'802.1X / MAB: every authenticating port authorizes its endpoint',mcast:'Multicast: members can join their groups through PIM to the RP'};

export function protocolFaults(b:Board,area:ProtoArea):ProtoFault[]{const rt=createNetRuntime();const c=buildCtx(b);const out:ProtoFault[]=[];const N=(id:string)=>b.devices.find(d=>d.id===id)?.name??id;const at=(id:string)=>b.devices.find(d=>d.id===id);
 const ownerOf=(ip:string)=>{for(const [id,l] of c.ifs)if(l.some(i=>i.ip===ip&&!i.vrf))return at(id);return undefined;};
 if(area==='bgp'){
  /* an iBGP path whose next hop is unreachable is inaccessible (no '>' best) wherever it lands — even when another path is used
     instead, which is exactly how a missing next-hop-self silently moves traffic to the backup exit */
  const byEdge=new Map<string,{edge:Device;nbrs:Map<string,string>;ex:string[];lost:string[]}>();
  for(const d of b.devices.filter(x=>bgpOf(x))){const t=rt.bgpTable!(b,d.id);
   for(const row of t)for(const p of row.paths){if(!p.ibgp||p.valid||!/not reachable/.test(p.reason)||!p.from)continue;const edge=ownerOf(p.from);if(!edge||!bgpOf(edge))continue;
    const myIp=(bgpOf(edge)!.neighbors??[]).find(n=>ownerOf(n.ip)?.id===d.id&&n.remoteAs===bgpOf(edge)!.asn)?.ip;const e=byEdge.get(edge.id)??{edge,nbrs:new Map<string,string>(),ex:[] as string[],lost:[] as string[]};if(myIp)e.nbrs.set(myIp,d.name);
    const best=row.paths.find(x=>x.best);if(e.ex.length<4)e.ex.push(`${d.name}: ${row.prefix}/${row.len} via ${p.nextHop} inaccessible${best?` — using ${best.nextHop} instead${best.localPref<p.localPref?` (local-pref ${best.localPref} < ${p.localPref})`:''}`:' — no best path'}`);
    if(best&&(best.localPref<p.localPref||best.weight<p.weight))e.lost.push(`${row.prefix}/${row.len}`);byEdge.set(edge.id,e);}}
  for(const {edge,nbrs,ex,lost} of byEdge.values()){const ips=[...nbrs.keys()];
   out.push({id:`bgp:nhs:${edge.id}`,layer:'network',severity:'error',title:`${edge.name} advertises iBGP routes with an unreachable next hop: ${[...new Set(nbrs.values())].join(', ')} mark${new Set(nbrs.values()).size===1?'s':''} them inaccessible${lost.length?` — the preferred exit via ${edge.name} is lost for ${[...new Set(lost)].slice(0,3).join(', ')}`:''}`,
    why:{beginner:`${edge.name} learned these routes from its ISP and passed them on with the ISP's address as the next hop, which the routers inside have no route to — so they ignore them${lost.length?' and send traffic out the other exit instead':''}.`,expert:`iBGP keeps the eBGP next hop; it is not in the IGP. Set next-hop-self on ${edge.name} toward its iBGP peers${typed(edge,'bgp-neighbor',ips.length===1?{neighbor:{ip:ips[0],nextHopSelf:true}}:{peers:ips.map(ip=>({ip,nextHopSelf:true}))})}`},
    evidence:ex,targets:[tDev(edge.id),...[...nbrs.values()].map(n=>tDev(b.devices.find(d=>d.name===n)?.id??n))],
    ...(ips.length?{fix:{label:`Set next-hop-self on ${edge.name} toward ${[...new Set(nbrs.values())].join(', ')}`,intents:[{device:edge.id,intent:'bgp-neighbor',params:ips.length===1?{neighbor:{ip:ips[0],nextHopSelf:true}}:{peers:ips.map(ip=>({ip,nextHopSelf:true}))}}],apply:edit(edge.id,x=>{for(const n of bgpOf(x)!.neighbors)if(ips.includes(n.ip))n.nextHopSelf=true;})}}:{})});}
  /* traffic-engineering intent: an inbound route-map that sets local-pref on an eBGP neighbour says "leave via this edge" —
     every router of the AS should then use that edge for the prefixes it learns there */
  {type RmE={seq:number;action:string;set?:{localPref?:number}};const nhsFix=(id:string)=>out.find(f=>f.id===`bgp:nhs:${id}`)?.fix;
   for(const edge of b.devices.filter(x=>bgpOf(x))){const g=bgpOf(edge)!;for(const n of g.neighbors??[]){if(n.remoteAs===g.asn)continue;const rm=(n as {routeMapIn?:string}).routeMapIn;const L=rm?((edge.net?.routeMaps?.[rm]??[]) as unknown as RmE[]).find(e=>e.action==='permit'&&e.set?.localPref!==undefined)?.set?.localPref:undefined;if(L===undefined||L<=(((g as {defaultLocalPref?:number}).defaultLocalPref)??100))continue;
     const learned=rt.bgpTable!(b,edge.id).filter(r=>r.paths.some(p=>p.valid&&!p.ibgp&&p.from===n.ip&&p.localPref===L)).map(r=>`${r.prefix}/${r.len}`);if(!learned.length)continue;
     const off:string[]=[];for(const d of b.devices.filter(x=>x.id!==edge.id&&bgpOf(x)?.asn===g.asn)){const t=rt.bgpTable!(b,d.id);for(const k of learned){const row=t.find(r=>`${r.prefix}/${r.len}`===k);const best=row?.paths.find(p=>p.best);if(row&&(!best||best.localPref!==L))off.push(`${d.name} → ${k} via ${best?`${best.nextHop} (local-pref ${best.localPref})`:'nothing'}`);}}
     if(off.length){const f=nhsFix(edge.id);out.push({id:`bgp:te:${edge.id}:${n.ip}`,layer:'network',severity:'error',title:`Traffic-engineering policy not in effect: local-pref ${L} on ${edge.name} (from ${n.ip}) should make it the exit, but ${[...new Set(off.map(o=>o.split(' → ')[0]))].join(', ')} leave elsewhere`,
      why:{beginner:`${edge.name} marks routes from this provider as preferred (local-pref ${L}). Routers inside the AS should all pick ${edge.name} — they don't, so outbound traffic takes the backup link.`,expert:`best path without local-pref ${L}: ${off.slice(0,3).join('; ')}`},evidence:off.slice(0,5),targets:[tDev(edge.id)],...(f?{fix:f}:{})});}}}}
  // iBGP split horizon: a router that has no path to a prefix its AS-mates carry, reachable only through a non-reflecting hub
  const byAs=new Map<number,Device[]>();for(const d of b.devices){const g=bgpOf(d);if(g)byAs.set(g.asn,[...(byAs.get(g.asn)??[]),d]);}
  for(const [asn,ds] of byAs){if(ds.length<3)continue;const has=(d:Device,p:string)=>rt.bgpTable!(b,d.id).some(r=>`${r.prefix}/${r.len}`===p&&r.paths.some(x=>x.best));
   const peers=(d:Device)=>(bgpOf(d)!.neighbors??[]).filter(n=>n.remoteAs===asn).map(n=>ownerOf(n.ip)).filter((x):x is Device=>!!x);
   for(const hub of ds){const cl=peers(hub);if(cl.length<2)continue;if((bgpOf(hub)!.neighbors??[]).some(n=>n.routeReflectorClient))continue;
    const prefixes=new Set(cl.flatMap(x=>rt.bgpTable!(b,x.id).filter(r=>r.paths.some(p=>p.best&&!p.ibgp)).map(r=>`${r.prefix}/${r.len}`)));
    const starving=cl.filter(x=>[...prefixes].some(p=>!has(x,p)&&cl.some(y=>y!==x&&has(y,p)&&!peers(x).includes(y))));if(!starving.length)continue;
    const miss=[...prefixes].filter(p=>starving.some(x=>!has(x,p)));
    out.push({id:`bgp:rr:${hub.id}`,layer:'network',severity:'error',title:`iBGP split horizon: ${starving.map(x=>x.name).join(', ')} never learn ${miss.slice(0,3).join(', ')} — ${hub.name} does not reflect iBGP routes`,
     why:{beginner:`Inside one AS, a router does not pass routes learned from one internal neighbour to another. Make ${hub.name} a route reflector (or peer every router with every other).`,expert:say(hub,'bgp-neighbor',{neighbor:{ip:'X',routeReflectorClient:true}},`${hub.name} peers with ${cl.map(x=>x.name).join(', ')} but none is a route-reflector-client`)},
     evidence:miss.slice(0,4).map(p=>`${starving.map(x=>x.name).join('/')} lack ${p}`),targets:[tDev(hub.id),...starving.map(x=>tDev(x.id))],
     fix:{label:`Make ${hub.name} a route reflector for ${cl.map(x=>x.name).join(', ')}`,intents:[{device:hub.id,intent:'bgp-neighbor',params:{peers:(bgpOf(hub)!.neighbors??[]).filter(n=>n.remoteAs===asn).map(n=>({ip:n.ip,routeReflectorClient:true}))}}],
      apply:edit(hub.id,x=>{for(const n of bgpOf(x)!.neighbors)if(n.remoteAs===asn)n.routeReflectorClient=true;})}});}}}
 if(area==='vpn'){const vpn=c.vpn;
  for(const is of vpn?.issues??[]){const d=at(is.device)!;
   if(is.kind==='ldp-missing'){const ports=Object.keys(d.net?.ifaces??{}).filter(p=>{const pe=c.peer.get(d.id+'|'+p);return !!pe?.link.up&&!!(pe.peer.dev.net?.ifaces?.[pe.peer.port] as {mpls?:boolean}|undefined)?.mpls&&!(d.net?.ifaces?.[p] as {mpls?:boolean}|undefined)?.mpls;});
    out.push({id:`vpn:ldp:${d.id}`,layer:'network',severity:'error',title:`${d.name} has no MPLS/LDP on ${ports.map(p=>ifName(d,p)).join(', ')||'its core links'}: labelled VPN traffic is forwarded untagged and dropped`,why:{beginner:'Every core link on the label-switched path needs MPLS enabled at both ends, or the VPN label is lost.',expert:say(d,'mpls',{port:ports[0]},`LDP session missing; the LFIB entry toward the PE is 'untagged'`)},evidence:[is.text],targets:ports.map(p=>tPort(d.id,p)),
     fix:{label:`Enable MPLS (LDP) on ${d.name} ${ports.map(p=>ifName(d,p)).join(', ')}`,intents:ports.map(p=>({device:d.id,intent:'mpls',params:{port:p}})),apply:edit(d.id,x=>{for(const p of ports)(x.net!.ifaces![p] as {mpls?:boolean}).mpls=true;})}});continue;}
   out.push({id:`vpn:${is.kind}:${d.id}`,layer:'network',severity:'error',title:is.text,why:{beginner:is.kind==='vpnv4'?'The two PEs must run an iBGP session (loopback to loopback) and activate the VPNv4 address family on it.':'LDP needs the neighbour\'s router-id reachable in the IGP.',expert:is.text},evidence:[is.text],targets:[tDev(d.id)]});}
  // route-target mismatch between VRFs of the same name on PE pairs
  const pes=b.devices.filter(d=>Object.keys(vrfsOf(d)).length);
  for(const a of pes)for(const z of pes){if(a.id===z.id)continue;for(const [v,ca] of Object.entries(vrfsOf(a))){const cz=vrfsOf(z)[v];if(!cz)continue;const exp=ca.rtExport??[],imp=cz.rtImport??[];if(!exp.length||imp.some(r=>exp.includes(r)))continue;
    out.push({id:`vpn:rt:${a.id}:${z.id}:${v}`,layer:'network',severity:'error',title:`Route-target mismatch: ${a.name} VRF ${v} exports ${exp.join(', ')} but ${z.name} VRF ${v} imports ${imp.join(', ')||'nothing'} — ${z.name} never installs ${a.name}'s VPN routes`,
     why:{beginner:'A VRF only accepts VPN routes tagged with one of its import route-targets. Make the import on one side match the export on the other.',expert:say(z,'vrf',{name:v,rtImport:[...imp,exp[0]]},`route-target import ${exp[0]} missing in VRF ${v}`)},evidence:[`${a.name} ${v}: export ${exp.join(' ')}`,`${z.name} ${v}: import ${imp.join(' ')||'(none)'}`],targets:[tDev(a.id),tDev(z.id)],
     fix:{label:`Import ${exp[0]} into VRF ${v} on ${z.name}`,intents:[{device:z.id,intent:'vrf',params:{name:v,rtImport:[...imp,exp[0]]}}],apply:edit(z.id,x=>{const vv=(x.net as {vrfs:Record<string,{rtImport?:string[]}>}).vrfs[v];vv.rtImport=[...(vv.rtImport??[]),exp[0]];})}});}}}
 if(area==='nac'){
  for(const sw of b.devices){const S=rt.authSessions!(b,sw.id);for(const s of S){if(s.status==='authorized'||s.status==='force-authorized'||s.status==='guest'||s.cause==='no-endpoint')continue;
   const ep=c.peer.get(sw.id+'|'+s.port)?.peer.dev;const base={layer:'service' as const,severity:(s.status==='auth-fail'?'warning':'error') as 'error'|'warning', /* critical = RADIUS unusable: a failure; auth-fail / guest = a deliberate fallback, reported */evidence:[`${sw.name} ${ifName(sw,s.port)}: ${s.status} (${s.method}) — ${s.reason}`,...(s.tries??[]).map(t=>`${t.server} ${t.ip}: ${t.ok?'answered':t.why}`)],targets:[tPort(sw.id,s.port),...(ep?[tDev(ep.id)]:[])]};
   const srvs=radiusServersOf(sw);const srvDev=srvs.map(x=>ownerOf(x.ip)).find(Boolean);const title=(t:string)=>`${sw.name} ${ifName(sw,s.port)}${ep?` (${ep.name})`:''}: ${t}`;
   switch(s.cause){
    case 'radius-key':{const db=srvDev?radiusDbOf(srvDev):undefined;const key=db?.clients[0]?.key;const sv=srvs[0];
     out.push({...base,id:`nac:key:${sw.id}`,title:`${sw.name}: RADIUS shared secret does not match ${srvDev?.name??'the server'} — ${(()=>{const K=S.filter(q=>q.cause==='radius-key'),cr=K.filter(q=>q.status==='critical').length,un=K.length-cr;return [cr?`802.1X requests are silently discarded (${cr} port(s) in the critical VLAN)`:'',un?`MAB is answered with Access-Reject (${un} port(s) unauthorized)`:''].filter(Boolean).join('; ')||'requests are silently discarded';})()}`,why:{beginner:'The switch and the RADIUS server must use the same shared secret; with a different one the server ignores every request, as if it were down.',expert:say(sw,'radius-server',{name:sv?.name,ip:sv?.ip,key:key??'<server key>'},'key mismatch: bad Request Authenticator')},
      ...(key&&sv?{fix:{label:`Use the server's shared secret for ${sv.name} on ${sw.name}`,intents:[{device:sw.id,intent:'radius-server',params:{name:sv.name,ip:sv.ip,key}}],apply:edit(sw.id,x=>{for(const l of [(x.net as {radius?:{servers?:{name:string;key:string}[]}}).radius?.servers,(x.net as {aaa?:{radius?:{name:string;key:string}[]}}).aaa?.radius])for(const y of l??[])if(y.name===sv.name)y.key=key;})}}:{})});break;}
    case 'radius-unreachable':out.push({...base,id:`nac:dead:${sw.id}`,title:`${sw.name}: no RADIUS server answers — ${S.filter(q=>q.cause==='radius-unreachable').length} port(s) ${s.status==='critical'?'in the critical VLAN':'unauthorized'}`,why:{beginner:`${sw.name} cannot reach its RADIUS server, so nobody can log in. Check the path from the switch's management address to the server (routing, VLAN, ACLs, server port).`,expert:s.reason},
     ...(s.status!=='critical'?{fix:{label:`Add a critical VLAN on ${ifName(sw,s.port)} so the port stays usable while RADIUS is down`,intents:[{device:sw.id,intent:'dot1x',params:{port:s.port,criticalVlan:1}}],gui:['Restore reachability to the RADIUS server (Simulation: ping it from the switch)']}}:{})});break;
    case 'radius-no-service':out.push({...base,id:`nac:svc:${sw.id}`,title:title(`${srvDev?.name??'the server'} runs no RADIUS service`),why:{beginner:'Enable the AAA/RADIUS service on the server and add the switch as a client.',expert:s.reason}});break;
    case 'bad-credentials':case 'unknown-user':{const supp=(ep?.net?.host as {dot1x?:{user:string;password:string}}|undefined)?.dot1x;
     out.push({...base,id:`nac:cred:${sw.id}:${s.port}`,title:title(s.cause==='unknown-user'?`RADIUS rejects unknown user ${s.user}`:`RADIUS rejects ${s.user}: wrong password`),why:{beginner:`The user name and password ${ep?.name??'the device'} sends must exist on the RADIUS server.`,expert:s.reason},
      ...(srvDev&&supp?{fix:{label:s.cause==='unknown-user'?`Add user ${supp.user} on ${srvDev.name}`:`Correct ${supp.user}'s password on ${ep!.name}`,intents:[],gui:[s.cause==='unknown-user'?`${srvDev.name} → Services → AAA/RADIUS → add user ${supp.user}`:`${ep!.name} → Desktop → 802.1X → re-enter the password`],
       apply:s.cause==='unknown-user'?edit(srvDev.id,x=>{const r=(x.net!.services as {radius?:{users:{user:string;password:string}[]}}).radius;if(r)r.users.push({user:supp.user,password:supp.password});}):(bb:Board)=>{const db=radiusDbOf(srvDev);const u=db?.users.find(q=>q.user===supp.user);return u?edit(ep!.id,x=>{(x.net!.host as unknown as {dot1x:{password:string}}).dot1x.password=u.password;})(bb):bb;}}}:{})});break;}
    case 'mab-unknown':out.push({...base,id:`nac:mab:${sw.id}:${s.port}`,title:title(`MAC ${s.mac} is not in the MAB database`),why:{beginner:'Devices without 802.1X (printers, phones, cameras) log in by MAC address: add this MAC on the RADIUS server, or give the port a guest VLAN.',expert:s.reason},
     ...(srvDev?{fix:{label:`Add ${s.mac} to the MAB list on ${srvDev.name}`,intents:[],gui:[`${srvDev.name} → Services → RADIUS → MAB → add ${s.mac}`],apply:edit(srvDev.id,x=>{const r=(x.net!.services as {radius?:{mab:{mac:string}[]}}).radius;if(r)r.mab.push({mac:s.mac});})}}:{})});break;
    case 'no-supplicant':case 'no-method':out.push({...base,id:`nac:supp:${sw.id}:${s.port}`,title:title(`${ep?.name??'the endpoint'} does not speak 802.1X and the port has no MAB / guest VLAN`),why:{beginner:'Turn on MAB on the port (log in by MAC address) or give it a guest VLAN for devices without 802.1X.',expert:s.reason},
     fix:{label:`Enable MAB on ${sw.name} ${ifName(sw,s.port)}`,intents:[{device:sw.id,intent:'dot1x',params:{port:s.port,mab:true}}],apply:edit(sw.id,x=>{(x.net!.ifaces![s.port] as {auth:{mab?:boolean}}).auth.mab=true;})}});break;
    case 'system-auth-off':out.push({...base,id:`nac:sys:${sw.id}`,title:title('802.1X is globally disabled (dot1x system-auth-control)'),why:{beginner:'Port settings do nothing until 802.1X is switched on globally.',expert:s.reason},fix:{label:`Enable dot1x system-auth-control on ${sw.name}`,intents:[{device:sw.id,intent:'dot1x',params:{system:true}}],apply:edit(sw.id,x=>{(x.net as {dot1xSystemAuth?:boolean}).dot1xSystemAuth=true;})}});break;
    case 'no-aaa-method':out.push({...base,id:`nac:aaa:${sw.id}`,title:title('no AAA method list for 802.1X'),why:{beginner:'The switch needs to be told to send 802.1X logins to RADIUS.',expert:'aaa new-model / aaa authentication dot1x default group radius'},fix:{label:`Add aaa authentication dot1x default group radius on ${sw.name}`,intents:[{device:sw.id,intent:'aaa',params:{dot1x:['group radius']}}],apply:edit(sw.id,x=>{const a=((x.net as {aaa?:Record<string,unknown>}).aaa??={}) as {newModel?:boolean;dot1x?:string[]};a.newModel=true;a.dot1x=['group radius'];})}});break;
    default:out.push({...base,id:`nac:${s.cause??'x'}:${sw.id}:${s.port}`,title:title(s.reason),why:{beginner:'The port is not authorized.',expert:s.reason}});}}}}
 if(area==='mcast'){const seen=new Set<string>();
  for(const is of rt.mcastIssues!(b)){const k=is.kind+is.device;if(seen.has(k))continue;seen.add(k);const d=at(is.device);
   if(is.kind==='no-rp'){const rp=b.devices.map(x=>(x.net as {pimRp?:{address:string}}|undefined)?.pimRp?.address).find(Boolean);
    out.push({id:`mcast:rp:${is.device}`,layer:'network',severity:'error',title:is.text,why:{beginner:'In PIM sparse mode every router must know the Rendezvous Point, or receivers and sources never meet.',expert:say(d,'pim-rp',{address:rp??'<RP>'},'no RP mapping for the group')},evidence:[is.text],targets:[tDev(is.device)],
     ...(rp?{fix:{label:`Point ${d?.name} at RP ${rp}`,intents:[{device:is.device,intent:'pim-rp',params:{address:rp}}],apply:edit(is.device,x=>{(x.net as {pimRp?:{address:string}}).pimRp={address:rp};})}}:{})});continue;}
   const m=/no PIM neighbor at (\S+) on (\S+)|(\S+) (?:\(toward \S+\) )?does not run PIM|RPF failure on (\S+): (\S+) toward \S+ does not run PIM/.exec(is.text);
   let fixDev:Device|undefined,fixPort:string|undefined;
   if(m?.[1]){const o=[...c.ifs.values()].flat().find(i=>i.ip===m[1]);if(o){fixDev=o.dev;fixPort=o.port;}}
   else if(m?.[4]&&m[5]){const dd=b.devices.find(x=>x.name===m[4]);const i=dd?(c.ifs.get(dd.id)??[]).find(q=>q.name===m[5]):undefined;if(i){fixDev=dd;fixPort=i.port;}}
   if(is.kind==='no-pim-lan'&&d){const nic=(c.ifs.get(d.id)??[]).find(i=>i.kind==='nic'&&i.ip);const gw=(d.net?.host as {gateway?:string}|undefined)?.gateway;const g=gw?[...c.ifs.values()].flat().find(i=>i.ip===gw):undefined;if(g&&nic){fixDev=g.dev;fixPort=g.port??(g.kind==='svi'?`Vlan${g.vlan}`:undefined);}}
   out.push({id:`mcast:${is.kind}:${is.device}`,layer:'network',severity:'error',title:is.text,why:{beginner:'Every router interface on the path from the receivers to the RP (and to the source) must run PIM sparse mode.',expert:fixDev?say(fixDev,'pim',{port:fixPort},`enable PIM on ${fixDev.name} ${fixPort}`):is.text},evidence:[is.text],targets:[tDev(is.device),...(fixDev&&fixPort?[tPort(fixDev.id,fixPort)]:[])],
    ...(fixDev&&fixPort?{fix:{label:`Enable PIM sparse mode on ${fixDev.name} ${fixPort.startsWith('Vlan')?fixPort:ifName(fixDev,fixPort)}`,intents:[{device:fixDev.id,intent:'pim',params:{port:fixPort}}],apply:edit(fixDev.id,x=>{const n=x.net as {multicastRouting?:boolean;ifaces?:Record<string,{pim?:string}>;svis?:Record<string,{pim?:string}>};n.multicastRouting=true;if(fixPort!.startsWith('Vlan')){const s=n.svis?.[fixPort!.slice(4)];if(s)s.pim='sparse-mode';}else{n.ifaces??={};n.ifaces[fixPort!]={...(n.ifaces[fixPort!]??{}),pim:'sparse-mode'};}})}}:{})});}}
 {const seen=new Set<string>();return out.filter(f=>{if(seen.has(f.id))return false;seen.add(f.id);return true;});}}
