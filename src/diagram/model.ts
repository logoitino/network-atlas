/* v39 Diagram view: a stable render model over diagramFacts (engine). Reads both the first and the extended facts API
   (Addr objects, end modes, host blocks, vlanSubnets), so the view keeps working while the engine side evolves. */
import type {Board} from '../board';
import {diagramFacts,pill} from './facts';
import type {DiagramIcon,DiagramTier} from './facts';
import type {NetRuntime} from '../net/types';

export type RAddr={ip:string;prefix?:number};
export type RDevice={id:string;name:string;icon:DiagramIcon;tier:DiagramTier;rank:number;
 svis:{vlan:number;name?:string;ip:string;prefix?:number;vip?:string;active?:boolean;proto?:string}[];loopbacks:{name:string;ip:string;prefix?:number}[];
 roles:{kind:string;label:string;detail?:string}[];natPublic:string[];cloud:string[];
 host?:{ip?:string;prefix?:number;gateway?:string;mode:'static'|'dhcp'|'unset';leased?:boolean;vlan?:number;via?:{device:string;portName:string}}};
export type REnd={device:string;port:string;portName:string;ip?:string;prefix?:number;mode?:string;accessVlan?:number;voiceVlan?:number;allowed?:number[];native?:number};
export type RLink={id:string;a:REnd;b:REnd;type:string;up:boolean;subnet?:string;subnets?:string[];vlan?:number;vlans?:number[];native?:number;channel?:{key:string;label:string}};
export type RModel={devices:RDevice[];links:RLink[];tiers:DiagramTier[];vlans:{vlan:number;name?:string;subnet?:string;gateways:{device:string;ip:string;vip?:string}[]}[]};

/* eslint-disable @typescript-eslint/no-explicit-any */
const addr=(x:any):RAddr|undefined=>{if(!x)return;if(typeof x==='string'){const [ip,p]=x.split('/');return {ip,...(p?{prefix:Number(p)}:{})};}if(x.addr)return addr(x.addr);if(x.ip)return {ip:String(x.ip),...(x.prefix!==undefined?{prefix:Number(x.prefix)}:{})};return;};
/** Short interface names as printed on a diagram: TwentyFiveGigE1/0/47 → Twe1/0/47, GigabitEthernet0 → Gi0. */
export function shortIf(n:string):string{
 return n.replace(/^HundredGigE/i,'Hu').replace(/^FortyGigabitEthernet/i,'Fo').replace(/^TwentyFiveGigE/i,'Twe').replace(/^TenGigabitEthernet/i,'Te').replace(/^GigabitEthernet/i,'Gi').replace(/^FastEthernet/i,'Fa').replace(/^Ethernet(?=\d)/i,'Eth').replace(/^Port-channel/i,'Po').replace(/^Serial/i,'Se').replace(/^Loopback/i,'Lo');
}
export function buildModel(b:Board,rt?:NetRuntime):RModel{
 const f:any=diagramFacts(b,rt);
 const devices:RDevice[]=(f.devices??[]).map((d:any)=>{
  const host=d.host?{...(addr(d.host.addr)??{}),gateway:d.host.gateway?addr(d.host.gateway)?.ip:undefined,mode:d.host.mode??'static',leased:d.host.leased,vlan:d.host.vlan??d.vlan,via:d.host.via}
   :d.ip?{...(addr(d.ip)??{}),gateway:d.gateway,mode:'static' as const,vlan:d.vlan}:undefined;
  return {id:d.id,name:d.name,icon:d.icon,tier:d.tier,rank:d.rank??0,
   svis:(d.svis??[]).map((s:any)=>{const a=addr(s)??{ip:''};return {vlan:s.vlan,name:s.name,ip:a.ip,prefix:a.prefix,...(s.fhrp?{vip:s.fhrp.vip,active:s.fhrp.active,proto:s.fhrp.proto}:{})};}).filter((s:any)=>s.ip),
   loopbacks:(d.loopbacks??[]).map((l:any)=>({name:l.name??'Lo',...(addr(l)??{ip:''})})).filter((l:any)=>l.ip),
   roles:(d.roles??[]).map((r:any)=>({kind:r.kind,label:r.label,detail:r.detail})),
   natPublic:(d.natPublic??[]).map(String),cloud:(d.cloud??d.addresses??[]).map(String),...(host&&(host.ip||host.mode==='dhcp')?{host}:{})};});
 const end=(e:any):REnd=>{const a=addr(e.addr)??(e.ip?{ip:e.ip,prefix:e.prefix}:undefined);return {device:e.device,port:e.port,portName:pill(String(e.portName??e.port)),...(a?{ip:a.ip,prefix:a.prefix}:{}),mode:e.mode,accessVlan:e.accessVlan,voiceVlan:e.voiceVlan,allowed:e.allowed,native:e.native};};
 const links:RLink[]=(f.links??[]).map((l:any)=>({id:l.id,a:end(l.a),b:end(l.b),type:l.type,up:l.up!==false,subnet:l.subnet,subnets:l.subnets,vlan:l.vlan,vlans:l.vlans,native:l.native,
  ...(l.channel?{channel:{key:String(l.channel.key),label:`Po${l.channel.id}`}}:{})}));
 // VLAN plan: the engine's vlanSubnets, else derived from SVIs
 let vlans:RModel['vlans']=(f.vlanSubnets??[]).map((v:any)=>({vlan:v.vlan,name:v.name,subnet:v.subnet,gateways:(v.gateways??[]).map((g:any)=>({device:g.device,ip:String(g.ip),...(g.vip?{vip:String(g.vip)}:{})}))}));
 if(!vlans.length){const m=new Map<number,RModel['vlans'][number]>();for(const d of devices)for(const s of d.svis){const e=m.get(s.vlan)??{vlan:s.vlan,name:s.name,subnet:s.prefix!==undefined?netOf(s.ip,s.prefix):undefined,gateways:[]};e.gateways.push({device:d.id,ip:s.ip,...(s.vip?{vip:s.vip}:{})});m.set(s.vlan,e);}
  for(const l of links)for(const v of [l.vlan,...(l.vlans??[])])if(v!==undefined&&!m.has(v))m.set(v,{vlan:v,gateways:[]});vlans=[...m.values()].sort((a,z)=>a.vlan-z.vlan);}
 return {devices,links,tiers:f.tiers??[],vlans};
}
function netOf(ip:string,prefix:number):string{const n=ip.split('.').reduce((a,o)=>(a<<8)+(Number(o)&255),0)>>>0,m=prefix>=32?0xffffffff:prefix<=0?0:(~((1<<(32-prefix))-1))>>>0,x=(n&m)>>>0;return `${[24,16,8,0].map(s=>(x>>>s)&255).join('.')}/${prefix}`;}
/** ".1" for an address inside a /24 or longer, else the last two octets. */
export function hostPart(ip:string,prefix?:number):string{const o=ip.split('.');if(o.length!==4)return ip;return (prefix??24)>=24?`.${o[3]}`:`.${o[2]}.${o[3]}`;}
/** Stable, readable VLAN colours (the same VLAN is the same colour everywhere). */
const PALETTE=['#d62839','#1f77b4','#2ca02c','#9467bd','#ff7f0e','#17becf','#8c564b','#e377c2','#bcbd22','#7f7f7f'];
export const vlanColor=(v:number)=>{if(v===1)return '#6b7c84';const n=v%100;/* 10,20,30… (the usual lab plan) map to distinct colours */const i=n%10===0?(n/10)%PALETTE.length:(Math.imul(v,2654435761)>>>0)%PALETTE.length;return PALETTE[i];};
