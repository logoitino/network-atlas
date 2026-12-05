import type {Exercise} from './types.ts';
import {board,dev,host,wire,pass,fail,problems,net,hasRoute,type ExerciseModule} from './kit.ts';
import {ip2n} from '../cli/common.ts';

export const exercise:Exercise={
 id:'dhcp-relay',title:'DHCP server and relay (ip helper-address)',level:'Core',track:'Services',minutes:20,
 summary:'R1 hands out addresses for a VLAN it is not attached to. Build the pool on R1 and relay the broadcasts from DSW1 with ip helper-address.',
 concept:'DHCP hands out addresses automatically; a relay (ip helper-address) forwards requests to a server on another subnet.',
 objectives:['Create a DHCP pool with default-router and DNS options','Exclude statically used addresses','Relay DHCP across a routed hop with ip helper-address','Renew a lease from a Windows host'],
 setup:()=>board([
  dev('r1','router','R1',580,100,{net:{ifaces:{Cu1:{ip:'10.1.0.1',mask:'255.255.255.252'}}}}),
  dev('dsw1','switch','DSW1',580,290,{portProfiles:{Cu1:{mode:'access',vlan:10}},net:{ipRouting:true,vlans:{'10':'USERS'},svis:{'10':{ip:'10.1.10.1',mask:'255.255.255.0'}},ifaces:{Cu24:{routed:true,ip:'10.1.0.2',mask:'255.255.255.252'}}}}),
  host('pc1','PC1',580,480),
 ],[wire('c1','pc1','Cu1','dsw1','Cu1','cat6-ethernet'),wire('c3','dsw1','Cu24','r1','Cu1','cat6-ethernet')]),
 tasks:[
  {id:'exclude',title:'On R1, exclude 10.1.10.1–10.1.10.10 from DHCP',why:'Gateways, printers and servers keep static addresses; the server must never lease them.',
   check:({board:b})=>{const n=net(b,'r1');const ex=[...(n.dhcpExcluded??[]),...(n.dhcpPools??[]).flatMap(p=>p.excluded??[])];return ex.some(e=>e==='10.1.10.1-10.1.10.10')||['10.1.10.1','10.1.10.10'].every(a=>ex.includes(a))?pass():fail('10.1.10.1 – 10.1.10.10 is not excluded.');},
   hint:'ip dhcp excluded-address 10.1.10.1 10.1.10.10.',solution:[{device:'r1',mode:'cli',lines:['configure terminal','ip dhcp excluded-address 10.1.10.1 10.1.10.10','end']}],focus:{device:'r1'}},
  {id:'pool',title:'Create DHCP pool USERS: 10.1.10.0/24, default-router 10.1.10.1, dns-server 10.1.0.53',
   check:({board:b})=>{const p=(net(b,'r1').dhcpPools??[]).find(x=>x.network==='10.1.10.0');return problems([!p&&'R1 has no pool for 10.1.10.0/24.',p&&p.mask!=='255.255.255.0'&&'The pool mask should be 255.255.255.0.',p&&p.gateway!=='10.1.10.1'&&'default-router must be 10.1.10.1 (the DSW1 SVI).',p&&p.dns!=='10.1.0.53'&&'dns-server should be 10.1.0.53.']);},
   hint:'ip dhcp pool USERS → network 10.1.10.0 255.255.255.0 → default-router 10.1.10.1 → dns-server 10.1.0.53.',
   solution:[{device:'r1',mode:'cli',lines:['configure terminal','ip dhcp pool USERS','network 10.1.10.0 255.255.255.0','default-router 10.1.10.1','dns-server 10.1.0.53','end']}],focus:{device:'r1'}},
  {id:'return',title:'Give R1 a route back to 10.1.10.0/24 via DSW1 (10.1.0.2)',why:'The relayed DISCOVER arrives from 10.1.10.1; R1 must route its OFFER back to that subnet.',
   check:({board:b})=>hasRoute(b,'r1','10.1.10.0','S').some(r=>r.nextHop==='10.1.0.2')?pass():fail('R1 has no static route to 10.1.10.0/24 via 10.1.0.2.'),
   hint:'ip route 10.1.10.0 255.255.255.0 10.1.0.2.',solution:[{device:'r1',mode:'cli',lines:['configure terminal','ip route 10.1.10.0 255.255.255.0 10.1.0.2','end']}],focus:{device:'r1',port:'Cu1'}},
  {id:'helper',title:'Relay DHCP on DSW1 interface Vlan10 to R1 (ip helper-address 10.1.0.1)',why:'DHCPDISCOVER is a broadcast and routers do not forward broadcasts; the helper turns it into a unicast to the server.',
   check:({board:b})=>{const n=net(b,'dsw1') as {helpers?:Record<string,string[]>;svis?:Record<string,{helper?:string[]}>};return [...(n.helpers?.Vlan10??[]),...(n.svis?.['10']?.helper??[])].includes('10.1.0.1')?pass():fail('interface Vlan10 has no ip helper-address 10.1.0.1.');},
   hint:'interface vlan 10 → ip helper-address 10.1.0.1.',solution:[{device:'dsw1',mode:'cli',lines:['configure terminal','interface vlan 10','ip helper-address 10.1.0.1','end']}],focus:{device:'dsw1'}},
  {id:'lease',title:'Renew PC1\'s address and confirm a lease from R1',why:'DORA: Discover, Offer, Request, Acknowledge — relayed both ways by DSW1.',
   check:({board:b})=>{const l=net(b,'pc1').lease;if(!l)return fail('PC1 has no DHCP lease yet — run ipconfig /renew.');const n=ip2n(l.ip);return problems([l.server!=='10.1.0.1'&&`Lease came from ${l.server}, not R1.`,!(n>ip2n('10.1.10.10')&&n<ip2n('10.1.10.255'))&&`Leased ${l.ip} is outside 10.1.10.11–254.`,l.gateway!=='10.1.10.1'&&'Lease has the wrong default gateway.']);},
   hint:'On PC1: ipconfig /renew, then ipconfig /all.',solution:[{device:'pc1',mode:'host',lines:['ipconfig /renew']}],focus:{device:'pc1',port:'Cu1'}},
 ],
 debrief:'A central DHCP server serves remote VLANs as long as each gateway relays to it and the server can route back.',
};
export default {exercise} satisfies ExerciseModule;
