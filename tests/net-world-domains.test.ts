/* Multi-site world: private space overlaps across sites behind NAT (normal). Doctor/advisor must scope duplicate-IP
   and gateway-owner checks to the address domain (split at NAT inside/outside boundaries), then the site. */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {planNetwork} from '../src/planner/index.ts';
import {defaultRequest} from '../src/planner/types.ts';
import {importAsSiteDetailed} from '../src/world/sites.ts';
import {blank,type Board} from '../src/board.ts';
import {diagnose} from '../src/net/doctor.ts';
import {nextBestActions} from '../src/net/advisor.ts';
import {createNetRuntime} from '../src/net/engine.ts';
import {buildCtx,domainOf} from '../src/net/topology.ts';

function world():Board{let b=blank();for(const [t,n] of [['home','H1'],['home','H2'],['commercial','COM'],['enterprise','ENT'],['data-center','DC']] as const)b=importAsSiteDetailed(b,planNetwork(defaultRequest(t)).board,t==='data-center'?'datacenter':t,{name:n}).board;return b;}
const byName=(b:Board,site:string,name:RegExp)=>b.devices.find(d=>d.site===site&&name.test(d.name))!;

test('world of 2 homes + commercial + enterprise + DC: no false duplicate-IP / gateway findings, no fix/setup advice ≥ 60',()=>{
 // sited Wi-Fi clients associate over RF (they may join a neighbouring building's AP); like real clients they DHCP again after (re)association
 let b=world();{const rt=createNetRuntime();for(const x of b.devices.filter(d=>d.net?.wifi&&d.net.host?.mode==='dhcp')){const r=rt.dhcpRenew(b,x.id);if(r.result.ok)b=r.board;}}const d=diagnose(b);
 assert.deepEqual(d.findings.filter(f=>/^l3:dup-ip|^l2:gw-unreachable|^l3:gw-missing|^svc:pool-gw/.test(f.id)).map(f=>f.title),[]);
 assert.deepEqual(d.findings.filter(f=>f.severity==='error').map(f=>f.title),[]);
 assert.deepEqual(nextBestActions(b,{limit:40}).filter(a=>a.priority>=60&&(a.kind==='fix'||a.kind==='setup')) /* run lengths come from the shared path/lengths estimator (branch links estimated as campus backbone) */.map(a=>a.title),[]);
 // the two homes reuse 192.168.1.0/24 but live in different address domains; each home's PC reaches its own router
 const c=buildCtx(b),r1=byName(b,'home-1',/Wi-Fi router/),r2=byName(b,'home-2',/Wi-Fi router/);
 const lan=(id:string)=>(c.ifs.get(id)??[]).find(i=>i.ip==='192.168.1.1')!;assert.notEqual(domainOf(c,lan(r1.id)),domainOf(c,lan(r2.id)));
 const rt=createNetRuntime(),pc2=byName(b,'home-2',/PC-1/);rt.dhcpRenew(b,pc2.id);
 const p=rt.ping(b,pc2.id,'192.168.1.1',{count:2});assert.ok(p.ok);assert.ok(p.events.some(e=>e.device===r2.id),'answered by H2 router, not H1');
 assert.ok(!p.events.some(e=>e.device===r1.id));
});

test('a genuine duplicate inside one site is still reported (and only there)',()=>{
 const b=world(),pc1=byName(b,'home-2',/PC-1/),pc2=byName(b,'home-2',/PC-2/);
 pc1.net={...pc1.net,host:{mode:'static',ip:'192.168.1.50',mask:'255.255.255.0',gateway:'192.168.1.1'}};pc2.net={...pc2.net,host:{mode:'static',ip:'192.168.1.50',mask:'255.255.255.0',gateway:'192.168.1.1'}};
 const dup=diagnose(b).findings.filter(f=>f.id.startsWith('l3:dup-ip:192.168.1.50'));assert.equal(dup.length,1);assert.deepEqual([...dup[0].devices].sort(),[pc1.id,pc2.id].sort());
 assert.ok(dup[0].fix,'fix offers a free address in that site');
});
