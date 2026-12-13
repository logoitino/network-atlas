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
 const {CAT8_REACH_M,copperReachM}=await import('../src/linkRate.ts');
 assert.equal(CAT8_REACH_M,30,'TIA-568.2-D Cat8: a 30 m two-connector channel (citation A113, Ian\'s decision)');assert.equal(copperReachM('cat8',25000),CAT8_REACH_M);
 const root=new URL('../src/',import.meta.url).pathname,bad:string[]=[];
 for(const f of walk(root)){if(/linkRate\.ts$|citations\.data\.ts$/.test(f))continue; /* the source itself; citations.data.ts is generated outside the repo */
  code(readFileSync(f,'utf8')).forEach((l,i)=>{if(/cat8|Cat8|Cat 8/.test(l)&&/(?<![\d.])30(?![\d.])/.test(l))bad.push(`${f.slice(root.length)}:${i+1}: ${l.trim().slice(0,120)}`);});}
 assert.deepEqual(bad,[],'Cat8 reach written as a literal: import CAT8_REACH_M from src/linkRate.ts');
 for(const f of ['src/hardware.ts','src/path/budget.ts','src/cableSpec.ts','src/dc/catalog.ts'])assert.match(src(f),/CAT8_REACH_M/,`${f} reads the constant`);
});

// B4-2: the power card (power.ts POWER after the datasheet overlay) and the Datasheet tab (specs) show one number per field; a PoE switch's
// datasheet max that leaves out the PoE load is labelled so on the Datasheet tab, and the power card keeps a max that includes PoE
test('B4-2 power card = Datasheet tab for every datasheet model, PoE switches included',()=>{
 const eight=['cx6300m-48p','usw-pro-max-24-poe','usw-pro-max-48-poe','usw-enterprise-24-poe','usw-lite-8-poe','usw-lite-16-poe','usw-pro-24-poe','fs-148f-poe'],off:string[]=[];
 for(const [k,p0] of Object.entries(POWER)){const s=SPECS[k];if(!s||s.confidence!=='datasheet'||p0.feed==='none')continue;
  const p=powerProfile({kind:'switch',modelKey:k}),ax=s.approx??[],ok=(f:string)=>!ax.includes(f)&&!ax.includes(f.split('.')[0]);
  const row=datasheetRows(k).flatMap(x=>x.rows).find(r=>r[0]==='Power draw')?.[1]??'',noPoe=/without PoE load/.test(row);
  if(ok('powerW.typical')&&s.powerW?.typical!==undefined&&p.typicalW!==s.powerW.typical)off.push(`${k} typical ${p.typicalW} vs ${s.powerW.typical}`);
  if(ok('powerW.max')&&s.powerW?.max!==undefined&&(noPoe?!(p.maxW>s.powerW.max):p.maxW!==s.powerW.max))off.push(`${k} max ${p.maxW} vs ${s.powerW.max}${noPoe?' (without PoE)':''}`);
  const ws=[...new Set((s.psu?.options??[]).map(o=>o.watts))];if(ok('psu.options')&&ws.length===1&&p.psuCount&&p.psuW!==ws[0])off.push(`${k} PSU ${p.psuW} vs ${ws[0]}`);}
 assert.deepEqual(off,[]);
 // the eight that differed: each now reads the datasheet; only the CX 6300M max stays the PoE-inclusive figure, and its Datasheet row says why
 for(const k of eight)assert.equal(powerProfile({kind:'switch',modelKey:k}).typicalW,SPECS[k].powerW!.typical,k);
 assert.equal(powerProfile({kind:'switch',modelKey:'usw-pro-max-48-poe'}).maxW,820);assert.equal(powerProfile({kind:'switch',modelKey:'usw-pro-max-48-poe'}).psuW,870);
 assert.match(datasheetRows('cx6300m-48p').flatMap(x=>x.rows).find(r=>r[0]==='Power draw')![1],/90 W typical \/ 96 W max \(without PoE load\)/);
 assert.ok(powerProfile({kind:'switch',modelKey:'cx6300m-48p'}).maxW>96,'the rack math still counts PoE on the CX 6300M');
 assert.doesNotMatch(datasheetRows('usw-pro-max-24-poe').flatMap(x=>x.rows).find(r=>r[0]==='Power draw')![1],/without PoE/,'450 W covers the 400 W PoE budget');
});

// B4-3: the swap bench names the device's own PSU command (planner/commission psuShow), not the IOS/Junos example list, once the device is known
test('B4-3 swap bench PSU tip: the device\'s own command, the per-OS example only when the device is unknown',async()=>{
 const {psuSeatedTip,PSU_STATUS_GENERIC}=await import('../src/ui/dnd/psuTip.ts');
 const dev=(modelKey:string)=>({...make('switch',0),modelKey}) as Device;
 assert.equal(psuSeatedTip(psuShow(dev('ex4300-48p'))),'PSU LED green: confirm it with "show chassis environment".');
 assert.equal(psuSeatedTip(psuShow(dev('cx6300m-48p'))),'PSU LED green: confirm it with "show environment power-supply".');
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
