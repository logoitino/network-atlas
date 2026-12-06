/* Performance budget: the UI runs diagnose / nextBestActions on every board change. */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {planNetwork} from '../src/planner/index.ts';
import {defaultRequest} from '../src/planner/types.ts';
import {importAsSiteDetailed} from '../src/world/sites.ts';
import {blank,type Board} from '../src/board.ts';
import {diagnose} from '../src/net/doctor.ts';
import {nextBestActions} from '../src/net/advisor.ts';
import {buildCtx} from '../src/net/topology.ts';
import {createNetRuntime} from '../src/net/engine.ts';

const TIERS=['home','small-business','commercial','enterprise','data-center'] as const;
function world(minDevices=0):Board{let b=blank();for(let i=0;i<5||b.devices.length<minDevices;i++){const t=TIERS[i%5];b=importAsSiteDetailed(b,planNetwork(defaultRequest(t)).board,t==='data-center'?'datacenter':t,{name:`${t}-${i}`}).board;}return b;}
/** A fresh board object with one port shut on device i — what the UI hands the engine after an edit. */
const edited=(b:Board,i:number):Board=>({...b,devices:b.devices.map((d,j)=>j===i?{...d,disabled:[...d.disabled,'Cu1']}:d)});
const median=(xs:number[])=>[...xs].sort((a,b)=>a-b)[Math.floor(xs.length/2)];
const time=(f:()=>unknown)=>{const t=performance.now();f();return performance.now()-t;};

test('5-site world (≈180 devices): diagnose and nextBestActions < 200 ms per edit (shared test box)',()=>{
 const b=world();assert.ok(b.devices.length>=150,`${b.devices.length} devices`);diagnose(b);nextBestActions(b,{});
 const dg=[1,2,3].map(i=>time(()=>diagnose(edited(b,i)))),ad=[4,5,6].map(i=>time(()=>nextBestActions(edited(b,i),{})));
 assert.ok(median(dg)<200,`diagnose ${dg.map(x=>x.toFixed(0)).join('/')} ms`);assert.ok(median(ad)<200,`advisor ${ad.map(x=>x.toFixed(0)).join('/')} ms`);
});

test('≈2000-device world: topology rebuild after an edit stays well under a second; results stay correct after in-place edits',()=>{
 const b=world(1900);assert.ok(b.devices.length>=1900);buildCtx(b);
 const bc=[1,2,3].map(i=>time(()=>buildCtx(edited(b,i))));assert.ok(median(bc)<600,`buildCtx ${bc.map(x=>x.toFixed(0)).join('/')} ms`);
 // in-place mutation must never return stale link state (memo keys include the end devices' state)
 const rt=createNetRuntime(),pc=b.devices.find(d=>d.kind==='workstation'&&/PC-1/.test(d.name))!;const cab=b.cables.find(c=>c.a.device===pc.id||c.b.device===pc.id)!;
 const sw=b.devices.find(d=>d.id===(cab.a.device===pc.id?cab.b.device:cab.a.device))!,port=cab.a.device===pc.id?cab.b.port:cab.a.port;
 assert.equal(rt.ipBrief(b,sw.id).find(r=>r.iface===rt.ipBrief(b,sw.id).find(x=>x.status==='up')?.iface)?.status,'up');
 sw.disabled=[...sw.disabled,port];assert.ok(!buildCtx(b).links.find(l=>l.cables.includes(cab.id))!.up,'in-place shutdown seen immediately');
 sw.disabled=sw.disabled.filter(p=>p!==port);assert.ok(buildCtx(b).links.find(l=>l.cables.includes(cab.id))!.up,'and undone');
});
