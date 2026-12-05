import type {Board,Cable,Device,Kind} from './board.ts';
import {at} from './board.ts';

export const transceivers={
 SR:{label:'25GBASE-SR · 850 nm MMF',short:'SR · 850 nm',color:0x4fd9b8,tab:0x3fe0c5},
 LR:{label:'25GBASE-LR · 1310 nm SMF',short:'LR · 1310 nm',color:0x63a6f5,tab:0x3b82f6},
 DAC:{label:'SFP28 Passive DAC · Twinax',short:'DAC · twinax',color:0x8c9aa4,tab:0x36424a},
 empty:{label:'Empty cage (no transceiver)',short:'Empty cage',color:0x222d30,tab:0x222d30},
} as const;
export type OpticKind=keyof typeof transceivers;
export const isOptic=(v:unknown):v is OpticKind=>typeof v==='string'&&Object.hasOwn(transceivers,v);

export const hasDualPsu=(kind:Kind)=>kind==='switch'||kind==='router'||kind==='server'||kind==='firewall';
export const psuPair=(d:Device):[boolean,boolean]=>d.psus?[Boolean(d.psus[0]),Boolean(d.psus[1])]:[true,true];
export const deviceOnline=(d:Device):boolean=>d.kind==='patch'||(d.power&&(!hasDualPsu(d.kind)||psuPair(d).some(Boolean)));
export const portOptic=(d:Device,port:string):OpticKind=>d.optics?.[port]??'SR';

export function linkDetail(b:Board,c:Cable):{up:boolean;reason:string}{
 const ends=[c.a,c.b] as const;
 for(const e of ends){
  const d=at(b,e.device);
  if(!d)return {up:false,reason:'Disconnected endpoint (no carrier).'};
  if(d.kind==='patch')continue;
  if(!d.power)return {up:false,reason:`${d.name} ${e.port} has no carrier (device powered off).`};
  if(!deviceOnline(d))return {up:false,reason:`${d.name} ${e.port} has no carrier (both PSU 1 and PSU 2 unseated).`};
  if(d.disabled.includes(e.port))return {up:false,reason:`${d.name} ${e.port} has no carrier (administratively down).`};
  if(c.media==='fiber'&&portOptic(d,e.port)==='empty')return {up:false,reason:`${d.name} ${e.port} has no carrier (empty SFP cage — install an optic).`};
 }
 if(c.media==='fiber'){
  const x=at(b,c.a.device)!,y=at(b,c.b.device)!;
  if(x.kind!=='patch'&&y.kind!=='patch'){
   const ox=portOptic(x,c.a.port),oy=portOptic(y,c.b.port);
   if(ox!==oy)return {up:false,reason:`Optical mismatch (no carrier): ${x.name} ${c.a.port} (${ox}) cannot link with ${y.name} ${c.b.port} (${oy}).`};
  }
 }
 return {up:true,reason:c.media==='fiber'?'Optical link carrier up.':'Copper link carrier up.'};
}

export function hardwareCoach(b:Board,d:Device|undefined,slot?:string):{title:string;body:string}{
 if(!d)return {title:'Select or add hardware',body:'Click a device in 2D or 3D to inspect ports, swap SFP28 optics, test dual PSUs, and trace live traffic.'};
 if(d.kind==='patch')return {title:'Passive fiber patch panel',body:'Patch panels pass light without retiming or VLAN tagging. Ensure active transceivers on both ends of the patched run match.'};
 const [p1,p2]=psuPair(d);
 if(d.power&&hasDualPsu(d.kind)&&!p1&&!p2)return {title:'Chassis power lost (0/2 PSUs)',body:`${d.name} has both PSU 1 and PSU 2 unseated. Reseat at least one power supply to restore link carrier.`};
 if(!d.power)return {title:'Chassis powered off',body:`${d.name} is switched off. Power it on in Toolbox → Devices before testing links.`};
 const attached=b.cables.filter(c=>c.a.device===d.id||c.b.device===d.id);
 for(const c of attached){
  const status=linkDetail(b,c);
  if(!status.up)return {title:'Physical link fault detected',body:status.reason+' Match transceivers or enable the port, then run Path check.'};
 }
 if(hasDualPsu(d.kind)&&(p1!==p2))return {title:'Degraded PSU redundancy (1/2)',body:`${d.name} stays online on ${p1?'PSU 1':'PSU 2'}, but N+1 protection is lost. Reseat ${p1?'PSU 2':'PSU 1'} to restore full redundancy.`};
 if(d.pulledFan)return {title:`Fan tray ${d.pulledFan} unseated`,body:`${d.name} continues forwarding with degraded cooling airflow. Reseat Fan tray ${d.pulledFan} after inspection.`};
 if(slot&&slot.startsWith('Fo'))return {title:`${slot} · ${transceivers[portOptic(d,slot)].short}`,body:'Swap SR, LR, DAC, or Empty to see how wavelength matching and cage population affect optical carrier.'};
 return {title:`${d.name} healthy`,body:attached.length?`${attached.length} attached cable${attached.length===1?'':'s'} with active carrier. Open Path check to watch frames cross the lab.`:'All seated modules nominal. Connect copper or fiber ports in Toolbox → Cables.'};
}
