import test from 'node:test';
import assert from 'node:assert/strict';
import {capacityReport,recommendEquipment,planRequirementsQuestions,modelSpec,type RecRequest} from '../src/capacity.ts';
import {planNetwork,defaultRequest,type NetworkTier} from '../src/planner/index.ts';
import {applianceModels,isReference} from '../src/references.ts';
import {board,dev,host,wire} from '../src/exercises/kit.ts';

const validModel=(k:string)=>isReference(k)||Object.values(applianceModels).some(l=>l.some(m=>m.key===k));
const sev=(r:ReturnType<typeof capacityReport>,re:RegExp)=>r.limits.filter(l=>re.test(l.title)).map(l=>l.severity);
const hosts=(n:number,sw:string,from=1,pfx='h')=>{const hs=Array.from({length:n},(_,i)=>host(`${pfx}${i}`,`${pfx.toUpperCase()}${i}`,100+i*30,600,`10.0.0.${i+10}`));return {hs,cables:hs.map((h,i)=>wire(`${pfx}c${i}`,h.id,'Cu1',sw,`Cu${from+i}`,'cat6-ethernet'))};};

test('advisor: every tier meets port and PoE needs with ≥20 % headroom, real models, explained choices',()=>{
 const cases:RecRequest[]=[
  {tier:'home',users:4,wifi:true,redundancy:'none',cameras:2},
  {tier:'small-business',users:30,wifi:true,voice:true,cameras:6,servers:2,redundancy:'basic',wanMbps:500},
  {tier:'small-business',users:45,wifi:true,voice:true,cameras:20,redundancy:'basic',budget:'low',growthPct:5},
  {tier:'commercial',users:150,wifi:true,voice:true,cameras:16,servers:4,redundancy:'basic',wanMbps:1000},
  {tier:'enterprise',users:1200,wifi:true,voice:true,cameras:60,servers:20,sites:4,redundancy:'full',wanMbps:10000,budget:'high'},
  {tier:'datacenter',users:0,wifi:false,redundancy:'full',dcRacks:4,servers:32,serverNicG:100},
  {tier:'datacenter',users:0,wifi:false,redundancy:'basic',dcRacks:6,servers:60,serverNicG:25},
 ];
 for(const req of cases){
  const r=recommendEquipment(req),name=`${req.tier} ${req.users}`;
  assert.ok(r.items.length>=2,name);
  for(const it of r.items){assert.ok(validModel(it.model),`${name}: ${it.model} is not a catalog model`);assert.ok(it.qty>0&&it.why.length>30,`${name}: ${it.role} lacks a why`);for(const a of it.alternatives)assert.ok(validModel(a.model)&&a.tradeoff.length>10,`${name}: bad alternative ${a.model}`);}
  assert.ok(r.assumptions.some(a=>/not in the lab model data/.test(a)),'says what the data lacks');assert.ok(r.assumptions.some(a=>/No prices/.test(a)));
  assert.ok(!JSON.stringify(r).match(/\$\s?\d/),'never quotes prices');
  if(req.tier==='datacenter'){assert.ok(r.items.some(i=>/RSW|Leaf/.test(i.role))&&r.items.some(i=>/Fabric|Spine/.test(i.role)));continue;}
  const acc=r.items.find(i=>/PoE (access )?switch/i.test(i.role))!,s=modelSpec(acc.model);
  const raw=Math.round(req.users*(req.wiredPerUser??1))+(req.voice?req.users:0)+r.needs.aps+(req.cameras??0);
  assert.ok(r.needs.accessPorts>=Math.ceil(raw*1.2),`${name}: growth headroom`);
  assert.ok(acc.qty*s.rj45>=r.needs.accessPorts,`${name}: ${acc.qty}×${s.rj45} ports < ${r.needs.accessPorts}`);
  assert.ok(acc.qty*(s.poeW??0)*0.8>=r.needs.poeW,`${name}: PoE ${acc.qty}×${s.poeW} W vs ${r.needs.poeW} W`);
  assert.ok(r.items.some(i=>/firewall|gateway|router/i.test(i.role)));
  if(req.redundancy==='full'){assert.ok(s.psus>=2,'full redundancy picks dual-PSU access switches');assert.equal(r.items.find(i=>/firewall/i.test(i.role))!.qty,2);}
  if(req.wifi&&req.tier!=='home')assert.ok(r.items.find(i=>i.role==='Wi-Fi access point')!.qty>=Math.ceil(req.users/25));
 }
 assert.ok(planRequirementsQuestions.some(q=>q.id==='growthPct')&&planRequirementsQuestions.some(q=>q.id==='wanMbps'));
 const p=planNetwork(defaultRequest('commercial'));assert.ok(p.equipment&&p.equipment.items.length>3&&p.equipment.tips.length>0);
});

test('capacity: full switch, PoE over budget, PoE device on a non-PoE port',()=>{
 const sw=dev('sw','switch','SW-24',400,300,{modelKey:'c9200l-24p-4x'}),core=dev('core','switch','Core',400,100,{modelKey:'c9300-48p',net:{ipRouting:true}});
 const {hs,cables}=hosts(23,'sw');
 const r=capacityReport(board([sw,core,...hs],[...cables,wire('up','sw','Fo1','core','Fo1','om4-lc-lc')]));
 assert.deepEqual(sev(r,/SW-24 is \d+ % full/),['warning']);
 assert.equal(r.devices.find(d=>d.device==='sw')!.ports.used,24);
 const aps=Array.from({length:16},(_,i)=>dev(`ap${i}`,'ap',`AP${i}`,100+i*40,600,{modelKey:'cw9166i'}));
 const r2=capacityReport(board([sw,...aps],aps.map((a,i)=>wire(`a${i}`,a.id,'Cu1','sw',`Cu${i+1}`,'cat6a-ethernet'))));
 // audit A306: the budget is spent in PSE class power — 16 class-4 APs reserve 16 × 30 W, for 16 × 25.5 W of draw
 assert.deepEqual(sev(r2,/PoE 480 W reserved of 370 W .*408 W of device draw/),['critical']);assert.equal(r2.devices.find(d=>d.device==='sw')!.poe?.usedW,480);
 const rtr=dev('r','router','Router',400,100),ap=dev('apx','ap','AP-X',400,400,{modelKey:'cw9166i'});
 assert.ok(sev(capacityReport(board([rtr,ap],[wire('x','apx','Cu1','r','Cu2','cat6a-ethernet')])),/has no PoE/).includes('critical'));
});

test('capacity: 48×1G with a single 1G uplink is oversubscribed and a single point of failure',()=>{
 const c1=dev('c1','switch','core-1',300,100,{modelKey:'c9300-48p',net:{ipRouting:true}}),c2=dev('c2','switch','core-2',700,100,{modelKey:'c9300-48p',net:{ipRouting:true}});
 const acc=dev('acc','switch','access-1',500,300,{modelKey:'c9300-48p',psus:[true,false]});
 const {hs,cables}=hosts(47,'acc');
 const acc2=dev('acc2','switch','access-2',800,300,{modelKey:'c9300-48p'}),pc2=host('pc2','PC2',800,600,'10.0.0.200');
 const r=capacityReport(board([c1,c2,acc,acc2,pc2,...hs],[...cables,wire('u','acc','Cu48','c1','Cu1','cat6-ethernet'),wire('cc','c1','Fo1','c2','Fo1','om4-lc-lc'),wire('a2','acc2','Fo1','c2','Fo2','om4-lc-lc'),wire('a2b','acc2','Fo2','c1','Fo2','om4-lc-lc'),wire('p2','pc2','Cu1','acc2','Cu1','cat6-ethernet')]));
 const d=r.devices.find(x=>x.device==='acc')!;assert.equal(d.oversub,47);assert.equal(d.uplinkGbps,1);assert.equal(d.accessGbps,47);assert.equal(d.psuRedundant,false);
 assert.deepEqual(sev(r,/access-1 oversubscribed 47:1/),['warning']);
 assert.deepEqual(sev(r,/access-1 has a single uplink/),['warning'],'core-2 could carry it');
 assert.deepEqual(sev(r,/access-1 is running on one PSU/),['warning']);
 assert.ok(r.score<=85,`score ${r.score}`);
 assert.ok(r.performance.some(p=>/PortFast/.test(p.title)));
});

test('capacity: copper over 100 m, L3 config without routing, Wi-Fi density, rack power',()=>{
 const a=dev('a','switch','Far-A',-2300,100,{modelKey:'c9300-48p'}),z=dev('z','switch','Far-Z',3100,100,{modelKey:'c9300-48p',net:{svis:{'10':{ip:'10.0.10.1',mask:'255.255.255.0'},'20':{ip:'10.0.20.1',mask:'255.255.255.0'}}}});
 const r=capacityReport(board([a,z],[wire('l','a','Cu1','z','Cu1','cat6-ethernet')]));
 assert.ok(sev(r,/exceeds the cat6-ethernet limit/).includes('critical'));
 assert.ok(sev(r,/Far-Z has L3 configuration but is not routing/).includes('warning'));
 const sw=dev('sw','switch','SW',400,300,{modelKey:'c9300-48p'}),ap=dev('ap','ap','AP',400,100,{modelKey:'cw9166i'});
 const {hs,cables}=hosts(40,'sw',2);
 assert.ok(sev(capacityReport(board([sw,ap,...hs],[...cables,wire('apc','ap','Cu1','sw','Cu1','cat6a-ethernet')])),/clients per Wi-Fi AP/).includes('warning'));
 const dc=planNetwork({...defaultRequest('data-center'),vendor:'meta-ocp',racks:2,serversPerRack:20,redundancy:'none',budget:'low'}).board;
 const over={...dc,devices:dc.devices.filter(d=>!(d.modelKey==='orv3-power-shelf'))};
 assert.ok(capacityReport(over).limits.some(l=>/power capacity|redundancy headroom/.test(l.title)));
});

test('capacity: healthy planner boards raise nothing above info',()=>{
 const reqs=[...(['home','small-business','commercial','enterprise','data-center'] as NetworkTier[]).map(t=>defaultRequest(t)),{...defaultRequest('commercial'),redundancy:'high' as const},{...defaultRequest('enterprise'),users:1200},{...defaultRequest('data-center'),racks:4,vendor:'cisco' as const},{...defaultRequest('data-center'),racks:8}];
 for(const q of reqs){const r=capacityReport(planNetwork(q).board),bad=r.limits.filter(l=>l.severity!=='info');
  assert.deepEqual(bad.map(l=>l.title),[],`${q.tier} ${q.vendor??''} ${q.racks??''}`);assert.ok(r.score>=90);assert.ok(r.devices.length>0&&r.performance.length>0);}
});
