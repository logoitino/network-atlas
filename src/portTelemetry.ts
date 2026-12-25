import {at,portMedium,carrier,deviceUnits,medium,ports,type Board,type Cable,type Device,type Endpoint} from './board.ts';
import {portDisplayName} from './portNames.ts';
import {deviceOnline,linkDetail,portOptic,psuBays,psuPair,hasDualPsu,fibrePathVerdict} from './hardware.ts';
import {physicalPortForSlot} from './physicalPorts.ts';
import {cableLegRate,modulesPair} from './cabling.ts';
import {realPortName,deviceModelLabel} from './references.ts';
import {portProfile} from './switching.ts';
import {cableAt,opposite} from './builderGuide.ts';
import {patchPartner,ocsPartner,frontPortNumber,panelSpec} from './panels.ts';
import {cableLength as sharedCableLength} from './path/lengths.ts';
import {traceRun} from './tools/instruments/common.ts';
import {copperCategory,negotiateCopper,type CopperRate} from './linkRate.ts';
import {CAGE_RATE,QSFP_OPTICS,isCageClass,isQsfpOptic,opticFitsCage,SFP_OPTICS,isSfpOptic,qsaInner,spanAmplified} from './optics.ts';

/* Simulated, deterministic per-port telemetry. Every value is derived from the board (cables, optics,
   power, VLANs, device positions) plus a stable hash of ids, so the same lab always shows the same
   numbers and every change on the board is reflected immediately. These are teaching values — not
   captured from real hardware and not vendor-certified thresholds. */

export type PortState='up'|'down'|'disabled'|'notconnect'|'off';
export type Dom={/** Per-lane Tx/Rx/bias for parallel or multi-λ modules (SR4/DR4/LR4/SR8/DR8…). */lanes?:{tx:number;rx:number;bias:number}[];tx:number;rx:number;temp:number;volt:number;bias:number;lowWarn:number;highWarn:number;lowAlarm:number;wavelength:number;status:'ok'|'low'|'los'|'high'};
export type Poe={cls:number;watts:number;max:number;status:'delivering'|'off'|'disabled'|'none'|'faulty';device:string};
export type PortStat={
 device:string;port:string;name:string;state:PortState;reason:string;connector:string;
 speed:number;speedLabel:string;duplex:'full'|'half'|'—';mtu:number;mode:string;
 media:string;cable?:Cable;lengthM?:number;
 poe?:Poe;dom?:Dom;
 counters:{inPkts:number;outPkts:number;inBytes:number;outBytes:number;inErr:number;crc:number;drops:number;inRate:number;outRate:number;util:number};
 neighbor?:{device:string;name:string;port:string;portName:string;model:string;via?:string};
 macs:{mac:string;vlan:number;device:string;name:string}[];
 mac:string;lastChange:string;flaps:number;
};

export function hash(s:string){let h=2166136261;for(let i=0;i<s.length;i++){h^=s.charCodeAt(i);h=Math.imul(h,16777619);}return h>>>0;}
const frac=(s:string)=>hash(s)/4294967296;
/** Locally administered (02:…) MACs: realistic format, never a real vendor OUI. */
/* Burned-in addresses use the device vendor's OUI (registered per board by the topology build; the vendor resolver is
   plugged in by src/net/portDetail.ts). Devices not yet seen fall back to a locally administered 02:… address. */
const OUI_BY_ID=new Map<string,string>();let ouiOf:((d:Device)=>string|undefined)|undefined;
export function setOuiResolver(f:(d:Device)=>string|undefined){ouiOf=f;}
/* The OUI follows the hardware: cached per device object AND its model (a device object whose model is swapped in place — a vendor
   variant of the same scenario, an edge-router swap — gets its new vendor's OUI), and re-registered on every build: scenario ids repeat
   across variants, so the id → OUI map always reflects the board being built (v49 QA: cross-variant "destination MAC does not match") */
const OUI_OF_DEV=new WeakMap<Device,{k:string;o:string}>();
export function noteDevices(b:Board){if(!ouiOf)return;for(const d of b.devices){const k=`${d.kind}|${d.modelKey??''}|${(d as {reference?:string}).reference??''}`;let e=OUI_OF_DEV.get(d);if(!e||e.k!==k){e={k,o:ouiOf(d)??''};OUI_OF_DEV.set(d,e);}if(e.o){if(OUI_BY_ID.get(d.id)!==e.o)OUI_BY_ID.set(d.id,e.o);}else OUI_BY_ID.delete(d.id);}}
export function macFor(id:string,port=''){const h=hash(id+'|'+port),g=hash(port+'|'+id);const o=OUI_BY_ID.get(id);
 if(o)return `${o}:${[(h>>>8)&255,h&255,g&255].map(x=>x.toString(16).padStart(2,'0')).join(':')}`;
 const b=[0x02,(h>>>24)&255,(h>>>16)&255,(h>>>8)&255,h&255,g&255];return b.map(x=>x.toString(16).padStart(2,'0')).join(':');}
export const fmtMac=(m:string,style:'cisco'|'colon'='colon')=>style==='colon'?m:m.replace(/:/g,'').replace(/(.{4})(?=.)/g,'$1.');

const POE_SWITCHES:Record<string,number>={'arista-720xp-48zc2':909,'arista-720xp-48txh':909,'arista-722xpm-48zy8':916,'arista-710p-16p':240,'usw-pro-max-24-poe':400,'usw-pro-max-48-poe':720,'usw-enterprise-24-poe':400,'usw-flex-25g-8-poe':76,'usw-flex-2.5g-8-poe':76,'usw-lite-8-poe':52,'usw-lite-16-poe':45,'c9200-48p':740,'ex4400-48p':740,'ms120-48lp':370,'c9407r':4800,'usw-pro-24-poe':400,'c9300x-48hx':1440,'cx6100-48g':370,'ex2300-48p':740,'fs-148f-poe':370,'c9300-48p':437,'c9200l-24p-4x':370,'ex4300-48p':900,'cx6300m-48p':740};
const POE_DEMAND:Record<string,{cls:number;watts:number}>={'u7-pro':{cls:4,watts:21},'u7-pro-max':{cls:4,watts:25},'u7-pro-wall':{cls:4,watts:22},'u7-outdoor':{cls:4,watts:19},'g5-bullet':{cls:2,watts:4.5},'g5-dome':{cls:2,watts:4.5},'u6-pro':{cls:4,watts:13},'fap-231f':{cls:4,watts:18.5},'cw9166i':{cls:4,watts:25.5},'ap-635':{cls:5,watts:21.6},'cp-8841':{cls:2,watts:6.5}};
/** PoE budget by number of working PSUs, where it depends on PSUs (datasheet). */
const POE_BY_PSUS:Record<string,Record<number,number>>={'c9200l-24p-4x':{1:370,2:740},
 /* Arista CCS-720XP / 722XPM datasheets: default 1 × 1050 W PSU; load-sharing second PSU adds a common PoE bank. */
 'arista-720xp-48zc2':{1:909,2:1850},'arista-720xp-48txh':{1:909,2:1850},'arista-722xpm-48zy8':{1:916,2:1866}};
/** Ports that can source PoE, where only some do (FortiSwitch 148F-POE: ports 1–24; Meraki MX68: ports 11–12). */
const POE_PORTS:Record<string,(n:number)=>boolean>={'usw-lite-8-poe':n=>n<=4,'usw-lite-16-poe':n=>n<=8,'usw-flex-25g-8-poe':n=>n<=8,'usw-flex-2.5g-8-poe':n=>n<=8,'arista-710p-16p':n=>n<=14,'arista-720xp-48zc2':n=>n<=48,'arista-720xp-48txh':n=>n<=48,'arista-722xpm-48zy8':n=>n<=48,'usw-pro-max-24-poe':n=>n<=24,'usw-pro-max-48-poe':n=>n<=48,'usw-enterprise-24-poe':n=>n<=24,'fs-148f-poe':n=>n<=24,'mx68':n=>n===11||n===12};
export const poeBudget=(d:Device)=>{
 if(d.kind!=='switch'||!d.modelKey)return undefined;
 const t=POE_BY_PSUS[d.modelKey];if(t){const ok=psuBays(d).filter(b=>b.ok).length;return ok?t[Math.min(ok,Math.max(...Object.keys(t).map(Number)))]:0;}
 return POE_SWITCHES[d.modelKey];
};
/** Can this port source PoE on this model? */
export function poePort(d:Device,p:string):boolean{
 if(!poeBudget(d)||physicalPortForSlot(d,p)?.connector!=='RJ45')return false;
 const only=POE_PORTS[d.modelKey??''];if(!only)return true;
 // Printed port number from the panel jack (labels carry notes like "(GbE PoE+ 30 W)" whose numbers must be ignored).
 const j=panelSpec(d).jacks.find(x=>x.slot===p),n=frontPortNumber(j?.label??realPortName(d,p));return only(Number.isFinite(n)?n:0);
}

/** Copper ports faster (or slower) than 1 GbE, by model, in Mb/s (datasheet). */
const RJ45_RATE:Record<string,number>={'cw9166i':5000,'ap-635':2500,'c9300x-48hx':10000};
/** Max line rate of a port in Mb/s from its physical connector. */
export function portMaxRate(d:Device,p:string):number{
 const ph=physicalPortForSlot(d,p),c=ph?.connector;
 const cu=RJ45_RATE[d.modelKey??''];if(cu&&c==='RJ45')return cu;
 if(c==='RJ45'&&ph?.rate)return ph.rate*1000;
 if(c==='QSFP+'){const o=portOptic(d,p);return isQsfpOptic(o)?Math.min(40000,QSFP_OPTICS[o].rate*1000):40000;}
 if(d.kind==='ap'&&!d.modelKey)return 2500;
 if(isCageClass(c)){const o=portOptic(d,p);return (isQsfpOptic(o)&&opticFitsCage(o,c)?Math.min(QSFP_OPTICS[o].rate,CAGE_RATE[c]):CAGE_RATE[c])*1000;}
 if(c==='QSFP')return 100000;
 const so=portOptic(d,p);
 // GPON: asymmetric 2.488 Gb/s down / 1.244 Gb/s up; the port reports the downstream rate.
 if(c==='PON'||so==='GPON-OLT'||so==='GPON-ONT')return 2488;
 const cap=isSfpOptic(so)?Math.max(...SFP_OPTICS[so].rates)*1000:Infinity;
 if(c==='SFP56')return Math.min(50000,cap);
 if(c==='SFP28')return Math.min(25000,cap);
 if(c==='SFP+')return Math.min(10000,cap);
 if(c==='SFP')return 1000;
 if(c==='LC')return 100000;
 return 1000;
}
export const rateLabel=(m:number)=>m>=1000?`${m/1000} Gb/s`:`${m} Mb/s`;

/** Follow a passive LC run to the active far end (for LLDP/DOM). */
function farActive(b:Board,e:Endpoint):{end:Endpoint;via?:string;hops:number}|undefined{
 let cur=e,via:string|undefined,hops=0;
 for(let i=0;i<6;i++){
  const c=cableAt(b,cur);if(!c)return;
  const far=opposite(c,cur),fd=at(b,far.device);if(!fd)return;hops++;
  if(fd.kind!=='patch'&&fd.modelKey!=='polatis-7000n')return {end:far,via,hops};
  via=fd.name;const other=fd.modelKey==='polatis-7000n'?(fd.power!==false?ocsPartner(fd as never,far.port):undefined):patchPartner(far.port);if(!other||!ports(fd).includes(other))return;
  cur={device:fd.id,port:other};
 }
}
/** Physical cable length in metres from the shared model (src/path/lengths.ts): measured `lengthM`, rack/tray, zone or WAN geometry.
    A copper WAN hand-off is only its premises cord; a fibre to the ISP includes the outside plant (drives DOM Rx loss). */
function cableLength(b:Board,c:Cable){const L=sharedCableLength(b,c);return c.media==='copper'&&(!c.type||c.type.startsWith('cat'))?L.premisesM:L.meters;}
/** THE length of a port's run (v41 single truth): for twisted pair, the whole channel from this port through passive patch
    panels to the far active jack (what a TDR measures and what the 100 m limit applies to); otherwise this cable. The card,
    the card's cable test, the CLI TDR and copper negotiation all read this. */
export function channelLengthM(b:Board,c:Cable):number{const own=cableLength(b,c);if(!(c.media==='copper'&&(!c.type||c.type.startsWith('cat'))))return own;
 const r=traceRun(b,c.id);return r?r.lengthM:Math.round(own*10)/10;}

const ENDPOINTS=new Set(['workstation','server','ap','phone','router','firewall']);
/** Endpoints reachable out of this port without passing back through this device (L2 view). */
/* the cables on each device, in cable order, per cables array (rebuilt when its length changes); the walk below checks carrier only
   for the cables it actually crosses — it stops at the first 24 endpoints — so it stays cheap even outside a board cache scope
   (where every carrier check on a patched run re-evaluates the run) */
const CAB_BY_DEV=new WeakMap<readonly Cable[],{n:number;m:Map<string,Cable[]>}>();
const cablesOn=(b:Board,id:string):Cable[]=>{const cs=b.cables;let x=CAB_BY_DEV.get(cs);if(!x||x.n!==cs.length){const m=new Map<string,Cable[]>();const add=(k:string,c:Cable)=>{const l=m.get(k);if(l)l.push(c);else m.set(k,[c]);};
 for(const c of cs){add(c.a.device,c);if(c.b.device!==c.a.device)add(c.b.device,c);}x={n:cs.length,m};CAB_BY_DEV.set(cs,x);}return x.m.get(id)??[];};
function macsBehind(b:Board,d:Device,p:string){
 const start=cableAt(b,{device:d.id,port:p});if(!start||!carrier(b,start))return [];
 const out:{mac:string;vlan:number;device:string;name:string}[]=[],seen=new Set([d.id]);
 const q=[opposite(start,{device:d.id,port:p}).device];
 while(q.length){
  const id=q.shift()!;if(seen.has(id))continue;seen.add(id);const v=at(b,id);if(!v||!deviceOnline(v))continue;
  if(ENDPOINTS.has(v.kind)){const port=ports(v)[0];out.push({mac:macFor(v.id,port),vlan:v.vlan,device:v.id,name:v.name});if(v.kind!=='router'&&v.kind!=='firewall')continue;}
  if(out.length>=24)break; /* only the first 24 (BFS order) are reported */
  for(const c of cablesOn(b,id)){if(c.a.device===id){if(carrier(b,c))q.push(c.b.device);}else if(c.b.device===id){if(carrier(b,c))q.push(c.a.device);}}
 }
 return out.slice(0,24);
}

/** Offered load the engine measured on a port (bits/s); absent = idle lab carrying control traffic only. */
export type PortTraffic={inBps:number;outBps:number};
/** Negotiated twisted-pair rate between two RJ-45 ends over a cable (undefined for optics, DAC and fibre). */
export function copperRate(c:Cable,d:Device,p:string,fd:Device,fp:string,lengthM?:number):CopperRate|undefined{
 const cat=copperCategory(c.type,c.media);if(!cat)return;
 if(physicalPortForSlot(d,p)?.connector!=='RJ45'||physicalPortForSlot(fd,fp)?.connector!=='RJ45')return;
 return negotiateCopper(cat,portMaxRate(d,p),portMaxRate(fd,fp),lengthM??2);
}
/** Same, measuring the cable on the board (topology builder and link budget). */
export function boardCopperRate(b:Board,c:Cable,d:Device,p:string,fd:Device,fp:string):CopperRate|undefined{
 if(!copperCategory(c.type,c.media))return;try{return copperRate(c,d,p,fd,fp,cableLength(b,c));}catch{return undefined;}
}
/** Default interface MTU as the platform shows it (QA40): IOS-XE / NX-OS / FortiOS / PAN-OS 1500; Arista EOS 9214 on switchports
    (1500 routed); Junos 1514 (media MTU incl. header); Cumulus / NVUE 9216; an explicit `mtu` wins. */
export function defaultMtu(d:Device,p:string):number{
 const cfg=(d.net?.ifaces?.[p] as {mtu?:number;routed?:boolean;ip?:string}|undefined);if(cfg?.mtu)return cfg.mtu;
 const brand=panelSpec(d).brand.toLowerCase();
 if(/arista/.test(brand))return cfg?.routed||cfg?.ip?1500:9214;
 if(/juniper/.test(brand))return 1514;
 if(/nvidia|mellanox|cumulus/.test(brand))return 9216;
 return 1500;
}
export function portStat(b:Board,d:Device,p:string,traffic?:PortTraffic):PortStat{
 const e={device:d.id,port:p},c=cableAt(b,e),ph=physicalPortForSlot(d,p),name=realPortName(d,p);
 const prof=d.kind==='switch'?portProfile(d,p):undefined,mode=prof?(prof.mode==='access'?`access · VLAN ${prof.vlan}`:`trunk · ${prof.allowed.join(',')}`):d.kind==='patch'?'passive':`host · VLAN ${d.vlan}`;
 const seed=`${d.id}:${p}`;
 let state:PortState='notconnect',reason='No cable';
 if(d.kind!=='patch'&&!deviceOnline(d)){state='off';reason=d.power?'No power: both PSUs unseated':'Device powered off';}
 else if(d.disabled.includes(p)||(p==='Mgmt0'&&Boolean((d.net as {mgmt?:{shutdown?:boolean}}|undefined)?.mgmt?.shutdown))){state='disabled';reason='Administratively down (shutdown)';}
 else if(c){const ld=linkDetail(b,c);state=ld.up?'up':'down';reason=ld.up?'Link up':ld.reason;}
 const far=c?farActive(b,e):undefined,fd=far?at(b,far.end.device):undefined;
 let rate=state==='up'&&fd?Math.min(portMaxRate(d,p),portMaxRate(fd,far!.end.port),(c&&cableLegRate(b,c)||Infinity)*1000):0;
 const lengthM=c?channelLengthM(b,c):undefined;
 // Twisted pair: mGig / NBASE-T trains at the highest rate the category carries over this length (IEEE 802.3bz).
 const cr=rate&&c&&fd?copperRate(c,d,p,fd,far!.end.port,lengthM):undefined;
 if(cr){rate=cr.mbps;if(cr.downshifted)reason=`Link up at ${cr.standard}. ${cr.reason}`;}
 // Optics DOM (only for real optics, not DAC/RJ-45/LC panels)
 let dom:Dom|undefined;
 // An un-cabled cage is empty unless a module was explicitly seated (the SR default only applies to cabled legacy ports).
 const optic=portMedium(d,p)==='fiber'&&d.kind!=='patch'&&(c||d.optics?.[p])?portOptic(d,p):undefined;
 const qo=optic&&isQsfpOptic(optic)&&QSFP_OPTICS[optic].dom?QSFP_OPTICS[optic]:optic&&isSfpOptic(optic)&&optic!=='SR'&&optic!=='LR'?SFP_OPTICS[optic]:undefined;
 if(qo&&optic){
  // QSFP module DOM (lane-average levels; teaching values in the range of the public MSA/OCP specs).
  const on=state!=='off'&&state!=='disabled';
  const tx=on?Math.round((qo.tx+(frac(seed+'tx')-.5)*.8)*10)/10:-40;
  let rx=-40;
  if(c&&fd&&far){const farOptic=fd.kind==='patch'?undefined:portOptic(fd,far.end.port),farOn=deviceOnline(fd)&&!fd.disabled.includes(far.end.port);
   if(farOptic&&modulesPair(optic,farOptic)&&farOn){const loss=(spanAmplified(optic,lengthM??2)?0:qo.lossDbPerKm*(lengthM??2)/1000)+0.5*far.hops+0.3+frac(seed+'rx')*.6;rx=Math.round((qo.tx-loss)*10)/10;}}
  const status:Dom['status']=rx<=-30?'los':rx<qo.lowWarn?'low':rx>qo.highWarn?'high':'ok';
  const nl=/8|DR8|SR8/.test(optic)?8:/SR4|DR4|LR4|ER4|ZR4|CWDM4|PSM4|FR4|2x/.test(optic)?4:1;
  const lanes=nl>1?Array.from({length:nl},(_,i)=>({tx:on?Math.round((tx+(frac(seed+'lt'+i)-.5)*.6)*10)/10:-40,rx:rx<=-30?-40:Math.round((rx+(frac(seed+'lr'+i)-.5)*.8)*10)/10,bias:on?Math.round(((qo.wavelength===850?7:40)+(frac(seed+'lb'+i)-.5)*3)*10)/10:0})):undefined;
  dom={...(lanes?{lanes}:{}),tx,rx,temp:Math.round((38+frac(seed+'t')*12+((qo as {powerW?:number}).powerW??2)*1.5)*10)/10,volt:Math.round((3.28+frac(seed+'v')*.04)*1000)/1000,bias:on?Math.round((qo.wavelength===850?7:40)+(frac(seed+'b')-.5)*4):0,lowWarn:qo.lowWarn,highWarn:qo.highWarn,lowAlarm:qo.lowAlarm,wavelength:qo.wavelength,status};
 }
 if(optic==='SR'||optic==='LR'){
  const sr=optic==='SR',on=state!=='off'&&state!=='disabled';
  const tx=on?Math.round(((sr?-2.4:-0.9)+ (frac(seed+'tx')-.5)*.8)*10)/10:-40;
  let rx=-40;
  if(c&&fd&&far){const farOptic=fd.kind==='patch'?undefined:portOptic(fd,far.end.port),farOn=deviceOnline(fd)&&!fd.disabled.includes(far.end.port);
   if(farOptic&&modulesPair(optic,farOptic)&&farOn){const loss=(sr?3.0:0.4)*(lengthM??2)/1000+0.5*(far.hops)+0.3+frac(seed+'rx')*.6;rx=Math.round(((sr?-2.4:-0.9)-loss)*10)/10;}}
  const lowWarn=sr?-9.9:-14.4,lowAlarm=sr?-11.9:-18.4,highWarn=sr?2.4:2.5;
  const status:Dom['status']=rx<=-30?'los':rx<lowWarn?'low':rx>highWarn?'high':'ok';
  dom={tx,rx,temp:Math.round((31+frac(seed+'t')*9)*10)/10,volt:Math.round((3.29+frac(seed+'v')*.03)*1000)/1000,bias:on?Math.round((sr?6.2:28)+(frac(seed+'b')-.5)*2):0,lowWarn,highWarn,lowAlarm,wavelength:sr?850:1310,status};
 }
 // PoE
 let poe:Poe|undefined;const budget=poeBudget(d);
 if(budget&&ph?.connector==='RJ45'&&medium(p)==='copper'&&poePort(d,p)){
  const dem=fd&&fd.modelKey?POE_DEMAND[fd.modelKey]:undefined;
  const pc=(d.net?.ifaces?.[p] as {poe?:{mode?:string;max?:number}}|undefined)?.poe,pmax=pc?.max??30; // power inline never / static max (W)
  poe=!dem?{cls:0,watts:0,max:pmax,status:'none',device:''}:pc?.mode==='never'?{cls:dem.cls,watts:0,max:0,status:'disabled',device:fd!.name}:dem.watts>pmax?{cls:dem.cls,watts:0,max:pmax,status:'faulty',device:fd!.name}:state==='disabled'||!deviceOnline(d)?{cls:dem.cls,watts:0,max:30,status:'disabled',device:fd!.name}:c&&far?{cls:dem.cls,watts:Math.round(dem.watts*(.86+frac(seed+'w')*.1)*10)/10,max:30,status:'delivering',device:fd!.name}:{cls:0,watts:0,max:30,status:'off',device:''};
 }
 // Counters: grow with "uptime" (stable hash), errors only when the link is unhealthy.
 // Idle labs carry only control traffic (LLDP/LACP/BGP keepalives, a few hundred b/s) unless the engine reports load.
 const up=state==='up',ctl=up?180+hash(seed+'ctl')%420:0,inBps=up?Math.min(rate*1e6,traffic?.inBps??ctl):0,outBps=up?Math.min(rate*1e6,traffic?.outBps??ctl*.9):0;
 const age=c?.createdAt?Math.max(0,(Date.now()-c.createdAt)/1000):0;
 const inPkts=up?Math.round(age*inBps/8/180)+hash(seed+'i')%40:0,outPkts=up?Math.round(age*outBps/8/180)+hash(seed+'o')%40:0;
 const flaps=0;
 const counters={inPkts,outPkts,inBytes:inPkts*180,outBytes:outPkts*180,inErr:0,crc:dom?.status==='low'?hash(seed+'c')%90+5:0,drops:0,inRate:Math.round(inBps),outRate:Math.round(outBps),util:rate?Math.round(Math.max(inBps,outBps)/(rate*1e6)*1e5)/1000:0};
 const neighbor=fd&&far&&up?{device:fd.id,name:fd.name,port:far.end.port,portName:portDisplayName(fd,far.end.port),model:deviceModelLabel(fd),via:far.via}:undefined;
 const speedLabel=state!=='up'?(state==='notconnect'?'auto':'—'):rateLabel(rate);
 // multi-hop fibre runs (cassettes/MPO trunks): no light at the receiver → LOS; lit runs show the engine's path loss
 const viaPanel=!!c&&[c.a.device,c.b.device].some(id=>at(b,id)?.kind==='patch');
 if(dom&&c&&dom.rx>-30&&!viaPanel){const fd2=at(b,c.a.device===d.id?c.b.device:c.a.device);const fp=c.a.device===d.id?c.b.port:c.a.port;const n=[[d,p],[fd2,fp]].filter(([x,q])=>x&&((x as Device&{hw?:{dirty?:Record<string,boolean>}}).hw?.dirty?.[q as string])).length;
  if(n){const rx=Math.round((dom.rx-n*0.75)*10)/10;dom={...dom,rx,status:rx<=-30?'los':rx<dom.lowWarn?'low':'ok',...(dom.lanes?{lanes:dom.lanes.map(x=>({...x,rx:Math.round((x.rx-n*0.75)*10)/10}))}:{})};}}
 if(dom&&c&&viaPanel){const f=fibrePathVerdict(b,c);if(f&&!f.up&&f.dark){dom={...dom,rx:-40,status:'los',...(dom.lanes?{lanes:dom.lanes.map(x=>({...x,rx:-40}))}:{})};}
  else if(f?.up&&f.lossDb!==undefined&&dom.rx>-30){const rx=Math.round((dom.tx-f.lossDb)*10)/10;dom={...dom,rx,status:rx<dom.lowWarn?'low':'ok'};}}
 return {device:d.id,port:p,name,state,reason,connector:ph?.connector??'—',speed:rate,speedLabel,duplex:up?'full':'—',mtu:defaultMtu(d,p),mode,media:c?(c.type??c.media):'none',cable:c,lengthM,poe,dom,counters,neighbor,
  macs:d.kind==='switch'?macsBehind(b,d,p):[],mac:macFor(d.id,p),lastChange:c?.createdAt?ago(Date.now()-c.createdAt):'never',flaps};
}

export function poeSummary(b:Board,d:Device){
 const budget=poeBudget(d);if(!budget)return;
 const rows=ports(d).map(p=>portStat(b,d,p)).filter(s=>s.poe);
 const used=Math.round(rows.reduce((a,s)=>a+(s.poe?.watts??0),0)*10)/10;
 return {budget,used,rows};
}
export function deviceHealth(b:Board,d:Device){
 const stats=ports(d).map(p=>portStat(b,d,p));
 const psus=hasDualPsu(d.kind)?psuPair(d):undefined;
 return {stats,up:stats.filter(s=>s.state==='up').length,down:stats.filter(s=>s.state==='down').length,psus,units:deviceUnits(d),temp:deviceOnline(d)?Math.round((34+frac(d.id+'temp')*8)*10)/10:0,uptime:deviceOnline(d)?`${hash(d.id+'up')%40+1}d ${hash(d.id+'uph')%24}h`:'—'};
}
export const fmtCount=(n:number)=>n.toLocaleString('en-US');
export const fmtRate=(bps:number)=>bps>=1e9?`${(bps/1e9).toFixed(2)} Gb/s`:bps>=1e6?`${(bps/1e6).toFixed(1)} Mb/s`:bps>=1e3?`${(bps/1e3).toFixed(0)} kb/s`:`${bps} b/s`;

const ago=(ms:number)=>{const s=Math.max(0,Math.round(ms/1000));return s<60?`${s}s ago`:s<3600?`${Math.floor(s/60)}m${String(s%60).padStart(2,'0')}s ago`:s<86400?`${Math.floor(s/3600)}h${String(Math.floor(s/60)%60).padStart(2,'0')}m ago`:`${Math.floor(s/86400)}d${Math.floor(s/3600)%24}h ago`;};

/** Port speed/media profile token for the port as cabled/optic-seated. */
export function portProfileName(d:Device,p:string):string{
 const c=physicalPortForSlot(d,p)?.connector,o=portOptic(d,p),q=isQsfpOptic(o)?QSFP_OPTICS[o]:undefined,copper=Boolean(q&&!q.dom&&q.cable.endsWith('-dac'))||o==='DAC';
 const media=copper?'COPPER':'OPTICAL';
 if(isCageClass(c)){
  const rate=q&&opticFitsCage(o as never,c)?q.rate:CAGE_RATE[c];
  return rate===400?`PROFILE_400G_8_PAM4_RS544X2N_${media}`:rate===200?`PROFILE_200G_4_PAM4_RS544X2N_${media}`:`PROFILE_100G_4_NRZ_RS528_${media}`;
 }
 if(c==='QSFP')return `PROFILE_100G_4_NRZ_RS528_${media}`;
 if(c==='SFP28')return copper?'PROFILE_25G_1_NRZ_CL74_COPPER':'PROFILE_25G_1_NRZ_NOFEC_OPTICAL';
 if(c==='SFP+')return 'PROFILE_10G_1_NRZ_NOFEC_OPTICAL';
 if(c==='SFP')return 'PROFILE_1G_1_NRZ_NOFEC_OPTICAL';
 return 'PROFILE_1G_1_NRZ_NOFEC_COPPER';
}
