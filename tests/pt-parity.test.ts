/* Packet Tracer parity batch 1: the port chooser behind "pick a cable → click a device → choose its port" and the link
   lights at each cable end. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {blank,make,type Board} from '../src/board.ts';
import {chooserPrompt,filterChoices,portChoices} from '../src/cablePortChoices.ts';
import {endLight,stpRowsFor,LIGHT_LEGEND} from '../src/net/linkLights.ts';
import type {StpPortRole} from '../src/net/types.ts';

const office=():Board=>{const b=blank();b.devices=[{...make('switch',0),id:'sw1',name:'SW1'},{...make('workstation',1),id:'pc1',name:'PC1'},{...make('workstation',2),id:'pc2',name:'PC2'}];return b;};

test('port chooser: every port listed with why it can or cannot take the cable; the best free port comes first',()=>{
 const b=office();b.cables=[{id:'c1',media:'copper',type:'cat6-ethernet',a:{device:'sw1',port:'Cu1'},b:{device:'pc1',port:'Cu1'}}];
 const c=portChoices(b,'sw1',{type:'cat6-ethernet'})!;
 const all=c.groups.flatMap(g=>g.items);
 assert.equal(c.deviceName,'SW1');assert.equal(c.total,all.length);assert.ok(c.total>4);
 const cu1=all.find(i=>i.port==='Cu1')!;assert.equal(cu1.state,'taken');assert.match(cu1.why!,/Already connected to PC1/);assert.equal(cu1.far,'pc1');
 assert.equal(c.recommended,'Cu2','the next free compatible port is recommended (same rule as drop-on-device)');
 const fibreOnPc=portChoices(b,'pc2',{type:'om4-lc-lc'})!.groups.flatMap(g=>g.items);
 assert.ok(fibreOnPc.length&&fibreOnPc.every(i=>i.state==='unfit'&&(i.why??'').length>5),'a fibre cable fits no port on a copper-only PC, and each row says why');
 assert.equal(portChoices(b,'pc2',{type:'om4-lc-lc'})!.recommended,undefined);
 assert.equal(c.free,all.filter(i=>i.state==='free').length);
 assert.ok(c.groups.every(g=>g.items.length>0)&&c.groups.length>=1);
});

test('port chooser: the second end refuses the device the cable starts on; no cable type lists every free port',()=>{
 const b=office();
 const same=portChoices(b,'sw1',{type:'cat6-ethernet',from:{device:'sw1',port:'Cu2'}})!;
 assert.ok(same.groups.flatMap(g=>g.items).every(i=>i.state==='same'));assert.equal(same.recommended,undefined);
 const pc=portChoices(b,'pc2',{type:'cat6-ethernet',from:{device:'sw1',port:'Cu2'}})!;
 assert.equal(pc.recommended,'Cu1');assert.ok(pc.free>=1);
 const any=portChoices(b,'sw1')!;assert.equal(any.free,any.total);assert.ok(any.recommended);
 assert.equal(portChoices(b,'nope'),undefined);
});

test('port chooser: filter by name, media or slot; prompt names the end that comes next',()=>{
 const b=office();const c=portChoices(b,'sw1',{type:'cat6-ethernet'})!;
 const sfp=filterChoices(c,'sfp').flatMap(g=>g.items);assert.ok(sfp.every(i=>/sfp/i.test(i.name+i.media+i.port)));
 assert.equal(filterChoices(c,'  ').length,c.groups.length);assert.equal(filterChoices(c,'zzzz').length,0);
 assert.match(chooserPrompt('Cat6','SW1'),/first end/);assert.match(chooserPrompt('Cat6','PC1','SW1 Gi1/0/2'),/from SW1 Gi1\/0\/2 .*finish/);
});

test('link lights: red for no link or shut, amber when STP holds the port in every VLAN, green otherwise',()=>{
 const rows:StpPortRole[]=[{device:'sw2',port:'Cu3',vlan:1,role:'alternate',state:'blocking',cost:4},{device:'sw2',port:'Cu4',vlan:1,role:'designated',state:'forwarding',cost:4},{device:'sw2',port:'Cu4',vlan:20,role:'alternate',state:'blocking',cost:4},{device:'sw3',port:'Fo1/2',vlan:1,role:'designated',state:'learning',cost:2}];
 const end=(port:string,extra={})=>({device:'sw2',port,name:`SW2 ${port}`,...extra});
 assert.equal(endLight(end('Cu1'),false,'far end is powered off.',rows)!.colour,'red');
 assert.match(endLight(end('Cu1'),false,'far end is powered off.',rows)!.why,/No link: far end is powered off\./);
 assert.equal(endLight(end('Cu1',{adminDown:true}),true,'',rows)!.colour,'red');
 const amber=endLight(end('Cu3'),true,'',rows)!;assert.equal(amber.colour,'amber');assert.match(amber.why,/blocks this port .*alternate.*VLAN 1/);
 const mixed=endLight(end('Cu4'),true,'',rows)!;assert.equal(mixed.colour,'green');assert.match(mixed.why,/VLAN 20 only/);
 assert.equal(endLight({device:'sw3',port:'Fo1',name:'SW3 Fo1'},true,'',rows)!.colour,'amber','a breakout lane matches its cage');
 assert.match(endLight({device:'sw3',port:'Fo1',name:'SW3 Fo1'},true,'',rows)!.why,/still learning/);
 assert.equal(endLight(end('Cu9'),true,'',rows)!.colour,'green');
 assert.equal(endLight(end('Cu9',{passive:true}),true,'',rows),undefined,'patch panels have no LED');
 assert.equal(stpRowsFor(rows,'sw2','Cu4').length,2);
 // a breakout lane's own rows win: a forwarding sibling lane does not turn a blocked lane green
 const lanes:StpPortRole[]=[{device:'sw9',port:'Fo1/1',vlan:1,role:'designated',state:'forwarding',cost:2},{device:'sw9',port:'Fo1/2',vlan:1,role:'alternate',state:'blocking',cost:2}];
 assert.equal(endLight({device:'sw9',port:'Fo1/2',name:'SW9 Fo1/2'},true,'',lanes)!.colour,'amber');
 assert.equal(endLight({device:'sw9',port:'Fo1/1',name:'SW9 Fo1/1'},true,'',lanes)!.colour,'green');
 assert.deepEqual(Object.keys(LIGHT_LEGEND),['green','amber','red']);
});
