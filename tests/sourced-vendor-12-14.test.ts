/* Proof for the 7 vendor-sourced items (2026-12-14). Sources: ~/Downloads/network-atlas/sources/*.pdf, which are SECONDARY SUMMARIES citing the
   vendor pages named below (not the vendor pages themselves):
   1. Arista 800G VSR8 / 2VSR4 / 400G-VSR4 APC connectors, 2FR4 2 × LC duplex, DR8 MPO-16 APC (summary citing the Arista 800G Optics FAQ)
   2. PAN-OS permitted-ip: MGT interface list + interface management profile list (summary citing PAN-OS 11.1/12.1 docs and KB 252003)
   3. PAN-OS DHCP `option lease timeout <minutes>` / `option lease unlimited` (summary citing PAN-OS 11.1 DHCP docs)
   4. PAN-OS admin phash display & round-trip
   5. Cisco FTD CLISH ssh-access-list / https-access-list on the Management interface, overwrite semantics (summary citing Cisco TechNote 222872)
   6. UniFi Device SSH Authentication has no per-device source-IP allow-list (summary citing Ubiquiti Help Center 204909374)
   7. Juniper MX204 inline NAT is static 1:1 only; PAT needs an MS-MPC / services card (summary citing Juniper's MX inline NAT pages)
   The "NO-GO" tests at the end cover the checker's findings on 9040612 (all red on a09ec24). */
import test from 'node:test';
import assert from 'node:assert/strict';
import {blank,make,type Board} from '../src/board.ts';
import {OPTIC_TYPES} from '../src/opticsCatalog.ts';
import {QSFP_OPTICS} from '../src/optics.ts';
import {OPTICS as DC_OPTICS,FIBRE_REACH} from '../src/dc/catalog.ts';
import {consoleStartCli,runLiveCli} from '../src/manage.ts';
import {admitLines,mgmtGate,mgmtRefusal,RESTRICT_OS,restrictLines,restrictState} from '../src/net/mgmtAccess.ts';
import {createNetRuntime} from '../src/net/engine.ts';
import {panosConfig,cfgSig} from '../src/cli/firewall.ts';
import {qsfpChoices} from '../src/optics.ts';
import {lineWhy} from '../src/learn/lineWhy.ts';
import {planScenario} from '../src/planner/index.ts';
import {buildPlan} from '../src/net/build.ts';
import {flavorOf} from '../src/cli/common.ts';
import {CABLE_SPEC,cableConnectors} from '../src/cableSpec.ts';
import {dev,board,link,cli,host,newRt} from './enterprise-kit.ts';
import {commandsFor} from '../src/cli/intents.ts';
import {acceptsCable} from '../src/liveGuide.ts';
import {apcMpoFor} from '../src/optics.ts';
import {mapPtCable} from '../src/interop/pt/cables.ts';
import {readFileSync} from 'node:fs';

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
  'set network dhcp interface ethernet1/1 server option lease unlimited',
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
 assert.ok(!(RESTRICT_OS as readonly string[]).includes('ftd'),'the build / planner never configure FTD from the CLI (FDM / FMC), so there are no FTD restrict helpers storing something typed CLI does not');
 assert.ok(!restrictLines('panos',['10.99.0.0']).some(l=>/ssh-access-list/.test(l)));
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
  'set network dhcp interface ethernet1/1 server option lease timeout 60',
  'set network dhcp interface ethernet1/1 server option lease unlimited',
  'commit','exit',
 ]);
 const d3=r2.board.devices[0];
 assert.equal(d3.net?.dhcpPools?.[0]?.leaseMin,0);
 assert.match(panosConfig(d3),/option \{\s*lease (\{\s*)?unlimited;/);
 assert.doesNotMatch(panosConfig(d3),/timeout 60/);
 d3.net!.dhcpPools![0].dns='1.1.1.1'; // simulate later Apply updating pool DNS → triggers panosMerge
 assert.match(panosConfig(d3),/option \{\s*lease (\{\s*)?unlimited;/,'lease unlimited survives panosMerge, under option');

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

/* ---- checker NO-GO on 9040612 (2026-12-14). Sources: ~/Downloads/network-atlas/sources/*.pdf, secondary summaries citing the vendor pages ---- */
test('NO-GO 1: PAN-OS keeps the DHCP lease under the server options; typed `option lease`, the legacy bare form and Apply store the identical line and show it under option { lease … }',()=>{
 const typed=(lease:string)=>{const fw={...make('firewall',0),id:'pa',name:'PA-L',modelKey:'pa-1410'};return runSeq({...blank(),devices:[fw]},'pa',['configure','set deviceconfig system hostname PA-L',
  'set network interface ethernet ethernet1/1 layer3 ip 10.10.10.1/24','set network dhcp interface ethernet1/1 server ip-pool 10.10.10.50-10.10.10.100',`set network dhcp interface ethernet1/1 server ${lease}`,'commit','exit']).board.devices[0];};
 const pan=(d:{net?:unknown})=>((d.net as {panos?:string[]}).panos??[]).filter(l=>/ lease /.test(l));
 for(const [kind,min] of [['timeout 60',60],['unlimited',0]] as const){
  const opt=typed(`option lease ${kind}`),bare=typed(`lease ${kind}`);
  assert.equal(opt.net?.dhcpPools?.[0]?.leaseMin,min);assert.equal(bare.net?.dhcpPools?.[0]?.leaseMin,min);
  assert.deepEqual(pan(opt),[`set network dhcp interface ethernet1/1 server option lease ${kind}`],'typed option form stored as typed');
  assert.deepEqual(pan(bare),pan(opt),'the legacy bare form is stored as the option form');
  assert.match(lineWhy(pan(opt)[0])??'',/option lease unlimited/,'the explainer reads the option form');
  /* Apply: the same pool held in state (no typed lines) shows the same lease line under option */
  const ap={...make('firewall',0),id:'pa2',name:'PA-L',modelKey:'pa-1410',net:{ifaces:{Cu1:{ip:'10.10.10.1',mask:'255.255.255.0'}},dhcpPools:[{name:'P',network:'10.10.10.0',mask:'255.255.255.0',excluded:['10.10.10.1-10.10.10.49','10.10.10.101-10.10.10.254'],leaseMin:min}]}};
  const leaf=kind==='unlimited'?'unlimited;':'timeout 60;';const re=new RegExp(`option \\{\\s*lease (\\{\\s*)?${leaf}`);
  assert.match(panosConfig(ap as never),re,`Apply ${kind}: under option`);assert.match(panosConfig(opt),re,`typed ${kind}: under option`);
  assert.doesNotMatch(panosConfig(ap as never),/server \{\s*(ip-pool \S+;\s*)?lease /,'no bare lease leaf under server');
  /* a later Apply that changes the pool keeps one option-form lease line (panosMerge does not swap in another form) */
  const later={...opt,net:{...opt.net!,dhcpPools:opt.net!.dhcpPools!.map(p=>({...p,dns:'1.1.1.1'}))}};const sh=panosConfig(later);
  assert.match(sh,re);assert.equal((sh.match(/\blease\b/g)??[]).length,1,sh);
  /* a typed commit of that merged config compiles the same lease and stores the same line */
  const again=runSeq({...blank(),devices:[later]},'pa',['configure','commit','exit']).board.devices[0];assert.equal(again.net?.dhcpPools?.[0]?.leaseMin,min);assert.deepEqual(pan(again).map(l=>l.toLowerCase()),pan(opt)); /* the rebuilt pool lines name the port as the decompiler does (Ethernet1/1, pre-existing) */}
});

test('NO-GO 2/3: APC 800G optics use an APC cable (no UPC alternative); a UPC MPO-12 no longer fits them; the 400G-VSR4 class is APC; 2xFR4 is 2 × LC duplex; DR8 is MPO-16 APC',()=>{
 const apc=(t:string)=>(CABLE_SPEC as Record<string,{connectors:{polish?:string}[]}>)[t]?.connectors.every(c=>c.polish==='APC');
 assert.ok(apc('mpo12-om4-apc'),'the APC trunk is APC at both ends');
 assert.ok(cableConnectors('mpo12-om4-apc').every(c=>c.polish==='APC'),'and is drawn APC');
 assert.ok(CABLE_SPEC['mpo12-om4'].connectors.every(c=>c.polish==='UPC'),'the 40G/100G SR4 trunk stays UPC');
 for(const k of ['2xSR4-800','2xVR4-800','VR4-400'] as const){const o=QSFP_OPTICS[k] as {cable:string;alt?:readonly string[];connector:string};
  assert.equal(o.cable,'mpo12-om4-apc',k);assert.match(o.connector,/APC/,k);for(const a of o.alt??[])assert.ok(apc(a),`${k} alt ${a} must be APC`);}
 for(const k of ['SR8-800','VR8-800'] as const){const o=QSFP_OPTICS[k] as {cable:string;alt?:readonly string[]};assert.ok(apc(o.cable),`${k} cable APC`);for(const a of o.alt??[])assert.ok(apc(a),`${k} alt ${a} must be APC`);}
 assert.ok(!qsfpChoices('OSFP','mpo12-om4').some(o=>/^2x[SV]R4-800$/.test(o)),'a UPC MPO-12 never lands on an APC twin-port optic');
 assert.ok(['2xSR4-800','2xVR4-800'].every(o=>(qsfpChoices('OSFP','mpo12-om4-apc') as string[]).includes(o)),'the APC trunk fits both twin-port optics');
 assert.ok(!qsfpChoices('QSFP-DD800','mpo24-om4').some(o=>/^[SV]R8-800$/.test(o)),'no UPC MPO-24 on the APC 800G SR8 / VR8');
 assert.ok((qsfpChoices('QSFP112','mpo12-om4-apc') as string[]).includes('VR4-400'),'400G VR4 (the Arista 400G-VSR4 class) takes the APC trunk, so a 2xVR4 breaks out to it');
 assert.ok((qsfpChoices('QSFP112','mpo12-om4') as string[]).includes('SR4-400')&&(qsfpChoices('QSFP28','mpo12-om4') as string[]).includes('SR4'),'UPC SR4 optics keep the UPC trunk');
 assert.equal(OPTIC_TYPES['400GBASE-VR4'].connector,'MPO-12 APC');
 assert.equal(DC_OPTICS['osfp-800g-2xfr4'].connector,'LC');assert.match(DC_OPTICS['osfp-800g-2xfr4'].notes??'',/2 × LC duplex/);
 assert.ok(FIBRE_REACH.filter(r=>r.standard==='800G-2xFR4').every(r=>r.connector==='LC'));
 for(const k of ['osfp-800g-dr8','qsfpdd-800g-dr8'])assert.match(DC_OPTICS[k].notes??'',/MPO-16 APC/,k);
 /* citations stay inside what the summary covers: Arista is cited for VSR8 / 2VSR4 / 400G-VSR4 / 2FR4 / DR8, never as the source of SR8 or the 100 m 2xSR4 */
 assert.doesNotMatch(QSFP_OPTICS['SR8-800'].source,/arista\.com/);assert.match(QSFP_OPTICS['SR8-800'].source,/not in that summary/);
 assert.match(DC_OPTICS['osfp-800g-sr8'].notes??'',/SR8 itself is not in it/);
 assert.match(OPTIC_TYPES['800G-2xSR4'].reachNote??'',/covers OSFP-800G-2VSR4, not this one/);
});

test('NO-GO 4: PAN-OS permitted-ip and the FTD ssh-access-list judge only sessions to the management interface; a PAN-OS data interface follows its own profile list',()=>{
 const fw={...make('firewall',0),id:'pa',name:'PA-G',modelKey:'pa-1410'};
 const {board:b1,outs}=runSeq({...blank(),devices:[fw]},'pa',['configure','set deviceconfig system permitted-ip 10.99.0.0/24',
  'set network interface ethernet ethernet1/1 layer3 ip 10.10.10.1/24','set network interface ethernet ethernet1/2 layer3 ip 10.20.20.1/24',
  'set network profiles interface-management-profile ADMIN ssh yes','set network profiles interface-management-profile ADMIN permitted-ip 10.10.10.50/32',
  'set network interface ethernet ethernet1/1 layer3 interface-management-profile ADMIN',
  'set network profiles interface-management-profile OPEN ssh yes','set network interface ethernet ethernet1/2 layer3 interface-management-profile OPEN','commit','exit']);
 assert.ok(outs.some(o=>/committed successfully/.test(o)),outs.join('\n'));
 const pa={...b1.devices[0],net:{...b1.devices[0].net!,mgmt:{ip:'10.99.0.5',mask:'255.255.255.0'}}};
 const gm=mgmtGate(pa,'10.99.0.5');assert.ok(gm&&gm.name==='permitted-ip','a session to the MGT address is judged by the MGT list');
 assert.match(mgmtRefusal(pa,gm,'ssh','10.20.0.5'),/MGT/);
 const gd=mgmtGate(pa,'10.10.10.1');assert.ok(gd&&gd.name==='ADMIN','a data address is judged by its own profile list, not the MGT list');
 assert.deepEqual(gd.acl.rules.map(r=>r.src),['10.10.10.50']);
 assert.deepEqual(admitLines(pa,gd,'10.10.10.77'),['configure','set network profiles interface-management-profile ADMIN permitted-ip 10.10.10.77/32','commit']);
 assert.match(mgmtRefusal(pa,gd,'ssh','10.10.10.77'),/profile ADMIN/);
 assert.equal(mgmtGate(pa,'10.20.20.1'),undefined,'a profile with an empty permitted-ip list does not limit the address');
 /* no profile list: a data address is not judged by the MGT list (as before 9040612) */
 assert.equal(mgmtGate({...pa,net:{...pa.net,panosIfProfile:{}} as never},'10.10.10.1'),undefined);
 /* restrictState (build Apply / planner) writes only the MGT list: a data address stays unjudged */
 const st={...make('firewall',0),id:'pa3',name:'PA-S',modelKey:'pa-1410',net:{ifaces:{Cu1:{ip:'10.30.0.1',mask:'255.255.255.0'}}}};restrictState(st.net,'panos',['10.99.0.0']);
 assert.ok(mgmtGate(st as never),'restricted (MGT list set)');assert.equal(mgmtGate(st as never,'10.30.0.1'),undefined,'the data interface is not covered by the MGT list');
 /* FTD: the Management interface (configure network ipv4 manual) is judged, a data address is not */
 const ftd={...make('firewall',0),id:'ftd',name:'FPR-G',modelKey:'fpr-1140'};
 const f=runSeq({...blank(),devices:[ftd]},'ftd',['configure network ipv4 manual 192.168.45.45 255.255.255.0 192.168.45.1','configure ssh-access-list 10.99.0.0/24']).board.devices[0];
 const gf=mgmtGate(f,'192.168.45.45');assert.ok(gf&&gf.os==='ftd');assert.match(mgmtRefusal(f,gf,'ssh','10.1.1.1'),/Management interface/);
 assert.equal(mgmtGate(f,'10.0.0.1'),undefined,'the FTD ssh-access-list does not cover a data interface');
 /* the build step and the plan's note state that scope (the lab reaches a PAN-OS on its data interfaces) */
 const dc=planScenario('dc-evpn' as never,{redundancy:'high'} as never);const note=dc.config.find((c:string)=>/^Management access:/.test(c))??'';
 assert.ok(dc.board.devices.some(d=>flavorOf(d)==='panos'&&mgmtGate(d)),'dc-evpn restricts its PAN-OS firewalls');
 assert.match(note,/PAN-OS: `set deviceconfig system permitted-ip` limits only the MGT \(management\) port, so it does not restrict the data interfaces/);
 const cp=planScenario('campus' as never,{vendor:'cisco',redundancy:'high',internetMbps:8000} as never,{unconfigured:true});
 const ms=buildPlan(cp.board).steps.find(s=>/^build:mgmt:/.test(s.id)&&flavorOf(cp.board.devices.find(d=>d.id===s.device)!)==='panos');
 assert.ok(ms,'a PAN-OS management step');assert.match(ms!.why,/log in through the management port\. It does not cover the data interfaces/);assert.doesNotMatch(ms!.why,/a refused SSH shows the line/);
});

test('NO-GO 4 (engine): an SSH to a PAN-OS data address is refused by that interface profile list, which the refusal names; an admitted host gets through it',()=>{
 const rt=newRt();let b=board([dev('firewall','fw','PA','pa-1410'),dev('workstation','pc','PC1','optiplex-7010t')]);
 b=link(b,'fw','ethernet1/1','pc','Ethernet');
 const r=cli(b,'fw',['configure','set deviceconfig system hostname PA','set deviceconfig system permitted-ip 10.99.0.0/24',
  'set network interface ethernet ethernet1/1 layer3 ip 10.10.10.1/24',
  'set network profiles interface-management-profile ADMIN ssh yes','set network profiles interface-management-profile ADMIN ping yes','set network profiles interface-management-profile ADMIN permitted-ip 10.10.10.50/32',
  'set network interface ethernet ethernet1/1 layer3 interface-management-profile ADMIN','set zone inside network layer3 ethernet1/1','set network virtual-router default interface ethernet1/1','commit'],rt);b=r.b;
 assert.match(r.out,/committed successfully/,r.out);
 b=host(b,'pc',['netsh interface ip set address "Ethernet" static 10.10.10.77 255.255.255.0 10.10.10.1'],rt).b;
 const no=rt.request(b,'pc',{app:'ssh',target:'10.10.10.1'}).app;assert.equal(no.ok,false);assert.match(no.summary,/interface management profile ADMIN/,no.summary);
 assert.match(no.summary,/set network profiles interface-management-profile ADMIN permitted-ip 10\.10\.10\.77\/32/);
 b=host(b,'pc',['netsh interface ip set address "Ethernet" static 10.10.10.50 255.255.255.0 10.10.10.1'],rt).b;
 const yes=rt.request(b,"pc",{app:"ssh",target:"10.10.10.1"}).app;assert.doesNotMatch(yes.summary,/permitted-ip|profile ADMIN|timed out/,yes.summary);assert.match(yes.summary,/Password/,"the session reached the login (past the profile list)");
});

test('NO-GO 7: a PAN-OS config saved before permitted-ip was modelled (old signature, no permittedIps fact) keeps its typed permitted-ip line',()=>{
 const fw={...make('firewall',0),id:'pa',name:'PA-OLD',modelKey:'pa-1410'};
 const d=runSeq({...blank(),devices:[fw]},'pa',['configure','set deviceconfig system hostname PA-OLD','set network interface ethernet ethernet1/1 layer3 ip 10.10.10.1/24',
  'set deviceconfig system permitted-ip 10.99.0.0/24','commit','exit']).board.devices[0];
 /* as saved before 9040612: the compile kept no panosPermittedIps, and the signature had no permittedIps key */
 const net={...d.net!} as Record<string,unknown>;delete net.panosPermittedIps;const old=JSON.parse(cfgSig(net as never)) as Record<string,unknown>;delete old.permittedIps;net.panosSig=JSON.stringify(old);
 const sh=panosConfig({...d,net:net as never});
 assert.match(sh,/permitted-ip 10\.99\.0\.0\/24;/,'the typed line survives');assert.match(sh,/hostname PA-OLD;/);
 /* and a board with the list modelled keeps it through an unrelated later Apply */
 const later={...d,net:{...d.net!,routes:[{prefix:'0.0.0.0',mask:'0.0.0.0',nextHop:'10.10.10.254'}]}};assert.match(panosConfig(later),/permitted-ip 10\.99\.0\.0\/24;/);
});

/* ---- checker round 2 on 6068cf3 ---- */
test('R2-1: a flat (UPC) MPO offered to an 800G OSFP cage names the real reason (APC vs UPC polish), never a speed-class mismatch',()=>{
 const sw={...make('switch',0),id:'s',name:'SW',modelKey:'arista-7060x6-64pe',optics:{Fo1:'2xSR4-800'}} as never;const b:Board={...blank(),devices:[sw]};
 for(const t of ['mpo12-om4','mpo12-om5','mpo24-om4'] as const){const r=acceptsCable(b,{device:'s',port:'Fo1'},t);
  assert.equal(r.ok,false,t);assert.doesNotMatch(r.reason,/speed class|needs a QSFP/,r.reason);assert.match(r.reason,/angled \(APC, green\) MPO/,r.reason);assert.match(r.reason,/Use the MPO-12 APC OM4 multimode trunk/,r.reason);}
 assert.equal(acceptsCable(b,{device:'s',port:'Fo1'},'mpo12-om4-apc').ok,true);
 assert.ok(apcMpoFor('QSFP-DD800','mpo24-om4')?.includes('mpo16-om4'),'a DD800 cage knows the APC MPO-16 of its 800G SR8 / VR8');
 assert.equal(apcMpoFor('QSFP28','mpo12-om4'),undefined,'no APC optic in a QSFP28 cage: no polish hint');
 assert.equal(apcMpoFor('OSFP','os2-lc-lc'),undefined,'not a UPC multimode MPO: no polish hint');
});

test('R2-2: FTD — `configure network ipv4 manual` puts the Management interface on the lab management port, where the ssh-access-list judges SSH; SSH to a data interface gets its own accurate refusal',()=>{
 const rt=newRt();let b=board([dev('firewall','fw','FPR','fpr-1140'),dev('workstation','pc','PC1','optiplex-7010t'),dev('workstation','adm','ADM','optiplex-7010t')]);
 b=link(b,'fw','Cu1','pc','Ethernet');b=link(b,'fw','Mgmt0','adm','Ethernet');
 let s=consoleStartCli(b.devices[0]);for(const l of ['configure network ipv4 manual 192.168.45.45 255.255.255.0 192.168.45.1','configure ssh-access-list 192.168.45.10/32']){const r=runLiveCli(b,'fw',s,l,rt);b=r.board;s=r.session;}
 assert.deepEqual((b.devices[0].net as {mgmt?:unknown}).mgmt,{ip:'192.168.45.45',mask:'255.255.255.0',gateway:'192.168.45.1'});
 b={...b,devices:b.devices.map(d=>d.id==='fw'?{...d,net:{...d.net!,ifaces:{...(d.net!.ifaces??{}),Cu1:{ip:'10.10.10.1',mask:'255.255.255.0'}}}}:d)};
 b=host(b,'adm',['netsh interface ip set address "Ethernet" static 192.168.45.20 255.255.255.0 192.168.45.1'],rt).b;
 const no=rt.request(b,'adm',{app:'ssh',target:'192.168.45.45'}).app;assert.equal(no.ok,false);assert.match(no.summary,/ssh-access-list of the Management interface/,no.summary);
 assert.match(no.summary,/configure ssh-access-list 192\.168\.45\.10\/32,192\.168\.45\.20\/32/);
 b=host(b,'adm',['netsh interface ip set address "Ethernet" static 192.168.45.10 255.255.255.0 192.168.45.1'],rt).b;
 const yes=rt.request(b,'adm',{app:'ssh',target:'192.168.45.45'}).app;assert.doesNotMatch(yes.summary,/access-list|domain-name|RSA|timed out/,yes.summary);assert.match(yes.summary,/Password/,'reached the login');
 b=host(b,'pc',['netsh interface ip set address "Ethernet" static 10.10.10.77 255.255.255.0 10.10.10.1'],rt).b;
 const data=rt.request(b,'pc',{app:'ssh',target:'10.10.10.1'}).app;assert.equal(data.ok,false);
 assert.doesNotMatch(data.summary,/domain-name|RSA key/,data.summary);assert.match(data.summary,/data interface of FPR: SSH there is enabled from Firepower Device Manager or FMC/,data.summary);assert.match(data.summary,/Management interface \(192\.168\.45\.45\)/);
 /* DHCP on the Management interface takes the address off the lab port */
 const r=runLiveCli(b,'fw',s,'configure network ipv4 dhcp',rt);assert.equal((r.board.devices[0].net as {mgmt?:{ip?:string}}).mgmt?.ip,undefined);
});

test('R2-3: a signature saved by the released build with an empty "permittedIps":[] is read as absent — no merge, no decompiled rules or policies gained',()=>{
 const pa={...make('firewall',0),id:'pa',name:'PA-R',modelKey:'pa-1410'};
 const d=runSeq({...blank(),devices:[pa]},'pa',['configure','set deviceconfig system hostname PA-R','set network interface ethernet ethernet1/1 layer3 ip 10.10.10.1/24','set network interface ethernet ethernet1/2 layer3 ip 10.20.20.1/24',
  'set zone in network layer3 ethernet1/1','set zone dmz network layer3 ethernet1/2','commit','exit']).board.devices[0];
 const rel=(sig:string)=>{const f=JSON.parse(sig) as Record<string,unknown>;f.permittedIps=[];return JSON.stringify(f);};
 const n=d.net as {panosSig:string};assert.ok(n.panosSig&&!/permittedIps/.test(n.panosSig));
 const released={...d,net:{...d.net!,panosSig:rel(n.panosSig)} as never};assert.equal(panosConfig(released),panosConfig(d),'PAN-OS: the released signature reads like the current one');
 const fg={...make('firewall',0),id:'fg',name:'FGT-R',modelKey:'fortigate-100f'};
 const f=runSeq({...blank(),devices:[fg]},'fg',['config system interface','edit "port1"','set ip 10.10.10.1 255.255.255.0','set allowaccess ping','next','edit "port2"','set ip 10.20.20.1 255.255.255.0','next','end']).board.devices[0];
 const fn=f.net as {fosSig?:string;fos?:unknown;fosPolEver?:boolean};assert.ok(fn.fos&&fn.fosSig&&!fn.fosPolEver,'a typed FortiOS tree with no policy');
 const fRel={...f,net:{...f.net!,fosSig:rel(fn.fosSig!)} as never};const show=(x:typeof f)=>runSeq({...blank(),devices:[x]},'fg',['show firewall policy']).outs[0];
 assert.equal(show(fRel),show(f),'FortiOS: no decompiled policy appears');
});

test('R2-6: PAN-OS `delete … server lease` (the bare form, as `set` accepts it) removes the stored option-form lease',()=>{
 const pa={...make('firewall',0),id:'pa',name:'PA-D',modelKey:'pa-1410'};
 const {board:b1,outs}=runSeq({...blank(),devices:[pa]},'pa',['configure','set network interface ethernet ethernet1/1 layer3 ip 10.10.10.1/24','set network dhcp interface ethernet1/1 server ip-pool 10.10.10.50-10.10.10.100',
  'set network dhcp interface ethernet1/1 server lease timeout 60','commit','delete network dhcp interface ethernet1/1 server lease','commit','exit']);
 assert.doesNotMatch(outs[5],/Invalid syntax/,outs[5]);const d=b1.devices[0];
 assert.ok(!((d.net as {panos?:string[]}).panos??[]).some(l=>/ lease /.test(l)),'the lease line is gone');assert.equal(d.net?.dhcpPools?.[0]?.leaseMin,undefined);
 const r=runSeq({...blank(),devices:[pa]},'pa',['configure','set network interface ethernet ethernet1/1 layer3 ip 10.10.10.1/24','set network dhcp interface ethernet1/1 server ip-pool 10.10.10.50-10.10.10.100',
  'set network dhcp interface ethernet1/1 server option lease unlimited','delete network dhcp interface ethernet1/1 server lease unlimited']);assert.doesNotMatch(r.outs[4],/Invalid syntax/,r.outs[4]);
});

test('R2-4/5: the APC trunk is in the Packet Tracer fibre fallbacks and the live-guide colours; its OM3 / OM5 reach is labelled as the optic rating',()=>{
 assert.ok((mapPtCable('eFiber').alt??[]).includes('mpo12-om4-apc'));
 assert.match(readFileSync(new URL('../src/LiveGuideUI.tsx',import.meta.url),'utf8'),/'mpo12-om4-apc':'#/);
 for(const k of ['2xSR4-800','2xVR4-800','VR4-400'] as const)assert.match(QSFP_OPTICS[k].source,/OM4 only/,k);
 assert.ok(CABLE_SPEC['mpo12-om4-apc'].notes.some(x=>/OM4 only/.test(x)));
});
