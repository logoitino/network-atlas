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
 assert.equal(dev('R1').match,'substituted');assert.match(dev('R1').model,/C8300/);assert.match(dev('SW1').model,/C9200L/);assert.equal(dev('PC0').match,'substituted','a file Packet Tracer wrote names a generic PC, so the model we pick is a substitution');
 assert.match(dev('PC0').note??'',/stands in/);assert.match(dev('ISP Cloud').model,/ISP/);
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
 assert.ok(e.dropped.some(d=>/rack/i.test(d)),e.dropped.join('; '));
 // only features this lab actually uses are listed (a small-business plan has APs and PoE, not VXLAN or MLAG)
 assert.ok(e.dropped.some(d=>/Wi-Fi RF|PoE/.test(d))&&!e.dropped.some(d=>/VXLAN|MLAG/.test(d)),e.dropped.join('; '));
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
 assert.equal(mapPtModel('Router','ISR4331').modelKey,'c8300-2n2s-4t2x');assert.equal(mapPtModel('Pc','PC-PT').match,'substituted');assert.equal(mapPtModel('Pc','PC-PT','optiplex-7010t').match,'exact');assert.equal(mapPtModel('Sniffer','Sniffer').match,'unsupported');
 assert.equal(mapPtCable('eStraightThrough').type,'cat6-ethernet');assert.equal(mapPtCable('eFiber').type,'om4-lc-lc');assert.equal(mapPtCable('eSerialDCE').type,'serial-v35');assert.equal(mapPtCable('eSerialDTE').dceFrom,false);assert.equal(mapPtCable('ePhone').status,'dropped');assert.equal(mapPtCable('eConsole').type,'console-rollover');
});

test('feature registry: one source of truth (export, PortSettings, CLI message)',()=>{
 const st=(id:string)=>FEATURES.find(f=>f.id===id)!.status;
 assert.equal(st('rf'),'simulated');assert.equal(st('fwha'),'simulated');assert.equal(st('qos'),'simulated');assert.equal(st('nbar'),'partial');
 for(const id of ['vpn','ips','mlag','vxlan','dtp'])assert.ok(FEATURES.some(f=>f.id===id),id);
 assert.equal(notSimulatedMessage('interface Serial0/1/0'),undefined);assert.equal(notSimulatedMessage('aaa new-model'),undefined);assert.match(notSimulatedMessage(' encapsulation frame-relay')!,/^% Not simulated in Network Atlas: Frame Relay/);assert.equal(notSimulatedMessage(' dot1x pae authenticator'),undefined,'802.1X is simulated since v45');assert.equal(notSimulatedMessage('ip multicast-routing distributed'),undefined,'multicast is simulated since v45');assert.equal(notSimulatedMessage('router ospf 1'),undefined);assert.equal(notSimulatedMessage('router eigrp 10'),undefined);
 assert.ok(!limitationLines().some(l=>/first-hop|HSRP|high availability|roaming/i.test(l)),'nothing simulated is listed as a limitation');
 assert.match(statusLine('l2'),/simulated in Network Atlas\.$/);
});

test('File menu items: PT XML import/export present; .pkt/.pka say how to turn them on',async()=>{
 const {interopMenu,summary}=await import('../src/interop/menu.ts');const ctx={board:planNetwork(defaultRequest('home')).board,replace:()=>{},note:()=>{}};
 const im=interopMenu('import',ctx),ex=interopMenu('export',ctx);const lab=(xs:typeof im)=>xs.filter(x=>x!=='-').map(x=>(x as {label:string;disabled?:boolean}));
 assert.ok(lab(im).some(x=>/Packet Tracer XML/.test(x.label)&&!x.disabled));assert.ok(lab(ex).some(x=>/Packet Tracer XML/.test(x.label)&&!x.disabled));
 assert.ok(lab(im).some(x=>/\.pkt.*turn on in Settings/.test(x.label))&&lab(ex).some(x=>/\.pkt.*turn on in Settings/.test(x.label)),'the switch is named in the label, not only in a tooltip');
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

/* ---- Layer B: the .pkt / .pka codec (clean-room; see src/interop/pt/SOURCES.md) */
const hx=(s:string)=>Uint8Array.from((s.match(/../g)??[]).map(h=>parseInt(h,16)));
const HX=(a:Uint8Array)=>[...a].map(x=>x.toString(16).padStart(2,'0')).join('').toUpperCase();

test('Twofish: published known-answer vectors (128 / 192 / 256-bit keys)',async()=>{
 const {twofishKey,twofishEncryptBlock}=await import('../src/interop/pt/pkt/twofish.ts');
 const enc=(k:string,p:string)=>HX(twofishEncryptBlock(twofishKey(hx(k)),hx(p)));
 const Z=(n:number)=>'0'.repeat(n);
 // all-zero key / all-zero plaintext, the three key sizes
 assert.equal(enc(Z(32),Z(32)),'9F589F5CF6122C32B6BFEC2F2AE8C35A');
 assert.equal(enc(Z(48),Z(32)),'EFA71F788965BD4453F860178FC19101');
 assert.equal(enc(Z(64),Z(32)),'57FF739D4DC92C1BD7FC01700CC8216F');
 // ECB variable-text set, zero key (I=1, 2 for 128-bit; I=128 for 256-bit)
 assert.equal(enc(Z(32),'80000000000000000000000000000000'),'73B9FF14CF2589901FF52A0D6F4B7EDE');
 assert.equal(enc(Z(32),'40000000000000000000000000000000'),'F5A9150BAB6D6AEBD6B4F97D9E93B28B');
 assert.equal(enc(Z(64),'00000000000000000000000000000001'),'23D1247EFF4CA8CBB378DF118369821E');
 assert.throws(()=>twofishKey(new Uint8Array(13)),/16, 24 or 32/);
});

test('EAX: the test vectors of the EAX paper (appendix G, EAX-AES128)',async()=>{
 const {eaxEncrypt,eaxDecrypt}=await import('../src/interop/pt/pkt/eax.ts');
 const {createCipheriv}=await import('node:crypto');
 const aes=(k:Uint8Array)=>({blockSize:16 as const,encrypt:(b:Uint8Array)=>{const c=createCipheriv('aes-128-ecb',Buffer.from(k),null);c.setAutoPadding(false);return new Uint8Array(Buffer.concat([c.update(Buffer.from(b)),c.final()]));}});
 const V=[['','233952DEE4D5ED5F9B9C6D6FF80FF478','62EC67F9C3A4A407FCB2A8C49031A8B3','6BFB914FD07EAE6B','E037830E8389F27B025A2D6527E79D01'],
  ['F7FB','91945D3F4DCBEE0BF45EF52255F095A4','BECAF043B0A23D843194BA972C66DEBD','FA3BFD4806EB53FA','19DD5C4C9331049D0BDAB0277408F67967E5'],
  ['1A47CB4933','01F74AD64077F2E704C0F60ADA3DD523','70C3DB4F0D26368400A10ED05D2BFF5E','234A3463C1264AC6','D851D5BAE03A59F238A23E39199DC9266626C40F80'],
  ['4DE3B35C3FC039245BD1FB7D','BD8E6E11475E60B268784C38C62FEB22','6EAC5C93072D8E8513F750935E46DA1B','D4482D1CA78DCE0F','835BB4F15D743E350E728414ABB8644FD6CCB86947C5E10590210A4F'],
  ['CA40D7446E545FFAED3BD12A740A659FFBBB3CEAB7','8395FCF1E95BEBD697BD010BC766AAC3','22E7ADD93CFC6393C57EC0B3C17D6B44','126735FCC320D25A','CB8920F87A6C75CFF39627B56E3ED197C552D295A7CFC46AFC253B4652B1AF3795B124AB6E']];
 for(const [m,k,n,h,ct] of V){
  assert.equal(HX(eaxEncrypt(aes(hx(k)),hx(n),hx(h),hx(m))),ct,`encrypt ${m}`);
  assert.equal(HX(eaxDecrypt(aes(hx(k)),hx(n),hx(h),hx(ct))!),m,`decrypt ${m}`);
  const bad=hx(ct);bad[bad.length-1]^=1;assert.equal(eaxDecrypt(aes(hx(k)),hx(n),hx(h),bad),undefined,'a changed tag does not authenticate');
 }
});

test('.pkt codec: round trip, legacy container, corrupted file, locked activity',async()=>{
 const {decodePkt,encodePkt,PktError}=await import('../src/interop/pt/pkt/codec.ts');
 const xml=fx('branch-lab.xml');
 const bytes=await encodePkt(xml);
 assert.ok(bytes.length>16&&HX(bytes.subarray(0,8))!=='3C3F786D6C20',"the container is not plain text");
 const d=await decodePkt(bytes);
 assert.equal(d.xml,xml);assert.equal(d.format,'modern');assert.equal(d.rootTag,'PACKETTRACER5');assert.equal(d.activity,false);
 assert.equal((await decodePkt(await encodePkt(xml,{format:'legacy'}))).format,'legacy');
 const act=await decodePkt(await encodePkt(fx('home-activity.xml')));assert.equal(act.activity,true);
 // a whole file imports through the same path as pasted XML
 const {board}=importPtXml(d.xml);assert.equal(board.devices.length,8);
 const flipped=bytes.slice();flipped[30]^=0x40;
 for(const bad of [new Uint8Array(0),new Uint8Array([1,2,3,4,5,6,7,8]),flipped]){
  await assert.rejects(()=>decodePkt(bad),(e:unknown)=>e instanceof PktError&&/not a Packet Tracer file|damaged/.test((e as Error).message));
 }
 const locked=await encodePkt('<PACKETTRACER5_ACTIVITY><PASSWORD>hunter2</PASSWORD><NETWORK/></PACKETTRACER5_ACTIVITY>');
 await assert.rejects(()=>decodePkt(locked),(e:unknown)=>e instanceof PktError&&e.kind==='protected'&&/never opens or bypasses/.test((e as Error).message));
});

test('.pkt support is off by default: the menu items explain how to turn it on',async()=>{
 const {interopMenu,ptFilesEnabled,setPtFilesEnabled,PT_NOTICE}=await import('../src/interop/menu.ts');
 const ctx={board:planNetwork(defaultRequest('home')).board,replace:()=>{},note:()=>{}};
 const item=(k:'import'|'export')=>interopMenu(k,ctx).filter(x=>x!=='-').map(x=>x as {label:string;disabled?:boolean;title?:string}).find(x=>/\.pkt/.test(x.label))!;
 assert.equal(ptFilesEnabled(),false,'off until the person turns it on');
 for(const k of ['import','export'] as const){assert.match(item(k).label,/turn on in Settings/);assert.match(item(k).title!,/Turn on Settings/);}
 assert.match(PT_NOTICE,/Not affiliated with or endorsed by Cisco/);
 const store=new Map<string,string>();
 (globalThis as {localStorage?:unknown}).localStorage={getItem:(k:string)=>store.get(k)??null,setItem:(k:string,v:string)=>{store.set(k,v);},removeItem:(k:string)=>{store.delete(k);}};
 (globalThis as {confirm?:unknown}).confirm=()=>false;assert.equal(setPtFilesEnabled(true),false,'declining the notice leaves it off');
 (globalThis as {confirm?:unknown}).confirm=()=>true;assert.equal(setPtFilesEnabled(true),true);
 for(const k of ['import','export'] as const)assert.ok(!/turn on in Settings/.test(item(k).label),'the suffix goes once the switch is on');
 assert.equal(setPtFilesEnabled(false),false);
 delete (globalThis as {localStorage?:unknown}).localStorage;delete (globalThis as {confirm?:unknown}).confirm;
});

test('a real-shaped save (SAVE_REF_ID links, port-level host addressing, saved-config boilerplate) imports through the codec',async()=>{
 const {decodePkt,encodePkt}=await import('../src/interop/pt/pkt/codec.ts');
 const file=await encodePkt(fx('real-shape.xml'));            // a .pkt container built from our own fixture
 const d=await decodePkt(file);assert.equal(d.rootTag,'PACKETTRACER5');
 const {board,report}=importPtXml(d.xml);
 // the power-distribution device has no equivalent and is left out; the other four are placed
 assert.equal(board.devices.length,5);assert.ok(report.notes.some(n=>/Power Distribution Device.*left out/.test(n)));
 // links resolve through save-ref-id, not names
 assert.equal(board.cables.length,4);assert.equal(report.cables.filter(c=>c.status==='dropped').length,0);
 const sw=board.devices.find(x=>x.kind==='switch')!,pcA=board.devices.find(x=>/PC-A/.test(x.name))!;
 assert.ok(board.cables.some(c=>[c.a.device,c.b.device].includes(sw.id)&&[c.a.device,c.b.device].includes(pcA.id)));
 // host addressing read from the port: PC-A static, PC-B a DHCP client
 assert.deepEqual(pcA.net?.host,{mode:'static',ip:'192.168.1.21',mask:'255.255.255.0',gateway:'192.168.1.1'});
 assert.equal(board.devices.find(x=>/PC-B/.test(x.name))!.net?.host?.mode,'dhcp');
 // config: platform boilerplate counted apart, DHCP snooping / DAI applied, 2911 and 2960 port names remapped
 const swc=report.config.find(c=>/SW1|Switch/.test(c.device))!,r1=report.config.find(c=>c.device==='R1')!;
 assert.ok((swc.boilerplate??0)>0&&(r1.boilerplate??0)>0,'boilerplate is not reported as a gap');
 assert.deepEqual(swc.notSimulated.map(x=>x.line.trim()),[],'the whole DHCP snooping / DAI config replays');
 const cfg=runningConfig(board.devices.find(x=>x.kind==='switch')!);
 for(const want of [/^ip dhcp snooping$/m,/^ip dhcp snooping vlan 1$/m,/^ip arp inspection vlan 1$/m,/ ip dhcp snooping trust/,/ ip arp inspection trust/])assert.match(cfg,want);
 assert.match(runningConfig(board.devices.find(x=>x.kind==='router')!),/ip address 192\.168\.1\.1 255\.255\.255\.0/);
 // PT server services land on net.services / net.dhcpPools, and the PCs lease from them
 const srv=board.devices.find(x=>x.kind==='server')!,sv=srv.net!.services!;
 assert.deepEqual(srv.net!.dhcpPools,[{name:'lanPool',network:'192.168.1.0',mask:'255.255.255.0',gateway:'192.168.1.1',dns:'192.168.1.50',excluded:['192.168.1.0 192.168.1.99']}]);
 assert.deepEqual(sv.dns,{enabled:true,records:[{name:'www.lab.test',type:'A',value:'192.168.1.50'},{name:'intranet.lab.test',type:'CNAME',value:'www.lab.test'}]});
 assert.deepEqual(sv.http,{enabled:true,https:true});assert.equal(sv.ftp?.enabled,true);assert.equal(sv.syslog?.server,true);assert.ok(sv.ntp);
 assert.deepEqual(sv.aaa?.users,[{name:'admin',password:'letmein'}]);assert.deepEqual(sv.aaa?.clients,[{name:'SW1',ip:'192.168.1.2',key:'radkey'}]);
 assert.deepEqual(sv.email,{smtp:true,pop3:true,domain:'lab.test',users:[{name:'ana',password:'mail'}]});
 assert.ok(report.notes.some(n=>/SRV-1: services imported — DHCP \(1 pool: lanPool\)/.test(n)),report.notes.join('|'));
 // the server's DHCP switch comes from the file, and the PC leases from the imported pool
 assert.deepEqual((sv as {dhcp?:{enabled:boolean}}).dhcp,{enabled:true});
 const pcB=board.devices.find(x=>/PC-B/.test(x.name))!,rt2=createNetRuntime();
 // the server offers from the imported pool, skipping the excluded range PT's START_IP implies (.0–.99 → first offer .100).
 // The lab's own config runs DHCP snooping with only the router uplink trusted, so — as on real IOS — the server's OFFER
 // arriving on its untrusted access port is dropped; trusting the server port (the lab's fix) gives PC-B its lease.
 const r0=rt2.dhcpRenew(board,pcB.id).result;
 assert.ok(r0.events.some(e=>/DHCPOFFER 192\.168\.1\.100/.test(e.summary??'')),r0.events.map(e=>e.summary).join(' | '));
 assert.equal(r0.ok,false);assert.match(r0.output.join(' '),/DHCP snooping: DHCPOFFER from a server arrived on untrusted port/);
 const sw1=board.devices.find(x=>x.name==='SW1')!,srvPort=board.cables.find(c=>c.a.device===srv.id||c.b.device===srv.id)!,sp=srvPort.a.device===sw1.id?srvPort.a.port:srvPort.b.port;
 const fixed={...board,devices:board.devices.map(d=>d.id===sw1.id?{...d,net:{...d.net,ifaces:{...d.net!.ifaces,[sp]:{...(d.net!.ifaces?.[sp]??{}),dhcpTrust:true}}}}:d)};
 const rl=createNetRuntime().dhcpRenew(fixed,pcB.id);assert.ok(rl.result.ok,rl.result.output.join(' | '));
 const lease=rl.board.devices.find(x=>x.id===pcB.id)!.net!.lease!;assert.equal(lease.ip,'192.168.1.100');assert.equal(lease.gateway,'192.168.1.1');assert.equal(lease.dns,'192.168.1.50');assert.equal(lease.server,'192.168.1.50');
 // a server saved with its DHCP service off keeps the pools and stays off, through export too
 const off=importPtXml(fx('real-shape.xml').replace('<DHCP_SERVER><ENABLED>1</ENABLED>','<DHCP_SERVER><ENABLED>0</ENABLED>'));
 const offSrv=off.board.devices.find(x=>x.kind==='server')!;
 assert.equal((offSrv.net!.services as {dhcp?:{enabled:boolean}}).dhcp?.enabled,false);
 assert.equal(offSrv.net!.dhcpPools?.length,1);
 assert.ok(off.report.notes.some(n=>/DHCP server is switched off/.test(n)));
 assert.match(exportPtXml(off.board).xml,/<DHCP_SERVER>\s*<ENABLED>0<\/ENABLED>/);
 // services survive the trip back out to Packet Tracer
 const again=importPtXml(exportPtXml(board).xml).board.devices.find(x=>x.kind==='server')!;
 assert.deepEqual(again.net!.dhcpPools,srv.net!.dhcpPools);assert.deepEqual(again.net!.services!.email,sv.email);
 // the container round-trips: decode(encode(xml)) is the same document
 assert.equal((await decodePkt(await encodePkt(d.xml))).xml,d.xml);
});

/* ---- every built-in lab survives a Packet Tracer round trip */
import {EXERCISES,UI_SOLVERS} from '../src/exercises/index.ts';
import {runLiveCli,initialCli,runHostSession} from '../src/manage.ts';
/** Run a lab's own model answer, so the board under test is a configured, working network. */
function solvedBoard(id:string):Board{
 const e=EXERCISES.find(x=>x.id===id)!;let b=e.setup();const rt=createNetRuntime();
 for(const t of e.tasks)for(const st of t.solution??[]){
  if(st.mode==='cli'){let s=initialCli;for(const l of st.lines){const r=runLiveCli(b,st.device,s,l,rt);b=r.board;s=r.session;}}
  else if(st.mode==='host'){let hs={};for(const l of st.lines){const r=runHostSession(b,rt,st.device,hs,l);b=r.board;hs=r.session;}}
  else {const u=UI_SOLVERS[e.id]?.[t.id];if(u&&!t.check({board:b,rt}).ok)b=u(b);}}
 return b;
}
/** host → host reachability over the whole board, as a comparable map. */
function reach(b:Board):Record<string,boolean>{
 const rt=createNetRuntime(),hs=b.devices.filter(d=>['workstation','server'].includes(d.kind)),out:Record<string,boolean>={};
 for(const h of hs)for(const t of hs){if(h.id===t.id)continue;const ip=rt.hostAddress(b,t.id).ip;if(!ip)continue;out[`${h.name}->${ip}`]=Boolean(rt.ping(b,h.id,ip,{count:2}).ok);}
 return out;
}
// Labs built on non-Packet-Tracer platforms (FBOSS / SONiC / NX-OS / PAN-OS): Packet Tracer has no such device, so the
// export says the configuration is not portable and those policies/fabrics do not come back. Everything else survives intact.
const DC_LABS=new Set(['dc-rsw-bringup','dc-ecmp-plane-failure','dc-fboss-dark-optic','firewall-zones','isis-sp-core','vxlan-evpn-leaf-spine','load-balancer-vip','wan-5g-bfd-failover','wlc-wpa3-enterprise','ise-dot1x-nac']);
// Lines our IOS rendering writes that the simulated CLI does not accept back (engine gaps, reported not swallowed).
const CLI_GAPS=/spanning-tree portfast|standby \d+ track|ip route .* Dialer|ppp chap password|fair-queue/;

test('every built-in lab round-trips through Packet Tracer XML with its reachability intact',()=>{
 const degraded:string[]=[],gaps=new Set<string>();
 for(const e of EXERCISES){
  const before=solvedBoard(e.id),xml=exportPtXml(before);
  const {board:after,report}=importPtXml(xml.xml);
  // nothing the import cannot explain: every refused line is a known CLI gap
  for(const c of report.config)for(const n of c.notSimulated){
   assert.match(n.line,CLI_GAPS,`${e.id} / ${c.device}: unexplained refusal "${n.line.trim()}" — ${n.reason}`);gaps.add(n.line.trim());}
  const b4=reach(before),af=reach(after),lost=Object.keys(b4).filter(k=>b4[k]&&!af[k]);
  if(DC_LABS.has(e.id)){assert.ok(xml.dropped.some(d=>/not portable to Packet Tracer/.test(d)),`${e.id}: the lost fabric config must be reported`);degraded.push(e.id);continue;}
  assert.deepEqual(lost,[],`${e.id}: lost reachability through the round trip`);
  assert.equal(after.devices.length>0&&report.devices.length,after.devices.length);
 }
 assert.deepEqual(degraded.sort(),[...DC_LABS].sort(),'only the data-center labs degrade');
 assert.ok(gaps.size<=6,`CLI gaps seen: ${[...gaps].join('; ')}`);
});

test('router-on-a-stick: subinterfaces keep their .N tag through the round trip (QA34 P0)',()=>{
 const before=solvedBoard('router-on-a-stick');
 const {board,report}=importPtXml(exportPtXml(before).xml);
 const r1=report.config.find(c=>c.device==='R1')!;
 assert.deepEqual(r1.notSimulated,[],'encapsulation dot1Q replays');
 const cfg=runningConfig(board.devices.find(d=>d.kind==='router')!);
 assert.match(cfg,/interface GigabitEthernet0\/0\/0\.10\n encapsulation dot1Q 10\n ip address 10\.0\.10\.1 255\.255\.255\.0/);
 assert.match(cfg,/interface GigabitEthernet0\/0\/0\.20\n encapsulation dot1Q 20/);
 const rt=createNetRuntime(),pc1=board.devices.find(d=>d.name==='PC1')!;
 assert.ok(rt.ping(board,pc1.id,'10.0.20.12',{count:3}).ok,'PC1 reaches the other VLAN through the router');
 // "% Access VLAN does not exist. Creating vlan" is information, not an error
 const sw=report.config.find(c=>c.device==='SW1')!;assert.deepEqual(sw.notSimulated,[]);
 assert.match(runningConfig(board.devices.find(d=>d.kind==='switch')!),/switchport access vlan 10/);
});

test('export: the VLAN database is the switch\'s real one, and a round trip keeps device names (v37 QA)',()=>{
 // a VLAN deleted with `no vlan 20` is not in the database, however its access ports are still set to it
 const b=planNetwork(defaultRequest('commercial')).board;
 const sw=b.devices.find(d=>d.kind==='switch'&&Object.keys(d.portProfiles??{}).length)!;
 const some=Number(Object.entries(sw.portProfiles??{}).map(([,p])=>p.mode==='access'?p.vlan:0).find(v=>v&&v>1));
 const gone={...b,devices:b.devices.map(d=>d.id!==sw.id?d:{...d,net:{...d.net,vlans:Object.fromEntries(Object.entries(d.net?.vlans??{}).filter(([k])=>Number(k)!==some)),vlansRemoved:[some]}})};
 const lines=(board:Board)=>readPt(exportPtXml(board).xml).devices.find(d=>d.name===sw.name)!.running.filter(l=>/^vlan \d+$/.test(l));
 assert.ok(lines(b).includes(`vlan ${some}`),'a VLAN in the database is exported');
 assert.ok(!lines(gone).includes(`vlan ${some}`),`vlan ${some} was deleted, so Packet Tracer must not be told to create it`);
 // a name IOS cannot hold ("ISP / Internet") is written as a legal hostname, but the device keeps the name it had
 for(const tier of ['small-business','data-center'] as const){
  const src=planNetwork(defaultRequest(tier)).board,back=importPtXml(exportPtXml(src).xml);
  const names=new Set(back.board.devices.map(d=>d.name));
  const lost=src.devices.filter(d=>!['power','patch'].includes(d.kind)&&!names.has(d.name)).map(d=>d.name);
  assert.deepEqual(lost,[],`${tier}: the round trip renamed devices`);
  assert.equal(back.report.notes.filter(n=>/renamed/.test(n)).length,0,`${tier}: nothing should need a rename note`);
 }
});
