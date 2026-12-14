/* Breakout lanes, stacking and datasheet-driven platform behaviour in the CLI. */
import {runningConfig} from '../src/cli/ios.ts';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {dev,board,cli,show,host,link,newRt} from './enterprise-kit.ts';
import {plugCable} from '../src/liveGuide.ts';
import type {Board} from '../src/board.ts';

const plug=(b:Board,a:string,pa:string,z:string,pz:string,t:Parameters<typeof plugCable>[3])=>{const r=plugCable(b,{device:a,port:pa},{device:z,port:pz},t);assert.ok(r.board,r.reason);return r.board!;};

test('breakout lanes: per-leg interface config by name, legs in show output, NX-OS/EOS breakout commands',()=>{
 const rt=newRt();let b=board([dev('switch','leaf','LEAF','c9500-48y4c'),...[1,2,3,4].map(k=>dev('server',`s${k}`,`S${k}`,'r760'))]);
 for(const k of [1,2,3,4])b=plug(b,`s${k}`,'Fo1','leaf','Fo45','qsfp28-4x25g-dac');
 const r=cli(b,'leaf',['configure terminal','ip routing','hw-module breakout 49',...[1,2,3,4].flatMap(k=>[`interface HundredGigE1/0/49/${k}`,'no switchport',`ip address 10.1.${k}.1 255.255.255.252`,'no shutdown','exit']),'interface Hu1/0/49/2','description to S2','end'],rt);b=r.b;
 assert.deepEqual(r.errors,[]);const leaf=b.devices[0];assert.equal(leaf.net?.ifaces?.['Fo45/3']?.ip,'10.1.3.1');assert.equal(leaf.net?.ifaces?.['Fo45/2']?.description,'to S2');
 for(const k of [1,2,3,4]){const h=host(b,`s${k}`,[`ip addr add 10.1.${k}.2/30 dev ens3f0`,`ip route add default via 10.1.${k}.1`],rt);b=h.b;}
 rt.ping(b,'s1','10.1.4.2',{count:1});assert.ok(rt.ping(b,'s1','10.1.4.2').ok,'lane 1 → lane 4 routed');
 const br=show(b,'leaf','show ip interface brief',rt);for(const k of [1,2,3,4])assert.match(br,new RegExp(`HundredGigE1/0/49/${k}\\s+10\\.1\\.${k}\\.1\\s+YES`));
 assert.match(show(b,'leaf','show running-config',rt),/interface HundredGigE1\/0\/49\/2\n description to S2\n no switchport\n ip address 10\.1\.2\.1 255\.255\.255\.252/);
 assert.match(show(b,'leaf','show interfaces status',rt),/Hu1\/0\/49\/4/);
 // lane names on other platforms resolve to the same lane slot
 let nx=board([dev('switch','nx','NX','nexus-93180yc-fx3'),dev('server','a','A','r760')]);nx=plug(nx,'a','Fo1','nx','Fo1','qsfp28-4x25g-dac');
 const nr=cli(nx,'nx',['configure terminal','interface breakout module 1 port 49 map 25g-4x','feature interface-vlan'],rt);assert.deepEqual(nr.errors,[]);
 assert.match(cli(nx,'nx',['configure terminal','interface breakout module 1 port 49 map 7g-9x'],rt).out,/Invalid input/);
 const eos=board([dev('switch','e','E','arista-7368x4')]);const er=cli(eos,'e',['enable','configure terminal','interface Ethernet1/1/1','speed forced 25gfull','end'],rt);assert.deepEqual(er.errors,[]);
 const cr=cli(board([dev('switch','c','C','c9300-48p')]),'c',['configure terminal','interface Gi1/0/1','speed 1000','end'],rt);assert.deepEqual(cr.errors,[],'plain speed still works');
});

test('stacking: member-numbered names, show switch / stack-ports, Junos show virtual-chassis',()=>{
 const rt=newRt();let b=board([dev('switch','sw1','SW1','c9300-48p'),dev('switch','sw2','SW2','c9300-48p'),dev('switch','j1','J1','ex4300-48p'),dev('switch','j2','J2','ex4300-48p')]);
 b=plug(b,'sw1','Sk2','sw2','Sk1','stack-cable');
 const r=cli(b,'sw2',['configure terminal','interface GigabitEthernet2/0/5','description member2-port5','exit','interface Gi1/0/6','description local-alias','end'],rt);b=r.b;assert.deepEqual(r.errors,[]);
 const sw2=b.devices[1];assert.equal(sw2.net?.ifaces?.Cu5?.description,'member2-port5');assert.equal(sw2.net?.ifaces?.Cu6?.description,'local-alias');
 assert.match(show(b,'sw2','show running-config',rt),/interface GigabitEthernet2\/0\/5\n description member2-port5/);
 const ss=show(b,'sw1','show switch',rt);assert.match(ss,/1\s+Active[\s\S]*2\s+Standby/);assert.match(show(b,'sw1','show switch stack-ports',rt),/1\s+(OK|DOWN)\s+(OK|DOWN)[\s\S]*2\s+(OK|DOWN)\s+(OK|DOWN)/);
 assert.match(show(b,'sw1','show switch stack-ports',rt),/OK/);
 const vcp=b.devices[2].modelKey;void vcp;
 assert.match(show(b,'j1','show virtual-chassis',rt),/Member ID\s+Status[\s\S]*0 \(FPC 0\)\s+Prsnt[\s\S]*Master\*/);
});

test('datasheet: show version/platform/license, unsupported features refused, licence warnings, reserved VLANs, MTU limit',()=>{
 const rt=newRt();const b=board([dev('switch','l','SW-L','c9200l-24p-4x'),dev('switch','c','SW-C','c9300-48p'),dev('switch','nx','NX','nexus-93180yc-fx3'),dev('switch','j','J','ex4300-48p'),dev('firewall','fg','FG','fortigate-100f'),dev('firewall','pa','PA','pa-3220'),dev('switch','cx','CX','cx6100-48g'),dev('switch','e','E','arista-7368x4')]);
 assert.match(show(b,'c','show version',rt),/Cisco IOS XE Software, Version 17\.12/);assert.match(show(b,'c','show platform',rt),/Chassis type:/);
 assert.match(show(b,'nx','show version',rt),/Cisco Nexus Operating System/);assert.match(show(b,'nx','show module',rt),/Mod Ports/);assert.match(show(b,'nx','show license usage',rt),/NX-OS_ESSENTIALS/);
 assert.match(show(b,'j','show version',rt),/Junos: 21\.4R3-S8\.4/);assert.match(show(b,'j','show chassis hardware',rt),/Hardware inventory:/);assert.match(show(b,'j','show system license',rt),/License usage/);
 assert.match(show(b,'fg','get system status',rt),/Version: FortiGate/);assert.match(show(b,'pa','show system info',rt),/sw-version: 11\./);assert.match(show(b,'cx','show version',rt),/ArubaOS-CX/);assert.match(show(b,'e','show version',rt),/Arista/);
 // BGP on a C9200L is refused with a tip; on a C9300 it is licence-gated until network-advantage is set
 const l=cli(b,'l',['configure terminal','router bgp 65001'],rt);assert.match(l.out,/% Invalid input detected[\s\S]*% Tip: BGP isn't supported on Cisco Catalyst C9200L/);
 let c=cli(b,'c',['configure terminal','router bgp 65001','neighbor 10.0.0.2 remote-as 65002'],rt);assert.match(c.out,/% BGP is not supported with the network-essentials licence \(requires Network Advantage\)/);assert.equal(c.s.mode,'config','refused: stays in (config)');assert.equal(c.b.devices.find(x=>x.id==='c')!.net?.bgp,undefined,'nothing stored');assert.match(show(c.b,'c','show license summary',rt),/network-essentials/);
 // OSPF routed access is part of Network Essentials: accepted with a one-line note, no licence error
 {const o=cli(b,'c',['configure terminal','ip routing','router ospf 1','network 10.0.0.0 0.0.0.255 area 0'],rt);assert.doesNotMatch(o.out,/not supported|LICENSE/);assert.match(o.out,/Note: OSPF in Network Essentials is limited to routed access/);assert.equal(o.s.mode,'router');assert.ok(o.b.devices.find(x=>x.id==='c')!.net?.ospf);}
 // the boot level is read at boot: pending until write memory + reload (show version / show license: current vs next reboot)
 c=cli(b,'c',['configure terminal','license boot level network-advantage','router bgp 65001'],rt);assert.match(c.out,/% use 'write memory' and 'reload' for the new license boot level \(network-advantage\) to take effect/);assert.match(c.out,/% BGP is not supported with the network-essentials licence/);
 assert.match(show(c.b,'c','show version',rt),/network-essentials\s+Smart License\s+network-advantage/);assert.match(show(c.b,'c','show license summary',rt),/next reboot: network-advantage/);assert.match(runningConfig(c.b.devices.find(x=>x.id==='c')!),/^license boot level network-advantage$/m);
 c=cli(c.b,'c',['write memory','reload','','enable','configure terminal','router bgp 65001'],rt);assert.doesNotMatch(c.out.split('Press RETURN')[1]??'',/not supported|LICENSE-4|Invalid/);assert.match(c.out,/%SYS-6-PENDING_APPLIED: license boot level network-advantage is active/);assert.match(show(c.b,'c','show license summary',rt),/network-advantage/);
 // reserved VLANs and MTU
 assert.doesNotMatch(cli(b,'c',['configure terminal','vlan 1003'],rt).out,/Invalid|reserved/);assert.match(cli(b,'c',['configure terminal','no vlan 1003'],rt).out,/%Default VLAN 1003 may not be deleted/); /* IOS: 1002-1005 exist by default and cannot be deleted */
 assert.match(cli(b,'nx',['configure terminal','vlan 4000'],rt).out,/reserved for internal use/);
 assert.match(cli(b,'c',['configure terminal','interface Gi1/0/1','mtu 9999'],rt).out,/exceeds the .* maximum/);
});

test('QA: breakout legs configurable before the cable (EOS speed forced 25gfull per lane, NX-OS interface breakout); extra platform shows',()=>{
 const rt=newRt();let b=board([dev('switch','e','E','arista-7368x4'),dev('switch','nx','NX','nexus-93180yc-fx3'),dev('firewall','fg','FG','fortigate-100f'),dev('firewall','pa','PA','pa-3220'),dev('switch','cx','CX','cx6100-48g'),dev('switch','c','C','c9300-48p'),dev('server','s','S','r760')]);
 let r=cli(b,'e',['enable','configure terminal','interface Ethernet1/1/1','speed forced 25gfull','exit','interface Ethernet1/1/2','no switchport','ip address 10.0.0.1/31','end'],rt);b=r.b;assert.deepEqual(r.errors,[]);
 assert.equal(b.devices[0].net?.ifaces?.['Fo1/2']?.ip,'10.0.0.1');assert.match(show(b,'e','show running-config',rt),/interface Ethernet1\/1\/1\n speed forced 25gfull[\s\S]*interface Ethernet1\/1\/2\n speed forced 25gfull\n no switchport\n ip address 10\.0\.0\.1\/31/);
 assert.match(cli(b,'e',['enable','configure terminal','interface Ethernet1/1/7'],rt).out,/% Invalid input/);
 r=cli(b,'nx',['configure terminal','interface breakout module 1 port 49 map 25g-4x','interface Ethernet1/49/3','no switchport','ip address 10.9.9.1/31','end'],rt);b=r.b;assert.deepEqual(r.errors,[]);
 assert.equal(b.devices[1].net?.ifaces?.['Fo1/3']?.ip??Object.entries(b.devices[1].net?.ifaces??{}).find(([k])=>k.endsWith('/3'))?.[1]?.ip,'10.9.9.1');
 assert.match(show(b,'nx','show running-config',rt),/interface breakout module 1 port 49 map 25g-4x/);
 // the leg config takes effect once the breakout cable is fitted
 const head=Object.keys(b.devices[0].net!.breakout as object)[0];b=plug(b,'s','Fo1','e',head,'qsfp28-4x25g-dac');b=plug(b,'s','Fo2','e',head,'qsfp28-4x25g-dac');
 assert.ok(rt.ipBrief(b,'e').some(x=>/Ethernet1\/1\/2/.test(x.iface)&&x.ip==='10.0.0.1'),'leg 2 address active after the cable is fitted');
 assert.match(show(b,'fg','get hardware status',rt),/Model name: FortiGate/);assert.match(show(b,'fg','get system performance status',rt),/CPU states:[\s\S]*Memory:/);
 assert.match(show(b,'pa','show system environmentals',rt),/Thermal[\s\S]*Fan Speed[\s\S]*Power Supplies/);
 assert.match(show(b,'cx','show power-over-ethernet',rt),/Total Available Power/);assert.match(show(b,'c','show system mtu',rt),/Global Ethernet MTU is 1500 bytes\./);
});

test('QA: FTD (FPR-1140) — no setup dialog, > CLISH, diagnostic CLI, ASA-style config; batches still configure it',async()=>{
 const {consoleStartCli,cliPrompt,needsSetup,runLiveCli}=await import('../src/manage.ts');
 const rt=newRt();let b=board([dev('firewall','fw','FW','fpr-1140'),dev('router','isp','ISP','c8300-2n2s-4t2x')]);b=link(b,'fw','Ethernet1/1','isp','Gi0/0/0');const d=b.devices[0];
 assert.equal(needsSetup(d),false);const s0=consoleStartCli(d);assert.equal(cliPrompt(d,s0),'>');
 let r=runLiveCli(b,'fw',s0,'show license summary',rt);assert.match(r.output,/Smart Licensing|Essentials/);assert.doesNotMatch(r.output,/enable/);
 assert.match(runLiveCli(b,'fw',s0,'show version',rt).output,/Threat Defense/);
 r=runLiveCli(b,'fw',s0,'configure network ipv4 manual 192.168.45.45 255.255.255.0 192.168.45.1',rt);b=r.board;assert.match(r.output,/Network settings changed/);
 assert.match(runLiveCli(b,'fw',s0,'show network',rt).output,/Configuration\s+: Manual[\s\S]*192\.168\.45\.45/);
 assert.match(runLiveCli(b,'fw',s0,'enable',rt).output,/Syntax error[\s\S]*diagnostic-cli/);
 const c=cli(b,'fw',['configure terminal','hostname FW1','interface Ethernet1/1','description outside','ip address 203.0.113.2 255.255.255.252','ip nat outside','no shutdown','interface Ethernet1/2','ip address 10.0.0.1 255.255.255.0','ip nat inside','no shutdown','exit','ip route 0.0.0.0 0.0.0.0 203.0.113.1','access-list 1 permit 10.0.0.0 0.0.0.255','ip nat inside source list 1 interface Ethernet1/1 overload','end'],rt);b=c.b;assert.deepEqual(c.errors,[]);
 const run=runLiveCli(b,'fw',s0,'show running-config',rt).output;assert.match(run,/NGFW Version/);assert.match(run,/interface Ethernet1\/1\n nameif outside\n security-level 0\n ip address 203\.0\.113\.2 255\.255\.255\.252/);assert.match(run,/route outside 0\.0\.0\.0 0\.0\.0\.0 203\.0\.113\.1 1/);assert.match(run,/nat \(any,outside\) source dynamic obj-any interface/);
 assert.match(runLiveCli(b,'fw',s0,'show route',rt).output,/S\*\s+0\.0\.0\.0 0\.0\.0\.0 \[1\/0\] via 203\.0\.113\.1, outside/);
 assert.match(runLiveCli(b,'fw',s0,'show nat',rt).output,/source dynamic obj-any interface/);
 r=runLiveCli(b,'fw',s0,'system support diagnostic-cli',rt);assert.match(r.output,/Attaching to Diagnostic CLI/);let s=r.session;assert.equal(cliPrompt(b.devices[0],s),'FW1>');
 r=runLiveCli(b,'fw',s,'enable',rt);s=r.session;assert.equal(cliPrompt(b.devices[0],s),'FW1#');assert.match(runLiveCli(b,'fw',s,'show running-config',rt).output,/nameif outside/);
 r=runLiveCli(b,'fw',{...s,mode:'user'},'exit',rt);assert.equal(cliPrompt(b.devices[0],r.session),'>');
});

test('QA: curl fails fast on an unreachable network, times out only on silent drops',()=>{
 const rt=newRt();let b=board([dev('server','h','H','r760'),dev('switch','s','S','c9300-48p')]);b=link(b,'h','eno1','s','Gi1/0/1');
 let r=host(b,'h',['ip addr add 10.0.0.5/24 dev eno1'],rt);b=r.b;
 assert.match(host(b,'h',['curl http://172.16.9.9'],rt).out,/curl: \(7\) Failed to connect to 172\.16\.9\.9 port 80 after \d+ ms: No route to host/);
 assert.match(host(b,'h',['curl http://10.0.0.77'],rt).out,/after 21000 ms: Timed out/);
});
