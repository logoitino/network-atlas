/* v33 polish, section E: advice that follows what the learner configured, consistent path numbers, honest context. */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {campusPreset} from '../src/presets.ts';
import {withRackPower} from '../src/labs.ts';
import {nextBestActions} from '../src/net/advisor.ts';
import {pathReport} from '../src/path/endToEnd.ts';
import {capacityReport} from '../src/capacity.ts';
import {injectFault,faultTargets,faultsOffPath} from '../src/net/faults.ts';
import {isRouterDev} from '../src/net/topology.ts';
import type {Board,Device} from '../src/board.ts';

const campus=()=>withRackPower(campusPreset());
const set=(b:Board,name:string,f:(d:Device)=>Device):Board=>({...b,devices:b.devices.map(d=>d.name===name?f(d):d)});

test('E2: voice/data roles follow the VLAN names and the current access VLAN (learner named VLAN 30 VOICE)',()=>{
 let b=campus();b=set(b,'access-1',d=>({...d,net:{...(d.net??{}),vlans:{'30':'VOICE'}} as Device['net'],portProfiles:{...d.portProfiles,Cu1:{mode:'access',vlan:30},Cu2:{mode:'access',vlan:30}}}));
 const phone=b.devices.find(d=>d.kind==='phone')!;const a=nextBestActions(b,{limit:40}).find(x=>x.id.startsWith('l2:voice-vlan:')&&x.title.includes(phone.name));
 assert.ok(a,'voice advice for the phone');assert.match(a!.title,/Voice VLAN 20, data VLAN 10/);
 assert.match(a!.why??'',/named VOICE here, but core-1 uses VLAN 30 for wireless/);assert.doesNotMatch(a!.why??'',/stays in VLAN 30/);
 assert.ok(a!.cli?.[0].lines.includes(' switchport access vlan 10')&&a!.cli?.[0].lines.includes(' switchport voice vlan 20'));
 const after=a!.apply!(b);assert.ok(!nextBestActions(after,{limit:40}).some(x=>x.id===a!.id),'re-checked after the change: advice gone');});

test('E3: a lossless path has no Mathis "limit"; RTT stays in one unit scale',()=>{
 const b=campus();const pc=b.devices.find(d=>d.kind==='workstation')!;const r=pathReport(b,pc.id,'internet');
 assert.ok(r.performance,'performance model');assert.ok(!r.performance!.limiters.some(l=>/Mathis/.test(l.factor)),'no Mathis row at 0 % loss');
 assert.ok(!r.performance!.tcp.notes.some(n=>/^Mathis models/.test(n)));assert.notEqual(r.performance!.tcp.limitedBy,'packet loss (Mathis)');});

test('E4: faults elsewhere on the board are counted beside a path verdict',()=>{
 const b=campus();const fibre=faultTargets(b,'dirty-connector')[0].t;const fb=injectFault(b,'dirty-connector',fibre);const cab=fb.cables.find(c=>c.id===fibre.cable)!;
 assert.equal(faultsOffPath(fb,[cab.a.device,cab.b.device],[cab.id]),0,'fault on the path');
 assert.equal(faultsOffPath(fb,[b.devices.find(d=>d.kind==='workstation')!.id],[]),1,'fault elsewhere');});

test('E5: "L3 configuration but not routing" offers ip routing with its CLI, and applying it clears the warning',()=>{
 let b=campus();b=set(b,'access-1',d=>({...d,net:{...(d.net??{}),ipRouting:false,ospf:{processId:1,networks:[]}} as Device['net']}));
 const l=capacityReport(b).limits.find(x=>/has L3 configuration but is not routing/.test(x.title));assert.ok(l?.action,'action offered');
 assert.deepEqual(l!.action!.cli,['configure terminal','ip routing','end']);const nb=l!.action!.apply(b);
 assert.ok(isRouterDev(nb.devices.find(d=>d.name==='access-1')!));assert.ok(!capacityReport(nb).limits.some(x=>x.title===l!.title));});
