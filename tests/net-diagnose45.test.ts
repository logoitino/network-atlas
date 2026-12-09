/* v45 Check my setup for the deeper protocols: each broken variant is caught with the right first cause, carries a fix
   (canonical intents + apply), and applying the fix makes the protocol goal pass. */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {diagnoseGoal,checkSetup,inferGoals,type Goal} from '../src/net/diagnose.ts';
import {bgpLab,l3vpn,nacLab,mlab} from './net-v45-labs.ts';
import {ifc,patchNet,nbr} from './net-v45-kit.ts';
import type {Board} from '../src/board.ts';

const run=(b:Board,area:'bgp'|'vpn'|'nac'|'mcast')=>diagnoseGoal(b,undefined,{kind:'protocol',area} as Goal);
function fixLoop(b:Board,area:'bgp'|'vpn'|'nac'|'mcast',expect:RegExp,intent?:string){const d=run(b,area);assert.equal(d.ok,false,`${area}: broken variant flagged`);const f=d.faults[0];
 assert.match(f.title,expect);assert.ok(f.fix?.apply,`${area}: fix with apply (${f.title})`);if(intent)assert.equal(f.fix!.intents[0]?.intent,intent);assert.ok(f.why.beginner.length>20&&f.targets.length>0);
 let x=f.fix!.apply!(b);for(let k=0;k<4;k++){const r=run(x,area);if(r.ok)return {first:f,after:r};const g=r.faults.find(q=>q.fix?.apply);if(!g)assert.fail(`${area}: still failing without a fix: ${r.faults.map(q=>q.title).join(' | ')}`);x=g.fix!.apply!(x);}
 assert.fail(`${area}: fix walk did not converge`);}

test('BGP: next hop unreachable → next-hop-self on the edge; missing reflection → route-reflector-client on the hub',()=>{
 const {first}=fixLoop(bgpLab({rr:true}).b,'bgp',/R1 cannot use 203\.0\.11[34]\.0\/24 from R[23]: BGP next hop (192\.0\.2\.1|198\.51\.100\.1) is unreachable/,'bgp-neighbor');
 assert.equal((first.fix!.intents[0].params.neighbor as {nextHopSelf:boolean}).nextHopSelf,true);
 const L=bgpLab({nhs:true});const d=run(L.b,'bgp');const rr=d.faults.find(f=>/split horizon/.test(f.title))!;assert.ok(rr,d.faults.map(f=>f.title).join('|'));assert.match(rr.title,/R1 does not reflect iBGP routes/);
 assert.deepEqual(rr.fix!.intents.map(i=>(i.params.neighbor as {routeReflectorClient:boolean}).routeReflectorClient),[true,true]);assert.equal(run(rr.fix!.apply!(L.b),'bgp').ok,true);
 assert.equal(run(bgpLab({nhs:true,rr:true}).b,'bgp').ok,true,'healthy lab passes');});

test('L3VPN: route-target mismatch → import the export RT; LDP missing on a core link → mpls on that interface',()=>{
 const L=l3vpn();patchNet(L,'pe2',n=>{(n.vrfs as Record<string,{rtImport:string[]}>).A.rtImport=['100:99'];});
 const {first}=fixLoop(L.b,'vpn',/Route-target mismatch: PE1 VRF A exports 100:1 but PE2 VRF A imports 100:99/,'vrf');assert.deepEqual(first.fix!.intents[0].params,{name:'A',rtImport:['100:99','100:1']});
 const M=l3vpn();ifc(M,'p','Cu2',{mpls:false});const d=run(M.b,'vpn');assert.equal(d.ok,false);const f=d.faults[0];assert.match(f.title,/P has no MPLS\/LDP on GigabitEthernet0\/0\/1/);assert.equal(f.fix!.intents[0].intent,'mpls');
 const fixed=f.fix!.apply!(M.b);assert.equal(run(fixed,'vpn').ok,true);
 assert.equal(run(l3vpn().b,'vpn').ok,true);});

test('802.1X: RADIUS key mismatch → the server\'s secret on the switch; no MAB entry → add the MAC; unknown user → add the user; no supplicant → enable MAB',()=>{
 const {first}=fixLoop(nacLab({key:'typo'}).b,'nac',/RADIUS shared secret does not match ISE/,'radius-server');assert.equal(first.fix!.intents[0].params.key,'S3cret');
 const L=nacLab();const d=run(L.b,'nac');const titles=d.faults.map(f=>f.title);
 const bob=d.faults.find(f=>/bob/.test(f.title))!;assert.ok(bob,titles.join('\n'));
 const carol=d.faults.find(f=>/carol/.test(f.title));assert.equal(carol,undefined,'carol is configured correctly');
 let b=L.b;for(const f of d.faults)if(f.fix?.apply)b=f.fix.apply(b);assert.equal(run(b,'nac').ok,true,run(b,'nac').faults.map(f=>f.title).join('|'));
 const M=nacLab({sysAuth:false});const s=run(M.b,'nac').faults.find(f=>/globally disabled/.test(f.title))!;assert.ok(s);assert.equal(s.fix!.intents[0].intent,'dot1x');});

test('multicast: no RP on the last-hop router → pim-rp; PIM missing toward the receivers → pim on that interface',()=>{
 const {first}=fixLoop(mlab({rp3:false}).b,'mcast',/R3 has no RP for 239\.1\.1\.1/,'pim-rp');assert.deepEqual(first.fix!.intents[0].params,{address:'2.2.2.2'});
 const M=mlab({pimR2toR3:false});const d=run(M.b,'mcast');assert.match(d.faults[0].title,/RPF failure on R3: no PIM neighbor at 10\.0\.23\.1/);assert.equal(d.faults[0].fix!.intents[0].intent,'pim');assert.equal(d.faults[0].fix!.intents[0].device,'r2');
 assert.equal(run(d.faults[0].fix!.apply!(M.b),'mcast').ok,true);assert.equal(run(mlab().b,'mcast').ok,true);});

test('inferGoals proposes a protocol goal per area the network runs; checkSetup reports it',()=>{
 const g=inferGoals(l3vpn().b).filter(x=>x.goal.kind==='protocol').map(x=>(x.goal as {area:string}).area).sort();assert.deepEqual(g,['bgp','vpn']);
 const r=checkSetup(nacLab({key:'typo'}).b).find(x=>x.goal.kind==='protocol')!;assert.equal(r.ok,false);assert.match(r.summary,/^Fails: SW .*RADIUS shared secret/);
 void nbr;});

test('doctor: overlapping customer addresses in different VRFs are not duplicates; 802.1X hosts are checked in their effective VLAN, unauthorized ones flagged as such',async()=>{
 const {diagnose}=await import('../src/net/doctor.ts');const {patchNet}=await import('./net-v45-kit.ts');
 const L=l3vpn();const f=diagnose(L.b,{rt:L.rt}).findings;assert.equal(f.filter(x=>/^l3:dup-ip/.test(x.id)).length,0,f.filter(x=>/dup/.test(x.id)).map(x=>x.title).join('|'));
 const M=nacLab();patchNet(M,'ise',n=>{const r=(n.services as {radius:{users:{user:string}[]}}).radius;r.users=r.users.filter(u=>u.user!=='carol');});
 const g=diagnose(M.b,{rt:M.rt}).findings;assert.equal(g.some(x=>x.id==='l2:gw-unreachable:pc1'),false,'PC1 sits in RADIUS VLAN 20 with its gateway');
 const nb=g.find(x=>x.id==='l2:nac-blocked:pc5')!;assert.ok(nb,g.map(x=>x.id).join(' '));assert.match(nb.title,/PC5 is not authorized on SW GigabitEthernet1\/0\/5 \(802\.1X \/ MAB\)/);assert.match(nb.detail,/unknown user carol/);});
