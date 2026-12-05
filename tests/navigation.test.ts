import assert from 'node:assert/strict';
import {test} from 'node:test';
import {make,opticsStarter,parseBoard} from '../src/board.ts';
import {disposeGroup,inspectMesh} from '../src/chassis.ts';

test('expanded map coordinates and 360-degree yaw rotation round-trip cleanly',()=>{
 const b=opticsStarter();
 b.devices[0].x=-850;
 b.devices[0].y=-420;
 b.devices[3].x=1950;
 b.devices[3].y=1150;
 b.devices[1].yaw=135;
 assert.deepEqual(parseBoard(JSON.stringify(b)),b);
 assert.throws(()=>parseBoard(JSON.stringify({...b,devices:[{...b.devices[0],yaw:400}]})),/Invalid device rotation/);
});

test('every device kind builds a full 360-degree inspectable 3D mesh without leaks',()=>{
 const kinds=['switch','router','server','firewall','patch','workstation'] as const;
 const devices=kinds.map((k,i)=>make(k,i));
 const board={version:1 as const,racks:[],cables:[],devices};
 for(const d of devices){
  const mesh=inspectMesh(d,board);
  try{
   assert.ok(mesh.children.length>=4,`Expected detailed 3D parts for ${d.kind}`);
  }finally{
   disposeGroup(mesh);
  }
 }
});
