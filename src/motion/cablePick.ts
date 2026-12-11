/* v40/v41: 3D cable interaction and display for the bench / 3D racks scenes.
   · Picking is screen-space (cables are thin tubes; each cable's curve is sampled and projected, the nearest within a few
     pixels wins; a cable behind the device under the pointer loses).
   · Hover = soft glow; selected = stronger glow, markers on both end ports and a trace pulse (three passes, then rests).
   · v41 display modes (src/cable3d.ts): Real / Slim tubes (the scene sets the diameter) with cables that pass in front of
     the focused device's faceplate faded so its ports stay visible; Ghost = translucent runs with the focused cables
     solid; Indicators = no runs — a coloured boot in each plugged port with a link dot, and a thin dashed run only for the
     hovered / selected cable. On-demand rendering is kept: tick() / focus() say when a frame is needed. */
import * as T from 'three';
import {hlTokens} from '../graphics/hlTokens.ts';
import {silhouetteGlow} from './glow.ts';
import type {Cable3dMode} from '../cable3d';

type Entry={id:string;mesh:T.Mesh;pts:T.Vector3[];curve:T.Curve<T.Vector3>;r:number;stub?:T.Group;stubSegs?:[T.Vector3,T.Vector3][]};
export type CablePick={id:string;/** client px of the nearest point on the cable */x:number;y:number;/** camera distance to it */depth:number};
export type CableFxOpts={reduced:()=>boolean;mode?:()=>Cable3dMode;/** device ids at the two ends */ends?:(id:string)=>[string,string]|undefined;/** link up? (indicator dot) */up?:(id:string)=>boolean;ghostOpacity?:number};

const MARK_GEO=new T.SphereGeometry(1,16,12),BOOT_GEO=new T.CylinderGeometry(1,1,1,10,1),DOT_GEO=new T.SphereGeometry(1,12,8);
const UP_MAT=new T.MeshBasicMaterial({color:0x22c55e,toneMapped:false}),DOWN_MAT=new T.MeshBasicMaterial({color:0xf59e0b,toneMapped:false});
const FADE=.14;

export function cableFx(root:T.Object3D,opts:CableFxOpts){
 const mode=()=>opts.mode?.()??'slim',ghostA=opts.ghostOpacity??.25;
 let list:Entry[]|null=null;const batchOf=new Map<T.Mesh,T.Mesh>();
 const hov=silhouetteGlow(0x5aa9e6,{strength:.85,radius:8}),sel=silhouetteGlow(0x0e8f6a,{strength:1,radius:9});
 // v41: Check my setup — the diagnosed path glows green, its failing hop red and breathing (both stay until cleared)
 const pathG=silhouetteGlow(0x22c55e,{strength:.9,radius:8}),failG=silhouetteGlow(0xef4444,{strength:1,radius:10,loop:true,reduced:opts.reduced});
 let check:{cables:string[];fail?:string}|null=null;
 const fx=new T.Group();fx.name='cable fx';fx.userData.glow=true;fx.raycast=()=>{};
 const stubs=new T.Group();stubs.name='cable indicators';stubs.raycast=()=>{};fx.add(stubs);
 const markMat=new T.MeshBasicMaterial({color:0x34d399,transparent:true,opacity:.9,depthTest:false,toneMapped:false});
 const marks=[new T.Mesh(MARK_GEO,markMat),new T.Mesh(MARK_GEO,markMat)],pulse=new T.Mesh(MARK_GEO,new T.MeshBasicMaterial({color:0xeafff6,transparent:true,opacity:.95,depthTest:false,toneMapped:false}));
 for(const m of [...marks,pulse]){m.renderOrder=33;m.visible=false;m.scale.setScalar(1e-4);m.raycast=()=>{};fx.add(m);}
 const dashes=new T.Group();dashes.name='cable dashed runs';fx.add(dashes);
 fx.add(hov.obj,sel.obj,pathG.obj,failG.obj);
 let hovered:string|undefined,selected:string|undefined,traceFrom=-1,tracing=false;
 // focus state: the hovered / selected device(s) — ghost emphasis and faceplate-occlusion fades
 let focusIds:string[]=[],focusKey='',faded=new Set<string>(),unbatched=new Set<T.Mesh>();

 const clearStubs=()=>{for(const c of [...stubs.children]){stubs.remove(c);(c as T.Group).traverse(o=>{if(o instanceof T.Mesh&&o.material!==UP_MAT&&o.material!==DOWN_MAT)(o.material as T.Material).dispose();});}};
 const buildStubs=(e:Entry)=>{
  const g=new T.Group();g.name=`cable boot ${e.id}`;g.userData.cableStub=e.id;const col=(e.mesh.material as T.MeshStandardMaterial).color?.clone()??new T.Color(0x5aa9e6);
  const bootMat=new T.MeshStandardMaterial({color:col,roughness:.5,metalness:.05});const segs:[T.Vector3,T.Vector3][]=[];
  const r=Math.max(e.r*1.05,.0035),len=Math.max(r*4,.028),up=opts.up?.(e.id)??true;
  for(const [i,j] of [[0,1],[e.pts.length-1,e.pts.length-2]] as const){const p=e.pts[i],d=e.pts[j].clone().sub(p);if(d.lengthSq()<1e-12)continue;d.normalize();
   const tip=p.clone().addScaledVector(d,len),boot=new T.Mesh(BOOT_GEO,bootMat);boot.position.copy(p).addScaledVector(d,len/2);boot.quaternion.setFromUnitVectors(new T.Vector3(0,1,0),d);boot.scale.set(r,len,r);boot.raycast=()=>{};
   const dot=new T.Mesh(DOT_GEO,up?UP_MAT:DOWN_MAT);dot.position.copy(tip);dot.scale.setScalar(r*.95);dot.raycast=()=>{};dot.userData.linkDot=up?'up':'down';
   g.add(boot,dot);segs.push([p.clone(),tip.clone()]);}
  e.stub=g;e.stubSegs=segs;stubs.add(g);};
 const refresh=()=>{
  list=[];batchOf.clear();clearStubs();
  root.traverse(o=>{if(o instanceof T.Mesh&&o.name==='cable batch'&&Array.isArray(o.userData.sources))for(const s of o.userData.sources as T.Mesh[])batchOf.set(s,o);});
  root.traverse(o=>{if(o instanceof T.Mesh&&typeof o.userData.cableId==='string'&&o.userData.curve&&(o.visible||o.userData.cableBatched||o.userData.indicatorRun)){o.updateMatrixWorld();const c=o.userData.curve as T.Curve<T.Vector3>;
   const n=Math.max(12,Math.min(64,Math.round(c.getLength()*24)));const pts=c.getSpacedPoints(n).map(p=>p.applyMatrix4(o.matrixWorld));
   const r=((o.geometry as T.TubeGeometry).parameters?.radius as number|undefined)??.005;const e:Entry={id:o.userData.cableId,mesh:o,pts,curve:c,r};list!.push(e);if(mode()==='indicators')buildStubs(e);}});
  faded=new Set();unbatched=new Set();focusKey='';};
 const entry=(id?:string)=>{if(!id)return;if(!list)refresh();return list!.find(e=>e.id===id);};
 /** what glows for a cable: its run, or its port boots in Indicators mode */
 const glowTarget=(id?:string)=>{const e=entry(id);return e?(mode()==='indicators'?e.stub:e.mesh):undefined;};
 /* v49: the selected cable also gets a thicker translucent sheath along its run (token colour), not just an outline */
 let sheathMesh:T.Mesh|null=null;
 const sheath=(id?:string)=>{if(sheathMesh){sheathMesh.removeFromParent();sheathMesh.geometry.dispose();(sheathMesh.material as T.Material).dispose();sheathMesh=null;}
  const e=entry(id);if(!e||mode()==='indicators')return;const tk=hlTokens();
  const geo=new T.TubeGeometry(e.curve,Math.min(160,Math.max(24,e.pts.length*2)),Math.max(e.r*(1.7+.15*tk.thicknessPx),.004),10,false);
  sheathMesh=new T.Mesh(geo,new T.MeshBasicMaterial({color:tk.selected,transparent:true,opacity:Math.min(.6,tk.fill+.08),depthWrite:false,toneMapped:false}));
  sheathMesh.name='cable selection sheath';sheathMesh.raycast=()=>{};sheathMesh.renderOrder=24;sheathMesh.userData.noBatch=true;(e.mesh.parent??root).add(sheathMesh);};
 const applyCheck=()=>{const ids=(check?.cables??[]).filter(id=>id!==check?.fail),ts=ids.map(glowTarget).filter(Boolean) as T.Object3D[];
  pathG.set(ts.length?ts:undefined,`path|${mode()}|${ids.join(',')}|${ts.map(o=>o.uuid).join(',')}`);const f=glowTarget(check?.fail);failG.set(f,f?`fail|${mode()}|${check!.fail}|${f.uuid}`:undefined);};
 const checkIds=()=>new Set([...(check?.cables??[]),...(check?.fail?[check.fail]:[])]);
 const v=new T.Vector3();
 const toClient=(p:T.Vector3,cam:T.Camera,r:DOMRect)=>{v.copy(p).project(cam);return {x:r.left+(v.x+1)/2*r.width,y:r.top+(1-v.y)/2*r.height,z:v.z};};
 const place=()=>{const e=entry(selected);if(!e){for(const m of [...marks,pulse]){m.visible=false;m.scale.setScalar(1e-4);}return;}
  const r=Math.max(.008,e.r*2.2);marks[0].position.copy(e.pts[0]);marks[1].position.copy(e.pts[e.pts.length-1]);for(const m of marks){m.scale.setScalar(r);m.visible=true;}
  pulse.scale.setScalar(r*.8);pulse.visible=true;pulse.position.copy(e.pts[opts.reduced()?Math.floor(e.pts.length/2):0]);};
 const at=(e:Entry,u:number)=>{const f=u*(e.pts.length-1),i=Math.min(e.pts.length-2,Math.floor(f));return v.copy(e.pts[i]).lerp(e.pts[i+1],f-i);};
 /** dashed run for the hovered / selected cable in Indicators mode */
 const syncDashes=()=>{for(const c of [...dashes.children]){dashes.remove(c);const l=c as T.Line;l.geometry.dispose();(l.material as T.Material).dispose();}
  if(mode()!=='indicators')return;for(const id of new Set([hovered,selected,...checkIds()].filter(Boolean) as string[])){const e=entry(id);if(!e)continue;
   const g=new T.BufferGeometry().setFromPoints(e.pts),col=(e.mesh.material as T.MeshStandardMaterial).color?.getHex()??0x5aa9e6;
   const span=e.pts[0].distanceTo(e.pts[e.pts.length-1])||1,l=new T.Line(g,new T.LineDashedMaterial({color:col,dashSize:Math.max(.012,span/60),gapSize:Math.max(.008,span/90),transparent:true,opacity:id===selected?1:.85,depthTest:false,toneMapped:false}));
   l.computeLineDistances();l.renderOrder=32;l.raycast=()=>{};l.userData.dashedRun=id;dashes.add(l);}};
 // ---- per-cable opacity (ghost emphasis, occlusion fades) with batching undone only where needed
 const setAlpha=(e:Entry,a:number)=>{const m=e.mesh.material as T.MeshStandardMaterial;const tr=a<.999;if(m.opacity===a&&m.transparent===tr)return false;
  if(m.transparent!==tr)m.needsUpdate=true;m.transparent=tr;m.opacity=a;m.depthWrite=!tr;return true;};
 const unbatch=(e:Entry)=>{const b=batchOf.get(e.mesh);if(!b||unbatched.has(b))return;unbatched.add(b);b.visible=false;for(const s of b.userData.sources as T.Mesh[])s.visible=true;};
 const rebatch=()=>{for(const b of [...unbatched]){const srcs=b.userData.sources as T.Mesh[];if(srcs.some(s=>faded.has(s.userData.cableId)))continue;b.visible=true;for(const s of srcs)s.visible=false;unbatched.delete(b);}};
 return {obj:fx,glows:[pathG,failG,hov,sel],
  get hovered(){return hovered;},get selected(){return selected;},
  invalidate(){list=null;if(selected&&!entry(selected))selected=undefined;hov.set(glowTarget(hovered),hovered);sel.set(glowTarget(selected),selected);sheath(selected);applyCheck();place();syncDashes();},
  /** Check my setup: glow the diagnosed path green and its failing cable red (null clears). True when something changed. */
  checkPath(c:{cables:string[];fail?:string}|null){const k=JSON.stringify(c??null);if(k===JSON.stringify(check))return false;check=c&&(c.cables.length||c.fail)?{cables:[...c.cables],...(c.fail?{fail:c.fail}:{})}:null;applyCheck();syncDashes();focusKey='';return true;},
  get check(){return check;},
  ids(){if(!list)refresh();return list!.map(e=>e.id);},
  /** nearest cable to a client point within tol px (cables behind `maxDepth` — e.g. the device under the pointer — lose) */
  pick(cam:T.Camera,el:HTMLElement,x:number,y:number,tol=7,maxDepth=Infinity):CablePick|undefined{
   if(!list)refresh();const r=el.getBoundingClientRect();let best:CablePick|undefined,bd=tol;const cp=new T.Vector3().setFromMatrixPosition(cam.matrixWorld);const ind=mode()==='indicators';
   const seg=(a:T.Vector3,b:T.Vector3,id:string)=>{const qa=toClient(a,cam,r),qb=toClient(b,cam,r);if(qa.z>1||qa.z<-1||qb.z>1||qb.z<-1)return;
    const dx=qb.x-qa.x,dy=qb.y-qa.y,L=dx*dx+dy*dy||1,t=Math.max(0,Math.min(1,((x-qa.x)*dx+(y-qa.y)*dy)/L)),px=qa.x+dx*t,py=qa.y+dy*t,d=Math.hypot(x-px,y-py);
    if(d<bd){const depth=a.clone().lerp(b,t).distanceTo(cp);if(depth<maxDepth){bd=d;best={id,x:px,y:py,depth};}}};
   for(const e of list!){
    if(ind){for(const [a,b] of e.stubSegs??[])seg(a,b,e.id);if(e.id===hovered||e.id===selected)for(let i=1;i<e.pts.length;i++)seg(e.pts[i-1],e.pts[i],e.id);continue;}
    if(faded.has(e.id))continue; // a faded run lets the ports behind it be picked
    for(let i=1;i<e.pts.length;i++)seg(e.pts[i-1],e.pts[i],e.id);}
   return best;},
  /** client px of a cable's midpoint (keyboard focus / card placement); its first boot in Indicators mode */
  pointOf(id:string,cam:T.Camera,el:HTMLElement,t=.5){const e=entry(id);if(!e)return;const p=mode()==='indicators'&&e.stubSegs?.[0]?e.stubSegs[0][0].clone().lerp(e.stubSegs[0][1],.92):e.pts[Math.min(e.pts.length-1,Math.max(0,Math.round((e.pts.length-1)*t)))];const q=toClient(p,cam,el.getBoundingClientRect());return {x:q.x,y:q.y};},
  hover(id?:string){if(id===hovered)return false;hovered=id;hov.set(id&&id!==selected?glowTarget(id):undefined,id);syncDashes();focusKey='';return true;},
  select(id?:string){if(id===selected)return false;selected=id;sel.set(glowTarget(id),id);sheath(id);if(id&&hovered===id)hov.set(undefined);place();syncDashes();tracing=Boolean(id)&&!opts.reduced();traceFrom=-1;focusKey='';return true;},
  trace(){if(!selected)return;place();tracing=!opts.reduced();traceFrom=-1;},
  /** focus the hovered / selected device(s): Ghost makes their cables solid; Real / Slim fade runs in front of their
      faceplates. Call on render frames (camera moves change occlusion). Returns true when anything changed. */
  focus(ids:string[],objs:T.Object3D[],cam:T.Camera,camMoved:boolean){
   if(!list)refresh();const m=mode(),key=`${m}|${ids.join(',')}|${hovered??''}|${selected??''}|${[...checkIds()].join(',')}`;if(key===focusKey&&!(camMoved&&objs.length&&(m==='real'||m==='slim')))return false;focusKey=key;
   let changed=false;const keepSolid=new Set([hovered,selected,...checkIds()].filter(Boolean) as string[]);focusIds=ids;
   if(m==='ghost'){for(const e of list!){const ends=opts.ends?.(e.id),on=keepSolid.has(e.id)||Boolean(ends&&ids.some(d=>ends.includes(d)));changed=setAlpha(e,on?1:ghostA)||changed;}return changed;}
   if(m==='indicators')return false;
   // Real / Slim: runs that pass in front of a focused faceplate fade (the hovered / selected cable stays solid)
   const next=new Set<string>();
   if(objs.length){const cp=new T.Vector3().setFromMatrixPosition(cam.matrixWorld),q=new T.Vector3();
    const rects=objs.map(o=>{const b=new T.Box3().setFromObject(o);if(b.isEmpty())return null;let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;
     for(const cx of [b.min.x,b.max.x])for(const cy of [b.min.y,b.max.y])for(const cz of [b.min.z,b.max.z]){q.set(cx,cy,cz).project(cam);x0=Math.min(x0,q.x);y0=Math.min(y0,q.y);x1=Math.max(x1,q.x);y1=Math.max(y1,q.y);}
     return {x0,y0,x1,y1,near:b.distanceToPoint(cp)};}).filter(Boolean) as {x0:number;y0:number;x1:number;y1:number;near:number}[];
    for(const e of list!){if(keepSolid.has(e.id))continue;const n=e.pts.length;
     for(let i=2;i<n-2;i++){const p=e.pts[i];q.copy(p).project(cam);if(q.z>1)continue;const d=p.distanceTo(cp);
      if(rects.some(R=>q.x>R.x0&&q.x<R.x1&&q.y>R.y0&&q.y<R.y1&&d<R.near-.004)){next.add(e.id);break;}}}}
   for(const e of list!){const f=next.has(e.id);if(f&&!faded.has(e.id))unbatch(e);changed=setAlpha(e,f?FADE:1)||changed;}
   const had=faded.size;faded=next;rebatch();return changed||had!==next.size;},
  /** QA: which cables are faded / translucent now */
  state(){if(!list)refresh();return {mode:mode(),faded:[...faded],ghost:list!.filter(e=>(e.mesh.material as T.Material).transparent&&!faded.has(e.id)).length,solid:list!.filter(e=>!(e.mesh.material as T.Material).transparent).length,
   stubs:stubs.children.length,dots:list!.reduce((n,e)=>n+(e.stub?e.stub.children.filter(o=>o.userData.linkDot).length:0),0),dashed:dashes.children.length,breakoutBoots:(()=>{let n=0;root.traverse(o=>{if(o.userData?.breakoutBoot)n++;});return n;})(),vlanRings:(()=>{let n=0;root.traverse(o=>{if(o.name==='port VLAN ring')n++;});return n;})(),sheath:(()=>{let n=0;root.traverse(o=>{if(o.name==='cable selection sheath')n++;});return n;})(),runsVisible:list!.filter(e=>e.mesh.visible||(e.mesh.userData.cableBatched&&batchOf.get(e.mesh)?.visible)).length,focus:focusIds};},
  tick(now:number){const f=failG.tick(now);const e=entry(selected);if(!tracing||!e)return f;if(traceFrom<0)traceFrom=now;const u=(now-traceFrom)/1400;
   if(u>=3||opts.reduced()){tracing=false;pulse.position.copy(e.pts[e.pts.length-1]);return true;}
   pulse.position.copy(at(e,u%1));return true;},
  /** QA: which glows are on */
  glowState(){return {path:pathG.active,fail:failG.active,hover:hov.active,selected:sel.active};},
  sync(){hov.sync();sel.sync();pathG.sync();failG.sync();},
  dispose(){hov.dispose();sel.dispose();pathG.dispose();failG.dispose();clearStubs();fx.parent?.remove(fx);markMat.dispose();},
 };
}
export type CableFx=ReturnType<typeof cableFx>;
