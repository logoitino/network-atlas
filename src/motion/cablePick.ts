/* v40: 3D cable interaction for the bench / 3D racks / DC-hall cabinet scenes: screen-space cable picking (cables are thin
   tubes — a ray rarely hits them, so each cable's curve is sampled and projected; the nearest within a few pixels wins),
   a soft glow on the hovered cable, and for the selected one a stronger glow, markers on both end ports and a trace pulse
   that runs along it (three passes, then rests at the far end; static under reduced motion). On-demand rendering is kept:
   tick() says when a frame is needed. */
import * as T from 'three';
import {silhouetteGlow} from './glow';

type Entry={id:string;mesh:T.Mesh;pts:T.Vector3[];curve:T.Curve<T.Vector3>};
export type CablePick={id:string;/** client px of the nearest point on the cable */x:number;y:number;/** camera distance to it */depth:number};

const MARK_GEO=new T.SphereGeometry(1,16,12);
export function cableFx(root:T.Object3D,opts:{reduced:()=>boolean}){
 let list:Entry[]|null=null;
 const hov=silhouetteGlow(0x5aa9e6,{strength:.75,thick:[.004,.014],radial:0}),sel=silhouetteGlow(0x0e8f6a,{strength:1,thick:[.005,.018],radial:0});
 const fx=new T.Group();fx.name='cable fx';fx.userData.glow=true;fx.raycast=()=>{};
 const markMat=new T.MeshBasicMaterial({color:0x34d399,transparent:true,opacity:.9,depthTest:false,toneMapped:false});
 const marks=[new T.Mesh(MARK_GEO,markMat),new T.Mesh(MARK_GEO,markMat)],pulse=new T.Mesh(MARK_GEO,new T.MeshBasicMaterial({color:0xeafff6,transparent:true,opacity:.95,depthTest:false,toneMapped:false}));
 for(const m of [...marks,pulse]){m.renderOrder=33;m.visible=false;m.raycast=()=>{};fx.add(m);}
 fx.add(hov.obj,sel.obj);
 let hovered:string|undefined,selected:string|undefined,traceFrom=-1,tracing=false;
 const refresh=()=>{list=[];root.traverse(o=>{if(o instanceof T.Mesh&&typeof o.userData.cableId==='string'&&o.userData.curve&&(o.visible||o.userData.cableBatched)){o.updateMatrixWorld();const c=o.userData.curve as T.Curve<T.Vector3>;
  const n=Math.max(12,Math.min(64,Math.round(c.getLength()*24)));const pts=c.getSpacedPoints(n).map(p=>p.applyMatrix4(o.matrixWorld));list!.push({id:o.userData.cableId,mesh:o,pts,curve:c});}});};
 const entry=(id?:string)=>{if(!id)return;if(!list)refresh();return list!.find(e=>e.id===id);};
 const v=new T.Vector3();
 const toClient=(p:T.Vector3,cam:T.Camera,r:DOMRect)=>{v.copy(p).project(cam);return {x:r.left+(v.x+1)/2*r.width,y:r.top+(1-v.y)/2*r.height,z:v.z};};
 const place=()=>{const e=entry(selected);if(!e){for(const m of [...marks,pulse])m.visible=false;return;}
  const r=.011;marks[0].position.copy(e.pts[0]);marks[1].position.copy(e.pts[e.pts.length-1]);for(const m of marks){m.scale.setScalar(r);m.visible=true;}
  pulse.scale.setScalar(.009);pulse.visible=true;pulse.position.copy(e.pts[opts.reduced()?Math.floor(e.pts.length/2):0]);};
 const at=(e:Entry,u:number)=>{const f=u*(e.pts.length-1),i=Math.min(e.pts.length-2,Math.floor(f));return v.copy(e.pts[i]).lerp(e.pts[i+1],f-i);};
 return {obj:fx,
  get hovered(){return hovered;},get selected(){return selected;},
  invalidate(){list=null;if(selected&&!entry(selected))selected=undefined;hov.set(entry(hovered)?.mesh,hovered);sel.set(entry(selected)?.mesh,selected);place();},
  ids(){if(!list)refresh();return list!.map(e=>e.id);},
  /** nearest cable to a client point within tol px (cables behind `maxDepth` — e.g. the device under the pointer — lose) */
  pick(cam:T.Camera,el:HTMLElement,x:number,y:number,tol=7,maxDepth=Infinity):CablePick|undefined{
   if(!list)refresh();const r=el.getBoundingClientRect();let best:CablePick|undefined,bd=tol;const cp=new T.Vector3().setFromMatrixPosition(cam.matrixWorld);
   for(const e of list!){let prev:{x:number;y:number;z:number}|null=null;
    for(let i=0;i<e.pts.length;i++){const q=toClient(e.pts[i],cam,r);if(q.z>1||q.z<-1){prev=null;continue;}
     if(prev){const dx=q.x-prev.x,dy=q.y-prev.y,L=dx*dx+dy*dy||1,t=Math.max(0,Math.min(1,((x-prev.x)*dx+(y-prev.y)*dy)/L)),px=prev.x+dx*t,py=prev.y+dy*t,d=Math.hypot(x-px,y-py);
      if(d<bd){const w=e.pts[i-1].clone().lerp(e.pts[i],t),depth=w.distanceTo(cp);if(depth<maxDepth){bd=d;best={id:e.id,x:px,y:py,depth};}}}
     prev=q;}}
   return best;},
  /** client px of a cable's midpoint (keyboard focus / card placement) */
  pointOf(id:string,cam:T.Camera,el:HTMLElement){const e=entry(id);if(!e)return;const q=toClient(e.pts[Math.floor(e.pts.length/2)],cam,el.getBoundingClientRect());return {x:q.x,y:q.y};},
  hover(id?:string){if(id===hovered)return false;hovered=id;hov.set(id&&id!==selected?entry(id)?.mesh:undefined,id);return true;},
  select(id?:string){if(id===selected)return false;selected=id;sel.set(entry(id)?.mesh,id);if(id&&hovered===id)hov.set(undefined);place();tracing=Boolean(id)&&!opts.reduced();traceFrom=-1;return true;},
  trace(){if(!selected)return;place();tracing=!opts.reduced();traceFrom=-1;},
  tick(now:number){const e=entry(selected);if(!tracing||!e)return false;if(traceFrom<0)traceFrom=now;const u=(now-traceFrom)/1400;
   if(u>=3||opts.reduced()){tracing=false;pulse.position.copy(e.pts[e.pts.length-1]);return true;}
   pulse.position.copy(at(e,u%1));const s=.009*(1+.35*Math.sin(u*Math.PI*2));pulse.scale.setScalar(s);return true;},
  sync(){hov.sync();sel.sync();},
  dispose(){hov.dispose();sel.dispose();fx.parent?.remove(fx);markMat.dispose();},
 };
}
export type CableFx=ReturnType<typeof cableFx>;
