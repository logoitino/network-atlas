/* v34 CLI: IPv6 / OSPFv3, RIP, EIGRP, redistribution, L2 security, VTP, MST, SPAN, MAC table, tracking, AAA, PPPoE dialer,
   QoS MQC, honest "not simulated" refusals, show interfaces speed/duplex, host ftp/tftp/nslookup/netstat and IPv6. */
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {dev,board,link,cli,show,host,newRt} from './enterprise-kit.ts';
import {runningConfig} from '../src/cli/ios.ts';
import {runHostSession} from '../src/manage.ts';

const N=(d:{net?:unknown})=>d.net as Record<string,any>;

test('IPv6 on IOS: addresses (EUI-64, link-local), OSPFv3 adjacency, ipv6 route, ACL, DHCPv6 pool; engine-backed shows and IOS-format ping/traceroute',()=>{
 const rt=newRt();let b=board([dev('router','r','R1','c8300-2n2s-4t2x'),dev('router','s','R2','c8300-2n2s-4t2x')]);b=link(b,'r','Gi0/0/0','s','Gi0/0/0');
 for(const [id,ip,rid] of [['r','2001:db8:12::1','1.1.1.1'],['s','2001:db8:12::2','2.2.2.2']])b=cli(b,id,['configure terminal','ipv6 unicast-routing','interface Gi0/0/0',`ipv6 address ${ip}/64`,'ipv6 ospf 1 area 0','no shutdown','exit','ipv6 router ospf 1',`router-id ${rid}`,'end'],rt).b;
 assert.match(show(b,'r','ping 2001:db8:12::2',rt),/Sending 5, 100-byte ICMP Echos to 2001:DB8:12::2, timeout is 2 seconds:\n!!!!!\nSuccess rate is 100 percent \(5\/5\)/);
 const r=cli(b,'r',['configure terminal','interface Loopback0','ipv6 address 2001:db8:99::/64 eui-64','ipv6 address fe80::1 link-local','exit','ipv6 route ::/0 2001:db8:12::2','ipv6 access-list NO-TELNET','deny tcp any any eq telnet','permit ipv6 any any','exit','ipv6 dhcp pool LAN','address prefix 2001:db8:5::/64','dns-server 2001:db8:5::53','end'],rt);assert.deepEqual(r.errors,[]);b=r.b;
 const n=N(b.devices[0]);assert.equal(n.ipv6Routing,true);assert.deepEqual(n.ifaces.Cu1.ipv6.addresses,[{addr:'2001:db8:12::1',len:64}]);assert.deepEqual(n.ifaces.Cu1.ipv6.ospf,{pid:1,area:0});
 assert.deepEqual(n.loopbacks['0'].ipv6.addresses,[{addr:'2001:db8:99::',len:64,eui64:true},{addr:'fe80::1',len:128,linkLocal:true}]);assert.deepEqual(n.ipv6Routes,[{prefix:'::',len:0,nextHop:'2001:db8:12::2'}]);
 assert.deepEqual(n.ipv6Acls['NO-TELNET'].rules.map((x:any)=>[x.seq,x.action,x.proto,x.dport]),[[10,'deny','tcp',23],[20,'permit','ipv6',undefined]]);assert.deepEqual(n.ipv6DhcpPools,[{name:'LAN',addressPrefix:{prefix:'2001:db8:5::',len:64},dns:['2001:db8:5::53']}]);
 const rc=runningConfig(b.devices[0]);for(const re of [/^ipv6 unicast-routing$/m,/ ipv6 address 2001:DB8:12::1\/64\n ipv6 ospf 1 area 0/,/ ipv6 address 2001:DB8:99::\/64 eui-64/,/ ipv6 address FE80::1 link-local/,/^ipv6 router ospf 1\n router-id 1\.1\.1\.1/m,/^ipv6 route ::\/0 2001:DB8:12::2$/m,/^ipv6 access-list NO-TELNET\n sequence 10 deny tcp any any eq 23/m,/^ipv6 dhcp pool LAN\n address prefix 2001:DB8:5::\/64/m])assert.match(rc,re);
 assert.match(show(b,'r','show ipv6 interface brief',rt),/GigabitEthernet0\/0\/0\s+\[up\/up\]\n\s+FE80::[0-9A-F:]+\n\s+2001:DB8:12::1/);
 assert.match(show(b,'r','show ipv6 ospf neighbor',rt),/2\.2\.2\.2\s+1\s+FULL/);assert.match(show(b,'r','show ipv6 neighbors',rt),/2001:DB8:12::2\s+\d+\s+[0-9a-f.]+\s+REACH\s+Gi0\/0\/0/);
 assert.match(show(b,'r','show ipv6 route',rt),/^C\s+2001:DB8:12::\/64 \[0\/0\]\n\s+via GigabitEthernet0\/0\/0, directly connected/m);
 assert.match(cli(b,'r',['configure terminal','ipv6 route 2001:db8:7::/64 fe80::2'],rt).out,/Interface has to be specified for a link-local nexthop/);
});

test('RIP and EIGRP (classic + named) with redistribution: stored per the contract, engine neighbours/topology in the shows, running-config',()=>{
 const rt=newRt();let b=board([dev('router','r','R1','c8300-2n2s-4t2x'),dev('router','s','R2','c8300-2n2s-4t2x')]);b=link(b,'r','Gi0/0/0','s','Gi0/0/0');
 for(const [id,ip] of [['r','10.0.0.1'],['s','10.0.0.2']])b=cli(b,id,['configure terminal','interface Gi0/0/0',`ip address ${ip} 255.255.255.0`,'no shutdown','exit','router eigrp 10','network 10.0.0.0','eigrp router-id '+ip,'end'],rt).b;
 let r=cli(b,'r',['configure terminal','router eigrp 10','redistribute static metric 10000 100 255 1 1500','variance 2','exit','router rip','version 2','network 172.16.0.0','no auto-summary','redistribute eigrp 10 metric 3','exit','router eigrp CORP','address-family ipv4 unicast autonomous-system 20','network 192.168.1.0 0.0.0.255','exit-address-family','exit','router ospf 1','redistribute eigrp 10 subnets','area 2 stub no-summary','end'],rt);assert.deepEqual(r.errors,[]);b=r.b;
 const n=N(b.devices[0]);const e10=n.eigrp.find((e:any)=>e.asn===10);assert.equal(e10.family,'ipv4');assert.deepEqual(e10.redistribute,[{from:'static',metric:[10000,100,255,1,1500]}]);assert.equal(e10.variance,2);
 assert.deepEqual(n.rip,{networks:['172.16.0.0'],version:2,autoSummary:false,redistribute:[{from:'eigrp',id:10,metric:3}]});assert.deepEqual(n.eigrp.find((e:any)=>e.name==='CORP'),{asn:20,family:'ipv4',networks:[{net:'192.168.1.0',wildcard:'0.0.0.255'}],name:'CORP'});
 assert.deepEqual(n.ospf.redistribute,[{from:'eigrp',id:10,subnets:true}]);assert.deepEqual(n.ospf.areas['2'],{stub:true,noSummary:true});
 assert.match(show(b,'r','show ip eigrp neighbors',rt),/EIGRP-IPv4 Neighbors for AS\(10\)[\s\S]*10\.0\.0\.2\s+Gi0\/0\/0\s+\d+/);assert.match(show(b,'r','show ip eigrp topology',rt),/P 10\.0\.0\.0\/24, 1 successors, FD is \d+/);
 const rc=runningConfig(b.devices[0]);for(const re of [/^router eigrp 10\n network 10\.0\.0\.0\n redistribute static metric 10000 100 255 1 1500\n variance 2/m,/^router rip\n version 2\n network 172\.16\.0\.0\n redistribute eigrp 10 metric 3\n no auto-summary/m,/^router eigrp CORP\n !\n address-family ipv4 unicast autonomous-system 20\n  network 192\.168\.1\.0 0\.0\.0\.255/m,/^router ospf 1\n area 2 stub no-summary\n redistribute eigrp 10 subnets/m])assert.match(rc,re);
 assert.match(show(b,'r','show ip protocols',rt),/Routing Protocol is "rip"[\s\S]*Automatic network summarization is not in effect[\s\S]*Routing Protocol is "eigrp 10"/);
 assert.match(cli(b,'r',['configure terminal','router ospf 1','redistribute eigrp'],rt).out,/% Incomplete command\./);
});

test('L2 security, VTP, MST, STP defaults/guards, SPAN, static MAC, LACP priorities, IP SLA/track/HSRP track, AAA — stored and rendered',()=>{
 const rt=newRt();let b=board([dev('switch','s','SW','c9300-48p')]);
 const r=cli(b,'s',['configure terminal','vlan 10','exit','ip dhcp snooping','ip dhcp snooping vlan 10','ip arp inspection vlan 10','ip arp inspection validate src-mac ip','interface Gi1/0/48','ip dhcp snooping trust','ip arp inspection trust','exit','interface Gi1/0/1','ip dhcp snooping limit rate 15','ip verify source','spanning-tree guard root','lacp port-priority 100','exit',
  'vtp domain LAB','vtp version 2','spanning-tree mode mst','spanning-tree mst configuration','name LAB','revision 1','instance 1 vlan 10,20','exit','spanning-tree mst 1 priority 4096','spanning-tree portfast default','spanning-tree portfast bpduguard default','spanning-tree loopguard default','monitor session 1 source interface Gi1/0/1 - 2 rx','monitor session 1 destination interface Gi1/0/10',
  'mac address-table static 0000.1111.2222 vlan 10 interface Gi1/0/5','mac address-table aging-time 600','lacp system-priority 100','ip sla 1','icmp-echo 10.0.0.1','frequency 10','exit','ip sla schedule 1 life forever start-time now','track 1 ip sla 1 reachability','track 2 interface Gi1/0/48 line-protocol','interface vlan 10','ip address 10.0.10.2 255.255.255.0','standby 10 ip 10.0.10.1','standby 10 track 1 decrement 20','exit',
  'aaa new-model','radius server RAD1','address ipv4 10.0.0.50 auth-port 1812 acct-port 1813','key s3cret','exit','aaa authentication login VTY group radius local','line vty 0 4','login authentication VTY','end'],rt);assert.deepEqual(r.errors,[]);b=r.b;
 const n=N(b.devices[0]);assert.deepEqual(n.dhcpSnooping,{vlans:[10],enabled:true});assert.deepEqual(n.arpInspection,{vlans:[10],validate:['src-mac','ip']});
 assert.deepEqual([n.ifaces.Cu48.dhcpTrust,n.ifaces.Cu48.arpTrust,n.ifaces.Cu1.dhcpRateLimit,n.ifaces.Cu1.ipVerifySource,n.ifaces.Cu1.guard,n.ifaces.Cu1.lacpPortPriority],[true,true,15,true,'root',100]);
 assert.deepEqual(n.vtp,{mode:'server',revision:0,domain:'LAB',version:2});assert.equal(n.stp.mode,'mst');assert.deepEqual(n.mst,{instances:{'1':[10,20]},name:'LAB',revision:1,priority:{'1':4096}});assert.deepEqual(n.stpDefaults,{portfast:true,bpduguard:true,loopguard:true});
 assert.deepEqual(n.span,[{session:1,sources:[{port:'Cu1',dir:'rx'},{port:'Cu2',dir:'rx'}],dest:'Cu10'}]);assert.deepEqual(n.staticMacs,[{mac:'00:00:11:11:22:22',vlan:10,port:'Cu5'}]);assert.equal(n.macAging,600);assert.equal(n.lacpSystemPriority,100);
 {const {scheduledAt,...sla1}=n.ipSla['1'];assert.equal(typeof scheduledAt,'number');assert.deepEqual(sla1,{type:'icmp-echo',target:'10.0.0.1',frequencyS:10,scheduled:true});}assert.deepEqual(n.track,{'1':{type:'ip-sla',sla:1,what:'reachability'},'2':{type:'interface',iface:'Cu48',what:'line-protocol'}});assert.deepEqual(n.svis['10'].standby['10'].track,[{object:1,decrement:20}]);
 assert.deepEqual(n.aaa,{newModel:true,radius:[{ip:'10.0.0.50',key:'s3cret',name:'RAD1'}],login:{VTY:['group radius','local']}});assert.equal(n.vtyAuthList,'VTY');
 const rc=runningConfig(b.devices[0]);for(const re of [/^ip dhcp snooping vlan 10\nip dhcp snooping$/m,/^spanning-tree mst configuration\n name LAB\n revision 1\n instance 1 vlan 10,20/m,/^monitor session 1 source interface GigabitEthernet1\/0\/1 rx$/m,/^monitor session 1 destination interface GigabitEthernet1\/0\/10$/m,/^mac address-table static 0000\.1111\.2222 vlan 10 interface GigabitEthernet1\/0\/5$/m,/^ip sla schedule 1 life forever start-time now$/m,/ standby 10 track 1 decrement 20/,/^aaa new-model\naaa authentication login VTY group radius local/m,/^radius server RAD1\n address ipv4 10\.0\.0\.50/m,/ login authentication VTY/])assert.match(rc,re);
 assert.doesNotMatch(rc,/no aaa new-model/);assert.equal((rc.match(/^spanning-tree mode mst$/gm)??[]).length,1);
 assert.match(show(b,'s','show monitor session 1',rt),/RX Only\s+: Gi1\/0\/1,Gi1\/0\/2[\s\S]*Destination Ports\s+: Gi1\/0\/10/);assert.match(show(b,'s','show spanning-tree mst configuration',rt),/0\s+1-9,11-19,21-4094\n1\s+10,20/);
 // VTP client refuses VLANs; server bumps the revision
 assert.match(cli(b,'s',['configure terminal','vtp mode client','vlan 30'],rt).out,/VTP VLAN configuration not allowed when device is in CLIENT mode\./);
 const sv=cli(b,'s',['configure terminal','vlan 40','end'],rt).b;assert.equal(N(sv.devices[0]).vtp.revision,1);
 assert.doesNotMatch(cli(b,'s',['configure terminal','interface vlan 10','standby 10 track 9'],rt).out,/%/,'forward reference to a track object is accepted');
});

test('QoS MQC: class-map match dscp/precedence, policy priority/bandwidth/police/set, service-policy (queueing refused inbound), qosMqc synced; PPPoE dialer',()=>{
 const rt=newRt();let b=board([dev('router','r','R1','c8300-2n2s-4t2x')]);
 let r=cli(b,'r',['configure terminal','class-map match-any VOICE','match dscp ef','match ip precedence 5','exit','class-map match-all WEB','match access-group name WEB-ACL'],rt);assert.doesNotMatch(r.out,/%/,'IOS accepts a class matching an ACL defined later');
 r=cli(b,'r',['configure terminal','class-map match-any VOICE','match dscp ef','exit','policy-map WAN-OUT','class VOICE','priority percent 20','bandwidth 1000','exit','class class-default','fair-queue','police cir 1000000 conform-action transmit exceed-action drop','set dscp af11','exit','exit','interface Gi0/0/0','service-policy output WAN-OUT','exit','interface Gi0/0/1','service-policy input WAN-OUT','end'],rt);
 assert.match(r.out,/Must remove "priority" command before issuing "bandwidth"/);assert.match(r.out,/Queueing actions \(priority\/bandwidth\/shape\) are only allowed on output policies/);b=r.b;
 const q=N(b.devices[0]).qosMqc;assert.deepEqual(q.classMaps.VOICE,{matchAll:false,match:[{dscp:['ef']}]});assert.deepEqual(q.policyMaps['WAN-OUT'].classes,[{name:'VOICE',actions:{priorityPct:20}},{name:'class-default',actions:{fairQueue:true,police:{cirBps:1000000,exceed:'drop'},set:{dscp:'af11'}}}]);
 assert.deepEqual(N(b.devices[0]).ifaces.Cu1.servicePolicy,{out:'WAN-OUT'});assert.equal(N(b.devices[0]).ifaces.Cu2?.servicePolicy,undefined);
 assert.match(runningConfig(b.devices[0]),/^policy-map WAN-OUT\n class VOICE\n  priority percent 20\n class class-default\n  police cir 1000000\n   conform-action transmit\n   exceed-action drop\n  set dscp af11\n  fair-queue/m);
 assert.match(show(b,'r','show policy-map interface Gi0/0/0',rt),/Service-policy output: WAN-OUT[\s\S]*Class-map: VOICE \(match-any\)[\s\S]*Match: dscp ef[\s\S]*Strict Priority/);
 r=cli(b,'r',['configure terminal','interface Gi0/0/0','pppoe enable group global','pppoe-client dial-pool-number 1','exit','interface Dialer1','ip address negotiated','mtu 1492','encapsulation ppp','dialer pool 1','ppp chap hostname user@isp','ppp chap password pw','ip nat outside','end'],rt);assert.deepEqual(r.errors,[]);b=r.b;
 assert.deepEqual(N(b.devices[0]).dialers['1'],{pool:1,ip:'negotiated',mtu:1492,ppp:{chapHostname:'user@isp',chapPassword:'pw'},natOutside:true});assert.deepEqual(N(b.devices[0]).ifaces.Cu1.pppoe,{client:{dialPool:1}});
 assert.match(runningConfig(b.devices[0]),/^interface Dialer1\n ip address negotiated\n mtu 1492\n ip nat outside\n encapsulation ppp\n dialer pool 1/m);
});

test('honest refusals: no misleading "did you mean"; known-missing features say "Not simulated in Network Atlas"; show interfaces speed/duplex match status',()=>{
 const rt=newRt();let b=board([dev('switch','s','SW','c9300-48p')]);
 const g=cli(b,'s',['configure terminal','glbp 1 ip 10.0.0.1'],rt).out;assert.doesNotMatch(g,/did you mean/);
 const x=cli(b,'s',['configure terminal','ip multicast-routing'],rt).out;assert.match(x,/Not simulated in Network Atlas/);assert.doesNotMatch(x,/did you mean/);
 for(const l of ['vtp mode transparent','mls qos','mac address-table aging-time 300','track 1 interface Gi1/0/1 line-protocol'])assert.doesNotMatch(cli(b,'s',['configure terminal',l],rt).out,/Invalid input|did you mean/,l);
 b=cli(b,'s',['configure terminal','interface Gi1/0/1','speed 100','duplex half','end'],rt).b;assert.match(show(b,'s','show interfaces Gi1/0/1',rt),/Half-duplex, 100Mb\/s/);assert.match(show(b,'s','show interfaces status',rt),/Gi1\/0\/1\s.*half\s+100/);
});

test('host shells: Windows interactive ftp (login, put/ls/get), tftp, interactive nslookup, netstat; IPv6 in ipconfig, ping ::1 and SLAAC ping',()=>{
 const rt=newRt();let b=board([dev('router','r','R1','c8300-2n2s-4t2x'),dev('workstation','pc','PC','optiplex-7010t'),dev('server','s','SRV','r760')]);b=link(b,'r','Gi0/0/1','pc','Ethernet');b=link(b,'r','Gi0/0/0','s','eno1');
 b=cli(b,'r',['configure terminal','ipv6 unicast-routing','interface Gi0/0/1','ip address 10.1.1.1 255.255.255.0','ipv6 address 2001:db8:1::1/64','no shutdown','interface Gi0/0/0','ip address 10.2.2.1 255.255.255.0','no shutdown','end'],rt).b;
 b=host(b,'s',['ip addr add 10.2.2.10/24 dev eno1','ip route add default via 10.2.2.1'],rt).b;b={...b,devices:b.devices.map(d=>d.id==='s'?{...d,net:{...d.net,services:{ftp:{enabled:true},tftp:{enabled:true}},users:[{name:'cisco',privilege:1,secret:'cisco'}]}}:d)} as typeof b;
 b=host(b,'pc',['netsh interface ip set address "Ethernet" static 10.1.1.20 255.255.255.0 10.1.1.1'],rt).b;
 let s:any={};const run=(l:string)=>{const r=runHostSession(b,rt,'pc',s,l);b=r.board;s=r.session;return r;};
 const ip=run('ipconfig').output;assert.match(ip,/IPv6 Address\. \. \. \. \. \. \. \. \. \. \. : 2001:db8:1:0:[0-9a-f:]+/);assert.match(ip,/Link-local IPv6 Address \. \. \. \. \. : fe80::[0-9a-f:]+%12/);assert.match(ip,/Default Gateway \. \. \. \. \. \. \. \. \. : fe80::[0-9a-f:]+%12\n\s+10\.1\.1\.1/);
 assert.match(run('ping ::1').output,/Received = 4, Lost = 0/);assert.match(run('ping 2001:db8:1::1').output,/Reply from 2001:db8:1::1: time/);
 assert.match(run('netstat -an').output,/TCP\s+0\.0\.0\.0:135\s+0\.0\.0\.0:0\s+LISTENING/);
 let r=run('ftp 10.2.2.10');assert.match(r.output,/220 SRV FTP server ready/);assert.equal(r.prompt,'User (10.2.2.10:(none)): ');run('cisco');r=run('wrong');assert.match(r.output,/530 Login incorrect/);assert.equal(r.prompt,'ftp> ');
 r=run('open 10.2.2.10');run('cisco');r=run('cisco');assert.match(r.output,/230 User logged in/);assert.match(run('get missing.txt').output,/550 missing\.txt: No such file or directory/);
 assert.match(run('put notes.txt').output,/226 Transfer complete/);assert.match(run('ls').output,/notes\.txt/);assert.match(run('bye').output,/221 Goodbye/);assert.equal(s.app,undefined);
 assert.deepEqual((N(b.devices[2]).ftpFiles??[]).map((f:any)=>f.name),['notes.txt']);assert.match(run('tftp -i 10.2.2.10 get notes.txt').output,/Transfer successful: \d+ bytes/);assert.match(run('tftp -i 10.2.2.10 get nope.txt').output,/File not found/);
 r=run('nslookup');assert.equal(r.prompt,'> ');assert.match(r.output,/Default servers are not available/);assert.equal(run('exit').prompt.endsWith('>'),true);
});

test('Junos IPv6: family inet6 addresses (lo0, irb, ge), rib inet6.0 static route, ospf3 and router-advertisement → contract fields; shows read the engine',()=>{
 const rt=newRt();let b=board([dev('switch','j','EX','ex4300-48p')]);
 const r=cli(b,'j',['configure','set interfaces ge-0/0/0 unit 0 family inet6 address 2001:db8:a::1/64','set interfaces lo0 unit 0 family inet6 address 2001:db8:ff::1/128','set protocols ospf3 area 0.0.0.0 interface ge-0/0/0.0','set protocols router-advertisement interface ge-0/0/0.0','set routing-options rib inet6.0 static route ::/0 next-hop 2001:db8:a::fe','commit'],rt);assert.deepEqual(r.errors,[]);b=r.b;
 const n=N(b.devices[0]);assert.equal(n.ipv6Routing,true);assert.deepEqual(n.ifaces.Cu1.ipv6,{addresses:[{addr:'2001:db8:a::1',len:64}],ospf:{pid:1,area:0}});assert.deepEqual(n.loopbacks['0'].ipv6.nd,{suppressRa:true});assert.deepEqual(n.ipv6Routes,[{prefix:'::',len:0,nextHop:'2001:db8:a::fe'}]);assert.equal(n.ospfv3.pid,1);
 const sc=show(b,'j','show configuration | display set',rt);assert.match(sc,/set interfaces ge-0\/0\/0 unit 0 family inet6 address 2001:db8:a::1\/64/);assert.match(sc,/set protocols ospf3 area 0\.0\.0\.0 interface ge-0\/0\/0\.0/);assert.match(sc,/set routing-options rib inet6\.0 static route ::\/0 next-hop 2001:db8:a::fe/);
 assert.match(show(b,'j','show route table inet6.0',rt),/inet6\.0: \d+ destinations/);
});
