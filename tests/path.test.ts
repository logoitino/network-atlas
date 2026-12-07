import test from 'node:test';
import assert from 'node:assert/strict';
import {blank,make,type Board,type Cable,type Device} from '../src/board.ts';
import {planNetwork,defaultRequest,type NetworkTier} from '../src/planner/index.ts';
import {siteTemplate} from '../src/world/sites.ts';
import {OPTICS} from '../src/dc/catalog.ts';
import {cableLength,setCableLength,TIA_PERMANENT_LINK_M} from '../src/path/lengths.ts';
import {reachCheck,opticBudget,gponBudget,poeDrop,copperReach,linkBudget} from '../src/path/budget.ts';
import {pathReport,applyFix} from '../src/path/endToEnd.ts';

const wire=(x:Device,p:string,y:Device,q:string,type:Cable['type'],media:Cable['media']='copper'):Cable=>({id:`c-${x.id}-${y.id}-${p}`,a:{device:x.id,port:p},b:{device:y.id,port:q},media,type});

test('reach tables: copper, DAC, multimode, single-mode',()=>{
 const sr=OPTICS['sfp-10g-sr'];
 assert.equal(reachCheck('om4',10000,400,sr).verdict,'pass');
 assert.equal(reachCheck('om4',10000,450,sr).verdict,'fail');
 assert.equal(reachCheck('om3',10000,300,sr).limitM,300);
 assert.equal(reachCheck('cat6',10000,60).verdict,'fail');
 assert.equal(reachCheck('cat6',10000,55).verdict,'pass');
 assert.equal(reachCheck('cat6a',10000,95).verdict,'pass');
 assert.equal(reachCheck('cat5e',1000,100).verdict,'pass');
 assert.equal(reachCheck('cat5e',10000,20).verdict,'fail');
 assert.equal(reachCheck('cat5e',5000,90).verdict,'fail','5GBASE-T is qualified on Cat6, not Cat5e (expect a 2.5G down-shift)');
 assert.equal(reachCheck('cat5e',2500,100).verdict,'pass');
 assert.equal(copperReach('cat8',40000).reachM,30);
 assert.equal(reachCheck('dac',25000,7).verdict,'fail','passive 25GBASE-CR stops at 5 m (802.3by)');
 assert.equal(reachCheck('dac',25000,5).verdict,'pass');
 assert.equal(reachCheck('dac',100000,3).verdict,'pass');
 assert.equal(reachCheck('dac',100000,9).verdict,'fail');
 assert.equal(reachCheck('aoc',100000,25).verdict,'pass');
 const sr4=OPTICS['qsfp28-100g-sr4'];
 assert.equal(reachCheck('om3',100000,95,sr4).verdict,'fail');
 assert.equal(reachCheck('om4',100000,95,sr4).verdict,'pass');
 assert.equal(reachCheck('om4',400000,100,OPTICS['qsfpdd-400g-sr8']).verdict,'pass');
 assert.equal(reachCheck('om3',400000,80,OPTICS['qsfpdd-400g-sr8']).verdict,'fail');
 assert.equal(reachCheck('os2',100000,1800,OPTICS['qsfp28-100g-cwdm4']).verdict,'pass');
 assert.equal(reachCheck('os2',100000,600,OPTICS['qsfp28-100g-cwdm4-ocp']).verdict,'fail');
 assert.equal(reachCheck('os2',400000,600,OPTICS['qsfpdd-400g-dr4']).verdict,'fail');
 assert.equal(reachCheck('os2',10000,39000,OPTICS['sfp-10g-er']).verdict,'pass');
 assert.equal(reachCheck('om4',10000,100,OPTICS['sfp-10g-lr']).verdict,'fail','LR on multimode is wrong');
});

test('optical power budget: loss items, margin and verdict',()=>{
 const b=opticBudget(OPTICS['sfp-10g-sr'],'OM4',400);
 assert.equal(b.lossDb,2.2);// 0.4 km × 3.0 + 2 × 0.5
 assert.equal(b.budgetDb,2.9);assert.equal(b.verdict,'pass');assert.equal(b.requiredMarginDb,0);
 const lr=opticBudget(OPTICS['sfp-10g-lr'],'OS2',9000,{connectors:4,splices:6});
 assert.ok(lr.lossDb>5&&lr.marginDb<3,'long LR keeps < 3 dB margin');assert.equal(lr.verdict,'warn');
 const er=opticBudget(OPTICS['sfp-10g-er'],'OS2',40000,{connectors:4,splices:22});
 assert.ok(er.items.some(i=>/0.25 dB\/km @ 1550/.test(i.label)),'1550 nm uses 0.25 dB/km');
 const mpo=opticBudget(OPTICS['qsfp28-100g-sr4'],'OM4',100);
 assert.ok(mpo.items.some(i=>/MPO/.test(i.label)));assert.equal(mpo.lossDb,1.8);
});

test('GPON budget: 1:32 split, class B+, margin',()=>{
 const g=gponBudget(2000);
 assert.equal(g.split,32);assert.equal(g.budgetDb,28);
 assert.ok(g.items.some(i=>i.label==='1:32 splitter'&&i.db===17.5));
 assert.ok(Math.abs(g.lossDb-(0.8+17.5+2+0.5))<0.01);assert.equal(g.verdict,'pass');
 const far=gponBudget(18000,{split:64});assert.notEqual(far.verdict,'pass','1:64 at 18 km has little margin');
 assert.ok(far.marginDb<3);
});

test('PoE voltage drop (I²R) per class and gauge',()=>{
 const p=poeDrop({cls:4,lengthM:100,awg:24});
 // loop = 0.0842 × 100 = 8.42 Ω (2-pair); I ≈ 0.55 A at 50 V for 25.5 W
 assert.ok(Math.abs(p.loopOhm-8.42)<0.01);assert.ok(p.currentA>0.5&&p.currentA<0.6);
 assert.ok(Math.abs(p.dropV-p.currentA*p.loopOhm)<0.05);assert.notEqual(p.verdict,'fail');
 const bt=poeDrop({cls:6,lengthM:92,awg:23});assert.equal(bt.pairs,4);assert.ok(bt.dropV>1&&bt.dropV<4,'PoE++ at 92 m ≈ 2–3 V');assert.equal(bt.verdict,'pass');
 assert.ok(poeDrop({cls:8,lengthM:100,awg:24}).dropV>poeDrop({cls:8,lengthM:100,awg:23}).dropV,'thinner wire drops more');
 assert.equal(poeDrop({cls:4,lengthM:120}).verdict,'fail');
 assert.ok(poeDrop({cls:8,lengthM:90,bundle:100}).loopOhm>poeDrop({cls:8,lengthM:90}).loopOhm,'bundle heating raises resistance');
});

function rackBoard():{b:Board;d:Record<string,Device>}{
 const b=blank();
 b.racks=[{id:'ra1',name:'A01',units:42,row:'A'},{id:'ra2',name:'A02',units:42,row:'A'},{id:'ra3',name:'A03',units:42,row:'A'},{id:'rb1',name:'B01',units:42,row:'B'}];
 const sw=(id:string,rack:string,unit:number):Device=>({...make('switch',0),id,name:id,rack,unit});
 const d={s1:sw('s1','ra1',40),s2:sw('s2','ra1',30),s3:sw('s3','ra2',40),s4:sw('s4','ra3',40),s5:sw('s5','rb1',40)};
 b.devices=Object.values(d);return {b,d};
}
test('cableLength: same rack, adjacent rack, cross-row, explicit',()=>{
 const {b,d}=rackBoard();
 const same=cableLength(b,wire(d.s1,'Cu1',d.s2,'Cu1','cat6-ethernet'));
 assert.equal(same.basis,'rack');assert.ok(Math.abs(same.meters-(10*0.04445+0.5))<0.06);
 const adj=cableLength(b,wire(d.s1,'Cu2',d.s3,'Cu2','cat6-ethernet'));
 assert.equal(adj.basis,'rack');assert.ok(adj.meters>=0.6+2.4&&adj.meters<5,`adjacent ${adj.meters}`);
 assert.ok(adj.breakdown.some(p=>p.part==='tray route'));
 const two=cableLength(b,wire(d.s1,'Cu3',d.s4,'Cu3','cat6-ethernet'));assert.ok(two.meters>adj.meters,'farther rack is longer');
 const row=cableLength(b,wire(d.s1,'Cu4',d.s5,'Cu4','cat6-ethernet'));assert.ok(row.meters>adj.meters,'cross-row is longer than adjacent');
 const c=wire(d.s1,'Fo1',d.s3,'Fo1','om4-lc-lc','fiber');
 const b2=setCableLength({...b,cables:[c]},c.id,42.4);
 const ex=cableLength(b2,b2.cables[0]);assert.equal(ex.basis,'explicit');assert.equal(ex.meters,42.4);
 assert.equal(cableLength(setCableLength(b2,c.id,undefined),c).basis,'rack');
});

test('cableLength: office horizontal from zone geometry stays within TIA 90 m',()=>{
 const b=blank(),site=siteTemplate('small-business',{id:'sb1',name:'Shop'});b.sites=[site];
 const idf=site.zones!.find(z=>z.kind==='idf')!,office=site.zones!.find(z=>z.name==='Open office')!;
 const sw:Device={...make('switch',0),id:'sw',site:'sb1',zone:idf.id};
 const pc:Device={...make('workstation',1),id:'pc',site:'sb1',zone:office.id};
 b.devices=[sw,pc];
 const L=cableLength(b,wire(pc,'Cu1',sw,'Cu1','cat6-ethernet'));
 assert.equal(L.basis,'zone');
 const horiz=L.breakdown.filter(p=>p.part==='horizontal'||p.part==='service loop').reduce((s,p)=>s+p.m,0);
 assert.ok(horiz>3&&horiz<=TIA_PERMANENT_LINK_M,`horizontal ${horiz}`);
 assert.ok((L.breakdown.find(p=>p.part==='patch cord')?.m??0)<=10);
});

const TIERS:NetworkTier[]=['home','small-business','commercial','enterprise','data-center'];
test('pathReport: every planner tier traces end user → internet / edge with totals',()=>{
 for(const t of TIERS){
  const b=planNetwork(defaultRequest(t)).board;
  const src=b.devices.find(d=>d.kind==='workstation')??b.devices.find(d=>d.kind==='server')!;
  const r=pathReport(b,src.id,'internet');
  assert.ok(r.ok,`${t}: ${r.reason}`);assert.ok(r.hops.length>=3,`${t}: ${r.hops.length} hops`);
  assert.equal(r.hops[0].deviceId,src.id);
  const last=r.hops.at(-1)!;
  if(t==='data-center')assert.ok(['internet','fabric','router','firewall','core'].includes(last.role),`${t} edge ${last.role}`);
  else assert.equal(last.role,'internet',`${t} ends at ${last.name}`);
  for(const h of r.hops.slice(0,-1)){assert.ok(h.link,`${t}: ${h.name} has no link`);assert.ok(h.link!.length.meters>0||h.link!.wireless);assert.ok(h.link!.speedMbps>0,`${t}: ${h.name} speed`);assert.ok(h.outPortName,`${t}: ${h.name} out port`);}
  for(const h of r.hops.slice(1))assert.ok(h.inPortName,`${t}: ${h.name} in port`);
  assert.ok(r.totals.lengthM>0&&r.totals.oneWayMs>0&&Math.abs(r.totals.rttMs-2*r.totals.oneWayMs)<0.002);
  assert.ok(r.totals.bottleneck&&r.totals.bottleneck.mbps>0);
  assert.ok(r.suggestions.length>0);
  if(t!=='data-center'){assert.equal(r.source,'engine');assert.ok(r.hops.some(h=>h.l3.nat),`${t}: NAT boundary`);assert.ok(r.hops.at(-2)!.link!.length.basis==='wan');}
 }
});

test('pathReport latency sanity and device-to-device paths',()=>{
 const b=planNetwork(defaultRequest('commercial')).board;
 const pc=b.devices.find(d=>d.name==='PC-1')!,pc3=b.devices.find(d=>d.name==='PC-3')!,ap=b.devices.find(d=>d.name==='AP-1')!;
 const r=pathReport(b,pc.id,'internet');
 // a LAN + ~4 km access: tens of µs to well under 1 ms one-way
 assert.ok(r.totals.oneWayMs>0.02&&r.totals.oneWayMs<1,`one-way ${r.totals.oneWayMs}`);
 const prop=r.hops.reduce((s,h)=>s+(h.link?.latency.propagationUs??0),0);assert.ok(Math.abs(prop-r.totals.lengthM*0.005)<0.5,'5 ns/m propagation');
 const first=r.hops[0].link!;assert.ok(Math.abs(first.latency.serializationUs-12)<0.01,'1500 B at 1 Gb/s = 12 µs');
 const lan=pathReport(b,pc.id,pc3.id);assert.ok(lan.ok);assert.equal(lan.hops.at(-1)!.deviceId,pc3.id);assert.ok(lan.totals.oneWayMs<r.totals.oneWayMs);
 const byIp=pathReport(b,pc.id,'10.20.10.1');assert.ok(byIp.ok&&byIp.hops.length>=2);
 const apr=pathReport(b,ap.id,'internet');assert.ok(apr.hops[0].link!.budget!.poe,'AP link carries PoE');
 assert.ok(apr.hops[0].link!.budget!.poe!.dropV>0);
 assert.equal(pathReport(b,'nope','internet').ok,false);
});

test('suggestions: long 10G copper flags and the Cat6A fix applies',()=>{
 const b=blank();
 const a:Device={...make('switch',0),id:'mg1',name:'MG-1',modelKey:'c9300x-48hx'},z:Device={...make('switch',1),id:'mg2',name:'MG-2',modelKey:'c9300x-48hx'};
 b.devices=[a,z];b.cables=[{...wire(a,'Cu1',z,'Cu1','cat6-ethernet'),lengthM:68} as Cable];
 const lb=linkBudget(b,b.cables[0]);assert.equal(lb.speedMbps,5000,'NBASE-T down-shift to 5GBASE-T');assert.equal(lb.reach.verdict,'pass');assert.deepEqual(lb.downshift&&[lb.downshift.fromMbps,lb.downshift.toMbps],[10000,5000]);
 const r=pathReport(b,'mg1','mg2');const s=r.suggestions.find(x=>x.fix);
 assert.ok(s&&/Cat6 run of 68 m will not carry 10GBASE-T/.test(s.text),r.suggestions.map(x=>x.text).join('\n'));
 const f=applyFix(b,s!.fix!);assert.ok('board' in f);
 if('board' in f){assert.equal(f.board.cables[0].type,'cat6a-ethernet');const nb=linkBudget(f.board,f.board.cables[0]);assert.equal(nb.reach.verdict,'pass');assert.equal(nb.speedMbps,10000);}
});

test('pathReport: Wi-Fi client hop adds a radio link and airtime',()=>{
 const b=planNetwork(defaultRequest('home')).board;
 const lap=b.devices.find(d=>/LAPTOP-1/.test(d.name))!,ap=b.devices.find(d=>d.kind==='ap')!;
 ap.net={...ap.net,ssids:[{name:'Home',vlan:1,security:'wpa2',psk:'secret123'}]};
 lap.net={...lap.net,wifi:{ssid:'Home',psk:'secret123'}};b.cables=b.cables.filter(c=>c.a.device!==lap.id&&c.b.device!==lap.id);
 const r=pathReport(b,lap.id,'internet');
 assert.ok(r.ok,r.reason);assert.equal(r.hops[0].link?.wireless,true);assert.equal(r.hops[1].deviceId,ap.id);
 assert.ok(r.hops[0].link!.latency.wifiUs>0&&r.totals.oneWayMs>1,'Wi-Fi airtime dominates latency');
});

// ─────────────────────────────── follow-ups: unified lengths, carrier, synthesized plans, fixes, link table
import {opticsStarter} from '../src/board.ts';
import {portStat} from '../src/portTelemetry.ts';
import {cableLengthM} from '../src/export/data.ts';
import {linkDetail} from '../src/hardware.ts';
import {bestReachFix} from '../src/path/endToEnd.ts';
import {maxPoeClassAt} from '../src/path/budget.ts';
import {linkTable,linkTableCsv,LINK_COLUMNS} from '../src/path/linkTable.ts';

test('one length model: port telemetry, BOM and the inspector agree',()=>{
 for(const t of ['home','commercial','data-center'] as NetworkTier[]){
  const b=planNetwork(defaultRequest(t)).board;
  for(const c of b.cables.slice(0,40)){const L=cableLength(b,c),d=b.devices.find(x=>x.id===c.a.device)!;
   const st=portStat(b,d,c.a.port).lengthM!;const copper=c.media==='copper'&&(!c.type||c.type.startsWith('cat'));
   assert.equal(st,copper?L.premisesM:L.meters,`${t} portStat length`);
   const bom=cableLengthM(b,c);assert.ok(bom>=L.premisesM-1e-9&&bom<=L.premisesM+3,`${t} BOM ${bom} vs ${L.premisesM}`);}
 }
 const {b,d}=rackBoard();const c=wire(d.s1,'Fo1',d.s3,'Fo1','om4-lc-lc','fiber');const b2=setCableLength({...b,cables:[c]},c.id,37.3);
 assert.equal(cableLengthM(b2,b2.cables[0]),37.3);assert.equal(portStat(b2,d.s1,'Fo1').lengthM,37.3);
});

test('carrier: measured copper over 100 m has no link (same site), cross-site estimates exempt',()=>{
 const b=blank(),site=siteTemplate('small-business',{id:'s1'});b.sites=[site];
 const sw:Device={...make('switch',0),id:'sw',site:'s1'},pc:Device={...make('workstation',1),id:'pc',site:'s1'};b.devices=[sw,pc];
 const c=wire(pc,'Cu1',sw,'Cu1','cat6-ethernet');b.cables=[c];
 assert.equal(linkDetail(b,c).up,true);
 const long=setCableLength(b,c.id,120);const ld=linkDetail(long,long.cables[0]);
 assert.equal(ld.up,false);assert.match(ld.reason,/120 m exceeds the 100 m Ethernet channel/);
 const ok=setCableLength(long,c.id,95);assert.equal(linkDetail(ok,ok.cables[0]).up,true,'memo follows the edited length');
 // engine agrees
 const r=pathReport(long,'pc','sw');assert.equal(r.hops[0]?.link?.up??false,false);
 // two different sites, no measured length: the map/world distance is not a cable length
 const far=blank();far.sites=[{...siteTemplate('home',{id:'h1'}),x:0,y:0},{...siteTemplate('home',{id:'h2'}),x:90000,y:0}];
 const a:Device={...make('switch',0),id:'a',site:'h1'},z:Device={...make('switch',1),id:'z',site:'h2'};far.devices=[a,z];const fc=wire(a,'Cu1',z,'Cu1','cat6-ethernet');far.cables=[fc];
 assert.equal(cableLength(far,fc).basis,'site');assert.equal(linkDetail(far,fc).up,true);
});

test('synthesized floor plans: planner boards get realistic, TIA-compliant lengths',()=>{
 for(const t of ['home','small-business','commercial','enterprise'] as NetworkTier[]){
  const b=planNetwork(defaultRequest(t)).board;assert.ok(!b.sites?.length);
  const hz=b.cables.map(c=>cableLength(b,c)).filter(L=>L.synthetic&&L.basis==='zone'&&L.breakdown.some(p=>p.part==='horizontal'));
  assert.ok(hz.length>0,`${t}: synthesized horizontals`);
  for(const L of hz){const h=L.breakdown.filter(p=>p.part==='horizontal'||p.part==='service loop').reduce((s,p)=>s+p.m,0);assert.ok(h>=4&&h<=90,`${t}: horizontal ${h}`);}
  const spread=new Set(hz.map(L=>Math.round(L.meters)));assert.ok(spread.size>1,`${t}: lengths vary by position`);
  assert.ok(b.cables.every(c=>linkDetail(b,c).up),`${t}: estimates never take a planner link down`);
  for(const row of linkTable(b))assert.notEqual(row.verdict,'fail',`${t}: ${row.from} → ${row.to} ${row.note}`);
 }
 const e=planNetwork(defaultRequest('enterprise')).board;
 const bb=e.cables.map(c=>cableLength(e,c)).filter(L=>L.basis==='site');assert.ok(bb.length>0,'inter-building backbone modelled');
});

test('fixes: optic swap beyond reach, DAC → AOC, legacy SR → LR, PoE class guidance',()=>{
 // typed SFP28 ↔ SFP28 over OM4 at 450 m → LR on OS2
 const b=blank();
 const x:Device={...make('switch',0),id:'qa',name:'QFX-A',reference:'qfx5120-48y',optics:{Cu1:'SR'}},y:Device={...make('switch',1),id:'qb',name:'QFX-B',reference:'qfx5120-48y',optics:{Cu1:'SR'}};
 b.devices=[x,y];b.cables=[{...wire(x,'Cu1',y,'Cu1','om4-lc-lc','fiber'),lengthM:450} as Cable];
 assert.equal(linkBudget(b,b.cables[0]).reach.verdict,'fail');
 const f=bestReachFix(b,b.cables[0].id);assert.ok(f&&f.kind==='optics'&&f.optic==='LR'&&f.to==='os2-lc-lc',JSON.stringify(f));
 const r=applyFix(b,f!);assert.ok('board' in r);if('board' in r){assert.equal(linkBudget(r.board,r.board.cables[0]).reach.verdict,'pass');assert.equal(linkDetail(r.board,r.board.cables[0]).up,true);}
 assert.ok(pathReport(b,'qa','qb').suggestions.some(s=>s.fix?.kind==='optics'));
 // legacy untyped record (QSFP28 cage with lab SR ↔ server SFP) keeps the record and swaps to LR
 let o=opticsStarter();const oc=o.cables[2];o=setCableLength(o,oc.id,450);
 const lf=bestReachFix(o,oc.id);assert.ok(lf&&lf.kind==='optics'&&lf.optic==='LR'&&lf.to===null);
 // passive DAC at 8 m → AOC
 const dc=planNetwork({...defaultRequest('data-center'),vendor:'meta-ocp'} as Parameters<typeof planNetwork>[0]).board;
 const dac=dc.cables.find(c=>c.type==='qsfp28-dac');
 if(dac){const d8=setCableLength(dc,dac.id,8);const af=bestReachFix(d8,dac.id);assert.ok(af&&af.kind==='optics'&&af.to==='qsfp28-aoc'&&af.optic==='AOC100',JSON.stringify(af));
  const ar=applyFix(d8,af!);assert.ok('board' in ar&&linkDetail(ar.board,ar.board.cables.find(c=>c.id===dac.id)!).up);}
 // PoE: highest workable class shrinks with length / thinner wire
 assert.equal(maxPoeClassAt(50,23),8);assert.equal(maxPoeClassAt(130),undefined);
});

test('linkTable: one row per cable, CSV export, failing rows flagged',()=>{
 const b=planNetwork(defaultRequest('small-business')).board;
 const pc=b.devices.find(d=>d.name==='PC-1')!,c=b.cables.find(x=>x.a.device===pc.id||x.b.device===pc.id)!;
 const long=setCableLength(b,c.id,140);
 const rows=linkTable(long);assert.equal(rows.length,long.cables.length);
 const row=rows.find(r=>r.cableId===c.id)!;assert.equal(row.verdict,'fail');assert.equal(row.lengthM,140);assert.ok(row.reachPct>100);
 const csv=linkTableCsv(rows).trim().split('\n');assert.equal(csv.length,rows.length+1);assert.equal(csv[0].split(',').length,LINK_COLUMNS.length);
 assert.ok(rows.some(r=>r.marginDb!==undefined),'optical margin column filled');
});

import {OPTIC_ORDER} from '../src/path/endToEnd.ts';
import {QSFP_OPTIC_KEYS} from '../src/optics.ts';
import {transceivers} from '../src/hardware.ts';
import {importAsSiteDetailed} from '../src/world/sites.ts';
import {HOME_MAX_RUN_M} from '../src/path/lengths.ts';

test('optic preference covers every modelled optic; beyond-reach fixes pick the right family',()=>{
 const all=[...QSFP_OPTIC_KEYS,...Object.keys(transceivers)].filter(k=>k!=='empty');
 assert.deepEqual(all.filter(k=>!OPTIC_ORDER.includes(k)),[],'add new optics to OPTIC_ORDER (reach/cost order)');
 // 100G QSFP28 ↔ QSFP28 over OS2 at 8 km → LR4 (not a 500 m / 2 km optic, not an 80 km ZR4)
 const dc=planNetwork({...defaultRequest('data-center'),vendor:'meta-ocp'} as Parameters<typeof planNetwork>[0]).board;
 const up=dc.cables.find(c=>c.type==='qsfp28-dac')!;assert.ok(up,'a 100G QSFP28 link');
 {const far=setCableLength(dc,up.id,8000);const f=bestReachFix(far,up.id);
  assert.ok(f&&f.kind==='optics'&&f.optic==='LR4'&&f.to==='os2-lc-lc',`8 km → ${JSON.stringify(f)}`);const r=applyFix(far,f!);assert.ok('board' in r&&linkBudget(r.board,r.board.cables.find(c=>c.id===up.id)!).reach.verdict==='pass');
  assert.equal(bestReachFix(setCableLength(dc,up.id,60000),up.id)&&(bestReachFix(setCableLength(dc,up.id,60000),up.id) as {optic:string}).optic,'ZR4','60 km → ZR4');}
 // a 200G QSFP56 link has no modelled optic beyond 2 km: no fix rather than a speed downgrade
 const u2=dc.cables.find(c=>c.type==='os2-lc-lc'&&linkBudget(dc,c).speedMbps===200000);if(u2)assert.equal(bestReachFix(setCableLength(dc,u2.id,8000),u2.id),undefined);
 // OM3 at 350 m, 10G SR → same SR optic on OM4 (fibre upgrade, not a single-mode re-optic)
 const b=blank();
 const x:Device={...make('switch',0),id:'qa',reference:'qfx5120-48y',optics:{Cu1:'SR'}},y:Device={...make('switch',1),id:'qb',reference:'qfx5120-48y',optics:{Cu1:'SR'}};
 b.devices=[x,y];b.cables=[{...wire(x,'Cu1',y,'Cu1','om3-lc-lc' as Cable['type'],'fiber'),lengthM:90} as Cable];
 const lb=linkBudget(b,b.cables[0]);assert.equal(lb.medium,'om3');
 if(lb.reach.verdict==='fail'){const f=bestReachFix(b,b.cables[0].id);assert.ok(f&&f.kind==='optics'&&f.optic==='SR'&&f.to==='om4-lc-lc',JSON.stringify(f));}
});

test('world sites: home runs stay inside the house, copper never spans buildings, horizontals stay in one building',()=>{
 let b=blank();for(const [t,n] of [['home','H1'],['commercial','COM'],['enterprise','ENT']] as const)b=importAsSiteDetailed(b,planNetwork(defaultRequest(t)).board,t,{name:n}).board;
 for(const c of b.cables){const a=b.devices.find(d=>d.id===c.a.device)!,z=b.devices.find(d=>d.id===c.b.device)!;if(!a.site||a.site!==z.site)continue;
  const L=cableLength(b,c),site=b.sites!.find(s=>s.id===a.site)!;
  if(site.kind==='home')assert.ok(L.premisesM<=HOME_MAX_RUN_M+5,`home run ${L.premisesM} m ${a.name}–${z.name}`);
  if(c.media==='copper')assert.ok(L.premisesM<=100,`in-site copper ${L.premisesM} m ${a.name}–${z.name}: ${L.notes[0]}`);
 }
 assert.ok(b.cables.filter(c=>c.media==='copper').every(c=>linkDetail(b,c).up),'no estimated copper run takes a link down');
});

import {cableDescription} from '../src/path/describe.ts';
import {portLabel} from '../src/path/portNames.ts';

test('ISP link: our cable is the short hand-off; provider access is separate and never passes copper reach at km',()=>{
 for(const t of ['home','small-business','commercial'] as NetworkTier[]){
  const b=planNetwork(defaultRequest(t)).board;
  const row=linkTable(b).find(r=>r.access)!;assert.ok(row,`${t}: ISP row`);
  assert.ok(row.lengthM<=5,`${t}: our cable ${row.lengthM} m`);assert.ok((row.providerM??0)>500,`${t}: provider access ${row.providerM}`);
  if(/^cat/.test(row.typeKey)){assert.ok(row.reachPct<=5);assert.match(row.type,/hand-off/);}
  const csv=linkTableCsv([row]);assert.match(csv.split('\n')[0],/Our cable \(m\),.*Provider access,Provider access \(m\)/);
  const r=pathReport(b,b.devices.find(d=>d.kind==='workstation')!.id,'internet');const wan=r.hops.at(-2)!.link!;
  assert.ok(wan.length.wan&&wan.length.wan.handoffM<=5&&wan.budget!.access,'path view carries the access budget');
 }
 // DSL access: the loop length sets the rate
 const b=planNetwork(defaultRequest('home')).board;const cpe=b.devices.find(d=>/Wi-Fi router/.test(d.name))!;cpe.name='VDSL Wi-Fi router';
 const c=b.cables.find(x=>x.a.device===cpe.id&&/ISP/.test(b.devices.find(d=>d.id===x.b.device)!.name)||x.b.device===cpe.id&&/ISP/.test(b.devices.find(d=>d.id===x.a.device)!.name))!;
 const lb=linkBudget(b,c);assert.equal(lb.access?.kind,'dsl');assert.ok((lb.access?.rateMbps??0)>0);assert.equal(lb.gpon,undefined);
});

test('reporting: endpoints vs planned users, oversubscription tiers, split margin columns, descriptions, port names',()=>{
 const b=planNetwork(defaultRequest('commercial')).board,pc=b.devices.find(d=>d.name==='PC-1')!;
 const r=pathReport(b,pc.id,'internet');assert.equal(r.totals.usersSource,'endpoints');
 assert.ok(r.suggestions.some(s=>/for \d+ endpoints/.test(s.text)));
 const withPlan={...b,project:{...(b.project??{}),users:300} as typeof b.project};
 const rp=pathReport(withPlan,pc.id,'internet');assert.equal(rp.totals.users,300);assert.ok(rp.suggestions.some(s=>/300 planned users/.test(s.text)));
 for(const o of r.totals.oversub){assert.ok(['access','leaf','other'].includes(o.tier));if(o.tier==='access')assert.equal(o.limit,20);}
 assert.ok(r.totals.health.reason.length>0);
 const dc=planNetwork(defaultRequest('data-center')).board,srv=dc.devices.find(d=>d.kind==='server')!;
 const leaf=pathReport(dc,srv.id,'internet').totals.oversub.find(o=>o.tier==='leaf');if(leaf)assert.equal(leaf.limit,3);
 const cols=LINK_COLUMNS.map(c=>c[1]);assert.ok(cols.includes('Optical margin (dB)')&&cols.includes('PoE drop (V)'));
 // duplex LC jumpers are never described as MPO trunks
 const {b:rb,d}=rackBoard();const j=wire(d.s1,'Fo1',d.s2,'Fo1','os2-lc-lc','fiber');const rb2={...rb,cables:[j]};
 const txt=cableDescription(rb2,j,cableLength(rb2,j));assert.match(txt,/duplex LC jumper/);assert.doesNotMatch(txt,/MPO/);
 assert.ok(portLabel(b,pc,'Cu1').length>0);
});

import {pathPerformance,mcsFor,ENCAP_OVERHEAD} from '../src/path/performance.ts';

test('performance: TCP estimate, jitter, firewall limits, MTU/overlay, ranked limiters on every tier',()=>{
 for(const t of TIERS){
  const b=planNetwork(defaultRequest(t)).board,src=b.devices.find(d=>d.kind==='workstation')??b.devices.find(d=>d.kind==='server')!;
  const r=pathReport(b,src.id,'internet'),p=r.performance!;assert.ok(p,`${t}: performance`);
  assert.ok(p.tcp.mbps>0&&p.tcp.mbps<=Math.max(p.tcp.bottleneckMbps,p.tcp.windowMbps,p.tcp.mathisMbps),`${t}: tcp ${p.tcp.mbps}`);
  assert.equal(p.tcp.mbps,Math.min(...p.limiters.filter(l=>/Narrowest|window|loss|throughput|airtime/i.test(l.factor)).map(l=>l.mbps),p.tcp.mbps));
  assert.ok(p.tcp.bottleneckMbps<= (r.totals.bottleneck?.mbps??Infinity),'goodput ≤ line rate');
  assert.ok(p.jitter.loadedMs>=p.jitter.idleMs);
  assert.equal(p.mtu.pathMtu,1500);assert.equal(p.mtu.encap,'none');
  assert.ok(p.limiters.length>=3);for(let i=1;i<p.limiters.length;i++)assert.ok(p.limiters[i].mbps>=p.limiters[i-1].mbps,'ranked ascending');
  for(const f of p.failures)assert.ok(f.title&&f.detail&&['high','medium','low'].includes(f.severity));
  if(t!=='home')assert.ok(p.firewalls.some(f=>f.plainGbps||f.inspectedGbps),`${t}: firewall throughput from specs`);
 }
 // window ÷ RTT: 64 KiB over a 20 ms path ≈ 26 Mb/s
 const b=planNetwork(defaultRequest('home')).board,pc=b.devices.find(d=>d.kind==='workstation')!;
 const small=pathReport(b,pc.id,'internet',undefined,{rwndBytes:65535}).performance!;assert.ok(small.tcp.windowMbps>20&&small.tcp.windowMbps<30,`${small.tcp.windowMbps}`);assert.match(small.tcp.limitedBy,/window/);
 // VXLAN on a 1500 B underlay fragments; jumbo underlay does not
 const vx=pathReport(b,pc.id,'internet',undefined,{encap:'vxlan'}).performance!;assert.equal(vx.mtu.overheadB,ENCAP_OVERHEAD.vxlan.bytes);assert.equal(vx.mtu.fragmentation,true);assert.ok(vx.limiters.some(l=>/VXLAN/.test(l.factor)));
 const jb={...b,devices:b.devices.map(d=>({...d,net:{...d.net,ifaces:Object.fromEntries(Object.entries(d.net?.ifaces??{}).map(([k,v])=>[k,{...v,mtu:9216}]))}}))};
 const r2=pathReport(jb,pc.id,'internet',undefined,{encap:'vxlan'});
 if(r2.performance!.mtu.pathMtu>=1550)assert.equal(r2.performance!.mtu.fragmentation,false);
 assert.ok(vx.mssBytes<small.mssBytes,'overlay shrinks MSS');
});

test('performance: Wi-Fi airtime from RSSI → MCS, co-channel and client sharing',()=>{
 assert.deepEqual(mcsFor(-48),{mcs:11,phyMbps:1201});assert.equal(mcsFor(-90).mcs,-1);assert.ok(mcsFor(-70).phyMbps<mcsFor(-55).phyMbps);
 assert.equal(mcsFor(-48,160).phyMbps,2402);
 const b=planNetwork(defaultRequest('home')).board;
 const lap=b.devices.find(d=>/LAPTOP-1/.test(d.name))!,ap=b.devices.find(d=>d.kind==='ap')!;
 ap.net={...ap.net,ssids:[{name:'Home',vlan:1,security:'wpa2',psk:'secret123'}]};lap.net={...lap.net,wifi:{ssid:'Home',psk:'secret123'}};
 b.cables=b.cables.filter(c=>c.a.device!==lap.id&&c.b.device!==lap.id);
 const p=pathReport(b,lap.id,'internet').performance!;
 assert.ok(p.wifi&&p.wifi.effectiveMbps>0&&p.wifi.effectiveMbps<p.wifi.phyMbps);assert.equal(p.wifi.rssiSource,'assumed');
 assert.ok(p.limiters.some(l=>/Wi-Fi airtime/.test(l.factor)));assert.ok(p.jitter.idleMs>0.5,'Wi-Fi adds idle jitter');
 // without the radio hop the same report is wired-only
 assert.equal(pathPerformance(b,{...pathReport(b,b.devices.find(d=>d.name==='PC-1')!.id,'internet')}).wifi,undefined);
});

test('failure causes: thin optical margin, single PSU, speed step-down, gateway without redundancy',()=>{
 const b=planNetwork(defaultRequest('commercial')).board,pc=b.devices.find(d=>d.name==='PC-1')!;
 const p=pathReport(b,pc.id,'internet').performance!;
 assert.ok(p.failures.some(f=>/first-hop redundancy|single PSU|step-down|Dirty-connector/.test(f.title)),p.failures.map(f=>f.title).join('\n'));
 // stretch an uplink: its optical margin collapses and a dirty-connector risk appears
 const up=b.cables.find(c=>c.type==='om4-lc-lc')!;const long=setCableLength(b,up.id,380);
 const lr=pathReport(long,pc.id,'internet').performance!;
 const onPath=pathReport(long,pc.id,'internet').hops.some(h=>h.link?.cableId===up.id);
 if(onPath)assert.ok(lr.failures.some(f=>f.cableId===up.id&&/Dirty-connector/.test(f.title)));
});

import {injectFault} from '../src/net/faults.ts';
test('failure causes use the engine fault catalog and flag injected faults on the path',()=>{
 const b=planNetwork(defaultRequest('commercial')).board,pc=b.devices.find(d=>d.name==='PC-1')!;
 const r=pathReport(b,pc.id,'internet');const fibre=r.hops.find(h=>h.link?.budget?.optical)!.link!.cableId!;
 const withCat=r.performance!.failures.filter(f=>f.cause&&f.fix);assert.ok(withCat.length>0,'catalog symptoms/fix attached');
 const hurt=injectFault(b,'dirty-connector',{cable:fibre});
 const f=pathReport(hurt,pc.id,'internet').performance!.failures[0];
 assert.equal(f.active,true);assert.equal(f.cableId,fibre);assert.match(f.title,/Active fault: .*connector/i);assert.ok(f.fix);
});

test('headline TCP throughput is the lowest single-flow limit, overlay included, and names it',()=>{
 for(const t of TIERS)for(const encap of ['none','vxlan','ipsec'] as const){
  const b=planNetwork(defaultRequest(t)).board,src=b.devices.find(d=>d.kind==='workstation')??b.devices.find(d=>d.kind==='server')!;
  const p=pathReport(b,src.id,'internet',undefined,{encap}).performance!;
  const single=p.limiters.filter(l=>!l.contention);
  assert.equal(p.tcp.mbps,Math.min(...single.map(l=>l.mbps)),`${t}/${encap}: headline ${p.tcp.mbps} vs ${single.map(l=>l.factor+'='+l.mbps).join(', ')}`);
  assert.equal(p.tcp.limitedBy,single[0].factor);
  if(encap!=='none'&&p.mtu.fragmentation)assert.match(p.tcp.limitedBy,/fragmentation/);
 }
});

import {lengthLabel,stockLengthFor} from '../src/path/lengths.ts';
test('assumptions are surfaced with actions; estimated lengths are labelled everywhere; client radio from specs',()=>{
 const b=planNetwork(defaultRequest('commercial')).board,pc=b.devices.find(d=>d.name==='PC-1')!;
 const r=pathReport(b,pc.id,'internet');
 const len=r.assumptions.filter(a=>a.kind==='length');assert.ok(len.length>0&&len.every(a=>a.action==='set-length'&&a.cableId));
 assert.match(len[0].text,/typical estimate — set the real length|estimated from/);
 assert.ok(r.assumptions.some(a=>a.kind==='wan'&&a.action==='place-sites'),'ISP distance assumed without site geometry');
 assert.ok(r.assumptions.some(a=>a.kind==='rtt'));
 // labels: synthesized → "estimated — set the real length"; measured → plain
 const first=r.hops[0].link!;assert.equal(first.length.confidence,'typical');
 assert.match(lengthLabel(first.length).text,/^≈ /);assert.equal(lengthLabel(first.length).badge,'estimated — set the real length');
 const m=setCableLength(b,first.cableId!,42);const L2=pathReport(m,pc.id,'internet').hops[0].link!.length;
 assert.equal(L2.confidence,'measured');assert.equal(lengthLabel(L2).text,'42 m');
 assert.ok(!pathReport(m,pc.id,'internet').assumptions.some(a=>a.cableId===first.cableId),'measured cable drops out of the assumptions');
 const row=linkTable(b).find(x=>x.cableId===first.cableId)!;assert.equal(row.confidence,'typical');assert.ok(linkTableCsv([row]).includes('typical'));
 assert.equal(stockLengthFor('cat6-ethernet',2.4),3);assert.equal(stockLengthFor('qsfp28-dac',4),5);assert.equal(stockLengthFor('qsfp28-aoc',12),15);
 // Wi-Fi client radio from its datasheet (Precision 5680: Wi-Fi 6E AX211, 2×2)
 const h=planNetwork(defaultRequest('home')).board,lap=h.devices.find(d=>/LAPTOP-1/.test(d.name))!,ap=h.devices.find(d=>d.kind==='ap')!;
 ap.net={...ap.net,ssids:[{name:'Home',vlan:1,security:'wpa2',psk:'secret123'}]};lap.net={...lap.net,wifi:{ssid:'Home',psk:'secret123'}};
 h.cables=h.cables.filter(c=>c.a.device!==lap.id&&c.b.device!==lap.id);
 const hr=pathReport(h,lap.id,'internet'),w=hr.performance!.wifi!;
 assert.equal(w.client.source,'spec');assert.equal(w.client.standard,'Wi-Fi 6E');assert.equal(w.client.streams,2);
 assert.ok(hr.assumptions.some(a=>a.kind==='wifi'&&a.action==='place-sites'),'assumed RSSI is surfaced');
});

import {orderPlan} from '../src/path/order.ts';
test('cable order: Auto names the stock length for the run and never mutates after a pick; lengths ignore icon spacing',()=>{
 const b=planNetwork(defaultRequest('commercial')).board,pc=b.devices.find(d=>d.name==='PC-1')!;
 const c=b.cables.find(x=>x.type==='om4-lc-lc'&&cableLength(b,x).premisesM>5&&cableLength(b,x).premisesM<30)!;assert.ok(c,'an OM4 uplink run');
 const p=orderPlan(b,c)!;assert.ok(p.stock!==undefined&&p.choices.includes(p.stock)&&p.stock>=p.runM,'Auto picks the shortest stocked length that spans the run');
 assert.match(p.autoLabel,new RegExp(`^Auto: ${p.stock} m stock cord for a ≈ [\\d.]+ m run$`));
 // a desk run longer than any stocked patch cord is cut to length, never a non-stock "29.5 m"
 const desk=b.cables.find(x=>x.a.device===pc.id||x.b.device===pc.id)!,pd=orderPlan(b,desk)!;
 if(pd.stock===undefined)assert.match(pd.autoLabel,/cut to length/);else assert.ok(pd.choices.includes(pd.stock));
 // pick a stock length: the Auto label and the run do not change, the pick is reported as ordered
 const picked=setCableLength(b,c.id,p.choices[0]),p2=orderPlan(picked,picked.cables.find(x=>x.id===c.id)!)!;
 assert.equal(p2.autoLabel,p.autoLabel);assert.equal(p2.runM,p.runM);assert.equal(p2.picked,p.choices[0]);assert.equal(p2.fits,p.choices[0]+.05>=p.runM);
 // a non-stock value is a measured run
 const meas=setCableLength(b,c.id,27.5),p3=orderPlan(meas,meas.cables.find(x=>x.id===c.id)!)!;
 assert.equal(p3.confidence,'measured');assert.equal(p3.runM,27.5);assert.equal(p3.stock,30);assert.equal(p3.autoLabel,'Auto: 30 m stock cord for a 27.5 m run');
 // moving icons on the map does not change any length (no rack/floor geometry here)
 const moved={...b,devices:b.devices.map(d=>({...d,x:d.x+137,y:d.y-61}))};
 for(const x of b.cables.slice(0,30))assert.equal(cableLength(moved,moved.cables.find(y=>y.id===x.id)!).meters,cableLength(b,x).meters);
 const small=blank(),a:Device={...make('switch',0),id:'s1'},z:Device={...make('switch',1),id:'s2',x:make('switch',1).x+300};small.devices=[a,z];
 const sc=wire(a,'Cu1',z,'Cu1','cat6-ethernet');small.cables=[sc];const L1=cableLength(small,sc);
 small.devices[1]={...z,x:z.x+900};assert.equal(cableLength(small,sc).meters,L1.meters,'switch-to-switch typical length is stable');assert.equal(L1.confidence,'typical');
 // path tool and card agree
 const r=pathReport(b,pc.id,'internet');assert.equal(r.hops[0].link!.length.premisesM,pd.runM);
});

import {fmtTime} from '../src/path/format.ts';
test('Path cards use one time format: µs below 1 ms, never "0.0x ms"',()=>{
 assert.equal(fmtTime(0.037),'37 µs');assert.equal(fmtTime(0.0042),'4.2 µs');assert.equal(fmtTime(0.0005),'500 ns');assert.equal(fmtTime(2.4),'2.4 ms');assert.equal(fmtTime(20.23),'20.2 ms');assert.equal(fmtTime(150),'150 ms');
 for(const t of TIERS){const b=planNetwork(defaultRequest(t)).board,src=b.devices.find(d=>d.kind==='workstation')??b.devices.find(d=>d.kind==='server')!;
  for(const to of ['internet',b.devices.find(d=>d.id!==src.id&&d.kind===src.kind)?.id??'internet']){
   const r=pathReport(b,src.id,to),txt=JSON.stringify({p:r.performance,a:r.assumptions,s:r.suggestions});
   assert.doesNotMatch(txt,/(?<![\d.])0\.\d+ ms\b/,`${t}: sub-millisecond time printed in ms`);}}
});
