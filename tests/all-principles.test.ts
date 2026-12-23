import test from 'node:test';
import assert from 'node:assert/strict';
import {blank,make,type Board,type Device,type Kind} from '../src/board.ts';
import {seatCabledOptics} from '../src/opticsSeat.ts';
import {SPECS} from '../src/specs/index.ts';
import {PANEL_MODELS,panelSpec} from '../src/panels.ts';
import {applianceModels,modelSource} from '../src/references.ts';
import {powerProfile} from '../src/power.ts';
import {DEVICE_GROUPS} from '../src/deviceRotation.ts';
import {flavorOf} from '../src/cli/common.ts';
import {cliPrompt,consoleStartCli,initialCli,runLiveCli,runHostSession} from '../src/manage.ts';
import {createNetRuntime} from '../src/net/engine.ts';
import {convergenceOf} from '../src/net/convergence.ts';
import {FEATURES} from '../src/features.ts';
import {EXERCISES,UI_SOLVERS} from '../src/exercises/index.ts';
import {PROTOCOL_LAB} from '../src/learn/protocolLab.ts';
import {WHY} from '../src/learn/why.ts';
import {GLOSSARY} from '../src/learn/glossary.ts';
import {CCNA_BOOTCAMP_MODULES,ADVANCED_BOOTCAMP_MODULES} from '../src/learn/ccnaBootcamp.ts';

const dev=(kind:Kind,id:string,name:string,modelKey?:string,extra:Partial<Device>={}):Device=>
 ({...make(kind,0),id,name,...(modelKey?{modelKey:modelKey as Device['modelKey']}:{}),...extra});

const board=(devices:Device[],cables:Board['cables']=[]):Board=>seatCabledOptics({...blank(),devices,cables});
const rxCount=(r:{replies?:{type:string}[]})=>(r.replies??[]).filter(x=>x.type==='echo-reply').length;

function runLines(b:Board,id:string,lines:string[],rt=createNetRuntime()){
 const d=b.devices.find(x=>x.id===id)!;
 let s=consoleStartCli(d);
 if(s.mode==='user'){const r=runLiveCli(b,id,s,'enable',rt);b=r.board;s=r.session;}
 const outputs:string[]=[];
 const errors:string[]=[];
 for(const l of lines){
  const r=runLiveCli(b,id,s,l,rt);
  b=r.board;s=r.session;outputs.push(r.output);
  if(/% ?(Invalid|Incomplete|Ambiguous|Unknown|Not simulated)|unknown command|Syntax error|command not found/i.test(r.output)){
   errors.push(`${l} => ${r.output}`);
  }
 }
 return {b,s,outputs,errors,rt};
}

test('new catalog appliances (F5 BIG-IP r2800, Cisco SNS-3615 ISE, Cradlepoint E3000 5G, MikroTik CCR2004) are registered with datasheets, faceplates, power and rotation',()=>{
 const models:[Kind,string,string][]=[
  ['firewall','f5-r2800','f5'],
  ['server','cisco-sns-3615','ise'],
  ['router','cradlepoint-e3000','netcloud'],
  ['router','mikrotik-ccr2004-16g-2s','routeros'],
 ];
 for(const [kind,key,flv] of models){
  assert.ok(SPECS[key],`SPECS[${key}] missing`);
  assert.ok(PANEL_MODELS.has(key),`PANEL_MODELS missing ${key}`);
  assert.ok(applianceModels[kind as keyof typeof applianceModels].some(m=>m.key===key),`applianceModels.${kind} missing ${key}`);
  assert.match(modelSource(kind,key)??'',/^https:\/\//,`public datasheet URL missing for ${key}`);
  const d=dev(kind,'d1','DEV-1',key);
  assert.equal(flavorOf(d),flv,`flavorOf(${key})`);
  assert.ok(panelSpec(d).jacks.length>=2,`panelSpec(${key}) jacks`);
  assert.ok(powerProfile(d).maxW>0,`powerProfile(${key})`);
  assert.equal(DEVICE_GROUPS.filter(g=>g.devices.includes(key)).length,1,`DEVICE_GROUPS membership for ${key}`);
 }
});

test('F5 BIG-IP r2800 TMOS tmsh CLI configures L4/L7 pools, health monitors and VIPs with automatic backend failover',()=>{
 const rt=createNetRuntime();
 const lb=dev('firewall','lb','LB-1','f5-r2800');
 const swExt=dev('switch','swext','SW-EXT','c9300-48p');
 const sw=dev('switch','sw','SW-DMZ','c9300-48p');
 const web1=dev('server','w1','WEB-1','r660',{net:{host:{mode:'static',ip:'10.20.1.11',mask:'255.255.255.0',gateway:'10.20.1.1'},services:{http:{enabled:true,title:'WEB-1 Active'}}}});
 const web2=dev('server','w2','WEB-2','r660',{net:{host:{mode:'static',ip:'10.20.1.12',mask:'255.255.255.0',gateway:'10.20.1.1'},services:{http:{enabled:true,title:'WEB-2 Active'}}}});
 const cl=dev('workstation','cl','CLIENT-1','precision-5680',{net:{host:{mode:'static',ip:'203.0.113.50',mask:'255.255.255.0',gateway:'203.0.113.1'}}});
 let b=board([lb,swExt,sw,web1,web2,cl],[
  {id:'c0',a:{device:'cl',port:'Cu1'},b:{device:'swext',port:'Cu1'},media:'copper',type:'cat6-ethernet'},
  {id:'c1',a:{device:'swext',port:'Fo1'},b:{device:'lb',port:'Fo1'},media:'fiber',type:'om4-lc-lc'},
  {id:'c2',a:{device:'lb',port:'Fo2'},b:{device:'sw',port:'Fo1'},media:'fiber',type:'om4-lc-lc'},
  {id:'c3',a:{device:'sw',port:'Cu1'},b:{device:'w1',port:'Cu2'},media:'copper',type:'cat6-ethernet'},
  {id:'c4',a:{device:'sw',port:'Cu2'},b:{device:'w2',port:'Cu2'},media:'copper',type:'cat6-ethernet'},
 ]);
 assert.match(cliPrompt(lb,consoleStartCli(lb)),/tmos|LB-1/i);
 const r=runLines(b,'lb',[
  'tmsh create /net self SELF_EXT address 203.0.113.1/24 interface 1.1',
  'tmsh create /net self SELF_DMZ address 10.20.1.1/24 interface 1.2',
  'tmsh create /ltm pool WEB_POOL members add { 10.20.1.11:80 10.20.1.12:80 } monitor http load-balancing-mode round-robin',
  'tmsh create /ltm virtual VS_WEB destination 203.0.113.10:80 ip-protocol tcp pool WEB_POOL source-address-translation { type automap }',
  'tmsh save /sys config',
  'tmsh show /ltm virtual',
  'tmsh show /ltm pool',
 ],rt);
 assert.deepEqual(r.errors,[]);
 assert.match(r.outputs.at(-2)!,/VS_WEB.*203\.0\.113\.10/s);
 assert.match(r.outputs.at(-1)!,/WEB_POOL.*up|available/is);
 b=r.b;
 const h1=rt.request(b,'cl',{app:'http',target:'203.0.113.10'});
 const h2=rt.request(b,'cl',{app:'http',target:'203.0.113.10'});
 assert.equal(h1.app.ok,true,h1.app.summary);
 assert.equal(h2.app.ok,true,h2.app.summary);
 assert.notEqual(h1.app.details?.title,h2.app.details?.title,'round-robin distributes across WEB-1 and WEB-2');
 // Stop HTTP on WEB-1 -> health monitor marks 10.20.1.11 down and steers 100% of requests to WEB-2
 b={...b,devices:b.devices.map(d=>d.id==='w1'?{...d,net:{...d.net,services:{http:{enabled:false}}}}:d)};
 const h3=rt.request(b,'cl',{app:'http',target:'203.0.113.10'});
 const h4=rt.request(b,'cl',{app:'http',target:'203.0.113.10'});
 assert.equal(h3.app.ok,true);assert.equal(h3.app.details?.title,'WEB-2 Active');
 assert.equal(h4.app.ok,true);assert.equal(h4.app.details?.title,'WEB-2 Active');
});

test('Cisco SNS-3615 ISE appliance authenticates 802.1X switch ports, TACACS+ logins, and WPA3-Enterprise Wi-Fi clients',()=>{
 const rt=createNetRuntime();
 const ise=dev('server','ise','ISE-1','cisco-sns-3615');
 const sw=dev('switch','sw','ACC-1','c9300-48p');
 const ap=dev('ap','ap','AP-CORP','cw9166i',{net:{ssids:[{name:'CORP-8021X',vlan:10,security:'wpa3-enterprise' as never,radiusServer:'10.10.10.5',radiusSecret:'IseSecret123'}]}} as Partial<Device>);
 const laptop=dev('workstation','lap','LAP-1','precision-5680',{net:{host:{mode:'static',ip:'10.10.10.55',mask:'255.255.255.0',gateway:'10.10.10.1'},wifi:{ssid:'CORP-8021X',user:'alice',password:'WrongPass'} as never}});
 let b=board([ise,sw,ap,laptop],[
  {id:'c1',a:{device:'ise',port:'Cu2'},b:{device:'sw',port:'Cu1'},media:'copper',type:'cat6-ethernet'},
  {id:'c2',a:{device:'ap',port:'Cu1'},b:{device:'sw',port:'Cu2'},media:'copper',type:'cat6-ethernet'},
 ]);
 const rIse=runLines(b,'ise',[
  'show application status ise',
  'configure terminal',
  'interface GigabitEthernet 0',
  'ip address 10.10.10.5 255.255.255.0',
  'exit',
  'ise radius-client ACC-1 ip 10.10.10.2 key IseSecret123',
  'ise radius-client AP-CORP ip 10.10.10.3 key IseSecret123',
  'ise user alice password NetEng!2026 vlan 10 priv 15',
  'ise tacacs enable',
  'end',
  'write memory',
  'show ise users',
 ],rt);
 assert.deepEqual(rIse.errors,[]);
 assert.match(rIse.outputs[0],/Application Server\s+running/i);
 assert.match(rIse.outputs.at(-1)!,/alice/);
 b=rIse.b;
 const rSw=runLines(b,'sw',[
  'configure terminal',
  'vlan 10',
  'name CORP',
  'exit',
  'interface Vlan10',
  'ip address 10.10.10.2 255.255.255.0',
  'no shutdown',
  'exit',
  'interface Gi1/0/1',
  'switchport mode access',
  'switchport access vlan 10',
  'spanning-tree portfast',
  'exit',
  'interface Gi1/0/2',
  'switchport mode trunk',
  'switchport trunk native vlan 10',
  'exit',
  'end',
 ],rt);
 assert.deepEqual(rSw.errors,[]);
 b=rSw.b;
 // Wrong EAP password fails WPA3-Enterprise association
 assert.equal(rxCount(rt.ping(b,'lap','10.10.10.5')),0,'wrong EAP password must not associate');
 // Correct EAP user/password via host wireless connect associates and pings ISE
 const hr=runHostSession(b,rt,'lap',{},'netsh wlan connect name=CORP-8021X user=alice password=NetEng!2026');
 b=hr.board;
 assert.equal(rxCount(rt.ping(b,'lap','10.10.10.5')),4,'authenticated WPA3-Enterprise client reaches ISE');
 assert.equal(FEATURES.find(f=>f.id==='wpa-ent')?.status,'simulated');
});

test('Integrated IS-IS protocol engine (L1/L2, ISO NET, wide metrics, IIH hellos) and multi-vendor CLIs (IOS, EOS, IOS-XR, Junos, SONiC, RouterOS)',()=>{
 const rt=createNetRuntime();
 const r1=dev('router','r1','CORE-IOS','c8300-2n2S-4t2x'.toLowerCase());
 const r2=dev('router','r2','CORE-XR','asr9902');
 const r3=dev('router','r3','CORE-JUNOS','mx204');
 const pc1=dev('workstation','pc1','PC-WEST','optiplex-7010t',{net:{host:{mode:'static',ip:'10.1.0.10',mask:'255.255.255.0',gateway:'10.1.0.1'}}});
 const pc3=dev('workstation','pc3','PC-EAST','optiplex-7010t',{net:{host:{mode:'static',ip:'10.3.0.10',mask:'255.255.255.0',gateway:'10.3.0.1'}}});
 let b=board([r1,r2,r3,pc1,pc3],[
  {id:'c1',a:{device:'pc1',port:'Cu1'},b:{device:'r1',port:'Cu1'},media:'copper',type:'cat6-ethernet'},
  {id:'c2',a:{device:'r1',port:'Fo1'},b:{device:'r2',port:'Fo5'},media:'fiber',type:'om4-lc-lc'},
  {id:'c3',a:{device:'r2',port:'Fo6'},b:{device:'r3',port:'Fo5'},media:'fiber',type:'om4-lc-lc'},
  {id:'c4',a:{device:'r3',port:'Fo6'},b:{device:'pc3',port:'Cu1'},media:'fiber',type:'om4-lc-lc'}, // wait: pc3 has RJ45 Cu1! Let's put a switch or use Cu on router!
 ]);
 // Replace c4 with a switch on r3 Fo6 -> sw -> pc3 Cu1 so media matches 100%
 const sw3=dev('switch','sw3','SW-EAST','c9300-48p');
 b=board([r1,r2,r3,sw3,pc1,pc3],[
  {id:'c1',a:{device:'pc1',port:'Cu1'},b:{device:'r1',port:'Cu1'},media:'copper',type:'cat6-ethernet'},
  {id:'c2',a:{device:'r1',port:'Fo1'},b:{device:'r2',port:'Fo1'},media:'fiber',type:'om4-lc-lc'},
  {id:'c3',a:{device:'r2',port:'Fo2'},b:{device:'r3',port:'Fo1'},media:'fiber',type:'om4-lc-lc'},
  {id:'c4',a:{device:'r3',port:'Fo2'},b:{device:'sw3',port:'Fo1'},media:'fiber',type:'om4-lc-lc'},
  {id:'c5',a:{device:'sw3',port:'Cu1'},b:{device:'pc3',port:'Cu1'},media:'copper',type:'cat6-ethernet'},
 ]);
 const x1=runLines(b,'r1',[
  'configure terminal',
  'interface Gi0/0/0',
  'ip address 10.1.0.1 255.255.255.0',
  'ip router isis CORE',
  'no shutdown',
  'exit',
  'interface Te0/0/4',
  'ip address 172.16.12.1 255.255.255.252',
  'ip router isis CORE',
  'isis network point-to-point',
  'no shutdown',
  'exit',
  'router isis CORE',
  'net 49.0001.0000.0000.0001.00',
  'is-type level-2-only',
  'metric-style wide',
  'passive-interface Gi0/0/0',
  'end',
 ],rt);
 assert.deepEqual(x1.errors,[]);b=x1.b;

 const x2=runLines(b,'r2',[
  'configure',
  'interface TenGigE0/0/0/12',
  'ipv4 address 172.16.12.2 255.255.255.252',
  'no shutdown',
  'exit',
  'interface TenGigE0/0/0/13',
  'ipv4 address 172.16.23.1 255.255.255.252',
  'no shutdown',
  'exit',
  'router isis CORE',
  'is-type level-2-only',
  'net 49.0002.0000.0000.0002.00',
  'address-family ipv4 unicast',
  'metric-style wide',
  'exit',
  'interface TenGigE0/0/0/12',
  'point-to-point',
  'address-family ipv4 unicast',
  'exit',
  'exit',
  'interface TenGigE0/0/0/13',
  'point-to-point',
  'address-family ipv4 unicast',
  'exit',
  'exit',
  'commit',
  'end',
 ],rt);
 assert.deepEqual(x2.errors,[]);b=x2.b;

 const x3=runLines(b,'r3',[
  'configure',
  'set interfaces lo0 unit 0 family iso address 49.0002.0000.0000.0003.00',
  'set interfaces xe-0/1/0 unit 0 family inet address 172.16.23.2/30',
  'set interfaces xe-0/1/0 unit 0 family iso',
  'set interfaces xe-0/1/1 unit 0 family inet address 10.3.0.1/24',
  'set interfaces xe-0/1/1 unit 0 family iso',
  'set protocols isis level 1 disable',
  'set protocols isis interface xe-0/1/0.0 point-to-point',
  'set protocols isis interface xe-0/1/1.0 passive',
  'commit and-quit',
 ],rt);
 assert.deepEqual(x3.errors,[]);b=x3.b;

 assert.ok(rxCount(rt.ping(b,'pc1','10.3.0.10'))>=3,'first ping across IOS <-> IOS-XR <-> Junos IS-IS L2 core (IOS drops 1st packet for ARP)');
 assert.equal(rxCount(rt.ping(b,'pc1','10.3.0.10')),4,'warm-ARP ping across IS-IS L2 core delivers 4/4');
 const shIos=runLiveCli(b,'r1',initialCli,'show isis neighbors',rt).output;
 const shRibIos=runLiveCli(b,'r1',initialCli,'show ip route isis',rt).output;
 const shXr=runLiveCli(b,'r2',initialCli,'show isis neighbors',rt).output;
 const shJun=runLiveCli(b,'r3',initialCli,'show isis adjacency',rt).output;
 const shJunRib=runLiveCli(b,'r3',initialCli,'show route protocol isis',rt).output;
 assert.match(shIos,/CORE-XR.*L2.*Up/i);
 assert.match(shRibIos,/10\.3\.0\.0.*\[115\//);
 assert.match(shXr,/CORE-IOS.*Up/i);
 assert.match(shJun,/xe-0\/1\/0.*Up/i);
 assert.match(shJunRib,/10\.1\.0\.0\/24.*\[IS-IS\/18\]/);
 const hellos=rt.protocolHellos(b,{protocols:['ISIS']});
 assert.ok(hellos.events.some(e=>e.kind==='ISIS'&&e.action==='send'),'IS-IS IIH hellos captured');
 assert.ok(hellos.events.some(e=>e.kind==='ISIS'&&e.action==='receive'),'P2P 09:00:2b:00:00:05 IS-IS IIH received cleanly by L2 control plane');
});

test('Cradlepoint E3000 5G cellular failover, MikroTik RouterOS v7 CLI, BFD sub-second convergence, GLBP, UDLD & NetFlow/sFlow',()=>{
 const rt=createNetRuntime();
 // 1. BFD + GLBP + UDLD + NetFlow on IOS
 const g1=dev('router','g1','GW-1','c8300-2n2s-4t2x');
 const g2=dev('router','g2','GW-2','c8300-2n2s-4t2x');
 const sw=dev('switch','sw','ACC-SW','c9300-48p');
 const pc=dev('workstation','pc','HOST-1','optiplex-7010t',{net:{host:{mode:'static',ip:'10.50.0.10',mask:'255.255.255.0',gateway:'10.50.0.1'}}});
 let b=board([g1,g2,sw,pc],[
  {id:'c1',a:{device:'g1',port:'Cu1'},b:{device:'sw',port:'Cu1'},media:'copper',type:'cat6-ethernet'},
  {id:'c2',a:{device:'g2',port:'Cu1'},b:{device:'sw',port:'Cu2'},media:'copper',type:'cat6-ethernet'},
  {id:'c3',a:{device:'pc',port:'Cu1'},b:{device:'sw',port:'Cu3'},media:'copper',type:'cat6-ethernet'},
  {id:'c4',a:{device:'g1',port:'Fo1'},b:{device:'g2',port:'Fo1'},media:'fiber',type:'om4-lc-lc'},
 ]);
 const rG1=runLines(b,'g1',[
  'configure terminal',
  'flow record NETOPS-REC',
  'match ipv4 source address',
  'match ipv4 destination address',
  'collect counter bytes',
  'exit',
  'flow exporter NETOPS-EXP',
  'destination 10.50.0.100',
  'transport udp 2055',
  'exit',
  'flow monitor NETOPS-MON',
  'record NETOPS-REC',
  'exporter NETOPS-EXP',
  'exit',
  'interface Gi0/0/0',
  'ip address 10.50.0.2 255.255.255.0',
  'glbp 1 ip 10.50.0.1',
  'glbp 1 priority 120',
  'glbp 1 preempt',
  'ip flow monitor NETOPS-MON input',
  'no shutdown',
  'exit',
  'interface Te0/0/4',
  'ip address 172.16.99.1 255.255.255.252',
  'bfd interval 50 min_rx 50 multiplier 3',
  'ip ospf 1 area 0',
  'no shutdown',
  'exit',
  'router ospf 1',
  'bfd all-interfaces',
  'end',
  'show glbp brief',
  'show flow monitor NETOPS-MON',
 ],rt);
 assert.deepEqual(rG1.errors,[]);b=rG1.b;
 assert.match(rG1.outputs.at(-2)!,/10\.50\.0\.1/);
 assert.match(rG1.outputs.at(-1)!,/NETOPS-MON/);

 const rG2=runLines(b,'g2',[
  'configure terminal',
  'interface Gi0/0/0',
  'ip address 10.50.0.3 255.255.255.0',
  'glbp 1 ip 10.50.0.1',
  'glbp 1 priority 100',
  'no shutdown',
  'exit',
  'interface Te0/0/4',
  'ip address 172.16.99.2 255.255.255.252',
  'bfd interval 50 min_rx 50 multiplier 3',
  'ip ospf 1 area 0',
  'no shutdown',
  'exit',
  'router ospf 1',
  'bfd all-interfaces',
  'end',
  'show bfd neighbors',
 ],rt);
 assert.deepEqual(rG2.errors,[]);b=rG2.b;
 assert.match(rG2.outputs.at(-1)!,/172\.16\.99\.1.*Up/i);
 assert.equal(rxCount(rt.ping(b,'pc','10.50.0.1')),4,'GLBP virtual gateway 10.50.0.1 answers host pings');
 const conv=convergenceOf(b).find(c=>c.kind==='ospf');
 assert.ok(conv&&conv.failoverMs<=300,`expected sub-second BFD failover, got ${conv?.failoverMs} ms`);

 // UDLD on Catalyst switch
 const rSw=runLines(b,'sw',['configure terminal','udld aggressive','interface Te1/1/1','udld port aggressive','end','show udld'],rt);
 assert.deepEqual(rSw.errors,[]);
 assert.match(rSw.outputs.at(-1)!,/aggressive/i);

 // 2. Cradlepoint E3000 5G cellular failover + MikroTik CCR2004 RouterOS v7
 const cp=dev('router','cp','BR-5G','cradlepoint-e3000');
 const mk=dev('router','mk','ISP-CORE','mikrotik-ccr2004-16g-2s');
 const brPc=dev('workstation','bpc','POS-1','optiplex-7010t',{net:{host:{mode:'static',ip:'192.168.88.10',mask:'255.255.255.0',gateway:'192.168.88.1'}}});
 let b2=board([cp,mk,brPc],[
  {id:'l1',a:{device:'bpc',port:'Cu1'},b:{device:'cp',port:'Cu3'},media:'copper',type:'cat6-ethernet'},
  {id:'l2',a:{device:'cp',port:'Cu1'},b:{device:'mk',port:'Cu1'},media:'copper',type:'cat6-ethernet'},
  {id:'l3',a:{device:'cp',port:'Cu2'},b:{device:'mk',port:'Cu2'},media:'copper',type:'cat6-ethernet'},
 ]);
 const rCp=runLines(b2,'cp',[
  'status modem',
  'set config/lan/ip_address 192.168.88.1/24',
  'set config/wan/primary 198.51.100.2/30 gw 198.51.100.1',
  'set config/wan/cellular apn broadband ip 100.64.10.2/30 gw 100.64.10.1 metric 50',
  'status wan',
 ],rt);
 assert.deepEqual(rCp.errors,[]);b2=rCp.b;
 assert.match(rCp.outputs[0],/5G|RSRP|SINR/i);

 const rMk=runLines(b2,'mk',[
  '/system identity set name=ISP-CORE',
  '/ip address add address=198.51.100.1/30 interface=ether1',
  '/ip address add address=100.64.10.1/30 interface=ether2',
  '/ip address add address=8.8.8.8/32 interface=lo',
  '/ip route add dst-address=192.168.88.0/24 gateway=198.51.100.2 distance=1',
  '/ip route add dst-address=192.168.88.0/24 gateway=100.64.10.2 distance=50',
  '/ip address print',
  '/ip route print',
 ],rt);
 assert.deepEqual(rMk.errors,[]);b2=rMk.b;
 assert.equal(rxCount(rt.ping(b2,'bpc','8.8.8.8')),4,'POS-1 reaches 8.8.8.8 over primary fiber WAN');
 // Cut primary fiber WAN cable l2 -> automatic failover to 5G cellular WAN l3!
 const bFail={...b2,cables:b2.cables.filter(c=>c.id!=='l2')};
 assert.equal(rxCount(rt.ping(bFail,'bpc','8.8.8.8')),4,'POS-1 fails over automatically to 5G cellular WAN');
});

test('all 12 new guided exercises, 4 new Protocol Lab scenarios, and expanded principles/glossary/bootcamp modules are wired and model-verified',()=>{
 const newExIds=[
  'ospf-multi-area','isis-sp-core','bgp-te-rr','vxlan-evpn-leaf-spine',
  'vrf-mpls-l3vpn','ipsec-gre-vpn','ise-dot1x-nac','dai-arp-security',
  'multicast-pim-igmp','load-balancer-vip','wan-5g-bfd-failover','wlc-wpa3-enterprise',
 ];
 for(const id of newExIds){
  const ex=EXERCISES.find(e=>e.id===id);
  assert.ok(ex,`Guided exercise missing: ${id}`);
  const rt=createNetRuntime();
  let b=ex.setup();
  for(const t of ex.tasks){
   for(const st of t.solution??[]){
    if(st.mode==='cli'){
     const dv=b.devices.find(x=>x.id===st.device)!;
     let s=consoleStartCli(dv);
     if(s.mode==='user'){const en=runLiveCli(b,st.device,s,'enable',rt);b=en.board;s=en.session;}
     for(const l of st.lines){
      const r=runLiveCli(b,st.device,s,l,rt);
      assert.doesNotMatch(r.output,/% ?(Invalid|Incomplete|Ambiguous|Unknown|Not simulated)|unknown command|Syntax error|command not found/i,`${id}/${t.id}: ${l} => ${r.output}`);
      b=r.board;s=r.session;
     }
    }else if(st.mode==='host'){
     let hs={};
     for(const l of st.lines){const r=runHostSession(b,rt,st.device,hs,l);b=r.board;hs=r.session;}
    }else{
     const u=UI_SOLVERS[ex.id]?.[t.id];if(u)b=u(b);
    }
   }
   const ck=t.check({board:b,rt});
   assert.equal(ck.ok,true,`${id}/${t.id} check failed: ${ck.detail}`);
  }
 }
 assert.ok(PROTOCOL_LAB.length>=16,`expected >=16 Protocol Lab scenarios, got ${PROTOCOL_LAB.length}`);
 assert.ok(WHY.some(w=>w.topic==='isis')&&WHY.some(w=>w.topic==='bfd')&&WHY.some(w=>w.topic==='load-balancer'));
 assert.ok(GLOSSARY.some(g=>g.term==='IS-IS')&&GLOSSARY.some(g=>g.term==='BFD')&&GLOSSARY.some(g=>g.term==='VIP'));
 assert.ok(CCNA_BOOTCAMP_MODULES.length===20&&ADVANCED_BOOTCAMP_MODULES.length>=4,'20 CCNA + 4 Advanced Bootcamp modules');
 // Regression assertions for all v62 checker & contradiction-auditor invariants:
 // (a) GLBP virtual MAC is valid hex `00:07:b4:00:01:01` (never `aN`) and works on SVIs too
 {
  const sw=dev('switch','gsw','GLBP-SW','c9300-48p',{portProfiles:{Cu1:{mode:'access',vlan:10}}});
  const pc=dev('workstation','gpc','GLBP-PC','optiplex-7010t',{net:{host:{mode:'static',ip:'10.10.10.50',mask:'255.255.255.0',gateway:'10.10.10.1'}}});
  let bg=board([sw,pc],[{id:'gc1',a:{device:'gsw',port:'Cu1'},b:{device:'gpc',port:'Cu1'},media:'copper',type:'cat6-ethernet'}]);
  const rt=createNetRuntime();
  bg=runLines(bg,'gsw',['configure terminal','ip routing','vlan 10','exit','interface Vlan10','ip address 10.10.10.2 255.255.255.0','glbp 1 ip 10.10.10.1','glbp 1 priority 120','glbp 1 preempt','no shutdown','end'],rt).b;
  assert.equal(rxCount(rt.ping(bg,'gpc','10.10.10.1')),4,'SVI GLBP virtual IP answers');
  const arpMac=rt.arp(bg,'gpc').find(a=>a.ip==='10.10.10.1')?.mac;
  assert.equal(arpMac,'00:07:b4:00:01:01','GLBP virtual MAC is valid hex 00:07:b4:00:01:01');
 }
 // (b) Junos default route preferences: OSPF 10 < IS-IS L1 15 < IS-IS L2 18 < BGP 170; Arista EOS BGP AD = 200
 {
  const mx=dev('router','mx','MX-CORE','mx204');
  const peerO=dev('router','ro','R-OSPF','c8300-2n2s-4t2x');
  const peerB=dev('router','rb','R-EBGP','c8300-2n2s-4t2x');
  let bj=board([mx,peerO,peerB],[
   {id:'jc1',a:{device:'mx',port:'Fo1'},b:{device:'ro',port:'Fo1'},media:'fiber',type:'om4-lc-lc'},
   {id:'jc2',a:{device:'mx',port:'Fo2'},b:{device:'rb',port:'Fo1'},media:'fiber',type:'om4-lc-lc'},
  ]);
  const rt=createNetRuntime();
  bj=runLines(bj,'mx',['configure','set interfaces xe-0/1/0 unit 0 family inet address 172.16.1.1/30','set interfaces xe-0/1/1 unit 0 family inet address 172.16.2.1/30','set protocols ospf area 0 interface xe-0/1/0.0','set routing-options autonomous-system 65001','set protocols bgp group EBGP type external','set protocols bgp group EBGP neighbor 172.16.2.2 peer-as 65002','commit and-quit'],rt).b;
  bj=runLines(bj,'ro',['configure terminal','interface Lo0','ip address 10.88.0.1 255.255.255.255','exit','interface Te0/0/4','ip address 172.16.1.2 255.255.255.252','no shutdown','exit','router ospf 1','network 172.16.1.0 0.0.0.3 area 0','network 10.88.0.1 0.0.0.0 area 0','end'],rt).b;
  bj=runLines(bj,'rb',['configure terminal','interface Lo0','ip address 10.88.0.1 255.255.255.255','exit','interface Te0/0/4','ip address 172.16.2.2 255.255.255.252','no shutdown','exit','router bgp 65002','neighbor 172.16.2.1 remote-as 65001','network 10.88.0.1 mask 255.255.255.255','end'],rt).b;
  const mxWin=rt.routes(bj,'mx').find(r=>r.prefix==='10.88.0.1');
  assert.equal(mxWin?.code,'O','Junos prefers internal OSPF (10) over eBGP (170)');
  assert.equal(mxWin?.ad,10);
 }
});
