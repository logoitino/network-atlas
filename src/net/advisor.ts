/* Next-best-action advisor: context-aware suggestions for the learner's current selection, following a
   natural build order (physical → identity → L2 → L3 → services → verify → save → improve). Reuses the
   Network Doctor for overlapping checks. Pure and deterministic. */
import type {Board,Device,Endpoint,CableType} from '../board.ts';
import {hiddenGiveaway} from './faults.ts';
import {mgmtOf} from './mgmt.ts';
import {broadcastFrom} from './topology.ts';
import {isPinned} from '../hardware.ts';
import {cliAccess} from '../cli/appliance.ts';
import {flavorOf} from '../cli/common.ts';
import {ports as boardPorts} from '../board.ts';
import {voiceOf} from './topology.ts';
import {at,ports,cableTypesForPair} from '../board.ts';
import {linkDetail,deviceOnline,withBoardCache} from '../hardware.ts';
import {plugCable} from '../liveGuide.ts';
import {portProfile} from '../switching.ts';
import type {NetRuntime,NetConfig,IfaceCfg} from './types.ts';
import {providerOwned} from './topology.ts';
import {buildCtx,deliver,ifName,isHostDev,isRouterDev,isL2Port,hostAddressOf,BCAST,type Ctx,type L3If} from './topology.ts';
import {diagnose,type Finding} from './doctor.ts';
import {buildPlan,borderSteps} from './build.ts';
import {isIp,ip2n,n2ip,netOf,sameNet,maskLen,broadcastOf} from './ip.ts';
import {runningConfig} from '../cli/ios.ts';

export type Advice={id:string;title:string;why:string;kind:'setup'|'fix'|'verify'|'learn'|'improve';priority:number;target:{device:string;port?:string};
 apply?:(b:Board)=>Board;link?:{a:Endpoint;b:Endpoint;type:CableType};cli?:{device:string;lines:string[]}[];verify?:{device:string;command:string}};
type A=Advice&{involves?:string[]};

const clone=(b:Board):Board=>JSON.parse(JSON.stringify(b));
const edit=(id:string,fn:(d:Device,b:Board)=>void)=>(b:Board)=>{const c=clone(b),d=c.devices.find(x=>x.id===id);if(d)fn(d,c);return c;};
const netOf_=(d:Device):NetConfig=>(d.net??=({} as NetConfig));
const ifc=(d:Device,p:string):IfaceCfg=>{const n=netOf_(d);n.ifaces??={};return (n.ifaces[p]??={});};
const short=(d:Device,p:string)=>ifName(d,p).replace(/^GigabitEthernet/,'Gi').replace(/^TenGigabitEthernet/,'Te');
const cut=(s:string,n=60)=>s.length<=n?s:s.slice(0,n-1)+'…';
const firstSentence=(s:string)=>{const m=/^(.+?[.!?])(\s|$)/.exec(s);return m?m[1]:s;};
const IDENTITY=/^(design:hostname|sec:enable-secret)/;

const shortNames=(t:string)=>t.replace(/TenGigabitEthernet/g,'Te').replace(/GigabitEthernet/g,'Gi').replace(/FastEthernet/g,'Fa');
function niceTitle(t:string){t=shortNames(t);const m=/^no shutdown (\S+)$/i.exec(t);if(m)return `Bring up ${m[1]} (no shutdown)`;return t.replace(/^./,c=>c.toUpperCase());}
function fromFinding(f:Finding):A{
 const pr=f.id.startsWith('phys:')&&f.severity!=='tip'?95:IDENTITY.test(f.id)?(f.id.startsWith('design:hostname')?40:39):f.severity==='error'?90:f.severity==='warning'?70:22;
 const kind:Advice['kind']=IDENTITY.test(f.id)?'setup':f.severity==='tip'?'improve':'fix';
 // the device that owns the change: the fix's CLI device (or a GUI fix's device), else the finding's port owner, else the first device
 const owner=f.fix?.cli?.[0]?.device??f.fix?.device??f.port?.device??f.devices[0]??'';const target=f.port&&f.port.device===owner?f.port:{device:owner};
 const secret=f.id.startsWith('sec:enable-secret');
 return {id:`doctor:${f.id}`,title:cut(secret?'Set enable secret (Ch@ngeMe-Lab1)':niceTitle(f.fix?.label??f.title)),why:secret?'Protects privileged mode; sets the placeholder secret Ch@ngeMe-Lab1 — change it to your own.':firstSentence(shortNames(f.detail)),kind,priority:pr,target,involves:f.devices,...(f.fix?{apply:f.fix.apply,...(f.fix.cli?{cli:f.fix.cli}:{})}:{})};
}

/** running-config text, memoised per device state (rendering it for every device on every edit dominated advisor time) */
const runMemo=new WeakMap<Device,{k:string;run:string;net?:unknown}>();
const heardMemo=new WeakMap<object,Map<string,ReturnType<typeof deliver>>>();
function runCfg(d:Device,pinned=false):string{{const m=runMemo.get(d);if(pinned&&m&&m.net===d.net)return m.run;} /* pinned (immutable) boards: identity is enough */
 const k=JSON.stringify([d.name,d.kind,d.modelKey,d.reference,d.disabled,d.portProfiles,d.net,d.vlan]);const m=runMemo.get(d);if(m&&m.k===k)return m.run;let run='';try{run=runningConfig(d);}catch{run='';}runMemo.set(d,{k,run,net:d.net});return run;}
const finishAdvice=(board:Board,list:Advice[])=>{const seen=new Set<string>(),gw=hiddenGiveaway(board);return list.flatMap(a=>{if(gw&&(gw.test(a.title)||gw.test(a.why??'')))return []; /* mystery fault: never hint at the cause */const m=forManagement(board,a);if(!m||seen.has(m.target.device+'|'+m.title)||(gw&&(gw.test(m.title)||gw.test(m.why??''))))return [];seen.add(m.target.device+'|'+m.title);return [m];});};
/** Advisor in sections for idle-time scheduling (build plan, cabling, L3, L2, hosts, verify, rank); same result as nextBestActions. */
export function nextBestActionsIncremental(board:Board,sel:{device?:string;port?:string;rt?:NetRuntime;limit?:number}={}):{next():{done:boolean;section?:string;value?:Advice[]}}{
 const g=nextSteps(board,sel);let fin:Advice[]|undefined;
 return {next(){if(fin)return {done:true,value:fin};const r=withBoardCache(board,()=>g.next());if(r.done){fin=withBoardCache(board,()=>finishAdvice(board,r.value));return {done:true,value:fin};}return {done:false,section:r.value};}};}
export function nextBestActions(board:Board,sel:{device?:string;port?:string;rt?:NetRuntime;limit?:number}={}):Advice[]{return withBoardCache(board,()=>finishAdvice(board,nextRaw(board,sel)));}
/** Controller- / web-managed gear (UniFi, Meraki, consumer routers) has no IOS CLI: drop IOS lines for it, verify with its
    own shell (`info`, `ip route`) or UI, and phrase show-command advice as the controller step. */
function forManagement(b:Board,a:Advice):Advice|undefined{
 const acc=(id?:string)=>{const d=id?b.devices.find(x=>x.id===id):undefined;return d&&d.kind!=='workstation'&&d.kind!=='server'&&d.kind!=='phone'?cliAccess(d):'cli';};
 const ui=(d:Device)=>{const t=mgmtOf(d)?.tool;return t==='UniFi Network'||!t?(flavorOf(d)==='unifi'||/^u\d|^uap|^u6/.test(String(d.modelKey??''))?'UniFi Network':t??'its web UI'):t;};
 const tgt=b.devices.find(x=>x.id===a.target.device);let out=a;
 if(tgt&&!['cli','shell'].includes(acc(tgt.id))){
  // UniFi / Meraki switches run RSTP with automatic edge ports: no PortFast / BPDU-guard knob to suggest
  if(/^improve:(portfast|bpdu)/.test(a.id))return undefined;
  if(providerOwned(tgt,b))return undefined; /* the carrier's ONT/router: nothing for us to configure or check there */
  // port names as the controller shows them ("Port 4"), never IOS names
  const pn=(p?:string)=>{if(!p)return '';const i=boardPorts(tgt).indexOf(p);return i>=0?`Port ${i+1}`:p;};
  {const names=boardPorts(tgt).flatMap(p=>[[ifName(tgt,p),pn(p)],[short(tgt,p),pn(p)]]).filter(([x])=>x&&/\d/.test(x)).sort((x,y)=>y[0].length-x[0].length);
   const fix=(t:string)=>{for(const [x,y] of names)if(t.includes(x))t=t.split(x).join(y);return t;};out={...out,title:fix(out.title),why:fix(out.why)};}
  if(a.target.port){const ios=short(tgt,a.target.port);const where=ui(tgt);const nmq=/\("([^"]+)"\)/.exec(out.title)?.[1];out={...out,title:/^improve:desc/.test(a.id)&&nmq?`Name ${pn(a.target.port)} "${nmq}" in ${where}`:out.title.split(ios).join(pn(a.target.port)),
   why:/^improve:desc/.test(a.id)?`Name the port in ${where} (Ports → ${pn(a.target.port)} → Name) so the uplink is obvious in the topology and alerts.`:out.why.split(ios).join(pn(a.target.port))};}}
 const IOSL=/^\s*(configure terminal|interface |ip (address|route|dhcp|nat|routing|helper)|no shutdown|switchport|spanning-tree|router |hostname |enable secret|line vty|username |crypto |show )/;
 const iosFor=(c:{device:string;lines:string[]})=>!['cli','shell'].includes(acc(c.device))&&c.lines.some(l=>IOSL.test(l));
 if(a.cli?.some(iosFor)){const keep=a.cli.filter(c=>!iosFor(c));out={...out,cli:keep.length?keep:undefined};}
 if(a.verify&&!['cli','shell'].includes(acc(a.verify.device))&&/^(show|display) /.test(a.verify.command)){const d=b.devices.find(x=>x.id===a.verify!.device)!;const fl=flavorOf(d) as string,sh=fl==='unifi'||(cliAccess(d)==='controller'&&/^u\d|^uap|^u6/.test(String(d.modelKey??'')));
  out=sh?{...out,verify:{device:d.id,command:d.kind==='router'||d.kind==='firewall'?'ip route':'info'}}:fl==='nvos'?{...out,verify:{device:d.id,command:'nv show interface'}}:(({verify:_v,...r})=>r)(out);}
 if(tgt&&!['cli','shell'].includes(acc(tgt.id))&&(/^verify:show-|^verify:/.test(a.id)||/`(show|display|nv show) [^`]+`/.test(a.why)||/(show (ip|vlan|interfaces|running)|configure terminal)/i.test(a.title))){const where=ui(tgt);
  const what=tgt.kind==='switch'?'port profiles and VLANs':tgt.kind==='ap'?'Wi-Fi networks (SSIDs)':'networks and interfaces';
  out={...out,title:a.id.startsWith('verify:')?`Check ${tgt.name}'s ${what} in ${where}`:a.title.replace(/(show [a-z ]+|configure terminal)/gi,`${where}`),
   why:`${tgt.name} is managed from ${where}, not an IOS-style CLI: ${where==='UniFi Network'?`Settings → Networks (and Ports for switches) shows each VLAN, subnet and DHCP range${cliAccess(tgt)==='controller'?'; in its shell `info` and `ip route` confirm the result':''}`:'its status page shows the WAN, LAN and connected clients'}.`};}
 return out;}
/** Physical-path advice (src/path/* registers here when it lands); built-in rules cover copper reach and down-shift. */
let pathAdvisor:((b:Board)=>Advice[])|undefined;
export function usePathAdvisor(fn:((b:Board)=>Advice[])|undefined){pathAdvisor=fn;}
function physicalAdvice(board:Board,c:Ctx):A[]{const out:A[]=[];
 for(const l of c.links){if(l.stack||l.wifi||l.cables.length!==1)continue;const r=l.reason??'';const m=/copper run of (\d+) m exceeds/.exec(r),ds=/beyond 55 m \((\d+) m\)/.exec(r);
  if(m||ds){const lenM=Number((m??ds)![1]),fibreA=ports(l.a.dev).some(p=>p.startsWith('Fo')),fibreB=ports(l.b.dev).some(p=>p.startsWith('Fo'));
   out.push({id:`path:copper-reach:${l.cables[0]}`,kind:'fix',priority:m?93:62,target:{device:l.a.dev.id,port:l.a.port},involves:[l.a.dev.id,l.b.dev.id],
    title:cut(m?`Replace the ${lenM} m copper run ${l.a.dev.name}–${l.b.dev.name} with fibre`:`Use Cat6A for the ${lenM} m run ${l.a.dev.name}–${l.b.dev.name}`),
    why:m?`Twisted-pair Ethernet is limited to 100 m; ${fibreA&&fibreB?`use OM4 multimode with 10GBASE-SR optics (up to 400 m)${lenM>400?' or OS2 single-mode with LR optics (10 km)':''}`:'add an intermediate switch or move the device within 100 m'}.`:`Cat6 carries 10GBASE-T only to 55 m; Cat6A reaches 100 m at 10 Gb/s.`});}
  if(!l.up&&/multimode|single-mode|singlemode|optic|reach|wavelength/i.test(r))out.push({id:`path:optic:${l.cables[0]}`,kind:'fix',priority:93,target:{device:l.a.dev.id,port:l.a.port},involves:[l.a.dev.id,l.b.dev.id],title:cut(`Fix the optic/fibre on ${l.a.dev.name}–${l.b.dev.name}`),why:firstSentence(r)});}
 if(pathAdvisor){try{for(const a of pathAdvisor(board))out.push(a);}catch{/* optional module */}}
 return out;}
function nextRaw(board:Board,sel:{device?:string;port?:string;rt?:NetRuntime;limit?:number}={}):Advice[]{const g=nextSteps(board,sel);for(;;){const r=g.next();if(r.done)return r.value;}}
function* nextSteps(board:Board,sel:{device?:string;port?:string;rt?:NetRuntime;limit?:number}={}):Generator<string,Advice[],void>{const pinnedB=isPinned(board);
 const c=buildCtx(board),out=new Map<string,A>(),add=(a:A)=>{if(!out.has(a.id))out.set(a.id,a);};
 const dg=diagnose(board,{rt:sel.rt});
 yield 'from-scratch build plan (facto';
 // ---- from-scratch build plan (factory-fresh boards, or boards built by the plan): ordered, per-vendor steps
 const plan=buildPlan(board);
 if(plan.active){const P=new Set(plan.design.provider.map(d=>d.id));
  const healthy=!dg.findings.some(f=>f.severity==='error')&&board.devices.filter(d=>isHostDev(d)&&!P.has(d.id)).every(h=>!!hostAddressOf(h).ip);
  const todo=plan.steps.filter(s=>!s.done);
  const list:A[]=[...physicalAdvice(board,c),...dg.findings.filter(f=>f.id.startsWith('phys:')&&f.severity!=='tip').map(fromFinding), /* tips (e.g. a 1G host in a 10G cage) never preempt the build */
   ...todo.map((s,i)=>{const opt=healthy&&(s.phase==='wifi'||s.phase==='mgmt');return {id:s.id,title:cut(shortNames(s.title),72),why:s.why,kind:(opt?'improve':'setup') as Advice['kind'],priority:opt?Math.min(55,s.priority):s.priority-i*0.001,target:{device:s.device,...(s.port?{port:s.port}:{})},apply:s.apply,cli:s.cli,verify:s.verify,involves:s.cli.map(x=>x.device)};})];
  const rel=(a:A)=>sel.device&&(a.target.device===sel.device||a.involves?.includes(sel.device))?1:0;
  list.sort((x,y)=>Math.round(y.priority)-Math.round(x.priority)||rel(y)-rel(x)||y.priority-x.priority);
  return list.slice(0,sel.limit??12).map(({involves:_i,...a})=>a);}
 for(const a of physicalAdvice(board,c))add(a);
 for(const f of dg.findings)add(fromFinding(f));
 for(const st of borderSteps(board))if(!st.done)add({id:st.id,title:cut(shortNames(st.title),72),why:st.why,kind:'setup',priority:st.priority,target:{device:st.device,...(st.port?{port:st.port}:{})},apply:st.apply,cli:st.cli,verify:st.verify,involves:st.cli.map(x=>x.device)});
 const allIfs=[...c.ifs.values()].flat(),used=new Set(allIfs.map(i=>i.ip).filter(Boolean) as string[]);
 const freeIn=(net:string,mask:string,from=10)=>{const base=ip2n(netOf(net,mask)),bc=ip2n(broadcastOf(net,mask));for(let n=base+from;n<bc;n++){const ip=n2ip(n);if(!used.has(ip))return ip;}for(let n=base+2;n<bc;n++){const ip=n2ip(n);if(!used.has(ip))return ip;}};
 const hosts=board.devices.filter(isHostDev);
 const nicOf=(h:Device)=>c.ifs.get(h.id)?.[0];
 const hbm=heardMemo.get(c)??new Map<string,ReturnType<typeof deliver>>();heardMemo.set(c,hbm); /* per topology revision */
 const heardBy=(i:L3If)=>{if(!i.up)return [];const k=i.key+'|'+i.ip;let r=hbm.get(k);if(!r){r=deliver(c,null,null,{...i,ip:i.ip??'0.0.0.0'},{src:i.mac,dst:BCAST,kind:'ARP',summary:'',l3:[]});hbm.set(k,r);}return r;};
 // which VLAN does a subnet live in? (SVI / subinterface / DHCP pool on an SVI)
 const vlanForIp=(ip:string):number|undefined=>{for(const i of allIfs)if((i.kind==='svi'||i.kind==='sub')&&i.ip&&i.mask&&sameNet(ip,i.ip,i.mask))return i.vlan;};
 const usedNets=new Set(allIfs.filter(i=>i.ip&&i.mask).map(i=>netOf(i.ip!,i.mask!)));for(const h of hosts){const a=hostAddressOf(h);if(a.ip&&a.mask)usedNets.add(netOf(a.ip,a.mask));}
 const newNet=()=>{for(let k=10;k<250;k++){const n=`192.168.${k}.0`;if(!usedNets.has(n)){usedNets.add(n);return n;}}return '192.168.250.0';};

 yield 'cabling';
 // ---- cabling: unconnected hosts → a switch access port; a router with no switch link → a switch uplink
 const usedPorts=new Set(board.cables.flatMap(cb=>[cb.a.device+'|'+cb.a.port,cb.b.device+'|'+cb.b.port]));
 const freePorts=(d:Device,rev=false)=>{const l=ports(d).filter(p=>!usedPorts.has(d.id+'|'+p)&&!d.disabled.includes(p));return rev?[...l].reverse():l;};
 const findLink=(x:Device,y:Device,revY:boolean):{a:Endpoint;b:Endpoint;type:CableType}|undefined=>{for(const p of freePorts(x))for(const q of freePorts(y,revY)){if(y.kind==='switch'&&!isL2Port(y,q))continue;const a={device:x.id,port:p},z={device:y.id,port:q};let types:CableType[]=[];try{types=cableTypesForPair(board,a,z);}catch{types=[];}
  for(const t of types){let r;try{r=plugCable(board,a,z,t);}catch{continue;}if(!r.board)continue;const nc=r.board.cables.find(cb=>!board.cables.some(o=>o.id===cb.id));if(nc&&linkDetail(r.board,nc).up)return {a,b:z,type:t};}}};
 const linkAdvice=(x:Device,y:Device,l:{a:Endpoint;b:Endpoint;type:CableType},why:string)=>add({id:`cable:${x.id}`,title:cut(`Connect ${x.name} to ${y.name} (${short(x,l.a.port)} → ${short(y,l.b.port)})`),why,kind:'setup',priority:88,target:{device:x.id,port:l.a.port},involves:[x.id,y.id],link:l,
  apply:(b:Board)=>{const r=plugCable(b,l.a,l.b,l.type);return r.board??b;}});
 const switches=board.devices.filter(d=>d.kind==='switch'&&deviceOnline(d));
 const nbrIdx=new Map<string,string[]>();for(const cb of board.cables){(nbrIdx.get(cb.a.device)??nbrIdx.set(cb.a.device,[]).get(cb.a.device)!).push(cb.b.device);(nbrIdx.get(cb.b.device)??nbrIdx.set(cb.b.device,[]).get(cb.b.device)!).push(cb.a.device);}
 const linked=(d:Device,pred:(o:Device)=>boolean)=>(nbrIdx.get(d.id)??[]).some(o=>{const od=at(board,o);return !!od&&pred(od);});
 if(switches.length){for(const h of hosts){if(h.net?.wifi||nbrIdx.has(h.id))continue;for(const s0 of switches){const l=findLink(h,s0,false);if(l){linkAdvice(h,s0,l,`${h.name} has no cable yet; plug it into an access port on ${s0.name}.`);break;}}}
  for(const r of board.devices.filter(d=>(d.kind==='router'||d.kind==='firewall')&&deviceOnline(d))){if(linked(r,()=>true))continue;/* only a router with no cable at all: an ISP/WAN router legitimately has no switch */for(const s0 of switches){const l=findLink(r,s0,true);if(l){linkAdvice(r,s0,l,`${r.name} must connect to the LAN switch to be the hosts' gateway.`);break;}}}}
 yield 'services';
 // ---- services: web server on servers
 for(const sv of hosts.filter(d=>d.kind==='server')){if(sv.net?.services?.http?.enabled!==false)continue; /* servers answer HTTP by default; only suggest when it was turned off */
  add({id:`svc:http:${sv.id}`,title:cut(`Turn on the web server on ${sv.name}`),why:'Clients can only browse a page if the server is listening on TCP port 80.',kind:'setup',priority:58,target:{device:sv.id},involves:[sv.id],
   apply:edit(sv.id,d=>{const n=netOf_(d);n.services={...(n.services??{}),http:{enabled:true,title:`${sv.name} web`}};}),cli:[{device:sv.id,lines:['systemctl enable --now nginx']}]});}
 yield 'L3';
 // ---- L3: router interfaces facing hosts without an address (or shut)
 for(const r of board.devices){if(!(r.kind==='router'||r.kind==='firewall'))continue;
  for(const i of (c.ifs.get(r.id)??[]).filter(x=>x.kind==='phys')){if(i.ip||(r.net?.ifaces?.[i.port!]?.sub&&Object.keys(r.net.ifaces[i.port!].sub!).length))continue;const pe=c.peer.get(r.id+'|'+i.port);if(!pe)continue;
   const behind=heardBy({...i,up:i.up||!!pe.link.up}).filter(x=>x.kind==='nic');const hostsBehind=behind.length?behind:pe.peer.dev.kind==='switch'?[]:[];
   const reachHosts=hostsBehind.length||hosts.some(h=>{const n=nicOf(h);return n&&c.peer.get(h.id+'|'+n.port)?.peer.dev.id===pe.peer.dev.id;});if(!reachHosts)continue;
   const hostIp=hostsBehind.map(x=>hostAddressOf(x.dev)).find(a=>a.ip&&a.mask);const net=hostIp?netOf(hostIp.ip!,hostIp.mask!):newNet(),mask=hostIp?.mask??'255.255.255.0';
   const gw=hostIp?.gateway&&!used.has(hostIp.gateway)&&sameNet(hostIp.gateway,net,mask)?hostIp.gateway:n2ip(ip2n(net)+1);
   add({id:`l3:router-ip:${r.id}:${i.port}`,title:cut(`Give ${r.name} ${short(r,i.port!)} ${gw}/${maskLen(mask)} (gateway for this LAN)`),why:`Hosts behind ${short(r,i.port!)} need a gateway in their subnet before they can leave it.`,kind:'setup',priority:74,target:{device:r.id,port:i.port},involves:[r.id],
    apply:edit(r.id,d=>{const f=ifc(d,i.port!);f.ip=gw;f.mask=mask;d.disabled=d.disabled.filter(p=>p!==i.port);}),cli:[{device:r.id,lines:['configure terminal',`interface ${ifName(r,i.port!)}`,` ip address ${gw} ${mask}`,' no shutdown','end']}],verify:{device:r.id,command:'show ip interface brief'}});}}

 yield 'L2';
 // ---- L2: selected/edge switch ports — host VLAN, trunks towards routers/switches, PortFast
 const vlanNames=new Map<number,string>();for(const d of board.devices)if(d.kind==='switch')for(const [v,nm] of Object.entries((d.net?.vlans??{}) as Record<string,string>))if(!vlanNames.has(Number(v)))vlanNames.set(Number(v),nm);
 for(const s of board.devices){if(s.kind!=='switch')continue;
  const accVlans=new Set<number>();for(const p of ports(s)){if(!isL2Port(s,p)||!c.peer.has(s.id+'|'+p))continue;const pr=portProfile(s,p);if(pr.mode==='access')accVlans.add(pr.vlan);}
  for(const p of ports(s)){const pe=c.peer.get(s.id+'|'+p);if(!pe||!isL2Port(s,p))continue;const o=pe.peer.dev,pr=portProfile(s,p);
   if(isHostDev(o)&&o.kind==='phone'&&pr.mode==='access'&&voiceOf(s,p))continue; /* phone on a voice-VLAN port: its tagged VLAN is the voice VLAN */
   if(isHostDev(o)&&pr.mode==='trunk'){continue;} /* a trunk to an AP (SSIDs), phone or hypervisor server is by design — never suggest access mode */
   if(isHostDev(o)){const a=hostAddressOf(o),want=(a.ip?vlanForIp(a.ip):undefined)??(o.vlan&&o.vlan>=1?o.vlan:undefined); // subnet inference wins; else the host's own VLAN setting
    if(o.kind==='phone'&&pr.mode==='access'&&want!==undefined&&want!==pr.vlan){
     // roles from what is configured now: VLAN names on this switch (the learner's own naming wins), then elsewhere on the board
     const nameOf=(v:number)=>(s.net?.vlans as Record<string,string>|undefined)?.[String(v)]??vlanNames.get(v);const isVoice=(v:number)=>/voice|voip/i.test(nameOf(v)??'');
     const elsewhere=(v:number)=>{for(const d of board.devices){if(d===s||d.kind!=='switch')continue;const nm=(d.net?.vlans as Record<string,string>|undefined)?.[String(v)];if(nm&&nm.toLowerCase()!==(nameOf(v)??'').toLowerCase())return {d,nm};}};
     const dataV=!isVoice(pr.vlan)?pr.vlan:([...vlanNames].find(([v,nm])=>v!==want&&/user|data|staff|corp|lan|office/i.test(nm))?.[0]??[...accVlans].find(v=>v!==want&&v!==pr.vlan&&!isVoice(v))??1);
     const moveAccess=dataV!==pr.vlan,el=elsewhere(pr.vlan);
     const why=`${o.name} (${a.ip}) is in VLAN ${want}'s subnet${nameOf(want)?` (${nameOf(want)})`:''}, so VLAN ${want} carries its voice, tagged.`+(isVoice(pr.vlan)
      ?` ${short(s,p)} is an access port in VLAN ${pr.vlan}${nameOf(pr.vlan)?` (named ${nameOf(pr.vlan)} here`+(el?`, but ${el.d.name} uses VLAN ${pr.vlan} for ${el.nm}`:'')+')':''}; the access VLAN should carry data for a PC behind the phone — VLAN ${dataV}${nameOf(dataV)?` (${nameOf(dataV)})`:''}.`
      :` A PC plugged into the phone stays in data VLAN ${pr.vlan}${nameOf(pr.vlan)?` (${nameOf(pr.vlan)})`:''}.`);
     add({id:`l2:voice-vlan:${s.id}:${p}`,title:cut(moveAccess?`Voice VLAN ${want}, data VLAN ${dataV} on ${short(s,p)} for ${o.name}`:`Add voice VLAN ${want} on ${short(s,p)} for ${o.name}`),why,kind:'setup',priority:78,target:{device:s.id,port:p},involves:[s.id,o.id],
      apply:edit(s.id,d=>{ifc(d,p).voiceVlan=want;if(moveAccess)d.portProfiles={...d.portProfiles,[p]:{mode:'access',vlan:dataV}};const n=netOf_(d);if(n.vlans&&!n.vlans[String(want)])n.vlans[String(want)]='VOICE';}),
      cli:[{device:s.id,lines:['configure terminal',`interface ${ifName(s,p)}`,...(moveAccess?[` switchport access vlan ${dataV}`]:[]),` switchport voice vlan ${want}`,'end']}],verify:{device:s.id,command:`show interfaces ${short(s,p)} switchport`}});continue;}
    if(want!==undefined&&!(pr.mode==='access'&&pr.vlan===want))add({id:`l2:host-vlan:${s.id}:${p}`,title:cut(`Make ${short(s,p)} an access port in VLAN ${want}`),why:a.ip&&vlanForIp(a.ip)!==undefined?`${o.name} (${a.ip}) belongs to VLAN ${want}'s subnet, but its switch port is ${pr.mode==='access'?`in VLAN ${pr.vlan}`:'a trunk'}.`:`${o.name} is set to VLAN ${want}, but its switch port is ${pr.mode==='access'?`in VLAN ${pr.vlan}`:'a trunk'}.`,kind:'setup',priority:78,target:{device:s.id,port:p},involves:[s.id,o.id],
     apply:edit(s.id,d=>{d.portProfiles={...d.portProfiles,[p]:{mode:'access',vlan:want}};const n=netOf_(d);if(n.vlans&&!n.vlans[String(want)])n.vlans[String(want)]=`VLAN${String(want).padStart(4,'0')}`;}),cli:[{device:s.id,lines:['configure terminal',`interface ${ifName(s,p)}`,' switchport mode access',` switchport access vlan ${want}`,'end']}],verify:{device:s.id,command:'show vlan brief'}});
    if(pr.mode==='access'&&!s.net?.ifaces?.[p]?.portfast)add({id:`improve:portfast:${s.id}:${p}`,title:cut(`Enable PortFast on ${short(s,p)} (edge port)`),why:`${o.name} is an end device, so the port can skip the 30-second STP listening/learning wait.`,kind:'improve',priority:18,target:{device:s.id,port:p},involves:[s.id],apply:edit(s.id,d=>{ifc(d,p).portfast=true;}),cli:[{device:s.id,lines:['configure terminal',`interface ${ifName(s,p)}`,' spanning-tree portfast','end']}]});}
   else if((o.kind==='router'||o.kind==='firewall'||o.kind==='switch')&&pr.mode==='access'){
    const subs=o.kind!=='switch'?Object.values(o.net?.ifaces?.[pe.peer.port]?.sub??{}).map(x=>x.vlan):[];const peerTrunk=o.kind==='switch'&&isL2Port(o,pe.peer.port)&&portProfile(o,pe.peer.port).mode==='trunk';
    const vl=[...new Set([...accVlans,...subs])].filter(v=>v!==1||accVlans.size===1).sort((a,b)=>a-b);
    // two access switches need a trunk only for VLANs that have hosts on BOTH sides (an OOB/management link carries one VLAN)
    const peerAcc=o.kind==='switch'?new Set(Object.entries(o.portProfiles??{}).filter(([q,x])=>x.mode==='access'&&q!==pe.peer.port&&board.cables.some(cb=>{const e=cb.a.device===o.id&&cb.a.port===q?cb.b:cb.b.device===o.id&&cb.b.port===q?cb.a:undefined;const od=e?at(board,e.device):undefined;return !!od&&isHostDev(od);})).map(([,x])=>(x as {vlan:number}).vlan)):new Set<number>();
    const shared=[...accVlans].filter(v=>peerAcc.has(v));
    if(subs.length||peerTrunk||(o.kind==='switch'&&shared.length>1)){const allowed=peerTrunk||subs.length?(vl.length?vl:[pr.vlan]):shared.sort((x,y)=>x-y);
     add({id:`l2:make-trunk:${s.id}:${p}`,title:cut(`Make ${short(s,p)} a trunk (VLANs ${allowed.join(',')})`),why:`The link to ${o.name} must carry several VLANs${subs.length?' to the router subinterfaces':''}, which needs 802.1Q tagging.`,kind:'setup',priority:76,target:{device:s.id,port:p},involves:[s.id,o.id],
      apply:edit(s.id,d=>{d.portProfiles={...d.portProfiles,[p]:{mode:'trunk',allowed}};}),cli:[{device:s.id,lines:['configure terminal',`interface ${ifName(s,p)}`,' switchport mode trunk',` switchport trunk allowed vlan ${allowed.join(',')}`,'end']}],verify:{device:s.id,command:'show interfaces trunk'}});}}
   if((o.kind==='router'||o.kind==='switch'||o.kind==='firewall')&&!s.net?.ifaces?.[p]?.description)add({id:`improve:desc:${s.id}:${p}`,title:cut(`Describe uplink ${short(s,p)} ("to ${o.name}")`),why:'Interface descriptions make show commands and troubleshooting much faster.',kind:'improve',priority:12,target:{device:s.id,port:p},involves:[s.id],apply:edit(s.id,d=>{ifc(d,p).description=`to ${o.name} ${short(o,pe.peer.port)}`;}),cli:[{device:s.id,lines:['configure terminal',`interface ${ifName(s,p)}`,` description to ${o.name} ${short(o,pe.peer.port)}`,'end']}]});}}

 yield 'router-on-a-stick';
 // ---- router-on-a-stick: VLAN with hosts but no subinterface on a router that already uses subinterfaces
 for(const r of board.devices){if(r.kind!=='router')continue;for(const p of ports(r)){const subs=r.net?.ifaces?.[p]?.sub;if(!subs||!Object.keys(subs).length)continue;const pe=c.peer.get(r.id+'|'+p);if(!pe||pe.peer.dev.kind!=='switch')continue;
  const sw=pe.peer.dev,have=new Set(Object.values(subs).map(x=>x.vlan));const vls=new Set<number>();for(const q of ports(sw)){const pq=c.peer.get(sw.id+'|'+q);if(pq&&isHostDev(pq.peer.dev)&&isL2Port(sw,q)){const pr=portProfile(sw,q);if(pr.mode==='access')vls.add(pr.vlan);}}
  for(const v of vls){if(have.has(v)||v===1)continue;const net=`192.168.${v<250?v:200}.0`,ip=n2ip(ip2n(net)+1);
   add({id:`l3:roas-sub:${r.id}:${p}:${v}`,title:cut(`Add subinterface ${short(r,p)}.${v} for VLAN ${v}`),why:`Hosts in VLAN ${v} have no gateway: the router has subinterfaces for other VLANs but not this one.`,kind:'setup',priority:71,target:{device:r.id,port:p},involves:[r.id,sw.id],
    apply:edit(r.id,d=>{const f=ifc(d,p);f.sub={...(f.sub??{}),[String(v)]:{vlan:v,ip,mask:'255.255.255.0'}};}),cli:[{device:r.id,lines:['configure terminal',`interface ${ifName(r,p)}.${v}`,` encapsulation dot1Q ${v}`,` ip address ${ip} 255.255.255.0`,'end']}]});}}}

 yield 'hosts';
 // ---- hosts: address, gateway, DHCP pools
 for(const h of hosts){const a=hostAddressOf(h),nic=nicOf(h);if(!nic||!nic.up)continue;
  const heard=broadcastFrom(c,{...nic,ip:a.ip??'0.0.0.0'}).filter(i=>!isHostDev(i.dev)&&!providerOwned(i.dev,board)&&i.ip&&i.mask); /* a provider's router is never a host's gateway to configure (bgp-te: HOST-1's broadcast reached ISP-A over factory-default switches) */const gw=heard.find(i=>i.kind!=='loop');
  if(!a.ip){
   const pool=gw&&board.devices.some(d=>(d.net?.dhcpPools??[]).some(p=>isIp(p.network)&&isIp(p.mask)&&sameNet(gw.ip!,p.network,p.mask)))||(gw?.helper??[]).length;
   if(a.mode==='dhcp'&&gw&&!pool){const key=gw.kind==='svi'?gw.name:gw.kind==='sub'?`${gw.port}.${gw.vlan}`:gw.port!;void key;const net=netOf(gw.ip!,gw.mask!);
    add({id:`svc:pool:${gw.dev.id}:${net}`,title:cut(`Create DHCP pool for ${net}/${maskLen(gw.mask!)} on ${gw.dev.name}`),why:`${h.name} asks for an address by DHCP, but nothing in its VLAN hands out leases.`,kind:'setup',priority:62,target:{device:gw.dev.id,port:gw.port},involves:[gw.dev.id,h.id],
     apply:edit(gw.dev.id,d=>{const n=netOf_(d);n.dhcpPools=[...(n.dhcpPools??[]),{name:`LAN${(n.dhcpPools?.length??0)+1}`,network:net,mask:gw.mask!,gateway:gw.ip!,excluded:[`${n2ip(ip2n(net)+1)}-${n2ip(ip2n(net)+9)}`]}];}),
     cli:[{device:gw.dev.id,lines:['configure terminal',`ip dhcp excluded-address ${n2ip(ip2n(net)+1)} ${n2ip(ip2n(net)+9)}`,`ip dhcp pool LAN`,` network ${net} ${gw.mask}`,` default-router ${gw.ip}`,'end']}],verify:{device:h.id,command:'ipconfig /renew'}});continue;}
   if(pool){add({id:`l3:host-dhcp:${h.id}`,title:cut(`Set ${h.name} to obtain an address by DHCP`),why:'A DHCP server is reachable in this VLAN, so the host can get its address, mask and gateway automatically.',kind:'setup',priority:66,target:{device:h.id},involves:[h.id],apply:edit(h.id,d=>{netOf_(d).host={mode:'dhcp'};}),verify:{device:h.id,command:'ipconfig /renew'}});continue;}
   if(gw){const ip=freeIn(gw.ip!,gw.mask!);if(!ip)continue;used.add(ip);
    add({id:`l3:host-static:${h.id}`,title:cut(`Give ${h.name} ${ip}/${maskLen(gw.mask!)}, gateway ${gw.ip}`),why:`${h.name} has no IP address; ${gw.dev.name} ${gw.name} (${gw.ip}) is the gateway in its VLAN.`,kind:'setup',priority:66,target:{device:h.id},involves:[h.id,gw.dev.id],
     apply:edit(h.id,d=>{netOf_(d).host={mode:'static',ip,mask:gw.mask!,gateway:gw.ip!};}),cli:[{device:h.id,lines:[`ip ${ip}/${maskLen(gw.mask!)} ${gw.ip}`]}],verify:{device:h.id,command:`ping ${gw.ip}`}});}
   continue;}
  yield 'verify';
  // ---- verify: browse each web server from a workstation
  if(h.kind==='workstation'&&a.gateway&&heard.some(i=>i.ip===a.gateway))for(const sv of hosts.filter(d=>d.kind==='server'&&d.net?.services?.http?.enabled!==false&&hostAddressOf(d).ip)){const sip=hostAddressOf(sv).ip!;
   add({id:`verify:browse:${h.id}:${sv.id}`,title:cut(`Browse http://${sip} from ${h.name}`),why:'Proves the whole stack, from cable to HTTP, works end to end.',kind:'verify',priority:41,target:{device:h.id},involves:[h.id,sv.id],verify:{device:h.id,command:`curl http://${sip}`}});}
  yield 'verify, once a host is address';
  // ---- verify, once a host is addressed and has a reachable gateway
  if(a.gateway&&heard.some(i=>i.ip===a.gateway)){add({id:`verify:ping-gw:${h.id}`,title:cut(`Ping the gateway ${a.gateway} from ${h.name}`),why:'Proves the host, its switch port, VLAN and gateway interface all work together.',kind:'verify',priority:44,target:{device:h.id},involves:[h.id],verify:{device:h.id,command:`ping ${a.gateway}`}});
   const other=hosts.find(o=>o.id!==h.id&&hostAddressOf(o).ip&&!sameNet(hostAddressOf(o).ip!,a.ip!,a.mask!))??hosts.find(o=>o.id!==h.id&&hostAddressOf(o).ip);
   if(other){const oip=hostAddressOf(other).ip!;add({id:`verify:ping-host:${h.id}`,title:cut(`Ping ${other.name} (${oip}) from ${h.name}`),why:sameNet(oip,a.ip,a.mask!)?'Tests switching between two hosts in the same VLAN.':'Tests routing end to end, including the return path.',kind:'verify',priority:42,target:{device:h.id},involves:[h.id,other.id],verify:{device:h.id,command:`ping ${oip}`}});}}}
 for(const d of board.devices){if(isHostDev(d)||d.kind==='patch'||!d.net)continue;
  if(d.kind==='switch')add({id:`verify:show-vlan:${d.id}`,title:cut(`Check VLANs and access ports on ${d.name}`),why:'`show vlan brief` confirms each access port is in the intended VLAN.',kind:'verify',priority:30,target:{device:d.id},involves:[d.id],verify:{device:d.id,command:'show vlan brief'}});
  if(d.kind==='switch'&&Object.values(d.portProfiles??{}).some(p=>p.mode==='trunk'))add({id:`verify:show-trunk:${d.id}`,title:cut(`Check trunks on ${d.name}`),why:'`show interfaces trunk` lists the VLANs each trunk carries and its native VLAN.',kind:'verify',priority:29,target:{device:d.id},involves:[d.id],verify:{device:d.id,command:'show interfaces trunk'}});
  if(isRouterDev(d))add({id:`verify:show-ipbrief:${d.id}`,title:cut(`Check interface status on ${d.name}`),why:'`show ip interface brief` shows each interface IP and whether it is up/up.',kind:'verify',priority:31,target:{device:d.id},involves:[d.id],verify:{device:d.id,command:'show ip interface brief'}});
  yield 'save';
  // ---- save
  const run=runCfg(d,pinnedB);
  if(run&&d.net.startup!==run)add({id:`save:${d.id}`,title:cut(`Save ${d.name}'s configuration`),why:'The running config is lost on reload until you copy it to startup-config.',kind:'setup',priority:34,target:{device:d.id},involves:[d.id],apply:edit(d.id,x=>{netOf_(x).startup=run;netOf_(x).saved=true;}),cli:[{device:d.id,lines:['copy running-config startup-config']}]});}

 yield 'rank';
 // ---- rank: selected port → selected device → advice involving the device → everything else; then priority
 const rel=(a:A)=>!sel.device?0:a.target.device===sel.device&&sel.port&&a.target.port===sel.port?3000:a.target.device===sel.device&&!sel.port?2000:a.target.device===sel.device?1500:a.involves?.includes(sel.device)?1000:0;
 const hid=hiddenGiveaway(board); /* mystery fault: advice that would name the cause is withheld before ranking */
 const list=[...out.values()].filter(a=>!hid||!(hid.test(a.title)||hid.test(a.why??''))).sort((x,y)=>rel(y)+y.priority-(rel(x)+x.priority)||x.id.localeCompare(y.id));
 return list.slice(0,sel.limit??12).map(({involves:_i,...a})=>a);
}
