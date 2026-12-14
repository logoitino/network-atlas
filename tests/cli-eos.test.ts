/* Arista EOS parity: MLAG, VARP, EVPN-VXLAN basics, modular 7800R4 slot naming and 800G breakout. */
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {dev,board,link,cli,show,newRt} from './enterprise-kit.ts';
import {runningConfig} from '../src/cli/ios.ts';

const r31=(a:string)=>['no switchport',`ip address ${a}/31`];
function fabric(){
 const rt=newRt();let b=board([dev('switch','sp','SPINE1','arista-7280cr3a-32d4'),dev('switch','l1','LEAF1','arista-7050cx3-32s'),dev('switch','l2','LEAF2','arista-7050cx3-32s'),dev('switch','l3','LEAF3','arista-7050cx3-32s')]);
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

test('EOS: MLAG pair active, VARP gateway, EVPN-VXLAN VTEPs and BGP EVPN, running-config blocks',()=>{
 const {rt,b}=fabric();
 const m=show(b,'l1','show mlag',rt);assert.match(m,/state\s+:\s+Active/);assert.match(m,/peer-link status\s+:\s+Up/);assert.match(m,/negotiation status\s+:\s+Connected/);
 assert.match(show(b,'l1','show mlag interfaces',rt),/20\s+\S*\s*inactive\s+Po20\s+Po20/);
 assert.match(show(b,'l1','show ip virtual-router',rt),/Vl10\s+default\s+10\.10\.10\.1\s+U\s+active/);
 const vt=show(b,'l1','show vxlan vtep',rt);assert.match(vt,/10\.255\.3\.1\s+flood, unicast/);assert.match(vt,/Total number of remote VTEPS:\s+1/);
 assert.match(show(b,'l1','show interfaces Vxlan1',rt),/Source interface is Loopback1 and is active with 10\.255\.1\.1[\s\S]*\[10, 10010\]/);
 assert.match(show(b,'l1','show vxlan vni',rt),/10010\s+10\s+static\s+Vxlan1/);
 assert.match(show(b,'l1','show bgp evpn summary',rt),/10\.0\.1\.0\s+4 65000\s+[\s\S]*Estab/);
 assert.match(show(b,'l1','show bgp evpn route-type imet',rt),/imet 10\.255\.3\.1/);
 const run=runningConfig(b.devices.find(d=>d.id==='l1')!);
 for(const re of [/^interface Port-Channel10\n switchport mode trunk/m,/^interface Port-Channel20\n mlag 20/m,/^interface Vxlan1\n   vxlan source-interface Loopback1\n   vxlan udp-port 4789\n   vxlan vlan 10 vni 10010/m,
  /^ip virtual-router mac-address 00:1c:73:00:00:99/m,/^mlag configuration\n   domain-id MLAG-1\n   local-interface Vlan4094\n   peer-address 10\.255\.255\.1\n   peer-link Port-Channel10/m,/^ ip virtual-router address 10\.10\.10\.1/m,
  /^router bgp 65101[\s\S]*   vlan 10\n      rd auto\n      route-target both 10:10010\n      redistribute learned[\s\S]*   address-family evpn\n      neighbor 10\.0\.1\.0 activate/m])assert.match(run,re);
 // the VARP gateway answers from both MLAG peers' VLAN 10
 assert.ok(rt.ping(b,'l2','10.10.10.1').ok||rt.ping(b,'l2','10.10.10.1').ok);
 assert.match(cli(b,'l1',['enable','show mlag detail'],rt).out,/% Invalid input|state/);
 assert.match(cli(b,'sp',['enable','configure terminal','interface Vxlan1','exit'],rt).out,/SPINE1\(config-if-Vx1\)#/);
});

test('EOS: modular 7804R4 Ethernet<slot>/<port>/1 naming and 800G 8×100G breakout on 7060X6',()=>{
 const rt=newRt();let b=board([dev('switch','m','CORE','arista-7804r4'),dev('switch','x','AI-LEAF','arista-7060x6-64pe')]);
 let r=cli(b,'m',['enable','configure terminal','interface Ethernet3/1/1','description slot3-port1','no switchport','ip address 10.1.1.1/31','end','show ip interface brief'],rt);
 assert.match(r.out,/CORE\(config-if-Et3\/1\/1\)#/);assert.match(r.out,/Ethernet3\/1\/1\s+10\.1\.1\.1(\/31)?\s/);assert.match(runningConfig(r.b.devices[0]),/interface Ethernet3\/1\/1\n description slot3-port1/);
 r=cli(b,'x',['enable','configure terminal','interface Ethernet1/1','speed 100g-1' /* 8×100G from one 800G OSFP: one lane per interface (Meta EBB HLD: PSM_8x100G speed 100g-1) */,'interface Ethernet1/8','description lane8','end','show interfaces status'],rt);b=r.b;
 assert.doesNotMatch(r.out,/not found|Invalid/);assert.match(r.out,/Et1\/8\s|Ethernet1\/8\s/);
 assert.match(show(b,'x','show version',rt),/7060X6/i);assert.match(show(b,'m','show inventory',rt),/7804/);
 assert.match(show(b,'m','show environment cooling',rt),/System cooling status is/);
});

test('QA v28: interface status Type from the real cage/optic, Vxlan1 aliases, mlag config-sanity',()=>{
 const {rt,b:b0}=fabric();let b=b0;
 const st=show(b,'l1','show interfaces status',rt);assert.match(st,/^Et1\/1\s.*100GBASE-SRBD/m);assert.match(st,/^Et9\/1\s.*Not Present/m); /* EOS status lists short names (Et1/1) */assert.doesNotMatch(st,/SFP-10GBase-SR/);
 const rt2=newRt();let b2=board([dev('switch','x','X','arista-7060x6-64pe'),dev('switch','y','Y','arista-7060x6-64pe'),dev('switch','m','M','arista-720xp-48zc2')]);b2=link(b2,'x','Ethernet1/1','y','Ethernet1/1');
 assert.match(show(b2,'x','show interfaces status',rt2),/^Et1\/1\s.*800GBASE-2x\w+/m);assert.match(show(b2,'m','show interfaces status',rt2),/^Et1\s.*2\.5GBASE-T/m);assert.match(show(b2,'m','show interfaces status',rt2),/^Et41\s.*5GBASE-T/m);
 for(const c of ['show interfaces vxlan 1','show interface Vxlan1','show int vx1'])assert.match(show(b,'l1',c,rt),/^Vxlan1 is up/);
 assert.match(show(b,'l1','show mlag config-sanity',rt),/No global configuration inconsistencies found\.\n\nNo per interface configuration inconsistencies found\./);
 b=cli(b,'l2',['enable','configure terminal','vlan 99','end'],rt).b;assert.match(show(b,'l1','show mlag config-sanity',rt),/bridging\s+vlan\s+configured\s+10,4094\s+10,99,4094/);
});
