/* Device quality, day 1 (Dec 18, 2026), recovered and released Dec 23: Catalyst 9200/9300 network modules.
   Sources: Catalyst 9300 HIG and data sheet; Catalyst 9200 data sheet Table 3 (2Y and 2Q "Supported only on C9200-24PXG, C9200-48PXG"). */
import assert from 'node:assert/strict';
import test from 'node:test';
import {make,parseBoard,serializeBoard,blank,type Device} from '../src/board.ts';
import {panelSpec,MODULE_BAYS,MODULE_CARDS,bayCard} from '../src/panels.ts';
import {moduleOfPort,moduleSlots,seatModule} from '../src/anatomy.ts';
import {specByKey} from '../src/specs/index.ts';

const dev=(modelKey:string,card?:string)=>({...make('switch',0),id:'c',name:'C',modelKey,...(card?{hw:{modules:[{slot:'NM',installed:true,model:card}]}}:{})}) as Device;
const nm=(d:Device)=>panelSpec(d).jacks.filter(j=>j.slot&&moduleOfPort(d,j.slot)==='NM').map(j=>j.label);

test('day 1: every uplink module a data sheet lists for a switch can be seated in it, and the bay offers nothing else',()=>{
 for(const [m,blankPid] of [['c9300x-48hx','C9300-NM-BLANK'],['c9200-48p','C9200-NM-BLANK']] as const){
  const pids=specByKey(m)!.uplinkModules!.map(u=>u.pid);
  assert.deepEqual([...MODULE_BAYS[m][0].options].sort(),[...pids,blankPid].sort(),m);
  for(const p of MODULE_BAYS[m][0].options)assert.ok(MODULE_CARDS[p]&&specByKey(p),p);
 }
});
test('day 1: the seated module decides the uplinks, and each port knows it belongs to the module',()=>{
 for(const [m,card,n,re] of [['c9300x-48hx','C9300X-NM-4C',4,/^HundredGigE1\/1\/[1-4]$/],['c9300x-48hx','C9300X-NM-2C',2,/^HundredGigE1\/1\//],['c9300x-48hx','C9300X-NM-8M',8,/^TenGigabitEthernet1\/1\//],
  ['c9200-48p','C9200-NM-4G',4,/^GigabitEthernet1\/1\/[1-4]$/],['c9200-48p','C9200-NM-4X',4,/^TenGigabitEthernet1\/1\/[1-4]$/],['c9300-48p','C9300-NM-4G',4,/^Gi1\/1\//],['c9300-48p','C9300-NM-2Y',2,/^Twe1\/1\//],['c9300-48p','C9300-NM-2Q',2,/^Fo1\/1\//]] as const){
  const l=nm(dev(m,card));assert.equal(l.length,n,`${card}: ${l.join()}`);assert.ok(l.every(x=>re.test(x)),`${card}: ${l.join()}`);
 }
 assert.deepEqual(nm(dev('c9200-48p','C9200-NM-BLANK')),[]);
 const c=dev('c9200-48p');assert.equal(bayCard(c,'NM')!.pid,'C9200-NM-4X');assert.equal(nm(c).length,4);assert.match(moduleSlots(c)[0].model,/C9200-NM-4X/);
 assert.match(panelSpec(dev('c9200-48p','C9200-NM-4G')).model,/C9200-NM-4G/);
});
test('day 1: a C9200-48P keeps its ports when the module changes, and the board reopens',()=>{
 const c={...dev('c9200-48p'),optics:{Fo4:'SR'}} as Device,b={...blank(),devices:[c]};
 for(const p of ['C9200-NM-4G','C9200-NM-BLANK']){const d={...c,...seatModule(b,c,'NM',p).device} as Device;
  assert.equal(panelSpec(d).jacks.filter(j=>/^GigabitEthernet1\/0\//.test(j.label)).length,48);assert.ok(parseBoard(serializeBoard({...b,devices:[d]})).devices.length);}
});
