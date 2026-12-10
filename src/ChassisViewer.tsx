import {SPRING,springAt,springDuration} from './motion/index';
import {attach3dContext,emit3dSelect} from './motion/scene3dEvents';
import {tactileTick,onTactileWake} from './graphics/tactile';
import {studioStage,type StudioStage} from './graphics/studioStage';
import {syncHalos,halosOf} from './graphics/pbr';
import {ledTableHz} from './ledMeaning';
import {portDisplayName} from './portNames';
const SETTLE_S=springDuration(SPRING.settle);
import {inspectCords,portHighlight} from './sceneCableAnchors';
import {hlTokens} from './graphics/hlTokens';
import {applyStudio} from './studioLight';
import {partDragGate} from './poses';
import {applySwapPose,resetSwapPoses,swapPartAt,swapTargets,worldPerMetre,type SwapPart,type SwapPose} from './chassis';
import {useEffect,useMemo,useRef,useState} from 'react';
import {silhouetteGlow,renderGlows} from './motion/glow';
import * as T from 'three';
import {RigControls} from './rigControls';
import {applyDisassembly,applyPortLive,disposeGroup,inspectMesh,meshUsesPanel,panelAssemblies,panelFanCount,panelInspectAnchors,type PanelAnchor} from './chassis';
import {deviceModelLabel,internalAssemblies,realPortName,references,type Reference} from './references';
import {physicalPortPositions} from './physicalPorts';
import {equipmentCategories} from './tool-categories';
import {at,cableLabel,catalog,carrier,ports,type Board,type Device} from './board';
import {hardwareCoach,hasDualPsu,portOptic,psuPair,transceivers,opticsForPort,type OpticKind,psuBays} from './hardware';
const cableAtPort=(b:Board,d:Device,p:string)=>b.cables.some(c=>(c.a.device===d.id&&c.a.port===p)||(c.b.device===d.id&&c.b.port===p));

type View='orbit'|'front'|'left'|'right'|'rear'|'top'|'bottom'|'focus';
type Category='all'|'ports'|'modules'|'internals'|'power';

/** v45 QA: seat the 360° turntable under the chassis and under where its cords end (they rest on the stage, never dangle off it). */
function fitStage(api:{stage?:StudioStage},mesh:T.Object3D,cords:T.Object3D|null){if(!api.stage)return;const b=new T.Box3().setFromObject(mesh);if(cords){const cb=new T.Box3().setFromObject(cords);if(!cb.isEmpty())b.min.y=Math.min(b.min.y,cb.min.y);}api.stage.fit(b);}
export function ChassisViewer({board,device,onPatch,initialDisassemble=0,onComponent,selectedComponent,swapPose,onPartDrag,onPortHover}:{/** Pointer enters a port socket (port name) or leaves it (null). */onPortHover?:(deviceId:string,port:string|null,/** v40: the socket's projected screen rect (viewport px) for the port card */rect?:{x:number;y:number;w:number;h:number})=>void;board:Board;device:Device;onPatch:(delta:Partial<Device>,message:string)=>void;initialDisassemble?:number;/** Pose one field-replaceable part (poses.ts stage → PartPose); null/undefined = everything seated. */swapPose?:SwapPose|null;/** Fired while the learner drags a swappable part (PSU, fan, optic, line card) along its insertion axis: deltaM > 0 = pulled out. */onPartDrag?:(deviceId:string,part:SwapPart,slot:string,deltaM:number)=>void;/** Hover/click on any anatomy part (LED, PSU, fan, console, button, module…) by deviceComponents() id. */onComponent?:(device:string,componentId:string)=>void;/** Highlights this component id. */selectedComponent?:string}){
 const compCb=useRef(onComponent);compCb.current=onComponent;const hovCb=useRef(onPortHover);hovCb.current=onPortHover;const swapRef=useRef(swapPose);swapRef.current=swapPose;const dragCb=useRef(onPartDrag);dragCb.current=onPartDrag;const selCompRef=useRef(selectedComponent);selCompRef.current=selectedComponent;
 const host=useRef<HTMLDivElement>(null),canvasLabels=useRef<Record<string,HTMLButtonElement|null>>({});
 const renderRef=useRef<{scene:T.Scene;camera:T.PerspectiveCamera;group:T.Group;renderer:T.WebGLRenderer;controls:RigControls;stage?:StudioStage}|null>(null),spinRef=useRef(false),labelsRef=useRef(false),physicalRef=useRef(physicalPortPositions(device));
 const [webglFailed,setWebglFailed]=useState(false),[view,setView]=useState<View>('orbit'),[spin,setSpin]=useState(false),[labels,setLabels]=useState(false),[explode,setExplode]=useState(initialDisassemble),[category,setCategory]=useState<Category>('ports'),[selected,setSelected]=useState('');
 spinRef.current=spin;labelsRef.current=labels;
 const reduced=useRef(false);
 const physical=useMemo(()=>physicalPortPositions(device),[device.kind,device.reference,device.modelKey]);
 const parts=useMemo(()=>panelAssemblies(device)??internalAssemblies(device.kind),[device.kind,device.modelKey,device.reference]);
 // Panel-driven models: label/focus anchors come from the same jacks the 3D mesh draws (front or rear face).
 const anchors=useMemo(()=>panelInspectAnchors(device,board),[device.kind,device.modelKey,device.reference]);
 const anchorsRef=useRef<Map<string,PanelAnchor>>(anchors);anchorsRef.current=anchors;
 const groups=useMemo(()=>equipmentCategories(device.kind,device.reference),[device.kind,device.reference]);
 const available=ports(device),psus=psuPair(device),coach=hardwareCoach(board,device,selected);
 const selectedPort=available.includes(selected),part=parts.find(p=>p.id===selected);
 const cable=selectedPort?board.cables.find(c=>(c.a.device===device.id&&c.a.port===selected)||(c.b.device===device.id&&c.b.port===selected)):undefined;
 const other=cable?at(board,cable.a.device===device.id?cable.b.device:cable.a.device):undefined;
 const psuIndex=selected==='PSU 1'?0:selected==='PSU 2'?1:-1,fanIndex=Number(selected.match(/^Fan (\d+)$/)?.[1]??0);
 const fanCount=meshUsesPanel(device)?panelFanCount(device):device.kind==='server'?6:device.kind==='switch'?references[device.reference??'nexus-93180yc-fx3'].fans:hasDualPsu(device.kind)?4:0;
 useEffect(()=>{physicalRef.current=physical;},[physical]);
 useEffect(()=>{setExplode(initialDisassemble);setView('orbit');setSelected(ports(device).find(p=>p.startsWith('Fo'))??ports(device)[0]??'Cu1');},[device.id,initialDisassemble]);
 useEffect(()=>{reduced.current=matchMedia('(prefers-reduced-motion: reduce)').matches;},[]);

 useEffect(()=>{
  const mount=host.current;if(!mount)return;
  let renderer:T.WebGLRenderer;
  try{renderer=new T.WebGLRenderer({antialias:true,alpha:false});}catch{setWebglFailed(true);return;}
  if(!(import.meta as unknown as {env?:{DEV?:boolean}}).env?.DEV)renderer.debug.checkShaderErrors=false;
  setWebglFailed(false);
  const scene=new T.Scene();scene.background=new T.Color(0x23313a);
  const camera=new T.PerspectiveCamera(38,1,.08,180),group=new T.Group();scene.add(group);
  renderer.toneMapping=T.ACESFilmicToneMapping;renderer.toneMappingExposure=1;renderer.outputColorSpace=T.SRGBColorSpace;
  const studio=applyStudio(scene,renderer,{span:14,exposure:1.15,env:1.05,shadows:false});void studio;
  const grid=new T.GridHelper(44,44,0x3f6c65,0x213b35);grid.position.y=-1.32;(grid.material as T.Material).transparent=true;(grid.material as T.Material).opacity=.08;scene.add(grid);
  const stage=studioStage(scene); // v45: seamless studio backdrop + satin turntable + contact shadow (re-fit per chassis)
  renderer.setPixelRatio(Math.min(devicePixelRatio,1.6));renderer.outputColorSpace=T.SRGBColorSpace;renderer.domElement.setAttribute('aria-label',`${deviceModelLabel(device)} 360-degree hardware and port inspection`);mount.appendChild(renderer.domElement);
  const controls=new RigControls(camera,renderer.domElement,{surfaces:()=>scene,minPolar:.12,maxPolar:Math.PI-.12, /* QA39 A-17: no top-down pole where drags spin in place */
   // keep a press on the part the swap bench has open (it drags at once); everything else orbits until partDragGate says drag
   canDrag:e=>{const sp=swapRef.current;if(!sp||!dragCb.current)return true;ray.setFromCamera(ndc(e),camera);const h=ray.intersectObject(group,true).map(x=>swapPartAt(x.object)).find(Boolean);return !(h&&h.part===sp.part&&String(h.slot)===String(sp.slot));},
   front:new T.Vector3(0,0,1),selection:()=>new T.Box3().setFromObject(group),pick:(x,y)=>{const r=renderer.domElement.getBoundingClientRect();ray.setFromCamera(new T.Vector2(((x-r.left)/r.width)*2-1,1-((y-r.top)/r.height)*2),camera);const h=ray.intersectObject(group,true)[0];if(!h)return undefined;let o:T.Object3D=h.object;while(o.parent&&o.parent!==group&&!o.userData?.slot&&!o.userData?.component)o=o.parent;return new T.Box3().setFromObject(o);}});controls.enablePan=true;controls.screenSpacePanning=true;controls.minDistance=.8;controls.maxDistance=75;controls.minPolarAngle=0;controls.maxPolarAngle=Math.PI;controls.enableDamping=!reduced.current;
  renderRef.current={scene,camera,group,renderer,controls,stage};
  const z=device.reference?references[device.reference].ratio*5:device.modelKey==='c9300-48p'?2.22:device.kind==='workstation'?-1.95:device.kind==='patch'?2.4:5.6;
  const rendererLabels=physical.map(p=>{const object=new T.Object3D(),a=anchorsRef.current.get(p.label);if(a)object.position.set(a.x,a.y,a.z);else object.position.set(device.kind==='workstation'?2.1:p.x,device.kind==='workstation'?.92:p.y,z);group.add(object);return [p.label,object] as const;});
  const resize=()=>{const w=mount.clientWidth,h=mount.clientHeight;if(!w||!h)return;camera.aspect=w/h;camera.updateProjectionMatrix();renderer.setSize(w,h);};
  const observer=new ResizeObserver(resize);observer.observe(mount);resize();
  // Component picking: hover outline, click → onComponent.
  const ray=new T.Raycaster(),hlMat=new T.MeshBasicMaterial({color:0xfacc15,wireframe:true,transparent:true,opacity:.95,depthTest:false});
  // v40: parts glow along their own silhouette (hover soft blue, selected green with a short pulse) instead of wire boxes
  void hlMat;const tk=hlTokens(),hover=silhouetteGlow(tk.hover.getHex(),{strength:.55,radius:2+tk.thicknessPx*2}),sel=silhouetteGlow(tk.selected.getHex(),{pulse:true,reduced:()=>reduced.current,radius:2+tk.thicknessPx*2});scene.add(hover.obj,sel.obj);
  const fit=(m:T.Mesh,target:T.Object3D|undefined)=>{if(!target){m.visible=false;return;}const b=new T.Box3().setFromObject(target,true);if(b.isEmpty()){m.visible=false;return;}const sz=b.getSize(new T.Vector3());m.scale.set(sz.x*1.25+.02,sz.y*1.25+.02,sz.z*1.25+.02);b.getCenter(m.position);m.visible=true;};
  const compAt=(e:PointerEvent|MouseEvent)=>{if(!compCb.current)return;const r=renderer.domElement.getBoundingClientRect();ray.setFromCamera(new T.Vector2(((e.clientX-r.left)/r.width)*2-1,1-((e.clientY-r.top)/r.height)*2),camera);
   for(const h of ray.intersectObject(group,true)){if(h.object.userData?.component)return h.object;}return undefined;};
  let down:[number,number]|null=null;
  // Part drag: project the pointer travel onto the part's insertion axis (screen space) and report metres.
  let drag:{part:SwapPart;slot:string;x:number;y:number;sx:number;sy:number;pxPerM:number}|null=null;
  // A press on a part only arms a drag (press-and-hold, then move along the insertion axis); otherwise the gesture orbits.
  let pend:({part:SwapPart;slot:string;x:number;y:number;sx:number;sy:number;pxPerM:number}&{t0:number;open:boolean;pid:number})|null=null;
  const ndc=(e:PointerEvent)=>{const r=renderer.domElement.getBoundingClientRect();return new T.Vector2(((e.clientX-r.left)/r.width)*2-1,1-((e.clientY-r.top)/r.height)*2);};
  const toPx=(v:T.Vector3)=>{const p=v.clone().project(camera),r=renderer.domElement.getBoundingClientRect();return new T.Vector2((p.x+1)/2*r.width,(1-p.y)/2*r.height);};
  const onMove=(e:PointerEvent)=>{
   if(pend){const g=partDragGate(pend,performance.now(),e.clientX,e.clientY);if(g==='orbit')pend=null;else if(g==='drag'){drag=pend;pend=null;controls.enabled=false;renderer.domElement.setPointerCapture?.(e.pointerId);}else return;}
   if(drag){const dx=e.clientX-drag.x,dy=e.clientY-drag.y,dm=(dx*drag.sx+dy*drag.sy)/drag.pxPerM;dragCb.current?.(device.id,drag.part,drag.slot,Math.round(dm*1000)/1000);return;}
   if(controls.active){hover.set(undefined);return;} // camera moving: no hover picking
   const o=compAt(e);hover.set(o&&o!==sel.target?o:undefined);
   // port hover: the socket bore (userData.socket) or its port group (userData.slot)
   let port:string|null=null,hit:T.Object3D|null=null;if(hovCb.current){ray.setFromCamera(ndc(e),camera);for(const h of ray.intersectObject(group,true)){if(!shown(h.object))continue;let x:T.Object3D|null=h.object;while(x&&x!==group){const u=x.userData;if(typeof u?.socket==='string'){port=u.socket;hit=x;break;}if(u?.mapped&&typeof u.slot==='string'){port=u.slot;hit=x;break;}x=x.parent;}break;} // the first VISIBLE surface decides (raycasts also hit hidden parts)
    if(port!==lastPort){lastPort=port;
     // v49: the hovered socket gets the aperture highlight (translucent fill + inset outline, token colours) — never a box
     if(portHl){portHl.removeFromParent();disposeGroup(portHl);portHl=null;}
     if(port&&hit instanceof T.Mesh&&typeof hit.userData?.socket==='string'){try{portHl=portHighlight({mesh:hit,side:(hit.userData.side as 'front'|'rear')??'front'} as never,0,false);}catch{portHl=null;}}
     // v40 port card: project the socket's box to a screen rect so the card sits beside the port, never over it
     let rect:{x:number;y:number;w:number;h:number}|undefined;if(port&&hit){const bb=new T.Box3().setFromObject(hit),cr=renderer.domElement.getBoundingClientRect();let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;
      for(let k=0;k<8;k++){const v=new T.Vector3(k&1?bb.max.x:bb.min.x,k&2?bb.max.y:bb.min.y,k&4?bb.max.z:bb.min.z).project(camera);const sx=cr.left+(v.x+1)/2*cr.width,sy=cr.top+(1-v.y)/2*cr.height;x0=Math.min(x0,sx);y0=Math.min(y0,sy);x1=Math.max(x1,sx);y1=Math.max(y1,sy);}
      if(Number.isFinite(x0))rect={x:x0,y:y0,w:Math.max(4,x1-x0),h:Math.max(4,y1-y0)};}
     hovCb.current(device.id,port,rect);}}
   renderer.domElement.style.cursor=o||port?'pointer':'';};
  const shown=(o:T.Object3D)=>{for(let x:T.Object3D|null=o;x;x=x.parent)if(!x.visible)return false;const m=(o as T.Mesh).material as T.Material|undefined;return !m||(m.visible!==false&&!(m.transparent&&m.opacity<.05));};
  let lastPort:string|null=null,focusedComp:string|undefined=undefined,portHl:T.Group|null=null;
  // QA hook (v41): the 360° view's port sockets in client px, and whether a ray there hits that socket (port card surface)
  const probe=()=>{const cr=renderer.domElement.getBoundingClientRect(),out:{scene:string;device:string;port:string;x:number;y:number;visible:boolean}[]=[],seen=new Set<string>();camera.updateMatrixWorld();group.updateMatrixWorld(true);
   group.traverse(o=>{const u=o.userData,p=typeof u?.socket==='string'?u.socket:u?.mapped&&typeof u.slot==='string'?u.slot:undefined;if(typeof p!=='string'||seen.has(p))return;seen.add(p);const c=new T.Box3().setFromObject(o).getCenter(new T.Vector3()).project(camera);
    let visible=false;if(Math.abs(c.x)<=1&&Math.abs(c.y)<=1&&c.z<1){ray.setFromCamera(new T.Vector2(c.x,c.y),camera);for(const h of ray.intersectObject(group,true)){if(!shown(h.object))continue;let x:T.Object3D|null=h.object,s2:string|undefined;while(x&&x!==group){const xu=x.userData;if(typeof xu?.socket==='string'){s2=xu.socket;break;}if(xu?.mapped&&typeof xu.slot==='string'){s2=xu.slot;break;}x=x.parent;}visible=s2===p;break;}}
    out.push({scene:'chassis',device:device.id,port:p,x:Math.round(cr.left+(c.x+1)/2*cr.width),y:Math.round(cr.top+(1-c.y)/2*cr.height),visible});});return out;};
  (window as unknown as {__atlas360Ports?:unknown}).__atlas360Ports=probe;
  const onDown=(e:PointerEvent)=>{down=[e.clientX,e.clientY];
   if(!dragCb.current)return;ray.setFromCamera(ndc(e),camera);
   for(const h of ray.intersectObject(group,true)){const sp=swapPartAt(h.object);if(!sp)continue;const {axis}=swapTargets(group,sp.part,sp.slot),k=worldPerMetre(group);
    const a=toPx(h.point),b=toPx(h.point.clone().addScaledVector(axis,k*.1)),d=b.clone().sub(a),len=d.length();if(len<1)break;
    const sp0=swapRef.current,open=Boolean(sp0&&sp0.part===sp.part&&String(sp0.slot)===String(sp.slot));
    pend={...sp,x:e.clientX,y:e.clientY,sx:d.x/len,sy:d.y/len,pxPerM:len/.1,t0:performance.now(),open,pid:e.pointerId};
    if(open){drag=pend;pend=null;controls.enabled=false;renderer.domElement.setPointerCapture?.(e.pointerId);}break;}
  };
  const onUp=(e:PointerEvent)=>{pend=null;if(drag){drag=null;controls.enabled=true;down=null;return;}if(!down||Math.hypot(e.clientX-down[0],e.clientY-down[1])>5){down=null;return;}down=null;const o=compAt(e);if(o){compCb.current?.(device.id,String(o.userData.component));controls.focusPart(new T.Box3().setFromObject(o));}};
  // v50: right-click / double-click in the 360° view → the shared context menu / selection (device = the inspected one; port = socket under the cursor)
  const portAt=(e:MouseEvent):string|null=>{const rc=renderer.domElement.getBoundingClientRect();ray.setFromCamera(new T.Vector2(((e.clientX-rc.left)/rc.width)*2-1,1-((e.clientY-rc.top)/rc.height)*2),camera);for(const h of ray.intersectObject(group,true)){if(!shown(h.object))continue;let x:T.Object3D|null=h.object;while(x&&x!==group){const u=x.userData;if(typeof u?.socket==='string')return u.socket;if(u?.mapped&&typeof u.slot==='string')return u.slot;x=x.parent;}break;}return null;};
  const unCtx=attach3dContext(renderer.domElement,'360',e=>{const p=portAt(e);return p?{device:device.id,port:{device:device.id,port:p}}:{device:device.id};});
  const onDbl360=(e:MouseEvent)=>{const p=portAt(e);emit3dSelect(p?{view:'360',kind:'port',id:device.id,port:p,x:e.clientX,y:e.clientY,via:'dblclick'}:{view:'360',kind:'device',id:device.id,x:e.clientX,y:e.clientY,via:'dblclick'});};renderer.domElement.addEventListener('dblclick',onDbl360);
  renderer.domElement.addEventListener('pointermove',onMove);renderer.domElement.addEventListener('pointerdown',onDown);renderer.domElement.addEventListener('pointerup',onUp);
  let frame=0,haloTick=0;const unwake=onTactileWake(()=>{});
  const animate=()=>{const now=performance.now();
   {let target:T.Object3D|undefined;const id=selCompRef.current;if(id)group.traverse(o=>{if(!target&&o.userData?.component===id)target=o;});sel.set(target);sel.tick(performance.now());sel.sync();hover.sync();
    // Anatomy panel selection → glide the camera to that part (once per selection)
    if(id!==focusedComp){focusedComp=id;if(target)controls.focusPart(new T.Box3().setFromObject(target));}}
   // Blinking LEDs (beacon, booting) at ~2 Hz; pull-out/seat tweens for PSU and fan bays.
   tactileTick(now);   if(++haloTick%4===0)syncHalos(halosOf(group.children[0]??group));group.traverse(o=>{if(o.userData?.blinkLed)o.visible=reduced.current||Math.floor(now*((o.userData.blinkHz as number)||(o.userData.ledDev&&o.userData.statusLed?(o.userData.blinkHz=ledTableHz(o.userData.ledDev,String(o.userData.statusLed),String(o.userData.ledLook??''))):0)||2)*2/1000)%2===0;const tw=o.userData?.tween as {t0:number;from:T.Vector3;to:T.Vector3}|undefined;if(tw){const el=(now-tw.t0)/1000,f=el>=SETTLE_S?1:el/SETTLE_S,k=f>=1?1:springAt(SPRING.settle,el);/* shared motion spring (src/motion) */o.position.lerpVectors(tw.from,tw.to,k);if(f>=1)delete o.userData.tween;}});
   controls.autoRotate=spinRef.current&&!reduced.current;controls.autoRotateSpeed=1.6;controls.update();grid.visible=camera.position.y>grid.position.y+.05; /* free orbit below: hide the floor grid */renderer.render(scene,camera);renderGlows(renderer,camera,[hover,sel]);if(labelsRef.current){for(const p of physicalRef.current){const el=canvasLabels.current[p.label];if(!el)continue;const pa=anchorsRef.current.get(p.label),anchor=(pa?new T.Vector3(pa.x,pa.y,pa.z):new T.Vector3(p.x,p.y,device.kind==='patch'?2.4:5.7)).project(camera);const visible=anchor.z>-1&&anchor.z<1&&anchor.x>-.98&&anchor.x<.98&&anchor.y>-.97&&anchor.y<.97;el.style.visibility=visible?'visible':'hidden';if(visible)el.style.transform=`translate(-50%,-50%) translate(${((anchor.x*.5+.5)*mount.clientWidth).toFixed(0)}px,${((1-anchor.y)*.5*mount.clientHeight).toFixed(0)}px)`;}}frame=requestAnimationFrame(animate);};frame=requestAnimationFrame(animate);
  return()=>{unCtx();renderer.domElement.removeEventListener('dblclick',onDbl360);unwake();renderer.domElement.removeEventListener('pointermove',onMove);renderer.domElement.removeEventListener('pointerdown',onDown);renderer.domElement.removeEventListener('pointerup',onUp);cancelAnimationFrame(frame);observer.disconnect();controls.dispose();disposeGroup(scene);renderer.dispose();renderer.domElement.remove();renderRef.current=null;};
 },[device.id,device.kind,device.modelKey,device.reference]);
 // Rebuild the mesh only when its structure changes (model, FRUs, power); port LEDs and plugs update in place.
 const structKey=`${device.id}|${device.kind}|${device.modelKey??''}|${device.reference??''}|${device.psus?.join()??''}|${device.pulledFan??''}|${device.power}|${JSON.stringify(device.hw??{})}|${device.airflow??''}`;
 const pulledRef=useRef(new Set<string>());
 const cordsRef=useRef<T.Group|null>(null);
 // cords follow cabling changes without a chassis rebuild
 useEffect(()=>{const api=renderRef.current,mesh=meshRef.current;if(!api||!mesh)return;const cords=inspectCords(mesh,board,device);api.scene.add(cords);if(cordsRef.current){cordsRef.current.removeFromParent();disposeGroup(cordsRef.current);}cordsRef.current=cords;fitStage(api,mesh,cords);},[board.cables,board.serviceCables,device.id]);
 const meshRef=useRef<T.Group|null>(null),boardRef=useRef(board),deviceRef=useRef(device);boardRef.current=board;deviceRef.current=device;
 useEffect(()=>{
  const api=renderRef.current;if(!api)return;while(api.group.children.length){const child=api.group.children[0];api.group.remove(child);disposeGroup(child);}
  const mesh=inspectMesh(deviceRef.current,boardRef.current);mesh.name='inspectable-chassis';api.group.add(mesh);meshRef.current=mesh;
  {const cords=inspectCords(mesh,boardRef.current,deviceRef.current);cords.userData.noExplode=true;api.scene.add(cords);cordsRef.current?.removeFromParent();if(cordsRef.current)disposeGroup(cordsRef.current);cordsRef.current=cords;}
  fitStage(api,mesh,cordsRef.current); // v45 QA: the turntable sits under the chassis AND the cord ends — cables rest on the stage
  api.controls.setBounds(new T.Box3().setFromObject(api.group).expandByScalar(2));applyDisassembly(api.group,explode);
  try{api.renderer.compile(api.scene,api.camera);}catch{/* shader warm-up: the first render compiles otherwise */}
  // Animate bays that were just pulled (slide out) or reseated (slide in); skipped under reduced motion.
  const prev=pulledRef.current,next=new Set<string>(),now=performance.now();
  mesh.traverse(o=>{const p=o.userData?.pull as {dir:number[];out:boolean}|undefined;if(!p)return;const key=`${deviceRef.current.id}|${o.name}`,dir=new T.Vector3().fromArray(p.dir);
   if(p.out)next.add(key);if(reduced.current)return;
   if(p.out&&!prev.has(key))o.userData.tween={t0:now,from:o.position.clone().sub(dir),to:o.position.clone()};
   else if(!p.out&&prev.has(key))o.userData.tween={t0:now,from:o.position.clone().add(dir),to:o.position.clone()};});
  pulledRef.current=next;
 },[structKey,webglFailed]);
 useEffect(()=>{const mesh=meshRef.current;if(mesh&&mesh.parent)applyPortLive(mesh,board,device);},[board,device]);
 useEffect(()=>{const api=renderRef.current;if(api)applyDisassembly(api.group,explode);},[explode]);
 // Swap pose: re-applied whenever it changes or the chassis mesh is rebuilt (board/device change).
 useEffect(()=>{const mesh=meshRef.current;if(!mesh)return;const sp=swapRef.current;if(sp&&sp.deviceId===device.id)applySwapPose(mesh,sp);else resetSwapPoses(mesh);},[swapPose,board,device]);
 useEffect(()=>{
  const api=renderRef.current;if(!api)return;
  const poses:Record<View,T.Vector3>={orbit:new T.Vector3(9,6,16),front:new T.Vector3(0,.05,18),left:new T.Vector3(-18,.1,0),right:new T.Vector3(18,.1,0),rear:new T.Vector3(0,.05,-18),top:new T.Vector3(0,18,.1),bottom:new T.Vector3(0,-18,.1),focus:new T.Vector3(0,.05,18)};
  // Frame the chassis to ~70% of the view along the chosen direction.
  const box=new T.Box3().setFromObject(api.group),c=box.isEmpty()?new T.Vector3():box.getCenter(new T.Vector3()),r=box.isEmpty()?6:Math.max(.8,box.getSize(new T.Vector3()).length()/2);
  const dist=r/Math.sin(T.MathUtils.degToRad(api.camera.fov)/2)/1.18*.82;
  api.controls.target.copy(c);api.camera.position.copy(c).add(poses[view].clone().normalize().multiplyScalar(dist));api.controls.update();
 },[view,device.id,structKey]);
 const focus=(key:string)=>{
  setSelected(key);const api=renderRef.current;if(!api)return;
  let anchor:{x:number;y:number;z:number;side?:string}|undefined;const physicalPort=physical.find(p=>p.label===key||p.slot===key);
  const panelAnchor=anchors.get(key)??(physicalPort?anchors.get(physicalPort.label):undefined);
  if(panelAnchor)anchor=panelAnchor;
  else if(physicalPort)anchor={x:physicalPort.x,y:physicalPort.y,z:device.kind==='patch'?2.4:5.7,side:'front'};
  if(!anchor){api.group.traverse(o=>{if(o.userData?.slot===key&&o.userData?.anchor){const [x,y,z]=o.userData.anchor as [number,number,number];anchor={x,y,z,side:o.userData.side};}});}
  if(!anchor)return;const target=new T.Vector3(anchor.x,anchor.y,anchor.z);
  api.controls.target.copy(target);api.camera.position.copy(target.clone().add(new T.Vector3(anchor.side==='rear'?-.5:.5,.5,anchor.side==='rear'?-3:3)));api.controls.update();
 };
 const categories=groups.filter(g=>g.id==='inside'?true:g.id==='ports'?true:g.id==='modules'?true:g.id==='power'?true:false).map(g=>({...g,id:g.id==='inside'?'internals':g.id as Category}));
 return <section className="chassis-reference" aria-label="360-degree real-name hardware and disassembly inspector">
  <header className="chassis-header"><div className="chassis-title-row"><div><span className="tag">{deviceModelLabel(device).toUpperCase()} · INTERACTIVE HARDWARE</span><h2>{deviceModelLabel(device)} · {device.name}</h2></div><button aria-pressed={labels} onClick={()=>setLabels(x=>!x)}>{labels?'Hide port labels':'Show port labels'}</button></div>
   <div className="scroll-menu" role="group" aria-label="Hardware camera views"><b>VIEW</b>{(['orbit','front','left','right','rear','top','bottom'] as const).map(v=><button key={v} aria-pressed={view===v} onClick={()=>setView(v)}>{v==='orbit'?'360° orbit':v[0].toUpperCase()+v.slice(1)}</button>)}<button aria-pressed={spin} onClick={()=>setSpin(x=>!x)}>Spin</button></div>
   <div className="scroll-menu" role="group" aria-label="Disassembly stages"><b>DISASSEMBLE</b>{([[0,'Assembled'],[.36,'Cover'],[.72,'Modules'],[1,'Exploded']] as const).map(([v,t])=><button key={t} aria-pressed={Math.abs(explode-v)<.07} onClick={()=>setExplode(v)}>{t}</button>)}<label>Spread <input aria-label="Disassembly spread" type="range" min="0" max="100" value={Math.round(explode*100)} onChange={e=>setExplode(Number(e.target.value)/100)}/></label></div>
  </header>
  <div className="hardware-view chassis-canvas"><div className="chassis-renderer" ref={host}>{webglFailed&&<p>3D rendering unavailable. Device, port and disassembly controls remain available below.</p>}</div>{labels&&!webglFailed&&<div className="port-callout-layer" aria-label="Real-name physical ports">{physical.map(p=><button key={p.label} ref={el=>{canvasLabels.current[p.label]=el;}} aria-label={p.label} title={`${p.label}${p.slot?` · simulator alias ${p.slot}`:''}`} onClick={()=>focus(p.slot??p.label)}>{p.label.match(/(\d+)$/)?.[1]??p.label.replace('Ethernet1/','Eth1/')}</button>)}</div>}</div>
  <div className="chassis-workbench"><div className="category-strip" aria-label="Hardware tool categories">{categories.map(c=><button key={c.id} aria-pressed={category===c.id} onClick={()=>setCategory(c.id)}>{c.label} · {c.count}</button>)}</div>
   <label className="category-select">Equipment group <select aria-label="Hardware scroll menu" value={category} onChange={e=>setCategory(e.target.value as Category)}>{categories.map(c=><option key={c.id} value={c.id}>{c.label} · {c.count}</option>)}</select></label>
   <div className="part-list-scroll">
    {(category==='ports'||category==='all')&&<section><h3>Physical ports &amp; interfaces</h3><div className="component-chip-scroll">{physical.map(p=><button key={p.label} onClick={()=>focus(p.slot??p.label)}>{p.label}</button>)}</div></section>}
    {(category==='modules'||category==='all')&&<section><h3>Transceivers &amp; replaceable modules</h3><div className="component-chip-scroll">{available.filter(p=>device.kind!=='patch'&&opticsForPort(device,p).length>0).map(p=><label key={p}>{realPortName(device,p)}<select aria-label={`${realPortName(device,p)} transceiver`} value={device.optics?.[p]??(cableAtPort(board,device,p)?portOptic(device,p):'empty')} onChange={e=>onPatch({optics:{...device.optics,[p]:e.target.value as OpticKind}},`${device.name} ${realPortName(device,p)} optic changed.`)}>{/* every module that fits this cage (class, rate and connector), plus Empty */}{opticsForPort(device,p).map(id=><option key={id} value={id}>{transceivers[id].label}</option>)}</select></label>)}{categories.find(c=>c.id==='modules')?.children.map(item=><button key={item}>{item}</button>)}</div></section>}
    {(category==='internals'||category==='all')&&<section><h3>Internal assemblies · exploded view</h3><div className="component-chip-scroll">{parts.map(item=><button key={item.id} onClick={()=>{setSelected(item.id);setExplode(Math.max(explode,.72));}}><strong>{item.label}</strong><small> · {item.role}</small></button>)}</div></section>}
    {(category==='power'||category==='all')&&<section><h3>Power, cooling &amp; rack service</h3><div className="component-chip-scroll">{hasDualPsu(device.kind)&&psuBays(device).length>=2&&[0,1].map(i=><button key={i} onClick={()=>{const next:[boolean,boolean]=[psus[0],psus[1]];next[i]=!next[i];onPatch({psus:next},`${device.name} PSU ${i+1} ${next[i]?'seated':'removed'}.`);setSelected(`PSU ${i+1}`);}}>PSU {i+1} · {psus[i]?'Seated':'Removed'}</button>)}{Array.from({length:fanCount},(_,i)=>i+1).map(i=><button key={i} onClick={()=>setSelected(`Fan ${i}`)}>Fan tray {i} · {device.pulledFan===i?'Out':'In'}</button>)}{categories.find(c=>c.id==='power')?.children.map(item=><button key={item}>{item}</button>)}</div></section>}
   </div>
   <section className="slot-inspector"><strong>{selectedPort?portDisplayName(device,selected,'long'):part?.label??selected}</strong><small>{selectedPort?`${device.disabled.includes(selected)?'Disabled':'Enabled'} · ${cable?cableLabel(cable):'Uncabled'} · ${cable&&carrier(board,cable)?`Link up to ${other?.name??'peer'}`:'No carrier'}`:part?.role??coach.body}</small><div className="slot-actions">{selectedPort&&device.kind!=='patch'&&<button onClick={()=>{const off=device.disabled.includes(selected);onPatch({disabled:off?device.disabled.filter(x=>x!==selected):[...device.disabled,selected]},`${realPortName(device,selected)} ${off?'no shut':'shut'}.`);}}>{device.disabled.includes(selected)?'No shut':'Shut'} {realPortName(device,selected)}</button>}{psuIndex>=0&&<button onClick={()=>{const next:[boolean,boolean]=psuIndex===0?[!psus[0],psus[1]]:[psus[0],!psus[1]];onPatch({psus:next},`PSU ${psuIndex===0?1:2} ${next[psuIndex===0?0:1]?'seated':'removed'}.`);}}>{psus[psuIndex===0?0:1]?'Remove':'Insert'} PSU {psuIndex===0?1:2}</button>}{fanIndex>0&&<button onClick={()=>onPatch({pulledFan:device.pulledFan===fanIndex?undefined:fanIndex},`Fan tray ${fanIndex} service action.`)}>{device.pulledFan===fanIndex?'Insert':'Remove'} fan tray {fanIndex}</button>}</div></section>
   <div className="coach-inline"><strong>Live tutor · {coach.title}:</strong> {coach.body}</div>
  </div>
  <div className="chassis-facts"><span><strong>{physical.length}</strong> physical positions</span><span><strong>{parts.length}</strong> exploded assemblies</span><span><strong>360°</strong> orbit &amp; underside</span></div><p className="fine">Real model and interface names are manufacturer references; internal geometry is a training illustration, not a precision replica or service certification.</p>
 </section>;
}
