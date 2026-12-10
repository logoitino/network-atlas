/* v49 "truth" corrections, engine part (fact-check audit /tmp/atlas/truth/AUDIT-1.md) — each test names its AUDIT id. */
import test from 'node:test';import assert from 'node:assert/strict';
import {make,blank,type Board,type Device} from '../src/board.ts';
import {createNetRuntime} from '../src/net/engine.ts';
import {comparePaths,type BgpPath} from '../src/net/bgp.ts';
import {buildCtx} from '../src/net/topology.ts';
import {computeMcast} from '../src/net/mcast.ts';
import {hsrpState} from '../src/cli/ios.ts';
import {runLiveCli,consoleStartCli} from '../src/manage.ts';
import {newLab,rtr,host,ifc,nbr,patchNet,setDev,type Lab} from './net-v45-kit.ts';
import {place,cable} from './scenario-net-kit.ts';
import {bgpLab,l3vpn,nacLab,mlab} from './net-v45-labs.ts';
type Any=any; // eslint-disable-line @typescript-eslint/no-explicit-any

/* R1 and R2 share the 10.0.0.0/24 LAN through SW; PC uses the virtual gateway 10.0.0.1 */
function fhrpLab(o:{p1?:number;p2?:number;preempt1?:boolean;proto?:'hsrp'|'vrrp'}={}):Lab{const L=newLab();rtr(L,'R1');rtr(L,'R2');place(L,'switch','SW','c9300-48p' as never);host(L,'PC','10.0.0.10','10.0.0.1');
 cable(L,'r1','Cu1','sw','Cu1');cable(L,'r2','Cu1','sw','Cu2');cable(L,'pc','Cu1','sw','Cu3');
 const sb=(prio:number,pre?:boolean)=>({'1':{ip:'10.0.0.1',priority:prio,...(pre!==undefined?{preempt:pre}:{}),...(o.proto==='vrrp'?{proto:'vrrp'}:{})}});
 ifc(L,'r1','Cu1',{ip:'10.0.0.2',mask:'255.255.255.0',standby:sb(o.p1??110,o.preempt1)});ifc(L,'r2','Cu1',{ip:'10.0.0.3',mask:'255.255.255.0',standby:sb(o.p2??100)});return L;}
const shut=(b:Board,id:string,p:string):Board=>({...b,devices:b.devices.map(d=>d.id===id?{...d,disabled:[...d.disabled,p]}:d)});
const active=(rt:Any,b:Board)=>['r1','r2'].filter(id=>rt.fhrpActive(b,id).length>0);

test('A083 HSRP preempt is off by default: a recovered higher-priority router does not take the role back; with preempt it does; equal priority keeps the incumbent',()=>{
 {const L=fhrpLab();const rt=createNetRuntime();assert.deepEqual(active(rt,L.b),['r1'],'fresh start: highest priority');
  assert.deepEqual(active(rt,shut(L.b,'r1','Cu1')),['r2'],'R1 down: R2 takes over');
  assert.deepEqual(active(rt,L.b),['r2'],'R1 back (priority 110, no preempt): R2 stays active');
  const st=(id:string)=>hsrpState(L.b,L.b.devices.find(d=>d.id===id)!,rt)[0].state;assert.equal(st('r2'),'Active');assert.equal(st('r1'),'Standby');
  assert.ok(rt.ping(L.b,'pc','10.0.0.1',{count:2}).ok,'the gateway still answers (from R2)');}
 {const L=fhrpLab({preempt1:true});const rt=createNetRuntime();active(rt,L.b);active(rt,shut(L.b,'r1','Cu1'));assert.deepEqual(active(rt,L.b),['r1'],'standby 1 preempt: R1 takes the role back');}
 {const L=fhrpLab({p1:100,p2:100,preempt1:true});const rt=createNetRuntime();assert.deepEqual(active(rt,L.b),['r2'],'equal priority at a simultaneous start: highest IP (R2 .3)');
  active(rt,shut(L.b,'r2','Cu1'));assert.deepEqual(active(rt,L.b),['r1'],'equal priority: the incumbent (R1) keeps the role even with preempt');}
 {const L=fhrpLab();assert.deepEqual(buildCtx(L.b).ifs.get('r1')!.filter(i=>i.vip).map(i=>i.ip),['10.0.0.1'],'no runtime history (what-if builds): priority decides');}
});
test('A083 VRRP preempts by default (RFC 5798): the recovered higher-priority router becomes master again',()=>{
 const L=fhrpLab({proto:'vrrp'});const rt=createNetRuntime();active(rt,L.b);assert.deepEqual(active(rt,shut(L.b,'r1','Cu1')),['r2']);assert.deepEqual(active(rt,L.b),['r1']);
 const M=fhrpLab({proto:'vrrp',preempt1:false});const rt2=createNetRuntime();active(rt2,M.b);active(rt2,shut(M.b,'r1','Cu1'));assert.deepEqual(active(rt2,M.b),['r2'],'no vrrp preempt: R2 stays master');});

test('A096 NVUE VRR and A097 AOS-CX active-gateway are active-active: both peers own the virtual IP (no priority, no election)',()=>{
 for(const proto of ['varp'] as const){const L=fhrpLab();for(const id of ['r1','r2'])setDev(L,id,d=>{(d.net!.ifaces!['Cu1'] as Any).standby={'10':{ip:'10.0.0.1',proto,mac:'00:00:5e:00:01:01'}};});
  const c=buildCtx(L.b);for(const id of ['r1','r2']){const v=c.ifs.get(id)!.find(i=>i.vip);assert.ok(v,`${id} answers for the VIP`);assert.equal(v!.mac,'00:00:5e:00:01:01');}}
 // NVUE: `ip vrr address` → active-active entry (no priority / preempt)
 const d:Device={...make('switch',0),id:'d',name:'LEAF1',modelKey:'sn5600',net:{setupDone:true}} as Any;let b:Board={...blank(),devices:[d]};let s:Any=consoleStartCli(d);
 for(const l of ['nv set bridge domain br_default vlan 10','nv set interface vlan10 ip address 10.10.10.2/24','nv set interface vlan10 ip vrr address 10.10.10.1/24','nv set interface vlan10 ip vrr mac-address 00:00:5e:00:01:01','nv set interface vlan10 ip vrr state up','nv config apply']){const r=runLiveCli(b,'d',s,l);b=r.board;s=r.session;}
 const sb=(b.devices[0].net?.svis?.['10'] as Any)?.standby?.['10'];assert.equal(sb?.proto,'varp',JSON.stringify(b.devices[0].net?.svis));assert.equal(sb.priority,undefined);assert.equal(sb.preempt,undefined);assert.equal(sb.mac,'00:00:5e:00:01:01');
});

const P=(o:Partial<BgpPath>):BgpPath=>({prefix:'203.0.113.0',mask:'255.255.255.0',nextHop:'192.0.2.1',asPath:[200],origin:'i',med:0,localPref:100,weight:0,communities:[],local:false,ibgp:false,routerId:'9.9.9.9',igpMetric:0,valid:true,best:false,multipath:false,from:'192.0.2.1',...o} as BgpPath);
test('A010 between two eBGP paths the oldest wins (step 10) unless `bgp bestpath compare-routerid`; A014 steps numbered as Cisco (10 oldest, 11 router-id, 12 cluster list, 13 neighbor)',()=>{
 const old=P({routerId:'9.9.9.9',age:5000,from:'192.0.2.1'}),young=P({routerId:'1.1.1.1',age:60,from:'198.51.100.1'});
 const r=comparePaths(old,young);assert.ok(r.cmp<0,'the older path wins although its router-id is higher');assert.match(r.step,/oldest eBGP path.*\(step 10\)/);
 const k=comparePaths(old,young,false,true);assert.ok(k.cmp>0,'compare-routerid: the lower router-id wins');assert.match(k.step,/router-id 1\.1\.1\.1 \(step 11\)/);
 assert.match(comparePaths(P({ibgp:true,routerId:'1.1.1.2'}),P({ibgp:true,routerId:'1.1.1.3'})).step,/\(step 11\)/,'iBGP paths skip the age step');
 assert.match(comparePaths(P({ibgp:true,routerId:'1.1.1.2',originator:'1.1.1.9',clusterList:['1.1.1.1']}),P({ibgp:true,routerId:'1.1.1.3',originator:'1.1.1.9'})).step,/shorter cluster list \(step 12\)/);
 assert.match(comparePaths(P({ibgp:true,from:'10.0.0.1'}),P({ibgp:true,from:'10.0.0.2'})).step,/lower neighbor address 10\.0\.0\.1 \(step 13\)/);
 // the engine: R2's two equal external paths (ISP-A and ISP-B on one router) are ordered by age; compare-routerid switches it
 const L=bgpLab();rtrPeerB(L);const rt=createNetRuntime();const best=()=>rt.bgpTable!(L.b,'r2').find(x=>x.prefix==='203.0.113.0')!.paths.find(p=>p.best)!;
 /* the ISP-B session (198.51.103.1) came up first in this lab: it wins although ISP-A has the lower router-id */
 assert.equal(best().from,'198.51.103.1');assert.match(best().reason,/oldest eBGP path.*\(step 10\)/);
 setDev(L,'r2',d=>{(d.net as Any).bgp.compareRouterId=true;});assert.equal(best().from,'192.0.2.1');assert.match(best().reason,/router-id 9\.9\.9\.1 \(step 11\)/);
});
/* give R2 a second eBGP session to ISP-B (same AS-path length, other AS → MED not compared) */
function rtrPeerB(L:Lab){cable(L,'isp-b','Cu2','r2','Cu4');ifc(L,'isp-b','Cu2',{ip:'198.51.103.1',mask:'255.255.255.252'});ifc(L,'r2','Cu4',{ip:'198.51.103.2',mask:'255.255.255.252'});
 setDev(L,'r2',d=>{(d.net as Any).bgp.neighbors.push({ip:'198.51.103.1',remoteAs:300});});setDev(L,'isp-b',d=>{(d.net as Any).bgp.neighbors.push({ip:'198.51.103.2',remoteAs:100});});}

test('A020 next-hop-self on a route reflector rewrites eBGP-learned routes only; reflected iBGP routes keep their next hop unless `next-hop-self all`',()=>{
 const L=bgpLab({rr:true,nhs:true});nbr(L,'r1','1.1.1.3',{nextHopSelf:true});const rt=createNetRuntime();
 const via=()=>rt.bgpTable!(L.b,'r3').find(x=>x.prefix==='203.0.113.0')!.paths.find(p=>p.from==='1.1.1.1')!;
 assert.equal(via().nextHop,'1.1.1.2','reflected from R2: the next hop stays R2 (R1 next-hop-self does not apply)');
 nbr(L,'r1','1.1.1.3',{nextHopSelfAll:true});assert.equal(via().nextHop,'1.1.1.1','next-hop-self all: R1 rewrites it');});

test('A057 wrong RADIUS secret: 802.1X/EAP is silently discarded (server dead → critical VLAN) but MAB gets Access-Reject (port unauthorized, not critical)',()=>{
 const L=nacLab({key:'wrong'});setDev(L,'sw',d=>{(d.net!.ifaces!['Cu1'] as Any).auth.criticalVlan=999;(d.net!.ifaces!['Cu3'] as Any).auth.criticalVlan=999;});const s=L.rt.authSessions!(L.b,'sw');
 const eap=s.find(x=>x.port==='Cu1')!,mab=s.find(x=>x.port==='Cu3')!;
 assert.equal(eap.status,'critical');assert.equal(eap.vlan,999);assert.match(eap.reason,/silently discards the EAP request/);
 assert.equal(mab.method,'mab');assert.equal(mab.status,'unauthorized');assert.match(mab.reason,/Access-Reject .*shared secret mismatch/);assert.equal(mab.cause,'radius-key');});

test('A055 the auth-fail VLAN applies after the retries (`authentication event retry`, default 3)',()=>{
 const L=nacLab();const s=(b:Board)=>L.rt.authSessions!(b,'sw').find(x=>x.port==='Cu2')!;
 const a=s(L.b);assert.equal(a.status,'auth-fail');assert.equal(a.vlan,99);assert.equal(a.attempts,3);assert.match(a.reason,/3 failed attempts \(authentication event retry 3\), then the auth-fail VLAN 99/);
 setDev(L,'sw',d=>{(d.net!.ifaces!['Cu2'] as Any).auth.failRetry=1;});assert.equal(s(L.b).attempts,1);
 const sw=L.b.devices.find(d=>d.id==='sw')!;let cs:Any=consoleStartCli(sw);let b=L.b;for(const l of ['enable','configure terminal','interface GigabitEthernet1/0/2','authentication event fail retry 2 action authorize vlan 99','end']){const r=runLiveCli(b,'sw',cs,l,L.rt);b=r.board;cs=r.session;}
 assert.equal((b.devices.find(d=>d.id==='sw')!.net!.ifaces!['Cu2'] as Any).auth.failRetry,2);assert.equal(s(b).attempts,2);});

test('A067 PIM DR: the larger `ip pim dr-priority` wins before the highest address',()=>{
 const L=mlab();const st=()=>computeMcast(buildCtx(L.b),new Map());const drs=()=>[...st().pimNbrs].flatMap(([dev,l])=>l.filter(x=>x.dr).map(x=>`${dev}:${x.iface}>${x.neighbor}`));
 const before=drs();assert.ok(before.length>0,'the lab has PIM segments');
 // raise the priority of the side that lost on one segment: it becomes DR there
 const [dev,rest]=before[0].split(':');const ifn=rest.split('>')[0];const loser=L.b.devices.find(d=>d.id===dev)!;const port=Object.keys(loser.net?.ifaces??{}).find(p=>new RegExp(`${p}$`).test(ifn)||ifn.endsWith(p.replace(/^Cu/,'')))??Object.keys(loser.net!.ifaces!)[0];
 setDev(L,dev,d=>{(d.net!.ifaces![port] as Any).pimDrPriority=100;});const after=drs();assert.notDeepEqual(after,before,'a higher DR priority changes the DR');
 assert.ok(!after.some(x=>x.startsWith(`${dev}:${ifn}>`)),`${dev} no longer lists a neighbor as DR on ${ifn}: it is the DR itself`);});

test('A045 VPN labels are allocated per prefix by default; `mpls label mode all-vrfs protocol all-afs per-vrf` gives one label per VRF',()=>{
 const L=l3vpn({wan:true});const rows=L.rt.vpnv4Table!(L.b,'pe1').filter(x=>x.local&&x.rd==='100:11');assert.ok(rows.length>=2);assert.equal(new Set(rows.map(r=>r.label)).size,rows.length,'one label per prefix');
 assert.ok(L.rt.ping(L.b,'ce1','10.2.2.1').ok,'the data plane still crosses the core');
 patchNet(L,'pe1',n=>{(n as Any).mplsLabelPerVrf=true;});const r2=L.rt.vpnv4Table!(L.b,'pe1').filter(x=>x.local&&x.rd==='100:11');assert.equal(new Set(r2.map(r=>r.label)).size,1,'per-vrf: one label for the VRF');
 assert.ok(L.rt.ping(L.b,'ce2','10.1.1.1').ok);});

test('A021 eBGP next hop = the session\'s local address (RFC 4271 default; third-party next hops are not modelled — labelled a simplification)',()=>{
 const L=bgpLab();const p=L.rt.bgpTable!(L.b,'r2').find(x=>x.prefix==='203.0.113.0')!.paths.find(x=>x.from==='192.0.2.1')!;assert.equal(p.nextHop,'192.0.2.1');});

test('A372 an optic runs only at its own rates: a named 25GBASE-SR module never links at 1 Gb/s (link down, no "a-1G"); the generic SR placeholder still steps down',async()=>{
 const {portStat}=await import('../src/portTelemetry.ts');const {opticRates}=await import('../src/net/optlink.ts');const {buildCtx:bc}=await import('../src/net/topology.ts');
 assert.deepEqual(opticRates('SR',25000,'SFP-25G-SR-S'),[25000,10000],'25GBASE-SR SFP28: 25G (dual-rate 10G), never 1G');assert.equal(opticRates('SR',25000),undefined,'generic SR: whichever 1G/10G/25G module fits');
 const L=newLab();place(L,'firewall','FW','fpr-1140' as never);place(L,'switch','CORE','c9500-48y4c' as never);cable(L,'fw','Fo1','core','Cu1');
 const core=()=>L.b.devices.find(d=>d.id==='core')!;assert.equal(portStat(L.b,core(),'Cu1').speed,1000,'generic optic: steps down to the 1G far end');
 setDev(L,'core',d=>{(d as Any).opticPn={...((d as Any).opticPn??{}),Cu1:'SFP-25G-SR-S'};});
 const st=portStat(L.b,core(),'Cu1');assert.notEqual(st.state,'up','a 25GBASE-SR module cannot meet a 1 Gb/s far end');
 const l=bc(L.b).links.find(x=>x.a.dev.id==='core'||x.b.dev.id==='core')!;assert.equal(l.up,false);assert.match(l.reason,/cannot run at 1 Gb\/s/);});

test('A372 (reopened) the generic SR optic names the standard it runs: stepped down to 1 Gb/s an Arista port prints 1000BASE-SX (Type), never 25GBASE-SR; Flags / Encapsulation header lines up with the rows',async()=>{
 const {typeCol}=await import('../src/cli/show.ts');const {dualIspCampusLab}=await import('../src/labs.ts');const {createNetRuntime:mk}=await import('../src/net/engine.ts');
 const L=newLab();place(L,'firewall','FW','fpr-1140' as never);place(L,'switch','DSW','arista-7280sr3-48yc8' as never);cable(L,'fw','Fo1','dsw','Fo1');
 setDev(L,'dsw',d=>{(d as Any).optics={...((d as Any).optics??{}),Fo1:'SR'};});const sw=L.b.devices.find(d=>d.id==='dsw')!;const rt=mk();
 let s:Any=consoleStartCli(sw);s=runLiveCli(L.b,'dsw',s,'enable',rt).session;const out=runLiveCli(L.b,'dsw',s,'show interfaces status',rt).output.split('\n');
 const row=out.find(l=>/^Et1\s/.test(l))!;assert.match(row,/connected .* 1G\s+1000BASE-SX/,row);assert.doesNotMatch(out.join('\n'),/25GBASE-SR/);
 const {setCliBoard}=await import('../src/cli/common.ts').catch(()=>({setCliBoard:undefined as never}));void setCliBoard;
 // the IOS-layout table (show.ts) used by other paths agrees
 assert.equal(typeCol(sw,'Fo1').includes('25G'),false,typeCol(sw,'Fo1'));
 // header columns line up with the rows on the lab's Arista distribution switch
 const B=dualIspCampusLab('arista');const D=B.devices.find(d=>d.name==='D-SW1')!;let t:Any=consoleStartCli(D);t=runLiveCli(B,D.id,t,'enable',rt).session;const o=runLiveCli(B,D.id,t,'show interfaces status',rt).output.split('\n');
 const hd=o.find(l=>/^Port\s+Name/.test(l))!,r1=o.find(l=>/^Et1\s/.test(l))!;for(const col of ['Name','Status','Vlan','Duplex','Speed','Type']){const i=hd.indexOf(col);assert.ok(i>0&&r1[i-1]===' '&&r1[i]!==' ',`${col} column at ${i}: "${r1}"`);}
 assert.ok(hd.includes('Flags')&&hd.includes('Encapsulation'));});

test('v49 QA P1-1 (A057): campus 802.1X lab, wrong RADIUS key — 802.1X ports go critical, MAB ports (phone, printer) get Access-Reject: method mab, unauthorized (not the guest/auth-fail VLAN), %MAB-5-FAIL',async()=>{
 const {planScenario}=await import('../src/planner/index.ts');const {createNetRuntime:mk}=await import('../src/net/engine.ts');const {runLiveCli:run,consoleStartCli:start}=await import('../src/manage.ts');const {labEnableSecret}=await import('../src/cli/intents.ts');
 let b=planScenario('dot1x-nac').board;const rt=mk() as Any;const d=b.devices.find(x=>x.name==='ACC-1')!;rt.events(b);const n0=rt.syslog(d.id).length;
 let s:Any=start(d);for(const l of ['enable',labEnableSecret(d)??'','configure terminal','radius server RADIUS-1','key WrongKey1','end']){const r=run(b,d.id,s,l,rt);b=r.board;s=r.session;}
 const ss=rt.authSessions(b,d.id) as Any[];const by=(p:string)=>ss.find(x=>x.port===p);
 for(const p of ['Cu2','Cu3']){assert.equal(by(p).method,'dot1x');assert.equal(by(p).status,'critical');}
 for(const p of ['Cu4','Cu5']){assert.equal(by(p).method,'mab',p);assert.equal(by(p).status,'unauthorized',p);assert.equal(by(p).vlan,undefined,`${p}: no guest / auth-fail VLAN`);assert.match(by(p).reason,/Access-Reject/);}
 rt.events(b);const log=rt.syslog(d.id).slice(n0).join('\n');assert.match(log,/%MAB-5-FAIL: Authentication failed for client \(\S+\) on Interface Gi1\/0\/4/);assert.doesNotMatch(log,/%DOT1X-5-FAIL: [^\n]*Gi1\/0\/[45]/);
 const o=run(b,d.id,s,'show authentication sessions',rt).output;assert.match(o,/Gi1\/0\/4\s+\S+\s+mab\s+DATA\s+Unauth/);assert.match(o,/Gi1\/0\/5\s+\S+\s+mab\s+DATA\s+Unauth/);});

test('v49 QA P1-2 (A067): `ip pim dr-priority 200` shows in show ip pim interface (DR Prior, Nbr Count, elected DR) and in the neighbor\'s show ip pim neighbor',async()=>{
 const {planScenario}=await import('../src/planner/index.ts');const {createNetRuntime:mk}=await import('../src/net/engine.ts');const {runLiveCli:run,consoleStartCli:start}=await import('../src/manage.ts');const {labEnableSecret}=await import('../src/cli/intents.ts');
 let b=planScenario('multicast-video').board;const rt=mk() as Any;const r2=b.devices.find(x=>x.name==='R2')!;const sh=(dev:Any,cmd:string)=>{let s:Any=start(dev);s=run(b,dev.id,s,'enable',rt).session;const sec=labEnableSecret(dev);if(sec)s=run(b,dev.id,s,sec,rt).session;return run(b,dev.id,s,cmd,rt).output;};
 const row0=sh(r2,'show ip pim interface').split('\n').find(l=>/Gi0\/0\/0\s/.test(l))!;assert.ok(row0,sh(r2,'show ip pim interface'));const nbr=Number(row0.split(/\s+/)[3]);assert.ok(nbr>=1,`Nbr Count ${nbr}: ${row0}`);
 let s:Any=start(r2);for(const l of ['enable',labEnableSecret(r2)??'','configure terminal','interface Gi0/0/0','ip pim dr-priority 200','end']){const r=run(b,r2.id,s,l,rt);b=r.board;s=r.session;}
 const R2=b.devices.find(x=>x.id===r2.id)!;const row=sh(R2,'show ip pim interface').split('\n').find(l=>/Gi0\/0\/0\s/.test(l))!;const cols=row.trim().split(/\s+/);
 assert.equal(cols[5],'200','DR Prior');assert.equal(cols[6],cols[0],'R2 is now the DR on that LAN (its own address)');
 const peerIp=(rt.pimNeighbors(b,r2.id) as Any[]).find(x=>/0\/0\/0$/.test(x.iface))!.neighbor;const peer=b.devices.find(x=>Object.values(x.net?.ifaces??{}).some((f:Any)=>f.ip===peerIp))!;
 assert.match(sh(peer,'show ip pim neighbor'),new RegExp(`${cols[0].replace(/\./g,'\\.')}\\s+\\S+\\s+\\S+ v2\\s+200 / DR`));});

test('A395: on the egress PE a per-prefix VPN label of a CE-learned prefix is "No Label" to the CE interface / next hop, a connected VRF prefix is "Aggregate"; the data plane still crosses',()=>{
 const L=l3vpn({wan:true});const lf=L.rt.lfib!(L.b,'pe2') as Any[];const vpn=lf.filter(x=>x.vrf==='A');
 const ce=vpn.find(x=>x.prefix==='10.2.2.0');assert.ok(ce,JSON.stringify(vpn));assert.equal(ce.outLabel,'untagged');assert.ok(ce.iface&&ce.nextHop==='172.16.2.2',JSON.stringify(ce));
 const con=vpn.find(x=>x.prefix==='172.16.2.0');assert.ok(con,JSON.stringify(vpn));assert.equal(con.outLabel,'aggregate');assert.equal(con.iface,undefined);
 assert.ok(L.rt.ping(L.b,'ce1','10.2.2.1').ok);});
