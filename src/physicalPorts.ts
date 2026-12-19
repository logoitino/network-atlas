import type {Device} from './board.ts';
import {portDisplayName} from './portNames.ts';
import {panelSpec,usesPanelPorts,modSig} from './panels.ts';

export type PhysicalPort={/** mGig copper rate (Gb/s) when not 1G. */rate?:number;label:string;family:'SFP28'|'QSFP28'|'other';index:number;x:number;y:number;slot?:string;connector:'QSFP112'|'QSFP-DD800'|'OSFP-RHS'|'QSFP+'|'PON'|'OSFP1600'|'OSFP'|'STACK'|'SFP56'|'RJ45'|'SFP'|'SFP+'|'SFP28'|'QSFP'|'QSFP28'|'QSFP56'|'QSFP-DD'|'LC'|'MPO'|'USB'|'HDMI'|'SD'|'bay'|'SmartSerial'|'management';opticalRates?:readonly (1|10|25|50)[];simulated?:boolean};
type D=Pick<Device,'kind'|'reference'|'modelKey'>;

/** Full long-form manufacturer-facing label; only verified host OS aliases are shown as such. */
export function physicalPortPositions(d:D):PhysicalPort[]{
 if(usesPanelPorts(d)){
  // Newer models derive cabling connectors from the same panel layout the map and racks draw.
  return panelSpec(d).jacks.map((j,i):PhysicalPort=>({...(j.rate?{rate:j.rate}:{}),label:j.label,family:j.type==='qsfp'?'QSFP28':'SFP28',index:i+1,x:j.x/40,y:-j.y/40,connector:j.conn,...(j.slot?{slot:j.slot}:{}),...(j.conn==='SFP'?{opticalRates:[1] as const}:j.conn==='SFP+'?{opticalRates:[1,10] as const}:j.conn==='SFP28'?{opticalRates:[1,10,25] as const}:j.conn==='SFP56'?{opticalRates:[1,10,25,50] as const}:{}),...(j.simulated?{simulated:true}:{})}));
 }
 const p:PhysicalPort[]=[];
 const add=(label:string,family:PhysicalPort['family'],index:number,x:number,y:number,connector:PhysicalPort['connector'],slot?:string,options?:Pick<PhysicalPort,'opticalRates'|'simulated'>)=>p.push({label,family,index,x,y,connector,...(slot?{slot}:{}),...(connector==='SFP'?{opticalRates:[1] as const}:connector==='SFP+'?{opticalRates:[1,10] as const}:connector==='SFP28'?{opticalRates:[1,10,25] as const}:{}),...options});
 if(d.kind==='switch'){
  const mkRef=String(d.modelKey??'');
  const model=d.reference??(mkRef==='nexus-93180yc-fx3'||mkRef==='qfx5120-48y'||mkRef==='cx-8325-jl625a'?mkRef:undefined);
  if(model==='qfx5120-48y'){
   for(let i=1;i<=48;i++)add(`xe-0/0/${i-1} · SFP28 access port ${i}`,'SFP28',i,-3.91+((i-1)%24)*.266,i<=24?.17:-.17,'SFP28',i<=4?`Cu${i}`:undefined);
   for(let i=1;i<=8;i++)add(`et-0/0/${i+47} · QSFP28 uplink cage ${i}`,'QSFP28',i,2.98+Math.floor((i-1)/2)*.478,i%2?.17:-.17,'QSFP28',i<=2?`Fo${i}`:undefined);
   return p;
  }
  if(model==='cx-8325-jl625a'){
   for(let i=1;i<=48;i++){const row=Math.floor((i-1)/24),x=-3.91+Math.floor((i-1)/2)*.266+row*.055,y=i%2?.17:-.17;add(`1/1/${i}`,'SFP28',i,x,y,'SFP28',i<=4?`Cu${i}`:undefined);}
   for(let i=1;i<=8;i++)add(`1/1/${i+48}`,'QSFP28',i,2.98+Math.floor((i-1)/2)*.478,i%2?.17:-.17,'QSFP28',i<=2?`Fo${i}`:undefined);
   return p;
  }
  if(model==='nexus-93180yc-fx3'){
   for(let i=1;i<=48;i++){const row=Math.floor((i-1)/24),x=-3.91+Math.floor((i-1)/2)*.266+row*.055,y=i%2?.17:-.17;add(`Ethernet1/${i}`,'SFP28',i,x,y,'SFP28',i<=4?`Cu${i}`:undefined);}
   for(let i=49;i<=54;i++)add(`Ethernet1/${i}`,'QSFP28',i-48,2.98+Math.floor((i-49)/2)*.478,(i-49)%2===0?.17:-.17,'QSFP28',i<=50?`Fo${i-48}`:undefined);
   return p;
  }
  if(d.modelKey==='c9300-48p'){
   for(let i=1;i<=48;i++)add(`Gi1/0/${i}`,'SFP28',i,-3.86+((i-1)%24)*.335,i<=24?.16:-.16,'RJ45',i<=4?`Cu${i}`:undefined);
   // Optional eight-cage 10 GbE module. The lab does not assert interface numbering.
   for(let i=1;i<=8;i++)add(`Te1/1/${i} · SFP+ uplink cage ${i} (10 Gb/s module)`,'QSFP28',i,3.15+((i-1)%4)*.40,i<=4?.16:-.16,'SFP+',i<=2?`Fo${i}`:undefined);
   return p;
  }
  // Version-1 saves may have no model key. Model these aliases as generic lab ports.
  for(let i=1;i<=4;i++)add(`Simulated Ethernet jack ${i}`,'SFP28',i,-2.2+(i-1)*.48,-.18,'RJ45',`Cu${i}`,{simulated:true});
  for(let i=1;i<=2;i++)add(`Simulated SFP+ uplink ${i}`,'QSFP28',i,1.4+(i-1)*.5,-.18,'SFP+',`Fo${i}`,{simulated:true});
  return p;
 }
 if(d.kind==='router'){
  for(let i=1;i<=4;i++)add(`GigabitEthernet0/0/${i-1}`,'SFP28',i,-3.2+(i-1)*1.35,0,'RJ45',i<=2?`Cu${i}`:undefined);
  for(let i=1;i<=2;i++)add(`TenGigabitEthernet0/0/${i+3}`,'QSFP28',i,2.1+(i-1)*1.3,0,'SFP+',`Fo${i}`);
  for(let i=1;i<=2;i++)add(`NIM / service-module bay ${i}`,'QSFP28',i,-2+(i-1)*4,-.28,'bay');
  return p;
 }
 if(d.kind==='server'){
  add('idrac · iDRAC dedicated management RJ-45 (example configuration)','SFP28',1,-3.75,.16,'management','Cu1');
  add('eno1 · LOM NIC port 1 (configuration-specific)','SFP28',2,-3.15,.16,'RJ45','Cu2');
  add('ens3f0 · OCP NIC port 1 · 10/25 Gb/s SFP28 (example card)','SFP28',1,-1.2,.16,'SFP28','Fo1',{opticalRates:[10,25]});
  for(let i=1;i<=8;i++)add(`NVMe drive bay ${String(i).padStart(2,'0')} (example configuration)`,'SFP28',i,-3.5+((i-1)%4)*1.95,i<=4?.32:-.32,'bay');
  return p;
 }
 if(d.kind==='firewall'){
  for(let i=1;i<=8;i++)add(`Ethernet1/${i} · RJ-45 data port ${i}`,'SFP28',i,-4.1+((i-1)%4)*.62,i<=4?.16:-.16,'RJ45',i<=2?`Cu${i}`:undefined);
  for(let i=1;i<=4;i++)add(`Ethernet1/${i+8} · 1 Gb/s SFP data port ${i}`,'QSFP28',i,1.1+((i-1)%2)*.62,i<=2?.16:-.16,'SFP',i===1?'Fo1':undefined);
  add('Management1/1 · dedicated management Ethernet','SFP28',0,3.7,.16,'management');add('RJ-45 console','SFP28',0,3.7,-.16,'RJ45');
  return p;
 }
 if(d.kind==='patch'){
  for(let i=1;i<=24;i++)add(`LC duplex adapter ${String(i).padStart(2,'0')}`,'QSFP28',i,-4+(i-1)*.345,0,'LC',i<=2?`Fo${i}`:undefined);
  add('Rear trunk/fiber entry','SFP28',0,0,-.3,'management');return p;
 }
 // Precision 5680 I/O is not an RJ-45 network jack. The lab endpoint is a simulated USB-C Ethernet adapter.
 add('USB-C / Thunderbolt 4 · left','other',0,-4.1,.1,'USB');add('USB-C / Thunderbolt 4 · right','other',0,3.5,.1,'USB');add('HDMI 2.0','other',0,3.8,-.1,'HDMI');add('USB-A 3.2 Gen 1','other',0,-3.8,-.1,'USB');add('SD-card reader','other',0,-3.5,-.1,'SD');add('Wi-Fi 6E radio · internal, no external port','QSFP28',0,0,0,'management');add('USB-C Ethernet adapter · simulated lab endpoint','SFP28',1,2.1,-.92,'RJ45','Cu1',{simulated:true});return p;
}

const mappedPorts=new Map<string,Map<string,PhysicalPort>>();
export function physicalPortForSlot(d:D,slot:string):PhysicalPort|undefined{
 const profile=`${d.kind}/${d.reference??''}/${d.modelKey??''}/${modSig(d)}`;
 let mapped=mappedPorts.get(profile);
 if(!mapped){
  // Swapped modules: the panel is the only truth (legacy fixed positions describe the default module).
  mapped=new Map();if(!modSig(d))for(const p of physicalPortPositions(d))if(p.slot)mapped.set(p.slot,p);
  // Full port maps: slots beyond the legacy list come from the shared panel layout.
  [...panelSpec(d).jacks,...(panelSpec(d).rearJacks??[])].forEach((j,i)=>{if(j.slot&&!mapped!.has(j.slot))mapped!.set(j.slot,{...(j.rate?{rate:j.rate}:{}),label:j.label,family:j.type==='qsfp'?'QSFP28':'SFP28',index:i+1,x:j.x/40,y:-j.y/40,connector:j.conn,slot:j.slot,...(j.conn==='SFP'?{opticalRates:[1] as const}:j.conn==='SFP+'?{opticalRates:[1,10] as const}:j.conn==='SFP28'?{opticalRates:[1,10,25] as const}:j.conn==='SFP56'?{opticalRates:[1,10,25,50] as const}:{})});});
  mappedPorts.set(profile,mapped);
 }
 return mapped.get(slot);
}

export function portSupportsSfp28Dac(d:D,slot:string):boolean{
 const p=physicalPortForSlot(d,slot);
 // SFP28 DAC is backward compatible: in a 10G SFP+ cage it links at 10GBASE-CR (vendor support permitting)
 return ((p?.connector==='SFP28'||p?.connector==='SFP56')&&p.opticalRates?.includes(25)===true)||p?.connector==='SFP+';
}

export function endpointConnectorText(d:D,slot:string):string{
 const p=physicalPortForSlot(d,slot);
 switch(p?.connector){
  case 'MPO':return /pinned \(male\)/.test(p.label)?'MPO-12 cassette adapter (pinned; takes an unpinned MPO trunk)':'MPO-12 adapter (pass-through coupler)';
  case 'RJ45':return d.kind==='workstation'&&p.simulated!==false&&!usesPanelPorts(d)?'RJ-45 via simulated USB-C Ethernet adapter':p.simulated?'RJ-45 Ethernet jack (simulated lab port)':'RJ-45 Ethernet jack';
  case 'SFP+':return `SFP+ cage · 10 Gb/s (1 Gb/s SFP optics accepted)${p.simulated?' (simulated lab port)':''}`;
  case 'SFP56':return 'SFP56 cage · 1/10/25/50 Gb/s · SFP/SFP+/SFP28 optics or SFP28 DAC';
  case 'SFP28':return p.opticalRates?(d.kind==='server'?'SFP28 cage · 10/25 Gb/s (example OCP card)':'SFP28 cage · 1/10/25 Gb/s · optics or DAC, not Cat6'):'SFP28 cage (legacy copper alias; not an RJ-45 jack)';
  case 'QSFP':return 'QSFP28 cage (no compatible module modeled for named cables)';
  case 'QSFP28':return 'QSFP28 cage · 100 Gb/s · CWDM4/SR4/PSM4 optics or 100G DAC/AOC';
  case 'QSFP56':return 'QSFP56 cage · 200 Gb/s · 200G-FR4 or 200G DAC (takes QSFP28 at 100 Gb/s)';
  case 'QSFP-DD':return 'QSFP-DD cage · 400 Gb/s · 400G-FR4/DR4 or 400G DAC (takes QSFP56/QSFP28)';
  case 'PON':return 'GPON PON port · SC/APC · built-in class B+ ONT optic (Rx 1490 nm / Tx 1310 nm) · OS2 SC/APC drop only';
  case 'QSFP+':return 'QSFP+ cage · 40 Gb/s · 40G-SR4/LR4/BiDi or 40G DAC';
  case 'OSFP1600':return 'OSFP 1.6T cage · twin-port 2 × 800G (XDR) · OSFP 800G modules or 1.6T DR8';
  case 'OSFP':return 'OSFP cage · 800 Gb/s · twin-port 2×SR4/2×DR4/2×FR4, DR8 or 800G DAC (no QSFP modules)';
  case 'SFP':return 'SFP cage · 1 Gb/s · 1000BASE-SX (SR) or LX (LR) optics';
  case 'LC':return 'Passive duplex LC adapter';
  case 'STACK':return 'Dedicated rear stack port (stacking cable only)';
  case 'SmartSerial':return 'Smart Serial (LFH-26) serial WAN port · sync up to 8 Mb/s · V.35 / X.21 / RS-232 by cable; the cable end sets DTE or DCE';
  case 'management':return 'Dedicated RJ-45 management jack (not a lab data port)';
  default:return 'No modeled link connector';
 }
}

export function realPortName(d:D,slot:string):string{
 const mapped=physicalPortForSlot(d,slot);return mapped?.label??portDisplayName(d as never,slot,'long'); /* never the slot id (src/portNames.ts) */
}
export function compactPortName(label:string):string{return label.replaceAll('GigabitEthernet','Gi').replaceAll('TenGigabitEthernet','Te').replaceAll('Ethernet1/','Eth1/');}
export function portLabelForSlot(d:D,slot:string):string{return `${realPortName(d,slot)} · ${/^(Cu|Fo)\d+$/.test(slot)?'simulator link':''}`.trim();}
