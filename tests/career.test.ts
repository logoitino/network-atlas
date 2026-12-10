import {budget} from './timing.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {CAREER_LEVELS,levelStatus,nextLevel,isUnlocked,recordLevel,levelQuiz,startDrill,careerLevel,type CareerProgress} from '../src/learn/career.ts';
import {EXERCISES} from '../src/exercises/index.ts';
import {SKILLS} from '../src/exercises/skills.ts';
import {QUIZ} from '../src/learn/quiz.ts';
import {planNetwork,defaultRequest} from '../src/planner/index.ts';
import {gb300Nvl72PodPreset} from '../src/presets.ts';
import type {Board} from '../src/board.ts';

const built:Record<string,Board>={};
const boardFor=(id:string,unconfigured=false)=>{const L=careerLevel(id)!;const k=`${id}:${unconfigured}`;if(!built[k])built[k]=L.start.kind==='planner'?planNetwork(defaultRequest(L.start.tier),{unconfigured}).board:gb300Nvl72PodPreset();return built[k];};

test('six levels, Home → AI pod, each fully specified',()=>{
 assert.deepEqual(CAREER_LEVELS.map(l=>l.id),['home','small-business','commercial','enterprise','data-center','ai-pod']);
 assert.deepEqual(CAREER_LEVELS.map(l=>l.n),[1,2,3,4,5,6]);
 assert.equal(new Set(CAREER_LEVELS.map(l=>l.badge.id)).size,6);
 for(const l of CAREER_LEVELS){
  assert.ok(l.objectives.length>=3,`${l.id} objectives`);assert.equal(new Set(l.objectives.map(o=>o.id)).size,l.objectives.length);
  for(const o of l.objectives)assert.ok(o.label&&o.why,`${l.id}/${o.id}`);
  assert.ok(l.concepts.length>=3,`${l.id} concepts`);
  for(const c of l.concepts){if(c.exercise)assert.ok(EXERCISES.some(e=>e.id===c.exercise),`${l.id}: unknown exercise ${c.exercise}`);if(c.skill)assert.ok(SKILLS[c.skill],`${l.id}: unknown skill ${c.skill}`);}
  for(const t of l.quiz)assert.ok(QUIZ[t],`${l.id}: unknown quiz topic ${t}`);
  assert.ok(l.drill.title&&l.drill.scenario&&l.drill.look&&l.drill.fix&&l.drill.cause,`${l.id} drill`);
  assert.ok(l.next.length>30&&l.summary.length>30&&/^M/.test(l.badge.icon),`${l.id} texts`);
  assert.ok(l.start.kind==='planner'?l.start.unconfigured:true);
 }
});

test('objectives are checked from the board: unconfigured builds start incomplete, designed builds pass most objectives',()=>{
 for(const l of CAREER_LEVELS){
  const t0=performance.now();const s=levelStatus(boardFor(l.id),undefined,l);const ms=performance.now()-t0;
  assert.equal(s.total,l.objectives.length);assert.ok(ms<budget(3000),`${l.id} took ${ms.toFixed(0)} ms`);
  for(const o of s.objectives)assert.ok(o.detail.length>5,`${l.id}/${o.id} needs a detail`);
  if(l.start.kind==='planner'){const u=levelStatus(boardFor(l.id,true),undefined,l);assert.equal(u.complete,false,`${l.id}: unconfigured build must not be complete`);assert.ok(u.done<s.done||s.done===0,`${l.id}: configuring improves the score (${u.done} → ${s.done})`);}
 }
 assert.equal(levelStatus(boardFor('small-business'),undefined,'small-business').complete,true,'the planner\'s small-business design meets every objective');
});

test('home level completes once the learner secures the Wi-Fi',()=>{
 let b=boardFor('home');const before=levelStatus(b,undefined,'home');const secure=before.objectives.find(o=>o.id==='secure')!;
 if(!secure.ok){// the learner sets up WPA3 Wi-Fi on the access point (Config tab)
  b={...b,devices:b.devices.map(d=>d.kind==='ap'?{...d,net:{...d.net,ssids:[{name:'HOME',vlan:1,security:'wpa3' as const,psk:'Str0ng!Lab'}]}}:d)};
  assert.equal(levelStatus(b,undefined,'home').objectives.find(o=>o.id==='secure')!.ok,true);
  const open={...b,devices:b.devices.map(d=>d.kind==='ap'?{...d,net:{...d.net,ssids:[{name:'HOME',vlan:1,security:'open' as const}]}}:d)};assert.match(levelStatus(open,undefined,'home').objectives.find(o=>o.id==='secure')!.detail,/HOME is open/);}
 const after=levelStatus(b,undefined,'home');assert.equal(after.complete,true,after.objectives.filter(o=>!o.ok).map(o=>o.detail).join(' | '));
});

test('failure drills: board fallback breaks something measurable; runtime inject is preferred when present',()=>{
 const home=careerLevel('home')!,b=boardFor('home');
 const d=startDrill(b,undefined,home);assert.equal(d.injected,'board');assert.notDeepEqual(d.board,b);
 assert.equal(levelStatus(d.board,undefined,home).objectives.find(o=>o.id==='internet')!.ok,false,'unplugging the WAN takes the internet down');
 for(const l of CAREER_LEVELS){const r=startDrill(boardFor(l.id),undefined,l);assert.ok(r.injected==='board'||r.injected==='none');if(r.injected==='board')assert.notDeepEqual(r.board,boardFor(l.id),l.id);}
 let called='';const rt={inject:(bb:Board,cause:string)=>{called=cause;return {...bb,devices:bb.devices.slice(1)};}} as never;
 const r=startDrill(b,rt,home);assert.equal(r.injected,'runtime');assert.equal(called,home.drill.cause);assert.equal(r.board.devices.length,b.devices.length-1);
});

test('progress: levels unlock in order, completion records a badge, nextLevel advances',()=>{
 let p:CareerProgress={exercises:{}};
 assert.equal(nextLevel(p)?.id,'home');assert.ok(isUnlocked(p,'home'));assert.ok(!isUnlocked(p,'small-business'));
 const partial={level:'home' as const,objectives:[{id:'internet',label:'',ok:true,detail:''},{id:'dhcp',label:'',ok:false,detail:''}],done:1,total:2,complete:false};
 p=recordLevel(p,partial,{now:1});assert.deepEqual(p.career!.levels.home!.objectives,['internet']);assert.equal(p.career!.levels.home!.completedAt,undefined);assert.equal(p.career!.current,'home');
 const full={...partial,objectives:partial.objectives.map(o=>({...o,ok:true})),done:2,complete:true};
 p=recordLevel(p,full,{now:2,quizScore:2,drillPassed:true});const h=p.career!.levels.home!;
 assert.equal(h.completedAt,2);assert.equal(h.badge,'home-installer');assert.equal(h.startedAt,1);assert.equal(h.quizScore,2);assert.ok(h.drillPassed);
 assert.equal(p.career!.current,'small-business');assert.equal(nextLevel(p)?.id,'small-business');assert.ok(isUnlocked(p,'small-business'));assert.ok(!isUnlocked(p,'commercial'));
 p=recordLevel(p,partial,{now:3,quizScore:1});assert.equal(p.career!.levels.home!.completedAt,2,'completion is never lost');assert.equal(p.career!.levels.home!.quizScore,2,'best quiz score kept');
 assert.deepEqual(p.exercises,{},'exercise progress untouched');
 for(const l of CAREER_LEVELS)p=recordLevel(p,{level:l.id,objectives:[],done:0,total:0,complete:true},{now:9});
 assert.equal(nextLevel(p),undefined);assert.equal(p.career!.current,undefined);
});

test('level quiz: 3 distinct questions, deterministic',()=>{
 for(const l of CAREER_LEVELS){const a=levelQuiz(l,0),b=levelQuiz(l.id,0);assert.equal(a.length,3,l.id);assert.equal(new Set(a.map(q=>q.q)).size,3);assert.deepEqual(a,b);}
 assert.notDeepEqual(levelQuiz('home',0),levelQuiz('home',1));
});

import {board,dev,host,wire} from '../src/exercises/kit.ts';
test('guest objective resolves wireless guests through their SSID → VLAN (and still wired ports)',()=>{
 const home=boardFor('home');const wifiGuest=home.devices.find(d=>/guest/i.test(d.name)&&d.net?.wifi&&!home.cables.some(c=>c.a.device===d.id||c.b.device===d.id));
 const g=levelStatus(home,undefined,'small-business').objectives.find(o=>o.id==='guest')!;
 if(wifiGuest){assert.equal(g.ok,true,g.detail);assert.match(g.detail,new RegExp(wifiGuest.name.replace(/[()]/g,'.')));assert.match(g.detail,/on "|Wi-Fi "/);}
 // Minimal lab: an AP with CORP (VLAN 10) and GUEST (VLAN 30) SSIDs, a wireless guest and a wired LAN PC, no isolation → leak reported.
 const LAN='255.255.255.0';
 const b=board([dev('r1','router','R1',500,100,{net:{ifaces:{Cu1:{sub:{'10':{vlan:10,ip:'10.0.10.1',mask:LAN},'30':{vlan:30,ip:'10.0.30.1',mask:LAN}}}}}}),
  dev('sw','switch','SW1',500,260,{portProfiles:{Cu24:{mode:'trunk',allowed:[10,30]},Cu2:{mode:'trunk',allowed:[10,30]},Cu1:{mode:'access',vlan:10}},net:{vlans:{'10':'CORP','30':'GUEST'}}}),
  dev('ap','ap','AP1',700,400,{net:{host:{mode:'static',ip:'10.0.10.5',mask:LAN,gateway:'10.0.10.1'},ssids:[{name:'CORP',vlan:10,security:'wpa3',psk:'Str0ng!Lab'},{name:'GUEST',vlan:30,security:'wpa2',psk:'Gu3st!Lab'}]}}),
  host('pc1','PC1',300,450,'10.0.10.11',LAN,'10.0.10.1'),
  dev('gl','workstation','GUEST-LAPTOP',800,520,{net:{host:{mode:'static',ip:'10.0.30.20',mask:LAN,gateway:'10.0.30.1'},wifi:{ssid:'GUEST',psk:'Gu3st!Lab'}}}),
 ],[wire('u','sw','Cu24','r1','Cu1','cat6-ethernet'),wire('a','ap','Cu1','sw','Cu2','cat6a-ethernet'),wire('p','pc1','Cu1','sw','Cu1','cat6-ethernet')]);
 const leak=levelStatus(b,undefined,'small-business').objectives.find(o=>o.id==='guest')!;
 assert.equal(leak.ok,false);assert.match(leak.detail,/GUEST-LAPTOP .*can reach PC1/,leak.detail);
 // Wrong PSK → the guest never associates; the check says why instead of claiming isolation.
 const bad={...b,devices:b.devices.map(d=>d.id==='gl'?{...d,net:{...d.net,wifi:{ssid:'GUEST',psk:'wrong'}}}:d)};
 const why=levelStatus(bad,undefined,'small-business').objectives.find(o=>o.id==='guest')!;assert.equal(why.ok,false);assert.match(why.detail,/cannot join Wi-Fi "GUEST"|Put a guest device/);
});

test('v33 A4/A8: "Do the rest for me" completes the level as guided (no badge); hands-on upgrade; scoring only on the loaded level',async()=>{
 const c=await import('../src/learn/career.ts');
 const done={level:'home' as const,objectives:[],done:0,total:0,complete:true};
 let p:import('../src/learn/career.ts').CareerProgress={exercises:{}};
 assert.equal(c.levelLive(p,'home'),false,'not started → goals only');
 p=c.startLevel(p,'home',1);assert.equal(c.levelLive(p,'home'),true);assert.equal(c.levelLive(p,'small-business'),false,'level 2 is not scored on the home board');
 p=c.recordLevel(p,done,{now:2,assistedSteps:24,totalSteps:26});
 assert.equal(p.career!.levels.home!.completedAt,2,'level completes (next unlocks)');assert.equal(c.badgeEarned(p,'home'),false,'auto-run does not earn the badge');
 assert.equal(p.career!.levels.home!.guided,true);assert.deepEqual(c.byYou(p,'home'),{done:2,total:26});
 assert.match(c.completionNotice(p,'home'),/guided.*2 of 26 steps done by you.*[Rr]ebuild/);
 assert.equal(c.nextLevel(p)?.id,'small-business');assert.equal(c.levelLive(p,'small-business'),false,'CTA says Start level until its lab is loaded');
 // replay hands-on
 p=c.startLevel(p,'home',3);p=c.recordLevel(p,done,{now:4,assistedSteps:3,totalSteps:26});
 assert.equal(c.badgeEarned(p,'home'),true);assert.equal(p.career!.levels.home!.guided,undefined);assert.match(c.completionNotice(p,'home'),/badge "Home/);
 // legacy callers without step counts keep earning the badge
 let q:import('../src/learn/career.ts').CareerProgress={exercises:{}};q=c.recordLevel(q,done,{now:5});assert.equal(c.badgeEarned(q,'home'),true);
});
