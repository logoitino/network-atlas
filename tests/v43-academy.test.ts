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
  const devs=f.id==='hsrp20-typo'?['d-sw1','d-sw2']:f.id==='return-route'?['r1','r2']:[f.device];
  for(const id2 of devs){const d=b.devices.find(x=>x.id===id2)!;const params={...(f.fix.params??{})} as Record<string,unknown>;if(f.id==='return-route')params.nextHop=id2==='r1'?'10.1.1.2':'10.1.2.2';if(f.id==='hsrp20-typo'&&id2==='d-sw2')Object.assign(params,{ip:'192.168.2.253',priority:100,preempt:false});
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
