/* AOS-CX management ACL and SVI routed ACLs (docs/PLAN-open-items-12-13.md, "Management logins on every OS" and "VLAN 99: who may reach it"):
   `apply access-list ip X control-plane vrf default` → net.mgmtAcl (the engine refuses SSH/telnet it denies);
   `interface vlan 99` › `apply access-list ip X routed-out|routed-in` → svis['99'].aclOut|aclIn (what ifExtra reads). */
import {test} from 'node:test';import assert from 'node:assert/strict';
import {blank,type Board,type Device} from '../src/board.ts';import {planNetwork} from '../src/planner/index.ts';import {defaultRequest} from '../src/planner/types.ts';import {runLiveCli,consoleStartCli} from '../src/manage.ts';import {flavorOf} from '../src/cli/common.ts';import {evalAcl} from '../src/net/features.ts';
const pick=(t:string,v:string,f:string)=>planNetwork({...defaultRequest(t as never),vendor:v} as never,{unconfigured:true}).board.devices.find(d=>flavorOf(d)===f&&['switch','router'].includes(d.kind))!;
function typeInto(d0:Device,lines:string[]){let b:Board={...blank(),devices:[structuredClone(d0)]};let s:any=consoleStartCli(b.devices[0]);if(s.setup){const r=runLiveCli(b,d0.id,s,'no');b=r.board;s=r.session;}const out:string[]=[];for(const l of lines){const r=runLiveCli(b,d0.id,s,l);b=r.board;s=r.session;out.push(r.output);}return {d:b.devices[0],out};}
const BAD=/% Invalid|% Incomplete|Unknown|syntax error|not supported/i;
const clean=(out:string[],lines:string[])=>out.forEach((o,i)=>assert.ok(!BAD.test(o),`${lines[i]} → ${o}`));
const sw=pick('commercial','aruba','aruba');

test('AOS-CX: apply access-list ip X control-plane vrf default sets net.mgmtAcl, prints it after the ACLs, and `no` clears it',()=>{
 const L=['configure terminal','access-list ip MGMT-SSH','10 permit any 10.1.99.0/255.255.255.0 any','20 permit any 10.1.10.25 any','exit','apply access-list ip MGMT-SSH control-plane vrf default','show running-config'];
 const {d,out}=typeInto(sw,L);clean(out,L);
 assert.equal(d.net?.mgmtAcl,'MGMT-SSH');
 const rc=out.at(-1)!.split('\n');const ap=rc.indexOf('apply access-list ip MGMT-SSH control-plane vrf default');
 assert.ok(ap>0,`running-config prints the apply line:\n${out.at(-1)}`);assert.ok(ap>rc.indexOf('access-list ip MGMT-SSH'),'after the access-list block');
 const acl=d.net!.acls!['MGMT-SSH'];const pk=(src:string)=>evalAcl(acl,{src,dst:'10.1.99.2',proto:'tcp',dport:22}).permit;
 assert.ok(pk('10.1.99.20'),'the management network may log in');assert.ok(!pk('10.1.10.5'),'a user PC may not');
 assert.ok(pk('10.1.10.25'),'an address without a mask is one host');assert.ok(!pk('10.1.10.26'),'…and only that host');
 const L2=[...L.slice(0,-1),'no apply access-list ip MGMT-SSH control-plane vrf default','show running-config'];const r2=typeInto(sw,L2);clean(r2.out,L2);
 assert.equal(r2.d.net?.mgmtAcl,undefined);assert.ok(!/control-plane/.test(r2.out.at(-1)!));});

test('AOS-CX: interface vlan 99 › apply access-list ip X routed-out / routed-in store the SVI ACLs and print under the interface',()=>{
 const L=['configure terminal','access-list ip MGMT-VLAN','10 permit any 10.1.99.0/255.255.255.0 any','exit','access-list ip V99-IN','10 permit any any any','exit','vlan 99','exit','interface vlan 99','ip address 10.1.99.1/24','apply access-list ip MGMT-VLAN routed-out','apply access-list ip V99-IN routed-in','exit','show running-config'];
 const {d,out}=typeInto(sw,L);clean(out,L);
 const x=d.net!.svis!['99'] as {aclIn?:string;aclOut?:string};assert.equal(x.aclOut,'MGMT-VLAN');assert.equal(x.aclIn,'V99-IN');
 const rc=out.at(-1)!;const blk=rc.slice(rc.indexOf('interface vlan 99')).split('\n').slice(1);const end=blk.findIndex(l=>!l.startsWith(' '));const body=blk.slice(0,end<0?blk.length:end);
 assert.ok(body.includes('    apply access-list ip MGMT-VLAN routed-out'),`routed-out under interface vlan 99:\n${rc}`);
 assert.ok(body.some(l=>/^    apply access-list ip V99-IN (routed-)?in$/.test(l)),`inbound ACL under interface vlan 99:\n${rc}`);});
