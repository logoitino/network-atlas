/* Tests for Level-Select Start screen, Save/Open .atlas.json + Recent Projects tracker (notes, Save as Copy, search, dirty pill), and Feedback & Bug Reporter (severity, recent actions, digest). */
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {blank,make,starter} from '../src/board.ts';
import {
 clearRecentProjectsForTest,deleteRecentProject,filterRecentProjects,formatRelativeTime,
 getActiveProject,getRecentProject,listRecentProjects,loadProjectBoard,parseProjectFile,
 renameRecentProject,saveRecentProject,serializeProjectFile,setActiveProject,slugFileName,
} from '../src/ui/projects.ts';
import {
 buildFeedbackContext,clearFeedback,deleteFeedback,FEEDBACK_CATEGORIES,FEEDBACK_FORM_ID,
 FEEDBACK_FORM_RESPONSES_URL,FEEDBACK_FORM_URL,FEEDBACK_SEVERITIES,filterFeedback,
 formatFeedbackDigestMarkdown,formatFeedbackMarkdown,formatFeedbackSlackText,listFeedback,
 saveFeedback,SLACK_FEEDBACK_CHANNEL,SLACK_FEEDBACK_CHANNEL_ID,SLACK_FEEDBACK_URL,
 validateFeedbackImage,
} from '../src/ui/feedback.ts';

test('projects: save, dedup, Save as Copy, notes, search filter, rename, LRU cap (12), active dirty state, and delete',()=>{
 clearRecentProjectsForTest();
 const b1=starter();
 const p1=saveRecentProject('Campus Lab',b1,{level:'intermediate',notes:'Before BGP migration',now:1_700_000_000_000});
 assert.equal(p1.name,'Campus Lab');
 assert.equal(p1.notes,'Before BGP migration');
 assert.equal(p1.devices,b1.devices.length);
 assert.equal(p1.cables,b1.cables.length);
 assert.equal(listRecentProjects().length,1);

 // saving with same name updates in place rather than duplicating
 const p1b=saveRecentProject('campus lab',b1,{level:'expert',notes:'Updated note',now:1_700_000_060_000});
 assert.equal(p1b.id,p1.id);
 assert.equal(listRecentProjects().length,1);
 assert.equal(getRecentProject(p1.id)?.level,'expert');
 assert.equal(getRecentProject(p1.id)?.notes,'Updated note');

 // Save as Copy (forceNew) creates a separate project even with similar name
 const copy=saveRecentProject('Campus Lab Copy',b1,{level:'expert',notes:'Branch test',now:1_700_000_070_000,forceNew:true});
 assert.notEqual(copy.id,p1.id);
 assert.equal(listRecentProjects().length,2);

 // search filter matches name, note, or level
 assert.equal(filterRecentProjects(listRecentProjects(),'branch test').length,1);
 assert.equal(filterRecentProjects(listRecentProjects(),'expert').length,2);
 assert.equal(filterRecentProjects(listRecentProjects(),'nonexistent').length,0);

 // active project dirty tracking
 setActiveProject({id:p1b.id,name:p1b.name,notes:p1b.notes,dirty:true});
 assert.equal(getActiveProject().dirty,true);
 assert.equal(getActiveProject().name,'campus lab');

 // rename syncs active project pill too
 const ren=renameRecentProject(p1.id,'HQ Core Upgrade');
 assert.equal(ren?.name,'HQ Core Upgrade');
 assert.equal(getRecentProject(p1.id)?.name,'HQ Core Upgrade');
 assert.equal(getActiveProject().name,'HQ Core Upgrade');

 // deleting the active project clears activeProj.id cleanly
 deleteRecentProject(p1.id);
 assert.equal(getActiveProject().id,undefined);
 assert.equal(getActiveProject().name,'My Network');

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

test('projects: .atlas.json file envelope preserves notes & level and legacy raw Board JSON also opens',()=>{
 const s=starter();
 const b={...s,devices:[...s.devices,{...make('router',4),id:'r-edge',name:'EDGE-1'}]};
 const json=serializeProjectFile('Edge WAN Lab',b,{level:'expert',notes:'Dual ISP eBGP lab'});
 const env=JSON.parse(json);
 assert.equal(env.format,'network-atlas-project');
 assert.equal(env.version,1);
 assert.equal(env.name,'Edge WAN Lab');
 assert.equal(env.notes,'Dual ISP eBGP lab');

 const parsed=parseProjectFile(json,'ignored.atlas.json');
 assert.equal(parsed.name,'Edge WAN Lab');
 assert.equal(parsed.notes,'Dual ISP eBGP lab');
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

test('feedback: severity, recent in-app actions, validation, Markdown formatting, and Export All digest',()=>{
 clearFeedback();
 const ctx=buildFeedbackContext({
  workspace:'datacenter',level:'engineer',devices:12,cables:18,sites:2,
  selectedDevice:'RSW-1',selectedModel:'wedge400',storage:'sandboxed',viewport:'1440×900',
  recentActions:['Opened Data Center 3D','Selected RSW-1','Ran fboss2 show port'],
 });
 assert.throws(()=>saveFeedback({category:'bug',title:'   ',details:'broken',context:ctx}),/summary/i);
 assert.throws(()=>saveFeedback({category:'bug',title:'Glitch',details:'  ',context:ctx}),/describe/i);

 const e1=saveFeedback({
  category:'cli',
  severity:'blocker',
  title:'show ip bgp missing on RSW-1',
  details:'Typed show ip bgp and saw unexpected syntax message.',
  steps:'1. Open RSW-1 CLI\n2. Run show ip bgp',
  expected:'BGP table printed cleanly',
  context:ctx,
  now:1_797_367_600_000,
 });
 const e2=saveFeedback({
  category:'feature',
  title:'Add EVPN Type-2 lab',
  details:'Would love a guided EVPN VXLAN lab.',
  context:ctx,
  now:1_797_367_660_000,
 });
 assert.equal(listFeedback().length,2);
 assert.equal(FEEDBACK_CATEGORIES.length,5);
 assert.equal(FEEDBACK_SEVERITIES.length,3);
 assert.equal(e2.severity,'polish');

 const md=formatFeedbackMarkdown(e1);
 assert.match(md,/\[Network Atlas · Device CLI · Blocker\] show ip bgp missing on RSW-1/);
 assert.match(md,/Workspace: `datacenter` · Level: `engineer`/);
 assert.match(md,/Selected device: `RSW-1` \(`wedge400`\)/);
 assert.match(md,/Recent in-app events:/);
 assert.match(md,/Ran fboss2 show port/);

 const digest=formatFeedbackDigestMarkdown(listFeedback());
 assert.match(digest,/# Network Atlas Feedback Digest \(2 reports\)/);
 assert.match(digest,/Add EVPN Type-2 lab/);
 assert.match(digest,/show ip bgp missing on RSW-1/);
 assert.match(digest,/#network-atlas-feedback/);

 // Slack channel & Google Form config, screenshot attachment validation, Slack mrkdwn & filtering
 assert.equal(SLACK_FEEDBACK_CHANNEL,'#network-atlas-feedback');
 assert.equal(SLACK_FEEDBACK_CHANNEL_ID,'C0CSYB7JR5G');
 assert.equal(SLACK_FEEDBACK_URL,'https://fb.enterprise.slack.com/archives/C0CSYB7JR5G');
 assert.equal(FEEDBACK_FORM_ID,'1zTLN0mhBJz4y4DtscqIEYCEWcPK0zRZYgnfCdT29Cjs');
 assert.match(FEEDBACK_FORM_URL,/docs\.google\.com\/forms\/d\/e\/.+\/viewform$/);
 assert.match(FEEDBACK_FORM_RESPONSES_URL,/1zTLN0mhBJz4y4DtscqIEYCEWcPK0zRZYgnfCdT29Cjs\/edit#responses$/);
 assert.equal(validateFeedbackImage({name:'shot.png',type:'image/png',size:200_000}),null);
 assert.equal(validateFeedbackImage({name:'shot.webp',type:'image/webp',size:500_000}),null);
 assert.match(validateFeedbackImage({name:'doc.pdf',type:'application/pdf',size:1000})??'',/not a supported image/i);
 assert.match(validateFeedbackImage({name:'huge.png',type:'image/png',size:9*1024*1024})??'',/8 MB/i);

 const e3=saveFeedback({
  category:'3d',
  severity:'blocker',
  title:'3D rack overlap screenshot',
  details:'See attached picture of the rack overlap.',
  images:[{id:'img-1',name:'rack-glitch.png',mime:'image/png',size:42000,dataUrl:'data:image/png;base64,iVBORw0KGgo=',width:1280,height:720}],
  context:ctx,
  now:1_797_367_720_000,
 });
 const slackTxt=formatFeedbackSlackText(e3);
 assert.match(slackTxt,/\*\[Network Atlas · 3D View \/ Camera · Blocker\]\* 3D rack overlap screenshot/);
 assert.match(slackTxt,/rack-glitch\.png/);
 assert.match(formatFeedbackMarkdown(e3),/Screenshots attached \(1\)/);
 assert.equal(filterFeedback(listFeedback(),{category:'3d'}).length,1);
 assert.equal(filterFeedback(listFeedback(),{severity:'blocker'}).length,2);
 assert.equal(filterFeedback(listFeedback(),{query:'evpn'}).length,1);

 deleteFeedback(e1.id);
 deleteFeedback(e2.id);
 deleteFeedback(e3.id);
 assert.equal(listFeedback().length,0);
});

test('start screen opens by default on fresh loads (including sandboxed Meta Artifacts iframes) without unguarded storage',()=>{
 const mainSrc=readFileSync(new URL('../src/main.tsx',import.meta.url),'utf8');
 const fnMatch=mainSrc.match(/function wantsStart\(\):boolean\{[\s\S]*?\n\}/);
 assert.ok(fnMatch,'wantsStart() must exist in src/main.tsx');
 assert.doesNotMatch(fnMatch![0],/localStorage/,'wantsStart() must not depend on localStorage so sandboxed iframes always show level select');
 assert.match(fnMatch![0],/return true;/,'wantsStart() opens on level-select start screen when no deep-link hash is present');
 assert.doesNotMatch(mainSrc,/location\.hash='start';\}\}>Start screen/,'Start screen menu item must use onOpenStart() for sandboxed-iframe safety');
});
