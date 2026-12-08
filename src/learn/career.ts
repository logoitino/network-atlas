/* Career path: a campaign from a home network to an AI pod. Each level has auto-checked objectives (read from
   the board and stateless engine helpers), concepts that link to skills/exercises, a failure drill, a short quiz,
   a badge and the transition to the next level. Progress lives in the existing progress record under `career`. */
import type {Board,Device} from '../board.ts';
import type {NetRuntime} from '../net/types.ts';
import type {SkillId,Progress} from '../exercises/skills.ts';
import {ospfNeighborsFor,routesFor,hostAddressOf} from '../net/engine.ts';
import {bgpNeighbors} from '../net/features.ts';
import {reach} from '../exercises/kit.ts';
import {portProfile} from '../switching.ts';
import {wifiAssociations,hasRadio,type WifiAssoc} from '../net/topology.ts';
import {flavorOf} from '../cli/common.ts';
import {QUIZ,type QuizQuestion} from './quiz.ts';
import {checkProcedure} from './procedures.ts';
import {cableSchedule,cablingIssues} from '../dc/structured.ts';
import {dcimTelemetry} from '../dc/dcim.ts';
import {aiJob,isGpuHost,pfcOn,ecnOn,nicPorts} from '../net/ai.ts';

export type CareerLevelId='home'|'small-business'|'commercial'|'enterprise'|'data-center'|'ai-pod';
export type ObjectiveResult={ok:boolean;detail:string};
export type CareerObjective={id:string;label:string;why:string;check:(c:{board:Board;rt?:NetRuntime})=>ObjectiveResult;/** Physical procedure this objective practises (src/learn/procedures.ts). */procedure?:string};
export type CareerDrill={title:string;scenario:string;cause:string;look:string;fix:string;
 /** Board-level fallback when the runtime has no inject(): returns the broken board (or undefined if nothing to break). */
 breakBoard:(b:Board)=>Board|undefined};
export type CareerLevel={id:CareerLevelId;n:number;title:string;role:string;summary:string;
 start:{kind:'planner';tier:'home'|'small-business'|'commercial'|'enterprise'|'data-center';unconfigured:true}|{kind:'preset';id:string}|{kind:'world';site:string};
 objectives:CareerObjective[];concepts:{label:string;skill?:SkillId;exercise?:string}[];drill:CareerDrill;quiz:string[];
 badge:{id:string;name:string;icon:string};next:string;
 /** Optional "Hands-on" badge: earned by completing this procedure's interactive walkthrough (every step ticked). */
 handsOn?:{procedure:string;badge:{id:string;name:string;icon:string}}};

// ---------------------------------------------------------------- board helpers
const ok=(detail=''):ObjectiveResult=>({ok:true,detail});
const no=(detail:string):ObjectiveResult=>({ok:false,detail});
const isHost=(d:Device)=>['workstation','server','phone','ap'].includes(d.kind);
const pcs=(b:Board)=>b.devices.filter(d=>d.kind==='workstation');
const ispDev=(b:Board)=>b.devices.find(d=>/^(ISP|MPLS-PE)|carrier|internet/i.test(d.name));
const gateways=(b:Board)=>b.devices.filter(d=>d.kind==='router'||d.kind==='firewall');
const ipOf=(d:Device)=>{try{return hostAddressOf(d).ip;}catch{return undefined;}};
const anyIp=(d:Device|undefined)=>{if(!d)return undefined;const n=d.net??{};return Object.values(n.ifaces??{}).find(i=>i.ip)?.ip??Object.values(n.loopbacks??{})[0]?.ip??Object.values(n.svis??{}).find(s=>s.ip)?.ip;};
/** VLAN of a host: its switch access port when wired, else the VLAN its SSID maps to on the AP it associated with. */
const vlanOfHost=(b:Board,h:Device,assoc?:WifiAssoc[]):number|undefined=>{
 const c=b.cables.find(x=>x.a.device===h.id||x.b.device===h.id);
 if(c){const o=c.a.device===h.id?c.b:c.a;const sw=b.devices.find(d=>d.id===o.device);if(sw?.kind==='switch'){const p=portProfile(sw,o.port);if(p.mode==='access')return p.vlan;}}
 if(!h.net?.wifi)return undefined;
 const w=(assoc??wifiAssociations(b)).find(a=>a.client.id===h.id);return w?.ap?w.vlan:undefined;
};
const allVlans=(b:Board)=>{const m=new Map<string,string>();for(const d of b.devices)for(const [id,name] of Object.entries(d.net?.vlans??{}))m.set(id,name);return m;};
const sample=<T,>(xs:T[],n=3)=>xs.slice(0,n);
const isSpineDev=(d:Device)=>/spine|fsw|minipack|9336c|7050cx|7368|backpack|super/i.test(`${d.name} ${d.modelKey??''} ${d.reference??''}`);
const isLeafDev=(d:Device)=>d.kind==='switch'&&!isSpineDev(d)&&/leaf|rsw|tor|wedge|93180|qfx5120|8325/i.test(`${d.name} ${d.modelKey??''} ${d.reference??''}`);
const neighborsOf=(b:Board,id:string)=>b.cables.flatMap(c=>c.a.device===id?[c.b.device]:c.b.device===id?[c.a.device]:[]);

function everyPcDhcp(b:Board):ObjectiveResult{
 const list=pcs(b);if(!list.length)return no('Add at least one PC.');
 const missing=list.filter(d=>!d.net?.lease);
 return missing.length?no(`${missing.length} of ${list.length} PC(s) have no DHCP lease: ${sample(missing).map(d=>d.name).join(', ')}. Set them to DHCP and run ipconfig /renew.`):ok(`All ${list.length} PC(s) got an address from DHCP.`);
}
function internet(b:Board):ObjectiveResult{
 const isp=ispDev(b),target=anyIp(isp);if(!isp||!target)return no('Connect an ISP / internet router (with an address) to your gateway.');
 const hs=b.devices.filter(d=>isHost(d)&&(d.net?.lease||d.net?.host?.ip));if(!hs.length)return no('No host has an IP address yet.');
 const bad=sample(hs).filter(h=>!reach(b,h.id,target));
 return bad.length?no(`${bad.map(h=>h.name).join(', ')} cannot reach the internet (${target}). Check the default route and NAT on the gateway.`):ok(`Hosts reach the internet (${target}).`);
}
function wifi(b:Board):ObjectiveResult{
 // an AP, or a Wi-Fi router whose built-in radio is the home's access point
 const aps=b.devices.filter(d=>d.kind==='ap'||(hasRadio(d)&&(d.net?.ssids??[]).length>0));if(!aps.length)return no('Add a wireless access point.');
 const dark=aps.filter(a=>!b.cables.some(c=>c.a.device===a.id||c.b.device===a.id));
 return dark.length?no(`${dark.map(a=>a.name).join(', ')} is not cabled to a switch.`):ok(`${aps.length} access point(s) connected.`);
}
const secured=(b:Board):ObjectiveResult=>{const ss=b.devices.flatMap(d=>((d.net as {ssids?:{name:string;security:string}[]}|undefined)?.ssids??[]));if(!ss.length)return no('Set up a Wi-Fi network (SSID) with WPA2 or WPA3.');const open=ss.filter(x=>x.security==='open');if(open.length)return no(`Wi-Fi ${open.map(x=>x.name).join(', ')} is open — use WPA2/WPA3 with a strong passphrase.`);
 const cli=gateways(b).filter(d=>!/^(ISP|MPLS-PE)/.test(d.name)&&flavorOf(d)!=='webui'&&!d.net?.enableSecret&&!(d.net?.users??[]).length);return cli.length?no(`${cli.map(d=>d.name).join(', ')} has no enable secret or admin user.`):ok(`Wi-Fi encrypted (${[...new Set(ss.map(x=>x.security.toUpperCase()))].join('/')}) and admin access protected.`);};
const saved=(b:Board):ObjectiveResult=>{const g=b.devices.filter(d=>(d.kind==='router'||d.kind==='firewall'||d.kind==='switch')&&d.net&&Object.keys(d.net).length&&!/^(ISP|MPLS-PE)/.test(d.name));const u=g.filter(d=>!d.net?.saved);return !g.length?no('Configure a device first.'):u.length?no(`Unsaved config on ${sample(u).map(d=>d.name).join(', ')}${u.length>3?` +${u.length-3}`:''} — copy running-config startup-config.`):ok('All configurations saved.');};
function vlans(min:number):(c:{board:Board})=>ObjectiveResult{return ({board:b})=>{const v=[...allVlans(b).keys()].filter(x=>x!=='1');return v.length>=min?ok(`${v.length} VLANs: ${v.slice(0,6).join(', ')}.`):no(`Create at least ${min} VLANs (e.g. USERS, VOICE, GUEST); found ${v.length}.`);};}
function guestIsolated(b:Board):ObjectiveResult{
 const assoc=wifiAssociations(b),vlan=(h:Device)=>vlanOfHost(b,h,assoc);
 // Guest VLAN: a VLAN named GUEST, or the VLAN of a guest SSID (Wi-Fi guests on home/campus networks).
 const guestSsid=b.devices.flatMap(d=>(d.net?.ssids??[]).filter(s=>/guest/i.test(s.name)));
 const gv=Number([...allVlans(b)].find(([,n])=>/guest/i.test(n))?.[0]??guestSsid[0]?.vlan??NaN);
 if(!Number.isFinite(gv))return no('Create a GUEST VLAN (or a guest SSID mapped to its own VLAN).');
 const hosts=b.devices.filter(d=>isHost(d)&&d.kind!=='ap');
 const guests=hosts.filter(d=>vlan(d)===gv),lan=hosts.filter(d=>{const v=vlan(d);return v!==undefined&&v!==gv&&ipOf(d);});
 if(!guests.length){const failed=assoc.filter(a=>!a.ap&&/guest/i.test(a.ssid));return no(failed.length?`${failed[0].client.name} cannot join Wi-Fi "${failed[0].ssid}": ${failed[0].reason}.`:`Put a guest device in VLAN ${gv} — a wired access port or the guest SSID.`);}
 if(!lan.length)return no('Add a LAN host to test against.');
 const g=guests[0],how=g.net?.wifi&&!b.cables.some(x=>x.a.device===g.id||x.b.device===g.id)&&!/wi-?fi/i.test(g.name)?` (Wi-Fi "${g.net.wifi.ssid}")`:g.net?.wifi&&!b.cables.some(x=>x.a.device===g.id||x.b.device===g.id)?` on "${g.net.wifi.ssid}"`:'';
 const leak=sample(lan).filter(h=>reach(b,g.id,ipOf(h)!));
 if(leak.length)return no(`${g.name}${how} (guest) can reach ${leak.map(h=>h.name).join(', ')} on the LAN — block guest → LAN with an ACL or firewall zone.`);
 const isp=anyIp(ispDev(b));if(isp&&!reach(b,g.id,isp))return no(`${g.name}${how} is isolated but has no internet — guests should still browse.`);
 return ok(`${g.name}${how} cannot reach the LAN${isp?' but can reach the internet':''}.`);
}
const firewallPresent=(b:Board):ObjectiveResult=>{const ug=b.devices.find(d=>d.kind==='router'&&(d.net as {unifi?:{rules?:unknown[];networks?:unknown[]}}|undefined)?.unifi);if(ug)return ok(`${ug.name} is a UniFi gateway: its zone-based firewall and NAT protect every network.`);const f=b.devices.filter(d=>d.kind==='firewall');if(!f.length)return no('Add a firewall at the internet edge.');const cfg=f.some(d=>Object.values(d.net?.ifaces??{}).some(i=>(i as {zone?:string}).zone||(i as {aclIn?:string}).aclIn||i.nat)||d.net?.nat||d.net?.acls);return cfg?ok(`${f[0].name} filters traffic between zones.`):no(`${f[0].name} has no zones, NAT or ACLs configured yet.`);};
function ospfFull(b:Board):ObjectiveResult{
 const rs=b.devices.filter(d=>d.net?.ospf);if(rs.length<2)return no('Run OSPF on at least two routers / L3 switches.');
 const lonely=rs.filter(d=>{const n=ospfNeighborsFor(b,d.id);return !n.length||n.some(x=>x.state!=='FULL'&&x.role!=='DROTHER');});
 return lonely.length?no(`${sample(lonely).map(d=>d.name).join(', ')} has no FULL OSPF neighbor — check areas, subnets and network statements.`):ok(`${rs.length} OSPF routers, all adjacencies FULL.`);
}
function hsrp(b:Board):ObjectiveResult{
 const groups=new Map<string,string[]>();
 for(const d of b.devices){const n=d.net as {standby?:Record<string,unknown>;svis?:Record<string,{standby?:Record<string,unknown>}>;ifaces?:Record<string,{standby?:Record<string,unknown>}>}|undefined;if(!n)continue;
  const add=(scope:string,g?:Record<string,unknown>)=>{for(const k of Object.keys(g??{})){const key=`${scope}:${k}`;groups.set(key,[...(groups.get(key)??[]),d.name]);}};
  add('dev',n.standby);for(const [v,s] of Object.entries(n.svis??{}))add(`vlan${v}`,s.standby);for(const [p,s] of Object.entries(n.ifaces??{}))add(`if`,s.standby);}
 const pair=[...groups].find(([,ds])=>new Set(ds).size>=2);
 return pair?ok(`HSRP group ${pair[0].split(':')[1]} shared by ${[...new Set(pair[1])].join(' and ')}.`):no('Configure an HSRP (standby) group on two distribution switches so the gateway survives one failing.');
}
function idfs(b:Board):ObjectiveResult{const sw=b.devices.filter(d=>d.kind==='switch');const access=sw.filter(s=>b.devices.some(h=>isHost(h)&&neighborsOf(b,h.id).includes(s.id)));return access.length>=2?ok(`${access.length} access (IDF) switches serving users.`):no(`Build at least two IDF access switches with users on them; found ${access.length}.`);}
function wifiPlan(b:Board):ObjectiveResult{const aps=b.devices.filter(d=>d.kind==='ap');const ssids=b.devices.flatMap(d=>((d.net as {ssids?:{name:string}[]}|undefined)?.ssids??[]).map(s=>s.name));return aps.length<2?no(`Plan Wi-Fi coverage with at least two APs; found ${aps.length}.`):!ssids.length?no('Map SSIDs (e.g. CORP, GUEST) to VLANs.'):ok(`${aps.length} APs, SSIDs ${[...new Set(ssids)].join(', ')}.`);}
function multiSite(b:Board):ObjectiveResult{const s=b.sites??[];const hq=s.filter(x=>['campus','enterprise','commercial'].includes(x.kind)),br=s.filter(x=>x.kind==='branch');if(hq.length&&br.length)return ok(`${hq.length} campus/HQ site(s) and ${br.length} branch(es).`);
 const brR=b.devices.filter(d=>(d.kind==='router'||d.kind==='firewall')&&/branch|\bbr\d|-br-/i.test(d.name));return brR.length?ok(`Branch router(s): ${sample(brR).map(d=>d.name).join(', ')} (draw the sites in World to place them on the map).`):no('Lay out a campus/HQ and at least one branch (World / sites), or add a branch router.');}
function wanRouting(b:Board):ObjectiveResult{
 const routers=b.devices.filter(d=>(d.kind==='router'||d.net?.ipRouting)&&!/^(ISP)/.test(d.name));if(routers.length<3)return no(`An enterprise WAN needs routers at HQ and branches; found ${routers.length}.`);
 const lans=new Set<string>();for(const r of routers)for(const rt of routesFor(b,r.id))if(rt.code==='C'&&rt.mask==='255.255.255.0')lans.add(rt.prefix);
 const missing:string[]=[];for(const r of routers){const have=new Set(routesFor(b,r.id).filter(x=>x.code!=='L').map(x=>x.prefix));const def=have.has('0.0.0.0');for(const l of lans)if(!have.has(l)&&!def){missing.push(`${r.name}→${l}`);break;}}
 return missing.length?no(`Not every site can route to every LAN: ${sample(missing).join(', ')}. Use OSPF/BGP over the WAN.`):ok(`${routers.length} routers know all ${lans.size} LANs.`);
}
function spineLeaf(b:Board):ObjectiveResult{
 const spines=b.devices.filter(d=>d.kind==='switch'&&isSpineDev(d)),leaves=b.devices.filter(isLeafDev);
 if(spines.length<2||leaves.length<2)return no(`Spine/leaf needs ≥2 spines and ≥2 leaves; found ${spines.length} spines, ${leaves.length} leaves.`);
 const partial=leaves.filter(l=>!spines.every(s=>neighborsOf(b,l.id).includes(s.id)));
 return partial.length?no(`${sample(partial).map(l=>l.name).join(', ')} is not cabled to every spine.`):ok(`${leaves.length} leaves × ${spines.length} spines, full mesh.`);
}
function bgpUp(b:Board):ObjectiveResult{
 const sp=b.devices.filter(d=>d.net?.bgp&&d.net.bgp.neighbors.length);if(sp.length<2)return no('Run eBGP between leaves and spines.');
 const down:string[]=[];for(const d of sp){let rows:{peer:string;state:string}[]=[];try{rows=bgpNeighbors(b,d.id);}catch{rows=[];}for(const r of rows)if(r.state!=='Established'){down.push(`${d.name}↔${r.peer}`);}}
 return down.length?no(`BGP sessions not established: ${sample(down).join(', ')}${down.length>3?` +${down.length-3}`:''}.`):ok(`All BGP sessions on ${sp.length} switches established.`);
}
function dcSite(b:Board){return (b.sites??[]).find(s=>s.kind==='datacenter'&&s.dc);}
function pullList(b:Board):ObjectiveResult{
 const s=dcSite(b);if(!s)return no('Create a data-center site and floor plan (Data Center → construction).');
 const rows=cableSchedule(b,s.id).rows.length,issues=cablingIssues(b,s.id).filter(i=>i.severity!=='info');
 return !rows?no('The structured-cabling pull list is empty — cable the racks through patch panels.'):issues.length?no(`${issues.length} structured-cabling issue(s) remain (see Data Center → Cabling).`):ok(`Pull list complete: ${rows} runs, no issues.`);
}
function pue(b:Board):ObjectiveResult{
 const s=dcSite(b);if(!s)return no('Create a data-center site with power and cooling.');
 const f=dcimTelemetry(b,s.id,{t:14*3600}).facility;if(!f.itKW)return no('No IT load is drawing power yet.');
 return f.pue<1.5?ok(`PUE ${f.pue.toFixed(2)} at 14:00 (target < 1.5).`):no(`PUE is ${f.pue.toFixed(2)}; get it under 1.5 (containment, economiser, efficient UPS, raise supply temperature).`);
}
function gpus(b:Board):ObjectiveResult{const h=b.devices.filter(isGpuHost);return h.length>=2?ok(`${h.length} GPU hosts racked.`):no(`Rack at least two GPU hosts (GB300 trays); found ${h.length}.`);}
function roce(b:Board):ObjectiveResult{const fab=b.devices.filter(d=>d.kind==='switch'&&b.cables.some(c=>{const me=c.a.device===d.id?c.a:c.b.device===d.id?c.b:undefined;if(!me)return false;const o=me===c.a?c.b:c.a;const od=b.devices.find(x=>x.id===o.device);return !!od&&isGpuHost(od)&&nicPorts(od).includes(o.port);}));
 if(!fab.length)return no('Cable the GPU NICs to a backend (RoCE) fabric.');const bad=fab.filter(d=>!pfcOn(d)||!ecnOn(d));return bad.length?no(`Lossless RoCE needs PFC (priority 3) and ECN: missing on ${sample(bad).map(d=>d.name).join(', ')}.`):ok(`PFC + ECN on ${fab.length} backend switch(es).`);}
function aiJobOk(b:Board):ObjectiveResult{let r;try{r=aiJob(b,{sizeMB:256});}catch(e){return no(String(e));}return !r.ok?no(`The AI job fails: ${r.reason}.`):r.bottleneck.kind==='fabric'?no(`The job runs but the fabric is the bottleneck: ${r.bottleneck.detail}`):ok(`AI all-reduce runs; bottleneck: ${r.bottleneck.kind} (${r.bottleneck.detail}).`);}

const proc=(id:string,label:string,why:string,filter?:(b:Board)=>Board):CareerObjective=>({id:`proc-${id}`,label,why,procedure:id,check:({board})=>{const r=checkProcedure(id,{board:filter?filter(board):board});return r??no('Nothing to check yet for this procedure — build the hardware first.');}});
/** Only the network uplinks (no host cables) — what a technician must label at minimum. */
const uplinksOnly=(b:Board):Board=>({...b,cables:b.cables.filter(c=>{const a=b.devices.find(d=>d.id===c.a.device),z=b.devices.find(d=>d.id===c.b.device);return !!a&&!!z&&!isHost(a)&&!isHost(z);})});
const rackGear=(b:Board):Board=>({...b,devices:b.devices.filter(d=>['switch','router','firewall'].includes(d.kind)&&!/^(ISP|MPLS-PE)/.test(d.name)&&!/carrier|ont/i.test(d.name))});

// ---------------------------------------------------------------- drills (board fallbacks)
const firstCable=(b:Board,pred:(c:Board['cables'][number])=>boolean)=>b.cables.find(pred);
const unplugWhere=(b:Board,pred:(c:Board['cables'][number])=>boolean):Board|undefined=>{const c=firstCable(b,pred);return c?{...b,cables:b.cables.filter(x=>x.id!==c.id)}:undefined;};
const devBy=(b:Board,id:string)=>b.devices.find(d=>d.id===id);
const DRILL_UPLINK=(b:Board)=>unplugWhere(b,c=>{const a=devBy(b,c.a.device),z=devBy(b,c.b.device);return !!a&&!!z&&a.kind!=='workstation'&&z.kind!=='workstation'&&(gateways(b).includes(a)||gateways(b).includes(z));});

/** Apply a level's failure drill: uses rt.inject when the engine has it, else the board fallback. */
export function startDrill(board:Board,rt:NetRuntime|undefined,level:CareerLevel):{board:Board;injected:'runtime'|'board'|'none'}{
 const inj=(rt as unknown as {inject?:(b:Board,cause:string)=>Board|{board?:Board}|void})?.inject;
 if(typeof inj==='function'){try{const r=inj.call(rt,board,level.drill.cause);const nb=r&&'devices' in (r as Board)?r as Board:(r as {board?:Board}|undefined)?.board;return {board:nb??board,injected:'runtime'};}catch{/* fall through */}}
 const nb=level.drill.breakBoard(board);return nb?{board:nb,injected:'board'}:{board,injected:'none'};
}

// ---------------------------------------------------------------- levels
const P='M12 2l2.9 6.3 6.9.7-5.2 4.6 1.5 6.8L12 17l-6.1 3.4 1.5-6.8L2.2 9l6.9-.7z';
export const CAREER_LEVELS:CareerLevel[]=[
 {id:'home',n:1,title:'Home network',role:'Home network installer',summary:'Build a home network from the box: modem/router, a switch, Wi-Fi, PCs that get addresses automatically and reach the internet.',
  start:{kind:'planner',tier:'home',unconfigured:true},
  objectives:[
   {id:'internet',label:'Every device reaches the internet',why:'The router\'s default route and NAT carry home traffic to the ISP.',check:({board})=>internet(board)},
   {id:'dhcp',label:'Every PC gets its address from DHCP',why:'Nobody types IP addresses at home — the router hands them out.',check:({board})=>everyPcDhcp(board)},
   {id:'wifi',label:'Wi-Fi access point connected',why:'Phones and laptops join over Wi-Fi.',check:({board})=>wifi(board)},
   {id:'secure',label:'Wi-Fi encrypted and admin access protected',why:'Open Wi-Fi and default passwords are the #1 way home networks are taken over.',check:({board})=>secured(board)},
   {id:'saved',label:'Configuration saved',why:'A power cut must not erase your work.',check:({board})=>saved(board)},
   proc('copper','Procedure: patch and test copper (T568B) — every copper link up','Real installs are terminated to T568B and tested before devices are patched.'),
  ],
  concepts:[{label:'Cables and link lights',skill:'cabling',exercise:'cable-small-office'},{label:'Device anatomy',skill:'hardware',exercise:'meet-your-switch'},{label:'First boot',skill:'management',exercise:'first-boot'},{label:'DHCP',skill:'services',exercise:'dhcp-relay'},{label:'OSI layers',exercise:'seven-layers'}],
  drill:{title:'The internet is down',scenario:'The cable between the router and the ISP gets unplugged.',cause:'link-down:wan',look:'Every PC loses the internet but can still reach each other.',fix:'Find the dark WAN port (amber/off LED) and reconnect it.',breakBoard:b=>{const isp=ispDev(b);return isp?unplugWhere(b,c=>c.a.device===isp.id||c.b.device===isp.id):DRILL_UPLINK(b);}},
  quiz:['dhcp','gateway','cabling','save-config'],badge:{id:'home-installer',name:'Home installer',icon:P},
  next:'Your neighbour runs a small office and liked your work. Next: segment a business network with VLANs, a firewall and a guest Wi-Fi.'},
 {id:'small-business',n:2,title:'Small business',role:'IT generalist',summary:'An office of 20–50 people: separate staff, voice and guest traffic with VLANs, protect the edge with a firewall and keep guests off the LAN.',
  start:{kind:'planner',tier:'small-business',unconfigured:true},
  objectives:[
   {id:'vlans',label:'At least 3 VLANs (users, voice, guest)',why:'Separate broadcast domains limit noise and blast radius.',check:vlans(3)},
   {id:'dhcp',label:'Every PC gets DHCP in its VLAN',why:'One DHCP scope per VLAN, relayed by the gateway.',check:({board})=>everyPcDhcp(board)},
   {id:'guest',label:'Guests cannot reach the LAN (but can browse)',why:'Visitors\' devices must never see company systems.',check:({board})=>guestIsolated(board)},
   {id:'firewall',label:'Firewall filters the internet edge',why:'Stateful inspection and NAT protect the office.',check:({board})=>firewallPresent(board)},
   {id:'internet',label:'Staff reach the internet',why:'Business runs on cloud apps.',check:({board})=>internet(board)},
   proc('rack-mount','Procedure: rack-mount the switch, router and firewall','Network gear lives in a rack at a planned U position, grounded and secured.',rackGear),
  ],
  concepts:[{label:'VLANs and access ports',skill:'vlans',exercise:'vlans-access'},{label:'Trunks',skill:'vlans',exercise:'trunk-native'},{label:'Inter-VLAN routing',skill:'routing',exercise:'router-on-a-stick'},{label:'ACLs',skill:'security',exercise:'acl-extended'},{label:'NAT/PAT',skill:'services',exercise:'nat-pat'}],
  drill:{title:'A trunk loses a VLAN',scenario:'Someone edits the switch uplink and removes the voice VLAN from the trunk.',cause:'trunk-prune',look:'Phones lose service; PCs still work. show interfaces trunk shows the VLAN missing.',fix:'Add the VLAN back: switchport trunk allowed vlan add <id>.',
   breakBoard:b=>{for(const d of b.devices){for(const [p,pp] of Object.entries(d.portProfiles??{}))if(pp.mode==='trunk'&&pp.allowed.length>1)return {...b,devices:b.devices.map(x=>x.id===d.id?{...x,portProfiles:{...x.portProfiles,[p]:{mode:'trunk',allowed:pp.allowed.slice(0,-1)}}}:x)};}return undefined;}},
  quiz:['vlan','trunk','acl','nat'],badge:{id:'it-generalist',name:'IT generalist',icon:P},
  next:'The company moved into a 4-storey building. Next: an IDF on every floor, OSPF in the core, a redundant gateway and a Wi-Fi plan.'},
 {id:'commercial',n:3,title:'Commercial building',role:'Network engineer',summary:'A multi-floor building: access switches in IDFs, a routed core with OSPF, HSRP gateways that survive a failure and planned Wi-Fi.',
  start:{kind:'planner',tier:'commercial',unconfigured:true},
  objectives:[
   {id:'idf',label:'At least two IDF access switches with users',why:'Each floor has its own wiring closet.',check:({board})=>idfs(board)},
   {id:'ospf',label:'OSPF neighbours FULL across the core',why:'Dynamic routing reconverges on its own when links fail.',check:({board})=>ospfFull(board)},
   {id:'hsrp',label:'Redundant gateway (HSRP) on two switches',why:'Hosts keep one gateway address even if a distribution switch dies.',check:({board})=>hsrp(board)},
   {id:'wifi',label:'Wi-Fi plan: ≥2 APs and SSIDs mapped to VLANs',why:'Coverage on every floor, guests on their own VLAN.',check:({board})=>wifiPlan(board)},
   {id:'dhcp',label:'Every PC gets DHCP',why:'Relayed from the core to a central server.',check:({board})=>everyPcDhcp(board)},
   proc('dress','Procedure: dress and label every uplink at both ends','In a building with many closets, unlabelled uplinks turn every fault into a hunt.',uplinksOnly),
  ],
  concepts:[{label:'Spanning tree',skill:'stp',exercise:'stp-root-portfast'},{label:'EtherChannel',skill:'etherchannel',exercise:'etherchannel-lacp'},{label:'L3 switching',skill:'routing',exercise:'l3-switch-svi'},{label:'OSPF',skill:'ospf',exercise:'ospf-single-area'},{label:'DHCP relay',skill:'services',exercise:'dhcp-relay'}],
  drill:{title:'A distribution switch fails',scenario:'One distribution switch loses power.',cause:'power-off:distribution',look:'HSRP fails over; OSPF reconverges; users barely notice if redundancy is right.',fix:'Power it back on; confirm HSRP preempts and OSPF neighbours return to FULL.',
   breakBoard:b=>{const d=b.devices.find(x=>x.kind==='switch'&&(x.net as {svis?:Record<string,{standby?:unknown}>}|undefined)?.svis&&Object.values((x.net as {svis:Record<string,{standby?:unknown}>}).svis).some(s=>s.standby))??b.devices.find(x=>x.kind==='switch'&&x.net?.ospf);return d?{...b,devices:b.devices.map(x=>x.id===d.id?{...x,power:false}:x)}:undefined;}},
  quiz:['ospf','stp','etherchannel','routing'],badge:{id:'network-engineer',name:'Network engineer',icon:P},
  next:'Head office is buying two more companies. Next: a campus plus branches joined over a WAN.'},
 {id:'enterprise',n:4,title:'Enterprise campus + branches',role:'Senior network engineer',summary:'A campus and remote branches: a routed WAN, every site reaching every LAN, central security and services.',
  start:{kind:'planner',tier:'enterprise',unconfigured:true},
  objectives:[
   {id:'sites',label:'Campus/HQ and at least one branch site',why:'Enterprises are many sites run as one network.',check:({board})=>multiSite(board)},
   {id:'wan',label:'Every router can route to every LAN',why:'OSPF/BGP over the WAN makes all sites reachable.',check:({board})=>wanRouting(board)},
   {id:'firewall',label:'Firewall at the internet edge',why:'Central security policy for all sites.',check:({board})=>firewallPresent(board)},
   {id:'dhcp',label:'Every PC gets DHCP (relayed to central servers)',why:'Branches use ip helper-address to reach HQ DHCP.',check:({board})=>everyPcDhcp(board)},
   {id:'saved',label:'All configurations saved',why:'Change control: nothing lives only in RAM.',check:({board})=>saved(board)},
   proc('first-boot','Procedure: first boot every device (console, setup, base config)','Every branch device is brought up the same way before it joins the WAN.'),
  ],
  concepts:[{label:'Static and default routes',skill:'routing',exercise:'static-routes'},{label:'OSPF',skill:'ospf',exercise:'ospf-single-area'},{label:'Troubleshooting',skill:'troubleshooting',exercise:'ts-host-gateway'},{label:'Secure management',skill:'management',exercise:'secure-ssh'},{label:'Traffic & voice',skill:'traffic',exercise:'traffic-voice'}],
  drill:{title:'A WAN circuit drops',scenario:'The carrier link to a branch goes down.',cause:'link-down:wan-branch',look:'That branch loses HQ services; other sites keep working. Routing withdraws its prefix.',fix:'Restore the circuit, or add a second WAN path so routing fails over.',breakBoard:b=>DRILL_UPLINK(b)},
  quiz:['static-route','ospf','dhcp','acl'],badge:{id:'senior-engineer',name:'Senior network engineer',icon:P},
  next:'Your company is building its own data center. Next: spine/leaf, BGP, structured cabling, power and cooling.'},
 {id:'data-center',n:5,title:'Data center',role:'Data center network engineer',summary:'A spine/leaf fabric with eBGP and ECMP in a real data hall: structured cabling, A/B power and efficient cooling.',
  start:{kind:'planner',tier:'data-center',unconfigured:true},
  objectives:[
   {id:'spine-leaf',label:'Every leaf cabled to every spine',why:'Any-to-any in two hops with equal-cost paths.',check:({board})=>spineLeaf(board)},
   {id:'bgp',label:'All BGP sessions established',why:'eBGP per link is how Meta-style fabrics route.',check:({board})=>bgpUp(board)},
   {id:'pull-list',label:'Structured-cabling pull list complete',why:'Every run labelled, patched and documented before go-live.',check:({board})=>pullList(board)},
   {id:'pue',label:'PUE below 1.5',why:'Every watt of overhead costs money and carbon.',check:({board})=>pue(board)},
   proc('pdu','Procedure: A/B power — PSU 1 on PDU A, PSU 2 on PDU B','A data hall must survive losing a whole power feed.'),
  ],
  concepts:[{label:'Rack and stack',skill:'racking',exercise:'rack-and-stack'},{label:'Optics',skill:'optics',exercise:'optics-101'},{label:'Patch panels',skill:'cabling',exercise:'patch-panel-cabling'},{label:'ECMP and plane failure',skill:'datacenter',exercise:'dc-ecmp-plane-failure'},{label:'Power and airflow',skill:'power',exercise:'dc-rack-power'},{label:'RSW bring-up',skill:'datacenter',exercise:'dc-rsw-bringup'}],
  drill:{title:'A spine loses power',scenario:'One spine switch fails.',cause:'power-off:spine',look:'Leaves lose one ECMP path; traffic keeps flowing at reduced capacity.',fix:'Restore the spine; verify every leaf is back to full ECMP.',
   breakBoard:b=>{const s=b.devices.find(d=>d.kind==='switch'&&isSpineDev(d));return s?{...b,devices:b.devices.map(x=>x.id===s.id?{...x,power:false}:x)}:undefined;}},
  quiz:['optics','routing','hardware','cabling'],badge:{id:'dc-engineer',name:'Data center engineer',icon:P},
  next:'The business wants to train its own AI models. Final level: build a GB300 AI pod with a lossless RoCE fabric.'},
 {id:'ai-pod',n:6,title:'AI pod',role:'AI infrastructure engineer',summary:'GB300 NVL72 racks with liquid cooling, a lossless RoCE backend fabric and a distributed training job that is not held back by the network.',
  start:{kind:'preset',id:'gb300-pod'},
  objectives:[
   {id:'gpus',label:'At least two GPU hosts racked',why:'Training spreads across many GPUs.',check:({board})=>gpus(board)},
   {id:'roce',label:'Lossless RoCE: PFC + ECN on the backend fabric',why:'Collective traffic collapses if packets are dropped.',check:({board})=>roce(board)},
   {id:'job',label:'AI all-reduce runs without a fabric bottleneck',why:'Job completion time is the metric that matters.',check:({board})=>aiJobOk(board)},
   proc('optic','Procedure: inspect, clean and seat every optic — all optical links up','At 400–800G a single dirty connector drops a link and stalls the whole job.'),
  ],
  concepts:[{label:'Data center fabric',skill:'datacenter',exercise:'dc-rsw-bringup'},{label:'Traffic & capacity',skill:'traffic',exercise:'traffic-bottleneck'},{label:'Power and cooling',skill:'power',exercise:'dc-orv3-rack'},{label:'FBOSS operations',skill:'datacenter',exercise:'dc-fboss-dark-optic'}],
  drill:{title:'A backend link fails mid-job',scenario:'One GPU NIC link to the backend fabric goes dark.',cause:'link-down:gpu-nic',look:'The job slows: the slowest rank sets the pace. The AI job panel names the bottleneck.',fix:'Replace the optic/cable; job completion time returns to normal.',
   breakBoard:b=>unplugWhere(b,c=>{const a=devBy(b,c.a.device),z=devBy(b,c.b.device);return !!a&&!!z&&((isGpuHost(a)&&z.kind==='switch')||(isGpuHost(z)&&a.kind==='switch'));})},
  quiz:['optics','traffic','hardware'].filter(t=>QUIZ[t]).concat(['routing']),badge:{id:'ai-infra',name:'AI infrastructure engineer',icon:P},
  next:'You have built networks from a living room to an AI cluster. Keep practising in the sandbox or replay any level for a perfect score.'},
];
const HANDS_ON:Record<CareerLevelId,[string,string]>={home:['patch-cord','Hands-on: patch cords'],'small-business':['desktop-shelf','Hands-on: rack & shelf'],commercial:['cable-managers','Hands-on: cable management'],enterprise:['console','Hands-on: console & first boot'],'data-center':['pdu','Hands-on: A/B power'],'ai-pod':['optic','Hands-on: optics']};
const HAND='M7 11V5a1.5 1.5 0 0 1 3 0v5m0-6a1.5 1.5 0 0 1 3 0v6m0-5a1.5 1.5 0 0 1 3 0v6m0-3a1.5 1.5 0 0 1 3 0v5c0 4-3 7-7 7h-1c-3 0-5-2-6-4l-2-4a1.5 1.5 0 0 1 2.6-1.5L7 13';
for(const l of CAREER_LEVELS){const [proc,name]=HANDS_ON[l.id];l.handsOn={procedure:proc,badge:{id:`hands-on-${l.id}`,name,icon:HAND}};}
export const careerLevel=(id:string)=>CAREER_LEVELS.find(l=>l.id===id);
/** Record a finished procedure walkthrough. `steps` are the ticked steps (all must be true); every level whose
    Hands-on procedure this is earns its Hands-on badge (optional — it never gates level completion). Pure. */
export function recordWalkthrough(p:CareerProgress,procedureId:string,steps:boolean[],total?:number,now=Date.now()):CareerProgress{
 const complete=steps.length>0&&steps.every(Boolean)&&(total===undefined||steps.length>=total);if(!complete)return p;void now;
 const levels={...(p.career?.levels??{})};
 for(const l of CAREER_LEVELS){if(l.handsOn?.procedure!==procedureId)continue;const r={...(levels[l.id]??{})};r.walkthroughs=[...new Set([...(r.walkthroughs??[]),procedureId])];r.handsOnBadge=l.handsOn.badge.id;levels[l.id]=r;}
 return {...p,career:{...(p.career??{}),levels}};
}
/** Whether a level's optional Hands-on badge is earned. */
export const handsOnEarned=(p:CareerProgress,id:CareerLevelId)=>Boolean(p.career?.levels?.[id]?.handsOnBadge);

// ---------------------------------------------------------------- status & progress
export type LevelStatus={level:CareerLevelId;objectives:{id:string;label:string;ok:boolean;detail:string}[];done:number;total:number;complete:boolean};
/** Evaluate a level's objectives against the board (pure; never warms the learner's runtime). */
export function levelStatus(board:Board,rt:NetRuntime|undefined,level:CareerLevel|CareerLevelId):LevelStatus{
 const L=typeof level==='string'?careerLevel(level):level;if(!L)throw new Error(`Unknown career level ${String(level)}`);
 const objectives=L.objectives.map(o=>{let r:ObjectiveResult;try{r=o.check({board,rt});}catch(e){r=no(`Could not evaluate: ${(e as Error).message}`);}return {id:o.id,label:o.label,ok:r.ok,detail:r.detail};});
 const done=objectives.filter(o=>o.ok).length;return {level:L.id,objectives,done,total:objectives.length,complete:done===objectives.length};
}
export type LevelRecord={startedAt?:number;completedAt?:number;objectives?:string[];drillPassed?:boolean;quizScore?:number;badge?:string;
 /** Build-guide steps done by "Do the rest for me" vs all guide steps (hands-on = total − assisted). */assistedSteps?:number;totalSteps?:number;
 /** Completed mostly by auto-run: the level is done (next level unlocks) but only the "guided" variant of the badge is shown. */guided?:boolean;
 /** Procedure walkthroughs completed (procedure ids) and the Hands-on badge once earned. */walkthroughs?:string[];handsOnBadge?:string};
export type CareerProgress=Progress&{career?:{current?:CareerLevelId;levels:Partial<Record<CareerLevelId,LevelRecord>>}};
const rec=(p:CareerProgress,id:CareerLevelId)=>p.career?.levels?.[id];
/** A level is unlocked when every earlier level is completed. */
export const isUnlocked=(p:CareerProgress,id:CareerLevelId)=>CAREER_LEVELS.filter(l=>l.n<careerLevel(id)!.n).every(l=>rec(p,l.id)?.completedAt!==undefined);
/** The level to play now: the first not completed (undefined when the whole career is done). */
export function nextLevel(p:CareerProgress):CareerLevel|undefined{return CAREER_LEVELS.find(l=>rec(p,l.id)?.completedAt===undefined);}
/** Merge an evaluation into progress (objectives met so far, completion + badge when every objective passes). Pure. */
/** Share of build-guide steps the learner must do themselves for the real badge (the rest may be auto-run). */
export const HANDS_ON_SHARE=0.5;
/** Start (or restart) a level: it becomes the current level and its objectives are scored live from now on. */
export function startLevel(p:CareerProgress,id:CareerLevelId,now=Date.now()):CareerProgress{
 const prev=rec(p,id)??{};const {assistedSteps:_a,totalSteps:_t,...rest}=prev;void _a;void _t;
 return {...p,career:{...(p.career??{levels:{}}),levels:{...(p.career?.levels??{}),[id]:{...rest,startedAt:now}},current:id}};
}
/** Whether a level's objectives should be checked against the board: only for the level whose build is loaded (started and current). */
export const levelLive=(p:CareerProgress,id:CareerLevelId)=>Boolean(rec(p,id)?.startedAt)&&p.career?.current===id;
/** Steps done by the learner vs total, when the guide reported them. */
export function byYou(p:CareerProgress,id:CareerLevelId):{done:number;total:number}|undefined{const r=rec(p,id);if(!r?.totalSteps)return;return {done:Math.max(0,r.totalSteps-(r.assistedSteps??0)),total:r.totalSteps};}
/** Real badge earned (not just the guided completion). */
export const badgeEarned=(p:CareerProgress,id:CareerLevelId)=>Boolean(rec(p,id)?.badge);
/** Notice to show when a level completes. */
/** End-of-level moment (LRN-2): what the learner did, the badge state, and the one-click next step. */
export type CompletionCard={level:CareerLevelId;title:string;body:string;badge?:{name:string;icon:string};guided:boolean;
 next?:{id:CareerLevelId;title:string;label:string;why:string};rebuild?:{label:string;why:string}};
export function completionCard(p:CareerProgress,id:CareerLevelId):CompletionCard{
 const L=careerLevel(id)!,r=rec(p,id),y=byYou(p,id),guided=!r?.badge,nx=CAREER_LEVELS.find(l=>l.n===L.n+1);
 const did=y?(y.done===y.total?`You did all ${y.total} steps yourself.`:y.done===0?`The app built it for you (${y.total} steps).`:`You did ${y.done} of ${y.total} steps yourself; the app did the rest.`):'';
 return {level:id,guided,title:guided?`${L.title} complete (guided)`:`${L.title} complete — badge earned`,
  body:[did,guided?`Rebuild it hands-on to earn the "${L.badge.name}" badge.`:`Badge: ${L.badge.name}.`,nx?L.next:''].filter(Boolean).join(' '),
  ...(guided?{}:{badge:{name:L.badge.name,icon:L.badge.icon}}),
  ...(nx?{next:{id:nx.id,title:nx.title,label:`Next: ${nx.title} ▸ Start level`,why:nx.summary}}:{}),
  ...(guided?{rebuild:{label:'Rebuild hands-on for the badge',why:`Replay ${L.title} and do at least ${Math.round(HANDS_ON_SHARE*100)} % of the steps yourself.`}}:{})};
}
export function completionNotice(p:CareerProgress,id:CareerLevelId):string{
 const L=careerLevel(id)!,r=rec(p,id),y=byYou(p,id);
 const nx=CAREER_LEVELS.find(l=>l.n===L.n+1),nt=nx?` Next: ${nx.title}.`:'';
 if(r?.badge)return `🎉 Level complete: ${L.title} — badge "${L.badge.name}" earned${y?` (${y.done} of ${y.total} steps done by you)`:''}.${nt}`;
 return `Level complete (guided): ${L.title}${y?` — ${y.done} of ${y.total} steps done by you`:''}. Rebuild it hands-on to earn the "${L.badge.name}" badge.${nt}`;
}
/** Record progress. `assistedSteps`/`totalSteps` come from the build guide (steps finished by "Do the rest for me" OR a step's own
    "Do it for me" vs all steps):
    completing with fewer than HANDS_ON_SHARE of the steps done by hand completes the level as "guided" without the badge; a later
    hands-on completion upgrades it. */
export function recordLevel(p:CareerProgress,status:LevelStatus,o:{now?:number;drillPassed?:boolean;quizScore?:number;assistedSteps?:number;totalSteps?:number;
 /** The build guide's key verify steps pass on the board (planner/guide.ts guideVerified). false = not complete yet, however many objectives pass. */verified?:boolean}={}):CareerProgress{
 const L=careerLevel(status.level)!,prev=rec(p,L.id)??{},now=o.now??Date.now();
 const objectives=[...new Set([...(prev.objectives??[]),...status.objectives.filter(x=>x.ok).map(x=>x.id)])];
 const r:LevelRecord={...prev,startedAt:prev.startedAt??now,objectives,...(o.drillPassed!==undefined?{drillPassed:prev.drillPassed||o.drillPassed}:{}),...(o.quizScore!==undefined?{quizScore:Math.max(prev.quizScore??0,o.quizScore)}:{}),
  ...(o.totalSteps!==undefined?{totalSteps:o.totalSteps,assistedSteps:Math.min(o.totalSteps,o.assistedSteps??0)}:{})};
 const handsOn=!r.totalSteps||(r.totalSteps-(r.assistedSteps??0))/r.totalSteps>=HANDS_ON_SHARE;
 const complete=status.complete&&o.verified!==false;
 if(complete){if(!r.completedAt)r.completedAt=now;if(handsOn){r.badge=L.badge.id;delete r.guided;}else if(!r.badge)r.guided=true;}
 const levels={...(p.career?.levels??{}),[L.id]:r};
 const nx=CAREER_LEVELS.find(l=>levels[l.id]?.completedAt===undefined);
 const current=complete?nx?.id:(p.career?.current??L.id);
 return {...p,career:{levels,...(current?{current}:{})}};
}
/** 3 deterministic quiz questions for a level (rotate with seed). */
export function levelQuiz(level:CareerLevel|CareerLevelId,seed=0):QuizQuestion[]{
 const L=typeof level==='string'?careerLevel(level)!:level;const pool=L.quiz.flatMap(t=>QUIZ[t]??[]);if(!pool.length)return [];
 const out:QuizQuestion[]=[];for(let i=0;out.length<Math.min(3,pool.length);i++){const q=pool[(seed+i*3)%pool.length];if(!out.includes(q))out.push(q);if(i>pool.length*3)break;}return out;
}

/* v37 (LRN-4): level-appropriate gear in the device tray. Each level adds to the previous one; "Show all" in the tray lifts the
   filter. Model keys are matched by pattern so new catalog entries of the same family appear automatically. */
const TRAY_LEVEL:Record<CareerLevelId,RegExp[]>={
 home:[/^(archer|nokia-g|udr7|ux7|ucg-|udm-pro$)/,/^usw-(lite|flex|ultra)/,/^(u6|u7)-/,/^(precision|optiplex|g5-)/,/^unmanaged/],
 'small-business':[/^(mx6|fpr-1|fortigate-(4|6|9|10)|udm-pro|ucg-)/,/^(usw-(pro|enterprise|aggregation)|ms120|c9200|ex2300|cx61|fs-1)/,/^(cw9166|ap-6|fap-|u6|u7)/,/^(cp-8|r660|r760|unvr|dl380)/,/^(cch-|cat6|hcm-|vcm-|blank-|shelf-|pdu-1u-nema)/],
 commercial:[/^(c9300|c9500|c9407|ex4|cx63|cx8|arista-72|arista-71|nexus-93)/,/^(c8300|mx204|pa-3|fortigate)/,/^(fhd-|mpo-|pdu-)/,/^opengear/],
 enterprise:[/./],
 'data-center':[/./],
 'ai-pod':[/./],
};
const LEVEL_ORDER:CareerLevelId[]=['home','small-business','commercial','enterprise','data-center','ai-pod'];
/** Is a catalog model appropriate for this level (the levels before it included)? Meta DC gear from data-center on, AI gear in the AI pod. */
export function levelTrayAllows(level:CareerLevelId|undefined,modelKey:string):boolean{
 if(!level)return true;const m=modelKey.replace(/^reference:/,'');const upto=LEVEL_ORDER.slice(0,LEVEL_ORDER.indexOf(level)+1);
 if(/^(gb300|sn5|q3400)/.test(m))return upto.includes('ai-pod');
 if(/^(wedge|minipack|backpack|yosemite|tioga|grand|bryce|orv3|arista-7368)/.test(m))return upto.includes('data-center');
 return upto.some(l=>TRAY_LEVEL[l].some(re=>re.test(m)));
}
/** Tray scope for a level (DeviceTray `scope` prop): undefined from enterprise on (everything fits). */
export const levelTray=(level:CareerLevelId|undefined)=>level&&['home','small-business','commercial'].includes(level)?{label:`${careerLevel(level)!.title} gear`,allows:(model:string)=>levelTrayAllows(level,model)}:undefined;
