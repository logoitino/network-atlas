/* v45 deep networking CLI: BGP TE, VRF / MPLS L3VPN, 802.1X / MAB / RADIUS, multicast — config grammar, running-config
   round trip (type it back on a factory device → same config), shows reading the engine's v45 runtime shapes, host tools. */
import test from 'node:test';import assert from 'node:assert/strict';
import {make,blank,type Board,type Device} from '../src/board.ts';
import {runLiveCli,consoleStartCli} from '../src/manage.ts';
import {runHostCommand} from '../src/hostShell.ts';
import {explainLine} from '../src/cli/messages.ts';
import {commandsFor,checkLines} from '../src/cli/intents.ts';
type Any=any; // eslint-disable-line @typescript-eslint/no-explicit-any

const dev=(model:string,kind:'router'|'switch'='switch',id='d'):Device=>({...make(kind as Any,0),id,name:id.toUpperCase(),modelKey:model,net:{setupDone:true}} as Any);
function typeAll(b:Board,id:string,lines:string[],rt?:Any){let s:Any=consoleStartCli(b.devices.find(x=>x.id===id)!);const bad:string[]=[];
 for(const l of lines){const r=runLiveCli(b,id,s,l,rt);b=r.board;s=r.session;if(/% (Invalid|Incomplete|Ambiguous)|\^/.test(r.output))bad.push(`${l} => ${r.output.trim().split('\n').slice(0,2).join(' / ')}`);}return {b,bad,s};}
const show=(b:Board,id:string,cmd:string,rt?:Any,en=true)=>{let s:Any=consoleStartCli(b.devices.find(x=>x.id===id)!);if(en){const r=runLiveCli(b,id,s,'enable',rt);s=r.session;}return runLiveCli(b,id,s,cmd,rt).output;};
const ENTER:Record<string,string[]>={ios:['','enable','configure terminal'],eos:['enable','configure'],nxos:['configure terminal']};
/** type the config, read show running-config, type THAT back on a fresh device: the second running-config must be identical */
function roundTrip(model:string,kind:'router'|'switch',fam:'ios'|'eos'|'nxos',cfg:string[],keep:RegExp){
 const t1=typeAll({...blank(),devices:[dev(model,kind)]},'d',[...ENTER[fam],...cfg,'end']);assert.deepEqual(t1.bad,[],`${model} typing`);
 const run1=show(t1.b,'d','show running-config',undefined,fam!=='nxos');const body=run1.split('\n').filter(l=>!/^(Building|Current configuration|!|version|end$|\s*$|hostname|.*Last configuration)/.test(l));
 const t2=typeAll({...blank(),devices:[dev(model,kind)]},'d',[...ENTER[fam],...body,'end']);
 const run2=show(t2.b,'d','show running-config',undefined,fam!=='nxos');const pick=(r:string)=>r.split('\n').filter(l=>keep.test(l));
 assert.deepEqual(pick(run2),pick(run1),`${model} round trip`);return run1;}

test('BGP TE (IOS-XE): RR client, local-pref / MED / prepend / community route-maps, lists, network route-map — render + round trip',()=>{
 const run=roundTrip('c8300-2n2s-4t2x','router','ios',['ip prefix-list LAN seq 5 permit 10.0.0.0/8 le 24','ip community-list standard CUST permit 65001:100','ip as-path access-list 1 permit ^65002_',
  'route-map ISP-IN permit 10','match ip address prefix-list LAN','set local-preference 200','set community 65001:100 additive','exit','route-map ISP-OUT permit 10','set as-path prepend 65001 65001','set metric 50','exit',
  'router bgp 65001','bgp router-id 1.1.1.1','bgp default local-preference 150','bgp always-compare-med','bgp cluster-id 1.1.1.1','neighbor 10.0.0.2 remote-as 65001','neighbor 10.0.0.2 route-reflector-client','neighbor 10.0.0.2 next-hop-self','neighbor 10.0.0.2 send-community both',
  'neighbor 192.0.2.2 remote-as 65002','neighbor 192.0.2.2 route-map ISP-IN in','neighbor 192.0.2.2 route-map ISP-OUT out','neighbor 192.0.2.2 weight 100','network 10.1.0.0 mask 255.255.0.0 route-map ISP-OUT'],/route-reflector|local-pref|prepend|set metric|community|prefix-list|as-path|weight|cluster|always-compare|route-map|next-hop-self/);
 for(const l of [' neighbor 10.0.0.2 route-reflector-client',' neighbor 10.0.0.2 send-community both',' neighbor 192.0.2.2 route-map ISP-IN in',' set local-preference 200',' set as-path prepend 65001 65001',' set community 65001:100 additive','ip prefix-list LAN seq 5 permit 10.0.0.0/8 le 24',' bgp default local-preference 150',' network 10.1.0.0 mask 255.255.0.0 route-map ISP-OUT'])assert.ok(run.split('\n').includes(l),l);
 const t=typeAll({...blank(),devices:[dev('c8300-2n2s-4t2x','router')]},'d',[...ENTER.ios,'ip prefix-list X seq 5 permit 10.0.0.0/8 ge 4','ip prefix-list X seq 10 permit 10.1.1.0/16']);
 const out=show(t.b,'d','show ip prefix-list');assert.ok(!/10\.1\.1\.0/.test(out),'inconsistent prefix rejected');});

test('BGP TE on EOS and NX-OS: neighbor policy rendered in each vendor block',()=>{
 const cfg=['route-map P permit 10','set local-preference 200','exit','router bgp 65001','neighbor 10.0.0.2 remote-as 65001','neighbor 10.0.0.2 route-reflector-client','neighbor 10.0.0.2 route-map P in','neighbor 10.0.0.2 send-community both'];
 const e=typeAll({...blank(),devices:[dev('arista-720xp-48zc2')]},'d',[...ENTER.eos,...cfg,'end']);assert.deepEqual(e.bad,[]);const er=show(e.b,'d','show running-config');assert.match(er,/neighbor 10\.0\.0\.2 route-reflector-client/);assert.match(er,/neighbor 10\.0\.0\.2 send-community\n/);
 const n=typeAll({...blank(),devices:[dev('nexus-9336c-fx2')]},'d',[...ENTER.nxos,'feature bgp',...cfg,'end']);assert.deepEqual(n.bad,[]);const nr=show(n.b,'d','show running-config',undefined,false);
 assert.match(nr,/  neighbor 10\.0\.0\.2\n(    .*\n)*      route-reflector-client/);assert.match(nr,/      send-community both/);assert.doesNotMatch(nr,/^    send-community$/m);});

test('show ip bgp [prefix] prints the engine best path and its reason (IOS-XE and EOS)',()=>{
 const rt:Any={routes:()=>[],bgpTable:()=>[{prefix:'203.0.113.0',len:24,paths:[
  {nextHop:'192.0.2.2',metric:0,localPref:200,weight:0,asPath:[65002,65010],origin:'i',communities:['65001:100'],ibgp:false,valid:true,best:true,reason:'Higher local preference',from:'192.0.2.2',routerId:'2.2.2.2'},
  {nextHop:'198.51.100.2',metric:0,localPref:100,weight:0,asPath:[65003,65003,65003,65010],origin:'i',ibgp:false,valid:true,best:false,reason:'Lower local preference',from:'198.51.100.2',routerId:'3.3.3.3'}]}]};
 const t=typeAll({...blank(),devices:[dev('c8300-2n2s-4t2x','router')]},'d',[...ENTER.ios,'router bgp 65001','bgp router-id 1.1.1.1','end']);
 const tbl=show(t.b,'d','show ip bgp',rt);assert.match(tbl,/\*> 203\.0\.113\.0\/24\s+192\.0\.2\.2\s+0\s+200\s+0 65002 65010 i/);assert.match(tbl,/\*\s+198\.51\.100\.2 .* 65003 65003 65003 65010 i/);
 const one=show(t.b,'d','show ip bgp 203.0.113.5',rt);assert.match(one,/Paths: \(2 available, best #1, table default\)/);assert.match(one,/localpref 200, valid, external, best/);assert.match(one,/Community: 65001:100/);assert.match(one,/Best Path Evaluation: Lower local preference/);
 assert.match(show(t.b,'d','show ip bgp 10.9.9.0/24',rt),/% Network not in table/);
 const a=typeAll({...blank(),devices:[dev('arista-720xp-48zc2')]},'d',[...ENTER.eos,'router bgp 65001','router-id 1.1.1.1','end']);assert.match(show(a.b,'d','show ip bgp 203.0.113.0/24',rt),/Not best: Lower local preference/);});

test('VRF-Lite / MPLS L3VPN (IOS-XE PE): vrf definition, vrf forwarding wipes the IP, ip route vrf, OSPF vrf, vpnv4 + ipv4 vrf AF, LDP — round trip',()=>{
 const t=typeAll({...blank(),devices:[dev('c8300-2n2s-4t2x','router')]},'d',[...ENTER.ios,'vrf definition CUST-A','rd 65001:100','address-family ipv4','route-target both 65001:100','exit-address-family','exit','interface GigabitEthernet0/0/1','ip address 10.1.1.1 255.255.255.0','vrf forwarding CUST-A']);
 const r=runLiveCli(t.b,'d',t.s,'do show running-config interface GigabitEthernet0/0/1');void r;
 const t0=typeAll({...blank(),devices:[dev('c8300-2n2s-4t2x','router')]},'d',[...ENTER.ios,'vrf definition CUST-A','exit','interface GigabitEthernet0/0/1','ip address 10.1.1.1 255.255.255.0']);let s:Any=t0.s;const w=runLiveCli(t0.b,'d',s,'vrf forwarding CUST-A');s=w.session;
 assert.match(w.output,/% Interface GigabitEthernet0\/0\/1 IP address 10\.1\.1\.1 removed due to enabling VRF CUST-A/);assert.ok(explainLine(t0.b.devices[0],w.output.trim())?.id==='vrf-ipremoved');
 assert.match(runLiveCli(t0.b,'d',s,'vrf forwarding NOPE').output,/% VRF NOPE not configured/);
 const run=roundTrip('c8300-2n2s-4t2x','router','ios',['vrf definition CUST-A','rd 65001:100','address-family ipv4','route-target export 65001:100','route-target import 65001:100','exit-address-family','exit',
  'interface Loopback0','ip address 1.1.1.1 255.255.255.255','exit','interface GigabitEthernet0/0/1','vrf forwarding CUST-A','ip address 10.1.1.1 255.255.255.0','exit','interface GigabitEthernet0/0/0','ip address 10.0.12.1 255.255.255.0','mpls ip','exit',
  'mpls label protocol ldp','mpls ldp router-id Loopback0 force','ip route vrf CUST-A 192.168.10.0 255.255.255.0 10.1.1.2','router ospf 10 vrf CUST-A','network 10.1.1.0 0.0.0.255 area 0','redistribute bgp 65001','exit',
  'router bgp 65001','neighbor 2.2.2.2 remote-as 65001','neighbor 2.2.2.2 update-source Loopback0','address-family vpnv4','neighbor 2.2.2.2 activate','exit-address-family','address-family ipv4 vrf CUST-A','redistribute connected','neighbor 10.1.1.2 remote-as 65100','neighbor 10.1.1.2 activate','exit-address-family'],
  /vrf|rd |route-target|mpls|ip route vrf|address-family|activate|send-community extended|10\.1\.1\.2|network 10\.1\.1\.0/);
 for(const l of ['vrf definition CUST-A',' rd 65001:100','  route-target export 65001:100',' vrf forwarding CUST-A',' mpls ip','mpls ldp router-id Loopback0 force','ip route vrf CUST-A 192.168.10.0 255.255.255.0 10.1.1.2','router ospf 10 vrf CUST-A',' address-family vpnv4','  neighbor 2.2.2.2 send-community extended',' address-family ipv4 vrf CUST-A','  neighbor 10.1.1.2 remote-as 65100'])assert.ok(run.split('\n').includes(l),l);
 assert.ok(run.indexOf(' vrf forwarding CUST-A')<run.indexOf(' ip address 10.1.1.1 255.255.255.0'),'vrf forwarding before ip address');
 assert.doesNotMatch(run,/^ip route 192\.168\.10\.0/m,'VRF route not leaked into the global table');});

test('VRF / MPLS shows read the engine: show ip route vrf, mpls ldp neighbor, forwarding-table, vpnv4',()=>{
 const t=typeAll({...blank(),devices:[dev('c8300-2n2s-4t2x','router')]},'d',[...ENTER.ios,'vrf definition CUST-A','rd 65001:100','exit','mpls ldp router-id Loopback0','router bgp 65001','end']);
 const rt:Any={routes:()=>[],vrfRoutes:(_b:Any,_d:Any,v:string)=>v==='CUST-A'?[{code:'C',prefix:'10.1.1.0',mask:'255.255.255.0',iface:'Gi0/0/1',ad:0,metric:0},{code:'B',prefix:'192.168.20.0',mask:'255.255.255.0',nextHop:'2.2.2.2',ad:200,metric:0}]:[],
  ldpNeighbors:()=>[{peer:'10.0.12.2',routerId:'2.2.2.2',iface:'Gi0/0/0',state:'up'}],lfib:()=>[{inLabel:16,outLabel:'pop',prefix:'2.2.2.2/32',iface:'Gi0/0/0',nextHop:'10.0.12.2'},{inLabel:17,outLabel:'untagged',prefix:'192.168.10.0/24[V]',iface:'Gi0/0/1',nextHop:'10.1.1.2'}],
  vpnv4Table:()=>[{rd:'65001:100',prefix:'192.168.20.0',len:24,nextHop:'2.2.2.2',label:18,rtExport:['65001:100'],vrfsImported:['CUST-A']}]};
 const vr=show(t.b,'d','show ip route vrf CUST-A',rt);assert.match(vr,/^Routing Table: CUST-A$/m);assert.match(vr,/B\s+192\.168\.20\.0\/24 \[200\/0\] via 2\.2\.2\.2/);
 assert.match(show(t.b,'d','show ip route vrf NOPE',rt),/% IP routing table NOPE does not exist/);
 assert.match(show(t.b,'d','show mpls ldp neighbor',rt),/Peer LDP Ident: 2\.2\.2\.2:0; Local LDP Ident [\d.]+:0[\s\S]*State: Oper/);
 const lf=show(t.b,'d','show mpls forwarding-table',rt);assert.match(lf,/16\s+Pop Label\s+2\.2\.2\.2\/32/);assert.match(lf,/17\s+No Label/);
 assert.match(show(t.b,'d','show bgp vpnv4 unicast all',rt),/Route Distinguisher: 65001:100 \(default for vrf CUST-A\)[\s\S]*192\.168\.20\.0\/24\s+2\.2\.2\.2/);
 assert.equal(show(t.b,'d','show mpls ldp neighbor',{routes:()=>[]}).trim(),'','no engine → no invented neighbors');});

test('802.1X / MAB / RADIUS (IOS-XE access switch): config round trip, trunk refusal, shows from rt.authSessions',()=>{
 const run=roundTrip('c9300-48p','switch','ios',['aaa new-model','radius server ISE','address ipv4 10.0.99.20 auth-port 1812 acct-port 1813','key Lab-Radius1','exit','aaa group server radius ISE-GRP','server name ISE','exit','aaa authentication dot1x default group ISE-GRP','aaa authorization network default group ISE-GRP','dot1x system-auth-control',
  'vlan 10','exit','interface GigabitEthernet1/0/5','switchport mode access','switchport access vlan 10','authentication host-mode multi-domain','authentication order dot1x mab','authentication event fail action authorize vlan 999','authentication event no-response action authorize vlan 998','authentication event server dead action authorize vlan 997','authentication port-control auto','mab','dot1x pae authenticator','exit'],/aaa |dot1x|authentication|mab|server name/);
 for(const l of ['aaa authentication dot1x default group ISE-GRP','dot1x system-auth-control',' authentication port-control auto',' mab',' dot1x pae authenticator',' authentication event server dead action authorize vlan 997'])assert.ok(run.split('\n').includes(l),l);
 const t=typeAll({...blank(),devices:[dev('c9300-48p')]},'d',[...ENTER.ios,'interface GigabitEthernet1/0/6','switchport mode trunk']);const tr=runLiveCli(t.b,'d',t.s,'authentication port-control auto');assert.match(tr.output,/not supported on a trunk port/);
 const t2=typeAll({...blank(),devices:[dev('c9300-48p')]},'d',[...ENTER.ios,'dot1x system-auth-control','interface GigabitEthernet1/0/5','authentication port-control auto','dot1x pae authenticator','mab','end']);
 const rt:Any={routes:()=>[],authSessions:()=>[{port:'Gi1/0/5',mac:'00:50:56:aa:bb:cc',user:'alice',method:'dot1x',status:'authorized',vlan:10,server:'10.0.99.20',reason:'Access-Accept'}]};
 const p=t2.b.devices[0].net as Any;const key=Object.keys(p.ifaces).find(k=>p.ifaces[k].auth)!;rt.authSessions=()=>[{port:key,mac:'00:50:56:aa:bb:cc',user:'alice',method:'dot1x',status:'authorized',vlan:10,server:'10.0.99.20',reason:'Access-Accept'}];
 assert.match(show(t2.b,'d','show authentication sessions',rt),/Gi1\/0\/5\s+0050\.56aa\.bbcc\s+dot1x\s+DATA\s+Auth/);
 const det=show(t2.b,'d','show authentication sessions interface Gi1/0/5 details',rt);assert.match(det,/User-Name:  alice/);assert.match(det,/Status:  Authorized/);assert.match(det,/dot1x\s+Authc Success/);
 const dx=show(t2.b,'d','show dot1x all detail',rt);assert.match(dx,/Sysauthcontrol\s+Enabled/);assert.match(dx,/Dot1x Info for GigabitEthernet1\/0\/5[\s\S]*Auth SM State\s+= AUTHENTICATED/);
 assert.equal(show(t2.b,'d','show authentication sessions',{routes:()=>[]}),'No sessions currently exist');});

test('Multicast (IOS-XE / NX-OS / EOS): PIM-SM, RP, IGMP version / snooping — render + round trip; shows from the engine',()=>{
 const run=roundTrip('c9300-48p','switch','ios',['ip routing','ip multicast-routing distributed','ip pim rp-address 10.0.0.1','no ip igmp snooping vlan 20','interface Vlan10','ip address 10.0.10.1 255.255.255.0','ip pim sparse-mode','ip igmp version 2','exit'],/multicast|pim|igmp/);
 for(const l of ['ip multicast-routing distributed','ip pim rp-address 10.0.0.1',' ip pim sparse-mode',' ip igmp version 2','no ip igmp snooping vlan 20'])assert.ok(run.split('\n').includes(l),l);
 const w=typeAll({...blank(),devices:[dev('c8300-2n2s-4t2x','router')]},'d',[...ENTER.ios,'interface GigabitEthernet0/0/1']);const pw=runLiveCli(w.b,'d',w.s,'ip pim sparse-mode');assert.match(pw.output,/WARNING: "ip multicast-routing" is not configured/);assert.equal(explainLine(w.b.devices[0],pw.output.trim())?.id,'mcast-off');
 const e=typeAll({...blank(),devices:[dev('arista-720xp-48zc2')]},'d',[...ENTER.eos,'router multicast','ipv4','routing','exit','exit','router pim sparse-mode','ipv4','rp address 10.0.0.1','exit','exit','end']);assert.deepEqual(e.bad,[]);
 const er=show(e.b,'d','show running-config');assert.match(er,/router multicast\n   ipv4\n      routing/);assert.match(er,/router pim sparse-mode\n   ipv4\n      rp address 10\.0\.0\.1/);
 const n=typeAll({...blank(),devices:[dev('nexus-9336c-fx2')]},'d',[...ENTER.nxos,'feature pim','ip pim rp-address 10.0.0.1 group-list 224.0.0.0/4','end']);assert.deepEqual(n.bad,[]);assert.match(show(n.b,'d','show running-config',undefined,false),/ip pim rp-address 10\.0\.0\.1 group-list 224\.0\.0\.0\/4/);
 const t=typeAll({...blank(),devices:[dev('c8300-2n2s-4t2x','router')]},'d',[...ENTER.ios,'ip multicast-routing distributed','ip pim rp-address 10.0.0.1','end']);
 const rt:Any={routes:()=>[],mroutes:()=>[{source:'*',group:'239.1.1.1',rp:'10.0.0.1',incoming:'Gi0/0/0',rpfNbr:'10.0.12.2',outgoing:['Gi0/0/1'],flags:'SJC'},{source:'10.0.50.10',group:'239.1.1.1',incoming:'Gi0/0/0',rpfNbr:'10.0.12.2',outgoing:['Gi0/0/1'],flags:'T'}],
  igmpGroups:()=>[{group:'239.1.1.1',iface:'Gi0/0/1',reporter:'10.1.1.20'}],pimNeighbors:()=>[{address:'10.0.12.2',iface:'Gi0/0/0',dr:true}]};
 const mr=show(t.b,'d','show ip mroute',rt);assert.match(mr,/\(\*, 239\.1\.1\.1\), .*RP 10\.0\.0\.1, flags: SJC/);assert.match(mr,/\(10\.0\.50\.10, 239\.1\.1\.1\)/);assert.match(mr,/Incoming interface: Gi0\/0\/0, RPF nbr 10\.0\.12\.2/);
 assert.match(show(t.b,'d','show ip igmp groups',rt),/239\.1\.1\.1\s+Gi0\/0\/1/);assert.match(show(t.b,'d','show ip pim neighbor',rt),/10\.0\.12\.2\s+Gi0\/0\/0/);assert.match(show(t.b,'d','show ip pim rp mapping',rt),/RP: 10\.0\.0\.1/);});

test('host tools: iperf joins / leaves a multicast group, sends through rt.mcastSend; Linux nmcli 802.1X supplicant + wpa_cli status',()=>{
 const srv=dev('srv-linux','switch','h');(srv as Any).kind='server';const pc=dev('pc','switch','w');(pc as Any).kind='workstation';let b:Board={...blank(),devices:[srv,pc]};
 const rt:Any={mcastSend:(_b:Any,from:string,g:string)=>({receivers:from==='w'&&g==='239.1.1.1'?[{device:'h',name:'H'}]:[],events:[]}),authSessions:()=>[]};
 let r=runHostCommand(b,rt,'h','iperf -s -u -B 239.1.1.1');b=r.board;assert.match(r.output,/Joining multicast group  239\.1\.1\.1/);assert.deepEqual((b.devices[0].net as Any).host.igmpJoins,['239.1.1.1']);
 assert.match(runHostCommand(b,rt,'h','ip maddr show').output,/inet  239\.1\.1\.1/);assert.match(runHostCommand(b,rt,'h','ip maddr show').output,/01:00:5e:01:01:01/);
 r=runHostCommand(b,rt,'w','iperf.exe -c 239.1.1.1 -u -T 32 -t 10');assert.match(r.output,/delivered to 1 receiver: H/);
 r=runHostCommand(b,rt,'h','iperf -s -u -B 10.0.0.1');assert.match(r.output,/not a multicast group address/);
 r=runHostCommand(b,rt,'h','pkill iperf');b=r.board;assert.equal((b.devices[0].net as Any).host.igmpJoins,undefined);
 r=runHostCommand(b,rt,'h','nmcli connection modify "Wired connection 1" 802-1x.eap peap 802-1x.identity alice 802-1x.password Lab-Pass1 802-1x.phase2-auth mschapv2');b=r.board;assert.deepEqual((b.devices[0].net as Any).host.dot1x,{eap:'peap',user:'alice',password:'Lab-Pass1'});
 assert.match(runHostCommand(b,rt,'h','wpa_cli status').output,/identity=alice/);
 assert.match(runHostCommand(b,rt,'h','nmcli con mod eth0 802-1x.eap bogus').output,/not among/);});

test('v45 intents: every deep intent replays cleanly on IOS-XE, NX-OS and EOS (or is unsupported with a reason); messages explain the new syslogs',()=>{
 const devs:[string,'router'|'switch'][]=[['c8300-2n2s-4t2x','router'],['c9300-48p','switch'],['nexus-9336c-fx2','switch'],['arista-720xp-48zc2','switch'],['ex4300-48p','switch']];
 for(const [m,k] of devs){const d=dev(m,k);for(const i of ['bgp-local-pref','bgp-as-prepend','bgp-route-reflector','bgp-community','vrf','vrf-interface','mpls-ldp','l3vpn','dot1x-port','radius-server','multicast-routing','pim-sparse','igmp-snooping'] as const){
  const r=commandsFor(d,i,{port:k==='router'?'Gi0/0/1':undefined,ip:'10.1.1.1',mask:'255.255.255.0'} as Any);if(r.kind!=='cli'){assert.ok((r as Any).reason||(r as Any).steps,`${m} ${i} needs a reason`);continue;}
  const chk=checkLines(undefined,d,[...(r.prereq?.lines??[]),...r.lines]);assert.deepEqual(chk.refusals,[],`${m} ${i}`);}}
 const d=dev('c9300-48p');
 for(const [line,id] of [['*Dec  9 02:52:45.108: %DOT1X-5-FAIL: Authentication failed for client (0050.56aa.bbcc) on Interface Gi1/0/5 AuditSessionID 0A0A0A0A','dot1x-fail'],['%MAB-5-SUCCESS: Authentication successful for client (0050.56aa.bbcc) on Interface Gi1/0/5','dot1x-ok'],
  ['%LDP-5-NBRCHG: LDP Neighbor 2.2.2.2:0 (1) is UP','ldp-nbr'],['%PIM-5-NBRCHG: neighbor 10.0.12.2 UP on interface GigabitEthernet0/0/0','pim-nbr'],['%RADIUS-4-RADIUS_DEAD: RADIUS server 10.0.99.20:1812,1813 is not responding.','radius-dead'],['%BGP-3-NOTIFICATION: sent to neighbor 192.0.2.2 4/0 (hold time expired) 0 bytes','bgp-notif']] as const)
  assert.equal(explainLine(d,line)?.id,id,line);});

// ------------------------------------------------------------------ Junos
function junos(model:string,kind:'router'|'switch',cfg:string[],rt?:Any){let b:Board={...blank(),devices:[dev(model,kind)]};let s:Any=consoleStartCli(b.devices[0]);const T=(l:string)=>{const r=runLiveCli(b,'d',s,l,rt);b=r.board;s=r.session;return r.output;};
 T('configure');const errs:string[]=[];for(const l of cfg){const o=T(l);if(/error|syntax/i.test(o))errs.push(`${l} => ${o}`);}const commit=T('commit');T('exit');return {b,T,errs,commit};}
const JPE=['set interfaces lo0 unit 0 family inet address 1.1.1.1/32','set interfaces xe-0/1/0 unit 0 family inet address 10.0.12.1/24','set interfaces xe-0/1/0 unit 0 family mpls','set interfaces xe-0/1/1 unit 0 family inet address 10.1.1.1/24','set routing-options router-id 1.1.1.1','set routing-options autonomous-system 65001',
 'set protocols mpls interface xe-0/1/0.0','set protocols ldp interface xe-0/1/0.0','set policy-options community CUST members 65001:100','set policy-options prefix-list LAN 10.0.0.0/8',
 'set policy-options policy-statement ISP-IN term pref from prefix-list LAN','set policy-options policy-statement ISP-IN term pref then local-preference 200','set policy-options policy-statement ISP-IN term pref then community add CUST','set policy-options policy-statement ISP-IN term pref then accept',
 'set policy-options policy-statement ISP-OUT term prepend then as-path-prepend "65001 65001"','set policy-options policy-statement ISP-OUT term prepend then accept',
 'set protocols bgp group IBGP type internal','set protocols bgp group IBGP neighbor 2.2.2.2','set protocols bgp group IBGP family inet-vpn unicast','set protocols bgp group RR-CLIENTS type internal','set protocols bgp group RR-CLIENTS cluster 1.1.1.1','set protocols bgp group RR-CLIENTS neighbor 3.3.3.3',
 'set protocols bgp group EBGP type external','set protocols bgp group EBGP neighbor 192.0.2.2 peer-as 65002','set protocols bgp group EBGP import ISP-IN','set protocols bgp group EBGP export ISP-OUT',
 'set routing-instances CUST-A instance-type vrf','set routing-instances CUST-A interface xe-0/1/1.0','set routing-instances CUST-A route-distinguisher 65001:100','set routing-instances CUST-A vrf-target target:65001:100','set routing-instances CUST-A routing-options static route 192.168.10.0/24 next-hop 10.1.1.2',
 'set routing-instances CUST-A protocols bgp group CE type external','set routing-instances CUST-A protocols bgp group CE neighbor 10.1.1.2 peer-as 65100','set protocols pim interface xe-0/1/0.0 mode sparse','set protocols pim rp local address 1.1.1.1'];

test('Junos PE (MX204): routing-instance vrf, MPLS + LDP, policy-statement TE, RR cluster, inet-vpn, PIM — commit → NetConfig shapes → display set → replay round trip',()=>{
 const j=junos('mx204','router',JPE);assert.deepEqual(j.errs,[]);assert.match(j.commit,/commit complete/);const n=j.b.devices[0].net as Any;
 assert.deepEqual(n.vrfs['CUST-A'],{rd:'65001:100',rtImport:['65001:100'],rtExport:['65001:100'],junosType:'vrf',tgtForm:'both'});
 const xe1=Object.keys(n.ifaces).find(k=>n.ifaces[k].vrf==='CUST-A');assert.ok(xe1,'interface in VRF');assert.equal(n.ifaces[xe1!].ip,'10.1.1.1','Junos keeps the address');
 assert.ok(Object.values(n.ifaces).some((o:Any)=>o.mpls===true));assert.deepEqual(n.ldp,{routerId:'1.1.1.1'});
 assert.deepEqual(n.routes.find((r:Any)=>r.vrf),{prefix:'192.168.10.0',mask:'255.255.255.0',nextHop:'10.1.1.2',vrf:'CUST-A'});assert.deepEqual(n.bgp.vrfs['CUST-A'].neighbors[0].ip,'10.1.1.2');
 const e=n.bgp.neighbors.find((x:Any)=>x.ip==='192.0.2.2');assert.equal(e.routeMapIn,'ISP-IN');assert.equal(e.routeMapOut,'ISP-OUT');assert.equal(n.bgp.neighbors.find((x:Any)=>x.ip==='3.3.3.3').routeReflectorClient,true);assert.equal(n.bgp.clusterId,'1.1.1.1');assert.deepEqual(n.bgp.vpnv4,{neighbors:['2.2.2.2']});
 assert.deepEqual(n.routeMaps['ISP-IN'][0].set,{localPref:200,community:['65001:100'],communityAdditive:true,communityName:'CUST'});assert.deepEqual(n.routeMaps['ISP-IN'][0].match,{prefixList:'LAN'});assert.deepEqual(n.routeMaps['ISP-OUT'][0].set,{asPathPrepend:[65001,65001]});
 assert.equal(n.multicastRouting,true);assert.deepEqual(n.pimRp,{address:'1.1.1.1',local:true});
 const set1=j.T('show configuration | display set').split('\n');for(const l of ['set routing-instances CUST-A vrf-target target:65001:100','set protocols ldp interface xe-0/1/0.0','set protocols bgp group RR-CLIENTS cluster 1.1.1.1','set protocols bgp group IBGP family inet-vpn unicast','set policy-options policy-statement ISP-OUT term prepend then as-path-prepend "65001 65001"','set protocols pim rp local address 1.1.1.1'])assert.ok(set1.includes(l),l);
 assert.ok(!set1.some(l=>/^set routing-options static route 192\.168\.10\.0/.test(l)),'VRF route not leaked into inet.0');
 const j2=junos('mx204','router',set1.filter(l=>l.startsWith('set ')&&!/host-name/.test(l)));assert.deepEqual(j2.errs,[]);assert.match(j2.commit,/commit complete/);
 const pick=(n2:Any)=>JSON.stringify({vrfs:n2.vrfs,ldp:n2.ldp,rm:n2.routeMaps,v:n2.bgp.vrfs,vpn:n2.bgp.vpnv4,cl:n2.bgp.clusterId,nb:n2.bgp.neighbors,rp:n2.pimRp,r:n2.routes});assert.equal(pick(j2.b.devices[0].net),pick(n));});

test('Junos commit errors for incomplete routing-instances, and rollback recovery',()=>{
 const j=junos('mx204','router',['set routing-instances X instance-type vrf','set routing-instances X vrf-target target:1:1']);assert.match(j.commit,/route-distinguisher must be configured for a vrf instance/);assert.match(j.commit,/configuration check-out failed/);
 assert.equal(explainLine(j.b.devices[0],'    error: route-distinguisher must be configured for a vrf instance')?.id,'junos-vrf-commit');
 const k=junos('mx204','router',['set routing-instances X instance-type virtual-router','set routing-instances X interface xe-0/1/1.0']);assert.match(k.commit,/commit complete/);assert.equal((k.b.devices[0].net as Any).vrfs.X.junosType,'virtual-router');});

test('Junos EX 802.1X (dot1x authenticator, radius-server, profile) + IGMP snooping: shapes, display set, show dot1x interface',()=>{
 const j=junos('ex4300-48p','switch',['set vlans v10 vlan-id 10','set vlans guest vlan-id 998','set interfaces ge-0/0/5 unit 0 family ethernet-switching interface-mode access','set interfaces ge-0/0/5 unit 0 family ethernet-switching vlan members v10',
  'set access radius-server 10.0.99.20 secret "Lab-Radius1"','set access profile DOT1X authentication-order radius','set access profile DOT1X radius authentication-server 10.0.99.20','set protocols dot1x authenticator authentication-profile-name DOT1X',
  'set protocols dot1x authenticator interface ge-0/0/5.0 supplicant multiple','set protocols dot1x authenticator interface ge-0/0/5.0 mac-radius','set protocols dot1x authenticator interface ge-0/0/5.0 guest-vlan guest','set protocols igmp-snooping vlan guest disable']);
 assert.deepEqual(j.errs,[]);assert.match(j.commit,/commit complete/);const n=j.b.devices[0].net as Any;const p=Object.keys(n.ifaces).find(k=>n.ifaces[k].auth)!;
 assert.deepEqual(n.ifaces[p].auth,{control:'auto',dot1x:true,hostMode:'multi-auth',mab:true,guestVlan:998});assert.equal(n.dot1xSystemAuth,true);assert.deepEqual(n.aaa.dot1x,['group radius']);assert.equal(n.aaa.radius[0].ip,'10.0.99.20');assert.deepEqual(n.igmpSnoopingVlans,{'998':false});
 const set=j.T('show configuration | display set').split('\n');for(const l of ['set protocols dot1x authenticator interface ge-0/0/5.0 supplicant multiple','set protocols dot1x authenticator interface ge-0/0/5.0 mac-radius','set access radius-server 10.0.99.20 secret "Lab-Radius1"','set protocols igmp-snooping vlan guest disable'])assert.ok(set.includes(l),l);
 const bad=junos('ex4300-48p','switch',['set protocols dot1x authenticator interface ge-0/0/5.0 guest-vlan nope']);assert.match(bad.commit,/VLAN nope is not defined/);
 const rt:Any={routes:()=>[],authSessions:()=>[{port:p,mac:'00:50:56:aa:bb:cc',user:'alice',method:'dot1x',status:'authorized',vlan:10}]};
 let s:Any=consoleStartCli(j.b.devices[0]);const o=runLiveCli(j.b,'d',s,'show dot1x interface detail',rt).output;assert.match(o,/ge-0\/0\/5\.0[\s\S]*Supplicant mode: Multiple[\s\S]*Mac Radius: Enabled[\s\S]*Operational state: Authenticated[\s\S]*Authenticated VLAN: v10/);
 s=consoleStartCli(j.b.devices[0]);assert.match(runLiveCli(j.b,'d',s,'show dot1x interface',rt).output,/ge-0\/0\/5\.0\s+Authenticator\s+Authenticated\s+00:50:56:aa:bb:cc\s+alice/);});

test('Junos operational shows read the engine: route table VRF.inet.0, ldp neighbor, mpls.0, multicast route, pim neighbors, BGP inactive reason',()=>{
 const j=junos('mx204','router',JPE);const p0=Object.keys((j.b.devices[0].net as Any).ifaces).find(k=>(j.b.devices[0].net as Any).ifaces[k].mpls)!;
 const rt:Any={routes:()=>[],vrfRoutes:()=>[{code:'C',prefix:'10.1.1.0',mask:'255.255.255.0',iface:'xe1',ad:0,metric:0},{code:'B',prefix:'192.168.20.0',mask:'255.255.255.0',nextHop:'2.2.2.2',ad:170,metric:0}],
  ldpNeighbors:()=>[{peer:'10.0.12.2',routerId:'2.2.2.2',iface:p0,state:'up'}],lfib:()=>[{inLabel:299776,outLabel:'pop',prefix:'2.2.2.2/32',iface:p0,nextHop:'10.0.12.2'}],
  mroutes:()=>[{source:'10.0.50.10',group:'239.1.1.1',incoming:p0,outgoing:['lo0.0'],flags:'T'}],pimNeighbors:()=>[{address:'10.0.12.2',iface:p0}],
  bgpTable:()=>[{prefix:'203.0.113.0',len:24,paths:[{nextHop:'192.0.2.2',localPref:200,asPath:[65002],origin:'i',best:true,valid:true},{nextHop:'2.2.2.2',localPref:100,asPath:[65003],origin:'i',ibgp:true,best:false,valid:true,reason:'Local Preference'}]}]};
 const S=(c:string)=>runLiveCli(j.b,'d',consoleStartCli(j.b.devices[0]),c,rt).output;
 assert.match(S('show route table CUST-A.inet.0'),/CUST-A\.inet\.0: 2 destinations[\s\S]*192\.168\.20\.0\/24\s+\*\[BGP\/170\]/);assert.match(S('show route table NOPE.inet.0'),/not found/);
 assert.match(S('show ldp neighbor'),/10\.0\.12\.2\s+xe-0\/1\/0\.0\s+2\.2\.2\.2:0/);assert.match(S('show route table mpls.0'),/299776\s+\*\[LDP\/9\][\s\S]*to 10\.0\.12\.2 via xe-0\/1\/0\.0, Pop/);
 assert.match(S('show multicast route'),/Group: 239\.1\.1\.1\n    Source: 10\.0\.50\.10\/32\n    Upstream interface: xe-0\/1\/0\.0/);assert.match(S('show pim neighbors'),/xe-0\/1\/0\.0\s+4 2 .* 10\.0\.12\.2/);assert.match(S('show pim rps'),/1\.1\.1\.1/);
 assert.match(S('show route 203.0.113.0/24 detail'),/Inactive reason: Local Preference/);});

test('Junos intents replay and commit cleanly on MX and EX',()=>{
 for(const [m,k] of [['mx204','router'],['ex4300-48p','switch']] as const){const d=dev(m,k);for(const i of ['bgp-local-pref','bgp-as-prepend','bgp-route-reflector','bgp-community','vrf','vrf-interface','mpls-ldp','l3vpn','dot1x-port','radius-server','multicast-routing','pim-sparse','igmp-snooping'] as const){
  const r=commandsFor(d,i,{ip:'10.1.1.1',mask:'255.255.255.0'} as Any);if(r.kind!=='cli'){assert.ok((r as Any).reason,`${m} ${i}`);continue;}assert.ok(r.body.every(l=>l.startsWith('set ')),`${m} ${i} uses set statements`);
  const chk=checkLines(undefined,d,[...(r.prereq?.lines??[]),...r.lines]);assert.deepEqual(chk.refusals,[],`${m} ${i}`);}}});

test('engine diagnose45 fix intents map to CLI on IOS-XE / NX-OS / EOS / Junos (bgp-neighbor, vrf, mpls, radius-server, dot1x, aaa, pim, pim-rp)',()=>{
 const cases:[string,Any][]=[['bgp-neighbor',{neighbor:{ip:'2.2.2.2',nextHopSelf:true}}],['bgp-neighbor',{neighbor:{ip:'3.3.3.3',routeReflectorClient:true,sendCommunity:'both',updateSource:'Loopback0'}}],['vrf',{name:'CUST-A',rtImport:['65001:100','65001:200']}],['vrf',{name:'CUST-B',rd:'65001:300',rtImport:['65001:300'],rtExport:['65001:300']}],
  ['mpls',{}],['radius-server',{name:'ISE2',ip:'10.0.99.21',key:'S3cret'}],['dot1x',{system:true}],['dot1x',{mab:true}],['dot1x',{criticalVlan:20}],['aaa',{dot1x:['group','radius']}],['pim',{}],['pim',{port:'Vlan10'}],['pim-rp',{address:'10.0.0.9'}]];
 const devs:[string,'router'|'switch'][]=[['c9300-48p','switch'],['c8300-2n2s-4t2x','router'],['nexus-9336c-fx2','switch'],['arista-720xp-48zc2','switch'],['mx204','router'],['ex4300-48p','switch']];
 for(const [m,k] of devs){const d=dev(m,k);(d.net as Any).bgp={asn:65001,neighbors:[{ip:'2.2.2.2',remoteAs:65001},{ip:'3.3.3.3',remoteAs:65001}],networks:[]};(d.net as Any).vrfs={'CUST-A':{rd:'65001:100',rtImport:['65001:100'],rtExport:['65001:100']}}; /* the fix edits an existing VRF */
  for(const [i,p] of cases){const r=commandsFor(d,i,p);if(r.kind!=='cli'){assert.ok((r as Any).reason,`${m} ${i} reason`);continue;}
   const chk=checkLines(undefined,d,[...(r.prereq?.lines??[]),...r.lines]);assert.deepEqual(chk.refusals,[],`${m} ${i} ${JSON.stringify(p)}`);}}
 const ios=dev('c8300-2n2s-4t2x','router');(ios.net as Any).bgp={asn:65010,neighbors:[],networks:[]};
 const nb=commandsFor(ios,'bgp-neighbor',{neighbor:{ip:'2.2.2.2',nextHopSelf:true,sendCommunity:'extended'}});assert.equal(nb.kind,'cli');assert.deepEqual((nb as Any).body,['router bgp 65010',' neighbor 2.2.2.2 next-hop-self',' neighbor 2.2.2.2 send-community extended','exit']);
 const v=commandsFor(ios,'vrf',{name:'CUST-A',rtImport:['65001:100','65001:200']});assert.deepEqual((v as Any).body,['vrf definition CUST-A',' address-family ipv4','  route-target import 65001:100','  route-target import 65001:200',' exit-address-family','exit'],'no invented rd / export');
 const sw=dev('c9300-48p');assert.deepEqual((commandsFor(sw,'aaa',{dot1x:['group','radius']}) as Any).body.slice(0,2),['aaa new-model','aaa authentication dot1x default group radius']);
 assert.match((commandsFor(sw,'aaa',{user:'admin',password:'x'}) as Any).body.join('\n'),/aaa authentication login default local/,'login AAA intent unchanged');
 {const bd=(commandsFor(sw,'dot1x',{port:'Gi1/0/5',criticalVlan:20}) as Any).body;assert.match(bd[0],/^interface Gi(gabitEthernet)?1\/0\/5$/);assert.deepEqual(bd.slice(1),[' authentication event server dead action authorize vlan 20','exit']);}
 for(const [line,id] of [['%SESSION_MGR-5-FAIL: Authorization failed or unapplied for client (0050.56aa.bbcc) on Interface Gi1/0/5 AuditSessionID 0A0A Failure Reason: Authc fail.','dot1x-fail'],['%AUTHMGR-5-VLANASSIGN: VLAN 999 assigned to Interface Gi1/0/5 AuditSessionID 0A0A','authmgr-vlan'],['%RADIUS-4-RADIUS_ALIVE: RADIUS server 10.0.99.20:1812,1813 is being marked alive.','radius-dead'],['%PIM-5-DRCHG: DR change from neighbor 0.0.0.0 to 10.0.12.2 on interface GigabitEthernet0/0/0','pim-nbr']] as const)assert.equal(explainLine(sw,line)?.id,id,line);});

/** show running-config of a device whose net was written directly (planner / engine shapes), replayed on a fresh device of the same model */
function replayRun(model:string,kind:'router'|'switch',net:Any,fam:'ios'|'eos'|'nxos'){const d={...dev(model,kind),net:{setupDone:true,...net}} as Device;const b={...blank(),devices:[d]} as Board;
 const run=show(b,'d','show running-config',undefined,fam!=='nxos');const body=run.split('\n').filter(l=>!/^(Building|Current configuration|version|end$|\s*$|.*Last configuration|!Command|!Running)/.test(l));
 const t=typeAll({...blank(),devices:[dev(model,kind)]},'d',[...ENTER[fam],...body,'end']);return {run,bad:t.bad,net2:t.b.devices[0].net as Any};}

test('NX-OS running-config renders every feature line the config needs (hsrp / vrrp / interface-vlan / lacp / bgp / ospf / pim …) so a replay on a fresh Nexus is clean',()=>{
 const r=replayRun('nexus-9336c-fx2','switch',{features:['lldp'],vlans:{'10':'USERS'},svis:{'10':{ip:'10.10.10.2',mask:'255.255.255.0',standby:{'10':{ip:'10.10.10.1',priority:110,preempt:true}}},'20':{ip:'10.20.20.2',mask:'255.255.255.0',standby:{'20':{proto:'vrrp',ip:'10.20.20.1',priority:120}}}},
  bgp:{asn:65001,neighbors:[{ip:'10.0.0.2',remoteAs:65002}],networks:[]},ospf:{pid:1,networks:[{net:'10.10.10.0',wildcard:'0.0.0.255',area:0}]},multicastRouting:true,pimRp:{address:'10.0.0.1'}},'nxos');
 for(const f of ['bgp','hsrp','interface-vlan','lldp','ospf','pim','vrrp'])assert.match(r.run,new RegExp(`^feature ${f}$`,'m'),f);
 const fl=r.run.split('\n').filter(l=>/^feature /.test(l));assert.deepEqual(fl,[...fl].sort(),'features listed alphabetically like NX-OS');
 assert.deepEqual(r.bad,[],'replay refused nothing');assert.equal(r.net2.svis['10'].standby['10'].priority,110);assert.equal(r.net2.svis['10'].standby['10'].ip,'10.10.10.1');});

test('VRF route-targets render on every platform from the engine / planner shape (rtImport / rtExport / rd), even with no BGP VRF address family, and replay',()=>{
 const vrfs={RED:{rd:'65000:1',rtImport:['65000:1','65000:9'],rtExport:['65000:1']},BLUE:{rd:'65000:2',rtImport:['65000:2']}};const sorted=(v:Any)=>JSON.stringify(Object.fromEntries(Object.entries(v).sort().map(([k,x]:[string,Any])=>[k,{rd:x.rd,rtImport:[...(x.rtImport??[])].sort(),rtExport:[...(x.rtExport??[])].sort()}])));
 const ios=replayRun('c8300-2n2s-4t2x','router',{vrfs},'ios');for(const l of ['vrf definition RED',' rd 65000:1','  route-target export 65000:1','  route-target import 65000:1','  route-target import 65000:9','vrf definition BLUE','  route-target import 65000:2'])assert.ok(ios.run.split('\n').includes(l),l);
 assert.deepEqual(ios.bad,[]);assert.equal(sorted(ios.net2.vrfs),sorted(vrfs));
 const leg=replayRun('c8300-2n2s-4t2x','router',{vrfs:{OLD:{rd:'65000:5',rtImport:['65000:5'],rtExport:['65000:5'],legacy:true}}},'ios');assert.match(leg.run,/^ip vrf OLD\n rd 65000:5\n route-target export 65000:5\n route-target import 65000:5$/m);assert.deepEqual(leg.bad,[]);
 const nx=replayRun('nexus-9336c-fx2','switch',{vrfs},'nxos');assert.match(nx.run,/^vrf context RED\n  rd 65000:1\n  address-family ipv4 unicast\n    route-target export 65000:1\n    route-target import 65000:1\n    route-target import 65000:9$/m);assert.deepEqual(nx.bad,[]);assert.equal(sorted(nx.net2.vrfs),sorted(vrfs));
 const eos=replayRun('arista-720xp-48zc2','switch',{vrfs,bgp:{asn:65000,neighbors:[],networks:[]}},'eos');assert.match(eos.run,/vrf RED\n      rd 65000:1\n      route-target import vpn-ipv4 65000:1\n      route-target import vpn-ipv4 65000:9\n      route-target export vpn-ipv4 65000:1/);assert.deepEqual(eos.bad,[]);assert.equal(sorted(eos.net2.vrfs),sorted(vrfs));
 const j={...dev('mx204','router'),net:{setupDone:true,vrfs}} as Device;const js=show({...blank(),devices:[j]} as Board,'d','show configuration | display set',undefined,false);
 for(const l of ['set routing-instances RED vrf-target import target:65000:1','set routing-instances RED vrf-target import target:65000:9','set routing-instances RED vrf-target export target:65000:1','set routing-instances BLUE vrf-target import target:65000:2'])assert.ok(js.split('\n').includes(l),l);});

test('Junos access switch keeps the voice VLAN (switch-options voip) across later CLI commits',()=>{
 for(const [vlans,want] of [[{'10':'USERS','20':'VOICE'},'VOICE'],[{'10':'USERS'},'20']] as const){
  const acc={...dev('ex4300-48p','switch'),name:'ACC-1',net:{setupDone:true,vlans:{...vlans},ifaces:{Cu3:{voiceVlan:20}}},portProfiles:{Cu3:{mode:'access',vlan:10}}} as Any as Device;if(!vlans['20'])(acc.net as Any).vlans['20']='VOICE';
  let b:Board={...blank(),devices:[acc]};let s:Any=consoleStartCli(acc);for(const l of ['configure','set system domain-name lab.example','commit','exit']){const r=runLiveCli(b,'d',s,l);b=r.board;s=r.session;assert.doesNotMatch(r.output,/error/,l);}
  assert.equal((b.devices[0].net as Any).ifaces.Cu3?.voiceVlan,20,'voice VLAN survives an unrelated commit');assert.equal((b.devices[0].portProfiles as Any).Cu3.vlan,10);
  assert.match(show(b,'d','show configuration | display set',undefined,false),/^set switch-options voip interface ge-0\/0\/\d+\.0 vlan VOICE$/m);void want;}});
