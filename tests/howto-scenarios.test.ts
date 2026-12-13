import test from 'node:test';
import assert from 'node:assert/strict';
import {buildHowTo} from '../src/learn/howtos.ts';
import {initProgress,tickProgress} from '../src/learn/howto.ts';
import {planScenario,type ScenarioId} from '../src/planner/index.ts';
import {runRemainingSteps} from '../src/ui/guideRunner.ts';
import {createNetRuntime} from '../src/net/engine.ts';

/* Every how-to scenario end to end: the unconfigured start board, every guide step typed into the device consoles /
   host shells (as a learner would), then every guide check must tick from the board. (home and small-office run in
   tests/howto.test.ts with more detail.) */
for(const id of ['sdwan-branch','app-hosting','campus','multisite-vpn','dc-evpn','ai-pod','colo-mmr','dr-pair','dual-isp-campus'] as ScenarioId[])
 test(`how-to ${id}: typing every guide step rebuilds it and every check ticks`,()=>{
  const h=buildHowTo(id,'expert'),b0=h.start!(),p=initProgress(h,b0);
  assert.ok(h.steps.some(s=>s.realGear),'names what real gear does that the lab does not');
  const r=runRemainingSteps(b0,planScenario(id,{},{unconfigured:true}).buildGuide??[],new Set(),createNetRuntime(),new Map());
  assert.deepEqual(r.problems.map(x=>x.reason.slice(0,120)),[]);
  const p2=tickProgress(h,p,r.board);
  assert.deepEqual(h.steps.filter(s=>s.check&&!s.realGear&&!p2.done.has(s.id)&&!(s.onDemand&&s.check(r.board).ok)).map(s=>`${s.title}: ${s.check!(r.board).detail}`),[]);
 });

test('N7: the dual-ISP "root on an access switch" fault fix is in each variant\'s own commands (the stp-root intent)',async()=>{
 const {stpPriority}=await import('../src/net/topology.ts');const {commandsFor}=await import('../src/cli/intents.ts');
 const fix=(v:'cisco'|'arista'|'juniper'|'aruba')=>{const h=buildHowTo('dual-isp-campus','expert',{vendor:v});return {h,f:h.meta.faults.find(x=>x.title==='Spanning-tree root on an access switch')!.fix};};
 assert.equal(fix('cisco').f,'no spanning-tree vlan 1-4094 priority on the access switch that took the root, then spanning-tree vlan 10-40 root primary on D-SW1, secondary on D-SW2.'); /* B3: the drill's priority 0 comes off first */
 {const {f}=fix('arista'),d1=planScenario('dual-isp-campus',{vendor:'arista' as never}).board.devices.find(d=>d.name==='D-SW1')!,sp=stpPriority(d1,10);
  const want=(commandsFor(d1,'stp-root',{vlan:10},{wrap:false}) as {body:string[]}).body.find(l=>/priority/.test(l))!;
  assert.ok(f.includes(sp.mst?want:want.replace(/ 10 /,' 10,20,30,40 ')),`EOS: ${f} (intent ${want})`);assert.doesNotMatch(f,/root primary|spanning-tree vlan 10/);}
 {const {f}=fix('aruba');assert.match(f,/^no spanning-tree vlan 1,10,20,30,40,99 priority on the access switch that took the root, then spanning-tree vlan 10,20,30,40 priority 6 on D-SW1, spanning-tree vlan 10,20,30,40 priority 7 on D-SW2/);}
 {const {f}=fix('juniper');assert.match(f,/D-SW1 the root bridge for VLANs 10–40/);assert.doesNotMatch(f,/root primary|spanning-tree vlan/);}
});
