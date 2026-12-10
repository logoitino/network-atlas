/* v46 Project Studio — data adapter. The planner agent's src/planner/studio.ts and the learn agent's src/learn/handbook.ts are
   being built; until they land the Studio and the Handbook run on these stubs, with the same shapes, so switching is a
   one-line import change here (see USE_REAL below). */
export type Scale='home'|'soho'|'branch'|'campus'|'datacenter'|'ai-pod';
export type Phase='plan'|'design'|'materials'|'build'|'execute'|'handover';
export const PHASES:{id:Phase;label:string;blurb:string}[]=[
 {id:'plan',label:'Plan',blurb:'What the network must do: people, places, devices, uptime, budget.'},
 {id:'design',label:'Design',blurb:'The planned network, checked against good practice — open it in the Builder, Diagram, Data Center or World.'},
 {id:'materials',label:'Materials',blurb:'Everything to buy, with quantities and why each choice.'},
 {id:'build',label:'Build',blurb:'The work in phases, with checklists and progress.'},
 {id:'execute',label:'Execute',blurb:'Method of procedure: vendor-correct commands, verification and rollback.'},
 {id:'handover',label:'Handover',blurb:'The project pack: as-built, configs, tests and the materials list.'},
];
export type Requirements={name:string;scale:Scale;users:number;sites:number;wired:number;wireless:boolean;voice:boolean;cameras:number;
 redundancy:'none'|'dual-uplink'|'dual-isp';vendor:'cisco'|'arista'|'juniper'|'aruba'|'any';budget?:'low'|'medium'|'high';deadline?:string;notes?:string;
 /** the rest of what smartDefaults chooses (shown under More options, each with its why) */growthPct?:number;servers?:number;constraints?:{floorAreaM2?:number;upsMinutes?:number}};
/** v45 QA P1-10: sensible defaults per project type — the planner's defaultsFor(scale) when it has one */
const SCALE_DEFAULTS:Record<Scale,Partial<Requirements>>={
 home:{users:4,sites:1,wired:6,wireless:true,voice:false,cameras:2,redundancy:'none'},
 soho:{users:15,sites:1,wired:20,wireless:true,voice:false,cameras:2,redundancy:'none'},
 branch:{users:40,sites:1,wired:30,wireless:true,voice:false,cameras:4,redundancy:'dual-uplink'},
 campus:{users:300,sites:3,wired:260,wireless:true,voice:true,cameras:20,redundancy:'dual-uplink'},
 datacenter:{users:50,sites:1,wired:40,wireless:false,voice:false,cameras:8,redundancy:'dual-isp'},
 'ai-pod':{users:20,sites:1,wired:16,wireless:false,voice:false,cameras:4,redundancy:'dual-isp'}};
export function defaultsFor(scale:Scale):Partial<Requirements>{
 try{const f=(PL as unknown as {defaultsFor?:(s:string)=>Partial<Requirements>}).defaultsFor;if(f){const d=f(scale);if(d&&typeof d==='object')return {...SCALE_DEFAULTS[scale],...d};}}catch{/* fall back */}
 return SCALE_DEFAULTS[scale]??{};
}
/** v46 QA P1-6: the three quick answers → everything else, with the planner's reasons (smartDefaults) */
type Smart={requirements:Record<string,unknown>;inferred:{key:string;label:string;value:unknown;why:string}[]};
const smart=(scale:Scale,users:number,vendor:Requirements['vendor']):Smart|undefined=>{try{const f=(PL as unknown as {smartDefaults?:(q:{scale:string;users:number;vendor?:string})=>Smart}).smartDefaults;return f?f({scale,users,vendor}):undefined;}catch{return undefined;}};
export const typicalUsers=(s:Scale)=>{const t=(PL as unknown as {TYPICAL_USERS?:Record<string,number>}).TYPICAL_USERS?.[s];return t&&t>0?t:(SCALE_DEFAULTS[s]?.users??10);};
export function smartFor(scale:Scale,users:number,vendor:Requirements['vendor']):Partial<Requirements>{const sm=smart(scale,users,vendor);if(!sm)return {...defaultsFor(scale),users};
 const {name:_n,...rest}=sm.requirements;void _n;return rest as Partial<Requirements>;}
export const inferredFor=(scale:Scale,users:number,vendor:Requirements['vendor'])=>(smart(scale,users,vendor)?.inferred??[]).filter(x=>x.key!=='name');
/** A fresh project starts from the planner's own choices (smartDefaults), so each reason under More options describes the value beside it. */
export const defaultRequirements=():Requirements=>({sites:1,wired:30,wireless:true,voice:false,cameras:0,redundancy:'dual-uplink',...smartFor('branch',typicalUsers('branch'),'any'),name:'New project',scale:'branch',users:typicalUsers('branch'),vendor:'any'});
export type DesignDevice={role:string;model:string;qty:number;why:string};
export type CheckStatus='pass'|'warn'|'fail';
export type DesignCheck={id:string;title:string;status:CheckStatus;detail:string;fix?:string;handbook?:string};
export type Design={summary:string;devices:DesignDevice[];checks:DesignCheck[];/** a lab name (stub) or the planned board (planner) */lab?:string|import('../../board').Board;project?:import('../../planner/studio').Project};
export type Material={item:string;qty:number;unit:string;category:'active'|'cabling'|'power'|'rack'|'optics'|'tools'|'licence';why:string;handbook?:string};
export type BuildTask={id:string;title:string;checklist:string[];role?:string;hours?:number};
export type BuildPhase={id:string;title:string;tasks:BuildTask[];hours?:number};
export type MopStep={title:string;device?:string;commands:string[];verify?:string[];rollback?:string[]};
export type Mop={id:string;title:string;risk:'low'|'medium'|'high';window:string;steps:MopStep[]};
export type HandbookLink={kind:'lab'|'howto'|'exercise'|'protocol-lab'|'academy'|'dc-guide'|'day-one';id:string;label:string};
export type HandbookCard={id:string;title:string;phase:Phase;scale:Scale[];level:'beginner'|'intermediate'|'expert';body:string;tips:string[];tags:string[];
 /* learn's full card */stage?:string;/** v49: sources for the card's facts (truth audit) — FidelityBadge */cite?:import('../../learn/citations').Cite[];why?:string;pitfalls?:string[];rules?:string[];vendor?:Record<string,string>;links?:HandbookLink[]};
export type TipContext={where:'tray'|'port'|'inspector'|'dc-floor'|'guide-step'|'studio';kind?:string;model?:string;phase?:Phase;scale?:Scale;topic?:string};

/* ---------------- stubs (replaced by studio.ts / handbook.ts) ---------------- */
const per=(n:number,k:number)=>Math.max(1,Math.ceil(n/k));
/** The preview design when the planner throws. APs follow the planner's one rule (planner/wifi apCountFor: clients per AP at normal
    density, or floor area), never one per 25 users. Exported for tests. */
export function stubDesign(r:Requirements):Design{
 const ap=apCountFor(r.users,{floorAreaM2:r.constraints?.floorAreaM2}),access=per(r.wired+(r.voice?r.users:0)+r.cameras,44),aps=r.wireless?ap.aps:0,core=r.redundancy==='none'?1:2;
 const devices:DesignDevice[]=[
  {role:'Edge / firewall',model:r.vendor==='juniper'?'SRX345':'FPR-1140',qty:r.redundancy==='dual-isp'?2:1,why:'Internet edge, NAT and policy.'},
  ...(r.scale!=='home'?[{role:'Core / distribution',model:r.vendor==='arista'?'7050SX3':r.vendor==='juniper'?'EX4650':'C9500-24Y4C',qty:core,why:core>1?'A pair, so one can fail or be upgraded.':'One core; add a second for redundancy.'}]:[]),
  {role:'Access switch',model:r.vendor==='arista'?'720XP-48ZC2':r.vendor==='juniper'?'EX4400-48P':r.vendor==='aruba'?'6300M 48G PoE':'C9300-48P',qty:access,why:`${access} × 48 ports covers ${r.wired} wired drops${r.voice?' plus phones':''} with spare.`},
  ...(aps?[{role:'Wireless AP',model:r.vendor==='aruba'?'AP-635':'CW9166I',qty:aps,why:`${r.users} users ≈ ${ap.clients} clients at ${ap.perAp} per AP${ap.byArea>ap.byClients?`; the floor area needs ${ap.byArea}`:''}: ${apRuleWhy()}.`}]:[]),
 ];
 const checks:DesignCheck[]=[
  {id:'uplinks',title:'Every access switch has two uplinks',status:r.redundancy==='none'?'warn':'pass',detail:r.redundancy==='none'?'Single uplinks: one cable or optic takes a closet down.':'Dual uplinks in an EtherChannel/MLAG.',fix:r.redundancy==='none'?'Choose "dual uplink" in Plan.':undefined,handbook:'hb-redundancy'},
  {id:'poe',title:'PoE budget covers APs, phones and cameras',status:(aps+(r.voice?r.users:0)+r.cameras)*15>access*740?'fail':'pass',detail:`${(aps+(r.voice?r.users:0)+r.cameras)*15} W needed vs ${access*740} W available.`,fix:'Add an access switch or use a higher-power PSU.',handbook:'hb-poe'},
  {id:'isp',title:'Internet survives one ISP failing',status:r.redundancy==='dual-isp'?'pass':'warn',detail:r.redundancy==='dual-isp'?'Two ISPs with failover.':'One ISP: an outage takes everyone offline.',fix:r.redundancy==='dual-isp'?undefined:'Choose "dual ISP" in Plan.',handbook:'hb-dual-isp'},
  {id:'growth',title:'At least 20 % spare ports',status:access*48>=r.wired*1.2?'pass':'warn',detail:`${access*48} ports for ${r.wired} drops.`,handbook:'hb-growth'},
 ];
 return {summary:`${r.scale} · ${r.users} users · ${r.sites} site${r.sites===1?'':'s'}`,devices,checks,lab:r.redundancy==='dual-isp'?'Dual ISP · HSRP · EtherChannel campus':'Campus core / access'};
}
function stubMaterials(r:Requirements,d:Design):Material[]{
 const sw=d.devices.filter(x=>/switch|core/i.test(x.role)).reduce((a,x)=>a+x.qty,0);
 return [
  ...d.devices.map(x=>({item:`${x.model} (${x.role})`,qty:x.qty,unit:'ea',category:'active' as const,why:x.why})),
  {item:'Cat6A patch lead, 1 m',qty:r.wired+sw*2,unit:'ea',category:'cabling',why:'Patch panel → switch, one per drop plus uplinks.',handbook:'hb-cat6a'},
  {item:'Cat6A horizontal cable (305 m box)',qty:per(r.wired*45,305),unit:'box',category:'cabling',why:'Average 45 m per drop (TIA-568 max 90 m permanent link).',handbook:'hb-cat6a'},
  {item:'10G SFP+ SR optic',qty:sw*2,unit:'ea',category:'optics',why:'Two uplinks per switch over multimode fibre.',handbook:'hb-optics'},
  {item:'OM4 LC-LC duplex patch, 3 m',qty:sw*2,unit:'ea',category:'cabling',why:'One per optic.',handbook:'hb-optics'},
  {item:'24-port patch panel (1U)',qty:per(r.wired,24),unit:'ea',category:'rack',why:'Terminate the horizontal cabling.'},
  {item:'Rack PDU (switched, 0U)',qty:2,unit:'ea',category:'power',why:'A + B feeds for dual-PSU gear.',handbook:'hb-power'},
  {item:'Label printer cartridges',qty:2,unit:'ea',category:'tools',why:'TIA-606 labels on both ends of every cable.',handbook:'hb-labels'},
 ];
}
function stubBuild():BuildPhase[]{return [
 {id:'site',title:'Site survey & prep',tasks:[{id:'survey',title:'Walk the site',checklist:['Room power and cooling','Cable paths and distances','Rack space and earthing']},{id:'deliver',title:'Receive the gear',checklist:['Check serials against the PO','Inspect for damage']}]},
 {id:'rack',title:'Rack, power & cabling',tasks:[{id:'mount',title:'Mount and power',checklist:['Rails and devices','A + B power cords','Power on and check PSU LEDs']},{id:'cable',title:'Cable and label',checklist:['Patch per the port map','Label both ends (TIA-606)','Certify copper and clean/inspect fibre']}]},
 {id:'config',title:'Configure',tasks:[{id:'base',title:'Base settings',checklist:['Hostname, users, SSH','NTP, syslog, SNMP','Firmware to the approved release']},{id:'l2l3',title:'Switching & routing',checklist:['VLANs and trunks','Uplinks / EtherChannel','Gateways (HSRP/VRRP), routing']}]},
 {id:'test',title:'Test & cut over',tasks:[{id:'tests',title:'Acceptance tests',checklist:['Ping and traceroute plan','Failover tests (pull an uplink, a PSU)','Wireless survey']},{id:'cut',title:'Cut-over',checklist:['Change window approved','Run the MOPs','Sign-off']}]},
];}
function stubMops(r:Requirements):Mop[]{const ios=r.vendor==='any'||r.vendor==='cisco';return [
 {id:'base',title:'Base configuration on a new access switch',risk:'low',window:'Any time (not yet in service)',steps:[
  {title:'Hostname and management',device:'access-1',commands:ios?['configure terminal','hostname ACC-1','ip domain name corp.local','end']:['set system host-name ACC-1','commit'],verify:ios?['show running-config | include hostname']:['show system information']},
  {title:'Save',device:'access-1',commands:ios?['copy running-config startup-config']:['commit and-quit'],verify:ios?['show startup-config | include hostname']:[]}]},
 {id:'uplink',title:'Bring up the dual uplinks (EtherChannel)',risk:'medium',window:'Maintenance window',steps:[
  {title:'Bundle the uplinks',device:'access-1',commands:ios?['configure terminal','interface range Gi1/1/1 - 2','channel-group 1 mode active','end']:['set interfaces ge-0/2/0 ether-options 802.3ad ae0','commit'],verify:ios?['show etherchannel summary']:['show lacp interfaces'],rollback:ios?['configure terminal','interface range Gi1/1/1 - 2','no channel-group 1','end']:['rollback 1','commit']}]},
];}
const STUB_CARDS:HandbookCard[]=[
 {id:'hb-redundancy',title:'Two of everything that can fail',phase:'design',scale:['branch','campus','datacenter'],level:'beginner',body:'Uplinks, power feeds, ISPs and gateways come in pairs so one can fail — or be upgraded — without an outage.',tips:['Put the two uplinks on different line cards or stack members.','Test failover before go-live, not after.'],tags:['redundancy','uplink','etherchannel']},
 {id:'hb-poe',title:'PoE budget, not just PoE ports',phase:'design',scale:['soho','branch','campus'],level:'intermediate',body:'Add the class power of every AP, phone and camera; compare with the switch PoE budget (per PSU, and with one PSU failed).',tips:['Wi-Fi 6E/7 APs need 802.3bt (Class 6) for full radios.','Leave 20 % headroom.'],tags:['poe','power','ap']},
 {id:'hb-dual-isp',title:'Dual ISP done right',phase:'design',scale:['branch','campus'],level:'intermediate',body:'Two providers, two physical paths, tracked default routes (or BGP) and NAT per egress.',tips:['Ask both providers for their building entry path.','Track a target beyond the ISP router, not its LAN address.'],tags:['isp','wan','failover']},
 {id:'hb-growth',title:'Leave room to grow',phase:'plan',scale:['home','soho','branch','campus','datacenter'],level:'beginner',body:'Plan 20–30 % spare ports, rack units and power.',tips:['Spare switch ports cost less than a new switch later.'],tags:['capacity','ports']},
 {id:'hb-cat6a',title:'Copper: Cat6A to 90 m',phase:'materials',scale:['soho','branch','campus'],level:'beginner',body:'Cat6A carries 10GBASE-T to 100 m (90 m permanent link + 10 m patch). Use it for AP drops.',tips:['Certify every link and keep the reports for handover.'],tags:['cabling','copper','cat6a']},
 {id:'hb-optics',title:'Match optics to fibre',phase:'materials',scale:['branch','campus','datacenter'],level:'intermediate',body:'SR optics use multimode (OM3/OM4), LR use single-mode (OS2). Both ends must match speed and type.',tips:['Clean and inspect every connector before you plug it in.','Order 10 % spare optics.'],tags:['optics','fibre','sfp']},
 {id:'hb-power',title:'A + B power',phase:'build',scale:['branch','campus','datacenter'],level:'beginner',body:'Dual-PSU gear plugs into two PDUs on different circuits.',tips:['Label PDUs A and B and use different cord colours.'],tags:['power','pdu']},
 {id:'hb-labels',title:'Label both ends',phase:'build',scale:['home','soho','branch','campus','datacenter'],level:'beginner',body:'TIA-606: every cable labelled at both ends with the far-end location.',tips:['Print labels from the port map, never by hand.'],tags:['labels','tia-606']},
 {id:'hb-mop',title:'Every change has a MOP',phase:'execute',scale:['branch','campus','datacenter'],level:'intermediate',body:'Steps, expected output, verification and a rollback for each step, reviewed before the window.',tips:['Paste the pre-change state into the ticket first.','Stop at the first unexpected output.'],tags:['change','mop','rollback']},
 {id:'hb-handover',title:'Hand over what you built',phase:'handover',scale:['soho','branch','campus','datacenter'],level:'beginner',body:'As-built diagram, configs, port map, test results, warranties and passwords handled per policy.',tips:['Export the project pack and store it with the site record.'],tags:['handover','docs']},
 {id:'hb-home-mesh',title:'Home: wire the backhaul',phase:'design',scale:['home'],level:'beginner',body:'Mesh Wi-Fi works best with an Ethernet backhaul between nodes.',tips:['Put the main node high and central.'],tags:['home','wifi','mesh']},
 {id:'hb-dc-hot-aisle',title:'DC: hot aisle / cold aisle',phase:'design',scale:['datacenter'],level:'intermediate',body:'Fronts face the cold aisle; blanking panels in every empty U keep the air path.',tips:['Check airflow direction (port-side intake vs exhaust) when ordering switches.'],tags:['datacenter','cooling','airflow']},
];
function stubTips(c:TipContext):HandbookCard[]{
 const k=`${c.where} ${c.kind??''} ${c.model??''} ${c.topic??''}`.toLowerCase();
 const pick=STUB_CARDS.filter(x=>x.tags.some(t=>k.includes(t))||(c.phase&&x.phase===c.phase)||(c.where==='dc-floor'&&x.scale.includes('datacenter')&&x.tags.includes('cooling'))||(c.where==='port'&&x.tags.includes('optics'))||(c.where==='tray'&&x.tags.includes('poe')));
 return (pick.length?pick:STUB_CARDS.filter(x=>x.level==='beginner')).slice(0,3);
}

/* ---------------- the adapter the UI uses: the planner's engine, the stub only if it throws ---------------- */
import * as P from '../../planner/studio.ts';
import {apCountFor,apRuleWhy} from '../../planner/wifi.ts';
const PL=P;
const toPlanner=(r:Requirements):P.StudioRequirements=>({...r});
function safe<T>(real:()=>T,stub:()=>T):T{try{return real();}catch(e){console.warn('studio: planner engine failed, using preview data',e);return stub();}}
export const studio={
 design:(r:Requirements):Design=>safe(()=>P.design(toPlanner(r)) as Design,()=>stubDesign(r)),
 materials:(r:Requirements,d:Design):Material[]=>safe(()=>d.project?P.materials(toPlanner(r),d as P.StudioDesign) as Material[]:stubMaterials(r,d),()=>stubMaterials(r,d)),
 build:(r:Requirements,d:Design):BuildPhase[]=>safe(()=>d.project?P.build(toPlanner(r),d as P.StudioDesign):stubBuild(),()=>stubBuild()),
 mops:(r:Requirements,d:Design):Mop[]=>safe(()=>d.project?P.mops(toPlanner(r),d as P.StudioDesign) as Mop[]:stubMops(r),()=>stubMops(r)),
 board:(r:Requirements,d:Design)=>d.project?P.board(toPlanner(r),d as P.StudioDesign):undefined,
 pack:(d:Design)=>d.project?P.projectPack(d.project):undefined,
 source:'planner' as 'stub'|'planner'};
import * as HB from '../../learn/handbook.ts';
/* the learn agent's Field Handbook (152 cards); its scale names differ only in "small-office" ↔ our "soho" */
const toHbScale=(s:Scale):HB.Scale=>(s==='soho'?'small-office':s) as HB.Scale;
const fromHb=(c:HB.Card):HandbookCard=>({...c,scale:c.scale.map(x=>(x==='small-office'?'soho':x) as Scale)} as HandbookCard);
const real=(()=>{try{return HB.cards().length>0;}catch{return false;}})();
export const handbook={
 cards:():HandbookCard[]=>real?HB.cards().map(fromHb):STUB_CARDS,
 tipsFor:(c:TipContext):HandbookCard[]=>{if(!real)return stubTips(c);try{return HB.tipsFor({...c,...(c.scale?{scale:toHbScale(c.scale)}:{})} as HB.TipContext).map(fromHb);}catch{return stubTips(c);}},
 card:(id:string)=>{if(!real)return STUB_CARDS.find(c=>c.id===id);const c=HB.card(id);return c?fromHb(c):undefined;},
 at:(c:HandbookCard,level:'beginner'|'intermediate'|'expert')=>real&&c.why!==undefined?HB.cardAt(c as unknown as HB.Card,level):{title:c.title,body:c.body,why:'',tips:c.tips,rules:[],pitfalls:[]},
 source:(real?'learn':'stub') as 'stub'|'learn'};
export function searchCards(q:string,f:{phase?:Phase;scale?:Scale;level?:HandbookCard['level']}={}):HandbookCard[]{
 if(real){try{return HB.search({q,...(f.phase?{phase:f.phase}:{}),...(f.scale?{scale:toHbScale(f.scale)}:{}),...(f.level?{level:f.level}:{})}).map(fromHb);}catch{/* fall through */}}
 const t=q.trim().toLowerCase();return handbook.cards().filter(c=>(!f.phase||c.phase===f.phase)&&(!f.scale||c.scale.includes(f.scale))&&(!f.level||c.level===f.level)&&(!t||`${c.title} ${c.body} ${c.tips.join(' ')} ${c.tags.join(' ')}`.toLowerCase().includes(t)));
}
