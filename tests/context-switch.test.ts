/* Ian (2026-12-10, task 0): "i open up the cable tester toolbox and i then later choose to open up an exercise … it keeps the screen on
   the toolbox". A context switch (exercise, lab, new workspace, project, guide) puts every open tool away; a view switch clears only
   armed tools and the right-side panels that would cover the new view. The rules live in src/ui/contextSwitch.ts; the source checks
   below make sure Builder.tsx actually calls them at every entry point. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {TOOL_OVERLAYS,KEPT,LEARN_PANELS,dismissFor,nextExerciseLive,restoredDock,type SwitchKind} from '../src/ui/contextSwitch.ts';

const FULL:SwitchKind[]=['exercise','lab','new','open','project','guide','exercise-panel'];
const src=readFileSync(new URL('../src/Builder.tsx',import.meta.url),'utf8');
/** the text of a top-level `function name(` in Builder.tsx, up to the next top-level function */
const fnBody=(name:string)=>{const i=src.indexOf(`function ${name}(`);assert.ok(i>=0,`Builder.tsx has function ${name}(`);const j=src.indexOf('\n function ',i+10);return src.slice(i,j<0?undefined:j);};

test('a full context switch closes the dock and dismisses every tool overlay',()=>{
 for(const k of FULL){const r=dismissFor(k,{dockOpen:true,dockTab:'tools',simMode:'realtime'});
  assert.equal(r.closeDock,true,k);assert.deepEqual([...r.overlays].sort(),[...TOOL_OVERLAYS].sort(),k);}
});

test('the Activity reset keeps the dock (the panel lives in it) but clears the instrument and the rest',()=>{
 const r=dismissFor('activity',{dockOpen:true,dockTab:'check',simMode:'realtime'});
 assert.equal(r.closeDock,false);assert.ok(r.overlays.includes('instrument'));assert.ok(r.overlays.includes('path'));
});

test('a view switch is light: dock and instrument stay, armed tools and covering panels go',()=>{
 const r=dismissFor('view',{dockOpen:true,dockTab:'tools',simMode:'realtime'});
 assert.equal(r.closeDock,false);assert.ok(!r.overlays.includes('instrument'));
 for(const k of ['pendingCable','autoCable','toolMode','heldOptic','portSel','contextMenu','path','failureLab','aiJob'] as const)assert.ok(r.overlays.includes(k),k);
});

test('the Simulation dock stays while Simulation mode is on; a closed dock is not "closed" again',()=>{
 assert.equal(dismissFor('lab',{dockOpen:true,dockTab:'sim',simMode:'simulation'}).closeDock,false);
 assert.equal(dismissFor('lab',{dockOpen:true,dockTab:'sim',simMode:'realtime'}).closeDock,true);
 assert.equal(dismissFor('exercise',{dockOpen:false,dockTab:'tools',simMode:'realtime'}).closeDock,false);
});

test('nothing is both a tool overlay and kept',()=>{
 const kept=new Set<string>(KEPT);assert.deepEqual(TOOL_OVERLAYS.filter(k=>kept.has(k)),[]);
});

test('a dock saved open on Test & tools comes back closed; other tabs come back as saved',()=>{
 assert.deepEqual(restoredDock({open:true,tab:'tools'}),{open:false,tab:'events'});
 assert.deepEqual(restoredDock({open:true,tab:'sim'}),{open:true,tab:'sim'});
 assert.deepEqual(restoredDock({open:true,tab:'check'}),{open:true,tab:'check'});
 assert.equal(restoredDock(null),null);
});

test('Builder.tsx: replace() puts the tools away, and closeTool closes every overlay',()=>{
 assert.match(fnBody('replace'),/dismissToolboxes\(/);
 const i=src.indexOf('const closeTool:Record<ToolOverlay,()=>void>={');assert.ok(i>=0,'closeTool table');
 const table=src.slice(i,src.indexOf('};',i));
 for(const k of TOOL_OVERLAYS)assert.match(table,new RegExp(`[{,]${k}:\\(\\)=>`),`closeTool.${k}`);
 assert.match(src,/function dismissToolboxes\(k:SwitchKind\)/);
});

test('Builder.tsx: mission, walk-through, DC guide and the Activity reset call it',()=>{
 for(const f of ['startMission','startWalk','startDcGuide'])assert.match(fnBody(f),/dismissToolboxes\('(guide|exercise)'\)/,f);
 assert.match(src,/replace\(\{\.\.\.b,activity:b\.activity\?\?a\},m,'activity'\)/);
});

test('Builder.tsx: every ⌥G open site uses openExercisePanel(), and a view change clears armed tools',()=>{
 assert.match(src,/function openExercisePanel\(\)\{dismissToolboxes\(exState&&exLive\.current\?'exercise-resume':'exercise-panel'\);setGuideOpen\(true\);\}/);
 assert.doesNotMatch(src,/setGuideOpen\(o=>!o\)/,'a bare toggle opens the panel without putting the tools away');
 const opens=[...src.matchAll(/openExercisePanel\(\)/g)].length;assert.ok(opens>=6,`openExercisePanel() used at the open sites (${opens})`);
 assert.match(src,/dismissToolboxes\('view'\);\},\[viewProp\]\)/);
 assert.match(src,/restoredDock\(/);
});

/* checker NO-GO (task 0): the How-to library, the learning panel (Academy / Learning path / Handbook) and the Career path share the
   right-side .path-host (z 12) that covers the exercise panel (z 8), so every exercise kind must close them too. */
test('exercise kinds also close the learning panels that would cover the exercise panel; other switches keep them',()=>{
 for(const k of ['exercise','exercise-panel','exercise-resume'] as SwitchKind[])assert.equal(dismissFor(k,{dockOpen:false,dockTab:'events',simMode:'realtime'}).learnPanels,true,k);
 for(const k of ['lab','new','open','project','guide','view','activity'] as SwitchKind[])assert.equal(dismissFor(k,{dockOpen:false,dockTab:'events',simMode:'realtime'}).learnPanels,false,k);
 for(const k of LEARN_PANELS)assert.ok((KEPT as readonly string[]).includes(k),`${k} is documented in KEPT (kept by the other switches)`);
});

/* checker finding 3: reopening the panel (⌥G) during a running exercise is not a context switch: the learner's dock, instrument,
   traffic generator and half-plugged cable stay; only what would cover the panel goes. */
test('reopening the exercise panel mid-exercise keeps the dock, instrument, traffic and armed tools',()=>{
 const r=dismissFor('exercise-resume',{dockOpen:true,dockTab:'tools',simMode:'realtime'});
 assert.equal(r.closeDock,false);for(const k of ['instrument','traffic','pendingCable','autoCable','toolMode'] as const)assert.ok(!r.overlays.includes(k),k);
 for(const k of ['path','failureLab','aiJob','contextMenu'] as const)assert.ok(r.overlays.includes(k),k);
 assert.match(fnBody('openExercisePanel'),/exState&&exLive\.current\?'exercise-resume':'exercise-panel'/);
 assert.match(fnBody('dismissToolboxes'),/learnPanels\)\{setHowtoOpen\(false\);setLearnHost\(null\);setCareerOpen\(false\);\}/);
});

/* checker re-check NO-GO: exState outlives the exercise (× keeps it, finishing keeps it, another lab keeps it, it is even saved),
   so "exercise-resume" must key on an exercise actually running on this board: started here, and no other switch since. */
test('an exercise is live only from its start until the next board switch (a reload starts not live)',()=>{
 assert.equal(nextExerciseLive(false,'exercise'),true);
 for(const k of ['view','exercise-panel','exercise-resume'] as SwitchKind[]){assert.equal(nextExerciseLive(true,k),true,k);assert.equal(nextExerciseLive(false,k),false,k);}
 for(const k of ['lab','new','open','project','guide','activity'] as SwitchKind[])assert.equal(nextExerciseLive(true,k),false,k);
 assert.match(fnBody('dismissToolboxes'),/exLive\.current=nextExerciseLive\(exLive\.current,k\)/);
 assert.match(fnBody('openExercisePanel'),/exState&&exLive\.current\?'exercise-resume':'exercise-panel'/);
});

/* checker re-check 3: loading a different lab left the old exercise's panel open over the new board (and a floating dock opened later
   covered it). A board switch that leaves the exercise behind closes its panel the way its × does; exercise / panel / view keep it. */
test('a board switch that leaves the exercise behind closes the exercise panel; exercise, panel and view switches keep it',()=>{
 const st={dockOpen:false,dockTab:'events' as const,simMode:'realtime' as const};
 for(const k of ['lab','new','open','project','guide','activity'] as SwitchKind[])assert.equal(dismissFor(k,st).closeExercisePanel,true,k);
 for(const k of ['exercise','exercise-panel','exercise-resume','view'] as SwitchKind[])assert.equal(dismissFor(k,st).closeExercisePanel,false,k);
 assert.match(fnBody('dismissToolboxes'),/if\(r\.closeExercisePanel&&guideOpen\)\{setGuideOpen\(false\);if\(exState\)setExState\(\{\.\.\.exState,open:false\}\);\}/);
});
