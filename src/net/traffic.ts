/* Steady-state traffic model: deterministic, pure (no runtime caches touched). Assumes ARP/MAC are
   already resolved, like a network that has been running; forwarding follows the same VLAN/STP/
   routing/ECMP rules as ping. Capacity sharing: UDP/ICMP are greedy (excess dropped proportionally),
   TCP backs off to a max-min fair share of what is left. */
import type {Board,Device} from '../board.ts';
import {at} from '../board.ts';
import {deviceOnline,withBoardCache} from '../hardware.ts';
import {portStat} from '../portTelemetry.ts';
import {buildCtx,deliver,hostAddressOf,isHostDev,isRouterDev,isL2Port,lookupRoute,flowHash,Rec,classify,type Ctx,type L3If,type Link,ownerNear} from './topology.ts';
import {isIp,sameNet} from './ip.ts';
import {portProfile} from '../switching.ts';
import {aclCheck} from './features.ts';
import {limitsOf} from './limits.ts';

export type Flow={id:string;src:string;dst:string;proto:'icmp'|'tcp'|'udp';dport?:number;rateMbps:number;/** flooded traffic: subject to storm-control on the ingress port */cast?:'broadcast'|'multicast'|'unknown-unicast';label?:string;dscp?:number;app?:'web'|'video'|'voice'|'backup'|'storage'|'custom'};
export type FlowHop={device:string;inPort?:string;outPort?:string;cable?:string;vlan?:number};
export type FlowResult={id:string;ok:boolean;reason?:string;path:FlowHop[];hops:number;latencyMs:number;jitterMs:number;lossPct:number;deliveredMbps:number;bottleneck?:{cable:string;capacityMbps:number}};
export type LinkLoad={cable:string;aToBMbps:number;bToAMbps:number;capacityMbps:number;util:number;dropsPps:number};
export type PortLoad={inBps:number;outBps:number;dropsPps:number;util:number};
export type TrafficResult={flows:FlowResult[];links:Record<string,LinkLoad>;ports:Record<string,PortLoad>;warnings:string[]};

type Res={key:string;link:Link;dir:'ab'|'ba';cap:number;udp:number;tcp:number;flows:number[]};
type Traced={ok:boolean;reason?:string;path:FlowHop[];res:Res[];routed:number;srcName:string;dstName:string};
const r3=(n:number)=>Math.round(n*1000)/1000;

function ownerOf(c:Ctx,ip:string,near?:L3If|Device):L3If|undefined{if(near)return ownerNear(c,ip,near);for(const l of c.ifs.values())for(const i of l)if(i.ip===ip&&i.up)return i;for(const l of c.ifs.values())for(const i of l)if(i.ip===ip)return i;}
function primaryIp(c:Ctx,d:Device){const l=c.ifs.get(d.id)??[];return (l.find(i=>i.ip&&i.up&&i.kind!=='loop')??l.find(i=>i.ip&&i.up)??l.find(i=>i.ip))?.ip;}

/** Unicast Layer 2 path from an L3 interface to a target interface (flood with learning off, then backtrack). */
function l2Path(c:Ctx,from:L3If,to:L3If,memo:Map<string,{hops:{dev:string;out:string;cable:string;next:string;inPort:string;vlan?:number}[]}|string>){
 const k=from.key+'>'+to.key,hit=memo.get(k);if(hit!==undefined)return hit;
 const rec=new Rec();const recv=deliver(c,null,rec,from,{src:from.mac,dst:to.mac,kind:'ICMP',summary:'',l3:[]});
 if(!recv.some(i=>i.key===to.key)){const why=rec.events.filter(e=>e.action==='drop'&&!/does not match this interface/.test(e.reason??'')).map(e=>e.reason).at(-1);const r=why??'destination not reachable in this broadcast domain';memo.set(k,r);return r;}
 const inc=new Map<string,typeof rec.events[number]>();
 for(const e of rec.events)if(e.nextDevice&&(e.cable!==undefined||e.toPort?.startsWith('Stack:')||e.toPort==='WLAN'||e.toPort?.startsWith('SSID:'))){if(!inc.has(e.nextDevice!))inc.set(e.nextDevice!,e);}
 const hops:{dev:string;out:string;cable:string;next:string;inPort:string;vlan?:number}[]=[];let cur=to.dev.id;const seen=new Set<string>();
 while(cur!==from.dev.id&&!seen.has(cur)){seen.add(cur);const e=inc.get(cur);if(!e)break;const vid=e.headers?.find(h=>h.layer==='Ethernet 802.1Q')?.fields.find(f=>f[0]==='VID')?.[1];
  const dv=at(c.b,e.device);let vlan=vid?Number(vid):undefined;if(vlan===undefined&&dv&&dv.kind==='switch'&&e.fromPort&&isL2Port(dv,e.fromPort)){const v=classify(dv,e.fromPort,null);if(typeof v==='number')vlan=v;}
  hops.unshift({dev:e.device,out:e.fromPort!,cable:e.cable??`stack:${e.device}`,next:e.nextDevice!,inPort:e.toPort!,vlan});cur=e.device;}
 const r={hops};memo.set(k,r);return r;
}

function trace(c:Ctx,f:Flow,resOf:(l:Link,fromDev:string)=>Res,memo:Map<string,never>):Traced{
 const srcDev=at(c.b,f.src)??[...c.ifs.values()].flat().find(i=>i.ip===f.src)?.dev;
 const fail=(reason:string,path:FlowHop[]=[],res:Res[]=[],routed=0):Traced=>({ok:false,reason,path,res,routed,srcName:srcDev?.name??f.src,dstName:f.dst});
 if(!srcDev)return fail(`unknown source ${f.src}`);
 const dd=at(c.b,f.dst),dst=dd?primaryIp(c,dd):isIp(f.dst)?f.dst:undefined;
 if(!dst)return fail(dd?`${dd.name} has no IP address`:`cannot resolve ${f.dst}`);
 if(!deviceOnline(srcDev))return fail(`${srcDev.name} is powered off`);
 const own=c.ifs.get(srcDev.id)??[],srcIp=isHostDev(srcDev)?own[0]?.ip:own.find(i=>i.ip&&i.up)?.ip;
 if(!srcIp)return fail(`${srcDev.name} has no IP address`);
 const sport=49152+flowHash(f.id,'',srcIp)%16384,tuple=`${srcIp}|${f.proto}|${sport}|${f.dport??0}`;
 const path:FlowHop[]=[{device:srcDev.id}],res:Res[]=[];let cur=srcDev,inIf:L3If|undefined,routed=0;
 const dstName=dd?.name??dst;
 for(let step=0;step<40;step++){
  if(!deviceOnline(cur))return {...fail(`${cur.name} is powered off`,path,res,routed),dstName};
  const mine=c.ifs.get(cur.id)??[];
  if(mine.some(i=>i.ip===dst&&(i.up||!inIf))){for(const h of path){const d=at(c.b,h.device);if(d?.kind!=='switch')continue;const p=[h.inPort,h.outPort].find(x=>x&&isL2Port(d,x));if(!p)continue;const pr=portProfile(d,p);if(pr.mode==='access')h.vlan=pr.vlan;}return {ok:true,path,res,routed,srcName:srcDev.name,dstName};}
  if(inIf&&!isHostDev(cur)){const a=aclCheck(inIf,'in',{src:srcIp,dst,proto:f.proto,dport:f.dport});if(!a.permit)return {...fail(a.reason!,path,res,routed),dstName};}
  if(inIf){if(!isRouterDev(cur))return {...fail(`${cur.name} does not route (packet not addressed to it)`,path,res,routed),dstName};routed++;}
  let eg:L3If|undefined,nh:string;
  if(isHostDev(cur)){eg=mine[0];if(!eg?.ip)return {...fail(`${cur.name} has no IP address`,path,res,routed),dstName};if(!eg.up)return {...fail(`${cur.name} ${eg.name} link down`,path,res,routed),dstName};
   const gw=hostAddressOf(cur).gateway;if(sameNet(dst,eg.ip,eg.mask!))nh=dst;else if(isIp(gw))nh=gw;else return {...fail(`${cur.name} has no default gateway`,path,res,routed),dstName};}
  else{const r=lookupRoute(c,cur,dst,tuple);if(!r)return {...fail(`no route to ${dst} on ${cur.name}`,path,res,routed),dstName};eg=mine.find(i=>i.name===r.iface);
   if(!eg||!eg.up||eg.kind==='loop')return {...fail(`egress ${r.iface} on ${cur.name} is down`,path,res,routed),dstName};nh=r.nextHop??dst;}
  if(!isHostDev(cur)){const a=aclCheck(eg,'out',{src:srcIp,dst,proto:f.proto,dport:f.dport});if(!a.permit)return {...fail(a.reason!,path,res,routed),dstName};}
  const tgt=ownerNear(c,nh,eg);if(!tgt||!tgt.up)return {...fail(`next hop ${nh} from ${cur.name} is unreachable (no ARP reply)`,path,res,routed),dstName};
  const l2=l2Path(c,eg,tgt,memo as never);
  if(typeof l2==='string')return {...fail(`${cur.name} → ${nh}: ${l2}`,path,res,routed),dstName};
  for(const h of l2.hops){const last=path[path.length-1];if(last.device===h.dev){last.outPort=h.out;last.cable=h.cable.startsWith('stack:')?undefined:h.cable;if(h.vlan!==undefined)last.vlan=h.vlan;}else path.push({device:h.dev,outPort:h.out,cable:h.cable.startsWith('stack:')?undefined:h.cable,vlan:h.vlan});
   path.push({device:h.next,inPort:h.inPort,vlan:undefined});
   const pe=c.peer.get(h.dev+'|'+h.out);if(pe&&!pe.link.stack)res.push(resOf(pe.link,h.dev));}
  // collapse consecutive duplicates (a device both receiving and sending)
  for(let i=path.length-1;i>0;i--)if(path[i].device===path[i-1].device){path[i-1]={...path[i-1],...path[i],inPort:path[i-1].inPort??path[i].inPort,outPort:path[i].outPort??path[i-1].outPort};path.splice(i,1);}
  cur=tgt.dev;inIf=tgt;
 }

 return {...fail('forwarding loop (TTL expired)',path,res,routed),dstName};
}

export function simulateTraffic(board:Board,flows:Flow[]):TrafficResult{return withBoardCache(board,()=>simRaw(board,flows));}
function simRaw(board:Board,flows0:Flow[]):TrafficResult{
 const c=buildCtx(board),resMap=new Map<string,Res>(),memo=new Map<string,never>();
 // storm-control on the ingress access port caps broadcast / multicast / unknown-unicast floods (action shutdown err-disables)
 const stormFail=new Map<number,string>();
 const flows=flows0.map((f,i)=>{if(!f.cast)return f;const pe=[...c.peer.entries()].find(([k])=>k.startsWith(f.src+'|'));const sw=pe?.[1].peer;if(!sw||sw.dev.kind!=='switch')return f;
  const st=(sw.dev.net?.ifaces?.[sw.port] as {storm?:{broadcast?:number;multicast?:number;unicast?:number;action?:string}}|undefined)?.storm,lvl=st?.[f.cast==='unknown-unicast'?'unicast':f.cast];if(lvl===undefined)return f;
  const capM=pe![1].link.speed*lvl/100;if(f.rateMbps<=capM)return f;if(st!.action==='shutdown'){stormFail.set(i,`storm-control shut ${sw.dev.name} ${sw.port}: ${f.cast} above ${lvl}% (err-disabled)`);return f;}return {...f,rateMbps:capM};});
 const meta=new Map<string,{lenM:number}>();
 const resOf=(l:Link,fromDev:string):Res=>{const dir=l.a.dev.id===fromDev?'ab':'ba',key=l.id+'|'+dir;let r=resMap.get(key);if(!r){r={key,link:l,dir,cap:Math.max(1,l.speed*(l.eff??1)),udp:0,tcp:0,flows:[]};resMap.set(key,r);}return r;};
 const traced=flows.map((f,i)=>{const t=trace(c,f,resOf,memo);return stormFail.has(i)?{...t,ok:false,reason:stormFail.get(i)!,res:[]}:t;});
 // firewall connection capacity: flows beyond maxSessions on any firewall they cross fail (first come, first served)
 const fwCount=new Map<string,number>();traced.forEach((t,i)=>{if(!t.ok)return;for(const h of t.path){const d=board.devices.find(x=>x.id===h.device);if(d?.kind!=='firewall')continue;const lim=limitsOf(d).maxSessions;if(!lim)continue;const n=(fwCount.get(d.id)??0)+1;fwCount.set(d.id,n);if(n>lim){traced[i]={...t,ok:false,reason:`connection limit exceeded on ${d.name} (${lim} sessions)`,res:[]};break;}}});
 // offered UDP/ICMP per resource; TCP demand caps
 traced.forEach((t,i)=>{if(!t.ok)return;for(const r of t.res){r.flows.push(i);if(flows[i].proto!=='tcp')r.udp+=Math.max(0,flows[i].rateMbps);}});
 // UDP delivery: proportional drop at each oversubscribed resource along the path
 // UDP: a downstream link only sees what survived the upstream ones — iterate the per-hop arrival rates to a fixed point
 const offered=new Map<Res,number>();for(const r of resMap.values())offered.set(r,r.udp);
 let udpOut:number[]=traced.map(()=>0);
 for(let pass=0;pass<6;pass++){const arr=new Map<Res,number>();
  udpOut=traced.map((t,i)=>{if(!t.ok||flows[i].proto==='tcp')return 0;let rate=Math.max(0,flows[i].rateMbps);for(const r of t.res){arr.set(r,(arr.get(r)??0)+rate);rate*=Math.min(1,r.cap/Math.max(offered.get(r)!,1e-9));}return rate;});
  for(const [r,v] of arr)offered.set(r,v);}
 for(const r of resMap.values())r.udp=offered.get(r)??r.udp;
 // TCP: max-min fair water-filling on residual capacity
 const resid=new Map<Res,number>();for(const r of resMap.values())resid.set(r,Math.max(0,r.cap-Math.min(r.cap,r.udp)));
 const tcpIdx=traced.map((t,i)=>t.ok&&flows[i].proto==='tcp'?i:-1).filter(i=>i>=0);
 const alloc=new Map<number,number>(),active=new Set(tcpIdx);
 for(let guard=0;active.size&&guard<200;guard++){
  let inc=Infinity;
  for(const i of active)inc=Math.min(inc,Math.max(0,flows[i].rateMbps)-(alloc.get(i)??0));
  for(const r of resMap.values()){const n=r.flows.filter(i=>active.has(i)).length;if(n)inc=Math.min(inc,resid.get(r)!/n);}
  if(!isFinite(inc))break;
  for(const i of active){alloc.set(i,(alloc.get(i)??0)+inc);for(const r of traced[i].res)resid.set(r,resid.get(r)!-inc);}
  for(const i of [...active]){const full=(alloc.get(i)??0)>=flows[i].rateMbps-1e-9,sat=traced[i].res.some(r=>resid.get(r)!<=1e-9);if(full||sat)active.delete(i);}
 }
 for(const r of resMap.values())r.tcp=r.flows.filter(i=>flows[i].proto==='tcp').reduce((s,i)=>s+(alloc.get(i)??0),0);
 const util=(r:Res)=>(r.udp+r.tcp)/r.cap;
 const lenOf=(l:Link)=>{let m=meta.get(l.id);if(!m){let lenM=2;try{lenM=portStat(board,l.a.dev,l.a.port).lengthM??2;}catch{lenM=2;}m={lenM};meta.set(l.id,m);}return m.lenM;};
 const queue=(u:number)=>u<=1?10*u**4:Math.min(250,10+60*(u-1));
 const out:FlowResult[]=traced.map((t,i)=>{const f=flows[i];
  if(!t.ok)return {id:f.id,ok:false,reason:t.reason,path:t.path,hops:t.routed,latencyMs:0,jitterMs:0,lossPct:100,deliveredMbps:0};
  const delivered=f.proto==='tcp'?alloc.get(i)??0:udpOut[i];
  let lat=0.004*(t.path.length)+0.025*t.routed,jit2=0;let bott:Res|undefined;
  for(const r of t.res){const u=util(r);lat+=12000/(r.cap*1e3)+lenOf(r.link)*0.000005+queue(u);jit2+=(0.002+queue(u)*0.3)**2;if(!bott||u>util(bott))bott=r;}
  const tcpSat=f.proto==='tcp'&&t.res.some(r=>util(r)>=0.999)&&delivered<f.rateMbps-1e-6;
  const loss=f.rateMbps<=0?0:f.proto==='tcp'?(tcpSat?0.5:0):Math.max(0,(1-delivered/f.rateMbps)*100);
  return {id:f.id,ok:true,path:t.path,hops:t.routed,latencyMs:r3(lat),jitterMs:r3(Math.sqrt(jit2)),lossPct:r3(loss),deliveredMbps:r3(delivered),...(bott&&util(bott)>=0.999?{bottleneck:{cable:bott.link.cables[0]??bott.link.id,capacityMbps:bott.cap}}:{})};});
 const links:Record<string,LinkLoad>={},ports:Record<string,PortLoad>={};
 for(const l of c.links){if(l.stack||l.wifi)continue;const ab=resMap.get(l.id+'|ab'),ba=resMap.get(l.id+'|ba');const cap=Math.max(1,l.speed*(l.eff??1));
  const carried=(r?:Res)=>r?Math.min(r.cap,r.udp+r.tcp):0,excess=(r?:Res)=>r?Math.max(0,r.udp+r.tcp-r.cap):0;
  const ll:LinkLoad={cable:l.cables[0]??l.id,aToBMbps:r3(carried(ab)),bToAMbps:r3(carried(ba)),capacityMbps:cap,util:r3(Math.max(ab?util(ab):0,ba?util(ba):0)),dropsPps:Math.round((excess(ab)+excess(ba))*1e6/8/1000)};
  for(const cid of l.cables)links[cid]={...ll,cable:cid};
  const pa=l.a.dev.id+':'+l.a.port,pb=l.b.dev.id+':'+l.b.port;
  ports[pa]={outBps:Math.round(carried(ab)*1e6),inBps:Math.round(carried(ba)*1e6),dropsPps:Math.round(excess(ab)*1e6/8/1000),util:r3(Math.max(carried(ab),carried(ba))/cap)};
  ports[pb]={outBps:Math.round(carried(ba)*1e6),inBps:Math.round(carried(ab)*1e6),dropsPps:Math.round(excess(ba)*1e6/8/1000),util:r3(Math.max(carried(ab),carried(ba))/cap)};}
 const warnings:string[]=[];
 out.forEach((r,i)=>{const f=flows[i],t=traced[i],name=f.label??`${t.srcName}→${t.dstName}`;
  if(!r.ok){warnings.push(`Flow ${name} fails: ${r.reason}`);return;}
  if(f.app==='voice'&&(r.lossPct>1||r.jitterMs>30||r.latencyMs>150))warnings.push(`Voice flow ${name} sees ${r.lossPct.toFixed(1)}% loss, ${r.jitterMs.toFixed(1)} ms jitter — calls will break up`);
  else if(f.app==='video'&&(r.lossPct>2||r.jitterMs>50))warnings.push(`Video flow ${name} sees ${r.lossPct.toFixed(1)}% loss, ${r.jitterMs.toFixed(1)} ms jitter — video will freeze/pixelate`);
  else if(f.proto!=='tcp'&&r.lossPct>0.5)warnings.push(`UDP flow ${name} loses ${r.lossPct.toFixed(1)}% of its packets`);
  if(f.proto==='tcp'&&r.deliveredMbps<f.rateMbps*0.95)warnings.push(`TCP flow ${name} throttled to ${r.deliveredMbps.toFixed(0)} of ${f.rateMbps} Mb/s (congestion)`);});
 for(const r of resMap.values()){const u=util(r);if(u>1.0001){const l=r.link,from=r.dir==='ab'?l.a:l.b,to=r.dir==='ab'?l.b:l.a;warnings.push(`Link ${from.dev.name} → ${to.dev.name} oversubscribed ${Math.round(u*100)}% (${Math.round(r.udp+r.tcp)} Mb/s offered on ${r.cap} Mb/s)`);}}
 return {flows:out,links,ports,warnings};
}

const TEMPLATES:Record<'web'|'east-west'|'elephant'|'voice',Omit<Flow,'id'|'src'|'dst'>>={
 web:{proto:'tcp',dport:443,rateMbps:50,app:'web',dscp:0},
 'east-west':{proto:'tcp',dport:9000,rateMbps:10000,app:'storage',dscp:10},
 elephant:{proto:'tcp',dport:873,rateMbps:40000,app:'backup',dscp:8},
 voice:{proto:'udp',dport:16384,rateMbps:0.1,app:'voice',dscp:46},
};
/** Flow template for a named traffic mix (fill in id/src/dst). */
export function presetMix(name:'web'|'east-west'|'elephant'|'voice'):Omit<Flow,'id'|'src'|'dst'>{return {...TEMPLATES[name]};}

/** Sensible starter flows for a board: hosts → a server (web), phones → each other (voice), cross-rack east-west and backup elephants. */
export function defaultFlows(board:Board):Flow[]{
 const c=buildCtx(board),hosts=board.devices.filter(d=>isHostDev(d)&&(c.ifs.get(d.id)?.[0]?.ip));const out:Flow[]=[];
 const servers=hosts.filter(d=>d.kind==='server'),clients=hosts.filter(d=>d.kind==='workstation'||d.kind==='ap'),phones=hosts.filter(d=>d.kind==='phone');
 const subnet=(d:Device)=>{const i=c.ifs.get(d.id)![0];return i.ip!.split('.').slice(0,3).join('.');};
 for(const cl of clients){const sv=servers[0];const dst=sv?sv.id:hostAddressOf(cl).gateway;if(dst)out.push({id:`web-${cl.id}`,src:cl.id,dst,...presetMix('web'),label:`${cl.name} web`});}
 for(let i=0;i<phones.length;i++){const peer=phones[(i+1)%phones.length];const dst=peer&&peer!==phones[i]?peer.id:hostAddressOf(phones[i]).gateway;if(dst)out.push({id:`voice-${phones[i].id}`,src:phones[i].id,dst,...presetMix('voice'),label:`${phones[i].name} call`});}
 const racks=new Map<string,Device[]>();for(const s of servers){const k=subnet(s);racks.set(k,[...(racks.get(k)??[]),s]);}
 const groups=[...racks.values()];
 if(groups.length>1){for(let g=0;g<groups.length;g++){const a=groups[g],b=groups[(g+1)%groups.length];a.forEach((s,i)=>{const d=b[i%b.length];out.push({id:`ew-${s.id}-${d.id}`,src:s.id,dst:d.id,...presetMix('east-west'),label:`${s.name} → ${d.name}`});});
  out.push({id:`backup-${a[0].id}`,src:a[0].id,dst:b[b.length-1].id,...presetMix('elephant'),label:`${a[0].name} backup`});}}
 else if(servers.length>1)for(let i=1;i<servers.length;i++)out.push({id:`ew-${servers[0].id}-${servers[i].id}`,src:servers[0].id,dst:servers[i].id,...presetMix('east-west'),rateMbps:1000});
 return out;
}
