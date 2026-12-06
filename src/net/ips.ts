/* IDS/IPS: a small, realistic signature set evaluated on traffic-generator flows (src/net/traffic.ts). IPS mode blocks
   and logs; IDS mode logs only. Inline IPS inspection is capped at the device's datasheet IPS / threat throughput. */
import type {Device} from '../board.ts';
import {specFor} from '../specs/index.ts';
import type {IpsCfg} from './types.ts';

export type IpsFlowView={proto:'icmp'|'tcp'|'udp';dport?:number;domain?:string;attempts?:number;ports?:number;fromOutside:boolean;label?:string};
export type Signature={id:string;sid:number;name:string;severity:'high'|'medium'|'low';category:string;match:(f:IpsFlowView)=>boolean};
/** Known-bad domains in the lab threat feed (reserved .example/.test/.invalid names — never real sites). */
export const BAD_DOMAINS=['malware-c2.example','evil.test','botnet.invalid','phish-login.example','cryptominer.test'];
export const SIGNATURES:Signature[]=[
 {id:'scan.portsweep',sid:2001219,name:'ET SCAN Potential port scan (many destination ports from one source)',severity:'medium',category:'Attempted Information Leak',match:f=>(f.ports??0)>=20},
 {id:'ssh.bruteforce',sid:2019284,name:'ET SCAN Potential SSH brute force (repeated logins to TCP/22)',severity:'high',category:'Attempted Administrator Privilege Gain',match:f=>f.proto==='tcp'&&f.dport===22&&(f.attempts??0)>=10},
 {id:'rdp.bruteforce',sid:2023753,name:'ET SCAN RDP brute force (repeated logins to TCP/3389)',severity:'high',category:'Attempted Administrator Privilege Gain',match:f=>f.proto==='tcp'&&f.dport===3389&&(f.attempts??0)>=10},
 {id:'dns.bad-domain',sid:2027863,name:'ET MALWARE DNS query / connection to a known command-and-control domain',severity:'high',category:'A Network Trojan was detected',match:f=>!!f.domain&&BAD_DOMAINS.some(d=>f.domain===d||f.domain!.endsWith('.'+d))},
 {id:'smb.inbound',sid:2025649,name:'ET POLICY SMB (TCP/445) from the internet',severity:'high',category:'Potentially Bad Traffic',match:f=>f.fromOutside&&f.proto==='tcp'&&(f.dport===445||f.dport===139)},
 {id:'telnet.inbound',sid:2010935,name:'ET POLICY Telnet (TCP/23) from the internet',severity:'medium',category:'Potentially Bad Traffic',match:f=>f.fromOutside&&f.proto==='tcp'&&f.dport===23},
];
export const ipsCfgOf=(d:Device):IpsCfg|undefined=>(d.net as {ips?:IpsCfg}|undefined)?.ips;
/** Signatures this device fires for the flow (disabled ones skipped). */
export function ipsHits(d:Device,f:IpsFlowView):Signature[]{const cfg=ipsCfgOf(d);if(!cfg)return [];return SIGNATURES.filter(s=>!cfg.disabled?.includes(s.id)&&s.match(f));}
/** Inline IPS inspection throughput (Mb/s) from the datasheet; undefined when unknown or IDS-only. */
export function ipsCapMbps(d:Device):number|undefined{const cfg=ipsCfgOf(d);if(cfg?.mode!=='ips')return undefined;
 const fw=(specFor(d) as {firewall?:{ipsGbps?:number;threatProtectionGbps?:number;ngfwGbps?:number}}|undefined)?.firewall;const g=fw?.ipsGbps??fw?.threatProtectionGbps??fw?.ngfwGbps;return g?g*1000:undefined;}
