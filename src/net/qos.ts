/* QoS MQC with a real effect (v34): class-maps (match dscp / precedence / cos / access-group / protocol / any), policy-maps
   (priority, bandwidth [percent|remaining percent], police (cir, exceed drop / transmit / set-dscp), set dscp, shape),
   service-policy input / output, and `mls qos` trust boundaries on switches (an untrusted port re-marks to DSCP 0).

   Applied to the traffic engine's flows: markings follow each hop, policers drop the excess everywhere, and on a
   congested egress the scheduler serves the LLQ (priority) first, then CBWFQ guarantees, then shares the rest — so voice
   keeps low latency and no loss while bulk traffic queues and drops. Counters per interface / direction / class. */
import {portDisplayName} from '../portNames.ts';
import type {Board,Device} from '../board.ts';
import type {QosAction,QosClassMap} from './types.ts';
import {evalAcl} from './features.ts';
import type {Flow,FlowResult,TrafficResult} from './traffic.ts';

export const DSCP_NAMES:Record<string,number>={default:0,ef:46,af11:10,af12:12,af13:14,af21:18,af22:20,af23:22,af31:26,af32:28,af33:30,af41:34,af42:36,af43:38,cs0:0,cs1:8,cs2:16,cs3:24,cs4:32,cs5:40,cs6:48,cs7:56};
export const dscpOf=(v:string|number|undefined):number=>typeof v==='number'?v:v===undefined?0:DSCP_NAMES[v.toLowerCase()]??(Number(v)||0);
export const dscpName=(n:number)=>Object.entries(DSCP_NAMES).find(([k,v])=>v===n&&!k.startsWith('cs0'))?.[0]??String(n);
type Pk={dscp:number;proto:Flow['proto'];dport?:number;src?:string;dst?:string};
function matches(d:Device,cm:QosClassMap,p:Pk):boolean{const one=(m:QosClassMap['match'][number])=>{
  if('any' in m)return true;if('dscp' in m)return m.dscp.some(x=>dscpOf(x)===p.dscp);if('precedence' in m)return m.precedence.includes(p.dscp>>3);if('cos' in m)return m.cos.includes(p.dscp>>3);
  if('acl' in m){const a=d.net?.acls?.[m.acl];return !!a&&!!p.src&&!!p.dst&&evalAcl(a,{src:p.src,dst:p.dst,proto:p.proto,dport:p.dport}).permit;}
  const pr=m.protocol.toLowerCase();if(pr==='http')return p.proto==='tcp'&&(p.dport===80||p.dport===8080);if(pr==='https'||pr==='secure-http')return p.proto==='tcp'&&p.dport===443;
  if(pr==='rtp'||pr==='voip')return p.proto==='udp'&&(p.dport??0)>=16384&&(p.dport??0)<=32767;if(pr==='icmp')return p.proto==='icmp';if(pr==='dns')return p.dport===53;return false;};
 return cm.matchAll?cm.match.every(one):cm.match.some(one);}
/** the class a packet falls into on this device's policy, with its actions */
export function classifyQos(d:Device,policy:string,p:Pk):{cls:string;actions:QosAction}|undefined{const q=d.net?.qosMqc;const pm=q?.policyMaps?.[policy];if(!pm)return;
 for(const c of pm.classes){if(c.name==='class-default')continue;const cm=q?.classMaps?.[c.name];if(cm&&matches(d,cm,p))return {cls:c.name,actions:c.actions};}
 const def=pm.classes.find(c=>c.name==='class-default');return {cls:'class-default',actions:def?.actions??{}};}

export type QosCounter={device:string;iface:string;dir:'in'|'out';cls:string;pkts:number;bytes:number;drops:number;rateBps:number;queueMs?:number};
export type QosFlowEffect={thr:number;addLatency:number;addJitter:number;loss:number;dscp:number;limitedBy?:'QoS policing'|'QoS queueing';detail?:string};
const PPS=(mbps:number)=>Math.round(mbps*1e6/8/1000); /* ≈ packets/s at 1000-byte average packets */
/** Apply MQC along every flow path; returns per-flow effects and per-class counters (1-second rates). */
export function applyQos(b:Board,flows:Flow[],tr:TrafficResult):{effects:Map<string,QosFlowEffect>;counters:QosCounter[]}{
 const dev=new Map(b.devices.map(d=>[d.id,d] as const));const effects=new Map<string,QosFlowEffect>();const counters=new Map<string,QosCounter>();
 const anyQos=b.devices.some(d=>d.net?.qosMqc&&(Object.values(d.net.ifaces??{}).some(f=>f.servicePolicy)||d.net.qosMqc.mlsQos));
 const cnt=(device:string,iface:string,dir:'in'|'out',cls:string,rate:number,drop:number,q?:number)=>{const k=`${device}|${iface}|${dir}|${cls}`;const c=counters.get(k)??{device,iface,dir,cls,pkts:0,bytes:0,drops:0,rateBps:0};
  c.rateBps+=Math.round(rate*1e6);c.bytes+=Math.round(rate*1e6/8);c.pkts+=PPS(rate);c.drops+=PPS(drop);if(q!==undefined)c.queueMs=Math.max(c.queueMs??0,q);counters.set(k,c);};
 // per-flow state through the path: marking + policing; remember which egress queue/class each flow sits in
 type Seat={flow:string;key:string;cls:string;actions:QosAction;rate:number};const seats:Seat[]=[];
 const ipOf=(id:string)=>{const d=dev.get(id);return d?.net?.host?.ip??d?.net?.lease?.ip;};
 tr.flows.forEach((r:FlowResult,i)=>{const f=flows[i];if(!r.ok)return;let dscp=f.dscp??(f.app==='voice'?46:0),rate=f.rateMbps,loss=0; /* offered load: the scheduler decides who gets the congested capacity */let lim:QosFlowEffect['limitedBy'],det:string|undefined;
  const pk=():Pk=>({dscp,proto:f.proto,dport:f.dport,src:ipOf(f.src),dst:ipOf(f.dst)});
  const police=(d:Device,port:string,dir:'in'|'out',a:QosAction,cls:string)=>{if(a.set?.dscp!==undefined)dscp=dscpOf(a.set.dscp);if(a.set?.precedence!==undefined)dscp=a.set.precedence<<3;
   if(a.police){const cir=a.police.cirBps/1e6;if(rate>cir){const ex=rate-cir;if(a.police.exceed==='drop'){loss+=ex/(rate+loss);cnt(d.id,port,dir,cls,cir,ex);rate=cir;lim='QoS policing';det=`policed to ${fmt(cir)} by ${d.name} ${portDisplayName(d,port,'cli')} (${cls})`;return;}if(a.police.exceed==='set-dscp-transmit'&&a.police.exceedDscp!==undefined)dscp=dscpOf(a.police.exceedDscp);}}
   if(a.shape){const sh=a.shape.averageBps/1e6;if(rate>sh){rate=sh;lim='QoS queueing';det=`shaped to ${fmt(sh)} on ${d.name} ${portDisplayName(d,port,'cli')}`;}}
   cnt(d.id,port,dir,cls,rate,0);};
  for(const h of r.path){const d=dev.get(h.device);if(!d)continue;
   if(h.inPort&&d.kind==='switch'&&d.net?.qosMqc?.mlsQos){const t=d.net.ifaces?.[h.inPort]?.trust;if(t!=='dscp'&&t!=='cos')dscp=0;} /* mls qos: untrusted ports re-mark to 0 */
   const pin=h.inPort?d.net?.ifaces?.[h.inPort]?.servicePolicy?.in:undefined;if(pin){const c=classifyQos(d,pin,pk());if(c)police(d,h.inPort!,'in',c.actions,c.cls);}
   const pout=h.outPort?d.net?.ifaces?.[h.outPort]?.servicePolicy?.out:undefined;if(pout){const c=classifyQos(d,pout,pk());if(c){police(d,h.outPort!,'out',c.actions,c.cls);seats.push({flow:f.id,key:`${d.id}|${h.outPort}|${h.cable??''}`,cls:c.cls,actions:c.actions,rate});}}
   else if(h.outPort&&h.cable)seats.push({flow:f.id,key:`${d.id}|${h.outPort}|${h.cable}`,cls:'fifo',actions:{},rate});}
  effects.set(f.id,{thr:rate,addLatency:0,addJitter:0,loss:Math.min(1,loss),dscp,...(lim?{limitedBy:lim,detail:det}:{})});});
 void anyQos; /* congestion queueing applies with or without a policy: FIFO makes every flow wait */
 // egress scheduling on congested interfaces: LLQ first, then CBWFQ guarantees, then a share of what is left
 const byQ=new Map<string,Seat[]>();for(const s of seats){const l=byQ.get(s.key)??[];l.push(s);byQ.set(s.key,l);}
 for(const [key,ss] of byQ){const [devId,port,cable]=key.split('|');const cap=tr.links[cable]?.capacityMbps;if(!cap)continue;const demand=ss.reduce((t,x)=>t+(effects.get(x.flow)?.thr??x.rate),0);
  const fifo=ss.every(x=>x.cls==='fifo');const qMs=Math.round(64*1024*8/(cap*1e6)*1000*10)/10; /* a 64 KB queue drains in qMs at line rate */
  if(demand<=cap*0.98){continue;}
  if(fifo){for(const x of ss){const e=effects.get(x.flow)!;e.addLatency+=qMs;e.addJitter+=qMs/2;} /* FIFO: everybody waits behind the queue */continue;}
  const cls=new Map<string,{a:QosAction;fl:Seat[];d:number}>();for(const x of ss){const c=cls.get(x.cls)??{a:x.actions,fl:[],d:0};c.fl.push(x);c.d+=effects.get(x.flow)!.thr;cls.set(x.cls,c);}
  let left=cap;const alloc=new Map<string,number>();
  for(const [n,c] of cls){const pr=c.a.priorityKbps!==undefined?c.a.priorityKbps/1000:c.a.priorityPct!==undefined?cap*c.a.priorityPct/100:undefined;if(pr===undefined)continue;const g=Math.min(c.d,pr,left);alloc.set(n,g);left-=g;} /* LLQ: strict priority, policed to its rate under congestion */
  const bw=(c:{a:QosAction})=>c.a.bandwidthKbps!==undefined?c.a.bandwidthKbps/1000:c.a.bandwidthPct!==undefined?cap*c.a.bandwidthPct/100:undefined;
  for(const [n,c] of cls){if(alloc.has(n))continue;const g0=bw(c);if(g0===undefined)continue;const g=Math.min(c.d,g0,left);alloc.set(n,g);left-=g;}
  const rest=[...cls].filter(([n,c])=>!cls.get(n)!.a.priorityKbps&&cls.get(n)!.a.priorityPct===undefined&&(alloc.get(n)??0)<c.d);
  const weight=(c:{a:QosAction})=>c.a.bandwidthRemainingPct??(bw(c)??(cap*0.25));const W=rest.reduce((t,[,c])=>t+weight(c),0)||1;
  for(const [n,c] of rest){const extra=Math.min(c.d-(alloc.get(n)??0),left*weight(c)/W);alloc.set(n,(alloc.get(n)??0)+extra);}
  for(const [n,c] of cls){const g=alloc.get(n)??0,pri=c.a.priorityKbps!==undefined||c.a.priorityPct!==undefined;
   for(const x of c.fl){const e=effects.get(x.flow)!;const share=c.d>0?e.thr/c.d*g:0;const drop=e.thr-share;if(drop>1e-6){e.loss=Math.min(1,e.loss+drop/Math.max(e.thr,1e-9)*(1-e.loss));e.thr=share;e.limitedBy='QoS queueing';e.detail=`${n} on ${dev.get(devId)?.name} ${dev.get(devId)?portDisplayName(dev.get(devId)!,port):port} gets ${fmt(g)} of ${fmt(cap)} under congestion`;}
    e.addLatency+=pri?0.1:qMs;e.addJitter+=pri?0.05:qMs/2;}
   cnt(devId,port,'out',n+':queue',g,Math.max(0,c.d-g),pri?0.1:qMs);}}
 return {effects,counters:[...counters.values()]};}
const fmt=(m:number)=>m>=1000?`${Math.round(m/100)/10} Gb/s`:m>=1?`${Math.round(m*10)/10} Mb/s`:`${Math.round(m*1000)} kb/s`;
