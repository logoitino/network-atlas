/* COMMERCIAL: ISP → edge firewall (NAT, OSPF) → L3 core (SVIs, DHCP, DNS, NTP, guest ACL, OSPF) → three access
   switches with users/voice/guest/servers/management VLANs, APs, phones, servers and a management PC. CLI only. */
import {test} from 'node:test';
import {newLab,place,cable,cli,sh,addr,reach,healthy,ifn,assert} from './scenario-net-kit.ts';
import {planNetwork} from '../src/planner/index.ts';
import {defaultRequest} from '../src/planner/types.ts';
import {diagnose} from '../src/net/doctor.ts';
import {createNetRuntime,hostAddressOf,isHostDev} from '../src/net/engine.ts';

const BASE=(h:string)=>['configure terminal',`hostname ${h}`,'enable secret C0rp-Enable#1','service password-encryption','ip domain-name corp.lan','username netops privilege 15 secret N3t-Ops#2026'];
const SSH_ONLY=['crypto key generate rsa modulus 2048','ip ssh version 2','access-list 10 permit 10.20.99.0 0.0.0.255','line vty 0 4','login local','transport input ssh','access-class 10 in','exit'];
const VLANS=['vlan 10','name USERS','vlan 20','name VOICE','vlan 30','name GUEST','vlan 40','name SERVERS','vlan 99','name MGMT','exit'];

test('commercial network: L3 core, OSPF to the firewall, five VLANs, DHCP/DNS/NTP/syslog/SNMP, guest ACL, NAT, SSH-only management',()=>{
 const L=newLab(),I=(d:string,s:string)=>ifn(L,d,s);
 place(L,'router','ISP','c8300-2n2s-4t2x');place(L,'server','WEB','r760');place(L,'firewall','EDGE-FW','fpr-1140');place(L,'switch','CORE','c9500-48y4c');
 for(const n of [1,2,3])place(L,'switch',`ACC${n}`,'c9300-48p');
 place(L,'server','SRV1','r760');place(L,'server','SRV2','r760');
 for(const [n,k,m] of [['PC1','workstation','optiplex-7010t'],['PHONE1','phone','cp-8841'],['MGMT-PC','workstation','precision-5680'],['PC2','workstation','optiplex-7010t'],['PHONE2','phone','cp-8841'],['AP2','ap','cw9166i'],['PC3','workstation','optiplex-7010t'],['GUEST','workstation','precision-5680'],['AP3','ap','cw9166i']] as const)place(L,k,n,m);
 // cabling: WAN copper, firewall ↔ core and core ↔ access over fiber/DAC with matching optics
 cable(L,'edge-fw','Cu1','isp','Cu1');cable(L,'isp','Cu2','web','Cu2');cable(L,'edge-fw','Fo1','core','Cu1');
 cable(L,'acc1','Fo1','core','Cu2');cable(L,'acc2','Fo1','core','Cu3');cable(L,'acc3','Fo1','core','Cu4');
 cable(L,'srv1','Fo1','core','Fo3');cable(L,'srv2','Fo1','core','Fo4');
 cable(L,'pc1','Cu1','acc1','Cu1');cable(L,'phone1','Cu1','acc1','Cu2');cable(L,'mgmt-pc','Cu1','acc1','Cu3');
 cable(L,'pc2','Cu1','acc2','Cu1');cable(L,'phone2','Cu1','acc2','Cu2');cable(L,'ap2','Cu1','acc2','Cu3');
 cable(L,'pc3','Cu1','acc3','Cu1');cable(L,'guest','Cu1','acc3','Cu2');cable(L,'ap3','Cu1','acc3','Cu3');
 // ISP + internet web server
 cli(L,'isp',['configure terminal','hostname ISP',`interface ${I('isp','Cu1')}`,'ip address 203.0.113.1 255.255.255.252','no shutdown',`interface ${I('isp','Cu2')}`,'ip address 93.184.216.1 255.255.255.0','no shutdown','interface Loopback0','ip address 8.8.8.8 255.255.255.255','end']);
 sh(L,'web','ip addr add 93.184.216.34/24 dev ens3f0');sh(L,'web','ip route add default via 93.184.216.1');sh(L,'web','systemctl enable --now nginx');
 // edge firewall: NAT + OSPF towards the core + static default to the ISP
 cli(L,'edge-fw',[...BASE('EDGE-FW'),`interface ${I('edge-fw','Cu1')}`,'description WAN','ip address 203.0.113.2 255.255.255.252','ip nat outside','no shutdown','exit',
  `interface ${I('edge-fw','Fo1')}`,'description to CORE','ip address 10.255.0.1 255.255.255.252','ip nat inside','no shutdown','exit',
  'ip route 0.0.0.0 0.0.0.0 203.0.113.1','router ospf 1','router-id 1.1.1.1','network 10.255.0.0 0.0.0.3 area 0','default-information originate','exit',
  'access-list 1 permit 10.0.0.0 0.255.255.255',`ip nat inside source list 1 interface ${I('edge-fw','Cu1')} overload`,...SSH_ONLY,'end','copy running-config startup-config']);
 // core: L3 switch
 const svi=(v:number,acl?:string)=>[`interface Vlan${v}`,`ip address 10.20.${v}.1 255.255.255.0`,...(acl?[`ip access-group ${acl} in`]:[]),'no shutdown','exit'];
 const pool=(n:string,v:number,dns=`10.20.40.1`)=>[`ip dhcp excluded-address 10.20.${v}.1 10.20.${v}.29`,`ip dhcp pool ${n}`,`network 10.20.${v}.0 255.255.255.0`,`default-router 10.20.${v}.1`,`dns-server ${dns}`,'domain-name corp.lan','exit'];
 cli(L,'core',[...BASE('CORE'),'ip routing',...VLANS,
  `interface ${I('core','Cu1')}`,'description to EDGE-FW','no switchport','ip address 10.255.0.2 255.255.255.252','no shutdown','exit',
  ...[2,3,4].flatMap(k=>[`interface ${I('core',`Cu${k}`)}`,`description to ACC${k-1}`,'switchport mode trunk','switchport trunk allowed vlan 10,20,30,99','exit']),
  ...['Fo3','Fo4'].flatMap(p=>[`interface ${I('core',p)}`,'description server','switchport mode access','switchport access vlan 40','spanning-tree portfast','exit']),
  ...svi(10),...svi(20),...svi(30,'GUEST-IN'),...svi(40),...svi(99),
  'ip access-list extended GUEST-IN','permit ip 10.20.30.0 0.0.0.255 host 10.20.30.1','deny ip 10.20.30.0 0.0.0.255 10.0.0.0 0.255.255.255','permit ip any any','exit',
  ...pool('USERS',10),...pool('VOICE',20),...pool('GUEST',30,'10.20.30.1'),...pool('MGMT',99),
  'router ospf 1','router-id 2.2.2.2','network 10.0.0.0 0.255.255.255 area 0','exit',
  'ip dns server','ip host intranet.corp.lan 10.20.40.10','ip host files.corp.lan 10.20.40.11','ip host web.example 93.184.216.34',
  'ntp master 3','logging host 10.20.40.10','snmp-server community C0rp-RO RO','snmp-server location HQ-MDF',...SSH_ONLY,'end','copy running-config startup-config']);
 // access switches
 const acc=(d:string,slot:string,v:number,ps=false)=>[`interface ${I(d,slot)}`,'switchport mode access',`switchport access vlan ${v}`,'spanning-tree portfast',...(ps?['switchport port-security','switchport port-security maximum 2','switchport port-security violation restrict']:[]),'exit'];
 const voice=(d:string,slot:string)=>[`interface ${I(d,slot)}`,'switchport mode access','switchport access vlan 10','switchport voice vlan 20','spanning-tree portfast','exit'];
 const access=(n:number,ports:string[])=>cli(L,`acc${n}`,[...BASE(`ACC${n}`),...VLANS,`interface ${I(`acc${n}`,'Fo1')}`,'description uplink to CORE','switchport mode trunk','switchport trunk allowed vlan 10,20,30,99','exit',...ports,
  'interface Vlan99',`ip address 10.20.99.1${n} 255.255.255.0`,'no shutdown','exit','ip default-gateway 10.20.99.1','ntp server 10.20.99.1',...SSH_ONLY,'end','copy running-config startup-config']);
 access(1,[...acc('acc1','Cu1',10,true),...voice('acc1','Cu2'),...acc('acc1','Cu3',99)]);
 access(2,[...acc('acc2','Cu1',10,true),...voice('acc2','Cu2'),...acc('acc2','Cu3',99)]);
 access(3,[...acc('acc3','Cu1',10,true),...acc('acc3','Cu2',30),...acc('acc3','Cu3',99)]);
 // servers static; everything else DHCP
 for(const [s,ip] of [['srv1','10.20.40.10'],['srv2','10.20.40.11']]){sh(L,s,`ip addr add ${ip}/24 dev ens3f0`);sh(L,s,'ip route add default via 10.20.40.1');}
 sh(L,'srv1','systemctl enable --now nginx');sh(L,'srv1','systemctl enable --now rsyslog');sh(L,'srv2','systemctl enable --now vsftpd');
 for(const h of ['pc1','pc2','pc3','guest','mgmt-pc'])sh(L,h,'ipconfig /renew');for(const h of ['phone1','phone2','ap2','ap3'])sh(L,h,'renew');
 // ---- verification
 const want:Record<string,string>={pc1:'10.20.10.',pc2:'10.20.10.',pc3:'10.20.10.',phone1:'10.20.20.',phone2:'10.20.20.',guest:'10.20.30.',srv1:'10.20.40.',srv2:'10.20.40.','mgmt-pc':'10.20.99.',ap2:'10.20.99.',ap3:'10.20.99.'};
 for(const [h,pre] of Object.entries(want)){const a=addr(L,h);assert.ok(a.ip?.startsWith(pre),`${h}: ${JSON.stringify(a)}`);assert.ok(reach(L,h,a.gateway!),`${h} → gateway`);assert.ok(reach(L,h,'8.8.8.8'),`${h} → internet via NAT`);}
 const internal=Object.keys(want).filter(h=>h!=='guest');for(const a of internal)for(const z of internal)if(a!==z)assert.ok(reach(L,a,addr(L,z).ip!),`${a} → ${z}`);
 for(const z of ['srv1','pc1','mgmt-pc'])assert.equal(reach(L,'guest',addr(L,z).ip!),false,`guest isolated from ${z}`);
 assert.equal(L.rt.request(L.b,'guest',{app:'http',target:'web.example'}).app.ok,true,'guest → internet web');
 assert.equal(L.rt.request(L.b,'guest',{app:'http',target:'10.20.40.10'}).app.ok,false,'guest → intranet blocked');
 // routing: OSPF adjacency + routes
 assert.match(cli(L,'edge-fw',['show ip ospf neighbor']),/2\.2\.2\.2\s+\d+\s+FULL/);
 const fwRoutes=cli(L,'edge-fw',['show ip route']);assert.match(fwRoutes,/O\s+10\.20\.10\.0\/24/);assert.match(fwRoutes,/S\*\s+0\.0\.0\.0\/0/);
 assert.match(cli(L,'core',['show ip route']),/O\*E2\s+0\.0\.0\.0\/0 \[110\/1\] via 10\.255\.0\.1/,'core learns the default from OSPF');
 // DNS, web, FTP, NTP, syslog, SNMP
 assert.match(sh(L,'pc2','nslookup intranet.corp.lan').out,/10\.20\.40\.10/);
 const page=L.rt.request(L.b,'pc1',{app:'http',target:'intranet.corp.lan'});assert.equal(page.app.ok,true,page.output.join('\n'));
 assert.equal(L.rt.request(L.b,'pc3',{app:'ftp',target:'files.corp.lan'}).app.ok,true,'anonymous FTP to SRV2');
 assert.equal(L.rt.request(L.b,'pc1',{app:'ntp',target:'10.20.10.1'}).app.ok,true,'NTP from the core');
 assert.equal(L.rt.request(L.b,'core',{app:'syslog',target:'10.20.40.10'}).app.ok,true,'syslog to SRV1');
 assert.equal(L.rt.request(L.b,'mgmt-pc',{app:'snmp',target:'10.20.99.1',password:'C0rp-RO'}).app.ok,true,'SNMP poll');
 // management plane: SSH from the management VLAN only, never Telnet
 for(const ip of ['10.20.99.11','10.20.99.12','10.20.99.13','10.20.99.1']){const r=L.rt.request(L.b,'mgmt-pc',{app:'ssh',target:ip,user:'netops',password:'N3t-Ops#2026'});assert.equal(r.app.ok,true,`${ip}: ${r.app.summary}`);
  assert.equal(L.rt.request(L.b,'mgmt-pc',{app:'telnet',target:ip}).app.ok,false,`${ip} telnet must fail`);}
 assert.match(L.rt.request(L.b,'pc1',{app:'ssh',target:'10.20.99.11',user:'netops',password:'N3t-Ops#2026'}).app.summary,/access-class/,'users cannot SSH to switches');
 // show commands
 assert.match(cli(L,'core',['show ip interface brief']),/Vlan30\s+10\.20\.30\.1\s+YES\s+\S+\s+up\s+up/);
 assert.match(cli(L,'core',['show interfaces trunk']),/10,20,30,99/);
 assert.match(cli(L,'acc3',['show vlan brief']),/30\s+GUEST\s+active\s+Gi1\/0\/2/);
 assert.match(cli(L,'core',['show ip dhcp binding']),/10\.20\.10\.3\d/);
 assert.match(cli(L,'edge-fw',['show ip nat translations']),/203\.0\.113\.2/);
 assert.match(cli(L,'core',['show access-lists GUEST-IN']),/20 deny .*\(\d+ match/);
 healthy(L,'commercial');
});

test('commercial planner output is healthy and every host reaches gateway + internet',()=>{
 const b=planNetwork(defaultRequest('commercial')).board,rt=createNetRuntime();let cur=b;
 assert.deepEqual(diagnose(cur).findings.filter(f=>f.severity==='error').map(f=>f.id),[]);
 for(const h of cur.devices.filter(isHostDev)){if(!hostAddressOf(h).ip){const r=rt.dhcpRenew(cur,h.id);assert.ok(r.result.ok,`${h.name} DHCP`);cur=r.board;}
  const a=hostAddressOf(cur.devices.find(x=>x.id===h.id)!);rt.ping(cur,h.id,a.gateway!,{count:1});assert.ok(rt.ping(cur,h.id,a.gateway!).ok,`${h.name} gateway`);rt.ping(cur,h.id,'8.8.8.8',{count:1});const inet=rt.ping(cur,h.id,'8.8.8.8');if(/cam/i.test(h.name))assert.ok(!inet.ok&&inet.events.some(e=>/denied by ACL/.test(e.reason??'')),`${h.name}: cameras are kept off the internet by design (ACL)`);else assert.ok(inet.ok,`${h.name} internet`);}
});
