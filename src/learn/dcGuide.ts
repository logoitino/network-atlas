/* v38 data-center build guide (spec: /tmp/atlas/specs38/DC-GUIDE.md): site selection → spaces → structure → power →
   cooling → fire → security → network → install → bring-up → commissioning L1–L5 → handover, in a simple (~20 steps)
   and an expert (~70 steps) mode. Pure: it reads and writes the DC model through src/dc/* (one implementation of every
   rule — spaces, cross-connects, commissioning and the design package are the DC agent's), and adds the six expert
   checks below (ceiling height, point floor load, EPO, humidity/dew point, UPS ride-through vs generator start, anchors). */
import type {Board} from '../board.ts';
import {readDc,dcSite,calc,resizePlant,setRedundancy,setHallCooling,withDc,TRAY_HEIGHT_M,type DcModel,type DcIssue} from '../dc/model.ts';
import {facilityOf,setFacility,applyTier,facilityIssues,tierStatus} from '../dc/facility.ts';
import {bringup,applyBringupFix,runBringupTest,commissioning} from '../dc/bringup.ts';
import {siteSpaces,SPACE_ROLES,crossConnects,addCrossConnect,type SpaceRole} from '../dc/structured.ts';
import {designPackage} from '../dc/package.ts';
import {allIssues} from '../dc/review.ts';
import {ASHRAE,UPS_UNITS} from '../dc/catalog.ts';
import {sp} from '../dc/setpoints.ts';
import {cabinetOf as rackCabinet} from './procedures.ts';
import type {GuideStep,HowTo,GuideMode} from './howto.ts';

// ------------------------------------------------------------------------------------------------ space names
export type SpaceName={tia:SpaceRole['tia']|'EDA';title:string;/** Enterprise/local name: MDF-1, IDF-A, Row B */local:string;/** TIA-606 floor space (hall + row) */fs:string;label:string};
const siteOfRack=(b:Board,rackId:string)=>b.sites?.find(s=>{const m=readDc(s);return m?.halls.some(h=>h.rows.some(r=>r.racks.some(x=>x.rackId===rackId)));});
/** TIA-942-B role and local name of a rack: "MDA (MDF-1)", "HDA (IDF-B)", "EDA (Row C)". Board racks outside a DC site use
    their rack name (MDF / IDF in campus builds). */
export function spaceName(b:Board,rackId:string):SpaceName|undefined{
 const r=b.racks.find(x=>x.id===rackId);if(!r)return;const {fs}=rackCabinet(b,rackId);
 const site=siteOfRack(b,rackId);
 if(site){const sp0=siteSpaces(b,site.id).racks.find(x=>x.rackId===rackId);if(sp0){const tia=sp0.kind==='ER'?'ER':sp0.kind;const local=tia==='MDA'?'MDF-1':tia==='HDA'?`IDF-${sp0.row}`:tia==='ZDA'?`ZONE-${sp0.row}`:tia==='ER'?'ER-1':`Row ${sp0.row}`;
  const title=(SPACE_ROLES as Record<string,{title:string}>)[tia]?.title??tia;return {tia:tia as SpaceName['tia'],title,local,fs,label:`${tia} (${local})`};}}
 /* (local names are the enterprise names: MDA → MDF-1, HDA → IDF-<row>) */
 const n=r.name.split(' · ')[0];
 if(/\bMDF\b|core/i.test(r.name))return {tia:'MDA',title:SPACE_ROLES.MDA.title,local:n,fs,label:`MDA (${n})`};
 if(/\bIDF|\bTR\b|closet/i.test(r.name))return {tia:'TR',title:SPACE_ROLES.TR.title,local:n,fs,label:`TR (${n})`};
 return {tia:'EDA',title:SPACE_ROLES.EDA.title,local:n,fs,label:`EDA (${n})`};
}

// ------------------------------------------------------------------------------------------------ expert checks
/** Magnus dew point (°C) from dry bulb and relative humidity. */
export function dewPointC(tC:number,rhPct:number):number{const a=17.62,b=243.12,g=Math.log(Math.max(1,rhPct)/100)+a*tC/(b+tC);return Math.round(b*g/(a-g)*10)/10;}
export const MIN_CEILING_M=3.0,TRAY_CLEAR_M=0.3,DEFAULT_TILE_KG=454,DEFAULT_GEN_START_S=10;
/** The six v38 expert checks as DC issues (same shape as facilityIssues, so the Design/Review panels can list them too). */
export function expertIssues(b:Board,siteId:string):DcIssue[]{
 const site=dcSite(b,siteId),m=readDc(site);if(!site||!m)return [];const f=facilityOf(site,m),out:DcIssue[]=[];let c;try{c=calc(b,siteId);}catch{c=undefined;}
 // 1 ceiling height (TIA-942-B ≥ 3 m clear; trays need working clearance above)
 for(const h of m.halls){const need=Math.max(MIN_CEILING_M,TRAY_HEIGHT_M+TRAY_CLEAR_M);if(h.ceilingM<need)out.push({id:`x-ceiling-${h.id}`,severity:h.ceilingM<MIN_CEILING_M?'error':'warn',category:'structure',title:`${h.name}: ceiling ${h.ceilingM} m < ${need} m`,detail:`TIA-942-B asks for at least ${MIN_CEILING_M} m clear; overhead trays at ${TRAY_HEIGHT_M} m need ${TRAY_CLEAR_M} m above them to pull cable.`});}
 // 2 point (caster) load on raised-floor panels
 const tile=f.tileRatingKg??DEFAULT_TILE_KG;
 for(const r of c?.racks??[]){const h=m.halls.find(x=>x.id===r.hallId);if(!h?.raisedFloorMm)continue;const perCaster=Math.round(r.weightKg/4);
  if(perCaster>tile)out.push({id:`x-point-${r.slotId}`,severity:'error',category:'structure',title:`${r.label}: ${perCaster} kg per caster > panel rating ${tile} kg`,detail:'Raised-floor panels have a concentrated-load rating (CISCA). Use heavier panels, spreader plates, or put this rack on slab.',target:{slotId:r.slotId,...(r.rackId?{rackId:r.rackId}:{})}});}
 // 3 emergency power off
 if(!f.epo?.installed)out.push({id:'x-epo',severity:'warn',category:'security',title:'No emergency power off (EPO) decision recorded',detail:'NFPA 70 Art. 645 / NFPA 75: decide whether the computer room has an EPO; if installed it must be guarded against accidental press.'});
 else if(!f.epo.guarded)out.push({id:'x-epo-guard',severity:'warn',category:'security',title:'EPO button is not guarded',detail:'Fit a cover or a two-step action: accidental EPO presses are a classic outage cause.'});
 // 4 humidity / dew point (ASHRAE TC9.9 recommended)
 const sup=Number(m.halls[0]?.crah?.[0]?sp(m,m.halls[0].crah[0].id,'crah','supplyC'):22)||22,rh=f.humidity?.rhPct;
 if(rh===undefined)out.push({id:'x-humidity',severity:'info',category:'cooling',title:'No humidity target set',detail:`Set a relative-humidity target; ASHRAE recommends a dew point between ${ASHRAE.recommended.dewMinC} and ${ASHRAE.recommended.dewMaxC} °C and at most ${ASHRAE.recommended.rhMaxPct} % RH.`});
 else{const dew=dewPointC(sup,rh);if(dew<ASHRAE.recommended.dewMinC||dew>ASHRAE.recommended.dewMaxC||rh>ASHRAE.recommended.rhMaxPct)out.push({id:'x-dewpoint',severity:'warn',category:'cooling',title:`Dew point ${dew} °C at ${sup} °C / ${rh} % RH is outside ASHRAE's recommended range`,detail:`Recommended: dew point ${ASHRAE.recommended.dewMinC} to ${ASHRAE.recommended.dewMaxC} °C, RH ≤ ${ASHRAE.recommended.rhMaxPct} %. Too dry → static; too wet → condensation and corrosion.`});}
 // 5 UPS ride-through vs generator start-and-transfer
 const start=f.generatorStartS??DEFAULT_GEN_START_S,ups=UPS_UNITS.find(u=>u.key===m.electrical.ups.model),runS=Math.round((c?.ups.runtimeMin??ups?.runtimeMin??0)*60);
 if(runS&&runS<2*start)out.push({id:'x-ride',severity:'error',category:'power',title:`UPS ride-through ${runS} s < 2 × generator start (${start} s)`,detail:'The UPS must carry the load until the generators start and the transfer switch closes, with margin for a failed first start.'});
 else if(runS&&runS<300&&ups?.battery!=='flywheel')out.push({id:'x-ride-5min',severity:'warn',category:'power',title:`UPS runtime ${Math.round(runS/60*10)/10} min < 5 min`,detail:'Battery UPS designs usually keep ≥ 5 minutes at full load for a second generator start attempt or a controlled shutdown.'});
 // 6 cabinet anchors / seismic frames
 const zone=f.seismic?.zone??'0',severe=!['0','1'].includes(zone);
 if(!f.anchors)out.push({id:'x-anchors',severity:severe?'error':'info',category:'structure',title:`Cabinets not anchored${severe?` in seismic zone ${zone}`:''}`,detail:severe?'Anchor every cabinet to the slab (or seismic isolation frames) and brace overhead trays.':'Anchoring is still good practice for tall, heavy cabinets.'});
 return out;
}

// ------------------------------------------------------------------------------------------------ the guide
const DC='Data Center',fac=(b:Board,id:string)=>{const s=dcSite(b,id),m=readDc(s);return s&&m?facilityOf(s,m):undefined;};
const model=(b:Board,id:string):DcModel|undefined=>readDc(dcSite(b,id));
const ok=(v:boolean,yes:string,no:string)=>({ok:v,detail:v?yes:no});
const noIssue=(prefix:string|RegExp,label:string)=>(b:Board,id:string)=>{const list=[...expertIssues(b,id),...safeIssues(b,id)];const bad=list.filter(i=>typeof prefix==='string'?i.id.startsWith(prefix):prefix.test(i.id));return ok(!bad.length,`${label}: OK`,bad[0]?.title??label);};
function safeIssues(b:Board,id:string):DcIssue[]{try{return [...facilityIssues(b,id),...allIssues(b,id)];}catch{return [];}}
const stageDone=(stage:string)=>(b:Board,id:string)=>{const s=bringup(b,id).stages.find(x=>x.id===stage);return ok(s?.status==='done',`${s?.title}: done`,s?`${s.title}: ${s.done} of ${s.total} — ${s.checks.find(c=>!c.ok&&!c.optional)?.label??''}`:'stage missing');};
const fixStage=(stage:string)=>(b:Board,id:string)=>{let nb=b;for(let i=0;i<4;i++){const s=bringup(nb,id).stages.find(x=>x.id===stage);const c=s?.checks.find(x=>!x.ok&&!x.optional&&(x.fix||x.test));if(!c)break;
  if(c.fix&&!['open-guide','export-summary'].includes(c.fix.id))nb=applyBringupFix(nb,id,c.fix.id).board;else if(c.test)nb=runBringupTest(nb,id,c.test.id).board;else break;}return nb;};

type Def={id:string;phase:string;title:string;why:string;ui:string[];view:'floor'|'hall3d'|'bringup'|'monitor'|'design'|'facility';focus?:string;expert?:boolean;
 check?:(b:Board,siteId:string)=>{ok:boolean;detail:string};apply?:(b:Board,siteId:string)=>Board;realGear?:boolean};
const PHASES:[string,string][]=[['size','Requirements & site'],['spaces','Building spaces'],['structure','Structure'],['power','Power'],['cooling','Cooling'],['fire','Fire & life safety'],['security','Physical security'],['network','Network & cabling'],['install','Install sequence'],['bringup','Bring-up'],['cx','Commissioning L1–L5'],['handover','Documentation & handover']];
const DEFS:Def[]=[
 // ---- requirements & site
 {id:'tier',phase:'size',title:'Choose the availability target (Tier)',why:'Tier II–IV decides redundancy everywhere: N+1 or 2N power, cooling units, entrances and fuel.',ui:[`${DC} → Facility → Tier`],view:'facility',focus:'tier',
  check:(b,id)=>ok(Boolean(fac(b,id)?.tier),`Tier ${fac(b,id)?.tier}`,'Pick a Tier'),apply:(b,id)=>applyTier(b,id,(fac(b,id)?.tier??'III') as never)},
 {id:'tier-gaps',phase:'size',title:'Close the Tier gaps',why:'Every gap is a single point of failure the Tier rating does not allow.',ui:[`${DC} → Facility → Tier gaps`],view:'facility',expert:true,
  check:(b,id)=>{const s=dcSite(b,id),m=readDc(s);if(!s||!m)return ok(false,'','No DC site');const t=tierStatus(s,m);return ok(t.meets,`Meets Tier ${t.tier}`,`Tier ${t.tier}: ${t.power} power, needs ${t.requiredPower}`);},apply:(b,id)=>applyTier(b,id,(fac(b,id)?.tier??'III') as never)},
 {id:'growth',phase:'size',title:'Plan five-year growth',why:'Space and power you reserve now are far cheaper than a retrofit.',ui:[`${DC} → Facility → Growth %`],view:'facility',expert:true,
  check:(b,id)=>ok(fac(b,id)?.growthPct!==undefined,`${fac(b,id)?.growthPct} % growth reserved`,'Set a growth %'),apply:(b,id)=>setFacility(b,id,f=>{f.growthPct=f.growthPct??30;})},
 {id:'risks',phase:'size',title:'Review site risks (flood, seismic, utility, fiber routes, flight path, rail, hazmat)',why:'Site selection fixes risks you can never design out later.',ui:[`${DC} → Facility → Site risks`],view:'facility',expert:true,
  check:(b,id)=>{const r=fac(b,id)?.risks??{};const n=Object.keys(r).length,ex=Object.entries(r).filter(([,v])=>v==='exposed').map(([k])=>k);return ok(n>=7&&!ex.length,'All risks reviewed',n<7?`${n} of 7 risks reviewed`:`Exposed: ${ex.join(', ')}`);},
  apply:(b,id)=>setFacility(b,id,f=>{f.risks={flood:'clear',seismic:'mitigated',utility:'clear',fibre:'clear',flightpath:'clear',rail:'clear',hazmat:'clear',...(f.risks??{})};for(const k of Object.keys(f.risks!))if(f.risks![k as never]==='exposed')f.risks![k as never]='mitigated' as never;})},
 {id:'utility',phase:'size',title:'Bring two utility feeds from separate substations',why:'Tier III/IV designs prefer two medium-voltage feeds so a substation fault is not a site outage.',ui:[`${DC} → Facility → Utility feeds`],view:'facility',expert:true,
  check:(b,id)=>{const f=fac(b,id),t=f?.tier??'III',need=t==='III'||t==='IV'?2:1;return ok((f?.utilityFeeds??1)>=need,`${f?.utilityFeeds??1} utility feed(s)`,`Tier ${t}: ${need} feeds`);},apply:(b,id)=>setFacility(b,id,f=>{f.utilityFeeds=2;})},
 // ---- spaces
 {id:'spaces',phase:'spaces',title:'Lay out the spaces: entrance room (ER), meet-me room (MMR), MDA (MDF), data halls, electrical, mechanical, NOC, loading dock',why:'TIA-942-B names every space so cables, labels and access rules have a home.',ui:[`${DC} → Floor → Spaces`],view:'floor',focus:'space:MDA',
  check:(b,id)=>{const r=new Set(siteSpaces(b,id).zones.map(z=>z.role));const need:SpaceRole['tia'][]=['MMR','HALL','ELEC','MECH'];const miss=need.filter(x=>!r.has(x));return ok(!miss.length,`Spaces: ${[...r].join(', ')}`,`Missing: ${miss.map(x=>SPACE_ROLES[x].title).join(', ')}`);}},
 {id:'space-er-dock',phase:'spaces',title:'Add the entrance room and a loading dock / staging area',why:'Carriers terminate in the ER; unboxing in staging keeps cardboard and dust out of the white space.',ui:[`${DC} → Floor → Spaces → Add`],view:'floor',expert:true,
  check:(b,id)=>{const r=new Set(siteSpaces(b,id).zones.map(z=>z.role));return ok(r.has('ER')&&r.has('DOCK'),'ER and dock present',`Missing: ${[!r.has('ER')&&'entrance room',!r.has('DOCK')&&'loading dock'].filter(Boolean).join(', ')}`);}},
 {id:'mda-hda',phase:'spaces',title:'Place the MDA (MDF, core) and HDA (IDF, row distribution) racks',why:'The MDA — the MDF in enterprise terms — holds spines, border leaves and the main cross-connect; each HDA (an IDF) serves its row.',ui:[`${DC} → Floor → network row`],view:'floor',focus:'space:MDA',
  check:(b,id)=>{const r=siteSpaces(b,id).racks,names=[...new Set(r.filter(x=>x.kind==='MDA'||x.kind==='HDA').flatMap(x=>x.rackId?[spaceName(b,x.rackId)?.label]:[]).filter(Boolean))];return ok(r.some(x=>x.kind==='MDA'),names.join(', ')||`MDA (MDF) ${r.filter(x=>x.kind==='MDA').length}, HDA (IDF) ${r.filter(x=>x.kind==='HDA').length}`,'No MDA (MDF) position yet');}},
 {id:'entrances',phase:'spaces',title:'Two diverse fiber entrances (≥ 20 m apart, different carriers)',why:'One backhoe should not cut both carriers.',ui:[`${DC} → Facility → Entrances`],view:'facility',expert:true,check:(b,id)=>noIssue(/^ent-|entrance/,'Entrances')(b,id),apply:(b,id)=>fixBringupId(b,id,'add-entrance')},
 // ---- structure
 {id:'floor',phase:'structure',title:'Choose raised floor or slab, and the floor rating (kg/m²)',why:'Heavy AI racks (1–1.5 t) usually need slab; raised floors suit ≤ 8 kW/rack underfloor air.',ui:[`${DC} → Design → Hall → Floor`],view:'design',
  check:(b,id)=>{const r=noIssue(/floor/,'Floor loading')(b,id);return r;}},
 {id:'point-load',phase:'structure',title:'Check caster (point) loads on raised-floor panels',why:'A panel can carry the room load yet fail under one caster.',ui:[`${DC} → Facility → Tile rating`],view:'facility',expert:true,check:noIssue('x-point','Point loads'),apply:(b,id)=>setFacility(b,id,f=>{f.tileRatingKg=Math.max(f.tileRatingKg??DEFAULT_TILE_KG,680);})},
 {id:'ceiling',phase:'structure',title:'Check ceiling height (≥ 3 m clear, room above trays)',why:'Trays, containment roofs and sprinklers all need vertical space.',ui:[`${DC} → Design → Hall → Ceiling`],view:'design',expert:true,check:noIssue('x-ceiling','Ceiling height'),
  apply:(b,id)=>withDc(b,id,m=>{for(const h of m.halls)h.ceilingM=Math.max(h.ceilingM,MIN_CEILING_M,Math.round((TRAY_HEIGHT_M+TRAY_CLEAR_M)*100)/100);})},
 {id:'anchors',phase:'structure',title:'Anchor cabinets and brace trays (seismic zone)',why:'Unanchored cabinets topple in an earthquake and pull cables with them.',ui:[`${DC} → Facility → Seismic / anchors`],view:'facility',check:noIssue('x-anchors','Anchors'),apply:(b,id)=>setFacility(b,id,f=>{f.anchors=true;f.seismic={...f.seismic,bracing:true};})},
 {id:'ground',phase:'structure',title:'Ground and bond: TMGB → TGB/SBB per hall → every rack',why:'TIA-607-C bonding protects people and equipment from fault currents and noise.',ui:[`${DC} → Facility → Grounding`],view:'facility',check:noIssue(/tmgb|tgb|bond|ground/i,'Grounding'),apply:(b,id)=>setFacility(b,id,f=>{f.grounding.rackBonding=true;if(!f.grounding.tmgb)f.grounding.tmgb={x:1,y:1};const m=model(b,id);for(const h of m?.halls??[])if(!f.grounding.tgbs.some(t=>t.hallId===h.id))f.grounding.tgbs.push({hallId:h.id,x:h.x+1,y:h.y+1});})},
 // ---- power
 {id:'redundancy',phase:'power',title:'Pick the power topology (N+1 / 2N) and size the UPS and generators',why:'The UPS bridges to the generators; 2N gives two independent paths for concurrent maintenance.',ui:[`${DC} → Design → Power`],view:'design',
  check:(b,id)=>noIssue(/ups|generator|power-cap|topology|tier-power/i,'Power plant')(b,id),apply:(b,id)=>resizePlant(setRedundancy(b,id,(fac(b,id)?.tier==='IV'?'2N':'N+1') as never),id)},
 {id:'ride',phase:'power',title:'UPS ride-through covers generator start and transfer',why:'The load must survive until the generator is on line — with margin for a failed first start.',ui:[`${DC} → Facility → Generator start time`],view:'facility',expert:true,check:noIssue('x-ride','UPS ride-through'),apply:(b,id)=>resizePlant(setFacility(b,id,f=>{f.generatorStartS=f.generatorStartS??10;}),id)},
 {id:'fuel',phase:'power',title:'On-site fuel for the Tier (12/24/48/96 h)',why:'Generators are only as good as their fuel.',ui:[`${DC} → Facility → Fuel`],view:'facility',expert:true,check:noIssue(/fuel/,'Fuel'),apply:(b,id)=>resizePlant(b,id)},
 {id:'ab',phase:'power',title:'Feed every rack from A and B (rack PDUs, PSU 1 → A, PSU 2 → B)',why:'A dual-corded device survives a whole feed failing only if its cords go to different feeds.',ui:[`${DC} → Bring-up → Network devices racked & powered`],view:'bringup',focus:'devices',check:stageDone('devices'),apply:fixStage('devices')},
 // ---- cooling
 {id:'cooling-type',phase:'cooling',title:'Choose the cooling strategy for the rack density',why:'Raised-floor CRAH to ~8 kW/rack, containment on slab to ~15, RDHx to ~40, direct liquid to 135 kW.',ui:[`${DC} → Design → Hall → Cooling`],view:'design',
  check:(b,id)=>noIssue(/cooling-density|over-density|cooling-type/i,'Cooling strategy')(b,id),apply:(b,id)=>{const m=model(b,id);let nb=b;for(const h of m?.halls??[])nb=setHallCooling(nb,id,h.id,h.coolingType);return resizePlant(nb,id);}},
 {id:'crah',phase:'cooling',title:'Cooling units N+1 (or 2N for Tier IV)',why:'Losing one CRAH or CDU must not overheat the room.',ui:[`${DC} → Design → Cooling units`],view:'design',expert:true,check:noIssue(/crah|cooling-cap|tier-cool/i,'Cooling units'),apply:(b,id)=>resizePlant(b,id)},
 {id:'contain',phase:'cooling',title:'Contain the hot (or cold) aisle and fit blanking panels',why:'Containment stops hot exhaust mixing with supply air — the cheapest PUE gain.',ui:[`${DC} → Design → Containment`],view:'hall3d',check:(b,id)=>{const m=model(b,id);const none=m?.halls.filter(h=>h.containment==='none')??[];return ok(!none.length,'Aisles contained',`${none.map(h=>h.name).join(', ')}: no containment`);},
  apply:(b,id)=>withDc(b,id,m=>{for(const h of m.halls)if(h.containment==='none')h.containment='hot';})},
 {id:'humidity',phase:'cooling',title:'Set the humidity target (dew point −9 to 15 °C)',why:'ASHRAE TC9.9: too dry → static discharge, too wet → condensation.',ui:[`${DC} → Facility → Humidity`],view:'facility',expert:true,check:noIssue(/^x-(humidity|dewpoint)/,'Humidity'),apply:(b,id)=>setFacility(b,id,f=>{f.humidity={rhPct:45};})},
 {id:'leak',phase:'cooling',title:'Leak detection under liquid-cooled racks and CDUs',why:'Liquid cooling needs a sensing cable before the first fill.',ui:[`${DC} → Facility → Leak detection`],view:'facility',expert:true,check:(b,id)=>ok(Boolean(fac(b,id)?.leakDetection),'Leak detection installed','Install leak detection'),apply:(b,id)=>setFacility(b,id,f=>{f.leakDetection=true;})},
 {id:'pue',phase:'cooling',title:'Check the design PUE against the target',why:'PUE = facility power ÷ IT power; economisers and containment bring it down.',ui:[`${DC} → Monitor → PUE`],view:'monitor',expert:true,check:(b,id)=>{let c;try{c=calc(b,id);}catch{c=undefined;}return ok(Boolean(c&&c.pue<=1.6),`Design PUE ${c?.pue}`,`Design PUE ${c?.pue??'?'} > 1.6`);}},
 // ---- fire
 {id:'fire',phase:'fire',title:'Pre-action sprinklers or clean agent, plus VESDA early detection',why:'NFPA 75/76: never wet pipe over IT; aspirating detection catches overheating before flames.',ui:[`${DC} → Facility → Fire`],view:'facility',check:noIssue(/wet|vesda|fire/i,'Fire protection'),apply:(b,id)=>setFacility(b,id,f=>{f.fire={...f.fire,system:'pre-action' as never,vesda:true};})},
 {id:'epo',phase:'fire',title:'Decide the emergency power off (EPO) and guard it',why:'NFPA 70 Art. 645: an EPO must exist where the code requires it — and must not be pressed by accident.',ui:[`${DC} → Facility → EPO`],view:'facility',expert:true,check:noIssue('x-epo','EPO'),apply:(b,id)=>setFacility(b,id,f=>{f.epo={installed:true,covers:'room',guarded:true};})},
 // ---- security
 {id:'security',phase:'security',title:'Mantrap at the hall entrance, badge + PIN or biometric on cages, CCTV',why:'Layered access: building → hall → cage → rack.',ui:[`${DC} → Facility → Security`],view:'facility',check:noIssue(/mantrap|cage|badge|cctv/i,'Security'),apply:(b,id)=>setFacility(b,id,f=>{f.security={...f.security,mantrap:true,cageAccess:'badge+biometric',cctv:true};})},
 // ---- network
 {id:'fabric',phase:'network',title:'Place the network fabric (spines in the MDA/MDF, leaves top-of-rack)',why:'Leaf–spine gives every server the same number of hops and ECMP across spines.',ui:[`${DC} → Bring-up → Fabric configured`],view:'bringup',focus:'fabric',check:stageDone('fabric'),apply:fixStage('fabric'),expert:true},
 {id:'xc',phase:'network',title:'Order a cross-connect for each carrier (LOA → meet-me room port)',why:'A carrier cannot reach your cage until the colo patches its demarc to your MMR panel.',ui:[`${DC} → Floor → MMR → Cross-connects`],view:'floor',focus:'space:MMR',expert:true,
  check:(b,id)=>{const m=model(b,id);const x=m?crossConnects(m):[];const miss=x.filter(c=>!c.records.length).map(c=>c.carrier);return ok(x.length>0&&!miss.length,`${x.reduce((n,c)=>n+c.records.length,0)} cross-connect record(s)`,miss.length?`No cross-connect for ${miss.join(', ')}`:'No carriers');},
  apply:(b,id)=>{const m=model(b,id);let nb=b;for(const c of m?crossConnects(m):[])if(!c.records.length)nb=addCrossConnect(nb,id,c.carrier,{loa:`LOA-${c.carrier.replace(/\W+/g,'').toUpperCase()}-0001`});return nb;}},
 {id:'oob',phase:'network',title:'Out-of-band: a console server and OOB switch per row',why:'When the fabric is down, OOB is the only way in.',ui:[`${DC} → Bring-up → OOB / console up`],view:'bringup',focus:'oob',check:stageDone('oob'),apply:fixStage('oob')},
 {id:'cabling',phase:'network',title:'Structured cabling: MPO trunks MDA (MDF) ↔ HDA (IDF) and rows, cassettes, polarity, labels',why:'Permanent trunks and short patch cords keep moves simple and the airflow clear.',ui:[`${DC} → Bring-up → Structured cabling installed`],view:'bringup',focus:'cabling',check:stageDone('cabling'),apply:fixStage('cabling')},
 // ---- install sequence
 {id:'racks',phase:'install',title:'Roll in, level, bond and anchor the cabinets',why:'Cabinets go in before trays and whips so everything lines up to them.',ui:[`${DC} → Bring-up → Racks set & bonded`],view:'bringup',focus:'racks',check:stageDone('racks'),apply:fixStage('racks')},
 {id:'fiber',phase:'install',title:'Inspect, clean and certify every fiber',why:'A dirty connector is the most common cause of a dark link.',ui:[`${DC} → Bring-up → Fiber inspected & certified`],view:'bringup',focus:'fibre',check:stageDone('fibre'),apply:fixStage('fibre')},
 // ---- bring-up (simple: one step per stage)
 {id:'bu-site',phase:'bringup',title:'Bring-up 1 · Site & Tier',why:'The design must meet its Tier before energising anything.',ui:[`${DC} → Bring-up`],view:'bringup',focus:'site',check:stageDone('site'),apply:fixStage('site')},
 {id:'bu-power',phase:'bringup',title:'Bring-up 2 · Energize the power chain',why:'Utility → switchgear → UPS → PDUs, tested at each step.',ui:[`${DC} → Bring-up`],view:'bringup',focus:'power',check:stageDone('power'),apply:fixStage('power')},
 {id:'bu-cooling',phase:'bringup',title:'Bring-up 3 · Commission cooling',why:'Cooling runs before IT load arrives.',ui:[`${DC} → Bring-up`],view:'bringup',focus:'cooling',check:stageDone('cooling'),apply:fixStage('cooling')},
 {id:'bu-ist',phase:'bringup',title:'Bring-up 10 · Integrated systems test',why:'Pull the plug: everything must fail over together.',ui:[`${DC} → Bring-up → Integrated systems test`],view:'bringup',focus:'ist',check:stageDone('ist'),apply:fixStage('ist')},
 // ---- commissioning
 {id:'cx-l1',phase:'cx',title:'L1 · Factory witness tests signed off',why:'UPS, generators and switchgear are tested at the factory before shipping.',ui:[`${DC} → Bring-up → Commissioning`],view:'bringup',expert:true,check:(b,id)=>ok(Boolean(commissioning(b,id)[0]?.done),'L1 signed off','Record the factory witness sign-off'),apply:(b,id)=>fixBringupId(b,id,'cx-witness')},
 {id:'cx-all',phase:'cx',title:'Commissioning L1–L5 complete',why:'L2 installation, L3 start-up, L4 functional and L5 integrated tests prove the design works as built.',ui:[`${DC} → Bring-up → Commissioning`],view:'bringup',
  check:(b,id)=>{const L=commissioning(b,id);const nd=L.filter(l=>!l.done);return ok(!nd.length,'L1–L5 complete',`Open: ${nd.map(l=>l.title.split(' · ')[0]).join(', ')}`);},apply:(b,id)=>{let nb=fixBringupId(b,id,'cx-witness');for(const s of ['site','power','cooling','racks','cabling','fibre','devices','oob','fabric','ist'])nb=fixStage(s)(nb,id);return nb;}},
 // ---- handover
 {id:'bu-handover',phase:'handover',title:'Handover: sign off the bring-up',why:'Operations takes ownership only of a fully tested site.',ui:[`${DC} → Bring-up → Handover`],view:'bringup',focus:'handover',check:stageDone('handover'),apply:fixStage('handover')},
 {id:'package',phase:'handover',title:'Export the design package (summary, pull list, cable schedule, one-lines, BOM, labels)',why:'The as-built record is what the next engineer works from.',ui:[`${DC} → Design → Export design package`],view:'design',check:(b,id)=>{const p=designPackage(b,id);return ok(Boolean(p&&Object.keys(p.files).length),`${Object.keys(p?.files??{}).length} files ready`,'Nothing to export yet');}},
];
function fixBringupId(b:Board,id:string,fix:string):Board{try{return applyBringupFix(b,id,fix).board;}catch{return b;}}
/** Every bring-up check not already covered by a stage step, for expert mode. */
function expertBringupSteps(b:Board,siteId:string):GuideStep[]{
 const out:GuideStep[]=[];for(const st of bringup(b,siteId).stages)for(const c of st.checks){
  out.push({id:`dc:bu-${st.id}-${c.id}`,phase:'bringup',title:`${st.n} · ${c.label}`,why:c.why,source:'bringup',expertOnly:true,do:{ui:[`${DC} → Bring-up → ${st.title}`]},target:{kind:'dc',siteId,view:'bringup',focus:c.id},
   check:(nb:Board)=>{const x=bringup(nb,siteId).stages.flatMap(s=>s.checks).find(y=>y.id===c.id&&y.label===c.label);return x?{ok:x.ok,detail:x.detail??(x.ok?'OK':x.why)}:{ok:true,detail:'No longer applies'};},
   ...(c.fix&&!['open-guide','export-summary'].includes(c.fix.id)?{apply:(nb:Board)=>fixBringupId(nb,siteId,c.fix!.id)}:c.test?{apply:(nb:Board)=>runBringupTest(nb,siteId,c.test!.id).board}:{}),...(c.optional?{extra:true}:{})});}
 return out;
}
/** The data-center build guide for a DC site. Simple mode shows ~20 steps (expert-only steps hidden but still listed);
    expert mode adds every Tier, structural, power, cooling and bring-up check (~70). */
export function dcHowTo(b:Board,siteId:string,mode:GuideMode='simple'):HowTo{
 const steps:GuideStep[]=DEFS.map(d=>({id:`dc:${d.id}`,phase:d.phase,title:d.title,why:d.why,source:'dc' as const,do:{ui:d.ui},target:{kind:'dc' as const,siteId,view:d.view,...(d.focus?{focus:d.focus}:{})},
  ...(d.check?{check:(nb:Board)=>{try{return d.check!(nb,siteId);}catch(e){return {ok:false,detail:(e as Error).message};}}}:{}),...(d.apply?{apply:(nb:Board)=>d.apply!(nb,siteId)}:{}),...(d.expert?{expertOnly:true}:{}),...(d.realGear?{realGear:true}:{})}));
 const extra=expertBringupSteps(b,siteId);const at=steps.findIndex(s=>s.phase==='cx');steps.splice(at<0?steps.length:at,0,...extra);
 return {id:`dc-build-${siteId}`,title:'Build a data center',scenario:'dc-build',level:mode==='expert'?'expert':'intermediate',mode,summary:'From site selection to handover: spaces, structure, power, cooling, fire, security, network, bring-up, commissioning and the design package.',
  phases:PHASES.map(([id,title])=>({id,title})),steps};
}
