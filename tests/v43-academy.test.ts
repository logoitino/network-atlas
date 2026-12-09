import test from 'node:test';
import assert from 'node:assert/strict';
import {execSync} from 'node:child_process';
import {TICKETS,startTicket,checkSolved,repairFor,applyRepair,identify,causeChoices,coachQuestions,answerCoach,hint,review,scoreSession,completeTicket,dueDrills,answerDrill,nextTicket,emptyAcademy,levelOf,recordCommand,collateralChanges,type TicketFault} from '../src/learn/academy.ts';
import {mentor,mentorSeq} from '../src/learn/mentor.ts';
import {explainMessage,explainLed,explainStatus,explainHost,explainCli,explainAny,hasMessage} from '../src/learn/explain.ts';
import {commandsFor} from '../src/cli/intents.ts';
import {runLiveCli,initialCli} from '../src/manage.ts';
import {createNetRuntime} from '../src/net/engine.ts';
import type {Board} from '../src/board.ts';
import {planScenario} from '../src/planner/index.ts';
import {runHostCommand} from '../src/hostShell.ts';

/** The learner's fix: type each config fault's fix (rendered for that device) into its CLI; choose the right repair for hardware faults. */
function solve(id:string){const t=TICKETS.find(x=>x.id===id)!;const st=startTicket(id,0);let b=st.board,s=st.session;
 for(const f of t.faults as TicketFault[]){if(f.kind==='catalog'){const r=applyRepair(t,b,s,repairFor(f.cause),st.faultIds);assert.ok(r.ok,`${id}: repair accepted`);b=r.board;s=r.session;continue;}
  const devs=f.id==='hsrp20-typo'?['d-sw1','d-sw2']:f.id==='return-route'?['r1','r2']:f.id==='no-nhs'?['edge-a:10.255.0.11','edge-a:10.255.0.12','edge-b:10.255.0.11','edge-b:10.255.0.12']:[f.device];
  for(const dv of devs){const [id2,nip]=dv.split(':');const d=b.devices.find(x=>x.id===id2)!;const params={...(f.fix.params??{})} as Record<string,unknown>;if(nip)params.neighbor={ip:nip,nextHopSelf:true};if(f.id==='return-route')params.nextHop=id2==='r1'?'10.1.1.2':'10.1.2.2';if(f.id==='hsrp20-typo'&&id2==='d-sw2')Object.assign(params,{ip:'192.168.2.253',priority:100,preempt:false});
   const r=commandsFor(d,f.fix.intent,params as never);if(r.kind!=='cli'){b=f.kind==='config'&&r.kind==='gui'?b:b;continue;}
   let ses=initialCli;const rt=createNetRuntime();for(const l of r.lines){const x=runLiveCli(b,id2,ses,l,rt);b=x.board;ses=x.session;s=recordCommand(s,id2,l);}}}
 return {t,st,b,s};}

test('academy: every ticket starts broken; the pro fix (typed per vendor, or the right hands-on repair) solves it with no collateral',()=>{
 for(const t of TICKETS){const st=startTicket(t.id,0);const c0=checkSolved(t,st.board,st.session,st.faultIds,10);assert.equal(c0.check.solved,false,`${t.id} starts broken`);
  assert.ok(st.board.netFaults===undefined||(st.board as {netFaults:{hidden?:boolean}[]}).netFaults.every(f=>f.hidden),'hardware faults hidden');
  const {b,s}=solve(t.id);const c1=checkSolved(t,b,s,st.faultIds,60_000);
  if(t.faults.some(f=>f.kind==='config'&&f.id==='dhcp-pool-gone')){ // FTD DHCP pools are configured in the GUI: restore the pool (the GUI's effect), renew, check
   const good=planScenario(t.scenario).board.devices.find(d=>d.id==='fw-1')!;let nb={...b,devices:b.devices.map(d=>d.id==='fw-1'?{...d,net:{...d.net,dhcpPools:good.net!.dhcpPools}}:d)} as Board;
   nb=runHostCommand(nb,createNetRuntime(),'pc-2','ipconfig /renew').board;assert.ok(checkSolved(t,nb,s,st.faultIds,60_000).check.solved,`${t.id} solved after restoring the pool`);continue;}
  assert.ok(c1.check.solved,`${t.id} solved: ${JSON.stringify(c1.check)}`);assert.deepEqual(collateralChanges(c1.session,b),[],`${t.id}: no collateral`);assert.equal(c1.session.fixedAt,60_000);}
});

test('academy: identify, coach, hints, score and the post-incident review',()=>{
 const t=TICKETS.find(x=>x.id==='floor3-print')!;const sol=solve(t.id),st=sol.st;let s=st.session;
 const qs=coachQuestions(t,st.board);assert.ok(qs.length>=5);for(const q of qs){assert.ok(q.answer>=0&&q.answer<q.choices.length,q.id);const r=answerCoach(s,q,q.answer);assert.ok(r.ok);s=r.session;}
 assert.equal(qs.find(q=>q.id==='scope')!.answer,0);assert.match(qs.find(q=>q.id==='layer')!.choices[qs.find(q=>q.id==='layer')!.answer],/Layer 2/);
 const ch=causeChoices(t,1);assert.equal(ch.length,1+t.distractors.length);const wrong=identify(t,s,t.distractors[0],5_000);assert.equal(wrong.ok,false);s=wrong.session;
 const right=identify(t,s,ch.find(c=>/VLAN 20/.test(c))!,90_000);assert.ok(right.ok);s=right.session;assert.equal(s.identifiedAt,90_000);
 const h1=hint(t,st.board,s);assert.equal(h1.level,1);const h2=hint(t,st.board,h1.session);assert.match(h2.text,/A-SW3/);s=h2.session;
 const b=sol.b;s={...s,commands:[{device:'a-sw3',line:'show interfaces Gi1/0/3 switchport'},{device:'a-sw3',line:'switchport access vlan 30'}]};
 const c=checkSolved(t,b,s,st.faultIds,180_000);assert.ok(c.check.solved);s=c.session;
 const sc=scoreSession(t,s,b);assert.ok(sc.total>0&&sc.stars>=1);assert.ok(sc.parts.some(p=>/hint/.test(p.label)&&p.points<0));assert.ok(sc.parts.some(p=>/wrong guess/.test(p.label)));
 const rv=review(t,st.board,b,s,'intermediate');assert.match(rv.rootCauses[0].title,/VLAN 20/);assert.ok(rv.evidence.length>0);assert.ok(rv.proofCommands[0].lines.some(l=>/switchport|show/.test(l)));
 assert.ok(rv.fixCommands[0].lines.some(l=>/vlan 30/.test(l)));assert.ok(rv.proPath.length>=4);assert.equal(rv.yourPath.length,2);assert.ok(rv.fasterTips.length>=1);
});

test('academy: hardware tickets — a wrong repair costs points and changes nothing, the right one clears the fault',()=>{
 const t=TICKETS.find(x=>x.id==='voip-choppy')!;const st=startTicket(t.id,0);
 const w=applyRepair(t,st.board,st.session,'Replace the failed PSU',st.faultIds);assert.equal(w.ok,false);assert.equal(w.board,st.board);
 const {b,s}=solve(t.id);const c=checkSolved(t,b,{...s,repairs:[...w.session.repairs,...s.repairs]},st.faultIds,100);assert.ok(c.check.solved);
 assert.ok(scoreSession(t,c.session,b).parts.some(p=>/unnecessary repair/.test(p.label)));
 const rv=review(t,st.board,b,c.session,'expert');assert.ok(rv.proofCommands.every(p=>p.lines.every(l=>!/<if>|<interface>/.test(l))),'interface placeholders filled');
});

test('academy: journal, spaced repetition, XP, levels, streaks and badges',()=>{
 let p=emptyAcademy();const t=TICKETS.find(x=>x.id==='pc2-no-network')!;const D=86400000,t0=Date.UTC(2026,11,1,12);
 const {b,s:s0,st}=solve(t.id);const s=checkSolved(t,b,{...s0,startedAt:t0},st.faultIds,t0+60_000).session;const sc=scoreSession(t,s,b);
 let r=completeTicket(p,t,s,sc,{now:t0+60_000,mine:'Check port status first.'});p=r.progress;
 assert.ok(r.earned.includes('first-fix')&&r.earned.includes('no-hints')&&r.earned.includes('clean'));assert.equal(p.journal[0].mine,'Check port status first.');assert.ok(p.xp>=sc.total);
 assert.equal(dueDrills(p,t0+2*D).length,0,'not due yet (box 1 = 3 days)');const d=dueDrills(p,t0+4*D);assert.equal(d.length,1);assert.ok(d[0].choices.length>=2&&d[0].answer>=0);
 p=answerDrill(p,d[0],d[0].answer,t0+4*D);assert.equal(p.journal[0].box,2);assert.equal(dueDrills(p,t0+5*D).length,0);
 const bad=answerDrill(p,d[0],(d[0].answer+1)%d[0].choices.length,t0+12*D);assert.equal(bad.journal[0].box,0,'a miss comes back tomorrow');
 for(let k=1;k<3;k++){r=completeTicket(p,t,s,sc,{now:t0+k*D});p=r.progress;}assert.equal(p.streak.days,3);assert.ok(p.badges.includes('streak-3'));
 assert.equal(levelOf(0).title,'Trainee');assert.ok(levelOf(p.xp).n>=2);assert.notEqual(nextTicket(p).id,'pc2-no-network');
});

test('explanations: every log mnemonic in the app has one; LEDs, statuses, host output and CLI errors read differently per level',()=>{
 const all=execSync("grep -rhoE '%[A-Z0-9_]+-[0-7]-[A-Z0-9_]+' src --include=*.ts | sort -u",{cwd:new URL('..',import.meta.url).pathname}).toString().trim().split('\n');
 const miss=all.filter(m=>!hasMessage(`${m.slice(1)}: Interface GigabitEthernet1/0/1, changed state to down`));assert.deepEqual(miss,[]);
 for(const [id,look] of [['led:SYST','blinking amber'],['led:SYS','solid green'],['led:PSU','off'],['led:FAN','solid red'],['led:BEACON','blinking blue'],['led:PORT','solid amber'],['led:POE','amber']] as const){
  const [b,i,e]=(['beginner','intermediate','expert'] as const).map(l=>explainLed(id,look,l)!);assert.ok(b&&i&&e,`${id} ${look}`);assert.notEqual(b.meaning,e.meaning);assert.ok(b.todo.length>0);}
 assert.match(explainStatus('administratively down')!.title,/Administratively down/);assert.match(explainStatus('err-disabled')!.title,/Error-disabled/);assert.match(explainStatus('EXSTART','intermediate')!.meaning,/MTU/i);
 assert.match(explainHost('Destination host unreachable.')!.title,/unreachable/);assert.match(explainHost('IPv4 Address. . . : 169.254.12.7')!.meaning,/asked for an address/);
 assert.ok(explainCli("% Invalid input detected at '^' marker."));
 const m=explainMessage('%PM-4-ERR_DISABLE: bpduguard error detected on Gi1/0/5, putting Gi1/0/5 in err-disable state','beginner');assert.ok(m&&m.todo.length>0);
 assert.notEqual(explainMessage('%OSPF-5-ADJCHG: Process 1, Nbr 2.2.2.2 on Gi0/0/0 from FULL to DOWN','beginner')!.meaning,explainMessage('%OSPF-5-ADJCHG: Process 1, Nbr 2.2.2.2 on Gi0/0/0 from FULL to DOWN','expert')!.meaning);
 assert.equal(explainAny('Request timed out.')!.kind,'host');
});

test('mentor voice: concise, varies wording, carries the why at the learner\'s depth',()=>{
 const a=mentor('step-done',{what:'VLAN 10'},'beginner',0),b=mentor('step-done',{what:'VLAN 10'},'beginner',1);assert.notEqual(a.text,b.text);assert.equal(a.tone,'celebrate');
 assert.equal(mentor('check-failed',{why:'plain',whyExpert:'deep'},'expert').why,'deep');assert.equal(mentor('check-failed',{why:'plain',whyExpert:'deep'},'beginner').why,'plain');
 const next=mentorSeq();assert.notEqual(next('fault-found').text,next('fault-found').text);
 for(const ev of ['ticket-solved','wrong-guess','welcome-back','first-time','level-up'] as const)assert.ok(mentor(ev,{title:'x',count:2}).text.length<200);
});

import {generateTicket,startGenerated,checkGenerated,ticket,incidentOf,evidenceTrail,incidentEvents} from '../src/learn/academy.ts';
test('academy: generated incidents (engine makeIncident) become tickets — broken at start, solved by the planted faults\' fixes, events as evidence, time-to-identify in the review',()=>{
 let made=0;
 for(const [tier,seed] of [['beginner',1],['intermediate',2],['advanced',3]] as const){const g=generateTicket({tier,seed});if(!g)continue;made++;
  assert.equal(ticket(g.ticket.id),g.ticket);assert.ok(incidentOf(g.ticket.id));assert.ok(g.ticket.symptom.length>10&&g.ticket.faults.length>=1);
  const st=startGenerated(g,0);const c0=checkGenerated(g.ticket.id,st.board,st.session,1);assert.equal(c0.check.solved,false,`${g.ticket.id} starts broken`);
  let b=st.board;for(const f of g.incident.truth)b=f.fix.apply(b);
  const c1=checkGenerated(g.ticket.id,b,st.session,30_000);assert.ok(c1.check.solved,`${g.ticket.id}: ${JSON.stringify(c1.check)}`);assert.equal(c1.session.fixedAt,30_000);
  const f0=g.incident.truth[0],d=st.board.devices.find(x=>x.id===f0.device)!;
  const trail=[...evidenceTrail(st.session,st.board),{t:12_000,source:'cli' as const,device:d.name,text:`${f0.rootCause}`}];
  const rv=review(g.ticket,st.board,b,c1.session,'intermediate',trail);assert.ok(rv.rootCauses.length>=1&&rv.proPath.length>=3);assert.ok(Array.isArray(incidentEvents(st.board)));}
 assert.ok(made>=2,'the engine generated incidents');
});

import {labLogins,maskSecrets,dedupePath,setJournalNote} from '../src/learn/academy.ts';
import {buildHowTo,HOWTO_VARIANTS,variantFor} from '../src/learn/howtos.ts';
import {LAB_PRESETS} from '../src/labs.ts';
test('QA v43: lab login shown in the ticket, never in the review; evidence paths deduped; journal note added after the run is saved',()=>{
 const t=TICKETS.find(x=>x.id==='pc2-no-network')!;const st=startTicket(t.id,0);const l=labLogins(t,st.board);
 assert.ok(l.some(x=>x.deviceId==='acc-2'&&x.enable.length>=4),'ACC-2 enable secret offered');const secret=l.find(x=>x.deviceId==='acc-2')!.enable;
 assert.equal(maskSecrets(`enable secret ${secret}`,st.board),'enable secret ••••••');assert.equal(maskSecrets(secret,st.board),'••••••');assert.equal(maskSecrets('username admin secret Other-1'),'username admin secret ••••••');
 const s={...st.session,commands:[{device:'acc-2',line:'enable'},{device:'acc-2',line:secret},{device:'acc-2',line:'show interfaces status'}]};
 const rv=review(t,st.board,st.board,s,'expert');const all=JSON.stringify(rv);assert.ok(!all.includes(secret),'no plain-text password anywhere in the review');assert.ok(rv.yourPath.some(x=>/••••••/.test(x)));
 assert.equal(dedupePath(['PC1','A-SW1','D-SW1','R1','D-SW1','R1','D-SW1']),'PC1 → A-SW1 → D-SW1 → R1 → D-SW1 (loops back to D-SW1)');
 assert.equal(dedupePath(['PC1','A-SW1','D-SW1','Server','D-SW1','A-SW1','PC1'],{dest:'Server'}),'PC1 → A-SW1 → D-SW1 → Server (and back)','a round trip is not a loop');
 assert.equal(dedupePath(['PC1','A-SW1','D-SW1','R1','D-SW1'],{ok:true}),'PC1 → A-SW1 → D-SW1 → R1 (and back)','a working path is never a loop');assert.equal(dedupePath(['A','A','B']),'A → B');
 for(const x of TICKETS){const r=review(x,startTicket(x.id,0).board,startTicket(x.id,0).board,startTicket(x.id,0).session);assert.equal(new Set(r.evidence).size,r.evidence.length,`${x.id}: duplicate evidence`);for(const e of r.evidence.filter(e=>e.startsWith('Path:')))assert.ok((e.match(/→/g)??[]).length<=12,e);}
 let p=emptyAcademy();const sc=scoreSession(t,s,st.board);p=completeTicket(p,t,s,sc,{now:5}).progress;assert.ok(p.xp>0&&p.runs.length===1,'saved without a note');
 p=setJournalNote(p,p.journal[0].id,'Check the port first');assert.equal(p.journal[0].mine,'Check the port first');assert.equal(p.runs.length,1,'adding the note does not record a second run');
});
test('QA v43: dual-ISP how-to and lab offer Cisco / Arista / Juniper / Aruba, each built from planScenario with that vendor',()=>{
 assert.deepEqual(HOWTO_VARIANTS['dual-isp-campus']!.map(v=>v.vendor),['cisco','arista','juniper','aruba']);
 assert.equal(variantFor('dual-isp-campus','Juniper'),'juniper');assert.equal(variantFor('dual-isp-campus','HPE Aruba'),'aruba');assert.equal(variantFor('dual-isp-campus','Arista'),'arista');
 const models=(v?:'arista'|'juniper'|'aruba')=>buildHowTo('dual-isp-campus','simple',v?{vendor:v}:{}).start!().devices.filter(d=>/^D-SW/.test(d.name)).map(d=>String(d.modelKey??d.reference));
 assert.ok(models().every(m=>/^c9/.test(m)));assert.ok(models('juniper').every(m=>/^ex/.test(m)));assert.ok(models('arista').every(m=>/^arista/.test(m)));assert.ok(models('aruba').every(m=>/cx/.test(m)));
 for(const v of ['arista','juniper','aruba']){const l=LAB_PRESETS.find(x=>x.id===`dual-isp-campus-${v}`)!;assert.ok(l,v);const b=l.make();assert.ok(b.devices.some(d=>d.name==='D-SW1'));}
});

import {dropEchoes,logKey} from '../src/learn/academy.ts';
test('QA v43: the Academy log drops console echoes of a state change the event stream already reports',()=>{
 const ev=[{device:'acc-2',t:10_000,port:'GigabitEthernet1/0/1',text:'Dec  8 17:40:01: %LINK-3-UPDOWN: Interface GigabitEthernet1/0/1, changed state to down',mnemonic:'LINK-3-UPDOWN'}];
 const out=['show interfaces status','*Dec  8 17:40:01: %LINK-3-UPDOWN: Interface GigabitEthernet1/0/1, changed state to down','*Dec  8 17:40:02: %LINK-3-UPDOWN: Interface GigabitEthernet1/0/2, changed state to down','Gi1/0/1  notconnect'].join('\n');
 const kept=dropEchoes(out,'acc-2',12_000,ev);
 assert.doesNotMatch(kept,/GigabitEthernet1\/0\/1, changed state/,'the echo of the event is dropped');assert.match(kept,/GigabitEthernet1\/0\/2/,'a different port stays');assert.match(kept,/show interfaces status/);assert.match(kept,/notconnect/);
 assert.match(dropEchoes(out,'acc-1',12_000,ev),/GigabitEthernet1\/0\/1, changed/,'another device keeps it');assert.match(dropEchoes(out,'acc-2',30_000,ev),/GigabitEthernet1\/0\/1, changed/,'outside the window it stays');
 assert.equal(dropEchoes('%LINK-3-UPDOWN: Interface Gi1/0/1, changed state to down','acc-2',10_000,[{...ev[0],port:undefined,mnemonic:undefined}]),'','short and long port names match; mnemonic read from the event text');
 assert.deepEqual(logKey('%OSPF-5-ADJCHG: Process 1, Nbr 2.2.2.2 on GigabitEthernet0/0/0 from FULL to DOWN'),{mnemonic:'OSPF-5-ADJCHG',port:'GigabitEthernet0/0/0'});
 const st=startTicket('pc2-no-network',0);const tr=evidenceTrail(st.session,st.board,[{device:'acc-2',line:'show logging',output:out,t:st.session.startedAt+1}]);assert.ok(tr.every(e=>e.text.length>0));
});

import {perVendorFhrp,HOWTO_META} from '../src/learn/howtos.ts';
import {PARTICIPATION_XP} from '../src/learn/academy.ts';
test('QA v43: first-hop redundancy wording per vendor in the dual-ISP how-to — Cisco says HSRP, Arista/Juniper/Aruba never do',()=>{
 const texts=(v?:'arista'|'juniper'|'aruba')=>{const h=buildHowTo('dual-isp-campus','expert',v?{vendor:v}:{});const b=planScenario('dual-isp-campus',v?{vendor:v} as never:{}).board;
  const checks=h.steps.filter(s=>s.check&&s.phase==='failover').map(s=>{const bb={...b,devices:b.devices.map(d=>d.name==='D-SW2'?{...d,power:false}:d)};return s.check!(bb).detail??'';});
  return JSON.stringify({t:h.title,s:h.summary,st:h.steps.map(s=>({t:s.title,w:s.why,u:s.do.ui,p:s.do.physical,h:s.hints,e:s.expect})),m:h.meta,f:h.facts,c:checks});};
 assert.match(texts(),/HSRP/);
 for(const v of ['arista','juniper','aruba'] as const){const x=texts(v);assert.doesNotMatch(x,/HSRP|show standby|standby \d+ |standby <vlan>/,`${v}: ${(x.match(/.{0,60}(HSRP|standby).{0,40}/)??[''])[0]}`);assert.match(x,/VRRP|VARP/,v);}
 const j=buildHowTo('dual-isp-campus','expert',{vendor:'juniper'});assert.ok(j.steps.some(s=>/show vrrp summary/.test(JSON.stringify(s.do.ui??[]))),'Junos show command in the drill');
 assert.ok(j.steps.filter(s=>s.realGear).every(s=>!/standby/.test(JSON.stringify(s.do.ui))),'real-gear tracking steps in Junos syntax');
 assert.equal(HOWTO_META.find(m=>m.id==='dual-isp-campus')!.realGear.filter(r=>r.vendor).length,4);
 const same={title:'x',steps:[]};assert.equal(perVendorFhrp(same,planScenario('dual-isp-campus').board),same,'Cisco boards keep the text');
});
test('QA v43: giving up records the lesson but earns only participation XP — no streak, no badges',()=>{
 const t=TICKETS.find(x=>x.id==='pc2-no-network')!;const st=startTicket(t.id,0);const sc=scoreSession(t,st.session,st.board);
 const r=completeTicket(emptyAcademy(),t,st.session,sc,{now:Date.UTC(2026,11,1)});assert.equal(r.progress.xp,PARTICIPATION_XP);assert.deepEqual(r.earned,[]);assert.equal(r.progress.streak.days,0);
 assert.equal(r.progress.journal.length,1);assert.equal(r.progress.journal[0].box,0,'comes back tomorrow as a drill');assert.equal(r.progress.runs[0].stars,0);
});

import {whyFor,fhrpOf} from '../src/learn/why.ts';
import {stepWhy} from '../src/learn/howto.ts';
test('QA v43 re-check 2: the gateway Why chip says VRRP/VARP on non-Cisco devices and in non-Cisco how-tos',()=>{
 for(const v of ['arista','juniper','aruba'] as const){const b=planScenario('dual-isp-campus',{vendor:v} as never).board;const d=b.devices.find(x=>x.name==='D-SW1')!;assert.notEqual(fhrpOf(d),'HSRP',v);
  for(const l of ['beginner','intermediate','expert'] as const){const w=whyFor('hsrp',l,d)!;assert.doesNotMatch(w.title+w.why+w.whatIf+w.teaser,/HSRP/,`${v}/${l}: ${w.title} ${w.why}`);assert.match(w.title,/VRRP|VARP/);}
  const h=buildHowTo('dual-isp-campus','expert',{vendor:v});const drill=h.steps.find(s=>/power off D-SW1/.test(s.title))!;assert.ok(drill,'drill step');
  for(const s of h.steps)for(const w of stepWhy(s,'expert',3))assert.doesNotMatch(w.title+w.why+w.whatIf,/HSRP/,`${v}: chip on "${s.title}"`);
  assert.ok(stepWhy(drill,'beginner',3).some(w=>w.topic==='hsrp'&&/VRRP|VARP/.test(w.title)),`${v}: drill chip names the vendor protocol`);}
 const c=planScenario('dual-isp-campus').board.devices.find(x=>x.name==='D-SW1')!;assert.equal(fhrpOf(c),'HSRP');assert.match(whyFor('hsrp','beginner',c)!.title,/HSRP/);assert.match(whyFor('hsrp','beginner')!.title,/HSRP/);
 const vb=whyFor('hsrp','intermediate',undefined,{fhrp:'VARP'})!;assert.match(vb.why,/both switches|Both switches/i);
});
test('QA v43 re-check 2: maintenance ticket — the unreachable coming back is not a loop',()=>{
 const t=TICKETS.find(x=>x.id==='maintenance-half-down')!;const st=startTicket(t.id,0);const r=review(t,st.board,st.board,st.session);
 assert.ok(r.evidence.some(e=>e.startsWith('Path:')),'has a path');for(const e of r.evidence)assert.doesNotMatch(e,/loops back/,e);
 assert.equal(dedupePath(['PC1','A-SW1','D-SW1','A-SW1']),'PC1 → A-SW1 → D-SW1 (stops at D-SW1; the error goes back to PC1)');
 assert.match(dedupePath(['PC1','A-SW1','D-SW1','R1','D-SW1','R1','D-SW1']),/loops back to D-SW1/,'a real loop still says so');
 assert.equal(dedupePath(['PC1','A-SW1','D-SW1','A-SW1','PC1','A-SW1','D-SW1','A-SW1','PC1']),'PC1 → A-SW1 → D-SW1 (stops at D-SW1; the error goes back to PC1)','repeated attempts collapse to one');
});
