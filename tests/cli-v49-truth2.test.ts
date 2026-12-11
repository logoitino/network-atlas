/* v49 truth pass 2 (fact-check audit /tmp/atlas/truth/AUDIT-2.md) — each test names its AUDIT id. */
import test from 'node:test';import assert from 'node:assert/strict';
import {make,blank,type Board,type Device} from '../src/board.ts';
import {runLiveCli,consoleStartCli} from '../src/manage.ts';
import {commandsFor,checkLines} from '../src/cli/intents.ts';
import {junosFromIos} from '../src/cli/guidance.ts';
import {panosHaState} from '../src/cli/vpnshow.ts';
import {planNetwork,defaultRequest} from '../src/planner/index.ts';
import {createNetRuntime} from '../src/net/engine.ts';
import {planScenario as planScenarioX} from '../src/planner/index.ts';
import {labEnableSecret} from '../src/cli/intents.ts';
import {lineWhy} from '../src/learn/lineWhy.ts';
type Any=any; // eslint-disable-line @typescript-eslint/no-explicit-any
const dev=(m:string,k:Any='switch'):Device=>({...make(k,0),id:'d',name:'SW1',modelKey:m,net:{setupDone:true}} as Any);
function cli(d:Device,lines:string[],b0?:Board,rt?:Any){let b:Board=b0??{...blank(),devices:[d]};let s:Any=consoleStartCli(d);const out:string[]=[];for(const l of lines){const r=runLiveCli(b,d.id,s,l,rt);b=r.board;s=r.session;out.push(r.output);}return {b,out};}
const arista=()=>{const rt:Any=createNetRuntime();const b=planNetwork({...defaultRequest('commercial'),vendor:'arista'} as Any).board;return {rt,b,core:b.devices.find((x:Any)=>/CORE-1/.test(x.name))!};};

test('A292 / A293 / A291 / A267: junosFromIos — BGP group type external, chassis aggregated-devices for LAGs, VSTP for PVST, one syslog severity',()=>{
 const d=dev('ex4300-48p');assert.deepEqual(junosFromIos(d,'neighbor 10.0.0.2 remote-as 65002'),['set protocols bgp group EBGP type external','set protocols bgp group EBGP neighbor 10.0.0.2 peer-as 65002']);
 assert.equal(junosFromIos(d,'channel-group 1 mode active')[0],'set chassis aggregated-devices ethernet device-count 1');
 assert.deepEqual(junosFromIos(d,'spanning-tree mode rapid-pvst'),['set protocols vstp vlan all']);assert.deepEqual(junosFromIos(d,'spanning-tree mode pvst'),['set protocols vstp vlan all']);
 assert.deepEqual(junosFromIos(d,'logging host 10.0.0.9'),['set system syslog host 10.0.0.9 any info']);});

test('A369: EOS bare `show interfaces` uses the EOS layout (no DLY / ARPA / keepalive)',()=>{const {rt,b,core}=arista();const o=cli(core,['enable','show interfaces'],b,rt).out[1];
 assert.match(o,/Ethernet1 is up, line protocol is up \(connected\)\n  Hardware is Ethernet, address is/);assert.doesNotMatch(o,/DLY|Encapsulation ARPA|keepalive|Hardware is Gigabit Ethernet/);});

test('A370: EOS `show ip arp` — Address / Age (sec) / Hardware Addr / Interface, SVI entries name the learned port ("Vlan10, Ethernet1")',()=>{const {rt,b,core}=arista();const o=cli(core,['enable','show ip arp'],b,rt).out[1];
 assert.match(o.split('\n')[0],/^Address\s+Age \(sec\)\s+Hardware Addr\s+Interface$/);assert.doesNotMatch(o,/ARPA|Internet|Age \(min\)/);assert.match(o,/\d+:\d\d:\d\d\s+[0-9a-f]{4}\.[0-9a-f]{4}\.[0-9a-f]{4}\s+Vlan\d+, (Ethernet\d+|Port-Channel\d+|not learned)/);});

test('A373: EOS `show spanning-tree` — default MSTP prints MST0 / protocol mstp; rapid-pvst prints "protocol rapid-pvst"; never "ieee"',()=>{const {rt,b,core}=arista();
 const o=cli(core,['enable','show spanning-tree'],b,rt).out[1];assert.match(o,/^MST0\n  Spanning tree enabled protocol mstp/);assert.doesNotMatch(o,/ieee/);
 const r=cli(core,['enable','configure','spanning-tree mode rapid-pvst','end','show spanning-tree'],b,rt).out.at(-1)!;assert.match(r,/Spanning tree enabled protocol rapid-pvst/);assert.doesNotMatch(r,/ieee|protocol rstp/);});

test('A371: EOS `show mac address-table` has Moves / Last Move columns',()=>{const {rt,b,core}=arista();const o=cli(core,['enable','show mac address-table'],b,rt).out[1];assert.match(o,/Vlan\s+Mac Address\s+Type\s+Ports\s+Moves\s+Last Move/);assert.match(o,/DYNAMIC\s+Et\d+\s+1\s+\d+:\d\d:\d\d ago/);});

test('A392: PAN-OS `show high-availability state` prints the HA state for a planner-shaped HA config instead of throwing',()=>{
 const d:Any={...make('firewall',0),id:'f',name:'FW-1',modelKey:'pa-3410',net:{setupDone:true,ha:{group:1,priority:150,preempt:true,peer:'FW-2'}}};const d2:Any={...make('firewall',1),id:'g',name:'FW-2',modelKey:'pa-3410',net:{setupDone:true}};const b:Any={...blank(),devices:[d,d2]};
 const o=panosHaState(b,d,createNetRuntime() as Any);assert.match(o,/Group 1:\n  Mode: Active-Passive/);assert.match(o,/Preemptive: yes/);
 assert.doesNotMatch(cli(d,['show high-availability state'],b).out[0],/TypeError|ERR/);});

test('A199 / A201 / A276: EOS accepts `dns domain` and `spanning-tree vlan-id N priority P` and renders them; the stp-root intent uses vlan-id',()=>{
 const t=cli(dev('arista-720xp-48zc2'),['enable','configure','dns domain corp.lan','spanning-tree vlan-id 10 priority 24576','end','show running-config']);
 for(const o of t.out.slice(2,4))assert.doesNotMatch(o,/Invalid|%/);assert.match(t.out.at(-1)!,/^dns domain corp\.lan$/m);assert.match(t.out.at(-1)!,/^spanning-tree vlan-id 10 priority 24576$/m);
 // A276's `vlan-id` syntax applies in rapid-pvst; EOS defaults to MSTP, where per-VLAN priority has no effect, so the root step sets the MST instance (checker F3 follow-up).
 const pv=dev('arista-720xp-48zc2');(pv.net as Any).stp={mode:'rapid-pvst'};
 assert.ok((commandsFor(pv,'stp-root',{vlan:10}) as Any).lines.includes('spanning-tree vlan-id 10 priority 24576')); /* 24576 / 28672 everywhere (docs/PLAN-stp-priorities.md) */
 assert.deepEqual((commandsFor(dev('arista-720xp-48zc2'),'stp-root',{vlan:10}) as Any).lines.filter((l:string)=>/spanning-tree/.test(l)),['spanning-tree mst 0 priority 24576'],'EOS default MSTP: root via the MST instance');
 const mt=cli(dev('arista-720xp-48zc2'),['enable','configure','spanning-tree mst 0 priority 4096','end','show running-config']);
 assert.doesNotMatch(mt.out[2],/Invalid|%/);assert.match(mt.out.at(-1)!,/^spanning-tree mst 0 priority 4096$/m,'EOS accepts and renders the MST root line');
 assert.match(lineWhy('spanning-tree mst 0 priority 4096')??'',/root/i,'the MST root line has its why');
 assert.match(cli(dev('c9300-48p'),['','enable','configure terminal','dns domain x.lan']).out[3],/Invalid input/,'IOS keeps ip domain name');});

test('A211: NX-OS `logging server A [severity] use-vrf management` is accepted and running-config prints `logging server`; `logging host` is refused with the real NX-OS error and a logging-server tip',()=>{
 const t=cli(dev('nexus-9336c-fx2'),['configure terminal','logging server 10.99.0.10 5 use-vrf management','logging host 10.99.0.11','end','show running-config']);
 assert.equal(t.out[1],'');assert.match(t.out[2],/% Invalid command at '\^' marker\.[\s\S]*% Tip: NX-OS spells it `logging server/);assert.match(t.out.at(-1)!,/^logging server 10\.99\.0\.10 5 use-vrf management$/m);assert.doesNotMatch(t.out.at(-1)!,/10\.99\.0\.11|logging host/);assert.doesNotMatch(t.out.at(-1)!,/logging host/);
 const r=commandsFor(dev('nexus-9336c-fx2'),'syslog',{server:'10.99.0.10'});assert.deepEqual(checkLines(undefined,dev('nexus-9336c-fx2'),(r as Any).lines).refusals,[]);});

test('A272: `authentication event retry N` is accepted (same counter as the restricted-VLAN retry)',()=>{
 const t=cli(dev('c9300-48p'),['','enable','configure terminal','interface GigabitEthernet1/0/5','authentication event retry 2','authentication event retry 5','end','show running-config interface GigabitEthernet1/0/5']);
 assert.doesNotMatch(t.out[4],/Invalid/);assert.match(t.out[5],/1-3/);assert.match(t.out.at(-1)!,/authentication event retry 2/);});

test('A282 / A274: NX-OS VRRP is offered (feature vrrp / vrrp N / address); EOS DHCP message says EOS has a DHCP server (4.22.1+)',()=>{
 const r=commandsFor(dev('nexus-9336c-fx2'),'vrrp',{vlan:10,group:10,vip:'10.10.10.1',priority:120});assert.equal(r.kind,'cli');assert.ok((r as Any).lines.includes('feature vrrp'));assert.ok((r as Any).lines.some((l:string)=>/^ ?address 10\.10\.10\.1$/.test(l.trim())||l.trim()==='address 10.10.10.1'));
 assert.deepEqual(checkLines(undefined,dev('nexus-9336c-fx2'),(r as Any).lines).refusals,[]);
 const e=commandsFor(dev('arista-720xp-48zc2'),'dhcp-pool',{});assert.match((e as Any).reason,/4\.22\.1\+ has a DHCP server/);});

test('A095 note: NVUE accepts the Cumulus 5.19+ `ipv4 vrrp` spelling as well as `ip vrrp`',()=>{
 const t=cli(dev('sn5600'),['nv set bridge domain br_default vlan 10','nv set interface vlan10 ip address 10.10.10.2/24','nv set interface vlan10 ipv4 vrrp virtual-router 10 address 10.10.10.1','nv config apply']);
 assert.equal((t.b.devices[0].net as Any).svis['10'].standby['10'].ip,'10.10.10.1');});

test('A263 / A264 / A277: ACL prefixes render per vendor; Junos ACL terms match protocol/port; AOS-CX root priority is per VLAN under rpvst (the CIST priority in its default MSTP)',()=>{
 const rules=[{action:'deny',proto:'ip',src:'any',dst:'10.0.0.0/8'},{action:'permit',proto:'tcp',dst:'10.1.1.10',dport:443}];
 const ios=(commandsFor(dev('c9300-48p'),'acl',{aclName:'A',rules,port:'Cu1',dir:'in'}) as Any).lines;assert.ok(ios.includes(' deny ip any 10.0.0.0 0.255.255.255'),ios.join('|'));assert.ok(ios.includes(' permit tcp any host 10.1.1.10 eq 443'));
 const nx=(commandsFor(dev('nexus-9336c-fx2'),'acl',{aclName:'A',rules}) as Any).lines;assert.ok(nx.some((l:string)=>/deny ip any 10\.0\.0\.0\/8$/.test(l)),nx.join('|'));assert.ok(nx.some((l:string)=>/10\.1\.1\.10\/32 eq 443$/.test(l)));
 const eos=(commandsFor(dev('arista-720xp-48zc2'),'acl',{aclName:'A',rules}) as Any).lines;assert.ok(eos.some((l:string)=>/deny ip any 10\.0\.0\.0\/8$/.test(l)),eos.join('|'));
 const j=(commandsFor(dev('srx345','firewall'),'acl',{aclName:'A',rules}) as Any).lines??(commandsFor(dev('ex4300-48p'),'acl',{aclName:'A',rules}) as Any).lines;
 assert.ok(j.includes('set firewall family inet filter A term t2 from protocol tcp')&&j.includes('set firewall family inet filter A term t2 from destination-port 443')&&j.includes('set firewall family inet filter A term t1 then discard')&&j.includes('set firewall family inet filter A term t3 then discard'),j.join('|'));
 /* A277 holds under RPVST; AOS-CX defaults to MSTP, where the root is the CIST priority (task 7, tests/aoscx-stp.test.ts) */
 const cxPv=dev('cx-6300m-48lg4c');(cxPv.net as Any).stp={mode:'rapid-pvst'};assert.ok((commandsFor(cxPv,'stp-root',{vlan:10}) as Any).lines.includes('spanning-tree vlan 10 priority 6'));
 assert.ok((commandsFor(dev('cx-6300m-48lg4c'),'stp-root',{vlan:10}) as Any).lines.includes('spanning-tree priority 6'),'AOS-CX default MSTP: root via the CIST priority (6 × 4096 = 24576)');});

test('A197 / A385 / A389: router show vlan → real IOS error + lab tip; Junos PIC descriptions are terse; AOS-CX VRRP state ACTIVE',()=>{
 const r=cli(dev('c8300-2n2s-4t2x','router'),['','enable','show vlan brief']).out[2];assert.match(r,/^% Invalid input detected at '\^' marker\.\n% Tip: this is a router/);
 const {rt}=arista();const jb=planNetwork({...defaultRequest('enterprise'),vendor:'juniper'} as Any).board;const ex=jb.devices.find((x:Any)=>String(x.modelKey)==='ex4300-48p')!;const h=cli(ex,['show chassis hardware'],jb,rt).out[0];
 assert.match(h,/PIC 0 .*48x 10\/100\/1000 Base-T$/m);assert.doesNotMatch(h,/×|— access/);});

test('A357 / A273 / A284: C9300 status prints a-1000 (not a-1G); AOS-CX accepts `default-router ip A`; EOS speed message no longer claims fixed-rate ports',()=>{
 const {rt}=arista();const cb=planNetwork({...defaultRequest('commercial'),vendor:'cisco'} as Any).board;const acc=cb.devices.find((x:Any)=>/ACC-1-1/.test(x.name))!;const st=cli(acc,['','show interfaces status'],cb,rt).out[1];
 assert.match(st,/connected\s+\S+\s+a-full\s+a-1000\s/);assert.doesNotMatch(st,/a-1G\b/);
 const a=cli(dev('cx-6300m-48lg4c'),['configure','dhcp-server vrf default','pool DATA','range 10.1.10.100 10.1.10.200 prefix-len 24','default-router ip 10.1.10.1','dns-server 10.1.10.53','exit','enable','exit','exit','show running-config']);
 assert.ok(a.out.slice(1,7).every(o=>!/Invalid|%/.test(o)),a.out.join('|'));assert.match(a.out.at(-1)!,/default-router 10\.1\.10\.1/);
 assert.match((commandsFor(dev('arista-720xp-48zc2'),'speed-duplex',{port:'Cu1',speed:1000}) as Any).reason,/speed 10g\|25g/);});

test('A369 (re-opened): EOS `show interfaces` keeps the EOS layout without a runtime too (stateless view), single port and bare',()=>{
 const p=planNetwork({...defaultRequest('commercial'),vendor:'arista'} as Any).board;for(const d of p.devices.filter((x:Any)=>/arista/.test(String(x.modelKey))).slice(0,3))for(const c of ['show interfaces Ethernet1','show interfaces']){const o=cli(d,['enable',c],p).out[1];
  assert.match(o,/^Ethernet1 is (up|down), line protocol is (up|down) \((connected|notconnect)\)\n  Hardware is Ethernet, address is/,`${d.name} ${c}`);assert.doesNotMatch(o,/DLY|ARPA|keepalive|Gigabit Ethernet|Kbit\/sec/,`${d.name} ${c}`);}});

test('A376 (re-opened): NX-OS `show interface Ethernet1/1` uses the NX-OS 9000 layout on the stateless path too (no line protocol / "Hardware is" / Kbit/sec / Keepalive)',()=>{
 const b=planNetwork({...defaultRequest('data-center'),vendor:'cisco'} as Any).board;const nx=b.devices.filter((x:Any)=>/^(n9k|nexus)/.test(String(x.modelKey))).slice(0,2);assert.ok(nx.length,'a Nexus in the DC plan');
 for(const d of nx)for(const [rt,c] of [[undefined,'show interface Ethernet1/1'],[undefined,'show interface'],[createNetRuntime(),'show interface Ethernet1/1']] as const){const o=cli(d,['',c],b,rt).out[1];
  assert.match(o,/^Ethernet1\/1 is (up|down)[^\n]*\nadmin state is (up|down), Dedicated Interface\n  Hardware: \S+ Ethernet, address: /,`${d.name} ${c} rt=${!!rt}: ${o.slice(0,200)}`);assert.doesNotMatch(o,/line protocol|Hardware is|Kbit\/sec|Keepalive|keepalive/i,`${d.name} ${c}`);}});

test('A257: PAN-OS commits `layer3 mtu` up to 9216 (9192 is the jumbo default) and refuses 9217',()=>{
 const fw:Any={...make('firewall',0),id:'f',name:'FW-1',modelKey:'pa-3410',net:{setupDone:true}};
 const ok=cli(fw,['configure','set network interface ethernet ethernet1/1 layer3 mtu 9216','commit']).out.at(-1)!;assert.match(ok,/Configuration committed successfully/);assert.doesNotMatch(ok,/invalid/);
 const bad=cli(fw,['configure','set network interface ethernet ethernet1/1 layer3 mtu 9217','commit']).out.join('\n');assert.match(bad,/mtu '9217' is invalid \(576-9216\)/);});

test('A372: copper SFP modules (T1G / T10G) show 1000BASE-T / 10GBASE-T in EOS `show interfaces status`, never the cage\'s 25GBASE-SR (dual-ISP Arista lab, D-SW1)',()=>{
 const p:Any=(planScenarioX as Any)('dual-isp-campus',{vendor:'arista'});const b=p.board;const d=b.devices.find((x:Any)=>/arista-7280/.test(x.modelKey??''))!;
 for(const rt of [undefined,createNetRuntime()]){let s:Any=consoleStartCli(d);let r=runLiveCli(b,d.id,s,'enable',rt as Any);s=r.session;if(s.confirm==='password'){r=runLiveCli(b,d.id,s,labEnableSecret(d)??'',rt as Any);s=r.session;}
  const o=runLiveCli(b,d.id,s,'show interfaces status',rt as Any).output;const row=(n:string)=>o.split('\n').find(l=>l.startsWith(n+' ')||l.startsWith(n.replace('Ethernet','Et')+' '))??'';
  assert.match(row('Ethernet1'),/(a-)?1G\s+1000BASE-T\b/,`rt=${!!rt}: ${row('Ethernet1')}`);assert.match(row('Ethernet3'),/10GBASE-T\b/,`rt=${!!rt}: ${row('Ethernet3')}`);assert.doesNotMatch(o.split('\n').slice(1,9).join('\n'),/25GBASE-SR/);}});

test('A376: NX-OS "Hardware:" lists the port\'s rates (100G port: 1000/10000/25000/40000/50000/100000)',()=>{
 const b=planNetwork({...defaultRequest('data-center'),vendor:'cisco'} as Any).board;const sp=b.devices.find((x:Any)=>/^(n9k|nexus)/.test(String(x.modelKey))&&/spine/i.test(x.name))!;
 for(const rt of [undefined,createNetRuntime()]){const o=cli(sp,['','show interface Ethernet1/1'],b,rt).out[1];assert.match(o,/Hardware: 1000\/10000\/25000\/40000\/50000\/100000 Ethernet, address:/,`rt=${!!rt}: ${o.split('\n').slice(0,3).join(' | ')}`);}});
