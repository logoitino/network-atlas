/* Apple polish: one action lives in exactly one menu — View must not offer two 'cables by' pickers. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';

test('View has exactly one cables-by menu (v34 IA: one action, one menu)',()=>{
 const src=readFileSync(new URL('../src/Builder.tsx',import.meta.url),'utf8');
 const menus=src.slice(src.indexOf('const menus:Menu[]='));
 const dups=[...menus.matchAll(/label:'([^']*[Cc]ables by[^']*)'/g)].map(m=>m[1]);
 assert.deepEqual(dups,['Colour cables by'],`duplicate cables-by menus: ${dups.join(' / ')}`);
});

test('left/right/top docked tray never double-offsets 3D .stage-fill or .bottom-dock',()=>{
 const css=readFileSync(new URL('../src/ui/layout/workspace.css',import.meta.url),'utf8');
 const marginRules=css.split('\n').filter(l=>/ws-tray-(left|right|top).*scene\.full-canvas\s*>\s*:not\(/.test(l));
 assert.ok(marginRules.length>=5,'expected tray overlay margin rules');
 for(const r of marginRules){
  assert.ok(r.includes(':not(.stage-fill)'),`overlay margin rule shifts 3D .stage-fill: ${r}`);
  assert.ok(r.includes(':not(.bottom-dock)'),`overlay margin rule shifts .bottom-dock: ${r}`);
 }
});

test('left/right docked tray uses a 2-column grid so stage and Simulation bottom dock stack vertically',()=>{
 const css=readFileSync(new URL('../src/ui/layout/workspace.css',import.meta.url),'utf8');
 assert.ok(/ws-tray-left\s+\.scene\.full-canvas\{[^}]*display:grid/.test(css),'left tray must use CSS grid on .scene.full-canvas');
 assert.ok(/ws-tray-right\s+\.scene\.full-canvas\{[^}]*display:grid/.test(css),'right tray must use CSS grid on .scene.full-canvas');
 /* v77: the dock left the stage column. It is a full-width row of the workspace, under the tray and the Configure panel, so nothing inside the stage needs to clear it */
 const cd=readFileSync(new URL('../src/ui/cli-dock.css',import.meta.url),'utf8'),b=readFileSync(new URL('../src/Builder.tsx',import.meta.url),'utf8');
 assert.match(cd,/\.lab-stage\.workflow-stage > \.bottom-dock:not\(\.dock-floating\)\{grid-column:1\/-1;/);
 assert.ok(b.indexOf('<BottomDock ')>b.indexOf('id="builder-workflow"'),'the dock is drawn after the stage and the Configure panel, not inside the stage');
});


/* HANDOFF 6b: the ⌘K palette showed bare-letter hints (C, 0, P, G, T, L, O, K) while the key handler only acts on ⌥/Alt + the key, so
   the hint taught a key that does nothing. Palette hints for shortcuts use altKey(), as the menus do; only "?" is a bare key. */
/* v85: G (the exercise panel) is in the tool rail and the shortcuts list; Search has one Guided exercises line, the catalog */
test('⌘K palette shortcut hints show the ⌥/Alt form the key handler needs',()=>{
 const src=readFileSync(new URL('../src/Builder.tsx',import.meta.url),'utf8');
 const i=src.indexOf('const paletteItems:PaletteItem[]=');assert.ok(i>=0);const pal=src.slice(i,src.indexOf('\n ];',i)>0?src.indexOf('\n ];',i):i+20000);
 const bare=[...pal.matchAll(/hint:'([A-Z0-9])'/g)].map(m=>m[1]);assert.deepEqual(bare,[],`bare-letter hints: ${bare.join(', ')}`);
 for(const k of ['C','0','P','T','L','O','K'])assert.match(pal,new RegExp(`hint:altKey\\('${k}'\\)`),`palette shows ${k} as ⌥${k}`);
});

test('phone World return pill clears the top tool-rail, 3D subbar, and ViewCube without overlap',()=>{
 const css=readFileSync(new URL('../src/builder-workflow.css',import.meta.url),'utf8');
 assert.match(css,/\.full-canvas:is\(\.has-rail,\.has-subbar\)\s+\.world-arrival-mobile\{[^}]*top:(5[2-9]|6\d)px/,'mobile World pill must drop below the 44px phone tool-rail/subbar');
 const m=css.match(/\.world-arrival-mobile\{[^}]*z-index:(\d+)/);
 assert.ok(m&&Number(m[1])>=21,`mobile World pill z-index must clear .tool-rail (20), got ${m?.[1]}`);
 assert.match(css,/@media \(min-width:861px\)\{\.lab-stage\.has-stepper \.viewcube\{right:84px!important\}\}/,'desktop stepper offset must not shove .viewcube into the phone viewport when .dock-stepper is hidden');
 assert.match(css,/\.lab-stage\.has-viewcube \.world-arrival-mobile\{[^}]*max-width:calc\(100% - 16\d?px\)/,'mobile World pill must reserve full .viewcube width (~143px) when .has-viewcube is set');
 assert.match(css,/\.full-canvas \.stage-fill>\.scene-subbar \.scroll-menu\{[^}]*flex-wrap:nowrap!important/,'3D subbar camera strip must stay single-row on phone so it never wraps under .world-arrival-mobile');
});

test('vertical/grid Device Tray keeps category tabs and ProTip cleanly above device tiles (never overlapping)',()=>{
 const css=readFileSync(new URL('../src/ui/layout/workspace.css',import.meta.url),'utf8');
 assert.match(css,/\.device-tray\.tray-grid \.tray-cats\{[^}]*flex:0 0 auto;[^}]*border-bottom:1px solid #d6e0e4/,'wrapped .tray-cats header reserves its full height above .tray-strip');
 assert.match(css,/\.device-tray\.tray-grid \.tray-cats > button\{[^}]*height:auto!important;[^}]*min-height:var\(--atlas-btn-sm,28px\)/,'wrapped category buttons override horizontal tray height:100% and stay on the 28px scale');
 const tip=readFileSync(new URL('../src/ui/studio/ProTip.tsx',import.meta.url),'utf8');
 assert.match(tip,/onPointerDown=\{onDown\}[\s\S]*onPointerMove=\{onMove\}/,'ProTip chip supports pointer drag to move out of the way');
 const wf=readFileSync(new URL('../src/builder-workflow.css',import.meta.url),'utf8');
 assert.match(wf,/\.scene\.full-canvas:has\(> \.dc-side-seg\) \.map-stage \.align-bar[\s\S]*top:54px/,'floating held-cable / selection bar drops cleanly below Data Center Front|Rear toggle');
 const gp=readFileSync(new URL('../src/ui/guide-panel.css',import.meta.url),'utf8');
 assert.match(gp,/\.lab-stage\.has-g2rail \.dock-stepper\{right:52px\}/,'minimized docked guide rail must shift .dock-stepper left so they never overlap');
});

test('host workstation/laptop in Live CLI runs Windows host shell (ipconfig /all, arp -a), never Cisco IOS',async()=>{
 const {blank,make}=await import('../src/board.ts');
 const {consoleStartCli,cliPrompt,runLiveCli}=await import('../src/manage.ts');
 const {createNetRuntime}=await import('../src/net/engine.ts');
 const pc={...make('workstation',0),id:'pc1',name:'PC1',modelKey:'dell-precision-5680'};
 const b={...blank(),devices:[pc]};
 const rt=createNetRuntime();
 const s0=consoleStartCli(pc);
 assert.match(cliPrompt(pc,s0),/^C:\\/,'PC1 prompt must be Windows C:\\..., never Cisco PC1#');
 const r1=runLiveCli(b,'pc1',s0,'ipconfig /all',rt);
 assert.match(r1.output,/Windows IP Configuration/i,'ipconfig /all must execute in host shell');
 assert.doesNotMatch(r1.output,/Invalid input detected/i);
 const r2=runLiveCli(r1.board,'pc1',r1.session,'arp -a',rt);
 assert.doesNotMatch(r2.output,/Invalid input detected/i,'arp -a must execute in host shell');
});

test('sandboxed iframe safety: no unguarded localStorage/sessionStorage access at startup (Meta Artifacts)',()=>{
 for(const [rel,re] of [
  ['../src/ui/onboarding/onboarding.ts',/try\{return typeof localStorage/],
  ['../src/Builder.tsx',/useState<CableColorMode>\(\(\)=>\{try\{const v=localStorage\.getItem\('network-atlas-cable-mode'\)/],
  ['../src/ui/builderSession.ts',/try\{return \{progress:sessionStorage\.getItem\(KEY\+id\)\};\}catch\{return \{progress:null\};\}/],
  ['../src/dc/DcCoach.tsx',/readLs=\(\)=>\{try\{return typeof localStorage/],
 ] as const){
  const src=readFileSync(new URL(rel,import.meta.url),'utf8');
  assert.match(src,re,`${rel} must guard storage access for sandboxed iframes`);
 }
});

test('sandboxed iframe safety: zero <form> tags in src/ (Meta Artifacts lacks allow-forms)',()=>{
 const hits:string[]=[];
 const walk=(dir:URL)=>{
  for(const ent of readdirSync(dir,{withFileTypes:true})){
   const next=new URL(ent.name+(ent.isDirectory()?'/':''),dir);
   if(ent.isDirectory())walk(next);
   else if(/\.tsx$/.test(ent.name)){
    const txt=readFileSync(next,'utf8');
    if(/<form\b/.test(txt))hits.push(next.pathname.split('/src/')[1]??ent.name);
   }
  }
 };
 walk(new URL('../src/',import.meta.url));
 assert.deepEqual(hits,[],`Found <form> tags that break inside sandboxed iframes without allow-forms: ${hits.join(', ')}`);
});

test('Photo 1.png feedback fixes: Archer AX55 has radio, Why? chip CSS scoped cleanly, top-bar clears .ws-util',async()=>{
 const {hasRadio}=await import('../src/net/topology.ts');
 const {make}=await import('../src/board.ts');
 const ax55={...make('router',0),id:'r1',name:'HOME-RTR',modelKey:'archer-ax55' as const};
 assert.equal(hasRadio(ax55),true,'TP-Link Archer AX55 must expose Wi-Fi & Wireless settings');
 const obCss=readFileSync(new URL('../src/ui/onboarding/onboarding.css',import.meta.url),'utf8');
 assert.match(obCss,/button\.why-chip\{/,'pill border-radius:999px must apply only to button.why-chip, never details.why-chip');
 const wfCss=readFileSync(new URL('../src/builder-workflow.css',import.meta.url),'utf8');
 assert.match(wfCss,/\.hud-context\{[^}]*right:276px/,'top-bar .hud-context must clear .ws-util on the right');
});

test('Meta Artifacts right-click compatibility: #root sits inside display:contents <picture> so viewer Comment overlay yields to app context menus',()=>{
 const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
 assert.match(html,/<picture\s+style="display:contents"><div id="root"><\/div><\/picture>/);
});

test('Canvas scrollbars: math round-trips thumb drag & nudges cleanly, and all 3 2D screens mount CanvasScrollbars',async()=>{
 const {computeAxisTrack,viewMinFromThumbOffset,nudgeViewMin}=await import('../src/ui/canvasScroll.ts');
 const tr=computeAxisTrack(0,1200,200,400);
 assert.equal(tr.scrollable,true);
 assert.ok(tr.thumbFrac>=0.12&&tr.thumbFrac<1,'thumb fits cleanly on track');
 assert.ok(tr.offsetFrac>=0&&tr.offsetFrac<=1-tr.thumbFrac,'offset stays within track');
 assert.ok(Math.abs(viewMinFromThumbOffset(tr,tr.offsetFrac)-200)<1e-6,'round-trip thumb drag recovers exact viewMin');
 assert.equal(viewMinFromThumbOffset(tr,-0.5),tr.scrollMin,'negative drag clamps to scrollMin');
 assert.equal(viewMinFromThumbOffset(tr,2.0),tr.scrollMax,'over-drag clamps to scrollMax');
 const right=nudgeViewMin(tr,200,400,1);
 assert.ok(right>200&&right<=tr.scrollMax,'nudge right moves view forward');
 const left=nudgeViewMin(tr,tr.scrollMin,400,-1);
 assert.equal(left,tr.scrollMin,'nudge left clamps at scrollMin');
 const empty=computeAxisTrack(Number.NaN,Number.NaN,0,0);
 assert.ok(Number.isFinite(empty.thumbFrac)&&Number.isFinite(empty.offsetFrac),'NaN inputs never yield NaN');
 for(const rel of ['../src/Builder.tsx','../src/diagram/DiagramView.tsx','../src/dc/DcFloor.tsx']){
  const src=readFileSync(new URL(rel,import.meta.url),'utf8');
  assert.match(src,/<CanvasScrollbars\b/,`${rel} must mount CanvasScrollbars`);
 }
});
