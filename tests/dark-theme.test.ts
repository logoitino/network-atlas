import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {globSync,readFileSync} from 'node:fs';
import {contrast} from '../src/ui/readableInk.ts';
import {paper,plainColours} from '../src/ui/theme.ts';
// @ts-expect-error build script without types
import {HARDWARE,PAPER,darkOf,toLch,parse,darkTheme,themed,themedMarkup} from '../scripts/darkTheme.mjs';

const postcss=createRequire(import.meta.url)('postcss'),root=new URL('..',import.meta.url).pathname;
const files=globSync('src/**/*.css',{cwd:root}).filter(f=>!f.endsWith('dark.css')).sort();
const build=(css:string,from='x.css')=>postcss([darkTheme()]).process(css,{from}).css as string;
const norm=(css:string)=>{const r=postcss.parse(css);r.walkComments((c:{remove():void})=>c.remove());r.walkRules(/^:root\[data-look=dark\]$/,(n:{remove():void;parent:{remove():void}})=>n.parent.remove());return r.toString().replace(/\s+/g,' ').replace(/ ?([{};,]) ?/g,'$1').replace(/;}/g,'}').trim();};
const back=(s:string)=>s.replace(/var\(--d-scheme,light\)/g,'light');

test('the light look is the source, colour for colour: without the dark names every stylesheet reads as it was written',()=>{
 for(const f of files){const src=readFileSync(root+f,'utf8');assert.equal(back(plainColours(norm(build(src,root+f)))),plainColours(norm(src)),f);}
 for(const f of PAPER){const src=readFileSync(root+f,'utf8');assert.equal(plainColours(themedMarkup(src,new Map())),src,f);}
});
test('every dark name that is used has a colour',()=>{
 const used=new Set<string>(),made=new Set<string>();
 for(const f of [...files,'src/ui/dark.css']){const css=build(readFileSync(root+f,'utf8'),root+f);for(const m of css.matchAll(/var\((--d-[\w-]+)/g))used.add(m[1]);for(const m of css.matchAll(/(--d-[\w-]+):/g))made.add(m[1]);}
 for(const f of PAPER)for(const m of themedMarkup(readFileSync(root+f,'utf8'),new Map()).matchAll(/var\((--d-[\w-]+)/g))used.add(m[1]);
 assert.deepEqual([...used].filter(n=>!made.has(n)),[]);assert.ok(used.size>800);
});
test('words and surfaces that were readable together stay readable together',()=>{
 const surfaces=['#ffffff','#f7fafb','#f0f4f6','#e6f1f6','#e8f6f0','#fff8e6','#fdf6f6','#eef2f4','#d5e0e5'],words=['#14232b','#33454d','#4f626b','#566870','#0b7a5a','#1d4ed8','#92400e','#991b1b','#0e7a45'];
 for(const s of surfaces)for(const w of words){if(contrast(s,w)<4.5)continue;const a=darkOf(s,'bg')??s,b=darkOf(w,'fg')??w;assert.ok(contrast(a,b)>=4.5,`${w} on ${s} becomes ${b} on ${a}: ${contrast(a,b).toFixed(2)}`);}
});
test('strong buttons, signal colours, hardware and shadows are left alone',()=>{
 assert.equal(darkOf('#0b7a5a','bg'),undefined);assert.equal(darkOf('#f59e0b','bg'),undefined);assert.equal(darkOf('#ffffff','fg'),undefined);
 assert.equal(build('.fp-module{fill:#c9d1d6}'),'.fp-module{fill:#c9d1d6}');assert.equal(build('.a{box-shadow:0 2px 6px rgba(0,0,0,.2)}'),'.a{box-shadow:0 2px 6px rgba(0,0,0,.2)}');
 assert.match(build('.badge{background:#f59e0b;color:#1a1200}'),/color:#1a1200\}/);assert.match(build('.b{/* dark: keep */color:#14232b}'),/color:#14232b/);
});
test('drawings made for a file or a printer lose the names and keep the light colours',()=>{
 assert.equal(plainColours(`<rect fill="${paper('#F1F4F7')}"/>`),'<rect fill="#F1F4F7"/>');assert.equal(plainColours('var(--d-ln-rgba_0_0_0_p2,rgba(0,0,0,.2))'),'rgba(0,0,0,.2)');
 const d=new Map();assert.equal(themed('#dbeafe','bg',d),paper('#dbeafe'));
});

test('words and surfaces in drawings are told apart by where the class is used, not by its name',()=>{
 for(const [css,want] of [['.builder-diagram .staging-area{fill:#ffffff}','bg'],['.dc-fac-l.g{fill:#15803d}','fg'],['.dc-role.r-ai{fill:#7c3aed}','fg'],['.dc-spacetag.k-MDA{fill:#0b5f58}','fg'],['.dc-mantrap{fill:#ede9fe}','bg']])assert.match(build(css),new RegExp(`fill:var\\(--d-${want}-`),css);
 for(const c of ['#2563eb','#1d4fa8','#0e6a54'])assert.ok(contrast(darkOf(c,'ring'),'#26313a')>=4,c);
});
test('dark.css touches nothing in the light look',()=>{
 const r=postcss.parse(readFileSync(root+'src/ui/dark.css','utf8'));let n=0;
 r.walkRules((x:{selectors:string[];parent:{params?:string}})=>{n++;assert.equal(x.parent.params,'screen');for(const s of x.selectors)assert.match(s,/^(?::root\[data-look=dark\]|\[data-look=dark\] |:where\(\[data-look=dark\]\) )/,s);});assert.ok(n>10);
});
test('no light panel hides behind the list of real hardware',()=>{
 const left:string[]=[];
 for(const f of files)postcss.parse(readFileSync(root+f,'utf8')).walkRules((x:{selectors:string[];nodes:{type:string;prop:string;value:string}[]})=>{if(!x.selectors.every(s=>HARDWARE.test(s)))return;
  for(const d of x.nodes)if(d.type==='decl'&&/^background(-color)?$/.test(d.prop)){const c=parse(d.value);if(c&&c[3]>.5&&toLch(c)[0]>.86)left.push(`${f}: ${x.selectors[0]} ${d.value}`);}});
 assert.deepEqual(left.filter(x=>!x.includes('.desk-apps')/* the PC's own blue desktop */),[]);
});
test('the mark is our own: the page that hosts the live app writes data-theme itself',()=>{
 const html=readFileSync(root+'index.html','utf8'),built=files.map(f=>build(readFileSync(root+f,'utf8'),root+f)).join('');
 assert.match(html,/dataset\.look=/);assert.doesNotMatch(html,/dataset\.theme/);assert.doesNotMatch(built,/data-theme/);
});
