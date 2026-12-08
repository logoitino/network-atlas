/* DC Bring-up: the ordered commissioning workflow that takes a design to a live data center — site & Tier, power
   energized (load bank), cooling commissioning (CRAH/CDU start, leak test), racks set & bonded, structured cabling,
   fibre inspection + OLTS certification, network gear racked & powered, OOB, fabric configured, integrated systems
   test (fault injection with pass/fail criteria) and handover. Every check is evaluated against the live model; tests
   are simulated (DCIM / path budget / routing engine) and recorded with a design fingerprint so they go stale when the
   design changes. Fixes are pure board transforms. */
import {MAX_RACKS,deviceUnits,type Board,type Device} from '../board.ts';
import {portTitle} from '../portNames.ts';
import {linkDetail} from '../hardware.ts';
import {CABLE_TYPES} from '../cabling.ts';
import {cordManaged,isPdu,pduFeed,pduLoad,plugService,psuFeeds,servicePorts} from '../service.ts';
import {routesFor} from '../net/engine.ts';
import {opticBudget} from '../path/budget.ts';
import {buildGuide} from '../planner/guide.ts';
import {planNetwork} from '../planner/index.ts';
import {defaultRequest} from '../planner/types.ts';
import {RACK_U_MAX,CDUS,OPTICS,RACK_PDUS,TIERS,TOPOLOGIES,type Tier} from './catalog.ts';
import {adoptBoardRacks,allSlots,cabinetOf,rackDims,autoRouteTrunks,calc,dcSite,defaultTier,fibrePlan,labelOf,readDc,resizePlant,rowRect,slotOfRack,withDc,type DcModel} from './model.ts';
import {dcimTelemetry,type Fault,type Telemetry} from './dcim.ts';
import {allIssues} from './review.ts';
import {applyTier,facilityOf,setFacility} from './facility.ts';
import {cableSchedule,isSpine,oobPlan,panelPositions,polarityWorks,spaces} from './structured.ts';
import {dcSummary} from './summary.ts';

export type BringupFix={id:string;label:string};
export type BringupTest={id:string;label:string;ran:boolean;pass?:boolean;stale?:boolean;at?:number;details?:string[];criteria:string};
export type BringupCheck={id:string;label:string;ok:boolean;why:string;detail?:string;fix?:BringupFix;test?:BringupTest;action?:{id:'open-guide'|'export-summary';label:string};optional?:boolean};
export type BringupStage={id:string;n:number;title:string;goal:string;status:'done'|'active'|'locked';checks:BringupCheck[];done:number;total:number};
export type Bringup={stages:BringupStage[];done:number;total:number;pct:number;next?:BringupStage;live:boolean};

const T0=15*3600;
const NET_KINDS=new Set(['switch','router','firewall']);
/** Design fingerprint per test domain: a change only invalidates the tests it can affect (a trunk re-route does not
    invalidate the load bank; any change invalidates the integrated systems test and handover). */
export type Domain='power'|'cooling'|'cabling'|'all';
const DOMAIN:Record<string,Domain>={loadbank:'power','cooling-start':'cooling','leak-test':'cooling',inspect:'cabling',olts:'cabling'};
export function fingerprint(board:Board,m:DcModel,domain:Domain='all'):string{
 const slots=allSlots(m).map(p=>p.slot),devs=board.devices.map(d=>`${d.id}${d.rack}${d.unit}${d.power?1:0}${d.modelKey??''}`).join(',');
 const pick=domain==='power'?{e:m.electrical,pdus:m.halls.map(h=>h.pdus),s:slots.map(x=>[x.id,x.rackId,x.kWDesign,x.powerFeedA,x.powerFeedB,x.rackPdu,x.pdus]),devs}
  :domain==='cooling'?{mech:m.mechanical,h:m.halls.map(h=>[h.crah,h.cdus,h.containment,h.coolingType,h.supplyC]),s:slots.map(x=>[x.id,x.kWDesign,x.cooling,x.liquid,x.blanking,x.orientation]),f:m.facility?.leakDetection,devs}
  :domain==='cabling'?{sc:m.structuredCabling,t:m.halls.map(h=>h.trays),r:m.halls.map(h=>h.rows.map(r=>[r.id,r.x,r.y,r.racks.length])),c:board.cables.map(c=>`${c.id}${c.type??''}`).join(','),devs}
  :{...m,bringup:undefined,devs,c:board.cables.length,r:board.racks.length};
 const x=JSON.stringify(pick);let h=2166136261;for(let i=0;i<x.length;i++){h^=x.charCodeAt(i);h=Math.imul(h,16777619);}return (h>>>0).toString(36);
}
const dcDevices=(board:Board,m:DcModel)=>{const racks=new Set(allSlots(m).map(p=>p.slot.rackId).filter(Boolean));return board.devices.filter(d=>racks.has(d.rack)&&deviceUnits(d)>0);};
const interRack=(board:Board,m:DcModel)=>{const devs=new Map(dcDevices(board,m).map(d=>[d.id,d]));return board.cables.filter(c=>{const a=devs.get(c.a.device),b=devs.get(c.b.device);return a&&b&&a.rack!==b.rack;});};

// ───────────────────────────── tests
type TestFn=(board:Board,siteId:string,m:DcModel)=>{pass:boolean;details:string[]};
const tel=(b:Board,id:string,o:{t?:number;load?:number;faults?:Fault[]}={})=>dcimTelemetry(b,id,{t:o.t??T0,load:o.load??.8,...(o.faults?{faults:o.faults}:{})});
const down=(x:Telemetry)=>x.racks.flatMap(r=>r.devices.filter(d=>!d.online)).length;
const TESTS:Record<string,{label:string;criteria:string;run:TestFn}>={
 loadbank:{label:'Load bank test (100 % design load, then utility pull)',criteria:'At 100 % design load: no breaker trips, floor PDUs ≤ 80 %, rack PDUs < 100 %, UPS ≤ 100 %; on utility loss the UPS bridges and generators carry the facility within 2 min.',
  run:(b,id)=>{const x=tel(b,id,{load:1}),d:string[]=[];let ok=true;
   const trip=x.feeds.filter(f=>f.tripped);if(trip.length){ok=false;d.push(`✖ ${trip.length} floor PDU breaker(s) tripped`);}
   const hot=x.feeds.filter(f=>f.pct>80);if(hot.length){ok=false;d.push(`✖ ${hot.length} floor PDU(s) above 80 % (max ${Math.max(...hot.map(f=>f.pct))} %)`);}else d.push(`✓ Floor PDUs ≤ 80 % (max ${Math.max(0,...x.feeds.map(f=>f.pct))} %)`);
   const rp=x.racks.filter(r=>r.pdu.loadPct.A>=100||r.pdu.loadPct.B>=100);if(rp.length){ok=false;d.push(`✖ ${rp.length} rack PDU(s) at ≥ 100 %`);}else d.push('✓ Rack PDUs below rating');
   if(x.facility.ups.loadPct>100){ok=false;d.push(`✖ UPS at ${x.facility.ups.loadPct} %`);}else d.push(`✓ UPS ${x.facility.ups.loadPct} % · ${x.facility.ups.runtimeMin} min runtime`);
   const u1=tel(b,id,{load:1,t:T0+5,faults:[{kind:'utility-loss',at:T0}]}),u2=tel(b,id,{load:1,t:T0+120,faults:[{kind:'utility-loss',at:T0}]});
   if(!u1.facility.ups.onBattery){ok=false;d.push('✖ UPS did not transfer to battery');}else d.push(`✓ Utility pulled: UPS on battery (${u1.facility.ups.runtimeMin} min)`);
   if(!u2.facility.generator.running||u2.facility.ups.blackout){ok=false;d.push('✖ Generators did not pick up the load');}else d.push(`✓ Generators carrying ${u2.facility.generator.loadKW} kW (${u2.facility.generator.loadPct} %)`);
   if(down(x)){ok=false;d.push(`✖ ${down(x)} device(s) without power at full load`);}
   return {pass:ok,details:d};}},
 'cooling-start':{label:'Cooling start-up at design load (30 min soak)',criteria:'All rack inlets within ASHRAE recommended 18–27 °C, hall supply in range, CDUs ≤ 100 %, no GPU throttling.',
  run:(b,id)=>{const x=tel(b,id,{load:1,t:T0+1800}),d:string[]=[];let ok=true;const maxIn=Math.max(0,...x.racks.map(r=>r.inletC));
   if(maxIn>27){ok=false;d.push(`✖ Hottest inlet ${maxIn} °C (> 27 °C) at ${x.racks.find(r=>r.inletC===maxIn)?.label}`);}else d.push(`✓ Hottest inlet ${maxIn} °C`);
   for(const h of x.halls){if(h.supplyC<18||h.supplyC>27){ok=false;d.push(`✖ ${h.name} supply ${h.supplyC} °C`);}else d.push(`✓ ${h.name} supply ${h.supplyC} °C · return ${h.returnC} °C · ${h.usedPct} % of cooling`);}
   const over=x.cdus.filter(c=>c.loadPct>100);if(over.length){ok=false;d.push(`✖ ${over.length} CDU(s) over capacity`);}else if(x.cdus.length)d.push(`✓ ${x.cdus.length} CDU(s) within capacity`);
   const thr=x.racks.filter(r=>r.liquid?.throttled||r.liquid?.shutdown);if(thr.length){ok=false;d.push(`✖ ${thr.length} liquid rack(s) throttling`);}
   return {pass:ok,details:d};}},
 'leak-test':{label:'TCS pressure & leak test',criteria:'Loop held at 1.5 × working pressure for 30 min with no decay; leak-detection rope continuity and alarm verified; isolation valves cycled.',
  run:(b,id,m)=>{const f=facilityOf(dcSite(b,id),m),cd=m.halls.flatMap(h=>h.cdus??[]);if(!cd.length)return {pass:true,details:['✓ No liquid loop in this design']};
   if(!f.leakDetection)return {pass:false,details:['✖ No leak detection installed: the test cannot prove an alarm path']};
   const x=tel(b,id,{t:T0+60,faults:[{kind:'leak',cdu:cd[0].id,at:T0}]}),al=x.alarms.some(a=>/Leak detected/.test(a.message));
   return {pass:al,details:[`✓ ${cd.length} CDU loop(s) held 1.5 × pressure for 30 min (simulated)`,al?`✓ Simulated leak at ${labelOf(m,cd[0].id)} raised the alarm and isolated the loop`:'✖ Leak alarm did not fire']};}},
 inspect:{label:'Fibre end-face inspection & cleaning (IEC 61300-3-35)',criteria:'Every connector end face inspected with a probe microscope (zones A–D clean), cleaned and re-inspected before mating.',
  run:(b,id)=>{const fp=fibrePlan(b,id),sc=cableSchedule(b,id),mt=sc.rows.filter(r=>r.kind==='trunk').length,pt=sc.rows.filter(r=>r.kind==='patch').length;
   const ends=mt*2+pt*2;return {pass:ends>0,details:ends?[`✓ ${ends} end faces inspected and cleaned (${mt} trunks, ${pt} patch cords${fp.virtual?'':' from the live board'})`]:['✖ No fibre in the design yet']};}},
 olts:{label:'OLTS tier-1 certification (loss vs budget per link)',criteria:'Every fibre link: measured loss (fibre + connectors + MPO) within the optic power budget with the required margin (src/path/budget.ts).',
  run:(b,id,m)=>{const fp=fibrePlan(b,id),d:string[]=[];let ok=true,n=0,worst=99;
   for(const l of fp.links){if(!l.optic||!l.fibre||!l.fibres)continue;const bg=opticBudget(l.optic,l.fibre,l.lengthM);n++;worst=Math.min(worst,bg.marginDb);
    if(bg.verdict==='fail'){ok=false;d.push(`✖ ${b.devices.find(x=>x.id===l.fromDevice)?.name} ↔ ${b.devices.find(x=>x.id===l.toDevice)?.name}: ${bg.lossDb} dB loss > ${bg.budgetDb} dB (${l.optic.standard}, ${l.lengthM} m)`);}}
   if(!n){const sc=cableSchedule(b,id).rows.filter(r=>r.kind==='trunk'),o=OPTICS['qsfpdd-400g-dr4'];for(const t of sc){const bg=opticBudget(o,'OS2',t.lengthM,{mpoConnectors:2});n++;worst=Math.min(worst,bg.marginDb);if(bg.verdict==='fail'){ok=false;d.push(`✖ Trunk ${t.id}: ${bg.lossDb} dB > ${bg.budgetDb} dB`);}}
    if(n)d.unshift(`Planned trunks certified against ${o.standard} (${o.budgetDb} dB budget)`);}
   if(!n)return {pass:false,details:['✖ No fibre links or trunks to certify']};
   d.unshift(`${ok?'✓':'✖'} ${n} link(s) tested · worst margin ${Math.round(worst*100)/100} dB`);void m;return {pass:ok,details:d};}},
 'ist-feed':{label:'IST: lose feed A',criteria:'Every dual-corded device stays up on feed B; no breaker trips; every B-side PDU ≤ 100 %.',
  run:(b,id)=>{const x=tel(b,id,{t:T0+60,faults:[{kind:'feed-loss',side:'A',at:T0}]}),d:string[]=[];let ok=true;
   if(down(x)){ok=false;d.push(`✖ ${down(x)} device(s) lost power`);}else d.push('✓ No device lost power');
   const tr=x.feeds.filter(f=>f.tripped);if(tr.length){ok=false;d.push(`✖ ${tr.length} B-side breaker(s) tripped`);}else d.push(`✓ B side carries everything (max ${Math.max(0,...x.feeds.filter(f=>f.side==='B').map(f=>f.pct))} %)`);
   return {pass:ok,details:d};}},
 'ist-crah':{label:'IST: fail one CRAH for 15 min',criteria:'With the largest cooling unit off, every rack inlet stays ≤ 27 °C and nothing throttles (N+1 cooling).',
  run:(b,id,m)=>{const u=m.halls.flatMap(h=>h.crah)[0];if(!u)return {pass:false,details:['✖ No cooling units']};const x=tel(b,id,{t:T0+900,faults:[{kind:'crah-fail',id:u.id,at:T0}]}),mx=Math.max(0,...x.racks.map(r=>r.inletC));
   const ok=mx<=27&&!x.racks.some(r=>r.devices.some(d=>d.throttled||d.shutdown));return {pass:ok,details:[`${ok?'✓':'✖'} ${labelOf(m,u.id)} off 15 min: hottest inlet ${mx} °C`]};}},
 'ist-cdu':{label:'IST: fail one CDU (both pumps)',criteria:'Racks fail over to the spare CDU within 20 s; no GPU throttles after 60 s.',
  run:(b,id,m)=>{const cd=m.halls.flatMap(h=>h.cdus??[]),used=cd.find(c=>allSlots(m).some(p=>p.slot.liquid?.cdu===c.id));if(!used)return {pass:true,details:['✓ No liquid loop in this design']};
   const x=tel(b,id,{t:T0+60,faults:[{kind:'cdu-pump-fail',id:used.id,pumps:2,at:T0}]}),bad=x.racks.filter(r=>r.liquid&&(r.liquid.throttled||r.liquid.shutdown)),moved=x.racks.filter(r=>r.liquid?.failoverFrom===used.id).length;
   return {pass:!bad.length,details:[`${moved?'✓':'✖'} ${moved} rack(s) failed over from ${labelOf(m,used.id)}`,bad.length?`✖ ${bad.length} rack(s) throttled`:'✓ No throttling after 60 s']};}},
 'ist-utility':{label:'IST: utility outage (black-building test)',criteria:'UPS carries the load with ≥ 5 min runtime; generators start and take the load within 2 min; no IT outage.',
  run:(b,id)=>{const a=tel(b,id,{t:T0+5,faults:[{kind:'utility-loss',at:T0}]}),c=tel(b,id,{t:T0+180,faults:[{kind:'utility-loss',at:T0}]}),d:string[]=[];let ok=true;
   if(a.facility.ups.runtimeMin<5){ok=false;d.push(`✖ Runtime ${a.facility.ups.runtimeMin} min < 5 min`);}else d.push(`✓ UPS bridge ${a.facility.ups.runtimeMin} min`);
   if(!c.facility.generator.running||c.facility.ups.blackout){ok=false;d.push('✖ Generators did not carry the load');}else d.push(`✓ Generators at ${c.facility.generator.loadPct} %`);
   if(down(c)){ok=false;d.push(`✖ ${down(c)} device(s) down`);}return {pass:ok,details:d};}},
 'ist-uplink':{label:'IST: fail one fabric uplink',criteria:'Pull one leaf–spine link: every rack switch keeps every other rack\'s prefix (ECMP re-converges over the remaining planes); both endpoints keep another uplink.',
  run:(b,id,m)=>{const links=interRack(b,m).filter(c=>linkDetail(b,c).up);if(!links.length)return {pass:false,details:['✖ No live inter-rack links to fail']};const c=links[0];
   const sw=dcDevices(b,m).filter(d=>NET_KINDS.has(d.kind)&&d.net?.ipRouting&&!isSpine(d)),before=new Map(sw.map(d=>[d.id,new Set(routesFor(b,d.id).map(r=>`${r.prefix}/${r.mask}`))]));
   const cut={...b,cables:b.cables.filter(x=>x.id!==c.id)},lost:string[]=[];
   for(const d of sw){const after=new Set(routesFor(cut,d.id).map(r=>`${r.prefix}/${r.mask}`));for(const p of before.get(d.id)!)if(!after.has(p)&&!p.endsWith('/255.255.255.255')&&!p.endsWith('/255.255.255.254')&&!p.startsWith('10.200.'))lost.push(`${d.name} lost ${p}`);}
   const A=b.devices.find(x=>x.id===c.a.device)!,B=b.devices.find(x=>x.id===c.b.device)!;
   const alt=(d:Device)=>cut.cables.some(x=>(x.a.device===d.id||x.b.device===d.id)&&linkDetail(cut,x).up&&b.devices.find(y=>y.id===(x.a.device===d.id?x.b.device:x.a.device))?.rack!==d.rack);
   const ok=!lost.length&&alt(A)&&alt(B);
   return {pass:ok,details:[`Pulled ${portTitle(A,c.a.port)} ↔ ${portTitle(B,c.b.port)}`,...(sw.length?[lost.length?`✖ ${lost.length} prefix(es) lost: ${lost.slice(0,4).join('; ')}`:`✓ ${sw.length} rack switch(es) kept every rack prefix (ECMP via the remaining planes)`]:['ℹ No routed switches: checked physical path diversity only']),`${alt(A)&&alt(B)?'✓':'✖'} Both endpoints keep another uplink`]};}},
 handover:{label:'Handover package',criteria:'Every previous stage complete; design summary, cable schedule, test records and as-built issued to operations.',
  run:(b,id)=>{const md=dcSummary(b,id);return {pass:md.length>0,details:[`✓ Design summary generated (${md.split('\n').length} lines)`,`✓ Cable schedule: ${cableSchedule(b,id).rows.length} cables`,'✓ Test records attached (this checklist)']};}},
};
export const BRINGUP_TESTS=Object.fromEntries(Object.entries(TESTS).map(([k,v])=>[k,{label:v.label,criteria:v.criteria}]));
/** Run a commissioning test, record the result in the model (with the design fingerprint) and return the new board. */
export function runBringupTest(board:Board,siteId:string,testId:string,now=Date.now()):{board:Board;pass:boolean;details:string[]}{
 const m=readDc(dcSite(board,siteId)),T=TESTS[testId];if(!m||!T)return {board,pass:false,details:['Unknown test']};
 if(testId==='olts'&&!m.bringup?.tests.inspect?.pass)return {board,pass:false,details:['✖ Inspect and clean the fibre end faces first (dirty connectors are the #1 cause of OLTS failures and damage the optic).']};
 if(testId==='handover'){const st=bringup(board,siteId).stages.filter(s=>s.id!=='handover'&&s.status!=='done');if(st.length)return {board,pass:false,details:[`✖ Finish first: ${st.map(s=>`${s.n}. ${s.title}`).join(', ')}`]};}
 const r=T.run(board,siteId,m),fp=fingerprint(board,m,DOMAIN[testId]??'all');
 return {board:withDc(board,siteId,mm=>{mm.bringup=mm.bringup??{tests:{}};mm.bringup.tests[testId]={pass:r.pass,at:now,fp,details:r.details};}),...r};
}

// ───────────────────────────── power cords (real PDU devices)
export type CordStatus={managed:number;ok:number;problems:{device:string;rack:string;why:string}[]};
/** Every PSU of every cord-managed device in the halls corded to a powered PDU, dual-PSU devices across A and B. */
export function cordStatus(board:Board,m:DcModel):CordStatus{
 const devs=dcDevices(board,m).filter(d=>!isPdu(d)&&cordManaged(board,d)),probs:CordStatus['problems']=[];let ok=0;
 for(const d of devs){const f=psuFeeds(board,d)??[],lab=slotOfRack(m,d.rack)?.slot.label??d.rack;
  const unfed=f.filter(x=>!x.fed),feeds=new Set(f.filter(x=>x.fed).map(x=>x.feed));
  if(unfed.length)probs.push({device:d.name,rack:lab,why:`PSU ${unfed.map(x=>x.psu).join(', ')} not corded to a powered PDU`});
  else if(f.length>=2&&feeds.size<2)probs.push({device:d.name,rack:lab,why:`both PSUs on feed ${[...feeds][0]} — no A/B protection`});
  else ok++;}
 return {managed:devs.length,ok,problems:probs};
}
/** Cord every unfed PSU inlet to a free outlet of a PDU in the same rack, alternating feeds A/B per PSU. */
function cordPsus(board:Board,m:DcModel):{board:Board;n:number;why:string[]}{
 let b=board,n=0;const why:string[]=[];
 for(const d0 of dcDevices(board,m)){if(isPdu(d0)||!cordManaged(b,d0))continue;
  const pdus=b.devices.filter(x=>x.rack===d0.rack&&isPdu(x));if(!pdus.length)continue;
  for(const f of psuFeeds(b,b.devices.find(x=>x.id===d0.id)!)??[]){if(f.fed)continue;
   const d=b.devices.find(x=>x.id===d0.id)!,used=new Set((psuFeeds(b,d)??[]).filter(x=>x.fed).map(x=>x.feed)),want:'A'|'B'=used.has('A')&&!used.has('B')?'B':used.has('B')&&!used.has('A')?'A':f.psu%2===0?'B':'A';
   // the cord that mates this PSU's inlet: C14 ← C13 cord, C16 (e.g. 1100 W PoE PSUs) ← C15 cord, C20 ← C19 cord;
   // preferred outlet first, then the other outlet type a real jumper can use (C13→C20, C15→C20)
   const inlet=servicePorts(d).find(p=>p.port===f.port)?.conn,opts:[string,string][]=inlet==='C20'?[['C19','pwr-c19-c20']]:inlet==='C16'?[['C13','pwr-c15-c14'],['C19','pwr-c15-c20']]:inlet==='C14'?[['C13','pwr-c13-c14'],['C19','pwr-c13-c20']]:[];
   let done=false;
   for(const [wantConn,type] of opts){if(done||!(type in CABLE_TYPES))continue;
    for(const pdu of [...pdus].sort((a,z)=>(pduFeed(a)===want?0:1)-(pduFeed(z)===want?0:1))){
     const free=pduLoad(b,pdu).find(o=>!o.device&&o.conn===wantConn);if(!free)continue;
     const r=plugService(b,{device:d.id,port:f.port},{device:pdu.id,port:free.outlet},type as never);if(r.board){b=r.board;n++;done=true;break;}}}
   if(!done)why.push(`${d.name} PSU ${f.psu} (${inlet??'no'} inlet): ${opts.length?`no free ${[...new Set(opts.map(o=>o[0]))].join('/')} outlet in this rack`:'no matching cord type'}`);}}
  return {board:b,n,why};
}

// ───────────────────────────── fixes
export function applyBringupFix(board:Board,siteId:string,fixId:string):{board:Board;msg:string}{
 const site=dcSite(board,siteId),m=readDc(site);if(!site||!m)return {board,msg:''};
 const tier=(m.facility?.tier??defaultTier(m.electrical.topology)) as Tier;
 switch(fixId){
  case 'cx-witness':return {board:setFacility(board,siteId,f=>{f.factoryWitness=true;}),msg:'Factory witness tests recorded: UPS, generator and switchgear reports filed (commissioning L1).'};
  case 'apply-tier':return {board:applyTier(board,siteId,tier),msg:`Applied Tier ${tier}: power ${TIERS[tier].power}, cooling ${TIERS[tier].cooling}, ${TIERS[tier].entrances} entrance(s); plant re-sized.`};
  case 'add-entrance':return {board:setFacility(board,siteId,f=>{f.entrances.push({id:`ent-${f.entrances.length+1}`,name:`Entrance ${String.fromCharCode(65+f.entrances.length)} (south-east)`,x:Math.round((site.w-2)*10)/10,y:site.h,carriers:[`Carrier ${f.entrances.length+1}`],conduits:4});}),msg:'Added a diverse fibre entrance on the far side of the site.'};
  case 'add-carrier':return {board:withDc(board,siteId,mm=>{mm.mmr.carriers.push({name:`Carrier ${mm.mmr.carriers.length+1}`,demarc:`MMR-DEMARC-${String(mm.mmr.carriers.length+1).padStart(2,'0')}`,crossConnects:4});}),msg:'Added a second carrier demarc in the MMR.'};
  case 'resize-plant':return {board:resizePlant(board,siteId),msg:'Re-sized UPS, generators, chillers, floor PDUs and cooling to the load and Tier.'};
  case 'size-rack-pdus':{const cc=calc(board,siteId);return {board:resizePlant(withDc(board,siteId,mm=>{for(const p of allSlots(mm)){const rc=cc?.racks.find(x=>x.slotId===p.slot.id),kw=Math.max(p.slot.kWDesign,rc?.peakKW??0);if(kw>p.slot.kWDesign)p.slot.kWDesign=Math.round(kw*10)/10;if(kw>17)p.slot.rackPdu='servertech-pro3x-60';const pd=RACK_PDUS[p.slot.rackPdu??'apc-ap8941']??RACK_PDUS['apc-ap8941'];p.slot.pdus=Math.max(1,Math.ceil(kw/pd.kW-1e-9));}}),siteId),msg:'Sized rack PDUs per side to carry each rack alone (at peak draw) on failover.'};}
  case 'assign-cdus':return {board:withDc(board,siteId,mm=>{for(const h of mm.halls)for(const row of h.rows){const liq=row.racks.filter(s=>(s.cooling==='dlc'||s.cooling==='immersion')&&!(h.cdus??[]).some(c=>c.id===s.liquid?.cdu));if(!liq.length)continue;
    const rr=rowRect(row),spec=CDUS['coolit-chx750'],n=Math.max(1,Math.ceil(liq.reduce((a,s)=>a+s.kWDesign*.85,0)/spec.kW))+1;(h.cdus??=[]);const ids:string[]=[];
    for(let i=0;i<n;i++){const id=`${row.id}-cdu-x${i+1}`;ids.push(id);h.cdus.push({id,model:spec.key,kind:'in-row',kW:spec.kW,x:Math.round((rr.x+rr.w+.2+i*.7)*10)/10,y:rr.y,row:row.name});}
    liq.forEach((s,i)=>{s.liquid={...s.liquid,cdu:ids[i%Math.max(1,n-1)]};});}}),msg:'Added in-row CDUs (N+1) for liquid racks without one.'};
  case 'enable-leak':return {board:setFacility(board,siteId,f=>{f.leakDetection=true;}),msg:'Leak-detection rope under CDUs / manifolds and rack drip-tray sensors added.'};
  case 'build-racks':{const free=48-board.racks.length;let made=0;const racks=[...board.racks];const b=withDc(board,siteId,mm=>{for(const p of allSlots(mm)){if(p.slot.rackId||made>=free)continue;const id=`${siteId}-${p.slot.label??p.slot.id}`.slice(0,64);if(racks.some(r=>r.id===id))continue;
    const cab=mm.halls.length&&p.slot.cabinet;void cab;racks.push({id,name:`${p.hall.name} ${p.slot.label}`.slice(0,40),units:Math.min(RACK_U_MAX,cabinetOf(p.slot).units),...rackDims(cabinetOf(p.slot)),row:p.row.name,site:siteId,zone:p.hall.id});p.slot.rackId=id;made++;}});
   return {board:{...b,racks},msg:made?`Set ${made} cabinet(s) on the floor.`:'Board rack limit (48) reached: remaining positions stay planned.'};}
  case 'bond':return {board:setFacility(board,siteId,f=>{f.grounding.rackBonding=true;if(!f.grounding.tmgb)f.grounding.tmgb={x:1,y:1};for(const h of m.halls)if(!f.grounding.tgbs.some(g=>g.hallId===h.id))f.grounding.tgbs.push({hallId:h.id,x:h.x+.5,y:h.y+h.d-1});}),msg:'TMGB, a TGB per hall and #6 AWG rack bonding installed.'};
  case 'brace':return {board:setFacility(board,siteId,f=>{f.seismic.bracing=true;}),msg:'Racks anchored and overhead tray / busway braced.'};
  case 'blanking':return {board:{...withDc(board,siteId,mm=>{for(const p of allSlots(mm)){p.slot.blanking=true;p.slot.orientation='front-cold';}}),racks:board.racks.map(r=>({...r,blanking:true}))},msg:'Blanking panels fitted in every open U; all cabinets face the cold aisle.'};
  case 'widen-trays':return {board:withDc(board,siteId,mm=>{for(const h of mm.halls)for(const t of h.trays)t.widthMm=Math.max(t.widthMm,600);}),msg:'Trays widened to 600 mm (TIA-569 fill ≤ 40 %).'};
  case 'route-trunks':return {board:autoRouteTrunks(board,siteId),msg:'Trunks routed along the fibre raceway and recorded.'};
  case 'polarity-b':return {board:withDc(board,siteId,mm=>{mm.structuredCabling.polarity='B';}),msg:'MPO polarity set to Method B with A-to-B cords.'};
  case 'enable-oob':return {board:withDc(board,siteId,mm=>{mm.structuredCabling.oob=true;}),msg:'OOB management switch + console server per row added.'};
  case 'cord-psus':{const r=cordPsus(board,m);return {board:r.board,msg:r.n?`Plugged ${r.n} power cord(s): every PSU to a free outlet with the cord its inlet takes (C13, C15 or C19), alternating PDU A / PDU B.`:r.why.length?`Could not cord: ${r.why.slice(0,3).join('; ')}${r.why.length>3?` (+${r.why.length-3} more)`:''} — add a PDU per feed or free outlets.`:'No free PDU outlets to cord to — add a PDU per feed in the rack.'};}
  case 'adopt-racks':return {board:adoptBoardRacks(board,siteId),msg:'Placed board racks on the floor.'};
  case 'planner-fabric':{const p=planNetwork(defaultRequest('data-center')).board,ids=new Set([...board.devices,...board.racks,...board.cables].map(x=>x.id));
   if(board.racks.length+p.racks.length>MAX_RACKS||board.devices.length+p.devices.length>250)return {board,msg:'Not enough room on the board for the planner fabric (${MAX_RACKS} racks / 250 devices).'};
   if([...p.devices,...p.racks,...p.cables].some(x=>ids.has(x.id)))return {board,msg:'The planner fabric is already on the board.'};
   const merged={...board,devices:[...board.devices,...p.devices],racks:[...board.racks,...p.racks],cables:[...board.cables,...p.cables]};return {board:adoptBoardRacks(merged,siteId),msg:`Added the planner's data-center fabric (${p.devices.length} devices, ${p.racks.length} racks) and placed it on the floor.`};}
  default:return {board,msg:''};
 }
}

// ───────────────────────────── evaluation
export function bringup(board:Board,siteId:string):Bringup{
 const site=dcSite(board,siteId),m=readDc(site);if(!site||!m)return {stages:[],done:0,total:0,pct:0,live:false};
 const c=calc(board,siteId)!,iss=allIssues(board,siteId,c),fps={power:fingerprint(board,m,'power'),cooling:fingerprint(board,m,'cooling'),cabling:fingerprint(board,m,'cabling'),all:fingerprint(board,m,'all')},f=facilityOf(site,m),tier=(m.facility?.tier??defaultTier(m.electrical.topology)) as Tier,T=TIERS[tier];
 const has=(re:RegExp,sev:'error'|'warn'|'any'='error')=>iss.filter(i=>(sev==='any'||i.severity===sev)&&re.test(i.title));
 const test=(id:string):BringupTest=>{const r=m.bringup?.tests[id],t=TESTS[id];return {id,label:t.label,criteria:t.criteria,ran:Boolean(r),...(r?{pass:r.pass,stale:r.fp!==fps[DOMAIN[id]??'all'],at:r.at,details:r.details}:{})};};
 const FAILFIX:Record<string,BringupFix>={loadbank:{id:'resize-plant',label:'Re-size plant'},'cooling-start':{id:'resize-plant',label:'Add cooling'},'leak-test':{id:'enable-leak',label:'Install leak detection'},'ist-feed':{id:'size-rack-pdus',label:'Size rack PDUs for failover'},'ist-crah':{id:'resize-plant',label:'Add cooling units'},'ist-cdu':{id:'assign-cdus',label:'Add CDUs'},'ist-utility':{id:'resize-plant',label:'Re-size UPS / generators'},olts:{id:'route-trunks',label:'Re-route trunks'}};
 const tchk=(id:string,why:string,extra:Partial<BringupCheck>={}):BringupCheck=>{const t=test(id),failed=t.ran&&!t.pass&&!t.stale;return {id:`test-${id}`,label:t.label,ok:Boolean(t.ran&&t.pass&&!t.stale),why,test:t,detail:t.stale?'Design changed since this test — re-run it.':failed?'Last run failed — see results, fix and re-run.':undefined,...(failed&&FAILFIX[id]?{fix:FAILFIX[id]}:{}),...(failed&&id==='ist-uplink'?{action:{id:'open-guide' as const,label:'Open build guide'}}:{}),...extra};};
 const liquid=m.halls.some(h=>(h.cdus??[]).length||h.rows.some(r=>r.racks.some(s=>s.cooling==='dlc'||s.cooling==='immersion')));
 const devs=dcDevices(board,m),netDevs=devs.filter(d=>NET_KINDS.has(d.kind)),links=interRack(board,m),dual=TOPOLOGIES[m.electrical.topology].feeds===2,slots=allSlots(m);
 const unplaced=board.racks.filter(r=>!slotOfRack(m,r.id)).length;
 const t0=devs.length?tel(board,siteId,{load:1}):undefined;
 const tierGap=iss.some(i=>i.severity==='error'&&/Tier .*(needs|cooling)|fault tolerant/.test(i.title));
 const stages:Omit<BringupStage,'status'|'done'|'total'>[]=[
  {id:'site',n:1,title:'Site & Tier',goal:'Fix the reliability target and the outside plant before anything is energized.',checks:[
   {id:'tier',label:m.facility?.tier?`Tier chosen: ${T.label}`:`No Tier chosen yet (design ${tierGap?'is aiming at':'would meet'} ${T.label})`,ok:Boolean(m.facility?.tier),why:'The Tier drives every redundancy decision (power paths, cooling units, entrances, fuel). Choose it first so later stages validate against it.',fix:{id:'apply-tier',label:`Use Tier ${tier}`}},
   {id:'tier-valid',label:m.facility?.tier?`Design meets Tier ${tier} (power, cooling, paths)`:`Design check against the Tier (runs once a Tier is confirmed)`,ok:Boolean(m.facility?.tier)&&!tierGap,why:'A single uncovered path or unit means maintenance or one failure takes IT down — the Tier rating is not achieved.',detail:has(/Tier .*(needs|cooling)|fault tolerant/).map(i=>i.title).join('; ')||undefined,fix:{id:'apply-tier',label:'Apply Tier defaults'}},
   {id:'entrances',label:`${f.entrances.length} of ${T.entrances} diverse fibre entrance(s)`,ok:f.entrances.length>=T.entrances,why:'One conduit = one backhoe away from isolation. Tier III/IV require two entrances from different directions.',fix:{id:'add-entrance',label:'Add entrance B'}},
   {id:'carriers',label:`${m.mmr.carriers.length} carrier demarc(s) in the MMR`,ok:m.mmr.carriers.length>=(tier==='III'||tier==='IV'?2:1),why:'Diverse carriers remove the shared-provider risk; each lands on its own demarc and cross-connect field.',fix:{id:'add-carrier',label:'Add a carrier'}},
  ]},
  {id:'power',n:2,title:'Power chain energized',goal:'Utility → switchgear → UPS → floor PDU / RPP → busway → rack PDU, proven under full load.',checks:[
   {id:'plant',label:`Plant sized: ${c.ups.installed} UPS · ${c.generator.installed} generators · ${c.feeds.length} floor PDUs`,ok:!has(/UPS below|Generators below|cannot carry|overloaded|Feed .* at/,'any').some(i=>i.severity==='error'),why:'An undersized UPS, generator or floor PDU trips on the first failover — or during the load bank test.',detail:has(/UPS below|Generators below|cannot carry|overloaded/).map(i=>i.title).join('; ')||undefined,fix:{id:'resize-plant',label:'Re-size plant'}},
   {id:'feeds',label:dual?'Every rack has A and B feeds':'Every rack has a feed',ok:slots.every(p=>p.slot.powerFeedA&&(!dual||p.slot.powerFeedB)),why:'A single-corded rack in a 2N design is a single point of failure that the IST will expose.',fix:{id:'resize-plant',label:'Assign feeds'}},
   {id:'rpdu',label:'Rack PDUs carry each rack alone',ok:!has(/rack PDU capacity/).length,why:'On failover one side carries 100 %: a PDU below the rack load trips its breaker exactly when it is needed.',detail:has(/rack PDU capacity/).map(i=>i.detail).join(' ')||undefined,fix:{id:'size-rack-pdus',label:'Size rack PDUs'}},
   tchk('loadbank','Load banks prove breakers, cables, UPS and generators at full rated load before IT is installed; thermal-imaging of every joint catches loose lugs.'),
  ]},
  {id:'cooling',n:3,title:'Cooling commissioning',goal:'CRAH / CDU start-up, supply temperatures, liquid loop pressure test.',checks:[
   {id:'crah',label:`${c.crahInstalled} cooling units for ${c.crahNeeded} needed (${T.cooling})`,ok:!has(/Cooling units|Tier .* cooling/).length,why:'Without the redundant unit, maintenance or one failure pushes inlets past ASHRAE limits.',fix:{id:'resize-plant',label:'Add cooling units'}},
   ...(liquid?[{id:'cdu',label:'Every liquid rack has a CDU (N+1)',ok:!iss.some(i=>/no CDU|without a CDU|not N\+1/.test(i.title)),why:'Direct-to-chip racks reject ~85 % of heat to the TCS loop: no flow = GPU shutdown within a minute.',fix:{id:'assign-cdus',label:'Add CDUs'}} as BringupCheck,
    {id:'leak',label:'Leak detection installed',ok:f.leakDetection,why:'Liquid near live electronics: detection with auto-isolation turns a leak into an alarm instead of an outage.',fix:{id:'enable-leak',label:'Install leak detection'}} as BringupCheck]:[]),
   tchk('cooling-start','Proves the cooling plant holds every inlet in the ASHRAE window at full design load before servers arrive.'),
   ...(liquid?[tchk('leak-test','Pressure-hold and alarm-path verification catches bad fittings and quick-disconnects before coolant meets electronics.')]:[]),
  ]},
  {id:'racks',n:4,title:'Racks set & bonded',goal:'Cabinets placed, anchored, grounded, blanked and facing the right aisle.',checks:[
   {id:'built',label:`${slots.filter(p=>p.slot.rackId).length} of ${slots.length} cabinets set`,ok:slots.every(p=>p.slot.rackId)||board.racks.length>=MAX_RACKS,why:'Cabinets must be on the floor before cabling, power whips and equipment.',detail:board.racks.length>=48?'Board limit 48 racks: remaining positions stay planned.':undefined,fix:{id:'build-racks',label:'Set cabinets'}},
   {id:'ground',label:'TMGB, TGB per hall and rack bonding',ok:Boolean(f.grounding.tmgb)&&f.grounding.tgbs.length>=m.halls.length&&f.grounding.rackBonding,why:'TIA-607 bonding equalises potential: fault-current safety for people and fewer ESD / ground-loop errors on copper.',fix:{id:'bond',label:'Install grounding'}},
   {id:'seismic',label:`Seismic zone ${f.seismic.zone}: ${f.seismic.bracing?'anchored & braced':'not braced'}`,ok:f.seismic.bracing||!['2B','3','4'].includes(f.seismic.zone),why:'Unanchored racks and overhead tray topple or swing in a quake, cutting power and fibre.',fix:{id:'brace',label:'Anchor & brace'}},
   {id:'floor',label:`Floor load ${c.maxFloorKgM2} / ${f.floorRatingKgM2??c.floorLimitKgM2} kg/m²`,ok:!iss.some(i=>/floor rating|floor loading/.test(i.title)),why:'Liquid AI racks weigh ~1.5 t: exceeding the floor rating risks structural damage — use slab or load-spreading plinths.',optional:true},
   {id:'blank',label:'Blanking panels fitted, fronts face the cold aisle',ok:!iss.some(i=>/blanking|hot aisle/.test(i.title))&&board.racks.every(r=>r.blanking!==false),why:'Open U and reversed cabinets recirculate exhaust: inlets rise several kelvin and containment stops working.',fix:{id:'blanking',label:'Fit blanking / turn cabinets'}},
  ]},
  {id:'cabling',n:5,title:'Structured cabling installed',goal:'Pathways, trunks, panels, labels and polarity — before any active gear.',checks:[
   {id:'trays',label:'Trays within TIA-569 fill',ok:!c.trays.some(t=>t.fillPct>50),why:'Overfilled trays crush lower cables (bend radius, attenuation) and leave no room to grow.',fix:{id:'widen-trays',label:'Widen trays'}},
   {id:'trunks',label:`Trunks routed (${m.structuredCabling.trunks.length} recorded)`,ok:(()=>{const n=fibrePlan(board,siteId).trunks.length;return n===0||m.structuredCabling.trunks.length>=n;})(),why:'Recorded routes give the installer exact lengths and tray paths — and the as-built record for operations.',fix:{id:'route-trunks',label:'Route trunks'}},
   {id:'labels',label:`TIA-606 labels for ${cableSchedule(board,siteId).rows.length} cables`,ok:cableSchedule(board,siteId).rows.length>0,why:'Every cable labelled at both ends (hall.rack.U.port) makes moves and fault-finding fast and safe.'},
   {id:'polarity',label:`MPO polarity Method ${m.structuredCabling.polarity} verified end to end`,ok:polarityWorks(m.structuredCabling.polarity,m.structuredCabling.polarity==='A'?1:2),why:'Wrong polarity puts Tx on Tx: links stay dark and the fault looks like a bad optic.',fix:{id:'polarity-b',label:'Use Method B'}},
   {id:'panels',label:'Patch panel positions in every rack',ok:!panelPositions(board,m,spaces(board,siteId)).some(p=>p.conflict),why:'Panels need their U before equipment arrives; otherwise patching runs across the rack face.',optional:true},
  ]},
  {id:'fibre',n:6,title:'Fibre inspected & certified',goal:'Inspect → clean → inspect every end face, then OLTS-certify every link against its optic budget.',checks:[
   tchk('inspect','Dirt is the leading cause of optical link failure; a contaminated connector can also burn the optic face when mated.'),
   tchk('olts','Tier-1 certification proves each channel is within the optic power budget (src/path/budget.ts) before the fabric is lit.'),
  ]},
  {id:'devices',n:7,title:'Network devices racked & powered',goal:'Switches, routers and servers mounted and dual-fed.',checks:[
   {id:'present',label:`${netDevs.length} network device(s), ${devs.length-netDevs.length} server(s) in the halls`,ok:netDevs.length>0,why:'The fabric (leaf / spine) has to be racked before OOB and configuration.',fix:unplaced?{id:'adopt-racks',label:'Place board racks on the floor'}:{id:'planner-fabric',label:'Add the planner DC fabric'}},
   ...(()=>{const cs=cordStatus(board,m);return cs.managed?[{id:'cords',label:`Power cords: ${cs.ok} of ${cs.managed} device(s) corded to PDU A and B`,ok:cs.problems.length===0,why:'Each PSU must be plugged into its own feed\'s PDU: a PSU without a cord, or two PSUs on one PDU, turns a single feed or PDU failure into an outage.',detail:cs.problems.slice(0,4).map(p=>`${p.rack} ${p.device}: ${p.why}`).join('; ')+(cs.problems.length>4?` … +${cs.problems.length-4} more`:'')||undefined,fix:{id:'cord-psus',label:'Cord PSUs to A/B PDUs'}} as BringupCheck]:[];})(),
   {id:'dual',label:'Dual-PSU devices are on both A and B',ok:!dual||!t0||t0.racks.every(r=>r.devices.every(d=>d.psus.length<2||new Set(d.psus.map(p=>p.feed)).size===2)),why:'Both PSUs on the same feed = no protection when that feed is lost.'},
   {id:'powered',label:'Every device powered at full load',ok:!t0||down(t0)===0,why:'A device that drops at full load will drop in production.',detail:t0&&down(t0)?`${down(t0)} device(s) without power`:undefined,fix:{id:'size-rack-pdus',label:'Fix rack power'}},
  ]},
  {id:'oob',n:8,title:'OOB / console up',goal:'Out-of-band management and console access per row, independent of the production fabric.',checks:[
   {id:'oob-on',label:'OOB switch + console server per row',ok:m.structuredCabling.oob!==false,why:'When the fabric is down (it will be, during bring-up), OOB is the only way in.',fix:{id:'enable-oob',label:'Add OOB'}},
   {id:'oob-reach',label:'OOB copper within 90 m',ok:(oobPlan(board,siteId)?.rows??[]).every(r=>r.longestM<=90),why:'TIA-568 permanent links over 90 m fail certification and flap.'},
   {id:'console',label:`Console to ${netDevs.length} network device(s)`,ok:netDevs.length>0&&cableSchedule(board,siteId).rows.filter(r=>r.kind==='console').length>=netDevs.length,why:'Console is needed for zero-touch failures, password recovery and staged upgrades.'},
  ]},
  {id:'fabric',n:9,title:'Fabric configured',goal:'Follow the planner build guide device by device until every link carries traffic.',checks:[
   {id:'links',label:`${links.filter(l=>linkDetail(board,l).up).length} of ${links.length} inter-rack links up`,ok:links.length>0&&links.every(l=>linkDetail(board,l).up),why:'Dark links mean a polarity, optic or cleaning problem — fix before routing.',action:{id:'open-guide',label:'Open build guide'}},
   {id:'routing',label:'Routed switches have routes',ok:(()=>{const r=netDevs.filter(d=>d.net?.ipRouting);return r.length>0&&r.every(d=>routesFor(board,d.id).length>0);})(),why:'ECMP across every plane only works when each switch has learned the other racks\' prefixes.',detail:netDevs.length?`${buildGuide(board).length} build-guide steps (exact CLI per device)`:undefined,action:{id:'open-guide',label:'Open build guide'}},
  ]},
  {id:'ist',n:10,title:'Integrated systems test',goal:'Inject real failures with everything running and prove nothing drops.',checks:[
   tchk('ist-feed','Proves 2N/A-B: the whole hall rides through the loss of one side.'),
   tchk('ist-crah','Proves N+1 cooling holds the ASHRAE window with a unit out.'),
   ...(liquid?[tchk('ist-cdu','Proves CDU N+1 failover before GPUs are in production.')]:[]),
   tchk('ist-utility','Black-building test: UPS bridges and generators pick up without an IT outage.'),
   tchk('ist-uplink','Proves the fabric re-converges around a failed link (ECMP).'),
  ]},
  {id:'handover',n:11,title:'Handover',goal:'As-built, test records and design summary issued to operations.',checks:[
   tchk('handover','Operations inherit a documented, tested facility with known limits.',{action:{id:'export-summary',label:'Export summary'}}),
  ]},
 ];
 let blocked=false;const out:BringupStage[]=stages.map(s=>{const req=s.checks.filter(x=>!x.optional),done=req.filter(x=>x.ok).length,ok=done===req.length;
  const status:BringupStage['status']=blocked?'locked':ok?'done':'active';if(!ok)blocked=true;return {...s,status,done,total:req.length};});
 const all=out.reduce((a,s)=>a+s.total,0),dn=out.reduce((a,s)=>a+s.done,0);
 return {stages:out,done:dn,total:all,pct:all?Math.round(dn/all*100):0,next:out.find(s=>s.status==='active'),live:out.every(s=>s.status==='done')};
}

// ───────────────────────────── v38: commissioning levels L1–L5 (ASHRAE Guideline 0 / Uptime Institute)
export type CxLevel={level:1|2|3|4|5;title:string;what:string;done:boolean;/** checks / tests behind the level, with state */items:{label:string;ok:boolean}[];fix?:BringupFix};
/** L1 factory witness (documented sign-off) · L2 installation verification · L3 start-up · L4 functional tests ·
    L5 integrated systems test — derived from the bring-up stages so the guide and the Bring-up panel always agree. */
export function commissioning(board:Board,siteId:string):CxLevel[]{
 const br=bringup(board,siteId),m=readDc(dcSite(board,siteId)),st=(id:string)=>br.stages.find(s=>s.id===id),test=(id:string)=>br.stages.flatMap(s=>s.checks).find(c=>c.test?.id===id)?.test;
 const stageItems=(ids:string[])=>ids.map(id=>{const s=st(id);return {label:s?`Stage ${s.n} · ${s.title} (${s.done}/${s.total})`:id,ok:s?.status==='done'};});
 const testItems=(ids:string[])=>ids.flatMap(id=>{const t=test(id);return t?[{label:t.label,ok:Boolean(t.ran&&t.pass&&!t.stale)}]:[];});
 const witness=Boolean(m?.facility?.factoryWitness);
 const L:CxLevel[]=[
  {level:1,title:'L1 · Factory witness tests',what:'UPS, generator and switchgear tested at the factory with the owner present; reports filed.',done:witness,items:[{label:'Factory witness reports signed off (UPS · generator · switchgear)',ok:witness}],fix:witness?undefined:{id:'cx-witness',label:'Record the factory witness sign-off'}},
  {level:2,title:'L2 · Installation verification',what:'Set in place, labelled, torqued, bonded; pathways and cabling installed and certified.',done:false,items:stageItems(['racks','cabling','fibre'])},
  {level:3,title:'L3 · Start-up',what:'Each system started by the vendor: power chain energised, cooling running, devices and OOB up.',done:false,items:stageItems(['power','cooling','devices','oob'])},
  {level:4,title:'L4 · Functional performance tests',what:'Each system under its own failure modes: UPS on battery (load bank), cooling start / CRAH N+1, A/B feed failover, leak test.',done:false,items:testItems(['loadbank','cooling-start','leak','ist-feed','ist-crah'])},
  {level:5,title:'L5 · Integrated systems test',what:'"Pull the plug": utility loss with load banks — generator start, UPS ride-through, cooling restart, network failover together.',done:false,items:testItems(['ist-utility','ist-uplink','ist-cdu'])},
 ];
 for(const l of L)if(l.level>1)l.done=l.items.length>0&&l.items.every(i=>i.ok);
 return L;
}
