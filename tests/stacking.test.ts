import assert from 'node:assert/strict';
import {test} from 'node:test';
import {make,parseBoard,path,stackStarter,starter} from '../src/board.ts';
import {placeOnStack,reorderInStack,stackAboveInRack,stackChain,unstackDevice} from '../src/stacking.ts';

test('bench stacking, reordering, and unstacking preserve a cycle-free vertical chain',()=>{
 let b=starter();
 const [ws,sw,srv]=b.devices;
 b=placeOnStack(b,sw.id,srv.id).board;
 b=placeOnStack(b,ws.id,sw.id).board;
 assert.deepEqual(stackChain(b,srv.id).map(d=>d.id),[srv.id,sw.id,ws.id]);
 b=reorderInStack(b,sw.id,'up').board;
 assert.deepEqual(stackChain(b,srv.id).map(d=>d.id),[srv.id,ws.id,sw.id]);
 b=unstackDevice(b,ws.id).board;
 assert.deepEqual(stackChain(b,srv.id).map(d=>d.id),[srv.id,sw.id]);
 assert.deepEqual(parseBoard(JSON.stringify(b)),b);
});

test('3-switch stack forwards VLAN 10 across stack backplane and blocks when backplane disabled',()=>{
 const b=stackStarter();
 const [client,,sw2,,,srv2]=b.devices;
 const ok=path(b,client.id,srv2.id);
 assert.match(ok.message,/2 cables and 2 stack backplane hops/);
 assert.equal(ok.links.length,4);
 sw2.stackBackplane=false;
 const blocked=path(b,client.id,srv2.id);
 assert.match(blocked.message,/No cabled Layer 2 path/);
});

test('data center rack stacking mounts contiguously above base unit and rejects invalid cycles',()=>{
 let b=starter();
 const extra=make('switch',5);
 b={...b,devices:[...b.devices,extra]};
 const server=b.devices[2]; // 2U at U8 -> occupies U8-U9
 const stacked=stackAboveInRack(b,extra.id,server.id);
 assert.equal(stacked.board.devices.find(d=>d.id===extra.id)?.unit,10);
 assert.match(stackAboveInRack(stacked.board,b.devices[0].id,server.id).message,/not rack-mountable/);
 const bad=stackStarter();
 bad.devices[1].stackOn=bad.devices[3].id; // cycle!
 assert.throws(()=>parseBoard(JSON.stringify(bad)),/Stack cycle/);
});
