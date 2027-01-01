import test from 'node:test';
import assert from 'node:assert/strict';
import {TOP_BAR_WORKSPACES,isWorkspaceActive,LEARN_SECTIONS,pickTuckedPanel,type OpenPanelsSnapshot} from '../src/ui/navOrder.ts';

const baseSnap=():OpenPanelsSnapshot=>({
 tools:false,
 toolStep:'device',
 toolStepLabel:'Add',
 liveOpen:false,
 learnHost:null,
 careerOpen:false,
 howtoOpen:false,
 guideOpen:false,
 hasExercise:false,
 plannerOpen:false,
 failOpen:false,
 aiOpen:false,
 trafficOpen:false,
 osiOpen:null,
 historyOpen:false,
 unifiFor:null,
});

test('v69: TOP_BAR_WORKSPACES puts Network Builder first and moves Plans inside Project Studio',()=>{
 assert.deepEqual(TOP_BAR_WORKSPACES,['network','datacenter','world','studio','exams']);
 assert.equal(TOP_BAR_WORKSPACES[0],'network','Network Builder must be the #1 workspace in the top bar');
 assert.equal(TOP_BAR_WORKSPACES.includes('plans'),false,'Plans lives under Project Studio, not as a separate top-bar tab');
 assert.equal(isWorkspaceActive('studio','studio'),true);
 assert.equal(isWorkspaceActive('studio','plans'),true,'Project Studio highlights when viewing Floor Plans (#plans)');
 assert.equal(isWorkspaceActive('studio','network'),false);
 assert.equal(isWorkspaceActive('network','network'),true);
});

test('v69: LEARN_SECTIONS is the one list of what there is to study: 4 stages, each thing once, no places, settings or feedback',()=>{
 assert.equal(LEARN_SECTIONS.length,4);
 assert.deepEqual(LEARN_SECTIONS.map(s=>s.stage),[
  '01 · Start & Guided Path',
  '02 · Hands-On Labs & Practice',
  '03 · See & Compare',
  '04 · Remember & Look Up',
 ]);
 const labels=LEARN_SECTIONS.flatMap(s=>s.items.map(i=>i.label));
 assert.equal(labels.length,16);assert.equal(new Set(labels).size,16);
 for(const must of ['Visual Lab — Access/Trunk, NAT, STP, HSRP, ACL','Live Bootcamp Bench — CCNA, Arista, Juniper, Aruba','Learning path (Day one → Expert)','Career path','Real-world builds & how-to guides — Bank, Airport, SD-WAN…','Guided exercises','Troubleshooting Academy — fix real tickets','Protocol Lab — which protocol and why?','Skill drills — unlimited repetition','Memory Arcade — mnemonics & recall games','Field Handbook — tips from home to data center','CCNA 200-301 Study Plan (Labs + Pop Quizzes)']){
  assert.ok(labels.includes(must),`Learn menu must preserve "${must}"`);
 }
 assert.ok(!LEARN_SECTIONS.some(s=>s.items.some(i=>i.kind==='page'&&TOP_BAR_WORKSPACES.includes(i.page))),'a top-bar tab is not repeated in Learn');
});

test('v69: pickTuckedPanel remembers open Build workflow, CLI/Inspector, and learning drawers without cancelling state',()=>{
 assert.equal(pickTuckedPanel(baseSnap()),null);
 assert.deepEqual(pickTuckedPanel({...baseSnap(),tools:true,toolStep:'inspect',toolStepLabel:'Cable inspector'}),{
  kind:'workflow',
  label:'Build workflow · Cable inspector',
  step:'inspect',
 });
 assert.deepEqual(pickTuckedPanel({...baseSnap(),tools:true,focusDeviceId:'r1',focusDeviceName:'R1',liveOpen:true}),{
  kind:'focus',
  label:'CLI · R1',
  deviceId:'r1',
  port:undefined,
  liveOpen:true,
 });
 assert.deepEqual(pickTuckedPanel({...baseSnap(),learnHost:'academy'}),{
  kind:'learn',
  label:'Troubleshooting Academy',
  panel:'academy',
 });
 assert.deepEqual(pickTuckedPanel({...baseSnap(),guideOpen:true,hasExercise:true}),{
  kind:'exercise',
  label:'Guided exercise',
 });
 assert.deepEqual(pickTuckedPanel({...baseSnap(),guideOpen:true,hasExercise:false}),{
  kind:'exercise',
  label:'Guided exercises',
 });
 assert.deepEqual(pickTuckedPanel({...baseSnap(),learnHost:'ccna'}),{
  kind:'learn',
  label:'CCNA study plan',
  panel:'ccna',
 });
 assert.deepEqual(pickTuckedPanel({...baseSnap(),pathFrom:'r1'}),{
  kind:'path',
  label:'Path inspector',
  from:'r1',
 });
 assert.deepEqual(pickTuckedPanel({...baseSnap(),inspectId:'sw1',inspectDeviceName:'SW1'}),{
  kind:'inspect',
  label:'Inspect tables · SW1',
  deviceId:'sw1',
 });
});
