import test from 'node:test';
import assert from 'node:assert/strict';
import {VISUAL_TOPICS,VISUAL_VENDORS,visualTopicById,requestVisualTopic,consumeVisualTopic} from '../src/learn/visualLab.ts';
import {bootcampTrack} from '../src/bootcamp/tracks.ts';

test('v83: all 6 Visual Lab topics have valid topology nodes, links, multi-vendor configs & in-bounds highlight lines',()=>{
 assert.equal(VISUAL_TOPICS.length,6);
 assert.equal(VISUAL_TOPICS[0].id,'vlan-tags');
 const vendorIds=VISUAL_VENDORS.map(v=>v.id);

 for(const topic of VISUAL_TOPICS){
  const nodeIds=new Set(topic.nodes.map(n=>n.id));
  const linkIds=new Set(topic.links.map(l=>l.id));
  assert.ok(topic.nodes.length>=3,`${topic.id}: expected >=3 nodes`);
  assert.ok(topic.links.length>=2,`${topic.id}: expected >=2 links`);
  for(const l of topic.links){
   assert.ok(nodeIds.has(l.from),`${topic.id}: link ${l.id} unknown from=${l.from}`);
   assert.ok(nodeIds.has(l.to),`${topic.id}: link ${l.id} unknown to=${l.to}`);
  }
  for(const v of vendorIds){
   assert.ok(topic.configs[v].length>=3,`${topic.id}: vendor ${v} config too short`);
  }
  if(topic.practice?.kind==='bootcamp'){
   const spec=bootcampTrack(topic.practice.trackId);
   assert.ok(spec,`unknown bootcamp track ${topic.practice.trackId}`);
   assert.ok(topic.practice.moduleIdx>=0&&topic.practice.moduleIdx<spec!.modules.length,`out of bounds moduleIdx on ${topic.id}`);
  }
  assert.ok(topic.modes.length>=2,`${topic.id}: expected >=2 modes`);
  for(const mode of topic.modes){
   assert.ok(mode.steps.length>=1,`${topic.id}/${mode.id}: expected >=1 step`);
   for(const step of mode.steps){
    assert.ok(step.path.length>=2,`${topic.id}/${step.id}: path needs >=2 nodes`);
    for(const p of step.path)assert.ok(nodeIds.has(p),`${topic.id}/${step.id}: path references unknown node ${p}`);
    for(const k of Object.keys(step.nodeOverrides??{}))assert.ok(nodeIds.has(k),`${topic.id}/${step.id}: unknown nodeOverride ${k}`);
    for(const k of Object.keys(step.linkOverrides??{}))assert.ok(linkIds.has(k),`${topic.id}/${step.id}: unknown linkOverride ${k}`);
    assert.ok(step.frameFields.length>=3,`${topic.id}/${step.id}: expected >=3 frame fields`);
    for(const v of vendorIds){
     const lines=step.highlightLines[v];
     assert.ok(lines.length>=1,`${topic.id}/${step.id}/${v}: must highlight >=1 config line`);
     for(const ln of lines){
      assert.ok(ln>=1&&ln<=topic.configs[v].length,`${topic.id}/${step.id}/${v}: highlight line ${ln} out of 1..${topic.configs[v].length}`);
     }
    }
   }
  }
 }
});

test('v83: Access vs Trunk vs Native VLAN topic matches Video 1.mp4 semantics (untagged access, 802.1Q trunk tag, native 99 & mismatch -> VLAN 1)',()=>{
 const vlan=visualTopicById('vlan-tags');
 assert.deepEqual(vlan.modes.map(m=>m.id),['access','trunk','native','mismatch']);
 const acc=vlan.modes.find(m=>m.id==='access')!;
 assert.ok(acc.steps.every(s=>!s.frameFields.some(f=>f.id==='tag')),'Access mode frames must be untagged');
 const trk=vlan.modes.find(m=>m.id==='trunk')!;
 assert.ok(trk.steps.some(s=>s.frameFields.some(f=>f.id==='tag'&&f.sub?.includes('VLAN 10'))),'Trunk mode must insert 802.1Q VLAN 10 tag');
 assert.ok(trk.steps.some(s=>s.frameFields.some(f=>f.id==='tag'&&f.sub?.includes('VLAN 20'))),'Trunk mode must show VLAN 20 tag');
 assert.ok(trk.steps.some(s=>s.frameFields.some(f=>f.id==='tag'&&f.sub?.includes('VLAN 30'))),'Trunk mode must show VLAN 30 tag');
 const nat=vlan.modes.find(m=>m.id==='native')!;
 assert.ok(nat.steps.every(s=>!s.frameFields.some(f=>f.id==='tag')),'Native VLAN 99 crosses trunk untagged');
 const mis=vlan.modes.find(m=>m.id==='mismatch')!;
 assert.ok(mis.steps.some(s=>s.stageAlert?.text.includes('VLAN 1')&&s.framePill.tone==='red'),'Mismatch mode must flag VLAN 1 landing');

 requestVisualTopic('nat-pat');
 assert.equal(consumeVisualTopic(),'nat-pat');
 assert.equal(consumeVisualTopic(),undefined);
});
