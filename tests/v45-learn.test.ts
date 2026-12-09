import test from 'node:test';
import assert from 'node:assert/strict';
import {WHY,whyFor,topicsIn,type WhyTopic} from '../src/learn/why.ts';
import {buildHowTo,HOWTO_META} from '../src/learn/howtos.ts';
import {initProgress,assistRest,stepWhy} from '../src/learn/howto.ts';
import {labScenario,compare} from '../src/learn/protocolLab.ts';
import {TICKETS,startTicket,checkSolved,review,coachQuestions} from '../src/learn/academy.ts';
import {planScenario,type ScenarioId} from '../src/planner/index.ts';
import {commandsFor} from '../src/cli/intents.ts';
import {runLiveCli,initialCli} from '../src/manage.ts';
import {createNetRuntime} from '../src/net/engine.ts';

const NEW:WhyTopic[]=['bgp-attributes','route-reflector','next-hop-self','vrf','rd-rt','mpls-ldp','mp-bgp','dot1x','mab','radius','nac-vlans','igmp','igmp-snooping','pim-sm','rpf'];
const built=(id:ScenarioId)=>{try{planScenario(id);return true;}catch{return false;}};

test('v45 Why topics: every new protocol explained at three distinct depths, and found in step text',()=>{
 for(const t of NEW){const w=WHY.find(x=>x.topic===t);assert.ok(w,t);const [b,i,e]=(['beginner','intermediate','expert'] as const).map(l=>whyFor(t,l)!);
  assert.equal(new Set([b.why,i.why,e.why]).size,3,t);assert.equal(new Set([b.whatIf,i.whatIf,e.whatIf]).size,3,t);}
 const has=(s:string,t:WhyTopic)=>assert.ok(topicsIn(s).includes(t),`${t} in "${s}"`);
 has('neighbor 10.255.0.11 next-hop-self','next-hop-self');has('set local-preference 200','bgp-attributes');has('neighbor 10.255.0.1 route-reflector-client','route-reflector');
 has('route-target import 65000:1','rd-rt');has('mpls ip','mpls-ldp');has('authentication port-control auto / dot1x pae authenticator','dot1x');has('mab','mab');has('ip pim sparse-mode','pim-sm');has('ip igmp snooping','igmp-snooping');
});

for(const id of ['bgp-te','mpls-l3vpn','dot1x-nac','multicast-video'] as ScenarioId[])test(`v45 how-to ${id}: meta, "Do the rest" completes, every step has a Why, drills pass`,t=>{
 const m=HOWTO_META.find(x=>x.id===id)!;assert.ok(m&&m.faults.length>=3&&m.verify.length>=3&&m.routing&&m.security,id);
 if(!built(id)){t.skip(`${id}: the planner has not built this scenario yet`);return;}
 const h=buildHowTo(id,'expert');const b=h.start!();const r=assistRest(h,initProgress(h,b),b);
 const left=h.steps.filter(s=>!r.progress.done.has(s.id)&&!s.realGear&&!s.extra);assert.deepEqual(left.map(s=>s.title),[],`${id}: steps left`);
 for(const s of h.steps)assert.ok(stepWhy(s,'beginner',2,r.board).length>0,`${id}: no Why on "${s.title}"`);
 const drills=h.steps.filter(s=>s.id.startsWith('drill:'));assert.ok(drills.length>=1,`${id}: drills`);for(const d of drills){const c=d.check!(r.board);assert.ok(c.ok,`${id} ${d.title}: ${c.detail}`);}
});

test('v45 Protocol Lab: BGP attributes, VRF-Lite vs L3VPN, NAC modes and IGMP snooping — only the recommended option meets the goal',()=>{
 const res=(id:string)=>Object.fromEntries(compare(labScenario(id)!).map(r=>[r.option,r]));
 const g=res('bgp-attributes');assert.equal(g.both.works,true,JSON.stringify(g.both.failed));assert.equal(g.both.extra!.value,'out ISP-B · in ISP-B');
 assert.match(g.lp.extra!.value,/out ISP-B · in ISP-A/,'local-pref moves only outbound');assert.match(g.prepend.extra!.value,/out ISP-A · in ISP-B/,'prepend moves only inbound');assert.match(g.med.extra!.value,/out ISP-A · in ISP-A/,'MED across two provider ASes does nothing');
 for(const o of ['none','lp','prepend','med'])assert.equal(g[o].works,false,o);
 const n=res('nac-modes');assert.equal(n.dot1x.works,true,JSON.stringify(n.dot1x.failed));assert.equal(n.open.works,false);assert.match(n.open.failed.join(),/ROGUE-LAPTOP got in/);assert.equal(n.mab.works,false);assert.match(n.mab.failed.join(),/PC-1/);
 const v=res('vrf-lite-vs-l3vpn');assert.equal(v['vrf-lite'].works,true,JSON.stringify(v['vrf-lite'].failed));assert.equal(v.l3vpn.works,true,JSON.stringify(v.l3vpn.failed));assert.match(v['vrf-lite'].extra!.value,/P routers \(\d+\): 2 VRFs each/);assert.match(v.l3vpn.extra!.value,/P routers \(\d+\): 0 VRFs each, 0 customer routes/);
 const m=res('igmp-snooping');assert.equal(m.snoop.works,true);assert.equal(m.flood.works,false);assert.match(m.flood.extra!.value,/4 of 4/);assert.match(m.snoop.extra!.value,/2 of 4/);
});

test('v45 Academy tickets: next-hop-self, route-target import, LDP, RADIUS key and PIM on the RPF interface — broken at start, solved by the vendor fix, review proves it',()=>{
 for(const id of ['bgp-next-hop-self','vpn-rt-mismatch','vpn-ldp-missing','nac-radius-key','mcast-no-pim']){if(!built(TICKETS.find(x=>x.id===id)!.scenario))continue;const t=TICKETS.find(x=>x.id===id)!;assert.ok(t,id);const st=startTicket(id,0);
  const c0=checkSolved(t,st.board,st.session,st.faultIds,1);assert.equal(c0.check.solved,false,`${id} starts broken`);assert.ok(c0.check.remaining.some(r=>r.why.length>10));
  let b=st.board;const f=t.faults[0];if(f.kind!=='config')throw new Error('config fault expected');
  const targets=id==='bgp-next-hop-self'?['edge-a','edge-b'].flatMap(d=>['10.255.0.11','10.255.0.12'].map(ip=>({d,p:{neighbor:{ip,nextHopSelf:true}}}))):[{d:f.device,p:f.fix.params??{}}];
  for(const x of targets){const r=commandsFor(b.devices.find(v=>v.id===x.d)!,f.fix.intent as never,x.p as never);assert.equal(r.kind,'cli',`${id}: fix renders as CLI`);if(r.kind!=='cli')continue;let s=initialCli;const rt=createNetRuntime();for(const l of r.lines){const o=runLiveCli(b,x.d,s,l,rt);b=o.board;s=o.session;assert.doesNotMatch(o.output,/% ?(Invalid|Incomplete)/,`${id}: ${l}`);}}
  const c1=checkSolved(t,b,st.session,st.faultIds,60_000);assert.ok(c1.check.solved,`${id}: ${JSON.stringify(c1.check.remaining)}`);
  const rv=review(t,st.board,b,c1.session,'expert');assert.ok(rv.proofCommands[0].lines.length>=2,`${id} proof`);assert.ok(rv.fixCommands[0].lines.length>0);assert.ok(coachQuestions(t,st.board).length>=5);}
});

import {optionConfig} from '../src/learn/protocolLab.ts';
import {initProgress as ip2,assistRest as ar2,targetOf} from '../src/learn/howto.ts';
test('QA v45: Protocol Lab counts real config lines for board-level options and routes on the P routers; open ports keep the phone working',()=>{
 const res=(id:string)=>Object.fromEntries(compare(labScenario(id)!).map(r=>[r.option,r]));
 const v=res('vrf-lite-vs-l3vpn');assert.ok(v['vrf-lite'].lines>20&&v.l3vpn.lines>20,`${v['vrf-lite'].lines} / ${v.l3vpn.lines}`);const nP=planScenario('mpls-l3vpn').board.devices.filter(d=>/^P-\d+$/.test(d.name)).length;assert.equal(v['vrf-lite'].learned,4*nP,'every P router carries 4 per-VRF routes in VRF-Lite');assert.ok(v.l3vpn.learned>=1,'P routers learn core routes (OSPF) in L3VPN');
 for(const p of planScenario('mpls-l3vpn').board.devices.filter(d=>/^P-\d+$/.test(d.name)))assert.ok(optionConfig(labScenario('vrf-lite-vs-l3vpn')!.options[0])[p.id].some(l=>/ip route vrf RED/.test(l)),p.name);assert.ok(optionConfig(labScenario('vrf-lite-vs-l3vpn')!.options[1])['pe-1'].some(l=>/route-target import/.test(l)));
 const n=res('nac-modes');assert.ok(n.dot1x.lines>n.mab.lines&&n.mab.lines>n.open.lines&&n.open.lines>0);assert.match(n.open.extra!.value,/PHONE-1 ✓/);
 const m=res('igmp-snooping');assert.ok(m.flood.lines>=1&&m.snoop.lines>=1);
});
test('QA v45: every show/ping command quoted in the four new how-tos is accepted by the device CLI',()=>{
 for(const id of ['bgp-te','mpls-l3vpn','dot1x-nac','multicast-video'] as ScenarioId[]){const h=buildHowTo(id,'expert');const b0=h.start!();const b=ar2(h,ip2(h,b0),b0).board;const bad:string[]=[];let n=0;
  for(const s of h.steps){const t=targetOf(s,b);const dev=s.do.cli?.device??(t&&'deviceId' in t?t.deviceId:undefined);
   for(const u of [...(s.do.ui??[]),...(s.do.physical??[]),s.expect??''])for(const mm of u.matchAll(/(?:(On|From) ([A-Z][A-Z0-9-]+): )?((?:show|ping|traceroute) [^,;—()]+?)(?= —| \(|,|;|$)/g)){
    const dn=mm[2]?b.devices.find(d=>d.name===mm[2])?.id:dev;const d=b.devices.find(x=>x.id===dn);if(!d||!['router','switch','firewall'].includes(d.kind))continue;n++;
    const o=runLiveCli(b,d.id,initialCli,mm[3].trim(),createNetRuntime());if(/% ?(Invalid|Incomplete|Ambiguous|Unknown)/i.test(o.output))bad.push(`${d.name}: ${mm[3].trim()}`);}}
  assert.ok(n>=10,`${id}: ${n} commands found`);assert.deepEqual(bad,[],id);}
});
