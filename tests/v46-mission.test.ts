import {budget} from './timing.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {MISSIONS,missions,startMission,doThisStep,missionDone,milestoneState,milestoneSteps,runChecks,boardOf,newStuck,noteProgress,noteCliError,noteCheckFail,stuckReason,nextHelp,STUCK,rootCauseFirst,unblockFirst,narrate,reflect} from '../src/learn/mission.ts';
import {emptyAcademy} from '../src/learn/academy.ts';
import {planScenario} from '../src/planner/index.ts';

test('missions: 9 builds (8 hard + the complete network), 5–9 milestones each, every milestone has steps or a checkpoint, catalog for the palette',()=>{
 assert.equal(MISSIONS.length,9);const ids=new Set(['full-network','evpn-fabric','dual-isp','bgp-te','mpls-l3vpn','campus-nac','multicast-video','ai-pod','capstone']);for(const m of MISSIONS)assert.ok(ids.has(m.id),m.id);
 for(const m of MISSIONS){const n=m.byRole?missionCount(m.id):m.milestones.length;assert.ok(n>=5&&n<=9,`${m.id}: ${n}`);for(const md of m.milestones)assert.ok(md.goal&&md.why&&md.learned,`${m.id}/${md.id}`);}
 const run=startMission('bgp-te',0);for(let i=0;i<run.defs.length;i++)assert.ok(milestoneSteps(run,i).length>0||(run.defs[i].checks?.length??0)+(run.defs[i].engine?.length??0)>0);
 const cat=missions();assert.equal(cat.length,9);for(const c of cat)assert.ok(c.id&&c.title&&c.scale&&c.difficulty&&c.summary);assert.equal(cat.find(c=>c.id==='capstone')!.scale,'enterprise');
});

for(const m of MISSIONS)test(`mission ${m.id}: "Do this step" completes every milestone on its planned board with every checkpoint green`,()=>{
 let run=startMission(m.id,0);const st0=milestoneState(run,0);assert.equal(st0.done,false,'starts unfinished');let n=0,checks=0;
 while(!missionDone(run)&&n<3000){const st=milestoneState(run,run.current,{tick:false});if(st.done){checks+=st.checks.length;for(const c of st.checks)assert.ok(c.ok,`${m.id}/${st.id}: ${c.detail}`);}
  const r=doThisStep(run);assert.ok(r.did||r.advanced,`${m.id}: stuck at ${st.title} (${st.steps.done}/${st.steps.total}) ${st.checks.filter(c=>!c.ok).map(c=>c.detail).join('; ')}`);run=r.run;n++;}
 assert.ok(missionDone(run),`${m.id} finished`);assert.equal(run.learned.length,run.defs.length,'one lesson per milestone');assert.ok(checks>=1,'engine checkpoints ran');
});

test('stuck detection: no progress, repeated CLI errors, the same failing check — and progress resets it',()=>{
 const t0=1_000_000;let s=newStuck(t0,3);assert.equal(stuckReason(s,t0+60_000),undefined);assert.equal(stuckReason(s,t0+STUCK.noProgressMs),'no-progress');
 s=noteProgress(s,4,t0+STUCK.noProgressMs);assert.equal(stuckReason(s,t0+STUCK.noProgressMs+1000),undefined,'progress resets');
 let e=newStuck(t0);for(let i=0;i<3;i++)e=noteCliError(e,t0+i*10_000);assert.equal(stuckReason(e,t0+30_000),'cli-errors');
 let o=newStuck(t0);for(let i=0;i<3;i++)o=noteCliError(o,t0+i*90_000);assert.equal(stuckReason(o,t0+180_000),undefined,'errors spread over time are not stuck');
 let f=noteCheckFail(newStuck(t0),'checkpoint');assert.equal(stuckReason(f,t0+1),undefined);f=noteCheckFail(f,'checkpoint');assert.equal(stuckReason(f,t0+1),'same-check');
 assert.equal(noteCheckFail(noteCheckFail(newStuck(t0),'a'),'b').failing!.count,1,'a different check starts over');
});

test('adaptive help: one suggestion at a time, escalating nudge → hint → show me → do it; none when not stuck',()=>{
 const run=startMission('dual-isp',0);const t0=5_000_000;let s=newStuck(t0,0);
 assert.equal(nextHelp(run,s,t0+1000).help,undefined,'not stuck: no unsolicited help');
 s={...s,lastProgressAt:t0-STUCK.noProgressMs};const lv:string[]=[];for(let i=0;i<5;i++){const h=nextHelp(run,s,t0);assert.ok(h.help);lv.push(h.help!.level);assert.ok(h.help!.text.length>10);s=h.stuck;}
 assert.deepEqual(lv,['nudge','hint','show','do','do']);
});

test('root cause first: the one fault that unblocks the most, layer-first',()=>{
 const b0=planScenario('dual-isp-campus').board;const b={...b0,devices:b0.devices.map(d=>d.name==='A-SW1'?{...d,power:false}:d)};
 const r=rootCauseFirst(b);assert.ok(r.length>=1);const blocks=r.map(x=>x.blocks.length);assert.ok(r[0].blocks.length>=1);
 const u=unblockFirst(b,'beginner');assert.match(u.text,/Fix this first: A-SW1 is powered off/);
 assert.match(unblockFirst(b0).text,/works/i,'a healthy board has nothing to fix');void blocks;
 const fake=rootCauseFirst(b,()=>[{id:'x',title:'X',layer:'physical',blocks:['a','b'],why:{beginner:'b',expert:'e'}}]);assert.equal(fake[0].key,'x','engine rootCauses() used when given');
});

test('design narration: a layer-by-layer tour with camera focus, and reflections land in the journal',()=>{
 const stops=narrate(planScenario('dual-isp-campus').board,'expert');assert.deepEqual(stops.map(s=>s.layer),['physical','l2','l3','services','security','walk']);
 for(const s of stops){assert.ok(s.text.length>20,s.layer);assert.ok(s.focus.ids.length>=0);}assert.ok(stops[0].focus.ids.length>0&&stops[2].focus.ids.length>0);
 assert.match(stops[2].text,/virtual gateways/);
 const p=reflect(emptyAcademy(),'dual-isp','l2','LACP makes two cables one.',123);assert.equal(p.journal.length,1);assert.match(p.journal[0].lesson,/LACP/);assert.equal(p.journal[0].mine,'LACP makes two cables one.');assert.equal(p.journal[0].ticket,'mission:dual-isp');
 const run=startMission('mpls-l3vpn',0);assert.deepEqual(runChecks(boardOf(run),[{id:'r',kind:'reach',from:'RED-PC-1',to:'10.2.0.10',label:'x'}]).map(c=>c.ok),[false],'unconfigured start board fails the checkpoint');
});

import {packetWalk,whyNotWorking} from '../src/learn/mission.ts';
test('packet walk: layer badges, level-aware wording, the failing hop with its reason, focusable steps; wired into "Why isn’t it working?" and the tour',()=>{
 const b=planScenario('dual-isp-campus').board;const ok=packetWalk(b,'PC1','8.8.8.8','expert');assert.ok(ok.ok&&ok.steps.length>=4,ok.summary);assert.equal(ok.failAt,undefined);
 for(const s of ok.steps){assert.ok(s.badge&&s.text&&s.deviceName);assert.equal(s.focus.kind,'path');assert.ok(s.focus.ids.includes(s.device));}
 assert.ok(ok.steps.some(s=>s.badge==='ARP')&&ok.steps.some(s=>s.badge==='L3'),'technical badges for experts');
 const beg=packetWalk(b,'PC1','8.8.8.8','beginner');assert.ok(beg.steps.some(s=>s.badge==='Find the MAC'||s.badge==='Route'),'plain badges for beginners');assert.ok(beg.steps.every(s=>!/AD \d+, metric/.test(s.text)),'no table detail for beginners');
 assert.ok(ok.steps.some(s=>/AD \d+|metric|via/.test(s.text)),'experts keep the detail');
 const broken={...b,devices:b.devices.map(d=>d.name==='A-SW1'?{...d,power:false}:d)};const bad=packetWalk(broken,'PC1','8.8.8.8','intermediate');assert.equal(bad.ok,false);assert.ok(bad.failAt&&bad.reason,'the failing hop and its reason');
 // "Why isn't it working?" on a milestone whose reachability checkpoint fails: the walk shows where it stops
 let run=startMission('mpls-l3vpn',0);const endIx=run.defs.findIndex(d=>(d.engine??[]).some(c=>c.kind==='reach'));assert.ok(endIx>0);
 while(run.current<endIx){run=doThisStep(run).run;}
 const breakLdp=()=>{const t=run.tracks['mpls-l3vpn']!;t.board=structuredClone(t.board);const p1=t.board.devices.find(d=>d.id==='p-1')!;for(const f of Object.values(p1.net?.ifaces??{}))delete (f as {mpls?:boolean}).mpls;};
 breakLdp();while(milestoneState(run,run.current,{tick:false}).next){const r=doThisStep(run);if(!r.did)break;run=r.run;breakLdp();}
 const w=whyNotWorking(run,'beginner');assert.ok(w.walk,'a packet walk for the failing check');assert.equal(w.walk!.ok,false);assert.match(w.text,/stops at step \d+/);
 const tour=narrate(b,'beginner');const ws=tour.find(s=>s.layer==='walk');assert.ok(ws&&ws.walk&&ws.walk.steps.length>=3,'the tour ends with one packet followed hop by hop');assert.equal(ws!.focus.kind,'path');
});
test('bgpBest checkpoint: CORE-1 prefers EDGE-A for 8.8.8.8 (engine BGP table); the host egress path is still checked by trace',()=>{
 const b=planScenario('bgp-te').board;const [best,out]=runChecks(b,[{id:'best',kind:'bgpBest',device:'CORE-1',prefix:'8.8.8.8/32',via:'EDGE-A',label:'x'},{id:'out',kind:'bgpExit',from:'HOST-1',to:'8.8.8.8',via:'EDGE-A',label:'y'}]);
 assert.ok(best.ok,best.detail);assert.match(best.detail,/best via/);assert.ok(out.ok,out.detail);
 const nb=runChecks(b,[{id:'b2',kind:'bgpBest',device:'CORE-1',prefix:'8.8.8.8/32',via:'EDGE-B',label:'z'}]);assert.equal(nb[0].ok,false,'a different exit is reported as not best');
});

import {buildHowTo as bh2,HOWTO_VARIANTS} from '../src/learn/howtos.ts';
import {initProgress as ip3,assistRest as ar3} from '../src/learn/howto.ts';
import {missionPlan} from '../src/planner/mission.ts';
test('missions follow the planner’s missionPlan: same ordered steps, engine checkpoints with readable names, then the failure drills',()=>{
 for(const id of ['mpls-l3vpn','capstone','dual-isp']){const m=MISSIONS.find(x=>x.id===id)!;const run=startMission(id,0);const plan=missionPlan(m.scenario);
  const flat=run.defs.filter(d=>d.stepIds?.length).flatMap(d=>d.stepIds!);assert.deepEqual(flat,plan.flatMap(p=>p.steps),`${id}: the same ordered steps as missionPlan`);assert.ok(run.defs[0].prep,'prep grouped first');assert.ok(run.defs.every(d=>d.title&&d.goal&&d.learned));}
 let run=startMission('mpls-l3vpn',0);const labels:string[]=[];let n=0;while(!missionDone(run)&&n<500){const st=milestoneState(run,run.current,{tick:false});if(st.done)labels.push(...st.checks.map(c=>c.label));run=doThisStep(run).run;n++;}
 assert.ok(labels.includes('PE-1 ↔ P-1 link up')&&labels.includes('P-2 ↔ PE-2 link up'),labels.join(' | '));assert.ok(labels.some(l=>/P-2 LDP neighbor up/.test(l)));assert.ok(run.defs.at(-1)!.id.endsWith(':drills'));
});
for(const [id,v] of [['bgp-te','arista'],['multicast-video','arista'],['multicast-video','juniper'],['campus-nac','juniper'],['dual-isp','juniper'],['dual-isp','aruba'],['dual-isp','arista']] as const)test(`mission ${id} on ${v}: completes with every checkpoint green`,()=>{
 let run=startMission(id,0,{vendor:v});assert.equal(run.vendor,v);let n=0;while(!missionDone(run)&&n<3000){const st=milestoneState(run,run.current,{tick:false});if(st.done)for(const c of st.checks)assert.ok(c.ok,`${id}/${v} ${st.id}: ${c.label} — ${c.detail}`);const r=doThisStep(run);assert.ok(r.did||r.advanced,`${id}/${v} stuck at ${st.id}`);run=r.run;n++;}assert.ok(missionDone(run));
});
test('vendor variants and the capstone how-to: "Do the rest" completes, drills pass, multicast guides test with iperf',()=>{
 assert.deepEqual(HOWTO_VARIANTS['bgp-te']!.map(x=>x.vendor),['cisco','arista']);assert.deepEqual(HOWTO_VARIANTS['multicast-video']!.map(x=>x.vendor),['cisco','arista','juniper']);assert.deepEqual(HOWTO_VARIANTS['dot1x-nac']!.map(x=>x.vendor),['cisco','juniper']);
 for(const [id,v] of [['bgp-te','arista'],['multicast-video','juniper'],['dot1x-nac','juniper'],['capstone',undefined]] as const){const h=bh2(id,'expert',v?{vendor:v}:{});const b0=h.start!();const r=ar3(h,ip3(h,b0),b0);
  assert.deepEqual(h.steps.filter(s=>!r.progress.done.has(s.id)&&!s.realGear&&!s.extra).map(s=>s.title),[],`${id}/${v??'cisco'}`);for(const d of h.steps.filter(s=>s.id.startsWith('drill:')))assert.ok(d.check!(r.board).ok,`${id}/${v} ${d.title}`);}
 const mc=bh2('multicast-video','expert');assert.ok(mc.steps.some(s=>(s.do.ui??[]).some(u=>/iperf -c 239\.1\.1\.1 -u -T 32/.test(u))),'multicast drill uses iperf');
 const cat=missions();assert.deepEqual(cat.find(c=>c.id==='dual-isp')!.vendors.map(v=>v.id),['cisco','arista','juniper','aruba']);assert.ok(cat.find(c=>c.id==='capstone')!.planned);
});

import {appliedAlready,cliFor,prepareAll,physicalCauses,plannedNameOf,missionDefs,syncBoard} from '../src/learn/mission.ts';
import {runLiveCli as rlc,initialCli as ic} from '../src/manage.ts';
import {createNetRuntime as cnr} from '../src/net/engine.ts';
test('QA v46 P1-1/P1-2: progress follows the live board — typing a step by hand (from a fresh console, enable + lab secret first) advances it',()=>{
 let run=startMission('bgp-te',0);run=prepareAll(run);assert.ok(!run.defs[run.current].prep,'prepare-all lands on the first real milestone');
 // back up: a fresh run, walk to the first CLI base step and type it by hand
 run=startMission('bgp-te',0);let st=milestoneState(run,run.current);let guard=0;while(!(st.next?.do.cli&&/Base settings/.test(st.next.title))&&guard++<200){run=doThisStep(run).run;st=milestoneState(run,run.current);}
 const step=st.next!;const before=st.steps.done;const cli=cliFor(run,step)!;assert.equal(cli.lines[0],'enable','typed lines start in user mode');assert.equal(cli.shown[0].text,'enable');
 let b=boardOf(run);let ses=ic;const rt=cnr();for(const l of cli.lines){const r=rlc(b,cli.device,ses,l,rt);b=r.board;ses=r.session;assert.doesNotMatch(r.output,/% ?(Invalid|Incomplete)|line command/,l);}
 assert.ok(appliedAlready(step,b),'the board now holds what the step configures');run=syncBoard(run,b);const st2=milestoneState(run,run.current);assert.ok(st2.steps.done>before,'progress moved without "Do this step"');assert.notEqual(st2.next?.id,step.id);
 assert.ok(!run.tracks['bgp-te']!.progress.assisted.has(step.id),'typed by the learner: not assisted');
});
test('QA v46 P1-4: an admin-down link is named first; never "add a route" when layer 1 explains it',()=>{
 const b0=planScenario('bgp-te').board;const b={...b0,devices:b0.devices.map(d=>/^EDGE-/.test(d.name)?{...d,disabled:[...d.disabled,'Cu1']}:d)};
 const p=physicalCauses(b)!;assert.ok(p);assert.match(p.text,/EDGE-A .*shut down.*EDGE-B .*shut down/);assert.match(p.text,/no shutdown/);
 const u=unblockFirst(b);assert.doesNotMatch(u.text,/add a route/i);assert.equal(u.cause?.layer,'physical');assert.equal(physicalCauses(b0),undefined,'healthy board: no physical cause');
 let run=startMission('bgp-te',0);const ix=run.defs.findIndex(d=>(d.engine??[]).some(c=>c.kind==='reach')||(d.checks??[]).some(c=>c.kind==='internet'||c.kind==='reach'));assert.ok(ix>0);while(run.current<ix)run=doThisStep(run).run;while(milestoneState(run,run.current,{tick:false}).next)run=doThisStep(run).run;
 const t=run.tracks['bgp-te']!;t.board={...t.board,devices:t.board.devices.map(d=>/^EDGE-/.test(d.name)?{...d,disabled:[...d.disabled,'Cu1']}:d)};
 const w=whyNotWorking(run);assert.match(w.text,/^Fix this first: EDGE-A/);assert.doesNotMatch(w.text,/add a route/i);assert.ok(w.walk,'with the packet walk');
});
test('QA v46 P1-5/P2: every tour stop has a focus; planned names; one milestone count; prep first; unique lessons; no repeated name in walk rows',()=>{
 for(const id of ['bgp-te','mpls-l3vpn','dot1x-nac','multicast-video','capstone']){const b0=planScenario(id as never,{},{unconfigured:true}).board;for(const s of narrate(b0))assert.ok(s.focus.ids.length>0,`${id} ${s.layer}`);for(const s of narrate(planScenario(id as never).board))assert.ok(s.focus.ids.length>0,`${id} built ${s.layer}`);}
 const run=startMission('bgp-te',0);const r=boardOf(run).devices.filter(d=>d.kind==='router');assert.ok(r.some(d=>plannedNameOf(d)==='EDGE-A'),'factory "Router" carries its planned name');
 for(const m of MISSIONS){const c=missions().find(x=>x.id===m.id)!;assert.equal(c.milestones,missionDefs(m).length,m.id);assert.equal(startMission(m.id,0).defs.length,c.milestones,`${m.id}: palette = guide`);
  const d=missionDefs(m);assert.ok(d[0].prep,`${m.id} opens with grouped prep`);assert.equal(new Set(d.map(x=>x.learned)).size,d.length,`${m.id}: lessons unique`);}
 let p=reflect(emptyAcademy(),'bgp-te','bgp-te:prep');p=reflect(p,'bgp-te','bgp-te:prep');assert.equal(p.journal.length,1,'no duplicate journal lesson');
 const w=packetWalk(planScenario('bgp-te').board,'HOST-1','8.8.8.8','expert');for(const s of w.steps)assert.ok(!s.text.startsWith(s.deviceName),`row repeats the name: ${s.deviceName} ${s.text}`);
});

test('v47: tour stops frame their own devices — Security the NAT/firewall/AAA devices, Services the servers, no stop repeats another stop',()=>{
 const nm=(b:ReturnType<typeof boardOf>,ids:string[])=>ids.map(i=>{const d=b.devices.find(x=>x.id===i)!;return plannedNameOf(d)??d.name;}).sort();
 for(const [lbl,b] of [['fresh',boardOf(startMission('dual-isp',0))],['built',planScenario('dual-isp-campus').board]] as const){const t=narrate(b);const by=(l:string)=>t.find(s=>s.layer===l);
  assert.deepEqual(nm(b,by('security')!.focus.ids),['R1','R2'],`${lbl}: security = the NAT edge routers`);
  const keys=t.filter(s=>s.layer!=='walk').map(s=>[...s.focus.ids].sort().join(','));assert.equal(new Set(keys).size,keys.length,`${lbl}: every stop frames something different`);
  assert.ok(by('physical')!.focus.ids.length>by('security')!.focus.ids.length);}
 const nac=planScenario('dot1x-nac').board;const t=narrate(nac);assert.ok(nm(nac,t.find(s=>s.layer==='security')!.focus.ids).includes('RADIUS-1'),'AAA server in Security');assert.ok(nm(nac,t.find(s=>s.layer==='services')!.focus.ids).includes('SRV-1'));
 const bgp=boardOf(startMission('bgp-te',0));for(const s of narrate(bgp).filter(x=>x.layer==='security'||x.layer==='l3'))assert.ok(!nm(bgp,s.focus.ids).some(n=>/^(ISP|INET)/.test(n)),`${s.layer}: providers are not your devices`);
});

import {missionCount} from '../src/learn/mission.ts';
test('v48: missions() is static and instant — milestone counts are computed per mission on first read and cached',()=>{
 let t=Date.now();const c=missions();assert.ok(Date.now()-t<budget(50),`listing took ${Date.now()-t} ms`);assert.equal(c.length,9);assert.equal(missions(),c,'same cached catalogue');
 for(const x of c)assert.ok(x.title&&x.vendors.length>=1&&x.difficulty);
 const one=c.find(x=>x.id==='bgp-te')!;t=Date.now();const n=one.milestones;assert.ok(n>=5);t=Date.now();assert.equal(one.milestones,n);assert.ok(Date.now()-t<5,'second read is cached' /* a cache hit is ~0.001 ms vs ~150 ms cold: strict even under ATLAS_TIME_SCALE */);
 assert.equal(missionCount('bgp-te'),n);assert.equal(startMission('bgp-te',0).defs.length,n,'palette = guide');assert.equal(missionCount('nope'),0);
});
