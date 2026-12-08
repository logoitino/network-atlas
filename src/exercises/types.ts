/* Guided exercise contract (Packet Tracer Activity-Wizard style): a starting topology, ordered tasks with
   live checks against the board + engine, hints and a model answer. Exercises live in src/exercises/*.ts
   and are listed in src/exercises/index.ts as EXERCISES. */
import type {Board,CableType} from '../board.ts';
import type {NetRuntime} from '../net/types.ts';

export type ExerciseLevel='Starter'|'Core'|'Advanced'|'Data center';
export type ExerciseTrack='Cabling'|'Switching'|'Routing'|'Services'|'Troubleshooting'|'Data center'|'Traffic';
export type CheckCtx={board:Board;rt:NetRuntime};
export type CheckResult={ok:boolean;detail?:string};
export type ExerciseTask={
 id:string;
 title:string;                 // imperative, e.g. "Create VLAN 20 named SALES on SW1"
 why?:string;                  // one-line concept explanation
 check:(c:CheckCtx)=>CheckResult; // pure, fast (<20 ms), must not mutate the board or warm runtime caches
 hint?:string;
 solution?:{device:string;mode:'cli'|'host'|'ui';lines:string[]}[]; // device = device id in the exercise board
 points?:number;               // default 1
 focus?:{device:string;port?:string;/** v37: also open this view (the console for a CLI task, the Desktop for a host task) */open?:'cli'|'desktop'}; // what to highlight / open when the task is selected
 ghost?:{a:{device:string;port:string};b:{device:string;port:string};type:CableType}; // the correct cable, drawn as a ghost in 2D/3D
};
export type Exercise={
 id:string;title:string;level:ExerciseLevel;track:ExerciseTrack;minutes:number;
 summary:string;               // 1–2 sentences: what you build and learn
 objectives:string[];          // learning outcomes
 setup:()=>Board;              // starting topology (may be partially configured / deliberately broken)
 tasks:ExerciseTask[];
 debrief?:string;              // shown when complete
 concept?:string;              // 'What you'll learn' in plain English
};
