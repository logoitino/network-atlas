/* ENTERPRISE: two buildings + DC services + internet edge, mixed vendors, configured only through device CLIs.
   Site A (Cisco): DA1/DA2 distribution (area 1, HSRP, LACP between them), ACC-A1 access.
   Site B: DB1/DB2 Cisco distribution (area 2, HSRP), ACC-B1 Juniper EX4300 access with an LACP ae0 uplink.
   Core: CORE1/CORE2 Catalyst 9500 (area 0, ABRs). DC aggregation: AGG1 Nexus (NX-OS) + AGG2 Arista (EOS).
   Services: SRV1 Linux (dnsmasq DHCP + DNS, rsyslog, chronyd), WEB Linux (nginx). Edge: EDGE C8300 (NAT + default route
   originated into OSPF) → ISP. */
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {dev,board,link,cli,host,show,newRt,type Rt} from './enterprise-kit.ts';
import type {Board} from '../src/board.ts';
import {hostAddressOf} from '../src/net/engine.ts';

export function buildEnterprise(){
 let b:Board=board([
  dev('switch','core1','CORE1','c9500-48y4c'),dev('switch','core2','CORE2','c9500-48y4c'),
  dev('switch','da1','DA1','c9300-48p'),dev('switch','da2','DA2','c9300-48p'),dev('switch','acca1','ACC-A1','c9200l-24p-4x'),
  dev('switch','db1','DB1','c9300-48p'),dev('switch','db2','DB2','c9300-48p'),dev('switch','accb1','ACC-B1','ex4300-48p'),
  dev('switch','agg1','AGG1','nexus-93180yc-fx3'),dev('switch','agg2','AGG2','arista-7368x4'),
  dev('router','fw','EDGE','c8300-2n2s-4t2x'),dev('router','isp','ISP','c8300-2n2s-4t2x'),
  dev('server','srv1','SRV1','r660'),dev('server','web','WEB','tioga-pass'),
  dev('workstation','pca1','PC-A1','optiplex-7010t'),dev('workstation','pca2','PC-A2','precision-5680'),dev('workstation','pcb1','PC-B1','optiplex-7010t'),
 ]);
 const L=(a:string,ap:string,z:string,zp:string)=>{b=link(b,a,ap,z,zp);};
 L('core1','Twe1/0/1','core2','Twe1/0/1');
 L('core1','Twe1/0/2','da1','Te1/1/1');L('core1','Twe1/0/3','da2','Te1/1/1');L('core2','Twe1/0/2','da1','Te1/1/2');L('core2','Twe1/0/3','da2','Te1/1/2');
 L('core1','Twe1/0/4','db1','Te1/1/1');L('core1','Twe1/0/5','db2','Te1/1/1');L('core2','Twe1/0/4','db1','Te1/1/2');L('core2','Twe1/0/5','db2','Te1/1/2');
 L('core1','Twe1/0/6','agg1','Ethernet1/1');L('core2','Twe1/0/6','agg1','Ethernet1/2');L('core1','Hu1/0/49','agg2','Ethernet1/1/1');L('core2','Hu1/0/49','agg2','Ethernet1/2/1');
 L('core1','Twe1/0/8','fw','Te0/0/4');L('core2','Twe1/0/8','fw','Te0/0/5');L('fw','Gi0/0/0','isp','Gi0/0/0');
 L('da1','Gi1/0/23','da2','Gi1/0/23');L('da1','Gi1/0/24','da2','Gi1/0/24');
 L('acca1','Gi1/0/23','da1','Gi1/0/1');L('acca1','Gi1/0/24','da2','Gi1/0/1');
 L('pca1','Ethernet','acca1','Gi1/0/1');L('pca2','eth0','acca1','Gi1/0/2');
 L('db1','Gi1/0/23','db2','Gi1/0/23');L('accb1','ge-0/0/46','db1','Gi1/0/46');L('accb1','ge-0/0/47','db1','Gi1/0/47');L('accb1','ge-0/0/45','db2','Gi1/0/45');
 L('pcb1','Ethernet','accb1','ge-0/0/0');
 L('srv1','ens3f0','agg1','Ethernet1/10');L('web','eth0','agg2','Ethernet1/10/1');
 return b;
}
const BASE=(h:string)=>['configure terminal',`hostname ${h}`,'enable secret Ent3rprise!','service password-encryption','ip domain-name corp.example','username netops privilege 15 secret N3tops!','crypto key generate rsa modulus 2048','ip ssh version 2','line vty 0 15','transport input ssh','login local','exit','ntp server 10.100.0.10','logging host 10.100.0.10','snmp-server community C0rpRO RO'];
const ospfP2p=(p:string,ip:string)=>[`interface ${p}`,'no switchport',`ip address ${ip} 255.255.255.254`,'no shutdown','exit'];

export function configureEnterprise(rt:Rt){
 let b=buildEnterprise();const errors:string[]=[];
 const C=(id:string,lines:string[])=>{const r=cli(b,id,lines,rt);b=r.b;errors.push(...r.errors);return r.out;};
 const H=(id:string,lines:string[])=>{const r=host(b,id,lines,rt);b=r.b;errors.push(...r.errors);return r.out;};
 // ---- core (area 0 + ABR links into areas 1/2)
 for(const [id,n,lo] of [['core1','CORE1','10.255.0.1'],['core2','CORE2','10.255.0.2']] as const){const k=n==='CORE1'?0:1;
  C(id,[...BASE(n),'ip routing','interface Loopback0',`ip address ${lo} 255.255.255.255`,'exit',
   ...ospfP2p('Twe1/0/1',`10.0.0.${k}`),...ospfP2p('Twe1/0/2',`10.0.1.${k*4}`),...ospfP2p('Twe1/0/3',`10.0.1.${k*4+2}`),...ospfP2p('Twe1/0/4',`10.0.2.${k*4}`),...ospfP2p('Twe1/0/5',`10.0.2.${k*4+2}`),
   ...ospfP2p('Twe1/0/6',`10.0.3.${k*2}`),...ospfP2p('Hu1/0/49',`10.0.3.${4+k*2}`),...ospfP2p('Twe1/0/8',`10.0.4.${k*2}`),
   'router ospf 1',`router-id ${lo}`,'network 10.255.0.0 0.0.0.255 area 0','network 10.0.0.0 0.0.0.255 area 0','network 10.0.3.0 0.0.0.255 area 0','network 10.0.4.0 0.0.0.255 area 0','network 10.0.1.0 0.0.0.255 area 1','network 10.0.2.0 0.0.0.255 area 2','end','write memory']);}
 // ---- site A distribution: SVIs + HSRP + helper, LACP trunk between DA1/DA2, area 1
 for(const [id,n,ip,pri] of [['da1','DA1',2,110],['da2','DA2',3,90]] as const){const k=n==='DA1'?0:1;
  C(id,[...BASE(n),'ip routing','vlan 10','name USERS','vlan 20','name VOICE','exit',
   ...ospfP2p('Te1/1/1',`10.0.1.${k*2+1}`),...ospfP2p('Te1/1/2',`10.0.1.${k*2+5}`),
   'interface range Gi1/0/23-24','switchport mode trunk','switchport trunk allowed vlan 10,20','channel-group 1 mode active','exit','interface port-channel 1','switchport mode trunk','switchport trunk allowed vlan 10,20','exit',
   'interface Gi1/0/1','switchport mode trunk','switchport trunk allowed vlan 10,20','exit',
   'interface vlan 10',`ip address 10.10.10.${ip} 255.255.255.0`,'standby 10 ip 10.10.10.1',`standby 10 priority ${pri}`,'standby 10 preempt','ip helper-address 10.100.0.10','no shutdown','exit',
   'interface vlan 20',`ip address 10.10.20.${ip} 255.255.255.0`,'standby 20 ip 10.10.20.1',`standby 20 priority ${pri}`,'standby 20 preempt','ip helper-address 10.100.0.10','no shutdown','exit',
   'spanning-tree mode rapid-pvst',`spanning-tree vlan 10,20 root ${k===0?'primary':'secondary'}`,
   'router ospf 1',`router-id 10.255.1.${k+1}`,'network 10.0.1.0 0.0.0.255 area 1','network 10.10.0.0 0.0.255.255 area 1','passive-interface Vlan10','passive-interface Vlan20','end','write memory']);}
 C('acca1',[...BASE('ACC-A1'),'vlan 10','name USERS','vlan 20','name VOICE','exit','interface range Gi1/0/23-24','switchport mode trunk','switchport trunk allowed vlan 10,20','exit',
  'interface Gi1/0/1','switchport mode access','switchport access vlan 10','spanning-tree portfast','exit','interface Gi1/0/2','switchport mode access','switchport access vlan 20','spanning-tree portfast','end','write memory']);
 // ---- site B distribution (Cisco) + Juniper EX access with LACP ae0
 for(const [id,n,ip,pri] of [['db1','DB1',2,110],['db2','DB2',3,90]] as const){const k=n==='DB1'?0:1;
  C(id,[...BASE(n),'ip routing','vlan 30','name USERS-B','vlan 40','name PRINTERS-B','exit',
   ...ospfP2p('Te1/1/1',`10.0.2.${k*2+1}`),...ospfP2p('Te1/1/2',`10.0.2.${k*2+5}`),
   'interface Gi1/0/23','switchport mode trunk','switchport trunk allowed vlan 30,40','exit',
   ...(k===0?['interface range Gi1/0/46-47','switchport mode trunk','switchport trunk allowed vlan 30,40','channel-group 2 mode active','exit']:['interface Gi1/0/45','switchport mode trunk','switchport trunk allowed vlan 30,40','exit']),
   'interface vlan 30',`ip address 10.20.30.${ip} 255.255.255.0`,'standby 30 ip 10.20.30.1',`standby 30 priority ${pri}`,'standby 30 preempt','ip helper-address 10.100.0.10','no shutdown','exit',
   'interface vlan 40',`ip address 10.20.40.${ip} 255.255.255.0`,'standby 40 ip 10.20.40.1',`standby 40 priority ${pri}`,'no shutdown','exit',
   `spanning-tree vlan 30,40 root ${k===0?'primary':'secondary'}`,
   'router ospf 1',`router-id 10.255.2.${k+1}`,'network 10.0.2.0 0.0.0.255 area 2','network 10.20.0.0 0.0.255.255 area 2','passive-interface Vlan30','passive-interface Vlan40','end','write memory']);}
 C('accb1',['configure','set system host-name ACC-B1','set system root-authentication plain-text-password-value Jun1per!','set system services ssh','set system login user netops class super-user authentication plain-text-password-value N3tops!',
  'set system ntp server 10.100.0.10','set system syslog host 10.100.0.10 any notice','set snmp community C0rpRO authorization read-only',
  'set vlans USERS-B vlan-id 30','set vlans PRINTERS-B vlan-id 40','set chassis aggregated-devices ethernet device-count 1',
  'set interfaces ge-0/0/46 ether-options 802.3ad ae0','set interfaces ge-0/0/47 ether-options 802.3ad ae0','set interfaces ae0 aggregated-ether-options lacp active',
  'set interfaces ae0 unit 0 family ethernet-switching interface-mode trunk','set interfaces ae0 unit 0 family ethernet-switching vlan members USERS-B','set interfaces ae0 unit 0 family ethernet-switching vlan members PRINTERS-B',
  'set interfaces ge-0/0/45 unit 0 family ethernet-switching interface-mode trunk','set interfaces ge-0/0/45 unit 0 family ethernet-switching vlan members USERS-B','set interfaces ge-0/0/45 unit 0 family ethernet-switching vlan members PRINTERS-B',
  'set interfaces ge-0/0/0 unit 0 family ethernet-switching interface-mode access','set interfaces ge-0/0/0 unit 0 family ethernet-switching vlan members USERS-B','commit and-quit']);
 // ---- DC aggregation: NX-OS AGG1 (server VLAN 100), Arista AGG2 (server VLAN 200)
 C('agg1',['configure terminal','hostname AGG1','feature ospf','feature interface-vlan','feature lacp','username netops password N3tops! role network-admin' /* NX-OS: roles, not privilege levels */,'ip domain-name corp.example','ntp server 10.100.0.10','logging server 10.100.0.10' /* A211: NX-OS names a syslog server with `logging server`, not `logging host` */,
  'interface Ethernet1/1','no switchport','ip address 10.0.3.1/31','ip router ospf 1 area 0.0.0.0','no shutdown','exit','interface Ethernet1/2','no switchport','ip address 10.0.3.3/31','ip router ospf 1 area 0.0.0.0','no shutdown','exit',
  'vlan 100','name SERVERS','exit','interface Ethernet1/10','switchport mode access','switchport access vlan 100','no shutdown','exit',
  'interface vlan 100','ip address 10.100.0.1/24','ip router ospf 1 area 0.0.0.0','no shutdown','exit','router ospf 1','router-id 10.255.3.1','passive-interface Vlan100','end','copy running-config startup-config']);
 C('agg2',['enable','configure terminal','hostname AGG2','ip routing','username netops privilege 15 secret N3tops!','ntp server 10.100.0.10','logging host 10.100.0.10',
  'interface Ethernet1/1/1','no switchport','ip address 10.0.3.5/31','no shutdown','exit','interface Ethernet1/2/1','no switchport','ip address 10.0.3.7/31','no shutdown','exit',
  'vlan 200','name WEB','exit','interface Ethernet1/10/1','switchport mode access','switchport access vlan 200','exit','interface vlan 200','ip address 10.100.200.1/24','no shutdown','exit',
  'router ospf 1','router-id 10.255.3.2','network 10.0.3.0 0.0.0.255 area 0','network 10.100.200.0 0.0.0.255 area 0','passive-interface Vlan200','end','write memory']);
 // ---- edge: FW with NAT + default route originated into OSPF; ISP with an "internet" loopback
 C('fw',['configure terminal','hostname EDGE','enable secret Ent3rprise!',...ospfP2p('Te0/0/4','10.0.4.1').filter(l=>l!=='no switchport'),...ospfP2p('Te0/0/5','10.0.4.3').filter(l=>l!=='no switchport'),
  'interface Te0/0/4','ip nat inside','exit','interface Te0/0/5','ip nat inside','exit','interface Gi0/0/0','ip address 203.0.113.2 255.255.255.252','ip nat outside','no shutdown','exit',
  'ip route 0.0.0.0 0.0.0.0 203.0.113.1','access-list 1 permit 10.0.0.0 0.255.255.255','ip nat inside source list 1 interface Gi0/0/0 overload',
  'router ospf 1','router-id 10.255.4.1','network 10.0.4.0 0.0.0.255 area 0','default-information originate','end','write memory']);
 C('isp',['configure terminal','hostname ISP','interface Gi0/0/0','ip address 203.0.113.1 255.255.255.252','no shutdown','exit','interface Loopback0','ip address 8.8.8.8 255.255.255.255','end']);
 // ---- services
 H('srv1',['ip addr add 10.100.0.10/24 dev ens3f0','ip route add default via 10.100.0.1',
  'echo "dhcp-range=SITEA-USERS,10.10.10.100,10.10.10.200,255.255.255.0" >> /etc/dnsmasq.conf','echo "dhcp-option=SITEA-USERS,3,10.10.10.1" >> /etc/dnsmasq.conf','echo "dhcp-option=SITEA-USERS,6,10.100.0.10" >> /etc/dnsmasq.conf',
  'echo "dhcp-range=SITEA-VOICE,10.10.20.100,10.10.20.200,255.255.255.0" >> /etc/dnsmasq.conf','echo "dhcp-option=SITEA-VOICE,3,10.10.20.1" >> /etc/dnsmasq.conf','echo "dhcp-option=SITEA-VOICE,6,10.100.0.10" >> /etc/dnsmasq.conf',
  'echo "dhcp-range=SITEB-USERS,10.20.30.100,10.20.30.200,255.255.255.0" >> /etc/dnsmasq.conf','echo "dhcp-option=SITEB-USERS,3,10.20.30.1" >> /etc/dnsmasq.conf','echo "dhcp-option=SITEB-USERS,6,10.100.0.10" >> /etc/dnsmasq.conf',
  'echo "10.100.200.10 www.corp.example" >> /etc/hosts','echo "10.100.0.10 srv1.corp.example" >> /etc/hosts','systemctl enable --now dnsmasq','systemctl enable --now rsyslog','systemctl enable --now chronyd']);
 H('web',['ip addr add 10.100.200.10/24 dev eth0','ip route add default via 10.100.200.1','systemctl enable --now nginx']);
 for(const h of ['pca1','pca2','pcb1'])H(h,['ipconfig /renew']);
 return {b,errors};
}

test('enterprise: two sites, multi-area OSPF, HSRP, LACP, DHCP relay, central services, NAT edge — all by CLI',()=>{
 const rt=newRt();let {b,errors}=configureEnterprise(rt);
 assert.deepEqual(errors,[],'every CLI line accepted');
 const ping=(from:string,ip:string)=>{rt.ping(b,from,ip,{count:1});return rt.ping(b,from,ip).ok;};
 // DHCP via relay from the central server, gateway = HSRP virtual IP
 const a1=hostAddressOf(b.devices.find(d=>d.id==='pca1')!),a2=hostAddressOf(b.devices.find(d=>d.id==='pca2')!),b1=hostAddressOf(b.devices.find(d=>d.id==='pcb1')!);
 assert.match(a1.ip??'',/^10\.10\.10\.1\d\d$/);assert.equal(a1.gateway,'10.10.10.1');assert.equal(a1.dns,'10.100.0.10');
 assert.match(a2.ip??'',/^10\.10\.20\.1\d\d$/);assert.match(b1.ip??'',/^10\.20\.30\.1\d\d$/);assert.equal(b1.gateway,'10.20.30.1');
 // OSPF adjacencies FULL and inter-area routes
 const nb=show(b,'core1','show ip ospf neighbor',rt);for(const rid of ['10.255.0.2','10.255.1.1','10.255.1.2','10.255.2.1','10.255.2.2','10.255.3.1','10.255.3.2','10.255.4.1'])assert.match(nb,new RegExp(`${rid.replace(/\./g,'\\.')}\\s+\\d+\\s+FULL`),`CORE1 ↔ ${rid}`);
 const ra=show(b,'da1','show ip route',rt);assert.match(ra,/O IA\s+10\.20\.30\.0\/24/,'site B VLAN is inter-area from area 1');assert.match(ra,/O IA\s+10\.100\.0\.0\/24/);assert.match(ra,/O\s+10\.10\.20\.0\/24|C\s+10\.10\.20\.0\/24/);assert.match(ra,/O\*E2\s+0\.0\.0\.0\/0/);assert.match(ra,/Gateway of last resort is 10\.0\.1\.\d to network 0\.0\.0\.0/);
 assert.match(show(b,'agg1','show ip ospf neighbors',rt),/FULL/);assert.match(show(b,'accb1','show lacp interfaces',rt),/ae0[\s\S]*Collecting distributing/);
 assert.match(show(b,'da1','show standby brief',rt),/Vl10\s+10\s+110 P Active\s+local\s+10\.10\.10\.3\s+10\.10\.10\.1/);
 assert.match(show(b,'da1','show etherchannel summary',rt),/Po1\(SU\)\s+LACP\s+Gi1\/0\/23\(P\) Gi1\/0\/24\(P\)/);
 // end to end across sites, DC and internet (NAT)
 for(const [f,t] of [['pca1',b1.ip!],['pcb1',a1.ip!],['pca2','10.100.200.10'],['pcb1','10.100.0.10'],['pca1','8.8.8.8'],['pcb1','8.8.8.8']] as const)assert.ok(ping(f,t),`${f} → ${t}`);
 assert.match(host(b,'pca1',['nslookup www.corp.example'],rt).out,/Address:  10\.100\.200\.10/);
 assert.match(host(b,'pcb1',['curl http://www.corp.example'],rt).out,/<html>/i);
 assert.equal(rt.request(b,'pca1',{app:'ssh',target:'10.255.0.1',user:'netops',password:'N3tops!'}).app.ok,true,'SSH to CORE1 loopback');
 assert.equal(rt.request(b,'pca1',{app:'telnet',target:'10.255.0.1'}).app.ok,false,'telnet refused (transport input ssh)');
 assert.equal(rt.request(b,'core1',{app:'ntp',target:'10.100.0.10'}).app.ok,true,'NTP from CORE1');
 assert.equal(rt.request(b,'da1',{app:'syslog',target:'10.100.0.10'}).app.ok,true,'syslog from DA1');
 assert.match(show(b,'fw','show ip nat translations',rt),/203\.0\.113\.2/);
 // failover 1: ACC-A1 uplink to DA1 down → traffic via DA2 + the LACP trunk
 let f=cli(b,'acca1',['configure terminal','interface Gi1/0/23','shutdown','end'],rt);assert.ok(ping('pca1',b1.ip!),'after ACC-A1→DA1 uplink shut');
 // failover 2: one member of the DA1–DA2 bundle down, and CORE1↔DA1 down
 f=cli(f.b,'da1',['configure terminal','interface Gi1/0/24','shutdown','interface Te1/1/1','shutdown','end'],rt);b=f.b;assert.ok(ping('pca1','10.100.200.10'),'after bundle member + core link shut');
 assert.match(show(b,'da1','show etherchannel summary',rt),/Gi1\/0\/24\(D\)/);
 // failover 3: DA1 powered off → DA2 becomes HSRP active; hosts keep the same gateway
 b={...b,devices:b.devices.map(d=>d.id==='da1'?{...d,power:false}:d)};
 assert.match(show(b,'da2','show standby brief',rt),/Vl10\s+10\s+90 P Active/);assert.ok(ping('pca1','8.8.8.8'),'after DA1 failure (HSRP failover)');
});
