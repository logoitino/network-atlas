/* HOME: ISP → home gateway (NAT, DHCP, DNS) → PoE switch → PCs, laptop, printer, Wi-Fi AP, IoT/phone.
   Built from scratch, cabled with valid media and configured only through device CLIs / host shells. */
import {test} from 'node:test';
import {newLab,place,cable,cli,sh,addr,reach,hosts,healthy,ifn,dev,assert} from './scenario-net-kit.ts';
import {planNetwork} from '../src/planner/index.ts';
import {defaultRequest} from '../src/planner/types.ts';
import {diagnose} from '../src/net/doctor.ts';
import {createNetRuntime,hostAddressOf,isHostDev} from '../src/net/engine.ts';

test('home network: build, cable, configure by CLI, verify like an engineer',()=>{
 const L=newLab();
 // 1) gear (planner kit models for the home tier)
 place(L,'router','ISP','c8300-2n2s-4t2x');place(L,'server','WEB','r760');
 place(L,'router','HOME-GW','c8300-2n2s-4t2x') /* IOS edge router (the planner's FortiGate now speaks FortiOS; this scenario is written in IOS) */;place(L,'switch','HOME-SW','c9200l-24p-4x');
 place(L,'ap','WIFI-AP','cw9166i');place(L,'workstation','PC1','optiplex-7010t');place(L,'workstation','PC2','optiplex-7010t');
 place(L,'workstation','LAPTOP','precision-5680');place(L,'workstation','PRINTER','optiplex-7010t');place(L,'phone','IOT-HUB','cp-8841');
 // 2) cabling
 cable(L,'home-gw','Cu1','isp','Cu1');cable(L,'isp','Cu2','web','Cu2');cable(L,'home-gw','Cu2','home-sw','Cu24');
 cable(L,'pc1','Cu1','home-sw','Cu1');cable(L,'pc2','Cu1','home-sw','Cu2');cable(L,'laptop','Cu1','home-sw','Cu3');cable(L,'printer','Cu1','home-sw','Cu4');cable(L,'wifi-ap','Cu1','home-sw','Cu5');cable(L,'iot-hub','Cu1','home-sw','Cu6');
 // 3) configuration through the CLIs
 const I=(d:string,s:string)=>ifn(L,d,s);
 cli(L,'isp',['configure terminal','hostname ISP',`interface ${I('isp','Cu1')}`,'ip address 203.0.113.1 255.255.255.252','no shutdown',`interface ${I('isp','Cu2')}`,'ip address 93.184.216.1 255.255.255.0','no shutdown','interface Loopback0','ip address 8.8.8.8 255.255.255.255','end','write memory']);
 sh(L,'web','ip addr add 93.184.216.34/24 dev eno1');sh(L,'web','ip route add default via 93.184.216.1');
 cli(L,'home-gw',['configure terminal','hostname HOME-GW','enable secret H0me-Secret!','service password-encryption','ip domain-name home.lan','username admin privilege 15 secret Adm1n-Pass!',
  `interface ${I('home-gw','Cu1')}`,'description WAN to ISP','ip address 203.0.113.2 255.255.255.252','ip nat outside','no shutdown',
  `interface ${I('home-gw','Cu2')}`,'description LAN','ip address 192.168.1.1 255.255.255.0','ip nat inside','no shutdown','exit',
  'ip route 0.0.0.0 0.0.0.0 203.0.113.1','access-list 1 permit 192.168.1.0 0.0.0.255',`ip nat inside source list 1 interface ${I('home-gw','Cu1')} overload`,
  'ip dhcp excluded-address 192.168.1.1 192.168.1.29','ip dhcp pool HOME','network 192.168.1.0 255.255.255.0','default-router 192.168.1.1','dns-server 192.168.1.1','exit',
  'ip dns server','ip host web.example 93.184.216.34','ip host printer.home.lan 192.168.1.20','ip host gw.home.lan 192.168.1.1',
  'crypto key generate rsa modulus 2048','ip ssh version 2','line vty 0 4','login local','transport input ssh','end','copy running-config startup-config']);
 cli(L,'home-sw',['configure terminal','hostname HOME-SW','enable secret Sw1tch-Secret!','service password-encryption','ip domain-name home.lan','username admin privilege 15 secret Adm1n-Pass!',
  'interface Vlan1','ip address 192.168.1.2 255.255.255.0','no shutdown','exit','ip default-gateway 192.168.1.1',
  `interface range ${I('home-sw','Cu1')}-6`,'switchport mode access','switchport access vlan 1','spanning-tree portfast','exit',
  `interface ${I('home-sw','Cu24')}`,'description uplink to HOME-GW','exit',
  'crypto key generate rsa modulus 2048','ip ssh version 2','line vty 0 4','login local','transport input ssh','end','copy running-config startup-config']);
 // hosts: DHCP for PCs/laptop/AP/IoT, static for the printer
 for(const h of ['pc1','pc2','laptop'])sh(L,h,'ipconfig /renew');
 sh(L,'printer','netsh interface ip set address "Ethernet" static 192.168.1.20 255.255.255.0 192.168.1.1');sh(L,'printer','netsh interface ip set dns "Ethernet" static 192.168.1.1');
 for(const h of ['wifi-ap','iot-hub']){const r=sh(L,h,'renew');assert.match(r.out,/renewed/,`${h}: ${r.out}`);}
 // 4) verification
 for(const h of hosts(L).filter(x=>x.id!=='web')){const a=addr(L,h.id);assert.ok(a.ip&&a.ip.startsWith('192.168.1.'),`${h.name} has no LAN address (${JSON.stringify(a)})`);assert.equal(a.gateway,'192.168.1.1');
  assert.ok(reach(L,h.id,'192.168.1.1'),`${h.name} cannot ping its gateway`);assert.ok(reach(L,h.id,'8.8.8.8'),`${h.name} cannot reach the internet (8.8.8.8 via NAT)`);}
 const lanHosts=hosts(L).filter(x=>x.id!=='web');for(const a of lanHosts)for(const z of lanHosts)if(a!==z)assert.ok(reach(L,a.id,addr(L,z.id).ip!),`${a.name} → ${z.name}`);
 assert.match(sh(L,'pc1','nslookup web.example').out,/93\.184\.216\.34/);
 const web=L.rt.request(L.b,'pc1',{app:'http',target:'web.example'});assert.equal(web.app.ok,true,web.output.join('\n'));
 assert.match(sh(L,'pc1','curl http://web.example').out,/200|html|WEB/i);
 // management: SSH works, Telnet refused
 const ssh=L.rt.request(L.b,'pc1',{app:'ssh',target:'192.168.1.2',user:'admin',password:'Adm1n-Pass!'});assert.equal(ssh.app.ok,true,ssh.app.summary);
 assert.equal(L.rt.request(L.b,'pc1',{app:'telnet',target:'192.168.1.2'}).app.ok,false);
 // show commands
 const nat=cli(L,'home-gw',['show ip nat translations']);assert.match(nat,/203\.0\.113\.2/);
 assert.match(cli(L,'home-gw',['show ip dhcp binding']),/192\.168\.1\.3\d/);
 assert.match(cli(L,'home-gw',['show ip route']),/S\*\s+0\.0\.0\.0\/0/);
 assert.match(cli(L,'home-gw',['show ip interface brief']),/192\.168\.1\.1\s+YES\s+\S+\s+up\s+up/);
 assert.match(cli(L,'home-sw',['show vlan brief']),/1\s+default\s+active/);
 healthy(L,'home');
 assert.equal(dev(L,'home-gw').net?.startup!==undefined,true,'config saved');
});

test('home planner output is healthy and every host reaches gateway + internet',()=>{
 const b=planNetwork(defaultRequest('home')).board,rt=createNetRuntime();let cur=b;
 assert.deepEqual(diagnose(cur).findings.filter(f=>f.severity==='error').map(f=>f.id),[]);
 for(const h of cur.devices.filter(isHostDev)){if(!hostAddressOf(h).ip){const r=rt.dhcpRenew(cur,h.id);assert.ok(r.result.ok,`${h.name} DHCP`);cur=r.board;}
  const a=hostAddressOf(cur.devices.find(x=>x.id===h.id)!);rt.ping(cur,h.id,a.gateway!,{count:1});assert.ok(rt.ping(cur,h.id,a.gateway!).ok,`${h.name} gateway`);rt.ping(cur,h.id,'8.8.8.8',{count:1});const inet=rt.ping(cur,h.id,'8.8.8.8');if(/cam/i.test(h.name))assert.ok(!inet.ok&&inet.events.some(e=>/denied by ACL/.test(e.reason??'')),`${h.name}: cameras are kept off the internet by design (ACL)`);else assert.ok(inet.ok,`${h.name} internet`);}
});
