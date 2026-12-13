/* Campus generators: home, small business, commercial (collapsed core) and enterprise (three-tier).
   Every generator returns a cabled, configured board plus the explanation a learner reads. */
import {make,ports,type CableType,type Device,type Kind} from '../board.ts';
import {jackFor} from '../panels.ts';
import {unifiRole} from '../cli/unifi.ts';
import {flavorOf} from '../cli/common.ts';
import {applianceModels,type ApplianceModel,type Reference} from '../references.ts';
import {poeBudget,poePort} from '../portTelemetry.ts';
import type {Acl,DhcpPool,NetConfig} from '../net/types.ts';
import {portDisplayName} from '../portNames.ts';
import {apCountFor,AP_RULE,AP_RULE_WHY,apRuleWhy} from './wifi.ts';
import {areaText} from './units.ts';
import {PD_W,PD_CLASS,poeNeed,poeFits,HEADROOM,POE_HEADROOM_WHY} from './poe.ts';
import {fhrpEntry,fhrpName,Kit,subnet,prefixFor,wildcard,type Subnet} from './kit.ts';
import {modelSpec,cameraFor} from './advisor.ts';
import type {Probe} from './verify.ts';
import type {Plan,PlanRequest} from './types.ts';

export type M={kind:Kind;modelKey?:ApplianceModel;reference?:Reference;label:string};
export type Draft={k:Kit;title:string;summary:string;topology:string;rationale:string[];warnings:string[];config:string[];vlans:Plan['vlans'];scale:Plan['scale'];dhcp:string[];probes:Probe[]};
type V={id:number;name:string;purpose:string;sn:Subnet};

const AP_DRAW=PD_W; // PD draw per data sheet; the switch budget is spent in PSE class watts (src/planner/poe.ts)
const FIBER_UP:CableType[]=['om4-lc-lc','os2-lc-lc'];
const FIBER_CONN=['SFP+','SFP28','SFP56','SFP']; // uplink cages (never STACK / QSFP stacking ports)
const P2P='255.255.255.254';
const WAN30='255.255.255.252';
const OSPF_ALL={net:'10.0.0.0',wildcard:'0.255.255.255',area:0};
const ceil=Math.ceil;

/** Equivalent models per vendor (only models this lab simulates). */
/** Catalog entry → M (label from the catalog); `fallback` when the model is not in this build's catalog. */
export function cat(kind:Kind,key:string,fallback?:M):M{
 const m=(applianceModels as Record<string,{key:ApplianceModel;brand:string;model:string}[]>)[kind]?.find(x=>x.key===key);
 return m?{kind,modelKey:m.key,label:`${m.brand} ${m.model.split(' · ')[0]}`}:fallback??{kind,modelKey:key as ApplianceModel,label:key};
}
/** Equivalent models per tier, vendor and budget (only models this lab simulates; newer SMB/consumer lines when present). */
/** UniFi kit (newest line the catalog has, falling back to the UniFi models already modelled). */
/** Does this device have a port with this connector? */
export function hasConn(d:Device,conn:string):boolean{return ports(d).some(p=>jackFor(d,p)?.conn===conn);}
const mConn=(m:M,conn:string)=>hasConn({...make(m.kind,0),...(m.reference?{reference:m.reference}:{modelKey:m.modelKey})} as Device,conn);
export function unifiKit(){
 const usw=cat('switch','usw-pro-24-poe');
 // home: a gateway with Wi-Fi built in (UDR7 / UniFi Express 7); SMB: Cloud Gateway (UCG-Max) + U7 APs; commercial: UDM-Pro-Max (SFP+ to the cores)
 const gwHome=cat('router','udr7',cat('router','ux7',cat('router','ucg-ultra',cat('router','udm-pro')))),gwSmb=cat('router','ucg-max',cat('router','udm-pro')),gwSfp=cat('router','udm-pro-max',cat('router','udm-pro'));
 return {gwHome,gwSmb,gw:mConn(gwSfp,'SFP+')?gwSfp:cat('router','udm-pro'),access:pickModel('switch',/usw-?pro-?max|pro max/i,usw),
  agg:pickModel('switch',/aggregation|usw-?agg/i,cat('switch','c9500-48y4c')),ap:pickModel('ap',/\bu7|u7-?pro/i,cat('ap','u6-pro',cat('ap','cw9166i'))),
  nvr:pickModel('server',/^unvr$|unvr/i,cat('server','r660')),camera:pickModel('workstation',/^g5-|\bg5\b/i,{kind:'workstation',modelKey:'optiplex-7010t',label:'IP camera'})};
}
/** Arista campus / DC kit (falls back to the Arista models already modelled, then Cisco equivalents). */
export function aristaKit(){
 const r3=cat('switch','arista-7280sr3-48yc8',cat('switch','c9500-48y4c'));
 return {access:pickModel('switch',/720xp/i,cat('switch','c9300-48p')),core:pickModel('switch',/7050sx|7280sr3|7280r3/i,r3),
  spine:pickModel('switch',/7060x6|7050dx4/i,cat('switch','arista-7050cx3-32s',r3)),border:pickModel('switch',/7280cr3a/i,r3)};
}
export function campusModels(req:PlanRequest){
 const v=req.vendor??'cisco',t=req.tier,small=t==='home'||t==='small-business',low=req.budget==='low',high=req.budget==='high';
 const C9200L=cat('switch','c9200l-24p-4x'),C9300=cat('switch','c9300-48p');
 let access:M,ap:M,fw:M;
 if(v==='unifi'&&t!=='enterprise'){const u=unifiKit();access=u.access;ap=u.ap;fw=t==='small-business'?u.gwSmb:u.gw;}
 else if(t==='small-business'){
  if(v==='juniper'){access=cat('switch','ex2300-48p',cat('switch','ex4300-48p'));ap=cat('ap','cw9166i');fw=cat('firewall','fortigate-100f');}
  else if(v==='aruba'){access=cat('switch','cx6100-48g',cat('switch','cx6300m-48p'));ap=cat('ap','ap-635');fw=cat('firewall','fortigate-100f');}
  else if(v==='mixed'){access=cat('switch','fs-148f-poe',C9200L);ap=cat('ap','fap-231f',cat('ap','cw9166i'));fw=cat('firewall','fortigate-100f');}
  else if(low){access=cat('switch','usw-pro-24-poe',C9200L);ap=cat('ap','u6-pro',cat('ap','cw9166i'));fw=cat('router','udm-pro',cat('firewall','fortigate-100f'));}
  else{access=C9200L;ap=cat('ap','cw9166i');fw=cat('firewall','fpr-1140');}
 }else if(t==='home'){access=C9200L;ap=cat('ap','cw9166i');fw=cat('firewall','fortigate-100f');}
 else{
  access=v==='juniper'?(low?cat('switch','ex2300-48p',cat('switch','ex4300-48p')):cat('switch','ex4300-48p')):v==='aruba'?(low&&t==='commercial'?cat('switch','cx6100-48g',cat('switch','cx6300m-48p')):cat('switch','cx6300m-48p')):v==='mixed'?cat('switch','fs-148f-poe',C9300):high?cat('switch','c9300x-48hx',C9300):C9300;
  ap=v==='aruba'?cat('ap','ap-635'):v==='mixed'?cat('ap','fap-231f',cat('ap','cw9166i')):cat('ap','cw9166i');
  fw=high||(req.internetMbps??0)>5000?cat('firewall','pa-3220'):cat('firewall','fortigate-100f');
 }
 const core:M=v==='unifi'&&t==='commercial'?unifiKit().agg:v==='arista'?aristaKit().core:v==='juniper'?{kind:'switch',reference:'qfx5120-48y',label:'Juniper QFX5120-48Y'}:v==='aruba'?{kind:'switch',reference:'cx-8325-jl625a',label:'HPE Aruba CX 8325'}:{kind:'switch',modelKey:'c9500-48y4c',label:'Cisco Catalyst C9500-48Y4C'};
 if(v==='arista'&&!small){access=aristaKit().access;}
 const server:M=v==='unifi'&&small?unifiKit().nvr:v==='aruba'?cat('server','dl380-g11'):low?cat('server','r660'):cat('server','r760');
 const router:M=cat('router','c8300-2n2s-4t2x');
 const pc:M=cat('workstation','optiplex-7010t'),phone:M=cat('phone','cp-8841');
 const sp=modelSpec(String(access.modelKey),'switch');
 return {access,core,fw,ap,server,router,pc,phone,accessPorts:sp.rj45||48,poeW:sp.poeW??0};
}
const mk=(m:M)=>m.reference?{reference:m.reference}:{modelKey:m.modelKey};

/** Ports and AP counts for one site. */
export function demand(req:PlanRequest,users=req.users){
 const share=users/Math.max(1,req.users);
 const wired=Math.round((req.wiredDevices??req.users)*share),phones=req.voip?users:0;
 // the shared AP rule (clients per AP and area per AP); a site's share of the floor area follows its share of the users
 const aps=req.wifi?apCountFor(users,{density:req.wifiDensity,floorAreaM2:req.floorAreaM2?req.floorAreaM2*share:undefined}).aps:0,cams=Math.round((req.cameras??0)*share);
 return {wired,phones,aps,cams,ports:wired+phones+aps+cams};
}

/** Management VLAN: 99 (MGMT) normally; UniFi manages switches and APs on the Default network (VLAN 1, untagged). */
export const mgVlan=(req:PlanRequest)=>req.vendor==='unifi'&&req.tier!=='enterprise'?1:99;
function vlanSet(req:PlanRequest,o2:number,users:number,servers:number):V[]{
 const d=demand(req,users),list:V[]=[];
 const add=(id:number,name:string,purpose:string,hosts:number)=>list.push({id,name,purpose,sn:subnet(`10.${o2}.${id}.0`,prefixFor(hosts))});
 add(10,'DATA','Wired desktops and the corporate Wi-Fi SSID.',d.wired+(req.wifi?users:0));
 if(req.voip)add(20,'VOICE','IP phones: separate broadcast domain so QoS can prioritise calls and a PC problem cannot affect voice.',d.phones);
 if(req.guestWifi&&req.wifi)add(30,'GUEST','Guest Wi-Fi SSID: internet only, denied to internal subnets by an ACL.',ceil(users/2));
 if(d.cams)add(40,'CAMERAS','PoE security cameras and the recorder; isolated so user PCs cannot reach video streams.',d.cams);
 if(servers)add(50,'SERVERS','On-site servers with static addresses.',servers*2);
 if(mgVlan(req)===1)add(1,'Default','UniFi Default network: switch and AP management (untagged native VLAN on uplinks and AP ports), like a real UniFi deployment.',30+d.aps);
 else add(99,'MGMT','Switch and AP management: keeps device logins off user VLANs.',30+d.aps);
 return list;
}
/** Lease times the planner and the handbook agree on (audit A322): a working day for staff VLANs, so a laptop keeps
    its address across a day at a desk; two hours for guest, where devices come and go all day and the pool has to be
    reused. A design choice, not a standard — the trade-off is pool churn against address reuse. */
export const LEASE_MIN={office:8*60,guest:2*60} as const;
export const LEASE_WHY='Leases: 8 h on staff VLANs (one working day), 2 h on guest (high churn, so addresses come back quickly). A design choice, not a standard.';
const pool=(v:V,gw:string,dns:string):DhcpPool=>({name:v.name,network:v.sn.network,mask:v.sn.mask,gateway:gw,dns,excluded:[`${v.sn.host(1)}-${v.sn.host(20)}`],leaseMin:/guest/i.test(v.name)?LEASE_MIN.guest:LEASE_MIN.office});
/* Guests may still reach their own gateway (ping, DHCP renew, DNS forwarder) before the internal deny. */
const guestAcl=(v:V,internal:string,len:number):Acl=>({type:'extended',rules:[...[v.sn.gw,(v.sn as {gw2?:string}).gw2].filter(Boolean).map((g,i)=>({seq:5+i,action:'permit' as const,proto:'ip' as const,src:v.sn.network,srcWild:wildcard(v.sn.len),dst:`host ${g}`})),{seq:10,action:'deny',proto:'ip',src:v.sn.network,srcWild:wildcard(v.sn.len),dst:internal,dstWild:wildcard(len)},{seq:20,action:'permit',proto:'ip',src:'any',dst:'any'}]});
/** Cameras talk only to the recorder/server VLAN; everything else (user PCs, guests, internet) is denied in both directions
    because replies from the camera are filtered too. */
/* DHCP first: an inbound interface ACL also filters the camera's DISCOVER (UDP 67), so the deny at the end would stop every lease (checker, 2026-12-12) */
/* DHCP DISCOVER to the broadcast address only (UDP 67): not every VLAN and the internet (checker round 4, as build.ts camAclOf) */
const cameraAcl=(v:V,servers?:Subnet):Acl=>({type:'extended',rules:[{seq:3,action:'permit' as const,proto:'udp' as const,src:'any',dst:'host 255.255.255.255',dport:67},...[v.sn.gw,v.sn.gw2].map((g,i)=>({seq:5+i,action:'permit' as const,proto:'ip' as const,src:v.sn.network,srcWild:wildcard(v.sn.len),dst:`host ${g}`})),...(servers?[{seq:10,action:'permit' as const,proto:'ip' as const,src:v.sn.network,srcWild:wildcard(v.sn.len),dst:servers.network,dstWild:wildcard(servers.len)}]:[]),{seq:20,action:'deny',proto:'ip',src:'any',dst:'any'}]});
/** "9 access switches needed; 8 drawn" — one consistent sentence for every representative count. */
export const drawnNote=(needed:number,drawn:number,noun:string)=>needed>drawn?`${needed} ${noun} needed; ${drawn} drawn on the map (each icon stands for ${(needed/drawn).toFixed(1)}; the bill of materials counts all ${needed}).`:'';
/** First catalog model of `kind` whose key or name matches (new consumer/SMB models are used as soon as they exist). */
export function pickModel(kind:Kind,re:RegExp,fallback:M):M{
 const m=(applianceModels as Record<string,{key:ApplianceModel;brand:string;model:string}[]>)[kind]?.find(x=>re.test(x.key)||re.test(x.model));
 return m?{kind,modelKey:m.key,label:`${m.brand} ${m.model}`}:fallback;
}
const isMesh=(m:M)=>/mesh|satellite|deco|orbi/i.test(`${m.modelKey} ${m.label}`);
/** First catalog model matching the first pattern that matches anything (patterns in order of preference). */
export function pickPreferred(kind:Kind,res:RegExp[],fallback:M):M{for(const re of res){const m=pickModel(kind,re,undefined as unknown as M);if(m)return m;}return fallback;}
const natAcl=(net:string,len:number):Acl=>({type:'standard',rules:[{seq:10,action:'permit',src:net,srcWild:wildcard(len)}]});

/** ISP router standing in for the internet: Loopback0 8.8.8.8 is the test destination. */
export function isp(k:Kit,x:number):string{
 return k.add('router','ISP / Internet',x,60,{modelKey:'c8300-2n2s-4t2x',net:{loopbacks:{'0':{ip:'8.8.8.8',mask:'255.255.255.255',description:'Internet test host'}},ifaces:{}}});
}
/** Internet circuit: a /30 from the ISP. Above 1 Gb/s the handoff is single-mode fibre (10G SFP+ LR), else copper from the ONT. Returns the firewall's WAN port. */
/** Home internet: ISP → GPON fibre → provider ONT (Nokia G-010G-P) → Cat6 → router WAN. The ONT is provider-owned and
    provisioned (no customer config): it routes the ISP's access /30 to the customer /30. Used when the ONT model exposes a
    cableable PON port; otherwise the router takes the copper handoff directly (the ONT is still listed in the BOM). */
function homeHandoff(k:Kit,ispId:string,gw:string,req:PlanRequest){
 const mbps=req.internetMbps??500,ontKey='nokia-g-010g-p';
 const probe=(applianceModels.router as {key:string}[]).some(x=>x.key===ontKey)?{...make('router',0),modelKey:ontKey} as Device:undefined;
 const pon=probe?ports(probe).find(p=>/^(LC|SC|SC\/APC|PON)$/i.test(jackFor(probe,p)?.conn??'')):undefined;
 if(!probe||!pon){k.item('Fibre ONT (provider)','other',{},1,'The ISP provisions an ONT where the fibre enters the home; its LAN port feeds the router WAN (drawn as a direct copper handoff).');return wan(k,ispId,gw,0,mbps,req.users);}
 const g=k.d(gw),ont=k.add('router','ISP ONT (carrier)',g.x,g.y-110,{modelKey:ontKey});
 let f:{pa:string;pz:string;type:CableType};
 try{f=k.link(ispId,ont,['os2-sc-apc','os2-lc-lc'],{conA:['SFP+','SFP'],pz:pon});}
 catch{k.b={...k.b,devices:k.b.devices.filter(d=>d.id!==ont)};k.item('Fibre ONT (provider)','other',{},1,'The ISP provisions an ONT where the fibre enters the home; its LAN port feeds the router WAN (drawn as a direct copper handoff).');return wan(k,ispId,gw,0,mbps,req.users);}
 // Access /30 inside the site's public block (203.0.113.4/30) so the world view renumbers it with the rest of the site.
 Object.assign(k.iface(ispId,f.pa),{ip:'203.0.113.5',mask:WAN30,description:'GPON access to the home ONT'});
 Object.assign(k.iface(ont,f.pz),{ip:'203.0.113.6',mask:WAN30,description:'PON (provider)'});
 const l=k.link(ont,gw,['cat6-ethernet'],{conA:['RJ45'],pz:'Cu1'});
 Object.assign(k.iface(ont,l.pa),{ip:'203.0.113.1',mask:WAN30,description:'LAN 1 to customer router'});
 k.net(ont).routes=[{prefix:'0.0.0.0',mask:'0.0.0.0',nextHop:'203.0.113.5'}];k.net(ont).ipRouting=true;
 const isn=k.net(ispId);isn.routes=[...(isn.routes??[]),{prefix:'203.0.113.0',mask:WAN30,nextHop:'203.0.113.6'}];
 Object.assign(k.iface(gw,l.pz),{ip:'203.0.113.2',mask:WAN30,nat:'outside',description:`WAN to ISP ONT (${mbps>=1000?`${mbps/1000} Gb/s`:`${mbps} Mb/s`} circuit, ${req.users} users)`});
 const gn=k.net(gw);gn.routes=[...(gn.routes??[]),{prefix:'0.0.0.0',mask:'0.0.0.0',nextHop:'203.0.113.1'}];
 k.run('ISP','ISP ONT (carrier)',f.type,'GPON fibre from the provider to the ONT on the wall (provider-owned, provisioned remotely; nothing to configure).');
 k.run('ISP ONT (carrier)','Wi-Fi router',l.type,'Cat6 from the ONT LAN port to the router WAN (Internet) port.');
 return l.pz;
}
export function wan(k:Kit,ispId:string,fw:string,n:number,mbps=1000,users?:number):string{
 const base=4*n;let l:{pa:string;pz:string;type:CableType};
 try{l=mbps>1000?k.link(ispId,fw,['os2-lc-lc'],{conA:['SFP+'],conZ:['SFP+']}):k.link(ispId,fw,['cat6-ethernet'],{pa:`Cu${n+1}`,pz:'Cu1'});}
 catch{l=k.link(ispId,fw,['cat6-ethernet'],{conA:['RJ45'],conZ:['RJ45']});}
 k.iface(ispId,l.pa).ip=`203.0.113.${base+1}`;k.iface(ispId,l.pa).mask=WAN30;
 Object.assign(k.iface(fw,l.pz),{ip:`203.0.113.${base+2}`,mask:WAN30,nat:'outside',description:`WAN to ISP (${mbps>=1000?`${mbps/1000} Gb/s`:`${mbps} Mb/s`} circuit${users?`, ${users} users`:''})`});
 const net=k.net(fw);net.routes=[...(net.routes??[]),{prefix:'0.0.0.0',mask:'0.0.0.0',nextHop:`203.0.113.${base+1}`}];
 k.run('Firewall WAN','ISP handoff',l.type,l.type==='os2-lc-lc'?`${mbps/1000} Gb/s internet circuit on single-mode fibre (10G LR) from the ISP; the firewall NATs every inside subnet to this public address.`:'Copper handoff from the ISP modem/ONT; the firewall NATs every inside subnet to this one public address.');
 return l.pz;
}
type Ep={kind:Kind;name:string;vlan:number;model:M;trunk?:number[];staticIp?:{ip:string;mask:string;gw:string};/** Wi-Fi client: associates to this SSID (no cable) */wifi?:{ssid:string;psk:string}};
/** Cable endpoints to an access switch and set each port's VLAN profile. Returns their ids. */
/** Cable an endpoint to an RJ-45 port: PoE-capable ports first for powered devices (APs, phones, cameras); Cat6A falls
    back to Cat6 and a PoE switch whose per-port PoE data cannot be read falls back to any RJ-45 port. */
function linkPd(k:Kit,id:string,sw:string,type:CableType,powered:boolean){
 const types:CableType[]=type==='cat6a-ethernet'?['cat6a-ethernet','cat6-ethernet']:[type];
 if(powered&&poeBudget(k.d(sw))){try{return k.link(id,sw,types,{conA:['RJ45'],conZ:['RJ45'],filterZ:(d:Device,p:string)=>poePort(d,p)});}catch{/* fall through */}}
 return k.link(id,sw,types,{conA:['RJ45'],conZ:['RJ45']});
}
function endpoints(k:Kit,dr:Draft,sw:string,list:Ep[],x0:number,y:number):string[]{
 const ids:string[]=[];
 list.forEach((e,i)=>{
  const net:NetConfig=e.staticIp?{host:{mode:'static',ip:e.staticIp.ip,mask:e.staticIp.mask,gateway:e.staticIp.gw}}:{host:{mode:'dhcp'},...(e.wifi?{wifi:{ssid:e.wifi.ssid,psk:e.wifi.psk}}:{})};
  const id=k.add(e.kind,e.name,x0+i*46,y+(i%2)*70,{...mk(e.model),vlan:e.vlan,net});
  if(e.wifi){const ap=[...ids].reverse().find(x=>k.d(x).kind==='ap');if(ap)(k.d(id).net!.wifi as {ap?:string}).ap=ap;dr.dhcp.push(id);ids.push(id);return;}
  const type:CableType=e.kind==='ap'?'cat6a-ethernet':'cat6-ethernet';
  const powered=e.kind==='ap'||e.kind==='phone'||/camera/i.test(e.name);
  // horizontal cabling (TIA-568, ≤ 90 m from the IDF) and riser lengths come from the shared floor-plan model (src/path/lengths.ts)
  const l=e.kind==='server'?k.link(id,sw,(['cat6-ethernet'] as CableType[]).concat(FIBER_UP),{conA:['RJ45','SFP28','SFP+'],conZ:['RJ45','SFP28','SFP+','SFP56']}):linkPd(k,id,sw,type,powered);
  if(e.trunk)k.trunk(sw,l.pz,e.trunk,e.vlan);else k.access(sw,l.pz,e.vlan);
  if(e.kind==='server'||e.kind==='ap')k.iface(sw,l.pz).description=`${e.kind==='ap'?'AP':'server'} ${e.name}`;
  if(e.kind!=='server'&&!e.staticIp)dr.dhcp.push(id);
  ids.push(id);
 });
 return ids;
}
function draft(k:Kit):Draft{return {k,title:'',summary:'',topology:'',rationale:[],warnings:[],config:[],vlans:[],scale:{maxUsers:0,uplinkGbps:0,oversubscription:''},dhcp:[],probes:[]};}
const vrow=(v:V,gw:string)=>({id:v.id,name:v.name,subnet:v.sn.cidr,gateway:gw,purpose:v.purpose});

/* ======================================================================== HOME */
export function planHome(req:PlanRequest):Draft{
 const k=new Kit(),dr=draft(k),m=campusModels(req),guest=Boolean(req.guestWifi&&req.wifi);
 const net=isp(k,1100);
 // Home-class gear when the catalog has it (consumer Wi-Fi router / small switch / mesh node); otherwise the smallest gateway modeled.
 const fallbackGw:M=req.budget==='high'?m.fw:{kind:'firewall',modelKey:'fortigate-100f',label:'Fortinet FortiGate 100F'};
 const gwM=req.vendor==='unifi'?unifiKit().gwHome:pickModel('router',/wi-?fi\s*\d?.*router|home|consumer|gateway|archer|nighthawk|eero|unifi.*(dream|gateway)|meraki\s*z/i,pickModel('firewall',/home|consumer|wi-?fi|meraki\s*mx6|fortigate\s*(40|60)/i,fallbackGw));
 const gw=k.add(gwM.kind,'Wi-Fi router',1100,220,{...mk(gwM)});
 homeHandoff(k,net,gw,req);
 const lan=subnet('192.168.1.0',24),gst=subnet('192.168.30.0',24);
 Object.assign(k.iface(gw,'Cu2'),{ip:lan.gw,mask:lan.mask,nat:'inside',description:'Home LAN'});
 const g=k.net(gw);
 g.dhcpPools=[{name:'HOME',network:lan.network,mask:lan.mask,gateway:lan.gw,dns:lan.gw,excluded:['192.168.1.1-192.168.1.20'],leaseMin:LEASE_MIN.office}];
 g.acls={NAT:natAcl('192.168.0.0',16)};g.nat={overload:{acl:'NAT',iface:'Cu1'}};
 if(guest){
  (k.iface(gw,'Cu2').sub??={})['30']={vlan:30,ip:gst.gw,mask:gst.mask,aclIn:'GUEST-IN',nat:'inside'} as never;
  g.dhcpPools.push({name:'GUEST',network:gst.network,mask:gst.mask,gateway:gst.gw,dns:gst.gw,excluded:['192.168.30.1-192.168.30.20'],leaseMin:LEASE_MIN.guest});
  g.acls['GUEST-IN']={type:'extended',rules:[{seq:5,action:'permit',proto:'ip',src:gst.network,srcWild:'0.0.0.255',dst:`host ${gst.gw}`},{seq:10,action:'deny',proto:'ip',src:gst.network,srcWild:'0.0.0.255',dst:'192.168.0.0',dstWild:'0.0.255.255'},{seq:20,action:'permit',proto:'ip',src:'any',dst:'any'}]};
 }
 // Coherent home kits: a full UniFi stack (UniFi gateway with Wi-Fi + UniFi switch/AP, all run from the UniFi Network app on the
 // gateway) for vendor 'unifi' or a high budget; otherwise a consumer Wi-Fi router whose own radio covers the house, with a small
 // switch used out of the box as an unmanaged switch (the catalog has no consumer smart switch; a UniFi switch that is never
 // adopted behaves as an unmanaged switch: every port in VLAN 1, PoE on, nothing to configure).
 const uniStack=req.vendor==='unifi'||Boolean(unifiRole({kind:gwM.kind,modelKey:gwM.modelKey} as Device));
 const swM0=req.vendor==='unifi'?cat('switch','usw-lite-8-poe',unifiKit().access):pickPreferred('switch',[/usw-lite-8/i,/usw-flex|usw-lite/i,/unmanaged|smart|desktop|8-?port|\b8p\b|cbs\d|9200cx|1300|6100|ex2300-c|usw/i],req.vendor==='juniper'||req.vendor==='aruba'?m.access:{kind:'switch',modelKey:'c9200l-24p-4x',label:'Cisco Catalyst C9200L-24P-4X'});
 const swM=uniStack?swM0:cat('switch','usw-lite-8-poe',swM0);
 const sw=k.add('switch',uniStack?'Home switch':'Home switch (unmanaged)',1100,400,{...mk(swM)});
 const up=k.link(gw,sw,['cat6-ethernet'],{pa:'Cu2',conZ:['RJ45']});
 if(uniStack){if(guest)k.trunk(sw,up.pz,[1,30]);else k.access(sw,up.pz,1);}
 k.run('Home gateway LAN','PoE switch',up.type,'One copper link; the gateway is the DHCP server and default gateway for the whole house.');
 const wired=Math.min(Math.max(1,req.wiredDevices??req.users),3),eps:Ep[]=[];
 for(let i=0;i<wired;i++)eps.push({kind:'workstation',name:`PC-${i+1}`,vlan:1,model:m.pc});
 // a home AP: the in-wall U7 Pro Wall (consumer-friendly, no ceiling mount) when it exists
 const apM=req.vendor==='unifi'?cat('ap','u7-pro-wall',unifiKit().ap):pickPreferred('ap',[/mesh|satellite|deco|orbi/i,/u7-pro-wall/i,/unifi|u6/i],m.ap);
 // consumer kit: the AP is set up standalone (its phone app, no controller) on the flat LAN; the guest SSID lives on the router's own radio
 if(req.wifi){eps.push({kind:'ap',name:isMesh(apM)?'Wi-Fi mesh node':'Wi-Fi AP',vlan:1,model:apM,...(guest&&uniStack?{trunk:[1,30]}:{})});eps.push({kind:'workstation',name:'LAPTOP-1',vlan:1,model:{kind:'workstation',modelKey:'precision-5680',label:'Laptop'},wifi:{ssid:'HOME',psk:'Home-WiFi-2026'}});}
 if(req.voip)eps.push({kind:'phone',name:'PHONE-1',vlan:1,model:m.phone});
 if(guest)eps.push({kind:'workstation',name:'GUEST-LAPTOP-1',vlan:30,model:{kind:'workstation',modelKey:'precision-5680',label:'Guest device'},...(req.wifi?{wifi:{ssid:'HOME-GUEST',psk:'Guest-WiFi-2026'}}:{})});
 const ids=endpoints(k,dr,sw,eps,880,600);
 if(!uniStack){// unmanaged switch: no configuration at all (every port VLAN 1); guests join the router's own radio
  // the guest network is internal to the router (its radio's guest bridge): no tagged VLAN 30 on the LAN cable to the switch
  {const lan2=k.iface(gw,'Cu2'),gsub=lan2.sub?.['30'];const spare=ports(k.d(gw)).filter(p=>/^Cu/.test(p)&&p!=='Cu1'&&p!=='Cu2'&&!k.b.cables.some(c=>(c.a.device===gw&&c.a.port===p)||(c.b.device===gw&&c.b.port===p))).at(-1);
   if(gsub&&spare){delete lan2.sub!['30'];if(!Object.keys(lan2.sub!).length)delete lan2.sub;Object.assign(k.iface(gw,spare),{description:'Guest Wi-Fi bridge (internal)',sub:{'30':gsub}});}}
  dr.rationale.push('Consumer kit: the Wi-Fi router does NAT, DHCP and the guest Wi-Fi on its own radio; the AP is set up standalone in its phone app (no controller) and bridges HOME onto the flat LAN; the small switch is used unmanaged, so nothing on it needs configuring.');
  for(const id of ids){const w=k.d(id).net?.wifi;if(w&&w.ssid!=='HOME')(w as {ap?:string}).ap=gw;}
  const sd=k.d(sw);delete sd.portProfiles;delete sd.net;}
 let nas:string|undefined;
 if(req.servers>0){nas=k.add('server','NAS-1',1500,600,{modelKey:'r660',net:{host:{mode:'static',ip:'192.168.1.10',mask:lan.mask,gateway:lan.gw}}});const l=k.link(nas,sw,['cat6-ethernet'],{conA:['RJ45'],conZ:['RJ45']});k.access(sw,l.pz,1);}
 k.run('PCs, AP, phone','PoE switch','cat6-ethernet','Cat6 to every device; the AP uses Cat6A so its multigigabit port can run above 1 Gb/s.');
 k.item('Internet gateway (Wi-Fi router)',gwM.kind,mk(gwM),1,gwM.modelKey==='fortigate-100f'||gwM.modelKey==='fpr-1140'?'Does NAT, firewalling, DHCP and DNS proxy in one box. The catalog has no consumer Wi-Fi router yet, so a small business firewall stands in — a home would use an ISP router or a consumer Wi-Fi 6 router.':'Consumer gateway: NAT, firewall, DHCP and DNS proxy for the house in one box.');
 k.item('ISP ONT / modem (provided by the ISP)','other',{},1,'The ISP\'s optical terminal or cable modem; it is the "ISP / Internet" node on the map and is not something you buy.');
 k.item(uniStack?'LAN switch':'LAN switch (used unmanaged)','switch',mk(swM),1,uniStack?'Adopted in UniFi Network: fans the LAN out to wired devices and powers the AP/phone over PoE.':'Plug-and-play: fans the router\'s LAN out to wired devices and powers the AP over PoE; it is never adopted, so it needs no configuration.');
 if(req.wifi)k.item(isMesh(apM)?'Wi-Fi mesh node':'Wi-Fi access point','ap',mk(apM),1,`One ${isMesh(apM)?'mesh node':'access point'} covers a typical home; add a second (wired backhaul) for large or multi-storey houses.`); // no Wi-Fi generation here: the model chosen may be 6, 6E or 7
 if(req.voip)k.item('IP phone','phone',mk(m.phone),1,'Desk phone powered by PoE.');
 if(nas)k.item('NAS / home server','server',{modelKey:'r660'},1,'Static address so backups and shares always find it.');
 const pc=ids[0],laptop=ids[eps.findIndex(e=>e.name==='LAPTOP-1')]??(req.wifi?undefined:ids[1]),gIdx=eps.findIndex(e=>e.vlan===30);void 0;
 dr.probes.push({label:'PC 1 reaches its default gateway',from:pc,to:lan.gw,expect:'reach'},{label:'PC 1 reaches the internet through NAT',from:pc,to:'8.8.8.8',expect:'reach'});
 if(laptop)dr.probes.push({label:'Laptop reaches PC 1 on the same LAN',from:laptop,to:{dev:pc},expect:'reach'});
 if(nas)dr.probes.push({label:'PC 1 reaches the NAS',from:pc,to:'192.168.1.10',expect:'reach'});
 if(gIdx>=0){const gid=ids[gIdx];dr.probes.push({label:'Guest device reaches the internet',from:gid,to:'8.8.8.8',expect:'reach'},{label:'Guest device → PC 1',from:gid,to:{dev:pc},expect:'block'});}
 dr.title='Home network';dr.topology=guest?'Gateway (NAT/DHCP/firewall) + PoE switch, flat LAN with guest VLAN':'Gateway (NAT/DHCP/firewall) + PoE switch, single flat LAN';
 dr.summary=`A ${req.users}-person home: the ISP handoff goes into one gateway that does NAT, firewalling and DHCP for 192.168.1.0/24, a small PoE switch fans out to ${wired} wired device${wired===1?'':'s'}${req.wifi?' and one Wi-Fi AP':''}${guest?', and guest Wi-Fi lives on its own 192.168.30.0/24 VLAN that can reach only the internet':''}.`;
 dr.rationale.push(
  'One flat /24 is plenty: 254 addresses for a household, and a single broadcast domain keeps printers, casting and game consoles discoverable.',
  'The gateway does NAT overload (PAT): every inside device shares the one public address the ISP gives you.',
  'DHCP runs on the gateway so new devices just work; addresses .1–.20 are excluded for things you want static (NAS, printer).',
  'A PoE switch powers the AP from the same Cat6 cable that carries data — no power brick on the ceiling.',
  ...(guest?['Guest Wi-Fi is a second VLAN (802.1Q tag 30 on the switch-to-gateway link); the GUEST-IN ACL denies guest → home LAN but permits the internet, so visitors and IoT gadgets cannot see your PCs.']:['Add a guest/IoT VLAN later if you have smart-home gadgets: they are the usual way attackers get onto home networks.']));
 dr.config.push('Gateway: WAN Cu1 203.0.113.2/30 (ip nat outside), default route to the ISP 203.0.113.1.','Gateway: LAN Cu2 192.168.1.1/24 (ip nat inside); ip nat inside source list NAT interface Cu1 overload.','Gateway: ip dhcp pool HOME network 192.168.1.0 /24, default-router 192.168.1.1, excluded .1–.20.',
  ...(guest?[`Gateway: ${portDisplayName(k.d(gw),'Cu2','cli')}.30 encapsulation dot1Q 30, 192.168.30.1/24, ip access-group GUEST-IN in; DHCP pool GUEST.`,'Switch: uplink to gateway = trunk allowed 1,30; AP port trunk allowed 1,30 (guest SSID mapped to VLAN 30).']:[]),'Hosts: DHCP; run ipconfig /renew or dhclient, then ping 8.8.8.8 to prove NAT works.');
 dr.vlans.push({id:1,name:'HOME',subnet:'192.168.1.0/24',gateway:lan.gw,purpose:'Everything in the house: PCs, laptops, phones, printers.'});
 if(guest)dr.vlans.push({id:30,name:'GUEST',subnet:'192.168.30.0/24',gateway:gst.gw,purpose:'Guest Wi-Fi / IoT: internet only.'});
 if((req.internetMbps??0)>1000)dr.warnings.push(`${req.internetMbps} Mb/s internet needs a multigigabit WAN port and an AP/clients that can use it; most home links top out at 1 Gb/s per device.`);
 if(req.users>15)dr.warnings.push(`${req.users} users is a lot for a home design — consider the Small business planner for VLANs and managed Wi-Fi.`);
 dr.warnings.push('Wi-Fi clients are drawn as wired stand-ins: the lab does not simulate radio, so "LAPTOP-1" plugs into a switch port in the VLAN its SSID maps to.');
 dr.scale={maxUsers:20,uplinkGbps:1,oversubscription:'1:1 (gigabit everywhere; the internet link is the bottleneck)'};
 return dr;
}

/* ======================================================================== SMALL BUSINESS */
/** The root line(s) for the config notes, in the root switch's own OS (24576 / 28672: the app's one pair, docs/PLAN-stp-priorities.md).
    EOS and AOS-CX run MSTP by default (one root for every VLAN); Junos takes the RSTP bridge priority, as the build plan types it. */
export const rootNote=(d:Device,p:number[])=>{const f=flavorOf(d);return f==='eos'?`spanning-tree mst 0 priority ${p.join(' / ')} (EOS runs MSTP by default: one root for every VLAN)`
 :f==='aruba'?`spanning-tree priority ${p.map(x=>x/4096).join(' / ')} (× 4096 = ${p.join(' / ')}; AOS-CX runs MSTP by default: one root for every VLAN)`
 :f==='junos'?`set protocols rstp bridge-priority ${p.map(x=>`${x/1024}k`).join(' / ')}`
 /* FortiSwitch (standalone FortiSwitchOS) roots MST instance 0, every VLAN; UniFi sets it per switch in the UniFi Network app (HANDOFF 8b) */
 :f==='fortios'?`config switch stp instance › edit "0" › set priority ${p.join(' / ')} (FortiSwitch runs MSTP: instance 0 covers every VLAN)`
 :f==='unifi'?`UniFi Network › Devices › the switch › Settings › Spanning Tree › Priority ${p.join(' / ')}`
 :f==='nxos'?`spanning-tree vlan 1-3967 priority ${p.join(' / ')} (NX-OS reserves VLANs 3968-4094)`:`spanning-tree vlan 1-4094 priority ${p.join(' / ')}`;};
/** Pin one spanning-tree root for every VLAN. EOS (and AOS-CX, below) runs MSTP by default: there `spanning-tree vlan-id N priority` is stored but does
    nothing and `spanning-tree priority` does not exist, so the root is MST instance 0 (`spanning-tree mst 0 priority P`), which
    running-config prints and the engine elects on (checker N2). Elsewhere: the per-VLAN priority plus the bridge default. */
/** An access switch's way off its management subnet (the gateway owns .1): IOS `ip default-gateway`; EOS, AOS-CX, Junos and FortiSwitch a
    default static route. UniFi switches get theirs from the controller (compileUnifi). Before, planned access switches had a management
    address but no gateway, so nothing outside VLAN 99 could reach them (docs/PLAN-mgmt-vlan.md, checker) */
function mgmtGateway(k:Kit,id:string,gw:string){const f=flavorOf(k.d(id)),n=k.net(id) as NetConfig&{defaultGateway?:string};if(f==='unifi'||f==='none'||f==='webui')return;
 if(f==='ios'){n.defaultGateway=gw;return;}n.routes=[...(n.routes??[]).filter(r=>!(r.prefix==='0.0.0.0'&&r.mask==='0.0.0.0')),{prefix:'0.0.0.0',mask:'0.0.0.0',nextHop:gw}];if(f==='fortios')n.defaultGateway=gw;}
export function stpRoot(k:Kit,id:string,prio:number,vlans:number[]){const n=k.net(id);
 if(flavorOf(k.d(id))==='eos'){n.mst={instances:{},priority:{'0':prio}};return;}
 /* AOS-CX runs MSTP by default too: its root is the CIST priority (`spanning-tree priority P/4096`); a per-VLAN priority would be a
    taught line that does nothing (task 7 checker) */
 if(flavorOf(k.d(id))==='aruba'){n.stp={priority:prio};return;}
 /* FortiSwitch and UniFi set one bridge priority for the switch (FortiSwitchOS MST instance 0; the UniFi switch setting), as the build plan types it */
 if(['fortios','unifi'].includes(flavorOf(k.d(id)))){n.stp={priority:prio};return;}
 /* B3 checker round 1: store what the taught line stores (checker B1 rule). IOS / NX-OS `spanning-tree vlan … priority` stores the
    VLANs only: the extra switch-wide priority was hidden, so clearing the line still elected 24576. Junos types RSTP
    (`set protocols rstp bridge-priority 24k`, as the build plan does), which stores the priority with its mode, not VSTP too. */
 const f=flavorOf(k.d(id));if(f==='junos'){n.stp={priority:prio,mode:'rapid-pvst'};return;}
 const pv=Object.fromEntries([1,...vlans].map(v=>[String(v),prio]));if(f==='ios'||f==='nxos'){n.stpVlan=pv;return;}
 n.stp={priority:prio};n.stpVlan=pv;}
export function planSmall(req:PlanRequest):Draft{
 const k=new Kit(),dr=draft(k),m=campusModels(req),d=demand(req);
 let access=m.access,cap=m.accessPorts;
 const need=d.ports+(req.servers?Math.min(req.servers,4):0);
 if(access.modelKey==='c9200l-24p-4x'&&need>2*Math.floor(cap*0.8)){access={kind:'switch',modelKey:'c9300-48p',label:'Cisco Catalyst C9300-48P'};cap=48;}
 const per=Math.floor(cap*0.8),nAccess=Math.max(1,ceil(need/per)),shown=Math.min(nAccess,5);
 const vl=vlanSet(req,10,req.users,req.servers),V=(id:number)=>vl.find(v=>v.id===id);
 const rack=k.rack('Comms cabinet',{units:24});
 const net=isp(k,1100),fw=k.add(m.fw.kind,m.fw.kind==='router'?'GW-1':'FW-1',1100,190,{...mk(m.fw),rack});
 const wanPort=wan(k,net,fw,0,req.internetMbps??500,req.users);
 // Router-on-a-stick on the LAN port: one 802.1Q subinterface per VLAN.
 const lanPort='Cu2';
 const f=k.net(fw),parent=k.iface(fw,lanPort);parent.nat='inside';parent.description='LAN trunk (router-on-a-stick)';parent.sub={};
 f.dhcpPools=[];f.acls={NAT:natAcl('10.0.0.0',8)};f.nat={overload:{acl:'NAT',iface:wanPort}};
 for(const v of vl){
  parent.sub[String(v.id)]={vlan:v.id,ip:v.sn.gw,mask:v.sn.mask,...(v.id===30?{aclIn:'GUEST-IN'}:v.id===40?{aclIn:'CAMERAS-IN'}:{})} as never;
  if(v.id!==50)f.dhcpPools.push(pool(v,v.sn.gw,v.sn.gw));
  dr.vlans.push(vrow(v,v.sn.gw));
 }
 if(V(30))f.acls['GUEST-IN']=guestAcl(V(30)!,'10.0.0.0',8);
 if(V(40))f.acls['CAMERAS-IN']=cameraAcl(V(40)!,V(50)?.sn);
 const all=vl.map(v=>v.id),sw:string[]=[];
 const xs=(i:number)=>shown===1?1100:Math.round(300+i*(1600/(shown-1)));
 for(let i=0;i<shown;i++){
  const id=k.add('switch',`ACC-${i+1}`,xs(i),380,{...mk(access),rack});sw.push(id);
  const MG=mgVlan(req),n=k.net(id),mg=V(MG)!;n.vlans=Object.fromEntries(vl.map(v=>[String(v.id),v.name]));n.svis={[String(MG)]:{ip:mg.sn.host(2+i),mask:mg.sn.mask,description:'management'}};mgmtGateway(k,id,mg.sn.gw);
  if(i===0){if(shown>1)stpRoot(k,id,24576,vl.map(v=>v.id)); /* one switch: no loop to steer; the build plan pins only 2+ (build.ts edgeRoot) */const l=k.link(fw,id,['cat6-ethernet'],{pa:lanPort,conZ:['RJ45']});k.trunk(id,l.pz,all);k.run('Firewall LAN','ACC-1',l.type,'802.1Q trunk carrying every VLAN to the firewall subinterfaces (router-on-a-stick).');}
  else{
   const links=req.redundancy==='none'?1:2;
   for(let j=0;j<links;j++){
    let l:{pa:string;pz:string;type:CableType};try{l=k.link(id,sw[0],FIBER_UP,{conA:FIBER_CONN,conZ:FIBER_CONN});}catch{l=k.link(id,sw[0],['cat6a-ethernet','cat6-ethernet'],{conA:['RJ45'],conZ:['RJ45']});}
    k.trunk(id,l.pa,all);k.trunk(sw[0],l.pz,all);
    if(links>1){k.iface(id,l.pa).channelGroup={id:1,mode:'active'};k.iface(sw[0],l.pz).channelGroup={id:i,mode:'active'};}
    k.run(`ACC-${i+1}`,'ACC-1',l.type,links>1?'Two 10G links bundled with LACP (EtherChannel): both forward, and one fibre can fail without an outage.':'10G fibre uplink trunk.','10G SR SFP+');
   }
  }
 }
 // Endpoints: representative devices per switch.
 const pcs:string[]=[],phones:string[]=[],guests:string[]=[],aps:string[]=[],servers:string[]=[],cams:string[]=[];
 const apsShown=Math.min(d.aps,shown*1+1);
 sw.forEach((s,i)=>{
  const eps:Ep[]=[{kind:'workstation',name:`PC-${i+1}`,vlan:10,model:m.pc}];
  if(req.voip)eps.push({kind:'phone',name:`PHONE-${i+1}`,vlan:20,model:m.phone});
  if(req.wifi&&i<apsShown)eps.push({kind:'ap',name:`AP-${i+1}`,vlan:mgVlan(req),model:m.ap,trunk:[...(mgVlan(req)===1?[1]:[]),10,...(V(30)?[30]:[]),...(mgVlan(req)===1?[]:[99])]});
  if(V(40)&&i===0)eps.push({kind:'workstation',name:'CAM-1',vlan:40,model:req.vendor==='unifi'&&req.tier!=='enterprise'?unifiKit().camera:{kind:'workstation',modelKey:'optiplex-7010t',label:'IP camera'}});
  const wl=req.wifi&&i<apsShown;
  if(wl&&i===0)eps.push({kind:'workstation',name:'LAPTOP-1',vlan:10,model:{kind:'workstation',modelKey:'precision-5680',label:'Laptop'},wifi:{ssid:'CORP',psk:'Corp-WiFi-2026'}});
  if(V(30)&&i===0)eps.push({kind:'workstation',name:wl?'GUEST-LAPTOP-1':'GUEST-LAPTOP-1',vlan:30,model:{kind:'workstation',modelKey:'precision-5680',label:'Guest'},...(wl?{wifi:{ssid:'GUEST',psk:'Guest-WiFi-2026'}}:{})});
  const ids=endpoints(k,dr,s,eps,xs(i)-90,620);
  eps.forEach((e,j)=>{(e.kind==='phone'?phones:e.kind==='ap'?aps:e.vlan===30?guests:e.vlan===40?cams:e.vlan===10?pcs:[]).push(ids[j]);});
 });
 if(V(50)){const sv=V(50)!;for(let i=0;i<Math.min(req.servers,2);i++)servers.push(...endpoints(k,dr,sw[0],[{kind:'server',name:`SRV-${i+1}`,vlan:50,model:m.server,staticIp:{ip:sv.sn.host(10+i),mask:sv.sn.mask,gw:sv.sn.gw}}],1900+i*120,560));}
 k.run('PCs, phones, cameras','Access switch','cat6-ethernet','Cat6 to the desk; phones and cameras draw PoE from the switch.');
 if(aps.length)k.run('Wi-Fi APs','Access switch','cat6a-ethernet','Cat6A for multigigabit AP uplinks; the AP port is a trunk with native VLAN 99 (AP management) carrying the SSID VLANs.');
 // BOM
 k.item(m.fw.kind==='router'?'Security gateway / router':'Firewall / router',m.fw.kind,mk(m.fw),1,'Internet edge: NAT, stateful inspection and inter-VLAN routing on one LAN trunk (router-on-a-stick) — fine below ~1 Gb/s of inter-VLAN traffic.');
 k.item('PoE access switch','switch',mk(access),nAccess,`${need} ports needed (wired ${d.wired}, phones ${d.phones}, APs ${d.aps}, cameras ${d.cams}); each switch is planned at 80 % fill (${per} ports) to leave room to grow.`,(()=>{const sp=modelSpec(String(access.modelKey),'switch');return `${sp.rj45}× RJ-45${sp.poeW?` (${sp.poeW} W PoE)`:''}, ${sp.sfp+sp.sfp28}× SFP uplink cages`;})());
 if(d.aps)k.item('Wi-Fi AP','ap',mk(m.ap),d.aps,`About one AP per ${AP_RULE.perAp[req.wifiDensity??'normal']} clients (${AP_RULE.clientsPerUser} per user) or per ${areaText(AP_RULE.m2PerAp[req.wifiDensity??'normal'])}, whichever needs more, keeps per-client airtime reasonable; confirm with a predictive survey.`);
 if(d.phones)k.item('IP phone','phone',mk(m.phone),d.phones,'One per user, PoE-powered.');
 if(d.cams)k.item('IP camera (PoE, third-party)','camera',{},d.cams,'Not a lab model — drawn as a workstation stand-in on the CAMERAS VLAN.');
 if(req.servers)k.item('Server','server',mk(m.server),req.servers,'Static addresses in the SERVERS VLAN.');
 k.opticItems(); // transceivers counted from the cabling that was actually built
 // PoE budget
 // budgeted in PSE class power, with the planner's one headroom rule (audit A306, A308)
 const cam=cameraFor(req.vendor);
 const poeN=poeNeed([{what:m.ap.label,n:d.aps,pdEach:AP_DRAW[String(m.ap.modelKey)]??25.5,cls:PD_CLASS[String(m.ap.modelKey)]},{what:'IP phone',n:d.phones,pdEach:PD_W['cp-8841'],cls:PD_CLASS['cp-8841']},{what:cam.label,n:d.cams,pdEach:cam.watts,cls:cam.cls}]);
 const poe=poeN.pseW,poeEach=modelSpec(String(access.modelKey),'switch').poeW??0;
 {const fit=poeFits(poeN,nAccess*poeEach);
  if(!fit.ok)dr.warnings.push(`PoE budget: ${fit.detail} across ${nAccess} × ${access.label} — above the ${Math.round(HEADROOM*100)} % headroom rule (${POE_HEADROOM_WHY}). Add a second PSU or a switch.`);}
 // probes
 const pc=pcs[0],gw10=V(10)!.sn.gw;
 dr.probes.push({label:'PC 1 reaches its gateway (firewall subinterface)',from:pc,to:gw10,expect:'reach'},{label:'PC 1 reaches the internet through NAT',from:pc,to:'8.8.8.8',expect:'reach'});
 if(phones[0])dr.probes.push({label:'PC 1 → Phone 1 across VLANs (inter-VLAN routing)',from:pc,to:{dev:phones[0]},expect:'reach'});
 if(servers[0])dr.probes.push({label:'PC 1 reaches Server 1',from:pc,to:{dev:servers[0]},expect:'reach'});
 if(pcs.length>1)dr.probes.push({label:`PC 1 reaches PC ${pcs.length} on another switch`,from:pc,to:{dev:pcs.at(-1)!},expect:'reach'});
 /* the user VLANs are kept out of VLAN 99 (PROTECT-MGMT, 2026-12-13); UniFi below enterprise manages on VLAN 1, which stays open */
 if(aps[0]){if(mgVlan(req)===99){dr.probes.push({label:'PC 1 → AP 1 management (PROTECT-MGMT keeps users out of VLAN 99)',from:pc,to:{dev:aps[0]},expect:'block'});if(servers[0])dr.probes.push({label:'Server reaches AP 1 management',from:servers[0],to:{dev:aps[0]},expect:'reach'});}else dr.probes.push({label:'PC 1 reaches AP 1 management',from:pc,to:{dev:aps[0]},expect:'reach'});}
 if(guests[0])dr.probes.push({label:'Guest laptop reaches the internet',from:guests[0],to:'8.8.8.8',expect:'reach'},{label:'Guest laptop → PC 1',from:guests[0],to:{dev:pc},expect:'block'});
 if(cams[0]){dr.probes.push({label:'PC 1 → camera (CAMERAS-IN isolates cameras)',from:pc,to:{dev:cams[0]},expect:'block'});if(servers[0])dr.probes.push({label:'Server/NVR reaches the camera',from:servers[0],to:{dev:cams[0]},expect:'reach'});}
 dr.probes.push({label:'Firewall reaches ACC-1 management',from:fw,to:V(mgVlan(req))!.sn.host(2),expect:'reach'});
 dr.title='Small-business network';dr.topology=`Firewall router-on-a-stick + ${nAccess} PoE access switch${nAccess>1?'es':''}`+(nAccess>1&&req.redundancy!=='none'?' (LACP uplinks)':'');
 const repr=ceil(req.users/Math.max(1,pcs.length));
 dr.summary=`${req.users} users on ${vl.length} VLANs (${vl.map(v=>v.name).join(', ')}). A ${m.fw.label} is the internet edge, DHCP server and inter-VLAN router over one 802.1Q trunk; ${nAccess} × ${access.label} provide ${nAccess*cap} PoE ports${nAccess>shown?` (${shown} drawn)`:''}. Each PC icon represents about ${repr} users.`;
 dr.rationale.push(
  'VLANs separate traffic by trust and purpose: DATA for staff, VOICE for phones, GUEST for visitors, MGMT for network devices. A broadcast storm or a compromised laptop stays inside its VLAN.',
  'Router-on-a-stick: the firewall has one subinterface (encapsulation dot1Q N) per VLAN on a single trunk, so every VLAN-to-VLAN packet is routed and can be filtered. Above ~1 Gb/s of inter-VLAN traffic, move routing to an L3 switch.',
  'The GUEST-IN ACL sits inbound on the guest subinterface: deny guest → 10.0.0.0/8, permit everything else. Guests get the internet and nothing internal.',
  'DHCP pools live on the firewall (one per VLAN, .1–.20 excluded). Servers stay static so their addresses never move.',
  `PoE+ switches power the APs, phones and cameras: ${poeN.pdW} W of device draw, for which the switches reserve ${poeN.pseW} W (PoE is budgeted per IEEE class, which allows for cable loss).`,
  shown>1?'Access switch 1 is the spanning-tree root (priority 24576, what `root primary` sets) so the topology is predictable; uplinks are trunks and every desk port is an access port in one VLAN.':'Uplinks are trunks and every desk port is an access port in one VLAN (one switch: no spanning-tree loop to steer, so no root to pin).',
  ...(nAccess>1&&req.redundancy!=='none'?['Extra switches uplink with two 10G fibres bundled by LACP: STP sees one logical link, so both fibres carry traffic and one can be cut without an outage.']:[]),
  'APs plug into trunk ports with native VLAN 99: the AP itself is managed on VLAN 99 while each SSID maps to its own tagged VLAN.');
 dr.config.push(`Firewall: Cu1 WAN 203.0.113.2/30 nat outside; default route to 203.0.113.1; NAT overload for 10.0.0.0/8.`,
  ...vl.map(v=>`Firewall: interface ${lanPort}.${v.id} encapsulation dot1Q ${v.id}, ip ${v.sn.gw} ${v.sn.mask}${v.id===30?', ip access-group GUEST-IN in':''}${v.id!==50?`; DHCP pool ${v.name}`:''}`),
  `Switches: vlan ${all.join(',')}; uplinks switchport mode trunk allowed ${all.join(',')}; desk ports switchport access vlan N${shown>1?`; ${rootNote(k.d(sw[0]),[24576])} on Access switch 1`:''}.`,
  ...(nAccess>1&&req.redundancy!=='none'?['Switch-to-switch uplinks: channel-group N mode active (LACP), then configure interface Port-channelN as the trunk.']:[]),
  'Hosts: DHCP. Verify with show ip dhcp binding on the firewall and ping across VLANs.');
 if(req.redundancy==='high')dr.warnings.push('High redundancy for a small business usually means a second firewall in active/standby HA and a second ISP; firewall HA is not simulated in this lab, so one firewall is drawn.');
 if(req.users>50)dr.warnings.push(`${req.users} users is beyond a small-business design: router-on-a-stick becomes the bottleneck. Try the Commercial planner (L3 core switch).`);
 if(nAccess>shown)dr.warnings.push(drawnNote(nAccess,shown,'access switches'));
 if((req.internetMbps??0)>1000&&m.fw.modelKey==='fpr-1140')dr.warnings.push(`A Firepower 1140 firewalls ~2.2 Gb/s but threat inspection drops that; ${req.internetMbps} Mb/s internet wants a larger firewall.`);
 const upG=nAccess>1?(req.redundancy==='none'?10:20):1;
 dr.scale={maxUsers:Math.floor((nAccess*cap-d.aps-d.cams)/(req.voip?2:1)),uplinkGbps:upG,oversubscription:nAccess>1?`${(cap/upG).toFixed(1)}:1 at each access uplink (${cap}×1G : ${upG}G)`:`${cap}:1 on the 1G firewall trunk (inter-VLAN and internet traffic share it)`};
 // rack power: A/B PDUs and a cord to every PSU in each rack this plan builds
 {let n=0;for(const rk of k.b.racks)n+=k.powerRack(rk.id).length;
  if(n)k.item('Rack PDU (A/B feed)','power',{modelKey:'pdu-0u-ap8868'},n,'Two per rack, one per feed: every dual-PSU device takes a cord from each, so losing a feed loses nothing.');}
  k.finishPower();
 return dr;
}

/* ======================================================================== COMMERCIAL + ENTERPRISE */
type Block={gws:string[];vlans:V[];access:string[];pcs:string[];phones:string[];guests:string[];aps:string[];servers:string[];cams:string[]};
/** One L3 gateway pair (collapsed core or distribution pair) with its access switches and endpoints. */
function block(k:Kit,dr:Draft,req:PlanRequest,o:{name:string;gwModel:M;rack:string;idf:string[];o2:number;users:number;servers:number;accessShown:number;accessModel:M;x0:number;x1:number;yGw:number;yAcc:number;pairs:number;dhcp:'local'|string;serverOnly?:boolean;tag?:string;/** access switches per IDF rack (one IDF per floor) */perIdf?:number;/** riser length MDF/distribution ↔ IDF floor f */riser?:(floor:number)=>number;mdfName?:string;/** prefix for access/endpoint names, e.g. 'B1-' */ep?:string;serverNet?:Subnet;dns?:string}):Block{
 const vl=o.serverOnly?[{id:50,name:'SERVERS',purpose:'Server block: application, file and DHCP/DNS servers.',sn:subnet(`10.${o.o2}.50.0`,24)},{id:99,name:'MGMT',purpose:'Server block management.',sn:subnet(`10.${o.o2}.99.0`,24)}]:vlanSet(req,o.o2,o.users,o.servers);
 const V=(id:number)=>vl.find(v=>v.id===id),all=vl.map(v=>v.id),m=campusModels(req);
 const gws:string[]=[],mid=(o.x0+o.x1)/2;
 for(let i=0;i<o.pairs;i++){
  const id=k.add('switch',`${o.name}-${i+1}`,o.pairs===1?mid:mid+(i===0?-1:1)*Math.min(220,(o.x1-o.x0)/4),o.yGw,{...mk(o.gwModel),rack:o.rack});gws.push(id);
  const n=k.net(id);n.ipRouting=true;n.vlans=Object.fromEntries(vl.map(v=>[String(v.id),v.name]));n.svis={};stpRoot(k,id,i===0?24576:28672,vl.map(v=>v.id));
  n.ospf={pid:1,routerId:`10.254.${o.o2}.${i+1}`,networks:[OSPF_ALL],passive:vl.map(v=>`Vlan${v.id}`)}; /* every user/mgmt SVI is passive: OSPF peers only over transit links */
  n.loopbacks={'0':{ip:`10.254.${o.o2}.${i+1}`,mask:'255.255.255.255'}};
  for(const v of vl){
   // a gateway pair shares the .1 address with first-hop redundancy — HSRP on Cisco, VRRP on Juniper/Aruba/Arista,
   // VARP on an Arista MLAG pair: -1 is active (priority 110, preempt), -2 standby; real SVIs are .2 / .3
   const fhrp=o.pairs===2,fe=fhrp?fhrpEntry(k.d(id),v.id,{ip:v.sn.gw,active:i===0}):undefined;
   n.svis[String(v.id)]={ip:fhrp?v.sn.host(i===0?2:3):i===0?v.sn.gw:v.sn.gw2,mask:v.sn.mask,...(fe?{standby:{[fe.key]:fe.value}}:{}),...(v.id===30?{aclIn:'GUEST-IN'}:v.id===40?{aclIn:'CAMERAS-IN'}:{}),...(o.dhcp!=='local'&&v.id!==50&&v.id!==99?{helper:[o.dhcp]}:{})} as never;
   if(o.dhcp!=='local'&&v.id!==50&&v.id!==99){n.helpers??={};n.helpers['Vlan'+v.id]=[o.dhcp];}
  }
  n.acls={...(V(30)?{'GUEST-IN':guestAcl(V(30)!,'10.0.0.0',8)}:{}),...(V(40)?{'CAMERAS-IN':cameraAcl(V(40)!,o.serverNet??V(50)?.sn)}:{})};
  if(i===0&&o.dhcp==='local')n.dhcpPools=vl.filter(v=>v.id!==50).map(v=>pool(v,v.sn.gw,o.dns??'8.8.8.8'));
 }
 if(o.pairs===2){
  for(let j=0;j<2;j++){
   const pc=hasConn(k.d(gws[0]),'QSFP28')?['QSFP28']:['SFP28','SFP+'];
   const l=k.link(gws[0],gws[1],['qsfp28-dac','sfp28-dac','os2-lc-lc','om4-lc-lc'],{conA:pc,conZ:pc});
   for(const [id,p] of [[gws[0],l.pa],[gws[1],l.pz]] as const){k.trunk(id,p,[...all,900]);k.iface(id,p).channelGroup={id:1,mode:'active'};}
   if(j===0)gws.forEach((id,i)=>{const n=k.net(id);n.vlans={...n.vlans,'900':'CORE-TRANSIT'};n.svis={...n.svis,'900':{ip:`10.255.${o.o2}.${i+1}`,mask:'255.255.255.252',description:'OSPF transit to the peer core'}} as never;});
   if(j===0)k.run(`${o.name}-1`,`${o.name}-2`,l.type,'Two 100G DACs in one LACP port-channel: the inter-switch trunk carries every VLAN, so either switch can deliver to any access switch.');
  }
 }
 for(const v of vl)dr.vlans.push({...vrow(v,v.sn.gw),...(o.tag?{name:`${v.name}-${o.tag}`}:{})});
 const b:Block={gws,vlans:vl,access:[],pcs:[],phones:[],guests:[],aps:[],servers:[],cams:[]};
 if(o.serverOnly){
  const sv=V(50)!;
  for(let i=0;i<o.servers;i++)b.servers.push(...endpoints(k,dr,gws[i%gws.length],[{kind:'server',name:i===0&&o.dhcp!=='local'?'DHCP-DNS-1':`SRV-${i+1}`,vlan:50,model:m.server,staticIp:{ip:sv.sn.host(10+i),mask:sv.sn.mask,gw:sv.sn.gw}}],Math.round(o.x0+20+i*((o.x1-o.x0-40)/Math.max(1,o.servers))),o.yAcc+120));
  return b;
 }
 const n=o.accessShown,w=(o.x1-o.x0)/n,d=demand(req,o.users),apPer=ceil(Math.min(d.aps,n)/n);
 for(let i=0;i<n;i++){
  const per=o.perIdf??4,fl=Math.floor(i/per)%o.idf.length,floor=fl+1,inFloor=i%per+1,idfRack=o.idf[fl];
  const x=Math.round(o.x0+w*(i+0.5));
  if(idfRack!==o.rack&&inFloor===1)k.panelPair(idfRack,`${o.ep??''}IDF-${floor}-FO`,x,o.yAcc+60); // fibre enclosure at the top of the IDF rack
  const sw=k.add('switch',`${o.ep??''}ACC-${floor}-${inFloor}`,x,o.yAcc,{...mk(o.accessModel),rack:idfRack});b.access.push(sw);
  const MG=vl.some(v=>v.id===99)?99:1,an=k.net(sw),mg=V(MG)!;an.vlans=Object.fromEntries(vl.map(v=>[String(v.id),v.name]));an.svis={[String(MG)]:{ip:mg.sn.host(11+i),mask:mg.sn.mask,description:'management'}};mgmtGateway(k,sw,mg.sn.gw);
  const ups=o.pairs===2?gws:req.redundancy==='none'?[gws[0]]:[gws[0],gws[0]];
  ups.forEach((g,j)=>{
   // riser: access switch → IDF fibre enclosure → backbone fibre → MDF/distribution enclosure → gateway switch
   const l=idfRack===o.rack?k.link(sw,g,FIBER_UP,{conA:FIBER_CONN,conZ:FIBER_CONN}):k.linkVia(sw,g,FIBER_UP,{conA:FIBER_CONN,conZ:FIBER_CONN,near:{rack:idfRack,name:`${o.ep??''}IDF-${floor}-FO`},far:{rack:o.rack,name:`${o.mdfName??o.name}-FO`},riserM:(o.riser??(f=>12+4*f))(floor)});k.trunk(sw,l.pa,all);k.trunk(g,l.pz,all);
   k.iface(sw,l.pa).description=`uplink to ${k.d(g).name}`;k.iface(g,l.pz).description=`downlink to ${k.d(sw).name} (${k.b.racks.find(x=>x.id===k.d(sw).rack)?.name??'IDF'})`;
   if(o.pairs===1&&ups.length===2){k.iface(sw,l.pa).channelGroup={id:1,mode:'active'};k.iface(g,l.pz).channelGroup={id:10+i,mode:'active'};}
   if(i===0&&j===0)k.run('Access switches (IDF)',o.pairs===2?`${o.name}-1 and ${o.name}-2`:`${o.name}-1`,l.type,'Fibre riser: 2 m LC patch cord to the IDF fibre enclosure, the backbone fibre up/down the riser, then a patch cord at the MDF/distribution enclosure. '+(o.pairs===2?'Each access switch has one 10G uplink to each gateway switch; STP (root on -1) blocks the second for loop-free L2 and unblocks it in seconds if the first fails.':ups.length===2?'Two 10G uplinks bundled with LACP.':'Single 10G uplink — no redundancy.'),'10G SR SFP+ ↔ SFP28');
  });
  const E=o.ep??'',eps:Ep[]=[{kind:'workstation',name:`${E}PC-${i+1}`,vlan:10,model:m.pc}];
  if(idfRack!==o.rack&&inFloor===1)k.item('Cat6A patch panel, 48-port (horizontal cabling, per IDF)','other',{},Math.max(1,ceil(Math.min(per,n-fl*per)*48*0.8/48)),'Terminates the horizontal runs from desks/APs (≤ 90 m) in each IDF; patch cords connect it to the access switches.');
  if(req.voip)eps.push({kind:'phone',name:`${E}PHONE-${i+1}`,vlan:20,model:m.phone});
  if(req.wifi&&apPer>0){const MG=vl.some(v=>v.id===99)?99:1;eps.push({kind:'ap',name:`${E}AP-${i+1}`,vlan:MG,model:m.ap,trunk:[...(MG===1?[1]:[]),10,...(V(30)?[30]:[]),...(MG===99?[99]:[])]});}
  if(V(40)&&i===0)eps.push({kind:'workstation',name:`${E}CAM-1`,vlan:40,model:req.vendor==='unifi'&&req.tier!=='enterprise'?unifiKit().camera:{kind:'workstation',modelKey:'optiplex-7010t',label:'IP camera'}});
  const wl=req.wifi&&apPer>0;
  if(wl&&i===0)eps.push({kind:'workstation',name:`${E}LAPTOP-1`,vlan:10,model:{kind:'workstation',modelKey:'precision-5680',label:'Laptop'},wifi:{ssid:'CORP',psk:'Corp-WiFi-2026'}});
  if(V(30)&&i===n-1)eps.push({kind:'workstation',name:wl?`${E}GUEST-LAPTOP-1`:`${E}GUEST-LAPTOP-1`,vlan:30,model:{kind:'workstation',modelKey:'precision-5680',label:'Guest'},...(wl?{wifi:{ssid:'GUEST',psk:'Guest-WiFi-2026'}}:{})});
  const ids=endpoints(k,dr,sw,eps,x-Math.round(eps.length*23),o.yAcc+170);
  eps.forEach((e,j)=>{(e.kind==='phone'?b.phones:e.kind==='ap'?b.aps:e.vlan===30?b.guests:e.vlan===40?b.cams:e.vlan===10?b.pcs:[]).push(ids[j]);});
 }
 if(o.servers&&V(50)){const sv=V(50)!;for(let i=0;i<o.servers;i++)b.servers.push(...endpoints(k,dr,gws[i%gws.length],[{kind:'server',name:`SRV-${i+1}`,vlan:50,model:m.server,staticIp:{ip:sv.sn.host(10+i),mask:sv.sn.mask,gw:sv.sn.gw}}],o.x1-140+i*60,o.yGw+110));}
 return b;
}
/** Routed /31 between two L3 devices. */
let p2pNext=0;
function routed(k:Kit,a:string,z:string,types:CableType[],o:{conA?:string[];conZ?:string[]}={},nat?:'a'|'z',lengthM?:number):{aIp:string;zIp:string;type:CableType}{
 const l=k.link(a,z,types,{...o,...(lengthM?{lengthM}:{})}),n=p2pNext;p2pNext+=2;
 const aIp=`10.255.${Math.floor(n/256)}.${n%256}`,zIp=`10.255.${Math.floor((n+1)/256)}.${(n+1)%256}`;
 Object.assign(k.iface(a,l.pa),{ip:aIp,mask:P2P,routed:true,...(nat==='a'?{nat:'inside'}:{})});
 Object.assign(k.iface(z,l.pz),{ip:zIp,mask:P2P,routed:true,...(nat==='z'?{nat:'inside'}:{})});
 return {aIp,zIp,type:l.type};
}
function addRoute(k:Kit,id:string,prefix:string,mask:string,nextHop:string,ad?:number){const n=k.net(id);n.routes=[...(n.routes??[]),{prefix,mask,nextHop,...(ad?{ad}:{})}];}
function firewalls(k:Kit,dr:Draft,req:PlanRequest,ids:{rack:string;cores:string[];x:number;n:number}):string[]{
 const m=campusModels(req),net=isp(k,ids.x),fws:string[]=[];
 for(let f=0;f<ids.n;f++){
  const fw=k.add(m.fw.kind,`FW-${f+1}`,ids.x+(ids.n===1?0:f===0?-180:180),180,{...mk(m.fw),rack:ids.rack});fws.push(fw);
  const wp=wan(k,net,fw,f,req.internetMbps??1000,req.users);
  const n=k.net(fw);n.acls={NAT:natAcl('10.0.0.0',8)};n.nat={overload:{acl:'NAT',iface:wp}};
  // FortiOS / PAN-OS firewalls use static routes back to the cores (the usual design: dynamic routing stays inside);
  // IOS-engine firewalls (FTD diagnostic CLI) run OSPF with the cores.
  const zoneFw=/^(fortigate|fg-|pa-\d)/.test(String(m.fw.modelKey));
  if(!zoneFw){n.ospf={pid:1,routerId:`10.254.0.${f+1}`,networks:[OSPF_ALL]};n.loopbacks={'0':{ip:`10.254.0.${f+1}`,mask:'255.255.255.255'}};}
  for(const c of ids.cores){
   const r=routed(k,fw,c,['om4-lc-lc','os2-lc-lc'],{conA:['SFP+','SFP28'],conZ:['SFP28','SFP+']},'a');
   addRoute(k,c,'0.0.0.0','0.0.0.0',r.aIp);if(zoneFw)addRoute(k,fw,'10.0.0.0','255.0.0.0',r.zIp);
   if(f===0&&c===ids.cores[0])k.run('Firewall inside','Core switches',r.type,'Routed /31 point-to-point links (no VLANs, no STP): OSPF learns internal subnets over them and each core points its default route at the firewall.','10G SR');
  }
 }
 return fws;
}
/** Branch sites over a carrier WAN: HQ edge router(s) and every branch router hand off to the carrier's
    MPLS/Metro-E PE (drawn as one node) on routed links running OSPF; each branch has a PoE switch with
    router-on-a-stick VLANs and local DHCP. */
function branches(k:Kit,dr:Draft,req:PlanRequest,cores:string[],count:number,shown:number,x0:number,x1:number,yR:number,dns:string):{pcs:string[];swPer:number;swLabel:string}{
 const m=campusModels(req),pcs:string[]=[];
 const pe=k.add('router','MPLS-PE (carrier)',Math.round((x0+x1)/2),yR-150,{...mk(m.router)});
 const pn=k.net(pe);pn.loopbacks={'0':{ip:'10.254.200.1',mask:'255.255.255.255'}};pn.ospf={pid:1,routerId:'10.254.200.1',networks:[OSPF_ALL]};
 // HQ edge router(s): carrier handoff on single-mode fibre, routed to the core
 const edges=(req.redundancy==='high'&&cores.length>1?cores:[cores[0]]).map((c,i)=>{
  const e=k.add('router',`HQ-EDGE-RTR-${i+1}`,Math.round(x0+(x1-x0)*(i+0.5)/Math.max(1,cores.length)),yR-300,{...mk(m.router)});
  const n=k.net(e);n.loopbacks={'0':{ip:`10.254.201.${i+1}`,mask:'255.255.255.255'}};n.ospf={pid:1,routerId:`10.254.201.${i+1}`,networks:[OSPF_ALL]};
  const up=routed(k,e,c,['om4-lc-lc','os2-lc-lc'],{conA:['SFP+'],conZ:['SFP28','SFP+']});addRoute(k,e,'0.0.0.0','0.0.0.0',up.zIp);
  const w=routed(k,pe,e,['os2-lc-lc'],{conA:['SFP+'],conZ:['SFP+']});addRoute(k,pe,'0.0.0.0','0.0.0.0',w.zIp);
  if(i===0){k.run('HQ edge router','Carrier PE',w.type,'Carrier WAN handoff (MPLS / Metro-E) on single-mode fibre; routed /31 with OSPF so branch subnets are learned automatically.','10G LR');k.run('HQ edge router','Core',up.type,'Routed /31 into the core; the core reaches branches through the edge router.','10G SR');}
  return e;});
 // two edge routers: a routed cross-link with a floating default (AD 20) via the partner, so losing a core does not strand the WAN
 if(edges.length===2){const x=routed(k,edges[0],edges[1],['cat6-ethernet'],{conA:['RJ45'],conZ:['RJ45']});addRoute(k,edges[0],'0.0.0.0','0.0.0.0',x.zIp,20);addRoute(k,edges[1],'0.0.0.0','0.0.0.0',x.aIp,20);
  k.run('HQ-EDGE-RTR-1','HQ-EDGE-RTR-2','cat6-ethernet','Routed cross-link: OSPF between the edge routers plus a floating default route, so either can reach the internet through the other core.');}
 const bu=Math.max(5,Math.round(req.users*0.08)),bd=demand(req,bu),swM:M=bd.ports>19?{kind:'switch',modelKey:'c9300-48p',label:'Cisco Catalyst C9300-48P'}:{kind:'switch',modelKey:'c9200l-24p-4x',label:'Cisco Catalyst C9200L-24P-4X'};
 const perSw=swM.modelKey==='c9300-48p'?38:19,swPer=Math.max(1,ceil(bd.ports/perSw));
 for(let s=1;s<=shown;s++){
  const x=Math.round(x0+(x1-x0)*(s-0.5)/shown),o2=100+s;
  // branch gear sits in the branch's own comms cabinet (another site), so it is not mounted in an HQ rack
  const r=k.add('router',`BR${s}-RTR`,x,yR,{...mk(m.router)}),sw=k.add('switch',`BR${s}-ACC-1-1`,x,yR+170,{...mk(swM)});
  const n=k.net(r);n.loopbacks={'0':{ip:`10.254.${o2}.1`,mask:'255.255.255.255'}};
  const vl=[{id:10,name:'DATA'},...(req.voip?[{id:20,name:'VOICE'}]:[])].map(v=>({...v,sn:subnet(`10.${o2}.${v.id}.0`,24)}));
  n.ospf={pid:1,routerId:`10.254.${o2}.1`,networks:[OSPF_ALL],passive:vl.map(v=>`Cu2.${v.id}`)};
  const w=routed(k,r,pe,['cat6-ethernet'],{conA:['RJ45'],conZ:['RJ45']});addRoute(k,r,'0.0.0.0','0.0.0.0',w.zIp);
  if(s===1)k.run('Branch router','Carrier PE',w.type,'Branch WAN circuit: the carrier hands off 1 Gb/s Ethernet (RJ-45) at the branch; routed /31 running OSPF to HQ.','1G copper handoff');
  const l=k.link(r,sw,['cat6-ethernet'],{conA:['RJ45'],conZ:['RJ45']});k.trunk(sw,l.pz,vl.map(v=>v.id));k.net(sw).vlans=Object.fromEntries(vl.map(v=>[String(v.id),v.name]));
  const p=k.iface(r,l.pa);p.description='LAN trunk';p.sub={};n.dhcpPools=[];n.ospf.passive=vl.map(v=>`${l.pa}.${v.id}`);
  for(const v of vl){p.sub[String(v.id)]={vlan:v.id,ip:v.sn.gw,mask:v.sn.mask};n.dhcpPools.push({name:`BR${s}-${v.name}`,network:v.sn.network,mask:v.sn.mask,gateway:v.sn.gw,dns,excluded:[`${v.sn.host(1)}-${v.sn.host(20)}`]});
   dr.vlans.push({id:v.id,name:`${v.name}-BR${s}`,subnet:v.sn.cidr,gateway:v.sn.gw,purpose:`Branch ${s} ${v.name.toLowerCase()} (router-on-a-stick on the branch router).`});}
  const eps:Ep[]=[{kind:'workstation',name:`BR${s}-PC-1`,vlan:10,model:m.pc},...(req.voip?[{kind:'phone' as const,name:`BR${s}-PHONE-1`,vlan:20,model:m.phone}]:[])];
  const ids=endpoints(k,dr,sw,eps,x-40,yR+340);pcs.push(ids[0]);
 }
 k.item('Branch router','router',mk(m.router),count,'WAN edge for each branch: carrier handoff, OSPF to HQ, router-on-a-stick and DHCP for the branch VLANs.');
 k.item('HQ WAN edge router','router',mk(m.router),edges.length,'Terminates the carrier WAN at HQ so branch traffic enters the core through a router, not straight into a core switch.');
 k.item('Branch PoE switch','switch',mk(swM),count*swPer,`${bd.ports} edge ports per branch (about ${bu} users) at 80 % fill = ${swPer} × ${swM.label} per branch.`);
 dr.warnings.push(...[drawnNote(count,shown,'branch sites'),swPer>1?`Each branch needs ${swPer} access switches; 1 is drawn per branch (the bill of materials counts ${count*swPer}).`:''].filter(Boolean));
 return {pcs,swPer,swLabel:swM.label};
}

/** UniFi commercial edge: one UniFi gateway (UDM-Pro-Max) routes every network (UniFi Network site, router-on-a-stick on its
    SFP+ LAN uplink to CORE-1); the USW-Pro-Aggregation pair is the layer-2 core. The planner's L3 core settings are removed so
    the compiled UniFi site is the only router, DHCP server and firewall. */
function unifiEdge(k:Kit,dr:Draft,req:PlanRequest,b:Block,rack:string,x:number){
 const m=campusModels(req),net=isp(k,x),gw=k.add('router','GW-1',x,180,{...mk(m.fw),rack});
 const wp=wan(k,net,gw,0,req.internetMbps??1000,req.users);
 const l=k.link(gw,b.gws[0],['sfp28-dac','om4-lc-lc','os2-lc-lc','cat6-ethernet'],{conA:['SFP+','RJ45'],conZ:['SFP+','SFP28','RJ45']});
 const all=b.vlans.map(v=>v.id);k.trunk(b.gws[0],l.pz,all);
 const g=k.net(gw),lan=k.iface(gw,l.pa);Object.assign(lan,{nat:'inside',description:'LAN uplink to CORE-1 (all networks)'});lan.sub={};
 for(const v of b.vlans)lan.sub[String(v.id)]={vlan:v.id,ip:v.sn.gw,mask:v.sn.mask} as never;
 g.dhcpPools=b.gws.flatMap(id=>k.net(id).dhcpPools??[]);g.acls={NAT:natAcl('10.0.0.0',8)};g.nat={overload:{acl:'NAT',iface:wp}};
 for(const id of b.gws){const n=k.net(id);const keep={vlans:Object.fromEntries(Object.entries(n.vlans??{}).filter(([v])=>v!=='900')),stp:n.stp,stpVlan:n.stpVlan};
  for(const key of Object.keys(n))delete (n as Record<string,unknown>)[key];Object.assign(n,keep);}
 for(const id of b.gws)for(const [p,pr] of Object.entries(k.d(id).portProfiles??{}))if(pr.mode==='trunk')pr.allowed=pr.allowed.filter(v=>v!==900);
 k.item('UniFi gateway','router',mk(m.fw),1,'Routes every network, runs DHCP and the zone firewall, and hosts the UniFi Network application for the whole site.');
 k.run('GW-1 LAN','CORE-1',l.type,'802.1Q uplink carrying every network: the gateway is the default gateway (router-on-a-stick) for all VLANs.');
 dr.rationale.push('UniFi: the gateway hosts the UniFi Network site and routes all networks; the aggregation pair is a layer-2 core (UniFi switches take their port profiles from the site), management is on the Default network (VLAN 1, untagged).');
}
export function planCampus(req:PlanRequest,enterprise:boolean):Draft{
 p2pNext=0;
 const k=new Kit(),dr=draft(k),m=campusModels(req);
 const sites=Math.max(1,Math.min(20,req.sites??1)),branchN=sites-1;
 const hqUsers=branchN?Math.max(Math.round(req.users*0.5),req.users-Math.round(req.users*0.08)*branchN):req.users;
 const d=demand(req,hqUsers),cap=m.accessPorts,per=Math.floor(cap*0.8),nAccess=Math.max(1,ceil(d.ports/per));
 // redundant edge = two firewalls, each with its own ISP circuit (any redundancy above 'none')
 const pairs=req.redundancy==='none'?1:2,fwN=req.redundancy==='none'?1:2;
 const mdf=k.rack('MDF',{units:42}),width=branchN?1700:2120;
 const x0=80,x1=x0+width;
 const ex:string[]=[],probes=dr.probes;
 let blocks:Block[]=[],cores:string[]=[],serverBlock:Block|undefined;
 const repr:number[]=[];
 if(!enterprise){
  const shown=Math.min(nAccess,8),idf=Array.from({length:ceil(shown/4)},(_,i)=>k.rack(`IDF-${i+1}`,{units:42}));
  const b=block(k,dr,req,{name:'CORE',ep:'',perIdf:4,mdfName:'MDF',riser:f=>14+4*f,gwModel:m.core,rack:mdf,idf,o2:20,users:hqUsers,servers:Math.min(req.servers,4),accessShown:shown,accessModel:m.access,x0,x1,yGw:340,yAcc:520,pairs,dhcp:'local'});
  blocks=[b];cores=b.gws;serverBlock=b;
  if(req.vendor==='unifi')unifiEdge(k,dr,req,b,mdf,Math.round((x0+x1)/2));
  else firewalls(k,dr,req,{rack:mdf,cores,x:Math.round((x0+x1)/2),n:fwN});
  repr.push(ceil(hqUsers/b.pcs.length));
  k.item('Core / distribution L3 switch','switch',mk(m.core),pairs,pairs===2?'Collapsed core pair: gateways for every VLAN (SVIs), DHCP, STP root and OSPF to the firewall. Two so a core failure does not take the building down.':'Single collapsed core — a single point of failure.','48×25G SFP28, 4×100G QSFP28');
  k.item('PoE access switch','switch',mk(m.access),nAccess,`${d.ports} edge ports (wired ${d.wired}, phones ${d.phones}, APs ${d.aps}, cameras ${d.cams}) at 80 % fill = ${per} per switch.`,'48×1G PoE+, 10G uplinks');
  if(nAccess>shown)dr.warnings.push(drawnNote(nAccess,shown,'access switches'));
 }else{
  const coreM:M=m.core;
  for(let i=0;i<pairs;i++){
   const c=k.add('switch',`CORE-${i+1}`,Math.round((x0+x1)/2)+(pairs===1?0:i===0?-240:240),300,{...mk(coreM),rack:mdf});cores.push(c);
   const n=k.net(c);n.ipRouting=true;n.loopbacks={'0':{ip:`10.254.1.${i+1}`,mask:'255.255.255.255'}};n.ospf={pid:1,routerId:`10.254.1.${i+1}`,networks:[OSPF_ALL]};
  }
  if(pairs===2)for(let j=0;j<2;j++){const r=routed(k,cores[0],cores[1],['qsfp28-dac','os2-lc-lc'],{conA:['QSFP28'],conZ:['QSFP28']});if(j===0)k.run('core-1','core-2',r.type,'Two routed 100G links (equal-cost OSPF paths) between the cores — the core only routes, it never carries VLANs.');}
  firewalls(k,dr,req,{rack:mdf,cores,x:Math.round((x0+x1)/2),n:fwN});
  const blocksReal=Math.max(1,ceil(nAccess/16)),shownBlocks=Math.min(blocksReal,3),perBlock=ceil(nAccess/blocksReal),accShown=Math.min(perBlock,3);
  const cols=shownBlocks+1,cw=(x1-x0)/cols;
  const dhcpIp='10.50.50.10';
  for(let bi=0;bi<shownBlocks;bi++){
   const dist=k.rack(`B${bi+1}-MDF`,{units:42}),idf=Array.from({length:accShown},(_,f)=>k.rack(`B${bi+1}-IDF-${f+1}`,{units:42}));
   const b=block(k,dr,req,{name:`B${bi+1}-DIST`,ep:`B${bi+1}-`,perIdf:1,mdfName:`B${bi+1}-MDF`,riser:f=>14+4*f,serverNet:subnet('10.50.50.0',24),gwModel:m.core,rack:dist,idf,o2:11+bi,users:Math.ceil(hqUsers/blocksReal),servers:0,accessShown:accShown,accessModel:m.access,x0:Math.round(x0+cw*bi),x1:Math.round(x0+cw*(bi+1)),yGw:440,yAcc:600,pairs,dhcp:dhcpIp,tag:`B${bi+1}`});
   for(const g of b.gws)for(const c of cores){const r=routed(k,g,c,['os2-lc-lc','om4-lc-lc'],{conA:['SFP28'],conZ:['SFP28']});addRoute(k,g,'0.0.0.0','0.0.0.0',r.zIp);if(bi===0&&g===b.gws[0]&&c===cores[0])k.run('Distribution switches','Core switches',r.type,'Every distribution switch has a routed /31 to every core switch: OSPF load-shares across them (ECMP) and reconverges in under a second if one fails. Single-mode because buildings are often more than 100 m from the core (OM4 at 25G reaches ~100 m).','25G LR');}
   blocks.push(b);repr.push(ceil(Math.ceil(hqUsers/blocksReal)/Math.max(1,b.pcs.length)));
  }
  const srvRack=k.rack('DC-1',{units:42});
  serverBlock=block(k,dr,req,{name:'DC-DIST',ep:'DC-',dns:'10.50.50.10',gwModel:m.core,rack:srvRack,idf:[srvRack],o2:50,users:0,servers:Math.max(1,Math.min(req.servers,4)),accessShown:0,accessModel:m.access,x0:Math.round(x0+cw*shownBlocks),x1:Math.round(x0+cw*cols),yGw:440,yAcc:520,pairs,dhcp:'local',serverOnly:true,tag:'DC'});
  for(const g of serverBlock.gws)for(const c of cores){const r=routed(k,g,c,['om4-lc-lc','os2-lc-lc'],{conA:['SFP28'],conZ:['SFP28']});addRoute(k,g,'0.0.0.0','0.0.0.0',r.zIp);}
  // central DHCP server: pools for every user VLAN in every block (relayed by ip helper-address on the distribution SVIs)
  const dhcpSrv=serverBlock.servers[0],pools:DhcpPool[]=[];
  blocks.forEach((b,bi)=>{for(const v of b.vlans)if(v.id!==50&&v.id!==99)pools.push({...pool(v,v.sn.gw,dhcpIp),name:`B${bi+1}-${v.name}`});});
  blocks.forEach((b,bi)=>{const v=b.vlans.find(x=>x.id===99)!;pools.push({...pool(v,v.sn.gw,dhcpIp),name:`B${bi+1}-MGMT`});for(const g of b.gws){const gn=k.net(g),sv=gn.svis!['99'] as {helper?:string[]};sv.helper=[dhcpIp];gn.helpers={...gn.helpers,Vlan99:[dhcpIp]};}});
  k.net(dhcpSrv).dhcpPools=pools;
  k.item('Core switch','switch',mk(coreM),pairs,'Routed-only core: fast transit between distribution blocks, the server block and the firewalls. No VLANs, no STP, no hosts.','100G QSFP28 core links');
  k.item('Distribution L3 switch','switch',mk(m.core),pairs*blocksReal+pairs,`${blocksReal} building/floor block${blocksReal===1?'':'s'} (~16 access switches each) plus the server block, each a pair: SVI gateways, ip helper-address, STP root.`,'48×25G SFP28');
  k.item('PoE access switch','switch',mk(m.access),nAccess,`${d.ports} edge ports at HQ at 80 % fill.`,'48×1G PoE+');
  if(blocksReal>shownBlocks)dr.warnings.push(drawnNote(blocksReal,shownBlocks,'distribution blocks'));
  if(nAccess>shownBlocks*accShown)dr.warnings.push(drawnNote(nAccess,shownBlocks*accShown,'access switches'));
  ex.push('Central DHCP: the distribution SVIs relay DISCOVERs with ip helper-address to the DHCP-DNS server in the server block; the pool is chosen by the relay address (giaddr).');
 }
 const br=branchN?branches(k,dr,req,cores,branchN,Math.min(branchN,4),x1+60,2200,enterprise?450:490,enterprise?'10.50.50.10':'8.8.8.8'):{pcs:[],swPer:0,swLabel:''};
 // BOM shared
 k.item('Firewall','firewall',mk(m.fw),fwN,fwN===2?'Two firewalls, each with its own ISP link; the cores load-share default traffic across both (ECMP) and keep working if one fails.':'Single internet firewall (NAT, threat inspection).');
 // HQ's APs plus each branch's own (sized by the same rule as HQ for the branch's users, not a flat one per site)
 const brAps=branchN?demand(req,Math.max(5,Math.round(req.users*0.08))).aps:0,apsAll=d.aps+branchN*brAps;
 if(d.aps)k.item('Wi-Fi AP','ap',mk(m.ap),apsAll,`${apRuleWhy()}. About one AP per ${AP_RULE.perAp[req.wifiDensity??'normal']} clients (${AP_RULE.clientsPerUser} per user), PoE-powered from the access switch${branchN?`; ${d.aps} at HQ and ${brAps} per branch`:''}.`);
 if(d.phones)k.item('IP phone','phone',mk(m.phone),req.users,'One per user; voice VLAN.');
 if(d.cams)k.item('IP camera (PoE, third-party)','camera',{},req.cameras??0,'Drawn as a workstation stand-in on the CAMERAS VLAN.');
 if(req.servers)k.item('Server','server',mk(m.server),req.servers,'Server VLAN / block with static addressing.');
 k.opticItems(); // transceivers counted from the cabling that was actually built
 // probes
 const b0=blocks[0],pc=b0.pcs[0],last=blocks.at(-1)!;
 probes.push({label:'First PC reaches its gateway',from:pc,to:b0.vlans[0].sn.gw,expect:'reach'});
 if(b0.phones[0])probes.push({label:'PC → IP phone across VLANs',from:pc,to:{dev:b0.phones[0]},expect:'reach'});
 const otherPc=last.pcs.at(-1);if(otherPc&&otherPc!==pc)probes.push({label:enterprise&&blocks.length>1?'Building 1 PC → last building PC (through the core)':'PC → PC on the last access switch',from:pc,to:{dev:otherPc},expect:'reach'});
 if(serverBlock?.servers[0])probes.push({label:'PC → server',from:pc,to:{dev:serverBlock.servers[0]},expect:'reach'});
 probes.push({label:'PC reaches the internet through the firewall (NAT)',from:pc,to:'8.8.8.8',expect:'reach'});
 const g=b0.guests[0]??last.guests[0];
 if(g){probes.push({label:'Guest device reaches the internet',from:g,to:'8.8.8.8',expect:'reach'});if(serverBlock?.servers[0])probes.push({label:'Guest device → server',from:g,to:{dev:serverBlock.servers[0]},expect:'block'});else probes.push({label:'Guest device → PC',from:g,to:{dev:pc},expect:'block'});}
 if(b0.cams[0]){probes.push({label:'PC → camera (CAMERAS-IN isolates cameras)',from:pc,to:{dev:b0.cams[0]},expect:'block'});if(serverBlock?.servers[0])probes.push({label:'Server/NVR reaches the camera',from:serverBlock.servers[0],to:{dev:b0.cams[0]},expect:'reach'});}
 if(b0.aps[0]&&!b0.vlans.some(v=>v.id===99))probes.push({label:'PC → AP management',from:pc,to:{dev:b0.aps[0]},expect:'reach'});else if(b0.aps[0]){probes.push({label:'PC → AP management (PROTECT-MGMT keeps users out of VLAN 99)',from:pc,to:{dev:b0.aps[0]},expect:'block'});if(serverBlock?.servers[0])probes.push({label:'Server reaches AP management (VLAN 99)',from:serverBlock.servers[0],to:{dev:b0.aps[0]},expect:'reach'});}
 probes.push({label:'Gateway switch reaches access switch management',from:b0.gws[0],to:b0.vlans.some(v=>v.id===99)?b0.vlans.find(v=>v.id===99)!.sn.host(11):{dev:b0.access[0]},expect:'reach'});
 if(br.pcs[0]){probes.push({label:'Branch 1 PC reaches HQ over the WAN',from:br.pcs[0],to:serverBlock?.servers[0]?{dev:serverBlock.servers[0]}:{dev:pc},expect:'reach'},{label:'Branch 1 PC reaches the internet via HQ',from:br.pcs[0],to:'8.8.8.8',expect:'reach'});}
 // narrative
 const nV=b0.vlans.length,upG=pairs===2?10:req.redundancy==='none'?10:20;
 dr.title=enterprise?'Enterprise campus network':'Commercial / branch network';
 dr.topology=enterprise?`Three-tier: routed core ${pairs===2?'pair':''} + distribution pairs + PoE access${fwN===2?', firewall pair':''}${branchN?`, ${branchN} WAN branch${branchN===1?'':'es'}`:''}`:`Collapsed core${pairs===2?' pair':''} (L3) + PoE access${fwN===2?', firewall pair':''}${branchN?`, ${branchN} branch${branchN===1?'':'es'}`:''}`;
 dr.summary=`${req.users} users${branchN?` across ${sites} sites`:''}: ${nAccess} × ${m.access.label} access switches${branchN?` at HQ (plus ${br.swPer} × ${br.swLabel} per branch)`:''}, ${enterprise?`${pairs===2?'a pair of':'one'} routed ${m.core.label} core${pairs===2?'s':''} with ${blocks.length} distribution block${blocks.length===1?'':'s'} drawn and a server block`:`${pairs===2?'two':'one'} ${m.core.label} collapsed core${pairs===2?'s':''}`}, ${fwN} ${m.fw.label} firewall${fwN===2?'s':''}, ${d.aps?apsAll:0} Wi-Fi APs${branchN&&d.aps?` (${d.aps} at HQ, ${brAps} per branch)`:''} and ${nV} VLANs per block. Each PC icon represents about ${Math.max(...repr,1)} users; endpoints shown are representatives (PC, phone, AP${d.cams?', camera':''}).`;
 dr.rationale.push(
  enterprise?'Three tiers keep each layer simple: access switches only switch, distribution pairs are the gateways (SVIs) for their building, and the core only routes between blocks — so a building can grow or fail without touching the others.':'Collapsed core: at this size one pair of L3 switches can be both core and distribution. Every VLAN is routed at the core (SVIs) at hardware speed, instead of hair-pinning through the firewall.',
  `VLANs per block: ${b0.vlans.map(v=>`${v.id} ${v.name}`).join(', ')}. Each is a separate broadcast domain sized with ~30 % headroom (${b0.vlans.map(v=>v.sn.cidr).join(', ')}).`,
  pairs===2?'Gateway pair: -1 owns the .1 gateway address and is the spanning-tree root (priority 24576, what `root primary` sets), -2 holds .2 and priority 28672 (`root secondary`). In production run HSRP/VRRP for a shared virtual gateway — first-hop redundancy is not simulated here, so hosts point at .1.':'Single gateway switch: cheaper, but it is a single point of failure for the building.',
  'Access uplinks are 802.1Q trunks; desk ports are access ports; AP ports are trunks with native VLAN 99 so the AP is managed on MGMT while SSIDs map to tagged VLANs.',
  'OSPF (single area 0) runs on every L3 device: loopbacks give stable router IDs, user SVIs are passive (no hellos to PCs), and point-to-point /31 links avoid wasting addresses. At hundreds of routers, split into areas with the core as area 0.',
  `The firewall${fwN===2?'s are':' is'} the only way out: cores carry a static default route to ${fwN===2?'both firewalls (equal cost)':'the firewall'}, and the firewall NATs 10.0.0.0/8 to its public address.`,
  'Guest traffic is filtered where it enters the routed network: GUEST-IN on the guest SVI denies 10.0.0.0/8 and permits the internet.',
  ...(d.cams?['Cameras sit on their own VLAN behind the CAMERAS-IN ACL: they may talk only to the server/recorder VLAN, so user PCs and guests cannot open their video streams (replies from the cameras are dropped).']:[]),
  ...ex,
  ...(branchN?['Branches: a router with a routed WAN /31 to HQ (OSPF), router-on-a-stick to a small PoE switch, and local DHCP so the branch keeps handing out addresses if the WAN drops. Internet is backhauled through HQ firewalls here; direct internet breakout (SD-WAN) is common in production.']:[]));
 dr.config.push(`Gateway switches: ip routing; vlan database; interface VlanN ip address (.1 on -1, .2 on -2); ${rootNote(dr.k.d(b0.gws[0]),[24576,28672])}.`,
  enterprise?'Distribution SVIs: ip helper-address 10.50.50.10 (DHCP-DNS server) on every user VLAN.':'Core-1: ip dhcp pool per VLAN (default-router .1, .1–.20 excluded).',
  'Gateway pair interconnect: two 100G DACs, channel-group 1 mode active, interface Port-channel1 switchport mode trunk.',
  'Access switches: trunks to both gateway switches allowed all VLANs; switchport access vlan 10/20/40 on desk, phone and camera ports; AP ports trunk native vlan 99.',
  'router ospf 1: router-id = Loopback0, network 10.0.0.0 0.255.255.255 area 0, passive-interface on user SVIs.',
  `Firewall${fwN===2?'s':''}: WAN Cu1 /30 to the ISP, ip nat outside; inside links ip nat inside; ip nat inside source list NAT interface Cu1 overload; default route to the ISP.`,
  'Cores: ip route 0.0.0.0 0.0.0.0 <firewall inside /31>.',
  'Guest SVI: ip access-group GUEST-IN in (deny 10.0.0.0/8, permit any).',
  ...(branchN?['Branch routers: WAN /31 to core with OSPF; one 802.1Q subinterface per VLAN (for example GigabitEthernet0/0/1.10 and .20) + DHCP pools; default route to HQ.']:[]));
 if(req.redundancy==='none')dr.warnings.push('No redundancy: one core and one firewall are single points of failure for the whole site.');
 if(enterprise&&req.redundancy!=='high')dr.warnings.push('Enterprise designs normally pair everything (cores, distribution, firewalls) — consider High redundancy.');
 if(!enterprise&&req.users>300)dr.warnings.push(`${req.users} users is past a collapsed-core design; try the Enterprise planner (three tiers).`);
 if(enterprise&&req.users<300)dr.warnings.push(`${req.users} users fits a collapsed core (Commercial planner) for less money.`);
 if((req.internetMbps??0)>(m.fw.modelKey==='pa-3220'?4500:7000))dr.warnings.push(`${req.internetMbps} Mb/s exceeds the threat-inspection throughput of a ${m.fw.label}; size up the firewall.`);
 dr.warnings.push('Servers are single-homed in this lab; in production dual-home them (LACP to both gateway switches with StackWise Virtual/vPC/MC-LAG).');
 dr.scale={maxUsers:Math.floor(nAccess*cap*0.9/(req.voip?2:1)),uplinkGbps:upG,oversubscription:`${(cap/(pairs===2?10:upG)).toFixed(1)}:1 at each access uplink (${cap}×1G : ${pairs===2?'10G active':`${upG}G`}${pairs===2?', the second uplink is the STP standby':''})`};
 // rack power: A/B PDUs and a cord to every PSU in each rack this plan builds
 {let n=0;for(const rk of k.b.racks)n+=k.powerRack(rk.id).length;
  if(n)k.item('Rack PDU (A/B feed)','power',{modelKey:'pdu-0u-ap8868'},n,'Two per rack, one per feed: every dual-PSU device takes a cord from each, so losing a feed loses nothing.');}
 return dr;
}
