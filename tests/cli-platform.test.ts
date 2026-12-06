/* Breakout lanes, stacking and datasheet-driven platform behaviour in the CLI. */
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {dev,board,cli,show,host,newRt} from './enterprise-kit.ts';
import {plugCable} from '../src/liveGuide.ts';
import type {Board} from '../src/board.ts';

const plug=(b:Board,a:string,pa:string,z:string,pz:string,t:Parameters<typeof plugCable>[3])=>{const r=plugCable(b,{device:a,port:pa},{device:z,port:pz},t);assert.ok(r.board,r.reason);return r.board!;};

test('breakout lanes: per-leg interface config by name, legs in show output, NX-OS/EOS breakout commands',()=>{
 const rt=newRt();let b=board([dev('switch','leaf','LEAF','c9500-48y4c'),...[1,2,3,4].map(k=>dev('server',`s${k}`,`S${k}`,'r760'))]);
 for(const k of [1,2,3,4])b=plug(b,`s${k}`,'Fo1','leaf','Fo45','qsfp28-4x25g-dac');
 const r=cli(b,'leaf',['configure terminal','ip routing',...[1,2,3,4].flatMap(k=>[`interface HundredGigE1/0/49/${k}`,'no switchport',`ip address 10.1.${k}.1 255.255.255.252`,'no shutdown','exit']),'interface Hu1/0/49/2','description to S2','end'],rt);b=r.b;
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
 const eos=board([dev('switch','e','E','arista-7368x4')]);const er=cli(eos,'e',['enable','configure terminal','interface Ethernet1/1/1','speed 25g-4','end'],rt);assert.deepEqual(er.errors,[]);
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
 assert.match(show(b,'j','show version',rt),/Junos: 23\.4/);assert.match(show(b,'j','show chassis hardware',rt),/Hardware inventory:/);assert.match(show(b,'j','show system license',rt),/License usage/);
 assert.match(show(b,'fg','get system status',rt),/Version: FortiGate/);assert.match(show(b,'pa','show system info',rt),/sw-version: 11\./);assert.match(show(b,'cx','show version',rt),/ArubaOS-CX/);assert.match(show(b,'e','show version',rt),/Arista/);
 // BGP on a C9200L is refused with a tip; on a C9300 it is licence-gated until network-advantage is set
 const l=cli(b,'l',['configure terminal','router bgp 65001'],rt);assert.match(l.out,/% Invalid input detected[\s\S]*% Tip: BGP isn't supported on Cisco Catalyst C9200L/);
 let c=cli(b,'c',['configure terminal','router bgp 65001'],rt);assert.match(c.out,/%LICENSE-4-FEATURE_NOT_LICENSED: BGP requires Network Advantage/);assert.match(show(c.b,'c','show license summary',rt),/network-essentials/);
 c=cli(b,'c',['configure terminal','license boot level network-advantage','router bgp 65001'],rt);assert.doesNotMatch(c.out,/LICENSE-4/);assert.match(show(c.b,'c','show license summary',rt),/network-advantage/);
 // reserved VLANs and MTU
 assert.match(cli(b,'c',['configure terminal','vlan 1003'],rt).out,/reserved default VLAN/);
 assert.match(cli(b,'nx',['configure terminal','vlan 4000'],rt).out,/reserved for internal use/);
 assert.match(cli(b,'c',['configure terminal','interface Gi1/0/1','mtu 9999'],rt).out,/exceeds the .* maximum/);
});
