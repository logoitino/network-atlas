/* Backlog B3 (docs/PLAN-backlog-12-13.md): the spanning-tree leftovers. One rule throughout (checker B1): anything that writes STP
   state stores what the equivalent typed line stores (EOS MST → mst.priority['0']; IOS / NX-OS / EOS rapid-pvst → stpVlan; Junos /
   AOS-CX MSTP / FortiSwitch → stp.priority), so the running-config always shows the line that put it there and a learner can undo it.
   Items 1-3 and 5-7 failed before the B3 change; item 4 (Junos Apply = commit) was already fixed in 449b253 and is guarded here. */
import test from 'node:test';import assert from 'node:assert/strict';
import {make,blank,type Board,type Device} from '../src/board.ts';
import {runLiveCli,consoleStartCli,currentConfig} from '../src/manage.ts';
import {flavorOf} from '../src/cli/common.ts';
import {fromIosLines,labEnableSecret} from '../src/cli/intents.ts';
import {stpIsMst,stpPriority} from '../src/net/topology.ts';
import {planScenario,planNetwork} from '../src/planner/index.ts';
import {defaultRequest} from '../src/planner/types.ts';
import {buildPlan} from '../src/net/build.ts';
import {createNetRuntime} from '../src/net/engine.ts';
import {diagnose} from '../src/net/doctor.ts';
import {catalogEntry} from '../src/net/faults.ts';
import {explainChange} from '../src/learn/moments.ts';
import {buildHowTo} from '../src/learn/howtos.ts';
import {lineWhy} from '../src/learn/lineWhy.ts';
import {LAB_PRESETS} from '../src/labs.ts';
type Any=any; // eslint-disable-line @typescript-eslint/no-explicit-any
const sw=(mk:string,net:Any={setupDone:true},id='d'):Device=>({...make('switch',0),id,name:'SW1',modelKey:mk,net} as Any);
/** config mode in each OS: IOS / EOS start in user EXEC, Junos commits, FortiSwitchOS lines carry their own `config … end` */
const wrap=(d:Device,lines:string[])=>{const f=flavorOf(d);return f==='junos'?['configure',...lines,'commit','exit']:f==='fortios'?lines:f==='ios'||f==='eos'?['enable','configure terminal',...lines,'end']:['configure terminal',...lines,'end'];};
function type(b:Board,id:string,lines:string[]){let s:Any=consoleStartCli(b.devices.find(x=>x.id===id)!);const out:string[]=[];
 const f=flavorOf(b.devices.find(x=>x.id===id)!),ls=(f==='ios'||f==='eos')&&lines[0]==='configure terminal'?['enable',...lines]:lines; /* a Doctor fix starts at `configure terminal` */
 for(const l of ls){let r=runLiveCli(b,id,s,l);if(/Password:\s*$/.test(r.output))r=runLiveCli(r.board,id,r.session,labEnableSecret(b.devices.find(x=>x.id===id)!)??''); /* planner boards set an enable secret */
  b=r.board;s=r.session;out.push(r.output);}return {b,out,d:b.devices.find(x=>x.id===id)!};}
const typed=(d:Device,lines:string[])=>type({...blank(),devices:[d]},d.id,wrap(d,lines));
/** the STP state a line can store, normalised (an empty map is none) */
const stpOf=(d:Device)=>{const n:Any=d.net??{},e=(o:Any)=>o&&Object.keys(o).length?o:undefined;return JSON.stringify({p:n.stp?.priority,m:n.stp?.mode,v:e(n.stpVlan),mp:e(n.mst?.priority),mi:e(n.mst?.instances)});};
const BAD=/Invalid input|syntax error|error:|Unknown command|Command fail|Incomplete/i;
const rootsOf=(b:Board)=>(createNetRuntime() as Any).stp(b).rootBridge as Record<string,string>;
const OSES:[string,Device][]=[['IOS',sw('c9300-48p')],['NX-OS',sw('nexus-9336c-fx2')],['EOS MSTP',sw('arista-7050cx3-32s')],['EOS rapid-pvst',sw('arista-7050cx3-32s',{setupDone:true,stp:{mode:'rapid-pvst'}})],
 ['AOS-CX MSTP',sw('cx-6300m')],['AOS-CX rpvst',sw('cx-6300m',{setupDone:true,stp:{mode:'rapid-pvst'},vlans:{'10':'DATA','20':'VOICE'}})],['Junos',sw('ex4300-48p')],['FortiSwitch',sw('fs-148f-poe')],
 /* checker round 1: IOS / NX-OS in MST mode elect on MST 0 (a per-VLAN priority does nothing there); a Junos switch already running VSTP keeps VSTP */
 ['IOS MST',sw('c9300-48p',{setupDone:true,stp:{mode:'mst'}})],['NX-OS MST',sw('nexus-9336c-fx2',{setupDone:true,stp:{mode:'mst'}})],['Junos VSTP',sw('ex4300-48p',{setupDone:true,vlans:{'10':'DATA'},stpVlan:{'10':28672}})]];

test('item 1: the Config tab bridge priority stores what its typed line stores on every OS, shows the priority the switch uses, and clears like the `no` form',async()=>{
 const {stpPrioritySet,stpShown,hasStpPriority}=await import('../src/net/stpSet.ts');
 for(const [os,d] of OSES){const r=stpPrioritySet(d,4096)!;assert.ok(r&&hasStpPriority(d),`${os}: the field exists`);
  const t=typed(d,r.lines);assert.deepEqual(t.out.filter(o=>BAD.test(o)),[],`${os}: ${r.lines.join(' / ')}`);
  const set={...d,net:r.net};assert.equal(stpOf(set),stpOf(t.d),`${os}: the field stores what \`${r.lines.join(' / ')}\` stores`);
  assert.equal(stpPriority(set,1).prio,4096,`${os}: the switch now elects with 4096`);assert.deepEqual([stpShown(set).prio,stpShown(set).configured],[4096,true],`${os}: shown`);
  const u=stpPrioritySet(set,undefined)!,tu=typed(t.d,u.lines);assert.deepEqual(tu.out.filter(o=>BAD.test(o)),[],`${os} clear: ${u.lines.join(' / ')}`);
  assert.equal(stpOf({...d,net:u.net}),stpOf(tu.d),`${os}: clearing stores what \`${u.lines.join(' / ')}\` stores`);assert.equal(stpPriority({...d,net:u.net},1).prio,32768,`${os}: back to the default`);}
 for(const mk of ['wedge400','sn5600'])assert.ok(!hasStpPriority(sw(mk))&&!stpPrioritySet(sw(mk),4096),`${mk}: no field (FBOSS runs no STP; NVUE here stores no priority)`);
 assert.equal(stpShown(sw('c9300-48p',{setupDone:true,stp:{priority:8192}})).prio,8192,'a hidden priority from an old save is shown: the engine elects with it');
 assert.equal(stpShown(sw('arista-7050cx3-32s',{setupDone:true,stpVlan:{'1':4096}})).prio,32768,'an EOS MSTP switch shows its MST 0 priority, not a per-VLAN one it ignores');
 /* the field's IOS line reaches the log in the switch's own syntax, not "no catalogued CLI equivalent" */
 for(const [os,d] of OSES.slice(1)){const t=fromIosLines(d,['spanning-tree vlan 1-4094 priority 4096']);assert.deepEqual(t.untranslated,[],os);
  assert.ok(stpPrioritySet(d,4096)!.lines.every(l=>t.lines.includes(l)),`${os}: ${t.lines.join(' / ')}`);}
});

test('item 2: after `spanning-tree mode rapid-pvst` + `vlan-id … priority` on an EOS MST core, the card states the mode change and the priority that now elects',()=>{
 const d=sw('arista-7050cx3-32s'),b0:Board={...blank(),devices:[d]};
 const c=explainChange(b0,type(b0,d.id,wrap(d,['spanning-tree mode rapid-pvst','spanning-tree vlan-id 1-4094 priority 24576'])).b)!,txt=`${c.title} ${c.what} ${c.why}`;
 assert.match(txt,/MSTP/);assert.match(txt,/Rapid PVST\+/);assert.match(c.what,/VLAN 1-4094 bridge priority 24576/);assert.doesNotMatch(txt,/32768/,txt);
 const m=explainChange(b0,type(b0,d.id,wrap(d,['spanning-tree mode rapid-pvst'])).b)!;assert.match(`${m.title} ${m.what}`,/Rapid PVST\+/);assert.doesNotMatch(m.what,/^Bridge priority/,'the mode line alone names the mode change');
 /* a range is named as one range, not 4,094 "VLAN n bridge priority" phrases */
 const p=sw('c9300-48p'),pb:Board={...blank(),devices:[p]};assert.equal(explainChange(pb,type(pb,p.id,wrap(p,['spanning-tree vlan 1-4094 priority 24576'])).b)!.what,'VLAN 1-4094 bridge priority 24576.');
});

test('item 3: the stp-root-access fault is a line in the access switch\'s running-config; the Doctor says why it won, and the taught fixes make D-SW1 root again',()=>{
 for(const v of [undefined,'arista','juniper','aruba']){const V=v??'cisco',b=planScenario('dual-isp-campus' as never,v?{vendor:v} as Any:{}).board,rt=createNetRuntime() as Any;
  const bi:Board=rt.inject(b,{cause:'stp-root-access',target:{device:'a-sw1'}}),a=bi.devices.find(x=>x.id==='a-sw1')!;
  assert.match(currentConfig(a),/^\s*spanning-tree (vlan \S+ |mst 0 )?priority 0$|bridge-priority 0$/m,`${V}: the fault is visible in A-SW1's running-config`);
  assert.equal(a.net?.stp?.priority===0&&!['junos','aruba','fortios','unifi'].includes(flavorOf(a)),false,`${V}: no hidden switch-wide priority on a per-VLAN OS`);
  const all=(b:Board,id:string)=>['10','20','30','40','99'].every(v=>rootsOf(b)[v]===id); /* the VLANs A-SW1's trunks carry (VLAN 1 is not allowed on them) */
  assert.ok(all(bi,'a-sw1'),`${V}: A-SW1 is root`);
  const f=diagnose(bi).findings.find(x=>x.id.startsWith('design:stp-root:'))!;assert.ok(f,`${V}: Doctor design finding`);
  assert.doesNotMatch(f.detail,/lowest MAC/,`${V}: ${f.detail}`);assert.match(f.detail,/priority 0\b/,`${V}: ${f.detail}`);
  assert.ok(all(f.fix!.apply!(bi),'d-sw1'),`${V}: the Doctor's fix makes D-SW1 root (${f.fix!.label})`);
  let t=bi;for(const c of f.fix!.cli??[])t=type(t,c.device,c.lines).b;assert.ok(all(t,'d-sw1'),`${V}: typing the Doctor's lines makes D-SW1 root`);
  const ff=diagnose(bi).findings.find(x=>x.id.startsWith('fault:stp-root-access:'))!;assert.ok(ff.fix?.cli?.length,`${V}: the fault card gives the line to type`);
  let u=bi;for(const c of ff.fix!.cli!){const r=type(u,c.device,c.lines);assert.deepEqual(r.out.filter(o=>BAD.test(o)),[],`${V}: ${c.lines.join(' / ')}`);u=r.b;}
  assert.ok(all(u,'d-sw1'),`${V}: typing the fault card's line on A-SW1 makes D-SW1 root (${ff.fix!.label})`);
  assert.ok(!diagnose(u).findings.some(x=>x.id.startsWith('fault:stp-root-access:')),`${V}: undone by hand, the fault card goes`);
  const how=buildHowTo('dual-isp-campus','simple',v?{vendor:v as never}:{}).meta.faults.find((x:Any)=>x.drill==='stp-root-access')!;
  const undo=ff.fix!.cli!.flatMap(c=>c.lines).find(l=>/^(no |delete )/.test(l.trim()))!;assert.ok(how.fix.includes(undo.trim()),`${V}: the how-to fix starts by undoing it (${undo}): ${how.fix}`);
  assert.match(lineWhy(undo)!,/back to the default/,`${V}: the explainer reads ${undo} as the undo it is`);}
 assert.match(catalogEntry('stp-root-access').fix,/^Remove/,'the catalogue fix removes the access priority first: no root primary beats priority 0');
});

test('item 4: Junos Apply stores what the step\'s commit stores (mode and priority); `delete protocols rstp bridge-priority` clears it',()=>{
 const b=planNetwork({...defaultRequest('commercial'),vendor:'juniper'} as never,{unconfigured:true}).board;let n=0;
 for(const st of buildPlan(b).steps.filter(s=>/^build:l2:/.test(s.id)&&(s.cli??[]).some(c=>c.lines.some(l=>/bridge-priority/.test(l))))){const d=b.devices.find(x=>x.id===st.device)!;n++;
  const lines=st.cli![0].lines.filter(l=>/protocols rstp/.test(l)),t=typed(d,lines);assert.equal(stpOf(st.apply!(b).devices.find(x=>x.id===d.id)!),stpOf(t.d),st.title);}
 assert.ok(n>=2,`${n} Junos root steps`);
 const d=typed(sw('ex4300-48p'),['set protocols rstp bridge-priority 24k']).d,u=typed(d,['delete protocols rstp bridge-priority']).d;
 assert.equal(u.net?.stp?.priority,undefined,'deleted');assert.doesNotMatch(currentConfig(u),/bridge-priority/);
 assert.equal(typed(d,['set system host-name X']).d.net?.stp?.priority,24576,'an unrelated commit keeps it');
});

test('item 5: AOS-CX `no spanning-tree instance N vlan …` / `no spanning-tree instance N priority` (and the CIST and per-VLAN `no` forms) undo what they set',()=>{
 const r=typed(sw('cx-6300m'),['spanning-tree instance 1 vlan 10,20','spanning-tree instance 1 priority 6','spanning-tree priority 7','spanning-tree vlan 30 priority 5']);assert.deepEqual(r.out.filter(o=>BAD.test(o)),[]);
 assert.match(currentConfig(r.d),/spanning-tree instance 1 priority 6/);
 const u=typed(r.d,['no spanning-tree instance 1 vlan 20','no spanning-tree instance 1 priority','no spanning-tree priority','no spanning-tree vlan 30 priority']);assert.deepEqual(u.out.filter(o=>BAD.test(o)),[]);
 const cfg=currentConfig(u.d);assert.match(cfg,/^spanning-tree instance 1 vlan 10$/m);assert.doesNotMatch(cfg,/instance 1 priority|spanning-tree priority|vlan 30 priority/);
 assert.deepEqual([stpPriority(u.d,10).inst,stpPriority(u.d,10).prio,stpPriority(u.d,20).inst],[1,32768,0],'VLAN 10 stays in instance 1 at the default; VLAN 20 is back in the CIST');
 const all=typed(u.d,['no spanning-tree instance 1 vlan 10']);assert.deepEqual(all.out.filter(o=>BAD.test(o)),[]);assert.doesNotMatch(currentConfig(all.d),/spanning-tree instance 1/);
 assert.deepEqual(typed(r.d,['no spanning-tree instance 1 vlan 4095']).out.filter(o=>BAD.test(o)).length,1,'a VLAN out of range is refused, like the set form');
});

test('item 6: the campus and GB300 presets pin their roots in the stored state (typed-line fields), so no load elects by a random MAC',()=>{
 const lab=(id:string)=>LAB_PRESETS.find(l=>l.id===id)!;
 for(let k=0;k<8;k++){const b=lab('campus').make(),core=b.devices.find(d=>d.name==='core-1')!;assert.ok(Object.values(rootsOf(b)).every(r=>r===core.id),`campus load ${k}: ${JSON.stringify(rootsOf(b))}`);}
 const core=lab('campus').make().devices.find(d=>d.name==='core-1')!;assert.match(currentConfig(core),/^spanning-tree vlan 1,10,20,30 priority 24576$/m,'core-1\'s root is a line in its running-config');assert.equal(core.net?.stp?.priority,undefined,'no hidden priority');
 for(const id of ['gb300','gb300-pod'])for(let k=0;k<5;k++){const b=lab(id).make(),res=(createNetRuntime() as Any).stp(b);
  for(const o of b.devices.filter(d=>/^oob-/.test(d.name))){assert.ok(!res.ports.some((p:Any)=>p.device===o.id&&p.role==='root'),`${id} load ${k}: ${o.name} roots its management island`);assert.match(currentConfig(o),/^spanning-tree vlan 1 priority 24576$/m);}
  if(k===0)assert.ok(!diagnose(b).findings.some(f=>f.id.startsWith('design:stp-root:')),`${id}: no "root elected by MAC" advice (the spines route; they carry no VLAN to root)`);}
});

test('item 7: AOS-CX gateways above IOS / NX-OS access switches build Rapid PVST+ like the EOS gateways do (one per-VLAN protocol); an all-AOS-CX block keeps MSTP',()=>{
 const GW=['d-sw1','d-sw2'];let b:Board=planScenario('dual-isp-campus' as never,{} as Any,{unconfigured:true}).board;b={...b,devices:b.devices.map(d=>GW.includes(d.id)?{...d,modelKey:'cx-6300m'}:d)};
 const steps=buildPlan(b).steps.filter(s=>/^build:l2:/.test(s.id)&&GW.includes(s.device!));assert.equal(steps.length,2);
 for(const st of steps){const lines=st.cli![0].lines,want=st.device==='d-sw1'?6:7;assert.ok(lines.includes('spanning-tree mode rpvst'),`${st.device}: ${lines.filter(l=>/spanning/.test(l)).join(' | ')}`);
  assert.ok(lines.some(l=>new RegExp(`^spanning-tree vlan [\\d,]+ priority ${want}$`).test(l)),`${st.device}: a per-VLAN root line`);assert.ok(!lines.some(l=>/^spanning-tree priority/.test(l)),'no CIST priority');
  const d=b.devices.find(x=>x.id===st.device)!,t=typed(d,lines.filter(l=>/^spanning-tree/.test(l)));assert.deepEqual(t.out.filter(o=>BAD.test(o)),[]);
  assert.equal(stpOf(st.apply!(b).devices.find(x=>x.id===d.id)!),stpOf(t.d),`${st.device}: Apply stores what the lines store`);}
 for(let i=0;i<400;i++){const st=buildPlan(b).steps.find(s=>!s.done&&s.apply);if(!st)break;b=st.apply!(b);}
 const d1=b.devices.find(x=>x.id==='d-sw1')!;assert.equal(stpIsMst(d1),false,'D-SW1 runs rpvst');assert.ok(Object.values(rootsOf(b)).every(r=>r==='d-sw1'),JSON.stringify(rootsOf(b)));
 const ar=planNetwork({...defaultRequest('commercial'),vendor:'aruba'} as never,{unconfigured:true}).board;
 const ls=buildPlan(ar).steps.filter(s=>/^build:l2:/.test(s.id)).flatMap(s=>s.cli?.[0]?.lines??[]);assert.ok(ls.includes('spanning-tree priority 6')&&!ls.includes('spanning-tree mode rpvst'),'all AOS-CX: MSTP, the CIST priority');
});

/* ---- checker round 1 (NO-GO on d024e0c): each test failed on d024e0c ---- */
const built=(b:Board)=>{for(let i=0;i<600;i++){const st=buildPlan(b).steps.find(s=>!s.done&&s.apply);if(!st)break;b=st.apply!(b);}return b;};
const stpF=(b:Board)=>diagnose(b).findings.filter(f=>f.id.startsWith('design:stp-root:'));
test('round 1 #1/#3/#6: the Doctor judges each VLAN against a switch in that VLAN\'s own tree (its gateway first), leaves designed roots alone, and names a tie as a tie',()=>{
 for(const v of ['cisco','arista','juniper','aruba']){const b=built(planNetwork({...defaultRequest('data-center'),vendor:v} as never,{unconfigured:true}).board);
  assert.deepEqual(stpF(b).map(f=>f.title),[],`DC ${v}: LEAF-03, VLAN 10's gateway and designed root, is not "detouring" against MGMT-SW-1, which is not in VLAN 10's tree`);}
 for(const v of ['cisco','arista']){let b=planNetwork({...defaultRequest('enterprise'),vendor:v} as never).board; /* every priority cleared: the roots fall to MACs */
  b={...b,devices:b.devices.map(d=>d.kind==='switch'&&d.net?{...d,net:{...d.net,stpVlan:{},stp:{...(d.net.stp??{}),priority:undefined},...(d.net.mst?{mst:{...d.net.mst,priority:{}}}:{})}}:d)} as Board;
  const roots=rootsOf(b),acc=Object.entries(roots).filter(([vl,r])=>+vl>1&&/ACC/.test(b.devices.find(d=>d.id===r)!.name));assert.ok(acc.length,`${v}: an access switch won some VLAN by MAC`);
  const fs=stpF(b);assert.ok(acc.every(([vl])=>fs.some(f=>new RegExp(`VLAN [\\d, ]*\\b${vl}\\b`).test(f.title))),`${v}: every access-switch root is reported (${fs.map(f=>f.title).join(' | ')})`);
  for(const f of fs){assert.match(f.detail,/ tie at priority 32768, so the lower MAC won/,f.detail);let nb=f.fix!.apply!(b);assert.ok(!stpF(nb).some(x=>x.id===f.id),`${v}: the fix settles ${f.title}`);}}
 /* two designed roots at 24576 (an access switch pinned like the gateway): a design choice, not a fault: nothing strips either */
 const b=planScenario('dual-isp-campus' as never,{}).board,t={...b,devices:b.devices.map(d=>d.id==='a-sw1'?{...d,net:{...d.net,stpVlan:Object.fromEntries([1,10,20,30,40,99].map(x=>[String(x),24576]))}}:d)} as Board;
 assert.ok(!stpF(t).some(f=>/A-SW1/.test(f.fix?.label??'')&&/no spanning-tree/.test(f.fix?.label??'')),'a 24576 root is never removed to make way for a 24576 fix');
 /* every one-click root fix on every plan leaves no root finding behind */
 for(const tier of ['commercial','enterprise','data-center'])for(const v of ['cisco','juniper','aruba','arista']){const pb=planNetwork({...defaultRequest(tier as never),vendor:v} as never).board;
  for(const f of stpF(pb))assert.deepEqual(stpF(f.fix!.apply!(pb)).map(x=>x.title),[],`${tier}/${v}: ${f.fix!.label}`);}
});
test('round 1 #2: IOS in MST mode: the drill and the field use `spanning-tree mst 0 priority`',()=>{
 let b=planScenario('dual-isp-campus' as never,{}).board;
 b={...b,devices:b.devices.map(d=>d.kind==='switch'?{...d,net:{...d.net,stpVlan:{},stp:{...(d.net?.stp??{}),mode:'mst'},mst:{instances:{},priority:d.id==='d-sw1'?{'0':24576}:d.id==='d-sw2'?{'0':28672}:{}}}}:d)} as Board;
 const bi:Board=(createNetRuntime() as Any).inject(b,{cause:'stp-root-access',target:{device:'a-sw1'}});
 assert.match(currentConfig(bi.devices.find(x=>x.id==='a-sw1')!),/^spanning-tree mst 0 priority 0$/m);assert.ok(Object.values(rootsOf(bi)).includes('a-sw1'),'the fault makes A-SW1 root');
 const f=stpF(bi)[0];assert.ok(f&&/no spanning-tree mst 0 priority on A-SW1/.test(f.fix!.label),f?.fix?.label);assert.ok(!Object.values(rootsOf(f.fix!.apply!(bi))).includes('a-sw1'));
});
test('round 1 #4: Juniper dual-ISP (VSTP): the drill, the engine and the Doctor speak VSTP; an RSTP priority does not win a VSTP VLAN',()=>{
 const b=planScenario('dual-isp-campus' as never,{vendor:'juniper'} as Any).board,rt=createNetRuntime() as Any,bi:Board=rt.inject(b,{cause:'stp-root-access',target:{device:'a-sw1'}});
 const cfg=currentConfig(bi.devices.find(x=>x.id==='a-sw1')!);assert.match(cfg,/^set protocols vstp vlan \S+ bridge-priority 0$/m);assert.doesNotMatch(cfg,/rstp bridge-priority/);
 const f=stpF(bi)[0];assert.ok(f,'finding');assert.doesNotMatch(f.fix!.label,/rstp/,f.fix!.label);assert.match(f.fix!.label,/set protocols vstp vlan \S+ bridge-priority 24k on D-SW1/);
 const r=type(b,'a-sw1',['configure','set protocols rstp bridge-priority 0','commit','exit']);assert.deepEqual(r.out.filter(o=>BAD.test(o)),[]);
 assert.ok(['10','20','30','40','99'].every(v=>rootsOf(r.b)[v]==='d-sw1'),`an RSTP priority 0 on A-SW1 does not take VSTP VLANs from D-SW1: ${JSON.stringify(rootsOf(r.b))}`);
 /* Junos takes `bridge-priority 0`, not `0k` (#9) */
 assert.match(currentConfig(r.d),/^set protocols rstp bridge-priority 0$/m);
});
test('round 1 #5: the campus planner stores a root as its typed line does: per-VLAN only on IOS / NX-OS, RSTP only on Junos',async()=>{
 const {stpPrioritySet}=await import('../src/net/stpSet.ts');
 for(const t of ['commercial','enterprise'])for(const v of ['cisco','juniper']){const b=planNetwork({...defaultRequest(t as never),vendor:v} as never).board;
  for(const d of b.devices.filter(x=>x.kind==='switch'&&stpPriority(x,1).prio<32768)){const f=flavorOf(d);
   if(f==='ios'||f==='nxos'){assert.equal(d.net?.stp?.priority,undefined,`${t}/${v} ${d.name}: no hidden priority`);assert.equal(stpPriority({...d,net:stpPrioritySet(d,undefined)!.net},10).prio,32768,`${d.name}: clearing the field un-roots it`);}
   if(f==='junos')assert.deepEqual(Object.keys(d.net?.stpVlan??{}),[],`${t}/${v} ${d.name}: RSTP, as the build types it, not VSTP too`);}}
});
test('round 1 #7/#8/IOS: an undone fault leaves the Failure lab list; STP-off VLANs get their own card; IOS refuses EOS `vlan-id`',async()=>{
 const {liveFaults}=await import('../src/net/faults.ts') as Any;
 const b=planScenario('dual-isp-campus' as never,{}).board,rt=createNetRuntime() as Any,bi:Board=rt.inject(b,{cause:'stp-root-access',target:{device:'a-sw1'}});
 const u=type(bi,'a-sw1',['configure terminal','no spanning-tree vlan 1-4094 priority','end']).b;assert.equal(liveFaults(bi).length,1);assert.equal(liveFaults(u).length,0,'undone by hand: not live');
 assert.equal(rt.faults(u).length,0,'the runtime (Failure lab, detect panel) no longer lists it');
 const n=sw('nexus-9336c-fx2'),nb:Board={...blank(),devices:[n]},c=explainChange(nb,type(nb,n.id,wrap(n,['no spanning-tree vlan 1-10'])).b)!;
 assert.match(`${c.title} ${c.what}`,/off|without spanning tree/i);assert.doesNotMatch(c.what,/Bridge priority/);
 assert.equal(typed(sw('c9300-48p'),['spanning-tree vlan-id 10 priority 4096']).out.filter(o=>BAD.test(o)).length,1,'IOS has no `vlan-id` form');
 assert.equal(typed(sw('arista-7050cx3-32s',{setupDone:true,stp:{mode:'rapid-pvst'}}),['spanning-tree vlan-id 10 priority 4096']).out.filter(o=>BAD.test(o)).length,0,'EOS does');
});

/* ---- checker round 2 (on 77c57f2): each test failed there ---- */
test('round 2 #1: in a VSTP design the Config tab field types VSTP, and what it shows is what the switch elects with (RSTP-only Junos bids the default in a VSTP VLAN)',async()=>{
 const {stpPrioritySet,stpShown,junosVstp}=await import('../src/net/stpSet.ts');
 const b=planScenario('dual-isp-campus' as never,{vendor:'juniper'} as Any).board,a=b.devices.find(x=>x.id==='a-sw1')!,r=stpPrioritySet(a,0,{vstp:junosVstp(b)})!;
 assert.ok(r.lines.every(l=>/^set protocols vstp vlan \S+ bridge-priority 0$/.test(l)),r.lines.join(' / '));
 const nb={...b,devices:b.devices.map(x=>x.id==='a-sw1'?{...x,net:r.net}:x)} as Board,na=nb.devices.find(x=>x.id==='a-sw1')!;
 assert.ok(['10','20','30','40','99'].every(v=>rootsOf(nb)[v]==='a-sw1'),'the field moves the VSTP roots');assert.equal((stpShown as Any)(na,nb).prio,0);assert.match((stpShown as Any)(na,nb).scope,/VSTP/);
 /* a switch-wide RSTP priority on that switch (typed, or an old save): shown, stpPriority and the election agree on the default */
 const rs={...a,net:{...a.net,stp:{priority:0,mode:'rapid-pvst'}}} as Device,rb={...b,devices:b.devices.map(x=>x.id==='a-sw1'?rs:x)} as Board;
 assert.equal((stpPriority as Any)(rs,10,undefined,rb).prio,32768,'stpPriority with the board = the engine bid');assert.equal((stpShown as Any)(rs,rb).prio,32768);assert.ok(['10','20'].every(v=>rootsOf(rb)[v]==='d-sw1'));
 const {readFileSync}=await import('node:fs');assert.match(readFileSync(new URL('../src/ui/ConfigTab.tsx',import.meta.url),'utf8'),/vstp=junosVstp\(board\)[\s\S]{0,800}stpPrioritySet\(d,v\?Number\(v\):undefined,\{vstp\}\)/,'the Config tab passes the board\'s design');
});
test('round 2 #2/#3: an access switch at 24576 under an identifiable gateway is flagged; on a router-on-a-stick the switch on the uplink to the router is the reference',()=>{
 const set=(b:Board,name:string,f:(n:Any)=>Any)=>({...b,devices:b.devices.map(d=>d.name===name?{...d,net:f(structuredClone(d.net??{}))}:d)}) as Board;
 const b=planNetwork({...defaultRequest('commercial'),vendor:'cisco'} as never).board;
 const tie=set(b,'ACC-1-1',n=>({...n,stpVlan:Object.fromEntries(['1','10','20','30','40','99'].map(v=>[v,24576]))}));const acc=tie.devices.find(d=>d.name==='ACC-1-1')!;
 if(Object.values(rootsOf(tie)).includes(acc.id)){const f=stpF(tie).find(x=>/ACC-1-1/.test(x.title));assert.ok(f,'a 24576 access root that ties the gateway is flagged');assert.match(f!.detail,/tie at priority 24576, so the lower MAC won/);
  assert.ok(!Object.values(rootsOf(f!.fix!.apply!(tie))).includes(acc.id),f!.fix!.label);}
 const beat=set(set(b,'CORE-1',n=>({...n,stpVlan:{}})),'ACC-1-1',n=>({...n,stpVlan:{'10':24576}}));assert.equal(rootsOf(beat)['10'],acc.id);
 const f2=stpF(beat).find(x=>/ACC-1-1/.test(x.title));assert.ok(f2,'a 24576 access root that beats the gateway is flagged');assert.notEqual(rootsOf(f2!.fix!.apply!(beat))['10'],acc.id,f2!.fix!.label);
 const s=planNetwork({...defaultRequest('small-business'),vendor:'cisco'} as never).board,rt=createNetRuntime() as Any,si:Board=rt.inject(s,{cause:'stp-root-access',target:{device:'acc-2'}});
 assert.ok(Object.values(rootsOf(si)).includes('acc-2'));const f3=stpF(si)[0];assert.ok(f3,'router-on-a-stick: the daisy-chained ACC-2 at priority 0 is flagged against ACC-1, the uplink to the firewall');
 assert.match(f3.detail,/ACC-1/);assert.ok(!Object.values(rootsOf(f3.fix!.apply!(si))).includes('acc-2'),f3.fix!.label);
});
/* checker round 3 (lead): a hand-typed Junos RSTP priority in a VSTP design gets a card that says it does not elect the VSTP VLANs */
test('round 3: moments card — Junos RSTP priority in a VSTP design names the VLANs it does not elect',()=>{
 const b=planScenario('dual-isp-campus' as never,{vendor:'juniper'} as Any).board,a=b.devices.find(x=>x.id==='a-sw1')!;
 /* the state the typed line stores (typing it on a planner board also re-stores remote access, which combines the card) */
 const z={...a,net:{...a.net,stp:{...(a.net as Any).stp,priority:0,mode:'rapid-pvst'}}} as Device,c=explainChange(b,{...b,devices:b.devices.map(x=>x.id===a.id?z:x)} as Board)!;
 assert.match(c.what,/Bridge priority 0\. It applies only outside VSTP: VLAN [\d,-]+ runs? VSTP, where A-SW1 keeps 32768/);
 const p=sw('ex4300-48p'),pb:Board={...blank(),devices:[p]},p2={...p,net:{...p.net,stp:{priority:4096,mode:'rapid-pvst'}}} as Device;assert.equal(explainChange(pb,{...pb,devices:[p2]})!.what,'Bridge priority 4096.','no VSTP anywhere: no note');
});
