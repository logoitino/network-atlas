import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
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
