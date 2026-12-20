/* Round trip: every built-in lab's (and every solved exercise's) IOS running-config, replayed line by line into a
   factory-default copy of the device, must be accepted without a single refusal — plus a kitchen-sink device that
   uses every v34 feature (PPPoE dialer, serial PPP, tracking, HSRP track, QoS, AAA, IPv6, RIP/EIGRP, L2 security). */
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {LAB_PRESETS} from '../src/labs.ts';
import {EXERCISES,PENDING_EXERCISES,UI_SOLVERS} from '../src/exercises/index.ts';
import {runningConfig} from '../src/cli/ios.ts';
import {runLiveCli,runHostSession,initialCli,consoleStartCli,needsSetup,type CliSession,type HostSession} from '../src/manage.ts';
import {flavorOf} from '../src/cli/common.ts';
import {createNetRuntime} from '../src/net/engine.ts';
import {blank,make,type Board,type Device} from '../src/board.ts';
import {cli,dev,board,link,newRt} from './enterprise-kit.ts';

const ERR=/^%\s*(Invalid|Incomplete|Ambiguous|Unrecognized)/m;
function replay(tag:string,b:Board,out:string[]){for(const d of b.devices){if(flavorOf(d)!=='ios'||!d.net)continue;const rc=runningConfig(d);
 const lic=(d.net as {license?:string}|undefined)?.license;const fresh={...d,net:lic?{license:lic}:{}} as Device;delete (fresh as {portProfiles?:unknown}).portProfiles;let bb:Board={...b,devices:b.devices.map(x=>x.id===d.id?fresh:x)};let s:CliSession=initialCli;let r=runLiveCli(bb,d.id,s,'configure terminal');bb=r.board;s=r.session;
 for(const raw of rc.split('\n')){const l=raw.replace(/\s+$/,'');if(!l.trim()||/^(!|end$|Building configuration|Current configuration|version )/.test(l.trim()))continue;r=runLiveCli(bb,d.id,s,l);bb=r.board;s=r.session;if(ERR.test(r.output))out.push(`${tag}/${d.name} [${s.mode}]: "${l.trim()}" → ${r.output.trim().split('\n').slice(-1)[0]}`);}}}
function solved(e:typeof EXERCISES[number]):Board{let b=e.setup();const rt=createNetRuntime();
 for(const t of e.tasks){let ui=false;for(const st of t.solution??[]){if(st.mode==='cli'){const dv=b.devices.find(x=>x.id===st.device);let s:CliSession=dv&&needsSetup(dv)?consoleStartCli(dv):initialCli;for(const l of st.lines){const r=runLiveCli(b,st.device,s,l,rt);b=r.board;s=r.session;}}
  else if(st.mode==='host'){let hs:HostSession={};for(const l of st.lines){const r=runHostSession(b,rt,st.device,hs,l);b=r.board;hs=r.session;}}else if(!ui){const f=UI_SOLVERS[e.id]?.[t.id];if(f){b=f(b);ui=true;}}}}return b;}

test('running-config round trip: built-in labs and solved exercises replay into a factory device with zero refusals',()=>{
 const out:string[]=[];for(const p of LAB_PRESETS)replay(p.id,p.make(),out);for(const e of [...EXERCISES,...(PENDING_EXERCISES??[])]){replay(e.id+'(start)',e.setup(),out);replay(e.id+'(solved)',solved(e),out);}
 assert.deepEqual(out,[]);});

test('running-config round trip: a kitchen-sink router and switch using every v34 feature',()=>{
 const rt=newRt();const NIM={modules:[{slot:'NIM1',model:'NIM-2T',installed:true}]};let b=board([dev('router','r','R1','c8300-2n2s-4t2x'),dev('switch','s','SW','c9300-48p')]);b={...b,devices:b.devices.map(d=>d.id==='r'?{...d,hw:NIM} as Device:d)};
 b=cli(b,'r',['configure terminal','username R2 secret c','ipv6 unicast-routing','track 1 interface Gi0/0/1 line-protocol','ip sla 1','icmp-echo 10.0.0.9','frequency 10','exit','ip sla schedule 1 life forever start-time now','track 2 ip sla 1 reachability',
  'interface Gi0/0/0','pppoe enable group global','pppoe-client dial-pool-number 1','exit','interface Dialer1','ip address negotiated','mtu 1492','encapsulation ppp','dialer pool 1','ppp chap hostname home1','ppp chap password 0 s3','ppp pap sent-username home1 password 0 s3','ip nat outside','exit','ip route 0.0.0.0 0.0.0.0 Dialer1','ip route 10.9.0.0 255.255.0.0 Null0','ip route 10.8.0.0 255.255.0.0 10.0.0.9 track 2',
  'interface Serial0/1/0','ip address 10.0.12.1 255.255.255.252','encapsulation ppp','ppp authentication chap','clock rate 64000','exit',
  'interface Gi0/0/1','ip address 10.0.0.2 255.255.255.0','ipv6 address 2001:db8:1::1/64','ipv6 ospf 1 area 0','standby 1 ip 10.0.0.1','standby 1 priority 110','standby 1 preempt','standby 1 track 1 decrement 20','bandwidth 50000','ip ospf 1 area 0','service-policy output WAN','exit',
  'class-map match-any VOICE','match dscp ef','match access-group 101','match protocol icmp','exit','policy-map WAN','class VOICE','priority percent 20','exit','class class-default','fair-queue','police cir 1000000 conform-action transmit exceed-action drop','set dscp af11','exit','exit','interface Gi0/0/1','service-policy output WAN','exit',
  'router ospf 1','redistribute eigrp 10 subnets','area 2 stub no-summary','exit','router eigrp 10','network 10.0.0.0','eigrp router-id 1.1.1.1','exit','router rip','version 2','network 172.16.0.0','no auto-summary','exit','ipv6 router ospf 1','router-id 1.1.1.1','exit',
  'aaa new-model','aaa authentication login CON local','radius server RAD1','address ipv4 10.0.0.50 auth-port 1812 acct-port 1813','key k1','exit','line con 0','login authentication CON','end'],rt).b;
 b=cli(b,'s',['configure terminal','vlan 10','exit','ip dhcp snooping','ip dhcp snooping vlan 10','ip arp inspection vlan 10','vtp domain LAB','vtp mode transparent','spanning-tree mode mst','spanning-tree mst configuration','name LAB','instance 1 vlan 10','exit','spanning-tree portfast default',
  'interface Gi1/0/1','switchport mode access','switchport access vlan 10','spanning-tree portfast','spanning-tree guard root','ip verify source','ip arp inspection limit rate 25','exit','interface Gi1/0/48','ip dhcp snooping trust','ip arp inspection trust','exit','monitor session 1 source interface Gi1/0/1','monitor session 1 destination interface Gi1/0/10','mac address-table static 0000.1111.2222 vlan 10 interface Gi1/0/5','end'],rt).b;
 const out:string[]=[];replay('sink',b,out);assert.deepEqual(out,[]);});

test('password encodings: type 7 decodes back to the password; type 9 secrets entered from a config still verify enable/console logins',async()=>{
 const {type7Encode,type7Decode,secret9}=await import('../src/cli/common.ts');
 for(const pw of ['cisco','Ch@ngeMe-Lab1','s3cret!x'])for(const seed of [0,7,15])assert.equal(type7Decode(type7Encode(pw,seed)),pw);
 assert.equal(type7Decode('0822455D0A16'),'cisco','real IOS type-7 vector');
 const rt=newRt();let b=board([dev('router','r','R1','c8300-2n2s-4t2x')]);
 b=cli(b,'r',['configure terminal','enable secret 9 '+secret9('Lab-1'),'line con 0','password 7 '+type7Encode('conpw'),'exit','username op privilege 15 secret 9 '+secret9('op1'),'end'],rt).b;
 const n=b.devices[0].net as any;assert.equal(n.lines.con.password,'conpw');assert.equal(n.users[0].secretType,'9');
 const {runLiveCli:run}=await import('../src/manage.ts');let r=run(b,b.devices[0].id,{mode:'user',port:''},'enable',rt);r=run(b,b.devices[0].id,r.session,'Lab-1',rt);assert.equal(r.session.mode,'exec','enable secret 9 verifies the original password');
 assert.match(cli(b,'r',['configure terminal','enable secret 9 notahash'],rt).out,/not a valid encrypted secret/);
});
