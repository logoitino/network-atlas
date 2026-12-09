/* v40 motion: one cross-fade for every change of view (2D map ↔ Diagram ↔ 3D, workspace tabs) using the View Transitions
   API where the browser has it. The state change itself is synchronous inside the transition, so nothing waits on it;
   reduced motion, unsupported browsers and automated runs switch instantly.
   v44: every view change in the app goes through here (workspace pages, hash navigation, view select, panels that replace
   the stage); `morph` names elements that should travel between the two views (a city site → its 2D site frame), and
   the returned promise settles when the transition is over (or at once when it was instant). */
import {flushSync} from 'react-dom';
type Doc=Document&{startViewTransition?:(cb:()=>void)=>{finished:Promise<void>}};
let busy=false;
/** how many view changes went through the shared transition (tests read window.__atlasViewChanges) */
const bump=(kind:string)=>{const w=window as unknown as {__atlasViewChanges?:{n:number;last:string}};w.__atlasViewChanges={n:(w.__atlasViewChanges?.n??0)+1,last:kind};};
export function withViewTransition(change:()=>void,o:{morph?:(Element|null|undefined)[];kind?:string}={}):Promise<void>{
 const d=document as Doc,reduce=window.matchMedia?.('(prefers-reduced-motion: reduce)').matches,auto=(navigator as {webdriver?:boolean}).webdriver;
 bump(o.kind??'view');
 if(!d.startViewTransition||reduce||auto||busy){change();return Promise.resolve();}
 const named=(o.morph??[]).filter((e):e is HTMLElement=>Boolean(e&&'style' in e));
 named.forEach((e,i)=>{e.style.viewTransitionName=i?`atlas-morph-${i}`:'atlas-site';});
 busy=true;
 try{const t=d.startViewTransition(()=>{flushSync(change);});return t.finished.catch(()=>undefined).finally(()=>{busy=false;named.forEach(e=>{e.style.viewTransitionName='';});});}
 catch{busy=false;named.forEach(e=>{e.style.viewTransitionName='';});change();return Promise.resolve();}
}
