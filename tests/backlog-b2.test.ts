/* Backlog B2, management access, plan vs build (Ian, 2026-12-13: "do all of it"; docs/PLAN-backlog-12-13.md, docs/PLAN-open-items-12-13.md).
   2. A server network is recognised by its hosts being servers (not only by a VLAN named SERVERS), in the planner as in the build; a DMZ is not
      a management source (full-build: SRV-1 is the published DMZ server, and FW-1 lets the DMZ start nothing towards the inside but DNS).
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

test('item 2: the planner recognises a server network by its hosts (sdwan HQ-SERVERS, the dr-pair app and database networks), as the build does',()=>{
 const sd=plan('sdwan-branch').board;assert.deepEqual(permits(byName(sd,'BR1-SW')),['10.40.10.0'],'sdwan: the HQ server network (HQ-SRV-1 / -2) may log in');
 const dr=plan('dr-pair').board;assert.deepEqual(permits(byName(dr,'DR-SW')),['10.60.10.0','10.60.20.0','10.70.10.0','10.70.20.0'],'dr-pair: the four server networks');
 /* a network that also holds users stays out (the dual-ISP server shares VLAN 40 with PC4; full-build SRV-2 shares VLAN 10 with PC-1's DHCP pool) */
 for(const v of ['cisco','juniper'])assert.ok(!permits(byName(plan('dual-isp-campus',v).board,'A-SW1')).some(x=>/\.40\.0$/.test(x)),`dual-isp/${v}: the shared server/user VLAN stays out`);
});

test('item 2: full-build: SRV-1\'s DMZ (VLAN 60) is not a management source, because the firewall lets the DMZ start nothing inside but DNS',()=>{
 for(const v of ['cisco','juniper']){const p=plan('full-build',v);const b=p.board;
  for(const d of net(b).filter(x=>mgmtGate(x)))assert.deepEqual(permits(d),['10.0.99.0'],`full-build/${v} ${d.name}`);
  assert.match(p.config.find((c:string)=>/^Management access:/.test(c))??'',/DMZ/,'the management-access note says why the DMZ is left out');}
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
