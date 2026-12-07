/* Packet Tracer interop (Layer A, plain XML). Fixtures are hand-written by us in the PT XML shape — no Cisco files. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {importPtXml,exportPtXml,readPt,mapPtModel,mapPtCable} from '../src/interop/pt/index.ts';
import {parseXml,serializeXml} from '../src/interop/pt/xml.ts';
import {createNetRuntime} from '../src/net/engine.ts';
import {runningConfig} from '../src/cli/ios.ts';
import {flavorOf} from '../src/cli/common.ts';
import {parseBoard,serializeBoard,type Board} from '../src/board.ts';
import {planNetwork,defaultRequest} from '../src/planner/index.ts';
import {FEATURES,notSimulatedMessage,limitationLines,statusLine} from '../src/features.ts';

const fx=(n:string)=>readFileSync(new URL(`./fixtures/pt/${n}`,import.meta.url),'utf8');
const ping=(b:Board,from:string,ip:string)=>Boolean(createNetRuntime().ping(b,b.devices.find(d=>d.name===from)!.id,ip,{count:3}).replies?.some(r=>r.type==='echo-reply'));
/** Board summary that must survive a round trip: devices (name, kind, model, position, host addressing), cables (ends,
    type) and each IOS device's running-config. */
const sig=(b:Board)=>JSON.stringify({d:b.devices.map(d=>[d.name,d.kind,d.modelKey,d.x,d.y,JSON.stringify(d.net?.host??null)]).sort(),
 c:b.cables.map(c=>{const n=(id:string)=>b.devices.find(d=>d.id===id)!.name;return [`${n(c.a.device)}:${c.a.port}`,`${n(c.b.device)}:${c.b.port}`].sort().join(' ⇄ ')+` ${c.type}`;}).sort(),
 cfg:b.devices.filter(d=>flavorOf(d)==='ios'&&d.kind!=='firewall').map(d=>[d.name,runningConfig(d).split('\n').filter(l=>!/^(Building|Current configuration|!|$)/.test(l.trim())&&!/secret 9 /.test(l))]),notes:(b.notes??[]).map(n=>[n.x,n.y,n.text])});

test('xml: tolerant reader (entities, CDATA, comments, unclosed tags) and deterministic serializer',()=>{
 const t=parseXml('<?xml version="1.0"?><!DOCTYPE x><A k="1 &amp; 2"><!-- c --><B>x &lt; y &#65;&#x42; &bogus;</B><C><![CDATA[<raw> & ]]></C><D/><E>open');
 const a=t.children[0];assert.equal(a.name,'A');assert.equal(a.attrs.k,'1 & 2');assert.equal(a.children[0].text,'x < y AB &bogus;');assert.equal(a.children[1].text,'<raw> & ');assert.equal(a.children.length,4);
 const s1=serializeXml(t),s2=serializeXml(parseXml(s1));assert.equal(s1,s2,'serialize ∘ parse is a fixed point');
 assert.ok(serializeXml(parseXml('<L><LINE> ip address 1.1.1.1 255.0.0.0</LINE></L>')).includes('<LINE> ip address'),'leading spaces in config lines survive');
});

test('import: devices mapped (exact/substituted), links re-cabled, configs replayed through the real CLI, honest report',()=>{
 const {board,report}=importPtXml(fx('branch-lab.xml'));
 assert.equal(parseBoard(serializeBoard(board)).devices.length,board.devices.length,'board round-trips through our own save format');
 const dev=(n:string)=>report.devices.find(d=>d.name===n)!;
 assert.equal(dev('R1').match,'substituted');assert.match(dev('R1').model,/C8300/);assert.match(dev('SW1').model,/C9200L/);assert.equal(dev('PC0').match,'exact');assert.match(dev('ISP Cloud').model,/ISP/);
 // cables: 6 Ethernet links + the serial link as V.35 on a C8300 + NIM-2T, DCE on PT's DCE (FROM) end
 assert.equal(board.cables.length,7);const ser=board.cables.find(c=>c.type==='serial-v35')!;assert.ok(ser,'serial link kept');
 const R1d=board.devices.find(d=>d.name==='R1')!;assert.equal((ser.dce==='a'?ser.a:ser.b).device,R1d.id,'R1 is the DCE');assert.ok((R1d.hw as {modules?:{model:string}[]}).modules?.some(m=>m.model==='NIM-2T'));
 // access ports keep their numbering; the 2960 copper uplink lands on a free copper port, and is reported
 const sw=board.devices.find(d=>d.name==='SW1')!,pc0=board.devices.find(d=>d.name==='PC0')!;
 const c=board.cables.find(x=>[x.a.device,x.b.device].includes(pc0.id))!;assert.equal(c.a.device===sw.id?c.a.port:c.b.port,'Cu1','Fa0/1 → Gi1/0/1');
 assert.ok(report.ports.some(p=>p.device==='SW1'&&p.from==='GigabitEthernet0/1'&&/GigabitEthernet1\/0\/\d+/.test(p.to)));
 // config replay: R1 addressing / DHCP / static route applied; EIGRP + serial lines reported with the registry message
 const r1=report.config.find(x=>x.device==='R1')!;assert.ok(r1.applied>=15);
 assert.equal(r1.notSimulated.length,0,JSON.stringify(r1.notSimulated));
 assert.ok(!r1.notSimulated.some(x=>/eigrp/.test(x.line)),'EIGRP is simulated now: applied');
 assert.ok(r1.notSimulated.every(x=>!/^ ?(description|ip address 192|default-router)/.test(x.line.trim())),'supported lines are applied');
 const R1=board.devices.find(d=>d.name==='R1')!;assert.match(runningConfig(R1),/ip route 0\.0\.0\.0 0\.0\.0\.0 203\.0\.113\.1/);assert.equal((R1.net as {saved?:boolean}).saved,true,'written to startup');
 // the imported network works: PC0 reaches its gateway, the switch SVI and the server
 for(const ip of ['192.168.10.1','192.168.10.2','192.168.10.20'])assert.ok(ping(board,'PC0',ip),ip);
 assert.ok(ping(board,'R1','10.0.0.2'),'serial link up: DCE clock replayed on R1');
 assert.match(report.banner,/^Imported from Packet Tracer — \d+ notes?$/);assert.ok(report.notes.some(n=>/Canvas drawings not imported/.test(n)));
 assert.equal(board.notes?.[0].text,'Branch lab — default route to the ISP');
});

test('round trip: import → export → import is identical (and export is byte-stable)',()=>{
 for(const f of ['branch-lab.xml','home-activity.xml']){
  const a=importPtXml(fx(f)),x1=exportPtXml(a.board),b=importPtXml(x1.xml),x2=exportPtXml(b.board);
  assert.equal(sig(b.board),sig(a.board),`${f}: boards identical`);assert.equal(x2.xml,x1.xml,`${f}: export byte-identical`);
  assert.equal(readPt(x1.xml).devices.length,a.board.devices.length);
 }
 // a planner design exports and re-imports too (what PT cannot hold is listed)
 const p=planNetwork(defaultRequest('small-business')).board,e=exportPtXml(p);
 assert.ok(e.dropped.some(d=>/rack/i.test(d))&&e.dropped.some(d=>/features Packet Tracer does not model/.test(d)));
 const back=importPtXml(e.xml);assert.ok(back.board.devices.length>=p.devices.filter(d=>d.kind!=='patch').length-2);
});

test('activity (.pka XML): only the network is read; assessment and locks are reported, never interpreted',()=>{
 const {board,report}=importPtXml(fx('home-activity.xml'));
 assert.equal(report.source.activity,true);assert.ok(report.notes.some(n=>/Activity file: only the network was imported/.test(n)&&/assessment/.test(n)));
 const r=board.devices.find(d=>d.name==='Home Router')!;assert.equal(r.modelKey,'archer-ax55');
 assert.ok(report.config.some(c=>c.device==='Home Router'&&/no IOS CLI|not configured through an IOS CLI/.test(c.notSimulated[0]?.reason??'')),'GUI router settings are reported, not replayed');
});

test('model and cable maps',()=>{
 assert.equal(mapPtModel('Switch','2960-24TT').modelKey,'c9200l-24p-4x');assert.equal(mapPtModel('MultiLayerSwitch','3560-24PS').modelKey,'c9300-48p');
 assert.equal(mapPtModel('Router','ISR4331').modelKey,'c8300-2n2s-4t2x');assert.equal(mapPtModel('Pc','PC-PT').match,'exact');assert.equal(mapPtModel('Sniffer','Sniffer').match,'unsupported');
 assert.equal(mapPtCable('eStraightThrough').type,'cat6-ethernet');assert.equal(mapPtCable('eFiber').type,'om4-lc-lc');assert.equal(mapPtCable('eSerialDCE').type,'serial-v35');assert.equal(mapPtCable('eSerialDTE').dceFrom,false);assert.equal(mapPtCable('ePhone').status,'dropped');assert.equal(mapPtCable('eConsole').type,'console-rollover');
});

test('feature registry: one source of truth (export, PortSettings, CLI message)',()=>{
 const st=(id:string)=>FEATURES.find(f=>f.id===id)!.status;
 assert.equal(st('rf'),'simulated');assert.equal(st('fwha'),'simulated');assert.equal(st('qos'),'simulated');assert.equal(st('nbar'),'partial');
 for(const id of ['vpn','ips','mlag','vxlan','dtp'])assert.ok(FEATURES.some(f=>f.id===id),id);
 assert.equal(notSimulatedMessage('interface Serial0/1/0'),undefined);assert.equal(notSimulatedMessage('aaa new-model'),undefined);assert.match(notSimulatedMessage(' encapsulation frame-relay')!,/^% Not simulated in Network Atlas: Frame Relay/);assert.match(notSimulatedMessage(' dot1x pae authenticator')!,/802\.1X/);assert.equal(notSimulatedMessage('router ospf 1'),undefined);assert.equal(notSimulatedMessage('router eigrp 10'),undefined);
 assert.ok(!limitationLines().some(l=>/first-hop|HSRP|high availability|roaming/i.test(l)),'nothing simulated is listed as a limitation');
 assert.match(statusLine('l2'),/simulated in Network Atlas\.$/);
});

test('File menu items: PT XML import/export present; .pkt/.pka disabled (no decoder shipped)',async()=>{
 const {interopMenu,summary}=await import('../src/interop/menu.ts');const ctx={board:planNetwork(defaultRequest('home')).board,replace:()=>{},note:()=>{}};
 const im=interopMenu('import',ctx),ex=interopMenu('export',ctx);const lab=(xs:typeof im)=>xs.filter(x=>x!=='-').map(x=>(x as {label:string;disabled?:boolean}));
 assert.ok(lab(im).some(x=>/Packet Tracer XML/.test(x.label)&&!x.disabled));assert.ok(lab(ex).some(x=>/Packet Tracer XML/.test(x.label)&&!x.disabled));
 assert.ok(lab(im).some(x=>/\.pkt/.test(x.label)&&x.disabled)&&lab(ex).some(x=>/\.pkt/.test(x.label)&&x.disabled),'encrypted formats are placeholders only');
 assert.match(summary(importPtXml(fx('branch-lab.xml')).report),/devices \(\d+ substituted\), 7 links, \d+ config lines applied/);
});

test('CLI replay coverage of our own exports: every planner tier re-imports with ≥ 99 % of config lines applied',()=>{
 for(const t of ['home','small-business','commercial','enterprise','data-center'] as const){
  const b=planNetwork(defaultRequest(t)).board,r=importPtXml(exportPtXml(b).xml).report;
  const ap=r.config.reduce((a,c)=>a+c.applied,0),bad=r.config.filter(c=>c.applied>0).reduce((a,c)=>a+c.notSimulated.length,0);
  assert.ok(ap===0||ap/(ap+bad)>=0.99,`${t}: ${ap} applied, ${bad} refused — ${r.config.flatMap(c=>c.notSimulated.map(x=>`${c.device}: ${x.line}`)).slice(0,3).join('; ')}`);
  assert.equal(r.devices.filter(d=>d.match!=='exact').length,0,`${t}: our own models re-import exactly`);
 }
});
