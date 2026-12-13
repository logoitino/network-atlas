/* UniFi Network application model (UniFi OS gateways UDM / UCG / UDR / Express host it): one site with networks,
   Wi-Fi, port profiles, zone-based firewall, port forwarding, VPN, DHCP options, IDS/IPS, WAN failover / load balance
   and Teleport. `compileUnifi` turns the site into NetConfig on the gateway, the adopted switches and the APs so the
   engine simulates it (router-on-a-stick on the gateway LAN uplink, stateful zone ACLs, masquerade NAT, DHCP pools,
   floating/ECMP default routes, SSIDs per band, switch port profiles with PoE). */
import {ports,type Board,type Device,type PortProfile} from '../board.ts';
import type {Acl,AclRule,DhcpPool,NetConfig} from '../net/types.ts';
import {flavorOf,cliName,netOf,mask2len,len2mask,maskToWild,ip2n,n2ip,isIp,parseCidr,hostLabel,type NetExt} from './common.ts';
import {specFor} from '../specs/index.ts';
import {panelSpec} from '../panels.ts';
import {applianceModels} from '../references.ts';
import {isExcluded} from '../net/dhcpPool.ts';

export type UZone='internal'|'hotspot'|'dmz'|'external'|'vpn'|'gateway';
export type UNetwork={id:string;name:string;vlan:number;subnet:string;purpose:'corporate'|'guest'|'iot';zone?:UZone;
 dhcp:{enabled:boolean;start?:string;end?:string;dns?:string[];leaseH?:number;domain?:string;options?:{code:number;value:string}[]};isolate?:boolean;igmpSnooping?:boolean};
export type UWifi={id:string;name:string;network:string;security:'open'|'wpa2'|'wpa3'|'wpa2-wpa3';psk?:string;bands:('2.4'|'5'|'6')[];hidden?:boolean;enabled:boolean;fastRoaming?:boolean;rrm?:boolean;bssTransition?:boolean;clientIsolation?:boolean;bandSteering?:boolean};
export type UPoe='auto'|'off'|'pasv24'|'passthrough';
export type UPortProfile={id:string;name:string;native:string|'none';tagged:'all'|'none'|string[];poe?:UPoe;isolation?:boolean;stormControl?:boolean};
export type UPort={profile?:string;poe?:UPoe;name?:string;disabled?:boolean};
export type URule={id:string;name:string;action:'allow'|'block';from:string;to:string;proto?:'any'|'tcp'|'udp'|'icmp';port?:number;enabled:boolean};
export type UForward={id:string;name:string;wan:'wan1'|'wan2'|'both';proto:'tcp'|'udp'|'both';port:number;dst:string;dstPort?:number;enabled:boolean};
export type UWan={port:string;mode:'dhcp'|'static'|'pppoe';ip?:string;mask?:string;gw?:string;dns?:string[];name?:string;pppoe?:{user:string;password:string;vlan?:number}};
export type USite={version:1;name:string;networks:UNetwork[];wifi:UWifi[];profiles:UPortProfile[];ports:Record<string,Record<string,UPort>>;
 rules:URule[];forwards:UForward[];wan:{wan1:UWan;wan2?:UWan;mode:'failover'|'load-balance'};lanPort?:string;
 vpn:{wireguard?:{enabled:boolean;port:number;subnet:string;peers:{name:string;ip:string;publicKey?:string;endpoint?:string}[]};siteToSite:{name:string;peer:string;psk?:string;remoteSubnets:string[];enabled:boolean}[];teleport:boolean};ha?:{peer:string;port:string};
 ids:'off'|'notify'|'block';idsSuppress?:string[];natLoopback?:boolean;radios?:Record<string,{ch24?:number;ch5?:number;txDbm?:number}>;dns?:string[];adopted?:string[];country?:string;timezone?:string;admin?:{user:string;password:string}};

const IS_GW=/^(udm|ucg|udr|uxg|usg|ux\d|express|ucg-)/i;
const IS_SW=/^(usw|us-|uswed|usw-)/i;
const IS_AP=/^(u6|u7|uap|u5|e7|uk-|unifi-ap)/i;
export const unifiRole=(d:Device):'gateway'|'switch'|'ap'|'nvr'|'camera'|undefined=>{const m=String(d.modelKey??'');
 if(IS_GW.test(m))return 'gateway';if(IS_SW.test(m))return 'switch';if(IS_AP.test(m)||(d.kind==='ap'&&/^u/i.test(m)))return 'ap';if(/^unvr/i.test(m))return 'nvr';if(/^(g\d|uvc)/i.test(m))return 'camera';return undefined;};
export const isUnifi=(d:Device)=>Boolean(unifiRole(d));
let seq=0;const uid=(p:string)=>`${p}${Date.now().toString(36).slice(-4)}${(seq++).toString(36)}`;

/** A factory-fresh site like the UniFi setup wizard creates: Default network 192.168.1.0/24, no Wi-Fi yet. */
export function defaultSite(b:Board,gw:Device):USite{
 const wans=wanPorts(gw);
 return {version:1,name:'Default',networks:[{id:'default',name:'Default',vlan:1,subnet:'192.168.1.1/24',purpose:'corporate',zone:'internal',dhcp:{enabled:true,start:'192.168.1.100',end:'192.168.1.254',leaseH:24}}],
  wifi:[],profiles:[],ports:{},rules:[],forwards:[],wan:{wan1:{port:wans[0]??ports(gw).at(-1)!,mode:'dhcp',name:'Internet 1'},mode:'failover'},vpn:{siteToSite:[],teleport:false},ids:'off',adopted:b.devices.filter(x=>x.id!==gw.id&&(unifiRole(x)==='switch'||unifiRole(x)==='ap')).map(x=>x.id)};
}
/** WAN-capable ports: the model's WAN / SFP+ WAN jacks, else the last copper port. */
export function wanPorts(gw:Device):string[]{const ps=ports(gw);const lab=(p:string)=>panelSpec(gw).jacks.find(j=>j.slot===p)?.label??'';
 const w=ps.filter(p=>/\bWAN\b/i.test(lab(p)));if(w.length)return w;const m=String(gw.modelKey??'');
 if(/^udm-pro/.test(m))return ps.filter(p=>p==='Cu9'||p==='Fo1');return [ps.at(-1)!];}
export const siteOf=(d:Device):USite|undefined=>(d.net as NetExt&{unifi?:USite}|undefined)?.unifi;
export const gatewayOf=(b:Board,d:Device):Device|undefined=>unifiRole(d)==='gateway'?d:b.devices.find(g=>unifiRole(g)==='gateway'&&(siteOf(g)?.adopted??[]).includes(d.id))??b.devices.find(g=>unifiRole(g)==='gateway'&&siteOf(g));

export const builtinProfiles=(s:USite):UPortProfile[]=>[{id:'all',name:'All',native:'default',tagged:'all'},{id:'disabled',name:'Disabled',native:'none',tagged:'none'},
 ...s.networks.map(n=>({id:`net:${n.id}`,name:n.name,native:n.id,tagged:'none' as const}))];
const allProfiles=(s:USite)=>[...builtinProfiles(s),...s.profiles];
const netById=(s:USite,id:string)=>s.networks.find(n=>n.id===id);
const zoneOf=(n:UNetwork):UZone=>n.zone??(n.purpose==='guest'?'hotspot':'internal');

/** Validate a site: returns human-readable problems (empty = OK). The UI shows them before applying. */
export function validateSite(b:Board,gw:Device,s:USite):string[]{const out:string[]=[];
 const vl=new Set<number>(),sn:string[]=[];
 for(const n of s.networks){const c=parseCidr(n.subnet);if(!c){out.push(`Network ${n.name}: invalid subnet ${n.subnet}`);continue;}
  if(!(n.vlan>=1&&n.vlan<=4009))out.push(`Network ${n.name}: VLAN ${n.vlan} out of range (1-4009)`);if(vl.has(n.vlan))out.push(`Network ${n.name}: VLAN ${n.vlan} already used`);vl.add(n.vlan);
  const net=netOf(c.ip,c.mask)+'/'+c.len;if(sn.some(x=>{const [a,l]=x.split('/');const m=len2mask(Math.min(+l,c.len));return netOf(a,m)===netOf(c.ip,m);}))out.push(`Network ${n.name}: ${n.subnet} overlaps another network`);sn.push(net);
  if(n.dhcp.enabled){for(const k of ['start','end'] as const){const v=n.dhcp[k];if(v&&(!isIp(v)||netOf(v,c.mask)!==netOf(c.ip,c.mask)))out.push(`Network ${n.name}: DHCP ${k} ${v} is outside ${n.subnet}`);}}}
 for(const w of s.wifi){if(!netById(s,w.network))out.push(`WiFi ${w.name}: network ${w.network} does not exist`);
  if(w.security!=='open'&&!(w.psk&&w.psk.length>=8&&w.psk.length<=63))out.push(`WiFi ${w.name}: password must be 8-63 characters`);
  if(w.bands.includes('6')&&w.security!=='wpa3')out.push(`WiFi ${w.name}: 6 GHz requires WPA3 (WPA3-Personal / SAE only)`);
  if(!w.bands.length)out.push(`WiFi ${w.name}: select at least one band`);}
 for(const p of s.profiles){if(p.native!=='none'&&!netById(s,p.native))out.push(`Port profile ${p.name}: native network missing`);if(Array.isArray(p.tagged))for(const t of p.tagged)if(!netById(s,t))out.push(`Port profile ${p.name}: tagged network ${t} missing`);}
 for(const [dev,pp] of Object.entries(s.ports))for(const [port,u] of Object.entries(pp))if(u.profile&&!allProfiles(s).some(x=>x.id===u.profile))out.push(`${b.devices.find(d=>d.id===dev)?.name??dev} ${port}: unknown port profile ${u.profile}`);
 for(const [k,w] of [['WAN1',s.wan.wan1],['WAN2',s.wan.wan2]] as const){if(!w)continue;if(!ports(gw).includes(w.port))out.push(`${k}: port ${w.port} does not exist`);if(w.mode==='static'&&(!isIp(w.ip??'')||!isIp(w.mask??'')||!isIp(w.gw??'')))out.push(`${k}: static WAN needs IP, mask and gateway`);}
 if(s.wan.wan2&&s.wan.wan2.port===s.wan.wan1.port)out.push('WAN1 and WAN2 cannot use the same port');
 for(const r of s.rules){for(const e of [r.from,r.to])if(!/^(zone:)/.test(e)&&!netById(s,e)&&!parseCidr(e.includes('/')?e:e+'/32')&&e!=='any')out.push(`Rule ${r.name}: unknown source/destination ${e}`);}
 for(const f of s.forwards){if(!isIp(f.dst))out.push(`Port forward ${f.name}: invalid destination ${f.dst}`);if(!(f.port>=1&&f.port<=65535))out.push(`Port forward ${f.name}: invalid port`);}
 return out;}

/** WAN address used in the lab when a WAN is in DHCP/PPPoE mode: the next free address on the upstream router's subnet. */
/** WAN addressing like the real WAN client: DHCP takes an offer from the upstream DHCP server (a pool on the upstream device's subnet,
    or the ISP's DHCP when the upstream is provider equipment); PPPoE needs credentials and an ISP access concentrator. Nothing upstream → no lease. */
function wanLease(b:Board,gw:Device,w:UWan):{ip:string;mask:string;gw:string;via:string}|{error:string}{
 const c=b.cables.find(x=>(x.a.device===gw.id&&x.a.port===w.port)||(x.b.device===gw.id&&x.b.port===w.port));if(!c)return {error:'no cable on the WAN port'};const far=c.a.device===gw.id?c.b:c.a;const fd=b.devices.find(x=>x.id===far.device);
 if(!fd||fd.power===false)return {error:'upstream device is off'};const fi=fd.net?.ifaces?.[far.port];if(!fi?.ip||!fi.mask)return {error:`upstream ${fd.name} has no address on that link`};
 const isp=/^(ISP|MPLS-PE)/.test(fd.name)||/carrier|internet|isp/i.test(fd.name);
 if(w.mode==='pppoe'){if(!w.pppoe?.user||!w.pppoe?.password)return {error:'PPPoE needs the ISP username and password'};if(!isp)return {error:`no PPPoE access concentrator answers on ${fd.name} (PADI timeout)`};}
 const used=new Set(b.devices.flatMap(x=>Object.values(x.net?.ifaces??{}).map(i=>i.ip).filter(Boolean) as string[]));
 const pool=(fd.net?.dhcpPools??[]).find(p=>p.mask&&netOf(fi.ip!,p.mask)===p.network);
 if(w.mode==='dhcp'&&!pool&&!isp)return {error:`no DHCP offer on the WAN: ${fd.name} runs no DHCP server for ${netOf(fi.ip,fi.mask)}/${mask2len(fi.mask)}`};
 const mask=pool?.mask??fi.mask,net=ip2n(netOf(fi.ip,mask)),size=2**(32-mask2len(mask)),ex=pool?.excluded; /* runs ('x.1-x.20') as Apply stores them, or single addresses (B6-1) */
 for(let x=net+1;x<net+size-1;x++){const ip=n2ip(x);if(ip!==fi.ip&&!used.has(ip)&&!isExcluded(ip,ex))return {ip,mask,gw:pool?.gateway??fi.ip,via:w.mode==='pppoe'?`PPPoE session (${w.pppoe!.user})`:pool?`DHCP from ${fd.name}`:`ISP DHCP (${fd.name})`};}
 return {error:'the upstream DHCP pool is exhausted'};}

/** Compile the site onto the gateway + adopted devices. Returns the new board (or problems). */
/** First-run wizard values → a ready site (UniFi's own setup: name, country/time zone, owner account, internet, default network, optional WiFi). */
export type USetup={name:string;country:string;timezone:string;admin:{user:string;password:string};wan:UWan;lan:string;dhcp:boolean;ssid?:string;psk?:string};
export const COUNTRIES:[string,string,string][]=[['US','United States','America/Denver'],['CA','Canada','America/Toronto'],['GB','United Kingdom','Europe/London'],['DE','Germany','Europe/Berlin'],['FR','France','Europe/Paris'],['NZ','New Zealand','Pacific/Auckland'],['AU','Australia','Australia/Sydney'],['WS','Samoa','Pacific/Apia'],['JP','Japan','Asia/Tokyo'],['SG','Singapore','Asia/Singapore'],['IN','India','Asia/Kolkata'],['BR','Brazil','America/Sao_Paulo']];
export function setupDefaults(b:Board,gw:Device):USetup{const d=defaultSite(b,gw);return {name:'Default',country:'US',timezone:'America/Denver',admin:{user:'admin',password:''},wan:{...d.wan.wan1},lan:'192.168.1.1/24',dhcp:true,ssid:'',psk:''};}
export function setupProblems(u:USetup):string[]{const p:string[]=[];if(!u.name.trim())p.push('Enter a site name.');if(!/^[a-z_][a-z0-9_.-]{2,31}$/i.test(u.admin.user))p.push('Admin username: 3-32 letters, digits, dot, dash or underscore.');
 if(u.admin.password.length<8||!/[A-Za-z]/.test(u.admin.password)||!/\d/.test(u.admin.password))p.push('Admin password: at least 8 characters with a letter and a number.');
 const m=u.lan.match(/^(\d+\.\d+\.\d+\.\d+)\/(\d+)$/);if(!m||!isIp(m[1])||+m[2]<8||+m[2]>30)p.push('Default network: gateway address as A.B.C.D/len (8-30).');
 if(u.wan.mode==='static'&&(!isIp(u.wan.ip??'')||!isIp(u.wan.mask??'')||!isIp(u.wan.gw??'')))p.push('Static internet: IP address, subnet mask and gateway are required.');
 if(u.wan.mode==='pppoe'&&(!u.wan.pppoe?.user||!u.wan.pppoe?.password))p.push('PPPoE: the username and password from your ISP are required.');
 if(u.ssid&&(u.psk??'').length<8)p.push('WiFi password: 8-63 characters.');return p;}
export function siteFromSetup(b:Board,gw:Device,u:USetup):USite{const s=defaultSite(b,gw);s.name=u.name.trim();s.country=u.country;s.timezone=u.timezone;s.admin={...u.admin};s.wan.wan1={...u.wan};
 const [ip,len]=u.lan.split('/');const mask=len2mask(+len);const net=s.networks[0];net.subnet=u.lan;const base=(ip2n(ip)&ip2n(mask))>>>0,bc=(base|(~ip2n(mask)>>>0))>>>0;
 net.dhcp={enabled:u.dhcp,start:n2ip(Math.min(bc-1,base+(+len<=24?100:2))),end:n2ip(bc-1),leaseH:24};if(u.ssid)s.wifi.push(newWifi(u.ssid,net.id,u.psk,['2.4','5'],'wpa2'));return s;}
export function compileUnifi(b:Board,gwId:string,site?:USite):{board:Board;problems:string[];notes:string[]}{
 const gw0=b.devices.find(d=>d.id===gwId);if(!gw0)return {board:b,problems:['Gateway not found'],notes:[]};
 const s=structuredClone(site??siteOf(gw0)??defaultSite(b,gw0));const problems=validateSite(b,gw0,s);if(problems.length)return {board:b,problems,notes:[]};
 const notes:string[]=[];
 const adopted=new Set(s.adopted??b.devices.filter(x=>x.id!==gwId&&(unifiRole(x)==='switch'||unifiRole(x)==='ap')).map(x=>x.id));
 // ---- gateway
 const wan1=s.wan.wan1,wan2=s.wan.wan2;const wanSet=new Set([wan1.port,...(wan2?[wan2.port]:[])]);
 const lanCandidates=ports(gw0).filter(p=>!wanSet.has(p));
 const cabled=(p:string)=>b.cables.some(c=>(c.a.device===gwId&&c.a.port===p)||(c.b.device===gwId&&c.b.port===p));
 const lan=s.lanPort&&lanCandidates.includes(s.lanPort)?s.lanPort:lanCandidates.find(cabled)??lanCandidates[0];
 const others=lanCandidates.filter(p=>p!==lan&&cabled(p));if(others.length)notes.push(`Lab: the gateway's built-in switch bridges only ${cliName(gw0,lan)}; also cable ${others.map(p=>cliName(gw0,p)).join(', ')} through a UniFi switch.`);
 const n:NetExt&{unifi?:USite;unifiNotes?:string[]}={...(structuredClone(gw0.net??{}) as NetExt),unifi:s};
 n.ifaces={};n.routes=[];n.dhcpPools=[];n.acls={};n.nat={};n.ipRouting=true;delete n.ospf;delete n.bgp;
 const def=s.networks.find(x=>x.vlan===1)??s.networks[0];
 const ifc=(p:string)=>(n.ifaces![p]??={});
 for(const net of s.networks){const c=parseCidr(net.subnet)!;const gwIp=c.ip;
  if(net===def){Object.assign(ifc(lan),{ip:gwIp,mask:c.mask,description:'LAN'});}
  else{const sub=(ifc(lan).sub??={});sub[String(net.vlan)]={vlan:net.vlan,ip:gwIp,mask:c.mask};}
  if(net.dhcp.enabled){const network=netOf(c.ip,c.mask),size=2**(32-c.len);const lo=ip2n(net.dhcp.start??n2ip(ip2n(network)+6)),hi=ip2n(net.dhcp.end??n2ip(ip2n(network)+size-2));const ex:string[]=[];
   for(let x=ip2n(network)+1;x<ip2n(network)+size-1&&ex.length<4096;x++)if(x<lo||x>hi)ex.push(n2ip(x));
   n.dhcpPools!.push({name:net.name.replace(/\s+/g,'-'),network,mask:c.mask,gateway:gwIp,dns:net.dhcp.dns?.[0]??gwIp,...(net.dhcp.domain?{domain:net.dhcp.domain}:{}),...(ex.length?{excluded:ex}:{})} as DhcpPool);}}
 const wanIp=(w:UWan,k:string)=>{if(w.mode==='static')return {ip:w.ip!,mask:w.mask!,gw:w.gw!};const r=wanLease(b,gw0,w);if('error' in r){notes.push(`${k} (${cliName(gw0,w.port)}): ${r.error}.`);return undefined;}notes.push(`${k}: ${r.ip}/${mask2len(r.mask)} via ${r.via}, gateway ${r.gw}.`);return r;};
 const w1=wanIp(wan1,'WAN1'),w2=wan2?wanIp(wan2,'WAN2'):undefined;
 for(const [w,a,ad] of [[wan1,w1,1],[wan2,w2,s.wan.mode==='load-balance'?1:10]] as const){if(!w||!a)continue;Object.assign(ifc(w.port),{ip:a.ip,mask:a.mask,nat:'outside',description:w.name??'Internet'});n.routes!.push({prefix:'0.0.0.0',mask:'0.0.0.0',nextHop:a.gw,...(ad!==1?{ad}:{})});}
 n.nameServers=s.dns?.length?s.dns:[...(wan1.dns??[]),'1.1.1.1'];
 n.services={...(n.services??{}),dns:{enabled:true,records:n.services?.dns?.records??[]},ssh:{enabled:true,version:2}};
 // NAT: masquerade every internal network out of whichever WAN carries the flow
 n.acls['UNIFI-NAT']={type:'standard',rules:s.networks.map((x,i)=>{const c=parseCidr(x.subnet)!;return {seq:(i+1)*10,action:'permit' as const,src:netOf(c.ip,c.mask),srcWild:maskToWild(c.mask)};})};
 if(s.admin?.user)n.users=[{name:s.admin.user,privilege:15,secret:s.admin.password}]; // UniFi OS owner account = device SSH login
 if(s.timezone)(n as {timezone?:string}).timezone=s.timezone;
 n.nat={overload:{acl:'UNIFI-NAT',iface:'(egress)'},hairpin:s.natLoopback!==false}; // UniFi enables NAT loopback (hairpin) by default
 ifc(lan).nat='inside';for(const sb of Object.values(ifc(lan).sub??{}))(sb as {nat?:string}).nat='inside';
 n.nat.forwards=s.forwards.filter(x=>x.enabled).map(f=>({name:f.name,proto:f.proto,outsidePort:f.port,inside:f.dst,...(f.dstPort?{insidePort:f.dstPort}:{}),...(f.wan==='wan2'&&w2?{outside:w2.ip}:f.wan==='wan1'&&w1?{outside:w1.ip}:{})}));

 // zone firewall → stateful ACL per source network
 const nets=s.networks.map(x=>{const c=parseCidr(x.subnet)!;return {x,net:netOf(c.ip,c.mask),wild:maskToWild(c.mask),gw:c.ip,zone:zoneOf(x)};});
 const DEF:Record<UZone,Partial<Record<UZone,'allow'|'block'>>>={internal:{internal:'allow',hotspot:'allow',dmz:'allow',external:'allow',vpn:'allow',gateway:'allow'},hotspot:{internal:'block',hotspot:'block',dmz:'block',external:'allow',vpn:'block',gateway:'allow'},
  dmz:{internal:'block',hotspot:'block',dmz:'allow',external:'allow',vpn:'block',gateway:'allow'},external:{},vpn:{internal:'allow',external:'allow',gateway:'allow'},gateway:{}};
 const ep=(e:string):{a:string;w?:string}[]=>{if(e==='any')return [{a:'any'}];const z=e.match(/^zone:(\w+)$/);if(z)return z[1]==='external'?[{a:'any'}]:nets.filter(x=>x.zone===z[1]).map(x=>({a:x.net,w:x.wild}));const nn=nets.find(x=>x.x.id===e);if(nn)return [{a:nn.net,w:nn.wild}];const c=parseCidr(e.includes('/')?e:e+'/32');return c?[c.len===32?{a:`host ${c.ip}`}:{a:netOf(c.ip,c.mask),w:maskToWild(c.mask)}]:[];};
 for(const src of nets){const rules:Omit<AclRule,'seq'>[]=[];
  for(const r of s.rules.filter(x=>x.enabled)){const fromOk=r.from==='any'||r.from===src.x.id||r.from===`zone:${src.zone}`;if(!fromOk)continue;
   for(const d of ep(r.to))rules.push({action:r.action==='allow'?'permit':'deny',...(r.proto&&r.proto!=='any'?{proto:r.proto}:{}),src:'any',dst:d.a,...(d.w?{dstWild:d.w}:{}),...(r.port?{dport:r.port}:{})});}
  // gateway zone (own addresses), other networks by zone defaults, then external
  rules.push({action:DEF[src.zone].gateway==='block'?'deny':'permit',src:'any',dst:`host ${src.gw}`});
  for(const dst of nets){if(dst===src){if(src.x.isolate){rules.push({action:'deny',src:'any',dst:dst.net,dstWild:dst.wild});}continue;}
   const act=src.x.isolate?'block':DEF[src.zone][dst.zone]??'block';rules.push({action:act==='allow'?'permit':'deny',src:'any',dst:dst.net,dstWild:dst.wild});}
  if(src.zone==='hotspot'||src.x.isolate)for(const pv of ['10.0.0.0/8','172.16.0.0/12','192.168.0.0/16']){const c=parseCidr(pv)!;rules.push({action:'deny',src:'any',dst:netOf(c.ip,c.mask),dstWild:maskToWild(c.mask)});}
  rules.push({action:DEF[src.zone].external==='block'?'deny':'permit',src:'any'});
  const name=`UNIFI-${src.x.name.replace(/\W+/g,'-').toUpperCase()}-IN`;n.acls[name]={type:'extended',stateful:true,rules:rules.map((r,i)=>({...r,seq:(i+1)*10} as AclRule))};
  if(src.x===def)ifc(lan).aclIn=name;else (ifc(lan).sub![String(src.x.vlan)] as {aclIn?:string}).aclIn=name;}
 // VPN / IDS / Teleport: configuration state only in the lab
 // VPN: WireGuard server (wg0 + peers) and site-to-site IPsec are real tunnels in the engine; IDS/IPS inspects flows; Shadow Mode = HA pair
 n.vpn={};const wg=s.vpn.wireguard;if(wg?.enabled){const c=parseCidr(wg.subnet);if(c){const key=(t:string)=>btoa(String(hashStr(gw0.id+t))).replace(/=/g,'').padEnd(43,'A').slice(0,43)+'=';
  n.vpn.wireguard=[{iface:'wg0',listenPort:wg.port,privateKey:key('priv'),publicKey:key('pub'),address:{ip:c.ip,mask:c.mask},peers:wg.peers.filter(p=>p.ip).map(p=>({name:p.name,publicKey:p.publicKey??key('peer'+p.name),allowedIps:[`${p.ip}/32`],...(p.endpoint?{endpoint:p.endpoint}:{})}))}];}}
 const lanNets=s.networks.map(x=>{const c=parseCidr(x.subnet)!;return {prefix:netOf(c.ip,c.mask),mask:c.mask};});
 n.vpn.ipsec=s.vpn.siteToSite.filter(x=>x.enabled&&isIp(x.peer)).map(x=>({name:x.name.replace(/\s+/g,'-'),kind:'policy' as const,local:wan1.port,peer:x.peer,psk:x.psk??'',ike:{version:2 as const,enc:'aes256',hash:'sha256',dh:14,lifetime:28800},esp:{enc:'aes256',hash:'sha256',pfs:14,lifetime:3600},
  localNets:lanNets,remoteNets:x.remoteSubnets.map(r=>parseCidr(r)).filter(Boolean).map(c=>({prefix:netOf(c!.ip,c!.mask),mask:c!.mask})),vendor:'unifi'}));
 for(const x of s.vpn.siteToSite.filter(v=>v.enabled))if(!isIp(x.peer)||!x.psk)notes.push(`Site-to-site ${x.name}: needs the peer's public IP and a pre-shared key.`);
 if(s.ids!=='off')n.ips={mode:s.ids==='block'?'ips':'ids',...(s.idsSuppress?.length?{disabled:[...s.idsSuppress]}:{})};else delete n.ips;
 if(s.vpn.teleport)notes.push('Teleport relays through UniFi cloud (UI.com) — no internet relay exists in the lab, so Teleport clients cannot connect here; use the WireGuard server for remote access.');
 if(s.ha?.peer){const pd=b.devices.find(x=>x.id===s.ha!.peer);if(!pd||pd.modelKey!==gw0.modelKey)notes.push('Shadow Mode needs a second gateway of the same model.');else n.ha={mode:'active-passive',group:'unifi-shadow',priority:200,preempt:false,hbPorts:[s.ha.port],peerDevice:pd.id,sessionPickup:true,vendor:'unifi'};}else delete n.ha;
 n.unifiNotes=notes;n.saved=true;
 const devices=b.devices.map(d=>{
  if(d.id===gwId)return {...d,net:n as NetConfig,disabled:[]};
  if(s.ha?.peer===d.id&&n.ha)return {...d,net:{...structuredClone(n),unifi:undefined,unifiShadowOf:gwId,ha:{...n.ha,priority:100,peerDevice:gwId}} as unknown as NetConfig,disabled:[]};
  if(!adopted.has(d.id))return d;
  const role=unifiRole(d);const pp:Record<string,PortProfile>={};const ifs:Record<string,Record<string,unknown>>={};const dis:string[]=[];
  if(role==='switch'){
   for(const p of ports(d)){const u=s.ports[d.id]?.[p];const prof=allProfiles(s).find(x=>x.id===(u?.profile??'all'))!;
    if(prof.id==='disabled'||u?.disabled){dis.push(p);continue;}
    const nat=prof.native==='none'?undefined:netById(s,prof.native);const tagged=prof.tagged==='all'?s.networks.filter(x=>x!==nat):prof.tagged==='none'?[]:prof.tagged.map(t=>netById(s,t)!).filter(Boolean);
    if(!tagged.length&&nat)pp[p]={mode:'access',vlan:nat.vlan};else{pp[p]={mode:'trunk',allowed:[...new Set([...(nat?[nat.vlan]:[]),...tagged.map(x=>x.vlan)])].sort((a,z)=>a-z)};if(nat&&nat.vlan!==1)ifs[p]={...(ifs[p]??{}),nativeVlan:nat.vlan};}
    const poe=u?.poe??prof.poe;if(poe==='off')ifs[p]={...(ifs[p]??{}),poe:{mode:'never'}};else if(poe==='pasv24')ifs[p]={...(ifs[p]??{}),poe:{mode:'static',max:15.4}};
    if(u?.name)ifs[p]={...(ifs[p]??{}),description:u.name};}
   const mg=mgmtIp(s,def,b,d.id);
   return {...d,portProfiles:pp,disabled:dis,net:{...(d.net??{}),ifaces:ifs as never,vlans:Object.fromEntries(s.networks.map(x=>[String(x.vlan),x.name])),svis:{'1':{ip:mg.ip,mask:mg.mask}},defaultGateway:mg.gw,inform:`http://${mg.gw}:8080/inform`,unifiSite:gwId} as NetConfig};}
  if(role==='ap'){const bands=apBands(d);const ssids=s.wifi.filter(w=>w.enabled&&w.bands.some(x=>bands.includes(x))).map(w=>({name:w.name,vlan:netById(s,w.network)!.vlan,security:(w.security==='wpa2-wpa3'?'wpa2':w.security==='wpa3'?'wpa3':w.security==='open'?'open':'wpa2') as 'open'|'wpa2'|'wpa3',...(w.psk?{psk:w.psk}:{}),bands:w.bands.filter(x=>bands.includes(x)),...(w.fastRoaming?{ft:true}:{}),...(w.rrm?{rrm:true}:{}),...(w.bssTransition?{btm:true}:{}),bandSteering:w.bandSteering!==false}));
   const mg=mgmtIp(s,def,b,d.id);const rad=s.radios?.[d.id];return {...d,net:{...(d.net??{}),ssids,...(rad?{radio:{...((d.net as {radio?:object}|undefined)?.radio??{}),...rad}}:{}),host:{mode:'static',ip:mg.ip,mask:mg.mask,gateway:mg.gw,dns:mg.gw},inform:`http://${mg.gw}:8080/inform`,unifiSite:gwId} as NetConfig};}
  return d;});
 return {board:{...b,devices},problems:[],notes};
}
/** Radios of an AP from its datasheet (2.4/5/6 GHz); unknown models assume dual-band. */
export function apBands(d:Device):('2.4'|'5'|'6')[]{const r=specFor(d)?.wireless?.radios;
 if(r?.length)return [...new Set(r.map(x=>/6/.test(x.band)&&!/2\.4/.test(x.band)?'6':/5/.test(x.band)?'5':'2.4'))] as ('2.4'|'5'|'6')[];
 // no radio table in the datasheet: read the catalog description (Wi-Fi 7 / 6E / tri-band vs Wi-Fi 6 dual-band); unknown → no radios claimed
 const lab=(()=>{for(const l of Object.values(applianceModels))for(const m of l as {key:string;model?:string}[])if(m.key===d.modelKey)return m.model??'';return '';})();
 if(/tri-band|Wi-Fi 6E|Wi-Fi 7|6 GHz|BE\d/i.test(lab))return ['2.4','5','6'];if(/dual-band|Wi-Fi 6\b|Wi-Fi 5|802\.11ax|802\.11ac/i.test(lab))return ['2.4','5'];if(/2\.4 GHz only|802\.11n/i.test(lab))return ['2.4'];return [];}
/** Management addresses for adopted devices: .2, .3 … of the Default network (below the DHCP range). */
function mgmtIp(s:USite,def:UNetwork,b:Board,id:string){const c=parseCidr(def.subnet)!;const order=(s.adopted??[]).length?s.adopted!:b.devices.filter(x=>unifiRole(x)==='switch'||unifiRole(x)==='ap').map(x=>x.id);const i=Math.max(0,order.indexOf(id));return {ip:n2ip(ip2n(netOf(c.ip,c.mask))+2+i),mask:c.mask,gw:c.ip};}

// ------------------------------------------------------------------ helpers for the UI and shells
export const newNetwork=(s:USite,name:string,vlan:number,subnet:string,purpose:UNetwork['purpose']='corporate'):UNetwork=>{const c=parseCidr(subnet)!;const base=ip2n(netOf(c.ip,c.mask)),size=2**(32-c.len);
 return {id:uid('n'),name,vlan,subnet:`${c.ip}/${c.len}`,purpose,zone:purpose==='guest'?'hotspot':'internal',dhcp:{enabled:true,start:n2ip(base+Math.min(100,Math.floor(size/2))),end:n2ip(base+size-2),leaseH:purpose==='guest'?8:24},isolate:purpose==='iot'?false:undefined};};
export const newWifi=(name:string,network:string,psk?:string,bands:UWifi['bands']=['2.4','5'],security:UWifi['security']='wpa2'):UWifi=>({id:uid('w'),name,network,security,...(psk?{psk}:{}),bands,enabled:true,bandSteering:true});
export const newProfile=(name:string,native:string|'none',tagged:UPortProfile['tagged'],poe?:UPoe):UPortProfile=>({id:uid('p'),name,native,tagged,...(poe?{poe}:{})});
export const newRule=(name:string,action:URule['action'],from:string,to:string):URule=>({id:uid('r'),name,action,from,to,enabled:true});
export const unifiPortName=(d:Device,p:string)=>panelSpec(d).jacks.find(j=>j.slot===p)?.label.match(/^Port \d+/)?.[0]??`Port ${ports(d).indexOf(p)+1}`;
export const describeSite=(s:USite)=>`${s.networks.length} networks, ${s.wifi.filter(w=>w.enabled).length} WiFi, ${s.profiles.length} custom port profiles, ${s.rules.length} rules, WAN ${s.wan.wan2?s.wan.mode:'single'}`;
void hostLabel;void flavorOf;

const hashStr=(t:string)=>{let h=2166136261;for(const ch of t)h=Math.imul(h^ch.charCodeAt(0),16777619)>>>0;return h;};
