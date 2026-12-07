/* Mystery faults (v33 polish E1/D2): the picker only chooses faults that can happen on the board, and while one is hidden the
   Health check shows symptoms only — never the cause — with a score that does not read as healthy. */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {campusPreset} from '../src/presets.ts';
import {withRackPower} from '../src/labs.ts';
import {planNetwork} from '../src/planner/index.ts';
import {defaultRequest} from '../src/planner/types.ts';
import {FAULT_CATALOG,applicable,faultTargets,pickMystery,injectFault,setFaultHidden,faultsOf,GIVEAWAY,type Cause} from '../src/net/faults.ts';
import {diagnose} from '../src/net/doctor.ts';
import {nextBestActions} from '../src/net/advisor.ts';
import type {Board} from '../src/board.ts';

const campus=()=>withRackPower(campusPreset());
const rng=(seed:number)=>{let s=seed;return ()=>{s=(s*1103515245+12345)%2147483648;return s/2147483648;};};
const hide=(b:Board)=>setFaultHidden(b,faultsOf(b).at(-1)!.id,true);

test('applicability: BGP flap needs a BGP speaker, fibre faults a fibre cable, duplex copper, FEC a 25G+ optic, PoE a powering switch',()=>{
 const b=campus();
 assert.equal(faultTargets(b,'bgp-flap').length,0,'campus runs no BGP');
 const dc=planNetwork(defaultRequest('data-center')).board;const bgp=faultTargets(dc,'bgp-flap');
 assert.ok(bgp.length>0&&bgp.every(x=>(dc.devices.find(d=>d.id===x.t.device)!.net?.bgp?.neighbors??[]).length>0),'DC eBGP speakers');
 for(const c of ['dirty-connector','bend-radius','mpo-polarity','wavelength-mismatch','unidirectional'] as Cause[])for(const x of faultTargets(b,c))assert.equal(b.cables.find(k=>k.id===x.t.cable)!.media,'fiber',c);
 for(const x of faultTargets(b,'duplex-mismatch')){const cb=b.cables.find(k=>(k.a.device===x.t.device&&k.a.port===x.t.port)||(k.b.device===x.t.device&&k.b.port===x.t.port))!;assert.equal(cb.media,'copper');}
 for(const x of faultTargets(b,'poe-overload')){const sw=b.devices.find(d=>d.id===x.t.device)!;assert.equal(sw.kind,'switch');}
 assert.equal(applicable(b,'ospf-mtu',{device:b.devices.find(d=>d.kind==='switch')!.id,port:'Cu1'}),false,'no OSPF neighbour on an access port');
 assert.equal(applicable(b,'pfc-storm',{device:b.devices.find(d=>d.kind==='switch')!.id}),false,'no RoCE / PFC on a campus');});

test('mystery picker draws only applicable (cause, target) pairs',()=>{
 for(const b of [campus(),planNetwork(defaultRequest('small-business')).board,planNetwork(defaultRequest('data-center')).board]){const r=rng(7);
  for(let i=0;i<150;i++){const m=pickMystery(b,r)!;assert.ok(m,'something to pick');assert.ok(applicable(b,m.cause,m.t),`${m.cause} ${JSON.stringify(m.t)}`);}}});

test('hidden fault: Health shows symptoms only, never the cause; the score is degraded (not "Healthy"); advice gives nothing away',()=>{
 const b=campus();const base=diagnose(b).score;const seen=new Set<Cause>();
 for(const e of FAULT_CATALOG){const ts=faultTargets(b,e.cause);if(!ts.length)continue;seen.add(e.cause);
  const bi=hide(injectFault(b,e.cause,ts[0].t));const d=diagnose(bi);
  assert.ok(d.findings.some(f=>f.id.startsWith('symptom:')&&f.severity==='error'),`${e.cause}: symptom shown`);
  assert.ok(d.score<85&&d.score<=base,`${e.cause}: score ${d.score} (healthy ≥ 85)`);
  const gw=GIVEAWAY[e.cause];const text=d.findings.filter(f=>!f.id.startsWith('symptom:')).map(f=>`${f.title} ${f.detail} ${f.learn??''}`).join('\n');
  assert.ok(!gw.test(text),`${e.cause}: a finding names the cause: ${text.match(gw)?.[0]}`);
  assert.ok(!d.findings.some(f=>f.title.includes(e.title)),`${e.cause}: catalogue title hidden`);
  const sym=d.findings.find(f=>f.id.startsWith('symptom:'))!;assert.ok(!gw.test(sym.detail),`${e.cause}: the suggested checks are first-look commands, not the cause's own`);
  for(const a of nextBestActions(bi,{limit:40}))assert.ok(!gw.test(a.title)&&!gw.test(a.why??''),`${e.cause}: advice hints: ${a.title}`);}
 assert.ok(seen.size>=12,`campus offers ${seen.size} causes`);assert.ok(!seen.has('bgp-flap'));});
