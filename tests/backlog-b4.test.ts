/* Backlog batch B4 (docs/PLAN-backlog-12-13.md): hardware, optics, power and layout facts stated in one place each. */
import test from 'node:test';import assert from 'node:assert/strict';
import {readFileSync,readdirSync,statSync} from 'node:fs';
import {join} from 'node:path';
import {blank,make,ports,type Board,type Device} from '../src/board.ts';
import {POWER,powerProfile} from '../src/power.ts';
import {SPECS} from '../src/specs/data.ts';
import {datasheetRows} from '../src/specs/index.ts';
import {QSFP_OPTICS} from '../src/optics.ts';
import {fibrePlan} from '../src/dc/model.ts';
import {psuShow} from '../src/planner/commission.ts';
const src=(f:string)=>readFileSync(new URL(`../${f}`,import.meta.url),'utf8');
/* code only: a reach in a comment teaches nobody, a reach in a string or a number does */
const code=(t:string)=>t.replace(/\/\*[\s\S]*?\*\//g,'').split('\n').map(l=>l.replace(/(^|[^:'"`\\])\/\/.*$/,'$1'));
const walk=(d:string):string[]=>readdirSync(d).flatMap(f=>{const p=join(d,f);return statSync(p).isDirectory()?walk(p):/\.tsx?$/.test(f)?[p]:[];});

// B4-1: Cat8's 30 m channel lives in linkRate.ts (dependency-free) and every other file reads CAT8_REACH_M, so the engine, budget, spec card, catalogue and handbook can't drift
test('B4-1 Cat8 reach: one constant, no 30 m literal next to Cat8 anywhere else in src',async()=>{
 const {CAT8_REACH_M,copperReachM}=await import('../src/linkRate.ts');const {CABLE_INFO}=await import('../src/explain.ts');
 assert.match(JSON.stringify(CABLE_INFO['cat8-ethernet']),new RegExp(`${CAT8_REACH_M} m maximum`),'the Explain card states the same reach');
 assert.equal(CAT8_REACH_M,30,'TIA-568.2-D Cat8: a 30 m two-connector channel (citation A113, Ian\'s decision)');assert.equal(copperReachM('cat8',25000),CAT8_REACH_M);
 const root=new URL('../src/',import.meta.url).pathname,bad:string[]=[];
 for(const f of walk(root)){if(/linkRate\.ts$|citations\.data\.ts$/.test(f))continue; /* the source itself; citations.data.ts is generated outside the repo */
  let inEntry=false; /* inside a keyed 'cat8-ethernet':{…} table entry (CABLE_INFO, CABLE_SPEC …) until the next key or the table's end */
  code(readFileSync(f,'utf8')).forEach((l,i)=>{if(/^\s*'cat8-ethernet':\s*[{(a-z]/.test(l))inEntry=true;else if(inEntry&&/^\s*('[\w.-]+':|\}|\];?$)/.test(l))inEntry=false;
   if((inEntry||/cat8|Cat8|Cat 8|Category 8/.test(l))&&/(?<![\d.])30(?![\d.])/.test(l))bad.push(`${f.slice(root.length)}:${i+1}: ${l.trim().slice(0,120)}`);});}
 assert.deepEqual(bad,[],'Cat8 reach written as a literal: import CAT8_REACH_M from src/linkRate.ts');
 for(const f of ['src/hardware.ts','src/path/budget.ts','src/cableSpec.ts','src/dc/catalog.ts','src/explain.ts'])assert.match(src(f),/CAT8_REACH_M/,`${f} reads the constant`);
});

// B4-2: the power card (power.ts POWER after the datasheet overlay) and the Datasheet tab (specs) show one number per field; a PoE switch's
// datasheet max that leaves out the PoE load is labelled so on the Datasheet tab, and the power card keeps a max that includes PoE
test('B4-2 power card = Datasheet tab for every datasheet model, PoE switches included',()=>{
 const eight=['cx6300m-48p','usw-pro-max-24-poe','usw-pro-max-48-poe','usw-enterprise-24-poe','usw-lite-8-poe','usw-lite-16-poe','usw-pro-24-poe','fs-148f-poe'],off:string[]=[];
 for(const [k,p0] of Object.entries(POWER)){const s=SPECS[k];if(!s||s.confidence!=='datasheet'||p0.feed==='none')continue;
  const p=powerProfile({kind:'switch',modelKey:k}),ax=s.approx??[],ok=(f:string)=>!ax.includes(f)&&!ax.includes(f.split('.')[0]);
  const row=datasheetRows(k).flatMap(x=>x.rows).find(r=>r[0]==='Power draw')?.[1]??'',noPoe=/without PoE load/.test(row),fullPoe=/under full PoE load/.test(row);
  if(ok('powerW.typical')&&s.powerW?.typical!==undefined&&(fullPoe?!(p.typicalW<s.powerW.typical):p.typicalW!==s.powerW.typical))off.push(`${k} typical ${p.typicalW} vs ${s.powerW.typical}${fullPoe?' (under PoE)':''}`);
  // typical = the draw with no PoE load (hardware.psuCapacity baseW; world/infra adds the PoE load on top): never at or above the PoE budget
  const bud=Object.values(s.poeBudgetW??{});if(bud.length&&p.typicalW>=Math.min(...bud))off.push(`${k} typical ${p.typicalW} W ≥ PoE budget ${Math.min(...bud)} W`);
  if(ok('powerW.max')&&s.powerW?.max!==undefined&&(noPoe?!(p.maxW>s.powerW.max):p.maxW!==s.powerW.max))off.push(`${k} max ${p.maxW} vs ${s.powerW.max}${noPoe?' (without PoE)':''}`);
  const ws=[...new Set((s.psu?.options??[]).map(o=>o.watts))];if(ok('psu.options')&&ws.length===1&&p.psuCount&&p.psuW!==ws[0])off.push(`${k} PSU ${p.psuW} vs ${ws[0]}`);}
 assert.deepEqual(off,[]);
 // the eight that differed: each now reads the datasheet; only the CX 6300M max stays the PoE-inclusive figure, and its Datasheet row says why
 for(const k of eight.filter(k=>k!=='fs-148f-poe'))assert.equal(powerProfile({kind:'switch',modelKey:k}).typicalW,SPECS[k].powerW!.typical,k);
 assert.equal(powerProfile({kind:'switch',modelKey:'usw-pro-max-48-poe'}).maxW,820);assert.equal(powerProfile({kind:'switch',modelKey:'usw-pro-max-48-poe'}).psuW,870);
 assert.match(datasheetRows('cx6300m-48p').flatMap(x=>x.rows).find(r=>r[0]==='Power draw')![1],/90 W typical \/ 96 W max \(without PoE load\)/);
 assert.ok(powerProfile({kind:'switch',modelKey:'cx6300m-48p'}).maxW>96,'the rack math still counts PoE on the CX 6300M');
 // FS-148F-POE: the datasheet's 474.8 / 476.3 W are both under full PoE load: the max is taken, the idle typical stays a no-PoE figure
 const fs=powerProfile({kind:'switch',modelKey:'fs-148f-poe'});assert.equal(fs.maxW,476.3);assert.ok(fs.typicalW<100,`idle FortiSwitch ${fs.typicalW} W`);
 assert.match(datasheetRows('fs-148f-poe').flatMap(x=>x.rows).find(r=>r[0]==='Power draw')![1],/474\.8 W average \/ 476\.3 W max \(both under full PoE load\)/);
 assert.doesNotMatch(datasheetRows('usw-pro-max-24-poe').flatMap(x=>x.rows).find(r=>r[0]==='Power draw')![1],/without PoE/,'450 W covers the 400 W PoE budget');
});

// B4-3: the swap bench names the device's own PSU command (planner/commission psuShow), not the IOS/Junos example list, once the device is known
test('B4-3 swap bench PSU tip: the device\'s own command, the per-OS example only when the device is unknown',async()=>{
 const {psuSeatedTip,PSU_STATUS_GENERIC}=await import('../src/ui/dnd/psuTip.ts');
 const dev=(modelKey:string)=>({...make('switch',0),modelKey}) as Device;
 assert.equal(psuSeatedTip(psuShow(dev('ex4300-48p'))),'PSU LED green: confirm it with "show chassis environment".');
 assert.equal(psuSeatedTip(psuShow(dev('cx6300m-48p'))),'PSU LED green: confirm it with "show environment power-supply".');
 assert.equal(psuShow(dev('fs-148f-poe')),undefined,'FortiSwitchOS: no sourced PSU command (FortiGate\'s execute sensor list is FortiOS)');
 assert.equal(psuShow({...make('firewall',0),modelKey:'fortigate-100f'} as Device),'execute sensor list','FortiGate keeps its own');
 const {procedureFor}=await import('../src/learn/procedures.ts');assert.ok(!procedureFor({action:'psu-hot-swap',device:dev('fs-148f-poe')})!.notes.some(n=>/execute sensor list/.test(n)),'procedures follow psuShow');
 assert.equal(psuSeatedTip(null),'PSU LED green: confirm it on the device\'s power status page.','no CLI for it (e.g. UniFi): no IOS command');
 assert.equal(psuSeatedTip(undefined),`PSU LED green: confirm it in ${PSU_STATUS_GENERIC}.`);
 assert.match(src('src/Builder.tsx'),/part:'psu'[^\n]*psuCmd:psuShow\(before\)\?\?null/,'Builder passes the device\'s own command into the PSU swap job');
 const sb=src('src/ui/dnd/SwapBench.tsx');assert.match(sb,/psuCmd\?:string\|null/);assert.match(sb,/psuSeatedTip\(job\.psuCmd\)/);
});

// B4-4: a breakout AOC is a factory-terminated point-to-point cable like any AOC/DAC: no MPO trunk, judged on the engine's AOC400 reach
test('B4-4 DC plan: qsfpdd-4x100g-aoc is point-to-point, not a structured trunk',()=>{
 const a={...make('switch',0),id:'a',name:'A',modelKey:'arista-7050dx4-32s',rack:'r1',unit:40} as Device,z={...make('switch',1),id:'z',name:'Z',modelKey:'nexus-9336c-fx2',rack:'r2',unit:40} as Device;
 const b={...blank(),racks:[{id:'r1',name:'R1',units:42},{id:'r2',name:'R2',units:42}],devices:[a,z],cables:[{id:'c1',a:{device:'a',port:ports(a)[0]},b:{device:'z',port:ports(z)[0]},media:'fiber',type:'qsfpdd-4x100g-aoc'}]} as unknown as Board;
 const l=fibrePlan(b).links.find(x=>x.cableId==='c1')!;assert.ok(l);
 assert.equal(l.fibres,0,'no trunk fibres for an AOC');assert.equal(l.reachM,QSFP_OPTICS.AOC400.reachM,'engine AOC400 reach');
 assert.equal(fibrePlan(b).trunks.length,0,'no MPO trunk pulled for it');
});
test('B4-5 cable schedule: an inter-rack AOC is ordered in its stocked lengths (cableSpec FIXED_LENGTHS), not rounded up past the DAC list',async()=>{
 const {cableSchedule}=await import('../src/dc/structured.ts');const {FIXED_LENGTHS}=await import('../src/cableSpec.ts');const {addDcSite,allSlots,dcSite,readDc}=await import('../src/dc/model.ts');
 const s=addDcSite(blank(),'S',{rowsPerHall:2,racksPerRow:8,kWPerRack:8}),slots=allSlots(readDc(dcSite(s.board,s.siteId))!).filter(x=>x.slot.rackId),seen:number[]=[];
 for(const t of ['qsfp28-aoc','qsfpdd-4x100g-aoc'] as const)for(let far=1;far<slots.length;far++){
  const a={...make('switch',0),id:'a',name:'A',modelKey:'nexus-9336c-fx2',rack:slots[0].slot.rackId!,unit:40} as Device,z={...make('switch',1),id:'z',name:'Z',modelKey:'nexus-9336c-fx2',rack:slots[far].slot.rackId!,unit:40} as Device;
  const b={...s.board,devices:[...s.board.devices,a,z],cables:[...s.board.cables,{id:'c1',a:{device:'a',port:ports(a)[0]},b:{device:'z',port:ports(z)[0]},media:'fiber',type:t}]} as Board;
  const row=cableSchedule(b,s.siteId).rows.find(r=>r.kind==='dac'&&r.type===t);assert.ok(row,`${t} far ${far}`);seen.push(row.lengthM);
  const need=fibrePlan(b,s.siteId).links.find(l=>l.cableId==='c1')!.lengthM;
  if(need<=Math.max(...FIXED_LENGTHS[t]!))assert.ok(FIXED_LENGTHS[t]!.includes(row.lengthM)&&row.lengthM>=need,`${t}: ${row.lengthM} m is not the smallest stocked length ≥ ${need} m`);}
 assert.ok(seen.some(m=>m>5),`exercise lengths past the 5 m DAC list: ${seen}`);
});

// B4-8: the bottom tray resizes to 380 px; the five panels end above it and the dock through --ws-below (task 0 follow-up), never a fixed bottom
test('B4-8 Explain / Assistant / OSI lens / History / Traffic end above the tray and dock through --ws-below',()=>{
 const css=src('src/builder-workflow.css'),rule=(sel:string)=>[...css.matchAll(new RegExp(`(?:^|\\n)${sel.replace(/\./g,'\\.')}\\{([^}]*)\\}`,'g'))].map(m=>m[1]);
 for(const sel of ['.explain-panel','.planner','.osi-lens','.history-panel']){const r=rule(sel).find(x=>/position:absolute/.test(x))!;assert.ok(r,sel);
  assert.match(r,/max-height:calc\(100% - \d+px - var\(--ws-below,0px\)\)/,`${sel} ends above the tray and dock`);}
 const tr=rule('.lab-stage.ws-on .traffic-panel')[0];assert.match(tr,/bottom:calc\(\d+px \+ var\(--ws-below,0px\)\)/,'Traffic sits on --ws-below on the desktop workspace');
 assert.match(tr,/max-height:min\([^;]*var\(--ws-below,0px\)\)/,'and its height cap moves with it');
 // --ws-below is the tray (any size up to 380 px) plus the docked dock
 assert.match(css,/\.lab-stage\.ws-on\.ws-tray-bottom:not\(\.ws-tray-collapsed\) \.scene\.full-canvas\{--ws-below:calc\(var\(--ws-tray\) \+ var\(--ws-dock,0px\)\)\}/);
 // no 140–170 px bottom constant left on these panels (the pre-follow-up values)
 for(const sel of ['.explain-panel','.planner','.osi-lens','.history-panel'])for(const r of rule(sel))assert.doesNotMatch(r,/100% - 1[4-7]\dpx(?! - var)/,`${sel}: ${r.slice(0,80)}`);
});

// B4-8b (checker r1): the Simulation panel, the live guide and the cable legend sat at a fixed 144 px with the device tray, so a tray past ~144 px
// (it resizes to 380) covered them; on the desktop workspace they sit on --ws-below too (66 = 144 − the default 78 px tray; 56 = 96 − the 40 px collapsed strip)
test('B4-8b live guide, cable legend and its closed pill end above a tall tray through --ws-below',()=>{
 const css=src('src/builder-workflow.css');
 assert.ok(css.includes('.lab-stage.ws-on .scene.full-canvas .legend-pill{bottom:calc(6px + var(--ws-below,0px))}'),'the closed legend pill (bottom 84 px, z 5) hid under a tall tray (z 6), so the legend could not be reopened');
 assert.ok(!/ws-on[^{]*sim-panel/.test(css),'the Simulation panel is static inside the dock: a bottom rule for it does nothing');
 assert.ok(css.includes('.lab-stage.ws-on .scene.full-canvas .cable-legend{bottom:calc(66px + var(--ws-below,0px))}'));
 assert.ok(css.includes('.lab-stage.ws-on .scene.full-canvas.has-tray .live-guide:not(.at-tr){bottom:calc(66px + var(--ws-below,0px));margin-bottom:0}'),'--ws-below already holds the dock: drop the workspace.css dock margin');
 assert.ok(css.includes('.lab-stage.ws-on.ws-tray-bottom.ws-tray-collapsed .scene.full-canvas .cable-legend,.lab-stage.ws-on.ws-tray-bottom.ws-tray-collapsed .scene.full-canvas.has-tray .live-guide:not(.at-tr){bottom:calc(56px + var(--ws-below,0px))}'));
});
/* browser uiaudit (2026-12-13, Ian's run): the in-builder Exam quick card (91cfc83) put a 10 px badge on the inspector screen, off the 6-step
   type scale (11/12/13/15/18/22 px) that tests/uiaudit.py holds main.builder to; every .exam-quick rule stays on it */
test('B4-9 the Exam quick card in the builder stays on the type scale',()=>{
 const css=src('src/ui/exam-center.css'),rules=[...css.matchAll(/\.exam-quick[^{]*\{([^}]*)\}/g)].map(m=>m[1]);assert.ok(rules.length>5);
 for(const r of rules)for(const m of r.matchAll(/font(?:-size)?:\s*(?:\d{3}\s+)?([\d.]+)px/g))assert.ok(['11','12','13','15','18','22'].includes(m[1]),`${m[1]}px in ${r.slice(0,60)}`);
});
