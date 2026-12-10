/* Apple polish: one action lives in exactly one menu — View must not offer two 'cables by' pickers. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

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
 assert.ok(/\.bottom-dock:not\(\.dock-floating\)\{[^}]*grid-row:2/.test(css),'bottom dock must sit in grid row 2 below the stage');
 assert.ok(/--ws-dock/.test(css),'bottom-docked overlays (rail/guide) must clear --ws-dock');
 const dock=readFileSync(new URL('../src/ui/BottomDock.tsx',import.meta.url),'utf8');
 assert.ok(dock.includes('--ws-dock'),'BottomDock must publish live --ws-dock height');
});


/* HANDOFF 6b: the ⌘K palette showed bare-letter hints (C, 0, P, G, T, L, O, K) while the key handler only acts on ⌥/Alt + the key, so
   the hint taught a key that does nothing. Palette hints for shortcuts use altKey(), as the menus do; only "?" is a bare key. */
test('⌘K palette shortcut hints show the ⌥/Alt form the key handler needs',()=>{
 const src=readFileSync(new URL('../src/Builder.tsx',import.meta.url),'utf8');
 const i=src.indexOf('const paletteItems:PaletteItem[]=');assert.ok(i>=0);const pal=src.slice(i,src.indexOf('\n ];',i)>0?src.indexOf('\n ];',i):i+20000);
 const bare=[...pal.matchAll(/hint:'([A-Z0-9])'/g)].map(m=>m[1]);assert.deepEqual(bare,[],`bare-letter hints: ${bare.join(', ')}`);
 for(const k of ['C','0','P','G','T','L','O','K'])assert.match(pal,new RegExp(`hint:altKey\\('${k}'\\)`),`palette shows ${k} as ⌥${k}`);
});
