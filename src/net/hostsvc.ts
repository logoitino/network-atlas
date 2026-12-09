/* v49 host-provided services and host firewalls.
   - DHCP: a host serves DHCP from `net.dhcpPools` (dnsmasq lines in the host shell) and from `net.services.dhcp.scopes` (Kea /
     isc-dhcpd / Windows Server DHCP role, written by the CLI agent); `services.dhcp.enabled:false` stops the service.
   - DNS: `net.services.dns` {enabled, records, forwarders} — answered by the engine's DNS transaction (authoritative records, then
     the forwarders / name-servers).
   - Host firewall: `net.hostFirewall` (ufw / firewalld / Windows Defender Firewall), stateful, first matching rule wins. */
import type {Device} from '../board.ts';
import type {DhcpPool,DhcpScope,HostFirewall,HostFwRule} from './types.ts';
import {isIp,sameNet} from './ip.ts';

/** Every DHCP pool a device serves: its configured pools plus its host DHCP scopes. */
export function poolsOf(d:Device):DhcpPool[]{const n=d.net as {dhcpPools?:DhcpPool[];services?:{dhcp?:{scopes?:DhcpScope[]}}}|undefined;
 const base=n?.dhcpPools??[];const sc=n?.services?.dhcp?.scopes??[];if(!sc.length)return base;
 return [...base,...sc.filter(s=>isIp(s.network)&&isIp(s.mask)).map(s=>({name:s.name,network:s.network,mask:s.mask,...(s.router?{gateway:s.router}:{}),
  ...(s.dns?.length?{dns:s.dns[0],dnsServers:[...s.dns]}:{}),...(s.domain?{domain:s.domain}:{}),...(s.range?{range:{...s.range}}:{}),...(s.excluded?.length?{excluded:[...s.excluded]}:{}),
  ...(s.leaseMin!==undefined?{leaseMin:s.leaseMin}:{})} as DhcpPool))];}

/** The host firewall in force (undefined = none / disabled). */
export function hostFwOf(d:Device):HostFirewall|undefined{const f=(d.net as {hostFirewall?:HostFirewall}|undefined)?.hostFirewall;return f&&f.enabled!==false?f:undefined;}
export type FwPkt={proto:'icmp'|'udp'|'tcp';type?:number;/** remote address */remote:string;/** port on this host (in) / on the remote (out) */port?:number};
const portHit=(spec:HostFwRule['port'],p:number|undefined)=>{if(spec===undefined||spec==='')return true;if(p===undefined)return false;
 return String(spec).split(',').some(x=>{const [a,z]=x.trim().split('-').map(Number);return z!==undefined&&!Number.isNaN(z)?p>=a&&p<=z:p===a;});};
const addrHit=(spec:string|undefined,ip:string)=>{if(!spec||spec==='any'||spec==='0.0.0.0/0')return true;const [n,l]=spec.split('/');if(!isIp(n))return false;if(l===undefined)return n===ip;
 const len=Number(l);const mask=len<=0?'0.0.0.0':[0,1,2,3].map(i=>Math.max(0,Math.min(8,len-8*i))).map(b=>256-2**(8-b)).join('.');return sameNet(ip,n,mask);};
/** First matching rule, else the default policy. Returns the deciding rule (for the drop reason) or 'default'. */
export function fwDecide(f:HostFirewall,dir:'in'|'out',p:FwPkt):{action:'allow'|'deny';by:HostFwRule|'default'}{
 for(const r of f.rules??[]){if(r.dir!==dir)continue;if(r.proto!=='any'&&r.proto!==p.proto)continue;if(p.proto!=='icmp'&&!portHit(r.port,p.port))continue;if(p.proto==='icmp'&&r.port!==undefined&&r.port!=='')continue;if(!addrHit(r.src,p.remote))continue;return {action:r.action,by:r};}
 return {action:(dir==='in'?f.default:f.defaultOut)??'allow',by:'default'};}
/** The product name a host's firewall goes by, for drop reasons. */
export function fwName(d:Device):string{const os=d.kind==='workstation'||(d.net?.host as {os?:string}|undefined)?.os==='windows'?'windows':'linux';return os==='windows'?'Windows Defender Firewall':'host firewall (ufw/firewalld)';}
export const ruleText=(r:HostFwRule|'default',dir:'in'|'out',f:HostFirewall)=>r==='default'?`default ${dir==='in'?'incoming':'outgoing'} policy ${(dir==='in'?f.default:f.defaultOut)??'allow'}`:`rule ${r.name?`"${r.name}" `:''}(${r.action} ${r.dir} ${r.proto}${r.port!==undefined&&r.port!==''?` ${r.port}`:''}${r.src?` ${r.dir==='in'?'from':'to'} ${r.src}`:''})`;
