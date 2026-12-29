import test from 'node:test';
import assert from 'node:assert/strict';
import {startPlace,stageBoard,fullPlace} from '../src/places/build.ts';
import {PLACE_IDS} from '../src/places/types.ts';
import {stageUnconfigured,placeStageTasks,applyPlaceTask,blankInfraDevice} from '../src/places/handsOn.ts';
import {deviceCommandBook} from '../src/learn/deviceCommands.ts';
import {clonePeers,cloneConfigScript,tweakChecklist,checkClonePaste} from '../src/ui/configClone.ts';
import {initialCli,runLiveCli} from '../src/manage.ts';
import {createNetRuntime} from '../src/net/engine.ts';
import {at,type Board} from '../src/board.ts';
import {planScenario} from '../src/planner/scenarios/build.ts';

function runScript(board:Board,deviceId:string,lines:string[]){
 const rt=createNetRuntime();
 let b=board,s=initialCli;
 const bad:string[]=[];
 for(const raw of lines){
  const l=raw.trim();if(!l)continue;
  const r=runLiveCli(b,deviceId,s,l,rt);
  b=r.board;s=r.session;
  if(/invalid input|unrecognized|ambiguous|unknown command|not supported/i.test(r.output))bad.push(`${l} => ${r.output.trim().slice(0,120)}`);
 }
 return {board:b,bad};
}

test('v78: deviceCommandBook groups every Place infrastructure device into explained sections with zero refusal text',()=>{
 for(const id of PLACE_IDS){
  const full=fullPlace(id);
  const infra=full.board.devices.filter(d=>d.name!=='ISP'&&(d.kind==='switch'||d.kind==='router'||d.kind==='firewall'));
  assert.ok(infra.length>=8,`${id} has infra devices`);
  for(const d of infra){
   const book=deviceCommandBook(d);
   assert.ok(book.sections.length>=2,`${id}/${d.name} has sections`);
   assert.ok(book.script.length>=4,`${id}/${d.name} has runnable script`);
   for(const sec of book.sections){
    assert.ok(sec.title&&sec.accomplishes,`section ${sec.id} has title & accomplishes`);
    for(const ln of sec.lines){
     assert.ok(ln.explain.length>10,`line "${ln.cmd}" on ${d.name} has explanation`);
     assert.ok(!/is not a command this/i.test(ln.explain),`no refusal text for "${ln.cmd}" on ${d.name}: ${ln.explain}`);
    }
   }
  }
 }
});

test('v78: deviceCommandBook works on multi-vendor How-To scenarios (SD-WAN, Dual-ISP, BGP TE, EVPN)',()=>{
 for(const sc of ['sdwan-branch','dual-isp-campus','bgp-te','dc-evpn'] as const){
  const plan=planScenario(sc);
  const devs=plan.board.devices.filter(d=>d.kind==='router'||d.kind==='switch'||d.kind==='firewall');
  assert.ok(devs.length>=2,sc);
  for(const d of devs.slice(0,4)){
   const book=deviceCommandBook(d);
   assert.ok(book.sections.length>=1,`${sc}/${d.name} has sections`);
   for(const sec of book.sections)for(const ln of sec.lines){
    assert.ok(!/is not a command this/i.test(ln.explain),`${sc}/${d.name} "${ln.cmd}" => ${ln.explain}`);
   }
  }
 }
});

test('v78: Hands-on Bank rollout — running the explained command book on blanked EDGE-1, CORE-1 and SW-1 turns every live check green',()=>{
 let b=startPlace('bank');
 b=stageUnconfigured('bank',b,'core');
 const coreTasks=placeStageTasks('bank','core',b);
 assert.equal(coreTasks.length,4);
 assert.equal(coreTasks[0].deviceName,'EDGE-1');
 assert.equal(coreTasks[0].mode,'by-hand');
 assert.equal(coreTasks[1].deviceName,'EDGE-2');
 assert.equal(coreTasks[1].mode,'clone');
 assert.equal(coreTasks[1].cloneFromName,'EDGE-1');
 assert.equal(coreTasks[2].deviceName,'CORE-1');
 assert.equal(coreTasks[2].mode,'by-hand');
 assert.equal(coreTasks[3].deviceName,'CORE-2');
 assert.equal(coreTasks[3].mode,'clone');
 assert.equal(coreTasks[3].cloneFromName,'CORE-1');
 assert.ok(coreTasks.every(t=>!t.done),'blank core devices start unchecked');

 // Run EDGE-1 and CORE-1 scripts straight through the live CLI simulator
 for(const t of coreTasks){
  const book=deviceCommandBook(t.target);
  const res=runScript(b,t.deviceId,book.script);
  assert.deepEqual(res.bad,[],`${t.deviceName} CLI errors: ${res.bad.join('; ')}`);
  b=res.board;
 }
 const afterCore=placeStageTasks('bank','core',b);
 for(const t of afterCore){
  assert.ok(t.done,`${t.deviceName} should pass all checks after running its command book: ${JSON.stringify(t.checks)}`);
 }

 // Departments stage: preserves configured cores/edges, stages blank department switches; CORE-2 clones CORE-1, first SW-* is by-hand, remaining SW-* clone from it
 b=stageUnconfigured('bank',b,'departments');
 const deptTasks=placeStageTasks('bank','departments',b);
 const swTasks=deptTasks.filter(t=>t.deviceName.startsWith('SW-'));
 assert.ok(swTasks.length>=4,'multiple department switches');
 assert.equal(deptTasks.find(t=>t.deviceName==='CORE-2')?.cloneFromName,'CORE-1','CORE-2 clones CORE-1');
 assert.equal(swTasks[0].mode,'by-hand','first department switch is by hand');
 assert.ok(swTasks.slice(1).every(t=>t.mode==='clone'&&t.cloneFromId===swTasks[0].deviceId),'rest clone from first department switch');
 // Run first dept switch via CLI and verify
 const firstBook=deviceCommandBook(swTasks[0].target);
 const firstRes=runScript(b,swTasks[0].deviceId,firstBook.script);
 assert.deepEqual(firstRes.bad,[],`dept switch CLI errors: ${firstRes.bad.join('; ')}`);
 b=firstRes.board;
 const afterFirst=placeStageTasks('bank','departments',b).find(t=>t.deviceId===swTasks[0].deviceId)!;
 assert.ok(afterFirst.done,`first dept switch passes checks: ${JSON.stringify(afterFirst.checks)}`);
 // Verify applyPlaceTask completes a task cleanly
 b=applyPlaceTask('bank','departments',b,swTasks[1].deviceId);
 assert.ok(placeStageTasks('bank','departments',b).find(t=>t.deviceId===swTasks[1].deviceId)!.done,'applyPlaceTask completes task');
 // Also verify tunnel & rules stages generate clean runnable scripts on Bank
 const fullRules=stageBoard('bank','rules');
 for(const st of ['tunnel','rules'] as const){
  const prevSt=st==='tunnel'?'datacenter':'tunnel';
  let bt=stageBoard('bank',prevSt);
  const ts=placeStageTasks('bank',st,bt);
  assert.ok(ts.length>=2,`${st} has tasks`);
  for(const t of ts){
   const r=runScript(bt,t.deviceId,deviceCommandBook(t.target).script);
   assert.deepEqual(r.bad,[],`${st}/${t.deviceName} CLI errors: ${r.bad.join('; ')}`);
   bt=r.board;
  }
  const doneNow=placeStageTasks('bank',st,bt);
  for(const t of doneNow)assert.ok(t.done,`${st}/${t.deviceName} checks pass after CLI script: ${JSON.stringify(t.checks)}`);
 }
 assert.ok(fullRules.devices.length>100);
});

test('v78: Load & tweak (configClone) picks best peer, lists exact tweaks, and flags duplicate hostname/IP/VLAN before pasting',()=>{
 const full=stageBoard('bank','departments');
 const core1=full.devices.find(d=>d.name==='CORE-1')!;
 const core2Target=full.devices.find(d=>d.name==='CORE-2')!;
 const core2Blank=blankInfraDevice(core2Target);
 const board:Board={...full,devices:full.devices.map(d=>d.id===core2Target.id?core2Blank:d)};

 const peers=clonePeers(board,core2Blank);
 assert.equal(peers[0].name,'CORE-1','CORE-1 is the top peer to clone onto CORE-2');

 const script=cloneConfigScript(core1);
 assert.match(script,/configure terminal/);
 assert.match(script,/hostname CORE-1/);

 const tweaks=tweakChecklist(core1,core2Blank,core2Target);
 assert.ok(tweaks.some(t=>t.id==='hostname'&&t.suggested==='hostname CORE-2'),'suggests hostname CORE-2');
 assert.ok(tweaks.some(t=>t.id==='rid'),'flags Loopback0 & router-id');
 assert.ok(tweaks.some(t=>t.id==='svi'),'flags SVI IPs');
 assert.ok(tweaks.some(t=>t.id==='fhrp'),'flags HSRP/STP priority');
 assert.ok(tweaks.some(t=>t.id==='dhcp'),'warns to drop duplicate DHCP pools on CORE-2');

 // Untweaked clone must trigger hostname + duplicate IP + HSRP warnings
 const rawWarnings=checkClonePaste(board,core2Blank,core1,script,core2Target);
 assert.ok(rawWarnings.some(w=>/Hostname is still/i.test(w.message)),'warns on unchanged hostname');
 assert.ok(rawWarnings.some(w=>/already used by CORE-1/i.test(w.message)),'warns on duplicate IP');

 // Clean target script for CORE-2 must pass with zero warnings!
 const cleanScript=cloneConfigScript(core2Target);
 const cleanWarnings=checkClonePaste(board,core2Blank,core1,cleanScript,core2Target);
 assert.deepEqual(cleanWarnings,[],`tweaked CORE-2 config should have zero warnings: ${JSON.stringify(cleanWarnings)}`);
 assert.ok(at(board,core2Blank.id));
});
