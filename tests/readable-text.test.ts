import test from 'node:test';
import assert from 'node:assert/strict';
import {globSync,readFileSync} from 'node:fs';
import {contrast,readableInk} from '../src/ui/readableInk.ts';
import {PALETTE,vlanColor} from '../src/diagram/model.ts';

/* James Reid, #network-atlas-feedback, 2026-12-29: the lesson names in the learning path were near-white on white.
   tests/readable-text.py measures every screen in a browser; these are the parts that can be checked without one. */
test('contrast matches the WCAG reference values',()=>{
 assert.equal(contrast('#000000','#ffffff'),21);assert.equal(contrast('#ffffff','#ffffff'),1);
 assert.ok(Math.abs(contrast('#767676','#ffffff')-4.54)<.01);
});
test('a colour that means something stays the same when it is readable, and only darkens when it is not',()=>{
 assert.equal(readableInk('#1d4ed8'),'#1d4ed8');
 for(const c of [...PALETTE,'#e0a400','#5c7cfa','#868e96','#ca8a04']){const v=readableInk(c);assert.ok(contrast(v,'#ffffff')>=4.5,`${c} -> ${v}`);}
 for(let v=1;v<=4094;v++)assert.ok(contrast(readableInk(vlanColor(v)),'#ffffff')>=4.5,`VLAN ${v}`);
 assert.equal(readableInk('var(--x)'),'var(--x)');
});
test('the lesson names come before the supporting text and never inherit the light-on-dark button colour',()=>{
 const tsx=readFileSync(new URL('../src/ui/LearnPath.tsx',import.meta.url),'utf8'),css=readFileSync(new URL('../src/ui/learn-v40.css',import.meta.url),'utf8');
 assert.ok(tsx.indexOf('checklist`}')<tsx.indexOf('className="lpath-proof"'));
 assert.match(css,/\.lpath-stages ul button\{[^}]*color:#14232b/);
});
test('the base button hover colour can be overridden by any panel that styles its own buttons',()=>{
 const css=readFileSync(new URL('../src/app.css',import.meta.url),'utf8');
 assert.match(css,/button:where\(:hover:not\(\[disabled\]\)\)\{background:/);assert.doesNotMatch(css,/^button:hover:not\(\[disabled\]\)\{background:/m);
});

/* The root cause of every near-white-on-white report: the page's own text is light, and a light panel forgot to say that its text is dark. */
test('every light panel sets a text colour, or is listed in light-panels.css',()=>{
 const lum=(h:string)=>{h=h.length<7?'#'+[...h.slice(1,4)].map(c=>c+c).join(''):h.slice(0,7);return 1.05/contrast(h,'#ffffff')-.05;};
 const rules:{file:string;sels:string[];body:string}[]=[],split=(s:string)=>{const out=[''];let d=0;for(const c of s){if(c==='(')d++;if(c===')')d--;if(c===','&&!d)out.push('');else out[out.length-1]+=c;}return out.map(x=>x.trim());};
 for(const file of globSync('src/**/*.css',{cwd:new URL('..',import.meta.url).pathname}).sort()){
  const css=readFileSync(new URL('../'+file,import.meta.url),'utf8').replace(/\/\*[\s\S]*?\*\//g,'');
  for(const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)){const s=m[1].trim();if(s.startsWith('@'))continue;rules.push({file,sels:file.endsWith('light-panels.css')?split(s).map(x=>x.replace(/^:where\((.*)\)$/,'$1')):split(s),body:m[2]});}
 }
 const coloured=new Set(rules.filter(r=>/(?:^|;)\s*color:/.test(r.body)).flatMap(r=>r.sels)),last=(s:string)=>s.replace(/:(?:not|is|has)\([^)]*\)/g,'').split(/[\s>]+/).at(-1)!,colouredLast=new Set([...coloured].map(last));
 /* not listed there on purpose: a cover without words, rows whose buttons set their own colours, and .world-host (see light-panels.css) */
 const missing:string[]=[];
 for(const r of rules){const b=/(?:^|;)\s*background(?:-color)?:\s*(?:(#[0-9a-f]{3,8})|rgba?\(([\d., ]+)\)|(white|var\(--(?:panel|mat-bg)[^)]*\)))/i.exec(r.body);if(!b||!/position:(absolute|fixed|sticky)|z-index|box-shadow:0 /.test(r.body))continue;
  const c=b[2]?.split(',').map(Number),light=b[3]||(b[1]?lum(b[1])>.6:c&&(c[0]+c[1]+c[2])/3>190&&(c[3]??1)>.6);
  if(light)for(const s of r.sels)if(!coloured.has(s)&&!colouredLast.has(last(s))&&!/svg|canvas|::|\bi$|:hover|\.meter-zone|\.w3d-xfade|\.live-cli-form|\.port-inline-ops|\.inspector-bar|\.world-host|>h3/.test(s))missing.push(`${r.file}: ${s}`);}
 assert.ok(!rules.some(r=>r.file.endsWith('light-panels.css')&&r.sels.includes('.world-host')),'a colour on .world-host makes every change of workspace slow');
 assert.deepEqual(missing,[],'give these panels color:#14232b, or add them to src/ui/light-panels.css');
});
