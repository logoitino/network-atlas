/* Project Studio (v46): plan, build and execute a network project — from a home to a data centre — on top of the
   planner.

     Requirements ──briefFromRequirements──▶ ProjectBrief ──planProject──▶ Project
                                                                           ├─ plan        (planNetwork: board, BOM, guide …)
                                                                           ├─ checks      designChecks: PoE, reach, rack U / power /
                                                                           │              weight / heat, UPS, cooling, oversubscription,
                                                                           │              IP sizing, Wi-Fi AP count, single points of failure
                                                                           ├─ materials   materialsList: cables by type and length, optics,
                                                                           │              racks, PDUs, UPS, panels, managers, labels, consumables
                                                                           ├─ build       buildPlan: phased tasks with checklists, dependencies,
                                                                           │              hours and owner roles
                                                                           └─ mops        mopsFor: one method of procedure per configured device
     projectPack(project) → the design package plus project.html, materials.csv, build-plan.csv, checks.csv, mops/*.txt

   Every number is computed from the planned board (the same data the rest of the lab uses), never typed in by hand.
   Prices are never invented: costs come from the BOM only when it carries them. */
import {areaText} from './units.ts';
import type {Board,Device} from '../board.ts';
import {deviceUnits} from '../board.ts';
import type {Plan,PlanRequest,NetworkTier} from './types.ts';
import type {ScenarioId} from './scenarios/index.ts';
import type {BuildStep} from './guide.ts';
import {planNetwork,defaultRequest} from './index.ts';
import {suggestionsFor} from './suggest.ts';
import {bom,cablingSchedule,ipPlan,type CableRow} from '../export/data.ts';
import {oversubscription,designPack,type ReportOpts} from '../export/index.ts';
import {csv} from '../export/files.ts';
import {capacityReport} from '../capacity.ts';
import {rackPower,rackThermal} from '../power.ts';
import {cableSpec,FIXED_LENGTHS} from '../cableSpec.ts';
import {PHYSICAL} from '../specs/physical.ts';
import {flavorOf} from '../cli/common.ts';
import {apCountFor,AP_RULE_WHY,apRuleWhy} from './wifi.ts';
import {commandsFor} from '../cli/intents.ts';
import type {CableType} from '../board.ts';

/* ═══════════════════════════════════════════════════════════════════════════════ 1. requirements → brief */

export type SiteType='home'|'small-office'|'branch'|'campus'|'data-center'|'ai-pod';
export type Requirements={
 name?:string;site:SiteType;
 /** people and wired devices on the site */users:number;devices?:number;
 apps:{voip?:boolean;video?:boolean;cameras?:number;wifiDensity?:'none'|'low'|'normal'|'high';guestWifi?:boolean};
 redundancy:'none'|'standard'|'high';
 /** % spare capacity to design in (ports, addresses, power) */growthPct?:number;
 budget?:'low'|'medium'|'high';vendor?:PlanRequest['vendor'];
 security?:'basic'|'standard'|'high';
 /** data-centre sizing (ignored elsewhere) */servers?:number;racks?:number;
 constraints?:{
  /** total power available to the network at the site, kW */powerKw?:number;
  /** cooling available, kW of heat removal */coolingKw?:number;
  /** rack units available per rack */rackUnits?:number;
  /** longest horizontal cable run the building needs, m */maxRunM?:number;
  /** UPS runtime the site needs on battery, minutes */upsMinutes?:number;
  /** floor area to cover with Wi-Fi, m² */floorAreaM2?:number;
  /** rack static load rating, kg */rackLoadKg?:number;
  /** plenum air-handling spaces on the cable path (needs CMP/OFNP jackets) */plenum?:boolean};
 internetMbps?:number;
};
export type ProjectBrief={name:string;site:SiteType;requirements:Requirements;request:PlanRequest;assumptions:string[]};

const TIER_OF:Record<SiteType,NetworkTier>={home:'home','small-office':'small-business',branch:'commercial',campus:'enterprise','data-center':'data-center','ai-pod':'data-center'};
const SCENARIO_OF:Partial<Record<SiteType,ScenarioId>>={'ai-pod':'ai-pod'};

/** Turn the wizard's answers into a brief: the PlanRequest the planner will build, and every assumption made on the way. */
export function briefFromRequirements(r:Requirements):ProjectBrief{
 const tier=TIER_OF[r.site],base=defaultRequest(tier),a:string[]=[];
 const growth=Math.max(20,r.growthPct??20);if((r.growthPct??0)<20)a.push('Growth headroom set to 20 % (the minimum the planner designs to).');
 const dc=r.site==='data-center'||r.site==='ai-pod';
 const wifi=!dc&&(r.apps.wifiDensity??'normal')!=='none';
 const redundancy:PlanRequest['redundancy']=r.redundancy==='standard'?'basic':r.redundancy;
 const req:PlanRequest={...base,users:Math.max(1,r.users),wiredDevices:r.devices??base.wiredDevices,wifi,voip:Boolean(r.apps.voip),cameras:r.apps.cameras??0,
  guestWifi:r.apps.guestWifi??base.guestWifi,redundancy,growthPct:growth,budget:r.budget??base.budget,...(r.vendor?{vendor:r.vendor}:{}),
  ...(r.internetMbps?{internetMbps:r.internetMbps}:{}),...(r.apps.wifiDensity&&r.apps.wifiDensity!=='none'?{wifiDensity:r.apps.wifiDensity}:{}),...(r.constraints?.floorAreaM2?{floorAreaM2:r.constraints.floorAreaM2}:{}),...(r.servers!==undefined?{servers:r.servers}:{}),...(r.racks?{racks:r.racks}:{}),
  ...(SCENARIO_OF[r.site]?{scenario:SCENARIO_OF[r.site]}:{})};
 if(r.site==='branch')a.push('A branch is planned as a small commercial site; for an SD-WAN branch with two providers, open the SD-WAN how-to.');
 if(r.apps.video)a.push('Video conferencing assumed at about 4 Mb/s per concurrent user; QoS marks it AF41.');
 if(!r.constraints?.upsMinutes&&r.redundancy!=='none')a.push('No UPS runtime given: sized for 10 minutes (long enough to ride through a short outage or shut down cleanly).');
 if(r.security==='high')a.push('High security: 802.1X on access ports, a management VRF and per-zone ACLs are expected in the configuration.');
 return {name:r.name??`${r.site} project`,site:r.site,requirements:r,request:req,assumptions:a};
}

/* ═══════════════════════════════════════════════════════════════════════════════ 2. design checks */

export type CheckStatus='pass'|'warn'|'fail';
export type DesignCheck={id:string;area:'power'|'poe'|'cabling'|'rack'|'cooling'|'network'|'addressing'|'wifi'|'resilience';
 title:string;status:CheckStatus;/** the number this check is about, with its unit */value:string;/** what it was compared against */limit:string;
 /** what to do when it is not a pass */fix?:string;device?:string;rack?:string};
const pct=(x:number,of:number)=>of>0?Math.round(100*x/of):0;
const grade=(used:number,cap:number,warnAt=0.8):CheckStatus=>cap<=0?'warn':used>cap?'fail':used>cap*warnAt?'warn':'pass';
const kgOf=(d:Device)=>PHYSICAL[String(d.modelKey??d.reference??'')]?.kg??0;
const isAp=(d:Device)=>d.kind==='ap';

/** Every planning factor as a pass / warn / fail with the number behind it and the fix. */
export function designChecks(b:Board,brief?:ProjectBrief,o:{plannedAps?:number}={}):DesignCheck[]{
 const out:DesignCheck[]=[],c=brief?.requirements.constraints??{};
 // PoE budget per switch
 for(const d of capacityReport(b).devices){if(!d.poe||d.poe.budgetW<=0&&d.poe.usedW<=0)continue;
  const s=grade(d.poe.usedW,d.poe.budgetW);
  out.push({id:`poe:${d.device}`,area:'poe',device:d.device,title:`${d.device}: PoE budget`,status:s,value:`${Math.round(d.poe.usedW)} W (${pct(d.poe.usedW,d.poe.budgetW)} %)`,limit:`${d.poe.budgetW} W`,
   ...(s!=='pass'?{fix:'Add the second power supply (it raises the PoE budget), move powered devices to another switch, or use a switch with a larger PoE budget.'}:{})});}
 // cable reach (and the building's own longest run)
 const sched=cablingSchedule(b);
 for(const r of sched){let max=0;try{max=cableSpec(r.typeKey as CableType).maxLengthM;}catch{continue;}if(!max)continue;
  const s=grade(r.length_m,max,0.9);if(s==='pass')continue;
  out.push({id:`reach:${r.id}`,area:'cabling',title:`${r.label||r.id}: ${r.type} run length`,status:s,value:`${r.length_m} m`,limit:`${max} m`,fix:s==='fail'?'Too long for this medium: use fibre (OM4 for ≤ 100 m at 100G, OS2 beyond) or move the equipment closer.':'Close to the limit: allow for patch cords at both ends.'});}
 if(c.maxRunM){const s:CheckStatus=c.maxRunM>100?'fail':c.maxRunM>90?'warn':'pass';
  out.push({id:'reach:building',area:'cabling',title:'Longest horizontal copper run in the building',status:s,value:`${c.maxRunM} m`,limit:'90 m permanent link (TIA-568: 100 m channel)',
   ...(s!=='pass'?{fix:'Add a telecom room nearer the far end, or run fibre to a remote switch there.'}:{})});}
 // racks: space, power, weight, heat
 let heatW=0,drawW=0;
 for(const rk of b.racks){const devs=b.devices.filter(d=>d.rack===rk.id);
  const used=devs.reduce((s,d)=>s+deviceUnits(d),0),cap=c.rackUnits??rk.units;
  out.push({id:`ru:${rk.id}`,area:'rack',rack:rk.name,title:`${rk.name}: rack space`,status:grade(used,cap,0.85),value:`${used} U`,limit:`${cap} U`,...(used>cap*0.85?{fix:'Leave room for growth and cable managers: add a rack or move equipment.'}:{})});
  try{const p=rackPower(b,rk.id),t=rackThermal(b,rk.id);drawW+=p.drawW;heatW+=t.heatW;
   out.push({id:`power:${rk.id}`,area:'power',rack:rk.name,title:`${rk.name}: power draw`,status:p.overloaded?'fail':grade(p.drawW,p.usableW),value:`${Math.round(p.drawW)} W`,limit:`${Math.round(p.usableW)} W usable (${p.feeds})`,
    ...(p.overloaded||p.drawW>p.usableW*0.8?{fix:'Higher-rated PDUs, a second circuit pair, or spread the load across racks.'}:{})});
   out.push({id:`heat:${rk.id}`,area:'cooling',rack:rk.name,title:`${rk.name}: heat`,status:t.warnings.length?'warn':'pass',value:`${Math.round(t.heatBtu)} BTU/h (${(t.heatW/1000).toFixed(2)} kW)`,limit:`inlet ${t.inletC} °C, exhaust ${t.exhaustC} °C`,
    ...(t.warnings.length?{fix:t.warnings[0]}:{})});}catch{/* rack without power model */}
  const kg=devs.reduce((s,d)=>s+kgOf(d),0),load=c.rackLoadKg??1000;
  if(kg>0)out.push({id:`weight:${rk.id}`,area:'rack',rack:rk.name,title:`${rk.name}: equipment weight`,status:grade(kg,load),value:`${Math.round(kg)} kg`,limit:`${load} kg static rating`,
   ...(kg>load*0.8?{fix:'Heavy equipment at the bottom, a higher-rated rack, or split across racks.'}:{})});}
 if(c.powerKw)out.push({id:'power:site',area:'power',title:'Site power for the network',status:grade(drawW/1000,c.powerKw),value:`${(drawW/1000).toFixed(2)} kW`,limit:`${c.powerKw} kW available`,...(drawW/1000>c.powerKw*0.8?{fix:'Ask facilities for another circuit, or reduce the design.'}:{})});
 if(c.coolingKw)out.push({id:'cooling:site',area:'cooling',title:'Cooling for the network',status:grade(heatW/1000,c.coolingKw),value:`${(heatW/1000).toFixed(2)} kW (${Math.round(heatW*3.412)} BTU/h)`,limit:`${c.coolingKw} kW of cooling`,...(heatW/1000>c.coolingKw*0.8?{fix:'More cooling (an in-row unit or a split system) or fewer devices in the room.'}:{})});
 // UPS runtime sizing
 const ups=upsSizing(drawW,c.upsMinutes??10);
 if(drawW>0&&(c.upsMinutes||brief?.requirements.redundancy!=='none'))out.push({id:'ups',area:'power',title:'UPS sizing',status:brief&&brief.requirements.redundancy!=='none'&&!c.upsMinutes?'warn':'pass',value:`${ups.kva} kVA, ${ups.batteryWh} Wh battery`,limit:`${Math.round(drawW)} W load for ${ups.minutes} min at ≤ 80 % rating`,
  ...(brief&&brief.requirements.redundancy!=='none'&&!c.upsMinutes?{fix:'Agree the runtime the business needs (ride-through or clean shutdown); 10 minutes is assumed.'}:{})});
 // oversubscription
 const os=oversubscription(b)[0];
 if(os){const dc=brief?.site==='data-center'||brief?.site==='ai-pod',lim=dc?3:20;
  out.push({id:'oversub',area:'network',device:os.device,title:`Worst oversubscription (${os.device})`,status:os.ratio>lim*1.5?'fail':os.ratio>lim?'warn':'pass',value:`${os.ratio.toFixed(1)} : 1`,limit:`${lim} : 1 ${dc?'(data centre leaf)':'(campus access)'}`,
   ...(os.ratio>lim?{fix:'Add uplinks (or faster ones) on that switch.'}:{})});}
 // IP plan sizing with growth
 const g=1+(brief?.request.growthPct??20)/100;
 // only subnets that hold hosts grow: loopbacks (/32) and point-to-point links (/30, /31) are sized exactly on purpose
 for(const r of ipPlan(b)){const len=Number(r.subnet.split('/')[1]??32);if(!r.hosts||len>=30||/loopback|point-to-point/i.test(r.name??''))continue;const need=Math.ceil(r.used.length*g),s=grade(need,r.hosts,0.9);
  if(s!=='pass'||r.vlan!==undefined)out.push({id:`ip:${r.subnet}`,area:'addressing',title:`${r.name??r.subnet}: address space`,status:s,value:`${r.used.length} used → ${need} with growth`,limit:`${r.hosts} usable in ${r.subnet}`,
   ...(s!=='pass'?{fix:'Use a larger prefix (one bit shorter doubles it) before the subnet fills.'}:{})});}
 // Wi-Fi AP count estimate
 const dens=brief?.requirements.apps.wifiDensity??'normal';
 if(dens!=='none'&&(brief?brief.request.wifi:b.devices.some(isAp))){
  const area=brief?.requirements.constraints?.floorAreaM2,e=apCountFor(brief?.requirements.users??0,{density:dens,floorAreaM2:area});
  // the BOM count is what gets ordered: a large campus draws representative APs on the map, the BOM has them all
  const have=o.plannedAps??b.devices.filter(isAp).length,need=e.aps;
  out.push({id:'wifi:aps',area:'wifi',title:'Wi-Fi access points',status:have>=need?'pass':have>=Math.ceil(need*0.8)?'warn':'fail',value:`${have} planned`,limit:`${need} needed (${e.clients} clients at ${e.perAp}/AP${area?`, ${areaText(area)} at ${areaText(e.m2PerAp)}/AP`:''})`,
   ...(have<need?{fix:`Add ${need-have} AP(s). The count is ${apRuleWhy()}.`}:{})});}
 // single points of failure
 for(const s of suggestionsFor(b,{tier:brief?.request.tier}).filter(x=>/single|spof|only/i.test(x.id+' '+x.title))){
  // a branch site is planned around one router, so a second switch uplink would land on the same box: it is a known
  // limit of the branch design (worth a warning), not a failure of the redundancy the brief asked for
  const branch=/^BR\d+-/.test(s.title);
  out.push({id:`spof:${s.id}`,area:'resilience',title:s.title,status:brief?.requirements.redundancy==='high'&&!branch?'fail':'warn',value:'single point of failure',
   limit:brief?.requirements.redundancy==='none'?'accepted (no redundancy asked)':branch?'branch sites have one router (the SD-WAN branch how-to shows a dual-router branch)':'redundancy requested',fix:s.detail});}
 return out;
}
export function upsSizing(loadW:number,minutes:number):{kva:number;batteryWh:number;minutes:number}{
 // 0.9 power factor, sized so the load is ≤ 80 % of the rating; battery at 90 % inverter efficiency
 const kva=Math.max(1,Math.ceil(loadW/0.9/0.8/100)/10);
 return {kva,batteryWh:Math.ceil(loadW*minutes/60/0.9),minutes};
}

/* ═══════════════════════════════════════════════════════════════════════════════ 3. materials */

export type MaterialLine={category:'Cabling'|'Optics'|'Racks & power'|'Panels & management'|'Labels & consumables';item:string;spec:string;qty:number;unit:'ea'|'m'|'pack';spare:number;total:number;note?:string};
const SPARE={cable:0.1,optic:0.05,consumable:0.2};
const ceilTo=(x:number,fixed?:number[])=>fixed?.find(f=>f>=x)??Math.ceil(x);

/** Everything to order, with quantities and a spare allowance. */
export function materialsList(b:Board,brief?:ProjectBrief):MaterialLine[]{
 const out:MaterialLine[]=[],sched=cablingSchedule(b),B=bom(b),plenum=Boolean(brief?.requirements.constraints?.plenum);
 const add=(l:Omit<MaterialLine,'total'|'spare'>&{spareRate:number;minSpare?:number})=>{const spare=Math.max(l.minSpare??0,Math.ceil(l.qty*l.spareRate));const {spareRate:_s,minSpare:_m,...rest}=l;void _s;void _m;out.push({...rest,spare,total:l.qty+spare});};
 // cables by type and stock length
 const byType=new Map<string,CableRow[]>();for(const r of sched){const a=byType.get(r.typeKey)??[];a.push(r);byType.set(r.typeKey,a);}
 for(const [t,rows] of byType){let spec;try{spec=cableSpec(t as CableType);}catch{continue;}
  if(spec.family==='stack')continue;
  const jacket=plenum?(spec.family==='fiber'?'OFNP':'CMP'):spec.jacket.default;
  const fixed=FIXED_LENGTHS[t as CableType];const lens=new Map<number,number>();for(const r of rows){const L=ceilTo(r.length_m,fixed);lens.set(L,(lens.get(L)??0)+1);}
  for(const [L,n] of [...lens].sort((x,y)=>x[0]-y[0]))add({category:'Cabling',item:`${spec.label} ${L} m`,spec:`${spec.standard}; ${spec.connectors.map(c=>c.name).join(' ↔ ')}; jacket ${jacket}`,qty:n,unit:'ea',spareRate:SPARE.cable,minSpare:1});
 }
 // optics (from the BOM, which counts seated optics)
 for(const r of B.rows.filter(x=>x.category==='Optics'))add({category:'Optics',item:r.item,spec:r.model,qty:r.qty,unit:'ea',spareRate:SPARE.optic,minSpare:1,note:r.notes});
 // racks, PDUs (from the BOM) and the UPS
 for(const r of B.rows.filter(x=>x.category==='Racks & power'))add({category:'Racks & power',item:r.item,spec:r.model,qty:r.qty,unit:'ea',spareRate:0});
 let drawW=0;for(const rk of b.racks){try{drawW+=rackPower(b,rk.id).drawW;}catch{/* */}}
 if(drawW>0&&brief?.requirements.redundancy!=='none'){const u=upsSizing(drawW,brief?.requirements.constraints?.upsMinutes??10);
  add({category:'Racks & power',item:`UPS ${u.kva} kVA (online double-conversion)`,spec:`${u.batteryWh} Wh battery for ${u.minutes} min at ${Math.round(drawW)} W`,qty:1,unit:'ea',spareRate:0,note:'Size the final model with the vendor’s runtime calculator.'});}
 // patch panels and cable managers: one 24-port panel per 24 copper links that end on a host, per rack
 const copperHost=sched.filter(r=>/cat|ethernet/i.test(r.typeKey)&&[r.from,r.to].some(e=>!e.rack));
 const panels=Math.max(b.racks.length?1:0,Math.ceil(copperHost.length/24));
 if(panels)add({category:'Panels & management',item:'24-port Cat6A patch panel, 1U',spec:'keystone or punch-down; matches the horizontal cable',qty:panels,unit:'ea',spareRate:0});
 const switches=b.devices.filter(d=>d.rack&&(d.kind==='switch'||d.kind==='router'||d.kind==='firewall')).length;
 if(b.racks.length)add({category:'Panels & management',item:'Horizontal cable manager, 1U',spec:'D-ring or finger duct',qty:panels+switches,unit:'ea',spareRate:0});
 if(b.racks.length)add({category:'Panels & management',item:'Vertical cable manager pair',spec:'full height, 6 in',qty:b.racks.length,unit:'ea',spareRate:0});
 // labels and consumables
 const usedU=b.devices.reduce((s,d)=>s+(d.rack?deviceUnits(d):0),0);
 add({category:'Labels & consumables',item:'Cable labels (self-laminating, both ends)',spec:'TIA-606-C identifiers',qty:sched.length*2,unit:'ea',spareRate:SPARE.consumable});
 add({category:'Labels & consumables',item:'Device and port labels',spec:'one per device front and rear',qty:b.devices.length*2,unit:'ea',spareRate:SPARE.consumable});
 add({category:'Labels & consumables',item:'Hook-and-loop straps',spec:'never zip ties on data cable',qty:Math.ceil(sched.length/2),unit:'ea',spareRate:SPARE.consumable});
 if(usedU)add({category:'Labels & consumables',item:'Cage nuts and screws (M6)',spec:'4 per rack unit used',qty:usedU*4,unit:'ea',spareRate:SPARE.consumable});
 if(b.racks.length)add({category:'Labels & consumables',item:'Rack grounding kit',spec:'TIA-607 bonding conductor and lugs',qty:b.racks.length,unit:'ea',spareRate:0});
 return out;
}

/* ═══════════════════════════════════════════════════════════════════════════════ 4. build plan + MOPs */

export type BuildPhaseId='site-prep'|'rack-power'|'cabling'|'staging'|'config'|'test'|'cutover'|'handover';
export type Role='Project manager'|'Facilities / electrician'|'Cabling installer'|'Network engineer'|'Security engineer'|'Site lead';
export type BuildTask={id:string;phase:BuildPhaseId;title:string;role:Role;hours:number;dependsOn:string[];checklist:string[];device?:string};
export type BuildPlan={phases:{id:BuildPhaseId;title:string;hours:number;tasks:string[]}[];tasks:BuildTask[];totalHours:number;criticalPath:string[]};
const PHASES:{id:BuildPhaseId;title:string}[]=[{id:'site-prep',title:'Site preparation'},{id:'rack-power',title:'Racks and power'},{id:'cabling',title:'Cabling and labelling'},{id:'staging',title:'Device staging and firmware'},
 {id:'config',title:'Configuration'},{id:'test',title:'Test and certify'},{id:'cutover',title:'Cutover'},{id:'handover',title:'Handover'}];
const GUIDE_TO_PHASE:Partial<Record<BuildStep['phase'],BuildPhaseId>>={survey:'site-prep',receiving:'site-prep',rack:'rack-power',power:'rack-power',cable:'cabling',label:'cabling',inspect:'cabling',certify:'test',
 console:'staging',firmware:'staging',base:'config',l2:'config',l3:'config',services:'config',endpoints:'test',verify:'test',save:'handover'};
const r1=(x:number)=>Math.round(x*10)/10;

/** Phased tasks with checklists, dependencies, hours and owner roles, derived from the plan and its build guide. */
export function buildPlan(plan:Plan,brief?:ProjectBrief):BuildPlan{
 const b=plan.board,g=plan.buildGuide??[],sched=cablingSchedule(b),tasks:BuildTask[]=[];
 const net=b.devices.filter(d=>['switch','router','firewall'].includes(d.kind)),copper=sched.filter(r=>/cat|ethernet/i.test(r.typeKey)).length,fibre=sched.length-copper;
 const T=(t:BuildTask)=>{tasks.push({...t,hours:r1(t.hours)});return t.id;};
 const titles=(ph:BuildPhaseId)=>g.filter(s=>GUIDE_TO_PHASE[s.phase]===ph).map(s=>s.title);
 const survey=T({id:'survey',phase:'site-prep',title:'Site survey and readiness',role:'Site lead',hours:2+b.racks.length*0.5,dependsOn:[],
  checklist:['Floor space, clearances and access route for the racks confirmed','Circuits, breakers and receptacles match the PDUs (A and B feeds on separate circuits)','Cooling capacity confirmed against the design check','Cable paths and pathways (trays, ladders, conduit) walked',...(brief?.requirements.constraints?.plenum?['Plenum spaces identified: CMP / OFNP cable only']:[]),...titles('site-prep').slice(0,4)]});
 const receive=T({id:'receive',phase:'site-prep',title:'Receive and check the equipment',role:'Project manager',hours:1+b.devices.length*0.05,dependsOn:[survey],checklist:['Every BOM line received (model, quantity, serial numbers recorded)','Optics and cables counted against the materials list, spares included','Damaged or missing items raised with the supplier']});
 const racks=T({id:'racks',phase:'rack-power',title:'Install and bond the racks',role:'Facilities / electrician',hours:b.racks.length*1.5,dependsOn:[survey],checklist:['Racks levelled and anchored','Grounding kit bonded to the telecom ground bar (TIA-607)','Blanking panels on hand for every empty U']});
 const power=T({id:'power',phase:'rack-power',title:'Install PDUs and UPS, test the feeds',role:'Facilities / electrician',hours:b.racks.length*1+(brief?.requirements.redundancy!=='none'?2:0),dependsOn:[racks],checklist:['A and B PDUs on separate circuits, labelled','UPS installed, batteries charged, runtime tested under load','No device powered yet: measure the feeds first',...titles('rack-power').filter(t=>/power|PDU|feed/i.test(t)).slice(0,3)]});
 const mount=T({id:'mount',phase:'rack-power',title:'Mount the equipment',role:'Network engineer',hours:b.devices.filter(d=>d.rack).length*0.25,dependsOn:[racks,receive],checklist:['Heavy equipment low in the rack','Airflow direction matches the hot/cold aisle',`Every device at its planned U (rack elevations in the design pack)`]});
 const cable=T({id:'cable',phase:'cabling',title:'Run and terminate the cabling',role:'Cabling installer',hours:copper*0.15+fibre*0.25,dependsOn:[mount],checklist:[`${copper} copper and ${fibre} fibre/DAC runs per the cabling schedule`,'Bend radius respected; hook-and-loop, never zip ties','Fibre ends inspected and cleaned before every mate']});
 const label=T({id:'label',phase:'cabling',title:'Label cables, ports and devices',role:'Cabling installer',hours:sched.length*0.03+b.devices.length*0.05,dependsOn:[cable],checklist:['Both ends of every cable labelled with the schedule ID','Patch panel ports and device fronts labelled']});
 const certify=T({id:'certify',phase:'test',title:'Certify the cabling',role:'Cabling installer',hours:copper*0.05+fibre*0.1,dependsOn:[label],checklist:['Copper permanent links certified (TIA-568 Cat6A); results saved','Fibre loss tested against the budget (Tier 1); OTDR on long runs','Failures re-terminated and re-tested']});
 const stage=T({id:'stage',phase:'staging',title:'Stage devices: firmware, licences, base access',role:'Network engineer',hours:net.length*0.5,dependsOn:[receive],checklist:['Firmware at the approved release on every device','Licences activated (e.g. Network Advantage where the design needs it)','Console access tested; management address reachable',...titles('staging').slice(0,4)]});
 const cfgIds:string[]=[];
 for(const d of net){const steps=g.filter(s=>s.device===d.id&&GUIDE_TO_PHASE[s.phase]==='config');if(!steps.length)continue;
  const lines=steps.reduce((s,x)=>s+(x.cli?.length??0),0);
  cfgIds.push(T({id:`config:${d.id}`,phase:'config',device:d.name,title:`Configure ${d.name} (MOP ${mopId(d)})`,role:/firewall/.test(d.kind)?'Security engineer':'Network engineer',hours:0.5+lines/120,dependsOn:[stage,power],checklist:steps.map(s=>s.title)}));}
 const test=T({id:'test',phase:'test',title:'Acceptance tests',role:'Network engineer',hours:1+g.filter(s=>s.phase==='verify').length*0.1,dependsOn:[certify,...cfgIds],
  checklist:[...plan.checks.map(c=>c.label).slice(0,12),'Failover drills from the build guide run and recorded']});
 const cut=T({id:'cutover',phase:'cutover',title:'Cutover to production',role:'Network engineer',hours:2+(brief?.request.sites??1)*0.5,dependsOn:[test],checklist:['Change approved and window agreed','Rollback plan read out before starting','Users / services moved in the agreed order','Post-cutover checks pass; monitoring green']});
 T({id:'handover',phase:'handover',title:'Handover and documentation',role:'Project manager',hours:2,dependsOn:[cut],checklist:['As-built design pack (configs, IP plan, cabling schedule, rack elevations) delivered','Running configs saved and backed up','Credentials handed over through the agreed vault','Support contacts and warranty registered']});
 // critical path: longest chain by hours
 const byId=new Map(tasks.map(t=>[t.id,t])),memo=new Map<string,{h:number;path:string[]}>();
 const longest=(id:string):{h:number;path:string[]}=>{const m=memo.get(id);if(m)return m;const t=byId.get(id)!;let best={h:0,path:[] as string[]};
  for(const dep of t.dependsOn){const x=longest(dep);if(x.h>best.h)best=x;}const r={h:best.h+t.hours,path:[...best.path,id]};memo.set(id,r);return r;};
 const cp=tasks.map(t=>longest(t.id)).sort((x,y)=>y.h-x.h)[0]?.path??[];
 const phases=PHASES.map(p=>{const ts=tasks.filter(t=>t.phase===p.id);return {...p,hours:r1(ts.reduce((s,t)=>s+t.hours,0)),tasks:ts.map(t=>t.id)};}).filter(p=>p.tasks.length);
 return {phases,tasks,totalHours:r1(tasks.reduce((s,t)=>s+t.hours,0)),criticalPath:cp};
}

export type Mop={id:string;title:string;device:string;platform:string;risk:'low'|'medium'|'high';windowMinutes:number;
 prechecks:{text:string;cli?:string[]}[];steps:{title:string;cli?:string[];ui?:string[];verify?:string}[];verify:{text:string;cli?:string[]}[];rollback:{text:string;cli?:string[]}[]};
const mopId=(d:Device)=>`MOP-${d.name.replace(/[^A-Za-z0-9]+/g,'-').toUpperCase()}`;
const BACKUP:Record<string,{save:string[];rollback:string[];show:string}>={
 ios:{save:['copy running-config flash:pre-change.cfg'],rollback:['configure replace flash:pre-change.cfg force'],show:'show running-config'},
 nxos:{save:['checkpoint PRE-CHANGE'],rollback:['rollback running-config checkpoint PRE-CHANGE'],show:'show running-config'},
 eos:{save:['copy running-config flash:pre-change.cfg'],rollback:['configure replace flash:pre-change.cfg'],show:'show running-config'},
 junos:{save:['request system configuration rescue save'],rollback:['configure','rollback rescue','commit'],show:'show configuration'},
 aruba:{save:['copy running-config checkpoint pre-change'],rollback:['checkpoint rollback pre-change'],show:'show running-config'},
 fortios:{save:['execute backup config flash pre-change'],rollback:['execute restore config flash pre-change'],show:'show full-configuration'},
 panos:{save:['configure','save config to pre-change.xml','exit'],rollback:['configure','load config from pre-change.xml','commit','exit'],show:'show config running'},
 sonic:{save:['sudo cp /etc/sonic/config_db.json /etc/sonic/config_db.json.bak'],rollback:['sudo cp /etc/sonic/config_db.json.bak /etc/sonic/config_db.json','sudo config reload -y'],show:'show runningconfiguration all'},
 iosxr:{save:['show running-config'],rollback:['rollback configuration last 1'],show:'show running-config'},
 ciena:{save:['configuration save'],rollback:['configuration show'],show:'configuration show'}};

/** One method of procedure per configured device: pre-checks, the change itself (the guide's vendor CLI), verification and rollback. */
export function mopsFor(plan:Plan):Mop[]{
 const b=plan.board,g=plan.buildGuide??[],out:Mop[]=[];
 for(const d of b.devices.filter(x=>['switch','router','firewall'].includes(x.kind))){
  const steps=g.filter(s=>s.device===d.id&&(GUIDE_TO_PHASE[s.phase]==='config'||s.phase==='save'));if(!steps.length)continue;
  const f=flavorOf(d),bk=BACKUP[f];let save:string[]=[];try{const r=commandsFor(d,'save');if(r.kind==='cli')save=r.lines;}catch{/* no CLI */}
  const core=/core|spine|border|edge|fw|firewall|pe-|rr-/i.test(d.name)||d.kind!=='switch';
  const verifySteps=g.filter(s=>s.phase==='verify'&&(s.device===d.id||!s.device)).slice(0,6);
  out.push({id:mopId(d),title:`Configure ${d.name}`,device:d.name,platform:f,risk:core?'high':'medium',windowMinutes:Math.max(30,Math.ceil(steps.reduce((s,x)=>s+(x.cli?.length??0),0)/4)),
   prechecks:[{text:'Change approved; maintenance window and rollback owner agreed'},{text:'Console (out-of-band) access confirmed before touching the device'},
    ...(bk?[{text:'Capture the current configuration',cli:[bk.show]},{text:'Save a restore point',cli:bk.save}]:[{text:'Export the current configuration from the management UI'}])],
   steps:steps.map(s=>({title:s.title,...(s.cli?.length?{cli:s.cli}:{}),...(s.ui?.length?{ui:s.ui}:{}),...(s.verify?{verify:s.verify}:{})})),
   verify:[...steps.filter(s=>s.verify).slice(0,4).map(s=>({text:`After “${s.title}”`,cli:[s.verify!]})),...verifySteps.map(s=>({text:s.title})),...(save.length?[{text:'Save the configuration',cli:save}]:[])],
   rollback:bk?[{text:'If a verification fails and cannot be fixed inside the window, restore the saved configuration',cli:bk.rollback},{text:'Re-run the pre-checks and confirm the pre-change state'}]:[{text:'Restore the exported configuration from the management UI'}]});
 }
 return out;
}

/* ═══════════════════════════════════════════════════════════════════════════════ the project + 5. export */

export type Project={brief:ProjectBrief;plan:Plan;checks:DesignCheck[];materials:MaterialLine[];build:BuildPlan;mops:Mop[];
 summary:{pass:number;warn:number;fail:number;devices:number;racks:number;cables:number;hours:number}};
/** Plan the whole project from a brief (or straight from the wizard's requirements). */
export function planProject(input:ProjectBrief|Requirements):Project{
 const brief='request' in input?input:briefFromRequirements(input);
 const plan=planNetwork(brief.request),checks=designChecks(plan.board,brief,{plannedAps:plan.bom.filter(x=>x.kind==='ap').reduce((s,x)=>s+x.qty,0)||undefined}),materials=materialsList(plan.board,brief),build=buildPlan(plan,brief),mops=mopsFor(plan);
 const n=(s:CheckStatus)=>checks.filter(c=>c.status===s).length;
 return {brief,plan,checks,materials,build,mops,summary:{pass:n('pass'),warn:n('warn'),fail:n('fail'),devices:plan.board.devices.length,racks:plan.board.racks.length,cables:plan.board.cables.length,hours:build.totalHours}};
}

const esc=(s:unknown)=>String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]!));
/** A printable project document: brief, design checks, materials, build plan and every MOP. */
export function projectReport(p:Project):string{
 const H:string[]=[];const tr=(cells:unknown[],th=false)=>`<tr>${cells.map(c=>th?`<th>${esc(c)}</th>`:`<td>${esc(c)}</td>`).join('')}</tr>`;
 const table=(head:string[],rows:unknown[][])=>`<table><thead>${tr(head,true)}</thead><tbody>${rows.map(r=>tr(r)).join('')}</tbody></table>`;
 H.push('<!doctype html><html lang="en"><head><meta charset="utf-8"><title>',esc(p.brief.name),' · project</title><style>@page{size:A4;margin:14mm}body{font:13px/1.45 Inter,Segoe UI,Arial,sans-serif;color:#0f172a;max-width:1000px;margin:0 auto;padding:24px}h1{font-size:24px}h2{font-size:17px;border-bottom:2px solid #e2e8f0;margin-top:26px}table{border-collapse:collapse;width:100%;font-size:12px;margin:6px 0 12px}th,td{border:1px solid #e2e8f0;padding:4px 6px;text-align:left;vertical-align:top}th{background:#f1f5f9}.pass{color:#15803d}.warn{color:#b45309}.fail{color:#b91c1c}pre{font:11px ui-monospace,Menlo,monospace;background:#f8fafc;padding:6px;white-space:pre-wrap}.mop{break-inside:avoid-page;border:1px solid #e2e8f0;border-radius:6px;padding:8px 12px;margin:10px 0}</style></head><body>');
 H.push(`<h1>${esc(p.brief.name)}</h1><p>${esc(p.plan.title)} — ${p.summary.devices} devices, ${p.summary.racks} racks, ${p.summary.cables} cables, about ${p.summary.hours} hours of work. Design checks: <span class="pass">${p.summary.pass} pass</span>, <span class="warn">${p.summary.warn} warn</span>, <span class="fail">${p.summary.fail} fail</span>.</p>`);
 const r=p.brief.requirements;
 H.push('<h2>Brief</h2>',table(['Requirement','Value'],[['Site',r.site],['Users',r.users],['Wired devices',r.devices??'—'],['Applications',[r.apps.voip&&'VoIP',r.apps.video&&'video',r.apps.cameras?`${r.apps.cameras} cameras`:'',`Wi-Fi ${r.apps.wifiDensity??'normal'}`].filter(Boolean).join(', ')],['Redundancy',r.redundancy],['Growth',`${p.brief.request.growthPct??20} %`],['Budget',r.budget??'—'],['Vendor',r.vendor??'planner default'],['Security',r.security??'standard'],
  ...Object.entries(r.constraints??{}).map(([k,v])=>[k,String(v)])]));
 if(p.brief.assumptions.length)H.push('<h3>Assumptions</h3><ul>',...p.brief.assumptions.map(a=>`<li>${esc(a)}</li>`),'</ul>');
 H.push('<h2>Design checks</h2>',table(['Status','Check','Value','Limit','Fix'],p.checks.map(c=>[c.status.toUpperCase(),c.title,c.value,c.limit,c.fix??''])).replace(/<td>(PASS|WARN|FAIL)<\/td>/g,(_m,s:string)=>`<td class="${s.toLowerCase()}">${s}</td>`));
 H.push('<h2>Materials</h2>',table(['Category','Item','Specification','Qty','Spare','Order','Unit'],p.materials.map(m=>[m.category,m.item,m.spec,m.qty,m.spare,m.total,m.unit])));
 H.push('<h2>Build plan</h2>',table(['Phase','Hours','Tasks'],p.build.phases.map(ph=>[ph.title,ph.hours,ph.tasks.length])),`<p>Total about ${p.build.totalHours} hours. Critical path: ${esc(p.build.criticalPath.join(' → '))}.</p>`,
  table(['Task','Phase','Owner','Hours','Depends on','Checklist'],p.build.tasks.map(t=>[t.title,t.phase,t.role,t.hours,t.dependsOn.join(', '),t.checklist.join(' · ')])));
 H.push('<h2>Methods of procedure</h2>');
 for(const m of p.mops)H.push(`<section class="mop"><h3>${esc(m.id)} — ${esc(m.title)} (${esc(m.platform)}, risk ${m.risk}, ${m.windowMinutes} min)</h3>`,
  '<b>Pre-checks</b><ol>',...m.prechecks.map(x=>`<li>${esc(x.text)}${x.cli?`<pre>${esc(x.cli.join('\n'))}</pre>`:''}</li>`),'</ol>',
  '<b>Steps</b><ol>',...m.steps.map(x=>`<li>${esc(x.title)}${x.cli?`<pre>${esc(x.cli.join('\n'))}</pre>`:''}${x.ui?`<ul>${x.ui.map(u=>`<li>${esc(u)}</li>`).join('')}</ul>`:''}</li>`),'</ol>',
  '<b>Verify</b><ol>',...m.verify.map(x=>`<li>${esc(x.text)}${x.cli?`<pre>${esc(x.cli.join('\n'))}</pre>`:''}</li>`),'</ol>',
  '<b>Rollback</b><ol>',...m.rollback.map(x=>`<li>${esc(x.text)}${x.cli?`<pre>${esc(x.cli.join('\n'))}</pre>`:''}</li>`),'</ol></section>');
 H.push('</body></html>');return H.join('');
}
const mopText=(m:Mop)=>[`${m.id} — ${m.title}`,`Platform: ${m.platform}   Risk: ${m.risk}   Window: ${m.windowMinutes} min`,'',
 'PRE-CHECKS',...m.prechecks.flatMap((x,i)=>[`${i+1}. ${x.text}`,...(x.cli??[]).map(l=>`     ${l}`)]),'',
 'STEPS',...m.steps.flatMap((x,i)=>[`${i+1}. ${x.title}`,...(x.cli??[]).map(l=>`     ${l}`),...(x.ui??[]).map(u=>`     - ${u}`),...(x.verify?[`     verify: ${x.verify}`]:[])]),'',
 'VERIFY',...m.verify.flatMap((x,i)=>[`${i+1}. ${x.text}`,...(x.cli??[]).map(l=>`     ${l}`)]),'',
 'ROLLBACK',...m.rollback.flatMap((x,i)=>[`${i+1}. ${x.text}`,...(x.cli??[]).map(l=>`     ${l}`)]),''].join('\n');
/** The design package plus the project documents: one ZIP-able file list for the whole job. */
export function projectPack(p:Project,opts:ReportOpts={}):{name:string;data:string|Uint8Array}[]{
 const files=designPack(p.plan.board,{diagnosis:false,...opts});
 files.push({name:'project/project.html',data:projectReport(p)},
  {name:'project/brief.json',data:JSON.stringify(p.brief,null,2)},
  {name:'project/checks.csv',data:csv(p.checks,['status','area','title','value','limit','fix','device','rack'])},
  {name:'project/materials.csv',data:csv(p.materials,['category','item','spec','qty','spare','total','unit','note'])},
  {name:'project/build-plan.csv',data:csv(p.build.tasks.map(t=>({...t,dependsOn:t.dependsOn.join(' '),checklist:t.checklist.join(' | ')})),['id','phase','title','role','hours','dependsOn','checklist'])},
  ...p.mops.map(m=>({name:`project/mops/${m.id}.txt`,data:mopText(m)})));
 return files;
}

/* ═══════════════════════════════════════════════════════════════════════════════ UX adapter (src/ui/studio) */
/* The shapes the Studio UI codes against. Each call is pure; `design()` carries the planned project so the later calls
   (materials, build, mops, board) reuse it instead of planning again. */

export type StudioScale='home'|'soho'|'branch'|'campus'|'datacenter'|'ai-pod';
export type StudioRequirements={name:string;scale:StudioScale;users:number;sites?:number;wired?:number;wireless?:boolean;voice?:boolean;cameras?:number;
 redundancy:'none'|'dual-uplink'|'dual-isp';vendor?:'cisco'|'arista'|'juniper'|'aruba'|'any';budget?:'low'|'medium'|'high';deadline?:string;notes?:string;
 /** optional deeper answers the wizard may collect */constraints?:Requirements['constraints'];security?:Requirements['security'];growthPct?:number;servers?:number;racks?:number};
export type StudioCheck={id:string;title:string;status:CheckStatus;detail:string;fix?:string;handbook?:string};
export type StudioDesign={summary:string;devices:{role:string;model:string;qty:number;why:string}[];checks:StudioCheck[];lab?:Board;
 /** the full project behind this design (brief, plan, materials, build plan, MOPs) */project:Project};
export type StudioMaterial={item:string;qty:number;unit:string;category:'active'|'cabling'|'power'|'rack'|'optics'|'tools'|'licence';why:string;handbook?:string};
export type StudioPhase={id:string;title:string;hours:number;tasks:{id:string;title:string;checklist:string[];role:string;hours:number;dependsOn:string[]}[]};
export type StudioMop={id:string;title:string;risk:'low'|'medium'|'high';window:string;steps:{title:string;device?:string;commands:string[];verify?:string[];rollback?:string[]}[]};

const SCALE:Record<StudioScale,SiteType>={home:'home',soho:'small-office',branch:'branch',campus:'campus',datacenter:'data-center','ai-pod':'ai-pod'};
const HANDBOOK:Partial<Record<DesignCheck['area'],string>>={poe:'poe-budget',cabling:'cable-reach',rack:'rack-planning',power:'rack-power',cooling:'cooling',network:'oversubscription',addressing:'ip-planning',wifi:'wifi-planning',resilience:'redundancy'};
/** Wizard answers (UX shape) → the Studio's requirements. */
export function requirementsFrom(r:StudioRequirements):Requirements{
 return {name:r.name,site:SCALE[r.scale],users:r.users,devices:r.wired,
  apps:{voip:r.voice,cameras:r.cameras,wifiDensity:r.wireless===false?'none':'normal'},
  // in a data centre "dual uplink" is a server bonded to two leaves — the planner's high-redundancy fabric
  redundancy:r.redundancy==='none'?'none':r.redundancy==='dual-isp'||((r.scale==='datacenter'||r.scale==='ai-pod')&&r.redundancy==='dual-uplink')?'high':'standard',
  growthPct:r.growthPct,budget:r.budget,vendor:r.vendor&&r.vendor!=='any'?r.vendor:undefined,security:r.security,constraints:r.constraints,
  ...(r.servers!==undefined?{servers:r.servers}:{}),...(r.racks?{racks:r.racks}:{})};
}
export function design(r:StudioRequirements):StudioDesign{
 const req=requirementsFrom(r),brief=briefFromRequirements(req);if(r.sites&&r.sites>1)brief.request.sites=r.sites;
 if(r.notes)brief.assumptions.push(`Notes from the requester: ${r.notes}`);if(r.deadline)brief.assumptions.push(`Target date: ${r.deadline}.`);
 const p=planProject(brief);
 return {summary:p.plan.summary,devices:p.plan.bom.map(x=>({role:x.role,model:x.label,qty:x.qty,why:x.why})),
  checks:[...p.plan.checks.map((c,i)=>({id:`verify:${i}`,title:c.label,status:(c.ok?'pass':'fail') as CheckStatus,detail:c.ok?'Verified on the planned network':'Failed on the planned network'})),
   ...p.checks.map(c=>({id:c.id,title:c.title,status:c.status,detail:`${c.value} (limit ${c.limit})`,...(c.fix?{fix:c.fix}:{}),...(HANDBOOK[c.area]?{handbook:HANDBOOK[c.area]}:{})}))],
  lab:p.plan.board,project:p};
}
export function materials(_r:StudioRequirements,d:StudioDesign):StudioMaterial[]{
 const p=d.project,out:StudioMaterial[]=p.plan.bom.map(x=>({item:x.label,qty:x.qty,unit:'ea',category:'active' as const,why:x.why}));
 for(const m of p.materials){
  const cat:StudioMaterial['category']=m.category==='Cabling'?'cabling':m.category==='Optics'?'optics':m.category==='Racks & power'?(/rack/i.test(m.item)&&!/PDU|UPS/i.test(m.item)?'rack':'power'):m.category==='Panels & management'?'rack':'tools';
  if(cat==='rack'&&p.plan.bom.some(x=>x.label===m.item))continue; // racks already listed as active BOM lines
  out.push({item:m.item,qty:m.total,unit:m.unit,category:cat,why:`${m.spec}${m.spare?` (includes ${m.spare} spare)`:''}${m.note?` — ${m.note}`:''}`});}
 // licences the build guide asks for
 const lic=new Map<string,number>();for(const s of p.plan.buildGuide??[]){const m=/switch to (Network Advantage|Network Premier)/.exec(s.title);if(m)lic.set(m[1],(lic.get(m[1])??0)+1);}
 for(const [name,n] of lic)out.push({item:`${name} licence`,qty:n,unit:'ea',category:'licence',why:'The design uses features (routing protocols, VRFs, BGP) that need this licence level.'});
 // tools the crew needs
 const fibre=p.plan.board.cables.some(c=>/os2|om[345]|lc|mpo/i.test(c.type??''));
 out.push({item:'Cable certifier (Cat6A permanent link)',qty:1,unit:'ea',category:'tools',why:'Certify every copper run before handover.'},
  ...(fibre?[{item:'Fibre inspection scope and one-click cleaners',qty:1,unit:'kit',category:'tools' as const,why:'Inspect and clean every fibre end before it is mated.'},{item:'Optical light source and power meter',qty:1,unit:'kit',category:'tools' as const,why:'Tier-1 loss test of every fibre link.'}]:[]),
  {item:'Console cable kit (RJ-45 rollover and USB-C)',qty:1,unit:'kit',category:'tools',why:'Out-of-band access while devices are staged and during every MOP.'});
 return out;
}
export function build(_r:StudioRequirements,d:StudioDesign):StudioPhase[]{
 const bp=d.project.build;
 return bp.phases.map(ph=>({id:ph.id,title:ph.title,hours:ph.hours,tasks:ph.tasks.map(id=>bp.tasks.find(t=>t.id===id)!).map(t=>({id:t.id,title:t.title,checklist:t.checklist,role:t.role,hours:t.hours,dependsOn:t.dependsOn}))}));
}
export function mops(_r:StudioRequirements,d:StudioDesign):StudioMop[]{
 return d.project.mops.map(m=>({id:m.id,title:m.title,risk:m.risk,window:`${m.windowMinutes} min`,
  steps:[{title:'Pre-checks',device:m.device,commands:m.prechecks.flatMap(x=>x.cli??[]),verify:m.prechecks.map(x=>x.text)},
   ...m.steps.map(s=>({title:s.title,device:m.device,commands:s.cli??s.ui??[],...(s.verify?{verify:[s.verify]}:{}),rollback:m.rollback.flatMap(x=>x.cli??[])})),
   {title:'Verify and save',device:m.device,commands:m.verify.flatMap(x=>x.cli??[]),verify:m.verify.map(x=>x.text)}]}));
}
/** "Build it on the map": the planned board, configured and verified. */
export function board(_r:StudioRequirements,d:StudioDesign):Board{return d.project.plan.board;}

/* ═══════════════════════════════════════════════════════════════════════════════ v46: three-input planning */
/* A beginner answers three questions — how big (scale), how many people (users), which vendor — and gets a complete,
   sensible requirement set. Every inferred value is returned with the reason it was chosen, so the UI can show it
   under "More options" and the user can change any of it. */

export type QuickAnswers={scale:StudioScale;users:number;vendor?:StudioRequirements['vendor']};
/** What the Plan form should show the moment a scale is picked, before the person types anything: the UX resets its
    fields to these whenever the scale changes (a 40-person "home" is the bug this prevents). */
export function defaultsFor(scale:StudioScale):{users:number;wired:number;wireless:boolean;voice:boolean;cameras:number;redundancy:StudioRequirements['redundancy'];budget:StudioRequirements['budget'];sites:number;servers?:number;upsMinutes?:number}{
 const d=smartDefaults({scale,users:TYPICAL_USERS[scale]}).requirements;
 return {users:d.users,wired:d.wired??d.users,wireless:d.wireless!==false,voice:Boolean(d.voice),cameras:d.cameras??0,redundancy:d.redundancy,budget:d.budget,sites:d.sites??1,
  ...(d.servers!==undefined?{servers:d.servers}:{}),...(d.constraints?.upsMinutes?{upsMinutes:d.constraints.upsMinutes}:{})};
}
/** How many people each scale is normally planned for (the form's starting number). */
export const TYPICAL_USERS:Record<StudioScale,number>={home:4,soho:15,branch:40,campus:400,datacenter:0,'ai-pod':0};
export type InferredOption={key:keyof StudioRequirements|'constraints.floorAreaM2'|'constraints.upsMinutes';label:string;value:unknown;why:string};
export type SmartPlan={requirements:StudioRequirements;inferred:InferredOption[]};

/** Fill everything a beginner would not know to ask for, with the reason for each choice. */
export function smartDefaults(q:QuickAnswers):SmartPlan{
 const u=Math.max(1,Math.round(q.users)),s=q.scale,dc=s==='datacenter'||s==='ai-pod';
 const inf:InferredOption[]=[];const set=<K extends InferredOption['key']>(key:K,label:string,value:unknown,why:string)=>{inf.push({key,label,value,why});return value;};
 const name=String(set('name','Project name',`${({home:'Home',soho:'Small office',branch:'Branch office',campus:'Campus','datacenter':'Data centre','ai-pod':'AI pod'} as const)[s]} network`,'A working title; rename it any time.'));
 const wired=Number(set('wired','Wired devices',dc?0:s==='home'?Math.max(2,Math.min(8,u*2)):u,dc?'A data centre counts servers, not desks.':s==='home'?'A few wired things per person at home: a TV, a console, a desktop.':'One wired port per person (desk PC or dock).'));
 const wireless=Boolean(set('wireless','Wi-Fi',!dc,dc?'No Wi-Fi in a data hall.':'Everyone expects Wi-Fi.'));
 const voice=Boolean(set('voice','Desk phones (VoIP)',s==='soho'||s==='branch'||s==='campus',s==='home'||dc?'Not usual at this scale.':'Offices usually have desk phones; turn it off for softphones only.'));
 const cameras=Number(set('cameras','Security cameras',s==='campus'?Math.ceil(u/40):s==='branch'?2:0,s==='campus'?'About one camera per 40 people for entrances and common areas.':s==='branch'?'Two: the entrance and the back door.':'None by default.'));
 const redundancy=set('redundancy','Redundancy',s==='home'||s==='soho'?'none':s==='branch'?'dual-uplink':s==='campus'?'dual-isp':'dual-uplink',
  s==='home'||s==='soho'?'A single router and switch is normal at this size.':s==='branch'?'Two uplinks so one cable or switch cannot cut the office off.':s==='campus'?'Two providers and paired core switches: a campus cannot go offline for one failure.':'Servers on two leaves, so a leaf, cable or NIC can fail without an outage.') as StudioRequirements['redundancy'];
 const budget=set('budget','Budget',s==='home'?'low':dc?'high':'medium','Matches the scale; change it to see cheaper or premium options.') as StudioRequirements['budget'];
 const sites=Number(set('sites','Sites',s==='campus'&&u>=300?3:1,s==='campus'&&u>=300?'Large organisations usually have branch offices: HQ plus two.':'One site.'));
 const growth=Number(set('growthPct','Growth headroom',u<20?20:30,'Spare ports, addresses and power for the next few years.'));
 const servers=dc?Number(set('servers','Servers',Math.max(8,u?Math.ceil(u/2):32),'Sized from the users the data centre serves; set the real count if you know it.')):undefined;
 const area=!dc&&wireless?Number(set('constraints.floorAreaM2','Floor area to cover',Math.max(50,u*8),`About ${areaText(8)} per person of office floor.`)):undefined;
 // a home has no UPS by default (and a 0 W / 0 Wh line would be nonsense); everywhere else sizes one
 const ups=s==='home'?undefined:Number(set('constraints.upsMinutes','UPS runtime',dc?15:10,'Long enough to ride through a short outage or shut down cleanly.'));
 const vendor=(q.vendor??'any') as StudioRequirements['vendor'];
 return {requirements:{name,scale:s,users:u,wired,wireless,voice,cameras,redundancy,budget,sites,growthPct:growth,vendor,
  ...(servers!==undefined?{servers}:{}),constraints:{...(area?{floorAreaM2:area}:{}),...(ups?{upsMinutes:ups}:{})}},inferred:inf};
}
/** Plan from the three quick answers, with any "More options" overrides on top. */
export function quickDesign(q:QuickAnswers,overrides:Partial<StudioRequirements>={}):StudioDesign&{inferred:InferredOption[]}{
 const sp=smartDefaults(q);const r={...sp.requirements,...overrides,constraints:{...sp.requirements.constraints,...(overrides.constraints??{})}};
 return {...design(r),inferred:sp.inferred};
}
