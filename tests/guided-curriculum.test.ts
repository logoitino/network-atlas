import assert from 'node:assert/strict';
import test from 'node:test';
import {DAY_ONE,LADDER,dayOneHowTo,dayOneStart,guideCompletion,markLearn,nextOnLadder,type LearnProgress} from '../src/learn/dayOne.ts';
import {initProgress,assistStep,assistRest,tickProgress} from '../src/learn/howto.ts';
import {linkProblem,reach} from '../src/exercises/kit.ts';
import {recordExerciseProgress} from '../src/exercises/skills.ts';

test('opening an exercise preserves the rest of the learner’s history',()=>{
 const before={exercises:{older:{best:1,completedAt:42,hintsUsed:0,answersShown:0,timeS:12}},learn:{dayOne:['network'],labs:['two-offices'],academy:{runs:[]}},career:{levels:{home:{completedAt:42}}}};
 const after=recordExerciseProgress(before,'secure-ssh',{best:0,completed:false,hintsUsed:0,answersShown:0,timeS:0},100);
 assert.equal(after.learn,before.learn);assert.equal(after.career,before.career);assert.equal(after.exercises.older,before.exercises.older);
 assert.equal(recordExerciseProgress(after,'secure-ssh',{best:1,completed:true,hintsUsed:0,answersShown:0,timeS:20},200).exercises['secure-ssh'].completedAt,200);
});

test('Day one lesson 11 teaches a controlled subnet repair: healthy physical link, broken IP reachability, then a real reply',()=>{
 const h=dayOneHowTo('repair'),b=h.start!(),[fix,verify]=h.steps;
 assert.equal(b.devices.length,2);
 assert.equal(linkProblem(b,'pc1','Cu1'),'');
 assert.equal(reach(b,'pc1','192.168.1.11'),false);
 assert.match(fix.check!(b).detail,/192\.168\.2\.11/);
 assert.ok(verify.onDemand&&!verify.apply,'the last step asks the learner to check the repaired board');
 const r=assistStep(h,initProgress(h,b),b,fix.id);
 assert.ok(r.progress.assisted.has(fix.id));
 assert.equal(fix.check!(r.board).ok,true);
 assert.equal(reach(r.board,'pc1','192.168.1.11'),true);
 assert.equal(verify.check!(r.board).ok,true);
 assert.equal(tickProgress(h,r.progress,r.board).done.has(verify.id),false,'a successful check is not auto-credited');
 const rest=assistRest(h,initProgress(h,b),b);
 assert.equal(rest.progress.done.has(verify.id),false,'even after an assisted repair, the learner must verify it');
 assert.equal(verify.check!(rest.board).ok,true);
 assert.ok(fix.requiresCheck&&verify.requiresCheck);
 assert.equal(verify.check!({...r.board,cables:[]}).ok,false,'correct addresses alone do not prove a working path');
 const duplicate={...r.board,devices:r.board.devices.map(d=>d.id==='pc1'?{...d,net:{...d.net,host:{...d.net!.host!,ip:'192.168.1.11'}}}:d)};
 assert.equal(verify.check!(duplicate).ok,false,'a ping to yourself is not evidence that PC2 replied');
 const missing={...b,devices:b.devices.filter(d=>d.id!=='pc2'),cables:[]};
 for(const attempt of [assistStep(h,initProgress(h,missing),missing,fix.id),assistRest(h,initProgress(h,missing),missing)])assert.equal(attempt.progress.done.has(fix.id),false,'assistance cannot complete a failed check');
 assert.equal(reach(dayOneStart('repair'),'pc1','192.168.1.11'),false,'reopening this lab starts with the same fault');
 assert.equal(DAY_ONE.at(-2)?.id,'repair');
 assert.equal(DAY_ONE.at(-1)?.id,'arp-gateway');
 const beforeRepair=DAY_ONE.filter(l=>l.id!=='repair'&&l.id!=='arp-gateway').reduce((p,l)=>markLearn(p,'dayOne',l.id),{exercises:{}} as LearnProgress);
 assert.equal(nextOnLadder(beforeRepair)?.item.id,'dayone:repair');
 assert.equal(guideCompletion(h,beforeRepair).next?.item.id,'dayone:arp-gateway');
});

test('Day one lesson 12 teaches ARP and default gateway: local router replies, remote fails, repair requires live routed verification',()=>{
 const h=dayOneHowTo('arp-gateway'),b=h.start!(),[fix,verify]=h.steps;
 assert.equal(b.devices.length,4);
 assert.equal(b.cables.length,3);
 assert.equal(linkProblem(b,'pc1','Cu1'),'');
 assert.equal(reach(b,'pc1','192.168.1.1'),true,'local link and ARP to R1 work before the repair');
 assert.equal(reach(b,'pc1','192.168.2.10'),false,'wrong gateway blocks off-subnet traffic');
 assert.match(fix.check!(b).detail,/192\.168\.1\.254/);
 assert.ok(fix.requiresCheck&&verify.requiresCheck&&verify.onDemand&&!verify.apply);
 const r=assistStep(h,initProgress(h,b),b,fix.id);
 assert.equal(fix.check!(r.board).ok,true);
 assert.equal(reach(r.board,'pc1','192.168.2.10'),true);
 assert.equal(verify.check!(r.board).ok,true);
 assert.equal(tickProgress(h,r.progress,r.board).done.has(verify.id),false,'routed verification is never auto-credited');
 const rest=assistRest(h,initProgress(h,b),b);
 assert.equal(rest.progress.done.has(verify.id),false,'bulk assist still requires explicit routed ping check');
 assert.equal(verify.check!({...r.board,cables:r.board.cables.slice(0,2)}).ok,false,'missing remote cable must fail verification');
 const selfPing={...r.board,devices:r.board.devices.map(d=>d.id==='pc1'?{...d,net:{...d.net,host:{...d.net!.host!,ip:'192.168.2.10'}}}:d)};
 assert.equal(verify.check!(selfPing).ok,false,'spoofing PC1 with PC2 IP cannot pass verification');
 const missing={...b,devices:b.devices.filter(d=>d.id!=='pc1'),cables:[]};
 assert.equal(assistStep(h,initProgress(h,missing),missing,fix.id).progress.done.has(fix.id),false);
 const old=DAY_ONE.filter(l=>l.id!=='arp-gateway').reduce((p,l)=>markLearn(p,'dayOne',l.id),{exercises:{}} as LearnProgress);
 assert.equal(nextOnLadder(old)?.item.id,'dayone:arp-gateway');
 assert.equal(guideCompletion(h,old).next?.item.kind,'career');
});

test('the recommended path exposes outcomes, proof and progression, not just a list of titles',()=>{
 const topics=LADDER.flatMap(s=>s.items.map(i=>i.id));
 for(const id of ['dayone:repair','dayone:arp-gateway','exercise:ipv6-slaac','exercise:dhcp-relay','exercise:secure-ssh','exercise:acl-extended','exercise:qos-voice','exercise:ts-fiber-down','howto:bgp-te','howto:mpls-l3vpn','howto:dot1x-nac','howto:multicast-video'])assert.ok(topics.includes(id),id);
 assert.equal(new Set(topics).size,topics.length);
 assert.ok(topics.includes('howto:ai-pod'),'keep guided AI fabric practice available');
 assert.ok(!topics.includes('career:ai-pod'),'the preset-only career entry cannot record a start, so it must not block path completion');
 assert.doesNotMatch(guideCompletion(dayOneHowTo('save')).win,/Day one done/i);
 for(const s of LADDER){assert.ok(s.proof.length>30,s.id);assert.ok(s.blurb.length>30,s.id);}
});
