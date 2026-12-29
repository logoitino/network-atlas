/* v46: one routing design, three vendors' CLI. The scenario builders describe what each device needs (addresses, OSPF,
   BGP with policy, PIM, 802.1X …) once; a dialect writes the lines that vendor's CLI takes, and typeConfig types them.
   Lines are always the vendor's real syntax, so the guide's replay rebuilds the device from its own running-config. */
import type {Kit} from '../kit.ts';
import {typeConfig,ifName} from './common.ts';

export type Vendor='cisco'|'arista'|'juniper';
export type IfSpec={port:string;ip:string;len:number;desc?:string;pim?:boolean;igmp?:boolean;mpls?:boolean};
export type BgpNbr={ip:string;remoteAs:number;updateSource?:boolean;nextHopSelf?:boolean;rrClient?:boolean;policyIn?:string;policyOut?:string};
export type BgpSpec={asn:number;routerId:string;clusterId?:string;neighbors:BgpNbr[];networks:{prefix:string;len:number}[]};
export type PolicySpec={name:string;localPref?:number;prepend?:number[];med?:number};
export type DeviceSpec={ifaces:IfSpec[];loopback?:string;ospf?:{routerId:string;
  /** IOS/EOS `network` statements; Junos uses the interfaces themselves */networks:{prefix:string;len:number}[];passiveIfaces?:string[]};
 bgp?:BgpSpec;policies?:PolicySpec[];multicast?:{rp:string};ipRouting?:boolean};
const mask=(len:number)=>{const m=len===0?0:(0xffffffff<<(32-len))>>>0;return [24,16,8,0].map(s=>(m>>>s)&255).join('.');};
const wild=(len:number)=>mask(len).split('.').map(o=>255-Number(o)).join('.');

/** The model each vendor uses for a routed role in these labs: copper-faced so the cabling is the same for every vendor. */
export const ROUTED_MODEL:Record<Vendor,{kind:'router'|'switch';modelKey:string;label:string}>={
 cisco:{kind:'router',modelKey:'c8300-2n2s-4t2x',label:'Cisco Catalyst C8300-2N2S-4T2X'},
 arista:{kind:'switch',modelKey:'arista-720xp-48zc2',label:'Arista 720XP-48ZC2 (EOS, routed)'},
 juniper:{kind:'switch',modelKey:'ex4300-48p',label:'Juniper EX4300-48P (Junos, routed)'}};

export function configure(k:Kit,id:string,v:Vendor,s:DeviceSpec):void{
 if(v==='juniper')return typeConfig(k,id,junos(k,id,s),{flavor:'junos'});
 typeConfig(k,id,v==='arista'?eos(k,id,s):ios(k,id,s),v==='arista'?{flavor:'eos'}:{});
}

function ios(k:Kit,id:string,s:DeviceSpec):string[]{
 const L:string[]=[];
 if(s.multicast)L.push('ip multicast-routing',`ip pim rp-address ${s.multicast.rp}`);
 for(const p of s.policies??[])L.push(`route-map ${p.name} permit 10`,...(p.localPref?[`set local-preference ${p.localPref}`]:[]),...(p.prepend?.length?[`set as-path prepend ${p.prepend.join(' ')}`]:[]),...(p.med!==undefined?[`set metric ${p.med}`]:[]),'exit');
 if(s.loopback)L.push('interface Loopback0',`ip address ${s.loopback} 255.255.255.255`,...(s.multicast?['ip pim sparse-mode']:[]),'exit');
 for(const f of s.ifaces)L.push(`interface ${ifName(k,id,f.port)}`,...(f.desc?[`description ${f.desc}`]:[]),`ip address ${f.ip} ${mask(f.len)}`,...(f.pim?['ip pim sparse-mode']:[]),...(f.igmp?['ip igmp version 2']:[]),...(f.mpls?['mpls ip']:[]),'no shutdown','exit');
 if(s.ospf)L.push('router ospf 1',`router-id ${s.ospf.routerId}`,...s.ospf.networks.map(n=>`network ${n.prefix} ${wild(n.len)} area 0`),...(s.ospf.passiveIfaces?.map(p=>`passive-interface ${ifName(k,id,p)}`)??[]),'exit');
 if(s.bgp){const b=s.bgp;L.push(`router bgp ${b.asn}`,`bgp router-id ${b.routerId}`,...(b.clusterId?[`bgp cluster-id ${b.clusterId}`]:[]));
  for(const n of b.neighbors)L.push(`neighbor ${n.ip} remote-as ${n.remoteAs}`,...(n.updateSource?[`neighbor ${n.ip} update-source Loopback0`]:[]),...(n.rrClient?[`neighbor ${n.ip} route-reflector-client`]:[]),...(n.nextHopSelf?[`neighbor ${n.ip} next-hop-self`]:[]),
   ...(n.policyIn?[`neighbor ${n.ip} route-map ${n.policyIn} in`]:[]),...(n.policyOut?[`neighbor ${n.ip} route-map ${n.policyOut} out`]:[]));
  L.push(...b.networks.map(n=>`network ${n.prefix} mask ${mask(n.len)}`),'exit');}
 return L;
}
function eos(k:Kit,id:string,s:DeviceSpec):string[]{
 const L:string[]=['ip routing'];
 for(const p of s.policies??[])L.push(`route-map ${p.name} permit 10`,...(p.localPref?[`set local-preference ${p.localPref}`]:[]),...(p.prepend?.length?[`set as-path prepend ${p.prepend.join(' ')}`]:[]),...(p.med!==undefined?[`set metric ${p.med}`]:[]),'exit');
 if(s.loopback)L.push('interface Loopback0',`ip address ${s.loopback}/32`,...(s.multicast?['pim ipv4 sparse-mode']:[]),'exit');
 // a routed EOS platform (7280R3) has no switchports to turn off; a switch running EOS does
  const sw=k.d(id).kind==='switch';
  for(const f of s.ifaces)L.push(`interface ${ifName(k,id,f.port)}`,...(f.desc?[`description ${f.desc}`]:[]),...(sw?['no switchport']:[]),`ip address ${f.ip}/${f.len}`,...(f.pim?['pim ipv4 sparse-mode']:[]),...(f.igmp?['ip igmp version 2']:[]),'no shutdown','exit');
 if(s.multicast)L.push('router multicast','ipv4','routing','exit','exit','router pim sparse-mode','ipv4',`rp address ${s.multicast.rp}`,'exit','exit');
 if(s.ospf)L.push('router ospf 1',`router-id ${s.ospf.routerId}`,...s.ospf.networks.map(n=>`network ${n.prefix}/${n.len} area 0.0.0.0`),...(s.ospf.passiveIfaces?.map(p=>`passive-interface ${ifName(k,id,p)}`)??[]),'exit');
 if(s.bgp){const b=s.bgp;L.push(`router bgp ${b.asn}`,`router-id ${b.routerId}`,...(b.clusterId?[`bgp cluster-id ${b.clusterId}`]:[]));
  for(const n of b.neighbors)L.push(`neighbor ${n.ip} remote-as ${n.remoteAs}`,...(n.updateSource?[`neighbor ${n.ip} update-source Loopback0`]:[]),...(n.rrClient?[`neighbor ${n.ip} route-reflector-client`]:[]),...(n.nextHopSelf?[`neighbor ${n.ip} next-hop-self`]:[]),
   ...(n.policyIn?[`neighbor ${n.ip} route-map ${n.policyIn} in`]:[]),...(n.policyOut?[`neighbor ${n.ip} route-map ${n.policyOut} out`]:[]));
  L.push(...b.networks.map(n=>`network ${n.prefix}/${n.len}`),'exit');}
 return L;
}
function junos(k:Kit,id:string,s:DeviceSpec):string[]{
 const L:string[]=[];const unit=(port:string)=>`${ifName(k,id,port)}.0`;
 if(s.loopback)L.push(`set interfaces lo0 unit 0 family inet address ${s.loopback}/32`);
 for(const f of s.ifaces){const n=ifName(k,id,f.port);L.push(...(f.desc?[`set interfaces ${n} description "${f.desc}"`]:[]),`set interfaces ${n} unit 0 family inet address ${f.ip}/${f.len}`);}
 if(s.ospf){L.push(`set routing-options router-id ${s.ospf.routerId}`);
  if(s.loopback)L.push('set protocols ospf area 0.0.0.0 interface lo0.0 passive');
  for(const f of s.ifaces)if(s.ospf.networks.some(n=>inNet(f.ip,n.prefix,n.len)))L.push(`set protocols ospf area 0.0.0.0 interface ${unit(f.port)}${s.ospf.passiveIfaces?.includes(f.port)?' passive':''}`);}
 for(const p of s.policies??[]){const t=`set policy-options policy-statement ${p.name} term 1 then`;
  L.push(...(p.localPref?[`${t} local-preference ${p.localPref}`]:[]),...(p.prepend?.length?[`${t} as-path-prepend "${p.prepend.join(' ')}"`]:[]),...(p.med!==undefined?[`${t} metric ${p.med}`]:[]),`${t} accept`);}
 if(s.bgp){const b=s.bgp;L.push(`set routing-options autonomous-system ${b.asn}`,...(s.ospf?[]:[`set routing-options router-id ${b.routerId}`]));
  // announce the networks the way Junos does: a static discard route for the aggregate and an export policy for it
  if(b.networks.length){for(const n of b.networks)L.push(`set policy-options policy-statement ANNOUNCE term 1 from route-filter ${n.prefix}/${n.len} exact`);L.push('set policy-options policy-statement ANNOUNCE term 1 then accept');}
  const ibgp=b.neighbors.filter(n=>n.remoteAs===b.asn),ebgp=b.neighbors.filter(n=>n.remoteAs!==b.asn);
  if(ibgp.length){const g='set protocols bgp group IBGP';L.push(`${g} type internal`,...(ibgp.some(n=>n.updateSource)&&s.loopback?[`${g} local-address ${s.loopback}`]:[]),...(b.clusterId&&ibgp.some(n=>n.rrClient)?[`${g} cluster ${b.clusterId}`]:[]),
   ...(ibgp.some(n=>n.nextHopSelf)?['set policy-options policy-statement NHS term 1 then next-hop self',`${g} export NHS`]:[]),...ibgp.map(n=>`${g} neighbor ${n.ip}`));}
  // the neighbour carries its own peer-as (the form this lab's Junos parser attaches group policy to)
  ebgp.forEach((n,i)=>{const g=`set protocols bgp group EBGP${i+1}`;L.push(`${g} type external`,`${g} neighbor ${n.ip} peer-as ${n.remoteAs}`,...(n.policyIn?[`${g} import ${n.policyIn}`]:[]),...(n.policyOut?[`${g} export [ ${n.policyOut} ANNOUNCE ]`]:b.networks.length?[`${g} export ANNOUNCE`]:[]));});}
 if(s.multicast)L.push(`set protocols pim rp static address ${s.multicast.rp}`,...s.ifaces.filter(f=>f.pim).map(f=>`set protocols pim interface ${unit(f.port)} mode sparse`),...(s.loopback?['set protocols pim interface lo0.0 mode sparse']:[]),...s.ifaces.filter(f=>f.igmp).map(f=>`set protocols igmp interface ${unit(f.port)} version 2`));
 return L;
}
const ip2n=(ip:string)=>ip.split('.').reduce((a,o)=>a*256+Number(o),0);
const inNet=(ip:string,net:string,len:number)=>{const m=len===0?0:Math.floor(ip2n(ip)/2**(32-len)),n=len===0?0:Math.floor(ip2n(net)/2**(32-len));return m===n;};
