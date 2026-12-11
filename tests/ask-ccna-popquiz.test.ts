/* Unit tests for Ask Network Atlas coach (BGP, alternatives, Home build + device benefits),
   CCNA 200-301 practical + MCQ study plan, and inline GuidePanel2 Pop Quizzes with "Show me the answer". */
import test from 'node:test';
import assert from 'node:assert/strict';
import {answerQuestion,BUSINESS_TIERS,HOME_TIERS} from '../src/learn/askCoach.ts';
import {CCNA_DOMAINS,CCNA_QUESTIONS,buildCcnaMock,ccnaDomainStats,ccnaQuestionsForDomain,ccnaReadiness,emptyCcnaProgress,recordCcnaAnswer} from '../src/learn/ccna.ts';
import {popQuizForStep} from '../src/learn/popQuiz.ts';
import {DAY_ONE} from '../src/learn/dayOne.ts';
import {EXERCISES} from '../src/exercises/index.ts';
import {PROTOCOL_LAB} from '../src/learn/protocolLab.ts';
import {DRILL_DECKS} from '../src/learn/drills.ts';
import {defaultRequest,planNetwork} from '../src/planner/index.ts';

test('Ask Coach answers BGP what/how/when/why and compares BGP against Static, OSPF, and EIGRP with live actions',()=>{
 const a=answerQuestion('what is bgp, how do i set it up, when do i need it, why would a company need it? difference between bgp and alternatives');
 assert.equal(a.id,'bgp');
 assert.ok(a.what.length>30);
 assert.ok(a.whyCompany.length>30);
 assert.ok(a.whenNeeded.length>30);
 assert.ok(a.setupSteps.length>=3);
 assert.ok(a.compare&&a.compare.rows.length>=4,'compares BGP vs OSPF, Static/Floating, EIGRP/iBGP');
 assert.ok(a.compare!.rows.some(r=>/bgp/i.test(r.option))&&a.compare!.rows.some(r=>/ospf/i.test(r.option)));
 assert.ok(a.actions.some(x=>x.kind==='protolab'),'links to live Protocol Lab comparison');
 assert.ok(a.actions.some(x=>x.kind==='drills'),'links to Skill Drills');
});

test('Ask Coach answers "build a home network" with protocol rationale, selectable device tiers, and concrete benefits',()=>{
 const a=answerQuestion("let's build a home network and tell me why you chose those protocols and options of devices. If i choose these devices, what benefit do i get?");
 assert.equal(a.id,'home-build');
 assert.ok(a.deviceOptions&&a.deviceOptions.length>=3,'offers selectable home device tiers with benefits');
 assert.equal(HOME_TIERS.length,a.deviceOptions!.length);
 for(const tier of a.deviceOptions!){
  assert.ok(tier.devices.length>=2,`${tier.id} lists concrete devices`);
  assert.ok(tier.benefits.length>=3,`${tier.id} explains concrete benefits if chosen`);
  assert.ok(tier.protocols.length>=2,`${tier.id} explains why each protocol was chosen`);
  assert.ok(tier.tradeoff.length>15,`${tier.id} states honest trade-off`);
 }
 assert.ok(a.actions.some(x=>x.kind==='build-home'),'offers 1-click build on map');
 assert.ok(a.actions.some(x=>x.kind==='build-home-guided'),'offers unconfigured step-by-step guided build');
});

test('CCNA 200-301 study plan covers all 6 domains (summing to 100%), resolves every practical lab ref, and ships MCQ questions with explanations',()=>{
 assert.equal(CCNA_DOMAINS.length,6);
 assert.equal(CCNA_DOMAINS.reduce((s,d)=>s+d.weightPct,0),100,'official domain weights sum to 100%');
 const dayIds=new Set(DAY_ONE.map(x=>x.id)),exIds=new Set(EXERCISES.map(x=>x.id)),plabIds=new Set(PROTOCOL_LAB.map(x=>x.id)),drillIds=new Set(DRILL_DECKS.map(x=>x.id));
 for(const dom of CCNA_DOMAINS){
  assert.ok(dom.labs.length>=2,`${dom.id} has practical labs`);
  for(const lab of dom.labs){
   const ok=lab.kind==='dayone'?dayIds.has(lab.ref):lab.kind==='exercise'?exIds.has(lab.ref):lab.kind==='protolab'?plabIds.has(lab.ref):lab.kind==='drills'?drillIds.has(lab.ref):false;
   assert.equal(ok,true,`${dom.id} lab ${lab.kind}:${lab.ref} must exist`);
  }
  const qs=ccnaQuestionsForDomain(dom.id);
  assert.ok(qs.length>=3,`${dom.id} has at least 3 CCNA practice questions`);
  for(const q of qs){
   assert.equal(q.choices.length,4);
   assert.equal(new Set(q.choices).size,4);
   assert.ok(q.answer>=0&&q.answer<4);
   assert.ok(q.explain.length>20);
  }
 }
 assert.ok(CCNA_QUESTIONS.length>=18);
 const a=answerQuestion('I want to study for ccna, prepare a plan with practical exercises and pop quiz questions');
 assert.equal(a.id,'ccna');
});

test('popQuizForStep matches live guide steps to relevant multiple-choice pop quizzes with answer explanations',()=>{
 const qVlan=popQuizForStep({id:'s1',phase:'l2',title:'Configure 802.1Q trunk and VLAN 20',detail:'Allow VLAN 10 and 20 on the trunk between switches'},0);
 assert.ok(qVlan&&qVlan.choices.length>=2&&qVlan.explain.length>15);
 const qBgp=popQuizForStep({id:'s2',phase:'l3',title:'Advertise prefix with eBGP',detail:'Configure neighbor remote-as and local-preference'},0);
 assert.ok(qBgp&&/bgp|as|preference|route/i.test(qBgp.q+' '+qBgp.explain));
 const qNext=popQuizForStep({id:'s2',phase:'l3',title:'Advertise prefix with eBGP',detail:'Configure neighbor remote-as and local-preference'},1);
 assert.ok(qNext&&qNext.q!==qBgp.q,'rotates to a different pop quiz question on Next');
 // HSRP and IPv6 pools also have >=2 questions so Next question rotates cleanly
 assert.notEqual(popQuizForStep({id:'h1',phase:'l3',title:'Configure HSRP standby'},0).q,popQuizForStep({id:'h1',phase:'l3',title:'Configure HSRP standby'},1).q);
 assert.notEqual(popQuizForStep({id:'v6',phase:'l3',title:'Assign IPv6 SLAAC'},0).q,popQuizForStep({id:'v6',phase:'l3',title:'Assign IPv6 SLAAC'},1).q);
 // Every HOME_TIERS preset builds cleanly through planNetwork with valid PlanRequest fields
 for(const t of HOME_TIERS){
  const base=defaultRequest(t.planPreset.tier);
  const req={...base,users:t.planPreset.users,wiredDevices:t.planPreset.wired,wifi:t.planPreset.wireless,voip:false,cameras:t.planPreset.cameras,servers:t.planPreset.servers,redundancy:t.planPreset.redundancy,vendor:t.planPreset.vendor==='cisco'?'cisco':base.vendor};
  const plan=planNetwork(req,{unconfigured:true});
  assert.ok(plan.board.devices.length>=3,`${t.id} builds live board`);
  assert.ok((plan.buildGuide?.length??0)>=2,`${t.id} builds step-by-step guide`);
 }
});

test('Ask Coach covers all 12 core networking topics including STP/LACP, HSRP, DHCP/NAT, IPv6, ACLs, Fiber/PoE/DC, and Branch/Campus/DC builds',()=>{
 const cases:[string,string][]=[
  ['how does spanning tree stp root bridge and lacp etherchannel work?','stp-lacp'],
  ['what is hsrp and vrrp virtual gateway redundancy?','hsrp-fhrp'],
  ['explain dhcp relay ip helper-address, dns, and nat pat overload','dhcp-dns-nat'],
  ['how does ipv6 slaac fe80 link-local work vs ipv4?','ipv6'],
  ['where do I place an extended acl vs standard acl and dhcp snooping?','security-acl'],
  ['difference between single mode lr fiber, multimode sr, xgs-pon and poe budget','fiber-poe-dc'],
  ['build a campus or branch office enterprise network with device benefits','business-build'],
 ];
 for(const [q,id] of cases){
  const a=answerQuestion(q);
  assert.equal(a.id,id,`query "${q}" routes to ${id}`);
  assert.ok(a.what.length>30&&a.whyCompany.length>20&&a.setupSteps.length>=3);
 }
 // All BUSINESS_TIERS presets build cleanly through planNetwork
 for(const t of BUSINESS_TIERS){
  const base=defaultRequest(t.planPreset.tier);
  const req={...base,users:t.planPreset.users,wiredDevices:t.planPreset.wired,wifi:t.planPreset.wireless,voip:t.planPreset.voip??false,cameras:t.planPreset.cameras,servers:t.planPreset.servers,redundancy:t.planPreset.redundancy,vendor:t.planPreset.vendor==='cisco'?'cisco':base.vendor};
  const plan=planNetwork(req,{unconfigured:true});
  assert.ok(plan.board.devices.length>=4,`${t.id} builds live board`);
  assert.ok((plan.buildGuide?.length??0)>=2,`${t.id} builds step-by-step guide`);
 }
});

test('CCNA readiness tracker records per-domain progress and builds a balanced 10-question cross-domain mock quiz',()=>{
 let p=emptyCcnaProgress();
 assert.equal(ccnaReadiness(p).answered,0);
 p=recordCcnaAnswer(p,CCNA_QUESTIONS[0].id,true);
 p=recordCcnaAnswer(p,CCNA_QUESTIONS[1].id,false);
 assert.equal(ccnaReadiness(p).answered,2);
 assert.equal(ccnaReadiness(p).correct,1);
 assert.equal(ccnaReadiness(p).accuracy,50);
 const d1=ccnaDomainStats(p,'fundamentals');
 assert.equal(d1.answered,2);
 assert.equal(d1.correct,1);
 const mock=buildCcnaMock(10,42);
 assert.equal(mock.length,10);
 assert.equal(new Set(mock.map(q=>q.id)).size,10,'mock questions are unique');
 // Covers all 6 CCNA domains in a 10-question mock
 assert.equal(new Set(mock.map(q=>q.domain)).size,6,'10-question mock covers all 6 CCNA domains');
});
