/* Durable active-exam & recently-seen rotation store.
   Keeps an in-progress exam alive across workspace switches, Exam Lobby visits, and browser Back/Forward
   navigation — even inside sandboxed Meta Artifacts iframes (in-memory singleton + localStorage mirror) —
   until the learner explicitly clicks "Finish & Score" or confirms "Cancel Exam". */
import {useSyncExternalStore} from 'react';
import type {ExamResponse,ExamTrackId} from './examCenter.ts';
import type {ExamFocusHandoff} from './examContext.ts';

export interface ActiveExamSnapshot{
 id:string;
 trackId:ExamTrackId;
 mode:'study'|'timed';
 noBacktrack:boolean;
 /** Ordered question IDs for this session (already shuffled). */
 itemIds:string[];
 /** Optional per-item choice index permutation (displayedIdx -> originalChoiceIdx) for single/multi items. */
 choiceOrders:Record<string,number[]>;
 idx:number;
 responses:Record<string,ExamResponse>;
 checked:Record<string,boolean>;
 revealed:Record<string,boolean>;
 flagged:Record<string,boolean>;
 tipsOn:boolean;
 secLeft:number;
 scratchText:string;
 focusBanner:ExamFocusHandoff|null;
 startedAt:number;
 updatedAt:number;
 /** True while the learner stepped away to Exam Lobby or another workspace (timer stays paused). */
 paused:boolean;
}

const ACTIVE_KEY='atlas.exams.active.v1';
const SEEN_KEY='atlas.exams.seen.v1';
const MAX_SEEN_PER_TRACK=400;

let memActive:ActiveExamSnapshot|null=null;
let loadedActive=false;
const listeners=new Set<()=>void>();

function emit(){for(const fn of listeners)fn();}

function readActiveStorage():ActiveExamSnapshot|null{
 try{
  const raw=localStorage.getItem(ACTIVE_KEY);
  if(!raw)return null;
  const parsed=JSON.parse(raw) as unknown;
  if(!parsed||typeof parsed!=='object')return null;
  const s=parsed as Partial<ActiveExamSnapshot>;
  if(typeof s.id!=='string'||typeof s.trackId!=='string'||!Array.isArray(s.itemIds)||!s.itemIds.length)return null;
  return {
   id:s.id,
   trackId:s.trackId as ExamTrackId,
   mode:s.mode==='timed'?'timed':'study',
   noBacktrack:Boolean(s.noBacktrack),
   itemIds:s.itemIds.filter((x):x is string=>typeof x==='string'),
   choiceOrders:s.choiceOrders&&typeof s.choiceOrders==='object'?s.choiceOrders:{},
   idx:typeof s.idx==='number'&&Number.isFinite(s.idx)?Math.max(0,Math.floor(s.idx)):0,
   responses:s.responses&&typeof s.responses==='object'?s.responses:{},
   checked:s.checked&&typeof s.checked==='object'?s.checked:{},
   revealed:s.revealed&&typeof s.revealed==='object'?s.revealed:{},
   flagged:s.flagged&&typeof s.flagged==='object'?s.flagged:{},
   tipsOn:s.tipsOn!==false,
   secLeft:typeof s.secLeft==='number'&&Number.isFinite(s.secLeft)?Math.max(0,Math.floor(s.secLeft)):0,
   scratchText:typeof s.scratchText==='string'?s.scratchText:'',
   focusBanner:s.focusBanner??null,
   startedAt:typeof s.startedAt==='number'?s.startedAt:Date.now(),
   updatedAt:typeof s.updatedAt==='number'?s.updatedAt:Date.now(),
   paused:Boolean(s.paused),
  };
 }catch{return null;}
}

export function loadActiveExam():ActiveExamSnapshot|null{
 if(!loadedActive){
  loadedActive=true;
  memActive=readActiveStorage();
 }
 return memActive;
}

export function saveActiveExam(snap:ActiveExamSnapshot|null):void{
 loadedActive=true;
 memActive=snap?{...snap,updatedAt:Date.now()}:null;
 try{
  if(memActive)localStorage.setItem(ACTIVE_KEY,JSON.stringify(memActive));
  else localStorage.removeItem(ACTIVE_KEY);
 }catch{/* sandboxed iframe or quota */}
 emit();
}

export function pauseActiveExam():void{
 const cur=loadActiveExam();
 if(!cur||cur.paused)return;
 saveActiveExam({...cur,paused:true});
}

export function clearActiveExam():void{
 saveActiveExam(null);
}

export function useActiveExam():ActiveExamSnapshot|null{
 return useSyncExternalStore(
  cb=>{listeners.add(cb);return()=>{listeners.delete(cb);};},
  ()=>loadActiveExam(),
  ()=>null,
 );
}

/* Recently-seen question IDs per track so consecutive randomized exams rotate through unseen items first. */
const memSeen:Record<string,string[]>={};
let loadedSeen=false;

function ensureSeenLoaded(){
 if(loadedSeen)return;
 loadedSeen=true;
 try{
  const raw=JSON.parse(localStorage.getItem(SEEN_KEY)??'{}') as unknown;
  if(raw&&typeof raw==='object'&&!Array.isArray(raw)){
   for(const [k,v] of Object.entries(raw as Record<string,unknown>)){
    if(Array.isArray(v))memSeen[k]=v.filter((x):x is string=>typeof x==='string').slice(-MAX_SEEN_PER_TRACK);
   }
  }
 }catch{/* sandboxed */}
}

export function loadSeenExamIds(trackId:string):string[]{
 ensureSeenLoaded();
 return [...(memSeen[trackId]??[])];
}

export function recordSeenExamIds(trackId:string,ids:readonly string[],bankSize:number):void{
 ensureSeenLoaded();
 const prev=memSeen[trackId]??[];
 const merged=[...prev.filter(id=>!ids.includes(id)),...ids];
 // Once the learner has rotated through the full track bank, trim down to just the most recent session so fresh cycles stay varied
 const trimmed=bankSize>0&&merged.length>=bankSize?[...ids]:merged.slice(-MAX_SEEN_PER_TRACK);
 memSeen[trackId]=trimmed;
 try{localStorage.setItem(SEEN_KEY,JSON.stringify(memSeen));}catch{/* sandboxed */}
}

export function resetSeenExamIds(trackId?:string):void{
 ensureSeenLoaded();
 if(trackId)delete memSeen[trackId];
 else for(const k of Object.keys(memSeen))delete memSeen[k];
 try{localStorage.setItem(SEEN_KEY,JSON.stringify(memSeen));}catch{/* sandboxed */}
}

/* Questions the learner got wrong, per track, so they can be practised again. A question leaves the list as soon as it is answered right.
   Skipped questions are not misses. */
const MISSED_KEY='atlas.exams.missed.v1';
let memMissed:Record<string,string[]>|null=null;
function missed():Record<string,string[]>{
 if(memMissed)return memMissed;
 const out:Record<string,string[]>={};
 try{const raw=JSON.parse(localStorage.getItem(MISSED_KEY)??'{}') as unknown;
  if(raw&&typeof raw==='object'&&!Array.isArray(raw))for(const [k,v] of Object.entries(raw as Record<string,unknown>))if(Array.isArray(v))out[k]=[...new Set(v.filter((x):x is string=>typeof x==='string'))].slice(-MAX_SEEN_PER_TRACK);
 }catch{/* sandboxed */}
 return memMissed=out;
}
export function loadMissedExamIds(trackId:string):string[]{return [...(missed()[trackId]??[])];}
export function recordExamResults(results:readonly {trackId:string;id:string;right:boolean}[]):void{
 const m=missed();
 for(const r of results){const rest=(m[r.trackId]??[]).filter(x=>x!==r.id);m[r.trackId]=r.right?rest:[...rest,r.id].slice(-MAX_SEEN_PER_TRACK);}
 try{localStorage.setItem(MISSED_KEY,JSON.stringify(m));}catch{/* sandboxed */}
}
/** Test helper and "start over". */
export function resetMissedExamIds():void{memMissed={};try{localStorage.removeItem(MISSED_KEY);}catch{/* sandboxed */}}
