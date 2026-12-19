/* CONFIG MATRIX: every appliance model gets the same baseline through its own CLI flavour, and the
   result is checked in the device configuration and the vendor's own show output.
   Cells: ✓ works · – unsupported by design (not a capability of that platform/role in the lab) · ✗ bug */
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {applianceModels} from '../src/references.ts';
import {make,ports,type Device,type Kind} from '../src/board.ts';
import {flavorOf,cliName} from '../src/cli/common.ts';
import {board,cli,host,show,newRt} from './enterprise-kit.ts';

const FEATURES=['hostname','mgmt','vlan','access','trunk','l3','static','ssh','ntp','syslog','snmp','save'] as const;
type F=typeof FEATURES[number];type Cell='✓'|'–'|'✗';
type Plan={lines:string[];host?:boolean;checks:Partial<Record<F,(d:Device,run:string)=>boolean>>;byDesign:F[]};

const has=(re:RegExp)=>(_d:Device,run:string)=>re.test(run);
function plan(d:Device):Plan{
 const f=flavorOf(d),ps=ports(d),nmx=(p?:string)=>p?cliName(d,p):'',p1=nmx(ps[0]),p2=nmx(ps[1]??ps[0]),p3=nmx(ps[2]??ps[1]??ps[0]);
 const n=(x:Device)=>x.net??{};
 const common={hostname:(x:Device)=>x.name==='MX1',ntp:(x:Device)=>!!n(x).services?.ntp?.servers?.includes('10.99.0.10'),syslog:(x:Device)=>!!n(x).services?.syslog?.hosts?.includes('10.99.0.10'),snmp:(x:Device)=>!!n(x).services?.snmp?.communities?.some(c=>c.name==='MXRO'),ssh:(x:Device)=>!!n(x).users?.some(u=>u.name==='netops')&&!!n(x).services?.ssh?.enabled};
 const l2=d.kind==='switch';
 if(f==='ios'||f==='eos'||f==='nxos'||f==='ftd'){
  const nx=f==='nxos',eos=f==='eos';
  const lines=[...(eos?['enable']:[]),'configure terminal','hostname MX1',...(nx?['feature interface-vlan','feature ssh']:[]),
   ...(l2?[...(nx||eos?[]:['vlan 99','name MGMT','exit']),'interface vlan 99',nx||eos?'ip address 10.99.0.2/24':'ip address 10.99.0.2 255.255.255.0','no shutdown','exit',...(nx||eos?['ip route 0.0.0.0/0 10.99.0.1']:['ip default-gateway 10.99.0.1'])]
       :[`interface ${p1}`,'ip address 10.99.0.2 255.255.255.0','no shutdown','exit']),
   ...(l2?['vlan 10','name USERS','exit',`interface ${p2}`,'switchport mode access','switchport access vlan 10','exit',`interface ${p3}`,'switchport mode trunk','switchport trunk allowed vlan 10,99','exit']
       :[`interface ${p2}.10`,'encapsulation dot1Q 10','ip address 10.10.0.1 255.255.255.0','exit']),
   ...(l2?[...(nx?[]:['ip routing']),'interface vlan 10',nx||eos?'ip address 10.10.0.1/24':'ip address 10.10.0.1 255.255.255.0','no shutdown','exit']:[`interface ${p3}`,'ip address 10.20.0.1 255.255.255.0','no shutdown','exit']),
   nx||eos?'ip route 10.50.0.0/16 10.99.0.1':'ip route 10.50.0.0 255.255.0.0 10.99.0.1',
   ...(nx?['username netops password N3tops! role network-admin','ssh key rsa 2048','ntp server 10.99.0.10 use-vrf default','logging server 10.99.0.10','snmp-server community MXRO group network-operator']
     :eos?['username netops privilege 15 secret N3tops!','management ssh','exit','ntp server 10.99.0.10','logging host 10.99.0.10','snmp-server community MXRO ro']
     :['ip domain-name lab.example','crypto key generate rsa modulus 2048','ip ssh version 2','username netops privilege 15 secret N3tops!','line vty 0 15','transport input ssh','login local','exit','ntp server 10.99.0.10','logging host 10.99.0.10','snmp-server community MXRO RO']),
   'end',nx?'copy running-config startup-config':'write memory'];
  return {lines,byDesign:l2?[]:['vlan','access'],checks:{...common,
   mgmt:x=>l2?n(x).svis?.['99']?.ip==='10.99.0.2'&&(n(x).defaultGateway==='10.99.0.1'||!!n(x).routes?.some(r=>r.prefix==='0.0.0.0')):Object.values(n(x).ifaces??{}).some(i=>i.ip==='10.99.0.2'),
   vlan:x=>n(x).vlans?.['10']==='USERS',access:x=>JSON.stringify(x.portProfiles?.[ps[1]])===JSON.stringify({mode:'access',vlan:10}),
   trunk:x=>l2?x.portProfiles?.[ps[2]]?.mode==='trunk':Object.values(n(x).ifaces??{}).some(i=>i.sub?.['10']?.vlan===10),
   l3:x=>l2?n(x).svis?.['10']?.ip==='10.10.0.1':Object.values(n(x).ifaces??{}).some(i=>i.ip==='10.20.0.1'),
   static:x=>!!n(x).routes?.some(r=>r.prefix==='10.50.0.0'&&r.mask==='255.255.0.0'),
   save:x=>!!n(x).saved&&!!n(x).startup}};
 }
 if(f==='junos'){
  const lines=['configure','set system host-name MX1','set system services ssh','set system login user netops class super-user authentication plain-text-password-value N3tops!','set system ntp server 10.99.0.10','set system syslog host 10.99.0.10 any notice','set snmp community MXRO authorization read-only',
   ...(l2?['set vlans MGMT vlan-id 99','set vlans MGMT l3-interface irb.99','set interfaces irb unit 99 family inet address 10.99.0.2/24','set vlans USERS vlan-id 10','set vlans USERS l3-interface irb.10','set interfaces irb unit 10 family inet address 10.10.0.1/24',
     `set interfaces ${p2} unit 0 family ethernet-switching interface-mode access`,`set interfaces ${p2} unit 0 family ethernet-switching vlan members USERS`,`set interfaces ${p3} unit 0 family ethernet-switching interface-mode trunk`,`set interfaces ${p3} unit 0 family ethernet-switching vlan members USERS`,`set interfaces ${p3} unit 0 family ethernet-switching vlan members MGMT`]
    :[`set interfaces ${p1} unit 0 family inet address 10.99.0.2/24`,`set interfaces ${p2} unit 10 vlan-id 10`,`set interfaces ${p2} unit 10 family inet address 10.10.0.1/24`,`set interfaces ${p3} unit 0 family inet address 10.20.0.1/24`]),
   'set routing-options static route 0.0.0.0/0 next-hop 10.99.0.1','set routing-options static route 10.50.0.0/16 next-hop 10.99.0.1','commit and-quit'];
  return {lines,byDesign:l2?[]:['vlan','access'],checks:{...common,ssh:x=>!!n(x).users?.some(u=>u.name==='netops')&&!!n(x).services?.ssh?.enabled,
   mgmt:x=>(l2?n(x).svis?.['99']?.ip==='10.99.0.2':Object.values(n(x).ifaces??{}).some(i=>i.ip==='10.99.0.2'))&&!!n(x).routes?.some(r=>r.prefix==='0.0.0.0'),
   vlan:x=>n(x).vlans?.['10']==='USERS',access:x=>JSON.stringify(x.portProfiles?.[ps[1]])===JSON.stringify({mode:'access',vlan:10}),
   trunk:x=>l2?x.portProfiles?.[ps[2]]?.mode==='trunk':Object.values(n(x).ifaces??{}).some(i=>i.sub?.['10']?.vlan===10),
   l3:x=>l2?n(x).svis?.['10']?.ip==='10.10.0.1':Object.values(n(x).ifaces??{}).some(i=>i.ip==='10.20.0.1'),
   static:x=>!!n(x).routes?.some(r=>r.prefix==='10.50.0.0'),save:x=>((x.net??{}) as {junosCommits?:unknown[]}).junosCommits!==undefined}};
 }
 if(f==='nvue'){const s1=p2,s2=p3;
  return {lines:['nv set system hostname MX1',`nv set interface ${s1} ip address 10.99.0.2/24`,'nv set vrf default router static 0.0.0.0/0 via 10.99.0.1','nv set bridge domain br_default vlan 10',`nv set interface ${p1} bridge domain br_default access 10`,`nv set interface ${s2} ip address 10.20.0.1/24`,'nv set vrf default router static 10.50.0.0/16 via 10.99.0.1',
   'nv set system aaa user netops password N3tops!','nv set system aaa user netops role system-admin','nv set service ssh','nv set service ntp mgmt server 10.99.0.10','nv set service syslog mgmt server 10.99.0.10','nv set service snmp-server readonly-community MXRO access any','nv config apply -y','nv config save'],
   byDesign:['trunk'],checks:{...common,hostname:x=>x.name==='MX1',mgmt:x=>Object.values(n(x).ifaces??{}).some(i=>i.ip==='10.99.0.2')&&!!n(x).routes?.some(r=>r.prefix==='0.0.0.0'),vlan:x=>Boolean(n(x).vlans?.['10']),access:x=>JSON.stringify(x.portProfiles?.[ps[0]])===JSON.stringify({mode:'access',vlan:10}),
    l3:x=>Object.values(n(x).ifaces??{}).some(i=>i.ip==='10.20.0.1'),static:x=>!!n(x).routes?.some(r=>r.prefix==='10.50.0.0'),save:x=>!!n(x).saved}};}
 if(f==='nvos')return {lines:['nv show system'],byDesign:[...FEATURES],checks:{}};
 if(f==='sonic'){
  return {lines:['sudo config hostname MX1',`sudo config interface ip add eth0 10.99.0.2/24 10.99.0.1`,'sudo config vlan add 10',`sudo config vlan member add -u 10 ${p2}`,`sudo config vlan member add 10 ${p3}`,
   `sudo config interface ip add Vlan10 10.10.0.1/24`,`sudo config interface ip add ${p1} 10.20.0.1/24`,'sudo config route add prefix 10.50.0.0/16 nexthop 10.99.0.1',
   'sudo systemctl enable ssh','sudo useradd -m -G sudo,docker -s /bin/bash netops','sudo config ntp add 10.99.0.10','sudo config syslog add 10.99.0.10','sudo config snmp community add MXRO ro','sudo config save -y'],
   byDesign:[],checks:{...common,hostname:common.hostname,mgmt:x=>Boolean((n(x) as {mgmt?:{ip?:string}}).mgmt?.ip==='10.99.0.2'),vlan:x=>Boolean(n(x).vlans?.['10']),
    access:x=>JSON.stringify(x.portProfiles?.[ps[1]])===JSON.stringify({mode:'access',vlan:10}),trunk:x=>x.portProfiles?.[ps[2]]?.mode==='trunk',
    l3:x=>n(x).svis?.['10']?.ip==='10.10.0.1'||Object.values(n(x).ifaces??{}).some(i=>i.ip==='10.20.0.1'),static:x=>!!n(x).routes?.some(r=>r.prefix==='10.50.0.0'),save:x=>!!n(x).saved}};
 }
 if(f==='iosxr'){
  return {lines:['configure','hostname MX1',`interface ${p1}`,'ipv4 address 10.99.0.2 255.255.255.0','no shutdown','exit',`interface ${p2}`,'ipv4 address 10.20.0.1/24','no shutdown','exit',
   `interface ${p3}.10`,'encapsulation dot1q 10','ipv4 address 10.10.0.1 255.255.255.0','exit','router static','address-family ipv4 unicast','0.0.0.0/0 10.99.0.1','10.50.0.0/16 10.99.0.1','exit','exit',
   'ssh server v2','username netops secret N3tops!','ntp server 10.99.0.10','logging 10.99.0.10','snmp-server community MXRO RO','commit','end'],
   byDesign:['vlan','access'],checks:{...common,hostname:common.hostname,mgmt:x=>Object.values(n(x).ifaces??{}).some(i=>i.ip==='10.99.0.2')&&!!n(x).routes?.some(r=>r.prefix==='0.0.0.0'),
    trunk:x=>Object.values(n(x).ifaces??{}).some(i=>i.sub?.['10']?.ip==='10.10.0.1'),l3:x=>Object.values(n(x).ifaces??{}).some(i=>i.ip==='10.20.0.1'),static:x=>!!n(x).routes?.some(r=>r.prefix==='10.50.0.0'),save:x=>!!n(x).saved}};
 }
 if(f==='ciena'){
  const mk=String(d.modelKey??'');
  if(mk!=='ciena-8112')return {lines:[mk==='polatis-7000n'?'show system':mk==='ciena-rls'?'show system':'software show'],byDesign:[...FEATURES],checks:{}};
  return {lines:['config','system config hostname MX1','fds fd fd-vlan-10 mode vlan vlan-id 10 description "USERS"',`oc-if:interfaces interface ${p1} ipv4 addresses address 10.20.0.1 config ip 10.20.0.1 prefix-length 24`,
   'rib vrf default ipv4 10.50.0.0/16 next-hop 10.20.0.254','exit','configuration save'],
   byDesign:['mgmt','access','trunk','ssh','ntp','syslog','snmp'],checks:{hostname:common.hostname,vlan:x=>n(x).vlans?.['10']==='USERS',l3:x=>Object.values(n(x).ifaces??{}).some(i=>i.ip==='10.20.0.1'),static:x=>!!n(x).routes?.some(r=>r.prefix==='10.50.0.0'),save:x=>!!n(x).saved}};
 }
 if(f==='nodegrid'||f==='opengear'){
  return {lines:[f==='nodegrid'?'set /settings/system_preferences/ hostname=MX1':'ogcli update system/hostname hostname=\\"MX1\\"',...(f==='nodegrid'?['commit']:[])],byDesign:['mgmt','vlan','access','trunk','l3','static','ssh','ntp','syslog','snmp','save'],checks:{hostname:common.hostname}};
 }
 if(f==='f5'){
  return {lines:['tmsh create /net self SELF_EXT address 10.20.0.1/24 interface 1.1','tmsh create /net route lab network 10.50.0.0/16 gw 10.20.0.254','tmsh save /sys config'],byDesign:['hostname','mgmt','vlan','access','trunk','ssh','ntp','syslog','snmp'],checks:{l3:x=>Object.values(n(x).ifaces??{}).some(i=>i.ip==='10.20.0.1'),static:x=>!!n(x).routes?.some(r=>r.prefix==='10.50.0.0'),save:x=>!!n(x).saved}};
 }
 if(f==='ise'){
  return {lines:['configure terminal','hostname MX1','interface GigabitEthernet0','ip address 10.99.0.20 255.255.255.0','exit','ip default-gateway 10.99.0.1','ntp server 10.99.0.10','end','write memory'],byDesign:['vlan','access','trunk','l3','static','ssh','syslog','snmp'],checks:{hostname:common.hostname,mgmt:x=>n(x).host?.ip==='10.99.0.20'&&n(x).host?.gateway==='10.99.0.1',ntp:x=>!!n(x).services?.ntp?.servers?.includes('10.99.0.10'),save:x=>!!n(x).saved}};
 }
 if(f==='netcloud'){
  return {lines:['set config/system/system_id MX1','set config/lan/ip_address 10.20.0.1/24','set config/wan/primary 10.99.0.2/30 gw 10.99.0.1','save'],byDesign:['mgmt','vlan','access','trunk','static','ssh','ntp','syslog','snmp'],checks:{hostname:common.hostname,l3:x=>Object.values(n(x).ifaces??{}).some(i=>i.ip==='10.20.0.1'),save:x=>!!n(x).saved}};
 }
 if(f==='routeros'){
  return {lines:['/system identity set name=MX1','/ip address add address=10.20.0.1/24 interface=ether1','/ip route add dst-address=10.50.0.0/16 gateway=10.20.0.254'],byDesign:['mgmt','vlan','access','trunk','ssh','ntp','syslog','snmp','save'],checks:{hostname:common.hostname,l3:x=>Object.values(n(x).ifaces??{}).some(i=>i.ip==='10.20.0.1'),static:x=>!!n(x).routes?.some(r=>r.prefix==='10.50.0.0')}};
 }
 const svcChecks={...common};
 if(f==='aruba'){
  const lines=['configure terminal','hostname MX1','vlan 99','name MGMT','exit','interface vlan 99','ip address 10.99.0.2/24','exit','ip route 0.0.0.0/0 10.99.0.1',
   'vlan 10','name USERS','exit',`interface ${p2}`,'no shutdown','vlan access 10','exit',`interface ${p3}`,'no shutdown','vlan trunk native 1','vlan trunk allowed 10,99','exit',
   'interface vlan 10','ip address 10.10.0.1/24','exit','ip route 10.50.0.0/16 10.99.0.1','ssh server vrf default','user netops group administrators password plaintext N3tops!',
   'ntp server 10.99.0.10 iburst','ntp enable','logging 10.99.0.10','snmp-server community MXRO','end','write memory'];
  return {lines,byDesign:[],checks:{...svcChecks,mgmt:x=>n(x).svis?.['99']?.ip==='10.99.0.2'&&!!n(x).routes?.some(r=>r.prefix==='0.0.0.0'),vlan:x=>n(x).vlans?.['10']==='USERS',access:x=>JSON.stringify(x.portProfiles?.[ps[1]])===JSON.stringify({mode:'access',vlan:10}),
   trunk:x=>x.portProfiles?.[ps[2]]?.mode==='trunk',l3:x=>n(x).svis?.['10']?.ip==='10.10.0.1',static:x=>!!n(x).routes?.some(r=>r.prefix==='10.50.0.0'),save:x=>!!n(x).saved&&!!n(x).startup}};
 }
 if(f==='fortios'){const sw=d.kind==='switch';
  const lines=['config system global','set hostname MX1','end',
   ...(sw?['config switch vlan','edit 10','set description "USERS"','next','edit 99','set description "MGMT"','next','end','config system interface','edit "mgmt99"','set vlanid 99','set interface "internal"','set ip 10.99.0.2 255.255.255.0','set allowaccess ping https ssh','next','end',
     'config switch interface',`edit "${p2}"`,'set native-vlan 10','next',`edit "${p3}"`,'set native-vlan 1','set allowed-vlans 10 99','next','end']
    :['config system interface',`edit "${p1}"`,'set ip 10.99.0.2 255.255.255.0','set allowaccess ping https ssh','next','edit "vlan10"','set vdom "root"',`set interface "${p2}"`,'set vlanid 10','set ip 10.10.0.1 255.255.255.0','next',`edit "${p3}"`,'set ip 10.20.0.1 255.255.255.0','next','end']),
   'config router static','edit 1','set gateway 10.99.0.1','next','edit 2','set dst 10.50.0.0 255.255.0.0','set gateway 10.99.0.1','next','end',
   'config system admin','edit "netops"','set accprofile "super_admin"','set password N3tops!','next','end',
   'config system ntp','set ntpsync enable','set type custom','config ntpserver','edit 1','set server "10.99.0.10"','next','end','end',
   'config log syslogd setting','set status enable','set server "10.99.0.10"','end','config system snmp community','edit 1','set name "MXRO"','next','end'];
  return {lines,byDesign:sw?['l3']:['vlan','access'],checks:{...svcChecks,
   mgmt:x=>(sw?n(x).svis?.['99']?.ip==='10.99.0.2':Object.values(n(x).ifaces??{}).some(i=>i.ip==='10.99.0.2'))&&!!n(x).routes?.some(r=>r.prefix==='0.0.0.0'),
   vlan:x=>n(x).vlans?.['10']==='USERS',access:x=>JSON.stringify(x.portProfiles?.[ps[1]])===JSON.stringify({mode:'access',vlan:10}),
   trunk:x=>sw?x.portProfiles?.[ps[2]]?.mode==='trunk':Object.values(n(x).ifaces??{}).some(i=>i.sub?.['10']?.ip==='10.10.0.1'),l3:x=>Object.values(n(x).ifaces??{}).some(i=>i.ip==='10.20.0.1'),
   static:x=>!!n(x).routes?.some(r=>r.prefix==='10.50.0.0'),save:x=>!!n(x).saved}};
 }
 if(f==='panos'){
  const lines=['configure','set deviceconfig system hostname MX1','set network profiles interface-management-profile mgmt ping yes','set network profiles interface-management-profile mgmt ssh yes',
   `set network interface ethernet ${p1} layer3 ip 10.99.0.2/24`,`set network interface ethernet ${p1} layer3 interface-management-profile mgmt`,`set network interface ethernet ${p2} layer3 units ${p2}.10 tag 10`,`set network interface ethernet ${p2} layer3 units ${p2}.10 ip 10.10.0.1/24`,`set network interface ethernet ${p3} layer3 ip 10.20.0.1/24`,
   `set zone mgmt network layer3 ${p1}`,`set zone users network layer3 ${p2}.10`,`set zone servers network layer3 ${p3}`,
   'set network virtual-router default routing-table ip static-route default destination 0.0.0.0/0 nexthop ip-address 10.99.0.1','set network virtual-router default routing-table ip static-route lab destination 10.50.0.0/16 nexthop ip-address 10.99.0.1',
   'set mgt-config users netops password N3tops!','set mgt-config users netops permissions role-based superuser yes','set deviceconfig system ntp-servers primary-ntp-server ntp-server-address 10.99.0.10',
   'set shared log-settings syslog LAB server s1 server 10.99.0.10','set deviceconfig system snmp-setting access-setting version v2c snmp-community-string MXRO','commit'];
  return {lines,byDesign:['vlan','access'],checks:{...svcChecks,mgmt:x=>Object.values(n(x).ifaces??{}).some(i=>i.ip==='10.99.0.2')&&!!n(x).routes?.some(r=>r.prefix==='0.0.0.0'),
   trunk:x=>Object.values(n(x).ifaces??{}).some(i=>i.sub?.['10']?.ip==='10.10.0.1'),l3:x=>Object.values(n(x).ifaces??{}).some(i=>i.ip==='10.20.0.1'),static:x=>!!n(x).routes?.some(r=>r.prefix==='10.50.0.0'),save:x=>!!n(x).saved}};
 }
 if(f==='ap'){const m=String(d.modelKey);const style=/^ap-\d/.test(m)?'aruba':/^(u\d|u6|uap)/.test(m)?'unifi':/^fap/.test(m)?'forti':'cisco';
  const host=(x:Device)=>n(x).host?.ip==='10.99.0.40'&&n(x).host?.gateway==='10.99.0.1';const byDesign:F[]=['vlan','access','trunk','l3','static','ssh','ntp','syslog','snmp','save'];
  if(style==='unifi')return {lines:['info'],byDesign:[...FEATURES],checks:{}};
  if(style==='cisco')return {lines:['enable','capwap ap hostname MX1','capwap ap ip address 10.99.0.40 255.255.255.0','capwap ap ip default-gateway 10.99.0.1','config wlan create 1 CORP CORP','config wlan interface 1 10','config wlan security wpa akm psk set-key ascii Corp-Pass-123 1','config wlan enable 1'],byDesign,checks:{hostname:common.hostname,mgmt:host}};
  if(style==='aruba')return {lines:['configure terminal','hostname MX1','ip-address 10.99.0.40 255.255.255.0 10.99.0.1 10.99.0.10','wlan ssid-profile CORP','essid CORP','vlan 10','opmode wpa2-psk-aes','wpa-passphrase Corp-Pass-123','enable','exit','end','commit apply'],byDesign,checks:{hostname:common.hostname,mgmt:host}};
  return {lines:['cfg -a WTP_NAME=MX1','cfg -a ADDR_MODE=STATIC','cfg -a AP_IPADDR=10.99.0.40','cfg -a AP_NETMASK=255.255.255.0','cfg -a IPGW=10.99.0.1','cfg -c'],byDesign,checks:{hostname:common.hostname,mgmt:host}};
 }
 // end devices
 if(d.kind==='server')return {host:true,lines:['hostnamectl set-hostname MX1',`ip addr add 10.99.0.20/24 dev ${p1}`,'ip route add default via 10.99.0.1','systemctl enable --now sshd','systemctl enable --now chronyd','systemctl enable --now rsyslog','systemctl enable --now snmpd'],
  byDesign:['vlan','access','trunk','l3','static','save'],checks:{hostname:common.hostname,mgmt:x=>n(x).host?.ip==='10.99.0.20'&&n(x).host?.gateway==='10.99.0.1',ssh:x=>!!n(x).services?.ssh?.enabled,ntp:x=>!!n(x).services?.ntp?.master,syslog:x=>!!n(x).services?.syslog?.server,snmp:x=>!!n(x).services?.snmp?.communities?.length}};
 if(d.kind==='workstation'&&!/^(g\d-|camera)/i.test(String(d.modelKey??'')))return {host:true,lines:['Rename-Computer -NewName MX1','netsh interface ip set address "Ethernet" static 10.99.0.30 255.255.255.0 10.99.0.1','netsh interface ip set dns "Ethernet" static 10.99.0.10'],
  byDesign:['vlan','access','trunk','l3','static','ssh','ntp','syslog','snmp','save'],checks:{hostname:common.hostname,mgmt:x=>n(x).host?.ip==='10.99.0.30'&&n(x).host?.gateway==='10.99.0.1'&&n(x).host?.dns==='10.99.0.10'}};
 if(d.kind==='phone'||(d.kind==='workstation'&&/^(g\d-|camera)/i.test(String(d.modelKey??''))))return {host:true,lines:['ip address 10.99.0.40 255.255.255.0 10.99.0.1','ip dns 10.99.0.10'],
  byDesign:['hostname','vlan','access','trunk','l3','static','ssh','ntp','syslog','snmp','save'],checks:{mgmt:x=>n(x).host?.ip==='10.99.0.40'&&n(x).host?.dns==='10.99.0.10'}};
 return {lines:[],byDesign:[...FEATURES],checks:{}};
}

test('config matrix: every model accepts the baseline through its own CLI and reflects it in its config',()=>{
 const rt=newRt();
 const models:{kind:Kind;key:string;ref?:boolean}[]=[...Object.entries(applianceModels).flatMap(([k,l])=>l.map(m=>({kind:k as Kind,key:m.key}))),{kind:'switch',key:'nexus-93180yc-fx3',ref:true},{kind:'switch',key:'qfx5120-48y',ref:true},{kind:'switch',key:'cx-8325-jl625a',ref:true}];
 const rows:string[]=[];const bugs:string[]=[];let ok=0,design=0;
 for(const m of models){
  const d0:Device={...make(m.kind,0),id:'mx',name:'Factory',...(m.ref?{reference:m.key as never}:{modelKey:m.key as never}),net:{setupDone:true} as Device['net']};
  if(m.kind==='patch'){d0.net=undefined;}
  let b=board([d0]);const p=plan(d0);const errs:string[]=[];
  if(p.lines.length){const r=p.host?host(b,'mx',p.lines,rt):cli(b,'mx',p.lines,rt);b=r.b;errs.push(...r.errors);}
  const d=b.devices[0];const ff=flavorOf(d);const run=d.kind==='patch'||!p.lines.length||ff==='ap'?'':p.host?'':show(b,'mx',ff==='sonic'?'show runningconfiguration all':ff==='ciena'?'configuration show':ff==='junos'?'show configuration | display set':ff==='fortios'?'show':ff==='panos'?'show config running':ff==='nvue'?'nv config show -o commands':'show running-config',rt);
  const f2=flavorOf(d);const hostShow=p.host&&p.lines.length?host(b,'mx',[d.kind==='workstation'&&!/^(g\d-|camera)/i.test(String(d.modelKey??''))?'netsh interface ip show config':d.kind==='server'?'ip a':'show ip'],rt).out:'';
  const R:Partial<Record<F,RegExp>>=f2==='nvue'?{hostname:/nv set system hostname MX1/,static:/router static 10\.50\.0\.0\/16 via 10\.99\.0\.1/,ntp:/ntp mgmt server 10\.99\.0\.10/}:f2==='ftd'?{hostname:/hostname MX1/,static:/route \S+ 10\.50\.0\.0 255\.255\.0\.0 10\.99\.0\.1/,l3:/ip address 10\.20\.0\.1 255\.255\.255\.0/,ntp:/ntp server 10\.99\.0\.10/,syslog:/logging host \S+ 10\.99\.0\.10/,ssh:/username netops password \*+ pbkdf2 privilege 15/}:f2==='ap'||f2==='unifi'||f2==='meraki'||f2==='webui'||f2==='none'||f2==='opengear'||f2==='nodegrid'?{}:f2==='fortios'?{hostname:/set hostname "MX1"/,static:/set dst 10\.50\.0\.0 255\.255\.0\.0/,ntp:/set server "10\.99\.0\.10"/,snmp:/set name "MXRO"/}:f2==='panos'?{hostname:/hostname MX1;/,static:/destination 10\.50\.0\.0\/16;/,snmp:/snmp-community-string MXRO;/}:f2==='aruba'?{hostname:/hostname MX1/,static:/ip route 10\.50\.0\.0\/16 10\.99\.0\.1/,ntp:/ntp server 10\.99\.0\.10/,syslog:/logging 10\.99\.0\.10/,snmp:/snmp-server community MXRO/,ssh:/ssh server vrf default/,vlan:/vlan 10\n    name USERS/,l3:/ip address 10\.10\.0\.1\/24/}:f2==='junos'?{hostname:/set system host-name MX1/,static:/static route 10\.50\.0\.0\/16 next-hop 10\.99\.0\.1/,ntp:/set system ntp server 10\.99\.0\.10/,syslog:/syslog host 10\.99\.0\.10/,snmp:/set snmp community MXRO authorization read-only/,ssh:/set system services ssh/}
   :f2==='sonic'?{hostname:/"hostname": "MX1"/,vlan:/"Vlan10"/,l3:/10\.10\.0\.1\/24/,static:/10\.50\.0\.0\/16/}
   :f2==='iosxr'?{hostname:/hostname MX1/,static:/10\.50\.0\.0\/16 10\.99\.0\.1/,ntp:/server 10\.99\.0\.10/,syslog:/logging 10\.99\.0\.10/,snmp:/snmp-server community MXRO RO/,ssh:/ssh server v2/,l3:/ipv4 address 10\.20\.0\.1/}
   :f2==='f5'||f2==='ise'||f2==='netcloud'||f2==='routeros'?{}
   :f2==='ciena'?{hostname:/hostname MX1/,vlan:/vlan-id 10/,l3:/10\.20\.0\.1/,static:/10\.50\.0\.0\/16/}
   :p.host?{mgmt:/10\.99\.0\.(20|30|40)/}
   :{hostname:/hostname MX1/,static:/ip route 10\.50\.0\.0(\/16| 255\.255\.0\.0) 10\.99\.0\.1/,ntp:/ntp server 10\.99\.0\.10/,syslog:f2==='nxos'?/logging server 10\.99\.0\.10/:/logging host 10\.99\.0\.10/, /* AUDIT-2 A211: NX-OS prints logging server */snmp:/snmp-server community MXRO/,ssh:f2==='nxos'?/username netops password 5 \S+ +role network-admin/:/username netops privilege 15/,vlan:/vlan 10\n name USERS/,l3:/ip address 10\.(10|20)\.0\.1/};
  const shown=(feat:F)=>{const re=R[feat];return !re||re.test(p.host?hostShow:run);};
  const cells=FEATURES.map(feat=>{if(p.byDesign.includes(feat)){design++;return '–';}const chk=p.checks[feat];const good=!!chk&&chk(d,run)&&shown(feat)&&!errs.length;if(good)ok++;else bugs.push(`${m.key}: ${feat}${errs.length?` (${errs[0]})`:!shown(feat)?' (not shown in config/show output)':''}`);return good?'✓':'✗';});
  rows.push(`${m.key.padEnd(18)} ${flavorOf(d).padEnd(5)} ${cells.join('  ')}`);
 }
 const table=[`${'model'.padEnd(18)} ${'cli'.padEnd(5)} ${FEATURES.map(f=>f.slice(0,2)).join(' ')}`,...rows,'',`✓ ${ok}  – ${design} (unsupported by design)  ✗ ${bugs.length}`].join('\n');
 console.log('\nCONFIG MATRIX ('+FEATURES.join(', ')+')\n'+table);
 assert.deepEqual(bugs,[],'matrix bugs');
});
