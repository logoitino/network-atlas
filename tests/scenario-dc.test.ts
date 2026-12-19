/* DATA CENTER: 2-spine / 4-leaf Clos with an eBGP underlay and ECMP.
   Spines SP1/SP2 Minipack2 (SONiC + FRRouting, AS 65000), leaves LF1/LF2 Wedge 400 (SONiC), LF3 Arista 7368X4 (EOS), LF4 Nexus 93180 (NX-OS).
   Each leaf routes a /24 to one server rack host; everything is configured through each device's own CLI. */
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {dev,board,link,cli,host,show,newRt,type Rt} from './enterprise-kit.ts';
import type {Board} from '../src/board.ts';

const LEAVES=[{id:'lf1',name:'LF1',model:'wedge400',asn:65101},{id:'lf2',name:'LF2',model:'wedge400',asn:65102},{id:'lf3',name:'LF3',model:'arista-7368x4',asn:65103},{id:'lf4',name:'LF4',model:'nexus-93180yc-fx3',asn:65104}] as const;
const SERVERS=[{id:'s1',model:'grand-teton',nic:'eth0'},{id:'s2',model:'tioga-pass',nic:'eth0'},{id:'s3',model:'tioga-pass',nic:'eth0'},{id:'s4',model:'r660',nic:'ens3f0'}] as const;
// leaf uplink / server-facing port names per platform (SONiC Ethernet0/Ethernet4/Ethernet36; EOS Ethernet1/x/1; NX-OS Ethernet1/x)
const up=(leaf:string,k:number)=>leaf==='lf3'?`Ethernet1/${k+1}/1`:leaf==='lf4'?`Ethernet1/${49+k}`:`Ethernet${k*4}`;
const down=(leaf:string)=>leaf==='lf3'?'Ethernet1/10/1':leaf==='lf4'?'Ethernet1/10':'Ethernet36';
const spinePort=(j:number)=>`Ethernet${j*4}`;
const p2p=(k:number,j:number)=>({spine:`10.1.${k+1}.${j*2}`,leaf:`10.1.${k+1}.${j*2+1}`});

export function buildDc():Board{
 let b=board([dev('switch','sp1','SP1','minipack2'),dev('switch','sp2','SP2','minipack2'),...LEAVES.map(l=>dev('switch',l.id,l.name,l.model)),...SERVERS.map((s,i)=>dev('server',s.id,`SRV${i+1}`,s.model))]);
 LEAVES.forEach((l,j)=>{for(const k of [0,1])b=link(b,`sp${k+1}`,spinePort(j),l.id,up(l.id,k));b=link(b,l.id,down(l.id),SERVERS[j].id,SERVERS[j].nic);});
 return b;
}
export function configureDc(rt:Rt){
 let b=buildDc();const errors:string[]=[];
 const C=(id:string,lines:string[])=>{const r=cli(b,id,lines,rt);b=r.b;errors.push(...r.errors);return r.out;};
 for(const k of [0,1]){const sp=`sp${k+1}`;C(sp,[`sudo config hostname ${sp.toUpperCase()}`,
  ...LEAVES.map((_,j)=>`sudo config interface ip add ${spinePort(j)} ${p2p(k,j).spine}/31`),
  'vtysh','configure terminal','router bgp 65000',`bgp router-id 10.0.0.${k+1}`,
  ...LEAVES.map((l,j)=>`neighbor ${p2p(k,j).leaf} remote-as ${l.asn}`),'end','exit','sudo config save -y']);}
 LEAVES.forEach((l,j)=>{const srvNet=`10.10.${j+1}`;
  if(l.model==='wedge400')C(l.id,[`sudo config hostname ${l.name}`,
   ...[0,1].map(k=>`sudo config interface ip add ${up(l.id,k)} ${p2p(k,j).leaf}/31`),
   `sudo config interface ip add ${down(l.id)} ${srvNet}.1/24`,
   'vtysh','configure terminal',`router bgp ${l.asn}`,`bgp router-id 10.0.1.${j+1}`,
   ...[0,1].map(k=>`neighbor ${p2p(k,j).spine} remote-as 65000`),
   'address-family ipv4 unicast',`network ${srvNet}.0/24`,'end','exit','sudo config save -y']);
  else if(l.id==='lf3')C(l.id,['enable','configure terminal',`hostname ${l.name}`,'ip routing',
   ...[0,1].flatMap(k=>[`interface ${up(l.id,k)}`,'no switchport',`ip address ${p2p(k,j).leaf}/31`,'no shutdown','exit']),
   `interface ${down(l.id)}`,'no switchport',`ip address ${srvNet}.1/24`,'no shutdown','exit',
   `router bgp ${l.asn}`,`router-id 10.0.1.${j+1}`,'maximum-paths 4',...[0,1].map(k=>`neighbor ${p2p(k,j).spine} remote-as 65000`),`network ${srvNet}.0/24`,'end','write memory']);
  else C(l.id,['configure terminal',`hostname ${l.name}`,'feature bgp',
   ...[0,1].flatMap(k=>[`interface ${up(l.id,k)}`,'no switchport',`ip address ${p2p(k,j).leaf}/31`,'no shutdown','exit']),
   `interface ${down(l.id)}`,'no switchport',`ip address ${srvNet}.1/24`,'no shutdown','exit',
   `router bgp ${l.asn}`,`router-id 10.0.1.${j+1}`,'address-family ipv4 unicast',`network ${srvNet}.0/24`,'maximum-paths 4',
   ...[0,1].flatMap(k=>[`neighbor ${p2p(k,j).spine}`,'remote-as 65000','address-family ipv4 unicast','exit']),'end','copy running-config startup-config']);
 });
 SERVERS.forEach((s,j)=>{const r=host(b,s.id,[`ip addr add 10.10.${j+1}.10/24 dev ${s.nic}`,`ip route add default via 10.10.${j+1}.1`],rt);b=r.b;errors.push(...r.errors);});
 return {b,errors};
}

test('data center: SONiC/EOS/NX-OS spine-leaf with eBGP underlay, ECMP and link-failure reconvergence',()=>{
 const rt=newRt();let {b,errors}=configureDc(rt);
 assert.deepEqual(errors,[],'every CLI line accepted');
 const ping=(f:string,ip:string)=>{rt.ping(b,f,ip,{count:1});return rt.ping(b,f,ip).ok;};
 // BGP sessions
 const spSum=show(b,'sp1','show ip bgp summary',rt);assert.match(spSum,/Total number of neighbors 4/);for(const l of LEAVES)assert.match(spSum,new RegExp(`\\s${l.asn}\\s`));
 assert.match(show(b,'lf3','show ip bgp summary',rt),/10\.1\.1\.4\s+4\s+65000[\s\S]*10\.1\.2\.4\s+4\s+65000\s+\S+\s+\S+\s+\S+\s+0\s+0\s+\S+\s+3/);
 assert.match(show(b,'lf4','show ip bgp summary',rt),/BGP router identifier 10\.0\.1\.4, local AS number 65104[\s\S]*10\.1\.2\.6\s+4\s+65000/);
 // ECMP: each leaf reaches every remote rack via both spines
 const r3=show(b,'lf3','show ip route',rt);assert.match(r3,/B E\s+10\.10\.1\.0\/24 \[20\/0\] via 10\.1\.1\.4, \S+\n\s+via 10\.1\.2\.4, /); /* EOS ECMP format */
 assert.match(show(b,'lf1','show ip route',rt),/B>\*\s+10\.10\.4\.0\/24 \[20\/0\] via 10\.1\.1\.0, Ethernet0[\s\S]*\*\s+via 10\.1\.2\.0, Ethernet4/);
 assert.match(show(b,'lf3','show ip bgp',rt),/\*>\s+10\.10\.3\.0\/24\s+0\.0\.0\.0/);
 assert.match(show(b,'lf4','show running-config',rt),/router bgp 65104\n  router-id 10\.0\.1\.4\n  neighbor 10\.1\.1\.6\n    remote-as 65000/);
 // server-to-server across leaves (all pairs)
 for(let a=0;a<4;a++)for(let z=0;z<4;z++)if(a!==z)assert.ok(ping(SERVERS[a].id,`10.10.${z+1}.10`),`SRV${a+1} → SRV${z+1}`);
 assert.match(host(b,'s1',['traceroute 10.10.4.10'],rt).out,/10\.1\.\d\.0[\s\S]*10\.10\.4\.10/);
 // failure: SP1 ↔ LF1 link down on the spine → LF1 keeps one ECMP path via SP2, everything still reachable
 const f=cli(b,'sp1',['sudo config interface shutdown Ethernet0'],rt);b=f.b;assert.deepEqual(f.errors,[]);
 assert.match(show(b,'sp1','show ip bgp summary',rt),/Active/);
 const lf1=show(b,'lf1','show ip route',rt);assert.match(lf1,/B>\*\s+10\.10\.4\.0\/24 \[20\/0\] via 10\.1\.2\.0, Ethernet4/);
 for(const z of [2,3,4])assert.ok(ping('s1',`10.10.${z}.10`),`SRV1 → SRV${z} after SP1–LF1 failure`);
 // whole spine down → still fully reachable through SP2
 b={...b,devices:b.devices.map(d=>d.id==='sp2'?d:d.id==='sp1'?{...d,power:false}:d)};
 for(let a=1;a<4;a++)assert.ok(ping(SERVERS[a].id,'10.10.1.10'),`SRV${a+1} → SRV1 with SP1 powered off`);
});

test('eBGP between Junos (MX204, set/commit with policy export) and IOS-XE (C8300) — routes exchanged and pingable',()=>{
 const rt=newRt();let b=board([dev('router','mx','MX1','mx204'),dev('router','ce','CE1','c8300-2n2s-4t2x'),dev('server','h1','H1','r660'),dev('server','h2','H2','r660')]);
 b=link(b,'mx','xe-0/1/0','ce','Te0/0/4');b=link(b,'mx','xe-0/1/1','h1','ens3f0');b=link(b,'ce','Gi0/0/1','h2','eno1');const errors:string[]=[];
 const C=(id:string,l:string[])=>{const r=cli(b,id,l,rt);b=r.b;errors.push(...r.errors);};
 C('mx',['configure','set interfaces xe-0/1/0 unit 0 family inet address 192.0.2.1/30','set interfaces xe-0/1/1 unit 0 family inet address 172.16.1.1/24','set routing-options autonomous-system 64512',
  'set policy-options policy-statement LAN term 1 from route-filter 172.16.1.0/24 exact','set policy-options policy-statement LAN term 1 then accept',
  'set protocols bgp group CE type external','set protocols bgp group CE peer-as 64513','set protocols bgp group CE neighbor 192.0.2.2','set protocols bgp group CE export LAN','commit and-quit']);
 C('ce',['configure terminal','interface Te0/0/4','ip address 192.0.2.2 255.255.255.252','no shutdown','interface Gi0/0/1','ip address 172.16.2.1 255.255.255.0','no shutdown','exit',
  'router bgp 64513','bgp router-id 2.2.2.2','neighbor 192.0.2.1 remote-as 64512','network 172.16.2.0 mask 255.255.255.0','end','write memory']);
 for(const [h,n,gw] of [['h1','ens3f0','172.16.1'],['h2','eno1','172.16.2']] as const){const r=host(b,h,[`ip addr add ${gw}.10/24 dev ${n}`,`ip route add default via ${gw}.1`],rt);b=r.b;errors.push(...r.errors);}
 assert.deepEqual(errors,[]);
 assert.match(show(b,'mx','show bgp summary',rt),/192\.0\.2\.2\s+64513[\s\S]*Establ/);
 assert.match(show(b,'ce','show ip bgp summary',rt),/192\.0\.2\.1\s+4\s+64512\s+\S+\s+\S+\s+\S+\s+0\s+0\s+\S+\s+1/);
 assert.match(show(b,'ce','show ip route',rt),/B\s+172\.16\.1\.0\/24 \[20\/0\] via 192\.0\.2\.1/);
 assert.match(show(b,'ce','show running-config',rt),/router bgp 64513\n bgp router-id 2\.2\.2\.2\n neighbor 192\.0\.2\.1 remote-as 64512\n network 172\.16\.2\.0 mask 255\.255\.255\.0/);
 assert.match(show(b,'mx','show configuration | display set',rt),/set protocols bgp group EBGP neighbor 192\.0\.2\.2 peer-as 64513/);
 rt.ping(b,'h1','172.16.2.10',{count:1});assert.ok(rt.ping(b,'h1','172.16.2.10').ok,'H1 → H2 across eBGP');
});
