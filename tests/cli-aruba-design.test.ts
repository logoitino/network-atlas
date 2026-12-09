/* AOS-CX: typed configuration reproduces the planner design (STP root per VLAN, first-hop redundancy, LAGs, routing). */
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {planNetwork} from '../src/planner/index.ts';
import {defaultRequest} from '../src/planner/types.ts';
import {factoryReset} from '../src/planner/guide.ts';
import {runLiveCli,consoleStartCli} from '../src/manage.ts';
import {runningConfig} from '../src/cli/ios.ts';
import {flavorOf} from '../src/cli/common.ts';
import {dev,board,cli,newRt} from './enterprise-kit.ts';
import type {Device} from '../src/board.ts';

const key=(x:Device)=>{const n=x.net??{};return {stp:n.stp?.priority??null,stpVlan:n.stpVlan??{},
 svis:Object.fromEntries(Object.entries(n.svis??{}).map(([k,v])=>[k,{ip:v.ip,fhrp:Object.values(v.standby??{}).map(g=>`${g.ip}/${g.priority??100}/${g.preempt!==false}`).sort()}])),
 pp:Object.fromEntries(Object.entries(x.portProfiles??{}).sort()),lag:Object.fromEntries(Object.entries(n.ifaces??{}).filter(([,c])=>c.channelGroup).map(([p,c])=>[p,c.channelGroup!.id])),
 ifs:Object.fromEntries(Object.entries(n.ifaces??{}).filter(([,c])=>c.ip).map(([p,c])=>[p,c.ip])),routes:(n.routes??[]).map(r=>`${r.prefix}/${r.mask}>${r.nextHop}`).sort(),routing:Boolean(n.ipRouting)||Object.values(n.svis??{}).some(x=>x.ip)||(n.routes??[]).length>0};}; /* AOS-CX routes whenever an interface vlan is addressed or a static route exists — no global `ip routing` */

test('AOS-CX: every planner Aruba device rebuilt by typing its guide matches the design (STP priorities, VRRP gateway priority/preempt, LAGs, routes)',()=>{
 let n=0;for(const t of ['small-business','commercial','enterprise','data-center'] as const){const p=planNetwork({...defaultRequest(t),vendor:'aruba'} as never);
  for(const d of p.board.devices.filter(x=>flavorOf(x)==='aruba')){n++;let b=factoryReset(p.board);let s=consoleStartCli(b.devices.find(x=>x.id===d.id)!);
   for(const st of p.buildGuide!.filter(x=>x.device===d.id))for(const line of st.cli??[]){const r=runLiveCli(b,d.id,s,line);assert.doesNotMatch(r.output,/Invalid input|Incomplete/,`${t} ${d.name}: ${line}`);b=r.board;s=r.session;}
   assert.deepEqual(key(b.devices.find(x=>x.id===d.id)!),key(d),`${t} ${d.name}`);}}
 assert.ok(n>30,`checked ${n} Aruba devices`);
});

test('AOS-CX first-hop redundancy: VRRP needs router vrrp enable + no shutdown and keeps priority/preempt; active-gateway with VSX (active-active, A097); running-config round-trips',()=>{
 const rt=newRt();let b=board([dev('switch','x','CX1','cx-8325-jl625a'),dev('switch','y','CX2','cx-8325-jl625a')]);
 let r=cli(b,'x',['configure terminal','vlan 10','interface vlan 10','ip address 10.0.10.2/24','vrrp 10 address-family ipv4','address 10.0.10.1 primary','priority 120','no shutdown','exit','exit'],rt);b=r.b;
 assert.equal(b.devices[0].net?.svis?.['10']?.standby,undefined,'no VRRP without router vrrp enable');
 r=cli(b,'x',['configure terminal','router vrrp enable'],rt);b=r.b;assert.deepEqual(b.devices[0].net?.svis?.['10']?.standby?.['10'],{ip:'10.0.10.1',priority:120,preempt:true,proto:'vrrp'});
 const run=runningConfig(b.devices[0]);assert.match(run,/^router vrrp enable$/m);assert.match(run,/^interface vlan 10\n    ip address 10\.0\.10\.2\/24\n    vrrp 10 address-family ipv4\n        address 10\.0\.10\.1 primary\n        priority 120\n        no shutdown$/m);
 r=cli(b,'x',['configure terminal','interface vlan 10','vrrp 10 address-family ipv4','priority 300'],rt);assert.match(r.out,/Valid range is 1-254/);
 // VSX pair with active-gateway: both answer (active-active)
 for(const [id,role,ip] of [['x','primary','10.0.20.2'],['y','secondary','10.0.20.3']] as const)b=cli(b,id,['configure terminal','vsx','inter-switch-link lag 256',`role ${role}`,'keepalive peer 192.168.0.2 source 192.168.0.1','exit','vlan 20','interface vlan 20',`ip address ${ip}/24`,'active-gateway ip mac 12:00:00:00:01:00','active-gateway ip 10.0.20.1','exit'],rt).b;
 /* AUDIT A097: active-gateway is active-active on both VSX peers — no priority / preempt (modelled like VARP) */
 for(const i of [0,1])assert.deepEqual(b.devices[i].net?.svis?.['20']?.standby?.ag,{ip:'10.0.20.1',proto:'varp',mac:'12:00:00:00:01:00'});
 const r2=runningConfig(b.devices[1]);assert.match(r2,/^vsx\n    inter-switch-link lag 256\n    role secondary\n    keepalive peer 192\.168\.0\.2 source 192\.168\.0\.1/m);assert.match(r2,/^    active-gateway ip mac 12:00:00:00:01:00\n    active-gateway ip 10\.0\.20\.1$/m);
 // typed running-config reproduces the device
 let c=board([dev('switch','x','CX1','cx-8325-jl625a')]);let s=consoleStartCli(c.devices[0]);for(const l of ['configure terminal',...runningConfig(b.devices[0]).split('\n').filter(l=>l&&!/^(Current|!|end)/.test(l)),'end']){const rr=runLiveCli(c,'x',s,l);c=rr.board;s=rr.session;}
 assert.deepEqual(c.devices[0].net?.svis?.['10']?.standby,b.devices[0].net?.svis?.['10']?.standby);assert.deepEqual(c.devices[0].net?.svis?.['20']?.standby,b.devices[0].net?.svis?.['20']?.standby);
});
