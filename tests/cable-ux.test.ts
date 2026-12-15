/* Unit tests for Connections cable UX helpers: drag-onto-device port picking, selection toggling, & Builder/Tray contracts. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {blank,make,type Board} from '../src/board.ts';
import {diagramLinkCableId,findMagneticPort,pickAutoPortForDevice,pickDropPortForCable,pickPullOutEnd,toggleCableSelection} from '../src/cableOps.ts';

test('pickDropPortForCable selects first free compatible data port, skips occupied/same-device ports, and rejects incompatible media',()=>{
 const b:Board=blank();
 const sw={...make('switch',0),id:'sw1',name:'SW1'};
 const pc={...make('workstation',1),id:'pc1',name:'PC1'};
 b.devices=[sw,pc];

 // Copper cable dropped on switch picks Cu1; after Cu1 is occupied it picks Cu2
 const p1=pickDropPortForCable(b,'sw1','cat6-ethernet');
 assert.equal(p1,'Cu1');
 b.cables=[{id:'c1',media:'copper',type:'cat6-ethernet',a:{device:'sw1',port:'Cu1'},b:{device:'pc1',port:'Cu1'}}];
 const p2=pickDropPortForCable(b,'sw1','cat6-ethernet');
 assert.equal(p2,'Cu2');

 // Dropping on the same device as `from` returns null
 assert.equal(pickDropPortForCable(b,'sw1','cat6-ethernet',{device:'sw1',port:'Cu2'}),null);

 // Dropping fiber on a copper-only workstation returns null, while dropping fiber on switch picks Fo1
 assert.equal(pickDropPortForCable(b,'pc1','om4-lc-lc'),null);
 assert.equal(pickDropPortForCable(b,'sw1','om4-lc-lc'),'Fo1');
});

test('toggleCableSelection supports single click replacement and Shift-click additive toggle',()=>{
 assert.deepEqual(toggleCableSelection([], 'c1', false), ['c1']);
 assert.deepEqual(toggleCableSelection(['c1'], 'c2', false), ['c2']);
 assert.deepEqual(toggleCableSelection(['c1'], 'c2', true), ['c1','c2']);
 assert.deepEqual(toggleCableSelection(['c1','c2'], 'c1', true), ['c2']);
});

test('pickAutoPortForDevice picks first free compatible data port for Automatic connection mode',()=>{
 const b:Board=blank();
 const sw={...make('switch',0),id:'sw1',name:'SW1'};
 const pc={...make('workstation',1),id:'pc1',name:'PC1'};
 b.devices=[sw,pc];
 assert.equal(pickAutoPortForDevice(b,'sw1'),'Cu1');
 assert.equal(pickAutoPortForDevice(b,'pc1',{device:'sw1',port:'Cu1'}),'Cu1');
 assert.equal(pickAutoPortForDevice(b,'sw1',{device:'sw1',port:'Cu1'}),null);
});

test('diagramLinkCableId resolves direct and port-channel member links to real board cable ids and ignores virtual links',()=>{
 const b:Board=blank();
 b.cables=[{id:'cab-42',media:'copper',type:'cat6-ethernet',a:{device:'a',port:'Cu1'},b:{device:'b',port:'Cu1'}}];
 assert.equal(diagramLinkCableId('cab-42',b),'cab-42');
 assert.equal(diagramLinkCableId('po:sw1:1#cab-42',b),'cab-42');
 assert.equal(diagramLinkCableId('wifi:pc1',b),null);
 assert.equal(diagramLinkCableId('tun:a~b',b),null);
 assert.equal(diagramLinkCableId('agg:a|b|access',b),null);
});

test('findMagneticPort snaps only when almost covering a port, respects dense neighbor pitch, and pulls out cleanly past hysteresis',()=>{
 // Two closely-spaced switch ports (14x12 px, 16 px pitch)
 const ports=[
  {endpoint:{device:'sw1',port:'Cu1'},cx:100,cy:50,w:14,h:12},
  {endpoint:{device:'sw1',port:'Cu2'},cx:116,cy:50,w:14,h:12},
 ];
 // Far away: no snap (must not jump across the faceplate)
 assert.equal(findMagneticPort({x:80,y:50},ports),null);
 // Almost covering Cu1 (within 7.2 px of cx=100): snaps to Cu1
 assert.equal(findMagneticPort({x:94,y:50},ports)?.endpoint.port,'Cu1');
 // Still just inside pull-out hysteresis (8.5 px left of Cu1, outside snap-in 7.2 px but inside 9.28 px): stays seated
 assert.equal(findMagneticPort({x:91.5,y:50},ports,{device:'sw1',port:'Cu1'})?.endpoint.port,'Cu1');
 // Pulled past hysteresis (11 px left of Cu1): cleanly detaches (pulls out)
 assert.equal(findMagneticPort({x:89,y:50},ports,{device:'sw1',port:'Cu1'}),null);
 // Sliding directly onto neighbor Cu2's snap-in zone switches smoothly to Cu2 without sticking on Cu1
 assert.equal(findMagneticPort({x:112,y:50},ports,{device:'sw1',port:'Cu1'})?.endpoint.port,'Cu2');
 // 2-row wide cages (rowGap 11 < width 15.9, pitch 17): axis-specific clamp keeps full horizontal snap without dead zones
 const wide=[
  {endpoint:{device:'r1',port:'Fo1'},cx:100,cy:40,w:15.9,h:9.2},
  {endpoint:{device:'r1',port:'Fo2'},cx:100,cy:51,w:15.9,h:9.2},
  {endpoint:{device:'r1',port:'Fo3'},cx:117,cy:40,w:15.9,h:9.2},
 ];
 assert.equal(findMagneticPort({x:93,y:40},wide)?.endpoint.port,'Fo1');
});

test('pickPullOutEnd detects grabbing near either plugged end and ignores the middle of a long cable',()=>{
 const a={x:100,y:100},b={x:400,y:100};
 assert.equal(pickPullOutEnd({x:110,y:104},a,b),'a');
 assert.equal(pickPullOutEnd({x:388,y:96},a,b),'b');
 assert.equal(pickPullOutEnd({x:250,y:100},a,b),null);
});
