/* Pure helpers over the datasheet capability model: lookup, feature support, live limit checks, datasheet tables,
   comparisons and realistic `show version` / `show platform` / `show license` text for the CLI. */
import {catalog,ports as devicePorts,type Board,type Device} from '../board.ts';
import {panelSpec,type Jack} from '../panels.ts';
import {psuBays,type PsuBay} from '../hardware.ts';
import {portOptic} from '../cabling.ts';
import {QSFP_OPTICS,isQsfpOptic} from '../optics.ts';
import {physicalPortForSlot} from '../physicalPorts.ts';
import {portMedium} from '../board.ts';
import {moduleOfPort,moduleInstalled,moduleSlots} from '../anatomy.ts';
import {stackChain} from '../stacking.ts';
import {wifiAssociations} from '../net/topology.ts';
import type {NetRuntime} from '../net/types.ts';
import {SPECS} from './data.ts';
import {slotModule,opticType} from '../opticsCatalog.ts';
import {runningImage,shortVer,uptimeText,fwState} from '../cli/firmware.ts';
import {psuSpec} from '../psuSpec.ts';
import {FEATURES,FEATURE_ALIASES} from './features.ts';
import type {DeviceSpec,PortGroup,PoeStd,Connector} from './types.ts';
export {SPECS,FEATURES};
export {TEAM_LIFT_KG,PHYSICAL} from './physical.ts';
import {TEAM_LIFT_KG} from './physical.ts';
/** Handling info for procedures: weight to lift (shipping weight, or loaded when asked), the two-person rule and the rail kit. */
export function liftInfo(d:D|string,o:{loaded?:boolean}={}):{weightKg?:number;teamLift:boolean;mechanicalLift:boolean;rails?:string;note?:string;approx:boolean}{
 const s=typeof d==='string'?specByKey(d):specFor(d);if(!s)return {teamLift:false,mechanicalLift:false,approx:true};
 const w=o.loaded?(s.weightKgLoaded??s.weightKg):s.weightKg;const approx=s.confidence==='approx'||Boolean(s.approx?.includes('weightKg'));
 return {weightKg:w,teamLift:(w??0)>=TEAM_LIFT_KG,mechanicalLift:(w??0)>=55,rails:s.rails,note:s.weightNote,approx};
}
export type {DeviceSpec,PortGroup,PoeStd,Connector};
export type {FeatureEntry,Confidence,OsFamily} from './types.ts';

type D=Pick<Device,'kind'|'modelKey'|'reference'>;
/** Model each kind falls back to when a device carries no modelKey (same defaults as panels/power). */
export const KIND_DEFAULT:Record<Device['kind'],string>={switch:'c9300-48p',router:'c8300-2n2s-4t2x',server:'r760',firewall:'fpr-1140',patch:'cch-01u',workstation:'precision-5680',ap:'cw9166i',phone:'cp-8841',power:'orv3-power-shelf'};
/** Spec key of a device: chassis reference, then modelKey, then the kind default. */
export const specKey=(d:D):string=>d.reference??d.modelKey??KIND_DEFAULT[d.kind];
const norm=(k:string)=>k.toLowerCase().replace(/^(dcs|ccs|n9k|ws)-/,'').replace(/[^a-z0-9]/g,'');
let ALIAS:Map<string,string>|undefined;
/** Spec record for a catalog key: exact key, a spec's `keys` alias, or the same key ignoring punctuation/vendor prefixes. */
export function specByKey(key:string|undefined):DeviceSpec|undefined{
 if(!key)return;if(SPECS[key])return SPECS[key];
 if(!ALIAS){ALIAS=new Map();for(const [k,s] of Object.entries(SPECS)){ALIAS.set(norm(k),k);for(const a of s.keys??[])ALIAS.set(norm(a),k);}}
 const hit=ALIAS.get(norm(key));return hit?SPECS[hit]:undefined;
}
export function specFor(d:D):DeviceSpec|undefined{return specByKey(d.reference)??specByKey(d.modelKey)??SPECS[KIND_DEFAULT[d.kind]];}

/* ───────── feature support ───────── */
export const featureKey=(f:string):string=>{const k=f.trim().toLowerCase();return FEATURE_ALIASES[k]??(Object.hasOwn(FEATURES,k)?k:k.replace(/\s+/g,'-'));};
export type FeatureSupport={supported:boolean;licence?:string;note?:string;approx?:boolean;lab?:string};
export function featureSupport(d:D|string,feature:string):FeatureSupport{
 const s=typeof d==='string'?specByKey(d):specFor(d),k=featureKey(feature),label=FEATURES[k]??feature;
 if(!s)return {supported:false,note:'No datasheet record for this model.'};
 const e=s.features?.[k];
 if(!e&&k==='poe'){const all=[...(s.ports??[]),...(s.uplinkModules?.find(m=>m.pid===s.modelledModule)?.ports??[])].filter(g=>g.poe);
  if(all.length){const n=all.reduce((a,g)=>a+g.count,0),stds=[...new Set(all.map(g=>g.poe))].join(' / '),b=s.poeBudgetW?Math.max(...Object.values(s.poeBudgetW)):undefined;
   return {supported:true,note:`${n} PoE port${n>1?'s':''} (${stds})${b?`, up to ${b} W budget`:''}${s.poeNote?` — ${s.poeNote}`:''}`};}
  if(s.pd)return {supported:false,note:`Powered device (Class ${s.pd.class}, ${s.pd.watts} W) — it consumes PoE but does not supply it.`};
  return {supported:false,note:`${s.model} has no PoE ports.`};}
 if(!e&&k==='stacking'&&s.stack)return {supported:!/virtual/i.test(s.stack.technology),note:`${s.stack.technology}, up to ${s.stack.members} members${s.stack.bandwidthGbps?` at ${s.stack.bandwidthGbps} Gb/s`:''}`};
 if(!e)return {supported:false,note:`${label} is not listed in the ${s.vendor} ${s.model} datasheet.`};
 return {supported:e.s!=='no',...(e.s==='licence'?{licence:e.licence}:{}),...(e.note?{note:e.note}:{}),...(e.approx?{approx:true}:{}),...(e.lab?{lab:e.lab}:{})};
}

/* ───────── ports ───────── */
const POE_RANK:Record<PoeStd,number>={'802.3af':1,'802.3at':2,'802.3bt-t3':3,UPOE:3,'802.3bt-t4':4,'UPOE+':4};
const POE_W:Record<PoeStd,number>={'802.3af':15.4,'802.3at':30,'802.3bt-t3':60,UPOE:60,'802.3bt-t4':90,'UPOE+':90};
export const poeRank=(p?:PoeStd)=>p?POE_RANK[p]:0;
/** Port groups the faceplate models, fixed ports first then the modelled uplink module. */
export function modelledGroups(s:DeviceSpec):PortGroup[]{
 const mod=s.modulesCounted?undefined:s.uplinkModules?.find(m=>m.pid===s.modelledModule);
 return [...(s.ports??[]),...(mod?.ports??[])].filter(g=>g.faceplate!==false&&!g.passive);
}
const jackConn=(j:Jack):string=>j.conn==='management'?'RJ45':j.conn;
/** Simulated data jacks in panel order. */
export const dataJacks=(d:D):Jack[]=>{const p=panelSpec(d) as ReturnType<typeof panelSpec>&{rearJacks?:Jack[]};return [...p.jacks,...(p.rearJacks??[])].filter(j=>j.slot&&j.slot!=='Mgmt0'&&(j.conn as string)!=='STACK'&&!/passes through to front/.test(j.label));}; // an MPO adapter's rear side is the same adapter as its front
/** Dedicated stacking connectors drawn on the faceplate (not data ports). */
export const stackJacks=(d:D):Jack[]=>{const p=panelSpec(d) as ReturnType<typeof panelSpec>&{rearJacks?:Jack[]};return [...p.jacks,...(p.rearJacks??[])].filter(j=>(j.conn as string)==='STACK');};
/** Spec port group that a simulator slot belongs to (matched by connector and faceplate order). */
export function portGroupFor(d:D,slot:string):PortGroup|undefined{
 const s=specFor(d);if(!s)return;const jacks=dataJacks(d),j=jacks.find(x=>x.slot===slot);if(!j)return;
 const conn=jackConn(j),idx=jacks.filter(x=>jackConn(x)===conn).indexOf(j);
 let n=0;for(const g of modelledGroups(s).filter(g=>(g.faceplateAs??g.connector)===conn)){n+=g.count;if(idx<n)return g;}
}
/** Connector counts the spec says the faceplate should show vs what panels.ts draws. */
export function faceplateCounts(d:D):{spec:Record<string,number>;panel:Record<string,number>}{
 const s=specFor(d),spec:Record<string,number>={},panel:Record<string,number>={};
 for(const g of s?modelledGroups(s):[]){const c=g.faceplateAs??g.connector;spec[c]=(spec[c]??0)+g.count;}
 for(const j of dataJacks(d)){const c=jackConn(j);panel[c]=(panel[c]??0)+1;}
 return {spec,panel};
}

/* ───────── live limit checks ───────── */
export type LimitIssue={id:string;severity:'critical'|'warning'|'info';title:string;detail:string;limit:number;actual:number;fix:string};
type IfX={mtu?:number;channelGroup?:{id:number};standby?:Record<string,unknown>;nat?:string;portSecurity?:unknown;voiceVlan?:number};
const fmt=(n:number)=>n.toLocaleString('en-US');
/** PoE budget (W) for the PSUs currently healthy in the device. */
export function poeBudgetFor(d:Device,s=specFor(d)):number|undefined{
 const t=s?.poeBudgetW;if(!t)return;const keys=Object.keys(t).map(Number).sort((a,b)=>a-b);
 const bays=psuBays(d),ok=bays.length?bays.filter(b=>b.ok).length:1;if(!ok)return 0;
 const k=[...keys].reverse().find(x=>x<=ok)??keys[0];return t[k];
}
export function checkLimits(board:Board,d:Device,rt?:NetRuntime):LimitIssue[]{
 const s=specFor(d),out:LimitIssue[]=[];if(!s)return out;
 const n=d.net??{},model=`${s.vendor} ${s.model}`,push=(x:LimitIssue)=>out.push(x);
 const ifaces=Object.entries(n.ifaces??{}) as [string,IfX][];
 // VLANs
 const vl=new Set<number>();for(const k of Object.keys(n.vlans??{}))vl.add(Number(k));for(const k of Object.keys(n.svis??{}))vl.add(Number(k));
 for(const p of Object.values(d.portProfiles??{}))if(p.mode==='access')vl.add(p.vlan);for(const [,f] of ifaces)if(f.voiceVlan)vl.add(f.voiceVlan);
 if(s.vlansMax!==undefined&&vl.size>s.vlansMax)push({id:'vlans',severity:'critical',title:`${vl.size} VLANs configured — ${model} supports ${fmt(s.vlansMax)}`,detail:`The datasheet limit for active VLANs is ${fmt(s.vlansMax)}; extra VLANs will not be created in hardware.`,limit:s.vlansMax,actual:vl.size,fix:'Prune unused VLANs or move them to a larger distribution/core switch.'});
 if(s.vlanIdRange){const [lo,hi]=s.vlanIdRange;for(const v of vl){const reserved=s.reservedVlans?.find(([a,b])=>v>=a&&v<=b);
  if(v<lo||v>hi)push({id:`vlan-id:${v}`,severity:'critical',title:`VLAN ${v} is outside ${lo}–${hi}`,detail:`${model} accepts VLAN IDs ${lo}–${hi}.`,limit:hi,actual:v,fix:`Renumber VLAN ${v} inside ${lo}–${hi}.`});
  else if(reserved)push({id:`vlan-id:${v}`,severity:'warning',title:`VLAN ${v} is reserved on ${s.osFamily??'this OS'}`,detail:`IDs ${reserved[0]}–${reserved[1]} are reserved on ${model}.`,limit:reserved[0]-1,actual:v,fix:'Pick a VLAN ID outside the reserved block.'});}}
 // SVIs
 const svis=Object.keys(n.svis??{}).length;
 if(s.svisMax!==undefined&&svis>s.svisMax)push({id:'svis',severity:'critical',title:`${svis} SVIs — limit ${fmt(s.svisMax)}`,detail:`${model} supports ${fmt(s.svisMax)} switched virtual interfaces.`,limit:s.svisMax,actual:svis,fix:'Consolidate SVIs or route on a core switch.'});
 // routes
 const routes=rt?rt.routes(board,d.id).filter(r=>r.code!=='L').length:(n.routes?.length??0);
 if(s.ipv4Routes!==undefined&&routes>s.ipv4Routes)push({id:'routes',severity:'critical',title:`${fmt(routes)} IPv4 routes — hardware holds ${fmt(s.ipv4Routes)}`,detail:'Routes beyond the TCAM/FIB size are punted to the CPU or dropped.',limit:s.ipv4Routes,actual:routes,fix:'Summarise routes, use a default route, or move routing to a higher-scale platform.'});
 // MAC
 if(rt&&s.macEntries!==undefined){const macs=rt.macTable(board,d.id).length;if(macs>s.macEntries)push({id:'mac',severity:'critical',title:`${fmt(macs)} MAC addresses — table holds ${fmt(s.macEntries)}`,detail:'When the MAC table is full, unknown unicast floods every port in the VLAN.',limit:s.macEntries,actual:macs,fix:'Split the L2 domain or use a switch with a larger MAC table.'});}
 // ACL entries
 const aces=Object.values(n.acls??{}).reduce((a,x)=>a+x.rules.length,0);
 if(s.aclEntries!==undefined&&aces>s.aclEntries)push({id:'acl',severity:'critical',title:`${fmt(aces)} ACL entries — TCAM holds ${fmt(s.aclEntries)}`,detail:`${model} has ${fmt(s.aclEntries)} security ACL entries.`,limit:s.aclEntries,actual:aces,fix:'Use object groups/summarised prefixes, or move policy to a firewall.'});
 // LAGs
 const lag=new Map<number,number>();for(const [,f] of ifaces)if(f.channelGroup)lag.set(f.channelGroup.id,(lag.get(f.channelGroup.id)??0)+1);
 if(s.lagGroups!==undefined&&lag.size>s.lagGroups)push({id:'lag-groups',severity:'critical',title:`${lag.size} port-channels — limit ${s.lagGroups}`,detail:`${model} supports ${s.lagGroups} LAG groups.`,limit:s.lagGroups,actual:lag.size,fix:'Remove unused port-channels.'});
 if(s.lagMembersMax!==undefined)for(const [id,c] of lag)if(c>s.lagMembersMax)push({id:`lag-members:${id}`,severity:'critical',title:`Port-channel ${id} has ${c} members — max ${s.lagMembersMax}`,detail:`Only ${s.lagMembersMax} links can be active in one LAG on ${model}; extra members stay suspended/hot-standby.`,limit:s.lagMembersMax,actual:c,fix:`Keep at most ${s.lagMembersMax} members or move to faster links.`});
 // MTU
 const sysMtu=(n as {systemMtu?:number}).systemMtu;
 for(const [p,f] of [...ifaces,...(sysMtu?[['system',{mtu:sysMtu}] as [string,IfX]]:[])])if(s.jumboMtu!==undefined&&f.mtu&&f.mtu>s.jumboMtu)push({id:`mtu:${p}`,severity:'critical',title:`MTU ${f.mtu} on ${p} exceeds ${s.jumboMtu}`,detail:`${model} supports jumbo frames up to ${s.jumboMtu} bytes.`,limit:s.jumboMtu,actual:f.mtu,fix:`Set MTU ≤ ${s.jumboMtu}.`});
 // PoE class vs port standard, and total budget
 let poeDraw=0;
 for(const c of board.cables){const mine=c.a.device===d.id?c.a:c.b.device===d.id?c.b:undefined;if(!mine)continue;const far=c.a.device===d.id?c.b:c.a,peer=board.devices.find(x=>x.id===far.device);if(!peer)continue;
  const pd=specFor(peer)?.pd;if(!pd)continue;const grp=portGroupFor(d,mine.port);if(!grp||grp.connector!=='RJ45')continue;
  const have=poeRank(grp.poe),need=poeRank(pd.fullFunction),min=poeRank(pd.minimum);
  if(!grp.poe){push({id:`poe-class:${mine.port}`,severity:'critical',title:`${peer.name} needs PoE but ${mine.port} has none`,detail:`${specFor(peer)?.model} is a Class ${pd.class} PD (${pd.watts} W); this port of ${model} supplies no PoE.`,limit:0,actual:pd.watts,fix:'Move it to a PoE port or add a PoE injector.'});continue;}
  poeDraw+=Math.min(pd.watts,POE_W[grp.poe]);
  if(have<min)push({id:`poe-class:${mine.port}`,severity:'critical',title:`${peer.name}: ${grp.poe} port cannot run it (needs ≥ ${pd.minimum})`,detail:pd.reduced??`Class ${pd.class} PD needs ${pd.minimum}.`,limit:POE_W[grp.poe],actual:pd.watts,fix:`Use a ${pd.fullFunction} port.`});
  else if(have<need)push({id:`poe-class:${mine.port}`,severity:'warning',title:`${peer.name} runs in reduced-power mode on ${grp.poe}`,detail:`${specFor(peer)?.model} wants ${pd.fullFunction} (Class ${pd.class}). ${pd.reduced??''}`.trim(),limit:POE_W[grp.poe],actual:pd.watts,fix:`Connect it to an ${pd.fullFunction}/UPOE port (e.g. a multigigabit UPOE switch).`});
 }
 const budget=poeBudgetFor(d,s);
 if(budget!==undefined&&poeDraw>budget)push({id:'poe-budget',severity:'critical',title:`PoE demand ${Math.round(poeDraw)} W exceeds the ${budget} W budget`,detail:`With the PSUs installed now, ${model} can supply ${budget} W of PoE; lowest-priority ports will be denied power.`,limit:budget,actual:Math.round(poeDraw),fix:'Install the second / larger PSU, enable StackPower, or move PDs to another switch.'});
 // stacking
 if(d.kind==='switch'&&(d.stackOn||board.devices.some(x=>x.stackOn===d.id))){const chain=stackChain(board,d.id);const root=chain[0];
  if(!s.stack||/virtual/i.test(s.stack.technology)&&!d.stackBackplane)push({id:'stack',severity:'critical',title:`${model} cannot stack`,detail:featureSupport(d,'stacking').note??'No stacking support.',limit:1,actual:chain.length,fix:'Unstack it and use LAG/MLAG uplinks instead.'});
  else if(root?.id===d.id&&chain.length>s.stack.members)push({id:'stack',severity:'critical',title:`${chain.length} stack members — ${s.stack.technology} allows ${s.stack.members}`,detail:s.stack.note??'',limit:s.stack.members,actual:chain.length,fix:'Split into two stacks.'});
  else if(root&&root.id===d.id){const mixed=chain.find(x=>specKey(x)!==specKey(d)&&specFor(x)?.stack?.technology!==s.stack!.technology);if(mixed)push({id:'stack-mix',severity:'critical',title:`${mixed.name} cannot join a ${s.stack.technology} stack`,detail:`${specFor(mixed)?.model} uses ${specFor(mixed)?.stack?.technology??'no stacking'}.`,limit:0,actual:1,fix:'Stack only compatible models.'});}}
 // uplink modules
 for(const c of board.cables)for(const e of [c.a,c.b])if(e.device===d.id){const slot=moduleOfPort(d,e.port);if(slot&&!moduleInstalled(d,slot))push({id:`module:${slot}:${e.port}`,severity:'critical',title:`${e.port} is cabled but module ${slot} is not installed`,detail:`The port lives on the ${slot} module (${s.modelledModule??'uplink module'}), which is removed.`,limit:0,actual:1,fix:`Install ${s.modelledModule??'the module'} in ${slot}.`});}
 // features configured
 const used=new Map<string,string>();
 if(n.ospf)used.set('ospf','router ospf');if(n.bgp)used.set('bgp','router bgp');if(n.nat||ifaces.some(([,f])=>f.nat))used.set('nat','ip nat');
 if(ifaces.some(([,f])=>f.standby&&Object.keys(f.standby).length)||Object.values(n.svis??{}).some(v=>v.standby&&Object.keys(v.standby).length))used.set('hsrp','standby');
 if((n as {vrfs?:unknown}).vrfs)used.set('vrf','vrf definition');if(ifaces.some(([,f])=>f.portSecurity))used.set('port-security','switchport port-security');
 if(n.routes?.length)used.set('static','ip route');if(d.kind==='switch'&&(n.ipRouting||Object.values(n.svis??{}).some(v=>v.ip)))used.set('svi','interface vlan + ip routing');
 if(lag.size)used.set('lacp','channel-group');
 for(const f of n.features??[]){const k=featureKey(f==='vpc'?'mlag':f==='nv overlay'?'vxlan':f==='interface-vlan'?'svi':f);if(Object.hasOwn(FEATURES,k))used.set(k,`feature ${f}`);}
 if(s.features)for(const [k,cmd] of used){const fs=featureSupport(d,k);const label=FEATURES[k]??k;
  if(!fs.supported&&fs.lab)push({id:`feature:${k}`,severity:'info',title:`${label} is a lab stand-in on ${model}`,detail:`${cmd}: ${fs.note??''} ${fs.lab}`.trim(),limit:0,actual:1,fix:'Fine for the lab; production uses the real platform protocol.'});
  else if(!fs.supported)push({id:`feature:${k}`,severity:'critical',title:`${label} is configured but ${model} does not support it`,detail:`${cmd}: ${fs.note??'not supported'}`,limit:0,actual:1,fix:fs.note&&/use|instead/i.test(fs.note)?fs.note:`Remove the ${label} configuration or replace the device with a model that supports it.`});
  else if(fs.licence)push({id:`feature:${k}`,severity:'info',title:`${label} requires ${fs.licence}`,detail:`${cmd} works on ${model} only with the ${fs.licence} licence.${fs.note?' '+fs.note:''}`,limit:0,actual:1,fix:`Order ${model} with ${fs.licence} (or confirm it is active with show license).`});}
 // firewall sessions
 const fw=(rt as unknown as {fwSessions?:(id:string)=>unknown[]})?.fwSessions;
 if(fw&&s.firewall?.maxSessions){const ses=fw.call(rt,d.id)?.length??0;if(ses>s.firewall.maxSessions)push({id:'fw-sessions',severity:'critical',title:`${fmt(ses)} sessions — limit ${fmt(s.firewall.maxSessions)}`,detail:'New connections are dropped once the session table is full.',limit:s.firewall.maxSessions,actual:ses,fix:'Shorten idle timeouts or size up the firewall.'});}
 // AP clients
 if(d.kind==='ap'&&s.wireless){const cl=wifiAssociations(board).filter(w=>w.ap?.id===d.id).length,rec=s.wireless.recommendedClients,max=s.wireless.maxClients;
  if(max!==undefined&&cl>max)push({id:'ap-clients',severity:'critical',title:`${cl} clients — AP maximum ${max}`,detail:`${model} rejects associations beyond ${max}.`,limit:max,actual:cl,fix:'Add APs and lower cell size.'});
  else if(rec!==undefined&&cl>rec)push({id:'ap-clients',severity:'warning',title:`${cl} clients — above the recommended ${rec}`,detail:'Airtime per client drops sharply past the recommended density.',limit:rec,actual:cl,fix:'Add an AP or steer clients to 5/6 GHz.'});}
 return out;
}

/* ───────── datasheet tables ───────── */
const A=(s:DeviceSpec,f:string)=>s.confidence==='approx'||s.approx?.some(x=>x===f||f.startsWith(x+'.')||x.startsWith(f+'.'))?' (approx)':'';
const num=(v:number|undefined,unit='')=>v===undefined?undefined:`${fmt(v)}${unit}`;
const speeds=(g:PortGroup)=>g.speedsG.length?g.speedsG.map(x=>x<1?`${x*1000}M`:`${x}G`).join('/'):'passive';
export const portGroupText=(g:PortGroup)=>`${g.count} × ${g.connector} ${speeds(g)}${g.poe?` ${g.poe}`:''}${g.mgig?' mGig':''}${g.breakout?` (breakout ${g.breakout})`:''}${g.role?` — ${g.role}`:''}${g.faceplate===false?' [not on faceplate]':''}`;
export function datasheetRows(d:D|string):{section:string;rows:[string,string][]}[]{
 const s=typeof d==='string'?specByKey(d):specFor(d);if(!s)return [];const out:{section:string;rows:[string,string][]}[]=[];
 const sec=(section:string,rows:[string,string|undefined,string?][])=>{const r=rows.filter((x):x is [string,string,string?]=>x[1]!==undefined&&x[1]!=='').map(([k,v,f]):[string,string]=>[k,v+(f?A(s,f):'')]);if(r.length)out.push({section,rows:r});};
 sec('Identity',[['Vendor',s.vendor],['Model',s.model],['Orderable PIDs',s.sku?.join(', ')],['Family',s.family],['Operating system',s.osFamily],['Licence tiers',s.licenceTiers?.map(l=>`${l.name}: ${l.unlocks}`).join(' · ')]]);
 sec('Physical',[['Rack units',s.rackUnits===0?'Desktop / ceiling':s.rackUnits!==undefined?`${s.rackUnits} RU`:undefined,'rackUnits'],['Dimensions (W×D×H)',s.dimensionsMm&&`${s.dimensionsMm.w} × ${s.dimensionsMm.d} × ${s.dimensionsMm.h} mm`,'dimensionsMm'],['Weight',num(s.weightKg,' kg'),'weightKg'],['Weight (empty chassis)',num(s.weightKgEmpty,' kg')],['Weight (fully loaded)',num(s.weightKgLoaded,' kg')],['Lift',s.weightKg!==undefined?((s.weightKgLoaded??s.weightKg)>=55?'Mechanical lift / team of 3+ (≥ 55 kg)':(s.weightKgLoaded??s.weightKg)>=TEAM_LIFT_KG?`Two-person lift (≥ ${TEAM_LIFT_KG} kg)`:'One person'):undefined],['Weight notes',s.weightNote],['Rails / mounting',s.rails],['Airflow',s.airflow?.join(', ')],
  ['Operating temperature',s.operatingTempC&&`${s.operatingTempC.min} to ${s.operatingTempC.max} °C`],['Power supplies',s.psu&&`${s.psu.slots} slot${s.psu.slots>1?'s':''}${s.psu.fixed?' (internal)':''}: ${s.psu.options.map(o=>`${o.pid?o.pid+' ':''}${o.watts} W ${o.type}`).join(', ')}${s.psu.redundancy?` · ${s.psu.redundancy}`:''}`,'psu'],
  ['Fans',s.fans&&`${s.fans.trays} tray${s.fans.trays>1?'s':''}${s.fans.hotSwap?', hot-swap':''}`,'fans'],['Power draw',s.powerW&&[s.powerW.typical!==undefined?`${s.powerW.typical} W ${s.powerW.underPoeLoad?'average':'typical'}`:'',s.powerW.max!==undefined?`${s.powerW.max} W max`:''].filter(Boolean).join(' / ')+(s.powerW.excludesPoe?' (without PoE load)':s.powerW.underPoeLoad?' (both under full PoE load)':''),'powerW'],['MTBF',num(s.mtbfHours,' h'),'mtbfHours'],['Cooling',s.cooling&&`${s.cooling.type}${s.cooling.liquidShare!==undefined?` (${Math.round(s.cooling.liquidShare*100)}% of heat to liquid)`:''}${s.cooling.note?` — ${s.cooling.note}`:''}`]]);
 if(typeof d!=='string'){const p=psuSpec(d);if(p&&p.pid!=='generic')sec('PSU module',[['PID',p.pid],['Rating',`${p.watts} W, ${p.rating}${p.efficiencyPct?` (${p.efficiencyPct}% efficient)`:''}${p.approx?' (approx)':''}`],['Input',`${p.input} · ${p.connector}`],['Hot-swap',p.fixed?'No (internal fixed supply)':p.hotSwap?'Yes':'No'],['Airflow variants',p.airflow.map(a=>`${a.dir}: ${a.pid}${a.handle&&a.handle!=='none'?` (${a.handle})`:''}`).join(' · ')],['Fan trays',p.fanTray&&`${p.fanTray.count} × ${p.fanTray.pid}${p.fanTray.hotSwap?', hot-swap':''}`]]);}
 sec('Ports',[...(s.ports??[]).map((g,i):[string,string]=>[`Group ${i+1}`,portGroupText(g)]),['Uplink modules',s.uplinkModules?.map(m=>`${m.pid}${m.ports.length?` (${m.ports.map(portGroupText).join(', ')})`:''}${m.pid===s.modelledModule?' ← drawn':''}`).join(' · ')],
  ['Console',s.console],['Management',s.mgmt],['USB',s.usb],['PoE budget',s.poeBudgetW&&Object.entries(s.poeBudgetW).map(([k,v])=>`${v} W with ${k} PSU${k==='1'?'':'s'}`).join(' · '),'poeBudgetW'],['PoE notes',s.poeNote]]);
 sec('Performance & scale',[['Switching capacity',num(s.switchingCapacityGbps,' Gb/s'),'switchingCapacityGbps'],['Forwarding rate',num(s.forwardingMpps,' Mpps'),'forwardingMpps'],['Latency',num(s.latencyUs,' µs'),'latencyUs'],['Packet buffer',num(s.bufferMB,' MB'),'bufferMB'],
  ['MAC entries',num(s.macEntries),'macEntries'],['IPv4 routes',num(s.ipv4Routes),'ipv4Routes'],['IPv6 routes',num(s.ipv6Routes),'ipv6Routes'],['ARP entries',num(s.arpEntries),'arpEntries'],['Multicast routes',num(s.multicastRoutes),'multicastRoutes'],['ACL entries',num(s.aclEntries),'aclEntries'],['QoS entries',num(s.qosEntries),'qosEntries'],
  ['Active VLANs',num(s.vlansMax),'vlansMax'],['VLAN ID range',s.vlanIdRange&&`${s.vlanIdRange[0]}–${s.vlanIdRange[1]}${s.reservedVlans?` (reserved ${s.reservedVlans.map(r=>r.join('–')).join(', ')})`:''}`],['STP instances',num(s.stpInstances),'stpInstances'],['SVIs',num(s.svisMax),'svisMax'],['VRFs',num(s.vrfMax),'vrfMax'],
  ['LAG groups',num(s.lagGroups),'lagGroups'],['Members per LAG',num(s.lagMembersMax),'lagMembersMax'],['ECMP paths',num(s.ecmpPaths)],['Jumbo MTU',num(s.jumboMtu,' bytes'),'jumboMtu'],['DRAM / flash',s.dramGB!==undefined?`${s.dramGB} GB${s.flashGB!==undefined?` / ${s.flashGB} GB`:''}`:undefined,'dramGB'],
  ['Stacking',s.stack&&`${s.stack.technology}: ${s.stack.members} members${s.stack.bandwidthGbps?`, ${s.stack.bandwidthGbps} Gb/s`:''}`]]);
 if(s.features)sec('Features',Object.entries(s.features).map(([k,e]):[string,string]=>[FEATURES[k]??k,`${e.s==='yes'?'Yes':e.s==='no'?'No':`Licence: ${e.licence}`}${e.note?` — ${e.note}`:''}${e.approx?' (approx)':''}`]));
 const f=s.firewall;if(f)sec('Security performance',[['Firewall throughput',num(f.firewallThroughputGbps,' Gb/s'),'firewall.firewallThroughputGbps'],['NGFW throughput',num(f.ngfwGbps,' Gb/s')],['Threat protection',num(f.threatProtectionGbps,' Gb/s'),'firewall.threatProtectionGbps'],['IPS',num(f.ipsGbps,' Gb/s')],['IPsec VPN',num(f.ipsecVpnGbps,' Gb/s'),'firewall.ipsecVpnGbps'],['SSL-VPN',num(f.sslVpnGbps,' Gb/s')],
  ['Concurrent sessions',num(f.maxSessions),'firewall.maxSessions'],['New sessions/s',num(f.newSessionsPerSec),'firewall.newSessionsPerSec'],['Site-to-site tunnels / peers',num(f.maxVpnTunnels)],['Client VPN tunnels',num(f.clientVpnTunnels)],['Interfaces',f.interfaces]]);
 const w=s.wireless;if(w)sec('Wireless',[['Standard',w.standard],...w.radios.map((r):[string,string,string]=>[`Radio ${r.band}`,`${r.streams}×${r.streams}${r.maxPhyMbps?`, ${fmt(r.maxPhyMbps)} Mb/s`:''}`,'wireless.radios']),['Aggregate PHY rate',num(w.aggregateMbps,' Mb/s')],['Max clients',num(w.maxClients),'wireless.maxClients'],['Recommended clients',num(w.recommendedClients)],
  ['Uplink',w.uplink&&`${w.uplink.ports??1} × ${w.uplink.speedG} GbE${w.uplink.poe?`, ${w.uplink.poe}`:''}`],['Antenna',w.antenna],['Bluetooth / IoT',w.ble],['Mesh',w.mesh?'Yes':undefined]]);
 if(s.pd)sec('Power (PoE device)',[['PoE class',`Class ${s.pd.class}, ${s.pd.watts} W`,'pd.watts'],['Full function',s.pd.fullFunction],['Minimum',s.pd.minimum],['Reduced mode',s.pd.reduced,'pd.reduced'],['Note',s.pd.note]]);
 const v=s.server;if(v)sec('Server',[['CPU sockets',num(v.cpuSockets)],['CPU',v.cpuFamily],['Max cores per CPU',num(v.maxCores)],['Max memory',num(v.maxMemoryGB,' GB')],['DIMM slots',num(v.dimmSlots)],['Drive bays',v.driveBays,'server.driveBays'],['NIC options',v.nicOptions?.join(', ')],['PCIe',v.pcieSlots,'server.pcieSlots'],['GPUs',v.gpus,'server.gpus'],['BMC',v.bmc]]);
 const e=s.endpoint;if(e)sec('Endpoint',[['NIC',num(e.nicG,' GbE')],['Wi-Fi',e.wifi],['Line keys',num(e.lineKeys)],['PC passthrough',e.pcPort?'Yes (1 GbE)':undefined],['Display',e.display],['Codecs',e.codecs?.join(', '),'endpoint.codecs'],['CPU',e.cpu],['Memory',e.memory]]);
 sec('Source',[['Datasheet',`${s.source.title}${s.source.url?` — ${s.source.url}`:''}`],['Confidence',s.confidence==='datasheet'?(s.approx?.length?`Datasheet (approx: ${s.approx.join(', ')})`:'Datasheet'):'Approximate — verify against the vendor datasheet'],['Notes',s.notes?.join(' ')]]);
 return out;
}

/** Side-by-side rows for a comparison view: header = model names, rows = section/label/value per model. */
export function compareSpecs(keys:string[]):{header:string[];rows:{section:string;label:string;values:string[]}[]}{
 const tables=keys.map(k=>datasheetRows(k)),header=keys.map(k=>{const s=specByKey(k);return s?`${s.vendor} ${s.model}`:k;});
 const order:{section:string;label:string}[]=[],seen=new Set<string>();
 for(const t of tables)for(const s of t)if(s.section!=='Source')for(const [l] of s.rows){const id=`${s.section}|${l}`;if(!seen.has(id)){seen.add(id);order.push({section:s.section,label:l});}}
 return {header,rows:order.map(o=>({...o,values:tables.map(t=>t.find(s=>s.section===o.section)?.rows.find(r=>r[0]===o.label)?.[1]??'—')}))};
}

/* ───────── CLI text ───────── */
function h32(s:string){let h=2166136261;for(let i=0;i<s.length;i++){h^=s.charCodeAt(i);h=Math.imul(h,16777619);}return h>>>0;}
const serialOf=(d:Pick<Device,'id'>,p='SIM')=>`${p}${(h32(d.id).toString(36).toUpperCase()+'00000000').slice(0,8)}`;
const macOf=(d:Pick<Device,'id'>)=>{const h=h32(d.id+'mac');return `02${((h>>>16)&255).toString(16).padStart(2,'0')}.${((h>>>8)&255).toString(16).padStart(2,'0')}${(h&255).toString(16).padStart(2,'0')}.${((h>>>4)&0xffff).toString(16).padStart(4,'0')}`;};
const pid=(s:DeviceSpec)=>s.sku?.[0]?.replace(/-[EA]$/,'')??s.model.replace(/^(Catalyst|Nexus) /,'');
const hostOf=(d:Partial<Device>)=>(d.name??'Switch').replace(/[^A-Za-z0-9-]/g,'-').slice(0,40);
type ShowDev=D&Partial<Pick<Device,'id'|'name'|'net'|'hw'|'psus'|'power'|'disabled'|'optics'|'vlan'|'rack'|'unit'|'x'|'y'>>;
/** Licence level from `license boot level` (net.license); default Network Essentials, paired with the matching DNA tier. */
export function licenceOf(d:ShowDev):{level:'network-essentials'|'network-advantage'|'network-premier';addon:'dna-essentials'|'dna-advantage'|'dna-premier'}{
 const raw=String((d.net as {license?:string}|undefined)?.license??'').toLowerCase();
 const level=/premier/.test(raw)?'network-premier':/advantage/.test(raw)?'network-advantage':'network-essentials';
 return {level,addon:level==='network-premier'?'dna-premier':level==='network-advantage'?'dna-advantage':'dna-essentials'};
}
/** PSU bays with the PID each one holds: the bay's own model, else the spec option matching the bay rating, else the spec default. */
export function psuInventory(d:ShowDev):{slot:number;installed:boolean;ok:boolean;pid:string;watts:number}[]{
 const s=specFor(d);if(!s?.psu)return [];
 const full=Array.isArray(d.disabled)&&typeof d.id==='string';
 const synth=():PsuBay[]=>Array.from({length:s.psu!.fixed?1:Math.min(2,s.psu!.slots)},(_,i)=>({slot:i+1,installed:true,failed:false,ok:true,ratingW:s.psu!.options.find(o=>o.pid===s.psu!.default)?.watts??s.psu!.options[0].watts}));
 const real=full?psuBays(d as Device):[];
 const bays:PsuBay[]=real.length?real:full&&!s.psu.fixed?[]:synth();
 const def=s.psu.options.find(o=>o.pid===s.psu!.default);
 return bays.map(b=>{const o=b.model?s.psu!.options.find(x=>x.pid===b.model):def&&def.watts===b.ratingW?def:s.psu!.options.find(x=>x.watts===b.ratingW&&x.type==='AC')??def??s.psu!.options[0];
  return {slot:b.slot,installed:b.installed,ok:b.ok,pid:b.model??o?.pid??`${o?.watts??b.ratingW}W AC${s.psu!.fixed?' (internal)':''}`,watts:o?.watts??b.ratingW};});
}
const devId=(d:ShowDev)=>({id:d.id??specKey(d)});
export function showVersionLines(d:ShowDev):string[]{
 const s=specFor(d);if(!s)return ['% No platform information'];const host=hostOf(d),id=devId(d),mem=(s.dramGB??8)*1024*1024;
 /* software identity from the firmware model (src/cli/firmware.ts): one source for boot log, show version, dir, show boot */
 const fw=d.id&&'kind' in d?runningImage(d as Device):undefined,up=d.id&&'kind' in d?uptimeText(d as Device):'12 days, 4 hours, 2 minutes';
 switch(s.osFamily){
  case 'NX-OS':return ['Cisco Nexus Operating System (NX-OS) Software','TAC support: http://www.cisco.com/tac','','Software',`  BIOS: version ${fw?.rom??'05.47'}`,`  NXOS: version ${fw?.version??'10.3(4a)'} [${fw?.train??'Maintenance Release'}]`,`  NXOS image file is: bootflash:///${fw?.file??'nxos64-cs.10.3.4a.M.bin'}`,`  NXOS compile time:  ${fw?.compiled??''} [00:00:00]`,'',
   'Hardware',`  cisco Nexus9000 ${pid(s).replace(/^N9K-/,'')} Chassis`,`  Intel(R) Xeon(R) CPU D-1530 @ 2.40GHz with ${mem} kB of memory.`,`  Processor Board ID ${serialOf(id,'FDO')}`,'',`  Device name: ${host}`,'  bootflash:  115805708 kB',`Kernel uptime is ${up.replace(/ days?,/,' day(s),').replace(/ hours?,/,' hour(s),').replace(/ minutes?/,' minute(s)')}`];
  case 'EOS':return [`Arista ${s.sku?.[0]?.replace(/-[FR]$/,'')??'DCS-'+s.model}`,'Hardware version: 11.01',`Serial number: ${serialOf(id,'JPE')}`,`Hardware MAC address: ${macOf(id)}`,`System MAC address: ${macOf(id)}`,'',`Software image version: ${fw?.version??'4.31.2F'}`,'Architecture: x86_64',`Internal build version: ${fw?.version??'4.31.2F'}-${(parseInt((fw?.md5??'0').slice(0,7),16)%90000000+10000000)}.${(fw?.version??'4.31.2F').replace(/\./g,'')}`,`Image format version: 3.0`,`Image optimization: Default`,'',`Uptime: ${up}`,`Total memory: ${mem} kB`,`Free memory: ${Math.round(mem*0.62)} kB`];
  case 'Junos':return [`Hostname: ${host}`,`Model: ${s.model.toLowerCase().replace(/\s+/g,'-')}`,`Junos: ${fw?.version??'23.4R2.13'}`,`JUNOS OS Kernel 64-bit  [${(fw?.compiled??'2024-04-12').replace(/-/g,'')}.f2b7de6_builder_stable]`,`JUNOS OS libs [${(fw?.compiled??'2024-04-12').replace(/-/g,'')}.f2b7de6_builder_stable]`,`JUNOS OS runtime [${(fw?.compiled??'2024-04-12').replace(/-/g,'')}.f2b7de6_builder_stable]`,`JUNOS Packet Forwarding Engine Support (${/^mx/i.test(s.model)?'MX':/qfx/i.test(s.model)?'QFX':'EX'}) [${fw?.version??'23.4R2.13'}]`];
  case 'AOS-CX':return ['-----------------------------------------------------------------------------','ArubaOS-CX','(c) Copyright 2017-2026 Hewlett Packard Enterprise Development LP','-----------------------------------------------------------------------------',`Version      : ${fw?.version??'FL.10.13.1040'}`,`Build Date   : ${fw?.compiled??'2024-11-18'} 10:42:17 UTC`,`Build ID     : ArubaOS-CX:${fw?.version??'FL.10.13.1040'}:${(fw?.md5??'8f2a6c1d9e').slice(0,12)}`,`Build SHA    : ${(fw?.md5??'8f2a6c1d9e').slice(0,10)}`,'Hot Patches  :',`Active Image : ${(d.id&&'kind' in d?(fwState(d as Device) as {activeBank?:string}).activeBank:undefined)??'primary'}`,'',`Service OS Version : ${fw?.rom??'FL.01.13.0003'}`,`BIOS Version       : ${(fw?.train??'FL')}.01.0003`];
  case 'FortiSwitchOS':return [`Version: FortiSwitch-${s.model.replace(/^.*?(\d{3}\S*)$/,'$1').replace(/\s+/g,'-')} ${fw?.version??'v7.4.3,build0841,240617 (GA)'}`,`Serial-Number: ${serialOf(id,'S148FF')}`,`BIOS version: ${fw?.rom??'04000012'}`,'System Part-Number: P23412-04',`Burn in MAC: ${macOf(id)}`,`Hostname: ${host}`,'Distribution: International','Branch point: 0841','System time: '+new Date().toUTCString()];
  case 'FortiOS':return [`Version: ${s.model.replace(/\s+/g,'')} ${fw?.version??'v7.4.4,build2662,240514 (GA.M)'}`,'Security Level: 2',`Serial-Number: ${serialOf(id,'FG100F')}`,`BIOS version: ${fw?.rom??'05000014'}`,'System Part-Number: P23968-05','Log hard disk: Not available',`Hostname: ${host}`,'Operation Mode: NAT','Current virtual domain: root','Max number of virtual domains: 10','Virtual domain configuration: disable','FIPS-CC mode: disable','Current HA mode: standalone'];
  case 'PAN-OS':return [`hostname: ${host}`,`model: ${s.model}`,`serial: ${serialOf(id,'0130')}`,`sw-version: ${fw?.version??'11.1.4-h1'}`,'app-version: 8890-8968','threat-version: 8890-8968','wildfire-version: 912311-916189','url-filtering-version: 20261205.20154','operational-mode: normal','multi-vsys: off'];
  case 'FTD':return [`---------------[ ${host} ]---------------`,`Model                     : Cisco ${s.model} Threat Defense (78) Version ${fw?.version??'7.4.2 (Build 172)'}`,`UUID                      : 0f2b1c3e-${(h32(id.id)>>>0).toString(16).padStart(8,'0')}`,'LSP version               : lsp-rel-20261201-1503','VDB version               : 395','----------------------------------------------------'];
  case 'SONiC':return [`SONiC Software Version: ${fw?.version??'SONiC.202405.10'}`,'SONiC OS Version: 12','Distribution: Debian 12.6','Kernel: 6.1.0-22-2-amd64',`Platform: ${s.model}`,`ASIC: ${/400c/i.test(s.model)?'cisco-8000':'broadcom'}`,`Serial Number: ${serialOf(id,'EC')}`,`Uptime: ${up}`];
  case 'Nodegrid OS':return [`system: ${host}`,`model: NSC-T48R-STND-DAC-SFP`,`vendor: ZPE Systems, Inc.`,`software: Nodegrid Manager OS v${fw?.version??'5.10.6'}`,`serial_number: ${serialOf(id,'ZPE')}`];
  case 'Polatis OCS':return [`Product: Polatis ${s.model}`,`Software: Polatis-OSC v6.8.4`,`Hostname: ${host}`,`Serial: ${serialOf(id,'PLT')}`,`Uptime: ${up}`];
  case 'SAOS':return [`Ciena SAOS 10.x · ${s.model}`,`Hostname: ${host}`,`Release: ${fw?.version??'saos-10-09-02-0210'}`,`Serial: ${serialOf(id,'CN')}`,`Uptime: ${up}`];
  case 'RLS':return [`Ciena 6500 RLS · ${s.model}`,`Hostname: ${host}`,`Release: ${fw?.version??'RLS-03.03.00'}`,`Serial: ${serialOf(id,'RL')}`,`Uptime: ${up}`];
  case 'IOS-XR':return [`Cisco IOS XR Software, Version ${fw?.version??'7.9.2'}`,'Copyright (c) 2013-2026 by Cisco Systems, Inc.',`cisco ${pid(s)} processor`,`${host} uptime is ${up}`,`Serial: ${serialOf(id,'FOC')}`];
  case 'UniFi OS':return [`Model: ${s.model}`,`Version: ${fw?.version??'4.1.13'}`,`Hostname: ${host}`,`Uptime: ${up}`];
  case 'Cumulus Linux':case 'NVOS':{const nvos=s.osFamily==='NVOS';return ['                 operational                  applied','---------------  ---------------------------  -------',`hostname         ${host.padEnd(29)}${host}`,`build            ${nvos?'NVOS '+(fw?.version??'25.02.2002'):'Cumulus Linux '+(fw?.version??'5.12.0')}`,`uptime           ${up}`,'timezone         Etc/UTC',`product-name     ${s.sku?.[0]??s.model.replace(/^.* /,'')}`,`version          ${nvos?'nvos-'+(fw?.version??'25.02.2002'):(fw?.version??'5.12.0')+'.0026'}`];}
  case 'IOS-XE':{const router=d.kind==='router',img=fw?.featureSet??(router?'c8000be-universalk9':'CAT9K_IOSXE'),ver=fw?.version??'17.12.04',bundle=d.id&&'kind' in d&&fwState(d as Device).mode==='bundle',{level:lic,addon}=licenceOf(d);const nextLic=String((d.net as {pendingReload?:{license?:string}}|undefined)?.pendingReload?.license??lic),nextAddon=/premier/.test(nextLic)?'dna-premier':/advantage/.test(nextLic)?'dna-advantage':'dna-essentials';
   const lines=[`Cisco IOS XE Software, Version ${ver}`,`Cisco IOS Software [${fw?.codename??'Dublin'}], ${fw?.platform??`${router?'c8000be':'Catalyst L3 Switch'} Software (${img})`}, Version ${shortVer(ver)}, RELEASE SOFTWARE (fc5)`,'Technical Support: http://www.cisco.com/techsupport','Copyright (c) 1986-2026 by Cisco Systems, Inc.',`Compiled ${fw?.compiled??'Tue 18-Nov-26 09:31'} by mcpre`,'',
    `ROM: IOS-XE ROMMON${fw?.rom?' '+fw.rom:''}`,`${host} uptime is ${up}`,`Uptime for this control processor is ${up}`,`System returned to ROM by ${(d.id&&'kind' in d?fwState(d as Device).lastReset:undefined)??'Reload Command'}`,`System image file is "flash:${bundle?fw?.file:'packages.conf'}"`,`Last reload reason: ${(d.id&&'kind' in d?fwState(d as Device).lastReset:undefined)?'Reload Command':'PowerOn'}`,'',
    'Technology Package License Information:','','------------------------------------------------------------------------------','Technology-package                                     Technology-package','Current                        Type                       Next reboot','------------------------------------------------------------------------------',
    `${lic.padEnd(31)}Smart License              ${nextLic}`,`${addon.padEnd(31)}Subscription Smart License ${nextAddon}`,'',
    `cisco ${pid(s)} (X86) processor with ${Math.round(mem*0.17)}K/6147K bytes of memory.`,`Processor board ID ${serialOf(id,'FOC')}`,`${(s.ports??[]).filter(g=>g.connector==='RJ45').reduce((a,g)=>a+g.count,0)} Gigabit Ethernet interfaces`,`${mem}K bytes of physical memory.`,'Configuration register is 0x102'];
   if(!router)lines.push('',`Base Ethernet MAC Address          : ${macOf(id).replace(/\./g,'').replace(/(..)(?=.)/g,'$1:')}`,`Model Number                       : ${pid(s)}`,`System Serial Number               : ${serialOf(id,'FOC')}`,'','Switch Ports Model              SW Version        SW Image              Mode','------ ----- -----              ----------        ----------            ----',
    `*    1 ${String(dataJacks(d).length).padEnd(5)} ${pid(s).padEnd(18)} ${ver.padEnd(17)} ${img.padEnd(21)} ${bundle?'BUNDLE':'INSTALL'}`);
   return lines;}
  default:return [`${s.vendor} ${s.model}`,`OS: ${s.osFamily??'n/a'}`,`Serial: ${serialOf(id)}`];
 }
}
export function showPlatformLines(d:ShowDev):string[]{
 const s=specFor(d);if(!s)return ['% No platform information'];const id=devId(d),mods=s.uplinkModules?.find(m=>m.pid===s.modelledModule),psus=s.psu?.slots??0,fans=s.fans?.trays??0;
 switch(s.osFamily){
  case 'NX-OS':return ['Mod Ports             Module-Type                      Model           Status','--- ----- ------------------------------------- --------------------- ---------',`1    ${String(dataJacks(d).length).padEnd(4)} ${(s.model.replace('Nexus ','')+' Chassis').padEnd(37)} ${pid(s).padEnd(21)} active *`,'',
   'Mod  Sw                       Hw    Slot','---  ----------------------- ------ ----',`1    ${((d.id&&'kind' in d?runningImage(d as Device)?.version:undefined)??'10.3(4a)').padEnd(24)} 1.0    NA`,'',`Power supplies: ${psus}  Fan trays: ${fans}`];
  case 'EOS':return ['Port Type','---- -----',...(s.ports??[]).map(g=>`${g.count} × ${g.connector} (${speeds(g)})`),'',`System has ${psus} power supply slots and ${fans} fan modules`];
  case 'Junos':return ['Hardware inventory:','Item             Version  Part number  Serial number     Description',`Chassis                                ${serialOf(id,'NX')}      ${s.model}`,`FPC 0            REV 12   650-044930   ${serialOf(id,'PE')}      ${s.model}`,`  PIC 0          REV 12   BUILTIN      BUILTIN           ${(s.ports??[])[0]?portGroupText(s.ports![0]):''}`,
   ...(mods?[`  PIC 2          REV 05   711-055026   ${serialOf(id,'UM')}      ${mods.pid}`]:[]),...psuInventory(d).filter(p=>p.installed).map(p=>`Power Supply ${p.slot-1}   REV 03   740-046873   ${serialOf({id:id.id+p.slot},'1EDE')}    ${p.watts}W AC`),...Array.from({length:fans},(_,i)=>`Fan Tray ${i}                                       Fan Module, Airflow Out (AFO)`)];
  case 'AOS-CX':return ['Member   Type      Description                                  Status',`1        ${(s.sku?.[0]??'').padEnd(9)} ${s.model.padEnd(44).slice(0,44)} Ready`,'',...psuInventory(d).map(p=>`PSU 1/${p.slot}   ${p.installed?`${p.pid} ${p.watts}W   ${p.ok?'OK':'Fault'}`:'Absent'}`),...Array.from({length:fans},(_,i)=>`Fan tray 1/${i+1}                                         OK`)];
  case 'Cumulus Linux':case 'NVOS':{const asic=/Q3400/.test(s.model)?'Quantum-X800':/SN5600/.test(s.model)?'Spectrum-4':/NVLink/.test(s.model)?'NVLink 5 Switch × 2':'—';
   return ['                 operational','---------------  ------------------------------',`system-mac       ${macOf(id).replace(/\./g,'').replace(/(..)(?=.)/g,'$1:')}`,'manufacturer     NVIDIA',`product-name     ${s.sku?.[0]??s.model.replace(/^.* /,'')}`,`serial-number    ${serialOf(id,'MT')}`,`asic-model       ${asic}`,
    `port-layout      ${(s.ports??[]).filter(g=>g.role!=='OOB management').map(g=>`${g.count}x${Math.max(...(g.speedsG.length?g.speedsG:[0]))}G`).join(' + ')||'—'}`,'cpu              x86_64 (8 cores)','memory           32 GB',...psuInventory(d).map(p=>`psu${p.slot}             ${p.installed?`${p.watts} W ${p.ok?'ok':'fault'}`:'absent'}`),`fans             ${fans} trays ok`];}
  case 'IOS-XE':{const sw=d.kind!=='router';const L=['Chassis type: '+pid(s),'','Slot      Type                State                 Insert time (ago)','--------- ------------------- --------------------- -----------------',
   sw?`1         ${pid(s).padEnd(19)} ok                    2w4d`:`0         ${pid(s).padEnd(19)} ok                    2w4d`];
   if(mods)L.push(` 1/1      ${mods.pid.padEnd(19)} ok                    2w4d`);if(d.kind==='router')for(const m of s.uplinkModules??[])L.push(` 0/x      ${m.pid.padEnd(19)} empty                 -`);
   for(const p of psuInventory(d))L.push(`P${p.slot-1}        ${(p.installed?p.pid:'').padEnd(19)} ${(p.installed?p.ok?'ok':'faulty':'empty').padEnd(21)} ${p.installed?'2w4d':'-'}`);
   for(let i=0;i<fans;i++)L.push(`FAN${i}      FAN-T${i+1}              ok                    2w4d`);
   L.push('','Slot      Firmware Version','--------- ---------------------------------------',`${sw?'1':'R0'}         ${(d.id&&'kind' in d?runningImage(d as Device)?.rom:undefined)??'17.12.1r[FC2]'}`);return L;}
  default:return [`${s.vendor} ${s.model}`,...(s.ports??[]).map(portGroupText),`PSU: ${s.psu?.fixed?'1 fixed internal supply (not field-replaceable)':`${psus} slots`}${psuInventory(d).length?` — ${psuInventory(d).map(p=>p.installed?p.pid:'empty').join(', ')}`:''}, fan trays: ${fans}`];
 }
}

/* ───────── transceivers & inventory ───────── */
/** Orderable PID of the optic seated in a port (undefined for copper ports or empty cages). Cisco PIDs on Cisco gear, IEEE/MSA names elsewhere. */
export function transceiverPid(d:Device,port:string):{pid:string;descr:string}|undefined{
 if(portMedium(d,port)!=='fiber')return;const o=portOptic(d,port);if(o==='empty')return;
 /* v42: a specific part the learner seated (Device.opticPn → opticsCatalog) reports its own PID */
 /* v42: the catalogue module seated in the slot (Device.opticPn, else the host's coded default) — the same part the engine's portDetail reports */
 {const conn0=String(physicalPortForSlot(d,port)?.connector??'');const rate0=/QSFP-DD|OSFP/.test(conn0)?400:/QSFP28/.test(conn0)?100:/QSFP56/.test(conn0)?200:/^QSFP/.test(conn0)?40:conn0==='SFP28'?25:conn0==='SFP'?1:10;let m;try{m=slotModule(d as never,port,String(o),panelSpec(d).brand,rate0);}catch{m=undefined;}if(m)return {pid:m.pn,descr:opticType(m.type)?.standard??m.type};}
 const conn=String(physicalPortForSlot(d,port)?.connector??''),cisco=/^Cisco/.test(specFor(d)?.vendor??''),meta=/OCP|Meta/.test(specFor(d)?.vendor??'');
 if(isQsfpOptic(o)){const q=QSFP_OPTICS[o];const ciscoPid:Record<string,string>={SR4:'QSFP-100G-SR4-S',CWDM4:'QSFP-100G-CWDM4-S',PSM4:'QSFP-100G-PSM4-S'};
  return {pid:cisco&&ciscoPid[o]?ciscoPid[o]:`${q.cls}-${q.rate}G-${o.replace(/-\d+$/,'')}${meta?' (OCP)':''}`,descr:q.label};}
 const qsfp=/^QSFP/.test(conn),rate=qsfp?(conn==='QSFP28'?100:conn==='QSFP56'?200:conn==='QSFP-DD'?400:40):conn==='SFP28'?25:conn==='SFP'?1:10;
 if(o==='DAC')return qsfp?{pid:cisco?`QSFP-${rate}G-CU1M`:`${rate}G QSFP passive DAC 1 m`,descr:`${rate}G QSFP passive copper (twinax)`}:{pid:cisco?(rate===25?'SFP-H25G-CU1M':'SFP-H10GB-CU1M'):`${rate}G SFP passive DAC 1 m`,descr:`${rate}G SFP passive copper (twinax)`};
 const sr=o==='SR';
 if(qsfp)return {pid:cisco?(rate===100?(sr?'QSFP-100G-SR4-S':'QSFP-100G-LR4-S'):sr?'QSFP-40G-SR4':'QSFP-40G-LR4'):`${rate}GBASE-${sr?'SR4':'LR4'} QSFP`,descr:`${rate}GBASE-${sr?'SR4 850 nm MMF':'LR4 1310 nm SMF'}`};
 if(rate===1)return {pid:cisco?(sr?'GLC-SX-MMD':'GLC-LH-SMD'):`1000BASE-${sr?'SX':'LX'} SFP`,descr:`1000BASE-${sr?'SX 850 nm MMF':'LX/LH 1310 nm SMF'}`};
 if(rate===25)return {pid:cisco?(sr?'SFP-25G-SR-S':'SFP-10/25G-LR-S'):`25GBASE-${sr?'SR':'LR'} SFP28`,descr:`25GBASE-${sr?'SR 850 nm MMF':'LR 1310 nm SMF'}`};
 return {pid:cisco?(sr?'SFP-10G-SR':'SFP-10G-LR'):`10GBASE-${sr?'SR':'LR'} SFP+`,descr:`10GBASE-${sr?'SR 850 nm MMF':'LR 1310 nm SMF'}`};
}
/** Ports that physically hold an optic: cabled fiber ports, or cages where an optic was explicitly seated. */
export function seatedOptics(board:Board,d:Device):{port:string;pid:string;descr:string}[]{
 const cabled=new Set(board.cables.flatMap(c=>[c.a,c.b].filter(e=>e.device===d.id).map(e=>e.port)));
 return devicePorts(d).filter(p=>cabled.has(p)||(d.optics?.[p]&&d.optics[p]!=='empty')).flatMap(p=>{const t=transceiverPid(d,p);return t?[{port:p,...t}]:[];});
}
/** `show inventory`-style lines: chassis, PSUs actually installed (with their PID), installed modules, seated optics only. */
export function showInventoryLines(board:Board,d:Device,portName:(p:string)=>string=p=>p):string[]{
 const s=specFor(d);if(!s)return ['% No inventory'];const id={id:d.id},L:string[]=[];
 const item=(name:string,descr:string,p:string,sn:string)=>L.push(`NAME: "${name}", DESCR: "${descr}"`,`PID: ${p.padEnd(22)}, VID: V01  , SN: ${sn}`,'');
 item(d.kind==='switch'?'Switch 1':'Chassis',`${s.vendor} ${s.model}`,pid(s),serialOf(id,'FOC'));
 for(const p of psuInventory(d))if(p.installed)item(d.kind==='switch'?`Switch 1 - Power Supply ${'AB'[p.slot-1]??p.slot}`:`Power Supply Module ${p.slot-1}`,`${p.watts} W ${s.psu?.fixed?'internal ':''}power supply`,p.pid,serialOf({id:d.id+'psu'+p.slot},'DCB'));
 for(const m of moduleSlots(d))if(moduleInstalled(d,m.slot))item(`${m.slot}`,m.model,m.model.split(' ')[0],serialOf({id:d.id+m.slot},'FOC'));
 for(const o of seatedOptics(board,d))item(portName(o.port),o.descr,o.pid,serialOf({id:d.id+o.port},'AVD'));
 return L;
}
export function showLicenseLines(d:ShowDev):string[]{
 const s=specFor(d);if(!s)return ['% No licence information'];const tiers=s.licenceTiers??[];
 switch(s.osFamily){
  case 'IOS-XE':{const {level,addon}=licenceOf(d),title=(x:string)=>x.replace(/^dna-/,'DNA ').replace(/^network-/,'Network ').replace(/(^|\s)\w/g,m=>m.toUpperCase());return ['Account Information:','  Smart Account: <none>','  Virtual Account: <none>','','License Usage:','  License                 Entitlement Tag               Count Status','  -----------------------------------------------------------------------------',
   `  ${level.padEnd(23)} (${pid(s)} ${title(level)})`.padEnd(70)+'    1 IN USE',`  ${addon.padEnd(23)} (${pid(s)} ${title(addon)})`.padEnd(70)+'    1 IN USE',...(d.kind==='router'?['  hseck9                  (C8300 HSEC)'.padEnd(70)+'    1 IN USE']:[])];}
  case 'Cumulus Linux':return ['Cumulus Linux on NVIDIA Spectrum switches needs no feature licence; all routing, EVPN and Spectrum-X features are enabled.'];
  case 'NVOS':return ['NVOS needs no feature licence. UFM (fabric manager) is licensed separately.'];
  case 'NX-OS':return ['Feature                      Ins  Lic   Status Expiry Date Comments','                                 Count','--------------------------------------------------------------------------------','NX-OS_ESSENTIALS_XF2          Yes   -   In use Never       -','NX-OS_ADVANTAGE_XF2           No    -   Unused             -','--------------------------------------------------------------------------------'];
  case 'EOS':return ['Feature    Licensed   Expiration','---------- ---------- ----------','E (Enhanced routing)  yes   never','FLX-Lite   no','MACsec     no'];
  case 'Junos':return ['License usage:','                                 Licenses     Licenses    Licenses    Expiry','  Feature name                       used    installed      needed','  ex-lite (EFL)                         1            1           0    permanent','  ex-standard (AFL)                     0            0           0    -'];
  case 'AOS-CX':return ['No feature licences are required on AOS-CX. Optional Aruba Central subscription: not connected.'];
  case 'PAN-OS':return ['Feature: Threat Prevention        Expires: 2027-12-31','Feature: Advanced URL Filtering   Expires: 2027-12-31','Feature: GlobalProtect Gateway    Expires: 2027-12-31','Feature: WildFire License         Expires: 2027-12-31'];
  case 'FortiOS':return ['FortiGuard Services:','  IPS: Licensed (expires 2027-12-31)','  AntiVirus: Licensed','  Web Filtering: Licensed','  Application Control: Licensed (free)'];
  case 'FTD':return ['Smart Licensing Status: REGISTERED','  Essentials: In compliance','  IPS: In compliance','  URL Filtering: In compliance','  Secure Client Advantage: Not in use'];
  default:return tiers.length?tiers.map(t=>`${t.name}: ${t.unlocks}`):[`${s.vendor} ${s.model}: no feature licences`];
 }
}

/** Every catalog model key (appliance models + chassis references) — for coverage checks. */
export function catalogKinds():string[]{return Object.keys(catalog);}
export {devicePorts};
