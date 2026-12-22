/* v42: screen-space box select for the 3D bench / 3D racks. Window (drag left → right): devices whose projected bounding box
   lies fully inside the box; crossing (right → left): devices the box touches (dashed box). Shift adds, Alt / Ctrl / Cmd
   subtracts. A box starts on empty space with a modifier (Shift / Alt / Ctrl) or, in Box mode (toolbar toggle / Alt+B),
   with a plain left drag — so plain left drag on empty space keeps orbiting the camera (the v39 navigation contract).
   v49 (UX): the Box mode key is Alt+B (bare letters never switch tools). */
import * as T from 'three';

export type BoxOp='replace'|'add'|'sub';
export type BoxResult={ids:string[];op:BoxOp;fully:boolean};
type Opts={canvas:HTMLCanvasElement;host:HTMLElement;cam:T.Camera;
 /** device id → its 3D object (for the projected bounding box) */objects:()=>Iterable<[string,T.Object3D]>;
 /** true when the press is on something (device, port, cable): no box then */blocked:(e:PointerEvent)=>boolean;
 boxMode:()=>boolean;disable:()=>void;enable:()=>void;onSelect:(r:BoxResult)=>void};

export function projectedRect(o:T.Object3D,cam:T.Camera,r:DOMRect):{x0:number;y0:number;x1:number;y1:number}|undefined{
 const b=new T.Box3().setFromObject(o);if(b.isEmpty())return;let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;const v=new T.Vector3();
 for(let k=0;k<8;k++){v.set(k&1?b.max.x:b.min.x,k&2?b.max.y:b.min.y,k&4?b.max.z:b.min.z).project(cam);if(v.z>1)return;const sx=r.left+(v.x+1)/2*r.width,sy=r.top+(1-v.y)/2*r.height;x0=Math.min(x0,sx);y0=Math.min(y0,sy);x1=Math.max(x1,sx);y1=Math.max(y1,sy);}
 return {x0,y0,x1,y1};
}

export function attachBoxSelect(o:Opts){
 if(getComputedStyle(o.host).position==='static')o.host.style.position='relative';
 const div=document.createElement('div');div.className='box-select3d';div.hidden=true;div.setAttribute('aria-hidden','true');o.host.appendChild(div);
 let st:{pid:number;x:number;y:number;op:BoxOp;moved:boolean}|null=null;
 let plain:{pid:number;x:number;y:number;moved:boolean}|null=null;
 const opOf=(e:PointerEvent):BoxOp=>e.shiftKey?'add':(e.altKey||e.ctrlKey||e.metaKey)?'sub':'replace';
 const down=(e:PointerEvent)=>{if(e.button!==0)return;const mod=e.shiftKey||e.altKey||e.ctrlKey||e.metaKey;if(!mod&&!o.boxMode()){plain=o.blocked(e)?null:{pid:e.pointerId,x:e.clientX,y:e.clientY,moved:false};return;}plain=null;if(o.blocked(e))return;
  st={pid:e.pointerId,x:e.clientX,y:e.clientY,op:opOf(e),moved:false};o.disable();o.canvas.setPointerCapture?.(e.pointerId);e.stopImmediatePropagation();};
 const move=(e:PointerEvent)=>{if(plain&&e.pointerId===plain.pid&&!plain.moved&&Math.hypot(e.clientX-plain.x,e.clientY-plain.y)>=5)plain.moved=true;
  if(!st||e.pointerId!==st.pid)return;if(!st.moved&&Math.hypot(e.clientX-st.x,e.clientY-st.y)<5)return;st.moved=true;
  const hr=o.host.getBoundingClientRect(),x0=Math.min(st.x,e.clientX),y0=Math.min(st.y,e.clientY);div.hidden=false;div.classList.toggle('crossing',e.clientX<st.x);
  Object.assign(div.style,{left:`${x0-hr.left}px`,top:`${y0-hr.top}px`,width:`${Math.abs(e.clientX-st.x)}px`,height:`${Math.abs(e.clientY-st.y)}px`});e.stopImmediatePropagation();};
 const up=(e:PointerEvent)=>{if(plain&&e.pointerId===plain.pid){const p=plain;plain=null;if(!p.moved&&e.type==='pointerup'&&!o.blocked(e))o.onSelect({ids:[],op:'replace',fully:true});return;}
  if(!st||e.pointerId!==st.pid)return;const s=st;st=null;div.hidden=true;o.enable();e.stopImmediatePropagation();
  if(!s.moved){if(s.op==='replace')o.onSelect({ids:[],op:'replace',fully:true});return;}
  const fully=e.clientX>=s.x,bx0=Math.min(s.x,e.clientX),bx1=Math.max(s.x,e.clientX),by0=Math.min(s.y,e.clientY),by1=Math.max(s.y,e.clientY),r=o.canvas.getBoundingClientRect(),ids:string[]=[];
  for(const [id,obj] of o.objects()){const p=projectedRect(obj,o.cam,r);if(!p)continue;
   const hit=fully?p.x0>=bx0&&p.x1<=bx1&&p.y0>=by0&&p.y1<=by1:p.x1>=bx0&&p.x0<=bx1&&p.y1>=by0&&p.y0<=by1;if(hit)ids.push(id);}
  o.onSelect({ids,op:s.op,fully});};
 // capture phase: the box claims the gesture before the camera rig starts an orbit
 o.canvas.addEventListener('pointerdown',down,true);o.canvas.addEventListener('pointermove',move,true);o.canvas.addEventListener('pointerup',up,true);o.canvas.addEventListener('pointercancel',up,true);
 return {get active(){return Boolean(st);},detach(){o.canvas.removeEventListener('pointerdown',down,true);o.canvas.removeEventListener('pointermove',move,true);o.canvas.removeEventListener('pointerup',up,true);o.canvas.removeEventListener('pointercancel',up,true);div.remove();}};
}
