/* Juniper Junos CLI: operational `>` and configuration `#` with a candidate configuration of
   `set` statements. The candidate is applied to Device.net only on `commit`. */
import {portMedium as __pm} from '../board.ts';
import {junos45Parse,junos45Set,junos45Show,junos45FixGroups,junos45Mop,type J45Api} from './junos45.ts';
import {physicalPortForSlot} from '../physicalPorts.ts';import {cageLanes} from '../cageLanes.ts';
import {portShow} from './portshow.ts';
import type {Ip6If} from '../net/types.ts';
import {junosFw} from './fwvendors.ts';
import {runningImage} from './firmware.ts';
import {parse6Prefix,net6,isIp6,norm6} from './v34.ts';
import {type Board,type Device,type PortProfile} from '../board.ts';
import {portProfile} from '../switching.ts';
import {portStat,fmtMac} from '../portTelemetry.ts';
import type {NetRuntime,RouteEntry} from '../net/types.ts';
import {cliName,resolveIf,extOf,cloneNet,patchDevice,hostLabel,mask2len,len2mask,netOf,isIp,parseCidr,inSubnet,ip2n,maskToWild,hopsFrom,pingTally,pidOf,serialOf,uptimeOf,linkUp,type NetExt,orderedPorts} from './common.ts';
import {orderedPorts as ports,type IfExt} from './common.ts';
type IfaceSpeed=NonNullable<NonNullable<NetExt['ifaces']>[string]['speed']>;
import * as P from './phys-show.ts';
import {specFor,showVersionLines,showPlatformLines,showLicenseLines} from '../specs/index.ts';
import {stackOf} from '../net/topology.ts';
import * as S from './show.ts';
import {bgpNeighbors} from '../net/features.ts';
import type {CliSession,CliResult} from './ios.ts';
import {hsrpState} from './ios.ts';
import {compileZones,type FwPolicy} from './firewall.ts';
import {poolSpan} from '../net/dhcpPool.ts';

export const junosPrompt=(d:Device,s:CliSession)=>`admin@${hostLabel(d)}${s.mode==='config'?'#':'>'}`;
const ifn=(d:Device,p:string)=>cliName(d,p);

/** Running configuration rendered as `set` statements. */
export function junosSet(d:Device):string[]{
 const n=extOf(d),L:string[]=[`set system host-name ${hostLabel(d)}`];
 if(n.enableSecret)L.push(`set system root-authentication encrypted-password "$6$${n.enableSecret.length}"`);
 const aes=new Map<number,{mode:string;ports:string[]}>();for(const p of ports(d)){const cg=n.ifaces?.[p]?.channelGroup;if(cg){const e=aes.get(cg.id)??{mode:cg.mode,ports:[]};e.ports.push(p);aes.set(cg.id,e);}}
 if(aes.size)L.push(`set chassis aggregated-devices ethernet device-count ${Math.max(...aes.keys())+1}`);
 for(const [p,bo] of Object.entries((n as NetExt&{breakout?:Record<string,{legs:number;speed:string}>}).breakout??{})){const k=ifn(d,p).match(/^\w+-(\d+)\/(\d+)\/(\d+)/);if(k)L.push(`set chassis fpc ${k[1]} pic ${k[2]} port ${k[3]} channel-speed ${bo.speed}`);}
 for(const p of ports(d)){const c=n.ifaces?.[p]??{},I=ifn(d,p);
  if(c.channelGroup){L.push(`set interfaces ${I} ${/^ge-/.test(I)?'ether':'ether'}-options 802.3ad ae${c.channelGroup.id}`);continue;}
  if(c.description)L.push(`set interfaces ${I} description "${c.description}"`);
  if(c.voiceVlan!==undefined)L.push(`set switch-options voip interface ${I}.0 vlan ${n.vlans?.[String(c.voiceVlan)]??c.voiceVlan}`); /* ELS voice VLAN — kept across commits */
  if(d.disabled.includes(p))L.push(`set interfaces ${I} disable`);
  {const x=c as IfExt;if(x.mtu)L.push(`set interfaces ${I} mtu ${x.mtu}`);if(c.speed&&c.speed!=='auto')L.push(`set interfaces ${I} speed ${({'10':'10m','100':'100m','1000':'1g','10000':'10g','25000':'25g','40000':'40g','100000':'100g','400000':'400g'} as Record<string,string>)[c.speed]??c.speed}`);
   if(x.fec)L.push(`set interfaces ${I} gigether-options fec ${x.fec==='rs'?'fec91':x.fec==='fc'?'fec74':'none'}`);
   if(x.poe)L.push(x.poe.mode==='never'?`set poe interface ${I} disable`:x.poe.max?`set poe interface ${I} maximum-power ${x.poe.max}`:`set poe interface ${I}`);
   if(x.lldp&&(x.lldp.tx===false||x.lldp.rx===false))L.push(`set protocols lldp interface ${I} disable`);
   if(x.storm?.broadcast!==undefined){L.push(`set forwarding-options storm-control-profiles SC-${x.storm.broadcast} all bandwidth-percentage ${x.storm.broadcast}`,`set interfaces ${I} unit 0 family ethernet-switching storm-control SC-${x.storm.broadcast}`);}}
  if(c.ip&&c.mask)L.push(`set interfaces ${I} unit 0 family inet address ${c.ip}/${mask2len(c.mask)}`);
  else if(c.routed&&d.kind==='switch')L.push(`set interfaces ${I} unit 0 family inet`);
  for(const [k,sb] of Object.entries(c.sub??{})){L.push(`set interfaces ${I} unit ${k} vlan-id ${sb.vlan}`);if(sb.ip)L.push(`set interfaces ${I} unit ${k} family inet address ${sb.ip}/${mask2len(sb.mask)}`);}
  const pf=d.portProfiles?.[p];
  if(d.kind==='switch'&&pf&&!c.routed){L.push(`set interfaces ${I} unit 0 family ethernet-switching interface-mode ${pf.mode}`);
   const names=(pf.mode==='access'?[pf.vlan]:pf.allowed.length>=4094?['all']:pf.allowed).map(v=>v==='all'?'all':vname(n,v as number));
   for(const v of names)L.push(`set interfaces ${I} unit 0 family ethernet-switching vlan members ${v}`);if(pf.mode==='trunk'&&c.nativeVlan&&c.nativeVlan!==1)L.push(`set interfaces ${I} native-vlan-id ${c.nativeVlan}`);}
  if(c.ip&&c.aclIn)L.push(`set interfaces ${I} unit 0 family inet filter input ${c.aclIn}`);if(c.ip&&c.aclOut)L.push(`set interfaces ${I} unit 0 family inet filter output ${c.aclOut}`);
 }
 for(const [id,e] of aes){if(e.mode==='active'||e.mode==='passive')L.push(`set interfaces ae${id} aggregated-ether-options lacp ${e.mode}`);if(e.ports.some(p=>(n.ifaces?.[p] as {lacpRate?:string}|undefined)?.lacpRate==='fast'))L.push(`set interfaces ae${id} aggregated-ether-options lacp periodic fast`);{const ml=(n.portChannels as Record<string,{minLinks?:number}>|undefined)?.[String(id)]?.minLinks;if(ml)L.push(`set interfaces ae${id} aggregated-ether-options minimum-links ${ml}`);}const pf=d.portProfiles?.[e.ports[0]];if(pf){L.push(`set interfaces ae${id} unit 0 family ethernet-switching interface-mode ${pf.mode}`);for(const v of (pf.mode==='access'?[pf.vlan]:pf.allowed.length>=4094?['all']:pf.allowed))L.push(`set interfaces ae${id} unit 0 family ethernet-switching vlan members ${v==='all'?'all':vname(n,v as number)}`);}}
 for(const [ae,x] of Object.entries((n as NetExt&{aePending?:Record<string,{pf:PortProfile;mode?:string}>}).aePending??{})){if(aes.has(Number(ae.slice(2))))continue;if(x.mode)L.push(`set interfaces ${ae} aggregated-ether-options lacp ${x.mode}`);L.push(`set interfaces ${ae} unit 0 family ethernet-switching interface-mode ${x.pf.mode}`);for(const v of (x.pf.mode==='access'?[x.pf.vlan]:x.pf.allowed))L.push(`set interfaces ${ae} unit 0 family ethernet-switching vlan members ${vname(n,v)}`);}
 for(const [v,s] of Object.entries(n.svis??{}))if(s.ip&&s.mask){if(s.description)L.push(`set interfaces irb unit ${v} description "${s.description}"`);const a=`set interfaces irb unit ${v} family inet address ${s.ip}/${mask2len(s.mask)}`;L.push(a);
  for(const [g,x] of Object.entries(s.standby??{})){if(x.ip)L.push(`${a} vrrp-group ${g} virtual-address ${x.ip}`);if(x.priority!==undefined)L.push(`${a} vrrp-group ${g} priority ${x.priority}`);if(x.preempt)L.push(`${a} vrrp-group ${g} preempt`);}
  const sx=s as {aclIn?:string;aclOut?:string};if(sx.aclIn)L.push(`set interfaces irb unit ${v} family inet filter input ${sx.aclIn}`);if(sx.aclOut)L.push(`set interfaces irb unit ${v} family inet filter output ${sx.aclOut}`);}
 {// firewall filters from ACLs
  const pfx=(a?:string,w?:string)=>!a||a==='any'?undefined:a.startsWith('host ')?`${a.slice(5)}/32`:`${a}/${mask2len(maskToWild(w&&isIp(w)?w:'0.0.0.0'))}`;
  /* rules that came from one named term (a term with two source-addresses is two rules) print back as that term, so a typed name such as SSH-ALLOWED survives the commit and the next `set … term SSH-ALLOWED …` extends it in place instead of adding a term at the end */
  for(const [name,acl] of Object.entries(n.acls??{})){if(/^ZONE-|^NAT-ZONE$/.test(name))continue;const terms=new Map<string,typeof acl.rules>();for(const r of [...acl.rules].sort((a,z)=>a.seq-z.seq)){const k=(r as {term?:string}).term??`t${r.seq}`;terms.set(k,[...(terms.get(k)??[]),r]);}
   for(const [tn,rs] of terms){const T=`set firewall family inet filter ${name} term ${tn}`,r=rs[0];for(const sa of new Set(rs.map(x=>pfx(x.src,x.srcWild))))if(sa)L.push(`${T} from source-address ${sa}`);if(acl.type==='extended')for(const da of new Set(rs.map(x=>pfx(x.dst,x.dstWild))))if(da)L.push(`${T} from destination-address ${da}`);
    if(r.proto&&r.proto!=='ip')L.push(`${T} from protocol ${r.proto}`);if(r.dport!==undefined)L.push(`${T} from destination-port ${r.dport}`);L.push(`${T} then ${r.action==='permit'?'accept':'discard'}`);}}}
 {// DHCP relay (helpers) and DHCP server pools
  const relay=Object.entries(n.svis??{}).map(([v,s])=>({v,h:s.helper??n.helpers?.[`Vlan${v}`]??[]})).filter(x=>x.h.length);const groups=new Map<string,string>();
  for(const x of relay){const k=x.h.join(' ');let g=groups.get(k);if(!g){g=`RELAY${groups.size+1}`;groups.set(k,g);for(const h of x.h)L.push(`set forwarding-options dhcp-relay server-group ${g} ${h}`);L.push(`set forwarding-options dhcp-relay group ${g} active-server-group ${g}`);}L.push(`set forwarding-options dhcp-relay group ${g} interface irb.${x.v}`);}
  for(const p of n.dhcpPools??[]){if(!p.network)continue;const sp=poolSpan(p),lo=sp?.first??'',hi=sp?.last??''; /* runs or single addresses (src/net/dhcpPool.ts, B6-1) */
   const P=`set access address-assignment pool ${p.name} family inet`;L.push(`${P} network ${p.network}/${mask2len(p.mask)}`);if(lo)L.push(`${P} range R1 low ${lo} high ${hi}`);if(p.gateway)L.push(`${P} dhcp-attributes router ${p.gateway}`);if(p.dns)L.push(`${P} dhcp-attributes name-server ${p.dns}`);
   const v=Object.entries(n.svis??{}).find(([,s])=>s.ip&&s.mask&&inSubnet(s.ip,p.network,p.mask))?.[0];if(v)L.push(`set system services dhcp-local-server group ${p.name} interface irb.${v}`);}}
 for(const [k,l] of Object.entries(n.loopbacks??{})){if(l.ip&&l.mask)L.push(`set interfaces lo0 unit ${k} family inet address ${l.ip}/${mask2len(l.mask)}`);else L.push(`set interfaces lo0 unit ${k} family inet`);if(l.description)L.push(`set interfaces lo0 unit ${k} description "${l.description}"`);if(l.shutdown)L.push(`set interfaces lo0 unit ${k} disable`);}
 if(n.mgmtAcl)L.push(`set interfaces lo0 unit 0 family inet filter input ${n.mgmtAcl}`); /* the lo0 input filter guards the Routing Engine: Junos's way of limiting who may open SSH/telnet (net.mgmtAcl) */
 for(const [v,nm] of Object.entries(n.vlans??{})){L.push(`set vlans ${nm} vlan-id ${v}`);if(n.svis?.[v])L.push(`set vlans ${nm} l3-interface irb.${v}`);}
 for(const r of (n.routes??[]).filter(x=>!(x as {vrf?:string}).vrf))L.push(r.ad&&r.ad!==5?`set routing-options static route ${r.prefix}/${mask2len(r.mask)} qualified-next-hop ${r.nextHop} preference ${r.ad}`:`set routing-options static route ${r.prefix}/${mask2len(r.mask)} next-hop ${r.nextHop}`); /* a backup next-hop with its own preference is a qualified-next-hop (two plain next-hops = ECMP) */
 {const x=n as NetExt&{ipv6Routes?:{prefix:string;len:number;nextHop?:string}[];loopbacks?:Record<string,{ipv6?:Ip6If}>};const v6=(nm:string,u:string,v?:Ip6If)=>{if(!v)return;for(const a of v.addresses??[])L.push(`set interfaces ${nm} unit ${u} family inet6 address ${a.addr}/${a.len}${a.eui64?' eui-64':''}`);if((v.addresses?.length)&&!v.nd?.suppressRa)L.push(`set protocols router-advertisement interface ${nm}.${u}`);if(v.ospf)L.push(`set protocols ospf3 area ${areaDot(v.ospf.area)} interface ${nm}.${u}`);};
  for(const p of ports(d)){const c=n.ifaces?.[p] as {ipv6?:Ip6If;sub?:Record<string,{ipv6?:Ip6If}>}|undefined;if(!c)continue;v6(ifn(d,p),'0',c.ipv6);for(const [k,sb] of Object.entries(c.sub??{}))v6(ifn(d,p),k,sb.ipv6);}
  for(const [k,s2] of Object.entries(n.svis??{}))v6('irb',k,(s2 as {ipv6?:Ip6If}).ipv6);for(const [k,l2] of Object.entries(x.loopbacks??{}))v6('lo0',k,l2.ipv6);
  for(const r of x.ipv6Routes??[])if(r.nextHop)L.push(`set routing-options rib inet6.0 static route ${r.prefix}/${r.len} next-hop ${r.nextHop}`);}
 const gRid=n.ospf?.routerId??(n as {junosRouterId?:string}).junosRouterId;if(gRid)L.push(`set routing-options router-id ${gRid}`);
 {const oaNum=(v:unknown)=>typeof v==='number'?v:v&&typeof v==='object'&&'area' in v?Number((v as {area:number}).area):undefined;
  const hasIfOa=ports(d).some(p=>oaNum(n.ifaces?.[p]?.ospfArea)!==undefined)||Object.values(n.loopbacks??{}).some(l=>oaNum((l as {ospfArea?:unknown}).ospfArea)!==undefined)||Object.values(n.svis??{}).some(s2=>oaNum((s2 as {ospfArea?:unknown}).ospfArea)!==undefined);
  if(n.ospf||hasIfOa){const os=n.ospf??{pid:1,networks:[]};
   for(const p of ports(d)){const c=n.ifaces?.[p];const oa=oaNum(c?.ospfArea)??(c?.ip&&c?.mask?os.networks.find(x=>x.net===c.ip||(isIp(x.wildcard)&&inSubnet(c.ip!,x.net,maskToWild(x.wildcard))))?.area:undefined);
    if(oa!==undefined)L.push(`set protocols ospf area ${areaDot(oa)} interface ${ifn(d,p)}.0${os.passive?.includes(p)?' passive':''}`);}
   for(const [k,l] of Object.entries(n.loopbacks??{})){const oa=oaNum((l as {ospfArea?:unknown}).ospfArea)??(l.ip?os.networks.find(x=>x.net===l.ip||(isIp(x.wildcard)&&inSubnet(l.ip,x.net,maskToWild(x.wildcard))))?.area:undefined);if(oa!==undefined)L.push(`set protocols ospf area ${areaDot(oa)} interface lo0.${k}${os.passive?.includes('Loopback'+k)?' passive':''}`);}
   for(const [v,sv] of Object.entries(n.svis??{})){const oa=oaNum((sv as {ospfArea?:unknown}).ospfArea)??(sv.ip?os.networks.find(x=>x.net===sv.ip||(isIp(x.wildcard)&&inSubnet(sv.ip!,x.net,maskToWild(x.wildcard))))?.area:undefined);if(oa!==undefined)L.push(`set protocols ospf area ${areaDot(oa)} interface irb.${v}${(os.passive??[]).some(q=>q===`Vlan${v}`||q==='default')?' passive':''}`);}}}
 if(n.bgp){L.push(`set routing-options autonomous-system ${n.bgp.asn}`);if(n.bgp.routerId&&((n as {junosBgpRid?:string}).junosBgpRid||n.bgp.routerId!==gRid))L.push(`set protocols bgp router-id ${n.bgp.routerId}`);if(n.bgp.networks.length){for(const x of n.bgp.networks)L.push(`set policy-options policy-statement EXPORT term ${x.prefix.replace(/\./g,'-')} from route-filter ${x.prefix}/${mask2len(x.mask)} exact`);L.push('set policy-options policy-statement EXPORT then accept');}
  for(const x of n.bgp.neighbors){const g2=x.remoteAs===n.bgp.asn?'IBGP':'EBGP';L.push(`set protocols bgp group ${g2} type ${g2==='IBGP'?'internal':'external'}`,`set protocols bgp group ${g2} neighbor ${x.ip}${g2==='EBGP'?` peer-as ${x.remoteAs}`:''}`);if(n.bgp.networks.length)L.push(`set protocols bgp group ${g2} export EXPORT`);}}
 if(n.isis){
  if(n.isis.net)L.push(`set interfaces lo0 unit 0 family iso address ${n.isis.net}`);
  if(n.isis.isType==='level-2-only')L.push('set protocols isis level 1 disable');
  if(n.isis.isType==='level-1')L.push('set protocols isis level 2 disable');
  for(const p of ports(d)){const ic=n.ifaces?.[p];if(!ic?.isis)continue;const nm=ifn(d,p);L.push(`set interfaces ${nm} unit 0 family iso`);L.push(`set protocols isis interface ${nm}.0${ic.isis.passive?' passive':ic.isis.network==='point-to-point'?' point-to-point':''}`);if(ic.isis.metric)L.push(`set protocols isis interface ${nm}.0 level 2 metric ${ic.isis.metric}`);if(ic.bfd)L.push(`set protocols isis interface ${nm}.0 bfd-liveness-detection minimum-interval ${ic.bfdTimers?.tx??50}`,`set protocols isis interface ${nm}.0 bfd-liveness-detection multiplier ${ic.bfdTimers?.mult??3}`);}
 }
 if(n.stp?.priority!==undefined)L.push(`set protocols rstp bridge-priority ${n.stp.priority?`${n.stp.priority/1024}k`:'0'}`); /* Junos writes 0 as `0`, the rest in k */
 for(const [v,p] of Object.entries(n.stpVlan??{}).sort((a,z)=>+a[0]-+z[0]))L.push(`set protocols vstp vlan ${v==='1'&&!n.vlans?.['1']?'default':vname(n,+v)} bridge-priority ${p?`${p/1024}k`:'0'}`); /* VLAN 1 is the factory `default` VLAN on Junos */ /* per-VLAN priority = VSTP */
 {const x=n as NetExt&{lagHash?:string;mgmt?:{ip?:string;mask?:string;gateway?:string;vrf?:string;description?:string;shutdown?:boolean};storm?:{vlans?:Record<string,{broadcast?:number}>}};
  if(x.lagHash){L.push('set forwarding-options enhanced-hash-key family inet layer-3');if(x.lagHash==='src-dst-ip-l4port')L.push('set forwarding-options enhanced-hash-key family inet layer-4');}
  const mgIf=/^(mx|srx|ptx)/.test(String(d.reference??d.modelKey))?'fxp0':'em0',mgDis=Boolean(x.mgmt?.shutdown)||d.disabled.includes('Mgmt0');
  if(x.mgmt||mgDis){const inst=x.mgmt?x.mgmt.vrf!=='default':false;if(inst&&x.mgmt?.ip)L.push('set system management-instance');if(x.mgmt?.description)L.push(`set interfaces ${mgIf} description "${x.mgmt.description}"`);if(mgDis)L.push(`set interfaces ${mgIf} disable`);if(x.mgmt?.ip)L.push(`set interfaces ${mgIf} unit 0 family inet address ${x.mgmt.ip}/${mask2len(x.mgmt.mask!)}`);if(x.mgmt?.gateway)L.push(inst?`set routing-instances mgmt_junos routing-options static route 0.0.0.0/0 next-hop ${x.mgmt.gateway}`:`set routing-options static route 0.0.0.0/0 next-hop ${x.mgmt.gateway}`);}
  for(const [v,st] of Object.entries(x.storm?.vlans??{})){const nm=Object.entries(n.vlans??{}).find(([id])=>id===v)?.[1]??`vlan${v}`;const pn=(st as {profile?:string}).profile??`SC-${st.broadcast}`;if(st.broadcast!==undefined)L.push(`set forwarding-options storm-control-profiles ${pn} all bandwidth-percentage ${st.broadcast}`,`set vlans ${nm} forwarding-options storm-control ${pn}`);}}
 {const sv=n.services??{};if(n.domain)L.push(`set system domain-name ${n.domain}`);for(const x of n.nameServers??[])L.push(`set system name-server ${x}`);if(sv.ssh?.enabled)L.push('set system services ssh');if(sv.telnet?.enabled)L.push('set system services telnet');if(sv.http?.enabled)L.push(`set system services web-management ${sv.http.https?'https':'http'}`);
  for(const x of sv.ntp?.servers??[])L.push(`set system ntp server ${x}`);for(const c of sv.snmp?.communities??[])L.push(`set snmp community ${c.name} authorization read-${c.mode==='ro'?'only':'write'}`);for(const h of sv.syslog?.hosts??[])L.push(`set system syslog host ${h} any notice`);
  for(const u of n.users??[])L.push(`set system login user ${u.name} class ${u.privilege>=15?'super-user':'read-only'} authentication encrypted-password "$6$${(u.secret??'').length}"`);}
 junos45FixGroups(n,L);L.push(...junos45Set(J45,d,n)); /* v45: VRFs, MPLS/LDP, BGP policy, 802.1X, multicast (src/cli/junos45.ts) */
 L.push(...(((n as {junosSecurity?:string[]}).junosSecurity)??[]));
 return L;
}
const J45:J45Api={resolveIf:(d,x)=>resolveIf(d,x),ifn:(d,p)=>ifn(d,p),ports:(d)=>ports(d)};
type Commit={at:string;set:string[]};
const commits=(d:Device):Commit[]=>((d.net??{}) as {junosCommits?:Commit[]}).junosCommits??[];
const vname=(n:NetExt,v:number)=>n.vlans?.[String(v)]??`vlan${v}`;
const areaDot=(a:number)=>[24,16,8,0].map(s=>Math.floor(a/2**s)%256).join('.');

type Applied={name:string;disabled:string[];portProfiles:Record<string,PortProfile>;net:NetExt};
/** IPv6 target object for `set interfaces X unit N family inet6 …` (lo0 / irb / physical unit 0 / sub-unit) */
const jIf=(d:Device,x:string)=>{const p=ports(d).includes(x)?x:resolveIf(d,x);return p?ifn(d,p):x;};
function v6Target(n:NetExt,d:Device,ifn:string,unit:string):{ipv6?:Ip6If}|undefined{const x=n as NetExt&{loopbacks?:Record<string,{ip:string;mask:string;ipv6?:Ip6If}>};
 if(ifn==='lo0'){x.loopbacks??={};return x.loopbacks[unit]??={ip:'',mask:''};}if(ifn==='irb'){n.svis??={};return (n.svis[unit]??={}) as {ipv6?:Ip6If};}
 const p=resolveIf(d,ifn);if(!p)return undefined;n.ifaces??={};const c=(n.ifaces[p]??={}) as NonNullable<NetExt['ifaces']>[string]&{ipv6?:Ip6If};if(unit==='0'){if(d.kind==='switch')c.routed=true;return c;}c.sub??={};return (c.sub[unit]??={vlan:Number(unit),ip:'',mask:''}) as {ipv6?:Ip6If};}
function parseSet(d:Device,lines:string[]):{ok:true;v:Applied}|{ok:false;err:string}{
 const n=cloneNet(d);n.ifaces={};n.svis={};n.vlans={};n.routes=[];n.loopbacks={};delete (n as NetExt&{breakout?:unknown}).breakout;delete n.stpVlan;if(n.stp){const {priority:_bp,...st}=n.stp;n.stp=st;} /* rebuilt from `set protocols rstp bridge-priority` like VSTP: before, `delete protocols rstp bridge-priority` + commit kept the old priority (B3) */const vstp:{vlan:string;prio:number}[]=[];const routePref:Record<string,number>={};const keepOspf=n.ospf;delete n.ospf;delete n.nameServers;n.users=[] as NonNullable<NetExt["users"]>;if(n.services){delete n.services.ssh;delete n.services.telnet;delete n.services.ntp;delete n.services.snmp;delete n.services.syslog;delete n.services.http;}
 const v6ifs:{key:string;v:NonNullable<Ip6If>}[]=[];const ospf3:Record<string,{area:number;passive:boolean}>={};const raIfs=new Set<string>();delete (n as {ipv6Routes?:unknown}).ipv6Routes;delete (n as {ospfv3?:unknown}).ospfv3;delete (n as {ipv6Routing?:unknown}).ipv6Routing;
 let name=d.name;const disabled:string[]=[],pp:Record<string,PortProfile>={},members:Record<string,string[]>={},modes:Record<string,'access'|'trunk'>={};
 const aeRate:Record<string,string>={},aeMin:Record<string,number>={};const hashL:Record<string,boolean>={};let mgmtInst=false;const mgmtX:{ip?:string;mask?:string;gateway?:string;description?:string;shutdown?:boolean}={};const vlanStorm:Record<string,number>={},vlanStormName:Record<string,string>={};const aeMode:Record<string,'active'|'passive'>={},aeOf:Record<string,string>={};let asn:number|undefined;const groups:Record<string,{type?:string;peerAs?:number;nbrs:Record<string,number|undefined>;exports:string[]}>={};const policies:Record<string,{prefix:string;mask:string}[]>={};let bgpRid:string|undefined,rid:string|undefined;delete n.bgp;delete (n as {junosRouterId?:string}).junosRouterId;delete (n as {junosBgpRid?:string}).junosBgpRid;
 for(const p of Object.keys(n.ifaces??{}))void p;
 const vlanIds:Record<string,number>={};const filters:Record<string,{term:string;src?:{ip:string;mask:string}[];dst?:{ip:string;mask:string}[];proto?:string;dport?:number;action?:'permit'|'deny'}[]>={};let loFilter:string|undefined;delete n.mgmtAcl;const relayServers:Record<string,string[]>={},relayGroups:Record<string,{sg?:string;ifs:string[]}>={};const pools:Record<string,{net?:string;mask?:string;lo?:string;hi?:string;gw?:string;dns?:string}>={};
 const stormProfiles:Record<string,number>={};
 for(const l of lines){const m=l.match(/^set vlans (\S+) vlan-id (\d+)/);if(m)vlanIds[m[1]]=Number(m[2]);const sm=l.match(/^set forwarding-options storm-control-profiles (\S+) all bandwidth-percentage (\d+)/);if(sm)stormProfiles[sm[1]]=Number(sm[2]);}
 const ordered=[...lines.filter(l=>!/^set protocols ospf/.test(l)),...lines.filter(l=>/^set protocols ospf/.test(l))];
 for(const l of ordered){
  const t=l.split(/\s+/).slice(1);let m:RegExpMatchArray|null;
  if((m=l.match(/^set interfaces (\S+) unit (\d+) family inet6 address (\S+?)( eui-64)?$/))){const pf=parse6Prefix(m[3]);if(!pf)return {ok:false,err:bad(l,m[3])};const tgt=v6Target(n,d,m[1],m[2]);if(!tgt)return {ok:false,err:`[edit interfaces]\n  '${m[1]}'\n    error: device ${m[1]} not found\nerror: configuration check-out failed`};const v=(tgt.ipv6??={});v.addresses=[...(v.addresses??[]),{addr:m[4]?net6(pf.addr,64):pf.addr,len:pf.len,...(m[4]?{eui64:true}:{}),...(/^fe80/i.test(pf.addr)?{linkLocal:true}:{})}];v6ifs.push({key:`${m[1]}.${m[2]}`,v});n.ipv6Routing=true;}
  else if((m=l.match(/^set routing-options rib inet6\.0 static route (\S+) next-hop (\S+)$/))){const pf=parse6Prefix(m[1]);if(!pf||!isIp6(m[2]))return {ok:false,err:bad(l,pf?m[2]:m[1])};n.ipv6Routes=[...(n.ipv6Routes??[]),{prefix:net6(pf.addr,pf.len),len:pf.len,nextHop:norm6(m[2])}];}
  else if((m=l.match(/^set protocols ospf3 area (\S+) interface (\S+?)(?:\.(\d+))?( passive)?$/))){const ar=isIp(m[1])?ip2n(m[1]):Number(m[1]);ospf3[`${m[2]}.${m[3]??'0'}`]={area:ar,passive:!!m[4]};}
  else if((m=l.match(/^set protocols router-advertisement interface (\S+?)(?:\.(\d+))?(?: .*)?$/)))raIfs.add(`${m[1]}.${m[2]??'0'}`);
  else if((m=l.match(/^set system host-name (\S+)/)))name=m[1];
  else if((m=l.match(/^set system root-authentication (?:plain-text-password-value|encrypted-password) "?([^"]+)"?/)))n.enableSecret=/^\$6\$/.test(m[1])?(d.net?.enableSecret??m[1]):m[1];
  else if((m=l.match(/^set interfaces (ae\d+) aggregated-ether-options lacp periodic (fast|slow)$/)))aeRate[m[1]]=m[2];
  else if((m=l.match(/^set interfaces (ae\d+) aggregated-ether-options minimum-links (\d+)$/))){const v=+m[2];if(!(v>=1&&v<=64))return {ok:false,err:bad(l,m[2])};aeMin[m[1]]=v;}
  else if((m=l.match(/^set interfaces (ae\d+) aggregated-ether-options lacp (active|passive)/)))aeMode[m[1]]=m[2] as 'active'|'passive';
  else if((m=l.match(/^set interfaces (ae\d+) unit 0 family ethernet-switching interface-mode (access|trunk)/)))modes[m[1]]=m[2] as 'access'|'trunk';
  else if((m=l.match(/^set interfaces (ae\d+) unit 0 family ethernet-switching vlan members (\S+)/)))(members[m[1]]??=[]).push(m[2]);
  /* v42 breakout: `set chassis fpc F pic P port N channel-speed 10g|25g|50g|100g` → net.breakout[head] (same shape as EOS / NX-OS) */
  else if((m=l.match(/^set chassis fpc (\d+) pic (\d+) port (\d+) channel-speed (10g|25g|50g|100g)$/))){const at0=`${m[1]}/${m[2]}/${m[3]}`,head=(resolveIf(d,`et-${at0}`)??resolveIf(d,`xe-${at0}`)??resolveIf(d,`et-${at0}:0`)??resolveIf(d,`xe-${at0}:0`))?.split('/')[0]; /* with the breakout cable already in, the port is listed as its lanes */
   if(!head||__pm(d,head)!=='fiber')return {ok:false,err:`[edit chassis fpc ${m[1]} pic ${m[2]} port ${m[3]}]\n  'channel-speed'\n    error: port ${m[3]} does not support channelization\nerror: configuration check-out failed`};
   const cage=cageLanes(physicalPortForSlot(d,head)?.connector)??{gbps:40,lanes:4},rate=cage.gbps;const leg=Number(m[4].replace('g',''));if(leg>=rate||(leg<=25?leg>rate/cage.lanes:rate%leg))return {ok:false,err:`[edit chassis fpc ${m[1]} pic ${m[2]} port ${m[3]}]\n  'channel-speed ${m[4]}'\n    error: invalid channel speed for a ${rate}G port\nerror: configuration check-out failed`};
   const bx=n as NetExt&{breakout?:Record<string,{legs:number;speed:string}>};bx.breakout??={};bx.breakout[head]={legs:leg<=25?4:rate/leg,speed:m[4]};}
  else if(/^set interfaces ae\d+ /.test(l)||/^set chassis /.test(l))continue;
  else if((m=l.match(/^set interfaces (\S+) (?:ether|gigether)-options 802\.3ad (ae\d+)/))){const p=resolveIf(d,m[1]);if(!p)return {ok:false,err:`[edit interfaces]\n  '${m[1]}'\n    error: device ${m[1]} not found\nerror: configuration check-out failed`};aeOf[p]=m[2];}
  else if((m=l.match(/^set routing-options autonomous-system (\d+)/)))asn=Number(m[1]);
  else if((m=l.match(/^set protocols bgp group (\S+) (type (internal|external)|peer-as (\d+)|neighbor (\S+)(?: peer-as (\d+))?|export (\S+))/))){const g2=groups[m[1]]??={nbrs:{},exports:[]};if(m[3])g2.type=m[3];else if(m[4])g2.peerAs=Number(m[4]);else if(m[5]){if(!isIp(m[5]))return {ok:false,err:bad(l,m[5])};g2.nbrs[m[5]]=m[6]?Number(m[6]):g2.nbrs[m[5]];}else if(m[7])g2.exports.push(m[7]);}
  else if((m=l.match(/^set protocols bgp (?:local-as|router-id) (\S+)/))){if(/router-id/.test(l))bgpRid=m[1];else asn=Number(m[1]);}
  else if((m=l.match(/^set policy-options policy-statement (\S+) term \S+ from route-filter (\S+) (exact|orlonger)/))){const cd=parseCidr(m[2]);if(!cd)return {ok:false,err:bad(l,m[2])};(policies[m[1]]??=[]).push({prefix:netOf(cd.ip,cd.mask),mask:cd.mask});}
  else if(/^set policy-options /.test(l))continue;
  else if((m=l.match(/^set interfaces lo0 unit (\d+) family inet address (\S+)/))){const c=parseCidr(m[2]);if(!c)return {ok:false,err:bad(l,m[2])};n.loopbacks??={};n.loopbacks[m[1]]={...(n.loopbacks[m[1]]??{}),ip:c.ip,mask:c.mask};}
  else if((m=l.match(/^set interfaces lo0 unit (\d+) family inet$/))){n.loopbacks??={};n.loopbacks[m[1]]??={ip:'',mask:''};}
  else if((m=l.match(/^set interfaces lo0 unit (\d+) (description "?([^"]*)"?|disable)$/))){n.loopbacks??={};const lb=n.loopbacks[m[1]]??={ip:'',mask:'255.255.255.255'};if(m[2]==='disable')lb.shutdown=true;else lb.description=m[3];}
  else if((m=l.match(/^set interfaces lo0 unit \d+ family iso address (\S+)$/))){n.isis={...(n.isis??{}),net:m[1].toLowerCase(),metricStyle:'wide'};}
  else if((m=l.match(/^set interfaces lo0 unit 0 family inet filter input (\S+)$/)))loFilter=m[1]; /* lo0 is not a port: only its input filter is kept, as net.mgmtAcl (who may log in) */
  else if((m=l.match(/^set interfaces irb unit (\d+) description "?([^"]*)"?$/))){const sv=n.svis![m[1]]??={};sv.description=m[2];}
  else if((m=l.match(/^set interfaces irb unit (\d+) family inet address (\S+) vrrp-group (\d+) (virtual-address (\S+)|priority (\d+)|preempt|accept-data)$/))){const sv=n.svis![m[1]]??={};sv.standby??={};const g=sv.standby[m[3]]??={proto:'vrrp'};if(m[5])g.ip=m[5];if(m[6])g.priority=Number(m[6]);if(m[4]==='preempt')g.preempt=true;}
  else if((m=l.match(/^set interfaces irb unit (\d+) family inet address (\S+)/))){const c=parseCidr(m[2]);if(!c)return {ok:false,err:bad(l,m[2])};n.svis![m[1]]={...n.svis![m[1]],ip:c.ip,mask:c.mask};}
  else if((m=l.match(/^set interfaces irb unit (\d+) family inet filter (input|output) (\S+)/))){const sv=n.svis![m[1]]??={};(sv as {aclIn?:string;aclOut?:string})[m[2]==='input'?'aclIn':'aclOut']=m[3];}
  else if((m=l.match(/^set firewall family inet filter (\S+) term (\S+) (from (source-address|destination-address) (\S+)|from protocol (\S+)|from destination-port (\S+)|then (accept|discard|reject))$/))){const f=(filters[m[1]]??=[]);let t=f.find(x=>x.term===m![2]);if(!t){t={term:m[2]};f.push(t);}
   if(m[4]==='source-address'||m[4]==='destination-address'){const c=parseCidr(m[5].includes('/')?m[5]:m[5]+'/32');if(!c)return {ok:false,err:bad(l,m[5])};const k=m[4]==='source-address'?'src':'dst';if(!(t[k]??=[]).some(x=>x.ip===c.ip&&x.mask===c.mask))t[k]!.push(c);} /* a term matches any of its source-addresses: a second one admits another host in the same place */else if(m[6])t.proto=m[6];else if(m[7])t.dport=Number(m[7].replace(/^http$/,'80').replace(/^https$/,'443').replace(/^ssh$/,'22'));else if(m[8])t.action=m[8]==='accept'?'permit':'deny';}
  else if((m=l.match(/^set forwarding-options (?:enhanced-)?hash-key family inet (layer-3|layer-4)$/)))hashL[m[1]]=true;
  else if(l==='set system management-instance')mgmtInst=true;
  else if((m=l.match(/^set interfaces (?:em0|fxp0) unit 0 family inet address (\S+)\/(\d+)$/))){if(!isIp(m[1])||+m[2]>32)return {ok:false,err:bad(l,m[1])};mgmtX.ip=m[1];mgmtX.mask=len2mask(+m[2]);}
  else if((m=l.match(/^set interfaces (?:em0|fxp0) (description "?(.*?)"?|disable|unit 0 family inet)$/))){if(m[1]==='disable')mgmtX.shutdown=true;else if(m[2]!==undefined)mgmtX.description=m[2];}
  else if((m=l.match(/^set routing-instances mgmt_junos routing-options static route 0\.0\.0\.0\/0 next-hop (\S+)$/))){if(!isIp(m[1]))return {ok:false,err:bad(l,m[1])};mgmtX.gateway=m[1];}
  else if(/^set routing-instances /.test(l))continue; /* v45: parsed by junos45Parse */
  else if((m=l.match(/^set vlans (\S+) forwarding-options storm-control (\S+)$/))){const sp=stormProfiles[m[2]];if(sp===undefined)return {ok:false,err:`[edit vlans ${m[1]} forwarding-options]\n  'storm-control ${m[2]}'\n    Referenced storm-control profile ${m[2]} is not defined\nerror: configuration check-out failed`};vlanStorm[m[1]]=sp;vlanStormName[m[1]]=m[2];}
  else if((m=l.match(/^set forwarding-options dhcp-relay server-group (\S+) (\S+)$/))){if(!isIp(m[2]))return {ok:false,err:bad(l,m[2])};(relayServers[m[1]]??=[]).push(m[2]);}
  else if((m=l.match(/^set forwarding-options dhcp-relay group (\S+) (active-server-group (\S+)|interface irb\.(\d+))$/))){const g=relayGroups[m[1]]??={ifs:[]};if(m[3])g.sg=m[3];if(m[4])g.ifs.push(m[4]);}
  else if((m=l.match(/^set access address-assignment pool (\S+) family inet (network (\S+)|range \S+ low (\S+) high (\S+)|range \S+ (low|high) (\S+)|dhcp-attributes (router|name-server) (\S+))$/))){const pl=pools[m[1]]??={};if(m[3]){const c=parseCidr(m[3]);if(!c)return {ok:false,err:bad(l,m[3])};pl.net=netOf(c.ip,c.mask);pl.mask=c.mask;}if(m[4]&&m[5]){pl.lo=m[4];pl.hi=m[5];}if(m[6]==='low')pl.lo=m[7];if(m[6]==='high')pl.hi=m[7];if(m[8]==='router')pl.gw=m[9];if(m[8]==='name-server')pl.dns=m[9];}
  else if(/^set system services dhcp-local-server /.test(l)){}
  else if((m=l.match(/^set poe interface (\S+) (disable|maximum-power (\S+)|priority (high|low))$/))){const p=resolveIf(d,m[1]);if(!p)return {ok:false,err:bad(l,m[1])};const c=(n.ifaces![p]??={}) as IfExt;c.poe=m[2]==='disable'?{mode:'never'}:m[3]?{mode:'static',max:Number(m[3])}:c.poe??{mode:'auto'};}
  else if((m=l.match(/^set protocols lldp interface (\S+) disable$/))){if(m[1]!=='all'){const p=resolveIf(d,m[1]);if(!p)return {ok:false,err:bad(l,m[1])};((n.ifaces![p]??={}) as IfExt).lldp={tx:false,rx:false};}else (n as NetExt&{lldpRun?:boolean}).lldpRun=false;}
  else if(/^set protocols lldp interface all$/.test(l)){(n as NetExt&{lldpRun?:boolean}).lldpRun=true;}
  else if((m=l.match(/^set interfaces (\S+) (.*)$/))){
   const p=resolveIf(d,m[1]);if(!p)return {ok:false,err:`[edit interfaces]\n  '${m[1]}'\n    error: device ${m[1]} not found\nerror: configuration check-out failed`};
   const rest=m[2],c=(n.ifaces![p]??={});let r:RegExpMatchArray|null;
   if((r=rest.match(/^description "?(.*?)"?$/)))c.description=r[1];
   else if(rest==='disable')disabled.push(p);
   else if((r=rest.match(/^unit 0 family inet address (\S+)/))){const cd=parseCidr(r[1]);if(!cd)return {ok:false,err:bad(l,r[1])};c.ip=cd.ip;c.mask=cd.mask;if(d.kind==='switch')c.routed=true;}
   else if(/^unit 0 family inet$/.test(rest)){if(d.kind==='switch')c.routed=true;}
   else if(/^unit 0 family iso$/.test(rest)){c.isis={...(c.isis??{}),tag:'1'};if(d.kind==='switch')c.routed=true;}
   else if((r=rest.match(/^unit (\d+) vlan-id (\d+)(?: family inet address (\S+))?$/))){const cd=r[3]?parseCidr(r[3]):undefined;if(r[3]&&!cd)return {ok:false,err:bad(l,r[3])};c.sub??={};c.sub[r[1]]={...(c.sub[r[1]]??{ip:'',mask:''}),vlan:Number(r[2]),...(cd?{ip:cd.ip,mask:cd.mask}:{})};}
   else if((r=rest.match(/^unit (\d+) family inet address (\S+)/))){const cd=parseCidr(r[2]);if(!cd)return {ok:false,err:bad(l,r[2])};c.sub??={};c.sub[r[1]]={vlan:c.sub[r[1]]?.vlan??Number(r[1]),ip:cd.ip,mask:cd.mask};}
   else if((r=rest.match(/^unit 0 family ethernet-switching interface-mode (access|trunk)/)))modes[p]=r[1] as 'access'|'trunk';
   else if((r=rest.match(/^(?:unit 0 family ethernet-switching )?native-vlan-id (\d+)$/)))c.nativeVlan=Number(r[1]);
   else if((r=rest.match(/^mtu (\d+)$/))){const v=Number(r[1]);if(v<256||v>9216)return {ok:false,err:`[edit interfaces ${m[1]}]\n  'mtu ${v}'\n    error: Value ${v} is not within range (256..9216)\nerror: configuration check-out failed`};(c as IfExt).mtu=v;}
   else if((r=rest.match(/^speed (10m|100m|1g|2\.5g|10g|25g|40g|100g|400g)$/)))c.speed=({'10m':'10','100m':'100','1g':'1000','2.5g':'1000','10g':'10000','25g':'25000','40g':'40000','100g':'100000','400g':'400000'} as Record<string,IfaceSpeed>)[r[1]];
   else if((r=rest.match(/^(?:gig)?ether-options fec (fec91|fec74|fec108|none)$/)))(c as IfExt).fec=r[1]==='none'?'off':r[1]==='fec74'?'fc':'rs';
   else if((r=rest.match(/^(?:gig)?ether-options (no-auto-negotiation|auto-negotiation)$/))){}
   else if((r=rest.match(/^unit 0 family ethernet-switching storm-control (\S+)$/))){const sp=stormProfiles[r[1]];if(!sp)return {ok:false,err:`[edit interfaces ${m[1]} unit 0 family ethernet-switching]\n  'storm-control ${r[1]}'\n    Referenced storm-control profile ${r[1]} is not defined\nerror: configuration check-out failed`};(c as IfExt).storm={broadcast:sp};}
   else if((r=rest.match(/^unit 0 family inet filter (input|output) (\S+)$/)))c[r[1]==='input'?'aclIn':'aclOut']=r[2];
   else if((r=rest.match(/^unit 0 family ethernet-switching vlan members (\S+)/)))(members[p]??=[]).push(r[1]);
  }
  else if((m=l.match(/^set switch-options voip interface (\S+?)(?:\.0)? vlan (\S+)$/))){const p=resolveIf(d,m[1]);const v=vlanIds[m[2]]??(/^\d+$/.test(m[2])?Number(m[2]):undefined);if(!p||v===undefined)return {ok:false,err:bad(l,!p?m[1]:m[2])};(n.ifaces![p]??={}).voiceVlan=v;}
  else if((m=l.match(/^set vlans (\S+) vlan-id (\d+)/)))n.vlans![m[2]]=m[1];
  else if((m=l.match(/^set routing-options static route (\S+) qualified-next-hop (\S+)(?: preference (\d+))?$/))){const cd=parseCidr(m[1]);if(!cd||!isIp(m[2]))return {ok:false,err:bad(l,m[1])};const pf=m[3]?Number(m[3]):undefined;if(pf!==undefined&&!(pf>=0&&pf<=4294967295))return {ok:false,err:bad(l,m[3])};const pfx=netOf(cd.ip,cd.mask);const ex=n.routes!.find(r=>r.prefix===pfx&&r.mask===cd.mask&&r.nextHop===m![2]);if(ex){if(pf!==undefined)ex.ad=pf;}else n.routes!.push({prefix:pfx,mask:cd.mask,nextHop:m[2],...(pf!==undefined?{ad:pf}:{})});}
  else if((m=l.match(/^set routing-options static route (\S+) preference (\d+)$/))){const cd=parseCidr(m[1]);if(!cd)return {ok:false,err:bad(l,m[1])};const pfx=netOf(cd.ip,cd.mask);for(const r of n.routes!)if(r.prefix===pfx&&r.mask===cd.mask&&r.ad===undefined)r.ad=Number(m[2]);routePref[`${pfx}/${cd.mask}`]=Number(m[2]);}
  else if((m=l.match(/^set protocols vstp vlan (\S+) bridge-priority (?:(\d+)k|0)$/))){const pr=Number(m[2]??0)*1024;if(pr%4096||pr>61440)return {ok:false,err:`[edit protocols vstp vlan ${m[1]}]\n  'bridge-priority ${m[2]}k'\n    error: bridge-priority must be a multiple of 4k up to 60k\nerror: configuration check-out failed`};vstp.push({vlan:m[1],prio:pr});}
  else if(/^set protocols vstp( |$)/.test(l))continue;
  else if((m=l.match(/^set routing-options static route (\S+) next-hop (\S+)/))){const cd=parseCidr(m[1]);if(!cd||!isIp(m[2]))return {ok:false,err:bad(l,m[1])};n.routes!.push({prefix:netOf(cd.ip,cd.mask),mask:cd.mask,nextHop:m[2]});}
  else if((m=l.match(/^set routing-options router-id (\S+)/))){rid=m[1];}
  else if((m=l.match(/^set protocols ospf area (\S+) interface (lo0|irb)\.(\d+)( passive)?$/))){const pid=keepOspf?.pid??1;n.ospf??={pid,networks:[]};const area=isIp(m[1])?ip2n(m[1]):Number(m[1]);if(m[2]==='lo0'){n.loopbacks??={};const lb=(n.loopbacks[m[3]]??={ip:'',mask:''}) as {ip?:string;ospfArea?:{pid:number;area:number}};lb.ospfArea={pid,area};if(lb.ip)n.ospf.networks.push({net:lb.ip,wildcard:'0.0.0.0',area});}else{n.svis??={};const sv=(n.svis[m[3]]??={}) as {ip?:string;ospfArea?:{pid:number;area:number}};sv.ospfArea={pid,area};if(sv.ip)n.ospf.networks.push({net:sv.ip,wildcard:'0.0.0.0',area});}if(m[4])n.ospf.passive=[...(n.ospf.passive??[]),m[2]==='lo0'?`Loopback${m[3]}`:`Vlan${m[3]}`];}
  else if((m=l.match(/^set protocols ospf area (\S+) interface (\S+?)(?:\.0)?( passive)?$/))){const p=resolveIf(d,m[2]);const pid=keepOspf?.pid??1;n.ospf??={pid,networks:[]};const area=isIp(m[1])?ip2n(m[1]):Number(m[1]);if(p&&!modes[p]){const c=(n.ifaces![p]??={});c.ospfArea={pid,area};if(c.ip)n.ospf.networks.push({net:c.ip,wildcard:'0.0.0.0',area});if(m[3])n.ospf.passive=[...(n.ospf.passive??[]),p];}}
  else if((m=l.match(/^set protocols isis level (1|2) disable$/))){n.isis={...(n.isis??{}),isType:m[1]==='1'?'level-2-only':'level-1'};}
  else if((m=l.match(/^set protocols isis interface (\S+?)(?:\.0)?(?:\s+(point-to-point|passive|level [12] metric (\d+)|bfd-liveness-detection (minimum-interval (\d+)|multiplier (\d+))))?$/))){
   const rawIf=m[1];
   if(!/^lo0$/i.test(rawIf)){
    const p=resolveIf(d,rawIf);if(!p)return {ok:false,err:`[edit protocols isis]\n  'interface ${rawIf}'\n    error: device ${rawIf} not found\nerror: configuration check-out failed`};
    const ic=(n.ifaces![p]??={});ic.isis={...(ic.isis??{}),tag:'1'};
    if(m[2]==='point-to-point')ic.isis.network='point-to-point';
    else if(m[2]==='passive')ic.isis.passive=true;
    else if(m[3])ic.isis.metric=Number(m[3]);
    else if(m[5]){ic.bfd=true;ic.bfdTimers={...(ic.bfdTimers??{tx:50,rx:50,mult:3}),tx:Number(m[5]),rx:Number(m[5])};n.isis={...(n.isis??{}),bfd:true};}
    else if(m[6]){ic.bfd=true;ic.bfdTimers={...(ic.bfdTimers??{tx:50,rx:50,mult:3}),mult:Number(m[6])};n.isis={...(n.isis??{}),bfd:true};}
   }
  }
  else if((m=l.match(/^set system services (ssh|telnet)$/))){n.services??={};n.services[m[1] as 'ssh'|'telnet']={enabled:true};}
  else if(/^set system services web-management https?/.test(l)){n.services??={};n.services.http={enabled:true,https:/https/.test(l)};}
  else if((m=l.match(/^set system name-server (\S+)/)))n.nameServers=[...new Set([...(n.nameServers??[]),m[1]])];
  else if((m=l.match(/^set system domain-name (\S+)/)))n.domain=m[1];
  else if((m=l.match(/^set system ntp server (\S+)/))){n.services??={};n.services.ntp={...n.services.ntp,servers:[...new Set([...(n.services.ntp?.servers??[]),m[1]])]};}
  else if((m=l.match(/^set snmp community (\S+) authorization read-(only|write)/))){n.services??={};const sn=n.services.snmp??={communities:[]};sn.communities=[...(sn.communities??[]).filter(x=>x.name!==m![1]),{name:m[1],mode:m[2]==='only'?'ro':'rw'}];}
  else if((m=l.match(/^set system syslog host (\S+)/))){n.services??={};const sy=n.services.syslog??={};sy.hosts=[...new Set([...(sy.hosts??[]),m[1]])];}
  else if((m=l.match(/^set system login user (\S+) class (\S+) authentication encrypted-password/))){const old=(cloneNet(d).users??[]).find(x=>x.name===m![1]);n.users=[...(n.users??[]).filter(x=>x.name!==m![1]),{name:m[1],privilege:m[2]==='super-user'?15:1,secret:old?.secret}];}
  else if((m=l.match(/^set system login user (\S+) class (\S+) authentication plain-text-password-value (\S+)/)))n.users=[...(n.users??[]).filter(x=>x.name!==m![1]),{name:m[1],privilege:m[2]==='super-user'?15:1,secret:m[3]}];
  else if((m=l.match(/^set protocols rstp bridge-priority (?:(\d+)k|0)$/)))n.stp={...n.stp,priority:Number(m[1]??0)*1024,mode:'rapid-pvst'}; /* 0 or 4k…60k */
  void t;
 }
 for(const p of new Set([...Object.keys(modes),...Object.keys(members)])){
  const ids:number[]=[];for(const nm of members[p]??[]){if(nm==='all'){ids.push(...Array.from({length:4094},(_,i)=>i+1));continue;}const v=vlanIds[nm]??(/^\d+$/.test(nm)?Number(nm):undefined);
   if(v===undefined)return {ok:false,err:`[edit interfaces ${ifn(d,p)} unit 0 family ethernet-switching vlan]\n  'members ${nm}'\n    No vlan matches vlan tag ${nm} for interface ${ifn(d,p)}.0\nerror: configuration check-out failed`};ids.push(v);}
  const mode=modes[p]??'access';
  if(mode==='access'&&ids.length>1)return {ok:false,err:`[edit interfaces ${ifn(d,p)} unit 0 family ethernet-switching]\n  'interface-mode access'\n    Access interface ${ifn(d,p)}.0 cannot be member of multiple VLANs\nerror: configuration check-out failed`};
  pp[p]=mode==='access'?{mode:'access',vlan:ids[0]??1}:{mode:'trunk',allowed:[...new Set(ids)].sort((a,b)=>a-b)};
 }
 {const x=n as NetExt&{lagHash?:string;mgmt?:object;storm?:{vlans?:Record<string,object>}};if(hashL['layer-4'])x.lagHash='src-dst-ip-l4port';else if(hashL['layer-3'])x.lagHash='src-dst-ip';else delete x.lagHash;
  if(mgmtX.ip||mgmtX.gateway||mgmtX.description||mgmtX.shutdown)x.mgmt={vrf:mgmtInst?'mgmt_junos':'default',...mgmtX} as never; /* em0 without `set system management-instance` is in inet.0 (the default table) */else delete x.mgmt;
  const sv:Record<string,{broadcast:number;multicast:number;unicast:number}>={};for(const [vn,pct] of Object.entries(vlanStorm)){const id=vlanIds[vn];if(id!==undefined)sv[String(id)]={broadcast:pct,multicast:pct,unicast:pct,...(vlanStormName[vn]!==`SC-${pct}`?{profile:vlanStormName[vn]}:{})} as never;}if(Object.keys(sv).length)x.storm={vlans:sv};else delete x.storm;}
 n.portChannels={};for(const id of new Set(Object.values(aeOf).map(a=>a.slice(2))))(n.portChannels as Record<string,object>)[String(Number(id)+0)]??={};for(const [ae,v] of Object.entries(aeMin))((n.portChannels as Record<string,{minLinks?:number}>)[ae.slice(2)]??={}).minLinks=v;
 for(const [p,ae] of Object.entries(aeOf)){const id=Number(ae.slice(2));(n.ifaces![p]??={} as never as NonNullable<NetExt['ifaces']>[string]).channelGroup={id,mode:aeMode[ae]??'on'};if(aeRate[ae]==='fast')(n.ifaces![p] as {lacpRate?:string}).lacpRate='fast';else delete (n.ifaces![p] as {lacpRate?:string}).lacpRate;if(pp[ae])pp[p]=pp[ae];}
 {const pend:Record<string,{pf:PortProfile;mode?:string}>={};for(const k of Object.keys(pp))if(/^ae\d+$/.test(k)){if(!Object.values(aeOf).includes(k))pend[k]={pf:pp[k],...(aeMode[k]?{mode:aeMode[k]}:{})};delete pp[k];}
  const nx=n as NetExt&{aePending?:typeof pend};if(Object.keys(pend).length)nx.aePending=pend;else delete nx.aePending;}
 if(rid){(n as {junosRouterId?:string}).junosRouterId=rid;if(n.ospf&&!n.ospf.routerId)n.ospf.routerId=rid;}
 if(bgpRid)(n as {junosBgpRid?:string}).junosBgpRid=bgpRid;
 if(Object.keys(groups).length){if(asn===undefined)return {ok:false,err:'[edit protocols bgp]\n  error: routing-options autonomous-system must be configured for BGP\nerror: configuration check-out failed'};
  const nb:{ip:string;remoteAs:number}[]=[],nets:{prefix:string;mask:string}[]=[];for(const [gn,g2] of Object.entries(groups)){for(const [ip,pa] of Object.entries(g2.nbrs)){const ra=pa??g2.peerAs??(g2.type==='internal'?asn:undefined);if(ra===undefined)return {ok:false,err:`[edit protocols bgp group ${gn}]\n  error: peer-as is required for external group ${gn}\nerror: configuration check-out failed`};nb.push({ip,remoteAs:ra});}for(const e of g2.exports)for(const x of policies[e]??[])if(!nets.some(y=>y.prefix===x.prefix&&y.mask===x.mask))nets.push(x);}
  n.bgp={asn,...((bgpRid??rid)?{routerId:bgpRid??rid}:{}),neighbors:nb,networks:nets};}
 // firewall filters → ACLs; dhcp-relay → helpers; address-assignment pools → DHCP pools
 const wild=(m:string)=>m.split('.').map(x=>String(255-Number(x))).join('.');
 for(const k of Object.keys(n.acls??{}))if(!/^ZONE-|^NAT-ZONE$/.test(k))delete n.acls![k];
 const ad=(c?:{ip:string;mask:string})=>!c?{a:'any'}:c.mask==='255.255.255.255'?{a:`host ${c.ip}`}:{a:netOf(c.ip,c.mask),w:wild(c.mask)};
 /* one rule per source × destination address of a term, numbered from the term's place (seq, seq+1 …) so evaluation keeps term order; a name that isn't t<seq> is kept for junosSet */
 for(const [name,terms] of Object.entries(filters)){n.acls??={};n.acls[name]={type:'extended',rules:terms.flatMap((t,i)=>{const base=Number(t.term.replace(/\D/g,''))||(i+1)*10;return (t.src?.length?t.src:[undefined]).flatMap(sc=>(t.dst?.length?t.dst:[undefined]).map(dc=>({sc,dc}))).map(({sc,dc},j)=>{const sa=ad(sc),da=ad(dc),seq=base+j;
  return {seq,action:t.action??'permit',...(t.proto?{proto:t.proto as 'tcp'}:{}),src:sa.a,...(sa.w?{srcWild:sa.w}:{}),dst:da.a,...(da.w?{dstWild:da.w}:{}),...(t.dport!==undefined?{dport:t.dport}:{}),...(t.term!==`t${seq}`?{term:t.term}:{})};});})};}
 if(loFilter){if(!filters[loFilter])return {ok:false,err:`[edit interfaces lo0 unit 0 family inet]\n  'filter'\n    Referenced filter '${loFilter}' is not defined\nerror: configuration check-out failed`};n.mgmtAcl=loFilter;}
 n.helpers={};for(const g of Object.values(relayGroups)){const hs=relayServers[g.sg??'']??[];for(const v of g.ifs){const sv=n.svis![v]??={};sv.helper=hs;n.helpers[`Vlan${v}`]=hs;}}
 n.dhcpPools=Object.entries(pools).filter(([,p])=>p.net&&p.mask).map(([nm,p])=>{const hosts=2**(32-mask2len(p.mask!));const ex:string[]=[];const lo=p.lo?ip2n(p.lo):0,hi=p.hi?ip2n(p.hi):Infinity;for(let x=ip2n(p.net!)+1;x<ip2n(p.net!)+hosts-1&&ex.length<4096;x++)if(x<lo||x>hi)ex.push([24,16,8,0].map(sh=>Math.floor(x/2**sh)%256).join('.'));return {name:nm,network:p.net!,mask:p.mask!,...(p.gw?{gateway:p.gw}:{}),...(p.dns?{dns:p.dns}:{}),...(ex.length?{excluded:ex}:{})};});
 if(!n.dhcpPools.length)delete n.dhcpPools;
 /* VSTP: VLAN names resolve to ids once every `set vlans` line is read */
 for(const x of vstp){const byName=Number(Object.entries(n.vlans??{}).find(([,nm])=>nm===x.vlan)?.[0]);const id=byName||(x.vlan==='default'?1:/^\d+$/.test(x.vlan)&&(Number(x.vlan)===1||n.vlans?.[x.vlan])?Number(x.vlan):0);if(!id)return {ok:false,err:`[edit protocols vstp]\n  'vlan ${x.vlan}'\n    error: VLAN ${x.vlan} is not defined\nerror: configuration check-out failed`};(n.stpVlan??={})[String(id)]=x.prio;}
 for(const [k,p] of Object.entries(routePref))for(const r of n.routes!)if(`${r.prefix}/${r.mask}`===k&&r.ad===undefined)r.ad=p;
 /* Junos always routes between its L3 interfaces (irb, routed ports, static routes) — there is no `ip routing` switch */
 if(Object.values(n.svis??{}).some(x=>x.ip)&&(n.routes!.length||Object.values(n.svis??{}).filter(x=>x.ip).length>1)||Object.values(n.ifaces??{}).some(x=>x.ip&&x.routed)||n.ospf||n.bgp||n.isis)n.ipRouting=true;else if(d.kind==='switch')delete n.ipRouting;
 {const e45=junos45Parse(J45,d,n,lines);if(e45)return {ok:false,err:e45};}
 // SRX `set security zones|policies|nat|address-book` → stateful zone ACLs via compileZones
 const secLines=lines.filter(l=>/^set (security|applications) /.test(l));
 if(secLines.length){
  (n as {junosSecurity?:string[]}).junosSecurity=secLines;
  const zones:Record<string,{members:string[];intra:boolean}>={},zoneInbound:Record<string,string[]>={},mgmt:Record<string,string[]>={},addresses:Record<string,string>={};
  const polMap=new Map<string,FwPolicy>();const natSets:Record<string,{from?:string;to?:string;src:string[];ifNat?:boolean}>={};
  for(const sl of secLines){
   let sm:RegExpMatchArray|null;
   if((sm=sl.match(/^set security zones security-zone (\S+) interfaces (\S+?)(?:\.(\d+))?(?:\s+host-inbound-traffic system-services (\S+))?$/))){
    const zn=sm[1],p=resolveIf(d,sm[2]),u=sm[3]??'0',k=p?(u==='0'?p:`${p}.${u}`):undefined;
    if(!k)return {ok:false,err:`[edit security zones security-zone ${zn}]\n  'interfaces ${sm[2]}'\n    error: device ${sm[2]} not found\nerror: configuration check-out failed`};
    const z=(zones[zn]??={members:[],intra:false});if(!z.members.includes(k))z.members.push(k);
    if(sm[4])mgmt[k]=[...new Set([...(mgmt[k]??[]),...(sm[4]==='all'?['ping','ssh','https','dhcp']:[sm[4]])])];
   }else if((sm=sl.match(/^set security zones security-zone (\S+) host-inbound-traffic system-services (\S+)$/))){
    const zn=sm[1];zones[zn]??={members:[],intra:false};
    zoneInbound[zn]=[...new Set([...(zoneInbound[zn]??[]),...(sm[2]==='all'?['ping','ssh','https','dhcp']:[sm[2]])])];
   }else if((sm=sl.match(/^set security (?:zones security-zone \S+ )?address-book (?:global )?address (\S+) (\S+)$/))){
    addresses[sm[1]]=sm[2];
   }else if((sm=sl.match(/^set security policies from-zone (\S+) to-zone (\S+) policy (\S+) match (source-address|destination-address|application) (\S+)$/))){
    const pk=`${sm[1]}|${sm[2]}|${sm[3]}`;let pl=polMap.get(pk);
    if(!pl){pl={name:sm[3],from:[sm[1]],to:[sm[2]],src:[],dst:[],svc:[],action:'deny'};polMap.set(pk,pl);}
    if(sm[4]==='source-address')pl.src.push(sm[5]);else if(sm[4]==='destination-address')pl.dst.push(sm[5]);else pl.svc.push(sm[5]);
   }else if((sm=sl.match(/^set security policies from-zone (\S+) to-zone (\S+) policy (\S+) then (permit|deny|reject)$/))){
    const pk=`${sm[1]}|${sm[2]}|${sm[3]}`;let pl=polMap.get(pk);
    if(!pl){pl={name:sm[3],from:[sm[1]],to:[sm[2]],src:['any'],dst:['any'],svc:['any'],action:'deny'};polMap.set(pk,pl);}
    pl.action=sm[4]==='permit'?'allow':'deny';if(sm[1]===sm[2]&&pl.action==='allow')(zones[sm[1]]??={members:[],intra:false}).intra=true;
   }else if((sm=sl.match(/^set security nat source rule-set (\S+) (from|to) zone (\S+)$/))){
    (natSets[sm[1]]??={src:[]})[sm[2] as 'from'|'to']=sm[3];
   }else if((sm=sl.match(/^set security nat source rule-set (\S+) rule \S+ match source-address (\S+)$/))){
    (natSets[sm[1]]??={src:[]}).src.push(sm[2]);
   }else if((sm=sl.match(/^set security nat source rule-set (\S+) rule \S+ then source-nat interface$/))){
    (natSets[sm[1]]??={src:['any']}).ifNat=true;
   }
  }
  // Pass 2: order-independently bind zone-wide host-inbound-traffic and egress-zone NAT interfaces
  for(const [zn,svcs] of Object.entries(zoneInbound))for(const k of zones[zn]?.members??[])mgmt[k]=[...new Set([...(mgmt[k]??[]),...svcs])];
  const polList=[...polMap.values()].map(p=>({...p,src:p.src.length?p.src:['any'],dst:p.dst.length?p.dst:['any'],svc:p.svc.length?p.svc:['any']}));
  const natRules=Object.entries(natSets).flatMap(([nm,x])=>{const iface=x.ifNat&&x.to?zones[x.to]?.members[0]:undefined;return x.from&&iface?[{name:nm,from:[x.from],to:x.to?[x.to]:['any'],src:x.src.length?x.src:['any'],iface}]:[];});
  if(Object.keys(zones).length){n.ipRouting=true;compileZones(n,{vendor:'junos',zones,policies:polList,addresses,mgmt,natRules});}
 }else delete (n as {junosSecurity?:string[]}).junosSecurity;
 n.saved=false;
 {/* OSPFv3 per interface; Junos sends router advertisements only where `protocols router-advertisement` lists the interface */
  for(const x of v6ifs){if(!raIfs.has(x.key))x.v.nd={...x.v.nd,suppressRa:true};const o=ospf3[x.key];if(o){x.v.ospf={pid:1,area:o.area};}}
  for(const [k,o] of Object.entries(ospf3)){if(!v6ifs.some(x=>x.key===k)){const [ifn,u]=k.split('.');const t=v6Target(n,d,ifn,u);if(t){t.ipv6??={};t.ipv6.ospf={pid:1,area:o.area};}}}
  if(Object.keys(ospf3).length)n.ospfv3={pid:1,...((n.ospf?.routerId??rid)?{routerId:n.ospf?.routerId??rid}:{}),passive:Object.entries(ospf3).filter(([,o])=>o.passive).map(([k])=>resolveIf(d,k.split('.')[0])??k)};}
 return {ok:true,v:{name,disabled,portProfiles:pp,net:n}};
}
const bad=(l:string,tok:string)=>`syntax error: ${tok}\n  ${l}\nerror: configuration check-out failed`;

/** Hierarchical `show configuration` rendering of set statements. */
const LEAF2=new Set(['address','host-name','vlan-id','members','next-hop','interface-mode','description','router-id','l3-interface','bridge-priority','encrypted-password','protocol','destination-port','then','input','output']); /* Junos prints `protocol tcp;`, `then accept;`, `filter { input X; }` on one line */
const PAIR=new Set(['unit','family','area','interface','route','community','host','user','server','class','term']);
const stmtSplit=(l:string)=>{const t0=l.split(/\s+/).slice(1);const k=t0.length>=2&&LEAF2.has(t0[t0.length-2])?2:1;const raw=t0.slice(0,t0.length-k),path:string[]=[];for(let i=0;i<raw.length;i++){if((PAIR.has(raw[i])||raw[i]==='filter'&&raw[0]==='firewall' /* `filter NAME {` under firewall; under an interface `filter {` holds input/output */)&&i+1<raw.length&&!(raw[i]==='interface'&&raw[i-1]==='protocols')){path.push(`${raw[i]} ${raw[i+1]}`);i++;}else path.push(raw[i]);}return {path,leaf:t0.slice(t0.length-k).join(' ')};};
export function renderTree(lines:string[]):string{
 type T={kids:Map<string,T>;leaves:string[]};const root:T={kids:new Map(),leaves:[]};
 for(const l of lines){const {path,leaf}=stmtSplit(l);let n=root;for(const p of path){let k=n.kids.get(p);if(!k){k={kids:new Map(),leaves:[]};n.kids.set(p,k);}n=k;}n.leaves.push(leaf);}
 const out:string[]=[];const walk=(n:T,ind:string)=>{const th=n.leaves.filter(l=>/^then /.test(l));for(const l of n.leaves)if(!th.includes(l))out.push(`${ind}${l};`);for(const [k,v] of n.kids){out.push(`${ind}${k} {`);walk(v,ind+'    ');out.push(`${ind}}`);}for(const l of th)out.push(`${ind}${l};`);}; /* a term's `then` follows its `from { }` block, as Junos prints it */
 walk(root,'');return out.join('\n');
}
function compare(run:string[],cand:string[]):string{
 const add=cand.filter(l=>!run.includes(l)),del=run.filter(l=>!cand.includes(l));
 const groups=new Map<string,string[]>();
 for(const [sign,l] of [...del.map(l=>['-',l] as const),...add.map(l=>['+',l] as const)]){const {path,leaf}=stmtSplit(l);const k=`[edit ${path.join(' ')}]`;groups.set(k,[...(groups.get(k)??[]),`${sign}   ${leaf};`]);}
 return [...groups].map(([k,v])=>`${k}\n${v.join('\n')}`).join('\n');
}

function terse(b:Board,d:Device):string{
 const n=extOf(d),rows=['Interface               Admin Link Proto    Local                 Remote'];
 for(const p of ports(d)){const st=portStat(b,d,p),adm=d.disabled.includes(p)?'down':'up',lk=st.state==='up'?'up':'down',c=n.ifaces?.[p],I=ifn(d,p);
  rows.push(`${I.padEnd(23)} ${adm.padEnd(5)} ${lk}`);
  if(c?.ip)rows.push(`${(I+'.0').padEnd(23)} ${adm.padEnd(5)} ${lk.padEnd(4)} inet     ${c.ip}/${mask2len(c.mask!)}`);
  else if(d.kind==='switch'&&d.portProfiles?.[p])rows.push(`${(I+'.0').padEnd(23)} ${adm.padEnd(5)} ${lk.padEnd(4)} eth-switch`);
  for(const [k,s] of Object.entries(c?.sub??{}))rows.push(`${(`${I}.${k}`).padEnd(23)} ${adm.padEnd(5)} ${lk.padEnd(4)} inet     ${s.ip?`${s.ip}/${mask2len(s.mask)}`:''}`);
 }
 const svis=Object.entries(n.svis??{});if(svis.length){rows.push(`${'irb'.padEnd(23)} up    up`);for(const [v,s] of svis)rows.push(`${('irb.'+v).padEnd(23)} up    up   inet     ${s.ip?`${s.ip}/${mask2len(s.mask!)}`:''}`);}
 const mgIf=/^(mx|srx|ptx)/.test(String(d.reference??d.modelKey))?'fxp0':'em0',mg=(n as {mgmt?:{ip?:string;mask?:string;shutdown?:boolean}}).mgmt,mgAdm=Boolean(mg?.shutdown)||d.disabled.includes('Mgmt0')?'down':'up',mgLk=mgAdm==='up'&&(portStat(b,d,'Mgmt0').state==='up'||Boolean(mg?.ip))?'up':'down';
 rows.push(`${'lo0'.padEnd(23)} up    up`,...Object.entries(n.loopbacks??{}).filter(([,l])=>l.ip).map(([k,l])=>`${('lo0.'+k).padEnd(23)} up    up   inet     ${l.ip}/${mask2len(l.mask)}`),`${mgIf.padEnd(23)} ${mgAdm.padEnd(5)} ${mgLk}`,...(mg?.ip&&mg.mask?[`${(mgIf+'.0').padEnd(23)} ${mgAdm.padEnd(5)} ${mgLk.padEnd(4)} inet     ${mg.ip}/${mask2len(mg.mask)}`]:[]));
 return rows.join('\n');
}
function route(b:Board,d:Device,rt?:NetRuntime,filter?:(r:RouteEntry)=>boolean,longest=false):string{
 let rs=(rt?rt.routes(b,d.id):S.computeRoutes(b,d)).filter(r=>!filter||filter(r)).sort((x,y)=>ip2n(x.prefix)-ip2n(y.prefix));
 const proto:Record<string,string>={C:'Direct',L:'Local',S:'Static','S*':'Static',O:'OSPF','O E1':'OSPF','O E2':'OSPF','O N2':'OSPF',B:'BGP','i L1':'IS-IS','i L2':'IS-IS','i*L1':'IS-IS',i:'IS-IS'};
 const ifv=(k?:string)=>k?(/^Vlan(\d+)/.test(k)?k.replace(/^Vlan/,'irb.'):k.includes('.')?`${ifn(d,k.split('.')[0])}.${k.split('.')[1]}`:`${ifn(d,k)}.0`):'';
 if(longest&&rs.length)rs=[rs.reduce((a,x)=>mask2len(x.mask)>mask2len(a.mask)?x:a)];
 return [`inet.0: ${rs.length} destinations, ${rs.length} routes (${rs.length} active, 0 holddown, 0 hidden)`,'+ = Active Route, - = Last Active, * = Both','',...rs.flatMap(r=>[`${(`${r.prefix}/${mask2len(r.mask)}`).padEnd(18)} *[${proto[r.code]??r.code}/${r.code==='C'||r.code==='L'?0:r.code==='S'||r.code==='S*'?(r.ad===1?5:r.ad):r.ad}] 1d 02:13:44${r.code.startsWith('O')||r.code.startsWith('i')?`, metric ${r.metric}`:''}`,r.code==='L'?`                      Local via ${ifv(r.iface)}`:r.nextHop?`                    >  to ${r.nextHop}${r.iface?` via ${ifv(r.iface)}`:''}`:`                    >  via ${ifv(r.iface)}`])].join('\n');
}
function ethSwitch(b:Board,d:Device,rt?:NetRuntime):string{
 const rows=S.macRows(b,d,rt),n=extOf(d);
 return ['','MAC flags (S - static MAC, D - dynamic MAC, L - locally learned, P - Persistent static','           SE - statistics enabled, NM - non configured MAC, R - remote PE MAC, O - ovsdb MAC)','',`Ethernet switching table : ${rows.length} entries, ${rows.length} learned`,'Routing instance : default-switch','   Vlan                MAC                 MAC         Age    Logical                NH        RTR ','   name                address             flags              interface              Index     ID',...rows.map(r=>`   ${vname(n,r.vlan).padEnd(19)} ${fmtMac(r.mac).padEnd(19)} ${r.type==='static'?'S':'D'}             -   ${(ifn(d,r.port)+'.0').padEnd(22)} 0         0`)].join('\n');
}
function vlans(b:Board,d:Device):string{
 const n=extOf(d),ids=new Set<number>([1,...Object.keys(n.vlans??{}).map(Number)]);
 return ['Routing instance        VLAN name             Tag          Interfaces',...[...ids].sort((a,b)=>a-b).map(v=>{const mem=ports(d).filter(p=>{const pr=portProfile(d,p);return pr.mode==='access'?pr.vlan===v:pr.allowed.includes(v);}).map(p=>`${ifn(d,p)}.0${linkUp(b,d,p)?'*':''}`);return `default-switch          ${(v===1?'default':vname(n,v)).padEnd(21)} ${String(v).padEnd(12)} ${mem.join('\n'+' '.repeat(59))}`;})].join('\n');
}
function lldp(b:Board,d:Device):string{
 const ns=S.neighbors(b,d);return ['Local Interface    Parent Interface    Chassis Id          Port info          System Name',...ns.map(x=>`${ifn(d,x.p).padEnd(18)} -                   ${fmtMac(portStat(b,x.peer,x.peerPort).mac).padEnd(19)} ${cliName(x.peer,x.peerPort).padEnd(18)} ${hostLabel(x.peer)}`)].join('\n');
}

const OPS:[RegExp,(b:Board,d:Device,m:RegExpMatchArray,s:CliSession,rt?:NetRuntime)=>Partial<CliResult>|string][]=[
 [/^sh(o(w)?)? ipv6 neighbors$/,(b,d,_m,_s,rt)=>{const nd=(rt as {nd6?:(b:Board,id:string)=>{addr:string;mac:string;iface:string;state:string;age:number}[]})?.nd6?.(b,d.id)??[];return ['IPv6 Address                 Linklayer Address  State       Exp   Rtr  Secure  Interface',...nd.map(e=>`${e.addr.padEnd(28)} ${e.mac.padEnd(18)} ${(e.state==='REACH'?'reachable':e.state==='STALE'?'stale':'incomplete').padEnd(11)} ${String(30-Math.min(29,e.age)).padEnd(5)} no   no      ${jIf(d,e.iface)}.0`),`Total entries: ${nd.length}`].join('\n');}],
 [/^sh(o(w)?)? route table inet6(\.0)?$|^sh(o(w)?)? route inet6$/,(b,d,_m,_s,rt)=>{const rs=(rt as {routes6?:(b:Board,id:string)=>{code:string;prefix:string;len:number;nextHop?:string;iface?:string;ad:number;metric:number}[]})?.routes6?.(b,d.id)??[];const P:Record<string,string>={C:'Direct',L:'Local',S:'Static',O:'OSPF3',OI:'OSPF3',R:'RIPng',D:'EIGRP',ND:'Access-internal'};
   return [`inet6.0: ${rs.length} destinations, ${rs.length} routes (${rs.length} active, 0 holddown, 0 hidden)`,'+ = Active Route, - = Last Active, * = Both','',...rs.flatMap(r=>[`${(r.prefix+'/'+r.len).padEnd(19)}*[${P[r.code]??r.code}/${r.code==='C'?0:r.code==='L'?0:r.code==='S'?5:r.code.startsWith('O')?10:r.ad}] 00:01:12${r.metric?`, metric ${r.metric}`:''}`,`                    > ${r.nextHop?`to ${r.nextHop} via `:'via '}${r.iface?jIf(d,r.iface)+'.0':''}`])].join('\n');}],
 [/^sh(o(w)?)? ospf3 neighbor$/,(b,d,_m,_s,rt)=>{const ns=(rt as {ospfv3Neighbors?:(b:Board,id:string)=>{nbrRid:string;nbr:string;iface:string;state:string}[]})?.ospfv3Neighbors?.(b,d.id)??[];return ['ID               Interface              State     Pri   Dead',...ns.flatMap(x=>[`${x.nbrRid.padEnd(16)} ${(jIf(d,x.iface)+'.0').padEnd(22)} Full      128     35`,`  Neighbor-address ${x.nbr}`])].join('\n');}],
 [/^sh(o(w)?)? int(e(r(f(a(c(es?)?)?)?)?)?)? terse$/,(b,d)=>terse(b,d)],
 [/^sh(?:o(?:w)?)? int\S* terse (\S+)$/,(b,d,m)=>{const arg=m[1];const re=arg.includes('*')?new RegExp('^'+arg.replace(/[.+?^${}()|[\]\\]/g,'\\$&').replace(/\*/g,'.*')+'$'):undefined; /* exact name, its logical units (ge-0/0/1 → ge-0/0/1.0), or a * wildcard — never a prefix (ge-0/0/1 ≠ ge-0/0/10) */
  const hit=(nm:string)=>re?re.test(nm):nm===arg||(!arg.includes('.')&&nm.startsWith(arg+'.'));const L=terse(b,d).split('\n');const rows=L.slice(1).filter(l=>hit(l.split(/\s+/)[0]));
  return rows.length?[L[0],...rows].join('\n'):`error: device ${arg} not found`;}],
 [/^sh(?:o(?:w)?)? int\S* (\S+) terse$/,(b,d,m)=>{const arg=m[1];const re=arg.includes('*')?new RegExp('^'+arg.replace(/[.+?^${}()|[\]\\]/g,'\\$&').replace(/\*/g,'.*')+'$'):undefined;const hit=(nm:string)=>re?re.test(nm):nm===arg||(!arg.includes('.')&&nm.startsWith(arg+'.'));const L=terse(b,d).split('\n');const rows=L.slice(1).filter(l=>hit(l.split(/\s+/)[0]));return rows.length?[L[0],...rows].join('\n'):`error: device ${arg} not found`;}],
 [/^sh(o(w)?)? int\S* diagnostics optics$/,(b,d)=>runOpticsFallback(b,d)],
 [/^sh(o(w)?)? route$/,(b,d,_m,_s,rt)=>route(b,d,rt)],
 [/^sh(o(w)?)? route protocol (ospf|isis|static|direct|local|bgp)$/,(b,d,m,_s,rt)=>{const want={ospf:['O'],isis:['i','i L1','i L2','i*L1'],static:['S','S*'],direct:['C'],local:['L'],bgp:['B']}[m[3] as 'ospf']!;return route(b,d,rt,r=>want.includes(r.code));}],
 [/^sh(o(w)?)? isis adjacency$/,(b,d,_m,_s,rt)=>{const nb=rt?.isisNeighbors?.(b,d.id)??[];return ['Interface             System         L State         Hold (secs) SNPA',...nb.map(x=>`${(jIf(d,x.iface)+'.0').padEnd(21)} ${x.systemId.padEnd(14)} ${x.level==='L1'?'1':x.level==='L2'?'2':'3'} ${x.state.padEnd(13)} ${String(x.holdTime).padEnd(11)} ${x.snpa==='*PtoP*'?'Point-to-Point':x.snpa}`)].join('\n');}],
 [/^sh(o(w)?)? isis database$/,(b,d,_m,_s,rt)=>{const db=rt?.isisDatabase?.(b,d.id)??[];return ['IS-IS link-state database:','LSP ID                      Sequence Checksum Lifetime Attributes',...db.map(x=>`${x.lspId.padEnd(27)} ${x.seq.padEnd(8)} ${x.checksum.padEnd(8)} ${String(x.holdtime).padEnd(8)} ${x.level}${x.att?' Attached':''}`)].join('\n');}],
 [/^sh(o(w)?)? bfd session$/,(b,d,_m,_s,rt)=>{const bs=rt?.bfdNeighbors?.(b,d.id)??[];return ['                                                  Detect   Transmit','Address                  State     Interface      Time     Interval  Multiplier',...bs.map(x=>`${x.neighborIp.padEnd(24)} ${x.state.padEnd(9)} ${(jIf(d,x.iface)+'.0').padEnd(14)} ${(x.detectMs/1000).toFixed(3).padEnd(8)} ${(x.txMs/1000).toFixed(3).padEnd(9)} ${x.mult}`)].join('\n');}],
 [/^sh(o(w)?)? route (\d+\.\d+\.\d+\.\d+(?:\/\d+)?)$/,(b,d,m,_s,rt)=>{const [ip,len]=m[3].split('/');return route(b,d,rt,r=>len?r.prefix===netOf(ip,len2mask(Number(len)))&&mask2len(r.mask)===Number(len):inSubnet(ip,r.prefix,r.mask),true);}],
 [/^sh(o(w)?)? ospf interface$/,(b,d)=>{const n=extOf(d),jRid=n.ospf?.routerId??(n as {junosRouterId?:string}).junosRouterId,oaNum=(v:unknown)=>typeof v==='number'?v:v&&typeof v==='object'&&'area' in v?Number((v as {area:number}).area):undefined;const ipArea=(ip?:string,rawOa?:unknown)=>{if(!ip)return undefined;const oa=oaNum(rawOa);if(oa!==undefined)return oa;return n.ospf?.networks.find(x=>x.net===ip||inSubnet(ip,x.net,len2mask(32-mask2len(x.wildcard==='0.0.0.0'?'255.255.255.255':maskToWild(x.wildcard)))))?.area;};return ['Interface           State   Area            DR ID           BDR ID          Nbrs',...ports(d).filter(p=>ipArea(n.ifaces?.[p]?.ip,n.ifaces?.[p]?.ospfArea)!==undefined).map(p=>`${(ifn(d,p)+'.0').padEnd(19)} ${(n.ospf?.passive?.includes(p)?'DRother':'DR').padEnd(7)} ${areaDot(ipArea(n.ifaces![p]!.ip,n.ifaces![p]!.ospfArea)!).padEnd(15)} ${(jRid??n.ifaces![p]!.ip!).padEnd(15)} 0.0.0.0         0`),...Object.entries(n.svis??{}).filter(([,sv])=>ipArea(sv.ip,(sv as {ospfArea?:unknown}).ospfArea)!==undefined).map(([v,sv])=>`${('irb.'+v).padEnd(19)} ${((n.ospf?.passive??[]).includes(`Vlan${v}`)?'DRother':'DR').padEnd(7)} ${areaDot(ipArea(sv.ip,(sv as {ospfArea?:unknown}).ospfArea)!).padEnd(15)} ${(jRid??sv.ip!).padEnd(15)} 0.0.0.0         0`),...Object.entries(n.loopbacks??{}).filter(([,l])=>ipArea(l.ip,(l as {ospfArea?:unknown}).ospfArea)!==undefined).map(([k,l])=>`${('lo0.'+k).padEnd(19)} DR      ${areaDot(ipArea(l.ip,(l as {ospfArea?:unknown}).ospfArea)!).padEnd(15)} ${(jRid??l.ip).padEnd(15)} 0.0.0.0         0`)].join('\n');}],
 [/^sh(o(w)?)? arp( no-resolve)?$/,(b,d,_m,_s,rt)=>{const a=rt?.arp(b,d.id)??[];return ['MAC Address       Address         Name                      Interface               Flags',...a.map(r=>`${fmtMac(r.mac)} ${r.ip.padEnd(15)} ${r.ip.padEnd(25)} ${(/^Vlan/.test(r.iface)?r.iface.replace('Vlan','irb.'):ifn(d,r.iface)+'.0').padEnd(23)} none`),`Total entries: ${a.length}`].join('\n');}],
 [/^sh(o(w)?)? eth\S* table$/,(b,d,_m,_s,rt)=>d.kind!=='switch'?'warning: ethernet-switching subsystem not running - not needed by configuration.':ethSwitch(b,d,rt)],
 [/^sh(o(w)?)? vlans?$/,(b,d)=>d.kind!=='switch'?'warning: ethernet-switching subsystem not running - not needed by configuration.':vlans(b,d)],
 [/^sh(o(w)?)? security zones?(?: terse)?$/,(_b,d)=>{
  const sec=((extOf(d) as {junosSecurity?:string[]}).junosSecurity)??[];
  const zs=new Map<string,{ifs:string[];svc:string[]}>();
  for(const l of sec){let m:RegExpMatchArray|null;
   if((m=l.match(/^set security zones security-zone (\S+) interfaces (\S+)/))){const z=zs.get(m[1])??{ifs:[],svc:[]};if(!z.ifs.includes(m[2].includes('.')?m[2]:`${m[2]}.0`))z.ifs.push(m[2].includes('.')?m[2]:`${m[2]}.0`);zs.set(m[1],z);}
   if((m=l.match(/^set security zones security-zone (\S+).*system-services (\S+)/))){const z=zs.get(m[1])??{ifs:[],svc:[]};if(!z.svc.includes(m[2]))z.svc.push(m[2]);zs.set(m[1],z);}
  }
  if(!zs.size)return 'No security zones configured.';
  return [...zs].map(([nm,z])=>[`Security zone: ${nm}`,'  Send reset for non-SYN session TCP packets: Off','  Policy configurable: Yes',`  Interfaces bound: ${z.ifs.length}`,...z.ifs.map(i=>`    ${i}`),...(z.svc.length?[`  Host-inbound system-services: ${z.svc.join(', ')}`]:[])].join('\n')).join('\n\n');
 }],
 [/^sh(o(w)?)? security policies(?: detail)?$/,(_b,d)=>{
  const fm=(extOf(d) as {fwModel?:{policies:FwPolicy[]}}).fwModel;
  const pols=fm?.policies??[];if(!pols.length)return 'Default policy: deny-all';
  return ['Default policy: deny-all',...pols.map((p,i)=>[`From zone: ${p.from.join(',')}, To zone: ${p.to.join(',')}`,`  Policy: ${p.name}, State: enabled, Index: ${i+4}, Scope Policy: 0, Sequence number: ${i+1}`,`    Source addresses: ${p.src.join(', ')}`,`    Destination addresses: ${p.dst.join(', ')}`,`    Applications: ${p.svc.join(', ')}`,`    Action: ${p.action==='allow'?'permit':'deny'}`].join('\n'))].join('\n');
 }],
 [/^sh(o(w)?)? security flow session$/,(_b,d,_m,_s,rt)=>{
  let ss:{proto:string;src:string;dst:string;sport?:number;dport?:number;ingress:string}[]=[];
  try{ss=((rt as unknown as {fwSessions?:(id:string)=>typeof ss})?.fwSessions?.(d.id))??[];}catch{ss=[];}
  return [...ss.map((x,i)=>`Session ID: ${1000+i}, Policy name: active/4, Timeout: 1800, Valid\n  In: ${x.src}/${x.sport??0} --> ${x.dst}/${x.dport??0};${x.proto}, Conn Tag: 0x0, If: ${x.ingress}`),`Total sessions: ${ss.length}`].join('\n');
 }],
 [/^sh(o(w)?)? security nat source rule all$/,(_b,d)=>{
  const fm=(extOf(d) as {fwModel?:{natRules:{name:string;from:string[];to:string[];src:string[];iface:string}[]}}).fwModel;
  const rs=fm?.natRules??[];if(!rs.length)return 'Total rules: 0';
  return rs.map(r=>`source NAT rule: ${r.name}   Rule-set: ${r.name}\n  From zone: ${r.from.join(',')}  To zone: ${r.to.join(',')}\n  Source addresses: ${r.src.join(', ')}\n  Action: interface (${ifn(d,r.iface.split('.')[0])}.0)`).join('\n\n');
 }],
 [/^sh(o(w)?)? lldp neighbors?$/,(b,d)=>lldp(b,d)],
 [/^sh(o(w)?)? conf\S*$/,(_b,d)=>`## Last commit: ${new Date().toISOString().replace('T',' ').slice(0,19)} UTC by admin\nversion 23.4R1.9;\n${renderTree(junosSet(d))}`],
 [/^sh(o(w)?)? conf\S* \| display set$/,(_b,d)=>junosSet(d).join('\n')],
 [/^sh(o(w)?)? ver\S*$/,(_b,d)=>{const evo=/^ptx/i.test(String(d.modelKey??d.reference??'')),v=runningImage(d)?.version??(evo?'23.4R2-S2.1-EVO':'23.4R2.13');return [evo?'re0:':'fpc0:','--------------------------------------------------------------------------',`Hostname: ${hostLabel(d)}`,`Model: ${pidOf(d).toLowerCase()}`,`Junos: ${v}`,evo?`Yocto: 3.0.2  Linux Kernel: 5.15.85-yocto-standard-evo`:`JUNOS OS Kernel 64-bit  [${(runningImage(d)?.compiled??'2024-04-12').replace(/-/g,'')}.f2b7de6_builder_stable]`].join('\n');}],
 /* cli-vendors-2: `show spanning-tree bridge|interface` — the commands the Junos coach tip and the Failure lab name — from the engine's single RSTP instance */
 [/^sh(o(w)?)? spanning-tree bridge$/,(b,d,_m,_s,rt)=>{if(d.kind!=='switch')return 'warning: spanning-tree subsystem not running - not needed by configuration.';const x=S.stpInstance(b,d,rt);const self=x.root.id===d.id;
  return ['STP bridge parameters','Routing instance name               : GLOBAL','Enabled protocol                    : RSTP',`  Root ID                           : ${x.rootPrio}.${x.mac(x.root)}`,...(self?[]:[`  Root cost                         : ${x.rootCost}`,`  Root port                         : ${x.rootPort?ifn(d,x.rootPort.port):''}`]),'  Hello time                        : 2 seconds','  Maximum age                       : 20 seconds','  Forward delay                     : 15 seconds',`  Message age                       : ${self?0:x.msgAge}`,'  Number of topology changes        : 1','  Time since last topology change   : 754 seconds','  Local parameters',`    Bridge ID                       : ${x.myPrio}.${x.mac(d)}`,'    Extended system ID              : 0'].join('\n');}],
 [/^sh(o(w)?)? spanning-tree interface$/,(b,d,_m,_s,rt)=>{if(d.kind!=='switch')return 'warning: spanning-tree subsystem not running - not needed by configuration.';const x=S.stpInstance(b,d,rt);const id=(p:string)=>`128:${ports(d).indexOf(p)+490}`;
  return ['','Spanning tree interface parameters for instance 0','','Interface                  Port ID    Designated         Designated         Port    State  Role','                                        port ID           bridge ID          Cost',...x.rows.map(r=>`${ifn(d,r.port).padEnd(27)}${id(r.port).padEnd(11)}${id(r.port).padStart(10)}   ${`${r.role==='designated'?x.myPrio:x.rootPrio}.${(r.role==='designated'?x.mac(d):x.mac(x.root)).replace(/:/g,'')}`.padEnd(19)}${String(r.cost).padStart(5)}    ${(r.state==='forwarding'?'FWD':r.state==='disabled'?'DIS':'BLK').padEnd(7)}${({root:'ROOT',designated:'DESG',alternate:'ALT',disabled:'DIS'} as Record<string,string>)[r.role]??r.role.toUpperCase()}`)].join('\n');}],
 /* cli-vendors-3/5: `show vrrp summary` (intents.ts / build.ts / the dual-ISP drills) — groups on irb units, elected across the peers like HSRP */
 [/^sh(o(w)?)? vrrp( summary)?$/,(b,d,_m,_s,rt)=>{const rows=hsrpState(b,d,rt);return ['Interface     State       Group   VR state VR Mode   Type   Address',...rows.flatMap(r=>{const v=r.iface.replace(/^vlan\s*/i,'');const ip=extOf(d).svis?.[v]?.ip??'';return [`${`irb.${v}`.padEnd(14)}up    ${String(r.group).padStart(11)}   ${(r.state==='Active'?'master':r.state==='Standby'?'backup':'init').padEnd(9)}Active    lcl    ${ip}`,`${' '.repeat(53)}vip    ${r.vip}`];})].join('\n');}],
 /* cli-vendors-5: `show dhcp server binding` — leases handed out from this switch's address-assignment pools (JDHCPD) */
 [/^sh(o(w)?)? dhcp server binding$/,(b,d)=>{const pools=extOf(d).dhcpPools??[];const ls=b.devices.filter(x=>x.id!==d.id&&x.net?.lease&&pools.some(p=>p.network&&inSubnet(x.net!.lease!.ip,p.network,p.mask)));const irb=(ip:string)=>{const v=Object.entries(extOf(d).svis??{}).find(([,s])=>s.ip&&s.mask&&inSubnet(ip,s.ip,s.mask))?.[0];return v?`irb.${v}`:'';};
  return ['IP address        Session Id  Hardware address   Expires     State      Interface',...ls.map((x,i)=>`${x.net!.lease!.ip.padEnd(18)}${String(i+1).padEnd(12)}${fmtMac(portStat(b,x,ports(x)[0]).mac).padEnd(19)}${'86353'.padEnd(12)}BOUND      ${irb(x.net!.lease!.ip)}`)].join('\n');}],
 [/^sh(o(w)?)? chassis environment$/,(b,d)=>P.junosChassisEnv(b,d)],
 [/^sh(o(w)?)? chassis alarms$/,(b,d)=>P.junosAlarms(b,d)],
 [/^sh(o(w)?)? system alarms$/,(b,d)=>P.junosAlarms(b,d)],
 [/^sh(o(w)?)? log messages$/,(b,d)=>P.envSyslog(b,d).map(l=>`${new Date().toUTCString().slice(5,25)} ${hostLabel(d)} chassisd[2104]: CHASSISD_${/PWR|PSU/.test(l)?'PSU':/FAN/.test(l)?'FAN':'TEMP'}_ALARM: ${l.replace(/^%[^:]+: /,'')}`).join('\n')||'(no messages)'],
 [/^sh(o(w)?)? interfaces diagnostics optics(?: (\S+))?$/,(b,d,m)=>{const p=m[3]?resolveIf(d,m[3]):undefined;if(m[3]&&!p)return `error: device ${m[3]} not found`;return P.junosOptics(b,d,x=>ifn(d,x),p);}],
 [/^sh(o(w)?)? version$/,(_b,d)=>specFor(d)?showVersionLines({...d}).join('\n'):`Hostname: ${hostLabel(d)}\nModel: ${String(d.modelKey??d.reference)}\nJunos: 23.4R2.13`],
 [/^sh(o(w)?)? system license$/,(_b,d)=>showLicenseLines({...d}).join('\n')],
 [/^sh(o(w)?)? virtual-chassis( status)?$/,(b,d)=>{const st=stackOf(b,d.id);const ms=st?.members??[{device:d.id,number:1,role:'active' as const}];const dev=(id:string)=>b.devices.find(x=>x.id===id)!;
  return ['',`Preprovisioned Virtual Chassis`,`Virtual Chassis ID: ${serialOf(dev(ms[0].device),'').slice(0,4)}.${serialOf(dev(ms[0].device),'').slice(4,8)}.0001`,'Virtual Chassis Mode: Enabled','                                                Mstr           Mixed Route Neighbor List','Member ID  Status   Serial No    Model          prio  Role      Mode  Mode ID  Interface',
   ...ms.map((m,i)=>`${`${m.number-1} (FPC ${m.number-1})`.padEnd(11)}Prsnt    ${serialOf(dev(m.device),'NX').slice(0,12).padEnd(13)}${String(dev(m.device).modelKey??'').padEnd(15)}${(m.role==='active'||m.role==='standby'?'129':'0').padEnd(6)}${(m.role==='active'?'Master*':m.role==='standby'?'Backup':'Linecard').padEnd(10)}N     VC${ms.length>1?`  ${String((i+1)%ms.length).padStart(3)}  vcp-255/1/0`:''}`)].join('\n');}],
 [/^sh(o(w)?)? poe interface(?: (\S+))?$/,(b,d,m)=>{const p=m[3]?resolveIf(d,m[3]):undefined;if(m[3]&&!p)return `error: device ${m[3]} not found`;return P.junosPoe(b,d,x=>ifn(d,x),p);}],
 [/^sh(o(w)?)? poe controller$/,(b,d)=>P.junosPoe(b,d,x=>ifn(d,x)).split('\n').slice(-3).join('\n')],
 [/^sh(o(w)?)? chassis hardware$/,(_b,d)=>specFor(d)?P.junosChassisHardware(_b,d,showPlatformLines({...d})):['Hardware inventory:','Item             Version  Part number  Serial number     Description',`Chassis                                ${serialOf(d,'WS37').padEnd(17)} ${pidOf(d)}`,`Pseudo CB 0`,`Routing Engine 0          BUILTIN      BUILTIN           RE-${pidOf(d)}`,`FPC 0            REV 22   650-084176   ${serialOf(d,'WZ').padEnd(17)} ${pidOf(d)}`,...ports(d).filter(p=>p.startsWith('Fo')).map((p,i)=>`  Xcvr ${i}         REV 01   740-031980   ${serialOf({...d,id:d.id+p},'ARM').padEnd(17)} ${d.optics?.[p]==='LR'?'SFP+-10G-LR':'SFP+-10G-SR'}`)].join('\n')],
 [/^sh(o(w)?)? chassis env\S*$/,(b,d)=>S.showEnvironment(b,d)],
 [/^sh(o(w)?)? ospf neighbor$/,(b,d,_m,_s,rt)=>{const ns=(rt?.ospfNeighbors(b,d.id)??[]) as {routerId:string;neighbor:string;iface:string;state:string;priority?:number;address?:string}[];return ['Address          Interface              State           ID               Pri  Dead',...ns.map(x=>`${(x.address??x.neighbor).padEnd(16)} ${((resolveIf(d,x.iface)?ifn(d,resolveIf(d,x.iface)!):x.iface)+'.0').padEnd(22)} ${x.state.split('/')[0][0]+x.state.split('/')[0].slice(1).toLowerCase().padEnd(15)} ${x.routerId.padEnd(16)} ${String(x.priority??128).padStart(3)}    3${x.routerId.length%10}`)].join('\n');}],
 [/^sh(o(w)?)? bgp summary$/,(b,d,_m,_s,rt)=>{const bg=extOf(d).bgp;if(!bg)return 'BGP is not running';let rows:{peer:string;remoteAs:number;state:string;pfxRcd?:number;upDownS?:number}[]=[];try{rows=rt?bgpNeighbors(b,d.id) as typeof rows:[];}catch{rows=[];}return [`Threading mode: BGP I/O`,`Groups: ${new Set(bg.neighbors.map(x=>x.remoteAs===bg.asn?'i':'e')).size} Peers: ${bg.neighbors.length} Down peers: ${bg.neighbors.length-rows.filter(r=>r.state==='Established').length}`,'Table          Tot Paths  Act Paths Suppressed    History Damp State    Pending',`inet.0                 ${rows.reduce((a,r)=>a+(r.pfxRcd??0),0)}          ${rows.reduce((a,r)=>a+(r.pfxRcd??0),0)}          0          0          0          0`,'Peer                     AS      InPkt     OutPkt    OutQ   Flaps Last Up/Dwn State|#Active/Received/Accepted/Damped...',...bg.neighbors.map(x=>{const r=rows.find(y=>y.peer===x.ip);return `${x.ip.padEnd(20)} ${String(x.remoteAs).padStart(8)} ${'1203'.padStart(10)} ${'1199'.padStart(10)}       0       0 ${'1d 2:13:04'.padStart(11)} ${r?.state==='Established'?`Establ\n  inet.0: ${r.pfxRcd??0}/${r.pfxRcd??0}/${r.pfxRcd??0}/0`:r?.state??'Active'}`;})].join('\n');}],
 [/^sh(o(w)?)? lacp interfaces$/,(b,d)=>{const L:string[]=[];const by=new Map<number,string[]>();for(const p of ports(d)){const cg=(extOf(d).ifaces?.[p] as {channelGroup?:{id:number}}|undefined)?.channelGroup;if(cg)by.set(cg.id,[...(by.get(cg.id)??[]),p]);}for(const [id,ps] of by){L.push(`Aggregated interface: ae${id}`,'    LACP state:       Role   Exp   Def  Dist  Col  Syn  Aggr  Timeout  Activity',...ps.map(p=>`      ${ifn(d,p).padEnd(12)} Actor    No    No   ${linkUp(b,d,p)?'Yes  Yes  Yes':'No   No   No '}   Yes     Fast    Active`),'    LACP protocol:        Receive State  Transmit State          Mux State',...ps.map(p=>`      ${ifn(d,p).padEnd(12)}            ${linkUp(b,d,p)?'Current':'Port disabled'}   Fast periodic ${linkUp(b,d,p)?'Collecting distributing':'Detached'}`));}return L.join('\n')||'warning: lacp subsystem not running - not needed by configuration.';}],
 [/^sh(o(w)?)? system commit$/,(_b,d)=>{const h=commits(d);return h.length?h.map((c,i)=>`${i}   ${c.at} UTC by admin via cli`).join('\n'):'0   (factory default) by root via other';}],
 [/^sh(o(w)?)? system uptime$/,(_b,d)=>`Current time: ${new Date().toISOString().replace('T',' ').slice(0,19)} UTC\nSystem booted: ${uptimeOf(d).text} ago\n${uptimeOf(d).text.split(',')[0]} up`],
 [/^sh(o(w)?)? system users$/,(_b,d)=>[`${new Date().toTimeString().slice(0,8)}  up ${uptimeOf(d).text}, 1 user, load averages: 0.14, 0.11, 0.09`,'USER     TTY      FROM                              LOGIN@  IDLE WHAT','admin    u0       -                                 09:00      - -cli (cli)',...(extOf(d).users??[]).map(u=>`${u.name.padEnd(8)} pts/0    mgmt                              09:15   0:02 -cli`)].join('\n')],
 [/^sh(o(w)?)? system processes(?: summary)?$/,()=>['last pid: 19420;  load averages:  0.14,  0.11,  0.09  up 14+02:10:00','142 processes: 2 running, 140 sleeping','Mem: 612M Active, 420M Inact, 890M Wired, 14G Free','  PID USERNAME  PRI NICE   SIZE    RES STATE    TIME    WCPU COMMAND',' 2104 root       20    0   742M   198M select   4:12   0.40% rpd',' 2118 root       20    0   512M   124M select   1:44   0.15% chassisd',' 2145 root       20    0   318M    84M select   0:52   0.05% mgd'].join('\n')],
 [/^sh(o(w)?)? system storage$/,()=>['Filesystem              Size       Used      Avail  Capacity   Mounted on','/dev/gpt/junos           20G       3.2G        15G       18%  /','tmpfs                   3.9G        24M       3.9G        1%  /tmp','/dev/gpt/config         512M        12M       460M        3%  /config'].join('\n')],
 [/^sh(o(w)?)? system memory$/,()=>'System memory usage distribution:\n       Total memory: 16777216 Kbytes (100%)\n    Reserved memory:   524288 Kbytes (  3%)\n       Wired memory:  1843200 Kbytes ( 11%)\n      Active memory:  1228800 Kbytes (  7%)\n        Free memory: 13180928 Kbytes ( 79%)'],
 [/^sh(o(w)?)? system ntp$/,(_b,d)=>{const svs=extOf(d).services?.ntp?.servers??['pool.ntp.org'];return ['     remote           refid      st t when poll reach   delay   offset  jitter','==============================================================================',...svs.map(x=>`*${x.padEnd(19)} .GPS.            2 u   31   64  377    1.104   -0.022   0.085`)].join('\n');}],
 [/^sh(o(w)?)? system boot-messages$/,(_b,d)=>`JUNOS ${runningImage(d)?.version??'23.4R2.13'} kernel boot complete on ${pidOf(d)} (${hostLabel(d)})`],
 [/^sh(o(w)?)? interfaces descriptions$/,(b,d)=>orderedPorts(d).map(p=>{const st=portStat(b,d,p),c=extOf(d).ifaces?.[p];return `${ifn(d,p).padEnd(16)}${(d.disabled.includes(p)?'down':'up').padEnd(8)}${(st.state==='up'&&!d.disabled.includes(p)?'up':'down').padEnd(8)}${c?.description??''}`;}).join('\n')],
 [/^sh(o(w)?)? route summary$/,(b,d,_m,_s,rt)=>{const rs=rt?rt.routes(b,d.id):S.computeRoutes(b,d);const cnt=(c:string)=>rs.filter(r=>r.code.startsWith(c)).length;return [`Autonomous system number: ${extOf(d).bgp?.asn??'none'}`,`Router ID: ${extOf(d).ospf?.routerId??extOf(d).bgp?.routerId??'0.0.0.0'}`,'',`inet.0: ${rs.length} destinations, ${rs.length} routes (${rs.length} active, 0 holddown, 0 hidden)`,`              Direct:     ${cnt('C')} routes,     ${cnt('C')} active`,`               Local:     ${cnt('L')} routes,     ${cnt('L')} active`,`              Static:     ${cnt('S')} routes,     ${cnt('S')} active`,`                OSPF:     ${cnt('O')} routes,     ${cnt('O')} active`,`                 BGP:     ${cnt('B')} routes,     ${cnt('B')} active`,`               IS-IS:     ${cnt('i')} routes,     ${cnt('i')} active`].join('\n');}],
 [/^sh(o(w)?)? route table inet\.0$/,(b,d,_m,_s,rt)=>route(b,d,rt)],
 [/^sh(o(w)?)? route table inet6\.0$/,(b,d,_m,_s,rt)=>{const r6=(rt as {routes6?:(b:Board,id:string)=>{code:string;prefix:string;len:number;nextHop?:string;iface:string;ad:number}[]}|undefined)?.routes6?.(b,d.id)??[];return [`inet6.0: ${r6.length} destinations, ${r6.length} routes`,...r6.map(r=>`${r.prefix}/${r.len}  *[${r.code==='C'?'Direct':'Static'}/${r.ad}] 00:12:04\n                    > ${r.nextHop?`to ${r.nextHop} `:''}via ${ifn(d,r.iface)}.0`)].join('\n');}],
 [/^sh(o(w)?)? route forwarding-table$/,(b,d,_m,_s,rt)=>{const rs=(rt?rt.routes(b,d.id):S.computeRoutes(b,d)).filter(r=>r.code!=='L');return ['Routing table: default.inet','Internet:','Destination        Type RtRef Next hop           Type Index    NhRef Netif',...rs.map((r,i)=>`${`${r.prefix}/${mask2len(r.mask)}`.padEnd(19)}user     0 ${(r.nextHop??'ucst').padEnd(19)}ucst ${String(580+i).padEnd(9)}2 ${r.iface?ifn(d,r.iface)+'.0':'-'}`)].join('\n');}],
 [/^sh(o(w)?)? bgp neighbor(?: (\S+))?$/,(b,d,m,_s,rt)=>{const bg=extOf(d).bgp;if(!bg)return 'BGP is not running';let rows:{peer:string;remoteAs:number;state:string;pfxRcd?:number}[]=[];try{rows=rt?bgpNeighbors(b,d.id) as typeof rows:[];}catch{rows=[];}const nbs=bg.neighbors.filter(x=>!m[3]||x.ip===m[3]);return nbs.map(x=>{const r=rows.find(y=>y.peer===x.ip);return `Peer: ${x.ip}+179 AS ${x.remoteAs}   Local: unspecified+54112 AS ${bg.asn}\n  Type: ${x.remoteAs===bg.asn?'Internal':'External'}    State: ${r?.state??'Active'}    Flags: <Sync>\n  Active prefixes:              ${r?.pfxRcd??0}\n  Received prefixes:            ${r?.pfxRcd??0}`; }).join('\n\n')||'Peer not configured.';}],
 [/^sh(o(w)?)? ospf database$/,(b,d,_m,_s,rt)=>extOf(d).ospf?S.ospfDatabase(b,d,rt):'OSPF instance is not running'],
 [/^sh(o(w)?)? mpls lsp$/,(_b,d)=>`Ingress LSP: 0 sessions\nEgress LSP: 0 sessions\nTransit LSP: 0 sessions (${hostLabel(d)})`],
 [/^sh(o(w)?)? ldp (?:neighbor|session)$/,()=>'Address                             Interface       Label space ID     Hold time'],
 [/^sh(o(w)?)? rsvp (?:neighbor|session)$/,()=>'RSVP: 0 neighbors'],
 [/^sh(o(w)?)? evpn (?:instance|database)$/,()=>'Instance: default-switch\n  Route Distinguisher: auto, Encapsulation type: VXLAN'],
 [/^sh(o(w)?)? ethernet-switching vxlan-tunnel-end-point remote$/,()=>'Logical System Name       Id  SVTEP-IP         IFL   L3-Idx'],
 [/^sh(o(w)?)? ipv6 neighbors$/,()=>'IPv6 Address                            Linklayer Address  State       Exp   Rtr  Secure  Interface'],
 [/^sh(o(w)?)? firewall$/,(_b,d)=>{const flt=junosSet(d).filter(l=>/^set firewall /.test(l));return flt.length?`Filter: default-filter\nCounters:\n  accept-count                                        0                    0`:'Filter: __default_bpdu_filter__';}],
 [/^sh(o(w)?)? chassis fpc$/,(_b,d)=>`                     Temp  CPU Utilization (%)   CPU Utilization (%)  Memory    Utilization (%)\nSlot State            (C)  Total  Interrupt      1min   5min   15min  DRAM (MB) Heap     Buffer\n  0  Online            34      4          0        4      3       3    8192       14         18 (${pidOf(d)})`],
 [/^sh(o(w)?)? chassis routing-engine$/,(_b,d)=>`Routing Engine status:\n  Slot 0:\n    Current state                  Master\n    Temperature                 36 degrees C / 96 degrees F\n    DRAM                      16384 MB (18 percent used)\n    Model                          RE-${pidOf(d)}\n    Uptime                         ${uptimeOf(d).text}`],
 [/^sh(o(w)?)? interfaces brief$/,(b,d)=>{const n=extOf(d);return orderedPorts(d).map(p=>{const st=portStat(b,d,p);const c=n.ifaces?.[p];const up=st.state==='up'&&!d.disabled.includes(p);const pf=d.portProfiles?.[p];return [`Physical interface: ${ifn(d,p)}, ${d.disabled.includes(p)?'Administratively down':'Enabled'}, Physical link is ${up?'Up':'Down'}`,`  Type: Ethernet, Link-level type: Ethernet, MTU: 1514, Speed: ${st.speed>=1000?st.speed/1000+'Gbps':st.speed+'mbps'}`,`  Device flags   : Present Running${up?'':' Down'}`,...(c?.ip||pf?[`  Logical interface ${ifn(d,p)}.0`,`    Flags: ${up?'Up':'Down'} SNMP-Traps 0x4004000 Encapsulation: ${pf?'Ethernet-Bridge':'ENET2'}`,...(c?.ip?[`    inet  ${c.ip}/${mask2len(c.mask!)}`]:[`    eth-switch`])]:[])].join('\n');}).join('\n');}],
 [/^sh(o(w)?)? interfaces (\S+)$/,(b,d,m)=>{const p=resolveIf(d,m[3]);if(!p)return `error: device ${m[3]} not found`;const st=portStat(b,d,p),C=st.counters,admDown=d.disabled.includes(p)||(p==='Mgmt0'&&Boolean((extOf(d) as {mgmt?:{shutdown?:boolean}}).mgmt?.shutdown));return [`Physical interface: ${ifn(d,p)}, ${admDown?'Administratively down':'Enabled'}, Physical link is ${st.state==='up'?'Up':'Down'}`,`  Interface index: ${650+Math.max(0,ports(d).indexOf(p))}, SNMP ifIndex: ${510+Math.max(0,ports(d).indexOf(p))}`,`  Link-level type: Ethernet, MTU: 1514, LAN-PHY mode, Speed: ${st.speedLabel==='auto'?'10Gbps':st.speedLabel.replace(' ','')}, Duplex: Full-Duplex`,`  Current address: ${fmtMac(st.mac)}, Hardware address: ${fmtMac(st.mac)}`,`  Last flapped   : ${st.lastChange}`,`  Input rate     : ${C.inRate} bps (${Math.round(C.inRate/4900)} pps)`,`  Output rate    : ${C.outRate} bps (${Math.round(C.outRate/5950)} pps)`].join('\n');}],
];
function runOpticsFallback(b:Board,d:Device){return ports(d).filter(p=>p.startsWith('Fo')).map(p=>{const st=portStat(b,d,p);return `Physical interface: ${ifn(d,p)}\n    Laser output power                        :  ${st.dom?(10**(st.dom.tx/10)).toFixed(4)+' mW / '+st.dom.tx.toFixed(2)+' dBm':'N/A'}\n    Receiver signal average optical power     :  ${st.dom?(st.dom.rx<=-30?'0.0000 mW / - Inf dBm (LOS / mismatch)':(10**(st.dom.rx/10)).toFixed(4)+' mW / '+st.dom.rx.toFixed(2)+' dBm'):'N/A'}`;}).join('\n');}

/** top-level configuration hierarchies (configuration-mode `show <hierarchy>`) */
const JUNOS_TOP=/^(system|interfaces|vlans|routing-options|protocols|chassis|policy-options|snmp|firewall|forwarding-options|access|class-of-service|poe|ethernet-switching-options|switch-options|routing-instances|security|groups|applications|virtual-chassis|services|bridge-domains)$/;
export function runJunos(b:Board,d:Device,session:CliSession,raw:string,rt?:NetRuntime):CliResult{
 const line=raw.trim().replace(/\s+/g,' ');const s:CliSession={...session,history:line?[...(session.history??[]),line].slice(-50):session.history};
 const out=(output:string,extra:Partial<CliResult>={}):CliResult=>({board:b,session:s,output,...extra});

 if(s.mode!=='config'){const x=junos45Mop(b,d,s,line,junosSet,renderTree);if(x)return x as CliResult;} /* v45 rescue / file copy of the configuration (before the firmware file commands) */
 {const fw=junosFw(b,d,s as never,line,rt);if(fw)return fw;}
 if(!line)return out('');
 if(/\?$/.test(line)&&line!=='?'&&!(s.mode!=='config'&&/^sh(o(w)?)? \?$/.test(line))){
  const qPart=raw.replace(/\?\s*$/,''),spM=qPart.match(/^(.*?)(\S*)$/)!,qLead=spM[1].trim(),qWord=spM[2].toLowerCase();
  const cands:[string,string][]=s.mode==='config'
   ?(!qLead?[['set','Set a parameter'],['delete','Delete a data element'],['show','Show a parameter'],['commit','Commit current set of changes'],['rollback','Roll back to previous committed configuration'],['run','Run an operational-mode command'],['exit','Exit from this level']]
     :/^(set|delete)$/.test(qLead)?[['interfaces','Interface configuration'],['vlans','VLAN configuration'],['routing-options','Protocol-independent routing option configuration'],['protocols','Routing protocol configuration'],['security','Security zones, policies & NAT'],['system','System parameters']]
     :/^(set|delete) interfaces$/.test(qLead)?orderedPorts(d).map(p=>[ifn(d,p),'Interface name'] as [string,string])
     :/^(set|delete) protocols$/.test(qLead)?[['ospf','OSPFv2'],['bgp','BGP'],['isis','IS-IS'],['bfd','BFD'],['lldp','LLDP']]:[])
   :(!qLead?[['clear','Clear information in the system'],['configure','Manipulate software configuration information'],['exit','Exit the management session'],['ping','Ping remote target'],['request','Make system-level requests'],['set','Set CLI operational properties'],['show','Show system information'],['traceroute','Trace route to remote host']]
     :qLead==='set'?[['cli','Set CLI properties']]
     :qLead==='set cli'?[['screen-length','Set lines per screen (0 disables paging)']]
     :qLead==='set cli screen-length'?[['<0..512>','Lines per screen (0 disables paging)']]
     :/^sh(o(w)?)?$/.test(qLead)?[['arp','Show ARP table'],['bfd','Show BFD sessions'],['bgp','Show BGP information'],['chassis','Show chassis information'],['configuration','Show current configuration'],['ethernet-switching','Show Ethernet-switching information'],['interfaces','Show interface information'],['isis','Show IS-IS information'],['lldp','Show LLDP information'],['ospf','Show OSPF information'],['route','Show routing table'],['system','Show system information'],['version','Show software version'],['vlans','Show VLAN information']]
     :/^sh(o(w)?)? int\S*$/.test(qLead)?[['terse','Display terse output'],['brief','Display brief output'],['diagnostics','Display optics diagnostics'],...orderedPorts(d).map(p=>[ifn(d,p),'Interface name'] as [string,string])]:[]);
  const hits=cands.filter(([k])=>k.toLowerCase().startsWith(qWord));
  return out(hits.length?['Possible completions:',...hits.map(([k,h])=>`  ${k.padEnd(20)} ${h}`)].join('\n'):'  (no completions)');
 }
 /* v40: per-port shows from the engine's PortDetail (operational mode, or `run` in configuration mode) */
 {const ln=s.mode==='config'?line.replace(/^run /,''):line;if((s.mode!=='config'||/^run /.test(line))&&!/\|/.test(ln)){const ps=portShow(b,d,rt,ln);if(ps!==undefined)return out(ps);}}
 const pr=junosPrompt(d,s);
 const syntax=(tok:string,msg:string)=>`${' '.repeat(pr.length+1+Math.max(0,raw.indexOf(tok)))}^\n${msg}`;
 const pipe=line.match(/^(.*?)\s*\|\s*(match|except|count|display set|last|trim \d+)\s*(.*)$/);
 if(pipe&&!/^sh(o(w)?)? \| compare/.test(line)&&!(s.mode==='config'&&/^sh(o(w)?)?$/.test(pipe[1]))){
  if(pipe[2]==='display set'&&/^sh(o(w)?)? conf/.test(pipe[1]))return out(junosSet(d).join('\n'));
  const base=runJunos(b,d,{...s,history:session.history},pipe[1],rt);const L=base.output.split('\n');let re:RegExp;try{re=new RegExp(pipe[3].replace(/^"|"$/g,''),'i');}catch{re=/$^/;}
  const o=pipe[2]==='match'?L.filter(l=>re.test(l)):pipe[2]==='except'?L.filter(l=>!re.test(l)):pipe[2]==='count'?[`Count: ${L.length} lines`]:pipe[2]==='last'?L.slice(-Number(pipe[3]||10)):L;
  return {...base,session:{...base.session,history:s.history},output:o.join('\n')};
 }
 let mm2:RegExpMatchArray|null;
 if(s.mode!=='config'){
  if((mm2=line.match(/^set cli screen-length (\d+)$/i))){const n2=Number(mm2[1]);if(!(n2>=0&&n2<=512))return out(syntax(mm2[1],`Value ${mm2[1]} is not within range (0..512)`));return {board:b,session:{...s,termLen:n2},output:`Screen length set to ${n2}`};}
  if(line==='?')return out('Possible completions:\n  clear                Clear information in the system\n  configure            Manipulate software configuration information\n  exit                 Exit the management session\n  ping                 Ping remote target\n  request              Make system-level requests\n  set                  Set CLI properties\n  show                 Show system information\n  traceroute           Trace route to remote host');
  if(/^conf(i(g(u(re?)?)?)?)?$/.test(line)||line==='edit'){return {board:b,session:{...s,mode:'config',port:'',candidate:junosSet(d)},output:'Entering configuration mode\n\n[edit]'};}
  if(/^(exit|quit)$/.test(line))return out('');
  if(/^sh(o(w)?)? \?$/.test(line)||line==='show')return out('Possible completions:\n  arp                  Show system Address Resolution Protocol table entries\n  chassis              Show chassis information\n  configuration        Show current configuration\n  ethernet-switching   Show Ethernet-switching information\n  interfaces           Show interface information\n  lldp                 Show LLDP information\n  route                Show routing table information\n  system               Show system information\n  version              Show software process revision levels\n  vlans                Show VLAN information');
  let m=line.match(/^ping (\S+)(?: count (\d+))?(?: rapid)?$/);
  if(m){if(!rt)return out('ping: network simulation engine not loaded');const ip=isIp(m[1])?m[1]:rt.resolve(b,m[1]);if(!ip)return out(`ping: cannot resolve ${m[1]}: Unknown host`);const n=Math.min(100,Number(m[2]??5));const r=rt.ping(b,d.id,ip,{count:n});const reps=((r as {replies?:{type?:string;ttl?:number;rtt?:number;from?:string}[]}).replies)??[];const t=pingTally(r.events,d.id,n,r.ok);
   const good=reps.length?reps.filter(x=>x.type==='echo-reply'):Array.from({length:t.replies},()=>({ttl:64,rtt:1.2}));const rtts=good.map(x=>x.rtt??1);const mn=Math.min(...rtts),mx=Math.max(...rtts),avg=rtts.reduce((a,x)=>a+x,0)/(rtts.length||1),sd=Math.sqrt(rtts.reduce((a,x)=>a+(x-avg)**2,0)/(rtts.length||1));
   const L=reps.length?reps.map((x,i)=>x.type==='echo-reply'?`64 bytes from ${ip}: icmp_seq=${i} ttl=${x.ttl??64} time=${(x.rtt??1).toFixed(3)} ms`:x.type?.startsWith('unreachable')?`36 bytes from ${x.from}: Destination ${x.type==='unreachable-host'?'Host':'Net'} Unreachable`:`Request timeout for icmp_seq ${i}`):good.map((x,i)=>`64 bytes from ${ip}: icmp_seq=${i} ttl=${x.ttl} time=${(x.rtt??1).toFixed(3)} ms`);
   return out([`PING ${ip} (${ip}): 56 data bytes`,...L,'',`--- ${ip} ping statistics ---`,`${n} packets transmitted, ${good.length} packets received, ${Math.round((n-good.length)/n*100)}% packet loss`,...(good.length?[`round-trip min/avg/max/stddev = ${mn.toFixed(3)}/${avg.toFixed(3)}/${mx.toFixed(3)}/${sd.toFixed(3)} ms`]:[])].join('\n'),{events:r.events});}
  m=line.match(/^traceroute (\S+)$/);
  if(m){if(!rt)return out('traceroute: network simulation engine not loaded');const ip=isIp(m[1])?m[1]:rt.resolve(b,m[1]);if(!ip)return out(`traceroute: unknown host ${m[1]}`);const r=rt.traceroute(b,d.id,ip);return out([`traceroute to ${ip} (${ip}), 30 hops max, 52 byte packets`,...hopsFrom(r.output,r.events).map((h,i)=>` ${i+1}  ${h?`${h} (${h})  1.123 ms  0.912 ms  0.877 ms`:'* * *'}`)].join('\n'),{events:r.events});}
  {const x=junos45Show(J45,b,d,line,rt);if(x!==undefined)return out(x);}
  {const x=junos45Mop(b,d,s,line,junosSet,renderTree);if(x)return x as CliResult;}
  for(const [re,fn] of OPS){const mm=line.match(re);if(mm){const r=fn(b,d,mm,s,rt);return typeof r==='string'?out(r):{board:b,session:s,output:'',...r};}}
  if(/^rollback\b/.test(line))return out(`${' '.repeat(pr.length+1)}^\nerror: 'rollback' is a configuration-mode command — type \`configure\` first`);
  if(/^commit\b/.test(line))return out(`${' '.repeat(pr.length+1)}^\nerror: 'commit' is a configuration-mode command — type \`configure\` first`);
  if((mm2=line.match(/^sh(?:o(?:w)?)? conf\S* ((?:interfaces|vlans|protocols|routing-options|system|snmp|firewall|security|applications)(?: \S+)*)$/))){const pre=`set ${mm2[1]}`;const sel=junosSet(d).filter(l=>l===pre||l.startsWith(pre+' ')).map(l=>'set '+l.slice(pre.length+1));return out(sel.length?renderTree(sel.filter(l=>l!=='set ')):'');}
  if(/^(sh|sho|show)\b/.test(line)){const tok=line.split(' ')[1]??'';return out(syntax(tok,`syntax error, expecting <command>.`));}
  return out(syntax(line.split(' ')[0],'unknown command.'));
 }
 // configuration mode
 {const x=junos45Mop(b,d,{...s,candidate:s.candidate??junosSet(d)},line,junosSet,renderTree);if(x)return x as CliResult;}
 const cand=s.candidate??junosSet(d);
 const keep=(c:string[],output:string,extra:Partial<CliSession>={}):CliResult=>({board:b,session:{...s,candidate:c,...extra},output});
 if(line==='?')return keep(cand,'Possible completions:\n  commit               Commit current set of changes\n  delete               Delete a data element\n  exit                 Exit from this level\n  rollback             Roll back to previous committed configuration\n  run                  Run an operational-mode command\n  set                  Set a parameter\n  show                 Show a parameter\n  top                  Exit to top level of configuration');
 let m=line.match(/^set (.+)$/);
 if(m){const st=`set ${m[1].replace(/\s+/g,' ')}`;
  if(!/^set (system|interfaces|vlans|routing-options|protocols|chassis|policy-options|snmp|firewall|forwarding-options|access|class-of-service|poe|ethernet-switching-options|switch-options|routing-instances|security|groups|applications|services|bridge-domains)\b/.test(st))return keep(cand,syntax(m[1].split(' ')[0],'syntax error.'));
  const unique=/ (host-name|interface-mode|vlan-id|description|router-id|bridge-priority) /;
  let next=cand;if(unique.test(st)){const head=st.replace(/ (\S+ ?"?[^"]*"?)$/,'');const key=st.match(unique)![0];next=cand.filter(l=>!(l.startsWith(st.split(key)[0]+key)));void head;}
  {const ad=st.match(/ family inet address (\S+)/)?.[1];if(ad&&!parseCidr(ad))return keep(cand,syntax(ad,'error: invalid prefix length / address'));}
  return keep(next.includes(st)?next:[...next,st],'\n[edit]');}
 /* `insert <path> <kw> <A> before|after <kw> <B>`: move A's statements next to B's (a filter term's order is the order it is matched in) (2026-12-13) */
 m=line.match(/^insert (.+) (\S+) (\S+) (before|after) (\S+) (\S+)$/);
 if(m){const [,base,kw,a,pos,kw2,bb]=m;if(kw!==kw2)return keep(cand,syntax(kw2,'error: syntax error'));const isOf=(nm:string)=>(l:string)=>l===`set ${base} ${kw} ${nm}`||l.startsWith(`set ${base} ${kw} ${nm} `);
  const A=cand.filter(isOf(a)),rest=cand.filter(l=>!isOf(a)(l));if(!A.length||!rest.some(isOf(bb)))return keep(cand,`error: statement not found: ${!A.length?a:bb}\n\n[edit]`);
  const at=pos==='before'?rest.findIndex(isOf(bb)):rest.length-[...rest].reverse().findIndex(isOf(bb));return keep([...rest.slice(0,at),...A,...rest.slice(at)],'\n[edit]');}
 m=line.match(/^(delete|del) (.+)$/);
 if(m){
  const pfx=`set ${m[2]}`;
  const loIrb=pfx.match(/^set interfaces (lo0|irb) unit (\d+)$/);
  const famInet=pfx.match(/^set interfaces (\S+) unit 0 family inet$/);
  const mgAlias=pfx.match(/^set interfaces (em0|fxp0) (.+)$/);
  const extraDrop=(l:string)=>Boolean((mgAlias&&new RegExp(`^set interfaces (?:em0|fxp0) ${mgAlias[2].replace(/[.*+?^${}()|[\]\\]/g,'\\$&')}(?: |$)`).test(l))||(loIrb&&(new RegExp(`^set protocols ospf area \\S+ interface ${loIrb[1]}\\.${loIrb[2]}\\b`).test(l)||(loIrb[1]==='irb'&&new RegExp(`^set vlans \\S+ l3-interface irb\\.${loIrb[2]}$`).test(l))))||(famInet&&new RegExp(`^set protocols ospf area \\S+ interface ${famInet[1].replace(/[.*+?^${}()|[\]\\]/g,'\\$&')}(?:\\.0)?\\b`).test(l)));
  const next=cand.filter(l=>!(l===pfx||l.startsWith(pfx+' ')||extraDrop(l)));
  const idem=/^set (interfaces \S+|protocols (ospf|rstp|vstp)\b|vlans \S+|routing-options (static route|router-id))\b/.test(pfx);
  if(next.length===cand.length&&!idem)return keep(cand,`warning: statement not found\n\n[edit]`);
  return keep(next,'\n[edit]');
 }
 if(/^sh(o(w)?)? \| compare$/.test(line)||/^sh(o(w)?)? \| compare rollback 0$/.test(line))return keep(cand,compare(junosSet(d),cand)+'\n\n[edit]');
 if(/^sh(o(w)?)? \| display set$/.test(line))return keep(cand,cand.join('\n')+'\n\n[edit]');
 /* configuration mode `show [hierarchy…]`: the candidate configuration at that level, in Junos curly-brace form */
 {const sm=line.match(/^sh(?:o(?:w)?)?(?: (.+))?$/);if(sm&&!/\|/.test(line)){const path=(sm[1]??'').trim();if(path&&!JUNOS_TOP.test(path.split(' ')[0]))return keep(cand,syntax(path.split(' ')[0],'syntax error.')); /* configuration-mode `show` takes a hierarchy, not an operational command */const pre=path?`set ${path}`:'set';const sel=cand.filter(l=>l===pre||l.startsWith(pre+' ')).map(l=>path?'set '+l.slice(pre.length+1):l).filter(l=>l!=='set');return keep(cand,(sel.length?renderTree(sel):path?'':'')+'\n\n[edit]');}}
 if(/^sh(o(w)?)?$/.test(line))return keep(cand,`## Last changed: ${new Date().toISOString().replace('T',' ').slice(0,19)} UTC\nversion 23.4R1.9;\n${renderTree(cand)}\n\n[edit]`);
 if(/^commit check$/.test(line)){const r=parseSet(d,cand);return keep(cand,r.ok?'configuration check succeeds\n\n[edit]':r.err+'\n\n[edit]');}
 if(/^commit( and-quit| comment .*| confirmed( \d+)?)?$/.test(line)){
  const r=parseSet(d,cand);if(!r.ok)return keep(cand,r.err+'\n\n[edit]');
  const hist=[{at:new Date().toISOString().replace('T',' ').slice(0,19),set:cand},...commits(d)].slice(0,6);if(commits(d).length===0)hist.splice(1,0,{at:'(previous)',set:junosSet(d)});
  // only a switch carries port profiles: an MX (a router) must not be given an empty map, which a board reload rejects
  const nb=patchDevice(b,d.id,{name:r.v.name,disabled:[...d.disabled.filter(p=>p!=='Mgmt0'&&!ports(d).includes(p)),...r.v.disabled],...(d.kind==='switch'?{portProfiles:r.v.portProfiles}:{}),net:{...r.v.net,junosCommits:hist.slice(0,6)} as NetExt});
  const quit=line.includes('and-quit');
  return {board:nb,session:quit?{...s,mode:'exec',candidate:undefined}:{...s,candidate:junosSet({...d,name:r.v.name,disabled:r.v.disabled,portProfiles:r.v.portProfiles,net:r.v.net})},output:`configuration check succeeds\ncommit complete${quit?'\nExiting configuration mode':'\n\n[edit]'}`};
 }
 if(/^rollback( 0)?$/.test(line))return keep(junosSet(d),'load complete\n\n[edit]');
 if((m=line.match(/^rollback ([1-5])$/))){const h=commits(d)[Number(m[1])];if(!h)return keep(cand,`error: rollback ${m[1]} not available (${Math.max(0,commits(d).length-1)} commits stored)\n\n[edit]`);return keep(h.set,'load complete\n\n[edit]');}
 if(/^rollback \d+$/.test(line))return keep(cand,'error: invalid rollback index (0-5 in lab)\n\n[edit]');
 if(/^(exit|quit)( configuration-mode)?$/.test(line)||line==='top'&&false){
  const dirty=compare(junosSet(d),cand);
  return {board:b,session:{...s,mode:'exec',candidate:undefined},output:dirty?'The configuration has been changed but not committed\nExit with uncommitted changes? [yes,no] (yes) yes\n\nExiting configuration mode':'Exiting configuration mode'};
 }
 if(line==='top')return keep(cand,'\n[edit]');
 m=line.match(/^run (.+)$/);if(m){const r=runJunos(b,d,{...s,mode:'exec'},m[1],rt);return {...r,session:{...s,candidate:cand}};}
 return keep(cand,syntax(line.split(' ')[0],'syntax error.'));
}
export function completeJunos(_d:Device,s:CliSession,raw:string):string{
 const words=s.mode==='config'?['set ','delete ','show | compare','commit','commit check','rollback 0','run ','exit']:['show interfaces terse','show interfaces descriptions','show route','show route summary','show ethernet-switching table','show vlans','show lldp neighbors','show configuration','show chassis ','show system ','show security ','show firewall','show ospf ','show bgp ','show isis ','show bfd session','show mpls lsp','show ldp neighbor','show rsvp neighbor','show evpn instance','show ipv6 neighbors','show arp','show vrrp summary','show lacp interfaces','show spanning-tree ','show version','configure','ping ','traceroute '];
 const low=raw.trimStart().toLowerCase();const m=words.filter(w=>w.startsWith(low));return m.length===1?m[0]:raw;
}
