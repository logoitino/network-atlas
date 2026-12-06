/* AI fabric model: GPU hosts (servers with 400/800G NICs, GB200/GB300 compute trays, Grand Teton / HGX), NVLink
   domains (inside an NVL72 rack, or inside one HGX host), and a collective-communication job (ring / tree all-reduce)
   over the RoCEv2 fabric. Lossless only when every hop on the path and both hosts run PFC on priority 3; ECN (DCQCN)
   marks at the WRED thresholds and slows senders before PFC has to pause; a congested hop without PFC drops, and
   RoCE's go-back-N recovery collapses goodput. Rates come from the traffic engine (ECMP, failed links, capacity). */
import type {Board,Device} from '../board.ts';
import {ports} from '../board.ts';
import {portMaxRate} from '../portTelemetry.ts';
import {physicalPortForSlot} from '../physicalPorts.ts';
import {buildCtx,ifName} from './topology.ts';
import {simulateTraffic,type Flow,type TrafficResult} from './traffic.ts';

export type AiJobOpts={gpus:number|string[];pattern?:'ring'|'tree';sizeMB:number;/** priority the RoCE traffic class uses (default 3) */prio?:number};
export type AiJobResult={ok:boolean;reason?:string;jctMs:number;bottleneck:{kind:'nvlink'|'nic'|'fabric'|'none';cable?:string;device?:string;util?:number;detail:string};
 pfcPauses:number;ecnMarks:number;drops:number;lossless:boolean;gpus:number;hosts:string[];domains:string[][];fabricLoadMbps:number;steps:{name:string;ms:number}[];notes:string[]};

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
 let hosts:Device[];if(Array.isArray(o.gpus))hosts=o.gpus.map(id=>b.devices.find(d=>d.id===id)!).filter(Boolean);else{hosts=[];let n=0;for(const h of all){if(n>=o.gpus)break;hosts.push(h);n+=gpusPerHost(h);}}
 const fail=(reason:string):AiJobResult=>({ok:false,reason,jctMs:Infinity,bottleneck:{kind:'none',detail:reason},pfcPauses:0,ecnMarks:0,drops:0,lossless:false,gpus:0,hosts:hosts.map(h=>h.id),domains:[],fabricLoadMbps:0,steps:[],notes});
 if(!hosts.length)return fail('no GPU hosts on the board (servers with 400/800G NICs or GB200/GB300/HGX trays)');
 const G=Math.min(typeof o.gpus==='number'?o.gpus:Infinity,hosts.reduce((t,h)=>t+gpusPerHost(h),0)),S=o.sizeMB*8; // megabits
 const doms=domainsOf(b,hosts),K=doms.length,gpd=G/K,steps:AiJobResult['steps']=[];
 // 1) intra-domain over NVLink: reduce-scatter + all-gather of the domain's share
 const nvMs=gpd>1?(2*(gpd-1)/gpd)*S/(NVLINK_GBPS_PER_GPU*1000)*1000:0;steps.push({name:`NVLink ${pattern} inside ${K===1?'the domain':`${K} domains`} (${Math.round(gpd)} GPUs each)`,ms:r3(nvMs)});
 if(K===1){notes.push('All GPUs share one NVLink domain: the collective never touches the Ethernet fabric.');
  return {ok:true,jctMs:r3(nvMs),bottleneck:{kind:'nvlink',detail:`NVLink ${NVLINK_GBPS_PER_GPU/8} GB/s per GPU`},pfcPauses:0,ecnMarks:0,drops:0,lossless:true,gpus:G,hosts:hosts.map(h=>h.id),domains:doms.map(d=>d.map(h=>h.id)),fabricLoadMbps:0,steps,notes};}
 // 2) inter-domain over the RoCE fabric: rail-matched host pairs between domains
 const c=buildCtx(b);const upNic=(h:Device)=>nicPorts(h).filter(p=>c.peer.get(h.id+'|'+p)?.link.up);
 for(const h of hosts)if(!upNic(h).length)return fail(`${h.name} has no working fabric NIC link`);
 const nicMbps=(h:Device)=>upNic(h).reduce((t,p)=>t+(c.peer.get(h.id+'|'+p)!.link.speed),0);
 // rail-optimised: every host pair exchanges one flow per rail (NIC); rail r leaves on NIC r, so host links are never the
 // shared resource — the fabric is. Paths (ECMP-hashed per rail) come from the traffic engine; rates are then shared per link.
 const rails=(h:Device)=>upNic(h).map(p=>({p,mbps:c.peer.get(h.id+'|'+p)!.link.speed}));
 const pairsFor=(shift:number)=>{const f:{flow:Flow;host:Device;rail:number;mbps:number}[]=[];doms.forEach((d,i)=>{const nx=doms[(i+shift)%K];d.forEach((h,j)=>{const peer=nx[j%nx.length];if(peer.id===h.id)return;rails(h).forEach((r,ri)=>f.push({flow:{id:`${h.id}>${peer.id}#${ri}`,src:h.id,dst:peer.id,proto:'udp',dport:4791,rateMbps:1,label:'RoCEv2'},host:h,rail:ri,mbps:r.mbps}));});});return f;};
 const plans=pattern==='ring'?[{name:`ring all-reduce across ${K} domains`,f:pairsFor(1),dataMb:2*(K-1)/K*S/Math.max(1,doms[0].length)}]
  :Array.from({length:Math.max(1,Math.ceil(Math.log2(K)))},(_,k)=>({name:`tree step ${k+1} (distance ${2**k})`,f:pairsFor(2**k),dataMb:2*S/Math.max(1,doms[0].length)/Math.max(1,Math.ceil(Math.log2(K)))}));
 let pauses=0,marks=0,drops=0,lossless=true,fabricLoad=0,total=nvMs;let worst:{util:number;cable?:string;detail:string;kind:'nic'|'fabric'}={util:0,detail:'host NIC line rate',kind:'nic'};
 const hostIds=new Set(hosts.map(h=>h.id));
 for(const st of plans){const tr=simulateTraffic(b,st.f.map(x=>x.flow));const bad=tr.flows.find(f=>!f.ok);if(bad)return fail(`flow ${bad.id} cannot cross the fabric: ${bad.reason}`);
  // fabric hops of each flow (host links excluded: rail r leaves and arrives on NIC r)
  const hostCable=(cab:string)=>{const cb=b.cables.find(x=>x.id===cab);return !!cb&&(hostIds.has(cb.a.device)||hostIds.has(cb.b.device));};
  const hopsOf=tr.flows.map(f=>f.path.filter(h=>h.cable&&!hostIds.has(h.device)&&!hostCable(h.cable)).map(h=>({key:h.cable+'|'+h.device,cable:h.cable!,from:h.device})));
  const offered=new Map<string,number>(),users=new Map<string,number[]>();
  hopsOf.forEach((hs,fi)=>hs.forEach(h=>{offered.set(h.key,(offered.get(h.key)??0)+st.f[fi].mbps);(users.get(h.key)??users.set(h.key,[]).get(h.key)!).push(fi);}));
  const cap=(cab:string)=>{const l=c.links.find(x=>x.cables.includes(cab)||x.members?.some(m=>m.cable===cab));return Math.max(1,(l?.speed??1)*(l?.eff??1));};
  const util=new Map<string,number>();for(const [k,off] of offered)util.set(k,off/cap(k.split('|')[0]));
  let goodput=1;
  for(const [k,u] of util){fabricLoad+=Math.min(offered.get(k)!,cap(k.split('|')[0]));const [cab,from]=k.split('|');
   if(u>worst.util){const cb=b.cables.find(x=>x.id===cab);const a=b.devices.find(d=>d.id===cb?.a.device),z=b.devices.find(d=>d.id===cb?.b.device);worst={util:u,cable:cab,kind:'fabric',detail:`${a?.name} ${cb?.a.port} ↔ ${z?.name} ${cb?.b.port} at ${Math.round(u*100)} % of its capacity`};}
   if(u<=1)continue;
   const fl=users.get(k)!,pathDevs=new Set(fl.flatMap(fi=>tr.flows[fi].path.map(h=>h.device)));
   const e2e=[...pathDevs].every(id=>{const d=b.devices.find(x=>x.id===id)!;return d.kind==='server'?hostPfcOn(b,d,prio):pfcOn(d,prio);});
   const tx=b.devices.find(d=>d.id===from)!,cb=b.cables.find(x=>x.id===cab)!,rx=b.devices.find(d=>d.id===(cb.a.device===from?cb.b.device:cb.a.device))!;
   const ecn=ecnOn(rx)||ecnOn(tx),excessPkts=(offered.get(k)!-cap(cab))*1e6/8/4096/1000; // excess 4 KB packets per ms
   const upstream=fl.reduce((t,fi)=>t+hopsOf[fi].findIndex(h=>h.key===k)+1,0)/fl.length; // pause frames hop back toward the senders
   if(e2e){pauses+=Math.round(excessPkts*(ecn?0.3:1)*upstream);if(ecn)marks+=Math.round(excessPkts*20);}
   else{lossless=false;drops+=Math.round(excessPkts*1000);{const loss=(u-1)/u;goodput=Math.min(goodput,1/(1+4*loss));} /* go-back-N: every lost packet re-sends the window behind it */if(ecn)marks+=Math.round(excessPkts*20);}}
  // each rail flow runs at its line rate divided by the worst oversubscription on its path; the collective waits for the slowest host
  const hostRate=new Map<string,number>();st.f.forEach((x,fi)=>{const m=Math.max(1,...hopsOf[fi].map(h=>util.get(h.key)??0));hostRate.set(x.host.id,(hostRate.get(x.host.id)??0)+x.mbps/m);});
  const rate=Math.min(...hostRate.values())*goodput*(lossless&&marks?0.97:1);
  if(worst.util<=1)worst={util:worst.util,cable:worst.cable,kind:'nic',detail:`host NICs (${Math.round(Math.min(...hosts.map(nicMbps))/1000)}G per host) — the fabric has headroom (${Math.round(worst.util*100)} % peak)`};
  const ms=st.dataMb/Math.max(1,rate)*1000;steps.push({name:st.name,ms:r3(ms)});total+=ms;}
 if(!lossless)notes.push('A congested hop has no PFC on the RoCE priority: packets drop and RoCE go-back-N retransmits collapse goodput. Enable PFC (priority 3) on every switch hop and on the host NICs (mlnx_qos).');
 else if(pauses)notes.push(marks?'ECN marks slow the senders (DCQCN) so PFC rarely has to pause.':'Congestion is absorbed by PFC pauses that propagate upstream; enable ECN so senders back off before the fabric pauses.');
 return {ok:true,jctMs:r3(total),bottleneck:worst.util>0?{kind:worst.kind,cable:worst.cable,util:r3(worst.util),detail:worst.detail}:{kind:'nic',detail:'host NIC line rate'},pfcPauses:pauses,ecnMarks:marks,drops,lossless,gpus:G,hosts:hosts.map(h=>h.id),domains:doms.map(d=>d.map(h=>h.id)),fabricLoadMbps:Math.round(fabricLoad),steps,notes};}
const r3=(x:number)=>Math.round(x*1000)/1000;
