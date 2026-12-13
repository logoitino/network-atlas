/* Unit tests for Ask Network Atlas coach (BGP, alternatives, Home build + device benefits),
   CCNA 200-301 practical + MCQ study plan, and inline GuidePanel2 Pop Quizzes with "Show me the answer". */
import test from 'node:test';
import assert from 'node:assert/strict';
import {answerQuestion,BUSINESS_TIERS,HOME_TIERS} from '../src/learn/askCoach.ts';
import {CCNA_DOMAINS,CCNA_QUESTIONS,buildCcnaMock,ccnaDomainStats,ccnaQuestionsForDomain,ccnaReadiness,emptyCcnaProgress,recordCcnaAnswer} from '../src/learn/ccna.ts';
import {bootcampSummary,CCNA_BOOTCAMP_MODULES,CCNA_FLASHCARDS,flashcardStats,pickNextFlashcards,rateFlashcard,setBootcampDone} from '../src/learn/ccnaBootcamp.ts';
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
 // Covers all 6 CCNA domains in both 10-question and 25-question mocks
 assert.equal(new Set(mock.map(q=>q.domain)).size,6,'10-question mock covers all 6 CCNA domains');
 const mini=buildCcnaMock(25,99);
 assert.equal(mini.length,25);
 assert.equal(new Set(mini.map(q=>q.id)).size,25,'25-Q mini exam has 25 unique questions');
 assert.equal(new Set(mini.map(q=>q.domain)).size,6,'25-Q mini exam covers all 6 domains');
});

test('CCNA 200-301 Bootcamp: 60 exam questions, 20 Day-by-Day modules with valid live lab & question refs, 48 SRS flashcards & journey tracker',()=>{
 assert.equal(CCNA_QUESTIONS.length,60,'60 CCNA exam questions (10 per domain)');
 assert.equal(new Set(CCNA_QUESTIONS.map(q=>q.id)).size,60,'all 60 question IDs are unique');
 for(const d of CCNA_DOMAINS)assert.equal(ccnaQuestionsForDomain(d.id).length,10,`${d.id} has 10 questions`);

 const exIds=new Set(EXERCISES.map(e=>e.id));
 const d1Ids=new Set(DAY_ONE.map(d=>d.id));
 const plIds=new Set(PROTOCOL_LAB.map(p=>p.id));
 const drIds=new Set(DRILL_DECKS.map(d=>d.id));
 const qIds=new Set(CCNA_QUESTIONS.map(q=>q.id));

 // All 6 domain lab lists resolve to live simulator labs
 for(const d of CCNA_DOMAINS){
  for(const l of d.labs){
   const ok=l.kind==='exercise'?exIds.has(l.ref):l.kind==='dayone'?d1Ids.has(l.ref):l.kind==='protolab'?plIds.has(l.ref):drIds.has(l.ref);
   assert.ok(ok,`domain ${d.id} lab ${l.kind}:${l.ref} exists`);
  }
 }

 // All 20 Day-by-Day Bootcamp modules cover all 60 questions and valid live labs
 assert.equal(CCNA_BOOTCAMP_MODULES.length,20,'20 sequential Day-by-Day Bootcamp modules');
 const coveredQs=new Set<string>();
 for(const m of CCNA_BOOTCAMP_MODULES){
  assert.ok(m.keyFacts.length>=3,`${m.id} has >=3 exam takeaways`);
  assert.ok(m.labs.length>=1,`${m.id} has >=1 hands-on lab`);
  assert.ok(m.questionIds.length>=1,`${m.id} has >=1 exam question`);
  for(const l of m.labs){
   const ok=l.kind==='exercise'?exIds.has(l.ref):l.kind==='dayone'?d1Ids.has(l.ref):l.kind==='protolab'?plIds.has(l.ref):drIds.has(l.ref);
   assert.ok(ok,`bootcamp ${m.id} lab ${l.kind}:${l.ref} exists`);
  }
  for(const qid of m.questionIds){
   assert.ok(qIds.has(qid),`bootcamp ${m.id} question ${qid} exists`);
   coveredQs.add(qid);
  }
 }
 assert.equal(coveredQs.size,60,'all 60 CCNA questions are mapped across the 20 Bootcamp modules');

 // Journey progression advances cleanly from mod-01 through mod-20
 let j={};
 assert.equal(bootcampSummary(j).nextId,'mod-01');
 j=setBootcampDone(j,'mod-01',true);
 assert.equal(bootcampSummary(j).done,1);
 assert.equal(bootcampSummary(j).nextId,'mod-02');

 // 48 Anki-style flashcards & SRS ordering (again -> unseen -> good -> easy)
 assert.equal(CCNA_FLASHCARDS.length,48,'48 CCNA flashcards (8 per domain)');
 assert.equal(new Set(CCNA_FLASHCARDS.map(c=>c.id)).size,48);
 let fp={};
 fp=rateFlashcard(fp,'fc-01','easy');
 fp=rateFlashcard(fp,'fc-02','again');
 fp=rateFlashcard(fp,'fc-03','good');
 const ordered=pickNextFlashcards(fp);
 assert.equal(ordered[0].id,'fc-02','card rated Again comes back first');
 assert.equal(ordered[ordered.length-1].id,'fc-01','card rated Easy moves to the end');
 const st=flashcardStats(fp);
 assert.equal(st.reviewed,3);
 assert.equal(st.mastered,2);
 assert.equal(st.dueAgain,1);
});
