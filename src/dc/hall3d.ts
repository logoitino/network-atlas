/* Pure helpers for the 3D hall (DcHall3D.tsx): thermography palette, tray-fill colours, walk-mode movement with
   collision, and the per-rack temperatures the IR overlay paints. Kept free of three.js so they can be tested. */
import type {Telemetry} from './dcim.ts';
import type {Rect} from './model.ts';

/** "Ironbow" thermography palette (black → purple → red → orange → yellow → white) over [lo, hi] °C → RGB 0..1. */
export function ironbow(c:number,lo=18,hi=45):[number,number,number]{
 const t=Math.max(0,Math.min(1,(c-lo)/(hi-lo))),st:[number,number,number,number][]=[[0,.02,.02,.08],[.25,.35,.05,.55],[.5,.85,.15,.25],[.75,1,.55,.05],[.9,1,.85,.2],[1,1,1,.92]];
 for(let i=1;i<st.length;i++)if(t<=st[i][0]){const a=st[i-1],b=st[i],f=(t-a[0])/(b[0]-a[0]);return [a[1]+(b[1]-a[1])*f,a[2]+(b[2]-a[2])*f,a[3]+(b[3]-a[3])*f];}
 return [1,1,.92];
}
/** Tray fill heat map: green ≤ 40 % (TIA-569 design fill), amber to 50 %, red above. */
export function trayFillColor(pct:number):number{return pct<=40?0x22c55e:pct<=50?0xf59e0b:0xef4444;}
/** IR surface temperatures per placed slot: front (inlet sensors bottom/mid/top) and rear (exhaust). */
export function irTemps(tel:Telemetry):Map<string,{front:[number,number,number];rear:number;hot:boolean}>{
 return new Map(tel.racks.map(r=>[r.slotId,{front:[r.sensors.bottom,r.sensors.mid,r.sensors.top] as [number,number,number],rear:r.exhaustC,hot:r.sensors.top>27||r.recircC>1}]));
}
export type WalkInput={f:number;s:number};/* forward/back −1..1, strafe −1..1 */
/** Move a walker (x,z in metres, yaw radians: 0 = looking toward −z) by `dist` metres; blocked by rectangles
    (cabinets, CRAH, PDU) inflated by the body radius; slides along walls; stays inside `bounds`. */
export function walkMove(pos:{x:number;z:number},yaw:number,inp:WalkInput,dist:number,blockers:Rect[],bounds:Rect,radius=.25):{x:number;z:number}{
 const fx=-Math.sin(yaw),fz=-Math.cos(yaw),sx=Math.cos(yaw),sz=-Math.sin(yaw);
 let dx=(fx*inp.f+sx*inp.s),dz=(fz*inp.f+sz*inp.s);const n=Math.hypot(dx,dz);if(n<1e-9)return pos;dx=dx/n*dist;dz=dz/n*dist;
 const free=(x:number,z:number)=>x>=bounds.x+radius&&x<=bounds.x+bounds.w-radius&&z>=bounds.y+radius&&z<=bounds.y+bounds.d-radius&&!blockers.some(b=>x>b.x-radius&&x<b.x+b.w+radius&&z>b.y-radius&&z<b.y+b.d+radius);
 if(free(pos.x+dx,pos.z+dz))return {x:pos.x+dx,z:pos.z+dz};
 if(free(pos.x+dx,pos.z))return {x:pos.x+dx,z:pos.z};
 if(free(pos.x,pos.z+dz))return {x:pos.x,z:pos.z+dz};
 return pos;
}
