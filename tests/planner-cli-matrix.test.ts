/* From-scratch builds typed entirely through the CLI for every planner tier × vendor:
   no "load the remaining settings" step, zero CLI errors, and every verify probe (reach / blocked) holds. */
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {planNetwork,defaultRequest,applyGuide,configurableByCli,type NetworkTier} from '../src/planner/index.ts';
import {createNetRuntime} from '../src/net/engine.ts';
import {flavorOf} from '../src/cli/common.ts';
import type {Board} from '../src/board.ts';

const TIERS:NetworkTier[]=['home','small-business','commercial','enterprise','data-center'];
const VENDORS=['cisco','juniper','aruba','meta-ocp','mixed'] as const;
const pingOk=(b:Board,from:string,target:string)=>{const rt=createNetRuntime(),ip=/^[\d.]+$/.test(target)?target:rt.resolve(b,target);return Boolean(ip&&createNetRuntime().ping(b,from,ip,{count:5}).replies?.some(r=>r.type==='echo-reply'));};

for(const t of TIERS)test(`CLI-only build guide: ${t} × every vendor`,()=>{
 const flavours=new Set<string>();
 for(const v of VENDORS){
  const p=planNetwork({...defaultRequest(t),vendor:v},{unconfigured:true});const g=p.buildGuide!;
  for(const d of p.board.devices)if(configurableByCli(d))flavours.add(flavorOf(d));
  const fill=g.filter(s=>/remaining settings/.test(s.title));assert.deepEqual(fill.map(s=>s.title),[],`${t}/${v}: every CLI device rebuilt by typed commands`);
  const r=applyGuide(p.board,g);const errs=r.log.filter(x=>x.error);
  assert.deepEqual(errs.slice(0,5).map(e=>`${e.device}: ${e.line} => ${e.output.split('\n').filter(Boolean).slice(-2).join(' ')}`),[],`${t}/${v}: CLI errors`);
  for(const s of g.filter(x=>x.phase==='verify')){const want=!/blocked/.test(s.title),got=pingOk(r.board,s.device!,s.cli![0].slice(5));assert.equal(got,want,`${t}/${v}: ${s.title}`);}
 }
 console.log(`${t}: CLI flavours exercised: ${[...flavours].sort().join(', ')}`);
});
