/* Interaction-safe analysis: the UI never blocks on the doctor / advisor / build plan. Work is split into short units
   (topology build, one doctor section, the build plan, the advisor ranking) and run in idle slices of a few milliseconds;
   every slice returns a snapshot with the findings so far. Plug/move/unplug feedback uses linkStateOf (one run, no rebuild). */
import type {Board} from '../board.ts';
import {useBoardForRender} from '../hardware.ts';
import {buildCtx,buildCtxIncremental} from './topology.ts';
import {diagnoseIncremental,type Diagnosis,type Finding} from './doctor.ts';
import {buildPlan} from './build.ts';
import {nextBestActions,nextBestActionsIncremental,type Advice} from './advisor.ts';

export type AnalysisPhase='topology'|'doctor'|'plan'|'advisor'|'done';
export type AnalysisSnapshot={phase:AnalysisPhase;/** doctor section just finished */section?:string;findings:Finding[];diagnosis?:Diagnosis;advice?:Advice[];
 /** total compute so far and the longest single unit (ms) */workMs:number;longestUnitMs:number;slices:number;done:boolean};
export type Analysis={step(budgetMs?:number):AnalysisSnapshot;readonly done:boolean;cancel():void;snapshot():AnalysisSnapshot};
const now=()=>(globalThis.performance??Date).now();

/** Step-wise analysis of one board revision. Call step(budget) from requestIdleCallback (or a timer) until done. */
export function createAnalysis(board:Board,sel:Parameters<typeof nextBestActions>[1]={}):Analysis{
 let phase:AnalysisPhase='topology',section:string|undefined,diag:Diagnosis|undefined,advice:Advice[]|undefined,inc:ReturnType<typeof diagnoseIncremental>|undefined;
 let topo:ReturnType<typeof buildCtxIncremental>|undefined,adv:ReturnType<typeof nextBestActionsIncremental>|undefined;let work=0,longest=0,slices=0,cancelled=false;
 const snap=():AnalysisSnapshot=>({phase,...(section?{section}:{}),findings:diag?diag.findings:inc?inc.partial():[],...(diag?{diagnosis:diag}:{}),...(advice?{advice}:{}),workMs:Math.round(work*10)/10,longestUnitMs:Math.round(longest*10)/10,slices,done:phase==='done'});
 const unit=()=>{const t=now();
  switch(phase){
   case 'topology':{topo??=buildCtxIncremental(board);const r=topo.next();if(r.done){buildCtx(board);inc=diagnoseIncremental(board);phase='doctor';section=undefined;}else section=r.stage;break;}
   case 'doctor':{const r=inc!.next();if(r.done){diag=r.value;phase='plan';section=undefined;}else section=r.section;break;}
   case 'plan':buildPlan(board);phase='advisor';break;
   case 'advisor':{adv??=nextBestActionsIncremental(board,sel);const r=adv.next();if(r.done){advice=r.value;phase='done';section=undefined;}else section=r.section;break;}}
  const d=now()-t;work+=d;longest=Math.max(longest,d);};
 return {get done(){return phase==='done'||cancelled;},cancel(){cancelled=true;},snapshot:snap,
  step(budgetMs=8){if(cancelled||phase==='done')return snap();slices++;useBoardForRender(board); /* the analysed board is an immutable revision: share caches across slices */const t0=now();do unit();while((phase as AnalysisPhase)!=='done'&&now()-t0<budgetMs);return snap();}};}

type IdleDeadline={timeRemaining():number;didTimeout?:boolean};
/** Run an analysis in browser idle time (requestIdleCallback when present, else a 0 ms timer); onUpdate gets each snapshot. */
export function runAnalysisIdle(board:Board,opts:{sel?:Parameters<typeof nextBestActions>[1];budgetMs?:number;onUpdate?:(s:AnalysisSnapshot)=>void}={}):{cancel():void;done:Promise<AnalysisSnapshot>}{
 const a=createAnalysis(board,opts.sel);const g=globalThis as unknown as {requestIdleCallback?:(cb:(d:IdleDeadline)=>void,o?:{timeout:number})=>number;setTimeout:(f:()=>void,ms:number)=>unknown};
 const done=new Promise<AnalysisSnapshot>(res=>{const tick=(d?:IdleDeadline)=>{if(a.done){res(a.snapshot());return;}const budget=Math.max(2,Math.min(opts.budgetMs??8,d?d.timeRemaining():8));const s=a.step(budget);opts.onUpdate?.(s);if(s.done)res(s);else sched();};
  const sched=()=>g.requestIdleCallback?g.requestIdleCallback(tick,{timeout:200}):g.setTimeout(()=>tick(),0);sched();});
 return {cancel:()=>a.cancel(),done};}
