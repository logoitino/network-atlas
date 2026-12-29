/* Firewall CLIs: Fortinet FortiOS and Palo Alto PAN-OS. Both compile onto the shared NetConfig
   (ifaces/sub-interfaces, routes, DHCP pools, users, services, NAT) and turn zone security policy into
   stateful ACLs (inter-zone default deny, intra-zone allow on PAN-OS) so the engine enforces them. */
import {fortiFw,panosFw} from './fwvendors.ts';
import {snapDevice,restoreDevice} from './savecfg.ts';
import {runningImage} from './firmware.ts';
import {SIGNATURES} from '../net/ips.ts';
import type {IpsecTunnel,HaCfg} from '../net/types.ts';
import * as V from './vpnshow.ts';
import {ports,type Board,type Device} from '../board.ts';
import type {NetRuntime,AclRule,Acl,DhcpPool} from '../net/types.ts';
import {evalAcl,bgpNeighbors} from '../net/features.ts';
import {flavorOf,resolveIf,cliName,extOf,cloneNet,patchDevice,isIp,isMask,netOf,mask2len,len2mask,parseCidr,maskToWild,ip2n,n2ip,hostLabel,serialOf,uptimeOf,pidOf,hopsFrom,linkUp,type NetExt} from './common.ts';
import {portStat,fmtMac,macFor} from '../portTelemetry.ts';
import {specFor,showVersionLines,showLicenseLines} from '../specs/index.ts';
import {hwStatus} from '../anatomy.ts';
import * as P from './phys-show.ts';
import {envOf} from './physical.ts';
const hwOf=(d:Device)=>{try{return hwStatus(d) as unknown as {psus:{slot?:number|string;ok?:boolean;blank?:boolean;watts?:number}[];fans:{slot?:number|string;ok?:boolean;rpm:number}[];temps:{inlet:number;cpu:number;asic:number}};}catch{return {psus:[],fans:[],temps:{inlet:24,cpu:45,asic:52}};}};

import type {CliSession,CliResult} from './ios.ts';
import {freeSpans} from '../net/dhcpPool.ts';

// ================================================================== zone policy → stateful ACLs
export type FwPolicy={name:string;from:string[];to:string[];src:string[];dst:string[];svc:string[];action:'allow'|'deny';nat?:boolean;disabled?:boolean};
export type ZoneModel={vendor:'fortios'|'panos'|'junos';zones:Record<string,{members:string[];intra:boolean}>;policies:FwPolicy[];addresses:Record<string,string>;mgmt:Record<string,string[]>;natRules:{name:string;from:string[];to:string[];src:string[];iface:string}[]};
type IfNet={key:string;ip:string;mask:string};
const SVC:Record<string,{proto:'ip'|'tcp'|'udp'|'icmp';dport?:number}[]>={any:[{proto:'ip'}],all:[{proto:'ip'}],'application-default':[{proto:'ip'}],'junos-defaults':[{proto:'ip'}],
 http:[{proto:'tcp',dport:80}],'service-http':[{proto:'tcp',dport:80}],'web-browsing':[{proto:'tcp',dport:80}],'junos-http':[{proto:'tcp',dport:80}],https:[{proto:'tcp',dport:443}],'service-https':[{proto:'tcp',dport:443}],ssl:[{proto:'tcp',dport:443}],'junos-https':[{proto:'tcp',dport:443}],
 ssh:[{proto:'tcp',dport:22}],'junos-ssh':[{proto:'tcp',dport:22}],telnet:[{proto:'tcp',dport:23}],'junos-telnet':[{proto:'tcp',dport:23}],dns:[{proto:'udp',dport:53}],'junos-dns-udp':[{proto:'udp',dport:53}],ntp:[{proto:'udp',dport:123}],'junos-ntp':[{proto:'udp',dport:123}],snmp:[{proto:'udp',dport:161}],'junos-snmp':[{proto:'udp',dport:161}],syslog:[{proto:'udp',dport:514}],'junos-syslog':[{proto:'udp',dport:514}],
 ping:[{proto:'icmp'}],all_icmp:[{proto:'icmp'}],icmp:[{proto:'icmp'}],'junos-icmp':[{proto:'icmp'}],'junos-icmp-all':[{proto:'icmp'}],'junos-ping':[{proto:'icmp'}],ftp:[{proto:'tcp',dport:21}],'junos-ftp':[{proto:'tcp',dport:21}],smtp:[{proto:'tcp',dport:25}],'junos-smtp':[{proto:'tcp',dport:25}],dhcp:[{proto:'udp',dport:67}],'junos-dhcp-server':[{proto:'udp',dport:67}]};
export const knownService=(s:string)=>Boolean(SVC[s.toLowerCase()])||/^(tcp|udp)\/(\d+|any)$/i.test(s);
const svcOf=(s:string)=>{const m=s.match(/^(tcp|udp)\/(\d+|any)$/i);if(m)return [{proto:m[1].toLowerCase() as 'tcp'|'udp',...(m[2].toLowerCase()==='any'?{}:{dport:Number(m[2])})}]; /* tcp/any: every port of that protocol (a 1-65535 service object) */return SVC[s.toLowerCase()]??[];};
function ifNets(n:NetExt):IfNet[]{const out:IfNet[]=[];for(const [p,c] of Object.entries(n.ifaces??{})){if(c.ip&&c.mask)out.push({key:p,ip:c.ip,mask:c.mask});for(const [k,s] of Object.entries(c.sub??{}))if(s.ip&&s.mask)out.push({key:`${p}.${k}`,ip:s.ip,mask:s.mask});}return out;}
/** The address runs a pool leases, as the engine leases (dhcpRenew): never the gateway or an excluded address ('A-B', IOS-style 'A B' or 'A'), inside
    its range if it has one. Both decompilers write their ranges from this (FortiOS one ip-range per run, PAN-OS one ip-pool member per run), so a commit keeps
    what Apply stored: '.1-.20' excluded → .21-.254, and a mid-pool exclusion stays out (checker round 1) */
export function poolSpans(p:DhcpPool):{a:string;z:string}[]{return freeSpans(p,{skip:[p.gateway]}).map(x=>({a:x.first,z:x.last}));} /* one exclusion reader for every OS (src/net/dhcpPool.ts, B6): same spans as before, gateway left out */
/** The CLIs' ranges back to the excluded list Apply stores: every host address outside them, as compact 'A-B' runs (was one entry per address) */
function exclOf(net:string,mask:string,ranges:[number,number][]):string[]{const out:string[]=[];const lo=ip2n(net)+1,hi=ip2n(net)+2**(32-mask2len(mask))-2;let a=-1;
 for(let x=lo;x<=hi+1;x++){const out_=x<=hi&&!ranges.some(([r0,r1])=>x>=r0&&x<=r1);if(out_&&a<0)a=x;if(!out_&&a>=0){out.push(a===x-1?n2ip(a):`${n2ip(a)}-${n2ip(x-1)}`);a=-1;}}return out;}
const wildRule=(spec:string,addr:Record<string,string>):{a:string;w?:string}|undefined=>{const v=(addr[spec]??spec).trim();if(/^(any|all)$/i.test(v))return {a:'any'};const c=parseCidr(v.includes('/')?v:`${v}/32`);if(!c)return;return c.len===32?{a:`host ${c.ip}`}:{a:netOf(c.ip,c.mask),w:maskToWild(c.mask)};};
const inNet=(spec:{a:string;w?:string},net:string,mask:string)=>{if(spec.a==='any')return true;const ip=spec.a.replace(/^host /,'');const m=spec.w?n2ip(0xffffffff-ip2n(spec.w)):'255.255.255.255';return mask2len(m)>=mask2len(mask)&&netOf(ip,mask)===netOf(net,mask);};
/** Regenerate ZONE-* ACLs, their interface bindings and NAT from the zone model. */
export function compileZones(n:NetExt,m:ZoneModel){
 const nets=ifNets(n);const zoneOf=(k:string)=>Object.entries(m.zones).find(([,z])=>z.members.includes(k))?.[0];
 for(const k of Object.keys(n.acls??{}))if(/^ZONE-|^NAT-ZONE$/.test(k))delete n.acls![k];
 const setIf=(key:string,fn:(x:{aclIn?:string;nat?:'inside'|'outside'})=>void)=>{if(key.startsWith('tun:')){const t=n.vpn?.ipsec?.find(x=>x.name===key.slice(4));if(t)fn(t as never);return;}const [p,s]=key.split('.');n.ifaces??={};const c=n.ifaces[p]??={};if(s){c.sub??={};const sb=c.sub[s];if(sb)fn(sb as never);}else fn(c as never);};
 for(const x of nets)setIf(x.key,o=>{if(o.aclIn?.startsWith('ZONE-'))delete o.aclIn;if(o.nat)delete o.nat;});
 const zNets=(z:string)=>{const ms=m.zones[z]?.members??[];const own=nets.filter(x=>ms.includes(x.key)).map(x=>({net:netOf(x.ip,x.mask),mask:x.mask}));
  const viaZone=(nh:string)=>nets.some(x=>ms.includes(x.key)&&netOf(nh,x.mask)===netOf(x.ip,x.mask));
  const routed=(n.routes??[]).filter(r=>(r.iface?ms.includes('tun:'+r.iface):viaZone(r.nextHop))&&r.mask!=='0.0.0.0').map(r=>({net:r.prefix,mask:r.mask}));
  return {nets:[...own,...routed],dflt:(n.routes??[]).some(r=>r.mask==='0.0.0.0'&&(r.iface?ms.includes('tun:'+r.iface):viaZone(r.nextHop)))};};
 const Z=Object.keys(m.zones);const info=Object.fromEntries(Z.map(z=>[z,zNets(z)]));const dfltZone=Z.find(z=>info[z].dflt);
 const ownIps=nets.map(x=>x.ip);
 for(const A of Z){if(!m.zones[A].members.length)continue;const rules:Omit<AclRule,'seq'>[]=[];
  // 1) to the firewall itself: management access per interface (allowaccess / management profile)
  for(const x of nets){const svcs=m.mgmt[x.key]??[];if(m.zones[A].members.includes(x.key))for(const s2 of svcs)for(const sv of svcOf(s2))rules.push({action:'permit',proto:sv.proto==='ip'?undefined:sv.proto,src:'any',dst:`host ${x.ip}`,...(sv.dport?{dport:sv.dport}:{})});}
  // NAT loopback (hairpin): inside hosts may use the public address of a port forward; the engine translates it like an inbound connection
  if(n.nat?.hairpin)for(const fw of n.nat.forwards??[]){const oip=fw.outside&&isIp(fw.outside)?fw.outside:fw.outside?nets.find(x=>x.key===fw.outside)?.ip:nets.find(x=>dfltZone&&m.zones[dfltZone].members.includes(x.key))?.ip;if(!oip||(dfltZone&&dfltZone===A))continue;for(const pr of fw.proto==='both'?['tcp','udp'] as const:[fw.proto])rules.push({action:'permit',proto:pr,src:'any',dst:`host ${oip}`,dport:fw.outsidePort});}
  /* v49: ICMP to a published (VIP / destination-NAT) address is allowed when a policy from this zone permits the translated host with an ICMP-capable service (ALL / PING / ALL_ICMP) — like FortiGate and PAN-OS */
  for(const fw of n.nat?.forwards??[]){const oip=fw.outside&&isIp(fw.outside)?fw.outside:fw.outside?nets.find(x=>x.key===fw.outside)?.ip:nets.find(x=>dfltZone&&m.zones[dfltZone].members.includes(x.key))?.ip;if(!oip)continue;
   const hit=(a:string)=>{if(/^(all|any)$/i.test(a))return true;if(a===fw.name||a===`__dnat_${fw.name}`)return true;const c=parseCidr(m.addresses[a]??a);return c?[oip,fw.inside].some(ip=>isIp(ip)&&netOf(ip,c.mask)===netOf(c.ip,c.mask)):false;};
   const ok=m.policies.some(p=>!p.disabled&&p.action==='allow'&&p.from.some(z=>z==='any'||z===A)&&p.dst.some(hit)&&p.svc.some(sv=>svcOf(sv).some(x=>x.proto==='icmp'||x.proto==='ip')));
   if(ok&&!rules.some(r=>r.proto==='icmp'&&r.dst===`host ${oip}`))rules.push({action:'permit',proto:'icmp',src:'any',dst:`host ${oip}`});}
  for(const ip of ownIps)rules.push({action:'deny',src:'any',dst:`host ${ip}`});
  const pol=(B:string,net?:{net:string;mask:string})=>{for(const p of m.policies){if(p.disabled)continue;const fromOk=p.from.some(z=>z==='any'||z===A),toOk=p.to.some(z=>z==='any'||z===B);if(!fromOk||!toOk)continue;
   for(const s1 of p.src)for(const d1 of p.dst)for(const sv of p.svc.flatMap(svcOf)){const S=wildRule(s1,m.addresses),D=wildRule(d1,m.addresses);if(!S||!D)continue;
    let dst=D;if(net){if(D.a==='any')dst={a:net.net,w:maskToWild(net.mask)};else if(!inNet(D,net.net,net.mask)){const dm=D.w?maskToWild(D.w):'255.255.255.255',dn=D.a.replace(/^host /,'');if(mask2len(dm)<=mask2len(net.mask)&&netOf(net.net,dm)===netOf(dn,dm))dst={a:net.net,w:maskToWild(net.mask)};else continue;}}
    rules.push({action:p.action==='allow'?'permit':'deny',...(sv.proto==='ip'?{}:{proto:sv.proto}),src:S.a,...(S.w?{srcWild:S.w}:{}),dst:dst.a,...(dst.w?{dstWild:dst.w}:{}),...(sv.dport?{dport:sv.dport}:{})});}}};
  // 2) specific zones, most specific networks first; default deny per destination zone
  for(const B of Z){if(B===A||B===dfltZone)continue;for(const x of [...info[B].nets].sort((a,b)=>mask2len(b.mask)-mask2len(a.mask))){pol(B,x);rules.push({action:'deny',src:'any',dst:x.net,dstWild:maskToWild(x.mask)});}}
  // 3) intra-zone
  for(const x of info[A].nets)rules.push({action:m.zones[A].intra?'permit':'deny',src:'any',dst:x.net,dstWild:maskToWild(x.mask)});
  // 4) the zone that owns the default route (internet), then implicit deny
  if(dfltZone&&dfltZone!==A)pol(dfltZone);
  /* no static default (the default and remote networks are learnt by OSPF / BGP, behind a routed /30-/31 link to another router): a policy toward a
     zone with such a link also covers the networks learnt through it, after every connected network above (checker round 1: a FortiGate that is not
     the WAN edge, as in dr-pair / colo-mmr / full-build, dropped everything it routed once an edit gave it zones) */
  /* (checker round 2) only when A's policies treat every such uplink zone alike: the lab cannot tell which uplink a learnt network sits behind, so a
     policy toward one uplink but not another opens none of them for learnt networks (connected ones above keep their own rules) */
  else if(!dfltZone){const up=Z.filter(B=>B!==A&&nets.some(x=>m.zones[B].members.includes(x.key)&&mask2len(x.mask)>=30));const toB=(B:string)=>JSON.stringify(m.policies.filter(p=>!p.disabled&&p.from.some(z=>z==='any'||z===A)&&p.to.some(z=>z==='any'||z===B)).map(p=>p.name));
   if(up.length&&up.every(B=>toB(B)===toB(up[0])))pol(up[0]);}
  // intrazone traffic is allowed by default on PAN-OS whatever its destination: when every routed interface sits in this one zone,
  // anything leaving through it is intrazone — including networks learnt by BGP/OSPF that the static zone lists above cannot name
  if(m.zones[A].intra&&Z.filter(z=>m.zones[z].members.length).length===1)rules.push({action:'permit',src:'any',dst:'any'});
  const name=`ZONE-${A}`;n.acls??={};n.acls[name]={type:'extended',stateful:true,rules:rules.map((r,i)=>({...r,seq:(i+1)*10} as AclRule))};
  for(const k of m.zones[A].members)setIf(k,o=>{o.aclIn=name;});
 }
 // NAT: first source-NAT rule (dynamic IP and port on the egress interface address)
 const nr=m.natRules[0];if(n.nat)delete n.nat.overload;
 if(nr){const same=m.natRules.filter(x=>x.iface===nr.iface);const fromZ=[...new Set(same.flatMap(x=>x.from))];const anySrc=same.some(x=>x.src.some(y=>/^(any|all)$/i.test(y)));const srcNets=fromZ.flatMap(z=>z==='any'?Z.flatMap(x=>info[x].nets):info[z]?.nets??[]);n.acls??={};
  // source `all`/`any`: everything entering from the inside zones is translated, including networks learned by OSPF/BGP behind them
  n.acls['NAT-ZONE']={type:'standard',rules:anySrc?[{seq:10,action:'permit' as const,src:'any'}]:srcNets.map((x,i)=>({seq:(i+1)*10,action:'permit' as const,src:x.net,srcWild:maskToWild(x.mask)}))};
  n.nat={...n.nat,overload:{acl:'NAT-ZONE',iface:nr.iface.split('.')[0]}};
  for(const z of fromZ)for(const k of (z==='any'?Z.flatMap(x=>m.zones[x].members):m.zones[z]?.members??[]))if(k!==nr.iface)setIf(k,o=>{o.nat='inside';});setIf(nr.iface,o=>{o.nat='outside';});}
 (n as NetExt&{fwModel?:ZoneModel}).fwModel=m;
}
type Sess={proto:string;src:string;dst:string;sport?:number;dport?:number;ingress:string};
const sessionsOf=(rt:NetRuntime|undefined,id:string):Sess[]=>{try{return ((rt as unknown as {fwSessions?:(id:string)=>Sess[]})?.fwSessions?.(id))??[];}catch{return [];}};
type Reply={type?:string;ttl?:number;rtt?:number;from?:string};

// ================================================================== FortiOS
type FosSection={settings:Record<string,string[]>;edits:Record<string,FosNode>;order:string[]};
type FosNode={settings:Record<string,string[]>;sections:Record<string,FosSection>};
/* second-level sub-tables (config health-check → config sla) */
const nodeNew=():FosNode=>({settings:{},sections:{}});const secNew=():FosSection=>({settings:{},edits:{},order:[]});
const FOS:Record<string,{keys:string[];table:boolean;subs?:Record<string,string[]>;subs2?:Record<string,Record<string,string[]>>}>={
 'system sdwan':{table:false,keys:['status','load-balance-mode','speedtest-bypass-routing','duplication-max-num','neighbor-hold-down'],
  subs:{zone:['service-sla-tie-break'],members:['interface','zone','gateway','source','cost','priority','weight','status','comment','volume-ratio'],
   'health-check':['server','protocol','port','http-get','members','interval','probe-timeout','failtime','recoverytime','update-static-route','sla-fail-log-period','threshold-warning-latency'],
   service:['name','mode','dst','src','protocol','start-port','end-port','tos','tos-mask','health-check','priority-members','link-cost-factor','status','internet-service','internet-service-app-ctrl','hold-down-time','sla-compare-method','input-device']},
  subs2:{'health-check':{sla:['latency-threshold','jitter-threshold','packetloss-threshold','link-cost-factor']},service:{sla:['health-check','id']}}},
 'system global':{table:false,keys:['hostname','admintimeout','timezone','admin-sport','admin-ssh-port','alias']},
 'system console':{table:false,keys:['output','mode','baudrate']},
 'system interface':{table:true,keys:['remote-ip','member','lacp-mode','lacp-speed','min-links','ip','allowaccess','alias','role','mode','status','description','vdom','type','interface','vlanid','device-identification','mtu-override','mtu','speed','lldp-transmission','lldp-reception','forward-error-correction']},
 'system zone':{table:true,keys:['interface','intrazone','description']},
 'router static':{table:true,keys:['dst','gateway','device','distance','status','comment','sdwan-zone','priority']},
 'firewall address':{table:true,keys:['subnet','type','comment','associated-interface','start-ip','end-ip','fqdn']},
 'firewall addrgrp':{table:true,keys:['member','comment']},
 'firewall service custom':{table:true,keys:['tcp-portrange','udp-portrange','protocol','icmptype','category','comment']},
 'firewall service group':{table:true,keys:['member','comment']},
 'firewall ippool':{table:true,keys:['type','startip','endip','comments','arp-reply']},
 'firewall policy':{table:true,keys:['name','srcintf','dstintf','srcaddr','dstaddr','action','schedule','service','nat','logtraffic','comments','status','utm-status','ips-sensor','inspection-mode','ippool','poolname']},
 'firewall vip':{table:true,keys:['extip','mappedip','extintf','portforward','protocol','extport','mappedport','nat-source-vip','comment','type','server-type','ldb-method','monitor','http-host','persistence'],subs:{realservers:['ip','port','weight','status','max-connections','holddown-interval','healthcheck']}},
 'firewall ldb-monitor':{table:true,keys:['type','port','http-get','http-match','interval','timeout','retry']},
 'ips sensor':{table:true,keys:['comment','block-malicious-url'],subs:{entries:['rule','status','action','severity']}},
 'system dhcp server':{table:true,keys:['default-gateway','netmask','interface','dns-service','dns-server1','dns-server2','lease-time','status','domain'],subs:{'ip-range':['start-ip','end-ip']}},
 'system admin':{table:true,keys:['password','accprofile',...Array.from({length:10},(_,i)=>`trusthost${i+1}`),'vdom']}, /* FortiOS has trusthost1 … trusthost10 per admin */
 'system ntp':{table:false,keys:['ntpsync','type','syncinterval','server-mode'],subs:{ntpserver:['server']}},
 'log syslogd setting':{table:false,keys:['status','server','mode','port','facility']},
 'system snmp community':{table:true,keys:['name','status','query-v2c-status'],subs:{hosts:['ip']}},
 'system snmp sysinfo':{table:false,keys:['status','location','contact-info','description']},
 'system dns':{table:false,keys:['primary','secondary','domain']},
 'switch vlan':{table:true,keys:['description','dhcp-snooping','igmp-snooping']},
 'switch interface':{table:true,keys:['native-vlan','allowed-vlans','untagged-vlans','description','stp-state','edge-port','snmp-index','speed','poe-status','lldp-status','storm-control-policy']},
 'switch physical-port':{table:true,keys:['status','speed','poe-status','description','lldp-profile','max-frame-size']},
 'switch trunk':{table:true,keys:['members','mode','description']},
 'switch stp instance':{table:true,keys:['priority','vlan-range']}, /* FortiSwitchOS MSTP: instance "0" (the CIST) roots every VLAN (HANDOFF 8b) */
 'switch lldp-profile':{table:true,keys:['med-tlvs','auto-isl','description'],subs:{'med-network-policy':['status','vlan','assign-vlan','priority','dscp']}},
 'vpn ipsec phase1-interface':{table:true,keys:['interface','ike-version','peertype','net-device','proposal','dhgrp','remote-gw','psksecret','keylife','dpd','nattraversal','comments','mode']},
 'vpn ipsec phase2-interface':{table:true,keys:['phase1name','proposal','dhgrp','pfs','keylifeseconds','src-subnet','dst-subnet','auto-negotiate','replay']},
 'system ha':{table:false,keys:['group-name','group-id','mode','password','hbdev','session-pickup','override','priority','monitor','ha-mgmt-status']},
 'router ospf':{table:false,keys:['router-id','default-information-originate','passive-interface'],subs:{area:['type'],network:['prefix','area']}},
 'router bgp':{table:false,keys:['as','router-id','ebgp-multipath'],subs:{neighbor:['remote-as'],network:['prefix']}}, /* 6b: FortiOS eBGP (neighbours are named by address), so VERIFY.bgp / intents / recover() can teach `get router info bgp summary` */
 'switch-controller managed-switch':{table:true,keys:['fsw-wan1-peer','fsw-wan1-admin','description','name']},
 'wireless-controller wtp':{table:true,keys:['admin','wtp-profile','name']},
};
/** What Apply or the planner can change behind a firewall's stored CLI config: interface addresses, routes, OSPF / BGP, pools, admins, loopbacks, NAT.
    A commit / edit stores these facts with the config (the signature); when the device no longer matches, a later Apply changed it (checker rounds 1-2) */
const ifDescFacts=(n:NetExt):{ifDesc?:Record<string,string>}=>{const e=Object.entries(n.ifaces??{}).filter(([,c])=>c.description).sort(([a],[b])=>a<b?-1:1).map(([p,c])=>[p,c.description!]);return e.length?{ifDesc:Object.fromEntries(e)}:{};};
const ifOspfFacts=(n:NetExt):{ifOspf?:Record<string,number>}=>{
 const num=(v:unknown)=>typeof v==='number'?v:v&&typeof v==='object'&&'area' in v?Number((v as {area:number}).area):undefined;
 const e=[...Object.entries(n.ifaces??{}).flatMap(([p,c])=>{const a=num(c.ospfArea);return a!==undefined?[[p,a] as [string,number]]:[];}),...Object.entries(n.loopbacks??{}).flatMap(([k,l])=>{const a=num((l as {ospfArea?:unknown}).ospfArea);return a!==undefined?[[`lo:${k}`,a] as [string,number]]:[];})].sort(([a],[b])=>a<b?-1:1);
 return e.length?{ifOspf:Object.fromEntries(e)}:{};
};
const disFacts=(d?:Device):{dis?:string[]}=>d?.disabled?.length?{dis:[...d.disabled].sort()}:{};
const hostFacts=(d?:Device):{host?:string}=>d?{host:hostLabel(d)}:{};
const panosMgmtFacts=(n:NetExt,d?:Device):{panosMg?:string}=>{
 if(!d||flavorOf(d)!=='panos')return {};
 const mg=(n as {mgmt?:{ip?:string;mask?:string;gateway?:string}}).mgmt,pm=!(n as {panos?:string[]}).panos?(n as {panosMgmt?:Record<string,string>}).panosMgmt:undefined;
 const ip=mg?.ip??pm?.['ip-address'],mk=mg?.mask??pm?.['netmask'],gw=mg?.gateway??pm?.['default-gateway'];
 return ip?{panosMg:`${ip}/${mk??''}/${gw??''}`}:{};
};
const swFacts=(n:NetExt,d?:Device):{svis?:string[];swVlans?:string[];swPp?:string[]}=>d?.kind==='switch'?{
 svis:Object.entries(n.svis??{}).map(([k,s])=>JSON.stringify([k,s.ip??'',s.mask??'',!!s.shutdown])).sort(),
 swVlans:Object.entries(n.vlans??{}).map(([k,v])=>`${k}:${v}`).sort(),
 swPp:Object.entries(d.portProfiles??{}).map(([p,pf])=>JSON.stringify([p,pf])).sort(),
}:{};
export const cfgFacts=(n:NetExt,d?:Device)=>{const srt=(a:unknown[])=>a.map(x=>JSON.stringify(x)).sort(); /* order-free: the planner reorders what it compiled */
 return {ifs:Object.fromEntries(Object.entries(n.ifaces??{}).flatMap(([p,c])=>[...(c.ip?[[p,`${c.ip}/${c.mask}`]]:[]),...Object.entries(c.sub??{}).filter(([,x])=>x.ip).map(([v,x])=>[`${p}.${v}`,`${x.ip}/${x.mask}`])]).sort(([a],[b])=>a<b?-1:1)) as Record<string,string>,
  routes:srt((n.routes??[]).map(r=>[r.prefix,r.mask,r.nextHop])),ospf:n.ospf?[n.ospf.routerId??null,srt(n.ospf.networks),!!n.ospf.defaultOriginate,srt(n.ospf.passive??[])]:null,bgp:n.bgp?[n.bgp.asn,n.bgp.routerId??null,srt(n.bgp.neighbors.map(x=>[x.ip,x.remoteAs])),srt(n.bgp.networks??[])]:null,
  pools:srt((n.dhcpPools??[]).map(p=>[p.network,p.mask,p.gateway??null,p.dns??null,poolSpans(p),p.leaseMin??null])),users:srt((n.users??[]).map(u=>[u.name,u.privilege,u.secret??null,u.trusthosts??[]])),loopbacks:srt(Object.entries(n.loopbacks??{}).map(([k,l])=>[k,l.ip,l.mask,...(l.description?[l.description]:[]),...(l.shutdown?['down']:[])])),nat:n.nat?.overload?.iface??null,...pip(n),...ifDescFacts(n),...ifOspfFacts(n),...disFacts(d),...hostFacts(d),...swFacts(n,d),...panosMgmtFacts(n,d)};};
/* the PAN-OS MGT permitted-ip list joins the facts only when it has entries: a board saved before the list was modelled keeps its signature, so its typed
   lines are not run through the merge (which would drop them) just because the facts gained a key (checker, 9040612 regression) */
const pip=(n:NetExt):{permittedIps?:string[]}=>{const l=(n as {panosPermittedIps?:string[]}).panosPermittedIps??[];return l.length?{permittedIps:l.map(x=>JSON.stringify(x)).sort()}:{};};
export const cfgSig=(n:NetExt,d?:Device)=>JSON.stringify(cfgFacts(n,d));
type Facts=ReturnType<typeof cfgFacts>;
const changedIfs=(o:Facts,c:Facts)=>[...new Set([...Object.keys(o.ifs),...Object.keys(c.ifs)])].filter(k=>o.ifs[k]!==c.ifs[k]);
/** a stale stored FortiOS tree: what the later Apply changed wins, everything else stays as typed. A changed routing table / OSPF / BGP / pool list / admin
    list is the current one; a changed interface address is updated, a removed one dropped, a new interface added; typed policies stay, and a policy for a
    new interface joins only if it names nothing else that is missing (an interface nobody wrote a policy for is denied, as on a FortiGate) */
function fosMerge(S:FosNode,D:FosNode,o:Facts,c:Facts,d:Device):FosNode{const polEver=!!(d.net as {fosPolEver?:boolean}|undefined)?.fosPolEver;const ch=(k:keyof Facts)=>JSON.stringify(o[k])!==JSON.stringify(c[k]);
 const swap=(name:string)=>{if(D.sections[name])S.sections[name]=D.sections[name];else delete S.sections[name];};
 if(o.host&&c.host&&o.host!==c.host){const sg=(S.sections['system global']??=secNew());(sg.edits['']??={settings:{},sections:{}}).settings.hostname=[c.host];}
 if(ch('routes'))swap('router static');if(ch('ospf')||ch('ifOspf'))swap('router ospf');if(ch('bgp'))swap('router bgp');
 if(d.kind==='switch'){
  if(ch('swVlans'))swap('switch vlan');
  if(ch('swPp'))swap('switch interface');
  if(ch('svis')){const si0=S.sections['system interface']??=secNew(),di0=D.sections['system interface']??secNew();for(const nm of Object.keys(si0.edits))if(si0.edits[nm].settings.interface?.[0]==='internal'&&!di0.edits[nm]){delete si0.edits[nm];si0.order=si0.order.filter(x=>x!==nm);}for(const nm of Object.keys(di0.edits))if(di0.edits[nm].settings.interface?.[0]==='internal'){if(!si0.edits[nm])si0.order.push(nm);si0.edits[nm]=di0.edits[nm];}}
 }
 /* pools / admins merge per entry (checker round 3): the entry for the same interface / admin takes the fields the rebuild writes, keeps the ones only typed
    (domain, dns-service …); an entry the rebuild no longer has is gone, a new one is added */
 const mergeTable=(name:string,key:(k:string,e:FosNode)=>string|undefined,clear:RegExp)=>{const s0=S.sections[name],d0=D.sections[name];if(!d0){delete S.sections[name];return;}if(!s0){S.sections[name]=d0;return;}const out=secNew();
  for(const k of d0.order.length?d0.order:Object.keys(d0.edits)){const de=d0.edits[k];if(!de)continue;const id=key(k,de);const sk=Object.keys(s0.edits).find(x=>key(x,s0.edits[x])===id);
   if(sk){const se=s0.edits[sk];out.edits[sk]={settings:{...Object.fromEntries(Object.entries(se.settings).filter(([f])=>!clear.test(f))),...de.settings},sections:{...se.sections,...de.sections}};out.order.push(sk);}
   else{const nk=/^\d+$/.test(k)?String(Math.max(0,...[...Object.keys(s0.edits),...out.order].map(Number).filter(Number.isFinite))+1):k;out.edits[nk]=de;out.order.push(nk);}}
  S.sections[name]=out;};
 if(ch('pools'))mergeTable('system dhcp server',(_k,e)=>e.settings.interface?.[0],/^(lease-time|default-gateway|dns-server1|netmask)$/);if(ch('users'))mergeTable('system admin',k=>k,/^(trusthost\d+|password|accprofile)$/);
 const si=S.sections['system interface']??=secNew(),di=D.sections['system interface']??secNew();const fresh=new Set<string>();
 const find=(sec:FosSection,k:string)=>{const [p,v]=k.split('.');return Object.keys(sec.edits).find(nm=>{const st=sec.edits[nm].settings;return v?st.vlanid?.[0]===v&&!!st.interface&&resolveIf(d,st.interface[0])===p:!st.vlanid&&st.type?.[0]!=='loopback'&&((d.kind==='switch'&&nm==='internal'&&p==='Mgmt0')||resolveIf(d,nm)===p);});};
 for(const k of changedIfs(o,c)){const sn=find(si,k),dn=find(di,k);
  if(!c.ifs[k]){if(sn&&k.includes('.')){delete si.edits[sn];si.order=si.order.filter(x=>x!==sn);}else if(sn)delete si.edits[sn].settings.ip;}
  else if(sn&&dn)si.edits[sn].settings.ip=[...di.edits[dn].settings.ip!];else if(dn){si.edits[dn]=di.edits[dn];si.order.push(dn);fresh.add(dn);}}
 if(ch('loopbacks')){for(const nm of Object.keys(si.edits))if(si.edits[nm].settings.type?.[0]==='loopback'&&!di.edits[nm]){delete si.edits[nm];si.order=si.order.filter(x=>x!==nm);}
  for(const nm of Object.keys(di.edits))if(di.edits[nm].settings.type?.[0]==='loopback'){if(!si.edits[nm])si.order.push(nm);si.edits[nm]=di.edits[nm];}}
 if(JSON.stringify(o.ifDesc??{})!==JSON.stringify(c.ifDesc??{})){
  if(d.kind==='switch'){const swi=S.sections['switch interface']??=secNew(),sp2=S.sections['switch physical-port'];for(const p of ports(d)){const want=c.ifDesc?.[p];if(p==='Mgmt0'){if(want){if(!si.edits.internal){si.edits.internal={settings:{},sections:{}};si.order.push('internal');}si.edits.internal.settings.description=[want];}else if(si.edits.internal)delete si.edits.internal.settings.description;continue;}const nm=cliName(d,p);if(sp2?.edits[nm])delete sp2.edits[nm].settings.description;if(want){if(!swi.edits[nm]){swi.edits[nm]={settings:{},sections:{}};swi.order.push(nm);}swi.edits[nm].settings.description=[want];}else if(swi.edits[nm])delete swi.edits[nm].settings.description;}}
  else{for(const p of ports(d)){const want=c.ifDesc?.[p],sn=find(si,p);if(want){const nm=sn??cliName(d,p);if(!si.edits[nm]){si.edits[nm]={settings:{},sections:{}};si.order.push(nm);}si.edits[nm].settings.description=[want];delete si.edits[nm].settings.alias;}else if(sn){delete si.edits[sn].settings.description;delete si.edits[sn].settings.alias;}}}
 }
 if(JSON.stringify(o.dis??[])!==JSON.stringify(c.dis??[])){
  const disSet=new Set(c.dis??[]);
  if(d.kind==='switch'){const sp2=S.sections['switch physical-port']??=secNew();for(const p of ports(d)){const nm=cliName(d,p);if(disSet.has(p)){if(!sp2.edits[nm]){sp2.edits[nm]={settings:{},sections:{}};sp2.order.push(nm);}sp2.edits[nm].settings.status=['down'];}else if(sp2.edits[nm])delete sp2.edits[nm].settings.status;}}
  else{for(const p of ports(d)){const sn=find(si,p);if(disSet.has(p)){const nm=sn??cliName(d,p);if(!si.edits[nm]){si.edits[nm]={settings:{},sections:{}};si.order.push(nm);}si.edits[nm].settings.status=['down'];}else if(sn)delete si.edits[sn].settings.status;}}
 }
 /* policies stay as typed: a new interface is denied until a policy names it, as on a FortiGate (checker round 3: decompiled zone-wide policies naming
    it also reopened guest / camera paths the typed policies close). Only a FortiGate with no policy typed at all takes the decompiled ones */
 const sp=S.sections['firewall policy']??=secNew(),dp=D.sections['firewall policy'];const have=new Set(Object.keys(si.edits));const none=Object.keys(sp.edits).length===0&&!polEver;void fresh;
 for(const e of Object.values(dp?.edits??{})){const ifs=[...(e.settings.srcintf??[]),...(e.settings.dstintf??[])];if(!none||!ifs.every(x=>have.has(x)))continue;
  {const sa=S.sections['firewall address']??=secNew(),da=D.sections['firewall address'];for(const a of [...(e.settings.srcaddr??[]),...(e.settings.dstaddr??[])])if(da?.edits[a]&&!sa.edits[a]){sa.edits[a]=da.edits[a];sa.order.push(a);} /* the address objects it names */
   const nk=String(Math.max(0,...Object.keys(sp.edits).map(Number).filter(Number.isFinite))+1);sp.edits[nk]=e;sp.order.push(nk);}}
 return S;}
/** a stored signature as cfgFacts writes it now: the build released from 20922d5 wrote an empty `permittedIps:[]`, which cfgFacts no longer writes, so it
    is read as absent (otherwise every such board would run the merge once, and a FortiGate with no typed policy could gain decompiled ones; checker round 2) */
export const storedSig=(s:string|undefined):string|undefined=>{if(s===undefined||!s.includes('"permittedIps":[]'))return s;try{const f=JSON.parse(s) as Record<string,unknown>|null;if(f&&Array.isArray(f.permittedIps)&&!f.permittedIps.length){delete f.permittedIps;return JSON.stringify(f);}}catch{/* not JSON: leave it */}return s;};
const fosRoot=(d:Device):FosNode=>{const n=(d.net??{}) as NetExt&{fos?:FosNode;fosSig?:string};if(!n.fos)return structuredClone(decompileFos(d));const now=cfgSig(n,d),was=storedSig(n.fosSig);return was===undefined||was===now||!(JSON.parse(was) as Facts|null)?.ifs?structuredClone(n.fos):fosMerge(structuredClone(n.fos),decompileFos(d),JSON.parse(was) as Facts,JSON.parse(now) as Facts,d);};
/** NetConfig → FortiOS object tree (for gear built by the planner or configured before the FortiOS CLI). Keeps the old permissive behaviour. */
function decompileFos(d:Device):FosNode{const n=extOf(d);const root=nodeNew();const sec=(name:string)=>root.sections[name]??=secNew();
 const set=(name:string,edit:string,kv:Record<string,string[]>,sub?:Record<string,FosSection>)=>{const s1=sec(name);s1.edits[edit]={settings:kv,sections:sub??{}};s1.order.push(edit);};
 sec('system global').edits['']={settings:{hostname:[hostLabel(d)]},sections:{}};
 const names:Record<string,string>={};const outside=Object.entries(n.ifaces??{}).find(([,c])=>c.nat==='outside')?.[0]??n.nat?.overload?.iface;const outs=Object.entries(n.ifaces??{}).filter(([,c])=>c.nat==='outside').map(([p])=>p);if(!outs.length&&outside)outs.push(outside); /* every outside port shows `allowaccess ping` only, as engine.ts fosNoAdmin enforces (two circuits: sdwan-branch/fortinet; B2 checker round 3) */
 for(const p of ports(d)){const c=n.ifaces?.[p]??{};const nm=d.kind==='switch'&&p==='Mgmt0'?'internal':cliName(d,p),isDis=d.kind!=='switch'&&d.disabled.includes(p);
  if(c.ip||c.description||isDis){const cx=c as {mtu?:number};set('system interface',nm,{...(c.ip?{ip:[c.ip,c.mask!],allowaccess:outs.includes(p)?['ping']:['ping','https','ssh']}:{}),...(c.description?{description:[c.description]}:{}),...(isDis?{status:['down']}:{}),...(c.speed&&c.speed!=='auto'?{speed:[`${c.speed}${c.duplex==='half'?'half':'full'}`]}:{}),...(cx.mtu?{'mtu-override':['enable'],mtu:[String(cx.mtu)]}:{})});if(c.ip)names[p]=nm;}
  for(const [vid,sb] of Object.entries(c.sub??{})){if(!sb.ip)continue;const vn=`vlan${vid}`;set('system interface',vn,{vdom:['root'],ip:[sb.ip,sb.mask],allowaccess:['ping','https','ssh'],type:['vlan'],interface:[nm],vlanid:[vid]});names[`${p}.${vid}`]=vn;}}
 if(d.kind==='switch'){for(const [v,nm] of Object.entries(n.vlans??{}))set('switch vlan',v,{description:[nm]});
  for(const [v,x] of Object.entries(n.svis??{}))if(x.ip||x.shutdown)set('system interface',`vlan${v}`,{vlanid:[v],interface:['internal'],...(x.ip&&x.mask?{ip:[x.ip,x.mask]}:{}),...(x.shutdown?{status:['down']}:{}),allowaccess:['ping','https','ssh']});
  for(const p of ports(d).filter(x=>x!=='Mgmt0')){if(d.disabled.includes(p))set('switch physical-port',cliName(d,p),{status:['down']});const pf=d.portProfiles?.[p],desc=n.ifaces?.[p]?.description;if(!pf&&!desc)continue;const nat=n.ifaces?.[p]?.nativeVlan;set('switch interface',cliName(d,p),{...(pf?pf.mode==='access'?{'native-vlan':[String(pf.vlan)]}:{...(nat&&nat!==1?{'native-vlan':[String(nat)]}:{}),'allowed-vlans':pf.allowed.filter(v=>v!==nat).map(String)}:{}),...(desc?{description:[desc]}:{})});}
  if(n.stp?.priority!==undefined)set('switch stp instance','0',{priority:[String(n.stp.priority)]});}
 (n.routes??[]).forEach((r,i)=>set('router static',String(i+1),{...(r.mask==='0.0.0.0'?{}:{dst:[r.prefix,r.mask]}),gateway:[r.nextHop]}));
 /* SD-WAN built outside the CLI (planner / engine scenarios): render it as the config system sdwan tree */
 {const sw=(n as {sdwan?:{enabled:boolean;members:{id:number;iface:string;gateway?:string;cost?:number;status?:string}[];healthChecks:{name:string;server:string[];protocol?:string;members:number[];sla:{id:number;latencyMs?:number;jitterMs?:number;lossPct?:number}[];intervalMs?:number;failtime?:number;recoverytime?:number}[];rules:{id:number;name?:string;mode:string;members:number[];proto?:string;dport?:[number,number][];dscp?:number[];healthCheck?:string;slaIds?:number[];metric?:string;status?:string}[]}}).sdwan;
  if(sw){const tbl=(rows:[string,FosNode][]):FosSection=>({settings:{},edits:Object.fromEntries(rows),order:rows.map(r=>r[0])});const nd=(st:Record<string,string[]|undefined>,sections:Record<string,FosSection>={}):FosNode=>({settings:Object.fromEntries(Object.entries(st).filter(([,v])=>v&&v.length)) as Record<string,string[]>,sections});
   const ifn=(x:string)=>ports(d).includes(x)?cliName(d,x):x;
   const root2=nd({status:[sw.enabled?'enable':'disable']},{members:tbl(sw.members.map(m=>[String(m.id),nd({interface:[ifn(m.iface)],gateway:m.gateway?[m.gateway]:undefined,cost:m.cost?[String(m.cost)]:undefined,status:m.status?[m.status]:undefined})])),
    'health-check':tbl(sw.healthChecks.map(h=>[h.name,nd({server:h.server,protocol:h.protocol?[h.protocol]:undefined,members:h.members.map(String),interval:h.intervalMs?[String(h.intervalMs)]:undefined,failtime:h.failtime?[String(h.failtime)]:undefined,recoverytime:h.recoverytime?[String(h.recoverytime)]:undefined},
     {sla:tbl(h.sla.map(x=>[String(x.id),nd({'latency-threshold':x.latencyMs!==undefined?[String(x.latencyMs)]:undefined,'jitter-threshold':x.jitterMs!==undefined?[String(x.jitterMs)]:undefined,'packetloss-threshold':x.lossPct!==undefined?[String(x.lossPct)]:undefined})]))})])),
    service:tbl(sw.rules.map(r=>[String(r.id),nd({name:r.name?[r.name]:undefined,mode:[r.mode],protocol:r.proto?[String({tcp:6,udp:17,icmp:1}[r.proto as 'tcp'])]:undefined,'start-port':r.dport?.[0]?[String(r.dport[0][0])]:undefined,'end-port':r.dport?.[0]?[String(r.dport[0][1])]:undefined,
     tos:r.dscp?.length?[`0x${(r.dscp[0]<<2).toString(16)}`]:undefined,'tos-mask':r.dscp?.length?['0xfc']:undefined,'priority-members':r.members.map(String),'link-cost-factor':r.metric?[r.metric==='loss'?'packet-loss':r.metric]:undefined,status:r.status?[r.status]:undefined},
     r.healthCheck&&r.slaIds?.length?{sla:tbl([[r.healthCheck,nd({id:[String(r.slaIds[0])]})]])}:{})]))});
   root.sections['system sdwan']={settings:{},edits:{'':root2},order:[]};}}
 /* BGP given outside the CLI (build-plan Apply, engine scenarios): render it as config router bgp so the next FortiOS edit keeps it */
 if(n.bgp){const bg=n.bgp;const tbl=(rows:[string,Record<string,string[]>][]):FosSection=>({settings:{},edits:Object.fromEntries(rows.map(([k,st])=>[k,{settings:st,sections:{}}])),order:rows.map(r=>r[0])});
  root.sections['router bgp']={settings:{},edits:{'':{settings:{as:[String(bg.asn)],...(bg.routerId?{'router-id':[bg.routerId]}:{})},sections:{neighbor:tbl(bg.neighbors.map(x=>[x.ip,{'remote-as':[String(x.remoteAs)]}])),network:tbl((bg.networks??[]).map((x,i)=>[String(i+1),{prefix:[x.prefix,x.mask]}]))}}},order:[]};}
 /* loopbacks and OSPF given outside the CLI (Apply, planner) as FortiOS writes them, so the next edit keeps them: it dropped them, and with OSPF the
    default route the FortiGates originate — every host lost the internet (checker round 1) */
 /* HA given outside the CLI (planner) as `config system ha`, so the next edit keeps the cluster: it dropped it (checker round 1, app-hosting) */
 {const h=n.ha as HaCfg|undefined;if(h&&(h.vendor===undefined||h.vendor==='fortios'))sec('system ha').edits['']={settings:{'group-name':[h.group],mode:[h.mode==='active-active'?'a-a':'a-p'],priority:[String(h.priority)],override:[h.preempt?'enable':'disable'],
  ...(h.hbPorts.length?{hbdev:h.hbPorts.flatMap(p=>[cliName(d,p),'50'])}:{}),...(h.monitorPorts?.length?{monitor:h.monitorPorts.map(p=>cliName(d,p))}:{}),...(h.password?{password:[h.password]}:{}),'session-pickup':[h.sessionPickup?'enable':'disable']},sections:{}};}
 for(const [k,lb] of Object.entries(n.loopbacks??{}))if((lb.ip||lb.description||lb.shutdown)&&/^\d+$/.test(k))set('system interface',`loopback${k}`,{vdom:['root'],type:['loopback'],...(lb.ip?{ip:[lb.ip,lb.mask]}:{}),...(lb.description?{description:[lb.description]}:{}),...(lb.shutdown?{status:['down']}:{}),allowaccess:['ping']});
 {const oaNum=(v:unknown)=>typeof v==='number'?v:v&&typeof v==='object'&&'area' in v?Number((v as {area:number}).area):undefined;
  const ifNetsOspf:{net:string;wildcard:string;area:number}[]=[
   ...ports(d).flatMap(p=>{const c=n.ifaces?.[p];const a=oaNum(c?.ospfArea);return a!==undefined&&c?.ip?[{net:c.ip,wildcard:'0.0.0.0',area:a}]:[];}),
   ...Object.values(n.loopbacks??{}).flatMap(lb=>{const a=oaNum((lb as {ospfArea?:unknown}).ospfArea);return a!==undefined&&lb.ip?[{net:lb.ip,wildcard:'0.0.0.0',area:a}]:[];}),
  ];
  if(n.ospf||ifNetsOspf.length){const os=n.ospf??{pid:1,networks:[]};const allNets=[...os.networks,...ifNetsOspf.filter(nw=>!os.networks.some(x=>x.net===nw.net&&x.wildcard===nw.wildcard))];
   const fosName=(q:string)=>{const [p,v]=q.split('.');const k=ports(d).includes(p)?p:resolveIf(d,p);return k?names[v?`${k}.${v}`:k]:undefined;};const pas=(os.passive??[]).map(fosName).filter((x):x is string=>!!x);
   root.sections['router ospf']={settings:{},edits:{'':{settings:{...(os.routerId?{'router-id':[os.routerId]}:{}),...(os.defaultOriginate?{'default-information-originate':[os.defaultOriginate==='always'?'always':'enable']}:{}),...(pas.length?{'passive-interface':pas}:{})},
    sections:{area:{settings:{},edits:Object.fromEntries([...new Set(allNets.map(x=>n2ip(x.area>>>0)))].map(a=>[a,{settings:{},sections:{}}])),order:[...new Set(allNets.map(x=>n2ip(x.area>>>0)))]},
     network:{settings:{},edits:Object.fromEntries(allNets.map((x,i)=>[String(i+1),{settings:{prefix:[x.net,n2ip((~ip2n(x.wildcard))>>>0)],area:[n2ip(x.area>>>0)]},sections:{}}])),order:allNets.map((_,i)=>String(i+1))}}}},order:[]};}}
 (n.dhcpPools??[]).forEach((p,i)=>{const k=Object.entries(names).find(([key])=>{const x=ifNets(n).find(y=>y.key===key);return x&&netOf(x.ip,p.mask)===p.network;})?.[0];if(!k)return;const sp=poolSpans(p);if(!sp.length)return; /* the excluded list holds ranges ('A-B'): matching single addresses against it moved the start to .1 (B1) */
  set('system dhcp server',String(i+1),{...(p.dns?{'dns-server1':[p.dns]}:{}),...(p.gateway?{'default-gateway':[p.gateway]}:{}),netmask:[p.mask],interface:[names[k]],...(p.leaseMin?{'lease-time':[String(p.leaseMin*60)]}:{})},{'ip-range':{settings:{},edits:Object.fromEntries(sp.map((r,j)=>[String(j+1),{settings:{'start-ip':[r.a],'end-ip':[r.z]},sections:{}}])),order:sp.map((_,j)=>String(j+1))}});});
 for(const u of n.users??[])set('system admin',u.name,{accprofile:[u.privilege===15?'super_admin':'prof_admin'],...(u.secret?{password:[u.secret]}:{}),...Object.fromEntries((u.trusthosts??[]).slice(0,10).map((h,i)=>[`trusthost${i+1}`,h.split(/\s+/)]))}); /* trusted hosts given outside the CLI (planner / build) print as set trusthostN, so the next edit keeps them */
 /* an interface whose only list is a ZONE-* list (what a commit derived from typed policies) gets no rebuilt policy, in or out: rebuilding would turn a
    deliberate lockdown into allow-all (checker round 4); its policies are the typed ones or none */
 const polEver=!!(n as {fosPolEver?:boolean}).fosPolEver;const derived=(k:string)=>{if(!polEver)return false;const [p,sb]=k.split('.');const c=n.ifaces?.[p];return /^ZONE-/.test(((sb?c?.sub?.[sb]:c) as {aclIn?:string}|undefined)?.aclIn??'');};const pk=Object.keys(names).filter(k=>!derived(k));const wan=outside&&pk.includes(outside)?outside:undefined;
 const inside=pk.filter(k=>k!==outside);let id=1;
 // interface ACLs (e.g. guest / camera isolation on VLAN sub-interfaces) become ordered policies from that interface
 const addrName=(a?:string,w?:string)=>{if(!a||a==='any')return 'all';const ip=a.replace(/^host /,''),len=a.startsWith('host ')?32:mask2len(maskToWild(w&&isIp(w)?w:'0.0.0.0'));const nm=`net-${ip}-${len}`;if(!sec('firewall address').edits[nm])set('firewall address',nm,{subnet:[ip,len2mask(len)]});return nm;};
 const svcOf2=(r:AclRule)=>!r.proto||r.proto==='ip'?'ALL':r.proto==='icmp'?'ALL_ICMP':r.dport===80?'HTTP':r.dport===443?'HTTPS':r.dport===22?'SSH':r.dport===53?'DNS':r.dport!==undefined?`${r.proto}/${r.dport}`:'ALL';
 const pmUser=(k:string)=>{const [p,sb]=k.split('.');const c=n.ifaces?.[p];return ((sb?c?.sub?.[sb]:c) as {aclIn?:string}|undefined)?.aclIn==='PROTECT-MGMT';}; /* expressed below as `users-internal` */
 for(const k of pk){const [p,sb]=k.split('.');const c=n.ifaces?.[p];const x=(sb?c?.sub?.[sb]:c) as {aclIn?:string}|undefined;const acl=x?.aclIn&&!/^ZONE-/.test(x.aclIn)?n.acls?.[x.aclIn]:undefined; /* ZONE-* lists are what a commit derived from policies, not interface lists (checker round 2) */if(!acl||pmUser(k))continue;
  const dsts=[...(wan&&names[wan]&&k!==wan?[names[wan]]:[]),...pk.filter(o=>o!==k&&o!==outside).map(o=>names[o])];
  for(const r of [...acl.rules].sort((a,z)=>a.seq-z.seq))set('firewall policy',String(id++),{name:[`${x!.aclIn}-${r.seq}`],srcintf:[names[k]],dstintf:dsts,srcaddr:[addrName(r.src,r.srcWild)],dstaddr:[acl.type==='standard'?'all':addrName(r.dst,r.dstWild)],action:[r.action==='permit'?'accept':'deny'],schedule:['always'],service:[svcOf2(r)],...(r.action==='permit'&&n.nat?.overload&&outside&&k!==outside?{nat:['enable']}:{})});
  set('firewall policy',String(id++),{name:[`${x!.aclIn}-implicit-deny`],srcintf:[names[k]],dstintf:dsts,srcaddr:['all'],dstaddr:['all'],action:['deny'],schedule:['always'],service:['ALL']});}
 if(wan&&names[wan]&&inside.length)set('firewall policy',String(id++),{name:['LAN-to-WAN'],srcintf:inside.map(k=>names[k]),dstintf:[names[wan]],srcaddr:['all'],dstaddr:['all'],action:['accept'],schedule:['always'],service:['ALL'],...(n.nat?.overload?{nat:['enable']}:{})});
 // a stateless interface ACL also blocks the replies of traffic sent *to* that interface's network: deny those flows explicitly
 for(const X of pk){const [p,sb]=X.split('.');const c=n.ifaces?.[p];const xa=(sb?c?.sub?.[sb]:c) as {aclIn?:string;ip?:string;mask?:string}|undefined;const acl=xa?.aclIn&&!/^ZONE-/.test(xa.aclIn)?n.acls?.[xa.aclIn]:undefined;if(!acl||!xa?.ip||!xa.mask)continue; /* PROTECT-MGMT too: it drops the replies to VLAN 99, so VLAN 99 opens no session to the users (checker round 1: AP→PC reached) */
  for(const Y of pk){if(Y===X||Y===outside)continue;const [py,sy]=Y.split('.');const cy=n.ifaces?.[py];const ya=(sy?cy?.sub?.[sy]:cy) as {ip?:string;mask?:string}|undefined;if(!ya?.ip||!ya.mask)continue;
   const r=evalAcl(acl,{src:n2ip(ip2n(netOf(xa.ip,xa.mask))+5),dst:n2ip(ip2n(netOf(ya.ip,ya.mask))+5),proto:'icmp'});if(!r.permit)set('firewall policy',String(id++),{name:[`${xa.aclIn}-return-${names[Y]}`],srcintf:[names[Y]],dstintf:[names[X]],srcaddr:['all'],dstaddr:['all'],action:['deny'],schedule:['always'],service:['ALL']});}}
 /* PROTECT-MGMT (the build's / planner's list inbound on the user VLANs: deny the management networks, permit the rest; Ian, 2026-12-13): the user
    interfaces reach every inside interface but the management VLANs, the others keep `internal`. No explicit deny, so a policy that admits one more
    host can simply be added (src/net/mgmtAccess.ts vlanTeach) */
 {const pm=n.acls?.['PROTECT-MGMT'];const users=inside.filter(k=>pmUser(k));const ipm=(k:string)=>{const [p,sb]=k.split('.');const c=n.ifaces?.[p];return (sb?c?.sub?.[sb]:c) as {ip?:string;mask?:string}|undefined;};
  const prot=pm?inside.filter(k=>{const x=ipm(k);const ip=x?.ip,m=x?.mask;return !!ip&&!!m&&pm.rules.some(r=>r.action==='deny'&&!!r.dst&&r.dst!=='any'&&netOf(ip,m)===r.dst);}):[];
  if(inside.length>1)set('firewall policy',String(id++),{name:['internal'],srcintf:inside.filter(k=>!users.includes(k)).map(k=>names[k]),dstintf:inside.map(k=>names[k]),srcaddr:['all'],dstaddr:['all'],action:['accept'],schedule:['always'],service:['ALL']});
  const to=inside.filter(k=>!prot.includes(k));if(users.length&&inside.length>1&&to.length)set('firewall policy',String(id++),{name:['users-internal'],srcintf:users.map(k=>names[k]),dstintf:to.map(k=>names[k]),srcaddr:['all'],dstaddr:['all'],action:['accept'],schedule:['always'],service:['ALL']});}
 return root;}
export const fortiosConfig=(d:Device)=>renderFos(fosRoot(d),'',FOS);
/** FortiOS lines that let one host reach the management VLAN through this FortiGate: an address object and an accept policy from the host's VLAN
    interface (the next free policy id); VLAN 99 has no inter-VLAN policy, so the implicit deny is what it passes (src/net/mgmtAccess.ts vlanTeach) */
export function fosAdmitLines(d:Device,src:string,dst:string):string[]{const root=fosRoot(d);const ifs=root.sections['system interface']?.edits??{};
 const inNet=(ip:string,e?:{settings:Record<string,string[]>})=>{const [a,m]=e?.settings.ip??[];return !!a&&!!m&&netOf(a,m)===netOf(ip,m);};
 const sIf=Object.keys(ifs).find(k=>inNet(src,ifs[k]))??'lan',dIf=Object.keys(ifs).find(k=>inNet(dst,ifs[k]))??'vlan99';
 const next=Math.max(0,...Object.keys(root.sections['firewall policy']?.edits??{}).map(Number).filter(Number.isFinite))+1;const a=`admit-${src}`;
 return ['config firewall address',`edit "${a}"`,`set subnet ${src} 255.255.255.255`,'next','end','config firewall policy',`edit ${next}`,`set name "${a}-to-mgmt"`,`set srcintf "${sIf}"`,`set dstintf "${dIf}"`,`set srcaddr "${a}"`,'set dstaddr "all"','set action accept','set schedule "always"','set service "ALL"','next','end'];}
const tok=(line:string)=>[...line.matchAll(/"([^"]*)"|(\S+)/g)].map(m=>m[1]??m[2]);
export const fosPrompt=(d:Device,s:CliSession)=>{const st=s.fos??[];const last=st[st.length-1];const tag=!last?'':last.edit?last.edit:last.sec.split(' ').at(-1)!;return `${hostLabel(d)}${tag?` (${tag})`:''} #`;};
function fosCtx(root:FosNode,path:{sec:string;edit?:string}[]):{node:FosNode;sec?:FosSection;secName?:string}{let node=root;let sec:FosSection|undefined,secName:string|undefined;
 for(const p of path){sec=node.sections[p.sec]??=secNew();secName=p.sec;if(p.edit!==undefined){node=sec.edits[p.edit]??=nodeNew();sec=undefined;}}return {node,sec,secName};}
const specOf=(path:{sec:string;edit?:string}[]):string[]|undefined=>{const top=FOS[path[0]?.sec];if(!top)return;if(path.length===1)return top.keys;if(path.length===3)return top.subs2?.[path[1].sec]?.[path[2].sec];return top.subs?.[path[1].sec];};

export function runFortios(b:Board,d:Device,session:CliSession,raw:string,rt?:NetRuntime):CliResult{
 const line=raw.trim();const s:CliSession={...session,fos:session.fos??[],history:line?[...(session.history??[]),line].slice(-50):session.history};
 const out=(output:string,board=b,extra:Partial<CliResult>={}):CliResult=>({board,session:s,output,...extra});
 {const fw=fortiFw(b,d,s as never,raw.trim().replace(/\s+/g,' '),rt);if(fw)return fw;}
 if(!line)return out('');
 const err=(t:string)=>out(`command parse error before '${t}'\nCommand fail. Return code -61`);
 const t=tok(line);const path=s.fos!;let root=fosRoot(d);
 const save=(r:FosNode,msg=''):CliResult=>{const conOut=r.sections['system console']?.edits['']?.settings.output?.[0]??r.sections['system console']?.settings.output?.[0];s.termLen=conOut==='standard'?0:24;const n=compileFortios(d,r) as NetExt&{fosHostname?:string;__pp?:Device['portProfiles'];__dis?:string[]};const pp=n.__pp,dis=n.__dis;delete n.__pp;delete n.__dis;const nextName=n.fosHostname??d.name;(n as {fosSig?:string}).fosSig=cfgSig(n,{...d,name:nextName,...(pp?{portProfiles:pp}:{}),disabled:dis??d.disabled});(n as {fosPolEver?:boolean}).fosPolEver=!!(d.net as {fosPolEver?:boolean}|undefined)?.fosPolEver||Object.keys(r.sections['firewall policy']?.edits??{}).length>0; /* once a policy existed, an emptied policy table is a lockdown, not a blank (checker round 4) */return out(msg,patchDevice(b,d.id,{net:n,name:nextName,...(pp?{portProfiles:pp}:{}),...(dis?{disabled:dis}:{})}));};
 const stageFos=(r:FosNode)=>({...cloneNet(d),fos:r,fosSig:cfgSig(extOf(d),d)} as NetExt);
 if(path.length===0){
  /* v49: after a failed `config <unknown>` the lines of that block (edit/set/next/end) are skipped quietly, so one typo does not cascade into a screen of parse errors */
  if((s as {fosSkip?:number}).fosSkip){const k=(s as {fosSkip?:number}).fosSkip!;if(t[0]==='config'){(s as {fosSkip?:number}).fosSkip=k+1;return out('');}if(t[0]==='end'){(s as {fosSkip?:number}).fosSkip=k-1||undefined;return out(k===1?'(skipped the rest of the failed config block — back at the top level)':'');}if(['edit','set','unset','next','append','select','unselect','delete'].includes(t[0]))return out('');(s as {fosSkip?:number}).fosSkip=undefined;}
  if(t[0]==='config'){const sec=t.slice(1).join(' ');if(!FOS[sec]){(s as {fosSkip?:number}).fosSkip=1;return err(t[1]??'');}(s as {fosPre?:FosNode}).fosPre=structuredClone(root);s.fos=FOS[sec].table?[{sec}]:[{sec,edit:''}];fosCtx(root,s.fos);return out('');}
  if(line==='show'||line==='show full-configuration')return out(renderFos(root,'',FOS));
  if(t[0]==='show'){const sec=t.slice(1).join(' ');if(!FOS[sec])return err(t[1]);const sub:FosNode={settings:{},sections:{[sec]:root.sections[sec]??secNew()}};return out(renderFos(sub,'',FOS));}
  if(line==='get system status'&&specFor(d))return out(showVersionLines({...d}).join('\n'));
  if(line==='get system status')return out([`Version: FortiGate-${pidOf(d).replace(/^FORTIGATE-/,'')} v7.4.3,build2573,240201 (GA.M)`,'Security Level: 1','Firmware Signature: certified','Virus-DB: 92.01234(2026-12-05 10:00)',`Serial-Number: FG100FTK${serialOf(d,'').slice(0,8)}`,'BIOS version: 05000016','Log hard disk: Available',`Hostname: ${hostLabel(d)}`,'Private Encryption: Disable','Operation Mode: NAT','Current virtual domain: root','Max number of virtual domains: 10','Virtual domains status: 1 in NAT mode, 0 in TP mode','Virtual domain configuration: disable','FIPS-CC mode: disable','Current HA mode: standalone',`Branch point: 2573`,`Release Version Information: GA`,`System time: ${new Date().toUTCString()}`,`Last reboot reason: power cycle`,`Uptime: ${uptimeOf(d).text}`].join('\n'));
  if(/^get router info routing-table( all| details)?$/.test(line)){const rs=rt?rt.routes(b,d.id):[];const nm=(k?:string)=>k?(fosIfName(d,k)):'';
   return out(['Codes: K - kernel, C - connected, S - static, R - RIP, B - BGP','       O - OSPF, IA - OSPF inter area','       N1 - OSPF NSSA external type 1, N2 - OSPF NSSA external type 2','       E1 - OSPF external type 1, E2 - OSPF external type 2','       i - IS-IS, L1 - IS-IS level-1, L2 - IS-IS level-2, ia - IS-IS inter area','       * - candidate default','','Routing table for VRF=0',...rs.filter(r=>r.code!=='L').map(r=>r.code==='C'?`C       ${r.prefix}/${mask2len(r.mask)} is directly connected, ${nm(r.iface)}`:`${(r.code==='S*'?'S*':r.code).padEnd(8)}${r.prefix}/${mask2len(r.mask)} [${r.ad===1?10:r.ad}/${r.metric}] via ${r.nextHop}, ${nm(r.iface)}, [1/0]`)].join('\n'));}
  if(line==='get system interface physical'||line==='get system interface')return out(['== [onboard]',...ports(d).map(p=>{const c=extOf(d).ifaces?.[p];const st=portStat(b,d,p);return `        ==[${cliName(d,p)}]\n                mode: static\n                ip: ${c?.ip??'0.0.0.0'} ${c?.mask??'0.0.0.0'}\n                ipv6: ::/0\n                status: ${st.state==='up'?'up':'down'}\n                speed: ${st.state==='up'?st.speed+'Mbps (Duplex: full)':'n/a'}`;})].join('\n'));
  if(d.kind==='switch'){
   if(line==='diagnose switch physical-ports summary'||line==='get switch physical-ports summary'||line==='get switch interface'){
    return out(['   Portname  Status     Tpid  Flag  Speed/Duplex',...ports(d).map(p=>{const nm=cliName(d,p),st=portStat(b,d,p),dis=d.disabled.includes(p);return `   ${nm.padEnd(10)}${(dis?'down(adm)':st.state==='up'?'up':'down').padEnd(11)}8100  En    ${st.state==='up'&&!dis?`${st.speed}M/Full`:'Auto'}`;})].join('\n'));
   }
   if(line==='get switch vlan'){
    return out(['== [ VLAN Table ]',...Object.entries(extOf(d).vlans??{'1':'default'}).map(([v,nm])=>`vlan ${v}: description="${nm}"`)].join('\n'));
   }
   if(line==='diagnose switch physical-ports poe summary'||line==='get switch poe inline'||line==='diagnose switch poe status'){
    const cu=ports(d).filter(p=>p.startsWith('Cu')&&portStat(b,d,p).poe!==undefined);
    return out(['Port        Status          Power(W)  Max(W)  Class',...cu.map(p=>{const st=portStat(b,d,p),x=st.poe,off=(extOf(d).ifaces?.[p] as {poe?:{mode:string}}|undefined)?.poe?.mode==='never',on=x?.status==='delivering'&&!off&&!d.disabled.includes(p);
     return `${cliName(d,p).padEnd(12)}${(off?'Disabled':on?'Delivering Power':'Searching').padEnd(16)}${(on?x!.watts:0).toFixed(2).padEnd(10)}${String(x?.max??30).padEnd(8)}${on?String(x!.cls):'-'}`;})].join('\n'));
   }
   if(line==='diagnose switch mac-address list'||line==='diagnose switch-controller switch-info mac-table'){
    const macs=rt?rt.macTable(b,d.id):[];
    return out(['MAC                VLAN  Port        Flags',...macs.map(x=>`${fmtMac(x.mac).padEnd(19)}${String(x.vlan).padEnd(6)}${fosIfName(d,x.port).padEnd(12)}0x00010000`),`Total dynamic/static entries: ${macs.length}`].join('\n'));
   }
   if(line==='diagnose switch trunk list'){
    const tr=Object.entries(root.sections['switch trunk']?.edits??{});
    return out(tr.length?tr.map(([k,e])=>`Trunk ${k}: mode=${e.settings.mode?.[0]??'lacp-active'} members=${(e.settings.members??[]).join(' ')}`).join('\n'):'No switch trunks configured.');
   }
   if(line==='diagnose switch mclag info'||line==='diagnose switch stp instance list'){
    return out(line.includes('mclag')?'MCLAG: disabled (standalone FortiSwitch)':'MST Instance 0 (CIST): Priority '+(extOf(d).stp?.priority??32768));
   }
   if(line==='get switch lldp neighbors-summary'||line==='get switch lldp neighbors-detail'){
    const cbs=b.cables.filter(c=>c.a.device===d.id||c.b.device===d.id);
    const rows=cbs.flatMap(c=>{const me=c.a.device===d.id?c.a:c.b,pe=c.a.device===d.id?c.b:c.a,pd=b.devices.find(x=>x.id===pe.device);return pd&&portStat(b,d,me.port).state==='up'?[` ${cliName(d,me.port).padEnd(11)}${hostLabel(pd).padEnd(20)}${cliName(pd,pe.port).padEnd(16)}120`]:[];});
    return out(['Capability codes: R:Router, B:Bridge, T:Telephone, W:WLAN, O:Other',' Portname   Neighbor            Port-ID         TTL',...rows].join('\n'));
   }
   if(line==='get switch modules status'||line==='diagnose switch modules summary'){
    const fo=ports(d).filter(p=>p.startsWith('Fo'));
    return out(['Port        State     Type          Vendor       Temp(C)  Tx(dBm)  Rx(dBm)',...fo.map(p=>{const st=portStat(b,d,p),dm=st.dom;return `${cliName(d,p).padEnd(12)}${(dm?'Present':'Empty').padEnd(10)}${(dm?'10GBASE-SR':'N/A').padEnd(14)}${(dm?'FORTINET':'-').padEnd(13)}${(dm?dm.temp.toFixed(1):'-').padEnd(9)}${(dm?dm.tx.toFixed(2):'-').padEnd(9)}${dm?dm.rx.toFixed(2):'-'}`;})].join('\n'));
   }
  }
  {const lr=fortiLbShow(b,d,line,rt);if(lr!==undefined)return out(lr);}
  /* cli-vendors-3/4: the FortiOS names the app teaches (EQ_BY, intents verify, the ARP chip, the planner's Run button) answer from the engine */
  if(line==='get system arp'){const a=rt?.arp(b,d.id)??[];return out(['Address           Age(min)   Hardware Addr      Interface',...a.map(r=>`${r.ip.padEnd(17)} ${'0'.padEnd(10)} ${fmtMac(r.mac).padEnd(18)} ${fosIfName(d,r.iface)}`)].join('\n'));}
  if(line==='get router info ospf neighbor'){const ns=(rt?.ospfNeighbors(b,d.id)??[]) as {routerId:string;neighbor:string;iface:string;state:string;priority?:number;address?:string}[];if(!extOf(d).ospf)return out('');
   return out([`OSPF process 0, VRF default:`,'Neighbor ID     Pri   State           Dead Time   Address         Interface',...ns.map(x=>`${x.routerId.padEnd(15)} ${String(x.priority??1).padStart(3)}   ${(x.state.split('/')[0][0]+x.state.split('/')[0].slice(1).toLowerCase()+'/'+(x.state.split('/')[1]??'DR')).padEnd(15)} 00:00:3${x.routerId.length%10}    ${(x.address??x.neighbor).padEnd(15)} ${fosIfName(d,resolveIf(d,x.iface)??x.iface)}`)].join('\n'));}
  /* 6b: VERIFY.bgp / intents bgp / recover() — FortiOS's BGP summary, from the engine's sessions */
  if(line==='get router info bgp summary'){const bg=extOf(d).bgp;if(!bg)return out('');let rows:{peer:string;state:string;upDownS?:number;pfxRcd?:number;msgRcvd?:number;msgSent?:number}[]=[];try{rows=rt?bgpNeighbors(b,d.id) as typeof rows:[];}catch{rows=[];}
   const hms=(t=0)=>[Math.floor(t/3600),Math.floor(t/60)%60,t%60].map(x=>String(x).padStart(2,'0')).join(':');
   /* FortiOS's routing daemon (Zebra lineage) counts the distinct AS paths it holds, the empty one of its own networks included: not the neighbours (B1) */
   let asPaths=0;try{const t=(rt as unknown as {bgpTable?:(b:Board,id:string)=>{paths:{asPath:number[]}[]}[]})?.bgpTable?.(b,d.id)??[];asPaths=new Set(t.flatMap(r=>r.paths.map(p=>p.asPath.join(' ')))).size;}catch{asPaths=0;}
   return out([`VRF 0 BGP router identifier ${bg.routerId??'0.0.0.0'}, local AS number ${bg.asn}`,'BGP table version is 1',`${asPaths} BGP AS-PATH entries`,'0 BGP community entries','','Neighbor        V         AS MsgRcvd MsgSent   TblVer  InQ OutQ Up/Down  State/PfxRcd',...bg.neighbors.map(x=>{const r=rows.find(y=>y.peer===x.ip);const up=r?.state==='Established';return `${x.ip.padEnd(15)} 4 ${String(x.remoteAs).padStart(10)} ${String(r?.msgRcvd??0).padStart(7)} ${String(r?.msgSent??0).padStart(7)} ${String(up?1:0).padStart(8)} ${'0'.padStart(4)} ${'0'.padStart(4)} ${up?hms(r?.upDownS):'never   '} ${up?String(r?.pfxRcd??0).padStart(12):(r?.state??'Active').padStart(12)}`;}),'',`Total number of neighbors ${bg.neighbors.length}`].join('\n'));}
  if(line==='get system admin'){const us=[...new Set(['admin',...(extOf(d).users??[]).map(u=>u.name)])];return out(us.map(u=>`== [ ${u} ]\nname: ${u}`).join('\n'));} /* the factory `admin` account always exists */
  if(line==='get firewall vip'||line==='diagnose firewall vip list'){const f2=extOf(d).nat?.forwards??[];const lb2=(extOf(d).nat?.loadBalancers??[]).map(l=>`== [ ${l.name} ]\nname: ${l.name}   type: server-load-balance   extip: ${l.vip}   extintf: ${l.extIface?cliName(d,l.extIface):'any'}   server-type: ${l.port===443?'https':l.proto==='udp'?'udp':l.port===80?'http':'tcp'}   extport: ${l.port}   ldb-method: ${l.method}   monitor: ${l.monitor?.name?`"${l.monitor.name}"`:''}   realservers: ${l.servers.map((x,i)=>`${i+1}(${x.ip}:${x.port??l.port})`).join(' ')}`);return out([...lb2,...f2.map(f=>`== [ ${f.name??'vip'} ]
name: ${f.name??'vip'}   extip: ${f.outside&&isIp(f.outside)?f.outside:'0.0.0.0'}   mappedip: ${f.inside}   portforward: enable   protocol: ${f.proto}   extport: ${f.outsidePort}${f.outsidePortEnd?'-'+f.outsidePortEnd:''}   mappedport: ${f.insidePort??f.outsidePort}`)].join('\n')||'');}
  if(line==='diagnose vpn tunnel list')return out(V.fosTunnelList(b,d,rt));
  if(line==='get vpn ipsec tunnel summary'){const r=V.sas(b,d,rt);return out(r.map(s=>`'${s.name}' ${s.peer}:0  selectors(total,up): 1/${s.state==='up'?1:0}  rx(pkt,err): ${s.pktsDec}/0  tx(pkt,err): ${s.pktsEnc}/0`).join('\n'));}
  if(line==='diagnose vpn ike gateway list'){const r=V.sas(b,d,rt);return out(r.map(s=>`vd: root/0\nname: ${s.name}\nversion: ${s.cfg.ike.version}\ninterface: ${cliName(d,s.cfg.local)}\naddr: ${s.cfg.local.startsWith('ip:')?s.cfg.local.slice(3):extOf(d).ifaces?.[s.cfg.local]?.ip??''}:500 -> ${s.peer}:500\ncreated: ${s.upSince?Math.floor((Date.now()-s.upSince)/1000):0}s ago\n${s.state==='up'?`IKE SA: created 1/1  established 1/1\nIPsec SA: created 1/1  established 1/1`:`IKE SA: created 0/1  established 0/0 (${s.reason??'negotiating'})`}`).join('\n\n'));}
  if(line==='get system ha status'||line==='diagnose sys ha status')return out(V.fosHaStatus(b,d,rt));
  if(/^(diagnose sys session list|get system session list)$/.test(line)){const ss=sessionsOf(rt,d.id);return out(line.startsWith('get')?['PROTO   EXPIRE SOURCE           SOURCE-NAT       DESTINATION      DESTINATION-NAT',...ss.map(x=>`${({icmp:'1',tcp:'6',udp:'17'} as Record<string,string>)[x.proto]??x.proto}       ${'59'.padEnd(6)} ${`${x.src}:${x.sport??0}`.padEnd(16)} ${'-'.padEnd(16)} ${`${x.dst}:${x.dport??0}`.padEnd(16)} -`)].join('\n'):ss.map((x,i)=>`session info: proto=${({icmp:1,tcp:6,udp:17} as Record<string,number>)[x.proto]} proto_state=00 duration=${3+i} expire=57 timeout=0\norgin->sink: org pre->post, reply pre->post dev=${x.ingress}\nhook=pre dir=org act=noop ${x.src}:${x.sport??0}->${x.dst}:${x.dport??0}(0.0.0.0:0)`).join('\n\n')+`\ntotal session ${ss.length}`);}
  if(/^diagnose sniffer packet/.test(line)){const ss=sessionsOf(rt,d.id);const f=line.match(/'([^']*)'/)?.[1]??'';const rows=ss.filter(x=>!f||new RegExp(`\\b${x.proto}\\b`).test(f)||f.includes(x.dst)||f.includes(x.src));
   return out(['Using Original Sniffing Mode','interfaces=[any]',`filters=[${f}]`,...rows.flatMap((x,i)=>[`${(i*0.5).toFixed(6)} ${x.ingress} in ${x.src}${x.sport?'.'+x.sport:''} -> ${x.dst}${x.dport?'.'+x.dport:''}: ${x.proto==='icmp'?'icmp: echo request':x.proto+' '+(x.dport??'')}`,`${(i*0.5+0.0004).toFixed(6)} ${x.ingress} out ${x.dst}${x.dport?'.'+x.dport:''} -> ${x.src}${x.sport?'.'+x.sport:''}: ${x.proto==='icmp'?'icmp: echo reply':x.proto+' ack'}`]),'',`${rows.length*2} packets received by filter`,'0 packets dropped by kernel'].join('\n'));}
  let m:RegExpMatchArray|null;
  if((m=line.match(/^execute ping (\S+)$/))){if(!rt)return out('% network engine not loaded');const r=rt.ping(b,d.id,m[1],{count:5});const reps=((r as {replies?:Reply[]}).replies)??[];const good=reps.filter(x=>x.type==='echo-reply');
   return out([`PING ${m[1]} (${m[1]}): 56 data bytes`,...good.map((x,i)=>`64 bytes from ${m![1]}: icmp_seq=${i} ttl=${x.ttl??64} time=${(x.rtt??1).toFixed(1)} ms`),'',`--- ${m[1]} ping statistics ---`,`5 packets transmitted, ${good.length} packets received, ${(5-good.length)*20}% packet loss`,...(good.length?[`round-trip min/avg/max = ${Math.min(...good.map(x=>x.rtt??1)).toFixed(1)}/${(good.reduce((a,x)=>a+(x.rtt??1),0)/good.length).toFixed(1)}/${Math.max(...good.map(x=>x.rtt??1)).toFixed(1)} ms`]:[])].join('\n'),b,{events:r.events});}
  if((m=line.match(/^execute traceroute (\S+)$/))){if(!rt)return out('% network engine not loaded');const r=rt.traceroute(b,d.id,m[1]);return out([`traceroute to ${m[1]} (${m[1]}), 32 hops max, 3 probe packets per hop, 84 byte packets`,...hopsFrom(r.output,r.events,r).map((h,i)=>` ${i+1}  ${h?`${h}  0.${300+i*90} ms  0.${280+i*90} ms  0.${270+i*90} ms`:'*  *  *'}`)].join('\n'),b,{events:r.events});}
  if(line==='execute dhcp lease-list')return out((extOf(d).dhcpPools??[]).map(p=>`${fosIfName(d,poolIface(d,p.network,p.mask)??'')}\n  IP                MAC-Address          Hostname   VCI  Expiry\n`+b.devices.filter(x=>x.net?.lease&&p.network&&netOf(x.net.lease.ip,p.mask)===p.network).map(x=>`  ${x.net!.lease!.ip.padEnd(17)} ${fmtMac(macFor(x.id,'Cu1')).padEnd(20)} ${hostLabel(x).padEnd(10)}      ${new Date(Date.now()+86400000).toUTCString().slice(0,25)}`).join('\n')).join('\n'));
  /* v45 MOP restore points: config revisions in flash (`execute backup config flash <comment>`, `execute revision list config`, `execute restore config flash <revision-id>`) */
  {type Rev={id:number;comment:string;at:string;snap:string};const revs=((extOf(d) as {fosRevisions?:Rev[]}).fosRevisions??[]);
   if((m=line.match(/^execute backup config flash(?: (.+))?$/))){const id=(revs.at(-1)?.id??0)+1;const nr=[...revs,{id,comment:(m[1]??'').replace(/^"|"$/g,''),at:new Date().toISOString(),snap:snapDevice(d)}];return out('Config backed up to flash disk done.',patchDevice(b,d.id,{net:{...(d.net??{}),fosRevisions:nr} as never}));}
   if(line==='execute revision list config')return out(['Last Firmware Version: '+(runningImage(d)?.version??'v7.4.4'),'ID  TIME                       ADMIN            FIRMWARE VERSION        SIZE(KB) COMMENT',...revs.map(r=>`${String(r.id).padEnd(4)}${r.at.replace('T',' ').slice(0,19).padEnd(27)}admin            ${(runningImage(d)?.version??'v7.4.4').padEnd(24)}${String(Math.ceil(r.snap.length/1024)).padStart(8)} ${r.comment}`)].join('\n'));
   if((m=line.match(/^execute restore config flash (\S+)$/))){const r=revs.find(x=>String(x.id)===m![1])??revs.find(x=>x.comment===m![1]); /* real FortiOS takes the revision ID; the comment is accepted as a lab convenience */
    if(!r)return out(`Revision ${m[1]} not found.\nCommand fail. Return code -1\nTip: no backup was taken. Run the pre-check first: execute backup config flash ${m[1]}  (execute revision list config shows the IDs).`);return out('This operation will overwrite the current setting and could possibly reboot the system!\nDo you want to continue? (y/n)y\n\nGetting file config from flash...\nRestoring config...\nSystem is rebooting...',restoreDevice(b,d.id,r.snap));}}
  if(/^execute (backup|reboot|factoryreset)/.test(line))return out(line.includes('reboot')?'This operation will reboot the system !\nDo you want to continue? (y/n)y\n\nSystem is rebooting...':'Command completed.');
  if(line==='get system sensor'||line==='execute sensor list'||line==='diagnose hardware sysinfo sensor')return out(P.fosSensors(b,d));
  if(line==='diagnose hardware sysinfo memory'){const tot=(specFor(d)?.dramGB??8)*1048576,free=Math.round(tot*.62),buf=Math.round(tot*.06),cach=Math.round(tot*.18);return out([`MemTotal:       ${String(tot).padStart(10)} kB`,`MemFree:        ${String(free).padStart(10)} kB`,`MemAvailable:   ${String(free+cach).padStart(10)} kB`,`Buffers:        ${String(buf).padStart(10)} kB`,`Cached:         ${String(cach).padStart(10)} kB`,`Active:         ${String(tot-free).padStart(10)} kB`].join('\n'));}
  if(line==='diagnose sys session stat'){const ss=sessionsOf(rt,d.id).length;return out([`misc info:       session_count=${ss} setup_rate=${ss?1:0} exp_count=0 clash=0`,`                 memory_tension_drop=0 ephemeral=0/65536 removeable=0`,`delete=0, flush=0, dev_down=0/0`,`TCP sessions:`,`         ${ss} in ESTABLISHED state`].join('\n'));}
  {const nm2=line.match(/^diagnose hardware deviceinfo nic(?: (\S+))?$/);if(nm2){if(!nm2[1])return out(ports(d).map(p=>cliName(d,p)).join('\n'));const p=resolveIf(d,nm2[1]);if(!p)return out(`Invalid NIC name: ${nm2[1]}`);return out(P.fosNic(b,d,cliName(d,p),p));}}
  if(line==='diagnose sys logdisk usage'||line==='execute log display')return out(P.envSyslog(b,d).map((l,i)=>`${i+1}: date=${new Date().toISOString().slice(0,10)} logid="0100022${i}" type="event" subtype="system" level="critical" msg="${l.replace(/^%[^:]+: /,'')}"`).join('\n')||'0 logs found.');
  if(line==='get hardware status')return out([`Model name: FortiGate-${String(specFor(d)?.model??d.modelKey).replace(/^FortiGate[- ]?/,'')}`,'ASIC version: SOC4','ASIC SRAM: 64M','CPU: ARMv8',`Number of CPUs: 8`,`RAM: ${(specFor(d)?.dramGB??8)*1024} MB`,'Compact Flash: 15331 MB /dev/mmcblk0','Hard disk: not available','USB Flash: not available','Network Card chipset: FortiASIC NP6XLITE Adapter (rev.)'].join('\n'));
  {const sdr=fortiSdwanShow(b,d,line,rt);if(sdr!==undefined)return out(sdr);}
  if(line==='get system performance status'){const ss=sessionsOf(rt,d.id).length;const u=uptimeOf(d);const h=hwOf(d);return out([`CPU states: 0% user 1% system 0% nice 99% idle 0% iowait 0% irq 0% softirq`,...Array.from({length:4},(_,i)=>`CPU${i} states: 0% user ${i===0?2:0}% system 0% nice ${i===0?98:100}% idle 0% iowait 0% irq 0% softirq`),`Memory: ${(specFor(d)?.dramGB??8)*1048576}k total, ${Math.round((specFor(d)?.dramGB??8)*1048576*0.38)}k used (38.0%), ${Math.round((specFor(d)?.dramGB??8)*1048576*0.62)}k free (62.0%)`,`Average network usage: ${ss*12} / ${ss*9} kbps in 1 minute`,`Average sessions: ${ss} sessions in 1 minute`,`Average session setup rate: ${ss?1:0} sessions per second in last 1 minute`,`Virus caught: 0 total in 1 minute`,`IPS attacks blocked: 0 total in 1 minute`,`Uptime: ${u.days} days,  ${u.h} hours,  ${u.m} minutes`,`(lab) inlet ${h.temps.inlet}°C, CPU ${h.temps.cpu}°C`].join('\n'));}
  if(line==='get system license'||line==='get license status'||line==='diagnose autoupdate versions'||line==='get system fortiguard-service status')return out(showLicenseLines({...d}).join('\n'));
  if(line==='get system session status')return out(`The total number of IPv4 sessions for the current VDOM: ${sessionsOf(rt,d.id).length}`);
  if(line==='get system ntp')return out(`ntpsync             : ${(extOf(d).services?.ntp?.servers?.length??0)>0?'enable':'disable'}\nserver              : ${(extOf(d).services?.ntp?.servers??['ntp1.fortiguard.com']).join(', ')}`);
  if(line==='get system dns')return out(`primary             : ${extOf(d).nameServers?.[0]??'96.45.45.45'}\nsecondary           : ${extOf(d).nameServers?.[1]??'96.45.46.46'}`);
  {const hm=line.match(/^get hardware nic(?: (\S+))?$/);if(hm){if(!hm[1])return out(ports(d).map(p=>cliName(d,p)).join('\n'));const p=resolveIf(d,hm[1]);if(!p)return out(`Invalid NIC name: ${hm[1]}`);return out(P.fosNic(b,d,cliName(d,p),p));}}
  if(/^get router info routing-table (summary|ospf|bgp|static|connected)$/.test(line)){
   const rs=(rt?rt.routes(b,d.id):[]).filter(r=>r.code!=='L');
   if(line.endsWith('summary'))return out(`Routing table for VRF=0\n  connected: ${rs.filter(r=>r.code==='C').length}\n  static: ${rs.filter(r=>r.code.startsWith('S')).length}\n  ospf: ${rs.filter(r=>r.code.startsWith('O')).length}\n  bgp: ${rs.filter(r=>r.code==='B').length}\n  Totals: ${rs.length} routes`);
   const want=line.split(' ').pop()!;const flt=rs.filter(r=>want==='connected'?r.code==='C':want==='static'?r.code.startsWith('S'):want==='ospf'?r.code.startsWith('O'):r.code==='B');
   return out(flt.map(r=>`${r.code.padEnd(6)}${r.prefix}/${mask2len(r.mask)} ${r.nextHop?`via ${r.nextHop}`:'directly connected'}`).join('\n'));
  }
  if(line==='get router info isis neighbor'){const nb=rt?.isisNeighbors?.(b,d.id)??[];return out(['System Id           Interface   L  State        Holdtime SNPA',...nb.map(x=>`${x.systemId.padEnd(20)}${fosIfName(d,x.iface).padEnd(12)}${x.level.padEnd(3)}${x.state.padEnd(13)}${String(x.holdTime).padEnd(9)}${x.snpa}`)].join('\n'));}
  if(line==='get router info bfd neighbor'){const bs=rt?.bfdNeighbors?.(b,d.id)??[];return out(['OurAddress      NeighAddress    State       Interface       LDesc/RDesc',...bs.map(x=>`${'local'.padEnd(16)}${x.neighborIp.padEnd(16)}${x.state.toUpperCase().padEnd(12)}${fosIfName(d,x.iface).padEnd(16)}1/1`)].join('\n'));}
  if(line==='get router info ospf interface'||line==='get router info ospf database')return out(extOf(d).ospf?`OSPF Router with ID (${extOf(d).ospf!.routerId??'0.0.0.0'}) (Process ID ${extOf(d).ospf!.pid})`:'OSPF not enabled.');
  if(line==='get vpn ike gateway')return runFortios(b,d,session,'diagnose vpn ike gateway list',rt);
  if(line==='get firewall policy'){const pols=Object.entries(root.sections['firewall policy']?.edits??{});return out(pols.map(([id,e])=>`== [ ${id} ]\nid: ${id}   name: ${e.settings.name?.[0]??''}   srcintf: ${(e.settings.srcintf??[]).join(' ')}   dstintf: ${(e.settings.dstintf??[]).join(' ')}   action: ${e.settings.action?.[0]??'deny'}`).join('\n')||'(no policies)');}
  if(/^diagnose sys top/.test(line))return out(`Run Time:  ${uptimeOf(d).days} days, ${uptimeOf(d).h} hours and ${uptimeOf(d).m} minutes\n0U, 0N, 1S, 99I, 0WA, 0HI, 0SI, 0ST; 8192T, 5120F\n         ipsengine      214      S       0.4     3.2\n            httpsd      188      S       0.1     1.8\n            zebos_l     164      S       0.1     1.1`);
  if(line==='diagnose ip arp list'){const a=rt?.arp(b,d.id)??[];return out(a.map(r=>`index=3 ifname=${fosIfName(d,r.iface)} ${r.ip} ${fmtMac(r.mac)} state=00000002 use=4 confirm=4 update=4 ref=1`).join('\n'));}
  if(line==='diagnose ip route list'){const rs=(rt?rt.routes(b,d.id):[]).filter(r=>r.code!=='L');return out(rs.map(r=>`tab=254 vf=0 scope=0 type=1 proto=${r.code==='C'?2:11} prio=1 0.0.0.0/0.0.0.0/0->${r.prefix}/${mask2len(r.mask)} pref=0.0.0.0 gwy=${r.nextHop??'0.0.0.0'} dev=${fosIfName(d,r.iface??'')}`).join('\n'));}
  if(line==='diagnose netlink interface list')return out(ports(d).map((p,i)=>`if=${cliName(d,p)} family=00 type=1 index=${i+3} mtu=${extOf(d).ifaces?.[p]?.mtu??1500} link=0 master=0`).join('\n'));
  if(/^diagnose firewall iprope list/.test(line)){const pols=Object.entries(root.sections['firewall policy']?.edits??{});return out(pols.map(([id,e])=>`policy index=${id} uuid_idx=${100+Number(id||0)} action=${e.settings.action?.[0]??'deny'}`).join('\n')||'0 iprope policies');}
  /* v49: `diagnose debug flow` — filter / show function-name / trace start N, then `diagnose debug enable` prints the packet's path (route lookup + the policy that allows or denies it) */
  {const dbg=((s as {fosDbg?:{addr?:string;port?:number;proto?:number;trace?:number;fn?:boolean}}).fosDbg??={});let mm:RegExpMatchArray|null;
   if((mm=line.match(/^diagnose debug flow filter (addr|daddr|saddr) (\d+\.\d+\.\d+\.\d+)$/))){dbg.addr=mm[2];return out('');}
   if((mm=line.match(/^diagnose debug flow filter (port|dport) (\d+)$/))){dbg.port=+mm[2];return out('');}
   if((mm=line.match(/^diagnose debug flow filter proto (\d+)$/))){dbg.proto=+mm[2];return out('');}
   if(line==='diagnose debug flow filter clear'||line==='diagnose debug reset'){(s as {fosDbg?:unknown}).fosDbg={};return out('');}
   if(/^diagnose debug flow show (function-name|iprope) (enable|disable)$/.test(line)){dbg.fn=line.endsWith('enable');return out(`show ${line.split(' ')[4]} ${line.endsWith('enable')?'enabled':'disabled'}`);}
   if((mm=line.match(/^diagnose debug flow trace start (\d+)$/))){dbg.trace=+mm[1];return out('');}
   if(line==='diagnose debug flow trace stop'){dbg.trace=0;return out('');}
   if(line==='diagnose debug console timestamp enable')return out('');
   if(line==='diagnose debug disable')return out('');
   if(line==='diagnose debug enable'){if(!dbg.trace)return out('');if(!dbg.addr)return out('(no flow filter — set one first: diagnose debug flow filter addr <ip>)');return out(flowTrace(b,d,rt,dbg.addr,dbg.proto??(dbg.port?6:1),dbg.port));}}
  if(/^(exit|quit)$/.test(line))return out('');
  if(/^(enable|configure|conf t|show running|show ip|interface |hostname )/.test(line))return err(t[0]==='show'?t[1]:t[0]);
  return err(t[0]);
 }
 // inside config
 const ctx=fosCtx(root,path);const keys=specOf(path)??[];
 if(t[0]==='end'){const last=path[path.length-1];s.fos=last.edit===''||last.edit===undefined?path.slice(0,-1):path.slice(0,-1);if(!s.fos.length)delete (s as {fosPre?:unknown}).fosPre;return save(root);}
 if(t[0]==='next'){if(!path[path.length-1]?.edit)return err('next');s.fos=path.slice(0,-1).concat([{sec:path[path.length-1].sec}]);return save(root);}
 if(t[0]==='abort'){const pre=(s as {fosPre?:FosNode}).fosPre;delete (s as {fosPre?:unknown}).fosPre;s.fos=[];return out('',pre?patchDevice(b,d.id,{net:stageFos(pre)}):b);}
 if(line==='show'||line==='get'){const last=path[path.length-1];const sub:FosNode=last.edit?{settings:{},sections:{[last.sec]:{settings:{},edits:{[last.edit]:ctx.node},order:[last.edit]}}}:{settings:{},sections:{[last.sec]:ctx.sec??secNew()}};return out(renderFos(sub,'',FOS).trimEnd());}
 if(t[0]==='edit'){if(path[path.length-1].edit!==undefined)return err('edit');if(path.length===1&&!FOS[path[0].sec]?.table)return err('edit');const top=path[0].sec;const nm=t[1];if(!nm)return out('command parse error before \'edit\'\nCommand fail. Return code -61');
  if(top==='system interface'&&path.length===1&&!resolveIf(d,nm)&&!root.sections[top]?.edits[nm]){/* new VLAN interface */}
  if(!(FOS[top]?.table||path.length>1))return err('edit');
  if(top==='router bgp'&&path[path.length-1].sec==='neighbor'&&!isIp(nm))return out(`value parse error before '${nm}'\nCommand fail. Return code -651`);
  const sec=ctx.sec!;
  const isAutoNum=nm==='0'&&(top==='router static'||top==='firewall policy'||top==='system dhcp server'||(top==='router ospf'&&path[path.length-1].sec==='network')||(top==='router bgp'&&path[path.length-1].sec==='network'));
  const effNm=isAutoNum?String(Math.max(0,...Object.keys(sec.edits).map(Number).filter(Number.isFinite))+1):nm;
  if(!sec.edits[effNm]){sec.edits[effNm]=nodeNew();sec.order.push(effNm);}s.fos=path.slice(0,-1).concat([{sec:path[path.length-1].sec,edit:effNm}]);
  return out(top==='system interface'&&!resolveIf(d,effNm)&&Object.keys(sec.edits[effNm].settings).length===0?`new entry '${effNm}' added`:'',patchDevice(b,d.id,{net:stageFos(root)}));}
 const fosIpOf=(a?:string[])=>!a?.length?undefined:a.length>=2?a[0]:parseCidr(a[0])?.ip;
 const fosPfxPair=(a?:string[]):[string,string]=>!a?.length?['','']:a.length>=2?[a[0],a[1]]:(()=>{const c=parseCidr(a[0]);return c?[c.ip,c.mask]:['',''];})();
 const syncFosIfOspfIp=(oldIp:string|undefined,newIp:string|undefined)=>{
  if(path[0].sec!=='system interface'||!oldIp||oldIp===newIp)return;
  const oNets=root.sections['router ospf']?.edits['']?.sections?.network;if(!oNets)return;
  for(const [ek,en] of Object.entries(oNets.edits)){
   const [pIp,pMk]=fosPfxPair(en.settings.prefix);
   if(pIp===oldIp&&(pMk||'255.255.255.255')==='255.255.255.255'){
    if(newIp)en.settings.prefix=[newIp,'255.255.255.255'];
    else{delete oNets.edits[ek];oNets.order=oNets.order.filter(x=>x!==ek);}
   }
  }
 };
 if(t[0]==='purge'){if(path[path.length-1].edit!==undefined||!ctx.sec)return err('purge');ctx.sec.edits={};ctx.sec.order=[];return save(root);}
 if(t[0]==='delete'){if(path[path.length-1].edit!==undefined||!ctx.sec)return err('delete');if(path[0].sec==='system interface')syncFosIfOspfIp(fosIpOf(ctx.sec.edits[t[1]]?.settings.ip),undefined);delete ctx.sec.edits[t[1]];ctx.sec.order=ctx.sec.order.filter(x=>x!==t[1]);return save(root);}
 if(t[0]==='config'){const sub=t.slice(1).join(' ');const top=FOS[path[0].sec];
  if(path.length===2&&path[1].edit!==undefined&&top?.subs2?.[path[1].sec]?.[sub]){s.fos=[...path,{sec:sub}];fosCtx(root,s.fos);return out('');} /* e.g. health-check "HQ" → config sla */
  if(!top?.subs?.[sub]||path.length>1||path[0].edit===undefined)return err(t[1]);s.fos=[...path,{sec:sub}];fosCtx(root,s.fos);return out('');}
 if(t[0]==='set'||t[0]==='unset'){const k=t[1];if(!k||!keys.includes(k))return err(k??'set');const target=path[path.length-1].edit===undefined&&ctx.sec?ctx.sec.settings:ctx.node.settings;
  if(t[0]==='unset'){if(k==='ip')syncFosIfOspfIp(fosIpOf(target.ip),undefined);delete target[k];return out('',patchDevice(b,d.id,{net:stageFos(root)}));} /* keep the tree like set does: end/next rebuild from the device, so an unset that only touched the local copy was lost */
  const v=t.slice(2);if(!v.length)return err(k);
  const bad=validateFos(d,path,k,v,root);if(bad)return out(bad);
  if(k==='ip')syncFosIfOspfIp(fosIpOf(target.ip),fosIpOf(v));
  target[k]=v;return out('',patchDevice(b,d.id,{net:stageFos(root)}));}
 return err(t[0]);
}
function validateFos(d:Device,path:{sec:string;edit?:string}[],k:string,v:string[],root:FosNode):string{
 const top=path[0].sec;const ifaceNames=()=>[...ports(d).map(p=>cliName(d,p)),...Object.keys(root.sections['system interface']?.edits??{}),...Object.keys(root.sections['system zone']?.edits??{}),...Object.keys(root.sections['vpn ipsec phase1-interface']?.edits??{}),'any',...(top==='system sdwan'||k==='srcintf'||k==='dstintf'?['virtual-wan-link']:[])];
 const sd=root.sections['system sdwan']?.edits['']?.sections??{};const bad651=(x:string)=>`value parse error before '${x}'\nCommand fail. Return code -651`;const nf=(x:string)=>`entry not found in datasource\nvalue parse error before '${x}'\nCommand fail. Return code -3`;
 if(top==='system console'&&k==='output'&&!['more','standard'].includes(v[0]))return bad651(v[0]);
 if(top==='firewall vip'){const sub=path[1]?.sec;
  if(k==='type'&&!['static-nat','load-balance','server-load-balance','dns-translation','fqdn','access-proxy'].includes(v[0]))return bad651(v[0]);
  if(k==='server-type'&&!['http','https','tcp','udp','ip','ssl','imaps','pop3s','smtps'].includes(v[0]))return bad651(v[0]);
  if(k==='ldb-method'&&!['static','round-robin','weighted','least-session','least-rtt','first-alive','http-host'].includes(v[0]))return bad651(v[0]);
  if(k==='monitor'){const ms=Object.keys(root.sections['firewall ldb-monitor']?.edits??{});const b0=v.find(x=>!ms.includes(x));if(b0)return nf(b0);}
  if(k==='ip'&&sub==='realservers'&&!isIp(v[0]))return bad651(v[0]);
  if(k==='status'&&sub==='realservers'){if(!['active','standby','disable'].includes(v[0]))return bad651(v[0]);return '';}
  if((k==='port'||k==='weight'||k==='max-connections')&&!/^\d+$/.test(v[0]))return bad651(v[0]);
  if(k==='extip'&&!isIp(v[0].split('-')[0]))return bad651(v[0]);}
 if(top==='firewall ldb-monitor'){if(k==='type'&&!['ping','tcp','http','https','dns'].includes(v[0]))return bad651(v[0]);if((k==='port'||k==='interval'||k==='timeout'||k==='retry')&&!/^\d+$/.test(v[0]))return bad651(v[0]);}
 if(top==='system sdwan'){const sub=path[1]?.sec,sub2=path[2]?.sec;
  if(k==='members'||k==='priority-members'){const ids=Object.keys(sd.members?.edits??{});const b0=v.find(x=>!ids.includes(x));if(b0)return nf(b0);}
  if(k==='mode'&&sub==='service'&&!['manual','priority','sla','load-balance'].includes(v[0]))return bad651(v[0]);
  if(k==='protocol'&&sub==='health-check'&&!['ping','http','dns','tcp-echo','udp-echo','twamp','tcp-connect'].includes(v[0]))return bad651(v[0]);
  if(k==='protocol'&&sub==='service'&&!(+v[0]>=0&&+v[0]<=255))return bad651(v[0]);
  if(k==='health-check'&&!Object.keys(sd['health-check']?.edits??{}).includes(v[0]))return nf(v[0]);
  if((k==='dst'||k==='src')&&sub==='service'){const names=['all',...Object.keys(root.sections['firewall address']?.edits??{})];const b1=v.find(x=>!names.includes(x));if(b1)return nf(b1);}
  if(k==='link-cost-factor'&&!['latency','jitter','packet-loss','inbandwidth','outbandwidth','bibandwidth','custom-profile-1'].includes(v[0]))return bad651(v[0]);
  if(['latency-threshold','jitter-threshold','packetloss-threshold','cost','priority','interval','failtime','recoverytime','start-port','end-port','id','weight'].includes(k)&&!/^\d+$/.test(v[0]))return bad651(v[0]);
  if((k==='tos'||k==='tos-mask')&&!/^0x[0-9a-f]{1,2}$/i.test(v[0]))return bad651(v[0]);
  if(k==='id'&&sub2==='sla'&&sub==='service'){const hc=path[2]?.edit;const ids=Object.keys(sd['health-check']?.edits[hc??'']?.sections.sla?.edits??{});if(!ids.includes(v[0]))return nf(v[0]);}
  if(k==='status'&&!['enable','disable'].includes(v[0]))return bad651(v[0]);}
 if(k==='sdwan-zone'&&!['virtual-wan-link',...Object.keys(sd.zone?.edits??{})].includes(v[0]))return nf(v[0]);
 const ipMask=(x:string[])=>x.length>=2?isIp(x[0])&&isMask(x[1]):Boolean(parseCidr(x[0]??''));
 if((k==='ip'&&top==='system interface')||k==='subnet'||(k==='dst'&&top==='router static'))if(!ipMask(v))return `invalid ip address ${v.join(' ')}\nvalue parse error before '${v[0]}'\nCommand fail. Return code -651`;
 if(['gateway','default-gateway','dns-server1','dns-server2','start-ip','end-ip','server','primary','secondary','netmask'].includes(k)&&!(k==='netmask'?isMask(v[0]):isIp(v[0])||(k==='server'&&/^[\w.-]+$/.test(v[0]))))return `value parse error before '${v[0]}'\nCommand fail. Return code -651`;
 if(['srcintf','dstintf','device'].includes(k)||(k==='interface'&&top!=='system interface')){const names=ifaceNames();const badIf=v.find(x=>!names.includes(x));if(badIf)return `entry not found in datasource\nvalue parse error before '${badIf}'\nCommand fail. Return code -3`;}
 if(top==='system interface'&&k==='interface'&&!resolveIf(d,v[0])&&!(d.kind==='switch'&&v[0]==='internal'))return `entry not found in datasource\nvalue parse error before '${v[0]}'\nCommand fail. Return code -3`;
 if(top==='firewall address'&&k==='type'&&!['ipmask','iprange','fqdn','geography','wildcard'].includes(v[0]))return `value parse error before '${v[0]}'\nCommand fail. Return code -651`;
 if(top==='firewall ippool'&&k==='type'&&!['overload','one-to-one','fixed-port-range','port-block-allocation'].includes(v[0]))return `value parse error before '${v[0]}'\nCommand fail. Return code -651`;
 if(top==='firewall ippool'&&['startip','endip'].includes(k)&&!isIp(v[0]))return `value parse error before '${v[0]}'\nCommand fail. Return code -651`;
 if(top==='firewall service custom'&&/portrange$/.test(k)&&v.some(x=>!/^\d+(-\d+)?(:\d+(-\d+)?)?$/.test(x)))return `value parse error before '${v.find(x=>!/^\d+(-\d+)?(:\d+(-\d+)?)?$/.test(x))}'\nCommand fail. Return code -651`;
 if(k==='member'&&(top==='firewall addrgrp'||top==='firewall service group')){const pool=top==='firewall addrgrp'?['all',...Object.keys(root.sections['firewall address']?.edits??{}),...Object.keys(root.sections['firewall addrgrp']?.edits??{})]:[...Object.keys(root.sections['firewall service custom']?.edits??{}),...Object.keys(root.sections['firewall service group']?.edits??{})];const bm=v.find(x=>!pool.includes(x)&&!(top==='firewall service group'&&knownService(x))||x===path[0+1-1]?.edit);if(bm)return `entry not found in datasource\nvalue parse error before '${bm}'\nCommand fail. Return code -3`;}
 if(k==='poolname'){const bp=v.find(x=>!root.sections['firewall ippool']?.edits[x]);if(bp)return `entry not found in datasource\nvalue parse error before '${bp}'\nCommand fail. Return code -3`;}
 if(['srcaddr','dstaddr'].includes(k)){const names=['all',...Object.keys(root.sections['firewall address']?.edits??{}),...Object.keys(root.sections['firewall addrgrp']?.edits??{}),...Object.keys(root.sections['firewall vip']?.edits??{})];const badA=v.find(x=>!names.includes(x));if(badA)return `entry not found in datasource\nvalue parse error before '${badA}'\nCommand fail. Return code -3`;}
 if(k==='service'){const badS=v.find(x=>!knownService(x)&&!root.sections['firewall service custom']?.edits[x]&&!root.sections['firewall service group']?.edits[x]);if(badS)return `entry not found in datasource\nvalue parse error before '${badS}'\nCommand fail. Return code -3`;}
 if(top==='router bgp'&&(k==='as'||k==='remote-as')&&!(/^\d+$/.test(v[0])&&+v[0]>=1&&+v[0]<=4294967295))return bad651(v[0]);
 if(top==='router bgp'&&k==='ebgp-multipath'&&!['enable','disable'].includes(v[0]))return bad651(v[0]);
 if((k==='router-id'||(k==='area'&&top==='router ospf'))&&!isIp(v[0]))return `value parse error before '${v[0]}'\nCommand fail. Return code -651`;
 if(k==='prefix'&&!ipMask(v))return `invalid ip address ${v.join(' ')}\nvalue parse error before '${v[0]}'\nCommand fail. Return code -651`;
 if(k==='vlan'&&top==='switch lldp-profile'&&!(+v[0]>=1&&+v[0]<=4094))return `value parse error before '${v[0]}'\nCommand fail. Return code -651`;
 if(top==='system admin'&&/^trusthost\d+$/.test(k)&&!(v.length===2?isIp(v[0])&&isMask(v[1]):v.length===1&&parseCidr(v[0])))return `invalid ip address ${v.join(' ')}\nvalue parse error before '${v[0]}'\nCommand fail. Return code -651`; /* <ip> <mask> or <ip>/<len>; a bare address or a non-contiguous mask is refused, as on FortiOS */
 if(top==='switch stp instance'&&k==='priority'&&!(/^\d+$/.test(v[0])&&+v[0]<=61440&&+v[0]%4096===0))return bad651(v[0]); /* 0-61440 in steps of 4096, as on the switch */
 if(top==='switch stp instance'&&path[0].edit&&!/^(\d|1[0-5])$/.test(path[0].edit))return `entry not found in datasource\nCommand fail. Return code -3`;
 if(k==='mode'&&top==='switch trunk'&&!['static','lacp-active','lacp-passive','fortinet-trunk'].includes(v[0]))return `value parse error before '${v[0]}'\nCommand fail. Return code -651`;
 if(k==='members'&&top==='switch trunk'){const badM=v.find(x=>!resolveIf(d,x));if(badM)return `entry not found in datasource\nvalue parse error before '${badM}'\nCommand fail. Return code -3`;}
 if(k==='speed'&&!/^(auto|10half|10full|100half|100full|1000full|1000auto|2500auto|10000full|10000auto|25000full|40000full|100000full)$/.test(v[0]))return `value parse error before '${v[0]}'\nCommand fail. Return code -651`;
 if(k==='mtu'&&!(+v[0]>=68&&+v[0]<=9216))return `value parse error before '${v[0]}'\nCommand fail. Return code -651`;
 if(k==='action'&&!(top==='ips sensor'?['pass','block','reset','default','monitor']:['accept','deny','ipsec']).includes(v[0]))return `value parse error before '${v[0]}'\nCommand fail. Return code -651`;
 if(k==='allowaccess'){const bad=v.find(x=>!['ping','https','ssh','http','telnet','snmp','fgfm','radius-acct','probe-response','fabric','ftm'].includes(x));if(bad)return `value parse error before '${bad}'\nCommand fail. Return code -651`;}
 if(k==='status'&&(top==='system interface'||top==='switch physical-port')){if(!['up','down'].includes(v[0]))return `value parse error before '${v[0]}'\nCommand fail. Return code -651`;}
 else if(['nat','status','ntpsync','intrazone'].includes(k)&&!['enable','disable','allow','deny'].includes(v[0]))return `value parse error before '${v[0]}'\nCommand fail. Return code -651`;
 if((k==='native-vlan'||k==='vlanid')&&!(+v[0]>=1&&+v[0]<=4094))return `value parse error before '${v[0]}'\nCommand fail. Return code -651`;
 if((k==='allowed-vlans'||k==='untagged-vlans')&&v.some(x=>!/^\d+(-\d+)?$/.test(x)))return `value parse error before '${v.find(x=>!/^\d+(-\d+)?$/.test(x))}'\nCommand fail. Return code -651`;
 if((top==='switch interface'||top==='switch physical-port')&&path[0].edit&&!resolveIf(d,path[0].edit))return `entry not found in datasource\nCommand fail. Return code -3`;
 if(top==='switch physical-port'&&k==='status'&&!['up','down'].includes(v[0]))return bad651(v[0]);
 if(k==='vlanid'&&!(+v[0]>=1&&+v[0]<=4094))return `value parse error before '${v[0]}'\nCommand fail. Return code -651`;
 return '';
}
const fosIfName=(d:Device,key:string)=>{const [p,s]=key.split('.');const vlan=s?Object.entries((((d.net??{}) as {fos?:FosNode}).fos?.sections['system interface']?.edits)??{}).find(([,n])=>n.settings.vlanid?.[0]===s&&resolveIf(d,n.settings.interface?.[0]??'')===p)?.[0]:undefined;return vlan??(ports(d).includes(p)?cliName(d,p):key);};
const poolIface=(d:Device,net:string,mask:string)=>ifNets(extOf(d)).find(x=>netOf(x.ip,mask)===net)?.key;
/** FortiOS object tree → NetConfig (interfaces, VLAN sub-interfaces, routes, DHCP, admins, services, policies). */
/** `diagnose debug flow` trace for traffic to `dst`: ingress (first inside interface), route lookup, then the first matching policy */
function flowTrace(b:Board,d:Device,rt:NetRuntime|undefined,dst:string,proto:number,port?:number):string{const m=(extOf(d) as {fwModel?:ZoneModel}).fwModel;const n=extOf(d);const nets=ifNets(n);
 const inIf=nets.find(x=>!(n.routes??[]).some(r=>r.mask==='0.0.0.0'&&netOf(r.nextHop,x.mask)===netOf(x.ip,x.mask)))??nets[0];const src=inIf?n2ip(ip2n(netOf(inIf.ip,inIf.mask))+10):'10.0.0.10';
 const rs0=rt?rt.routes(b,d.id):[];const rs=rs0.length?rs0:[...nets.map(x=>({prefix:netOf(x.ip,x.mask),mask:x.mask,nextHop:'0.0.0.0',iface:x.key})),...(n.routes??[]).map(r=>({...r,iface:r.iface??nets.find(x=>netOf(r.nextHop,x.mask)===netOf(x.ip,x.mask))?.key}))] as {prefix:string;mask:string;nextHop:string;iface?:string}[]; /* no runtime: the configured routes */const route=rs.filter(r=>netOf(dst,r.mask)===r.prefix).sort((a,z)=>mask2len(z.mask)-mask2len(a.mask))[0];const outKey=route?.iface;const nm=(k?:string)=>k?fosIfName(d,k):'?';
 const inZ=m?Object.entries(m.zones).find(([,z])=>inIf&&z.members.includes(inIf.key))?.[0]:undefined;const outZ=m&&outKey?Object.entries(m.zones).find(([,z])=>z.members.includes(outKey))?.[0]:undefined;
 const inA=(a:string)=>{if(/^(all|any)$/i.test(a))return true;const c=parseCidr(m?.addresses[a]??a);return c?netOf(dst,c.mask)===netOf(c.ip,c.mask):false;};const svcOk=(sv:string)=>svcOf(sv).some(x=>x.proto==='ip'||(proto===1?x.proto==='icmp':x.proto===(proto===17?'udp':'tcp')&&(!port||!x.dport||x.dport===port)));
 const idx=(m?.policies??[]).findIndex(p=>!p.disabled&&(p.from.some(z=>z==='any'||z===inZ||z===nm(inIf?.key)))&&(p.to.some(z=>z==='any'||z===outZ||z===nm(outKey)))&&p.dst.some(inA)&&p.svc.some(svcOk));const pol=idx>=0?m!.policies[idx]:undefined;
 const id=`id=65308 trace_id=1`;const pr=proto===1?`proto=1, ${src}:1->${dst}:2048`:`proto=${proto}, ${src}:51234->${dst}:${port??0}`;
 return [`${id} func=print_pkt_detail line=5939 msg="vd-root:0 received a packet(${pr}) tun_id=0.0.0.0 from ${nm(inIf?.key)}.${proto===1?' type=8, code=0, id=1, seq=1.':' flag [S], seq 1, ack 0, win 64240'}"`,`${id} func=init_ip_session_common line=6120 msg="allocate a new session-000a1b2c"`,
  route?`${id} func=vf_ip_route_input_common line=2611 msg="find a route: flag=04000000 gw-${route.nextHop&&route.nextHop!=='0.0.0.0'?route.nextHop:dst} via ${nm(outKey)}"`:`${id} func=vf_ip_route_input_common line=2611 msg="reverse path check fail, drop"`,
  ...(route?[pol?(pol.action==='allow'?`${id} func=fw_forward_handler line=980 msg="Allowed by Policy-${pol.name}:${pol.nat?' SNAT':''}"`:`${id} func=fw_forward_handler line=880 msg="Denied by forward policy check (policy ${pol.name})"`):`${id} func=fw_forward_handler line=880 msg="Denied by forward policy check (policy 0)"`]:[])].join('\n');}
/** the CIDR blocks that exactly cover start-end */
function rangeCidrs(a:string,z:string):string[]{let lo=ip2n(a),hi=ip2n(z);if(hi<lo)[lo,hi]=[hi,lo];const L:string[]=[];while(lo<=hi&&L.length<64){let len=32;while(len>0){const size=2**(33-len);if(lo%size!==0||lo+size-1>hi)break;len--;}L.push(`${n2ip(lo)}/${len}`);lo+=2**(32-len);}return L;}
export function compileFortios(d:Device,root:FosNode):NetExt&{fosHostname?:string}{
 const n=cloneNet(d) as NetExt&{fos?:FosNode;fosHostname?:string};n.fos=root;n.saved=true;n.startup='(FortiOS saves configuration automatically)';
 const S=(sec:string)=>root.sections[sec];const G=(sec:string)=>root.sections[sec]?.edits['']?.settings??root.sections[sec]?.settings;
 n.fosHostname=G('system global')?.hostname?.[0];
 const tunIp:Record<string,{ip:string;mask:string;remote?:string}>={};
 const ifs=S('system interface')?.edits??{};const keyOf:Record<string,string>={};const mgmt:Record<string,string[]>={};const disabled=new Set<string>();
 delete n.loopbacks;
 const prevSvis=d.kind==='switch'?n.svis:undefined;if(d.kind==='switch')delete n.svis;
 for(const p of ports(d)){const c=n.ifaces?.[p];if(c){delete c.ip;delete c.mask;delete c.sub;delete c.description;}}
 for(const [nm,node] of Object.entries(ifs)){const st=node.settings;let key:string|undefined;
  if(st.vlanid&&st.interface&&st.interface[0]==='internal'&&d.kind==='switch'){const vid=st.vlanid[0];const ip=st.ip?(st.ip.length>=2?{ip:st.ip[0],mask:st.ip[1]}:parseCidr(st.ip[0])!):undefined;const oldSv=prevSvis?.[vid] as (NonNullable<typeof prevSvis>[string]&{glbp?:unknown;ospfArea?:unknown})|undefined;n.svis??={};n.svis[vid]={...(oldSv?.standby?{standby:oldSv.standby}:{}),...(oldSv?.glbp?{glbp:oldSv.glbp}:{}),...(oldSv?.ospfArea!==undefined?{ospfArea:oldSv.ospfArea}:{}),...(ip?{ip:ip.ip,mask:ip.mask}:{})};if(st.status?.[0]==='down')n.svis[vid].shutdown=true;n.vlans??={};n.vlans[vid]??=`VLAN${vid}`;key=`Vlan${vid}`;keyOf[nm]=key;mgmt[key]=st.allowaccess??[];continue;}
  if(st.vlanid&&st.interface){const parent=resolveIf(d,st.interface[0]);if(!parent)continue;const vid=st.vlanid[0];key=`${parent}.${vid}`;n.ifaces??={};const c=n.ifaces[parent]??={};c.sub??={};const ip=st.ip?(st.ip.length>=2?{ip:st.ip[0],mask:st.ip[1]}:(()=>{const x=parseCidr(st.ip[0])!;return {ip:x.ip,mask:x.mask};})()):undefined;c.sub[vid]={vlan:Number(vid),ip:ip?.ip??'',mask:ip?.mask??''};}
  else if(st.type?.[0]==='loopback'){const x=st.ip?(st.ip.length>=2?{ip:st.ip[0],mask:st.ip[1]}:parseCidr(st.ip[0])):undefined;if(x||st.description?.[0]||st.status?.[0]==='down'){(n.loopbacks??={})[nm.replace(/^loopback/i,'')||'0']={ip:x?.ip??'',mask:x?.mask??'',...(st.description?.[0]?{description:st.description[0]}:{}),...(st.status?.[0]==='down'?{shutdown:true}:{})};}continue;}
  else if(S('vpn ipsec phase1-interface')?.edits[nm]){if(st.ip){const x=st.ip.length>=2?{ip:st.ip[0],mask:st.ip[1]}:parseCidr(st.ip[0])!;tunIp[nm]={ip:x.ip,mask:st.ip.length>=2?st.ip[1]:x.mask,remote:st['remote-ip']?.[0]};}keyOf[nm]=`tun:${nm}`;mgmt[`tun:${nm}`]=st.allowaccess??[];continue;}
  else{const p=(d.kind==='switch'&&nm==='internal'&&!st.vlanid&&ports(d).includes('Mgmt0'))?'Mgmt0':resolveIf(d,nm);if(!p)continue;key=p;n.ifaces??={};const c=n.ifaces[p]??={};if(st.ip){const x=st.ip.length>=2?{ip:st.ip[0],mask:st.ip[1]}:parseCidr(st.ip[0])!;c.ip=x.ip;c.mask=x.mask;}if(st.description?.[0]||st.alias?.[0])c.description=(st.description?.[0]??st.alias?.[0])!;applyFosPhys(c,st);if(st.status?.[0]==='down')disabled.add(p);else if(st.status?.[0]==='up')disabled.delete(p);}
  keyOf[nm]=key;mgmt[key]=(st.allowaccess??[]);}
 (n as {__dis?:string[]}).__dis=[...disabled];
 if(d.kind==='switch'){const vl=S('switch vlan')?.edits??{};n.vlans??={};for(const [id,e] of Object.entries(vl))n.vlans[id]=e.settings.description?.[0]??`VLAN${id}`;
  const pp:Record<string,{mode:'access';vlan:number}|{mode:'trunk';allowed:number[]}>={...(d.portProfiles??{})};const expand=(v:string[])=>v.flatMap(x=>{const [a,z]=x.split('-').map(Number);return Array.from({length:(z??a)-a+1},(_,i)=>a+i);});
  for(const [pn,e] of Object.entries(S('switch interface')?.edits??{})){const p=resolveIf(d,pn);if(!p||p==='Mgmt0')continue;const nat=Number(e.settings['native-vlan']?.[0]??1);const al=expand(e.settings['allowed-vlans']??[]);n.ifaces??={};const c=n.ifaces[p]??={};if(e.settings.description)c.description=e.settings.description[0];
   applyFosPhys(c,e.settings);
   if(al.length){const hasNat=Boolean(e.settings['native-vlan']);pp[p]={mode:'trunk',allowed:[...new Set([...(hasNat?[nat]:[]),...al])].sort((a,b)=>a-b)};if(hasNat&&nat!==1)c.nativeVlan=nat;else delete c.nativeVlan;}else{pp[p]={mode:'access',vlan:nat};delete c.nativeVlan;}}
  {let vv:number|undefined,dscp:number|undefined;for(const pr of Object.values(S('switch lldp-profile')?.edits??{}))for(const [nm,e] of Object.entries(pr.sections['med-network-policy']?.edits??{}))if(/voice/i.test(nm)&&e.settings.status?.[0]==='enable'&&e.settings.vlan){vv=Number(e.settings.vlan[0]);dscp=e.settings.dscp?Number(e.settings.dscp[0]):undefined;}
   if(vv){(n as NetExt&{lldpMed?:{voiceVlan?:number;dscp?:number}}).lldpMed={voiceVlan:vv,...(dscp!==undefined?{dscp}:{})};}else delete (n as NetExt&{lldpMed?:unknown}).lldpMed;}
  let tid=0;for(const [,e] of Object.entries(S('switch trunk')?.edits??{})){tid++;const md=e.settings.mode?.[0];for(const x of e.settings.members??[]){const p=resolveIf(d,x);if(!p)continue;n.ifaces??={};(n.ifaces[p]??={}).channelGroup={id:tid,mode:md==='lacp-passive'?'passive':md==='lacp-active'?'active':'on'};}}
  {const pr=S('switch stp instance')?.edits['0']?.settings.priority?.[0];if(pr!==undefined)n.stp={...(n.stp??{}),priority:Number(pr)};else if(n.stp)delete n.stp.priority;}
  for(const [pn,e] of Object.entries(S('switch physical-port')?.edits??{})){const p=resolveIf(d,pn);if(!p)continue;n.ifaces??={};const c=n.ifaces[p]??={};if(e.settings.description)c.description=e.settings.description[0];applyFosPhys(c,e.settings);if(e.settings.status?.[0]==='down')disabled.add(p);else if(e.settings.status?.[0]==='up')disabled.delete(p);}
  (n as {__pp?:unknown;__dis?:string[]}).__pp=pp;(n as {__dis?:string[]}).__dis=[...disabled];}
 const p1=S('vpn ipsec phase1-interface')?.edits??{};
 for(const e of Object.values(p1)){const k=keyOf[e.settings.interface?.[0]??''];if(k)mgmt[k]=[...new Set([...(mgmt[k]??[]),'udp/500','udp/4500'])];}
 n.routes=Object.values(S('router static')?.edits??{}).filter(e=>e.settings.status?.[0]!=='disable'&&(e.settings.gateway||(e.settings.device&&p1[e.settings.device[0]]))).map(e=>{if(!e.settings.gateway){const dst=e.settings.dst;const x=dst?(dst.length>=2?{ip:dst[0],mask:dst[1]}:parseCidr(dst[0])!):{ip:'0.0.0.0',mask:'0.0.0.0'};return {prefix:netOf(x.ip,x.mask),mask:x.mask,nextHop:'0.0.0.0',iface:e.settings.device![0],...(e.settings.distance?{ad:Number(e.settings.distance[0])}:{})};}const dst=e.settings.dst;const x=dst?(dst.length>=2?{ip:dst[0],mask:dst[1]}:parseCidr(dst[0])!):{ip:'0.0.0.0',mask:'0.0.0.0'};return {prefix:netOf(x.ip,x.mask),mask:x.mask,nextHop:e.settings.gateway![0],...(e.settings.distance?{ad:Number(e.settings.distance[0])}:{})};});
 {const o=G('router ospf');const nets=Object.values(root.sections['router ospf']?.edits['']?.sections.network?.edits??{}).map(e=>{const pr=e.settings.prefix;const x=pr?(pr.length>=2?{ip:pr[0],mask:pr[1]}:parseCidr(pr[0])!):undefined;return x?{net:netOf(x.ip,x.mask),wildcard:maskToWild(x.mask),area:ip2n(e.settings.area?.[0]??'0.0.0.0')}:undefined;}).filter((x):x is {net:string;wildcard:string;area:number}=>!!x);
  const pas=(o?.['passive-interface']??[]).map(x=>keyOf[x]).filter((x):x is string=>!!x); /* FortiOS names → the interface keys the engine matches */
  if(o&&(o['router-id']||nets.length))n.ospf={pid:1,...(o['router-id']?{routerId:o['router-id'][0]}:{}),networks:nets,...(pas.length?{passive:pas}:{}),...(o['default-information-originate']?.[0]==='enable'||o['default-information-originate']?.[0]==='always'?{defaultOriginate:o['default-information-originate'][0]==='always'?'always' as const:true}:{})};else{delete n.ospf;for(const ic of Object.values(n.ifaces??{}))delete ic.ospfArea;for(const lb of Object.values(n.loopbacks??{}))delete (lb as {ospfArea?:unknown}).ospfArea;}}
 /* router bgp → n.bgp (the engine's eBGP); left alone when the tree has no BGP section, as for gear given BGP outside the CLI */
 {const bs=S('router bgp');if(bs){const g=G('router bgp'),sub=bs.edits['']?.sections??{};const asn=Number(g?.as?.[0]??0);
  const neighbors=Object.entries(sub.neighbor?.edits??{}).filter(([ip,e])=>isIp(ip)&&e.settings['remote-as']).map(([ip,e])=>({ip,remoteAs:Number(e.settings['remote-as']![0])}));
  const networks=Object.values(sub.network?.edits??{}).map(e=>{const pr=e.settings.prefix;const x=pr?(pr.length>=2?{ip:pr[0],mask:pr[1]}:parseCidr(pr[0])):undefined;return x?{prefix:netOf(x.ip,x.mask),mask:x.mask}:undefined;}).filter((x):x is {prefix:string;mask:string}=>!!x);
  if(asn>0)n.bgp={asn,...(g?.['router-id']?{routerId:g['router-id'][0]}:{}),neighbors,networks} as never;else delete n.bgp;}}
 n.dhcpPools=Object.entries(S('system dhcp server')?.edits??{}).flatMap(([id,e])=>{const st=e.settings;const key=keyOf[st.interface?.[0]??''];const ifn=key?ifNets(n).find(x=>x.key===key):undefined;const mask=st.netmask?.[0]??ifn?.mask;if(!ifn||!mask)return [];const net=netOf(ifn.ip,mask);
  const ranges=Object.values(e.sections['ip-range']?.edits??{}).map(r=>[ip2n(r.settings['start-ip']?.[0]??'0.0.0.0'),ip2n(r.settings['end-ip']?.[0]??'0.0.0.0')] as [number,number]);const excl=ranges.length?exclOf(net,mask,ranges):[];
  const lt=Number(st['lease-time']?.[0]); /* seconds on FortiOS; the pool keeps minutes, as IOS `lease` does */
  return [{name:`FGT-DHCP-${id}`,network:net,mask,...(st['default-gateway']?{gateway:st['default-gateway'][0]}:{}),...(st['dns-server1']?{dns:st['dns-server1'][0]}:{}),...(excl.length?{excluded:excl}:{}),...(lt>0?{leaseMin:Math.round(lt/60)}:{})}];});
 /* trusthost1 … trusthost10 → trusthosts ("<ip> <mask>", by N); 0.0.0.0 0.0.0.0 is FortiOS's unset value, and an admin with none trusts every address, so the field is left out */
 const trusted=(e:FosNode)=>Array.from({length:10},(_,i)=>e.settings[`trusthost${i+1}`]).flatMap(v=>{const x=!v?undefined:v.length>=2?{ip:v[0],mask:v[1]}:parseCidr(v[0]);return x&&x.mask!=='0.0.0.0'?[`${x.ip} ${x.mask}`]:[];});
 n.users=Object.entries(S('system admin')?.edits??{}).map(([u,e])=>{const th=trusted(e);return {name:u,privilege:(e.settings.accprofile?.[0]??'super_admin')==='super_admin'?15:1,secret:e.settings.password?.[0],...(th.length?{trusthosts:th}:{})};});
 n.services??={};const sv=n.services;const anyAccess=(x:string)=>Object.values(mgmt).some(a=>a.includes(x));
 sv.ssh={enabled:anyAccess('ssh'),version:2};sv.http={enabled:anyAccess('http')||anyAccess('https'),https:anyAccess('https')};
 const ntpS=Object.values(S('system ntp')?.edits['']?.sections.ntpserver?.edits??{}).map(e=>e.settings.server?.[0]).filter((x):x is string=>!!x);if(ntpS.length||S('system ntp'))sv.ntp={...sv.ntp,servers:ntpS};
 const sl=G('log syslogd setting');if(sl)sv.syslog={...sv.syslog,hosts:sl.status?.[0]==='enable'&&sl.server?[sl.server[0]]:[]};
 const comms=Object.values(S('system snmp community')?.edits??{}).filter(e=>e.settings.status?.[0]!=='disable').map(e=>({name:e.settings.name?.[0]??'public',mode:'ro' as const}));if(S('system snmp community'))sv.snmp={...sv.snmp,communities:comms,location:G('system snmp sysinfo')?.location?.[0]};
 const dns=G('system dns');if(dns)n.nameServers=[dns.primary?.[0],dns.secondary?.[0]].filter((x):x is string=>!!x&&isIp(x));
 n.rsaKeyBits=2048;n.domain=n.domain??'fortinet.local';
 // IPsec: phase1-interface = route-based tunnel; phase2 selectors; the tunnel interface IP comes from `config system interface` (edit "<phase1>")
 {const p2=Object.values(S('vpn ipsec phase2-interface')?.edits??{});const sub=(v?:string[])=>{if(!v)return {prefix:'0.0.0.0',mask:'0.0.0.0'};const x=v.length>=2?{ip:v[0],mask:v[1]}:parseCidr(v[0]);return x?{prefix:netOf(x.ip,x.mask),mask:x.mask}:{prefix:'0.0.0.0',mask:'0.0.0.0'};};
  const prop=(v?:string[])=>{const m=(v?.[0]??'aes256-sha256').match(/^(aes\d+(?:gcm)?|3des|des|chacha20poly1305)-?(\w+)?$/);return {enc:m?.[1]??'aes256',hash:m?.[2]??'sha256'};};
  const t:IpsecTunnel[]=[];for(const [nm,e] of Object.entries(p1)){const st=e.settings;const ph2=p2.filter(x=>x.settings.phase1name?.[0]===nm);const ti=tunIp[nm];const local=keyOf[st.interface?.[0]??'']??resolveIf(d,st.interface?.[0]??'');
   if(!local||!st['remote-gw']||!isIp(st['remote-gw'][0]))continue;const ln=ph2.map(x=>sub(x.settings['src-subnet'])),rn=ph2.map(x=>sub(x.settings['dst-subnet']));const any=(a:{prefix:string}[])=>!a.length||a.every(x=>x.prefix==='0.0.0.0');
   t.push({name:nm,kind:ti||any(ln)&&any(rn)?'vti':'policy',local,peer:st['remote-gw'][0],psk:st.psksecret?.[0]??'',ike:{version:st['ike-version']?.[0]==='2'?2:1,...prop(st.proposal),dh:Number(st.dhgrp?.[0]??14),lifetime:Number(st.keylife?.[0]??86400)},
    esp:{...prop(ph2[0]?.settings.proposal),...(ph2[0]?.settings.pfs?.[0]!=='disable'?{pfs:Number(ph2[0]?.settings.dhgrp?.[0]??14)}:{}),lifetime:Number(ph2[0]?.settings.keylifeseconds?.[0]??43200)},localNets:any(ln)?[]:ln,remoteNets:any(rn)?[]:rn,...(ti?{tunnelIp:{ip:ti.ip,mask:ti.mask}}:{}),vendor:'fortios'});}
  n.vpn={...(n.vpn??{}),ipsec:t};}
 {const h=G('system ha');const mode=h?.mode?.[0];if(h&&mode&&mode!=='standalone'){const hb:string[]=[];const hv=h.hbdev??[];for(let i=0;i<hv.length;i+=2){const p=resolveIf(d,hv[i]);if(p)hb.push(p);}
  n.ha={mode:mode==='a-a'?'active-active':'active-passive',group:h['group-name']?.[0]??'FGT-HA',priority:Number(h.priority?.[0]??128),preempt:h.override?.[0]==='enable',hbPorts:hb,monitorPorts:(h.monitor??[]).map(x=>resolveIf(d,x)).filter((x):x is string=>!!x),...(h.password?{password:h.password[0]}:{}),sessionPickup:h['session-pickup']?.[0]==='enable',vendor:'fortios'};}else delete n.ha;}
 // zones: each interface is a zone; `system zone` groups interfaces
 const zones:ZoneModel['zones']={};for(const [nm,key] of Object.entries(keyOf))zones[nm]={members:[key],intra:false};
 for(const [zn,e] of Object.entries(S('system zone')?.edits??{})){const ms=(e.settings.interface??[]).map(x=>keyOf[x]).filter(Boolean);for(const x of e.settings.interface??[])delete zones[x];zones[zn]={members:ms,intra:e.settings.intrazone?.[0]==='allow'};}
 // VIPs (port forwarding): destination NAT per protocol/port; policies reference the VIP name as their destination
 const vipAddr:Record<string,string>={};n.nat??={};n.nat.forwards=[];
 const lbs:NonNullable<NonNullable<NetExt['nat']>['loadBalancers']>=[];
 for(const [vn,e] of Object.entries(S('firewall vip')?.edits??{})){const st=e.settings;
  /* server load balancing: VIP:port spread over real servers with an ldb-monitor health check */
  if(st.type?.[0]==='server-load-balance'){const ext=(st.extip?.[0]??'').split('-')[0];if(!isIp(ext))continue;const stype=st['server-type']?.[0]??'http';const proto:'tcp'|'udp'=stype==='udp'?'udp':'tcp';const port=Number(st.extport?.[0]??(stype==='https'||stype==='ssl'?443:stype==='http'?80:0))||80;
   const extIf=st.extintf?.[0]&&st.extintf[0]!=='any'?keyOf[st.extintf[0]]??resolveIf(d,st.extintf[0]):undefined;const mon=st.monitor?.[0]?S('firewall ldb-monitor')?.edits[st.monitor[0]]:undefined;
   const servers=(e.sections.realservers?.order??[]).map(id=>e.sections.realservers!.edits[id]).filter(Boolean).map(x=>({ip:x.settings.ip?.[0]??'',...(x.settings.port?{port:Number(x.settings.port[0])}:{}),...(x.settings.weight?{weight:Number(x.settings.weight[0])}:{}),...(x.settings.status?{status:x.settings.status[0] as 'active'|'standby'|'disable'}:{})})).filter(x=>isIp(x.ip));
   const meth=st['ldb-method']?.[0]??'static';
   lbs.push({name:vn,vip:ext,...(extIf?{extIface:extIf}:{}),proto,port,method:(['round-robin','weighted','least-session','first-alive','source-ip','static'].includes(meth)?meth:'static') as 'static',servers,...(mon?{monitor:{name:st.monitor![0],type:(mon.settings.type?.[0]??'ping') as 'ping'|'tcp'|'http',...(mon.settings.port?{port:Number(mon.settings.port[0])}:{}),...(mon.settings['http-get']?{path:mon.settings['http-get'][0]}:{})}}:{})});
   if(servers.length){/* policies that name the VIP match the real servers after DNAT */const ips=servers.map(x=>ip2n(x.ip));let len=32;while(len>0&&new Set(ips.map(x=>len===0?0:(x>>>(32-len)))).size>1)len--;vipAddr[vn]=`${netOf(servers[0].ip,len2mask(len))}/${len}`;}
   continue;}
  const mapped=(st.mappedip?.[0]??'').split('-')[0];if(!isIp(mapped))continue;vipAddr[vn]=`${mapped}/32`;const ext=st.extip?.[0];const pf=st.portforward?.[0]==='enable';
  const extIf=st.extintf?.[0]&&st.extintf[0]!=='any'?keyOf[st.extintf[0]]??resolveIf(d,st.extintf[0]):undefined;const proto=(st.protocol?.[0]??'tcp') as 'tcp'|'udp';
  if(pf){const [ep,epe]=(st.extport?.[0]??'').split('-').map(Number);const mp=Number((st.mappedport?.[0]??'').split('-')[0])||undefined;if(ep)n.nat.forwards.push({name:vn,proto,outsidePort:ep,...(epe?{outsidePortEnd:epe}:{}),inside:mapped,...(mp?{insidePort:mp}:{}),...(ext&&isIp(ext)&&ext!=='0.0.0.0'?{outside:ext}:extIf?{outside:extIf}:{})});}
  else if(ext&&isIp(ext))n.nat.static=[...(n.nat.static??[]).filter(x=>x.inside!==mapped),{inside:mapped,outside:ext}];}
 if(!n.nat.forwards.length)delete n.nat.forwards;if(lbs.length)n.nat.loadBalancers=lbs;else delete n.nat.loadBalancers;
 n.nat.hairpin=Object.values(S('firewall policy')?.edits??{}).some(e=>e.settings.status?.[0]!=='disable'&&e.settings.action?.[0]==='accept'&&(e.settings.dstaddr??[]).some(a2=>vipAddr[a2])&&(e.settings.srcintf??[]).some(x=>(e.settings.dstintf??[]).includes(x)));
 // IPS: a UTM policy with an IPS sensor turns signature inspection on (block unless every sensor entry passes)
 {const pols=Object.values(S('firewall policy')?.edits??{}).filter(e=>e.settings['ips-sensor']&&e.settings.status?.[0]!=='disable');
  if(pols.length){const sens=pols.map(e=>S('ips sensor')?.edits[e.settings['ips-sensor']![0]]);const ents=sens.flatMap(x=>Object.values(x?.sections.entries?.edits??{}));
   // entries without a rule list are the sensor's catch-all filter; entries naming rules override those signatures
   const generic=ents.filter(en=>!en.settings.rule?.length);const pass=generic.length>0&&generic.every(en=>en.settings.action?.[0]==='pass');
   const off=new Set<string>();for(const en of ents)if(en.settings.rule?.length&&(en.settings.status?.[0]==='disable'||en.settings.action?.[0]==='pass'))for(const r of en.settings.rule)for(const sg of SIGNATURES)if(String(sg.sid)===r||sg.id===r)off.add(sg.id);
   n.ips={mode:pass?'ids':'ips',...(off.size?{disabled:[...off]}:{})};}else delete n.ips;}
 // aggregate (802.3ad) interfaces: members, LACP mode/rate, min-links
 {let id=0;for(const [nm,e] of Object.entries(ifs)){const st=e.settings;if(st.type?.[0]!=='aggregate')continue;id++;const mode=st['lacp-mode']?.[0]??'active';const ms=(st.member??[]).map(x=>resolveIf(d,x)).filter((x):x is string=>!!x);
   for(const p of ms){n.ifaces??={};const c=n.ifaces[p]??={};c.channelGroup={id,mode:mode==='static'?'on':mode as 'active'|'passive'};if(st['lacp-speed']?.[0]==='fast')(c as {lacpRate?:string}).lacpRate='fast';else delete (c as {lacpRate?:string}).lacpRate;}
   n.portChannels??={};((n.portChannels as Record<string,{minLinks?:number}>)[String(id)]??={}).minLinks=st['min-links']?Number(st['min-links'][0]):undefined;void nm;}}
 const addresses:Record<string,string>={};const rangeBlocks:Record<string,string[]>={};for(const [an,e] of Object.entries(S('firewall address')?.edits??{})){const sb=e.settings.subnet;const ty=e.settings.type?.[0];
  if(ty==='iprange'&&e.settings['start-ip']&&e.settings['end-ip']){/* v49: an IP range becomes the CIDR blocks that cover it exactly */const bl=rangeCidrs(e.settings['start-ip'][0],e.settings['end-ip'][0]);rangeBlocks[an]=bl.map((c,k)=>{const nm=`${an}#${k}`;addresses[nm]=c;return nm;});continue;}
  if(sb)addresses[an]=sb.length>=2?`${sb[0]}/${mask2len(sb[1])}`:sb[0];}
 const grp=S('firewall addrgrp')?.edits??{};const addrX=(names:string[],seen=new Set<string>()):string[]=>names.flatMap(x=>{if(seen.has(x))return [];seen.add(x);if(grp[x])return addrX(grp[x].settings.member??[],seen);if(rangeBlocks[x])return rangeBlocks[x];return [x];});
 const csv=S('firewall service custom')?.edits??{},sgrp=S('firewall service group')?.edits??{};const svcX=(names:string[],seen=new Set<string>()):string[]=>names.flatMap(x=>{if(seen.has(x))return [];seen.add(x);if(sgrp[x])return svcX(sgrp[x].settings.member??[],seen);const c=csv[x];if(!c)return [x];
  if(/^ICMP$/i.test(c.settings.protocol?.[0]??''))return ['PING'];const L:string[]=[];for(const pr of ['tcp','udp'] as const)for(const r of c.settings[`${pr}-portrange`]??[]){const [lo,hi]=r.split(':')[0].split('-').map(Number);for(let p=lo;p<=(hi??lo)&&p<lo+32;p++)L.push(`${pr}/${p}`);}return L.length?L:[x];});
 const policies:FwPolicy[]=[];const natRules:ZoneModel['natRules']=[];for(const [vn,a2] of Object.entries(vipAddr))addresses[vn]??=a2;
 for(const id of S('firewall policy')?.order??[]){const e=S('firewall policy')!.edits[id];if(!e)continue;const st=e.settings;const p:FwPolicy={name:st.name?.[0]??id,from:st.srcintf??[],to:st.dstintf??[],src:addrX(st.srcaddr??['all']),dst:addrX(st.dstaddr??['all']),svc:svcX(st.service??['ALL']),action:st.action?.[0]==='accept'?'allow':'deny',nat:st.nat?.[0]==='enable',disabled:st.status?.[0]==='disable'};policies.push(p);
  if(p.nat&&p.action==='allow'&&!p.disabled&&p.to[0]&&keyOf[p.to[0]])natRules.push({name:p.name,from:p.from,to:p.to,src:p.src,iface:keyOf[p.to[0]]});}
 /* SD-WAN (config system sdwan) → net.sdwan; static routes into the SD-WAN zone → one route per member gateway (ECMP) */
 {const sw=S('system sdwan');const g=sw?.edits['']?.settings??sw?.settings??{};const sub=sw?.edits['']?.sections??{};
  if(sw&&(g.status||Object.keys(sub.members?.edits??{}).length)){const num=(x?:string[])=>x?.[0]!==undefined&&x[0]!==''?Number(x[0]):undefined;
   const members=Object.entries(sub.members?.edits??{}).map(([id,e])=>({id:Number(id),iface:resolveIf(d,e.settings.interface?.[0]??'')??e.settings.interface?.[0]??'',...(e.settings.gateway?{gateway:e.settings.gateway[0]}:{}),cost:num(e.settings.cost)??num(e.settings.priority)??0,...(e.settings.status?{status:e.settings.status[0] as 'enable'|'disable'}:{})})).filter(m=>m.iface);
   const healthChecks=Object.entries(sub['health-check']?.edits??{}).map(([name,e])=>({name,server:e.settings.server??[],...(e.settings.protocol?{protocol:e.settings.protocol[0] as 'ping'|'http'|'dns'}:{}),members:(e.settings.members??[]).map(Number),
    sla:Object.entries(e.sections.sla?.edits??{}).map(([id,x])=>({id:Number(id),...(x.settings['latency-threshold']?{latencyMs:Number(x.settings['latency-threshold'][0])}:{}),...(x.settings['jitter-threshold']?{jitterMs:Number(x.settings['jitter-threshold'][0])}:{}),...(x.settings['packetloss-threshold']?{lossPct:Number(x.settings['packetloss-threshold'][0])}:{})})),
    ...(e.settings.interval?{intervalMs:Number(e.settings.interval[0])}:{}),...(e.settings.failtime?{failtime:Number(e.settings.failtime[0])}:{}),...(e.settings.recoverytime?{recoverytime:Number(e.settings.recoverytime[0])}:{})}));
   const pfx=(names?:string[])=>names?.flatMap(x=>x==='all'?['all']:addresses[x]?[addresses[x]]:[]);const PROTO:Record<string,'tcp'|'udp'|'icmp'>={'6':'tcp','17':'udp','1':'icmp'};
   const rules=(sub.service?.order??[]).map(id=>[id,sub.service!.edits[id]] as const).filter(([,e])=>e).map(([id,e])=>{const st=e.settings;const sp=num(st['start-port']),ep=num(st['end-port']);const tos=st.tos?parseInt(st.tos[0],16):undefined,tm=st['tos-mask']?parseInt(st['tos-mask'][0],16):0xff;
    const lcf=st['link-cost-factor']?.[0];return {id:Number(id),...(st.name?{name:st.name[0]}:{}),mode:(st.mode?.[0]??'manual') as 'manual'|'priority'|'sla'|'load-balance',members:(st['priority-members']??[]).map(Number),
     ...(st.dst?{dst:pfx(st.dst)}:{}),...(st.src?{src:pfx(st.src)}:{}),...(st.protocol&&PROTO[st.protocol[0]]?{proto:PROTO[st.protocol[0]]}:{}),...(sp!==undefined?{dport:[[sp,ep??sp]] as [number,number][]}:{}),
     ...(tos!==undefined?{dscp:[(tos&tm)>>2]}:{}),...(st['health-check']?{healthCheck:st['health-check'][0]}:{}),
     ...(Object.keys(e.sections.sla?.edits??{}).length?{healthCheck:Object.values(e.sections.sla!.edits)[0].settings['health-check']?.[0]??Object.keys(e.sections.sla!.edits)[0],slaIds:Object.values(e.sections.sla!.edits).map(x=>Number(x.settings.id?.[0]??1))}:{}),
     ...(lcf==='latency'||lcf==='jitter'?{metric:lcf as 'latency'|'jitter'}:lcf==='packet-loss'?{metric:'loss' as const}:{}),...(st.status?{status:st.status[0] as 'enable'|'disable'}:{})};});
   (n as NetExt&{sdwan?:unknown}).sdwan={enabled:g.status?.[0]==='enable',vendor:'fortios',members,healthChecks,rules,implicit:'load-balance'};
   for(const e of Object.values(S('router static')?.edits??{})){if(!e.settings['sdwan-zone']||e.settings.status?.[0]==='disable')continue;const dst=e.settings.dst;const x=dst?(dst.length>=2?{ip:dst[0],mask:dst[1]}:parseCidr(dst[0])):{ip:'0.0.0.0',mask:'0.0.0.0'};if(!x)continue;
    for(const m of members)if(m.gateway&&m.status!=='disable'&&!n.routes.some(r=>r.prefix===netOf(x.ip,x.mask)&&r.mask===x.mask&&r.nextHop===m.gateway))n.routes.push({prefix:netOf(x.ip,x.mask),mask:x.mask,nextHop:m.gateway});}
  }else delete (n as NetExt&{sdwan?:unknown}).sdwan;}
 if(d.kind==='switch'){const dg=n.routes.find(r=>r.mask==='0.0.0.0');if(dg)n.defaultGateway=dg.nextHop;else delete n.defaultGateway;n.services.ssh={enabled:anyAccess('ssh')||Object.keys(mgmt).length===0,version:2};return n;}
 compileZones(n,{vendor:'fortios',zones,policies,addresses,mgmt,natRules});
 /* v49: `set ippool enable` + `set poolname P` → outbound NAT to the pool's address (nat.overload.pool) instead of the egress interface address */
 {const pe=Object.values(S('firewall policy')?.edits??{}).find(e=>e.settings.nat?.[0]==='enable'&&e.settings.ippool?.[0]==='enable'&&e.settings.poolname?.[0]&&e.settings.status?.[0]!=='disable');const pool=pe?S('firewall ippool')?.edits[pe.settings.poolname![0]]:undefined;
  if(pool&&n.nat?.overload&&pool.settings.startip){(n.nat.overload as {pool?:{name:string;start:string;end:string;type:string}}).pool={name:pe!.settings.poolname![0],start:pool.settings.startip[0],end:(pool.settings.endip??pool.settings.startip)[0],type:pool.settings.type?.[0]??'overload'};}}
 return n;
}
const QUOTE=new Set(['srcintf','dstintf','srcaddr','dstaddr','service','schedule','name','alias','interface','device','hostname','server','comments','description','location','contact-info','accprofile','associated-interface','extintf','monitor','health-check','zone','sdwan-zone','http-get','group-name']);
function renderFos(root:FosNode,ind:string,spec:typeof FOS):string{const L:string[]=[];
 const val=(k:string,v:string[])=>k==='hbdev'?v.map((x,i)=>i%2?x:`"${x}"`).join(' ') /* hbdev "port16" 50: interface names quoted, priorities not */:QUOTE.has(k)||((k==='dst'||k==='src')&&v.every(x=>!isIp(x)))?v.map(x=>`"${x}"`).join(' '):k==='password'?`ENC SH2${btoa(v.join('')).slice(0,24)}`:v.join(' ');
 const sec=(name:string,s:FosSection,i:string)=>{L.push(`${i}config ${name}`);for(const [k,v] of Object.entries(s.settings))L.push(`${i}    set ${k} ${val(k,v)}`);
  const inl=s.edits[''];if(inl){for(const [k,v] of Object.entries(inl.settings))L.push(`${i}    set ${k} ${val(k,v)}`);for(const [sn,ss] of Object.entries(inl.sections))sec(sn,ss,i+'    ');}
  for(const e of (s.order.length?s.order:Object.keys(s.edits)).filter(x=>x!=='')){const nd=s.edits[e];if(!nd)continue;L.push(`${i}    edit ${/^\d+$/.test(e)?e:`"${e}"`}`);for(const [k,v] of Object.entries(nd.settings))L.push(`${i}        set ${k} ${val(k,v)}`);for(const [sn,ss] of Object.entries(nd.sections))sec(sn,ss,i+'        ');L.push(`${i}    next`);}
  L.push(`${i}end`);};
 for(const [k,v] of Object.entries(root.settings))L.push(`${ind}set ${k} ${v.join(' ')}`);
 for(const name of Object.keys(spec))if(root.sections[name])sec(name,root.sections[name],ind);
 return L.join('\n');}

// ================================================================== PAN-OS
export const panosPrompt=(d:Device,s:CliSession)=>`admin@${hostLabel(d)}${s.mode==='config'?'#':'>'}`;
const ptok=(line:string)=>{const out:string[]=[];const re=/\[([^\]]*)\]|"([^"]*)"|(\S+)/g;let m:RegExpExecArray|null;while((m=re.exec(line)))out.push(m[1]!==undefined?`[${m[1].trim()}]`:m[2]??m[3]);return out;};
const listOf=(v?:string)=>!v?[]:v.startsWith('[')?v.slice(1,-1).trim().split(/\s+/).filter(Boolean):[v];
/** PAN-OS keeps the DHCP lease under the server's options (`… server option lease timeout <minutes>` / `… option lease unlimited`; secondary summary citing
    docs.paloaltonetworks.com 11.1 DHCP addressing). The bare `… server lease …` form older lab builds wrote is still accepted, but stored (and shown) as the
    option form, so a typed line, an Apply and an older saved board all hold the identical line */
export const panosLeaseLine=(l:string)=>l.replace(/^(set network dhcp interface \S+ server )lease(?= |$)/,'$1option lease');
export const panosCommitted=(d:Device)=>{const n=(d.net??{}) as NetExt&{panos?:string[];panosSig?:string};if(!n.panos)return decompilePanos(d);const now=cfgSig(n,d),was=storedSig(n.panosSig);const S=n.panos.map(panosLeaseLine);return was===undefined||was===now||!(JSON.parse(was) as Facts|null)?.ifs?[...new Set(S)]:panosMerge(S,decompilePanos(d),JSON.parse(was) as Facts,JSON.parse(now) as Facts,d);};
/** stale stored PAN-OS lines (a later Apply; checker rounds 1-2): what the Apply changed wins, everything else stays as typed. A changed routing table / OSPF
    / BGP / pool list / admin list / loopback list is the current one (never doubled, a removal stays removed); a changed interface gets its current lines,
    a removed one leaves its zone, a new one joins the zone the decompiler gives it. A decompiled rule joins only if it names a zone that new interface
    created (or it is the NAT rule of a NAT the Apply added) and every zone it names exists: a rule the user deleted does not come back */
function panosMerge(S:string[],D:string[],o:Facts,c:Facts,d:Device):string[]{const ch=(k:keyof Facts)=>JSON.stringify(o[k])!==JSON.stringify(c[k]);let L=[...S];
 for(const [k,re] of [['routes',/^set network virtual-router \S+ routing-table ip static-route /],['ospf',/^set network virtual-router \S+ protocol ospf /],['bgp',/^set network virtual-router \S+ protocol bgp /],['loopbacks',/^set network interface loopback /],['permittedIps',/^set deviceconfig system permitted-ip /]] as [keyof Facts,RegExp][])
  if(ch(k)){L=L.filter(l=>!re.test(l));L.push(...D.filter(l=>re.test(l)));}
 if(o.host&&c.host&&o.host!==c.host){const re=/^set deviceconfig system hostname /;L=L.filter(l=>!re.test(l));L.unshift(`set deviceconfig system hostname ${c.host}`);}
 if(o.panosMg!==c.panosMg){const re=/^set deviceconfig system (ip-address|netmask|default-gateway) /;L=L.filter(l=>!re.test(l));L.push(...D.filter(l=>re.test(l)));}
 if(JSON.stringify(o.ifOspf??{})!==JSON.stringify(c.ifOspf??{})){const re=/^set network virtual-router \S+ protocol ospf /;L=L.filter(l=>!re.test(l));L.push(...D.filter(l=>re.test(l)));}
 if(JSON.stringify(o.ifDesc??{})!==JSON.stringify(c.ifDesc??{})){const re=/^set network interface ethernet \S+ comment /;L=L.filter(l=>!re.test(l));L.push(...D.filter(l=>re.test(l)));}
 if(JSON.stringify(o.dis??[])!==JSON.stringify(c.dis??[])){const re=/^set network interface ethernet \S+ link-state /;L=L.filter(l=>!re.test(l));L.push(...D.filter(l=>re.test(l)));}
 /* pools / admins per entry (checker round 3): the rebuilt lines replace the kinds the rebuild writes for that interface / admin, typed extras stay, an
    interface / admin the rebuild no longer has loses all its lines */
 for(const [k,re,kinds] of [['pools',/^set network dhcp interface (\S+) server (.+)$/,/^(ip-pool|option gateway|option subnet-mask|option dns primary|(?:option )?lease) /],['users',/^set mgt-config users (\S+) (.+)$/,/^(password|phash|permissions) /]] as [keyof Facts,RegExp,RegExp][])
  if(ch(k)){const own=new Set(D.flatMap(l=>l.match(re)?.[1]??[]));L=L.filter(l=>{const m=l.match(re);return !m||(own.has(m[1])&&!kinds.test(m[2]+' '));});L.push(...D.filter(l=>re.test(l)));}
 const zoneLine=(l:string)=>l.match(/^set zone (\S+) network layer3 (.+)$/),esc=(x:string)=>x.replace(/[.*+?^${}()|[\]\\/]/g,'\\$&');
 for(const k of changedIfs(o,c)){const [p,v]=k.split('.');const nm=cliName(d,p),ifn=v?`${nm}.${v}`:nm;const re=new RegExp(v?`^set network interface ethernet ${esc(nm)} layer3 units ${esc(ifn)} `:`^set network interface ethernet ${esc(nm)} layer3 (ip|interface-management-profile) `);
  L=L.filter(l=>!re.test(l));if(c.ifs[k])L.push(...D.filter(l=>re.test(l)));
  if(!c.ifs[k])L=L.flatMap(l=>{const m=zoneLine(l);if(!m)return [l];const ms=listOf(m[2]).filter(x=>x!==ifn);return [`set zone ${m[1]} network layer3 ${ms.length===1?ms[0]:`[ ${ms.join(' ')} ]`}`];}); /* an emptied zone stays, as PAN-OS keeps it: rules may still name it (checker round 3) */
  else if(!L.some(l=>listOf(zoneLine(l)?.[2]).includes(ifn)))L.push(...D.filter(l=>listOf(zoneLine(l)?.[2]).includes(ifn)));}
 if(L.some(l=>/ interface-management-profile allow-ping$/.test(l))&&!L.some(l=>/^set network profiles interface-management-profile allow-ping /.test(l)))L.push('set network profiles interface-management-profile allow-ping ping yes');
 const zonesOf=(ls:string[])=>new Set(ls.flatMap(l=>zoneLine(l)?.[1]??[])),zS=zonesOf(S),zL=zonesOf(L);const rule=(l:string)=>l.match(/^set rulebase (security|nat) rules (\S+) (.+)$/);const names=new Set(L.flatMap(l=>rule(l)?.[2]??[]));
 /* rules stay as typed: a new zone is denied until a rule names it (checker round 3). Only lines with no security (or NAT) rule typed at all take the
    decompiled ones whose zones all exist */
 const ever=(d.net as {panosEver?:{sec?:boolean;nat?:boolean}}|undefined)?.panosEver,typedSec=!!ever?.sec||S.some(l=>/^set rulebase security /.test(l)),typedNat=!!ever?.nat||S.some(l=>/^set rulebase nat /.test(l));void zS;
 for(const l of D){const m=rule(l);if(!m||names.has(m[2])||(m[1]==='security'?typedSec:typedNat))continue;const t=ptok(m[3]);const zs=t.flatMap((w,i)=>t[i-1]==='from'||t[i-1]==='to'?listOf(w):[]);if(!zs.every(z=>z==='any'||zL.has(z)))continue;L.push(l);names.add(m[2]);}
 return [...new Set(L)];}
function decompilePanos(d:Device):string[]{const n=extOf(d),pmg=(n as {mgmt?:{ip?:string;mask?:string;gateway?:string}}).mgmt;if(!n.ifaces&&!n.routes&&!n.loopbacks&&!n.ospf&&!n.bgp&&!(n.users?.length)&&!(n.dhcpPools?.length)&&n.services?.ssh?.enabled!==false&&!((n as {panosPermittedIps?:string[]}).panosPermittedIps?.length)&&!pmg?.ip&&!d.disabled.length)return [];const L:string[]=[`set deviceconfig system hostname ${hostLabel(d)}`,...(pmg?.ip?[`set deviceconfig system ip-address ${pmg.ip}`,`set deviceconfig system netmask ${pmg.mask??'255.255.255.0'}`,...(pmg.gateway?[`set deviceconfig system default-gateway ${pmg.gateway}`]:[])]:[])];const outside=Object.entries(n.ifaces??{}).find(([,c])=>c.nat==='outside')?.[0]??n.nat?.overload?.iface;const zone:Record<string,string>={};const mem:Record<string,{ip:string;mask:string;acl?:Acl}[]>={};const derivedZ=new Set<string>(),ever=!!(n as {panosEver?:{sec?:boolean}}).panosEver?.sec; /* zones whose interfaces carry only a list a commit derived from typed rules (once any rule existed): no rebuilt rule names them (checker round 4) */
 /* a routed port is `trust` (one zone, as Apply forwards between them all, BGP / OSPF-learned networks too: checker round 1, dc-evpn), the outside one
    `untrust`; a port or VLAN with its own inbound list (PROTECT-MGMT, GUEST-IN, CAMERAS-IN …) is a zone of its own, so the rules below can follow the list.
    Every inside interface answers ping (allow-ping), as under Apply hosts ping their gateway */
 const acl=(x:{aclIn?:string})=>x.aclIn&&!/^ZONE-/.test(x.aclIn)?n.acls?.[x.aclIn]:undefined;const prof=(ifn:string,units?:string)=>`set network interface ethernet ${ifn} layer3 ${units?`units ${units} `:''}interface-management-profile allow-ping`;
 if(Object.entries(n.ifaces??{}).some(([p,c])=>ports(d).includes(p)&&((c.ip&&p!==outside)||Object.values(c.sub??{}).some(sb=>sb.ip))))L.push('set network profiles interface-management-profile allow-ping ping yes');
 for(const p of ports(d)){const c=n.ifaces?.[p]??{},nm=cliName(d,p);
  if(c.description)L.push(`set network interface ethernet ${nm} comment ${/\s/.test(c.description)?`"${c.description}"`:c.description}`);
  if(d.disabled.includes(p))L.push(`set network interface ethernet ${nm} link-state down`);
  if(c.ip){const a=acl(c as {aclIn?:string});L.push(`set network interface ethernet ${nm} layer3 ip ${c.ip}/${mask2len(c.mask!)}`,...(p===outside?[]:[prof(nm)]),`set network virtual-router default interface ${nm}`);
   zone[nm]=p===outside?'untrust':a?`zone-${nm.replace(/\//g,'-')}`:'trust';if(ever&&/^ZONE-/.test((c as {aclIn?:string}).aclIn??''))derivedZ.add(zone[nm]);(mem[zone[nm]]??=[]).push({ip:c.ip,mask:c.mask!,...(a?{acl:a}:{})});}
  for(const [vid,sb] of Object.entries(c.sub??{}))if(sb.ip){L.push(`set network interface ethernet ${nm} layer3 units ${nm}.${vid} tag ${vid}`,`set network interface ethernet ${nm} layer3 units ${nm}.${vid} ip ${sb.ip}/${mask2len(sb.mask)}`,prof(nm,`${nm}.${vid}`));zone[`${nm}.${vid}`]=`vlan${vid}`;if(ever&&/^ZONE-/.test((sb as {aclIn?:string}).aclIn??''))derivedZ.add(`vlan${vid}`);const a=acl(sb as {aclIn?:string});(mem[`vlan${vid}`]??=[]).push({ip:sb.ip,mask:sb.mask,...(a?{acl:a}:{})});}}
 for(const [ifn,z] of Object.entries(zone))L.push(`set zone ${z} network layer3 ${ifn}`);
 /* B1 (2026-12-13): everything else Apply or the planner stores that these lines can say, so a typed commit keeps it: it dropped the loopbacks, OSPF (the
    cores lost their default route when the second firewall committed: all traffic cut), the DHCP pools (hosts lost their leases) and the admin account */
 const lbs=Object.entries(n.loopbacks??{}).filter(([k,lb])=>/^\d+$/.test(k)&&lb.ip);for(const [k,lb] of lbs)L.push(`set network interface loopback units loopback.${k} ip ${lb.ip}/${mask2len(lb.mask)}`,`set network virtual-router default interface loopback.${k}`);
 if(n.bgp){const B='set network virtual-router default protocol bgp';L.push(`${B} enable yes`,`${B} local-as ${n.bgp.asn}`,...(n.bgp.routerId?[`${B} router-id ${n.bgp.routerId}`]:[]),`${B} install-route yes`,`${B} peer-group FABRIC type ebgp`,
  ...n.bgp.neighbors.flatMap((x,i)=>[`${B} peer-group FABRIC peer P${i+1} peer-address ip ${x.ip}`,`${B} peer-group FABRIC peer P${i+1} peer-as ${x.remoteAs}`]),...(n.bgp.networks??[]).map(x=>`${B} redist-rules ${x.prefix}/${mask2len(x.mask)} enable yes`));}
 {const oaNum=(v:unknown)=>typeof v==='number'?v:v&&typeof v==='object'&&'area' in v?Number((v as {area:number}).area):undefined;
  const hasIfOa=Object.values(n.ifaces??{}).some(c=>Boolean(c.ip)&&oaNum(c.ospfArea)!==undefined)||Object.values(n.loopbacks??{}).some(l=>Boolean(l.ip)&&oaNum((l as {ospfArea?:unknown}).ospfArea)!==undefined);
  if(n.ospf||hasIfOa){const O='set network virtual-router default protocol ospf',os=n.ospf??{pid:1,networks:[]};const covers=(x:{net:string;wildcard:string},ip:string)=>((ip2n(ip)^ip2n(x.net))&~ip2n(x.wildcard))===0; /* IOS-style network statements → the interfaces they enable */
   const ifs=[...Object.entries(n.ifaces??{}).filter(([p])=>ports(d).includes(p)).flatMap(([p,c])=>[...(c.ip?[{k:p,nm:cliName(d,p),ip:c.ip,oa:oaNum(c.ospfArea)}]:[]),...Object.entries(c.sub??{}).filter(([,sb])=>sb.ip).map(([v,sb])=>({k:`${p}.${v}`,nm:`${cliName(d,p)}.${v}`,ip:sb.ip,oa:undefined}))]),...Object.entries(n.loopbacks??{}).filter(([k,lb])=>/^\d+$/.test(k)&&Boolean(lb.ip)).map(([k,lb])=>({k:`Loopback${k}`,nm:`loopback.${k}`,ip:lb.ip,oa:oaNum((lb as {ospfArea?:unknown}).ospfArea)}))];
   L.push(...(os.routerId?[`${O} router-id ${os.routerId}`]:[]),`${O} enable yes`,...(os.defaultOriginate?[`${O} allow-redist-default-route yes`]:[]));
   for(const x of ifs){const area=x.oa!==undefined?x.oa:x.ip?os.networks.find(y=>covers(y,x.ip!))?.area:undefined;if(area!==undefined)L.push(`${O} area ${n2ip(area>>>0)} interface ${x.nm} ${(os.passive??[]).some(q=>q===x.k||q===x.nm)?'passive':'enable'} yes`);}}}
 (n.routes??[]).forEach(r=>{const rnm=`r-${r.prefix.replace(/\./g,'-')}-${mask2len(r.mask)}`;L.push(`set network virtual-router default routing-table ip static-route ${rnm} destination ${r.prefix}/${mask2len(r.mask)}`,`set network virtual-router default routing-table ip static-route ${rnm} nexthop ip-address ${r.nextHop}`);});
 for(const p of n.dhcpPools??[]){const x=ifNets(n).find(y=>ports(d).includes(y.key.split('.')[0])&&netOf(y.ip,p.mask)===p.network),sp=poolSpans(p);if(!x||!sp.length)continue;const D=`set network dhcp interface ${pName(d,x.key)} server`;
  L.push(...sp.map(r=>`${D} ip-pool ${r.a===r.z?r.a:`${r.a}-${r.z}`}`),...(p.leaseMin===0?[`${D} option lease unlimited`]:p.leaseMin?[`${D} option lease timeout ${p.leaseMin}`]:[]) /* the lease sits under the server's options (`option lease timeout <minutes>` / `option lease unlimited`): the same line a typed commit stores (panosLeaseLine) */,...(p.gateway?[`${D} option gateway ${p.gateway}`]:[]),`${D} option subnet-mask ${p.mask}`,...(p.dns?[`${D} option dns primary ${p.dns}`]:[]));}
 for(const u of n.users??[])L.push(...(u.secret?[u.secret.startsWith('\u0000phash:')?`set mgt-config users ${u.name} phash ${u.secret.slice(7)}`:`set mgt-config users ${u.name} password ${u.secret}`]:[]),`set mgt-config users ${u.name} permissions role-based ${(u.privilege??15)>=15?'superuser':'superreader'} yes`);
 if(n.services?.ssh?.enabled===false)L.push('set deviceconfig system service disable-ssh yes');
 for(const c of ((n as {panosPermittedIps?:string[]}).panosPermittedIps??[]))L.push(`set deviceconfig system permitted-ip ${c}`);
 const zs=[...new Set(Object.values(zone))];const ins=zs.filter(z=>z!=='untrust');
 /* who may open a session to whom, as Apply's stateless inbound lists decide it (checker rounds 1-3). Under Apply a packet from A to B passes A's list
    and B's reply passes B's list (a reply carries no list port: an entry with a port never matches it). So each zone pair is probed per class: every
    host or narrower network either list names inside A or B, the rest of each zone, and per service (ICMP, each TCP / UDP port a list names, any other
    TCP, any other UDP). The result is written most specific first: a class whose services all agree is one rule, otherwise one rule per service,
    denies included where a broader rule follows; the rest of the zone gets only its allows (interzone traffic is denied by default, so a rule
    admitting one more host can simply be added). With no list anywhere this is the one `internal` rule */
 type Mm={ip:string;mask:string;acl?:Acl};let ck=0;type Sv={p:'icmp'|'tcp'|'udp';port?:number};
 const wl=(w?:string)=>w?mask2len(n2ip((~ip2n(w))>>>0)):32;const svcLines=new Set<string>(),R:string[]=[];
 const cls=(spec:string|undefined,w:string|undefined,x:Mm)=>{if(!spec||spec==='any')return;const ip=spec.replace(/^host /,''),len=spec.startsWith('host ')?32:wl(w);if(!isIp(ip)||len<=mask2len(x.mask)||netOf(ip,x.mask)!==netOf(x.ip,x.mask))return;const net=netOf(ip,len2mask(len));return {cidr:len===32?ip:`${net}/${len}`,net,len,rep:len===32?ip:n2ip(ip2n(net)+1)};};
 type Cl=NonNullable<ReturnType<typeof cls>>;const inCl=(ip:string,c:Cl)=>netOf(ip,len2mask(c.len))===c.net;
 const rest=(x:Mm,cs:Cl[])=>{const base=ip2n(netOf(x.ip,x.mask));for(let i=5;i<2**(32-mask2len(x.mask))-1;i++){const ip=n2ip(base+i);if(ip!==x.ip&&!cs.some(c=>inCl(ip,c)))return ip;}return n2ip(base+5);};
 const pass=(acl:Acl|undefined,src:string,dst:string,s:Sv,reply:boolean)=>!acl||evalAcl(acl,{src,dst,proto:s.p,...(!reply&&s.port?{dport:s.port}:s.p!=='icmp'&&!reply?{dport:40000}:{})}).permit;
 const svcName=(s:Sv)=>{if(s.p==='icmp')return 'application-default';const nm=s.port?`${s.p}-${s.port}`:`${s.p}-all`;const l=`set service ${nm} protocol ${s.p} port ${s.port??'1-65535'}`;if(!svcLines.has(l)){svcLines.add(l);L.push(l);}return nm;};
 const write=(A:string,B:string,src:string,dst:string,svs:Sv[],v:(s:Sv)=>boolean,withDeny:boolean,tag:string)=>{const vs=svs.map(v);
  if(vs.every(x=>x===vs[0])){if(vs[0]||withDeny)R.push(`set rulebase security rules ${A}-to-${B}-${tag} from ${A} to ${B} source ${src} destination ${dst} application any service any action ${vs[0]?'allow':'deny'}`);return;}
  svs.forEach((s,i)=>{if(vs[i]||withDeny)R.push(`set rulebase security rules ${A}-to-${B}-${tag}-${s.p}${s.port??''} from ${A} to ${B} source ${src} destination ${dst} application ${s.p==='icmp'?'ping':'any'} service ${svcName(s)} action ${vs[i]?'allow':'deny'}`);});};
 const pair=(A:string,B:string,a:Mm,b:Mm|undefined)=>{const es=[...(a.acl?.rules??[]),...(b?.acl?.rules??[])] as (AclRule&{proto?:string;dport?:number;srcWild?:string;dstWild?:string})[];
  const ports=(p:string)=>[...new Set(es.filter(e=>e.proto===p&&e.dport).map(e=>e.dport!))];const svs:Sv[]=[...ports('tcp').map(port=>({p:'tcp' as const,port})),...ports('udp').map(port=>({p:'udp' as const,port})),{p:'icmp'},{p:'tcp'},{p:'udp'}];
  const sC:Cl[]=[...(a.acl?.rules??[]).map(e=>cls(e.src,e.srcWild,a)),...(b?(b.acl?.rules??[]).map(e=>cls(e.dst,(e as {dstWild?:string}).dstWild,a)):[])].filter((x):x is Cl=>!!x);
  const tC:Cl[]=b?[...(a.acl?.rules??[]).map(e=>cls(e.dst,(e as {dstWild?:string}).dstWild,b)),...(b.acl?.rules??[]).map(e=>cls(e.src,e.srcWild,b))].filter((x):x is Cl=>!!x):[];
  const uniq=(cs:Cl[])=>[...new Map(cs.map(c=>[c.cidr,c])).values()].sort((x,y)=>y.len-x.len);const S=uniq(sC),T=uniq(tC);const sR=rest(a,S),tR=b?rest(b,T):'8.8.8.8';
  const v=(s0:string,t0:string)=>(s:Sv)=>pass(a.acl,s0,t0,s,false)&&(!b||pass(b.acl,t0,s0,s,true));const gen=(s:Sv)=>v(sR,tR)(s);
  for(const sc of [...S,undefined])for(const tc of [...T,undefined]){if(!sc&&!tc)continue;const s0=sc?.rep??sR,t0=tc?.rep??tR;const vv=v(s0,t0);if(svs.every(s=>vv(s)===gen(s)))continue; /* the same as the rest of the zone */
   write(A,B,sc?.cidr??'any',tc?.cidr??'any',svs,vv,true,`c${++ck}`);}
  return {svs,gen};};
 const pairs:{A:string;B:string;svs:Sv[];gen:(s:Sv)=>boolean}[]=[];
 const rIns=ins.filter(z=>!derivedZ.has(z)),toNet=zs.includes('untrust')&&!derivedZ.has('untrust');
 for(const A of rIns)for(const a of mem[A]){if(toNet)pairs.push({A,B:'untrust',...pair(A,'untrust',a,undefined)});for(const B of rIns)if(B!==A)for(const b of mem[B])pairs.push({A,B,...pair(A,B,a,b)});}
 L.push(...R);R.length=0; /* the host / network / port classes first: they decide before the zone-wide rules below */
 const allOpen=(x:{svs:Sv[];gen:(s:Sv)=>boolean})=>x.svs.every(s=>x.gen(s)),inP=pairs.filter(x=>x.B!=='untrust'),net=pairs.filter(x=>x.B==='untrust');
 const out=rIns.filter(A=>{const x=net.filter(y=>y.A===A);return x.length>0&&x.every(allOpen);});
 if(out.length)L.push(`set rulebase security rules inside-out from [ ${out.join(' ')} ] to untrust source any destination any application any service application-default action allow`);
 for(const x of net)if(!out.includes(x.A))write(x.A,'untrust','any','any',x.svs,x.gen,false,'rest');
 if(rIns.length>1&&inP.length&&inP.every(allOpen))R.push(`set rulebase security rules internal from [ ${rIns.join(' ')} ] to [ ${rIns.join(' ')} ] source any destination any application any service application-default action allow`);
 else for(const x of inP)write(x.A,x.B,'any','any',x.svs,x.gen,false,'rest');
 L.push(...[...new Set(R)]);
 if(n.nat?.overload&&outside)L.push(`set rulebase nat rules outbound from [ ${ins.join(' ')} ] to untrust source any destination any service any source-translation dynamic-ip-and-port interface-address interface ${cliName(d,outside)}`);
 return L;}
export const panosConfig=(d:Device)=>panosTree(panosCommitted(d));
/** PAN-OS lines that let one host reach the management VLAN: an address object and an allow rule from the host's zone to the VLAN 99 zone, with the
    zone names this firewall really has (`trust` / `mgmt` as the build types them, `vlanN` when the config came from elsewhere) */
export function panosAdmitLines(d:Device,src:string,dst:string):string[]{const L=panosCommitted(d);const ipOf=new Map<string,string>(),zoneOf=new Map<string,string>();
 for(const l of L){const m=l.match(/^set network interface ethernet \S+ layer3 (?:units (\S+) (?:tag \d+ )?)?ip (\S+)$/);if(m)ipOf.set(m[1]??l.split(' ')[4],m[2]);const z=l.match(/^set zone (\S+) network layer3 (\S+)$/);if(z)zoneOf.set(z[2],z[1]);}
 const zoneFor=(ip:string)=>{for(const [ifn,cidr] of ipOf){const [a,len]=cidr.split('/');const m=len2mask(Number(len));if(netOf(a,m)===netOf(ip,m))return zoneOf.get(ifn);}return undefined;};
 const a=`admit-${src.replace(/\./g,'-')}`;return ['configure',`set address ${a} ip-netmask ${src}/32`,`set rulebase security rules ${a}-to-mgmt from ${zoneFor(src)??'trust'} to ${zoneFor(dst)??'mgmt'} source ${a} destination any application any service any action allow`,'commit'];}
export function runPanos(b:Board,d:Device,session:CliSession,raw:string,rt?:NetRuntime):CliResult{
 const line=raw.trim().replace(/\s+/g,' ');const s:CliSession={...session,history:line?[...(session.history??[]),line].slice(-50):session.history};
 const out=(output:string,board=b,extra:Partial<CliResult>={}):CliResult=>({board,session:s,output,...extra});
 {const fw=panosFw(b,d,s as never,raw.trim().replace(/\s+/g,' '),rt);if(fw)return fw;}
 if(!line)return out('');
 const pr=panosPrompt(d,s);const caret=(tok:string,msg='Unknown command')=>`${' '.repeat(pr.length+1+Math.max(0,raw.indexOf(tok)))}^\n${msg}: ${tok}`;
 let m:RegExpMatchArray|null;
 if(s.mode!=='config'){
  if((m=line.match(/^set cli pager (on|off)$/i)))return {board:b,session:{...s,termLen:m[1].toLowerCase()==='off'?0:24},output:''};
  if(line==='configure')return {board:b,session:{...s,mode:'config',port:'',candidate:[...panosCommitted(d)]},output:'Entering configuration mode\n[edit]'};
  if(line==='show system info'&&specFor(d))return out(showVersionLines({...d}).join('\n'));
  if(line==='show system environmentals'){const e=envOf(b,d);return out(['-------- Thermal --------','Slot   Description                       Alarm   Degrees C   Min C   Max C','-----  --------------------------------  ------  ----------  ------  ------',...e.temps.map(t=>`1      Temperature @ ${t.name.padEnd(20)}   ${t.state==='ok'?'False':'True '}   ${t.value.toFixed(1).padStart(10)}  0.0     ${t.crit.toFixed(1)}`),'','-------- Fan Speed --------','Slot   Description              Alarm   RPMs   Min RPM',...e.fans.map(f=>`1      Fan #${f.slot} RPM                ${f.state==='ok'?'False':'True '}   ${String(f.rpm).padStart(5)}  1000`),'','-------- Power Supplies --------','Slot   Description              Alarm   Inserted',...e.psus.map(x=>`1      Power Supply #${x.slot} (${x.slot===1?'left':'right'})   ${x.state==='failed'?'True ':'False'}   ${x.state==='absent'||x.state==='blank'?'False':'True'}`),...(e.alarms.length?['','-------- Alarms --------',...e.alarms.map(a=>`${a.sev.toUpperCase()}: ${a.text}`)]:[])].join('\n'));}
  if(line==='show system environmentals'&&false){const h=hwOf(d);const t=h.temps;return out(['-------- Thermal --------','Slot   Description                       Alarm   Degrees C   Min C   Max C','-----  --------------------------------  ------  ----------  ------  ------',`1      Temperature @ inlet                False   ${t.inlet.toFixed(1).padStart(10)}  0.0     60.0`,`1      Temperature @ CPU                  False   ${t.cpu.toFixed(1).padStart(10)}  0.0     85.0`,`1      Temperature @ dataplane ASIC       False   ${t.asic.toFixed(1).padStart(10)}  0.0     90.0`,'','-------- Fan Speed --------','Slot   Description              Alarm   RPMs   Min RPM',...h.fans.map((f,i)=>`1      Fan #${i+1} RPM                ${f.ok===false?'True ':'False'}   ${String(f.rpm).padStart(5)}  1000`),'','-------- Power Supplies --------','Slot   Description              Alarm   Inserted',...h.psus.map((p,i)=>`1      Power Supply #${i+1} (${i?'right':'left'})   ${p.ok===false&&!p.blank?'True ':'False'}   ${p.blank?'False':'True'}`)].join('\n'));}
  if(line==='show license info'||line==='request license info')return out(showLicenseLines({...d}).join('\n'));
  if(line==='show system info')return out([`hostname: ${hostLabel(d)}`,`ip-address: ${(extOf(d) as {mgmt?:{ip?:string}}).mgmt?.ip??(extOf(d) as {panosMgmt?:Record<string,string>}).panosMgmt?.['ip-address']??ifNets(extOf(d))[0]?.ip??'unknown'}`,`netmask: ${(extOf(d) as {mgmt?:{mask?:string}}).mgmt?.mask??(extOf(d) as {panosMgmt?:Record<string,string>}).panosMgmt?.['netmask']??'255.255.255.0'}`,`mac-address: ${fmtMac(macFor(d.id,'mgmt'))}`,`time: ${new Date().toUTCString()}`,`uptime: ${uptimeOf(d).days} days, ${uptimeOf(d).h}:${String(uptimeOf(d).m).padStart(2,'0')}:00`,'family: 3200',`model: ${pidOf(d)}`,`serial: 0120010${serialOf(d,'').slice(0,5)}`,'sw-version: 10.2.7-h3','app-version: 8812-8612','threat-version: 8812-8612','operational-mode: normal'].join('\n'));
  if(line==='show interface all'){const n=extOf(d);const z=(n as {fwModel?:ZoneModel}).fwModel?.zones??{};const zoneOf=(k:string)=>Object.entries(z).find(([,x])=>x.members.includes(k))?.[0]??'';
   const phys=ports(d).map((p,i)=>{const st=portStat(b,d,p);return `${cliName(d,p).padEnd(20)}${String(16+i).padEnd(6)}${(st.state==='up'?`${st.speed>=1000?st.speed/1000+'G':st.speed}/full/up`:'ukn/ukn/down(autoneg)').padEnd(28)}${fmtMac(st.mac)}`;});
   const logical=ifNets(n).map(x=>`${pName(d,x.key).padEnd(20)}${String(16+ports(d).indexOf(x.key.split('.')[0])).padEnd(6)}default         ${String(x.key.includes('.')?x.key.split('.')[1]:0).padEnd(6)}${zoneOf(x.key).padEnd(18)}${x.ip}/${mask2len(x.mask)}`);
   return out(['total configured hardware interfaces: '+ports(d).length,'','name                id    speed/duplex/state            mac address','--------------------------------------------------------------------------------',...phys,'','aggregation groups: 0','','total configured logical interfaces: '+logical.length,'','name                id    vsys zone             forwarding               tag    address','------------------- ----- ---- ---------------- ------------------------ ------ ------------------',...logical].join('\n'));}
  if(/^show routing route( type static)?$/.test(line)){const rs=(rt?rt.routes(b,d.id):[]).filter(r=>!line.includes('static')||r.code.startsWith('S'));
   return out(['flags: A:active, ?:loose, C:connect, H:host, S:static, ~:internal, R:rip, O:ospf, B:bgp,','       Oi:ospf intra-area, Oo:ospf inter-area, O1:ospf ext-type-1, O2:ospf ext-type-2, E:ecmp, M:multicast','','','VIRTUAL ROUTER: default (id 1)','  ==========','destination                                 nexthop                                 metric flags      age   interface          next-AS',...rs.map(r=>`${`${r.prefix}/${mask2len(r.mask)}`.padEnd(44)}${(r.nextHop??(r.code==='L'?'0.0.0.0':ifNets(extOf(d)).find(x=>netOf(x.ip,x.mask)===r.prefix)?.ip??'0.0.0.0')).padEnd(40)}${String(r.code==='S'||r.code==='S*'?10:0).padEnd(7)}${('A '+(r.code==='C'?'C':r.code==='L'?'H':r.code.startsWith('S')?'S':r.code==='O'?'O':'B')).padEnd(11)}${r.code.startsWith('S')||r.code==='O'?String(1200):''.padEnd(5)} ${pName(d,r.iface??'').padEnd(18)}`),`total routes shown: ${rs.length}`].join('\n'));}
  /* cli-vendors-3/5: PAN-OS (legacy routing engine) protocol shows, from the engine's OSPF / BGP state */
  if(line==='show routing protocol ospf neighbor'){const ns=(rt?.ospfNeighbors(b,d.id)??[]) as {routerId:string;neighbor:string;iface:string;state:string;priority?:number;address?:string}[];const o=extOf(d).ospf;
   return out(['  Options: 0x80:reserved, O:Opaque-LSA capability, DC:demand circuits, EA:External-Attribute LSA capability,','           N/P:NSSA option, MC:multicase, E:AS external LSA capability, T:TOS capability',...ns.flatMap(x=>['  ==========',`  virtual router:                default`,`  neighbor address:              ${x.address??x.neighbor}`,'  local address binding:         0.0.0.0','  type:                          dynamic',`  status:                        ${x.state.split('/')[0].toLowerCase()}`,`  neighbor router ID:            ${x.routerId}`,`  area id:                       ${String(o?.networks[0]?.area??0).includes('.')?o!.networks[0].area:[24,16,8,0].map(k=>(Number(o?.networks[0]?.area??0)>>>k)&255).join('.')}`,`  neighbor priority:             ${x.priority??1}`,'  lsa request pending:           0','  local interface:               '+pName(d,resolveIf(d,x.iface)??x.iface)])].join('\n'));}
  if(line==='show routing protocol bgp summary'){const bg=extOf(d).bgp;if(!bg)return out('');let rows:{peer:string;state:string}[]=[];try{rows=rt?bgpNeighbors(b,d.id) as typeof rows:[];}catch{rows=[];}
   return out([`  virtual router:                default`,`  router id:                     ${bg.routerId??'0.0.0.0'}`,`  local AS number:               ${bg.asn}`,'  Local members:','  peer group:                    FABRIC',...bg.neighbors.map((x,i)=>`  peer:                          P${i+1}, AS ${x.remoteAs}, ${rows.find(r=>r.peer===x.ip)?.state??'Active'}, IP ${x.ip}`)].join('\n'));}
  if(line==='show vpn ike-sa')return out(V.panosIkeSa(b,d,rt));if(line==='show vpn ipsec-sa')return out(V.panosIpsecSa(b,d,rt));
  if(line==='show vpn flow'){const r=V.sas(b,d,rt);return out([`total tunnels configured:                                    ${r.length}`,`filter - type IPSec, state any`,'','total IPSec tunnel configured:                               '+r.length,'total IPSec tunnel shown:                                    '+r.length,'','id      name                     state   monitor local-ip        peer-ip         tunnel-i/f','-----------------------------------------------------------------------------------------------',...r.map((x,i)=>`${String(i+1).padEnd(7)} ${x.name.padEnd(24)} ${(x.state==='up'?'active':'init').padEnd(7)} off     ${(x.cfg.local.startsWith('ip:')?x.cfg.local.slice(3):extOf(d).ifaces?.[x.cfg.local]?.ip??'').padEnd(15)} ${x.peer.padEnd(15)} ${x.cfg.kind==='vti'?x.cfg.name:'-'}`)].join('\n'));}
  if(line==='show high-availability state'||line==='show high-availability all')return out(V.panosHaState(b,d,rt));
  /* v49: `show log traffic` from the firewall's sessions (zone + matched rule), `show log system` from commits and platform events */
  if(/^show log traffic( direction equal backward)?$/.test(line)){const ss=sessionsOf(rt,d.id);const fm=(extOf(d) as {fwModel?:ZoneModel}).fwModel;const zoneOf=(k:string)=>Object.entries(fm?.zones??{}).find(([,z])=>z.members.includes(k))?.[0]??'';const ts=(i:number)=>new Date(Date.now()-(ss.length-i)*7000).toISOString().replace('T',' ').slice(0,19).replace(/-/g,'/');
   const ruleOf=(x:Sess)=>{const c=(a:string)=>{if(/^any$/.test(a))return true;const p=parseCidr(fm?.addresses[a]??a);return p?netOf(x.dst,p.mask)===netOf(p.ip,p.mask):false;};return (fm?.policies??[]).find(p=>!p.disabled&&p.from.some(z=>z==='any'||z===zoneOf(x.ingress))&&p.dst.some(c))?.name??'intrazone-default';};
   return out(['Time                App             From            Src Port  Source','Rule            Action          To              Dst Port  Destination','                Src User        Dst User        End Reason','====================================================================================================',
    ...ss.slice(-40).flatMap((x,i)=>[`${ts(i)} ${(x.proto==='icmp'?'ping':x.dport===443?'ssl':x.dport===80?'web-browsing':x.dport===53?'dns':x.proto).padEnd(15)} ${zoneOf(x.ingress).padEnd(15)} ${String(x.sport??0).padEnd(9)} ${x.src}`,`${ruleOf(x).padEnd(15)} allow           ${''.padEnd(15)} ${String(x.dport??0).padEnd(9)} ${x.dst}`,`                ${''.padEnd(15)} ${''.padEnd(15)} aged-out`])].join('\n')+(ss.length?'':'\n(no traffic logs yet — generate traffic through the firewall, e.g. ping from a host behind it)'));}
  if(/^show log system( direction equal backward)?$/.test(line)){const ev=[`${new Date().toISOString().slice(0,10).replace(/-/g,'/')} 09:00:00 general    informational  general  0 PAN-OS started`,...((extOf(d) as {panosCommits?:number}).panosCommits?[`${new Date().toISOString().slice(0,10).replace(/-/g,'/')} 09:30:00 general    informational  commit   0 Commit job succeeded for user admin`]:[]),...P.envSyslog(b,d).map(l=>`${new Date().toISOString().slice(0,10).replace(/-/g,'/')} 09:45:00 hw         critical       env      0 ${l.replace(/^%[^:]+: /,'')}`)];
   return out(['Time                Type       Severity       Subtype  Object Description','===============================================================================',...ev].join('\n'));}
  if(/^show session all$/.test(line)){const ss=sessionsOf(rt,d.id);return out(['--------------------------------------------------------------------------------','ID          Application    State   Type Flag  Src[Sport]/Zone/Proto (translated IP[Port])','Vsys                                          Dst[Dport]/Zone (translated IP[Port])','--------------------------------------------------------------------------------',...ss.map((x,i)=>`${String(100+i).padEnd(12)}${(x.proto==='icmp'?'ping':x.dport===80?'web-browsing':x.dport===443?'ssl':x.dport===53?'dns':x.proto).padEnd(15)}ACTIVE  FLOW  ${extOf(d).nat?.overload?'NS':'  '}   ${x.src}[${x.sport??0}]/${zoneFor(d,x.ingress)}/${({icmp:1,tcp:6,udp:17} as Record<string,number>)[x.proto]}\nvsys1                                         ${x.dst}[${x.dport??0}]/${zoneForIp(d,x.dst)}`)].join('\n'));}
  if(line==='show running security-policy'){const fm=(extOf(d) as {fwModel?:ZoneModel}).fwModel;return out((fm?.policies??[]).map(p=>`"${p.name}; index: 1" {\n        from ${p.from.join(',')};\n        source [ ${p.src.join(' ')} ];\n        to ${p.to.join(',')};\n        destination [ ${p.dst.join(' ')} ];\n        application/service [ ${p.svc.join(' ')} ];\n        action ${p.action};\n        terminal yes;\n}`).join('\n\n')+'\n\n"intrazone-default; index: 2" {\n        action allow;\n}\n\n"interzone-default; index: 3" {\n        action deny;\n}');}
  if(line==='show running nat-policy'){const fm=(extOf(d) as {fwModel?:ZoneModel}).fwModel;const rules=fm?.natRules??[];return out(rules.length?rules.map(r=>`"${r.name}; index: 1" {\n        nat-type ipv4;\n        from ${r.from.join(',')};\n        source [ ${r.src.join(' ')} ];\n        to ${r.to.join(',')};\n        to-interface  ;\n        destination [ any ];\n        service 0:any/any/any;\n        translate-to "src: ${pName(d,r.iface)} (${ifNets(extOf(d)).find(x=>x.key===r.iface)?.ip??''}) (dynamic-ip-and-port) (pool idx: 1)";\n        terminal no;\n}`).join('\n\n'):'(no NAT policies configured)');}
  if(line==='show admins all'||line==='show admins'){const us=extOf(d).users??[];const list=us.length?us:[{name:'admin',privilege:15}];return out(['Admin               From            Type    Session-start         Idle-for  Role',`--------------------------------------------------------------------------------`,...list.map(u=>`${u.name.padEnd(20)}${'console'.padEnd(16)}${'CLI'.padEnd(8)}${new Date().toISOString().slice(11,19).padEnd(22)}00:00:00  ${(u.privilege??15)>=15?'superuser':'superreader'}`)].join('\n'));}
  if((m=line.match(/^test security-policy-match from (\S+) to (\S+) source (\S+) destination (\S+)(?: protocol (\d+))?(?: destination-port (\d+))?/))){const fm=(extOf(d) as {fwModel?:ZoneModel}).fwModel;const proto=m[5]==='6'?'tcp':m[5]==='17'?'udp':'icmp';const dp=m[6]?Number(m[6]):undefined;
   const hit=(fm?.policies??[]).find(p=>!p.disabled&&(p.from.includes('any')||p.from.includes(m![1]))&&(p.to.includes('any')||p.to.includes(m![2]))&&p.src.some(x=>{const w=wildRule(x,fm!.addresses);return w&&inNet(w,m![3],'255.255.255.255');})&&p.dst.some(x=>{const w=wildRule(x,fm!.addresses);return w&&inNet(w,m![4],'255.255.255.255');})&&p.svc.flatMap(svcOf).some(sv=>sv.proto==='ip'||sv.proto===proto&&(sv.dport===undefined||sv.dport===dp)));
   return out(hit?`"${hit.name}; index: 1" {\n        from ${hit.from.join(',')};\n        source [ ${hit.src.join(' ')} ];\n        to ${hit.to.join(',')};\n        destination [ ${hit.dst.join(' ')} ];\n        application/service [ ${hit.svc.join(' ')} ];\n        action ${hit.action};\n        terminal yes;\n}`:m[1]===m[2]?'"intrazone-default; index: 2" {\n        action allow;\n}':'"interzone-default; index: 3" {\n        action deny;\n}');}
  if((m=line.match(/^ping(?: source (\S+))?(?: count (\d+))? host (\S+)$/))){if(!rt)return out('% network engine not loaded');const c=Number(m[2]??5);const r=rt.ping(b,d.id,m[3],{count:c,...(m[1]?{source:m[1]}:{})});const reps=((r as {replies?:Reply[]}).replies)??[];const good=reps.filter(x=>x.type==='echo-reply');
   return out([`PING ${m[3]} (${m[3]})${m[1]?` from ${m[1]}`:''} 56(84) bytes of data.`,...good.map((x,i)=>`64 bytes from ${m![3]}: icmp_seq=${i+1} ttl=${x.ttl??64} time=${(x.rtt??1).toFixed(2)} ms`),'',`--- ${m[3]} ping statistics ---`,`${c} packets transmitted, ${good.length} received, ${Math.round((c-good.length)/c*100)}% packet loss, time ${c*1000-1000}ms`].join('\n'),b,{events:r.events});}
  if((m=line.match(/^traceroute(?: source \S+)? host (\S+)$/))){if(!rt)return out('% network engine not loaded');const r=rt.traceroute(b,d.id,m[1]);return out([`traceroute to ${m[1]} (${m[1]}), 30 hops max, 60 byte packets`,...hopsFrom(r.output,r.events,r).map((h,i)=>` ${i+1}  ${h?`${h} (${h})  0.${400+i*90} ms`:'* * *'}`)].join('\n'),b,{events:r.events});}
  if(line==='show arp all'){const a=rt?.arp(b,d.id)??[];return out(['maximum of entries supported :      2500','default timeout:                    1800 seconds',`total ARP entries in table :        ${a.length}`,'','status: s - static, c - complete, e - expiring, i - incomplete','','interface         ip address      hw address        port              status   ttl','--------------------------------------------------------------------------------',...a.map(e=>`${pName(d,e.iface).padEnd(18)}${e.ip.padEnd(16)}${fmtMac(e.mac).padEnd(18)}${pName(d,e.iface).padEnd(18)}c        ${1800-e.age*60}`)].join('\n'));}
  if(/^show config running/.test(line)){const txt=panosTree(panosCommitted(d));return out(txt||`deviceconfig {\n  system {\n    hostname ${hostLabel(d)};\n  }\n}`);}
  if(/^show dhcp server lease/.test(line))return out(['interface: "all"',...b.devices.filter(x=>x.net?.lease&&(extOf(d).dhcpPools??[]).some(p=>p.network&&netOf(x.net!.lease!.ip,p.mask)===p.network)).map(x=>`${x.net!.lease!.ip.padEnd(16)}${fmtMac(macFor(x.id,'Cu1')).padEnd(18)}${hostLabel(x).padEnd(14)}committed  86400`)].join('\n'));
  if(line==='show system resources')return out(`top - ${new Date().toTimeString().slice(0,8)} up ${uptimeOf(d).days} days,  1 user,  load average: 0.21, 0.18, 0.15\nTasks: 248 total,   1 running, 247 sleeping\n%Cpu(s):  2.1 us,  1.4 sy,  0.0 ni, 96.5 id\nMiB Mem :  16384.0 total,   9420.0 free,   4112.0 used,   2852.0 buff/cache`);
  if(line==='show system disk-space')return out('Filesystem      Size  Used Avail Use% Mounted on\n/dev/sda2       7.9G  3.8G  3.7G  51% /\n/dev/sda5        24G  4.2G   19G  19% /opt/pancfg\n/dev/sda6        48G  6.1G   40G  14% /opt/panrepo');
  if(line==='show system software status')return out(`Slot 1 (${pidOf(d)}):\n  SW Version: 10.2.7-h3 (Running, Active)\n  App-ID    : 8812-8612 (Installed)`);
  if(line==='show interface hardware'){return out(['total configured hardware interfaces: '+ports(d).length,'name                id    speed/duplex/state            mac address','--------------------------------------------------------------------------------',...ports(d).map((p,i)=>{const st=portStat(b,d,p);return `${cliName(d,p).padEnd(20)}${String(16+i).padEnd(6)}${(st.state==='up'?`${st.speed>=1000?st.speed/1000+'G':st.speed}/full/up`:'ukn/ukn/down(autoneg)').padEnd(28)}${fmtMac(st.mac)}`;})].join('\n'));}
  if(line==='show interface logical'){const n=extOf(d),z=(n as {fwModel?:ZoneModel}).fwModel?.zones??{},zoneOf2=(k:string)=>Object.entries(z).find(([,x])=>x.members.includes(k))?.[0]??'';return out(['name                id    vsys zone             address',...ifNets(n).map((x,i)=>`${pName(d,x.key).padEnd(20)}${String(16+i).padEnd(6)}1    ${zoneOf2(x.key).padEnd(17)}${x.ip}/${mask2len(x.mask)}`)].join('\n'));}
  if(line==='show interface management'){const mg=(extOf(d) as {mgmt?:{ip?:string;mask?:string;gateway?:string}}).mgmt;return out(['-------------------------------------------------------------------------------','Name: Management Interface','Link status:','  Runtime link speed/duplex/state: 1000/full/up',`Ip address: ${mg?.ip??'192.168.1.1'}`,`Netmask: ${mg?.mask??'255.255.255.0'}`,`Default gateway: ${mg?.gateway??'0.0.0.0'}`,`MAC address: ${fmtMac(macFor(d.id,'mgmt'))}`].join('\n'));}
  if((m=line.match(/^show interface (ethernet\S+)$/))){const p=resolveIf(d,m[1]);if(!p)return out(`Server error : interface ${m[1]} not found`);const st=portStat(b,d,p),c=extOf(d).ifaces?.[p];return out([`Interface: ${cliName(d,p)}`,`  Link status: ${st.state==='up'&&!d.disabled.includes(p)?'up':'down'}`,`  MAC address: ${fmtMac(st.mac)}`,`  IPv4 address: ${c?.ip?`${c.ip}/${mask2len(c.mask!)}`:'unassigned'}`].join('\n'));}
  if(line==='show routing summary'){const rs=rt?rt.routes(b,d.id):[];return out([`VIRTUAL ROUTER: default (id 1)`,`  All routes         : ${rs.length}`,`  Connected routes   : ${rs.filter(r=>r.code==='C').length}`,`  Static routes      : ${rs.filter(r=>r.code.startsWith('S')).length}`,`  OSPF routes        : ${rs.filter(r=>r.code.startsWith('O')).length}`,`  BGP routes         : ${rs.filter(r=>r.code==='B').length}`].join('\n'));}
  if(line==='show routing fib'){const rs=(rt?rt.routes(b,d.id):[]).filter(r=>r.code!=='L');return out(['VIRTUAL ROUTER: default (id 1)','id      destination             nexthop            flags  interface          mtu',...rs.map((r,i)=>`${String(i+1).padEnd(8)}${`${r.prefix}/${mask2len(r.mask)}`.padEnd(24)}${(r.nextHop??'0.0.0.0').padEnd(19)}u      ${pName(d,r.iface??'').padEnd(19)}1500`)].join('\n'));}
  if(line==='show routing protocol bfd summary'){const bs=rt?.bfdNeighbors?.(b,d.id)??[];return out(['Session-Id  Interface          Peer-IP            State',...bs.map((x,i)=>`${String(i+1).padEnd(12)}${pName(d,x.iface).padEnd(19)}${x.neighborIp.padEnd(19)}${x.state}`)].join('\n'));}
  if(line==='show mac all')return out('maximum of entries supported :      32768\ntotal MAC entries in table :        0');
  if(line==='show lldp neighbors all'){const cbs=b.cables.filter(c=>c.a.device===d.id||c.b.device===d.id);return out(['Local Interface     Peer Hostname        Peer Interface',...cbs.flatMap(c=>{const me=c.a.device===d.id?c.a:c.b,pe=c.a.device===d.id?c.b:c.a,pd=b.devices.find(x=>x.id===pe.device);return pd&&portStat(b,d,me.port).state==='up'?[`${cliName(d,me.port).padEnd(20)}${hostLabel(pd).padEnd(21)}${cliName(pd,pe.port)}`]:[];})].join('\n'));}
  if(line==='show vlan all')return out('name            interface                 virtual-interface\n--------------  ------------------------  -----------------');
  if(line==='show zone all'){const zs=Object.entries((extOf(d) as {fwModel?:ZoneModel}).fwModel?.zones??{});return out(zs.map(([nm,z])=>`Zone: ${nm}   Interfaces: ${z.members.map(k=>pName(d,k)).join(', ')}`).join('\n')||'(no zones)');}
  if(line==='show session info'){const ss=sessionsOf(rt,d.id).length;return out(['--------------------------------------------------------------------------------',`Number of sessions supported:                   262142`,`Number of allocated sessions:                   ${ss}`,`Packet rate:                                    ${ss*8}/s`,`Throughput:                                     ${ss*64} kbps`,'--------------------------------------------------------------------------------'].join('\n'));}
  if(line==='show vpn tunnel'||line==='show vpn gateway')return runPanos(b,d,session,'show vpn flow',rt);
  if(line==='show ntp'){const svs=extOf(d).services?.ntp?.servers??[];return out(`NTP state:\n    NTP synched to ${svs[0]??'local CMOS clock'}\n    Configured servers: ${svs.join(', ')||'none'}`);}
  if(line==='show clock')return out(new Date().toUTCString());
  if(line==='show jobs all')return out('Enqueued              ID     Type    Status Result Completed\n--------------------------------------------------------------------------\n09:00:00               1   AutoCom       FIN     OK 09:00:12');
  if(line==='show counter global')return out('Global counters:\nElapsed time since last sampling: 12.400 seconds\nname                                   value     rate severity  category  aspect    description\n------------------------------------------------------------------------------------------------\npkt_recv                                1420        2 info      packet    pktproc   Packets received\npkt_sent                                1418        2 info      packet    pktproc   Packets transmitted');
  if(/^(exit|quit)$/.test(line))return out('');
  return out(caret(line.split(' ')[0]));
 }
 // configuration mode: candidate set statements, applied on commit
 const cand=s.candidate??[...panosCommitted(d)];
 const keep=(c:string[],output:string,extra:Partial<CliSession>={}):CliResult=>({board:b,session:{...s,candidate:c,...extra},output});
 /* `set mgt-config users X password` asks for the password twice, as PAN-OS does (it is never typed on the command line there); the candidate keeps it
    inline and every display shows its hash (checker round 2: guidance taught the bare line, which the lab refused) */
 {const pw=(s as {panosPw?:{user:string;first?:string}}).panosPw;if(pw){const v=raw.trim();if(pw.first===undefined)return keep(cand,'Confirm password : ',{panosPw:{...pw,first:v}} as never);
  if(v!==pw.first)return keep(cand,'Passwords do not match\n[edit]',{panosPw:undefined} as never);const st=`set mgt-config users ${pw.user} password ${v}`;return keep([...cand.filter(l=>l!==st&&!supersedes(st,l)),st],'[edit]',{panosPw:undefined} as never);}
  if((m=line.match(/^set mgt-config users (\S+) password$/)))return keep(cand,'Enter password   : ',{panosPw:{user:m[1]}} as never);}
 if((m=line.match(/^set (.+)$/))){const st=panosLeaseLine(`set ${m[1]}`);if(!/^set (deviceconfig|network|zone|rulebase|mgt-config|shared|address|service|profiles)\b/.test(st))return keep(cand,caret(m[1].split(' ')[0],'Invalid syntax'));
  if(/^set deviceconfig /.test(st)&&!DEVCFG.test(st))return keep(cand,caret(st.split(' ').slice(2).find(w=>!/^(system|setting|high-availability)$/.test(w))??'deviceconfig','Invalid syntax'));
  return keep([...cand.filter(l=>l!==st&&!supersedes(st,l)),st],'[edit]');}
 if((m=line.match(/^delete (.+)$/))){const pfx=panosLeaseLine(`set ${m[1]}`); /* the bare lease form deletes the stored option form */const loDel=pfx.match(/^set network interface (?:loopback units (loopback\.\d+)(?: ip)?|ethernet (\S+) layer3(?: ip)?)$/);const ifTarget=loDel?.[1]??loDel?.[2];const loOspfRe=ifTarget?new RegExp(`^set network virtual-router \\S+ protocol ospf area \\S+ interface ${ifTarget.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')}\\b`):undefined;const next=cand.filter(l=>!(l===pfx||l.startsWith(pfx+' ')||(loOspfRe?.test(l)??false)));const idem=/^set (network (interface (loopback|ethernet)|virtual-router \S+ (interface loopback|protocol ospf|routing-table ip static-route))|deviceconfig system (ip-address|netmask|default-gateway))\b/.test(pfx);return keep(next,next.length===cand.length&&!idem?'Invalid syntax.\n[edit]':'[edit]');}
 if(line==='show'||line==='show config candidate')return keep(cand,panosTree(cand)+'\n[edit]');
 if(line==='validate full'||line==='commit check'){const r=compilePanos(d,cand);return keep(cand,r.ok?'Validate job enqueued with jobid 3\nValidation succeeded.\n[edit]':`Validation Error:\n${r.err}\nValidation failed.\n[edit]`);}
 if(line==='commit'){const r=compilePanos(d,cand);if(r.ok){const nextName=r.hostname??d.name;(r.net as {panosSig?:string}).panosSig=cfgSig(r.net,{...d,name:nextName,disabled:r.disabled});const was=(d.net as {panosEver?:{sec?:boolean;nat?:boolean}}|undefined)?.panosEver;(r.net as {panosEver?:{sec:boolean;nat:boolean}}).panosEver={sec:!!was?.sec||cand.some(l=>/^set rulebase security /.test(l)),nat:!!was?.nat||cand.some(l=>/^set rulebase nat /.test(l))};} /* once rules existed, deleting them all is a lockdown, not a blank (checker round 4) */if(!r.ok)return keep(cand,`Commit job 7 is in progress. Use Ctrl+C to return to command prompt\n...0%\nValidation Error:\n${r.err}\nCommit failed\n[edit]`);
  return {board:patchDevice(b,d.id,{net:r.net,name:r.hostname??d.name,disabled:r.disabled}),session:{...s,candidate:cand},output:'Commit job 7 is in progress. Use Ctrl+C to return to command prompt\n....5%.....30%...........70%.......99%.......100%\nConfiguration committed successfully\n\n[edit]'};}
 if(/^revert config$/.test(line))return keep([...panosCommitted(d)],'Candidate configuration reverted to running.\n[edit]');
 /* v45 MOP restore points: named configuration snapshots (`save config to FILE` saves the candidate; `load config from FILE` replaces the candidate; commit applies) */
 {const files=((extOf(d) as {panosFiles?:Record<string,string[]>}).panosFiles??{});
  if((m=line.match(/^save config to (\S+)$/))){if(!/^[\w.\-]+$/.test(m[1]))return keep(cand,caret(m[1],'Invalid syntax'));return {board:patchDevice(b,d.id,{net:{...(d.net??{}),panosFiles:{...files,[m[1]]:[...cand]}} as never}),session:{...s,candidate:cand},output:`Config saved to ${m[1]}\n[edit]`};}
  if((m=line.match(/^load config from (\S+)$/))){const f=files[m[1]];if(!f)return keep(cand,`Server error : ${m[1]} file not found\nTip: no snapshot was saved. Run the pre-check first: save config to ${m[1]}\n[edit]`);return keep([...f],`Config loaded from ${m[1]}\n[edit]`);}}
 if(/^(exit|quit)$/.test(line)){const dirty=cand.join('\n')!==panosCommitted(d).join('\n');return {board:b,session:{...s,mode:'exec',candidate:undefined},output:dirty?'There are uncommitted changes. Exit anyway? (y or n) y\nExiting configuration mode':'Exiting configuration mode'};}
 if((m=line.match(/^run (.+)$/))){const r=runPanos(b,d,{...s,mode:'exec'},m[1],rt);return {...r,session:{...s,candidate:cand}};}
 return keep(cand,caret(line.split(' ')[0],'Invalid syntax'));
}
/** deviceconfig paths this PAN-OS model applies (anything else is refused like the real parser). */
const DEVCFG=/^set deviceconfig (system (hostname \S+|ip-address \S+|netmask \S+|default-gateway \S+|domain \S+|timezone \S+|login-banner .+|dns-setting servers (primary|secondary) \S+|ntp-servers (primary|secondary)-ntp-server ntp-server-address \S+|snmp-setting (access-setting version v2c snmp-community-string \S+|snmp-system (location|contact) .+)|service disable-(ssh|telnet|http|https|snmp) (yes|no)|permitted-ip \S+)|high-availability .+|setting management (idle-timeout|max-rows-in-csv-export) \S+)$/;
/** Single-valued leaves replace their earlier value (ip lists, hostnames, actions …). */
function supersedes(nw:string,old:string){const u=nw.match(/^set mgt-config users (\S+) (?:password|phash) /);if(u&&(old.startsWith(`set mgt-config users ${u[1]} password `)||old.startsWith(`set mgt-config users ${u[1]} phash `)))return true; /* one password per admin: a new one (or its hash) replaces the old (checker round 2) */
 const dl=nw.match(/^(set network dhcp interface \S+ server )(?:option )?lease /);if(dl&&new RegExp(`^${dl[1].replace(/[.*+?^${}()|[\]\\/]/g,'\\$&')}(?:option )?lease `).test(old))return true;
 const single=/^(set deviceconfig system (hostname|ip-address|netmask|default-gateway) |set deviceconfig system dns-setting servers (primary|secondary) |set network interface ethernet \S+ (link-state|comment) )/;const m=nw.match(single);return Boolean(m&&old.startsWith(m[0]));}
const pName=(d:Device,key:string)=>{if(!key)return '';const [p,s]=key.split('.');const base=ports(d).includes(p)?cliName(d,p):p;return s?`${base}.${s}`:base;};
const zoneFor=(d:Device,ifName:string)=>{const fm=(extOf(d) as {fwModel?:ZoneModel}).fwModel;const key=resolveIf(d,ifName.split('.')[0]);return Object.entries(fm?.zones??{}).find(([,z])=>z.members.some(k=>k===key||k===ifName))?.[0]??'';};
const zoneForIp=(d:Device,ip:string)=>{const fm=(extOf(d) as {fwModel?:ZoneModel}).fwModel;const x=ifNets(extOf(d)).find(i=>netOf(ip,i.mask)===netOf(i.ip,i.mask));if(x)return Object.entries(fm?.zones??{}).find(([,z])=>z.members.includes(x.key))?.[0]??'';const r=(extOf(d).routes??[]).find(rr=>rr.mask==='0.0.0.0');const k=r&&ifNets(extOf(d)).find(i=>netOf(r.nextHop,i.mask)===netOf(i.ip,i.mask))?.key;return Object.entries(fm?.zones??{}).find(([,z])=>k&&z.members.includes(k))?.[0]??'';};
/** Split one-line multi-attribute statements (rules, NAT, static routes) into one statement per attribute, as PAN-OS displays them. */
function explode(l:string):string[]{const m=l.match(/^(set (?:rulebase (?:security|nat) rules \S+|network virtual-router \S+ routing-table ip static-route \S+) )(.+)$/);if(!m)return [l];const t=ptok(m[2]);const out:string[]=[];
 for(let i=0;i<t.length;i++){if(t[i]==='source-translation'){out.push(m[1]+t.slice(i).join(' '));break;}if(t[i]==='nexthop'&&t[i+1]==='ip-address'){out.push(`${m[1]}nexthop ip-address ${t[i+2]}`);i+=2;continue;}if(i+1<t.length){out.push(`${m[1]}${t[i]} ${t[i+1]}`);i++;}else out.push(m[1]+t[i]);}return out;}
/** PAN-OS keeps only a hash of an admin password and shows that (`phash`), never the password (checker round 1): an illustrative SHA-crypt-style string
    derived from the password, so the same password shows the same hash */
const phash=(pw:string)=>{let h=0x811c9dc5;const out:string[]=[];const al='./0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';for(let i=0;i<51;i++){h=Math.imul(h^(pw.charCodeAt(i%Math.max(1,pw.length))+i),16777619)>>>0;out.push(al[h%64]);}return '$5$'+out.slice(0,8).join('')+'$'+out.slice(8).join('');};
function panosTree(lines0:string[]):string{type T={kids:Map<string,T>;leaves:string[]};const root:T={kids:new Map(),leaves:[]};const lines=lines0.map(l=>l.replace(/^(set mgt-config users \S+) password (\S+)$/,(_,a:string,pw:string)=>`${a} phash ${phash(pw)}`)).flatMap(explode);
 for(const l of lines){const t=ptok(l).slice(1);const path=t.slice(0,-1),leaf=t.at(-1)!;let n=root;for(const p of path){let k=n.kids.get(p);if(!k){k={kids:new Map(),leaves:[]};n.kids.set(p,k);}n=k;}n.leaves.push(leaf);}
 const out:string[]=[];const walk=(n:T,ind:string)=>{for(const [k,v] of n.kids){if(!v.kids.size&&v.leaves.length===1){out.push(`${ind}${k} ${v.leaves[0]};`);continue;}out.push(`${ind}${k} {`);for(const l of v.leaves)out.push(`${ind}  ${l};`);walk(v,ind+'  ');out.push(`${ind}}`);}};walk(root,'');return out.join('\n');}
/** Parse committed PAN-OS set statements into NetConfig. */
const ospfTmp:{rid?:string;on?:boolean;orig?:boolean;ifs:{area:string;ifn:string;passive:boolean}[]}={ifs:[]};
/* PAN-OS BGP (virtual router): enable, router-id, local-as, peer-group/peer (peer-address, peer-as), redist-rules for the prefixes it advertises */
const bgpTmp:{on?:boolean;rid?:string;as?:number;peers:Record<string,{ip?:string;as?:number;off?:boolean}>;nets:string[]}={peers:{},nets:[]};
export function compilePanos(d:Device,lines:string[]):{ok:true;net:NetExt;hostname?:string;disabled:string[]}|{ok:false;err:string}{
 const n=cloneNet(d) as NetExt&{panos?:string[];panosPermittedIps?:string[];panosProfilePermitted?:Record<string,string[]>};n.panos=lines.map(panosLeaseLine);n.panosPermittedIps=[];n.panosProfilePermitted={};n.saved=true;n.startup='(PAN-OS running configuration)';
 delete n.loopbacks;
 for(const p of ports(d)){const c=n.ifaces?.[p];if(c){delete c.ip;delete c.mask;delete c.sub;delete c.description;delete c.ospfArea;}}
 delete (n as {panosMgmt?:unknown}).panosMgmt;
 let hostname:string|undefined;const zones:ZoneModel['zones']={};const profiles:Record<string,string[]>={};const ifProfile:Record<string,string>={};const rules:Record<string,Record<string,string>>={};const ruleOrder:string[]=[];const nats:Record<string,Record<string,string>>={};const natOrder:string[]=[];
 const addresses:Record<string,string>={};const panRanges:Record<string,string[]>={},panFqdn:Record<string,string>={},panAgrp:Record<string,string[]>={},panSgrp:Record<string,string[]>={},panSvcPorts:Record<string,string[]>={};const routes:{prefix:string;mask:string;nextHop:string}[]=[];const dhcp:Record<string,Record<string,string>>={};const users:{name:string;privilege:number;secret?:string}[]=[];const disabled=new Set<string>();
 n.services??={};const sv=n.services;sv.ssh={enabled:true,version:2};let ntp:string[]=[];const syslog:string[]=[];const comm:string[]=[];const dnsS:string[]=[];
 const haLines:string[]=[];const vulnProf:Record<string,{exceptions:string[];actions:string[];alertOnly?:boolean}>={};const svcObj:Record<string,{proto:'tcp'|'udp';port:number}>={};const ifProfileExtra:Record<string,string[]>={};const ikeProf:Record<string,Record<string,string>>={},espProf:Record<string,Record<string,string>>={};const ikeGw:Record<string,{psk?:string;ver?:1|2;prof?:string;local?:string;localIp?:string;peer?:string}>={};const ipsecT:Record<string,{gw?:string;prof?:string;ifn?:string;off?:boolean;proxy:Record<string,{local?:string;remote?:string}>}>={};const tunUnits:Record<string,{ip?:string;mask?:string;profile?:string;mtu?:number}>={};const l2ports=new Set<string>();const l2units:Record<string,{parent:string;tag:number}>={};const vlansTmp:Record<string,{members:string[];vif?:string}>={};const vlanIfs:Record<string,{ip?:string;mask?:string;profile?:string}>={};const l2zone:Record<string,string[]>={};
 const errs:string[]=[];const keyFor=(nm:string)=>{if(/^vlan\.\d+$/.test(nm))return nm;if(/^tunnel\.\d+$/.test(nm))return `tun:${nm}`;const [p,s]=nm.split('.');const slot=resolveIf(d,p);return slot?(s?`${slot}.${s}`:slot):undefined;};
 for(const l of lines){const t=ptok(l).slice(1);const j=t.join(' ');let m:RegExpMatchArray|null;
  if((m=j.match(/^deviceconfig system hostname (\S+)$/)))hostname=m[1];
  else if((m=j.match(/^deviceconfig system dns-setting servers (primary|secondary) (\S+)$/)))dnsS.push(m[2]);
  else if((m=j.match(/^deviceconfig system ntp-servers (primary|secondary)-ntp-server ntp-server-address (\S+)$/)))ntp.push(m[2]);
  else if((m=j.match(/^deviceconfig system snmp-setting access-setting version v2c snmp-community-string (\S+)$/)))comm.push(m[1]);
  else if((m=j.match(/^deviceconfig system service disable-ssh (yes|no)$/)))sv.ssh={enabled:m[1]==='no',version:2};
  else if((m=j.match(/^deviceconfig system permitted-ip (.+)$/))){
   /* secondary summary citing docs.paloaltonetworks.com 12.1 Device > Setup > Interfaces and KB 252003: a multi-entry list for the MGT (management) interface only; empty = any address */
   const cur=n.panosPermittedIps!;
   for(const e of listOf(m[1])){const v=e.replace(/^"|"$/g,'');if(v&&!cur.includes(v))cur.push(v);}
  }
  else if((m=j.match(/^deviceconfig system (ip-address|netmask|default-gateway|domain|timezone|login-banner) (.+)$/))){const val=m[2].replace(/^"|"$/g,'');const mg=((n as NetExt&{panosMgmt?:Record<string,string>}).panosMgmt??={});mg[m[1]]=val;if(m[1]==='domain')n.domain=m[2];if(m[1]==='login-banner')n.bannerLogin=val;}
  else if((m=j.match(/^deviceconfig system snmp-setting snmp-system (location|contact) (.+)$/))){sv.snmp={...(sv.snmp??{communities:[]}),[m[1]]:m[2].replace(/^"|"$/g,'')} as never;}
  else if((m=j.match(/^deviceconfig system service disable-(telnet|http|https|snmp) (yes|no)$/))){if(m[1]==='http'||m[1]==='https')sv.http={...(sv.http??{enabled:false}),...(m[1]==='https'?{https:m[2]==='no'}:{enabled:m[2]==='no'})} as never;}
  else if((m=j.match(/^deviceconfig setting management (idle-timeout|max-rows-in-csv-export) (\S+)$/))){((n as NetExt&{panosMgmt?:Record<string,string>}).panosMgmt??={})[m[1]]=m[2];}
  else if(/^deviceconfig high-availability /.test(j)){haLines.push(j);}
  else if(/^deviceconfig /.test(j))errs.push(` '${j}' is not a valid configuration statement`);
  else if((m=j.match(/^network interface ethernet (\S+) layer2$/))){const k=keyFor(m[1]);if(!k){errs.push(` network -> interface -> ethernet -> ${m[1]} is not a valid reference`);continue;}l2ports.add(k);}
  else if((m=j.match(/^network interface ethernet (\S+) layer2 units (\S+) tag (\d+)$/))){const k=keyFor(m[1]);if(!k){errs.push(` ${m[1]} invalid`);continue;}l2ports.add(k);l2units[m[2]]={parent:k,tag:Number(m[3])};}
  else if((m=j.match(/^network vlan (\S+) interface (.+)$/))){(vlansTmp[m[1]]??={members:[]}).members.push(...listOf(m[2]));}
  else if((m=j.match(/^network vlan (\S+) virtual-interface interface (\S+)$/))){(vlansTmp[m[1]]??={members:[]}).vif=m[2];}
  else if((m=j.match(/^network interface vlan units (vlan\.\d+) (ip (.+)|interface-management-profile (\S+))$/))){const u=vlanIfs[m[1]]??={};if(m[3]){const c=parseCidr(listOf(m[3])[0]);if(!c){errs.push(` ${m[1]} ip invalid`);continue;}u.ip=c.ip;u.mask=c.mask;}if(m[4])u.profile=m[4];}
  else if((m=j.match(/^network ike crypto-profiles (ike|ipsec)-crypto-profiles (\S+) (.+)$/))){const pr=(m[1]==='ike'?ikeProf:espProf)[m[2]]??={};const kv=ptok(m[3]);for(let i=0;i<kv.length;i++){const k=kv[i];if(k==='esp'||k==='lifetime'||k==='hours'||k==='seconds')continue;if(['encryption','hash','authentication','dh-group'].includes(k))pr[k]=listOf(kv[++i]??'')[0]??'';}}
  else if((m=j.match(/^network ike gateway (\S+) (.+)$/))){const g=ikeGw[m[1]]??={};const t=ptok(m[2]);const x=t.join(' ');let mm:RegExpMatchArray|null;
   if((mm=x.match(/^authentication pre-shared-key key (\S+)$/)))g.psk=mm[1].replace(/^"|"$/g,'');else if((mm=x.match(/^protocol (?:version )?(ikev1|ikev2)(?: .*)?$/)))g.ver=mm[1]==='ikev2'?2:1;
   if((mm=x.match(/ike-crypto-profile (\S+)/)))g.prof=mm[1];if((mm=x.match(/^local-address interface (\S+)/)))g.local=mm[1];if((mm=x.match(/local-address ip (\S+)/)))g.localIp=mm[1].split('/')[0];if((mm=x.match(/^peer-address ip (\S+)$/)))g.peer=mm[1];
   if(!/^(authentication|protocol|local-address|peer-address|protocol-common)/.test(x))errs.push(` network -> ike -> gateway -> ${m[1]} '${x}' is not a valid configuration statement`);}
  else if((m=j.match(/^network tunnel ipsec (\S+) (.+)$/))){const tt=ipsecT[m[1]]??={proxy:{}};const x=ptok(m[2]).join(' ');let mm:RegExpMatchArray|null;
   if((mm=x.match(/^auto-key ike-gateway (\S+)$/)))tt.gw=mm[1];else if((mm=x.match(/^auto-key ipsec-crypto-profile (\S+)$/)))tt.prof=mm[1];else if((mm=x.match(/^tunnel-interface (\S+)$/)))tt.ifn=mm[1];
   else if((mm=x.match(/^auto-key proxy-id (\S+) (local|remote) (\S+)(?: (local|remote) (\S+))?$/))){const p=tt.proxy[mm[1]]??={};p[mm[2] as 'local'|'remote']=mm[3];if(mm[4])p[mm[4] as 'local'|'remote']=mm[5];}
   else if(/^(anti-replay|copy-tos|disabled)/.test(x)){if(/^disabled yes/.test(x))tt.off=true;}else errs.push(` network -> tunnel -> ipsec -> ${m[1]} '${x}' is not a valid configuration statement`);}
  else if((m=j.match(/^network interface tunnel units (tunnel\.\d+) (ip (.+)|interface-management-profile (\S+)|mtu (\d+))$/))){const u=tunUnits[m[1]]??={};if(m[3]){const c=parseCidr(listOf(m[3])[0]);if(!c){errs.push(` ${m[1]} ip invalid`);continue;}u.ip=c.ip;u.mask=c.mask;}if(m[4])u.profile=m[4];if(m[5])u.mtu=Number(m[5]);}
  else if((m=j.match(/^zone (\S+) network layer2 (.+)$/))){for(const x of listOf(m[2]))(l2zone[m[1]]??=[]).push(x);}
  else if((m=j.match(/^shared log-settings syslog \S+ server \S+ server (\S+)$/)))syslog.push(m[1]);
  else if(/^shared /.test(j)){}
  else if((m=j.match(/^mgt-config users (\S+) password (\S+)$/))){const u=users.find(x=>x.name===m![1]);if(u)u.secret=m[2];else users.push({name:m[1],privilege:15,secret:m[2]});}
  /* the hash `show` prints, typed back: the password it hashes (the admin's current one) stays (checker round 2) */
  else if((m=j.match(/^mgt-config users (\S+) phash (\S+)$/))){const was=(d.net?.users??[]).find(x=>x.name===m![1]&&x.secret&&phash(x.secret)===m![2])?.secret;const sec=was??`\u0000phash:${m[2]}`; /* a hash of an unknown password: kept, but no typed password matches it (checker round 3) */const u=users.find(x=>x.name===m![1]);if(u)u.secret=sec;else users.push({name:m[1],privilege:15,secret:sec});}
  else if((m=j.match(/^mgt-config users (\S+) permissions role-based (superuser|superreader|devicereader) yes$/))){const u=users.find(x=>x.name===m![1]);const pv=m[2]==='superuser'?15:1;if(u)u.privilege=pv;else users.push({name:m[1],privilege:pv});}
  else if((m=j.match(/^network interface ethernet (\S+) layer3 ip (.+)$/))){const k=keyFor(m[1]);const c=parseCidr(listOf(m[2])[0]);if(!k||!c){errs.push(` network -> interface -> ethernet -> ${m[1]} -> layer3 -> ip '${m[2]}' is invalid`);continue;}n.ifaces??={};const x=n.ifaces[k]??={};x.ip=c.ip;x.mask=c.mask;}
  else if((m=j.match(/^network interface ethernet (\S+) layer3 interface-management-profile (\S+)$/))){const k=keyFor(m[1]);if(k)ifProfile[k]=m[2];}
  else if((m=j.match(/^network interface ethernet (\S+) layer3 units (\S+) (tag (\d+)|ip (.+)|interface-management-profile (\S+))$/))){const parent=resolveIf(d,m[1]);const vid=m[2].split('.')[1];if(!parent||!vid){errs.push(` network -> interface -> ethernet -> ${m[1]} -> layer3 -> units -> ${m[2]} is invalid`);continue;}
   n.ifaces??={};const x=n.ifaces[parent]??={};x.sub??={};const sb=x.sub[vid]??={vlan:Number(vid),ip:'',mask:''};if(m[4])sb.vlan=Number(m[4]);if(m[5]){const c=parseCidr(listOf(m[5])[0]);if(!c){errs.push(` ${m[2]} ip invalid`);continue;}sb.ip=c.ip;sb.mask=c.mask;}if(m[6])ifProfile[`${parent}.${vid}`]=m[6];}
  else if((m=j.match(/^network interface loopback units loopback\.(\d+) ip (.+)$/))){const c=parseCidr(listOf(m[2])[0]);if(!c){errs.push(` loopback.${m[1]} ip invalid`);continue;}n.loopbacks??={};n.loopbacks[m[1]]={ip:c.ip,mask:c.mask};}
  else if((m=j.match(/^network virtual-router \S+ protocol ospf (router-id (\S+)|enable (yes|no)|allow-redist-default-route (yes|no)|area (\S+) interface (\S+)(?: enable (yes|no)| passive (yes|no))?|area (\S+))$/))){
   if(m[2])ospfTmp.rid=m[2];if(m[3])ospfTmp.on=m[3]==='yes';if(m[4])ospfTmp.orig=m[4]==='yes';if(m[5]&&m[6]&&m[7]!=='no')ospfTmp.ifs.push({area:m[5],ifn:m[6],passive:m[8]==='yes'});}
  else if((m=j.match(/^network virtual-router \S+ protocol bgp (enable (yes|no)|router-id (\S+)|local-as (\d+)|install-route (yes|no)|reject-default-route (yes|no)|allow-redist-default-route (yes|no)|peer-group (\S+) (type (ebgp|ibgp)|enable (yes|no)|peer (\S+) (peer-address ip (\S+)|peer-as (\d+)|enable (yes|no)|local-address interface (\S+)))|redist-rules (\S+) (enable (yes|no)|address-family-identifier ipv4))$/))){
   if(m[2])bgpTmp.on=m[2]==='yes';if(m[3])bgpTmp.rid=m[3];if(m[4])bgpTmp.as=Number(m[4]);
   if(m[12]){const pe=bgpTmp.peers[m[12]]??={};if(m[14])pe.ip=m[14];if(m[15])pe.as=Number(m[15]);if(m[16])pe.off=m[16]==='no';}
   if(m[18]&&m[20]!=='no'){if(!parseCidr(m[18])){errs.push(` protocol -> bgp -> redist-rules '${m[18]}' is not a valid prefix`);continue;}if(!bgpTmp.nets.includes(m[18]))bgpTmp.nets.push(m[18]);}}
  else if((m=j.match(/^network virtual-router \S+ ecmp (enable (yes|no)|max-path (\d+)|algorithm \S+)$/))){}
  else if((m=j.match(/^network interface ethernet (\S+) (link-speed (auto|10|100|1000|10000|25000|40000|100000)|link-duplex (auto|full|half))$/))){const k=resolveIf(d,m[1]);if(!k){errs.push(` network -> interface -> ethernet -> ${m[1]} is not a valid reference`);continue;}n.ifaces??={};const x=n.ifaces[k]??={};if(m[3]){if(m[3]==='auto')delete x.speed;else x.speed=m[3] as never;}if(m[4]){if(m[4]==='auto')delete x.duplex;else x.duplex=m[4] as never;}}
  else if((m=j.match(/^network interface ethernet (\S+) layer3 mtu (\d+)$/))){const k=resolveIf(d,m[1]);const v=+m[2];if(!k||v<576||v>9216){errs.push(` network -> interface -> ethernet -> ${m[1]} -> layer3 -> mtu '${m[2]}' is invalid (576-9216)`) /* AUDIT-2 A257: PAN-OS jumbo MTU max 9216 (9192 is the jumbo default) */;continue;}n.ifaces??={};((n.ifaces[k]??={}) as {mtu?:number}).mtu=v;}
  else if((m=j.match(/^network interface ethernet (\S+) link-state (up|down|auto)$/))){const k=resolveIf(d,m[1]);if(!k){errs.push(` network -> interface -> ethernet -> ${m[1]} is not a valid reference`);continue;}if(m[2]==='down')disabled.add(k);else disabled.delete(k);}
  else if((m=j.match(/^network interface ethernet (\S+) comment (.+)$/))){const k=resolveIf(d,m[1]);if(!k){errs.push(` network -> interface -> ethernet -> ${m[1]} is not a valid reference`);continue;}n.ifaces??={};(n.ifaces[k]??={}).description=m[2].replace(/^"|"$/g,'');}
  else if((m=j.match(/^network interface ethernet (\S+) layer3$/))){}
  else if((m=j.match(/^network profiles interface-management-profile (\S+) (ping|ssh|https|http|telnet|snmp|response-pages) (yes|no)$/))){if(m[3]==='yes')(profiles[m[1]]??=[]).push(m[2]);}
  else if((m=j.match(/^network profiles interface-management-profile (\S+) permitted-ip (.+)$/))){
   /* secondary summary citing docs.paloaltonetworks.com 11.1 Network > Network Profiles > Interface Mgmt: the profile's Permitted IP Addresses limit who may
      manage the firewall through the interfaces that carry the profile (empty: no address limit for the services it enables) */
   const pm=((n as NetExt&{panosProfilePermitted?:Record<string,string[]>}).panosProfilePermitted??={});
   const lst=(pm[m[1]]??=[]);for(const e of listOf(m[2]))if(e&&!lst.includes(e))lst.push(e);
  }
  else if((m=j.match(/^network virtual-router \S+ interface (.+)$/))){}
  else if((m=j.match(/^network virtual-router \S+ routing-table ip static-route (\S+) (.+)$/))){const r=routesTmp[m[1]]??={};const kv=m[2].split(' ');for(let i=0;i<kv.length;i++){if(kv[i]==='destination')r.dst=kv[++i];else if(kv[i]==='nexthop'&&kv[i+1]==='ip-address'){r.nh=kv[i+2];i+=2;}else if(kv[i]==='interface')r.ifn=kv[++i];else if(kv[i]==='metric')i++;else if(kv[i]==='admin-dist'){const v=Number(kv[++i]);if(!(v>=10&&v<=240)){errs.push(` static-route ${m[1]}: admin-dist ${kv[i]} out of range (10-240)`);break;}(r as {ad?:number}).ad=v;}else{errs.push(` static-route ${m[1]}: unexpected '${kv[i]}'`);break;}}}
  else if((m=j.match(/^zone (\S+) network layer3 (.+)$/))){const ms=listOf(m[2]).map(keyFor);if(ms.some(x=>!x)){errs.push(` zone -> ${m[1]} -> network -> layer3 '${m[2]}' is not a valid reference`);continue;}zones[m[1]]={members:[...new Set([...(zones[m[1]]?.members??[]),...ms as string[]])],intra:true};}
  else if((m=j.match(/^address (\S+) ip-netmask (\S+)$/)))addresses[m[1]]=m[2];
  /* v49: ip-range / fqdn addresses, address and service groups */
  else if((m=j.match(/^address (\S+) ip-range (\d+\.\d+\.\d+\.\d+)-(\d+\.\d+\.\d+\.\d+)$/))){const bl=rangeCidrs(m[2],m[3]);panRanges[m[1]]=bl.map((c,k)=>{const nm=`${m![1]}#${k}`;addresses[nm]=c;return nm;});}
  else if((m=j.match(/^address (\S+) ip-range (\S+)$/)))errs.push(` address -> ${m[1]} -> ip-range '${m[2]}' is not a valid IP range (A.B.C.D-E.F.G.H)`);
  else if((m=j.match(/^address (\S+) fqdn ([\w.-]+)$/)))panFqdn[m[1]]=m[2];
  else if((m=j.match(/^address (\S+) (description|tag) .+$/)))continue;
  else if((m=j.match(/^address-group (\S+) static (.+)$/)))panAgrp[m[1]]=listOf(m[2]);
  else if((m=j.match(/^service-group (\S+) members (.+)$/)))panSgrp[m[1]]=listOf(m[2]);
  else if((m=j.match(/^service (\S+) protocol (tcp|udp) port ([\d,-]+)(?: source-port \S+)?$/))){const ports=m[3].split(',').flatMap(r=>{const [lo,hi]=r.split('-').map(Number);return Array.from({length:Math.min(32,(hi??lo)-lo+1)},(_,k)=>lo+k);});svcObj[m[1]]={proto:m[2] as 'tcp'|'udp',port:ports[0]};panSvcPorts[m[1]]=/^[01]-65535$/.test(m[3])?[`${m[2]}/any`]:ports.map(p=>`${m![2]}/${p}`); /* the whole range is every port, not the first 32 */}
  else if((m=j.match(/^rulebase security rules (\S+) (.+)$/))){const r=rules[m[1]]??={};if(!ruleOrder.includes(m[1]))ruleOrder.push(m[1]);const kv=ptok(m[2]);for(let i=0;i+1<kv.length;i+=2)r[kv[i]]=kv[i+1];}
  else if((m=j.match(/^service (\S+) protocol (tcp|udp) port (\d+)$/)))svcObj[m[1]]={proto:m[2] as 'tcp'|'udp',port:+m[3]};
  else if((m=j.match(/^profiles vulnerability (\S+) (rules (\S+) (action (alert|block-ip|drop|reset-both|reset-client|reset-server|default)|severity \S+|threat-name \S+|category \S+)|threat-exception (\d+) action (allow|alert|default|drop|reset-both))$/))){const p=vulnProf[m[1]]??={exceptions:[],actions:[]};
   if(m[5])p.actions.push(m[5]);if(m[6]&&(m[7]==='allow'||m[7]==='alert'))p.exceptions.push(m[6]);p.alertOnly=p.actions.length>0&&p.actions.every(a=>a==='alert');}
  else if((m=j.match(/^rulebase nat rules (\S+) (.+)$/))){const r=nats[m[1]]??={};if(!natOrder.includes(m[1]))natOrder.push(m[1]);const kv=ptok(m[2]);for(let i=0;i<kv.length;i++){if(kv[i]==='destination-translation'){const x=kv.slice(i+1);for(let k2=0;k2+1<x.length;k2+=2)if(x[k2]==='translated-address'||x[k2]==='translated-port')r['dt-'+x[k2]]=x[k2+1];break;}if(kv[i]==='source-translation'){r.st=kv.slice(i+1).join(' ');break;}if(i+1<kv.length){r[kv[i]]=kv[i+1];i++;}}}
  /* secondary summary citing docs.paloaltonetworks.com 11.1 DHCP addressing: the lease is a server option, `option lease timeout <minutes>` (dynamic) or
     `option lease unlimited` (permanent automatic allocation); `ip-pool` takes CIDR or start-end ranges. The bare `lease …` form (older lab builds) is
     still read here, for boards saved before the option form; panosLeaseLine stores it as the option form */
  else if((m=j.match(/^network dhcp interface (\S+) server (ip-pool (\[[^\]]*\]|\S+)|option gateway (\S+)|option subnet-mask (\S+)|option dns primary (\S+)|mode \S+|(?:option )?lease (timeout (\d+)|unlimited))$/))){const r=dhcp[m[1]]??={};if(m[3])r.pool=[...(r.pool?r.pool.split(' '):[]),...listOf(m[3])].join(' ');if(m[4])r.gw=m[4];if(m[5])r.mask=m[5];if(m[6])r.dns=m[6];if(m[8])r.lease=m[8];else if(m[7]==='unlimited')r.lease='0';}
  else errs.push(` '${t.join(' ')}' is not a valid configuration statement`);
 }
 // PAN-OS VLAN objects: a vlan's virtual interface (vlan.N) routes for its layer2 member. The lab engine bridges only on switches,
 // so a VLAN spanning several layer2 ports is refused at commit with the reason (no silent half-working bridge).
 for(const [vn,v] of Object.entries(vlansTmp)){const mem=v.members.map(x=>l2units[x]?{key:`${l2units[x].parent}.${l2units[x].tag}`,parent:l2units[x].parent,tag:l2units[x].tag}:{key:keyFor(x),parent:keyFor(x),tag:0});
  if(mem.some(x=>!x.key)){errs.push(` network -> vlan -> ${vn} -> interface '${v.members.join(' ')}' is not a valid reference`);continue;}
  if(mem.some(x=>!l2ports.has(x.parent!))){errs.push(` network -> vlan -> ${vn}: member interfaces must be layer2`);continue;}
  if(mem.length>1){errs.push(` network -> vlan -> ${vn}: bridges ${mem.length} layer2 interfaces — this lab forwards layer2 bridging only on switches; put the hosts behind a switch on one layer2 port`);continue;}
  const vi=v.vif?vlanIfs[v.vif]:undefined;if(!v.vif||!vi?.ip){if(mem.length)errs.push(` network -> vlan -> ${vn}: no virtual-interface with an IP (set network vlan ${vn} virtual-interface interface vlan.N)`);continue;}
  const mm=mem[0];if(!mm)continue;n.ifaces??={};const x=n.ifaces[mm.parent!]??={};
  if(mm.tag){x.sub??={};x.sub[String(mm.tag)]={vlan:mm.tag,ip:vi.ip,mask:vi.mask!};if(vi.profile)ifProfile[`${mm.parent}.${mm.tag}`]=vi.profile;}else{x.ip=vi.ip;x.mask=vi.mask;if(vi.profile)ifProfile[mm.parent!]=vi.profile;}
  for(const [zn,zm] of Object.entries(zones))if(zm.members.includes(v.vif))zm.members=zm.members.map(k=>k===v.vif?mm.key!:k);}
 for(const [zn,list] of Object.entries(l2zone)){const keys=list.map(x=>l2units[x]?`${l2units[x].parent}.${l2units[x].tag}`:keyFor(x));if(keys.some(k=>!k)){errs.push(` zone -> ${zn} -> network -> layer2 '${list.join(' ')}' is not a valid reference`);continue;}zones[zn]={members:[...new Set([...(zones[zn]?.members??[]),...keys as string[]])],intra:true};}
 (n as NetExt&{panosHa?:string[]}).panosHa=haLines;
 // IKE/IPsec: route-based tunnels (tunnel.N), proxy-ids → selectors; IKE to the box is allowed on the gateway's local interface
 {const enc=(v?:string)=>({'aes-256-cbc':'aes256','aes-128-cbc':'aes128','aes-256-gcm':'aes256gcm','aes-128-gcm':'aes128gcm','3des':'3des'} as Record<string,string>)[v??'']??(v??'aes256');const dh=(v?:string)=>Number((v??'group14').replace('group',''));
  const out:IpsecTunnel[]=[];for(const [tn,t] of Object.entries(ipsecT)){const g=t.gw?ikeGw[t.gw]:undefined;if(!g){errs.push(` network -> tunnel -> ipsec -> ${tn}: auto-key ike-gateway is required`);continue;}if(!g.peer||!g.psk){errs.push(` network -> ike -> gateway -> ${t.gw}: peer-address and pre-shared-key are required`);continue;}
   const lk=g.local?keyFor(g.local):undefined;if(!lk&&!g.localIp){errs.push(` network -> ike -> gateway -> ${t.gw}: local-address interface is required`);continue;}const ip1=ikeProf[g.prof??'default']??{},ip2=espProf[t.prof??'default']??{};
   const sel=(v?:string)=>{const c=v?parseCidr(v):undefined;return c?[{prefix:netOf(c.ip,c.mask),mask:c.mask}]:[];};const px=Object.values(t.proxy);const u=t.ifn?tunUnits[t.ifn]:undefined;
   out.push({name:t.ifn??tn,kind:t.ifn?'vti':'policy',local:lk??`ip:${g.localIp}`,peer:g.peer,psk:g.psk,ike:{version:g.ver??1,enc:enc(ip1.encryption),hash:ip1.hash??'sha256',dh:dh(ip1['dh-group'])},esp:{enc:enc(ip2.encryption),hash:ip2.authentication??'sha256',...(ip2['dh-group']&&ip2['dh-group']!=='no-pfs'?{pfs:dh(ip2['dh-group'])}:{})},
    localNets:px.flatMap(p=>sel(p.local)),remoteNets:px.flatMap(p=>sel(p.remote)),...(u?.ip?{tunnelIp:{ip:u.ip,mask:u.mask!}}:{}),...(u?.mtu?{mtu:u.mtu}:{}),vendor:'panos',...(t.off?{shutdown:true}:{})} as IpsecTunnel);
   if(lk)ifProfileExtra[lk]=[...(ifProfileExtra[lk]??[]),'udp/500','udp/4500'];}
  n.vpn={...(n.vpn??{}),ipsec:out};}
 {const H:Record<string,string>={};for(const l of haLines)H[l.replace(/^deviceconfig high-availability /,'')]='';const hk=Object.keys(H);const has=(re:RegExp)=>hk.map(k=>k.match(re)).find(Boolean);
  if(has(/^enabled yes$/)){const port=(r:RegExp)=>{const m2=has(r);return m2?resolveIf(d,m2[1]):undefined;};const hb=[port(/^interface ha1 port (\S+)$/),port(/^interface ha2 port (\S+)$/)].filter((x):x is string=>!!x);
   n.ha={mode:has(/^group mode active-active/)?'active-active':'active-passive',group:has(/^group group-id (\d+)/)?.[1]??'1',priority:255-Number(has(/^group election-option device-priority (\d+)$/)?.[1]??100),panosPriority:Number(has(/^group election-option device-priority (\d+)$/)?.[1]??100),preempt:Boolean(has(/^group election-option preemptive yes$/)),hbPorts:hb,
    ...(has(/^group peer-ip (\S+)$/)?{peerIp:has(/^group peer-ip (\S+)$/)![1]}:{}),sessionPickup:has(/^group state-synchronization enabled (yes|no)$/)?.[1]!=='no'&&hb.length>=2,vendor:'panos'} as HaCfg;}else delete n.ha;}
 if(ospfTmp.on!==false&&(ospfTmp.rid||ospfTmp.ifs.length)){const nets:{net:string;wildcard:string;area:number}[]=[];const pas:string[]=[];
  for(const x of ospfTmp.ifs){const k=keyFor(x.ifn);const areaNum=isIp(x.area)?ip2n(x.area):Number(x.area);const ip=x.ifn.startsWith('loopback.')?n.loopbacks?.[x.ifn.split('.')[1]]?.ip:k?ifNets(n).find(i=>i.key===k)?.ip:undefined;if(!ip){errs.push(` protocol -> ospf -> area -> ${x.area} -> interface '${x.ifn}' is not a valid reference`);continue;}nets.push({net:ip,wildcard:'0.0.0.0',area:areaNum});if(x.ifn.startsWith('loopback.')){const lk=x.ifn.split('.')[1];if(n.loopbacks?.[lk])(n.loopbacks[lk] as {ospfArea?:{pid:number;area:number}}).ospfArea={pid:1,area:areaNum};}else if(k&&!k.includes('.')){(n.ifaces??={})[k]={...(n.ifaces[k]??{}),ospfArea:{pid:1,area:areaNum}};}if(x.passive&&k)pas.push(k);}
  n.ospf={pid:1,...(ospfTmp.rid?{routerId:ospfTmp.rid}:{}),networks:nets,...(pas.length?{passive:pas}:{}),...(ospfTmp.orig?{defaultOriginate:true}:{})};}else delete n.ospf;
 ospfTmp.rid=undefined;ospfTmp.on=undefined;ospfTmp.orig=undefined;ospfTmp.ifs=[];
 if(bgpTmp.as&&bgpTmp.on!==false){const nbrs=Object.entries(bgpTmp.peers).filter(([,p])=>!p.off);for(const [nm,p] of nbrs)if(!p.ip||!p.as)errs.push(` protocol -> bgp -> peer ${nm} needs peer-address and peer-as`);
  n.bgp={asn:bgpTmp.as,...(bgpTmp.rid?{routerId:bgpTmp.rid}:{}),neighbors:nbrs.filter(([,p])=>p.ip&&p.as).map(([,p])=>({ip:p.ip!,remoteAs:p.as!})),networks:bgpTmp.nets.map(x=>{const c=parseCidr(x)!;return {prefix:c.ip,mask:c.mask};})} as never;}
 else if(bgpTmp.on===false||bgpTmp.as===undefined&&Object.keys(bgpTmp.peers).length===0)delete n.bgp;
 bgpTmp.on=undefined;bgpTmp.rid=undefined;bgpTmp.as=undefined;bgpTmp.peers={};bgpTmp.nets=[];
 for(const [nm,r] of Object.entries(routesTmp)){const c=parseCidr(r.dst??'');if(c&&!r.nh&&r.ifn&&/^tunnel\.\d+$/.test(r.ifn)){routes.push({prefix:netOf(c.ip,c.mask),mask:c.mask,nextHop:'0.0.0.0',iface:r.ifn} as never);continue;}if(!c||!isIp(r.nh??'')){errs.push(` network -> virtual-router -> default -> routing-table -> ip -> static-route -> ${nm} is incomplete (destination and nexthop ip-address required)`);continue;}routes.push({prefix:netOf(c.ip,c.mask),mask:c.mask,nextHop:r.nh!,...(r.ad?{ad:r.ad}:{})});}
 for(const k of Object.keys(routesTmp))delete routesTmp[k];
 const policies:FwPolicy[]=[];
 for(const name of ruleOrder){const r=rules[name];const from=listOf(r.from),to=listOf(r.to);
  for(const z of [...from,...to])if(z!=='any'&&!zones[z]){errs.push(` rulebase -> security -> rules -> ${name} -> ${from.includes(z)?'from':'to'} '${z}' is not a valid reference`);}
  if(!r.action){errs.push(` rulebase -> security -> rules -> ${name} -> action is missing`);continue;}
  const aX=(names:string[],seen=new Set<string>()):string[]=>names.flatMap(x=>{if(seen.has(x))return [];seen.add(x);if(panAgrp[x])return aX(panAgrp[x],seen);if(panRanges[x])return panRanges[x];if(panFqdn[x])return [];return [x];});
  const sX=(names:string[],seen=new Set<string>()):string[]=>names.flatMap(x=>{if(seen.has(x))return [];seen.add(x);if(panSgrp[x])return sX(panSgrp[x],seen);if(panSvcPorts[x])return panSvcPorts[x];return [x];});
  for(const x of [...listOf(r.source??'any'),...listOf(r.destination??'any')])if(!/^(any)$/.test(x)&&!addresses[x]&&!panAgrp[x]&&!panRanges[x]&&!panFqdn[x]&&!parseCidr(x)&&!isIp(x))errs.push(` rulebase -> security -> rules -> ${name} -> source/destination '${x}' is not a valid reference`);
  r.source=`[ ${aX(listOf(r.source??'any')).join(' ')||'any'} ]`;r.destination=`[ ${aX(listOf(r.destination??'any')).join(' ')||'any'} ]`;
  for(const x of [...listOf(r.application??''),...listOf(r.service??'')])if(/^(tcp|udp)\/any$/i.test(x))errs.push(` rulebase -> security -> rules -> ${name} -> service '${x}' is not a valid reference`); /* the lab's internal name for a 1-65535 service object (tcp-all), not something to type (checker round 4) */
  const apps=listOf(r.application??'any'),svcs=sX(listOf(r.service??'application-default'));const svc=apps.includes('any')?svcs:apps;for(const x of svc)if(!knownService(x))errs.push(` rulebase -> security -> rules -> ${name} -> application '${x}' is not a valid reference`);
  policies.push({name,from,to,src:listOf(r.source??'any'),dst:listOf(r.destination??'any'),svc,action:r.action==='allow'?'allow':'deny',disabled:r.disabled==='yes'});}
 const natRules:ZoneModel['natRules']=[];
 const fwds:{name:string;proto:'tcp'|'udp'|'both';outsidePort:number;inside:string;insidePort?:number;outside?:string}[]=[];
 for(const name of natOrder){const r=nats[name];if(r['dt-translated-address']){const inside=(addresses[r['dt-translated-address']]??r['dt-translated-address']).split('/')[0];const sv=r.service??'any';const so=svcObj[sv]??({'service-http':{proto:'tcp',port:80},'service-https':{proto:'tcp',port:443}} as Record<string,{proto:'tcp'|'udp';port:number}>)[sv];
   if(!isIp(inside)||!so){errs.push(` rulebase -> nat -> rules -> ${name}: destination-translation needs a translated-address and a TCP/UDP service (service-http, service-https or a service object)`);continue;}const dst=(addresses[r.destination??'']??r.destination??'').split('/')[0];
   fwds.push({name,proto:so.proto,outsidePort:so.port,inside,...(r['dt-translated-port']?{insidePort:Number(r['dt-translated-port'])}:{}),...(isIp(dst)?{outside:dst}:{})});addresses[`__dnat_${name}`]=`${inside}/32`;continue;}
  const mm=(r.st??'').match(/dynamic-ip-and-port interface-address interface (\S+)/);if(!mm){errs.push(` rulebase -> nat -> rules -> ${name}: only source-translation dynamic-ip-and-port interface-address is modelled`);continue;}const k=keyFor(mm[1]);if(!k){errs.push(` rulebase -> nat -> rules -> ${name} -> interface '${mm[1]}' is not a valid reference`);continue;}natRules.push({name,from:listOf(r.from),to:listOf(r.to),src:listOf(r.source??'any'),iface:k});}
 const preNat=(dst:string)=>{const ip=(addresses[dst]??dst).split('/')[0];return fwds.filter(f=>f.outside===ip);};
 for(const p of policies){const nd=p.dst.flatMap(x=>{const fs=preNat(x);return fs.length?fs.map(f=>`${f.inside}/32`):[x];});p.dst=[...new Set(nd)];}
 const uturn=natOrder.some(nm=>nats[nm]['dt-translated-address']&&listOf(nats[nm].from??'any').some(z=>{const sv=(addresses[nats[nm]['dt-translated-address']]??nats[nm]['dt-translated-address']).split('/')[0];return z!=='any'&&(zones[z]?.members??[]).some(k=>{const x=ifNets(n).find(i=>i.key===k);return x?netOf(sv,x.mask)===netOf(x.ip,x.mask):false;});}));
 if(errs.length)return {ok:false,err:errs.join('\n')};
 n.nat={...(n.nat??{}),...(fwds.length?{forwards:fwds}:{}),hairpin:uturn};if(!fwds.length&&n.nat)delete n.nat.forwards;
 {const used=Object.values(rules).filter(r=>r.disabled!=='yes').map(r=>r.vulnerability).filter((x):x is string=>!!x);
  if(used.length){for(const p of used)if(p!=='strict'&&p!=='default'&&!vulnProf[p])errs.push(` rulebase -> security -> profile-setting -> vulnerability '${p}' is not a valid reference`);
   const custom=used.map(p=>vulnProf[p]).filter(Boolean);const alertOnly=used.every(p=>vulnProf[p]?.alertOnly);const off=new Set<string>();for(const c of custom)for(const t of c!.exceptions)for(const sg of SIGNATURES)if(String(sg.sid)===t||sg.id===t)off.add(sg.id);
   if(errs.length)return {ok:false,err:errs.join('\n')};n.ips={mode:alertOnly?'ids':'ips',...(off.size?{disabled:[...off]}:{})};}else delete n.ips;}
 n.routes=routes;n.users=users;n.nameServers=dnsS;
 if(ntp.length)sv.ntp={...sv.ntp,servers:ntp};if(syslog.length)sv.syslog={...sv.syslog,hosts:syslog};if(comm.length)sv.snmp={...sv.snmp,communities:comm.map(x=>({name:x,mode:'ro' as const}))};
 n.rsaKeyBits=2048;n.domain=n.domain??'paloalto.local';
 n.dhcpPools=Object.entries(dhcp).flatMap(([ifn,r])=>{const k=keyFor(ifn);const x=k?ifNets(n).find(i=>i.key===k):undefined;if(!x||!r.pool)return [];const mask=r.mask??x.mask;const net=netOf(x.ip,mask);const excl=exclOf(net,mask,r.pool.split(' ').map(x2=>{const [a,z]=x2.split('-');return [ip2n(a),ip2n(z??a)] as [number,number];}));return [{name:`PAN-DHCP-${ifn}`,network:net,mask,...(r.gw?{gateway:r.gw}:{}),...(r.dns?{dns:r.dns}:{}),...(excl.length?{excluded:excl}:{}),...(r.lease?{leaseMin:Number(r.lease)}:{})}];});
 (n as {panosIfProfile?:Record<string,string>}).panosIfProfile={...ifProfile}; /* which interface management profile each interface carries: its permitted-ip list limits management to that interface's address (mgmtAccess.ts mgmtGate) */
 const mgmt:Record<string,string[]>={};for(const [k,p] of Object.entries(ifProfile))mgmt[k]=profiles[p]??[];for(const [k,x] of Object.entries(ifProfileExtra))mgmt[k]=[...new Set([...(mgmt[k]??[]),...x])];
 {const pm=(n as {panosMgmt?:Record<string,string>}).panosMgmt,pmIp=pm?.['ip-address']?.split('/')[0];if(pmIp&&isIp(pmIp))(n as {mgmt?:{ip?:string;mask?:string;gateway?:string;vrf?:string}}).mgmt={vrf:'mgmt',ip:pmIp,mask:pm?.['netmask']&&isMask(pm['netmask'])?pm['netmask']:'255.255.255.0',...(pm?.['default-gateway']&&isIp(pm['default-gateway'])?{gateway:pm['default-gateway']}:{})};else delete (n as {mgmt?:unknown}).mgmt;}
 compileZones(n,{vendor:'panos',zones,policies,addresses,mgmt,natRules});
 return {ok:true,net:n,hostname,disabled:[...disabled]};
}
const routesTmp:Record<string,{dst?:string;nh?:string;ifn?:string;ad?:number}>={};
/** Static completion words for the firewall CLIs. */
/** FortiOS `get` tree, one word per level (a multi-word entry made did-you-mean stack words: `get system status status arp`) */
const FOS_GET:Record<string,[string,string][]>={get:[['system',''],['router',''],['hardware',''],['vpn',''],['firewall',''],['switch','']],'get system':[['status',''],['performance',''],['interface',''],['arp',''],['admin',''],['ha',''],['session',''],['ntp',''],['dns',''],['sdwan','']],'get system performance':[['status','']],'get system interface':[['physical','']],'get system ha':[['status','']],'get system session':[['list',''],['status','']],'get hardware':[['status',''],['nic','']],'get vpn':[['ipsec',''],['ike','']],'get vpn ipsec':[['tunnel','']],'get vpn ipsec tunnel':[['summary','']],'get vpn ike':[['gateway','']],'get firewall':[['policy',''],['vip','']],'get switch':[['interface',''],['vlan',''],['physical-ports',''],['lldp',''],['modules','']],'get switch physical-ports':[['summary','']],'get switch lldp':[['neighbors-summary','']],'get switch modules':[['status','']],'get router':[['info','']],'get router info':[['routing-table',''],['ospf',''],['bgp',''],['isis',''],['bfd','']],'get router info routing-table':[['all',''],['summary','']],'get router info ospf':[['neighbor',''],['interface',''],['database','']],'get router info bgp':[['summary','']],'get router info isis':[['neighbor','']],'get router info bfd':[['neighbor','']]};
export function firewallWords(d:Device,s:CliSession,lead:string,f:'fortios'|'panos'):[string,string][]{const l=lead.trim();
 if(f==='fortios'){if(!(s.fos??[]).length){
   if(l==='')return [['config','Configure object.'],['show','Show configuration.'],['get','Get dynamic and system information.'],['execute','Execute static commands.'],['diagnose','Diagnose facility.'],['exit','Exit the CLI.']];
   if(l==='config'||l==='show'){const firstWords=[...new Set(Object.keys(FOS).map(k=>k.split(' ')[0]))];return [...(l==='show'?[['full-configuration','Show full config'] as [string,string]]:[]),...firstWords.map(k=>[k,''] as [string,string])];}
   if(l.startsWith('config ')||l.startsWith('show ')){const pfx=l.replace(/^(config|show)\s+/,'')+' ';const subs=[...new Set(Object.keys(FOS).filter(k=>k.startsWith(pfx)).map(k=>k.slice(pfx.length).split(' ')[0]).filter(Boolean))];return subs.map(k=>[k,'']);}
   return l==='execute'?[['ping','PING command.'],['traceroute','Traceroute {IP|hostname}.'],['dhcp','DHCP command.'],['backup','Backup config.'],['restore','Restore config.'],['reboot','Reboot the FortiGate.']]:l in FOS_GET?FOS_GET[l].filter(([k])=>d.kind==='switch'||(l!=='get'||k!=='switch')&&!l.startsWith('get switch')):[];}
  if(l==='')return [['set','Modify value.'],['unset','Set to default value.'],['edit','Create or edit an entry.'],['next','Configure next table entry.'],['end','End and save last config.'],['show','Show changes.'],['delete','Delete an entry.'],['purge','Clear all entries.'],['abort','End and discard last config.']];
  if(l==='set'||l==='unset')return (specOf(s.fos!)??[]).map(k=>[k,'']);
  if(s.fos![0]?.sec==='system console'&&l==='set output')return [['more','Page output'],['standard','No paging']];
  return [];}
 return s.mode==='config'?(l===''?[['set','Set a parameter'],['delete','Delete a node'],['show','Display information'],['commit','Commit configuration'],['validate','Validate candidate configuration'],['revert','Revert candidate configuration'],['run','Run an operational command'],['exit','Exit from configuration mode']]:l==='set'?[['deviceconfig',''],['network',''],['zone',''],['rulebase',''],['address',''],['mgt-config',''],['shared','']]:l==='set network interface ethernet'?ports(d).map(p=>[cliName(d,p),'']):[])
  :(l===''?[['configure','Manipulate software configuration information'],['set','Set operational CLI parameters'],['show','Display operational information'],['ping','Ping hosts and networks'],['traceroute','Print route packets take to network host'],['test','Test the configuration'],['exit','Exit this session']]:l==='set'?[['cli','CLI operational settings']]:l==='set cli'?[['pager','Configure CLI paging']]:l==='set cli pager'?[['on','Enable paging'],['off','Disable paging']]:l==='show'?[['interface',''],['routing',''],['session',''],['system',''],['running',''],['arp',''],['mac',''],['lldp',''],['vlan',''],['zone',''],['vpn',''],['high-availability',''],['ntp',''],['clock',''],['admins',''],['jobs',''],['counter',''],['config','']]:[]);}
void linkUp;void len2mask;

/** FortiOS/FortiSwitchOS physical keys → interface config (speed, MTU, FEC, LLDP, PoE, storm-control). */
function applyFosPhys(c:Record<string,unknown>,st:Record<string,string[]>){const x=c as {speed?:string;duplex?:string;mtu?:number;fec?:string;lldp?:{tx?:boolean;rx?:boolean};poe?:{mode:string};storm?:{broadcast?:number}};
 const sp=st.speed?.[0];if(sp&&sp!=='auto'){const m=sp.match(/^(\d+)(full|half|auto)$/);if(m){x.speed=m[1];if(m[2]!=='auto')x.duplex=m[2];}}else{delete x.speed;delete x.duplex;}
 if(st['mtu-override']?.[0]==='enable'&&st.mtu)x.mtu=Number(st.mtu[0]);else delete x.mtu;
 const fec=st['forward-error-correction']?.[0];if(fec)x.fec=fec==='rs-fec'||fec==='cl91-rs-fec'?'rs':fec==='base-r'||fec==='cl74-fc-fec'?'fc':fec==='disable'?'off':'auto';else delete x.fec;
 const tx=st['lldp-transmission']?.[0],rx=st['lldp-reception']?.[0],ls=st['lldp-status']?.[0];if(tx==='disable'||rx==='disable'||ls==='disable')x.lldp={tx:!(tx==='disable'||ls==='disable'||ls==='rx-only'),rx:!(rx==='disable'||ls==='disable'||ls==='tx-only')};else delete x.lldp;
 if(st['poe-status']?.[0]==='disable')x.poe={mode:'never'};else delete x.poe;}

/** FortiOS SD-WAN shows from the engine (rt.sdwanStatus): health-check probes, rule (service) member selection, members. */
type SdStatus={enabled:boolean;members:{id:number;iface:string;gateway?:string;cost:number;alive:boolean;latencyMs?:number;jitterMs?:number;lossPct?:number;detail?:string}[];healthChecks:{name:string;server:string;members:{member:number;iface:string;alive:boolean;latencyMs:number;jitterMs:number;lossPct:number;detail:string;sla:{id:number;pass:boolean}[]}[]}[];rules:{id:number;name:string;mode:string;members:number[];selected?:string;why:string}[]};
function fortiSdwanShow(b:Board,d:Device,line:string,rt?:NetRuntime):string|undefined{
 let m:RegExpMatchArray|null;if(!/^(diagnose sys sdwan|diag sys sdwan|get system sdwan)/.test(line))return undefined;
 const sw=(d.net as {sdwan?:{enabled:boolean;members:{id:number;iface:string;gateway?:string;cost?:number;status?:string}[];rules:{id:number;name?:string;mode:string;members:number[];dst?:string[];src?:string[];proto?:string;dport?:[number,number][];dscp?:number[];healthCheck?:string;slaIds?:number[]}[];healthChecks:{name:string;server:string[];protocol?:string;members:number[];sla:{id:number;latencyMs?:number;jitterMs?:number;lossPct?:number}[]}[]}}|undefined)?.sdwan;
 const st=((rt as unknown as {sdwanStatus?:(b:Board,id:string)=>SdStatus})?.sdwanStatus?.(b,d.id));
 const nm=(iface:string)=>ports(d).includes(iface)?cliName(d,iface):iface;
 if(!sw)return line.startsWith('get')?'status             : disable':'SD-WAN is not configured (config system sdwan → set status enable).';
 if(line==='get system sdwan'){const L=[`status             : ${sw.enabled?'enable':'disable'}`,'load-balance-mode  : source-ip-based','speedtest-bypass-routing: disable','duplication-max-num: 2','neighbor-hold-down : disable','fail-detect        : disable',
   'zone:','    == [ virtual-wan-link ]','    name: virtual-wan-link','members:',...sw.members.flatMap(x=>[`    == [ ${x.id} ]`,`    seq-num: ${x.id}   interface: ${nm(x.iface)}   zone: virtual-wan-link   gateway: ${x.gateway??'0.0.0.0'}   cost: ${x.cost??0}   status: ${x.status??'enable'}`]),
   'health-check:',...sw.healthChecks.flatMap(h=>[`    == [ ${h.name} ]`,`    name: ${h.name}   server: ${h.server.map(x=>`"${x}"`).join(' ')}   protocol: ${h.protocol??'ping'}   members: ${h.members.join(' ')}`]),
   'service:',...sw.rules.flatMap(r=>[`    == [ ${r.id} ]`,`    id: ${r.id}   name: ${r.name??''}   mode: ${r.mode}   priority-members: ${r.members.join(' ')}`])];return L.join('\n');}
 if(!st)return '';
 if((m=line.match(/^diag(?:nose)? sys sdwan health-check(?: (?:status )?"?([^"]+)"?)?$/))){const hs=st.healthChecks.filter(h=>!m![1]||h.name===m![1]);if(m[1]&&!hs.length)return `Health Check(${m[1]}): not found`;
  return hs.map(h=>[`Health Check(${h.name}):`,...h.members.map(x=>{const map=x.sla.reduce((a,s)=>a|(s.pass?1<<(s.id-1):0),0);const mos=x.alive?Math.max(1,4.4-x.latencyMs/200-x.lossPct/10).toFixed(3):'0.000';
   return x.alive?`Seq(${x.member} ${nm(x.iface)}): state(alive), packet-loss(${x.lossPct.toFixed(3)}%) latency(${x.latencyMs.toFixed(3)}), jitter(${x.jitterMs.toFixed(3)}), mos(${mos}), sla_map=0x${map.toString(16)}`:`Seq(${x.member} ${nm(x.iface)}): state(dead), packet-loss(100.000%) sla_map=0x0${x.detail?`   (${x.detail})`:''}`;})].join('\n')).join('\n');}
 if((m=line.match(/^diag(?:nose)? sys sdwan service(?:4)?(?: (\d+))?$/))){const rs=st.rules.filter(r=>!m![1]||String(r.id)===m![1]);const live=new Map(st.members.map(x=>[x.id,x]));
  return rs.map(r=>{const cfg=sw.rules.find(x=>x.id===r.id);const tos=cfg?.dscp?.length?`0x${(cfg.dscp[0]<<2).toString(16)}/0xfc`:'0x0/0x0';const pr=cfg?.proto==='tcp'?6:cfg?.proto==='udp'?17:cfg?.proto==='icmp'?1:0;const pp=cfg?.dport?.[0]??[1,65535];
   const mem=r.members.map((id,i)=>{const x=live.get(id);const sel=x&&r.selected&&(r.selected===x.iface||r.selected===nm(x.iface)||r.selected===String(id));const hm=st.healthChecks.find(h=>h.name===cfg?.healthCheck)?.members.find(y=>y.member===id);const slaMap=(hm?.sla??[]).filter(q=>!cfg?.slaIds?.length||cfg.slaIds.includes(q.id)).reduce((acc,q)=>acc|(q.pass?1<<(q.id-1):0),0);
    return `    ${i+1}: Seq_num(${id} ${x?nm(x.iface):'?'}), ${x?.alive?'alive':'dead'}, ${r.mode==='sla'?`sla(0x${(x?.alive?slaMap:0).toString(16)}), `:''}gid(0), cfg_order(${i}), local cost(${x?.cost??0}), ${sel?'selected':'selected(no)'}`;});
   return [`Service(${r.id}): Address Mode(IPV4) flags=0x200 use-shortcut-sla use-shortcut`,`  Gen(1), TOS(${tos}), Protocol(${pr}: ${pp[0]}->${pp[1]}), Mode(${r.mode})${r.mode==='sla'?', sla-compare-order':''}`,`  Members(${r.members.length}):`,...mem,
    ...(cfg?.dst?.length?[`  Dst address(${cfg.dst.length}):`,...cfg.dst.map(x=>`        ${x==='all'?'0.0.0.0-255.255.255.255':x}`)]:[]),...(cfg?.src?.length?[`  Src address(${cfg.src.length}):`,...cfg.src.map(x=>`        ${x==='all'?'0.0.0.0-255.255.255.255':x}`)]:[]),`  Why: ${r.why}`,''].join('\n');}).join('\n');}
 if(/^diag(?:nose)? sys sdwan member$/.test(line))return st.members.map(x=>`Member(${x.id}): interface: ${nm(x.iface)}, flags=0x0 , gateway: ${x.gateway??'0.0.0.0'}, priority: ${x.cost} 1024, weight: 0${x.alive?'':' (dead)'}`).join('\n');
 if(/^diag(?:nose)? sys sdwan intf-sla-log/.test(line))return st.healthChecks.flatMap(h=>h.members.map(x=>`Timestamp: ${new Date().toUTCString()}, latency: ${x.latencyMs.toFixed(2)}, jitter: ${x.jitterMs.toFixed(2)}, packet-loss: ${x.lossPct.toFixed(2)}%. (${nm(x.iface)})`)).join('\n');
 return `command parse error before '${line.split(' ').slice(-1)[0]}'\nCommand fail. Return code -61`;
}

/** FortiOS server load balancing from the engine (rt.lbStatus): real-server health, sessions, which server takes new sessions. */
function fortiLbShow(b:Board,d:Device,line:string,rt?:NetRuntime):string|undefined{
 if(!/^diag(?:nose)? firewall vip realserver (list|healthcheck)/.test(line))return undefined;
 const st=((rt as unknown as {lbStatus?:(b:Board,id:string)=>{name:string;vip:string;port:number;proto:string;method:string;servers:{ip:string;port:number;weight:number;status:string;up:boolean;why:string;sessions:number}[]}[]})?.lbStatus?.(b,d.id))??[];
 if(!st.length)return '';const pn=(p:string)=>p==='udp'?17:6;
 if(/healthcheck/.test(line))return st.flatMap(v=>v.servers.map(x=>`vip=${v.name} server=${x.ip}:${x.port} status=${x.up?'up':'down'}${x.up?'':` (${x.why})`}`)).join('\n');
 return [`alloc=${st.length}`,...st.flatMap((v,vi)=>{const alive=v.servers.filter(x=>x.up).length;return ['------------------------------',`vf=0 name=${v.name}/${vi+1} class=4 type=1 ${v.vip}:(${v.port}-${v.port}), protocol=${pn(v.proto)} method=${v.method}`,`total=${v.servers.length} alive=${alive} power=${alive}`,
  ...v.servers.flatMap((x,i)=>[`ip=${x.ip}-${x.ip}/${x.port} adm_status=${x.status==='disable'?1:0} holddown_interval=300 max_connections=0 weight=${x.weight} option=01`,`  alive=${x.up?1:0} total=1 enable=00000001 alive=0000000${x.up?1:0} power=${x.up&&x.status!=='standby'?1:0}`,`  id=${i} status=${x.up?'up':'down'} sessions=${x.sessions}${x.up?'':`  (${x.why})`}`])];})].join('\n');
}
