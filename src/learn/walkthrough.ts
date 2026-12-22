/* Walk-me-through mode for guide steps (Dec 21 Form request: "walk the person through the steps — where to click, what to type"):
   the panel reveals the step's answer and highlights its target, then steps through the guide one step at a time.
   It never applies anything itself, so walked steps keep full learner credit (unlike "Do it for me").
   Not the procedures hands-on walkthroughs (STEP_TARGETS in procedures.ts, recordWalkthrough in career.ts) nor src/ui/dnd/walkthrough. */
import type {GuideStep} from './howto';
/** The steps a walk visits, in panel order: the counted core steps (optional pro-install extras stay out of the walk). */
export const walkOrder=(steps:GuideStep[]):string[]=>steps.filter(s=>!s.extra).map(s=>s.id);
/** The step after/before `id` in a walk order; undefined past either end (the walk stops instead of wrapping). */
export const walkNext=(order:string[],id:string,dir:1|-1):string|undefined=>{const i=order.indexOf(id);if(i<0)return undefined;const n=i+dir;return n>=0&&n<order.length?order[n]:undefined;};
/** Where a walk starts: the step the learner asked from when unfinished, else the first unfinished step (resume),
   else the first step (everything done — a review pass); undefined when there is nothing to walk. */
export const walkStart=(order:string[],done:ReadonlySet<string>,prefer?:string):string|undefined=>{if(prefer&&order.includes(prefer)&&!done.has(prefer))return prefer;return order.find(id=>!done.has(id))??order[0];};
