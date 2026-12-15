/* Tests for Level-Select Start screen, Save/Open .atlas.json + Recent Projects tracker, and Feedback & Bug Reporter. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {blank,make,starter} from '../src/board.ts';
import {
 clearRecentProjectsForTest,deleteRecentProject,formatRelativeTime,getRecentProject,
 listRecentProjects,loadProjectBoard,parseProjectFile,renameRecentProject,
 saveRecentProject,serializeProjectFile,slugFileName,
} from '../src/ui/projects.ts';
import {
 buildFeedbackContext,clearFeedback,deleteFeedback,FEEDBACK_CATEGORIES,
 formatFeedbackMarkdown,listFeedback,saveFeedback,
} from '../src/ui/feedback.ts';

test('projects: save, dedup, rename, LRU cap (12), and delete work cleanly even without browser localStorage',()=>{
 clearRecentProjectsForTest();
 const b1=starter();
 const p1=saveRecentProject('Campus Lab',b1,{level:'intermediate',now:1_700_000_000_000});
 assert.equal(p1.name,'Campus Lab');
 assert.equal(p1.devices,b1.devices.length);
 assert.equal(p1.cables,b1.cables.length);
 assert.equal(listRecentProjects().length,1);

 // saving with same name updates in place rather than duplicating
 const p1b=saveRecentProject('campus lab',b1,{level:'expert',now:1_700_000_060_000});
 assert.equal(p1b.id,p1.id);
 assert.equal(listRecentProjects().length,1);
 assert.equal(getRecentProject(p1.id)?.level,'expert');

 // rename
 const ren=renameRecentProject(p1.id,'HQ Core Upgrade');
 assert.equal(ren?.name,'HQ Core Upgrade');
 assert.equal(getRecentProject(p1.id)?.name,'HQ Core Upgrade');

 // cap at 12 newest-first
 for(let i=0;i<15;i++){
  saveRecentProject(`Project ${i}`,blank(),{now:1_700_000_100_000+i*1000});
 }
 const all=listRecentProjects();
 assert.equal(all.length,12);
 assert.equal(all[0].name,'Project 14');

 // delete
 deleteRecentProject(all[0].id);
 assert.equal(listRecentProjects().length,11);
 assert.equal(loadProjectBoard(listRecentProjects()[0]).devices.length,0);
 clearRecentProjectsForTest();
});

test('projects: .atlas.json file envelope round-trips cleanly and legacy raw Board JSON also opens',()=>{
 const s=starter();
 const b={...s,devices:[...s.devices,{...make('router',4),id:'r-edge',name:'EDGE-1'}]};
 const json=serializeProjectFile('Edge WAN Lab',b,'expert');
 const env=JSON.parse(json);
 assert.equal(env.format,'network-atlas-project');
 assert.equal(env.version,1);
 assert.equal(env.name,'Edge WAN Lab');

 const parsed=parseProjectFile(json,'ignored.atlas.json');
 assert.equal(parsed.name,'Edge WAN Lab');
 assert.equal(parsed.level,'expert');
 assert.equal(parsed.board.devices.length,b.devices.length);
 assert.ok(parsed.board.devices.some(d=>d.name==='EDGE-1'));

 // legacy raw Board JSON still imports cleanly and derives name from filename
 const legacy=parseProjectFile(JSON.stringify(b),'branch-office.json');
 assert.equal(legacy.name,'branch-office');
 assert.equal(legacy.board.devices.length,b.devices.length);

 // invalid JSON throws a friendly error
 assert.throws(()=>parseProjectFile('{not valid'),/not valid JSON/i);

 // slug and relative time formatting
 assert.equal(slugFileName('UCO / EAG Lab #2!'),'uco-eag-lab-2.atlas.json');
 assert.equal(slugFileName('   '),'network-atlas-project.atlas.json');
 assert.equal(formatRelativeTime(1000,10_000),'just now');
 assert.equal(formatRelativeTime(0,180_000),'3m ago');
 assert.equal(formatRelativeTime(0,7_200_000),'2h ago');
 assert.equal(formatRelativeTime(0,172_800_000),'2d ago');
});

test('feedback: validates required fields, persists history, and formats clean zero-PII diagnostic Markdown',()=>{
 clearFeedback();
 const ctx=buildFeedbackContext({workspace:'datacenter',level:'engineer',devices:12,cables:18,sites:2,selectedDevice:'RSW-1',selectedModel:'wedge400',storage:'sandboxed',viewport:'1440×900'});
 assert.throws(()=>saveFeedback({category:'bug',title:'   ',details:'broken',context:ctx}),/summary/i);
 assert.throws(()=>saveFeedback({category:'bug',title:'Glitch',details:'  ',context:ctx}),/describe/i);

 const entry=saveFeedback({
  category:'cli',
  title:'show ip bgp missing on RSW-1',
  details:'Typed show ip bgp and saw unexpected syntax message.',
  steps:'1. Open RSW-1 CLI\n2. Run show ip bgp',
  expected:'BGP table printed cleanly',
  context:ctx,
  now:1_797_367_600_000,
 });
 assert.equal(listFeedback().length,1);
 assert.equal(FEEDBACK_CATEGORIES.length,5);

 const md=formatFeedbackMarkdown(entry);
 assert.match(md,/\[Network Atlas · Device CLI\] show ip bgp missing on RSW-1/);
 assert.match(md,/Workspace: `datacenter` · Level: `engineer`/);
 assert.match(md,/Topology: 12 device\(s\), 18 cable\(s\), 2 site\(s\)/);
 assert.match(md,/Selected device: `RSW-1` \(`wedge400`\)/);
 assert.match(md,/Storage: `sandboxed`/);
 assert.match(md,/Steps to reproduce/);

 deleteFeedback(entry.id);
 assert.equal(listFeedback().length,0);
});

test('start screen opens by default on fresh loads (including sandboxed Meta Artifacts iframes) without unguarded storage',()=>{
 const mainSrc=readFileSync(new URL('../src/main.tsx',import.meta.url),'utf8');
 // wantsStart must return true by default (even if localStorage throws SecurityError in a sandboxed iframe)
 const fnMatch=mainSrc.match(/function wantsStart\(\):boolean\{[\s\S]*?\n\}/);
 assert.ok(fnMatch,'wantsStart() must exist in src/main.tsx');
 assert.doesNotMatch(fnMatch![0],/localStorage/,'wantsStart() must not depend on localStorage so sandboxed iframes always show level select');
 assert.match(fnMatch![0],/return true;/,'wantsStart() opens on level-select start screen when no deep-link hash is present');
 // LearnMenu Start screen item must call onOpenStart(), not bare location.hash='start'
 assert.doesNotMatch(mainSrc,/location\.hash='start';\}\}>Start screen/,'Start screen menu item must use onOpenStart() for sandboxed-iframe safety');
});
