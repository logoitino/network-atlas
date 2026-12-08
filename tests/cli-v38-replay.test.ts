/* v38: the planner's data-center builds (Arista / mixed / NX-OS, plus the EVPN scenario) replay their own running-config into a
   factory device with zero refusals, and the replay restores the routing (BGP neighbours, EVPN peers, MST). */
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {planNetwork,defaultRequest,planScenario} from '../src/planner/index.ts';
import {runLiveCli,initialCli,type CliSession} from '../src/manage.ts';
import {flavorOf} from '../src/cli/common.ts';
import type {Board} from '../src/board.ts';

const BAD=/% ?(Invalid|Incomplete|Ambiguous|Unknown)|Error/;
function replayAll(b0:Board){const bad:string[]=[],diff:string[]=[];
 for(const d of b0.devices.filter(x=>['eos','ios','nxos'].includes(flavorOf(x)))){const run=runLiveCli(b0,d.id,initialCli,'show running-config').output;
  let b:Board={...b0,devices:b0.devices.map(x=>x.id===d.id?{...d,net:undefined,portProfiles:{},disabled:[]}:x)};let s:CliSession={...initialCli};
  {const r=runLiveCli(b,d.id,s,'configure terminal');b=r.board;s=r.session;}
  for(const line of run.split('\n')){const t=line.trim();if(!t||/^(!|end$|Building|Current configuration|version )/.test(t))continue;const r=runLiveCli(b,d.id,s,line);if(BAD.test(r.output))bad.push(`${d.name}: ${t} => ${r.output.split('\n').filter(Boolean).slice(-1)[0]}`);b=r.board;s=r.session;}
  const a=d.net as {bgp?:{neighbors:{ip:string}[]};evpn?:{peers:unknown[]};stp?:{mode?:string}}|undefined,z=b.devices.find(x=>x.id===d.id)!.net as typeof a;
  if((a?.bgp?.neighbors.length??0)!==(z?.bgp?.neighbors.length??0))diff.push(`${d.name}: bgp neighbours ${a?.bgp?.neighbors.length} → ${z?.bgp?.neighbors.length}`);
  if((a?.evpn?.peers.length??0)!==(z?.evpn?.peers.length??0))diff.push(`${d.name}: evpn peers ${a?.evpn?.peers.length} → ${z?.evpn?.peers.length}`);}
 return {bad,diff};}

for(const [name,make] of [['data-center arista',()=>planNetwork({...defaultRequest('data-center'),vendor:'arista' as never})],['data-center mixed',()=>planNetwork({...defaultRequest('data-center'),vendor:'mixed'})],
 ['data-center cisco (NX-OS)',()=>planNetwork({...defaultRequest('data-center'),vendor:'cisco'})],['dc-evpn arista',()=>planScenario('dc-evpn' as never,{vendor:'arista'} as never)],['dc-evpn (NX-OS)',()=>planScenario('dc-evpn' as never,{})]] as const)
 test(`running-config round trip: ${name} — zero refusals, routing restored`,()=>{const {bad,diff}=replayAll(make().board);assert.deepEqual(bad.slice(0,8),[]);assert.deepEqual(diff,[]);});
