import test from 'node:test';
import assert from 'node:assert/strict';
import {fromBuildSteps,fromExercise,fromActivity,fromBringup,fromProcedure,initProgress,tickProgress,assistStep,assistRest,careerScore,failCheck,credit,currentStep,toBuildSteps,stepsFor,phaseTitle,PHASE_TITLES,type HowTo} from '../src/learn/howto.ts';
import {HOWTO_META,buildHowTo,howToCards,filterCards,HOWTO_VENDORS,sdwanSteps,variantFor} from '../src/learn/howtos.ts';
import {make,ports} from '../src/board.ts';
import {initialCli,runLiveCli} from '../src/manage.ts';
import {cliName} from '../src/cli/common.ts';
import {learnerWifi} from '../src/net/wifiClient.ts';
import {dcHowTo,expertIssues,spaceName,dewPointC} from '../src/learn/dcGuide.ts';
import {SCENARIO_IDS,planScenario,type ScenarioId} from '../src/planner/index.ts';
import {EXERCISES} from '../src/exercises/index.ts';
import {activityFromExercise,evalCheck} from '../src/learn/activity.ts';
import {PROCEDURES,resolveStepTarget,checkStep} from '../src/learn/procedures.ts';
import {addDcSite,withDc} from '../src/dc/model.ts';
import {setFacility} from '../src/dc/facility.ts';
import {bringup,applyBringupFix} from '../src/dc/bringup.ts';
import {runRemainingSteps} from '../src/ui/guideRunner.ts';
import {createNetRuntime} from '../src/net/engine.ts';
import {applianceModels} from '../src/references.ts';
import type {Board} from '../src/board.ts';

const empty=()=>({version:1,devices:[],racks:[],cables:[]}) as unknown as Board;

test('howto adapters: build guide, exercise, procedure, activity, bring-up all become guide steps with live checks',()=>{
 const ex=EXERCISES.find(e=>e.id==='vlans-access')!,h=fromExercise(ex);const b=h.start!();
 assert.equal(h.steps.length,ex.tasks.length);assert.ok(h.steps.every(s=>s.check&&s.target));assert.ok(h.steps.some(s=>!s.check!(b).ok),'starts incomplete');
 const p=PROCEDURES.find(x=>x.id==='swap-psu')??PROCEDURES[0],hp=fromProcedure(p,resolveStepTarget as never,checkStep as never);assert.equal(hp.steps.length,p.steps.length);
 const a=activityFromExercise(ex),ha=fromActivity(a,(bb,c)=>evalCheck(bb,c));assert.equal(ha.steps.length,a.items.length);assert.ok(ha.steps.every(s=>s.check));
 const {board,siteId}=addDcSite(empty(),'DC1');const bs=fromBringup(bringup(board,siteId),siteId,applyBringupFix,bringup);assert.ok(bs.length>10);assert.ok(bs.every(s=>typeof s.target==='object'&&s.target.kind==='dc'));
 const pl=planScenario('home',{},{unconfigured:true});const gs=fromBuildSteps(pl.buildGuide??[]);assert.equal(gs.length,(pl.buildGuide??[]).length);
});

test('howto progress: steps already true at the start are never credited; "Do it for me" counts as assisted; failed checks raise the hint level',()=>{
 const h:HowTo={id:'t',title:'t',scenario:'t',level:'beginner',mode:'simple',summary:'',phases:[],steps:[
  {id:'a',phase:'x',title:'already',why:'',do:{},check:()=>({ok:true,detail:''})},
  {id:'b',phase:'x',title:'by me',why:'',do:{},check:bb=>({ok:bb.devices.length>0,detail:''})},
  {id:'c',phase:'x',title:'for me',why:'',do:{},check:bb=>({ok:bb.racks.length>0,detail:''}),apply:bb=>({...bb,racks:[{id:'r',name:'R'} as never]})},
  {id:'d',phase:'x',title:'real',why:'',do:{},realGear:true}]};
 let b=empty(),p=initProgress(h,b);assert.deepEqual([...p.pre],['a']);assert.equal(currentStep(h,p)?.id,'b');
 b={...b,devices:[{id:'x'} as never]};p=tickProgress(h,p,b);const r=assistStep(h,p,b,'c');p=r.progress;
 assert.deepEqual(credit(h,p),{mine:1,assisted:1,total:2,done:3,all:4});
 let q=failCheck(p,'b',2);assert.equal(q.hint.b,1);q=failCheck(q,'b',2);assert.equal(q.hint.b,2);q=failCheck(failCheck(q,'b',2),'b',2);assert.equal(q.hint.b,3);
 const bs=toBuildSteps(h,b);assert.equal(bs.length,4);assert.match(bs[3].title,/on real gear/);assert.equal(bs[3].check,undefined);
});

test('how-to library: every planner scenario has teaching content; cards filter by level, vendor, category and text',()=>{
 assert.deepEqual(HOWTO_META.map(m=>m.id).sort(),[...SCENARIO_IDS].sort());
 for(const m of HOWTO_META){assert.ok(m.faults.length>=2||m.id==='home'||m.faults.length>=1,m.id);assert.ok(m.routing&&m.security,m.id);for(const f of m.faults)assert.ok(f.title&&f.symptom&&f.fix);}
 const cards=howToCards();assert.equal(cards.length,SCENARIO_IDS.length);
 assert.ok(filterCards(cards,{level:'beginner'}).every(c=>c.level==='beginner'));
 assert.deepEqual(filterCards(cards,{vendor:'Fortinet'}).map(c=>c.id).includes('sdwan-branch'),true);
 assert.ok(filterCards(cards,{category:'Data center'}).every(c=>c.category==='Data center'));
 assert.deepEqual(filterCards(cards,{q:'ipsec'}).map(c=>c.id).sort(),['dr-pair','multisite-vpn','sdwan-branch']);
 assert.ok(HOWTO_VENDORS.includes('Arista'));
});

const CATALOG=new Set(Object.values(applianceModels).flat().map(m=>m.key));
for(const id of ['home','small-office'] as ScenarioId[])test(`how-to ${id}: catalog hardware, targets for every hands-on step, and typing the guide rebuilds it with every check ticked`,()=>{
 const h=buildHowTo(id,'expert'),b0=h.start!();
 for(const d of b0.devices)if(d.modelKey)assert.ok(CATALOG.has(String(d.modelKey))||/^(isp|unmanaged)/.test(String(d.modelKey)),`${id}: ${d.name} uses ${d.modelKey}`);
 assert.equal(h.steps.filter(s=>s.realGear).length,HOWTO_META.find(m=>m.id===id)!.realGear.length);
 assert.ok(h.steps.filter(s=>['rack','cable','console','base','l2','l3','endpoints'].includes(s.phase)).every(s=>s.target),'Show me for every hands-on step');
 assert.ok(h.facts.topology.length===b0.devices.length&&h.facts.topology.every(r=>r.model&&r.role));
 const p=initProgress(h,b0),r=runRemainingSteps(b0,planScenario(id,{},{unconfigured:true}).buildGuide??[],new Set(),createNetRuntime(),new Map());
 assert.deepEqual(r.problems,[]);const p2=tickProgress(h,p,r.board);
 assert.deepEqual(h.steps.filter(s=>s.check&&!s.realGear&&!p2.done.has(s.id)).map(s=>s.title),[]);
 assert.ok(credit(h,p2).total>0&&credit(h,p2).total<h.steps.length,'pre-done steps are excluded from scoring');
});

test('DC guide: spaces named by TIA-942 role, ~20 simple / ~70 expert steps, and "Do it for me" on every step finishes the build',()=>{
 const {board,siteId}=addDcSite(empty(),'DC1');const h=dcHowTo(board,siteId,'expert');
 const s=stepsFor(h,'simple').length,e=stepsFor(h,'expert').length;assert.ok(s>=16&&s<=26,`simple ${s}`);assert.ok(e>=60&&e<=90,`expert ${e}`);
 assert.ok(h.steps.every(x=>typeof x.target==='object'&&x.target.kind==='dc'),'Show me opens the DC view');
 const sn=board.racks.map(r=>spaceName(board,r.id)!);assert.ok(sn.some(x=>x.tia==='MDA'&&x.local==='MDF-1'));assert.ok(sn.some(x=>x.tia==='EDA'));assert.match(sn[0].fs,/^\d[A-Z]$/);
 let b=board;const p=initProgress(h,b);for(const x of stepsFor(h,'expert'))if(x.apply&&!p.done.has(x.id))b=x.apply(b);
 const p2=tickProgress(h,p,b);assert.deepEqual(stepsFor(h,'expert').filter(x=>x.check&&!p2.done.has(x.id)).map(x=>`${x.title}: ${x.check!(b).detail}`),[]);
 assert.deepEqual(expertIssues(b,siteId),[],'all six expert checks pass after the guide');
});

test('DC expert checks: ceiling, caster load, EPO, humidity/dew point, UPS ride-through vs generator start, anchors',()=>{
 const {board,siteId}=addDcSite(empty(),'DC1');
 let b=withDc(board,siteId,m=>{for(const h of m.halls)h.ceilingM=2.7;});assert.ok(expertIssues(b,siteId).some(i=>i.id.startsWith('x-ceiling')&&i.severity==='error'));
 b=setFacility(board,siteId,f=>{f.seismic={...f.seismic,zone:'4'};});assert.ok(expertIssues(b,siteId).some(i=>i.id==='x-anchors'&&i.severity==='error'));
 b=setFacility(board,siteId,f=>{f.epo={installed:true,covers:'room',guarded:false};});assert.ok(expertIssues(b,siteId).some(i=>i.id==='x-epo-guard'));
 b=setFacility(board,siteId,f=>{f.humidity={rhPct:85};});assert.ok(expertIssues(b,siteId).some(i=>i.id==='x-dewpoint'));
 assert.equal(dewPointC(22,45),9.5);
 b=setFacility(board,siteId,f=>{f.generatorStartS=400;});assert.ok(expertIssues(b,siteId).some(i=>i.id==='x-ride'));
 b=withDc(setFacility(board,siteId,f=>{f.tileRatingKg=50;}),siteId,m=>{for(const h of m.halls)h.raisedFloorMm=h.raisedFloorMm??600;});
 assert.ok(expertIssues(b,siteId).some(i=>i.id.startsWith('x-point')),'heavy racks on weak panels');
});

test('credit: "Do it for me" and its side effects, and steps the build already had, never count as done by you',()=>{
 const mk=(id:string,ok:(b:Board)=>boolean,apply?:(b:Board)=>Board)=>({id,phase:'l2',title:id,why:'',do:{},check:(b:Board)=>({ok:ok(b),detail:''}),...(apply?{apply}:{})});
 const has=(n:string)=>(b:Board)=>b.devices.some(d=>d.id===n),add=(...n:string[])=>(b:Board)=>({...b,devices:[...b.devices,...n.map(id=>({id}) as never)]});
 // step a's apply also satisfies b and c (one CLI block configures several things)
 const h:HowTo={id:'c',title:'c',scenario:'t',level:'beginner',mode:'simple',summary:'',phases:[],steps:[mk('pre',has('p')),mk('a',has('a'),add('a','b','c')),mk('b',has('b'),add('b')),mk('c',has('c'),add('c')),mk('d',has('d'),add('d')),mk('verify',has('d'))]};
 h.steps[5].phase='verify';
 const b0=add('p')({version:1,devices:[],racks:[],cables:[]} as never);let p=initProgress(h,b0);
 const r=assistStep(h,p,b0,'a');p=r.progress;assert.deepEqual(credit(h,p).mine,0,'side-effect steps are the app\'s');assert.deepEqual([...p.assisted].sort(),['a','b','c']);
 p=tickProgress(h,p,r.board);assert.equal(credit(h,p).mine,0,'a later board tick does not re-credit them');
 const b2=add('d')(r.board);p=tickProgress(h,p,b2);assert.equal(credit(h,p).mine,2,'d by hand (and the verify it satisfies)');
 const sc=careerScore(h,p,b2);assert.deepEqual(sc,{assistedSteps:3,totalSteps:5,mine:2,verified:true});
 // "Do the rest" from the start: nothing is the learner's
 const all=assistRest(h,initProgress(h,b0),b0);assert.equal(credit(h,all.progress).mine,0);assert.equal(careerScore(h,all.progress,all.board).assistedSteps,5);
 // the guide opened before its build replaced the board: the first tick re-baselines `pre` instead of crediting the new build
 const before=initProgress(h,{version:1,devices:[{id:'old'}],racks:[],cables:[]} as never);const after=tickProgress(h,before,add('a','b')(b0));
 assert.equal(credit(h,after).mine,0);assert.deepEqual([...after.pre].sort(),['a','b','pre']);
});

test('phase titles: every planner, DC and how-to phase id has a human title; unknown ids are never shown raw',()=>{
 for(const id of ['burnin','failover','acceptance','handover','survey','receiving','certify','inspect','label','save','size','spaces','structure','cooling','fire','security','network','install','bringup','cx','real-gear'])assert.ok(PHASE_TITLES[id],id);
 assert.equal(phaseTitle('burnin'),'Burn-in');assert.equal(phaseTitle('bringup-3'),'Bring-up stage 3');assert.equal(phaseTitle('my_new-phase'),'My new phase');
 for(const id of ['home','small-office'] as ScenarioId[])for(const ph of buildHowTo(id,'expert').phases)assert.notEqual(ph.title,ph.id,`${id}: ${ph.id}`);
});

for(const id of ['small-office','campus'] as ScenarioId[])test(`QA P0-1: "Do the rest" in the ${id} how-to types every device-setup step and every check ticks (nothing credited to the learner)`,()=>{
 const h=buildHowTo(id,'expert');let b=h.start!();try{b=learnerWifi(b);}catch{/* keep */}
 assert.ok(h.steps.filter(s=>s.do.cli&&!['verify','acceptance'].includes(s.phase)).every(s=>s.apply),'every typed setup step can be done for you');assert.ok(h.steps.filter(s=>['verify','acceptance'].includes(s.phase)&&s.do.cli).every(s=>s.check),'every verify step has a check');
 const r=assistRest(h,initProgress(h,b),b);
 assert.deepEqual(h.steps.filter(s=>!r.progress.done.has(s.id)&&!s.realGear&&!s.extra).map(s=>`${s.title}: ${s.check?.(r.board).detail??'no check'}`),[]);
 assert.equal(credit(h,r.progress).mine,0);
});

test('SD-WAN variants: FortiGate gets a typed config system sdwan step, Meraki MX a dashboard step; both tick from net.sdwan',()=>{
 assert.equal(variantFor('sdwan-branch','Fortinet'),'fortinet');assert.equal(variantFor('sdwan-branch','Meraki'),'meraki');assert.equal(variantFor('home','Fortinet'),undefined);
 const f={...make('firewall',0),id:'br1',name:'BR1-FW',modelKey:'fortigate-100f'} as never as import('../src/board.ts').Device,m={...make('router',1),id:'br2',name:'BR2-MX',modelKey:'mx68'} as never as import('../src/board.ts').Device;
 const P=ports(f).map(p=>cliName(f,p));let b={version:1,devices:[f,m],racks:[],cables:[]} as unknown as Board,ses=initialCli;const rt=createNetRuntime();
 const run=(id:string,ls:string[])=>{const e:string[]=[];for(const l of ls){const r=runLiveCli(b,id,ses,l,rt);b=r.board;ses=r.session;if(/fail|parse error|not found|Unknown|Invalid/i.test(r.output))e.push(`${l} => ${r.output.slice(0,80)}`);}return e;};
 assert.deepEqual(run('br1',['config system interface',`edit "${P[0]}"`,'set ip 203.0.113.2 255.255.255.252','next',`edit "${P[1]}"`,'set ip 203.0.113.6 255.255.255.252','next','end','config vpn ipsec phase1-interface',
  'edit "HUB-A"',`set interface "${P[0]}"`,'set remote-gw 198.51.100.2','set psksecret Str0ng!Lab','next','edit "HUB-B"',`set interface "${P[1]}"`,'set remote-gw 198.51.100.6','set psksecret Str0ng!Lab','next','end']),[]);
 const st=sdwanSteps(b);assert.equal(st.length,2);const [fs,ms]=st.map(x=>x.step);
 assert.equal(fs.check!(b).ok,false);ses=initialCli;assert.deepEqual(run('br1',fs.do.cli!.lines),[],'every FortiOS line accepted');assert.ok(fs.check!(b).ok,fs.check!(b).detail);
 assert.equal(ms.check!(b).ok,false);assert.ok(ms.do.ui!.some(l=>/Security & SD-WAN/.test(l)));b=ms.apply!(b);assert.ok(ms.check!(b).ok);
 for(const v of ['cisco','fortinet','meraki'] as const){const h=buildHowTo('sdwan-branch','expert',{vendor:v});assert.ok(h.steps.filter(x=>x.realGear).every(x=>v==='cisco'?/Catalyst SD-WAN/.test(x.title):true),v);assert.match(h.id,new RegExp(v));}
});

test('DC guide shows enterprise names next to TIA-942 ones (MDA = MDF, HDA = IDF)',()=>{
 const {board,siteId}=addDcSite(empty(),'DC1');const h=dcHowTo(board,siteId,'expert');const t=h.steps.map(s=>s.title).join(' | ');
 assert.match(t,/MDA \(MDF/);assert.match(t,/HDA \(IDF/);
 const md=h.steps.find(s=>s.id==='dc:mda-hda')!;assert.match(md.check!(board).detail,/MDA \(MDF-1\)/);
});

test('dual-ISP campus how-to: four failover drills (incl. losing ISP-1 with per-egress NAT) pass on the built design and fail when the redundancy is gone',()=>{
 const h=buildHowTo('dual-isp-campus','expert'),t=planScenario('dual-isp-campus').board;
 const drills=h.steps.filter(s=>s.id.startsWith('drill:'));assert.deepEqual(drills.map(s=>s.id),['drill:dsw1','drill:r1','drill:asw1','drill:isp1']);
 assert.ok(drills.every(s=>s.onDemand&&s.target&&s.check!(t).ok),'each drill survives on the configured design');
 const kill=(n:string)=>({...t,devices:t.devices.map(d=>d.name===n?{...d,power:false}:d)}) as Board;
 assert.equal(drills[1].check!(kill('R2')).ok,false,'R1 drill fails once R2 is gone too');assert.equal(drills[0].check!(kill('D-SW2')).ok,false,'D-SW1 drill fails without D-SW2');
 const m=HOWTO_META.find(x=>x.id==='dual-isp-campus')!;assert.ok(!m.realGear.some(r=>/NAT/.test(r.title)),'per-egress NAT is a real step now');assert.ok(!m.faults.some(f=>/loses NAT/.test(f.title)));
 const nat=h.steps.filter(s=>s.id.startsWith('nat:'));assert.equal(nat.length,2);assert.ok(nat.every(s=>s.apply&&!s.realGear&&s.do.cli!.lines.some(l=>/route-map NAT-BACKUP/.test(l))&&s.check!(t).ok));
 const isp=h.steps.find(s=>s.id==='drill:isp1')!;const r=isp.check!(t);assert.ok(r.ok,r.detail);assert.match(r.detail,/198\.51\.100\.6/,"RFC 5737: R1’s ISP-2 address");
 // without the backup rule R1 keeps translating to its ISP-1 address and the drill says so
 let one=t,ses=initialCli;for(const l of ['configure terminal','no ip nat inside source route-map NAT-BACKUP interface GigabitEthernet0/0/1 overload','end']){const x=runLiveCli(one,'r1',ses,l,createNetRuntime());one=x.board;ses=x.session;}
 assert.equal(nat[0].check!(one).ok,false,'one rule is not enough');assert.equal(isp.check!(one).ok,false,'drill fails without the backup rule');
});
