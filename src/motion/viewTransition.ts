/* v40 motion: one cross-fade for every change of view (2D map ↔ Diagram ↔ 3D, workspace tabs) using the View Transitions
   API where the browser has it. The state change itself is synchronous inside the transition, so nothing waits on it;
   reduced motion, unsupported browsers and automated runs switch instantly.
   v44: every view change in the app goes through here (workspace pages, hash navigation, view select, panels that replace
   the stage); `morph` names elements that should travel between the two views (a city site → its 2D site frame), and
   the returned promise settles when the transition is over (or at once when it was instant). */
import {flushSync} from 'react-dom';
import {chromeForKind,type TransitionDir,type TransitionKind} from './transitionMeta.ts';
type Doc=Document&{startViewTransition?:(cb:()=>void)=>{finished:Promise<void>}};
let busy=false;
/** how many view changes went through the shared transition (tests read window.__atlasViewChanges) */
const bump=(kind:string,dir:TransitionDir)=>{const w=window as unknown as {__atlasViewChanges?:{n:number;last:string;dir?:TransitionDir}};w.__atlasViewChanges={n:(w.__atlasViewChanges?.n??0)+1,last:kind,dir};};
const clearMeta=(root:HTMLElement)=>{root.removeAttribute('data-vt-kind');root.removeAttribute('data-vt-dir');root.removeAttribute('data-vt-chrome');};
export function withViewTransition(change:()=>void,o:{morph?:(Element|null|undefined)[];kind?:TransitionKind|string;dir?:TransitionDir}={}):Promise<void>{
 const d=document as Doc,reduce=window.matchMedia?.('(prefers-reduced-motion: reduce)').matches,auto=(navigator as {webdriver?:boolean}).webdriver;
 const kind=(o.kind??'view') as TransitionKind,dir:TransitionDir=o.dir??'none';
 bump(kind,dir);
 if(!d.startViewTransition||reduce||auto||busy){change();return Promise.resolve();}
 const named=(o.morph??[]).filter((e):e is HTMLElement=>Boolean(e&&'style' in e));
 named.forEach((e,i)=>{e.style.viewTransitionName=i?`atlas-morph-${i}`:'atlas-site';});
 const root=d.documentElement;
 root.setAttribute('data-vt-kind',kind);
 root.setAttribute('data-vt-dir',dir);
 root.setAttribute('data-vt-chrome',chromeForKind(kind));
 busy=true;
 const cleanup=()=>{busy=false;clearMeta(root);named.forEach(e=>{e.style.viewTransitionName='';});};
 try{const t=d.startViewTransition(()=>{flushSync(change);});return t.finished.catch(()=>undefined).finally(cleanup);}
 catch{cleanup();change();return Promise.resolve();}
}
