/* Backlog B2, management access, plan vs build (Ian, 2026-12-13: "do all of it"; docs/PLAN-backlog-12-13.md, docs/PLAN-open-items-12-13.md).
   2. With no MGMT / SERVERS network named, a server network is recognised by its hosts (servers that serve), as the build does; a DMZ is not
      a management source (its servers are published; one that is broken into must not log in). Checker round 1 tests follow item 2.
   3. sdwan-branch, multisite-vpn and dr-pair: the plan restricts the same devices the build does (it found no server network before).
   4. PROTECT-MGMT sits on the same gateway, on the same VLANs, in plan and build (small-office, colo-mmr). */
import test from 'node:test';import assert from 'node:assert/strict';
import type {Board,Device} from '../src/board.ts';
import {planScenario} from '../src/planner/index.ts';
import {buildPlan} from '../src/net/build.ts';
import {createNetRuntime} from '../src/net/engine.ts';
import {runHostSession} from '../src/manage.ts';
import {mgmtGate} from '../src/net/mgmtAccess.ts';
type Any=any; // eslint-disable-line @typescript-eslint/no-explicit-any
const plan=(id:string,v?:string,u=false)=>planScenario(id as never,(v?{vendor:v}:{}) as never,u?{unconfigured:true}:undefined);
function built(b0:Board){let b=b0;for(let i=0;i<500;i++){const st=buildPlan(b).steps.find(s=>!s.done&&s.apply);if(!st)break;b=st.apply!(b);}return b;}
const net=(b:Board)=>b.devices.filter(d=>['switch','router','firewall'].includes(d.kind));
const restricted=(b:Board)=>net(b).filter(d=>mgmtGate(d)).map(d=>d.id).sort();
const permits=(d:Device)=>mgmtGate(d)!.acl.rules.filter(r=>r.action==='permit'&&r.src!=='any').map(r=>r.src);
const byName=(b:Board,n:string)=>b.devices.find(d=>d.name===n)!;

test('item 2: with no MGMT / SERVERS network named, the planner falls back to the networks whose hosts are servers that serve (sdwan HQ servers, the dr-pair app / DNS networks), as the build does',()=>{
 const sd=plan('sdwan-branch').board;assert.deepEqual(permits(byName(sd,'BR1-SW')),['10.40.10.0'],'sdwan: the HQ server network (HQ-SRV-1 / -2) may log in');
 const dr=plan('dr-pair').board;assert.deepEqual(permits(byName(dr,'DR-SW')),['10.60.10.0','10.70.10.0'],'dr-pair: the app / DNS networks (the database hosts serve nothing the lab models)');
 /* a network that also holds users stays out (the dual-ISP server shares VLAN 40 with PC4; full-build SRV-2 shares VLAN 10 with PC-1's DHCP pool) */
 for(const v of ['cisco','juniper'])assert.ok(!permits(byName(plan('dual-isp-campus',v).board,'A-SW1')).some(x=>/\.40\.0$/.test(x)),`dual-isp/${v}: the shared server/user VLAN stays out`);
});

const mnote=(p:Any)=>p.config.find((c:string)=>/^Management access:/.test(c))??'';
test('item 2: a DMZ is never a management source, and the note says why in words true for both labs (full-build SRV-1, app-hosting WEB-1 / -2)',()=>{
 for(const v of ['cisco','juniper']){const p=plan('full-build',v);const b=p.board;
  for(const d of net(b).filter(x=>mgmtGate(x)))assert.deepEqual(permits(d),['10.0.99.0'],`full-build/${v} ${d.name}`);
  assert.match(mnote(p),/The DMZ \(10\.0\.60\.0\) is left out on purpose: its servers are published to the internet, so one that is broken into must not be able to log in to the network\./,`full-build/${v}`);}
 /* checker round 1: full-build allows dmz-to-dns and app-hosting's DMZ-IN permits DMZ → APP 8443, so "the DMZ starts nothing" was false */
 for(const id of ['full-build','app-hosting'])assert.doesNotMatch(mnote(plan(id)),/start nothing/,id);
 const ah=plan('app-hosting');for(const d of net(ah.board).filter(x=>mgmtGate(x)))assert.ok(!permits(d).includes('10.20.110.0'),`app-hosting ${d.name}: the DMZ is never admitted`);
 assert.match(mnote(ah),/The DMZ \(10\.20\.110\.0\) is left out on purpose/,'app-hosting: the note names its DMZ');
});

test('checker round 1: the host rule is only a fallback: a named management network keeps the list to it (app-hosting: "the bastion is the only SSH source"; capstone)',()=>{
 for(const d of net(plan('app-hosting').board).filter(x=>mgmtGate(x)))assert.deepEqual(permits(d),['10.20.199.0'],`app-hosting ${d.name}`);
 for(const d of net(plan('capstone').board).filter(x=>mgmtGate(x)))assert.deepEqual(permits(d),['10.50.99.0'],`capstone ${d.name}`);
 /* a server that serves nothing is not where admins work: multicast-video's stream source SRC-1 ("this lab has no management network") restricts nothing */
 assert.deepEqual(restricted(plan('multicast-video').board),[],'multicast-video: no login list');
});

test('checker round 1: multisite-vpn: HQ-SRV-1 has its own server network (10.40.10.0), so HQ staff on the HQ LAN are not admitted; the probes still pass',()=>{
 const p=plan('multisite-vpn');const b=p.board;assert.equal(byName(b,'HQ-SRV-1').net?.host?.ip,'10.40.10.10');
 for(const d of net(b).filter(x=>mgmtGate(x)))assert.deepEqual(permits(d),['10.40.10.0'],`multisite ${d.name}`);
 assert.ok(p.checks.every((c:Any)=>c.ok),p.checks.filter((c:Any)=>!c.ok).map((c:Any)=>c.label).join('; '));
 assert.ok(p.vlans.some((v:Any)=>v.name==='HQ-SERVERS'&&v.subnet==='10.40.10.0/24'),'the VLAN table names the server network');
});

test('checker round 1 (pre-existing): an admitted host logs in: app-hosting BASTION-1 to LEAF-1 / LEAF-2 / OOB-SW (no duplicate address), dr-pair servers to their FortiGate',()=>{
 const ah=plan('app-hosting').board;const rt=createNetRuntime();const own=new Map<string,string>();
 for(const d of net(ah)){const n=d.net??{};const ips=[...Object.values(n.svis??{}).map((x:Any)=>x.ip),...Object.values(n.ifaces??{}).flatMap((i:Any)=>[i.ip,...Object.values(i.sub??{}).map((x:Any)=>x.ip)])].filter(Boolean);
  for(const ip of ips){assert.ok(!own.has(ip)||own.get(ip)===d.name,`${ip} is owned by ${own.get(ip)} and ${d.name}`);own.set(ip,d.name);}}
 for(const n of ['LEAF-1','LEAF-2','OOB-SW']){const ip=(byName(ah,n).net!.svis!['199'] as Any).ip;const o=runHostSession(ah,rt,byName(ah,'BASTION-1').id,{},`ssh admin@${ip}`).output;assert.match(o,/admin@[\d.]+'s password:/,`BASTION-1 → ${n} ${ip}: ${o.slice(0,160)}`);}
 const dr=plan('dr-pair').board;for(const [s,f] of [['PRI-APP-1','PRI-FW'],['DR-APP-1','DR-FW']]){const fw=byName(dr,f);const ip=Object.values(fw.net!.ifaces!).map((i:Any)=>i.ip).find(Boolean);
  const o=runHostSession(dr,rt,byName(dr,s).id,{},`ssh admin@${ip}`).output;assert.match(o,/admin@[\d.]+'s password:/,`${s} → ${f} ${ip}: ${o.slice(0,160)}`);}
});

test('item 3: sdwan-branch, multisite-vpn and dr-pair: plan and build restrict the same devices (the plans found no network to admit before)',()=>{
 for(const id of ['sdwan-branch','multisite-vpn','dr-pair'])for(const v of [undefined,'fortinet']){const p=plan(id,v).board,b=built(plan(id,v,true).board);
  const rp=restricted(p),rb=restricted(b);assert.ok(rp.length>0,`${id}/${v??'default'}: the plan restricts`);
  const nm=(ids:string[])=>ids.map(x=>p.devices.find(d=>d.id===x)!.name).sort();assert.deepEqual(nm(rp),nm(rb),`${id}/${v??'default'}`);} /* by id: the build renames devices as it goes */
});

test('item 3: the plan\'s lists work: a branch PC is refused SSH to its own switch with the lines that admit it; a server logs in',()=>{
 for(const [id,pcN,swN,srvN] of [['sdwan-branch','BR1-PC-1','BR1-SW','HQ-SRV-1'],['multisite-vpn','SITE1-PC-1','SITE1-SW','HQ-SRV-1']] as const){const b=plan(id).board;const rt=createNetRuntime();
  const sw=byName(b,swN),ip=(sw.net!.svis!['1'] as Any).ip;
  const no=runHostSession(b,rt,byName(b,pcN).id,{},`ssh admin@${ip}`).output;assert.match(no,/Connection refused \(access-class MGMT-SSH on the VTY lines\)/,`${id}: ${no.slice(0,200)}`);assert.match(no,/permit host /,`${id}: teaches the admit line`);
  assert.match(runHostSession(b,rt,byName(b,srvN).id,{},`ssh admin@${ip}`).output,/password/i,`${id}: ${srvN} logs in`);}
});

test('item 4: PROTECT-MGMT sits on the same gateway and VLANs in plan and build (small-office, colo-mmr), every vendor',()=>{
 const where=(b:Board)=>net(b).flatMap(d=>{const n=d.net??{};const out:string[]=[];
  for(const [v,x] of Object.entries(n.svis??{}))if((x as Any).aclIn==='PROTECT-MGMT')out.push(`${d.id}:vlan${v}`);
  for(const i of Object.values(n.ifaces??{}))for(const x of Object.values(i.sub??{}))if((x as Any).aclIn==='PROTECT-MGMT')out.push(`${d.id}:vlan${(x as Any).vlan}`);
  if(n.acls?.['PROTECT-MGMT']&&!out.some(o=>o.startsWith(d.id+':')))out.push(`${d.id}:list`);return out;}).sort();
 for(const id of ['small-office','colo-mmr'])for(const v of ['cisco','arista','juniper','aruba','fortinet','unifi']){const p=plan(id,v).board,b=built(plan(id,v,true).board);
  assert.deepEqual(where(b),where(p),`${id}/${v}`);if(id==='small-office'&&v!=='unifi')assert.deepEqual(where(p).map(x=>x.split(':')[1]),['vlan10','vlan20'],`${id}/${v}: the user VLANs on FW-1`);}
});

/* ---- checker round 2: a FortiGate held in state (no FortiOS tree) ---- */
import {planNetwork} from '../src/planner/index.ts';
import {runLiveCli} from '../src/manage.ts';
const PW=/admin@[\d.]+'s password:/,BAD=/none set|refused|timed out/i;
const commercial=()=>planNetwork({tier:'commercial',users:120,wifi:true,voip:true,servers:1,redundancy:'none',vendor:'cisco'} as never).board;
const fwAddr=(fw:Device,outside:boolean)=>{for(const i of Object.values(fw.net!.ifaces!) as Any[]){if(i.ip&&(i.nat==='outside')===outside)return i.ip as string;if(!outside)for(const x of Object.values(i.sub??{}) as Any[])if(x.ip)return x.ip as string;}return '';};
test('checker round 2: an admitted server gets the FortiGate\'s password prompt (it printed "Password required, but none set"), dr-pair and commercial',()=>{
 const rt=createNetRuntime();const dr=plan('dr-pair').board;
 for(const [s,f] of [['PRI-APP-1','PRI-FW'],['DR-APP-1','DR-FW']]){const o=runHostSession(dr,rt,byName(dr,s).id,{},`ssh admin@${fwAddr(byName(dr,f),false)}`).output;assert.match(o,PW,`${s} → ${f}: ${o.slice(0,160)}`);assert.doesNotMatch(o,BAD,`${s} → ${f}`);}
 const b=commercial();const fw=b.devices.find(d=>d.kind==='firewall')!;const srv=b.devices.find(d=>d.kind==='server')!;
 const o=runHostSession(b,rt,srv.id,{},`ssh admin@${fwAddr(fw,false)}`).output;assert.match(o,PW,`commercial ${srv.name} → ${fw.name}: ${o.slice(0,160)}`);assert.doesNotMatch(o,BAD);
});
test('checker round 2: no admin SSH on a state-held FortiGate\'s outside port (it shows `allowaccess ping` there): the internet and an inside host get no answer and no trusted-host teaching',()=>{
 const b=commercial();const rt=createNetRuntime();const fw=b.devices.find(d=>d.kind==='firewall')!;const wan=fwAddr(fw,true);assert.ok(wan,'a WAN address');
 const isp=b.devices.find(d=>/^ISP/.test(d.name))!;let s:Any={mode:'exec',history:[]};let out='';for(const c of ['enable',`ssh -l admin ${wan}`]){const r=runLiveCli(b,isp.id,s,c,rt);s=r.session??s;out=r.output;}
 assert.doesNotMatch(out,/password:|trusted host|To allow this host/i,`ISP → ${fw.name} ${wan}: ${out.slice(0,200)}`);assert.match(out,/timed out/i,out.slice(0,200));
 const srv=b.devices.find(d=>d.kind==='server')!;const o=runHostSession(b,rt,srv.id,{},`ssh admin@${wan}`).output;
 assert.doesNotMatch(o,/password:|trusted host|To allow this host/i,`${srv.name} → ${fw.name} WAN ${wan}: ${o.slice(0,200)}`);
});
test('checker round 2: dr-pair\'s notes say whose servers may log in (not "the management and server networks": its database networks stay out) and that each firewall is managed from its own site',()=>{
 const p=plan('dr-pair');const m=mnote(p);assert.match(m,/no management network is drawn, so only the networks where the admins' servers live \(10\.60\.10\.0, 10\.70\.10\.0: servers that offer a service/);assert.doesNotMatch(m,/only the management and server networks/);
 assert.ok(p.config.some((c:string)=>/each site's firewall is managed from its own site's servers/.test(c)),'the per-site firewall sentence');
 assert.match(mnote(plan('small-office')),/only the management and server networks \(10\.10\.50\.0, 10\.10\.99\.0\) may log in/,'a named management network keeps the old sentence');
});
import {consoleStartCli} from '../src/manage.ts';
test('checker round 3: every outside port of a state-held FortiGate offers no admin SSH, and its display says `allowaccess ping` (sdwan-branch/fortinet BR1-FW / BR2-FW, two circuits each)',()=>{
 const b=plan('sdwan-branch','fortinet').board;const rt=createNetRuntime();const isp=b.devices.find(d=>/^ISP-A/.test(d.name))!;
 for(const n of ['BR1-FW','BR2-FW']){const fw=byName(b,n);const outs=Object.values(fw.net!.ifaces!).filter((i:Any)=>i.nat==='outside'&&i.ip).map((i:Any)=>i.ip as string);assert.ok(outs.length>=2,`${n}: two circuits`);
  for(const ip of outs){let s:Any={mode:'exec',history:[]};let out='';for(const c of ['enable',`ssh -l admin ${ip}`]){const r=runLiveCli(b,isp.id,s,c,rt);s=r.session??s;out=r.output;}
   assert.doesNotMatch(out,/trusted host|To allow this host|password:/i,`ISP → ${n} ${ip}: ${out.slice(0,200)}`);assert.match(out,/timed out/i,`ISP → ${n} ${ip}: ${out.slice(0,200)}`);}
  /* the display agrees: `show full-configuration` gives every outside port `set allowaccess ping` only */
  const cfg=runLiveCli(b,fw.id,consoleStartCli(fw) as Any,'show full-configuration',rt).output;const blocks=cfg.split(/\n\s*next\b/);
  for(const ip of outs){const blk=blocks.find(x=>new RegExp(`set ip ${ip.replace(/\./g,'\\.')} `).test(x))??'';assert.match(blk,/set allowaccess ping\s*$/m,`${n} ${ip} display: ${blk.slice(-200)}`);}}
});
