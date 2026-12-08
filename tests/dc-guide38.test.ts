import assert from 'node:assert/strict';import {test} from 'node:test';
import {blank} from '../src/board.ts';
import {addDcSite,dcSite,readDc,withDc} from '../src/dc/model.ts';
import {addCrossConnect,crossConnects,setCrossConnectStatus,siteSpaces,zoneRole} from '../src/dc/structured.ts';
import {applyBringupFix,bringup,commissioning,runBringupTest} from '../src/dc/bringup.ts';
import {designPackage} from '../src/dc/package.ts';
import {focusRects} from '../src/dc/placement.ts';
const site=()=>addDcSite(blank(),'DC',{rowsPerHall:2,racksPerRow:4,kWPerRack:8,maxBoardRacks:8});
test('building spaces: ER, MMR, electrical + battery, mechanical, NOC, dock, hall carry TIA-942 roles',()=>{
 const {board,siteId}=site(),sp=siteSpaces(board,siteId),roles=new Set(sp.zones.map(z=>z.role));
 for(const r of ['ER','MMR','ELEC','MECH','NOC','DOCK','HALL','YARD'])assert.ok(roles.has(r as never),r);
 assert.equal(zoneRole({id:'er-a',kind:'mmr',name:'Entrance room A (ER)'}),'ER');assert.equal(zoneRole({id:'x',kind:'mdf'}),'MDA');
 assert.ok(sp.racks.some(s=>s.kind==='EDA'));
 // zones do not overlap each other
 const z=sp.zones.filter(x=>x.role!=='HALL');for(let i=0;i<z.length;i++)for(let j=i+1;j<z.length;j++){const a=z[i].rect,b=z[j].rect;assert.ok(!(a.x<b.x+b.w-1e-6&&b.x<a.x+a.w-1e-6&&a.y<b.y+b.d-1e-6&&b.y<a.y+a.d-1e-6),`${z[i].name} overlaps ${z[j].name}`);}
});
test('MMR cross-connect records: order → status; legacy count kept',()=>{
 let {board,siteId}=site();const before=crossConnects(readDc(dcSite(board,siteId))!);assert.ok(before[0].count>=1&&before[0].records.length===0);
 board=addCrossConnect(board,siteId,before[0].carrier,{loa:'LOA-2026-117'});const x=crossConnects(readDc(dcSite(board,siteId))!)[0];
 assert.equal(x.records.length,1);assert.equal(x.records[0].status,'ordered');assert.match(x.records[0].port,/^MMR-PP01:/);assert.ok(x.count>=before[0].count);
 board=setCrossConnectStatus(board,siteId,x.records[0].id,'live');assert.equal(crossConnects(readDc(dcSite(board,siteId))!)[0].records[0].status,'live');
});
test('v38 facility fields survive save/load; malformed ones are dropped',()=>{
 const {board,siteId}=site();let b=withDc(board,siteId,m=>{m.facility={...(m.facility??{} as never),epo:{installed:true,covers:'room'},anchors:true,humidity:{rhPct:45},generatorStartS:12,risks:{flood:'clear',seismic:'exposed'}} as never;});
 const json=JSON.parse(JSON.stringify(b));const f=readDc(dcSite(json,siteId))!.facility!;
 assert.deepEqual(f.epo,{installed:true,covers:'room'});assert.equal(f.anchors,true);assert.equal(f.humidity!.rhPct,45);assert.equal(f.risks!.seismic,'exposed');
 b=withDc(board,siteId,m=>{m.facility={...(m.facility??{} as never),epo:{installed:'yes'},anchors:'x',humidity:{rhPct:300},risks:{flood:'maybe'},utilityFeeds:3} as never;});
 const g=readDc(dcSite(JSON.parse(JSON.stringify(b)),siteId))!.facility!;assert.equal(g.epo,undefined);assert.equal(g.anchors,undefined);assert.equal(g.humidity,undefined);assert.equal(g.utilityFeeds,undefined);assert.equal(g.risks!.flood,undefined);
});
test('commissioning L1–L5 follows bring-up; L1 needs the witness sign-off',()=>{
 const {board,siteId}=site();const c0=commissioning(board,siteId);assert.deepEqual(c0.map(l=>l.level),[1,2,3,4,5]);assert.ok(c0.every(l=>!l.done));assert.equal(c0[0].fix?.id,'cx-witness');
 const b1=applyBringupFix(board,siteId,'cx-witness').board;assert.ok(commissioning(b1,siteId)[0].done);
 // run the power-stage load bank: L4 reflects it
 let b=b1;for(let i=0;i<8;i++){const st=bringup(b,siteId).next;const c=st?.checks.find(x=>!x.ok&&!x.optional);if(!c)break;if(c.test?.id==='loadbank'){b=runBringupTest(b,siteId,'loadbank').board;break;}if(c.fix)b=applyBringupFix(b,siteId,c.fix.id).board;else if(c.test)b=runBringupTest(b,siteId,c.test.id).board;}
 const l4=commissioning(b,siteId)[3];assert.ok(l4.items.some(i=>/load bank/i.test(i.label)&&i.ok),JSON.stringify(l4.items));
});
test('design package: printable document + CSV/Markdown parts from the live design',()=>{
 const {board,siteId}=site(),pkg=designPackage(board,siteId)!;
 for(const f of ['design-package.html','summary.md','spaces.csv','racks.csv','power-one-line.txt','cooling.txt','cable-schedule.csv','bom.csv','labels.csv','cross-connects.csv','commissioning.md','tier-gaps.md','issues.md'])assert.ok(pkg.files[f]?.length>20,f);
 const h=pkg.files['design-package.html'];for(const id of ['spaces','racks','power','cooling','network','bom','labels','xc','cx','tier','issues'])assert.ok(h.includes(`id="${id}"`),id);
 assert.ok(h.includes('@media print'));assert.equal(pkg.files['racks.csv'].trim().split('\n').length,1+8,'one row per cabinet position');
 assert.match(pkg.files['bom.csv'],/Cabinets,/);assert.match(pkg.files['power-one-line.txt'],/UPS/);assert.match(pkg.files['spaces.csv'],/^MMR,|\nMMR,/m);
});
test('"Show me" focus rectangles: by TIA role, rack, row, tray, CRAH, site',()=>{
 const {board,siteId}=site(),m=readDc(dcSite(board,siteId))!;
 assert.equal(focusRects(board,siteId,{kind:'space',role:'MMR'}).length,1);assert.ok(focusRects(board,siteId,{kind:'space',role:'ELEC'}).length>=2,'electrical + battery rooms');
 assert.ok(focusRects(board,siteId,{kind:'space',role:'EDA'}).length>0,'rack-level space');
 const r=board.racks[0].id;assert.equal(focusRects(board,siteId,{kind:'rack',id:r}).length,1);
 assert.equal(focusRects(board,siteId,{kind:'row',id:m.halls[0].rows[0].name}).length,1);assert.ok(focusRects(board,siteId,{kind:'tray',id:'fibre-raceway'}).length>0);
 assert.ok(focusRects(board,siteId,{kind:'crah'}).length>=2);assert.equal(focusRects(board,siteId,{kind:'rack',id:'nope'}).length,0);
});
