/* Firewall CLIs: FortiOS (FortiGate) and PAN-OS (Palo Alto) configured natively, enforcing zone policy:
   inter-zone default deny, stateful return traffic, intra-zone allow (PAN-OS), source NAT to the internet. */
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {dev,board,link,cli,host,show,newRt} from './enterprise-kit.ts';

function lab(fwModel:string,fwKind:'firewall'='firewall'){
 let b=board([dev(fwKind,'fw','FW',fwModel),dev('router','isp','ISP','c8300-2n2s-4t2x'),dev('workstation','pc','PC1','optiplex-7010t'),dev('server','srv','DMZ-WEB','r660'),dev('server','web','INET-WEB','r660')]);
 return b;
}
test('FortiOS: interfaces, static route, DHCP server, policy with NAT; default deny between interfaces; stateful replies',()=>{
 const rt=newRt();let b=lab('fortigate-100f');
 b=link(b,'fw','wan1','isp','Gi0/0/0');b=link(b,'fw','port1','pc','Ethernet');b=link(b,'fw','port2','srv','eno1');b=link(b,'isp','Gi0/0/1','web','eno1');
 const errors:string[]=[];const C=(id:string,l:string[])=>{const r=cli(b,id,l,rt);b=r.b;errors.push(...r.errors);return r.out;};
 C('isp',['configure terminal','interface Gi0/0/0','ip address 203.0.113.1 255.255.255.252','no shutdown','interface Gi0/0/1','ip address 198.51.100.1 255.255.255.0','no shutdown','end']);
 const fo=C('fw',['config system global','set hostname FGT1','end',
  'config system interface','edit "wan1"','set ip 203.0.113.2 255.255.255.252','set allowaccess ping','set role wan','next','edit "port1"','set ip 192.168.1.1 255.255.255.0','set allowaccess ping https ssh','set alias LAN','next','edit "port2"','set ip 172.16.0.1 255.255.255.0','set allowaccess ping','set alias DMZ','next','end',
  'config router static','edit 1','set gateway 203.0.113.1','set device "wan1"','next','end',
  'config firewall address','edit "DMZ-WEB"','set subnet 172.16.0.10 255.255.255.255','next','end',
  'config system dhcp server','edit 1','set default-gateway 192.168.1.1','set netmask 255.255.255.0','set interface "port1"','set dns-server1 8.8.8.8','config ip-range','edit 1','set start-ip 192.168.1.110','set end-ip 192.168.1.210','next','end','next','end',
  'config firewall policy','edit 1','set name "LAN-to-WAN"','set srcintf "port1"','set dstintf "wan1"','set srcaddr "all"','set dstaddr "all"','set action accept','set schedule "always"','set service "ALL"','set nat enable','next',
  'edit 2','set name "LAN-to-DMZ-web"','set srcintf "port1"','set dstintf "port2"','set srcaddr "all"','set dstaddr "DMZ-WEB"','set action accept','set schedule "always"','set service "HTTP" "PING"','next','end',
  'config system admin','edit "netops"','set accprofile "super_admin"','set password N3tops!','next','end',
  'config system ntp','set ntpsync enable','set type custom','config ntpserver','edit 1','set server "10.99.0.10"','next','end','end',
  'config log syslogd setting','set status enable','set server "10.99.0.10"','end']);
 assert.deepEqual(errors,[],fo);
 const fw=b.devices.find(d=>d.id==='fw')!;assert.equal(fw.name,'FGT1');
 let r=host(b,'srv',['ip addr add 172.16.0.10/24 dev eno1','ip route add default via 172.16.0.1','systemctl enable --now nginx'],rt);b=r.b;
 r=host(b,'web',['ip addr add 198.51.100.10/24 dev eno1','ip route add default via 198.51.100.1'],rt);b=r.b;
 r=host(b,'pc',['ipconfig /renew'],rt);b=r.b;assert.match(r.out,/192\.168\.1\.110/);
 const ping=(f:string,ip:string)=>{rt.ping(b,f,ip,{count:1});return rt.ping(b,f,ip).ok;};
 assert.ok(ping('pc','192.168.1.1'),'LAN → FortiGate (allowaccess ping)');
 assert.ok(ping('pc','198.51.100.10'),'LAN → internet via NAT (policy 1)');
 assert.ok(ping('pc','172.16.0.10'),'LAN → DMZ web server (policy 2, PING)');
 assert.equal(rt.request(b,'pc',{app:'http',target:'172.16.0.10'}).app.ok,true,'LAN → DMZ HTTP allowed');
 assert.equal(ping('srv','192.168.1.110'),false,'DMZ → LAN denied (no policy)');
 assert.equal(ping('web','203.0.113.2'),true,'internet → wan1 ping allowed (allowaccess ping)');
 assert.equal(rt.request(b,'web',{app:'https',target:'203.0.113.2'}).app.ok,false,'internet → wan1 HTTPS admin refused (allowaccess ping only)');
 assert.match(show(b,'fw','show firewall policy',rt),/edit 1\n        set name "LAN-to-WAN"[\s\S]*set nat enable/);
 assert.match(show(b,'fw','get router info routing-table all',rt),/S\*\s+0\.0\.0\.0\/0 \[10\/0\] via 203\.0\.113\.1, wan1/);
 assert.match(show(b,'fw','get system status',rt),/Hostname: FGT1/);
 assert.match(show(b,'fw','execute ping 198.51.100.10',rt),/5 packets transmitted, 5 packets received/);
 assert.match(show(b,'fw','diagnose sys session list',rt),/192\.168\.1\.110:\d+->198\.51\.100\.10/);
 assert.match(show(b,'isp','show ip arp',rt)+show(b,'fw','get system session list',rt),/203\.0\.113\.2/);
 // errors look like FortiOS
 assert.match(cli(b,'fw',['config system interface','edit "port9"','set ip 999.1.1.1 255.255.255.0'],rt).out,/invalid ip address|Command fail/);
 assert.match(cli(b,'fw',['config firewall policy','edit 9','set srcintf "nope"'],rt).out,/entry not found in datasource/);
 assert.match(cli(b,'fw',['interface port1'],rt).out,/command parse error before 'interface'/);
});
test('PAN-OS: zones, security rules (inter-zone deny / intra-zone allow), NAT, commit validation',()=>{
 const rt=newRt();let b=lab('pa-3220');
 b=link(b,'fw','ethernet1/1','isp','Gi0/0/0');b=link(b,'fw','ethernet1/2','pc','Ethernet');b=link(b,'fw','ethernet1/3','srv','eno1');b=link(b,'isp','Gi0/0/1','web','eno1');
 const errors:string[]=[];const C=(id:string,l:string[])=>{const r=cli(b,id,l,rt);b=r.b;errors.push(...r.errors);return r.out;};
 C('isp',['configure terminal','interface Gi0/0/0','ip address 203.0.113.1 255.255.255.252','no shutdown','interface Gi0/0/1','ip address 198.51.100.1 255.255.255.0','no shutdown','end']);
 const bad=C('fw',['configure','set rulebase security rules R1 from trust to untrust source any destination any application any service application-default action allow','commit']);
 errors.length=0;assert.match(bad,/rules -> R1 -> from 'trust' is not a valid reference[\s\S]*Commit failed/);errors.length=0;
 const o=C('fw',['configure','set deviceconfig system hostname PA1','set network profiles interface-management-profile allow-ping ping yes',
  'set network interface ethernet ethernet1/1 layer3 ip 203.0.113.2/30','set network interface ethernet ethernet1/2 layer3 ip 192.168.1.1/24','set network interface ethernet ethernet1/2 layer3 interface-management-profile allow-ping',
  'set network interface ethernet ethernet1/3 layer3 ip 172.16.0.1/24','set network virtual-router default interface [ ethernet1/1 ethernet1/2 ethernet1/3 ]',
  'set zone untrust network layer3 ethernet1/1','set zone trust network layer3 ethernet1/2','set zone dmz network layer3 ethernet1/3',
  'set network virtual-router default routing-table ip static-route default destination 0.0.0.0/0 nexthop ip-address 203.0.113.1',
  'set rulebase nat rules outbound from trust to untrust source any destination any service any source-translation dynamic-ip-and-port interface-address interface ethernet1/1',
  'set rulebase security rules dmz-web from trust to dmz source any destination 172.16.0.10 application [ web-browsing ping ] service application-default action allow',
  'set network dhcp interface ethernet1/2 server ip-pool 192.168.1.100-192.168.1.199','set network dhcp interface ethernet1/2 server option gateway 192.168.1.1','set network dhcp interface ethernet1/2 server option subnet-mask 255.255.255.0',
  'commit','exit']);
 assert.deepEqual(errors,[],o);assert.match(o,/Configuration committed successfully/);
 let r=host(b,'srv',['ip addr add 172.16.0.10/24 dev eno1','ip route add default via 172.16.0.1','systemctl enable --now nginx'],rt);b=r.b;
 r=host(b,'web',['ip addr add 198.51.100.10/24 dev eno1','ip route add default via 198.51.100.1'],rt);b=r.b;
 r=host(b,'pc',['ipconfig /renew'],rt);b=r.b;assert.match(r.out,/192\.168\.1\.100/);
 const ping=(f:string,ip:string)=>{rt.ping(b,f,ip,{count:1});return rt.ping(b,f,ip).ok;};
 assert.ok(ping('pc','192.168.1.1'),'trust → interface (management profile ping)');
 assert.equal(ping('pc','198.51.100.10'),false,'trust → untrust denied: rule R1 was rejected, interzone-default deny');
 assert.ok(ping('pc','172.16.0.10'),'trust → dmz allowed by dmz-web');
 assert.equal(ping('srv','192.168.1.100'),false,'dmz → trust denied');
 C('fw',['configure','set rulebase security rules R1 from trust to untrust source any destination any application any service application-default action allow','commit','exit']);
 assert.ok(ping('pc','198.51.100.10'),'after commit: trust → untrust via NAT');
 assert.match(show(b,'fw','show session all',rt),/192\.168\.1\.100\[\d+\]\/trust\/1/);
 assert.match(show(b,'fw','show routing route',rt),/0\.0\.0\.0\/0\s+203\.0\.113\.1\s+10\s+A S/);
 assert.match(show(b,'fw','show interface all',rt),/ethernet1\/2\s+\d+\s+default\s+0\s+trust\s+192\.168\.1\.1\/24/);
 assert.match(show(b,'fw','test security-policy-match from dmz to trust source 172.16.0.10 destination 192.168.1.100 protocol 1',rt),/interzone-default[\s\S]*deny/);
 assert.match(show(b,'fw','test security-policy-match from trust to dmz source 192.168.1.100 destination 172.16.0.10 protocol 6 destination-port 80',rt),/dmz-web[\s\S]*action allow/);
 assert.match(show(b,'fw','ping source 192.168.1.1 host 198.51.100.10',rt),/5 packets transmitted, 5 received/);
 assert.match(show(b,'fw','show system info',rt),/hostname: PA1[\s\S]*model: PA-3220/i);
});
