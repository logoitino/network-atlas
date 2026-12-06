/* v28 vendor CLIs: AOS-CX, access points, controller/web-managed gear, FHRP variants, IOS config rendering,
   Linux bonding / VLAN sub-interfaces / static routes. */
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {dev,board,link,cli,host,show,newRt} from './enterprise-kit.ts';
import {hasCli,cliAccess,runLiveCli,consoleStartCli,cliPrompt} from '../src/manage.ts';

test('AOS-CX: switch# prompt, VLANs, access/trunk, routed SVI, OSPF, users, write memory, show output',()=>{
 const rt=newRt();let b=board([dev('switch','cx','CX1','cx6100-48g'),dev('workstation','pc','PC1','optiplex-7010t'),dev('router','r','R1','c8300-2n2s-4t2x')]);
 b=link(b,'pc','Ethernet','cx','1/1/1');b=link(b,'r','Gi0/0/1','cx','1/1/2');
 const d0=b.devices[0];assert.equal(cliPrompt(d0,consoleStartCli(d0)),'switch#'.replace('switch','CX1'));
 const r=cli(b,'cx',['configure terminal','hostname CX1','vlan 10','name USERS','exit','vlan 20','name SERVERS','exit',
  'interface 1/1/1','no shutdown','vlan access 10','exit','interface 1/1/2','no shutdown','vlan trunk native 1','vlan trunk allowed 10,20','exit',
  'interface vlan 10','ip address 10.0.10.1/24','ip ospf 1 area 0.0.0.0','exit','interface vlan 20','ip address 10.0.20.1/24','exit',
  'router ospf 1','router-id 1.1.1.1','area 0.0.0.0','passive-interface vlan 10','exit','ip route 0.0.0.0/0 10.0.20.254','ssh server vrf default',
  'user admin group administrators password plaintext Aruba-123','ntp server 10.0.20.10 iburst','logging 10.0.20.10','end','write memory'],rt);b=r.b;
 assert.deepEqual(r.errors,[]);assert.match(r.out,/CX1\(config-vlan-10\)#/);assert.match(r.out,/CX1\(config-if-vlan\)#/);assert.match(r.out,/Copying configuration: \[Success\]/);
 const cx=b.devices[0];assert.deepEqual(cx.portProfiles?.Cu1,{mode:'access',vlan:10});assert.equal(cx.net?.ipRouting,true);
 const run=show(b,'cx','show running-config',rt);assert.match(run,/interface 1\/1\/1\n    no shutdown\n    vlan access 10/);assert.match(run,/interface vlan 10\n    ip address 10\.0\.10\.1\/24\n    ip ospf 1 area 0\.0\.0\.0/);assert.match(run,/user admin group administrators password ciphertext/);
 const vl=show(b,'cx','show vlan',rt);assert.match(vl,/10\s+USERS\s+up/);assert.doesNotMatch(vl,/100[2-5]/);
 assert.match(show(b,'cx','show interface brief',rt),/1\/1\/1\s+10\s+access/);
 assert.match(show(b,'cx','show running-config interface vlan 10',rt),/^interface vlan 10\n    ip address 10\.0\.10\.1\/24/);
 const pc=host(b,'pc',['netsh interface ip set address "Ethernet" static 10.0.10.11 255.255.255.0 10.0.10.1'],rt);b=pc.b;
 rt.ping(b,'pc','10.0.10.1',{count:1});assert.ok(rt.ping(b,'pc','10.0.10.1').ok,'PC → AOS-CX SVI');
 assert.match(show(b,'cx','show ip route',rt),/10\.0\.10\.0\/24\s+-\s+vlan10/);
 assert.match(cli(b,'cx',['configure terminal','interface 1/1/3','ip address 10.9.9.1/24'],rt).out,/not a routed port/);
 assert.match(cli(b,'cx',['configure terminal','switchport mode access'],rt).out,/Invalid input|Tip: on AOS-CX use `vlan access/);
});

test('access points: Cisco (capwap + WLANs), Aruba Instant (ssid-profile), FortiAP (cfg), UniFi (set-inform) — SSIDs land in net.ssids',()=>{
 const rt=newRt();let b=board([dev('ap','c','AP1','cw9166i'),dev('ap','a','AP2','ap-635'),dev('ap','f','AP3','fap-231f'),dev('ap','u','AP4','u6-pro')]);
 assert.equal(cliPrompt(b.devices[0],consoleStartCli(b.devices[0])),'AP1>');
 let r=cli(b,'c',['enable','capwap ap hostname AP-LOBBY','capwap ap ip address 10.0.99.20 255.255.255.0','capwap ap ip default-gateway 10.0.99.1','config wlan create 1 CORP CORP-WIFI','config wlan interface 1 10','config wlan security wpa akm psk set-key ascii Corp-Pass-1 1','config wlan enable 1','config wlan create 2 GUEST Guest'],rt);b=r.b;
 assert.deepEqual(r.errors,[]);let d=b.devices[0];assert.equal(d.name,'AP-LOBBY');assert.deepEqual(d.net?.ssids,[{name:'CORP-WIFI',vlan:10,security:'wpa2',psk:'Corp-Pass-1'}]);assert.equal(d.net?.host?.ip,'10.0.99.20');
 assert.match(show(b,'c','show wlan summary',rt),/1\s+CORP \/ CORP-WIFI\s+Enabled\s+vlan10[\s\S]*2\s+GUEST \/ Guest\s+Disabled/);
 assert.match(show(b,'c','show ip interface brief',rt),/wired0\s+10\.0\.99\.20\s+manual/);assert.match(show(b,'c','show version',rt),/Cisco AP Software/);
 r=cli(b,'a',['configure terminal','hostname AP-2F','ip-address 10.0.99.21 255.255.255.0 10.0.99.1 10.0.99.10','wlan ssid-profile STAFF','essid STAFF','vlan 20','opmode wpa3-sae-aes','wpa-passphrase Staff-Pass-9','enable','exit','end','commit apply'],rt);b=r.b;
 assert.deepEqual(r.errors,[]);d=b.devices[1];assert.equal(d.name,'AP-2F');assert.deepEqual(d.net?.ssids,[{name:'STAFF',vlan:20,security:'wpa3',psk:'Staff-Pass-9'}]);assert.match(show(b,'a','show network',rt),/STAFF\s+STAFF/);
 r=cli(b,'f',['cfg -a ADDR_MODE=STATIC','cfg -a AP_IPADDR=10.0.99.22','cfg -a AP_NETMASK=255.255.255.0','cfg -a IPGW=10.0.99.1','cfg -a AC_IPADDR_1=10.0.99.1','cfg -c'],rt);b=r.b;
 assert.deepEqual(r.errors,[]);assert.match(show(b,'f','cfg -s',rt),/ADDR_MODE:=STATIC\nAP_IPADDR:=10\.0\.99\.22/);assert.match(show(b,'f','get system status',rt),/Managed by: FortiGate 10\.0\.99\.1/);
 assert.match(show(b,'u','info',rt),/Status:\s+Not Adopted/);r=cli(b,'u',['set-inform http://10.0.99.5:8080/inform'],rt);b=r.b;assert.match(show(b,'u','info',rt),/Connected \(http:\/\/10\.0\.99\.5:8080\/inform\)/);
 assert.match(show(b,'u','configure terminal',rt),/controller-managed/);
});

test('hasCli / cliAccess and consumer, cloud-managed and ONT gear',()=>{
 const b=board([dev('router','ont','ONT','nokia-g-010g-p'),dev('router','ax','HOME','archer-ax55'),dev('switch','ms','MS1','ms120-48lp'),dev('router','udm','UDM','udm-pro'),dev('switch','c9','SW','c9300-48p'),dev('workstation','pc','PC','optiplex-7010t'),dev('patch','pp','PP','cch-01u')]);
 const acc=Object.fromEntries(b.devices.map(d=>[d.id,cliAccess(d)]));
 assert.deepEqual(acc,{ont:'none',ax:'webui',ms:'controller',udm:'controller',c9:'cli',pc:'shell',pp:'none'});
 assert.equal(hasCli(b.devices[0]),false);assert.equal(hasCli(b.devices[1]),true);
 assert.match(runLiveCli(b,'ont',{mode:'exec',port:''},'show version').output,/no user CLI/);
 assert.match(runLiveCli(b,'ax',{mode:'exec',port:''},'status').output,/managed through its web interface/);
 assert.match(runLiveCli(b,'ms',{mode:'exec',port:''},'conf t').output,/cloud-managed from the Meraki dashboard/);
 assert.match(runLiveCli(b,'udm',{mode:'exec',port:''},'info').output,/Model:\s+UDM-PRO/);
});

test('FHRP variants: NX-OS hsrp sub-mode, EOS vrrp, IOS vrrp — one standby model, vendor-native config and shows',()=>{
 const rt=newRt();let b=board([dev('switch','nx','NX1','nexus-93180yc-fx3'),dev('switch','eos','A1','arista-7368x4'),dev('router','r','R1','c8300-2n2s-4t2x')]);
 let r=cli(b,'nx',['configure terminal','feature interface-vlan','vlan 10','interface vlan 10','ip address 10.0.10.2/24','hsrp 10'],rt);assert.match(r.out,/feature hsrp|Invalid|not enabled/i);
 r=cli(b,'nx',['configure terminal','feature interface-vlan','feature hsrp','vlan 10','exit','interface vlan 10','ip address 10.0.10.2/24','no shutdown','hsrp 10','ip 10.0.10.1','priority 120','preempt','exit','exit'],rt);b=r.b;
 assert.deepEqual(r.errors,[]);assert.match(r.out,/NX1\(config-if-hsrp\)#/);assert.deepEqual(b.devices[0].net?.svis?.['10']?.standby,{'10':{ip:'10.0.10.1',priority:120,preempt:true}});
 assert.match(show(b,'nx','show running-config',rt),/interface vlan10[\s\S]*  hsrp 10\n    priority 120\n    preempt\n    ip 10\.0\.10\.1/);
 assert.match(show(b,'nx','show hsrp brief',rt),/Vlan10\s+10\s+120\s+P Active/);
 r=cli(b,'eos',['enable','configure terminal','ip routing','vlan 20','exit','interface vlan 20','ip address 10.0.20.2/24','vrrp 20 ipv4 10.0.20.1','vrrp 20 priority-level 110','end'],rt);b=r.b;
 assert.deepEqual(r.errors,[]);assert.match(show(b,'eos','show running-config',rt),/interface Vlan20\n ip address 10\.0\.20\.2\/24\n vrrp 20 ipv4 10\.0\.20\.1\n vrrp 20 priority-level 110/);assert.match(show(b,'eos','show vrrp brief',rt),/20\s+3\s+110[\s\S]*10\.0\.20\.1/);
 r=cli(b,'r',['configure terminal','interface Gi0/0/1','ip address 10.0.30.2 255.255.255.0','vrrp 30 ip 10.0.30.1','vrrp 30 priority 105','end'],rt);b=r.b;
 assert.deepEqual(r.errors,[]);assert.match(show(b,'r','show running-config',rt),/ vrrp 30 ip 10\.0\.30\.1\n vrrp 30 priority 105/);
 assert.match(cli(b,'r',['configure terminal','interface Gi0/0/1','vrrp 30 ipv4 10.0.30.1'],rt).out,/Invalid input/);
});

test('IOS running-config renders NAT, ACLs, access-groups, DHCP exclusions; passive-interface default; show power inline <if>; Junos show interfaces brief',()=>{
 const rt=newRt();let b=board([dev('router','r','R1','c8300-2n2s-4t2x'),dev('switch','s','S1','c9300-48p'),dev('switch','j','J1','ex4300-48p')]);
 let r=cli(b,'r',['configure terminal','access-list 1 permit 192.168.1.0 0.0.0.255','ip access-list extended WEB','permit tcp any host 10.0.0.5 eq 80','deny ip any any log','exit',
  'interface Gi0/0/0','ip address 203.0.113.2 255.255.255.252','ip nat outside','ip access-group WEB in','interface Gi0/0/1','ip address 192.168.1.1 255.255.255.0','ip nat inside','exit',
  'ip nat inside source list 1 interface Gi0/0/0 overload','ip nat pool PUB 203.0.113.10 203.0.113.20 netmask 255.255.255.0','ip nat inside source static 192.168.1.10 203.0.113.5','ip dhcp excluded-address 192.168.1.1 192.168.1.9',
  'router ospf 1','network 192.168.1.0 0.0.0.255 area 0','passive-interface default','no passive-interface Gi0/0/1','end'],rt);b=r.b;
 assert.deepEqual(r.errors,[]);const run=show(b,'r','show running-config',rt);
 for(const re of [/interface GigabitEthernet0\/0\/0\n ip address 203\.0\.113\.2 255\.255\.255\.252\n ip nat outside\n ip access-group WEB in/,/ip nat inside source list 1 interface GigabitEthernet0\/0\/0 overload/,/ip nat inside source static 192\.168\.1\.10 203\.0\.113\.5/,/ip nat pool PUB 203\.0\.113\.10 203\.0\.113\.20 netmask 255\.255\.255\.0/,/ip access-list extended WEB\n permit tcp any host 10\.0\.0\.5 eq www\n deny ip any any log/,/access-list 1 permit 192\.168\.1\.0 0\.0\.0\.255/,/ip dhcp excluded-address 192\.168\.1\.1 192\.168\.1\.9/,/ passive-interface default\n no passive-interface GigabitEthernet0\/0\/1/])assert.match(run,re);
 assert.match(show(b,'r','show running-config | section access-list',rt),/ip access-list extended WEB[\s\S]*access-list 1 permit/);
 assert.equal(show(b,'r','show running-config | include nat inside source',rt).split('\n').length,2);
 r=cli(b,'s',['configure terminal','ip routing','vlan 10','interface vlan 10','ip address 10.0.10.1 255.255.255.0','router ospf 1','passive-interface vlan 10','end'],rt);b=r.b;assert.deepEqual(r.errors,[]);
 assert.match(show(b,'s','show running-config interface vlan 10',rt),/interface Vlan10\n ip address 10\.0\.10\.1 255\.255\.255\.0/);assert.match(show(b,'s','show running-config',rt),/ passive-interface Vlan10/);
 assert.match(show(b,'s','show power inline Gi1/0/1',rt),/Gi1\/0\/1\s+auto\s+off\s+0\.0/);assert.match(show(b,'s','show power inline',rt),/Gi1\/0\/48/);
 assert.match(show(b,'j','show interfaces brief',rt),/Physical interface: ge-0\/0\/0, Enabled, Physical link is Down/);
});

test('Linux: bonding (active-backup failover), 802.1Q sub-interface, static routes — reflected in ip a / ip route and in forwarding',()=>{
 const rt=newRt();let b=board([dev('server','h','H1','r660'),dev('switch','s1','S1','c9300-48p'),dev('switch','s2','S2','c9300-48p'),dev('router','r','R1','c8300-2n2s-4t2x')]);
 b=link(b,'h','eno1','s1','Gi1/0/1');b=link(b,'h','eno2','s2','Gi1/0/1');b=link(b,'s1','Gi1/0/48','s2','Gi1/0/48');b=link(b,'r','Gi0/0/0','s1','Gi1/0/47');
 const sw=(id:string)=>cli(b,id,['configure terminal','vlan 10','vlan 20','interface range Gi1/0/1,Gi1/0/47-48','switchport mode trunk','switchport trunk native vlan 10','switchport trunk allowed vlan 10,20','end'],rt);
 let r=sw('s1');b=r.b;assert.deepEqual(r.errors,[]);r=sw('s2');b=r.b;
 r=cli(b,'r',['configure terminal','interface Gi0/0/0','ip address 10.0.10.1 255.255.255.0','no shutdown','interface Gi0/0/0.20','encapsulation dot1Q 20','ip address 10.0.20.1 255.255.255.0','interface Loopback1','ip address 172.16.1.1 255.255.255.255','end'],rt);b=r.b;assert.deepEqual(r.errors,[]);
 const h=host(b,'h',['ip link add bond0 type bond mode active-backup','ip link set eno1 master bond0','ip link set eno2 master bond0','ip addr add 10.0.10.50/24 dev bond0','ip route add default via 10.0.10.1',
  'ip link add link bond0 name bond0.20 type vlan id 20','ip addr add 10.0.20.50/24 dev bond0.20','ip route add 172.16.0.0/16 via 10.0.20.1'],rt);b=h.b;
 assert.deepEqual(h.errors,[]);
 const ipa=host(b,'h',['ip a'],rt).out;assert.match(ipa,/eno1: <[^>]*> mtu 1500 qdisc mq master bond0/);assert.match(ipa,/bond0: <BROADCAST,MULTICAST,MASTER,UP,LOWER_UP>[\s\S]*inet 10\.0\.10\.50\/24/);assert.match(ipa,/bond0\.20@bond0:[\s\S]*inet 10\.0\.20\.50\/24/);
 const ipr=host(b,'h',['ip route'],rt).out;assert.match(ipr,/default via 10\.0\.10\.1 dev bond0/);assert.match(ipr,/172\.16\.0\.0\/16 via 10\.0\.20\.1 dev bond0\.20/);assert.match(ipr,/10\.0\.20\.0\/24 dev bond0\.20 proto kernel/);
 assert.match(host(b,'h',['cat /proc/net/bonding/bond0'],rt).out,/Currently Active Slave: eno1/);
 const ping=(ip:string)=>{rt.ping(b,'h',ip,{count:1});return rt.ping(b,'h',ip).ok;};
 assert.ok(ping('10.0.10.1'),'bond0 → gateway (native VLAN 10)');assert.ok(ping('10.0.20.1'),'bond0.20 → VLAN 20 gateway (tagged)');assert.ok(ping('172.16.1.1'),'static route via VLAN 20');
 // pull eno1's cable: the backup member takes over
 b={...b,cables:b.cables.filter(c=>!(c.a.device==='h'&&c.a.port===b.devices[0].net!.hostExtra!.bond!.members[0])&&!(c.b.device==='h'&&c.b.port===b.devices[0].net!.hostExtra!.bond!.members[0]))};
 assert.match(host(b,'h',['cat /proc/net/bonding/bond0'],rt).out,/Currently Active Slave: eno2/);assert.ok(ping('10.0.10.1'),'after eno1 failure: traffic via eno2');
 assert.match(host(b,'h',['echo hello world'],rt).out,/^hello world/);
});
