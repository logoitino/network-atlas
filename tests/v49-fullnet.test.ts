import test from 'node:test';
import assert from 'node:assert/strict';
import {startMission,doThisStep,missionDone,milestoneState,missions,missionCount,boardOf,cliFor,setGuidance,stepView,revealHint,coachFailure,coachRefused,coachCheck,logMistake,stuckReason,newStuck,noteCliError,syncBoard,type MissionRun} from '../src/learn/mission.ts';
import {lineWhy,linesWithWhy} from '../src/learn/lineWhy.ts';
import {runLiveCli,initialCli} from '../src/manage.ts';
import {runHostCommand} from '../src/hostShell.ts';
import {milestoneSteps} from '../src/learn/mission.ts';
import {createNetRuntime} from '../src/net/engine.ts';
import {emptyAcademy} from '../src/learn/academy.ts';
import type {Board} from '../src/board.ts';

const finish=(run:MissionRun)=>{let n=0;while(!missionDone(run)&&n<1500){const st=milestoneState(run,run.current,{tick:false});if(st.done)for(const c of st.checks)assert.ok(c.ok,`${st.title}: ${c.label} — ${c.detail}`);const r=doThisStep(run);assert.ok(r.did||r.advanced,`stuck at ${st.title}`);run=r.run;n++;}return run;};

test('Build a complete network: chapters by device role, in order, with live checkpoints, listed in the catalogue',()=>{
 const run=startMission('full-network',0);assert.deepEqual(run.defs.map(d=>d.title),['Plan & cabling','Switches','Router','Firewall','Servers & hosts (network side)','Verify end to end & failure drills']);
 for(const d of run.defs.slice(1))assert.ok((d.engine?.length??0)>0,`${d.title} has an engine checkpoint`);
 const b=boardOf(run);const kindOf=(id:string)=>{const s=run.tracks[run.defs[0].scenario??'full-build']!.howto.steps.find(x=>x.id===id)!;return b.devices.find(d=>d.id===s.do.cli?.device)?.kind;};
 for(const [i,k] of [[1,'switch'],[2,'router'],[3,'firewall']] as const)for(const id of run.defs[i].stepIds!){const kk=kindOf(id);if(kk)assert.equal(kk,k,`${run.defs[i].title}: ${id}`);}
 assert.ok(missions().some(m=>m.id==='full-network'&&m.title==='Build a complete network'));assert.equal(missionCount('full-network'),6);
});
for(const g of ['guided','hints','solo'] as const)test(`complete network path completes at the ${g} level with every checkpoint green`,()=>{const run=finish(startMission('full-network',0,{guidance:g}));assert.ok(missionDone(run));assert.equal(run.guidance,g);});
for(const v of ['arista','juniper','paloalto'])test(`complete network path, ${v} variant: completes with every checkpoint green; the edge router has its own chapter`,()=>{const run=startMission('full-network',0,{vendor:v});assert.ok(run.defs.find(d=>d.title==='Router')!.stepIds!.length>0);assert.ok(missionDone(finish(run)));});

test('guidance levels: Guided shows commands with a reason per line; Hints reveals concept then command; Solo shows no step card',()=>{
 let run=startMission('full-network',0);while(!milestoneState(run,run.current,{tick:false}).next?.do.cli)run=doThisStep(run).run;const s=milestoneState(run,run.current,{tick:false}).next!;
 const gv=stepView(run,s)!;assert.ok(gv.lines&&gv.lines.length>2);for(const l of gv.lines!)assert.ok(l.why.length>8,`why for “${l.text}”`);assert.ok(gv.canType);
 run=setGuidance(run,'hints');let hv=stepView(run,s)!;assert.equal(hv.lines,undefined);assert.equal(hv.hintStage,0);assert.doesNotMatch(hv.concept,new RegExp(s.why.slice(0,20).replace(/[.*+?^${}()|[\]\\]/g,'\\$&')));
 run=revealHint(run,s.id);hv=stepView(run,s)!;assert.equal(hv.concept,s.why);assert.equal(hv.lines,undefined);
 run=revealHint(run,s.id);hv=stepView(run,s)!;assert.ok(hv.lines&&hv.lines.length>0);assert.equal(hv.canType,false,'Hints never types for you');
 assert.equal(stepView(setGuidance(run,'solo'),s),undefined);
 // stuck ladder thresholds per level
 let st=newStuck(0);for(const t of [1,2,3])st=noteCliError(st,t*1000);assert.equal(stuckReason(st,4000,'guided'),'cli-errors');assert.equal(stuckReason(st,4000,'hints'),undefined);assert.equal(stuckReason(newStuck(0),5*60_000,'guided'),'no-progress');assert.equal(stuckReason(newStuck(0),5*60_000,'hints'),undefined);assert.equal(stuckReason(newStuck(0),99*60_000,'solo'),undefined);
});
test('a reason for every line: switch, router, firewall and server lines across vendors',()=>{
 for(const l of ['spanning-tree portfast','switchport mode trunk','ip nat inside source list 1 interface Gi0/0/0 overload','ip helper-address 10.0.0.5','set srcintf "lan"','config firewall policy','set protocols ospf area 0 interface ge-0/0/0','ip addr add 10.0.0.10/24 dev eno1','netsh interface ip set address "Ethernet" static 10.0.0.10 255.255.255.0 10.0.0.1','logging server 10.99.0.10','crypto key generate rsa modulus 2048'])assert.notEqual(lineWhy(l),'Part of this step’s configuration.',l);
 assert.equal(linesWithWhy(['configure terminal','','hostname R1','!']).length,2);
});
test('typed lines (not Do this step) advance the chapter: progress comes from the live board',()=>{
 let run=startMission('full-network',0,{guidance:'hints'});while(run.current<2)run=doThisStep(run).run;let st=milestoneState(run,run.current,{tick:false});const before=st.steps.done;
 const s=st.next!;const cli=cliFor(run,s)!;let b:Board=boardOf(run),ses=initialCli;const rt=createNetRuntime();for(const l of cli.lines){const r=runLiveCli(b,cli.device,ses,l,rt);b=r.board;ses=r.session;}
 run=syncBoard(run,b);st=milestoneState(run,run.current);assert.ok(st.steps.done>before,`typed ${s.title}`);
});
test('refused-line coaching: the device error, the recovery for this brand, what the line was for, logged as a lesson',()=>{
 let run=startMission('full-network',0);while(run.current<3)run=doThisStep(run).run;
 const b=boardOf(run);const fw=b.devices.find(d=>d.kind==='firewall')!;const rt=createNetRuntime();let ses=initialCli;
 const r=runLiveCli(b,fw.id,ses,'interface port1',rt);ses=r.session;const f=r.failure??undefined;
 const c=f?coachFailure(f,{run}):coachRefused(b,fw.id,ses,'interface port1',r.output,{run});assert.ok(c,'refused');assert.ok(c!.error.length>0);assert.ok(c!.intent.length>8);assert.match(c!.lesson,/was refused/);
 const sw=b.devices.find(d=>d.kind==='switch')!;const r2=runLiveCli(b,sw.id,initialCli,'enable',rt);const r3=runLiveCli(r2.board,sw.id,r2.session,'confgure terminal',rt);
 const c2=r3.failure?coachFailure(r3.failure,{run}):coachRefused(r2.board,sw.id,r2.session,'confgure terminal',r3.output,{run});if(c2)assert.ok(c2.recovery?.didYouMean||c2.expected||c2.error,'did-you-mean or expected line');
 let p=emptyAcademy();p=logMistake(p,'full-network',c!.lesson,0);p=logMistake(p,'full-network',c!.lesson,1);assert.equal(p.journal.filter(e=>e.ticket==='mistake:full-network').length,1);assert.equal(p.journal.at(-1)!.box,0);
});
test('failed-checkpoint coaching: physical cause first, packet walk, exact fix lines for the brand',()=>{
 let run=startMission('full-network',0);const ix=run.defs.findIndex(d=>d.title.startsWith('Servers'));while(run.current<=ix&&!missionDone(run))run=doThisStep(run).run;
 const b=boardOf(run);const sw=b.devices.find(d=>d.name==='DIST-1')!;const fwId=b.devices.find(d=>d.kind==='firewall')!.id;const c=b.cables.find(x=>(x.a.device===sw.id&&x.b.device===fwId)||(x.b.device===sw.id&&x.a.device===fwId))!;const port=c.a.device===sw.id?c.a.port:c.b.port;
 run=syncBoard(run,{...b,devices:b.devices.map(d=>d.id===sw.id?{...d,disabled:[...d.disabled,port]}:d)});
 const k=coachCheck(run,'intermediate');assert.match(k.text,/shut|down|disabled/i);assert.ok(k.fix&&k.fix.some(f=>f.device===sw.id&&f.lines.some(l=>/no shutdown/.test(l))),JSON.stringify(k.fix));assert.ok(k.lesson.length>10);
});

test('servers chapter: resolver, published service, host firewall, bond check and the client proof — typed in the host shell with real NIC names',()=>{
 let run=startMission('full-network',0);const ix=run.defs.findIndex(d=>d.title.startsWith('Servers'));const steps=milestoneSteps(run,ix);
 for(const k of ['srv:dns','srv:web','srv:fw','srv:bond','srv:pc-web'])assert.ok(steps.some(s=>s.id===k),k);
 assert.ok(steps.find(s=>s.id==='srv:dns')!.do.cli!.lines.some(l=>/resolvectl dns bond0 /.test(l)));assert.ok((run.defs[ix].engine?.length??0)>=2,'server reach checks in the chapter');
 while(run.current<ix)run=doThisStep(run).run;
 // type the server steps by hand in SRV-1's shell (not Do this step), except the firewall: allow SSH only, forgetting the service port
 let b=boardOf(run);const rt=createNetRuntime();const srv=b.devices.find(d=>d.name==='SRV-1')!;
 for(const s of steps.filter(x=>x.do.cli?.device===srv.id&&x.id!=='srv:fw'))for(const l of s.do.cli!.lines)b=runHostCommand(b,rt,srv.id,l).board;
 for(const l of ['ufw default deny incoming','ufw allow 22/tcp','ufw enable'])b=runHostCommand(b,rt,srv.id,l).board;
 const fwStep=steps.find(s=>s.id==='srv:fw')!;const c=fwStep.check!(b);assert.equal(c.ok,false);assert.match(c.detail,/port 80 not allowed/);
 b=runHostCommand(b,rt,srv.id,'ufw allow 80/tcp').board;assert.ok(fwStep.check!(b).ok);
 run=syncBoard(run,b);const st=milestoneState(run,run.current);assert.ok(st.steps.done>=4,`typed server steps tick (${st.steps.done})`);
});

// ---------------------------------------------------------------- full-build v2: Windows Server variant, DHCP relay, ping tolerance
import {pingReached} from '../src/ui/guideRunner.ts';
import {planScenario} from '../src/planner/index.ts';
import {HOWTO_VARIANTS} from '../src/learn/howtos.ts';
test('Windows Server variant: offered in the picker; SRV-1 gets PowerShell steps (Windows firewall rule, NIC team) with a reason per line',()=>{
 assert.ok(HOWTO_VARIANTS['full-build']!.some(v=>v.vendor==='windows'));
 const run=startMission('full-network',0,{vendor:'windows'});const ix=run.defs.findIndex(d=>d.title.startsWith('Servers'));const steps=milestoneSteps(run,ix);
 const fw=steps.find(s=>s.id==='srv:fw')!,team=steps.find(s=>s.id==='srv:bond')!;assert.ok(fw.do.cli!.lines.some(l=>/^New-NetFirewallRule .*-LocalPort 80 -Action Allow/.test(l)));assert.ok(team.do.cli!.lines.includes('Get-NetLbfoTeam'));const web=steps.find(s=>s.id==='srv:web')!;assert.ok(web.do.cli!.lines.includes('Install-WindowsFeature Web-Server -IncludeManagementTools')&&web.do.cli!.lines.includes('Get-Service W3SVC'));
 assert.ok(!steps.some(s=>s.id==='srv:dns'),'Windows sets DNS in its address step (Set-DnsClientServerAddress)');
 for(const s of steps.filter(x=>/SRV-/.test(x.title)))for(const l of s.do.cli?.lines??[])assert.notEqual(lineWhy(l),'Part of this step’s configuration.',l);
});
test('Windows Server variant completes end to end with every checkpoint green',()=>{assert.ok(missionDone(finish(startMission('full-network',0,{vendor:'windows'}))));});
test('DHCP relay is taught: the Switches chapter explains why the gateways relay, and every relay / scope / option / DNS line has its own reason',()=>{
 const run=startMission('full-network',0);const sw=run.defs.find(d=>d.title==='Switches')!;assert.match(sw.why,/relay DHCP instead of serving it/);assert.match(sw.why,/which VLAN/);
 assert.match(lineWhy(' ip helper-address 10.0.10.10')!,/broadcasts stop at the gateway/);
 for(const o of [{},{server:'windows'}])for(const s of planScenario('full-build',o as never).buildGuide??[])if(/SRV-2|DIST-/.test(s.title))for(const l of s.cli??[])if(/helper|Dhcp|Dns|dhcp-|host-record|Forwarder|Zone/i.test(l))assert.doesNotMatch(lineWhy(l)!,/Part of this|guest list|Neat cables/,l);
});
test('first relayed-lease ping: ≥3/4 replies (first lost to ARP) counts as reached on every OS',()=>{
 assert.ok(pingReached('Pinging 8.8.8.8 with 32 bytes of data:\nRequest timed out.\nReply from 8.8.8.8: bytes=32 time=2ms TTL=252\nReply from 8.8.8.8: bytes=32 time=2ms TTL=252\nReply from 8.8.8.8: bytes=32 time=2ms TTL=252'));
 assert.ok(pingReached('.!!!\nSuccess rate is 75 percent (3/4), round-trip min/avg/max = 1/1/2 ms'));assert.ok(pingReached('4 packets transmitted, 3 received, 25% packet loss'));
 assert.equal(pingReached('Request timed out.\nRequest timed out.\nRequest timed out.\nRequest timed out.'),false);
});
test('logMistake tolerates a host with no Academy progress or no journal',()=>{
 for(const p of [undefined,null,{},{xp:5} as never]){const r=logMistake(p as never,'full-network','On IOS, “x” was refused.',0);assert.equal(r.journal.length,1);assert.equal(logMistake(r,'full-network','On IOS, “x” was refused.',1).journal.length,1);}
 assert.equal(logMistake({xp:5} as never,'full-network','L',0).xp,5,'keeps what was there');
});

// ---------------------------------------------------------------- v49 QA P1-4 / P2-8
import type {CliFailure} from '../src/cli/failure.ts';
const atStep=(v:string|undefined,re:RegExp)=>{let run=startMission('full-network',0,v?{vendor:v}:{});let g=0;while(!re.test(milestoneState(run,run.current,{tick:false}).next?.title??'')&&g++<200&&!missionDone(run))run=doThisStep(run).run;return run;};
const fail=(run:MissionRun,line:string,extra:Partial<CliFailure>={}):CliFailure=>{const s=milestoneState(run,run.current,{tick:false}).next!;const c=cliFor(run,s)!;return {line,device:c.device,deviceName:c.deviceName,vendor:'x',mode:'config',error:'% Invalid input detected',...extra};};
test('QA P1-4 A: Juniper edge — an IOS address line is matched to the step’s address line (never the description); a placeholder equivalent is not typed',()=>{
 const run=atStep('juniper',/^EDGE-RTR: Layer 3/);
 const c=coachFailure(fail(run,'ip address 203.0.113.2 255.255.255.252',{recovery:{equivalent:['set interfaces <interface> unit 0 family inet address 203.0.113.2/30'],note:'That is Cisco IOS syntax — on Junos it is:'},intentGuess:{intent:'interface-ip',why:'interface address'}}),{run});
 assert.match(c.expected!,/family inet address 203\.0\.113\.2\/30$/);assert.doesNotMatch(c.expected!,/description/);assert.deepEqual(c.typeLines,[c.expected]);
});
test('QA P1-4 B: Cisco typo `ip addres 10.0.0.1` — no unrelated line; the matching address lines (with their interfaces) and the real purpose',()=>{
 const run=atStep(undefined,/^EDGE-RTR: Layer 3/);const c=coachFailure(fail(run,'ip addres 10.0.0.1',{error:'% Incomplete command.'}),{run});
 assert.equal(c.expected,undefined,'two address lines in the step: no single guess');assert.ok(c.block&&c.block.length>=1&&c.block.every(l=>/ip address/.test(l)),JSON.stringify(c.block));assert.ok(c.block!.every(l=>/^interface \S+ → /.test(l)));
 assert.match(c.intent,/address and subnet/);assert.match(c.note!,/incomplete/);assert.equal(c.typeLines,undefined,'nothing typed without a confident line');
 const d=coachFailure(fail(run,'ip rout 0.0.0.0 0.0.0.0 203.0.113.1'),{run});assert.equal(d.expected,'ip route 0.0.0.0 0.0.0.0 203.0.113.1');
 const e=coachFailure(fail(run,'frobnicate'),{run});assert.equal(e.expected,undefined);assert.ok(e.block&&e.block.length>3,'unknown line: the step’s whole block');assert.match(e.intent,/Not a command/);
});
test('QA P2-8: Linux servers save their settings with NetworkManager; reasons fixed for host default routes and leaving PowerShell',()=>{
 const run=startMission('full-network',0);const ix=run.defs.findIndex(d=>d.title.startsWith('Servers'));const steps=milestoneSteps(run,ix);const p=steps.find(s=>s.id==='persist:srv-1')!;
 assert.ok(p.do.cli!.lines.some(l=>/^nmcli connection add type bond ifname bond0/.test(l)));assert.ok(p.do.cli!.lines.some(l=>/^nmcli connection add type ethernet ifname eno1 master bond0/.test(l)));assert.ok(p.do.cli!.lines.some(l=>/ipv4\.addresses 10\.0\.60\.10\/24/.test(l)));
 assert.equal(p.check!(boardOf(run)).ok,false);assert.ok(p.check!(p.apply!(boardOf(run))).ok);
 assert.match(lineWhy('ip route add default via 10.0.60.1')!,/default gateway/);assert.deepEqual(linesWithWhy(['powershell','Get-NetLbfoTeam','exit']).map(x=>x.why)[2],'Leave PowerShell and return to the command prompt.');
 assert.match(linesWithWhy(['config firewall vip','edit "web"','set extip 203.0.113.11','end']).at(-1)!.why,/close this configuration block/);
});

test('QA P1-4 with the real CLI failure hook: Juniper address line (placeholder filled) and the Cisco typo',()=>{
 for(const [v,typed,want] of [['juniper','ip address 203.0.113.2 255.255.255.252',/family inet address 203\.0\.113\.2\/30$/],[undefined,'ip addres 10.0.0.1',null]] as const){
  const run=atStep(v,/^EDGE-RTR: Layer 3/);const s=milestoneState(run,run.current,{tick:false}).next!;const c=cliFor(run,s)!;let b=boardOf(run),ses=initialCli;const rt=createNetRuntime();
  const pre=v==='juniper'?['configure']:['enable',...(c.shown.filter(x=>x.kind==='password').map(x=>x.text)),'configure terminal','interface GigabitEthernet0/0/0'];for(const l of pre){const r=runLiveCli(b,c.device,ses,l,rt);b=r.board;ses=r.session;}
  const r=runLiveCli(b,c.device,ses,typed,rt);const k=coachRefused(b,c.device,ses,typed,r.output,{run});assert.ok(k,`${v??'cisco'}: refused`);
  if(want){assert.match(k!.typeLines!.join(' '),want);assert.doesNotMatch(k!.typeLines!.join(' '),/description|<interface>/);}
  else{assert.ok(k!.recovery?.didYouMean||k!.block,'a did-you-mean or the matching lines');if(k!.typeLines)for(const l of k!.typeLines)assert.ok(c.lines.map(x=>x.trim()).includes(l)||!/255\.255\.255\.0$/.test(l),`never types an invented value: ${l}`);}
 }
});

test('a password typed at the command prompt is masked in the coaching and the journal lesson',()=>{
 const run=atStep(undefined,/^EDGE-RTR: Layer 3/);const pw=cliFor(run,milestoneState(run,run.current,{tick:false}).next!)!.shown.find(x=>x.kind==='password')!.text;
 const c=coachFailure(fail(run,pw,{error:`Translating "${pw}"...domain server (255.255.255.255)`}),{run});assert.equal(c.line,'••••••••');assert.ok(!JSON.stringify(c).includes(pw));assert.deepEqual(c.typeLines,['enable']);
});
