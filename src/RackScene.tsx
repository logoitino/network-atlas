import {disposeGroup} from './chassis';
import {useEffect,useRef,useState} from 'react';
import * as T from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {at,catalog,W,H,type Board,type Device} from './board';
import {linkDetail} from './hardware';
import {sceneAppliance,sceneCableAppearance,sceneCableCurve,worldSocket,type SceneAppliance} from './sceneCableAnchors';
import {stackChain} from './stacking';
import type {HoverAnchor} from './LiveManage';

type CableCurves=Map<string,T.Curve<T.Vector3>>;

function addPhysicalCables(layer:T.Object3D,board:Board,appliances:Map<string,SceneAppliance>,highlight:readonly string[],curves:CableCurves,radius:number){
 for(const c of board.cables){
  const a=appliances.get(c.a.device)?.sockets.get(c.a.port),b=appliances.get(c.b.device)?.sockets.get(c.b.port);
  if(!a||!b)continue;
  const verified=highlight.includes(c.id);
  const appearance=sceneCableAppearance(c,linkDetail(board,c).up,verified);
  const curve=sceneCableCurve(worldSocket(a),worldSocket(b),c.type==='sfp28-dac');
  curves.set(c.id,curve);
  const cable=new T.Mesh(
   new T.TubeGeometry(curve,24,radius*appearance.gauge*(verified?1.36:1),7,false),
   new T.MeshStandardMaterial({color:appearance.color,roughness:appearance.roughness,emissive:verified?0x9e7b1c:0,emissiveIntensity:verified?.45:0})
  );
  layer.add(cable);
 }
}

function verifiedCurves(highlight:readonly string[],curves:CableCurves){
 return highlight.map(id=>curves.get(id)).filter((curve):curve is T.Curve<T.Vector3>=>Boolean(curve));
}

/** The builder sends immutable x/y edits on every drag step; don't rebuild the hardware for them. */
function sameNetworkHardware(previous:Board,next:Board){
 return previous.devices.length===next.devices.length&&previous.cables===next.cables&&next.devices.every((d,i)=>{
  const peer=previous.devices[i];
  if(d===peer)return true;
  const fields=Object.keys(d) as (keyof Device)[];
  return fields.length===Object.keys(peer).length&&fields.every(k=>k==='x'||k==='y'||d[k]===peer[k]);
 });
}

function tierHeight3D(d:Device):number{
 return d.kind==='workstation'?.44:(d.kind==='router'||d.kind==='server'?.29:.165);
}

function projectAnchor(id:string,center:T.Vector3,halfH:number,cam:T.Camera,container:HTMLElement):HoverAnchor{
 const topV=center.clone().add(new T.Vector3(0,halfH,0)).project(cam);
 const botV=center.clone().add(new T.Vector3(0,-halfH,0)).project(cam);
 const midV=center.clone().project(cam);
 const w=container.clientWidth,h=container.clientHeight,offTop=container.offsetTop;
 const x=(midV.x*.5+.5)*w;
 const yTop=offTop+(1-(topV.y*.5+.5))*h;
 const yBot=offTop+(1-(botV.y*.5+.5))*h;
 return {id,x,y:(yTop+yBot)/2,topEdge:Math.min(yTop,yBot),bottomEdge:Math.max(yTop,yBot)};
}

function attachCameraPanKeys(cam:T.PerspectiveCamera,controls:OrbitControls){
 const onKey=(e:KeyboardEvent)=>{
  const tag=(document.activeElement?.tagName||'').toUpperCase();
  if(tag==='INPUT'||tag==='SELECT'||tag==='TEXTAREA')return;
  const key=e.key.toLowerCase();
  if(!['w','a','s','d'].includes(key))return;
  const forward=new T.Vector3();cam.getWorldDirection(forward);forward.y=0;
  if(forward.lengthSq()<1e-4)forward.set(0,0,-1);else forward.normalize();
  const right=new T.Vector3().crossVectors(forward,new T.Vector3(0,1,0)).normalize();
  const step=.75;
  const delta=key==='w'?forward.multiplyScalar(step):key==='s'?forward.multiplyScalar(-step):key==='d'?right.multiplyScalar(step):right.multiplyScalar(-step);
  cam.position.add(delta);controls.target.add(delta);controls.update();
 };
 window.addEventListener('keydown',onKey);
 return()=>window.removeEventListener('keydown',onKey);
}

export function RackScene({
 board,
 highlight=[],
 selected='',
 onSelect,
 onHover,
 onDismissHover,
 onInspect360,
}:{
 board:Board;
 highlight?:string[];
 selected?:string;
 onSelect?:(id:string)=>void;
 onHover?:(a:HoverAnchor)=>void;
 onDismissHover?:()=>void;
 onInspect360?:(id:string)=>void;
}){
 const ref=useRef<HTMLDivElement>(null),presetRef=useRef<(p:'iso'|'front'|'left'|'right'|'rear'|'focus')=>void>(()=>{});
 const [fallback,setFallback]=useState(false),[spin,setSpin]=useState(false),[panMode,setPanMode]=useState(false);
 const cbRef=useRef({onSelect,onHover,onDismissHover,onInspect360,selected,spin,panMode});
 cbRef.current={onSelect,onHover,onDismissHover,onInspect360,selected,spin,panMode};

 useEffect(()=>{
  const host=ref.current;if(!host)return;
  let renderer:T.WebGLRenderer;
  try{renderer=new T.WebGLRenderer({antialias:true});}catch{setFallback(true);return;}
  const scene=new T.Scene();scene.background=new T.Color(0x0b161e);
  scene.add(new T.HemisphereLight(0xe4f5ff,0x25382f,2.45));
  const key=new T.DirectionalLight(0xffffff,2.25),rearLight=new T.DirectionalLight(0x9be2cf,1.35),under=new T.DirectionalLight(0x88cbb8,.75);
  key.position.set(5,8,9);rearLight.position.set(-5,6,-8);under.position.set(0,-8,3);scene.add(key,rearLight,under);

  const offRack=board.devices.filter(d=>!d.rack);
  const cam=new T.PerspectiveCamera(42,1,.1,200),defaultTarget=new T.Vector3(0,1.25,0);
  const zDist=Math.max(5.8,(board.racks.length+(offRack.length?1.2:0))*1.48);
  cam.position.set(5.2,3.8,zDist);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio,1.6));
  renderer.outputColorSpace=T.SRGBColorSpace;
  host.appendChild(renderer.domElement);
  renderer.domElement.setAttribute('aria-label','Orbitable rack preview');

  const controls=new OrbitControls(cam,renderer.domElement);
  controls.target.copy(defaultTarget);
  controls.maxDistance=160;controls.minDistance=.75;
  controls.minPolarAngle=0;controls.maxPolarAngle=Math.PI;
  controls.enablePan=true;controls.screenSpacePanning=true;controls.panSpeed=1.25;
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  controls.enableDamping=!reduced.matches;controls.dampingFactor=.085;
  const detachKeys=attachCameraPanKeys(cam,controls);

  const centers=new Map<string,{pos:T.Vector3;halfH:number}>();
  let move:{t0:number;from:T.Vector3;to:T.Vector3;tFrom:T.Vector3;tTo:T.Vector3}|null=null;
  controls.addEventListener('start',()=>{move=null;setSpin(false);});

  presetRef.current=p=>{
   let destPos=new T.Vector3(5.2,3.8,zDist),destTarget=defaultTarget.clone();
   if(p==='front')destPos=new T.Vector3(0,1.25,zDist*1.05);
   else if(p==='left')destPos=new T.Vector3(-zDist*1.15,1.35,0);
   else if(p==='right')destPos=new T.Vector3(zDist*1.15,1.35,0);
   else if(p==='rear')destPos=new T.Vector3(0,1.25,-zDist*1.05);
   else if(p==='focus'&&cbRef.current.selected&&centers.has(cbRef.current.selected)){
    destTarget=centers.get(cbRef.current.selected)!.pos.clone();
    destPos=destTarget.clone().add(new T.Vector3(1.2,.45,2.9));
   }
   if(reduced.matches){cam.position.copy(destPos);controls.target.copy(destTarget);controls.update();}
   else move={t0:performance.now(),from:cam.position.clone(),to:destPos,tFrom:controls.target.clone(),tTo:destTarget};
  };

  const resize=()=>{if(!host.clientWidth||!host.clientHeight)return;cam.aspect=host.clientWidth/host.clientHeight;cam.updateProjectionMatrix();renderer.setSize(host.clientWidth,host.clientHeight);};
  const ro=new ResizeObserver(resize);ro.observe(host);resize();

  const box=(w:number,h:number,d:number,x:number,y:number,z:number,color:number,metal=.45,rough=.5)=>{
   const mesh=new T.Mesh(new T.BoxGeometry(w,h,d),new T.MeshStandardMaterial({color,metalness:metal,roughness:rough}));
   mesh.position.set(x,y,z);scene.add(mesh);return mesh;
  };
  const grid=new T.GridHelper(64,64,0x477565,0x213832);
  (grid.material as T.Material).transparent=true;(grid.material as T.Material).opacity=.42;
  scene.add(grid);

  const appliances=new Map<string,SceneAppliance>(),rearCenters=new Map<string,T.Vector3>(),pickables:T.Object3D[]=[],h=.09;
  for(const [i,r] of board.racks.entries()){
   const x=(i-(board.racks.length-1)/2)*1.74,top=r.units*h;
   for(const dx of [-.59,.59])for(const z of [-.57,.57])box(.06,top,.06,x+dx,top/2,z,0x526a6e,.55,.42);
   for(const y of [.035,top+.02])box(1.26,.065,1.22,x,y,0,0x33474b,.48,.48);
   for(let uIdx=4;uIdx<r.units;uIdx+=4)box(.025,.012,.02,x-.59,uIdx*h,.605,0x8fb3ad,.2,.5);

   for(const d of board.devices.filter(v=>v.rack===r.id)){
    const u=catalog[d.kind].u,y=(d.unit-1+u/2)*h;
    const appliance=sceneAppliance(d,board),{mesh}=appliance;
    if(d.reference)mesh.scale.set(.108,.082*u,.084);
    // Racked equipment is fixed to the cold aisle; board yaw is a bench-layout rotation.
    mesh.position.set(x,y,0);
    mesh.userData.deviceId=d.id;
    scene.add(mesh);pickables.push(mesh);appliances.set(d.id,appliance);
    centers.set(d.id,{pos:new T.Vector3(x,y,0),halfH:(u*h)/2+.06});
    rearCenters.set(d.id,new T.Vector3(x,y,-.52));
    if(selected===d.id){
     const sel=new T.Mesh(new T.BoxGeometry(1.18,u*h+.02,1.08),new T.MeshBasicMaterial({color:0xa2eed3,wireframe:true}));
     sel.position.set(x,y,0);scene.add(sel);
    }
   }
  }

  const offRoots=offRack.filter(d=>!d.stackOn||at(board,d.stackOn)?.rack);
  if(offRoots.length){
   const bx=-((board.racks.length+1)/2)*1.74-.35;
   const spanZ=Math.max(1.5,offRoots.length*1.25);
   box(1.38,.04,spanZ,bx,.68,0,0x2b3e45,.35,.6);
   for(const dz of [-spanZ/2+.12,spanZ/2-.12])for(const dx of [-.58,.58])box(.05,.68,.05,bx+dx,.34,dz,0x435960,.5,.45);
   offRoots.forEach((root,rIdx)=>{
    const zPos=(rIdx-(offRoots.length-1)/2)*1.2;
    const fullChain=stackChain(board,root.id);
    const chain=fullChain.slice(fullChain.findIndex(d=>d.id===root.id));
    let yCursor=.705;
    for(const d of chain){
     if(d.rack)break;
     const th=d.kind==='workstation'?.42:(d.kind==='router'||d.kind==='server'?.18:.09);
     const appliance=sceneAppliance(d,board),{mesh}=appliance;
     if(d.reference)mesh.scale.set(.105,.082,.082);
     const centerY=d.kind==='workstation'?yCursor:yCursor+th/2;
     mesh.position.set(bx,centerY,zPos);
     const yaw=T.MathUtils.degToRad(d.yaw??root.yaw??0);mesh.rotation.y=yaw;
     mesh.userData.deviceId=d.id;
     scene.add(mesh);pickables.push(mesh);appliances.set(d.id,appliance);
     centers.set(d.id,{pos:new T.Vector3(bx,centerY,zPos),halfH:th/2+.06});
     rearCenters.set(d.id,new T.Vector3(bx-Math.sin(yaw)*.46,centerY,zPos-Math.cos(yaw)*.46));
     yCursor+=th+.006;
    }
   });
  }

  const curves:CableCurves=new Map();
  // Stack backplanes are virtual links, separate from the board's physically plugged cables.
  for(const d of board.devices){
   if(!d.stackOn||!d.stackBackplane||d.kind!=='switch')continue;
   const a=rearCenters.get(d.stackOn),b=rearCenters.get(d.id);
   if(!a||!b)continue;
   const sid=`stack:${[d.id,d.stackOn].sort().join(':')}`;
   const isVer=highlight.includes(sid);
   const curve=new T.CatmullRomCurve3([a,new T.Vector3(a.x-.22,(a.y+b.y)/2,Math.min(a.z,b.z)-.18),b]);
   curves.set(sid,curve);
   scene.add(new T.Mesh(new T.TubeGeometry(curve,16,isVer?.018:.013,6,false),new T.MeshStandardMaterial({color:isVer?0xffe083:0x5ce6c8,roughness:.35,emissive:isVer?0x9e7b1c:0x1b6153,emissiveIntensity:.4})));
  }

  addPhysicalCables(scene,board,appliances,highlight,curves,.011);
  const ordered=verifiedCurves(highlight,curves);
  const pulse=new T.Mesh(new T.SphereGeometry(.038,12,12),new T.MeshBasicMaterial({color:0xfff0a6}));
  pulse.visible=ordered.length>0&&!reduced.matches;
  scene.add(pulse);

  const ray=new T.Raycaster();let down:[number,number]|null=null;
  const hitDevice=(e:MouseEvent|PointerEvent):string=>{
   const rect=renderer.domElement.getBoundingClientRect();
   ray.setFromCamera(new T.Vector2(((e.clientX-rect.left)/rect.width)*2-1,1-((e.clientY-rect.top)/rect.height)*2),cam);
   const hits=ray.intersectObjects(pickables,true);
   for(const hit of hits){
    let cur:T.Object3D|null=hit.object;
    while(cur){if(cur.userData?.deviceId)return String(cur.userData.deviceId);cur=cur.parent;}
   }
   return '';
  };
  const pDown=(e:PointerEvent)=>{down=[e.clientX,e.clientY];};
  const pMove=(e:PointerEvent)=>{
   const hid=hitDevice(e);
   renderer.domElement.style.cursor=hid?'pointer':cbRef.current.panMode?'move':'grab';
   if(hid&&centers.has(hid)){
    const c=centers.get(hid)!;
    cbRef.current.onHover?.(projectAnchor(hid,c.pos,c.halfH,cam,host));
   }
  };
  const pUp=(e:PointerEvent)=>{
   if(!down||Math.hypot(e.clientX-down[0],e.clientY-down[1])>6)return;
   const hid=hitDevice(e);
   if(hid)cbRef.current.onSelect?.(hid);
   else cbRef.current.onDismissHover?.();
  };
  const pDbl=(e:MouseEvent)=>{
   const hid=hitDevice(e);
   if(hid)cbRef.current.onInspect360?.(hid);
  };
  renderer.domElement.addEventListener('pointerdown',pDown);
  renderer.domElement.addEventListener('pointermove',pMove);
  renderer.domElement.addEventListener('pointerup',pUp);
  renderer.domElement.addEventListener('dblclick',pDbl);

  let raf=0;
  const draw=(ts:number)=>{
   controls.mouseButtons.LEFT=cbRef.current.panMode?T.MOUSE.PAN:T.MOUSE.ROTATE;
   controls.touches.ONE=cbRef.current.panMode?T.TOUCH.PAN:T.TOUCH.ROTATE;
   controls.autoRotate=cbRef.current.spin&&!reduced.matches;
   controls.autoRotateSpeed=1.3;
   if(move){
    const t=Math.min(1,(ts-move.t0)/400),f=t*t*(3-2*t);
    cam.position.lerpVectors(move.from,move.to,f);
    controls.target.lerpVectors(move.tFrom,move.tTo,f);
    if(t===1)move=null;
   }
   if(ordered.length>0&&!reduced.matches){
    const total=(ts/700)%ordered.length,seg=Math.floor(total),u=total-seg;
    pulse.position.copy(ordered[seg].getPointAt(u));
   }
   controls.update();
   renderer.render(scene,cam);
   raf=requestAnimationFrame(draw);
  };
  raf=requestAnimationFrame(draw);
  return()=>{
   detachKeys();cancelAnimationFrame(raf);ro.disconnect();controls.dispose();disposeGroup(scene);renderer.dispose();renderer.domElement.remove();
  };
 },[board,highlight,selected]);

 return <div className="stage-fill">
  <div className="scene-subbar">
   <span className="fine">360° orbit · Right/Shift-drag, WASD, or Pan mode to slide · Double-click for 360° &amp; teardown</span>
   <div className="scroll-menu" role="group" aria-label="3D rack camera">
    <button aria-pressed={panMode} onClick={()=>setPanMode(v=>!v)} disabled={fallback}>{panMode?'Pan mode (on)':'Pan mode'}</button>
    <button onClick={()=>presetRef.current('iso')} disabled={fallback}>Isometric</button>
    <button onClick={()=>presetRef.current('front')} disabled={fallback}>Cold aisle (front)</button>
    <button onClick={()=>presetRef.current('left')} disabled={fallback}>Left side</button>
    <button onClick={()=>presetRef.current('right')} disabled={fallback}>Right side</button>
    <button onClick={()=>presetRef.current('rear')} disabled={fallback}>Hot aisle (rear)</button>
    {selected&&<button onClick={()=>presetRef.current('focus')} disabled={fallback}>Focus selected</button>}
    <button aria-pressed={spin} onClick={()=>setSpin(v=>!v)} disabled={fallback}>Orbit motion</button>
   </div>
  </div>
  <div className="rack-webgl" ref={ref}>{fallback&&<p>WebGL is unavailable. Switch to rack elevations to keep building.</p>}</div>
 </div>;
}

export function NetworkScene({
 board,
 highlight,
 selected,
 onSelect,
 onMove,
 onHover,
 onDismissHover,
 onInspect360,
}:{
 board:Board;
 highlight:string[];
 selected:string;
 onSelect:(id:string)=>void;
 onMove:(id:string,x:number,y:number)=>void;
 onHover?:(a:HoverAnchor)=>void;
 onDismissHover?:()=>void;
 onInspect360?:(id:string)=>void;
}){
 const ref=useRef<HTMLDivElement>(null),presetRef=useRef<(p:'iso'|'top'|'front'|'left'|'right'|'rear'|'focus')=>void>(()=>{});
 const [fallback,setFallback]=useState(false),[spin,setSpin]=useState(false),[panMode,setPanMode]=useState(false);
 const cb=useRef({onSelect,onMove,onHover,onDismissHover,onInspect360,selected,spin,panMode});
 cb.current={onSelect,onMove,onHover,onDismissHover,onInspect360,selected,spin,panMode};
 const syncContent=useRef<((b:Board,lit:string[],pick:string)=>void)|null>(null);

 useEffect(()=>{
  const host=ref.current;if(!host)return;
  let renderer:T.WebGLRenderer;
  try{renderer=new T.WebGLRenderer({antialias:true});}catch{setFallback(true);return;}
  const scene=new T.Scene();scene.background=new T.Color(0x0b171f);
  scene.add(new T.HemisphereLight(0xe4f5ff,0x22372f,2.45));
  const sun=new T.DirectionalLight(0xffffff,2.15),fill=new T.DirectionalLight(0x7be0c3,1.05),under=new T.DirectionalLight(0x88cbb8,.75);
  sun.position.set(6,11,8);fill.position.set(-7,6,-5);under.position.set(0,-9,2);scene.add(sun,fill,under);

  const cam=new T.PerspectiveCamera(40,1,.1,240),defaultTarget=new T.Vector3(0,.3,0);
  cam.position.set(0,6.8,10.2);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio,1.6));
  renderer.outputColorSpace=T.SRGBColorSpace;
  renderer.domElement.setAttribute('aria-label','Interactive 3D network topology');
  host.appendChild(renderer.domElement);

  const controls=new OrbitControls(cam,renderer.domElement);
  controls.target.copy(defaultTarget);
  controls.maxDistance=160;controls.minDistance=.75;
  controls.minPolarAngle=0;controls.maxPolarAngle=Math.PI;
  controls.enablePan=true;controls.screenSpacePanning=true;controls.panSpeed=1.25;
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  controls.enableDamping=!reduced.matches;controls.dampingFactor=.085;
  const detachKeys=attachCameraPanKeys(cam,controls);

  const centers=new Map<string,{pos:T.Vector3;halfH:number}>();
  let move:{t0:number;from:T.Vector3;to:T.Vector3;tFrom:T.Vector3;tTo:T.Vector3}|null=null;
  controls.addEventListener('start',()=>{move=null;setSpin(false);});

  presetRef.current=p=>{
   const anchor=cb.current.selected&&centers.has(cb.current.selected)?centers.get(cb.current.selected)!.pos.clone():defaultTarget.clone();
   let destTarget=anchor.clone(),destPos=new T.Vector3(0,6.8,10.2);
   if(p==='iso'){destTarget=defaultTarget.clone();destPos=new T.Vector3(0,6.8,10.2);}
   else if(p==='top'){destTarget=defaultTarget.clone();destPos=new T.Vector3(0,14.5,.01);}
   else if(p==='front')destPos=anchor.clone().add(new T.Vector3(0,.35,7.2));
   else if(p==='left')destPos=anchor.clone().add(new T.Vector3(-8.2,.6,0));
   else if(p==='right')destPos=anchor.clone().add(new T.Vector3(8.2,.6,0));
   else if(p==='rear')destPos=anchor.clone().add(new T.Vector3(0,.35,-7.2));
   else if(p==='focus')destPos=anchor.clone().add(new T.Vector3(1.4,1.3,3.1));
   if(reduced.matches){cam.position.copy(destPos);controls.target.copy(destTarget);controls.update();}
   else move={t0:performance.now(),from:cam.position.clone(),to:destPos,tFrom:controls.target.clone(),tTo:destTarget};
  };

  const resize=()=>{if(!host.clientWidth||!host.clientHeight)return;cam.aspect=host.clientWidth/host.clientHeight;cam.updateProjectionMatrix();renderer.setSize(host.clientWidth,host.clientHeight);};
  const ro=new ResizeObserver(resize);ro.observe(host);resize();

  const grid=new T.GridHelper(72,72,0x436f66,0x1e3631);
  (grid.material as T.Material).transparent=true;(grid.material as T.Material).opacity=.44;
  scene.add(grid);

  const toWorld=(x:number,y:number):[number,number]=>[((x/W)-.5)*11.6,((y/H)-.5)*6.0];
  const toBoard=(wx:number,wz:number):[number,number]=>[Math.round(((wx/11.6)+.5)*W),Math.round(((wz/6.0)+.5)*H)];

  const nodes:T.Group[]=[],appliances=new Map<string,SceneAppliance>();
  const poses:{id:string;rootId:string;grp:T.Group;centerY:number;selBox:T.Mesh}[]=[];
  const equipment=new T.Group(),wires=new T.Group();scene.add(equipment,wires);
  const pulse=new T.Mesh(new T.SphereGeometry(.075,14,14),new T.MeshBasicMaterial({color:0xfff2ad}));
  pulse.visible=false;scene.add(pulse);
  let ordered:T.Curve<T.Vector3>[]=[],renderedBoard:Board|undefined,renderedHighlight:string[]|undefined;
  // Keep the canvas, pointer capture, camera and controls alive across selection and drag updates.
  syncContent.current=(next,lit,pick)=>{
   if(!renderedBoard||!sameNetworkHardware(renderedBoard,next)){
    disposeGroup(equipment);equipment.clear();nodes.length=0;poses.length=0;appliances.clear();centers.clear();
    for(const root of next.devices.filter(d=>!d.stackOn)){
     let yCursor=0;
     stackChain(next,root.id).forEach((d,tierIdx)=>{
      const yawRad=T.MathUtils.degToRad(d.yaw??root.yaw??0);
      const grp=new T.Group(),appliance=sceneAppliance(d,next),{mesh}=appliance;
      if(d.reference)mesh.scale.set(.125,.14,.11);
      else if(d.kind!=='workstation')mesh.scale.set(1.08,1.55,.95);
      else mesh.scale.set(1.2,1.2,1.2);
      const th=tierHeight3D(d);
      const centerY=d.kind==='workstation'?yCursor:yCursor+th/2;
      mesh.position.y=centerY;grp.add(mesh);
      if(tierIdx>0){
       for(const sx of [-.52,.52]){
        const pad=new T.Mesh(new T.BoxGeometry(.08,.018,.78),new T.MeshStandardMaterial({color:0x2b3d42,metalness:.5,roughness:.4}));
        pad.position.set(sx,yCursor+.008,0);grp.add(pad);
       }
      }
      const midY=d.kind==='workstation'?yCursor+.22:centerY;
      const selBox=new T.Mesh(new T.BoxGeometry(1.36,th+.03,1.12),new T.MeshBasicMaterial({color:0xa2eed3,wireframe:true}));
      selBox.position.y=midY;selBox.raycast=()=>{};grp.add(selBox);
      grp.rotation.y=yawRad;grp.userData.deviceId=d.id;
      equipment.add(grp);nodes.push(grp);appliances.set(d.id,appliance);
      poses.push({id:d.id,rootId:root.id,grp,centerY,selBox});
      centers.set(d.id,{pos:new T.Vector3(0,midY,0),halfH:th/2+.1});
      yCursor+=th+.016;
     });
    }
   }
   for(const {id,selBox} of poses)selBox.visible=id===pick;
   if(renderedBoard===next&&renderedHighlight===lit)return;
   renderedBoard=next;renderedHighlight=lit;
   const coords=new Map(next.devices.map(d=>[d.id,toWorld(d.x,d.y)]));
   const rearCenters=new Map<string,T.Vector3>();
   for(const {id,rootId,grp,centerY} of poses){
    const [wx,wz]=coords.get(rootId)!;
    grp.position.set(wx,0,wz);
    centers.get(id)!.pos.setX(wx).setZ(wz);
    rearCenters.set(id,grp.localToWorld(new T.Vector3(0,centerY,-.48)));
   }

   disposeGroup(wires);wires.clear();
   const curves:CableCurves=new Map();
   for(const d of next.devices){
    if(!d.stackOn||!d.stackBackplane||d.kind!=='switch')continue;
    const a=rearCenters.get(d.stackOn),b=rearCenters.get(d.id);
    if(!a||!b)continue;
    const sid=`stack:${[d.id,d.stackOn].sort().join(':')}`;
    const isVer=lit.includes(sid);
    const curve=new T.CatmullRomCurve3([a,new T.Vector3(a.x-.25,(a.y+b.y)/2,a.z-.24),b]);
    curves.set(sid,curve);
    wires.add(new T.Mesh(new T.TubeGeometry(curve,16,isVer?.032:.022,7,false),new T.MeshStandardMaterial({color:isVer?0xffe083:0x5ce6c8,roughness:.35,emissive:isVer?0x9e7b1c:0x1b6153,emissiveIntensity:.45})));
   }
   addPhysicalCables(wires,next,appliances,lit,curves,.018);
   ordered=verifiedCurves(lit,curves);
  };

  const ray=new T.Raycaster(),plane=new T.Plane(new T.Vector3(0,1,0),0),hitPt=new T.Vector3();
  let drag:{id:string;pid:number;dx:number;dz:number;last?:[number,number]}|null=null,downPt:[number,number]|null=null;
  const setRay=(e:MouseEvent|PointerEvent)=>{
   const r=renderer.domElement.getBoundingClientRect();
   ray.setFromCamera(new T.Vector2(((e.clientX-r.left)/r.width)*2-1,1-((e.clientY-r.top)/r.height)*2),cam);
  };
  const hitNode=(e:MouseEvent|PointerEvent):string=>{
   setRay(e);
   const hits=ray.intersectObjects(nodes,true);
   for(const h of hits){
    let cur:T.Object3D|null=h.object;
    while(cur){if(cur.userData?.deviceId)return String(cur.userData.deviceId);cur=cur.parent;}
   }
   return '';
  };
  const onDown=(e:PointerEvent)=>{
   if(drag)return;
   downPt=[e.clientX,e.clientY];
   if(e.button!==0||cb.current.panMode||e.shiftKey)return;
   const hid=hitNode(e);
   if(hid){
    const center=centers.get(hid)!.pos;
    if(ray.ray.intersectPlane(plane,hitPt)){
     drag={id:hid,pid:e.pointerId,dx:center.x-hitPt.x,dz:center.z-hitPt.z};
     controls.enabled=false;
     renderer.domElement.setPointerCapture(e.pointerId);
    }
    cb.current.onSelect(hid);
   }
  };
  const onMovePtr=(e:PointerEvent)=>{
   if(drag){
    if(drag.pid!==e.pointerId)return;
    if(!drag.last&&downPt&&Math.hypot(e.clientX-downPt[0],e.clientY-downPt[1])<=5)return;
    setRay(e);
    if(ray.ray.intersectPlane(plane,hitPt)){
     const [bx,by]=toBoard(hitPt.x+drag.dx,hitPt.z+drag.dz);
     if(drag.last&&bx===drag.last[0]&&by===drag.last[1])return;
     if(!drag.last)cb.current.onDismissHover?.();
     drag.last=[bx,by];
     cb.current.onMove(drag.id,bx,by);
    }
    return;
   }
   const hid=hitNode(e);
   renderer.domElement.style.cursor=hid?'grab':cb.current.panMode?'move':'default';
   if(hid&&centers.has(hid)){
    const c=centers.get(hid)!;
    cb.current.onHover?.(projectAnchor(hid,c.pos,c.halfH,cam,host));
   }
  };
  const endDrag=(e:PointerEvent)=>{
   if(drag&&drag.pid!==e.pointerId)return;
   const wasDrag=Boolean(drag);
   if(drag){drag=null;controls.enabled=true;}
   if(!wasDrag&&e.type==='pointerup'&&downPt&&Math.hypot(e.clientX-downPt[0],e.clientY-downPt[1])<=6){
    if(!hitNode(e))cb.current.onDismissHover?.();
   }
   downPt=null;
  };
  const onDbl=(e:MouseEvent)=>{
   const hid=hitNode(e);
   if(hid)cb.current.onInspect360?.(hid);
  };
  renderer.domElement.addEventListener('pointerdown',onDown);
  renderer.domElement.addEventListener('pointermove',onMovePtr);
  renderer.domElement.addEventListener('pointerup',endDrag);
  renderer.domElement.addEventListener('pointercancel',endDrag);
  renderer.domElement.addEventListener('lostpointercapture',endDrag);
  renderer.domElement.addEventListener('dblclick',onDbl);

  let raf=0;
  const draw=(ts:number)=>{
   controls.mouseButtons.LEFT=cb.current.panMode?T.MOUSE.PAN:T.MOUSE.ROTATE;
   controls.touches.ONE=cb.current.panMode?T.TOUCH.PAN:T.TOUCH.ROTATE;
   controls.autoRotate=cb.current.spin&&!reduced.matches;
   controls.autoRotateSpeed=1.2;
   if(move){
    const t=Math.min(1,(ts-move.t0)/400),f=t*t*(3-2*t);
    cam.position.lerpVectors(move.from,move.to,f);
    controls.target.lerpVectors(move.tFrom,move.tTo,f);
    if(t===1)move=null;
   }
   pulse.visible=ordered.length>0&&!reduced.matches;
   if(pulse.visible){
    const total=(ts/680)%ordered.length,seg=Math.floor(total),u=total-seg;
    pulse.position.copy(ordered[seg].getPointAt(u));
   }
   controls.update();
   renderer.render(scene,cam);
   raf=requestAnimationFrame(draw);
  };
  raf=requestAnimationFrame(draw);
  return()=>{
   syncContent.current=null;
   detachKeys();cancelAnimationFrame(raf);ro.disconnect();controls.dispose();disposeGroup(scene);renderer.dispose();renderer.domElement.remove();
  };
 },[]);
 useEffect(()=>{syncContent.current?.(board,highlight,selected);},[board,highlight,selected]);

 return <div className="stage-fill">
  <div className="scene-subbar">
   <span className="fine">Drag devices anywhere · Right/Shift-drag, WASD, or Pan mode · Double-click for 360° &amp; teardown</span>
   <div className="scroll-menu" role="group" aria-label="3D network camera">
    <button aria-pressed={panMode} onClick={()=>setPanMode(v=>!v)} disabled={fallback}>{panMode?'Pan mode (on)':'Pan mode'}</button>
    <button onClick={()=>presetRef.current('iso')} disabled={fallback}>3D Isometric</button>
    <button onClick={()=>presetRef.current('front')} disabled={fallback}>Bench front</button>
    <button onClick={()=>presetRef.current('left')} disabled={fallback}>Left side</button>
    <button onClick={()=>presetRef.current('right')} disabled={fallback}>Right side</button>
    <button onClick={()=>presetRef.current('rear')} disabled={fallback}>Rear</button>
    <button onClick={()=>presetRef.current('top')} disabled={fallback}>Top map</button>
    {selected&&<button onClick={()=>presetRef.current('focus')} disabled={fallback}>Focus selected</button>}
    <button aria-pressed={spin} onClick={()=>setSpin(v=>!v)} disabled={fallback}>Orbit motion</button>
   </div>
  </div>
  <div className="rack-webgl network-webgl" ref={ref}>{fallback&&<p>WebGL is unavailable. Use the 2D diagram to place and cable devices.</p>}</div>
 </div>;
}
