import test from 'node:test';
import assert from 'node:assert/strict';
import {menuEntries,repeatedEntries,repeatedHelpers,unusedCode,repeatedCss,core} from '../scripts/oneHome.mjs';
import {LEARN_SECTIONS} from '../src/ui/navOrder.ts';

/* docs/UI-STRUCTURE.md. An exception needs its reason here. */
const ALLOW=[
 ['File ▸ Export ▸ Data-center design package (ZIP)','File ▸ Export ▸ Data-center design package — open printable'], // a file to keep, or a page to print
 ['Insert ▸ 19-inch rack (42U)','Insert ▸ 19-inch rack (48U)'], // two sizes
];
/** blocks of CSS written out twice when v85 began. Lower it when you merge some; never raise it. */
const CSS_LIMIT=42;

test('v85: each action is in one place in the menu bar',()=>{
 const e=menuEntries();assert.ok(e.length>90,`the menus were read (${e.length} entries)`);
 assert.deepEqual(repeatedEntries(e,ALLOW),[]);
});
test('v85: what there is to study is only in Learn ▾, not in the menu bar',()=>{
 const learn=new Set(LEARN_SECTIONS.flatMap(s=>s.items.map(i=>core(i.label))));
 assert.deepEqual(menuEntries().filter(x=>learn.has(core(x.label))).map(x=>x.path),[]);
});
test('v85: a helper is written once (src/shared)',()=>assert.deepEqual(repeatedHelpers(),[]));
test('v85: no code that nothing uses',()=>assert.deepEqual(unusedCode(),[]));
test('v85: repeated blocks of CSS only go down',()=>{const r=repeatedCss();assert.ok(r.length<=CSS_LIMIT,`${r.length} repeated blocks, the limit is ${CSS_LIMIT}:\n${r.join('\n')}`);});
test('v85: the checker sees a repeat when there is one',()=>{
 const src="const menus=[{label:'File',items:[{label:'Load lab',children:labItems},{label:'Export…',run:()=>go(1)}]},{label:'Labs',items:[{label:'Load lab',children:labItems},{label:'Save as…',run:()=>go(1)},{label:'Export — again',run:()=>go(2)}]}];";
 const r=repeatedEntries(menuEntries(src));assert.equal(r.length,3,r.join('\n'));assert.match(r.join('\n'),/same action: “File ▸ Load lab” and “Labs ▸ Load lab”/);assert.match(r.join('\n'),/same words: “File ▸ Export…” and “Labs ▸ Export — again”/);
 const body="{const q=s.split('.').map(Number);return q.reduce((a,b)=>a*256+b,0)+q.length*1000;}";
 assert.equal(repeatedHelpers([['a.ts',`const f=(s:string)=>${body};`],['b.ts',`export function g(t:string)${body.replaceAll('s.split','t.split')}`]]).length,1,'the same helper under another name');
 const long=(x:string,l:string)=>`{const ${x}=${l}.filter(d=>d.kind==='switch'&&d.power).map(d=>({id:d.id,name:d.name.toLowerCase().trim()}));return ${x}.sort((a,b)=>a.name.localeCompare(b.name)).slice(0,20);}`;
 assert.equal(repeatedHelpers([['a.ts',`const f=(devs:any[])=>${long('out','devs')};`],['b.ts',`export function Panel(){const pick=(all:any[])=>${long('rows','all')};return pick;}`]]).length,1,'with its inner names changed, inside another function');
});
