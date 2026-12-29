/* The finish line (Ian, 2026-12-24: updates should reach "a perfected stage", so runs stop "fixing things that don't need fixing").
   docs/PERFECTED.json holds one entry per unit: signed off with every check passed, or the exact points still open. A signed-off unit is
   left alone until its own data changes (then it is checked again, not reworked) or a real problem is reported. */
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';
import {make,type Device} from '../src/board.ts';
import {ROTATION,groupForDate,type RotationSlot} from '../src/deviceRotation.ts';
import {EXERCISES} from '../src/exercises/index.ts';
import {EXAM_TRACKS,examItemsForTrack} from '../src/learn/examCenter.ts';
import {OPTIC_MODULES,OPTIC_TYPES} from '../src/opticsCatalog.ts';
import {MODULE_BAYS,MODULE_CARDS,panelSpec} from '../src/panels.ts';
import {applianceModels,references} from '../src/references.ts';
import {SPECS} from '../src/specs/index.ts';

/** What "perfected" means. Every point must pass; docs/DEVICE-ROTATION.md says how each is judged. */
export const CHECKS={
 device:['truth','faceplate','model3d','interaction','names','proof'],
 modules:['scope','facts','fit','works','old-saves','proof'],
 optics:['scope','facts','fit','works','proof'],
 exam:['blueprint','existing','coverage','original','situations','no-giveaway','blind-check','proof'],
 exercise:['story','truth','works','help','check-yourself','keyboard-phone','proof'],
 lessons:['truth','works','next-step','keyboard-phone','proof'],
 'new-track':['blueprint','coverage','original','situations','no-giveaway','blind-check','proof'],
 'exam-center':['timed','study','scoring','review','resume','keyboard-phone','proof'],
} as const;
export type UnitKind=keyof typeof CHECKS;
export type Entry={status:'perfected';date:string;commit:string;fingerprint:string;checker:string;checks:string[];/** limits accepted at sign-off, shown as approximate in the app */limits?:string[]}|{status:'open';date:string;open:string[]};
export type Ledger=Record<string,Entry>;
export type UnitState='perfected'|'changed'|'open'|'new';

export const LEDGER=new URL('../docs/PERFECTED.json',import.meta.url);
export const readLedger=():Ledger=>JSON.parse(readFileSync(LEDGER,'utf8')).units;
const writeLedger=(l:Ledger)=>writeFileSync(LEDGER,JSON.stringify({about:'Written by scripts/rotation.ts (sign, open). See docs/DEVICE-ROTATION.md, "Finish line".',units:Object.fromEntries(Object.entries(l).sort(([a],[b])=>a<b?-1:1))},null,1)+'\n');

/** The units one slot works on. */
export function unitsOf(s:RotationSlot):string[]{
 if(s.kind==='exam')return [s.track==='exam-center'?'exam-center:all':`exam:${s.track}`];
 if(s.kind==='learning')return [...s.units];
 // a module added on a module day is part of its host's unit
 if(s.kind==='modules')return [...s.hosts.map(h=>`modules:${h}`),...s.speedsG.map(g=>`optics:${g}`)];
 return s.devices.map(d=>`device:${d}`);
}
export const ALL_UNITS=():string[]=>ROTATION.flatMap(unitsOf);
export const unitKind=(u:string)=>u.split(':')[0] as UnitKind;

const EXAM_CENTER_FILES=['src/ui/ExamCenter.tsx','src/ui/ExamQuickCard.tsx','src/ui/SituationFigure.tsx','src/ui/exam-center.css','src/learn/examState.ts'];
const LESSON_FILES:Record<string,string[]>={'day-one':['src/learn/dayOne.ts'],builds:['src/learn/howtos.ts','src/learn/howto.ts'],'protocol-lab':['src/learn/protocolLab.ts'],academy:['src/learn/academy.ts'],drills:['src/learn/drills.ts'],arcade:['src/learn/memoryArcade.ts']};
/** What the learner is told about a device: spec, and both faces' ports and parts. Positions are left out, so a drawing tweak elsewhere reopens nothing. */
function deviceFacts(key:string):unknown{
 const kind=Object.entries(applianceModels).find(([,l])=>l.some(m=>m.key===key))?.[0] as Device['kind']|undefined,ref=Object.hasOwn(references,key);
 if(!kind&&!ref)return {spec:SPECS[key]};
 const d={...make(kind??'switch',0),...(ref?{modelKey:undefined,reference:key}:{modelKey:key})} as Device;
 const face=(side:'front'|'rear')=>{const p=panelSpec(d,{side});return {u:p.u,jacks:p.jacks.map(j=>[j.slot,j.label,j.conn]),parts:p.extras.map(e=>[e.kind,e.text,e.label])};};
 return {spec:SPECS[key],front:face('front'),rear:face('rear')};
}
export function fingerprint(unit:string):string{
 const [kind,id]=unit.split(':');let facts:unknown;
 if(kind==='device')facts=deviceFacts(id);
 else if(kind==='modules')facts=(MODULE_BAYS[id]??[]).map(b=>[b.bay,b.def,b.options.map(p=>[p,MODULE_CARDS[p],SPECS[p.toLowerCase()]])]);
 else if(kind==='optics')facts=Object.values(OPTIC_TYPES).filter(t=>t.speedG===Number(id)).map(t=>[t,OPTIC_MODULES.filter(m=>m.type===t.id)]);
 else if(kind==='exercise'){const e=EXERCISES.find(x=>x.id===id)!;facts=[e,e.setup()];}
 else if(kind==='lessons')facts=LESSON_FILES[id].map(f=>readFileSync(new URL(`../${f}`,import.meta.url),'utf8'));
 else if(kind==='new-track')facts=EXAM_TRACKS.filter(t=>t.id===('ccna-200-301-v2' as never)).map(t=>[t,examItemsForTrack(t.id)]);
 else if(kind==='exam')facts=[EXAM_TRACKS.find(t=>t.id===id),examItemsForTrack(id as never)];
 else facts=EXAM_CENTER_FILES.map(f=>readFileSync(new URL(`../${f}`,import.meta.url),'utf8'));
 return createHash('sha256').update(JSON.stringify(facts,(_,v)=>typeof v==='function'?String(v):v)).digest('hex').slice(0,16);
}
export function stateOf(unit:string,l:Ledger):UnitState{
 const e=l[unit];return !e?'new':e.status==='open'?'open':e.fingerprint===fingerprint(unit)?'perfected':'changed';
}
/** Today's slot, or the next one that still has work when today's is finished; undefined when everything is perfected. */
export function workFor(date:string,l:Ledger):{slot:RotationSlot;todo:string[];skipped:number}|undefined{
 const {index}=groupForDate(date);
 for(let i=0;i<ROTATION.length;i++){const slot=ROTATION[(index+i)%ROTATION.length],todo=unitsOf(slot).filter(u=>stateOf(u,l)!=='perfected');if(todo.length)return {slot,todo,skipped:i};}
}
export function sign(l:Ledger,unit:string,o:{date:string;commit:string;checker:string;checks:string[];limits?:string[]}):Ledger{
 if(!ALL_UNITS().includes(unit))throw new Error(`Unknown unit ${unit}`);
 const missing=CHECKS[unitKind(unit)].filter(c=>!o.checks.includes(c));
 if(missing.length)throw new Error(`${unit} is not perfected: ${missing.join(', ')} not passed. Record it with "open" instead.`);
 if(!/^[0-9a-f]{7,40}$/.test(o.commit)||!/\bGO\b/.test(o.checker)||/NO-GO/.test(o.checker))throw new Error('A sign-off needs the commit it was checked on and the independent checker\'s GO.');
 return {...l,[unit]:{status:'perfected',date:o.date,commit:o.commit,fingerprint:fingerprint(unit),checker:o.checker,checks:[...CHECKS[unitKind(unit)]],...(o.limits?.length?{limits:o.limits}:{})}};
}
export function reopen(l:Ledger,unit:string,date:string,open:string[]):Ledger{
 if(!ALL_UNITS().includes(unit))throw new Error(`Unknown unit ${unit}`);
 const names:readonly string[]=CHECKS[unitKind(unit)];
 // a named check and evidence: "could look nicer" is not an open point
 if(!open.length||open.some(x=>!names.includes(x.split(':')[0])||x.slice(x.indexOf(':')+1).trim().length<15||!x.includes(':')))throw new Error(`Give each open point as "<check>: what is wrong and how you know", with a check from: ${names.join(', ')}.`);
 return {...l,[unit]:{status:'open',date,open}};
}
export const save=writeLedger;
