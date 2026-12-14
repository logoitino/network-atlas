/* Unit tests for 3D rack camera blank-space stability and smart field-instrument cable suggestions. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Box3,PerspectiveCamera,Sphere,Vector3} from 'three';
import {CameraRig} from '../src/motion/camera.ts';
import {blank,make,type Board} from '../src/board.ts';
import {addSite} from '../src/world/sites.ts';
import {INSTRUMENT_GUIDE,suggestInstrumentTargets} from '../src/tools/instrumentSuggestions.ts';

function fakeDom(){
 const ls=new Map<string,((e:unknown)=>void)[]>();
 return {
  el:{
   isConnected:true,offsetParent:{},tabIndex:0,
   getBoundingClientRect:()=>({left:0,top:0,width:800,height:600,right:800,bottom:600}),
   hasAttribute:()=>true,setAttribute(){},setPointerCapture(){},
   addEventListener:(t:string,f:(e:unknown)=>void)=>ls.set(t,[...(ls.get(t)??[]),f]),
   removeEventListener:(t:string,f:(e:unknown)=>void)=>ls.set(t,(ls.get(t)??[]).filter(x=>x!==f)),
  } as unknown as HTMLElement,
  fire:(t:string,e:Record<string,unknown>)=>{for(const f of ls.get(t)??[])f({preventDefault(){},shiftKey:false,ctrlKey:false,metaKey:false,altKey:false,button:0,pointerType:'mouse',pointerId:1,deltaMode:0,...e});},
 };
}

test('3D CameraRig: double-clicking blank space fits the whole scene cleanly instead of zooming into empty air, and blank-space orbit keeps distance steady',()=>{
 const cam=new PerspectiveCamera(42,800/600,.1,200);
 const dom=fakeDom();
 const contentBox=new Box3(new Vector3(-2,0,-1),new Vector3(2,2.2,1));
 // pick returns undefined for blank space
 const rig=new CameraRig(cam,dom.el,{pick:()=>undefined,content:()=>contentBox});
 rig.setBounds(new Sphere(new Vector3(0,1.1,0),4));
 // Simulate zoomed-in close to a rack, then double-click blank space -> smoothly fits contentBox!
 rig.setPose({target:[0,1.1,0],radius:1.2,yaw:0.4,pitch:1.1},{animate:false});
 rig.update(1/60);
 const closeR=rig.orientation.radius;
 dom.fire('dblclick',{clientX:50,clientY:50});
 const t0=performance.now();while(performance.now()-t0<650)rig.update(1/60);
 assert.ok(rig.orientation.radius>closeR*1.5,`double-clicking blank space should fit racks cleanly (${closeR.toFixed(2)} -> ${rig.orientation.radius.toFixed(2)})`);

 // Orbit dragging on blank space must keep radius steady (never collapse toward minDist)
 const beforeOrbitR=rig.orientation.radius;
 dom.fire('pointerdown',{clientX:100,clientY:100});
 dom.fire('pointermove',{clientX:160,clientY:110});
 dom.fire('pointerup',{clientX:160,clientY:110});
 rig.update(1/60);
 assert.ok(Math.abs(rig.orientation.radius-beforeOrbitR)<0.05,'blank-space orbit drag keeps camera distance steady');

 // Regression for runaway floor zoom: wheel-zooming over distant empty floor at a shallow angle must NOT teleport target past the racks
 rig.setPose({target:[0,1.1,0],radius:8,yaw:0,pitch:1.35},{animate:false});
 rig.update(1/60);
 const startTarget=rig.target.clone();
 for(let i=0;i<15;i++){dom.fire('wheel',{deltaY:-180,clientX:650,clientY:320});rig.update(1/60);}
 const t1=performance.now();while(performance.now()-t1<450)rig.update(1/60);
 assert.ok(rig.target.distanceTo(startTarget)<0.1,`empty-floor wheel zoom must stay anchored on racks (drifted ${rig.target.distanceTo(startTarget).toFixed(2)} m)`);
 assert.ok(cam.position.y>=0.15,'camera stays cleanly above the floor');
 // Extreme pan drag & WASD walk stay anchored inside the content comfort envelope (never leave racks 50 m behind)
 dom.fire('pointerdown',{button:2,clientX:400,clientY:300});
 for(let i=1;i<=25;i++)dom.fire('pointermove',{button:2,clientX:400+i*120,clientY:300});
 dom.fire('pointerup',{button:2});
 const t2=performance.now();while(performance.now()-t2<400)rig.update(1/60);
 assert.ok(rig.target.length()<6,`pan target must stay anchored near content bounds (got ${rig.target.length().toFixed(2)} m)`);
 rig.dispose();
});

test('suggestInstrumentTargets ranks down links and ISP WAN fiber/copper links first and provides guidance for every instrument',()=>{
 let b:Board=blank();
 const isp=addSite(b,'isp',{name:'ISP POP',x:0,y:0});b=isp.board;
 const home=addSite(b,'home',{name:'Smith House',x:500,y:0});b=home.board;
 const rIsp=make('router',0);rIsp.id='isp1';rIsp.name='ISP-1';rIsp.site=isp.site.id;
 const rHome=make('router',1);rHome.id='home1';rHome.name='HOME-RTR';rHome.site=home.site.id;
 const pc=make('server',2);pc.id='pc1';pc.name='SRV-1';pc.site=home.site.id;
 // One healthy OS2 fiber WAN (ISP -> Home), one down Cat6 copper run (HOME-RTR -> PC1)
 rHome.disabled=['Cu1'];
 b={...b,devices:[rIsp,rHome,pc],cables:[
  {id:'c-wan',media:'fiber',type:'os2-smf',a:{device:'isp1',port:'Fo1'},b:{device:'home1',port:'Fo1'}},
  {id:'c-down',media:'copper',type:'cat6-ethernet',a:{device:'home1',port:'Cu1'},b:{device:'pc1',port:'Cu1'}},
 ]};

 const any=suggestInstrumentTargets(b,'any');
 assert.equal(any.length,2);
 assert.equal(any[0].cableId,'c-down','down link ranked #1');
 assert.equal(any[0].tone,'warn');
 assert.equal(any[1].cableId,'c-wan','ISP WAN link ranked #2');
 assert.equal(any[1].badge,'WAN · ISP');

 const fiberOnly=suggestInstrumentTargets(b,'fiber');
 assert.deepEqual(fiberOnly.map(x=>x.cableId),['c-wan']);
 const copperOnly=suggestInstrumentTargets(b,'copper');
 assert.deepEqual(copperOnly.map(x=>x.cableId),['c-down']);

 for(const id of ['certifier','crimp','tone','light','otdr','vfl','label'])assert.ok(INSTRUMENT_GUIDE[id].where.length>20,id);
});

test('3D City HUD clearance rules prevent ViewCube, device/WAN callout, and Daylight/Dusk/Night overlaps',()=>{
 const css=readFileSync(new URL('../src/world/world.css',import.meta.url),'utf8');
 assert.match(css,/\.world-host \.w3d-callout\{[^}]*bottom:auto;[^}]*max-height:calc\(100% - 96px\)/,'3D callouts float compactly above .w3d-light');
 assert.match(css,/\.scene\.full-canvas:has\(> \.world-host \.w3d\) > \.viewcube\{top:58px!important/,'ViewCube clears World toolbar in 3D City');
 assert.match(css,/\.lab-stage\.tools-closed \.scene\.full-canvas:has\(> \.world-host :is\(\.wv-card,\.wv-callout,\.wv-fp-panel\)\) > \.viewcube\{right:364px!important\}/,'ViewCube shifts left of open right-side World panels');
 assert.match(css,/\.lab-stage\.tools-closed \.world-view:has\(\.wv-card,\.wv-fp-panel\) \.w3d-light\{right:352px/,'Daylight/Dusk/Night shifts left of full-height Site & Floor-Plan panels');
 assert.match(css,/\.wv-card footer,\.wv-callout footer\{display:flex;flex-wrap:wrap/,'callout footer wraps instead of clipping buttons');
});
