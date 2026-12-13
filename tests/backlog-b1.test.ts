/* Backlog batch B1, firewalls (docs/PLAN-backlog-12-13.md; found by the checker on 2026-12-13, all reproduced at a9c9a91):
   a PAN-OS commit on a firewall whose state came from Apply or the planner must keep that state (DHCP pools, OSPF, admins, the
   guest / camera isolation), the build plan's PAN-OS lines must commit and store what Apply stores, a FortiOS edit must keep the
   DHCP range, and FortiOS `get router info bgp summary` counts AS paths, not neighbours. */
import test from 'node:test';import assert from 'node:assert/strict';
import {type Board,type Device} from '../src/board.ts';
import {planNetwork} from '../src/planner/index.ts';
import {planScenario} from '../src/planner/scenarios/build.ts';
import {defaultRequest} from '../src/planner/types.ts';
import {buildPlan} from '../src/net/build.ts';
import {createNetRuntime} from '../src/net/engine.ts';
import {runLiveCli,consoleStartCli,initialCli} from '../src/manage.ts';
import {recover} from '../src/cli/guidance.ts';
import {flavorOf,ip2n,n2ip} from '../src/cli/common.ts';
import type {DhcpPool} from '../src/net/types.ts';
import {dev,board,link,cli,newRt} from './enterprise-kit.ts';
type Any=any; // eslint-disable-line @typescript-eslint/no-explicit-any
type Rt=ReturnType<typeof createNetRuntime>;
const tier=(t:string,v:string,u=false)=>planNetwork({...defaultRequest(t as never),vendor:v} as never,u?{unconfigured:true}:undefined).board;
/** the same board with every firewall a Palo Alto PA-3220 (no planner tier draws one below enterprise / high redundancy) */
const pa=(b:Board):Board=>({...b,devices:b.devices.map(d=>d.kind==='firewall'?{...d,modelKey:'pa-3220' as never}:d)});
function applyAll(b:Board){for(let i=0;i<400;i++){const st=buildPlan(b).steps.find(s=>!s.done&&s.apply);if(!st)break;b=st.apply!(b);}return b;}
function renewAll(b:Board,rt:Rt){let ok=0,n=0;for(const d of b.devices)if(d.net?.host?.mode==='dhcp'){n++;const r=rt.dhcpRenew(b,d.id);if(r.result.ok)ok++;b=r.board;}return {b,ok,n};}
/** one console session on a device; returns the board and every output */
function sess(b:Board,id:string,rt:Rt,lines:string[]){let s:Any=consoleStartCli(b.devices.find(d=>d.id===id)!);const out:string[]=[];for(const l of lines){let r=runLiveCli(b,id,s,l,rt);b=r.board;s=r.session;if(/Password:\s*$/.test(r.output)){r=runLiveCli(b,id,s,'Ch@ngeMe-Lab1',rt);b=r.board;s=r.session;}out.push(r.output);}return {b,out};}
const REFUSED=/Validation Error|Commit failed|Invalid syntax|Unknown command|not a valid|command parse error|Command fail/;
/** first address a pool leases: not the network, broadcast, gateway or an excluded address ('A-B', 'A B' or 'A'), inside its range if it has one */
function firstLease(p:DhcpPool){const ex=(ip:string)=>(p.excluded??[]).some(e=>{const [a,z]=e.trim().split(/\s*-\s*|\s+/);return z?ip2n(ip)>=ip2n(a)&&ip2n(ip)<=ip2n(z):ip===a;});
 const lo=p.range?ip2n(p.range.start):ip2n(p.network)+1,hi=p.range?ip2n(p.range.end):ip2n(p.network)+2**(32-p.mask.split('.').reduce((a,o)=>a+(+o).toString(2).replace(/0/g,'').length,0))-2;
 for(let x=lo;x<=hi;x++){const ip=n2ip(x);if(ip!==p.gateway&&!ex(ip))return ip;}return undefined;}
const poolView=(d:Device)=>(d.net?.dhcpPools??[]).map(p=>({network:p.network,mask:p.mask,gateway:p.gateway,dns:p.dns,first:firstLease(p)})).sort((a,b)=>ip2n(a.network)-ip2n(b.network));
/** who reaches what, both directions (checker round 1): one host per subnet (up to 10, firewalls / routers / switches left out) pings every other
    one, the internet and its own gateway; a typed commit or typed build must give exactly the matrix Apply gives */
function matrix(b:Board,rt:Rt){const H:{d:Device;ip:string;gw?:string}[]=[];const seen=new Set<string>();for(const d of b.devices){if(['switch','router','firewall'].includes(d.kind))continue;const a=rt.hostAddress(b,d.id);if(!a?.ip)continue;const k=a.ip.split('.').slice(0,3).join('.');if(seen.has(k))continue;seen.add(k);H.push({d,ip:a.ip,gw:(a as Any).gateway});}
 const res:Record<string,string>={};for(const h of H.slice(0,10)){for(const [n,ip] of [...H.slice(0,10).filter(x=>x!==h).map(x=>[x.d.name,x.ip]),['internet','8.8.8.8'],...(h.gw?[['gw',h.gw]]:[])])res[`${h.d.name}→${n}`]=rt.ping(b,h.d.id,ip,{count:2}).ok?'reaches':'refused';}return res;}

/* ---- 1 · an Apply-built (or planner-built) PAN-OS firewall keeps its DHCP pools through a typed commit ---- */
test('B1-1: a PAN-OS commit after Apply keeps the DHCP pools (same networks, gateway, DNS and first lease .21), so every host still renews',()=>{
 for(const [lab,mk] of [['small-business/PA-3220 (Apply)',()=>applyAll(pa(tier('small-business','cisco',true)))],['small-office/PA-3220 (planner)',()=>pa(planScenario('small-office' as never,{vendor:'cisco'} as never).board)]] as [string,()=>Board][]){
  let b=mk();const rt=createNetRuntime();const fw=b.devices.find(d=>flavorOf(d)==='panos')!;const want=poolView(fw);assert.ok(want.length>=4,`${lab}: pools to keep`);assert.ok(want.every(p=>/\.21$/.test(p.first??'')),`${lab}: ${JSON.stringify(want)}`);
  const r0=renewAll(b,rt);b=r0.b;assert.equal(r0.ok,r0.n,`${lab}: every host leases before`);
  for(const k of [1,2]){const s=sess(b,fw.id,rt,['configure','commit','exit']);b=s.b;assert.match(s.out[1],/Configuration committed successfully/,`${lab} commit ${k}: ${s.out[1]}`);
   assert.deepEqual(poolView(b.devices.find(d=>d.id===fw.id)!),want,`${lab}: the pools after commit ${k}`);const r=renewAll(b,rt);b=r.b;assert.equal(r.ok,r.n,`${lab}: every host renews after commit ${k}`);}}
});

/* ---- 2 · a typed PAN-OS session (configure, commit, exit) changes nothing that was already working ---- */
test('B1-2: typed PAN-OS sessions on Apply-built firewalls keep OSPF, the admin account and who-reaches-what (the second firewall used to cut all traffic)',()=>{
 {let b=applyAll(pa(tier('commercial','cisco',true)));const rt=createNetRuntime();b=renewAll(b,rt).b;const fws=b.devices.filter(d=>flavorOf(d)==='panos');assert.equal(fws.length,2);
  const before=matrix(b,rt);assert.ok(Object.entries(before).filter(([k,v])=>/→internet/.test(k)&&v==='reaches').length>=4,JSON.stringify(before));
  const ospf0=fws.map(f=>f.net?.ospf),users0=fws.map(f=>f.net?.users);
  for(const k of [1,2])for(const f of fws){const s=sess(b,f.id,rt,['configure','commit','exit']);b=s.b;assert.ok(!s.out.some(o=>REFUSED.test(o)),s.out.join('\n'));assert.deepEqual(matrix(b,rt),before,`commercial: who reaches what after session ${k} on ${f.name}`);}
  for(const [i,f] of fws.entries()){const n=b.devices.find(d=>d.id===f.id)!.net!;assert.equal(n.ospf?.routerId,ospf0[i]?.routerId,`${f.name} OSPF router-id`);assert.ok(n.ospf?.defaultOriginate,`${f.name} still originates the default route (the cores' way out)`);
   assert.deepEqual(n.users?.map(u=>[u.name,u.privilege]),users0[i]?.map(u=>[u.name,u.privilege]),`${f.name} keeps its admin`);}}
 /* router-on-a-stick: guests reach only the internet, cameras only the servers, users not VLAN 99, nobody opens a session into the guest / camera
    VLANs their inbound lists close (checker round 1: PC→CAM, AP→PC, SRV→GUEST reached after a commit), every host pings its gateway */
 for(const [lab,mk] of [['small-business',()=>applyAll(pa(tier('small-business','cisco',true)))],['small-office (planner)',()=>pa(planScenario('small-office' as never,{vendor:'cisco'} as never).board)]] as [string,()=>Board][]){
  let b=mk();const rt=createNetRuntime();b=renewAll(b,rt).b;const fw=b.devices.find(d=>flavorOf(d)==='panos')!;const before=matrix(b,rt);
  assert.ok(Object.values(before).includes('refused')&&Object.values(before).includes('reaches'),JSON.stringify(before));
  for(const k of [1,2]){b=sess(b,fw.id,rt,['configure','commit','exit']).b;b=renewAll(b,rt).b;assert.deepEqual(matrix(b,rt),before,`${lab}: who reaches what after session ${k}`);}}
});

/* ---- 3 · B1 rule: the build plan's PAN-OS lines commit when typed, and store what Apply stores ---- */
function typedFirewall(b0:Board,os:string[]=['panos']){let b=b0;const rt=createNetRuntime();const fws=new Set(b.devices.filter(d=>d.kind==='firewall'&&os.includes(flavorOf(d))).map(d=>d.id));const refused:string[]=[],undone:string[]=[];
 for(let i=0;i<400;i++){const st=buildPlan(b).steps.find(s=>!s.done&&s.apply);if(!st)break;
  if(!fws.has(st.device??'')){b=st.apply!(b);continue;}
  for(const c of st.cli){const s=sess(b,c.device,rt,c.lines);b=s.b;s.out.forEach((o,k)=>{if(REFUSED.test(o))refused.push(`${st.id} \`${c.lines[k]}\`: ${o.split('\n').filter(x=>/Error|not a valid|failed|Invalid/i.test(x)).slice(0,2).join(' ')}`);});}
  const P=buildPlan(b);if(P.active&&!P.steps.find(x=>x.id===st.id)?.done){undone.push(st.id);b=st.apply!(b);}} /* an inactive plan is a finished build (its last step was done) */
 return {b,refused,undone};}
const subView=(d:Device)=>Object.fromEntries(Object.entries(d.net?.ifaces??{}).filter(([,c])=>c.sub).map(([p,c])=>[p,Object.fromEntries(Object.entries(c.sub!).map(([v,s])=>[v,{vlan:s.vlan,ip:s.ip,mask:s.mask}]))]));
test('B1-3: typing the build plan\'s PAN-OS lines commits every step (sub-interfaces `tag` and `ip` one leaf per line, DHCP on the real interface) and stores what Apply stores',()=>{
 const b0=pa(tier('small-business','cisco',true));const fwId=b0.devices.find(d=>flavorOf(d)==='panos')!.id;
 const gw=(()=>{let b=b0;for(let i=0;i<400;i++){const s=buildPlan(b).steps.find(x=>!x.done&&x.apply);if(!s)break;if(s.id.startsWith('build:gw:')&&s.device===fwId)return s;b=s.apply!(b);}return undefined;})()!;
 const lines=gw.cli.flatMap(c=>c.lines);assert.ok(lines.includes('set network interface ethernet ethernet1/2 layer3 units ethernet1/2.10 tag 10'),lines.join('\n'));assert.ok(lines.includes('set network interface ethernet ethernet1/2 layer3 units ethernet1/2.10 ip 10.1.10.1/24'),lines.join('\n'));
 const T=typedFirewall(b0);assert.deepEqual(T.refused,[],'no typed PAN-OS line is refused');assert.deepEqual(T.undone,[],'every firewall step is done by its own lines');
 const A=applyAll(b0);const ft=T.b.devices.find(d=>d.id===fwId)!,fa=A.devices.find(d=>d.id===fwId)!;
 assert.deepEqual(subView(ft),subView(fa),'sub-interfaces: typed = Apply');assert.deepEqual(poolView(ft),poolView(fa),'DHCP pools: typed = Apply');
 assert.deepEqual(ft.net?.routes?.map(r=>[r.prefix,r.mask,r.nextHop]),fa.net?.routes?.map(r=>[r.prefix,r.mask,r.nextHop]),'routes');
 assert.equal(Object.entries(ft.net?.ifaces??{}).find(([,c])=>c.nat==='outside')?.[0],Object.entries(fa.net?.ifaces??{}).find(([,c])=>c.nat==='outside')?.[0],'NAT outside');
 /* and it behaves the same: guests browse but stay off the LAN, cameras reach only the servers, users stay out of VLAN 99 */
 const rt=createNetRuntime();const bt=renewAll(T.b,rt),ba=renewAll(A,createNetRuntime());assert.equal(bt.ok,bt.n,'every host leases from the typed firewall');
 assert.deepEqual(matrix(bt.b,rt),matrix(ba.b,createNetRuntime()),'who reaches what: typed = Apply (servers reach the cameras, every host its gateway)');
});

/* ---- 4 · FortiOS: an edit keeps the DHCP range Apply stored ---- */
test('B1-4: a FortiOS edit on an Apply-built FortiGate keeps the DHCP range at .21-.254 (it moved to .1, so leases started at .2)',()=>{
 let b=applyAll(tier('small-business','juniper',true));const rt=createNetRuntime();const fw=b.devices.find(d=>flavorOf(d)==='fortios'&&d.kind==='firewall')!;const want=poolView(fw);assert.ok(want.length>=4&&want.every(p=>/\.21$/.test(p.first??'')),JSON.stringify(want));
 const shown=sess(b,fw.id,rt,['show system dhcp server']).out[0];assert.match(shown,/set start-ip 10\.1\.10\.21\n\s+set end-ip 10\.1\.10\.254/,shown.slice(0,400));
 b=sess(b,fw.id,rt,['config system global','set hostname FW-EDGE','end']).b;const f2=b.devices.find(d=>d.id===fw.id)!;assert.equal(f2.name,'FW-EDGE');
 assert.deepEqual(poolView(f2),want,'the pools after the edit');
 const pc=b.devices.find(d=>d.kind==='workstation'&&d.net?.host?.mode==='dhcp')!;const r=rt.dhcpRenew(b,pc.id);assert.ok(r.result.ok);assert.match(rt.hostAddress(r.board,pc.id).ip??'',/\.(2[1-9]|[3-9]\d|1\d\d|2[0-4]\d|25[0-4])$/,'the lease is in .21-.254');
});

/* ---- 5 · FortiOS `get router info bgp summary`: "N BGP AS-PATH entries" counts AS paths ---- */
test('B1-5: FortiOS `get router info bgp summary` counts the distinct AS paths in the BGP table, not the neighbours',()=>{
 const rt=newRt();let b=board([dev('firewall','fg','FG1','fortigate-100f'),dev('router','r2','R2','c8300-2n2s-4t2x')]);b=link(b,'fg','port1','r2','Gi0/0/0');
 const r2=cli(b,'r2',['configure terminal','interface Gi0/0/0','ip address 10.0.0.2 255.255.255.0','no shutdown','interface Loopback1','ip address 172.16.1.1 255.255.255.0','interface Loopback2','ip address 172.16.2.1 255.255.255.0','exit',
  'router bgp 65002','neighbor 10.0.0.1 remote-as 65001','network 172.16.1.0 mask 255.255.255.0','network 172.16.2.0 mask 255.255.255.0','end'],rt);b=r2.b;assert.deepEqual(r2.errors,[]);
 const fg=cli(b,'fg',['config system interface','edit "port1"','set ip 10.0.0.1 255.255.255.0','set allowaccess ping','next','end','config router bgp','set as 65001','set router-id 1.1.1.1','config neighbor','edit "10.0.0.2"','set remote-as 65002','next','end','config network','edit 1','set prefix 10.0.0.0 255.255.255.0','next','end','end'],rt);b=fg.b;assert.deepEqual(fg.errors,[]);
 const o=runLiveCli(b,'fg',initialCli,'get router info bgp summary',rt).output;assert.match(o,/10\.0\.0\.2\s+4\s+65002 .* +2$/m,`R2 is up and sent 2 prefixes:\n${o}`);
 /* the table holds the local 10.0.0.0/24 (empty path) and R2's two prefixes (path 65002): two AS paths, one neighbour */
 assert.match(o,/^2 BGP AS-PATH entries$/m,o);assert.match(o,/Total number of neighbors 1/);
});

/* ---- 6 · citation A295: the FortiOS commands SHOW_EQ lists are what recover() offers, and they run ---- */
test('B1-6: A295 agrees with the app: recover() offers each FortiOS command SHOW_EQ lists (incl. `get router info bgp summary`), and each runs on a FortiGate',()=>{
 const fg=board([dev('firewall','x','X1','fortigate-100f',{net:{setupDone:true}} as never)]);const rt=newRt();
 for(const [ios,fos] of [['show ip interface brief','get system interface physical'],['show ip route','get router info routing-table all'],['show ip arp','get system arp'],['show running-config','show full-configuration'],['show ip bgp summary','get router info bgp summary'],['show ip ospf neighbor','get router info ospf neighbor']]){
  const r=recover(fg.devices[0],initialCli,ios,runLiveCli(fg,'x',initialCli,ios,rt).output,fg);assert.deepEqual(r?.equivalent?.line,[fos],ios);assert.deepEqual(cli(fg,'x',[fos],rt).errors,[],fos);}
});


/* ======== checker round 1, pre-existing (the backlog): FortiOS keeps OSPF / loopbacks / the VLAN 99 return rule, stored lines follow a later Apply,
   leases and split ranges survive a commit, PAN-OS shows a hash, FortiGates that are not the WAN edge pass traffic when typed ======== */
const routeView=(d:Device)=>(d.net?.routes??[]).map(r=>`${r.prefix}/${r.mask} via ${r.nextHop}`).sort();
const fosEdit=(b:Board,id:string,rt:Rt)=>sess(b,id,rt,['config system global',`set hostname ${b.devices.find(d=>d.id===id)!.name}`,'end']).b;
test('B1-7: a FortiOS edit on Apply-built FortiGates keeps OSPF (the default route), the loopback and who reaches what (AP→PC stays closed)',()=>{
 for(const [lab,mk] of [['commercial/cisco',()=>applyAll(tier('commercial','cisco',true))],['small-business/juniper',()=>applyAll(tier('small-business','juniper',true))],['dr-pair',()=>applyAll(planScenario('dr-pair' as never,{} as never,{unconfigured:true}).board)]] as [string,()=>Board][]){
  let b=mk();const rt=createNetRuntime();b=renewAll(b,rt).b;const fws=b.devices.filter(d=>d.kind==='firewall'&&flavorOf(d)==='fortios');assert.ok(fws.length,lab);const before=matrix(b,rt),n0=fws.map(f=>f.net!);
  for(const k of [1,2]){for(const f of fws)b=fosEdit(b,f.id,rt);b=renewAll(b,rt).b;assert.deepEqual(matrix(b,rt),before,`${lab}: who reaches what after edit ${k}`);}
  for(const [i,f] of fws.entries()){const n=b.devices.find(d=>d.id===f.id)!.net!;assert.equal(n.ospf?.routerId,n0[i].ospf?.routerId,`${lab} ${f.name} OSPF`);assert.equal(!!n.ospf?.defaultOriginate,!!n0[i].ospf?.defaultOriginate,`${lab} ${f.name} default route`);assert.deepEqual(n.loopbacks,n0[i].loopbacks,`${lab} ${f.name} loopback`);}}
});
test('B1-8: a PAN-OS commit on the Apply-built dc-evpn firewalls keeps who reaches what (BGP-learned server networks and NMS-1 stayed reachable only by luck of zones)',()=>{
 let b=applyAll(planScenario('dc-evpn' as never,{} as never,{unconfigured:true}).board);const rt=createNetRuntime();b=renewAll(b,rt).b;const fws=b.devices.filter(d=>flavorOf(d)==='panos');assert.equal(fws.length,2);const before=matrix(b,rt);
 for(const k of [1,2]){for(const f of fws)b=sess(b,f.id,rt,['configure','commit','exit']).b;assert.deepEqual(matrix(b,rt),before,`dc-evpn after session ${k}`);}
});
test('B1-9: a later Apply on a firewall whose config was typed is not undone by the next commit / edit (the stored lines follow the state)',()=>{
 for(const [lab,os,b0] of [['small-business/PA-3220','panos',pa(tier('small-business','cisco',true))],['small-business/FortiGate','fortios',tier('small-business','juniper',true)]] as [string,string,Board][]){
  const fwId=b0.devices.find(d=>d.kind==='firewall')!.id;const rt=createNetRuntime();let b=b0;
  /* type the first firewall step (its WAN), Apply everything after it */
  for(let i=0;i<400;i++){const st=buildPlan(b).steps.find(s=>!s.done&&s.apply);if(!st)break;if(st.device===fwId&&!b.devices.find(d=>d.id===fwId)!.net?.ifaces){for(const c of st.cli)b=sess(b,c.device,rt,c.lines).b;if(!buildPlan(b).steps.find(x=>x.id===st.id)?.done)b=st.apply!(b);}else b=st.apply!(b);}
  b=renewAll(b,rt).b;const want=matrix(b,rt),pools=poolView(b.devices.find(d=>d.id===fwId)!),routes=routeView(b.devices.find(d=>d.id===fwId)!);assert.ok(pools.length>=4,`${lab}: Apply made the pools`);
  b=os==='panos'?sess(b,fwId,rt,['configure','commit','exit']).b:fosEdit(b,fwId,rt);
  assert.deepEqual(routeView(b.devices.find(d=>d.id===fwId)!),routes,`${lab}: the routes, not doubled (checker round 2: the typed default route came back twice)`);
  assert.deepEqual(poolView(b.devices.find(d=>d.id===fwId)!),pools,`${lab}: the pools Apply added survive the next ${os==='panos'?'commit':'edit'}`);b=renewAll(b,rt).b;assert.deepEqual(matrix(b,rt),want,`${lab}: who reaches what`);}
});
test('B1-10: lease times and a split range survive a commit / edit; the stored exclusions keep Apply\'s form (.1-.20)',()=>{
 const leasable=(p:DhcpPool)=>{const out:string[]=[];let q={...p};for(let k=0;k<300;k++){const f=firstLease(q);if(!f)break;out.push(f);q={...q,excluded:[...(q.excluded??[]),f]};}return out.join(',');};
 for(const [lab,os,mk] of [['small-office/PA-3220 (planner)','panos',()=>pa(planScenario('small-office' as never,{vendor:'cisco'} as never).board)],['small-office/FortiGate (planner)','fortios',()=>planScenario('small-office' as never,{vendor:'cisco'} as never).board]] as [string,string,()=>Board][]){
  let b=mk();const fw=b.devices.find(d=>d.kind==='firewall')!;assert.equal(flavorOf({...fw}),os==='panos'?'panos':flavorOf(fw));
  if(flavorOf(fw)!==os)continue; /* the native small-office firewall is whatever the planner picks; the PA swap always covers PAN-OS */
  /* split one pool: .100-.110 kept out as well, as an admin would for printers */
  b={...b,devices:b.devices.map(d=>d.id===fw.id?{...d,net:{...d.net!,dhcpPools:d.net!.dhcpPools!.map((p,i)=>i===0?{...p,excluded:[...(p.excluded??[]),`${p.network.replace(/\.0$/,'')}.100-${p.network.replace(/\.0$/,'')}.110`]}:p)}}:d)};
  const p0=b.devices.find(d=>d.id===fw.id)!.net!.dhcpPools!;const rt=createNetRuntime();
  b=os==='panos'?sess(b,fw.id,rt,['configure','commit','exit']).b:fosEdit(b,fw.id,rt);const p1=b.devices.find(d=>d.id===fw.id)!.net!.dhcpPools!;
  assert.deepEqual(p1.map(p=>[p.network,p.leaseMin]),p0.map(p=>[p.network,p.leaseMin]),`${lab}: lease times`);
  assert.deepEqual(p1.map(leasable),p0.map(leasable),`${lab}: the leasable addresses (split range included)`);
  assert.deepEqual(p1.slice(1).map(p=>p.excluded),p0.slice(1).map(p=>p.excluded),`${lab}: exclusions stored as Apply stores them`);}
});
test('B1-11: PAN-OS `show config running` shows the admin password as a hash (phash), never in clear text',()=>{
 let b=applyAll(pa(tier('small-business','cisco',true)));const rt=createNetRuntime();const fw=b.devices.find(d=>flavorOf(d)==='panos')!;b=sess(b,fw.id,rt,['configure','commit','exit']).b;
 const o=sess(b,fw.id,rt,['show config running']).out[0];assert.doesNotMatch(o,/Ch@ngeMe-Lab1/);assert.match(o,/phash \S{10,}/);
 const c=sess(b,fw.id,rt,['configure','show']).out[1];assert.doesNotMatch(c,/Ch@ngeMe-Lab1/);
});
test('B1-12: typed FortiOS build lines: no refused line, and FortiGates that are not the WAN edge (full-build, dr-pair, colo-mmr) pass what Apply passes',()=>{
 for(const sc of ['full-build','dr-pair','colo-mmr','app-hosting']){const b0=planScenario(sc as never,{} as never,{unconfigured:true}).board;const T=typedFirewall(b0,['fortios','panos']);
  assert.deepEqual(T.refused,[],`${sc}: refused`);assert.deepEqual(T.undone,sc==='app-hosting'?['build:mgmt:edge-fw-2']:[],`${sc}: undone`); /* known, not B1: the build never addresses EDGE-FW-2's links to the leaves, so it has no inside interface to allow SSH on (its WAN allows ping only) */
  const rt=createNetRuntime(),bt=renewAll(T.b,rt).b,ba=renewAll(applyAll(b0),createNetRuntime()).b;assert.deepEqual(matrix(bt,rt),matrix(ba,createNetRuntime()),`${sc}: typed = Apply`);}
});

/* ======== checker round 2: a later Apply that changes or removes something wins over the stored typed config, and what the user deleted stays deleted ======== */
function typedFw(b0:Board,fwId:string,rt:Rt){let b=b0;for(let i=0;i<400;i++){const st=buildPlan(b).steps.find(s=>!s.done&&s.apply);if(!st)break;if(st.device!==fwId){b=st.apply!(b);continue;}for(const c of st.cli)b=sess(b,c.device,rt,c.lines).b;const P=buildPlan(b);if(P.active&&!P.steps.find(x=>x.id===st.id)?.done)b=st.apply!(b);}return b;}
const patchNet=(b:Board,id:string,f:(n:Any)=>void):Board=>({...b,devices:b.devices.map(d=>{if(d.id!==id)return d;const n=structuredClone(d.net);f(n);return {...d,net:n};})});
const stateView=(d:Device)=>JSON.stringify({pools:(d.net?.dhcpPools??[]).map(p=>[p.network,p.gateway,p.excluded,p.leaseMin??null]).sort(),routes:routeView(d),subs:Object.fromEntries(Object.entries(d.net?.ifaces??{}).map(([p,c])=>[p,[c.ip??null,...Object.entries(c.sub??{}).map(([v,x])=>`${v}=${x.ip}`).sort()]])),users:(d.net?.users??[]).map(u=>u.name).sort()});
test('B1-13: on a typed firewall, a later Apply that widens an exclusion, changes or removes a route, removes a pool, adds a route or an admin, or moves a gateway is kept by the next commit / edit, and the next one after',()=>{
 const cases:[string,(n:Any)=>void][]=[
  ['pool exclusion widened to .1-.50',n=>{const p=n.dhcpPools[0];p.excluded=[p.network.replace(/0$/,'1')+'-'+p.network.replace(/0$/,'50')];}],
  ['default route next hop changed',n=>{const r=n.routes.find((x:Any)=>x.mask==='0.0.0.0');r.nextHop=r.nextHop.replace(/\.(\d+)$/,(_:string,x:string)=>'.'+(Number(x)+1));}],
  ['default route removed',n=>{n.routes=n.routes.filter((x:Any)=>x.mask!=='0.0.0.0');}],
  ['pool removed',n=>{n.dhcpPools=n.dhcpPools.slice(1);}],
  ['static route added',n=>{n.routes.push({prefix:'192.0.2.0',mask:'255.255.255.0',nextHop:n.routes[0].nextHop});}],
  ['admin added',n=>{n.users=[...(n.users??[]),{name:'ops',privilege:15,secret:'X1y2z3!!'}];}],
  ['VLAN 20 gateway moved to .254',n=>{for(const c of Object.values(n.ifaces) as Any[])for(const x of Object.values(c.sub??{}) as Any[])if(x.vlan===20)x.ip=x.ip.replace(/\.1$/,'.254');}]];
 for(const [lab,os,b0] of [['PA-3220','panos',pa(tier('small-business','cisco',true))],['FortiGate','fortios',tier('small-business','juniper',true)]] as [string,string,Board][]){
  const fwId=b0.devices.find(d=>d.kind==='firewall')!.id;const rt=createNetRuntime();const b=typedFw(b0,fwId,rt);
  const edit=(x:Board)=>os==='panos'?sess(x,fwId,rt,['configure','commit','exit']).b:fosEdit(x,fwId,rt);const fw=(x:Board)=>x.devices.find(d=>d.id===fwId)!;
  for(const [nm,f] of cases){const b1=patchNet(b,fwId,f);const want=stateView(fw(b1));const b2=edit(b1);assert.equal(stateView(fw(b2)),want,`${lab} ${nm}: kept by the next ${os==='panos'?'commit':'edit'}`);assert.equal(stateView(fw(edit(b2))),want,`${lab} ${nm}: and the one after`);}
  /* checker round 3: Apply adds a VLAN 60 sub-interface (no hosts yet), then an edit: the typed policies stay as they were (the decompiled zone-wide
     ones would have opened guest / camera / VLAN 99 paths), so who reaches what is unchanged; VLAN 60 is denied until a policy names it */
  {const trunk=Object.entries(fw(b).net!.ifaces!).find(([,c])=>c.sub)![0];let x=patchNet(b,fwId,n=>{n.ifaces[trunk].sub['60']={vlan:60,ip:'10.1.60.1',mask:'255.255.255.0'};});const r0=createNetRuntime();x=renewAll(x,r0).b;const want=matrix(x,r0);
   for(const k of [1,2]){x=edit(x);x=renewAll(x,r0).b;assert.deepEqual(matrix(x,r0),want,`${lab}: who reaches what after VLAN 60 was applied and edit ${k}`);}
   assert.equal(fw(x).net!.ifaces![trunk].sub!['60']?.ip,'10.1.60.1',`${lab}: VLAN 60 kept`);}
  /* checker round 3: Apply removes the guest VLAN; the guest zone stays (empty, as PAN-OS keeps it) so every later commit still validates */
  if(os==='panos'){const trunk=Object.entries(fw(b).net!.ifaces!).find(([,c])=>c.sub)![0];let x=patchNet(b,fwId,n=>{delete n.ifaces[trunk].sub['30'];n.dhcpPools=n.dhcpPools.filter((p:Any)=>p.network!=='10.1.30.0');});
   for(const k of [1,2]){const o=sess(x,fwId,rt,['configure','commit','exit']);x=o.b;assert.match(o.out[1],/committed successfully/,`commit ${k} after the guest VLAN was removed: ${o.out[1].slice(0,300)}`);}
   assert.ok(!fw(x).net!.ifaces![trunk].sub!['30'],'the guest VLAN stays removed');}
  /* checker round 4: a deliberate lockdown (every policy / rule deleted) survives an unrelated Apply and the next session: nothing is rebuilt allow-all */
  {let x=b;if(os==='panos'){const names=[...new Set((fw(x).net as Any).panos.flatMap((l:string)=>{const m=l.match(/^set rulebase (security|nat) rules (\S+) /);return m?[`${m[1]} rules ${m[2]}`]:[];}))];x=sess(x,fwId,rt,['configure',...names.map(n=>`delete rulebase ${n}`),'commit','exit']).b;}
   else{const ids=Object.keys((fw(x).net as Any).fos.sections['firewall policy']?.edits??{});x=sess(x,fwId,rt,['config firewall policy',...ids.map(i=>`delete ${i}`),'end']).b;}
   const r0=createNetRuntime();x=renewAll(x,r0).b;const locked=matrix(x,r0);assert.ok(!Object.entries(locked).some(([k,v])=>/→internet/.test(k)&&v==='reaches'),`${lab}: the lockdown cuts the internet`);
   x=patchNet(x,fwId,n=>{n.users=[...(n.users??[]),{name:'ops',privilege:15,secret:'Ops!2345'}];});x=os==='panos'?sess(x,fwId,rt,['configure','set deviceconfig system hostname FWX','commit','exit']).b:sess(x,fwId,rt,['config system global','set hostname FWX','end']).b;
   x=renewAll(x,r0).b;assert.deepEqual(matrix(x,r0),locked,`${lab}: the lockdown survives an unrelated Apply and the next session`);assert.equal(((fw(x).net as Any).fwModel?.policies??[]).length,0,`${lab}: no policy rebuilt`);}
  /* what the user deleted stays deleted: a later, unrelated Apply does not bring a typed rule back */
  if(os==='panos'){let x=sess(b,fwId,rt,['configure','delete rulebase security rules inside-out','commit','exit']).b;x=patchNet(x,fwId,n=>{n.users=[...n.users,{name:'ops',privilege:15,secret:'X1y2z3!!'}];});x=sess(x,fwId,rt,['configure','set deviceconfig system hostname FW-X','commit','exit']).b;
   assert.ok(!(fw(x).net as Any).fwModel.policies.some((p:Any)=>p.name==='inside-out'),'the deleted inside-out rule stays deleted');assert.ok(fw(x).net!.users!.some(u=>u.name==='ops'),'and the Apply-added admin is kept');}}
});
test('B1-14: PAN-OS admin passwords: the shown `phash` line can be typed back, a new password replaces the old one, and the bare `set mgt-config users X password` asks for it, as PAN-OS does',()=>{
 let b=applyAll(pa(tier('small-business','cisco',true)));const rt=createNetRuntime();const fw=b.devices.find(d=>flavorOf(d)==='panos')!;b=sess(b,fw.id,rt,['configure','commit','exit']).b;
 const shown=sess(b,fw.id,rt,['show config running']).out[0];const h=shown.match(/phash ([^\s;]+)/)![1]; /* the tree ends a leaf with ; */
 let o=sess(b,fw.id,rt,['configure',`set mgt-config users admin phash ${h}`,'commit']);assert.ok(!o.out.some(x=>REFUSED.test(x)),o.out.join('\n'));b=o.b;assert.equal(fw.id&&b.devices.find(d=>d.id===fw.id)!.net!.users!.find(u=>u.name==='admin')?.secret,'Ch@ngeMe-Lab1','the same hash keeps the same password');
 o=sess(b,fw.id,rt,['configure','set mgt-config users admin password N3w-Pass!1','set mgt-config users admin password N3w-Pass!2','show']);assert.doesNotMatch(o.out[3],/phash \{/,'one hash, not a list of two');
 o=sess(b,fw.id,rt,['configure','set mgt-config users ops password','Op$-Pass9','Op$-Pass9','set mgt-config users ops permissions role-based superuser yes','commit']);assert.match(o.out[1],/Enter password/);assert.match(o.out[2],/Confirm password/);assert.ok(!o.out.some(x=>REFUSED.test(x)),o.out.join('\n'));
 assert.equal(o.b.devices.find(d=>d.id===fw.id)!.net!.users!.find(u=>u.name==='ops')?.secret,'Op$-Pass9');
});
test('B1-15: zones: a host-specific deny in a VLAN\'s list closes only that host, a port-only permit opens only that port (not the one ICMP probe), and a policy to one routed uplink does not open another',async()=>{
 const {compileZones}=await import('../src/cli/firewall.ts');const {evalAcl:ev}=await import('../src/net/features.ts');
 /* compileZones step 4: A may reach the uplink B1 only; with no static default, networks learnt behind B2 stay closed */
 const n:Any={ifaces:{Cu1:{ip:'10.0.1.1',mask:'255.255.255.0'},Cu2:{ip:'10.255.0.0',mask:'255.255.255.254'},Cu3:{ip:'10.255.0.2',mask:'255.255.255.254'}}};
 compileZones(n,{vendor:'fortios',zones:{a:{members:['Cu1'],intra:true},b1:{members:['Cu2'],intra:true},b2:{members:['Cu3'],intra:true}},policies:[{name:'p',from:['a'],to:['b1'],src:['all'],dst:['all'],svc:['ALL'],action:'allow',disabled:false} as Any],addresses:{},mgmt:{},natRules:[]});
 assert.equal(ev(n.acls['ZONE-a'],{src:'10.0.1.5',dst:'192.0.2.1',proto:'icmp'}).permit,false,'a learnt network is not opened by a policy to only one of two uplinks');
 /* decompilePanos: a host deny and a port-only permit in the users' list */
 for(const [nm,rules,probe] of [['host deny',[{seq:10,action:'deny',src:'any',dst:'host 10.1.50.7'},{seq:20,action:'permit',src:'any',dst:'any'}],[['10.1.50.7','icmp',undefined,false],['10.1.50.11','icmp',undefined,true]]],
   ['port permit',[{seq:10,action:'permit',proto:'tcp',src:'any',dst:'10.1.50.0',dstWild:'0.0.0.255',dport:443},{seq:20,action:'deny',src:'any',dst:'any'}],[['10.1.50.11','tcp',443,true],['10.1.50.11','icmp',undefined,false]]]] as [string,Any[],[string,string,number|undefined,boolean][]][]){
  const d0:Any={...pa(tier('small-business','cisco',true)).devices.find(d=>d.kind==='firewall')!};
  d0.net={ifaces:{Cu1:{ip:'203.0.113.2',mask:'255.255.255.252',nat:'outside'},Cu2:{sub:{'10':{vlan:10,ip:'10.1.10.1',mask:'255.255.255.0',aclIn:'U'},'50':{vlan:50,ip:'10.1.50.1',mask:'255.255.255.0'}}}},routes:[{prefix:'0.0.0.0',mask:'0.0.0.0',nextHop:'203.0.113.1'}],acls:{U:{type:'extended',rules}}};
  const b:Board={...pa(tier('small-business','cisco',true)),devices:[d0]};const c=sess(b,d0.id,createNetRuntime(),['configure','commit']);assert.ok(!c.out.some(x=>REFUSED.test(x)),`${nm}: ${c.out[1]}`);const z=(c.b.devices[0].net as Any).acls['ZONE-vlan10'];
  for(const [dst,proto,dport,want] of probe)assert.equal(ev(z,{src:'10.1.10.21',dst,proto,...(dport?{dport}:{})} as Any).permit,want,`${nm}: 10.1.10.21 → ${dst} ${proto}${dport??''}`);}
});

/* ======== checker round 3 ======== */
test('B1-16: a typed-back phash that matches no password stays an unmatchable secret (show keeps that hash); a pool / admin change keeps typed extras (FortiOS domain, dns-service; PAN-OS extra DHCP options)',()=>{
 {let b=applyAll(pa(tier('small-business','cisco',true)));const rt=createNetRuntime();const fw=b.devices.find(d=>flavorOf(d)==='panos')!;const h='$5$abcdefgh$0123456789012345678901234567890123456789012';
  b=sess(b,fw.id,rt,['configure',`set mgt-config users ops phash ${h}`,'set mgt-config users ops permissions role-based superuser yes','commit','exit']).b;const u=b.devices.find(d=>d.id===fw.id)!.net!.users!.find(x=>x.name==='ops');
  assert.ok(u?.secret&&u.secret!=='Ch@ngeMe-Lab1','ops has a secret no typed password matches');assert.ok(sess(b,fw.id,rt,['show config running']).out[0].includes(`phash ${h}`),'show prints the hash that was typed');
  b=patchNet(b,fw.id,n=>{n.users=[...n.users,{name:'ops2',privilege:15,secret:'Zz9!zz9z'}];});b=sess(b,fw.id,rt,['configure','commit','exit']).b;assert.ok(sess(b,fw.id,rt,['show config running']).out[0].includes(`phash ${h}`),'and keeps it after an admin change');}
 {const b0=tier('small-business','juniper',true);const fwId=b0.devices.find(d=>d.kind==='firewall')!.id;const rt=createNetRuntime();let b=typedFw(b0,fwId,rt);
  b=sess(b,fwId,rt,['config system dhcp server','edit 1','set domain "corp.example"','set dns-service default','next','end']).b;
  b=patchNet(b,fwId,n=>{const p=n.dhcpPools.find((x:Any)=>x.network==='10.1.20.0');p.excluded=['10.1.20.1-10.1.20.40'];});b=fosEdit(b,fwId,rt);
  const o=sess(b,fwId,rt,['show system dhcp server']).out[0];assert.match(o,/set domain "?corp\.example"?/,'the typed domain stays');assert.match(o,/set dns-service default/,'the typed dns-service stays');
  assert.match(o,/set start-ip 10\.1\.20\.41/,'and the Apply change wins');}
});
/* ======== checker round 4 ======== */
test('B1-18: `tcp/any` is not a service a typed rule may name; CAMERAS-IN lets cameras send DHCP only to the broadcast address (not UDP 67 to every VLAN and the internet), and cameras still lease',async()=>{
 const {evalAcl:ev}=await import('../src/net/features.ts');
 {const b=applyAll(pa(tier('small-business','cisco',true)));const fw=b.devices.find(d=>flavorOf(d)==='panos')!;const o=sess(b,fw.id,createNetRuntime(),['configure','set rulebase security rules X from vlan10 to vlan50 source any destination any application any service tcp/any action allow','commit']);
  assert.match(o.out[2],/not a valid reference|Commit failed/,'tcp/any typed in a rule is refused');}
 for(const [lab,mk] of [['build small-business/cisco',()=>applyAll(tier('small-business','cisco',true))],['build small-business/juniper',()=>applyAll(tier('small-business','juniper',true))],['planner small-business/cisco',()=>tier('small-business','cisco')],['build commercial/cisco',()=>applyAll(tier('commercial','cisco',true))]] as [string,()=>Board][]){
  let b=mk();const gw=b.devices.find(d=>d.net?.acls?.['CAMERAS-IN'])!;assert.ok(gw,`${lab}: a gateway with CAMERAS-IN`);const acl=gw.net!.acls!['CAMERAS-IN'];
  assert.equal(ev(acl,{src:'0.0.0.0',dst:'255.255.255.255',proto:'udp',dport:67}).permit,true,`${lab}: the DISCOVER passes`);
  for(const dst of ['8.8.8.8','10.1.10.21','10.10.10.21','10.1.20.21'])assert.equal(ev(acl,{src:'10.1.40.21',dst,proto:'udp',dport:67}).permit,false,`${lab}: no UDP 67 from a camera to ${dst}`);
  const rt=createNetRuntime();const cams=b.devices.filter(d=>/^CAM-/.test(d.name)&&d.net?.host?.mode==='dhcp');assert.ok(cams.length,`${lab}: cameras`);for(const c of cams){const r=rt.dhcpRenew(b,c.id);b=r.board;assert.ok(r.result.ok,`${lab}: ${c.name} leases: ${r.result.output.join(' ').slice(0,200)}`);}}
});
test('B1-17: a FortiOS edit keeps an HA cluster given outside the CLI (config system ha: group, mode, priority, override, heartbeat)',()=>{
 let b=planScenario('app-hosting' as never,{} as never).board;const rt=createNetRuntime();const fws=b.devices.filter(d=>flavorOf(d)==='fortios'&&(d.net as Any)?.ha);assert.ok(fws.length,'the planner gives the edges HA');
 const view=(d:Device)=>{const h=(d.net as Any).ha;return JSON.stringify([h.mode,h.group,h.priority,!!h.preempt,h.hbPorts,!!h.sessionPickup]);};const want=fws.map(view);
 for(const f of fws)b=fosEdit(b,f.id,rt);assert.deepEqual(fws.map(f=>view(b.devices.find(d=>d.id===f.id)!)),want);
 assert.match(sess(b,fws[0].id,rt,['show system ha']).out[0],/set group-name|set mode a-p/);
});
