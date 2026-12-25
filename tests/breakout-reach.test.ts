/* v73: breakouts at the speed of the module's lanes, breakout mode on the right port, and light at every module's rated reach.
   Sources: Cisco whitepaper c11-744077 (which module splits into what), Cisco Q100-ZR4-S-EA data sheet (80 km = 29 dB at 0.35 dB/km),
   OIF 400ZR (11 dB without amplifiers, 80-120 km with), IEEE 802.3ba through Corning LAN-1379 (40GBASE-SR4: 150 m of OM4 with 1.0 dB of connectors). */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {board,dev} from '../src/exercises/kit.ts';
import {parseBoard,ports,serializeBoard,type Board,type CableType,type Device} from '../src/board.ts';
import {BREAKOUT,cageClass,modulesPair} from '../src/cabling.ts';
import {cableForModule,cageOf,isCableEnd,manualPlug,moduleOptions} from '../src/fitting.ts';
import {opticsForPort} from '../src/hardware.ts';
import {autoLink,forgetChanged,plugCable} from '../src/liveGuide.ts';
import {diagnoseGoal} from '../src/net/diagnose.ts';
import {portDetail} from '../src/net/portDetail.ts';
import {buildCtx,linkStateOf} from '../src/net/topology.ts';
import {opticReachOn,SFP_OPTICS,spanAmplified} from '../src/optics.ts';
import {OPTICS_LESSONS} from '../src/learn/opticsGuide.ts';
import {linkBudget} from '../src/path/budget.ts';
import {portMaxRate,portStat} from '../src/portTelemetry.ts';
import {applianceModels} from '../src/references.ts';
import {commandsFor} from '../src/cli/intents.ts';
import {cliName,flavorOf} from '../src/cli/common.ts';
import {withPanelModes} from '../src/net/optlink.ts';
import {cli,newRt} from './enterprise-kit.ts';

const F=(device:string,port:string)=>({device,port});
const LEG:Record<number,[Device['kind'],string,string]>={10:['switch','c9300-48p','Fo1'],25:['server','r660','Fo1'],100:['switch','nexus-9336c-fx2','Fo1']};
const HARNESS=(g:number)=>(g===100?'mpo12-lc-harness-os2':'mpo12-lc-harness-om4') as CableType;
const lab=(model:string,g:number)=>board([dev('h','switch','H',0,0,{modelKey:model as never}),...[1,2,3,4].map(i=>dev('l'+i,LEG[g][0],'L'+i,i*90,300,{modelKey:LEG[g][1] as never}))]);
const split=(b:Board,p:string,g:number,byHand=false)=>{for(let i=1;i<=4;i++){const r=plugCable(b,F('h',p),F('l'+i,LEG[g][2]),HARNESS(g),byHand);assert.ok(r.board,r.reason);b=r.board!;}return b;};
const states=(b:Board)=>b.cables.map(c=>linkStateOf(b,c.id)!);
const allUp=(b:Board,g:number,why:string)=>assert.deepEqual(states(b).map(s=>[s.up,s.speedMbps]),Array(4).fill([true,g*1000]),`${why}: ${states(b)[0].reason}`);
const optic=(b:Board,p:string)=>b.devices[0].optics?.[p];

test('v73: every switch splits at the speed of the far ports: 10G with a 40G SR4, 25G with a 100G SR4, 100G with a 400G DR4; four legs up, at that speed on both ends',()=>{
 let n=0;for(const {key} of applianceModels.switch){const h=dev('h','switch','H',0,0,{modelKey:key as never}),seen=new Set<string>();
  for(const p of ports(h)){const c=cageClass(h,p);if(!c||seen.has(c))continue;seen.add(c);
   for(const g of [10,25,100]){if(!BREAKOUT[HARNESS(g)]!.head.includes(c)||(c==='QSFP+'&&g===25))continue;n++;const b=split(lab(key,g),p,g);
    allUp(b,g,`${key} ${c} to ${g}G`);assert.equal(optic(b,p)??'SR4-40',{10:'SR4-40',25:'SR4-BO',100:'DR4-BO'}[g]);
    const st=portStat(b,b.devices[1],LEG[g][2]);assert.equal(st.speed,g*1000,'the leg port shows the lane speed');assert.equal(st.dom?.status,'ok','and light');}}}
 assert.ok(n>50,`${n} splits`);
});
test('v73: the lanes set the speed: a second leg of another speed is refused with the module to use, both ways round',()=>{
 const b=board([dev('h','switch','H',0,0,{modelKey:'c9500-48y4c'}),dev('s','server','S',90,300,{modelKey:'r660'}),dev('t','switch','T',180,300,{modelKey:'c9300-48p'})]);
 const fast=plugCable(b,F('h','Fo45'),F('s','Fo1'),HARNESS(25)).board!,no=plugCable(fast,F('h','Fo45'),F('t','Fo1'),HARNESS(10));
 assert.equal(no.board,undefined);assert.match(no.reason,/runs at 25G; T Te1\/1\/1 runs at 1\/10G\. For 10G ports, use a 40G SR4 module/);
 const slow=plugCable(b,F('h','Fo45'),F('t','Fo1'),HARNESS(10)).board!,ok=plugCable(slow,F('h','Fo45'),F('s','Fo1'),HARNESS(10));
 assert.ok(ok.board,'a 10/25G port runs at 10G on a 40G SR4');assert.deepEqual(states(ok.board!).map(s=>[s.up,s.speedMbps]),[[true,10000],[true,10000]]);
 assert.equal(plugCable(b,F('t','Fo1'),F('h','Fo45'),HARNESS(10)).board!.devices[0].optics?.Fo45,'SR4-40','plugged from the slow end too');
});
test('v73: breakout mode belongs to the fast port: by hand it stays down until that switch is configured, the reason names it, and each vendor command typed with the cable already in brings it up',()=>{
 for(const key of ['c9500-48y4c','nexus-9336c-fx2','arista-7050cx3-32s','arista-7060dx4-32','ex4400-48p','qfx10002-72q','sn5600','wedge100s-32x','wedge400'])for(const g of [10,25]){
  const l=lab(key,g),d=l.devices[0],p=ports(d).find(q=>BREAKOUT[HARNESS(g)]!.head.includes(cageClass(d,q)!));if(!p||(g===25&&cageClass(d,p)==='QSFP+'))continue;
  const b=split(l,p,g,true),s=states(b)[0];assert.equal(s.up,false,key);assert.match(s.reason,/^H .*not configured for breakout/,`${key}: ${s.reason}`);
  cli(b,'h',['enable'],newRt()); /* the CLI names ports on the board it last ran on */
  const c=commandsFor(d,'interface-breakout',{port:cliName(d,p),legs:4,speed:`${g}g`}) as {lines?:string[];u?:string};assert.ok(c.lines,`${key}: ${c.u}`);
  const r=cli(b,'h',c.lines!,newRt());allUp(r.b,g,`${key} ${g}G typed ${c.lines!.join(' ; ')}\n${r.out}`);
  const dg=diagnoseGoal(b,undefined,{kind:'linkUp',a:F('h',p),b:{device:'l1'}});assert.match(dg.faults[0].title,/^H /);allUp(dg.faults[0].fix!.apply!(b),g,`${key} fix`);}
});
test('v73: a switch at the slow end is never told to split its own port',()=>{
 const b=board([dev('h','switch','H',0,0,{modelKey:'arista-7060dx4-32'}),dev('z','switch','Z',90,300,{modelKey:'nexus-9336c-fx2'})]),p=ports(b.devices[0]).find(q=>cageClass(b.devices[0],q)==='QSFP-DD')!;
 const r=plugCable(b,F('h',p),F('z','Fo1'),HARNESS(100),true).board!;assert.match(states(r)[0].reason,/^H /);
});
test('v73: automatic cabling and Quick link set breakout mode and say so; the manual way does not',()=>{
 const b=lab('arista-7050cx3-32s',25),p=ports(b.devices[0]).find(q=>cageClass(b.devices[0],q)==='QSFP28')!;
 const a=plugCable(b,F('h',p),F('l1','Fo1'),'qsfp28-4x25g-dac');assert.ok(states(a.board!)[0].up);assert.match(a.seated.join(),/4 × 25G breakout mode on H Ethernet/);
 const m=manualPlug({...b,devices:b.devices},F('h',p),F('l1','Fo1'),'qsfp28-4x25g-dac');assert.equal(states(m.board!)[0].up,false);assert.equal((m.board!.devices[0].net as {breakout?:object}|undefined)?.breakout,undefined);
 const q=autoLink(b,'h','l1');assert.ok(q.board&&linkStateOf(q.board,q.board.cables[0].id)!.up,q.reason);
});
test('v73: a normal cable in a port that was split joins its lanes again, keeps the config on EOS, and show lists one port',()=>{
 for(const key of ['nexus-9336c-fx2','arista-7050cx3-32s','c9500-48y4c','wedge100s-32x']){
  const b=board([dev('h','switch','H',0,0,{modelKey:key as never}),dev('z','switch','Z',60,0,{modelKey:key as never}),dev('s','server','S',90,300,{modelKey:'r660'})]),p=ports(b.devices[0]).find(q=>cageClass(b.devices[0],q)==='QSFP28')!,mode=(x:Board)=>(x.devices[0].net as {breakout?:Record<string,object>}|undefined)?.breakout;
  let x=plugCable(b,F('h',p),F('s','Fo1'),'qsfp28-4x25g-dac').board!;assert.ok(mode(x)?.[p],key);
  const lane=key.startsWith('arista')?`${p}/1`:p;x={...x,cables:[],devices:x.devices.map((d,i)=>i?d:{...d,net:{...d.net,ifaces:{[lane]:{desc:'keep'}}} as never})};
  const r=plugCable(x,F('h',p),F('z',p),'qsfp28-dac');assert.equal(mode(r.board!),undefined,key);assert.match(r.seated.join(),/breakout mode off on H/);assert.deepEqual(states(r.board!).map(s=>[s.up,s.speedMbps]),[[true,100000]]);
  assert.deepEqual(r.board!.devices[0].net?.ifaces?.[p],{desc:'keep'},`${key}: the port keeps its config`);
  const out=cli(r.board!,'h',['show interfaces status'],newRt()).out.split('\n').filter(l=>l.trim().startsWith({c:'Hu1/0/49',n:'Ethernet1/1 ',a:'Et1/1',w:'Ethernet0'}[key[0]]!));assert.equal(out.length,1,`${key}: ${out.join(' | ')}`);assert.doesNotMatch(out[0],/notconnect/);
  assert.ok(mode(plugCable(x,F('h',p),F('z',p),'qsfp28-dac',true).board!),'by hand the setting is the learner\'s');}
});
test('v73: old saves keep their split links: breakout mode is set, a 100G SR4 feeding 10G ports becomes a 40G SR4, and the map says so once',()=>{
 for(const g of [10,25]){const b=split(lab('c9500-48y4c',g),'Fo45',g,true);b.devices[0]={...b.devices[0],optics:{Fo45:'SR4-BO'}};
  const old=parseBoard(JSON.stringify({...JSON.parse(serializeBoard(b)),layoutRev:3}));allUp(old,g,`old ${g}G save`);assert.equal(optic(old,'Fo45'),g===10?'SR4-40':'SR4-BO');
  assert.equal(old.notes?.filter(n=>/breakout/.test(n.id)).length,1);assert.match(old.notes![0].text,/links that were up stay up/);
  const again=parseBoard(serializeBoard(old));assert.deepEqual(again.notes,old.notes);allUp(again,g,'saved again');}
 const now=split(lab('c9500-48y4c',25),'Fo45',25,true),kept=parseBoard(serializeBoard(now));assert.equal(states(kept)[0].up,false,'a new board the learner has not configured stays that way');
});
test('v73: an old split with 10G and 25G legs keeps both: the whole split runs at 10G, and the note says so; a leg still waiting to be plugged counts too',()=>{
 const b=board([dev('h','switch','H',0,0,{modelKey:'c9500-48y4c',optics:{Fo45:'SR4-BO'}}),dev('t','switch','T',90,300,{modelKey:'c9300-48p',optics:{Fo1:'SR'}}),dev('s','server','S',180,300,{modelKey:'r660',optics:{Fo1:'SR'}})]);
 const leg=(id:string,to:string,lane:number)=>({id,a:F('h','Fo45'),b:F(to,'Fo1'),media:'fiber' as const,type:HARNESS(10),lane}),raw=(cables:object[],x:object={})=>JSON.stringify({...JSON.parse(serializeBoard(b)),layoutRev:3,cables,...x});
 const both=parseBoard(raw([leg('c1','t',1),leg('c2','s',2)]));assert.deepEqual(states(both).map(s=>[s.up,s.speedMbps]),[[true,10000],[true,10000]]);assert.match(both.notes![0].text,/every leg of that split runs at 10G/);
 const wait=parseBoard(raw([leg('c1','t',1)],{handLinks:[{guide:'g',step:'s',cables:[leg('c2','s',2)],modules:[]}]}));assert.ok(states(wait)[0].up);assert.equal(optic(wait,'Fo45'),'SR4-40');
});
test('v73: split a port, take it out, split it at another speed or use it whole: every order works in Automatic',()=>{
 for(const key of ['nexus-9336c-fx2','arista-7050cx3-32s','c9500-48y4c','wedge100s-32x','ex4400-48p']){
  const h=dev('h','switch','H',0,0,{modelKey:key as never}),p=ports(h).find(q=>cageClass(h,q)==='QSFP28')!,b=board([h,dev('z','switch','Z',60,0,{modelKey:key as never}),dev('l10','switch','T',90,300,{modelKey:'c9300-48p'}),dev('l25','server','S',90,300,{modelKey:'r660'})]);
  const use={10:[F('l10','Fo1'),HARNESS(10),10000],25:[F('l25','Fo1'),HARNESS(25),25000],dac:[F('l25','Fo1'),'qsfp28-4x25g-dac',25000],whole:[F('z',p),'qsfp28-dac',100000],mpo:[F('z',p),'mpo12-om4',100000]} as Record<string,[{device:string;port:string},CableType,number]>;
  for(const first of Object.keys(use))for(const then of Object.keys(use)){let x=plugCable(b,F('h',p),use[first][0],use[first][1]).board!;x={...x,cables:[]};const r=plugCable(x,F('h',p),use[then][0],use[then][1]);assert.ok(r.board,r.reason);
   assert.deepEqual(states(r.board!).map(s=>[s.up,s.speedMbps]),[[true,use[then][2]]],`${key}: ${first} then ${then}: ${states(r.board!)[0].reason}`);}}
});
test('v73: a breakout DAC has its own plugs: a separate module at either end is a down link that says so, for every module and every DAC',()=>{
 const F28='c9500-48y4c';let n=0;for(const [m,p,z,zk,q,ty] of [[F28,'Fo45','r660','server','Fo1','qsfp28-4x25g-dac'],['arista-7060dx4-32','Fo1','nexus-9336c-fx2','switch','Fo1','qsfpdd-2x100g-dac'],['arista-7060dx4-32','Fo1','arista-7050cx4-24d8','switch','Fo1','qsfpdd-4x100g-dac']] as const){
  const b=board([dev('a','switch','A',0,0,{modelKey:m as never}),dev('z',zk,'Z',60,0,{modelKey:z as never})]),r=plugCable(b,F('a',p),F('z',q),ty as CableType);assert.ok(r.board&&states(r.board)[0].up,`${ty}: ${r.reason}`);
  for(const [i,port] of [[0,p],[1,q]] as const)for(const o of opticsForPort(b.devices[i],port)){if(o==='empty'||isCableEnd(o))continue;n++;const x={...r.board!,devices:r.board!.devices.map((d,k)=>k===i?{...d,optics:{...d.optics,[port]:o}}:d)};assert.equal(states(x)[0].up,false,`${ty} with ${o} at ${i?'the slow':'the fast'} end`);}}
 assert.ok(n>40,`${n} modules`);
});
test('v73: changing the module under a plugged cable never stops the workspace from opening again',()=>{
 let n=0;for(const [m,p,z,q,t] of [['c9500-48y4c','Fo45','c9500-48y4c','Fo45','mpo12-om4'],['c9500-48y4c','Fo45','c9500-48y4c','Fo45','qsfp28-dac'],['wedge100s-32x','Fo1','nexus-9336c-fx2','Fo1','om4-lc-lc'],['c9300-48p','Fo1','c9300-48p','Fo1','cat6a-ethernet'],['c9300-48p','Fo1','c9500-48y4c','Fo1','om4-lc-lc'],['c9500-48y4c','Fo45','c9300-48p','Fo1','mpo12-lc-harness-om4'],['arista-7060dx4-32','Fo1','nexus-9336c-fx2','Fo1','mpo12-lc-harness-os2']] as const){
  const b=board([dev('a','switch','A',0,0,{modelKey:m as never}),dev('z','switch','Z',60,0,{modelKey:z as never})]),r=plugCable(b,F('a',p),F('z',q),t as CableType);assert.ok(r.board,`${m} ${t}: ${r.reason}`);
  for(const o of opticsForPort(b.devices[0],p)){n++;const x={...r.board!,devices:r.board!.devices.map((d,i)=>i?d:{...d,optics:{...d.optics,[p]:o}})},s=parseBoard(serializeBoard(x));assert.equal(s.cables.length,1,`${m} ${t} with ${o}`);assert.equal(optic(s,p),o);assert.ok(states(s)[0]);}}
 assert.ok(n>80,`${n} changes`);
});
test('v73: show and the port card agree on the light of long-reach modules',()=>{
 for(const [o,m] of [['ZR4',80000],['ER4L',40000],['4WDM40',40000]] as const){const b=board([dev('x','switch','X',0,0,{modelKey:'c9500-48y4c',optics:{Fo45:o}}),dev('y','switch','Y',60,0,{modelKey:'c9500-48y4c',optics:{Fo45:o}})],[{id:'c',a:F('x','Fo45'),b:F('y','Fo45'),media:'fiber',type:'os2-lc-lc',lengthM:m}]);
  assert.equal(portStat(b,b.devices[0],'Fo45').dom?.status,'ok',o);assert.deepEqual([...new Set(portDetail(b,undefined,'x','Fo45')!.transceiver!.dom!.lanes.flatMap(l=>[l.rxPowerDbm.flag,l.txPowerDbm.flag]))],[''],o);}
});
test('v73: a Minipack that had shut down with its four old fan trays out stays down on the eight-tray faceplate',()=>{
 const off=(n:number)=>JSON.stringify({version:1,layoutRev:3,racks:[],cables:[],devices:[dev('m','switch','M',0,0,{modelKey:'minipack',hw:{fans:Array.from({length:n},(_,i)=>({slot:i+1,installed:false}))}} as never)]});
 const out=(b:Board)=>((b.devices[0].hw as {fans?:{slot:number;installed?:boolean}[]}|undefined)?.fans??[]).filter(f=>f.installed===false).length;
 assert.equal(out(parseBoard(off(4))),8);assert.equal(out(parseBoard(off(2))),2);
});
test('v73: every module gives a clean link with light at its rated reach on every fiber it is rated for, and none just past it',()=>{
 const FIBER:Record<string,CableType[]>={'om4-lc-lc':['om3-lc-lc','om4-lc-lc','om5-lc-lc'],'mpo12-om4':['mpo12-om4','mpo12-om5']},grade=(t:string)=>(/om3/.test(t)?'OM3':/om5/.test(t)?'OM5':/om/.test(t)?'OM4':'OS2') as never;
 const seen=new Set<string>();let n=0;
 for(const {key} of applianceModels.switch){const d=dev('a','switch','A',0,0,{modelKey:key as never});
  for(const p of ports(d)){const c=cageOf(d,p);if(!c)continue;for(const o of opticsForPort(d,p)){if(o==='empty'||isCableEnd(o)||/PON|^T1|^QSA|-BO$/.test(o))continue;
   const g=portMaxRate({...d,optics:{[p]:o}},p)/1000,k=c+o+g,cable=cableForModule(o);if(seen.has(k)||!cable)continue;seen.add(k);
   for(const t of FIBER[cable]??[cable]){const reach=opticReachOn(o,grade(t),g);if(!reach)continue;
    const at=(m:number)=>board([dev('a','switch','A',0,0,{modelKey:key as never,optics:{[p]:o}}),dev('z','switch','Z',60,0,{modelKey:key as never,optics:{[p]:((SFP_OPTICS as Record<string,{pair?:string}>)[o]?.pair??o) as never}})],[{id:'c',a:F('a',p),b:F('z',p),media:'fiber',type:t,lengthM:m}]);
    const b=at(reach),s=linkStateOf(b,'c')!,what=`${o} at ${g}G in ${c}, ${reach} m of ${t}`;n++;
    if(/power class/.test(s.reason)){assert.equal(o,'ZRP-400',what);continue;} /* 22 W in a 20 W cage: refused for power, whatever the distance */
    assert.ok(s.up&&s.eff===undefined,`${what}: ${s.reason}`);assert.ok(['ok','high'].includes(String(portStat(b,b.devices[0],p).dom?.status)),`${what}: received light ${portStat(b,b.devices[0],p).dom?.rx} dBm`);
    assert.equal(linkStateOf(at(Math.round(reach*1.05)),'c')!.up,false,`${what}: 5% further`);}}}}
 assert.ok(n>120,`${n} runs`);
});
test('v73: a 25G port with an SR facing a 10G port is 10GBASE-SR, so it runs 400 m of OM4 clean',()=>{
 const b=board([dev('a','switch','A',0,0,{modelKey:'c9500-48y4c',optics:{Fo1:'SR'}}),dev('z','switch','Z',60,0,{modelKey:'c9300-48p',optics:{Fo1:'SR'}})],[{id:'c',a:F('a','Fo1'),b:F('z','Fo1'),media:'fiber',type:'om4-lc-lc',lengthM:400}]);
 const s=linkStateOf(b,'c')!;assert.deepEqual([s.up,s.eff,s.speedMbps],[true,undefined,10000],s.reason);assert.equal(linkBudget(b,b.cables[0]).optical?.standard,'10GBASE-SR');
});
test('v73: coherent modules say when the line must be amplified; the budget shows it',()=>{
 assert.deepEqual([20000,40000,80000].map(m=>spanAmplified('ZR-400',m)),[false,true,true]);assert.equal(spanAmplified('ZR4',80000),false);
 const b=board([dev('a','switch','A',0,0,{modelKey:'sn5600',optics:{Fo1:'ZR-800'}}),dev('z','switch','Z',60,0,{modelKey:'sn5600',optics:{Fo1:'ZR-800'}})],[{id:'c',a:F('a','Fo1'),b:F('z','Fo1'),media:'fiber',type:'os2-lc-lc',lengthM:80000}]);
 const o=linkBudget(b,b.cables[0]).optical!;assert.ok(o.items.some(i=>/amplifiers/.test(i.label)&&i.db<0));assert.match(o.assumptions.join(' '),/assumes they are in the line/);
});
test('v73: which modules talk to each other is one rule; the lesson table states both splits',()=>{
 for(const [a,z] of [['BX25-U','BX25-D'],['CWDM4','CWDM4-2K'],['DR4-BO','DR1'],['SR4-40','SR'],['QSA28-LR','LR'],['GPON-OLT','GPON-ONT']])assert.ok(modulesPair(a,z)&&modulesPair(z,a),`${a} ${z}`);
 for(const [a,z] of [['BX25-U','BX25-U'],['SR','LR'],['SR4-BO','LR'],['GPON-OLT','XGSPON-ONU']])assert.ok(!modulesPair(a,z),`${a} ${z}`);
 const rows=OPTICS_LESSONS.find(l=>l.id==='breakout')!.table!.rows.filter(r=>/OM4/.test(r[0])).map(r=>r.slice(1).join(' | '));
 assert.deepEqual(rows,['QSFP28 / QSFP56 / QSFP-DD with 100GBASE-SR4 | 4 × SFP28 (25G each)','QSFP+ or faster with 40GBASE-SR4 | 4 × SFP+ or SFP28 (10G each)']);
 const b=board([dev('h','switch','H',0,0,{modelKey:'c9500-48y4c'}),dev('t','switch','T',90,0,{modelKey:'c9300-48p'})]);assert.equal(moduleOptions(b,F('h','Fo45'),{peer:F('t','Fo1')}).fits[0].kind,'SR4-40');
});
test('v74: Automatic replaces only the modules it fitted itself: a 40G link leaves nothing behind, a module the learner chose stays',()=>{
 for(const key of ['c9500-48y4c','ciena-8112','arista-7050cx3-32s','wedge100s-32x','qfx10002-72q','nexus-9336c-fx2']){
  const h=dev('h','switch','H',0,0,{modelKey:key as never}),p=ports(h).find(q=>cageClass(h,q)==='QSFP28')!;if(!p)continue;
  const b=board([h,dev('z','switch','Z',60,0,{modelKey:key as never}),dev('q','switch','Q',90,300,{modelKey:'qfx10002-72q'}),dev('t','switch','T',120,300,{modelKey:'c9300-48p'})]),q40=ports(b.devices[2]).find(q=>cageClass(b.devices[2],q)==='QSFP+')!;
  const fresh=plugCable(b,F('h',p),F('z',p),'mpo12-om4').board!;assert.equal(states(fresh)[0].speedMbps,100000,key);
  for(const [far,t] of [[F('q',q40),'mpo12-om4'],[F('t','Fo1'),HARNESS(10)]] as const){const one=plugCable(b,F('h',p),far,t);assert.ok(one.board,`${key} ${t}: ${one.reason}`);assert.equal(optic(one.board!,p),'SR4-40');
   for(const x of [{...one.board!,cables:[]},parseBoard(serializeBoard({...one.board!,cables:[]}))]){const r=plugCable(x,F('h',p),F('z',p),'mpo12-om4');assert.deepEqual(states(r.board!).map(s=>[s.up,s.speedMbps]),[[true,100000]],`${key} after ${t}`);assert.equal(optic(r.board!,p),optic(fresh,p));}}
  const chosen={...b,devices:b.devices.map((d,i)=>i?d:{...d,optics:{[p]:'SR4-40' as const}})};assert.equal(states(plugCable(chosen,F('h',p),F('z',p),'mpo12-om4').board!)[0].speedMbps,40000,`${key}: the learner's own module is kept`);
  const swapped={...fresh,cables:[],devices:fresh.devices.map((d,i)=>i?d:{...d,optics:{[p]:'SR4-40' as const}})};assert.equal(optic(plugCable(swapped,F('h',p),F('z',p),'mpo12-om4').board!,p),'SR4-40','changed by the learner after Automatic: kept');
 }
 const b=board([dev('a','switch','A',0,0,{modelKey:'c9300-48p'}),dev('z','switch','Z',60,0,{modelKey:'c9300-48p'})]),one=plugCable(b,F('a','Fo1'),F('z','Fo1'),'om4-lc-lc');assert.equal(one.seated.length,2);
 const again=plugCable({...one.board!,cables:[]},F('a','Fo1'),F('z','Fo1'),'om4-lc-lc');assert.deepEqual(again.seated,[],'the same module is not announced twice');assert.equal(plugCable(b,F('a','Fo1'),F('z','Fo1'),'om4-lc-lc',true).board!.devices[0].autoOptics,undefined,'by hand nothing is remembered');
});
test('v74: a module counts as the learner\'s once they took the old one out or picked a part number, also when it is the same kind; undo gives the memory back',()=>{
 const key='c9500-48y4c',b=board([dev('h','switch','H',0,0,{modelKey:key}),dev('z','switch','Z',60,0,{modelKey:key}),dev('q','switch','Q',90,300,{modelKey:'qfx10002-72q'})]),q=ports(b.devices[2]).find(x=>cageClass(b.devices[2],x)==='QSFP+')!;
 const one=plugCable(b,F('h','Fo45'),F('q',q),'mpo12-om4').board!,bare={...one,cables:[]};assert.equal(one.devices[0].autoOptics?.Fo45,'SR4-40');assert.equal(forgetChanged(one,bare),bare,'unplugging changes nothing');
 const set=(x:Board,d:Partial<Device>)=>forgetChanged(x,{...x,devices:x.devices.map((y,i)=>i?y:{...y,...d})}),again=(x:Board)=>optic(plugCable(x,F('h','Fo45'),F('z','Fo45'),'mpo12-om4').board!,'Fo45');
 assert.notEqual(again(b),'SR4-40');assert.equal(again(bare),again(b),'left behind by Automatic: replaced');
 const out=set(bare,{optics:{Fo45:'empty'}});assert.equal(out.devices[0].autoOptics,undefined);assert.equal(again(set(out,{optics:{Fo45:'SR4-40'}})),'SR4-40','taken out and fitted again by hand');
 assert.equal(again(set(bare,{opticPn:{Fo45:'QSFP-40G-SR4'}})),'SR4-40','a part number was picked');
 const far={...bare,devices:bare.devices.map((y,i)=>i===1?{...y,optics:{Fo45:'SR4-40' as const}}:y)},r=plugCable(far,F('h','Fo45'),F('z','Fo45'),'mpo12-om4').board!;assert.deepEqual([optic(r,'Fo45'),r.devices[1].optics?.Fo45,states(r)[0].up],['SR4-40','SR4-40',true],'it matches the learner\'s module at the far end');
});

/* ── v75: breakout mode and the cable must agree ─────────────────────────── */
const CFG=/^(ios|nxos|eos|junos|nvue|cumulus|sonic)$/;
const modeOf=(b:Board,id:string)=>(b.devices.find(d=>d.id===id)!.net as {breakout?:Record<string,{legs:number;speed:string}>}|undefined)?.breakout;
const withMode=(b:Board,id:string,port:string,speed='25g'):Board=>({...b,devices:b.devices.map(d=>d.id===id?{...d,net:{...d.net,breakout:{[port]:{legs:4,speed}}} as Device['net']}:d)});
const typed=(b:Board,id:string,port:string,p:object)=>{const d=b.devices.find(x=>x.id===id)!,r=commandsFor(d,'interface-breakout',{port,...p} as never) as {kind:string;lines:string[]};assert.equal(r.kind,'cli',`${d.modelKey}: ${JSON.stringify(r)}`);const x=cli(b,id,r.lines,newRt());assert.doesNotMatch(x.out,/^\s*(%|error|syntax|unknown)/im,`${d.modelKey}: ${r.lines.join(' / ')}\n${x.out}`);return x.b;};
/** a fast port → MPO trunk → breakout cassette → four LC cords */
const cassette=(model:string,g:10|25,byHand=false,panel=false)=>{const kind=(b:Board,k:string)=>({...b,devices:b.devices.map(d=>d.id==='p'?{...d,hw:{...d.hw,cassetteKind:k} as Device['hw']}:d)});
 let b=kind(board([dev('h','switch','H',0,0,{modelKey:model as never}),dev('p','patch','P',90,100,{modelKey:'fhd-1u-4cas' as never}),dev('m','patch','M',40,100,{modelKey:'mpo-2u-adapter' as never}),...[1,2,3,4].map(i=>dev('l'+i,LEG[g][0],'L'+i,i*90,300,{modelKey:LEG[g][1] as never}))]),'breakout-4xLC');
 const h=b.devices[0],p=ports(h).find(q=>cageClass(h,q)==='QSFP28')!;b={...b,devices:b.devices.map(d=>d.id==='h'?{...d,optics:{...d.optics,[p]:(g===10?'SR4-40':'SR4')}}:d)};
 const plug=(a:[string,string],z:[string,string],t:string)=>{const r=plugCable(b,F(...a),F(...z),t as CableType,byHand);assert.ok(r.board,`${model} ${t}: ${r.reason}`);b=r.board!;};
 if(byHand)b={...b,devices:b.devices.map(d=>/^l/.test(d.id)?{...d,optics:{...d.optics,[LEG[g][2]]:'SR' as const}}:d)};
 if(panel){plug(['m','Mpo1'],['h',p],'mpo12-om4');b={...b,cables:b.cables.map(c=>({...c,mpoGender:'MF' as const,polarity:'A' as const}))};plug(['m','Mpo2'],['p','Mpo1'],'mpo12-om4');}else plug(['h',p],['p','Mpo1'],'mpo12-om4');
 for(let i=1;i<=4;i++)plug(['p','Fo'+i],['l'+i,LEG[g][2]],'om4-lc-lc');return {b,p,kind};};
const legs=(b:Board)=>b.cables.filter(c=>/^Fo\d$/.test(c.a.port)&&c.a.device==='p').map(c=>linkStateOf(b,c.id)!);

test('v75: a normal cable in a port that is still split is a down link, on every switch that has the mode; the hint names the command, and typing it brings the link up',()=>{
 let n=0;for(const {key} of applianceModels.switch){const h=dev('h','switch','H',0,0,{modelKey:key as never}),seen=new Set<string>();if(!CFG.test(String(flavorOf(h))))continue;
  const fast=ports(h).filter(q=>/^(QSFP|OSFP)/.test(String(cageClass(h,q))));
  for(const p of [...fast].reverse()){const c=cageClass(h,p)!;if(seen.has(c))continue;seen.add(c);/* the last port of its kind: a lookup that falls back to the first one shows up here */const other=fast.find(q=>q!==p),b0=board([h,dev('z','switch','Z',60,0,{modelKey:key as never})]);
   const t=(['os2-lc-lc','mpo12-om4','qsfp28-dac','qsfpp-dac','mpo12-os2','qsfpdd-dac','osfp-dac','mpo16-om4','mpo12-om4-apc'] as CableType[]).find(x=>{const r=plugCable(b0,F('h',p),F('z',p),x);return r.board&&states(r.board)[0].up;});if(!t)continue;n++;
   const good=plugCable(b0,F('h',p),F('z',p),t).board!,tag=`${key} ${c} ${t}`,bad=withMode(good,'h',p,c==='QSFP+'?'10g':'25g'),s=states(bad)[0];
   assert.equal(s.up,false,tag);assert.match(s.reason,/split into 4 × (10|25)G, but the cable needs the whole port/,tag);
   const fixed=typed(bad,'h',cliName(bad.devices[0],p),{legs:1});assert.equal(modeOf(fixed,'h')?.[p],undefined,`${tag}: mode off`);assert.equal(states(fixed)[0].up,true,`${tag}: ${states(fixed)[0].reason}`);
   if(other){const two={...bad,devices:bad.devices.map(d=>d.id==='h'?{...d,net:{...d.net,breakout:{...modeOf(bad,'h'),[other]:{legs:4,speed:cageClass(h,other)==='QSFP+'?'10g':'25g'}}} as Device['net']}:d)},f=diagnoseGoal(two,undefined,{kind:'linkUp',a:F('h',p),b:{device:'z'}}).faults[0];assert.match(f.title,/needs the whole port/,tag);
    const done=typed(two,'h',f.fix!.intents![0].params!.port as string,{legs:1});assert.deepEqual([modeOf(done,'h')?.[p],modeOf(done,'h')?.[other]?.legs,states(done)[0].up],[undefined,4,true],`${tag}: the hint's own lines join this port and no other`);assert.equal(states(f.fix!.apply!(two))[0].up,true,`${tag} applied`);
    const shown=/Join the lanes again: (.+)\.$/.exec(f.why.expert)![1],own=(commandsFor(two.devices[0],'interface-breakout',{port:cliName(two.devices[0],p),legs:1} as never) as {lines:string[]}).lines.map(l=>l.trim());for(const l of shown.split(' / '))assert.ok(own.includes(l),`${tag}: shown "${l}", typed ${own.join(' / ')}`);}
   const auto=plugCable({...bad,cables:[]},F('h',p),F('z',p),t);assert.ok(auto.board,tag);assert.equal(states(auto.board!)[0].up,true,`${tag} Automatic`);assert.ok(auto.seated.some(x=>/breakout mode off/.test(x)),tag);
   assert.equal(modeOf(plugCable({...bad,cables:[]},F('h',p),F('z',p),t,true).board!,'h')?.[p]?.legs,4,`${tag}: Manual leaves the mode alone`);}}
 assert.ok(n>30,`${n} ports`);
});
test('v75: a breakout cassette needs breakout mode at the speed of the module, also through an MPO adapter panel; Automatic sets it, Manual says so, and the command brings the lanes up',()=>{
 let n=0;for(const {key} of applianceModels.switch){const h=dev('h','switch','H',0,0,{modelKey:key as never});if(!CFG.test(String(flavorOf(h)))||!ports(h).some(q=>cageClass(h,q)==='QSFP28'))continue;
  for(const g of [10,25] as const)for(const panel of [false,true]){n++;const tag=`${key} ${g}G${panel?' through a panel':''}`,a=cassette(key,g,false,panel);
   assert.deepEqual(modeOf(a.b,'h')?.[a.p],{legs:4,speed:`${g}g`},tag);assert.deepEqual(legs(a.b).map(s=>[s.up,s.speedMbps]),Array(4).fill([true,g*1000]),`${tag}: ${legs(a.b)[0]?.reason}`);
   if(panel)continue;const m=cassette(key,g,true);assert.equal(modeOf(m.b,'h'),undefined,tag);assert.ok(legs(m.b).every(s=>!s.up&&new RegExp(`not configured for breakout \\(4 × ${g}G\\)`).test(s.reason)),`${tag}: ${legs(m.b)[0].reason}`);
   const done=typed(m.b,'h',cliName(m.b.devices[0],m.p),{legs:4,speed:`${g}g`});assert.ok(legs(done).every(s=>s.up),`${tag} typed: ${legs(done)[0].reason}`);}}
 assert.ok(n>20,`${n} splits`);
});
test('v75: changing the cassettes of a panel sets the mode at the far end of the trunk; a pair-wise cassette changes nothing',()=>{
 const m=cassette('c9500-48y4c',25,true),r=withPanelModes(m.b,'p');assert.equal(r.what.length,1);assert.ok(legs(r.board).every(s=>s.up));assert.deepEqual(withPanelModes(r.board,'p').what,[]);
 assert.deepEqual(withPanelModes(m.kind(m.b,'pairwise'),'p').what,[]);
});
test('v75: saves from before keep their links up: the mode is matched to the cable, the map says so, and a split port with nothing in it stays split',()=>{
 const old=(b:Board)=>JSON.stringify({...JSON.parse(serializeBoard(b)),layoutRev:4});
 for(const key of ['c9500-48y4c','arista-7050cx3-32s','nexus-9336c-fx2']){const h=dev('h','switch','H',0,0,{modelKey:key as never}),p=ports(h).find(q=>cageClass(h,q)==='QSFP28')!,b0=board([h,dev('z','switch','Z',60,0,{modelKey:key as never})]);
  const good=plugCable(b0,F('h',p),F('z',p),'mpo12-om4').board!,b=withMode(good,'h',p),x=parseBoard(old(b));assert.equal(states(x)[0].up,true,`${key}: ${states(x)[0].reason}`);assert.equal(modeOf(x,'h'),undefined);assert.ok(x.notes?.some(q=>/breakout mode was turned off for you/.test(q.text)),key);
  assert.equal(states(parseBoard(serializeBoard(b)))[0].up,false,`${key}: a save made now keeps what the learner set`);
  const free=parseBoard(old({...b,cables:[]}));assert.equal(modeOf(free,'h')?.[p]?.legs,4);assert.ok(!free.notes?.length);
  const c=cassette(key,25,true),y=parseBoard(old(c.b));assert.deepEqual(modeOf(y,'h')?.[c.p],{legs:4,speed:'25g'},key);assert.ok(legs(y).every(s=>s.up),key);assert.ok(y.notes?.some(q=>/breakout cassette behind this device/.test(q.text)));}
 const p=ports(dev('h','switch','H',0,0,{modelKey:'arista-7050cx3-32s'})).find(q=>cageClass(dev('h','switch','H',0,0,{modelKey:'arista-7050cx3-32s'}),q)==='QSFP28')!;
 const e=withMode(plugCable(board([dev('h','switch','H',0,0,{modelKey:'arista-7050cx3-32s'}),dev('z','switch','Z',60,0,{modelKey:'arista-7050cx3-32s'})]),F('h',p),F('z',p),'mpo12-om4').board!,'h',p);
 const e2={...e,devices:e.devices.map(d=>d.id==='h'?{...d,net:{...d.net,ifaces:{[`${p}/1`]:{description:'uplink'}}} as Device['net']}:d)};
 assert.equal(parseBoard(old(e2)).devices[0].net?.ifaces?.[p]?.description,'uplink','EOS: the settings kept on lane 1 come back to the port');
});
test('v75: NVUE: with one port split, later changes still apply, a second port splits, and `1x` or `unset` joins a port again',()=>{
 let b=board([dev('h','switch','H',0,0,{modelKey:'sn5600' as never})]);const go=(...l:string[])=>{const r=cli(b,'h',[...l,'nv config apply'],newRt());assert.doesNotMatch(r.out,/error|invalid/i,l.join());b=r.b;},m=()=>Object.keys(modeOf(b,'h')??{}).length;
 go('nv set interface swp1 link breakout 4x');assert.equal(m(),1);go('nv set interface swp5 description uplink');assert.equal(m(),1);go('nv set interface swp2 link breakout 2x');assert.equal(m(),2);
 go('nv set interface swp1 link breakout 1x');assert.equal(m(),1);go('nv unset interface swp2 link breakout');assert.equal(m(),0);
});
test('v75: SN5600 with a trunk to a breakout cassette (or a breakout cable) already in the port: the command the hint shows is accepted and brings the lanes up',()=>{
 const key='sn5600' as never;let b=board([dev('h','switch','H',0,0,{modelKey:key}),dev('p','patch','P',90,100,{modelKey:'fhd-1u-4cas' as never,hw:{cassetteKind:'breakout-4xLC'} as never}),...[1,2,3,4].map(i=>dev('l'+i,'switch','L'+i,i*90,300,{modelKey:'nexus-9336c-fx2'}))]);
 let x:Board={...b,devices:b.devices.map(d=>d.id==='h'?{...d,optics:{Fo2:'2xDR4-800' as never}}:/^l/.test(d.id)?{...d,optics:{Fo1:'DR1' as never}}:d)};
 for(const [a,z,t] of [[F('h','Fo2'),F('p','Mpo1'),'mpo12-os2'],...[1,2,3,4].map(i=>[F('p','Fo'+i),F('l'+i,'Fo1'),'os2-lc-lc'] as const)] as const){const r=plugCable(x,a,z,t as CableType,true);assert.ok(r.board,r.reason);x=r.board!;}
 assert.ok(legs(x).length===4&&legs(x).every(s=>!s.up&&/not configured for breakout \(4 × 100G\)/.test(s.reason)),legs(x)[0].reason);
 const shown=/Configure: (.+)\.$/.exec(buildCtx(x).phys.find(q=>q.kind==='breakout')!.detail)![1];assert.equal(shown,'nv set interface swp2 link breakout 4x100G');
 const y=cli(x,'h',[shown,'nv config apply'],newRt());assert.doesNotMatch(y.out,/error|invalid/i);assert.ok(legs(y.b).every(s=>s.up),`typed: ${legs(y.b)[0].reason}`);
 b=board([dev('h','switch','H',0,0,{modelKey:key}),dev('z','switch','Z',90,0,{modelKey:'arista-7060dx4-32'})]);const c=plugCable(b,F('h','Fo2'),F('z','Fo1'),'osfp-2x400g-dac');assert.ok(c.board,c.reason);
 const r=cli(c.board!,'h',['nv set interface swp2 link breakout 2x','nv set interface swp5 description uplink','nv config apply'],newRt());assert.doesNotMatch(r.out,/error|invalid/i);assert.equal(r.b.devices[0].net?.ifaces?.Fo5?.description,'uplink');
});
