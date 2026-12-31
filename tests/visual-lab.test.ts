import test from 'node:test';
import assert from 'node:assert/strict';
import {VISUAL_TOPICS,VISUAL_VENDORS,visualTopicById,requestVisualTopic,consumeVisualTopic} from '../src/learn/visualLab.ts';
import {bootcampTrack} from '../src/bootcamp/tracks.ts';
import {make,type Board,type Kind} from '../src/board.ts';
import {consoleStartCli,runLiveCli} from '../src/manage.ts';
import {createNetRuntime} from '../src/net/engine.ts';
import {flavorOf} from '../src/cli/common.ts';

function devForModel(modelKey:string){
 if(modelKey==='cx-8325-jl625a')return {...make('switch',0),id:'vl-test-dev',name:'TEST-DEV',modelKey:undefined,reference:'cx-8325-jl625a' as const};
 const kind:Kind=/srx|forti|pa-/i.test(modelKey)?'firewall':/c8300|mx204|isr|asr/i.test(modelKey)?'router':'switch';
 return {...make(kind,0),id:'vl-test-dev',name:'TEST-DEV',modelKey};
}

function runConfigInRealCli(modelKey:string,lines:string[]):string[]{
 const dev0=devForModel(modelKey);
 let b:Board={version:2,devices:[dev0],cables:[],racks:[]};
 const id=dev0.id;
 const dev=b.devices[0];
 const fl=flavorOf(dev);
 const rt=createNetRuntime();
 let sess=consoleStartCli(dev);
 const errs:string[]=[];
 const run=(line:string)=>{
  const r=runLiveCli(b,id,sess,line,rt);
  b=r.board;
  sess=r.session;
  if(/(invalid|incomplete|unknown|syntax error|refused|not recognized|error:|% )/i.test(r.output)&&!/^%SYS-5-CONFIG_I/i.test(r.output.trim())){
   errs.push(`[${modelKey}/${fl}] ${line} => ${r.output.trim().slice(0,180)}`);
  }
 };
 if(fl==='junos'){
  run('configure');
  for(const raw of lines){
   const t=raw.trim();
   if(!t||t.startsWith('#'))continue;
   run(t);
  }
  if(!lines.some(l=>l.trim()==='commit'))run('commit');
 }else{
  run('enable');
  run('configure terminal');
  for(const raw of lines){
   const t=raw.trim();
   if(!t||t.startsWith('!'))continue;
   // Exit sub-mode cleanly before a new top-level block on Aruba/IOS/EOS
   if((fl==='aruba'||fl==='ios'||fl==='eos')&&/^(interface |vlan |router |ip access-list |access-list |spanning-tree|ip nat )/.test(t)&&!raw.startsWith(' ')){
    if(sess.mode==='hsrp')run('exit');
    if(sess.mode!=='config')run('exit');
   }
   run(t);
  }
  run('end');
 }
 return errs;
}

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

test('v83: EVERY runnable Visual Lab config executes cleanly in Network Atlas real CLIs with ZERO refusals',()=>{
 const vendorIds=VISUAL_VENDORS.map(v=>v.id);
 for(const topic of VISUAL_TOPICS){
  for(const v of vendorIds){
   if(topic.nonRunnable?.[v]){
    assert.ok(topic.configs[v].every(l=>l.trim().startsWith('!')),`${topic.id}/${v}: nonRunnable tab must be clear comment notes`);
    continue;
   }
   const errs=runConfigInRealCli(topic.cliModels[v],topic.configs[v]);
   assert.deepEqual(errs,[],`${topic.id}/${v} CLI refused commands:\n${errs.join('\n')}`);
  }
 }
});

test('v83: technical truths — Video 1.mp4 VLAN semantics, HSRPv2 0000.0c9f.f00a vs VRRP 0000.5e00.010a, TCP highlights Vlan10/20 not GUEST-ONLY',()=>{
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

 // HSRPv2 group 10 MAC = 0000.0c9f.f00a; VRRP group 10 MAC = 0000.5e00.010a
 const fhrp=visualTopicById('fhrp-failover');
 const fhrpNormal=fhrp.modes[0].steps[0];
 assert.ok(fhrpNormal.frameFields.some(f=>f.sub?.includes('0000.0c9f.f00a')),'Cisco HSRPv2 group 10 must show 0000.0c9f.f00a');
 for(const v of ['arista','juniper','aruba'] as const){
  assert.ok(fhrpNormal.vendorOverrides?.[v]?.frameFields?.some(f=>f.sub?.includes('0000.5e00.010a')),`${v} VRRP group 10 must show 0000.5e00.010a`);
 }

 // TCP 3-way handshake must highlight Vlan10/Vlan20, NEVER GUEST-ONLY
 const tcp=visualTopicById('tcp-acl');
 const hs=tcp.modes.find(m=>m.id==='handshake')!;
 for(const s of hs.steps){
  for(const ln of s.highlightLines.cisco){
   assert.ok(!/GUEST-ONLY|deny|permit/.test(tcp.configs.cisco[ln-1]),`TCP handshake must not highlight GUEST-ONLY line ${ln}: ${tcp.configs.cisco[ln-1]}`);
  }
 }

 requestVisualTopic('nat-pat');
 assert.equal(consumeVisualTopic(),'nat-pat');
 assert.equal(consumeVisualTopic(),'nat-pat','remembers last topic for Back/Forward');
});
