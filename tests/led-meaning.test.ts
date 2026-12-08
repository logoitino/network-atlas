import test from 'node:test';
import assert from 'node:assert/strict';
import {ledMeaning,ledRole,LED_TABLE,PORT_ROWS,CATALYST_MODES} from '../src/ledMeaning.ts';
import './../src/cli/common.ts';
import {dev,board} from './enterprise-kit.ts';
import {plugCable} from '../src/liveGuide.ts';
import {ports} from '../src/board.ts';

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

test('v43 phase 2: every rendered LED look in every lab has a table row with the same colour and blink (Hz > 0 iff blinking)',async()=>{
 const {LAB_PRESETS}=await import('../src/labs.ts');const {ledState}=await import('../src/anatomy.ts');const {panelSpec}=await import('../src/panels.ts');const {ports}=await import('../src/board.ts');
 const miss:string[]=[];let nSys=0,nPort=0;
 for(const lab of LAB_PRESETS){const b=lab.make();
  for(const d of b.devices.slice(0,160)){const legend=panelSpec(d).legend??[];
   for(const name of legend){const id=/^(BCN|LOC|ID|UID|BEACON)$/i.test(name)?'led:BEACON':`led:${name}`;const ls=ledState(b,d,id),look=ls.look.replace(/^solid off$/,'off');const m=ledMeaning(b,d.id,id);nSys++;
    if(!m||m.rowLook!==look){miss.push(`${lab.id} ${d.modelKey??d.kind} ${name}: rendered "${look}" has no row`);continue;}
    if(look!=='off'&&!look.split(' ').slice(-1)[0].startsWith(m.colour))miss.push(`${lab.id} ${name}: colour ${m.colour} vs ${look}`);
    if(ls.blink!==m.hz>0)miss.push(`${lab.id} ${d.modelKey} ${name}: blink ${ls.blink} vs table ${m.hz} Hz`);}
   for(const p of ports(d).slice(0,12)){const m=ledMeaning(b,d.id,`port:${p}`);nPort++;if(!m||m.rowLook!==m.look)miss.push(`${lab.id} ${d.modelKey??d.kind} port ${p}: no row`);else if(m.look.startsWith('blinking')!==m.hz>0)miss.push(`${lab.id} port ${p}: blink/hz`);}
  }}
 assert.deepEqual(miss.slice(0,12),[],`${miss.length} mismatches of ${nSys} system + ${nPort} port LEDs`);assert.ok(nSys>300&&nPort>500,`${nSys}/${nPort}`);
});
test('v43 phase 2: PA-3220 8 LEDs, FortiGate STATUS/HA, CW9166 / AP-635 / UniFi ring, phone line key, PDU status and server NIC rows by name',()=>{
 const pa=dev('firewall','pa','PA','pa-3220'),fg=dev('firewall','fg','FG','fortigate-100f');let b=board([pa,fg]);
 for(const n of ['PWR','STS','HA','TMP','ALM','FANS','PWR1','PWR2']){const m=ledMeaning(b,'pa',`led:${n}`)!;assert.ok(m,n);assert.ok(m.check.length&&m.causes.length,n);}
 assert.equal(ledMeaning(b,'pa','led:HA')!.look,'off');assert.match(ledMeaning(b,'pa','led:HA')!.meaning,/High availability is off/);
 assert.match(ledMeaning(b,'pa','led:ALM','beginner','solid red')!.meaning,/hardware part has failed/);
 assert.match(ledMeaning(b,'pa','led:HA','expert','solid amber')!.meaning,/passive/);
 assert.match(ledMeaning(b,'fg','led:HA','beginner','solid red')!.meaning,/HA cluster has a problem/);assert.equal(ledMeaning(b,'fg','led:STATUS')!.look,'solid green');
 const ap=dev('ap','ap','AP1','cw9166i'),ar=dev('ap','ar','AP2','ap-635'),uf=dev('ap','uf','AP3','u7-pro'),ph=dev('phone','ph','PH','cp-8841'),pd=dev('power','pd','PDU','pdu-0u-ap8868'),sv=dev('server','sv','SRV','r660');b=board([ap,ar,uf,ph,pd,sv]);
 const c=ledMeaning(b,'ap','led:STATUS')!;assert.equal(c.look,'blinking green/amber');assert.match(c.meaning,/looking for its controller/);
 assert.match(ledMeaning(b,'ap','led:STATUS','expert','blinking amber')!.meaning,/insufficient PoE/);
 assert.match(ledMeaning(b,'ar','led:STATUS')!.meaning,/starting up|searching/);assert.match(ledMeaning(b,'ar','led:STATUS','beginner','solid amber')!.meaning,/reduced power/);
 const u=ledMeaning(b,'uf','led:STATUS')!;assert.match(u.look,/white|blue/);
 assert.equal(ledMeaning(b,'ph','led:LINE1')!.look,'off');assert.match(ledMeaning(b,'ph','led:LINE1','beginner','blinking amber')!.meaning,/ringing/);
 assert.match(ledMeaning(b,'pd','led:STATUS','beginner','solid red')!.meaning,/overloaded/);
 const nic=ledMeaning(b,'sv',`port:${ports(sv)[0]}`)!;assert.match(nic.meaning,/server port/);assert.match(ledMeaning(b,'sv',`port:${ports(sv)[0]}`,'beginner','solid amber')!.meaning,/lower speed/);
});

test('v43 startup smoke: ledMeaning imports cleanly first (no engine / CLI registry cycle) in a fresh process, in either order',async()=>{
 const {execFileSync}=await import('node:child_process');
 for(const order of [['./src/ledMeaning.ts','./src/board.ts','./src/cli/common.ts','./src/net/portDetail.ts'],['./src/cli/common.ts','./src/ledMeaning.ts'],['./src/ledMeaning.ts','./src/net/portDetail.ts','./src/anatomy.ts','./src/chassis.ts']]){
  const code=`for(const m of ${JSON.stringify(order)})await import(m);const L=await import('./src/ledMeaning.ts');if(typeof L.ledMeaning!=='function')throw new Error('no export');console.log('ok')`;
  const out=execFileSync(process.execPath,['--experimental-strip-types','--no-warnings','--input-type=module','-e',code],{cwd:new URL('..',import.meta.url).pathname,encoding:'utf8'});
  assert.match(out,/ok/,order.join(' → '));
 }
 const src=(await import('node:fs')).readFileSync(new URL('../src/ledMeaning.ts',import.meta.url),'utf8');
 assert.ok(!/from '\.\/net\//.test(src)&&!/from '\.\/cli\//.test(src),'ledMeaning must not import the engine or the CLI registry statically');
});
test('v43: err-disable live reason comes through the registered engine port detail (cause + time)',async()=>{
 const {registerLedPortDetail}=await import('../src/ledMeaning.ts');
 const sw=dev('switch','sw','SW1','c9300-48p');const b=board([sw]);
 registerLedPortDetail((_b,_rt,d,p)=>d==='sw'&&p==='Cu3'?{status:{errDisabled:{cause:'bpduguard',since:'14:02'}}}:undefined);
 const m=ledMeaning(b,'sw','port:Cu3','beginner','blinking amber')!;assert.match(m.live??'',/err-disabled by BPDU guard at 14:02/);
});
