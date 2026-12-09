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
 /* v49 A136: on a Catalyst, err-disable is SOLID amber (not forwarding); blinking amber is STP-blocked */const amber=ledMeaning(b,'sw','port:Cu1','beginner','solid amber')!;assert.match(amber.meaning,/not forwarding/);assert.ok(amber.causes.some(c=>/err-disabled/.test(c)));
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
   for(const p of ports(d).slice(0,12)){const m=ledMeaning(b,d.id,`port:${p}`);nPort++;if(!m||m.rowLook!==m.look)miss.push(`${lab.id} ${d.modelKey??d.kind} port ${p}: no row`);else if(/^(blinking|alternating)/.test(m.look)!==m.hz>0)miss.push(`${lab.id} port ${p}: blink/hz`);}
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

/* ───────────── v49 truth corrections (fact-check audit, /tmp/atlas/truth/AUDIT-1.md) ───────────── */
test('AUDIT A136: Catalyst 9300 port LED — blinking amber = STP-blocked receiving control frames; alternating green/amber = link fault; err-disabled = solid amber',async()=>{
 const {portLinkLed}=await import('../src/ledBehavior.ts');const {PORT_ROWS}=await import('../src/ledMeaning.ts');
 const cat='Catalyst C9300-48P';
 assert.deepEqual([portLinkLed('cisco',cat,'down',{reason:'STP blocking'}).colour,portLinkLed('cisco',cat,'down',{reason:'STP blocking'}).hz>0],['amber',true]);
 const lf=portLinkLed('cisco',cat,'down',{reason:'link fault: CRC errors'});assert.equal(lf.alt,'green');assert.equal(lf.colour,'amber');
 const ed=portLinkLed('cisco',cat,'down',{reason:'err-disabled (bpduguard)'});assert.equal(ed.colour,'amber');assert.equal(ed.hz,0);
 const rows=PORT_ROWS.cisco;assert.match(rows.find(r=>r.look==='blinking amber')!.expert,/STP and only receiving control frames/);
 assert.match(rows.find(r=>r.look==='alternating green/amber')!.expert,/link fault/i);assert.match(rows.find(r=>r.look==='solid amber')!.expert,/blocked by STP and not forwarding/); /* refined by A164 */
 assert.match(PORT_ROWS.arista.find(r=>r.look==='blinking amber')!.expert,/failed diagnostics/,'A142: Arista flashing yellow = failed diagnostics');
 assert.notDeepEqual(PORT_ROWS.cisco,PORT_ROWS.juniper,'rows are per family');
});
test('AUDIT A137: Catalyst SPEED mode — off 10M, solid green 100M, single flash 1G, blinking twice multigig',async()=>{
 const sp=CATALYST_MODES.find(m=>m.mode==='SPEED')!.meaning;
 assert.match(sp,/off 10 Mb\/s/);assert.match(sp,/green 100 Mb\/s/);assert.match(sp,/single green flash.*1 Gb\/s/);assert.match(sp,/blinking twice 2\.5\/5\/10 Gb\/s/);assert.doesNotMatch(sp,/green blink 100/);
});
test('AUDIT A141: Nexus 93180YC-FX3 STS — flashing amber = normal boot, amber = minor temp alarm, red = major temp alarm (own table)',async()=>{
 const {statusLedAt}=await import('../src/ledBehavior.ts');
 const nx=dev('switch','nx','N1',undefined,{reference:'nexus-93180yc-fx3'} as never);const b=board([nx]);
 const boot=statusLedAt(nx,10_000);assert.equal(boot.led.colour,'amber');assert.ok(boot.led.hz>0,'booting = flashing amber');assert.equal(statusLedAt(nx,1e9).led.colour,'green');
 const m=(look:string)=>ledMeaning(b,'nx','led:STS','expert',look)!;
 assert.match(m('blinking amber').meaning,/booting/);assert.match(m('solid amber').meaning,/minor alarm/);assert.match(m('solid red').meaning,/major alarm/);
 assert.doesNotMatch(m('blinking amber').meaning,/POST failure|serious/,'not the Catalyst "serious fault" row');
 const c9=dev('switch','c9','C1','c9300-48p');assert.match(ledMeaning(board([c9]),'c9','led:SYST','expert','blinking amber')!.meaning,/POST failure|fault/,'Catalyst keeps its own row');
});
test('AUDIT A143/A144: Arista STATUS stays green on one PSU/fan failure, amber = ≥2 fans down; boot = blinking green (QSG)',async()=>{
 const {statusLedAt,BOOT_SEQUENCE}=await import('../src/ledBehavior.ts');const {ledState}=await import('../src/anatomy.ts');
 const models=['arista-7050dx4-32s','arista-7050cx3-32s','arista-7280sr3-48yc8','arista-7060x6-64pe'];
 for(const k of models){const a=dev('switch','a','A1',k);const b=board([a]);
  assert.equal(ledMeaning(b,'a','led:STATUS','expert','solid green')!.meaning.includes('single PSU or fan'),true,k);
  assert.match(ledMeaning(b,'a','led:STATUS','expert','solid amber')!.meaning,/two or more fans/i,k);
  const fan1={...a,pulledFan:1} as never;const s1=ledState(board([fan1]),fan1,'led:STATUS');assert.equal(s1.look,'solid green',`${k}: one fan out keeps STATUS green (${s1.meaning})`);
 }
 assert.ok(BOOT_SEQUENCE.arista.every(p=>p.led.colour==='green'),'no undocumented amber boot phases');
 assert.equal(statusLedAt(dev('switch','a','A1','arista-7050dx4-32s'),5_000).led.hz>0,true,'powering up = blinking green');
});
test('AUDIT A164: Catalyst admin-shutdown = OFF; solid amber = STP blocked / not forwarding (err-disabled → amber marked as not in the C9300 HIG)',async()=>{
 const {portLinkLed,disabledPort}=await import('../src/ledBehavior.ts');
 assert.equal(portLinkLed('cisco','Catalyst C9300-48P','disabled').colour,'off');assert.equal(disabledPort('cisco').colour,'off');
 const row=PORT_ROWS.cisco.find(r=>r.look==='solid amber')!;assert.match(row.expert,/blocked by STP and not forwarding/);assert.match(row.expert,/administratively shut port is OFF/);assert.match(row.expert,/not in the C9300 HIG/);
 assert.doesNotMatch(row.expert,/disabled by management/);
});
test('AUDIT A165/A166: Arista 7368X4 supervisor and 710P STATUS have their own rows (not the 7100-gen3 table)',async()=>{
 const x=dev('switch','x','X1','arista-7368x4');const b=board([x]);
 assert.match(ledMeaning(b,'x','led:STATUS','expert','solid green')!.meaning,/all linecards/i);assert.match(ledMeaning(b,'x','led:STATUS','expert','solid red')!.meaning,/linecard has failed/);
 assert.match(ledMeaning(b,'x','led:FAN','expert','solid amber')!.meaning,/at least one fan is missing or has failed/);assert.match(ledMeaning(b,'x','led:FAN','expert','solid red')!.meaning,/additional functional fans/);
 assert.equal(ledMeaning(b,'x','led:STATUS','expert','solid blue')?.rowLook==='solid blue',false,'no blue state documented on the 7368X4');
 const p=dev('switch','p','P1','arista-710p-16p');const bp=board([p]);
 const amb=ledMeaning(bp,'p','led:STATUS','expert','solid amber')!.meaning;assert.match(amb,/overheating|critical threshold/);assert.doesNotMatch(amb,/fans/);
 assert.match(ledMeaning(bp,'p','led:STATUS','expert','solid blue')!.meaning,/locator/);
});
