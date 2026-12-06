/* Monitor airflow: particles driven only by DCIM telemetry. Supply air leaves each working CRAH, crosses the cold
   aisle to a rack's front, passes through it (warming from inlet to exhaust temperature), crosses the hot aisle and
   returns to the CRAH. Racks with recirculation (missing blanking, open containment, reversed cabinet) also get
   exhaust particles that wrap around the row end back to their own inlet. Particle count follows rack kW, speed
   follows available/needed airflow; colour follows the modelled air temperature. Reduced motion: static stream lines. */
import {useEffect,useMemo,useRef} from 'react';
import {allSlots,type DcModel} from './model.ts';
import type {Telemetry} from './dcim.ts';
import {airflowStreams,at,heatColor,liveMarks} from './airflow.ts';
export {airflowStreams,heatColor};

/** Monitor overlay canvas: airflow particles (when `on`), pulsing alarm rings and coolant flow — all drawn on one canvas so the SVG never repaints per frame. */
export type Badge={x:number;y:number;text:string;color:string;/** Unit footprint (m): wide units carry the badge inside their top-right corner; others go on their room side (`below` for units on the top wall) so hall titles stay clear. */w?:number;d?:number;below?:boolean};
const BUCKETS=24,bucketCol=Array.from({length:BUCKETS},(_,i)=>heatColor(18+(40-18)*i/(BUCKETS-1))),bucketOf=(c:number)=>Math.max(0,Math.min(BUCKETS-1,Math.round((c-18)/(40-18)*(BUCKETS-1))));
/** Monitor overlay: one canvas for everything that changes with simulated time — inlet heat map + live rack readouts and
    unit badges (redrawn into an offscreen layer only when telemetry or the view changes), coolant flow, alarm pulses and
    airflow particles (per frame, batched by colour). The SVG floor plan underneath stays static, so a sim tick never
    repaints it. `liveView` (optional) is read every frame so pan / zoom gestures stay in sync without React renders. */
export function DcAirflow({m,tel,view,on,reduced,heat=false,labels=false,badges=[]}:{m:DcModel;tel:Telemetry;view:{s:number;x:number;y:number};on:boolean;reduced:boolean;heat?:boolean;labels?:boolean;badges?:Badge[]}){
 const ref=useRef<HTMLCanvasElement>(null),streams=useMemo(()=>on?airflowStreams(m,tel):[],[m,tel,on]),marks=useMemo(()=>liveMarks(m,tel),[m,tel]);
 const vref=useRef(view),sref=useRef(streams),mref=useRef(marks);vref.current=view;sref.current=streams;mref.current=marks;
 const slots=useMemo(()=>allSlots(m),[m]),href=useRef<HTMLCanvasElement>(null);
 const parts=useRef<{s:number;u:number}[]>([]);
 // particle budget: ≤ 900 on screen in total (software rasterisers stay inside a frame at 400 racks); streams keep their relative density
 useEffect(()=>{const tot=streams.reduce((a,s)=>a+s.n,0),k0=tot>900?900/tot:1,ps:{s:number;u:number}[]=[];streams.forEach((s,i)=>{const n=Math.max(1,Math.round(s.n*k0));for(let k=0;k<n;k++)ps.push({s:i,u:(k+((i*.618)%1))/n%1});});parts.current=ps;},[streams]);

 // heat map + live readouts + unit badges: repainted only when telemetry, the view or the layer toggles change
 useEffect(()=>{const lc=href.current;if(!lc)return;const host=lc.parentElement!,paint=()=>{const dpr=Math.min(2,window.devicePixelRatio||1),W=host.clientWidth,H=host.clientHeight;
   if(lc.width!==Math.round(W*dpr)||lc.height!==Math.round(H*dpr)){lc.width=Math.round(W*dpr);lc.height=Math.round(H*dpr);lc.style.width=`${W}px`;lc.style.height=`${H}px`;}
   const g=lc.getContext('2d');if(!g)return;g.setTransform(dpr,0,0,dpr,0,0);g.clearRect(0,0,W,H);const L={tel,heat,labels,badges},X=(x:number)=>view.x+x*view.s,Y=(y:number)=>view.y+y*view.s,S=view.s,by=new Map(L.tel.racks.map(r2=>[r2.slotId,r2]));
   if(L.heat){for(let b=0;b<BUCKETS;b++){g.fillStyle=bucketCol[b];g.beginPath();let any=false;for(const p of slots){const r=by.get(p.slot.id);if(!r||bucketOf(r.inletC)!==b)continue;const x=X(p.rect.x),y=Y(p.rect.y),w=p.rect.w*S,h=p.rect.d*S;if(x+w<0||y+h<0||x>W||y>H)continue;g.rect(x+.5,y+.5,Math.max(1,w-1),Math.max(1,h-1));any=true;}if(any){g.globalAlpha=.9;g.fill();g.globalAlpha=1;}}}
   if(L.labels){g.textAlign='center';g.fillStyle='#0f172a';for(const p of slots){const r=by.get(p.slot.id);if(!r)continue;const w=p.rect.w*S;if(w<44)continue;const cx=X(p.rect.x+p.rect.w/2),cy=Y(p.rect.y+p.rect.d/2);if(cx<-40||cy<-20||cx>W+40||cy>H+20)continue;
     if(L.heat){g.font='600 10px system-ui';g.fillText(p.slot.label??'',cx,cy+3);}g.font='9px system-ui';g.fillStyle='#334155';g.fillText(`${r.inletC}° · ${r.kW} kW`,cx,cy+13);g.fillStyle='#0f172a';}}
   g.textAlign='left';for(const b of L.badges){const bw=(b.w??0)*S,bd=(b.d??0)*S,inside=bw>=130||(bw>=44&&bd>=40),x=inside?Math.max(X(b.x)+2,X(b.x)+bw-43):X(b.x),y0=Y(b.y),y=inside?y0+3:b.below?Y(b.y+(b.d??0))+3:y0>34?y0-17:y0+2;if(x<-50||y<-20||x>W||y>H)continue;g.fillStyle='rgba(11,31,51,.92)';g.fillRect(x,y,40,14);g.fillStyle='#7dd3fc';g.font='600 9px ui-monospace,Menlo,monospace';g.fillText(b.text,x+4,y+10);g.fillStyle=b.color;g.beginPath();g.arc(x+35,y+7,2.6,0,Math.PI*2);g.fill();}
  };paint();const ro=new ResizeObserver(paint);ro.observe(lc.parentElement!);return()=>ro.disconnect();},[tel,view,heat,labels,badges,slots]);
 useEffect(()=>{const cv=ref.current;if(!cv)return;const ctx=cv.getContext('2d');if(!ctx)return;let raf=0,last=performance.now(),dpr=1,W=0,H=0;
  const size=()=>{const r=cv.parentElement!.getBoundingClientRect();dpr=Math.min(2,window.devicePixelRatio||1);W=r.width;H=r.height;cv.width=Math.round(W*dpr);cv.height=Math.round(H*dpr);cv.style.width=`${W}px`;cv.style.height=`${H}px`;ctx.setTransform(dpr,0,0,dpr,0,0);};
  const ro=new ResizeObserver(size);ro.observe(cv.parentElement!);size();
  const X=(x:number)=>vref.current.x+x*vref.current.s,Y=(y:number)=>vref.current.y+y*vref.current.s;
  let ct=0;const draw=(now:number)=>{const dt=Math.min(.1,(now-last)/1000);last=now;ct+=dt;ctx.clearRect(0,0,W,H);const ss=sref.current,mk=mref.current,S=vref.current.s;
   for(const c of mk.coolant){ctx.lineWidth=Math.max(2,S*.05);ctx.strokeStyle=c.flow>.02?(c.ret?'#ef4444':'#0ea5e9'):'#94a3b8';ctx.setLineDash(c.flow>.02?[6,6]:[2,4]);ctx.lineDashOffset=reduced||c.flow<=.02?0:-(ct*24*Math.max(.2,c.flow))%12;ctx.beginPath();ctx.moveTo(X(c.a[0]),Y(c.a[1]));ctx.lineTo(X(c.b[0]),Y(c.b[1]));ctx.stroke();}
   ctx.setLineDash([]);
   const k=reduced?1:.5+.5*Math.sin(ct*Math.PI*1.4);for(const p of mk.pulses){ctx.strokeStyle=p.severity==='critical'?`rgba(220,38,38,${.35+.6*k})`:`rgba(217,119,6,${.3+.5*k})`;ctx.lineWidth=2+2*k;ctx.strokeRect(X(p.x)-2,Y(p.y)-2,p.w*S+4,p.d*S+4);}
   if(on){if(reduced){ctx.lineWidth=1.2;for(const s of ss){ctx.strokeStyle=s.recirc?'rgba(239,68,68,.55)':'rgba(59,130,246,.35)';ctx.setLineDash(s.recirc?[4,3]:[]);ctx.beginPath();s.pts.forEach((p,i)=>i?ctx.lineTo(X(p[0]),Y(p[1])):ctx.moveTo(X(p[0]),Y(p[1])));ctx.stroke();}ctx.setLineDash([]);}
    else{const rad=Math.max(1.4,Math.min(3,S*.06)),sz=rad*2,paths:Path2D[]=Array.from({length:BUCKETS},()=>new Path2D()),rec=new Path2D(),used=new Uint8Array(BUCKETS);
     for(const p of parts.current){const s=ss[p.s];if(!s)continue;p.u=(p.u+dt*s.speed/s.len*2.2)%1;const q=at(s,p.u),x=X(q.p[0]),y=Y(q.p[1]);if(x<-4||y<-4||x>W+4||y>H+4)continue;if(s.recirc){rec.rect(x-rad*1.2,y-rad*1.2,sz*1.2,sz*1.2);}else{const b=bucketOf(q.c);paths[b].rect(x-rad,y-rad,sz,sz);used[b]=1;}}
     ctx.globalAlpha=.78;for(let b=0;b<BUCKETS;b++)if(used[b]){ctx.fillStyle=bucketCol[b];ctx.fill(paths[b]);}ctx.globalAlpha=.9;ctx.fillStyle='#ef4444';ctx.fill(rec);ctx.globalAlpha=1;}}
   raf=requestAnimationFrame(draw);};
  raf=requestAnimationFrame(draw);return()=>{cancelAnimationFrame(raf);ro.disconnect();};
 },[on,reduced,slots]);
 return <><canvas ref={href} className="dc-airflow dc-heatlayer" aria-hidden="true"/><canvas ref={ref} className="dc-airflow" aria-hidden="true"/></>;
}
