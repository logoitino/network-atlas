/* Ian (2026-12-10, task 0): "i open up the cable tester toolbox and i then later choose to open up an exercise … it keeps the screen on
   the toolbox". A context switch (exercise, lab, new workspace, project, guide) puts every open tool away; a view switch clears only
   armed tools and the right-side panels that would cover the new view. The rules live in src/ui/contextSwitch.ts; the source checks
   below make sure Builder.tsx actually calls them at every entry point. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {TOOL_OVERLAYS,KEPT,LEARN_PANELS,dismissFor,nextExerciseLive,restoredDock,FRONT_PANELS,TOOL_PANELS,LEARN_FRONT,frontFor,minimizeWin,restoreWin,type SwitchKind} from '../src/ui/contextSwitch.ts';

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

/* Task 0 follow-up (Ian: "whatever the next toolbox i open"): opening a toolbox puts the others away so the new one is in front.
   Ian's calls (2026-12-10, "let's do it"): the strict v33 rule (any tool panel closes every other one), panels sit above a docked
   dock, a floating dock is minimized, and the Academy closes like any panel but keeps its running ticket. */
const ST={dockOpen:true,dockMode:'docked' as const,dockTab:'events' as const,simMode:'realtime' as const,fromDock:false};
test('opening a panel closes every other panel (tools and learning panels) and never itself',()=>{
 for(const p of FRONT_PANELS){const r=frontFor(p,ST);assert.ok(!r.close.includes(p),p);
  assert.deepEqual([...r.close].sort(),FRONT_PANELS.filter(k=>k!==p).sort(),p);}
 for(const a of FRONT_PANELS)for(const b of FRONT_PANELS)if(a!==b)assert.equal(frontFor(a,ST).close.includes(b),frontFor(b,ST).close.includes(a),`${a}/${b} mutual`);
 assert.ok(frontFor('osi',ST).close.includes('explain')&&frontFor('osi',ST).close.includes('inspect'),'OSI shares the top-left box with Explain and Inspect');
 assert.ok(frontFor('unifi',ST).close.includes('path')&&frontFor('howto',ST).close.includes('path'),'path-host panels outside the old v33 list');
});
test('an instrument (or a dock tab opened from outside) closes the tool panels but keeps the learning panels',()=>{
 for(const o of ['instrument','dock'] as const){const r=frontFor(o,ST);assert.deepEqual([...r.close].sort(),[...TOOL_PANELS].sort(),o);
  for(const l of LEARN_FRONT)assert.ok(!r.close.includes(l),`${o} keeps ${l}`);assert.equal(r.minimizeDock,false,o);
  /* checker NO-GO 5: picking another instrument in the dock's own picker is working in the dock, not opening a new toolbox */
  assert.deepEqual(frontFor(o,{...ST,fromDock:true}).close,[],`${o} from inside the dock`);}
});
test('Builder.tsx: "from the dock" is a click in the dock, or Enter / Space on a dock control, never a shortcut typed while a dock tab has focus',()=>{
 assert.match(src,/if\(e\.type==='keydown'&&\(e as KeyboardEvent\)\.key!=='Enter'&&\(e as KeyboardEvent\)\.key!==' '\)\{inDock\.current=false;return;\}/);
});
/* checker NO-GO 3: a kept Academy ticket belongs to the board it broke; any switch that brings a new board (other than the Academy's
   own ticket board) forgets it, so "I fixed it — verify" never checks an old ticket against an unrelated board */
test('board switches forget a kept Academy ticket; view and exercise-panel switches keep it',()=>{
 const st={dockOpen:false,dockTab:'events' as const,simMode:'realtime' as const};
 for(const k of ['exercise','lab','new','open','project','guide','activity'] as SwitchKind[])assert.equal(dismissFor(k,st).forgetTicket,true,k);
 for(const k of ['view','exercise-panel','exercise-resume'] as SwitchKind[])assert.equal(dismissFor(k,st).forgetTicket,false,k);
 assert.match(fnBody('dismissToolboxes'),/if\(r\.forgetTicket&&!academyOwn\.current\)forgetTicket\(\);/);
 assert.match(src,/onBoard=\{\(b,m\)=>\{academyOwn\.current=true;try\{replace\(b,m\);\}finally\{academyOwn\.current=false;\}\}\}/);
});
test('a floating dock is minimized for a new panel; docked, opened-from-the-dock and the Simulation tab in Simulation are not',()=>{
 assert.equal(frontFor('path',{...ST,dockMode:'floating'}).minimizeDock,true);
 assert.equal(frontFor('howto',{...ST,dockMode:'floating'}).minimizeDock,true);
 assert.equal(frontFor('path',ST).minimizeDock,false,'docked: the panels are lifted above it instead');
 assert.equal(frontFor('explain',{...ST,dockMode:'floating',fromDock:true}).minimizeDock,false,'Explain from an Events line');
 assert.equal(frontFor('path',{...ST,dockMode:'floating',dockTab:'sim',simMode:'simulation'}).minimizeDock,false);
 assert.equal(frontFor('path',{...ST,dockMode:'floating',dockTab:'sim'}).minimizeDock,true,'the sim tab in Realtime is just a tab');
 assert.equal(frontFor('path',{...ST,dockOpen:false,dockMode:'floating'}).minimizeDock,false,'a closed dock');
});
test('the exercise panel, Configure and the dock itself are never in a front-panel result',()=>{
 for(const o of [...FRONT_PANELS,'instrument','dock'] as const)for(const k of frontFor(o,ST).close)assert.ok(!['guideOpen','workflow','sim','dock'].includes(k),`${o}→${k}`);
});
test('a dock minimized from floating comes back floating; from docked, docked',()=>{
 const f={mode:'floating' as const,x:1,y:2,w:3,h:4};const m=minimizeWin(f);assert.equal(m.mode,'minimized');assert.equal(restoreWin(m).mode,'floating');assert.equal(restoreWin(m).x,1);
 assert.equal(restoreWin(minimizeWin({...f,mode:'docked'})).mode,'docked');assert.equal(minimizeWin(m),m,'already minimized');
 assert.equal(restoreWin({...f,mode:'minimized'}).mode,'docked','an old saved window without `back`');assert.equal(restoreWin(f),f);
});
test('Builder.tsx: the one-at-a-time effect uses frontFor before paint, and the dock is brought front by openInstrument / openDock',()=>{
 const i=src.indexOf('const panelFlags:');assert.ok(i>=0);const flags=src.slice(i,src.indexOf('];',i));
 for(const k of FRONT_PANELS)assert.match(flags,new RegExp(`\\['${k}',`),`panelFlags has ${k}`);
 assert.match(src,/useLayoutEffect\(\(\)=>\{const open=panelFlags[^]*?frontFor\(top as FrontPanel,/);
 assert.match(src,/function bringDockFront\(\)\{frontFor\('dock'/);
 assert.match(src,/const openDock=\(t:DockTab\)=>\{bringDockFront\(\);/);
 assert.match(fnBody('openInstrument'),/bringDockFront\(\)|openDock\(/);
 assert.doesNotMatch(src,/learnPanelLast/,'the v44 how-to/learn pair is folded into the one rule');
 assert.match(src,/minimize=\{dockMinimize\}/);
 assert.doesNotMatch(src,/\.osi-panel/,'the class is .osi-lens');
});
test('BottomDock minimizes on the counter and restores to where it was; panels clear the docked dock; Academy keeps its ticket',()=>{
 const bd=readFileSync(new URL('../src/ui/BottomDock.tsx',import.meta.url),'utf8');
 /* checker NO-GO 1: the dock unmounts when closed and the counter never resets, so only a change after mount minimizes it */
 assert.match(bd,/const minSeen=useRef\(minimize\);useEffect\(\(\)=>\{if\(minimize===minSeen\.current\)return;minSeen\.current=minimize;setWin\(w=>w\.mode==='floating'\?minimizeWin\(w\):w\);\},\[minimize\]\)/);
 assert.doesNotMatch(bd,/mode:w\.mode==='minimized'\?'docked':'minimized'/,'double-clicking the tab strip uses the same restore rule');
 assert.doesNotMatch(bd,/mode:'docked'\}:w\);\},\[restore\]/,'restore goes back to the saved mode');
 const css=readFileSync(new URL('../src/builder-workflow.css',import.meta.url),'utf8');
 assert.match(css,/\.path-host\{[^}]*bottom:calc\(10px \+ var\(--ws-below,0px\)\)/);
 assert.match(css,/\.dnd-proc-host\{[^}]*bottom:calc\(10px \+ var\(--ws-below,0px\)\)/);
 /* checker re-check 1: a bottom device tray sits under the dock, so the panels clear tray + dock (the tool rail's terms) */
 assert.match(css,/\.lab-stage\.ws-on\.ws-tray-bottom:not\(\.ws-tray-collapsed\) \.scene\.full-canvas\{--ws-below:calc\(var\(--ws-tray\) \+ var\(--ws-dock,0px\)\)\}/);
 assert.match(css,/\.lab-stage\.ws-on\.ws-tray-bottom\.ws-tray-collapsed \.scene\.full-canvas\{--ws-below:calc\(40px \+ var\(--ws-dock,0px\)\)\}/);
 /* checker re-check 2: Traffic's cap matches its 144px bottom, so its top never goes above the stage */
 assert.match(css,/\n\.traffic-panel\{position:absolute;[^}]*max-height:min\(56%,480px,calc\(100% - 154px - var\(--ws-dock,0px\)\)\)/);
 /* checker NO-GO 4: Traffic and Inspect (z 7, drawn before the dock) went under it; the z 9 panels covered it */
 for(const sel of ['inspect-panel','traffic-panel','explain-panel','planner','osi-lens','history-panel'])
  assert.match(css,new RegExp(`\\n\\.${sel}\\{position:absolute;[^}]*var\\(--ws-(dock|below),0px\\)`),`${sel} ends above a docked dock`);
 assert.match(css,/\n\.traffic-panel\{bottom:calc\(144px \+ var\(--ws-dock,0px\)\)\}/);
 assert.doesNotMatch(readFileSync(new URL('../src/ui/system.css',import.meta.url),'utf8'),/\.osi-panel/);
 const ac=readFileSync(new URL('../src/ui/Academy.tsx',import.meta.url),'utf8');
 assert.match(ac,/useState<[^>]*>\(\(\)=>kept\.run\)/,'the running ticket survives the panel closing');
 /* checker NO-GO 2: commands typed while the Academy is closed still count for the running ticket */
 assert.match(ac,/function track\(on/);assert.match(ac,/kept\.run=\{\.\.\.r,session:recordCommand\(r\.session,d,l\)\}/);
 assert.doesNotMatch(ac,/useEffect\(\(\)=>onCommands\?\.\(/,'no per-mount subscription that ends when the panel closes');
 assert.match(ac,/export function forgetTicket\(\)/);
});
