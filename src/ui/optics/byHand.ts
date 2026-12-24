/* Guide steps the learner chose to connect by hand. The links wait on the board itself (Board.handLinks), so undo and reload stay right. */
import {putBack} from '../../fitting.ts';
import type {HandLinks} from '../../board.ts';
import type {HowTo} from '../../learn/howto.ts';
/** Give those steps a "Do it for me" that really connects them: the planner's cabling steps only confirm what is already there. */
export function withByHand(h:HowTo,hand:readonly HandLinks[]):HowTo{return hand.length?{...h,steps:h.steps.map(s=>{const t=hand.find(x=>x.step===s.id);return t?{...s,apply:b=>{const n=putBack(b,t);return n===b?b:{...n,handLinks:n.handLinks?.map(x=>x.guide===t.guide&&x.step===t.step?{...x,given:true as const}:x)};}}:s;})}:h;}
/** Cabling the learner would do on site (not the carrier's, ISP's or colo's own work). */
export const learnerCables=(s:{phase:string;title:string})=>s.phase==='cable'&&!/installs it\)|on your order\)/.test(s.title);
const SEEN='atlas.guide.byhand';
/** Steps of this guide that were taken apart, so a guide reopened after an undo does not credit them. */
export const loadHandSeen=(guide:string):string[]=>{try{const v=JSON.parse(localStorage.getItem(SEEN)??'null');return v?.guide===guide&&Array.isArray(v.steps)?v.steps.filter((x:unknown)=>typeof x==='string'):[];}catch{return [];}};
export function saveHandSeen(guide:string,steps:string[]){try{if(steps.length)localStorage.setItem(SEEN,JSON.stringify({guide,steps}));else if(loadHandSeen(guide).length)localStorage.removeItem(SEEN);}catch{/* private mode */}}
