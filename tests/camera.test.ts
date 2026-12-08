import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Box3,PerspectiveCamera,Sphere,Vector3} from 'three';
import {CameraRig,framingDistance,clipPlanes,dampFactor} from '../src/motion/camera.ts';

type L=(e:any)=>void;
function fakeDom(){const ls=new Map<string,L[]>();return {el:{addEventListener:(t:string,f:L)=>{ls.set(t,[...(ls.get(t)??[]),f]);},removeEventListener:(t:string,f:L)=>{ls.set(t,(ls.get(t)??[]).filter(x=>x!==f));},
 getBoundingClientRect:()=>({left:0,top:0,width:800,height:600}),hasAttribute:()=>true,setPointerCapture:()=>{},tabIndex:0} as unknown as HTMLElement,
 fire:(t:string,e:any)=>{for(const f of ls.get(t)??[])f({preventDefault(){},shiftKey:false,ctrlKey:false,metaKey:false,altKey:false,button:0,pointerType:'mouse',pointerId:1,deltaMode:0,...e});},count:()=>[...ls.values()].reduce((a,b)=>a+b.length,0)};}
const run=(rig:CameraRig,ms:number)=>{const t0=performance.now();let n=0;while(performance.now()-t0<ms){rig.update(1/60);n++;}};

test('framing distance fits the sphere and clip planes bracket it', ()=>{
 const d=framingDistance(1,50,1.5);assert.ok(d>2&&d<3.5,String(d));
 const {near,far}=clipPlanes(d,1);assert.ok(near<d-1&&far>d+1&&near>0);
 assert.ok(dampFactor(.86,1/30)<dampFactor(.86,1/60));assert.equal(dampFactor(0,1/60),0);
});

test('frame() puts the object centred at the framing distance; presets look from the right side', ()=>{
 const cam=new PerspectiveCamera(50,4/3,.1,100);cam.position.set(5,5,5);const {el}=fakeDom();
 const rig=new CameraRig(cam,el);const box=new Box3(new Vector3(-.22,0,-.25),new Vector3(.22,.044,.25));rig.setBounds(new Box3(new Vector3(-3,-1,-3),new Vector3(3,3,3)));
 rig.frame(box,{view:'front',animate:false});rig.update(1/60);
 const c=box.getCenter(new Vector3());assert.ok(rig.target.distanceTo(c)<1e-6);
 const dir=cam.position.clone().sub(c).normalize();assert.ok(dir.z>.99,`front preset looks along -Z: ${dir.toArray()}`);
 rig.setView('top');run(rig,700);const d2=cam.position.clone().sub(rig.target).normalize();assert.ok(d2.y>.99,`top: ${d2.toArray()}`);
 assert.ok(cam.near>0&&cam.far>cam.position.distanceTo(c));
});

test('wheel zoom is clamped: never inside the object, never beyond the bounds', ()=>{
 const cam=new PerspectiveCamera(50,4/3,.1,100);const dom=fakeDom();const rig=new CameraRig(cam,dom.el);
 const box=new Box3(new Vector3(-.2,-.05,-.25),new Vector3(.2,.05,.25));rig.setBounds(new Sphere(new Vector3(),4));rig.frame(box,{view:'iso',animate:false});rig.update(1/60);
 const r=box.getBoundingSphere(new Sphere()).radius;
 for(let i=0;i<80;i++){dom.fire('wheel',{deltaY:-400,clientX:400,clientY:300});run(rig,20);}
 run(rig,400);assert.ok(cam.position.distanceTo(rig.target)>=r*.4-1e-6,`dist ${cam.position.distanceTo(rig.target)} vs radius ${r}`);
 for(let i=0;i<200;i++){dom.fire('wheel',{deltaY:800});run(rig,5);}
 run(rig,400);assert.ok(cam.position.distanceTo(rig.target)<=4*6+1e-6);
});

test('orbit drag rotates with inertia that decays; pan moves the target; dispose removes listeners', ()=>{
 const cam=new PerspectiveCamera(50,4/3,.1,100);const dom=fakeDom();const rig=new CameraRig(cam,dom.el);rig.setBounds(new Sphere(new Vector3(),5));rig.frame(new Sphere(new Vector3(),1),{view:'front',animate:false});rig.update(1/60);
 const p0=cam.position.clone();dom.fire('pointerdown',{clientX:400,clientY:300});dom.fire('pointermove',{clientX:460,clientY:300});dom.fire('pointerup',{});
 rig.update(1/60);const p1=cam.position.clone();assert.ok(p1.distanceTo(p0)>1e-3,'moved');run(rig,1500);const p2=cam.position.clone();run(rig,300);assert.ok(cam.position.distanceTo(p2)<1e-4,'inertia settled');
 const t0=rig.target.clone();dom.fire('pointerdown',{clientX:400,clientY:300,button:2});dom.fire('pointermove',{clientX:300,clientY:300});dom.fire('pointerup',{});run(rig,800);assert.ok(rig.target.distanceTo(t0)>1e-3,'panned');
 assert.ok(dom.count()>0);rig.dispose();assert.equal(dom.count(),0);
});

test('keyboard presets and focusPart', ()=>{
 const cam=new PerspectiveCamera(50,1,.1,100);const dom=fakeDom();const rig=new CameraRig(cam,dom.el);rig.setBounds(new Sphere(new Vector3(),3));rig.frame(new Sphere(new Vector3(),1),{animate:false});rig.update(1/60);
 dom.fire('keydown',{key:'2'});run(rig,700);assert.ok(cam.position.clone().sub(rig.target).normalize().z<-.99,'rear');
 const part=new Box3(new Vector3(.1,.0,.24),new Vector3(.112,.01,.25));rig.focusPart(part,'front');run(rig,700);
 assert.ok(rig.target.distanceTo(part.getCenter(new Vector3()))<1e-4);assert.ok(cam.position.distanceTo(rig.target)<.2,'close on the part');
});

test('orbit is clamped above the floor by default (no under-floor views)', ()=>{
 const cam=new PerspectiveCamera(50,1,.1,100);const dom=fakeDom();const rig=new CameraRig(cam,dom.el);rig.setBounds(new Sphere(new Vector3(),3));rig.frame(new Sphere(new Vector3(0,1,0),1),{view:'front',animate:false});rig.update(1/60);
 dom.fire('pointerdown',{clientX:400,clientY:100});for(let y=100;y<2000;y+=50)dom.fire('pointermove',{clientX:400,clientY:y});dom.fire('pointerup',{});run(rig,1200);
 assert.ok(cam.position.y>=rig.target.y-1e-6,`camera ${cam.position.y} below target ${rig.target.y}`);
});

test('wheel zoom stops at the surface under the cursor (pick box) and above the floor', ()=>{
 const cam=new PerspectiveCamera(50,4/3,.1,100);const dom=fakeDom();
 const chassis=new Box3(new Vector3(-.22,0,-.25),new Vector3(.22,.044,.25));
 const rig=new CameraRig(cam,dom.el,{pick:()=>chassis});rig.setBounds(new Box3(new Vector3(-3,0,-3),new Vector3(3,2,3)));
 rig.frame(chassis,{view:'front',animate:false});rig.update(1/60);
 for(let i=0;i<40;i++){dom.fire('wheel',{deltaY:-240,clientX:400,clientY:300});run(rig,30);}
 run(rig,500);
 const p=cam.position;assert.ok(!chassis.containsPoint(p),`camera ${p.toArray()} is inside the chassis box`);
 assert.ok(chassis.distanceToPoint(p)>=.015,`camera keeps a surface margin (${chassis.distanceToPoint(p)})`);
 // over empty floor (no pick): never below / into the floor
 const cam2=new PerspectiveCamera(50,4/3,.1,100);const dom2=fakeDom();const rig2=new CameraRig(cam2,dom2.el);
 rig2.setBounds(new Box3(new Vector3(-10,0,-10),new Vector3(10,3,10)));rig2.frame(new Sphere(new Vector3(0,1,0),4),{view:'iso',animate:false});rig2.update(1/60);
 for(let i=0;i<60;i++){dom2.fire('wheel',{deltaY:-240,clientX:400,clientY:560});run(rig2,30);}
 run(rig2,500);assert.ok(cam2.position.y>=.05-1e-6,`camera at y=${cam2.position.y} went into the floor`);
});

test('five wheel notches are a gentle approach, not a jump to the minimum', ()=>{
 const cam=new PerspectiveCamera(50,4/3,.1,100);const dom=fakeDom();const rig=new CameraRig(cam,dom.el);
 rig.setBounds(new Box3(new Vector3(-10,0,-10),new Vector3(10,3,10)));rig.frame(new Sphere(new Vector3(0,1,0),6),{view:'iso',animate:false});rig.update(1/60);
 const d0=cam.position.distanceTo(rig.target);
 for(let i=0;i<5;i++){dom.fire('wheel',{deltaY:-100,clientX:400,clientY:300});run(rig,40);}
 run(rig,500);const d1=cam.position.distanceTo(rig.target);
 assert.ok(d1<d0*.8&&d1>d0*.4,`5 notches: ${d0.toFixed(2)} → ${d1.toFixed(2)}`);
});

test('v39 grab-pan is 1:1 while dragging (no accumulation) and coasts gently only after release; zoom goal always settles; Home/F fit; get/setPose', ()=>{
 const cam=new PerspectiveCamera(50,800/600,.1,100);cam.position.set(0,2,10);const dom=fakeDom();const rig=new CameraRig(cam,dom.el,{maxPolar:Math.PI*.46});
 rig.setBounds(new Box3(new Vector3(-5,0,-5),new Vector3(5,3,5)));rig.frame(new Box3(new Vector3(-1,0,-1),new Vector3(1,2,1)),{view:'front',animate:false});rig.update(1/60);
 const t0=rig.target.clone(),proj=(p:Vector3)=>{cam.updateMatrixWorld();const v=p.clone().project(cam);return [(v.x+1)/2*800,(1-v.y)/2*600];},s0=proj(t0);
 dom.fire('pointerdown',{button:2,clientX:s0[0],clientY:s0[1]});for(let i=1;i<=10;i++)dom.fire('pointermove',{button:2,clientX:s0[0]+i*10,clientY:s0[1]});
 const s1=proj(t0);assert.ok(Math.abs(s1[0]-(s0[0]+100))<2&&Math.abs(s1[1]-s0[1])<2,`grabbed point under the cursor: ${s1} vs ${s0[0]+100}`);
 dom.fire('pointerup',{button:2});run(rig,900);const s2=proj(t0);assert.ok(s2[0]-s1[0]<60,`gentle coast, no 7× overshoot: ${s2[0]-s1[0]}`);assert.equal(rig.active,false,'coast settles');
 for(let i=0;i<40;i++)dom.fire('wheel',{deltaY:-150,clientX:400,clientY:300});run(rig,2500);assert.equal(rig.active,false,'wheel zoom settles (goal clamped to the min distance)');
 rig.fitAll();run(rig,700);const rHome=rig.orientation.radius;rig.frameSelection();run(rig,700);assert.ok(Math.abs(rig.orientation.radius-rHome)<rHome*.02,'F with nothing selected = fit all');
 const pose=rig.getPose();rig.setView('top');run(rig,700);rig.setPose(pose);rig.update(1/60);const p2=rig.getPose();
 assert.ok(Math.abs(p2.radius-pose.radius)<1e-6&&Math.abs(p2.yaw-pose.yaw)<1e-6&&Math.abs(p2.pitch-pose.pitch)<1e-6,'setPose restores getPose');
 assert.ok(rig.orientation.phi<=Math.PI*.46+1e-9,'pitch clamped above the floor');
});

test('v39 framing fits into the visible region left by overlays and centres the content there; colliders pull the camera in smoothly', async ()=>{
 const {Mesh,BoxGeometry,MeshBasicMaterial,Group}=await import('three');
 const cam=new PerspectiveCamera(50,800/600,.1,200);cam.position.set(0,2,10);const dom=fakeDom();
 // a docked panel covers the left 300 px of the 800 px canvas
 const rig=new CameraRig(cam,dom.el,{visibleRect:()=>({left:300,top:0,width:500,height:600})});
 rig.setBounds(new Box3(new Vector3(-6,0,-6),new Vector3(6,3,6)));const box=new Box3(new Vector3(-1,0,-1),new Vector3(1,2,1));rig.frame(box,{view:'front',animate:false});rig.update(1/60);cam.updateMatrixWorld();
 const c=box.getCenter(new Vector3()).project(cam),sx=(c.x+1)/2*800;assert.ok(Math.abs(sx-550)<8,`content centred in the free region (550 px): ${sx}`);
 for(const x of [-1,1])for(const y of [0,2]){const p=new Vector3(x,y,1).project(cam),px=(p.x+1)/2*800;assert.ok(px>=300-1&&px<=800+1,`corner inside the visible region: ${px}`);}
 // collider between camera and target
 const wall=new Mesh(new BoxGeometry(4,4,.2),new MeshBasicMaterial());const g=new Group();g.add(wall);g.position.set(0,1,4);g.updateMatrixWorld(true);
 const cam2=new PerspectiveCamera(50,800/600,.1,200);const rig2=new CameraRig(cam2,fakeDom().el,{colliders:()=>[g]});rig2.setBounds(new Sphere(new Vector3(),20));
 rig2.frame(new Sphere(new Vector3(0,1,0),2),{view:'front',animate:false});rig2.update(1/60);
 const far=rig2.orientation.radius;assert.ok(far>4,'orbit radius is beyond the wall');run(rig2,600);
 const d=cam2.position.distanceTo(new Vector3(0,1,0));assert.ok(d<3.95&&d>=.1,`camera pulled in front of the wall: ${d}`);assert.equal(rig2.orientation.radius,far,'the orbit radius itself is kept (camera eases back out when the wall clears)');
 g.position.set(0,1,-20);g.updateMatrixWorld(true);rig2.setPose(rig2.getPose());run(rig2,1500);assert.ok(Math.abs(cam2.position.distanceTo(new Vector3(0,1,0))-far)<.05,'eases back out');
});

test('v39 snapped frames/presets with an overlay offset write the camera at once (adapters never resync to the old pose) and never drift', ()=>{
 const cam=new PerspectiveCamera(50,800/600,.1,200);cam.position.set(0,3,10);const rig=new CameraRig(cam,fakeDom().el,{visibleRect:()=>({left:0,top:0,width:560,height:600})});
 rig.setBounds(new Box3(new Vector3(-5,0,-5),new Vector3(5,3,5)));rig.update(1/60);
 const box=new Box3(new Vector3(-1,0,-1),new Vector3(1,2,1));
 rig.frame(box,{view:'rear',animate:false});
 assert.ok(cam.position.z-rig.target.z<0,`camera already behind (no update() yet): cam ${cam.position.toArray()} tgt ${rig.target.toArray()}`);
 rig.setView('rear');run(rig,700);const t1=rig.target.clone();rig.setView('front');run(rig,700);rig.setView('rear');run(rig,700);rig.setView('front');run(rig,700);rig.setView('rear');run(rig,700);
 assert.ok(rig.target.distanceTo(t1)<1e-3,`presets re-centre on the content (no cumulative overlay drift): ${rig.target.toArray()} vs ${t1.toArray()}`);
});
