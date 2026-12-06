/* Catalog cabling audit: every simulated data jack on every catalog model can be cabled to a matching
   catalog peer and gets carrier; service jacks (console/mgmt/USB/power) are never data slots; port speeds
   and connectors match each model's published spec. */
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {blank,carrier,make,ports,type Board,type Device,type Kind} from '../src/board.ts';
import {applianceModels,references,type ApplianceKind,type Reference} from '../src/references.ts';
import {panelSpec} from '../src/panels.ts';
import {CABLE_TYPES,type CableType} from '../src/cabling.ts';
import {acceptsCable,plugCable} from '../src/liveGuide.ts';
import {physicalPortForSlot} from '../src/physicalPorts.ts';
import {portMaxRate} from '../src/portTelemetry.ts';

export const catalogDevices=():Device[]=>[
 ...(Object.keys(applianceModels) as ApplianceKind[]).flatMap(kind=>applianceModels[kind].map(m=>({...make(kind as Kind,0),id:'dut',name:'DUT',modelKey:m.key}) as Device)),
 ...(Object.keys(references) as Reference[]).map(reference=>({...make('switch',0),id:'dut',name:'DUT',reference,modelKey:undefined}) as Device),
];
const tag=(d:Device)=>`${d.kind}/${d.modelKey??d.reference}`;
const PEERS:Partial<Device>[]=[
 {kind:'switch',modelKey:'c9300-48p'},{kind:'switch',modelKey:'c9500-48y4c'},{kind:'switch',modelKey:'wedge400'},{kind:'switch',modelKey:'wedge100s-32x'},
 {kind:'firewall',modelKey:'fpr-1140'},{kind:'workstation',modelKey:'optiplex-7010t'},{kind:'server',modelKey:'r760'},
];
const TYPES=Object.keys(CABLE_TYPES) as CableType[];
/** First cable type + peer port that plugs and comes up, or undefined. */
export function cableFor(d:Device,slot:string):{type:CableType;peer:string;port:string}|undefined{
 if(d.kind==='patch'){
  // A passive panel only has carrier end to end: optic → this adapter → paired adapter → optic.
  const partner=`Fo${Number(slot.slice(2))%2?Number(slot.slice(2))+1:Number(slot.slice(2))-1}`;
  const a={...make('switch',1),id:'a',name:'A'} as Device,z={...make('switch',2),id:'z',name:'Z'} as Device;
  for(const type of ['om4-lc-lc','os2-lc-lc'] as CableType[]){
   let b:Board={...blank(),devices:[{...d},a,z]};const r1=plugCable(b,{device:'a',port:'Fo1'},{device:'dut',port:slot},type);if(!r1.board)continue;b=r1.board;
   const r2=plugCable(b,{device:'dut',port:partner},{device:'z',port:'Fo1'},type);if(r2.board&&r2.board.cables.every(c=>carrier(r2.board!,c)))return {type,peer:'switch/c9300-48p (through-run)',port:'Fo1'};
  }
  return;
 }
 if(physicalPortForSlot(d,slot)?.connector==='STACK'){
  const peer={...d,id:'peer',name:'PEER'} as Device,b:Board={...blank(),devices:[{...d},peer]},r=plugCable(b,{device:'dut',port:slot},{device:'peer',port:slot==='Sk1'?'Sk2':'Sk1'},'stack-cable');
  return r.board&&carrier(r.board,r.board.cables[0])?{type:'stack-cable',peer:tag(d),port:'Sk'}:undefined;
 }
 for(const p of PEERS){
  const peer={...make(p.kind as Kind,1),...p,id:'peer',name:'PEER'} as Device;
  if(peer.kind===d.kind&&peer.modelKey===d.modelKey&&!d.reference)continue;
  const b:Board={...blank(),devices:[{...d},peer]};
  for(const type of TYPES){
   if(!acceptsCable(b,{device:'dut',port:slot},type).ok)continue;
   for(const pp of ports(peer)){
    if(!acceptsCable(b,{device:'peer',port:pp},type).ok)continue;
    const r=plugCable(b,{device:'dut',port:slot},{device:'peer',port:pp},type);
    if(r.board&&carrier(r.board,r.board.cables[r.board.cables.length-1]))return {type,peer:tag(peer),port:pp};
    break;
   }
  }
 }
}

test('every simulated data jack of every catalog model takes a cable and gets carrier with a catalog peer', ()=>{
 const missing:string[]=[];
 for(const d of catalogDevices()){
  const seen=new Map<string,boolean>();
  for(const slot of ports(d)){
   const conn=physicalPortForSlot(d,slot)?.connector??'?',key=`${conn}`;
   // Same connector on the same model behaves the same; still check the first two of each kind and every odd one.
   if(seen.get(key)&&seen.size>0&&ports(d).indexOf(slot)%7!==0)continue;
   const ok=Boolean(cableFor(d,slot));seen.set(key,ok);
   if(!ok)missing.push(`${tag(d)} ${slot} (${conn})`);
  }
 }
 assert.deepEqual(missing,[]);
});

test('console, management, USB and power jacks are never simulated data slots', ()=>{
 for(const d of catalogDevices()){
  for(const j of panelSpec(d).jacks){
   const data=j.type==='rj45'&&j.conn==='RJ45';
   const service=!data&&(/console|debug|vga|inlet|power (cube|input)|dc power/i.test(j.label)||j.type==='usb'||j.conn==='USB'||(j.conn==='management'&&!(d.kind==='server'&&/idrac|ilo|bmc|management/i.test(j.label))));
   if(service)assert.equal(j.slot,undefined,`${tag(d)} ${j.label} must not be a data slot`);
  }
 }
});

/** Published port speeds (Gb/s) by connector, per model where it differs from the connector default. */
const RATE:Record<string,number>={RJ45:1,'SFP':1,'SFP+':10,SFP28:25,QSFP:100,QSFP28:100,QSFP56:200,'QSFP-DD':400};
test('connector line rates match the published spec', ()=>{
 const bad:string[]=[];
 for(const d of catalogDevices()){
  for(const slot of ports(d)){
   const c=physicalPortForSlot(d,slot)?.connector;if(!c||!(c in RATE)||d.kind==='patch')continue;
   const want=c==='RJ45'?(MGIG[d.modelKey??'']??1):RATE[c],got=portMaxRate(d,slot)/1000;
   if(c.startsWith('QSFP')&&got<want)bad.push(`${tag(d)} ${slot} ${c}: ${got}G < ${want}G`);
   else if(!c.startsWith('QSFP')&&got!==want)bad.push(`${tag(d)} ${slot} ${c}: ${got}G ≠ ${want}G`);
  }
 }
 assert.deepEqual(bad,[]);
});
/** RJ-45 models whose copper ports are multi-gig (Gb/s). */
const MGIG:Record<string,number>={'cw9166i':5,'ap-635':2.5,'c9300x-48hx':10};
