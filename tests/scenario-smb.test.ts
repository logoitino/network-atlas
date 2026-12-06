/* SMALL BUSINESS: ISP → firewall (router-on-a-stick, NAT, DHCP, DNS, NTP, guest ACL) → two PoE access switches
   with users/voice/guest/management VLANs, IP phones, AP, printer and a NAS. Configured only through CLIs/shells. */
import {test} from 'node:test';
import {newLab,place,cable,cli,sh,addr,reach,hosts,healthy,ifn,assert} from './scenario-net-kit.ts';
import {planNetwork} from '../src/planner/index.ts';
import {defaultRequest} from '../src/planner/types.ts';
import {diagnose} from '../src/net/doctor.ts';
import {createNetRuntime,hostAddressOf,isHostDev} from '../src/net/engine.ts';

const MGMT=['crypto key generate rsa modulus 2048','ip ssh version 2','line vty 0 4','login local','transport input ssh','exit'];
const BASE=(h:string)=>['configure terminal',`hostname ${h}`,'enable secret Sb-Enable-2024!','service password-encryption','ip domain-name office.lan','username netadmin privilege 15 secret N3t-Admin!'];

test('small business network: VLANs, router-on-a-stick, NAT, DHCP, DNS, guest isolation, SSH-only management',()=>{
 const L=newLab();
 place(L,'router','ISP','c8300-2n2s-4t2x');place(L,'server','WEB','r760');place(L,'firewall','FW','fpr-1140');
 place(L,'switch','SW1','c9300-48p');place(L,'switch','SW2','c9300-48p');
 place(L,'workstation','PC1','optiplex-7010t');place(L,'workstation','PC2','optiplex-7010t');place(L,'phone','PHONE1','cp-8841');place(L,'phone','PHONE2','cp-8841');
 place(L,'ap','AP1','cw9166i');place(L,'server','NAS','r760');place(L,'workstation','PRINTER','optiplex-7010t');place(L,'workstation','GUEST','precision-5680');
 const I=(d:string,s:string)=>ifn(L,d,s);
 cable(L,'fw','Cu1','isp','Cu1');cable(L,'isp','Cu2','web','Cu2');cable(L,'fw','Cu2','sw1','Cu48');cable(L,'sw1','Cu47','sw2','Cu48');
 cable(L,'pc1','Cu1','sw1','Cu1');cable(L,'phone1','Cu1','sw1','Cu2');cable(L,'ap1','Cu1','sw1','Cu3');cable(L,'nas','Cu2','sw1','Cu4');cable(L,'printer','Cu1','sw1','Cu5');
 cable(L,'pc2','Cu1','sw2','Cu1');cable(L,'phone2','Cu1','sw2','Cu2');cable(L,'guest','Cu1','sw2','Cu3');
 cli(L,'isp',['configure terminal','hostname ISP',`interface ${I('isp','Cu1')}`,'ip address 203.0.113.1 255.255.255.252','no shutdown',`interface ${I('isp','Cu2')}`,'ip address 93.184.216.1 255.255.255.0','no shutdown','interface Loopback0','ip address 8.8.8.8 255.255.255.255','end']);
 sh(L,'web','ip addr add 93.184.216.34/24 dev eno1');sh(L,'web','ip route add default via 93.184.216.1');sh(L,'web','systemctl enable --now nginx');
 const sub=(v:number,ip:string,acl?:string)=>[`interface ${I('fw','Cu2')}.${v}`,`encapsulation dot1Q ${v}`,`ip address ${ip} 255.255.255.0`,'ip nat inside',...(acl?[`ip access-group ${acl} in`]:[]),'exit'];
 const pool=(n:string,net:string,gw:string,dns='10.10.10.1')=>[`ip dhcp pool ${n}`,`network ${net} 255.255.255.0`,`default-router ${gw}`,`dns-server ${dns}`,'domain-name office.lan','exit'];
 cli(L,'fw',[...BASE('FW'),`interface ${I('fw','Cu1')}`,'description WAN','ip address 203.0.113.2 255.255.255.252','ip nat outside','no shutdown','exit',
  `interface ${I('fw','Cu2')}`,'description trunk to SW1','no shutdown','exit',...sub(10,'10.10.10.1'),...sub(20,'10.10.20.1'),...sub(30,'10.10.30.1','GUEST-IN'),...sub(99,'10.10.99.1'),
  'ip access-list extended GUEST-IN','permit ip 10.10.30.0 0.0.0.255 host 10.10.30.1','deny ip 10.10.30.0 0.0.0.255 10.0.0.0 0.255.255.255','permit ip any any','exit',
  'ip route 0.0.0.0 0.0.0.0 203.0.113.1','access-list 1 permit 10.10.0.0 0.0.255.255',`ip nat inside source list 1 interface ${I('fw','Cu1')} overload`,
  'ip dhcp excluded-address 10.10.10.1 10.10.10.99','ip dhcp excluded-address 10.10.20.1 10.10.20.9','ip dhcp excluded-address 10.10.30.1 10.10.30.9','ip dhcp excluded-address 10.10.99.1 10.10.99.19',
  ...pool('USERS','10.10.10.0','10.10.10.1'),...pool('VOICE','10.10.20.0','10.10.20.1'),...pool('GUEST','10.10.30.0','10.10.30.1','10.10.30.1'),...pool('MGMT','10.10.99.0','10.10.99.1'),
  'ip dns server','ip host nas.office.lan 10.10.10.50','ip host printer.office.lan 10.10.10.40','ip host web.example 93.184.216.34',
  'ntp master 3','logging host 10.10.10.50','snmp-server community Off1ce-RO RO',...MGMT,'end','copy running-config startup-config']);
 const sw=(h:string,mgmt:string,uplink:string,extra:string[])=>cli(L,h.toLowerCase(),[...BASE(h),'vlan 10','name USERS','vlan 20','name VOICE','vlan 30','name GUEST','vlan 99','name MGMT','exit',
  `interface ${I(h.toLowerCase(),uplink)}`,'description uplink','switchport mode trunk','switchport trunk allowed vlan 10,20,30,99','exit',...extra,
  'interface Vlan99',`ip address ${mgmt} 255.255.255.0`,'no shutdown','exit','ip default-gateway 10.10.99.1','ntp server 10.10.99.1',...MGMT,'end','copy running-config startup-config']);
 const acc=(d:string,slot:string,v:number,ps=false)=>[`interface ${I(d,slot)}`,'switchport mode access',`switchport access vlan ${v}`,'spanning-tree portfast',...(ps?['switchport port-security','switchport port-security maximum 2','switchport port-security violation restrict']:[]),'exit'];
 sw('SW1','10.10.99.2','Cu48',[`interface ${I('sw1','Cu47')}`,'description to SW2','switchport mode trunk','switchport trunk allowed vlan 10,20,30,99','exit',...acc('sw1','Cu1',10,true),...acc('sw1','Cu2',20),...acc('sw1','Cu3',99),...acc('sw1','Cu4',10),...acc('sw1','Cu5',10)]);
 sw('SW2','10.10.99.3','Cu48',[...acc('sw2','Cu1',10,true),...acc('sw2','Cu2',20),...acc('sw2','Cu3',30)]);
 // hosts
 sh(L,'nas','ip addr add 10.10.10.50/24 dev eno1');sh(L,'nas','ip route add default via 10.10.10.1');sh(L,'nas','systemctl enable --now rsyslog');
 sh(L,'printer','netsh interface ip set address "Ethernet" static 10.10.10.40 255.255.255.0 10.10.10.1');sh(L,'printer','netsh interface ip set dns "Ethernet" static 10.10.10.1');
 for(const h of ['pc1','pc2','guest'])sh(L,h,'ipconfig /renew');for(const h of ['phone1','phone2','ap1'])sh(L,h,'renew');
 // verify addressing + gateways + internet
 const subnet:Record<string,string>={pc1:'10.10.10.',pc2:'10.10.10.',nas:'10.10.10.',printer:'10.10.10.',phone1:'10.10.20.',phone2:'10.10.20.',guest:'10.10.30.',ap1:'10.10.99.'};
 for(const [h,pre] of Object.entries(subnet)){const a=addr(L,h);assert.ok(a.ip?.startsWith(pre),`${h} address ${JSON.stringify(a)}`);assert.ok(reach(L,h,a.gateway!),`${h} → gateway`);assert.ok(reach(L,h,'8.8.8.8'),`${h} → internet`);}
 const internal=['pc1','pc2','nas','printer','phone1','phone2','ap1'];for(const a of internal)for(const z of internal)if(a!==z)assert.ok(reach(L,a,addr(L,z).ip!),`${a} → ${z}`);
 // guest isolation
 for(const z of ['nas','pc1','phone1'])assert.equal(reach(L,'guest',addr(L,z).ip!),false,`guest must not reach ${z}`);
 assert.equal(L.rt.request(L.b,'guest',{app:'http',target:'10.10.10.50'}).app.ok,false,'guest → NAS web blocked');
 assert.equal(L.rt.request(L.b,'guest',{app:'http',target:'web.example'}).app.ok,true,'guest browses the internet');
 assert.match(cli(L,'fw',['show access-lists GUEST-IN']),/deny ip 10\.10\.30\.0 0\.0\.0\.255 10\.0\.0\.0 0\.255\.255\.255 \((\d+) match/);
 // services
 assert.match(sh(L,'pc1','nslookup nas.office.lan').out,/10\.10\.10\.50/);
 assert.equal(L.rt.request(L.b,'pc1',{app:'http',target:'nas.office.lan'}).app.ok,true,'NAS web UI');
 assert.equal(L.rt.request(L.b,'pc2',{app:'ntp',target:'10.10.10.1'}).app.ok,true,'NTP from the firewall');
 assert.equal(L.rt.request(L.b,'fw',{app:'syslog',target:'10.10.10.50'}).app.ok,true,'syslog to the NAS');
 assert.equal(L.rt.request(L.b,'pc1',{app:'snmp',target:'10.10.99.1',password:'Off1ce-RO'}).app.ok,true,'SNMP');
 // management: SSH to both switches from PC1 works, telnet refused
 for(const ip of ['10.10.99.2','10.10.99.3']){const r=L.rt.request(L.b,'pc1',{app:'ssh',target:ip,user:'netadmin',password:'N3t-Admin!'});assert.equal(r.app.ok,true,`${ip}: ${r.app.summary}`);assert.equal(L.rt.request(L.b,'pc1',{app:'telnet',target:ip}).app.ok,false);}
 // show commands
 assert.match(cli(L,'sw1',['show interfaces trunk']),/10,20,30,99/);
 assert.match(cli(L,'sw1',['show vlan brief']),/30\s+GUEST\s+active/);
 assert.match(cli(L,'fw',['show ip interface brief']),/\.30\s+10\.10\.30\.1\s+YES\s+\S+\s+up\s+up/);
 assert.match(cli(L,'fw',['show ip dhcp binding']),/10\.10\.20\.1\d/);
 assert.match(cli(L,'fw',['show ip nat translations']),/203\.0\.113\.2/);
 healthy(L,'small business');
});

test('small-business planner output is healthy and every host reaches gateway + internet',()=>{
 const b=planNetwork(defaultRequest('small-business')).board,rt=createNetRuntime();let cur=b;
 assert.deepEqual(diagnose(cur).findings.filter(f=>f.severity==='error').map(f=>f.id),[]);
 for(const h of cur.devices.filter(isHostDev)){if(!hostAddressOf(h).ip){const r=rt.dhcpRenew(cur,h.id);assert.ok(r.result.ok,`${h.name} DHCP`);cur=r.board;}
  const a=hostAddressOf(cur.devices.find(x=>x.id===h.id)!);rt.ping(cur,h.id,a.gateway!,{count:1});assert.ok(rt.ping(cur,h.id,a.gateway!).ok,`${h.name} gateway`);rt.ping(cur,h.id,'8.8.8.8',{count:1});const inet=rt.ping(cur,h.id,'8.8.8.8');if(/cam/i.test(h.name))assert.ok(!inet.ok&&inet.events.some(e=>/denied by ACL/.test(e.reason??'')),`${h.name}: cameras are kept off the internet by design (ACL)`);else assert.ok(inet.ok,`${h.name} internet`);}
});
