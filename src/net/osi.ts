/* OSI layer view: what happens at each of the 7 layers for traffic from a device to a target, using the
   live forwarding model (same path, VLANs, STP, routes, ACLs as ping/traffic). Pure. */
import type {Board,Device} from '../board.ts';
import {at} from '../board.ts';
import {portOptic,linkDetail} from '../hardware.ts';
import {buildCtx,ifName,isHostDev,isRouterDev,isL2Port,lookupRoute,stpStateOf,flavorOf,hostAddressOf} from './topology.ts';
import {simulateTraffic} from './traffic.ts';
import {portProfile} from '../switching.ts';
import {createNetRuntime,type AppRequest} from './engine.ts';
import {isIp,maskLen} from './ip.ts';

export type OsiLayer={n:1|2|3|4|5|6|7;name:string;summary:string;hops:{device:string;detail:string}[];blocked?:boolean};
const APP:Record<string,{proto:'tcp'|'udp'|'icmp';port?:number;l5:string;l6:string;l7:string}>={
 icmp:{proto:'icmp',l5:'No session layer: ICMP is connectionless.',l6:'Binary ICMP payload, no encryption.',l7:'ping (ICMP echo) — diagnostic, no application protocol.'},
 dns:{proto:'udp',port:53,l5:'No session: one query/response datagram pair matched by transaction ID.',l6:'DNS wire format (labels, binary), unencrypted.',l7:'DNS: resolve a name to an A record.'},
 http:{proto:'tcp',port:80,l5:'TCP session opened by SYN / SYN-ACK / ACK, closed with FIN.',l6:'ASCII/UTF-8 HTTP text, unencrypted (anyone on the path can read it).',l7:'HTTP GET / → 200 OK.'},
 https:{proto:'tcp',port:443,l5:'TCP session + TLS 1.3 session (ClientHello/ServerHello).',l6:'TLS encryption (AES-GCM) and X.509 certificate.',l7:'HTTPS GET / over TLS.'},
 ssh:{proto:'tcp',port:22,l5:'TCP session + SSH session (banner, key exchange, authentication, channel).',l6:'SSH encryption (curve25519 key exchange, AES).',l7:'SSH remote CLI login.'},
 telnet:{proto:'tcp',port:23,l5:'TCP session + Telnet virtual terminal.',l6:'NVT ASCII, no encryption — passwords cross the wire in clear text.',l7:'Telnet remote CLI login.'},
 ntp:{proto:'udp',port:123,l5:'No session (client/server request–response).',l6:'NTP binary timestamps.',l7:'NTP clock synchronization.'},
 snmp:{proto:'udp',port:161,l5:'No session (request/response by request-id).',l6:'ASN.1 BER encoding; v2c community is clear text.',l7:'SNMP get sysName.0.'},
 syslog:{proto:'udp',port:514,l5:'No session — one-way messages.',l6:'ASCII syslog text.',l7:'Syslog event delivery.'},
 tftp:{proto:'udp',port:69,l5:'Lock-step transfer by block number (no real session).',l6:'Octet (binary) mode.',l7:'TFTP file read.'},
 ftp:{proto:'tcp',port:21,l5:'TCP control session (port 21) + data connections.',l6:'ASCII commands, clear text credentials.',l7:'FTP login and file transfer.'},
};
const LAYER_NAMES=['Physical','Data Link','Network','Transport','Session','Presentation','Application'] as const;
const initTtl=(d:Device)=>d.kind==='workstation'&&!/^(g\d-|camera)/i.test(String(d.modelKey??''))?128:isHostDev(d)||['junos','sonic'].includes(flavorOf(d))?64:255;

export function osiView(board:Board,fromId:string,toTargetIp:string,app='icmp'):{layers:OsiLayer[];ok:boolean;reason?:string}{
 const c=buildCtx(board),a=APP[app]??APP.icmp,src=at(board,fromId);
 const L:OsiLayer[]=LAYER_NAMES.map((name,i)=>({n:(i+1) as OsiLayer['n'],name,summary:'',hops:[]}));
 if(!src)return {layers:L,ok:false,reason:'unknown device'};
 const r=simulateTraffic(board,[{id:'osi',src:fromId,dst:toTargetIp,proto:a.proto,...(a.port?{dport:a.port}:{}),rateMbps:0}]).flows[0];
 const nm=(id:string)=>at(board,id)?.name??id;
 const linkOf=(cable:string)=>c.links.find(l=>l.cables.includes(cable)||l.members?.some(m=>m.cable===cable));
 // L1
 for(const h of r.path){if(!h.cable)continue;const l=linkOf(h.cable);const d=at(board,h.device)!;const cb=board.cables.find(x=>x.id===h.cable);
  if(!l||!cb){L[0].hops.push({device:h.device,detail:`${ifName(d,h.outPort??'')} → cable ${h.cable}`});continue;}
  const far=l.a.dev.id===h.device?l.b:l.a,near=l.a.dev.id===h.device?l.a:l.b,dup=d.net?.ifaces?.[near.port]?.duplex??'full';
  const optic=near.port.startsWith('Fo')?`, optic ${portOptic(d,near.port)}`:', RJ-45';
  L[0].hops.push({device:h.device,detail:`${ifName(d,near.port)} → ${far.dev.name} ${ifName(far.dev,far.port)}: ${cb.type??cb.media}${optic}, ${l.speed>=1000?l.speed/1000+' Gb/s':l.speed+' Mb/s'} ${dup}-duplex${l.cables.length>1&&!l.members?` via ${l.cables.length-1} passive patch panel hop(s)`:''}${l.members?` (EtherChannel, ${l.members.length} members)`:''} — ${linkDetail(board,cb).reason}`});}
 L[0].summary=`${L[0].hops.length} cable segment(s): bits as electrical/optical signals.`;
 // L2 + L3
 let ttl=initTtl(src),routed=0;
 for(const h of r.path){const d=at(board,h.device)!;
  const accV=(p?:string)=>{if(!p||!isL2Port(d,p))return undefined;const pr=portProfile(d,p);return pr.mode==='access'?pr.vlan:undefined;};
  const inV=accV(h.inPort),outV=accV(h.outPort);
  if(d.kind==='switch'&&isRouterDev(d)&&h.inPort&&h.outPort&&inV!==undefined&&outV!==undefined&&inV!==outV){routed++;ttl--;const rt=lookupRoute(c,d,toTargetIp);
   L[1].hops.push({device:d.id,detail:`L3 switch: frame in ${ifName(d,h.inPort)} (VLAN ${inV}) addressed to SVI Vlan${inV}; re-framed out ${ifName(d,h.outPort)} in VLAN ${outV} with src MAC of Vlan${outV}.`});
   L[2].hops.push({device:d.id,detail:`Routes between SVIs: TTL ${ttl+1}→${ttl}; route ${rt?`${rt.code} ${rt.prefix}/${maskLen(rt.mask)}${rt.nextHop?` via ${rt.nextHop}`:''} [${rt.ad}/${rt.metric}] out ${rt.iface}`:'?'}; ARP for ${rt?.nextHop??toTargetIp}.`});continue;}
  if(d.kind==='switch'&&h.inPort&&h.outPort&&isL2Port(d,h.inPort)&&isL2Port(d,h.outPort)){const v=inV??h.vlan;const st=v!==undefined?stpStateOf(c,d,h.outPort,v):undefined;
   L[1].hops.push({device:d.id,detail:`Switch: frame in ${ifName(d,h.inPort)} → out ${ifName(d,h.outPort)}${v!==undefined?` in VLAN ${v}`:''}; MAC table lookup on destination MAC; STP ${st?`${st.role}/${st.state}`:'forwarding'} on egress.`});continue;}
  const l3=c.ifs.get(d.id)??[];
  if(isHostDev(d)&&h.device===fromId){const ha=hostAddressOf(d),nic=l3[0];L[1].hops.push({device:d.id,detail:`Builds Ethernet II frame, src MAC ${nic?.mac}, untagged.`});L[2].hops.push({device:d.id,detail:`IP src ${nic?.ip} dst ${toTargetIp}, TTL ${ttl}; next hop ${ha.gateway&&nic?.mask&&!sameSubnet(nic.ip!,toTargetIp,nic.mask)?`default gateway ${ha.gateway}`:'directly connected'} (resolved by ARP).`});continue;}
  if(h.device!==fromId&&(isRouterDev(d))&&h.outPort){routed++;ttl--;const rt=lookupRoute(c,d,toTargetIp);const out=l3.find(i=>i.name===rt?.iface);
   L[2].hops.push({device:d.id,detail:`Router: TTL ${ttl+1}→${ttl}; route ${rt?`${rt.code} ${rt.prefix}/${maskLen(rt.mask)}${rt.nextHop?` via ${rt.nextHop}`:''} [${rt.ad}/${rt.metric}] out ${rt.iface}`:'?'}; ARP for ${rt?.nextHop??toTargetIp}.`});
   L[1].hops.push({device:d.id,detail:`Router rewrites the Ethernet header: new src MAC ${out?.mac??'?'}${out?.kind==='sub'?`, 802.1Q tag ${out.vlan}`:''}.`});continue;}
  if(h.device!==fromId&&!h.outPort)L[2].hops.push({device:d.id,detail:`Destination ${toTargetIp} reached after ${routed} routed hop(s); TTL ${ttl}.`});}
 L[1].summary=`Ethernet frames hop-by-hop; MAC addresses change at every router, VLAN tags only on trunks.`;
 L[2].summary=`IPv4 ${l3src(c,src)} → ${toTargetIp}: ${r.hops} routed hop(s), initial TTL ${initTtl(src)}.`;
 // L4–L7
 L[3].summary=a.proto==='tcp'?`TCP port ${a.port}: 3-way handshake (SYN, SYN-ACK, ACK), sequenced and acknowledged.`:a.proto==='udp'?`UDP port ${a.port}: connectionless datagrams, no handshake.`:'ICMP rides directly on IP (no transport ports).';
 L[4].summary=a.l5;L[5].summary=a.l6;L[6].summary=a.l7;
 if(!r.ok){const why=r.reason??'unknown';const n=/ACL/.test(why)?(/port|tcp|udp/.test(why)||a.port?4:3):/carrier|link down|powered|cable|optic|err-disabled/i.test(why)?1:/VLAN|trunk|STP|access port|broadcast domain|native|ARP/i.test(why)?2:3;
  const ly=L[n-1];ly.blocked=true;ly.summary=`BLOCKED at Layer ${n}: ${why}`;const last=r.path[r.path.length-1];ly.hops.push({device:last?.device??fromId,detail:`✖ ${why}`});
  for(const x of L)if(x.n>n){x.summary=`Not reached (traffic stops at Layer ${n}). Would be: ${x.summary}`;}}
 else if(app!=='icmp'&&APP[app]){
  // L4–L7 from a real application exchange on a scratch runtime (does the target listen? ACL on the port? login?)
  const res=createNetRuntime().request(board,fromId,{app:app as AppRequest['app'],target:toTargetIp});const why=res.app.summary;
  const tcp=res.events.filter(e=>e.headers?.some(h=>h.layer==='TCP')).map(e=>e.headers!.find(h=>h.layer==='TCP')!.fields.find(f=>f[0]==='Flags')![1]).filter((f,i,x)=>i===0||x[i-1]!==f);
  L[3].hops.push({device:fromId,detail:a.proto==='tcp'?`TCP ${tcp.join(' → ')||'(no segments)'} to ${toTargetIp}:${a.port}`:`UDP → ${toTargetIp}:${a.port}`});
  const tgt=r.path[r.path.length-1]?.device??fromId;
  const stop=(n:4|5|6|7,msg:string)=>{const ly=L[n-1];ly.blocked=true;ly.summary=`BLOCKED at Layer ${n}: ${msg}`;ly.hops.push({device:tgt,detail:`✖ ${msg}`});for(const x of L)if(x.n>n)x.summary=`Not reached (stops at Layer ${n}). Would be: ${x.summary}`;};
  if(!res.app.ok){
   /* a login list that drops the SYN (EOS / AOS-CX / Junos / FortiOS) or a gateway list (PROTECT-MGMT): blocked by a filter, not a missing service (checker, 2026-12-13) */
   if(/timed out; remote host not responding \(/.test(why)||/administratively prohibited/i.test(why))stop(4,why.split('\n')[0]);
   else if(/refused|RST|unreachable|closed|no response|no DNS service|agent not configured/i.test(why)&&!/transport input|access-class|domain-name/.test(why))stop(4,`${at(board,tgt)?.name??toTargetIp} has no ${app.toUpperCase()} service on ${a.proto}/${a.port} — ${why}`);
   else if(/prohibited|ACL/.test(why))stop(4,why);
   else if(/domain-name and an RSA key/.test(why))stop(6,why);
   else if(/transport input|access-class/.test(why))stop(5,why);
   else{L[6].summary=`${L[6].summary} Server reached; ${why}`;L[6].hops.push({device:tgt,detail:why});}}
  else{L[6].summary=`${L[6].summary} Result: ${why}`;L[6].hops.push({device:tgt,detail:why});if(res.app.session)L[4].hops.push({device:tgt,detail:`session open as ${res.app.session.user||'(line password)'}`});}}
 else L[3].hops.push({device:fromId,detail:'ICMP echo request/reply'});
 void nm;return {layers:L,ok:r.ok,...(r.ok?{}:{reason:r.reason})};
}
const sameSubnet=(a:string,b:string,m:string)=>{const n=(s:string)=>s.split('.').reduce((x,y)=>x*256+Number(y),0),mm=n(m);return Math.floor(n(a)/1)%1===0&&((n(a)&mm)>>>0)===((n(b)&mm)>>>0);};
const l3src=(c:ReturnType<typeof buildCtx>,d:Device)=>(c.ifs.get(d.id)??[]).find(i=>i.ip&&isIp(i.ip))?.ip??'?';
