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
 const {first}=fixLoop(bgpLab({rr:true}).b,'bgp',/^R[23] advertises iBGP routes with an unreachable next hop: R1 marks them inaccessible/,'bgp-neighbor');
 assert.equal((first.fix!.intents[0].params.neighbor as {nextHopSelf:boolean}).nextHopSelf,true);
 const L=bgpLab({nhs:true});const d=run(L.b,'bgp');const rr=d.faults.find(f=>/split horizon/.test(f.title))!;assert.ok(rr,d.faults.map(f=>f.title).join('|'));assert.match(rr.title,/R1 does not reflect iBGP routes/);
 assert.equal(rr.fix!.intents.length,1);assert.deepEqual((rr.fix!.intents[0].params.peers as {routeReflectorClient:boolean}[]).map(x=>x.routeReflectorClient),[true,true]);assert.equal(run(rr.fix!.apply!(L.b),'bgp').ok,true);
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
 const r=checkSetup(nacLab({key:'typo'}).b).find(x=>x.goal.kind==='protocol')!;assert.equal(r.ok,false);assert.match(r.summary,/^Fails: SW: RADIUS shared secret does not match ISE/);
 void nbr;});

test('doctor: overlapping customer addresses in different VRFs are not duplicates; 802.1X hosts are checked in their effective VLAN, unauthorized ones flagged as such',async()=>{
 const {diagnose}=await import('../src/net/doctor.ts');const {patchNet}=await import('./net-v45-kit.ts');
 const L=l3vpn();const f=diagnose(L.b,{rt:L.rt}).findings;assert.equal(f.filter(x=>/^l3:dup-ip/.test(x.id)).length,0,f.filter(x=>/dup/.test(x.id)).map(x=>x.title).join('|'));
 const M=nacLab();patchNet(M,'ise',n=>{const r=(n.services as {radius:{users:{user:string}[]}}).radius;r.users=r.users.filter(u=>u.user!=='carol');});
 const g=diagnose(M.b,{rt:M.rt}).findings;assert.equal(g.some(x=>x.id==='l2:gw-unreachable:pc1'),false,'PC1 sits in RADIUS VLAN 20 with its gateway');
 const nb=g.find(x=>x.id==='l2:nac-blocked:pc5')!;assert.ok(nb,g.map(x=>x.id).join(' '));assert.match(nb.title,/PC5 is not authorized on SW GigabitEthernet1\/0\/5 \(802\.1X \/ MAB\)/);assert.match(nb.detail,/unknown user carol/);});

/* ---- v45 QA (P1-1 … P1-6, P2-14, P2-15) on the shipped labs ---- */
test('QA P1-1: removing next-hop-self on EDGE-A (bgp-te) fails Check — inaccessible paths at the RRs and the lost local-pref exit, fixed by next-hop-self',async()=>{
 const {planScenario}=await import('../src/planner/index.ts');const b=structuredClone(planScenario('bgp-te').board) as Board;const ea=b.devices.find(d=>d.name==='EDGE-A')!;for(const n of (ea.net!.bgp!.neighbors as {nextHopSelf?:boolean}[]))delete n.nextHopSelf;
 const d=run(b,'bgp');assert.equal(d.ok,false);const f=d.faults[0];assert.match(f.title,/^EDGE-A advertises iBGP routes with an unreachable next hop: RR-1, RR-2 mark them inaccessible — the preferred exit via EDGE-A is lost/);
 assert.equal(f.fix!.intents.length,1);assert.deepEqual((f.fix!.intents[0].params.peers as {nextHopSelf:boolean}[]).map(x=>x.nextHopSelf),[true,true]);assert.ok(d.faults.some(x=>/^Traffic-engineering policy not in effect: local-pref 200 on EDGE-A/.test(x.title)),d.faults.map(x=>x.title).join('|'));
 assert.equal(run(f.fix!.apply!(b),'bgp').ok,true);assert.equal(run(planScenario('bgp-te').board as Board,'bgp').ok,true);
 const {createNetRuntime}=await import('../src/net/engine.ts');const rr=createNetRuntime().bgpTable!(b,b.devices.find(x=>x.name==='RR-1')!.id).find(r=>r.paths.some(p=>!p.valid))!;assert.ok(rr,'the RR keeps the path, marked inaccessible');assert.ok(rr.paths.some(p=>!p.valid&&/not reachable/.test(p.reason)));});

test('QA P1-2: a wrong RADIUS key on ACC-1 (dot1x-nac) fails the 802.1X goal with the key fault and fix; every failing reach goal names it first',async()=>{
 const {planScenario}=await import('../src/planner/index.ts');const b=structuredClone(planScenario('dot1x-nac').board) as Board;const ac=b.devices.find(d=>d.name==='ACC-1')!;for(const s of ((ac.net as {aaa:{radius:{key:string}[]}}).aaa.radius))s.key='Wrong1';
 const d=run(b,'nac');assert.equal(d.ok,false);assert.match(d.faults[0].title,/^ACC-1: RADIUS shared secret does not match RADIUS-1 — 802\.1X requests are silently discarded \(2 port\(s\) in the critical VLAN\); MAB is answered with Access-Reject \(2 port\(s\) unauthorized\)/ /* A057: MAB gets Access-Reject */);assert.equal(d.faults[0].fix!.intents[0].intent,'radius-server');
 const r=checkSetup(b).filter(x=>!x.ok);assert.ok(r.length>1&&r.every(x=>/RADIUS shared secret/.test(x.faults[0].title)),r.map(x=>x.faults[0].title).join('\n'));
 assert.equal(checkSetup(d.faults[0].fix!.apply!(b)).filter(x=>!x.ok).length,0);});

test('QA P1-5: the dot1x-nac lab is green at load — Check uses the RADIUS-assigned / fallback VLANs and never hard-sets an access VLAN on an authenticating port',async()=>{
 const {planScenario}=await import('../src/planner/index.ts');const b=planScenario('dot1x-nac').board as Board;const r=checkSetup(b);assert.deepEqual(r.filter(x=>!x.ok).map(x=>`${x.label}: ${x.faults[0]?.title}`),[]);
 const all=r.flatMap(x=>x.faults).map(f=>f.fix?.intents??[]).flat();assert.ok(!all.some(i=>i.intent==='access-port'));});

test('QA P1-3 / P1-6: multicast lab is green at load (the iDRAC port is not the data NIC); removing PIM on R2 Gi0/0/0 gives the RPF cause and a pim fix on that interface',async()=>{
 const {planScenario}=await import('../src/planner/index.ts');const b=structuredClone(planScenario('multicast-video').board) as Board;assert.deepEqual(checkSetup(b).filter(x=>!x.ok).map(x=>x.faults[0]?.title),[]);
 const r2=b.devices.find(d=>d.name==='R2')!;delete (r2.net!.ifaces!['Cu1'] as {pim?:string}).pim;const d=run(b,'mcast');assert.match(d.faults[0].title,/RPF failure on R2: GigabitEthernet0\/0\/0 .*does not run PIM/);
 assert.deepEqual(d.faults[0].fix!.intents[0],{device:r2.id,intent:'pim',params:{port:'Cu1'}});const first=checkSetup(b).find(x=>!x.ok)!;assert.match(first.faults[0].title,/PIM/);});

test('QA P1-4: an RT import mismatch (mpls-l3vpn) is the first cause of the broken reach goal — never a CE static route',async()=>{
 const {planScenario}=await import('../src/planner/index.ts');const b=structuredClone(planScenario('mpls-l3vpn').board) as Board;const pe=b.devices.find(d=>d.name==='PE-2')!;(pe.net as {vrfs:Record<string,{rtImport:string[]}>}).vrfs.RED.rtImport=[];
 const r=checkSetup(b).filter(x=>!x.ok);assert.ok(r.length>=2);for(const x of r){assert.match(x.faults[0].title,/^Route-target mismatch: PE-1 VRF RED exports 65000:1/,x.label);assert.ok(!(x.faults[0].fix?.intents??[]).some(i=>/route/.test(i.intent)&&i.intent!=='vrf'));}
 assert.equal(checkSetup(r[0].faults[0].fix!.apply!(b)).filter(x=>!x.ok).length,0);});

test('QA P2-15: multicast TTL is honoured (iperf default 1 stops at the first router); BGP neighbours show a realistic uptime and message counts',async()=>{
 const {planScenario}=await import('../src/planner/index.ts');const {createNetRuntime}=await import('../src/net/engine.ts');const b=planScenario('multicast-video').board as Board;const rt=createNetRuntime();const src=b.devices.find(d=>d.name==='SRC-1')!.id;
 const one=rt.mcastSend!(b,src,'239.1.1.1',{ttl:1});const far=rt.mcastSend!(b,src,'239.1.1.1',{ttl:32});assert.ok(far.receivers.length>one.receivers.length,`ttl1 ${one.receivers.length} vs ttl32 ${far.receivers.length}`);assert.ok(one.events.some(e=>/TTL expired/.test(e.summary)));
 const t=planScenario('bgp-te').board as Board;const n=createNetRuntime().bgpNeighbors(t,t.devices.find(d=>d.name==='EDGE-A')!.id).find(x=>x.state==='Established')!;assert.ok(n.upDownS>60,`up ${n.upDownS}s`);assert.equal(n.msgRcvd,3+Math.floor(n.upDownS/60)+n.pfxRcd);});

test('QA P2-14: the live guide never offers a Layer 2 trace between hosts in different subnets (routed / VRF labs)',async()=>{
 const {planScenario}=await import('../src/planner/index.ts');const {liveSuggestion}=await import('../src/liveGuide.ts');
 for(const id of ['mpls-l3vpn','multicast-video']){const s=liveSuggestion(planScenario(id).board as Board,{});assert.doesNotMatch(`${s.title} ${s.body}`,/No cabled Layer 2 path/,id);}});

test('QA re-check: one Type-it round for next-hop-self toward every RR, card text = typed lines, verify = show ip bgp; RADIUS key leads every row once; uptime realistic everywhere',async()=>{
 const {planScenario}=await import('../src/planner/index.ts');const {renderFix}=await import('../src/learn/guidedFix.ts');const {inferGoals,diagnoseGoal}=await import('../src/net/diagnose.ts');const {bgpNeighbors}=await import('../src/net/features.ts');
 const b=structuredClone(planScenario('bgp-te').board) as Board;const ea=b.devices.find(d=>d.name==='EDGE-A')!;for(const n of (ea.net!.bgp!.neighbors as {nextHopSelf?:boolean}[]))delete n.nextHopSelf;
 const f=run(b,'bgp').faults[0];const fx=renderFix(b,f as never)!;const cli=fx.steps.filter(s=>s.kind==='cli');assert.equal(cli.length,1,'one console block');
 const body=cli[0].lines.filter(l=>/^ neighbor/.test(l)).map(l=>l.trim());assert.deepEqual(body,['neighbor 10.255.0.11 next-hop-self','neighbor 10.255.0.12 next-hop-self']);for(const l of body)assert.ok(f.why.expert.includes(l),`card shows "${l}"`);
 assert.deepEqual(cli[0].verify,['show ip bgp summary','show ip bgp']);
 const n=structuredClone(planScenario('dot1x-nac').board) as Board;const ac=n.devices.find(d=>d.name==='ACC-1')!;for(const s of ((ac.net as {aaa:{radius:{key:string}[]}}).aaa.radius))s.key='Wrong1';
 for(const g of inferGoals(n)){const d=diagnoseGoal(n,undefined,g.goal);if(d.ok)continue;assert.match(d.faults[0].title,/^ACC-1: RADIUS shared secret does not match RADIUS-1/,d.label);assert.equal(d.faults.filter(x=>/RADIUS shared secret/.test(x.title)).length,1,`${d.label}: once`);}
 const kf=run(n,'nac').faults[0];assert.deepEqual(renderFix(n,kf as never)!.steps[0].verify,['show radius statistics','show aaa servers']);
 const t=planScenario('bgp-te').board as Board;const row=bgpNeighbors(t,t.devices.find(d=>d.name==='EDGE-A')!.id).find(x=>x.state==='Established')!;assert.ok(row.upDownS>60&&(row.msgRcvd??0)>3,`stateless view: up ${row.upDownS}s, ${row.msgRcvd} msgs`);});
