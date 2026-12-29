/* Data-center generator: a two-tier Clos (leaf/RSW + spine/fabric planes). Meta/OCP flavour follows the
   public F16 description (one RSW per Open Rack, one uplink from every RSW to every fabric plane, short
   DACs in-rack, duplex single-mode CWDM4/FR4 to the fabric); the enterprise flavour uses Nexus / QFX /
   CX leaf-spine in 19-inch racks. Routing is OSPF ECMP over /31s so every rack-to-rack flow hashes
   across all planes. */
import type {CableType,Device} from '../board.ts';
import type {ApplianceModel,Reference} from '../references.ts';
import {powerProfile,rackPower} from '../power.ts';
import {routesFor} from '../net/engine.ts';
import {simulateTraffic} from '../net/traffic.ts';
import {fhrpEntry,Kit,subnet} from './kit.ts';
import {modelSpec} from './advisor.ts';
import {isp,wan,aristaKit,cat,stpRoot,rootNote} from './campus.ts';
import {flavorOf} from '../cli/common.ts';
import {portDisplayName} from '../portNames.ts';
import type {NetConfig} from '../net/types.ts';
import {applianceModels} from '../references.ts';
import type {Draft,M} from './campus.ts';
import type {Check} from './verify.ts';
import type {PlanRequest} from './types.ts';

const P2P='255.255.255.254',SPINE_AS=65000,LEAF_AS=65100;
const MGMT=subnet('10.99.0.0',24);
/** Management-plane basics every switch gets: SSH-only access with a local admin, NTP/syslog/SNMP to the NMS. */
function mgmtBase(n:NetConfig,d:Device){
 n.domain='dc.lab';n.users=[{name:'netadmin',privilege:15,secret:'Netadmin-2026!'}];
 n.services={...n.services,ssh:{enabled:true,version:2},ntp:{servers:[MGMT.host(10)]},syslog:{hosts:[MGMT.host(10)]},snmp:{communities:[{name:'dcro',mode:'ro'}],location:'DC-1'}};
 n.vty={transport:['ssh'],login:'local'};
 if(flavorOf(d)==='nxos')n.features=['bgp','interface-vlan','lacp','ssh'].filter(()=>true);
}
const mk=(m:M)=>m.reference?{reference:m.reference}:{modelKey:m.modelKey};
const OSPF_ALL={net:'10.0.0.0',wildcard:'0.255.255.255',area:0};

/** Cable a device's dedicated management port (Mgmt0) to the OOB switch: a real RJ-45 jack when the faceplate has one,
    else an untyped copper cable the engine accepts for Mgmt0. */
function mgmtCable(k:Kit,id:string,sw:string,port:string):boolean{
 try{k.link(id,sw,['cat6-ethernet'],{pa:'Mgmt0',pz:port});return true;}catch{/* faceplate without a modelled Mgmt0 jack */}
 if(k.b.cables.some(c=>(c.a.device===id&&c.a.port==='Mgmt0')||(c.b.device===sw&&c.b.port===port)))return false;
 k.b.cables.push({id:`mgmt-${id}`,a:{device:id,port:'Mgmt0'},b:{device:sw,port},media:'copper'});k.used.add(id+'|Mgmt0');k.used.add(sw+'|'+port);return true;
}
export function planDataCenter(req:PlanRequest):Draft&{extra:(b:import('../board.ts').Board)=>Check[]}{
 const k=new Kit(),meta=(req.vendor??'meta-ocp')==='meta-ocp';
 const racksWanted=Math.max(1,Math.min(40,Math.round(req.racks??4))),spr=Math.max(1,Math.min(40,Math.round(req.serversPerRack??8)));
 const warnings:string[]=[],rationale:string[]=[],config:string[]=[];
 const ewDemand=Math.max(0,req.east_west_gbps??0);
 // ---------------- hardware choice
 let leaf:M,spine:M,server:M,leafPorts:number,spineDown:number,upG:number,srvG:number,rackUnits:number,orv3:boolean,downType:CableType,downConn:string[],upConnLeaf:string[],upConnSpine:string[];
 let planes=req.redundancy==='none'?2:4;
 if(meta){
  const perRackNeed=ewDemand/racksWanted,big=req.budget==='high'||perRackNeed>planes*100;
  leaf=big?{kind:'switch',modelKey:'wedge400',label:'Wedge 400 RSW'}:{kind:'switch',modelKey:'wedge100s-32x',label:'Wedge 100S-32X RSW'};
  spine=big?{kind:'switch',modelKey:'minipack2',label:'Minipack2 FSW'}:{kind:'switch',modelKey:'minipack',label:'Minipack FSW'};
  server=spr>10?{kind:'server',modelKey:'tioga-pass',label:'Tioga Pass 2S compute'}:{kind:'server',modelKey:'yosemite-v3',label:'Yosemite V3 multi-host sled'};
  leafPorts=32;spineDown=128;upG=big?200:100;srvG=100;rackUnits=44;orv3=true;downType='qsfp28-dac';
  downConn=big?['QSFP56']:['QSFP28'];upConnLeaf=big?['QSFP-DD']:['QSFP28'];upConnSpine=big?['QSFP56']:['QSFP28'];
 }else{
  const ref:Reference=req.vendor==='juniper'?'qfx5120-48y':req.vendor==='aruba'?'cx-8325-jl625a':'nexus-93180yc-fx3';
  const name=ref==='qfx5120-48y'?'Juniper QFX5120-48Y':ref==='cx-8325-jl625a'?'HPE Aruba CX 8325':'Cisco Nexus 93180YC-FX3';
  const has=(k:string)=>applianceModels.switch.some(x=>x.key===k);
  // leaf: 48×25G per rack; spine: a dedicated 100G spine when the catalog has one (36×100G Nexus 9336C-FX2, 32×100G Arista 7050CX3)
  if(req.vendor==='arista'){const a=aristaKit(),q=(m:M)=>modelSpec(String(m.reference??m.modelKey),'switch').qsfp>0;
   leaf={...cat('switch','arista-7280sr3-48yc8',{kind:'switch',reference:'nexus-93180yc-fx3',label:'Cisco Nexus 93180YC-FX3'}),label:'Arista 7280SR3-48YC8 leaf'};
   // spine: 7060X6 / 7050DX4 (400G/800G AI-backend class) when modelled with 100G-capable ports, else 7050CX3
   // spine: 100G QSFP28 spine (7050CX3); the 400G/800G 7060X6 / 7050DX4 suit AI back-end fabrics with 400G NICs, not 25G racks
   void q;spine=cat('switch','arista-7050cx3-32s',leaf);void a;}
  else if(req.vendor==='mixed'&&has('arista-7280sr3-48yc8')){leaf={kind:'switch',modelKey:'arista-7280sr3-48yc8',label:'Arista 7280SR3-48YC8 leaf'};spine=has('arista-7050cx3-32s')?{kind:'switch',modelKey:'arista-7050cx3-32s',label:'Arista 7050CX3-32S spine'}:{kind:'switch',modelKey:'arista-7280sr3-48yc8',label:'Arista 7280SR3 spine'};}
  else{leaf={kind:'switch',reference:ref,label:`${name} leaf`};spine=ref==='nexus-93180yc-fx3'&&has('nexus-9336c-fx2')?{kind:'switch',modelKey:'nexus-9336c-fx2',label:'Cisco Nexus 9336C-FX2 spine'}:{kind:'switch',reference:ref,label:`${name} spine`};}
  server=req.vendor==='aruba'?{kind:'server',modelKey:'dl380-g11',label:'HPE ProLiant DL380 Gen11'}:{kind:'server',modelKey:'r760',label:'Dell PowerEdge R760'};
  planes=req.redundancy==='high'?4:2;
  const ls=modelSpec(String(leaf.reference??leaf.modelKey),'switch'),ss=modelSpec(String(spine.reference??spine.modelKey),'switch');
  leafPorts=ls.sfp28||48;spineDown=ss.qsfp||6;upG=100;srvG=25;rackUnits=42;orv3=false;downType='sfp28-dac';
  downConn=['SFP28'];upConnLeaf=['QSFP28'];upConnSpine=['QSFP28'];
  planes=Math.min(planes,ls.qsfp||4);
 }
 // High redundancy in an enterprise fabric: two leaves per rack and every server bonded to both (active-backup),
 // with a shared first-hop gateway on the pair — losing a leaf, a cable or a NIC no longer darkens a rack.
 // (Meta-style pods keep one RSW per rack by design: the rack is the failure domain.)
 const pair=!meta&&req.redundancy==='high';
 const racks=Math.min(racksWanted,pair?Math.floor((spineDown-2)/2):spineDown);
 if(racks<racksWanted)warnings.push(`${leaf.label.replace(/ leaf$/,'')} spines have ${spineDown} 100G ports, so one spine layer serves at most ${spineDown} leaves; ${racks} of ${racksWanted} racks are built. Larger fabrics need a bigger spine or a super-spine tier — not modeled here.`);
 // ---------------- per-rack sizing (physical U, ports, map budget)
 const srvU=server.modelKey==='yosemite-v3'?4:2,leafU=leaf.modelKey==='wedge400'?2:1;
 const fitU=Math.floor((rackUnits-leafU*(pair?2:1)-(orv3?2:0))/srvU),fitPorts=leafPorts-planes-(pair?1:0),fitMap=Math.floor((240-planes)/racks)-(orv3?3:1);
 // power: 19-inch racks must run on one 4.99 kW PDU feed (A/B redundant); ORv3 sleds on the N+1 busbar (15 kW per shelf)
 const pw=(m:M)=>powerProfile({kind:m.kind,...(m.reference?{reference:m.reference}:{modelKey:m.modelKey})} as Device).typicalW;
 const fitPower=orv3?Math.floor(15000/Math.max(1,pw(server))):Math.floor((4500-pw(leaf))/Math.max(1,pw(server)));
 const perRack=Math.max(1,Math.min(spr,fitU,fitPorts,fitMap,fitPower));
 if(spr>fitPower)warnings.push(`Power: ${spr} × ${server.label} per rack would exceed ${orv3?'the N+1 power-shelf capacity (15 kW)':'one 4.99 kW PDU feed, so A/B redundancy would be lost'}; ${fitPower} per rack keep both feeds redundant — plan ${Math.ceil(racksWanted*spr/fitPower)} racks for ${racksWanted*spr} servers.`);
 if(spr>fitU)warnings.push(`${spr} × ${server.label} need ${spr*srvU} U; a ${rackUnits}-U rack holds ${fitU} after the switch${orv3?', power shelf and BBU':''}. Plan more racks or a denser server.`);
 if(spr>fitPorts)warnings.push(`${leaf.label} has ${leafPorts} ports: ${planes} uplinks leave ${fitPorts} server ports per rack.`);
 const drawn=Math.min(perRack,fitMap);
 // ---------------- build
 // spread the fabric over enough 19-inch network racks that one PDU feed (4.99 kW) carries each rack
 const spineW=powerProfile({kind:'switch',...(spine.reference?{reference:spine.reference}:{modelKey:spine.modelKey})} as Device).typicalW,perNet=Math.max(1,Math.floor(4500/Math.max(1,spineW)));
 const netRacks=Array.from({length:Math.ceil(planes/perNet)},(_,i)=>k.rack(`Network rack ${i+1} · ${meta?'fabric':'spines'}`,{units:42,standard:'eia19',row:'A'})),spines:string[]=[];
 const colW=2120/racks;
 for(let p=1;p<=planes;p++){
  const id=k.add('switch',meta?`fsw00${p}.p001.f01`:`spine-${p}`,Math.round(80+(2120/(planes+1))*p),110,{...mk(spine),rack:netRacks[Math.floor((p-1)/perNet)]});spines.push(id);
  const n=k.net(id);n.ipRouting=true;n.loopbacks={'0':{ip:`10.254.0.${p}`,mask:'255.255.255.255'}};n.ifaces={};
  if(meta)n.ospf={pid:1,routerId:`10.254.0.${p}`,networks:[OSPF_ALL]};
  else{n.bgp={asn:SPINE_AS,routerId:`10.254.0.${p}`,neighbors:[],networks:[{prefix:`10.254.0.${p}`,mask:'255.255.255.255'}]};mgmtBase(n,k.d(id));}
 }
 const leaves:string[]=[],servers:string[][]=[],rackIds:string[]=[],probesExtra:Draft['probes']=[];
 for(let r=1;r<=racks;r++){
  const cx=Math.round(80+colW*(r-0.5)),rk=k.rack(meta?`ORv3 rack ${String(r).padStart(3,'0')}`:`Compute rack ${String(r).padStart(2,'0')}`,{units:rackUnits,standard:orv3?'orv3':'eia19',row:r<=Math.ceil(racks/2)?'B':'C'});rackIds.push(rk);
  const sn=subnet(`10.10.${r}.0`,24);
  const leafName=meta?`rsw${String(r).padStart(3,'0')}.p001.f01`:`leaf-${String(r).padStart(2,'0')}`;
  const pairIds:string[]=[];
  for(const side of pair?[0,1]:[0]){
   const lf=k.add('switch',side?`${leafName}b`:leafName,pair?cx+(side?40:-40):cx,340,{...mk(leaf),rack:rk,vlan:10});leaves.push(lf);pairIds.push(lf);
   const n=k.net(lf),lo=`10.254.1.${side?100+r:r}`;n.ipRouting=true;n.vlans={'10':'servers'};n.ifaces={};
   // a pair shares the rack gateway (.1) with that vendor's first-hop redundancy; each leaf keeps its own address
   if(pair){const fe=fhrpEntry(k.d(lf),10,{ip:sn.gw,active:side===0});n.svis={'10':{ip:sn.host(side?3:2),mask:sn.mask,description:'rack server subnet',standby:{[fe.key]:fe.value}}};}
   else n.svis={'10':{ip:sn.gw,mask:sn.mask,description:'rack server subnet'}};
   n.loopbacks={'0':{ip:lo,mask:'255.255.255.255'}};
   if(meta)n.ospf={pid:1,routerId:lo,networks:[OSPF_ALL],passive:['Vlan10']};
   else{n.bgp={asn:LEAF_AS+r+(side?100:0),routerId:lo,neighbors:[],networks:[{prefix:sn.network,mask:sn.mask},{prefix:lo,mask:'255.255.255.255'}]};mgmtBase(n,k.d(lf));}
  }
  /* spanning tree: the rack VLAN spans a pair over its peer link, so the root follows the active gateway (side 0, 24576) with the
     other leaf as backup (28672), as the build plan pins a gateway pair; a lone TOR roots its rack. A server bridge then never
     becomes root (HANDOFF 8b) */
  if(!meta)pairIds.forEach((id,side)=>stpRoot(k,id,side?28672:24576,[10])); /* FBOSS RSWs run no spanning tree */
  const lf=pairIds[0];
  if(pair){// the peer link carries the rack VLAN between the two leaves, so the shared gateway and the servers' active NICs meet whichever leaf they land on
   const pl=k.link(pairIds[0],pairIds[1],[downType],{conA:downConn,conZ:downConn});k.trunk(pairIds[0],pl.pa,[10]);k.trunk(pairIds[1],pl.pz,[10]);
   if(r===1)k.run('Leaf pair','Leaf pair','sfp28-dac','Peer link between the two leaves of a rack: it trunks the server VLAN so the pair acts as one gateway.');}
  if(orv3){k.add('power',`pwr${String(r).padStart(3,'0')} ORv3 shelf`,cx-30,880,{modelKey:'orv3-power-shelf',rack:rk});k.add('power',`bbu${String(r).padStart(3,'0')} BBU shelf`,cx+30,880,{modelKey:'orv3-bbu-shelf',rack:rk});}
  const list:string[]=[];servers.push(list);
  const cols=Math.max(1,Math.ceil(drawn/9)),dx=Math.min(44,(colW-20)/cols);
  for(let s=1;s<=drawn;s++){
   const col=(s-1)%cols,row=Math.floor((s-1)/cols);
   const sv=k.add('server',meta?`node${r}${String(s).padStart(2,'0')}.p001`:`srv-${String(r).padStart(2,'0')}-${String(s).padStart(2,'0')}`,Math.round(cx-(cols-1)*dx/2+col*dx),500+row*Math.min(40,340/Math.ceil(drawn/cols)),{...mk(server),rack:rk,vlan:10,net:{host:{mode:'static',ip:sn.host(10+s),mask:sn.mask,gateway:sn.gw}}});
   const l=k.link(sv,lf,[downType],{conA:meta?['QSFP28']:['SFP28'],conZ:downConn});k.access(lf,l.pz,10);list.push(sv);
   if(pair){const l2=k.link(sv,pairIds[1],[downType],{conA:['SFP28'],conZ:downConn});k.access(pairIds[1],l2.pz,10);
    // active-backup bond across the pair: one NIC forwards, the other takes over when its leaf, cable or NIC fails
    const hx=((k.net(sv) as {hostExtra?:{bond?:unknown}}).hostExtra??={});hx.bond={name:'bond0',mode:'active-backup',members:[l.pa,l2.pa]};}
  }
  pairIds.forEach((lf,side)=>spines.forEach((sp,pi)=>{
   const l=k.link(lf,sp,['os2-lc-lc','mpo12-os2','om4-lc-lc'],{conA:upConnLeaf,conZ:upConnSpine}),b=2*pi,o3=side?100+r:r;
   Object.assign(k.iface(lf,l.pa),{ip:`10.200.${o3}.${b+1}`,mask:P2P,routed:true,description:`to ${k.d(sp).name}`});
   Object.assign(k.iface(sp,l.pz),{ip:`10.200.${o3}.${b}`,mask:P2P,routed:true,description:`to ${k.d(lf).name}`});
   if(!meta){k.net(lf).bgp!.neighbors.push({ip:`10.200.${o3}.${b}`,remoteAs:SPINE_AS});k.net(sp).bgp!.neighbors.push({ip:`10.200.${o3}.${b+1}`,remoteAs:LEAF_AS+r+(side?100:0)});}
   if(r===1&&pi===0)k.run(meta?'RSW uplinks':'Leaf uplinks',meta?'Fabric switches (one per plane)':'Spines',l.type,meta?`Duplex single-mode with ${upG===200?'200G FR4 (QSFP-DD ↔ QSFP56)':'100G CWDM4'} optics: the fabric rack is rows away, beyond DAC/AOC reach.`:'Single-mode LC with 100G CWDM4/LR4 optics between racks.');
  }));
 }
 if(!meta){
  try{
  // Internet edge: a border leaf peers with every spine (eBGP) and originates the default route; an edge router behind
  // it NATs the fabric to the ISP circuit. Servers reach the internet through leaf → spine → border leaf → edge.
  // High redundancy builds the whole edge twice — two border leaves, a firewall HA pair and two edge routers, each on
  // its own ISP circuit — so losing any one box leaves a path out.
  // Arista: 7280CR3A border leaf when modelled with SFP28 + QSFP28 ports; otherwise the leaf model doubles as border leaf
  const bm=(()=>{if(req.vendor!=='arista')return leaf;const b=aristaKit().border,sp=modelSpec(String(b.reference??b.modelKey),'switch');return sp.sfp28>0&&sp.qsfp>0?b:leaf;})();
  const BL_AS=65199,edgeN=req.redundancy==='high'?2:1;
  const fwM:M=req.redundancy==='high'?cat('firewall','pa-3220',cat('firewall','fortigate-100f')):cat('firewall','fortigate-100f');
  const ispId=isp(k,2150+(edgeN>1?60:0));
  const borders:string[]=[],edgeRtrs:string[]=[],fwIds:string[]=[];
  for(let e=0;e<edgeN;e++){
   const yOff=e*150,bl=k.add('switch',`border-leaf-${e+1}`,1850,340+yOff,{...mk(bm),rack:netRacks[0]});borders.push(bl);
   const bn=k.net(bl);bn.ipRouting=true;bn.ifaces={};
   bn.loopbacks={'0':{ip:`10.254.2.${e+1}`,mask:'255.255.255.255'}};
   bn.bgp={asn:BL_AS,routerId:`10.254.2.${e+1}`,neighbors:[],networks:[{prefix:'0.0.0.0',mask:'0.0.0.0'},{prefix:`10.254.2.${e+1}`,mask:'255.255.255.255'}]};mgmtBase(bn,k.d(bl));
   spines.forEach((sp,pi)=>{const l=k.link(bl,sp,['os2-lc-lc','mpo12-os2','om4-lc-lc'],{conA:upConnLeaf,conZ:upConnSpine}),b2=2*pi;
    Object.assign(k.iface(bl,l.pa),{ip:`10.200.${250+e}.${b2+1}`,mask:P2P,routed:true,description:`to ${k.d(sp).name}`});
    Object.assign(k.iface(sp,l.pz),{ip:`10.200.${250+e}.${b2}`,mask:P2P,routed:true,description:`to border-leaf-${e+1}`});
    bn.bgp!.neighbors.push({ip:`10.200.${250+e}.${b2}`,remoteAs:SPINE_AS});k.net(sp).bgp!.neighbors.push({ip:`10.200.${250+e}.${b2+1}`,remoteAs:BL_AS});});
   const er=k.add('router',`EDGE-RTR-${e+1}`,2050,200+yOff,{modelKey:'c8300-2n2s-4t2x',rack:netRacks[0]}),en=k.net(er);edgeRtrs.push(er);
   // high redundancy: an active/standby firewall pair sits between each border leaf and its edge router
   let inside=bl,insideDesc=`border-leaf-${e+1}`;
   if(edgeN>1){
    const fw=k.add(fwM.kind,`FW-${e+1}`,1950,270+yOff,{...mk(fwM),rack:netRacks[0]});fwIds.push(fw);
    const fn=k.net(fw),lf=k.link(bl,fw,['os2-lc-lc','om4-lc-lc'],{conA:['SFP28','SFP+'],conZ:['SFP+','SFP28']});
    Object.assign(k.iface(bl,lf.pa),{ip:`10.201.${e}.0`,mask:P2P,routed:true,description:`to FW-${e+1}`});
    Object.assign(k.iface(fw,lf.pz),{ip:`10.201.${e}.1`,mask:P2P,description:`to border-leaf-${e+1}`});
    // 10/8 is the fabric, behind the border leaf — except the OOB management LAN, which hangs off the edge router
    fn.routes=[{prefix:'10.0.0.0',mask:'255.0.0.0',nextHop:`10.201.${e}.0`},{prefix:MGMT.network,mask:MGMT.mask,nextHop:`10.201.${100+e}.1`}];
    (fn as {ha?:{group:number;priority:number;preempt?:boolean;peer?:string}}).ha={group:1,priority:e===0?150:100,preempt:e===0,peer:`FW-${e===0?2:1}`};
    inside=fw;insideDesc=`FW-${e+1}`;
    if(e===0)k.run('Border leaf',`Firewall pair (${fwM.label})`,lf.type,'Every flow in and out of the fabric crosses the firewall pair; the standby keeps the sessions and takes over if the active fails.');
   }
   const le=k.link(inside,er,['os2-lc-lc','om4-lc-lc'],{conA:['SFP28','SFP+'],conZ:['SFP+']});
   Object.assign(k.iface(inside,le.pa),{ip:`10.201.${100+e}.0`,mask:P2P,...(inside===bl?{routed:true}:{}),description:`to EDGE-RTR-${e+1}`});
   Object.assign(k.iface(er,le.pz),{ip:`10.201.${100+e}.1`,mask:P2P,nat:'inside',description:`to ${insideDesc}`});
   if(inside===bl)bn.routes=[{prefix:'0.0.0.0',mask:'0.0.0.0',nextHop:`10.201.${100+e}.1`}];
   else{bn.routes=[{prefix:'0.0.0.0',mask:'0.0.0.0',nextHop:`10.201.${e}.1`}];
    (k.net(inside).routes??=[]).push({prefix:'0.0.0.0',mask:'0.0.0.0',nextHop:`10.201.${100+e}.1`});}
   en.routes=[{prefix:'10.0.0.0',mask:'255.0.0.0',nextHop:`10.201.${100+e}.0`}];
   const wp=wan(k,ispId,er,e,Math.round((req.internetMbps??10000)/edgeN));
   en.acls={NAT:{type:'standard',rules:[{seq:10,action:'permit',src:'10.0.0.0',srcWild:'0.255.255.255'}]}};en.nat={overload:{acl:'NAT',iface:wp}};
   if(e===0)k.run(`border-leaf-1`,insideDesc==='border-leaf-1'?'EDGE-RTR-1':`FW-1 → EDGE-RTR-1`,le.type,'Routed /31: the border leaf points its default route out of the fabric and advertises 0.0.0.0/0 to every spine with BGP.');
  }
  k.item('Border leaf','switch',mk(bm),edgeN,edgeN>1?'A pair: each peers with every spine and advertises the default route, so the fabric keeps two equal-cost ways out.':'Connects the fabric to the outside world: peers with every spine and originates the default route.');
  if(fwIds.length)k.item('Edge firewall (HA pair)',fwM.kind,mk(fwM),fwIds.length,'Active/standby pair in front of the edge routers: one policy, session pickup on failover.');
  k.item('Edge router','router',{modelKey:'c8300-2n2s-4t2x'},edgeN,edgeN>1?'One per edge: NAT and its own ISP circuit, so a circuit or a router can fail without taking the fabric offline.':'Internet edge: NAT for the fabric and the ISP hand-off (add a firewall pair for production).');
  probesExtra.push({label:'Server reaches the internet through the border leaf and edge router',from:servers[0][0],to:'8.8.8.8',expect:'reach'});
  if(edgeN>1)rationale.push('High redundancy: two border leaves, an active/standby firewall pair and two edge routers on separate ISP circuits. Every rack has a leaf pair and each server bonds one 25G link to each leaf (active-backup), with the rack gateway shared by the pair, so a leaf, a cable or a NIC can fail without the server losing the network.');
  }catch(e){warnings.push(`No internet edge: ${(e as Error).message.replace(/^planner: /,'')} — free a spine port for a border leaf.`);}
  // the OOB gateway is the edge router (10.99.0.1), which also routes the NMS to the fabric loopbacks for in-band checks.
  const er=k.b.devices.find(d=>d.name==='EDGE-RTR-1')?.id;
  const ms=k.add('switch','MGMT-SW-1',2000,110,{modelKey:'c9300-48p',rack:netRacks[0]}),nms=k.add('server','NMS-1',2150,300,{modelKey:'r660',rack:netRacks[0],vlan:999,net:{host:{mode:'static',ip:MGMT.host(10),mask:MGMT.mask,gateway:MGMT.gw}}});
  const mn=k.net(ms);mn.vlans={'999':'OOB-MGMT'};mn.svis={'999':{ip:MGMT.host(2),mask:MGMT.mask,description:'management'}};(mn as {defaultGateway?:string}).defaultGateway=MGMT.gw;mgmtBase(mn,k.d(ms));
  const l0=k.link(nms,ms,['cat6-ethernet'],{conA:['RJ45'],conZ:['RJ45']});k.access(ms,l0.pz,999);
  stpRoot(k,ms,24576,[999]); /* the hub of the out-of-band network roots it, as the build plan pins it */
  const oobNote:string[]=[];
  // every edge router joins the management LAN; with two of them HSRP holds 10.99.0.1, so either can be the OOB
  // gateway and the management network never depends on one box
  const ers=k.b.devices.filter(d=>/^EDGE-RTR-\d+$/.test(d.name)).map(d=>d.id);
  if(er){ers.forEach((rid,i)=>{const g=k.link(rid,ms,['cat6-ethernet'],{conA:['RJ45'],conZ:['RJ45']});k.access(ms,g.pz,999);
    const single=ers.length===1;
    Object.assign(k.iface(rid,g.pa),single?{ip:MGMT.gw,mask:MGMT.mask,description:'OOB management gateway'}
     :{ip:MGMT.host(3+i),mask:MGMT.mask,description:'OOB management LAN',standby:{'99':{ip:MGMT.gw,priority:i===0?110:100,...(i===0?{preempt:true}:{})}}});
    if(i===0)k.run(single?'EDGE-RTR-1':'Edge routers','MGMT-SW-1',g.type,single?'OOB gateway: the management network\'s default gateway (10.99.0.1); keep it behind a firewall / ACL in production.':'OOB gateway pair: HSRP group 99 holds 10.99.0.1, so management stays reachable when either edge router is down.');});
   const fab=[...spines,...leaves,...k.b.devices.filter(d=>/^border-leaf-/.test(d.name)).map(d=>d.id)];
   fab.forEach((id,i)=>{const port=k.freePort(ms,'cat6-ethernet',['RJ45']);if(!port)return;const c=mgmtCable(k,id,ms,port);if(!c)return;k.access(ms,port,999);
    (k.net(id) as {mgmt?:{ip:string;mask:string;gateway:string}}).mgmt={ip:MGMT.host(20+i),mask:MGMT.mask,gateway:MGMT.gw};});
   k.run(`Every fabric switch ${portDisplayName(k.d(fab[0]??spines[0]),'Mgmt0','cli')}`,'MGMT-SW-1','cat6-ethernet','Dedicated out-of-band management port in the management VRF: SSH, SNMP and console servers stay reachable even when the fabric is down.');
   probesExtra.push({label:'NMS reaches leaf-01 mgmt0 (out-of-band)',from:nms,to:MGMT.host(20+spines.length),expect:'reach'},{label:'NMS reaches spine-1 mgmt0 (out-of-band)',from:nms,to:MGMT.host(20),expect:'reach'});}
  else{oobNote.push('No edge router: the management switch hangs off leaf-01 in VLAN 999 (in-band).');
   const up=k.link(ms,leaves[0],['om4-lc-lc','os2-lc-lc'],{conA:['SFP+'],conZ:['SFP28']});k.access(ms,up.pa,999);k.access(leaves[0],up.pz,999);
   const ln=k.net(leaves[0]);ln.vlans={...ln.vlans,'999':'MGMT'};ln.svis={...ln.svis,'999':{ip:MGMT.gw,mask:MGMT.mask,description:'management network'}};ln.bgp!.networks.push({prefix:MGMT.network,mask:MGMT.mask});}
  k.item('Management switch','switch',{modelKey:'c9300-48p'},1,'Out-of-band management network: every switch\'s dedicated management port, the NMS and console/iDRAC access.');
  k.item('NMS / jump host','server',{modelKey:'r660'},1,'NTP, syslog and SNMP collector and the SSH jump host for the fabric.');
  warnings.push(...oobNote);
  probesExtra.push({label:'NMS reaches spine-1 Loopback0 (in-band, via the edge router)',from:nms,to:'10.254.0.1',expect:'reach'},{label:'NMS reaches a server in the last rack',from:nms,to:{dev:servers[racks-1][0]},expect:'reach'});
 }
 k.run(meta?'Server sleds':'Servers',meta?'RSW (same rack)':'Leaf (same rack)',downType,'Passive copper DAC: in-rack runs are under 3 m, so DAC is cheaper, lower-latency and lower-power than optics.');
 // ---------------- rack power: A/B PDUs and a cord to every PSU (ORv3 racks feed from their busbar shelf instead)
 const pduRacks=k.b.racks.filter(rk=>(rk as {standard?:string}).standard!=='orv3');
 let pduN=0;for(const rk of pduRacks)pduN+=k.powerRack(rk.id).length;
 if(pduN)k.item('Rack PDU (A/B feed)','power',{modelKey:'pdu-0u-ap8868'},pduN,'Two per 19-inch rack, one per feed: every dual-PSU device takes a cord from each, so losing a feed loses nothing.');
 /* EOS uses one BGP path unless told otherwise, so an Arista switch with several fabric neighbors needs `maximum-paths` for the equal-cost paths this plan promises */
 for(const d of k.b.devices)if(d.modelKey?.startsWith('arista-')){const bg=d.net?.bgp as {neighbors:unknown[];maxPaths?:number}|undefined;if(bg&&bg.neighbors.length>1)bg.maxPaths=bg.neighbors.length;}
 k.finishPower();

 // ---------------- BOM
 k.item(meta?'Rack switch (RSW / TOR)':'Leaf (TOR)','switch',mk(leaf),racksWanted*(pair?2:1),pair?`Two per rack: ${perRack} server downlinks each (every server bonded to both), ${planes} fabric uplinks each and a peer link.`:`One per rack: ${perRack} server downlinks + ${planes} fabric uplinks.`,meta?(leaf.modelKey==='wedge400'?'32×200G QSFP56 + 16×400G QSFP-DD':'32×100G QSFP28'):'48×25G SFP28 + 100G QSFP28 uplinks');
 k.item(meta?'Fabric switch (FSW), one per plane':'Spine','switch',mk(spine),planes,`${planes} ${meta?'planes':'spines'}: every ${meta?'RSW':'leaf'} uplinks once to each, so losing one costs only 1/${planes} of capacity.`,meta?'128 × QSFP ports':'QSFP28 spine ports');
 k.item('Server','server',mk(server),racksWanted*spr,`${spr} per rack × ${racksWanted} racks.`);
 if(orv3){k.item('ORv3 power shelf','power',{modelKey:'orv3-power-shelf'},racksWanted,'48 V busbar power for the rack (6 × 3 kW rectifiers, 15 kW at N+1).');k.item('ORv3 BBU shelf','power',{modelKey:'orv3-bbu-shelf'},racksWanted,'Battery backup rides through utility blips and generator start.');}
 k.opticItems(); // transceivers and DACs counted from the cabling that was actually built
 // ---------------- sizing narrative
 const down=perRack*srvG,up=planes*upG,ratio=down/up,fabric=racks*up;
 if(ratio>3)warnings.push(`Oversubscribed ${ratio.toFixed(1)}:1 at the ${meta?'RSW':'leaf'} uplink (${perRack}×${srvG}G down : ${planes}×${upG}G up). Add planes/spines or faster uplinks for east-west heavy work.`);
 if(ewDemand>fabric)warnings.push(`East-west demand ${ewDemand} Gb/s exceeds the ${racks}-rack fabric capacity ${fabric} Gb/s (racks × uplinks).`);
 if(req.redundancy==='none')warnings.push(`Only ${planes} ${meta?'planes':'spines'}: losing one halves cross-rack capacity.`);
 warnings.push(meta?'Servers are single-homed to one RSW by design: the rack is the failure domain, and services replicate across racks/fault domains rather than dual-homing.':pair?'Servers bond active-backup across the leaf pair: one link forwards at a time. Active-active (LACP) needs vPC / MC-LAG / EVPN multihoming on the pair, which this lab does not model yet.':'Servers are single-homed here (redundancy below high); production enterprise DCs dual-home with vPC / MC-LAG / EVPN multihoming to a leaf pair.');
 if(drawn<spr)warnings.push(`Map shows ${drawn} of ${spr} servers per rack to stay within ${240} devices; each server icon represents ${(spr/drawn).toFixed(1)} servers.`);
 rationale.push(
  meta?'Two-tier OCP Clos pod: every RSW connects once to every fabric plane, so any rack reaches any other in exactly two switch hops (RSW → FSW → RSW) and adding a plane adds capacity linearly.':'Leaf/spine: every leaf connects to every spine, so any two servers are at most leaf → spine → leaf apart and spines can be added for bandwidth.',
  `Each rack is its own /24 routed at the TOR (SVI 10 as the gateway). No VLAN spans racks, so spanning tree never crosses the fabric${pair?' (it runs only inside a rack, across the leaf pair\'s peer link)':''} and a rack failure stays local.`,
  meta?'Point-to-point /31s on every uplink, OSPF area 0 with loopback router IDs and passive server SVIs. Equal-cost paths through all planes are installed (ECMP), and flows hash across them.':`eBGP underlay: every spine shares AS ${SPINE_AS}, each leaf has its own AS (${LEAF_AS+1}…) and peers with every spine over a /31; leaves advertise their rack subnet and Loopback0. Equal AS-path lengths through every spine are installed as ECMP (maximum-paths), and flows hash across them.`,
  meta?'Hyperscale SONiC fabrics commonly run eBGP (RFC 7938, a private ASN per RSW and per plane); OSPF ECMP is configured here so every plane is visible in one routing table, and FRRouting `vtysh` supports both.':'Management: MGMT-SW-1 carries VLAN 999 with the NMS (NTP, syslog, SNMP, SSH jump host); every switch is SSH-only with a local admin and sends time/logs/SNMP to the NMS. Add EVPN/VXLAN later when VLANs must span racks.',
  `In-rack: ${downType==='qsfp28-dac'?'100G QSFP28':'25G SFP28'} DACs (cheap, short, no optics). Rack-to-fabric: single-mode duplex LC optics, because fabric racks are far away and single-mode is what modern DC plant is built on.`,
  `Oversubscription ${ratio.toFixed(2)}:1 at the ${meta?'RSW':'leaf'} (${perRack} × ${srvG}G server-facing : ${planes} × ${upG}G uplinks). A design target, not a standard: vendor leaf/spine guides aim at 2:1–3:1 for general compute, and 1:1 for storage or AI fabrics where every flow can run at line rate.`,
  orv3?'Open Rack V3: sleds take 48 V from the rear busbar fed by the power shelf; the BBU shelf provides hold-up time. The RSW sits on 19-inch adapter brackets.':'19-inch racks fed by A/B PDUs: keep rack draw under one feed (4.99 kW) so either feed can carry the rack alone.');
 config.push(meta?'RSW (SONiC): sudo config vlan add 10; sudo config interface ip add Vlan10 10.10.<rack>.1/24; sudo config vlan member add -u 10 Ethernet0..':`Leaf: vlan 10, interface Vlan10 10.10.<rack>.1/24, server ports switchport access vlan 10.`,
  meta?'Spanning tree: none. Routed SONiC Clos switches run no spanning tree; each rack VLAN ends at its RSW and every uplink is routed.':`Spanning tree: ${rootNote(k.d(leaves[0]),pair?[24576,28672]:[24576])}${pair?" on the rack's first leaf (the active gateway) / its partner, so the root follows the gateway across the peer link":' on every leaf, so no server bridge can become root'}.`,
  meta?'Uplinks (SONiC): sudo config interface ip add Ethernet<N> 10.200.<rack>.<2·plane+1>/31 (the FSW side holds the even address).':`Uplinks: no switchport; ip address 10.200.<rack>.<2·plane+1>/31 (the spine side is the even address).`,
  meta?'FRRouting (vtysh): router ospf → ospf router-id <Loopback0>, network 10.0.0.0/8 area 0, passive-interface Vlan10; sudo config save -y.':`router bgp ${LEAF_AS}+rack: router-id Loopback0, neighbor <spine /31> remote-as ${SPINE_AS} on every uplink, network 10.10.<rack>.0/24 and the loopback; spines: router bgp ${SPINE_AS} with every leaf as a neighbor.`,
  'Servers: static 10.10.<rack>.11+ /24, gateway .1.','Verify: show ip route 10.10.2.0 on rack 1 shows one next hop per plane; ping server-to-server across racks.');
 const extra=(b:import('../board.ts').Board):Check[]=>{
  const out:Check[]=[];
  if(racks>1){const rt=routesFor(b,leaves[0]).filter(x=>x.prefix==='10.10.2.0');out.push({label:`${k.d(leaves[0]).name} has ${rt.length} equal-cost paths to rack 2 (want ${Math.min(planes,4)})`,ok:rt.length>=Math.min(planes,4)});
   if(racks<=8){const tr=simulateTraffic(b,[{id:'ew',src:servers[0][0],dst:servers[racks-1][0],proto:'tcp',rateMbps:srvG*1000,app:'storage'}]);
   const f=tr.flows[0];out.push({label:`East-west flow rack 1 → rack ${racks} delivers ${Math.round(f?.deliveredMbps??0)} Mb/s through the fabric`,ok:Boolean(f?.ok&&f.deliveredMbps>0)});}}
  for(const rk of rackIds){const p=rackPower(b,rk);if(p.warnings.length)warnings.push(...p.warnings.map(w=>`${b.racks.find(x=>x.id===rk)?.name}: ${w}`));}
  const over=rackIds.filter(rk=>rackPower(b,rk).overloaded);
  out.push({label:over.length?`${over.length} rack(s) exceed their power capacity`:`All ${rackIds.length} racks are within power capacity (${rackPower(b,rackIds[0]).drawW} W in rack 1 of ${rackPower(b,rackIds[0]).capacityW} W)`,ok:over.length===0});
  return out;
 };
 const probes=[...probesExtra] as Draft['probes'];
 probes.push({label:'Server reaches its rack gateway',from:servers[0][0],to:'10.10.1.1',expect:'reach'});
 if(servers[0][1])probes.push({label:'Server → server in the same rack',from:servers[0][0],to:{dev:servers[0][1]},expect:'reach'});
 if(racks>1)probes.push({label:`Rack 1 server → rack ${racks} server across the fabric`,from:servers[0][0],to:{dev:servers[racks-1].at(-1)!},expect:'reach'});
 if(racks>2)probes.push({label:'Rack 2 server → rack 3 server',from:servers[1][0],to:{dev:servers[2][0]},expect:'reach'});
 return {k,title:meta?'Data center pod (OCP Clos)':'Data center leaf/spine',summary:`${racksWanted} racks × ${spr} ${server.label} servers: one ${leaf.label} per rack, ${planes} ${meta?'fabric planes (FSW)':'spines'} (${spine.label}), ${perRack}×${srvG}G down / ${planes}×${upG}G up per rack = ${ratio.toFixed(2)}:1, ${fabric} Gb/s of cross-rack capacity${racks<racksWanted?` (${racks} racks drawn)`:''}.`,
  topology:meta?`Two-tier Clos: ${planes} fabric planes × ${racks} RSWs in Open Rack V3`:`Leaf/spine: ${planes} spines × ${racks} leaves`,rationale,warnings,config,
  vlans:Array.from({length:racks},(_,i)=>({id:10,name:`SERVERS-R${i+1}`,subnet:`10.10.${i+1}.0/24`,gateway:`10.10.${i+1}.1`,purpose:`Rack ${i+1} servers (routed at the ${meta?'RSW':'leaf'}; VLAN 10 is local to the rack).`})),
  scale:{maxUsers:0,uplinkGbps:up,oversubscription:`${ratio.toFixed(2)}:1 at each ${meta?'RSW':'leaf'} (${perRack}×${srvG}G : ${planes}×${upG}G)`},dhcp:[],probes,extra};
}
export type {ApplianceModel};
