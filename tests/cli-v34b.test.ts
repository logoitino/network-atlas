/* v34 group 4 wiring: serial shows from rt.serialInfo, PPPoE sessions, track state, QoS counters, AAA vty login +
   `test aaa`, extended ping options (IOS / Windows / Linux). */
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {blank,make,type Board,type Device} from '../src/board.ts';
import {createNetRuntime} from '../src/net/engine.ts';
import type {NetConfig} from '../src/net/types.ts';
import {cli,show,dev,board,link,host,newRt} from './enterprise-kit.ts';
import {runHostSession} from '../src/manage.ts';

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
 assert.match(show(b,'r2','show controllers Serial0/1/0',rt),/DCE V\.35, clock rate 64000/);assert.match(show(b,'r1','show controllers Serial0/1/0',rt),/DTE V\.35 TX and RX clocks detected/);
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
 r=cli(b,'r',['telnet 10.0.0.2','admin','Pa55'],rt);assert.match(r.out,/R2#/);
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
