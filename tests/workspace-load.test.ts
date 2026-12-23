/* Sandboxed-iframe fresh-load storage warning: silent when nothing was stored, loud only on real corruption. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {workspaceLoadError,shouldWarnWorkspaceLoad,recoveryToTry} from '../src/ui/workspaceLoad.ts';
import {blank,serializeBoard} from '../src/board.ts';

test('fresh sandboxed load (no stored bytes, SecurityError) stays silent',()=>{
 const err=new Error('The operation is insecure.');
 assert.equal(workspaceLoadError(null,err),'');
 assert.equal(shouldWarnWorkspaceLoad(null),false);
});

test('empty stored string (no workspace yet) stays silent',()=>{
 assert.equal(workspaceLoadError('',new Error('The operation is insecure.')),'');
 assert.equal(shouldWarnWorkspaceLoad(''),false);
});

test('corrupt stored bytes still warn with recovery hint',()=>{
 const err=new Error('Unexpected token');
 const msg=workspaceLoadError('{"devices":',err);
 assert.match(msg,/could not be opened/);
 assert.match(msg,/recovery file/);
 assert.match(msg,/Unexpected token/);
 assert.equal(shouldWarnWorkspaceLoad('{"devices":'),true);
});

test('Builder.tsx routes workspace load errors through the helper',()=>{
 const src=readFileSync(new URL('../src/Builder.tsx',import.meta.url),'utf8');
 assert.ok(src.includes(`from './ui/workspaceLoad.ts'`),'Builder must import workspaceLoad.ts');
 assert.ok(src.includes('loadError=workspaceLoadError(s,e)'),'read() must delegate to workspaceLoadError');
 assert.ok(!src.includes('loadError=`Your saved workspace could not be opened'),'read() must not build the notice inline');
});

test('recovery copy: tried again only when the open workspace is missing or empty',()=>{
 const full=JSON.stringify({version:1,devices:[{id:'a'}],racks:[],cables:[]}),empty=JSON.stringify({version:1,devices:[],racks:[],cables:[]});
 assert.equal(recoveryToTry(null,full),full);assert.equal(recoveryToTry(empty,full),full);
 assert.equal(recoveryToTry(full,full),'','never over real work');assert.equal(recoveryToTry(empty,null),'');assert.equal(recoveryToTry('not json',full),'');
 for(const extra of [{plans:{sheets:[{id:'s'}]}},{notes:[{id:'n',text:'x'}]},{project:{company:'ACME'}},{goals:[{label:'g'}]},{sites:[{id:'s'}]}])assert.equal(recoveryToTry(JSON.stringify({...JSON.parse(empty),...extra}),full),'',Object.keys(extra)[0]);
 assert.equal(recoveryToTry(serializeBoard(blank()),full),full,'the blank board the app saves');
});
