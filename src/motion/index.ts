/* Network Atlas motion library: springs, eases, sequencing, reduced motion and frame-time adaptation.
   Pure functions are deterministic and unit-tested (tests/motion.test.ts); DOM helpers are thin wrappers
   over requestAnimationFrame / the Web Animations API so every surface moves with the same physics. */

export type Ease=(t:number)=>number;
export const ease={
 linear:(t:number)=>t,
 outCubic:(t:number)=>1-Math.pow(1-t,3),
 inOutCubic:(t:number)=>t<.5?4*t*t*t:1-Math.pow(-2*t+2,3)/2,
 outBack:(t:number)=>{const c1=1.70158,c3=c1+1;return 1+c3*Math.pow(t-1,3)+c1*Math.pow(t-1,2);},
 outQuint:(t:number)=>1-Math.pow(1-t,5),
} satisfies Record<string,Ease>;

export interface SpringConfig{stiffness:number;damping:number;mass:number}
/** Named presets (v32 motion set — one family everywhere, no overshoot on snaps):
 *  `settle` drops & glides: critically damped, ~220 ms to rest; `snappy` UI chrome (panels, cards): critically damped,
 *  ~180 ms; `gentle` camera glides: critically damped, ~380 ms; `seat` connector click-in: critically damped, ~140 ms.
 *  Press feedback is 80 ms and hover 120 ms (CSS tokens --atlas-dur-press / --atlas-dur-hover). */
export const SPRING={
 settle:{stiffness:1507,damping:77.64,mass:1},
 snappy:{stiffness:2251,damping:94.89,mass:1},
 gentle:{stiffness:505,damping:44.94,mass:1},
 seat:{stiffness:3721,damping:122.0,mass:1},
} satisfies Record<string,SpringConfig>;

/** Closed-form damped harmonic oscillator going from 0 to 1. Returns position at time t (seconds). */
export function springAt(c:SpringConfig,t:number,v0=0):number{
 const w0=Math.sqrt(c.stiffness/c.mass),zeta=c.damping/(2*Math.sqrt(c.stiffness*c.mass)),x0=-1;
 if(t<=0)return 0;
 if(zeta<1){const wd=w0*Math.sqrt(1-zeta*zeta),A=x0,B=(v0+zeta*w0*x0)/wd;return 1+Math.exp(-zeta*w0*t)*(A*Math.cos(wd*t)+B*Math.sin(wd*t));}
 if(zeta===1)return 1+Math.exp(-w0*t)*(x0+(v0+w0*x0)*t);
 const s=Math.sqrt(zeta*zeta-1),r1=-w0*(zeta-s),r2=-w0*(zeta+s),c2=(v0-r1*x0)/(r2-r1),c1=x0-c2;return 1+c1*Math.exp(r1*t)+c2*Math.exp(r2*t);
}
/** Time (s) until the spring stays within `eps` of rest. */
export function springDuration(c:SpringConfig,eps=.002):number{
 let last=0;for(let t=0;t<4;t+=1/240){if(Math.abs(springAt(c,t)-1)>eps)last=t;}return Math.min(4,last+1/240);
}
/** Sampled spring as an easing curve over its natural duration (for WAAPI keyframes or CSS linear()). */
export function springSamples(c:SpringConfig,n=24):number[]{const d=springDuration(c);return Array.from({length:n+1},(_,i)=>springAt(c,d*i/n));}
/** CSS `linear()` easing string for a spring, so CSS transitions use the same physics. */
export function springCss(c:SpringConfig,n=20):string{return `linear(${springSamples(c,n).map(v=>+v.toFixed(4)).join(', ')})`;}

/** Reduced motion: OS setting, or an explicit app override stored by the settings menu. */
export function reducedMotion():boolean{
 if(typeof window==='undefined')return false;
 try{const o=window.localStorage?.getItem('atlas.motion');if(o==='reduce')return true;if(o==='full')return false;}catch{/* private mode */}
 return Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
}

/** Rolling frame-time monitor; when the median frame exceeds budget, `quality()` drops so callers can thin effects. */
export class FrameBudget{
 private s:number[]=[];size:number;budgetMs:number;constructor(size=90,budgetMs=16.7){this.size=size;this.budgetMs=budgetMs;}
 push(ms:number){this.s.push(ms);if(this.s.length>this.size)this.s.shift();}
 median(){if(!this.s.length)return 0;const a=[...this.s].sort((x,y)=>x-y);return a[Math.floor(a.length/2)];}
 p95(){if(!this.s.length)return 0;const a=[...this.s].sort((x,y)=>x-y);return a[Math.min(a.length-1,Math.floor(a.length*.95))];}
 /** 1 = full effects, .5 = thin particles/trails, 0 = essential motion only. */
 quality(){const m=this.median();return m<=this.budgetMs*1.1?1:m<=this.budgetMs*1.8?.5:0;}
}
export const frameBudget=new FrameBudget();
let monitoring=false;
/** Start sampling rAF deltas once per page (cheap: one rAF callback). */
export function monitorFrames(){
 if(monitoring||typeof window==='undefined'||!window.requestAnimationFrame)return;monitoring=true;let last=performance.now();
 const tick=(t:number)=>{const d=t-last;last=t;if(d>0&&d<250&&document.visibilityState==='visible')frameBudget.push(d);window.requestAnimationFrame(tick);};
 window.requestAnimationFrame(tick);
}

export interface Tween{cancel():void;done:Promise<void>}
/** Drive `onFrame(progress 0..1+)` with a spring or ease; reduced motion jumps straight to the end. */
export function animate(onFrame:(p:number)=>void,opts:{spring?:SpringConfig;ease?:Ease;duration?:number}={}):Tween{
 let raf=0,cancelled=false,resolve:()=>void=()=>{};const done=new Promise<void>(r=>{resolve=r;});
 if(reducedMotion()||typeof window==='undefined'){onFrame(1);resolve();return {cancel(){},done};}
 const sp=opts.spring,dur=sp?springDuration(sp)*1000:(opts.duration??260),e=opts.ease??ease.outCubic,t0=performance.now();
 const step=(now:number)=>{if(cancelled)return;const t=Math.min(1,(now-t0)/dur);onFrame(sp?springAt(sp,t*dur/1000):e(t));if(t<1)raf=requestAnimationFrame(step);else{onFrame(1);resolve();}};
 raf=requestAnimationFrame(step);
 return {cancel(){cancelled=true;cancelAnimationFrame(raf);resolve();},done};
}
/** Run steps one after another (each returns a Tween or a delay in ms). */
export async function sequence(steps:(()=>Tween|number|void)[]):Promise<void>{
 for(const s of steps){const r=s();if(typeof r==='number'){if(!reducedMotion())await new Promise(res=>setTimeout(res,r));}else if(r)await r.done;}
}
/** WAAPI helper: animate an element with spring-sampled keyframes between two transforms. */
export function springElement(el:Element,from:Keyframe,to:Keyframe,c:SpringConfig=SPRING.settle):Animation|null{
 if(reducedMotion()||!('animate' in el))return null;
 const sm=springSamples(c,24);const keys=sm.map((v,i)=>({...mix(from,to,v),offset:i/(sm.length-1)}));
 return (el as HTMLElement).animate(keys as Keyframe[],{duration:springDuration(c)*1000,fill:'none'});
}
function mix(a:Keyframe,b:Keyframe,t:number):Keyframe{
 const out:Keyframe={};for(const k of Object.keys(b)){const va=a[k],vb=b[k];
  if(typeof va==='number'&&typeof vb==='number')out[k]=va+(vb-va)*t;
  else if(typeof va==='string'&&typeof vb==='string'){const na=va.match(/-?\d*\.?\d+/g),nb=vb.match(/-?\d*\.?\d+/g);
   if(na&&nb&&na.length===nb.length){let i=0;out[k]=vb.replace(/-?\d*\.?\d+/g,()=>{const x=+na[i],y=+nb[i];i++;return (x+(y-x)*t).toFixed(3);});}else out[k]=t<.5?va:vb;}
  else out[k]=vb;}
 return out;
}
