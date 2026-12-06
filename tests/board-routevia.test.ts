import test from 'node:test';
import assert from 'node:assert/strict';
import {blank,make,parseBoard,type Board} from '../src/board.ts';

test('Cable.routeVia survives save/load; junk is dropped', ()=>{
 const a={...make('switch',0),id:'s1',name:'SW1'},c={...make('switch',1),id:'s2',name:'SW2'};
 const m={...make('patch',2),id:'m1',name:'HCM 1'};
 const b:Board={...blank(),devices:[a,c,m],cables:[{id:'k1',a:{device:'s1',port:'Cu1'},b:{device:'s2',port:'Cu1'},media:'copper',routeVia:['m1']} as any]};
 const out=parseBoard(JSON.stringify(b)) as Board;
 assert.deepEqual((out.cables[0] as any).routeVia,['m1']);
 const bad=parseBoard(JSON.stringify({...b,cables:[{...b.cables[0],routeVia:[1,2]}]})) as Board;
 assert.equal((bad.cables[0] as any).routeVia,undefined);
});
