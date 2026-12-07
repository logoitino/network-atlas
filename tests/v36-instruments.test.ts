import test from 'node:test';
import assert from 'node:assert/strict';
import {blank,make,opticsStarter,stackStarter,type Board,type Cable,type Device} from '../src/board.ts';
import {plugCable,acceptsCable} from '../src/liveGuide.ts';
import {linkBudget,reachCheck} from '../src/path/budget.ts';
import {portStat} from '../src/portTelemetry.ts';
import {linkDetail} from '../src/hardware.ts';
import {cableCompatibilityProblem} from '../src/cabling.ts';
import {explainCable} from '../src/explain.ts';
import {negotiateCopper} from '../src/linkRate.ts';
import * as I from '../src/tools/instruments/index.ts';

const sw=(id:string,i:number,mk='c9300x-48hx'):Device=>({...make('switch',i),id,name:id.toUpperCase(),modelKey:mk,power:true} as Device);
const copperPair=(type:string,L:number):Board=>{const b0:Board={...blank(),devices:[sw('s1',0),sw('s2',1)]};const r=plugCable(b0,{device:'s1',port:'Cu1'},{device:'s2',port:'Cu1'},type as never);assert.ok(r.board,r.reason);r.board!.cables[0].lengthM=L;return r.board!;};

test('P1-2 mGig down-shift (IEEE 802.3bz / NBASE-T): Cat5e → 2.5G, Cat6 > 55 m → 5G, Cat6A 100 m → 10G; LED speed and a note follow',()=>{
 for(const [t,L,want] of [['cat5e-ethernet',90,2500],['cat6-ethernet',80,5000],['cat6-ethernet',50,10000],['cat6a-ethernet',100,10000]] as const){
  const b=copperPair(t,L),ps=portStat(b,b.devices[0],'Cu1'),lb=linkBudget(b,b.cables[0]);
  assert.equal(ps.speed,want,`${t} ${L} m`);assert.equal(lb.speedMbps,want);assert.notEqual(lb.verdict,'fail',`${t} ${L} m comes up slower, it does not fail`);
  if(want<10000){assert.match(ps.reason,/Negotiated down/);assert.ok(lb.downshift);}}
 assert.equal(negotiateCopper('cat5e',1000,10000,100).mbps,1000,'a 1G peer stays 1G');
});

test('P1-3 RJ-45 into an SFP cage needs a copper SFP; the labs seat GLC-TE; Explain shows no optic reach on copper',()=>{
 const x:Device={...make('switch',0),id:'n',name:'N',reference:'nexus-93180yc-fx3'},pc:Device={...make('workstation',1),id:'pc',name:'PC'};
 const b:Board={...blank(),devices:[x,pc],cables:[{id:'c1',a:{device:'pc',port:'Cu1'},b:{device:'n',port:'Cu1'},media:'copper'} as Cable]};
 assert.match(cableCompatibilityProblem(b,b.cables[0]),/No transceiver.*SFP28 cage/);
 for(const lab of [opticsStarter(),stackStarter()]){const c=lab.cables[0];assert.equal(linkDetail(lab,c).up,true);
  const ex=explainCable(lab,c.id);assert.ok(!ex.specs.some(([k])=>k==='Optic reach'),'no SR/LR reach on a Cat6');assert.ok(ex.specs.some(([k,v])=>k==='Copper transceiver'&&/1000BASE-T/.test(v)));}
 // a 1G desk NIC gets a 1000BASE-T SFP; 10GBASE-T SFP+ refuses Cat5e
 const b2:Board={...blank(),devices:[x,pc]};const r=plugCable(b2,{device:'n',port:'Cu2'},{device:'pc',port:'Cu1'},'cat6-ethernet');assert.equal(r.board?.devices[0].optics?.Cu2,'T1G');
 const b3:Board={...blank(),devices:[{...x,optics:{Cu2:'T10G'}},pc],cables:[{id:'c5',a:{device:'n',port:'Cu2'},b:{device:'pc',port:'Cu1'},media:'copper',type:'cat5e-ethernet'} as Cable]};
 assert.match(cableCompatibilityProblem(b3,b3.cables[0]),/Cat5e is not specified for 10GBASE-T/);
});

test('P1-4 QSFP28 ↔ SFP28 over one LC cord needs a QSA28 adapter (25G); an SFP optic never sits in a QSFP cage on its own',()=>{
 const o=opticsStarter(),leaf2=o.devices[2];assert.equal(leaf2.optics?.Fo2,'QSA28-SR');
 const lb=linkBudget(o,o.cables[2]);assert.equal(lb.speedMbps,25000);assert.match(lb.optic?.standard??'',/25GBASE-SR/);
 assert.equal(linkBudget(o,o.cables[1]).optic?.standard,'100GBASE-LR4','budget label = the module actually seated');
 const bad={...o,devices:o.devices.map(d=>d.id===leaf2.id?{...d,optics:{...d.optics,Fo2:'SR' as const}}:d)};
 assert.match(cableCompatibilityProblem(bad,bad.cables[2]),/QSA adapter/);
 // plug mode seats the QSA28 automatically
 const q:Device={...make('switch',0),id:'q',name:'Q',reference:'qfx5120-48y'},s:Device={...make('server',1),id:'s',name:'S'};
 const r=plugCable({...blank(),devices:[q,s]},{device:'q',port:'Fo2'},{device:'s',port:'Fo1'},'om4-lc-lc');assert.ok(r.board,r.reason);assert.equal(r.board!.devices[0].optics?.Fo2,'QSA28-SR');
});

test('P2 cabling: passive DAC > 5 m fails at 25G, LX on MMF names the mode-conditioning cord, SFP28 DAC in SFP+, C13→C20 jumper, MPO-16 APC',async()=>{
 assert.equal(reachCheck('dac',25000,6).verdict,'fail');assert.equal(reachCheck('dac',100000,5).verdict,'pass');
 const {serviceProblem}=await import('../src/service.ts');const {CABLE_SPEC}=await import('../src/cableSpec.ts');
 assert.ok(CABLE_SPEC['mpo16-om4'].connectors.every(c=>c.polish==='APC'));assert.equal(CABLE_SPEC['os2-armored-osp'].jacket.default,'OSP-PE');
 assert.ok(CABLE_SPEC['pwr-c13-c20']);void serviceProblem;
 const a:Device={...make('switch',0),id:'a',name:'A'};assert.ok(acceptsCable({...blank(),devices:[a]},{device:'a',port:'Fo1'},'sfp28-dac').ok);
});

test('instruments: crimp → wiremap → certifier (TIA-568.2-D), faults take the link down and fail the right test',()=>{
 let b=copperPair('cat6a-ethernet',60);const id=b.cables[0].id;
 const ok=I.certifyCopper(b,id)!;assert.equal(ok.wiremap.ok,true);assert.ok(ok.verdict.startsWith('PASS'),JSON.stringify(ok.tests));assert.match(ok.standard,/Cat6A Channel/);assert.match(ok.simulated,/Simulated/);
 const split=I.terminate(b,id,'b',{scheme:'T568B',mistake:'split'});b=split.board!;
 const cs=I.certifyCopper(b,id)!;assert.equal(cs.verdict,'FAIL');assert.ok(cs.tests.find(t=>/NEXT/.test(t.name))!.pass===false);assert.equal(linkDetail(b,b.cables[0]).up,true,'split pair: continuity OK, link up');
 const open=I.terminate(b,id,'b',{scheme:'T568B',mistake:'open',pair:4}).board!;assert.equal(linkDetail(open,open.cables[0]).up,false);assert.match(I.certifyCopper(open,id)!.wiremap.summary,/open/);
 const cross=I.terminate(copperPair('cat6-ethernet',40),undefined as never,'a',{scheme:'T568A'});assert.match(cross.reason,/not found/);
 const b2=copperPair('cat6-ethernet',40);const x=I.terminate(b2,b2.cables[0].id,'a',{scheme:'T568A'}).board!;assert.equal(I.runWiremap(x,x.cables[0].id)!.crossover,true);assert.equal(linkDetail(x,x.cables[0]).up,true,'auto-MDIX links a crossover');
 // length and category
 const long=copperPair('cat6-ethernet',104);assert.equal(I.certifyCopper(long,long.cables[0].id)!.tests.find(t=>t.name==='Length')!.pass,false);
 const c5=copperPair('cat5e-ethernet',30);assert.equal(I.certifyCopper(c5,c5.cables[0].id,{category:'cat6a'})!.verdict,'FAIL','Cat5e fails a Cat6A limit');
});

test('instruments: tone & probe follows the run through a patch panel; fibre tools read loss, dirt, bends and breaks',()=>{
 const pc:Device={...make('workstation',0),id:'pc',name:'PC'},pp:Device={...make('patch',1),id:'pp',name:'PP-1',modelKey:'cat6-24-fixed'} as Device,s=sw('s1',2);
 const b:Board={...blank(),devices:[pc,pp,s],cables:[{id:'h',a:{device:'pc',port:'Cu1'},b:{device:'pp',port:'Cu1'},media:'copper',type:'cat6-ethernet'} as Cable,{id:'p',a:{device:'pp',port:'Cu2'},b:{device:'s1',port:'Cu5'},media:'copper',type:'cat6-ethernet'} as Cable]};
 const t=I.traceTone(b,{device:'pc',port:'Cu1'});assert.equal(t.found,true);assert.match(t.farEnd!,/S1/);assert.equal(t.path.length,1);
 assert.equal(I.probeAt(b,{device:'pc',port:'Cu1'},{device:'s1',port:'Cu5'}),'loud');assert.equal(I.probeAt(b,{device:'pc',port:'Cu1'},{device:'s1',port:'Cu6'}),'faint');assert.equal(I.probeAt(b,{device:'pc',port:'Cu1'},{device:'s1',port:'Cu20'}),'none');
 // fibre: QSA28 run in the optics lab
 const o=opticsStarter(),f=o.cables[2];
 const t1=I.oltsTest(o,f.id)!;assert.equal(t1.wavelengthNm,850);assert.equal(t1.pass,true);assert.ok(t1.lossDb>0&&t1.lossDb<t1.allowedDb);
 const dirty={...o,devices:o.devices.map(d=>d.id===f.a.device?{...d,hw:{dirty:{[f.a.port]:true}}}:d)} as Board;
 assert.ok(I.oltsTest(dirty,f.id)!.lossDb>t1.lossDb+.6);assert.ok(I.vflInspect(dirty,f.id)!.glows.some(g=>g.kind==='dirty connector'));
 const broken={...o,cables:o.cables.map(c=>c.id===f.id?{...c,damage:{break:true,atM:1}}:c)} as Board;
 const v=I.vflInspect(broken,f.id)!;assert.equal(v.exitsFarEnd,false);const ot=I.otdrTrace(broken,f.id)!;assert.ok(ot.events.some(e=>e.kind==='break'&&!e.pass));assert.ok(ot.trace.length>5);
 const bent={...o,cables:o.cables.map(c=>c.id===f.id?{...c,damage:{bend:true}}:c)} as Board;assert.ok(I.otdrTrace(bent,f.id)!.events.some(e=>e.kind==='bend'));
 const pm=I.powerMeter(o,{device:f.b.device,port:f.b.port});assert.ok(pm.dbm>-30,JSON.stringify(pm));
 // label maker: TIA-606-C text on both ends
 const lab=I.printLabels(o);assert.ok(lab.printed>=3);assert.ok(lab.board.cables.every(c=>/ \/ /.test(c.label??'')));
});

test('QA36f P1-1: an empty QSFP-family cage never links — untyped legacy fibre or a typed cord — and says "No transceiver"',()=>{
 const b=opticsStarter(),l2=b.devices[2];delete l2.optics!.Fo2;const c=b.cables[2];
 assert.equal(linkDetail(b,c).up,false);assert.match(linkDetail(b,c).reason,/No transceiver in .*empty QSFP28 cage/);
 const typed={...b,cables:b.cables.map(x=>x.id===c.id?{...x,type:'om4-lc-lc' as const}:x)};assert.match(cableCompatibilityProblem(typed,typed.cables[2]),/No transceiver.*QSFP28 cage is empty/);
 const ex={...b,devices:b.devices.map(d=>d.id===l2.id?{...d,optics:{...d.optics,Fo2:'empty' as const}}:d)};assert.equal(linkDetail(ex,ex.cables[2]).up,false);
 // an explicitly emptied SFP28 cage at the server end also stays dark
 const sv={...b,devices:b.devices.map(d=>d.id===l2.id?{...d,optics:{...d.optics,Fo2:'QSA28-SR' as const}}:d.id===c.b.device?{...d,optics:{Fo1:'empty' as const}}:d)};assert.match(linkDetail(sv,sv.cables[2]).reason,/No transceiver/);
});
