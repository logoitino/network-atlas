import test from 'node:test';
import assert from 'node:assert/strict';
import {cards,card} from '../src/learn/handbook.ts';
import {WHY,whyFor} from '../src/learn/why.ts';
import {MESSAGES} from '../src/cli/messages.ts';
import {allClaims,citesFor,coverage,verdictOf} from '../src/learn/citations.ts';
import {buildHowTo} from '../src/learn/howtos.ts';
import {TICKETS} from '../src/learn/academy.ts';
import {MISSIONS} from '../src/learn/mission.ts';
import {GLOSSARY} from '../src/learn/glossary.ts';
import {labScenario} from '../src/learn/protocolLab.ts';
import {fhrpWords} from '../src/learn/why.ts';

/** the app's own words: citation quotes and URLs (other people's text) are not part of what the app claims */
const text=(x:unknown)=>JSON.stringify(x,(k,v)=>k==='cite'?undefined:v);
const HB=()=>text(cards());

// ---------------------------------------------------------------- v49 corrections (AUDIT-1), one test per claim id
test('A070 multicast test command is iperf2 with a duration, and says iperf3 cannot do it',()=>{
 const all=[HB(),text(buildHowTo('multicast-video','expert').steps.map(s=>s.do)),text(buildHowTo('capstone','expert').meta),text(TICKETS.find(t=>t.id==='mcast-no-pim')),text(MISSIONS.find(m=>m.id==='multicast-video'))];
 for(const t of all){for(const m of t.matchAll(/iperf(?:\.exe)? -c 239\.[^"]{0,40}/g))assert.match(m[0],/-u -T 32 -t 30/,m[0]);assert.doesNotMatch(t,/iperf -c 239\.[x\d.]+ -u -T 32(?! -t 30)/,'every multicast iperf line carries -t 30');}
 assert.match(text(card('design-multicast')),/iperf2.*iperf3 has no multicast/);
});
test('A084 equal HSRP priorities: highest IP wins only at a simultaneous start; the incumbent keeps the role; preempt is off by default',()=>{
 const g=text(card('design-gateway'));assert.doesNotMatch(g,/Equal priorities \(highest IP wins\)/);assert.match(g,/only when both start together/);assert.match(g,/preempt is off by default/);
 const w=whyFor('hsrp','intermediate')!;assert.match(w.whatIf,/only when both start together/);assert.match(w.why,/only with preempt \(off by default\)/);
 assert.match(text(labScenario('gateway')!.quiz),/preempt \(off by default\)/);assert.match(text(GLOSSARY.find(g=>g.term==='HSRP')),/preempt, off by default/);
});
test('A088 VRRP takeover ≈ 3.6 s at priority 100; VRRP preempts by default',()=>{
 const v=fhrpWords('The active router owns the virtual IP and MAC; the standby takes over after the hold time (10 s default). Priority decides who becomes active, and only with preempt (off by default) does a higher priority take the role back.','VRRP');
 assert.match(v,/≈ 3\.6 s at priority 100/);assert.doesNotMatch(v,/about 3 s/);assert.match(v,/VRRP preempts by default/);assert.match(text(card('design-gateway')),/≈ 3\.6 s at priority 100/);
});
test('A118 ASHRAE humidity cites the 2021 (5th ed.) envelope: RH ≤ 70 % (≤ 50 % with corrosive gases), dew point −9 to 15 °C',()=>{
 for(const id of ['plan-cooling','site-humidity']){const c=text(card(id));assert.match(c,/2021 \(5th ed\.\)/,id);assert.match(c,/RH ≤ 70 %/,id);assert.match(c,/≤ 50 %/,id);assert.match(c,/−9 to 15 °C/,id);assert.doesNotMatch(c.replace(/older 2015 \(4th ed\.\) envelope said RH ≤ 60 %/,''),/RH ≤ 60 %/,id);}
});
test('A122 single-mode attenuation uses TIA design maxima (0.5 dB/km OSP, 1.0 dB/km inside plant); 0.35–0.4 is typical cable',()=>{
 const c=text(card('mat-loss-budget'));assert.match(c,/0\.5 dB\/km outside plant/);assert.match(c,/1\.0 dB\/km inside plant/);assert.match(c,/typical SM cable measures 0\.35–0\.4 dB\/km/);assert.doesNotMatch(c,/SM ~0\.4 dB\/km @1310 nm \(outside plant\)/);
});
test('A057 (learn part) the RADIUS Why distinguishes 802.1X/EAP (silent discard → dead server) from MAB/PAP (Access-Reject)',()=>{
 const w=whyFor('radius','intermediate')!.whatIf;assert.match(w,/802\.1X\/EAP .*silently discards/);assert.match(w,/MAB\/PAP .*Access-Reject/);
});
test('HSRP sweep: no learning text implies a higher-priority router takes the gateway back without preempt',()=>{
 const learn=[text(WHY),HB(),text(TICKETS),text(GLOSSARY),text(MISSIONS)];
 for(const t of learn){assert.doesNotMatch(t,/highest IP wins(?! only)/i);assert.doesNotMatch(t,/(?:higher|highest) priority (?:always )?(?:takes|wins) (?:it |the role |the gateway )?back(?![^.]{0,80}preempt)/i);}
});

// ---------------------------------------------------------------- citations infrastructure
test('citations: Handbook cards, Why topics and message entries carry `cite` with url, quote, tier, checked and verdict',()=>{
 const one=card('mat-channel-length')!.cite;assert.ok(one&&one.length);for(const c of one!){assert.match(c.url,/^https?:\/\//);assert.ok(c.quote.length>10);assert.ok(['primary','secondary'].includes(c.tier));assert.match(c.checked,/^\d{4}-\d{2}-\d{2}$/);assert.ok(['verified','simplified','unverified','wrong'].includes(c.verdict));}
 assert.ok(WHY.find(w=>w.topic==='route-reflector')!.cite?.length);assert.ok(citesFor('message','bpduguard').length);
 assert.equal(card('site-humidity')!.cite!.find(c=>c.id==='A118')!.verdict,'verified','applied correction is verified');assert.match(card('site-humidity')!.cite!.find(c=>c.id==='A118')!.versions!,/2021/);
 assert.equal(verdictOf([{verdict:'verified'},{verdict:'simplified'}] as never),'simplified');
});
test('truth gate: no Handbook card, Why topic or message entry carries a claim with verdict "wrong"',()=>{
 const bad:string[]=[];for(const c of cards())for(const x of c.cite??[])if(x.verdict==='wrong')bad.push(`handbook ${c.id}: ${x.id} ${x.claim}`);
 for(const w of WHY)for(const x of w.cite??[])if(x.verdict==='wrong')bad.push(`why ${w.topic}: ${x.id} ${x.claim}`);
 for(const m of MESSAGES)for(const x of citesFor('message',m.id))if(x.verdict==='wrong')bad.push(`message ${m.id}: ${x.id} ${x.claim}`);
 assert.deepEqual(bad,[]);
});
test('truth gate: no audited claim anywhere in the app is still "wrong" (owners listed)',()=>{
 const rows=[coverage('handbook',cards().map(c=>c.id)),coverage('why',WHY.map(w=>w.topic)),coverage('message',MESSAGES.map(m=>m.id))];
 console.log('# citation coverage (cited / total):');for(const r of rows)console.log(`#   ${r.kind.padEnd(9)} ${String(r.cited).padStart(3)} / ${String(r.total).padEnd(4)} (${r.pct} %)  verified ${r.verdicts.verified} · simplified ${r.verdicts.simplified} · unverified ${r.verdicts.unverified} · wrong ${r.verdicts.wrong}`);
 const all=allClaims();const by=new Map<string,{n:number;cited:number}>();for(const c of all){const a=by.get(c.area)??{n:0,cited:0};a.n++;if(c.url)a.cited++;by.set(c.area,a);}
 for(const [a,v] of by)console.log(`#   ${a}: ${v.cited}/${v.n} with a source`);
 const wrong=all.filter(c=>c.verdict==='wrong').map(c=>`${c.id} [${c.owner??'?'}] ${c.targets.map(t=>t[1]).join(', ')} — ${c.claim}`);
 if(wrong.length)console.log(`# open "wrong" claims:\n#   ${wrong.join('\n#   ')}`);
 assert.deepEqual(wrong,[],`${wrong.length} audited claim(s) still wrong`);
});

// ---------------------------------------------------------------- v49 truth pass 2 (AUDIT-2)
import {planScenario} from '../src/planner/index.ts';
import {flavorOf} from '../src/cli/common.ts';
const linesBy=(id:string,v?:string)=>{const p=planScenario(id as never,v?{vendor:v} as never:{});return (p.buildGuide??[]).flatMap(s=>(s.cli??[]).map(l=>({f:flavorOf(p.board.devices.find(d=>d.id===s.device)!),l:l.trim()})));};
test('A198 EOS how-to steps never type the IOS SSH commands (EOS has SSH on by default under management ssh)',()=>{
 for(const [id,v] of [['dual-isp-campus','arista'],['bgp-te','arista'],['multicast-video','arista'],['capstone',undefined],['app-hosting',undefined]] as const){const eos=linesBy(id,v).filter(x=>x.f==='eos');assert.ok(eos.length>0,`${id}: has EOS steps`);
  assert.deepEqual(eos.filter(x=>/^crypto key generate|^ip ssh version/.test(x.l)).map(x=>x.l),[],`${id}/${v??''}`);}
 assert.ok(linesBy('dual-isp-campus').some(x=>x.f==='ios'&&/^crypto key generate rsa modulus 2048/.test(x.l)),'IOS still generates its key');
});
test('A211 NX-OS how-to steps name a syslog server with `logging server`, never `logging host`',()=>{
 const nx=linesBy('dc-evpn').filter(x=>x.f==='nxos');assert.ok(nx.some(x=>/^logging server 10\.99\.0\.10/.test(x.l)));assert.deepEqual(nx.filter(x=>/^logging host/.test(x.l)).map(x=>x.l),[]);
});
test('A213 NX-OS fabric links use mtu 9216; Arista EOS keeps 9214; the fault card names both',()=>{
 const nx=linesBy('dc-evpn').filter(x=>x.f==='nxos'&&/^mtu /.test(x.l));assert.ok(nx.length>0&&nx.every(x=>x.l==='mtu 9216'),[...new Set(nx.map(x=>x.l))].join());
 const eos=linesBy('capstone').filter(x=>x.f==='eos'&&/^mtu /.test(x.l));assert.ok(eos.every(x=>x.l==='mtu 9214'));
 assert.match(text(buildHowTo('dc-evpn','expert').meta.faults),/9216 on NX-OS, 9214 on Arista EOS/);
});
test('A336 fiber bend radius: 20× OD under load (pulling), 10× installed',()=>{
 const w=whyFor('cable-management','expert')!.why;assert.match(w,/20× its outside diameter under load/);assert.match(w,/≥ 10× installed/);assert.doesNotMatch(w,/10× for fiber under load/);
 assert.match(text(card('mat-bend-radius')),/10× diameter installed, 20× while pulling/);
});
test('A320 A/B feeds: ≤ 40 % per feed so the survivor carries the rack at ≤ 80 % (Why matches the Handbook)',()=>{
 const w=whyFor('ab-power','expert')!;assert.match(w.why,/≤ 40 %/);assert.doesNotMatch(w.why,/below 50 %/);assert.match(w.whatIf,/50 % per feed puts the survivor at 100 %/);assert.match(text(card('mat-pdu')),/≤ 40 %/);
});
test('A324/A334/A338/A339 Why simplifications labelled',()=>{
 const bgp=whyFor('bgp-attributes','expert')!.why;assert.match(bgp,/simplified/);assert.match(bgp,/oldest eBGP path/);assert.match(bgp,/cluster list/);assert.match(bgp,/neighbor address/);
 assert.match(whyFor('optic-reach','expert')!.why,/typically about 3 dB/);
 const g=whyFor('grounding','expert')!.why;assert.match(g,/≥ 6 AWG \(TIA-607\)/);assert.match(g,/BICSI test value .*not a design rule/);
 const st=whyFor('stp','expert')!.why;assert.match(st,/well under a second/);assert.match(st,/edge and shared links fall back to timers/);
});
test('citations: every corrected claim is either closed by the auditor or pending with an owner; no open "wrong"/"simplified" row lacks an owner',()=>{
 for(const c of allClaims()){if(c.fixed&&c.pending)assert.ok(c.owner,`${c.id}: pending without an owner`);if(c.fixed&&!c.pending)assert.equal(c.verdict,'verified',`${c.id}: closed rows are verified`);
  if(!c.fixed&&(c.verdict==='wrong'||c.verdict==='simplified'))assert.ok(c.owner,`${c.id}: open ${c.verdict} row without an owner`);}
});

// ---------------------------------------------------------------- A257 / A285 / A383 and fidelity badges
import {commandsFor} from '../src/cli/intents.ts';
import {dev as kdev} from '../src/exercises/kit.ts';
import {fidelity} from '../src/learn/citations.ts';
import {explainMessage} from '../src/learn/explain.ts';
import {runLiveCli,initialCli} from '../src/manage.ts';
import {createNetRuntime} from '../src/net/engine.ts';
const mtuLine=(modelKey:string,mtu:number)=>{const r=commandsFor(kdev('x','switch','X',0,0,{modelKey}),'interface-mtu',{port:'Cu1',mtu} as never);return r.kind==='cli'?r.lines.join(' | '):r.kind;};
test('A257/A285 MTU maxima follow the vendor sources: PAN-OS 9216 (9192 is the jumbo default), AOS-CX 9198, EOS 9214, NX-OS 9216',()=>{
 const pa=commandsFor(kdev('fw','firewall','FW',0,0,{modelKey:'pa-3410'}),'interface-mtu',{port:'Cu1',mtu:9216} as never);if(pa.kind==='cli')assert.match(pa.lines.join(' '),/layer3 mtu 9216/);
 assert.match(mtuLine('cx6300m-48p',9216),/mtu 9198/);
});
test('A383 Junos ELS `show vlans` prints Routing instance / VLAN name / Tag / Interfaces (Junos 13.2X50 ELS example)',()=>{
 const d=kdev('j','switch','J',0,0,{modelKey:'ex4300-48p'});const r=runLiveCli({version:1,devices:[d],racks:[],cables:[]} as never,'j',initialCli,'show vlans',createNetRuntime());assert.match(r.output,/Routing instance\s+VLAN name\s+Tag\s+Interfaces/);
});
test('fidelity badge: Verified with a primary source link, Simplified with the reason, nothing when unaudited',()=>{
 const v=fidelity(card('mat-channel-length')!.cite)!;assert.equal(v.label,'Verified');assert.match(v.url!,/^https?:/);assert.match(v.detail,/checked \d{4}-\d\d-\d\d/);
 const s=fidelity([{verdict:'simplified',url:'https://x.org/a',tier:'primary',quote:'q',checked:'2026-12-09',id:'X',claim:'c',fix:'Say typically. More text.'} as never])!;assert.equal(s.label,'Simplified');assert.equal(s.note,'Say typically.');
 assert.equal(fidelity(undefined),undefined);assert.equal(fidelity([]),undefined);
 assert.ok(whyFor('route-reflector','expert')!.cite?.length,'Why entries carry their citations to the chip');
 const m=explainMessage('%SPANTREE-2-BLOCK_BPDUGUARD: Received BPDU on port Gi1/0/5 with BPDU Guard enabled. Disabling port.','beginner');assert.ok(m?.cite?.length,'message explanations carry citations');
});
