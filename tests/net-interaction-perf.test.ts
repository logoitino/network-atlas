import {budget} from './timing.ts';
/* Interaction performance (v32): plugging a cable answers from that cable's run alone; dragging a device never rebuilds the
   topology; doctor / build plan / advisor run in short idle slices with partial results and the same final answer. */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {planNetwork} from '../src/planner/index.ts';
import {defaultRequest} from '../src/planner/types.ts';
import {importAsSiteDetailed} from '../src/world/sites.ts';
import {blank,type Board} from '../src/board.ts';
import {buildCtx,linkStateOf} from '../src/net/topology.ts';
import {linkDetail,useBoardForRender} from '../src/hardware.ts';
import {diagnose} from '../src/net/doctor.ts';
import {nextBestActions} from '../src/net/advisor.ts';
import {createAnalysis} from '../src/net/idle.ts';
import {addDcSite} from '../src/dc/model.ts';
import {make,type Cable} from '../src/board.ts';

function enterprise250():Board{let b=blank();for(let i=0;b.devices.length<250;i++)b=importAsSiteDetailed(b,planNetwork({...defaultRequest('enterprise'),users:3000}).board,'enterprise',{name:`ENT-${i}`}).board;return b;}
const med=(x:number[])=>[...x].sort((a,b)=>a-b)[Math.floor(x.length/2)];
const time=(f:()=>unknown)=>{const t=performance.now();f();return performance.now()-t;};
const B=enterprise250();buildCtx(B);nextBestActions(B,{});
const replug=(i:number):Board=>{const last=B.cables[B.cables.length-1-i];return {...B,cables:[...B.cables.filter(c=>c!==last),{...last,id:`plug-${i}`}]};};

test('plugging one cable: its link state comes from its own run in ≤ 8 ms and matches the full topology',()=>{
 assert.ok(B.devices.length>=250,`${B.devices.length} devices`);const ms:number[]=[];
 for(let i=0;i<5;i++){const nb=replug(i);let st;ms.push(time(()=>{st=linkStateOf(nb,`plug-${i}`);}));const full=buildCtx(nb).links.find(l=>l.cables.includes(`plug-${i}`));assert.equal(st!.up,full?.up??false,`${st!.reason} vs ${full?.reason}`);}
 assert.ok(med(ms)<=budget(8),`linkStateOf ${ms.map(x=>x.toFixed(1)).join('/')} ms`);});

test('link check over every cable of the enterprise build on the rendered (pinned) board revision stays interactive',()=>{
 const ms=[0,1,2].map(i=>{const nb=replug(i+5);return time(()=>{useBoardForRender(nb);for(const c of nb.cables)linkDetail(nb,c);});});
 assert.ok(med(ms)<=budget(60),`all-cable link check ${ms.map(x=>x.toFixed(1)).join('/')} ms (shared test box)`);});

test('dragging a device (x/y only) reuses the topology; an in-place config edit still invalidates it',()=>{
 const nb=replug(9);const c0=buildCtx(nb);const d=nb.devices[5];
 const moved={...nb,devices:nb.devices.map(x=>x===d?{...x,x:x.x+50,y:x.y-20}:x)};let c1;const ms=time(()=>{c1=buildCtx(moved);});
 assert.equal(c1,c0,'same topology object after a drag');assert.ok(ms<budget(40),`drag rebuild ${ms.toFixed(1)} ms`);
 assert.deepEqual(diagnose(moved).findings.map(f=>f.id),diagnose(nb).findings.map(f=>f.id));
 const sw=moved.devices.find(x=>x.kind==='switch')!;sw.disabled=[...sw.disabled,'Cu1'];assert.notEqual(buildCtx(moved),c0,'in-place edit rebuilds');});

test('idle analysis: short slices, partial findings early, same final diagnosis and advice as the direct calls',()=>{
 const nb=replug(12);const a=createAnalysis(nb);let s=a.step(4),partialSeen=false,slices=1;
 while(!s.done){if(s.phase!=='topology'&&s.findings.length&&!s.diagnosis)partialSeen=true;s=a.step(4);slices++;}
 assert.ok(slices>=4&&partialSeen,`slices ${slices}, partial ${partialSeen}`);
 /* timing: best of up to 3 runs, so one scheduler stall under full-suite load doesn't fail it while a real regression (slow every run) still does.
    Each retry replugs a different cable: re-analysing the same nb hits warm WeakMap caches (≈2 ms vs ≈15 ms cold) and would hide a slow cold path */
 let longest=s.longestUnitMs,work=s.workMs;for(let k=0;k<2&&(longest>budget(60)||work>budget(400));k++){const b2=createAnalysis(replug(13+k));let s2=b2.step(4);while(!s2.done)s2=b2.step(4);longest=Math.min(longest,s2.longestUnitMs);work=Math.min(work,s2.workMs);}
 assert.ok(longest<=budget(60),`longest unit ${longest} ms (shared test box; ~25 ms typical)`);assert.ok(work<=budget(400),`total work ${work} ms (shared test box under full-suite load; ~75–100 ms typical idle)`);
 assert.deepEqual(s.diagnosis!.findings.map(f=>f.id),diagnose(nb).findings.map(f=>f.id));
 assert.deepEqual(s.advice!.map(x=>x.id),nextBestActions(nb,{}).map(x=>x.id));});

test('400-rack DC: after a plug, the idle analysis rebuilds one rack component and finishes in short slices',()=>{
 const {board:b}=addDcSite(blank(),'DC',{halls:2,rowsPerHall:10,racksPerRow:20,kWPerRack:8,maxBoardRacks:400});let n=0;
 for(let i=0;i<b.racks.length;i++){b.devices.push({...make('switch',n++),id:`tor${i}`,name:`tor${i}`,modelKey:'c9300-48p',rack:b.racks[i].id,unit:40} as never);
  for(let k=0;k<4;k++){b.devices.push({...make('server',n++),id:`s${i}-${k}`,name:`s${i}-${k}`,modelKey:'r760',rack:b.racks[i].id,unit:1+k*2} as never);b.cables.push({id:`c${i}-${k}`,a:{device:`s${i}-${k}`,port:'Cu1'},b:{device:`tor${i}`,port:`Cu${k+1}`},media:'copper',type:'cat6-ethernet'} as Cable);}}
 buildCtx(b);nextBestActions(b,{});const work:number[]=[],longest:number[]=[];
 for(let i=0;i<5;i++){const c=b.cables[100+i];const nb={...b,cables:[...b.cables.filter(x=>x!==c),{...c,id:`dc-plug-${i}`}]};const a=createAnalysis(nb);let s=a.step(8);while(!s.done)s=a.step(8);work.push(s.workMs);longest.push(s.longestUnitMs);}
 assert.ok(med(work)<=budget(250),`DC analysis ${work.join('/')} ms (shared test box; ~70–100 ms typical)`);assert.ok(med(longest)<=budget(60),`longest unit ${longest.join('/')} ms`);});
