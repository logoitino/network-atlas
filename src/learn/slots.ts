/* v40 homes for the learn agent's content — the UI owns where things appear, learn owns what they say.
   Learn registers at module load (e.g. in src/learn/dayone.ts: `registerDayOne(LESSONS)`), and the UI shows the entry
   points only once something is registered:
   - Day-one lessons → Learn ▸ "Day-one lessons", the ladder's rung 2, and the guide panel (each lesson is a How-to-style
     guide object run by GuidePanel2, or plain reading cards).
   - Why layer → "Why?" chips in the inspector (Configure) and the pinned / deep port card; `why(ctx)` returns the
     explanation for what the learner is looking at, or null (no chip).
   - Protocol Lab → Learn ▸ "Protocol Lab — which protocol and why?" opens it in the learning side panel. */
import {useSyncExternalStore,type ComponentType} from 'react';
import type {Board} from '../board';

export type DayOneLesson={id:string;title:string;summary:string;minutes?:number;
 /** a How-to-style guide object for GuidePanel2 (steps with targets / checks), when the lesson is hands-on */guide?:unknown;
 /** reading cards when the lesson is a short read (title + body, optional picture as an SVG/HTML string) */cards?:{title:string;body:string;art?:string}[]};
export type WhyCtx={board:Board;device?:string;port?:string;/** an inspector section / setting the learner is looking at, e.g. "vlan", "ospf", "stp" */topic?:string};
export type WhyEntry={title:string;why:string;/** OSI layer 1–7, shown as a tag */layer?:number;/** a follow-up the chip can start */more?:{label:string;topic:string}};
export type ProtocolLabProps={board:Board;onClose:()=>void;
 /** run a lesson / guide in the shared guide panel */onGuide?:(guide:unknown)=>void};

type Slots={dayOne:DayOneLesson[];why:((c:WhyCtx)=>WhyEntry|null)|null;protocolLab:ComponentType<ProtocolLabProps>|null;dayOneDone:string[]};
let slots:Slots={dayOne:[],why:null,protocolLab:null,dayOneDone:[]};
const subs=new Set<()=>void>();const emit=()=>{for(const f of subs)f();};
const DONE_KEY='atlas.dayone.done';
try{const d=JSON.parse(localStorage.getItem(DONE_KEY)??'[]');if(Array.isArray(d))slots={...slots,dayOneDone:d.filter(x=>typeof x==='string')};}catch{/* private mode / node */}

export function registerDayOne(lessons:DayOneLesson[]){slots={...slots,dayOne:lessons};emit();}
export function registerWhy(fn:(c:WhyCtx)=>WhyEntry|null){slots={...slots,why:fn};emit();}
export function registerProtocolLab(c:ComponentType<ProtocolLabProps>){slots={...slots,protocolLab:c};emit();}
/** Learn calls this when a day-one lesson is finished (the ladder's rung 2 completes when every lesson is). */
export function markDayOneDone(id:string){if(slots.dayOneDone.includes(id))return;slots={...slots,dayOneDone:[...slots.dayOneDone,id]};try{localStorage.setItem(DONE_KEY,JSON.stringify(slots.dayOneDone));}catch{/* */}emit();}
export const learnSlots=()=>slots;
export function useLearnSlots():Slots{return useSyncExternalStore(f=>{subs.add(f);return()=>{subs.delete(f);};},()=>slots,()=>slots);}
export function whyFor(c:WhyCtx):WhyEntry|null{try{return slots.why?.(c)??null;}catch{return null;}}
/* dev / test hook: lets the browser suites (and the learn agent while authoring) register content without a build */
if(typeof window!=='undefined')(window as unknown as {__atlasLearnSlots?:unknown}).__atlasLearnSlots={registerDayOne,registerWhy,registerProtocolLab,markDayOneDone};
