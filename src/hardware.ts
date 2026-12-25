import {MODULE_BAYS,bayCard} from './panels.ts';
import {portTitle} from './portNames.ts';
import {cableLength as routeLength} from './path/lengths.ts';
import {psuSpec,psuSpec as psuSpecOf,defaultPsuPid} from './psuSpec.ts';
import type {Board,Cable,Device,Endpoint,Kind} from './board.ts';
import {at} from './board.ts';
import {cableLabel,cableLegRate,inspectCableCompatibility,portOptic} from './cabling.ts';
import {endpointConnectorText,physicalPortForSlot,portSupportsSfp28Dac} from './physicalPorts.ts';
import {FIXED_PSU,powerProfile} from './power.ts';
import {panelSpec,modSig} from './panels.ts';
import {moduleOfPort,moduleInstalled} from './anatomy.ts';
import {QSFP_OPTICS,QSFP_OPTIC_KEYS,isCageClass,isQsfpOptic,opticFitsCage,type QsfpOptic,SFP_OPTICS,cableFibre,opticReachOn,opticSpec,CAGE_RATE,isSfpOptic} from './optics.ts';
import {copperChannelProblem} from './path/lengths.ts';
import {CAT8_REACH_M} from './linkRate.ts';
export {portOptic} from './cabling.ts';

export const transceivers={
 SR:{label:'SR · 850 nm multimode',short:'SR · 850 nm',color:0x4fd9b8,tab:0x3fe0c5},
 LR:{label:'LR · 1310 nm single-mode',short:'LR · 1310 nm',color:0x63a6f5,tab:0x3b82f6},
 DAC:{label:'SFP28 Passive DAC · Twinax',short:'DAC · twinax',color:0x8c9aa4,tab:0x36424a},
 empty:{label:'Empty cage (no transceiver)',short:'Empty cage',color:0x222d30,tab:0x222d30},
 ...Object.fromEntries(Object.entries(QSFP_OPTICS).map(([k,v])=>[k,{label:v.label,short:v.short,color:v.color,tab:v.tab}])) as Record<QsfpOptic,{label:string;short:string;color:number;tab:number}>,
 LX:{label:SFP_OPTICS.LX.label,short:SFP_OPTICS.LX.short,color:SFP_OPTICS.LX.color,tab:SFP_OPTICS.LX.tab},
 ZX:{label:SFP_OPTICS.ZX.label,short:SFP_OPTICS.ZX.short,color:SFP_OPTICS.ZX.color,tab:SFP_OPTICS.ZX.tab},
 ER:{label:SFP_OPTICS.ER.label,short:SFP_OPTICS.ER.short,color:SFP_OPTICS.ER.color,tab:SFP_OPTICS.ER.tab},
 ZR:{label:SFP_OPTICS.ZR.label,short:SFP_OPTICS.ZR.short,color:SFP_OPTICS.ZR.color,tab:SFP_OPTICS.ZR.tab},
 ...Object.fromEntries((['T1G','T10G','BX25-U','BX25-D','CWDM10','CWDM25','DWDM10T','DWDM25T'] as const).map(k=>[k,{label:SFP_OPTICS[k].label,short:SFP_OPTICS[k].short,color:SFP_OPTICS[k].color,tab:SFP_OPTICS[k].tab}])) as Record<'T1G'|'T10G'|'BX25-U'|'BX25-D'|'CWDM10'|'CWDM25'|'DWDM10T'|'DWDM25T',{label:string;short:string;color:number;tab:number}>,
 'GPON-OLT':{label:SFP_OPTICS['GPON-OLT'].label,short:SFP_OPTICS['GPON-OLT'].short,color:SFP_OPTICS['GPON-OLT'].color,tab:SFP_OPTICS['GPON-OLT'].tab},
 'GPON-ONT':{label:SFP_OPTICS['GPON-ONT'].label,short:SFP_OPTICS['GPON-ONT'].short,color:SFP_OPTICS['GPON-ONT'].color,tab:SFP_OPTICS['GPON-ONT'].tab},
 'XGSPON-OLT':{label:SFP_OPTICS['XGSPON-OLT'].label,short:SFP_OPTICS['XGSPON-OLT'].short,color:SFP_OPTICS['XGSPON-OLT'].color,tab:SFP_OPTICS['XGSPON-OLT'].tab},
 'XGSPON-ONU':{label:SFP_OPTICS['XGSPON-ONU'].label,short:SFP_OPTICS['XGSPON-ONU'].short,color:SFP_OPTICS['XGSPON-ONU'].color,tab:SFP_OPTICS['XGSPON-ONU'].tab},
};
export type OpticKind='SR'|'LR'|'LX'|'ZX'|'ER'|'ZR'|'GPON-OLT'|'GPON-ONT'|'XGSPON-OLT'|'XGSPON-ONU'|'T1G'|'T10G'|'BX25-U'|'BX25-D'|'CWDM10'|'CWDM25'|'DWDM10T'|'DWDM25T'|'DAC'|'empty'|QsfpOptic;
export const isOptic=(v:unknown):v is OpticKind=>typeof v==='string'&&Object.hasOwn(transceivers,v);

export const hasDualPsu=(kind:Kind)=>kind==='switch'||kind==='router'||kind==='server'||kind==='firewall';
/** `blank`: an optional bay shipped with a blank cover (not a fault). */
export type PsuBay={/** Installed but its inlet has no powered cord (cord-managed racks). */unfed?:boolean;slot:number;installed:boolean;failed:boolean;ok:boolean;model?:string;ratingW:number;blank?:boolean};
/** PSU bays that ship with a blank cover by default (the second PSU is an orderable option). */
const DEFAULT_BLANK_PSU:Record<string,number[]>={'c9200l-24p-4x':[2]};
export type FanBay={slot:number;installed:boolean;failed:boolean;ok:boolean};
/** PSU bays of this model with legacy d.psus (slots 1–2) and d.hw.psus applied. Busbar/PoE gear has none. */
/* Per-board memo scope: inside withBoardCache(board, fn) every linkDetail / psuBays result is computed once.
   A scope only lives for one synchronous call, so in-place board edits between calls are always seen. */
type Scope={b:Board;links:Map<Cable,{up:boolean;reason:string}>;psus:WeakMap<Device,PsuBay[]>;fps?:WeakMap<Device,string>};
let scope:Scope|null=null;
/** Memoise any derived value for the board of the current withBoardCache scope or the pinned (immutable, UI-rendered) board; no-op otherwise. */
export const scopePeek=<T>(b:Board,key:string):T|undefined=>{const sc=active(b);return sc?scopeExtra.get(sc)?.get(key) as T|undefined:undefined;};
/** True when `b` is the pinned immutable board (UI render / idle analysis): identity-keyed caches are safe. */
export const isPinned=(b:Board)=>!!renderScope&&renderScope.b===b;
/** True inside a withBoardCache scope for `b`, or when `b` is the pinned UI board: index-style caches over it are safe. */
export const inBoardScope=(b:Board)=>!!active(b);
const scopeExtra=new WeakMap<Scope,Map<string,unknown>>();
export function scopeMemo<T>(b:Board,key:string,fn:()=>T):T{const sc=active(b);if(!sc)return fn();let m=scopeExtra.get(sc);if(!m)scopeExtra.set(sc,m=new Map());if(m.has(key))return m.get(key) as T;const v=fn();m.set(key,v);return v;}
/** A cache scope kept across several separate calls on one immutable board (a build resumed in idle slices). */
export function boardScope(b:Board):unknown{return renderScope&&renderScope.b===b?renderScope:{b,links:new Map(),psus:new WeakMap()};}
export function withScope<T>(s0:unknown,fn:()=>T):T{const s1=s0 as Scope;if(scope===s1)return fn();const prev=scope;scope=s1;try{return fn();}finally{scope=prev;}}
export function withBoardCache<T>(b:Board,fn:()=>T):T{if(scope&&scope.b===b)return fn();const prev=scope;scope=renderScope&&renderScope.b===b?renderScope:{b,links:new Map(),psus:new WeakMap()};try{return fn();}finally{scope=prev;}} /* a pinned (immutable) board keeps its caches across calls */
/* UI render cache: the UI renders immutable boards, so it can opt in to keep one scope for the board it is drawing
   (every faceplate, LED and port tooltip then shares link results). Tests and engines that edit in place never opt in. */
let renderScope:Scope|null=null;
export function useBoardForRender(b:Board){if(!renderScope||renderScope.b!==b)renderScope={b,links:new Map(),psus:new WeakMap()};}
const active=(b:Board):Scope|null=>scope&&scope.b===b?scope:renderScope&&renderScope.b===b?renderScope:null;
export function psuBays(d:Device):PsuBay[]{const sc=scope??renderScope;if(sc){const h=sc.psus.get(d);if(h)return h;const v=psuBaysRaw(d);sc.psus.set(d,v);return v;}return psuBaysRaw(d);}
/** Whether a stored PSU part number belongs to this model's family (its spec PID or one of its airflow variants). */
function psuFamilyOk(d:Device,pid?:string):boolean{if(!pid)return false;const s=psuSpecOf(d);if(!s||s.pid==='generic')return true;return pid===s.pid||s.airflow.some(a=>a.pid===pid);}
function psuBaysRaw(d:Device):PsuBay[]{
 // A model with one fixed PSU (or an external adapter) has that many bays; legacy saves with d.psus keep two.
 const p=powerProfile(d),key=d.modelKey??(d.kind==='firewall'&&!d.reference?'fpr-1140':'');let n=p.feed==='busbar'||p.feed==='adapter'||p.feed==='poe'||(FIXED_PSU.has(key)&&!d.psus)?0:hasDualPsu(d.kind)?Math.max(p.psuCount>=1?p.psuCount:2,1):p.psuCount;if(d.psus&&n<2&&hasDualPsu(d.kind))n=2;
 return Array.from({length:n},(_,i)=>{const slot=i+1,h=d.hw?.psus?.find(x=>x.slot===slot),legacy=slot<=2&&d.psus?Boolean(d.psus[slot-1]):true;
  const blank=!h&&!d.psus&&Boolean(DEFAULT_BLANK_PSU[d.modelKey??'']?.includes(slot));
  const installed=h?h.installed:blank?false:legacy,failed=Boolean(h?.failed),unfed=Boolean(h?.unfed);return {slot,installed,failed,ok:installed&&!failed&&!unfed,...(unfed?{unfed:true}:{}),ratingW:p.psuW,...((()=>{// the model's own PSU family: an installed PID from another family (e.g. a Catalyst PSU on a Nexus) is replaced by the default
  const own=defaultPsuPid(d),fam=psuFamilyOk(d,h?.model),real=h?.model&&!/^(PSU|Fan) ·/.test(h.model)&&fam?h.model:own;return real?{model:real}:{};})()),...(blank?{blank:true}:{})};});
}
/** Fan trays of this model with legacy d.pulledFan and d.hw.fans applied. */
export function fanBays(d:Device):FanBay[]{
 const n=d.kind==='patch'||d.kind==='ap'||d.kind==='phone'||d.kind==='workstation'?0:d.kind==='power'?0:fanTrayCount(d);
 return Array.from({length:n},(_,i)=>{const slot=i+1,h=d.hw?.fans?.find(x=>x.slot===slot),installed=h?h.installed:d.pulledFan!==slot,failed=Boolean(h?.failed);return {slot,installed,failed,ok:installed&&!failed};});
}
/** Units whose fans are fixed inside the chassis (or fanless): no field-replaceable fan trays (vendor hardware guides). */
export const FIXED_FANS=new Set(['c9800-40','fpr-1140','cradlepoint-e3000','mikrotik-ccr2004-16g-2s','c9200l-24p-4x','fortigate-100f','ex2300-48p','cx6100-48g','fs-148f-poe','ms120-48lp','mx68','r660','udm-pro-max','usw-pro-max-24-poe','usw-pro-max-48-poe','usw-enterprise-24-poe','usw-pro-aggregation','usw-pro-24-poe','udm-pro','unvr','unvr-pro','usw-lite-16-poe','usw-flex-25g-8-poe','usw-flex-2.5g-8-poe','usw-lite-8-poe','arista-710p-16p','ucg-ultra','ucg-max','udr7','ux7','opengear-cm8148','zpe-nodegrid-t48r','ciena-3803-mtl','pon-splitter-1x32','fap-ose-4u','pdu-1u-c13c19','pdu-1u-nema']);
const fanTrayCount=(d:Device)=>{if(FIXED_FANS.has(d.modelKey??(d.kind==='firewall'&&!d.reference?'fpr-1140':'')))return 0;const f=(panelSpec(d) as {fans?:number}).fans;return f??(d.kind==='switch'?3:d.kind==='server'?4:d.kind==='router'?4:2);};
/** Legacy two-bay view (PSU 1 / PSU 2 working). */
export const psuPair=(d:Device):[boolean,boolean]=>{if(!d.hw?.psus)return d.psus?[Boolean(d.psus[0]),Boolean(d.psus[1])]:[true,true];const b=psuBays(d);return [Boolean(b[0]?.ok),Boolean(b[1]?.ok)];};
/** Powered only when switched on and at least one PSU is installed and healthy (gear without PSU bays needs only power). */
/** Every hot-swap fan tray failed or removed: the switch shuts down on over-temperature (vendor behaviour: minutes
    after the last fan is pulled; immediate in the lab). */
export const thermalShutdown=(d:Device)=>{const f=fanBays(d);return f.length>0&&f.every(x=>!x.ok);};
/** Working PSU capacity (W) and the base system load it must carry (typical, without PoE). */
export function psuCapacity(d:Device):{availableW:number;baseW:number;ok:number}{const b=psuBays(d).filter(x=>x.ok);return {availableW:b.reduce((t,x)=>t+(x.ratingW||0),0),baseW:powerProfile(d).typicalW,ok:b.length};}
/** Remaining PSU(s) cannot carry the base system load (e.g. one small PSU left in a big chassis). */
export const psuUnderpowered=(d:Device)=>{const c=psuCapacity(d);return c.ok>0&&c.availableW>0&&c.availableW<c.baseW*.8;};
/** Approximate per-card power (W) used for chassis power budgeting (vendor typical values; approximate). */
const CARD_W:Record<string,number>={'C9400-SUP-1':200,'C9400-SUP-1XL':200,'C9400-SUP-1XL-Y':250,'C9400X-SUP-2':300,'C9400-LC-48U':90,'C9400-LC-48P':90,'C9400-LC-48H':100,'C9400-LC-48UX':150,'C9400-LC-48HX':200,'C9400-LC-48T':70,'C9400-LC-48S':90,'C9400-LC-24S':70,'C9400-LC-24XS':110,'C9400-LC-48XS':170,
 'N9K-X9736C-FX':470,'N9K-X9732C-EX':430,'N9K-X9716D-GX':900,'N9K-X97160YC-EX':550,'N9K-SUP-B+':90,'N9K-SUP-A+':80,'7800R4C-36PE-LC':1600,'7800R4-36D-LC':1100,'7800R4-SUP':150};
/** Modules powered down because the working PSUs cannot cover them (supervisors first, then line cards by slot). */
export function poweredDownModules(d:Device):string[]{
 const bays=MODULE_BAYS[d.modelKey??''];if(!bays)return [];
 const cap=psuCapacity(d).availableW;if(!cap)return [];
 const order=[...bays].sort((a,b)=>(a.kind==='sup'?0:1)-(b.kind==='sup'?0:1)||a.num-b.num);
 let used=powerProfile(d).typicalW*.25;const out:string[]=[];
 for(const b of order){const card=bayCard(d,b.bay);if(!card||card.kind==='blank'||!moduleInstalled(d,b.bay))continue;used+=CARD_W[card.pid]??150;if(used>cap)out.push(b.bay);}
 return out;
}
export const deviceOnline=(d:Device):boolean=>{if(d.kind==='patch')return true;if(!d.power)return false;if(thermalShutdown(d))return false;const b=psuBays(d);if(b.length)return b.some(x=>x.ok)&&!psuUnderpowered(d);const h=d.hw?.psus;return !(h?.length&&h.every(x=>x.unfed));};

export function portTransceiverLabel(d:Device,port:string,optic=portOptic(d,port)):string{
 const label=transceivers[optic].label,rates=physicalPortForSlot(d,port)?.opticalRates;
 if(optic==='empty')return label;
 if(isQsfpOptic(optic))return `${label} (${QSFP_OPTICS[optic].rate} Gb/s)`;
 if(optic==='DAC')return portSupportsSfp28Dac(d,port)?`${label} (25 Gb/s)`:`${label} (not supported in this slot)`;
 return rates?.length?`${label} (${rates.join('/')} Gb/s modeled)`:`${label} (legacy lab optic only)`;
}

function offlineReason(b:Board,e:Endpoint):string{
 const d=at(b,e.device);
 if(!d)return 'Disconnected endpoint (no carrier).';
 if(d.kind==='patch')return '';
 if(!d.power)return `${portTitle(d,e.port)} has no carrier (device powered off).`;
 if(thermalShutdown(d))return `${portTitle(d,e.port)} has no carrier (thermal shutdown: every fan tray failed or removed).`;
 if(d.power&&psuUnderpowered(d))return `${portTitle(d,e.port)} has no carrier (the remaining PSU cannot carry the system load).`;
 if(!deviceOnline(d)){const bays=psuBays(d);return `${portTitle(d,e.port)} has no carrier (${bays.length&&bays.every(x=>x.unfed||!x.installed||x.failed)&&bays.some(x=>x.unfed)||!bays.length?'no PSU inlet corded to a powered PDU outlet':bays.length>2?'no working PSU':'both PSU 1 and PSU 2 unseated'}).`;}
 if(d.disabled.includes(e.port))return `${portTitle(d,e.port)} has no carrier (administratively down).`;
 const mod=moduleOfPort(d,e.port);if(mod&&!moduleInstalled(d,mod))return `${portTitle(d,e.port)} has no carrier (module ${mod} removed).`;
 if(mod&&poweredDownModules(d).includes(mod))return `${portTitle(d,e.port)} has no carrier (module ${mod} powered down: insufficient PSU capacity — power denied).`;
 return '';
}

/* Cross-version memo for direct (non-patch) cables: keyed by the cable and the link-relevant state of both end devices,
   so an edit elsewhere on the board reuses every unaffected link's result (and in-place edits still invalidate it). */
const LINK_MEMO=new Map<string,{up:boolean;reason:string}>();
/** 64-bit content hash (two FNV-style lanes + length) for short memo keys */
export const hash64=(s:string)=>{let h1=0x811c9dc5,h2=0x9e3779b1;for(let i=0;i<s.length;i++){const ch=s.charCodeAt(i);h1=Math.imul(h1^ch,16777619);h2=Math.imul(h2^ch,2246822519);h2^=h2>>>15;}return (h1>>>0).toString(36)+'.'+(h2>>>0).toString(36)+'.'+s.length;};
const devFp=(d:Device|undefined)=>{if(!d)return '∅';const sc=scope??renderScope;if(sc){sc.fps??=new WeakMap();const h=sc.fps.get(d);if(h)return h;const v=hash64(devFpRaw(d));sc.fps.set(d,v);return v;}return devFpRaw(d);};
const devFpRaw=(d:Device|undefined)=>d?`${d.kind}|${d.modelKey??''}|${d.reference??''}|${d.power}|${d.disabled.join(',')}|${JSON.stringify(d.psus??null)}|${JSON.stringify(d.optics??null)}|${JSON.stringify(d.hw??null)}|${d.name}|${JSON.stringify((d as {opticPn?:unknown}).opticPn??null)}|${JSON.stringify((d.net as {ocsMap?:unknown}|undefined)?.ocsMap??null)}|${Object.entries(d.net?.ifaces??{}).filter(([,f])=>(f as {speed?:unknown}).speed!==undefined).map(([p,f])=>p+'='+(f as {speed?:unknown}).speed).join(',')}`:'∅'; /* the fitted part numbers, OCS cross-connects and configured speeds decide an optic's line rate (A372) */
let runKeyHook:((b:Board,c:Cable)=>string|undefined)|undefined;
/** content key of a cable's whole passive run (every cable and device joined through patch panels) — copper channel length and
    panel compatibility depend on the run, not just the segment */
export const setRunKeyHook=(f:(b:Board,c:Cable)=>string|undefined)=>{runKeyHook=f;};
function linkMemoKey(b:Board,c:Cable):string|undefined{const x=at(b,c.a.device),y=at(b,c.b.device);if(!x||!y)return;if(x.kind==='patch'||y.kind==='patch'||x.modelKey==='polatis-7000n'||y.modelKey==='polatis-7000n'){const rk=runKeyHook?.(b,c);return rk?`run|${c.id}|${rk}`:undefined;}
 return `${c.id}|P${c.polarity??''}|W${c.wiring?JSON.stringify(c.wiring):''}|D${c.dce??''}|M${modSig(x)}/${modSig(y)}|L${(c as {lengthM?:number}).lengthM??''}|${c.type??''}|${c.media}|${c.a.device}:${c.a.port}|${c.b.device}:${c.b.port}|${(c as {lane?:number}).lane??''}|${devFp(x)}|${devFp(y)}${c.media==='copper'?`|${c.lengthM??''}|${x.rack},${x.unit},${x.site??''},${x.zone??''}|${y.rack},${y.unit},${y.site??''},${y.zone??''}|far${x.site&&x.site===y.site?0:(m=>m>90?m:0)(Math.round(Math.hypot(x.x-y.x,x.y-y.y)/40))}`:''}`;} /* map position only matters for a deliberate > 90 m drag (src/path/lengths.ts) */
/** Reach of the optic/cable on a direct cable (m), or undefined when it does not apply (patch runs, untyped cables). */
export function cableReachM(b:Board,c:Cable):{reachM:number;what:string}|undefined{
 const x=at(b,c.a.device),y=at(b,c.b.device);if(!x||!y||!c.type)return;
 if(c.type==='cat8-ethernet')return {reachM:CAT8_REACH_M,what:'Cat8 (25G/40GBASE-T channel)'};
 if(c.media==='copper'&&[portOptic(x,c.a.port),portOptic(y,c.b.port)].includes('T10G')&&[x,y].some((d,i)=>physicalPortForSlot(d,(i?c.b:c.a).port)?.connector!=='RJ45'&&portOptic(d,(i?c.b:c.a).port)==='T10G'))return {reachM:30,what:'10GBASE-T SFP+ module'};
 if(x.kind==='patch'||y.kind==='patch'||x.modelKey==='polatis-7000n'||y.modelKey==='polatis-7000n'||c.media!=='fiber')return;
 const ox=portOptic(x,c.a.port),oy=portOptic(y,c.b.port),fibre=cableFibre(c.type);
 if(c.type.includes('dac')){const r=[ox,oy].map(o=>isQsfpOptic(o)?QSFP_OPTICS[o].reachM:o==='DAC'?5:Infinity);const m=Math.min(...r);return Number.isFinite(m)?{reachM:m,what:cableLabel(c)}:undefined;}
 if(c.type==='qsfp28-aoc')return {reachM:QSFP_OPTICS.AOC100.reachM,what:'100G AOC'};
 const top=(d:Device,p:string,o:string)=>{const ph=physicalPortForSlot(d,p),cls=ph?.connector;const cage=isCageClass(cls)?CAGE_RATE[cls]:Math.max(...(ph?.opticalRates??[10]));const so=isSfpOptic(o)?Math.max(...SFP_OPTICS[o].rates):isQsfpOptic(o)?QSFP_OPTICS[o].rate:cage;return Math.min(cage,so);};
 const rate=Math.min(top(x,c.a.port,ox),top(y,c.b.port,oy),cableLegRate(b,c)??Infinity);
 const rs=[[ox,x,c.a],[oy,y,c.b]].map(([o])=>opticReachOn(o as string,fibre,rate)).filter((v):v is number=>v!==undefined);
 if(!rs.length)return;const m=Math.min(...rs);const s=opticSpec(ox)??opticSpec(oy);
 return {reachM:m,what:`${s?.short??ox}${fibre?` on ${fibre}`:''}`};
}
/** Measured length beyond the optic's/cable's reach: no carrier (path agent sets Cable.lengthM; estimates never decide). */
/** An ordered (explicit) length shorter than the measured run cannot reach: a DAC is a fixed-length SKU. */
export function tooShortProblem(b:Board,c:Cable):string{
 const L=(c as {lengthM?:number}).lengthM;if(L===undefined||!c.type)return '';
 const {lengthM:_l,...rest}=c as Cable&{lengthM?:number};void _l;const need=routeLength(b,rest as Cable).meters;
 return need>L+.05?`${cableLabel(c)} is ${L} m but the run needs ${Math.round(need*10)/10} m — order a longer ${/dac|aoc|aec|stack/.test(c.type)?'SKU (fixed-length cable)':'cord'}.`:'';
}
export function reachProblem(b:Board,c:Cable):string{
 const m=(c as {lengthM?:number}).lengthM;if(m===undefined)return '';
 const r=cableReachM(b,c);if(!r||m<=r.reachM)return '';
 return `${Math.round(m*10)/10} m exceeds the ${r.reachM>=1000?`${r.reachM/1000} km`:`${r.reachM} m`} reach of ${r.what} (no link): ${r.what.startsWith('Cat8')?`Cat8 is a ${CAT8_REACH_M} m channel; use fibre or Cat6A for longer runs`:r.what.includes('DAC')||r.what.includes('AOC')?'use optics and fibre for this distance':`use a longer-reach optic${r.what.includes(' on OM')?' or single-mode fibre':''}`}.`;
}
/** Multi-hop fibre verdict (engine: cassettes, MPO trunks, polarity method, reach, loss budget). Registered by src/net/topology;
    applied on top of the per-cable result so every consumer (port status, DOM, trace, cable panel, CLI) agrees with the engine. */
export type FibreVerdict={up:boolean;reason:string;lossDb?:number;dark?:boolean;crc?:boolean};
let fibreHook:((b:Board,c:Cable)=>FibreVerdict|undefined)|undefined;
export const setFibrePathHook=(f:(b:Board,c:Cable)=>FibreVerdict|undefined)=>{fibreHook=f;};
export const fibrePathVerdict=(b:Board,c:Cable):FibreVerdict|undefined=>fibreHook?.(b,c);
export function linkDetail(b:Board,c:Cable):{up:boolean;reason:string}{const v=linkDetailCached(b,c);if(!v.up||!fibreHook)return v;const f=fibreHook(b,c);if(!f)return v;
 if(!f.up)return {up:false,reason:f.reason};return f.crc?{up:true,reason:`${v.reason} ${f.reason}`}:v;}
function linkDetailCached(b:Board,c:Cable):{up:boolean;reason:string}{const sc=active(b);if(sc){const h=sc.links.get(c);if(h)return h;const v=linkDetailMemo(b,c);sc.links.set(c,v);return v;}return linkDetailMemo(b,c);}
function linkDetailMemo(b:Board,c:Cable){const k=linkMemoKey(b,c);if(!k)return linkDetailRaw(b,c);const h=LINK_MEMO.get(k);if(h)return h;const v=linkDetailRaw(b,c);if(LINK_MEMO.size>20000)LINK_MEMO.clear();LINK_MEMO.set(k,v);return v;}
/* optic line-rate check, installed by net/optlink.ts (keeps this module free of the engine import graph) */
let OPTIC_RATE_HOOK:((b:Board,c:Cable)=>string|undefined)|undefined;
export function setOpticRateHook(f:(b:Board,c:Cable)=>string|undefined){OPTIC_RATE_HOOK=f;}
function linkDetailRaw(b:Board,c:Cable):{up:boolean;reason:string}{
 const local=offlineReason(b,c.a)||offlineReason(b,c.b);
 if(local)return {up:false,reason:local};
 const physical=inspectCableCompatibility(b,c);
 if(physical.problem)return {up:false,reason:physical.problem};
 const channel=copperChannelProblem(b,c)||reachProblem(b,c)||tooShortProblem(b,c);if(channel)return {up:false,reason:channel};
 for(const end of physical.ends){
  if(end===c.a||end===c.b)continue;
  const reason=offlineReason(b,end);
  if(reason)return {up:false,reason};
 }
 {const r=OPTIC_RATE_HOOK?.(b,c);if(r)return {up:false,reason:r};} /* an optic that cannot run at the far end's rate (A372) */
 if(c.type)return {up:true,reason:`${cableLabel(c)} carrier up.`};
 if(physical.material==='copper'&&c.media==='fiber')return {up:true,reason:'Legacy SFP28 DAC twinax carrier up.'};
 return {up:true,reason:c.media==='fiber'?'Optical link carrier up.':'Copper link carrier up.'};
}

export function hardwareCoach(b:Board,d:Device|undefined,slot?:string):{title:string;body:string}{
 if(!d)return {title:'Select or add hardware',body:'Click a device in 2D or 3D to inspect ports, swap supported transceivers, test dual PSUs, and trace live traffic.'};
 if(d.kind==='patch')return {title:'Passive fiber patch panel',body:'Patch panels pass light without retiming or VLAN tagging. Use a continuous OM4 run with SR optics or an OS2 run with LR optics. Copper DAC bypasses patch panels.'};
 const [p1,p2]=psuPair(d);
 if(d.power&&hasDualPsu(d.kind)&&!p1&&!p2)return {title:'Chassis power lost (0/2 PSUs)',body:`${d.name} has both PSU 1 and PSU 2 unseated. Reseat at least one power supply to restore link carrier.`};
 if(!d.power)return {title:'Chassis powered off',body:`${d.name} is switched off. Power it on before testing links: select it → Physical → Power on, or right-click it → Power.`};
 const attached=b.cables.filter(c=>c.a.device===d.id||c.b.device===d.id);
 for(const c of attached){
  const status=linkDetail(b,c);
  if(!status.up)return {title:'Physical link fault detected',body:status.reason+' Run Path check after correcting the link.'};
 }
 if(hasDualPsu(d.kind)&&(p1!==p2))return {title:'Degraded PSU redundancy (1/2)',body:`${d.name} stays online on ${p1?'PSU 1':'PSU 2'}, but N+1 protection is lost. Reseat ${p1?'PSU 2':'PSU 1'} to restore full redundancy.`};
 if(d.pulledFan)return {title:`Fan tray ${d.pulledFan} unseated`,body:`${d.name} continues forwarding with degraded cooling airflow. Reseat Fan tray ${d.pulledFan} after inspection.`};
 if(slot&&slot.startsWith('Fo'))return {title:`${slot} · ${portTransceiverLabel(d,slot)}`,body:`${endpointConnectorText(d,slot)}. Match SR with OM4 or LR with OS2 where supported; DAC is copper twinax for 25 Gb/s SFP28-capable slots only. QSFP cages take CWDM4/FR4 on duplex LC OS2, SR4 on MPO-12 OM4, PSM4/DR4 on MPO-12 OS2, or a QSFP DAC of the cage's speed.`};
 return {title:`${d.name} healthy`,body:attached.length?`${attached.length} attached cable${attached.length===1?'':'s'} with active carrier. Open Path check to watch frames cross the lab.`:'All seated modules nominal. Connect copper or fiber ports: pick a cable from the tray (Connect) and click two ports.'};
}

/** Optics the picker should offer for one port: QSFP-family modules that fit a QSFP cage, else the SFP set. */
export function opticsForPort(d:Device,port:string):OpticKind[]{
 const c=physicalPortForSlot(d,port)?.connector;
 if(isCageClass(c))return [...QSFP_OPTIC_KEYS.filter(o=>opticFitsCage(o,c)),'empty'];
 // Only pluggable cages take optics: RJ-45 jacks, stack ports, PON, LC adapters and management/USB ports never do.
 if(c!=='SFP'&&c!=='SFP+'&&c!=='SFP28'&&c!=='SFP56')return [];
 // SR/LR run at any rate the cage supports; LX/ZX are 1G-only, ER/ZR 10G-only.
 const rates=physicalPortForSlot(d,port)?.opticalRates??[];
 const fixed=(['LX','ZX','ER','ZR','CWDM10','CWDM25','DWDM10T','DWDM25T','BX25-U','BX25-D','T1G','T10G','GPON-OLT','GPON-ONT','XGSPON-OLT','XGSPON-ONU'] as const).filter(o=>SFP_OPTICS[o].rates.some(r=>rates.includes(r)));
 return ['SR','LR',...fixed,'DAC','empty'];
}

/** English article for a word or acronym read aloud ("an SR", "an LR", "a T10G", "an 800G", "a DAC"). */
export function article(word:string):'a'|'an'{
 const w=word.trim();if(!w)return 'a';
 // acronyms / leading digits are spoken letter by letter or as numbers
 if(/^[A-Z0-9][A-Z0-9-]*$/.test(w.split(/\s/)[0])){const f=w[0];if(/[0-9]/.test(f))return /^(8|11|18)/.test(w)?'an':'a';return 'AEFHILMNORSX'.includes(f)?'an':'a';}
 return /^[aeiou]/i.test(w)?'an':'a';
}
/** What plugging a cable seats in a cage, in words: "an SR optic", "a T10G copper transceiver (10GBASE-T)", "the DAC plug". */
export function seatedPhrase(optic:string):string{
 if(optic==='DAC'||/^DAC/.test(optic))return 'the DAC plug';
 if(optic==='T10G')return 'a 10GBASE-T copper transceiver (SFP+)';
 if(optic==='T1G')return 'a 1000BASE-T copper transceiver (SFP)';
 if(/^AEC/.test(optic))return 'the AEC plug';if(/^AOC/.test(optic))return 'the AOC plug';
 const short=((transceivers as Record<string,{short?:string}>)[optic]?.short??optic).split(' · ')[0];
 return `${article(short)} ${short} optic`;
}
