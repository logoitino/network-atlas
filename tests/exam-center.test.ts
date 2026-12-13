/* Unit tests for the dedicated CCNA 200-301 & CCNP ENCOR/ENARSI Exam Center engine:
   track integrity, blueprint weights, Single/Multi/CLI-Exhibit/Drag-Drop grading, 3-step dissection tips, & scaled scoring. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
 ALL_EXAM_ITEMS,EXAM_STRATEGY_CARDS,EXAM_TRACKS,
 buildExamSession,examItemsForTrack,gradeExamItem,scoreExam,
 type ExamResponse,
} from '../src/learn/examCenter.ts';
import {
 consumeExamFocus,detectDeviceExamTopics,examItemsForTopics,
 requestExamFocus,suggestExamItemsForDevice,
} from '../src/learn/examContext.ts';
import {blank,make,type Board} from '../src/board.ts';
import {EXERCISES} from '../src/exercises/index.ts';
import {DAY_ONE} from '../src/learn/dayOne.ts';
import {PROTOCOL_LAB} from '../src/learn/protocolLab.ts';
import {DRILL_DECKS} from '../src/learn/drills.ts';

test('all 3 certification tracks (CCNA 200-301, CCNP ENCOR 350-401, CCNP ENARSI 300-410) have 100% domain weights, valid formats & 3-step dissection tips',()=>{
 assert.equal(EXAM_TRACKS.length,3);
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
  assert.ok(items.length>=20,`${track.id} has >=20 items (got ${items.length})`);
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
 // Verify exact track counts: 80 CCNA + 24 ENCOR + 20 ENARSI = 124 original items
 assert.equal(examItemsForTrack('ccna-200-301').length,80);
 assert.equal(examItemsForTrack('ccnp-encor-350-401').length,24);
 assert.equal(examItemsForTrack('ccnp-enarsi-300-410').length,20);
 assert.ok(examItemsForTrack('ccna-200-301').filter(x=>x.exhibit).length>=8,'CCNA has >=8 CLI exhibits');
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
