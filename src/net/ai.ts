/* AI fabric model: GPU hosts (servers with 400/800G NICs, GB200/GB300 compute trays, Grand Teton / HGX), NVLink
   domains (inside an NVL72 rack, or inside one HGX host), and a collective-communication job (ring / tree all-reduce)
   over the RoCEv2 fabric. Lossless only when every hop on the path and both hosts run PFC on priority 3; ECN (DCQCN)
   marks at the WRED thresholds and slows senders before PFC has to pause; a congested hop without PFC drops, and
   RoCE's go-back-N recovery collapses goodput. Rates come from the traffic engine (ECMP, failed links, capacity). */
import type {Board,Device} from '../board.ts';
import {ports} from '../board.ts';
import {portMaxRate} from '../portTelemetry.ts';
import {physicalPortForSlot} from '../physicalPorts.ts';
import {buildCtx,ifName,ecmpRoutes} from './topology.ts';
import {cliPortName} from '../cli/common.ts';
import {specFor} from '../specs/index.ts';
import {faultOn} from './faults.ts';
import {simulateTraffic,type Flow,type TrafficResult} from './traffic.ts';

export type AiJobOpts={/** GPU count or host ids; default: every GPU host's GPUs */gpus?:number|string[];pattern?:'ring'|'tree';sizeMB:number;/** priority the RoCE traffic class uses (default 3) */prio?:number};
export type AiJobResult={ok:boolean;reason?:string;jctMs:number;bottleneck:{kind:'nvlink'|'nic'|'fabric'|'none';cable?:string;device?:string;util?:number;detail:string};
 pfcPauses:number;ecnMarks:number;drops:number;lossless:boolean;gpus:number;/** GPUs available on the board */maxGpus:number;/** worst offered load ÷ capacity on any fabric link (util is capped at 1) */offeredX:number;/** flows that could not be routed, summarised */unrouted:string[];hosts:string[];domains:string[][];fabricLoadMbps:number;steps:{name:string;ms:number}[];notes:string[]};

const NVLINK_GBPS_PER_GPU=900*8; // NVLink 5: 900 GB/s per direction per GPU
/** Frontend / storage / DPU ports (BlueField-3, BF3, DPU, "frontend", "storage") never carry the collective. */
const FRONTEND=/bluefield|\bbf-?3\b|\bdpu\b|front-?end|storage/i;
export const isFrontendPort=(d:Device,p:string)=>{let lbl='';try{lbl=physicalPortForSlot(d,p)?.label??'';}catch{lbl='';}const role=String((d.net?.ifaces?.[p] as {role?:string;description?:string}|undefined)?.role??'')+' '+String(d.net?.ifaces?.[p]?.description??'');return FRONTEND.test(lbl)||FRONTEND.test(role);};
/** Backend RDMA rails: ConnectX ports at 200G+ that are not frontend/DPU/storage ports. */
export const nicPorts=(d:Device)=>ports(d).filter(p=>portMaxRate(d,p)>=200000&&!isFrontendPort(d,p));
export const isGpuHost=(d:Device)=>d.kind==='server'&&(/gb[23]00|grand-teton|dgx|hgx|nvl/i.test(String(d.modelKey??d.reference??''))||ports(d).some(p=>portMaxRate(d,p)>=400000&&!isFrontendPort(d,p)));
export const gpusPerHost=(d:Device)=>/gb[23]00/i.test(String(d.modelKey??''))?4:8;
/** NVLink domain: every GPU host in an NVL72-style rack (rack name or model says NVL / GB200 / GB300), otherwise the host alone. */
function domainsOf(b:Board,hosts:Device[]):Device[][]{const by=new Map<string,Device[]>();
 for(const h of hosts){const rk=b.racks.find(r=>r.id===h.rack),nvl=/gb[23]00/i.test(String(h.modelKey??''))||/nvl|gb[23]00/i.test(`${rk?.name??''} ${(rk as {cabinet?:string}|undefined)?.cabinet??''}`);const k=nvl&&h.rack?`rack:${h.rack}`:`host:${h.id}`;by.set(k,[...(by.get(k)??[]),h]);}
 return [...by.values()];}
type Roce={enable?:boolean;mode?:string;pfcPrio?:number[];ecn?:{minKB?:number;maxKB?:number}};
/** PFC on `prio` at a network device: NVUE `qos roce mode lossless`, or the generic qos.pfc list. */
export function pfcOn(d:Device,prio=3):boolean{const n=(d.net??{}) as {roce?:Roce;qos?:{pfc?:number[]}};const r=n.roce;
 if(r&&r.enable!==false&&r.mode==='lossless'&&(r.pfcPrio??[3]).includes(prio))return true;return (n.qos?.pfc??[]).includes(prio);}
export function ecnOn(d:Device):boolean{const n=(d.net??{}) as {roce?:Roce;qos?:{ecn?:unknown}};return !!(n.roce&&n.roce.enable!==false&&n.roce.ecn)||!!n.qos?.ecn;}
/** PFC on the GPU host NICs (`mlnx_qos --pfc 0,0,0,1,0,0,0,0`): every connected RDMA NIC must have the priority enabled. */
export function hostPfcOn(b:Board,d:Device,prio=3):boolean{const q=((d.net??{}) as {hostQos?:Record<string,{pfc:number[]}>;qos?:{pfc?:number[]}});if((q.qos?.pfc??[]).includes(prio))return true;
 const nics=nicPorts(d).filter(p=>b.cables.some(c=>(c.a.device===d.id&&c.a.port===p)||(c.b.device===d.id&&c.b.port===p)));if(!nics.length)return false;
 return nics.every(p=>q.hostQos?.[ifNameHost(d,p)]?.pfc?.[prio]===1)||Object.values(q.hostQos??{}).some(x=>x.pfc?.[prio]===1)&&nics.length===1;}
const ifNameHost=(d:Device,p:string)=>ifName(d,p);

export function aiJob(b:Board,o:AiJobOpts):AiJobResult{
 const prio=o.prio??3,pattern=o.pattern??'ring',notes:string[]=[];
 const all=b.devices.filter(isGpuHost).sort((x,y)=>x.name<y.name?-1:1);
 const maxGpus=all.reduce((t,h)=>t+gpusPerHost(h),0);const want=o.gpus??maxGpus;
 let hosts:Device[];if(Array.isArray(want))hosts=want.map(id=>b.devices.find(d=>d.id===id)!).filter(Boolean);else{hosts=[];let n=0;for(const h of all){if(n>=want)break;hosts.push(h);n+=gpusPerHost(h);}}
 const fail=(reason:string,unrouted:string[]=[]):AiJobResult=>{const gp=hosts.reduce((t,h)=>t+gpusPerHost(h),0),dd=hosts.length?domainsOf(b,hosts):[];return {ok:false,reason,jctMs:Infinity,bottleneck:{kind:'none',detail:reason},pfcPauses:0,ecnMarks:0,drops:0,lossless:false,gpus:typeof want==='number'?Math.min(want,gp):gp,maxGpus,offeredX:0,unrouted,hosts:hosts.map(h=>h.id),domains:dd.map(x=>x.map(h=>h.id)),fabricLoadMbps:0,steps:[],notes};};
 if(!hosts.length)return fail('no GPU hosts on the board (servers with 400/800G NICs or GB200/GB300/HGX trays)');
 const G=Math.min(typeof want==='number'?want:Infinity,hosts.reduce((t,h)=>t+gpusPerHost(h),0)),S=o.sizeMB*8; // megabits
 const doms=domainsOf(b,hosts),K=doms.length,gpd=G/K,steps:AiJobResult['steps']=[];
 // 1) intra-domain over NVLink: reduce-scatter + all-gather of the domain's share
 const nvMs=gpd>1?(2*(gpd-1)/gpd)*S/(NVLINK_GBPS_PER_GPU*1000)*1000:0;steps.push({name:`NVLink ${pattern} inside ${K===1?'the domain':`${K} domains`} (${Math.round(gpd)} GPUs each)`,ms:r3(nvMs)});
 if(K===1){notes.push('All GPUs share one NVLink domain: the collective never touches the Ethernet fabric.');
  return {ok:true,jctMs:r3(nvMs),bottleneck:{kind:'nvlink',detail:`NVLink ${NVLINK_GBPS_PER_GPU/8} GB/s per GPU`},pfcPauses:0,ecnMarks:0,drops:0,lossless:true,gpus:G,maxGpus,offeredX:0,unrouted:[],hosts:hosts.map(h=>h.id),domains:doms.map(d=>d.map(h=>h.id)),fabricLoadMbps:0,steps,notes};}
 // PFC storm: a stuck receiver pauses forever and the pause spreads hop by hop (unless the PFC watchdog breaks it)
 {const st=b.devices.find(d=>d.kind==='switch'&&faultOn(b,'pfc-storm',d.id));if(st){const wd=!!(st.net as {roce?:{pfcWatchdog?:boolean}}|undefined)?.roce?.pfcWatchdog;
  if(!wd)return {...fail(`PFC storm on ${st.name}: pause frames never stop, the lossless class is stalled across the fabric (no drops, no progress). Enable the PFC watchdog and fix the stuck port.`),pfcPauses:1_000_000};
  notes.push(`PFC watchdog on ${st.name} broke the storm: the stuck queue drops instead of pausing.`);}}
 // 2) inter-domain over the RoCE fabric: rail-matched host pairs between domains
 const c=buildCtx(b);const upNic=(h:Device)=>nicPorts(h).filter(p=>c.peer.get(h.id+'|'+p)?.link.up);
 {const dead=hosts.filter(h=>!upNic(h).length);if(dead.length)return fail(`${dead.map(h=>h.name).slice(0,3).join(', ')}${dead.length>3?` and ${dead.length-3} more`:''} ${dead.length>1?'have':'has'} no working fabric NIC link`);}
 const nicMbps=(h:Device)=>upNic(h).reduce((t,p)=>t+(c.peer.get(h.id+'|'+p)!.link.speed),0);
 // rail-optimised: every host pair exchanges one flow per rail (NIC); rail r leaves on NIC r, so host links are never the
 // shared resource — the fabric is. Paths (ECMP-hashed per rail) come from the traffic engine; rates are then shared per link.
 const rails=(h:Device)=>upNic(h).map(p=>({p,mbps:c.peer.get(h.id+'|'+p)!.link.speed}));
 const pairsFor=(shift:number)=>{const f:{flow:Flow;host:Device;rail:number;mbps:number}[]=[];doms.forEach((d,i)=>{const nx=doms[(i+shift)%K];d.forEach((h,j)=>{const peer=nx[j%nx.length];if(peer.id===h.id)return;rails(h).forEach((r,ri)=>f.push({flow:{id:`${h.name}>${peer.name}#${ri}` /* names, not generated ids: ECMP hashing is identical every time the pod is built */,src:h.id,dst:peer.id,proto:'udp',dport:4791,rateMbps:1,label:'RoCEv2'},host:h,rail:ri,mbps:r.mbps}));});});return f;};
 const plans=pattern==='ring'?[{name:`ring all-reduce across ${K} domains`,f:pairsFor(1),dataMb:2*(K-1)/K*S/Math.max(1,doms[0].length)}]
  :Array.from({length:Math.max(1,Math.ceil(Math.log2(K)))},(_,k)=>({name:`tree step ${k+1} (distance ${2**k})`,f:pairsFor(2**k),dataMb:2*S/Math.max(1,doms[0].length)/Math.max(1,Math.ceil(Math.log2(K)))}));
 const headroomNotes=new Set<string>();let pauses=0,marks=0,drops=0,lossless=true,fabricLoad=0,total=nvMs;let worst:{util:number;cable?:string;detail:string;kind:'nic'|'fabric'}={util:0,detail:'host NIC line rate',kind:'nic'};
 const hostIds=new Set(hosts.map(h=>h.id));
 const unrouted:string[]=[];let offeredX=0;
 for(const st0 of plans){const tr0=simulateTraffic(b,st0.f.map(x=>x.flow));
  // a rail whose flow cannot be routed is left out (the collective rehashes onto the remaining rails); summarise per host pair
  const badIdx=new Set(tr0.flows.map((f,i)=>f.ok?-1:i).filter(i=>i>=0));
  if(badIdx.size){const by=new Map<string,{n:number;why:string}>();for(const i of badIdx){const x=st0.f[i],peer=b.devices.find(d=>d.id===x.flow.dst)!,k=`${x.host.name} → ${peer.name}`;const e=by.get(k)??{n:0,why:String(tr0.flows[i].reason??'unroutable').replace(/flow \S+ /,'')};e.n++;by.set(k,e);}
   for(const [k,e] of by)unrouted.push(`${k}: ${e.n} rail${e.n>1?'s':''} unroutable (${e.why})`);}
  const st={...st0,f:st0.f.filter((_,i)=>!badIdx.has(i))};
  const lost=hosts.filter(h=>st0.f.some(x=>x.host.id===h.id)&&!st.f.some(x=>x.host.id===h.id));
  if(lost.length)return fail(`${lost.map(h=>h.name).slice(0,3).join(', ')}${lost.length>3?` and ${lost.length-3} more`:''} cannot reach ${lost.length>1?'their':'its'} ring peer on any rail — ${unrouted[0]??'no route'}`,unrouted);
  const tr={...tr0,flows:tr0.flows.filter((_,i)=>!badIdx.has(i))};
  // fabric hops of each flow (host links excluded: rail r leaves and arrives on NIC r)
  const hostCable=(cab:string)=>{const cb=b.cables.find(x=>x.id===cab);return !!cb&&(hostIds.has(cb.a.device)||hostIds.has(cb.b.device));};
  const hopsOf=tr.flows.map(f=>f.path.filter(h=>h.cable&&!hostIds.has(h.device)&&!hostCable(h.cable)).map(h=>({key:h.cable+'|'+h.device,cable:h.cable!,from:h.device})));
  const offered=new Map<string,number>(),users=new Map<string,number[]>();
  hopsOf.forEach((hs,fi)=>hs.forEach(h=>{offered.set(h.key,(offered.get(h.key)??0)+st.f[fi].mbps);(users.get(h.key)??users.set(h.key,[]).get(h.key)!).push(fi);}));
  const cap=(cab:string)=>{const l=c.links.find(x=>x.cables.includes(cab)||x.members?.some(m=>m.cable===cab));return Math.max(1,(l?.speed??1)*(l?.eff??1));};
  // adaptive routing (Spectrum-X / DLB-style): on a routed hop, traffic spreads over the whole equal-cost group toward its
  // destination, so a member's load is the group's offered load ÷ the group's capacity (a failed member shrinks the group)
  const groupOf=new Map<string,string>();const gOff=new Map<string,number>(),gCap=new Map<string,number>();
  hopsOf.forEach((hs,fi)=>{const dstIp=c.ifs.get(st.f[fi].flow.dst)?.find(i=>i.ip)?.ip;hs.forEach(h=>{const dev=b.devices.find(d=>d.id===h.from)!;let key=h.key;
    if(dstIp&&dev.kind==='switch'){const rs=ecmpRoutes(c,dev,dstIp);if(rs.length>1){const cabs=rs.map(r=>{const i=(c.ifs.get(dev.id)??[]).find(x=>x.name===r.iface);return i?.port?c.peer.get(dev.id+'|'+i.port)?.link:undefined;}).filter((l):l is NonNullable<typeof l>=>!!l&&l.up).map(l=>l.cables[0]).sort();
     if(cabs.includes(h.cable)){key='G|'+h.from+'|'+cabs.join(',');if(!gCap.has(key))gCap.set(key,cabs.reduce((t,cb)=>t+cap(cb),0));}}}
    groupOf.set(h.key+'#'+fi,key);gOff.set(key,(gOff.get(key)??0)+st.f[fi].mbps);});});
  const util=new Map<string,number>();for(const [k,off] of offered)util.set(k,off/cap(k.split('|')[0]));
  const flowUtil=(fi:number,hk:string)=>{const g=groupOf.get(hk+'#'+fi)??hk;return g.startsWith('G|')?gOff.get(g)!/gCap.get(g)!:util.get(hk)??0;};
  for(const [g,off] of gOff)if(g.startsWith('G|')){const u=off/gCap.get(g)!;for(const cb of g.split('|')[2].split(','))for(const k of util.keys())if(k.startsWith(cb+'|'))util.set(k,u);}
  let goodput=1;
  for(const [k,u] of util){fabricLoad+=Math.min(offered.get(k)!,cap(k.split('|')[0]));const [cab,from]=k.split('|');offeredX=Math.max(offeredX,u);
   if(u>worst.util){const cb=b.cables.find(x=>x.id===cab);const a=b.devices.find(d=>d.id===cb?.a.device),z=b.devices.find(d=>d.id===cb?.b.device);worst={util:u,cable:cab,kind:'fabric',detail:`${a?.name} ${a&&cb?cliPortName(b,a,cb.a.port):''} ↔ ${z?.name} ${z&&cb?cliPortName(b,z,cb.b.port):''}: offered load ${u>1?`${r1(u)}× its capacity (link at 100 %${'%PAUSE%'})`:`${Math.round(u*100)} % of capacity`}`};}
   if(u<=1)continue;
   const fl=users.get(k)!,pathDevs=new Set(fl.flatMap(fi=>tr.flows[fi].path.map(h=>h.device)));
   const e2e=[...pathDevs].every(id=>{const d=b.devices.find(x=>x.id===id)!;return d.kind==='server'?hostPfcOn(b,d,prio):pfcOn(d,prio);});
   const tx=b.devices.find(d=>d.id===from)!,cb=b.cables.find(x=>x.id===cab)!,rx=b.devices.find(d=>d.id===(cb.a.device===from?cb.b.device:cb.a.device))!;
   const ecn=ecnOn(rx)||ecnOn(tx),excessPkts=(offered.get(k)!-cap(cab))*1e6/8/4096/1000; // excess 4 KB packets per ms
   const upstream=fl.reduce((t,fi)=>t+hopsOf[fi].findIndex(h=>h.key===k)+1,0)/fl.length; // pause frames hop back toward the senders
   // PFC headroom: after sending PAUSE the receiver must still absorb what is in flight on the cable and in the sender's pipeline
   // (≈ 2 × cable delay × rate + 2 MTU + response time); a long 400/800G link can need more than the port's buffer share → drops despite PFC
   let headroomShort=false;if(e2e){const len=(cb as {lengthM?:number}).lengthM??3; /* fabric DAC/AOC/fibre run length (default rack-scale 3 m) */const gbps=cap(cab)/1000;
    const needKB=(gbps*1e9*2*len*5e-9/8+2*9216+gbps*1e9*1e-6/8)/1024;const sp=specFor(rx) as {bufferMB?:number}|undefined;const nports=Math.max(8,ports(rx).length);const haveKB=sp?.bufferMB?sp.bufferMB*1024*0.2/nports:Infinity; /* ~20 % of the shared buffer reserved as headroom, split across ports */
    if(needKB>haveKB){headroomShort=true;headroomNotes.add(`${rx.name}: PFC headroom ${Math.round(needKB)} KB needed for a ${Math.round(len)} m ${gbps}G link but only ~${Math.round(haveKB)} KB per priority available — pauses arrive too late and packets drop`);}}
   if(e2e&&headroomShort){drops+=Math.round(excessPkts*50);pauses+=Math.round(excessPkts*upstream);lossless=false;}
   else if(e2e){pauses+=Math.round(excessPkts*(ecn?0.3:1)*upstream);if(ecn)marks+=Math.round(excessPkts*20);}
   else{lossless=false;drops+=Math.round(excessPkts*1000);{const loss=(u-1)/u;goodput=Math.min(goodput,1/(1+4*loss));} /* go-back-N: every lost packet re-sends the window behind it */if(ecn)marks+=Math.round(excessPkts*20);}}
  // each rail flow runs at its line rate divided by the worst oversubscription on its path; the collective waits for the slowest host
  const hostRate=new Map<string,number>();st.f.forEach((x,fi)=>{const m=Math.max(1,...hopsOf[fi].map(h=>flowUtil(fi,h.key)));hostRate.set(x.host.id,(hostRate.get(x.host.id)??0)+x.mbps/m);});
  const rate=Math.min(...hostRate.values())*goodput*(lossless&&marks?0.97:1);
  if(worst.util<=1)worst={util:worst.util,cable:worst.cable,kind:'nic',detail:`host NICs (${Math.round(Math.min(...hosts.map(nicMbps))/1000)}G per host) — the fabric has headroom (${Math.round(worst.util*100)} % peak)`};
  const ms=st.dataMb/Math.max(1,rate)*1000;steps.push({name:st.name,ms:r3(ms)});total+=ms;}
 if(worst.detail.includes('%PAUSE%'))worst.detail=worst.detail.replace('%PAUSE%',lossless?', excess held back by PFC pauses':', excess dropped');
 for(const h of headroomNotes)notes.push(h);
 if(unrouted.length)notes.push(`${unrouted.length} host pair${unrouted.length>1?'s':''} lost a rail (BGP withdrew the path); traffic rehashed onto the remaining rails.`);
 if(!lossless)notes.push('A congested hop has no PFC on the RoCE priority: packets drop and RoCE go-back-N retransmits collapse goodput. Enable PFC (priority 3) on every switch hop and on the host NICs (mlnx_qos).');
 else if(pauses){const fmt=(n:number)=>n>=1e6?`${(n/1e6).toFixed(1)} M`:n>=1e3?`${Math.round(n/1e3)} k`:String(n);
  notes.push(marks?`ECN marked ${fmt(marks)} packets so DCQCN slowed the senders, but the fabric still sent ${fmt(pauses)} PFC pauses (about ${fmt(Math.round(pauses/0.3))} without ECN): the offered load is ${Math.round(offeredX*10)/10}× the bottleneck's capacity, so only more or faster uplinks remove the pausing.`:`Congestion is absorbed by ${fmt(pauses)} PFC pauses that propagate upstream; enable ECN so senders back off before the fabric pauses.`);}
 return {ok:true,jctMs:r3(total),bottleneck:worst.util>0?{kind:worst.kind,cable:worst.cable,util:r3(Math.min(1,worst.util)),detail:worst.detail}:{kind:'nic',detail:'host NIC line rate'},pfcPauses:pauses,ecnMarks:marks,drops,lossless,gpus:G,maxGpus,offeredX:r3(offeredX),unrouted,hosts:hosts.map(h=>h.id),domains:doms.map(d=>d.map(h=>h.id)),fabricLoadMbps:Math.round(fabricLoad),steps,notes};}
const r3=(x:number)=>Math.round(x*1000)/1000,r1=(x:number)=>Math.round(x*10)/10;
