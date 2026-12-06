/* Valid injection targets per failure cause (Failure lab picker): only places where the cause can physically or
   logically happen — fibre for optical faults, PoE switch ports with powered devices, single-PSU devices, OSPF
   adjacencies, DHCP servers, routed hops, … */
import type {Board,Cable,Device} from '../board.ts';
import {buildCtx,isHostDev,isRouterDev,hasRadio} from './topology.ts';
import {psuBays} from '../hardware.ts';
import {portMaxRate} from '../portTelemetry.ts';
import type {Cause,FaultTarget} from './faults.ts';

export type TargetChoice={target:FaultTarget;label:string};
const isFibre=(c:Cable)=>c.media==='fiber'||/om\d|os\d|mpo|lc-lc|sc-|fibre|fiber/i.test(String(c.type));
const isMpo=(c:Cable)=>/mpo/i.test(String(c.type));
const isCopper=(c:Cable)=>c.media==='copper'||/cat\d|ethernet/i.test(String(c.type));
const net=(d:Device)=>d.kind==='switch'||d.kind==='router'||d.kind==='firewall';

export function faultTargets(b:Board,cause:Cause):TargetChoice[]{
 const c=buildCtx(b),nm=(id:string)=>b.devices.find(d=>d.id===id)?.name??id,dev=(id:string)=>b.devices.find(d=>d.id===id);
 const cab=(x:Cable):TargetChoice=>({target:{cable:x.id},label:`${nm(x.a.device)} ${x.a.port} ↔ ${nm(x.b.device)} ${x.b.port} (${x.type})`});
 const dv=(d:Device,why=''):TargetChoice=>({target:{device:d.id},label:`${d.name}${why?` — ${why}`:''}`});
 const port=(d:Device,p:string,why=''):TargetChoice=>({target:{device:d.id,port:p},label:`${d.name} ${p}${why?` — ${why}`:''}`});
 const between=(x:Cable,f:(d:Device)=>boolean)=>{const a=dev(x.a.device),z=dev(x.b.device);return !!a&&!!z&&f(a)&&f(z);};
 const fibre=b.cables.filter(x=>isFibre(x)&&!between(x,d=>d.kind==='patch'));
 const switches=b.devices.filter(d=>d.kind==='switch');
 const swLinks=(d:Device)=>c.links.filter(l=>!l.stack&&!l.wifi&&((l.a.dev.id===d.id&&l.b.dev.kind==='switch')||(l.b.dev.id===d.id&&l.a.dev.kind==='switch')));
 switch(cause){
  case 'dirty-connector':case 'bend-radius':case 'wavelength-mismatch':case 'unidirectional':return fibre.map(cab);
  case 'mpo-polarity':{const m=fibre.filter(isMpo);return (m.length?m:fibre).map(cab);}
  case 'duplex-mismatch':return b.cables.filter(x=>isCopper(x)).flatMap(x=>{const a=dev(x.a.device),z=dev(x.b.device);const sw=[a,z].find(d=>d&&net(d));if(!sw)return [];const p=sw.id===x.a.device?x.a.port:x.b.port;return [port(sw,p,`to ${nm(sw.id===x.a.device?x.b.device:x.a.device)}`)];});
  case 'speed-mismatch':case 'fec-mismatch':{const min=cause==='fec-mismatch'?25000:10000;
   return b.cables.filter(x=>!isCopper(x)).flatMap(x=>{const out:TargetChoice[]=[];for(const e of [x.a,x.b]){const d=dev(e.device);if(!d||!net(d))continue;let r=0;try{r=portMaxRate(d,e.port);}catch{r=0;}if(r>=min)out.push(port(d,e.port,`${r/1000}G`));}return out.slice(0,1);});}
  case 'stp-loop':return switches.filter(s=>swLinks(s).length>=2).map(s=>dv(s,`${swLinks(s).length} switch links`));
  case 'stp-root-access':case 'cam-overflow':case 'microburst':return switches.filter(s=>cause!=='stp-root-access'||c.links.some(l=>(l.a.dev.id===s.id&&isHostDev(l.b.dev))||(l.b.dev.id===s.id&&isHostDev(l.a.dev)))).map(s=>dv(s));
  case 'duplicate-ip':case 'dns-misconfig':return b.devices.filter(d=>isHostDev(d)&&d.kind!=='ap'&&(cause==='duplicate-ip'?!!(d.net?.host?.ip??d.net?.lease?.ip):!!(d.net?.host?.dns??d.net?.lease?.dns??d.net?.host?.mode==='dhcp'))).map(d=>dv(d));
  case 'dhcp-exhaustion':return b.devices.filter(d=>(d.net?.dhcpPools??[]).length).map(d=>dv(d,`${d.net!.dhcpPools!.length} pool(s)`));
  case 'rogue-dhcp':return b.devices.filter(d=>(d.kind==='workstation'||d.kind==='server')&&b.devices.some(x=>x.net?.host?.mode==='dhcp')).map(d=>dv(d,'acts as a rogue server'));
  case 'asymmetric-routing':return b.devices.filter(d=>d.kind==='firewall'||Object.values(d.net?.acls??{}).some(a=>(a as {stateful?:boolean}).stateful)).map(d=>dv(d));
  case 'nat-exhaustion':return b.devices.filter(d=>d.net?.nat?.overload||(d.net?.nat?.static??[]).length||Object.values(d.net?.ifaces??{}).some(f=>(f as {nat?:string}).nat==='outside')).map(d=>dv(d));
  case 'ospf-mtu':return [...c.adj.entries()].flatMap(([id,adj])=>adj.map(a=>port(dev(id)!,a.me.name,`neighbour ${a.nbr.dev.name}`)));
  case 'bgp-flap':return b.devices.filter(d=>(d.net?.bgp?.neighbors??[]).length).map(d=>dv(d,`${d.net!.bgp!.neighbors!.length} neighbour(s)`));
  case 'ecmp-polarization':return b.devices.filter(d=>isRouterDev(d)&&(c.rib.get(d.id)??[]).some((r,i,a)=>a.some((o,j)=>j!==i&&o.prefix===r.prefix&&o.mask===r.mask&&o.code===r.code&&o.code!=='L'&&o.code!=='C'))).map(d=>dv(d,'has equal-cost routes'));
  case 'mtu-blackhole':return b.devices.filter(d=>isRouterDev(d)&&(c.ifs.get(d.id)??[]).filter(i=>i.ip&&i.kind!=='loop'&&i.up).length>=2).map(d=>dv(d,'routed hop'));
  case 'pfc-storm':return switches.filter(s=>(s.net as {roce?:unknown;qos?:{pfc?:unknown}}|undefined)?.roce||(s.net as {qos?:{pfc?:unknown}}|undefined)?.qos?.pfc).map(s=>dv(s,'lossless (PFC) switch'));
  case 'wifi-interference':return b.devices.filter(d=>hasRadio(d)&&(d.net?.ssids??[]).length).map(d=>dv(d));
  case 'ntp-drift':return b.devices.filter(d=>net(d)||(isHostDev(d)&&d.kind!=='ap')).map(d=>dv(d));
  case 'poe-overload':return [...new Set(c.poe.filter(g=>g.watts>0||g.grant!=='none').map(g=>g.switch))].map(id=>dv(dev(id)!,`${c.poe.filter(g=>g.switch===id).length} powered device(s)`));
  case 'thermal':return b.devices.filter(d=>net(d)||d.kind==='server').map(d=>dv(d));
  case 'psu-loss':return b.devices.filter(d=>{try{return psuBays(d).length===1;}catch{return false;}}).map(d=>dv(d,'single PSU'));
  case 'feed-loss':return b.racks.filter(r=>b.devices.some(d=>d.rack===r.id)).map(r=>({target:{rack:r.id},label:`${r.name} — ${b.devices.filter(d=>d.rack===r.id).length} device(s)`}));}
 return [];}
