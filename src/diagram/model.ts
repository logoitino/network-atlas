/* v39 Diagram view: a stable render model over diagramFacts (engine). Reads both the first and the extended facts API
   (Addr objects, end modes, host blocks, vlanSubnets), so the view keeps working while the engine side evolves. */
import type {Board} from '../board.ts';
import {diagramFacts,pill} from './facts.ts';
import type {DiagramIcon,DiagramTier} from './facts.ts';
import type {NetRuntime} from '../net/types.ts';

export type RAddr={ip:string;prefix?:number};
export type RDevice={id:string;name:string;icon:DiagramIcon;tier:DiagramTier;rank:number;model?:string;
 /** a grouped node (LOD): how many devices it stands for, their ids and the name range */count?:number;members?:string[];range?:string;
 svis:{vlan:number;name?:string;ip:string;prefix?:number;vip?:string;active?:boolean;proto?:string;/** the SVI is down (line protocol down, or the VLAN does not exist on the switch) and why */down?:boolean;why?:string}[];loopbacks:{name:string;ip:string;prefix?:number}[];
 roles:{kind:string;label:string;detail?:string}[];natPublic:string[];cloud:string[];
 host?:{ip?:string;prefix?:number;gateway?:string;mode:'static'|'dhcp'|'unset';leased?:boolean;vlan?:number;via?:{device:string;portName:string}}};
export type REnd={device:string;port:string;portName:string;ip?:string;prefix?:number;mode?:string;accessVlan?:number;voiceVlan?:number;allowed?:number[];native?:number};
export type RLink={id:string;a:REnd;b:REnd;type:string;up:boolean;/** installed segment / service cord, not a logical peer */cableId?:string;/** real cables in the logical run */cableIds?:string[];/** a grouped link: how many member links it stands for */count?:number;subnet?:string;subnets?:string[];vlan?:number;vlans?:number[];native?:number;channel?:{key:string;label:string}};
export type RModel={devices:RDevice[];links:RLink[];tiers:DiagramTier[];vlans:{vlan:number;name?:string;subnet?:string;gateways:{device:string;ip:string;vip?:string;down?:boolean}[]}[]};

/* eslint-disable @typescript-eslint/no-explicit-any */
const addr=(x:any):RAddr|undefined=>{if(!x)return;if(typeof x==='string'){const [ip,p]=x.split('/');return {ip,...(p?{prefix:Number(p)}:{})};}if(x.addr)return addr(x.addr);if(x.ip)return {ip:String(x.ip),...(x.prefix!==undefined?{prefix:Number(x.prefix)}:{})};return;};
/** Short interface names as printed on a diagram: TwentyFiveGigE1/0/47 → Twe1/0/47, GigabitEthernet0 → Gi0. */
export function shortIf(n:string):string{
 return n.replace(/^HundredGigE/i,'Hu').replace(/^FortyGigabitEthernet/i,'Fo').replace(/^TwentyFiveGigE/i,'Twe').replace(/^TenGigabitEthernet/i,'Te').replace(/^GigabitEthernet/i,'Gi').replace(/^FastEthernet/i,'Fa').replace(/^Ethernet(?=\d)/i,'Eth').replace(/^Port-channel/i,'Po').replace(/^Serial/i,'Se').replace(/^Loopback/i,'Lo');
}
export function buildModel(b:Board,rt?:NetRuntime):RModel{
 const f=diagramFacts(b,rt);
 const devices:RDevice[]=(f.devices??[]).map((d:any)=>{
  const host=d.host?{...(addr(d.host.addr)??{}),gateway:d.host.gateway?addr(d.host.gateway)?.ip:undefined,mode:d.host.mode??'static',leased:d.host.leased,vlan:d.host.vlan??d.vlan,via:d.host.via}
   :d.ip?{...(addr(d.ip)??{}),gateway:d.gateway,mode:'static' as const,vlan:d.vlan}:undefined;
  return {id:d.id,name:d.name,icon:d.icon,tier:d.tier,rank:d.rank??0,
   model:d.model,
   svis:(d.svis??[]).map((s:any)=>{const a=addr(s)??{ip:''};const ifc=(d.ifaces??[]).find((i:any)=>i.kind==='svi'&&i.vlan===s.vlan);
    const noVlan=Array.isArray(d.vlans)&&d.vlans.length>0&&!d.vlans.some((v:any)=>v.vlan===s.vlan);
    return {vlan:s.vlan,name:s.name,ip:a.ip,prefix:a.prefix,...(s.fhrp?{vip:s.fhrp.vip,active:s.fhrp.active,proto:s.fhrp.proto}:{}),...(s.up===false||s.vlanExists===false||(s.up===undefined&&(ifc?.up===false||noVlan))?{down:true,...(s.why?{why:String(s.why)}:s.vlanExists===false?{why:`VLAN ${s.vlan} does not exist on this switch`}:{})}:{})};}).filter((s:any)=>s.ip),
   loopbacks:(d.loopbacks??[]).map((l:any)=>({name:l.name??'Lo',...(addr(l)??{ip:''})})).filter((l:any)=>l.ip),
   roles:(d.roles??[]).map((r:any)=>({kind:r.kind,label:r.label,detail:r.detail})),
   natPublic:(d.natPublic??[]).map(String),cloud:(d.cloud??d.addresses??[]).map(String),...(host&&(host.ip||host.mode==='dhcp')?{host}:{})};});
 const end=(e:any):REnd=>{const a=addr(e.addr)??(e.ip?{ip:e.ip,prefix:e.prefix}:undefined);return {device:e.device,port:e.port,portName:pill(String(e.portName??e.port)),...(a?{ip:a.ip,prefix:a.prefix}:{}),mode:e.mode,accessVlan:e.accessVlan,voiceVlan:e.voiceVlan,allowed:e.allowed,native:e.native};};
 const links:RLink[]=f.links.map(l=>({id:l.id,a:end(l.a),b:end(l.b),type:l.type,up:l.up!==false,cableIds:l.cableIds,subnet:l.subnet,subnets:l.subnets,vlan:l.vlan,vlans:l.vlans,native:l.native,
  ...(l.channel?{channel:{key:String(l.channel.key),label:`Po${l.channel.id}`}}:{})}));
 // Installed physical cords remain independently pickable; never infer a mode, subnet or VLAN from them.
 for(const l of f.physicalLinks)links.push({id:`phys:${l.cableId}`,type:l.kind,up:true,cableId:l.cableId,a:l.a,b:l.b});
 // VLAN plan: the engine's vlanSubnets, else derived from SVIs
 let vlans:RModel['vlans']=(f.vlanSubnets??[]).map((v:any)=>({vlan:v.vlan,name:v.name,subnet:v.subnet,gateways:(v.gateways??[]).map((g:any)=>({device:g.device,ip:String(g.ip),...(typeof g.vip==='string'?{vip:g.vip}:g.vip===true?{vip:String(g.ip)}:{})}))}));
 // the gateway hosts use is the FHRP VIP when there is one; a down SVI is no gateway
 vlans=vlans.map(v=>({...v,gateways:v.gateways.map(g=>{const s=devices.find(d=>d.id===g.device)?.svis.find(x=>x.vlan===v.vlan);return {...g,...(s?.vip&&!g.vip?{vip:s.vip}:{}),...(s?.down?{down:true}:{})};})}));
 if(!vlans.length){const m=new Map<number,RModel['vlans'][number]>();for(const d of devices)for(const s of d.svis){const e=m.get(s.vlan)??{vlan:s.vlan,name:s.name,subnet:s.prefix!==undefined?netOf(s.ip,s.prefix):undefined,gateways:[]};e.gateways.push({device:d.id,ip:s.ip,...(s.vip?{vip:s.vip}:{})});m.set(s.vlan,e);}
  for(const l of links)for(const v of [l.vlan,...(l.vlans??[])])if(v!==undefined&&!m.has(v))m.set(v,{vlan:v,gateways:[]});vlans=[...m.values()].sort((a,z)=>a.vlan-z.vlan);}
 return {devices,links,tiers:f.tiers??[],vlans};
}
function netOf(ip:string,prefix:number):string{const n=ip.split('.').reduce((a,o)=>(a<<8)+(Number(o)&255),0)>>>0,m=prefix>=32?0xffffffff:prefix<=0?0:(~((1<<(32-prefix))-1))>>>0,x=(n&m)>>>0;return `${[24,16,8,0].map(s=>(x>>>s)&255).join('.')}/${prefix}`;}
/** ".1" for an address inside a /24 or longer, else the last two octets. */
export function hostPart(ip:string,prefix?:number):string{const o=ip.split('.');if(o.length!==4)return ip;return (prefix??24)>=24?`.${o[3]}`:`.${o[2]}.${o[3]}`;}
/** Stable, readable VLAN colours (the same VLAN is the same colour everywhere). */
export const PALETTE=['#d62839','#1f77b4','#2ca02c','#9467bd','#ff7f0e','#17becf','#8c564b','#e377c2','#bcbd22','#7f7f7f'];
export const vlanColor=(v:number)=>{if(v===1)return '#6b7c84';const n=v%100;/* 10,20,30… (the usual lab plan) map to distinct colours */const i=n%10===0?(n/10)%PALETTE.length:(Math.imul(v,2654435761)>>>0)%PALETTE.length;return PALETTE[i];};

/** Level of detail for large builds: devices of the same kind and model with exactly the same neighbours (the 9 compute
    trays under one leaf, an NVLink switch tray bank) fold into one node "9 × compute tray", and their links into one link
    per neighbour ("×9"). Groups of fewer than `min` stay as they are. */
export function groupSimilar(m:RModel,min=4):RModel{
 const nb=new Map<string,Set<string>>(),physicalEnds=new Set<string>();
 for(const l of m.links){if(l.cableId){physicalEnds.add(l.a.device);physicalEnds.add(l.b.device);continue;}for(const [x,y] of [[l.a.device,l.b.device],[l.b.device,l.a.device]]){if(x===y)continue;(nb.get(x)??nb.set(x,new Set()).get(x)!).add(y);}}
 const sig=new Map<string,RDevice[]>();
 for(const d of m.devices){if(d.icon==='cloud'||d.tier==='facility'||physicalEnds.has(d.id))continue;const k=`${d.tier}|${d.icon}|${d.model??''}|${[...(nb.get(d.id)??[])].sort().join(',')}`;(sig.get(k)??sig.set(k,[]).get(k)!).push(d);}
 const groupOf=new Map<string,string>(),out:RDevice[]=[];let gi=0;
 for(const ds of sig.values()){if(ds.length<min)continue;const id=`grp:${gi++}:${ds[0].id}`;for(const d of ds)groupOf.set(d.id,id);
  const names=ds.map(d=>d.name).sort((a,b)=>a.localeCompare(b,undefined,{numeric:true}));
  const kind=(ds[0].model??ds[0].icon).replace(/^gb\d+-/i,'').replace(/[-_]+/g,' ');
  out.push({...ds[0],id,name:`${ds.length} × ${kind}`,count:ds.length,members:ds.map(d=>d.id),range:`${names[0]} … ${names[names.length-1]}`,svis:[],loopbacks:[],roles:[],natPublic:[],cloud:[],host:undefined});}
 if(!groupOf.size)return foldParallel(m);
 const devices=[...m.devices.filter(d=>!groupOf.has(d.id)),...out];
 const agg=new Map<string,RLink>(),links:RLink[]=[];
 for(const l of m.links){const ga=groupOf.get(l.a.device),gb=groupOf.get(l.b.device);if(!ga&&!gb){links.push(l);continue;}
  const a=ga??l.a.device,b=gb??l.b.device;if(a===b)continue;const k=[a,b].sort().join('|')+'|'+l.type;const cur=agg.get(k);
  if(cur){cur.count=(cur.count??1)+1;continue;}
  agg.set(k,{id:`agg:${k}`,type:l.type,up:l.up,count:1,a:{device:a,port:'',portName:''},b:{device:b,port:'',portName:''},...(l.vlans?{vlans:l.vlans}:{}),...(l.native!==undefined?{native:l.native}:{})});}
 links.push(...agg.values());
 return foldParallel({...m,devices,links});
}
/** More than 3 parallel links of one kind between the same two devices (spine ↔ leaf fabrics) draw as one link "×8"
    whose pills give the port range (swp1…swp8); port-channel members keep their own lines and ring. */
export function foldParallel(m:RModel,max=3):RModel{
 const by=new Map<string,RLink[]>();for(const l of m.links){if(l.channel||l.count||l.cableId||(l.cableIds?.length??0)>1){continue;}const k=[l.a.device,l.b.device].sort().join('|')+'|'+l.type;(by.get(k)??by.set(k,[]).get(k)!).push(l);}
 const drop=new Set<string>(),add:RLink[]=[];
 for(const [k,ls] of by){if(ls.length<=max)continue;for(const l of ls)drop.add(l.id);const a0=ls[0].a.device;
  const ends=(side:'a'|'b')=>ls.map(l=>(l.a.device===a0)===(side==='a')?l.a:l.b);
  const range=(es:REnd[])=>{const ns=es.map(e=>e.portName).sort((x,y)=>x.localeCompare(y,undefined,{numeric:true}));return ns.length>1?`${ns[0]}…${ns[ns.length-1]}`:ns[0];};
  add.push({id:`par:${k}`,type:ls[0].type,up:ls.every(l=>l.up),count:ls.length,a:{device:a0,port:'',portName:range(ends('a'))},b:{device:ls[0].a.device===a0?ls[0].b.device:ls[0].a.device,port:'',portName:range(ends('b'))}});}
 if(!add.length)return m;
 return {...m,links:[...m.links.filter(l=>!drop.has(l.id)),...add]};
}
