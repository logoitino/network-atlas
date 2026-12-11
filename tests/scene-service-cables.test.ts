import assert from 'node:assert/strict';
import {test} from 'node:test';
import * as T from 'three';
import {blank,make,type Device} from '../src/board.ts';
import {sceneAppliance,worldSocket} from '../src/sceneCableAnchors.ts';
import {addSceneServiceCables} from '../src/sceneServiceCables.ts';
import {removeSceneCableObjects} from '../src/sceneCableLifecycle.ts';
import {cableFx} from '../src/motion/cablePick.ts';
import {CABLE_STYLE} from '../src/cabling.ts';
const fixture=()=>{const b=blank(),sw={...make('switch',0),id:'sw',modelKey:'c9300-48p'} as Device,pdu={...make('power',0),id:'pdu',modelKey:'pdu-1u-c13c19'} as Device,ts={...make('server',0),id:'ts',modelKey:'opengear-cm8148'} as Device;
 b.devices=[sw,pdu,ts];b.serviceCables=[{id:'power',media:'power',type:'pwr-c15-c14',a:{device:'sw',port:'Pwr1'},b:{device:'pdu',port:'Out1'}},{id:'console',media:'console',type:'console-rollover',a:{device:'sw',port:'Con1'},b:{device:'ts',port:'Ser1'}}];
 const apps=new Map(b.devices.map(d=>[d.id,sceneAppliance(d,b)]));apps.get('sw')!.mesh.position.set(1,1.2,.2);apps.get('pdu')!.mesh.position.set(-1,.3,-.2);apps.get('ts')!.mesh.position.set(2,.8,-1);return {b,apps};};
const close=(a:T.Vector3,b:T.Vector3)=>assert.ok(a.distanceTo(b)<1e-8,`${a.toArray()} != ${b.toArray()}`);
test('service runs anchor both ends to live sockets after a device move and preserve data-plane records',()=>{const {b,apps}=fixture(),layer=new T.Group(),curves=new Map<string,T.Curve<T.Vector3>>(),snapshot=JSON.stringify(b);b.cables=[{id:'data',media:'copper',type:'cat6-ethernet',a:{device:'sw',port:'Cu1'},b:{device:'ts',port:'Cu1'}}];const data=b.cables;
 for(const delta of [0,.47]){apps.get('sw')!.mesh.position.y+=delta;addSceneServiceCables(layer,b,apps,{radius:.011,curves});assert.equal(layer.children.filter(o=>o.userData.serviceCableId).length,2);
  for(const c of b.serviceCables!){const run=layer.children.find(o=>o.userData.serviceCableId===c.id) as T.Mesh,curve=run.userData.curve as T.Curve<T.Vector3>;assert.equal(curves.get(c.id),curve);assert.equal(run.userData.cableId,c.id);assert.equal(run.userData.ownerCable,c.id);close(curve.getPoint(0),worldSocket(apps.get(c.a.device)!.service!.get(c.a.port)!).point);close(curve.getPoint(1),worldSocket(apps.get(c.b.device)!.service!.get(c.b.port)!).point);assert.equal((run.material as T.MeshStandardMaterial).color.getHex(),new T.Color(CABLE_STYLE[c.type!]!.color).getHex());assert.ok(layer.children.filter(o=>o.userData.ownerCable===c.id).length>=3);}
  removeSceneCableObjects(layer.children.slice());
 }assert.equal(b.cables,data);assert.equal(JSON.stringify({...b,cables:[]}),snapshot);});
test('power retention follows the host and console heads carry no power retention',()=>{const {b,apps}=fixture(),layer=new T.Group();addSceneServiceCables(layer,b,apps,{radius:.01});assert.ok(layer.children.some(o=>o.name==='cord retention wire-bail'&&o.userData.ownerCable==='power'));assert.equal(layer.children.some(o=>o.name.startsWith('cord retention')&&o.userData.ownerCable==='console'),false);removeSceneCableObjects(layer.children.slice());
 const high={...b,serviceCables:b.serviceCables!.map(c=>c.id==='power'?{...c,type:'pwr-c15-c20' as const,b:{...c.b,port:'Out25'}}:c)};addSceneServiceCables(layer,high,apps,{radius:.01});assert.ok(layer.children.some(o=>o.name==='cord retention p-lock'&&o.userData.ownerCable==='power'),'C19 PDU outlet retains the high-current cord');removeSceneCableObjects(layer.children.slice());});
test('Ghost and Indicators service runs participate in picking and boots without duplicate physical heads',()=>{for(const mode of ['ghost','indicators'] as const){const {b,apps}=fixture(),layer=new T.Group();addSceneServiceCables(layer,b,apps,{radius:.01,mode});const fx=cableFx(layer,{reduced:()=>true,mode:()=>mode,up:id=>id==='power'});try{assert.deepEqual(fx.ids().sort(),['console','power']);const runs=layer.children.filter(o=>o.userData.serviceCableId) as T.Mesh[];
 if(mode==='ghost')for(const run of runs){const m=run.material as T.Material;assert.equal(m.transparent,true);assert.equal(m.opacity,.25);assert.equal(m.depthWrite,false);}
 else{for(const run of runs){assert.equal(run.visible,false);assert.equal(run.userData.indicatorRun,true);}assert.equal(layer.children.some(o=>o.name.startsWith('cord head')),false);assert.equal(fx.state().stubs,2);assert.equal(fx.state().dots,4);assert.equal(fx.state().runsVisible,0);}
 fx.select('power');assert.equal(fx.selected,'power');}finally{fx.dispose();removeSceneCableObjects(layer.children.slice());}}});
test('missing service sockets produce no orphan cord or mutation',()=>{const {b,apps}=fixture(),layer=new T.Group();apps.delete('pdu');addSceneServiceCables(layer,b,apps,{radius:.01});assert.equal(layer.children.some(o=>o.userData.ownerCable==='power'),false);assert.equal(b.serviceCables!.length,2);removeSceneCableObjects(layer.children.slice());});
