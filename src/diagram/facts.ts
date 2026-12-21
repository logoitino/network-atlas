/* Logical diagram facts (v39): everything a Cisco-style logical network diagram prints, derived from the board and the
   engine's topology context — tiers for layout, icons, per-link port names / routed subnet / link type (access, trunk with
   VLANs, routed, port-channel member, serial, wireless), and per-device annotations (SVIs, access VLANs, NAT, HSRP/VRRP
   with the active router, DHCP pools / relay, OSPF areas, BGP AS, EIGRP / RIP, STP root per VLAN, HA role, ISP, host
   gateway). Pure: no board mutation; cached per board revision through the engine's topology cache. */
import type {Board,Device} from '../board.ts';
import {portDisplayName} from '../portNames.ts';
import {portProfile} from '../switching.ts';
import {isSerialCable} from '../cabling.ts';
import {fhrpProtoOf,buildCtx,hostAddressOf,isL2Port,nativeOf,voiceOf,haRoles,isHostDev,isRouterDev,vlanDatabase,vtpOf,stpStateOf,type Ctx,type L3If,type Link} from '../net/topology.ts';
import {v6Of,v6Configured} from '../net/ipv6.ts';
import {ports} from '../board.ts';
import {isPdu,isTerminalServer} from '../service.ts';
import {PATCH_SPEC} from '../panels.ts';
import {isInternetNode} from '../net/engine.ts';
import {maskLen,netOf,sameNet,isIp} from '../net/ip.ts';
import type {NetRuntime} from '../net/types.ts';

// ------------------------------------------------------------------ API
export type DiagramTier='internet'|'edge'|'firewall'|'core'|'distribution'|'access'|'wireless'|'server'|'endpoint'|'facility';
export type DiagramIcon='cloud'|'router'|'firewall'|'l3switch'|'switch'|'ap'|'server'|'pc'|'laptop'|'phone'|'camera'|'printer'|'host'|'patch'|'power'|'pdu'|'battery'|'manager'|'blank'|'shelf'|'splitter'|'optical'|'ont'|'console'|'storage';
/** An IPv4 interface address with its subnet and the host part relative to it (".1" on a /24, ".0.5" on a /16). */
export type Addr={ip:string;prefix:number;net:string;host:string};
/** One annotation, printed in the device's callout (red text in the reference style). */
export type DiagramRole={kind:'isp'|'nat'|'hsrp'|'vrrp'|'dhcp'|'dhcp-relay'|'ospf'|'bgp'|'eigrp'|'rip'|'stp-root'|'ha'|'vpn'|'lb'|'sdwan';label:string;detail?:string};
export type DiagramSvi={vlan:number;name?:string;addr:Addr;/** line protocol up (an SVI is up only while its VLAN exists and has an active port) */up:boolean;/** the VLAN is in the switch's VLAN database */vlanExists:boolean;/** short reason when down */why?:string;fhrp?:{proto:'hsrp'|'vrrp'|'varp';group:number;vip:string;active:boolean;priority:number}};
export type DiagramIface={name:string;portName:string;kind:'phys'|'sub'|'svi'|'loop'|'tun'|'nic'|'dialer';addr?:Addr;ipv6?:string[];vlan?:number;vrf?:string;up:boolean};
export type DiagramVlan={/** in the VLAN database (false: only referenced, e.g. by an SVI) */exists:boolean;vlan:number;name?:string;subnets:string[];svi?:string;access:string[];voice:string[];trunks:string[]};
export type DiagramHost={addr?:Addr;gateway?:string;dns?:string;mode:'static'|'dhcp'|'unset';leased:boolean;ipv6?:string[];vlan?:number;via?:{device:string;portName:string}};
export type DiagramDevice={id:string;name:string;tier:DiagramTier;icon:DiagramIcon;rank:number;depth?:number;site?:string;model?:string;
 roles:DiagramRole[];ifaces:DiagramIface[];svis:DiagramSvi[];loopbacks:Addr[];routerId?:string;vlans:DiagramVlan[];natPublic?:string[];host?:DiagramHost};
export type DiagramEnd={device:string;port:string;portName:string;addr?:Addr;ipv6?:string[];mode:'access'|'trunk'|'routed'|'host'|'wireless'|'stack';
 accessVlan?:number;voiceVlan?:number;allowed?:number[];inactive?:number[];native?:number;channel?:number};
export type DiagramLinkType='access'|'trunk'|'routed'|'serial'|'wireless'|'stack'|'tunnel';
export type DiagramLink={id:string;a:DiagramEnd;b:DiagramEnd;type:DiagramLinkType;media:'copper'|'fiber'|'dac'|'serial'|'wireless'|'stack'|'virtual';up:boolean;reason?:string;speedMbps:number;
 cableIds?:string[];subnet?:string;subnets?:string[];vlan?:number;vlans?:number[];native?:number;
 channel?:{key:string;id:number;peerId?:number;protocol:'LACP'|'PAgP'|'static';layer:'L2'|'L3'}};
/** Real installed cords with no one-to-one logical edge. Nothing here implies carrier, forwarding or an IP peer. */
export type DiagramPhysicalLink={cableId:string;kind:'patch'|'power'|'console'|'cable';a:Pick<DiagramEnd,'device'|'port'|'portName'>;b:Pick<DiagramEnd,'device'|'port'|'portName'>};
export type DiagramFacts={devices:DiagramDevice[];links:DiagramLink[];physicalLinks:DiagramPhysicalLink[];tiers:DiagramTier[];vlanSubnets:{vlan:number;name?:string;subnet:string;gateways:{device:string;ip:string;vip?:boolean}[]}[]};

const TIER_ORDER:DiagramTier[]=['internet','edge','firewall','core','distribution','access','wireless','server','endpoint','facility'];
const pfx=(ip:string,mask:string)=>`${netOf(ip,mask)}/${maskLen(mask)}`;
const ABBR:[RegExp,string][]=[[/^HundredGigE/,'Hu'],[/^FortyGigabitEthernet/,'Fo'],[/^TwentyFiveGigE/,'Twe'],[/^TenGigabitEthernet/,'Te'],[/^GigabitEthernet/,'Gi'],[/^FastEthernet/,'Fa'],[/^Ethernet(?=\d)/,'Eth'],[/^Serial(?=\d)/,'Se'],[/^Port-channel/,'Po'],[/^Loopback/,'Lo'],[/^Tunnel(?=\d)/,'Tu']];
/** the printed short name, abbreviated the way Cisco diagrams label port pills (Gi1/0/1, Te1/1/1, Se0/1/0, eth0) */
export const pill=(name:string)=>{let s=name;for(const [re,a] of ABBR)s=s.replace(re,a);return s;};
const PN=(d:Device,p:string)=>pill(portDisplayName(d,p));
export function addrOf(ip:string,mask:string):Addr{const len=maskLen(mask),net=netOf(ip,mask),a=ip.split('.'),n=net.split('.');let k=0;while(k<3&&a[k]===n[k]&&(k+1)*8<=len)k++;
 return {ip,prefix:len,net:`${net}/${len}`,host:len>=32?ip:'.'+a.slice(k).join('.')};}
const MEMO=new WeakMap<Ctx,DiagramFacts>();
const byVlan=(x:number,y:number)=>x-y;

// ------------------------------------------------------------------ implementation
export function diagramFacts(b:Board,rt?:NetRuntime):DiagramFacts{
 const c=buildCtx(b);const hit=MEMO.get(c);if(hit&&!rt)return hit;
 const shown=b.devices;const byId=new Map(shown.map(d=>[d.id,d] as const)),byCable=new Map(b.cables.map(x=>[x.id,x] as const));
 const nbrs=new Map<string,Set<string>>();for(const l of c.links){if(!byId.has(l.a.dev.id)||!byId.has(l.b.dev.id))continue;for(const [x,y] of [[l.a,l.b],[l.b,l.a]] as const){let s=nbrs.get(x.dev.id);if(!s)nbrs.set(x.dev.id,s=new Set());s.add(y.dev.id);}}
 const N=(id:string)=>[...(nbrs.get(id)??[])].map(x=>byId.get(x)!).filter(Boolean);
 const inet=new Set(shown.filter(d=>isInternetNode(c,d)).map(d=>d.id));
 /* a multilayer switch routes (ip routing / routed ports); an SVI alone on a Layer 2 switch is its management address */
 const l3sw=(d:Device)=>d.kind==='switch'&&(isRouterDev(d)||(c.ifs.get(d.id)??[]).some(i=>i.kind==='phys'&&i.ip&&!i.vrf));
 const access=new Set(shown.filter(d=>d.kind==='switch'&&N(d.id).some(n=>isHostDev(n)&&!inet.has(n.id)||n.kind==='ap')).map(d=>d.id));
 const tierOf=(d:Device):DiagramTier=>{
  if(inet.has(d.id))return 'internet';if(d.kind==='patch'||d.kind==='power')return 'facility';if(d.kind==='firewall')return 'firewall';if(d.kind==='router')return 'edge';
  if(d.kind==='ap')return 'wireless';if(d.kind==='server')return 'server';if(isHostDev(d))return 'endpoint';
  if(d.kind==='switch'){if(access.has(d.id))return 'access';return N(d.id).some(n=>access.has(n.id))?'distribution':'core';}
  return 'endpoint';};
 const iconOf=(d:Device,t:DiagramTier):DiagramIcon=>{
  const m=d.modelKey??d.reference??'';
  if(t==='internet')return 'cloud';
  if(isPdu(d))return 'pdu';
  if(d.kind==='power')return /bbu/.test(m)?'battery':'power';
  if(d.kind==='patch')return /^blank-/.test(m)?'blank':/^shelf-/.test(m)?'shelf':PATCH_SPEC[m]?.kind==='manager'?'manager':/^pon-splitter/.test(m)?'splitter':'patch';
  if(/^(ciena-rls|ciena-waveserver|polatis-)/.test(m))return 'optical';
  if(/^(nokia-g-010g-p|ciena-3803-mtl)$/.test(m))return 'ont';
  if(isTerminalServer(d))return 'console';
  if(d.kind==='server')return /^(unvr|bryce-canyon)/.test(m)?'storage':'server';
  if(d.kind==='switch')return l3sw(d)?'l3switch':'switch';
  if(d.kind==='router'||d.kind==='firewall'||d.kind==='ap'||d.kind==='phone')return d.kind;
  if(/^g5-(bullet|dome)$/.test(m))return 'camera';
  if(m==='precision-5680')return 'laptop';
  if(m==='optiplex-7010t')return 'pc';
  if(/\b(?:ip[ -]?)?cam(?:era)?(?:[\d _-]|$)/i.test(d.name))return 'camera';
  if(/\bprint(?:er)?(?:[\d _-]|$)/i.test(d.name))return 'printer';
  if(d.net?.wifi||/\blaptop\b/i.test(d.name))return 'laptop';
  return d.kind==='workstation'?'pc':'host';};
 const depth=new Map<string,number>();{const q=[...inet];for(const id of q)depth.set(id,0);while(q.length){const id=q.shift()!;for(const n of N(id))if(!depth.has(n.id)){depth.set(n.id,depth.get(id)!+1);q.push(n.id);}}}
 const ha=haRoles(b,(x,p)=>!!c.peer.get(x.id+'|'+p)?.link.up);
 let v6:ReturnType<typeof v6Of>|undefined;if(v6Configured(b)){try{v6=v6Of(c);}catch{v6=undefined;}}
 const v6On=(i:L3If)=>{const x=v6?.byKey.get(i.key);return x?x.addrs.filter(a=>a.scope!=='link-local'&&a.state==='PREFERRED').map(a=>`${a.addr}/${a.len}`):[];};
 const ifPort=(d:Device,i:L3If)=>i.port?PN(d,i.port):i.name;
 const vtp=vtpOf(c);
 // effective VLAN database of a switch: VTP-propagated where VTP runs, else its own (assignment auto-creates)
 const dbOf=(d:Device):Map<number,string>=>{const r=vtp.get(d.id);const m=new Map<number,string>();for(const [v,e] of vlanDatabase(d))m.set(v,e.name);if(r&&d.net?.vtp)for(const [k,nm] of Object.entries(r.vlans))m.set(Number(k),nm);return m;};
 // ---- per-device facts
 const vlanSub=new Map<string,{vlan:number;name?:string;subnet:string;gateways:{device:string;ip:string;vip?:boolean}[]}>();
 /* a VIP is listed once, owned by the active router */
 const addVlanSub=(vlan:number,subnet:string,dev:string,ip:string,vip=false,name?:string,active=false)=>{const k=vlan+'|'+subnet;const e=vlanSub.get(k)??{vlan,...(name?{name}:{}),subnet,gateways:[]};
  const ex=e.gateways.find(g=>g.ip===ip&&(vip||g.device===dev));if(!ex)e.gateways.push({device:dev,ip,...(vip?{vip:true}:{})});else if(vip&&active)ex.device=dev;vlanSub.set(k,e);};
 const devices:DiagramDevice[]=shown.map(d=>{const t=tierOf(d),ifs=c.ifs.get(d.id)??[],roles:DiagramRole[]=[],n=d.net;
  if(t==='internet')roles.push({kind:'isp',label:/isp/i.test(d.name)?'ISP':'Internet',detail:ifs.filter(i=>i.ip&&i.kind!=='loop').map(i=>`${i.name} ${i.ip}`).join(', ')});
  // interfaces (every addressed one)
  const ifaces:DiagramIface[]=ifs.filter(i=>(i.ip&&i.mask&&!i.vip)||v6On(i).length).map(i=>{const k=i.kind==='tun'?'tun':i.kind==='nic'?'nic':i.kind==='loop'?'loop':i.kind==='svi'?'svi':i.kind==='sub'?'sub':/^(Dialer|Virtual-Access)/i.test(i.name)?'dialer':'phys';const six=v6On(i);
   return {name:i.name,portName:i.kind==='phys'||i.kind==='nic'?ifPort(d,i):i.kind==='sub'&&i.port?`${PN(d,i.port)}.${i.vlan}`:pill(i.name),kind:k as DiagramIface['kind'],...(i.ip&&i.mask?{addr:addrOf(i.ip,i.mask)}:{}),...(six.length?{ipv6:six}:{}),...(i.vlan!==undefined?{vlan:i.vlan}:{}),...(i.vrf?{vrf:i.vrf}:{}),up:i.up};});
  // NAT
  const natIn=Object.entries(n?.ifaces??{}).filter(([,f])=>(f as {nat?:string}).nat==='inside').map(([p])=>PN(d,p)),natOutP=Object.entries(n?.ifaces??{}).filter(([,f])=>(f as {nat?:string}).nat==='outside').map(([p])=>p);
  for(const [v,sv] of Object.entries(n?.svis??{}))if((sv as {nat?:string}).nat==='inside')natIn.push(`Vlan${v}`);
  const pools=((n as {natPools?:{name:string;start:string;end:string}[]}|undefined)?.natPools)??[];
  const natPublic=[...new Set([...natOutP.map(p=>ifs.find(i=>i.port===p&&i.ip&&!i.vip)?.ip).filter((x):x is string=>!!x),...(n?.nat?.overload?[ifs.find(i=>[i.port,i.name].includes(n.nat!.overload!.iface)&&i.ip)?.ip].filter((x):x is string=>!!x):[]),
   ...pools.map(p=>p.start===p.end?p.start:`${p.start}–${p.end}`),...(n?.nat?.static??[]).map(x=>x.outside),...(n?.nat?.forwards??[]).map(f=>f.outside&&isIp(f.outside)?f.outside:undefined).filter((x):x is string=>!!x),...(n?.nat?.loadBalancers??[]).map(l=>l.vip)])];
  if(natIn.length||natOutP.length||n?.nat?.overload||n?.nat?.static?.length||n?.nat?.forwards?.length||pools.length)roles.push({kind:'nat',label:'NAT',detail:[natIn.length?`inside: ${natIn.join(', ')}`:'',natOutP.length?`outside: ${natOutP.map(p=>PN(d,p)).join(', ')}`:'',natPublic.length?`public: ${natPublic.join(', ')}`:''].filter(Boolean).join('; ')});
  if(n?.nat?.loadBalancers?.length)roles.push({kind:'lb',label:`VIP ${n.nat.loadBalancers.map(l=>l.vip).join(', ')}`,detail:n.nat.loadBalancers.map(l=>`${l.name}: ${l.vip}:${l.port} → ${l.servers.map(x=>x.ip).join(', ')} (${l.method})`).join('; ')});
  // FHRP: the router owning the virtual IP in the topology is active
  const fhrpOf=(cfg:unknown,ifName:string):DiagramSvi['fhrp']|undefined=>{const c0=cfg as {standby?:Record<string,{ip?:string;priority?:number;proto?:'hsrp'|'vrrp'}>;glbp?:Record<string,{ip?:string;priority?:number}>}|undefined;const sb={...(c0?.standby??{}),...Object.fromEntries(Object.entries(c0?.glbp??{}).map(([gk,gv])=>[`glbp${gk}`,{...gv,proto:'glbp' as const}]))};if(!Object.keys(sb).length)return;
   const [g,x]=Object.entries(sb).find(([,v])=>isIp(v.ip))??[];if(!g||!x)return;const active=ifs.some(i=>i.vip&&i.ip===x.ip&&i.name===ifName);const fp=fhrpProtoOf(d,x);return {proto:fp==='glbp'?'hsrp':fp,group:Number(String(g).replace(/^glbp/,'')),vip:x.ip!,active,priority:x.priority??100};};
  const db=d.kind==='switch'?dbOf(d):new Map<number,string>();
  const svis:DiagramSvi[]=[];for(const i of ifs)if(i.kind==='svi'&&i.ip&&i.mask&&!i.vip&&i.vlan!==undefined){const f=fhrpOf(n?.svis?.[String(i.vlan)],i.name);const nm=db.get(i.vlan);const ex=db.has(i.vlan);
   const why=i.up?undefined:!i.admin?'administratively down':!ex?`VLAN ${i.vlan} does not exist on ${d.name}`:`no active port in VLAN ${i.vlan}`;
   svis.push({vlan:i.vlan,...(nm?{name:nm}:{}),addr:addrOf(i.ip,i.mask),up:i.up,vlanExists:ex,...(why?{why}:{}),...(f?{fhrp:f}:{})});if(!i.up)continue;
   addVlanSub(i.vlan,pfx(i.ip,i.mask),d.id,i.ip,false,nm);if(f)addVlanSub(i.vlan,pfx(i.ip,i.mask),d.id,f.vip,true,nm,f.active);}
  svis.sort((x,y)=>x.vlan-y.vlan);
  for(const i of ifs)if(i.kind==='sub'&&i.ip&&i.mask&&!i.vip&&i.vlan!==undefined){addVlanSub(i.vlan,pfx(i.ip,i.mask),d.id,i.ip);const f=i.port?fhrpOf(n?.ifaces?.[i.port]?.sub?.[String(i.vlan)],i.name):undefined;if(f)addVlanSub(i.vlan,pfx(i.ip,i.mask),d.id,f.vip,true,undefined,f.active);}
  const fh=new Map<string,{active:string[];standby:string[];vip:string[]}>();
  const addF=(f:NonNullable<DiagramSvi['fhrp']>,where:string)=>{const k=`${f.proto}|${f.group}`;const e=fh.get(k)??{active:[],standby:[],vip:[]};(f.active?e.active:e.standby).push(where);e.vip.push(f.vip);fh.set(k,e);};
  for(const sv of svis)if(sv.fhrp)addF(sv.fhrp,`Vlan${sv.vlan}`);
  for(const i of ifs)if((i.kind==='phys'||i.kind==='sub')&&i.port&&!i.vip){const cfg=i.kind==='sub'?n?.ifaces?.[i.port]?.sub?.[String(i.vlan)]:n?.ifaces?.[i.port];const f=fhrpOf(cfg,i.name);if(f)addF(f,i.name);}
  for(const [k,e] of fh){const [proto,g]=k.split('|');const st=e.active.length&&!e.standby.length?'active':!e.active.length?'standby':'active/standby';
   roles.push({kind:proto as 'hsrp'|'vrrp',label:`${proto.toUpperCase()} ${g} ${proto==='vrrp'?(st==='active'?'master':st==='standby'?'backup':st):st}`,detail:`VIP ${[...new Set(e.vip)].join(', ')}${e.active.length?`; active on ${e.active.join(', ')}`:''}${e.standby.length?`; standby on ${e.standby.join(', ')}`:''}`});}
  // DHCP / routing / STP / HA / VPN / SD-WAN
  if(n?.dhcpPools?.length&&(!isHostDev(d)||(n.services as {dhcp?:{enabled?:boolean}}|undefined)?.dhcp?.enabled!==false))roles.push({kind:'dhcp',label:'DHCP',detail:n.dhcpPools.map(p=>`${p.name} ${p.network}/${isIp(p.mask)?maskLen(p.mask):p.mask}`).join(', ')});
  const relays=ifs.filter(i=>i.helper?.length);if(relays.length)roles.push({kind:'dhcp-relay',label:'DHCP relay',detail:relays.map(i=>`${i.name} → ${i.helper!.join(', ')}`).join('; ')});
  if(n?.ospf){const oaStr=(v:unknown)=>v===undefined?undefined:typeof v==='object'&&v!==null&&'area' in v?String((v as {area:unknown}).area):String(v);const areas=[...new Set([...(n.ospf.networks??[]).map(x=>String(x.area)),...Object.values(n.ifaces??{}).map(f=>oaStr((f as {ospfArea?:unknown}).ospfArea)),...Object.values(n.loopbacks??{}).map(f=>oaStr((f as {ospfArea?:unknown}).ospfArea)),...Object.values(n.svis??{}).map(f=>oaStr((f as {ospfArea?:unknown}).ospfArea)),...(n.vpn?.ipsec??[]).map(t=>oaStr(t.ospfArea))].filter((x):x is string=>Boolean(x)))];
   const adj=(c.adj.get(d.id)??[]).filter(a=>a.state==='FULL').length;roles.push({kind:'ospf',label:`OSPF area ${areas.join(', ')||'0'}`,detail:`router-id ${c.rid.get(d.id)??n.ospf.routerId??'—'}, ${adj} full adjacenc${adj===1?'y':'ies'}`});}
  if(n?.bgp){const ss=c.bgpInfo.get(d.id)??[];roles.push({kind:'bgp',label:`BGP AS ${n.bgp.asn}`,detail:`${ss.filter(x=>x.state==='Established').length}/${n.bgp.neighbors.length} peers established`});}
  for(const e of (n?.eigrp as {asn?:number;name?:string}[]|undefined)??[])roles.push({kind:'eigrp',label:`EIGRP ${e.name?e.name+' ':''}AS ${e.asn}`});
  if(n?.rip)roles.push({kind:'rip',label:`RIP v${(n.rip as {version?:number}).version??1}`});
  const rootV=Object.entries(c.stpRes.rootBridge).filter(([,id])=>id===d.id).map(([v])=>Number(v)).sort(byVlan);if(rootV.length&&d.kind==='switch'&&shown.filter(x=>x.kind==='switch').length>1)roles.push({kind:'stp-root',label:`STP root VLAN ${rootV.join(',')}`});
  const h=ha.get(d.id);if(h&&h.role!=='standalone')roles.push({kind:'ha',label:`HA ${h.role}`,detail:`cluster ${h.group}${h.peer?` with ${byId.get(h.peer)?.name??h.peer}`:''}`});
  const vpn=(n as {vpn?:{ipsec?:{name:string;peer:string}[];wireguard?:{iface:string}[]}}|undefined)?.vpn;if(vpn?.ipsec?.length||vpn?.wireguard?.length)roles.push({kind:'vpn',label:'VPN',detail:[...(vpn.ipsec??[]).map(x=>`IPsec ${x.name} → ${x.peer}`),...(vpn.wireguard??[]).map(w=>`WireGuard ${w.iface}`)].join('; ')});
  if(n?.sdwan?.enabled)roles.push({kind:'sdwan',label:'SD-WAN',detail:`${n.sdwan.members.length} members, ${n.sdwan.rules.length} rules`});
  // VLAN → interfaces (switches)
  const vlans:DiagramVlan[]=[];
  if(d.kind==='switch'){const acc=new Map<number,string[]>(),voi=new Map<number,string[]>(),tr=new Map<number,string[]>();const add=(m:Map<number,string[]>,v:number,p:string)=>{const l=m.get(v)??[];l.push(p);m.set(v,l);};
   for(const p of ports(d)){if(!isL2Port(d,p))continue;const pe=c.peer.get(d.id+'|'+p);if(!pe&&!d.portProfiles?.[p])continue;const pr=portProfile(d,p),nm=PN(d,p);
    if(pr.mode==='access'){if(!pe)continue;add(acc,pr.vlan,nm);const vv=voiceOf(d,p);if(vv)add(voi,vv,nm);}else for(const v of pr.allowed)if(db.has(v))add(tr,v,nm);}
   const ids=new Set<number>([...db.keys(),...acc.keys(),...voi.keys(),...svis.map(x=>x.vlan)].filter(v=>v<1002||v>1005));
   for(const v of [...ids].sort(byVlan)){const sv=svis.find(x=>x.vlan===v);vlans.push({exists:db.has(v),vlan:v,...(db.get(v)?{name:db.get(v)}:{}),subnets:sv&&sv.up?[sv.addr.net]:[],...(sv?{svi:`Vlan${v}`}:{}),access:acc.get(v)??[],voice:voi.get(v)??[],trunks:tr.get(v)??[]});}}
  // host addressing (runtime leases when a runtime is given)
  let host:DiagramHost|undefined;
  if(isHostDev(d)&&t!=='internet'){const cfg=hostAddressOf(d);const live=rt&&cfg.mode==='dhcp'&&!cfg.ip?rt.hostAddress(b,d.id):undefined;const a=live?.ip?live:cfg;
   const nic=ifs.find(i=>i.ip&&i.mask&&i.kind!=='loop');const ip=a.ip&&a.mask?{ip:a.ip,mask:a.mask}:nic?{ip:nic.ip!,mask:nic.mask!}:undefined;
   let vlan:number|undefined,via:DiagramHost['via'];
   for(const l of c.links){const me=l.a.dev.id===d.id?l.a:l.b.dev.id===d.id?l.b:undefined;if(!me)continue;const o=me===l.a?l.b:l.a;
    if(l.wifi){vlan=l.wifi.vlan;via={device:o.dev.id,portName:`SSID ${l.wifi.ssid}`};break;}
    if(o.dev.kind==='switch'&&isL2Port(o.dev,o.port)){const pr=portProfile(o.dev,o.port);vlan=pr.mode==='access'?(d.kind==='phone'?voiceOf(o.dev,o.port)??pr.vlan:pr.vlan):nativeOf(o.dev,o.port);via={device:o.dev.id,portName:PN(o.dev,o.port)};break;}
    if(!via)via={device:o.dev.id,portName:PN(o.dev,o.port)};}
   const six=v6?.hosts.get(d.id)?.addrs.filter(x=>x.scope!=='link-local'&&x.state==='PREFERRED').map(x=>`${x.addr}/${x.len}`)??[];
   host={...(ip?{addr:addrOf(ip.ip,ip.mask)}:{}),...(a.gateway?{gateway:a.gateway}:{}),...(a.dns?{dns:a.dns}:{}),mode:cfg.mode,leased:cfg.mode==='dhcp'&&!!ip,...(six.length?{ipv6:six}:{}),...(vlan!==undefined?{vlan}:{}),...(via?{via}:{})};}
  const loops=ifs.filter(i=>i.kind==='loop'&&i.ip&&i.mask).map(i=>addrOf(i.ip!,i.mask!));const rid=c.rid.get(d.id)??n?.ospf?.routerId??(n?.bgp as {routerId?:string}|undefined)?.routerId;
  return {id:d.id,name:d.name,tier:t,icon:iconOf(d,t),rank:0,...(depth.has(d.id)?{depth:depth.get(d.id)}:{}),...(d.site?{site:d.site}:{}),...(d.modelKey?{model:d.modelKey}:{}),
   roles,ifaces,svis,loopbacks:loops,...(rid?{routerId:rid}:{}),vlans,...(natPublic.length&&roles.some(r=>r.kind==='nat'||r.kind==='lb')?{natPublic}:{}),...(host?{host}:{})};});
 const tiers=TIER_ORDER.filter(t=>devices.some(x=>x.tier===t));for(const x of devices)x.rank=tiers.indexOf(x.tier);
 // ---- links
 const ipOn=(d:Device,port:string):L3If|undefined=>(c.ifs.get(d.id)??[]).find(i=>i.port===port&&(i.kind==='phys'||i.kind==='nic')&&i.ip&&i.mask&&!i.vip);
 const subsOn=(d:Device,port:string)=>(c.ifs.get(d.id)??[]).filter(i=>i.port===port&&i.kind==='sub'&&i.ip&&i.mask&&!i.vip).sort((x,y)=>(x.vlan??0)-(y.vlan??0));
 const chanOf=(dev:string,port:string)=>c.channels.find(ch=>ch.dev===dev&&ch.members.some(m=>m.port===port));
 const end=(d:Device,port:string,l:Link):DiagramEnd=>{const i=ipOn(d,port);const six=i?v6On(i):[];const base={device:d.id,port,portName:port==='WLAN'?'Wi-Fi':port.startsWith('SSID:')?port.slice(5):PN(d,port),...(i?{addr:addrOf(i.ip!,i.mask!)}:{}),...(six.length?{ipv6:six}:{})};
  const ch=chanOf(d.id,port);const chf=ch?{channel:ch.id}:{};
  if(l.wifi)return {...base,mode:'wireless',accessVlan:l.wifi.vlan};if(l.stack)return {...base,mode:'stack'};
  if(d.kind==='switch'&&isL2Port(d,port)){const pr=portProfile(d,port);
   if(pr.mode==='access'){const vv=voiceOf(d,port);return {...base,mode:'access',accessVlan:pr.vlan,...(vv?{voiceVlan:vv}:{}),...chf};}
   const db=dbOf(d);const ok:number[]=[],bad:number[]=[];for(const v of [...pr.allowed].sort(byVlan)){const st=stpStateOf(c,d,port,v);(db.has(v)&&(!st||st.state==='forwarding')?ok:bad).push(v);}
   return {...base,mode:'trunk',allowed:ok,...(bad.length?{inactive:bad}:{}),native:nativeOf(d,port),...chf};}
  return {...base,mode:isHostDev(d)?'host':'routed',...chf};};
 const links:DiagramLink[]=[];
 const mediaOf=(l:Link,cable?:string):DiagramLink['media']=>{if(l.wifi)return 'wireless';if(l.stack)return 'stack';const cb=byCable.get(cable??l.cables[0]);if(!cb)return 'copper';if(isSerialCable(cb.type))return 'serial';const t=String(cb.type??'');return /dac|twinax/i.test(t)?'dac':cb.media==='fiber'?'fiber':'copper';};
 const push=(l:Link,aDev:Device,aPort:string,bDev:Device,bPort:string,id:string,cable?:string,cableIds=l.cables)=>{
  if(!byId.has(aDev.id)||!byId.has(bDev.id))return;
  const A=end(aDev,aPort,l),B=end(bDev,bPort,l),media=mediaOf(l,cable);
  let type:DiagramLinkType=l.wifi?'wireless':l.stack?'stack':media==='serial'?'serial':'routed';let vlans:number[]|undefined,native:number|undefined,vlan:number|undefined;
  const sw=A.mode==='trunk'||A.mode==='access'?A:B.mode==='trunk'||B.mode==='access'?B:undefined;
  if(type==='routed'&&sw){if(sw.mode==='trunk'){type='trunk';vlans=sw.allowed;native=sw.native;}else{type='access';vlan=sw.accessVlan;}}
  else if(l.wifi)vlan=l.wifi.vlan;
  let subnet:string|undefined;const ia=ipOn(aDev,aPort),ib=ipOn(bDev,bPort);
  if(ia&&ib&&sameNet(ib.ip!,ia.ip!,ia.mask!))subnet=pfx(ia.ip!,ia.mask!);
  else if((type==='routed'||type==='serial')&&(ia||ib)){const i=(ia&&!isHostDev(aDev)?ia:undefined)??(ib&&!isHostDev(bDev)?ib:undefined);if(i)subnet=pfx(i.ip!,i.mask!);}
  const subs=[...subsOn(aDev,aPort),...subsOn(bDev,bPort)].map(i=>pfx(i.ip!,i.mask!));
  const ca=chanOf(aDev.id,aPort),cbn=chanOf(bDev.id,bPort);const ch=ca??cbn;
  links.push({id,a:A,b:B,type,media,up:l.up&&(cable?c.memberUp.get(aDev.id+'|'+aPort)!==false:true),...(l.up?{}:{reason:l.reason}),speedMbps:l.members?.find(m=>m.cable===cable)?.speed??l.speed,
   ...(cableIds.length?{cableIds}:{}),...(subnet?{subnet}:{}),...(vlans?{vlans}:{}),...(native!==undefined?{native}:{}),...(vlan!==undefined?{vlan}:{}),...(subs.length?{subnets:[...new Set(subs)]}:{}),
   ...(ch?{channel:{key:[aDev.id,ca?.id??'',bDev.id,cbn?.id??''].join('|'),id:(ca??ch).id,...(ca&&cbn?{peerId:cbn.id}:{}),protocol:ch.protocol==='none'?'static':ch.protocol,layer:ch.layer}}:{})});};
 for(const l of c.links){
  if(l.members?.length){let from=0;for(const [i,m] of l.members.entries()){
   // The engine flattens complete runs into the bundle's cable list, in member order.
   const next=l.members[i+1],to=next?l.cables.indexOf(next.cable,from+1):l.cables.length;
   const run=to>from?l.cables.slice(from,to):[m.cable];if(to>from)from=to;
   push(l,m.aDev??l.a.dev,m.a,m.bDev??l.b.dev,m.b,`${l.id}#${m.cable}`,m.cable,run);
  }continue;}
  push(l,l.a.dev,l.a.port,l.b.dev,l.b.port,l.id,l.cables[0]);}
 // Draw actual patch segments (even an open run) and service cords, without promoting them to network neighbours.
 const physicalLinks:DiagramPhysicalLink[]=[],represented=new Set(links.filter(l=>l.cableIds?.length===1).map(l=>l.cableIds![0]));
 for(const cb of [...b.cables,...(b.serviceCables??[])]){if(represented.has(cb.id))continue;
  const a=byId.get(cb.a.device),z=byId.get(cb.b.device);if(!a||!z)continue;
  const kind=cb.media==='power'||cb.media==='console'?cb.media:a.kind==='patch'||z.kind==='patch'?'patch':'cable';
  physicalLinks.push({cableId:cb.id,kind,a:{...cb.a,portName:PN(a,cb.a.port)},b:{...cb.b,portName:PN(z,cb.b.port)}});
 }
 // tunnels / VTIs: virtual links between tunnel interfaces that share a subnet
 const tuns=[...c.ifs.values()].flat().filter(i=>i.kind==='tun'&&i.ip&&i.mask&&byId.has(i.dev.id));const seen=new Set<string>();
 for(const x of tuns)for(const y of tuns){if(x.dev.id>=y.dev.id||!sameNet(y.ip!,x.ip!,x.mask!))continue;const k=x.key+'~'+y.key;if(seen.has(k))continue;seen.add(k);
  const te=(i:L3If):DiagramEnd=>({device:i.dev.id,port:i.name,portName:pill(i.name),addr:addrOf(i.ip!,i.mask!),mode:'routed'});
  links.push({id:`tun:${k}`,a:te(x),b:te(y),type:'tunnel',media:'virtual',up:x.up&&y.up,speedMbps:Math.min(x.speed,y.speed),subnet:pfx(x.ip!,x.mask!)});}
 /* the hosts' gateway first: the VIP (owned by the active router), then the active router's own address, then the rest */
 const vlanSubnets=[...vlanSub.values()].sort((x,y)=>x.vlan-y.vlan||x.subnet.localeCompare(y.subnet)).map(v=>{const vip=v.gateways.find(g=>g.vip);const rank=(g:typeof v.gateways[number])=>g.vip?0:vip&&g.device===vip.device?1:2;return {...v,gateways:[...v.gateways].sort((a,z)=>rank(a)-rank(z))};});
 const out={devices,links,physicalLinks,tiers,vlanSubnets};if(!rt)MEMO.set(c,out);return out;}
