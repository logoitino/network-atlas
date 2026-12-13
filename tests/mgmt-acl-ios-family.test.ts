/* Management logins on NX-OS and EOS (docs/PLAN-open-items-12-13.md): NX-OS `line vty` › `access-class X in` and EOS `management ssh` ›
   `ip access-group X in` store NetConfig.mgmtAcl (the engine reads `vty.acl ?? mgmtAcl`); IOS `line vty 0 4` keeps storing `vty.acl`. */
import {test} from 'node:test';import assert from 'node:assert/strict';
import {blank,type Board,type Device} from '../src/board.ts';import {planNetwork} from '../src/planner/index.ts';import {defaultRequest} from '../src/planner/types.ts';import {runLiveCli,consoleStartCli} from '../src/manage.ts';import {flavorOf} from '../src/cli/common.ts';
import {evalAcl} from '../src/net/features.ts';
const pick=(t:string,v:string,f:string)=>planNetwork({...defaultRequest(t as never),vendor:v} as never,{unconfigured:true}).board.devices.find(d=>flavorOf(d)===f&&['switch','router'].includes(d.kind))!;
function typeInto(d0:Device,lines:string[]){let b:Board={...blank(),devices:[structuredClone(d0)]};let s:any=consoleStartCli(b.devices[0]);if(s.setup){const r=runLiveCli(b,d0.id,s,'no');b=r.board;s=r.session;}const out:string[]=[];for(const l of lines){const r=runLiveCli(b,d0.id,s,l);b=r.board;s=r.session;out.push(r.output);}return {d:b.devices[0],out};}
const BAD=/% Invalid|% Incomplete|Unknown|syntax error|not supported/i;
const clean=(out:string[])=>{for(const [i,o] of out.entries())assert.doesNotMatch(o,BAD,`line ${i}: ${o}`);};
const ssh=(src:string)=>({src,dst:'10.1.99.1',proto:'tcp' as const,dport:22});
const net=(d:Device)=>d.net as any;

test('NX-OS: line vty › access-class stores mgmtAcl, prints in running-config, and no access-class clears it',()=>{
 const d0=pick('data-center','cisco','nxos');assert.ok(d0,'an NX-OS switch');
 const {d,out}=typeInto(d0,['configure terminal','ip access-list MGMT-SSH','10 permit ip 10.1.99.0/24 any','exit','line vty','access-class MGMT-SSH in','exit','end','show running-config']);
 clean(out);assert.equal(net(d).mgmtAcl,'MGMT-SSH');assert.equal(net(d).vty?.acl,undefined,'NX-OS uses mgmtAcl, not the IOS vty.acl');
 const run=out.at(-1)!.split('\n');const i=run.indexOf('line vty');assert.ok(i>=0,run.join('\n'));assert.equal(run[i+1],'  access-class MGMT-SSH in');
 const acl=net(d).acls?.['MGMT-SSH'];assert.ok(acl,'the ACL is stored');assert.equal(evalAcl(acl,ssh('10.1.99.7')).permit,true);assert.equal(evalAcl(acl,ssh('10.1.10.5')).permit,false);
 const r2=typeInto(d,['configure terminal','line vty','no access-class MGMT-SSH in','end','show running-config']);clean(r2.out);
 assert.equal(net(r2.d).mgmtAcl,undefined);assert.ok(!r2.out.at(-1)!.includes('access-class'));});

test('EOS: management ssh › ip access-group stores mgmtAcl, prints in running-config, and the no form clears it',()=>{
 const d0=pick('commercial','arista','eos');assert.ok(d0,'an EOS switch');
 const {d,out}=typeInto(d0,['enable','configure terminal','ip access-list standard MGMT-SSH','10 permit 10.1.99.0/24','20 permit host 10.1.10.25','exit','management ssh','ip access-group MGMT-SSH in','exit','end','show running-config']);
 clean(out);assert.equal(net(d).mgmtAcl,'MGMT-SSH');
 const run=out.at(-1)!.split('\n');const i=run.indexOf('management ssh');assert.ok(i>=0,run.join('\n'));assert.equal(run[i+1],'   ip access-group MGMT-SSH in');
 const acl=net(d).acls?.['MGMT-SSH'];assert.ok(acl,'the ACL is stored');
 assert.equal(evalAcl(acl,ssh('10.1.99.200')).permit,true);assert.equal(evalAcl(acl,ssh('10.1.10.5')).permit,false);assert.equal(evalAcl(acl,ssh('10.1.10.25')).permit,true,'permit host 10.1.10.25 (the engine teaching line)');
 const r2=typeInto(d,['enable','configure terminal','management ssh','no ip access-group MGMT-SSH in','end','show running-config']);clean(r2.out);
 assert.equal(net(r2.d).mgmtAcl,undefined);assert.ok(!r2.out.at(-1)!.includes('ip access-group MGMT-SSH'));});

test('IOS: line vty 0 4 › access-class still stores vty.acl (not mgmtAcl)',()=>{
 const d0=pick('commercial','cisco','ios');assert.ok(d0,'an IOS device');
 const {d,out}=typeInto(d0,['enable','configure terminal','ip access-list standard MGMT-SSH','permit 10.1.99.0 0.0.0.255','exit','line vty 0 4','access-class MGMT-SSH in','end']);
 clean(out);assert.equal(net(d).vty?.acl,'MGMT-SSH');assert.equal(net(d).mgmtAcl,undefined);
 const r2=typeInto(d,['enable','configure terminal','line vty']);assert.match(r2.out.at(-1)!,/% Incomplete command\./,'IOS `line vty` still needs its line numbers');});
