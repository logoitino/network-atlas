/* Backlog batch B5 (docs/PLAN-backlog-12-13.md): learning text, guides, design classification, OSPF network type, Junos NAT.
   1. Citations A276 / A277 / A278 / A237 quote the lines the app types today (the generator tools/gencite2.py is not in this repo,
      so citations.data.ts is edited by hand): each test runs the intent / how-to and compares it with the citation's backticked lines.
   2. colo-mmr: the carrier fibre lands on MMR-PANEL (a passive panel), so its step says to check the cross-connect at the panel.
   3. 8b edge case: an OOB switch with a data uplink into the fabric and a management PC on it keeps an EOS / NX-OS DC a DC.
   4. One-sided `ip ospf network point-to-point`: each end shows its own network type (IOS), and the Doctor names the mismatch.
   5. An MX204 cannot PAT (inline NAT is one-to-one; NAPT needs a services card the fixed MX204 has no slot for): the step says so. */
import test from 'node:test';import assert from 'node:assert/strict';
import {make,ports,type Device} from '../src/board.ts';
import {commandsFor} from '../src/cli/intents.ts';
import {AUDIT_CLAIMS} from '../src/learn/citations.data.ts';
import {buildHowTo,requestFor} from '../src/learn/howtos.ts';
import {buildGuide} from '../src/planner/guide.ts';
import {planScenario,planNetwork} from '../src/planner/index.ts';
import {defaultRequest} from '../src/planner/types.ts';
import {buildPlan} from '../src/net/build.ts';
import {diagnose} from '../src/net/doctor.ts';
import {cli,ifn} from './scenario-net-kit.ts';
import {NETWORK_SPECS} from '../src/specs/network.ts';
type Any=any; // eslint-disable-line @typescript-eslint/no-explicit-any
const claim=(id:string)=>AUDIT_CLAIMS.find(c=>c.id===id)!;
/** the config lines a citation quotes: backticked spans that start like an STP root line */
const quoted=(id:string)=>{const c=claim(id);return [...`${c.claim} ${c.fixed??''}`.matchAll(/`([^`]+)`/g)].map(m=>m[1]).filter(s=>/^(spanning-tree|set protocols)/.test(s));};
const dev=(m:string,net:Any={setupDone:true}):Device=>({...make('switch',0),id:'d',name:'SW1',modelKey:m,net} as Any);
const rootLines=(d:Device)=>((commandsFor(d,'stp-root',{vlan:10},{wrap:false}) as Any).body as string[]).filter(l=>/priority/.test(l));

test('1: citations A276 (EOS), A277 (AOS-CX), A278 (Junos) quote exactly the root lines the stp-root intent types, in each mode',()=>{
 const cases:[string,Device[]][]=[['A276',[dev('arista-720xp-48zc2'),dev('arista-720xp-48zc2',{setupDone:true,stp:{mode:'rapid-pvst'}})]],
  ['A277',[dev('cx-6300m-48lg4c'),dev('cx-6300m-48lg4c',{setupDone:true,stp:{mode:'rapid-pvst'}})]],['A278',[dev('ex4300-48p')]]];
 for(const [id,ds] of cases){const made=new Set(ds.flatMap(rootLines)),q=quoted(id);
  assert.ok(q.length,`${id} quotes a line`);for(const l of q)assert.ok(made.has(l),`${id} quotes \`${l}\`, which the intent no longer types (types: ${[...made].join(' | ')})`);
  for(const l of made)assert.ok(q.includes(l),`${id} does not mention \`${l}\`, which the intent types`);}
});

test('1: citation A237 quotes the Aruba dual-ISP root lines as typed (VLAN 1 is rooted too since HANDOFF 8b)',()=>{
 const h=buildHowTo('dual-isp-campus','expert',{vendor:'aruba'});const made=new Set((JSON.stringify(h.steps).match(/spanning-tree vlan [\d,]+ priority \d+/g)??[]));
 const q=quoted('A237').filter(l=>/vlan/.test(l));assert.ok(q.length,'A237 quotes a per-VLAN line');
 for(const l of q)assert.ok(made.has(l),`A237 quotes \`${l}\`; the how-to types ${[...made].join(' | ')}`);for(const l of made)assert.ok(q.includes(l),`A237 misses \`${l}\``);
});

test('2: colo-mmr, every vendor, plan guide and how-to: the carrier fibre into MMR-PANEL says "check the cross-connect at the panel", never "your edge\'s optic"',()=>{
 for(const v of ['cisco','arista','juniper','aruba'] as const){
  const g=buildGuide(planScenario('colo-mmr' as never,{vendor:v} as never).board).filter(s=>/fiber to the MMR-PANEL/.test(s.title));
  const h=buildHowTo('colo-mmr','expert',{vendor:v}).steps.filter((s:Any)=>/fiber to the MMR-PANEL/.test(s.title)) as Any[];
  assert.equal(g.length,2,`${v}: one guide step per carrier`);assert.equal(h.length,2,`${v}: one how-to step per carrier`);
  for(const s of g)assert.match(String(s.verify),/^Check the cross-connect at the panel/);for(const s of h)assert.match(String(s.expect),/^Check the cross-connect at the panel/);
  assert.doesNotMatch(JSON.stringify([g,h]),/your edge's optic|ISP fiber handoff/,v);}
});

test('3: an EOS / NX-OS DC whose OOB switch also has a data uplink into the fabric, with a management PC on it, stays a DC',()=>{
 for(const v of ['arista','cisco']){const dc=planNetwork({...defaultRequest('data-center'),vendor:v} as never,{unconfigured:true}).board;
  const used=new Set(dc.cables.flatMap((c:Any)=>[`${c.a.device}|${c.a.port}`,`${c.b.device}|${c.b.port}`]));const free=(d:Device)=>ports(d).find(p=>!used.has(`${d.id}|${p}`)&&!/^(Mgmt|Management|Console)/i.test(p))!;
  const oob=dc.devices.find((d:Any)=>d.id==='mgmt-sw-1')!;
  /* a fabric switch (two or more data links to switches) that is not the OOB switch takes the extra uplink */
  const leaf=dc.devices.find((d:Any)=>d.kind==='switch'&&d.id!==oob.id&&dc.cables.filter((c:Any)=>[c.a.device,c.b.device].includes(d.id)).length>=3)!;
  const b={...dc,devices:dc.devices.map((d:Any)=>d.id==='nms-1'?{...d,kind:'workstation'}:d),cables:[...dc.cables,{...dc.cables[0],id:'oob-uplink',a:{device:oob.id,port:free(oob)},b:{device:leaf.id,port:free(leaf)},type:'cat6a-ethernet'}]};
  assert.equal((buildPlan(b).design as Any).mode,'dc',`data-center/${v}: OOB switch with a data uplink to ${leaf.name} + a management PC`);}
});

test('4: one-sided `ip ospf network point-to-point` — the configured end shows POINT_TO_POINT, the other BROADCAST; the Doctor names the mismatch',async()=>{
 const K=await import('./net-v45-kit.ts');
 const L=K.newLab();K.rtr(L,'R1');K.rtr(L,'R2');K.wire(L,'R1','Cu1','R2','Cu1','10.0.12.0');
 for(const [id,rid] of [['r1','1.1.1.1'],['r2','2.2.2.2']])K.ospf(L,id,rid,[['10.0.12.0','0.0.0.3']]);
 const i1=ifn(L,'r1','Cu1'),i2=ifn(L,'r2','Cu1');
 assert.ok(!diagnose(L.b).findings.some(f=>/ospf-nettype/.test(f.id)),'no finding while both ends are broadcast');
 cli(L,'r1',['configure terminal',`interface ${i1}`,'ip ospf network point-to-point','end']);
 assert.match(cli(L,'r1',[`show ip ospf interface ${i1}`]),/Network Type POINT_TO_POINT/,'R1 is configured point-to-point and says so');
 assert.match(cli(L,'r2',[`show ip ospf interface ${i2}`]),/Network Type BROADCAST/,'R2 keeps the default broadcast type');
 assert.match(cli(L,'r1',['show ip ospf neighbor']),/FULL\/\s*-\s/,'a point-to-point interface lists its neighbour with no DR role');
 assert.match(cli(L,'r2',['show ip ospf neighbor']),/FULL\/(DR|BDR)/,'the broadcast end still runs its DR election');
 const f=diagnose(L.b).findings.find(x=>/^l3:ospf-nettype:/.test(x.id));assert.ok(f,'Doctor: network-type mismatch');
 assert.match(f!.title,/network type mismatch/i);assert.match(f!.title,/POINT_TO_POINT/);assert.match(f!.title,/BROADCAST/);assert.match(f!.detail,/DR/);
 const fx=f!.fix!.cli![0];assert.equal(fx.device,'r2','fix: the same type on the broadcast end');assert.ok(fx.lines.includes(' ip ospf network point-to-point'));
 const M=structuredClone(L.b);cli(L,'r2',fx.lines);assert.ok(!diagnose(L.b).findings.some(x=>/ospf-nettype/.test(x.id)),'the typed fix runs and clears it');
 assert.match(cli(L,'r2',[`show ip ospf interface ${i2}`]),/Network Type POINT_TO_POINT/);
 assert.ok(!diagnose(f!.fix!.apply!(M)).findings.some(x=>/ospf-nettype/.test(x.id)),'the one-click fix stores what the typed line stores');
});

test('5: the MX204 NAT step gives the platform reason (no PAT without a services card), not "not modelled"; the Junos nat intent agrees',()=>{
 const b=planScenario('full-build',requestFor('juniper') as never,{unconfigured:true}).board;const st=buildPlan(b).steps.find(x=>x.id.startsWith('build:nat:'))!;
 assert.equal(b.devices.find(x=>x.id===st.device)!.modelKey,'mx204');
 assert.doesNotMatch(st.why,/not model/i,'the reason is the platform, not the lab');assert.match(st.why,/MX204/);assert.match(st.why,/services card/);assert.match(st.why,/one address to one address/);assert.match(st.why,/SRX|firewall/);
 const mx:Any={...make('router',0),id:'m',name:'EDGE',modelKey:'mx204',net:{setupDone:true}};const r=commandsFor(mx,'nat-pat',{}) as Any;
 assert.ok(r.unsupported??r.u??r.kind==='unsupported',JSON.stringify(r));
 const nat=NETWORK_SPECS['mx204']!.features!.nat as Any;assert.doesNotMatch(String(nat.note),/Carrier-grade/,'the MX204 feature card agrees: no CGNAT without a card');assert.match(String(nat.note),/one-to-one/);assert.doesNotMatch(JSON.stringify(r),/not on this EX\/QFX\/MX lab model/);assert.match(JSON.stringify(r),/services card/);
});

/* ---- checker round 1 (NO-GO on 46333e1) ---- */
test('checker 1: an EOS campus whose access switch takes both firewall Mgmt ports, with two PCs and one uplink, stays a campus (users count against the OOB rule)',()=>{
 let n=0;const D=(kind:Any,model:string,id:string)=>({...make(kind,n++),id,name:id.toUpperCase(),modelKey:model,net:{setupDone:true}} as Any);
 const devs=[D('switch','arista-7050cx3-32s','core1'),D('switch','arista-7050cx3-32s','core2'),D('switch','arista-720xp-48zc2','acc1'),D('workstation','optiplex-7010t','pc1'),D('workstation','optiplex-7010t','pc2'),D('firewall','fortigate-100f','fw1'),D('firewall','fortigate-100f','fw2'),D('router','c8300-2n2s-4t2x','isp')];
 devs.find(d=>d.id==='isp').name='ISP';const P=(id:string)=>ports(devs.find(d=>d.id===id));const fwM=P('fw1').find((p:string)=>/^(Mgmt|Management)/i.test(p))!;
 let k=0;const C=(a:string,pa:string,b:string,pb:string)=>({id:'c'+(k++),a:{device:a,port:pa},b:{device:b,port:pb},type:'cat6a-ethernet'});const a=P('acc1'),c1=P('core1'),c2=P('core2'),f1=P('fw1');
 const cables=[C('core1',c1[0],'core2',c2[0]),C('core1',c1[1],'core2',c2[1]),C('acc1',a[0],'core1',c1[2]),C('pc1',P('pc1')[0],'acc1',a[1]),C('pc2',P('pc2')[0],'acc1',a[2]),C('fw1',fwM,'acc1',a[3]),C('fw2',fwM,'acc1',a[4]),C('fw1',f1[0],'core1',c1[3]),C('fw2',f1[0],'core2',c2[3]),C('fw1',f1[1],'isp',P('isp')[0]),C('fw2',f1[1],'isp',P('isp')[1])];
 assert.equal((buildPlan({version:1,racks:[],devices:devs,cables} as Any).design as Any).mode,'campus','2 Mgmt peers do not outnumber 1 uplink + 2 PCs');
});

test('checker 3: the MX204 NAT step title does not promise PAT on the MX204',()=>{
 const b=planScenario('full-build',requestFor('juniper') as never,{unconfigured:true}).board;const st=buildPlan(b).steps.find(x=>x.id.startsWith('build:nat:'))!;const e=b.devices.find(x=>x.id===st.device)!;
 assert.doesNotMatch(st.title,/NAT overload \(PAT\) on/);assert.match(st.title,/SRX or the firewall/);assert.ok(st.title.includes(e.name));
 const c=planScenario('full-build',requestFor('cisco') as never,{unconfigured:true}).board;assert.match(buildPlan(c).steps.find(x=>x.id.startsWith('build:nat:'))!.title,/^NAT overload \(PAT\) on /,'IOS keeps its title');
});

test('checker 4: when the broadcast end cannot take `ip ospf network point-to-point` (Junos), the fix removes it from the IOS end',async()=>{
 const K=await import('./net-v45-kit.ts');
 const L=K.newLab();K.rtr(L,'R1');K.rtr(L,'R2','mx204');K.wire(L,'R1','Fo1','R2','Fo1','10.0.12.0'); /* SFP+ both ends: the MX204 has no copper data port to pair with */
 for(const [id,rid] of [['r1','1.1.1.1'],['r2','2.2.2.2']])K.ospf(L,id,rid,[['10.0.12.0','0.0.0.3']]);
 const i1=ifn(L,'r1','Fo1');cli(L,'r1',['configure terminal',`interface ${i1}`,'ip ospf network point-to-point','end']);
 const f=diagnose(L.b).findings.find(x=>/^l3:ospf-nettype:/.test(x.id));assert.ok(f,'mismatch named');
 const fx=f!.fix?.cli?.[0];assert.ok(fx,'a fix is offered');assert.equal(fx!.device,'r1','on the IOS (point-to-point) end');assert.ok(fx!.lines.includes(' no ip ospf network point-to-point'),fx!.lines.join(' | '));
 const M=structuredClone(L.b);cli(L,'r1',fx!.lines);assert.ok(!diagnose(L.b).findings.some(x=>/ospf-nettype/.test(x.id)),'the typed fix clears it');
 assert.ok(!diagnose(f!.fix!.apply!(M)).findings.some(x=>/ospf-nettype/.test(x.id)),'the one-click fix too');
});

test('checker 5: no Junos MX / PTX feature card promises carrier-grade NAT',async()=>{
 const {FS_JUNOS_MX}=await import('../src/specs/features.ts');const {SITE_HARDWARE_SPECS:S}=await import('../src/specs/siteHardware.ts') as Any;
 assert.doesNotMatch(String((FS_JUNOS_MX.nat as Any).note),/Carrier-grade/);assert.match(String((FS_JUNOS_MX.nat as Any).note),/one-to-one/);
 for(const k of ['mx304','ptx10008']){assert.ok(S[k],k);assert.doesNotMatch(JSON.stringify(S[k].features.nat),/Carrier-grade/,k);}
 assert.equal(S.ptx10008.features.nat.s,'no','a core router: no NAT');
});

test('checker 6 / 7: A278 says its 24k form rests on knowledge; A201 quotes the EOS root lines the app types (vlan-id in rapid-pvst, mst 0 in MSTP)',()=>{
 assert.match(String(claim('A278').fixed),/page title/);assert.match(String(claim('A278').fixed),/knowledge/);
 const how=JSON.stringify(buildHowTo('dual-isp-campus','expert',{vendor:'arista'}).steps);const made=new Set([...rootLines(dev('arista-720xp-48zc2')),...(how.match(/spanning-tree vlan-id [\d,]+ priority \d+/g)??[])]);
 const q=quoted('A201');assert.ok(q.some(l=>/vlan-id/.test(l))&&q.some(l=>/mst 0/.test(l)),q.join(' | '));for(const l of q)assert.ok(made.has(l),`A201 quotes \`${l}\`, which the app does not type`);
});

/* ---- checker round 2 (NO-GO on 5ff1111) ---- */
test('checker A: a small EOS DC (two leaves with a server each, an OOB switch with both Mgmt0s, a jump PC and an NMS, no uplink) stays a DC',()=>{
 let n=0;const D=(kind:Any,model:string,id:string)=>({...make(kind,n++),id,name:id.toUpperCase(),modelKey:model,net:{setupDone:true}} as Any);
 const devs=[D('switch','arista-7050cx3-32s','leaf1'),D('switch','arista-7050cx3-32s','leaf2'),D('switch','arista-720xp-48zc2','oob1'),D('server','poweredge-r760','srv1'),D('server','poweredge-r760','srv2'),D('workstation','optiplex-7010t','jump'),D('server','poweredge-r760','nms')];
 const P=(id:string)=>ports(devs.find(d=>d.id===id));const M=(id:string)=>P(id).find((p:string)=>/^(Mgmt|Management)/i.test(p))!;
 let k=0;const C=(a:string,pa:string,b:string,pb:string)=>({id:'c'+(k++),a:{device:a,port:pa},b:{device:b,port:pb},type:'cat6a-ethernet'});const l1=P('leaf1'),l2=P('leaf2'),o=P('oob1');
 const cables=[C('leaf1',l1[0],'leaf2',l2[0]),C('leaf1',l1[1],'leaf2',l2[1]),C('srv1',P('srv1')[0],'leaf1',l1[2]),C('srv2',P('srv2')[0],'leaf2',l2[2]),C('leaf1',M('leaf1'),'oob1',o[0]),C('leaf2',M('leaf2'),'oob1',o[1]),C('jump',P('jump')[0],'oob1',o[2]),C('nms',P('nms')[0],'oob1',o[3])];
 assert.equal((buildPlan({version:1,racks:[],devices:devs,cables} as Any).design as Any).mode,'dc','an OOB switch with no switch data link stays OOB, however many hosts sit on it');
});

test('checker B: Check setup on the Juniper full-build before NAT does not promise PAT on the MX204 and has no dangling " — ."',async()=>{
 const {applyGuide}=await import('../src/planner/guide.ts');const {checkSetup}=await import('../src/net/diagnose.ts');
 const faults=(v:string)=>{const b0=planScenario('full-build',requestFor(v as never) as never,{unconfigured:true}).board;const steps=buildPlan(b0).steps;
  const {board}=applyGuide(b0,steps,undefined,{phases:[...new Set(steps.map(s=>s.phase))].filter(p=>p!=='nat') as never});return checkSetup(board).flatMap(d=>d.faults).filter((f:Any)=>/^No NAT on/.test(f.title)) as Any[];};
 const j=faults('juniper');assert.ok(j.length,'the missing NAT is found');
 for(const f of j){assert.doesNotMatch(f.why.expert,/ — \.$/);assert.doesNotMatch(f.why.expert,/needs inside\/outside NAT with port overload/);assert.match(f.why.expert,/MX204 cannot PAT/);assert.match(f.why.expert,/SRX or the firewall/);
  assert.doesNotMatch(String(f.fix?.label),/Configure NAT overload/);assert.match(String(f.fix?.label),/stand-in/);}
 for(const f of faults('cisco'))assert.match(f.why.expert,/needs inside\/outside NAT with port overload \(PAT\) — \S/,'IOS keeps its PAT line');
});

test('checker C: no Junos feature card says "Inline IPsec on MX204" except where it is the MX204\'s own; the PTX core router has none',async()=>{
 const {FS_JUNOS_MX}=await import('../src/specs/features.ts');const {SITE_HARDWARE_SPECS:S}=await import('../src/specs/siteHardware.ts') as Any;
 assert.doesNotMatch(String((FS_JUNOS_MX.ipsec as Any).note),/MX204/,'the shared MX card names no model');
 assert.doesNotMatch(JSON.stringify(S.mx304.features.ipsec),/MX204/);assert.equal(S.ptx10008.features.ipsec.s,'no');
});
