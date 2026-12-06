/* "Watch it get built": a scrubbable construction timeline for a data hall, drawn from the design. Real crew order:
   slab & grounding → floor → cooling & electrical gear set → cabinets roll in → containment → power whips → overhead
   trays & raceway → trunks pulled & terminated → devices racked & powered. Reduced motion: steps snap, no tweening. */
import {useEffect,useMemo,useRef,useState} from 'react';
import type {Board} from '../board.ts';
import {CDUS} from './catalog.ts';
import {allSlots,crahRect,rowRect,routeSlots,COLD_AISLE_M,HOT_AISLE_M,type DcHall,type DcModel,type PlacedSlot,type Pt} from './model.ts';

import {buildSteps} from './buildseq.ts';
export {buildSteps};
const ease=(x:number)=>x<=0?0:x>=1?1:x*x*(3-2*x);
export function DcBuildSeq({board,model,hallId,onClose}:{board:Board;model:DcModel;hallId:string;onClose:()=>void}){
 const hall=model.halls.find(h=>h.id===hallId)??model.halls[0],steps=useMemo(()=>buildSteps(hall),[hall]),N=steps.length;
 const reduced=useMemo(()=>typeof matchMedia!=='undefined'&&matchMedia('(prefers-reduced-motion: reduce)').matches,[]);
 const [t,setT]=useState(0),[play,setPlay]=useState(!reduced),[speed,setSpeed]=useState(1),tref=useRef(t);tref.current=t;
 useEffect(()=>{if(!play)return;let raf=0,last=performance.now();const f=(now:number)=>{const dt=(now-last)/1000;last=now;const nt=Math.min(N,tref.current+dt*speed*.35);setT(reduced?Math.ceil(nt):nt);if(nt>=N){setPlay(false);return;}raf=requestAnimationFrame(f);};raf=requestAnimationFrame(f);return()=>cancelAnimationFrame(raf);},[play,speed,N,reduced]);
 const k=(i:number)=>ease(t-i);/* progress of step i in 0..1 */
 const slots=useMemo(()=>allSlots(model).filter(p=>p.hall.id===hall.id),[model,hall.id]),door:Pt=[hall.x+hall.w/2,hall.y+hall.d+1];
 const mda=slots.find(p=>p.row.role==='network')??slots[0],trunks=useMemo(()=>mda?slots.filter(p=>p!==mda).map(p=>routeSlots(p,mda)):[],[slots,mda]);
 const used=(p:PlacedSlot)=>{const rk=board.racks.find(r=>r.id===p.slot.rackId),ds=board.devices.filter(d=>d.rack===p.slot.rackId);return rk&&ds.length?Math.min(1,ds.length*2/rk.units):.55;};
 const pad=2,vb=`${hall.x-pad} ${hall.y-pad} ${hall.w+2*pad} ${hall.d+2*pad+1.5}`,cur=Math.min(N-1,Math.floor(t));
 const lerp=(a:Pt,b:Pt,u:number):Pt=>[a[0]+(b[0]-a[0])*u,a[1]+(b[1]-a[1])*u];
 const tiles:Pt[]=[];for(let x=hall.x;x<hall.x+hall.w-1e-6;x+=.6)for(let y=hall.y;y<hall.y+hall.d-1e-6;y+=.6)tiles.push([x,y]);
 const dash=(len:number,u:number)=>({strokeDasharray:len,strokeDashoffset:len*(1-u)});
 useEffect(()=>{const k=(e:KeyboardEvent)=>{if(e.key==='Escape')onClose();};window.addEventListener('keydown',k);return()=>window.removeEventListener('keydown',k);},[onClose]);
 return <div className="dcs-root" role="dialog" aria-modal="true" aria-label={`Watch ${hall.name} get built`}>
  <svg className="dcs-svg" viewBox={vb} preserveAspectRatio="xMidYMid meet">
   <rect x={hall.x-pad} y={hall.y-pad} width={hall.w+2*pad} height={hall.d+2*pad+1.5} fill="#f6f8fa"/>
   {/* 1 slab + survey + mesh bonding */}
   <rect x={hall.x} y={hall.y} width={hall.w} height={hall.d} fill="#e9ecef" stroke="#94a3b8" strokeWidth={.06}/>
   <g opacity={k(0)}>{Array.from({length:Math.floor(hall.w/.6)+1},(_,i)=><line key={`gx${i}`} x1={hall.x+i*.6} y1={hall.y} x2={hall.x+i*.6} y2={hall.y+hall.d} stroke="#cbd5e1" strokeWidth={.015}/>)}
    {Array.from({length:Math.floor(hall.d/.6)+1},(_,i)=><line key={`gy${i}`} x1={hall.x} y1={hall.y+i*.6} x2={hall.x+hall.w} y2={hall.y+i*.6} stroke="#cbd5e1" strokeWidth={.015}/>)}
    {hall.rows.map(r=>{const rr=rowRect(r);return <rect key={r.id} x={rr.x} y={rr.y} width={rr.w} height={rr.d} fill="none" stroke="#2563eb" strokeWidth={.03} strokeDasharray=".15 .1"/>;})}
    {Array.from({length:Math.floor(hall.w/3)+1},(_,i)=><line key={`mb${i}`} x1={hall.x+i*3} y1={hall.y} x2={hall.x+i*3} y2={hall.y+hall.d} stroke="#16a34a" strokeWidth={.03} style={dash(hall.d,k(0))}/>)}</g>
   {/* 2 floor */}
   {hall.raisedFloorMm?<g>{tiles.slice(0,Math.round(tiles.length*k(1))).map(([x,y],i)=><rect key={i} x={x+.01} y={y+.01} width={.58} height={.58} fill={hall.rows.some(r=>{const rr=rowRect(r),fy=r.facing==='south'?rr.y+rr.d:rr.y-COLD_AISLE_M;return y>=fy-.01&&y<fy+COLD_AISLE_M&&x>=rr.x-.01&&x<rr.x+rr.w;})?'#bfdbfe':'#f8fafc'} stroke="#cbd5e1" strokeWidth={.01}/>)}</g>
    :<rect x={hall.x} y={hall.y} width={hall.w} height={hall.d} fill="#dfe7ee" opacity={k(1)*.8}/>}
   {/* 3 cooling & electrical */}
   {hall.crah.map((u,i)=>{const r=crahRect(u),q=ease(k(2)*1.4-i*.08),p=lerp([door[0]-r.w/2,door[1]],[r.x,r.y],q);return q>0&&<g key={u.id}><rect x={p[0]} y={p[1]} width={r.w} height={r.d} fill="#e0f2fe" stroke="#0284c7" strokeWidth={.04}/>{q>=1&&<text x={r.x+r.w/2} y={r.y+r.d/2+.12} className="dcs-t" textAnchor="middle">CRAH</text>}</g>;})}
   {hall.pdus.map((pd,i)=>{const q=ease(k(2)*1.4-i*.05),p=lerp(door,[pd.x,pd.y],q);return q>0&&<rect key={pd.id} x={p[0]} y={p[1]} width={.8} height={1.2} fill={pd.side==='A'?'#dbeafe':'#ffedd5'} stroke={pd.side==='A'?'#2563eb':'#ea580c'} strokeWidth={.04}/>;})}
   {(hall.cdus??[]).map((c,i)=>{const q=ease(k(2)*1.4-i*.05),sp=CDUS[c.model],p=lerp(door,[c.x,c.y],q);return q>0&&<rect key={c.id} x={p[0]} y={p[1]} width={(sp?.widthMm??600)/1000} height={(sp?.depthMm??1200)/1000} fill="#e0f7fa" stroke="#0891b2" strokeWidth={.04}/>;})}
   {/* 4 cabinets roll in (staggered from the door, along the aisle, then into place) */}
   {slots.map((p,i)=>{const sp=1.5,q=Math.max(0,Math.min(1,(t-3)*(1+sp)-sp*i/Math.max(1,slots.length-1)));const r=p.rect,aisleY=p.row.facing==='south'?r.y+r.d+COLD_AISLE_M/2:r.y-COLD_AISLE_M/2;
    // roll in along the end aisle (never through other rows): dock → end aisle → down the row's aisle → into position
    const rw=rowRect(p.row),lane=Math.max(...hall.rows.map(x=>rowRect(x).y+rowRect(x).d))+.2,endX=rw.x-1.1-r.w/2,path:Pt[]=[[door[0]-r.w/2,door[1]],[door[0]-r.w/2,lane],[endX,lane],[endX,aisleY-r.d/2],[r.x,aisleY-r.d/2],[r.x,r.y]];
    const seg=path.slice(1).map((q2,j)=>Math.hypot(q2[0]-path[j][0],q2[1]-path[j][1])),tot=seg.reduce((x,y)=>x+y,0)||1;let dd=ease(q)*tot,j=0;while(j<seg.length-1&&dd>seg[j]){dd-=seg[j];j++;}
    const pos=lerp(path[j],path[j+1],seg[j]?Math.min(1,dd/seg[j]):1);if(q<=0)return null;
    const fill=t>=8?used(p)*Math.min(1,t-8):0;
    return <g key={p.slot.id}><rect x={pos[0]+.02} y={pos[1]} width={r.w-.04} height={r.d} fill="#334155" stroke="#0f172a" strokeWidth={.02}/>
     {q>=1&&<rect x={r.x+.02} y={p.row.facing==='south'?r.y+r.d-.06:r.y} width={r.w-.04} height={.06} fill="#94a3b8"/>}
     {fill>0&&<rect x={r.x+.08} y={r.y+r.d*(1-fill)*.9+.05} width={r.w-.16} height={r.d*fill*.9} fill="#1e293b"/>}
     {fill>0&&Array.from({length:Math.max(1,Math.round(fill*4))},(_,j)=><circle key={j} cx={r.x+r.w-.12} cy={r.y+r.d-.12-j*.2} r={.03} fill="#22c55e"/>)}
     {q<1&&q>.05&&[[0,0],[1,0],[0,1],[1,1]].map(([fx,fy],j)=><circle key={j} cx={pos[0]+.06+fx*(r.w-.12)} cy={pos[1]+.06+fy*(r.d-.12)} r={.035} fill="#f59e0b"/>)}</g>;})}
   {/* 5 containment */}
   {k(4)>0&&hall.containment!=='none'&&hall.rows.map(r=>{const rr=rowRect(r),y=hall.containment==='hot'?(r.facing==='south'?rr.y-HOT_AISLE_M:rr.y+rr.d):(r.facing==='south'?rr.y+rr.d:null);if(y===null)return null;
    return <g key={`c-${r.id}`} opacity={k(4)}><rect x={rr.x} y={y} width={rr.w} height={hall.containment==='hot'?HOT_AISLE_M:COLD_AISLE_M} fill={hall.containment==='hot'?'rgba(254,202,202,.5)':'rgba(191,219,254,.5)'} stroke={hall.containment==='hot'?'#dc2626':'#2563eb'} strokeWidth={.04}/><line x1={rr.x} y1={y} x2={rr.x} y2={y+1.2} stroke="#0f172a" strokeWidth={.08}/><line x1={rr.x+rr.w} y1={y} x2={rr.x+rr.w} y2={y+1.2} stroke="#0f172a" strokeWidth={.08}/></g>;})}
   {/* 6 power whips A/B */}
   {k(5)>0&&slots.map((p,i)=>{const r=p.rect,cx=r.x+r.w/2,cy=r.y+r.d/2;return [p.slot.powerFeedA,p.slot.powerFeedB].map((id,j)=>{const f=hall.pdus.find(x=>x.id===id);if(!f)return null;const pts:Pt[]=[[f.x+.4,f.y+.6],[f.x+.4,cy+(j?.12:-.12)],[cx,cy+(j?.12:-.12)]],len=Math.abs(pts[1][1]-pts[0][1])+Math.abs(pts[2][0]-pts[1][0]);
    return <polyline key={`${p.slot.id}-${j}`} points={pts.map(q=>q.join(',')).join(' ')} fill="none" stroke={j?'#ea580c':'#2563eb'} strokeWidth={.04} opacity={.8} style={dash(len,Math.max(0,Math.min(1,k(5)*1.3-i*.3/Math.max(1,slots.length))))}/>;});})}
   {/* 7 trays & raceway with drops */}
   {k(6)>0&&hall.trays.map(tr=>{const len=tr.path.slice(1).reduce((a,q,i)=>a+Math.hypot(q[0]-tr.path[i][0],q[1]-tr.path[i][1]),0);return <polyline key={tr.id} points={tr.path.map(q=>q.join(',')).join(' ')} fill="none" stroke={tr.kind==='fibre-raceway'?'#e8b400':'#7a8794'} strokeWidth={tr.widthMm/1000} opacity={.7} style={dash(len,k(6))}/>;})}
   {k(6)>=1&&slots.map(p=><circle key={`d-${p.slot.id}`} cx={p.rect.x+p.rect.w/2} cy={rowRect(p.row).y+rowRect(p.row).d/2-.25} r={.07} fill="#e8b400" stroke="#a16207" strokeWidth={.02}/>)}
   {/* 8 trunks */}
   {k(7)>0&&trunks.map((tr,i)=>{const len=tr.path.slice(1).reduce((a,q,j)=>a+Math.abs(q[0]-tr.path[j][0])+Math.abs(q[1]-tr.path[j][1]),0);return <polyline key={i} points={tr.path.map(q=>q.join(',')).join(' ')} fill="none" stroke="#8e44ad" strokeWidth={.05} style={dash(len,Math.max(0,Math.min(1,k(7)*1.5-i*.5/Math.max(1,trunks.length))))}/>;})}
   <rect x={door[0]-.6} y={hall.y+hall.d-.05} width={1.2} height={.1} fill="#f59e0b"/><text x={door[0]} y={hall.y+hall.d+.55} textAnchor="middle" className="dcs-t">loading dock / ramp</text>
  </svg>
  <div className="dcs-panel">
   <div className="dcs-head"><b>Watch it get built · {hall.name}</b><button onClick={onClose} aria-label="Close">×</button></div>
   <div className="dcs-step"><span className="dcs-n">{cur+1}/{N}</span><b>{steps[cur].title}</b></div>
   <p className="dcs-crew"><b>Crew:</b> {steps[cur].crew}</p><p className="dcs-why">{steps[cur].detail}</p>
   <div className="dcs-ctl"><button onClick={()=>{if(t>=N)setT(0);setPlay(x=>!x);}} aria-label={play?'Pause':'Play'}>{play?'❚❚':'▶'}</button>
    <input type="range" min={0} max={N} step={reduced?1:.01} value={t} onChange={e=>{setPlay(false);setT(+e.target.value);}} aria-label="Build timeline"/>
    <select value={speed} onChange={e=>setSpeed(+e.target.value)} aria-label="Speed"><option value={.5}>0.5×</option><option value={1}>1×</option><option value={2}>2×</option><option value={4}>4×</option></select></div>
   <ol className="dcs-list">{steps.map((s,i)=><li key={s.id} className={i<cur||t>=N?'done':i===cur?'cur':''} onClick={()=>{setPlay(false);setT(i+.999);}}>{s.title}</li>)}</ol>
   {reduced&&<p className="dcs-why">Reduced motion is on: steps change without animation.</p>}
  </div>
 </div>;
}
