/* Unit tests for Connections cable UX helpers: drag-onto-device port picking, selection toggling, & Builder/Tray contracts. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {blank,make,type Board} from '../src/board.ts';
import {diagramLinkCableId,pickAutoPortForDevice,pickDropPortForCable,toggleCableSelection} from '../src/cableOps.ts';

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
