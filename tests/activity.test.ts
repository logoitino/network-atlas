import test from 'node:test';
import assert from 'node:assert/strict';
import {authorActivity,checkActivity,startActivity,exportActivity,importActivity,instantiate,assessmentTree,evalCheck,type Activity} from '../src/learn/activity.ts';
import {EXERCISES,UI_SOLVERS} from '../src/exercises/index.ts';
import {runLiveCli,initialCli,runHostSession} from '../src/manage.ts';
import {createNetRuntime} from '../src/net/engine.ts';
import {routingLab} from '../src/labs.ts';
import type {Board} from '../src/board.ts';

function solved(id:string):{setup:Board;answer:Board}{
 const e=EXERCISES.find(x=>x.id===id)!;let b=e.setup();const setup=structuredClone(b);const rt=createNetRuntime();
 for(const t of e.tasks){let ui=false;for(const st of t.solution??[]){if(st.mode==='cli'){let s=initialCli;for(const l of st.lines){const r=runLiveCli(b,st.device,s,l,rt);b=r.board;s=r.session;}}
  else if(st.mode==='host'){let hs={};for(const l of st.lines){const r=runHostSession(b,rt,st.device,hs,l);b=r.board;hs=r.session;}}
  else if(!ui){const u=UI_SOLVERS[e.id]?.[t.id];if(u&&!t.check({board:b,rt}).ok){b=u(b);ui=true;}}}}
 return {setup,answer:b};
}

test('author from a board: answer = snapshot, items from the differences; Check results scores progress',()=>{
 const {setup,answer}=solved('vlans-access');
 const a=authorActivity(answer,{title:'VLANs',initial:setup});
 assert.ok(a.items.length>=6,`${a.items.length} items`);
 assert.ok(a.items.some(i=>i.check.kind==='config'&&/vlans/.test((i.check as {path:string}).path)),'VLAN items');
 assert.ok(a.items.some(i=>i.check.kind==='config'&&/portProfiles/.test((i.check as {path:string}).path)),'port items');
 assert.ok(a.items.some(i=>i.check.kind==='reach'),'reachability items');
 const start=checkActivity(startActivity(a),a);assert.ok(start.passed<start.total);assert.match(start.summary,/^\d+ of \d+ checks pass$/);
 const done=checkActivity(answer,a);assert.equal(done.passed,done.total,done.items.filter(i=>!i.ok).map(i=>`${i.label}: ${i.detail}`).join('; '));assert.equal(done.pct,100);assert.ok(done.complete);
 const tree=assessmentTree(done.items);assert.ok(tree.children.some(c=>c.name==='SW1'));assert.equal(tree.total,done.total);
});

test('author with initial "config" (factory reset) and "all" (no cables) from a lab',()=>{
 const ans=routingLab();
 const c=authorActivity(ans,{initial:'config'});assert.ok(c.items.some(i=>i.check.kind==='config'&&i.label.includes('R1')));assert.equal(c.initial.cables.length,ans.cables.length);
 const all=authorActivity(ans,{initial:'all'});assert.equal(all.initial.cables.length,0);assert.ok(all.items.filter(i=>i.check.kind==='link').length===ans.cables.length);
 assert.equal(checkActivity(ans,all).passed,checkActivity(ans,all).total);assert.ok(checkActivity(all.initial,all).passed<checkActivity(all.initial,all).total);
});

test('every check kind evaluates (config, port, link, reach/block, service, running)',()=>{
 const {answer}=solved('web-page');
 assert.ok(evalCheck(answer,{kind:'service',from:'pc1',app:'http',target:'10.0.0.80',expect:'ok'}).ok);
 assert.ok(evalCheck(answer,{kind:'reach',from:'pc1',to:'srv1',expect:'block'}).ok,'the WEB-ONLY ACL lets HTTP through but blocks ping');
 const r1=answer.devices.find(d=>d.kind==='router')!;assert.ok(evalCheck(answer,{kind:'running',device:r1.id,line:'^ip access-list extended',regex:true}).ok);
 assert.ok(evalCheck(answer,{kind:'config',device:r1.id,path:'name',expect:r1.name}).ok);
 const cb=answer.cables[0];assert.ok(evalCheck(answer,{kind:'link',a:cb.a,b:{...cb.b},up:true}).ok);assert.ok(evalCheck(answer,{kind:'link',a:cb.b,b:cb.a}).ok,'either orientation');
 assert.equal(evalCheck(answer,{kind:'port',device:cb.a.device,port:cb.a.port,up:false}).ok,false);
});

test('export / import round-trip, validation, variables',()=>{
 const {setup,answer}=solved('static-routes');
 let a:Activity=authorActivity(answer,{initial:setup,title:'Routes for {{site}}'});
 a={...a,variables:{site:{kind:'pick',choices:['Denver','Austin']},n:{kind:'number',min:2,max:9}},pages:[{title:'Task',text:'Site {{site}}: add {{n}} routes'}],items:[...a.items,{id:'x',group:'Extra',label:'R1 hostname',points:1,check:{kind:'config',device:'r1',path:'name',expect:'R1'},feedback:'Name R1 for {{site}}'}]};
 const back=importActivity(exportActivity(a));assert.equal(back.items.length,a.items.length);assert.deepEqual(checkActivity(answer,back).passed,checkActivity(answer,a).passed);
 const i1=instantiate(a,7),i2=instantiate(a,7);assert.deepEqual(i1.values,i2.values,'deterministic per seed');assert.match(i1.activity.pages[0].text,/^Site (Denver|Austin): add [2-9] routes$/);assert.doesNotMatch(i1.activity.title,/\{\{/);
 assert.throws(()=>importActivity('{"format":"x"}'),/Network Atlas activity/);
 assert.throws(()=>importActivity(JSON.stringify({...a,items:[{id:'z',group:'g',label:'bad',points:1,check:{kind:'config',device:'nope',path:'name',expect:'x'}}]})),/not in the initial network/);
});
