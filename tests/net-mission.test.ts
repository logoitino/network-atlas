import {budget} from './timing.ts';
/* v46 Mission Guide engine: root causes (dependency-aware, verified by applying the fix), milestone checks, path narration. */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {rootCauses,milestoneStatus,explainPath,goalId,type Check} from '../src/net/mission.ts';
import {planScenario,planNetwork} from '../src/planner/index.ts';
import {defaultRequest} from '../src/planner/types.ts';
import {buildCtx,isHostDev,isRouterDev} from '../src/net/topology.ts';
import {l3vpn,nacLab,mlab,G} from './net-v45-labs.ts';
import {ifc,patchNet,setDev} from './net-v45-kit.ts';
import type {Board} from '../src/board.ts';

const campus=()=>structuredClone(planScenario('dual-isp-campus',{vendor:'cisco'}).board) as Board;

test('explainPath narrates a routed, NATed trip layer by layer: host decision → ARP (HSRP virtual MAC) → access/trunk VLANs → each routing lookup → NAT after routing → delivery',()=>{
 const x=explainPath(campus(),'pc1','8.8.8.8');assert.equal(x.ok,true);const t=x.steps.map(s=>`[${s.layer}] ${s.text}`);
 const idx=(re:RegExp)=>{const i=t.findIndex(s=>re.test(s));assert.ok(i>=0,`${re}\n${t.join('\n')}`);return i;};
 const a=idx(/^\[L3\] PC1 \(192\.168\.1\.11\/24\): 8\.8\.8\.8 is off-subnet — send to my default gateway 192\.168\.1\.1/),b=idx(/^\[ARP\] PC1: ARP — who has 192\.168\.1\.1\? → 192\.168\.1\.1 is at 0000\.0c07\.ac0a/),
  c=idx(/^\[L2\] A-SW1: in GigabitEthernet1\/0\/3 \(access VLAN 10\), switched out GigabitEthernet1\/0\/1 \(802\.1Q tagged\) to D-SW1/),d=idx(/^\[L3\] D-SW1: arrived on Vlan10; routing lookup for 8\.8\.8\.8 → S\* 0\.0\.0\.0\/0/),
  e=idx(/^\[L3\] R1: .*routing lookup for 8\.8\.8\.8/),f=idx(/^\[NAT\] R1: NAT: inside local 192\.168\.1\.11 → inside global/),g=idx(/^\[L3\] ISP-1: delivered/);
 assert.ok(a<b&&b<c&&c<d&&d<e&&e<f&&f<g,'in order');assert.match(x.summary,/2 routed hop\(s\), translated by NAT — reply received/);
 assert.deepEqual(x.steps.map(s=>s.n),x.steps.map((_,i)=>i+1));});

test('explainPath on a broken path ends with the failing step and its reason; inter-VLAN routing on an L3 switch is one routed hop',()=>{
 const b=campus();b.devices.find(d=>d.id==='a-sw1')!.portProfiles!['Cu3']={mode:'access',vlan:20};const x=explainPath(b,'pc1','8.8.8.8');assert.equal(x.ok,false);
 const last=x.steps[x.steps.length-1];assert.equal(last.ok,false);assert.match(x.summary,/^PC1 → 8\.8\.8\.8 fails at/);
 const y=explainPath(campus(),'pc1','server');assert.equal(y.ok,true);assert.ok(y.steps.some(s=>/D-SW1: arrived on Vlan10; routing lookup for 192\.168\.4\.10 → C 192\.168\.4\.0\/24 \(directly connected\) out Vlan40/.test(s.text)),y.steps.map(s=>s.text).join('\n'));});

test('explainPath across an L3VPN shows the VRF lookup and the label operations',()=>{
 const L=l3vpn({wan:true});const x=explainPath(L.b,'ce1','10.2.2.1');assert.equal(x.ok,true);const t=x.steps.map(s=>`[${s.layer}] ${s.text}`).join('\n');
 assert.match(t,/\[L3\] PE1: arrived on GigabitEthernet0\/0\/1 \(VRF A\); routing lookup for 10\.2\.2\.1 → B 10\.2\.2\.0\/24/);assert.match(t,/\[MPLS\] PE1: MPLS push \[\d+, 2\d{4}\]/);assert.match(t,/\[MPLS\] P: MPLS pop/);assert.match(t,/\[MPLS\] PE2: MPLS pop VPN label 2\d{4}/);
 assert.match(x.summary,/across an MPLS core/);});

test('milestoneStatus: every checkpoint kind on the L3VPN, 802.1X and multicast labs — and the right ones flip when broken',()=>{
 const L=l3vpn({wan:true});const checks:Check[]=[{id:'core',kind:'linkUp',a:{device:'pe1'},b:{device:'p'}},{id:'ldp',kind:'neighborUp',device:'p',proto:'ldp',peer:'pe2'},{id:'ospf',kind:'neighborUp',device:'p',proto:'ospf',peer:'pe1'},
  {id:'vrfRoute',kind:'routePresent',device:'pe1',prefix:'10.2.2.0/24',vrf:'A',protocol:'bgp'},{id:'lsp',kind:'labelPath',from:'pe1',to:'pe2'},{id:'reach',kind:'reach',from:'ce1',to:'10.2.2.1'},{id:'best',kind:'bgpBest',device:'ce1',prefix:'10.2.2.0/24',via:'100'},{id:'pe',kind:'neighborUp',device:'ce1',proto:'bgp'}];
 const r=milestoneStatus(L.b,checks);for(const x of r)assert.ok(x.ok,`${x.id}: ${x.detail}`);assert.match(r.find(x=>x.id==='lsp')!.detail,/^PE1 push \[\d+\] → P pop \d+$/);
 ifc(L,'p','Cu2',{mpls:false});const s=new Map(milestoneStatus(L.b,checks).map(x=>[x.id,x]));assert.equal(s.get('ldp')!.ok,false);assert.equal(s.get('lsp')!.ok,false);assert.equal(s.get('reach')!.ok,false);assert.equal(s.get('core')!.ok,true);assert.equal(s.get('ospf')!.ok,true);
 const N=nacLab();const a=milestoneStatus(N.b,[{id:'p1',kind:'authorized',host:'pc1'},{id:'p2',kind:'authorized',host:'pc2'}]);assert.equal(a[0].ok,true);assert.match(a[0].detail,/authorized \(dot1x\) VLAN 20/);assert.equal(a[1].ok,false);
 const M=mlab();const m=milestoneStatus(M.b,[{id:'j',kind:'mcastReceives',host:'rx1',group:G},{id:'s',kind:'mcastReceives',host:'rx1',group:G,source:'src'},{id:'n',kind:'mcastReceives',host:'nm',group:G,source:'src'},{id:'pim',kind:'neighborUp',device:'r2',proto:'pim',peer:'r3'}]);
 assert.deepEqual(m.map(x=>x.ok),[true,true,false,true],JSON.stringify(m));
 patchNet(M,'r3',n=>{delete n.pimRp;});assert.match(milestoneStatus(M.b,[{id:'j',kind:'mcastReceives',host:'rx1',group:G}])[0].detail,/no RP/);});

test('rootCauses: one fault → one root that unblocks its goals (verified by applying the fix); several faults → ordered by layer; a healthy network has none',()=>{
 assert.deepEqual(rootCauses(campus()),[]);
 const b=campus();b.devices.find(d=>d.id==='a-sw1')!.portProfiles!['Cu3']={mode:'access',vlan:20};const r=rootCauses(b);assert.equal(r.length,1);
 assert.equal(r[0].layer,'datalink');assert.equal(r[0].confidence,1);assert.ok(r[0].blocks.length>=3&&r[0].blocks.every(g=>/pc1/.test(g)),r[0].blocks.join(' '));assert.match(r[0].fix!.label,/Put A-SW1 Gi1\/0\/3 in VLAN 10/);
 const c=campus();c.devices.find(d=>d.id==='a-sw1')!.portProfiles!['Cu3']={mode:'access',vlan:20};c.devices.find(d=>d.id==='pc3')!.net!.host!.gateway='192.168.3.200';
 const q=rootCauses(c);assert.equal(q.length,2);assert.deepEqual(q.map(x=>x.layer),['datalink','network']);assert.match(q[1].title,/192\.168\.3\.200/);
 // applying every root's fix clears the board
 let y=c;for(const x of q)y=x.fix!.apply!(y);assert.deepEqual(rootCauses(y),[]);
 assert.equal(goalId({kind:'reach',from:'pc1',to:{ip:'10.0.0.1'}}),'reach:pc1>10.0.0.1');});

test('rootCauses across protocol layers: an MPLS core link without LDP is the root of the VPN goal',()=>{
 const L=l3vpn();ifc(L,'p','Cu2',{mpls:false});const r=rootCauses(L.b);assert.ok(r.length>=1);const v=r.find(x=>/MPLS\/LDP/.test(x.title))!;assert.ok(v,r.map(x=>x.title).join('|'));assert.equal(v.confidence,1);assert.ok(v.blocks.includes('protocol:vpn'));void setDev;});

test('perf: milestoneStatus with 8 mixed checks on the enterprise plan (≈110 devices) stays under 30 ms per edit (median, context already built)',()=>{
 const b=planNetwork(defaultRequest('enterprise')).board as Board;const hosts=b.devices.filter(d=>isHostDev(d)&&d.net?.host),rtrs=b.devices.filter(d=>isRouterDev(d));
 const checks:Check[]=[{id:'l1',kind:'linkUp',a:{device:b.cables[0].a.device},b:{device:b.cables[0].b.device}},{id:'o1',kind:'neighborUp',device:rtrs[0].id,proto:'ospf'},{id:'r1',kind:'reach',from:hosts[0].id,to:hosts[hosts.length-1].id},{id:'r2',kind:'reach',from:hosts[1].id,to:'8.8.8.8'},
  {id:'rt',kind:'routePresent',device:rtrs[0].id,prefix:'0.0.0.0/0'},{id:'l2',kind:'linkUp',a:{device:b.cables[5].a.device},b:{device:b.cables[5].b.device}},{id:'r3',kind:'reach',from:hosts[2].id,to:hosts[3].id},{id:'n2',kind:'neighborUp',device:rtrs[1].id,proto:'ospf'}];
 milestoneStatus(b,checks);const ts:number[]=[];for(let i=0;i<7;i++){const x=structuredClone(b);buildCtx(x);const t0=performance.now();milestoneStatus(x,checks);ts.push(performance.now()-t0);}
 ts.sort((p,q)=>p-q);assert.ok(ts[3]<budget(30),`median ${ts[3].toFixed(1)} ms`);
 const t1=performance.now();milestoneStatus(b,checks);assert.ok(performance.now()-t1<2,'same board revision: cached');});

test('rootCauses puts the physical cause first: an access switch with no uplink cable outranks a wrong gateway, and its fix cables + trunks it',()=>{
 const c=campus();c.cables=c.cables.filter(k=>!((k.a.device==='a-sw2'||k.b.device==='a-sw2')&&(k.a.device.startsWith('d-sw')||k.b.device.startsWith('d-sw'))));c.devices.find(d=>d.id==='pc3')!.net!.host!.gateway='192.168.3.200';
 const r=rootCauses(c);assert.deepEqual(r.map(x=>x.layer),['physical','network']);assert.match(r[0].title,/^A-SW2 has no uplink cable — PC2 cannot reach anything beyond it/);assert.equal(r[0].confidence,1,'the cabling fix verifiably restores PC2');
 const y=r[0].fix!.apply!(c);assert.equal(y.cables.length,c.cables.length+1);assert.ok(milestoneStatus(y,[{id:'g',kind:'reach',from:'pc2',to:'192.168.2.1'}])[0].ok);});

test('v46 QA P1-4: both ISP-facing ports shut on the BGP TE lab — the root cause is the shut link (physical, verified), never "add a static route"',async()=>{
 const {checkSetup}=await import('../src/net/diagnose.ts');const b=structuredClone(planScenario('bgp-te').board) as Board;
 for(const [n,isp] of [['EDGE-A','ISP-A'],['EDGE-B','ISP-B']]){const e=b.devices.find(d=>d.name===n)!,i=b.devices.find(d=>d.name===isp)!;const cb=b.cables.find(c=>(c.a.device===e.id&&c.b.device===i.id)||(c.b.device===e.id&&c.a.device===i.id))!;e.disabled=[...e.disabled,cb.a.device===e.id?cb.a.port:cb.b.port];}
 const r=rootCauses(b);assert.ok(r.length>=1);assert.equal(r[0].layer,'physical');assert.equal(r[0].confidence,1);assert.match(r[0].title,/^EDGE-[AB] Gi0\/0\/0 \(to ISP-[AB]\) is administratively down — CORE-1 loses its route to 8\.8\.8\.8/);
 assert.ok(!r.some(x=>/has no route/.test(x.title)),r.map(x=>x.title).join('|'));assert.equal(r[0].fix!.intents[0].intent,'no-shutdown');
 const all=checkSetup(b).flatMap(d=>d.faults).flatMap(f=>f.fix?.intents??[]);assert.ok(!all.some(i=>i.intent==='static-route'),'no static route proposed');
 assert.deepEqual(rootCauses(r[0].fix!.apply!(b)),[]);});
