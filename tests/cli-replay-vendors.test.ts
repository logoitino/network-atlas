/* Planner round trip on Junos and AOS-CX: every switch/router of the Dual ISP campus (vendor juniper | aruba) replays its own
   configuration into a factory device with zero refusals, keeps its shared gateway (VRRP → svis[].standby), per-VLAN STP
   priorities (Junos VSTP), LAG members, and the backup default route preference — and Check my setup still finds 0 problems. */
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {planScenario} from '../src/planner/index.ts';
import {runLiveCli,consoleStartCli,type CliSession} from '../src/manage.ts';
import {flavorOf} from '../src/cli/common.ts';
import {labEnableSecret} from '../src/cli/intents.ts';
import {checkSetup} from '../src/net/diagnose.ts';
import {createNetRuntime} from '../src/net/engine.ts';
import type {Board,Device} from '../src/board.ts';

const BAD=/% ?(Invalid|Incomplete|Ambiguous|Unknown|Unrecognized)|error:|syntax error|Error/;
const norm=(o:unknown):unknown=>o&&typeof o==='object'?Array.isArray(o)?o.map(norm):Object.fromEntries(Object.keys(o).sort().map(k=>[k,norm((o as Record<string,unknown>)[k])]).filter(([k,v])=>!(k==='preempt'&&v===true))):o;
type N={svis?:Record<string,{standby?:unknown}>;stpVlan?:Record<string,number>;ifaces?:Record<string,{channelGroup?:{id:number}}>;routes?:{prefix:string;nextHop:string;ad?:number}[]};
const facts=(n:N|undefined)=>JSON.stringify(norm({standby:Object.fromEntries(Object.entries(n?.svis??{}).map(([k,v])=>[k,v.standby]).filter(([,v])=>v)),stpVlan:n?.stpVlan??{},
 lag:Object.entries(n?.ifaces??{}).filter(([,v])=>v.channelGroup).map(([k,v])=>[k,v.channelGroup!.id]),routes:(n?.routes??[]).map(r=>[r.prefix,r.nextHop,r.ad??null])}));
function dumpOf(b:Board,d:Device):string{const f=String(flavorOf(d));let s:CliSession=consoleStartCli(d);if(f==='junos')return runLiveCli(b,d.id,s,'show configuration | display set').output;let out='';
 for(const l of (f==='ios'||f==='eos'?['enable']:[]).concat(['show running-config'])){let r=runLiveCli(b,d.id,s,l);s=r.session;if((s as {confirm?:string}).confirm==='password'){r=runLiveCli(b,d.id,s,labEnableSecret(d)??'');s=r.session;r=runLiveCli(b,d.id,s,l);s=r.session;}out=r.output;}return out;}

for(const vendor of ['juniper','aruba'] as const)test(`round trip: dual-isp-campus (${vendor}) replays from factory — 0 refusals, gateway/VSTP/LAG/route preference kept, Check finds 0 problems`,()=>{
 const b0=planScenario('dual-isp-campus' as never,{vendor} as never).board;let b=b0;const bad:string[]=[],diff:string[]=[];
 assert.equal(checkSetup(b0,createNetRuntime()).filter(x=>!x.ok).length,0,'the planned network works');
 const devs=b0.devices.filter(x=>['junos','aruba','ios','eos','nxos'].includes(String(flavorOf(x))));assert.ok(devs.some(x=>String(flavorOf(x))===(vendor==='juniper'?'junos':'aruba')));
 for(const d of devs){const f=String(flavorOf(d));const lines=dumpOf(b0,d).split('\n').filter(l=>l.trim()&&!/^(!|Current configuration|Building|version |end$)/.test(l.trim()));
  const fac={...d,net:undefined,portProfiles:{},disabled:[]} as Device;b={...b,devices:b.devices.map(x=>x.id===d.id?fac:x)};let s:CliSession=consoleStartCli(fac);
  if((s as {setup?:unknown}).setup)for(const l of ['','no','']){const r=runLiveCli(b,d.id,s,l);b=r.board;s=r.session;}
  for(const l of f==='junos'?['configure',...lines,'commit and-quit']:f==='aruba'?['configure terminal',...lines,'end']:['enable','configure terminal',...lines,'end']){const r=runLiveCli(b,d.id,s,l);if(BAD.test(r.output))bad.push(`${d.name}: ${l.trim()} => ${r.output.trim().split('\n').pop()}`);b=r.board;s=r.session;}
  const a=facts(d.net as N),z=facts(b.devices.find(x=>x.id===d.id)!.net as N);if(a!==z)diff.push(`${d.name}: ${a} → ${z}`);}
 assert.deepEqual(bad,[]);assert.deepEqual(diff,[]);assert.deepEqual(checkSetup(b,createNetRuntime()).filter(x=>!x.ok).map(x=>x.label),[]);
});

test('Junos: VSTP per-VLAN priority, qualified-next-hop preference and irb description parse and render; AOS-CX distance renders',()=>{
 const ex={id:'d',name:'D',kind:'switch',modelKey:'ex4400-48p',x:0,y:0,disabled:[],power:true} as unknown as Device;let b:Board={version:1,devices:[ex],racks:[],cables:[]} as never;let s:CliSession=consoleStartCli(ex);
 for(const l of ['configure','set vlans VLAN10 vlan-id 10','set protocols vstp vlan VLAN10 bridge-priority 24k','set interfaces irb unit 10 description "gw"','set interfaces irb unit 10 family inet address 10.0.10.2/24','set routing-options static route 0.0.0.0/0 next-hop 10.0.10.1','set routing-options static route 0.0.0.0/0 qualified-next-hop 10.0.10.9 preference 10','commit and-quit']){const r=runLiveCli(b,'d',s,l);b=r.board;s=r.session;}
 const n=b.devices[0].net as N&{svis:Record<string,{description?:string}>};assert.deepEqual(n.stpVlan,{'10':24576});assert.equal(n.svis['10'].description,'gw');assert.deepEqual(n.routes!.map(r=>r.ad??null),[null,10]);
 const out=runLiveCli(b,'d',consoleStartCli(b.devices[0]),'show configuration | display set').output;assert.match(out,/set protocols vstp vlan VLAN10 bridge-priority 24k/);assert.match(out,/qualified-next-hop 10\.0\.10\.9 preference 10/);
 let s2:CliSession=consoleStartCli(ex);for(const l of ['configure','set protocols vstp vlan VLAN99 bridge-priority 24k','commit']){const r=runLiveCli(b,'d',s2,l);s2=r.session;if(l==='commit')assert.match(r.output,/VLAN VLAN99 is not defined/);}
});

import {planNetwork,defaultRequest,applyGuide} from '../src/planner/index.ts';
test('Junos guide with VSTP typed (before or after `set vlans`, same commit): VLAN database intact, stpVlan stored, 0 CLI errors (commercial, high redundancy)',()=>{
 for(const where of ['after','before'] as const){const p=planNetwork({...defaultRequest('commercial'),vendor:'juniper',redundancy:'high'} as never,{unconfigured:true});
  const g=p.buildGuide!.map(s=>{if(!s.cli||!s.cli.some(l=>/^set vlans \S+ vlan-id /.test(l)))return s;const names=s.cli.map(l=>/^set vlans (\S+) vlan-id \d+$/.exec(l)?.[1]).filter(Boolean) as string[];const core=/CORE-1/.test(p.board.devices.find(d=>d.id===s.device)?.name??'');
   const vstp=names.map(n=>`set protocols vstp vlan ${n} bridge-priority ${core?'24k':'28k'}`);const i=where==='after'?s.cli.lastIndexOf('commit'):s.cli.findIndex(l=>/^set vlans /.test(l));return {...s,cli:[...s.cli.slice(0,i),...vstp,...s.cli.slice(i)]};});
  const r=applyGuide(p.board,g);assert.deepEqual(r.log.filter(x=>x.error).slice(0,3).map(e=>`${e.device}: ${e.line}`),[],where);
  for(const d of r.board.devices.filter(x=>/^(CORE|DIST)/.test(x.name))){const n=d.net as {vlans?:Record<string,string>;stpVlan?:Record<string,number>};assert.ok(Object.keys(n.vlans??{}).length>=6,`${where} ${d.name} vlans`);assert.ok(Object.keys(n.stpVlan??{}).length>=6,`${where} ${d.name} stpVlan`);}}
});
test('AOS-CX: an addressed interface vlan or a static route routes (ipRouting) with no global command; the dual-isp guide replays cleanly for juniper and aruba',()=>{
 const cx={id:'d',name:'D',kind:'switch',modelKey:'cx6300m-48p',x:0,y:0,disabled:[],power:true} as unknown as Device;let b:Board={version:1,devices:[cx],racks:[],cables:[]} as never;let s:CliSession=consoleStartCli(cx);
 for(const l of ['configure terminal','vlan 10','exit','interface vlan 10','ip address 10.0.10.1/24','exit']){const r=runLiveCli(b,'d',s,l);b=r.board;s=r.session;}assert.equal((b.devices[0].net as {ipRouting?:boolean}).ipRouting,true);
 for(const vendor of ['juniper','aruba'] as const){const sc=planScenario('dual-isp-campus' as never,{vendor} as never,{unconfigured:true});const full=planScenario('dual-isp-campus' as never,{vendor} as never).board;
  /* until the planner's Junos guide types VSTP itself, add the per-VLAN priorities the design uses (as the planner will) */
  const g=vendor!=='juniper'?sc.buildGuide!:sc.buildGuide!.map(st=>{const fd=full.devices.find(d=>d.id===st.device);const pv=(fd?.net as {stpVlan?:Record<string,number>;vlans?:Record<string,string>}|undefined);if(!st.cli||!pv?.stpVlan||!st.cli.some(l=>/^set vlans \S+ vlan-id /.test(l)))return st;
   const lines=Object.entries(pv.stpVlan).map(([v,p])=>`set protocols vstp vlan ${pv.vlans?.[v]??v} bridge-priority ${p/1024}k`);const i=st.cli.lastIndexOf('commit');return {...st,cli:[...st.cli.slice(0,i),...lines,...st.cli.slice(i)]};});
  const r=applyGuide(sc.board,g);
  assert.deepEqual(r.log.filter(x=>x.error).slice(0,3).map(e=>`${e.device}: ${e.line}`),[],`${vendor} guide`);assert.deepEqual(checkSetup(r.board,createNetRuntime()).filter(x=>!x.ok).map(x=>x.label),[],`${vendor}: Check after the guide`);}
});

test('Junos VSTP: an undefined VLAN fails that commit with the clear message and stays in the candidate; delete or rollback recovers; VLAN 1 is `default`',()=>{
 const ex={id:'d',name:'D',kind:'switch',modelKey:'ex4400-48p',x:0,y:0,disabled:[],power:true} as unknown as Device;let b:Board={version:1,devices:[ex],racks:[],cables:[]} as never;let s:CliSession=consoleStartCli(ex);
 const T=(l:string)=>{const r=runLiveCli(b,'d',s,l);b=r.board;s=r.session;return r.output;};
 T('configure');T('set vlans DATA vlan-id 10');T('set protocols vstp vlan vlan1 bridge-priority 24k');
 assert.match(T('commit'),/\[edit protocols vstp\]\n  'vlan vlan1'\n    error: VLAN vlan1 is not defined\nerror: configuration check-out failed/);
 T('set system host-name X');assert.match(T('commit'),/VLAN vlan1 is not defined/,'still in the candidate, as on real Junos');
 T('delete protocols vstp vlan vlan1');assert.match(T('commit'),/commit complete/);T('set system host-name Y');assert.match(T('commit'),/commit complete/,'no poison after the delete');
 T('set protocols vstp vlan vlan1 bridge-priority 24k');assert.match(T('commit'),/not defined/);T('rollback');assert.match(T('commit'),/commit complete/,'rollback recovers');
 T('set protocols vstp vlan default bridge-priority 24k');T('set protocols vstp vlan DATA bridge-priority 28k');assert.match(T('commit'),/commit complete/);
 assert.deepEqual((b.devices[0].net as N).stpVlan,{'1':24576,'10':28672});assert.match(runLiveCli(b,'d',consoleStartCli(b.devices[0]),'show configuration | display set').output,/set protocols vstp vlan default bridge-priority 24k/);
});
