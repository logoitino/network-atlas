/* v49 truth pass 2 — the planner rows of /tmp/atlas/truth/AUDIT-2.md.
   Each case names the audit id it closes, so a later pass can find the claim and the code together. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {POE_CLASS,poeClassFor,pseWattsFor,poeNeed,poeFits,HEADROOM,PD_W,PD_CLASS} from '../src/planner/poe.ts';
import {AP_RULE,AP_RULE_WHY,apCountFor} from '../src/planner/wifi.ts';
import {LEASE_MIN,LEASE_WHY} from '../src/planner/campus.ts';
import {CFM_PER_KW_DESIGN,CFM_PER_KW_DT_F,CFM_PER_KW_WHY,RUNTIME_EXPONENT,RUNTIME_WHY,batteryRuntimeMin} from '../src/dc/dcim.ts';
import {planNetwork,defaultRequest,planScenario} from '../src/planner/index.ts';
import {recommendEquipment,requestToRequirements} from '../src/planner/advisor.ts';
import {capacityReport} from '../src/capacity.ts';

test('A306: PoE is budgeted in PSE class power, and each number says which side it is',()=>{
 // IEEE 802.3af/at/bt: the switch reserves the class maximum, the device draws less
 for(const c of POE_CLASS)assert.ok(c.pse>c.pd,`class ${c.cls}: PSE ${c.pse} must exceed PD ${c.pd}`);
 assert.deepEqual([poeClassFor(25.5).cls,poeClassFor(25.5).pse,poeClassFor(25.5).pd],[4,30,25.5],'a 25.5 W AP is class 4: 30 W at the switch');
 assert.equal(poeClassFor(6.5,PD_CLASS['cp-8841']).cls,2,'a data-sheet class wins over arithmetic (6.5 W is class 2, PD max 6.49 W)');
 assert.equal(pseWattsFor(0),0,'an unpowered device reserves nothing');
 const need=poeNeed([{what:'AP',n:2,pdEach:PD_W.cw9166i,cls:PD_CLASS.cw9166i},{what:'phone',n:10,pdEach:PD_W['cp-8841'],cls:PD_CLASS['cp-8841']}]);
 assert.equal(need.pdW,Math.round(2*25.5+10*6.5));assert.equal(need.pseW,2*30+10*7);
 // the planner prints both figures, so neither reads as the other
 const r=recommendEquipment(requestToRequirements({tier:'commercial',users:60,wifi:true,voice:true,cameras:4,servers:1,redundancy:'basic',growthPct:20}));
 const line=r.assumptions.find(a=>/reserves/.test(a))!;
 assert.match(line,/W of device draw reserves \d+ W at the switch/);assert.match(line,/class \d/);
 const campus=planNetwork({...defaultRequest('small-business')});
 assert.match(campus.rationale.find(x=>/PoE/.test(x))!,/device draw, for which the switches reserve/);
});

test('A308: one PoE headroom rule, everywhere, stated as a design choice',()=>{
 assert.equal(HEADROOM,0.8);
 const need=poeNeed([{what:'AP',n:10,pdEach:25.5,cls:4}]); // 10 × class 4 = 300 W reserved
 assert.equal(poeFits(need,350).ok,false,'300 of 350 W is past the 80 % rule');
 assert.equal(poeFits(need,350).over,false,'past the headroom rule is not yet over budget');
 assert.equal(poeFits(need,400).ok,true,'300 of 400 W is inside it');
 assert.equal(poeFits(need,200).over,true,'300 of 200 W is over budget');
 // the campus builder warned at 90 % before this pass; every PoE check now reads the same constant
 const campus=planNetwork({...defaultRequest('commercial')});
 for(const w of campus.warnings.filter(x=>/PoE/.test(x)))assert.match(w,new RegExp(`${Math.round(HEADROOM*100)} % headroom`));
});

test('A300: Wi-Fi AP sizing is labelled a rule of thumb, with what it is based on',()=>{
 assert.match(AP_RULE_WHY,/rule of thumb/);assert.match(AP_RULE_WHY,/survey/);
 assert.equal(AP_RULE.clientsPerUser,1.5);assert.equal(AP_RULE.perAp.normal,25);assert.equal(AP_RULE.m2PerAp.normal,150);
 assert.equal(apCountFor(400).aps,24);assert.equal(apCountFor(10,{floorAreaM2:1500}).aps,10,'area can need more APs than clients do');
 const r=recommendEquipment(requestToRequirements({tier:'commercial',users:150,wifi:true,voice:false,servers:0,redundancy:'none',growthPct:20}));
 assert.match(r.items.find(i=>/access point/i.test(i.role))!.why,/rule of thumb/);
 const campus=planNetwork({...defaultRequest('commercial')});
 assert.ok(campus.bom.find(b=>b.kind==='ap')!.why.includes('rule of thumb'),'the BOM line says so too');
});

test('A305: every AP PoE figure says where it came from',()=>{
 const r=recommendEquipment(requestToRequirements({tier:'commercial',users:150,wifi:true,voice:false,servers:0,redundancy:'none',growthPct:20}));
 const a=r.assumptions.find(x=>/PoE draw/.test(x))!;
 assert.match(a,/data sheet|confirm against/);
});

test('A322: one guest lease value, in the plan and in the config it types',()=>{
 assert.equal(LEASE_MIN.office,480);assert.equal(LEASE_MIN.guest,120);
 assert.match(LEASE_WHY,/design choice/);
 const p=planNetwork({...defaultRequest('commercial'),guestWifi:true});
 const pools=p.board.devices.flatMap(d=>d.net?.dhcpPools??[]);
 assert.ok(pools.length,'the plan has DHCP pools');
 for(const pool of pools)assert.equal(pool.leaseMin,/guest/i.test(pool.name)?LEASE_MIN.guest:LEASE_MIN.office,`${pool.name} lease`);
 const guide=planNetwork({...defaultRequest('commercial'),guestWifi:true},{unconfigured:true}).buildGuide.flatMap(s=>s.cli??[]);
 assert.ok(guide.some(l=>l.trim()==='lease 0 2 0'),'the guest pool types its 2-hour lease');
 assert.ok(guide.some(l=>l.trim()==='lease 0 8 0'),'staff pools type their 8-hour lease');
});

test('A311: the data-centre oversubscription target is a design target, not a standard',()=>{
 const dc=planNetwork({...defaultRequest('data-center')});
 assert.match(dc.rationale.find(x=>/Oversubscription/.test(x))!,/design target, not a standard/);
});

test('A317 / A318: the airflow figure states its ΔT, and the UPS runtime says it is an estimate',()=>{
 assert.equal(CFM_PER_KW_DESIGN,140);
 assert.equal(CFM_PER_KW_DT_F,22.6,'CFM = 3.16 × W ÷ ΔT(°F) ⇒ 140 CFM/kW is ΔT 22.6 °F');
 assert.match(CFM_PER_KW_WHY,/3\.16 × W ÷ ΔT/);assert.match(CFM_PER_KW_WHY,/not a standard/);
 assert.equal(RUNTIME_EXPONENT,1.15);
 assert.match(RUNTIME_WHY,/estimate/);assert.match(RUNTIME_WHY,/vendor runtime chart/);
 assert.ok(batteryRuntimeMin(10,100,50)>10,'half the load runs longer than the rated point');
 assert.equal(batteryRuntimeMin(10,100,100),10);
});

test('A192 / A193: multicast and licence lines follow the platform the lab is typing on',()=>{
 for(const id of ['multicast-video','capstone'] as const){
  const cli=planScenario(id,{},{unconfigured:true}).buildGuide.flatMap(s=>s.cli??[]);
  assert.ok(cli.some(l=>l.trim()==='ip multicast-routing'),`${id}: the documented IOS-XE form`);
  // `distributed` is optional in both the C9300 and the IOS XE 17.x router guides (it turns on Multicast Distributed
  // Switching), so the lab types the plain form on every platform
  assert.ok(!cli.some(l=>/ip multicast-routing distributed/.test(l)),`${id}: the optional distributed keyword is not typed`);
 }
 const cap=planScenario('capstone',{},{unconfigured:true}).buildGuide.flatMap(s=>s.cli??[]);
 const lic=cap.find(l=>/^license boot level/.test(l));
 assert.equal(lic,'license boot level network-advantage addon dna-advantage','Catalyst 9000 documents the level with its add-on');
});
