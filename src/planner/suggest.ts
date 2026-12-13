/* Context-aware planning tips for the board the learner is building. Pure: reads the board, never
   changes it. Each tip says WHY in plain English and, where one device fixes it, offers an
   add-device action (or opens the planner for a whole-network design). */
import {at,ports,type Board,type Cable,type Device} from '../board.ts';
import {linkDetail} from '../hardware.ts';
import {poeBudget,portMaxRate} from '../portTelemetry.ts';
import {portProfile} from '../switching.ts';
import {stpPriority} from '../net/topology.ts';
import {rackPower} from '../power.ts';
import {deviceModelLabel} from '../references.ts';
import {deviceRole} from '../roles.ts';
import type {NetworkTier} from './types.ts';
import {factoryName,configurableByCli} from './guide.ts';
import {PD_W,PD_CLASS,HEADROOM,POE_HEADROOM_WHY,pseWattsFor,poeNeed,poeFits} from './poe.ts';
import {apCountFor,apRuleWhy} from './wifi.ts';

export type PlannerSuggestion={id:string;tier:NetworkTier;title:string;detail:string;action?:{kind:'add-device';deviceKind:string;modelKey:string}|{kind:'open-planner';tier:NetworkTier}};

const HOST=new Set(['workstation','server','ap','phone']);
const NET=new Set(['switch','router','firewall']);
/* PoE: the switch budget is the one Capacity uses (portTelemetry poeBudget) and it is spent in PSE class watts with poe.ts's one
   headroom rule — never device draw, never a second threshold (audit A306/A308). How many fit on a C9200L-24P (370 W, one PSU): */
const fitIn=(budgetW:number,model:string)=>Math.floor(budgetW*HEADROOM/pseWattsFor(PD_W[model],PD_CLASS[model]));
const C9200L_W=370;
const META_SW=/^(wedge|minipack|backpack|arista)/;
const isFabricSwitch=(d:Device)=>d.kind==='switch'&&(META_SW.test(String(d.modelKey??''))||Boolean(d.reference));
const label=(d:Device)=>deviceModelLabel(d);

type View={b:Board;peers:Map<string,{cable:Cable;port:string;peer:Device;peerPort:string}[]>};
function view(b:Board):View{
 const peers=new Map<string,{cable:Cable;port:string;peer:Device;peerPort:string}[]>();
 for(const c of b.cables){const x=at(b,c.a.device),y=at(b,c.b.device);if(!x||!y)continue;
  (peers.get(x.id)??peers.set(x.id,[]).get(x.id)!).push({cable:c,port:c.a.port,peer:y,peerPort:c.b.port});
  (peers.get(y.id)??peers.set(y.id,[]).get(y.id)!).push({cable:c,port:c.b.port,peer:x,peerPort:c.a.port});}
 return {b,peers};
}
const links=(v:View,id:string)=>v.peers.get(id)??[];
/** VLAN a host lives in: the access VLAN of the switch port it plugs into (trunk → native), else its own field. */
function hostVlan(v:View,d:Device):number{
 const l=links(v,d.id).find(x=>x.peer.kind==='switch');if(!l)return d.vlan;
 const p=portProfile(l.peer,l.peerPort);return p.mode==='access'?p.vlan:l.peer.net?.ifaces?.[l.peerPort]?.nativeVlan??1;
}
const hasL3=(b:Board)=>b.devices.some(d=>d.kind==='router'||d.kind==='firewall'||(d.kind==='switch'&&(d.net?.ipRouting||isFabricSwitch(d))&&Object.keys(d.net?.svis??{}).length>0));
const rate=(d:Device,p:string)=>{try{return portMaxRate(d,p)||1000;}catch{return 1000;}};

/** Size class of the board. Never 'home' on its own: a small lab is a small-business lab unless the user chose Home. */
export function guessTier(b:Board,chosen?:NetworkTier):NetworkTier{
 if(chosen)return chosen;
 const sw=b.devices.filter(d=>d.kind==='switch'),hosts=b.devices.filter(d=>HOST.has(d.kind));
 if(b.racks.some(r=>r.standard==='orv3')||sw.some(isFabricSwitch)&&b.devices.filter(d=>d.kind==='server').length>=2)return 'data-center';
 const l3=sw.filter(d=>d.net?.ipRouting).length;
 if(sw.length>=10||hosts.length>=80||l3>=3)return 'enterprise';
 if(sw.length>=3||hosts.length>=20||l3>=1)return 'commercial';
 return 'small-business';
}
/** An internet / WAN edge exists: an ISP or WAN node, or an interface doing outside NAT. */
const hasWan=(b:Board)=>b.devices.some(d=>deviceRole(d,b)==='internet'||(d.kind==='router'&&/\b(wan|isp|internet|mpls|edge)\b/i.test(d.name))||Object.values(d.net?.ifaces??{}).some(i=>i.nat==='outside'));

/** `opts.tier`: the tier the user chose in the planner (otherwise guessed from the board, never 'home'). */
/** Rule ids that judge configuration (VLANs, routing, services) rather than hardware, and the build-guide phase that configures them. */
const CONFIG_RULES:Record<string,'base'|'l2'|'l3'|'services'|'endpoints'>={'flat-vlan':'l2','voice-vlan':'l2','guest-vlan':'l2','no-mgmt':'l2','stp-root':'l2','lacp':'l2','no-intervlan':'l3','no-nat':'l3','no-igp':'l3','single-uplink':'l2','host-no-ip':'endpoints','no-dhcp':'services','link-down':'l3'};
/** A planner board fresh out of the box: cabled, but (almost) no network device carries configuration yet. */
export function isUnconfiguredBuild(b:Board):boolean{
 const net=b.devices.filter(d=>(d.kind==='switch'||d.kind==='router'||d.kind==='firewall')&&!/^(ISP|MPLS-PE)/.test(d.name)&&!/carrier|internet/i.test(d.name));
 if(!net.length||!b.cables.length)return false;
 const bare=net.filter(d=>!d.portProfiles&&!Object.keys(d.net??{}).some(k=>!['saved','startup','setupDone'].includes(k)));
 // a planner factory build: bare gear still carrying its out-of-the-box hostname (Switch, Router, switch, localhost, firepower …)
 return bare.length/net.length>=0.5&&bare.filter(d=>(d.name===factoryName(d)&&/^(Switch|Router|switch|localhost|firepower|FortiGate|FortiSwitch|PA-)/.test(d.name))||(!configurableByCli(d)&&/archer|unifi|udm|usw|eero|nighthawk/i.test(String(d.modelKey??d.reference??'')))).length>=Math.max(1,bare.length/2);
}
type GuideRef={phase:string;device?:string;title:string}[];
/** `opts.guide`: the build guide being followed — configuration findings then read "not configured yet (step N)". */
export function suggestionsFor(b:Board,opts:{tier?:NetworkTier;guide?:GuideRef;pending?:boolean}={}):PlannerSuggestion[]{
 const raw=suggestionsForRaw(b,opts);
 if(!(opts.pending||opts.guide||isUnconfiguredBuild(b)))return raw;
 const g=opts.guide,out:PlannerSuggestion[]=[];let said=false;
 for(const s of raw){const base=s.id.replace(/-[A-Za-z0-9]{6,}.*$/,'').replace(/-(sw|a\d|core|rsw|leaf).*$/,'');const ph=CONFIG_RULES[s.id]??CONFIG_RULES[base]??(s.id.startsWith('single-uplink')||s.id.startsWith('lacp-')?'l2':undefined);
  if(!ph){out.push(s);continue;}
  const i=g?g.findIndex(x=>x.phase===ph):-1;
  if(i>=0)out.push({...s,title:`${s.title} — not configured yet (step ${i+1})`,detail:`The design includes this; the build guide configures it in step ${i+1} (${g![i].title}). ${s.detail}`});
  else if(!said){said=true;out.unshift({id:'unconfigured',tier:s.tier,title:'Network not configured yet',detail:'Devices are placed and cabled with factory configurations. Follow the build guide (or "Do the rest for me") — VLAN, routing and DHCP tips will reflect the finished design once it is configured.'});}
 }
 return out;
}
function suggestionsForRaw(b:Board,opts:{tier?:NetworkTier}={}):PlannerSuggestion[]{
 const out:PlannerSuggestion[]=[],v=view(b),tier=guessTier(b,opts.tier);
 const add=(s:PlannerSuggestion)=>{if(!out.some(x=>x.id===s.id))out.push(s);};
 const devs=b.devices,hosts=devs.filter(d=>HOST.has(d.kind)),switches=devs.filter(d=>d.kind==='switch');
 const pcs=hosts.filter(d=>d.kind==='workstation'),phones=hosts.filter(d=>d.kind==='phone'),aps=hosts.filter(d=>d.kind==='ap'),servers=hosts.filter(d=>d.kind==='server');
 if(!devs.length){
  for(const t of ['home','small-business','data-center'] as NetworkTier[])add({id:`start-${t}`,tier:t,title:`Start from a ${t==='home'?'home':t==='small-business'?'small-business':'data-center'} plan`,detail:'An empty board: answer a few questions and the planner builds a cabled, configured design you can study and change.',action:{kind:'open-planner',tier:t}});
  return out;
 }
 // ---- Layer 1
 const down=b.cables.filter(c=>!linkDetail(b,c).up);
 if(down.length){const c=down[0],x=at(b,c.a.device),y=at(b,c.b.device);add({id:'link-down',tier,title:`${down.length} cable${down.length===1?' has':'s have'} no carrier`,detail:`${x?.name} ↔ ${y?.name}: ${linkDetail(b,c).reason} Nothing above Layer 1 works until the optic, cable type or port state matches.`});}
 // ---- VLAN design
 const byVlan=new Map<number,Device[]>();for(const h of [...pcs,...phones])(byVlan.get(hostVlan(v,h))??byVlan.set(hostVlan(v,h),[]).get(hostVlan(v,h))!).push(h);
 for(const [vl,list] of byVlan)if(list.length>=30)add({id:'flat-vlan',tier:tier==='home'?'small-business':tier,title:`${list.length} endpoints share VLAN ${vl} — split it`,detail:'Every broadcast (ARP, DHCP, discovery) reaches every device in a VLAN. Split voice from data and keep user VLANs to a few hundred hosts so a noisy or infected PC affects fewer neighbours.',action:{kind:'open-planner',tier:'small-business'}});
 if(phones.length&&pcs.some(p=>phones.some(ph=>hostVlan(v,ph)===hostVlan(v,p))))add({id:'voice-vlan',tier:tier==='home'?'small-business':tier,title:'Phones and PCs share a VLAN — add a voice VLAN',detail:'A separate voice VLAN lets QoS prioritise calls, keeps PC broadcasts away from phones, and lets you firewall the phone system on its own.'});
 const vlansUsed=new Set(hosts.map(h=>hostVlan(v,h)));
 if(vlansUsed.size>=2&&!hasL3(b))add({id:'no-intervlan',tier,title:`Endpoints are in ${vlansUsed.size} VLANs but nothing routes between them`,detail:'VLANs are separate Layer 2 networks; to talk across them you need a Layer 3 gateway — router-on-a-stick subinterfaces or SVIs on an L3 switch with ip routing.',action:{kind:'add-device',deviceKind:'switch',modelKey:'c9500-48y4c'}});
 if(switches.length>=2&&!switches.some(s=>Object.keys(s.net?.svis??{}).length))add({id:'no-mgmt',tier,title:'No management VLAN on the switches',detail:'Give each switch an SVI in a dedicated MGMT VLAN (e.g. 99) so you can reach it for SSH/monitoring without putting device logins on a user VLAN.'});
 if(aps.length&&!vlansUsed.has(30)&&!devs.some(d=>Object.keys(d.net?.acls??{}).some(n=>/guest/i.test(n))))add({id:'guest-vlan',tier:tier==='home'?'home':tier,title:'Wi-Fi without a guest network',detail:'Map a guest SSID to its own VLAN and deny it to internal subnets with an ACL: visitors (and IoT gadgets) get the internet but never see your PCs or servers.'});
 // ---- Edge and addressing
 if(hasWan(b)&&!devs.some(d=>d.kind==='firewall')&&tier!=='data-center')add({id:'no-firewall',tier,title:'No firewall at the internet edge',detail:'This design has an internet/WAN edge but no firewall. Every network that reaches the internet needs a stateful firewall doing NAT and blocking unsolicited inbound traffic; place it between the ISP handoff and your core.',action:{kind:'add-device',deviceKind:'firewall',modelKey:tier==='home'||tier==='small-business'?'fortigate-100f':'pa-3220'}});
 const edge=devs.filter(d=>(d.kind==='firewall'||d.kind==='router')&&Object.keys(d.net?.ifaces??{}).length);
 if(edge.length&&hosts.some(h=>/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(h.net?.host?.ip??h.net?.lease?.ip??''))&&!devs.some(d=>d.net?.nat))add({id:'no-nat',tier,title:'Private addresses but no NAT',detail:'RFC 1918 addresses (10/8, 172.16/12, 192.168/16) are not routed on the internet. Configure NAT overload (PAT) on the edge so inside hosts share the public address.'});
 const noIp=hosts.filter(h=>!h.net?.host&&!h.net?.lease);
 if(noIp.length)add({id:'host-no-ip',tier,title:`${noIp.length} endpoint${noIp.length===1?' has':'s have'} no IP configuration`,detail:`${noIp.slice(0,3).map(h=>h.name).join(', ')}: set a static address (servers, printers) or DHCP (PCs, phones, APs) with the VLAN's gateway.`});
 if(hosts.some(h=>h.net?.host?.mode==='dhcp')&&!devs.some(d=>d.net?.dhcpPools?.length))add({id:'no-dhcp',tier,title:'DHCP clients but no DHCP server',detail:'Create one ip dhcp pool per VLAN on the gateway (or a central server reached with ip helper-address); otherwise clients fall back to 169.254.x.x and cannot route.'});
 // ---- PoE and access
 for(const ap of [...aps,...phones]){const l=links(v,ap.id)[0];if(!l)continue;const sw=l.peer;
  if(poeBudget(sw)===undefined)add({id:'no-poe',tier,title:`${ap.kind==='ap'?'APs':'IP phones'} need PoE: ${sw.name} supplies none`,detail:`${label(sw)} has no PoE. Plug ${ap.name} into a PoE+ access switch — the C9200L-24P supplies ${C9200L_W} W, enough for ${fitIn(C9200L_W,'cw9166i')} Wi-Fi 6E APs (${pseWattsFor(PD_W.cw9166i,PD_CLASS.cw9166i)} W reserved each) or ${fitIn(C9200L_W,'cp-8841')} phones within the ${Math.round(HEADROOM*100)} % headroom rule — or add a PoE injector.`,action:{kind:'add-device',deviceKind:'switch',modelKey:'c9200l-24p-4x'}});}
 for(const sw of switches){const budget=poeBudget(sw);if(!budget)continue;
  const need=poeNeed(links(v,sw.id).map(l=>({what:l.peer.name,n:1,pdEach:PD_W[String(l.peer.modelKey)]??0,cls:PD_CLASS[String(l.peer.modelKey)]}))),fit=poeFits(need,budget);
  if(!fit.ok)add({id:`poe-budget-${sw.id}`,tier,title:`${sw.name} PoE budget nearly exhausted (${need.pseW} W reserved of ${budget} W)`,detail:`${fit.detail}: past the ${Math.round(HEADROOM*100)} % headroom rule (${POE_HEADROOM_WHY}). When the budget runs out the switch denies power to the lowest-priority ports. Add a second PSU, spread APs across switches, or use a higher-budget model.`});}
 for(const sw of switches){const used=links(v,sw.id).length,total=ports(sw).length;
  if(total>=8&&used/total>=0.9)add({id:`access-full-${sw.id}`,tier,title:`${sw.name} is ${Math.round(used/total*100)} % full`,detail:'Plan access switches at about 80 % fill so moves, adds and new APs do not need a new switch at short notice.',action:{kind:'add-device',deviceKind:'switch',modelKey:String(sw.modelKey??'c9300-48p')}});}
 if(pcs.length>=10&&!aps.length&&tier!=='data-center')add({id:'no-wifi',tier,title:`${pcs.length} users and no Wi-Fi`,detail:`${pcs.length} users need about ${apCountFor(pcs.length).aps} AP${apCountFor(pcs.length).aps===1?'':'s'}: ${apRuleWhy()}. Connect APs to PoE+ ports on a trunk carrying the SSID VLANs.`,action:{kind:'add-device',deviceKind:'ap',modelKey:'cw9166i'}});
 // ---- Redundancy and loops
 const netDevs=devs.filter(d=>NET.has(d.kind));
 for(const sw of switches){if(isFabricSwitch(sw))continue;const hostLinks=links(v,sw.id).filter(l=>HOST.has(l.peer.kind)),up=links(v,sw.id).filter(l=>NET.has(l.peer.kind));
  if(hostLinks.length&&up.length===1&&netDevs.length>=3){add({id:`single-uplink-${sw.id}`,tier,title:`${sw.name}: single uplink — add a second for redundancy`,detail:`If ${up[0].peer.name} or that one cable fails, everyone on ${sw.name} is offline. Add a second uplink (to a second core/distribution switch, or a LACP bundle to the same one).`});}
  // oversubscription
  if(hostLinks.length&&up.length){const dn=hostLinks.reduce((s,l)=>s+rate(sw,l.port),0),u=up.reduce((s,l)=>s+rate(sw,l.port),0),r=dn/u;
   if(r>20)add({id:`oversub-${sw.id}`,tier,title:`${sw.name} oversubscribed ${r.toFixed(0)}:1 at the access uplink`,detail:`${(dn/1000).toFixed(0)} Gb/s of edge ports share ${(u/1000).toFixed(0)} Gb/s of uplink. Campus guidance is about 20:1 at access; add or speed up uplinks (10G/25G) if users move large files.`});}}
 const pairs=new Map<string,Cable[]>();for(const c of b.cables){const x=at(b,c.a.device),y=at(b,c.b.device);if(x?.kind!=='switch'||y?.kind!=='switch')continue;const k=[x.id,y.id].sort().join('|');pairs.set(k,[...(pairs.get(k)??[]),c]);}
 for(const [k,cs] of pairs)if(cs.length>=2&&cs.some(c=>!at(b,c.a.device)?.net?.ifaces?.[c.a.port]?.channelGroup||!at(b,c.b.device)?.net?.ifaces?.[c.b.port]?.channelGroup)&&!cs.every(c=>at(b,c.a.device)?.net?.ifaces?.[c.a.port]?.routed)){const [a,z]=k.split('|').map(id=>at(b,id)!);add({id:`lacp-${k}`,tier,title:`${cs.length} parallel links ${a.name} ↔ ${z.name} without EtherChannel`,detail:'Spanning tree blocks all but one parallel link. Bundle them (channel-group N mode active) so LACP forwards on every member and survives a member failure.'});}
 const l2=switches.filter(s=>!isFabricSwitch(s));
 /* pinned = some VLAN it carries elects with a non-default priority, by the engine's rule (stpPriority): an MST priority counts,
    a per-VLAN priority on an MST bridge (EOS default, `spanning-tree mode mst`) does not (checker N6) */
 const pinned=(s:Device)=>{const n=s.net;return [...new Set([1,...Object.keys(n?.vlans??{}),...Object.keys(n?.stpVlan??{}),...Object.values(n?.mst?.instances??{}).flat()].map(Number))].some(v=>stpPriority(s,v,undefined,b).prio!==32768);};
 if(l2.length>=3&&!l2.some(pinned))add({id:'stp-root',tier,title:'Spanning-tree root is left to chance',detail:'With default priorities the switch with the lowest MAC becomes root — often an old access switch. Set priority 24576 on the core/distribution switch (and 28672 on its partner: what `root primary` / `root secondary` set) so traffic takes the intended paths.'});
 const routers=devs.filter(d=>d.kind==='router'||d.kind==='firewall'||(d.kind==='switch'&&d.net?.ipRouting));
 if(routers.length>=3&&!routers.some(d=>d.net?.ospf||d.net?.bgp))add({id:'no-igp',tier,title:`${routers.length} routing devices with no dynamic routing`,detail:'Static routes do not scale and do not reroute around failures. Run OSPF (area 0, loopback router IDs, /31 point-to-point links) between L3 devices.'});
 const gateways=switches.filter(s=>s.net?.ipRouting&&Object.keys(s.net?.svis??{}).length>1);
 if((tier==='commercial'||tier==='enterprise')&&gateways.length===1)add({id:'single-core',tier,title:`${gateways[0].name} is the only gateway — pair it`,detail:'Every VLAN dies with this one switch. Add a second core/distribution switch, dual-home the access switches, and run HSRP/VRRP (or StackWise Virtual) for the gateway.',action:{kind:'add-device',deviceKind:'switch',modelKey:String(gateways[0].modelKey??'c9500-48y4c')}});
 if((tier==='commercial'||tier==='enterprise')&&devs.filter(d=>d.kind==='firewall').length===1)add({id:'single-firewall',tier,title:'A single firewall is a single point of failure',detail:'Commercial and enterprise sites normally run a firewall pair (active/standby or two ISPs with ECMP) so a reboot or failure does not cut the internet.',action:{kind:'add-device',deviceKind:'firewall',modelKey:String(devs.find(d=>d.kind==='firewall')?.modelKey??'pa-3220')}});
 // ---- Data center
 for(const s of servers){const l=links(v,s.id).filter(x=>x.peer.kind==='switch');if(l.length!==1)continue;const tor=l[0].peer;
  // an out-of-band host (NMS, jump host) on the management switch is not a production server: the OOB network is a
  // separate, deliberately simple failure domain
  if(/^MGMT-|OOB/i.test(tor.name)||s.vlan===999)continue;const rackSw=s.rack?switches.filter(x=>x.rack===s.rack):[tor];
  if(isFabricSwitch(tor)||tier==='data-center'){add({id:'dc-single-homed',tier:'data-center',title:`Data center: servers single-homed — dual-home to two ${META_SW.test(String(tor.modelKey))?'RSWs':'leaves'}`,detail:rackSw.length<=1?`${s.name} has one link to ${tor.name}; if that TOR fails the whole rack is dark. Either dual-home servers to a TOR pair (vPC/MC-LAG/EVPN multihoming) or, Meta-style, treat the rack as the failure domain and replicate services across racks.`:`${s.name} uses only ${tor.name} although its rack has ${rackSw.length} switches; cable its second NIC to the other one.`,action:{kind:'add-device',deviceKind:'switch',modelKey:String(tor.modelKey??'wedge100s-32x')}});break;}}
 const spineLike=switches.filter(s=>isFabricSwitch(s)&&!links(v,s.id).some(l=>l.peer.kind==='server')&&links(v,s.id).length>0);
 for(const leaf of switches.filter(s=>isFabricSwitch(s)&&links(v,s.id).some(l=>l.peer.kind==='server'))){
  const up=links(v,leaf.id).filter(l=>l.peer.kind==='switch');
  if(up.length<2)add({id:`dc-uplinks-${leaf.id}`,tier:'data-center',title:`${leaf.name} has ${up.length} fabric uplink${up.length===1?'':'s'}`,detail:'Each RSW/leaf should uplink once to every fabric plane/spine. With one uplink, a single optic failure isolates the rack; with N planes ECMP spreads flows and a failure costs 1/N of capacity.',action:{kind:'add-device',deviceKind:'switch',modelKey:spineLike[0]?String(spineLike[0].modelKey??'minipack2'):'minipack2'}});
  const dn=links(v,leaf.id).filter(l=>l.peer.kind==='server').reduce((s,l)=>s+rate(leaf,l.port),0),u=up.reduce((s,l)=>s+rate(leaf,l.port),0);
  if(u&&dn/u>3)add({id:`dc-oversub-${leaf.id}`,tier:'data-center',title:`${leaf.name} oversubscribed ${(dn/u).toFixed(1)}:1 at the uplink`,detail:`A design target, not a standard: vendor leaf/spine guides aim at 2:1–3:1 for general compute and 1:1 for storage or AI fabrics. ${dn/1000} Gb/s of server ports over ${u/1000} Gb/s of uplinks. Vendor leaf/spine designs usually stay at or under 3:1 (AI/storage at 1:1): add planes or faster optics.`});
 }
 for(const r of b.racks){const devsIn=devs.filter(d=>d.rack===r.id);if(!devsIn.length)continue;
  if(r.standard==='orv3'&&devsIn.some(d=>d.kind==='server')){
   if(!devsIn.some(d=>d.modelKey==='orv3-power-shelf'))add({id:`orv3-shelf-${r.id}`,tier:'data-center',title:`${r.name}: no ORv3 power shelf`,detail:'Open Rack sleds take 48 V from the rear busbar; without a power shelf the busbar is dead and nothing in the rack boots.',action:{kind:'add-device',deviceKind:'power',modelKey:'orv3-power-shelf'}});
   else if(!devsIn.some(d=>d.modelKey==='orv3-bbu-shelf'))add({id:`orv3-bbu-${r.id}`,tier:'data-center',title:`${r.name}: no battery backup shelf`,detail:'A BBU shelf rides the busbar through utility blips and generator start; without it any AC interruption drops the whole rack.',action:{kind:'add-device',deviceKind:'power',modelKey:'orv3-bbu-shelf'}});}
  const p=rackPower(b,r.id);
  if(p.overloaded||p.drawW>p.usableW)add({id:`rack-power-${r.id}`,tier:'data-center',title:`${r.name} draws ${p.drawW} W of ${p.usableW} W usable`,detail:p.warnings[0]??'Keep each rack within what one feed / N+1 shelf capacity can carry, or a single failure trips the rest.'});}
 // ---- Whole-network planning
 if(tier==='small-business'&&pcs.length>=40)add({id:'grow-commercial',tier:'commercial',title:'Outgrowing a small-business design',detail:'Past ~50 users router-on-a-stick becomes the bottleneck and a single switch closet a risk. A collapsed core pair of L3 switches routes VLANs at line rate.',action:{kind:'open-planner',tier:'commercial'}});
 add({id:'open-planner',tier,title:`Plan the whole ${tier.replace('-',' ')} network`,detail:'The planner sizes switches, APs, VLANs, IP subnets and cabling for what you need and builds a verified board you can compare with this one.',action:{kind:'open-planner',tier}});
 return out;
}
