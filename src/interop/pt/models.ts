/* Packet Tracer device types/models ↔ the Network Atlas catalogue. Each import mapping says whether the model is the
   same device (exact) or the closest simulated equivalent (substituted), and how PT port names map onto our ports.
   Names are ordinary product names (trademarks of their owners); nothing here is copied from Packet Tracer. */
import {ports,type Device,type Kind} from '../../board.ts';
import {longIf,cliName,resolveIf} from '../../cli/common.ts';
import {applianceModels,isReference,deviceModelLabel,type ApplianceModel,type Reference} from '../../references.ts';
const catalogKind=(k:string):Kind|undefined=>(Object.entries(applianceModels) as [Kind,{key:string}[]][]).find(([,l])=>l.some(x=>x.key===k))?.[0];
const catalogLabelOf=(k:string)=>{for(const l of Object.values(applianceModels) as {key:string;brand:string;model:string}[][]){const m=l.find(x=>x.key===k);if(m)return `${m.brand} ${m.model.split(' · ')[0]}`;}return k;};

export type ModelMatch='exact'|'substituted'|'unsupported';
export type ModelMap={kind:Kind;modelKey?:ApplianceModel;/** Reference-design hardware (Nexus/QFX/CX … leaves) */reference?:Reference;match:ModelMatch;label:string;note?:string;
 /** Device that is configured through its own IOS-style CLI (running-config is replayed). */cli?:boolean;
 /** Provider cloud: drawn as the upstream router. */cloud?:boolean};

type Rule={re:RegExp;map:Omit<ModelMap,'match'>&{match?:ModelMatch}};
// model rules first (PT model strings), then type fallbacks
const MODEL_RULES:Rule[]=[
 {re:/^(2950|2960)/i,map:{kind:'switch',modelKey:'c9200l-24p-4x',label:'Cisco Catalyst C9200L-24P-4X',cli:true,note:'Access-layer Catalyst 2960 → Catalyst 9200L (same IOS switching CLI, 1G ports).'}},
 {re:/^(3560|3650|3850)/i,map:{kind:'switch',modelKey:'c9300-48p',label:'Cisco Catalyst C9300-48P',cli:true,note:'Layer-3 Catalyst 3560/3650 → Catalyst 9300 (IOS-XE, routing on Network Essentials).'}},
 {re:/^(IE-|Switch-PT|Bridge-PT)/i,map:{kind:'switch',modelKey:'c9200l-24p-4x',label:'Cisco Catalyst C9200L-24P-4X',cli:true,note:'Generic PT switch → Catalyst 9200L.'}},
 {re:/^(ISR4|4321|4331|4351)/i,map:{kind:'router',modelKey:'c8300-2n2s-4t2x',label:'Cisco Catalyst C8300-2N2S-4T2X',cli:true,note:'ISR 4000 → Catalyst 8300 edge platform (IOS-XE).'}},
 {re:/^(18\d\d|19\d\d|28\d\d|29\d\d|8[18]\d|Router-PT|CGR|IR\d)/i,map:{kind:'router',modelKey:'c8300-2n2s-4t2x',label:'Cisco Catalyst C8300-2N2S-4T2X',cli:true,note:'ISR G1/G2 router → Catalyst 8300 (IOS-XE); serial WIC modules have no equivalent.'}},
 {re:/^(5505|5506|ASA)/i,map:{kind:'firewall',modelKey:'fpr-1140',label:'Cisco Firepower 1140',note:'ASA 5505/5506-X → Firepower 1140 (FTD); ASA configuration is not replayed — configure it in FDM.'}},
 {re:/^(Server-PT|Server)/i,map:{kind:'server',modelKey:'r660',label:'Dell PowerEdge R660',note:'PT server → rack server; PT server services (HTTP/DNS/DHCP/e-mail apps) are not imported.'}},
 {re:/^(Laptop-PT|Laptop)/i,map:{kind:'workstation',modelKey:'precision-5680',label:'Dell Precision 5680 laptop'}},
 {re:/^(PC-PT|PC|TabletPC|SMARTPHONE|Smartphone)/i,map:{kind:'workstation',modelKey:'optiplex-7010t',label:'Dell OptiPlex 7010 Tower'}},
 {re:/^(AccessPoint-PT|LAP-PT|AIR-|AP-PT|3702)/i,map:{kind:'ap',modelKey:'cw9166i',label:'Cisco Catalyst CW9166I',note:'PT access point → Wi-Fi 6E AP (SSIDs are configured in the guide).'}},
 {re:/^(WRT300N|HomeRouter|Linksys|WirelessRouter)/i,map:{kind:'router',modelKey:'archer-ax55',label:'TP-Link Archer AX55',note:'PT home wireless router → consumer Wi-Fi router (web UI; settings are not replayed).'}},
 {re:/^(7960|IPPhone|IP Phone|8945)/i,map:{kind:'phone',modelKey:'cp-8841',label:'Cisco IP Phone 8841'}},
 {re:/^(Cloud-PT|Cloud)/i,map:{kind:'router',modelKey:'c8300-2n2s-4t2x',label:'ISP / provider cloud',cloud:true,note:'PT cloud → provider router node (no frame-relay/DSL emulation).'}},
 {re:/^(Hub-PT|Hub|Repeater-PT)/i,map:{kind:'switch',modelKey:'c9200l-24p-4x',label:'Cisco Catalyst C9200L-24P-4X (used unmanaged)',note:'Hubs/repeaters are not modelled: a switch with no configuration takes its place.'}},
 {re:/^(Printer-PT|Printer)/i,map:{kind:'workstation',modelKey:'optiplex-7010t',label:'Network printer (workstation stand-in)',note:'Printers are drawn as a workstation with the same address.'}},
];
const TYPE_RULES:Rule[]=[
 {re:/^multilayer/i,map:MODEL_RULES[1].map},{re:/^switch$/i,map:MODEL_RULES[0].map},{re:/^router$/i,map:MODEL_RULES[3].map},{re:/^server/i,map:MODEL_RULES[6].map},
 {re:/^laptop/i,map:MODEL_RULES[7].map},{re:/^(pc|tablet|smartphone)/i,map:MODEL_RULES[8].map},{re:/^(accesspoint|lightweight)/i,map:MODEL_RULES[9].map},{re:/^(wirelessrouter|homerouter)/i,map:MODEL_RULES[10].map},
 {re:/^(ipphone|phone)/i,map:MODEL_RULES[11].map},{re:/^cloud/i,map:MODEL_RULES[12].map},{re:/^(hub|repeater)/i,map:MODEL_RULES[13].map},{re:/^printer/i,map:MODEL_RULES[14].map},{re:/^(asa|firewall)/i,map:MODEL_RULES[5].map},
];
/** `atlasModel` marker for a device our catalogue leaves generic (an exercise PC with no model key). */
export const GENERIC='generic:';

/** Map a PT device (TYPE text + model) onto our catalogue; `atlasModel` (written by our export) wins when it is a known key. */
export function mapPtModel(type:string,model:string,atlasModel?:string):ModelMap{
 if(atlasModel?.startsWith(GENERIC)){ // written by our own export for a device with no catalogue model
  const base=mapPtModel(type,model),kind=atlasModel.slice(GENERIC.length) as Kind;
  const {modelKey:_g,...rest}=base;void _g;return {...rest,kind,label:`${kind} (no specific model)`,match:'exact',note:undefined};}
 if(atlasModel){const base=mapPtModel(type,model);const kind=catalogKind(atlasModel);if(kind)return {...base,kind,modelKey:atlasModel as ApplianceModel,label:catalogLabelOf(atlasModel),match:'exact',note:undefined,cli:base.cli||(['router','switch'].includes(kind)&&!/archer|udr|ux7|ucg|udm|usw/.test(atlasModel))};
  if(isReference(atlasModel)){const {modelKey:_m,...rest}=base;void _m;return {...rest,kind:'switch',reference:atlasModel as Reference,label:deviceModelLabel({kind:'switch',reference:atlasModel} as Device),match:'exact',note:undefined};}}
 const r=MODEL_RULES.find(x=>model&&x.re.test(model))??TYPE_RULES.find(x=>x.re.test(type));
 if(!r)return {kind:'workstation',modelKey:'optiplex-7010t',label:'Workstation stand-in',match:'unsupported',note:`PT device type "${type}"${model?` (${model})`:''} has no Network Atlas equivalent: a workstation stands in.`};
 // Without an `atlasModel` (a file Packet Tracer itself wrote) every mapping picks a specific product for a generic
 // PT device, so it is a substitution — the report says which model stood in rather than claiming nothing changed.
 const m:ModelMap={...r.map,match:r.map.match??'substituted'};
 return m.match==='substituted'&&!m.note?{...m,note:`Packet Tracer's ${model||type} has no exact match: ${m.label} stands in.`}:m;
}

/** Our device → the PT model written on export (chosen so PT port names match ours where possible). */
export function ptModelFor(d:Device):{type:string;model:string;note?:string}|undefined{
 const m=String(d.modelKey??d.reference??'');
 if(/^(ISP|MPLS-PE)/.test(d.name)||/internet|carrier/i.test(d.name))return {type:'Cloud',model:'Cloud-PT'};
 switch(d.kind){
  case 'switch':return /^(usw|cx|ex|qfx|arista|nexus|sn|fs-|ms1)/.test(m)?{type:'MultiLayerSwitch',model:'3650-24PS',note:`${d.name}: ${m} exported as a Catalyst 3650 (vendor CLI not portable)`}:/^c9200/.test(m)?{type:'Switch',model:'2960-24TT'}:{type:'MultiLayerSwitch',model:'3650-24PS'};
  case 'router':return /archer|udr|ux7|ucg|udm/.test(m)?{type:'WirelessRouter',model:'WRT300N'}:{type:'Router',model:'ISR4331',...(m!=='c8300-2n2s-4t2x'?{note:`${d.name}: ${m} exported as an ISR 4331`}:{})};
  case 'firewall':return {type:'Firewall',model:'5506-X',note:`${d.name}: firewall exported as an ASA 5506-X without its configuration`};
  case 'server':return {type:'Server',model:'Server-PT'};
  case 'workstation':return /precision|laptop/i.test(m+d.name)?{type:'Laptop',model:'Laptop-PT'}:{type:'Pc',model:'PC-PT'};
  case 'ap':return {type:'AccessPoint',model:'AccessPoint-PT'};
  case 'phone':return {type:'IpPhone',model:'7960'};
  default:return undefined;
 }
}

/** The data port a host-class device (PC, server, AP, phone) uses — PT hosts have a single NIC. */
export function hostPort(d:Device):string|undefined{const ps=ports(d);if(d.kind==='server')return ps.find(p=>/^(eno|eth|ens)/.test(cliName(d,p)))??ps[1]??ps[0];return ps[0];}
/** PT name for one of our ports: hosts use FastEthernet0 (PT's NIC name); network gear uses our long IOS-style name. */
export function ptPortName(d:Device,p:string):string{if(/^Se\d+$/.test(p))return `Serial0/1/${Number(p.slice(2))-1}`;return ['workstation','server','phone','ap'].includes(d.kind)?(d.kind==='ap'?'Port 0':'FastEthernet0'):longIf(d,p);}

/** Our port for a PT port name: an exact long/short name match first, then the PT family's numbering rule. */
export function portForPt(d:Device,ptName:string):string|undefined{
 if(['workstation','server','phone','ap'].includes(d.kind))return hostPort(d);
 const ps=ports(d);
 const se=ptName.match(/^(?:Serial|Se)\s*\d+\/(?:\d+\/)?(\d+)$/i);if(se){const s=ps.filter(p=>/^Se\d+$/.test(p));return s[Number(se[1])]??s[0];}
 const ex=ps.find(p=>longIf(d,p).toLowerCase()===ptName.toLowerCase()||cliName(d,p).toLowerCase()===ptName.toLowerCase());if(ex)return ex;
 const r=resolveIf(d,ptName);if(r&&ps.includes(r))return r;
 const m=ptName.match(/^(FastEthernet|GigabitEthernet|Ethernet|TenGigabitEthernet)\s*(\d+)\/(\d+)(?:\/(\d+))?$/i);if(!m)return undefined;
 const [,fam,a,b,c]=m,n=Number(c??b);const cu=ps.filter(p=>/^Cu/.test(p));
 if(d.kind==='switch'){if(/^fast/i.test(fam)&&c===undefined)return cu[n-1];if(c!==undefined)return cu[n-1];return undefined;} // 2960 Gi0/1-2 uplinks: assigned at link time
 if(d.kind==='router'){const idx=c!==undefined?n:Number(b)+Number(a)*2;return cu[idx];}
 return undefined;
}
