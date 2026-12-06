/* Monitor airflow: particles driven only by DCIM telemetry. Supply air leaves each working CRAH, crosses the cold
   aisle to a rack's front, passes through it (warming from inlet to exhaust temperature), crosses the hot aisle and
   returns to the CRAH. Racks with recirculation (missing blanking, open containment, reversed cabinet) also get
   exhaust particles that wrap around the row end back to their own inlet. Particle count follows rack kW, speed
   follows available/needed airflow; colour follows the modelled air temperature. Reduced motion: static stream lines. */
import {useEffect,useMemo,useRef} from 'react';
import type {DcModel} from './model.ts';
import type {Telemetry} from './dcim.ts';
import {airflowStreams,at,heatColor,liveMarks} from './airflow.ts';
export {airflowStreams,heatColor};

/** Monitor overlay canvas: airflow particles (when `on`), pulsing alarm rings and coolant flow — all drawn on one canvas so the SVG never repaints per frame. */
export function DcAirflow({m,tel,view,on,reduced}:{m:DcModel;tel:Telemetry;view:{s:number;x:number;y:number};on:boolean;reduced:boolean}){
 const ref=useRef<HTMLCanvasElement>(null),streams=useMemo(()=>on?airflowStreams(m,tel):[],[m,tel,on]),marks=useMemo(()=>liveMarks(m,tel),[m,tel]),vref=useRef(view),sref=useRef(streams),mref=useRef(marks);vref.current=view;sref.current=streams;mref.current=marks;
 const parts=useRef<{s:number;u:number}[]>([]);
 useEffect(()=>{const ps:{s:number;u:number}[]=[];streams.forEach((s,i)=>{for(let k=0;k<s.n;k++)ps.push({s:i,u:(k+((i*.618)%1))/s.n%1});});parts.current=ps;},[streams]);
 useEffect(()=>{const cv=ref.current;if(!cv)return;const ctx=cv.getContext('2d');if(!ctx)return;let raf=0,last=performance.now();
  const size=()=>{const r=cv.parentElement!.getBoundingClientRect(),dpr=Math.min(2,window.devicePixelRatio||1);cv.width=Math.round(r.width*dpr);cv.height=Math.round(r.height*dpr);cv.style.width=`${r.width}px`;cv.style.height=`${r.height}px`;ctx.setTransform(dpr,0,0,dpr,0,0);};
  const ro=new ResizeObserver(size);ro.observe(cv.parentElement!);size();
  const X=(x:number)=>vref.current.x+x*vref.current.s,Y=(y:number)=>vref.current.y+y*vref.current.s;
  let ct=0;const draw=(now:number)=>{const dt=Math.min(.1,(now-last)/1000);last=now;ct+=dt;ctx.clearRect(0,0,cv.width,cv.height);const ss=sref.current,mk=mref.current,S=vref.current.s;
   // coolant: dashes moving at the live flow ratio (stopped = grey dotted)
   for(const c of mk.coolant){ctx.lineWidth=Math.max(2,S*.05);ctx.strokeStyle=c.flow>.02?(c.ret?'#ef4444':'#0ea5e9'):'#94a3b8';ctx.setLineDash(c.flow>.02?[6,6]:[2,4]);ctx.lineDashOffset=reduced||c.flow<=.02?0:-(ct*24*Math.max(.2,c.flow))%12;ctx.beginPath();ctx.moveTo(X(c.a[0]),Y(c.a[1]));ctx.lineTo(X(c.b[0]),Y(c.b[1]));ctx.stroke();}
   ctx.setLineDash([]);
   // alarm pulses
   const k=reduced?1:.5+.5*Math.sin(ct*Math.PI*1.4);for(const p of mk.pulses){ctx.strokeStyle=p.severity==='critical'?`rgba(220,38,38,${.35+.6*k})`:`rgba(217,119,6,${.3+.5*k})`;ctx.lineWidth=2+2*k;ctx.strokeRect(X(p.x)-2,Y(p.y)-2,p.w*S+4,p.d*S+4);}
   if(!on){raf=requestAnimationFrame(draw);return;}
   if(reduced){ctx.lineWidth=1.2;for(const s of ss){ctx.strokeStyle=s.recirc?'rgba(239,68,68,.55)':'rgba(59,130,246,.35)';ctx.setLineDash(s.recirc?[4,3]:[]);ctx.beginPath();s.pts.forEach((p,i)=>i?ctx.lineTo(X(p[0]),Y(p[1])):ctx.moveTo(X(p[0]),Y(p[1])));ctx.stroke();}ctx.setLineDash([]);raf=requestAnimationFrame(draw);return;}
   const rad=Math.max(1.4,Math.min(3,vref.current.s*.06));
   for(const p of parts.current){const s=ss[p.s];if(!s)continue;p.u=(p.u+dt*s.speed/s.len*2.2)%1;const q=at(s,p.u);ctx.fillStyle=heatColor(q.c);ctx.globalAlpha=s.recirc?.9:.75;ctx.beginPath();ctx.arc(X(q.p[0]),Y(q.p[1]),s.recirc?rad*1.2:rad,0,Math.PI*2);ctx.fill();}
   ctx.globalAlpha=1;raf=requestAnimationFrame(draw);};
  raf=requestAnimationFrame(draw);return()=>{cancelAnimationFrame(raf);ro.disconnect();};
 },[on,reduced,streams]);
 return <canvas ref={ref} className="dc-airflow" aria-hidden="true"/>;
}
