/* Firewall CLIs: FortiOS (FortiGate) and PAN-OS (Palo Alto) configured natively, enforcing zone policy:
   inter-zone default deny, stateful return traffic, intra-zone allow (PAN-OS), source NAT to the internet. */
import assert from 'node:assert/strict';

import {dev,board,link,cli,host,show,newRt} from './enterprise-kit.ts';

function lab(fwModel:string,fwKind:'firewall'='firewall'){
 let b=board([dev(fwKind,'fw','FW',fwModel),dev('router','isp','ISP','c8300-2n2s-4t2x'),dev('workstation','pc','PC1','optiplex-7010t'),dev('server','srv','DMZ-WEB','r660'),dev('server','web','INET-WEB','r660')]);
 return b;
}
{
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

 const x=rt.ping(b,'pc','198.51.100.10');console.log(x.output.join('\n'));console.log(x.events.filter((e:any)=>e.action==='drop').map((e:any)=>e.reason).join('\n'));
 const n:any=b.devices.find(d=>d.id==='fw')!.net;console.log(JSON.stringify(n.acls,null,0).slice(0,1500));console.log(JSON.stringify(n.nat),JSON.stringify(n.ifaces));
}