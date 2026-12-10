/* Contradiction sweep 2026-12-10, area optics-cabling (findings optics-cabling-1 … -8): reach, connector, bend-radius and
   length values must come from one table that the teaching text (tooltips, Field cards, catalogue, Link budget) and the
   link engine both read, so a cable the app sells and describes as fine is never taken down by the engine (or vice versa). */
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {blank,make,ports,type Board,type Device} from '../src/board.ts';
import {plugCable} from '../src/liveGuide.ts';
import {cageClass,type CableType} from '../src/cabling.ts';
import {linkDetail,reachProblem} from '../src/hardware.ts';
import {QSFP_OPTICS,SFP_OPTICS,opticReachOn,pullTabColour} from '../src/optics.ts';
import {OPTIC_TYPES,opticLine,moduleByPn} from '../src/opticsCatalog.ts';
import {CABLE_SPEC,FIXED_LENGTHS,cableConnectorAt,cableTooltip,lengthChoices,minBendM,orderedLength} from '../src/cableSpec.ts';
import {attachReach,copperReach,reachCheck} from '../src/path/budget.ts';
import {copperReachM} from '../src/linkRate.ts';
import {cableMech} from '../src/motion/cable.ts';
import {OPTICS,COPPER} from '../src/dc/catalog.ts';
import {card} from '../src/learn/handbook.ts';
import {CABLE_INFO} from '../src/explain.ts';

const sw=(id:string,modelKey:string,i=0)=>({...make('switch',i),id,name:id.toUpperCase(),modelKey}) as Device;
const port=(d:Device,cls:string)=>ports(d).find(p=>cageClass(d,p)===cls)!;
const len=(b:Board,m:number):Board=>({...b,cables:b.cables.map(c=>({...c,lengthM:m}))});
const at=(b:Board,m:number)=>{const L=len(b,m);return linkDetail(L,L.cables[0]);};
/** The engine's reach verdict alone (no route geometry): '' when the length is within the optic's / cable's reach. */
const reach=(b:Board,m:number)=>{const L=len(b,m);return reachProblem(L,L.cables[0]);};
const pair=(model:string,cls:string,type:CableType)=>{const a=sw('a',model,0),z=sw('z',model,1);const r=plugCable({...blank(),devices:[a,z]},{device:'a',port:port(a,cls)},{device:'z',port:port(z,cls)},type);assert.ok(r.board,r.reason);return r.board!;};
const kinds=Object.keys(QSFP_OPTICS) as (keyof typeof QSFP_OPTICS)[];

test('optics-cabling-1: passive DAC reach is one number per cable (IEEE 802.3bj 100GBASE-CR4 5 m, 802.3ba 40GBASE-CR4 7 m)',()=>{
 assert.equal(QSFP_OPTICS.DAC100.reachM,5,'100GBASE-CR4 passive cable is specified to 5 m');
 assert.equal(QSFP_OPTICS.DAC40.reachM,7,'40GBASE-CR4 passive cable is specified to 7 m');
 // every passive DAC / AOC engine kind: the cable spec (tooltip "Max length") and the longest stocked SKU agree with the engine
 for(const k of kinds.filter(k=>/^(DAC|AOC)/.test(k))){const q=QSFP_OPTICS[k],s=CABLE_SPEC[q.cable],f=FIXED_LENGTHS[q.cable]??[];
  assert.equal(s.maxLengthM,q.reachM,`${k}: ${q.cable} Max length ${s.maxLengthM} m vs engine ${q.reachM} m`);
  assert.ok(Math.max(...f)<=q.reachM,`${k}: ${q.cable} sells a ${Math.max(...f)} m SKU past the ${q.reachM} m engine reach`);}
 // no cable type sells a SKU longer than its own Max length (qsfpdd-dac / qsfpdd-2x100g-dac sold 3 m against 2.5 m)
 for(const [t,f] of Object.entries(FIXED_LENGTHS) as [CableType,number[]][])assert.ok(Math.max(...f)<=CABLE_SPEC[t].maxLengthM,`${t}: ${Math.max(...f)} m SKU > ${CABLE_SPEC[t].maxLengthM} m`);
 // the catalogue and the Link budget read the same value
 for(const t of Object.values(OPTIC_TYPES).filter(t=>(t.family==='DAC'||t.family==='AOC')&&t.engineKind&&t.engineKind in QSFP_OPTICS))
  assert.equal(Math.max(...Object.values(t.reach)),QSFP_OPTICS[t.engineKind as keyof typeof QSFP_OPTICS].reachM,`${t.id} catalogue reach vs engine ${t.engineKind}`);
 // the Field Handbook rule and pitfall: a 5 m 100G DAC is in spec, not a pitfall
 const hb=card('mat-dac-aoc-optics')!;assert.ok(hb.rules.some(r=>r.includes(`${QSFP_OPTICS.DAC40.reachM} m at 40G`)&&r.includes(`${QSFP_OPTICS.DAC100.reachM} m at 25/100G`)&&r.includes(`${QSFP_OPTICS.DAC200.reachM} m at 200G`)&&r.includes(`${QSFP_OPTICS.DAC400.reachM} m at 400G`)),hb.rules.join(' | '));
 assert.ok(!hb.pitfalls.some(p=>/5 m DAC at 100G/.test(p)),'handbook calls the in-spec 5 m 100G DAC a pitfall');
 // the DC planning catalogue rows of the same DAC / AOC kinds
 for(const o of Object.values(OPTICS).filter(o=>o.simKey&&/^(DAC|AOC)\d/.test(o.simKey)))assert.equal(o.reachM,QSFP_OPTICS[o.simKey as keyof typeof QSFP_OPTICS].reachM,`dc/catalog ${o.key}`);
 for(const [key,k] of [['dac-qsfp28','DAC100'],['dac-qsfp-dd','DAC400'],['aoc-100','AOC100'],['aoc-400','AOC400']] as const)assert.equal(COPPER.find(c=>c.key===key)?.reachM,QSFP_OPTICS[k].reachM,`dc/catalog COPPER ${key}`);
 for(const [k,g] of [['DAC40',40],['DAC100',100],['DAC200',200],['DAC400',400],['DAC800',800]] as const)assert.equal(attachReach('dac',g*1000).reachM,QSFP_OPTICS[k].reachM,`budget ${g}G DAC`);
 const b=pair('nexus-9336c-fx2','QSFP28','qsfp28-dac');assert.equal(b.devices[0].optics?.[port(b.devices[0],'QSFP28')],'DAC100');
 assert.deepEqual(orderedLength('qsfp28-dac',4),{lengthM:5,sku:true,fits:true});
 assert.equal(reach(b,5),'','a stocked 5 m 100G DAC is within the engine reach');assert.match(reach(b,6),/5 m reach/);
});

test('optics-cabling-2: 400G VR4 / 800G VR8 parts run on VR-class reach (30 m OM3 / 50 m OM4-OM5) in the engine too',()=>{
 // every catalogue type: the engine kind it names reaches exactly what the catalogue (port card) prints, per fibre grade
 for(const t of Object.values(OPTIC_TYPES)){const e=t.engineKind;if(!e||e==='ACC800')continue; /* ACC800 (3 vs 4 m) is outside this finding */
  for(const [f,v] of Object.entries(t.reach)){const r=f==='twinax'||f==='copper'?opticReachOn(e):opticReachOn(e,f as never,t.speedG);assert.equal(r,v,`${t.id} (${e}) on ${f}: catalogue ${v} m, engine ${r} m`);}}
 assert.equal(OPTIC_TYPES['400GBASE-VR4'].engineKind,'VR4-400');assert.equal(OPTIC_TYPES['800GBASE-VR8'].engineKind,'VR8-800');
 assert.equal(opticReachOn('VR4-400','OM4'),50);assert.equal(opticReachOn('VR4-400','OM3'),30);assert.equal(opticReachOn('VR8-800','OM4'),50);
 assert.equal(opticReachOn('SR4-400','OM4'),100,'IEEE 400GBASE-SR4 keeps 100 m');assert.equal(moduleByPn('MMA1Z00-NS400')?.type,'400GBASE-VR4');
});

test('optics-cabling-3: Cat8 is a 30 m channel at every rate (TIA-568.2-D), in the Link budget and linkRate as in the engine',()=>{
 for(const mbps of [100,1000,2500,5000,10000,25000,40000]){assert.equal(copperReach('cat8',mbps).reachM,30,`budget cat8 ${mbps}`);assert.equal(copperReachM('cat8',mbps),30,`linkRate cat8 ${mbps}`);}
 assert.equal(reachCheck('cat8',10000,50).verdict,'fail');assert.doesNotMatch(copperReach('cat8',10000).note,/T to 100 m|exceeds Cat6A/);
 const s=sw('s','c9300-48p',0),pc={...make('workstation',1),id:'pc',name:'PC',modelKey:'optiplex-7010t'} as Device;
 const c8=plugCable({...blank(),devices:[s,pc]},{device:'s',port:'Cu1'},{device:'pc',port:'Cu1'},'cat8-ethernet').board!;
 assert.ok(at(c8,30).up);assert.equal(at(c8,31).up,false);
});

test('optics-cabling-4: AOC reach agrees between tooltip, SKUs, port card and engine (100G AOC to 100 m, 400G breakout AOC 30 m)',()=>{
 assert.equal(CABLE_SPEC['qsfp28-aoc'].maxLengthM,QSFP_OPTICS.AOC100.reachM);assert.equal(CABLE_SPEC['qsfpdd-4x100g-aoc'].maxLengthM,QSFP_OPTICS.AOC400.reachM);
 assert.match(opticLine(undefined,'400G-QDD-AOC'),new RegExp(` ${QSFP_OPTICS.AOC400.reachM} m `));assert.match(opticLine(undefined,'100G-QSFP28-AOC'),new RegExp(` ${QSFP_OPTICS.AOC100.reachM} m `));
 assert.equal(attachReach('aoc',100000).reachM,QSFP_OPTICS.AOC100.reachM);assert.equal(attachReach('aoc',400000).reachM,QSFP_OPTICS.AOC400.reachM);
 const b=pair('nexus-9336c-fx2','QSFP28','qsfp28-aoc');assert.equal(b.devices[0].optics?.[port(b.devices[0],'QSFP28')],'AOC100');
 assert.deepEqual(orderedLength('qsfp28-aoc',50),{lengthM:50,sku:true,fits:true});assert.ok(at(b,50).up,at(b,50).reason);
 assert.equal(at(b,QSFP_OPTICS.AOC100.reachM+1).up,false);
});

test('optics-cabling-5: GPON drop — UPC at the OLT, APC in the plant; the drawn plug matches the optic it lands in',()=>{
 const pol=(s:string)=>/APC/.test(s)?'APC':/UPC/.test(s)?'UPC':undefined;
 for(const o of ['GPON-OLT','GPON-ONT'] as const)assert.equal(cableConnectorAt('os2-sc-apc',o).polish,pol(SFP_OPTICS[o].connector),`${o} (${SFP_OPTICS[o].connector})`);
 assert.deepEqual(CABLE_SPEC['os2-sc-apc'].connectors.map(c=>c.polish).sort(),['APC','UPC'],'one SC/UPC (OLT) end, one SC/APC (plant/ONT) end');
 assert.doesNotMatch(pullTabColour('GPON-OLT').name,/APC/,'the OLT pull tab must not claim SC/APC');
 assert.match(CABLE_INFO['os2-sc-apc'].specs.find(([k])=>k==='Connector')![1],/UPC/);
});

test('optics-cabling-6: fibre bend radius — ordinary cords ≥ 25 mm (TIA-568.3-D, 10 × OD); only bend-insensitive G.657.A2 drop 7.5 mm',()=>{
 for(const t of ['om3-lc-lc','om4-lc-lc','om5-lc-lc','os2-lc-lc'] as const){assert.ok(minBendM(t)>=.025,`${t} ${minBendM(t)*1000} mm`);assert.doesNotMatch(cableTooltip(t),/7\.5 mm patch/);}
 assert.equal(minBendM('os2-sc-apc'),.0075,'G.657.A2 drop');
 for(const t of ['om3-lc-lc','om4-lc-lc','om5-lc-lc','os2-lc-lc','os2-sc-apc'] as const)assert.equal(cableMech(t).minBendMm,minBendM(t)*1000,`motion/cable ${t}`);
});

test('optics-cabling-7: 400GBASE-SR8 is MPO-16 APC on the cable, the catalogue, the engine and the Field card',()=>{
 assert.equal(OPTIC_TYPES['400GBASE-SR8'].connector,'MPO-16 APC');assert.match(QSFP_OPTICS['SR8-400'].connector,/^MPO-16 APC/);
 assert.match(opticLine(moduleByPn('QDD-400G-SR8-S'),undefined),/MPO-16 APC/);
 assert.match(CABLE_INFO['mpo16-om4'].specs.find(([k])=>k==='Connector')![1],/APC/);
 assert.ok(CABLE_SPEC['mpo16-om4'].connectors.every(c=>c.polish==='APC'));
});

test('optics-cabling-8: slim 28 AWG Cat6 cord has one length limit, and the channel / permanent link are named right',()=>{
 const s=CABLE_SPEC['cat6-slim28'];assert.equal(s.maxLengthM,Math.max(...lengthChoices('cat6-slim28').lengths));
 const tip=cableTooltip('cat6-slim28');assert.doesNotMatch(tip,/Max length: 100 m/);assert.doesNotMatch(tip,/15 m\b(?! *m)/,'no second (≈ 15 m) limit beside Max length');
});

test('optics-cabling-9 (checker F1/F2): Capacity / Health and the DC structured-cabling plan read the engine reach table, not their own DAC/AOC numbers',async()=>{
 const {capacityReport}=await import('../src/capacity.ts');const {fibrePlan}=await import('../src/dc/model.ts');
 const over=(b:Board,m:number)=>capacityReport(len(b,m)).limits.filter(l=>/exceeds the .* limit/.test(l.title)).map(l=>`${l.title} | ${l.detail}`);
 const aoc=pair('nexus-9336c-fx2','QSFP28','qsfp28-aoc'),dac=pair('nexus-9336c-fx2','QSFP28','qsfp28-dac');
 assert.deepEqual(over(aoc,50),[],'a 50 m 100G AOC is inside the engine reach (link up)');assert.equal(over(aoc,QSFP_OPTICS.AOC100.reachM+1).length,1,'past the engine AOC reach Capacity flags it');
 assert.deepEqual(over(dac,5),[],'a stocked 5 m 100G DAC is inside the engine reach');assert.equal(over(dac,6).length,1,'a 6 m 100G DAC is past the 5 m engine reach');
 // Cat8 is a 30 m channel at every rate (copperReach), in Capacity as in the engine
 const s=sw('s','c9300-48p',0),pc={...make('workstation',1),id:'pc',name:'PC',modelKey:'optiplex-7010t'} as Device;
 const c8=plugCable({...blank(),devices:[s,pc]},{device:'s',port:'Cu1'},{device:'pc',port:'Cu1'},'cat8-ethernet').board!;
 assert.deepEqual(over(c8,30),[]);assert.equal(over(c8,31).length,1,'a 31 m Cat8 run is past the 30 m channel');
 // DC structured-cabling plan: a point-to-point DAC / AOC between racks is judged on the engine reach for its kind
 const racked=(t:CableType)=>{const b=pair('nexus-9336c-fx2','QSFP28',t);return {...b,racks:[{id:'r1',name:'R1',units:42},{id:'r2',name:'R2',units:42}],devices:b.devices.map((d,i)=>({...d,rack:i?'r2':'r1',unit:40}))} as Board;};
 for(const [t,k] of [['qsfp28-aoc','AOC100'],['qsfp28-dac','DAC100'],['qsfpp-dac','DAC40']] as const){const l=fibrePlan(racked(t)).links.find(x=>x.cableType===t);assert.ok(l,t);assert.equal(l!.reachM,QSFP_OPTICS[k].reachM,`DC plan ${t} reach vs engine ${k}`);}
});

test('optics-cabling-10 (checker AOC leftovers): the SFP28 DAC card and the DC layout media read the engine reach table',async()=>{
 // SFP28 card: the engine has no 25G AOC kind of its own — attachReach rates every sub-400G AOC on AOC100, so the card quotes that
 const alt=CABLE_INFO['sfp28-dac'].alternatives.find(a=>a.option==='AOC')!.tradeoff;
 assert.equal(attachReach('aoc',25000).reachM,QSFP_OPTICS.AOC100.reachM);assert.match(alt,new RegExp(`≤ ${QSFP_OPTICS.AOC100.reachM} m`),alt);
 assert.ok(CABLE_INFO['qsfp28-dac'].alternatives.some(a=>a.tradeoff.includes(`≤ ${QSFP_OPTICS.AOC100.reachM} m`)),'the QSFP28 card it mirrors');
 // DC layouts: the server-media bands follow AEC400 / AOC400 — move the table and the plan moves with it
 const {blank:bl}=await import('../src/board.ts');const {addDcSite}=await import('../src/dc/model.ts');const {compareLayouts}=await import('../src/dc/structured.ts');
 const site=(n:number)=>{const s=addDcSite(bl(),'L',{rowsPerHall:2,racksPerRow:n});return compareLayouts(s.board,s.siteId);};
 const band=(m:number)=>m>QSFP_OPTICS.AOC400.reachM?new RegExp(`^Fibre .*beyond .*${QSFP_OPTICS.AOC400.reachM} m`):m>QSFP_OPTICS.AEC400.reachM?new RegExp(`AOC \\(≤ ${QSFP_OPTICS.AOC400.reachM} m\\)`):new RegExp(`^AEC / DAC \\(≤ ${QSFP_OPTICS.AEC400.reachM} m\\)$`);
 const check=(label:string)=>{for(const n of [4,12])for(const l of site(n).filter(x=>x.mode!=='TOR'))assert.match(l.serverMedia,band(l.longestServerM),`${label}: ${n} racks ${l.mode} ${l.longestServerM} m → ${l.serverMedia}`);};
 check('as shipped');
 const keep=[QSFP_OPTICS.AOC400.reachM,QSFP_OPTICS.AEC400.reachM];
 try{(QSFP_OPTICS.AOC400 as {reachM:number}).reachM=9;(QSFP_OPTICS.AEC400 as {reachM:number}).reachM=5;check('table moved');
  assert.ok(site(12).some(l=>/^Fibre/.test(l.serverMedia)),'a 12 m run is past a 9 m AOC');}
 finally{(QSFP_OPTICS.AOC400 as {reachM:number}).reachM=keep[0];(QSFP_OPTICS.AEC400 as {reachM:number}).reachM=keep[1];}
});
