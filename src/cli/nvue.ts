/* NVIDIA Cumulus Linux / NVUE (Spectrum-X SN5600 and other SN switches): `nv set …` builds a pending revision,
   `nv config apply` compiles it onto NetConfig (interfaces, bridge VLANs, BGP, static routes, services) plus
   RoCE lossless QoS (PFC priority, ECN thresholds). The Linux shell answers ip/ping/vtysh basics. */
import {physicalPortForSlot} from '../physicalPorts.ts';
import {nvueFw} from './fwvendors.ts';
import {runningImage} from './firmware.ts';
import {ports,type Board,type Device,type PortProfile} from '../board.ts';
import type {NetRuntime} from '../net/types.ts';
import {resolveIf,cliName,extOf,cloneNet,patchDevice,isIp,ip2n,netOf,mask2len,parseCidr,hostLabel,uptimeOf,serialOf,orderedPorts,lanePorts,hopsFrom,type NetExt,type IfExt} from './common.ts';
import {portStat} from '../portTelemetry.ts';
import {bgpNeighbors} from '../net/features.ts';
import {configDiff} from './diff.ts';
import {envOf} from './physical.ts';
import {nvueTransceiver} from './phys-show.ts';
import type {CliSession,CliResult} from './ios.ts';

export type Roce={enable:boolean;mode:'lossless'|'lossy';pfcPrio:number[];ecn:{tc:number;minKB:number;maxKB:number;prob:number};trust:'dscp'|'pcp'};
type NvX=NetExt&{nvue?:string[];roce?:Roce;breakout?:Record<string,{legs:number;speed:string}>};
const DEFAULT_ROCE:Roce={enable:true,mode:'lossless',pfcPrio:[3],ecn:{tc:3,minKB:150,maxKB:1500,prob:100},trust:'dscp'};
export const nvuePrompt=(d:Device)=>`cumulus@${hostLabel(d).toLowerCase()}:mgmt:~$`;
/** The applied revision: the stored `nv set` list, or — for gear configured elsewhere (presets, planner, Config tab) — that config imported as NVUE commands, so an apply only changes what was edited. */
const nvueStateSig=(d:Device)=>JSON.stringify(nvueFromNet({...d,net:d.net?{...(d.net as NvX),nvue:undefined,nvueSig:undefined} as never:undefined}));
const applied=(d:Device)=>{const n=extOf(d) as NvX&{nvueSig?:string};if(!n.nvue)return nvueFromNet(d);if(n.nvueSig&&n.nvueSig!==nvueStateSig(d))return nvueFromNet(d);return n.nvue;};
const lenOf=(m:string)=>mask2len(m);
export function nvueFromNet(d:Device):string[]{const n=extOf(d) as NvX;const L:string[]=[];if(!d.net)return L;
 const nm=(p:string)=>cliName(d,p);L.push(`system hostname ${hostLabel(d)}`);
 const matchOspfArea=(ip?:string,rawOa?:unknown):number|undefined=>{
  if(rawOa!==undefined&&rawOa!==null)return typeof rawOa==='number'?rawOa:(rawOa as {area:number}).area;
  if(!ip||!n.ospf?.networks?.length)return undefined;
  return n.ospf.networks.find(x=>isIp(x.net)&&isIp(x.wildcard)&&((ip2n(ip)^ip2n(x.net))&~ip2n(x.wildcard))===0)?.area;
 };
 for(const [p,bo] of Object.entries(n.breakout??{}))L.push(`interface ${nm(p)} link breakout ${bo.legs}x${/^\d+g$/.test(bo.speed)?bo.speed.replace('g','G'):''}`);
 for(const [k,l] of Object.entries(n.loopbacks??{})){if(l.ip)L.push(`interface lo ip address ${l.ip}/${lenOf(l.mask)}`);const a=matchOspfArea(l.ip,(l as {ospfArea?:unknown}).ospfArea);if(a!==undefined)L.push(`interface lo router ospf area ${[24,16,8,0].map(sh=>Math.floor(a/2**sh)%256).join('.')}`);void k;}
 const bv=new Set<number>(Object.keys(n.vlans??{}).map(Number));
 {const cm=n.ifaces?.Mgmt0 as (IfExt&{ip?:string;mask?:string;description?:string})|undefined;if(cm?.description)L.push(`interface eth0 description "${cm.description}"`);if(cm?.ip&&cm.mask)L.push(`interface eth0 ip address ${cm.ip}/${lenOf(cm.mask)}`);if(d.disabled.includes('Mgmt0'))L.push('interface eth0 link state down');}
 for(const p of lanePorts(d).filter(x=>x!=='Mgmt0')){const c=n.ifaces?.[p] as (IfExt&{ip?:string;mask?:string;routed?:boolean;description?:string;speed?:string;nativeVlan?:number})|undefined;const pf=d.portProfiles?.[p];
  if(c?.description)L.push(`interface ${nm(p)} description "${c.description}"`);
  if(c?.ip&&c.mask)L.push(`interface ${nm(p)} ip address ${c.ip}/${lenOf(c.mask)}`);
  else if(c?.routed)L.push(`interface ${nm(p)} ip routing on`);
  if(d.disabled.includes(p))L.push(`interface ${nm(p)} link state down`);
  if(c?.speed&&c.speed!=='auto')L.push(`interface ${nm(p)} link speed ${Number(c.speed)/1000}G`);
  if(c?.mtu)L.push(`interface ${nm(p)} link mtu ${c.mtu}`);
  if(c?.fec)L.push(`interface ${nm(p)} link fec ${c.fec==='rs'?'rs':c.fec==='fc'?'baser':'off'}`);
  {const a=matchOspfArea(c?.ip,c?.ospfArea);if(a!==undefined)L.push(`interface ${nm(p)} router ospf area ${[24,16,8,0].map(sh=>Math.floor(a/2**sh)%256).join('.')}`);}
  if(pf?.mode==='access'){bv.add(pf.vlan);L.push(`interface ${nm(p)} bridge domain br_default access ${pf.vlan}`);}
  else if(pf?.mode==='trunk'){pf.allowed.forEach(v=>bv.add(v));L.push(`interface ${nm(p)} bridge domain br_default vlan ${pf.allowed.join(',')}`);if(c?.nativeVlan)L.push(`interface ${nm(p)} bridge domain br_default untagged ${c.nativeVlan}`);}}
 for(const [v,x] of Object.entries(n.svis??{})){bv.add(Number(v));if(x.description)L.push(`interface vlan${v} description "${x.description}"`);if(x.ip&&x.mask)L.push(`interface vlan${v} ip address ${x.ip}/${lenOf(x.mask)}`);{const a=matchOspfArea(x.ip,(x as {ospfArea?:unknown}).ospfArea);if(a!==undefined)L.push(`interface vlan${v} router ospf area ${[24,16,8,0].map(sh=>Math.floor(a/2**sh)%256).join('.')}`);}for(const [gid,g] of Object.entries(x.standby??{}) as [string,{ip?:string;proto?:string;priority?:number;preempt?:boolean}][])if(g.ip){if(g.proto==='vrrp'){L.push(`interface vlan${v} ip vrrp virtual-router ${gid} address ${g.ip}`);if(g.priority!==undefined&&g.priority!==100)L.push(`interface vlan${v} ip vrrp virtual-router ${gid} priority ${g.priority}`);if(g.preempt===false)L.push(`interface vlan${v} ip vrrp virtual-router ${gid} preempt off`);}else L.push(`interface vlan${v} ip vrr address ${g.ip}/${lenOf(x.mask??'255.255.255.0')}`);}}
 if(bv.size)L.push(`bridge domain br_default vlan ${[...bv].sort((a,z)=>a-z).join(',')}`);
 if(n.ospf){L.push('router ospf enable on');if(n.ospf.routerId)L.push(`router ospf router-id ${n.ospf.routerId}`);}
 if(n.bgp){L.push(`router bgp autonomous-system ${n.bgp.asn}`);if(n.bgp.routerId)L.push(`router bgp router-id ${n.bgp.routerId}`);for(const x of n.bgp.neighbors)L.push(`vrf default router bgp neighbor ${x.ip} remote-as ${x.remoteAs}`);for(const x of n.bgp.networks)L.push(`vrf default router bgp address-family ipv4-unicast network ${x.prefix}/${lenOf(x.mask)}`);}
 for(const r of n.routes??[])L.push(`vrf default router static ${r.prefix}/${lenOf(r.mask)} via ${r.nextHop}`);
 {const g=(n.ifaces as Record<string,{gateway?:string}>|undefined)?.Mgmt0?.gateway;if(g)L.push(`vrf mgmt router static 0.0.0.0/0 via ${g}`);}
 if(n.roce){L.push(`qos roce mode ${n.roce.mode}`);if(!n.roce.enable)L.push('qos roce enable off');L.push(`qos pfc default-global switch-priority ${n.roce.pfcPrio.join(',')}`,`qos congestion-control default-global traffic-class ${n.roce.ecn.tc} min-threshold ${n.roce.ecn.minKB}KB`,`qos congestion-control default-global traffic-class ${n.roce.ecn.tc} max-threshold ${n.roce.ecn.maxKB}KB`,`qos congestion-control default-global traffic-class ${n.roce.ecn.tc} probability ${n.roce.ecn.prob}`);}
 const sv=n.services;for(const x of sv?.ntp?.servers??[])L.push(`service ntp mgmt server ${x}`);for(const x of sv?.syslog?.hosts??[])L.push(`service syslog mgmt server ${x}`);for(const c of sv?.snmp?.communities??[])L.push(`service snmp-server readonly-community ${c.name} access any`);if(sv?.ssh?.enabled)L.push('service ssh');
 for(const u of n.users??[]){if(u.secret)L.push(`system aaa user ${u.name} password ${u.secret}`);L.push(`system aaa user ${u.name} role ${u.privilege===15?'system-admin':'nvue-monitor'}`);}
 return L;}
/** `swp1-4,swp6`, `swp1s0-3`, `lo`, `vlan10`, `eth0` → interface names. */
function expandIfs(spec:string):string[]{const out:string[]=[];for(const part of spec.split(',')){const m=part.match(/^(swp\d+s|swp|vlan)(\d+)-(\d+)$/);if(m){for(let i=+m[2];i<=+m[3];i++)out.push(`${m[1]}${i}`);}else out.push(part);}return out;}
const slotOf=(d:Device,nm:string)=>{const m=nm.match(/^(swp\d+)s(\d)$/);if(m){const head=resolveIf(d,m[1]);return head?`${head.split('/')[0]}/${+m[2]+1}`:undefined;}return resolveIf(d,nm);};
const SPEEDS:Record<string,string>={'1G':'1000','10G':'10000','25G':'25000','40G':'40000','50G':'50000','100G':'100000','200G':'200000','400G':'400000','800G':'800000'};

/** Compile applied `nv set` lines (prefix-less) into NetConfig. Returns an error string on invalid config. */
export function compileNvue(d:Device,lines:string[]):{ok:true;net:NvX;name:string;pp:Record<string,PortProfile>;disabled:string[]}|{ok:false;err:string}{
 const oldVlans={...(extOf(d).vlans??{})};const n=cloneNet(d) as NvX;n.nvue=[...lines];n.ifaces={};n.svis={};n.loopbacks={};n.routes=[];n.vlans={};delete n.bgp;delete n.ospf;delete n.roce;n.breakout={};n.ipRouting=true;
 let name=d.name;const pp:Record<string,PortProfile>={},disabled:string[]=[];const brVlans=new Set<number>();const bgp:{asn?:number;rid?:string;nb:{ip:string;ra:string}[];nets:{prefix:string;mask:string}[]}={nb:[],nets:[]};
 const access:Record<string,number>={},trunk:Record<string,number[]>={},untag:Record<string,number>={};const sv=(n.services??={});
 // breakout first: it creates the lane interfaces later lines refer to
 for(const l of lines){const m=l.match(/^interface (\S+) link breakout (4x|2x|8x|1x|loopback)(?:\S*)?$/);if(m)for(const nm of expandIfs(m[1])){const p=resolveIf(d,nm)??resolveIf({...d,net:{...d.net,breakout:undefined}} as Device,nm)??resolveIf(d,`${nm}s0`)?.split('/')[0]/* already split: the port is listed as its lanes */;if(!p||p.includes('/'))return {ok:false,err:`Error: interface ${nm} does not exist`};if(m[2]!=='1x'){const legs=Number(m[2][0]);const sp=l.match(/breakout \dx(\d+)G/i)?.[1];const lane=legs===4?{'SR4-40':10,'SR4-BO':25}[String(d.optics?.[p])]:undefined /* the module in the port sets the lane speed when none is typed */;const head=/OSFP|QSFP-DD/.test(String(physicalPortForSlot(d,p)?.connector??''))?800:/QSFP28/.test(String(physicalPortForSlot(d,p)?.connector??''))?100:400;n.breakout![p]={legs,speed:`${sp??lane??Math.floor(head/legs)}g`};}}}
 const dd={...d,net:n} as Device;
 for(const l of lines){let m:RegExpMatchArray|null;
  if((m=l.match(/^system hostname (\S+)$/)))name=m[1];
  else if((m=l.match(/^interface (lo) ip address (\S+)$/))){const c=parseCidr(m[2]);if(!c)return {ok:false,err:`Error: invalid address ${m[2]}`};n.loopbacks!['0']={...(n.loopbacks!['0']??{}),ip:c.ip,mask:c.mask};}
  else if((m=l.match(/^interface lo router ospf area (\S+)$/))){const area=isIp(m[1])?ip2n(m[1]):+m[1];n.ospf??={pid:1,networks:[]};const lb=(n.loopbacks!['0']??={ip:'',mask:''}) as {ospfArea?:{pid:number;area:number}};lb.ospfArea={pid:1,area};}
  else if((m=l.match(/^interface vlan(\d+) ip address (\S+)$/))){const c=parseCidr(m[2]);if(!c)return {ok:false,err:`Error: invalid address ${m[2]}`};n.svis![m[1]]={...n.svis![m[1]],ip:c.ip,mask:c.mask};n.vlans![m[1]]??=oldVlans[m[1]]??`vlan${m[1]}`;}
  else if((m=l.match(/^interface vlan(\d+) description (.+)$/))){n.svis![m[1]]={...n.svis![m[1]],description:m[2].replace(/^"|"$/g,'')};n.vlans![m[1]]??=oldVlans[m[1]]??`vlan${m[1]}`;}
  else if((m=l.match(/^interface vlan(\d+) router ospf area (\S+)$/))){const area=isIp(m[2])?ip2n(m[2]):+m[2];n.ospf??={pid:1,networks:[]};const sv=(n.svis![m[1]]??={}) as {ospfArea?:{pid:number;area:number}};sv.ospfArea={pid:1,area};n.vlans![m[1]]??=oldVlans[m[1]]??`vlan${m[1]}`;}
  else if((m=l.match(/^interface vlan(\d+) ip vrr (address (\S+)|mac-address \S+|state up)$/))){const sx=n.svis![m[1]]??={};void 0;const mm=l.match(/mac-address (\S+)$/);if(mm){(sx as {vrrMac?:string}).vrrMac=mm[1].toLowerCase();const cur=sx.standby?.[m[1]] as {mac?:string}|undefined;if(cur)cur.mac=mm[1].toLowerCase();}
    /* VRR (A096): both MLAG peers answer the virtual MAC — active-active, no election, like EOS VARP */if(m[3]){const c=parseCidr(m[3]);if(c)sx.standby={[m[1]]:{ip:c.ip,proto:'varp',...((sx as {vrrMac?:string}).vrrMac?{mac:(sx as {vrrMac?:string}).vrrMac}:{})} as never};}}
  /* A095: VRRP (non-MLAG) — `nv set interface <if> ip vrrp virtual-router <vrid> address|priority|preempt|advertisement-interval` (CL 5.9 VRRP docs); Cumulus 5.19+ spells it `ipv4 vrrp` — both accepted */
  else if((m=l.match(/^interface vlan(\d+) ip(?:v4)? vrrp virtual-router (\d+) (address (\S+)|priority (\d+)|preempt (on|off)|advertisement-interval (\d+))$/))){const vrid=+m[2];if(vrid<1||vrid>255)return {ok:false,err:`Error: virtual-router ${m[2]} is out of range (1-255)`};
   if(m[5]&&(+m[5]<1||+m[5]>254))return {ok:false,err:`Error: priority ${m[5]} is out of range (1-254)`};const sx=n.svis![m[1]]??={};const st=(sx.standby??={}) as Record<string,{ip?:string;proto?:string;priority?:number;preempt?:boolean}>;const g=st[m[2]]??={proto:'vrrp'};g.proto='vrrp';
   if(m[4]){const ip=m[4].split('/')[0];if(!/^\d+\.\d+\.\d+\.\d+$/.test(ip))continue;g.ip=ip;}if(m[5])g.priority=+m[5];if(m[6])g.preempt=m[6]==='on';}
  else if(/^interface \S+ link breakout /.test(l))continue; /* applied in the first pass (the head becomes swpNs0…) */
  else if((m=l.match(/^interface (\S+) (.+)$/))&&!/^(lo|vlan\d+)$/.test(m[1])){const rest=m[2];
   for(const nm of expandIfs(m[1])){const p=slotOf(dd,nm);if(!p)return {ok:false,err:`Error: interface ${nm} does not exist on this platform`};const c=(n.ifaces![p]??={}) as IfExt&{speed?:string;ip?:string;mask?:string;routed?:boolean;description?:string};let r:RegExpMatchArray|null;
    if((r=rest.match(/^ip address (\S+)$/))){const x=parseCidr(r[1]);if(!x)return {ok:false,err:`Error: invalid address ${r[1]}`};c.ip=x.ip;c.mask=x.mask;c.routed=true;}
    else if(/^ip routing on$/.test(rest))c.routed=true;
    else if((r=rest.match(/^link state (up|down)$/))){if(r[1]==='down')disabled.push(p);}
    else if((r=rest.match(/^link speed (\S+)$/))){if(r[1]!=='auto'){const v=SPEEDS[r[1].toUpperCase()];if(!v)return {ok:false,err:`Error: invalid speed ${r[1]}`};c.speed=v;}}
    else if((r=rest.match(/^link mtu (\d+)$/))){const v=+r[1];if(v<552||v>9216)return {ok:false,err:`Error: mtu ${v} out of range (552-9216)`};c.mtu=v;}
    else if((r=rest.match(/^link fec (rs|baser|off|auto)$/))){if(r[1]!=='auto')c.fec=r[1]==='rs'?'rs':r[1]==='baser'?'fc':'off';}
    else if((r=rest.match(/^link breakout /))){}
    else if((r=rest.match(/^description (.+)$/)))c.description=r[1].replace(/^"|"$/g,'');
    else if((r=rest.match(/^bridge domain br_default( access (\d+)| vlan (\S+)| untagged (\d+|none))?$/))){if(r[2])access[p]=+r[2];else if(r[3])trunk[p]=expandVlans(r[3]);else if(r[4]&&r[4]!=='none')untag[p]=+r[4];else trunk[p]??=[];}
    else if((r=rest.match(/^lldp (state|dcbx-pfc-tlv|dcbx-ets-config-tlv) (on|off|enabled|disabled)$/))){if(r[1]==='state'&&/off|disabled/.test(r[2]))c.lldp={tx:false,rx:false};}
    else if((r=rest.match(/^router ospf area (\S+)$/))){const area=isIp(r[1])?ip2n(r[1]):+r[1];n.ospf??={pid:1,networks:[]};(c as {ospfArea?:{pid:number;area:number}}).ospfArea={pid:1,area};}
    else if((r=rest.match(/^(qos|ptp|evpn|router ospf|router pbr) /))){}
    else return {ok:false,err:`Error: unsupported or invalid attribute: interface ${nm} ${rest}`};}}
  else if((m=l.match(/^bridge domain br_default vlan (\S+)$/)))for(const v of expandVlans(m[1]))brVlans.add(v);
  else if((m=l.match(/^bridge domain br_default (untagged|stp|type|vlan-vni-offset) /))){}
  else if((m=l.match(/^router ospf (enable on|router-id (\S+))$/))){n.ospf??={pid:1,networks:[]};if(m[2])n.ospf.routerId=m[2];}
  else if((m=l.match(/^router bgp autonomous-system (\d+)$/)))bgp.asn=+m[1];
  else if((m=l.match(/^router bgp router-id (\S+)$/)))bgp.rid=m[1];
  else if(/^router bgp (enable on|graceful-restart .*)$/.test(l)){}
  else if((m=l.match(/^vrf default router bgp (autonomous-system (\d+)|router-id (\S+))$/))){if(m[2])bgp.asn=+m[2];if(m[3])bgp.rid=m[3];}
  else if((m=l.match(/^vrf default router bgp neighbor (\S+) remote-as (\d+|external|internal)$/))){if(!isIp(m[1])&&!/^swp/.test(m[1]))return {ok:false,err:`Error: invalid neighbor ${m[1]}`};bgp.nb.push({ip:m[1],ra:m[2]});}
  else if((m=l.match(/^vrf default router bgp address-family ipv4-unicast network (\S+)$/))){const c=parseCidr(m[1]);if(!c)return {ok:false,err:`Error: invalid prefix ${m[1]}`};bgp.nets.push({prefix:netOf(c.ip,c.mask),mask:c.mask});}
  else if(/^vrf default router bgp (address-family .*|neighbor \S+ (type .*|description .*|bfd .*|timers .*)|path-selection .*|enable on)$/.test(l)){}
  else if((m=l.match(/^vrf mgmt router static 0\.0\.0\.0\/0 via (\S+)$/))){if(!isIp(m[1]))return {ok:false,err:`Error: invalid gateway ${m[1]}`};const mg=((n.ifaces??={}) as Record<string,{ip?:string;mask?:string;gateway?:string;routed?:boolean}>).Mgmt0??={};mg.gateway=m[1];} /* eth0 default route lives in the mgmt VRF */
  else if((m=l.match(/^vrf default router static (\S+) via (\S+)$/))){const c=parseCidr(m[1]);if(!c||!isIp(m[2]))return {ok:false,err:`Error: invalid static route ${m[1]} via ${m[2]}`};n.routes!.push({prefix:netOf(c.ip,c.mask),mask:c.mask,nextHop:m[2]});}
  else if((m=l.match(/^qos roce (enable (on|off)|mode (lossless|lossy))$/))){n.roce??={...DEFAULT_ROCE,pfcPrio:[...DEFAULT_ROCE.pfcPrio],ecn:{...DEFAULT_ROCE.ecn}};if(m[2])n.roce.enable=m[2]==='on';if(m[3])n.roce.mode=m[3] as Roce['mode'];}
  else if((m=l.match(/^qos pfc default-global switch-priority ([\d,]+)$/))){n.roce??={...DEFAULT_ROCE,ecn:{...DEFAULT_ROCE.ecn}};n.roce.pfcPrio=m[1].split(',').map(Number);if(n.roce.pfcPrio.some(x=>x<0||x>7))return {ok:false,err:'Error: switch-priority must be 0-7'};}
  else if(/^qos pfc default-global (tx|rx|cable-length|port-buffer) /.test(l)){}
  else if((m=l.match(/^qos congestion-control default-global traffic-class (\d) (min-threshold (\d+)KB|max-threshold (\d+)KB|probability (\d+)|ecn (enable|disable)|red (enable|disable))$/))){n.roce??={...DEFAULT_ROCE,ecn:{...DEFAULT_ROCE.ecn}};n.roce.ecn.tc=+m[1];if(m[3])n.roce.ecn.minKB=+m[3];if(m[4])n.roce.ecn.maxKB=+m[4];if(m[5])n.roce.ecn.prob=+m[5];}
  else if((m=l.match(/^qos mapping default-global trust (l3|l2)$/))){n.roce??={...DEFAULT_ROCE,ecn:{...DEFAULT_ROCE.ecn}};n.roce.trust=m[1]==='l3'?'dscp':'pcp';}
  else if((m=l.match(/^service ntp (?:mgmt|default) server (\S+)$/)))sv.ntp={...sv.ntp,servers:[...new Set([...(sv.ntp?.servers??[]),m[1]])]};
  else if((m=l.match(/^service syslog (?:mgmt|default) server (\S+)$/)))sv.syslog={...sv.syslog,hosts:[...new Set([...(sv.syslog?.hosts??[]),m[1]])]};
  else if((m=l.match(/^service snmp-server readonly-community (\S+) access any$/)))sv.snmp={...sv.snmp,communities:[...(sv.snmp?.communities??[]).filter(x=>x.name!==m![1]),{name:m[1],mode:'ro'}]};
  else if(/^service snmp-server (enable on|listening-address .*)$/.test(l)){}
  else if((m=l.match(/^system aaa user (\S+) (password (\S+)|role (system-admin|nvue-admin|nvue-monitor))$/))){const u=(n.users??=[]).find(x=>x.name===m![1])??(n.users.push({name:m[1],privilege:15}),n.users[n.users.length-1]);if(m[3])u.secret=m[3];if(m[4])u.privilege=m[4]==='nvue-monitor'?1:15;}
  else if(/^service (lldp|dns|dhcp-relay|ptp|ssh)\b|^system (timezone|message|global|config) |^vrf \S+ (table|evpn|loopback)|^evpn\b|^acl \S+ /.test(l)){if(/^service ssh/.test(l))sv.ssh={enabled:true,version:2};}
  else return {ok:false,err:`Error: unsupported or invalid configuration: nv set ${l}`};
 }
 for(const [p,v] of Object.entries(access)){if(brVlans.size&&!brVlans.has(v))return {ok:false,err:`Error: access vlan ${v} on ${cliName(d,p)} is not in bridge domain br_default`};pp[p]={mode:'access',vlan:v};}
 for(const [p,vs] of Object.entries(trunk)){const al=(vs.length?vs:[...brVlans]).sort((a,b)=>a-b);pp[p]={mode:'trunk',allowed:untag[p]!==undefined?[...new Set([untag[p],...al])].sort((a,b)=>a-b):al};if(untag[p]&&untag[p]!==1)(n.ifaces![p]??={}).nativeVlan=untag[p];}
 for(const v of brVlans)n.vlans![String(v)]??=oldVlans[String(v)]??`vlan${v}`;
 if(bgp.nb.length||bgp.asn){if(!bgp.asn)return {ok:false,err:'Error: router bgp autonomous-system must be set before neighbors'};
  const nbs=bgp.nb.map(x=>({ip:x.ip,remoteAs:/^\d+$/.test(x.ra)?+x.ra:x.ra==='internal'?bgp.asn!:0})).filter(x=>isIp(x.ip));
  n.bgp={asn:bgp.asn,...(bgp.rid?{routerId:bgp.rid}:{}),neighbors:nbs.map(x=>x.remoteAs?x:{...x,remoteAs:bgp.asn!+1}),networks:bgp.nets};
  (n as NvX&{bgpExternal?:string[]}).bgpExternal=bgp.nb.filter(x=>x.ra==='external').map(x=>x.ip);}
 if(!Object.keys(n.breakout!).length)delete n.breakout;
 n.saved=false;
 return {ok:true,net:n,name,pp,disabled};
}
const expandVlans=(s:string)=>s.split(',').flatMap(x=>{const [a,z]=x.split('-').map(Number);return Array.from({length:(z??a)-a+1},(_,i)=>a+i);});
export const nvueRunning=(d:Device)=>applied(d).map(l=>`nv set ${l}`).join('\n');

export function runNvue(b:Board,d:Device,session:CliSession,raw:string,rt?:NetRuntime):CliResult{
 const line=raw.trim().replace(/\s+/g,' ');const pend=session.candidate??[...applied(d)];
 const s:CliSession={...session,candidate:pend,history:line?[...(session.history??[]),line].slice(-50):session.history};
 const out=(output:string,board=b,next:Partial<CliSession>={},extra:Partial<CliResult>={}):CliResult=>({board,session:{...s,...next},output,...extra});let m0:RegExpMatchArray|null;
 {const fw=nvueFw(b,d,s as never,raw.trim().replace(/\s+/g,' '),rt);if(fw)return fw;}
 if(!line)return out('');const n=extOf(d) as NvX;let m:RegExpMatchArray|null;
 if((m=line.match(/^nv set (.+)$/))){const st=m[1];
  // a later value for the same single-valued leaf replaces the earlier one
  const leaf=st.replace(/ (\S+)$/,'');const single=/(hostname|link (state|speed|mtu|fec|breakout)|router ospf area|autonomous-system|router-id|roce (mode|enable)|switch-priority|access|untagged|description|min-threshold|max-threshold|probability|trust)$/.test(leaf);
  return out('',b,{candidate:[...pend.filter(x=>x!==st&&!(single&&x.replace(/ (\S+)$/,'')===leaf)),st]});}
 if((m=line.match(/^nv unset (.+)$/))){const pfx=m[1];const next=pfx==='router ospf'?pend.filter(x=>!(/^router ospf\b/.test(x)||/^interface \S+ router ospf\b/.test(x))):pend.filter(x=>!(x===pfx||x.startsWith(pfx+' ')));const idem=/^(interface|router|vrf|bridge|qos|service|system)\b/.test(pfx);return out(next.length===pend.length&&!idem?`Error: ${pfx} is not set`:'',b,{candidate:next});}
 if(/^nv config apply( -y| --assume-yes)?$/.test(line)){const r=compileNvue(d,pend);if(!r.ok)return out(`Invalid config [rev_id: changeset/cumulus/${(s.history??[]).length}]\n  ${r.err}`);
  const warn=pend.some(x=>/link breakout/.test(x))&&!applied(d).some(x=>/link breakout/.test(x))?'Warning: The following files have been changed since the last save, and they WILL be overwritten.\n  - /etc/cumulus/ports.conf (breakout: switchd will restart)\n':'';
  // `remote-as external|internal`: learn the peer's AS from the device that owns the neighbor address (BGP OPEN)
  if(r.net.bgp){const ext=new Set((r.net as NvX&{bgpExternal?:string[]}).bgpExternal??[]);for(const nb of r.net.bgp.neighbors)if(ext.has(nb.ip)){const peer=b.devices.find(x=>x.id!==d.id&&(Object.values(x.net?.ifaces??{}).some(c=>c.ip===nb.ip)||Object.values(x.net?.loopbacks??{}).some(l=>l.ip===nb.ip)));if(peer?.net?.bgp?.asn)nb.remoteAs=peer.net.bgp.asn;}}
  (r.net as NvX&{nvueSig?:string}).nvueSig=nvueStateSig({...d,net:r.net,name:r.name,portProfiles:r.pp,disabled:r.disabled});
  return out(`${warn}applied [rev_id: ${(applied(d).length+pend.length)%97+1}]`,patchDevice(b,d.id,{net:r.net,name:r.name,portProfiles:r.pp,disabled:r.disabled}),{candidate:undefined});}
 if(line==='nv config detach')return out('',b,{candidate:undefined});
 if(line==='nv config save'){const nn={...cloneNet(d),saved:true,startup:nvueRunning(d)};return out('saved [rev_id: applied]',patchDevice(b,d.id,{net:nn}));}
 if(line==='nv config diff'){const diff=configDiff(applied(d).map(l=>`nv set ${l}`).join('\n'),pend.map(l=>`nv set ${l}`).join('\n')).filter(x=>x.op!==' ').map(x=>`${x.op} ${x.line}`).join('\n');return out(diff||'(no pending configuration changes)');}
 if(line==='nv config show -o commands'||line==='nv config show')return out(line.endsWith('commands')?nvueRunning(d):['- set:',`    system:\n      hostname: ${hostLabel(d)}`,...applied(d).map(l=>`    # ${l}`)].join('\n'));
 if(line==='nv config history')return out(`- rev_id: ${applied(d).length%97+1}\n  user: cumulus\n  message: CLI apply`);
 if(line==='nv show service dns')return out(['applied  ','-------  ',...(extOf(d).nameServers??[]).map(x=>`server  ${x}`),...((extOf(d).nameServers??[]).length?[]:['No Data'])].join('\n'));
 if(line==='nv show system'||line==='nv show system version')return out(['            operational','----------  ---------------------------------------',`hostname    ${hostLabel(d)}`,`build       Cumulus Linux ${runningImage(d)?.version??'5.12.0'}`,'uptime      '+uptimeOf(d).text,'timezone    Etc/UTC',`product-name ${String(d.modelKey??'SN5600').toUpperCase()}`].join('\n'));
 if(line==='nv show system cpu')return out(['            operational','----------  ----------------------------','model       x86_64 Intel Xeon D-1734NT','cores       8','utilization 3.4%'].join('\n'));
 if(line==='nv show system memory')return out(['          operational','--------  -----------','total     32 GB','used      4.6 GB (14.4%)','free      27.4 GB'].join('\n'));
 if(line==='nv show system reboot'||line==='nv show system date-time')return out(line.endsWith('reboot')?`reason: PowerOn (cold boot)\ntime:   ${new Date(Date.now()-86400000).toISOString()}`:`local-time: ${new Date().toISOString()}\ntimezone:   Etc/UTC\nntp-sync:   yes`);
 if(line==='nv show system aaa user'){const us=n.users??[];return out(['User     Role          Summary','-------  ------------  -------','cumulus  system-admin  enabled',...us.map(u=>`${u.name.padEnd(7)}  ${((u.privilege??15)===15?'system-admin':'nvue-monitor').padEnd(12)}  enabled`)].join('\n'));}
 if(line==='nv show platform transceiver')return out(orderedPorts(d).slice(0,8).map(p=>nvueTransceiver(b,d,x=>cliName(d,x),p)).join('\n\n'));
 if(line==='nv show platform software'||line==='nv show system image')return out(`Installed Image               State\n----------------------------  -------\nCumulus-Linux-${runningImage(d)?.version??'5.12.0'}  active`);
 if(line==='nv show platform hardware'||line==='nv show platform asic')return out(`ASIC: NVIDIA Spectrum-4 (51.2 Tb/s, 64x 800G OSFP)\nPart: 920-9N42F-00RI-7C0   Serial: MT${serialOf(d,'').slice(0,10)}`);
 if(line==='nv show bridge domain'||line==='nv show bridge domain br_default'||line==='nv show bridge domain br_default vlan'){const vs=[...new Set(['1',...Object.keys(n.vlans??{})])].sort((a,z)=>+a-+z);return out(['VLAN  Summary','----  --------------------',...vs.map(v=>`${v.padEnd(4)}  ${n.vlans?.[v]??`vlan${v}`}`)].join('\n'));}
 if(line==='nv show bridge domain br_default stp')return out('mode: rstp\npriority: 32768\nstate: enabled');
 if(line==='nv show vrf')return out(['Name     Table  Summary','-------  -----  --------------------','default  254    IPv4/IPv6 Default VRF','mgmt     1001   Out-of-Band Management VRF'].join('\n'));
 if(line==='nv show vrf default router nexthop'){const rs=(rt?rt.routes(b,d.id):[]).filter(r=>r.nextHop&&r.nextHop!=='0.0.0.0');return out(['NHGId  Via             Interface  Active','-----  --------------  ---------  ------',...rs.map((r,i)=>`${String(10+i).padEnd(5)}  ${r.nextHop!.padEnd(14)}  ${(r.iface?cliName(d,resolveIf(d,r.iface)??r.iface):'-').padEnd(9)}  yes`)].join('\n'));}
 if(line==='nv show router ospf'||line==='nv show vrf default router ospf neighbor'){const nb=rt?rt.ospfNeighbors(b,d.id):[];return out(n.ospf?[`enable: on   router-id: ${n.ospf.routerId??'auto'}`,'Neighbor ID      State      Address          Interface',...nb.map(x=>`${x.routerId.padEnd(15)}  ${`${x.state}/${x.role}`.padEnd(9)}  ${x.neighbor.padEnd(15)}  ${cliName(d,resolveIf(d,x.iface)??x.iface)}`)].join('\n'):'OSPF is not configured.');}
 if(line==='nv show router isis'){const nb=rt?.isisNeighbors?.(b,d.id)??[];return out(n.isis?`IS-IS net ${n.isis.net??'-'} (${nb.length} adjacency)`:'IS-IS is not configured.');}
 if(line==='nv show router bfd'){const bs=rt?.bfdNeighbors?.(b,d.id)??[];return out(bs.length?bs.map(x=>`${x.neighborIp} (${cliName(d,resolveIf(d,x.iface)??x.iface)}): ${x.state}`).join('\n'):'No BFD peers.');}
 if(line==='nv show qos pfc'||line==='nv show qos congestion-control'){const r=n.roce??DEFAULT_ROCE;return out(`pfc-priority: ${r.pfcPrio.join(',')}\necn-tc:       ${r.ecn.tc} (min ${r.ecn.minKB}KB, max ${r.ecn.maxKB}KB, prob ${r.ecn.prob}%)`);}
 if(line==='nv show evpn')return out('enable: off (configure `nv set evpn enable on` for VXLAN BGP EVPN)');
 if(line==='nv show lldp'){const cbs=b.cables.filter(c=>c.a.device===d.id||c.b.device===d.id);return out(['Interface  Neighbor          Remote Port',...cbs.flatMap(c=>{const me=c.a.device===d.id?c.a:c.b,pe=c.a.device===d.id?c.b:c.a,pd=b.devices.find(x=>x.id===pe.device);return pd&&portStat(b,d,me.port).state==='up'?[`${cliName(d,me.port).padEnd(9)}  ${hostLabel(pd).padEnd(16)}  ${cliName(pd,pe.port)}`]:[];})].join('\n'));}
 if(line==='nv show service ntp')return out(['Server           State','---------------  ------------',...(n.services?.ntp?.servers??['pool.ntp.org']).map(x=>`${x.padEnd(15)}  synchronized`)].join('\n'));
 if(line==='nv show service ssh')return out(`state: ${n.services?.ssh?.enabled===false?'disabled':'enabled'} (port 22, vrf mgmt/default)`);
 if(line==='nv show service syslog')return out((n.services?.syslog?.hosts??[]).map(x=>`server ${x}:514`).join('\n')||'No remote syslog servers.');
 if(line==='nv show service snmp-server')return out((n.services?.snmp?.communities??[]).map(c=>`community ${c.name} (${c.mode})`).join('\n')||'SNMP disabled.');
 if(line==='nv show acl'){const as=Object.keys(n.acls??{});return out(as.length?as.map(a=>`ACL ${a} (${n.acls![a].rules.length} rules)`).join('\n'):'No ACLs configured.');}
 if(line==='nv show mlag'){const ml=(n as NvX&{mlag?:{peer?:string;domain?:string;mac?:string}}).mlag;return out(ml?['            operational','----------  -----------------------',`state       active`,`peer-ip     ${ml.peer??'169.254.1.2'}`,`sys-mac     ${ml.mac??'44:38:39:ff:00:01'}`].join('\n'):'MLAG is not configured.');}
 if(/^nv show bridge domain \S+ mac-table$/.test(line)){const rows=rt?rt.macTable(b,d.id):[];return out(['VLAN  MAC Address        Interface  Type','----  -----------------  ---------  -------',...(rows.length?rows.map(r=>`${String(r.vlan).padEnd(4)}  ${r.mac.padEnd(17)}  ${cliName(d,r.port).padEnd(9)}  dynamic`):['(no dynamic MAC entries learned yet)'])].join('\n'));}
 if(line==='nv show platform')return out([`                operational`,'--------------  -----------------------',`system-mac      ${portStat(b,d,ports(d)[0]).mac}`,`manufacturer    NVIDIA`,`product-name    ${String(d.modelKey??'sn5600').toUpperCase()}`,`serial-number   MT${serialOf(d,'').slice(0,10)}`,`asic-model      Spectrum-4`,`cpu             x86_64 Intel Xeon D-1734NT`,`memory          32 GB`].join('\n'));
 if((m=line.match(/^nv show platform environment (fan|temperature|psu)$/))){const e=envOf(b,d);return out(m[1]==='fan'?['Name    Fan State  Current Speed (RPM)  Direction',...e.fans.map(f=>`FAN${f.slot}/1  ${f.state==='ok'?'ok':'failed'}       ${f.rpm}                 ${f.airflow==='front-to-back'?'P2C':'C2P'}`)].join('\n'):m[1]==='psu'?['Name  State  Power (W)  Capacity (W)',...e.psus.map(p=>`PSU${p.slot}  ${p.state}     ${p.outW}        ${p.capW}`)].join('\n'):['Name     Current Temp (C)  Max (C)  State',...e.temps.map(t=>`${t.name.padEnd(8)} ${String(t.value).padEnd(17)} ${String(t.crit).padEnd(8)} ${t.state}`)].join('\n'));}
 if((m0=line.match(/^nv show vrf (\S+) router rib (ipv4|ipv6) route(?: (\S+))?$/))){/* NVUE routing table (FRR RIB) */if(m0[1]!=='default'&&m0[1]!=='mgmt')return out(`Error: The requested item does not exist.`);if(m0[2]==='ipv6'){const r6=(rt as {routes6?:(b:Board,id:string)=>{code:string;prefix:string;len:number;nextHop?:string;iface:string;ad:number}[]}|undefined)?.routes6?.(b,d.id)??[];return out(['Route                       Protocol   Distance  ResolvedViaIntf',...r6.filter(r=>r.code!=='L').map(r=>`${`${r.prefix}/${r.len}`.padEnd(28)}${(r.code==='C'?'connected':'static').padEnd(11)}${String(r.ad).padEnd(10)}${cliName(d,resolveIf(d,r.iface)??r.iface)}`)].join('\n'));}
  const rs=m0[1]==='mgmt'?(()=>{const mg=(n.ifaces as Record<string,{ip?:string;mask?:string;gateway?:string}>|undefined)?.Mgmt0??(n as {mgmt?:{ip?:string;mask?:string;gateway?:string}}).mgmt;const L:{code:string;prefix:string;mask:string;nextHop?:string;iface?:string;ad:number}[]=[];if(mg?.ip&&mg.mask){const nb=mg.ip.split('.').map(Number),mb=mg.mask.split('.').map(Number);L.push({code:'C',prefix:nb.map((x,i)=>x&mb[i]).join('.'),mask:mg.mask,iface:'Mgmt0',ad:0});if(mg.gateway)L.push({code:'S*',prefix:'0.0.0.0',mask:'0.0.0.0',nextHop:mg.gateway,iface:'Mgmt0',ad:1});}return L;})():(rt?rt.routes(b,d.id):[]).filter(r=>r.code!=='L');
  const proto=(c:string)=>c.startsWith('C')?'connected':c.startsWith('S')?'static':c.startsWith('O')?'ospf':c.startsWith('B')?'bgp':c.startsWith('R')?'rip':c.startsWith('D')?'eigrp':'kernel';const pf=(r:{prefix:string;mask:string})=>`${r.prefix}/${mask2len(r.mask)}`;
  if(m0[3]){const r=rs.find(x=>pf(x)===m0![3]);if(!r)return out('Error: The requested item does not exist.');return out(['route-entry','==========','    Protocol    Distance  Uptime                NHGId  Metric  Flags','    ----------  --------  --------------------  -----  ------  -----',`    ${proto(r.code).padEnd(12)}${String(r.ad).padEnd(10)}${new Date(Date.now()-3.6e6).toISOString().slice(0,19)}Z  ${String(10+rs.indexOf(r)).padEnd(7)}0       *Si`,'','    Nexthop','    ======','    via '+(r.nextHop&&r.nextHop!=='0.0.0.0'?`${r.nextHop}, `:'directly connected, ')+(r.iface?cliName(d,r.iface):'')].join('\n'));}
  return out(['Flags - * - selected, q - queued, o - offloaded, i - installed, S - fib-selected, x - failed','','Route                Protocol   Distance  ResolvedVia     ResolvedViaIntf  Weight  Flags','-------------------  ---------  --------  --------------  ---------------  ------  -----',...rs.map(r=>`${pf(r).padEnd(21)}${proto(r.code).padEnd(11)}${String(r.ad).padEnd(10)}${(r.nextHop&&r.nextHop!=='0.0.0.0'?r.nextHop:'').padEnd(16)}${(r.iface?cliName(d,r.iface):'').padEnd(17)}${r.nextHop&&r.nextHop!=='0.0.0.0'?'1':''.padEnd(1)}       *Sio`)].join('\n'));}
 if(line==='nv show interface'){const rows=[...lanePorts(d).filter(p=>!/^(Sk|Mg|Con)/.test(p)).map(p=>{const st=portStat(b,d,p);const c=n.ifaces?.[p] as (IfExt&{ip?:string;mask?:string})|undefined;const far=b.cables.find(x=>(x.a.device===d.id&&x.a.port===p)||(x.b.device===d.id&&x.b.port===p));const fe=far?(far.a.device===d.id?far.b:far.a):undefined;const fd=fe?b.devices.find(x=>x.id===fe.device):undefined;
   return `${cliName(d,p).padEnd(10)} ${(st.state==='up'?'up':'down').padEnd(5)} ${(st.state==='up'?'up':'down').padEnd(5)} ${String(c?.mtu??9216).padEnd(5)} ${(st.state==='up'?(st.speed>=1000?st.speed/1000+'G':st.speed+'M'):'').padEnd(5)} ${(fd?hostLabel(fd):'').padEnd(16)} ${(fd&&fe?cliName(fd,fe.port):'').padEnd(12)} swp   ${c?.ip?`IP Address: ${c.ip}/${mask2len(c.mask!)}`:''}`;}),
   ...Object.entries(n.loopbacks??{}).filter(([,l])=>l.ip).map(([,l])=>`lo         up    up    65536       ${''.padEnd(16)} ${''.padEnd(12)} loopback IP Address: ${l.ip}/${mask2len(l.mask)}`)];
  return out(['Interface  Admin Oper  MTU   Speed Remote Host      Remote Port  Type  Summary','---------  ----- ----- ----- ----- ---------------- -----------  ----  ---------------------------',...rows].join('\n'));}
 if((m=line.match(/^nv show interface (\S+)( link| transceiver)?$/))){const p=slotOf(d,m[1]);if(!p)return out(`Error: The requested item does not exist: interface ${m[1]}`);if(m[2]===' transceiver')return out(nvueTransceiver(b,d,x=>cliName(d,x),p));
  const st=portStat(b,d,p);const c=n.ifaces?.[p] as (IfExt&{ip?:string;mask?:string;speed?:string})|undefined;
  return out(['                    operational        applied',`------------------  -----------------  ----------------`,`link`,`  state             ${st.state==='up'?'up':'down'}                 ${d.disabled.includes(p)?'down':'up'}`,`  speed             ${st.state==='up'?(st.speed/1000)+'G':''}${''.padEnd(17-String(st.speed/1000).length)}  ${c?.speed?Number(c.speed)/1000+'G':'auto'}`,`  mtu               ${c?.mtu??9216}               ${c?.mtu??9216}`,`  fec               ${c?.fec==='rs'?'rs':c?.fec==='fc'?'baser':c?.fec??'auto'}                 ${c?.fec??'auto'}`,`  mac               ${st.mac}`,...(c?.ip?[`ip`,`  address`,`    ${c.ip}/${mask2len(c.mask!)}`]:[])].join('\n'));}
 if(/^nv show (vrf default )?router bgp( neighbor)?$/.test(line)){const bg=n.bgp;if(!bg)return out('Error: BGP is not configured');const rows=bgpNeighbors(b,d.id);
  return out([`AS: ${bg.asn}  router-id: ${bg.routerId??'auto'}`,'','Neighbor        AS      State        Uptime   PfxRcvd  PfxSent',...rows.map(r=>`${r.peer.padEnd(15)} ${String(r.remoteAs).padEnd(7)} ${r.state.padEnd(12)} ${String(r.upDownS).padEnd(8)} ${String(r.pfxRcd).padEnd(8)} ${r.pfxSent}`)].join('\n'));}
 if(line==='nv show qos roce'){const r=n.roce;if(!r)return out(['                    operational','------------------  -----------','enable              off','mode                lossy','','RoCE is not configured: nv set qos roce mode lossless'].join('\n'));
  return out(['                    operational  applied','------------------  -----------  -------',`enable              ${r.enable?'on':'off'}           ${r.enable?'on':'off'}`,`mode                ${r.mode}     ${r.mode}`,`pfc`,`  pfc-priority      ${r.pfcPrio.join(',')}            ${r.pfcPrio.join(',')}`,`  rx-enabled        ${r.mode==='lossless'?'enabled':'disabled'}`,`  tx-enabled        ${r.mode==='lossless'?'enabled':'disabled'}`,`congestion-control`,`  congestion-mode   ECN`,`  enabled-tc        ${r.ecn.tc}`,`  min-threshold     ${r.ecn.minKB} KB`,`  max-threshold     ${r.ecn.maxKB} KB`,`  probability       ${r.ecn.prob}`,`trust`,`  trust-mode        ${r.trust==='dscp'?'pcp,dscp':'pcp'}`,'',
   'RoCE PCP/DSCP->SP mapping configurations','===========================================','     pcp  dscp                     switch-prio','  -  ---  -----------------------  -----------',`  0  ${r.pfcPrio[0]}    ${r.pfcPrio[0]*8},${r.pfcPrio[0]*8+1},${r.pfcPrio[0]*8+2},${r.pfcPrio[0]*8+3},${r.pfcPrio[0]*8+4},${r.pfcPrio[0]*8+5},${r.pfcPrio[0]*8+6},${r.pfcPrio[0]*8+7}  ${r.pfcPrio[0]}`,`  1  6    48,49,50,51,52,53,54,55  6`,'','RoCE SP->TC mapping and ETS configurations','==========================================','     switch-prio  traffic-class  scheduler-weight','  -  -----------  -------------  ----------------',`  0  0            0              DWRR-50%`,`  1  ${r.pfcPrio[0]}            ${r.ecn.tc}              DWRR-50%`,`  2  6            6              strict-priority`].join('\n'));}
 if(/^(sudo )?vtysh -c ["']show (ip )?bgp summary["']$/.test(line)){const rows=bgpNeighbors(b,d.id);const bg=n.bgp;return out([`IPv4 Unicast Summary (VRF default):`,`BGP router identifier ${bg?.routerId??'0.0.0.0'}, local AS number ${bg?.asn??0} vrf-id 0`,'','Neighbor        V         AS   MsgRcvd   MsgSent   TblVer  InQ OutQ  Up/Down State/PfxRcd   PfxSnt',...rows.map(r=>`${r.peer.padEnd(15)} 4 ${String(r.remoteAs).padStart(10)}       120       118        0    0    0 00:${String(Math.floor(r.upDownS/60)%60).padStart(2,'0')}:${String(r.upDownS%60).padStart(2,'0')} ${(r.state==='Established'?String(r.pfxRcd):r.state).padStart(12)} ${String(r.pfxSent).padStart(8)}`)].join('\n'));}
 if(/^(ip a|ip addr|ip addr show)$/.test(line))return out([`1: lo: <LOOPBACK,UP,LOWER_UP> mtu 65536`,...Object.values(n.loopbacks??{}).filter(l=>l.ip).map(l=>`    inet ${l.ip}/${mask2len(l.mask)} scope global lo`),...orderedPorts(d).map((p,i)=>{const st=portStat(b,d,p);const c=n.ifaces?.[p] as (IfExt&{ip?:string;mask?:string})|undefined;return `${i+2}: ${cliName(d,p)}: <BROADCAST,MULTICAST${st.state==='up'?',UP,LOWER_UP':''}> mtu ${c?.mtu??9216} state ${st.state==='up'?'UP':'DOWN'}${c?.ip?`\n    inet ${c.ip}/${mask2len(c.mask!)} scope global ${cliName(d,p)}`:''}`;})].join('\n'));
 if(/^ip route( show)?$/.test(line)){const rs=rt?rt.routes(b,d.id):[];return out(rs.filter(r=>r.code!=='L').map(r=>r.code==='C'?`${r.prefix}/${mask2len(r.mask)} dev ${r.iface?cliName(d,resolveIf(d,r.iface)??r.iface):''} proto kernel scope link`:`${r.prefix==='0.0.0.0'?'default':`${r.prefix}/${mask2len(r.mask)}`} ${r.code==='B'?'proto bgp metric 20':'proto static'} via ${r.nextHop}`).join('\n'));}
 if((m=line.match(/^ping(?: -c ?(\d+))? (\S+)$/))){if(!rt)return out('ping: network engine not loaded');if(!/^[\d.:a-f]+$/i.test(m[2])&&!rt.resolve(b,m[2]))return out(`ping: ${m[2]}: Temporary failure in name resolution`);const c=+(m[1]??4);const r=rt.ping(b,d.id,m[2],{count:c});return out(r.output.join('\n'),b,{},{events:r.events});}
 if((m=line.match(/^traceroute (\S+)$/))){if(!rt)return out('traceroute: network engine not loaded');const r=rt.traceroute(b,d.id,m[1]);return out([`traceroute to ${m[1]} (${m[1]}), 30 hops max, 60 byte packets`,...hopsFrom(r.output,r.events,r).map((h,i)=>` ${i+1}  ${h?`${h} (${h})  0.${300+i*80} ms`:'* * *'}`)].join('\n'),b,{},{events:r.events});}
 if(/^(net show|net add)/.test(line))return out('NCLU (net) was removed in Cumulus Linux 5.x — use NVUE: nv show / nv set / nv config apply');
 if(line==='hostname')return out(hostLabel(d).toLowerCase());
 if(/^(exit|logout)$/.test(line))return out('logout');
 if(line==='nv'||line==='nv --help'||line==='help')return out(['Usage:','  nv [options] <command> [<args>...]','','Commands:','  set      Set a configuration value (pending revision)','  unset    Remove a configuration value','  show     Show operational and applied state','  config   apply | diff | detach | save | show | history','','Examples:','  nv set interface swp1 ip address 10.0.0.1/31','  nv set vrf default router bgp neighbor 10.0.0.0 remote-as external','  nv set qos roce mode lossless','  nv config apply'].join('\n'));
 if(/^nv show /.test(line))return out(`Error: The requested item does not exist: ${line.slice(8)}`);
 if(/^nv /.test(line))return out(`Error: Invalid command: ${line}\nRun 'nv --help' for usage.`);
 return out(`-bash: ${line.split(' ')[0]}: command not found`);
}
