/* 2026-12-10 contradiction sweep, area docs-planner-ui: what the app says about Wi-Fi and PoE sizing comes from the planner's
   one rule (wifi.ts AP_RULE, poe.ts HEADROOM / PSE class watts); menu shortcut labels match the key handler; the Studio's
   "More options" shows every value it chose; the truth report's headline counts match the citation data the app badges
   from; the start screen promises what each door does; the multi-site summary counts what the list counts. */
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import {AP_RULE,apCountFor,apRuleWhy} from '../src/planner/wifi.ts';
import {HEADROOM,PD_W,PD_CLASS,pseWattsFor} from '../src/planner/poe.ts';
import {PLAN_QUESTIONS,planNetwork,defaultRequest,suggestionsFor} from '../src/planner/index.ts';
import {recommendEquipment} from '../src/planner/advisor.ts';
import {capacityReport} from '../src/capacity.ts';
import {smartDefaults,quickDesign,type StudioScale} from '../src/planner/studio.ts';
import {AUDIT_CLAIMS} from '../src/learn/citations.data.ts';
import {board,dev,host,wire} from '../src/exercises/kit.ts';

const src=(f:string)=>readFileSync(new URL(`../${f}`,import.meta.url),'utf8');

test('docs-planner-ui-1: every "AP per N" text states the shared rule (clients per AP, devices per person), never "per 25 users"',()=>{
 const help=PLAN_QUESTIONS.find(q=>q.id==='users')!.help;
 assert.doesNotMatch(help,/per 25 users/,help);
 assert.match(help,new RegExp(`${AP_RULE.perAp.normal} clients`),help);assert.match(help,new RegExp(String(AP_RULE.clientsPerUser).replace('.','\\.')),help);
 // the default form (25 people) plans the count the help text describes
 const aps=planNetwork(defaultRequest('small-business')).bom.filter(x=>x.kind==='ap').reduce((s,x)=>s+x.qty,0);
 assert.equal(aps,apCountFor(25).aps);
 // Capacity counts client devices on the board, not people: it must not call them users per AP
 const sw=dev('sw','switch','SW',400,300,{modelKey:'c9300-48p'}),hs=Array.from({length:12},(_,i)=>host(`h${i}`,`H${i}`,100+i*40,600,`10.0.0.${i+10}`));
 const noAp=capacityReport(board([sw,...hs],hs.map((h,i)=>wire(`c${i}`,h.id,'Cu1','sw',`Cu${i+1}`,'cat6-ethernet')))).limits.find(l=>/no Wi-Fi/.test(l.title));
 assert.ok(noAp,'capacity: no-Wi-Fi tip');assert.doesNotMatch(noAp!.detail,/per 25 users/,noAp!.detail);assert.match(noAp!.detail,new RegExp(`${AP_RULE.perAp.normal} client devices`),noAp!.detail);
 const hs40=Array.from({length:40},(_,i)=>host(`k${i}`,`K${i}`,100+i*20,600,`10.0.1.${i+10}`)),ap=dev('ap','ap','AP1',600,100,{modelKey:'cw9166i'});
 const busy=capacityReport(board([sw,ap,...hs40],[...hs40.map((h,i)=>wire(`d${i}`,h.id,'Cu1','sw',`Cu${i+1}`,'cat6-ethernet')),wire('a','ap','Cu1','sw','Cu44','cat6a-ethernet')])).limits.find(l=>/clients per Wi-Fi AP/.test(l.title));
 assert.ok(busy,'capacity: AP overload');assert.match(busy!.fix??'',new RegExp(`about ${Math.ceil(40/AP_RULE.perAp.normal)} for 40 client devices`),busy!.fix);
 // Assistant tip: the count and the rule come from wifi.ts (no ft² for metric readers, no 2,500 ft² low-density figure)
 const tip=suggestionsFor(board([sw,...hs],hs.map((h,i)=>wire(`c${i}`,h.id,'Cu1','sw',`Cu${i+1}`,'cat6-ethernet')))).find(s=>s.id==='no-wifi')!;
 assert.doesNotMatch(tip.detail,/per 25 users|ft²/,tip.detail);assert.ok(tip.detail.includes(apRuleWhy()),tip.detail);assert.match(tip.detail,new RegExp(`about ${apCountFor(12).aps} AP`),tip.detail);
 // the advisor: home needs.aps is the same rule as its own item, and the assumption names the 1.5 devices per person
 const home=recommendEquipment({tier:'home',users:20,wifi:true,redundancy:'none'});
 assert.equal(home.needs.aps,apCountFor(20).aps,'home needs.aps uses apCountFor');
 const smb=recommendEquipment({tier:'small-business',users:100,wifi:true,redundancy:'basic'});
 assert.ok(smb.assumptions.some(a=>a.includes(`${AP_RULE.clientsPerUser} devices per person`)&&a.includes(`${apCountFor(100).aps} APs for 100 users`)),smb.assumptions.join(' | '));
});

test('docs-planner-ui-2: Assistant PoE tips budget in PSE class watts with the one 80 % headroom rule',()=>{
 const sw=dev('sw','switch','ACC-1',400,300,{modelKey:'c9200l-24p-4x'});
 const aps=Array.from({length:12},(_,i)=>dev(`ap${i}`,'ap',`AP${i+1}`,100+i*60,100,{modelKey:'cw9166i'}));
 const b=board([sw,...aps],aps.map((a,i)=>wire(`c${i}`,a.id,'Cu1','sw',`Cu${i+1}`,'cat6a-ethernet')));
 const cap=capacityReport(b).limits.find(l=>/PoE .* reserved/.test(l.title));assert.ok(cap,'capacity warns');
 const tip=suggestionsFor(b).find(s=>s.id==='poe-budget-sw');
 assert.ok(tip,`Assistant must warn as Capacity does: ${suggestionsFor(b).map(s=>s.id).join(', ')}`);assert.match(tip!.title,/360 W reserved of 370 W/,tip!.title);
 // the "how many fit" teaching line uses the same rule
 const pc=dev('pc','workstation','PC',0,0),ph=dev('ph','phone','Phone1',900,600,{modelKey:'cp-8841'}),r=dev('r1','router','R1',500,100);
 const nopoe=suggestionsFor(board([r,ph,pc],[wire('p','ph','Cu1','r1','Cu2','cat6-ethernet')])).find(s=>s.id==='no-poe')!;
 const ap=Math.floor(370*HEADROOM/pseWattsFor(PD_W.cw9166i,PD_CLASS.cw9166i)),phones=Math.floor(370*HEADROOM/pseWattsFor(PD_W['cp-8841'],PD_CLASS['cp-8841']));
 assert.ok(nopoe.detail.includes(`${ap} Wi-Fi 6E APs`)&&nopoe.detail.includes(`${phones} phones`),nopoe.detail);
 assert.doesNotMatch(src('src/planner/suggest.ts'),/DRAW_W|budget\*0\.9/,'no second PoE rule in suggest.ts');
});

test('docs-planner-ui-3: menu shortcut labels are the keys the handler accepts (Alt / Option + letter)',()=>{
 const b=src('src/Builder.tsx');
 const bare=[...b.matchAll(/shortcut:'([A-Za-z0-9])'/g)].map(m=>m[1]);
 assert.deepEqual(bare,[],`bare single-key menu shortcuts (the handler needs Alt): ${bare.join(', ')}`);
 // every Alt letter the menus show is handled
 const shown=[...b.matchAll(/shortcut:altKey\('([A-Z0-9])'\)/g)].map(m=>m[1].toLowerCase());
 const handled=new Set(['f','0','g','t','l','k','c','o','r','v','h','i','d','n','p']);
 for(const k of shown)assert.ok(handled.has(k),`menu shows Alt+${k} but the handler ignores it`);
});

test('docs-planner-ui-4: Studio "More options" renders every value smartDefaults chose, each with its why',()=>{
 const tsx=src('src/ui/studio/ProjectStudio.tsx');
 for(const scale of ['home','soho','branch','campus','datacenter','ai-pod'] as StudioScale[])
  for(const i of smartDefaults({scale,users:40}).inferred.filter(x=>x.key!=='name'))
   assert.ok(tsx.includes(`why('${i.key}')`),`${scale}: "${i.label}" (${i.key}) is chosen for you but not shown with its why`);
});

test('docs-planner-ui-5: truth report and README headline counts match the shipped citation data',()=>{
 const n=AUDIT_CLAIMS.length,v=AUDIT_CLAIMS.filter(c=>c.verdict==='verified').length,s=AUDIT_CLAIMS.filter(c=>c.verdict==='simplified').length,w=AUDIT_CLAIMS.filter(c=>c.verdict==='wrong').length,u=AUDIT_CLAIMS.filter(c=>c.verdict==='unverified').length;
 const truth=src('docs/TRUTH-v49.md'),readme=src('README.md');
 assert.ok(truth.includes(`**${n} claims audited** (A001–${AUDIT_CLAIMS.at(-1)!.id}). Current: **V ${v} · S ${s} · W ${w} · N ${u}** (${Math.floor(100*v/n)} % verified)`),'TRUTH-v49 headline');
 assert.ok(truth.includes(`| **All** | **${v}** | **${s}** | **${w}** | **${u}** | **${n}** |`),'TRUTH-v49 area table total');
 const open=truth.split('### Not verifiable yet (open)')[1].split('\n### ')[0],rows=new Set([...open.matchAll(/^\| (A\d{3}) /gm)].map(m=>m[1]));
 assert.deepEqual(AUDIT_CLAIMS.filter(c=>c.verdict==='unverified').map(c=>c.id).filter(id=>!rows.has(id)),[],'every unverified claim has a row');
 assert.equal(rows.size,u,'no stale rows');
 assert.ok(readme.includes(`${n} high-risk claims audited`)&&readme.includes(`${v} verified, ${w} wrong, ${s} simplified, ${u} not yet verifiable`),'README headline');
});

test('docs-planner-ui-6: each start-screen door promises what choosing it does',async()=>{
 const {DOORS}=await import('../src/ui/onboarding/doors.ts');const {chooseExperience,onboarding,finishFirstRun}=await import('../src/ui/onboarding/onboarding.ts');const {DAY_ONE}=await import('../src/learn/dayOne.ts');
 for(const d of DOORS){finishFirstRun();chooseExperience(d.id); /* from a finished first run: does this door start it again? */const st=onboarding(),text=d.what;
  assert.equal(/first run/i.test(text),st.firstRun?.step===0&&!st.firstRun?.done,`${d.id}: "${text}" vs firstRun ${JSON.stringify(st.firstRun)}`);
  assert.equal(/Day one/.test(text),st.pending==='dayone',`${d.id}: "${text}" vs pending ${st.pending}`);}
 assert.match(DOORS.find(d=>d.id==='new')!.what,new RegExp(`${DAY_ONE.length} short lessons`));
});

test('docs-planner-ui-7: a multi-site summary counts what the device list counts',()=>{
 const d=quickDesign({scale:'campus',users:400});
 const aps=d.devices.filter(x=>/Wi-Fi AP/.test(x.role)).reduce((s,x)=>s+x.qty,0),m=/(\d+) Wi-Fi APs/.exec(d.summary);
 assert.match(d.summary,/across 3 sites/);assert.ok(m,d.summary);assert.equal(Number(m![1]),aps,d.summary);
 const hq=d.devices.find(x=>x.role==='PoE access switch')!,br=d.devices.find(x=>x.role==='Branch PoE switch')!;
 assert.match(d.summary,new RegExp(`${hq.qty} × [^,]+ access switches at HQ`),d.summary);assert.match(d.summary,new RegExp(`${br.qty/2} × [^,)]+ per branch`),d.summary);
});

test('docs-planner-ui-8: the home AP reason never names a Wi-Fi generation the model is not',()=>{
 for(const vendor of ['any','cisco','aruba'] as const){const d=quickDesign({scale:'home',users:4,vendor});
  for(const x of d.devices.filter(x=>/Wi-Fi (access point|mesh node)/.test(x.role)))for(const g of x.why.match(/Wi-Fi \d\w*/g)??[])assert.ok(x.model.includes(g),`${vendor}: ${x.model} — ${x.why}`);}
});
