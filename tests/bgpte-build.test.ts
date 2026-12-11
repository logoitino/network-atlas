/* HANDOFF 8b: in the bgp-te lab, INET (AS 64999, 8.8.8.8: the rest of the internet) is the provider's, like ISP-A / ISP-B. The
   from-scratch board factory-reset it (providerOwned didn't know the name), so the build plan took the blank "Router" next to the
   ISPs for one of our edges and looped on `build:nat:inet` forever, on every vendor. */
import test from 'node:test';import assert from 'node:assert/strict';
import {planScenario} from '../src/planner/index.ts';
import {buildPlan} from '../src/net/build.ts';
import {providerOwned} from '../src/net/topology.ts';
import {providerOwned as guideProviderOwned} from '../src/planner/guide.ts';
type Any=any; // eslint-disable-line @typescript-eslint/no-explicit-any

test('INET is provider-owned: it keeps its config on the from-scratch board, and the build plan sees it as the internet, not our edge',()=>{
 for(const v of [undefined,'arista','juniper','aruba']){const b=planScenario('bgp-te' as never,v?{vendor:v as never}:{},{unconfigured:true}).board;
  const inet=b.devices.find(d=>d.id==='inet')!;assert.equal(inet.name,'INET',`${v??'cisco'}: INET keeps its hostname`);
  assert.ok(providerOwned(inet,b)&&guideProviderOwned(inet),'both providerOwned rules know INET');
  const D=buildPlan(b).design as Any;
  /* Arista / Juniper: EDGE-A/B are switches, and the generic build plan only takes routers / firewalls as edges, so with INET
     correctly the provider's there is no edge and no generic plan (mode 'none', as for their configured boards): better than a loop */
  if(b.devices.find(d=>d.id==='edge-a')!.kind==='switch')assert.equal(D.mode,'none',`${v}: switch edges, no generic build plan`);else assert.ok(D.provider.some((d:Any)=>d.id==='inet'),`${v??'cisco'}: INET is a provider`);
  assert.ok(!D.edges.some((d:Any)=>d.id==='inet'),`${v??'cisco'}: INET is not one of our edges`);}
});

test('the bgp-te build plan finishes: every step applies once and nothing is left',()=>{
 for(const v of [undefined,'arista']){let b=planScenario('bgp-te' as never,v?{vendor:v as never}:{},{unconfigured:true}).board;const seen:string[]=[];
  for(let i=0;i<120;i++){const st=buildPlan(b).steps.find(s=>!s.done&&s.apply);if(!st)break;seen.push(st.id);b=st.apply!(b);}
  const rep=seen.filter((x,i)=>seen.indexOf(x)!==i);assert.deepEqual([...new Set(rep)],[],`${v??'cisco'}: steps applied twice`);
  assert.deepEqual(buildPlan(b).steps.filter(s=>!s.done&&s.apply).map(s=>s.id),[],`${v??'cisco'}: steps left`);assert.ok(!seen.some(x=>/:inet$/.test(x)),`${v??'cisco'}: no step configures INET`);}
});

/* checker round 1: everything that names the learner's gear treats INET as the provider's, like ISP-A / ISP-B */
test('bgp-te guide: no step treats INET as the learner\'s gear, and no copper link between provider routers is called an ISP fiber drop',()=>{
 for(const v of [undefined,'arista','juniper','aruba']){const P=planScenario('bgp-te' as never,v?{vendor:v as never}:{},{unconfigured:true}) as Any;const g:Any[]=P.buildGuide;
  for(const s of g){const text=JSON.stringify([s.title,s.ui??'',s.why??'']);
   if(!/^Verify/.test(s.title))assert.notEqual(s.device,'inet',`${v??'cisco'}: "${s.title}" targets INET`); /* a read-only check from INET (the inbound path seen from outside) is the lab's point */
   if(/label|firmware|upgrade|PSU|failover|rack|console|base settings|save/i.test(s.title))assert.doesNotMatch(text,/\bINET\b/,`${v??'cisco'}: "${s.title}" names INET`);
   if(/fiber/i.test(s.title))assert.doesNotMatch(text,/Cat6/,`${v??'cisco'}: "${s.title}" calls a Cat6 link a fiber drop`);}
  const b=P.board;for(const [x,y] of [['inet','isp-a'],['inet','isp-b'],['isp-a','isp-b']])assert.ok(b.cables.some((c:Any)=>[c.a.device,c.b.device].sort().join()===[x,y].sort().join()),`${v??'cisco'}: provider link ${x}–${y} is pre-cabled`);}
});

test('Doctor: the shipped Arista / Juniper bgp-te labs (two edges, two ISPs) get no "single internet circuit" warning',async()=>{
 const {diagnose}=await import('../src/net/doctor.ts');
 for(const v of [undefined,'arista','juniper','aruba'])assert.deepEqual(diagnose(planScenario('bgp-te' as never,v?{vendor:v as never}:{}).board).findings.filter(f=>/spof-circuit/.test(f.id)).map(f=>f.title),[],v??'cisco');
});

test('Builder next steps on the from-scratch Arista / Juniper bgp-te board never ask to configure a provider\'s router',async()=>{
 const {nextBestActions}=await import('../src/net/advisor.ts');
 for(const v of ['arista','juniper']){const b=planScenario('bgp-te' as never,{vendor:v as never},{unconfigured:true}).board;
  const bad=nextBestActions(b,{limit:100}).filter((a:Any)=>!/^verify:/.test(a.id)&&a.cli?.some((c:Any)=>['isp-a','isp-b','inet'].includes(c.device))||/^svc:.*:(isp-a|isp-b|inet):/.test(a.id));
  assert.deepEqual(bad.map((a:Any)=>a.id),[],v);}
});

test('checker round 2: labelling exactly the cables the label step lists completes it (the providers\' own cables are not the learner\'s)',()=>{
 const P=planScenario('bgp-te' as never,{},{unconfigured:true}) as Any;const st=P.buildGuide.find((s:Any)=>/^Label racks/.test(s.title));
 const listed=new Set((st.ui as string[]).filter(l=>/^Cable label/.test(l)).map(l=>l.replace(/^Cable label \(both ends\): /,'')));
 const prov=(id:string)=>/^(ISP|INET\b)/.test(P.board.devices.find((d:Any)=>d.id===id)?.name??'');
 const b={...P.board,cables:P.board.cables.map((c:Any,i:number)=>prov(c.a.device)&&prov(c.b.device)?c:{...c,label:`L-${i}`})};
 assert.ok(listed.size>0);const r=st.check(b);assert.ok(r.ok,`label every cable except provider↔provider: ${r.detail}`);
});

const plans=async()=>{const {planNetwork,SCENARIOS}=await import('../src/planner/index.ts');const {defaultRequest}=await import('../src/planner/types.ts');const out:[string,Any][]=[];
 for(const t of ['home','small-business','commercial','enterprise','data-center'])for(const v of ['cisco','arista','juniper','aruba','mixed','fortinet'])try{out.push([`${t}/${v}`,planNetwork({...defaultRequest(t as never),vendor:v} as never,{unconfigured:true})]);}catch{/* not every vendor plans every tier */}
 for(const sc of SCENARIOS as Any[])for(const v of [undefined,'arista','juniper','aruba','fortinet'])try{out.push([`${sc.id}/${v??''}`,planScenario(sc.id,v?{vendor:v as never}:{},{unconfigured:true})]);}catch{/* idem */}
 return out;};
test('checker round 2: a provider cable step talks about an ONT / PON / OLT only when there is an ONT or a GPON cable',async()=>{
 const bad:string[]=[];for(const [l,P] of await plans())for(const s of (P.buildGuide??[]) as Any[]){if(s.phase!=='cable'||!/ISP (fiber|handoff)/.test(s.title))continue;const t=JSON.stringify([s.title,s.why,s.verify]);
  if(/\b(ONT|PON|OLT)\b/.test(t)&&!(s.ui as string[]).some(u=>/\bONT\b|GPON|\bPON\b/.test(u)))bad.push(`${l}: ${s.title}`);}
 assert.deepEqual([...new Set(bad)],[]);
});
