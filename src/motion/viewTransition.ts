/* v40 motion: one cross-fade for every change of view (2D map ↔ Diagram ↔ 3D, workspace tabs) using the View Transitions
   API where the browser has it. The state change itself is synchronous inside the transition, so nothing waits on it;
   reduced motion, unsupported browsers and automated runs switch instantly. */
import {flushSync} from 'react-dom';
type Doc=Document&{startViewTransition?:(cb:()=>void)=>{finished:Promise<void>}};
let busy=false;
export function withViewTransition(change:()=>void){
 const d=document as Doc,reduce=window.matchMedia?.('(prefers-reduced-motion: reduce)').matches,auto=(navigator as {webdriver?:boolean}).webdriver;
 if(!d.startViewTransition||reduce||auto||busy){change();return;}
 busy=true;try{d.startViewTransition(()=>{flushSync(change);}).finished.finally(()=>{busy=false;});}catch{busy=false;change();}
}
