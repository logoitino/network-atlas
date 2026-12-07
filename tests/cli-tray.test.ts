/* v33 D3: Junos and EOS CLI flows on devices added from the tray (make() + catalog model, default names), end to end. */
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {make,type Board} from '../src/board.ts';
import {link,cli,show,newRt} from './enterprise-kit.ts';
import {consoleStartCli,cliPrompt} from '../src/manage.ts';

const tray=():Board=>({version:1,devices:[{...make('switch',0),id:'ex',name:'EX4300-48P-1',modelKey:'ex4300-48p'},{...make('switch',1),id:'ar',name:'720XP-48ZC2-1',modelKey:'arista-720xp-48zc2'}],racks:[],cables:[]} as unknown as Board);

test('tray EX4300: Junos starts in operational mode, mode-error tips, configure/set/commit, config-mode show, run, rollback',()=>{
 const rt=newRt();let b=tray();const d=b.devices[0];assert.equal(cliPrompt(d,consoleStartCli(d)),'admin@EX4300-48P-1>');
 assert.match(show(b,'ex','set vlans USERS vlan-id 10',rt),/unknown command\.[\s\S]*% Tip: `set` is a configuration-mode command — type `configure` first/);
 assert.match(show(b,'ex','enable',rt),/% Tip: Junos has no `enable`/);
 let r=cli(b,'ex',['configure','set vlans USERS vlan-id 10','set interfaces ge-0/0/0 unit 0 family ethernet-switching interface-mode access','set interfaces ge-0/0/0 unit 0 family ethernet-switching vlan members USERS','set vlans USERS l3-interface irb.10','set interfaces irb unit 10 family inet address 10.10.10.1/24','show vlans','ping 10.10.10.2','run show vlans','commit'],rt,consoleStartCli(d));
 assert.deepEqual(r.errors.filter(e=>!/ping 10\.10\.10\.2/.test(e)),[]);assert.match(r.out,/# show vlans\n[\s\S]*USERS \{\n\s+vlan-id 10;\n\s+l3-interface irb\.10;\n\}/);
 assert.match(r.out,/# ping 10\.10\.10\.2\n[\s\S]*% Tip: in configuration mode, run operational commands with `run`/);assert.match(r.out,/commit complete/);b=r.b;
 assert.equal(b.devices[0].portProfiles?.Cu1?.mode,'access');assert.equal(b.devices[0].net?.svis?.['10']?.ip,'10.10.10.1');
 assert.match(show(b,'ex','show vlans',rt),/USERS\s+10\s+ge-0\/0\/0\.0/);assert.match(show(b,'ex','show interfaces terse irb',rt),/irb\.10\s+up\s+(up|down)\s+inet\s+10\.10\.10\.1\/24/);
 r=cli(b,'ex',['configure','set vlans TEMP vlan-id 99','commit','delete vlans TEMP','commit','rollback 1','show | compare','commit'],rt,consoleStartCli(b.devices[0]));b=r.b;assert.match(r.out,/\[edit vlans TEMP\]\n\+\s+vlan-id 99;/);assert.ok(b.devices[0].net?.vlans?.['99'],'rollback 1 restored the VLAN');
 assert.match(cli(b,'ex',['configure','delete vlans USERS','commit'],rt,consoleStartCli(b.devices[0])).out,/No vlan matches vlan tag USERS for interface ge-0\/0\/0\.0[\s\S]*configuration check-out failed/,'a VLAN still referenced by ge-0/0/0 and irb.10 cannot be deleted silently');
});

test('tray Arista 720XP: EOS user→enable→configure (no IOS prompt), VLAN/SVI/access port, show commands inside config mode, write memory; pings the Junos irb',()=>{
 const rt=newRt();let b=tray();b=link(b,'ex','ge-0/0/0','ar','Ethernet1');const d=b.devices[1];assert.equal(cliPrompt(d,consoleStartCli(d)),'720XP-48ZC2-1>');
 assert.match(show(b,'ar','vlan 40',rt),/% Tip: `vlan` is a configuration command — type `configure terminal` first/);
 b=cli(b,'ex',['configure','set vlans USERS vlan-id 10','set interfaces ge-0/0/0 unit 0 family ethernet-switching interface-mode access','set interfaces ge-0/0/0 unit 0 family ethernet-switching vlan members USERS','set vlans USERS l3-interface irb.10','set interfaces irb unit 10 family inet address 10.10.10.1/24','commit'],rt,consoleStartCli(b.devices[0])).b;
 const r=cli(b,'ar',['enable','configure','vlan 10','name USERS','interface Ethernet1','switchport access vlan 10','interface Vlan10','ip address 10.10.10.2/24','show vlan brief','set vlans X vlan-id 2','commit','end','write memory'],rt,consoleStartCli(d));
 assert.doesNotMatch(r.out,/Configuring from terminal, memory, or network/);assert.match(r.out,/show vlan brief\n[\s\S]*10\s+USERS\s+active/);
 assert.match(r.out,/% Tip: `set` is Junos\/PAN-OS syntax/);assert.match(r.out,/% Tip: EOS applies each command immediately; `write memory` saves it/);b=r.b;
 assert.equal(b.devices[1].net?.svis?.['10']?.ip,'10.10.10.2');assert.equal(b.devices[1].net?.saved,true);
 const p=show(b,'ar','ping 10.10.10.1',rt);assert.match(p,/^PING 10\.10\.10\.1 \(10\.10\.10\.1\) 72\(100\) bytes of data\./m);assert.match(p,/5 packets transmitted, 5 received, 0% packet loss/,'Linux-based EOS queues the first echo while ARP resolves');
 assert.match(show(b,'ar','show ip interface brief',rt),/^Vlan10\s+10\.10\.10\.2\/24\s+up\s+up\s+1500/m);assert.doesNotMatch(show(b,'ar','show ip interface brief',rt),/^Ethernet1\s/m,'EOS lists only addressed interfaces');
});

test('v33 D4: show interfaces trunk lists a not-trunking (uncabled) port only in the mode / allowed tables',async()=>{
 const {dev,board}=await import('./enterprise-kit.ts');const rt=newRt();let b=board([dev('switch','c','C','c9300-48p'),dev('switch','z','Z','c9300-48p')]);b=link(b,'c','Gi1/0/1','z','Gi1/0/1');
 b=cli(b,'c',['configure terminal','interface Gi1/0/1','switchport mode trunk','interface Gi1/0/48','switchport mode trunk','end'],rt).b;b=cli(b,'z',['configure terminal','interface Gi1/0/1','switchport mode trunk','end'],rt).b;
 const t=show(b,'c','show interfaces trunk',rt);const [, allowed, active, fwd]=t.split(/\nPort\s+Vlans/);
 assert.match(t,/Gi1\/0\/48\s+on\s+802\.1q\s+not-trunking/);assert.match(allowed,/Gi1\/0\/48/);assert.doesNotMatch(active,/Gi1\/0\/48/);assert.doesNotMatch(fwd,/Gi1\/0\/48/);assert.match(fwd,/Gi1\/0\/1\s/);
});
