/* Next-best-action advisor: context-aware suggestions for the learner's current selection, following a
   natural build order (physical → identity → L2 → L3 → services → verify → save → improve). Reuses the
   Network Doctor for overlapping checks. Pure and deterministic. */
import type {Board,Device} from '../board.ts';
import {at,ports} from '../board.ts';
import {portProfile} from '../switching.ts';
import type {NetRuntime,NetConfig,IfaceCfg} from './types.ts';
import {buildCtx,deliver,ifName,isHostDev,isRouterDev,isL2Port,hostAddressOf,BCAST,type Ctx,type L3If} from './topology.ts';
import {diagnose,type Finding} from './doctor.ts';
import {isIp,ip2n,n2ip,netOf,sameNet,maskLen,broadcastOf} from './ip.ts';
import {runningConfig} from '../cli/ios.ts';

export type Advice={id:string;title:string;why:string;kind:'setup'|'fix'|'verify'|'learn'|'improve';priority:number;target:{device:string;port?:string};
 apply?:(b:Board)=>Board;cli?:{device:string;lines:string[]}[];verify?:{device:string;command:string}};
type A=Advice&{involves?:string[]};

const clone=(b:Board):Board=>JSON.parse(JSON.stringify(b));
const edit=(id:string,fn:(d:Device,b:Board)=>void)=>(b:Board)=>{const c=clone(b),d=c.devices.find(x=>x.id===id);if(d)fn(d,c);return c;};
const netOf_=(d:Device):NetConfig=>(d.net??=({} as NetConfig));
const ifc=(d:Device,p:string):IfaceCfg=>{const n=netOf_(d);n.ifaces??={};return (n.ifaces[p]??={});};
const short=(d:Device,p:string)=>ifName(d,p).replace(/^GigabitEthernet/,'Gi').replace(/^TenGigabitEthernet/,'Te');
const cut=(s:string,n=60)=>s.length<=n?s:s.slice(0,n-1)+'…';
const firstSentence=(s:string)=>{const m=/^(.+?[.!?])(\s|$)/.exec(s);return m?m[1]:s;};
const IDENTITY=/^(design:hostname|sec:enable-secret)/;

function fromFinding(f:Finding):A{
 const pr=f.id.startsWith('phys:')?95:IDENTITY.test(f.id)?(f.id.startsWith('design:hostname')?40:39):f.severity==='error'?90:f.severity==='warning'?70:22;
 const kind:Advice['kind']=IDENTITY.test(f.id)?'setup':f.severity==='tip'?'improve':'fix';
 return {id:`doctor:${f.id}`,title:cut(f.fix?.label?f.fix.label.replace(/^./,c=>c.toUpperCase()):f.title),why:firstSentence(f.detail),kind,priority:pr,target:f.port??{device:f.devices[0]??''},involves:f.devices,...(f.fix?{apply:f.fix.apply,...(f.fix.cli?{cli:f.fix.cli}:{})}:{})};
}

export function nextBestActions(board:Board,sel:{device?:string;port?:string;rt?:NetRuntime;limit?:number}={}):Advice[]{
 const c=buildCtx(board),out=new Map<string,A>(),add=(a:A)=>{if(!out.has(a.id))out.set(a.id,a);};
 for(const f of diagnose(board,{rt:sel.rt}).findings)add(fromFinding(f));
 const allIfs=[...c.ifs.values()].flat(),used=new Set(allIfs.map(i=>i.ip).filter(Boolean) as string[]);
 const freeIn=(net:string,mask:string,from=10)=>{const base=ip2n(netOf(net,mask)),bc=ip2n(broadcastOf(net,mask));for(let n=base+from;n<bc;n++){const ip=n2ip(n);if(!used.has(ip))return ip;}for(let n=base+2;n<bc;n++){const ip=n2ip(n);if(!used.has(ip))return ip;}};
 const hosts=board.devices.filter(isHostDev);
 const nicOf=(h:Device)=>c.ifs.get(h.id)?.[0];
 const heardBy=(i:L3If)=>i.up?deliver(c,null,null,{...i,ip:i.ip??'0.0.0.0'},{src:i.mac,dst:BCAST,kind:'ARP',summary:'',l3:[]}):[];
 // which VLAN does a subnet live in? (SVI / subinterface / DHCP pool on an SVI)
 const vlanForIp=(ip:string):number|undefined=>{for(const i of allIfs)if((i.kind==='svi'||i.kind==='sub')&&i.ip&&i.mask&&sameNet(ip,i.ip,i.mask))return i.vlan;};
 const usedNets=new Set(allIfs.filter(i=>i.ip&&i.mask).map(i=>netOf(i.ip!,i.mask!)));for(const h of hosts){const a=hostAddressOf(h);if(a.ip&&a.mask)usedNets.add(netOf(a.ip,a.mask));}
 const newNet=()=>{for(let k=10;k<250;k++){const n=`192.168.${k}.0`;if(!usedNets.has(n)){usedNets.add(n);return n;}}return '192.168.250.0';};

 // ---- L3: router interfaces facing hosts without an address (or shut)
 for(const r of board.devices){if(!(r.kind==='router'||r.kind==='firewall'))continue;
  for(const i of (c.ifs.get(r.id)??[]).filter(x=>x.kind==='phys')){if(i.ip||(r.net?.ifaces?.[i.port!]?.sub&&Object.keys(r.net.ifaces[i.port!].sub!).length))continue;const pe=c.peer.get(r.id+'|'+i.port);if(!pe)continue;
   const behind=heardBy({...i,up:i.up||!!pe.link.up}).filter(x=>x.kind==='nic');const hostsBehind=behind.length?behind:pe.peer.dev.kind==='switch'?[]:[];
   const reachHosts=hostsBehind.length||hosts.some(h=>{const n=nicOf(h);return n&&c.peer.get(h.id+'|'+n.port)?.peer.dev.id===pe.peer.dev.id;});if(!reachHosts)continue;
   const hostIp=hostsBehind.map(x=>hostAddressOf(x.dev)).find(a=>a.ip&&a.mask);const net=hostIp?netOf(hostIp.ip!,hostIp.mask!):newNet(),mask=hostIp?.mask??'255.255.255.0';
   const gw=hostIp?.gateway&&!used.has(hostIp.gateway)&&sameNet(hostIp.gateway,net,mask)?hostIp.gateway:n2ip(ip2n(net)+1);
   add({id:`l3:router-ip:${r.id}:${i.port}`,title:cut(`Give ${short(r,i.port!)} the gateway address ${gw}/${maskLen(mask)}`),why:`Hosts behind ${short(r,i.port!)} need a gateway in their subnet before they can leave it.`,kind:'setup',priority:72,target:{device:r.id,port:i.port},involves:[r.id],
    apply:edit(r.id,d=>{const f=ifc(d,i.port!);f.ip=gw;f.mask=mask;d.disabled=d.disabled.filter(p=>p!==i.port);}),cli:[{device:r.id,lines:['configure terminal',`interface ${ifName(r,i.port!)}`,` ip address ${gw} ${mask}`,' no shutdown','end']}],verify:{device:r.id,command:'show ip interface brief'}});}}

 // ---- L2: selected/edge switch ports — host VLAN, trunks towards routers/switches, PortFast
 for(const s of board.devices){if(s.kind!=='switch')continue;
  const accVlans=new Set<number>();for(const p of ports(s)){if(!isL2Port(s,p)||!c.peer.has(s.id+'|'+p))continue;const pr=portProfile(s,p);if(pr.mode==='access')accVlans.add(pr.vlan);}
  for(const p of ports(s)){const pe=c.peer.get(s.id+'|'+p);if(!pe||!isL2Port(s,p))continue;const o=pe.peer.dev,pr=portProfile(s,p);
   if(isHostDev(o)){const a=hostAddressOf(o),want=a.ip?vlanForIp(a.ip):undefined;
    if(want!==undefined&&!(pr.mode==='access'&&pr.vlan===want))add({id:`l2:host-vlan:${s.id}:${p}`,title:cut(`Make ${short(s,p)} an access port in VLAN ${want}`),why:`${o.name} (${a.ip}) belongs to VLAN ${want}'s subnet, but its switch port is ${pr.mode==='access'?`in VLAN ${pr.vlan}`:'a trunk'}.`,kind:'setup',priority:78,target:{device:s.id,port:p},involves:[s.id,o.id],
     apply:edit(s.id,d=>{d.portProfiles={...d.portProfiles,[p]:{mode:'access',vlan:want}};const n=netOf_(d);if(n.vlans&&!n.vlans[String(want)])n.vlans[String(want)]=`VLAN${String(want).padStart(4,'0')}`;}),cli:[{device:s.id,lines:['configure terminal',`interface ${ifName(s,p)}`,' switchport mode access',` switchport access vlan ${want}`,'end']}],verify:{device:s.id,command:'show vlan brief'}});
    if(pr.mode==='access'&&!s.net?.ifaces?.[p]?.portfast)add({id:`improve:portfast:${s.id}:${p}`,title:cut(`Enable PortFast on ${short(s,p)} (edge port)`),why:`${o.name} is an end device, so the port can skip the 30-second STP listening/learning wait.`,kind:'improve',priority:18,target:{device:s.id,port:p},involves:[s.id],apply:edit(s.id,d=>{ifc(d,p).portfast=true;}),cli:[{device:s.id,lines:['configure terminal',`interface ${ifName(s,p)}`,' spanning-tree portfast','end']}]});}
   else if((o.kind==='router'||o.kind==='firewall'||o.kind==='switch')&&pr.mode==='access'){
    const subs=o.kind!=='switch'?Object.values(o.net?.ifaces?.[pe.peer.port]?.sub??{}).map(x=>x.vlan):[];const peerTrunk=o.kind==='switch'&&isL2Port(o,pe.peer.port)&&portProfile(o,pe.peer.port).mode==='trunk';
    const vl=[...new Set([...accVlans,...subs])].filter(v=>v!==1||accVlans.size===1).sort((a,b)=>a-b);
    if(subs.length||peerTrunk||(o.kind==='switch'&&accVlans.size>1)){const allowed=vl.length?vl:[pr.vlan];
     add({id:`l2:make-trunk:${s.id}:${p}`,title:cut(`Make ${short(s,p)} a trunk (VLANs ${allowed.join(',')})`),why:`The link to ${o.name} must carry several VLANs${subs.length?' to the router subinterfaces':''}, which needs 802.1Q tagging.`,kind:'setup',priority:76,target:{device:s.id,port:p},involves:[s.id,o.id],
      apply:edit(s.id,d=>{d.portProfiles={...d.portProfiles,[p]:{mode:'trunk',allowed}};}),cli:[{device:s.id,lines:['configure terminal',`interface ${ifName(s,p)}`,' switchport mode trunk',` switchport trunk allowed vlan ${allowed.join(',')}`,'end']}],verify:{device:s.id,command:'show interfaces trunk'}});}}
   if((o.kind==='router'||o.kind==='switch'||o.kind==='firewall')&&!s.net?.ifaces?.[p]?.description)add({id:`improve:desc:${s.id}:${p}`,title:cut(`Describe uplink ${short(s,p)} ("to ${o.name}")`),why:'Interface descriptions make show commands and troubleshooting much faster.',kind:'improve',priority:12,target:{device:s.id,port:p},involves:[s.id],apply:edit(s.id,d=>{ifc(d,p).description=`to ${o.name} ${short(o,pe.peer.port)}`;}),cli:[{device:s.id,lines:['configure terminal',`interface ${ifName(s,p)}`,` description to ${o.name} ${short(o,pe.peer.port)}`,'end']}]});}}

 // ---- router-on-a-stick: VLAN with hosts but no subinterface on a router that already uses subinterfaces
 for(const r of board.devices){if(r.kind!=='router')continue;for(const p of ports(r)){const subs=r.net?.ifaces?.[p]?.sub;if(!subs||!Object.keys(subs).length)continue;const pe=c.peer.get(r.id+'|'+p);if(!pe||pe.peer.dev.kind!=='switch')continue;
  const sw=pe.peer.dev,have=new Set(Object.values(subs).map(x=>x.vlan));const vls=new Set<number>();for(const q of ports(sw)){const pq=c.peer.get(sw.id+'|'+q);if(pq&&isHostDev(pq.peer.dev)&&isL2Port(sw,q)){const pr=portProfile(sw,q);if(pr.mode==='access')vls.add(pr.vlan);}}
  for(const v of vls){if(have.has(v)||v===1)continue;const net=`192.168.${v<250?v:200}.0`,ip=n2ip(ip2n(net)+1);
   add({id:`l3:roas-sub:${r.id}:${p}:${v}`,title:cut(`Add subinterface ${short(r,p)}.${v} for VLAN ${v}`),why:`Hosts in VLAN ${v} have no gateway: the router has subinterfaces for other VLANs but not this one.`,kind:'setup',priority:71,target:{device:r.id,port:p},involves:[r.id,sw.id],
    apply:edit(r.id,d=>{const f=ifc(d,p);f.sub={...(f.sub??{}),[String(v)]:{vlan:v,ip,mask:'255.255.255.0'}};}),cli:[{device:r.id,lines:['configure terminal',`interface ${ifName(r,p)}.${v}`,` encapsulation dot1Q ${v}`,` ip address ${ip} 255.255.255.0`,'end']}]});}}}

 // ---- hosts: address, gateway, DHCP pools
 for(const h of hosts){const a=hostAddressOf(h),nic=nicOf(h);if(!nic||!nic.up)continue;
  const heard=heardBy({...nic,ip:a.ip??'0.0.0.0'}).filter(i=>!isHostDev(i.dev)&&i.ip&&i.mask);const gw=heard.find(i=>i.kind!=='loop');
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
  // ---- verify, once a host is addressed and has a reachable gateway
  if(a.gateway&&heard.some(i=>i.ip===a.gateway)){add({id:`verify:ping-gw:${h.id}`,title:cut(`Ping the gateway ${a.gateway} from ${h.name}`),why:'Proves the host, its switch port, VLAN and gateway interface all work together.',kind:'verify',priority:44,target:{device:h.id},involves:[h.id],verify:{device:h.id,command:`ping ${a.gateway}`}});
   const other=hosts.find(o=>o.id!==h.id&&hostAddressOf(o).ip&&!sameNet(hostAddressOf(o).ip!,a.ip!,a.mask!))??hosts.find(o=>o.id!==h.id&&hostAddressOf(o).ip);
   if(other){const oip=hostAddressOf(other).ip!;add({id:`verify:ping-host:${h.id}`,title:cut(`Ping ${other.name} (${oip}) from ${h.name}`),why:sameNet(oip,a.ip,a.mask!)?'Tests switching between two hosts in the same VLAN.':'Tests routing end to end, including the return path.',kind:'verify',priority:42,target:{device:h.id},involves:[h.id,other.id],verify:{device:h.id,command:`ping ${oip}`}});}}}
 for(const d of board.devices){if(isHostDev(d)||d.kind==='patch'||!d.net)continue;
  if(d.kind==='switch')add({id:`verify:show-vlan:${d.id}`,title:cut(`Check VLANs and access ports on ${d.name}`),why:'`show vlan brief` confirms each access port is in the intended VLAN.',kind:'verify',priority:30,target:{device:d.id},involves:[d.id],verify:{device:d.id,command:'show vlan brief'}});
  if(d.kind==='switch'&&Object.values(d.portProfiles??{}).some(p=>p.mode==='trunk'))add({id:`verify:show-trunk:${d.id}`,title:cut(`Check trunks on ${d.name}`),why:'`show interfaces trunk` lists the VLANs each trunk carries and its native VLAN.',kind:'verify',priority:29,target:{device:d.id},involves:[d.id],verify:{device:d.id,command:'show interfaces trunk'}});
  if(isRouterDev(d))add({id:`verify:show-ipbrief:${d.id}`,title:cut(`Check interface status on ${d.name}`),why:'`show ip interface brief` shows each interface IP and whether it is up/up.',kind:'verify',priority:31,target:{device:d.id},involves:[d.id],verify:{device:d.id,command:'show ip interface brief'}});
  // ---- save
  let run='';try{run=runningConfig(d);}catch{run='';}
  if(run&&d.net.startup!==run)add({id:`save:${d.id}`,title:cut(`Save ${d.name}'s configuration`),why:'The running config is lost on reload until you copy it to startup-config.',kind:'setup',priority:34,target:{device:d.id},involves:[d.id],apply:edit(d.id,x=>{netOf_(x).startup=run;netOf_(x).saved=true;}),cli:[{device:d.id,lines:['copy running-config startup-config']}]});}

 // ---- rank: selected port → selected device → advice involving the device → everything else; then priority
 const rel=(a:A)=>!sel.device?0:a.target.device===sel.device&&sel.port&&a.target.port===sel.port?3000:a.target.device===sel.device&&!sel.port?2000:a.target.device===sel.device?1500:a.involves?.includes(sel.device)?1000:0;
 const list=[...out.values()].sort((x,y)=>rel(y)+y.priority-(rel(x)+x.priority)||x.id.localeCompare(y.id));
 return list.slice(0,sel.limit??12).map(({involves:_i,...a})=>a);
}
