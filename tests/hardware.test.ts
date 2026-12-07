import assert from 'node:assert/strict';
import {test} from 'node:test';
import {carrier,key,make,opticsStarter,parseBoard,path} from '../src/board.ts';
import {chassis,disposeGroup,liveFromBoard} from '../src/chassis.ts';
import {deviceOnline,hardwareCoach} from '../src/hardware.ts';

test('optical mismatch and empty cage block carrier; matching SR/LR/DAC restores forwarding',()=>{
 const b=opticsStarter();
 const [client,leafA,,srv]=b.devices;
 assert.equal(carrier(b,b.cables[1]),false);
 const blocked=path(b,client.id,srv.id);
 assert.match(blocked.message,/Optical mismatch/);
 leafA.optics!.Fo1='empty';
 assert.equal(carrier(b,b.cables[1]),false);
 assert.match(path(b,client.id,srv.id).message,/No transceiver.*empty QSFP28 cage/);
 leafA.optics!.Fo1='CWDM4';
 assert.equal(carrier(b,b.cables[1]),true);
 assert.equal(path(b,client.id,srv.id).links.length,3);
});

test('passive patch panel preserves optical wavelength check end-to-end',()=>{
 const b=opticsStarter();
 const [client,leafA,leafB,srv]=b.devices;
 const panel=make('patch',4);
 b.devices.push(panel);
 b.cables=[
  b.cables[0],
  {id:key(),a:{device:leafA.id,port:'Fo1'},b:{device:panel.id,port:'Fo1'},media:'fiber'},
  {id:key(),a:{device:panel.id,port:'Fo2'},b:{device:leafB.id,port:'Fo1'},media:'fiber'},
  b.cables[2],
 ];
 assert.equal(carrier(b,b.cables[1]),true);
 assert.match(path(b,client.id,srv.id).message,/Optical mismatch across patched fiber/);
 leafA.optics!.Fo1='CWDM4';
 assert.equal(path(b,client.id,srv.id).links.length,4);
});

test('dual PSU redundancy keeps switch online on 1 PSU and drops carrier at 0 PSUs',()=>{
 const b=opticsStarter();
 const [client,leafA,,srv]=b.devices;
 leafA.optics!.Fo1='CWDM4';
 assert.equal(deviceOnline(leafA),true);
 assert.match(hardwareCoach(b,leafA).title,/Degraded PSU redundancy/);
 leafA.psus=[false,false];
 assert.equal(deviceOnline(leafA),false);
 assert.equal(carrier(b,b.cables[0]),false);
 assert.match(path(b,client.id,srv.id).message,/both PSU 1 and PSU 2 unseated/);
 assert.match(hardwareCoach(b,leafA).title,/Chassis power lost/);
});

test('3D chassis mesh reflects unseated FRUs, empty optic cages, and JSON validation',()=>{
 const b=opticsStarter();
 const leafA=b.devices[1];
 leafA.pulledFan=2;
 leafA.optics!.Fo1='empty';
 assert.deepEqual(parseBoard(JSON.stringify(b)),b);
 const mesh=chassis('nexus-93180yc-fx3',true,liveFromBoard(b,leafA));
 try{
  const psu1=mesh.getObjectByName('PSU bay 1')!;
  const psu2=mesh.getObjectByName('PSU bay 2')!;
  const fan2=mesh.getObjectByName('Fan tray 2')!;
  const modFo1=mesh.getObjectByName('module-Fo1')!;
  assert.equal(psu1.position.z,0);
  assert.ok(psu2.position.z<-0.5);
  assert.ok(fan2.position.z<-0.5);
  assert.equal(modFo1.children.length,0);
 }finally{
  disposeGroup(mesh);
 }
 assert.throws(()=>parseBoard(JSON.stringify({...b,devices:[{...leafA,optics:{Cu9:'SR'}}]})),/Invalid port optic/);
 assert.throws(()=>parseBoard(JSON.stringify({...b,devices:[{...leafA,pulledFan:9}]})),/Invalid fan tray/);
});
