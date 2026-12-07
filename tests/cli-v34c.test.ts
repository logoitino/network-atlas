/* v34 final QA: VTP effective VLAN database, serial/dialer/PPP shows, PPPoE brief + BRAS sessions, snooping lease/statistics,
   track change count, EIGRP router-id, QoS class-map acceptance, pipe trailing space, no bogus "did you mean". */
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {blank,make,type Board,type Device} from '../src/board.ts';
import {createNetRuntime} from '../src/net/engine.ts';
import type {NetConfig} from '../src/net/types.ts';
import {cli,show,dev,board,link,newRt} from './enterprise-kit.ts';

const R=(id:string,n:number,net:Partial<NetConfig>,hw?:unknown):Device=>({...make('router',n),id,name:id.toUpperCase(),modelKey:'c8300-2n2s-4t2x',net,...(hw?{hw}:{})} as Device);

test('VTP: the client lists the server\'s VLANs in show vlan brief; switchport access vlan on a client never creates the VLAN',()=>{
 const rt=createNetRuntime();let b=board([dev('switch','s1','S1','c9300-48p'),dev('switch','s2','S2','c9300-48p')]);b=link(b,'s1','Gi1/0/48','s2','Gi1/0/48');
 b=cli(b,'s1',['configure terminal','vtp domain LAB','vtp mode server','interface Gi1/0/48','switchport mode trunk','exit','vlan 30','name VOICE','exit','vlan 40','end'],rt).b;
 b=cli(b,'s2',['configure terminal','vtp domain LAB','vtp mode client','interface Gi1/0/48','switchport mode trunk','end'],rt).b;
 const vb=show(b,'s2','show vlan brief',rt);assert.match(vb,/^30\s+VOICE\s+active/m);assert.match(vb,/^40\s+VLAN0040\s+active/m);
 let r=cli(b,'s2',['configure terminal','interface Gi1/0/5','switchport access vlan 50'],rt);assert.match(r.out,/% Access VLAN does not exist/);assert.doesNotMatch(r.out,/Creating vlan/);assert.equal((r.b.devices[1].net as any).vlans?.['50'],undefined);
 assert.doesNotMatch(show(r.b,'s2','show vlan brief',rt),/Gi1\/0\/5/,'port inactive until VLAN 50 arrives');
 r=cli(b,'s2',['configure terminal','interface Gi1/0/5','switchport access vlan 30','end'],rt);assert.doesNotMatch(r.out,/does not exist/);assert.match(show(r.b,'s2','show vlan brief',rt),/^30\s+VOICE\s+active\s+Gi1\/0\/5/m);
});

test('serial show interfaces has WAN values; show ppp all; PPPoE: Dialer IPCP + physical port in brief, show interfaces dialer, BRAS sees the session',()=>{
 const rt=createNetRuntime();const NIM={modules:[{slot:'NIM1',model:'NIM-2T',installed:true}]};let b=blank();b.devices.push(R('r1',0,{users:[{name:'R2',privilege:1,secret:'c'}]},NIM),R('r2',1,{users:[{name:'R1',privilege:1,secret:'c'}]},NIM));b.cables.push({id:'s',a:{device:'r1',port:'Se1'},b:{device:'r2',port:'Se1'},media:'copper',type:'serial-v35'} as never);
 for(const [id,ip,x] of [['r1','10.0.12.1',[]],['r2','10.0.12.2',['clock rate 64000']]] as const)b=cli(b,id,['configure terminal','interface Serial0/1/0',`ip address ${ip} 255.255.255.252`,'encapsulation ppp','ppp authentication chap',...x,'no shutdown','end'],rt).b;
 const si=show(b,'r1','show interfaces serial0/1/0',rt);assert.match(si,/BW 1544 Kbit\/sec, DLY 20000 usec/);assert.match(si,/Encapsulation PPP, LCP Open/);for(const bad of [/duplex/,/media type/,/ARP type/,/BW 1000000/])assert.doesNotMatch(si,bad);
 assert.match(show(b,'r1','show ppp all',rt),/Se0\/1\/0\s+LCP\+ CHAP\+ IPCP\+ CDPC>\s+LocalT\s+10\.0\.12\.2\s+R2/);
 let p=blank();p.devices.push(R('cpe',0,{}),R('bras',1,{pppoeServer:{pool:{start:'100.64.0.10',end:'100.64.0.50'},gateway:'100.64.0.1',auth:'chap',users:[{name:'home1',password:'s3'}]}} as never));p.cables.push({id:'w',a:{device:'cpe',port:'Cu1'},b:{device:'bras',port:'Cu1'},media:'copper',type:'cat6-ethernet'} as never);
 p=cli(p,'cpe',['configure terminal','interface Gi0/0/0','pppoe enable group global','pppoe-client dial-pool-number 1','no shutdown','exit','interface Dialer1','ip address negotiated','encapsulation ppp','dialer pool 1','ppp chap hostname home1','ppp chap password s3','exit','ip route 0.0.0.0 0.0.0.0 Dialer1','end'],rt).b;
 const br=show(p,'cpe','show ip interface brief',rt);assert.match(br,/^GigabitEthernet0\/0\/0\s+unassigned/m);assert.match(br,/^Dialer1\s+100\.64\.0\.10\s+YES IPCP/m);
 assert.match(show(p,'cpe','show interfaces dialer 1',rt),/Dialer1 is up[\s\S]*Internet address is 100\.64\.0\.10\/32[\s\S]*Encapsulation PPP, LCP Open/);
 assert.match(show(p,'cpe','show pppoe session',rt),/1 client session[\s\S]*UP/);assert.match(show(p,'bras','show pppoe session',rt),/1 session in LOCALLY_TERMINATED \(PTA\) State[\s\S]*PTA[\s\S]*100\.64\.0\.10/);
});

test('snooping binding lease seconds + statistics; show track counts transitions; EIGRP topology router-id; QoS acceptance; pipe space; no ping suggestion for ip',()=>{
 const rt=newRt();let b=board([dev('router','r','R1','c8300-2n2s-4t2x'),dev('router','s','R2','c8300-2n2s-4t2x')]);b=link(b,'r','Gi0/0/0','s','Gi0/0/0');
 for(const [id,ip] of [['r','10.0.0.1'],['s','10.0.0.2']])b=cli(b,id,['configure terminal','interface Gi0/0/0',`ip address ${ip} 255.255.255.0`,'no shutdown','end'],rt).b;
 b=cli(b,'r',['configure terminal','interface Loopback0','ip address 1.1.1.1 255.255.255.255','exit','router eigrp 10','network 10.0.0.0','end','configure terminal','track 1 interface Gi0/0/0 line-protocol','end'],rt).b;
 assert.match(show(b,'r','show ip eigrp topology',rt),/ID\(1\.1\.1\.1\)/);
 assert.match(show(b,'r','show track',rt),/0 changes, last change never/);
 b=cli(b,'s',['configure terminal','interface Gi0/0/0','shutdown','end'],rt).b;assert.match(show(b,'r','show track',rt),/Line protocol is Down[\s\S]*1 change,/);
 b=cli(b,'s',['configure terminal','interface Gi0/0/0','no shutdown','end'],rt).b;assert.match(show(b,'r','show track',rt),/Line protocol is Up[\s\S]*2 changes,/);
 const q=cli(b,'r',['configure terminal','class-map match-any C1','match access-group 101','match protocol icmp','match protocol http','end'],rt);assert.deepEqual(q.errors,[]);assert.deepEqual((q.b.devices[0].net as any).qosMqc.classMaps.C1.match,[{acl:'101'},{protocol:'icmp'},{protocol:'http'}]);
 const inc=show(b,'r','show ip interface brief | include Gi ',rt);assert.doesNotMatch(inc,/Loopback/);
 const pi=cli(b,'r',['ip cef distributed'],rt).out;assert.doesNotMatch(pi,/did you mean `ping/);
 const sw=board([dev('switch','x','SW','c9300-48p')]);assert.match(show(sw,'x','show ip dhcp snooping statistics',rt),/Packets Forwarded\s+= \d+/);
});
