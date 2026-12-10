/* Equipment advisor: turns a few requirements into a parts list chosen from the models this lab
   simulates, sized by ports (+growth), PoE budget, uplink cages, PSUs and redundancy. Every number
   it quotes comes from the model data (ports by connector, PoE budget, PSU count, power); anything
   the data does not hold is said so in `assumptions`. No prices. */
import {PD_W,PD_CLASS,poeNeed,poeFits,poeExplain,poeClassFor,pseWattsFor,HEADROOM,POE_HEADROOM_WHY} from './poe.ts';
import {apCountFor,AP_RULE,AP_RULE_WHY,apRuleWhy} from './wifi.ts';
import {make,ports,deviceUnits,type Device,type Kind} from '../board.ts';
import {physicalPortForSlot} from '../physicalPorts.ts';
import {poeBudget} from '../portTelemetry.ts';
import {powerProfile} from '../power.ts';
import {specFor} from '../specs/index.ts';
import {applianceModels,deviceModelLabel,isReference,type ApplianceModel,type Reference} from '../references.ts';

export type RecTier='home'|'small-business'|'commercial'|'enterprise'|'datacenter';
export type RecRequest={tier:RecTier;/** Optional vendor preference (default: best fit per tier/budget). */vendor?:'cisco'|'juniper'|'aruba'|'meta-ocp'|'mixed'|'unifi'|'arista';users:number;wiredPerUser?:number;wifi:boolean;voice?:boolean;cameras?:number;servers?:number;sites?:number;redundancy:'none'|'basic'|'full';wanMbps?:number;growthPct?:number;budget?:'low'|'mid'|'high';dcRacks?:number;serverNicG?:10|25|100};
export type RecItem={role:string;model:string;qty:number;why:string;alternatives:{model:string;tradeoff:string;label?:string}[];/** Display name from the catalog (brand + model), e.g. 'TP-Link Archer AX55'. */label?:string;/** Card title, e.g. '1× TP-Link Archer AX55'. */title?:string;kind?:string};
export type Recommendation={items:RecItem[];assumptions:string[];limitations:string[];tips:string[];needs:{accessPorts:number;poeW:number;aps:number;phones:number;cameras:number;growthPct:number}};

/** Facts about one model, read from the lab's model data. */
export type ModelSpec={key:string;kind:Kind;label:string;rj45:number;sfp:number;sfp28:number;qsfp:number;poeW?:number;psus:number;typicalW:number;maxW:number;ru:number};
const KIND:Record<string,Kind>={},SPEC_CACHE=new Map<string,ModelSpec>();
export function modelSpec(key:string,kind?:Kind):ModelSpec{
 const hit=SPEC_CACHE.get(key+'|'+(kind??''));if(hit)return hit;
 const k:Kind=kind??KIND[key]??(isReference(key)?'switch':'switch');
 const d:Device={...make(k,0),...(isReference(key)?{reference:key as Reference,modelKey:undefined}:{modelKey:key as ApplianceModel})};
 if(isReference(key))delete d.modelKey;
 let rj45=0,sfp=0,sfp28=0,qsfp=0;
 for(const p of ports(d)){const c=String(physicalPortForSlot(d,p)?.connector??'');if(c==='RJ45')rj45++;else if(c==='SFP'||c==='SFP+')sfp++;else if(c==='SFP28')sfp28++;else if(/^QSFP/.test(c))qsfp++;}
 const pw=powerProfile(d);
 const out:ModelSpec={key,kind:k,label:deviceModelLabel(d),rj45,sfp,sfp28,qsfp,...(poeBudget(d)?{poeW:poeBudget(d)}:{}),psus:pw.psuCount,typicalW:pw.typicalW,maxW:pw.maxW,ru:deviceUnits(d)};
 SPEC_CACHE.set(key+'|'+(kind??''),out);return out;
}
for(const [k,v] of Object.entries({'archer-ax55':'router','nokia-g-010g-p':'router','udm-pro':'router','u6-pro':'ap','fap-231f':'ap','c8300-2n2s-4t2x':'router','mx204':'router','fpr-1140':'firewall','pa-3220':'firewall','fortigate-100f':'firewall','cw9166i':'ap','ap-635':'ap','cp-8841':'phone','r760':'server','r660':'server','dl380-g11':'server','yosemite-v3':'server','tioga-pass':'server','orv3-power-shelf':'power','orv3-bbu-shelf':'power'} as Record<string,Kind>))KIND[k]=v;

/** PD draw (watts at the device, from each vendor's data sheet). Budgets use the PSE class power these fall into —
    see src/planner/poe.ts; a camera with no data sheet is treated as a generic 802.3af class 3 device. */
const AP_W=PD_W,PHONE_W=PD_W['cp-8841'],CAMERA_W=13;
/** Where each AP's draw comes from (audit A303, A305): a data sheet, or a figure to confirm before ordering. */
const AP_W_SOURCE:Record<string,string>={cw9166i:'Cisco data sheet (802.3at: 25.5 W; up to 30.5 W on 802.3bt/UPOE)','u6-pro':'Ubiquiti community guidance — confirm against the data sheet','ap-635':'vendor figure — confirm against the HPE Aruba data sheet','fap-231f':'vendor figure — confirm against the Fortinet data sheet'};
/** IP camera for a vendor and its PoE draw: a catalog camera's datasheet PD class/watts (UniFi G5), else a generic
    802.3af class 3 camera (13 W) — no other camera model is in the catalog. */
export function cameraFor(vendor?:string):{model?:string;watts:number;cls:number;label:string;source:'datasheet'|'generic'}{
 if(vendor==='unifi'){const key=['g5-bullet','g5-dome'].find(k=>inCatalog('workstation',k));const pd=key?(specFor({kind:'workstation',modelKey:key} as Device)?.pd as {class?:number;watts?:number}|undefined):undefined;
  if(key&&pd?.watts)return {model:key,watts:pd.watts,cls:pd.class??0,label:catalogLabel(key).label.replace(/ cameras?\b.*$/i,'').trim(),source:'datasheet'};}
 return {watts:12.95,cls:3,label:'generic IP camera',source:'generic'};
}
const ceil=Math.ceil;

const inCatalog=(kind:string,key:string)=>Boolean((applianceModels as Record<string,{key:string}[]>)[kind]?.some(x=>x.key===key));
function accessCandidates(req:RecRequest):string[]{
 const smb=req.tier==='small-business'||req.tier==='home',low=req.budget==='low',high=req.budget==='high',v=req.vendor;
 const pref=v==='juniper'?(low||smb?['ex2300-48p','ex4300-48p']:['ex4300-48p','ex2300-48p']):v==='aruba'?(low||smb?['cx6100-48g','cx6300m-48p']:['cx6300m-48p','cx6100-48g']):v==='mixed'?['fs-148f-poe']:
  smb?(low?['usw-pro-24-poe','c9200l-24p-4x']:['c9200l-24p-4x','c9300-48p']):high?['c9300x-48hx','c9300-48p']:low?['c9200l-24p-4x','c9300-48p']:['c9300-48p','c9300x-48hx'];
 const all=[...pref,'c9300-48p','ex4300-48p','cx6300m-48p','c9200l-24p-4x'].filter((k,i,a)=>a.indexOf(k)===i&&inCatalog('switch',k));
 return req.redundancy==='full'?all.filter(k=>modelSpec(k).psus>=2):all;
}
const apFor=(req:RecRequest)=>{const c=req.vendor==='aruba'?'ap-635':req.vendor==='mixed'?'fap-231f':req.budget==='low'&&(req.tier==='small-business'||req.tier==='home')?'u6-pro':'cw9166i';return inCatalog('ap',c)?c:'cw9166i';};
/** An alternative model and what you trade for it. The UI already prints the model's name, so a tradeoff that
    starts with the same name is trimmed to the part that differs. */
const alt=(key:string,tradeoff:string)=>{
 const label=(()=>{try{return modelSpec(key).label;}catch{return '';}})();
 let t=tradeoff.trim();
 const head=/[:—–]/.test(t)?t.split(/[:—–]/)[0]:(t.match(/^[^.,;]+?(?=\s+(?:for|with|when|in|—)\b)/)?.[0]??'');
 const tok=(x:string)=>x.toLowerCase().replace(/[^a-z0-9]+/g,' ').trim().split(' ').filter(Boolean);
 const lab=new Set(tok(label).concat(tok(key)));const ht=tok(head);
 // "<the model's own name>: the real difference" → keep only the difference
 if(ht.length&&ht.length<=12&&ht.filter(w=>lab.has(w)).length>=Math.ceil(ht.length*0.6)){
  const rest=t.slice(head.length).replace(/^\s*[:—–-]\s*/,'');
  if(rest.length>=16)t=rest; // a trim that leaves only a fragment says less than the repetition it removes
 }
 return {model:key,tradeoff:t?t[0].toUpperCase()+t.slice(1):tradeoff};
};
const typicalHome=(s:ModelSpec)=>s.typicalW;
const spec=(k:string)=>modelSpec(k);

/** Catalog kind and display label of a model key (never guessed from a default kind). */
export function catalogLabel(key:string):{kind:string;label:string}{
 for(const [kind,list] of Object.entries(applianceModels as Record<string,{key:string;brand:string;model:string}[]>)){const m=list.find(x=>x.key===key);if(m)return {kind,label:`${m.brand} ${m.model.split(' · ')[0]}`};}
 if(isReference(key))return {kind:'switch',label:modelSpec(key,'switch').label.split(' · ')[0]};
 return {kind:'other',label:key};
}
const labelled=(r:Recommendation):Recommendation=>({...r,items:r.items.map(it=>{const c=catalogLabel(it.model);return {...it,kind:c.kind,label:c.label,title:`${it.qty}× ${c.label}`,alternatives:it.alternatives.map(a=>({...a,label:catalogLabel(a.model).label}))};})});
export function recommendEquipment(req:RecRequest):Recommendation{return labelled(recommendEquipmentRaw(req));}
function recommendEquipmentRaw(req:RecRequest):Recommendation{
 const items:RecItem[]=[],assumptions:string[]=[],limitations:string[]=[],tips:string[]=[];
 const U=Math.max(0,Math.round(req.users)),g=Math.max(20,req.growthPct??20),grow=(n:number)=>ceil(n*(1+g/100));
 const wired=Math.round(U*(req.wiredPerUser??1)),phones=req.voice?U:0,cameras=Math.max(0,req.cameras??0),aps=req.wifi?apCountFor(U).aps:0,servers=Math.max(0,req.servers??0);
 const cam=cameraFor(req.vendor),apModel=apFor(req);
 // the switch budget is spent in PSE class watts, not in device draw (audit A306)
 const need=poeNeed([{what:spec(apModel).label,n:aps,pdEach:AP_W[apModel]??25.5,cls:PD_CLASS[apModel]},{what:'IP phone',n:phones,pdEach:PHONE_W,cls:PD_CLASS['cp-8841']},{what:cam.label,n:cameras,pdEach:cam.watts,cls:cam.cls}]);
 const poe=need.pseW;
 const accessPortsNeed=grow(wired+phones+aps+cameras);
 const pair=req.redundancy==='none'?1:2,full=req.redundancy==='full';
 assumptions.push(`Growth headroom ${g} % on every port count (minimum 20 %).`,`Wi-Fi sized at about ${AP_RULE.perAp.normal} clients per AP and ${AP_RULE.clientsPerUser} devices per person (${aps} AP${aps===1?'':'s'} for ${U} users); dense spaces (lecture halls, events) need more.`);
 if(cameras)assumptions.push(cam.source==='datasheet'?`${cam.label} cameras budgeted at ${cam.watts} W each (802.3af class ${cam.cls}, datasheet).`:`IP cameras budgeted at 12.95 W each (a generic 802.3af class 3 camera: 15.4 W reserved at the switch); pick a camera model to use its datasheet class.`);
 if(req.voice)assumptions.push(`One ${spec('cp-8841').label} per user at ${PHONE_W} W PoE (802.3af class 2 per the data sheet: 7 W reserved at the switch).`);
 assumptions.push('Firewall throughput, licence tiers, stacking bandwidth and routing feature sets are not in the lab model data — check vendor datasheets before ordering.','No prices are given; add yours in the project price list to cost the design.');
 const tier=req.tier;
 if(tier==='datacenter')return dc(req,{items,assumptions,limitations,tips,needs:{accessPorts:0,poeW:0,aps:0,phones:0,cameras:0,growthPct:g}});
 if(tier==='home'&&inCatalog('router','archer-ax55')){
  // home-class kit: ISP ONT/modem → consumer Wi-Fi router (+ small PoE switch / extra AP only when needed)
  const rt=spec('archer-ax55'),lan=Math.max(0,rt.rj45-1),wiredNeed=grow(wired+phones+cameras);
  if(inCatalog('router','nokia-g-010g-p'))items.push({role:'Fibre ONT (usually supplied by the ISP)',model:'nokia-g-010g-p',qty:1,why:`Terminates the ISP's fibre and hands Ethernet to the router (${spec('nokia-g-010g-p').rj45} RJ-45 port in the lab data); many ISPs supply and own it.`,alternatives:[]});
  items.push({role:'Wi-Fi router (gateway)',model:'archer-ax55',qty:1,why:`One box for a home: Wi-Fi 6, NAT, firewall and DHCP, with ${lan} LAN ports and 1 WAN port (lab data) — about ${typicalHome(rt)} W.`,alternatives:[...(inCatalog('router','udm-pro')?[alt('udm-pro','UniFi Dream Machine Pro: rack-mount security gateway with VLANs and IDS for a prosumer/home office; no built-in Wi-Fi.')]:[]),alt('fortigate-100f','FortiGate 100F: business firewall — far more than a home needs.')]});
  const poeNeeded=cameras>0||phones>0||U>8;
  if(wiredNeed>lan||poeNeeded){const sw=inCatalog('switch','usw-pro-24-poe')?'usw-pro-24-poe':'c9200l-24p-4x',ss=spec(sw);items.push({role:'Small PoE switch',model:sw,qty:Math.max(1,ceil(wiredNeed/ss.rj45)),why:`${wiredNeed} wired devices with growth exceed the router's ${lan} LAN ports${poeNeeded?` and ${Math.round(poe)} W of PoE is needed (this switch has ${ss.poeW} W)`:''}.`,alternatives:sw==='usw-pro-24-poe'?[alt('c9200l-24p-4x',`Catalyst 9200L: ${spec('c9200l-24p-4x').poeW} W PoE, business-grade, managed CLI.`)]:[]});}
  if(U>8){const a=inCatalog('ap','u6-pro')?'u6-pro':'cw9166i';items.push({role:'Extra Wi-Fi AP (coverage)',model:a,qty:apCountFor(U).aps,why:`The router's Wi-Fi covers a small home; ${U} users or more floors need a wired AP (${AP_W[a]??25.5} W PoE).`,alternatives:[]});}
  assumptions.push('Home routers forward between their LAN ports in hardware; the lab models the LAN through a switch port, so the built map shows a small switch even when the router has enough LAN ports.');
  tips.push('Put smart-home gadgets on the guest/IoT network; keep the router firmware updated.');
  return {items,assumptions,limitations:U>15?[`${U} users is more than a home design handles well; consider the small-business tier.`]:[],tips,needs:{accessPorts:wiredNeed,poeW:Math.round(poe),aps:U>8?apCountFor(U).aps:0,phones,cameras,growthPct:g}};
 }
 // ---------------- access switching: enough ports and PoE with headroom
 let best:{key:string;n:number}|undefined;
 for(const k of accessCandidates(req)){const s=spec(k);if(!s.rj45)continue;
  let n=Math.max(1,ceil(accessPortsNeed/s.rj45));
  if(s.poeW)while(poe>0&&!poeFits(need,n*s.poeW).ok)n++;
  if(!best||(tier==='home'||tier==='small-business'?n*s.rj45<best.n*spec(best.key).rj45:false))best={key:k,n};
  if(tier!=='home'&&tier!=='small-business')break;
 }
 const acc=best!,as=spec(acc.key),accPoe=acc.n*(as.poeW??0);
 items.push({role:'PoE access switch',model:acc.key,qty:acc.n,why:`${accessPortsNeed} edge ports needed (${wired} wired, ${phones} phones, ${aps} APs, ${cameras} cameras + ${g} % growth): ${acc.n} × ${as.label} give ${acc.n*as.rj45} RJ-45 ports and ${accPoe} W of PoE for the ${need.pseW} W those devices reserve (${need.pdW} W of actual draw) of APs/phones/cameras.`,
  alternatives:[
   ...(acc.key!=='c9200l-24p-4x'?[alt('c9200l-24p-4x',`${spec('c9200l-24p-4x').rj45} ports, ${spec('c9200l-24p-4x').poeW} W PoE, ${spec('c9200l-24p-4x').psus} PSU — cheaper access line; vendor positions it with less stacking bandwidth and a reduced L3 feature set.`)]:[]),
   ...(acc.key!=='c9300-48p'?[alt('c9300-48p',`${spec('c9300-48p').rj45} ports, ${spec('c9300-48p').poeW} W PoE, ${spec('c9300-48p').psus} PSU bays, 10G uplink module — the enterprise access workhorse.`)]:[]),
   ...(acc.key!=='ex4300-48p'?[alt('ex4300-48p',`Juniper: ${spec('ex4300-48p').poeW} W PoE (highest in this catalog) — best when many APs/cameras hang off one switch.`)]:[]),
   ...(acc.key!=='cx6300m-48p'?[alt('cx6300m-48p',`HPE Aruba: ${spec('cx6300m-48p').poeW} W PoE with SFP28 uplinks.`)]:[]),
  ]});
 {const fit=poeFits(need,accPoe);if(!fit.ok)limitations.push(`PoE: ${fit.detail} — above the ${Math.round(HEADROOM*100)} % headroom rule (${POE_HEADROOM_WHY}). Add a switch or a second PSU.`);}
 assumptions.push(poeExplain(need));
 if(full&&as.psus>=2)tips.push(`Order the second PSU for each ${as.label}: the model has ${as.psus} bays and one feed should be able to fail.`);
 // ---------------- gateway / core
 const fw=tier==='home'||tier==='small-business'?(req.vendor==='mixed'||req.vendor==='juniper'||req.vendor==='aruba'?'fortigate-100f':req.budget==='low'&&inCatalog('router','udm-pro')?'udm-pro':'fpr-1140'):(req.wanMbps??1000)>2000||req.budget==='high'?'pa-3220':'fortigate-100f';
 const fwN=full&&tier!=='home'?2:1;
 items.push({role:tier==='home'?'Internet gateway / firewall':'Internet firewall',model:fw,qty:fwN,why:`${tier==='home'||tier==='small-business'?'Does NAT, firewalling, DHCP and (small sites) inter-VLAN routing in one box':'Stateful inspection and NAT at the internet edge'}${fwN===2?'; two so one can fail or reboot without cutting the internet':''}. It has ${spec(fw).rj45} RJ-45 and ${spec(fw).sfp+spec(fw).sfp28} SFP ports in the lab data.`,
  alternatives:['fortigate-100f','fpr-1140','pa-3220',...(inCatalog('router','udm-pro')&&(tier==='small-business'||tier==='home')?['udm-pro']:[])].filter(k=>k!==fw).map(k=>alt(k,`${spec(k).label}: ${spec(k).rj45}× RJ-45, ${spec(k).sfp} SFP/SFP+ cages, ${spec(k).psus} PSU${spec(k).psus===1?'':'s'} (lab data).`))});
 if(req.wanMbps)assumptions.push(`WAN ${req.wanMbps} Mb/s: confirm the firewall's threat-inspection throughput on the vendor datasheet (not in lab data).`);
 if(tier==='commercial'||tier==='enterprise'){
  const core=req.budget==='low'?'c9500-48y4c':'c9500-48y4c',cs=spec(core);
  const blocks=tier==='enterprise'?Math.max(1,ceil(acc.n/16)):0;
  items.push({role:tier==='enterprise'?'Core switch':'Collapsed core / distribution',model:core,qty:pair,why:tier==='enterprise'?`Routed core with ${cs.sfp28} × 25G SFP28 and ${cs.qsfp} × 100G QSFP28 ports: one uplink from each of the ${blocks*pair} distribution switches, links to the firewalls and the other core${pair===2?'; a pair so either can fail':''}.`:`L3 gateway for every VLAN with ${cs.sfp28} × 25G SFP28 and ${cs.qsfp} × 100G QSFP28 ports — room for ${acc.n} access uplinks per core${pair===2?'; a pair so either can fail':''}.`,
   alternatives:[alt('qfx5120-48y',`Juniper QFX5120-48Y: ${spec('qfx5120-48y').sfp28} × 25G + ${spec('qfx5120-48y').qsfp} × 100G — Junos shops.`),alt('cx-8325-jl625a',`HPE Aruba CX 8325: ${spec('cx-8325-jl625a').sfp28} × 25G + ${spec('cx-8325-jl625a').qsfp} × 100G — Aruba campus fabric.`)]});
  if(blocks)items.push({role:'Distribution L3 switch',model:core,qty:blocks*pair,why:`${blocks} building/floor block${blocks===1?'':'s'} of up to 16 access switches each, ${pair===2?'as pairs ':''}so a building can grow or fail without touching the others.`,alternatives:[alt('c9300-48p','Smaller blocks can use a C9300 with its 10G uplink module as distribution (fewer and slower uplink ports).')]});
  if(tier==='commercial'&&acc.n>cs.sfp28-4)limitations.push(`${acc.n} access uplinks exceed the ${cs.sfp28} SFP28 ports per core — use the Enterprise tier (distribution blocks).`);
  if(tier==='enterprise'&&ceil(acc.n/blocks)>cs.sfp28-4)limitations.push('Too many access switches per distribution block for its SFP28 ports — add blocks.');
 }
 // ---------------- wireless, phones, servers, branches
 if(aps){assumptions.push(`${spec(apModel).label} PoE draw ${AP_W[apModel]??25.5} W: ${AP_W_SOURCE[apModel]??'figure to confirm against the data sheet'}.`);}
 if(aps)items.push({role:'Wi-Fi access point',model:apModel,qty:aps,why:`${apRuleWhy()}. Each AP draws ${AP_W[apModel]??25.5} W (802.3at class ${poeClassFor(AP_W[apModel]??25.5,PD_CLASS[apModel]).cls}, so the switch reserves ${pseWattsFor(AP_W[apModel]??25.5,PD_CLASS[apModel])} W per port) — use a PoE+ port, Cat6A for multigigabit models.`,alternatives:['cw9166i','ap-635','fap-231f','u6-pro'].filter(k=>k!==apModel&&inCatalog('ap',k)).map(k=>alt(k,`${spec(k).label}: ${AP_W[k]} W PoE${k==='u6-pro'?' — lowest cost, UniFi controller':k==='fap-231f'?' — managed from a FortiGate':k==='ap-635'?' — Aruba Central / controller':' — Catalyst / Meraki management'}.`))});
 if(phones)items.push({role:'IP phone',model:'cp-8841',qty:phones,why:`One per user on a voice VLAN, ${PHONE_W} W PoE each.`,alternatives:[]});
 if(servers){const sv=req.budget==='low'?'r660':'r760',ss=spec(sv);items.push({role:'Server',model:sv,qty:servers,why:`${ss.label}: ${ss.sfp28} × 25G SFP28 and ${ss.rj45} × RJ-45 data ports — connect it at 10/25G to the core/server switch, not to a 1G access port.`,alternatives:[alt(sv==='r660'?'r760':'r660',sv==='r660'?'2U R760: more drive and PCIe space, higher power.':`1U R660: half the rack space, ${spec('r660').typicalW} W typical vs ${ss.typicalW} W.`),alt('dl380-g11','HPE ProLiant DL380 Gen11 (2U) for HPE estates.')]});}
 const sites=Math.max(1,req.sites??1);
 if(sites>1)items.push({role:'Branch router',model:'c8300-2n2s-4t2x',qty:sites-1,why:`WAN edge for each of ${sites-1} branch${sites>2?'es':''}: ${spec('c8300-2n2s-4t2x').rj45} × RJ-45 and ${spec('c8300-2n2s-4t2x').sfp} × SFP+ for the WAN circuit and LAN trunk.`,alternatives:[alt('mx204','Juniper MX204: 100G-class router — oversized for most branches.')]});
 // ---------------- limitations and tips
 if(tier==='home'&&U>15)limitations.push(`${U} users is more than a home design handles well; consider the small-business tier.`);
 if(tier==='small-business'&&U>50)limitations.push('Past ~50 users a firewall doing router-on-a-stick becomes the inter-VLAN bottleneck — move routing to an L3 core.');
 if(req.redundancy==='none'&&tier!=='home')limitations.push('No redundancy: the firewall and core are single points of failure.');
 if(!items.some(i=>i.role.includes('core'))&&tier==='commercial')limitations.push('Commercial sites normally need an L3 core.');
 tips.push('Put PoE switches at the edge for APs, phones and cameras; keep routing (SVIs) on the core/distribution switches.','Bundle every switch-to-switch uplink pair with LACP so both links carry traffic.','Enable PortFast and BPDU guard on edge ports; put phones in a voice VLAN with QoS (DSCP EF).');
 return {items,assumptions,limitations,tips,needs:{accessPorts:accessPortsNeed,poeW:Math.round(poe),aps,phones,cameras,growthPct:g}};
}

function dc(req:RecRequest,r:Recommendation):Recommendation{
 const racks=Math.max(1,req.dcRacks??4),nic=req.serverNicG??(req.vendor==='meta-ocp'?100:25),spr=Math.max(1,ceil((req.servers??racks*8)/racks)),full=req.redundancy==='full',planes=req.redundancy==='none'?2:4;
 if(req.vendor==='meta-ocp'){
  const big=req.budget==='high',leaf=big?'wedge400':'wedge100s-32x',fab=big?'minipack2':'minipack',ls=spec(leaf),srv=spr>10?'tioga-pass':'yosemite-v3';
  r.items.push({role:'Rack switch (RSW)',model:leaf,qty:racks,why:`One per Open Rack: ${ls.qsfp} QSFP cages cover ${spr} server downlinks + ${planes} fabric uplinks with ${Math.max(0,ls.qsfp-spr-planes)} spare.`,alternatives:[alt(big?'wedge100s-32x':'wedge400',big?'Wedge 100S-32X: 100G uplinks, lower power, half the uplink bandwidth.':'Wedge 400: 200G/400G uplinks for 2× the fabric bandwidth, more power.')]});
  r.items.push({role:'Fabric switch (one per plane)',model:fab,qty:planes,why:`${planes} planes: every RSW uplinks once to each, so losing one costs 1/${planes} of capacity; ${spec(fab).qsfp} ports serve up to ${spec(fab).qsfp} racks.`,alternatives:[alt(fab==='minipack'?'minipack2':'minipack',fab==='minipack'?'Minipack2: 200G ports for Wedge 400 RSWs.':'Minipack: 100G ports, lower power.')]});
  r.items.push({role:'Server',model:srv,qty:racks*spr,why:`${spec(srv).label}: 48 V busbar power in the rack and a 100G QSFP28 port on a short DAC to the RSW.`,alternatives:[alt(srv==='yosemite-v3'?'tioga-pass':'yosemite-v3',srv==='yosemite-v3'?'Tioga Pass (2 OU): twice as many per rack.':'Yosemite V3 (4 OU): multi-host sleds.')]});
  r.items.push({role:'ORv3 power shelf',model:'orv3-power-shelf',qty:racks,why:'Feeds the rear 48 V busbar for every sled in the rack.',alternatives:[]},{role:'ORv3 battery shelf',model:'orv3-bbu-shelf',qty:racks,why:'Rides through utility blips and generator start.',alternatives:[]});
  const ratio=spr*100/(planes*(big?200:100));
  if(ratio>3)r.limitations.push(`Oversubscription ${ratio.toFixed(1)}:1 at the RSW — add planes or use Wedge 400.`);
  r.tips.push('Keep east-west traffic inside the fabric: one /24 (or /64) per rack routed at the RSW, ECMP across all planes.','Use DAC inside the rack and duplex single-mode optics (CWDM4/FR4) to the fabric.');
 }else{
  // fully CLI-configurable fabric (NX-OS / EOS / Junos / AOS-CX): 25G servers on a 48×25G leaf, 100G servers on a 32/36×100G leaf
  const leaf:string=nic===100?(req.vendor==='mixed'&&inCatalog('switch','arista-7050cx3-32s')?'arista-7050cx3-32s':inCatalog('switch','nexus-9336c-fx2')?'nexus-9336c-fx2':'nexus-93180yc-fx3'):req.vendor==='mixed'&&inCatalog('switch','arista-7280sr3-48yc8')?'arista-7280sr3-48yc8':req.vendor==='juniper'?'qfx5120-48y':req.vendor==='aruba'?'cx-8325-jl625a':'nexus-93180yc-fx3',ls=spec(leaf),spines=full?4:2,srv=req.budget==='low'?'r660':'r760';
  r.items.push({role:'Leaf (TOR)',model:leaf,qty:racks,why:`${nic===100?`${ls.qsfp} × 100G QSFP28 ports (servers + uplinks)`:`${ls.sfp28} × 25G SFP28 server ports${nic===10?' (running at 10G with 10G optics/DACs)':''} and ${ls.qsfp} × 100G QSFP28 uplinks`} per leaf, configured from the CLI with an eBGP underlay.`,alternatives:[alt('qfx5120-48y',`Juniper QFX5120-48Y: ${spec('qfx5120-48y').qsfp} × 100G uplinks (more spines possible).`),alt('cx-8325-jl625a',`HPE Aruba CX 8325: ${spec('cx-8325-jl625a').qsfp} × 100G uplinks.`)]});
  const sp=req.vendor==='mixed'&&inCatalog('switch','arista-7050cx3-32s')?'arista-7050cx3-32s':inCatalog('switch','nexus-9336c-fx2')?'nexus-9336c-fx2':leaf,sps=spec(sp);
  r.items.push({role:'Spine',model:sp,qty:spines,why:`${spines} spines: each leaf uplinks once to each; a ${sps.label} spine has ${sps.qsfp} × 100G ports, so one spine layer serves up to ${sps.qsfp} leaves.`,alternatives:[...['nexus-9336c-fx2','arista-7050cx3-32s'].filter(k=>k!==sp&&inCatalog('switch',k)).map(k=>alt(k,`${spec(k).label}: ${spec(k).qsfp} × 100G ports — same spine role, different vendor and NOS.`)),...(spec('qfx5120-48y').qsfp>=sps.qsfp/2?[alt('qfx5120-48y',`${spec('qfx5120-48y').qsfp} × 100G uplinks — a spine only for a fabric of ${spec('qfx5120-48y').qsfp} leaves or fewer.`)]:[])]});
  r.items.push({role:'Border leaf',model:leaf,qty:1,why:'Peers with every spine and originates the default route; the edge router behind it connects the fabric to the internet.',alternatives:[]},{role:'Edge router',model:'c8300-2n2s-4t2x',qty:1,why:'Internet edge for the fabric: NAT and the ISP hand-off on 10G SFP+ (add a firewall pair in production).',alternatives:[alt('mx204','Juniper MX204: 100G-class edge router for large DC internet circuits.')]});
  if(full)r.tips.push('For server dual-homing add a second leaf per rack (vPC / MC-LAG / EVPN multihoming); the plan builds one leaf per rack.');
  r.items.push({role:'Management switch + NMS',model:'c9300-48p',qty:1,why:'Management network for the NMS (NTP, syslog, SNMP, SSH jump host); production fabrics wire every switch mgmt0 port here.',alternatives:[]});
  r.items.push({role:'Server',model:srv,qty:racks*spr,why:`${spec(srv).label} with ${spec(srv).sfp28} × 25G SFP28 on short DACs to the leaf.`,alternatives:[alt(srv==='r660'?'r760':'r660',srv==='r660'?'R760 (2U): more expansion.':'R660 (1U): denser.')]});
  if(racks+1>sps.qsfp)r.limitations.push(`${racks+1} leaves exceed the ${sps.qsfp} spine ports of this model — add a super-spine tier or split into pods.`);
  {const down=spr*nic,up=planes*100;r.assumptions.push(`Leaf oversubscription ${down} G of servers (${spr} × ${nic}G) : ${up} G of uplinks (${planes} × 100G) = ${(down/up).toFixed(2)}:1${down>up?' — add spine uplinks or split racks for a non-blocking fabric':''}.`);}
  if(nic===10)r.assumptions.push('10G server NICs: the leaf\'s SFP28 cages take 10G SFP+ SR optics or 10G DACs and the link runs at 10G (the simulator negotiates the optic/NIC speed), so server bandwidth and oversubscription use 10G per server.');
  r.tips.push('Run ECMP (BGP or OSPF) across every spine; use jumbo frames for storage traffic.');
 }
 r.assumptions.push(`${spr} servers per rack across ${racks} racks.`);
 return r;
}

/** Questions for the equipment advisor (requirements-first, beginner wording). */
export const planRequirementsQuestions:{id:keyof RecRequest;label:string;help:string;kind:'number'|'boolean'|'choice';choices?:{value:string;label:string}[];default:unknown}[]=[
 {id:'users',label:'How many people?',help:'Sets switch ports, Wi-Fi APs and phones.',kind:'number',default:25},
 {id:'wifi',label:'Wi-Fi?',help:`About one AP per ${AP_RULE.perAp.normal} clients (${AP_RULE.clientsPerUser} devices per person) as a planning rule of thumb, powered by PoE; confirm with a survey.`,kind:'boolean',default:true},
 {id:'voice',label:'Desk phones (VoIP)?',help:'Adds phones and PoE budget.',kind:'boolean',default:true},
 {id:'cameras',label:'Security cameras',help:'PoE cameras on their own VLAN.',kind:'number',default:0},
 {id:'servers',label:'Servers',help:'On-site servers connect at 10/25G.',kind:'number',default:1},
 {id:'redundancy',label:'Redundancy',help:'none = cheapest; full = pairs everywhere and dual PSUs.',kind:'choice',choices:[{value:'none',label:'None'},{value:'basic',label:'Basic'},{value:'full',label:'Full'}],default:'basic'},
 {id:'growthPct',label:'Growth headroom (%)',help:'Extra ports to leave free (at least 20 %).',kind:'number',default:20},
 {id:'wanMbps',label:'Internet / WAN speed (Mb/s)',help:'Used to size the firewall and check bandwidth per user.',kind:'number',default:1000},
];

/** Map a planner request onto the advisor's requirements. */
/** The advisor reasons about hardware families; an SD-WAN edge vendor maps onto the family it belongs to. */
const ADVISOR_VENDOR:Record<string,RecRequest['vendor']|undefined>={fortinet:undefined,meraki:'cisco'};
export function requestToRequirements(r:import('./types.ts').PlanRequest):RecRequest{
 return {tier:r.tier==='data-center'?'datacenter':r.tier,users:r.users,wiredPerUser:r.users?(r.wiredDevices??r.users)/r.users:1,wifi:r.wifi,voice:r.voip,cameras:r.cameras??0,servers:r.tier==='data-center'?(r.racks??4)*(r.serversPerRack??8):r.servers,sites:r.sites??1,
  redundancy:r.redundancy==='high'?'full':r.redundancy,...(r.internetMbps?{wanMbps:r.internetMbps}:{}),vendor:ADVISOR_VENDOR[r.vendor??'']??r.vendor as RecRequest['vendor'],growthPct:r.growthPct??20,budget:r.budget==='medium'||!r.budget?'mid':r.budget,dcRacks:r.racks??4,serverNicG:r.vendor==='meta-ocp'?100:25};
}
