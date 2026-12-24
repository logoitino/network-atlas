/* Guide steps the learner chose to connect by hand. Kept per guide so a reload can still finish the step for them. */
import {putBack,type TakenApart} from '../../fitting.ts';
import type {HowTo} from '../../learn/howto.ts';
export type ByHand=Record<string,TakenApart>;
const KEY='atlas.guide.byhand';
const all=():Record<string,ByHand>=>{try{const v=JSON.parse(localStorage.getItem(KEY)??'{}');return v&&typeof v==='object'?v:{};}catch{return {};}};
export const loadByHand=(guide:string):ByHand=>all()[guide]??{};
/** One guide at a time: the board only ever holds the latest one. */
export function saveByHand(guide:string,v:ByHand){try{if(Object.keys(v).length)localStorage.setItem(KEY,JSON.stringify({[guide]:v}));else localStorage.removeItem(KEY);}catch{/* private mode */}}
/** Give those steps a "Do it for me" that really connects them: the planner's cabling steps only confirm what is already there. */
export function withByHand(h:HowTo,v:ByHand):HowTo{return Object.keys(v).length?{...h,steps:h.steps.map(s=>v[s.id]?{...s,apply:b=>putBack(b,v[s.id])}:s)}:h;}
/** Cabling the learner would do on site (not the carrier's, ISP's or colo's own work). */
export const learnerCables=(s:{phase:string;title:string})=>s.phase==='cable'&&!/installs it\)|on your order\)/.test(s.title);
/** Links still waiting to be connected when no guide is open (it was closed, or the page reloaded). */
export const leftByHand=():TakenApart[]=>Object.values(all()).flatMap(g=>Object.values(g));
export function clearByHand(){try{localStorage.removeItem(KEY);}catch{/* private mode */}}
