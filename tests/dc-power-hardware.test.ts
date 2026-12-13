/* Contradiction sweep 2026-12-10, area dc-power-hardware: each test pins one place where two parts of the app stated
   different facts about the same power hardware. */
import assert from 'node:assert/strict';import {test} from 'node:test';
import type {Board,Device} from '../src/board.ts';
import {LAB_PRESETS} from '../src/labs.ts';
import {rackPower,powerProfile,HPR_SHELF_W} from '../src/power.ts';
import * as powerModule from '../src/power.ts';
import {deviceFacility,setDeviceSetpoint} from '../src/dc/devicePower.ts';
import {ledState} from '../src/anatomy.ts';
import {ledMeaning} from '../src/ledMeaning.ts';
import {panelSpec} from '../src/panels.ts';
import {PDU_MODELS} from '../src/service.ts';
import {SPECS} from '../src/specs/data.ts';
import {psuSpec} from '../src/psuSpec.ts';
import {liftInfo} from '../src/specs/index.ts';
import {rackLiftNotes} from '../src/learn/procedures.ts';
import {COOLING_TYPES} from '../src/dc/catalog.ts';
import {addDcSite,allSlots,issues,withDc} from '../src/dc/model.ts';
import {dcHowTo} from '../src/learn/dcGuide.ts';
import {card} from '../src/learn/handbook.ts';
import {blank,make} from '../src/board.ts';
const blankDev=()=>make('switch',0);
const preset=(id:string)=>LAB_PRESETS.find(p=>p.id===id)!.make();

// dc-power-hardware-1: GB300 HPR shelves are N+N across A/B feeds (nvidia.ts, panels.ts): one feed's shelves must carry the rack.
test('-1 GB300 NVL72: usable busbar capacity is one feed group of HPR shelves, not all 8 pooled',()=>{
 const b=preset('gb300-pod');
 for(const r of b.racks.filter(x=>b.devices.some(d=>d.rack===x.id&&d.modelKey==='gb300-power-shelf'))){
  const shelves=b.devices.filter(d=>d.rack===r.id&&d.modelKey==='gb300-power-shelf');assert.equal(shelves.length,8);
  const typ=rackPower(b,r.id,{traffic:0}),peak=rackPower(b,r.id,{traffic:1});
  assert.equal(typ.usableW,4*HPR_SHELF_W,`${r.name}: one feed = 4 × 33 kW`);assert.equal(typ.capacityW,8*HPR_SHELF_W);
  assert.ok(typ.drawW<=typ.usableW,`${r.name} typical ${typ.drawW} W fits on one feed`);assert.ok(!typ.warnings.some(w=>/feed/.test(w)),typ.warnings.join(' | '));
  /* checker F9: no assertion that peak > one feed. The 143.1 kW peak comes from the preset's illustrative (confidence:'approx')
     tray watts, so pinning "one 132 kW feed group cannot carry it" would pin a data artefact, not a fact about GB300. What is
     pinned: the peak never exceeds all 8 shelves, and the engine warns "feed A/B fails" exactly when the peak is above one feed. */
  assert.ok(!peak.overloaded);assert.equal(peak.warnings.some(w=>/feed [AB] fails/.test(w)),peak.drawW>peak.usableW,peak.warnings.join(' | '));
  // lose feed B (upper shelf group): 4 shelves left, no redundancy
  const offB:Board={...b,devices:b.devices.map(d=>d.rack===r.id&&d.modelKey==='gb300-power-shelf'&&d.unit>24?{...d,power:false}:d)};
  const lost=rackPower(offB,r.id,{traffic:0});assert.ok(lost.warnings.some(w=>/feed B/.test(w)&&/no A\/B redundancy/.test(w)),lost.warnings.join(' | '));
  assert.ok(!lost.warnings.some(w=>/shelfs/.test(w)));
 }
 const sh=b.devices.find(d=>d.modelKey==='gb300-power-shelf'&&d.unit<=4)!,up=b.devices.find(d=>d.modelKey==='gb300-power-shelf'&&d.unit>24)!;
 assert.match(deviceFacility(b,sh)!.supply[0].name,/rack feed A/);assert.match(deviceFacility(b,up)!.supply[0].name,/rack feed B/);
});

// dc-power-hardware-2: cooling density limits come from COOLING_TYPES (the engine's thresholds) in the guide and the issue text.
test('-2 cooling density figures in the DC guide and the beyond-air issue follow COOLING_TYPES',()=>{
 const {board,siteId}=addDcSite(blank(),'DC',{rowsPerHall:1,racksPerRow:4,kWPerRack:6,redundancy:'2N'});
 const why=dcHowTo(board,siteId,'expert').steps.find(s=>s.id==='dc:cooling-type')!.why;
 for(const k of ['crah-raised-floor','crah-slab','in-row','rdhx'] as const)assert.match(why,new RegExp(`~${COOLING_TYPES[k].maxRackKW}\\b`),`${k} in: ${why}`);
 assert.doesNotMatch(why,/135|~40\b/);
 for(const id of ['build-ai-liquid','plan-cooling']){const t=JSON.stringify(card(id));assert.doesNotMatch(t,/~40 kW/,id);assert.match(t,new RegExp(`~${COOLING_TYPES.rdhx.maxRackKW} kW`),id);}
 // checker F6: the AI-pod design card states the same ladder (RDHx to COOLING_TYPES.rdhx, direct-to-chip liquid above), not "40–130 kW: liquid"
 {const t=card('design-topology-ai')!.rules.join(' | ');assert.doesNotMatch(t,/40–130/);assert.match(t,new RegExp(`rear-door heat exchangers to ~${COOLING_TYPES.rdhx.maxRackKW} kW; direct-to-chip liquid above`),t);}
 for(const [type,kW] of [['rdhx',60],['in-row',30],['crah-raised-floor',12]] as const){
  const b=withDc(board,siteId,m=>{m.halls[0].coolingType=type;allSlots(m)[0].slot.kWDesign=kW;});
  const d=issues(b,siteId).find(i=>i.id.startsWith('air-'))!;assert.ok(d,`${type}: beyond-air issue`);
  const max=COOLING_TYPES[type].maxRackKW;assert.match(d.detail,new RegExp(`≈${max} kW/rack`));
  // every 'up to / above ~N kW' hint must be above this hall's own limit (no 'handles ≈50 … above ~40 use liquid')
  for(const m of d.detail.matchAll(/~(\d+) kW/g))assert.ok(Number(m[1])>=max,`${type}: hint ~${m[1]} kW below the hall's ${max} kW: ${d.detail}`);
 }
});

// dc-power-hardware-3: the PDU STATUS LED follows the facility alarms; a power shelf is not a 'power strip'.
const withPduSp=(b:Board,id:string,f:Record<string,number>):Board=>({...b,devices:b.devices.map(d=>d.id===id?{...d,facility:f} as Device:d)});
test('-3 PDU STATUS LED and explainer agree with the facility Overload LED; shelves get shelf LEDs',()=>{
 const b0=preset('gb300-pod'),p=b0.devices.find(d=>d.modelKey==='pdu-1u-c13c19')!;
 assert.equal(ledState(b0,p,'led:STATUS').look,'solid green');
 for(const [sp,look] of [[{warnPct:50,critPct:60,imbalancePct:50},'solid green'],[{warnPct:1,critPct:100,imbalancePct:50},'solid amber'],[{warnPct:1,critPct:2,imbalancePct:50},'solid red']] as const){
  const b=withPduSp(b0,p.id,sp),d=b.devices.find(x=>x.id===p.id)!,u=deviceFacility(b,d)!,ov=u.front!.leds.find(l=>l.label==='Overload')!;
  const ls=ledState(b,d,'led:STATUS'),lm=ledMeaning(b,d.id,'led:STATUS')!;
  assert.equal(ls.look,look,JSON.stringify(sp));assert.equal(ov.on,look==='solid red');
  if(look!=='solid green')assert.doesNotMatch(lm.meaning,/load is normal/);
 }
 for(const id of ['gb300-pod','meta-pod']){const b=preset(id);for(const sh of b.devices.filter(d=>/power-shelf$/.test(d.modelKey??''))){
  assert.deepEqual(panelSpec(sh).legend,['AC','DC','ALM'],sh.name);
  for(const l of ['AC','DC','ALM','STATUS'])assert.doesNotMatch(ledMeaning(b,sh.id,`led:${l}`)?.meaning??'',/power strip/,`${sh.name} ${l}`);
  assert.equal(ledState(b,sh,'led:ALM').look,'off');
  const b2=setDeviceSetpoint(b,sh.id,'psuMask',4),d2=b2.devices.find(x=>x.id===sh.id)!;
  assert.ok(deviceFacility(b2,d2)!.front!.leds.find(l=>l.label==='Alarm')!.on);assert.equal(ledState(b2,d2,'led:ALM').look,'solid red',sh.name);
 }}
});

// dc-power-hardware-4: ≥ 55 kg is a mechanical lift (procedures); the rails text must not say two people can carry it.
test('-4 lift notes: no "two-person lift" rails text on mechanical-lift chassis',()=>{
 for(const k of Object.keys(SPECS)){const li=liftInfo(k);if(li.mechanicalLift)assert.doesNotMatch(li.rails??'',/two-person|team lift/i,k);}
 const notes=rackLiftNotes({id:'x',name:'q3400',kind:'switch',modelKey:'q3400',ports:[]} as never).join(' ');
 assert.match(notes,/mechanical lift/);assert.doesNotMatch(notes,/two-person/);
});

// dc-power-hardware-5: rated = 100 % of the circuit (60 A, 21.6 kVA), continuous = 80 % (48 A, 17.3 kW) — never derated twice.
test('-5 metered PDU: breaker is the 100 % circuit, the supply row says continuous vs rated',()=>{
 const b=preset('gb300-pod'),p=b.devices.find(d=>d.modelKey==='pdu-1u-c13c19')!,u=deviceFacility(b,p)!,pm=PDU_MODELS['pdu-1u-c13c19'];
 const brk=Number(/A of (\d+)/.exec(String(u.readings.find(r=>r.label==='Current L1')!.unit))![1]);
 assert.equal(brk,60);assert.ok(Math.abs(brk*pm.volts*Math.sqrt(3)-pm.ratedW)<100,'breaker × 208 V × √3 = rated kVA');
 assert.ok(Math.abs(.8*brk*pm.volts*Math.sqrt(3)-pm.inputW)<100,'the 80 % warning default lands on the continuous limit');
 assert.match(u.supply[0].name,/17\.3 kW continuous \(80 % of 21\.6 kW rated\)/);assert.doesNotMatch(u.supply[0].name,/17\.3 kW rated/);
 const ap=b.devices.find(d=>d.modelKey==='pdu-0u-ap8868');if(ap)assert.match(deviceFacility(b,ap)!.supply[0].name,/8 kW continuous \(80 % of 10 kW rated\)/);
});

// dc-power-hardware-6: device power card and rack math take the datasheet watts/PSU rating that the Datasheet tab shows.
test('-6 POWER takes typical / max watts and PSU rating from the datasheet spec where published (non-PoE)',()=>{
 for(const k of ['arista-7050cx3-32s','arista-7280sr3-48yc8','nexus-9336c-fx2','fpr-1140','udm-pro-max','unvr-pro']){
  const s=SPECS[k],p=powerProfile({kind:'switch',modelKey:k});
  if(s.powerW?.typical!==undefined)assert.equal(p.typicalW,s.powerW.typical,`${k} typical`);
  if(s.powerW?.max!==undefined)assert.equal(p.maxW,s.powerW.max,`${k} max`);
  const ws=[...new Set((s.psu?.options??[]).map(o=>o.watts))];if(ws.length===1)assert.equal(p.psuW,ws[0],`${k} PSU`);
  const ps=psuSpec({kind:'switch',modelKey:k});if(ps&&ps.pid!=='generic'&&p.psuW)assert.equal(ps.watts,p.psuW,`${k}: Anatomy PSU card (psuSpec) = power card PSU rating`);
 }
 assert.equal(powerProfile({kind:'switch',modelKey:'arista-7280sr3-48yc8'}).illustrative,false,'datasheet figures are not illustrative');
});

// dc-power-hardware-8: one facility implementation (dc/devicePower deviceFacility); the dead power.ts copy is gone.
test('-8 no second facility-data implementation in power.ts',()=>{
 assert.equal((powerModule as Record<string,unknown>).facilityData,undefined);
});

// checker F5: PSU hot-swap text names the power-supply command per OS (planner/commission psuShow), never IOS-only for everyone
test('-9 PSU hot-swap: procedure, coach mark and swap bench give the per-OS power-supply command',async()=>{
 const {readFileSync}=await import('node:fs');const {psuShow}=await import('../src/planner/commission.ts');const {procedureFor,procedureById}=await import('../src/learn/procedures.ts');
 const dev=(modelKey:string)=>({...blankDev(),modelKey}) as Device;
 const ios=dev('c9300-48p'),junos=dev('ex4300-48p'),eos=dev('arista-720xp-48zc2');
 assert.equal(psuShow(ios),'show environment power');assert.equal(psuShow(eos),'show environment power');assert.equal(psuShow(junos),'show chassis environment');
 const generic=`the power-supply status (e.g. "${psuShow(ios)}" on IOS / NX-OS / EOS, "${psuShow(junos)}" on Junos)`;
 const proc=procedureById('psu-hot-swap')!;assert.ok(proc.steps[0].text.includes(generic),proc.steps[0].text);
 // with a device known, the procedure names that device's own command
 for(const d of [ios,junos,eos]){const p=procedureFor({action:'psu-hot-swap',device:d})!;assert.ok(p.notes.some(n=>n.includes(`"${psuShow(d)}"`)),`${d.modelKey}: ${p.notes.join(' | ')}`);}
 // the swap bench's generic line lives in ui/dnd/psuTip.ts (B4-3: with a device it names that device's own command)
 for(const f of ['src/ui/dnd/CoachMark.tsx','src/ui/dnd/psuTip.ts','src/ui/dnd/SwapBench.tsx']){const t=readFileSync(new URL(`../${f}`,import.meta.url),'utf8');if(f.endsWith('SwapBench.tsx')){assert.doesNotMatch(t,/show environment power/);assert.match(t,/psuSeatedTip\(job\.psuCmd\)/);continue;}
  assert.doesNotMatch(t.replace(generic,''),/show environment power/,`${f}: a bare IOS-only command`);assert.ok(t.includes(generic),`${f} uses the per-OS wording`);}
});
