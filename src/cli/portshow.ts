/* v40: routes the per-port show commands to the PortDetail renderers (src/cli/portviews.ts) when the engine provides
   rt.portDetail — one object behind the CLI and the port hover card. Returns undefined when the line is not a port show (or the
   engine has no portDetail yet), so the vendor CLI handles it as before. */
import type {Board,Device} from '../board.ts';
import type {NetRuntime} from '../net/types.ts';
import {resolveIf,orderedPorts,pidOf,flavorOf,extOf} from './common.ts';
import * as V from './portviews.ts';
import {liveCounters} from './physical.ts';
type PD=V.PortDetail;

/** the vendor's short interface name (show … status / tables): IOS Gi/Te/Twe/Fo/Hu, NX-OS Eth, EOS Et; long names from the engine */
const IOS_ABBR:[RegExp,string][]=[[/^GigabitEthernet/,'Gi'],[/^TenGigabitEthernet/,'Te'],[/^TwentyFiveGigE/,'Twe'],[/^FortyGigabitEthernet/,'Fo'],[/^HundredGigE/,'Hu'],[/^FastEthernet/,'Fa'],[/^AppGigabitEthernet/,'Ap'],[/^FourHundredGigE/,'FH']];
export function shortIfName(f:string,long:string):string{if(f==='nxos')return long.replace(/^Ethernet/,'Eth');if(f==='eos')return long.replace(/^Ethernet/,'Et');if(f==='ios'){for(const [re,a] of IOS_ABBR)if(re.test(long))return long.replace(re,a);}return long;}
export function portDetailOf(b:Board,rt:NetRuntime|undefined,d:Device,p:string):PD|undefined{const f=(rt as unknown as {portDetail?:(b:Board,dev:string,port:string)=>PD})?.portDetail;if(!f)return undefined;try{const x=f(b,d.id,p);if(!x)return undefined;const fl=flavorOf(d);let counters=x.counters;
  /* `clear counters` is a console action (src/cli/physical.ts): since the clear, the counters restart from zero and the clearing time shows */
  const lc=liveCounters(b,d,p);if(lc.cleared){const t=Math.floor((Date.now()-lc.cleared)/1000);const ago=`${String(Math.floor(t/3600)).padStart(2,'0')}:${String(Math.floor(t%3600/60)).padStart(2,'0')}:${String(t%60).padStart(2,'0')}`;
   counters={...counters,lastClearing:ago,inPackets:lc.inPkts,outPackets:lc.outPkts,inBytes:lc.inBytes,outBytes:lc.outBytes,broadcasts:lc.bcast,multicasts:lc.mcast};}
  return {...x,counters,shortName:shortIfName(fl,x.name)};}catch{return undefined;}}
const hasPd=(rt?:NetRuntime)=>typeof (rt as unknown as {portDetail?:unknown})?.portDetail==='function';
const listPorts=(d:Device)=>orderedPorts(d).filter(p=>!/^(Sk|Con|Usb|Pwr|Out|Ser)\d/.test(p)&&p!=='Mgmt0');

/** the console text for a port show, or undefined to let the vendor CLI handle the line */
export function portShow(b:Board,d:Device,rt:NetRuntime|undefined,line:string):string|undefined{const r=portShow0(b,d,rt,line);return r===''?undefined:r;} /* nothing to render (e.g. no optics) → the vendor CLI's own wording */
function portShow0(b:Board,d:Device,rt:NetRuntime|undefined,line:string):string|undefined{
 if(!hasPd(rt))return undefined;const f=flavorOf(d);const t=line.trim().replace(/\s+/g,' ');let m:RegExpMatchArray|null;
 const one=(tok:string)=>{const p=resolveIf(d,tok);return p?portDetailOf(b,rt,d,p):undefined;};const all=()=>listPorts(d).map(p=>portDetailOf(b,rt,d,p)).filter((x):x is PD=>Boolean(x));
 const n=extOf(d) as {errRec?:{causes:string[];interval?:number}};
 if(f==='ios'){
  if(/^sh(ow?)? int(erfaces?)? status$/.test(t))return V.iosStatus(all());
  if(/^sh(ow?)? int(erfaces?)? counters errors$/.test(t))return V.iosCountersErrors(all());
  if((m=t.match(/^sh(?:ow?)? int(?:erfaces?)? (\S+(?: \d\S*)?) transceiver detail$/))){const x=one(m[1]);return x?V.iosTransceiverDetail([x]):undefined;}
  if(/^sh(ow?)? int(erfaces?)? transceiver detail$/.test(t))return V.iosTransceiverDetail(all());
  if((m=t.match(/^sh(?:ow?)? int(?:erfaces?)? (\S+(?: \d\S*)?) capabilities$/))){const x=one(m[1]);return x?V.iosCapabilities(x,pidOf(d)):undefined;}
  if((m=t.match(/^sh(?:ow?)? power inline(?: (\S+))?( detail)?$/))){const ps=m[1]&&m[1]!=='detail'?[one(m[1])].filter((x):x is PD=>Boolean(x)):all();if(!ps.some(x=>x.poe?.capable))return undefined; /* no PoE data from the engine: the CLI's own PoE view answers */return V.iosPowerInline(ps,m[1]==='detail'||Boolean(m[2]));}
  if((m=t.match(/^sh(?:ow?)? port-security interface (\S+)$/))){const x=one(m[1]);return x?V.iosPortSecurity(x):undefined;}
  if((m=t.match(/^sh(?:ow?)? spanning-tree interface (\S+) detail$/))){const x=one(m[1]);return x?V.iosStpInterfaceDetail(x):undefined;}
  if(/^sh(ow?)? cdp neighbors detail$/.test(t)||/^sh(ow?)? cdp entry \*$/.test(t))return V.iosCdpDetail(all());
  if(/^sh(ow?)? lldp neighbors detail$/.test(t))return V.iosLldpDetail(all());
  if(/^sh(ow?)? errdisable recovery$/.test(t)){const c=n.errRec?.causes??[];return V.iosErrdisableRecovery(c.includes('all')?['arp-inspection','bpduguard','channel-misconfig','dhcp-rate-limit','dtp-flap','gbic-invalid','inline-power','l2ptguard','link-flap','loopback','mac-limit','pagp-flap','port-mode-failure','pppoe-ia-rate-limit','psecure-violation','psp','security-violation','sfp-config-mismatch','storm-control','udld','unicast-flood','vmps']:c,n.errRec?.interval??300,all());}
  if((m=t.match(/^sh(?:ow?)? int(?:erfaces?)? (\S+(?: \d\S*)?)$/))&&!/^(status|counters|trunk|description|summary|switchport|vlan|po|port-channel|tunnel|loopback|dialer)/i.test(m[1])){const p=resolveIf(d,m[1]);if(!p||/^Se/.test(p))return undefined;const x=portDetailOf(b,rt,d,p);if(!x)return undefined;
   return V.iosInterface(x,{switchPort:d.kind==='switch'&&x.switching?.mode!=='routed'});}
 }
 if(f==='nxos'){
  if(/^sh(ow?)? int(erface)? status$/.test(t))return V.nxStatus(all());
  if(/^sh(ow?)? int(erface)? counters errors$/.test(t))return V.nxCountersErrors(all());
  if((m=t.match(/^sh(?:ow?)? int(?:erface)? (\S+) transceiver details?$/))){const x=one(m[1]);return x?V.nxTransceiverDetails([x]):undefined;}
  if(/^sh(ow?)? int(erface)? transceiver details?$/.test(t))return V.nxTransceiverDetails(all().filter(x=>x.transceiver?.present));
  if((m=t.match(/^sh(?:ow?)? int(?:erface)? ((?:eth(?:ernet)?)\s*\d\S*)$/i))){const x=one(m[1]);return x?V.nxInterface(x):undefined;}
  if(/^sh(ow?)? int(erface)?$/.test(t)){const xs=all();if(xs.length)return xs.map(x=>V.nxInterface(x)).join('\n');}
 }
 if(f==='eos'){
  if(/^sh(ow?)? int(erfaces?)? status$/.test(t))return V.eosStatus(all());
  if((m=t.match(/^sh(?:ow?)? int(?:erfaces?)? (\S+) transceiver(?: detail)?$/))){const x=one(m[1]);return x?V.eosTransceiverDetail([x]):undefined;}
  if(/^sh(ow?)? int(erfaces?)? transceiver(?: detail)?$/.test(t))return V.eosTransceiverDetail(all());
  if((m=t.match(/^sh(?:ow?)? int(?:erfaces?)? ((?:et(?:hernet)?)\s*\d\S*)$/i))){const x=one(m[1]);return x?V.eosInterface(x):undefined;}
  if(/^sh(ow?)? int(erfaces?)?$/.test(t)){const xs=all();if(xs.length)return xs.map(x=>V.eosInterface(x)).join('\n');} /* AUDIT-2 A369: bare `show interfaces` in the EOS layout too (no IOS DLY / ARPA / keepalive lines) */
 }
 if(f==='junos'){
  if((m=t.match(/^show interfaces diagnostics optics (\S+)$/))){const x=one(m[1]);return x?V.junosOptics(x):undefined;}
  if((m=t.match(/^show interfaces ((?:ge|xe|et|mge)-\d+\/\d+\/\d+)( extensive| detail)?$/))){const x=one(m[1]);return x?V.junosInterface(x,Boolean(m[2])):undefined;}
 }
 return undefined;}
