/* v40: 3D cable interaction — the view model behind the cable card and its actions (pure; the 3D scenes and the
   Builder share it). Hover a cable → cableView(); actions return a new board or a refusal reason, never throw. */
import type {FitNeed} from './fitting.ts';
import type {Board,Cable,Endpoint} from './board.ts';
import {at,carrier} from './board.ts';
import {linkDetail as linkDetailOf} from './hardware.ts';
import {CABLE_TYPES,type CableType,cableEndLabels} from './cabling.ts';
import {portDisplayName} from './portNames.ts';
import {cableLength} from './path/lengths.ts';
import {acceptsCable,plugCable} from './liveGuide.ts';
import {patchPartner} from './panels.ts';
import {isMpoTrunk,BREAKOUT,breakoutHead,cableLegRate} from './cabling.ts';
import {cableFibre} from './optics.ts';
import {servicePort,serviceProblem,plugService,unplugService,syncPowerFeeds,isPdu} from './service.ts';

export type CableEndView={end:'a'|'b';device:string;deviceName:string;port:string;name:string;short:string;panel:boolean};
export type CableView={id:string;type?:CableType;typeLabel:string;media:Cable['media'];lengthM:number;lengthBasis:string;estimated:boolean;
 statusLabel?:string;ends:[CableEndView,CableEndView];label:string;labelSet:boolean;printed:[string,string];up:boolean;reason:string;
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
 return `${bo.head.join('/')} head → ${bo.legs} × ${bo.leg.join('/')} legs at ${cableLegRate(b,c)??bo.legRate}G · leg ${c.lane??1} of ${bo.legs}${n<bo.legs?` (${n} plugged)`:''}`;
}
export function cableView(b:Board,id:string):CableView|undefined{
 const c=b.cables.find(x=>x.id===id)??b.serviceCables?.find(x=>x.id===id);if(!c)return;
 if(c.media==='console'||c.media==='power')return serviceCableView(b,c);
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

/** Service cords have physical sockets and feed state, rather than Ethernet carrier or patch-panel walks. */
function serviceCableView(b:Board,c:Cable):CableView{
 const A=endView(b,c.a,'a'),B=endView(b,c.b,'b'),L=cableLength(b,c),printed=cableEndLabels(b,c),rest={...b,serviceCables:(b.serviceCables??[]).filter(x=>x.id!==c.id)};
 const devices=[at(b,c.a.device),at(b,c.b.device)],sockets=devices.map((d,i)=>servicePort(d,i?c.b.port:c.a.port));
 let reason=devices.some(d=>!d)?'A cable endpoint is no longer on the board.':sockets.some(p=>!p)?'A cable endpoint is not a service socket.':c.type?serviceProblem(rest,c.a,c.b,c.type):'';
 let statusLabel=reason?'Disconnected':'Connected';
 if(!reason&&c.media==='power'){const outlet=sockets.findIndex(p=>p?.kind==='outlet'),pdu=devices[outlet];if(outlet<0||!pdu||!isPdu(pdu)){reason='A power cord needs a rack PDU outlet.';statusLabel='Disconnected';}else if(!pdu.power){reason=`${pdu.name} has no power; its outlet is not supplying this cord.`;statusLabel='No power';}}
 const all=Object.keys(CABLE_TYPES) as CableType[],fits=all.filter(t=>t===c.type||!serviceProblem(rest,c.a,c.b,t)),types=c.type?[c.type,...fits.filter(t=>t!==c.type)]:fits;
 return {id:c.id,type:c.type,typeLabel:c.type?CABLE_TYPES[c.type].label:c.media==='power'?'Power cord':'Console cable',media:c.media,lengthM:Math.round(L.meters*10)/10,lengthBasis:L.basis,estimated:Boolean(L.estimated),ends:[A,B],label:c.label??printed[0],labelSet:Boolean(c.label),printed,up:!reason,reason,statusLabel,path:[`${A.deviceName}:${A.short}`,`${B.deviceName}:${B.short}`],types};
}

export type CableAction={kind:'unplug';end?:'a'|'b'}|{kind:'type';type:CableType}|{kind:'label';label:string}|{kind:'replug';end:'a'|'b';to:Endpoint}|{kind:'trace'};
export type CableResult={/** Manual fitting: the module this end needs before the cable goes in. */need?:FitNeed;board?:Board;reason:string;/** after unplugging one end: the end still plugged (the cord hangs from it) */held?:Endpoint};

/** Apply a cable-card action. Unplugging one end frees the link (the other end keeps the cord, reported as `held`). */
/** `plug` is how an end goes in: plugCable fits the modules itself, manualPlug (fitting.ts) refuses and names the module needed. */
export function applyCableAction(b:Board,id:string,act:CableAction,plug:(b:Board,a:Endpoint,z:Endpoint,t:CableType)=>ReturnType<typeof plugCable>&{need?:FitNeed}=plugCable):CableResult{
 const c=b.cables.find(x=>x.id===id)??b.serviceCables?.find(x=>x.id===id);if(!c)return {reason:'That cable is no longer on the board.'};
 if(c.media==='console'||c.media==='power')return applyServiceAction(b,c,act);
 const rest={...b,cables:b.cables.filter(x=>x.id!==id)};
 const nm=(e:Endpoint)=>{const d=at(b,e.device);return d?`${d.name}:${portDisplayName(d,e.port,'short')}`:e.port;};
 switch(act.kind){
  case 'trace':return {board:b,reason:`Tracing ${nm(c.a)} ↔ ${nm(c.b)}.`};
  case 'unplug':{if(!act.end)return {board:rest,reason:`Unplugged ${nm(c.a)} ↔ ${nm(c.b)}.`};const held=act.end==='a'?c.b:c.a;return {board:rest,held,reason:`Unplugged the ${nm(act.end==='a'?c.a:c.b)} end; the cord still hangs from ${nm(held)}.`};}
  case 'label':{const t=act.label.trim().slice(0,80);return {board:{...b,cables:b.cables.map(x=>x.id===id?(t?{...x,label:t}:(()=>{const {label:_l,...r}=x;void _l;return r;})()):x)},reason:t?`Label set: ${t}`:'Label cleared (the printed TIA-606 label is used).'};}
  case 'type':{if(act.type===c.type)return {board:b,reason:'Same cable type.'};
   for(const e of [c.a,c.b]){const ok=acceptsCable(rest,e,act.type);if(!ok.ok)return {reason:`${CABLE_TYPES[act.type].label} does not fit ${nm(e)}: ${ok.reason}`};}
   const r=plug(rest,c.a,c.b,act.type);if(!r.board)return {reason:r.reason};
   // keep the cable's identity, label and routing metadata; only the type (and anything plugCable seated) changes
   const nc=r.board.cables.find(x=>!rest.cables.includes(x));
   return {board:{...r.board,cables:r.board.cables.map(x=>x===nc?{...c,type:act.type,media:nc.media}:x)},reason:`Swapped to ${CABLE_TYPES[act.type].label}.${r.seated.length?` Seated ${r.seated.join(', ')}.`:''}`};}
  case 'replug':{const keep=act.end==='a'?c.b:c.a,from=act.end==='a'?c.a:c.b;if(same(act.to,from))return {board:b,reason:'Already plugged there.'};
   if(same(act.to,keep))return {reason:'A cable cannot loop back into its own other end.'};
   if(cableAtEnd(rest,act.to))return {reason:`${nm(act.to)} already has a cable.`};
   const t=c.type;if(!t)return {reason:'Pick a cable type first.'};
   const ok=acceptsCable(rest,act.to,t);if(!ok.ok)return {reason:`${CABLE_TYPES[t].label} does not fit ${nm(act.to)}: ${ok.reason}`};
   const r=act.end==='a'?plug(rest,act.to,keep,t):plug(rest,keep,act.to,t);if(!r.board)return {reason:r.reason,...(r.need?{need:r.need}:{})};
   const nc=r.board.cables.find(x=>!rest.cables.includes(x));
   return {board:{...r.board,cables:r.board.cables.map(x=>x===nc?{...c,a:act.end==='a'?act.to:c.a,b:act.end==='b'?act.to:c.b,media:nc.media}:x)},reason:`Moved the ${nm(from)} end to ${nm(act.to)}.`};}
 }
}


/** Service actions retain the original cord record; plugService performs connector/occupancy validation and feed synchronization. */
function applyServiceAction(b:Board,c:Cable,act:CableAction):CableResult{
 const nm=(e:Endpoint)=>{const d=at(b,e.device);return d?`${d.name}:${portDisplayName(d,e.port,'short')}`:e.port;};
 if(act.kind==='trace')return {board:b,reason:`Tracing ${nm(c.a)} ↔ ${nm(c.b)}.`};
 if(act.kind==='label'){const label=act.label.trim().slice(0,80),next={...c};if(label)next.label=label;else delete next.label;return {board:{...b,serviceCables:(b.serviceCables??[]).map(x=>x.id===c.id?next:x)},reason:label?`Label set: ${label}`:'Label cleared (the printed TIA-606 label is used).'};}
 if(act.kind==='unplug'){const board=unplugService(b,c.id);if(!act.end)return {board,reason:`Unplugged ${nm(c.a)} ↔ ${nm(c.b)}.`};const held=act.end==='a'?c.b:c.a;return {board,held,reason:`Unplugged the ${nm(act.end==='a'?c.a:c.b)} end; the cord still hangs from ${nm(held)}.`};}
 if(act.kind==='type'&&act.type===c.type)return {board:b,reason:'Same cable type.'};
 if(act.kind==='replug'){const from=act.end==='a'?c.a:c.b,keep=act.end==='a'?c.b:c.a;if(same(act.to,from))return {board:b,reason:'Already plugged there.'};if(same(act.to,keep))return {reason:'A cable cannot loop back into its own other end.'};}
 const type=act.kind==='type'?act.type:c.type;if(!type)return {reason:'Pick a cable type first.'};
 const a=act.kind==='replug'&&act.end==='a'?act.to:c.a,z=act.kind==='replug'&&act.end==='b'?act.to:c.b,rest=unplugService(b,c.id),r=plugService(rest,a,z,type);if(!r.board||!r.cable)return {reason:r.reason};
 const next={...c,a,b:z,type,media:r.cable.media},board=syncPowerFeeds({...r.board,serviceCables:(r.board.serviceCables??[]).map(x=>x.id===r.cable!.id?next:x)});
 return {board,reason:act.kind==='type'?`Swapped to ${CABLE_TYPES[type].label}.`:`Moved the ${nm(act.end==='a'?c.a:c.b)} end to ${nm(act.to)}.`};
}

/** Reconnecting a carried cord seats the same labelled cable, while retaining any device changes made by plugCable. */
export function reconnectCarriedCable(before:Board,connected:Board,original:Cable,held:Endpoint):Board{
 if([...before.cables,...(before.serviceCables??[])].some(c=>c.id===original.id))return connected;
 const heldA=same(held,original.a),heldB=same(held,original.b);if(!heldA&&!heldB)return connected;
 const service=original.media==='power'||original.media==='console',prior=service?before.serviceCables??[]:before.cables,cords=service?connected.serviceCables??[]:connected.cables,ids=new Set(prior.map(c=>c.id));
 const added=cords.find(c=>!ids.has(c.id)&&(same(c.a,held)||same(c.b,held)));if(!added)return connected;
 const far=same(added.a,held)?added.b:added.a,restored:Cable={...original,a:heldA?original.a:far,b:heldA?far:original.b,type:added.type,media:added.media},next=cords.map(c=>c===added?restored:c);
 return service?{...connected,serviceCables:next}:{...connected,cables:next};
}
