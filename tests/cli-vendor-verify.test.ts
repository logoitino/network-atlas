/* cli-vendors (CONTRADICTIONS-2026-12-10): every command the app tells the learner to type for vendor X — how-to drills,
   the Junos coach tip, intent verify lines, recover() "X calls it:", the planner's Run button, commissioning PSU checks —
   must be real for X AND accepted by X's own simulated CLI, on the very device the text names. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {dev,board,newRt,cli} from './enterprise-kit.ts';
import {buildHowTo,HOWTO_VARIANTS,requestFor} from '../src/learn/howtos.ts';
import {planScenario} from '../src/planner/scenarios/build.ts';
import {commandsFor,familyOf} from '../src/cli/intents.ts';
import {recover} from '../src/cli/guidance.ts';
import {runLiveCli,initialCli,type CliSession} from '../src/manage.ts';
import {BUILD_VERIFY} from '../src/net/build.ts';
import {commissioningSteps} from '../src/planner/commission.ts';
import {quickCommands} from '../src/ui/quickCommands.ts';
import type {Board} from '../src/board.ts';

/* a parse failure, or a coach tip pointing elsewhere; "% BGP not active" on an unconfigured box is the real answer, not a rejection */
const rejected=(b:Board,id:string,line:string,s?:CliSession)=>{const r=cli(b,id,[line],newRt(),s);return r.errors.filter(e=>!/BGP not active/.test(e))[0]??(/% Tip: on \S+ use/.test(r.out)?`${id}: ${line} → tip`:undefined);};

test('cli-vendors-1: every show command a how-to drill names runs on that device, in every vendor variant',()=>{
 const bad:string[]=[];
 for(const id of ['dual-isp-campus','dot1x-nac','multicast-video'] as const)for(const {vendor} of HOWTO_VARIANTS[id]!){
  const h=buildHowTo(id,'expert',{vendor});const t=planScenario(id,requestFor(vendor) as never).board;
  for(const s of h.steps.filter(x=>x.id.startsWith('drill:')))for(const u of s.do.ui??[]){
   const m=u.match(/\b(show [a-z0-9][\w .\/-]*?)(?=\s+on\s+[A-Z]|\s+—|\s+moves|\s+shows|\)|$)/);if(!m)continue;
   const who=u.match(/\bon ([A-Z][\w-]+)/)?.[1]??u.match(/^On ([^:]+):/)?.[1]??u.match(/\((\S+) is now/)?.[1];
   const name=who==='the last-hop router'?'R3':who==='the switch'?'SW-2':who;const d=t.devices.find(x=>x.name===name);
   if(!d){bad.push(`${id}/${vendor} ${s.id}: no device for "${u}"`);continue;}
   const e=rejected(t,d.id,m[1]);if(e)bad.push(`${id}/${vendor} ${s.id} on ${d.name} (${familyOf(d)}): ${e}`);}}
 assert.deepEqual(bad,[]);
});

test('cli-vendors-2: the Junos spanning-tree tip names a command the same Junos CLI runs',()=>{
 const b=board([dev('switch','x','X1','ex2300-48p')]);const rt=newRt();
 const tip=cli(b,'x',['show spanning-tree'],rt).out.match(/% Tip: on Junos use `([^`]+)`/)?.[1];assert.ok(tip,'Junos still coaches the IOS command');
 for(const c of [tip!,'show spanning-tree bridge','show spanning-tree interface'])assert.deepEqual(cli(b,'x',[c],rt).errors,[],c);
});

test('cli-vendors-3: each intent\'s verify lines run on the same vendor right after the intent is configured',()=>{
 const M:Record<string,[never,string]>={ios:['switch' as never,'c9300-48p'],nxos:['switch' as never,'nexus-93180yc-fx3'],junos:['switch' as never,'ex4300-48p'],aruba:['switch' as never,'cx6300m-48p'],fortios:['firewall' as never,'fortigate-100f'],panos:['firewall' as never,'pa-3220']};
 const ospf={area:0,routerId:'1.1.1.1',networks:['10.0.0.0/24']},bgp={asn:65001,routerId:'1.1.1.1',neighbors:[{ip:'10.0.0.2',asn:65002}]};
 const T:[string,string,object][]=[['aruba','access-port',{port:'1/1/1',vlan:10}],['aruba','bgp',bgp],['panos','ospf',ospf],['panos','bgp',bgp],['fortios','ospf',ospf],['junos','pim-sparse',{}],['nxos','pim-sparse',{}],['ios','rip',{network:'10.0.0.0'}]];
 const bad:string[]=[];
 for(const [v,i,p] of T){const [k,m]=M[v];let b=board([dev(k,'x','X1',m)]);const rt=newRt();const r=commandsFor(b.devices[0],i,p);if(r.kind!=='cli'){bad.push(`${v} ${i}: ${r.kind}`);continue;}
  const c=cli(b,'x',r.lines,rt);if(c.errors.length)bad.push(...c.errors.map(e=>`${v} ${i} config: ${e}`));for(const x of r.verify){const o=cli(c.b,'x',[x],rt,c.s);bad.push(...o.errors.map(e=>`${v} ${i}: ${e}`));}}
 // Junos VRRP needs its irb first
 {let b=board([dev('switch','x','X1','ex4300-48p')]);const rt=newRt();let c=cli(b,'x',(commandsFor(b.devices[0],'svi',{vlan:10,ip:'10.0.10.2',mask:'255.255.255.0'}) as {lines:string[]}).lines,rt);
  const r=commandsFor(c.b.devices[0],'vrrp',{vlan:10,group:10,vip:'10.0.10.1',priority:110});assert.equal(r.kind,'cli');c=cli(c.b,'x',(r as {lines:string[]}).lines,rt,c.s);
  for(const x of (r as {verify:string[]}).verify)bad.push(...cli(c.b,'x',[x],rt,c.s).errors.map(e=>`junos vrrp: ${e}`));}
 assert.deepEqual(bad,[]);
});

test('cli-vendors-4: recover()\'s "<vendor> calls it:" equivalents and the FortiOS ARP chip run on that vendor',()=>{
 const bad:string[]=[];
 for(const [k,m] of [['firewall','fortigate-100f'],['switch','cx6300m-48p']] as const){const b=board([dev(k,'x','X1',m)]);const d=b.devices[0];const rt=newRt();
  for(const typed of ['show ip bgp summary','show bgp summary','show ip ospf neighbor','show ip arp']){const o=runLiveCli(b,'x',initialCli,typed,rt);const r=recover(d,initialCli,typed,o.output,b);
   for(const eq of r?.equivalent?.line??[]){const e=rejected(b,'x',eq);if(e)bad.push(`${m}: typed "${typed}" → suggested "${eq}" → ${e}`);}
   if(r?.didYouMean){const e=rejected(b,'x',r.didYouMean);if(e)bad.push(`${m}: did-you-mean "${r.didYouMean}" → ${e}`);}}}
 const fg=board([dev('firewall','x','X1','fortigate-100f')]);for(const q of quickCommands(fg.devices[0])){const e=rejected(fg,'x',q.cmd);if(e)bad.push(`FortiOS chip ${q.label}: ${e}`);}
 // a FortiOS typo gets the runnable command back — not `get system status arp` (which itself then suggested `get system status status arp`)
 {const d=fg.devices[0];const o=runLiveCli(fg,'x',initialCli,'get sytem arp',newRt());const r=recover(d,initialCli,'get sytem arp',o.output,fg);assert.equal(r?.didYouMean,'get system arp');assert.equal(rejected(fg,'x',r!.didYouMean!),undefined);}
 assert.deepEqual(bad,[]);
});

test('cli-vendors-5: the planner\'s verify table (Next-step "Run") gives commands each vendor\'s CLI runs',()=>{
 const M:Record<string,[never,string]>={ios:['switch' as never,'c9300-48p'],nxos:['switch' as never,'nexus-93180yc-fx3'],eos:['switch' as never,'arista-720xp-48zc2'],junos:['switch' as never,'ex4300-48p'],aruba:['switch' as never,'cx6300m-48p'],fortios:['firewall' as never,'fortigate-100f'],panos:['firewall' as never,'pa-3220']};
 const bad:string[]=[];
 for(const [key,row] of Object.entries(BUILD_VERIFY)){if(key==='nat'||key==='wifi')continue; /* edge-only rows: NAT runs on the edge model (SRX for Junos), Wi-Fi on a controller */
  for(const [f,c] of Object.entries(row)){if(!M[f]||!c)continue;const [k,m]=M[f];const b=board([dev(k,'x','X1',m)]);const e=rejected(b,'x',c);if(e)bad.push(`${key}/${f}: ${e}`);}}
 assert.deepEqual(bad,[]);
 assert.equal(BUILD_VERIFY.vlan.junos,'show ethernet-switching table','same Junos check as intents.ts trunk-port');
});

test('cli-vendors-6: the PSU failover step gives each dual-PSU device its own OS\'s power command',()=>{
 const bad:string[]=[];
 for(const vendor of ['cisco','juniper','aruba','arista']){const t=planScenario('dual-isp-campus',requestFor(vendor) as never).board;const st=commissioningSteps(t,[]).late.find(s=>/pull one PSU/.test(s.title));if(!st)continue;
  for(const u of st.ui??[]){const name=u.split(':')[0];const d=t.devices.find(x=>x.name===name);const c=u.match(/"([^"]+)"/)?.[1];if(!d||!c){bad.push(`${vendor}: cannot read "${u}"`);continue;}const e=rejected(t,d.id,c);if(e)bad.push(`${vendor} ${name}: ${e}`);}}
 assert.deepEqual(bad,[]);
});

