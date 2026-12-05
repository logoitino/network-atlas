import {at,medium,ports,type Board,type Cable,type Device,type Endpoint} from './board.ts';
import type {OpticKind} from './hardware.ts';
import {endpointConnectorText,physicalPortForSlot,portSupportsSfp28Dac,type PhysicalPort} from './physicalPorts.ts';

// `media` is the v1 slot lane. A DAC goes in a transceiver (Fo) slot but is copper.
export const CABLE_TYPES={
 'cat6-ethernet':{label:'Cat6 Ethernet',media:'copper',material:'copper',connector:'RJ-45 to RJ-45',category:'Copper'},
 'cat6a-ethernet':{label:'Cat6A Ethernet',media:'copper',material:'copper',connector:'RJ-45 to RJ-45',category:'Copper'},
 'om4-lc-lc':{label:'OM4 multimode duplex',media:'fiber',material:'fiber',connector:'LC-LC',category:'Fiber'},
 'os2-lc-lc':{label:'OS2 single-mode duplex',media:'fiber',material:'fiber',connector:'LC-LC',category:'Fiber'},
 'sfp28-dac':{label:'SFP28 passive DAC twinax',media:'fiber',material:'copper',connector:'SFP28 to SFP28',category:'Direct attach'},
} as const satisfies Record<string,{label:string;media:Cable['media'];material:Cable['media'];connector:string;category:string}>;
export type CableType=keyof typeof CABLE_TYPES;
type FiberType='om4-lc-lc'|'os2-lc-lc';
const cableTypes=Object.keys(CABLE_TYPES) as CableType[];
export const cableTypeIsValid=(v:unknown):v is CableType=>typeof v==='string'&&Object.hasOwn(CABLE_TYPES,v);
export const cableLabel=(c:Pick<Cable,'type'|'media'>):string=>c.type?CABLE_TYPES[c.type].label:c.media==='fiber'?'Fiber cable':'Copper cable';
export const cableMaterial=(c:Pick<Cable,'type'|'media'>):Cable['media']=>c.type?CABLE_TYPES[c.type].material:c.media;
export const portOptic=(d:Device,port:string):OpticKind=>d.optics?.[port]??'SR';

const same=(a:Endpoint,b:Endpoint)=>a.device===b.device&&a.port===b.port;
const installedAt=(b:Board,e:Endpoint)=>b.cables.find(c=>same(c.a,e)||same(c.b,e));
const title=(d:Device,e:Endpoint)=>`${d.name} ${e.port}`;

function endpointProblem(b:Board,a:Endpoint,z:Endpoint):string{
 const x=at(b,a.device),y=at(b,z.device);
 return !x||!y||x.id===y.id||!ports(x).includes(a.port)||!ports(y).includes(z.port)?'Choose valid ports on two different devices.':'';
}
function takenProblem(b:Board,a:Endpoint,z:Endpoint):string{
 return installedAt(b,a)||installedAt(b,z)?'One of these ports already has a cable.':'';
}
function laneProblem(a:Endpoint,z:Endpoint,media:Cable['media']):string{
 return medium(a.port)!==media||medium(z.port)!==media?'Cable medium must match both simulator slot lanes.':'';
}
/** Only the v1 save shape: model or optic changes may leave these endpoints incompatible at runtime. */
export function cableIssue(b:Board,a:Endpoint,z:Endpoint,media:Cable['media']):string{
 return endpointProblem(b,a,z)||laneProblem(a,z,media)||takenProblem(b,a,z);
}

function dacProblem(d:Device,e:Endpoint):string{
 if(!portSupportsSfp28Dac(d,e.port))return `SFP28 DAC requires two 25 Gb/s SFP28-capable slots; ${title(d,e)} is ${endpointConnectorText(d,e.port)}.`;
 const optic=portOptic(d,e.port);
 return optic==='DAC'?'':`${title(d,e)} has ${optic==='empty'?'an empty cage':`${optic} selected`}. Select DAC at both ends; the integrated twinax plugs take the place of optical modules.`;
}

function fiberEndpointProblem(d:Device,e:Endpoint,type:FiberType):string{
 const p=physicalPortForSlot(d,e.port);
 if(p?.connector==='LC')return '';
 if(!p?.opticalRates?.length)return `${CABLE_TYPES[type].label} needs duplex LC at a patch panel or supported SR/LR module; ${title(d,e)} is ${endpointConnectorText(d,e.port)}.`;
 const required=type==='om4-lc-lc'?'SR':'LR',optic=portOptic(d,e.port);
 if(optic==='empty')return `${title(d,e)} has an empty ${p.connector} cage. Install ${required} for ${CABLE_TYPES[type].label}.`;
 if(optic==='DAC')return `${title(d,e)} is set to DAC (copper twinax); it cannot carry LC fiber. Install ${required} for ${CABLE_TYPES[type].label}.`;
 if(optic!==required)return `Optical mismatch: ${title(d,e)} is set to ${optic}; ${CABLE_TYPES[type].label} requires ${required}. Install matching optics and use OM4 with SR or OS2 with LR.`;
 return '';
}

type FiberRun={segments:Cable[];active:Endpoint[];open:Endpoint[];loop:boolean};
/** The lab's two LC slots are the two sides of one passive through-run, not a switch. */
function fiberRun(b:Board,c:Cable):FiberRun{
 const result:FiberRun={segments:[c],active:[],open:[],loop:false};
 const visited=new Set([c.id]);
 for(let end of [c.a,c.b]){
  for(;;){
   const d=at(b,end.device);
   if(d?.kind!=='patch'){result.active.push(end);break;}
   const other=ports(d).find(p=>p!==end.port);
   if(!other){result.open.push(end);break;}
   const nextEnd={device:d.id,port:other},next=installedAt(b,nextEnd);
   if(!next){result.open.push(nextEnd);break;}
   if(visited.has(next.id)){result.loop=true;return result;}
   visited.add(next.id);
   result.segments.push(next);
   end=same(next.a,nextEnd)?next.b:next.a;
  }
 }
 return result;
}

type CableCheck={problem:string;ends:Endpoint[];material:Cable['media']};
/** Plug/fiber-family checks for placement and for installed cables; no occupancy or power checks here. */
export function inspectCableCompatibility(b:Board,c:Cable,allowOpen=false):CableCheck{
 const ends=[c.a,c.b],material=cableMaterial(c);
 const result=(problem:string,active=ends,actualMaterial=material):CableCheck=>({problem,ends:active,material:actualMaterial});
 const invalid=endpointProblem(b,c.a,c.b)||laneProblem(c.a,c.b,c.media);
 if(invalid)return result(invalid);
 const [x,y]=ends.map(e=>at(b,e.device)!);
 if(c.type&&CABLE_TYPES[c.type].media!==c.media)return result('Cable slot lane does not match the named cable type.');
 if(c.media==='copper'){
  if(!c.type)return result(''); // Historical copper aliases deliberately stay virtual on old boards.
  for(const [d,e] of [[x,c.a],[y,c.b]] as const){
   if(physicalPortForSlot(d,e.port)?.connector!=='RJ45')return result(`Port types do not mate: Cat6/Cat6A requires an RJ-45 Ethernet data jack; ${title(d,e)} is ${endpointConnectorText(d,e.port)}.`);
  }
  return result('');
 }
 if(c.type==='sfp28-dac')return result(dacProblem(x,c.a)||dacProblem(y,c.b));

 const run=fiberRun(b,c);
 const typed=run.segments.find(s=>s.type)?.type;
 if(typed){
  if(typed!=='om4-lc-lc'&&typed!=='os2-lc-lc')return result('Passive LC patch panels carry only fiber; DAC is a direct copper twinax connection.');
  for(const segment of run.segments){
   if(segment.media!=='fiber'||(segment.type&&segment.type!==typed))return result(`Fiber family mismatch across passive LC run: ${cableLabel(segment)} cannot continue ${CABLE_TYPES[typed].label}. Use one fiber family from end to end.`);
  }
  if(run.loop)return result('Passive LC patch loop has no active optical endpoints.');
  const profiles:NonNullable<PhysicalPort['opticalRates']>[]=[];
  for(const e of run.active){
   const d=at(b,e.device);
   if(!d)return result('Disconnected endpoint in the passive LC run.');
   const problem=fiberEndpointProblem(d,e,typed);
   if(problem)return result(problem);
   profiles.push(physicalPortForSlot(d,e.port)?.opticalRates??[]);
  }
  if(profiles.length===2&&!profiles[0].some(rate=>profiles[1].includes(rate)))return result(`Optical line-rate mismatch (${profiles[0].join('/')} vs ${profiles[1].join('/')} Gb/s): use matching rates at both ends.`);
  if(!allowOpen&&run.open.length){const e=run.open[0];return result(`Passive LC run is open at ${title(at(b,e.device)!,e)}; connect it through to a matching active optic.`);}
  return result('',run.active);
 }

 // Type-less saves and challenge scenarios retain their historical optical slots and per-segment
 // carrier. The path evaluator still checks wavelength across purely legacy passive runs.
 if(run.segments.length>1||x.kind==='patch'||y.kind==='patch'){
  if(run.active.some(e=>{const d=at(b,e.device);return d&&portOptic(d,e.port)==='DAC';}))return result('Passive LC patch panels do not carry copper DAC twinax. Use SR/OM4 or LR/OS2 fiber.');
 }
 const local=[[x,c.a],[y,c.b]] as const;
 for(const [d,e] of local){
  if(d.kind!=='patch'&&portOptic(d,e.port)==='empty')return result(`${title(d,e)} has no carrier (empty SFP cage — install an optic).`);
 }
 if(x.kind!=='patch'&&y.kind!=='patch'){
  const ox=portOptic(x,c.a.port),oy=portOptic(y,c.b.port);
  if(ox!==oy)return result(`Optical mismatch (no carrier): ${title(x,c.a)} (${ox}) cannot link with ${title(y,c.b)} (${oy}).`);
  if(ox==='DAC')return result(dacProblem(x,c.a)||dacProblem(y,c.b),ends,'copper');
 }
 return result('');
}

function namedPairProblem(b:Board,a:Endpoint,z:Endpoint,type:CableType):string{
 const media=CABLE_TYPES[type].media;
 if(laneProblem(a,z,media)){
  const x=at(b,a.device)!,y=at(b,z.device)!;
  return `Port types do not mate for ${CABLE_TYPES[type].label}: ${title(x,a)} (${endpointConnectorText(x,a.port)}) ↔ ${title(y,z)} (${endpointConnectorText(y,z.port)}).`;
 }
 // Empty id is reserved for this preview; every admitted board cable has a nonempty id.
 return inspectCableCompatibility(b,{id:'',a,b:z,media,type},true).problem;
}
export function cableTypesForPair(b:Board,a:Endpoint,z:Endpoint):CableType[]{
 if(endpointProblem(b,a,z)||takenProblem(b,a,z))return [];
 return cableTypes.filter(type=>!namedPairProblem(b,a,z,type));
}
export function cableTypeProblem(b:Board,a:Endpoint,z:Endpoint,type:CableType):string{
 return endpointProblem(b,a,z)||takenProblem(b,a,z)||(!cableTypeIsValid(type)?'Choose a known cable type.':namedPairProblem(b,a,z,type));
}
/** A present-day compatibility error (including incomplete named LC runs), or an empty string. */
export function cableCompatibilityProblem(b:Board,c:Cable):string{
 return inspectCableCompatibility(b,c).problem;
}
