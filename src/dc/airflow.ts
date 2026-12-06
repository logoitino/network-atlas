/* Airflow streams for the Monitor particles, derived only from DCIM telemetry (see DcAirflow.tsx). */
import {allSlots,crahRect,rowRect,COLD_AISLE_M,HOT_AISLE_M,type DcModel,type Pt} from './model.ts';
import type {Telemetry} from './dcim.ts';

export type Stream={pts:Pt[];cum:number[];len:number;temps:[number,number][];speed:number;n:number;recirc?:boolean};
export const heatColor=(c:number)=>{const t=Math.max(0,Math.min(1,(c-18)/(40-18))),stops=[[59,130,246],[34,197,94],[245,158,11],[239,68,68]],i=Math.min(2,Math.floor(t*3)),f=t*3-i,a=stops[i],b=stops[i+1];return `rgb(${a.map((v,k)=>Math.round(v+(b[k]-v)*f)).join(',')})`;};
const mk=(pts:Pt[],temps:[number,number][],speed:number,n:number,recirc=false):Stream=>{const cum=[0];for(let i=1;i<pts.length;i++)cum.push(cum[i-1]+Math.hypot(pts[i][0]-pts[i-1][0],pts[i][1]-pts[i-1][1]));return {pts,cum,len:cum.at(-1)||1,temps,speed,n,recirc};};
export function at(s:Stream,u:number):{p:Pt;c:number}{const d=u*s.len;let i=1;while(i<s.cum.length-1&&s.cum[i]<d)i++;const a=s.pts[i-1],b=s.pts[i],seg=(s.cum[i]-s.cum[i-1])||1,f=(d-s.cum[i-1])/seg;
 let c=s.temps[0][1];for(let k=1;k<s.temps.length;k++)if(u<=s.temps[k][0]){const [u0,c0]=s.temps[k-1],[u1,c1]=s.temps[k];c=c0+(c1-c0)*(u-u0)/Math.max(1e-6,u1-u0);break;}else c=s.temps[k][1];
 return {p:[a[0]+(b[0]-a[0])*f,a[1]+(b[1]-a[1])*f],c};}
/** Streams for the current telemetry (pure; exported for tests). */
export function airflowStreams(m:DcModel,tel:Telemetry):Stream[]{
 const out:Stream[]=[],slots=new Map(allSlots(m).map(p=>[p.slot.id,p]));
 for(const r of tel.racks){const p=slots.get(r.slotId);if(!p||r.kW<=.05)continue;const hall=p.hall,rr=p.rect,row=p.row,rw=rowRect(row),cx=rr.x+rr.w/2,south=row.facing==='south';
  const live=tel.crah.filter(c=>c.hallId===hall.id&&c.ok),units=hall.crah.filter(u=>live.some(c=>c.id===u.id));
  const front=south?rr.y+rr.d:rr.y,back=south?rr.y:rr.y+rr.d,coldMid=south?front+COLD_AISLE_M/2:front-COLD_AISLE_M/2,hotMid=south?back-HOT_AISLE_M/2:back+HOT_AISLE_M/2;
  const hs=tel.halls.find(h=>h.id===hall.id),supply=hs?.supplyC??22,ret=hs?.returnC??32,flow=r.cfmNeeded>0?Math.max(.15,Math.min(1.3,r.cfmAvailable/r.cfmNeeded)):.5,airFrac=r.liquid?Math.max(.05,1-r.liquid.liquidKW/Math.max(.1,r.kW)):1;
  const n=Math.max(1,Math.min(6,Math.round(r.kW*airFrac/1.5)));
  if(units.length){const u=units.reduce((a,x)=>{const ca=crahRect(a),cb=crahRect(x);return Math.hypot(cb.x+cb.w/2-cx,cb.y+cb.d/2-coldMid)<Math.hypot(ca.x+ca.w/2-cx,ca.y+ca.d/2-coldMid)?x:a;}),cr=crahRect(u),cc:Pt=[cr.x+cr.w/2,cr.y+cr.d/2];
   const pts:Pt[]=[cc,[cc[0],coldMid],[cx,coldMid],[cx,front],[cx,back],[cx,hotMid],[cc[0]+.3,hotMid],[cc[0]+.3,cc[1]]];
   const s=mk(pts,[[0,supply],[.35,r.inletC],[.45,r.inletC],[.55,r.exhaustC],[.8,(r.exhaustC+ret)/2],[1,ret]],1.6*flow,n);out.push(s);}
  if(r.recircC>1){const endX=Math.abs(cx-rw.x)<Math.abs(cx-(rw.x+rw.w))?rw.x-.3:rw.x+rw.w+.3;
   out.push(mk([[cx,hotMid],[endX,hotMid],[endX,coldMid],[cx,coldMid],[cx,front]],[[0,r.exhaustC],[1,r.inletC]],1.1,Math.max(1,Math.min(4,Math.round(r.recircC/1.5))),true));}
 }
 return out;
}

export type Pulse={x:number;y:number;w:number;d:number;severity:'warn'|'critical'};
export type CoolantLine={a:Pt;b:Pt;flow:number;ret:boolean};
/** Things that pulse in Monitor (alarmed racks, failed CRAH/CDU) and the TCS coolant lines with their live flow ratio. */
export function liveMarks(m:DcModel,tel:Telemetry):{pulses:Pulse[];coolant:CoolantLine[]}{
 const slots=new Map(allSlots(m).map(p=>[p.slot.id,p])),pulses:Pulse[]=[],coolant:CoolantLine[]=[];
 for(const r of tel.racks){const p=slots.get(r.slotId);if(!p)continue;const down=r.devices.some(d=>d.shutdown||(!d.online&&d.drawW===0&&d.psus.length>0)),liq=r.liquid&&(r.liquid.shutdown||r.liquid.leak||r.liquid.throttled);
  const sev=r.risk==='A1'||r.risk==='A2'||down||r.liquid?.shutdown||r.liquid?.leak?'critical':r.risk==='warn'||liq?'warn':undefined;if(sev)pulses.push({...p.rect,severity:sev});}
 for(const h of m.halls){for(const c of h.crah){const cr=tel.crah.find(x=>x.id===c.id);if(cr&&!cr.ok)pulses.push({...crahRect(c),severity:'critical'});}
  for(const c of h.cdus??[]){const cd=tel.cdus.find(x=>x.id===c.id);if(cd&&(cd.pumpsOk===0||cd.leak))pulses.push({x:c.x,y:c.y,w:.6,d:1.2,severity:'critical'});}
  for(const r of h.rows){const ls=r.racks.map(x=>tel.racks.find(y=>y.slotId===x.id)?.liquid).filter(Boolean);if(!ls.length)continue;const rr=rowRect(r),fy=r.facing==='south'?rr.y+rr.d+.15:rr.y-.15,dy=r.facing==='south'?.12:-.12;
   const flow=ls.reduce((a,x)=>a+x!.flowLpm/Math.max(1,x!.designFlowLpm),0)/ls.length;coolant.push({a:[rr.x-.2,fy],b:[rr.x+rr.w+.2,fy],flow,ret:false},{a:[rr.x+rr.w+.2,fy+dy],b:[rr.x-.2,fy+dy],flow,ret:true});}}
 return {pulses,coolant};
}
