/* v40: 3D cable interaction — the view model behind the cable card and its actions (pure; the 3D scenes and the
   Builder share it). Hover a cable → cableView(); actions return a new board or a refusal reason, never throw. */
import type {Board,Cable,Endpoint} from './board.ts';
import {at,carrier} from './board.ts';
import {linkDetail as linkDetailOf} from './hardware.ts';
import {CABLE_TYPES,type CableType,cableEndLabels} from './cabling.ts';
import {portDisplayName} from './portNames.ts';
import {cableLength} from './path/lengths.ts';
import {acceptsCable,plugCable} from './liveGuide.ts';
import {patchPartner} from './panels.ts';
import {isMpoTrunk,BREAKOUT,breakoutHead} from './cabling.ts';
import {cableFibre} from './optics.ts';

export type CableEndView={end:'a'|'b';device:string;deviceName:string;port:string;name:string;short:string;panel:boolean};
export type CableView={id:string;type?:CableType;typeLabel:string;media:Cable['media'];lengthM:number;lengthBasis:string;estimated:boolean;
 ends:[CableEndView,CableEndView];label:string;labelSet:boolean;printed:[string,string];up:boolean;reason:string;
 /** the full patched path end to end, device:port hops through patch panels (both directions from this cable) */path:string[];
 /** cable types both ends accept, current first */types:CableType[];
 /** v42: MPO trunk build "MPO-12 trunk · Type B · female/female · OM4"; breakout "1 × QSFP-DD → 4 legs (leg 2 of 4)" */mpo?:string;breakout?:string};

const endView=(b:Board,e:Endpoint,end:'a'|'b'):CableEndView=>{const d=at(b,e.device);return {end,device:e.device,deviceName:d?.name??e.device,port:e.port,
 name:d?portDisplayName(d,e.port,'long'):e.port,short:d?portDisplayName(d,e.port,'short'):e.port,panel:d?.kind==='patch'};};

const same=(x:Endpoint,y:Endpoint)=>x.device===y.device&&x.port===y.port;
const cableAtEnd=(b:Board,e:Endpoint)=>b.cables.find(c=>same(c.a,e)||same(c.b,e));
const other=(c:Cable,e:Endpoint)=>same(c.a,e)?c.b:c.a;

/** Walk outward from one end through patch panels (front ↔ rear partner) to the first active port. */
function walk(b:Board,from:Endpoint,via:Cable):string[]{
 const hops:string[]=[];let cur=from,c:Cable|undefined=via;
 for(let i=0;i<8;i++){const d=at(b,cur.device);if(!d||d.kind!=='patch')break;const pp=patchPartner(cur.port);if(!pp)break;const nx={device:d.id,port:pp};
  hops.push(`${d.name}:${portDisplayName(d,pp,'label')}`);c=b.cables.find(x=>x!==c&&(same(x.a,nx)||same(x.b,nx)));if(!c)break;cur=other(c,nx);const od=at(b,cur.device);hops.push(od?`${od.name}:${portDisplayName(od,cur.port,'label')}`:cur.port);}
 return hops;
}

/** "MPO-12 trunk · Type B · female/female · OM4" (TIA-568.3-D polarity; gender a-end/b-end; fibre grade). */
export function mpoLine(c:Cable):string|undefined{
 if(!isMpoTrunk(c.type))return;const n=/mpo16/.test(c.type!)?16:/mpo24/.test(c.type!)?24:12,pol=c.polarity??'B',g=c.mpoGender??'FF',gw=(x:string)=>x==='M'?'male (pinned)':'female';
 return `MPO-${n} trunk · Type ${pol} · ${gw(g[0])}/${gw(g[1])} · ${cableFibre(c.type)??(/os2/.test(c.type!)?'OS2':'OM4')}${/os2/.test(c.type!)?' · APC':''}`;
}
/** Breakout description for one leg: "QSFP-DD head → 4 legs · leg 2 of 4". */
export function breakoutLine(b:Board,c:Cable):string|undefined{
 const bo=c.type?BREAKOUT[c.type]:undefined;if(!bo)return;const h=breakoutHead(b,c);const n=b.cables.filter(x=>x.type===c.type&&h&&((x.a.device===h.device&&x.a.port===h.port)||(x.b.device===h.device&&x.b.port===h.port))).length;
 return `${bo.head.join('/')} head → ${bo.legs} × ${bo.leg.join('/')} legs at ${bo.legRate}G · leg ${c.lane??1} of ${bo.legs}${n<bo.legs?` (${n} plugged)`:''}`;
}
export function cableView(b:Board,id:string):CableView|undefined{
 const c=b.cables.find(x=>x.id===id);if(!c)return;
 const A=endView(b,c.a,'a'),B=endView(b,c.b,'b'),L=cableLength(b,c),ld=linkDetailOf(b,c),printed=cableEndLabels(b,c) as [string,string];
 const left=walk(b,c.a,c).reverse(),right=walk(b,c.b,c);
 const path=[...left,`${A.deviceName}:${A.short}`,`${B.deviceName}:${B.short}`,...right];
 const all=Object.keys(CABLE_TYPES) as CableType[];
 const rest={...b,cables:b.cables.filter(x=>x!==c)}; // the ports as if this cable were out (they are not 'occupied' by it)
 const fits=all.filter(t=>t===c.type||(acceptsCable(rest,c.a,t).ok&&acceptsCable(rest,c.b,t).ok));
 const types=c.type?[c.type,...fits.filter(t=>t!==c.type)]:fits;
 return {id:c.id,type:c.type,typeLabel:c.type?CABLE_TYPES[c.type].label:c.media==='fiber'?'Fiber patch cord':'Copper patch cord',media:c.media,
  lengthM:Math.round(L.meters*10)/10,lengthBasis:L.basis,estimated:Boolean((L as {estimated?:boolean}).estimated),ends:[A,B],label:c.label??printed[0],labelSet:Boolean(c.label),printed,
  up:carrier(b,c),reason:ld.reason,path,types,...(mpoLine(c)?{mpo:mpoLine(c)}:{}),...(breakoutLine(b,c)?{breakout:breakoutLine(b,c)}:{})};
}

export type CableAction={kind:'unplug';end?:'a'|'b'}|{kind:'type';type:CableType}|{kind:'label';label:string}|{kind:'replug';end:'a'|'b';to:Endpoint}|{kind:'trace'};
export type CableResult={board?:Board;reason:string;/** after unplugging one end: the end still plugged (the cord hangs from it) */held?:Endpoint};

/** Apply a cable-card action. Unplugging one end frees the link (the other end keeps the cord, reported as `held`). */
export function applyCableAction(b:Board,id:string,act:CableAction):CableResult{
 const c=b.cables.find(x=>x.id===id);if(!c)return {reason:'That cable is no longer on the board.'};
 const rest={...b,cables:b.cables.filter(x=>x.id!==id)};
 const nm=(e:Endpoint)=>{const d=at(b,e.device);return d?`${d.name}:${portDisplayName(d,e.port,'short')}`:e.port;};
 switch(act.kind){
  case 'trace':return {board:b,reason:`Tracing ${nm(c.a)} ↔ ${nm(c.b)}.`};
  case 'unplug':{if(!act.end)return {board:rest,reason:`Unplugged ${nm(c.a)} ↔ ${nm(c.b)}.`};const held=act.end==='a'?c.b:c.a;return {board:rest,held,reason:`Unplugged the ${nm(act.end==='a'?c.a:c.b)} end; the cord still hangs from ${nm(held)}.`};}
  case 'label':{const t=act.label.trim().slice(0,80);return {board:{...b,cables:b.cables.map(x=>x.id===id?(t?{...x,label:t}:(()=>{const {label:_l,...r}=x;void _l;return r;})()):x)},reason:t?`Label set: ${t}`:'Label cleared (the printed TIA-606 label is used).'};}
  case 'type':{if(act.type===c.type)return {board:b,reason:'Same cable type.'};
   for(const e of [c.a,c.b]){const ok=acceptsCable(rest,e,act.type);if(!ok.ok)return {reason:`${CABLE_TYPES[act.type].label} does not fit ${nm(e)}: ${ok.reason}`};}
   const r=plugCable(rest,c.a,c.b,act.type);if(!r.board)return {reason:r.reason};
   // keep the cable's identity, label and routing metadata; only the type (and anything plugCable seated) changes
   const nc=r.board.cables.find(x=>!rest.cables.includes(x));
   return {board:{...r.board,cables:r.board.cables.map(x=>x===nc?{...c,type:act.type,media:nc.media}:x)},reason:`Swapped to ${CABLE_TYPES[act.type].label}.${r.seated.length?` Seated ${r.seated.join(', ')}.`:''}`};}
  case 'replug':{const keep=act.end==='a'?c.b:c.a,from=act.end==='a'?c.a:c.b;if(same(act.to,from))return {board:b,reason:'Already plugged there.'};
   if(same(act.to,keep))return {reason:'A cable cannot loop back into its own other end.'};
   if(cableAtEnd(rest,act.to))return {reason:`${nm(act.to)} already has a cable.`};
   const t=c.type;if(!t)return {reason:'Pick a cable type first.'};
   const ok=acceptsCable(rest,act.to,t);if(!ok.ok)return {reason:`${CABLE_TYPES[t].label} does not fit ${nm(act.to)}: ${ok.reason}`};
   const r=act.end==='a'?plugCable(rest,act.to,keep,t):plugCable(rest,keep,act.to,t);if(!r.board)return {reason:r.reason};
   const nc=r.board.cables.find(x=>!rest.cables.includes(x));
   return {board:{...r.board,cables:r.board.cables.map(x=>x===nc?{...c,a:act.end==='a'?act.to:c.a,b:act.end==='b'?act.to:c.b,media:nc.media}:x)},reason:`Moved the ${nm(from)} end to ${nm(act.to)}.`};}
 }
}
