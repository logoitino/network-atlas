/* Layer 2 features (v34): port security violation modes with static MACs, ACL-deny labelling, DHCP snooping (trust,
   bindings, rogue servers), DAI, IP Source Guard, VTP (sync and the higher-revision wipe), MST instances, root guard,
   BPDU guard / PortFast defaults, static MACs + aging, LACP system / port priority, SPAN. */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {blank,make,type Board,type Device} from '../src/board.ts';
import {createNetRuntime} from '../src/net/engine.ts';
import {buildCtx,stpStateOf} from '../src/net/topology.ts';
import {injectFault} from '../src/net/faults.ts';
import type {NetConfig,IfaceCfg} from '../src/net/types.ts';

const cab=(id:string,a:string,ap:string,z:string,zp:string,type='cat6-ethernet')=>({id,a:{device:a,port:ap},b:{device:z,port:zp},media:'copper',type} as never);
/* uplink cages carry seated SR optics (cages are empty until a transceiver is seated) */
const SW=(id:string,n:number,net:Partial<NetConfig>={},prof:Record<string,unknown>={}):Device=>({...make('switch',n),id,name:id.toUpperCase(),net:{...net},portProfiles:prof,optics:{Fo1:'SR',Fo2:'SR',Fo3:'SR',Fo4:'SR'}} as Device);
const RTR=(id:string,n:number,net:Partial<NetConfig>):Device=>({...make('router',n),id,name:id.toUpperCase(),modelKey:'c8300-2n2s-4t2x',net} as Device);
const PC=(id:string,n:number,net:Partial<NetConfig>={host:{mode:'dhcp'}}):Device=>({...make('workstation',n),id,name:id.toUpperCase(),net} as Device);
const ifc=(d:Device,p:string,x:Partial<IfaceCfg>)=>{d.net??={};d.net.ifaces??={};d.net.ifaces[p]={...(d.net.ifaces[p]??{}),...x};};
type RT=ReturnType<typeof createNetRuntime>&{portSecurity(b:Board,id:string):{port:string;violations:number;errDisabled:boolean;status:string;lastMac?:string}[];syslog(id:string):string[]};
/** PC — SW Cu1 ; router (DHCP server 10.0.0.0/24) — SW Cu2 */
function lan(sw:Partial<NetConfig>={}):Board{const b=blank();
 b.devices.push(SW('sw',0,sw),RTR('r',1,{ifaces:{Cu1:{ip:'10.0.0.1',mask:'255.255.255.0'}},dhcpPools:[{name:'P',network:'10.0.0.0',mask:'255.255.255.0',gateway:'10.0.0.1'}]}),PC('pc',2));
 b.cables.push(cab('a','pc','Cu1','sw','Cu1'),cab('b','r','Cu1','sw','Cu2'));return b;}
const rt=()=>createNetRuntime() as unknown as RT;

test('port security with a static secure MAC: shutdown counts the violation, err-disables, logs PSECURE; restrict counts + logs; protect drops silently',()=>{
 for(const mode of ['shutdown','restrict','protect'] as const){const b=lan();ifc(b.devices[0],'Cu1',{portSecurity:{max:1,violation:mode,macs:['0000.1111.2222']}});const r=rt();
  const x=r.dhcpRenew(b,'pc');assert.equal(x.result.ok,false);const s=r.portSecurity(b,'sw')[0];
  if(mode==='protect'){assert.equal(s.violations,0);assert.ok(!r.syslog('sw').some(l=>/PSECURE/.test(l)));continue;}
  assert.ok(s.violations>=1,`${mode}: ${JSON.stringify(s)}`);assert.ok(r.syslog('sw').some(l=>/PSECURE_VIOLATION/.test(l)));
  assert.equal(s.errDisabled,mode==='shutdown');assert.equal(s.status,mode==='shutdown'?'Secure-shutdown':'Secure-up');}
 const ok=lan();const mac=buildCtx(ok).ifs.get('pc')![0].mac;ifc(ok.devices[0],'Cu1',{portSecurity:{max:1,violation:'shutdown',macs:[mac.replace(/:/g,'').replace(/(....)(....)(....)/,'$1.$2.$3')]}});
 assert.equal(rt().dhcpRenew(ok,'pc').result.ok,true,'the PC is the static secure MAC (Cisco dotted notation)');});

test('an ACL deny is shown in Simulation as "destination unreachable — administratively prohibited (type 3 code 13)"',()=>{
 const b=lan();b.devices[2].net={host:{mode:'static',ip:'10.0.0.20',mask:'255.255.255.0',gateway:'10.0.0.1'}};const r0=b.devices[1];
 r0.net!.acls={'101':{type:'extended',rules:[{seq:10,action:'deny',proto:'icmp',src:'any',dst:'any'}]}};r0.net!.ifaces!.Cu1.aclIn='101';r0.net!.loopbacks={'0':{ip:'1.1.1.1',mask:'255.255.255.255'}};
 const p=createNetRuntime().ping(b,'pc','1.1.1.1',{count:1});assert.equal(p.replies![0].type,'admin-prohibited');
 assert.ok(p.events.some(e=>/administratively prohibited \(type 3 code 13\)/.test(e.summary)),p.events.map(e=>e.summary).join('\n'));assert.ok(!p.events.some(e=>/port unreachable/.test(e.summary)));});

test('DHCP snooping: a server behind an untrusted port is blocked; trusting the uplink fixes it and the binding table fills; a rogue server is stopped',()=>{
 const b=lan({dhcpSnooping:{enabled:true,vlans:[1]}});const x=rt().dhcpRenew(b,'pc');assert.equal(x.result.ok,false);assert.match(x.result.output.join(' '),/DHCP snooping/);
 ifc(b.devices[0],'Cu2',{dhcpTrust:true});const r=rt();const y=r.dhcpRenew(b,'pc');assert.equal(y.result.ok,true);
 const bind=r.snoopBindings!(y.board,'sw');assert.equal(bind.length,1);assert.equal(bind[0].ip,y.board.devices.find(d=>d.id==='pc')!.net!.lease!.ip);assert.equal(bind[0].iface,'Gi1/0/1');
 // rogue DHCP server on another untrusted access port: its OFFER is dropped, the client still gets the real lease
 const rg=lan({dhcpSnooping:{enabled:true,vlans:[1]}});ifc(rg.devices[0],'Cu2',{dhcpTrust:true});rg.devices.push(PC('rogue',3,{host:{mode:'static',ip:'10.0.0.66',mask:'255.255.255.0'}}));rg.cables.push(cab('c','rogue','Cu1','sw','Cu3'));
 const rb=injectFault(rg,'rogue-dhcp',{device:'rogue'});const z=rt().dhcpRenew(rb,'pc');assert.equal(z.result.ok,true,z.result.output.join(' '));assert.match(z.board.devices.find(d=>d.id==='pc')!.net!.lease!.ip,/^10\.0\.0\./);
 const nos=injectFault(lan(),'rogue-dhcp',{device:'r'});void nos;});

test('DAI drops ARP without a binding (static host) but passes a DHCP host; IP Source Guard drops spoofed sources',()=>{
 const sw:Partial<NetConfig>={dhcpSnooping:{enabled:true,vlans:[1]},arpInspection:{vlans:[1]}};
 const st=lan(sw);ifc(st.devices[0],'Cu2',{dhcpTrust:true,arpTrust:true});st.devices[2].net={host:{mode:'static',ip:'10.0.0.20',mask:'255.255.255.0',gateway:'10.0.0.1'}};
 const r=rt();assert.ok(!r.ping(st,'pc','10.0.0.1',{count:2}).ok,'static host: ARP has no binding');assert.ok(r.syslog('sw').some(l=>/SW_DAI-4-DHCP_SNOOPING_DENY/.test(l)));
 const dh=lan(sw);ifc(dh.devices[0],'Cu2',{dhcpTrust:true,arpTrust:true});const r2=rt();const l=r2.dhcpRenew(dh,'pc');assert.ok(l.result.ok);assert.ok(r2.ping(l.board,'pc','10.0.0.1',{count:3}).ok,'bound host passes DAI');
 const sg=lan({dhcpSnooping:{enabled:true,vlans:[1]}});ifc(sg.devices[0],'Cu2',{dhcpTrust:true});ifc(sg.devices[0],'Cu1',{ipVerifySource:true});sg.devices[2].net={host:{mode:'static',ip:'10.0.0.20',mask:'255.255.255.0',gateway:'10.0.0.1'}};
 const p=createNetRuntime().ping(sg,'pc','10.0.0.1',{count:2});assert.ok(!p.ok);assert.ok(p.events.some(e=>/IP Source Guard/.test(e.reason??'')));});

test('VTP: the client learns the server\'s VLANs over the trunk; a switch with a higher revision wipes the domain (VLAN 10 hosts go dark)',()=>{
 const b=blank();const v=(mode:'server'|'client',rev:number,vlans:Record<string,string>)=>({vtp:{mode,domain:'LAB',revision:rev},vlans});
 b.devices.push(SW('s1',0,v('server',5,{'10':'USERS','20':'VOICE'}),{Fo1:{mode:'trunk',allowed:[1,10,20]}}),SW('s2',1,v('client',0,{}),{Fo1:{mode:'trunk',allowed:[1,10,20]},Cu1:{mode:'access',vlan:10}}),
  PC('p1',2,{host:{mode:'static',ip:'10.1.10.1',mask:'255.255.255.0'}}),PC('p2',3,{host:{mode:'static',ip:'10.1.10.2',mask:'255.255.255.0'}}));
 b.devices[0].portProfiles={...b.devices[0].portProfiles,Cu1:{mode:'access',vlan:10}} as never;
 b.cables.push(cab('t','s1','Fo1','s2','Fo1','om4-lc-lc'),cab('h1','p1','Cu1','s1','Cu1'),cab('h2','p2','Cu1','s2','Cu1'));(b.cables[0] as {media:string}).media='fiber';
 const r=createNetRuntime();const st=r.vtpStatus!(b,'s2');assert.equal(st.revision,5);assert.equal(st.vlans['10'],'USERS');assert.ok(r.ping(b,'p1','10.1.10.2',{count:3}).ok,'VLAN 10 spans both switches');
 b.devices[1].net!.vtp!.revision=9;b.devices[1].net!.vlans={'99':'OLD'}; /* a switch from the lab bench with a higher revision */
 const w=createNetRuntime();const s1=w.vtpStatus!(b,'s1');assert.equal(s1.revision,9);assert.equal(s1.updater,'S2');assert.equal(s1.vlans['10'],undefined,'server wiped');
 const p=w.ping(b,'p1','10.1.10.2',{count:2});assert.ok(!p.ok);assert.ok(p.events.some(e=>/not in S1's VLAN database/.test(e.reason??'')));});

/** S1 — S2 — S3 triangle */
function tri(net:[Partial<NetConfig>,Partial<NetConfig>,Partial<NetConfig>]):Board{const b=blank();const T={mode:'trunk',allowed:[1,10]};
 b.devices.push(SW('s1',0,net[0],{Fo1:T,Fo2:T}),SW('s2',1,net[1],{Fo1:T,Fo2:T}),SW('s3',2,net[2],{Fo1:T,Fo2:T}));
 for(const [id,a,ap,z,zp] of [['x','s1','Fo1','s2','Fo1'],['y','s2','Fo2','s3','Fo1'],['z','s3','Fo2','s1','Fo2']] as const)b.cables.push({...cab(id,a,ap,z,zp,'om4-lc-lc'),media:'fiber'} as never);
 return b;}
test('MST: instance 1 (VLAN 10) has its own root (priority 4096 on S2) while the IST (VLAN 1) keeps S1',()=>{
 const mst=(p:Record<string,number>)=>({stp:{mode:'mst' as const},mst:{name:'R1',revision:1,instances:{'1':[10]},priority:p}});
 const b=tri([mst({'0':4096}),mst({'1':4096}),mst({})]);const s=createNetRuntime().stp(b);assert.equal(s.rootBridge[1],'s1');assert.equal(s.rootBridge[10],'s2');});

test('root guard: a rogue switch with priority 0 on a guarded port is blocked root-inconsistent; the root stays put',()=>{
 const b=tri([{stp:{priority:4096}},{},{}]);b.devices.push(SW('rogue',3,{stp:{priority:0}},{Fo1:{mode:'trunk',allowed:[1,10]}}));b.cables.push({...cab('rg','rogue','Fo1','s3','Fo3','om4-lc-lc'),media:'fiber'} as never);
 b.devices[2].portProfiles={...b.devices[2].portProfiles,Fo3:{mode:'trunk',allowed:[1,10]}} as never;
 assert.equal(createNetRuntime().stp(b).rootBridge[1],'rogue','without root guard the rogue wins');
 ifc(b.devices[2],'Fo3',{guard:'root'});const s=createNetRuntime().stp(b);assert.equal(s.rootBridge[1],'s1');
 const st=stpStateOf(buildCtx(b),b.devices[2],'Fo3',1);assert.equal(st?.state,'blocking');assert.match(st?.reason??'',/ROOTGUARD_BLOCK/);});

test('BPDU guard default (with PortFast default) err-disables an access port that hears a switch; static MAC entries and LACP priorities',()=>{
 const b=blank();b.devices.push(SW('s1',0,{stpDefaults:{portfast:true,bpduguard:true}},{Cu1:{mode:'access',vlan:1}}),SW('s2',1,{},{Cu1:{mode:'access',vlan:1}}));b.cables.push(cab('a','s1','Cu1','s2','Cu1'));
 assert.ok(buildCtx(b).errDisabled.has('s1|Cu1'));
 const m=lan({staticMacs:[{mac:'0011.2233.4455',vlan:1,port:'Cu3'}]});const t=createNetRuntime().macTable(m,'sw');assert.ok(t.some(e=>e.type==='static'&&e.port==='Cu3'));
 // LACP: three members, max-bundle 2; the higher port-priority number on the deciding switch goes hot-standby
 const l=blank();const cg={channelGroup:{id:1,mode:'active' as const}};
 l.devices.push(SW('a',0,{ifaces:{Fo1:cg,Fo2:{...cg,lacpPortPriority:100},Fo3:cg},portChannels:{'1':{maxBundle:2} as never},lacpSystemPriority:100}),SW('z',1,{ifaces:{Fo1:cg,Fo2:cg,Fo3:cg}}));
 for(const p of ['Fo1','Fo2','Fo3'])l.cables.push({...cab('l'+p,'a',p,'z',p,'om4-lc-lc'),media:'fiber'} as never);
 const ch=buildCtx(l).channels.find(x=>x.dev==='a')!;assert.deepEqual(ch.members.filter(x=>x.state==='H').map(x=>x.port),['Fo3'],JSON.stringify(ch.members));});

test('SPAN: frames on the source port are copied to the analyser port, which carries no normal traffic',()=>{
 const b=lan({span:[{session:1,sources:[{port:'Cu1',dir:'both'}],dest:'Cu3'}]});b.devices.push(PC('sniff',3,{host:{mode:'static',ip:'10.0.0.99',mask:'255.255.255.0'}}));b.cables.push(cab('s','sniff','Cu1','sw','Cu3'));
 b.devices[2].net={host:{mode:'static',ip:'10.0.0.20',mask:'255.255.255.0',gateway:'10.0.0.1'}};
 const p=createNetRuntime().ping(b,'pc','10.0.0.1',{count:2});assert.ok(p.ok);assert.ok(p.events.some(e=>/SPAN session 1: copy of/.test(e.summary)&&e.nextDevice==='sniff'));
 assert.ok(!createNetRuntime().ping(b,'sniff','10.0.0.1',{count:2}).ok,'the destination port is not a normal switchport');});

test('VLAN database (one rule for engine, doctor and CLI): access assignment creates the VLAN; `no vlan N` makes its ports inactive (no forwarding, doctor error with a fix); recreating restores',async()=>{
 const {vlanDatabase}=await import('../src/net/topology.ts');const {diagnose}=await import('../src/net/doctor.ts');
 const b=blank();b.devices.push({...make('switch',0),id:'sw',name:'SW',portProfiles:{Cu1:{mode:'access',vlan:10},Cu2:{mode:'access',vlan:10}}} as Device,PC('a',1,{host:{mode:'static',ip:'10.0.10.1',mask:'255.255.255.0'}}),PC('z',2,{host:{mode:'static',ip:'10.0.10.2',mask:'255.255.255.0'}}));
 b.cables.push(cab('1','a','Cu1','sw','Cu1'),cab('2','z','Cu1','sw','Cu2'));
 const db=vlanDatabase(b.devices[0]);assert.deepEqual([...db.keys()],[1,10]);assert.deepEqual(db.get(10),{name:'VLAN0010',auto:true});
 assert.ok(createNetRuntime().ping(b,'a','10.0.10.2',{count:3}).ok,'auto-created VLAN 10 forwards');
 b.devices[0].net={vlansRemoved:[10]} as never;const p=createNetRuntime().ping(b,'a','10.0.10.2',{count:2});assert.equal(p.ok,false);assert.ok(p.events.some(e=>/VLAN 10 is not in SW's VLAN database \(deleted with no vlan\) — access port inactive/.test(e.reason??'')),p.events.map(e=>e.reason).join('|'));
 assert.ok(!vlanDatabase(b.devices[0]).has(10));const f=diagnose(b).findings.find(x=>x.id.startsWith('l2:vlan-db:sw:10'))!;assert.equal(f.severity,'error');
 const fixed=f.fix!.apply!(b);assert.ok(createNetRuntime().ping(fixed,'a','10.0.10.2',{count:3}).ok,'recreated');assert.equal(vlanDatabase(fixed.devices[0]).get(10)?.auto,false);});

test('ping result explainer: a loss caused only by ARP on a cold cache carries a note; a warm-cache ping has none',()=>{
 const b=blank();b.devices.push({...make('router',0),id:'r',name:'R1',modelKey:'c8300-2n2s-4t2x',net:{ifaces:{Cu1:{ip:'10.0.1.1',mask:'255.255.255.0'},Cu2:{ip:'10.0.2.1',mask:'255.255.255.0'}}}} as Device,
  PC('a',1,{host:{mode:'static',ip:'10.0.1.10',mask:'255.255.255.0',gateway:'10.0.1.1'}}),PC('z',2,{host:{mode:'static',ip:'10.0.2.10',mask:'255.255.255.0',gateway:'10.0.2.1'}}));
 b.cables.push(cab('1','a','Cu1','r','Cu1'),cab('2','z','Cu1','r','Cu2'));const rt=createNetRuntime();
 const p1=rt.ping(b,'a','10.0.2.10',{count:4});assert.ok(p1.ok);if(p1.replies!.some(x=>x.type!=='echo-reply'))assert.match(p1.note??'',/lost while R1 resolved the next hop's MAC address with ARP/);
 const p2=rt.ping(b,'a','10.0.2.10',{count:4});assert.ok(p2.replies!.every(x=>x.type==='echo-reply'));assert.equal(p2.note,undefined);});
