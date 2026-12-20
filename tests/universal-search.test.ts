import test from 'node:test';
import assert from 'node:assert/strict';
import {
 matchSearch,
 searchExercises,
 searchCcieTechnologies,
 searchDayOne,
 searchLadderStages,
 searchLabs,
 searchProtocolLabs,
 searchTickets,
 searchCareerLevels,
 searchDrillDecks,
 searchExamBank,
 searchStartHub,
 globalLearningPaletteItems,
} from '../src/search.ts';
import {EXERCISES} from '../src/exercises/index.ts';
import {DAY_ONE} from '../src/learn/dayOne.ts';
import {LAB_PRESETS} from '../src/labs.ts';
import {PROTOCOL_LAB} from '../src/learn/protocolLab.ts';

test('matchSearch ranks exact > prefix > word-boundary > synonym > non-match and requires all query tokens',()=>{
 assert.ok(matchSearch('ospf','OSPF single area','area 0')>matchSearch('ospf','Multi-area OSPF','abr'));
 assert.equal(matchSearch('ospf bgp','OSPF single area','area 0 only'),-1,'multi-word AND rejects partial match');
 assert.ok(matchSearch('ospf area 10','Multi-area OSPF & ABR','Connect Area 10 to Area 0')>0);
 // Protocol & IEEE standard synonyms
 assert.ok(matchSearch('802.3ad','EtherChannel with LACP','Port-channel')>0,'802.3ad matches LACP');
 assert.ok(matchSearch('dot1q','802.1Q trunk between two switches','VLANs')>0,'dot1q matches 802.1Q trunk');
 assert.ok(matchSearch('fhrp','HSRP with uplink tracking','virtual gateway')>0,'fhrp matches HSRP');
 assert.ok(matchSearch('evpn','Data center VXLAN leaf-spine','VNI 10010')>0,'evpn matches VXLAN');
 // Short tokens (<=3 chars) require word boundaries so "vrf" never matches "third"/"wildcard" and "gre" never matches "green"
 assert.equal(matchSearch('vrf','Subnetting basics','Use the third octet and wildcard mask'),-1);
 assert.equal(matchSearch('gre','Cables and ports','Wait for the green link light'),-1);
 assert.equal(matchSearch('stp','Send your first ping','Type ping 10.0.0.2'),-1);
 // ExerciseCatalog top-ranked match for "ospf" is ospf-single-area, not an unrelated Starter exercise
 assert.equal(searchExercises('ospf')[0]?.id,'ospf-single-area');
});

test('domain search helpers cover all Guided Exercises, Day-One Guided Lessons, Labs, Protocol Labs, Academy, Career, Drills & Exams',()=>{
 assert.equal(searchExercises('').length,EXERCISES.length,'blank query returns all 67 exercises');
 const gre=searchExercises('gre ospf');
 assert.ok(gre.some(e=>e.id==='gre-over-ipsec-ospf'),'gre ospf finds gre-over-ipsec-ospf');
 const lacp=searchExercises('802.3ad');
 assert.ok(lacp.some(e=>e.id==='etherchannel-lacp'),'802.3ad synonym finds etherchannel-lacp');

 const ccie=searchCcieTechnologies('nve1');
 assert.ok(ccie.some(t=>t.id==='vxlan-evpn'),'nve1 finds VXLAN EVPN in CCIE track');

 assert.equal(searchDayOne('').length,DAY_ONE.length,'blank query returns all Day-One guided lessons');
 assert.ok(searchDayOne('dhcp').some(l=>l.id==='dhcp'),'dhcp finds Day-One DHCP lesson');
 const ladder=searchLadderStages('ping');
 assert.ok(ladder.length>=1&&ladder[0].matchedItems.length>=1,'searchLadderStages narrows chapters to matching lessons');

 assert.equal(searchLabs('').length,LAB_PRESETS.length);
 assert.ok(searchLabs('23-node ccie').some(l=>l.id==='ccie-ei'),'23-node ccie finds CCIE EI preset');

 assert.equal(searchProtocolLabs('').length,PROTOCOL_LAB.length);
 assert.ok(searchProtocolLabs('isis').some(p=>p.id==='ospf-vs-isis'),'isis finds ospf-vs-isis protocol lab');

 assert.ok(searchTickets('vlan').length>=1,'Troubleshooting Academy ticket search finds VLAN tickets');
 assert.ok(searchCareerLevels('ai').length>=1,'CareerPath search finds AI Data Center level');
 assert.ok(searchDrillDecks('ospf').length>=1,'Skill Drills search finds OSPF deck');
 assert.ok(searchExamBank('ospf','ccna-200-301').length>=1,'ExamCenter search filters track questions by protocol');
});

test('searchStartHub and globalLearningPaletteItems expose every exercise, Day-1 lesson, built-in lab, and workspace for universal ⌘K search',()=>{
 const hits=searchStartHub('first boot');
 assert.ok(hits.some(h=>h.category==='Guided exercise'&&/First boot/i.test(h.title)),'StartHub finds First boot exercise');
 const d1Hits=searchStartHub('what is a network');
 assert.ok(d1Hits.some(h=>h.category==='Guided lesson'),'StartHub finds Day-1 Lesson 1');

 let triggered='';
 const noop=()=>{};
 const items=globalLearningPaletteItems({
  openExercise:id=>{triggered=`ex:${id}`;},
  openDayOne:id=>{triggered=`d1:${id}`;},
  openLab:id=>{triggered=`lab:${id}`;},
  openProtocolLab:noop,openHowTo:noop,openMission:noop,openAcademy:noop,
  openDrill:noop,openHandbook:noop,openExams:noop,openLearnPath:noop,
  openCoach:noop,goWorkspace:noop,openProjects:noop,openStart:noop,
 });
 assert.ok(items.filter(i=>i.group==='Guided exercises').length===EXERCISES.length,'all 67 Guided Exercises in global palette');
 assert.ok(items.filter(i=>i.group==='Guided lessons').length===DAY_ONE.length,'all 12 Day-One lessons in global palette');
 assert.ok(items.filter(i=>i.group==='Labs').length===LAB_PRESETS.length,'all built-in labs in global palette');
 items.find(i=>i.id==='ex-gre-over-ipsec-ospf')!.run();
 assert.equal(triggered,'ex:gre-over-ipsec-ospf');
 items.find(i=>i.id===`d1-${DAY_ONE[0].id}`)!.run();
 assert.equal(triggered,`d1:${DAY_ONE[0].id}`);
});
