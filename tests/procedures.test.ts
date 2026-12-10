import {budget} from './timing.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {PROCEDURES,PROCEDURE_CATEGORIES,procedureFor,procedureById,searchProcedures,checkProcedure,rackLiftNotes} from '../src/learn/procedures.ts';
import {liftInfo,SPECS,specFor} from '../src/specs/index.ts';
import {CAREER_LEVELS} from '../src/learn/career.ts';
import {board,dev,host,wire,patch,seat,plug} from '../src/exercises/kit.ts';
import {metaPodPreset} from '../src/presets.ts';

const REQUIRED=['patch-cord','rack-mount','psu-hot-swap','fan-swap','line-card','optic','copper','fiber','dress','console','power-on','first-boot','firmware','unifi-adopt','ap-mount','cabinet','grounding','containment','pdu','structured','commissioning'];

test('library covers every requested procedure, well-formed',()=>{
 const ids=PROCEDURES.map(p=>p.id);assert.equal(new Set(ids).size,ids.length);
 for(const r of REQUIRED)assert.ok(ids.includes(r),`missing ${r}`);
 for(const p of PROCEDURES){
  assert.ok(PROCEDURE_CATEGORIES.includes(p.category),p.id);
  assert.ok(p.steps.length>=3&&p.tools.length>=1&&p.safety.length>=1&&p.mistakes.length>=1&&p.triggers.length>=1,`${p.id} incomplete`);
  for(const s of p.steps)assert.ok(s.text.length>8,`${p.id}: step text`);
 }
 for(const c of PROCEDURE_CATEGORIES)assert.ok(PROCEDURES.some(p=>p.category===c),`empty category ${c}`);
});

test('real-life facts are present (spot checks)',()=>{
 const txt=(id:string)=>JSON.stringify(procedureById(id));
 assert.match(txt('rack-mount'),/cage nut/i);assert.match(txt('rack-mount'),/18 kg/);assert.match(txt('rack-mount'),/N·m/);
 assert.match(txt('copper'),/white-orange, orange, white-green, blue, white-blue, green, white-brown, brown/);
 assert.match(txt('console'),/9600/);assert.match(txt('console'),/8N1/);
 assert.match(txt('optic'),/inspect, clean, inspect/i);assert.match(txt('optic'),/DOM/);
 assert.match(txt('dress'),/Velcro/);assert.match(txt('dress'),/both ends/);
 assert.match(txt('firmware'),/md5|sha512/i);assert.match(txt('firmware'),/install add/);
 assert.match(txt('first-boot'),/POAP/);assert.match(txt('unifi-adopt'),/set-inform/);
 assert.match(txt('fiber'),/polarity/i);assert.match(txt('fiber'),/bend/i);
 assert.match(txt('line-card'),/ESD/);
 assert.match(txt('patch-cord'),/clicks/);assert.match(txt('patch-cord'),/Tx on one end to Rx/);assert.match(txt('patch-cord'),/Label both ends/);assert.match(txt('patch-cord'),/length/);assert.match(txt('patch-cord'),/jacket/);assert.match(txt('patch-cord'),/managers/);assert.match(txt('patch-cord'),/link LED/);assert.match(txt('pdu'),/80%/);
});

test('procedureFor maps actions, cable types, ports and free text; adds device notes',()=>{
 const b=board([dev('sw1','switch','SW1',300,200),dev('mp','switch','FSW1',600,200,{modelKey:'minipack2'})]);
 assert.equal(procedureFor({action:'drag-to-rack'})?.id,'rack-mount');
 assert.equal(procedureFor({action:'insert-psu'})?.id,'psu-hot-swap');
 for(const t of ['cat6-ethernet','os2-lc-lc','qsfp28-dac',undefined])assert.equal(procedureFor({action:'plug-cable',cableType:t})?.id,'patch-cord',String(t));
 assert.equal(procedureFor({action:'terminate'})?.id,'copper');assert.equal(procedureFor({text:'punch down a keystone'})?.id,'copper');
 assert.equal(procedureFor({port:'Fo1'})?.id,'optic');
 assert.equal(procedureFor({text:'how do I console into the switch'})?.id,'console');
 assert.equal(procedureFor({text:'upgrade firmware'})?.id,'firmware');
 assert.equal(procedureFor({text:'nothing related'}),undefined);
 const light=procedureFor({action:'drag-to-rack',device:'sw1',board:b})!;assert.match(light.notes.join(' '),/7\.59 kg — one person/);
 const heavy=procedureFor({action:'drag-to-rack',device:'mp',board:b})!;const li=liftInfo('minipack2');
 if(li.mechanicalLift)assert.match(heavy.notes.join(' '),new RegExp(`${li.weightKg} kg — mechanical lift / server lift required`));
 else if(li.teamLift)assert.match(heavy.notes.join(' '),/two people \(team lift\)/);
 const team=Object.keys(SPECS).find(k=>{const x=liftInfo(k);return x.teamLift&&!x.mechanicalLift;});
 if(team){const d=dev('t','switch','T',100,100);const n=rackLiftNotes({...d,modelKey:team as never}).join(' ');if(liftInfo({...d,modelKey:team as never}).weightKg)assert.match(n,/kg — two people \(team lift\)/,n);}
});

test('board checks: rack, PSU, fan, copper, optics, labels, A/B',()=>{
 const R={id:'r1',name:'Rack 1',units:42};
 let b=board([dev('sw1','switch','SW1',300,200),host('pc1','PC1',200,400,'10.0.0.1')],[wire('c','pc1','Cu1','sw1','Cu1','cat6-ethernet')]);
 assert.equal(checkProcedure('rack-mount',{board:b})!.ok,false);
 b={...b,racks:[R],devices:b.devices.map(d=>d.id==='sw1'?{...d,rack:'r1',unit:40}:d)};assert.equal(checkProcedure('rack-mount',{board:b})!.ok,true);
 assert.equal(checkProcedure('copper',{board:b})!.ok,true);
 assert.equal(checkProcedure('dress',{board:b})!.ok,false);assert.equal(checkProcedure('dress',{board:{...b,cables:b.cables.map(c=>({...c,label:'R1-40:01 / DESK-01'}))}})!.ok,true);
 assert.equal(checkProcedure('psu-hot-swap',{board:b})!.ok,true);
 assert.equal(checkProcedure('psu-hot-swap',{board:patch(b,'sw1',d=>({...d,psus:[true,false]}))})!.ok,false);
 assert.equal(checkProcedure('pdu',{board:patch(b,'sw1',d=>({...d,psus:[true,false]}))})!.ok,false);
 assert.equal(checkProcedure('fan-swap',{board:patch(b,'sw1',d=>({...d,hw:{fans:[{slot:1,installed:false}]}}))})!.ok,false);
 const f=board([dev('a','switch','A',100,100),dev('z','switch','Z',300,100)]);const lit=plug(f,'a','Fo1','z','Fo1','om4-lc-lc');
 assert.equal(checkProcedure('optic',{board:lit})!.ok,true);assert.equal(checkProcedure('optic',{board:seat(lit,'z','Fo1','LR')})!.ok,false);
 assert.equal(checkProcedure('firmware',{board:b}),null,'firmware is not observable');
 const pod=metaPodPreset();const t0=performance.now();for(const p of PROCEDURES)checkProcedure(p,{board:pod});assert.ok(performance.now()-t0<budget(2000));
});

test('searchProcedures: text + category',()=>{
 assert.ok(searchProcedures('optic').some(p=>p.id==='optic'));
 assert.ok(searchProcedures('','Data center').every(p=>p.category==='Data center'));
 assert.equal(searchProcedures('zzzz').length,0);assert.equal(searchProcedures('').length,PROCEDURES.length);
});

test('every career level includes at least one physical procedure objective',()=>{
 for(const l of CAREER_LEVELS){const ps=l.objectives.filter(o=>o.procedure);assert.ok(ps.length>=1,l.id);for(const o of ps)assert.ok(procedureById(o.procedure!),`${l.id}: ${o.procedure}`);}
});

import {autoLabelCables} from '../src/learn/procedures.ts';
import {levelStatus} from '../src/learn/career.ts';
import {planNetwork,defaultRequest} from '../src/planner/index.ts';
import {parseBoard} from '../src/board.ts';
test('autoLabelCables: TIA-606-C labels at both ends, keeps existing labels, pure, survives save/load',()=>{
 const R={id:'r1',name:'AB01',units:42,row:'A'},R2={id:'r2',name:'AB02',units:42,row:'A'};
 const b=board([dev('sw1','switch','SW1',300,200,{rack:'r1',unit:42}),dev('sw2','switch','SW2',600,200,{rack:'r2',unit:40}),host('pc1','PC1',200,400,'10.0.0.1')],
  [{...wire('u','sw1','Fo1','sw2','Fo1','om4-lc-lc')},wire('h','pc1','Cu1','sw1','Cu1','cat6-ethernet'),{...wire('k','pc1','Cu1','sw2','Cu2','cat6-ethernet'),id:'k',label:'KEEP-ME'}].filter(c=>c.id!=='k'),[R,R2]);
 const withKeep={...b,cables:[...b.cables.slice(0,1),{...b.cables[1],label:'KEEP-ME'}]};
 const r=autoLabelCables(withKeep);
 assert.equal(r.labelled,1);assert.equal(r.board.cables[1].label,'KEEP-ME');
 assert.match(r.board.cables[0].label!,/^1A\.AB01-42:Te1\/1\/1 \/ 1A\.AB02-40:Te1\/1\/1$/,'CLI port names, not slot indexes');
 assert.equal(withKeep.cables[0].label,undefined,'input not mutated');
 assert.deepEqual(parseBoard(JSON.stringify(r.board)).cables.map(c=>c.label),r.board.cables.map(c=>c.label));
 const all=autoLabelCables(b);assert.match(all.board.cables[1].label!,/^WA\.PC1-00:\S+ \/ 1A\.AB01-42:Gi1\/0\/1$/,'unracked ends use the same grammar');
});
test('commercial career objective: uplinks unlabelled → fail; after autoLabelCables → pass',()=>{
 // Strip any labels the planner may already print (riser patch cords etc.) so this tests autoLabelCables itself.
 const planned=planNetwork(defaultRequest('commercial')).board;
 const b={...planned,cables:planned.cables.map(({label:_,...c})=>c),...(planned.serviceCables?{serviceCables:planned.serviceCables.map(({label:_,...c})=>c)}:{})};
 const obj=(x:typeof b)=>levelStatus(x,undefined,'commercial').objectives.find(o=>o.id==='proc-dress')!;
 assert.equal(obj(b).ok,false,'unlabelled uplinks must fail');assert.match(obj(b).detail,/no label/);
 const r=autoLabelCables(b);assert.equal(r.labelled,b.cables.length+(b.serviceCables?.length??0));assert.equal(obj(r.board).ok,true,obj(r.board).detail);
 // A partially pre-labelled board keeps its labels and only fills the gaps.
 const half={...b,cables:b.cables.map((c,i)=>i%2?{...c,label:`PRE-${i}`}:c)};const h=autoLabelCables(half);
 assert.ok(h.board.cables.every((c,i)=>i%2?c.label===`PRE-${i}`:/ \/ /.test(c.label??'')));assert.equal(obj(h.board).ok,true);
 assert.equal(new Set(r.board.cables.map(c=>c.label)).size,r.board.cables.length,'labels are unique');
});

test('patch-cord check: up + labelled',()=>{
 const f=board([dev('a','switch','A',100,100),dev('z','switch','Z',300,100)]);const lit=plug(f,'a','Fo1','z','Fo1','om4-lc-lc');
 assert.match(checkProcedure('patch-cord',{board:lit})!.detail,/no label/);
 assert.equal(checkProcedure('patch-cord',{board:autoLabelCables(lit).board})!.ok,true);
 assert.equal(checkProcedure('patch-cord',{board:autoLabelCables(seat(lit,'z','Fo1','LR')).board})!.ok,false);
});

test('desktop / wall-mount units are exempt from "must be in a rack" (rack shelf note instead)',()=>{
 const R={id:'r1',name:'Rack 1',units:42};
 const gw=dev('gw','router','GW-1',300,200,{modelKey:'ucg-max' as never}),sw=dev('sw','switch','SW-1',500,200,{modelKey:'usw-pro-24-poe' as never,rack:'r1',unit:40});
 const b=board([gw,sw],[],[R]);
 const r=checkProcedure('rack-mount',{board:b})!;assert.equal(r.ok,true,r.detail);assert.match(r.detail,/desktop unit/);
 assert.equal(checkProcedure('rack-mount',{board:{...b,devices:b.devices.map(d=>d.id==='sw'?{...d,rack:'',unit:1}:d)}})!.ok,false,'rack-mount gear still has to be racked');
 const only=checkProcedure('rack-mount',{board:board([gw])})!;assert.equal(only.ok,true);assert.match(only.detail,/rack shelf/);
 const n=procedureFor({action:'drag-to-rack',device:gw})!.notes.join(' ');assert.match(n,/rack shelf/);assert.doesNotMatch(n,/kg — /);
});
test('UniFi small-business career rack objective passes with a desktop gateway',()=>{
 const planned=planNetwork({...defaultRequest('small-business'),vendor:'unifi'} as never).board;
 const desk=planned.devices.filter(d=>['switch','router','firewall'].includes(d.kind)&&!/^(ISP|MPLS-PE)/.test(d.name)&&!/carrier|ont/i.test(d.name)&&!d.rack);
 const o=levelStatus(planned,undefined,'small-business').objectives.find(x=>x.id==='proc-rack-mount')!;
 if(desk.every(d=>{try{return (specFor(d)?.rackUnits??1)===0;}catch{return false;}}))assert.equal(o.ok,true,o.detail);
});

test('TIA-606-C grammar: FS.CAB-UU:PORT for every end, untruncated cabinet, real port names, parseable (POLISH37 HW-1)',async()=>{
 const {tia606Id,parseTia606,cableLabelFor,labelPortToken}=await import('../src/learn/procedures.ts');
 const {LAB_PRESETS}=await import('../src/labs.ts');
 const camp=LAB_PRESETS.find(l=>l.id==='campus')!.make();
 for(const c of camp.cables){const l=cableLabelFor(camp,c);const [a,z]=l.split(' / ');for(const e of [a,z])assert.ok(parseTia606(e),`${e} parses`);}
 const up=camp.cables.find(c=>/access/.test(camp.devices.find(d=>d.id===c.a.device)!.name)&&/core/.test(camp.devices.find(d=>d.id===c.b.device)!.name))!;
 assert.match(cableLabelFor(camp,up),/^1A\.IDF1-\d{2}:Te1\/1\/1 \/ 1A\.MDF-\d{2}:Twe1\/0\/\d+$/);
 const long={id:'x',name:'NETWORKRACK-WEST · spine',units:42};const b={...camp,racks:[...camp.racks,long],devices:camp.devices.map((d,i)=>i===0?{...d,rack:'x',unit:30}:d)};
 assert.equal(parseTia606(tia606Id(b,b.devices[0],'Cu1'))!.cab,'NETWORKRACKWEST','no 8-character truncation');
 const pp={...camp.devices[0],kind:'patch' as const,modelKey:'cat6a-24-stp' as never};assert.equal(labelPortToken(pp,'Cu7'),'07','patch panels: printed position');
 const twin={...camp,racks:[{id:'r1',name:'Rack · A',units:42},{id:'r2',name:'Rack · B',units:42}],devices:camp.devices.slice(0,2).map((d,i)=>({...d,rack:`r${i+1}`,unit:40}))};
 assert.notEqual(parseTia606(tia606Id(twin,twin.devices[0],'Cu1'))!.cab,parseTia606(tia606Id(twin,twin.devices[1],'Cu1'))!.cab,'same short names stay distinct');
});

test('labels: every port on a GB300 compute tray / server gets a distinct token (CX8-1…CX8-4, DPU-p0, BMC; eno1/ens3f1)',async()=>{
 const {labelPortToken}=await import('../src/learn/procedures.ts');const {make,ports}=await import('../src/board.ts');
 for(const m of ['gb300-compute-tray','r760','yosemite-v3']){const d={...make('server',0),modelKey:m as never};const t=ports(d).map(p=>labelPortToken(d,p));
  assert.equal(new Set(t).size,t.length,`${m}: ${t.join(' ')}`);for(const x of t)assert.match(x,/^[A-Za-z][\w./-]*$/,`${m}: ${x}`);}
 const tray={...make('server',0),modelKey:'gb300-compute-tray' as never};const tt=ports(tray).map(p=>labelPortToken(tray,p));assert.equal(new Set(tt).size,tt.length,'the four CX8 NICs are told apart');assert.ok(!tt.includes('CX8'));
});
