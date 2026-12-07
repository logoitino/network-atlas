/* v34 group 4 wiring: serial shows from rt.serialInfo, PPPoE sessions, track state, QoS counters, AAA vty login +
   `test aaa`, extended ping options (IOS / Windows / Linux). */
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {blank,make,type Board,type Device} from '../src/board.ts';
import {createNetRuntime} from '../src/net/engine.ts';
import type {NetConfig} from '../src/net/types.ts';
import {cli,show,dev,board,link,host,newRt} from './enterprise-kit.ts';
import {runHostSession} from '../src/manage.ts';
import {serializeBoard,parseBoard} from '../src/board.ts';
import {runningConfig} from '../src/cli/ios.ts';

const P='255.255.255.252';
const R=(id:string,n:number,net:Partial<NetConfig>,hw?:unknown):Device=>({...make('router',n),id,name:id.toUpperCase(),modelKey:'c8300-2n2s-4t2x',net,...(hw?{hw}:{})} as Device);
const NIM={modules:[{slot:'NIM1',model:'NIM-2T',installed:true}]};
function serialBoard():Board{const b=blank();b.devices.push(R('r1',0,{},NIM),R('r2',1,{},NIM));b.cables.push({id:'s',a:{device:'r1',port:'Se1'},b:{device:'r2',port:'Se1'},media:'copper',type:'serial-v35'} as never);return b;}

test('serial: typed CLI (Serial0/1/0, encapsulation ppp, CHAP, clock rate on the DCE) → show interfaces / show controllers read rt.serialInfo',()=>{
 const rt=createNetRuntime();let b=serialBoard();
 b=cli(b,'r1',['configure terminal','username R2 secret cisco','interface Serial0/1/0','ip address 10.0.12.1 '+P,'encapsulation ppp','ppp authentication chap','no shutdown','end'],rt).b;
 b=cli(b,'r2',['configure terminal','username R1 secret cisco','interface Serial0/1/0','ip address 10.0.12.2 '+P,'encapsulation ppp','ppp authentication chap','no shutdown','end'],rt).b;
 assert.match(show(b,'r2','show controllers Serial0/1/0',rt),/DCE V\.35, no clock/);assert.match(show(b,'r1','show interfaces Serial0/1/0',rt),/line protocol is down[\s\S]*Encapsulation PPP, LCP (Listen|Closed)/);
 b=cli(b,'r2',['configure terminal','interface Serial0/1/0','clock rate 64000','end'],rt).b;
 assert.match(show(b,'r2','show controllers Serial0/1/0',rt),/DCE V\.35, clock rate 64000/);assert.match(show(b,'r1','show controllers Serial0/1/0',rt),/DTE V\.35 TX and RX clocks detected/);assert.match(show(b,'r1','show controllers serial 0/1/0',rt),/DTE V\.35 TX and RX clocks detected/);
 const si=show(b,'r1','show interfaces Serial0/1/0',rt);assert.match(si,/Serial0\/1\/0 is up, line protocol is up/);assert.match(si,/Encapsulation PPP, LCP Open/);assert.match(si,/Hardware is NIM-2T/);
 assert.match(show(b,'r1','ping 10.0.12.2',rt),/!!!!!/);
 assert.match(cli(b,'r1',['configure terminal','interface Serial0/1/0','clock rate 12345'],rt).out,/Clockrate 12345 is not supported/);
});

test('object tracking + QoS counters + PPPoE session table come from the runtime',()=>{
 const rt=newRt();let b=board([dev('router','r','R1','c8300-2n2s-4t2x'),dev('router','s','R2','c8300-2n2s-4t2x')]);b=link(b,'r','Gi0/0/0','s','Gi0/0/0');
 for(const [id,ip] of [['r','10.0.0.1'],['s','10.0.0.2']])b=cli(b,id,['configure terminal','interface Gi0/0/0',`ip address ${ip} 255.255.255.0`,'no shutdown','end'],rt).b;
 b=cli(b,'r',['configure terminal','ip sla 1','icmp-echo 10.0.0.2','exit','ip sla schedule 1 life forever start-time now','track 1 ip sla 1 reachability','track 2 interface Gi0/0/0 line-protocol','ip route 0.0.0.0 0.0.0.0 10.0.0.2 track 1','end'],rt).b;
 const t=show(b,'r','show track',rt);assert.match(t,/Track 1\n  IP SLA 1 reachability\n  Reachability is Up/);assert.match(t,/Track 2\n  Interface GigabitEthernet0\/0\/0 line-protocol\n  Line protocol is Up/);assert.match(t,/Tracked by:\n    STATIC-IP-ROUTING 0/);
 b=cli(b,'s',['configure terminal','interface Gi0/0/0','shutdown','end'],rt).b;assert.match(show(b,'r','show track',rt),/Track 1\n  IP SLA 1 reachability\n  Reachability is Down/);
 b=cli(b,'r',['configure terminal','class-map match-any VOICE','match dscp ef','exit','policy-map OUT','class VOICE','priority percent 20','exit','exit','interface Gi0/0/0','service-policy output OUT','end'],rt).b;
 const pm=show(b,'r','show policy-map interface Gi0/0/0',rt);assert.match(pm,/Service-policy output: OUT[\s\S]*Class-map: VOICE \(match-any\)\n\s+\d+ packets, \d+ bytes/);
 assert.match(show(b,'r','show pppoe session',rt),/0 client sessions/);
});

test('AAA: telnet into a router with aaa new-model asks Username/Password and authenticates through rt.aaaLogin (local fallback); `test aaa`',()=>{
 const rt=newRt();let b=board([dev('router','r','R1','c8300-2n2s-4t2x'),dev('router','s','R2','c8300-2n2s-4t2x')]);b=link(b,'r','Gi0/0/0','s','Gi0/0/0');
 for(const [id,ip] of [['r','10.0.0.1'],['s','10.0.0.2']])b=cli(b,id,['configure terminal','interface Gi0/0/0',`ip address ${ip} 255.255.255.0`,'no shutdown','end'],rt).b;
 b=cli(b,'s',['configure terminal','username admin privilege 15 secret Pa55','aaa new-model','aaa authentication login default local','line vty 0 4','transport input telnet ssh','end'],rt).b;
 let r=cli(b,'r',['telnet 10.0.0.2'],rt);assert.match(r.out,/User Access Verification\n\nUsername: /);
 r=cli(b,'r',['telnet 10.0.0.2','admin','wrong'],rt);assert.match(r.out,/% Authentication failed\n\nUsername: /);
 r=cli(b,'r',['telnet 10.0.0.2','admin','Pa55','show privilege'],rt);assert.match(r.out,/Current privilege level is 15/);
 const ta=show(b,'s','test aaa group radius admin Pa55 legacy',rt);assert.match(ta,/No authoritative response from any server\./);
});

test('extended ping: IOS size/df-bit/repeat, Windows -l -f -i, Linux -s -M do -t reach rt.ping options',()=>{
 const rt=newRt();let b=board([dev('router','r','R1','c8300-2n2s-4t2x'),dev('router','s','R2','c8300-2n2s-4t2x'),dev('workstation','pc','PC','optiplex-7010t'),dev('server','l','LNX','r760')]);b=link(b,'r','Gi0/0/0','s','Gi0/0/0');b=link(b,'r','Gi0/0/1','pc','Ethernet');b=link(b,'r','Gi0/0/2','l','eno1');
 for(const [id,ip] of [['r','10.0.0.1'],['s','10.0.0.2']])b=cli(b,id,['configure terminal','interface Gi0/0/0',`ip address ${ip} 255.255.255.0`,'no shutdown','end'],rt).b;
 b=cli(b,'r',['configure terminal','interface Gi0/0/1','ip address 10.1.1.1 255.255.255.0','no shutdown','interface Gi0/0/2','ip address 10.3.3.1 255.255.255.0','no shutdown','end'],rt).b;b=cli(b,'s',['configure terminal','ip route 0.0.0.0 0.0.0.0 10.0.0.1','end'],rt).b;b=cli(b,'r',['configure terminal','interface Gi0/0/0','mtu 1400','end'],rt).b;
 b=host(b,'pc',['netsh interface ip set address "Ethernet" static 10.1.1.20 255.255.255.0 10.1.1.1'],rt).b;b=host(b,'l',['ip addr add 10.3.3.10/24 dev eno1','ip route add default via 10.3.3.1'],rt).b;
 assert.match(show(b,'r','ping 10.0.0.2 size 1000 repeat 3',rt),/Sending 3, 1000-byte ICMP Echos[\s\S]*!!/);assert.match(show(b,'r','ping 10.0.0.2 size 1500 df-bit',rt),/Sending 5, 1500-byte[\s\S]*Success rate is 0 percent/);
 assert.match(show(b,'r','ping 10.0.0.2 bogus',rt),/% Invalid input detected/);
 const hs=(id:string,l:string)=>runHostSession(b,rt,id,{},l).output;
 assert.match(hs('pc','ping -n 2 -l 1000 10.0.0.2'),/Received = 2/);assert.match(hs('pc','ping -n 2 -l 1472 -f 10.0.0.2'),/Packet needs to be fragmented but DF set|Lost = 2/);assert.match(hs('pc','ping -i 1 -n 1 10.0.0.2'),/TTL expired in transit|Request timed out|Reply from 10\.1\.1\.1/);
 assert.match(hs('l','ping -c 2 -s 1000 10.0.0.2'),/2 packets transmitted, 2 received/);assert.match(hs('l','ping -c 2 -s 1472 -M do 10.0.0.2'),/2 packets transmitted, 0 received|Frag needed|message too long/i);assert.match(hs('l','ping -M bad 10.0.0.2'),/invalid -M argument/);
});

test('learn-agent blockers: Serial0/1/0 naming, interface static routes (Dialer/Null0/Tunnel/IF+NH), PPPoE + IPv6 survive save/load, HSRP tracking in show standby brief',()=>{
 const rt=newRt();
 // naming
 let b=serialBoard();assert.match(show(b,'r1','show ip interface brief',rt),/^Serial0\/1\/0\s/m);assert.doesNotMatch(cli(b,'r1',['configure terminal','interface Serial0/1/0'],rt).out,/Invalid input/);
 // routes out of an interface
 let c=board([dev('router','r','R1','c8300-2n2s-4t2x')]);
 let r=cli(c,'r',['configure terminal','interface Gi0/0/0','pppoe enable group global','pppoe-client dial-pool-number 1','exit','interface Dialer1','ip address negotiated','encapsulation ppp','dialer pool 1','ppp chap hostname home1','ppp chap password pw','exit','ip route 0.0.0.0 0.0.0.0 Dialer1','ip route 10.9.0.0 255.255.0.0 Null0','ip route 10.7.0.0 255.255.0.0 Gi0/0/1 10.0.0.2','ipv6 unicast-routing','ipv6 route ::/0 2001:db8::1','end'],rt);assert.deepEqual(r.errors,[]);c=r.b;
 const rc=runningConfig(c.devices[0]);for(const re of [/^ip route 0\.0\.0\.0 0\.0\.0\.0 Dialer1$/m,/^ip route 10\.9\.0\.0 255\.255\.0\.0 Null0$/m,/^ip route 10\.7\.0\.0 255\.255\.0\.0 GigabitEthernet0\/0\/1 10\.0\.0\.2$/m])assert.match(rc,re);
 // save / load keeps the dialer (ip negotiated), pppoe client and IPv6 routes
 const back=parseBoard(serializeBoard(c));const n=back.devices[0].net as any;assert.equal(n.dialers['1'].ip,'negotiated');assert.deepEqual(n.ifaces.Cu1.pppoe,{client:{dialPool:1}});assert.deepEqual(n.ipv6Routes,[{prefix:'::',len:0,nextHop:'2001:db8::1'}]);
 assert.equal(runningConfig(back.devices[0]),rc);
 // HSRP: R1 110 tracks its uplink (decrement 20); uplink down → R2 (100) becomes Active
 let h=board([dev('router','a','R1','c8300-2n2s-4t2x'),dev('router','z','R2','c8300-2n2s-4t2x'),dev('switch','sw','SW','c9300-48p')]);h=link(h,'a','Gi0/0/0','sw','Gi1/0/1');h=link(h,'z','Gi0/0/0','sw','Gi1/0/2');h=link(h,'a','Gi0/0/1','z','Gi0/0/1');
 h=cli(h,'a',['configure terminal','track 1 interface Gi0/0/1 line-protocol','interface Gi0/0/1','ip address 10.9.9.1 255.255.255.252','no shutdown','interface Gi0/0/0','ip address 10.0.0.2 255.255.255.0','standby 1 ip 10.0.0.1','standby 1 priority 110','standby 1 preempt','standby 1 track 1 decrement 20','no shutdown','end'],rt).b;
 h=cli(h,'z',['configure terminal','interface Gi0/0/1','ip address 10.9.9.2 255.255.255.252','no shutdown','interface Gi0/0/0','ip address 10.0.0.3 255.255.255.0','standby 1 ip 10.0.0.1','standby 1 preempt','no shutdown','end'],rt).b;
 assert.match(show(h,'a','show standby brief',rt),/Gi0\/0\/0\s+1\s+110 P Active/);
 h=cli(h,'a',['configure terminal','interface Gi0/0/1','shutdown','end'],rt).b;
 assert.match(show(h,'a','show standby brief',rt),/Gi0\/0\/0\s+1\s+90\s+P Standby/);assert.match(show(h,'z','show standby brief',rt),/Gi0\/0\/0\s+1\s+100 P Active/);
 assert.match(show(h,'a','show standby',rt),/Priority 90 \(configured 110\)\n    Track object 1 state Down decrement 20/);
});

test('console AAA: line con 0 login authentication / default list → Username/Password via rt.aaaLogin console; off without aaa; local fallback without a runtime',async()=>{
 const {consoleStartCli,consoleBanner,runLiveCli,cliPrompt}=await import('../src/manage.ts');
 const rt=newRt();let b=board([dev('router','r','R1','c8300-2n2s-4t2x')]);const id=b.devices[0].id;
 assert.equal(consoleStartCli(b.devices[0]).confirm,undefined,'no AAA → plain console');assert.doesNotMatch(consoleBanner(b.devices[0]),/Username/);
 b=cli(b,'r',['configure terminal','username admin privilege 15 secret Pa55','username op secret op1','aaa new-model','aaa authentication login CON local','line con 0','login authentication CON','end'],rt).b;
 const d=b.devices[0];assert.match(runningConfig(d),/^line con 0\n login authentication CON/m);assert.match(consoleBanner(d),/User Access Verification\n\nUsername: $/);
 let s=consoleStartCli(d);assert.equal(s.confirm,'conuser');assert.equal(cliPrompt(d,s),'');
 let r=runLiveCli(b,id,s,'admin',rt);assert.equal(r.output,'Password: ');r=runLiveCli(b,id,r.session,'nope',rt);assert.match(r.output,/% Authentication failed\n\nUsername: /);
 r=runLiveCli(b,id,r.session,'admin',rt);r=runLiveCli(b,id,r.session,'Pa55',rt);assert.equal(r.session.mode,'exec');assert.equal(cliPrompt(d,r.session),'R1#');
 r=runLiveCli(b,id,consoleStartCli(d),'op',rt);r=runLiveCli(b,id,r.session,'op1',rt);assert.equal(r.session.mode,'user');
 r=runLiveCli(b,id,consoleStartCli(d),'admin');r=runLiveCli(b,id,r.session,'Pa55');assert.equal(r.session.mode,'exec','local method without a runtime');
 // default list applies to the console when no named list is set; no list → no console AAA
 let b2=cli(board([dev('router','r','R1','c8300-2n2s-4t2x')]),'r',['configure terminal','aaa new-model','end'],rt).b;assert.equal(consoleStartCli(b2.devices[0]).confirm,undefined);
 b2=cli(b2,'r',['configure terminal','aaa authentication login default local','end'],rt).b;assert.equal(consoleStartCli(b2.devices[0]).confirm,'conuser');
});

test('DAI rate limit: ip arp inspection limit rate N / none per port → arpRateLimit, running-config, show ip arp inspection interfaces; dhcp snooping limit rate too',()=>{
 const rt=newRt();let b=board([dev('switch','s','SW','c9300-48p')]);
 const r=cli(b,'s',['configure terminal','interface Gi1/0/1','ip arp inspection limit rate 25','ip dhcp snooping limit rate 10','exit','interface Gi1/0/48','ip arp inspection trust','ip arp inspection limit none','exit','interface Gi1/0/2','ip arp inspection limit rate 5000','end'],rt);
 assert.match(r.out,/ip arp inspection limit rate 5000\n\s*\^\n% Invalid input/);b=r.b;const n=b.devices[0].net as any;
 assert.deepEqual([n.ifaces.Cu1.arpRateLimit,n.ifaces.Cu1.dhcpRateLimit,n.ifaces.Cu48.arpRateLimit],[25,10,'none']);
 const rc=runningConfig(b.devices[0]);assert.match(rc,/ ip dhcp snooping limit rate 10\n ip arp inspection limit rate 25/);assert.match(rc,/ ip arp inspection trust\n ip arp inspection limit none/);
 const sh=show(b,'s','show ip arp inspection interfaces',rt);assert.match(sh,/Gi1\/0\/1\s+Untrusted\s+25\s+1/);assert.match(sh,/Gi1\/0\/48\s+Trusted\s+None\s+N\/A/);assert.match(sh,/Gi1\/0\/2\s+Untrusted\s+15\s+1/);
});
