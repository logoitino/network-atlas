import type {Device} from './board.ts';

/* Front/rear panel layouts shared by the 2D map, Data Center racks, cabling connectors and 3D meshes.
   Port counts, grouping and numbering follow each model's published faceplate; proportions are
   compressed so ports stay clickable. Only jacks with a `slot` are simulated lab interfaces. */
export type JackType='rj45'|'sfp'|'qsfp'|'lc'|'usb'|'blank';
export type Conn='RJ45'|'SFP'|'SFP+'|'SFP28'|'QSFP'|'LC'|'USB'|'management';
export type Jack={x:number;y:number;w:number;h:number;type:JackType;conn:Conn;label:string;slot?:string;simulated?:boolean};
export type Extra={kind:'psu'|'module'|'vent'|'screen'|'led'|'text';x:number;y:number;w:number;h:number;fill?:string;text?:string};
export type Shape='rack'|'laptop'|'tower'|'ap'|'disk'|'phone';
export type PanelSpec={w:number;h:number;u:number;shape:Shape;body:string;bezel:string;ink:string;brand:string;model:string;view:string;jacks:Jack[];extras:Extra[];note?:string;legend?:string[];poe?:boolean};
type D=Pick<Device,'kind'|'reference'|'modelKey'>;

export const RACK_FACE_W=340, U_H=44;

const REF={
 'nexus-93180yc-fx3':{brand:'Cisco',model:'Nexus N9K-C93180YC-FX3',qsfp:6,body:'#2d3338',light:false},
 'qfx5120-48y':{brand:'Juniper',model:'QFX5120-48Y',qsfp:8,body:'#2a2d30',light:false},
 'cx-8325-jl625a':{brand:'HPE Aruba',model:'CX 8325-48Y8C',qsfp:8,body:'#d7dbd8',light:true},
} as const;

/** Two-row port field, odd numbers on top (Cisco/Aruba) or even-from-zero on top (Juniper). */
function field(count:number,o:{x0:number;y0:number;pitch:number;rowGap:number;block:number;blockGap:number;w:number;h:number;type:JackType;conn:Conn;name:(n:number)=>string;slot:(n:number)=>string|undefined}){
 const out:Jack[]=[];
 for(let n=1;n<=count;n++){
  const col=Math.floor((n-1)/2),row=(n-1)%2;
  out.push({x:o.x0+col*o.pitch+Math.floor(col/o.block)*o.blockGap,y:o.y0+row*o.rowGap,w:o.w,h:o.h,type:o.type,conn:o.conn,label:o.name(n),slot:o.slot(n)});
 }
 return out;
}
function cages(count:number,o:{x0:number;y0:number;pitch:number;rowGap:number;w:number;h:number;type:JackType;conn:Conn;name:(i:number)=>string;slot:(i:number)=>string|undefined}){
 return Array.from({length:count},(_,k):Jack=>{const i=k+1,col=Math.floor(k/2),row=k%2;return {x:o.x0+col*o.pitch,y:o.y0+row*o.rowGap,w:o.w,h:o.h,type:o.type,conn:o.conn,label:o.name(i),slot:o.slot(i)};});
}
const leds=(x:number,n=2):Extra[]=>Array.from({length:n},(_,i)=>({kind:'led',x,y:-8+i*6,w:3,h:3,fill:i===2?'#e0b23a':'#3fd27c'}));
const cu4=(n:number)=>n<=4?`Cu${n}`:undefined;
const fo2=(i:number)=>i<=2?`Fo${i}`:undefined;
const rack=(p:Omit<PanelSpec,'w'|'shape'|'h'>&{h?:number}):PanelSpec=>({w:RACK_FACE_W,shape:'rack',h:p.h??p.u*U_H,...p});

/** Model-specific panels added in v15; older saves keep their established port names. */
export const PANEL_MODELS=new Set(['c9200l-24p-4x','c9500-48y4c','ex4300-48p','cx6300m-48p','mx204','pa-3220','fortigate-100f','r660','dl380-g11','optiplex-7010t','cw9166i','ap-635','cp-8841']);
export const defaultPanelModel=(d:D)=>d.modelKey??(d.kind==='ap'?'cw9166i':d.kind==='phone'?'cp-8841':undefined);
export const usesPanelPorts=(d:D)=>{const m=defaultPanelModel(d);return Boolean(m&&PANEL_MODELS.has(m));};

/** Status-LED legends, one label per front LED in panel order (illustrative of each vendor's style). */
const LEGEND:Record<string,string[]>={
 'nexus-93180yc-fx3':['STS','BCN'],'qfx5120-48y':['ALM','SYS'],'cx-8325-jl625a':['HLTH','LOC'],
 'c9300-48p':['SYST','STAT','PoE'],'c9200l-24p-4x':['SYST','STAT','PoE'],'c9500-48y4c':['SYST','BCN'],'ex4300-48p':['ALM','SYS'],'cx6300m-48p':['HLTH','LOC'],
 'mx204':['ALM','SYS'],'c8300-2n2s-4t2x':['SYS'],'fpr-1140':['PWR','STAT'],'pa-3220':['PWR','STS','HA'],'fortigate-100f':['PWR','STATUS','HA'],
};
const POE_MODELS=new Set(['c9300-48p','c9200l-24p-4x','ex4300-48p','cx6300m-48p']);
const specCache=new Map<string,PanelSpec>();
export function panelSpec(d:D):PanelSpec{
 const k=`${d.kind}|${d.reference??''}|${defaultPanelModel(d)??''}`;
 let hit=specCache.get(k);
 if(!hit){const base=baseSpec(d),m=d.reference??defaultPanelModel(d)??(d.kind==='router'?'c8300-2n2s-4t2x':d.kind==='firewall'?'fpr-1140':d.kind==='switch'?'c9300-48p':'');hit={...base,legend:LEGEND[m],poe:POE_MODELS.has(m)};specCache.set(k,hit);}
 return hit;
}
function baseSpec(d:D):PanelSpec{
 if(d.kind==='switch'&&d.reference){
  const r=REF[d.reference];
  const sfp=field(48,{x0:-128,y0:-9,pitch:8.6,rowGap:10,block:6,blockGap:3.4,w:7.4,h:7,type:'sfp',conn:'SFP28',name:n=>d.reference==='qfx5120-48y'?`xe-0/0/${n-1}`:d.reference==='cx-8325-jl625a'?`1/1/${n}`:`Ethernet1/${n}`,slot:cu4});
  const q=cages(r.qsfp,{x0:96,y0:-10,pitch:13.5,rowGap:11,w:12,h:9,type:'qsfp',conn:'QSFP',name:i=>d.reference==='nexus-93180yc-fx3'?`Ethernet1/${48+i}`:d.reference==='qfx5120-48y'?`et-0/0/${47+i}`:`1/1/${48+i}`,slot:fo2});
  return rack({u:1,body:r.body,bezel:r.light?'#aeb5b1':'#454c53',ink:r.light?'#1f2a2f':'#e9eef0',brand:r.brand,model:r.model,view:'Front',jacks:[...sfp,...q],extras:leds(-158)});
 }
 switch(defaultPanelModel(d)){
  case 'c9200l-24p-4x':{
   const rj=field(24,{x0:-112,y0:-9,pitch:10.4,rowGap:10.5,block:6,blockGap:5,w:8.4,h:7.4,type:'rj45',conn:'RJ45',name:n=>`GigabitEthernet1/0/${n}`,slot:cu4});
   const up=cages(4,{x0:60,y0:-9,pitch:12,rowGap:10.5,w:10,h:6.6,type:'sfp',conn:'SFP+',name:i=>`TenGigabitEthernet1/1/${i}`,slot:fo2});
   return rack({u:1,body:'#24292d',bezel:'#41474d',ink:'#e9eef0',brand:'Cisco',model:'Catalyst C9200L-24P-4X',view:'Front',jacks:[...rj,...up],extras:[...leds(-158,3),{kind:'text',x:100,y:-6,w:50,h:12,text:'PoE+'}]});
  }
  case 'c9500-48y4c':{
   const sfp=field(48,{x0:-128,y0:-9,pitch:8.6,rowGap:10,block:6,blockGap:3.4,w:7.4,h:7,type:'sfp',conn:'SFP28',name:n=>`TwentyFiveGigE1/0/${n}`,slot:n=>n<=4?`Cu${n}`:n===47?'Fo1':n===48?'Fo2':undefined});
   const q=cages(4,{x0:100,y0:-10,pitch:13.5,rowGap:11,w:12,h:9,type:'qsfp',conn:'QSFP',name:i=>`HundredGigE1/0/${48+i}`,slot:()=>undefined});
   return rack({u:1,body:'#1d2125',bezel:'#3d444a',ink:'#e9eef0',brand:'Cisco',model:'Catalyst C9500-48Y4C',view:'Front',jacks:[...sfp,...q],extras:leds(-158),note:'All data ports are SFP28/QSFP28 cages: use optics or DAC, not Cat6.'});
  }
  case 'ex4300-48p':{
   const rj=field(48,{x0:-128,y0:-9,pitch:8.9,rowGap:10.5,block:6,blockGap:3.6,w:7.8,h:7.4,type:'rj45',conn:'RJ45',name:n=>`ge-0/0/${n-1}`,slot:cu4});
   const up=cages(4,{x0:122,y0:-9,pitch:11,rowGap:10.5,w:9,h:6.4,type:'sfp',conn:'SFP+',name:i=>`xe-0/2/${i-1}`,slot:fo2});
   return rack({u:1,body:'#2a2d30',bezel:'#4a4f54',ink:'#e9eef0',brand:'Juniper',model:'EX4300-48P',view:'Front',jacks:[...rj,...up],extras:[{kind:'module',x:118,y:-13,w:26,h:27,fill:'#33373b'},...leds(-158)],note:'Four rear QSFP+ ports are not modeled.'});
  }
  case 'cx6300m-48p':{
   const rj=field(48,{x0:-128,y0:-9,pitch:8.9,rowGap:10.5,block:6,blockGap:3.6,w:7.8,h:7.4,type:'rj45',conn:'RJ45',name:n=>`1/1/${n}`,slot:cu4});
   const up=cages(4,{x0:122,y0:-9,pitch:11,rowGap:10.5,w:9,h:6.4,type:'sfp',conn:'SFP28',name:i=>`1/1/${48+i}`,slot:fo2});
   return rack({u:1,body:'#d9dcd9',bezel:'#a9b0ac',ink:'#1f2a2f',brand:'HPE Aruba',model:'CX 6300M 48G · JL661A',view:'Front',jacks:[...rj,...up],extras:[{kind:'module',x:-138,y:-14,w:250,h:28,fill:'#2b2f33'},...leds(-158)],note:'SFP56 uplinks are modeled at 10/25 Gb/s.'});
  }
  case 'mx204':{
   const q=cages(4,{x0:-60,y0:-10,pitch:15,rowGap:11,w:13,h:9,type:'qsfp',conn:'QSFP',name:i=>`et-0/0/${i-1}`,slot:i=>i<=2?`Cu${i}`:undefined});
   const x=cages(8,{x0:10,y0:-9,pitch:12,rowGap:10.5,w:10,h:6.6,type:'sfp',conn:'SFP+',name:i=>`xe-0/1/${i-1}`,slot:fo2});
   return rack({u:1,body:'#2a2d30',bezel:'#4a4f54',ink:'#e9eef0',brand:'Juniper',model:'MX204',view:'Front',jacks:[...q,...x,{x:-120,y:-4,w:10,h:8,type:'rj45',conn:'management',label:'em0 management'}],extras:[{kind:'vent',x:-160,y:-12,w:30,h:24},...leds(110)],note:'No RJ-45 data ports: cable it with optics or DAC.'});
  }
  case 'pa-3220':{
   const jacks:Jack[]=[{x:-150,y:-11,w:10,h:8,type:'rj45',conn:'management',label:'MGT'},{x:-150,y:1,w:10,h:8,type:'rj45',conn:'management',label:'HA1-A'}];
   jacks.push(...field(12,{x0:-118,y0:-11,pitch:12.5,rowGap:12,block:3,blockGap:4,w:10,h:8,type:'rj45',conn:'RJ45',name:n=>`ethernet1/${n}`,slot:n=>n<=2?`Cu${n}`:undefined}));
   jacks.push(...cages(4,{x0:-28,y0:-10.5,pitch:12.5,rowGap:12,w:10,h:7,type:'sfp',conn:'SFP',name:i=>`ethernet1/${12+i}`,slot:()=>undefined}));
   jacks.push(...cages(4,{x0:6,y0:-10.5,pitch:12.5,rowGap:12,w:10,h:7,type:'sfp',conn:'SFP+',name:i=>`ethernet1/${16+i}`,slot:i=>i===1?'Fo1':undefined}));
   return rack({u:1,body:'#2b2e31',bezel:'#4b5055',ink:'#f2f5f6',brand:'Palo Alto Networks',model:'PA-3220',view:'Front',jacks,extras:[{kind:'screen',x:60,y:-12,w:0,h:0},...leds(120,3)]});
  }
  case 'fortigate-100f':{
   const jacks:Jack[]=[{x:-150,y:-11,w:10,h:8,type:'rj45',conn:'RJ45',label:'wan1',slot:'Cu1'},{x:-150,y:1,w:10,h:8,type:'rj45',conn:'RJ45',label:'wan2'},{x:-136,y:-11,w:10,h:8,type:'rj45',conn:'management',label:'mgmt'},{x:-136,y:1,w:10,h:8,type:'rj45',conn:'management',label:'ha1'}];
   jacks.push(...field(16,{x0:-112,y0:-11,pitch:12,rowGap:12,block:4,blockGap:4,w:10,h:8,type:'rj45',conn:'RJ45',name:n=>`port${n}`,slot:n=>n===1?'Cu2':undefined}));
   jacks.push(...cages(8,{x0:-6,y0:-10.5,pitch:12,rowGap:12,w:10,h:7,type:'sfp',conn:'SFP',name:i=>`port${16+i}`,slot:()=>undefined}));
   jacks.push(...cages(2,{x0:52,y0:-10.5,pitch:12,rowGap:12,w:10,h:7,type:'sfp',conn:'SFP+',name:i=>`x${i}`,slot:i=>i===1?'Fo1':undefined}));
   return rack({u:1,body:'#2f3236',bezel:'#50555a',ink:'#f2f5f6',brand:'Fortinet',model:'FortiGate 100F',view:'Front',jacks,extras:[...leds(90,3),{kind:'text',x:110,y:-6,w:50,h:12,text:'FORTINET'}],note:'Shared port and SFP cage options are simplified.'});
  }
  case 'r660':{
   const jacks:Jack[]=[
    {x:-96,y:4,w:10,h:8,type:'rj45',conn:'management',label:'iDRAC dedicated',slot:'Cu1'},
    {x:-78,y:4,w:10,h:8,type:'rj45',conn:'RJ45',label:'LOM port 1',slot:'Cu2'},{x:-65,y:4,w:10,h:8,type:'rj45',conn:'RJ45',label:'LOM port 2'},
    {x:-30,y:4.5,w:12,h:7,type:'sfp',conn:'SFP28',label:'OCP NIC port 1 (SFP28)',slot:'Fo1'},{x:-15,y:4.5,w:12,h:7,type:'sfp',conn:'SFP28',label:'OCP NIC port 2 (SFP28)'},
    {x:10,y:5,w:8,h:5,type:'usb',conn:'USB',label:'USB'},{x:22,y:4,w:14,h:7,type:'blank',conn:'USB',label:'VGA'},
   ];
   const extras:Extra[]=[{kind:'psu',x:-166,y:-18,w:44,h:36,fill:'#8d969c',text:'PSU 1'},{kind:'psu',x:122,y:-18,w:44,h:36,fill:'#8d969c',text:'PSU 2'},{kind:'module',x:-38,y:1,w:44,h:14,fill:'#3d4349',text:''}];
   for(let i=0;i<3;i++)extras.push({kind:'module',x:-110+i*60,y:-18,w:54,h:15,fill:'#2b3034',text:`Slot ${i+1}`});
   return rack({u:1,body:'#33383d',bezel:'#50575d',ink:'#e9eef0',brand:'Dell',model:'PowerEdge R660 · rear',view:'Rear I/O',jacks,extras});
  }
  case 'dl380-g11':{
   const jacks:Jack[]=[
    {x:-100,y:22,w:10,h:8,type:'rj45',conn:'management',label:'iLO dedicated',slot:'Cu1'},
    ...[1,2,3,4].map((i):Jack=>({x:-80+(i-1)*12,y:22,w:10,h:8,type:'rj45',conn:'RJ45',label:`OCP 1GbE BASE-T port ${i} (example)`,slot:i===1?'Cu2':undefined})),
    {x:-6,y:22.5,w:12,h:7,type:'sfp',conn:'SFP28',label:'PCIe 10/25GbE SFP28 port 1 (example)',slot:'Fo1'},{x:9,y:22.5,w:12,h:7,type:'sfp',conn:'SFP28',label:'PCIe 10/25GbE SFP28 port 2 (example)'},
    {x:34,y:23,w:8,h:5,type:'usb',conn:'USB',label:'USB'},{x:46,y:22,w:14,h:7,type:'blank',conn:'USB',label:'VGA'},
   ];
   const extras:Extra[]=[{kind:'psu',x:110,y:-40,w:56,h:38,fill:'#a2abb1',text:'PSU 1'},{kind:'psu',x:110,y:2,w:56,h:38,fill:'#a2abb1',text:'PSU 2'},{kind:'module',x:-88,y:18,w:50,h:16,fill:'#3d4349',text:''}];
   for(let i=0;i<6;i++)extras.push({kind:'module',x:-160+(i%3)*88,y:i<3?-40:-14,w:82,h:22,fill:'#4a5257',text:`PCIe slot ${i+1}`});
   return rack({u:2,body:'#5d666c',bezel:'#7d868c',ink:'#f2f5f6',brand:'HPE',model:'ProLiant DL380 Gen11 · rear',view:'Rear I/O',jacks,extras,note:'Card population is an example build.'});
  }
  case 'optiplex-7010t':
   return {w:96,h:190,u:0,shape:'tower',body:'#2c3135',bezel:'#4a5257',ink:'#e9eef0',brand:'Dell',model:'OptiPlex 7010 Tower · rear',view:'Rear I/O',jacks:[
    {x:-12,y:-28,w:12,h:10,type:'rj45',conn:'RJ45',label:'Integrated RJ-45 Ethernet',slot:'Cu1'},
    {x:-30,y:-48,w:9,h:5,type:'usb',conn:'USB',label:'USB'},{x:-18,y:-48,w:9,h:5,type:'usb',conn:'USB',label:'USB'},{x:4,y:-48,w:16,h:7,type:'blank',conn:'USB',label:'DisplayPort'},
   ],extras:[{kind:'psu',x:-38,y:-88,w:76,h:30,fill:'#8d969c',text:'PSU'},{kind:'module',x:-38,y:0,w:76,h:70,fill:'#22272b',text:'Expansion slots'}]};
  case 'cw9166i':
   return {w:150,h:150,u:0,shape:'ap',body:'#f4f6f7',bezel:'#c8d0d4',ink:'#1f2a2f',brand:'Cisco',model:'Catalyst CW9166I',view:'Ceiling AP',jacks:[{x:-6,y:62,w:12,h:9,type:'rj45',conn:'RJ45',label:'mGig Ethernet (PoE in)',slot:'Cu1'}],extras:[],note:'PoE power is assumed on; Wi-Fi radios are not simulated.'};
  case 'ap-635':
   return {w:150,h:150,u:0,shape:'disk',body:'#f4f6f7',bezel:'#c8d0d4',ink:'#1f2a2f',brand:'HPE Aruba',model:'AP-635',view:'Ceiling AP',jacks:[{x:-6,y:62,w:12,h:9,type:'rj45',conn:'RJ45',label:'E0 Ethernet (PoE in)',slot:'Cu1'}],extras:[],note:'PoE power is assumed on; Wi-Fi radios are not simulated.'};
  case 'cp-8841':
   return {w:160,h:120,u:0,shape:'phone',body:'#2b2f33',bezel:'#4b5156',ink:'#e9eef0',brand:'Cisco',model:'IP Phone 8841',view:'Desk phone',jacks:[{x:58,y:20,w:11,h:9,type:'rj45',conn:'RJ45',label:'SW network port (PoE)',slot:'Cu1'},{x:58,y:34,w:11,h:9,type:'rj45',conn:'RJ45',label:'PC port (passthrough, not simulated)'}],extras:[],note:'PoE power is assumed on; voice VLAN is taught as an access VLAN.'};
 }
 if(d.kind==='switch'){
  // Catalyst C9300-48P: 48 × 1G RJ-45 in four blocks of 12 (odd top, even bottom) + C9300-NM-8X module.
  const rj=field(48,{x0:-126,y0:-9,pitch:8.9,rowGap:10.5,block:6,blockGap:3.6,w:7.8,h:7.4,type:'rj45',conn:'RJ45',name:n=>`Gi1/0/${n}`,slot:cu4});
  const up=cages(8,{x0:119,y0:-9,pitch:10.5,rowGap:10.5,w:9,h:6.4,type:'sfp',conn:'SFP+',name:i=>`Te1/1/${i}`,slot:fo2});
  return rack({u:1,body:'#1f2327',bezel:'#3a4047',ink:'#e9eef0',brand:'Cisco',model:'C9300-48P',view:'Front',jacks:[...rj,...up],extras:[{kind:'module',x:116,y:-13,w:46,h:27,fill:'#2b3035'},...leds(-158,3)]});
 }
 if(d.kind==='router'){
  // Catalyst 8300-2N2S-4T2X (2RU): two NIM + two SM bays, 4 × 1G RJ-45, 2 × 10G SFP+.
  const jacks:Jack[]=[0,1,2,3].map(i=>({x:30+i*13,y:20,w:10,h:8,type:'rj45' as const,conn:'RJ45' as const,label:`GigabitEthernet0/0/${i}`,slot:i<2?`Cu${i+1}`:undefined}));
  [4,5].forEach((n,i)=>jacks.push({x:90+i*14,y:20.5,w:11,h:7,type:'sfp',conn:'SFP+',label:`TenGigabitEthernet0/0/${n}`,slot:`Fo${i+1}`}));
  return rack({u:2,body:'#2b3036',bezel:'#474e55',ink:'#e9eef0',brand:'Cisco',model:'C8300-2N2S-4T2X',view:'Front',jacks,extras:[{kind:'module',x:-160,y:-38,w:150,h:30,fill:'#3a4048',text:'SM 1'},{kind:'module',x:-2,y:-38,w:150,h:30,fill:'#3a4048',text:'SM 2'},{kind:'module',x:-160,y:-2,w:84,h:22,fill:'#363c43',text:'NIM 1'},{kind:'module',x:-70,y:-2,w:84,h:22,fill:'#363c43',text:'NIM 2'},{kind:'led',x:150,y:20,w:3,h:3,fill:'#3fd27c'}]});
 }
 if(d.kind==='firewall'){
  // Secure Firewall 1140: 8 × RJ-45 data (1–4 top), 4 × SFP (9–12), management + console.
  const jacks:Jack[]=[];
  for(let i=1;i<=8;i++)jacks.push({x:-40+((i-1)%4)*13,y:i<=4?-11:0,w:10,h:8,type:'rj45',conn:'RJ45',label:`Ethernet1/${i}`,slot:i<=2?`Cu${i}`:undefined});
  for(let i=1;i<=4;i++)jacks.push({x:24+((i-1)%2)*14,y:i<=2?-10.5:0.5,w:11,h:7,type:'sfp',conn:'SFP',label:`Ethernet1/${i+8}`,slot:i===1?'Fo1':undefined});
  jacks.push({x:70,y:-11,w:10,h:8,type:'rj45',conn:'management',label:'Management1/1'},{x:70,y:0,w:10,h:8,type:'rj45',conn:'management',label:'Console'},{x:90,y:-4,w:8,h:5,type:'usb',conn:'USB',label:'USB'});
  return rack({u:1,body:'#1d2024',bezel:'#3d4248',ink:'#e9eef0',brand:'Cisco',model:'Secure Firewall 1140',view:'Front',jacks,extras:[{kind:'vent',x:-150,y:-12,w:90,h:24},...leds(120)]});
 }
 if(d.kind==='server'){
  // PowerEdge R760 rear I/O (network ports live on the back): PSUs at both ends, iDRAC, LOM, OCP 3.0.
  const jacks:Jack[]=[
   {x:-104,y:16,w:10,h:8,type:'rj45',conn:'management',label:'iDRAC dedicated',slot:'Cu1'},
   {x:-84,y:16,w:10,h:8,type:'rj45',conn:'RJ45',label:'LOM port 1',slot:'Cu2'},
   {x:-71,y:16,w:10,h:8,type:'rj45',conn:'RJ45',label:'LOM port 2'},
   {x:-38,y:17,w:12,h:7,type:'sfp',conn:'SFP28',label:'OCP NIC port 1 (SFP28)',slot:'Fo1'},
   {x:-23,y:17,w:12,h:7,type:'sfp',conn:'SFP28',label:'OCP NIC port 2 (SFP28)'},
   {x:4,y:17,w:8,h:5,type:'usb',conn:'USB',label:'USB'},{x:16,y:17,w:8,h:5,type:'usb',conn:'USB',label:'USB 2'},{x:30,y:16,w:14,h:7,type:'blank',conn:'USB',label:'VGA'},
  ];
  const extras:Extra[]=[{kind:'psu',x:-166,y:-38,w:44,h:76,fill:'#8d969c',text:'PSU 1'},{kind:'psu',x:122,y:-38,w:44,h:76,fill:'#8d969c',text:'PSU 2'},{kind:'module',x:-48,y:10,w:48,h:20,fill:'#3d4349',text:'OCP 3.0'}];
  for(let i=0;i<6;i++)extras.push({kind:'module',x:-112+i*38,y:-34,w:33,h:38,fill:'#2b3034',text:`Slot ${i+1}`});
  return rack({u:2,body:'#33383d',bezel:'#50575d',ink:'#e9eef0',brand:'Dell',model:'PowerEdge R760 · rear',view:'Rear I/O',jacks,extras});
 }
 if(d.kind==='patch'){
  const jacks:Jack[]=[];
  for(let i=1;i<=24;i++)jacks.push({x:-132+(i-1)*11.2+Math.floor((i-1)/6)*4,y:-4,w:9,h:8,type:'lc',conn:'LC',label:`LC duplex ${String(i).padStart(2,'0')}`,slot:i<=2?`Fo${i}`:undefined});
  return rack({u:1,body:'#1c1f22',bezel:'#3b4045',ink:'#e9eef0',brand:'Corning',model:'CCH-01U · 24 LC',view:'Front',jacks,extras:[]});
 }
 // Precision 5680 laptop (no RJ-45 on the chassis) with the simulated USB-C Ethernet adapter.
 return {w:170,h:104,u:0,shape:'laptop',body:'#c7cdd2',bezel:'#9aa3aa',ink:'#1f2a2f',brand:'Dell',model:'Precision 5680',view:'Laptop',jacks:[{x:78,y:36,w:11,h:9,type:'rj45',conn:'RJ45',label:'USB-C Ethernet adapter (simulated)',slot:'Cu1',simulated:true}],extras:[{kind:'screen',x:-62,y:-50,w:124,h:76}]};
}

export function jackFor(d:D,slot:string){return panelSpec(d).jacks.find(j=>j.slot===slot);}
/** Center of a simulated port relative to the device center. */
export function faceplatePort(d:D,slot:string):[number,number]{const j=jackFor(d,slot);return j?[j.x+j.w/2,j.y+j.h/2]:[0,0];}
