/* Helpers the scenario builders share: an empty draft, routed point-to-point links, NAT and static routes.
   (The tier planners keep their own copies private; these are the same ideas with scenario-friendly addressing.) */
import type {CableType,Kind} from '../../board.ts';
import type {NetConfig,Acl,IpsecTunnel} from '../../net/types.ts';
import type {ApplianceModel,Reference} from '../../references.ts';
import {Kit,subnet,type Subnet} from '../kit.ts';
import type {Draft} from '../campus.ts';

export type M={kind:Kind;modelKey?:ApplianceModel;reference?:Reference;label:string};
export const mk=(m:M)=>m.reference?{reference:m.reference}:{modelKey:m.modelKey};
export const P2P='255.255.255.254';
export const M30='255.255.255.252';
export const M24='255.255.255.0';

export const draft=(k:Kit):Draft=>({k,title:'',summary:'',topology:'',rationale:[],warnings:[],config:[],vlans:[],scale:{maxUsers:0,uplinkGbps:0,oversubscription:''},dhcp:[],probes:[]});

/** A routed /31 between two devices, addressed out of a scenario-local block. */
export function routed(k:Kit,a:string,z:string,types:CableType[],o:{conA?:string[];conZ?:string[];base?:string;n?:number}={}):{aIp:string;zIp:string;type:CableType;pa:string;pz:string}{
 const l=k.link(a,z,types,{conA:o.conA,conZ:o.conZ});
 const n=o.n??nextP2p(),base=o.base??'10.254';
 const aIp=`${base}.${Math.floor(n/128)}.${(n%128)*2}`,zIp=`${base}.${Math.floor(n/128)}.${(n%128)*2+1}`;
 Object.assign(k.iface(a,l.pa),{ip:aIp,mask:P2P,routed:true,description:`to ${k.d(z).name}`});
 Object.assign(k.iface(z,l.pz),{ip:zIp,mask:P2P,routed:true,description:`to ${k.d(a).name}`});
 return {aIp,zIp,type:l.type,pa:l.pa,pz:l.pz};
}
let p2p=0;
export const resetP2p=()=>{p2p=0;};
const nextP2p=()=>p2p++;

export function addRoute(k:Kit,id:string,prefix:string,mask:string,nextHop:string,o:{ad?:number;iface?:string;track?:number}={}){
 const n=k.net(id);n.routes=[...(n.routes??[]),{prefix,mask,nextHop,...o} as NonNullable<NetConfig['routes']>[number]];
}
export const natAcl=(net:string,len:number):Acl=>({type:'standard',rules:[{seq:10,action:'permit',src:net,srcWild:wild(len)}]});
const wild=(len:number)=>[24,16,8,0].map(s=>Math.floor((2**(32-len)-1)/2**s)%256).join('.');

/** An IPsec VTI pair: the same tunnel from both ends, ready to drop into each device's `net.vpn.ipsec`. */
export function vtiPair(o:{name:string;aPublic:string;zPublic:string;aTunnel:string;zTunnel:string;psk:string;mask?:string}):[IpsecTunnel,IpsecTunnel]{
 // IKEv1 (`crypto isakmp`) is what this lab's IOS CLI types end to end, so a guide can build the tunnel by hand
 // and watch it come up; real deployments should prefer IKEv2 and the guide says so.
 const ike={version:1 as const,enc:'aes256',hash:'sha256',dh:14},esp={enc:'aes256',hash:'sha256',pfs:14}; // 'aes256' is how the CLI stores `encryption aes 256`
 const one=(local:string,peer:string,tip:string):IpsecTunnel=>({name:o.name,kind:'vti',local:`ip:${local}`,peer,psk:o.psk,ike,esp,localNets:[],remoteNets:[],tunnelIp:{ip:tip,mask:o.mask??M30},mss:1360});
 return [one(o.aPublic,o.zPublic,o.aTunnel),one(o.zPublic,o.aPublic,o.zTunnel)];
}
/** A public /30 hand-off from the ISP router to a site edge, returning the edge's WAN port and addresses. */
export function circuit(k:Kit,ispId:string,edge:string,block:string,mbps:number,label:string):{pz:string;ispIp:string;edgeIp:string;type:CableType}{
 const sn=subnet(block,30);
 // a hand-off is fibre above a gig, copper below — but take whichever the two devices can actually terminate
 const fibre=()=>k.link(ispId,edge,['os2-lc-lc','om4-lc-lc'],{conA:['SFP+','SFP28'],conZ:['SFP+','SFP28','SFP']});
 const copper=()=>k.link(ispId,edge,['cat6-ethernet'],{conA:['RJ45'],conZ:['RJ45']});
 const order=mbps>1000?[fibre,copper]:[copper,fibre];
 let l:{pa:string;pz:string;type:CableType}|undefined,why='';
 for(const attempt of order){try{l=attempt();break;}catch(e){why=(e as Error).message;}}
 if(!l)throw new Error(why||`planner: no ${label} hand-off port`);
 Object.assign(k.iface(ispId,l.pa),{ip:sn.gw,mask:sn.mask,description:`${label} hand-off`});
 Object.assign(k.iface(edge,l.pz),{ip:sn.gw2,mask:sn.mask,nat:'outside',description:`${label} (${mbps>=1000?`${mbps/1000} Gb/s`:`${mbps} Mb/s`})`});
 return {pz:l.pz,ispIp:sn.gw,edgeIp:sn.gw2,type:l.type};
}
export {subnet};
export type {Subnet,Draft,Kit};
