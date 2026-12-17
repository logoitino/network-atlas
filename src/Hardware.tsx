import {applyStudio,shadowCasting} from './studioLight';
import {studioBackdrop} from './graphics/studioStage.ts';
import {surfacePrint} from './graphics/precision.ts';
import {useEffect,useRef,useState} from 'react';
import * as T from 'three';
import {RigControls} from './rigControls';
import type {Lab,NodeId} from './model';
import {link,focusPort} from './model';
import {blank,make,type Board,type Device} from './board';
import {inspectMesh,applyDisassembly,applyPortLive,disposeGroup} from './chassis';
import {deviceComponents} from './anatomy';
import {psuSpec} from './psuSpec';
import './guided-hardware.css';

/* Guided Hardware bench: the real Catalyst C9300-48P (same panel-driven model as the rest of the lab) instead of a
   schematic box. The guided lab drives it: Gi1/0/1 = Cu1 to the laptop, Te1/1/1 = the NM-8X cage Fo1 to the core,
   with the lab's optic (SR/LR/empty), maintenance (power) and admin state reflected on the faceplate LEDs. */
const MODEL='c9300-48p';
function benchBoard(lab:Lab):Board{
 const sw:Device={...make('switch',0),id:'access',name:'ACCESS-1',modelKey:MODEL,power:lab.power,disabled:lab.admin?[]:['Fo1'],optics:{Fo1:lab.optic==='empty'?'empty':lab.optic}} as Device;
 const pc:Device={...make('workstation',1),id:'host',name:'LAPTOP'} as Device;
 const core:Device={...make('switch',2),id:'core',name:'CORE-1',modelKey:'c9500-48y4c',optics:{Fo1:lab.optic==='empty'?'LR':lab.optic}} as Device;
 const fibre=lab.optic==='SR'?'om4-lc-lc':'os2-lc-lc';
 return {...blank(),devices:[sw,pc,core],cables:[
  {id:'b-host',a:{device:'host',port:'Cu1'},b:{device:'access',port:'Cu1'},media:'copper',type:'cat6-ethernet'},
  ...(lab.optic==='empty'?[]:[{id:'b-up',a:{device:'access',port:'Fo1'},b:{device:'core',port:'Fo1'},media:'fiber' as const,type:fibre as 'om4-lc-lc'}]),
 ]};
}
type Part={id:string;label:string;note:string;find:(o:T.Object3D)=>boolean};
function partsFor(d:Device):Part[]{
 const comps=deviceComponents(d),psu=psuSpec(d);
 const ps=comps.filter(c=>c.kind==='psu').map(c=>{const n=c.id.split(':')[1];return {id:c.id,label:`PSU ${n}`,note:`${psu?.pid??'AC PSU'} · ${psu?.watts??''} W · hot-swap`,find:(o:T.Object3D)=>o.userData?.slot===`PSU ${n}`};});
 const fans=comps.filter(c=>c.kind==='fan').map(c=>{const n=c.id.split(':')[1];return {id:c.id,label:`Fan ${n}`,note:`${psu?.fanTray?.pid??'fan module'} · hot-swap`,find:(o:T.Object3D)=>o.userData?.slot===`Fan ${n}`};});
 return [
  {id:'Gi1/0/1',label:'Gi1/0/1 · access port to the laptop',note:'RJ-45 1G PoE+ (modelled)',find:o=>o.userData?.slot==='Cu1'&&o.userData?.physical},
  {id:'Te1/1/1',label:'Te1/1/1 · C9300-NM-8X SFP+ uplink',note:'10G SFP+ cage with the lab optic (modelled)',find:o=>o.userData?.slot==='Fo1'&&o.userData?.physical},
  ...ps,...fans,
  {id:'stack',label:'StackWise-480 ports',note:'Rear StackPort1/StackPort2 and StackPower',find:o=>o.userData?.slot==='Sk1'&&o.userData?.physical},
 ];
}
export function Hardware({lab,selected,onSelect}:{lab:Lab;selected:NodeId;onSelect:(id:NodeId)=>void}){
 const mount=useRef<HTMLDivElement>(null),state=useRef({lab,selected,onSelect}),cameraAction=useRef<(rear:boolean)=>void>(()=>{}),explodedAction=useRef<()=>void>(()=>{}),focusAction=useRef<(id:string)=>void>(()=>{});
 const [gpu,setGpu]=useState(true),[inspected,setInspected]=useState<string|null>(null),[exploded,setExploded]=useState(false),[partChoice,setPartChoice]=useState('Te1/1/1');
 state.current={lab,selected,onSelect};
 const parts=partsFor(benchBoard(lab).devices[0]);
 useEffect(()=>{const root=mount.current;if(!root)return;let renderer:T.WebGLRenderer;try{renderer=new T.WebGLRenderer({antialias:true,alpha:false});}catch{setGpu(false);return;}
  setGpu(true);const scene=new T.Scene();scene.background=new T.Color(0x101921);const camera=new T.PerspectiveCamera(36,1,.05,200);renderer.setPixelRatio(Math.min(devicePixelRatio,1.65));renderer.outputColorSpace=T.SRGBColorSpace;root.appendChild(renderer.domElement);
  const controls=new RigControls(camera,renderer.domElement,{surfaces:()=>scene,front:new T.Vector3(0,0,1)});

  // the switch on a bench mat
  let b=benchBoard(state.current.lab),dev=b.devices[0];const sw=inspectMesh(dev,b);sw.userData.deviceId=dev.id;scene.add(sw);sw.updateMatrixWorld(true);
  const studio=applyStudio(scene,renderer,{span:new T.Box3().setFromObject(sw).getSize(new T.Vector3()).length(),exposure:1.05});if(studio.shadows)shadowCasting(sw);
  const box=new T.Box3().setFromObject(sw),size=box.getSize(new T.Vector3()),c=box.getCenter(new T.Vector3()),R=size.length();
  const bg=studioBackdrop();if(bg)scene.background=bg;
  const print=surfacePrint('mat');print?.repeat.set(4,6);
  const mat=new T.Mesh(new T.BoxGeometry(size.x*1.6,R*.01,size.z*2.4),new T.MeshStandardMaterial({map:print,color:0x9ba5ab,roughness:.94,envMapIntensity:.14}));mat.position.set(c.x,box.min.y-R*.006,c.z);mat.receiveShadow=true;mat.raycast=()=>{};scene.add(mat);
  const contact=new T.Mesh(new T.PlaneGeometry(size.x*1.45,size.z*1.45),new T.MeshBasicMaterial({map:surfacePrint('contact'),transparent:true,depthWrite:false,toneMapped:false}));contact.rotation.x=-Math.PI/2;contact.position.set(c.x,box.min.y-R*.0005,c.z);contact.raycast=()=>{};scene.add(contact);
  controls.target.copy(c);controls.setBounds(box.clone().expandByScalar(R));
  const front=()=>new T.Vector3(c.x+R*.25,c.y+R*.32,c.z+R*.95),rear=()=>new T.Vector3(c.x-R*.25,c.y+R*.32,c.z-R*.95);camera.position.copy(front());
  const reduce=matchMedia('(prefers-reduced-motion: reduce)');let move:{t:number;from:T.Vector3;to:T.Vector3;tf:T.Vector3;tt:T.Vector3}|null=null;controls.addEventListener('start',()=>{move=null;});
  const glide=(pos:T.Vector3,target=c.clone())=>{if(reduce.matches){camera.position.copy(pos);controls.target.copy(target);controls.update();}else move={t:performance.now(),from:camera.position.clone(),to:pos,tf:controls.target.clone(),tt:target};};
  cameraAction.current=(r)=>glide(r?rear():front());
  // focus / selection outlines
  const outline=(col:number)=>{const m=new T.Mesh(new T.BoxGeometry(1,1,1),new T.MeshBasicMaterial({color:col,wireframe:true,transparent:true,opacity:.95}));m.renderOrder=30;m.visible=false;scene.add(m);return m;};
  const focusBox=outline(0xffca76),selBox=outline(0x38bdf8);
  const fit=(m:T.Mesh,t:T.Object3D|undefined)=>{if(!t){m.visible=false;return;}const bb=new T.Box3().setFromObject(t,true);if(bb.isEmpty()){m.visible=false;return;}const s=bb.getSize(new T.Vector3());m.scale.set(s.x*1.3+R*.004,s.y*1.3+R*.004,s.z*1.3+R*.004);bb.getCenter(m.position);m.visible=true;};
  const findIn=(p:Part)=>{let hit:T.Object3D|undefined;sw.traverse(o=>{if(!hit&&p.find(o))hit=o;});return hit;};
  let selPart:Part|undefined=parts.find(p=>p.id==='Te1/1/1');
  focusAction.current=(id)=>{selPart=parts.find(p=>p.id===id);const t=selPart?findIn(selPart):undefined;if(t){const bb=new T.Box3().setFromObject(t,true),pc=bb.getCenter(new T.Vector3()),rearSide=pc.z<c.z;glide(new T.Vector3(pc.x+R*.12,pc.y+R*.18,pc.z+(rearSide?-1:1)*R*.45),pc);}};
  let opened=false;explodedAction.current=()=>{opened=!opened;setExploded(opened);};let ex=0;
  function measure(){if(!root)return;const w=root.clientWidth,h=root.clientHeight;if(w&&h){camera.aspect=w/h;camera.fov=Math.max(36,2*T.MathUtils.radToDeg(Math.atan(.59/camera.aspect)));camera.updateProjectionMatrix();renderer.setSize(w,h,false);}}const ro=new ResizeObserver(measure);ro.observe(root);measure();
  // click a port to inspect it
  const ray=new T.Raycaster();let down:[number,number]|null=null;
  const press=(e:PointerEvent)=>{down=[e.clientX,e.clientY];};
  const tap=(e:PointerEvent)=>{if(!down||Math.hypot(e.clientX-down[0],e.clientY-down[1])>6)return;const r=renderer.domElement.getBoundingClientRect();ray.setFromCamera(new T.Vector2((e.clientX-r.left)/r.width*2-1,1-(e.clientY-r.top)/r.height*2),camera);
   for(const h of ray.intersectObject(sw,true)){let o:T.Object3D|null=h.object;while(o&&o!==sw){const p=parts.find(x=>x.find(o!));if(p){selPart=p;setPartChoice(p.id);state.current.onSelect('access');setInspected(`${p.label} · ${p.note}`);return;}o=o.parent;}}};
  renderer.domElement.addEventListener('pointerdown',press);renderer.domElement.addEventListener('pointerup',tap);
  // live state: rebuild LEDs/plugs when the lab changes (optic, maintenance, admin)
  let liveKey='';
  let raf=0;const draw=(time:number)=>{const s=state.current.lab,k=`${s.optic}|${s.power}|${s.admin}`;
   if(k!==liveKey){liveKey=k;b=benchBoard(s);dev=b.devices[0];applyPortLive(sw,b,dev);}
   const target=opened?1:0;ex+=reduce.matches?(target-ex):(target-ex)*.12;if(Math.abs(target-ex)<.002)ex=target;applyDisassembly(sw,ex);
   fit(focusBox,findIn(parts.find(p=>p.id===focusPort(s))!));focusBox.visible=focusBox.visible&&state.current.selected==='access';fit(selBox,selPart?findIn(selPart):undefined);
   sw.traverse(o=>{if(o.userData?.blinkLed)o.visible=reduce.matches||Math.floor(time/250)%2===0;});
   controls.enableDamping=!reduce.matches;if(move){const n=Math.min(1,(time-move.t)/420),e=n*n*(3-2*n);camera.position.lerpVectors(move.from,move.to,e);controls.target.lerpVectors(move.tf,move.tt,e);if(n===1)move=null;}
   controls.update();mat.visible=contact.visible=camera.position.y>=box.min.y;renderer.render(scene,camera);raf=requestAnimationFrame(draw);};raf=requestAnimationFrame(draw);
  return()=>{cancelAnimationFrame(raf);ro.disconnect();controls.dispose();renderer.domElement.removeEventListener('pointerdown',press);renderer.domElement.removeEventListener('pointerup',tap);studio.dispose();bg?.dispose();disposeGroup(scene);renderer.dispose();renderer.domElement.remove();};
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[]);
 const inspect=(id:string)=>{setPartChoice(id);const p=parts.find(x=>x.id===id);if(!p)return;onSelect('access');setInspected(`${p.label} · ${p.note}`);focusAction.current(id);};
 const up=link(lab).up;
 return <div className="hardware"><div className="hardware-view" ref={mount} data-testid="hardware-view" aria-label="3D Catalyst C9300-48P">{!gpu&&<div className="hardware-fallback" role="status"><strong>3D view unavailable</strong><span>WebGL could not start. Continue with the guided controls and simulated console; the switch state is the same.</span></div>}</div>
  <div className="hardware-caption"><strong>ACCESS SWITCH · CISCO CATALYST C9300-48P</strong><span>48 × 1G PoE+, C9300-NM-8X uplinks, 2 × PWR-C1-715WAC, 3 fan modules, StackWise-480 · uplink {up?'up':'down'}</span></div><div className="hardware-tools">
  <div className="hardware-tool-group" role="group" aria-label="Camera orientation"><span className="hardware-group-label">VIEW</span><button onClick={()=>cameraAction.current(false)} disabled={!gpu}>Front</button><button onClick={()=>cameraAction.current(true)} disabled={!gpu}>Rear</button></div>
  <div className="hardware-tool-group" role="group" aria-label="Teardown controls"><span className="hardware-group-label">TEARDOWN</span><button aria-pressed={exploded} onClick={()=>explodedAction.current()} disabled={!gpu}>{exploded?'Reassemble':'Open chassis'}</button></div>
  <div className="hardware-tool-group hardware-inspect" role="group" aria-label="Component inspection"><label className="hardware-group-label" htmlFor="hardware-part">INSPECT</label><select id="hardware-part" value={partChoice} onChange={e=>inspect(e.target.value)}>{parts.map(p=><option key={p.id} value={p.id}>{p.label}</option>)}</select><button onClick={()=>inspect(partChoice)}>Inspect selected</button></div>
  <span className="hardware-inspection-status" aria-live="polite">{inspected||`${focusPort(lab)} · highlighted · drag to orbit, click a part`}</span>
 </div><p className="hardware-note">Panel-accurate C9300-48P model shared with the builder; Gi1/0/1 and Te1/1/1 follow the guided lab (optic, maintenance, shutdown).</p></div>;
}
