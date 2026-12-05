import {applianceMesh,disposeGroup} from './chassis';
import {useEffect,useRef,useState} from 'react';
import * as T from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {at,catalog,carrier,ports,W,H,type Board} from './board';

function portOffset(port:string,allPorts:readonly string[]):number{
 const idx=Math.max(0,allPorts.indexOf(port));
 return -.34+idx*Math.min(.14,.68/Math.max(1,allPorts.length-1));
}

export function RackScene({board,highlight=[],selected='',onSelect}:{board:Board;highlight?:string[];selected?:string;onSelect?:(id:string)=>void}){
 const ref=useRef<HTMLDivElement>(null),presetRef=useRef<(p:'iso'|'front'|'rear')=>void>(()=>{});
 const [fallback,setFallback]=useState(false);
 const cbRef=useRef(onSelect);cbRef.current=onSelect;

 useEffect(()=>{
  const host=ref.current;if(!host)return;
  let renderer:T.WebGLRenderer;
  try{renderer=new T.WebGLRenderer({antialias:true});}catch{setFallback(true);return;}
  const scene=new T.Scene();scene.background=new T.Color(0x0f1921);
  scene.add(new T.HemisphereLight(0xe4f5ff,0x25382f,2.3));
  const key=new T.DirectionalLight(0xffffff,2.2),rearLight=new T.DirectionalLight(0x9be2cf,1.2);
  key.position.set(5,8,9);rearLight.position.set(-5,6,-8);scene.add(key,rearLight);

  const cam=new T.PerspectiveCamera(42,1,.1,120),target=new T.Vector3(0,1.4,0);
  const zDist=Math.max(6.2,board.racks.length*1.55);
  cam.position.set(5.2,4.2,zDist);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio,1.6));
  renderer.outputColorSpace=T.SRGBColorSpace;
  host.appendChild(renderer.domElement);
  renderer.domElement.setAttribute('aria-label','Orbitable rack preview');

  const controls=new OrbitControls(cam,renderer.domElement);
  controls.target.copy(target);controls.maxDistance=70;controls.minDistance=1.8;
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  controls.enableDamping=!reduced.matches;controls.dampingFactor=.09;

  let move:{t0:number;from:T.Vector3;to:T.Vector3}|null=null;
  controls.addEventListener('start',()=>{move=null;});
  presetRef.current=p=>{
   const dest=p==='front'?new T.Vector3(0,1.6,zDist*1.05):p==='rear'?new T.Vector3(0,1.6,-zDist*1.05):new T.Vector3(5.2,4.2,zDist);
   if(reduced.matches){cam.position.copy(dest);controls.target.copy(target);controls.update();}
   else move={t0:performance.now(),from:cam.position.clone(),to:dest};
  };

  const resize=()=>{if(!host.clientWidth||!host.clientHeight)return;cam.aspect=host.clientWidth/host.clientHeight;cam.updateProjectionMatrix();renderer.setSize(host.clientWidth,host.clientHeight);};
  const ro=new ResizeObserver(resize);ro.observe(host);resize();

  const box=(w:number,h:number,d:number,x:number,y:number,z:number,color:number,metal=.45,rough=.5)=>{
   const mesh=new T.Mesh(new T.BoxGeometry(w,h,d),new T.MeshStandardMaterial({color,metalness:metal,roughness:rough}));
   mesh.position.set(x,y,z);scene.add(mesh);return mesh;
  };
  scene.add(new T.GridHelper(44,44,0x477565,0x233b34));

  const points=new Map<string,T.Vector3>(),pickables:T.Object3D[]=[],h=.09;
  for(const [i,r] of board.racks.entries()){
   const x=(i-(board.racks.length-1)/2)*1.72,top=r.units*h;
   for(const dx of [-.59,.59])for(const z of [-.57,.57])box(.06,top,.06,x+dx,top/2,z,0x526a6e,.55,.42);
   for(const y of [.035,top+.02])box(1.26,.065,1.22,x,y,0,0x33474b,.48,.48);
   box(1.30,.02,1.28,x,.01,0,0x223236,.3,.7);
   for(let uIdx=4;uIdx<r.units;uIdx+=4)box(.025,.012,.02,x-.59,uIdx*h,.605,0x8fb3ad,.2,.5);

   for(const d of board.devices.filter(v=>v.rack===r.id)){
    const u=catalog[d.kind].u,y=(d.unit-1+u/2)*h;
    const mesh=applianceMesh(d,board);
    if(d.reference)mesh.scale.set(.108,.082*u,.084);
    mesh.position.set(x,y,0);
    mesh.userData={deviceId:d.id};
    scene.add(mesh);pickables.push(mesh);
    if(selected===d.id){
     const sel=new T.Mesh(new T.BoxGeometry(1.18,u*h+.02,1.08),new T.MeshBasicMaterial({color:0xa2eed3,wireframe:true}));
     sel.position.set(x,y,0);scene.add(sel);
    }
    const devPorts=ports(d);
    for(const p of devPorts){
     points.set(`${d.id}:${p}`,new T.Vector3(x+portOffset(p,devPorts),y,.535));
    }
   }
  }

  const curves=new Map<string,T.CatmullRomCurve3>();
  for(const c of board.cables){
   const a=points.get(`${c.a.device}:${c.a.port}`),b=points.get(`${c.b.device}:${c.b.port}`);
   if(!a||!b||!at(board,c.a.device))continue;
   const span=Math.abs(a.x-b.x),sag=Math.min(.25,.06+span*.06),zOut=.76+Math.min(.28,span*.08);
   const curve=new T.CatmullRomCurve3([a,new T.Vector3(a.x+.12,a.y-sag,zOut),new T.Vector3(b.x-.12,b.y-sag,zOut),b]);
   curves.set(c.id,curve);
   const isVer=highlight.includes(c.id),up=carrier(board,c);
   const col=isVer?0xffe083:up?(c.media==='fiber'?0x7ad9ff:0x7ee0b1):0xe8736b;
   scene.add(new T.Mesh(new T.TubeGeometry(curve,22,isVer?.017:.012,6,false),new T.MeshStandardMaterial({color:col,roughness:.45,emissive:isVer?0x9e7b1c:0,emissiveIntensity:isVer?.45:0})));
  }

  const ordered=highlight.map(id=>curves.get(id)).filter((x):x is T.CatmullRomCurve3=>Boolean(x));
  const pulse=new T.Mesh(new T.SphereGeometry(.036,12,12),new T.MeshBasicMaterial({color:0xfff0a6}));
  pulse.visible=ordered.length>0&&!reduced.matches;
  scene.add(pulse);

  const ray=new T.Raycaster();let down:[number,number]|null=null;
  const pDown=(e:PointerEvent)=>{down=[e.clientX,e.clientY];};
  const pUp=(e:PointerEvent)=>{
   if(!down||Math.hypot(e.clientX-down[0],e.clientY-down[1])>6)return;
   const rect=renderer.domElement.getBoundingClientRect();
   ray.setFromCamera(new T.Vector2(((e.clientX-rect.left)/rect.width)*2-1,1-((e.clientY-rect.top)/rect.height)*2),cam);
   const hits=ray.intersectObjects(pickables,true);
   for(const hit of hits){
    let cur:T.Object3D|null=hit.object;
    while(cur){if(cur.userData?.deviceId){cbRef.current?.(String(cur.userData.deviceId));return;}cur=cur.parent;}
   }
  };
  renderer.domElement.addEventListener('pointerdown',pDown);
  renderer.domElement.addEventListener('pointerup',pUp);

  let raf=0;
  const draw=(ts:number)=>{
   if(move){
    const t=Math.min(1,(ts-move.t0)/420),f=t*t*(3-2*t);
    cam.position.lerpVectors(move.from,move.to,f);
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
   cancelAnimationFrame(raf);ro.disconnect();controls.dispose();disposeGroup(scene);renderer.dispose();renderer.domElement.remove();
  };
 },[board,highlight,selected]);

 return <div>
  <div className="scene-subbar" role="group" aria-label="3D rack camera">
   <span className="fine">Drag to orbit · Click racked hardware to select</span>
   <div>
    <button onClick={()=>presetRef.current('iso')} disabled={fallback}>Isometric</button>
    <button onClick={()=>presetRef.current('front')} disabled={fallback}>Cold aisle (front)</button>
    <button onClick={()=>presetRef.current('rear')} disabled={fallback}>Hot aisle (rear)</button>
   </div>
  </div>
  <div className="rack-webgl" ref={ref}>{fallback&&<p>WebGL is unavailable. Switch to rack elevations to keep building.</p>}</div>
 </div>;
}

export function NetworkScene({board,highlight,selected,onSelect,onMove}:{board:Board;highlight:string[];selected:string;onSelect:(id:string)=>void;onMove:(id:string,x:number,y:number)=>void}){
 const ref=useRef<HTMLDivElement>(null),presetRef=useRef<(p:'iso'|'top'|'front')=>void>(()=>{});
 const [fallback,setFallback]=useState(false);
 const cb=useRef({onSelect,onMove});cb.current={onSelect,onMove};

 useEffect(()=>{
  const host=ref.current;if(!host)return;
  let renderer:T.WebGLRenderer;
  try{renderer=new T.WebGLRenderer({antialias:true});}catch{setFallback(true);return;}
  const scene=new T.Scene();scene.background=new T.Color(0x0e1b22);
  scene.add(new T.HemisphereLight(0xe4f5ff,0x22372f,2.4));
  const sun=new T.DirectionalLight(0xffffff,2.1),fill=new T.DirectionalLight(0x7be0c3,1.0);
  sun.position.set(6,11,8);fill.position.set(-7,6,-5);scene.add(sun,fill);

  const cam=new T.PerspectiveCamera(40,1,.1,120);
  cam.position.set(0,8.2,9.8);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio,1.6));
  renderer.outputColorSpace=T.SRGBColorSpace;
  renderer.domElement.setAttribute('aria-label','Interactive 3D network topology');
  host.appendChild(renderer.domElement);

  const controls=new OrbitControls(cam,renderer.domElement);
  controls.target.set(0,.2,0);controls.maxDistance=36;controls.minDistance=2.5;controls.maxPolarAngle=Math.PI*.48;
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  controls.enableDamping=!reduced.matches;controls.dampingFactor=.09;

  let move:{t0:number;from:T.Vector3;to:T.Vector3}|null=null;
  controls.addEventListener('start',()=>{move=null;});
  presetRef.current=p=>{
   const dest=p==='top'?new T.Vector3(0,13.5,.01):p==='front'?new T.Vector3(0,3.2,12.2):new T.Vector3(0,8.2,9.8);
   if(reduced.matches){cam.position.copy(dest);controls.target.set(0,.2,0);controls.update();}
   else move={t0:performance.now(),from:cam.position.clone(),to:dest};
  };

  const resize=()=>{if(!host.clientWidth||!host.clientHeight)return;cam.aspect=host.clientWidth/host.clientHeight;cam.updateProjectionMatrix();renderer.setSize(host.clientWidth,host.clientHeight);};
  const ro=new ResizeObserver(resize);ro.observe(host);resize();

  const floor=new T.Mesh(new T.BoxGeometry(14,.08,7.6),new T.MeshStandardMaterial({color:0x13242b,roughness:.75}));
  floor.position.set(0,-.05,0);scene.add(floor);
  scene.add(new T.GridHelper(14,28,0x436f66,0x213a35));

  const toWorld=(x:number,y:number):[number,number]=>[((x/W)-.5)*11.6,((y/H)-.5)*6.0];
  const toBoard=(wx:number,wz:number):[number,number]=>[Math.round(((wx/11.6)+.5)*W),Math.round(((wz/6.0)+.5)*H)];

  const anchors=new Map<string,T.Vector3>(),nodes:T.Object3D[]=[];
  for(const d of board.devices){
   const [wx,wz]=toWorld(d.x,d.y);
   const grp=new T.Group();
   const mesh=applianceMesh(d,board);
   if(d.reference)mesh.scale.set(.125,.14,.11);
   else if(d.kind!=='workstation')mesh.scale.set(1.08,1.55,.95);
   else mesh.scale.set(1.2,1.2,1.2);
   const yBase=d.kind==='workstation'?0:(d.kind==='router'||d.kind==='server'?.15:.09);
   mesh.position.y=yBase;grp.add(mesh);
   if(selected===d.id){
    const ring=new T.Mesh(new T.RingGeometry(.68,.76,32),new T.MeshBasicMaterial({color:0xa2eed3,side:T.DoubleSide}));
    ring.rotation.x=-Math.PI/2;ring.position.y=.012;grp.add(ring);
   }
   grp.position.set(wx,0,wz);
   grp.userData={deviceId:d.id};
   scene.add(grp);nodes.push(grp);
   const devPorts=ports(d);
   for(const p of devPorts){
    anchors.set(`${d.id}:${p}`,new T.Vector3(wx+portOffset(p,devPorts),yBase+.02,wz+(d.kind==='workstation'?.22:.48)));
   }
  }

  const curves=new Map<string,T.CatmullRomCurve3>();
  for(const c of board.cables){
   const a=anchors.get(`${c.a.device}:${c.a.port}`),b=anchors.get(`${c.b.device}:${c.b.port}`);
   if(!a||!b)continue;
   const mid=a.clone().lerp(b,.5);mid.y+=.26+Math.min(.45,a.distanceTo(b)*.08);
   const curve=new T.CatmullRomCurve3([a,mid,b]);
   curves.set(c.id,curve);
   const isVer=highlight.includes(c.id),up=carrier(board,c);
   const col=isVer?0xffe083:up?(c.media==='fiber'?0x7ad9ff:0x7ee0b1):0xe8736b;
   scene.add(new T.Mesh(new T.TubeGeometry(curve,24,isVer?.03:.02,7,false),new T.MeshStandardMaterial({color:col,roughness:.42,emissive:isVer?0x9e7b1c:0,emissiveIntensity:isVer?.5:0})));
  }

  const ordered=highlight.map(id=>curves.get(id)).filter((x):x is T.CatmullRomCurve3=>Boolean(x));
  const pulse=new T.Mesh(new T.SphereGeometry(.075,14,14),new T.MeshBasicMaterial({color:0xfff2ad}));
  pulse.visible=ordered.length>0&&!reduced.matches;
  scene.add(pulse);

  const ray=new T.Raycaster(),plane=new T.Plane(new T.Vector3(0,1,0),0),hitPt=new T.Vector3();
  let dragId:string|null=null;
  const setRay=(e:PointerEvent)=>{
   const r=renderer.domElement.getBoundingClientRect();
   ray.setFromCamera(new T.Vector2(((e.clientX-r.left)/r.width)*2-1,1-((e.clientY-r.top)/r.height)*2),cam);
  };
  const onDown=(e:PointerEvent)=>{
   if(e.button!==0)return;
   setRay(e);
   const hits=ray.intersectObjects(nodes,true);
   for(const h of hits){
    let cur:T.Object3D|null=h.object;
    while(cur){
     if(cur.userData?.deviceId){
      dragId=String(cur.userData.deviceId);
      cb.current.onSelect(dragId);
      controls.enabled=false;
      renderer.domElement.setPointerCapture(e.pointerId);
      return;
     }
     cur=cur.parent;
    }
   }
  };
  const onMovePtr=(e:PointerEvent)=>{
   if(!dragId)return;
   setRay(e);
   if(ray.ray.intersectPlane(plane,hitPt)){
    const [bx,by]=toBoard(hitPt.x,hitPt.z);
    cb.current.onMove(dragId,bx,by);
   }
  };
  const endDrag=()=>{if(dragId){dragId=null;controls.enabled=true;}};
  renderer.domElement.addEventListener('pointerdown',onDown);
  renderer.domElement.addEventListener('pointermove',onMovePtr);
  renderer.domElement.addEventListener('pointerup',endDrag);
  renderer.domElement.addEventListener('pointercancel',endDrag);

  let raf=0;
  const draw=(ts:number)=>{
   if(move){
    const t=Math.min(1,(ts-move.t0)/420),f=t*t*(3-2*t);
    cam.position.lerpVectors(move.from,move.to,f);
    if(t===1)move=null;
   }
   if(ordered.length>0&&!reduced.matches){
    const total=(ts/680)%ordered.length,seg=Math.floor(total),u=total-seg;
    pulse.position.copy(ordered[seg].getPointAt(u));
   }
   controls.update();
   renderer.render(scene,cam);
   raf=requestAnimationFrame(draw);
  };
  raf=requestAnimationFrame(draw);
  return()=>{
   cancelAnimationFrame(raf);ro.disconnect();controls.dispose();disposeGroup(scene);renderer.dispose();renderer.domElement.remove();
  };
 },[board,highlight,selected]);

 return <div>
  <div className="scene-subbar" role="group" aria-label="3D network camera">
   <span className="fine">Drag a device to reposition · Drag floor to orbit · Active traces pulse in 3D</span>
   <div>
    <button onClick={()=>presetRef.current('iso')} disabled={fallback}>3D Isometric</button>
    <button onClick={()=>presetRef.current('top')} disabled={fallback}>Top map</button>
    <button onClick={()=>presetRef.current('front')} disabled={fallback}>Bench front</button>
   </div>
  </div>
  <div className="rack-webgl network-webgl" ref={ref}>{fallback&&<p>WebGL is unavailable. Use the 2D diagram to place and cable devices.</p>}</div>
 </div>;
}
