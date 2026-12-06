/* Ready-made labs. `metaPodPreset` is a small slice of a Meta F16-style fabric as described publicly
   (engineering.fb.com "Reinventing our data center network with F16, Minipack"): rack switches (RSW)
   in Open Rack V3 racks with multi-host sleds on short DACs, and one fabric switch (FSW) per plane,
   each RSW uplinking once to every plane. Names follow the public `rswNNN.pNNN.fNN.<site>` pattern;
   addressing is illustrative. */
import {blank,CABLE_TYPES,key,type Board,type Cable,type CableType,type Device,type Rack} from './board.ts';
import type {ApplianceModel} from './references.ts';
import type {NetConfig} from './net/types.ts';
import type {OpticKind} from './hardware.ts';

const SITE='lab1';
type Opts=Partial<Device>&{modelKey:ApplianceModel};
const dev=(kind:Device['kind'],name:string,x:number,y:number,o:Opts):Device=>({id:key(),kind,name,x,y,power:true,vlan:1,rack:'',unit:1,disabled:[],...o});
const wire=(a:Device,p:string,z:Device,q:string,type:CableType):Cable=>({id:key(),a:{device:a.id,port:p},b:{device:z.id,port:q},media:CABLE_TYPES[type].media,type});
const seat=(d:Device,port:string,optic:OpticKind)=>{d.optics={...d.optics,[port]:optic};};
const P2P='255.255.255.254',LAN='255.255.255.0';

/** 2 ORv3 server racks (RSW + 3 Yosemite V3 sleds + power shelf + BBU each) and a 19-inch network rack with 4 Minipack2 FSWs. */
export function metaPodPreset():Board{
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
export function campusPreset():Board{
 const b=blank(),mdf:Rack={id:key(),name:'MDF · core',units:24},idf:Rack={id:key(),name:'IDF-1 · access',units:24};
 b.racks=[mdf,idf];
 const core=dev('switch','core-1',520,80,{modelKey:'c9500-48y4c',rack:mdf.id,unit:20,portProfiles:{Fo1:{mode:'trunk',allowed:[10,20,30]},Fo2:{mode:'trunk',allowed:[10,20,30]}},
  net:{ipRouting:true,vlans:{'10':'users','20':'voice','30':'wireless'},svis:{'10':{ip:'10.10.10.1',mask:LAN},'20':{ip:'10.10.20.1',mask:LAN},'30':{ip:'10.10.30.1',mask:LAN}}}});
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

/** NVIDIA GB300 NVL72 rack (illustrative MGX/ORv3-based layout, approx): 18 compute trays + 9 NVLink switch trays,
    8 × 33 kW HPR power shelves (N+N across A/B), a BBU shelf, and a 19-inch fabric rack with two Spectrum-X SN5600
    leaves (rail A/B). CX8 #1 of every tray goes to leaf A, CX8 #2 to leaf B, over 800G 2×DR4 optics on MPO-12 APC. */
export function gb300Nvl72Preset():Board{
 const b=blank();
 const nvl:Rack={id:key(),name:'GB300 NVL72 · MGX rack (ORv3-based, approx)',units:48,standard:'orv3'};
 const fab:Rack={id:key(),name:'AI fabric · Spectrum-X leaves',units:42,standard:'eia19'};
 b.racks=[nvl,fab];
 const shelves=[1,2,3,4,32,33,34,35].map((u,i)=>dev('power',`ps${String(i+1).padStart(2,'0')}.nvl72`,140,40+i*30,{modelKey:'gb300-power-shelf',rack:nvl.id,unit:u}));
 const bbu=dev('power','bbu01.nvl72',140,300,{modelKey:'orv3-bbu-shelf',rack:nvl.id,unit:36});
 const trays:Device[]=[];
 for(let i=0;i<18;i++){const u=i<10?22+i:5+(i-10);trays.push(dev('server',`gpu-tray${String(i+1).padStart(2,'0')}.nvl72`,320+(i%6)*120,60+Math.floor(i/6)*90,{modelKey:'gb300-compute-tray',rack:nvl.id,unit:u}));}
 const sw=Array.from({length:9},(_,i)=>dev('switch',`nvsw${i+1}.nvl72`,320+i*80,360,{modelKey:'gb300-nvswitch-tray',rack:nvl.id,unit:13+i}));
 const leafA=dev('switch','leaf-a.spx',1100,80,{modelKey:'sn5600',rack:fab.id,unit:20}),leafB=dev('switch','leaf-b.spx',1100,220,{modelKey:'sn5600',rack:fab.id,unit:23});
 b.devices=[...shelves,bbu,...trays,...sw,leafA,leafB];
 trays.forEach((t,i)=>{for(const [port,leaf] of [['Fo1',leafA],['Fo2',leafB]] as const){const lp=`Fo${i+1}`;seat(t,port,'2xDR4-800');seat(leaf,lp,'2xDR4-800');b.cables.push(wire(t,port,leaf,lp,'mpo12-os2'));}});
 return b;
}
