import assert from 'node:assert/strict';import {test} from 'node:test';
import {blank,make,type Board,type Kind} from '../src/board.ts';
import {newDeviceName} from '../src/deviceNames.ts';
const add=(b:Board,k:Kind,model:string)=>{const d=make(k,b.devices.length);d.name=newDeviceName(b,k,model);return {...b,devices:[...b.devices,d]};};
test('new devices are named from their model, numbered per name',()=>{
 let b=blank();
 assert.equal(newDeviceName(b,'switch','c9300-48p'),'C9300-48P-1');
 assert.equal(newDeviceName(b,'patch','cat6-48-utp'),'Cat6-1');
 b=add(b,'power','pdu-1u-c13c19');assert.equal(b.devices[0].name,'PDU-1');
 assert.equal(newDeviceName(b,'power','pdu-0u-ap8868'),'PDU-2');
});
test('power shelves and battery shelves are not called PDUs (busbar racks have no PDUs)',()=>{
 let b=blank();
 b=add(b,'power','pdu-1u-c13c19');
 assert.equal(newDeviceName(b,'power','gb300-power-shelf'),'PS-1');
 assert.equal(newDeviceName(b,'power','orv3-power-shelf'),'PS-1');
 assert.equal(newDeviceName(b,'power','orv3-bbu-shelf'),'BBU-1');
 b=add(b,'power','orv3-power-shelf');b=add(b,'power','gb300-power-shelf');b=add(b,'power','orv3-bbu-shelf');
 assert.deepEqual(b.devices.map(d=>d.name),['PDU-1','PS-1','PS-2','BBU-1']);
});
