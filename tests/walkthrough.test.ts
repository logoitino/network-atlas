import {budget} from './timing.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {PROCEDURES,STEP_TARGETS,resolveStepTarget,checkStep,checkProcedure,procedureFor,procedureById,autoLabelCables} from '../src/learn/procedures.ts';
import {walkNext,walkOrder,walkStart} from '../src/learn/walkthrough.ts';
import type {GuideStep} from '../src/learn/howto.ts';
import {CAREER_LEVELS,recordWalkthrough,handsOnEarned,recordLevel,type CareerProgress} from '../src/learn/career.ts';
import {blank,make,type Board,type Device} from '../src/board.ts';
import {plugService,syncPowerFeeds,serviceTypesFor} from '../src/service.ts';
import {board,dev,host,wire,plug,patch,seat} from '../src/exercises/kit.ts';
import {metaPodPreset} from '../src/presets.ts';

const NEW=['cable-managers','blanking','desktop-shelf','keystone-panel','mpo-cassette','trace-cable','fan-thermal','unifi-firmware'];
const rack={id:'rk',name:'Rack A01',units:42};
const sw=():Device=>({...make('switch',0),id:'sw',name:'SW1',rack:'rk',unit:40});
const pdu=(id:string,name:string,side:'left'|'right'):Device=>({...make('power',2),id,name,modelKey:'pdu-0u-ap8868' as never,rack:'rk',unit:1,zeroU:{side}});
const cord=(b:Board,devId:string,psu:number,p:string)=>{const d=b.devices.find(x=>x.id===devId)!;for(const t of serviceTypesFor(d,`Pwr${psu}`))for(let o=1;o<40;o++){const r=plugService(b,{device:devId,port:`Pwr${psu}`},{device:p,port:`Out${o}`},t);if(r.board)return r.board;}throw new Error('no cord');};

test('every step of every procedure has a walkthrough target; the table matches the step counts',()=>{
 for(const p of PROCEDURES){const t=STEP_TARGETS[p.id];assert.ok(t,`${p.id}: no targets`);assert.equal(t.length,p.steps.length,`${p.id}: ${t.length} targets for ${p.steps.length} steps`);
  for(const s of p.steps){assert.ok(s.target,`${p.id}: step without target`);if(s.target!.kind==='menu'||s.target!.kind==='tab')assert.ok(s.target!.menu,`${p.id}: menu/tab target needs a menu`);}}
});

test('new passive-hardware procedures exist and are complete',()=>{
 for(const id of NEW){const p=procedureById(id)!;assert.ok(p,id);assert.ok(p.steps.length>=4&&p.tools.length&&p.safety.length&&p.mistakes.length,id);}
 const t=(id:string)=>JSON.stringify(procedureById(id));
 assert.match(t('blanking'),/recirculat/i);assert.match(t('keystone-panel'),/bond/i);assert.match(t('keystone-panel'),/T568B/);
 assert.match(t('mpo-cassette'),/method B/);assert.match(t('fan-thermal'),/1–3 minutes/);assert.match(t('unifi-firmware'),/gateway .*last/i);
 assert.match(t('desktop-shelf'),/vented/);assert.match(t('trace-cable'),/visual fault locator/i);assert.match(t('cable-managers'),/vertical/i);
 assert.equal(procedureFor({action:'install-blanking'})?.id,'blanking');assert.equal(procedureFor({action:'cassette'})?.id,'mpo-cassette');assert.equal(procedureFor({text:'how do I trace this cable'})?.id,'trace-cable');
});

test('resolveStepTarget resolves real board objects (PSU slot, fan slot, rack U, cable, port, menu)',()=>{
 let b=syncPowerFeeds({...blank(),racks:[rack],devices:[sw(),pdu('pa','PDU A1','left'),pdu('pb','PDU B1','right')]});
 b=patch(b,'sw',d=>({...d,hw:{...d.hw,fans:[{slot:2,installed:true,failed:true}]}}));
 const psu=resolveStepTarget(b,'psu-hot-swap',3)!;assert.equal(psu.kind,'psu');assert.equal(psu.deviceId,'sw');assert.equal(psu.slot,'1');
 const fan=resolveStepTarget(b,'fan-swap',2)!;assert.deepEqual([fan.kind,fan.deviceId,fan.slot],['fan','sw','2']);
 const u=resolveStepTarget(b,'rack-mount',3,'sw')!;assert.deepEqual([u.kind,u.rack,u.u],['rack-u','rk',40]);
 const tab=resolveStepTarget(b,'psu-hot-swap',0)!;assert.equal(tab.kind,'tab');assert.equal(tab.menu,'CLI');assert.match(tab.label,/SW1 → CLI/);
 const free=resolveStepTarget({...b,devices:b.devices.filter(d=>d.id!=='sw')},'blanking',0)!;assert.equal(free.kind,'rack-u');assert.equal(free.u,42);
 const f=board([dev('a','switch','A',100,100),dev('z','switch','Z',300,100)]);const lit=plug(f,'a','Fo1','z','Fo1','om4-lc-lc');
 const cab=resolveStepTarget(lit,'trace-cable',0)!;assert.equal(cab.kind,'cable');assert.equal(cab.cableId,lit.cables[0].id);
 const opt=resolveStepTarget(seat(lit,'z','Fo1','LR'),'optic',1)!;assert.equal(opt.kind,'optic');assert.ok(['a','z'].includes(opt.deviceId!));assert.equal(opt.slot,'Fo1');
 assert.equal(resolveStepTarget(b,'nope',0),null);assert.equal(resolveStepTarget(b,'psu-hot-swap',99),null);
});

test('per-step checks follow the real hardware: PSU swap, fan out, optic seated, U occupied, A/B',()=>{
 let b=syncPowerFeeds({...blank(),racks:[rack],devices:[sw(),pdu('pa','PDU A1','left'),pdu('pb','PDU B1','right')]});
 assert.equal(checkStep('pdu',0,{board:b})!.ok,true);
 b=cord(cord(b,'sw',1,'pa'),'sw',2,'pb');assert.equal(checkStep('psu-hot-swap',5,{board:b})!.ok,true);assert.equal(checkStep('pdu',1,{board:b})!.ok,true);
 const pulled=patch(b,'sw',d=>({...d,hw:{...d.hw,psus:[{slot:1,installed:false},{slot:2,installed:true}]}}));
 assert.equal(checkStep('psu-hot-swap',3,{board:pulled})!.ok,true);assert.equal(checkStep('psu-hot-swap',4,{board:pulled})!.ok,false);assert.equal(checkStep('psu-hot-swap',4,{board:b})!.ok,true);
 const fanOut=patch(b,'sw',d=>({...d,hw:{...d.hw,fans:[{slot:1,installed:false}]}}));assert.equal(checkStep('fan-swap',2,{board:fanOut})!.ok,true);assert.equal(checkStep('fan-thermal',3,{board:fanOut})!.ok,false);
 assert.equal(checkStep('rack-mount',3,{board:b,device:b.devices[0]})!.ok,true);assert.match(checkStep('rack-mount',3,{board:b,device:b.devices[0]})!.detail,/U40/);
 const f=board([dev('a','switch','A',100,100,{optics:{Fo1:'empty'}}),dev('z','switch','Z',300,100)]);
 assert.equal(checkStep('optic',1,{board:f,device:f.devices[0]})!.ok,false);assert.equal(checkStep('optic',1,{board:seat(f,'a','Fo1','SR'),device:f.devices[0]})!.ok,true);
 assert.equal(checkStep('firmware',0,{board:b}),null,'reading release notes is not observable');
});

test('new procedure board checks: blanking, managers, shelf, keystone, MPO polarity, trace, UniFi firmware',()=>{
 const R={id:'r1',name:'Rack 1',units:42};
 const open=board([dev('s','switch','S',300,200,{rack:'r1',unit:40})],[],[{...R,blanking:false}]);assert.equal(checkProcedure('blanking',{board:open})!.ok,false);
 assert.equal(checkProcedure('blanking',{board:board([dev('s','switch','S',300,200,{rack:'r1',unit:40})],[],[R])})!.ok,true);
 const noMgr=board([dev('s','switch','S',300,200,{rack:'r1',unit:40})],[],[R]);assert.equal(checkProcedure('cable-managers',{board:noMgr})!.ok,false);
 const mgr=board([dev('s','switch','S',300,200,{rack:'r1',unit:40}),dev('m','patch','HCM',300,240,{modelKey:'hcm-1u' as never,rack:'r1',unit:39})],[],[R]);assert.equal(checkProcedure('cable-managers',{board:mgr})!.ok,true);
 const gw=board([dev('gw','router','GW-1',300,200,{modelKey:'ucg-max' as never})]);const sh=checkProcedure('desktop-shelf',{board:gw});assert.ok(sh);
 const ks=board([dev('k','patch','KS',300,200,{modelKey:'cat6a-24-stp' as never,rack:'r1',unit:38})],[],[R]);assert.match(checkProcedure('keystone-panel',{board:ks})!.detail,/nothing is patched/);
 const lit=plug(board([dev('a','switch','A',100,100),dev('z','switch','Z',300,100)]),'a','Fo1','z','Fo1','om4-lc-lc');
 assert.match(checkProcedure('trace-cable',{board:lit})!.detail,/no label/);assert.equal(checkProcedure('trace-cable',{board:autoLabelCables(lit).board})!.ok,true);
 const pod=metaPodPreset();for(const p of PROCEDURES){for(let i=0;i<p.steps.length;i++){const t0=performance.now();resolveStepTarget(pod,p.id,i);checkStep(p.id,i,{board:pod});assert.ok(performance.now()-t0<budget(500),`${p.id}#${i} slow`);}}
});

test('career: optional Hands-on badge per level, earned by a complete walkthrough, never gating completion',()=>{
 for(const l of CAREER_LEVELS){assert.ok(l.handsOn&&procedureById(l.handsOn.procedure),l.id);assert.match(l.handsOn.badge.id,/^hands-on-/);}
 let p:CareerProgress={exercises:{}};const home=CAREER_LEVELS[0],n=procedureById(home.handsOn!.procedure)!.steps.length;
 p=recordWalkthrough(p,home.handsOn!.procedure,Array(n-1).fill(true),n);assert.equal(handsOnEarned(p,'home'),false,'incomplete walkthrough');
 p=recordWalkthrough(p,home.handsOn!.procedure,[...Array(n-1).fill(true),false],n);assert.equal(handsOnEarned(p,'home'),false);
 p=recordWalkthrough(p,home.handsOn!.procedure,Array(n).fill(true),n);assert.equal(handsOnEarned(p,'home'),true);assert.deepEqual(p.career!.levels.home!.walkthroughs,[home.handsOn!.procedure]);
 assert.equal(p.career!.levels.home!.completedAt,undefined,'hands-on does not complete the level');
 p=recordLevel(p,{level:'home',objectives:[],done:0,total:0,complete:true},{now:5});assert.equal(handsOnEarned(p,'home'),true,'kept after completion');assert.equal(p.career!.levels.home!.completedAt,5);
});

/* Guide-step Walk-me-through (Dec 21 Form request) — a different walk from the procedure hands-on walkthroughs above:
   stepwise guidance through a HowTo/exercise's core steps (reveal + highlight, never apply). */
const gstep=(id:string,extra?:boolean):GuideStep=>({id,phase:'x',title:id,why:'',do:{},...(extra?{extra:true}:{})} as GuideStep);
const GSTEPS=[gstep('a'),gstep('b'),gstep('c'),gstep('x1',true),gstep('d')];

test('guide walk order visits the counted core steps in panel order, skipping optional extras',()=>{
 assert.deepEqual(walkOrder(GSTEPS),['a','b','c','d']);
 assert.deepEqual(walkOrder([]),[]);
});

test('guide walk next/prev moves one step and stops (undefined) past either end, never wrapping',()=>{
 const o=walkOrder(GSTEPS);
 assert.equal(walkNext(o,'a',1),'b');assert.equal(walkNext(o,'c',1),'d');assert.equal(walkNext(o,'d',1),undefined);
 assert.equal(walkNext(o,'d',-1),'c');assert.equal(walkNext(o,'a',-1),undefined);
 assert.equal(walkNext(o,'nope',1),undefined);assert.equal(walkNext([], 'a',1),undefined);
});

test('guide walk start prefers the asked step when unfinished, else resumes at the first unfinished step',()=>{
 const o=walkOrder(GSTEPS);
 assert.equal(walkStart(o,new Set(), 'c'),'c');
 assert.equal(walkStart(o,new Set(['c']), 'c'),'a');
 assert.equal(walkStart(o,new Set(['a','b'])),'c');
 assert.equal(walkStart(o,new Set(['a','b','c','d'])),'a');
 assert.equal(walkStart([],new Set()),undefined);
});
