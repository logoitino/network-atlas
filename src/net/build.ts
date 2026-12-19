/* Build-from-scratch planner for the advisor: infers a design from the cabled topology alone (roles, blocks, VLANs,
   addressing, routing, NAT, DHCP, Wi-Fi, management) and turns each unmet part into an ordered step with an exact
   per-vendor CLI, a verify command and a reason. Pure: every step's apply returns a new board. */
import type {Board,Device,PortProfile} from '../board.ts';
import {ports} from '../board.ts';
import type {NetConfig,IfaceCfg,DhcpPool,Acl,HaCfg} from './types.ts';
import {topoKey,revFps,buildCtx,ifName,isHostDev,voiceOf,hasRadio,stpIsMst,type Ctx,type Link} from './topology.ts';
import {flavorOf} from '../cli/common.ts';
import {portProfile} from '../switching.ts';
import {ifExtra} from './features.ts';
import {mgmtGate,restrictLines,restrictState,RESTRICT_OS,PROTECT_MGMT_ACL,protectMgmtAcl} from './mgmtAccess.ts';
import {plugCable} from '../liveGuide.ts';
import {hostNicName,hostOs} from '../hostShell.ts';
import {linkDetail,scopeMemo} from '../hardware.ts';
import type {CableType} from '../board.ts';
/** First free port pair (and cable type) that gives a working link between two devices. */
function findUplink(b:Board,x:Device,y:Device):{a:{device:string;port:string};b:{device:string;port:string};type:CableType}|undefined{
 const used=new Set(b.cables.flatMap(cb=>[cb.a.device+'|'+cb.a.port,cb.b.device+'|'+cb.b.port]));const free=(d:Device)=>ports(d).filter(p=>!used.has(d.id+'|'+p)&&!d.disabled.includes(p));
 const types:CableType[]=['os2-lc-lc','om4-lc-lc','qsfp28-dac','sfp28-dac','cat6a-ethernet'];
 for(const p of free(x).filter(p=>p.startsWith('Fo')).concat(free(x).filter(p=>!p.startsWith('Fo'))))for(const q of free(y))for(const t of types){let r;try{r=plugCable(b,{device:x.id,port:p},{device:y.id,port:q},t);}catch{continue;}if(!r.board)continue;const nc=r.board.cables.find(cb=>!b.cables.some(o=>o.id===cb.id));if(nc&&linkDetail(r.board,nc).up)return {a:{device:x.id,port:p},b:{device:y.id,port:q},type:t};}
}

export type BuildStep={id:string;phase:string;priority:number;title:string;why:string;device:string;port?:string;
 cli:{device:string;lines:string[]}[];verify:{device:string;command:string};apply:(b:Board)=>Board;done:boolean;check?:()=>boolean};
type Nb={peer:Device;port:string;peerPort:string};
type Block={key:string;idx:number;home:boolean;kind:'svi'|'sub'|'port';gws:Device[];gwPort?:string;vlans:number[];hosts:Device[];sws:Set<string>;trunkPorts:{dev:Device;port:string}[];/** carries the management VLAN 99 */mgmt?:boolean};
export type Design={mode:'campus'|'dc'|'none';provider:Device[];edges:Device[];l3:Device[];access:Device[];blocks:Block[];
 p2p:{a:Device;pa:string;b:Device;pb:string;ipA:string;ipB:string;mask?:string}[];wan:{edge:Device;port:string;ip:string;mask:string;gw:string}[];loop:Map<string,string>;
 hostVlan:Map<string,number>;dhcpServer:Map<string,Device>;useOspf:boolean;asn:Map<string,number>;needCable:{edge:Device;to:Device[]}[];
 /** FortiGate HA pairs: primary `a`, secondary `b`, joined by the heartbeat link pa–pb (B6-3) */ha:{a:Device;pa:string;b:Device;pb:string}[]};

const VL={data:10,voice:20,guest:30,cameras:40,servers:50,mgmt:99};
const n2=(s:string)=>s.split('.').map(Number);const ipAdd=(net:string,k:number)=>{const p=n2(net);const v=((p[0]<<24)>>>0)+(p[1]<<16)+(p[2]<<8)+p[3]+k;return [v>>>24,(v>>>16)&255,(v>>>8)&255,v&255].join('.');};
const isProvider=(c:Ctx,d:Device)=>(c.b.sites??[]).some(st=>st.id===d.site&&st.kind==='isp')||((d.kind==='router'||d.kind==='firewall'||d.kind==='server'||d.kind==='switch')&&(/\b(internet|isp)\b/i.test(d.name)||(c.ifs.get(d.id)??[]).some(i=>i.ip==='8.8.8.8'||i.ip==='1.1.1.1')));
const DC_FLAV=new Set(['sonic','nxos','eos']);
/** Edges that serve DHCP to relayed (remote) subnets; firewalls (FortiOS, PAN-OS, FTD) serve only their own interfaces, so the block's first gateway hosts the pools instead. */
const RELAY_SERVER=new Set(['ios','nxos','eos','junos','aruba']);
const isGuest=(d:Device)=>/guest/i.test(d.name);
/** a camera: the planners draw one as a host named CAM-n (enterprise B1-CAM-1) and put it in VLAN 40, CAMERAS (HANDOFF 8b) */
/* a camera by name (the planners' CAM-n) or by model (a UniFi G5 placed by hand keeps its own name; 2026-12-13) */
const isCam=(d:Device)=>/(^|-)CAM-\d|camera/i.test(d.name)||(d.kind==='workstation'&&/^g5-(bullet|dome)/.test(String(d.modelKey??'')));
/** Stable order by id: hostnames change during the build (factory 'Switch' → CORE-1), the design must not. */
const byName=(a:Device,b:Device)=>a.id<b.id?-1:a.id>b.id?1:0;

function neighbours(c:Ctx):Map<string,Nb[]>{const m=new Map<string,Nb[]>();const add=(x:Link['a'],y:Link['a'])=>{const l=m.get(x.dev.id)??[];l.push({peer:y.dev,port:x.port,peerPort:y.port});m.set(x.dev.id,l);};
 for(const l of c.links){if(l.stack||l.wifi)continue;if(l.members?.length){for(const mm of l.members){add({dev:l.a.dev,port:mm.a},{dev:l.b.dev,port:mm.b});add({dev:l.b.dev,port:mm.b},{dev:l.a.dev,port:mm.a});}continue;}add(l.a,l.b);add(l.b,l.a);}
 for(const l of m.values())l.sort((x,y)=>x.port<y.port?-1:1);return m;}

/** Infer the intended design from cabling alone (never from current config, so the plan is stable while it is applied). */
export function inferDesign(b:Board):Design{
 const c=buildCtx(b),nb=neighbours(c),N=(d:Device)=>nb.get(d.id)??[];
 const empty:Design={mode:'none',provider:[],edges:[],l3:[],access:[],blocks:[],p2p:[],wan:[],loop:new Map(),hostVlan:new Map(),dhcpServer:new Map(),useOspf:false,asn:new Map(),needCable:[],ha:[]};
 const provider=b.devices.filter(d=>isProvider(c,d)),inet=new Set(provider.map(d=>d.id));
 // a carrier's PE comes configured by the carrier: we address our side of its links from its addresses and never configure it
 const carrier=b.devices.filter(d=>(d.kind==='router'||d.kind==='switch')&&!inet.has(d.id)&&/carrier|\bmpls\b/i.test(d.name)&&Object.values(d.net?.ifaces??{}).some(f=>f.ip));
 const P=new Set([...inet,...carrier.map(d=>d.id)]);
 const hosts=b.devices.filter(d=>isHostDev(d)&&!P.has(d.id));
 const sws=b.devices.filter(d=>d.kind==='switch'&&!P.has(d.id)).sort(byName);
 const hasHost=(d:Device)=>N(d).some(x=>isHostDev(x.peer)&&!P.has(x.peer.id));
 /* an HA pair (B6-3): two FortiGates of one model cabled straight to each other (the heartbeat link, FGCP hbdev) are one logical firewall.
    FGCP copies the primary's configuration to the secondary, so the build configures the primary and joins the pair: it never addresses
    the heartbeat link or gives the secondary a WAN, NAT, routing or SSH step of its own (it had no inside interface to put SSH on).
    A pair serves the same neighbours (each unit cabled to the same ISP / switches), or is already configured as one; a FortiGate behind
    another with a LAN of its own is a segmentation firewall and is routed (checker round 1) */
 const ha:Design['ha']=[],haSec=new Set<string>();for(const x of b.devices.filter(d=>d.kind==='firewall'&&!P.has(d.id)&&flavorOf(d)==='fortios').sort(byName))for(const n of N(x)){const y=n.peer;
  const nbs=(d:Device)=>[...new Set(N(d).map(m=>m.peer.id).filter(id=>id!==x.id&&id!==y.id))].sort().join(),twins=nbs(x)!==''&&nbs(x)===nbs(y),cfg=!!(x.net?.ha&&y.net?.ha);
  if(y.kind==='firewall'&&byName(x,y)<0&&(y.modelKey??'')===(x.modelKey??'')&&flavorOf(y)==='fortios'&&!P.has(y.id)&&(twins||cfg)&&![x.id,y.id].some(id=>haSec.has(id)||ha.some(h=>h.a.id===id))){ha.push({a:x,pa:n.port,b:y,pb:n.peerPort});haSec.add(y.id);}}
 const edges=b.devices.filter(d=>(d.kind==='router'||d.kind==='firewall')&&!P.has(d.id)&&!haSec.has(d.id)&&N(d).some(x=>inet.has(x.peer.id))).sort(byName);
 // a data centre: every endpoint is a server; the fabric is the switches with two or more switch links (an out-of-band management switch has one uplink)
 const serverOnly=hosts.length>0&&hosts.every(h=>h.kind==='server');const swLinks=(x:Device)=>N(x).filter(y=>y.peer.kind==='switch').length;
 /* a user endpoint (PC, phone, AP…) makes a board a campus, unless it sits only on the out-of-band network: a switch that other devices
    reach on their Mgmt / Management port more than it has other links (a DC's management PC; an access switch that
    also takes a firewall's Mgmt port keeps its users; checker, 2026-12-11) */
 const MGP=/^(Mgmt|Management)/i;
 /* OOB when the devices reaching it on their Mgmt port outnumber all its other links (uplinks, users, servers): a DC's OOB switch may
    also have a data uplink into the fabric and an NMS (HANDOFF 8b edge case, B5), while an access switch that takes a firewall pair's
    Mgmt ports keeps its users and uplink and stays an access switch (checker round 1: counting only switch links made it OOB) */
 /* …and a switch with Mgmt peers but no data link to another switch is OOB whatever hosts sit on it (a jump PC and an NMS on a small
    DC's OOB switch; checker round 2) */
 const oob=new Set(sws.filter(s=>{const m=N(s).filter(y=>MGP.test(y.peerPort)).length,data=N(s).filter(y=>!MGP.test(y.peerPort)&&!MGP.test(y.port));return m>0&&(!data.some(y=>y.peer.kind==='switch')||m>data.length);}).map(s=>s.id));
 const userEnd=(h:Device)=>h.kind!=='server'&&!(N(h).length>0&&N(h).every(n=>oob.has(n.peer.id)));
 const dcSw=serverOnly?sws.filter(x=>swLinks(x)>=2):sws.filter(x=>DC_FLAV.has(flavorOf(x))),dc=dcSw.length>=2&&dcSw.length*2>=sws.length&&(serverOnly||(!hosts.some(userEnd)&&dcSw.every(x=>DC_FLAV.has(flavorOf(x)))));
 /* the DC-flavour rule (FBOSS / NX-OS / EOS) only for a fabric with no user endpoints yet: PCs, phones or APs make it a campus,
    whatever the switch OS (an all-Arista campus was built as an eBGP fabric; HANDOFF 8b, docs/PLAN-arista-campus-dc.md) */
 let l3sw:Device[],access:Device[];
 const routable=(d:Device)=>!['unifi','webui','none'].includes(flavorOf(d));
 if(dc){l3sw=dcSw;access=sws.filter(s=>!dcSw.includes(s));} // non-fabric switches in a DC are the out-of-band management network
 else{l3sw=sws.filter(s=>routable(s)&&((!hasHost(s)&&N(s).some(x=>x.peer.kind==='switch'||x.peer.kind==='router'||x.peer.kind==='firewall'))||N(s).filter(x=>x.peer.kind==='switch').length>=3));access=sws.filter(s=>!l3sw.includes(s));}
 if(!dc&&!edges.length)return empty;
 const routers=b.devices.filter(d=>(d.kind==='router'||d.kind==='firewall')&&!P.has(d.id)&&!haSec.has(d.id)).sort(byName);
 const l3=[...new Set([...edges,...routers,...l3sw])].sort(byName),L3=new Set(l3.map(d=>d.id));
 const home=!dc&&edges.length===1&&!l3sw.length&&['webui','unifi','none'].includes(flavorOf(edges[0]))||(!dc&&edges.length===1&&/wi-?fi router|home/i.test(edges[0].name)&&!l3sw.length);
 const hostVlan=new Map<string,number>();for(const h of hosts){const v=h.kind==='server'?VL.servers:h.kind==='phone'?VL.voice:isGuest(h)?VL.guest:isCam(h)?VL.cameras:VL.data;hostVlan.set(h.id,home?(v===VL.guest?30:1):v);}
 // ---- blocks: L2 islands of access switches (+ hosts directly on an L3 device), grouped by their gateway(s)
 const blocksBy=new Map<string,Block>();const getBlock=(key:string,gws:Device[],kind:Block['kind'],gwPort?:string)=>{let k=blocksBy.get(key);if(!k){k={key,idx:0,home,kind,gws,gwPort,vlans:[],hosts:[],sws:new Set(),trunkPorts:[]};blocksBy.set(key,k);}return k;};
 const seen=new Set<string>();
 for(const s of access){if(seen.has(s.id))continue;const isl:Device[]=[],q=[s];seen.add(s.id);while(q.length){const x=q.shift()!;isl.push(x);for(const n of N(x))if(n.peer.kind==='switch'&&access.includes(n.peer)&&!seen.has(n.peer.id)){seen.add(n.peer.id);q.push(n.peer);}}
  const att:{dev:Device;port:string;from:Device;fromPort:string}[]=[];for(const x of isl)for(const n of N(x))if(L3.has(n.peer.id))att.push({dev:n.peer,port:n.peerPort,from:x,fromPort:n.port});
  const swGw=[...new Set(att.filter(a=>a.dev.kind==='switch').map(a=>a.dev))].sort(byName);let blk:Block|undefined;
  if(swGw.length)blk=getBlock(swGw.map(d=>d.id).join(',')+(dc?'#oob':''),swGw,'svi');
  else if(att.length){const a=att.sort((x,y)=>byName(x.dev,y.dev)||(x.port<y.port?-1:1))[0];blk=getBlock(`${a.dev.id}|${a.port}`,[a.dev],'sub',a.port);}
  if(!blk)continue;for(const x of isl){blk.sws.add(x.id);for(const n of N(x))if(isHostDev(n.peer)&&!P.has(n.peer.id))blk.hosts.push(n.peer);}
  for(const a of att)if(blk.gws.includes(a.dev))blk.trunkPorts.push({dev:a.dev,port:a.port},{dev:a.from,port:a.fromPort});}
 /* Layer 3 switches that serve the same hosts form one block (one subnet): a server bonded to both leaves of a pair, and
    (in a fabric) leaves joined by a peer link (MLAG / vPC) */
 const par=new Map<string,string>();const fnd=(k:string):string=>{let r=k;while(par.get(r)&&par.get(r)!==r)r=par.get(r)!;return r;};const uni=(a:string,z:string)=>{const A=fnd(a),Z=fnd(z);if(A!==Z)par.set(A<Z?Z:A,A<Z?A:Z);};
 const l3sws=l3.filter(g=>g.kind==='switch');const hostsOn=(g:Device)=>N(g).filter(n=>isHostDev(n.peer)&&!P.has(n.peer.id)).map(n=>n.peer.id);
 {const by=new Map<string,string[]>();for(const g of l3sws)for(const h of hostsOn(g))by.set(h,[...(by.get(h)??[]),g.id]);for(const L of by.values())for(const x of L.slice(1))uni(L[0],x);}
 /* two host-facing Layer 3 switches cabled to each other are a gateway pair joined by a peer link: one subnet, a shared gateway, the link
    stays Layer 2. In a fabric that is a leaf pair; in a campus it is a server-distribution pair (enterprise DC-DIST-1/2: the planner
    trunks the server VLAN across that link with the backup root on DC-DIST-2; the build routed it, HANDOFF 8b) */
 for(const g of l3sws){if(!hostsOn(g).length)continue;for(const n of N(g))if(n.peer.kind==='switch'&&l3sws.includes(n.peer)&&hostsOn(n.peer).length&&!/^Mgmt/i.test(n.port)&&!/^Mgmt/i.test(n.peerPort))uni(g.id,n.peer.id);} /* an out-of-band management link is not a peer link */
 const grp=(g:Device)=>l3sws.filter(x=>fnd(x.id)===fnd(g.id)).sort(byName);
 for(const g of l3)for(const n of N(g))if(isHostDev(n.peer)&&!P.has(n.peer.id)){const gs=g.kind==='switch'?grp(g):[g];const blk=g.kind==='switch'?getBlock(gs.map(x=>x.id).join(','),gs,'svi'):getBlock(`${g.id}|${n.port}`,[g],'port',n.port);blk.hosts.push(n.peer);if(g.kind==='switch')for(const x of gs)blk.sws.add(x.id);}
 // wireless clients belong to the block of the AP they are meant to join (their VLANs must exist there too)
 for(const k of blocksBy.values())for(const ap of k.hosts.filter(h=>h.kind==='ap'))for(const cl of b.devices){const w=cl.net?.wifi;if(!w||P.has(cl.id)||k.hosts.includes(cl))continue;if(w.ap?(w.ap===ap.id||w.ap===ap.name):k.hosts.filter(h=>h.kind==='ap')[0]===ap)k.hosts.push(cl);}
 // consumer Wi-Fi router: clients meant to join the gateway's own radios. Home LAN clients bridge into its LAN block; the
 // guest network is an internal, isolated network (VLAN 30 subinterface on an unused internal port, as the planner designs it)
 for(const cl of b.devices){const w=cl.net?.wifi;if(!w?.ap||P.has(cl.id)||[...blocksBy.values()].some(k=>k.hosts.includes(cl)))continue;
  const g=l3.find(x=>(x.id===w.ap||x.name===w.ap)&&hasRadio(x));if(!g)continue;
  if(home&&hostVlan.get(cl.id)===30){const used=new Set(N(g).map(n=>n.port)),free=[...ports(g)].reverse().find(p=>/^(Cu|Gi|Eth|Te)/.test(p)&&!used.has(p));
   if(free){getBlock(`${g.id}|wlan`,[g],'sub',free).hosts.push(cl);continue;}}
  const lan=[...blocksBy.values()].find(k=>k.gws.includes(g));if(lan)lan.hosts.push(cl);}
 const blocks=[...blocksBy.values()].sort((x,y)=>x.key<y.key?-1:1);
 blocks.forEach((k,i)=>{k.idx=i+1;k.hosts=[...new Set(k.hosts)].sort(byName);k.vlans=[...new Set(k.hosts.map(h=>hostVlan.get(h.id)!))].sort((a,b)=>a-b);if(!k.vlans.length)k.vlans=[home?1:VL.data];if(k.kind==='sub'&&k.vlans.length===1&&k.vlans[0]===1)k.kind='port';
  if(dc&&k.kind==='svi')k.vlans=[k.key.endsWith('#oob')?99:VL.data];});
 if(dc)for(const k of blocks)for(const h of k.hosts)hostVlan.set(h.id,k.vlans[0]);
 /* the management network the planner draws (docs/PLAN-mgmt-vlan.md): a campus block with a CLI-managed access switch or AP carries
    VLAN 99; its gateway owns 10.<block>.99.1, access switches take .11 upward, APs are managed on native 99. An all-UniFi block keeps
    the Default network (VLAN 1), as the planner's mgVlan does; so do unmanaged switches */
 if(!dc)for(const k of blocks){if(k.home||k.kind==='port')continue;const cliMg=(d:Device)=>!['unifi','webui','none','sonic','ciena'].includes(flavorOf(d))&&!/unmanaged/i.test(d.name);
  if(sws.some(s=>k.sws.has(s.id)&&!k.gws.includes(s)&&cliMg(s))||k.hosts.some(h=>h.kind==='ap'&&cliMg(h))){k.mgmt=true;k.vlans=[...new Set([...k.vlans,VL.mgmt])].sort((a,z)=>a-z);}}
 // ---- point-to-point routed links, WAN, loopbacks
 const p2p:Design['p2p']=[];let t=0;const tBase=dc?'10.200.0.0':'10.255.0.0';const linkSeen=new Set<string>();
 const taken=new Set<string>();for(const d of b.devices)if(P.has(d.id))for(const f of Object.values(d.net?.ifaces??{}))if(f.ip&&f.mask){const nt=n2(f.ip).map((x,i)=>x&n2(f.mask!)[i]).join('.');for(let k=0;k<2**(32-len(f.mask));k++)taken.add(ipAdd(nt,k));}
 const partner=(ip:string,mask:string)=>{const net=n2(ip).map((x,i)=>x&n2(mask)[i]).join('.');return len(mask)===31?ipAdd(net,ip===net?1:0):[1,2].map(k=>ipAdd(net,k)).find(x=>x!==ip)!;};
 for(const a of l3)for(const n of N(a)){if(n.port==='Mgmt0'||n.peerPort==='Mgmt0')continue; // OOB management cabling is never a routed core link
  const cf=carrier.includes(n.peer)?n.peer.net?.ifaces?.[n.peerPort]:undefined;if(cf?.ip&&cf.mask){p2p.push({a,pa:n.port,b:n.peer,pb:n.peerPort,ipA:partner(cf.ip,cf.mask),ipB:cf.ip,mask:cf.mask});continue;}
  if(!L3.has(n.peer.id))continue;if(blocks.some(k=>k.kind==='svi'&&k.gws.includes(a)&&k.gws.includes(n.peer)))continue; /* the peer link of a gateway pair stays Layer 2: it carries the rack VLAN between the two gateways */
  const k=[a.id+'|'+n.port,n.peer.id+'|'+n.peerPort].sort().join('~');if(linkSeen.has(k))continue;linkSeen.add(k);
  // a parallel L2 link between two gateway switches of the same block stays L2 (HSRP hellos); other L3–L3 links are routed /31s
  while(taken.has(ipAdd(tBase,2*t))||taken.has(ipAdd(tBase,2*t+1)))t++; // skip /31s the carrier/provider already uses
  p2p.push({a,pa:n.port,b:n.peer,pb:n.peerPort,ipA:ipAdd(tBase,2*t),ipB:ipAdd(tBase,2*t+1)});t++;}
 const wan:Design['wan']=[];for(const e of edges)for(const n of N(e))if(inet.has(n.peer.id)){const pi=(c.ifs.get(n.peer.id)??[]).find(i=>i.port===n.peerPort&&i.ip&&i.mask);if(!pi)continue;
  const net=n2(pi.ip!).map((x,i)=>x&n2(pi.mask!)[i]).join('.'),mine=[1,2,3,4,5,6].map(k=>ipAdd(net,k)).find(ip=>ip!==pi.ip)!;wan.push({edge:e,port:n.port,ip:mine,mask:pi.mask!,gw:pi.ip!});}
 const loop=new Map<string,string>();const cnt=[0,0,0];l3.forEach((d,i)=>{const grp=!dc?0:edges.includes(d)?2:l3sw.includes(d)&&!blocks.some(k=>k.gws.includes(d))?0:1;cnt[grp]++;loop.set(d.id,edges.includes(d)&&d.net?.loopbacks?.['0']?.ip?d.net.loopbacks['0'].ip:dc?`10.254.${grp}.${cnt[grp]}`:`10.254.0.${i+1}`);});
 const dhcpServer=new Map<string,Device>();for(const k of blocks){if(dc)continue;dhcpServer.set(k.key,k.kind!=='svi'?k.gws[0]:(edges[0]&&RELAY_SERVER.has(flavorOf(edges[0]))?edges[0]:k.gws[0]));}
 const asn=new Map<string,number>();if(dc){let li=0,bi=0;const isGw=(x:Device)=>blocks.some(k=>k.gws.includes(x));
  /* spines (the switches the rack leaves uplink to) share one AS; any other non-rack switch (border leaf, super-spine) runs its own:
     two boxes in one AS would form iBGP, which carries the eBGP next hop unchanged and needs next-hop-self — a clean eBGP fabric needs none */
  const spine=(x:Device)=>p2p.some(l=>(l.a.id===x.id&&isGw(l.b))||(l.b.id===x.id&&isGw(l.a)));
  for(const s of l3sw)asn.set(s.id,isGw(s)?65100+(++li):spine(s)?65000:65300+(++bi));for(const e of edges)asn.set(e.id,65500);
  /* any other routed hop in the fabric (e.g. a firewall between the border leaves and the edge routers, cabled with preconfigured interfaces) runs its own AS */
  let fi=0;for(const d of l3)if(!asn.has(d.id))asn.set(d.id,65200+(++fi));
  for(const l of p2p)for(const x of [l.a,l.b])if(!asn.has(x.id)){const g=x.net?.bgp?.asn;asn.set(x.id,g??65200+(++fi));}}
 // DC border: an edge that is not yet cabled into the fabric uplinks to two spines (the switches without servers)
 const needCable:Design['needCable']=[];if(dc)for(const e of edges)if(!N(e).some(x=>x.peer.kind==='switch')){const spines=l3sw.filter(s=>!blocks.some(k=>k.gws.includes(s)));needCable.push({edge:e,to:(spines.length?spines:l3sw).slice(0,2)});}
 return {mode:dc?'dc':'campus',provider:[...provider,...carrier],edges,l3,access,blocks,p2p,wan,loop,hostVlan,dhcpServer,useOspf:!dc&&l3.length>=2,asn,needCable,ha};
}

// ------------------------------------------------------------------ addressing helpers
const subnetOf=(k:Block,v:number)=>k.home?(v===30?'192.168.30.0':'192.168.1.0'):`10.${k.idx}.${v}.0`;
const gwIp=(k:Block,v:number)=>ipAdd(subnetOf(k,v),1);
const memberIp=(k:Block,v:number,i:number)=>k.gws.length>1?ipAdd(subnetOf(k,v),2+i):gwIp(k,v);
const M24='255.255.255.0',M31='255.255.255.254',M32='255.255.255.255';
const wild=(m:string)=>n2(m).map(x=>255-x).join('.');

// ------------------------------------------------------------------ pure edits
const clone=<T>(x:T):T=>structuredClone(x);
function edit(ids:string[],fn:(get:(id:string)=>Device)=>void){return (b:Board):Board=>{const map=new Map<string,Device>();const get=(id:string)=>{let d=map.get(id);if(!d){const o=b.devices.find(x=>x.id===id)!;d=clone(o);map.set(id,d);}return d;};fn(get);return {...b,devices:b.devices.map(d=>map.get(d.id)??d)};};}
const net=(d:Device)=>(d.net??=({} as NetConfig));
const ifc=(d:Device,p:string)=>{const n=net(d);n.ifaces??={};return (n.ifaces[p]??={}) as IfaceCfg&Record<string,unknown>;};

// ------------------------------------------------------------------ per-vendor CLI
type Fl='ios'|'iosxr'|'nxos'|'eos'|'junos'|'aruba'|'fortios'|'panos'|'sonic'|'ciena'|'gui'|'host';
const fl=(d:Device):Fl=>{const f=flavorOf(d);return f==='iosxr'||f==='nxos'||f==='eos'||f==='junos'||f==='aruba'||f==='fortios'||f==='panos'||f==='sonic'||f==='ciena'?f:f==='unifi'||f==='webui'||f==='none'?'gui':isHostDev(d)?'host':'ios';};
const IFN=(d:Device,p:string)=>ifName(d,p);
const len=(m:string)=>n2(m).reduce((t,x)=>t+x.toString(2).replace(/0/g,'').length,0);
/** PAN-OS answers ping on an interface only with a management profile that allows it: every inside interface gets one, as Apply's gateways answer
    their hosts' pings (checker round 1; the profile line is what tests/scenario-firewalls teaches) */
const PAN_PING=(ifPath:string)=>['set network profiles interface-management-profile allow-ping ping yes',`${ifPath} interface-management-profile allow-ping`];
function cliIfIp(d:Device,p:string,ip:string,m:string,opts:{routed?:boolean;desc?:string}={}):string[]{const n=IFN(d,p);switch(fl(d)){
 case 'junos':return [`set interfaces ${n} unit 0 family inet address ${ip}/${len(m)}`,...(opts.desc?[`set interfaces ${n} description "${opts.desc}"`]:[])];
 case 'fortios':return ['config system interface',` edit "${n}"`,`  set ip ${ip} ${m}`,`  set allowaccess ${/WAN|ISP/i.test(opts.desc??'')?'ping':'ping https ssh'}`,...(opts.desc?[`  set description "${opts.desc}"`]:[]),' next','end'];
 case 'panos':{const wan=/WAN|ISP/i.test(opts.desc??'');return [`set network interface ethernet ${n} layer3 ip ${ip}/${len(m)}`,...(wan?[]:PAN_PING(`set network interface ethernet ${n} layer3`)),`set zone ${wan?'untrust':'trust'} network layer3 ${n}`];}
 case 'aruba':return [`interface ${n}`,...(opts.routed?[' routing']:[]),` ip address ${ip}/${len(m)}`,' no shutdown','exit'];
 case 'nxos':return [`interface ${n}`,...(opts.routed?[' no switchport']:[]),` ip address ${ip}/${len(m)}`,' no shutdown','exit'];
 case 'eos':return [`interface ${n}`,...(opts.routed?[' no switchport']:[]),` ip address ${ip}/${len(m)}`,'exit'];
 case 'iosxr':return [`interface ${n}`,...(opts.desc?[` description ${opts.desc}`]:[]),` ipv4 address ${ip} ${m}`,' no shutdown','exit'];
 case 'sonic':return [`sudo config interface ip add ${n} ${ip}/${len(m)}`,...(opts.desc?[`sudo config interface description ${n} "${opts.desc}"`]:[]),`sudo config interface startup ${n}`];
 case 'ciena':return [`oc-if:interfaces interface ${n} ipv4 addresses address ${ip} config ip ${ip} prefix-length ${len(m)}`,`oc-if:interfaces interface ${n} config admin-status true`];
 case 'gui':return [`Web UI › Network › ${n}: static ${ip} / ${m}${opts.desc?` (${opts.desc})`:''}`];
 default:return [`interface ${n}`,...(opts.desc?[` description ${opts.desc}`]:[]),...(opts.routed?[' no switchport']:[]),` ip address ${ip} ${m}`,' no shutdown','exit'];}}
const cfgWrap=(d:Device,lines:string[])=>{if(!lines.length)return [];const f=fl(d);if(flavorOf(d)==='ftd')return ['system support diagnostic-cli','enable','configure terminal',...lines,'end']; /* FTD: ASA-style diagnostic CLI (lab accepts IOS-style config there) */return f==='junos'?['configure',...lines,'commit and-quit']:f==='panos'?['configure',...lines,'commit']:f==='iosxr'?['configure',...lines,'commit','end']:f==='ciena'?(d.modelKey==='ciena-8112'?['config',...lines,'exit']:lines):f==='fortios'||f==='gui'||f==='host'||f==='sonic'?lines:['configure terminal',...lines,'end'];};
const VERIFY:Record<string,Partial<Record<Fl,string>>>={
 ip:{ios:'show ip interface brief',iosxr:'show ipv4 interface brief',nxos:'show ip interface brief',eos:'show ip interface brief',junos:'show interfaces terse',aruba:'show ip interface brief',fortios:'get system interface physical',panos:'show interface all',sonic:'show ip interfaces',ciena:'ip interface show',gui:'Status page › WAN/LAN',host:'ipconfig /all'},
 route:{ios:'show ip route',iosxr:'show route',nxos:'show ip route',eos:'show ip route',junos:'show route',aruba:'show ip route',fortios:'get router info routing-table all',panos:'show routing route',sonic:'show ip route',ciena:'rib show',gui:'Status › Routing'},
 ospf:{ios:'show ip ospf neighbor',iosxr:'show ospf neighbor',nxos:'show ip ospf neighbors',eos:'show ip ospf neighbor',junos:'show ospf neighbor',aruba:'show ip ospf neighbors',fortios:'get router info ospf neighbor',panos:'show routing protocol ospf neighbor',sonic:'show ip ospf neighbor',ciena:'ospf neighbor show'},
 bgp:{ios:'show bgp ipv4 unicast summary',iosxr:'show bgp summary',nxos:'show bgp ipv4 unicast summary',eos:'show ip bgp summary',junos:'show bgp summary',aruba:'show bgp all summary',fortios:'get router info bgp summary',panos:'show routing protocol bgp summary' /* the legacy routing engine the PAN-OS CLI models (firewall.ts); Advanced Routing would be `show advanced-routing bgp peer status` */,sonic:'show ip bgp summary',ciena:'bgp peer show'},
 vlan:{ios:'show interfaces trunk',iosxr:'show ipv4 interface brief',nxos:'show interface trunk',eos:'show interfaces trunk',junos:'show ethernet-switching table' /* same Junos check as intents.ts trunk-port */,aruba:'show vlan',sonic:'show vlan brief',ciena:'fds show',gui:'Ports › Port profiles'},
 gw:{ios:'show standby brief',iosxr:'show ipv4 interface brief',nxos:'show hsrp brief',eos:'show vrrp brief',junos:'show vrrp summary',aruba:'show vrrp brief',fortios:'get system interface',panos:'show interface all',sonic:'show ip interfaces',ciena:'ip interface show',gui:'LAN settings'},
 dhcp:{ios:'show ip dhcp binding',iosxr:'show route',nxos:'show ip dhcp relay',eos:'show dhcp server leases',junos:'show dhcp server binding',aruba:'show dhcp-server leases',fortios:'execute dhcp lease-list',panos:'show dhcp server lease interface all',sonic:'show ip interfaces',ciena:'rib show',gui:'DHCP clients list'},
 nat:{ios:'show ip nat translations',iosxr:'show route',fortios:'get system session list',panos:'show session all',junos:'show route 0.0.0.0/0' /* on MX routers, check the default route; SRX overrides via verify() below */,sonic:'show ip route',ciena:'rib show',gui:'Status › Internet'},
 wifi:{ios:'show wlan summary'},ssh:{ios:'show ip ssh',iosxr:'show running-config ssh',nxos:'show ssh server',eos:'show management ssh',junos:'show configuration system services' /* `show system services` is not a Junos operational command */,aruba:'show ssh server',fortios:'get system admin',panos:'show system info',sonic:'show version',ciena:'software show'}};
/** read-only view for tests/cli-vendor-verify.test.ts: every Run command must parse on its vendor */
export const BUILD_VERIFY:Readonly<typeof VERIFY>=VERIFY;
const verify=(d:Device,k:keyof typeof VERIFY)=>({device:d.id,command:k==='nat'&&fl(d)==='junos'&&d.kind==='firewall'?'show security nat source rule all':k==='ip'&&fl(d)==='ciena'&&d.modelKey!=='ciena-8112'?(d.modelKey==='ciena-waveserver-5'?'port show':'show system'):(VERIFY[k][fl(d)]??VERIFY[k].ios??'show running-config')});

// ------------------------------------------------------------------ the plan
const planCache=new Map<string,ReturnType<typeof planFor>>();
/** One plan per site (Device.site) — each site is its own design behind its own edge; boards without sites are one site. */
export function buildPlan(full:Board):{design:Design;designs:Design[];steps:BuildStep[];active:boolean}{return scopeMemo(full,'net:buildPlan',()=>buildPlanRaw(full));} /* once per board revision per analysis scope */
function buildPlanRaw(full:Board):{design:Design;designs:Design[];steps:BuildStep[];active:boolean}{
 const fp=revFps(full),boardKey=[fp.restH,[...fp.rack.values()].join(),[...fp.site.values()].join(),fp.svc].join('|');
 const c0=buildCtx(full),prov=new Set(full.devices.filter(d=>isProvider(c0,d)).map(d=>d.id));
 const sites=[...new Set(full.devices.filter(d=>!prov.has(d.id)).map(d=>d.site??''))];
 const out:{design:Design;steps:BuildStep[];active:boolean}[]=[];
 for(const s of sites){const ids=new Set(full.devices.filter(d=>!prov.has(d.id)&&(d.site??'')===s).map(d=>d.id));
  for(const cb of full.cables){if(ids.has(cb.a.device)&&prov.has(cb.b.device))ids.add(cb.b.device);if(ids.has(cb.b.device)&&prov.has(cb.a.device))ids.add(cb.a.device);}
  const view:Board=sites.length===1?full:{...full,devices:full.devices.filter(d=>ids.has(d.id)),cables:full.cables.filter(cb=>ids.has(cb.a.device)&&ids.has(cb.b.device))};
  // per-site plans are cached by the site's own content: an edit in one site of a world re-plans only that site
  const key=boardKey+'|'+view.devices.map(d=>fp.dev.get(d.id)).join('\n')+'|'+view.cables.map(c=>fp.cab.get(c.id)+(fp.far.has(c.id)?'@'+fp.far.get(c.id):'')).join('\n'); /* the site view's content (board-level fields include faults) */let pl=planCache.get(key);if(!pl){pl=planFor(view,full);planCache.set(key,pl);if(planCache.size>48)planCache.delete(planCache.keys().next().value!);}
  out.push(pl);}
 const live=out.filter(p=>p.design.mode!=='none');
 return {design:live[0]?.design??out[0]?.design,designs:live.map(p=>p.design),steps:out.flatMap(p=>p.active?p.steps:[]),active:out.some(p=>p.active)};
}
function planFor(b:Board,full:Board):{design:Design;steps:BuildStep[];active:boolean}{
 const D=inferDesign(b);if(D.mode==='none')return {design:D,steps:[],active:false};
 const steps:BuildStep[]=[];
 const step=(s0:Omit<BuildStep,'done'>)=>{/* Firepower Threat Defense is configured from FDM/FMC: its diagnostic CLI is read-only, so FTD steps carry no CLI lines */
  const isFtd=(id:string)=>{const d=full.devices.find(x=>x.id===id);return !!d&&String(flavorOf(d))==='ftd';};const ftd=s0.cli.some(c=>isFtd(c.device));
  const s={...s0,cli:s0.cli.filter(c=>!isFtd(c.device)),...(ftd?{why:s0.why+' On Firepower Threat Defense, make this change in Firepower Device Manager (Config tab) or FMC and deploy it: the diagnostic CLI is read-only.'}:{})};let done:boolean;if(s.check)done=s.check();else{const after=s.apply(full);done=after.devices.every((d,i)=>d===full.devices[i]||JSON.stringify(d)===JSON.stringify(full.devices[i]))&&after.cables.length===full.cables.length;}steps.push({...s,done});};
 // semantic completion checks (vendor-neutral: what the engine sees, not how a CLI stored it)
 const C=buildCtx(full),dv=(id:string)=>full.devices.find(x=>x.id===id)!,ifsOf=(id:string)=>C.ifs.get(id)??[];
 const hasIp=(id:string,ip:string)=>ifsOf(id).some(i=>i.ip===ip&&!i.vip);
 const hasVip=(id:string,v:number,ip:string)=>ifsOf(id).some(i=>i.ip===ip&&i.vip)||Object.values(dv(id).net?.svis?.[String(v)]?.standby??{}).some(g=>g.ip===ip);
 const hasHelper=(id:string,ip:string,helper:string)=>ifsOf(id).some(i=>i.ip===ip&&(i.helper??[]).includes(helper));
 const prov=new Set(D.provider.map(d=>d.id));
 // 0 · physical: uplink a DC border/edge router into the fabric
 for(const nc of D.needCable){const e=nc.edge;const links:{a:{device:string;port:string};b:{device:string;port:string};type:CableType}[]=[];{let y=full;for(const sp of nc.to){const l=findUplink(y,e,sp);if(!l)continue;links.push(l);const r=plugCable(y,l.a,l.b,l.type);if(r.board)y=r.board;}}if(!links.length)continue;
  step({id:`build:cable:${e.id}`,phase:'cable',priority:96,device:e.id,port:links[0].a.port,title:`Cable ${e.name} into the fabric: ${links.map(l=>`${IFN(e,l.a.port)} → ${b.devices.find(d=>d.id===l.b.device)!.name}`).join(', ')}`,
   why:`The border router only has its ISP uplink; two routed uplinks to different spines carry the data centre's internet traffic with no single point of failure (${links.map(l=>l.type).join(', ')}).`,
   cli:[],verify:verify(e,'ip') /* in the border router's own OS: an IOS / EOS / Junos border each read link state their own way */,apply:(x:Board)=>{let y=x;for(const l of links){if(y.cables.some(cb=>(cb.a.device===l.a.device&&cb.a.port===l.a.port)||(cb.b.device===l.a.device&&cb.b.port===l.a.port)))continue;const r=plugCable(y,l.a,l.b,l.type);if(r.board)y=r.board;}return y;}});
  // the rest of the plan needs the cables in place first
  return {design:D,steps,active:consistent(b,D)};}
 // 1 · WAN on each edge
 for(const w of D.wan){const e=w.edge;steps.push(...[]);step({check:()=>hasIp(e.id,w.ip)&&(dv(e.id).net?.routes??[]).some(r=>r.prefix==='0.0.0.0'&&r.nextHop===w.gw),id:`build:wan:${e.id}`,phase:'wan',priority:97,device:e.id,port:w.port,title:`Bring up ${e.name}'s WAN: ${IFN(e,w.port)} ${w.ip}/${len(w.mask)}, default route via ${w.gw}`,
  why:`The ISP hands off ${w.gw}/${len(w.mask)} on this circuit${fl(e)==='gui'?' (a consumer router would use DHCP or PPPoE from the ISP here)':''}; the edge needs an address in it and a default route so everything inside can reach the internet.`,
  cli:[{device:e.id,lines:cfgWrap(e,[...cliIfIp(e,w.port,w.ip,w.mask,{desc:'WAN to ISP'}),...routeCli(e,'0.0.0.0','0.0.0.0',w.gw)])}],verify:verify(e,'route'),
  apply:edit([e.id],g=>{const d=g(e.id),i=ifc(d,w.port);i.ip=w.ip;i.mask=w.mask;i.description??='WAN to ISP';const n=net(d);n.routes??=[];if(!n.routes.some(r=>r.prefix==='0.0.0.0'&&r.nextHop===w.gw))n.routes.push({prefix:'0.0.0.0',mask:'0.0.0.0',nextHop:w.gw});})});}
 /* a FortiGate / PAN-OS that is not the WAN edge (full-build FW-1, dr-pair, colo-mmr) drops traffic between its interfaces until a policy allows it, while
    Apply's open router forwards it all: it gets the edge's policies toward its routed uplinks, without the NAT, on its last step (checker round 1) */
 const fwInner=(d:Device)=>['fortios','panos'].includes(fl(d))&&!D.wan.some(w=>w.edge.id===d.id);
 const innerFwCli=(d:Device)=>natCli(d,'',D.blocks.filter(x=>x.gws.includes(d)).flatMap(x=>x.kind==='sub'?x.vlans.map(v=>({port:x.gwPort!,sub:String(v)})):[{port:x.gwPort!}]),D.blocks.filter(x=>x.vlans.includes(VL.servers)).map(x=>subnetOf(x,VL.servers)),D.p2p.flatMap(l=>l.a.id===d.id?[l.pa]:l.b.id===d.id?[l.pb]:[]));
 // 1b · HA pairs: elect the primary over the heartbeat link; the secondary stands by (B6-3)
 for(const h of D.ha){const pr=(x:Device)=>x===h.a?150:100,hb=(x:Device)=>x===h.a?h.pa:h.pb;
  /* one group name per pair, after the primary: haRoles groups by name (and cabling), so a fixed name would merge two pairs (checker round 1) */
  const hn=(x:Device)=>{const n0=hostnameFor(full,x);return full.devices.some(d=>d!==x&&d.kind==='firewall'&&hostnameFor(full,d)===n0)?(/^[a-z][a-z0-9-]{1,30}$/i.test(x.id)&&!/^[0-9a-f]{8}-/.test(x.id)?x.id.toUpperCase():`FW-${full.devices.filter(d=>d.kind==='firewall').indexOf(x)+1}`):n0;};
  const grp=`HA-${hn(h.a)}`.slice(0,32);
  /* twin units carry the same model name on an unconfigured board: name them by role and by the heartbeat port (checker round 1) */
  const same=h.a.name===h.b.name,A=same?`the primary ${h.a.name}`:`${h.a.name} (primary)`,Bn=same?`the ${h.b.name} on its ${IFN(h.a,h.pa)}`:`${h.b.name}`,Bs=same?`the secondary`:h.b.name;
  step({check:()=>[h.a,h.b].every(x=>{const c=dv(x.id).net?.ha as HaCfg|undefined;return !!c&&c.mode==='active-passive'&&(c.hbPorts??[]).includes(hb(x));}),id:`build:ha:${h.a.id}`,phase:'ha',priority:96,device:h.a.id,port:h.pa,
   title:`HA pair: ${A} and ${Bn} (secondary), heartbeat ${IFN(h.a,h.pa)}`,
   why:`Two firewalls cabled to each other and to the same neighbours are one logical firewall: over the heartbeat link they elect ${A} active (priority 150 against 100, override on both) and ${Bs} keeps its interfaces down until it takes over. FGCP copies the primary's configuration and sessions to the secondary, so every later step is typed on the primary only, and ${Bs} is managed through it (execute ha manage). The lab does not copy configuration across: ${Bs} keeps only its HA settings here, so a failover in this build reaches nothing until the secondary is configured too.`,
   cli:[h.a,h.b].map(x=>({device:x.id,lines:['config system ha',`  set group-name "${grp}"`,'  set mode a-p',`  set hbdev "${IFN(x,hb(x))}" 50`,'  set session-pickup enable','  set override enable' /* per unit, not synced: on both, so the higher priority (the primary) always takes the role back */,`  set priority ${pr(x)}`,'end']})),verify:{device:h.a.id,command:'get system ha status'},
   apply:edit([h.a.id,h.b.id],g=>{for(const x of [h.a,h.b])(net(g(x.id)) as {ha?:HaCfg}).ha={mode:'active-passive',group:grp,priority:pr(x),preempt:true,hbPorts:[hb(x)],monitorPorts:[],sessionPickup:true,vendor:'fortios'};})});} /* what firewall.ts compiles from the typed lines */
 // 2 · routed core: /31s, loopback, ip routing
 for(const d of D.l3){const mine=D.p2p.flatMap(l=>l.a.id===d.id?[{p:l.pa,ip:l.ipA,peer:l.b,m:l.mask??M31}]:l.b.id===d.id?[{p:l.pb,ip:l.ipB,peer:l.a,m:l.mask??M31}]:[]);const lo=D.loop.get(d.id)!;const needLo=D.useOspf||D.mode==='dc'||mine.length>0;if(!needLo)continue;
  step({check:()=>mine.every(m=>hasIp(d.id,m.ip))&&ifsOf(d.id).some(i=>i.ip===lo),id:`build:core:${d.id}`,phase:'core',priority:94,device:d.id,title:`Address ${d.name}'s routed links${mine.length?` (${mine.length} × /31)`:''} and Loopback0 ${lo}`,
   why:`Point-to-point /31s between Layer 3 devices keep every uplink active (no spanning tree), and a stable loopback becomes the router ID${D.mode==='dc'?' and the BGP-advertised address of this switch':''}.`,
   cli:[{device:d.id,lines:cfgWrap(d,[...(d.kind==='switch'&&!['junos','sonic','ciena','aruba'].includes(fl(d))?['ip routing']:[]),...mine.flatMap(x=>cliIfIp(d,x.p,x.ip,x.m,{routed:d.kind==='switch',desc:`to ${x.peer.name}`})),...loopCli(d,lo),...(fwInner(d)&&!D.blocks.some(x=>x.gws.includes(d))?innerFwCli(d):[])])}],verify:verify(d,'ip'),
   apply:edit([d.id],g=>{const x=g(d.id),n=net(x);if(x.kind==='switch')n.ipRouting=true;n.loopbacks??={};n.loopbacks['0']={ip:lo,mask:M32};for(const m of mine){const i=ifc(x,m.p);if(x.kind==='switch')i.routed=true;i.ip=m.ip;i.mask=m.m;i.description??=`to ${m.peer.name}`;}})});}
 // 3 · Layer 2: VLANs, access / voice / AP trunk ports, uplink trunks, LACP, STP root
 const blkOfSw=(id:string)=>D.blocks.filter(k=>k.sws.has(id)||k.gws.some(g=>g.id===id&&g.kind==='switch'));
 const c=buildCtx(b),nb=neighbours(c);
 const unmanaged=(d:Device)=>/unmanaged/i.test(d.name)||flavorOf(d)==='none'; /* an unmanaged switch has nothing to configure: it forwards every VLAN-less frame as is */
 const swList=b.devices.filter(d=>d.kind==='switch'&&!unmanaged(d)&&(D.access.includes(d)||D.blocks.some(k=>k.gws.includes(d)))&&blkOfSw(d.id).length);
 let chan=0;const chanIds=new Map<string,number>();
 /* a block whose gateway is not a switch (small business: router-on-a-stick on the firewall) roots spanning tree on the first switch
    cabled to that gateway, as the planner pins it (campus.ts stpRoot on ACC-1); before, the build plan typed no root there and the
    switch won only by MAC (checker, 2026-12-11) */
 /* The backup root (28672) is a second switch cabled to the gateway (a leaf pair under the firewalls), else the root's neighbour
    that itself fans out to other switches of the block (a core pair: CORE-2 under a UniFi gateway). A switch that only hangs off the
    root (small business ACC-2) gets none, as the planner pins none there. FortiSwitch and UniFi type it too (HANDOFF 8b). */
 const edgeRoot=new Map<string,number>();for(const k of D.blocks){if(k.gws.some(g=>g.kind==='switch'))continue;
  const inB=swList.filter(x=>k.sws.has(x.id));if(inB.length<2)continue; /* one switch: no loop to steer (a branch PoE switch behind its router) */
  const nbs=(x:Device)=>(nb.get(x.id)??[]).filter(n=>n.peer.kind==='switch'&&inB.some(y=>y.id===n.peer.id)).map(n=>n.peer.id);
  const up=inB.filter(x=>(nb.get(x.id)??[]).some(n=>k.gws.some(g=>g.id===n.peer.id)));const r=up[0];if(!r)continue;edgeRoot.set(r.id,24576);
  const bk=up[1]??inB.find(x=>x.id!==r.id&&nbs(r).includes(x.id)&&nbs(x).some(y=>y!==r.id));if(bk)edgeRoot.set(bk.id,28672);}
 for(const s of swList){const ks=blkOfSw(s.id),vl=[...new Set(ks.flatMap(k=>k.vlans))].sort((a,b)=>a-b),homeL=ks[0].home;
  const prof:Record<string,PortProfile>={},extra:Record<string,{voiceVlan?:number;nativeVlan?:number;channelGroup?:{id:number;mode:'active'}}>={};const lines:string[]=[];
  const dataV=homeL?1:VL.data;
  for(const n of nb.get(s.id)??[]){const pd=n.peer;
   if(isHostDev(pd)&&!prov.has(pd.id)){const v=D.hostVlan.get(pd.id)!;
    if(pd.kind==='phone'){if(fl(s)==='aruba'&&!homeL){prof[n.port]={mode:'trunk',allowed:[dataV,VL.voice]};extra[n.port]={voiceVlan:VL.voice,nativeVlan:dataV};}else{prof[n.port]={mode:'access',vlan:dataV};if(!homeL)extra[n.port]={voiceVlan:VL.voice};}}
    /* management block: the AP is managed on native VLAN 99 (its own lease) and the SSID VLANs ride tagged, as the planner cables it */
    else if(pd.kind==='ap'&&ks.some(k=>k.mgmt&&k.hosts.includes(pd))){prof[n.port]={mode:'trunk',allowed:[dataV,...(vl.includes(VL.guest)?[VL.guest]:[]),VL.mgmt]};extra[n.port]={nativeVlan:VL.mgmt};}
    else if(pd.kind==='ap'&&vl.includes(homeL?30:VL.guest)){prof[n.port]={mode:'trunk',allowed:[dataV,homeL?30:VL.guest]};extra[n.port]={nativeVlan:dataV};}
    else prof[n.port]={mode:'access',vlan:pd.kind==='ap'?dataV:v};continue;}
   const isTrunk=ks.some(k=>k.trunkPorts.some(t=>t.dev.id===s.id&&t.port===n.port))||(pd.kind==='switch'&&ks.some(k=>k.sws.has(pd.id)));
   if(isTrunk){const allowed=homeL&&vl.length===1&&vl[0]===1?undefined:vl;if(allowed)prof[n.port]={mode:'trunk',allowed:allowed.includes(1)||!homeL?allowed:[1,...allowed]};
    // LACP for parallel L2 links to the same neighbour
    const par=(nb.get(s.id)??[]).filter(x=>x.peer.id===pd.id);if(par.length>1&&pd.kind==='switch'){const k=[s.id,pd.id].sort().join('~');let id=chanIds.get(k);if(id===undefined){id=++chan;chanIds.set(k,id);}extra[n.port]={...(extra[n.port]??{}),channelGroup:{id,mode:'active'}};}}}
  const gwIdx=ks.flatMap(k=>k.gws.map(g=>g.id)).indexOf(s.id),stpPrio=fl(s)==='sonic'||fl(s)==='ciena'?undefined:gwIdx===0?24576:gwIdx===1?28672:edgeRoot.get(s.id); /* Routed L3 Clos ToRs run no spanning tree */ /* Cisco's root primary / secondary values, the app's one pair (docs/PLAN-stp-priorities.md) */
  const vNames:Record<string,string>={99:'MGMT',[VL.data]:'DATA',[VL.voice]:'VOICE',[VL.guest]:'GUEST',[VL.cameras]:'CAMERAS',[VL.servers]:'SERVERS',30:'GUEST',1:'default'};
  /* EOS / AOS-CX gateways above IOS / NX-OS switches (Rapid PVST+) run rapid-pvst / rpvst too, as the Arista and Aruba dual-ISP campuses
     do: one per-VLAN protocol elects every VLAN's root. An all-EOS / all-AOS-CX block keeps MSTP, their default, and roots MST0 / the CIST.
     B3 (item 7): AOS-CX joined; before, an AOS-CX gateway above Catalysts was taught MSTP (`spanning-tree priority 6`) over Rapid PVST+,
     the mix the planner avoids everywhere */
  const eosPv=gwIdx>=0&&stpPrio!==undefined&&(fl(s)==='eos'||fl(s)==='aruba')&&ks.some(k=>swList.some(x=>x.id!==s.id&&k.sws.has(x.id)&&(fl(x)==='ios'||fl(x)==='nxos')&&!stpIsMst(x)));
  if(!Object.keys(prof).length&&!stpPrio)continue;
  lines.push(...l2Cli(s,vl.filter(v=>v!==1).map(v=>[v,vNames[v]??`VLAN${v}`] as [number,string]),prof,extra,stpPrio,eosPv));
  step({check:()=>{const x=dv(s.id);return Object.entries(prof).every(([p,pr])=>{const q=portProfile(x,p);return pr.mode==='access'?q.mode==='access'&&q.vlan===pr.vlan:q.mode==='trunk'&&pr.allowed.every(v=>q.allowed.includes(v));})&&Object.entries(extra).every(([p,e])=>(!e.voiceVlan||voiceOf(x,p)===e.voiceVlan)&&(!e.channelGroup||!!x.net?.ifaces?.[p]?.channelGroup));},id:`build:l2:${s.id}`,phase:'l2',priority:90,device:s.id,title:`Configure ${s.name}'s VLANs and ports (${vl.join(', ')}${Object.values(extra).some(e=>e.channelGroup)?', LACP':''})`,
   why:`Each kind of endpoint gets its own VLAN (${vl.map(v=>vNames[v]??v).join(', ')}): access ports for hosts${Object.values(extra).some(e=>e.voiceVlan)?', a voice VLAN for phones':''}, 802.1Q trunks toward the gateway${Object.values(extra).some(e=>e.channelGroup)?', parallel uplinks bundled with LACP so both carry traffic':''}${stpPrio?gwIdx<0?(stpPrio===24576?', and this switch (the uplink to the gateway) as spanning-tree root so the tree centres on it':', and this switch as the backup spanning-tree root, next in line if the root fails'):`, and this switch as spanning-tree ${stpPrio===24576?'root':'backup root'} so the topology follows the gateways`:''}.`,
   cli:[{device:s.id,lines:cfgWrap(s,lines)}],verify:verify(s,'vlan'),
   apply:edit([s.id],g=>{const x=g(s.id),n=net(x);x.portProfiles={...(x.portProfiles??{}),...prof};n.vlans??={};for(const v of vl)if(v!==1)n.vlans[String(v)]=vNames[v]??`VLAN${v}`;
    for(const [p,e] of Object.entries(extra)){const i=ifc(x,p);if(e.voiceVlan)i.voiceVlan=e.voiceVlan;if(e.nativeVlan&&e.nativeVlan!==1)i.nativeVlan=e.nativeVlan;if(e.channelGroup)i.channelGroup=e.channelGroup;}
    /* Apply stores exactly what l2Cli's root line stores (checker B1), so running-config shows the line the step types:
       EOS MSTP → MST0 priority; IOS / NX-OS / EOS rapid-pvst → the listed VLANs' priority; Junos / AOS-CX print the switch priority */
    if(stpPrio){const f=fl(x),l2v=vl.filter(v=>v!==1); /* fl(), not flavorOf(): the same flavour l2Cli branches on */
     if((f==='eos'||f==='aruba')&&eosPv)n.stp={...(n.stp??{}),mode:'rapid-pvst'}; /* l2Cli types `spanning-tree mode rapid-pvst` / `rpvst` first */
     if(f==='eos'&&stpIsMst(x))n.mst={instances:{},...(n.mst??{}),priority:{...(n.mst?.priority??{}),'0':stpPrio}};
     else if(f==='eos'||f==='nxos'||f==='ios'||(f==='aruba'&&!stpIsMst(x))){n.stpVlan??={};for(const v of f==='ios'||f==='aruba'?[1,...l2v]:Array.from({length:f==='nxos'?3967:4094},(_,i)=>i+1))n.stpVlan[String(v)]=stpPrio;} /* AOS-CX rpvst: `spanning-tree vlan 1,… priority N` (× 4096) */
     else n.stp={...(n.stp??{}),priority:stpPrio,...(f==='junos'?{mode:'rapid-pvst' as const}:{})};}})});} /* junos.ts stores `rstp` as rapid-pvst with the priority */
 // 4 · routing (OSPF campus / eBGP fabric)
 if(D.useOspf)for(const d of D.l3){const lo=D.loop.get(d.id)!,edge=D.edges.includes(d),passive=passiveIfs(D,d);
  step({check:()=>{const o=dv(d.id).net?.ospf;return !!o&&(!edge||!!o.defaultOriginate);},id:`build:ospf:${d.id}`,phase:'routing',priority:92,device:d.id,title:`Enable OSPF area 0 on ${d.name}${edge?' and originate the default route':''}`,
   why:`OSPF learns every subnet across the routed links and fails over in seconds${edge?'; `default-information originate` tells the inside network to send internet traffic here':''}. Host-facing interfaces are passive so no adjacency forms toward users.`,
   cli:[{device:d.id,lines:cfgWrap(d,ospfCli(d,lo,passive,edge,ospfIfsOf(D,d)))}],verify:verify(d,'ospf'),
   apply:edit([d.id],g=>{const n=net(g(d.id));n.ospf={pid:1,routerId:lo,networks:[{net:'10.0.0.0',wildcard:'0.255.255.255',area:0}],passive,...(edge?{defaultOriginate:true}:{})};})});}
 if(D.mode==='dc')for(const d of D.l3){const as=D.asn.get(d.id)!,lo=D.loop.get(d.id)!;const nbrs=D.p2p.flatMap(l=>l.a.id===d.id?[{ip:l.ipB,as:D.asn.get(l.b.id)!}]:l.b.id===d.id?[{ip:l.ipA,as:D.asn.get(l.a.id)!}]:[]);
  const ks=D.blocks.filter(x=>x.gws.includes(d)),k=ks[0],isEdge=D.edges.includes(d),nets=[{prefix:lo,mask:M32},...ks.map(x=>({prefix:subnetOf(x,x.vlans[0]),mask:M24})),...(isEdge?[{prefix:'0.0.0.0',mask:'0.0.0.0'}]:[])];
  step({check:()=>{const g=dv(d.id).net?.bgp;return !!g&&g.asn===as&&nbrs.every(n=>g.neighbors.some(q=>q.ip===n.ip))&&nets.every(n=>(g.networks??[]).some(q=>q.prefix===n.prefix));},id:`build:bgp:${d.id}`,phase:'routing',priority:92,device:d.id,title:`eBGP underlay on ${d.name}: AS ${as}, ${nbrs.length} neighbours, ECMP`,
   why:isEdge?`The border router peers with the spines and originates the default route into the fabric (from its static default to the ISP), so every rack learns how to reach the internet; return traffic follows the rack prefixes it learns back.`:`Each ${k?'rack switch':'fabric switch'} runs its own AS and peers over every /31 (RFC 7938 style), advertising its loopback${k?' and rack subnet':''}; equal-cost paths through all spines are installed (multipath).`,
   cli:[{device:d.id,lines:cfgWrap(d,bgpCli(d,as,lo,nbrs,nets))}],verify:verify(d,'bgp'),
   apply:edit([d.id],g=>{const n=net(g(d.id));n.bgp={asn:as,routerId:lo,neighbors:nbrs.map(x=>({ip:x.ip,remoteAs:x.as})),networks:nets};})});}
 // 5 · gateways (SVIs + HSRP / sub-interfaces / port IP), DHCP relay, guest isolation
 for(const k of D.blocks){const srv=D.dhcpServer.get(k.key),helper=srv&&!k.gws.includes(srv)&&D.mode!=='dc'?D.loop.get(srv.id):undefined;
  for(const [gi,g] of k.gws.entries()){const lines:string[]=[];
   const guestAcl=k.vlans.includes(k.home?30:VL.guest)?guestAclOf(k):undefined;
   /* cameras talk to their gateway and the recorder / server VLAN only, as the planner's CAMERAS-IN (HANDOFF 2026-12-12) */
   const camAcl=!k.home&&k.vlans.includes(VL.cameras)?camAclOf(k,D):undefined;
   /* VLAN 99 (Ian, 2026-12-13: block, and teach allow): PROTECT-MGMT, inbound on the user VLANs (data, voice), drops traffic to every management
      network and passes the rest; guests and cameras already reach only what their own lists allow, servers and VLAN 99 itself are not filtered,
      and replies from the internet to the APs never cross it. FortiGate / PAN-OS type it as policies (natCli / zones); Apply stores the list the engine enforces. */
   const mgAcl=!k.home&&k.vlans.includes(VL.mgmt)?protectMgmtAclOf(D):undefined;
   const aclIn=(v:number)=>guestAcl&&(v===VL.guest||(k.home&&v===30))?'GUEST-IN':camAcl&&v===VL.cameras?'CAMERAS-IN':mgAcl&&(v===VL.data||v===VL.voice)&&fl(g)!=='gui'&&!(k.kind==='sub'&&fl(g)==='junos')?PROTECT_MGMT_ACL:undefined;
   const aclFor=(v:number):IfAcl|undefined=>{const a=aclIn(v);return a?{in:a}:undefined;};
   const mgUsed=!!mgAcl&&k.vlans.some(v=>aclIn(v)===PROTECT_MGMT_ACL);
   const ospfHere=D.useOspf&&['aruba','junos','nxos'].includes(fl(g));
   if(k.kind==='svi')for(const v of k.vlans){lines.push(...sviCli(g,v,memberIp(k,v,gi),k.gws.length>1?{vip:gwIp(k,v),prio:gi===0?110:100}:undefined,helper,aclFor(v),ospfHere));}
   else if(k.kind==='sub')for(const v of k.vlans)lines.push(...subCli(g,k.gwPort!,v,gwIp(k,v),aclFor(v),mgUsed));
   else lines.push(...cliIfIp(g,k.gwPort!,gwIp(k,k.vlans[0]),M24,{desc:'LAN'}));
   if(fwInner(g)&&D.blocks.filter(x=>x.gws.includes(g)).at(-1)===k)lines.push(...innerFwCli(g));
   if(mgUsed&&!['fortios','panos'].includes(fl(g)))lines.unshift(...aclCli(g,PROTECT_MGMT_ACL,mgAcl!));if(camAcl)lines.unshift(...aclCli(g,'CAMERAS-IN',camAcl));if(guestAcl)lines.unshift(...aclCli(g,'GUEST-IN',guestAcl));
   /* name the protocol sviCli really configures: HSRP is Cisco-only; Junos/EOS run VRRP; AOS-CX uses VSX active-gateway (active-active, not VRRP — A097) (engine-protocols-3) */
   const fhrp=['ios','nxos'].includes(fl(g))?'HSRP':fl(g)==='aruba'?'VSX active gateway':'VRRP';
   step({check:()=>k.vlans.every(v=>{const ip=k.kind==='svi'?memberIp(k,v,gi):gwIp(k,v);return hasIp(g.id,ip)&&(k.gws.length<2||hasVip(g.id,v,gwIp(k,v)))&&(!helper||hasHelper(g.id,ip,helper))&&(!(D.useOspf&&['aruba','junos','nxos'].includes(fl(g))&&k.kind==='svi')||(dv(g.id).net?.ospf?.networks??[]).some(x=>x.net===ip||(x.wildcard!=='0.0.0.0'&&n2(ip).every((o,i)=>(o&~n2(x.wildcard)[i]&255)===(n2(x.net)[i]&~n2(x.wildcard)[i]&255)))));})&&(!guestAcl||['fortios','panos','junos'].includes(fl(g))||ifsOf(g.id).some(i=>i.vlan===(k.home?30:VL.guest)&&!!ifExtra(i).aclIn))&&(!camAcl||['fortios','panos','junos'].includes(fl(g))||ifsOf(g.id).some(i=>i.vlan===VL.cameras&&!!ifExtra(i).aclIn))&&(!mgUsed||['fortios','panos'].includes(fl(g))||ifsOf(g.id).some(i=>(i.vlan===VL.data||i.vlan===VL.voice)&&ifExtra(i).aclIn===PROTECT_MGMT_ACL)),id:`build:gw:${k.key}:${g.id}`,phase:'gateway',priority:88,device:g.id,port:k.gwPort,title:`Gateways on ${g.name}: ${k.vlans.map(v=>`${k.home&&v===1?'LAN':'VLAN '+v} ${subnetOf(k,v)}/24`).join(', ')}${k.gws.length>1?` (${fhrp})`:''}`,
    why:`${k.kind==='svi'?'SVIs on the Layer 3 switch route between VLANs at line rate':k.kind==='sub'?'Router-on-a-stick: one 802.1Q sub-interface per VLAN on the link to the switch':'The LAN port is the hosts\' default gateway'}${k.gws.length>1?`; ${fhrp} shares the virtual gateway .1 between ${k.gws.map(x=>x.name).join(' and ')} so a failure is invisible to hosts`:''}${helper?`; ip helper-address relays DHCP to ${srv!.name} (${helper})`:''}${guestAcl?'; the guest VLAN gets an ACL that only allows its gateway and the internet':''}${camAcl?'; the camera VLAN gets one that only allows its gateway and the server VLAN (the recorder), so a hijacked camera reaches nothing else':''}${mgUsed?'; the user VLANs get PROTECT-MGMT (a firewall policy on FortiGate / PAN-OS), so a user PC cannot even reach a switch\'s management address':''}.`,
    cli:[{device:g.id,lines:cfgWrap(g,lines)}],verify:verify(g,'gw'),
    apply:edit([g.id],get=>{const x=get(g.id),n=net(x);if(guestAcl){n.acls??={};n.acls['GUEST-IN']=aclStored(g,guestAcl);}if(camAcl){n.acls??={};n.acls['CAMERAS-IN']=aclStored(g,camAcl);}if(mgUsed){n.acls??={};n.acls[PROTECT_MGMT_ACL]=aclStored(g,mgAcl!);}
     if(k.kind==='svi'){n.ipRouting=true;n.svis??={};for(const v of k.vlans){const s=(n.svis[String(v)]??={}) as NonNullable<NetConfig['svis']>[string]&{aclIn?:string;aclOut?:string};s.ip=memberIp(k,v,gi);s.mask=M24;
       if(k.gws.length>1)s.standby={...(s.standby??{}),[String(v)]:{ip:gwIp(k,v),priority:gi===0?110:100,preempt:true}};if(helper)s.helper=[helper];const a=aclFor(v);if(a?.in)s.aclIn=a.in;if(a?.out)s.aclOut=a.out;}}
     else if(k.kind==='sub'){const i=ifc(x,k.gwPort!);for(const v of k.vlans){if(k.home&&v===1){i.ip=gwIp(k,1);i.mask=M24;continue;}i.sub??={};const s=(i.sub[String(v)]??={vlan:v,ip:'',mask:M24}) as {vlan:number;ip:string;mask:string;aclIn?:string;aclOut?:string};s.vlan=v;s.ip=gwIp(k,v);s.mask=M24;const a=aclFor(v);if(a?.in)s.aclIn=a.in;if(a?.out)s.aclOut=a.out;}}
     else{const i=ifc(x,k.gwPort!);i.ip=gwIp(k,k.vlans[0]);i.mask=M24;}})});}}
 // 6 · DHCP pools on each DHCP server
 const pools=new Map<string,{srv:Device;list:DhcpPool[]}>(),poolIf=new Map<string,string>();for(const k of D.blocks){const srv=D.dhcpServer.get(k.key);if(!srv)continue;const e=pools.get(srv.id)??{srv,list:[]};
  for(const v of k.vlans){if(v===VL.servers||(v===VL.mgmt&&!k.hosts.some(h=>h.kind==='ap')))continue; /* VLAN 99 leases only to APs; switches there are static */const name=`${k.home?(v===1?'HOME':'GUEST'):`B${k.idx}-${({10:'DATA',20:'VOICE',30:'GUEST',40:'CAMERAS',99:'MGMT'} as Record<number,string>)[v]??v}`}`;poolIf.set(subnetOf(k,v),k.kind==='sub'&&!(k.home&&v===1)?(fl(srv)==='fortios'?`vlan${v}`:`${ifName(srv,k.gwPort!)}.${v}`):k.gwPort?ifName(srv,k.gwPort):fl(srv)==='junos'?`irb.${v}`:`Vlan${v}`);e.list.push({name,network:subnetOf(k,v),mask:M24,gateway:gwIp(k,v),dns:'8.8.8.8',excluded:[`${ipAdd(subnetOf(k,v),1)}-${ipAdd(subnetOf(k,v),20)}`]} as DhcpPool);}
  pools.set(srv.id,e);}
 for(const {srv,list} of pools.values())if(list.length){const dl=cfgWrap(srv,list.flatMap((p,i)=>dhcpCli(srv,p,i+1,poolIf.get(p.network)??'')));step({check:()=>list.every(p=>(dv(srv.id).net?.dhcpPools??[]).some(q=>q.network===p.network)),id:`build:dhcp:${srv.id}`,phase:'dhcp',priority:86,device:srv.id,title:`DHCP on ${srv.name}: ${list.length} pool${list.length>1?'s':''} (${list.map(p=>p.name).join(', ')})`,
  why:`Hosts, phones and APs lease their address, gateway and DNS (8.8.8.8) automatically; .1–.20 are excluded for gateways and static gear.${D.blocks.some(k=>D.dhcpServer.get(k.key)===srv&&!k.gws.includes(srv))?' Remote VLANs reach this server through the gateways\' ip helper-address relay.':''}${!dl.length?' On this platform DHCP runs on a dedicated DHCP server — press Apply to provision the lab pools.':''}`,
  cli:dl.length?[{device:srv.id,lines:dl}]:[],verify:verify(srv,'dhcp'),
  apply:edit([srv.id],g=>{const n=net(g(srv.id));n.dhcpPools=[...(n.dhcpPools??[]).filter(p=>!list.some(q=>q.name===p.name)),...list];})});}
 // 7 · NAT on each edge
 for(const w of D.wan){const e=w.edge;const inside=insideIfs(D,e,w.port);if(!inside.length&&['fortios','panos'].includes(fl(e)))continue; /* nothing to translate (app-hosting EDGE-FW-2): its policy would name no source interface, which FortiOS refuses */
  const nl=fl(e)==='junos'&&e.kind!=='firewall'?[]:cfgWrap(e,natCli(e,w.port,inside,D.blocks.filter(x=>x.vlans.includes(VL.servers)).map(x=>subnetOf(x,VL.servers))));
  step({check:()=>{const n=dv(e.id).net as (NetConfig&{fwModel?:{natRules?:unknown[]}})|undefined;return !!n&&((!!n.nat?.overload&&n.ifaces?.[w.port]?.nat==='outside')||(n.fwModel?.natRules?.length??0)>0);},id:`build:nat:${e.id}`,phase:'nat',priority:84,device:e.id,title:e.modelKey==='mx204'?`Internet NAT for ${e.name} (on a real network: an SRX or the firewall)` /* an MX204 cannot PAT (junosNatWhy) */:`NAT overload (PAT) on ${e.name}: inside ${inside.length} interface${inside.length===1?'':'s'}, outside ${IFN(e,w.port)}`,
   why:'Private RFC 1918 addresses are not routed on the internet; PAT rewrites them to the WAN address with unique ports so every inside host can browse through one public IP.'+(fl(e)==='junos'&&e.kind!=='firewall'?junosNatWhy(e):!nl.length?' On core/edge routers without inline PAT in this lab, NAT runs on the perimeter firewall — press Apply to stand in for it here.':''),
   cli:nl.length?[{device:e.id,lines:nl}]:[],verify:verify(e,'nat'),
   apply:edit([e.id],g=>{const x=g(e.id),n=net(x);ifc(x,w.port).nat='outside';for(const i of inside){const c2=ifc(x,i.port);if(i.sub){c2.sub??={};const s=c2.sub[i.sub] as {nat?:string}|undefined;if(s)s.nat='inside';else c2.nat='inside';}else c2.nat='inside';}
    n.acls??={};n.acls['NAT']={type:'standard',rules:[{seq:10,action:'permit',src:'10.0.0.0',srcWild:'0.255.255.255'},{seq:20,action:'permit',src:'172.16.0.0',srcWild:'0.15.255.255'},{seq:30,action:'permit',src:'192.168.0.0',srcWild:'0.0.255.255'}]} as Acl;n.nat={...(n.nat??{}),overload:{acl:'NAT',iface:w.port}};})});}
 // 8 · Wi-Fi SSIDs on APs (and on a consumer Wi-Fi router's own radios)
 {const seenGw=new Set<string>();for(const k of D.blocks)for(const g of k.gws){if(seenGw.has(g.id)||!hasRadio(g))continue;seenGw.add(g.id);
  const mine=full.devices.filter(cl=>cl.net?.wifi?.ap&&(cl.net.wifi.ap===g.id||cl.net.wifi.ap===g.name));if(!mine.length)continue;
  const want=new Map<string,{name:string;vlan:number;security:'wpa2';psk:string}>();
  for(const cl of full.devices){const w=cl.net?.wifi;if(!w)continue;const v=D.hostVlan.get(cl.id)??(k.home?1:VL.data);if(!want.has(w.ssid)&&(mine.includes(cl)||k.home))want.set(w.ssid,{name:w.ssid,vlan:v,security:'wpa2',psk:w.psk??'Ch@ngeMe-Lab1'});}
  const ssids=[...want.values()].sort((x,y)=>x.vlan-y.vlan||(x.name<y.name?-1:1));
  step({check:()=>ssids.every(x=>(dv(g.id).net?.ssids??[]).some(q=>q.name===x.name&&q.vlan===x.vlan)),id:`build:wifi:${g.id}`,phase:'wifi',priority:80,device:g.id,title:`Wi-Fi on ${g.name}: SSID ${ssids.map(s=>`${s.name}→${s.vlan===30&&k.home?'guest network':`VLAN ${s.vlan}`}`).join(', ')} (WPA2)`,
   why:`The router's own radios serve ${mine.map(x=>x.name).join(', ')}${ssids.some(x=>x.vlan===30)&&k.home?'; the guest SSID lands on the isolated guest network (192.168.30.0/24), which cannot reach the home LAN':''}.`,
   cli:[{device:g.id,lines:cfgWrap(g,ssids.map(s=>`wlan ${s.name} ${s.vlan} wpa2 ${s.psk}`))}],verify:verify(g,'ip'),
   apply:edit([g.id],gg=>{net(gg(g.id)).ssids=ssids;})});}}
 for(const k of D.blocks)for(const ap of k.hosts.filter(h=>h.kind==='ap')){const dataV=k.home?1:VL.data,guest=k.vlans.includes(k.home?30:VL.guest)?(k.home?30:VL.guest):undefined;
  // the SSIDs the wireless clients already expect (name + passphrase) win; otherwise lab defaults
  const want=new Map<string,{name:string;vlan:number;security:'wpa2';psk:string}>();
  for(const cl of full.devices){const w=cl.net?.wifi;if(!w||(w.ap&&w.ap!==ap.id&&w.ap!==ap.name))continue;const v=D.hostVlan.get(cl.id)??(isGuest(cl)&&guest?guest:dataV);if(!want.has(w.ssid))want.set(w.ssid,{name:w.ssid,vlan:v,security:'wpa2',psk:w.psk??'Ch@ngeMe-Lab1'});}
  const ssids=want.size?[...want.values()]:[{name:k.home?'HOME':'CORP',vlan:dataV,security:'wpa2' as const,psk:'Ch@ngeMe-Lab1'},...(guest?[{name:'GUEST',vlan:guest,security:'wpa2' as const,psk:'Guest-Wifi-2026'}]:[])];
  step({check:()=>ssids.every(x=>(dv(ap.id).net?.ssids??[]).some(q=>q.name===x.name&&q.vlan===x.vlan)),id:`build:wifi:${ap.id}`,phase:'wifi',priority:80,device:ap.id,title:`Wi-Fi on ${ap.name}: SSID ${ssids.map(s=>`${s.name}→VLAN ${s.vlan}`).join(', ')} (WPA2)`,
   why:`Each SSID maps to a VLAN so wireless users land in the right subnet${guest?'; the guest SSID is isolated by the guest VLAN ACL':''}. ${D.blocks.some(k=>k.mgmt&&k.hosts.includes(ap))?'The AP itself leases its management address on VLAN 99, its port\'s native VLAN.':'The AP itself leases its management address by DHCP.'}`,
   cli:[{device:ap.id,lines:['ip address dhcp',...ssids.map(s=>`wlan ${s.name} ${s.vlan} wpa2 ${s.psk}`)]}],verify:{device:ap.id,command:'show wlan summary'},
   apply:edit([ap.id],g=>{const n=net(g(ap.id));n.ssids=ssids;n.host={...(n.host??{}),mode:'dhcp'} as NetConfig['host'];})});}
 // 9 · hosts: DHCP (servers static in their subnet)
 for(const k of D.blocks){const dyn=k.hosts.filter(h=>h.kind!=='server'&&h.kind!=='ap'),srvs=k.hosts.filter(h=>h.kind==='server'),sv=D.mode==='dc'?k.vlans[0]:k.vlans.includes(VL.servers)?VL.servers:k.vlans[0];
  if(dyn.length)step({check:()=>dyn.every(h=>dv(h.id).net?.host?.mode==='dhcp'),id:`build:hosts:${k.key}`,phase:'hosts',priority:78,device:dyn[0].id,title:`Set ${dyn.length} host${dyn.length>1?'s':''} behind ${k.gws.map(g=>g.name).join('/')} to DHCP`,
   why:'Endpoints take their address, gateway and DNS from the DHCP pools just created — nothing to type per PC, and moves between ports keep working.',
   cli:dyn.map(h=>({device:h.id,lines:[hostDhcpCli(full,h)]})),verify:{device:dyn[0].id,command:/windows/i.test(hostOs(dyn[0]))?'ipconfig /all':'ip addr'},
   apply:edit(dyn.map(h=>h.id),g=>{for(const h of dyn){const n=net(g(h.id));if(n.host?.mode!=='dhcp')n.host={mode:'dhcp'};}})});
  if(srvs.length)step({check:()=>srvs.every((h,i)=>dv(h.id).net?.host?.ip===ipAdd(subnetOf(k,sv),11+i)),id:`build:servers:${k.key}`,phase:'hosts',priority:78,device:srvs[0].id,title:`Give ${srvs.length} server${srvs.length>1?'s':''} static addresses in ${subnetOf(k,sv)}/24`,
   why:'Servers keep fixed addresses (DNS records, firewall rules and monitoring point at them); .11 upward stays outside the DHCP range.',
   cli:srvs.map((h,i)=>({device:h.id,lines:[`ip addr add ${ipAdd(subnetOf(k,sv),11+i)}/24 dev ${hostNicName(full,h)}`,`ip route add default via ${gwIp(k,sv)}`]})),verify:{device:srvs[0].id,command:`ping -c 3 ${gwIp(k,sv)}`},
   apply:edit(srvs.map(h=>h.id),g=>{srvs.forEach((h,i)=>{const n=net(g(h.id));n.host={mode:'static',ip:ipAdd(subnetOf(k,sv),11+i),mask:M24,gateway:gwIp(k,sv)};});})});}
 // 9b · management addresses: every CLI-managed access switch in a management block gets VLAN 99 .11 upward and a default route to .1
 for(const m of mgmtAddrs(D)){const s=m.sw,f=fl(s);
  const lines=[...mgmtSviCli(s,m.ip),...(f==='ios'?[`ip default-gateway ${m.gw}`]:routeCli(s,'0.0.0.0','0.0.0.0',m.gw))];
  step({check:()=>{const x=dv(s.id),sv=x.net?.svis?.[String(VL.mgmt)];return sv?.ip===m.ip&&(f==='ios'?x.net?.defaultGateway===m.gw:(x.net?.routes??[]).some(r=>r.prefix==='0.0.0.0'&&r.mask==='0.0.0.0'&&r.nextHop===m.gw));},
   id:`build:mgmtip:${s.id}`,phase:'mgmt',priority:87,device:s.id,title:`Management address on ${s.name}: VLAN 99 ${m.ip}/24`,
   why:`The switch needs an address of its own to be reached for SSH, SNMP and syslog once it is in the rack. It lives in the management VLAN (99), away from user traffic, with ${m.gw} (the block gateway) as its way to every other subnet, so a management station anywhere can reach it.`,
   cli:[{device:s.id,lines:cfgWrap(s,lines)}],verify:{device:s.id,command:`ping ${m.gw}`},
   apply:edit([s.id],g=>{const n=net(g(s.id));n.svis??={};n.svis[String(VL.mgmt)]={...(n.svis[String(VL.mgmt)]??{}),ip:m.ip,mask:M24}; /* VLAN 99 itself comes from the L2 step; AOS-CX and FortiSwitch create it with the SVI when it is missing, as their CLIs do */
    if(f==='aruba'||f==='fortios'){n.vlans??={};n.vlans[String(VL.mgmt)]??=(f==='aruba'?'VLAN0099':'VLAN99');}
    if(f==='ios')n.defaultGateway=m.gw;else n.routes=[...(n.routes??[]).filter(r=>!(r.prefix==='0.0.0.0'&&r.mask==='0.0.0.0')),{prefix:'0.0.0.0',mask:'0.0.0.0',nextHop:m.gw}];
    if(f==='fortios')n.defaultGateway=m.gw; /* firewall.ts mirrors a FortiSwitch's default route into defaultGateway */
    if(f==='aruba'||f==='junos')n.ipRouting=true;})});} /* an AOS-CX / Junos SVI address turns routing on in aruba.ts / junos.ts (checker B1) */
 // 10 · secure management (SSH only) on every managed network device
 /* who may log in (Ian, 2026-12-12: restrict, as real networks do, and teach how to open it): the management VLANs and the server VLANs
    (where an admin station or NMS lives), on every OS that models a login list (src/net/mgmtAccess.ts: IOS / NX-OS / EOS / AOS-CX / Junos / FortiOS cover
    the whole box; PAN-OS `permitted-ip` covers only its MGT port, so the step says so: the data interfaces, where the lab reaches a firewall, are
    governed by their interface management profile, which this step does not change. FTD is configured in FDM / FMC, not by the build; UniFi has no
    per-device SSH source list). A refused SSH names the list and the lines that admit the learner's host (engine.ts) */
 /* a data-centre build puts the servers (each leaf pair) and the out-of-band management switch on their block's VLAN 10: those are its
    management and server networks, as the DC planners' MGMT-SSH (servers + OOB-MGMT) (2026-12-13) */
 const mgmtNets=D.mode==='dc'?[...new Set(D.blocks.filter(k=>k.vlans.length).map(k=>subnetOf(k,k.vlans[0])))]:[...new Set([...D.blocks.filter(k=>k.vlans.includes(VL.mgmt)).map(k=>subnetOf(k,VL.mgmt)),...D.blocks.filter(k=>k.vlans.includes(VL.servers)).map(k=>subnetOf(k,VL.servers))])];
 for(const d of b.devices.filter(x=>(x.kind==='switch'||x.kind==='router'||x.kind==='firewall')&&!prov.has(x.id)&&!D.ha.some(h=>h.b.id===x.id)&&['ios','nxos','eos','junos','aruba','fortios','panos'].includes(fl(x)))){const vtyAcl=mgmtNets.length>0&&(RESTRICT_OS as readonly string[]).includes(fl(d))&&(fl(d)!=='ios'||flavorOf(d)==='ios'); /* every CLI OS that models a login list (2026-12-14 incl. PAN-OS permitted-ip); FTD uses CLISH/FDM */
  step({check:()=>{const n=dv(d.id).net;return !!n&&(n.users??[]).length>0&&((n.vty?.transport??[]).includes('ssh')||!!n.services?.ssh?.enabled)&&(!vtyAcl||!!mgmtGate(dv(d.id)));},id:`build:mgmt:${d.id}`,phase:'mgmt',priority:65,device:d.id,title:`SSH-only management on ${d.name}`,
   why:`A local admin account, an enable secret, RSA keys and SSH-only VTY lines: management sessions are encrypted and authenticated instead of open or in clear text.${vtyAcl?fl(d)==='panos'?` The MGT port's permitted-ip list lets only the management and server networks (${mgmtNets.join(', ')}) log in through the management port. It does not cover the data interfaces, where the lab reaches the firewall: only the permitted-ip list of an interface management profile on them would, and this step sets none.`:` ${fl(d)==='fortios'?'Trusted hosts on the admin account let':'The MGMT-SSH list lets'} only the management and server networks (${mgmtNets.join(', ')}) log in; to practise from a PC, admit its address (a refused SSH shows the line on this OS).`:''}`,
   cli:[{device:d.id,lines:cfgWrap(d,mgmtCli(d,hostnameFor(full,d),vtyAcl?mgmtNets:undefined))}],verify:verify(d,'ssh'),
   apply:edit([d.id],g=>{const x0=g(d.id);if(FACTORY.test(x0.name.trim()))x0.name=hostnameFor(full,d);const n=net(x0);n.enableSecret??='Ch@ngeMe-Lab1';n.domain??='lab.local';if((n.rsaKeyBits??0)<2048)n.rsaKeyBits=2048;if(!(n.users??[]).length)n.users=[{name:'admin',privilege:15,secret:'Ch@ngeMe-Lab1'}];n.vty={transport:['ssh'],login:'local'};
    if(vtyAcl)restrictState(n,fl(d),mgmtNets);})});} /* src/net/mgmtAccess.ts: the state each OS's lines store (B1) */
 const active=consistent(b,D)&&steps.some(s=>!s.done);
 return {design:D,steps,active};
}

/** Management addresses in VLAN 99 (docs/PLAN-mgmt-vlan.md): per management block, its CLI-managed access switches by id take .11-.20,
    then .4-.10 (all inside the DHCP pools' .1-.20 exclusion; the gateways hold .1-.3); a block with more than 17 gets none past that. */
function mgmtAddrs(D:Design):{sw:Device;ip:string;gw:string}[]{const out:{sw:Device;ip:string;gw:string}[]=[];
 for(const k of D.blocks){if(!k.mgmt)continue;const list=D.access.filter(s=>k.sws.has(s.id)&&!k.gws.includes(s)&&!['gui','sonic','ciena'].includes(fl(s))&&flavorOf(s)!=='none'&&!/unmanaged/i.test(s.name)).sort(byName);
  list.forEach((s,i)=>{const h=i<10?11+i:i<17?4+i-10:0;if(h)out.push({sw:s,ip:ipAdd(subnetOf(k,VL.mgmt),h),gw:gwIp(k,VL.mgmt)});});}
 return out;}
/** a management SVI on a Layer 2 switch (no FHRP, no routing): FortiSwitchOS puts it on the internal switch interface */
function mgmtSviCli(d:Device,ip:string):string[]{if(fl(d)==='fortios')return ['config system interface',' edit "mgmt99"','  set vlanid 99','  set interface "internal"',`  set ip ${ip} 255.255.255.0`,'  set allowaccess ping https ssh',' next','end'];return sviCli(d,VL.mgmt,ip);}
/** The plan only drives the advisor while the board's addressing is a subset of the design (factory-fresh or built by the plan). */
function consistent(b:Board,D:Design):boolean{const ok=new Set<string>();const P=new Set(D.provider.map(d=>d.id));
 for(const w of D.wan)ok.add(w.ip);for(const l of D.p2p){ok.add(l.ipA);ok.add(l.ipB);}for(const v of D.loop.values())ok.add(v);for(const m of mgmtAddrs(D))ok.add(m.ip);
 for(const k of D.blocks)for(const v of k.vlans){ok.add(gwIp(k,v));k.gws.forEach((_,i)=>ok.add(memberIp(k,v,i)));for(let h=11;h<11+k.hosts.length;h++)ok.add(ipAdd(subnetOf(k,v),h));}
 for(const d of b.devices){if(P.has(d.id))continue;const n=d.net;if(!n)continue;
  if(n.host?.mode==='static'&&n.host.ip&&!ok.has(n.host.ip))return false;
  for(const i of Object.values(n.ifaces??{})){if(i.ip&&!ok.has(i.ip))return false;for(const s of Object.values(i.sub??{}))if(s.ip&&!ok.has(s.ip))return false;}
  for(const s of Object.values(n.svis??{}))if(s.ip&&!ok.has(s.ip))return false;for(const l of Object.values(n.loopbacks??{}))if(l.ip&&!ok.has(l.ip))return false;}
 return true;}

function ospfIfsOf(D:Design,d:Device):OspfIfs{const oi:OspfIfs={ports:[],subs:[],svis:[],hostPorts:[]};for(const l of D.p2p){if(l.a.id===d.id)oi.ports.push(l.pa);if(l.b.id===d.id)oi.ports.push(l.pb);}
 const perIf=['aruba','junos','nxos'].includes(fl(d));for(const k of D.blocks){if(!k.gws.includes(d)||(perIf&&k.kind==='svi'))continue;if(k.kind==='svi')oi.svis.push(...k.vlans);else if(k.kind==='sub')for(const v of k.vlans){if(k.home&&v===1)oi.hostPorts.push(k.gwPort!);else oi.subs.push({port:k.gwPort!,v});}else oi.hostPorts.push(k.gwPort!);}return oi;}
function passiveIfs(D:Design,d:Device):string[]{const out:string[]=[];for(const k of D.blocks){if(!k.gws.includes(d))continue;
 if(k.kind==='svi')for(const v of k.vlans)out.push(`Vlan${v}`);else if(k.kind==='sub')for(const v of k.vlans)out.push(k.home&&v===1?ifName(d,k.gwPort!):`${ifName(d,k.gwPort!)}.${v}`);else out.push(ifName(d,k.gwPort!));}return out;}
function insideIfs(D:Design,e:Device,wanPort:string):{port:string;sub?:string}[]{const out:{port:string;sub?:string}[]=[];
 for(const l of D.p2p){if(l.a.id===e.id)out.push({port:l.pa});if(l.b.id===e.id)out.push({port:l.pb});}
 for(const k of D.blocks)if(k.gws.includes(e)&&k.gwPort){if(k.kind==='sub'){for(const v of k.vlans)out.push(k.home&&v===1?{port:k.gwPort}:{port:k.gwPort,sub:String(v)});}else out.push({port:k.gwPort});}
 return out.filter(x=>x.port!==wanPort);}
/** PROTECT-MGMT, inbound on the user VLANs: deny every management network (seq 100 up; an admitted host goes above, at 10, 20 …), permit the rest */
function protectMgmtAclOf(D:Design):Acl{return protectMgmtAcl([...new Set(D.blocks.filter(x=>x.vlans.includes(VL.mgmt)).map(x=>subnetOf(x,VL.mgmt)))]);}
/** CAMERAS-IN, as the planner's cameraAcl: the camera VLAN reaches its gateway(s) and every server VLAN (the recorder), nothing else */
function camAclOf(k:Block,D:Design):Acl{const netw=subnetOf(k,VL.cameras),srv=D.blocks.filter(x=>x.vlans.includes(VL.servers)).map(x=>subnetOf(x,VL.servers));
 /* DHCP first: an inbound interface ACL also filters the DISCOVER (0.0.0.0 → 255.255.255.255, UDP 67), so without it no camera leases (checker); only
    to the broadcast address — `any any eq 67` let cameras send UDP 67 to every VLAN and the internet (checker round 4). Renewals go to the gateway (seq 5) */
 return {type:'extended',rules:[{seq:3,action:'permit',proto:'udp',src:'any',dst:'host 255.255.255.255',dport:67},{seq:5,action:'permit',proto:'ip',src:netw,srcWild:'0.0.0.255',dst:`host ${gwIp(k,VL.cameras)}`},
  ...k.gws.map((_,i)=>({seq:6+i,action:'permit' as const,proto:'ip' as const,src:netw,srcWild:'0.0.0.255',dst:`host ${memberIp(k,VL.cameras,i)}`})),
  ...srv.map((s,i)=>({seq:10+i,action:'permit' as const,proto:'ip' as const,src:netw,srcWild:'0.0.0.255',dst:s,dstWild:'0.0.0.255'})),
  {seq:90,action:'deny',proto:'ip',src:'any',dst:'any'}]} as Acl;}
function guestAclOf(k:Block):Acl{const v=k.home?30:VL.guest,netw=subnetOf(k,v);return {type:'extended',rules:[
 {seq:5,action:'permit',proto:'ip',src:netw,srcWild:'0.0.0.255',dst:`host ${gwIp(k,v)}`},
 ...k.gws.map((_,i)=>({seq:6+i,action:'permit' as const,proto:'ip' as const,src:netw,srcWild:'0.0.0.255',dst:`host ${memberIp(k,v,i)}`})),
 {seq:10,action:'deny',proto:'ip',src:netw,srcWild:'0.0.0.255',dst:'10.0.0.0',dstWild:'0.255.255.255'},
 {seq:20,action:'deny',proto:'ip',src:netw,srcWild:'0.0.0.255',dst:'172.16.0.0',dstWild:'0.15.255.255'},
 {seq:30,action:'deny',proto:'ip',src:netw,srcWild:'0.0.0.255',dst:'192.168.0.0',dstWild:'0.0.255.255'},
 {seq:40,action:'permit',proto:'ip',src:'any',dst:'any'}]} as Acl;}

// ------------------------------------------------------------------ CLI emitters (exact per vendor)
function routeCli(d:Device,p:string,m:string,nh:string):string[]{switch(fl(d)){
 case 'junos':return [`set routing-options static route ${p}/${len(m)} next-hop ${nh}`];
 case 'fortios':return ['config router static',' edit 1',`  set dst ${p} ${m}`,`  set gateway ${nh}`,' next','end'];
 case 'panos':return [`set network virtual-router default routing-table ip static-route default destination ${p}/${len(m)} nexthop ip-address ${nh}`];
 case 'iosxr':return ['router static',' address-family ipv4 unicast',`  ${p}/${len(m)} ${nh}`,' exit','exit'];
 case 'sonic':return [`sudo config route add prefix ${p}/${len(m)} nexthop ${nh}`];
 case 'ciena':return d.modelKey==='ciena-8112'?[`rib vrf default ipv4 ${p}/${len(m)} next-hop ${nh}`]:[];
 case 'nxos':case 'eos':case 'aruba':return [`ip route ${p}/${len(m)} ${nh}`];
 case 'gui':return [`Web UI › Internet › Gateway ${nh}`];
 default:return [`ip route ${p} ${m} ${nh}`];}}
function loopCli(d:Device,ip:string):string[]{switch(fl(d)){
 case 'junos':return [`set interfaces lo0 unit 0 family inet address ${ip}/32`];
 case 'fortios':return ['config system interface',' edit "loopback0"','  set vdom "root"','  set type loopback',`  set ip ${ip} 255.255.255.255`,'  set allowaccess ping',' next','end'];
 case 'panos':return [`set network interface loopback units loopback.0 ip ${ip}/32`];
 case 'sonic':return [`sudo config interface ip add Loopback0 ${ip}/32`];
 case 'iosxr':return ['interface Loopback0',` ipv4 address ${ip} 255.255.255.255`,'exit'];
 case 'nxos':case 'eos':case 'aruba':return ['interface loopback0',` ip address ${ip}/32`,'exit'];
 default:return ['interface Loopback0',` ip address ${ip} 255.255.255.255`,'exit'];}}
function l2Cli(s:Device,vlans:[number,string][],prof:Record<string,PortProfile>,extra:Record<string,{voiceVlan?:number;nativeVlan?:number;channelGroup?:{id:number;mode:string}}>,stp?:number,eosPv=false):string[]{
 const f=fl(s),out:string[]=[];const P=Object.entries(prof);
 if(f==='sonic')return [...vlans.map(([v])=>`sudo config vlan add ${v}`),...P.flatMap(([p,pr])=>pr.mode==='access'?[`sudo config vlan member add -u ${pr.vlan} ${ifName(s,p)}`]:pr.allowed.map(v=>`sudo config vlan member add ${extra[p]?.nativeVlan===v?'-u ':''}${v} ${ifName(s,p)}`))];
 if(f==='junos'){for(const [v,n] of vlans)out.push(`set vlans ${n} vlan-id ${v}`);const aes=new Map<number,PortProfile>();
  for(const [p,pr] of P){const n=ifName(s,p),cg=extra[p]?.channelGroup;if(cg){out.push(`set interfaces ${n} ether-options 802.3ad ae${cg.id-1}`);aes.set(cg.id-1,pr);continue;}
   out.push(`delete interfaces ${n} unit 0 family ethernet-switching vlan members`,`set interfaces ${n} unit 0 family ethernet-switching interface-mode ${pr.mode}`,...(pr.mode==='access'?[pr.vlan]:pr.allowed).map(v=>`set interfaces ${n} unit 0 family ethernet-switching vlan members ${v}`));
   if(extra[p]?.nativeVlan&&extra[p].nativeVlan!==1)out.push(`set interfaces ${n} native-vlan-id ${extra[p].nativeVlan}`);if(extra[p]?.voiceVlan)out.push(`set switch-options voip interface ${n}.0 vlan ${extra[p].voiceVlan}`);}
  for(const [ae,pr] of aes)out.push(`set chassis aggregated-devices ethernet device-count ${aes.size}`,`set interfaces ae${ae} aggregated-ether-options lacp active`,`set interfaces ae${ae} unit 0 family ethernet-switching interface-mode ${pr.mode}`,...(pr.mode==='access'?[pr.vlan]:pr.allowed).map(v=>`set interfaces ae${ae} unit 0 family ethernet-switching vlan members ${v}`));
  if(stp)out.push(`set protocols rstp bridge-priority ${stp/1024}k`);return out;}
 if(f==='fortios'){const vv=Object.values(extra).find(e=>e.voiceVlan)?.voiceVlan;if(vlans.length)out.push('config switch vlan',...vlans.flatMap(([v,n])=>[` edit ${v}`,`  set description "${n}"`,' next']),'end');
  out.push('config switch interface',...P.flatMap(([p,pr])=>[` edit "${ifName(s,p)}"`,...(pr.mode==='access'?[`  set native-vlan ${pr.vlan}`]:[`  set native-vlan ${extra[p]?.nativeVlan??1}`,`  set allowed-vlans ${pr.allowed.filter(v=>v!==(extra[p]?.nativeVlan??1)).join(' ')}`]),...(pr.mode==='access'?['  set edge-port enabled']:[]),' next']),'end');
  const lags=new Map<number,string[]>();for(const [p,e] of Object.entries(extra))if(e.channelGroup){const l=lags.get(e.channelGroup.id)??[];l.push(p);lags.set(e.channelGroup.id,l);}
  if(vv)out.push('config switch lldp-profile',' edit "default"','  config med-network-policy','   edit "voice"','    set status enable',`    set vlan ${vv}`,'    set assign-vlan enable','    set dscp 46','   next','  end',' next','end');
  if(lags.size)out.push('config switch trunk',...[...lags].flatMap(([id,ps])=>[` edit "LAG${id}"`,'  set mode lacp-active',`  set members ${ps.map(p=>`"${ifName(s,p)}"`).join(' ')}`,' next']),'end');
  /* FortiSwitchOS runs MSTP: instance 0 (the CIST) carries every VLAN, so its priority roots them all */
  if(stp)out.push('config switch stp instance',' edit "0"',`  set priority ${stp}`,' next','end');return out;}
 if(f==='gui'){out.push(...vlans.map(([v,n])=>`Settings › Networks › Create VLAN ${v} "${n}"`),...P.map(([p,pr])=>`Ports › ${ifName(s,p)} › ${pr.mode==='access'?`Native VLAN ${pr.vlan}`:`Tagged VLANs ${pr.allowed.join(',')}`}`));
  if(stp)out.push(`Devices › ${s.name} › Settings › Spanning Tree › Priority ${stp}`);return out;}
 if(f==='aruba'){const voice=new Set(Object.values(extra).map(e=>e.voiceVlan).filter(Boolean));for(const [v,n] of vlans)out.push(`vlan ${v}`,` name ${n}`,...(voice.has(v)?[' voice']:[]),'exit');
  const lags=new Set(Object.values(extra).map(e=>e.channelGroup?.id).filter((x):x is number=>!!x));for(const id of lags)out.push(`interface lag ${id}`,' no shutdown',' no routing',' lacp mode active','exit');
  for(const [p,pr] of P){out.push(`interface ${ifName(s,p)}`,' no shutdown',' no routing');if(pr.mode==='access')out.push(` vlan access ${pr.vlan}`);else{out.push(` vlan trunk native ${extra[p]?.nativeVlan??1}`,` vlan trunk allowed ${[...new Set([extra[p]?.nativeVlan??1,...pr.allowed])].sort((a,b)=>a-b).join(',')}`);}if(extra[p]?.channelGroup)out.push(` lag ${extra[p].channelGroup!.id}`);out.push('exit');}
  /* MSTP (the AOS-CX default) roots the CIST; rpvst, or a gateway above Rapid PVST+ switches (eosPv), roots each VLAN (aruba.ts stores × 4096) */
  if(stp)out.push(...(stpIsMst(s)&&!eosPv?[`spanning-tree priority ${stp/4096}`]:[...(stpIsMst(s)?['spanning-tree mode rpvst']:[]),`spanning-tree vlan ${[1,...vlans.map(v=>v[0])].join(',')} priority ${stp/4096}`]));return out;}
 for(const [v,n] of vlans)out.push(`vlan ${v}`,` name ${n}`,'exit');
 for(const [p,pr] of P){out.push(`interface ${ifName(s,p)}`);if(pr.mode==='access')out.push(' switchport mode access',` switchport access vlan ${pr.vlan}`);else{out.push(' switchport mode trunk',` switchport trunk allowed vlan ${pr.allowed.join(',')}`);if(extra[p]?.nativeVlan)out.push(` switchport trunk native vlan ${extra[p].nativeVlan}`);}
  if(extra[p]?.voiceVlan)out.push(` switchport voice vlan ${extra[p].voiceVlan}`);if(pr.mode==='access')out.push(' spanning-tree portfast');if(extra[p]?.channelGroup)out.push(` channel-group ${extra[p].channelGroup!.id} mode active`);out.push('exit');}
 /* EOS defaults to MSTP, where per-VLAN priority does nothing: root the MST instance; `vlan-id` is EOS's per-VLAN spelling in rapid-pvst (A276),
    which an EOS gateway above Rapid PVST+ switches moves to first (eosPv) */
 if(stp)out.push(...(f==='eos'?(eosPv&&stpIsMst(s)?['spanning-tree mode rapid-pvst',`spanning-tree vlan-id 1-4094 priority ${stp}`]:[stpIsMst(s)?`spanning-tree mst 0 priority ${stp}`:`spanning-tree vlan-id 1-4094 priority ${stp}`]):[f==='nxos'?`spanning-tree vlan 1-3967 priority ${stp}` /* NX-OS reserves VLANs 3968-4094 */:`spanning-tree vlan ${[1,...vlans.map(v=>v[0])].join(',')} priority ${stp}`]));return out;}
type IfAcl={in?:string;out?:string};
function sviCli(d:Device,v:number,ip:string,hsrp?:{vip:string;prio:number},helper?:string,acl?:IfAcl,ospf=false):string[]{const f=fl(d);const A2=(fn:(name:string,dir:'in'|'out')=>string)=>[...(acl?.in?[fn(acl.in,'in')]:[]),...(acl?.out?[fn(acl.out,'out')]:[])];
 if(f==='junos'){const A=`set interfaces irb unit ${v} family inet address ${ip}/24`;return [A,...(hsrp?[`${A} vrrp-group ${v} virtual-address ${hsrp.vip}`,`${A} vrrp-group ${v} priority ${hsrp.prio}`,`${A} vrrp-group ${v} preempt`]:[]),`set vlans ${({10:'DATA',20:'VOICE',30:'GUEST',40:'CAMERAS',50:'SERVERS',99:'MGMT'} as Record<number,string>)[v]??`VLAN${v}`} l3-interface irb.${v}`,
  ...(helper?[`set forwarding-options dhcp-relay server-group DHCP ${helper}`,`set forwarding-options dhcp-relay group G${v} active-server-group DHCP`,`set forwarding-options dhcp-relay group G${v} interface irb.${v}`]:[]),...A2((x,dr)=>`set interfaces irb unit ${v} family inet filter ${dr==='in'?'input':'output'} ${x}`),...(ospf?[`set protocols ospf area 0.0.0.0 interface irb.${v} passive`]:[])];}
 if(f==='aruba')return [`interface vlan ${v}`,' no shutdown',` ip address ${ip}/24`,...(hsrp?[` active-gateway ip ${hsrp.vip} mac 12:00:00:00:${v.toString(16).padStart(2,'0')}:01`]:[]),...(helper?[` ip helper-address ${helper}`]:[]),...A2((x,dr)=>` apply access-list ip ${x} routed-${dr}`), /* AOS-CX: routed-in / routed-out on a VLAN interface (plain in / out is the bridged `vlan N` context) */...(ospf?[' ip ospf 1 area 0.0.0.0']:[]),'exit'];
 if(f==='eos')return [`interface Vlan${v}`,` ip address ${ip}/24`,...(hsrp?[` vrrp ${v} ipv4 ${hsrp.vip}`,` vrrp ${v} priority-level ${hsrp.prio}`]:[]),...(helper?[` ip helper-address ${helper}`]:[]),...A2((x,dr)=>` ip access-group ${x} ${dr}`),'exit'];
 if(f==='nxos')return ['feature interface-vlan',...(hsrp?['feature hsrp']:[]),...(helper?['feature dhcp']:[]),`interface Vlan${v}`,' no shutdown',` ip address ${ip}/24`,...(hsrp?[` hsrp ${v}`,`  ip ${hsrp.vip}`,`  priority ${hsrp.prio}`,'  preempt']:[]),...(helper?[` ip dhcp relay address ${helper}`]:[]),...A2((x,dr)=>` ip access-group ${x} ${dr}`),...(ospf?[' ip router ospf 1 area 0.0.0.0']:[]),'exit'];
 if(f==='sonic')return [`sudo config vlan add ${v}`,`sudo config interface ip add Vlan${v} ${ip}/24`];
 return [`interface Vlan${v}`,` ip address ${ip} 255.255.255.0`,...(hsrp?[` standby ${v} ip ${hsrp.vip}`,` standby ${v} priority ${hsrp.prio}`,` standby ${v} preempt`]:[]),...(helper?[` ip helper-address ${helper}`]:[]),...A2((x,dr)=>` ip access-group ${x} ${dr}`),' no shutdown','exit'];}
function subCli(d:Device,p:string,v:number,ip:string,acl?:IfAcl,mgZone=true):string[]{const n=ifName(d,p),f=fl(d);
 if(v===1)return cliIfIp(d,p,ip,M24,{desc:'LAN'});
 if(f==='fortios')return ['config system interface',` edit "vlan${v}"`,'  set vdom "root"',`  set interface "${n}"`,`  set vlanid ${v}`,`  set ip ${ip} 255.255.255.0`,'  set allowaccess ping https ssh',' next','end'];
 /* one leaf per line, as PAN-OS shows its set format (and intents.ts teaches): the lab's validator refused `tag N ip A` on one line (B1, 2026-12-13) */
 if(f==='panos')return [`set network interface ethernet ${n} layer3 units ${n}.${v} tag ${v}`,`set network interface ethernet ${n} layer3 units ${n}.${v} ip ${ip}/24`,...PAN_PING(`set network interface ethernet ${n} layer3 units ${n}.${v}`),`set zone ${v===VL.guest?'guest':v===VL.cameras?'cameras':v===VL.mgmt&&mgZone?'mgmt':'trust'} network layer3 ${n}.${v}`]; /* mgmt: VLAN 99 is reached only from the servers (Ian, 2026-12-13), where PROTECT-MGMT guards users; with no users beside it, Apply leaves it open (checker round 1) */
 if(f==='junos')return [`set interfaces ${n} vlan-tagging`,`set interfaces ${n} unit ${v} vlan-id ${v} family inet address ${ip}/24`];
 if(f==='iosxr')return [`interface ${n}`,' no shutdown','exit',`interface ${n}.${v}`,` encapsulation dot1q ${v}`,` ipv4 address ${ip} 255.255.255.0`,'exit'];
 if(f==='sonic')return [`sudo config vlan add ${v}`,`sudo config vlan member add ${v} ${n}`,`sudo config interface ip add Vlan${v} ${ip}/24`];
 if(f==='ciena')return [];
 if(f==='gui')return [`Web UI › Network › LAN › Add VLAN ${v} ${ip}/24`];
 return [`interface ${n}`,' no shutdown','exit',`interface ${n}.${v}`,` encapsulation dot1Q ${v}`,` ip address ${ip} 255.255.255.0`,...(acl?.in?[` ip access-group ${acl.in} in`]:[]),...(acl?.out?[` ip access-group ${acl.out} out`]:[]),'exit'];}
type OspfIfs={ports:string[];subs:{port:string;v:number}[];svis:number[];hostPorts:string[]};
function ospfCli(d:Device,rid:string,passive:string[],orig:boolean,oi:OspfIfs={ports:[],subs:[],svis:[],hostPorts:[]}):string[]{const N=(p:string)=>ifName(d,p);switch(fl(d)){
 case 'junos':return [`set routing-options router-id ${rid}`,'set protocols ospf area 0.0.0.0 interface lo0.0',...oi.ports.map(p=>`set protocols ospf area 0.0.0.0 interface ${N(p)}.0`),...oi.hostPorts.map(p=>`set protocols ospf area 0.0.0.0 interface ${N(p)}.0 passive`),...oi.svis.map(v=>`set protocols ospf area 0.0.0.0 interface irb.${v} passive`),...oi.subs.map(x=>`set protocols ospf area 0.0.0.0 interface ${N(x.port)}.${x.v} passive`),
  ...(orig?['set policy-options policy-statement DEFAULT term 1 from route-filter 0.0.0.0/0 exact','set policy-options policy-statement DEFAULT term 1 then accept','set protocols ospf export DEFAULT']:[])];
 case 'fortios':return ['config router ospf',`  set router-id ${rid}`,...(orig?['  set default-information-originate enable']:[]),'  config area','   edit 0.0.0.0','   next','  end','  config network','   edit 1','    set prefix 10.0.0.0 255.0.0.0','    set area 0.0.0.0','   next','  end','end'];
 case 'panos':return [`set network virtual-router default protocol ospf router-id ${rid}`,'set network virtual-router default protocol ospf enable yes','set network virtual-router default protocol ospf area 0.0.0.0 interface loopback.0 enable yes',...oi.ports.map(p=>`set network virtual-router default protocol ospf area 0.0.0.0 interface ${N(p)} enable yes`),...oi.subs.map(x=>`set network virtual-router default protocol ospf area 0.0.0.0 interface ${N(x.port)}.${x.v} passive yes`),...(orig?['set network virtual-router default protocol ospf allow-redist-default-route yes']:[])];
 case 'nxos':return ['feature ospf','router ospf 1',` router-id ${rid}`,...(orig?[' default-information originate']:[]),'exit','interface loopback0',' ip router ospf 1 area 0.0.0.0','exit',...oi.ports.flatMap(p=>[`interface ${N(p)}`,' ip router ospf 1 area 0.0.0.0','exit']),...oi.svis.flatMap(v=>[`interface Vlan${v}`,' ip router ospf 1 area 0.0.0.0','exit'])];
 case 'aruba':return ['router ospf 1',` router-id ${rid}`,' area 0.0.0.0','exit','interface loopback 0',' ip ospf 1 area 0.0.0.0','exit',...oi.ports.flatMap(p=>[`interface ${N(p)}`,' ip ospf 1 area 0.0.0.0','exit']),...oi.svis.flatMap(v=>[`interface vlan ${v}`,' ip ospf 1 area 0.0.0.0','exit'])];
 case 'iosxr':return ['router ospf 1',` router-id ${rid}`,' area 0','  interface Loopback0','  exit',...oi.ports.flatMap(p=>[`  interface ${N(p)}`,'  exit']),...oi.hostPorts.flatMap(p=>[`  interface ${N(p)}`,'   passive enable','  exit']),' exit','exit'];
 case 'sonic':{const cmds=['configure terminal','router ospf',`ospf router-id ${rid}`,'network 10.0.0.0/8 area 0',...passive.map(p=>`passive-interface ${p}`)];return [`vtysh ${cmds.map(c=>`-c "${c}"`).join(' ')}`,'sudo config save -y'];}
 case 'ciena':return [];
 default:return ['router ospf 1',` router-id ${rid}`,' network 10.0.0.0 0.255.255.255 area 0',...passive.map(p=>` passive-interface ${p}`),...(orig?[' default-information originate']:[]),'exit'];}}
/** IOS-XE: `license boot level` is read at boot — save, reload (confirm), then back to privileged config mode. */
function licenceReload(d:Device):string[]{const n=(d.net??{}) as {enableSecret?:string;enablePassword?:string};const sec=n.enableSecret??n.enablePassword;return ['license boot level network-advantage','end','write memory','reload','','enable',...(sec?[sec]:[]),'configure terminal'];}
function bgpCli(d:Device,as:number,rid:string,nbrs:{ip:string;as:number}[],nets:{prefix:string;mask:string}[]):string[]{switch(fl(d)){
 case 'junos':return [`set routing-options autonomous-system ${as}`,`set routing-options router-id ${rid}`,...nets.map((n,i)=>`set policy-options policy-statement FABRIC-OUT term t${i+1} from route-filter ${n.prefix}/${len(n.mask)} exact`),...nets.map((_,i)=>`set policy-options policy-statement FABRIC-OUT term t${i+1} then accept`),'set protocols bgp group FABRIC type external','set protocols bgp group FABRIC multipath multiple-as','set protocols bgp group FABRIC export FABRIC-OUT',...nbrs.map(n=>`set protocols bgp group FABRIC neighbor ${n.ip} peer-as ${n.as}`)];
 case 'aruba':return [`router bgp ${as}`,` bgp router-id ${rid}`,...nbrs.map(n=>` neighbor ${n.ip} remote-as ${n.as}`),' address-family ipv4 unicast',...nbrs.map(n=>`  neighbor ${n.ip} activate`),'  maximum-paths 8',...nets.map(n=>`  network ${n.prefix}/${len(n.mask)}`),' exit-address-family','exit'];
 case 'panos':{const B='set network virtual-router default protocol bgp';return ['set network virtual-router default ecmp enable yes',`${B} enable yes`,`${B} router-id ${rid}`,`${B} local-as ${as}`,`${B} install-route yes`,`${B} peer-group FABRIC type ebgp`,
  ...nbrs.flatMap((n,i)=>[`${B} peer-group FABRIC peer P${i+1} peer-address ip ${n.ip}`,`${B} peer-group FABRIC peer P${i+1} peer-as ${n.as}`]),...nets.map(n=>`${B} redist-rules ${n.prefix}/${len(n.mask)} enable yes`)];}
 case 'fortios':return ['config router bgp',`    set as ${as}`,`    set router-id ${rid}`,'    set ebgp-multipath enable','    config neighbor',...nbrs.flatMap(n=>[`        edit "${n.ip}"`,`            set remote-as ${n.as}`,'        next']),'    end','    config network',...nets.flatMap((n,i)=>[`        edit ${i+1}`,`            set prefix ${n.prefix} ${n.mask}`,'        next']),'    end','end'];
 case 'sonic':{const cmds=['configure terminal',`router bgp ${as}`,`bgp router-id ${rid}`,...nbrs.map(n=>`neighbor ${n.ip} remote-as ${n.as}`),'address-family ipv4 unicast','maximum-paths 64',...nets.map(n=>`network ${n.prefix}/${len(n.mask)}`)];return [`vtysh ${cmds.map(c=>`-c "${c}"`).join(' ')}`,'sudo config save -y'];}
 case 'iosxr':return [`router bgp ${as}`,` bgp router-id ${rid}`,' address-family ipv4 unicast',...nets.map(n=>`  network ${n.prefix}/${len(n.mask)}`),' exit',...nbrs.flatMap(n=>[` neighbor ${n.ip}`,`  remote-as ${n.as}`,'  address-family ipv4 unicast','  exit',' exit']),'exit'];
 case 'nxos':return ['feature bgp',`router bgp ${as}`,` router-id ${rid}`,...nbrs.map(n=>` neighbor ${n.ip} remote-as ${n.as}`),' address-family ipv4 unicast','  maximum-paths 64',...nets.map(n=>`  network ${n.prefix}/${len(n.mask)}`),'exit'];
 case 'eos':return [`router bgp ${as}`,` router-id ${rid}`,' maximum-paths 64',...nbrs.map(n=>` neighbor ${n.ip} remote-as ${n.as}`),...nets.map(n=>` network ${n.prefix}/${len(n.mask)}`),'exit'];
 default:return [...(fl(d)==='ios'&&d.kind==='switch'&&!/advantage|premier/.test(String((d.net as {license?:string}|undefined)?.license??''))?licenceReload(d):[]) /* Catalyst BGP needs Network Advantage: set the boot level, save, reload, log back in */,`router bgp ${as}`,` bgp router-id ${rid}`,...nbrs.map(n=>` neighbor ${n.ip} remote-as ${n.as}`),' address-family ipv4 unicast','  maximum-paths 4',...nets.map(n=>`  network ${n.prefix} mask ${n.mask}`),' exit-address-family','exit'];}}
function dhcpCli(d:Device,p:DhcpPool,idx=1,ifn=''):string[]{const ex=(p.excluded??[])[0]?.split('-')??[];switch(fl(d)){
 case 'fortios':return ['config system dhcp server',` edit ${idx}`,`  set interface "${ifn}"`,`  set default-gateway ${p.gateway}`,`  set netmask ${p.mask}`,`  set dns-server1 ${p.dns}`,'  config ip-range','   edit 1',`    set start-ip ${ipAdd(p.network,21)}`,`    set end-ip ${ipAdd(p.network,254)}`,'   next','  end',' next','end'];
 /* the serving interface by name (it was a `<pool-iface>` placeholder the CLI refused) and one option per line (B1, 2026-12-13) */
 case 'panos':{const D=`set network dhcp interface ${ifn} server`;return [`${D} ip-pool ${ipAdd(p.network,21)}-${ipAdd(p.network,254)}`,`${D} option gateway ${p.gateway}`,`${D} option dns primary ${p.dns}`];}
 case 'junos':{const P=`set access address-assignment pool ${p.name} family inet`;return [`${P} network ${p.network}/${len(p.mask)}`,`${P} range R1 low ${ipAdd(p.network,21)}`,`${P} range R1 high ${ipAdd(p.network,254)}`,`${P} dhcp-attributes router ${p.gateway}`,`${P} dhcp-attributes name-server ${p.dns}`,`set system services dhcp-local-server group ${p.name} interface ${ifn||'irb.0'}`];}
 case 'aruba':return ['dhcp-server vrf default',` pool ${p.name}`,`  range ${ipAdd(p.network,21)} ${ipAdd(p.network,254)} prefix-len ${len(p.mask)}`,`  default-router ${p.gateway}`,`  dns-server ${p.dns}`,'  exit',' enable','exit'];
 case 'iosxr':case 'sonic':case 'ciena':return [];
 case 'gui':return [`Web UI › LAN › DHCP server: ${ipAdd(p.network,21)}–${ipAdd(p.network,254)}, gateway ${p.gateway}, DNS ${p.dns}`];
 default:return [...(ex.length===2?[`ip dhcp excluded-address ${ex[0]} ${ex[1]}`]:[]),`ip dhcp pool ${p.name}`,` network ${p.network} ${p.mask}`,` default-router ${p.gateway}`,` dns-server ${p.dns}`,'exit'];}}
/** what each OS's parser stores for aclCli's lines (B1): every entry keeps its sequence number; AOS-CX and Junos keep no protocol for `ip` */
function aclStored(d:Device,a:Acl):Acl{const f=fl(d);return {...a,rules:a.rules.map(r=>{const x={...r};if((f==='aruba'||f==='junos')&&x.proto==='ip')delete x.proto;return x;})};}
function aclCli(d:Device,name:string,a:Acl):string[]{const r=a.rules.map(x=>x as {action:string;proto?:string;dport?:number;src:string;srcWild?:string;dst?:string;dstWild?:string});const P=(x:{proto?:string})=>x.proto&&x.proto!=='ip'?x.proto:undefined;const sp=(ip:string,w?:string)=>ip==='any'||ip.startsWith('host ')?ip:`${ip} ${w}`;
 switch(fl(d)){case 'fortios':return []; // FortiOS denies inter-interface traffic unless a policy allows it: the guest VLAN simply gets no policy toward the LAN
 /* and the servers (the recorder) may open sessions to the cameras, as under Apply, where CAMERAS-IN lets the cameras' replies through (checker round 1) */
 case 'panos':return name==='CAMERAS-IN'?r.filter(x=>x.action==='permit'&&x.dstWild).flatMap((x,i)=>{const c=`${x.src}/${32-len(x.srcWild??'0.0.0.0')}`,s=`${x.dst}/${32-len(x.dstWild??'0.0.0.0')}`;return [`set rulebase security rules cameras-to-servers-${i+1} from cameras to trust source ${c} destination ${s} application any service any action allow`,`set rulebase security rules servers-to-cameras-${i+1} from trust to cameras source ${s} destination ${c} application any service any action allow`];}) /* the cameras zone has no other rule: PAN-OS denies interzone traffic by default */
  :['set rulebase security rules guest-isolation from guest to trust source any destination any action deny'];
 case 'junos':{const px=(ip:string,w?:string)=>ip.startsWith('host ')?`${ip.slice(5)}/32`:`${ip}/${32-len(w??'0.0.0.0')}`;return a.rules.flatMap(x0=>{const x=x0 as {seq:number;action:string;src:string;srcWild?:string;dst?:string;dstWild?:string};const T=`set firewall family inet filter ${name} term t${x.seq}`;const xp=x0 as {proto?:string;dport?:number};return [...(P(xp)?[`${T} from protocol ${xp.proto}`]:[]),...(xp.dport?[`${T} from destination-port ${xp.dport}`]:[]),...(x.src!=='any'?[`${T} from source-address ${px(x.src,x.srcWild)}`]:[]),...(x.dst&&x.dst!=='any'?[`${T} from destination-address ${px(x.dst,x.dstWild)}`]:[]),`${T} then ${x.action==='permit'?'accept':'discard'}`];});}
 case 'gui':return ['Web UI › Wireless › Guest network › Isolate from LAN: on'];
 /* NX-OS / EOS: `ip access-list NAME` (no `extended` keyword) with prefixes; each entry keeps its sequence number (2026-12-13) */
 case 'nxos':case 'eos':{const pf=(ip:string,w?:string)=>ip==='any'?'any':ip.startsWith('host ')?`${ip.slice(5)}/32`:`${ip}/${32-len(w??'0.0.0.0')}`;const ind=fl(d)==='eos'?'   ':'  ';
  return [`ip access-list ${name}`,...a.rules.map(x0=>{const x=x0 as {seq:number;action:string;proto?:string;dport?:number;src:string;srcWild?:string;dst?:string;dstWild?:string};return `${ind}${x.seq} ${x.action} ${x.proto??'ip'} ${pf(x.src,x.srcWild)} ${pf(x.dst??'any',x.dstWild)}${x.dport?` eq ${x.dport===67?'bootps':x.dport}`:''}`;}),'exit'];}
 case 'aruba':{const ar=(ip:string,w?:string)=>ip==='any'?'any':ip.startsWith('host ')?ip.slice(5):`${ip}/${32-len(w??'0.0.0.0')}`;return [`access-list ip ${name}`,...a.rules.map((x0,i)=>{const x=r[i];return ` ${x0.seq} ${x.action} ${P(x)??'any'} ${ar(x.src,x.srcWild)} ${ar(x.dst??'any',x.dstWild)}${x.dport?` eq ${x.dport}`:''}`;}),'exit'];}
 case 'iosxr':case 'sonic':case 'ciena':return [];
 default:return [`ip access-list extended ${name}`,...a.rules.map((x0,i)=>{const x=r[i];return ` ${x0.seq} ${x.action} ${P(x)??'ip'} ${sp(x.src,x.srcWild)} ${sp(x.dst??'any',x.dstWild)}${x.dport?` eq ${x.dport===67?'bootps':x.dport}`:''}`;}),'exit'];}} /* numbered, so a host admitted later can go above a deny */
/* Junos source NAT: SRX firewalls use `security nat source` (verify: `show security nat source summary`); an MX router has no
   `security nat` hierarchy, and port translation there is a `services nat` service set on a services card (MS-MPC / MX-SPC3).
   The fixed 1U MX204 takes no card: its inline NAT (Trio) is one-to-one only, so it cannot PAT at all, and the step says that
   rather than "not modelled" (B5). The lab's Junos CLI models no NAT, so the step teaches no lines it would refuse. */
const junosNatWhy=(d:Device)=>d.modelKey==='mx204'
 ?' An MX204 cannot do this PAT itself: its inline NAT translates one address to one address only (static source or destination NAT), and port translation needs a services card (`services nat` on an MS-MPC or MX-SPC3) that the fixed MX204 has no slot for. A real design does the PAT on an SRX (`security nat source`) or on the firewall; an MX has no `security nat`. Apply stands in for it here so the build can go on.'
 :' On Junos, PAT is `security nat source` on an SRX firewall; an MX router has no `security nat`, and port translation there needs a services card (`services nat` on an MS-MPC or MX-SPC3). This lab does not model Junos NAT: press Apply, or do the PAT on the firewall.';
/** an edge's NAT and policies; with `up` (a firewall that is not the edge) the same policies toward its routed uplinks, without NAT. PROTECT-MGMT (VLAN 99
    reached only from the servers) applies where users sit beside it, as the gateway step's list does (`users`) */
function natCli(d:Device,wan:string,inside:{port:string;sub?:string}[],srvNets:string[]=[],up?:string[]):string[]{const w=wan?ifName(d,wan):'',users=inside.some(i=>i.sub===String(VL.data)||i.sub===String(VL.voice));switch(fl(d)){
 case 'fortios':{const nm=(i:{port:string;sub?:string})=>i.sub?`vlan${i.sub}`:ifName(d,i.port);const cam=inside.find(i=>i.sub===String(VL.cameras)),srv=inside.find(i=>i.sub===String(VL.servers)),mg=inside.find(i=>i.sub===String(VL.mgmt));
  /* cameras get no internet and no inter-VLAN policy, only cameras → servers (the recorder), as CAMERAS-IN elsewhere */
  const ups=up?up.map(p=>ifName(d,p)):[w],all=[...inside.filter(i=>i!==cam).map(nm),...(up?ups:[])],lan=[...inside.filter(i=>i.sub!==String(VL.guest)&&i.sub!=='30'&&i!==cam&&(i!==mg||!users)).map(nm),...(up?ups:[])]; /* VLAN 99 is reached only from the servers (PROTECT-MGMT elsewhere; Ian, 2026-12-13) */
  return ['config firewall policy',' edit 1',`  set name "${up?'inside-to-uplinks':'inside-to-internet'}"`,`  set srcintf ${all.map(x=>`"${x}"`).join(' ')}`,`  set dstintf ${ups.map(x=>`"${x}"`).join(' ')}`,'  set srcaddr "all"','  set dstaddr "all"','  set action accept','  set schedule "always"','  set service "ALL"',...(up?[]:['  set nat enable']),' next',
   ...(lan.length>1?[' edit 2','  set name "inter-vlan"',`  set srcintf ${lan.map(x=>`"${x}"`).join(' ')}`,`  set dstintf ${lan.map(x=>`"${x}"`).join(' ')}`,'  set srcaddr "all"','  set dstaddr "all"','  set action accept','  set schedule "always"','  set service "ALL"',' next']:[]),...(cam&&srv?[' edit 3','  set name "cameras-to-servers"',`  set srcintf "${nm(cam)}"`,`  set dstintf "${nm(srv)}"`,'  set srcaddr "all"','  set dstaddr "all"','  set action accept','  set schedule "always"','  set service "ALL"',' next',
    ' edit 6','  set name "servers-to-cameras"',`  set srcintf "${nm(srv)}"`,`  set dstintf "${nm(cam)}"`,'  set srcaddr "all"','  set dstaddr "all"','  set action accept','  set schedule "always"','  set service "ALL"',' next']:[]), /* the recorder opens sessions to the cameras, as under Apply (checker round 1) */
   ...(mg&&srv?[' edit 4','  set name "servers-to-mgmt"',`  set srcintf "${nm(srv)}"`,`  set dstintf "${nm(mg)}"`,'  set srcaddr "all"','  set dstaddr "all"','  set action accept','  set schedule "always"','  set service "ALL"',' next',
    ' edit 5','  set name "mgmt-to-servers"',`  set srcintf "${nm(mg)}"`,`  set dstintf "${nm(srv)}"`,'  set srcaddr "all"','  set dstaddr "all"','  set action accept','  set schedule "always"','  set service "ALL"',' next']:[]),'end'];}
 /* PAN-OS: a firewall that is not the edge zones its routed uplinks `trust` (cliIfIp), so only the VLAN 99 rules apply there */
 case 'panos':return [...(users&&inside.some(i=>i.sub===String(VL.mgmt))?srvNets.flatMap((x,i)=>[`set rulebase security rules servers-to-mgmt-${i+1} from trust to mgmt source ${x}/24 destination any application any service any action allow`,`set rulebase security rules mgmt-to-servers-${i+1} from mgmt to trust source any destination ${x}/24 application any service any action allow`]):[]),...(()=>{if(up)return [];const z=['trust',...[[VL.guest,'guest'],...(users?[[VL.mgmt,'mgmt']]:[])].filter(([v])=>inside.some(i=>i.sub===String(v))).map(([,n])=>n)],out=z.length>1?`[ ${z.join(' ')} ]`:z[0]; /* every zone but the cameras reaches the internet, as Apply and the FortiOS policy do: guests browse (GUEST-IN closes only the LAN) and the APs on VLAN 99 reach their cloud (B1) */
  return [`set rulebase nat rules PAT from ${out} to untrust source any destination any service any`,`set rulebase nat rules PAT source-translation dynamic-ip-and-port interface-address interface ${w}`,`set rulebase security rules inside-out from ${out} to untrust source any destination any application any service application-default action allow`];})()];
 case 'junos':if(d.kind==='firewall'){const ins=inside.filter(i=>i.sub!==String(VL.cameras));return [...ins.map(i=>`set security zones security-zone trust interfaces ${ifName(d,i.port)}.${i.sub??0} host-inbound-traffic system-services all`),...(w?[`set security zones security-zone untrust interfaces ${w}.0`]:[]),'set security policies from-zone trust to-zone untrust policy inside-out match source-address any','set security policies from-zone trust to-zone untrust policy inside-out match destination-address any','set security policies from-zone trust to-zone untrust policy inside-out match application any','set security policies from-zone trust to-zone untrust policy inside-out then permit',...(up?[]:['set security nat source rule-set PAT from zone trust','set security nat source rule-set PAT to zone untrust','set security nat source rule-set PAT rule r1 match source-address 0.0.0.0/0','set security nat source rule-set PAT rule r1 then source-nat interface'])];}
  return []; /* on MX routers, `security nat source` is SRX-only syntax; the step explains it and Apply does it (junosNatWhy) */
 case 'iosxr':case 'sonic':case 'ciena':return [];
 case 'gui':return ['Web UI › Advanced › NAT: enabled (default on consumer routers)'];
 default:return ['ip access-list standard NAT',' permit 10.0.0.0 0.255.255.255',' permit 172.16.0.0 0.15.255.255',' permit 192.168.0.0 0.0.255.255','exit',
  ...inside.flatMap(i=>[`interface ${ifName(d,i.port)}${i.sub?'.'+i.sub:''}`,' ip nat inside','exit']),`interface ${w}`,' ip nat outside','exit',`ip nat inside source list NAT interface ${w} overload`];}}
/** Hostname for a device: its own name unless that is a factory default (Switch/Router/FortiGate…), else its planner id (core-1 → CORE-1), else role + index. */
const FACTORY=/^(switch|router|fortigate|firewall|pa-vm|localhost|juniper|cx|leaf|spine)$/i;
export function hostnameFor(b:Board,d:Device):string{const clean=(x:string)=>x.replace(/[^A-Za-z0-9._-]+/g,'-').replace(/^-+|-+$/g,'').slice(0,40);
 if(d.name&&!FACTORY.test(d.name.trim()))return clean(d.name);
 if(/^[a-z][a-z0-9-]{1,30}$/i.test(d.id)&&!/^[0-9a-f]{8}-/.test(d.id))return clean(d.id.toUpperCase());
 const pre=d.kind==='firewall'?'FW':d.kind==='router'?'RTR':'SW',same=b.devices.filter(x=>x.kind===d.kind);return `${pre}-${same.indexOf(d)+1}`;}
function mgmtCli(d:Device,hn:string,nets?:string[]):string[]{const R=nets?restrictLines(fl(d),nets):[];switch(fl(d)){
 case 'junos':return ['set system root-authentication plain-text-password-value Ch@ngeMe-Lab1','set system login user admin class super-user authentication plain-text-password-value Ch@ngeMe-Lab1','set system services ssh',...R];
 case 'fortios':return ['config system admin',' edit "admin"','  set password Ch@ngeMe-Lab1','  set accprofile "super_admin"',...R,' next','end'];
 case 'panos':return ['set mgt-config users admin password Ch@ngeMe-Lab1','set mgt-config users admin permissions role-based superuser yes','set deviceconfig system service disable-telnet yes','set deviceconfig system service disable-http yes',...R];
 case 'nxos':return [`hostname ${hn}`,'username admin password Ch@ngeMe-Lab1 role network-admin','feature ssh','ssh key rsa 2048',...R];
 case 'eos':return [`hostname ${hn}`,'username admin privilege 15 secret Ch@ngeMe-Lab1','enable secret Ch@ngeMe-Lab1',...(R.length?R:['management ssh','exit'])];
 case 'aruba':return ['user admin group administrators password plaintext Ch@ngeMe-Lab1','ssh server vrf default',...R];
 default:return [`hostname ${hn}`,'enable secret Ch@ngeMe-Lab1','username admin privilege 15 secret Ch@ngeMe-Lab1','ip domain-name lab.local','crypto key generate rsa modulus 2048','ip ssh version 2',...R,'line vty 0 4',' transport input ssh',' login local',...(nets?[' access-class MGMT-SSH in']:[]),'exit'];}}
const hostDhcpCli=(b:Board,h:Device)=>h.kind==='phone'||h.kind==='ap'?'ip address dhcp':/windows/i.test(hostOs(h))?'netsh interface ip set address "Ethernet" dhcp':`dhclient ${hostNicName(b,h)}`;
/** Border routing for an already-built site whose edge router has an ISP uplink but no routed path into the site
    (e.g. a data centre the world connected to the ISP POP): cable it in, address /31s, join the site's routing
    protocol (OSPF with default-information originate, or eBGP originating 0.0.0.0/0) and add PAT. */
export function borderSteps(full:Board):BuildStep[]{const c=buildCtx(full),nb=neighbours(c),out:BuildStep[]=[];
 const prov=new Set(full.devices.filter(d=>isProvider(c,d)).map(d=>d.id));
 const step=(s:Omit<BuildStep,'done'>)=>{const after=s.apply(full);const done=after.devices.every((d,i)=>d===full.devices[i]||JSON.stringify(d)===JSON.stringify(full.devices[i]))&&after.cables.length===full.cables.length;out.push({...s,done});};
 const used=new Set<string>();for(const d of full.devices){for(const i of Object.values(d.net?.ifaces??{}))if(i.ip)used.add(i.ip);}
 let t=0;const nextP2p=()=>{for(;;t++){const a=ipAdd('10.201.0.0',2*t),z=ipAdd('10.201.0.0',2*t+1);if(!used.has(a)&&!used.has(z)){t++;used.add(a);used.add(z);return [a,z];}}};
 for(const e of full.devices){if((e.kind!=='router'&&e.kind!=='firewall')||prov.has(e.id))continue;const N=nb.get(e.id)??[];const wan=N.find(x=>prov.has(x.peer.id));if(!wan||!e.site)continue;
  const site=full.devices.filter(d=>d.site===e.site&&d.id!==e.id),fabric=site.filter(d=>d.kind==='switch'&&(d.net?.ipRouting||d.net?.ospf||d.net?.bgp));if(!fabric.length)continue;
  const routed=N.some(x=>x.peer.site===e.site&&!prov.has(x.peer.id)&&(e.net?.ifaces?.[x.port]?.ip)); // already routed inside
  const inside=N.filter(x=>fabric.includes(x.peer));
  if(routed){if(e.net?.nat?.overload)continue;const ins=inside.map(x=>({port:x.port}));natStep(ins);continue;}
  if(!inside.length){const spines=fabric.filter(f=>!(nb.get(f.id)??[]).some(x=>isHostDev(x.peer)));const tgt=(spines.length?spines:fabric).slice(0,2);const links:NonNullable<ReturnType<typeof findUplink>>[]=[];{let y=full;for(const sp of tgt){const l=findUplink(y,e,sp);if(!l)continue;links.push(l);const r=plugCable(y,l.a,l.b,l.type);if(r.board)y=r.board;}}if(!links.length)continue;
   step({id:`border:cable:${e.id}`,phase:'cable',priority:93,device:e.id,port:links[0].a.port,title:`Cable ${e.name} into ${links.map(l=>full.devices.find(d=>d.id===l.b.device)!.name).join(' and ')}`,
    why:`${e.name} reaches the ISP but nothing inside the site is connected to it, so servers have no way out. Two routed uplinks to different ${spines.length?'spines':'switches'} avoid a single point of failure.`,cli:[],verify:{device:e.id,command:VERIFY.ip[fl(e)]??'show ip interface brief'},
    apply:(x:Board)=>{let y=x;for(const l of links){const r=plugCable(y,l.a,l.b,l.type);if(r.board)y=r.board;}return y;}});continue;}
  const pairs=inside.map(x=>({x,ip:nextP2p()}));const f0=inside[0].peer,ospf=!!f0.net?.ospf,bgp=f0.net?.bgp;const myAs=65500;
  const lines:string[]=[...pairs.flatMap(p=>cliIfIp(e,p.x.port,p.ip[0],M31,{desc:`to ${p.x.peer.name}`})),...(ospf?ospfCli(e,e.net?.loopbacks?.['0']?.ip??pairs[0].ip[0],[],true):bgp?bgpCli(e,myAs,e.net?.loopbacks?.['0']?.ip??pairs[0].ip[0],pairs.map(p=>({ip:p.ip[1],as:p.x.peer.net!.bgp!.asn})),[{prefix:'0.0.0.0',mask:'0.0.0.0'}]):[])];
  step({id:`border:route:${e.id}`,phase:'routing',priority:92,device:e.id,title:`Route ${e.name} into the site: ${pairs.length} × /31, ${ospf?'OSPF + default-information originate':bgp?`eBGP AS ${myAs} originating 0.0.0.0/0`:'static routes'}`,
   why:`The site's switches need a route to the internet and ${e.name} needs routes back to the site prefixes; ${ospf?'joining the site OSPF and originating the default does both':bgp?'peering eBGP with the fabric and originating the default does both':'static routes do both'}.`,
   cli:[{device:e.id,lines:cfgWrap(e,lines)},...pairs.map(p=>({device:p.x.peer.id,lines:cfgWrap(p.x.peer,[...cliIfIp(p.x.peer,p.x.peerPort,p.ip[1],M31,{routed:true,desc:`to ${e.name}`}),...(bgp?bgpCli(p.x.peer,p.x.peer.net!.bgp!.asn,p.x.peer.net!.bgp!.routerId??p.ip[1],[{ip:p.ip[0],as:myAs}],[]):[])])}))],verify:{device:f0.id,command:VERIFY.route[fl(f0)]??'show ip route'},
   apply:edit([e.id,...pairs.map(p=>p.x.peer.id)],g=>{const x=g(e.id),n=net(x);for(const p of pairs){const i=ifc(x,p.x.port);i.ip=p.ip[0];i.mask=M31;const y=g(p.x.peer.id),j=ifc(y,p.x.peerPort);j.routed=true;j.ip=p.ip[1];j.mask=M31;
     if(bgp){const yb=net(y).bgp!;if(!yb.neighbors.some(q=>q.ip===p.ip[0]))yb.neighbors.push({ip:p.ip[0],remoteAs:myAs});}}
    if(ospf)n.ospf={pid:1,routerId:n.loopbacks?.['0']?.ip??pairs[0].ip[0],networks:[{net:'10.0.0.0',wildcard:'0.255.255.255',area:0}],defaultOriginate:true};
    else if(bgp)n.bgp={asn:myAs,routerId:n.loopbacks?.['0']?.ip??pairs[0].ip[0],neighbors:pairs.map(p=>({ip:p.ip[1],remoteAs:p.x.peer.net!.bgp!.asn})),networks:[{prefix:'0.0.0.0',mask:'0.0.0.0'}]};
    else{n.routes??=[];}})});
  natStep(pairs.map(p=>({port:p.x.port})));
  function natStep(ins:{port:string}[]){step({id:`border:nat:${e.id}`,phase:'nat',priority:84,device:e.id,title:e.modelKey==='mx204'?`Internet NAT for ${e.name} (on a real network: an SRX or the firewall)`:`NAT overload (PAT) on ${e.name} toward the ISP`,why:'Site addresses are private (10/8); PAT rewrites them to the WAN address so the servers can reach the internet and replies come back.'+(fl(e)==='junos'?junosNatWhy(e):''), /* a Junos edge gets no lines here either (natCli), so it says why */
   cli:[{device:e.id,lines:cfgWrap(e,natCli(e,wan!.port,ins))}],verify:{device:e.id,command:VERIFY.nat[fl(e)]??'show ip nat translations'},
   apply:edit([e.id],g=>{const x=g(e.id),n=net(x);ifc(x,wan!.port).nat='outside';for(const i of ins)ifc(x,i.port).nat='inside';n.acls??={};n.acls['NAT']={type:'standard',rules:[{seq:10,action:'permit',src:'10.0.0.0',srcWild:'0.255.255.255'},{seq:20,action:'permit',src:'172.16.0.0',srcWild:'0.15.255.255'},{seq:30,action:'permit',src:'192.168.0.0',srcWild:'0.0.255.255'}]} as Acl;n.nat={...(n.nat??{}),overload:{acl:'NAT',iface:wan!.port}};})});}}
 return out;}
export const _test={subnetOf,gwIp,ports};
