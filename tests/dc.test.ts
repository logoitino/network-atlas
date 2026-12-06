import assert from 'node:assert/strict';import {test} from 'node:test';
import {blank,make,parseBoard,serializeBoard,type Board,type Device} from '../src/board.ts';
import {CABINETS,FIBRE_REACH,OPTICS,COOLING_TYPES,reachFor,opticFibreProblem,opticReach,connectorFitsOptic,opticForSim,SIM_OPTICS_COVERED,RACK_PDUS,TOPOLOGIES,CFM_PER_KW} from '../src/dc/catalog.ts';
import {addDcSite,adoptBoardRacks,addRow,addCage,allSlots,calc,dcSite,fibrePlan,issues,newDcSite,overlaps,readDc,routeTrunk,setRedundancy,slotOfRack,withDc,autoRouteTrunks} from '../src/dc/model.ts';
import {planNetwork} from '../src/planner/index.ts';
import {defaultRequest} from '../src/planner/types.ts';
import {transceivers} from '../src/hardware.ts';

test('fibre reach tables follow IEEE 802.3',()=>{
 assert.equal(reachFor('10GBASE-SR','OM3'),300);assert.equal(reachFor('10GBASE-SR','OM4'),400);
 assert.equal(reachFor('25GBASE-SR','OM3'),70);assert.equal(reachFor('25GBASE-SR','OM4'),100);
 assert.equal(reachFor('40GBASE-SR4','OM3'),100);assert.equal(reachFor('40GBASE-SR4','OM4'),150);
 assert.equal(reachFor('100GBASE-SR4','OM4'),100);assert.equal(reachFor('400GBASE-SR8','OM4'),100);
 for(const s of ['400GBASE-DR4','400GBASE-FR4','100GBASE-LR4'])assert.equal(FIBRE_REACH.find(r=>r.standard===s)?.fibre,'OS2');
 for(const r of FIBRE_REACH)assert.ok(r.reachM>0&&r.fibresUsed>=2);
});
test('optic / fibre / connector compatibility',()=>{
 const sr4=OPTICS['qsfp28-100g-sr4'],fr4=OPTICS['qsfpdd-400g-fr4'];
 assert.match(opticFibreProblem(sr4,'OS2'),/multi-mode/);assert.equal(opticFibreProblem(sr4,'OM4'),'');
 assert.match(opticFibreProblem(fr4,'OM4'),/single-mode/);assert.equal(opticReach(sr4,'OS2'),0);assert.equal(opticReach(sr4,'OM3'),70);
 assert.ok(connectorFitsOptic(sr4,'MPO-12'));assert.ok(!connectorFitsOptic(sr4,'LC'));assert.ok(connectorFitsOptic(fr4,'LC'));
 // every simulator optic key maps to a catalogue optic of the same reach class
 assert.ok(SIM_OPTICS_COVERED);for(const k of Object.keys(transceivers))if(k!=='empty')assert.ok(opticForSim(k),k);
 assert.equal(opticForSim('CWDM4')?.reachM,500);
 for(const c of Object.values(CABINETS)){assert.ok(c.units>=40&&c.units<=52&&[520,600,750,800].includes(c.widthMm));if(c.family==='cabinet')assert.ok(c.perforationPct>=60);}
 for(const p of Object.values(RACK_PDUS))assert.ok(p.kW>2&&p.kW<45,p.key);
});
test('newDcSite builds lettered rows, zones and racks without overlaps; save round-trips',()=>{
 const {board,siteId}=addDcSite(blank(),'Ashburn DC1',{halls:2,rowsPerHall:4,racksPerRow:6,kWPerRack:8});
 const site=dcSite(board,siteId)!,m=readDc(site)!;
 assert.equal(site.kind,'datacenter');assert.equal(board.racks.length,48);
 for(const k of ['hall','mmr','power','cooling','noc','yard'])assert.ok(site.zones!.some(z=>z.kind===k),k);
 assert.deepEqual([...new Set(board.racks.map(r=>r.row))],['A','B','C','D','E','F','G','H']);
 const slots=allSlots(m);assert.equal(slots.length,48);
 for(let i=0;i<slots.length;i++)for(let j=i+1;j<slots.length;j++)assert.ok(!overlaps(slots[i].rect,slots[j].rect),`${slots[i].slot.label} overlaps ${slots[j].slot.label}`);
 for(const p of slots)assert.ok(p.rect.x>=p.hall.x&&p.rect.x+p.rect.w<=p.hall.x+p.hall.w&&p.rect.y>=p.hall.y&&p.rect.y+p.rect.d<=p.hall.y+p.hall.d);
 const back=parseBoard(serializeBoard(board));assert.deepEqual(back,board);assert.deepEqual(readDc(dcSite(back,siteId)),m);
 // rows past the 48-rack board limit become planned positions
 const big=newDcSite('Big',{rowsPerHall:6,racksPerRow:12});assert.equal(big.racks.length,72,'every position built up to the board limit');assert.equal(allSlots(readDc(big.site)!).filter(s=>!s.slot.rackId).length,0);
 const capped=newDcSite('Capped',{rowsPerHall:6,racksPerRow:12,maxBoardRacks:48});assert.equal(capped.racks.length,48);assert.equal(allSlots(readDc(capped.site)!).filter(s=>!s.slot.rackId).length,24,'over the cap → planned positions');
 const orv3=newDcSite('OCP',{rowsPerHall:2,racksPerRow:4,rackModel:'ocp-orv3'});assert.ok(orv3.racks.every(r=>r.standard==='orv3'&&r.units===44));
});
test('calc numbers are sane',()=>{
 const {board,siteId}=addDcSite(blank(),'DC',{rowsPerHall:4,racksPerRow:10,kWPerRack:8,redundancy:'2N'});
 const c=calc(board,siteId)!;
 assert.equal(c.designKW,320);assert.ok(c.pue>=1.1&&c.pue<=2,`pue ${c.pue}`);
 assert.ok(c.airflowCFM[0]/c.sizingKW>=CFM_PER_KW[0]-1&&c.airflowCFM[1]/c.sizingKW<=CFM_PER_KW[1]+1);
 assert.ok(c.coolingTons>c.sizingKW/3.6&&c.coolingTons<c.sizingKW/3.2);
 assert.ok(c.ups.installed*c.ups.unitKW/2>=c.sizingKW,'2N: each side carries the full IT load');
 assert.ok(c.generator.installed*c.generator.unitKW/2>=c.facilityKW);assert.ok(c.generator.fuelHours>12);
 assert.ok(c.feeds.every(f=>f.normalPct<=80&&f.failoverPct<=100));
 assert.ok(c.racks.every(r=>r.risk==='ok'));assert.equal(issues(board,siteId).filter(i=>i.severity==='error').length,0);
 for(const t of ['crah-raised-floor','crah-slab','in-row','rdhx','dlc','immersion'] as const){const s=addDcSite(blank(),'x',{coolingType:t,kWPerRack:t==='dlc'?40:6});assert.ok(calc(s.board,s.siteId)!.pue<=COOLING_TYPES[t].pue[1]+.1);}
 // device draw flows from power.ts
 const b2=structuredClone(board),rk=b2.racks[0].id;for(let u=1;u<=20;u+=2)b2.devices.push({...make('server',u),rack:rk,unit:u});
 assert.ok(calc(b2,siteId)!.itLoadKW>3);
});
const sw=(id:string,rack:string,port:string,optic:string):Device=>({...make('switch',0),id,name:id,modelKey:'wedge100s-32x',rack,unit:40,optics:{[port]:optic as never}});
test('issues fire on crafted problems',()=>{
 let {board,siteId}=addDcSite(blank(),'DC',{rowsPerHall:2,racksPerRow:6,kWPerRack:6,redundancy:'2N'});
 // 100G SR4 over a 150 m OM4 trunk
 const [r1,r2]=[board.racks[0].id,board.racks[11].id];
 board.devices.push(sw('leaf1',r1,'Fo1','SR4'),sw('spine1',r2,'Fo1','SR4'));
 board.cables.push({id:'c1',a:{device:'leaf1',port:'Fo1'},b:{device:'spine1',port:'Fo1'},media:'fiber',type:'mpo12-om4'});
 board=withDc(board,siteId,m=>{m.structuredCabling.trunks.push({id:'t1',from:r1,to:r2,type:'MPO-12 OM4',fibreCount:12,fibre:'OM4',lengthM:150,manual:true});
  const s=allSlots(m);s[2].slot.kWDesign=25;s[3].slot.kWDesign=6;m.halls[0].trays[0].fillPct=60;});
 const t=issues(board,siteId).map(i=>i.detail+' '+i.title).join('\n');
 assert.match(t,/150 m exceeds 100GBASE-SR4 reach on OM4 \(100 m\)/);
 assert.match(t,/25 kW is beyond air cooling/);assert.match(t,/rear-door heat exchanger/);
 assert.match(t,/Fibre raceway row A · Hall 1 at \d+(\.\d)? % fill/);
 // SR on OS2
 const b3=structuredClone(board);b3.cables[0].type='mpo12-os2';b3.cables[0].media='fiber';
 assert.match(issues(b3,siteId).map(i=>i.detail).join('\n'),/needs multi-mode fibre/);
 // feed overload
 const hot=withDc(board,siteId,m=>{for(const s of allSlots(m))s.slot.kWDesign=40;});
 assert.ok(issues(hot,siteId).some(i=>i.category==='power'&&/overloaded|cannot carry/.test(i.title)));
 // missing redundancy vs topology
 const single=withDc(board,siteId,m=>{allSlots(m)[0].slot.powerFeedB=null;m.electrical.ups.count=1;});
 const st=issues(single,siteId).map(i=>i.title).join('\n');assert.match(st,/no B feed under 2N/);assert.match(st,/UPS below 2N/);
 // blanking with containment, wrong orientation, cage access
 const bad=withDc(board,siteId,m=>{allSlots(m)[5].slot.orientation='front-hot';});bad.racks[4].blanking=false;bad.devices.push({...make('server',1),rack:bad.racks[4].id,unit:1});
 const h=readDc(dcSite(bad,siteId))!.halls[0],row=h.rows[0],sl=allSlots(readDc(dcSite(bad,siteId))!)[1].rect;
 const caged=addCage(bad,siteId,h.id,{name:'Tenant X',tenant:'X',rect:{x:sl.x+sl.w/2,y:row.y-.2,w:2,d:1.4}});
 const bt=issues(caged,siteId).map(i=>i.title).join('\n');
 assert.match(bt,/faces the hot aisle/);assert.match(bt,/missing blanking panels/);assert.match(bt,/fence cuts through row A/);
 // setRedundancy sizes plant back to the topology
 const fixed=setRedundancy(single,siteId,'2N+1');const fc=calc(fixed,siteId)!;assert.equal(fc.ups.installed,2*fc.ups.needed+2);assert.ok(!issues(fixed,siteId).some(i=>/no B feed|UPS below/.test(i.title)));
});
test('fibrePlan returns trunks for inter-rack links on the planner DC board',()=>{
 const b=planNetwork(defaultRequest('data-center')).board,fp=fibrePlan(b);
 const cross=b.cables.filter(c=>{const A=b.devices.find(d=>d.id===c.a.device)!,B=b.devices.find(d=>d.id===c.b.device)!;return A.rack&&B.rack&&A.rack!==B.rack;});
 assert.ok(cross.length>0);assert.equal(fp.links.length,cross.length);assert.ok(fp.trunks.length>0);
 for(const t of fp.trunks){assert.ok(t.fibreCount>=t.fibresUsed*2&&[12,24,48,144,288].includes(t.fibreCount));assert.ok(['OS2','OM4'].includes(t.fibre));assert.match(t.cassette,/LC|MPO/);assert.ok(t.lengthM>5&&t.lengthM<200);}
 assert.ok(fp.links.every(l=>l.problems.length===0&&(!l.fibres||l.lossDb<l.budgetDb)),JSON.stringify(fp.links.flatMap(l=>l.problems)));
 for(const l of fp.links){const c=b.cables.find(x=>x.id===l.cableId)!;if(c.type==='os2-lc-lc')assert.equal(l.fibre,'OS2');if(c.type==='om4-lc-lc')assert.equal(l.fibre,'OM4');}
 // adopted into a DC site the plan is the same shape and persists
 const {board,siteId}=addDcSite(b,'Planner DC',{rowsPerHall:1,racksPerRow:1,maxBoardRacks:0});
 const adopted=adoptBoardRacks(board,siteId),m=readDc(dcSite(adopted,siteId))!;assert.ok(b.racks.every(r=>slotOfRack(m,r.id)));
 assert.equal(fibrePlan(adopted,siteId).trunks.length,fp.trunks.length);
 const routed=autoRouteTrunks(adopted,siteId);assert.equal(readDc(dcSite(routed,siteId))!.structuredCabling.trunks.length,fp.trunks.length);
 assert.ok(routeTrunk(m,b.racks[0].id,b.racks.at(-1)!.id)!.lengthM>0);
 const more=addRow(adopted,siteId,m.halls[0].id,{count:4});assert.equal(more.racks.length,adopted.racks.length+4);
 assert.ok(TOPOLOGIES['2N'].feeds===2);
});
