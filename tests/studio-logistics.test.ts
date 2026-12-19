import test from 'node:test';
import assert from 'node:assert/strict';
import {defaultRequirements,studio} from '../src/ui/studio/studioData.ts';
import {zip,unzip} from '../src/export/files.ts';
import {addWorkEntry,formatReceivingQuantity,logisticsFiles,logisticsSummary,parseReceivingQuantity,receivingRows,removeWorkEntry,setReceivingQuantity,updateWorkEntry,type LogisticsMaterial,type LogisticsPlan} from '../src/ui/studio/logistics.ts';

const cable:LogisticsMaterial={item:'Fiber trunk, "blue"',qty:10.5,unit:'m',category:'cabling'};
const optics:LogisticsMaterial={item:'Optic',qty:4,unit:'ea',category:'optics'};

test('receiving distinguishes untracked, ordered, short, and received without filling in actual quantities',()=>{
 const row=(p?:LogisticsPlan)=>receivingRows(p,[cable])[0];
 assert.deepEqual([row().status,row().ordered,row().received,row().short,row().planned,row().unit],['Not tracked',null,null,null,10.5,'m']);
 const ordered=setReceivingQuantity(undefined,cable,'ordered',12.25);
 assert.deepEqual([row(ordered).status,row(ordered).ordered,row(ordered).received,row(ordered).short],['Ordered',12.25,null,null]);
 const partial=setReceivingQuantity(ordered,cable,'received',7.25);
 assert.deepEqual([row(partial).status,row(partial).short],['Short',3.25]);
 assert.deepEqual([row(ordered).status,row(ordered).received],['Ordered',null],'editing does not mutate the previous state');
 const none=setReceivingQuantity(ordered,cable,'received',0);
 assert.deepEqual([row(none).status,row(none).received,row(none).short],['Short',0,10.5]);
 const cleared=setReceivingQuantity(none,cable,'received',null);
 assert.deepEqual([row(cleared).status,row(cleared).received],['Ordered',null]);
 const complete=setReceivingQuantity(partial,cable,'received',13);
 assert.deepEqual([row(complete).status,row(complete).received,row(complete).short],['Received',13,0]);
 assert.equal(row(setReceivingQuantity(undefined,cable,'received',10.5)).status,'Received','stock can be received without a logged order');
});

 test('receiving tracks material identity across reorder and plan changes, scopes units, and preserves removed rows',()=>{
 const opticBox={...optics,unit:'box',qty:1};
 const p=setReceivingQuantity(undefined,optics,'received',3);
 assert.deepEqual(receivingRows(p,[opticBox,cable,{...optics,qty:5},optics]).map(x=>[x.item,x.unit,x.planned,x.received,x.short]),[
  ['Optic','box',1,null,null],[cable.item,'m',10.5,null,null],['Optic','ea',9,3,6],
 ]);
 const roundTrip=JSON.parse(JSON.stringify(p)) as LogisticsPlan;
 assert.deepEqual(receivingRows(roundTrip,[cable]).map(x=>[x.status,x.planned,x.received]),[['Not tracked',10.5,null],['Outside plan',null,3]]);
 assert.equal(receivingRows(setReceivingQuantity(p,optics,'received',null),[cable]).length,1,'clearing both fields removes the saved receipt');
});

test('receiving accepts the actual Studio materials and retains the planner units and quantities',()=>{
 const req=defaultRequirements(),materials=studio.materials(req,studio.design(req));
 const rows=receivingRows(undefined,materials);
 assert.ok(rows.length>0);
 for(const row of rows){
  const matching=materials.filter(m=>m.item===row.item&&m.unit===row.unit&&m.category===row.category);
  assert.ok(matching.length>0);
  assert.equal(row.planned,matching.reduce((n,m)=>n+m.qty,0));
  assert.equal(row.received,null);
 }
});

test('only finite non-negative quantities are recorded, preserving empty and zero separately',()=>{
 assert.deepEqual(['','0','1.25','-1','Infinity','NaN','0x2','1e3','9007199254740992'].map(parseReceivingQuantity),[null,0,1.25,undefined,undefined,undefined,undefined,undefined,undefined]);
 const p=setReceivingQuantity(undefined,optics,'ordered',2);
 for(const value of [-1,Infinity,NaN,Number.MAX_SAFE_INTEGER+1])assert.equal(setReceivingQuantity(p,optics,'ordered',value),p);
 const fractional={...cable,qty:0.3};
 assert.equal(receivingRows(setReceivingQuantity(undefined,fractional,'received',0.2),[fractional])[0].short,0.1);
 const total=receivingRows(setReceivingQuantity(undefined,cable,'received',0.3),[{...cable,qty:0.1},{...cable,qty:0.2}])[0];
 assert.deepEqual([total.planned,total.short,total.status],[0.3,0,'Received'],'decimal line aggregation must not create a phantom shortage');
 assert.equal(formatReceivingQuantity(1e-7),'0.0000001');
 assert.equal(parseReceivingQuantity(formatReceivingQuantity(1e-7)),1e-7);
});

 test('work and risks remain independent of receiving, project dates are date-only, and only open blockers count',()=>{
 const receipt=setReceivingQuantity(undefined,optics,'received',3);
 let p=addWorkEntry(receipt,'work');
 const work=p.work[0].id;
 p=updateWorkEntry(p,work,{title:'Mount panel',owner:'Install crew',location:'Room 201',neededBy:'2028-02-29',status:'blocked',blockers:'Await bracket'});
 const snapshot=p;
 p=addWorkEntry(p,'risk');
 const risk=p.work[1].id;
 p=updateWorkEntry(p,risk,{title:'Dock space',status:'open',blockers:'Booking pending'});
 assert.deepEqual(p.work.map(e=>[e.kind,e.title,e.neededBy]),[['work','Mount panel','2028-02-29'],['risk','Dock space','']]);
 assert.equal(updateWorkEntry(p,work,{neededBy:'2027-02-29'}).work[0].neededBy,'2028-02-29');
 assert.equal(updateWorkEntry(p,work,{neededBy:''}).work[0].neededBy,'');
 assert.deepEqual(logisticsSummary(p,[cable,optics]),{materialLines:2,notTrackedLines:1,orderedLines:0,receivedLines:0,shortLines:1,outsidePlanLines:0,workEntries:2,openEntries:2,blockedEntries:1,openRisks:1});
 const done=updateWorkEntry(p,work,{status:'done'});
 assert.equal(logisticsSummary(done,[optics]).blockedEntries,0);
 assert.equal(logisticsSummary(done,[optics]).openEntries,1);
 assert.equal(removeWorkEntry(done,risk).work.length,1);
 assert.equal(snapshot.work.length,1);
 assert.equal(receivingRows(done,[optics])[0].received,3);
});

test('the register bounds entry counts and text fields for the portable project backup',()=>{
 let p=addWorkEntry(undefined,'work');
 p=updateWorkEntry(p,p.work[0].id,{title:'t'.repeat(170),owner:'o'.repeat(110),location:'l'.repeat(170),blockers:'b'.repeat(650)});
 assert.deepEqual([p.work[0].title.length,p.work[0].owner.length,p.work[0].location.length,p.work[0].blockers.length],[160,100,160,640]);
 for(let i=1;i<400;i++)p=addWorkEntry(p,'risk');
 assert.equal(p.work.length,400);
 assert.equal(addWorkEntry(p,'work'),p);
 assert.equal(addWorkEntry(removeWorkEntry(p,p.work[0].id),'work').work.length,400);
});

 test('Handover uses stable ZIP paths, numeric quantities, RFC quoting and spreadsheet-safe text',()=>{
 const malicious={...cable,item:' =1+1,"x"',unit:'＠unit'};
 let p=addWorkEntry(setReceivingQuantity(undefined,malicious,'received',7.25),'risk');
 p=updateWorkEntry(p,p.work[0].id,{title:'+title',owner:'\towner',location:'  \u200b-location',neededBy:'2026-12-18',status:'blocked',blockers:'@blocker\r\n,"quoted"; text'});
 p=addWorkEntry(p,'work');
 p=updateWorkEntry(p,p.work[1].id,{title:'Unfinished, ordinary text',owner:'\rcrew',location:'\nroom',blockers:'\uFEFF＝full-width'});
 const files=logisticsFiles(p,[malicious,optics]);
 const receiving='project/logistics/receiving.csv',work='project/logistics/work-register.csv';
 assert.deepEqual(Object.keys(files),[receiving,work]);
 assert.deepEqual(unzip(zip(Object.entries(files).map(([name,data])=>({name,data})))).map(f=>f.name),[receiving,work]);
 assert.ok(files[receiving].includes(`"' =1+1,""x""","cabling","'＠unit",10.5,,7.25,3.25,"Short"\r\n`));
 assert.ok(files[receiving].includes('"Optic","optics","ea",4,,,,"Not tracked"\r\n'));
 assert.ok(files[work].includes(`"Risk","'+title","'\towner","'  \u200b-location","2026-12-18","Blocked","'@blocker\r\n,""quoted""; text"\r\n`));
 assert.ok(files[work].includes(`"Work","Unfinished, ordinary text","'\rcrew","'\nroom",,"Open","'\uFEFF＝full-width"\r\n`));
 assert.deepEqual(Object.keys(logisticsFiles(undefined,[])),[receiving,work], 'an empty project exports header-only registers');
 assert.equal(files[receiving].charCodeAt(0),0xFEFF);
});
