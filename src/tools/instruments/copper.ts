/* Copper instruments: crimp / punch-down tool, wiremap, cable certifier (TIA-568.2-D) and tone & probe. */
import {at,type Board,type Cable,type Endpoint,type WireEnd} from '../../board.ts';
import {portDisplayName,portTitle} from '../../portNames.ts';
import {copperCategory,type CopperCat} from '../../linkRate.ts';
import {traceRun,hopName,frac,r1,SIMULATED,type Run} from './common.ts';

export {PAIR_PINS,PAIR_COLOUR,wireEndOf,wiremapOf,wiringProblem,type Wiremap,type WiremapPin,type WiremapFault} from './wiremap.ts';
import {wireEndOf,wiremapOf,type Wiremap} from './wiremap.ts';

/** Wiremap of a whole run (cords + permanent link through panels): every termination along the way. */
export function runWiremap(b:Board,cableId:string):Wiremap|undefined{
 const run=traceRun(b,cableId);if(!run)return;
 const ends:WireEnd[]=[];for(const c of run.segments){ends.push(wireEndOf(c,'a'),wireEndOf(c,'b'));}
 // Every pair of terminations on one segment counts; through a panel the punch-down follows the cord's own scheme, so only
 // the per-segment A/B parity and faults matter.
 return wiremapOf(ends);
}
// ───────────────────────────────────────── crimp / punch-down tool
export type CrimpMistake='none'|'split'|'reversed'|'open'|'short'|'untwisted';
/** Terminate one end of a twisted-pair cable (RJ-45 crimp on a cord, or 110/Krone punch-down on a jack/panel). */
export function terminate(b:Board,cableId:string,end:'a'|'b',o:{scheme:'T568A'|'T568B';mistake?:CrimpMistake;pair?:1|2|3|4;untwistMm?:number}):{board?:Board;reason:string;wiremap?:Wiremap}{
 const c=b.cables.find(x=>x.id===cableId);if(!c)return {reason:'Cable not found.'};
 if(!copperCategory(c.type,c.media))return {reason:'Only twisted-pair copper is crimped or punched down; fibre is fusion-spliced or field-terminated.'};
 const m=o.mistake??'none',pair=o.pair??(m==='split'?3:m==='reversed'?2:m==='open'?4:m==='short'?1:undefined);
 const w:WireEnd={scheme:o.scheme,...(m!=='none'&&m!=='untwisted'?{fault:m,pair}:{}),...(m==='untwisted'?{untwistMm:o.untwistMm??25}:o.untwistMm?{untwistMm:o.untwistMm}:{})};
 const next:Cable={...c,wiring:{...c.wiring,[end]:w}};
 const board={...b,cables:b.cables.map(x=>x.id===c.id?next:x)},map=wiremapOf([wireEndOf(next,'a'),wireEndOf(next,'b')]);
 const d=at(b,(end==='a'?c.a:c.b).device);
 return {board,wiremap:map,reason:`${d?.kind==='patch'?'Punched down':'Crimped'} ${o.scheme} at ${d?.name??'?'} — ${map.summary}.`};
}

// ───────────────────────────────────────── certifier (TIA-568.2-D)
export type CertLimit='permanent'|'channel';
/** Worst-case limits at the category's top frequency (TIA-568.2-D): insertion loss, NEXT, return loss (dB), max length. */
export const TIA_LIMITS:Record<CopperCat,{mhz:number;channel:{il:number;next:number;rl:number};permanent:{il:number;next:number;rl:number}}>={
 cat5e:{mhz:100,channel:{il:24.0,next:30.1,rl:10.0},permanent:{il:21.0,next:32.3,rl:12.0}},
 cat6:{mhz:250,channel:{il:35.9,next:33.1,rl:8.0},permanent:{il:31.1,next:35.3,rl:10.0}},
 cat6a:{mhz:500,channel:{il:49.3,next:26.1,rl:6.0},permanent:{il:43.1,next:26.7,rl:8.0}},
 cat8:{mhz:2000,channel:{il:61.3,next:16.0,rl:3.0},permanent:{il:58.1,next:16.6,rl:3.5}},
};
const MAXLEN:Record<CertLimit,number>={permanent:90,channel:100};
const CAT_RANK:Record<CopperCat,number>={cat5e:0,cat6:1,cat6a:2,cat8:3};
export type CertTest={name:string;measured:string;limit:string;marginDb?:number;pass:boolean;marginal?:boolean;note?:string};
export type CertResult={standard:string;cable:string;lengthM:number;verdict:'PASS'|'PASS*'|'FAIL*'|'FAIL';wiremap:Wiremap;tests:CertTest[];notes:string[];simulated:string;run?:Run};
/** Certify a copper run against a TIA-568.2-D limit (default: the cable's own category, permanent link when the run crosses a
    panel, else channel). Insertion loss scales with length; NEXT/RL margins are stable per cable and fall with termination faults. */
export function certifyCopper(b:Board,cableId:string,o:{limit?:CertLimit;category?:CopperCat}={}):CertResult|undefined{
 const run=traceRun(b,cableId);const c=b.cables.find(x=>x.id===cableId);if(!run||!c)return;
 const cat=copperCategory(c.type,c.media);if(!cat)return;
 const testCat=o.category??cat,limit=o.limit??(run.panels.length?'permanent':'channel'),L=TIA_LIMITS[testCat][limit];
 // permanent link = the fixed cable between panel/outlet only (cords excluded): the longest segment between two panels
 const len=limit==='permanent'&&run.panels.length?Math.max(...run.segLengthM):run.lengthM;
 const wm=runWiremap(b,cableId)!;const seed=frac(cableId),under=CAT_RANK[cat]<CAT_RANK[testCat];
 const ends=run.segments.flatMap(s=>[s.wiring?.a,s.wiring?.b]).filter(Boolean) as WireEnd[];
 const split=wm.faults.some(f=>f.kind==='split'),untw=Math.max(0,...ends.map(e=>e.untwistMm??0));
 const ilMeas=r1(L.il*(len/MAXLEN[limit])*(.9+seed*.06)*(under?1.35:1)+(limit==='channel'?.4:.2));
 const nextMarg=r1((2.2+seed*5.5)-(split?17.5:0)-(untw>13?Math.min(8,(untw-13)*.35+2):0)-(under?11:0));
 const rlMarg=r1((1.6+frac(cableId+'rl')*4)-(untw>13?1.5:0)-(len>MAXLEN[limit]?1:0)-(under?5:0));
 const delay=Math.round(len*5.0+(limit==='channel'?8:4)),skew=Math.round(8+frac(cableId+'sk')*22);
 const t=(name:string,measured:string,lim:string,margin:number|undefined,pass:boolean,note?:string):CertTest=>({name,measured,limit:lim,...(margin!==undefined?{marginDb:margin}:{}),pass,...(pass&&margin!==undefined&&margin<1?{marginal:true}:!pass&&margin!==undefined&&margin>-1?{marginal:true}:{}),...(note?{note}:{})});
 const tests:CertTest[]=[
  t('Wiremap',wm.summary,'straight-through 1–8',undefined,wm.ok),
  t('Length',`${r1(len)} m (NVP 69 %)`,`≤ ${MAXLEN[limit]} m`,undefined,len<=MAXLEN[limit]),
  t('Propagation delay',`${delay} ns`,`≤ ${limit==='channel'?555:498} ns`,undefined,delay<=(limit==='channel'?555:498)),
  t('Delay skew',`${skew} ns`,`≤ ${limit==='channel'?50:44} ns`,undefined,skew<=(limit==='channel'?50:44)),
  t(`Insertion loss @ ${TIA_LIMITS[testCat].mhz} MHz`,`${ilMeas} dB`,`≤ ${L.il} dB`,r1(L.il-ilMeas),ilMeas<=L.il),
  t(`NEXT @ ${TIA_LIMITS[testCat].mhz} MHz (worst pair)`,`${r1(L.next+nextMarg)} dB`,`≥ ${L.next} dB`,nextMarg,nextMarg>=0,split?'Split pair: the two conductors on pins 3/6 are not twisted together, so near-end crosstalk is huge.':untw>13?`${untw} mm untwist at a termination.`:undefined),
  t(`Return loss @ ${TIA_LIMITS[testCat].mhz} MHz (worst pair)`,`${r1(L.rl+rlMarg)} dB`,`≥ ${L.rl} dB`,rlMarg,rlMarg>=0),
 ];
 const fail=tests.some(x=>!x.pass),marginal=tests.some(x=>x.marginal);
 const verdict:CertResult['verdict']=fail?(tests.filter(x=>!x.pass).every(x=>x.marginal)?'FAIL*':'FAIL'):marginal?'PASS*':'PASS';
 const notes=[`${testCat.toUpperCase().replace('CAT','Cat')} ${limit==='permanent'?'Permanent Link':'Channel'} limit (TIA-568.2-D).`,...(under?[`The installed cable is ${cat.replace('cat','Cat')}: tested to a higher category limit, it fails on bandwidth.`]:[]),...(verdict.endsWith('*')?['* = result within the tester accuracy band (TIA-1152-A); re-test or treat as marginal.']:[]),...(run.panels.length?[`Run crosses ${run.panels.map(p=>p.device.name).join(', ')}.`]:[])];
 return {standard:`TIA-568.2-D ${testCat.replace('cat','Cat').replace('Cat6a','Cat6A')} ${limit==='permanent'?'Perm. Link':'Channel'}`,cable:`${run.ends.map(hopName).join(' ↔ ')}`,lengthM:r1(len),verdict,wiremap:wm,tests,notes,simulated:SIMULATED,run};
}

// ───────────────────────────────────────── tone & probe
export type ToneResult={found:boolean;source:string;farEnd?:string;path:string[];note:string;simulated:string};
/** Put the tone generator on a jack and follow the tone through every patch panel to the far end of the copper run. */
export function traceTone(b:Board,e:Endpoint):ToneResult{
 const d=at(b,e.device),src=d?portTitle(d,e.port):e.port;
 const c=b.cables.find(x=>(x.a.device===e.device&&x.a.port===e.port)||(x.b.device===e.device&&x.b.port===e.port));
 if(!c)return {found:false,source:src,path:[],note:'No cable on this jack: the probe hears nothing anywhere.',simulated:SIMULATED};
 if(!copperCategory(c.type,c.media))return {found:false,source:src,path:[],note:'A tone generator needs a copper pair; on fibre use a VFL (650 nm visible light) to identify the strand.',simulated:SIMULATED};
 const run=traceRun(b,c.id)!;const far=run.ends.find(h=>!(h.device.id===e.device&&h.port===e.port));
 const live=run.ends.length===2&&run.ends.every(h=>h.device.kind!=='patch'&&h.device.power);
 return {found:Boolean(far),source:src,...(far?{farEnd:hopName(far)}:{}),path:[...run.panels.map(p=>`${p.device.name} ${portDisplayName(p.device,p.inPort)} → ${portDisplayName(p.device,p.outPort)}`)],
  note:far?`Loud tone at ${hopName(far)}${run.panels.length?` after ${run.panels.length} patch panel${run.panels.length>1?'s':''}`:''}.${live?' Both ends are live Ethernet ports: an analogue tone is masked by link pulses — use a probe with a network-safe (digital) tone or unplug the far end.':''}`:'The tone stops at an open panel port: nothing is patched beyond it.',simulated:SIMULATED};
}
/** Probe one candidate jack: loud on the toned run, faint on its neighbours (crosstalk bleed), silent elsewhere. */
export function probeAt(b:Board,toned:Endpoint,candidate:Endpoint):'loud'|'faint'|'none'{
 const r=traceTone(b,toned);if(!r.found)return 'none';
 const c=b.cables.find(x=>(x.a.device===toned.device&&x.a.port===toned.port)||(x.b.device===toned.device&&x.b.port===toned.port))!;
 const run=traceRun(b,c.id)!;const on=(dev:string,p:string)=>run.ends.some(h=>h.device.id===dev&&h.port===p)||run.panels.some(x=>x.device.id===dev&&(x.inPort===p||x.outPort===p));
 if(on(candidate.device,candidate.port))return 'loud';
 const num=(p:string)=>Number(/(\d+)$/.exec(p)?.[1]??NaN);
 const near=[...run.ends.map(h=>({id:h.device.id,p:h.port})),...run.panels.flatMap(x=>[{id:x.device.id,p:x.inPort},{id:x.device.id,p:x.outPort}])].some(h=>h.id===candidate.device&&Math.abs(num(h.p)-num(candidate.port))<=2);
 return near?'faint':'none';
}
