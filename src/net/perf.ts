/* Performance report: per-flow throughput / latency / jitter / loss with the factor that limits each flow, and what to do
   about it. Builds on the traffic engine (paths, ECMP, link capacity incl. CRC/duplex/throttling efficiency) and adds the
   effects it does not model on its own: Wi-Fi airtime, firewall/NAT throughput and session limits, TCP window vs RTT
   (bandwidth-delay product), MTU/fragmentation and PMTUD black holes, shallow-buffer microbursts. */
import {convergenceOf,type ConvItem} from './convergence.ts';
import type {Board,Device} from '../board.ts';
import {simulateTraffic,defaultFlows,type Flow,type FlowResult} from './traffic.ts';
import {buildCtx,isHostDev} from './topology.ts';
import {tunnelFor} from './traffic.ts';
const hostIp=(b:Board,id:string)=>{const d=b.devices.find(x=>x.id===id);return d?.net?.host?.ip??d?.net?.lease?.ip??(isIpLike(id)?id:undefined);};const isIpLike=(s:string)=>/^\d+\.\d+\.\d+\.\d+$/.test(s);
import {SPECS} from '../specs/data.ts';
import type {DeviceSpec} from '../specs/types.ts';
import {faultOn,faultsOf,liveFaults,symptomOf} from './faults.ts';
import {limitsOf} from './limits.ts';
import {applyQos,type QosCounter} from './qos.ts';


export type PerfFactor='QoS policing'|'QoS queueing'|'under investigation'|'unreachable'|'link speed'|'oversubscription'|'buffer (microbursts)'|'Wi-Fi airtime'|'firewall throughput'|'NAT/firewall sessions'|'TCP window (bandwidth-delay product)'|'MTU / fragmentation'|'PMTUD black hole'|'link errors'|'none';
export type PerfFlow={/** cold caches: ARP resolutions on the path and the extra time to the first delivered packet (IOS routers drop the packet that triggers ARP; a lost TCP SYN waits the 1 s initial RTO) */coldStart:{arps:number;droppedAtRouters:number;firstPacketMs:number};id:string;src:string;dst:string;app?:string;throughputMbps:number;offeredMbps:number;latencyMs:number;rttMs:number;jitterMs:number;lossPct:number;limit:{factor:PerfFactor;detail:string};suggestions:string[]};
export type PerfReport={/** MQC counters per interface / direction / class (1-second rates) */qos?:QosCounter[];/** failover time of each redundancy mechanism (hello/hold, dead interval, heartbeat, reload-delay) */convergence:ConvItem[];flows:PerfFlow[];summary:{flows:number;limited:Record<string,number>;worst?:{id:string;factor:PerfFactor;throughputMbps:number}};notes:string[]};

const specOf=(d:Device):DeviceSpec|undefined=>{try{return (SPECS as Record<string,DeviceSpec>)[String(d.reference??d.modelKey??'')];}catch{return undefined;}};
const isInet=(d:Device)=>/\b(isp|internet)\b/i.test(d.name);
const WAN_RTT_MS=20; // typical metro → internet service RTT added when a flow leaves through the provider
const r3=(x:number)=>Math.round(x*1000)/1000;

export function performanceReport(b:Board,flows0?:Flow[]):PerfReport{
 const flows=flows0??defaultFlows(b),tr=simulateTraffic(b,flows),c=buildCtx(b),notes:string[]=[];const dv=(id:string)=>b.devices.find(d=>d.id===id)!;
 const out:PerfFlow[]=tr.flows.map((r:FlowResult,i)=>{const f=flows[i];const sugg:string[]=[];
  const base={id:f.id,src:f.src,dst:f.dst,...(f.app?{app:f.app}:{}),offeredMbps:f.rateMbps};
  if(!r.ok)return {...base,coldStart:{arps:0,droppedAtRouters:0,firstPacketMs:0},throughputMbps:0,latencyMs:0,rttMs:0,jitterMs:0,lossPct:100,limit:{factor:'unreachable' as PerfFactor,detail:r.reason??'no path'},suggestions:['Fix reachability first (Network Doctor / traceroute).']};
  const devs=r.path.map(h=>dv(h.device)).filter(Boolean);const wifi=r.path.some(h=>/^(WLAN|SSID:)/.test(h.inPort??'')||/^(WLAN|SSID:)/.test(h.outPort??''));
  const inet=devs.some(isInet);let thr=r.deliveredMbps,lat=r.latencyMs,jit=r.jitterMs,loss=r.lossPct;let factor:PerfFactor='none',detail='';
  const set=(f2:PerfFactor,d:string,cap?:number)=>{if(cap!==undefined&&cap<thr){thr=cap;factor=f2;detail=d;}else if(cap===undefined&&factor==='none'){factor=f2;detail=d;}};
  // link capacity / oversubscription (traffic engine)
  if(r.bottleneck?.cable.startsWith('ips:')){const d=dv(r.bottleneck.cable.slice(4));factor='firewall throughput';detail=`IPS inspection on ${d?.name} is saturated (${Math.round(r.bottleneck.capacityMbps/100)/10} Gb/s of IPS throughput)`;sugg.push('Size the gateway for IPS throughput (datasheet), exempt trusted bulk traffic from inspection, or upgrade.');}
  else if(r.bottleneck){const l=tr.links[r.bottleneck.cable];const shared=Object.values(tr.flows).filter(x=>x.path.some(h=>h.cable===r.bottleneck!.cable)).length;
   const cb=b.cables.find(x=>x.id===r.bottleneck!.cable);const a=cb?dv(cb.a.device):undefined,z=cb?dv(cb.b.device):undefined;const nm=`${a?.name??''} ↔ ${z?.name??''}`;
   const lk=c.links.find(x=>x.cables.includes(r.bottleneck!.cable));
   if(lk&&(lk.eff??1)<0.9){factor='link errors';detail=`${nm} runs at ${Math.round((lk.eff??1)*100)} % efficiency (${lk.reason.split('. ').slice(-2).join('. ')})`;sugg.push('Fix the physical fault on that link (see Network Doctor: CRC/duplex/optics).');}
   else if(shared>1){factor='oversubscription';detail=`${shared} flows share ${nm} (${Math.round((l?.capacityMbps??0)/1000*10)/10} Gb/s, ${Math.round((l?.util??0)*100)} % busy)`;sugg.push('Add uplinks (LACP/ECMP) or faster links; apply QoS so latency-sensitive traffic is not queued behind bulk transfers.');}
   else{factor='link speed';detail=`${nm} is ${Math.round((l?.capacityMbps??0)/1000*10)/10} Gb/s`;sugg.push('Upgrade the slowest link on the path.');}}
  // Wi-Fi airtime: half-duplex shared medium; real goodput ≈ 50–60 % of the PHY rate, less with interference
  if(wifi){const ap=devs.find(d=>d.kind==='ap');const cci=ap?faultOn(b,'wifi-interference',ap.id):false;const cap=(cci?0.2:0.55)*1200;
   lat+=cci?18:4;jit+=cci?12:2;if(cci)loss+=1.5;set('Wi-Fi airtime',cci?`co-channel interference on ${ap?.name}: airtime saturated, goodput ≈ ${Math.round(cap)} Mb/s`:`Wi-Fi goodput ≈ ${Math.round(cap)} Mb/s (airtime is shared, half duplex)`,cap);
   sugg.push(cci?'Re-plan channels/power, use 5/6 GHz with 20/40 MHz channels in dense areas.':'Use wired for bulk transfers; 6 GHz / Wi-Fi 7 for more airtime.');}
  // firewalls: datasheet firewall throughput and session table
  for(const d of devs.filter(x=>x.kind==='firewall')){const sp=specOf(d)?.firewall;const g=sp?.threatProtectionGbps??sp?.firewallThroughputGbps;if(g){const cap=g*1000;set('firewall throughput',`${d.name} inspects at ≈ ${g} Gb/s${sp?.threatProtectionGbps?' with threat protection on':''}`,cap);}
   if(limitsOf(d).maxSessions&&factor==='none')void 0;}
  if(devs.some(d=>faultOn(b,'nat-exhaustion',d.id))){thr=0;factor='NAT/firewall sessions';detail='PAT ports exhausted: new connections are refused';sugg.push('Add public addresses to the NAT pool, shorten timeouts, find the host opening thousands of sessions.');}
  // TCP window vs RTT (bandwidth-delay product)
  const rtt=2*lat+(inet?WAN_RTT_MS:0);
  if(f.proto==='tcp'){const h=dv(f.src);const winKB=(h?.net as {tcpWindowKB?:number}|undefined)?.tcpWindowKB??4096,cap=winKB*1024*8/(Math.max(rtt,0.05)/1000)/1e6;
   if(cap<thr){set('TCP window (bandwidth-delay product)',`${winKB} KB window over ${r3(rtt)} ms RTT caps one TCP stream at ${Math.round(cap)} Mb/s (BDP = ${Math.round(thr*rtt/8)} KB)`,cap);sugg.push(winKB<1024?'Enable TCP window scaling / raise socket buffers, or use parallel streams.':'Use parallel streams or a lower-RTT path for this transfer.');}}
  // MTU along the path
  let pmtu=1500,tunMss:number|undefined;for(const h of r.path){const d=dv(h.device);for(const p of [h.inPort,h.outPort])if(p){const m=(d?.net?.ifaces?.[p] as {mtu?:number}|undefined)?.mtu;if(m&&m<pmtu)pmtu=m;}}
  // a VPN tunnel on the path: its MTU (1500 − encapsulation) bounds the packet size; an MSS clamp avoids fragmentation for TCP
  for(let i=1;i<r.path.length;i++){const h=r.path[i];if(!h.inPort?.startsWith('Tunnel:'))continue;const prev=r.path.slice(0,i).reverse().find(x=>{const v=(dv(x.device)?.net as {vpn?:{ipsec?:unknown[];wireguard?:unknown[]}}|undefined)?.vpn;return !!(v?.ipsec?.length||v?.wireguard?.length);});const d=prev?dv(prev.device):undefined;if(!d)continue;
   const tv=tunnelFor(buildCtx(b),d,'',hostIp(b,f.dst)??'');if(tv&&tv.mtu<pmtu){pmtu=tv.mtu;tunMss=(d.net as {vpn?:{ipsec?:{name:string;mss?:number}[]}}|undefined)?.vpn?.ipsec?.find(x=>`IPsec ${x.name}`===tv.label)?.mss;}}
  const black=devs.some(d=>faultOn(b,'mtu-blackhole',d.id));
  if(black&&f.proto==='tcp'){thr=0;factor='PMTUD black hole';detail=`path MTU ${pmtu} B but ICMP "fragmentation needed" is filtered: full-size TCP segments vanish and the transfer stalls`;sugg.length=0;sugg.push('Permit ICMP type 3 code 4, or clamp TCP MSS (ip tcp adjust-mss 1360) on the low-MTU link.');}
  else if(pmtu<1500){const frag=f.proto!=='tcp'||(!tunMss&&r.path.some(h=>h.inPort?.startsWith('Tunnel:')));const oh=1500-pmtu;/* wire bytes per 1460-byte payload: clamped → one packet of pmtu + overhead; fragmented → two outer packets */const eff=frag?1500/(1520+2*oh):(pmtu-40)/1460;
   set('MTU / fragmentation',`path MTU ${pmtu} B${r.path.some(h=>h.inPort?.startsWith('Tunnel:'))?' (VPN encapsulation)':''}: ${frag?'full-size packets are fragmented':'smaller TCP segments'} — ${Math.round((1-Math.min(1,eff))*100)} % less goodput`,thr*Math.min(1,eff));sugg.push(frag?'Clamp TCP MSS on the tunnel (ip tcp adjust-mss 1360 / set tcp-mss) so endpoints never fragment.':'Raise the MTU of the constrained link.');}
  // shallow buffers: microburst tail drops at moderate average utilisation
  const mb=devs.find(d=>faultOn(b,'microburst',d.id));if(mb){const busy=r.path.some(h=>h.cable&&(tr.links[h.cable]?.util??0)>0.3);if(busy){loss+=1.5;jit+=3;if(f.proto==='tcp')thr*=0.7;factor='buffer (microbursts)';detail=`${mb.name} tail-drops microbursts (shallow buffer) even though average utilisation is moderate`;sugg.unshift('Deep-buffer switch for incast-heavy tiers, ECN/QoS buffer tuning, more uplinks.');}}
  if(factor==='none'){factor='link speed';detail='no constraint below the offered rate';}
  // a hidden (mystery) fault on this path: report what is observed, never the cause or its remedy
  {const hf=liveFaults(b).find(x=>x.hidden&&(devs.some(d=>d.id===x.target.device)||r.path.some(h=>h.cable===x.target.cable)));
   if(hf&&['buffer (microbursts)','PMTUD black hole','NAT/firewall sessions','Wi-Fi airtime','link errors'].includes(factor)){factor='under investigation';detail=symptomOf(b,hf);sugg.length=0;sugg.push('Gather evidence: interface counters, logs and a traceroute along this path.');}}
  const routers=r.hops,arps=routers+1,cold=routers>0?(f.proto==='tcp'?1000:0)+rtt*(f.proto==='tcp'?1.5:1):rtt*0.5+0.5;
  return {...base,coldStart:{arps,droppedAtRouters:routers,firstPacketMs:r3(cold)},throughputMbps:r3(Math.max(0,thr)),latencyMs:r3(lat),rttMs:r3(rtt),jitterMs:r3(jit),lossPct:r3(Math.min(100,loss)),limit:{factor,detail},suggestions:[...new Set(sugg)]};});
 // QoS MQC: marking, policing and LLQ/CBWFQ scheduling on congested egress interfaces
 const q=applyQos(b,flows,tr);
 for(const f of out){const e=q.effects.get(f.id);if(!e||f.limit.factor==='unreachable')continue;
  if(e.thr<f.throughputMbps-1e-6){f.throughputMbps=r3(e.thr);if(e.limitedBy){f.limit={factor:e.limitedBy,detail:e.detail??''};f.suggestions=[...new Set([...(f.suggestions??[]),e.limitedBy==='QoS policing'?'Raise the police rate for this class, or mark the traffic into a class with a higher rate.':'Give this class a larger bandwidth share, or move latency-sensitive traffic into the priority queue.'])];}}
  f.latencyMs=r3(f.latencyMs+e.addLatency);f.rttMs=r3(f.rttMs+2*e.addLatency);f.jitterMs=r3(f.jitterMs+e.addJitter);f.lossPct=r3(Math.min(100,f.lossPct+e.loss*100));(f as {dscp?:number}).dscp=e.dscp;}
 const limited:Record<string,number>={};for(const f of out)limited[f.limit.factor]=(limited[f.limit.factor]??0)+1;
 const worst=[...out].filter(f=>f.offeredMbps>0).sort((x,y)=>x.throughputMbps/x.offeredMbps-y.throughputMbps/y.offeredMbps)[0];
 if(faultsOf(b).some(f=>f.cause==='ecmp-polarization'&&f.hidden)){const loads=Object.values(tr.links).map(l=>l.util).filter(u=>u>0);if(loads.length)notes.push(`Uneven utilisation across equal-cost links: busiest ${Math.round(Math.max(...loads)*100)} %, quietest ${Math.round(Math.min(...loads)*100)} %.`);}
 else if(faultsOf(b).some(f=>f.cause==='ecmp-polarization')){const loads=Object.values(tr.links).map(l=>l.util).filter(u=>u>0);if(loads.length)notes.push(`ECMP polarization: busiest link ${Math.round(Math.max(...loads)*100)} % vs quietest ${Math.round(Math.min(...loads)*100)} % — vary the hash seed per device.`);}
 const convergence=(()=>{try{return convergenceOf(b);}catch{return [];}})();for(const x of convergence)if(x.failoverMs>=10000&&(x.kind==='hsrp'||x.kind==='ospf'||x.kind==='bgp'))notes.push(`${x.scope}: a failure takes ${Math.round(x.failoverMs/1000)} s to converge (${x.detail}) — tune timers or add BFD.`);
 return {...(q.counters.length?{qos:q.counters}:{}),convergence,flows:out,summary:{flows:out.length,limited,...(worst?{worst:{id:worst.id,factor:worst.limit.factor,throughputMbps:worst.throughputMbps}}:{})},notes};}
