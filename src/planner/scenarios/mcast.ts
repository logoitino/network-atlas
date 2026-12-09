/* Scenario: live multicast video (v45).

   SRC-1 streams to 239.1.1.1. PIM sparse mode with a static rendezvous point (RP-1) builds the distribution tree;
   the last-hop routers query their LANs with IGMP, and the access switches snoop those reports so the stream reaches
   only the ports that asked for it. RX-1 and RX-2 join; PC-NOJOIN sits on RX-1's switch, in the same VLAN, and receives
   nothing.

     SRC-1 ── R1 ──┬── RP-1 (10.255.0.2)
                   ├── R2 ── SW-2 ─┬─ RX-1      (joined)
                   │               └─ PC-NOJOIN (not joined)
                   └── R3 ── SW-3 ─── RX-2      (joined)

   Routers and switches are typed as IOS-XE through the lab's CLI. Stable names: SRC-1, R1, RP-1, R2, R3, SW-2, SW-3,
   RX-1, RX-2, PC-NOJOIN. */
import type {PlanRequest} from '../types.ts';
import type {Board} from '../../board.ts';
import type {Check} from '../verify.ts';
import {Kit} from '../kit.ts';
import {draft,mk,typeConfig,ifName,resetP2p,type Draft,type M} from './common.ts';
import {configure,ROUTED_MODEL,type Vendor} from './dialect.ts';
import {createNetRuntime} from '../../net/engine.ts';

const RTR:M={kind:'router',modelKey:'c8300-2n2s-4t2x',label:'Cisco Catalyst C8300-2N2S-4T2X'};
const SW:M={kind:'switch',modelKey:'c9200l-24p-4x',label:'Cisco Catalyst C9200L-24P-4X'};
const SRV:M={kind:'server',modelKey:'r760',label:'Dell PowerEdge R760'};
const PC:M={kind:'workstation',modelKey:'optiplex-7010t',label:'Dell OptiPlex 7010 Tower'};
export const GROUP='239.1.1.1',RP='10.255.0.2';
const M30='255.255.255.252',M24='255.255.255.0';

export function planMulticastVideo(req:PlanRequest):Draft&{extra:(b:Board)=>Check[]}{
 resetP2p();
 const k=new Kit(),dr=draft(k);
 const core=k.rack('Core',{units:42}),acc=k.rack('Access',{units:42});
 // `disabled:['Cu1']` shuts the iDRAC/BMC port: this lab has no management network, and an unplugged BMC should not
 // read as a fault (a real build cables it to the OOB switch — the capstone and the DC labs do)
 const src=k.add('server','SRC-1',200,300,{...mk(SRV),rack:core,disabled:['Cu1'],net:{host:{mode:'static',ip:'10.10.10.10',mask:M24,gateway:'10.10.10.1'}}});
 // the routers follow the vendor (Cisco by default); the access switches stay Catalyst 9200L (IGMP snooping is on by default)
 const V:Vendor=req.vendor==='arista'||req.vendor==='juniper'?req.vendor:'cisco',EM=ROUTED_MODEL[V];
 const rtr=(name:string,x:number,y:number)=>k.add(EM.kind,name,x,y,{modelKey:EM.modelKey,rack:core} as never);
 const r1=rtr('R1',600,300),rp=rtr('RP-1',600,80),r2=rtr('R2',1000,200),r3=rtr('R3',1000,460);
 const sw2=k.add('switch','SW-2',1350,200,{...mk(SW),rack:acc}),sw3=k.add('switch','SW-3',1350,460,{...mk(SW),rack:acc});
 const host=(name:string,ip:string,gw:string,x:number,y:number,join:boolean)=>k.add('workstation',name,x,y,{...mk(PC),net:{host:{mode:'static',ip,mask:M24,gateway:gw,...(join?{igmpJoins:[GROUP]}:{})}} as never});
 const rx1=host('RX-1','10.20.0.10','10.20.0.1',1650,120,true),nj=host('PC-NOJOIN','10.20.0.11','10.20.0.1',1650,280,false),rx2=host('RX-2','10.30.0.10','10.30.0.1',1650,460,true);

 const L=(a:string,z:string)=>k.link(a,z,['cat6-ethernet'],{conA:['RJ45'],conZ:['RJ45']});
 const lS=L(src,r1),lRP=L(r1,rp),l12=L(r1,r2),l13=L(r1,r3),l2s=L(r2,sw2),l3s=L(r3,sw3);
 const lx1=L(rx1,sw2),lnj=L(nj,sw2),lx2=L(rx2,sw3);
 k.run('R1','RP-1 / R2 / R3','cat6-ethernet','A routed core with PIM on every link: the tree follows the unicast routes back to the source (RPF).');
 k.run('SW-2 / SW-3','receivers','cat6-ethernet','IGMP snooping on the access switches keeps the stream off ports whose host never joined.');

 const mc={rp:RP},n=(prefix:string,len:number)=>({prefix,len});
 configure(k,r1,V,{multicast:mc,ifaces:[{port:lS.pz,ip:'10.10.10.1',len:24,desc:'source LAN (SRC-1)',pim:true},{port:lRP.pa,ip:'10.0.1.1',len:30,desc:'to RP-1',pim:true},{port:l12.pa,ip:'10.0.2.1',len:30,desc:'to R2',pim:true},{port:l13.pa,ip:'10.0.3.1',len:30,desc:'to R3',pim:true}],
  ospf:{routerId:'10.0.1.1',networks:[n('10.10.10.0',24),n('10.0.0.0',16)]}});
 configure(k,rp,V,{multicast:mc,loopback:RP,ifaces:[{port:lRP.pz,ip:'10.0.1.2',len:30,desc:'to R1',pim:true}],ospf:{routerId:RP,networks:[n(RP,32),n('10.0.1.0',30)]}});
 for(const [r,l,lan,lanIf,rid,name] of [[r2,l12,'10.20.0',l2s.pa,'10.0.2.2','SW-2'],[r3,l13,'10.30.0',l3s.pa,'10.0.3.2','SW-3']] as const)
  configure(k,r,V,{multicast:mc,ifaces:[{port:l.pz,ip:rid,len:30,desc:'to R1',pim:true},{port:lanIf,ip:`${lan}.1`,len:24,desc:`receiver LAN (${name}), IGMP querier`,pim:true,igmp:true}],
   ospf:{routerId:rid,networks:[n(l===l12?'10.0.2.0':'10.0.3.0',30),n(`${lan}.0`,24)]}});
 for(const [sw,ports] of [[sw2,[l2s.pz,lx1.pz,lnj.pz]],[sw3,[l3s.pz,lx2.pz]]] as const)
  typeConfig(k,sw,['ip igmp snooping','vlan 1','exit',...ports.flatMap(p=>[`interface ${ifName(k,sw,p)}`,'switchport mode access','switchport access vlan 1','no shutdown','exit'])]);

 for(const rk of k.b.racks)k.powerRack(rk.id);
 k.finishPower();k.opticItems();
 k.item('Router',EM.kind,{modelKey:EM.modelKey} as never,4,'R1 (first hop for the source), RP-1 (rendezvous point), R2 and R3 (last hop, IGMP queriers).');
 k.item('Access switch','switch',mk(SW),2,'IGMP snooping: the stream goes only to ports that reported a join.');
 k.item('Video source','server',mk(SRV),1,'Streams to 239.1.1.1.');
 k.item('Receiver / bystander PC','workstation',mk(PC),3,'RX-1 and RX-2 join the group; PC-NOJOIN does not.');

 dr.title='Live multicast video';
 dr.summary='One source streams to 239.1.1.1. PIM sparse mode with a static rendezvous point builds the tree hop by hop, each last-hop router learns its interested hosts by IGMP, and IGMP snooping on the switches delivers the stream only to ports that joined. RX-1 and RX-2 receive one copy each; PC-NOJOIN, on the same switch and VLAN as RX-1, receives nothing.';
 dr.topology='SRC-1 ⇄ R1 ⇄ RP-1; R1 ⇄ R2 ⇄ SW-2 ⇄ RX-1, PC-NOJOIN; R1 ⇄ R3 ⇄ SW-3 ⇄ RX-2';
 dr.vlans=[];
 dr.rationale.push(
  'Sparse mode sends nothing anywhere until someone asks: a receiver\'s IGMP report makes its router send a PIM join towards the RP, and the stream flows down that branch only.',
  'Every router agrees on one rendezvous point (10.255.0.2). The source\'s first-hop router registers the stream with it, and receivers find the source through it before switching to the shortest path.',
  'Each router accepts multicast only on the interface it would use to reach the source (the RPF check): unicast routing (OSPF here) is what keeps the tree loop-free.',
  'IGMP snooping is the switch reading those reports: without it a switch floods multicast to every port in the VLAN, which is exactly what PC-NOJOIN would then see.');
 dr.config.push(
  'Every router: `ip multicast-routing` (Cisco documents the step as `ip multicast-routing [distributed]` on both the Catalyst 9300 and IOS-XE routers — the optional `distributed` keyword turns on Multicast Distributed Switching, which this lab does not need), `ip pim rp-address 10.255.0.2`, `ip pim sparse-mode` on every routed interface (RP-1 also on its loopback), OSPF area 0 for the unicast routes PIM follows.',
  'R2 / R3: `ip igmp version 2` on the receiver LAN (they are the IGMP queriers).',
  'SW-2 / SW-3: `ip igmp snooping` (the default), all ports in VLAN 1.',
  'Receivers: join 239.1.1.1 (`iperf -s -u -B 239.1.1.1` starts a listener and sends the IGMP report). The source sends with `iperf -c 239.1.1.1 -u -T 32`: the default multicast TTL of 1 would never leave the first router.');
 dr.warnings.push('The RP is static; Auto-RP, BSR, Anycast RP and source-specific multicast are not simulated.');
 dr.scale={maxUsers:0,uplinkGbps:1,oversubscription:'1 Gb/s links; one copy of the stream per link'};
 dr.probes.push({label:'RX-1 reaches the video source (the unicast path PIM follows)',from:rx1,to:{dev:src},expect:'reach'},{label:'RX-2 reaches the video source',from:rx2,to:{dev:src},expect:'reach'});
 const byName=(b:Board,n:string)=>b.devices.find(d=>d.name===n)?.id??'';
 const chk=(label:string,ok:boolean,detail:string):Check=>({label:ok?label:`${label} — ${detail}`,ok});
 const extra=(b:Board):Check[]=>{
  const rt=createNetRuntime();const s=rt.mcastSend?.(b,byName(b,'SRC-1'),GROUP,{count:1});
  const got=new Set((s?.receivers??[]).map(r=>typeof r==='string'?r:(r as {device?:string;name?:string}).device??(r as {name?:string}).name??''));
  const has=(n:string)=>got.has(byName(b,n))||got.has(n);
  const snoop=rt.igmpSnoopingGroups?.(b,byName(b,'SW-2'))?.find(g=>g.group===GROUP);
  const mr=(rt as {mroutes?:(b:Board,d:string)=>{source:string;group:string}[]}).mroutes?.(b,byName(b,'R2'))??[];
  return [
   chk('RX-1 receives the stream to 239.1.1.1',has('RX-1'),`receivers: ${[...got].join(', ')||'none'}`),
   chk('RX-2 receives the stream to 239.1.1.1',has('RX-2'),`receivers: ${[...got].join(', ')||'none'}`),
   chk('PC-NOJOIN receives nothing (it never joined)',!has('PC-NOJOIN'),'the stream reached PC-NOJOIN'),
   chk('SW-2 snoops one port for the group (RX-1 only)',Boolean(snoop&&snoop.ports.length===1),snoop?`ports ${snoop.ports.join(', ')}`:'no snooping entry for 239.1.1.1'),
   chk('R2 holds multicast state for 239.1.1.1',mr.some(m=>m.group===GROUP),'no (*,G) or (S,G) on R2')];};
 return Object.assign(dr,{extra});
}
export const MULTICAST_DEVICES=['SRC-1','R1','RP-1','R2','R3','SW-2','SW-3','RX-1','RX-2','PC-NOJOIN'] as const;
