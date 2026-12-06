/* Arista EOS parity: MLAG, VARP, EVPN-VXLAN basics, modular 7800R4 slot naming and 800G breakout. */
import assert from 'node:assert/strict';

import {dev,board,link,cli,show,newRt} from './enterprise-kit.ts';
import {runningConfig} from '../src/cli/ios.ts';

const r31=(a:string)=>['no switchport',`ip address ${a}/31`];
function fabric(){
 const rt=newRt();let b=board([dev('switch','sp','SPINE1','arista-7280cr3a-32d4'),dev('switch','l1','LEAF1','arista-7050cx3-32s'),dev('switch','l2','LEAF2','arista-7050cx3-32s'),dev('switch','l3','LEAF3','arista-7050dx4-32s')]);
 b=link(b,'l1','Ethernet1/1','l2','Ethernet1/1');b=link(b,'l1','Ethernet2/1','sp','Ethernet1/1');b=link(b,'l2','Ethernet2/1','sp','Ethernet2/1');b=link(b,'l3','Ethernet1/1','sp','Ethernet3/1');
 b=cli(b,'sp',['enable','configure terminal','hostname SPINE1','ip routing','interface Ethernet1/1',...r31('10.0.1.0'),'interface Ethernet2/1',...r31('10.0.2.0'),'interface Ethernet3/1',...r31('10.0.3.0'),'interface Loopback0','ip address 10.255.0.1/32',
  'router bgp 65000','router-id 10.255.0.1','neighbor 10.0.1.1 remote-as 65101','neighbor 10.0.2.1 remote-as 65101','neighbor 10.0.3.1 remote-as 65103','address-family evpn','neighbor 10.0.1.1 activate','neighbor 10.0.2.1 activate','neighbor 10.0.3.1 activate','end'],rt).b;
 for(const [id,up,lo,svi,asn] of [['l1','10.0.1.1','10.255.1.1','10.10.10.2',65101],['l2','10.0.2.1','10.255.1.1','10.10.10.3',65101],['l3','10.0.3.1','10.255.3.1','10.30.30.1',65103]] as const){
  const mlag=id!=='l3'?['vlan 4094','name MLAG-PEER','interface Vlan4094',`ip address 10.255.255.${id==='l1'?0:1}/31`,'interface Ethernet1/1','channel-group 10 mode active','interface Port-Channel10','switchport mode trunk','exit',
   'mlag configuration','domain-id MLAG-1','local-interface Vlan4094',`peer-address 10.255.255.${id==='l1'?1:0}`,'peer-link Port-Channel10','reload-delay mlag 300','exit','ip virtual-router mac-address 00:1c:73:00:00:99',
   'interface Port-Channel20','mlag 20','exit']:[];
  b=cli(b,id,['enable','configure terminal',`hostname ${id.toUpperCase().replace('L','LEAF')}`,'ip routing','vlan 10','name SERVERS',...mlag,`interface Vlan10`,`ip address ${svi}/24`,...(id!=='l3'?['ip virtual-router address 10.10.10.1']:[]),
   `interface ${id==='l3'?'Ethernet1/1':'Ethernet2/1'}`,...r31(up),'interface Loopback1',`ip address ${lo}/32`,
   'interface Vxlan1','vxlan source-interface Loopback1','vxlan udp-port 4789','vxlan vlan 10 vni 10010','exit',
   `router bgp ${asn}`,`router-id ${lo}`,`neighbor ${up.replace(/\d+$/,x=>String(+x-1))} remote-as 65000`,`network ${lo}/32`,'vlan 10','rd auto','route-target both 10:10010','redistribute learned','exit','address-family evpn',`neighbor ${up.replace(/\d+$/,x=>String(+x-1))} activate`,'end'],rt).b;}
 return {rt,b};
}

const {rt,b}=fabric();console.log(show(b,'l1','show ip bgp summary',rt));console.log(show(b,'l1','show ip route',rt));console.log(show(b,'sp','show ip bgp summary',rt));
let r=cli(board([dev('switch','m','CORE','arista-7804r4')]),'m',['enable','configure terminal','interface Ethernet3/1/1','description slot3-port1','no switchport','ip address 10.1.1.1/31','end','show ip interface brief'],rt);console.log(r.out.slice(-1500));
console.log(r.out.split('\n').filter(l=>/3\/1\/1/.test(l)).join('\n'));const f=fabric();console.log(show(f.b,'l3','show ip interface brief',f.rt).split('\n').slice(0,5).join('\n'));console.log(f.b.cables.length, f.b.cables.map(c=>c.a.device+':'+c.a.port+'-'+c.b.device+':'+c.b.port+' '+c.type).join('\n'));
console.log('----');console.log(show(f.b,'l1','show ip route',f.rt).split('\n').filter(l=>/^[BC]/.test(l)).join('\n'));console.log(show(f.b,'sp','show ip bgp summary',f.rt).split('\n').slice(-3).join('\n'));
console.log(cli(board([dev('switch','x','AI','arista-7060x6-64pe')]),'x',['enable','configure terminal','interface Ethernet1/1','speed 100g-8','interface Ethernet1/1/8','end'],f.rt).out);
console.log('====');console.log(show(f.b,'l3','show ip interface brief',f.rt).split('\n').slice(0,4).join('\n'));console.log(f.b.cables.map(c=>c.type).join());console.log(show(f.b,'l3','show ip bgp summary',f.rt));
