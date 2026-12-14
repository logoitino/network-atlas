/* HANDOFF 6b "verify commands still rejected": a training app must never teach a verify command its own simulated CLI
   refuses on the device it names, and the command must be real for that vendor, OS and mode. Each test runs the taught
   command through that device's CLI (enterprise-kit `cli`) and fails on a parse error or a "use X instead" coach tip. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {dev,board,newRt,cli} from './enterprise-kit.ts';
import {requestFor,HOWTO_VARIANTS} from '../src/learn/howtos.ts';
import {planNetwork} from '../src/planner/index.ts';import {defaultRequest} from '../src/planner/types.ts';
import {planScenario} from '../src/planner/scenarios/build.ts';
import {SCENARIO_INFO} from '../src/planner/scenarios/index.ts';
import {buildPlan,BUILD_VERIFY} from '../src/net/build.ts';
import {commandsFor,verifyFor,familyOf} from '../src/cli/intents.ts';
import {recover} from '../src/cli/guidance.ts';
import {runLiveCli,initialCli,type CliSession} from '../src/manage.ts';
import {isHostDev} from '../src/net/topology.ts';
import type {Board} from '../src/board.ts';

const rejected=(b:Board,id:string,line:string,s?:CliSession,rt:ReturnType<typeof newRt>|null=newRt())=>{const r=cli(b,id,[line],rt??undefined,s);return r.errors.filter(e=>!/BGP not active/.test(e))[0]??(/% Tip: on \S+ use/.test(r.out)?`${id}: ${line} → tip`:undefined);};
const cfgThen=(kind:string,model:string,intent:string,p:object)=>{const b=board([dev(kind as never,'x','X1',model)]);const rt=newRt();const r=commandsFor(b.devices[0],intent,p as never);assert.equal(r.kind,'cli',`${model} ${intent}: ${JSON.stringify(r)}`);const c=cli(b,'x',(r as {lines:string[]}).lines,rt);assert.deepEqual(c.errors,[],`${model} ${intent} config`);return {...c,rt,verify:(r as {verify:string[]}).verify};};

test('6b-1/2/3: every build-plan step\'s Run (verify) command runs on its device, in every planner scenario and vendor variant',()=>{
 const bad=new Set<string>();
 for(const s of SCENARIO_INFO)for(const v of [undefined,...(HOWTO_VARIANTS[s.id]??[]).map(x=>x.vendor)]){
  const b=planScenario(s.id,requestFor(v) as never,{unconfigured:true}).board;
  const rt=null,asked=new Set<string>(); /* parse acceptance needs no engine: skipping it keeps this sweep fast */
  for(const st of buildPlan(b).steps){const d=b.devices.find(x=>x.id===st.verify.device);if(!d||isHostDev(d)||/›/.test(st.verify.command))continue; /* hosts run in their own shell; GUI paths are not typed */
   const k=d.id+'|'+st.verify.command;if(asked.has(k))continue;asked.add(k);const e=rejected(b,d.id,st.verify.command,undefined,rt);if(e)bad.add(`${s.id}/${v??'-'} ${st.id} on ${familyOf(d)} ${d.modelKey??d.reference}: ${e}`);}}
 assert.deepEqual([...bad],[]);
});

test('6b-1: the DC border cable step verifies in the border router\'s own OS (IOS here), not Junos `show interfaces terse`',()=>{
 /* a Junos DC fabric whose IOS border router (edge-rtr-1) is not cabled yet. (This used the bgp-te Arista board, which the build
    wrongly classed as a DC fabric; with workstations on it, it's a campus now: HANDOFF 8b.) */
 const dc=planNetwork({...defaultRequest('data-center'),vendor:'juniper'} as never,{unconfigured:true}).board,isSw=(id:string)=>dc.devices.find(d=>d.id===id)?.kind==='switch';
 const b={...dc,cables:dc.cables.filter(c=>!((c.a.device==='edge-rtr-1'&&isSw(c.b.device))||(c.b.device==='edge-rtr-1'&&isSw(c.a.device))))};
 const st=buildPlan(b).steps.find(x=>x.id.startsWith('build:cable:'));
 assert.ok(st,'the Junos DC board with its border router uncabled has a cable step');const d=b.devices.find(x=>x.id===st!.verify.device)!;
 assert.equal(familyOf(d),'ios-rt');assert.equal(st!.verify.command,'show ip interface brief');assert.equal(rejected(b,d.id,st!.verify.command),undefined);
});

test('6b-2: VERIFY.bgp names each firewall OS\'s own command (PAN-OS legacy routing engine, FortiOS), and both CLIs run it',()=>{
 assert.equal(BUILD_VERIFY.bgp.panos,'show routing protocol bgp summary','PAN-OS models the legacy engine (firewall.ts), not ARE `show advanced-routing`');
 assert.equal(BUILD_VERIFY.bgp.fortios,'get router info bgp summary');
 for(const [m,c] of [['pa-3220',BUILD_VERIFY.bgp.panos!],['fortigate-100f',BUILD_VERIFY.bgp.fortios!]] as const)assert.equal(rejected(board([dev('firewall','x','X1',m)]),'x',c),undefined,m);
 // FortiOS BGP end to end: the intent's lines configure it, and the verify shows the peer
 const c=cfgThen('firewall','fortigate-100f','bgp',{asn:65001,routerId:'1.1.1.1',neighbors:[{ip:'10.0.0.2',asn:65002}],network:'10.0.0.0',mask:'255.255.255.0'});
 const bg=c.b.devices[0].net?.bgp;assert.equal(bg?.asn,65001);assert.deepEqual(bg?.neighbors.map(n=>[n.ip,n.remoteAs]),[['10.0.0.2',65002]]);
 assert.deepEqual(c.verify,['get router info bgp summary']);const o=cli(c.b,'x',c.verify,c.rt,c.s);assert.deepEqual(o.errors,[]);assert.match(o.out,/local AS number 65001[\s\S]*10\.0\.0\.2\s+4\s+65002/);
 // a FortiOS peer is named by its address
 const bad=cli(board([dev('firewall','x','X1','fortigate-100f')]),'x',['config router bgp','set as 65001','config neighbor','edit PEER1'],newRt());assert.match(bad.out,/value parse error before 'PEER1'/);
 // recover(): a learner typing the IOS command on a FortiGate is now offered the FortiOS one, which runs
 const fg=board([dev('firewall','x','X1','fortigate-100f')]);const typed='show ip bgp summary';const r=recover(fg.devices[0],initialCli,typed,runLiveCli(fg,'x',initialCli,typed,newRt()).output,fg);
 assert.deepEqual(r?.equivalent?.line,['get router info bgp summary']);
});

test('6b-3: an MX204 edge is not taught SRX `security nat` (the Junos CLI refuses it on MX); its NAT step verify runs',()=>{
 const b=planScenario('full-build',requestFor('juniper') as never,{unconfigured:true}).board;const st=buildPlan(b).steps.find(x=>x.id.startsWith('build:nat:'))!;
 const d=b.devices.find(x=>x.id===st.device)!;assert.equal(d.modelKey,'mx204');
 for(const L of st.cli)assert.deepEqual(cli(b,L.device,L.lines,newRt()).errors,[],'every NAT line runs');
 assert.ok(!st.cli.some(L=>L.lines.some(l=>/security nat/.test(l))),'no SRX security nat on an MX');assert.notEqual(st.verify.command,'show security nat source summary');
 assert.equal(rejected(b,d.id,st.verify.command),undefined);assert.match(st.why,/MX/);
});

test('6b-4: the Junos RADIUS-server verify is a real Junos command the Junos CLI runs after the intent',()=>{
 const c=cfgThen('switch','ex4300-48p','radius-server',{ip:'10.0.99.20',key:'Lab-Radius1'});
 assert.ok(!c.verify.includes('show network-access aaa statistics radius'));assert.ok(c.verify.length>0);
 for(const v of c.verify){const o=cli(c.b,'x',[v],c.rt,c.s);assert.deepEqual(o.errors,[],v);}
 assert.match(cli(c.b,'x',['show network-access aaa statistics authentication'],c.rt,c.s).out,/Accepts:\s+\d+[\s\S]*Rejects:\s+\d+/);
});

test('6b-5: the IOS DHCP-relay verify reads the interface the helper was put on (a router\'s routed port, an L3 switch port, an SVI)',()=>{
 for(const [k,m,p,ifn] of [['router','c8300-2n2s-4t2x',{port:'GigabitEthernet0/0/1',helper:'10.0.0.5'},'Gi0/0/1'],['switch','c9300-48p',{port:'GigabitEthernet1/0/1',helper:'10.0.0.5'},'Gi1/0/1'],['switch','c9300-48p',{vlan:20,helper:'10.0.0.5'},'Vlan20'],['switch','c9300-48p',{port:'Vlan30',helper:'10.0.0.5'},'Vlan30']] as const){
  const c=cfgThen(k,m,'dhcp-relay',p);assert.deepEqual(c.verify,[`show running-config interface ${ifn}`],`${m} ${JSON.stringify(p)}`);assert.deepEqual(verifyFor(c.b.devices[0],'dhcp-relay',p),c.verify);
  const o=cli(c.b,'x',c.verify,c.rt,c.s);assert.deepEqual(o.errors,[],c.verify[0]);assert.match(o.out,/ip helper-address 10\.0\.0\.5/,`${m}: the verify shows the helper`);}
});

test('6b-6: after a breakout (EOS `speed forced 25gfull` per lane, NX-OS `map 25g-4x`, Junos channel-speed) the verify lists the lanes and runs',()=>{
 for(const [m,lane] of [['arista-7050cx3-32s',/Et1\/4\s/],['arista-7368x4',/Et1\/1\/4\s/],['nexus-9336c-fx2',/Eth1\/1\/4\s/],['qfx5120-48y',/xe-0\/0\/48:3\s/]] as const){
  const c=cfgThen('switch',m,'interface-breakout',{legs:4,speed:'25g'});assert.ok(c.verify.length>0,m);
  for(const v of c.verify){const o=cli(c.b,'x',[v],c.rt,c.s);assert.deepEqual(o.errors,[],`${m}: ${v}`);assert.match(o.out,lane,`${m}: ${v} shows lane 4`);}}
});

test('6b-7: "<vendor> calls it: commit" in operational mode includes `configure` (PAN-OS and Junos commit only in configuration mode)',()=>{
 for(const [k,m] of [['firewall','pa-3220'],['switch','ex4300-48p']] as const){const b=board([dev(k,'x','X1',m)]);const rt=newRt();
  for(const typed of ['write memory','copy running-config startup-config']){const o=runLiveCli(b,'x',initialCli,typed,rt);const r=recover(b.devices[0],initialCli,typed,o.output,b);const L=r?.equivalent?.line??[];
   assert.ok(L.includes('commit'),`${m} ${typed}: ${JSON.stringify(r)}`);assert.equal(L[0],'configure',`${m} ${typed}: commit needs configuration mode first`);
   assert.deepEqual(cli(b,'x',L,rt).errors,[],`${m}: the suggested lines run in order`);}
  // already in configuration mode: just `commit`
  const s=runLiveCli(b,'x',initialCli,'configure',rt).session;const o=runLiveCli(b,'x',s,'write memory',rt);const r=recover(b.devices[0],s,'write memory',o.output,b);assert.deepEqual(r?.equivalent?.line,['commit'],m);}
});
