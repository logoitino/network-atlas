/* Test-first proof for all 7 official vendor-sourced items (2026-12-14, ~/Downloads/atlas-sources/*.pdf):
   1. Arista 800G SR8/VR8/2VSR4 APC connector specs (Arista-800G_Optics_FAQ.pdf)
   2. PAN-OS permitted-ip (MGT multi-entry + Interface Mgmt Profile) & mgmtGate/admitLines (PAN-OS 11.1/12.1 + KB 252003)
   3. PAN-OS DHCP lease timeout & unlimited (PAN-OS 11.1 DHCP Server)
   4. PAN-OS admin phash display & round-trip (Palo Alto KB 2237)
   5. Cisco FTD CLISH configure/show ssh-access-list & https-access-list + overwrite semantics + mgmtGate (Cisco TechNote 222872)
   6. UniFi Device SSH Authentication has no per-device source-IP allow-list (Ubiquiti Help Center 204909374)
   7. Juniper MX204 Inline NAT is 1:1 static only; PAT needs MS-MPC/services card (Juniper Support KB + Junos Next Gen Services) */
import test from 'node:test';
import assert from 'node:assert/strict';
import {blank,make,type Board} from '../src/board.ts';
import {OPTIC_TYPES} from '../src/opticsCatalog.ts';
import {QSFP_OPTICS} from '../src/optics.ts';
import {OPTICS as DC_OPTICS,FIBRE_REACH} from '../src/dc/catalog.ts';
import {consoleStartCli,runLiveCli} from '../src/manage.ts';
import {admitLines,mgmtGate,mgmtRefusal,RESTRICT_OS,restrictLines,restrictState} from '../src/net/mgmtAccess.ts';
import {createNetRuntime} from '../src/net/engine.ts';
import {panosConfig} from '../src/cli/firewall.ts';
import {commandsFor} from '../src/cli/intents.ts';

function runSeq(b:Board,devId:string,cmds:string[]){
 const rt=createNetRuntime();
 let cur=b,s=consoleStartCli(b.devices.find(x=>x.id===devId)!),outs:string[]=[];
 for(const c of cmds){const r=runLiveCli(cur,devId,s,c,rt);cur=r.board;s=r.session;outs.push(r.output);}
 return {board:cur,outs};
}

test('1. Arista 800G SR8/VR8/2VSR4 optics specify angled APC connectors across catalogs',()=>{
 assert.equal(OPTIC_TYPES['800GBASE-SR8'].connector,'MPO-16 APC');
 assert.equal(OPTIC_TYPES['800GBASE-VR8'].connector,'MPO-16 APC');
 assert.equal(OPTIC_TYPES['800G-2xSR4'].connector,'2×MPO-12 APC');
 assert.equal(OPTIC_TYPES['800G-2xVR4'].connector,'2×MPO-12 APC');
 assert.equal(QSFP_OPTICS['SR8-800'].connector,'MPO-16 APC');
 assert.equal(QSFP_OPTICS['VR8-800'].connector,'MPO-16 APC');
 assert.equal(QSFP_OPTICS['2xSR4-800'].connector,'2 × MPO-12 APC');
 assert.equal(QSFP_OPTICS['2xVR4-800'].connector,'2 × MPO-12 APC');
 assert.equal(DC_OPTICS['osfp-800g-sr8'].connector,'MPO-16');
 assert.match(DC_OPTICS['osfp-800g-sr8'].notes??'',/MPO-16 APC/);
 assert.match(DC_OPTICS['osfp-800g-2xsr4'].notes??'',/MPO-12 APC/);
 assert.match(DC_OPTICS['osfp-800g-2xvr4'].notes??'',/MPO-12 APC/);
 assert.ok(FIBRE_REACH.some(r=>r.standard==='800G-VR8'&&r.fibre==='OM4'&&r.reachM===50&&r.connector==='MPO-16'));
});

test('2-4. PAN-OS multi-entry permitted-ip, Interface Mgmt Profile permitted-ip, DHCP lease unlimited/timeout, and admin phash',()=>{
 const fw={...make('firewall',0),id:'pa1',name:'PA-EDGE',modelKey:'pa-1410'};
 const b:Board={...blank(),devices:[fw]};
 const {board,outs}=runSeq(b,'pa1',[
  'configure',
  'set deviceconfig system hostname PA-EDGE',
  'set deviceconfig system permitted-ip 10.99.0.0/24',
  'set deviceconfig system permitted-ip 10.10.20.0/24',
  'set network profiles interface-management-profile MGMT-PROF ssh yes',
  'set network profiles interface-management-profile MGMT-PROF permitted-ip 10.99.0.0/24',
  'set network interface ethernet ethernet1/1 layer3 ip 10.10.10.1/24',
  'set network dhcp interface ethernet1/1 server ip-pool 10.10.10.50-10.10.10.100',
  'set network dhcp interface ethernet1/1 server lease unlimited',
  'set mgt-config users netops password SuperSecret1!',
  'set mgt-config users netops permissions role-based superuser yes',
  'commit',
  'exit',
  'show config running',
 ]);
 assert.ok(!outs.some(o=>/is not a valid|invalid|Unknown command/i.test(o)),outs.join('\n'));
 const d1=board.devices[0];
 const g=mgmtGate(d1);
 assert.ok(g&&g.os==='panos'&&g.acl.rules.length===2,'PAN-OS mgmtGate enforces multi-entry permitted-ip');
 assert.deepEqual(admitLines(d1,g,'10.20.0.5'),['configure','set deviceconfig system permitted-ip 10.20.0.5/32','commit']);
 assert.match(mgmtRefusal(d1,g,'ssh','10.20.0.5'),/set deviceconfig system permitted-ip 10\.20\.0\.5\/32/);
 const showOut=outs.at(-1)!;
 assert.match(showOut,/phash \$5\$/,'show config running displays hashed phash, never plaintext');
 assert.doesNotMatch(showOut,/SuperSecret1!/);
});

test('5. Cisco FTD CLISH configure/show ssh-access-list & https-access-list overwrite semantics and mgmtGate enforcement',()=>{
 const ftd={...make('firewall',0),id:'ftd1',name:'FPR-1',modelKey:'fpr-1140'};
 const b:Board={...blank(),devices:[ftd]};
 const {board,outs}=runSeq(b,'ftd1',[
  'configure ssh-access-list 10.99.0.0/24,10.50.0.0/24',
  'show ssh-access-list',
  'configure https-access-list 10.99.0.10/32',
  'show https-access-list',
 ]);
 assert.match(outs[0],/The ssh access list was changed successfully/);
 assert.match(outs[1],/ACCEPT\s+tcp\s+--\s+10\.99\.0\.0\/24[\s\S]*10\.50\.0\.0\/24[\s\S]*tcp dpt:ssh/);
 assert.match(outs[3],/ACCEPT\s+tcp\s+--\s+10\.99\.0\.10\/32[\s\S]*tcp dpt:https/);

 const d1=board.devices[0];
 const g=mgmtGate(d1);
 assert.ok(g&&g.os==='ftd'&&g.acl.rules.length===2,'FTD mgmtGate enforces ssh-access-list');
 // Cisco TechNote 222872: admitLines must preserve existing CIDRs + new host in ONE comma-separated overwrite command
 assert.deepEqual(admitLines(d1,g,'10.20.0.5'),['configure ssh-access-list 10.99.0.0/24,10.50.0.0/24,10.20.0.5/32']);
 assert.deepEqual(restrictLines('ftd',['10.99.0.0','10.50.0.0']),['configure ssh-access-list 10.99.0.0/24,10.50.0.0/24']);
 const n2={};restrictState(n2,'ftd',['10.99.0.0']);
 assert.deepEqual((n2 as {ftdSshAcl?:string[]}).ftdSshAcl,['10.99.0.0/24']);
});

test('6. UniFi has no per-device source-IP SSH allow-list (confirmed out of RESTRICT_OS)',()=>{
 assert.ok(!(RESTRICT_OS as readonly string[]).includes('unifi'));
 const sw={...make('switch',0),id:'usw1',name:'USW-1',modelKey:'usw-pro-24-poe'};
 assert.equal(mgmtGate(sw),undefined);
});

test('7. PAN-OS Apply -> panosConfig -> admitLines preserves existing permitted-ip; lease unlimited survives panosMerge; FTD ::/0 clean; MX204 PAT refusal',()=>{
 // F1: Apply-built PAN-OS retains existing permitted-ip when admitting one more host via CLI
 const fw={...make('firewall',0),id:'pa2',name:'PA-APP',modelKey:'pa-1410',net:{ifaces:{Cu1:{ip:'10.99.0.1',mask:'255.255.255.0'}},users:[{name:'admin',privilege:15,secret:'Admin-1!'}],services:{ssh:{enabled:true,version:2}}}};
 restrictState(fw.net,'panos',['10.99.0.0','10.50.0.0']);
 assert.match(panosConfig(fw),/permitted-ip[\s\S]*10\.99\.0\.0\/24/);
 const g0=mgmtGate(fw)!;
 const r1=runSeq({...blank(),devices:[fw]},'pa2',admitLines(fw,g0,'10.20.0.5'));
 assert.equal(mgmtGate(r1.board.devices[0])?.acl.rules.length,3,'admitting 10.20.0.5 keeps both 10.99.0.0/24 and 10.50.0.0/24');

 // F2: lease unlimited survives panosMerge when another pool field changes, and supersedes timeout
 const pa3={...make('firewall',0),id:'pa3',name:'PA-DHCP',modelKey:'pa-1410'};
 const r2=runSeq({...blank(),devices:[pa3]},'pa3',[
  'configure',
  'set network interface ethernet ethernet1/1 layer3 ip 10.10.10.1/24',
  'set network dhcp interface ethernet1/1 server ip-pool 10.10.10.50-10.10.10.100',
  'set network dhcp interface ethernet1/1 server lease timeout 60',
  'set network dhcp interface ethernet1/1 server lease unlimited',
  'commit','exit',
 ]);
 const d3=r2.board.devices[0];
 assert.equal(d3.net?.dhcpPools?.[0]?.leaseMin,0);
 assert.match(panosConfig(d3),/lease unlimited/);
 assert.doesNotMatch(panosConfig(d3),/lease timeout 60/);
 d3.net!.dhcpPools![0].dns='1.1.1.1'; // simulate later Apply updating pool DNS → triggers panosMerge
 assert.match(panosConfig(d3),/lease unlimited/,'lease unlimited survives panosMerge');

 // F5: FTD IPv6-only ::/0 emits no malformed IPv4 rule and CLISH help lists ssh-access-list
 const ftd2={...make('firewall',0),id:'ftd2',name:'FPR-2',modelKey:'fpr-1140'};
 const r3=runSeq({...blank(),devices:[ftd2]},'ftd2',['configure ssh-access-list ::/0','help']);
 assert.deepEqual(mgmtGate(r3.board.devices[0])?.acl.rules,[]);
 assert.match(r3.outs[1],/ssh-access-list/);

 // Item 7: Juniper MX204 inline NAT is 1:1 static only; PAT needs services card
 const mx={...make('router',0),id:'mx1',name:'MX204-1',modelKey:'mx204'};
 const res=commandsFor(mx,'nat-pat',{insideIf:'Fo1',outsideIf:'Fo2',aclName:'NAT',networks:[]});
 assert.ok(res.kind==='unsupported'&&/MX204 cannot PAT/.test(res.reason)&&/MS-MPC/.test(res.reason));
});
