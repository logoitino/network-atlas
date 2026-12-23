import test from 'node:test';
import assert from 'node:assert/strict';
import {DAY_ONE,dayOneHowTo,dayOneStart} from '../src/learn/dayOne.ts';
import {initProgress,credit,markStep,assistStep,commandMatchesVerifyStep,probeOutputSucceeded,type GuideStep} from '../src/learn/howto.ts';
import {saveStartup} from '../src/cli/startup.ts';
import {currentConfig,runLiveCli,initialCli} from '../src/manage.ts';
import {createNetRuntime} from '../src/net/engine.ts';

test('v71 (James Reid feedback #1): commandMatchesVerifyStep matches real ping/traceroute probes on all 6 Day-One ping lessons and rejects wrong targets or self-pings',()=>{
 // 1. All 6 Day-One ping lessons (4, 5, 6, 8, 11, 12)
 const cases:[string,number,string,string,string][]=[
  ['ping',0,'pc1','ping 192.168.1.11','ping 192.168.1.99'],
  ['switch',2,'pc1','ping 192.168.1.11','ping 192.168.1.99'],
  ['grow',1,'pc1','ping 192.168.1.12','ping 192.168.1.11'],
  ['routing',1,'pc1','ping 192.168.2.10','ping 192.168.1.1'],
  ['repair',1,'pc1','ping 192.168.1.11','ping 192.168.2.11'],
  ['arp-gateway',1,'pc1','ping 192.168.2.10','ping 192.168.1.1'],
 ];
 for(const [lessonId,stepIdx,srcDev,goodCmd,wrongCmd] of cases){
  const h=dayOneHowTo(lessonId);
  let b=dayOneStart(lessonId);
  // Apply earlier steps in the lesson so the board is ready for the ping verification step
  for(let i=0;i<stepIdx;i++){
   const st=h.steps[i];
   if(st.apply)b=st.apply(b);
  }
  const step=h.steps[stepIdx];
  assert.ok(step.onDemand,`${lessonId} step ${stepIdx} should be onDemand`);
  assert.equal(commandMatchesVerifyStep(step,b,srcDev,goodCmd),true,`${lessonId}: "${goodCmd}" on ${srcDev} must match`);
  assert.equal(commandMatchesVerifyStep(step,b,srcDev,`${goodCmd.replace(/^ping /,'ping -n 4 ')}`),true,`${lessonId}: ping with count flag must match`);
  assert.equal(commandMatchesVerifyStep(step,b,srcDev,wrongCmd),false,`${lessonId}: wrong target "${wrongCmd}" must NOT match`);
  assert.equal(commandMatchesVerifyStep(step,b,'pc2',goodCmd),false,`${lessonId}: pinging from destination pc2 must NOT match`);
  assert.equal(commandMatchesVerifyStep(step,b,srcDev,'ipconfig'),false,`${lessonId}: non-probe command ipconfig must NOT match`);
  assert.equal(commandMatchesVerifyStep(step,b,srcDev,goodCmd,"'ping' is not recognized as an internal or external command"),false,`${lessonId}: unrecognized OS flag output must NOT match`);
  assert.equal(commandMatchesVerifyStep(step,b,srcDev,goodCmd,'Reply from 192.168.1.1: TTL expired in transit.\nPackets: Sent = 4, Received = 0, Lost = 4 (100% loss)'),false,`${lessonId}: TTL-expired 100% loss output must NOT match`);
  assert.equal(commandMatchesVerifyStep(step,b,srcDev,goodCmd,'Reply from 192.168.1.11: bytes=32 time<1ms TTL=128\nPackets: Sent = 4, Received = 4, Lost = 0 (0% loss)'),true,`${lessonId}: real echo reply output must match`);

  // Once matched and checked, learner gets full hands-on credit (`mine === 1` on single-step ping, or +1 on multi-step)
  const p0=initProgress(h,b);
  assert.equal(p0.done.has(step.id),false,`${lessonId}: ping step must not be pre-completed before ping runs`);
  assert.equal(step.check!(b).ok,true,`${lessonId}: board check passes once ping runs`);
  const p1=markStep(p0,step.id,true);
  assert.equal(p1.done.has(step.id),true);
  assert.ok(credit(h,p1).mine>=1,`${lessonId}: learner must receive hands-on credit ("by you")`);
 }
});

test('v71 (James Reid feedback #2): Day-One Lesson 10 (save) keeps unsaved router state on load ("0 of 1 done"), never pre-marks "0 by you", and credits "1 by you" on write memory',()=>{
 const h=dayOneHowTo('save');
 assert.equal(h.keepUnsaved,true,'Day-One Lesson 10 must opt out of Builder asSaved() normalization');
 const b0=h.start!();
 const r0=b0.devices.find(d=>d.kind==='router')!;
 assert.equal(r0.net?.saved,false,'Router R1 must start with unsaved running-config changes');

 // Reproduce what Builder.replace() previously did without keepUnsaved: asSaved() forced saved=true -> "1 of 1 done · 0 by you"
 const brokenBoard={...b0,devices:b0.devices.map(d=>d.id===r0.id?{...d,net:saveStartup(d,{startup:currentConfig(d)})}:d)};
 const brokenProg=initProgress(h,brokenBoard);
 assert.deepEqual(credit(h,brokenProg),{mine:0,assisted:0,total:0,done:1,all:1});

 // With keepUnsaved honored on b0, Lesson 10 starts at 0 of 1 done with total=1 available to the learner
 const p0=initProgress(h,b0);
 assert.equal(p0.done.size,0);
 assert.equal(p0.pre.size,0);
 assert.deepEqual(credit(h,p0),{mine:0,assisted:0,total:1,done:0,all:1});

 // Running `copy running-config startup-config` (or `write memory`) on R1 satisfies the step and awards "1 of 1 done · 1 by you"
 const rt=createNetRuntime();
 const savedRes=runLiveCli(b0,r0.id,{...initialCli},'copy running-config startup-config',rt);
 assert.equal(h.steps[0].check!(savedRes.board).ok,true);
 const p1=markStep(p0,h.steps[0].id,true);
 assert.deepEqual(credit(h,p1),{mine:1,assisted:0,total:1,done:1,all:1});

 // Confirm no Day-One lesson starts with all steps pre-done (`0 by you`)
 for(const l of DAY_ONE){
  const lh=dayOneHowTo(l.id),lb=lh.start!();
  const lp=initProgress(lh,lb),cr=credit(lh,lp);
  assert.ok(lp.done.size<lh.steps.length,`${l.id}: must not start already done`);
  assert.ok(cr.total>=1,`${l.id}: must have >=1 creditable step for the learner`);
 }

 // Loopback, self-hostname, PAN-OS `ping host`, Ciena `ping ip destination`, and boolean flag parsing checks
 const b4=dayOneHowTo('ping').start!();
 const genericVerify:GuideStep={id:'v1',phase:'verify',title:'Verify connectivity with ping',why:'',do:{ui:['Run ping to the peer']},onDemand:true,check:()=>({ok:true,detail:'ok'})};
 for(const selfCmd of ['ping 127.0.0.1','ping localhost','ping ::1','ping PC1','ping 192.168.1.10']){
  assert.equal(commandMatchesVerifyStep(genericVerify,b4,'pc1',selfCmd),false,`self-ping "${selfCmd}" must be rejected`);
 }
 assert.equal(commandMatchesVerifyStep(dayOneHowTo('ping').steps[0],b4,'pc1','ping host 192.168.1.11'),true);
 assert.equal(commandMatchesVerifyStep(dayOneHowTo('ping').steps[0],b4,'pc1','ping ip destination 192.168.1.11'),true);
 const flagStep:GuideStep={id:'v2',phase:'verify',title:'Test continuous ping',why:'',do:{ui:['Run ping -t 192.168.1.11']},onDemand:true,check:()=>({ok:true,detail:'ok'})};
 assert.equal(commandMatchesVerifyStep(flagStep,b4,'pc1','ping 192.168.1.99'),false,'boolean -t flag must not swallow expected target');
 assert.equal(commandMatchesVerifyStep(flagStep,b4,'pc1','ping 192.168.1.11'),true);
 assert.equal(probeOutputSucceeded('ping -c 4 192.168.1.11',"'ping' is not recognized as an internal or external command"),false);
 // Windows ICMP unreachable (`Received = 4`) and failed Windows `tracert` (`Trace complete.`) must be rejected
 assert.equal(probeOutputSucceeded('ping 192.168.2.10','Reply from 192.168.1.1: Destination net unreachable.\n\nPing statistics for 192.168.2.10:\n    Packets: Sent = 4, Received = 4, Lost = 0 (0% loss),'),false);
 assert.equal(probeOutputSucceeded('tracert 192.168.2.10','  1     *        *        *     Request timed out.\n  (trace stopped after 4 silent hops)\n\nTrace complete.'),false);
 assert.equal(probeOutputSucceeded('tracert 192.168.2.99','  1    <1 ms    <1 ms    <1 ms  192.168.1.1\n  2    <1 ms     *        *     192.168.1.1 reports: Destination host unreachable.\n\nTrace complete.'),false);
 // Succeeding Windows `tracert`, Linux `traceroute`, and Cisco IOS `traceroute` must all be accepted
 assert.equal(probeOutputSucceeded('tracert 192.168.2.10','  1    <1 ms    <1 ms    <1 ms  192.168.1.1\n  2    <1 ms    <1 ms    <1 ms  192.168.2.10\n\nTrace complete.'),true);
 assert.equal(probeOutputSucceeded('traceroute 192.168.2.10','traceroute to 192.168.2.10 (192.168.2.10), 30 hops max, 60 byte packets\n 1  192.168.1.1 (192.168.1.1)  0.567 ms  0.412 ms  0.398 ms\n 2  192.168.2.10 (192.168.2.10)  0.846 ms  0.711 ms  0.695 ms'),true);
 assert.equal(probeOutputSucceeded('traceroute 192.168.2.10','Type escape sequence to abort.\nTracing the route to 192.168.2.10\n  1 192.168.1.1 2 msec 1 msec 1 msec\n  2 192.168.2.10 3 msec 1 msec 1 msec'),true);
 // Intermediate-stop traceroute (stopping at 192.168.1.1 without reaching 10.99.99.99) must be rejected
 assert.equal(probeOutputSucceeded('traceroute 10.99.99.99','traceroute to 10.99.99.99 (10.99.99.99), 30 hops max, 60 byte packets\n 1  192.168.1.1 (192.168.1.1)  0.412 ms  0.388 ms  0.371 ms'),false);
 // IOS XR `ping ipv4`, Linux `traceroute -n`, `ping -M do -s 1000`, and `ping -t 64` flag combinations must parse target cleanly
 assert.equal(commandMatchesVerifyStep(dayOneHowTo('ping').steps[0],b4,'pc1','ping ipv4 192.168.1.11'),true);
 assert.equal(commandMatchesVerifyStep(dayOneHowTo('ping').steps[0],b4,'pc1','traceroute -n 192.168.1.11'),true);
 assert.equal(commandMatchesVerifyStep(dayOneHowTo('ping').steps[0],b4,'pc1','ping -M do -s 1000 192.168.1.11'),true);
 assert.equal(commandMatchesVerifyStep(dayOneHowTo('ping').steps[0],b4,'pc1','ping -t 64 192.168.1.11'),true);
 // Step-text symmetry: `ping -t 128 <ip>`, `traceroute -n <ip>`, `tracepath -n <ip>`, and Junos `run show ...` in step instructions
 const ttlStep:GuideStep={id:'v3',phase:'verify',title:'TTL check',why:'',do:{cli:{device:'pc1',lines:['ping -t 128 192.168.1.11'],shell:'host'}},onDemand:true,check:()=>({ok:true,detail:'ok'})};
 assert.equal(commandMatchesVerifyStep(ttlStep,b4,'pc1','ping -t 128 192.168.1.11'),true);
 assert.equal(commandMatchesVerifyStep(ttlStep,b4,'pc1','ping -t 128 192.168.1.99'),false);
 const trnStep:GuideStep={id:'v4',phase:'verify',title:'No-DNS trace',why:'',do:{ui:['Run traceroute -n 192.168.1.11']},onDemand:true,check:()=>({ok:true,detail:'ok'})};
 assert.equal(commandMatchesVerifyStep(trnStep,b4,'pc1','traceroute -n 192.168.1.11'),true);
 assert.equal(commandMatchesVerifyStep(trnStep,b4,'pc1','traceroute -n 192.168.1.99'),false);
 const junosStep:GuideStep={id:'v5',phase:'verify',title:'Check OSPF',why:'',do:{cli:{device:'pc1',lines:['run show ospf neighbor']}}};
 assert.equal(commandMatchesVerifyStep(junosStep,b4,'pc1','run show ospf neighbor'),true);
 assert.equal(commandMatchesVerifyStep(junosStep,b4,'pc1','show ospf neighbor'),true);
 void assistStep;
});
