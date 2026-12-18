import {useEffect,useLayoutEffect,useState} from 'react';
import {TOUR_STEPS,TOUR_FOOTER} from '../learn/tour';

/** Guided tour: spotlights each part of the app with a short explanation. Steps whose target isn't on screen are skipped. */
export function Tour({onClose}:{onClose:()=>void}){
 const [i,setI]=useState(0),[rect,setRect]=useState<DOMRect|null>(null);
 const steps=TOUR_STEPS;
 const step=steps[i];
 useLayoutEffect(()=>{let n=i,el:Element|null=null;while(n<steps.length){el=document.querySelector(steps[n].target);if(el&&(el as HTMLElement).offsetParent!==null)break;n++;}
  if(n!==i){if(n>=steps.length){onClose();return;}setI(n);return;}setRect(el?el.getBoundingClientRect():null);},[i]);
 useEffect(()=>{const f=()=>{const el=document.querySelector(step?.target??'');setRect(el?el.getBoundingClientRect():null);};window.addEventListener('resize',f);const k=(e:KeyboardEvent)=>{if(e.key==='Escape')onClose();if(e.key==='ArrowRight')setI(x=>Math.min(steps.length-1,x+1));if(e.key==='ArrowLeft')setI(x=>Math.max(0,x-1));};window.addEventListener('keydown',k);return()=>{window.removeEventListener('resize',f);window.removeEventListener('keydown',k);};},[i]);
 if(!step||!rect)return null;
 const pad=6,W=320,vw=window.innerWidth,vh=window.innerHeight;
 let x=rect.left+rect.width/2-W/2,y=rect.bottom+12;
 /* auto: the side with the most room, so a library docked on the left or a panel on the right never hides its own card */
 const place=step.placement!=='auto'?step.placement:rect.left>vw*.55?'left':rect.right<vw*.4?'right':rect.top>vh*.55?'top':'bottom';
 if(place==='top')y=rect.top-12-150;if(place==='left'){x=rect.left-W-14;y=rect.top;}if(place==='right'){x=rect.right+14;y=rect.top;}
 x=Math.max(10,Math.min(vw-W-10,x));y=Math.max(10,Math.min(vh-190,y));
 return <div className="tour" role="dialog" aria-label="Guided tour">
  <div className="tour-spot" style={{left:rect.left-pad,top:rect.top-pad,width:rect.width+pad*2,height:rect.height+pad*2}}/>
  <div className="tour-card" style={{left:x,top:y,width:W}}>
   <div className="tour-step">Step {steps.slice(0,i+1).filter(s=>document.querySelector(s.target)).length} · {steps.length-i-1} to go</div>
   <strong>{step.title}</strong><p>{step.body}</p>
   {step.action&&<p className="fine">Try it: {step.action}</p>}
   <p className="tour-foot fine">{TOUR_FOOTER} · ← → to step</p>
   <div className="tour-act"><button onClick={onClose}>Skip tour</button><span className="lg-spacer"/>{i>0&&<button onClick={()=>setI(i-1)}>Back</button>}<button className="primary" onClick={()=>i+1>=steps.length?onClose():setI(i+1)}>{i+1>=steps.length?'Finish':'Next'}</button></div>
  </div>
 </div>;
}
