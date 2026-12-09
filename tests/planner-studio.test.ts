/* Project Studio (src/planner/studio.ts): requirements → brief → design checks, materials, build plan, MOPs, project pack. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {briefFromRequirements,planProject,designChecks,materialsList,buildPlan,mopsFor,projectPack,projectReport,upsSizing,
 design,materials,build,mops,board,requirementsFrom,type Requirements,type StudioRequirements} from '../src/planner/studio.ts';
import {planNetwork,defaultRequest} from '../src/planner/index.ts';
import {cablingSchedule} from '../src/export/data.ts';

const office:Requirements={name:'Acme HQ',site:'small-office',users:25,apps:{voip:true,cameras:2,wifiDensity:'normal'},redundancy:'standard',growthPct:30,security:'standard'};

test('requirements become a brief: tier, request fields and the assumptions made on the way',()=>{
 const b=briefFromRequirements(office);
 assert.equal(b.request.tier,'small-business');assert.equal(b.request.users,25);assert.equal(b.request.voip,true);assert.equal(b.request.cameras,2);
 assert.equal(b.request.redundancy,'basic');assert.equal(b.request.growthPct,30);
 assert.ok(b.assumptions.some(a=>/UPS/.test(a)),'a missing UPS runtime is called out');
 assert.equal(briefFromRequirements({...office,growthPct:5}).request.growthPct,20,'growth never below the planner minimum');
 const ai=briefFromRequirements({...office,site:'ai-pod'});assert.equal(ai.request.scenario,'ai-pod');assert.equal(ai.request.wifi,false,'no Wi-Fi planned in a data hall');
 for(const site of ['home','small-office','branch','campus','data-center','ai-pod'] as const)assert.ok(briefFromRequirements({...office,site}).request.tier);
});

test('design checks: every factor is pass / warn / fail with its number, its limit and a fix when it is not a pass',()=>{
 const p=planProject(office);
 assert.ok(p.checks.length>=8,`${p.checks.length} checks`);
 for(const c of p.checks){assert.ok(['pass','warn','fail'].includes(c.status));assert.ok(c.value&&c.limit,`${c.id} needs a value and a limit`);if(c.status!=='pass')assert.ok(c.fix,`${c.id} needs a fix`);}
 for(const area of ['rack','power','cooling','addressing','poe'])assert.ok(p.checks.some(c=>c.area===area),`no ${area} check`);
 assert.ok(!p.checks.some(c=>c.area==='addressing'&&/\/3[012]$/.test(c.id)),'loopbacks and point-to-point links are not growth-checked');
 // site constraints drive fails
 const tight=designChecks(p.plan.board,briefFromRequirements({...office,constraints:{powerKw:0.05,coolingKw:0.05,maxRunM:120,rackLoadKg:5}}));
 for(const id of ['power:site','cooling:site','reach:building'])assert.equal(tight.find(c=>c.id===id)?.status,'fail',id);
 assert.ok(tight.some(c=>c.id.startsWith('weight:')&&c.status==='fail'),'rack weight over its rating');
});

test('UPS sizing: kVA at ≤ 80 % of the rating and battery energy for the runtime',()=>{
 const u=upsSizing(1440,15);assert.equal(u.kva,2);assert.equal(u.batteryWh,400);assert.equal(u.minutes,15);
 assert.equal(upsSizing(100,10).kva,1,'never below 1 kVA');
});

test('materials: every cable counted by type and stock length with spares, optics with spares, labels for both ends',()=>{
 const plan=planNetwork({...defaultRequest('enterprise')}),brief=briefFromRequirements({...office,site:'campus',users:300});
 const m=materialsList(plan.board,brief),sched=cablingSchedule(plan.board);
 const cables=m.filter(x=>x.category==='Cabling').reduce((s,x)=>s+x.qty,0);assert.ok(cables>=sched.length-sched.filter(r=>/stack/i.test(r.typeKey)).length,'every cable on the schedule is ordered');
 for(const x of m.filter(x=>x.category==='Cabling'||x.category==='Optics'))assert.ok(x.spare>=1&&x.total===x.qty+x.spare,`${x.item} spare`);
 assert.equal(m.find(x=>/Cable labels/.test(x.item))?.qty,sched.length*2);
 assert.ok(m.some(x=>/UPS/.test(x.item)),'a UPS when redundancy is asked for');
 assert.ok(m.some(x=>/patch panel/i.test(x.item))&&m.some(x=>/cable manager/i.test(x.item)),'panels and managers');
 const plenum=materialsList(plan.board,briefFromRequirements({...office,constraints:{plenum:true}}));
 assert.ok(plenum.filter(x=>x.category==='Cabling').every(x=>/jacket (CMP|OFNP)/.test(x.spec)||!/jacket/.test(x.spec)),'plenum spaces get plenum-rated jackets');
});

test('build plan: eight phases in order, valid dependencies, hours, owners and a critical path to handover',()=>{
 const p=planProject(office);const ids=new Set(p.build.tasks.map(t=>t.id));
 assert.deepEqual(p.build.phases.map(x=>x.id),['site-prep','rack-power','cabling','staging','config','test','cutover','handover']);
 for(const t of p.build.tasks){for(const d of t.dependsOn)assert.ok(ids.has(d),`${t.id} depends on unknown ${d}`);assert.ok(t.hours>0&&t.role&&t.checklist.length,`${t.id}`);}
 assert.equal(p.build.criticalPath.at(-1),'handover');assert.equal(p.build.criticalPath[0],'survey');
 assert.ok(p.build.tasks.some(t=>t.phase==='config'),'a config task per configured device');
 assert.ok(Math.abs(p.build.totalHours-p.build.phases.reduce((s,x)=>s+x.hours,0))<0.5);
});

test('MOPs: one per configured device, the guide\'s own CLI as steps, vendor-correct backup and rollback',()=>{
 const p=planProject(office);
 assert.ok(p.mops.length>=1);
 for(const m of p.mops){assert.ok(m.prechecks.length>=3&&m.steps.length&&m.verify.length&&m.rollback.length,m.id);
  const guide=(p.plan.buildGuide??[]).filter(s=>s.device&&p.plan.board.devices.find(d=>d.id===s.device)?.name===m.device&&s.cli?.length).map(s=>s.cli!.join('\n'));
  for(const s of m.steps.filter(s=>s.cli))assert.ok(guide.includes(s.cli!.join('\n')),`${m.id}: "${s.title}" is not the guide's CLI`);}
 const ios=p.mops.find(m=>m.platform==='ios');
 if(ios){assert.ok(ios.prechecks.some(x=>x.cli?.includes('copy running-config flash:pre-change.cfg')));assert.ok(ios.rollback.some(x=>x.cli?.includes('configure replace flash:pre-change.cfg force')));}
 const j=mopsFor(planNetwork({...defaultRequest('commercial'),vendor:'juniper'})).find(m=>m.platform==='junos');
 assert.ok(j&&j.rollback.some(x=>x.cli?.join(' ')==='configure rollback rescue commit'),'Junos rolls back to the rescue configuration saved in the pre-checks');assert.ok(j!.prechecks.some(x=>x.cli?.includes('request system configuration rescue save')),'Junos saves a rescue configuration first');
});

test('project pack: the design package plus brief, checks, materials, build plan and every MOP',()=>{
 const p=planProject(office),files=projectPack(p),names=files.map(f=>f.name);
 for(const n of ['project/project.html','project/brief.json','project/checks.csv','project/materials.csv','project/build-plan.csv'])assert.ok(names.includes(n),n);
 assert.equal(names.filter(n=>n.startsWith('project/mops/')).length,p.mops.length);
 assert.ok(names.length>p.mops.length+5,'the existing design package is included');
 const html=projectReport(p);for(const h of ['Brief','Design checks','Materials','Build plan','Methods of procedure'])assert.ok(html.includes(`<h2>${h}</h2>`),h);
 assert.ok(!/<script/i.test(html),'printable, no scripts');
});

test('UX adapter: design / materials / build / mops / board for every scale',()=>{
 const scales:StudioRequirements['scale'][]=['home','soho','branch','campus','datacenter','ai-pod'];
 for(const scale of scales){
  const r:StudioRequirements={name:`t-${scale}`,scale,users:scale==='home'?3:scale==='campus'?200:20,wireless:true,voice:scale!=='home',redundancy:scale==='home'?'none':'dual-uplink',vendor:'any'};
  const d=design(r);
  assert.ok(d.summary&&d.devices.length&&d.checks.length,`${scale}: design`);
  assert.ok(d.checks.every(c=>['pass','warn','fail'].includes(c.status)&&c.detail),`${scale}: checks`);
  const m=materials(r,d);assert.ok(m.some(x=>x.category==='active')&&m.some(x=>x.category==='cabling')&&m.some(x=>x.category==='tools'),`${scale}: materials`);
  const b=build(r,d);assert.equal(b[0].id,'site-prep');assert.ok(b.every(ph=>ph.tasks.every(t=>t.checklist.length)),`${scale}: build`);
  const mo=mops(r,d);assert.ok(mo.every(x=>x.steps.length>=3&&x.window.endsWith('min')),`${scale}: mops`);
  assert.equal(board(r,d),d.lab);assert.ok(d.lab!.devices.length>0);
 }
 assert.equal(requirementsFrom({name:'x',scale:'branch',users:10,redundancy:'dual-isp',vendor:'any'}).redundancy,'high');
 assert.equal(requirementsFrom({name:'x',scale:'soho',users:10,redundancy:'none',vendor:'arista'}).vendor,'arista');
});

test('one Wi-Fi rule: the planner orders as many APs as Studio estimates, at every campus size',async()=>{
 const {apCountFor}=await import('../src/planner/wifi.ts');
 assert.equal(apCountFor(400).aps,24);assert.equal(apCountFor(400,{density:'high'}).aps,40);assert.equal(apCountFor(10,{floorAreaM2:1500}).aps,10,'area wins when it needs more');
 for(const [tier,users] of [['small-business',25],['commercial',150],['enterprise',400],['enterprise',1200]] as const){
  const p=planNetwork({...defaultRequest(tier),users});const aps=p.bom.filter(x=>x.kind==='ap').reduce((s,x)=>s+x.qty,0);
  assert.ok(aps>=apCountFor(users).aps,`${tier} ${users} users: ${aps} APs, the rule wants ${apCountFor(users).aps}`);
  assert.deepEqual(p.checks.filter(c=>!c.ok).map(c=>c.label),[],`${tier} ${users}: checks`);}
 const d=design({name:'campus',scale:'campus',users:400,wireless:true,voice:true,redundancy:'dual-uplink',vendor:'any'});
 assert.equal(d.checks.find(c=>c.id==='wifi:aps')?.status,'pass','Studio and the planner agree');
});

test('data centre with high redundancy: a leaf pair per rack, every server bonded to both, and losing a leaf keeps the rack up',async()=>{
 const {suggestionsFor}=await import('../src/planner/suggest.ts');const {createNetRuntime}=await import('../src/net/engine.ts');
 for(const vendor of ['cisco','arista'] as const){
  const p=planNetwork({...defaultRequest('data-center'),vendor}),b=p.board;
  assert.deepEqual(p.checks.filter(c=>!c.ok).map(c=>c.label),[],`${vendor}: checks`);
  assert.equal(suggestionsFor(b,{tier:'data-center'}).filter(s=>s.id==='dc-single-homed').length,0,`${vendor}: no single-homed server left`);
  const srv=b.devices.filter(d=>/^srv-/.test(d.name));assert.ok(srv.length&&srv.every(s=>(s.net?.hostExtra as {bond?:{members:string[]}}|undefined)?.bond?.members.length===2),`${vendor}: every server bonds two NICs`);
  for(const lf of ['leaf-01','leaf-01b']){const off={...b,devices:b.devices.map(d=>d.name===lf?{...d,power:false}:d)};
   const s1=srv.find(s=>s.name==='srv-01-01')!;assert.ok(createNetRuntime().ping(off,s1.id,'8.8.8.8',{count:4}).replies?.some(r=>r.type==='echo-reply'),`${vendor}: ${lf} down, srv-01-01 lost the internet`);}
  const dc=design({name:'dc',scale:'datacenter',users:0,redundancy:'dual-uplink',vendor});assert.ok(!dc.checks.some(c=>/single-homed/.test(c.id)),`${vendor}: Studio SPOF check passes`);
 }
 const basic=planNetwork({...defaultRequest('data-center'),redundancy:'basic'});
 assert.ok(!basic.board.devices.some(d=>/^leaf-\d+b$/.test(d.name)),'lower redundancy keeps one leaf per rack');
});

test('Studio: three answers are enough — everything else is inferred, with a reason, and overridable',async()=>{
 const {smartDefaults,quickDesign}=await import('../src/planner/studio.ts');
 for(const scale of ['home','soho','branch','campus','datacenter','ai-pod'] as const){
  const sp=smartDefaults({scale,users:scale==='home'?3:scale==='campus'?400:30,vendor:'any'});
  assert.ok(sp.inferred.length>=8,`${scale}: only ${sp.inferred.length} inferred answers`);
  for(const i of sp.inferred)assert.ok(i.label&&i.why&&i.value!==undefined,`${scale}: ${i.key} needs a label, a value and a reason`);
  const r=sp.requirements;assert.ok(r.name&&r.redundancy&&r.budget!==undefined,`${scale}: requirement gaps`);
  const dc=scale==='datacenter'||scale==='ai-pod';assert.equal(r.wireless,!dc,`${scale}: Wi-Fi`);
  const d=quickDesign({scale,users:scale==='home'?3:scale==='campus'?400:30,vendor:'any'});
  assert.ok(d.devices.length&&d.checks.length&&d.lab,`${scale}: design`);
  assert.deepEqual(d.checks.filter(c=>c.status==='fail').map(c=>c.title),[],`${scale}: a three-answer plan must not fail its own checks`);
  assert.equal(d.inferred.length,sp.inferred.length);
 }
 // "More options" wins over every inferred value
 const o=quickDesign({scale:'campus',users:200},{voice:false,cameras:0,redundancy:'none',constraints:{floorAreaM2:400}});
 assert.equal(o.project.brief.requirements.apps.voip,false);
 assert.equal(o.project.brief.requirements.constraints?.floorAreaM2,400);
 assert.equal(o.project.brief.request.redundancy,'none');
});
