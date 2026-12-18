import assert from 'node:assert/strict';
import test from 'node:test';
import {blank,make,parseBoard} from '../src/board.ts';
import {calibrate,fmtArea,fmtLength,parseLength,polygonArea,px2ToM2,snapPoint,M_PER_FT} from '../src/plans/measure.ts';
import {parsePlanBook,type PlanBook,type PlanSheet} from '../src/plans/types.ts';
import {bendDegrees,checks,links,takeoff,SLACK_OUTLET_M,SLACK_TR_M} from '../src/plans/takeoff.ts';
import {buildInWorld,deviceId,zoneId} from '../src/plans/build.ts';
import {sampleSheet} from '../src/plans/sample.ts';
import {SYMBOL_INFO,TOOL_INFO} from '../src/plans/catalog.ts';

const near=(a:number,b:number,eps=1e-6)=>assert.ok(Math.abs(a-b)<=eps,`${a} ≈ ${b}`);

test('typed lengths parse the way drawings write them and format back',()=>{
 near(parseLength(`12'6"`,'ft')!,12.5*M_PER_FT);near(parseLength(`12' 6"`,'m')!,12.5*M_PER_FT);near(parseLength('12 ft 6 in','m')!,12.5*M_PER_FT);
 near(parseLength('150"','ft')!,12.5*M_PER_FT);near(parseLength('3.8 m','ft')!,3.8);near(parseLength('380cm','ft')!,3.8);near(parseLength('3800 mm','ft')!,3.8);
 near(parseLength('10','ft')!,10*M_PER_FT);near(parseLength('10','m')!,10);
 assert.equal(parseLength('','ft'),undefined);assert.equal(parseLength('ten feet','ft'),undefined);
 assert.equal(fmtLength(12.5*M_PER_FT,'ft'),`12' 6"`);assert.equal(fmtLength(3*M_PER_FT,'ft'),`3'`);assert.equal(fmtLength(3.8,'m'),'3.80 m');
 assert.equal(fmtArea(100,'m'),'100.0 m²');assert.equal(fmtArea(100,'ft'),'1,076 ft²');
});

test('calibration, area and snapping',()=>{
 const s=calibrate({x:0,y:0},{x:200,y:0},10);near(s.pxPerM,20);
 near(px2ToM2(polygonArea([{x:0,y:0},{x:200,y:0},{x:200,y:100},{x:0,y:100}]),s),50);
 assert.throws(()=>calibrate({x:0,y:0},{x:1,y:0},5));assert.throws(()=>calibrate({x:0,y:0},{x:100,y:0},0));
 assert.deepEqual(snapPoint({x:50,y:7},{prev:{x:0,y:0},ortho:true}).pt,{x:50,y:0});
 assert.deepEqual(snapPoint({x:3,y:60},{prev:{x:0,y:0},ortho:true}).pt,{x:0,y:60});
 const v=snapPoint({x:103,y:98},{prev:{x:0,y:0},ortho:true,vertices:[{x:100,y:100}]});assert.equal(v.snapped,'vertex');assert.deepEqual(v.pt,{x:100,y:100});
 assert.equal(bendDegrees([{x:0,y:0},{x:10,y:0},{x:10,y:10},{x:20,y:10},{x:20,y:20}]),270);assert.ok(bendDegrees([{x:0,y:0},{x:10,y:1},{x:20,y:0}])<12);
});

test('saved plan books are validated: bad markups and unsafe images are dropped, never thrown',()=>{
 const sheet=sampleSheet();
 const raw={unit:'m',active:'sample',sheets:[{...sheet,image:{dataUrl:'javascript:alert(1)'},markups:[...sheet.markups,{id:'x',kind:'symbol',symbol:'nuke',at:{x:1,y:1}},{id:'y',kind:'room',pts:[{x:0,y:0}]},{id:sheet.markups[0].id,kind:'text',at:{x:0,y:0},text:'dup'}]},{id:'bad',widthPx:-5}]};
 const pb=parsePlanBook(raw)!;
 assert.equal(pb.sheets.length,1);assert.equal(pb.unit,'m');assert.equal(pb.active,'sample');
 assert.equal(pb.sheets[0].image,undefined);assert.equal(pb.sheets[0].markups.length,sheet.markups.length);
 assert.equal(parsePlanBook({sheets:[]}),undefined);assert.equal(parsePlanBook(null),undefined);
 // plan ids become parts of board ids: anything but short alphanumerics is dropped so a build can never make an invalid or duplicate id
 assert.equal(parsePlanBook({sheets:[{...sheet,id:'floor_1'}]}),undefined);assert.equal(parsePlanBook({sheets:[{...sheet,id:'x'.repeat(30)}]}),undefined);
 assert.equal(parsePlanBook({sheets:[{...sheet,markups:[{id:'a-b',kind:'text',layer:'review',at:{x:1,y:1},text:'t'}]}]})!.sheets[0].markups.length,0);
 // round-trips through the board loader
 const b=parseBoard(JSON.stringify({...blank(),plans:{unit:'ft',sheets:[sheet]}}));
 assert.equal(b.plans?.sheets[0].markups.length,sheet.markups.length);assert.equal(b.plans?.sheets[0].scale?.pxPerM,20);
});

test('every outlet home-runs to its telecom room with rise and TIA slack; takeoff totals follow',()=>{
 const s=sampleSheet(),ls=links(s),t=takeoff(s);
 const outlets=s.markups.filter(m=>m.kind==='symbol'&&m.symbol!=='tr'&&m.symbol!=='mdf');
 assert.equal(ls.length,outlets.length);assert.ok(ls.every(l=>l.trLabel==='TR1'));
 assert.deepEqual(ls.map(l=>l.label).slice(0,3),['TR1-001','TR1-002','TR1-003']);
 for(const l of ls){near(l.slackM,SLACK_TR_M+SLACK_OUTLET_M);near(l.totalM,l.horizontalM+l.verticalM+l.slackM);assert.ok(l.totalM<=90,`${l.label} ${l.totalM}`);}
 const cables=ls.reduce((n,l)=>n+SYMBOL_INFO[l.symbol].cables,0);
 assert.equal(t.cable.runs,cables);assert.equal(t.panelPorts,cables);assert.equal(t.panels48,Math.ceil(cables/48));assert.equal(t.jacks,cables*2);
 near(t.cable.withWasteM,t.cable.meters*1.1,1e-6);assert.equal(t.cable.boxes,Math.ceil(t.cable.withWasteM/304.8));
 assert.equal(t.counts.find(c=>c.symbol==='wap')?.count,4);assert.ok(t.pathways.some(p=>p.kind==='tray'&&p.meters>50));
 near(t.rooms.find(r=>r.name==='Open office')!.areaM2,680,1e-6);
 // a drawn run replaces the right-angle estimate for its outlet
 const o=outlets[0],tr=s.markups.find(m=>m.kind==='symbol'&&m.symbol==='tr')!;
 const routed:PlanSheet={...s,markups:[...s.markups,{id:'r1',kind:'run',layer:'telecom',from:o.id,to:tr.id,pts:[{x:0,y:0},{x:400,y:0}]}]};
 const l=links(routed).find(x=>x.outlet===o.id)!;assert.ok(l.routed);near(l.horizontalM,20);
});

test('checks: scale first, a telecom room per floor, 90 m links, two outlets per work area, conduit rules',()=>{
 const s=sampleSheet();
 assert.deepEqual(checks({...s,scale:undefined}).map(c=>c.id),['scale']);
 assert.ok(checks({...s,markups:s.markups.filter(m=>!(m.kind==='symbol'&&m.symbol==='tr'))}).some(c=>c.id==='no-tr'&&c.level==='error'));
 assert.ok(!checks(s).some(c=>c.level==='error'),JSON.stringify(checks(s).filter(c=>c.level==='error')));
 // the same floor at a fifth of the scale makes every distance five times longer
 const far=checks({...s,scale:{...s.scale!,pxPerM:4}});assert.ok(far.some(c=>c.id.startsWith('link-')&&c.level==='error'));
 const noDrops={...s,markups:s.markups.filter(m=>!(m.kind==='symbol'&&m.symbol==='data-drop'))};
 assert.ok(checks(noDrops).some(c=>c.id.startsWith('wa-')&&c.title.startsWith('Office 1')));
 const conduit:PlanSheet={...s,markups:[...s.markups,{id:'c1',kind:'pathway',layer:'telecom',pathway:'conduit',pts:[{x:0,y:0},{x:400,y:0},{x:400,y:400},{x:800,y:400},{x:800,y:800}]}]};
 const cc=checks(conduit);assert.ok(cc.some(c=>c.id==='bends-c1'&&c.title.includes('270°')));assert.ok(cc.some(c=>c.id==='clen-c1'));
 // three 45° offsets are 135° of bending: within the two-elbow (180°) allowance
 const offsets:PlanSheet={...s,markups:[...s.markups,{id:'c2',kind:'pathway',layer:'telecom',pathway:'conduit',pts:[{x:0,y:0},{x:40,y:0},{x:80,y:40},{x:120,y:40},{x:160,y:80}]}]};
 assert.ok(!checks(offsets).some(c=>c.id==='bends-c2'));
 // a card reader in an office is not a work-area outlet
 const reader={...noDrops,markups:[...noDrops.markups,{id:'cr',kind:'symbol' as const,layer:'telecom' as const,symbol:'card-reader' as const,at:{x:43*20,y:19*20}},{id:'cr2',kind:'symbol' as const,layer:'telecom' as const,symbol:'card-reader' as const,at:{x:44*20,y:19*20}}]};
 assert.ok(checks(reader).some(c=>c.id.startsWith('wa-')&&c.title.startsWith('Office 1')));
 assert.match(checks(s,'ft').find(c=>c.id.startsWith('served-'))!.title,/ft²/);
});

test('Build in World makes the building, cables the stamps to the TR switch, and rebuilds without duplicates',()=>{
 const s=sampleSheet(),book:PlanBook={unit:'ft',sheets:[s]};
 const mine={...make('router',0),id:'my-router',name:'Edge'};const start={...blank(),devices:[mine]};
 const r=buildInWorld(start,book);
 const site=r.board.sites!.find(x=>x.id===r.siteId)!;
 assert.equal(site.kind,'commercial');assert.ok(site.w>=600&&site.h>=420,`${site.w}x${site.h}`);
 assert.equal(site.zones!.filter(z=>z.id.startsWith('pz-')).length,9);
 const idf=site.zones!.find(z=>z.name==='IDF 1')!;assert.equal(idf.kind,'idf','the closet holding the TR stamp becomes the IDF');
 const tr=s.markups.find(m=>m.kind==='symbol'&&m.symbol==='tr')!;
 const sw=r.board.devices.find(d=>d.id===deviceId(s,tr.id))!;assert.equal(sw.kind,'switch');assert.equal(sw.zone,idf.id);assert.equal(sw.name,'TR1-SW1');
 const aps=r.board.devices.filter(d=>d.kind==='ap');assert.equal(aps.length,4);
 const open=site.zones!.find(z=>z.name==='Open office')!;assert.ok(aps.some(a=>a.zone===open.id));
 assert.equal(r.board.devices.filter(d=>d.modelKey==='g5-bullet').length,2);assert.equal(r.board.devices.filter(d=>d.kind==='phone').length,1);
 const cs=r.board.cables.filter(c=>c.id.startsWith('pc-'));assert.equal(cs.length,7);
 assert.ok(cs.every(c=>c.b.device===sw.id&&c.type==='cat6a-ethernet'&&(c.lengthM??0)>0&&/^TR1-\d{3}$/.test(c.label??'')));
 assert.equal(new Set(cs.map(c=>c.b.port)).size,cs.length,'one switch port per cable');
 assert.equal(site.walls!.length,s.markups.filter(m=>m.kind==='wall').length);
 assert.ok(r.board.devices.some(d=>d.id==='my-router'&&!d.site),'hand-built devices are untouched');
 // rebuild: same counts, nothing doubled
 const book2:PlanBook={...book,sheets:[{...s,siteId:r.siteId}]};
 const r2=buildInWorld(r.board,book2);
 assert.equal(r2.siteId,r.siteId);assert.equal(r2.board.sites!.length,1);assert.equal(r2.board.devices.length,r.board.devices.length);assert.equal(r2.board.cables.length,r.board.cables.length);
 // move an AP stamp: the rebuild refreshes its cable's length and label instead of keeping the old one
 const ap0=s.markups.find(m=>m.kind==='symbol'&&m.symbol==='wap')!,cid=`pc-${s.id}-${ap0.id}`;
 const before=r2.board.cables.find(c=>c.id===cid)!.lengthM!;
 const moved:PlanSheet={...book2.sheets[0],markups:s.markups.map(m=>m.id===ap0.id&&m.kind==='symbol'?{...m,at:{x:m.at.x-200,y:m.at.y}}:m)};
 const rm=buildInWorld(r2.board,{...book2,sheets:[moved]});const after=rm.board.cables.find(c=>c.id===cid)!;
 assert.ok(Math.abs(after.lengthM!-(before+10))<0.2,`${before} → ${after.lengthM}`);assert.equal(rm.board.cables.length,r2.board.cables.length);
 // a cable the learner made to a generated device is never replaced
 const handBoard={...r2.board,cables:r2.board.cables.filter(c=>c.id!==cid).concat({id:'hand-1',a:{device:deviceId(s,ap0.id),port:'Cu1'},b:{device:'my-router',port:'Cu1'},media:'copper'})};
 const rh=buildInWorld(handBoard,book2);assert.ok(rh.board.cables.some(c=>c.id==='hand-1'));assert.ok(!rh.board.cables.some(c=>c.id===cid));
 // remove one AP stamp: its device and cable go, the others stay
 const ap=s.markups.find(m=>m.kind==='symbol'&&m.symbol==='wap')!;
 const r3=buildInWorld(r2.board,{...book2,sheets:[{...book2.sheets[0],markups:s.markups.filter(m=>m.id!==ap.id)}]});
 assert.ok(!r3.board.devices.some(d=>d.id===deviceId(s,ap.id)));assert.ok(!r3.board.cables.some(c=>c.a.device===deviceId(s,ap.id)));
 assert.equal(r3.board.devices.filter(d=>d.kind==='ap').length,3);assert.ok(r3.notes.some(n=>n.startsWith('Removed 1 device')));
 // the result is a valid board that saves and loads
 const back=parseBoard(JSON.stringify({...r3.board,plans:book2}));
 assert.equal(back.sites!.find(x=>x.id===r.siteId)!.zones!.some(z=>z.id===zoneId(s,s.markups[0].id)),true);
 assert.equal(back.cables.filter(c=>c.id.startsWith('pc-')).length,6);
 assert.throws(()=>buildInWorld(start,{unit:'ft',sheets:[{...s,scale:undefined}]}),/Calibrate/);
});

test('every tool and stamp explains itself',()=>{
 for(const [k,v] of Object.entries(TOOL_INFO))assert.ok(v.how.length>15&&v.why.length>15,k);
 for(const [k,v] of Object.entries(SYMBOL_INFO))assert.ok(v.what.length>15&&v.why.length>15,k);
});
