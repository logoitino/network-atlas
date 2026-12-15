/* Packet Tracer cable kinds ↔ Network Atlas cable types. PT kinds are matched by name (the file spells them as
   e.g. eStraightThrough / Copper Straight-Through / straight), so the mapping is forgiving. */
import type {CableType} from '../../cabling.ts';

export type CableMap={/** Serial links: the PT FROM end is the DCE (eSerialDCE) or the TO end is (eSerialDTE). */dceFrom?:boolean;type?:CableType;/** Further candidates tried in order when the ports do not take `type` (fibre: OM4, OS2, MPO, DAC …). */alt?:CableType[];status:'exact'|'replaced'|'dropped';note?:string};
const FIBRE_ALT:CableType[]=['os2-lc-lc','om3-lc-lc','os2-sc-apc','mpo12-om4','mpo12-om4-apc','mpo12-os2','qsfp28-dac','sfp28-dac','qsfpdd-dac'];
/** PT cable → our cable. Serial / phone / coax / octal / USB links have no simulated equivalent yet (placeholder: dropped). */
export function mapPtCable(pt:string,atlas?:string):CableMap{
 if(atlas&&/^[a-z0-9-]+$/.test(atlas)){const base=mapPtCable(pt);if(base.status!=='dropped'||/console/.test(atlas))return {type:atlas as CableType,alt:[...(base.type?[base.type]:[]),...(base.alt??[])],status:'exact',...(base.dceFrom!==undefined?{dceFrom:base.dceFrom}:{})};}
 const k=pt.toLowerCase().replace(/[^a-z]/g,'');
 if(/straight|copper$|^ecopper$|auto/.test(k)&&!/cross/.test(k))return {type:'cat6-ethernet',status:'replaced',note:'Copper straight-through → Cat6 (auto-MDIX)'};
 if(/cross/.test(k))return {type:'cat6-ethernet',status:'replaced',note:'Copper cross-over → Cat6 (every modelled port is auto-MDIX)'};
 if(/fib|fiber|fibre|optic/.test(k))return {type:'om4-lc-lc',alt:FIBRE_ALT,status:'replaced',note:'Fibre → OM4 LC duplex multimode (single-mode / MPO / DAC when the ports need it)'};
 if(/console|rollover/.test(k))return {type:'console-rollover',status:'exact',note:'Console rollover cable'};
 if(/serial|dce|dte/.test(k))return {type:'serial-v35',status:'replaced',dceFrom:!/dte/.test(k),note:`Serial ${/dte/.test(k)?'DTE':'DCE'} cable → V.35 smart-serial (C8300 + NIM-2T; DCE on the ${/dte/.test(k)?'far':'first'} end)`};
 if(/phone/.test(k))return {status:'dropped',note:'Telephone (RJ-11) cable: not simulated.'};
 if(/coax/.test(k))return {status:'dropped',note:'Coaxial cable: not simulated.'};
 if(/octal/.test(k))return {status:'dropped',note:'Octal console cable: not simulated.'};
 if(/usb/.test(k))return {status:'dropped',note:'USB cable: not simulated.'};
 if(/wireless/.test(k))return {status:'dropped',note:'Wireless association is configured with SSIDs, not drawn as a cable.'};
 return {type:'cat6-ethernet',status:'replaced',note:`Unknown PT cable "${pt||'(none)'}" → Cat6`};
}
/** Our cable → the PT kind written on export (copper between like devices is cross-over, as PT expects). */
export function ptCableFor(type:CableType|undefined,media:string,like:boolean):{pt:string;note?:string}{
 if(type==='serial-v35'||type==='serial-ss-2626x')return {pt:'eSerialDCE'};
 if(media==='console'||/^console/.test(String(type)))return {pt:'eConsole'};
 if(media==='copper')return {pt:like?'eCrossOver':'eStraightThrough'};
 if(/dac|aoc|aec/.test(String(type)))return {pt:'eFiber',note:`${type} exported as fibre (PT has no direct-attach copper)`};
 return {pt:'eFiber'};
}
