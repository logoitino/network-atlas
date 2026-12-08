/* Failure-lab commands must be real AND runnable here: every `detect` command parses in that vendor's lab CLI. Commands real gear
   has but the lab does not simulate yet live in `realGear` (shown as "on real gear"); when the CLI learns one, move it back. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {FAULT_CATALOG,detectFor} from '../src/net/faults.ts';
import {runLiveCli,initialCli} from '../src/manage.ts';
import {runHostCommand} from '../src/hostShell.ts';
import {createNetRuntime} from '../src/net/engine.ts';
import {board,dev,host,wire} from '../src/exercises/kit.ts';

const b=board([dev('ios','switch','SW1',100,100,{modelKey:'c9300-48p',net:{setupDone:true}}),dev('nx','switch','NX1',300,100,{modelKey:'nexus-9336c-fx2',net:{setupDone:true}}),
 dev('jn','switch','EX1',500,100,{modelKey:'ex4300-48p',net:{setupDone:true}}),dev('eos','switch','AR1',700,100,{modelKey:'arista-7050cx3-32s',net:{setupDone:true}}),
 dev('ar','switch','CX1',900,100,{modelKey:'cx6300m-48p',net:{setupDone:true}}),dev('ap','ap','AP1',1050,100,{modelKey:'cw9166i'}),dev('fg','firewall','FG1',100,250,{modelKey:'fortigate-100f',net:{setupDone:true}}),dev('pa','firewall','PA1',300,250,{modelKey:'pa-3220',net:{setupDone:true}}),
 host('pc','PC1',100,400,'10.0.0.11','255.255.255.0','10.0.0.1'),dev('srv','server','SRV1',300,400,{modelKey:'r760',net:{host:{mode:'static',ip:'10.0.0.21',mask:'255.255.255.0'}}})],[wire('c1','pc','Cu1','ios','Cu1','cat6-ethernet')]);
const DEV:Record<string,string>={ios:'ios',nxos:'nx',junos:'jn',eos:'eos',aruba:'ar',fortios:'fg',panos:'pa',linux:'srv',windows:'pc'};
const IF:Record<string,string>={ios:'GigabitEthernet1/0/1',nxos:'Ethernet1/1',junos:'ge-0/0/0',eos:'Ethernet1',aruba:'1/1/1',fortios:'port1',panos:'ethernet1/1',linux:'eno1',windows:'Ethernet'};
const REJECT=/% ?(Invalid|Incomplete|Ambiguous|Unknown|Unrecognized)|not found|not recognized|unknown command|syntax error|command parse error|Unknown action|error:(?! None)/i; /* Junos `BPDU Error: None` is an interface field */
const rt=createNetRuntime();
const run=(v:string,c0:string)=>{const c=c0.replace(/\s*\([^)]*\)\s*$/,'').replace(/<if>|<nic>/g,IF[v]).replace(/<dst>|<ip>|<src>/g,'10.0.0.21').replace(/<[^>]+>/g,'1');const d=v==='ios'&&/^show (dot11|ap )/.test(c)?'ap':DEV[v];
 return v==='linux'||v==='windows'?runHostCommand(b,rt,d,c).output:runLiveCli(b,d,initialCli,c,rt).output;};

test('every Failure-lab detect command runs in that vendor\'s lab CLI',()=>{
 const bad:string[]=[];
 for(const e of FAULT_CATALOG)for(const [v,cmds] of Object.entries(e.detect))for(const c of cmds??[]){if(!DEV[v]){bad.push(`${e.cause}: no lab device for ${v}`);continue;}const out=run(v,c);if(REJECT.test(out))bad.push(`${e.cause} [${v}] "${c}" → ${out.split('\n').find(x=>REJECT.test(x))?.trim().slice(0,80)}`);}
 assert.deepEqual(bad,[]);
});
test('detectFor never shows another vendor\'s commands on a platform that has only real-gear commands, and uses the CLI port name',()=>{
 const sw=b.devices.find(d=>d.id==='jn')!;const r=detectFor(b,{cause:'mtu-blackhole',target:{device:sw.id,port:'Cu1'}});
 assert.equal(r.vendor,'junos');assert.ok(!r.commands.some(c=>/df-bit/.test(c)),'no IOS ping syntax on a Junos box');assert.ok(r.commands.length>0,'something runnable');
 const i=detectFor(b,{cause:'dirty-connector',target:{device:'ios',port:'Cu1'}});assert.ok(i.commands.every(c=>!/Cu1/.test(c)));assert.ok(i.commands.some(c=>/\bGi(gabitEthernet)?1\/0\/1\b/.test(c)));
 const s=detectFor(b,{cause:'rogue-dhcp',target:{device:'ios',port:'Cu1'}});assert.ok(s.realGear.some(c=>/snooping/.test(c))||s.commands.some(c=>/snooping/.test(c)),'snooping is listed (real gear until the CLI has it)');
});
test('realGear commands the lab CLI now runs (move them back into detect)',(t)=>{
 const now:string[]=[];for(const e of FAULT_CATALOG)for(const [v,cmds] of Object.entries(e.realGear??{}))for(const c of cmds??[])if(DEV[v]&&!REJECT.test(run(v,c)))now.push(`${e.cause} [${v}] ${c}`);
 if(now.length)t.diagnostic(`runnable now: ${now.join(' | ')}`);
 assert.ok(true);
});
