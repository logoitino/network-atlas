/* Ready-made labs. `metaPodPreset` is a small slice of a Meta F16-style fabric as described publicly
   (engineering.fb.com "Reinventing our data center network with F16, Minipack"): rack switches (RSW)
   in Open Rack V3 racks with multi-host sleds on short DACs, and one fabric switch (FSW) per plane,
   each RSW uplinking once to every plane. Names follow the public `rswNNN.pNNN.fNN.<site>` pattern;
   addressing is illustrative. */
import {blank,CABLE_TYPES,key,ports,type Board,type Cable,type CableType,type Device,type Rack} from './board.ts';
import {seatCabledOptics} from './opticsSeat.ts';
import {isQsfpOptic,opticForCage} from './optics.ts';
import {cageClass} from './cabling.ts';
import {panelSpec} from './panels.ts';
import {cableLabelFor} from './learn/procedures.ts';
import {ifName} from './net/topology.ts';
import type {ApplianceModel} from './references.ts';
import type {NetConfig} from './net/types.ts';
import type {OpticKind} from './hardware.ts';

const SITE='lab1';
type Opts=Partial<Device>&{modelKey:ApplianceModel};
const dev=(kind:Device['kind'],name:string,x:number,y:number,o:Opts):Device=>({id:key(),kind,name,x,y,power:true,vlan:1,rack:'',unit:1,disabled:[],...o});
const wire=(a:Device,p:string,z:Device,q:string,type:CableType):Cable=>({id:key(),a:{device:a.id,port:p},b:{device:z.id,port:q},media:CABLE_TYPES[type].media,type});
/* a finned OSFP kind seated in a flat-top OSFP-RHS NIC cage (ConnectX-8) becomes its RHS twin */
const seat=(d:Device,port:string,optic:OpticKind)=>{const k=isQsfpOptic(optic)?opticForCage(optic,cageClass(d,port)):optic;d.optics={...d.optics,[port]:k};};
const P2P='255.255.255.254',LAN='255.255.255.0';

/** 2 ORv3 server racks (RSW + 3 Yosemite V3 sleds + power shelf + BBU each) and a 19-inch network rack with 4 Minipack2 FSWs. */
export function metaPodPreset():Board{return tiaLabels(seatCabledOptics(metaPodPresetRaw()));}
function metaPodPresetRaw():Board{
 const b=blank();
 const net:Rack={id:key(),name:'Network rack · FSW planes 1–4',units:42,standard:'eia19'};
 const racks:Rack[]=[1,2].map(n=>({id:key(),name:`ORv3 rack ${String(n).padStart(3,'0')} · p001`,units:44,standard:'orv3'}));
 b.racks=[net,...racks];
 const fsw=[1,2,3,4].map(plane=>{
  const d=dev('switch',`fsw00${plane}.p001.f01.${SITE}`,880,60+(plane-1)*120,{modelKey:'minipack2',rack:net.id,unit:4+(plane-1)*6,
   net:{ipRouting:true,bgp:{asn:65000+plane,routerId:`10.255.0.${plane}`,neighbors:[],networks:[]},ospf:{pid:1,routerId:`10.255.0.${plane}`,networks:[{net:'10.200.0.0',wildcard:'0.0.255.255',area:0}]},ifaces:{}}});
  return d;
 });
 b.devices.push(...fsw);
 racks.forEach((rack,ri)=>{
  const r=ri+1,lan=`10.${r}.1`,model:ApplianceModel=r===1?'wedge400':'wedge100s-32x';
  const rsw=dev('switch',`rsw00${r}.p001.f01.${SITE}`,520,90+ri*260,{modelKey:model,rack:rack.id,unit:model==='wedge400'?41:42,vlan:10,
   portProfiles:{Fo1:{mode:'access',vlan:10},Fo2:{mode:'access',vlan:10},Fo3:{mode:'access',vlan:10}},
   net:{ipRouting:true,vlans:{'10':'servers'},svis:{'10':{ip:`${lan}.1`,mask:LAN,description:'rack server subnet'}},
    bgp:{asn:65100+r,routerId:`10.255.1.${r}`,neighbors:[],networks:[{prefix:`${lan}.0`,mask:LAN}]},
    ospf:{pid:1,routerId:`10.255.1.${r}`,networks:[{net:'10.200.0.0',wildcard:'0.0.255.255',area:0},{net:`${lan}.0`,wildcard:'0.0.0.255',area:0}]},ifaces:{}}});
  b.devices.push(rsw);
  b.devices.push(dev('power',`pwr00${r}.orv3.${SITE}`,140,40+ri*260,{modelKey:'orv3-power-shelf',rack:rack.id,unit:20}));
  b.devices.push(dev('power',`bbu00${r}.orv3.${SITE}`,140,80+ri*260,{modelKey:'orv3-bbu-shelf',rack:rack.id,unit:21}));
  // Server sleds on 100G QSFP28 DACs to the RSW's first downlinks.
  for(let s=1;s<=3;s++){
   const host=dev('server',`twshared${r}${String(s).padStart(2,'0')}.p001.${SITE}`,200+(s-1)*110,140+ri*260,{modelKey:'yosemite-v3',rack:rack.id,unit:2+(s-1)*5,vlan:10,
    net:{host:{mode:'static',ip:`${lan}.${10+s}`,mask:LAN,gateway:`${lan}.1`}}});
   seat(host,'Fo1','DAC100');seat(rsw,`Fo${s}`,'DAC100');
   b.devices.push(host);b.cables.push(wire(host,'Fo1',rsw,`Fo${s}`,'qsfp28-dac'));
  }
  // One uplink per plane: Wedge 400 QSFP-DD ↔ Minipack2 QSFP56 runs 200G-FR4; Wedge 100S QSFP28 runs 100G-CWDM4. Both on duplex LC OS2.
  const optic:OpticKind=model==='wedge400'?'FR4-200':'CWDM4';
  fsw.forEach((f,pi)=>{
   const plane=pi+1,rp=`Fo${4+plane}`,fp=`Fo${r}`,base=(r-1)*8+(plane-1)*2;
   seat(rsw,rp,optic);seat(f,fp,optic);
   (rsw.net as NetConfig).ifaces![rp]={ip:`10.200.0.${base+1}`,mask:P2P,routed:true,description:`to ${f.name}`};
   (f.net as NetConfig).ifaces![fp]={ip:`10.200.0.${base}`,mask:P2P,routed:true,description:`to ${rsw.name}`};
   (rsw.net as NetConfig).bgp!.neighbors.push({ip:`10.200.0.${base}`,remoteAs:65000+plane});
   (f.net as NetConfig).bgp!.neighbors.push({ip:`10.200.0.${base+1}`,remoteAs:65100+r});
   b.cables.push(wire(rsw,rp,f,fp,'os2-lc-lc'));
  });
 });
 return b;
}

/** Collapsed core/distribution campus: Catalyst 9500 core, two Catalyst 9300 access switches, AP, phone and PCs. */
export function campusPreset():Board{return tiaLabels(seatCabledOptics(campusPresetRaw()));}
function campusPresetRaw():Board{
 const b=blank(),mdf:Rack={id:key(),name:'MDF · core',units:24},idf:Rack={id:key(),name:'IDF-1 · access',units:24};
 b.racks=[mdf,idf];
 const core=dev('switch','core-1',520,80,{modelKey:'c9500-48y4c',rack:mdf.id,unit:20,portProfiles:{Fo1:{mode:'trunk',allowed:[10,20,30]},Fo2:{mode:'trunk',allowed:[10,20,30]}},
  /* the gateway is the root (docs/PLAN-stp-priorities.md: 24576), stored as `spanning-tree vlan 1,10,20,30 priority 24576` stores it on IOS
     (B3); before, the root followed random MACs and an access switch won on some loads. One core: no backup root to pin. */
  net:{ipRouting:true,vlans:{'10':'users','20':'voice','30':'wireless'},stpVlan:{'1':24576,'10':24576,'20':24576,'30':24576},svis:{'10':{ip:'10.10.10.1',mask:LAN},'20':{ip:'10.10.20.1',mask:LAN},'30':{ip:'10.10.30.1',mask:LAN}}}});
 const acc=[1,2].map(n=>dev('switch',`access-${n}`,300+(n-1)*440,220,{modelKey:'c9300-48p',rack:idf.id,unit:18+n,portProfiles:{Fo1:{mode:'trunk',allowed:[10,20,30]},Cu1:{mode:'access',vlan:n===1?30:10},Cu2:{mode:'access',vlan:n===1?20:10},Cu3:{mode:'access',vlan:10}}}));
 for(const [i,a] of acc.entries()){seat(a,'Fo1','SR');seat(core,`Fo${i+1}`,'SR');b.cables.push(wire(a,'Fo1',core,`Fo${i+1}`,'om4-lc-lc'));}
 const ap=dev('ap','ap-1f-01',180,360,{modelKey:'cw9166i',vlan:30,net:{host:{mode:'static',ip:'10.10.30.11',mask:LAN,gateway:'10.10.30.1'}}});
 const phone=dev('phone','phone-1f-01',300,380,{modelKey:'cp-8841',vlan:20,net:{host:{mode:'static',ip:'10.10.20.11',mask:LAN,gateway:'10.10.20.1'}}});
 const pc1=dev('workstation','pc-1f-01',420,380,{modelKey:'optiplex-7010t',vlan:10,net:{host:{mode:'static',ip:'10.10.10.11',mask:LAN,gateway:'10.10.10.1'}}});
 const pc2=dev('workstation','pc-2f-01',760,380,{modelKey:'optiplex-7010t',vlan:10,net:{host:{mode:'static',ip:'10.10.10.12',mask:LAN,gateway:'10.10.10.1'}}});
 b.devices=[core,...acc,ap,phone,pc1,pc2];
 b.cables.push(wire(ap,'Cu1',acc[0],'Cu1','cat6a-ethernet'),wire(phone,'Cu1',acc[0],'Cu2','cat6-ethernet'),wire(pc1,'Cu1',acc[0],'Cu3','cat6-ethernet'),wire(pc2,'Cu1',acc[1],'Cu1','cat6-ethernet'));
 return b;
}

/* ───────────── NVIDIA GB300 NVL72 labs (illustrative MGX/ORv3-based layout; approx) ─────────────
   Every BMC / switch-tray MGMT / power-shelf PMC is cabled (Cat6) to a 48-port OOB switch; every BlueField-3 frontend
   port goes to a frontend/storage leaf pair over 200G FR4 optics; every ConnectX-8 800G port goes to the backend fabric
   over 800G 2×DR4 optics on MPO-12 APC. Cable labels follow TIA-606-C (cabinet-RU:port). */
type Nvl={rack:Rack;code:string;trays:Device[];nvsw:Device[];shelves:Device[];bbu:Device};
const portNo=(d:Device,p:string)=>Math.max(1,ports(d).indexOf(p)+1);
/** Marks a cable as labelled; the TIA-606-C text itself comes from the learn grammar (cableLabelFor) once the board exists. */
function labelled(_rackCode:Record<string,string>,a:Device,p:string,z:Device,q:string,type:CableType):Cable{void _rackCode;return {...wire(a,p,z,q,type),label:'TIA-606'};}
/** Every labelled cable gets its TIA-606-C identifier from the one shared grammar (src/learn/procedures.ts). */
function tiaLabels(b:Board):Board{return {...b,cables:b.cables.map(c=>c.label?{...c,label:cableLabelFor(b,c)}:c)};}
function nvl72Rack(b:Board,n:number,x0:number):Nvl{
 const code=`NVL${String(n).padStart(2,'0')}`,rack:Rack={id:key(),name:`${code} · GB300 NVL72 (MGX/ORv3)`,units:48,standard:'orv3'};b.racks.push(rack);
 const tag=`r${n}.nvl72`;
 const shelves=[1,2,3,4,32,33,34,35].map((u,i)=>dev('power',`ps${String(i+1).padStart(2,'0')}.${tag}`,x0,40+i*30,{modelKey:'gb300-power-shelf',rack:rack.id,unit:u}));
 const bbu=dev('power',`bbu01.${tag}`,x0,300,{modelKey:'orv3-bbu-shelf',rack:rack.id,unit:36});
 const trays=Array.from({length:18},(_,i)=>dev('server',`gpu${String(i+1).padStart(2,'0')}.${tag}`,x0+180+(i%6)*120,60+Math.floor(i/6)*90,{modelKey:'gb300-compute-tray',rack:rack.id,unit:i<10?22+i:5+(i-10)}));
 const nvsw=Array.from({length:9},(_,i)=>dev('switch',`nvsw${i+1}.${tag}`,x0+180+i*80,360,{modelKey:'gb300-nvswitch-tray',rack:rack.id,unit:13+i}));
 b.devices.push(...shelves,bbu,...trays,...nvsw);return {rack,code,trays,nvsw,shelves,bbu};
}
/** OOB: Cat6 from every tray BMC, switch-tray MGMT and power-shelf PMC to a 48 × 1G switch (Cu1…), uplinked over 10G SR. */
function oob(b:Board,codes:Record<string,string>,nvl:Nvl,fab:Rack,unit:number,y:number,uplink?:{dev:Device;port:string}):Device{
 /* the OOB switch roots its management island (`spanning-tree vlan 1 priority 24576`, IOS per-VLAN, B3): before, the island's root was
    whichever of it and the nine NVLink switch trays' MGMT ports had the lowest random MAC. Each rack's island is separate: no backup to pin. */
 const sw=dev('switch',`oob-${nvl.code.toLowerCase()}`,1300,y,{modelKey:'c9300-48p',rack:fab.id,unit,net:{stpVlan:{'1':24576}}});b.devices.push(sw);let p=1;
 for(const d of [...nvl.trays,...nvl.nvsw,...nvl.shelves])b.cables.push(labelled(codes,d,'Cu1',sw,`Cu${p++}`,'cat6-ethernet'));
 // The fabric switch's out-of-band port (SN5600 eth0 = board Mgmt0, RJ-45) joins the OOB switch — never a data port.
 if(uplink)b.cables.push(labelled(codes,uplink.dev,uplink.port,sw,`Cu${p++}`,'cat6-ethernet'));
 return sw;
}
/** Frontend: BlueField-3 p0 → leaf A, p1 → leaf B (200G FR4 on OS2 duplex LC). */
function frontend(b:Board,codes:Record<string,string>,trays:Device[],a:Device,z:Device){
 trays.forEach((t,i)=>{for(const [port,leaf] of [['Fo5',a],['Fo6',z]] as const){const lp=`Fo${i+1}`;seat(t,port,'FR4-200');seat(leaf,lp,'FR4-200');b.cables.push(labelled(codes,t,port,leaf,lp,'os2-lc-lc'));}});
}

/** One GB300 NVL72 rack: 18 compute trays, 9 NVLink switch trays, 8 × 33 kW HPR shelves (N+N), a BBU, plus a fabric rack with
    two Spectrum-X SN5600 backend leaves (CX8 #1 → leaf A, #2 → leaf B, #3 → leaf A, #4 → leaf B), a frontend/storage leaf pair
    (Wedge 400, 200G QSFP56) for the BlueField-3 ports, and a 48 × 1G OOB switch for every BMC/MGMT/PMC. Fully cabled. */
export function gb300Nvl72Preset():Board{return tiaLabels(seatCabledOptics(gb300Nvl72PresetRaw()));}
function gb300Nvl72PresetRaw():Board{
 const b=blank();const nvl=nvl72Rack(b,1,140);
 const fab:Rack={id:key(),name:'FAB01 · AI fabric, frontend and OOB',units:42,standard:'eia19'};b.racks.push(fab);
 const codes:Record<string,string>={[nvl.rack.id]:nvl.code,[fab.id]:'FAB01'};
 const leafA=dev('switch','leaf-a.spx',1100,80,{modelKey:'sn5600',rack:fab.id,unit:20}),leafB=dev('switch','leaf-b.spx',1100,220,{modelKey:'sn5600',rack:fab.id,unit:23});
 const feA=dev('switch','fe-a.front',1300,80,{modelKey:'wedge400',rack:fab.id,unit:30}),feB=dev('switch','fe-b.front',1300,200,{modelKey:'wedge400',rack:fab.id,unit:33});
 b.devices.push(leafA,leafB,feA,feB);
 nvl.trays.forEach((t,i)=>{(['Fo1','Fo2','Fo3','Fo4'] as const).forEach((port,k)=>{const leaf=k%2?leafB:leafA,lp=`Fo${i*2+(k>>1)+1}`;seat(t,port,'2xDR4-800');seat(leaf,lp,'2xDR4-800');b.cables.push(labelled(codes,t,port,leaf,lp,'mpo12-os2'));});});
 frontend(b,codes,nvl.trays,feA,feB);
 oob(b,codes,nvl,fab,40,320,{dev:leafA,port:'Mgmt0'});
 return b;
}

/** AI pod: 2 GB300 NVL72 racks (144 GPUs, 2 NVLink domains) on a lossless RoCEv2 Spectrum-X fabric. Each rack has two SN5600
    leaves (trays 1–9 → leaf a, 10–18 → leaf b; all 4 CX8 per tray), each leaf uplinks 8 × 800G to each of two SN5600 spines
    (36 down : 16 up ≈ 2.25 : 1, so cross-rack collectives are fabric-bound). Leaves: eBGP to the spines, VLAN 10 SVI per leaf,
    `qos roce mode lossless` (PFC prio 3 + ECN). Hosts: static IP, `mlnx_qos --pfc 0,0,0,1,0,0,0,0` on every CX8. OOB and BlueField-3 frontend (fe-a/fe-b) cabled. */
export function gb300Nvl72PodPreset():Board{return tiaLabels(seatCabledOptics(gb300Nvl72PodPresetRaw()));}
function gb300Nvl72PodPresetRaw():Board{
 const b=blank();const racks=[nvl72Rack(b,1,140),nvl72Rack(b,2,1700)];
 const fab:Rack={id:key(),name:'FAB01 · Spectrum-X spine/leaf and OOB',units:42,standard:'eia19'};b.racks.push(fab);
 const codes:Record<string,string>={[fab.id]:'FAB01'};for(const r of racks)codes[r.rack.id]=r.code;
 const LAN24='255.255.255.0';
 const spines=[1,2].map(i=>dev('switch',`spine${i}.spx`,2900,80+i*160,{modelKey:'sn5600',rack:fab.id,unit:2+i*3,net:{ipRouting:true,ifaces:{},bgp:{asn:65000,routerId:`10.255.0.${i}`,neighbors:[],networks:[]},roce:{enable:true,mode:'lossless',pfcPrio:[3],ecn:{tc:3,minKB:150,maxKB:1500,prob:100},trust:'dscp'}} as unknown as NetConfig}));
 b.devices.push(...spines);
 const spPort=[1,1];let linkNo=0,leafNo=0;
 racks.forEach((r,ri)=>{
  for(const half of [0,1]){leafNo++;const L=leafNo;
   const leaf=dev('switch',`leaf${L}.spx`,2600,60+L*120,{modelKey:'sn5600',rack:fab.id,unit:12+L*3,portProfiles:{},
    net:{ipRouting:true,vlans:{'10':'gpu'},svis:{'10':{ip:`10.${L}.0.1`,mask:LAN24}},ifaces:{},bgp:{asn:65100+L,routerId:`10.255.1.${L}`,neighbors:[],networks:[{prefix:`10.${L}.0.0`,mask:LAN24}]},roce:{enable:true,mode:'lossless',pfcPrio:[3],ecn:{tc:3,minKB:150,maxKB:1500,prob:100},trust:'dscp'}} as unknown as NetConfig});
   b.devices.push(leaf);
   const trays=r.trays.slice(half*9,half*9+9);let lp=1;
   trays.forEach((t,k)=>{t.net={host:{mode:'static',ip:`10.${L}.0.${11+k}`,mask:LAN24,gateway:`10.${L}.0.1`},qos:{pfc:[3]},hostQos:Object.fromEntries(['Fo1','Fo2','Fo3','Fo4'].map(p=>[ifName(t,p),{pfc:[0,0,0,1,0,0,0,0]}]))} as unknown as NetConfig;
    for(const port of ['Fo1','Fo2','Fo3','Fo4']){const q=`Fo${lp++}`;seat(t,port,'2xDR4-800');seat(leaf,q,'2xDR4-800');b.cables.push(labelled(codes,t,port,leaf,q,'mpo12-os2'));leaf.portProfiles![q]={mode:'access',vlan:10};}});
   // 8 × 800G to each spine, routed /31 + eBGP (NVUE `neighbor … remote-as external`)
   spines.forEach((sp,si)=>{for(let k=0;k<8;k++){const a=`Fo${lp++}`,z=`Fo${spPort[si]++}`,n=linkNo++,ipA=`10.200.${n>>7}.${(n%128)*2}`,ipZ=`10.200.${n>>7}.${(n%128)*2+1}`;
    seat(leaf,a,'2xDR4-800');seat(sp,z,'2xDR4-800');b.cables.push(labelled(codes,leaf,a,sp,z,'mpo12-os2'));
    const ln=leaf.net as unknown as {ifaces:Record<string,unknown>;bgp:{neighbors:unknown[]}},sn=sp.net as unknown as {ifaces:Record<string,unknown>;bgp:{neighbors:unknown[]}};
    ln.ifaces[a]={routed:true,ip:ipA,mask:'255.255.255.254'};sn.ifaces[z]={routed:true,ip:ipZ,mask:'255.255.255.254'};ln.bgp.neighbors.push({ip:ipZ,remoteAs:65000});sn.bgp.neighbors.push({ip:ipA,remoteAs:65100+L});}});
  }
  oob(b,codes,r,fab,36+ri*3,300+ri*200,{dev:spines[ri],port:'Mgmt0'});
 });
 // Frontend/storage: BlueField-3 p0 → fe-a, p1 → fe-b (200G FR4); Wedge 400 takes FR4-200 in its QSFP56 and QSFP-DD cages.
 const feA=dev('switch','fe-a.front',3200,80,{modelKey:'wedge400',rack:fab.id,unit:26}),feB=dev('switch','fe-b.front',3200,220,{modelKey:'wedge400',rack:fab.id,unit:30});
 b.devices.push(feA,feB);frontend(b,codes,racks.flatMap(r=>r.trays),feA,feB);
 return b;
}

/** Clean Network Builder layout for rack-based (DC) labs: one column per rack in rack order, devices top-to-bottom in
    rack-unit order (RSW / ToR above its sleds), spaced by their real faceplate sizes so 2D cable routes run in clear
    channels between columns; 0U strips (vertical PDUs) stand beside their rack's column; un-racked gear gets its own
    column on the left. Positions only: nothing else changes. */
export function rackColumns(b:Board,o:{x0?:number;y0?:number;gapX?:number;gapY?:number}={}):Board{
 const x0=o.x0??160,y0=o.y0??90,gapX=o.gapX??70,gapY=o.gapY??80,pos=new Map<string,[number,number]>();
 const size=(d:Device)=>{const s=panelSpec(d);return [s.w,s.h] as const;};
 // Rendered extents in the Network Builder (measured): the name label (≈12.6 units per character, "● name  view") starts
 // 54 units in from a rack unit's left edge, or 10 units right of a narrow 0U strip; it adds ≈44 units above the body;
 // rack PDUs draw their outlet legend below the body.
 const labelW=(d:Device)=>(d.name.length+(d.zeroU?22:12))*12.6;
 const narrow=(d:Device)=>size(d)[0]<120;
 const right=(d:Device)=>{const [w]=size(d);const lx=narrow(d)?w/2+10:-w/2+54;return Math.max(w/2,lx+labelW(d));};
 const below=(d:Device)=>d.kind==='power'&&!d.zeroU?60:0;
 const column=(devs:Device[],cx0:number)=>{const w=Math.max(...devs.map(d=>size(d)[0])),cx=cx0+w/2;let y=y0;for(const d of devs){const h=size(d)[1];pos.set(d.id,[cx,y+h/2]);y+=h+below(d)+gapY;}return {w:Math.max(...devs.map(d=>w/2+right(d))),h:y-y0};};
 let cursor=x0;
 const loose=b.devices.filter(d=>!d.rack||!b.racks.some(r=>r.id===d.rack));
 if(loose.length){const order=['router','firewall','switch','server','ap','workstation','phone','power','patch'];const devs=[...loose].sort((a,c)=>order.indexOf(a.kind)-order.indexOf(c.kind));const {w}=column(devs,cursor);cursor+=w+gapX;}
 // hub racks (most inter-rack links: fabric / leaf / OOB) go in the middle, the racks they serve on either side, so every
 // rack-to-hub run uses the gap next to its own column
 const rackOf=new Map(b.devices.map(d=>[d.id,d.rack??'']));const hub=new Map<string,number>();
 for(const c of b.cables){const ra=rackOf.get(c.a.device),rb=rackOf.get(c.b.device);if(ra&&rb&&ra!==rb){hub.set(ra,(hub.get(ra)??0)+1);hub.set(rb,(hub.get(rb)??0)+1);}}
 const byHub=[...b.racks].sort((p,q)=>(hub.get(q.id)??0)-(hub.get(p.id)??0)),ordered:typeof b.racks=[];
 byHub.forEach((r,i)=>{if(i%2)ordered.push(r);else ordered.unshift(r);});
 if(ordered.length>2){const h0=byHub[0];const at=ordered.indexOf(h0),mid=Math.floor(ordered.length/2);ordered.splice(at,1);ordered.splice(mid,0,h0);}
 for(const r of ordered){
  const inRack=b.devices.filter(d=>d.rack===r.id);if(!inRack.length)continue;
  // 0U strips (vertical PDUs live in the rear channels) go under their rack's column, side by side with room for their
  // labels, so the gaps between columns stay clear for cable runs
  const zero=inRack.filter(d=>d.zeroU),body=inRack.filter(d=>!d.zeroU).sort((a,c)=>(c.unit??0)-(a.unit??0));
  const {w,h}=body.length?column(body,cursor):{w:0,h:0};
  let zx=cursor;const zy=y0+h+gapY;for(const d of zero){const [zw,zh]=size(d);pos.set(d.id,[zx+zw/2,zy+zh/2]);zx+=zw/2+right(d)+40;}
  cursor+=Math.max(w,zx-cursor)+gapX;
 }
 return {...b,devices:b.devices.map(d=>{const p=pos.get(d.id);return p?{...d,x:Math.round(p[0]),y:Math.round(p[1])}:d;})};
}
