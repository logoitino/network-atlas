/* Unit tests for the dedicated CCNA 200-301 & CCNP ENCOR/ENARSI Exam Center engine:
   track integrity, blueprint weights, Single/Multi/CLI-Exhibit/Drag-Drop grading, 3-step dissection tips, & scaled scoring. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
 ALL_EXAM_ITEMS,EXAM_STRATEGY_CARDS,EXAM_TRACKS,
 applyChoiceOrder,buildChoiceOrders,buildExamSession,buildFilteredExamSession,
 examItemById,examItemsForTrack,gradeExamItem,scoreExam,
 type ExamResponse,
} from '../src/learn/examCenter.ts';
import {
 clearActiveExam,loadActiveExam,loadSeenExamIds,pauseActiveExam,
 recordSeenExamIds,resetSeenExamIds,saveActiveExam,
} from '../src/learn/examState.ts';
import {
 consumeExamFocus,detectDeviceExamTopics,examItemsForTopics,
 requestExamFocus,suggestExamItemsForDevice,
} from '../src/learn/examContext.ts';
import {blank,make,type Board} from '../src/board.ts';
import {EXERCISES} from '../src/exercises/index.ts';
import {examItemsForExercise} from '../src/learn/examContext.ts';
import {DAY_ONE} from '../src/learn/dayOne.ts';
import {PROTOCOL_LAB} from '../src/learn/protocolLab.ts';
import {DRILL_DECKS} from '../src/learn/drills.ts';

test('all 5 certification tracks (CCNA 200-301, CCNP ENCOR/ENARSI, Arista ACE-A & ACE-P) have 100% domain weights, valid formats & 3-step dissection tips',()=>{
 assert.equal(EXAM_TRACKS.length,5);
 assert.ok(EXAM_STRATEGY_CARDS.length>=4);
 assert.equal(new Set(ALL_EXAM_ITEMS.map(i=>i.id)).size,ALL_EXAM_ITEMS.length,'all exam item IDs are unique');

 const exIds=new Set(EXERCISES.map(e=>e.id));
 const d1Ids=new Set(DAY_ONE.map(d=>d.id));
 const plIds=new Set(PROTOCOL_LAB.map(p=>p.id));
 const drIds=new Set(DRILL_DECKS.map(d=>d.id));

 for(const track of EXAM_TRACKS){
  const sum=track.domains.reduce((a,d)=>a+d.weightPct,0);
  assert.equal(sum,100,`${track.id} domain weights sum to 100%`);
  const items=examItemsForTrack(track.id);
  assert.ok(items.length>=40,`${track.id} has >=40 items (got ${items.length})`);
  const domIds=new Set(track.domains.map(d=>d.id));
  for(const d of track.domains)assert.ok(items.some(x=>x.domain===d.id),`${track.id} covers domain ${d.id}`);
  assert.ok(items.some(x=>x.format==='single'),`${track.id} has single-choice`);
  assert.ok(items.some(x=>x.format==='multi'),`${track.id} has choose-two multi-select`);
  assert.ok(items.some(x=>x.format==='match'),`${track.id} has drag-and-drop matching`);

  for(const it of items){
   assert.ok(domIds.has(it.domain),`${it.id} domain valid`);
   assert.ok(it.tips.lookFirst.length>12&&it.tips.eliminate.length>12&&it.tips.speedRule.length>8,`${it.id} has complete 3-step dissection tips`);
   if(it.format==='single'){
    assert.ok(Array.isArray(it.choices)&&it.choices.length>=4,it.id);
    assert.ok(typeof it.answer==='number'&&it.answer>=0&&it.answer<it.choices!.length,it.id);
   }else if(it.format==='multi'){
    assert.ok(Array.isArray(it.choices)&&it.choices.length>=4,it.id);
    assert.ok(Array.isArray(it.answers)&&it.answers.length===(it.pickCount??2),it.id);
    for(const a of it.answers!)assert.ok(a>=0&&a<it.choices!.length,it.id);
   }else if(it.format==='match'){
    assert.ok(Array.isArray(it.pairs)&&it.pairs.length>=3,it.id);
   }
   if(it.labLink){
    const l=it.labLink;
    const ok=l.kind==='exercise'?exIds.has(l.ref):l.kind==='dayone'?d1Ids.has(l.ref):l.kind==='protolab'?plIds.has(l.ref):drIds.has(l.ref);
    assert.ok(ok,`${it.id} labLink ${l.kind}:${l.ref} exists`);
   }
  }
 }
 // Verify expanded track counts: 132 CCNA + 88 ENCOR + 74 ENARSI + 54 Arista ACE-A + 51 Arista ACE-P = 399 original items
 assert.equal(examItemsForTrack('ccna-200-301').length,132);
 assert.equal(examItemsForTrack('ccnp-encor-350-401').length,88);
 assert.equal(examItemsForTrack('ccnp-enarsi-300-410').length,74);
 assert.equal(examItemsForTrack('arista-ace-a').length,54);
 assert.equal(examItemsForTrack('arista-ace-p').length,51);
 assert.equal(ALL_EXAM_ITEMS.length,399);
 assert.ok(examItemsForTrack('ccna-200-301').filter(x=>x.exhibit).length>=10,'CCNA has >=10 CLI exhibits');
});

test('an exercise ends with up to five questions about it, at its own level',()=>{
 for(const e of EXERCISES){const q=examItemsForExercise(e);assert.ok(q.length>=1&&q.length<=5,`${e.id}: ${q.length}`);assert.equal(new Set(q).size,q.length);if(e.level==='Starter')assert.ok(q.some(x=>examItemById(x)!.track==='ccna-200-301'),e.id);}
 const topics=(id:string)=>examItemsForExercise(EXERCISES.find(e=>e.id===id)!).map(x=>examItemById(x)!);
 for(const id of ['rip-v2','eigrp-basics','dhcp-snooping'])assert.ok(topics(id).every(q=>!q.track.startsWith('arista-')),id);
 assert.ok(topics('ospf-single-area').every(q=>q.topic==='ospf'));
});

test('randomized question rotation prioritizes unseen items first and choice shuffling preserves exact grading',()=>{
 resetSeenExamIds();
 const s1=buildExamSession('arista-ace-a',20,{seed:101,seenIds:loadSeenExamIds('arista-ace-a')});
 assert.equal(s1.length,20);
 recordSeenExamIds('arista-ace-a',s1.map(x=>x.id),40);
 const s2=buildExamSession('arista-ace-a',20,{seed:202,seenIds:loadSeenExamIds('arista-ace-a')});
 assert.equal(s2.length,20);
 const s1Ids=new Set(s1.map(x=>x.id));
 const overlap=s2.filter(x=>s1Ids.has(x.id)).length;
 assert.equal(overlap,0,'second 20-Q Arista ACE-A run draws 100% unseen items from the 40-Q bank');

 // Choice-order shuffling remaps answer indices cleanly without breaking grading
 const orders=buildChoiceOrders(s1,777);
 for(const raw of s1){
  const shuf=applyChoiceOrder(raw,orders[raw.id]);
  if(raw.format==='single'){
   assert.equal(shuf.choices![shuf.answer!],raw.choices![raw.answer!],'shuffled single choice points to identical correct text');
   assert.equal(gradeExamItem(shuf,{format:'single',choice:shuf.answer!}),true);
  }else if(raw.format==='multi'){
   const wantTexts=raw.answers!.map(i=>raw.choices![i]).sort();
   const gotTexts=shuf.answers!.map(i=>shuf.choices![i]).sort();
   assert.deepEqual(gotTexts,wantTexts,'shuffled multi choices point to identical correct texts');
   assert.equal(gradeExamItem(shuf,{format:'multi',choices:shuf.answers!}),true);
  }
 }

 // Filtered pool shuffling respects unseen-first and returns unique items
 const multiPool=examItemsForTrack('ccna-200-301').filter(x=>x.format==='multi');
 const f1=buildFilteredExamSession(multiPool,5,{seed:11});
 const f2=buildFilteredExamSession(multiPool,5,{seed:22,seenIds:f1.map(x=>x.id)});
 assert.equal(f1.length,5);
 assert.equal(f2.length,5);
 assert.notDeepEqual(f1.map(x=>x.id),f2.map(x=>x.id),'filtered sessions randomize order');
});

test('active exam persistence survives pause/resume until explicitly cleared (sandbox-safe in-memory store)',()=>{
 clearActiveExam();
 assert.equal(loadActiveExam(),null);
 const sess=buildExamSession('arista-ace-p',10,{seed:42});
 const orders=buildChoiceOrders(sess,43);
 saveActiveExam({
  id:'ex-test-1',trackId:'arista-ace-p',mode:'timed',noBacktrack:false,
  itemIds:sess.map(x=>x.id),choiceOrders:orders,idx:3,
  responses:{[sess[0].id]:{format:'single',choice:0}},checked:{},revealed:{},
  flagged:{[sess[2].id]:true},tipsOn:true,secLeft:612,scratchText:'EVPN T2=MAC/IP',
  focusBanner:null,startedAt:1000,updatedAt:1000,paused:false,
 });
 pauseActiveExam();
 const restored=loadActiveExam();
 assert.ok(restored,'active exam stays persisted after pause');
 assert.equal(restored!.paused,true);
 assert.equal(restored!.idx,3);
 assert.equal(restored!.secLeft,612);
 assert.equal(restored!.scratchText,'EVPN T2=MAC/IP');
 assert.ok(restored!.itemIds.every(id=>Boolean(examItemById(id))),'every saved itemId rehydrates');
 clearActiveExam();
 assert.equal(loadActiveExam(),null,'explicit cancel/finish clears active exam');
});

test('gradeExamItem and scoreExam grade Single, Choose-Two Multi, and Drag-Drop Matching accurately with 300–1000 scaled scores',()=>{
 const single=ALL_EXAM_ITEMS.find(x=>x.format==='single')!;
 const multi=ALL_EXAM_ITEMS.find(x=>x.format==='multi')!;
 const match=ALL_EXAM_ITEMS.find(x=>x.format==='match')!;

 assert.equal(gradeExamItem(single,{format:'single',choice:single.answer!}),true);
 assert.equal(gradeExamItem(single,{format:'single',choice:(single.answer!+1)%4}),false);

 assert.equal(gradeExamItem(multi,{format:'multi',choices:[...multi.answers!].reverse()}),true,'order-independent exact set');
 assert.equal(gradeExamItem(multi,{format:'multi',choices:[multi.answers![0]]}),false,'partial multi-select fails');

 const goodMap=Object.fromEntries(match.pairs!.map(p=>[p.left,p.right]));
 assert.equal(gradeExamItem(match,{format:'match',mapping:goodMap}),true);
 const badMap={...goodMap,[match.pairs![0].left]:match.pairs![1].right};
 assert.equal(gradeExamItem(match,{format:'match',mapping:badMap}),false);

 // Full-correct session scores 1000 / PASS; balanced session covers every domain
 const sess=buildExamSession('ccna-200-301',12,7);
 assert.equal(sess.length,12);
 assert.equal(new Set(sess.map(x=>x.domain)).size,6,'12-Q CCNA session covers all 6 domains');
 const allRight:Record<string,ExamResponse>={};
 for(const it of sess){
  if(it.format==='single')allRight[it.id]={format:'single',choice:it.answer!};
  else if(it.format==='multi')allRight[it.id]={format:'multi',choices:[...it.answers!]};
  else allRight[it.id]={format:'match',mapping:Object.fromEntries(it.pairs!.map(p=>[p.left,p.right]))};
 }
 const res=scoreExam('ccna-200-301',sess,allRight);
 assert.equal(res.scaled,1000);
 assert.equal(res.passed,true);
 assert.equal(res.missed.length,0);
});

test('examContext detects live device protocols (BGP/OSPF/HSRP/Helper/ACL/Trunk/STP/Fiber) and cross-track scoreExam reports all domains',()=>{
 const b:Board=blank();
 const r1={
  ...make('router',0),id:'r1',name:'EDGE-1',
  net:{
   bgp:{asn:65010,routerId:'1.1.1.1',neighbors:[{ip:'198.51.100.1',remoteAs:65100}],networks:[]},
   ospf:{pid:1,routerId:'1.1.1.1',networks:[]},
   ifaces:{Gi0:{ip:'10.0.0.1/24',standby:{'10':{ip:'10.0.0.254',priority:110}},helper:'10.99.0.10'}},
   acls:{'WAN-IN':{type:'extended' as const,rules:[]}},
  },
 };
 const sw1={
  ...make('switch',1),id:'sw1',name:'SW1',
  portProfiles:{Fo1:{mode:'trunk' as const,native:1}},
  net:{stpVlan:{'1':24576}},
 };
 b.devices=[r1,sw1];
 b.cables=[{id:'c1',media:'fiber',type:'os2-smf',a:{device:'r1',port:'Fo1'},b:{device:'sw1',port:'Fo1'}}];

 const rTopics=detectDeviceExamTopics(b,r1);
 assert.equal(rTopics[0].topic,'bgp','BGP detected #1 on EDGE-1');
 assert.ok(rTopics.some(t=>t.topic==='ospf'),'OSPF detected on EDGE-1');
 assert.ok(rTopics.some(t=>t.topic==='hsrp'),'HSRP standby detected on EDGE-1');
 assert.ok(rTopics.some(t=>t.topic==='dhcp'),'DHCP helper detected on EDGE-1');
 assert.ok(rTopics.some(t=>t.topic==='acl'),'ACL detected on EDGE-1');

 const swTopics=detectDeviceExamTopics(b,sw1);
 assert.ok(swTopics.some(t=>t.topic==='trunk'&&t.reason.includes('802.1Q')),'portProfiles trunk detected live on SW1');
 assert.ok(swTopics.some(t=>t.topic==='stp'&&t.reason.includes('Spanning Tree configured')),'stpVlan detected live on SW1');

 const {items}=suggestExamItemsForDevice(b,r1,{max:6,singleOnly:true});
 assert.ok(items.length>=4,'surfaces >=4 context-matched exam questions');
 assert.ok(items.every(i=>i.format==='single'));

 const focused=examItemsForTopics(['bgp','ospf'],10);
 assert.ok(focused.length>=6&&focused.every(i=>i.topic==='bgp'||i.topic==='ospf'));
 const crossScore=scoreExam('ccna-200-301',focused,{});
 assert.equal(crossScore.byDomain.reduce((a,d)=>a+d.total,0),focused.length,'cross-track scoreExam accounts for every focused item');

 requestExamFocus({topics:['bgp','ospf'],label:'BGP & OSPF',deviceName:'EDGE-1'});
 const got=consumeExamFocus();
 assert.equal(got?.deviceName,'EDGE-1');
 assert.equal(consumeExamFocus(),null,'handoff consumed once');
});
