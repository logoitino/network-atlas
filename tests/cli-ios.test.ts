import assert from 'node:assert/strict';
import {test} from 'node:test';
import {blank,make,type Board,type Device} from '../src/board.ts';
import {runLiveCli,initialCli,cliPrompt,autocompleteCli,type CliSession} from '../src/manage.ts';
import {runHostCommand} from '../src/hostShell.ts';
import type {NetRuntime,SimResult} from '../src/net/types.ts';

const ok:SimResult={ok:true,events:[],output:[]};
export const stubRt=(over:Partial<NetRuntime>={}):NetRuntime=>({
 ping:()=>ok,traceroute:()=>({ok:true,events:[],output:['1 10.0.10.1','2 10.0.20.12']}),
 dhcpRenew:(b,id)=>({board:{...b,devices:b.devices.map(d=>d.id===id?{...d,net:{...d.net,lease:{ip:'10.0.10.50',mask:'255.255.255.0',gateway:'10.0.10.1',dns:'10.0.10.5',server:'10.0.10.1'}}}:d)},result:ok}),
 arp:()=>[{ip:'10.0.10.1',mac:'02:aa:bb:cc:dd:01',iface:'Cu1',age:1,type:'dynamic'}],clearArp:()=>{},
 macTable:()=>[],routes:()=>[],ipBrief:()=>[],stp:()=>({rootBridge:{},ports:[]}),ospfNeighbors:()=>[],
 resolve:(_b,n)=>n==='srv1'?'10.0.20.12':undefined,
 hostAddress:(_b,id)=>{const d=_b.devices.find(x=>x.id===id)!;const l=d.net?.lease;const h=d.net?.host;return h?.mode==='static'?{...h,mode:'static'}:l?{ip:l.ip,mask:l.mask,gateway:l.gateway,dns:l.dns,mode:'dhcp'}:{mode:'dhcp'};},
 ...over,
});
function lab(){const sw={...make('switch',0),id:'sw',name:'SW1'},r={...make('router',1),id:'r1',name:'R1',modelKey:'c8300-2n2s-4t2x' as const},ws={...make('workstation',2),id:'ws',name:'PC1'},srv={...make('server',3),id:'srv',name:'srv1'};
 const b:Board={...blank(),devices:[sw,r,ws,srv],cables:[{id:'c1',a:{device:'ws',port:'Cu1'},b:{device:'sw',port:'Cu1'},media:'copper',type:'cat6-ethernet'},{id:'c2',a:{device:'srv',port:'Cu2'},b:{device:'sw',port:'Cu2'},media:'copper',type:'cat6-ethernet'}]};return b;}
function run(b:Board,id:string,lines:string[],s:CliSession=initialCli,rt?:NetRuntime){let out='';for(const l of lines){const r=runLiveCli(b,id,s,l,rt);b=r.board;s=r.session;out+=r.output+'\n';}return {b,s,out,d:b.devices.find(x=>x.id===id)!};}

test('IOS modes, prompts, enable/disable and exit/end',()=>{
 const b=lab(),sw=b.devices[0];
 assert.equal(cliPrompt(sw,initialCli),'SW1#');
 let r=run(b,'sw',['disable']);assert.equal(cliPrompt(r.d,r.s),'SW1>');
 r=run(r.b,'sw',['enable','conf t'],r.s);assert.equal(cliPrompt(r.d,r.s),'SW1(config)#');
 r=run(r.b,'sw',['int g1/0/1'],r.s);assert.equal(cliPrompt(r.d,r.s),'SW1(config-if)#');
 r=run(r.b,'sw',['int ra g1/0/1-3'],r.s);assert.equal(cliPrompt(r.d,r.s),'SW1(config-if-range)#');assert.deepEqual(r.s.ports,['Cu1','Cu2','Cu3']);
 r=run(r.b,'sw',['vlan 10'],r.s);assert.equal(cliPrompt(r.d,r.s),'SW1(config-vlan)#');
 r=run(r.b,'sw',['exit'],r.s);assert.equal(r.s.mode,'config');
 r=run(r.b,'sw',['router ospf 1'],r.s);assert.equal(cliPrompt(r.d,r.s),'SW1(config-router)#');
 r=run(r.b,'sw',['ip dhcp pool LAN'],r.s);assert.equal(cliPrompt(r.d,r.s),'SW1(dhcp-config)#');
 r=run(r.b,'sw',['line con 0'],r.s);assert.equal(cliPrompt(r.d,r.s),'SW1(config-line)#');
 r=run(r.b,'sw',['end'],r.s);assert.equal(r.s.mode,'exec');
 const rr=run(lab(),'r1',['conf t','int g0/0/0.10'],initialCli);assert.equal(cliPrompt(rr.d,rr.s),'R1(config-subif)#');
});

test('IOS errors: caret, incomplete, ambiguous, unknown host; ? help; Tab',async()=>{
 const {setCliTips}=await import('../src/manage.ts');setCliTips(false);
 const b=lab();
 const bad=runLiveCli(b,'sw',initialCli,'show ip intx brief');
 assert.equal(bad.output,`${' '.repeat('SW1# show ip '.length)}^\n% Invalid input detected at '^' marker.`);
 assert.equal(runLiveCli(b,'sw',initialCli,'show ip').output,'% Incomplete command.');
 assert.match(runLiveCli(b,'sw',initialCli,'c').output,/% Ambiguous command:  "c"/);
 assert.match(runLiveCli(b,'sw',initialCli,'foo').output,/% Unknown command or computer name, or unable to find computer address/);
 const h=runLiveCli(b,'sw',initialCli,'show ip ?').output;assert.match(h,/interface\s+Select an interface|interface/);assert.match(h,/route\s+IP routing table/);
 assert.match(runLiveCli(b,'sw',initialCli,'sh?').output,/show/);
 assert.match(runLiveCli(b,'sw',{mode:'if',port:'Cu1'},'shutdown ?').output,/<cr>/);
 setCliTips(true);
 assert.equal(autocompleteCli(b.devices[0],initialCli,'sh ip int br'),'show ip interface brief');
 assert.equal(autocompleteCli(b.devices[0],{mode:'config',port:''},'int g1/0/'),'interface GigabitEthernet1/0/1');
});

test('VLAN, SVI, access/trunk, routed port, OSPF, DHCP, static route round-trip into net and running-config',()=>{
 const r=run(lab(),'sw',['conf t','hostname CORE','vlan 10','name USERS','vlan 20','name VOICE','exit','ip routing',
  'int g1/0/1','desc to PC1','sw mo acc','sw acc vl 10','spanning-tree portfast','no sh','exit',
  'int te1/1/1','sw mo tr','sw tr al vl 10,20','sw tr al vl add 30','sw tr nat vl 99','exit',
  'int g1/0/4','no switchport','ip add 10.0.0.1 255.255.255.252','exit',
  'int vlan 10','ip address 10.0.10.1 255.255.255.0','ip helper-address 10.0.99.5','no shut','exit',
  'router ospf 1','router-id 1.1.1.1','network 10.0.0.0 0.0.0.3 area 0','passive-interface vlan10','exit',
  'ip dhcp excluded-address 10.0.10.1 10.0.10.10','ip dhcp pool USERS','network 10.0.10.0 255.255.255.0','default-router 10.0.10.1','dns-server 10.0.10.5','exit',
  'ip route 0.0.0.0 0.0.0.0 10.0.0.2','spanning-tree mode rapid-pvst','spanning-tree vlan 10 priority 4096','end']);
 const n=r.d.net!;
 assert.equal(r.d.name,'CORE');assert.equal(n.vlans!['10'],'USERS');assert.equal(n.vlans!['30'],undefined);
 assert.deepEqual(r.d.portProfiles!.Cu1,{mode:'access',vlan:10});assert.deepEqual(r.d.portProfiles!.Fo1,{mode:'trunk',allowed:[10,20,30]});
 assert.equal(n.ifaces!.Fo1.nativeVlan,99);assert.equal(n.ifaces!.Cu4.routed,true);assert.equal(n.ifaces!.Cu4.ip,'10.0.0.1');
 assert.equal(n.svis!['10'].ip,'10.0.10.1');assert.equal(n.ipRouting,true);
 assert.deepEqual(n.ospf,{pid:1,networks:[{net:'10.0.0.0',wildcard:'0.0.0.3',area:0}],routerId:'1.1.1.1',passive:['Vlan10']});
 assert.equal(n.dhcpPools![0].gateway,'10.0.10.1');assert.equal(n.dhcpPools![0].excluded!.length,10);
 assert.deepEqual(n.routes,[{prefix:'0.0.0.0',mask:'0.0.0.0',nextHop:'10.0.0.2'}]);assert.equal(n.stp!.mode,'rapid-pvst');
 const rc=runLiveCli(r.b,'sw',initialCli,'sh run').output;
 for(const want of ['hostname CORE','vlan 10\n name USERS','interface GigabitEthernet1/0/1\n description to PC1\n switchport access vlan 10\n switchport mode access\n spanning-tree portfast','switchport trunk native vlan 99\n switchport trunk allowed vlan 10,20,30\n switchport mode trunk','interface GigabitEthernet1/0/4\n no switchport\n ip address 10.0.0.1 255.255.255.252','interface Vlan10\n ip address 10.0.10.1 255.255.255.0\n ip helper-address 10.0.99.5','router ospf 1\n router-id 1.1.1.1\n passive-interface Vlan10\n network 10.0.0.0 0.0.0.3 area 0','ip dhcp excluded-address 10.0.10.1 10.0.10.10','ip dhcp pool USERS\n network 10.0.10.0 255.255.255.0\n default-router 10.0.10.1','ip route 0.0.0.0 0.0.0.0 10.0.0.2','spanning-tree mode rapid-pvst','spanning-tree vlan 10 priority 4096','line con 0','\nend'])assert.ok(rc.includes(want),want);
 assert.match(runLiveCli(r.b,'sw',initialCli,'show vlan brief').output,/10   USERS\s+active    Gi1\/0\/1/);
 assert.match(runLiveCli(r.b,'sw',initialCli,'show ip route').output,/Gateway of last resort is not set[\s\S]*C        10\.0\.10\.0\/24 is directly connected, Vlan10/);
 assert.match(runLiveCli(r.b,'sw',initialCli,'show interfaces trunk').output,/Te1\/1\/1\s+on\s+802\.1q\s+not-trunking\s+99/);
 // no forms
 const z=run(r.b,'sw',['conf t','no ip route 0.0.0.0 0.0.0.0 10.0.0.2','no vlan 20','int vlan 10','no ip address','end']);
 assert.deepEqual(z.d.net!.routes,[]);assert.equal(z.d.net!.vlans!['20'],undefined);assert.equal(z.d.net!.svis!['10'].ip,undefined);
 // startup-config
 assert.equal(runLiveCli(z.b,'sw',initialCli,'show startup-config').output,'startup-config is not present');
 const w=runLiveCli(z.b,'sw',initialCli,'wr mem');assert.equal(w.board.devices[0].net!.saved,true);
 assert.match(runLiveCli(w.board,'sw',initialCli,'show start').output,/hostname CORE/);
 assert.match(runLiveCli(w.board,'sw',{mode:'config',port:''},'do show ip int br').output,/Vlan10/);
});

test('router-on-a-stick subinterface and IOS ping/traceroute via runtime',()=>{
 const r=run(lab(),'r1',['conf t','int g0/0/0.10','encapsulation dot1Q 10','ip address 10.0.10.1 255.255.255.0','end']);
 assert.deepEqual(r.d.net!.ifaces!.Cu1.sub!['10'],{vlan:10,ip:'10.0.10.1',mask:'255.255.255.0'});
 assert.match(runLiveCli(r.b,'r1',initialCli,'show run').output,/interface GigabitEthernet0\/0\/0\.10\n encapsulation dot1Q 10\n ip address 10\.0\.10\.1 255\.255\.255\.0/);
 const rt=stubRt();
 assert.match(runLiveCli(r.b,'r1',initialCli,'ping 10.0.10.11',rt).output,/!!!!!\nSuccess rate is 100 percent \(5\/5\)/);
 assert.match(runLiveCli(r.b,'r1',initialCli,'ping srv1 repeat 3',rt).output,/Sending 3, 100-byte ICMP Echos to 10\.0\.20\.12/);
 assert.match(runLiveCli(r.b,'r1',initialCli,'traceroute 10.0.20.12',rt).output,/2 10\.0\.20\.12/);
});

test('NX-OS needs feature before router ospf / interface vlan',()=>{
 const b={...blank(),devices:[{...make('switch',0),id:'nx',name:'N9K',reference:'nexus-93180yc-fx3' as const}]};
 const bad=runLiveCli(b,'nx',{mode:'config',port:''},'router ospf 1');assert.match(bad.output,/% Invalid command at '\^' marker\./);
 const r=run(b,'nx',['conf t','feature ospf','feature interface-vlan','router ospf 1','exit','interface vlan10','ip address 10.1.1.1/24','end']);
 assert.equal(r.d.net!.ospf!.pid,1);assert.equal(r.d.net!.svis!['10'].ip,'10.1.1.1');
 assert.match(runLiveCli(r.b,'nx',initialCli,'show running-config').output,/feature ospf[\s\S]*interface vlan10\n ip address 10\.1\.1\.1\/24/);
 assert.match(runLiveCli(r.b,'nx',initialCli,'show interface brief').output,/Eth1\/1/);
});

test('Junos candidate config applies only on commit; show | compare; rollback',()=>{
 const b={...blank(),devices:[{...make('switch',0),id:'qfx',name:'leaf1',reference:'qfx5120-48y' as const}]};
 let r=run(b,'qfx',['configure','set interfaces xe-0/0/0 unit 0 family inet address 10.0.0.1/24','set vlans USERS vlan-id 10','set interfaces xe-0/0/1 unit 0 family ethernet-switching interface-mode access','set interfaces xe-0/0/1 unit 0 family ethernet-switching vlan members USERS','set routing-options static route 0.0.0.0/0 next-hop 10.0.0.254']);
 assert.equal(cliPrompt(r.d,r.s),'admin@leaf1#');assert.equal(r.d.net,undefined);
 const cmp=runLiveCli(r.b,'qfx',r.s,'show | compare').output;assert.match(cmp,/\[edit interfaces xe-0\/0\/0 unit 0 family inet\]\n\+   address 10\.0\.0\.1\/24;/);
 r=run(r.b,'qfx',['commit check'],r.s);assert.match(r.out,/configuration check succeeds/);assert.equal(r.d.net,undefined);
 r=run(r.b,'qfx',['commit'],r.s);assert.match(r.out,/commit complete/);
 assert.equal(r.d.net!.ifaces!.Cu1.ip,'10.0.0.1');assert.equal(r.d.net!.vlans!['10'],'USERS');assert.deepEqual(r.d.portProfiles!.Cu2,{mode:'access',vlan:10});
 assert.deepEqual(r.d.net!.routes,[{prefix:'0.0.0.0',mask:'0.0.0.0',nextHop:'10.0.0.254'}]);
 r=run(r.b,'qfx',['set interfaces xe-0/0/2 unit 0 family ethernet-switching vlan members NOPE','commit'],r.s);assert.match(r.out,/No vlan matches vlan tag NOPE/);
 r=run(r.b,'qfx',['rollback 0','show | compare','exit'],r.s);assert.equal(r.s.mode,'exec');
 assert.match(runLiveCli(r.b,'qfx',r.s,'show interfaces terse').output,/xe-0\/0\/0\.0\s+up\s+down inet     10\.0\.0\.1\/24/);
 assert.match(runLiveCli(r.b,'qfx',r.s,'show route').output,/inet\.0: \d+ destinations/);
});

test('SONiC show interfaces status, sudo config interface shutdown/ip add and config save',()=>{
 const d:Device={...make('switch',0),id:'mp',name:'rsw1',modelKey:'minipack2' as never};
 const b={...blank(),devices:[d]};
 assert.equal(cliPrompt(d,initialCli),'admin@rsw1:~$');
 const sp=runLiveCli(b,'mp',initialCli,'show interfaces status').output;assert.match(sp,/Interface\s+Lanes\s+Speed\s+MTU/);assert.match(sp,/Ethernet0\s+0,1,2,3[\s\S]*down\s+up/);
 const r=runLiveCli(b,'mp',initialCli,'sudo config interface shutdown Ethernet0');assert.deepEqual(r.board.devices[0].disabled,['Fo1']);
 const c=runLiveCli(b,'mp',initialCli,'sudo config interface ip add Ethernet4 10.9.0.1/31');assert.equal(c.board.devices[0].net!.ifaces!.Fo2.ip,'10.9.0.1');
 const sv=runLiveCli(c.board,'mp',c.session,'sudo config save -y');assert.match(sv.output,/Saving \/etc\/sonic\/config_db\.json/);assert.equal(sv.board.devices[0].net!.saved,true);
 assert.match(runLiveCli(b,'mp',initialCli,'conf t').output,/command not found/);
});

test('Windows ipconfig / renew / ping and Linux ip addr against a stub runtime',()=>{
 let b=lab();const rt=stubRt();
 assert.match(runHostCommand(b,rt,'ws','ipconfig').output,/Ethernet adapter Ethernet:[\s\S]*IPv4 Address[. ]+: 0\.0\.0\.0/);
 const rn=runHostCommand(b,rt,'ws','ipconfig /renew');b=rn.board;assert.match(rn.output,/IPv4 Address[. ]+: 10\.0\.10\.50/);
 assert.match(runHostCommand(b,rt,'ws','ipconfig /all').output,/Physical Address[. ]+: 02-[0-9A-F]{2}-/);
 const p=runHostCommand(b,rt,'ws','ping -n 2 srv1').output;assert.match(p,/Pinging srv1 \[10\.0\.20\.12\] with 32 bytes of data:\nReply from 10\.0\.20\.12: bytes=32/);assert.match(p,/Sent = 2, Received = 2, Lost = 0 \(0% loss\)/);
 assert.match(runHostCommand(b,rt,'ws','ping nowhere').output,/Ping request could not find host nowhere/);
 assert.match(runHostCommand(b,rt,'ws','tracert srv1').output,/10\.0\.20\.12/);
 assert.match(runHostCommand(b,rt,'ws','foo').output,/'foo' is not recognized as an internal or external command/);
 b=runHostCommand(b,rt,'srv','dhclient eno1').board;
 assert.match(runHostCommand(b,rt,'srv','ip a').output,/\d: eno1: <[\s\S]*inet 10\.0\.10\.50\/24 brd 10\.0\.10\.255 scope global dynamic eno1/);
 assert.match(runHostCommand(b,rt,'srv','ip route').output,/default via 10\.0\.10\.1 dev eno1/);
 assert.match(runHostCommand(b,rt,'srv','ping -c 3 10.0.10.1').output,/3 packets transmitted, 3 received, 0% packet loss/);
 assert.match(runHostCommand(b,rt,'srv','foo').output,/-bash: foo: command not found/);
});

test('review round 1: show int, modifiers, loopback, user mode + enable secret, ? per mode, hop parsing',async()=>{
 const {consoleStartCli}=await import('../src/manage.ts');const {hopsFrom}=await import('../src/cli/common.ts');
 let b=lab();
 assert.match(runLiveCli(b,'sw',initialCli,'show int g1/0/1').output,/GigabitEthernet1\/0\/1 is/);
 assert.match(runLiveCli(b,'sw',initialCli,'show int status').output,/Port\s+Name\s+Status/);
 const inc=runLiveCli(b,'sw',initialCli,'show run | include hostname').output;assert.equal(inc,'hostname SW1');
 assert.match(runLiveCli(b,'sw',initialCli,'sh run | count interface').output,/Number of lines which match regexp = \d+/);
 assert.match(runLiveCli(b,'sw',{mode:'config',port:''},'do sh run | i ^hostname').output,/^hostname SW1$/);
 let r=run(b,'r1',['conf t','int lo0','ip address 1.1.1.1 255.255.255.255','exit','int g0/0/0','?','end']);
 assert.equal(r.d.net!.loopbacks!['0'].ip,'1.1.1.1');assert.doesNotMatch(r.out,/switchport/);
 assert.match(runLiveCli(r.b,'r1',initialCli,'show ip int brief').output,/Loopback0\s+1\.1\.1\.1/);
 assert.match(runLiveCli(r.b,'r1',initialCli,'show run').output,/interface Loopback0\n ip address 1\.1\.1\.1 255\.255\.255\.255/);
 assert.deepEqual(consoleStartCli(b.devices[0]),{mode:'user',port:''});
 r=run(b,'sw',['conf t','enable secret class','end','disable','enable'],initialCli);assert.match(r.out,/Password: $/m);assert.equal(r.s.confirm,'password');
 r=run(r.b,'sw',['wrong'],r.s);assert.equal(r.s.mode,'user');r=run(r.b,'sw',['class'],r.s);assert.equal(r.s.mode,'exec');
 assert.deepEqual(hopsFrom(['','Tracing route to 10.0.20.12 over a maximum of 30 hops','','  1    <1 ms    <1 ms    <1 ms  10.0.10.1','  2     *        *        *     Request timed out.','  3    <1 ms    <1 ms    <1 ms  10.0.20.12','','Trace complete.'],[]),['10.0.10.1',null,'10.0.20.12']);
 assert.deepEqual(hopsFrom(['traceroute to x (10.0.20.12), 30 hops max, 60 byte packets',' 1  10.0.10.1 (10.0.10.1)  0.4 ms',' 2  10.0.20.12 (10.0.20.12)  0.6 ms'],[]),['10.0.10.1','10.0.20.12']);
 r=run(b,'sw',['conf t','ip dhcp pool P','network 192.168.20.0 /24','exit','no spanning-tree vlan 10','end']);
 assert.equal(r.d.net!.dhcpPools![0].mask,'255.255.255.0');assert.deepEqual((r.d.net!.stp as {disabledVlans?:number[]}).disabledVlans,[10]);
});

test('Junos rollback history and SONiC ECMP routes / bgp / usage error',()=>{
 const b={...blank(),devices:[{...make('switch',0),id:'qfx',name:'leaf1',reference:'qfx5120-48y' as const}]};
 let r=run(b,'qfx',['configure','set system host-name leafA','commit','set system host-name leafB','commit','rollback 1','show | compare']);
 assert.match(r.out,/host-name leafA/);assert.match(runLiveCli(r.b,'qfx',initialCli,'show system commit').output,/^0 /);
 const d:Device={...make('switch',0),id:'mp',name:'rsw001.p001.f01.lab1',modelKey:'minipack2' as never,net:{bgp:{asn:65001,routerId:'10.0.0.1',neighbors:[{ip:'10.1.0.1',remoteAs:65000}],networks:[]}}};
 const fb={...blank(),devices:[d]};
 assert.equal(cliPrompt(d,initialCli),'admin@rsw001.p001.f01.lab1:~$');
 const rt=stubRt({routes:()=>[{code:'B',prefix:'10.20.0.0',mask:'255.255.0.0',nextHop:'10.1.0.1',iface:'Fo1',ad:20,metric:0},{code:'B',prefix:'10.20.0.0',mask:'255.255.0.0',nextHop:'10.1.0.3',iface:'Fo2',ad:20,metric:0}]});
 const rr=runLiveCli(fb,'mp',initialCli,'show ip route',rt).output;assert.match(rr,/B>\*\s+10\.20\.0\.0\/16 \[20\/0\] via 10\.1\.0\.1, Ethernet0[\s\S]*\*\s+via 10\.1\.0\.3, Ethernet4/);
 assert.match(runLiveCli(fb,'mp',initialCli,'ip route',rt).output,/10\.20\.0\.0\/16 proto bgp metric 20\n\tnexthop via 10\.1\.0\.1 dev Ethernet0 weight 1/);
 assert.match(runLiveCli(fb,'mp',initialCli,'show ip bgp summary',rt).output,/10\.1\.0\.1\s+4\s+65000[\s\S]*02:14:10\s+1/);
 assert.match(runLiveCli(fb,'mp',initialCli,'show bogus',rt).output,/Error: No such command/);
});

test('round 2: EtherChannel, ACL, NAT, port-security, STP root, ECMP, router idle ports, NX-OS OSPF/ping',()=>{
 let b=lab();
 let r=run(b,'sw',['conf t','int ra g1/0/3-4','channel-group 1 mode active','exit','int po1','switchport mode trunk','end']);
 assert.equal((r.d.net!.ifaces!.Cu3 as {channelGroup?:{id:number}}).channelGroup!.id,1);assert.equal(r.d.portProfiles!.Cu4.mode,'trunk');
 assert.match(runLiveCli(r.b,'sw',initialCli,'show etherchannel summary').output,/1      Po1\(SD\)\s+LACP\s+Gi1\/0\/3\(D\) Gi1\/0\/4\(D\)/);
 r=run(r.b,'sw',['conf t','access-list 10 permit 10.0.10.0 0.0.0.255','ip access-list extended WEB','permit tcp any host 10.0.20.12 eq 80','deny ip any any log','exit','int vlan 10','ip access-group WEB in','exit','spanning-tree vlan 10 root primary','int g1/0/1','switchport mode access','switchport port-security','switchport port-security maximum 2','switchport port-security violation restrict','end']);
 const n=r.d.net!;assert.deepEqual(n.acls!['10'].rules[0],{seq:10,action:'permit',src:'10.0.10.0',srcWild:'0.0.0.255'});
 assert.deepEqual(n.acls!.WEB.rules[0],{seq:10,action:'permit',proto:'tcp',src:'any',dst:'host 10.0.20.12',dport:80});
 assert.equal((n.svis!['10'] as {aclIn?:string}).aclIn,'WEB');assert.equal(n.stpVlan!['10'],24576);assert.deepEqual(n.ifaces!.Cu1.portSecurity,{max:2,violation:'restrict'});
 assert.match(runLiveCli(r.b,'sw',initialCli,'show access-lists').output,/Extended IP access list WEB\n    10 permit tcp any host 10\.0\.20\.12 eq www\n    20 deny ip any any log/);
 assert.match(runLiveCli(r.b,'sw',initialCli,'show port-security').output,/Gi1\/0\/1\s+2\s+\d+\s+0\s+Restrict/);
 const rr=run(lab(),'r1',['conf t','int g0/0/0','ip nat inside','int g0/0/1','ip nat outside','exit','access-list 1 permit 10.0.0.0 0.255.255.255','ip nat inside source list 1 interface g0/0/1 overload','ip nat inside source static 10.0.10.5 203.0.113.5','end']);
 assert.deepEqual(rr.d.net!.nat,{overload:{acl:'1',iface:'Cu2'},static:[{inside:'10.0.10.5',outside:'203.0.113.5'}]});assert.equal(rr.d.net!.ifaces!.Cu1.nat,'inside');
 assert.match(runLiveCli(rr.b,'r1',initialCli,'show ip nat translations').output,/---  203\.0\.113\.5\s+10\.0\.10\.5/);
 // idle router ports read administratively down; no shutdown brings them up with syslog
 assert.match(runLiveCli(b,'r1',initialCli,'show ip int brief').output,/GigabitEthernet0\/0\/1\s+unassigned\s+YES\s+unset\s+administratively down down/);
 assert.match(run(b,'r1',['conf t','int g0/0/1','no shut']).out,/%LINK-3-UPDOWN: Interface GigabitEthernet0\/0\/1, changed state to down/);
 // ECMP grouping + Known via "static"
 const ecmp=stubRt({routes:()=>[{code:'C',prefix:'10.0.0.0',mask:'255.255.255.252',iface:'Cu1',ad:0,metric:0},{code:'O',prefix:'10.9.0.0',mask:'255.255.255.0',nextHop:'10.0.0.2',iface:'Cu1',ad:110,metric:2},{code:'O',prefix:'10.9.0.0',mask:'255.255.255.0',nextHop:'10.0.1.2',iface:'Cu2',ad:110,metric:2},{code:'S',prefix:'192.168.1.0',mask:'255.255.255.0',nextHop:'10.0.0.2',ad:1,metric:0}]});
 const sr=runLiveCli(b,'r1',initialCli,'show ip route',ecmp).output;assert.match(sr,/O        10\.9\.0\.0\/24 \[110\/2\] via 10\.0\.0\.2, 00:01:12, GigabitEthernet0\/0\/0\n\s+\[110\/2\] via 10\.0\.1\.2, 00:01:12, GigabitEthernet0\/0\/1/);
 assert.match(runLiveCli(b,'r1',initialCli,'show ip route 192.168.1.5',ecmp).output,/Known via "static"/);
 assert.match(runLiveCli(b,'r1',initialCli,'show interfaces status').output,/% Invalid input detected/);
 // NX-OS per-interface OSPF and replies-based ping
 const nb={...blank(),devices:[{...make('switch',0),id:'nx',name:'N9K',reference:'nexus-93180yc-fx3' as const}]};
 const nr=run(nb,'nx',['conf t','feature ospf','int e1/1','no switchport','ip address 10.1.1.1/30','ip router ospf 1 area 0.0.0.0','end']);
 assert.deepEqual(nr.d.net!.ospf!.networks,[{net:'10.1.1.1',wildcard:'0.0.0.0',area:0}]);assert.match(runLiveCli(nr.b,'nx',initialCli,'show run').output,/interface Ethernet1\/1\n no switchport\n ip address 10\.1\.1\.1\/30\n ip router ospf 1 area 0\.0\.0\.0/);
 const prt=stubRt({ping:()=>({ok:true,events:[],output:[],replies:[{seq:1,from:'10.1.1.2',type:'echo-reply',ttl:255,rtt:0.8},{seq:2,from:'',type:'timeout'}]} as never)});
 const np=runLiveCli(nr.b,'nx',initialCli,'ping 10.1.1.2 count 2',prt).output;assert.match(np,/icmp_seq=0 ttl=255 time=0\.800 ms\nRequest 1 timed out/);assert.match(np,/2 packets transmitted, 1 packets received, 50\.00% packet loss/);
 assert.match(runLiveCli(nr.b,'nx',initialCli,'show run | grep ospf').output,/^feature ospf/);
});

test('round 2: Junos ospf ordering + route protocol, FBOSS arp/pipe, hosts netsh / ip addr add / static release',()=>{
 const jb={...blank(),devices:[{...make('switch',0),id:'qfx',name:'leaf1',reference:'qfx5120-48y' as const}]};
 const j=run(jb,'qfx',['configure','set protocols ospf area 0.0.0.0 interface xe-0/0/0.0','set interfaces xe-0/0/0 unit 0 family inet address 10.0.0.1/31','commit']);
 assert.deepEqual(j.d.net!.ospf!.networks,[{net:'10.0.0.1',wildcard:'0.0.0.0',area:0}]);
 assert.match(runLiveCli(j.b,'qfx',initialCli,'show configuration | display set').output,/set protocols ospf area 0\.0\.0\.0 interface xe-0\/0\/0\.0/);
 assert.match(runLiveCli(j.b,'qfx',initialCli,'show configuration | match host-name').output,/host-name leaf1;/);
 const d:Device={...make('switch',0),id:'mp',name:'rsw1',modelKey:'minipack2' as never,net:{ifaces:{Fo1:{ip:'10.1.0.0',mask:'255.255.255.254'}}}};
 const rt=stubRt({arp:()=>[{ip:'10.1.0.0',mac:'02:00:00:00:00:01',iface:'Fo1',age:0,type:'self'},{ip:'10.1.0.1',mac:'02:00:00:00:00:02',iface:'Fo1',age:1,type:'dynamic'}]});
 const fa=runLiveCli({...blank(),devices:[d]},'mp',initialCli,'show arp',rt).output;assert.doesNotMatch(fa,/10\.1\.0\.0 /);assert.match(fa,/10\.1\.0\.1\s+02:00:00:00:00:02\s+Ethernet0/);
 assert.equal(runLiveCli({...blank(),devices:[d]},'mp',initialCli,'show interfaces status | grep Ethernet4').output.split('\n').filter(l=>/^Ethernet4\b/.test(l)).length,1);
 let b=lab();const hrt=stubRt();
 b=runHostCommand(b,hrt,'ws','netsh interface ip set address "Ethernet" static 10.0.10.11 255.255.255.0 10.0.10.1').board;
 assert.deepEqual(b.devices.find(x=>x.id==='ws')!.net!.host,{mode:'static',ip:'10.0.10.11',mask:'255.255.255.0',gateway:'10.0.10.1'});
 assert.match(runHostCommand(b,hrt,'ws','ipconfig /release').output,/no adapter is in the state permissible/);
 assert.match(runHostCommand(b,hrt,'ws','netsh interface ip show config').output,/DHCP enabled:\s+No[\s\S]*IP Address:\s+10\.0\.10\.11/);
 b=runHostCommand(b,hrt,'srv','ip addr add 10.1.1.11/24 dev eno1').board;b=runHostCommand(b,hrt,'srv','ip route add default via 10.1.1.1').board;
 assert.deepEqual(b.devices.find(x=>x.id==='srv')!.net!.host,{mode:'static',ip:'10.1.1.11',mask:'255.255.255.0',gateway:'10.1.1.1'});
 assert.match(runHostCommand(b,hrt,'srv','ip route add default via 10.1.1.1').output,/File exists/);
});

test('round 3: etherchannel with real runtime, sticky MAC config line, DHCP-host default route, ifconfig',async()=>{
 const {createNetRuntime}=await import('../src/net/engine.ts');const rt=createNetRuntime();
 let r=run(lab(),'sw',['conf t','int ra g1/0/3-4','channel-group 2 mode active','end']);
 assert.match(runLiveCli(r.b,'sw',initialCli,'show etherchannel summary',rt).output,/2\s+Po2\(S[UD]\)\s+LACP/);
 r=run(r.b,'sw',['conf t','int g1/0/1','switchport mode access','switchport port-security','switchport port-security mac-address sticky 0011.2233.4455','end']);
 assert.match(runLiveCli(r.b,'sw',initialCli,'show run int g1/0/1').output,/switchport port-security mac-address sticky\n switchport port-security mac-address sticky 0011\.2233\.4455/);
 let b=lab();const hrt=stubRt();b=runHostCommand(b,hrt,'srv','dhclient eno1').board;
 const g=runHostCommand(b,hrt,'srv','ip route add default via 10.0.10.1');assert.equal(g.output,'');assert.equal(g.board.devices.find(x=>x.id==='srv')!.net!.host!.gateway,'10.0.10.1');
 assert.match(runHostCommand(b,hrt,'srv','ifconfig').output,/eno1: flags=[\s\S]*inet 10\.0\.10\.50  netmask 255\.255\.255\.0/);
});

test('v23 coaching: % Tip lines, tips toggle, explainCommand, nextCommands',async()=>{
 const {setCliTips,explainCommand,nextCommands}=await import('../src/manage.ts');setCliTips(true);
 const b=lab();
 const t=(id:string,s:CliSession,c:string)=>runLiveCli(b,id,s,c).output;
 const typo=t('sw',initialCli,'show ip intx brief');assert.match(typo,/% Invalid input detected at '\^' marker\.\n% Tip: did you mean `show ip interface brief`\?$/);
 assert.match(t('sw',initialCli,'shwo version'),/did you mean `show version`/);
 assert.match(t('sw',initialCli,'switchport mode access'),/% Tip: `switchport` is an interface command — enter `interface Gi1\/0\/1` first\./);
 assert.match(t('sw',{mode:'user',port:''},'configure terminal'),/type `enable` first/);
 assert.match(t('sw',{mode:'config',port:''},'show vlan brief'),/prefix it with `do`/);
 assert.match(t('r1',{mode:'if',port:'Cu1'},'ip address'),/needs an address and a mask, e\.g\. `ip address 10\.0\.10\.1 255\.255\.255\.0`/);
 assert.match(t('sw',initialCli,'c'),/`c` matches `configure`, `copy`, `clear`/);
 const qb={...blank(),devices:[{...make('switch',0),id:'q',name:'leaf',reference:'qfx5120-48y' as const},{...make('switch',1),id:'nx',name:'N9K',reference:'nexus-93180yc-fx3' as const},{...make('switch',2),id:'mp',name:'rsw1',modelKey:'minipack2' as never}]};
 assert.match(runLiveCli(qb,'q',initialCli,'show ip interface brief').output,/on Junos use `show interfaces terse`/);
 assert.match(runLiveCli(qb,'nx',{mode:'config',port:''},'router ospf 1').output,/needs `feature ospf`/);
 assert.match(runLiveCli(qb,'mp',initialCli,'show ip interface brief').output,/on SONiC use `show ip interfaces`/);
 assert.equal(runLiveCli(b,'sw',initialCli,'show version').output.includes('% Tip'),false);
 assert.match(runLiveCli(b,'sw',initialCli,'no tips').output,/disabled/);assert.doesNotMatch(t('sw',initialCli,'shwo version'),/Tip/);
 runLiveCli(b,'sw',initialCli,'tips');
 const sw=b.devices[0];
 assert.match(explainCommand(sw,'sw acc vl 20'),/VLAN 20/);assert.match(explainCommand(sw,'ip route 0.0.0.0 0.0.0.0 10.0.0.1'),/default route/);
 assert.match(explainCommand(sw,'sh ip int br'),/fastest health check/);assert.match(explainCommand(qb.devices[0],'commit'),/activates the candidate/);
 assert.match(explainCommand(qb.devices[2],'show interfaces status'),/front-panel SONiC port/);assert.match(explainCommand(b.devices[2],'ipconfig /renew'),/DHCP/);
 const nv=nextCommands(b,'sw',{mode:'vlan',port:'',vlan:20,history:['vlan 20']});assert.ok(nv.length>=3&&nv.length<=5);assert.match(nv[0].cmd,/^name /);assert.ok(nv.some(x=>/^interface range/.test(x.cmd)));
 const ns=nextCommands({...b,devices:b.devices.map(d=>d.id==='sw'?{...d,net:{svis:{'10':{ip:'10.0.10.1',mask:'255.255.255.0'}}}}:d)},'sw',{mode:'config',port:''});assert.ok(ns.some(x=>x.cmd==='ip routing'));
 const ni=nextCommands(b,'sw',{mode:'if',port:'Cu1'});assert.ok(ni.some(x=>x.cmd==='switchport mode access'));assert.ok(ni.some(x=>/show interfaces status/.test(x.cmd)));
 assert.ok(nextCommands(b,'sw',{mode:'user',port:''}).some(x=>x.cmd==='enable'));
});

test('v24: boot log, initial configuration dialog, services config + shows, ssh/telnet sessions, host nslookup/curl',async()=>{
 const m=await import('../src/manage.ts');
 const fresh={...make('switch',0),id:'sw',name:'Ethernet switch 1'};const b0={...blank(),devices:[fresh]};
 assert.match(m.bootLog(fresh).join('\n'),/Booting Cisco IOS-XE[\s\S]*Press RETURN to get started![\s\S]*%LINK-3-UPDOWN/);assert.doesNotMatch(m.bootLog(fresh).join('\n'),/System Configuration Dialog/); /* the dialog follows RETURN */
 assert.match(m.runLiveCli(b0,fresh.id,m.consoleStartCli(fresh),'').output,/--- System Configuration Dialog ---[\s\S]*\[yes\/no\]: $/);
 assert.match(m.bootLog({...make('switch',1),reference:'qfx5120-48y' as const}).join('\n'),/Amnesiac \(ttyu0\)/);
 assert.match(m.bootLog({...make('switch',1),reference:'nexus-93180yc-fx3' as const}).join('\n'),/Abort Power On Auto Provisioning/);
 assert.match(m.bootLog({...make('switch',1),modelKey:'minipack2' as never}).join('\n'),/ONIE: Booting SONiC OS[\s\S]*Started swss\.service/);
 assert.match(m.consoleBanner(fresh),/Press RETURN to get started!/);
 let s=m.consoleStartCli(fresh);assert.equal(m.cliPrompt(fresh,s),'');
 let b:Board=b0,out='';for(const l of ['yes','yes','CORE1','class9','cisco1','vtypw','yes','Vlan1x','GigabitEthernet1/0/1','10.0.0.2','','2']){const r=m.runLiveCli(b,'sw',s,l);b=r.board;s=r.session;out+=r.output;}
 assert.match(out,/Invalid interface name[\s\S]*\[2\] Save this configuration to nvram and exit/);
 const d1=b.devices[0];assert.equal(d1.name,'CORE1');assert.equal(d1.net!.setupDone,true);assert.equal(d1.net!.enableSecret,'class9');assert.equal(d1.net!.svis!['1'].ip,'10.0.0.2');assert.equal(s.mode,'user');
 let r0=m.runLiveCli(b0,'sw',m.consoleStartCli(fresh),'no');assert.match(r0.output,/Press RETURN to get started!/);assert.equal(r0.session.mode,'user');assert.equal(r0.board.devices[0].net!.setupDone,true);
 // services
 const lb=lab();
 let r=run(lb,'r1',['conf t','hostname R1','ip domain-name lab.local','crypto key generate rsa','2048','ip ssh version 2','username admin privilege 15 secret Cisco123','line vty 0 4','transport input ssh','login local','exit','ip name-server 10.0.20.12','ip host web 10.0.20.12','ip dns server','ip http server','ntp master 3','snmp-server community public RO','logging host 10.0.20.12','logging trap warnings','clock timezone MST -7','service password-encryption','end']);
 const n=r.d.net!;assert.equal(n.rsaKeyBits,2048);assert.deepEqual(n.services!.ssh,{enabled:true,version:2});assert.deepEqual(n.users,[{name:'admin',privilege:15,secret:'Cisco123'}]);
 assert.deepEqual(n.vty,{transport:['ssh'],login:'local'});assert.deepEqual(n.services!.ntp,{master:true,stratum:3});assert.deepEqual(n.services!.snmp!.communities,[{name:'public',mode:'ro'}]);
 assert.match(r.out,/How many bits in the modulus \[512\]: [\s\S]*%SSH-5-ENABLED/);
 const rc=runLiveCli(r.b,'r1',initialCli,'show run').output;for(const w of ['ip domain name lab.local','ip host web 10.0.20.12','ip name-server 10.0.20.12','username admin privilege 15 secret 9','ip ssh version 2','ntp master 3','snmp-server community public RO','logging host 10.0.20.12','logging trap warnings','clock timezone MST -7 0',' login local\n transport input ssh'])assert.ok(rc.includes(w),w);
 assert.match(runLiveCli(r.b,'r1',initialCli,'show ip ssh').output,/SSH Enabled - version 2\.0/);
 assert.match(runLiveCli(r.b,'r1',initialCli,'show ntp status').output,/Clock is synchronized, stratum 3/);
 assert.match(runLiveCli(r.b,'r1',initialCli,'show hosts').output,/web\s+None\s+\(perm, OK\)\s+0\s+IP\s+10\.0\.20\.12/);
 assert.match(run(lb,'r1',['conf t','crypto key generate rsa modulus 1024']).out,/Please define a domain-name first|hostname other than/);
 // remote sessions: sw1 → r1 over ssh (stub runtime: reachable)
 let rb=r.b;rb={...rb,devices:rb.devices.map(x=>x.id==='r1'?{...x,net:{...x.net,ifaces:{...x.net!.ifaces,Cu1:{ip:'10.0.0.1',mask:'255.255.255.0'}}}}:x)};
 const rt=stubRt();let ss:CliSession=initialCli;
 let x=runLiveCli(rb,'sw',ss,'ssh -l admin 10.0.0.1',rt);ss=x.session;assert.equal(x.output.trim(),'Password:');assert.equal(m.cliPrompt(rb.devices[0],ss),'');
 x=runLiveCli(rb,'sw',ss,'wrong',rt);ss=x.session;assert.match(x.output,/% Authentication failed/);
 x=runLiveCli(rb,'sw',ss,'Cisco123',rt);ss=x.session;assert.equal(m.cliPrompt(rb.devices[0],ss),'R1#');
 x=runLiveCli(rb,'sw',ss,'show running-config | include hostname',rt);assert.equal(x.output,'hostname R1');
 x=runLiveCli(rb,'sw',ss,'exit',rt);ss=x.session;assert.match(x.output,/\[Connection to R1 closed by foreign host\]/);assert.equal(m.cliPrompt(rb.devices[0],ss),'SW1#');
 assert.match(runLiveCli(rb,'sw',initialCli,'telnet 10.0.0.1',rt).output,/% Connection refused by remote host/);
 // host: ssh via stateful host session, nslookup, curl
 const hs=m.runHostSession(rb,rt,'srv',{},'ssh admin@10.0.0.1');assert.match(hs.output,/admin@10\.0\.0\.1's password: /);
 const hs2=m.runHostSession(rb,rt,'srv',hs.session,'Cisco123');assert.equal(hs2.prompt,'R1#');
 let hb=runHostCommand(rb,rt,'ws','netsh interface ip set address "Ethernet" static 10.0.10.11 255.255.255.0 10.0.10.1').board;
 hb={...hb,devices:hb.devices.map(z=>z.id==='ws'?{...z,net:{...z.net,host:{...z.net!.host!,dns:'10.0.20.12'}}}:z.id==='srv'?{...z,net:{...z.net,host:{mode:'static',ip:'10.0.20.12',mask:'255.255.255.0'},services:{dns:{enabled:true,records:[{name:'web.lab',type:'A',value:'10.0.20.12'}]},http:{enabled:true,title:'Intranet'}}}}:z)};
 assert.match(runHostCommand(hb,rt,'ws','nslookup web.lab').output,/Non-authoritative answer:\nName:    web\.lab\nAddress:  10\.0\.20\.12/);
 assert.match(runHostCommand(hb,rt,'ws','nslookup nope.lab').output,/can't find nope\.lab: Non-existent domain/);
 assert.match(runHostCommand(hb,rt,'ws','curl http://web.lab/').output,/<title>Intranet<\/title>/);
 assert.match(runHostCommand(hb,rt,'ws','curl https://web.lab/').output,/curl: \(7\) Failed to connect/);
});

test('ip default-gateway on an L2 switch: config, running-config, show ip route / redirects, coaching',async()=>{
 const r=run(lab(),'sw',['conf t','ip default-gateway 10.0.10.1','int vlan 10','ip address 10.0.10.2 255.255.255.0','end']);
 assert.equal(r.d.net!.defaultGateway,'10.0.10.1');
 assert.match(runLiveCli(r.b,'sw',initialCli,'show running-config | include default-gateway').output,/^ip default-gateway 10\.0\.10\.1$/);
 assert.match(runLiveCli(r.b,'sw',initialCli,'show ip route').output,/^Default gateway is 10\.0\.10\.1/);
 assert.match(runLiveCli(r.b,'sw',initialCli,'show ip redirects').output,/Default gateway is 10\.0\.10\.1\n\nHost\s+Gateway/);
 const z=run(r.b,'sw',['conf t','no ip default-gateway','end']);assert.equal(z.d.net!.defaultGateway,undefined);
 const {explainCommand}=await import('../src/manage.ts');assert.ok(explainCommand(r.d,'ip default-gateway 10.0.10.1').length>20);
});

test('v24 UX fixes: host nslookup/curl/ssh through rt.request, setup defaults, http dedupe, CONFIG_I on end, show users vty, user-mode show run',async()=>{
 const m=await import('../src/manage.ts');const {createNetRuntime}=await import('../src/net/engine.ts');const rt=createNetRuntime();
 const r1={...make('router',0),id:'r1',name:'R1',modelKey:'c8300-2n2s-4t2x' as const,net:{domain:'lab.local',rsaKeyBits:2048,users:[{name:'admin',privilege:15,secret:'Cisco123'}],vty:{transport:['ssh' as const],login:'local' as const},ifaces:{Cu1:{ip:'10.0.10.1',mask:'255.255.255.0'}},services:{dns:{enabled:true,records:[{name:'www',type:'A' as const,value:'10.0.10.1'}]},http:{enabled:true,title:'R1 portal'},ssh:{enabled:true,version:2 as const}}}};
 const pc={...make('workstation',1),id:'pc',name:'PC1',net:{host:{mode:'static' as const,ip:'10.0.10.11',mask:'255.255.255.0',gateway:'10.0.10.1',dns:'10.0.10.1'}}};
 const b:Board={...blank(),devices:[r1,pc],cables:[{id:'c',a:{device:'pc',port:'Cu1'},b:{device:'r1',port:'Cu1'},media:'copper',type:'cat6-ethernet'}]};
 assert.match(runHostCommand(b,rt,'pc','nslookup www').output,/Address:  10\.0\.10\.1\n\nNon-authoritative answer:\nName:    www\nAddress:  10\.0\.10\.1/);
 assert.match(runHostCommand(b,rt,'pc','nslookup nope').output,/Non-existent domain/);
 assert.match(runHostCommand(b,rt,'pc','curl http://10.0.10.1').output,/<title>R1 portal<\/title>/);
 assert.match(runHostCommand(b,rt,'pc','curl http://www').output,/R1 portal/);
 const ref=runHostCommand(b,rt,'pc','curl https://www').output;assert.match(ref,/curl: \(7\)[\s\S]*Tip: the server refused/);
 assert.match(runHostCommand({...b,devices:[r1,{...pc,net:{host:{...pc.net.host,dns:undefined}}}]},rt,'pc','nslookup www').output,/Default servers are not available[\s\S]*Tip: no DNS server/);
 assert.match(runHostCommand(b,rt,'pc','help').output,/nslookup[\s\S]*curl[\s\S]*ssh[\s\S]*telnet/);
 let h=m.runHostSession(b,rt,'pc',{},'ssh admin@10.0.10.1');assert.equal((h.output.match(/password/gi)??[]).length,1);
 h=m.runHostSession(h.board,rt,'pc',h.session,'Cisco123');assert.equal(h.prompt,'R1#');
 assert.match(m.runHostSession(h.board,rt,'pc',h.session,'show users').output,/vty 0\s+admin\s+idle\s+00:00:00 10\.0\.10\.11/);
 const out=m.runHostSession(h.board,rt,'pc',h.session,'exit');assert.match(out.output,/closed by foreign host/);assert.equal((out.board.devices[0].net as {vtySessions?:unknown[]}).vtySessions?.length,0);
 assert.match(m.runHostSession(b,rt,'pc',{},'telnet 10.0.10.1').output,/Connection refused/);
 // setup: Enter accepts defaults, bad answers re-prompt
 const fresh={...make('switch',2),id:'sw',name:'Ethernet switch 3'};let s=m.consoleStartCli(fresh),bb:Board={...blank(),devices:[fresh]},o='';
 for(const l of ['maybe','yes','yes','','s3cret','en4ble','vty','','9','']){const r=m.runLiveCli(bb,'sw',s,l);bb=r.board;s=r.session;o+=r.output;}
 assert.match(o,/% Please answer 'yes' or 'no'\./);assert.match(o,/% Please enter 0, 1 or 2\./);assert.equal(bb.devices[0].name,'Switch');assert.equal(s.mode,'user');
 assert.deepEqual(m.nextCommands({...blank(),devices:[fresh]},'sw',m.consoleStartCli(fresh)).map(x=>x.cmd),['yes','no']);
 // running-config http dedupe; show run at > → invalid + tip; CONFIG_I on end only
 const rc=runLiveCli(b,'r1',initialCli,'show run').output;assert.equal((rc.match(/^ip http server$/gm)??[]).length,1);assert.doesNotMatch(rc,/ip http secure-server/);
 assert.match(runLiveCli(b,'r1',{mode:'user',port:''},'show run').output,/% Invalid input[\s\S]*type `enable` first/);
 const cf=run(b,'r1',['conf t','interface loopback 9','exit','end']);assert.equal((cf.out.match(/SYS-5-CONFIG_I/g)??[]).length,1);assert.match(cf.out.trim().split('\n').at(-1)!,/SYS-5-CONFIG_I/);
});
