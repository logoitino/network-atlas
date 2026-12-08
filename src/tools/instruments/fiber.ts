/* Fibre instruments: light source + power meter (Tier 1 OLTS, TIA-568.3-D / TIA-526-14-C one-cord reference), optical power
   meter on a live port, visual fault locator (650 nm) and OTDR (Tier 2) trace with an event table. */
import {at,type Board,type Cable,type Endpoint} from '../../board.ts';
import {portDisplayName} from '../../portNames.ts';
import {CABLE_TYPES} from '../../cabling.ts';
import {portStat} from '../../portTelemetry.ts';
import {linkBudget} from '../../path/budget.ts';
import {traceRun,hopName,frac,r1,r2,isDirtyEnd,damageOf,SIMULATED,type Run} from './common.ts';

export type FibreKind='mm'|'sm';
export const fibreKindOf=(c:Cable):FibreKind|undefined=>{const t=String(c.type??'');if(c.media!=='fiber'||/dac|aec/.test(t))return;if(/aoc/.test(t))return;return /os2/.test(t)?'sm':'mm';};
export const WAVELENGTHS:Record<FibreKind,number[]>={mm:[850,1300],sm:[1310,1550]};
/** TIA-568.3-D maximum cable attenuation (dB/km) for the loss allowance; typical installed values for the measured reading. */
const ALLOW_DB_KM:Record<number,number>={850:3.0,1300:1.5,1310:0.5,1550:0.5};
const TYP_DB_KM:Record<number,number>={850:2.4,1300:0.7,1310:0.34,1550:0.21};
const OSP_ALLOW=0.5;
/** Mated pair: 0.75 dB allowance (TIA-568.3-D); typical low-loss pair ≈ 0.2–0.35 dB. Splice 0.3 dB allowance, ≈ 0.05 typical. */
export const PAIR_ALLOW_DB=0.75,SPLICE_ALLOW_DB=0.3;
const BEND_DB:Record<number,number>={850:1.6,1300:1.2,1310:0.6,1550:1.9}; // macrobend loss rises with wavelength on SM

type Event={distanceM:number;kind:'launch'|'connector'|'splice'|'bend'|'break'|'dirty'|'end';lossDb:number;reflectanceDb?:number;where:string};
/** Physical events along a fibre run at a wavelength: end connectors, panel mated pairs, OSP splices, bends, breaks, dirt. */
function runEvents(b:Board,run:Run,nm:number):{events:Event[];lengthM:number}{
 const ev:Event[]=[];let x=0;
 const pairLoss=(s:string)=>r2(.18+frac(s)*.17);
 const end0=run.ends[0];if(end0)ev.push({distanceM:0,kind:'connector',lossDb:r2(pairLoss(end0.device.id+end0.port)+(isDirtyEnd(end0.device,end0.port)?.75:0)),reflectanceDb:-52,where:hopName(end0)});
 run.segments.forEach((c,i)=>{const L=run.segLengthM[i],dm=damageOf(c);
  if(/osp/.test(String(c.type))){for(let s=2000;s<L;s+=2000)ev.push({distanceM:r1(x+s),kind:'splice',lossDb:r2(.03+frac(c.id+s)*.06),where:`fusion splice (${CABLE_TYPES[c.type!].label})`});}
  if(dm?.bend)ev.push({distanceM:r1(x+(dm.atM??L*.55)),kind:'bend',lossDb:BEND_DB[nm]??1.2,where:`macrobend on ${c.label??'this cable'} (tighter than the minimum bend radius)`});
  if(dm?.break||(dm?.lossDb??0)>=20)ev.push({distanceM:r1(x+(dm?.atM??L*.4)),kind:'break',lossDb:40,reflectanceDb:-14,where:'fibre break'});
  else if(dm?.lossDb)ev.push({distanceM:r1(x+(dm.atM??L*.5)),kind:'bend',lossDb:dm.lossDb,where:'damaged fibre (crush / stress)'});
  x+=L;const p=run.panels[i];if(p&&i<run.segments.length-1){const dirty=isDirtyEnd(p.device,p.inPort)||isDirtyEnd(p.device,p.outPort);ev.push({distanceM:r1(x),kind:dirty?'dirty':'connector',lossDb:r2(pairLoss(p.device.id+p.inPort)+(dirty?.75:0)),reflectanceDb:dirty?-35:-50,where:`${p.device.name} ${portDisplayName(p.device,p.inPort)}/${portDisplayName(p.device,p.outPort)} adapter`});}});
 const endN=run.ends[1];if(endN)ev.push({distanceM:r1(x),kind:'end',lossDb:r2(pairLoss(endN.device.id+endN.port)+(isDirtyEnd(endN.device,endN.port)?.75:0)),reflectanceDb:-48,where:hopName(endN)});
 return {events:ev.sort((a,b)=>a.distanceM-b.distanceM),lengthM:x};
}

// ───────────────────────────────────────── light source + power meter (Tier 1)
export type OltsResult={wavelengthNm:number;lengthM:number;lossDb:number;allowedDb:number;marginDb:number;pass:boolean;pairs:number;splices:number;app?:{standard:string;budgetDb:number;pass:boolean};items:{label:string;db:number}[];notes:string[];simulated:string;run?:Run};
/** Tier 1 loss test (one-cord reference): measured end-to-end loss vs the TIA-568.3-D allowance at one wavelength. */
export function oltsTest(b:Board,cableId:string,nm?:number):OltsResult|undefined{
 const run=traceRun(b,cableId);const c=b.cables.find(x=>x.id===cableId);if(!run||!c)return;const kind=fibreKindOf(c);if(!kind)return;
 const w=nm??WAVELENGTHS[kind][0],{events,lengthM}=runEvents(b,run,w);
 const brk=events.some(e=>e.kind==='break'),osp=run.segments.some(s=>/osp/.test(String(s.type)));
 const pairs=events.filter(e=>e.kind==='connector'||e.kind==='dirty'||e.kind==='end').length,splices=events.filter(e=>e.kind==='splice').length,km=lengthM/1000;
 const fibreDb=r2(km*(TYP_DB_KM[w]??.4)),items=[{label:`Fibre ${r1(lengthM)} m @ ${w} nm`,db:fibreDb},...events.filter(e=>e.kind!=='launch').map(e=>({label:`${e.kind} — ${e.where}`,db:e.lossDb}))];
 const loss=brk?60:r2(items.reduce((s,i)=>s+i.db,0));
 const allowed=r2(km*(osp&&kind==='sm'?OSP_ALLOW:ALLOW_DB_KM[w]??1)+pairs*PAIR_ALLOW_DB+splices*SPLICE_ALLOW_DB);
 let app:OltsResult['app'];try{const lb=linkBudget(b,c);if(lb.optical)app={standard:lb.optical.standard,budgetDb:lb.optical.budgetDb,pass:loss<=lb.optical.budgetDb};}catch{app=undefined;}
 const notes=[`Allowance: ${km.toFixed(3)} km × ${osp&&kind==='sm'?OSP_ALLOW:ALLOW_DB_KM[w]} dB/km + ${pairs} mated pair${pairs!==1?'s':''} × 0.75 dB${splices?` + ${splices} splice${splices>1?'s':''} × 0.3 dB`:''} (TIA-568.3-D).`,'One-cord reference method (TIA-526-14-C Method B): both end connections are inside the reading.'];
 if(brk)notes.push('No light at the meter: the fibre is broken — locate it with the VFL or OTDR.');
 if(events.some(e=>e.kind==='dirty'))notes.push('A dirty end face adds ≈ 0.75 dB per mated pair: inspect with a scope (IEC 61300-3-35) and clean.');
 if(kind==='sm'&&events.some(e=>e.kind==='bend'))notes.push('Loss at 1550 nm well above 1310 nm points to a macrobend.');
 return {wavelengthNm:w,lengthM:r1(lengthM),lossDb:loss,allowedDb:allowed,marginDb:r2(allowed-loss),pass:!brk&&loss<=allowed,pairs,splices,...(app?{app}:{}),items,notes,simulated:SIMULATED,run};
}
/** Optical power meter on a live port: what the far optic launches minus the run loss (from the port's DOM model). */
export function powerMeter(b:Board,e:Endpoint):{dbm:number;status:string;wavelengthNm?:number;note:string;simulated:string}{
 const d=at(b,e.device);if(!d)return {dbm:-40,status:'no device',note:'Pick a port.',simulated:SIMULATED};
 const st=portStat(b,d,e.port);
 if(!st.dom)return {dbm:-40,status:'no light',note:st.cable?'This port has no optical transceiver (copper, DAC or an empty cage).':'Nothing is plugged into this port.',simulated:SIMULATED};
 const rx=st.dom.rx;return {dbm:rx,status:rx<=-30?'no light (LOS)':rx<st.dom.lowAlarm?'below low alarm':rx<st.dom.lowWarn?'below low warning':'within receiver range',wavelengthNm:st.dom.wavelength,note:`Rx ${rx} dBm; module thresholds: low warn ${st.dom.lowWarn} dBm, low alarm ${st.dom.lowAlarm} dBm.`,simulated:SIMULATED};
}

// ───────────────────────────────────────── visual fault locator (650 nm)
export type VflResult={glows:{where:string;kind:'break'|'bend'|'dirty connector'}[];exitsFarEnd:boolean;reachM:number;note:string;simulated:string};
/** Red laser into one end: light escapes at breaks, tight bends and dirty/cracked connectors; reaches a few km. */
export function vflInspect(b:Board,cableId:string):VflResult|undefined{
 const run=traceRun(b,cableId);const c=b.cables.find(x=>x.id===cableId);if(!run||!c||!fibreKindOf(c))return;
 const {events,lengthM}=runEvents(b,run,650),reach=5000;
 const glows=events.filter(e=>e.kind==='break'||e.kind==='bend'||e.kind==='dirty'||((e.kind==='connector'||e.kind==='end')&&e.lossDb>.9)).filter(e=>e.distanceM<=reach).map(e=>({where:`${e.where} (${e.distanceM} m)`,kind:e.kind==='break'?'break' as const:e.kind==='bend'?'bend' as const:'dirty connector' as const}));
 const brk=events.find(e=>e.kind==='break'),exits=!brk&&lengthM<=reach;
 return {glows,exitsFarEnd:exits,reachM:reach,note:brk?`Bright red glow at the break ≈ ${brk.distanceM} m; no light at the far end.`:lengthM>reach?`The run is ${r1(lengthM)} m: a VFL fades after ≈ 5 km — use an OTDR.`:glows.length?'Light escapes where the fibre is stressed or a connector is dirty; it still exits the far end.':'Clean run: the red light only shows at the far connector (also confirms which strand / polarity).',simulated:SIMULATED};
}

// ───────────────────────────────────────── OTDR (Tier 2)
export type OtdrResult={wavelengthNm:number;launchM:number;receiveM:number;lengthM:number;totalLossDb:number;events:{distanceM:number;kind:string;lossDb:number;reflectanceDb?:number;where:string;pass:boolean}[];trace:[number,number][];deadZoneM:number;notes:string[];simulated:string};
/** OTDR trace with launch and receive cords: backscatter slope = fibre attenuation, steps at splices/bends, reflective spikes at
    connectors and breaks; event pass thresholds per TIA-568.3-D (pair ≤ 0.75 dB, splice ≤ 0.3 dB, reflectance ≤ −35 dB MM / −40 dB SM UPC). */
export function otdrTrace(b:Board,cableId:string,o:{nm?:number;launchM?:number;receiveM?:number}={}):OtdrResult|undefined{
 const run=traceRun(b,cableId);const c=b.cables.find(x=>x.id===cableId);if(!run||!c)return;const kind=fibreKindOf(c);if(!kind)return;
 const w=o.nm??WAVELENGTHS[kind][0],launch=o.launchM??(kind==='mm'?150:300),recv=o.receiveM??launch,att=(TYP_DB_KM[w]??.4)/1000;
 const {events,lengthM}=runEvents(b,run,w),brk=events.find(e=>e.kind==='break');
 const evs=events.map(e=>({...e,distanceM:r1(e.distanceM+launch),pass:e.kind==='break'?false:e.kind==='splice'?e.lossDb<=SPLICE_ALLOW_DB:e.kind==='bend'?false:e.lossDb<=PAIR_ALLOW_DB&&(e.reflectanceDb??-60)<=(kind==='mm'?-35:-40)}));
 // trace: level (dB) vs distance with a 0.5 m step near events; noise floor after the end / break
 const trace:[number,number][]=[];let lvl=0,xPrev=0;const endAt=brk?brk.distanceM+launch:lengthM+launch+recv;
 const pts=[...evs.map(e=>e.distanceM),endAt].sort((a,b)=>a-b);
 for(const xe of pts){const steps=Math.max(2,Math.min(40,Math.round((xe-xPrev)/Math.max(1,(xe-xPrev)/20))));for(let k=1;k<=steps;k++){const xx=xPrev+(xe-xPrev)*k/steps;trace.push([r1(xx),r2(lvl-(xx-xPrev)*att)]);}lvl-=(xe-xPrev)*att;
  const e=evs.find(v=>v.distanceM===xe);if(e){if(e.reflectanceDb!==undefined)trace.push([r1(xe+.2),r2(lvl+Math.max(1,(e.reflectanceDb+70)/8))]);lvl-=e.lossDb;trace.push([r1(xe+.6),r2(lvl)]);}xPrev=xe;}
 trace.push([r1(endAt+5),-35]);
 const notes=[`Launch cord ${launch} m and receive cord ${recv} m hide the dead zones so the first and last connectors can be measured.`];
 if(brk)notes.push(`Break at ${r1(brk.distanceM+launch-launch)} m into the run (${r1(brk.distanceM+launch)} m on the trace): reflective end, noise floor after it.`);
 if(evs.some(e=>e.kind==='bend'))notes.push('Non-reflective loss step = bend or stress; compare 1310 and 1550 nm (bends lose more at 1550).');
 if(evs.some(e=>e.kind==='dirty'))notes.push('High reflectance and loss at a connector: dirty or damaged end face — inspect and clean.');
 return {wavelengthNm:w,launchM:launch,receiveM:recv,lengthM:r1(lengthM),totalLossDb:brk?60:r2(lengthM*att+events.reduce((s,e)=>s+e.lossDb,0)),events:evs,trace,deadZoneM:kind==='mm'?1:.8,notes,simulated:SIMULATED};
}
