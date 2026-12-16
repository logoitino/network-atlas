/* Sandboxed-iframe fresh-load storage warning: silent when nothing was stored, loud only on real corruption. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {workspaceLoadError,shouldWarnWorkspaceLoad} from '../src/ui/workspaceLoad.ts';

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
