import test from 'node:test';
import assert from 'node:assert/strict';
import {ledMeaning,ledRole,LED_TABLE,PORT_ROWS,CATALYST_MODES} from '../src/ledMeaning.ts';
import './../src/cli/common.ts';
import {dev,board} from './enterprise-kit.ts';
import {plugCable} from '../src/liveGuide.ts';

test('v43 LED meaning: every role has rows with beginner + expert text, causes and checks; colour/Hz consistent with the look',()=>{
 for(const [role,rows] of Object.entries(LED_TABLE)){assert.ok(rows.length>0,role);for(const r of rows){assert.ok(r.beginner&&r.expert&&r.causes.length&&r.check.length,`${role} ${r.look}`);assert.equal(r.look==='off',r.colour==='off',`${role} ${r.look}`);assert.equal(r.look.startsWith('blinking'),r.hz>0,`${role} ${r.look} hz`);}}
 for(const rows of Object.values(PORT_ROWS))for(const look of ['off','solid green','blinking green','solid amber','blinking amber'])assert.ok(rows.some(r=>r.look===look),look);
 assert.deepEqual(CATALYST_MODES.map(m=>m.mode),['STAT','SPEED','DUPLX','STACK','PoE']);
 assert.equal(ledRole('led:SYST'),'SYS');assert.equal(ledRole('led:BCN'),'BEACON');assert.equal(ledRole('led:PSU1'),'PSU');assert.equal(ledRole('led:HA'),'HA');assert.equal(ledRole('led:ALM'),'ALM');
});
test('v43 LED meaning: system LED reads the live state; port LED explains link, free port and err-disable with the engine reason',()=>{
 const sw=dev('switch','sw','SW1','c9300-48p'),pc=dev('workstation','pc','PC1');let b=board([sw,pc]);
 const sys=ledMeaning(b,'sw','led:SYST')!;assert.equal(sys.look,'solid green');assert.match(sys.meaning,/healthy/);
 const free=ledMeaning(b,'sw','port:Cu1')!;assert.equal(free.look,'off');assert.match(free.meaning,/No link/);assert.ok(free.check.length);
 const r=plugCable(b,{device:'sw',port:'Cu1'},{device:'pc',port:'Cu1'},'cat6-ethernet' as never);if(r.board)b=r.board;
 const up=ledMeaning(b,'sw','port:Cu1','expert')!;assert.match(up.look,/green/);assert.match(up.live??'',/up at/);
 const fail=ledMeaning({...b,devices:b.devices.map(d=>d.id==='sw'?{...d,hw:{...(d.hw??{}),psu:[{failed:true}]}}:d)} as never,'sw','led:PSU','beginner','solid amber')!;assert.match(fail.meaning,/problem/);assert.equal(fail.related?.kind,'psu');
 const amber=ledMeaning(b,'sw','port:Cu1','beginner','blinking amber')!;assert.match(amber.meaning,/shut down by the switch/);assert.ok(amber.causes.some(c=>/BPDU guard/.test(c)));
 const ha=ledMeaning(board([dev('firewall','fw','FW1','pa-3220')]),'fw','led:HA','beginner','off');assert.ok(ha&&/peer|off/.test(ha.meaning));
});
