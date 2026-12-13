/* Management logins on every OS (docs/PLAN-open-items-12-13.md), Junos side: a firewall filter on lo0 unit 0 is how Junos limits who may
   open SSH/telnet to the Routing Engine. Typed in `configure` and committed, the filter becomes net.acls[NAME] (ordered rules, named
   terms kept so the next `set … term X` lands in the same term) and the lo0 input filter becomes net.mgmtAcl, which the engine enforces.
   Before, `set interfaces lo0 unit 0 …` failed the commit with "[edit interfaces] device lo0 not found". */
import test from 'node:test';import assert from 'node:assert/strict';
import {blank,type Board,type Device} from '../src/board.ts';import {planNetwork} from '../src/planner/index.ts';import {defaultRequest} from '../src/planner/types.ts';import {runLiveCli,consoleStartCli} from '../src/manage.ts';import {flavorOf} from '../src/cli/common.ts';
import {evalAcl} from '../src/net/features.ts';
type Any=any; // eslint-disable-line @typescript-eslint/no-explicit-any
const pick=(t:string,v:string,f:string)=>planNetwork({...defaultRequest(t as never),vendor:v} as never,{unconfigured:true}).board.devices.find(d=>flavorOf(d)===f&&['switch','router'].includes(d.kind))!;
function typeInto(d0:Device,lines:string[]){let b:Board={...blank(),devices:[structuredClone(d0)]};let s:Any=consoleStartCli(b.devices[0]);if(s.setup){const r=runLiveCli(b,d0.id,s,'no');b=r.board;s=r.session;}const out:string[]=[];for(const l of lines){const r=runLiveCli(b,d0.id,s,l);b=r.board;s=r.session;out.push(r.output);}return {d:b.devices[0],out};}
const BAD=/error|syntax|unknown|invalid/i;const clean=(out:string[])=>{for(const o of out)assert.doesNotMatch(o,BAD,o);};
const F='set firewall family inet filter MGMT-SSH term';
const MGMT=[`${F} SSH-ALLOWED from source-address 10.1.99.0/24`,`${F} SSH-ALLOWED from protocol tcp`,`${F} SSH-ALLOWED from destination-port ssh`,`${F} SSH-ALLOWED then accept`,
 `${F} SSH-OTHERS from protocol tcp`,`${F} SSH-OTHERS from destination-port ssh`,`${F} SSH-OTHERS then discard`,`${F} REST then accept`,'set interfaces lo0 unit 0 family inet filter input MGMT-SSH'];
const jx=()=>pick('commercial','juniper','junos');
const ok=(d:Device,src:string,proto:'tcp'|'icmp',dport?:number)=>evalAcl(d.net!.acls!['MGMT-SSH']!,{src,dst:'10.1.99.11',proto,...(dport!==undefined?{dport}:{})}).permit;

test('Junos: a lo0 unit 0 input filter commits; its terms become ordered MGMT-SSH rules and net.mgmtAcl names it',()=>{
 const {d,out}=typeInto(jx(),['configure',...MGMT,'commit']);clean(out);assert.match(out.at(-1)!,/commit complete/);
 assert.equal((d.net as Any).mgmtAcl,'MGMT-SSH');assert.ok(d.net?.acls?.['MGMT-SSH'],'MGMT-SSH compiled into net.acls');
 assert.equal(ok(d,'10.1.99.20','tcp',22),true,'tcp/22 from the management VLAN: SSH-ALLOWED');
 assert.equal(ok(d,'10.1.10.5','tcp',22),false,'tcp/22 from a user VLAN: SSH-OTHERS discards');
 assert.equal(ok(d,'10.1.10.5','icmp'),true,'icmp from a user VLAN: REST accepts');assert.equal(ok(d,'10.1.10.5','tcp',179),true,'BGP from a user VLAN: REST accepts');
 assert.ok(!Object.keys(d.net?.ifaces??{}).some(k=>/lo0/i.test(k)),'lo0 is not a physical port');assert.ok(!d.net?.loopbacks?.['0']?.ip,'no loopback address invented');
});

test('Junos: show configuration (and | display set) prints the filter terms by name and the lo0 filter line',()=>{
 const {out}=typeInto(jx(),['configure',...MGMT,'commit','exit','show configuration','show configuration | display set','show configuration firewall','show configuration interfaces lo0']);clean(out);
 const [tree,set,fw,lo]=out.slice(-4);
 for(const t of ['SSH-ALLOWED','SSH-OTHERS','REST'])assert.match(tree,new RegExp(`term ${t} \\{`),tree);assert.match(tree,/filter \{\s*input MGMT-SSH;/,tree);
 assert.match(set,/^set firewall family inet filter MGMT-SSH term SSH-ALLOWED from source-address 10\.1\.99\.0\/24$/m,set);assert.match(set,/^set firewall family inet filter MGMT-SSH term SSH-OTHERS then discard$/m,set);
 assert.match(set,/^set interfaces lo0 unit 0 family inet filter input MGMT-SSH$/m,set);
 assert.match(fw,/term SSH-ALLOWED/,fw);assert.match(lo,/input MGMT-SSH/,lo);
});

test('Junos: a second source-address in SSH-ALLOWED admits that host for SSH, and the term keeps its place before SSH-OTHERS',()=>{
 const {d,out}=typeInto(jx(),['configure',...MGMT,'commit',`${F} SSH-ALLOWED from source-address 10.1.10.25/32`,'commit','exit','show configuration | display set']);clean(out);
 assert.equal(ok(d,'10.1.10.25','tcp',22),true,'the admitted host');assert.equal(ok(d,'10.1.99.20','tcp',22),true,'the management VLAN still');assert.equal(ok(d,'10.1.10.5','tcp',22),false,'everyone else still discarded');
 const set=out.at(-1)!.split('\n').filter(l=>/MGMT-SSH term/.test(l));const terms=[...new Set(set.map(l=>l.split(' ')[7]))];assert.deepEqual(terms,['SSH-ALLOWED','SSH-OTHERS','REST'],set.join('\n'));
 assert.ok(set.includes(`${F} SSH-ALLOWED from source-address 10.1.10.25/32`)&&set.includes(`${F} SSH-ALLOWED from source-address 10.1.99.0/24`),set.join('\n'));
});

test('Junos: deleting the lo0 filter clears mgmtAcl; deleting a filter lo0 still uses fails the commit, as on a real box',()=>{
 const a=typeInto(jx(),['configure',...MGMT,'commit','delete interfaces lo0 unit 0 family inet filter input','commit']);clean(a.out);assert.equal((a.d.net as Any).mgmtAcl,undefined);assert.ok(a.d.net?.acls?.['MGMT-SSH'],'the filter itself stays');
 const b=typeInto(jx(),['configure',...MGMT,'commit','delete interfaces lo0 unit 0 family inet filter','delete firewall family inet filter MGMT-SSH','commit']);clean(b.out);assert.equal((b.d.net as Any).mgmtAcl,undefined);assert.equal(b.d.net?.acls?.['MGMT-SSH'],undefined);
 const c=typeInto(jx(),['configure',...MGMT,'commit','delete firewall family inet filter MGMT-SSH','commit']);assert.match(c.out.at(-1)!,/Referenced filter 'MGMT-SSH' is not defined/);assert.equal((c.d.net as Any).mgmtAcl,'MGMT-SSH','the committed config is unchanged');
});

test('Junos: an irb output filter is the SVI\'s outbound ACL (VLAN 99 management), as filter input is for CAMERAS-IN',()=>{
 const {d,out}=typeInto(jx(),['configure','set vlans MGMT vlan-id 99','set vlans MGMT l3-interface irb.99','set interfaces irb unit 99 family inet address 10.1.99.11/24','set interfaces irb unit 99 family inet filter output MGMT-VLAN',
  'set firewall family inet filter MGMT-VLAN term ADMINS from source-address 10.1.10.25/32','set firewall family inet filter MGMT-VLAN term ADMINS then accept','set firewall family inet filter MGMT-VLAN term OTHERS then discard','commit','exit','show configuration | display set']);clean(out);
 assert.equal((d.net?.svis?.['99'] as Any)?.aclOut,'MGMT-VLAN');assert.match(out.at(-1)!,/^set interfaces irb unit 99 family inet filter output MGMT-VLAN$/m);
});
