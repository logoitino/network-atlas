/* Packet Tracer cable kinds ↔ Network Atlas cable types. PT kinds are matched by name (the file spells them as
   e.g. eStraightThrough / Copper Straight-Through / straight), so the mapping is forgiving. */
import type {CableType} from '../../cabling.ts';

export type CableMap={type?:CableType;status:'exact'|'replaced'|'dropped';note?:string};
/** PT cable → our cable. Serial / phone / coax / octal / USB links have no simulated equivalent yet (placeholder: dropped). */
export function mapPtCable(pt:string):CableMap{
 const k=pt.toLowerCase().replace(/[^a-z]/g,'');
 if(/straight|copper$|^ecopper$|auto/.test(k)&&!/cross/.test(k))return {type:'cat6-ethernet',status:'replaced',note:'Copper straight-through → Cat6 (auto-MDIX)'};
 if(/cross/.test(k))return {type:'cat6-ethernet',status:'replaced',note:'Copper cross-over → Cat6 (every modelled port is auto-MDIX)'};
 if(/fib|fiber|fibre|optic/.test(k))return {type:'om4-lc-lc',status:'replaced',note:'Fibre → OM4 LC duplex multimode'};
 if(/console|rollover/.test(k))return {type:'console-rollover',status:'exact',note:'Console rollover cable'};
 if(/serial|dce|dte/.test(k))return {status:'dropped',note:'Serial WAN link: not simulated in Network Atlas (no serial interfaces) — reconnect with Ethernet or fibre.'};
 if(/phone/.test(k))return {status:'dropped',note:'Telephone (RJ-11) cable: not simulated.'};
 if(/coax/.test(k))return {status:'dropped',note:'Coaxial cable: not simulated.'};
 if(/octal/.test(k))return {status:'dropped',note:'Octal console cable: not simulated.'};
 if(/usb/.test(k))return {status:'dropped',note:'USB cable: not simulated.'};
 if(/wireless/.test(k))return {status:'dropped',note:'Wireless association is configured with SSIDs, not drawn as a cable.'};
 return {type:'cat6-ethernet',status:'replaced',note:`Unknown PT cable "${pt||'(none)'}" → Cat6`};
}
/** Our cable → the PT kind written on export (copper between like devices is cross-over, as PT expects). */
export function ptCableFor(type:CableType|undefined,media:string,like:boolean):{pt:string;note?:string}{
 if(media==='console'||/^console/.test(String(type)))return {pt:'eConsole'};
 if(media==='copper')return {pt:like?'eCrossOver':'eStraightThrough'};
 if(/dac|aoc|aec/.test(String(type)))return {pt:'eFiber',note:`${type} exported as fibre (PT has no direct-attach copper)`};
 return {pt:'eFiber'};
}
