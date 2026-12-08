import assert from 'node:assert/strict';
import {test} from 'node:test';
import {blank,make,carrier} from '../src/board.ts';
import {acceptsCable,plugCable,liveSuggestion,deviceChecklist,cablesForPort} from '../src/liveGuide.ts';

const two=()=>{const sw={...make('switch',0),id:'sw'},ws={...make('workstation',1),id:'ws',vlan:20},b={...blank(),devices:[sw,ws]};return {b,sw,ws};};

test('cable tray: Cat6 fits RJ-45 only; fiber seats the matching optic; DAC needs SFP28',()=>{
 const {b}=two();
 assert.equal(acceptsCable(b,{device:'sw',port:'Cu1'},'cat6-ethernet').ok,true);
 // An SFP+ cage takes a Cat6 cord only through a copper SFP module (10GBASE-T SFP+ first, 1000BASE-T SFP as the alternative).
 const cu=acceptsCable(b,{device:'sw',port:'Fo1'},'cat6-ethernet');assert.equal(cu.ok,true);assert.equal(cu.optic,'T10G');assert.deepEqual(cu.choices,['T10G','T1G']);
 assert.deepEqual(cablesForPort(b,{device:'ws',port:'Cu1'}),['cat6-ethernet','cat6a-ethernet','cat5e-ethernet','cat8-ethernet','cat6a-sftp','cat6-slim28']);
 const os2=acceptsCable(b,{device:'sw',port:'Fo1'},'os2-lc-lc');assert.equal(os2.ok,true);assert.equal(os2.optic,'LR');
 assert.equal(acceptsCable(b,{device:'sw',port:'Fo1'},'sfp28-dac').ok,true,'SFP28 DAC fits an SFP+ cage (10G)');
 const s1={...make('server',0),id:'s1'},s2={...make('server',1),id:'s2'},b2={...blank(),devices:[s1,s2]};
 const r=plugCable(b2,{device:'s1',port:'Fo1'},{device:'s2',port:'Fo1'},'sfp28-dac');
 assert.ok(r.board,r.reason);assert.equal(r.seated.length,2);assert.equal(carrier(r.board!,r.board!.cables[0]),true);
});

test('live suggestion walks from empty board to a working VLAN with commands',()=>{
 assert.match(liveSuggestion(blank(),{}).title,/Start building/);
 const {b}=two();
 assert.match(liveSuggestion(b,{}).title,/isn't connected/);
 const r=plugCable(b,{device:'ws',port:'Cu1'},{device:'sw',port:'Cu1'},'cat6-ethernet');assert.ok(r.board);
 const port=liveSuggestion(r.board!,{device:'sw',port:'Cu1'});
 assert.equal(port.tone,'warn');assert.equal(port.actions[0].kind,'profile');
 /* v41: lines come from the intent catalogue (src/cli/intents.ts) — typed from the user prompt, VLAN created, verify last */
 assert.deepEqual(port.commands?.lines,['enable','configure terminal','vlan 20','exit','interface Gi1/0/1',' switchport mode access',' switchport access vlan 20',' no shutdown','exit','end','show interfaces Gi1/0/1 switchport']);
 const sw=r.board!.devices.find(d=>d.id==='sw')!;sw.disabled=['Cu1'];
 const down=liveSuggestion(r.board!,{device:'sw',port:'Cu1'});assert.match(down.title,/no carrier/);assert.equal(down.actions[0].kind,'enable');assert.ok(down.commands?.lines.some(l=>l.trim()==='no shutdown'));
 sw.disabled=[];sw.portProfiles={Cu1:{mode:'access',vlan:20}};
 assert.equal(liveSuggestion(r.board!,{device:'sw',port:'Cu1'}).tone,'ok');
 assert.ok(deviceChecklist(r.board!,sw).every(i=>i.done));
});
