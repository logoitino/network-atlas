/* v49 QA: two vendor variants of one scenario in one process — device ids repeat across variants, so nothing id-keyed in the engine
   may carry the first variant's hardware (OUI / MAC) into the second (cross-variant "destination MAC does not match this interface"). */
import test from 'node:test';import assert from 'node:assert/strict';
import {startMission,doThisStep,missionDone,milestoneState,type MissionRun} from '../src/learn/mission.ts';
import {macFor,noteDevices} from '../src/portTelemetry.ts';
import {buildCtx} from '../src/net/topology.ts';
import type {Board,Device} from '../src/board.ts';
type Any=any; // eslint-disable-line @typescript-eslint/no-explicit-any

test('the burned-in MAC follows the device\'s current hardware: same id, model swapped in place or in another board → that vendor\'s OUI',()=>{
 const mk=(model:string):Device=>({id:'edge-1',name:'EDGE',kind:'router',modelKey:model,x:0,y:0,vlan:1,disabled:[],power:true,portProfiles:{},net:{}} as Any);
 const A:Board={version:1,devices:[mk('arista-7280sr3-48yc8')],racks:[],cables:[]} as Any,B:Board={version:1,devices:[mk('c8300-2n2s-4t2x')],racks:[],cables:[]} as Any;
 noteDevices(A);const ma=macFor('edge-1','Cu1');noteDevices(B);const mb=macFor('edge-1','Cu1');assert.notEqual(ma.slice(0,8),mb.slice(0,8),`${ma} vs ${mb}: each vendor's OUI`);
 const d=A.devices[0];(d as Any).modelKey='c8300-2n2s-4t2x';noteDevices(A);assert.equal(macFor('edge-1','Cu1').slice(0,8),mb.slice(0,8),'a model swapped in place re-registers the OUI');
 buildCtx(A);assert.equal(buildCtx(A).ifs.get('edge-1')?.[0]?.mac?.slice(0,8)??mb.slice(0,8),mb.slice(0,8));});

const finish=(run:MissionRun)=>{let n=0;while(!missionDone(run)&&n<1500){const st=milestoneState(run,run.current,{tick:false});if(st.done)for(const c of st.checks)assert.ok(c.ok,`${st.title}: ${c.label} — ${c.detail}`);const r=doThisStep(run);assert.ok(r.did||r.advanced,`stuck at ${st.title}`);run=r.run;n++;}return run;};
test('full-build variants back to back in one process (Arista, then Juniper, then Cisco) each finish with every checkpoint green',()=>{
 for(const vendor of ['arista','juniper','cisco'] as const)assert.ok(missionDone(finish(startMission('full-network',0,{vendor} as Any))),vendor);});
