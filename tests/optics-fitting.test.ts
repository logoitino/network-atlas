import test from 'node:test';
import assert from 'node:assert/strict';
import {board,dev,seat} from '../src/exercises/kit.ts';
import {parseBoard,ports,type Cable,type Board,type Endpoint,type Kind} from '../src/board.ts';
import {adviseTypes,handWaiting,linkCable,restoreHand,settleHand,cageOf,cableForModule,fitDone,fitNeed,fitPlan,FAMILY_WHY,familyOf,isCableEnd,manualPlug,moduleOptions,needText,putBack,seatedModule,stepCables,takeApart,whyFirst} from '../src/fitting.ts';
import {acceptsCable,plugCable,TRAY} from '../src/liveGuide.ts';
import {OPTIC_TYPES} from '../src/opticsCatalog.ts';
import {applianceModels} from '../src/references.ts';
import {opticFitsCage,QSFP_OPTICS,type QsfpOptic} from '../src/optics.ts';
import {CAGE_LADDER,cageTakes,devicesBySpeed,LINK_SPEEDS,OPTICS_LESSONS,OPTICS_SOURCES} from '../src/learn/opticsGuide.ts';
import {EXERCISES} from '../src/exercises/index.ts';
import {buildHowTo,howToCards} from '../src/learn/howtos.ts';
import {defaultRequest,planNetwork} from '../src/planner/index.ts';
import {buildGuideHowTo} from '../src/ui/buildGuideHowTo.ts';
import {learnerCables} from '../src/ui/optics/byHand.ts';
import {fecDefault,withBreakoutMode} from '../src/net/optlink.ts';
import {linkStateOf} from '../src/net/topology.ts';
import {physicalPortForSlot} from '../src/physicalPorts.ts';
import {portView} from '../src/portView.ts';
import {searchStartHub} from '../src/search.ts';
import {LEARN_SECTIONS} from '../src/ui/navOrder.ts';

const F=(device:string,port:string):Endpoint=>({device,port});
const two=():Board=>board([dev('sw1','switch','SW1',300,100,{optics:{Fo1:'empty'}}),dev('sw2','switch','SW2',800,100,{optics:{Fo1:'empty'}}),dev('leaf','switch','LEAF',300,400,{modelKey:'c9500-48y4c'}),dev('srv','server','SRV',300,500,{modelKey:'r660'})]);

test('v72: manual fitting refuses a cable until both cages hold a module, then links; automatic still seats both',()=>{
 let b=two();const a=F('sw1','Fo1'),z=F('sw2','Fo1');
 const auto=plugCable(b,a,z,'os2-lc-lc');assert.ok(auto.board);assert.equal(seatedModule(auto.board!.devices[0],'Fo1'),'LR');
 let r=manualPlug(b,a,z,'os2-lc-lc');assert.equal(r.board,undefined);assert.deepEqual(r.need?.end,a);assert.equal(r.need?.want,'LR');assert.match(r.reason,/empty SFP\+ cage\. Fit the module first: 10GBASE-LR/);
 b=seat(b,'sw1','Fo1','LR');r=manualPlug(b,a,z,'os2-lc-lc');assert.deepEqual(r.need?.end,z,'the second end is asked for next');
 b=seat(b,'sw2','Fo1','LR');r=manualPlug(b,a,z,'os2-lc-lc');assert.ok(r.board);assert.equal(r.board!.cables.length,1);
 assert.match(needText(b,fitNeed(b,a,'om4-lc-lc')!,'om4-lc-lc'),/holds a 10GBASE-LR module, which does not work with OM4/);
});
test('v72: a DAC needs no module, and a seated module has to come out first',()=>{
 const b=two(),a=F('leaf','Fo3'),z=F('srv','Fo1');assert.ok(manualPlug(b,a,z,'sfp28-dac').board);
 const r=manualPlug(seat(b,'leaf','Fo3','SR'),a,z,'sfp28-dac');assert.equal(r.board,undefined);assert.equal(r.need?.want,'empty');assert.match(r.reason,/take the module out first/);
});
test('v72: every model in the library: an empty cage always asks for a module, and every module the picker offers lets the cable in',()=>{
 let n=0;
 for(const [kind,list] of Object.entries(applianceModels) as [Kind,{key:string}[]][])for(const m of list){if(kind==='patch')continue;
  const b=board([dev('a',kind,'A',0,0,{modelKey:m.key as never}),dev('b',kind,'B',400,0,{modelKey:m.key as never})]),by=new Map<string,string>();
  for(const p of ports(b.devices[0])){const c=cageOf(b.devices[0],p);if(c&&!by.has(c))by.set(c,p);}
  for(const [,p] of by)for(const t of TRAY){if(!acceptsCable(b,F('a',p),t).ok||/dac|aoc|aec|stack/.test(t)||seatedModule(b.devices[0],p)!=='empty')continue;n++;
   assert.ok(fitNeed(b,F('a',p),t),`${m.key} ${p} ${t}: asks for a module`);assert.equal(manualPlug(b,F('a',p),F('b',p),t).board,undefined,`${m.key} ${p} ${t}: never seated silently`);
   const o=moduleOptions(b,F('a',p),{type:t});assert.ok(o.fits.length||t==='cat5e-ethernet'&&/Cat6A/.test(o.ruledOut.map(x=>x.why).join()),`${m.key} ${p} ${t}: something to offer`);
   for(const x of o.fits)assert.equal(fitNeed(seat(b,'a',p,x.kind),F('a',p),t),undefined,`${m.key} ${p}: ${x.kind} takes ${t}`);}}
 assert.ok(n>500,`${n} model / cage / cable combinations`);
});
test('v72: whatever the picker offers with a known far end, the link engine then accepts (mixed models, DACs included)',()=>{
 const models=['c9300-48p','c9500-48y4c','c9500-32c','ms120-48lp','arista-7060dx4-32','sn5600','qfx10002-72q','ciena-8112','arista-7050cx4-24d8'],ds=models.map((m,i)=>dev(`d${i}`,'switch',m,i*200,0,{modelKey:m as never}));ds.push(dev('pa','firewall','PA',0,300,{modelKey:'pa-3220'}),dev('srv','server','SRV',300,300,{modelKey:'r660'}));
 const b=board(ds),cages=ds.flatMap(d=>{const by=new Map<string,string>();for(const p of ports(d)){const c=cageOf(d,p);if(c&&!by.has(c+(/HSCI/.test(p)?p:'')))by.set(c,p);}return [...by.values()].map(p=>F(d.id,p));});let n=0,none=0;
 for(const a of cages)for(const z of cages){if(a.device===z.device)continue;const o=moduleOptions(b,a,{peer:z});if(!o.fits.length){none++;assert.ok(o.ruledOut.length&&o.ruledOut.every(x=>x.why),'says why');}
  for(const x of o.fits){n++;const cable=x.cable!;if(isCableEnd(x.kind)){const r=manualPlug(b,a,z,cable);assert.ok(r.board,`${x.kind} ${a.device}/${a.port} to ${z.device}/${z.port}: ${r.reason}`);continue;}
   const s=seat(b,a.device,a.port,x.kind),far=moduleOptions(s,z,{peer:a,type:cable}).fits;assert.ok(far.length,`${x.kind} at ${a.device}/${a.port}: the far end ${z.device}/${z.port} has a match`);
   const r=manualPlug(seat(s,z.device,z.port,far[0].kind),a,z,cable);assert.ok(r.board,`${x.kind} + ${far[0].kind}: ${r.reason}`);}}
 assert.ok(n>300&&none>0,`${n} offers, ${none} pairs with nothing to offer`);
 const p=F('d0','Fo1'),q=F('d7','Fo1');const olt=seat(b,'d0','Fo1','GPON-OLT');assert.equal(fitNeed(olt,q,'os2-sc-apc',p)?.want,'GPON-ONT','the far end of an OLT is an ONT');
});
test('v72: breakout harnesses work by hand from either end, and restored legs take free lanes',()=>{
 const b=board([dev('sw','switch','SW',0,0,{modelKey:'c9500-48y4c'}),dev('dd','switch','DD',0,300,{modelKey:'arista-7060dx4-32'}),dev('q','switch','Q',300,300,{modelKey:'c9500-32c'}),...[1,2,3,4].map(i=>dev(`s${i}`,'server',`S${i}`,i*200,500,{modelKey:'r660'}))]);
 for(const [h,l,t,hk,lk] of [[F('sw','Fo45'),F('s1','Fo1'),'mpo12-lc-harness-om4','SR4-BO','SR'],[F('dd','Fo1'),F('q','Fo1'),'mpo12-lc-harness-os2','DR4-BO','DR1']] as const)for(const [a,z,ak,zk] of [[h,l,hk,lk],[l,h,lk,hk]] as const){
  const s=seat(b,a.device,a.port,ak),need=fitNeed(s,z,t,a);assert.equal(need?.want,zk,`${ak}: the other end needs ${zk}`);assert.equal(moduleOptions(s,z,{type:t,peer:a}).fits[0]?.kind,zk);assert.ok(moduleOptions(s,z,{peer:a}).fits.some(o=>o.kind===zk),'also without the harness in hand');assert.equal(linkCable(s,zk,a),t);
  assert.ok(manualPlug(seat(s,z.device,z.port,zk),a,z,t).board);assert.ok(moduleOptions(b,a,{type:t,peer:z}).fits.some(o=>o.kind===ak));}
 /* 100G SR4 lanes run at 25G: a 10G port gets the 40G SR4, whose lanes run at 10G, from either end */
 const t10=dev('t10','switch','T10',900,0,{modelKey:'c9300-48p'}),wb=board([...b.devices,t10,dev('q56','switch','Q56',900,300,{modelKey:'arista-7050cx4-24d8'})]);
 for(const q of [F('sw','Fo45'),F('q56','Fo1'),F('dd','Fo1')]){const o=moduleOptions(wb,q,{peer:F('t10','Fo1')});assert.deepEqual(o.fits.map(x=>x.kind),['SR4-40']);assert.equal(o.fits[0].cable,'mpo12-lc-harness-om4');assert.match(whyFirst(o),/breakout mode/);assert.deepEqual(moduleOptions(wb,F('t10','Fo1'),{peer:q}).fits.map(x=>x.kind),['SR']);}
 assert.equal(moduleOptions(wb,F('sw','Fo45'),{peer:F('s1','Fo1')}).fits.some(o=>o.kind==='SR4-BO'),true);
 let x=b;for(const i of [1,2,3,4])x=plugCable(x,F('sw','Fo45'),F(`s${i}`,'Fo1'),'qsfp28-4x25g-dac').board!;
 const {board:open,taken}=takeApart(x,x.cables);let y=open;for(const i of [1,3])y=manualPlug(y,F('sw','Fo45'),F(`s${i}`,'Fo1'),'qsfp28-4x25g-dac').board!;
 const back=putBack(y,taken);assert.equal(back.cables.length,4);assert.deepEqual(back.cables.map(c=>c.lane??1).sort(),[1,2,3,4]);
});
test('v72: waiting links live on the board: they survive a save, never touch other cables, and end when done or left out',()=>{
 const h=buildHowTo('small-office','simple'),b=h.start!(),s=h.steps.filter(learnerCables)[1],{board:open,taken}=takeApart(b,stepCables(b,s)),w:Board={...open,handLinks:[{guide:h.id,step:s.id,...taken}]};
 const saved=parseBoard(JSON.stringify(w));assert.equal(saved.handLinks?.length,1);assert.equal(handWaiting(saved).length,1);
 const all=restoreHand(saved);assert.ok(s.check!(all).ok);assert.equal(handWaiting(all).length,0);assert.ok(all.handLinks![0].given&&all.handLinks![0].done);
 assert.equal(parseBoard(JSON.stringify({...w,handLinks:[{...w.handLinks![0],modules:[{end:{device:taken.cables[0].b.device,port:'Fo1'},module:'BOGUS'}]}]})).handLinks,undefined,'an unknown module drops the entry');
 const c=taken.cables[0],other=open.devices.find(d=>d.id!==c.a.device&&d.id!==c.b.device&&d.kind==='switch'),mine={...c,id:'mine',b:{device:other?.id??'srv-1',port:'Cu40'}} as Cable;
 const busy=restoreHand({...w,cables:[...w.cables,mine]});assert.ok(busy.cables.some(x=>x.id==='mine'),'a cable the learner put there stays');
 const done=settleHand({...w,cables:[...w.cables,{...taken.cables[0],id:'by-hand'},...taken.cables.slice(1)]});assert.ok(done.handLinks![0].done);assert.equal(handWaiting({...done,cables:open.cables}).length,0,'finished work is not offered again');
 assert.equal(handWaiting(buildHowTo('campus','simple').start!()).length,0,'another network has nothing waiting');
});
test('v72: the first suggestion always ends in a working link: every maker and cage type, judged by the full engine (vendor lock, speed, reach)',()=>{
 type Rep={kind:Kind;key:string;p:string};const reps=new Map<string,Rep>();
 for(const [kind,list] of Object.entries(applianceModels) as [Kind,{key:string;brand:string}[]][])for(const m of list){if(kind==='patch')continue;const d=dev('x',kind,'X',0,0,{modelKey:m.key as never}),seen=new Set<string>();
  for(const p of ports(d)){const c=cageOf(d,p);if(!c||seen.has(c)||seatedModule(d,p)!=='empty')continue;seen.add(c);const k=`${m.brand}|${c}|${physicalPortForSlot(d,p)?.opticalRates?.join()}`;if(!reps.has(k))reps.set(k,{kind,key:m.key,p});}}
 let n=0;for(const m of [undefined,400,10000,80000])for(const x of reps.values())for(const y of reps.values()){const b=board([dev('a',x.kind,'A',0,0,{modelKey:x.key as never}),dev('z',y.kind,'Z',60,0,{modelKey:y.key as never})]),a=F('a',x.p),z=F('z',y.p),o=moduleOptions(b,a,{peer:z,distanceM:m}).fits[0];if(!o)continue;n++;
  let r;if(isCableEnd(o.kind))r=manualPlug(b,a,z,o.cable!);else{const s=seat(b,'a',x.p,o.kind),t=o.cable!;r=manualPlug(seat(s,'z',y.p,moduleOptions(s,z,{peer:a,type:t}).fits[0].kind),a,z,t);}
  if(r.board)r.board=withBreakoutMode(r.board,r.board.cables[0])?.board??r.board; /* a split also needs breakout mode: the picker says so */
  const st=r.board&&linkStateOf(m?{...r.board,cables:r.board.cables.map(c=>({...c,lengthM:m}))}:r.board,r.board.cables[0].id);assert.ok(st?.up,`${m??'no'} m, ${x.key} ${x.p} to ${y.key} ${y.p}: ${o.name}: ${st?.reason??r.reason}`);}
 assert.ok(n>3500,`${n} pairs`);
 const lr=seat(two(),'sw1','Fo1','LR');assert.equal(moduleOptions(lr,F('sw2','Fo1'),{peer:F('sw1','Fo1')}).fits[0].kind,'LR','the far end gets the same module, not a shorter one');
 assert.match(whyFirst(moduleOptions(two(),F('sw1','Fo1'),{distanceM:80000})),/That is its limit/);
 // the picker never names a part the switch would refuse
 for(const x of reps.values()){const d=dev('a',x.kind,'A',0,0,{modelKey:x.key as never});for(const o of moduleOptions(board([d]),F('a',x.p)).fits)assert.doesNotMatch(o.pn,/^GEN-/);}
});
test('v72: the port card and the engine agree on the vendor lock',()=>{
 const pair=(pn?:string)=>{const b=board([dev('a','switch','A',0,0,{modelKey:'arista-7050cx3-32s',optics:{Fo33:'SR'}}),dev('z','switch','Z',60,0,{modelKey:'arista-7050cx3-32s',optics:{Fo33:'SR'}})]);if(pn)b.devices[0]={...b.devices[0],opticPn:{Fo33:pn}};const r=manualPlug(b,F('a','Fo33'),F('z','Fo33'),'om4-lc-lc').board!;
  return {up:linkStateOf(r,r.cables[0].id)!.up,level:portView(r,undefined,r.devices[0],'Fo33').transceiver?.coding?.level};};
 assert.deepEqual(pair(),{up:true,level:'ok'});assert.deepEqual(pair('SFP-10G-SR'),{up:true,level:'ok'},'Arista sells an SFP-10G-SR of its own');assert.deepEqual(pair('GEN-10GBASE-SR'),{up:false,level:'errdisable'});
});
test('v72: 25G LR needs RS-FEC like the other 25G optics (Cisco 25G SFP28 data sheet), in an adapter too; power and long spans are said',()=>{
 for(const o of ['SR','LR','QSA28-LR'])assert.equal(fecDefault(o,25000).mode,'rs',o);
 for(const fec of [undefined,'rs']){const b=board([dev('q','switch','Q',0,0,{modelKey:'c9500-48y4c',optics:{Fo45:'QSA28-LR'}}),dev('l','switch','L',60,0,{modelKey:'c9500-48y4c',optics:{Fo1:'LR'},...(fec?{net:{ifaces:{Fo1:{fec}}} as never}:{})})]),r=manualPlug(b,F('q','Fo45'),F('l','Fo1'),'os2-lc-lc').board!;assert.ok(linkStateOf(r,r.cables[0].id)?.up,`far end fec ${fec}`);}
 const osfp=board([dev('a','switch','A',0,0,{modelKey:'sn5600'})]),far=moduleOptions(osfp,F('a','Fo1'),{distanceM:80000});assert.equal(far.fits[0].kind,'ZR-800');assert.match(whyFirst(far),/needs optical amplifiers/);
 const dd=moduleOptions(board([dev('a','switch','A',0,0,{modelKey:'arista-7060dx4-32'})]),F('a','Fo1'));assert.match(dd.ruledOut.find(o=>o.kind==='ZRP-400')!.why,/Draws 22 W; this QSFP-DD cage gives 20 W/);
});
test('v72: an optical circuit switch takes bare single-mode fiber, never a module',()=>{
 const b=board([dev('o','router','OCS',0,0,{modelKey:'polatis-7000n'}),dev('s','switch','S',60,0,{modelKey:'c9300-48p'})]);assert.equal(cageOf(b.devices[0],'Fo1'),undefined);
 const o=moduleOptions(b,F('s','Fo1'),{peer:F('o','Fo1')});assert.equal(o.fits[0].kind,'LR');assert.ok(o.fits.every(x=>x.cable==='os2-lc-lc'));
 assert.ok(manualPlug(seat(b,'s','Fo1','LR'),F('s','Fo1'),F('o','Fo1'),'os2-lc-lc').board);assert.ok(!devicesBySpeed().some(d=>d.key==='polatis-7000n'));
});
test('v72: suggestions follow distance, and say why',()=>{
 const b=two(),e=F('sw1','Fo1'),best=(m:number)=>moduleOptions(b,e,{peer:F('sw2','Fo1'),distanceM:m}).fits[0]?.kind;
 assert.equal(best(2),'DAC');assert.equal(best(80),'SR');assert.equal(best(2000),'LR');assert.equal(best(40000),'ER');
 const far=moduleOptions(b,e,{distanceM:2000});assert.match(whyFirst(far),/reaches 10 km/);assert.match(far.ruledOut.find(o=>o.kind==='SR')!.why,/Reaches 400 m; this run is 2 km/);
 const cat5=moduleOptions(b,e,{type:'cat5e-ethernet'});assert.deepEqual(cat5.fits.map(o=>o.kind),['T1G']);
 const T=Object.values(OPTIC_TYPES),top=(g:number,m:number)=>adviseTypes(g,m,T)[0].type.printed;
 assert.equal(top(25,80),'25GBASE-SR');assert.equal(top(100,2),'100G DAC');assert.equal(top(100,80),'100GBASE-SR4');assert.equal(top(400,400),'400GBASE-DR4');assert.equal(top(100,400),'100GBASE-DR');
 assert.ok(adviseTypes(100,2000,T).filter(r=>r.ok).every(r=>r.reachM>=2000));
});
test('v72: the guide lists modules then cable, and ticks them from the board',()=>{
 const b=two(),after=plugCable(b,F('sw1','Fo1'),F('sw2','Fo1'),'os2-lc-lc').board!,plan=fitPlan(b,after);
 assert.deepEqual(plan.map(i=>i.kind),['module','module','cable']);assert.ok(plan.every(i=>!fitDone(b,i)));
 const half=seat(b,'sw1','Fo1','LR');assert.deepEqual(plan.map(i=>fitDone(half,i)),[true,false,false]);assert.ok(plan.every(i=>fitDone(after,i)));
 assert.deepEqual(fitPlan(b,b),[]);
});
test('v72: every module kind has a family with a reason and a cost, and its own cable is accepted by a cage it fits',()=>{
 for(const k of [...Object.keys(QSFP_OPTICS),'SR','LR','LX','ZX','ER','ZR','T1G','T10G']){assert.ok(FAMILY_WHY[familyOf(k)]?.pick&&FAMILY_WHY[familyOf(k)].cost,k);assert.ok(cableForModule(k)||isCableEnd(k),k);}
 for(const c of CAGE_LADDER)for(const k of Object.keys(QSFP_OPTICS) as QsfpOptic[])if(opticFitsCage(k,c))assert.ok(cageTakes(c).includes(QSFP_OPTICS[k].cls));
});
test('v72: lessons are complete, sourced, and link to real exercises; search and the menu reach them',()=>{
 assert.equal(new Set(OPTICS_LESSONS.map(l=>l.id)).size,OPTICS_LESSONS.length);assert.equal(OPTICS_LESSONS.length,12);
 for(const l of OPTICS_LESSONS){assert.ok(l.src.length&&l.src.every(s=>/^https:/.test(OPTICS_SOURCES[s].url)),l.id);assert.ok(l.check.choices[l.check.answer]);if(l.lab)assert.ok(EXERCISES.some(e=>e.id===l.lab!.exercise),l.lab.exercise);if(l.table)for(const r of l.table.rows)assert.equal(r.length,l.table.head.length);}
 assert.ok(LEARN_SECTIONS.some(s=>s.items.some(i=>i.id==='optics')));
 assert.ok(searchStartHub('multimode single-mode').some(h=>h.action.kind==='optics'));
 const d=devicesBySpeed();for(const g of LINK_SPEEDS)assert.ok(d.some(x=>x.ports.some(p=>p.module&&p.speedG===g)),`${g}G`);
});
test('v72: a guide’s own links can be taken apart, connected by hand, and put back by "Do it for me"',()=>{
 let steps=0,links=0;
 const levels=(['home','small-business','commercial','enterprise','data-center'] as const).map(t=>{const p=planNetwork(defaultRequest(t as never),{unconfigured:true}) as {title:string;board:Board;buildGuide:never};return {h:buildGuideHowTo(p.title,p.buildGuide,()=>undefined as never,new Map()),b:p.board,id:t as string};});
 for(const {h,b,id} of [...levels,...howToCards().map(c=>{const h=buildHowTo(c.id,'simple');return {h,b:h.start!(),id:c.id as string};})]){
  for(const s of h.steps.filter(learnerCables)){const cs=stepCables(b,s);if(!cs.length)continue;steps++;links+=cs.length;
   const {board:open,taken}=takeApart(b,cs);assert.equal(s.check!(open).ok,false,`${id}: ${s.title} is open again`);assert.equal(open.cables.length,b.cables.length-cs.length);
   const back=putBack(open,taken);assert.ok(s.check!(back).ok,`${id}: ${s.title} goes back`);assert.deepEqual(new Set(back.cables.map(c=>c.id)),new Set(b.cables.map(c=>c.id)));
   for(const m of taken.modules)assert.equal(seatedModule(back.devices.find(d=>d.id===m.end.device)!,m.end.port),m.module);
   const w=parseBoard(JSON.stringify({...open,handLinks:[{guide:h.id,step:s.id,...taken}]}));assert.equal(w.handLinks?.[0]?.cables.length,taken.cables.length,`${id}: ${s.title} survives a save`);assert.equal(w.handLinks![0].modules.length,taken.modules.length);assert.ok(s.check!(restoreHand(w)).ok);
   if(steps%7===0){ // by hand, item by item, in the order the guide lists them
    let x=open;for(const i of fitPlan(open,back)){if(i.kind==='module')x=seat(x,i.end.device,i.end.port,i.module);else{const r=manualPlug(x,i.a,i.b,i.type);assert.ok(r.board,`${id}: ${s.title}: ${r.reason}`);x=r.board!;}}
    assert.ok(s.check!(x).ok,`${id}: ${s.title} by hand`);}}}
 assert.ok(steps>150&&links>500,`${steps} steps, ${links} links`);
});
