import {useEffect,useMemo,useRef,useState} from 'react';
import * as T from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {chassis,disposeGroup,liveFromBoard} from './chassis';
import {references,type Reference} from './references';
import {at,ports,type Board,type Device} from './board';
import {hardwareCoach,portOptic,psuPair,transceivers,type OpticKind} from './hardware';

type View='angle'|'front'|'rear'|'top'|'focus';

export function ChassisViewer({board,device,onPatch}:{board:Board;device:Device;onPatch:(delta:Partial<Device>,msg:string)=>void}){
 const refKey:Reference=device.reference??'nexus-93180yc-fx3';
 const spec=references[refKey];
 const host=useRef<HTMLDivElement>(null),move=useRef<(v:View,slotTarget?:string)=>void>(()=>{});
 const sceneRef=useRef<{scene:T.Scene;holder:T.Group;ring:T.Mesh;draw:()=>void;anim:(slot:string)=>void}|null>(null);
 const [fallback,setFallback]=useState(false),[view,setView]=useState<View>('angle'),[slot,setSlot]=useState<string>('Fo1');
 const slotRef=useRef(slot);slotRef.current=slot;
 const live=useMemo(()=>liveFromBoard(board,device),[board,device]);
 const prevKey=useRef('');

 useEffect(()=>{
  const container=host.current;if(!container)return;
  let renderer:T.WebGLRenderer;
  try{renderer=new T.WebGLRenderer({antialias:true});}catch{setFallback(true);return;}
  setFallback(false);setView('angle');
  const scene=new T.Scene(),cam=new T.PerspectiveCamera(38,1,.1,120);
  scene.background=new T.Color(0x0d1a21);
  const holder=new T.Group();scene.add(holder);
  const grid=new T.GridHelper(38,38,0x446c67,0x24403d);grid.position.y=-.58;scene.add(grid);
  scene.add(new T.HemisphereLight(0xe5f4ff,0x22352c,2.7));
  const front=new T.DirectionalLight(0xe2f0ff,2.4),back=new T.DirectionalLight(0xbbe9d3,1.7),rim=new T.DirectionalLight(0x8bc9ff,.9);
  front.position.set(4,9,15);back.position.set(-4,7,-15);rim.position.set(-12,5,2);scene.add(front,back,rim);

  const ring=new T.Mesh(new T.TorusGeometry(.24,.022,10,32),new T.MeshBasicMaterial({color:0xffcf70}));
  ring.visible=false;scene.add(ring);

  renderer.setPixelRatio(Math.min(devicePixelRatio,1.75));
  renderer.outputColorSpace=T.SRGBColorSpace;
  renderer.domElement.setAttribute('aria-label',`${spec.brand} ${spec.model} orbitable chassis`);
  container.appendChild(renderer.domElement);

  const controls=new OrbitControls(cam,renderer.domElement);
  controls.minDistance=2.4;controls.maxDistance=55;controls.enableDamping=true;controls.dampingFactor=.09;
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  controls.enableDamping=!reduced.matches;

  let camRaf=0,modRaf=0,dampRaf=0;
  const draw=()=>renderer.render(scene,cam);
  const fit=()=>container.clientWidth/Math.max(1,container.clientHeight)<1.25?1.38:1;
  const poses={angle:[9,6.8,15.8],front:[0,2.0,17.6],rear:[0,2.0,-17.6],top:[0,18.5,2.4]} as const;

  const stopCam=()=>{cancelAnimationFrame(camRaf);camRaf=0;};
  controls.addEventListener('start',stopCam);
  controls.addEventListener('change',()=>{
   draw();
   if(!reduced.matches&&!dampRaf){
    const step=()=>{dampRaf=0;if(controls.update()){draw();dampRaf=requestAnimationFrame(step);}};
    dampRaf=requestAnimationFrame(step);
   }
  });

  function findSlotAnchor(targetSlot:string):{pos:T.Vector3;side:'front'|'rear'}|null{
   let hit:{pos:T.Vector3;side:'front'|'rear'}|null=null;
   holder.traverse(o=>{
    if(o.userData?.slot===targetSlot&&o.userData?.anchor){
     const [ax,ay,az]=o.userData.anchor as [number,number,number];
     hit={pos:new T.Vector3(ax,ay,az),side:o.userData.side??'front'};
    }
   });
   return hit;
  }

  move.current=(v,slotTarget)=>{
   stopCam();
   controls.enableDamping=!reduced.matches;
   let destTarget=new T.Vector3(0,0,0),destPos:T.Vector3;
   if(v==='focus'){
    const info=findSlotAnchor(slotTarget??slotRef.current);
    if(info){
     destTarget=info.pos.clone();
     destPos=info.pos.clone().add(new T.Vector3(info.side==='rear'?-.8:.8,1.05,(info.side==='rear'?-4.6:4.6)*fit()));
    }else destPos=new T.Vector3(...poses.front).multiplyScalar(fit());
   }else{
    destPos=new T.Vector3(...poses[v]).multiplyScalar(fit());
   }
   if(reduced.matches){
    controls.target.copy(destTarget);cam.position.copy(destPos);controls.update();draw();return;
   }
   const startPos=cam.position.clone(),startTarget=controls.target.clone(),t0=performance.now();
   const tick=(ts:number)=>{
    const t=Math.min(1,(ts-t0)/440),f=t*t*(3-2*t);
    controls.target.lerpVectors(startTarget,destTarget,f);
    cam.position.lerpVectors(startPos,destPos,f);
    controls.update();draw();
    if(t<1)camRaf=requestAnimationFrame(tick);else camRaf=0;
   };
   camRaf=requestAnimationFrame(tick);
  };

  const ray=new T.Raycaster();let down:[number,number]|null=null;
  const onDown=(e:PointerEvent)=>{down=[e.clientX,e.clientY];};
  const onUp=(e:PointerEvent)=>{
   if(!down||Math.hypot(e.clientX-down[0],e.clientY-down[1])>6)return;
   const r=renderer.domElement.getBoundingClientRect();
   ray.setFromCamera(new T.Vector2(((e.clientX-r.left)/r.width)*2-1,1-((e.clientY-r.top)/r.height)*2),cam);
   const hits=ray.intersectObjects(holder.children,true);
   for(const h of hits){
    let cur:T.Object3D|null=h.object;
    while(cur&&cur!==holder){
     if(cur.userData?.slot){
      const picked=String(cur.userData.slot);
      setSlot(picked);setView('focus');move.current('focus',picked);return;
     }
     cur=cur.parent;
    }
   }
  };
  renderer.domElement.addEventListener('pointerdown',onDown);
  renderer.domElement.addEventListener('pointerup',onUp);
  const onKey=(e:KeyboardEvent)=>{if(e.key==='Escape')stopCam();};
  window.addEventListener('keydown',onKey);

  cam.position.copy(new T.Vector3(...poses.angle).multiplyScalar(fit()));
  controls.update();
  function size(){const w=container!.clientWidth,h=container!.clientHeight;if(!w||!h)return;cam.aspect=w/h;cam.updateProjectionMatrix();renderer.setSize(w,h);draw();}
  const ro=new ResizeObserver(size);ro.observe(container);size();

  const anim=(changedSlot:string)=>{
   cancelAnimationFrame(modRaf);
   if(reduced.matches){draw();return;}
   let targetObj:T.Object3D|null=null;
   holder.traverse(o=>{
    if(o.name===`module-${changedSlot}`||(o.userData?.slot===changedSlot&&(o.name.startsWith('PSU bay')||o.name.startsWith('Fan tray'))))targetObj=o;
   });
   if(!targetObj){draw();return;}
   const obj=targetObj as T.Object3D;
   const endZ=obj.position.z,delta=changedSlot.startsWith('PSU')||changedSlot.startsWith('Fan')?-.42:.42;
   const startZ=endZ+delta,t0=performance.now();
   obj.position.z=startZ;
   const step=(ts:number)=>{
    const t=Math.min(1,(ts-t0)/360),ease=1-(1-t)**3;
    obj.position.z=startZ+(endZ-startZ)*ease;
    draw();
    if(t<1)modRaf=requestAnimationFrame(step);
   };
   modRaf=requestAnimationFrame(step);
  };

  sceneRef.current={scene,holder,ring,draw,anim};
  return()=>{
   stopCam();cancelAnimationFrame(modRaf);cancelAnimationFrame(dampRaf);
   window.removeEventListener('keydown',onKey);
   ro.disconnect();controls.dispose();disposeGroup(scene);renderer.dispose();renderer.domElement.remove();
   sceneRef.current=null;
  };
 },[refKey,spec]);

 useEffect(()=>{
  const ctx=sceneRef.current;if(!ctx)return;
  while(ctx.holder.children.length){
   const child=ctx.holder.children[0];ctx.holder.remove(child);disposeGroup(child);
  }
  const built=chassis(refKey,true,live);
  ctx.holder.add(built);
  let anchor:[number,number,number]|null=null,rearSide=false;
  built.traverse(o=>{
   if(o.userData?.slot===slot&&o.userData?.anchor){
    anchor=o.userData.anchor as [number,number,number];
    rearSide=o.userData.side==='rear';
   }
  });
  if(anchor){
   ctx.ring.visible=true;
   ctx.ring.position.set(anchor[0],anchor[1],anchor[2]+(rearSide?-.05:.05));
   ctx.ring.scale.setScalar(slot.startsWith('PSU')?.95:slot.startsWith('Fan')?.85:.62);
  }else ctx.ring.visible=false;
  const stateSig=`${slot}:${JSON.stringify(live.ports[slot]?.optic)}:${live.psus.join()}:${live.pulledFan??0}`;
  if(prevKey.current&&prevKey.current!==stateSig)ctx.anim(slot);
  else ctx.draw();
  prevKey.current=stateSig;
 },[refKey,live,slot]);

 const devPorts=ports(device);
 const psus=psuPair(device);
 const coach=hardwareCoach(board,device,slot);
 const isFiberPort=devPorts.includes(slot)&&slot.startsWith('Fo');
 const isLabPort=devPorts.includes(slot);
 const cable=isLabPort?board.cables.find(c=>(c.a.device===device.id&&c.a.port===slot)||(c.b.device===device.id&&c.b.port===slot)):undefined;
 const peerEnd=cable?(cable.a.device===device.id?cable.b:cable.a):undefined;
 const peerDev=peerEnd?at(board,peerEnd.device):undefined;
 const psuIdx:0|1|null=slot==='PSU 1'?0:slot==='PSU 2'?1:null;
 const fanMatch=slot.match(/^Fan (\d+)$/);
 const fanIdx=fanMatch?Number(fanMatch[1]):0;

 return <section className="chassis-reference" aria-label="3D device reference">
  <div className="chassis-header">
   <div className="tag">{device.reference?`${spec.brand} · INTERACTIVE 3D HARDWARE`:'GENERIC · INTERACTIVE 3D HARDWARE'}</div>
   <h2>{device.reference?spec.model:`${device.name} · 1U Reference`}</h2>
   <div className="builder-bar">
    {([['angle','Angled view'],['front','Front view'],['rear','Rear view'],['top','Top view'],['focus','Port close-up']] as const).map(([x,label])=>
     <button key={x} aria-pressed={view===x} disabled={fallback} onClick={()=>{setView(x);move.current(x);}}>{label}</button>
    )}
   </div>
  </div>
  <div className="hardware-view chassis-canvas" ref={host}>{fallback&&<p>WebGL unavailable. Use the hardware controls below to swap optics, PSUs, and fan trays.</p>}</div>
  <div className="chassis-workbench">
   <div className="slot-strip" role="group" aria-label="Interactive ports and modules">
    {devPorts.map(p=><button key={p} aria-pressed={slot===p} onClick={()=>{setSlot(p);setView('focus');move.current('focus',p);}}>{p}</button>)}
    {[1,2].map(n=><button key={`PSU ${n}`} aria-pressed={slot===`PSU ${n}`} onClick={()=>{setSlot(`PSU ${n}`);setView('focus');move.current('focus',`PSU ${n}`);}}>PSU {n} ({psus[n-1]?'in':'out'})</button>)}
    {Array.from({length:spec.fans},(_,i)=>i+1).map(n=><button key={`Fan ${n}`} aria-pressed={slot===`Fan ${n}`} onClick={()=>{setSlot(`Fan ${n}`);setView('focus');move.current('focus',`Fan ${n}`);}}>Fan {n}{device.pulledFan===n?' (out)':''}</button>)}
   </div>
   <div className="slot-inspector">
    <div>
     <strong>Selected: {slot}</strong>
     <small className="slot-meta">
      {isLabPort?(
       <>{slot.startsWith('Fo')?transceivers[portOptic(device,slot)].label:'1000BASE-T / Copper SFP'} · {device.disabled.includes(slot)?'Admin down':'Admin enabled'} · {cable?`Connected to ${peerDev?.name} ${peerEnd?.port} (${live.ports[slot]?.up?'carrier up':'carrier down'})`:'Uncabled'}</>
      ):psuIdx!==null?(
       <>Hot-swap AC power module · {psus[psuIdx]?'Seated and supplying chassis':'Unseated from bay'} · Active PSUs: {Number(psus[0])+Number(psus[1])}/2</>
      ):fanIdx>0?(
       <>Rear hot-swap fan tray · {device.pulledFan===fanIdx?'Pulled for inspection (degraded cooling)':'Seated in airflow bay'}</>
      ):(
       <>Reference front-panel cage · Click Fo1–Fo2 or Cu1–Cu4 to configure wired lab ports, or orbit to Rear view for PSUs and fans.</>
      )}
     </small>
    </div>
    <div className="slot-actions">
     {isFiberPort&&<label>Transceiver module<select aria-label="Transceiver module" value={portOptic(device,slot)} onChange={e=>{const next=e.target.value as OpticKind;onPatch({optics:{...device.optics,[slot]:next}},`${device.name} ${slot}: ${transceivers[next].label}.`);}}>{Object.entries(transceivers).map(([id,o])=><option key={id} value={id}>{o.label}</option>)}</select></label>}
     {isLabPort&&<button onClick={()=>{const off=device.disabled.includes(slot);onPatch({disabled:off?device.disabled.filter(x=>x!==slot):[...device.disabled,slot]},`${device.name} ${slot} ${off?'enabled':'disabled'}.`);}}>{device.disabled.includes(slot)?`Enable ${slot}`:`Disable ${slot}`}</button>}
     {psuIdx!==null&&<button onClick={()=>{const next:[boolean,boolean]=[psus[0],psus[1]];next[psuIdx]=!next[psuIdx];onPatch({psus:next},`${device.name} PSU ${psuIdx+1} ${next[psuIdx]?'seated':'unseated'}.`);}}>{psus[psuIdx]?`Unseat PSU ${psuIdx+1}`:`Seat PSU ${psuIdx+1}`}</button>}
     {fanIdx>0&&<button onClick={()=>{const pull=device.pulledFan===fanIdx?undefined:fanIdx;onPatch({pulledFan:pull},pull?`${device.name} Fan tray ${fanIdx} pulled for inspection.`:`${device.name} Fan tray ${fanIdx} seated.`);}}>{device.pulledFan===fanIdx?`Seat Fan ${fanIdx}`:`Pull Fan ${fanIdx}`}</button>}
    </div>
   </div>
   <div className="coach-inline" role="note"><strong>Live tutor · {coach.title}:</strong> {coach.body}</div>
  </div>
  <div className="chassis-facts"><span><strong>{spec.sfp}</strong> SFP28 cages</span><span><strong>{spec.qsfp}</strong> QSFP28 cages</span><span><strong>{spec.fans}</strong> fan trays</span><span><strong>{spec.psus}</strong> PSU bays</span></div>
  <p className="fine">Original interactive 3D mesh with documented cage and FRU counts; simulated module swaps do not represent vendor hot-swap safety certification or full NOS emulation. <a href={spec.source} target="_blank" rel="noreferrer">Vendor documentation</a></p>
 </section>;
}
