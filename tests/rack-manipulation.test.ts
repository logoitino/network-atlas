import assert from 'node:assert/strict';
import {test} from 'node:test';
import * as T from 'three';
import {blank,make} from '../src/board.ts';
import {rebatchRack,unbatchRack} from '../src/batch.ts';
import {disposeGroup} from '../src/chassis.ts';
import {sceneAppliance,sceneCableCurve,worldSocket} from '../src/sceneCableAnchors.ts';
import {applyRackDrop,rackDropAt} from '../src/rackManipulation.ts';
const fixture=()=>{const board=blank(),device={...make('server',0),id:'server',modelKey:'r660' as const};board.devices=[device];board.racks=[{id:'rack',name:'Rack',units:12}];return {board,device};};
const geometry={centerX:3,halfWidth:.6,base:.07,unitHeight:.09};
const point=(unit:number,height=1)=>({rack:'rack',x:3,y:geometry.base+(unit-1+height/2)*geometry.unitHeight});

test('rack drop snaps to the nearest starting U for the whole multi-U chassis',()=>{const {board,device}=fixture();device.modelKey='dl380-g11';assert.deepEqual(rackDropAt(board,device,point(5,2),geometry),{rack:'rack',unit:5,issue:''});assert.equal(rackDropAt(board,device,{...point(5,2),y:point(5,2).y+.039},geometry)?.unit,5);assert.equal(rackDropAt(board,device,{...point(5,2),y:point(5,2).y+.047},geometry)?.unit,6);});
test('outside the physical rack face is an off-rack target, including nonfinite pointer input',()=>{const {board,device}=fixture();for(const p of [{...point(5),x:3.61},{...point(5),y:.06},{...point(5),y:.07+12*.09+.01},{...point(5),x:NaN},{...point(5),y:Infinity}])assert.equal(rackDropAt(board,device,p,geometry),null);});
test('invalid edge U is reported without silently clamping the chassis',()=>{const {board,device}=fixture();device.modelKey='dl380-g11';const low=rackDropAt(board,device,{rack:'rack',x:3,y:.07},geometry),high=rackDropAt(board,device,{rack:'rack',x:3,y:.07+12*.09},geometry);assert.equal(low?.unit,0);assert.ok(low?.issue);assert.equal(high?.unit,12);assert.ok(high?.issue);});
test('rack collisions are rejected while the moving device does not collide with itself',()=>{const {board,device}=fixture();device.rack='rack';device.unit=5;assert.equal(rackDropAt(board,device,point(5),geometry)?.issue,'');board.devices.push({...make('switch',0),id:'other',rack:'rack',unit:7});assert.match(rackDropAt(board,device,point(7),geometry)?.issue??'',/overlap/);});
test('21-inch Open Rack gear cannot be dropped into a 19-inch rack',()=>{const {board}=fixture(),device={...make('power',0),id:'power'};board.devices.push(device);assert.match(rackDropAt(board,device,point(3),geometry)?.issue??'',/21-inch/);});
test('a drop is validated against the latest board, not the earlier preview',()=>{const {board,device}=fixture();const drop=rackDropAt(board,device,point(5),geometry)!;board.devices.push({...make('switch',0),id:'other',rack:'rack',unit:5});const result=applyRackDrop(board,device.id,drop);assert.equal(result.board,board);assert.match(result.issue,/overlap/);assert.ok(applyRackDrop(board,device.id,{rack:'deleted',unit:5}).issue);assert.ok(applyRackDrop(board,'deleted-device',drop).issue);});
test('racking inherits the destination site and room and clears bench stacking',()=>{const {board,device}=fixture();board.racks[0]={...board.racks[0],site:'new-site',zone:'new-room'};Object.assign(device,{site:'old-site',zone:'old-room',stackOn:'bench-root',stackBackplane:true});const {board:next,issue}=applyRackDrop(board,device.id,{rack:'rack',unit:3});assert.equal(issue,'');assert.equal(next.devices[0].site,'new-site');assert.equal(next.devices[0].zone,'new-room');assert.equal(next.devices[0].stackOn,undefined);assert.equal(next.devices[0].stackBackplane,undefined);assert.equal(device.site,'old-site');assert.equal(device.rack,'');});
test('an unzoned located rack clears an old room, while an unlocated rack retains the device location',()=>{const {board,device}=fixture();Object.assign(device,{site:'old-site',zone:'old-room'});board.racks[0].site='new-site';assert.equal(applyRackDrop(board,device.id,{rack:'rack',unit:3}).board.devices[0].zone,undefined);delete board.racks[0].site;assert.equal(applyRackDrop(board,device.id,{rack:'rack',unit:3}).board.devices[0].zone,'old-room');});
test('racking and unracking preserve all connected data and service cables and device configuration',()=>{const {board,device}=fixture();board.cables=[{id:'data',a:{device:device.id,port:'Cu1'},b:{device:'peer',port:'Cu1'},media:'copper',type:'cat6-ethernet',routeVia:['manager'],lengthM:3,label:'data'}];board.serviceCables=[{id:'service',a:{device:device.id,port:'PSU1'},b:{device:'pdu',port:'Out1'},media:'power',label:'Feed A'}];device.net={host:{mode:'dhcp'}};const mounted=applyRackDrop(board,device.id,{rack:'rack',unit:3}).board,unmounted=applyRackDrop(mounted,device.id,{rack:'',unit:99}).board;for(const next of [mounted,unmounted]){assert.equal(next.cables,board.cables);assert.equal(next.serviceCables,board.serviceCables);assert.deepEqual(next.cables[0].a,board.cables[0].a);assert.equal(next.devices[0].net,device.net);}assert.equal(unmounted.devices[0].rack,'');assert.equal(unmounted.devices[0].unit,1);});
test('non rack-mountable desktop devices require a shelf, and invalid drops never modify the board',()=>{const {board}=fixture(),device={...make('workstation',0),id:'desktop'};board.devices.push(device);const result=applyRackDrop(board,device.id,{rack:'rack',unit:3});assert.equal(result.board,board);assert.match(result.issue,/shelf/);});


const closePoint=(actual:T.Vector3,expected:T.Vector3,label:string)=>assert.ok(actual.distanceTo(expected)<1e-9,`${label}: ${actual.toArray()} versus ${expected.toArray()}`);
/** Visible geometry is what the operator actually moves, including restored device batches, not hidden socket anchors. */
function visibleBounds(root:T.Object3D):T.Box3{const out=new T.Box3();root.traverseVisible(o=>{if(!(o instanceof T.Mesh)||Array.isArray(o.material)||!o.material.visible)return;if(!o.geometry.boundingBox)o.geometry.computeBoundingBox();if(o.geometry.boundingBox)out.union(o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld));});return out;}

test('frozen, batched devices in a flipped rack move their visible bodies, data sockets and service sockets together',()=>{
 const {board,device}=fixture();device.rack='rack';device.unit=3;const peer={...device,id:'peer',unit:8};board.devices.push(peer);
 const scene=new T.Group(),rack=new T.Group();rack.position.set(4,0,2);rack.rotation.y=Math.PI;scene.add(rack);
 const source=sceneAppliance(device,board),far=sceneAppliance(peer,board);source.mesh.userData.deviceId=device.id;far.mesh.userData.deviceId=peer.id;
 source.mesh.position.set(.2,.07+(device.unit-.5)*.09,0);far.mesh.position.set(.2,.07+(peer.unit-.5)*.09,0);rack.add(source.mesh,far.mesh);
 try{
  scene.updateMatrixWorld(true);scene.traverse(o=>{o.updateMatrix();o.matrixAutoUpdate=false;});
  const batched=rebatchRack(rack);assert.ok(batched>0,'rack actually creates cross-device batches');
  let cross=0;source.mesh.traverse(o=>{if(o.userData.rackBatched)cross++;});assert.ok(cross>0,'moving device has geometry hidden in the static rack batch');
  unbatchRack(rack);assert.equal(rack.children.some(o=>o.name==='rack batch'),false,'static rack copies are removed before moving');
  const visibleBefore=visibleBounds(source.mesh);assert.equal(visibleBefore.isEmpty(),false,'device body remains visible after releasing rack batching');
  const data=source.sockets.get('Cu1')!,remote=far.sockets.get('Cu1')!,service=source.service?.get('Pwr1')!,serviceRemote=far.service?.get('Pwr1')!;
  assert.ok(data&&remote&&service&&serviceRemote,'real model supplies both data and PSU service anchors');
  const original=source.mesh.position.clone(),worldBefore=source.mesh.getWorldPosition(new T.Vector3()),dataBefore=worldSocket(data),serviceBefore=worldSocket(service),peerBefore=worldSocket(remote),peerServiceBefore=worldSocket(serviceRemote);
  const delta=new T.Vector3(1.3,.36,-.45),worldTarget=worldBefore.clone().add(delta);
  source.mesh.position.copy(rack.worldToLocal(worldTarget.clone()));source.mesh.updateMatrix();source.mesh.updateMatrixWorld(true);
  closePoint(source.mesh.getWorldPosition(new T.Vector3()),worldTarget,'root reaches its world target despite flipped parent');
  const visibleAfter=visibleBounds(source.mesh);closePoint(visibleAfter.min,visibleBefore.min.clone().add(delta),'visible body minimum follows');closePoint(visibleAfter.max,visibleBefore.max.clone().add(delta),'visible body maximum follows');
  const dataAfter=worldSocket(data),serviceAfter=worldSocket(service);closePoint(dataAfter.point,dataBefore.point.clone().add(delta),'data socket follows');closePoint(serviceAfter.point,serviceBefore.point.clone().add(delta),'service socket follows');closePoint(dataAfter.normal,dataBefore.normal,'socket direction stays rear-facing');
  closePoint(worldSocket(remote).point,peerBefore.point,'peer data socket stays fixed');closePoint(worldSocket(serviceRemote).point,peerServiceBefore.point,'peer service socket stays fixed');
  for(const [near,end,label] of [[dataAfter,worldSocket(remote),'data'],[serviceAfter,worldSocket(serviceRemote),'service']] as const){const curve=sceneCableCurve(near,end);closePoint(curve.getPoint(0),near.point,`${label} cable starts at moved socket`);closePoint(curve.getPoint(1),end.point,`${label} cable ends at fixed peer`);}
  source.mesh.position.copy(original);source.mesh.updateMatrix();source.mesh.updateMatrixWorld(true);
  closePoint(worldSocket(data).point,dataBefore.point,'cancel restores original data anchor');closePoint(worldSocket(service).point,serviceBefore.point,'cancel restores original PSU anchor');
  closePoint(visibleBounds(source.mesh).min,visibleBefore.min,'cancel restores visible body');
 }finally{disposeGroup(scene);}
});

test('0U power strips use side channels rather than whole-device U drops',()=>{const {board}=fixture(),device={...make('power',0),modelKey:'pdu-0u-ap8868' as const,zeroU:{side:'left' as const}};board.devices.push(device);assert.match(rackDropAt(board,device,point(5),geometry)?.issue??'',/side channel/);});
