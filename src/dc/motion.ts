/* DC interaction motion: the cabinet-drag snap uses the app's "snappy" stiffness (src/motion SPRING.snappy, 520) with
   critical damping, so a ghost glides onto its snapped tile and settles without overshoot. Pure, frame-rate independent. */
import {SPRING} from '../motion/index.ts';
export const SNAP={stiffness:SPRING.snappy.stiffness,damping:2*Math.sqrt(SPRING.snappy.stiffness*SPRING.snappy.mass),mass:SPRING.snappy.mass};
export type Spring1={x:number;v:number};
/** Advance a critically damped spring toward `to` by dt seconds (sub-stepped at ≤ 4 ms for stability). */
export function springStep(s:Spring1,to:number,dt:number,c=SNAP):Spring1{
 let {x,v}=s;const n=Math.max(1,Math.ceil(dt/.004)),h=dt/n,w=Math.sqrt(c.stiffness/c.mass);
 // exact critically damped solution per sub-step (no overshoot, unconditionally stable)
 for(let i=0;i<n;i++){const e=x-to,a=v+w*e,ex=Math.exp(-w*h);x=to+(e+a*h)*ex;v=(a-w*(e+a*h))*ex;}
 return {x,v};
}
