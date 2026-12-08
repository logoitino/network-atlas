/* v29c: LAG hashing, FHRP preempt delay, OSPF/BGP timers + BFD, MLAG heartbeat-interval, management VRF, per-VLAN storm control, CoPP, DTP storage. */
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {dev,board,link,cli,show,host,newRt} from './enterprise-kit.ts';
import {runningConfig} from '../src/cli/ios.ts';
import {cliName} from '../src/cli/common.ts';
import {ports} from '../src/board.ts';

const N=(d:{net?:unknown})=>d.net as Record<string,any>;

test('LAG hash per vendor → net.lagHash (IOS, NX-OS, EOS, Junos, AOS-CX) and Linux bond xmit_hash_policy',()=>{
 const rt=newRt();let b=board([dev('switch','c','CAT','c9300-48p'),dev('switch','n','N9K','nexus-93180yc-fx3'),dev('switch','e','EOS','arista-7050cx3-32s'),dev('switch','j','EX','ex4300-48p'),dev('switch','a','CX','cx-8325-jl625a'),dev('server','s','SRV','r760')]);
 b=cli(b,'c',['configure terminal','port-channel load-balance src-dst-mixed-ip-port','end'],rt).b;assert.equal(N(b.devices[0]).lagHash,'src-dst-mixed-ip-port');assert.match(runningConfig(b.devices[0]),/^port-channel load-balance src-dst-mixed-ip-port$/m);
 assert.match(show(b,'c','show etherchannel load-balance',rt),/src-dst-mixed-ip-port[\s\S]*layer-4/);
 assert.match(cli(b,'c',['configure terminal','port-channel load-balance banana'],rt).out,/Invalid input/);
 b=cli(b,'n',['configure terminal','port-channel load-balance src-dst ip-l4port','end'],rt).b;assert.equal(N(b.devices[1]).lagHash,'src-dst-ip-l4port');assert.match(runningConfig(b.devices[1]),/^port-channel load-balance src-dst ip-l4port$/m);
 b=cli(b,'e',['enable','configure terminal','port-channel load-balance fields ip src-ip dst-ip src-port dst-port','end'],rt).b;assert.equal(N(b.devices[2]).lagHash,'src-dst-ip-l4port');assert.match(runningConfig(b.devices[2]),/^port-channel load-balance fields ip src-ip dst-ip src-port dst-port$/m);
 b=cli(b,'j',['configure','set forwarding-options enhanced-hash-key family inet layer-3','set forwarding-options enhanced-hash-key family inet layer-4','commit'],rt).b;assert.equal(N(b.devices[3]).lagHash,'src-dst-ip-l4port');assert.match(show(b,'j','show configuration | display set',rt),/enhanced-hash-key family inet layer-4/);
 b=cli(b,'a',['configure terminal','interface lag 1','hash l3-src-dst','end'],rt).b;assert.equal(N(b.devices[4]).lagHash,'src-dst-ip');assert.match(runningConfig(b.devices[4]),/^interface lag 1\n(?:    .*\n)*?    hash l3-src-dst/m);
 const r=host(b,'s',['ip link add bond0 type bond mode 802.3ad xmit_hash_policy layer3+4','ip link set bond0 type bond xmit_hash_policy layer2+3'],rt);b=r.b;assert.equal(N(b.devices[5]).hostExtra.bond.xmitHashPolicy,'layer2+3');
 assert.match(host(b,'s',['cat /proc/net/bonding/bond0'],rt).out,/Transmit Hash Policy: layer2\+3 \(2\)/);
});

test('HSRP/VRRP preempt delay, OSPF hello/dead + BFD, BGP timers + fall-over bfd, MLAG heartbeat-interval — stored for convergence and rendered',()=>{
 const rt=newRt();let b=board([dev('switch','c','CAT','c9300-48p'),dev('switch','n','N9K','nexus-93180yc-fx3'),dev('switch','e','EOS','arista-7050cx3-32s')]);
 b=cli(b,'c',['configure terminal','license boot level network-advantage','end','write memory','reload','','enable','configure terminal','ip routing','vlan 10','interface vlan 10','ip address 10.0.10.2 255.255.255.0','standby 10 ip 10.0.10.1','standby 10 priority 110','standby 10 preempt delay minimum 30','ip ospf hello-interval 1','ip ospf dead-interval 4','ip ospf bfd','bfd interval 50 min_rx 50 multiplier 3','exit',
  'interface Gi1/0/48','no switchport','ip address 10.9.9.1 255.255.255.252','ip ospf hello-interval 2','ip ospf bfd','exit','router ospf 1','network 10.0.0.0 0.255.255.255 area 0','bfd all-interfaces','exit','router bgp 65001','neighbor 10.9.9.2 remote-as 65002','neighbor 10.9.9.2 timers 3 9','neighbor 10.9.9.2 fall-over bfd','end'],rt).b;
 const d=b.devices[0],n=N(d);assert.equal(n.svis['10'].standby['10'].preemptDelay,30);assert.equal(n.svis['10'].ospfHello,1);assert.equal(n.svis['10'].ospfDead,4);assert.equal(n.ifaces.Cu48.ospfHello,2);assert.equal(n.ifaces.Cu48.bfd,true);assert.equal(n.ospf.bfd,true);
 const nb=n.bgp.neighbors.find((x:any)=>x.ip==='10.9.9.2');assert.deepEqual(nb.timers,{keepalive:3,hold:9});assert.equal(nb.bfd,true);
 const rc=runningConfig(d);for(const re of [/ standby 10 preempt delay minimum 30/,/interface Vlan10[\s\S]* ip ospf hello-interval 1\n ip ospf dead-interval 4\n bfd interval 50 min_rx 50 multiplier 3\n ip ospf bfd/,/router ospf 1\n bfd all-interfaces/,/ neighbor 10\.9\.9\.2 timers 3 9/,/ neighbor 10\.9\.9\.2 fall-over bfd/])assert.match(rc,re);
 assert.match(cli(b,'c',['configure terminal','router bgp 65001','neighbor 10.9.9.2 timers 10 20'],rt).out,/Hold time must be 0 or at least 3/);
 b=cli(b,'e',['enable','configure terminal','mlag configuration','domain-id M','heartbeat-interval 2000','end'],rt).b;assert.equal(N(b.devices[2]).eos.mlag.heartbeatInterval,2000);assert.match(runningConfig(b.devices[2]),/mlag configuration\n   heartbeat-interval 2000/);
 b=cli(b,'n',['configure terminal','feature hsrp','feature interface-vlan','vlan 20','interface vlan 20','ip address 10.0.20.2/24','hsrp 20','ip 10.0.20.1','preempt delay minimum 15','end'],rt).b;assert.equal(N(b.devices[1]).svis['20'].standby['20'].preemptDelay,15);assert.match(runningConfig(b.devices[1]),/hsrp 20\n(?:    .*\n)*?    preempt delay minimum 15/);
});

test('Out-of-band management VRF: IOS-XE Gi0/0 + Mgmt-vrf, NX-OS mgmt0 + vrf context management, EOS Management1 + vrf instance, Junos em0 + mgmt_junos, AOS-CX interface mgmt → net.mgmt; ping vrf / show ip route vrf',()=>{
 const rt=newRt();let b=board([dev('switch','c','CAT','c9300-48p'),dev('switch','n','N9K','nexus-93180yc-fx3'),dev('switch','e','EOS','arista-7050cx3-32s'),dev('switch','j','EX','ex4300-48p'),dev('switch','a','CX','cx-8325-jl625a'),dev('switch','m','OOB','c9300-48p')]);
 for(const id of ['c','n','e'])b=link(b,id,'Mgmt0','m',`Gi1/0/${['c','n','e'].indexOf(id)+1}`);
 b=cli(b,'c',['configure terminal','interface GigabitEthernet0/0','vrf forwarding Mgmt-vrf','ip address 192.168.100.11 255.255.255.0','no shutdown','exit','ip route vrf Mgmt-vrf 0.0.0.0 0.0.0.0 192.168.100.1','end'],rt).b;
 assert.deepEqual(N(b.devices[0]).mgmt,{vrf:'Mgmt-vrf',ip:'192.168.100.11',mask:'255.255.255.0',gateway:'192.168.100.1'});assert.equal(N(b.devices[0]).ifaces?.Mgmt0,undefined,'mgmt port is not a data interface');
 let rc=runningConfig(b.devices[0]);assert.match(rc,/^interface GigabitEthernet0\/0\n vrf forwarding Mgmt-vrf\n ip address 192\.168\.100\.11 255\.255\.255\.0\n negotiation auto/m);assert.match(rc,/^ip route vrf Mgmt-vrf 0\.0\.0\.0 0\.0\.0\.0 192\.168\.100\.1$/m);
 assert.match(show(b,'c','show ip route vrf Mgmt-vrf',rt),/S\*\s+0\.0\.0\.0\/0 \[1\/0\] via 192\.168\.100\.1[\s\S]*C\s+192\.168\.100\.0\/24 is directly connected, GigabitEthernet0\/0/);
 assert.doesNotMatch(show(b,'c','show ip route',rt),/192\.168\.100\./,'mgmt subnet stays out of the global table');
 assert.match(cli(b,'c',['configure terminal','interface Gi0/0','vrf forwarding NOPE'],rt).out,/VRF NOPE not configured/);
 b=cli(b,'n',['configure terminal','interface mgmt0','vrf member management','ip address 192.168.100.12/24','exit','vrf context management','ip route 0.0.0.0/0 192.168.100.1','end'],rt).b;assert.deepEqual(N(b.devices[1]).mgmt,{vrf:'management',ip:'192.168.100.12',mask:'255.255.255.0',gateway:'192.168.100.1'});
 rc=runningConfig(b.devices[1]);assert.match(rc,/vrf context management\n  ip route 0\.0\.0\.0\/0 192\.168\.100\.1/);assert.match(rc,/interface mgmt0\n  vrf member management\n  ip address 192\.168\.100\.12\/24/);
 const p=show(b,'n','ping 192.168.100.11 vrf management',rt);assert.match(p,/64 bytes from 192\.168\.100\.11/);
 assert.doesNotMatch(show(b,'n','ping 192.168.100.11',rt),/64 bytes from/,'global VRF cannot reach the management network');
 b=cli(b,'e',['enable','configure terminal','vrf instance MGMT','interface Management1','vrf MGMT','ip address 192.168.100.13/24','exit','ip route vrf MGMT 0.0.0.0/0 192.168.100.1','end'],rt).b;assert.deepEqual(N(b.devices[2]).mgmt,{vrf:'MGMT',ip:'192.168.100.13',mask:'255.255.255.0',gateway:'192.168.100.1'});
 assert.match(runningConfig(b.devices[2]),/vrf instance MGMT[\s\S]*interface Management1\n   vrf MGMT\n   ip address 192\.168\.100\.13\/24[\s\S]*ip route vrf MGMT 0\.0\.0\.0\/0 192\.168\.100\.1/);
 b=cli(b,'j',['configure','set system management-instance','set interfaces em0 unit 0 family inet address 192.168.100.14/24','set routing-instances mgmt_junos routing-options static route 0.0.0.0/0 next-hop 192.168.100.1','commit'],rt).b;assert.deepEqual(N(b.devices[3]).mgmt,{vrf:'mgmt_junos',ip:'192.168.100.14',mask:'255.255.255.0',gateway:'192.168.100.1'});
 assert.match(show(b,'j','show configuration | display set',rt),/set interfaces em0 unit 0 family inet address 192\.168\.100\.14\/24[\s\S]*mgmt_junos routing-options static route 0\.0\.0\.0\/0 next-hop 192\.168\.100\.1/);
 b=cli(b,'a',['configure terminal','interface mgmt','no shutdown','ip static 192.168.100.15/24','default-gateway 192.168.100.1','end'],rt).b;assert.deepEqual(N(b.devices[4]).mgmt,{vrf:'mgmt',ip:'192.168.100.15',mask:'255.255.255.0',gateway:'192.168.100.1'});
 assert.match(runningConfig(b.devices[4]),/^interface mgmt\n    no shutdown\n    ip static 192\.168\.100\.15\/24\n    default-gateway 192\.168\.100\.1/m);
});

test('Per-VLAN storm control (Junos vlans … forwarding-options storm-control) → storm.vlans; CoPP: IOS control-plane service-policy and NX-OS copp profile → net.copp',()=>{
 const rt=newRt();let b=board([dev('switch','j','EX','ex4300-48p'),dev('switch','c','CAT','c9300-48p'),dev('switch','n','N9K','nexus-93180yc-fx3')]);
 b=cli(b,'j',['configure','set vlans USERS vlan-id 10','set forwarding-options storm-control-profiles SC5 all bandwidth-percentage 5','set vlans USERS forwarding-options storm-control SC5','commit'],rt).b;
 assert.deepEqual(N(b.devices[0]).storm,{vlans:{'10':{broadcast:5,multicast:5,unicast:5,profile:'SC5'}}});assert.match(show(b,'j','show configuration | display set',rt),/set vlans USERS forwarding-options storm-control SC5/);
 assert.match(cli(b,'j',['configure','set vlans USERS forwarding-options storm-control NOPE','commit'],rt).out,/storm-control profile NOPE is not defined/);
 assert.match(cli(b,'c',['configure terminal','interface Gi1/0/1','storm-control vlan 10 broadcast level 5'],rt).out,/Invalid input/,'Catalyst storm-control is per port only');
 b=cli(b,'c',['configure terminal','ip access-list extended COPP-SSH','permit tcp any any eq 22','exit','class-map match-any CM-SSH','match access-group name COPP-SSH','exit','policy-map PM-COPP','class CM-SSH','police rate 100 pps','exit','class class-default','police rate 500 pps','exit','exit','control-plane','service-policy input PM-COPP','end'],rt).b;
 assert.deepEqual(N(b.devices[1]).copp,{policy:'PM-COPP',classes:{'CM-SSH':{pps:100,match:['acl:COPP-SSH']},'class-default':{pps:500,match:[]}}});
 const rc=runningConfig(b.devices[1]);assert.match(rc,/^class-map match-any CM-SSH\n match access-group name COPP-SSH/m);assert.match(rc,/^policy-map PM-COPP\n class CM-SSH\n  police rate 100 pps\n class class-default\n  police rate 500 pps/m);assert.match(rc,/^control-plane\n service-policy input PM-COPP/m);
 assert.match(show(b,'c','show policy-map control-plane',rt),/Control Plane[\s\S]*Service-policy input: PM-COPP[\s\S]*Class-map: CM-SSH \(match-any\)[\s\S]*police:\s+rate 100 pps/);
 assert.match(cli(b,'c',['configure terminal','control-plane','service-policy input NOPE'],rt).out,/policy map NOPE not configured/);
 b=cli(b,'n',['configure terminal','copp profile strict','end'],rt).b;assert.deepEqual(N(b.devices[2]).copp,{profile:'strict'});assert.match(runningConfig(b.devices[2]),/^copp profile strict$/m);assert.match(show(b,'n','show copp status',rt),/Policy-map attached to the control-plane: copp-system-p-policy-strict/);
});

test('DTP: the CLI stores dtp and shows the engine-resolved operational mode without rewriting port profiles',()=>{
 const rt=newRt();let b=board([dev('switch','a','A','c9300-48p'),dev('switch','z','Z','c9300-48p')]);b=link(b,'a','Gi1/0/1','z','Gi1/0/1');
 b=cli(b,'a',['configure terminal','interface Gi1/0/1','switchport mode dynamic desirable','end'],rt).b;b=cli(b,'z',['configure terminal','interface Gi1/0/1','switchport mode dynamic auto','end'],rt).b;
 assert.equal((N(b.devices[0]).ifaces.Cu1 as {dtp?:string}).dtp,'desirable');assert.notEqual(b.devices[0].portProfiles?.Cu1?.mode,'trunk','the board keeps the configured state; the engine resolves trunking');
 assert.match(show(b,'a','show interfaces Gi1/0/1 switchport',rt),/Administrative Mode: dynamic desirable\nOperational Mode: trunk/);
 void ports;void cliName;
});

test('QA #20: IOS-XE rejects NX-OS mgmt0 (uses GigabitEthernet0/0); show redundancy prints simplex / SSO; StackWise Virtual config is stored and reported honestly',()=>{
 const rt=newRt();let b=board([dev('switch','c','C9500','c9500-48y4c'),dev('switch','g','C9407','c9407r')]);
 assert.match(show(b,'c','show interfaces mgmt0',rt),/Invalid input/);assert.doesNotMatch(show(b,'c','show interfaces GigabitEthernet0/0',rt),/Invalid input/);
 const r=show(b,'c','show redundancy',rt);for(const re of [/Hardware Mode = Simplex/,/Configured Redundancy Mode = sso/,/Operating Redundancy Mode = Non-redundant/,/Active Location = slot 1/,/Current Software state = ACTIVE/,/CAT9K_IOSXE/,/Peer \(slot: 2\) information is not available because it is in 'DISABLED' state/])assert.match(r,re);
 assert.match(show(b,'c','show redundancy states',rt),/my state = 13 -ACTIVE\n\s+peer state = 1  -DISABLED/);
 const sx=cli(b,'c',['configure terminal','stackwise-virtual','domain 10','exit','interface range Hu1/0/49-50','stackwise-virtual link 1','end'],rt);b=sx.b;assert.match(sx.out,/Please reload the switch for Stackwise Virtual configuration to take effect/);
 assert.deepEqual(N(b.devices[0]).pendingReload.svl,{domain:10,links:['Fo45','Fo46']});assert.match(runningConfig(b.devices[0]),/^stackwise-virtual\n domain 10/m);assert.match(show(b,'c','show stackwise-virtual',rt),/Stackwise Virtual : Disabled[\s\S]*enabled after reload \(domain 10\)/);
 assert.match(show(b,'g','show redundancy',rt),/Hardware Mode = (Simplex|Duplex)/);
});

test('QA #27: UniFi first-run wizard validates and builds a ready site (name, country/time zone, owner account, WAN, default network, WiFi)',async()=>{
 const {setupDefaults,setupProblems,siteFromSetup,compileUnifi}=await import('../src/cli/unifi.ts');
 const b=board([dev('router','g','UDM','udm-pro'),dev('ap','u','U7','u7-pro')]);const gw=b.devices[0];const u=setupDefaults(b,gw);
 assert.equal(u.timezone,'America/Denver');assert.ok(setupProblems(u).some(p=>/password/.test(p)),'empty owner password is refused');
 u.name='Home';u.admin.password='Lab-pass-2026';u.lan='192.168.50.1/24';u.ssid='HomeNet';u.psk='Home-WiFi-1';u.wan={...u.wan,mode:'pppoe'};assert.ok(setupProblems(u).some(p=>/PPPoE/.test(p)));u.wan.pppoe={user:'user@isp',password:'secret1'};
 assert.deepEqual(setupProblems(u),[]);const s=siteFromSetup(b,gw,u);assert.equal(s.name,'Home');assert.equal(s.networks[0].subnet,'192.168.50.1/24');assert.deepEqual([s.networks[0].dhcp.start,s.networks[0].dhcp.end],['192.168.50.100','192.168.50.254']);assert.equal(s.wifi[0].name,'HomeNet');
 const c=compileUnifi(b,'g',s);assert.deepEqual(c.problems,[]);const n=N(c.board.devices[0]);assert.deepEqual(n.users,[{name:'admin',privilege:15,secret:'Lab-pass-2026'}]);assert.equal(n.timezone,'America/Denver');
 assert.ok(((c.board.devices[1].net?.ssids??[]) as {name:string}[]).some(x=>x.name==='HomeNet'));
});

test('v30 StackWise Virtual pair (engine rt.svl): config waits for write memory + reload; renumber renames only that chassis; SSO; SVL loss → recovery mode on the standby',()=>{
 const rt=newRt();let b=board([dev('switch','a','CORE-A','c9500-48y4c'),dev('switch','z','CORE-Z','c9500-48y4c')]);
 for(const p of ['Hu1/0/49','Hu1/0/50','Twe1/0/48'])b=link(b,'a',p,'z',p);
 const cfg=(ex:string[]=[])=>['configure terminal','stackwise-virtual','domain 20',...ex,'exit','interface range Hu1/0/49-50','stackwise-virtual link 1','exit','interface Twe1/0/48','stackwise-virtual dual-active-detection','end'];
 const boot=(id:string,save=true)=>{const r=cli(b,id,[...(save?['write memory']:[]),'reload','','',''],rt);b=r.b;return r.out;};
 let r=cli(b,'a',cfg(['dual-active exclude interface Twe1/0/1','dual-active recovery-reload-disable']),rt);assert.deepEqual(r.errors,[]);b=r.b;r=cli(b,'z',cfg(),rt);assert.deepEqual(r.errors,[]);b=r.b;
 // typed, not active: running-config shows it, the engine does not form a pair, shows say "after reload"
 assert.equal(N(b.devices[0]).svl,undefined);assert.deepEqual(N(b.devices[0]).pendingReload.svl,{domain:20,links:['Fo45','Fo46'],recoveryExclude:['Cu1'],recoveryReloadDisable:true,dad:['Fo2']});
 assert.match(runningConfig(b.devices[0]),/^stackwise-virtual\n domain 20/m);assert.match(show(b,'a','show stackwise-virtual',rt),/Stackwise Virtual : Disabled[\s\S]*will be enabled after reload \(domain 20\)[\s\S]*write memory before reload/);
 assert.doesNotMatch(show(b,'a','show switch',rt),/Standby/);
 // reload without saving loses it (prompted Save? no)
 const lost=cli(b,'z',['reload','no',''],rt);assert.match(lost.out,/System configuration has been modified\. Save\? \[yes\/no\]:/);assert.equal(N(lost.b.devices[1]).svl,undefined);assert.match(lost.out,/discarded \(write memory before reload\)/);
 // renumber CORE-Z (pending), then save + reload both
 r=cli(b,'z',['switch 1 renumber 2'],rt);b=r.b;assert.match(r.out,/New Switch Number will be effective after next reboot/);assert.match(show(b,'z','show switch',rt),/\*1\s+Active[\s\S]*Switch number will change to 2 after reload/);
 assert.match(show(b,'z','show interfaces status',rt),/Twe1\/0\/1\b/,'ports keep switch 1 names until the reload');
 const out=boot('z');assert.match(out,/Proceed with reload\? \[confirm\]/);assert.match(out,/System Bootstrap[\s\S]*Last reset cause: SoftwareReload[\s\S]*Switch number is 2[\s\S]*Press RETURN to get started!/);assert.match(out,/%SYS-6-PENDING_APPLIED: StackWise Virtual domain 20 is active/);
 boot('a');assert.equal(N(b.devices[1]).svl.switchNumber,2);assert.equal(N(b.devices[0]).svl.switchNumber,undefined);
 assert.match(show(b,'z','show interfaces status',rt),/Twe2\/0\/1\b/);assert.doesNotMatch(show(b,'a','show interfaces status',rt),/Twe2\/0\//,'the peer keeps its own switch-1 names');
 r=cli(b,'a',['switch 1 priority 15'],rt);b=r.b;assert.match(r.out,/Changing the switch priority/);assert.equal(N(b.devices[0]).svl.priority,15);
 assert.match(cli(b,'a',['switch 3 priority 5'],rt).out,/Switch 3 is not present/);
 const sw=show(b,'a','show switch',rt);assert.match(sw,/\*1\s+Active\s+\S+\s+15\s+V02\s+Ready/);assert.match(sw,/ 2\s+Standby\s+\S+\s+1\s+V02\s+Ready/);
 const red=show(b,'a','show redundancy',rt);for(const re of [/Hardware Mode = Duplex/,/Operating Redundancy Mode = sso/,/Active Location = switch 1/,/Standby Location = switch 2/,/STANDBY HOT/])assert.match(red,re);
 assert.match(show(b,'z','show redundancy states',rt),/my state = 8  -STANDBY HOT\n\s+peer state = 13 -ACTIVE/);
 assert.match(show(b,'a','show stackwise-virtual',rt),/1\s+1\s+HundredGigE1\/0\/49\n\s+HundredGigE1\/0\/50\n2\s+1\s+HundredGigE2\/0\/49/);
 assert.match(show(b,'a','show stackwise-virtual link',rt),/HundredGigE1\/0\/49\s+U\s+R/);assert.match(show(b,'a','show stackwise-virtual dual-active-detection',rt),/TwentyFiveGigE1\/0\/48\s+up[\s\S]*TwentyFiveGigE2\/0\/48\s+up[\s\S]*Recovery mode excluded interfaces: TwentyFiveGigE1\/0\/1/);
 // lose both SVL links: fast-hello DAD puts the standby (switch 2) into recovery mode
 b={...b,cables:b.cables.filter(x=>!(['Fo45','Fo46'].includes(x.a.port)&&x.a.device!==x.b.device&&[x.a.device,x.b.device].every(id=>id==='a'||id==='z')))};
 const rz=show(b,'z','show redundancy',rt);assert.match(rz,/Hardware Mode = Simplex/);assert.match(rz,/Switch is in recovery mode/);
 assert.match(show(b,'z','show stackwise-virtual dual-active-detection',rt),/RECOVERY MODE/);assert.match(show(b,'a','show switch',rt),/ 2\s+Member\s+\S+\s+1\s+V02\s+Removed/);
 b={...b,cables:b.cables.filter(x=>!(x.a.port==='Fo2'&&x.b.port==='Fo2'))};assert.match(show(b,'a','show redundancy',rt),/Dual-active condition/);
});

test('v30: both chassis as switch 1 never form a pair (switch number conflict)',()=>{
 const rt=newRt();let b=board([dev('switch','a','A','c9500-48y4c'),dev('switch','z','Z','c9500-48y4c')]);for(const p of ['Hu1/0/49','Hu1/0/50'])b=link(b,'a',p,'z',p);
 for(const id of ['a','z'])b=cli(b,id,['configure terminal','stackwise-virtual','domain 5','exit','interface range Hu1/0/49-50','stackwise-virtual link 1','end','write memory','reload','',''],rt).b;
 assert.match(show(b,'a','show switch',rt),/switch number conflict/);assert.match(show(b,'a','show redundancy',rt),/Hardware Mode = Simplex/);
});

test('reload replays startup-config: unsaved changes are lost (IOS, NX-OS, EOS, AOS-CX), saved ones survive, a never-touched device keeps its deployed config, erase → factory defaults',async()=>{
 const {consoleBanner}=await import('../src/manage.ts');
 const rt=newRt();let b=board([dev('switch','c','CAT','c9300-48p'),dev('switch','n','N9K','nexus-93180yc-fx3'),dev('switch','e','EOS','arista-7050cx3-32s'),dev('switch','a','CX','cx-8325-jl625a')]);
 b=cli(b,'c',['configure terminal','vlan 10','name USERS','end','write memory'],rt).b;
 let r=cli(b,'c',['configure terminal','vlan 20','name TEMP','hostname EDGE-1','end','reload','no',''],rt);b=r.b;assert.match(r.out,/Save\? \[yes\/no\]:/);assert.match(r.out,/unsaved running-config changes were discarded; booted from startup-config/);
 let d=b.devices[0];assert.equal(N(d).vlans['10'],'USERS');assert.equal(N(d).vlans['20'],undefined,'unsaved VLAN lost');assert.equal(d.name,'CAT','hostname back to the saved one');
 r=cli(b,'c',['configure terminal','vlan 30','end','reload','yes',''],rt);b=r.b;assert.match(r.out,/Building configuration/);assert.ok(N(b.devices[0]).vlans['30']!==undefined||'30' in (N(b.devices[0]).vlans??{}),'saved at the prompt → kept');
 // NX-OS
 b=cli(b,'n',['configure terminal','feature interface-vlan','vlan 40','end'],rt).b;r=cli(b,'n',['reload','y'],rt);b=r.b;assert.match(r.out,/!!!WARNING! there is unsaved configuration!!!\nThis command will reboot the system\. \(y\/n\)\?  \[n\]/);assert.equal(N(b.devices[1]).vlans?.['40'],undefined);
 // EOS: save survives
 b=cli(b,'e',['enable','configure terminal','vlan 50','end','write memory','reload',''],rt).b;assert.ok('50' in (N(b.devices[2]).vlans??{}));
 // AOS-CX boot system
 b=cli(b,'a',['configure terminal','vlan 60','end'],rt).b;r=cli(b,'a',['boot system','n','y'],rt);b=r.b;assert.match(r.out,/Do you want to save the current configuration \(y\/n\)\?[\s\S]*Continue \(y\/n\)\?[\s\S]*Booting primary software image/);assert.equal(N(b.devices[3]).vlans?.['60'],undefined);
 // a deployed (never CLI-edited) device boots with the config it has
 {let p=board([dev('switch','p','DEPLOYED','c9300-48p')]);p={...p,devices:p.devices.map(x=>({...x,net:{vlans:{'70':'CAMERAS'}}}))} as typeof p;p=cli(p,'p',['reload',''],rt).b;assert.equal(N(p.devices[0]).vlans['70'],'CAMERAS');}
 // erase startup-config → factory defaults → setup dialog on the console
 r=cli(b,'c',['erase startup-config','','reload','no',''],rt);b=r.b;assert.match(r.out,/factory defaults/);assert.equal(N(b.devices[0]).vlans,undefined);assert.match(consoleBanner(b.devices[0]),/Press RETURN to get started!/);
});

test('hostnames: prompt / running-config / CDP+LLDP use a valid hostname (net.hostname, else the sanitised display name)',async()=>{
 const {toHostname}=await import('../src/cli/common.ts');const {cliPrompt}=await import('../src/manage.ts');
 assert.equal(toHostname('Leaf-1 · Nexus'),'Leaf-1');assert.equal(toHostname('Core Switch 2'),'Core-Switch-2');assert.equal(toHostname('Büro_AP (3rd floor)'),'Buro-AP-3rd-floor');assert.equal(toHostname('x'.repeat(80)).length,63);
 const rt=newRt();let b=board([dev('switch','n','Leaf-1 · Nexus','nexus-93180yc-fx3'),dev('switch','c','Access 1 · C9300','c9300-48p')]);b=link(b,'n','Eth1/1','c','Gi1/0/1');
 assert.equal(cliPrompt(b.devices[0],{mode:'exec',port:''} as never),'Leaf-1#');assert.match(runningConfig(b.devices[0]),/^hostname Leaf-1$/m);
 assert.match(show(b,'c','show cdp neighbors',rt),/^Leaf-1\s/m);assert.match(show(b,'c','show lldp neighbors',rt),/^Leaf-1\s/m);
 assert.match(cli(b,'c',['configure terminal','hostname bad_name'],rt).out,/illegal characters/);
 b=cli(b,'c',['configure terminal','hostname ACC-01','end'],rt).b;assert.equal(N(b.devices[1]).hostname,'ACC-01');assert.equal(cliPrompt(b.devices[1],{mode:'exec',port:''} as never),'ACC-01#');
});
