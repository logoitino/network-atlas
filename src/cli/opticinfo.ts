/* v42: the module seated in a cage as the NOS reads it from the EEPROM — part number, vendor, serial, revision. Single source:
   the engine's portDetail(...).transceiver (per slot via opticsCatalog slotModule + Device.opticPn), so `show inventory`,
   `show interfaces transceiver`, EOS `show inventory` / `transceiver hardware` and Junos `show chassis hardware` agree with the
   port card. */
import {blank,type Board,type Device} from '../board.ts';
import {moduleByPn,opticType,hostBrand,type Brand,type OpticModule} from '../opticsCatalog.ts';
import {panelSpec} from '../panels.ts';
import {portDetail} from '../net/portDetail.ts';

export type SeatedOptic={pn:string;vendor:string;brand?:Brand;serial:string;rev:string;descr:string;/** catalogue module (set when the PN is a catalogued part) */module?:OpticModule;/** the learner picked this part (Device.opticPn) */chosen:boolean;/** module brand differs from the host's */thirdParty:boolean};
/** The seated module of a cage (from the engine's port detail), or undefined when the cage is empty / the port is copper. */
export function seatedOptic(d:Device,p:string,b?:Board):SeatedOptic|undefined{let t;try{t=portDetail(b&&b.devices.some(x=>x.id===d.id)?b:{...blank(),devices:[d]},undefined,d.id,p)?.transceiver;}catch{t=undefined;}
 if(!t?.present)return;const mod=moduleByPn(t.pn);const hb=hostBrand(panelSpec(d).brand??'');
 return {pn:t.pn,vendor:t.vendor,...(mod?{brand:mod.brand,module:mod}:{}),serial:t.sn,rev:t.rev,descr:mod?(opticType(mod.type)?.standard??mod.type):t.type,chosen:Boolean(d.opticPn?.[p]),thirdParty:Boolean(hb&&mod&&mod.brand!==hb)};}

import {xcvrFactsByPn,type XcvrFacts} from './xcvrfacts.ts';
export {xcvrFactsByPn};
/** EEPROM facts for the module seated in a cage (see xcvrfacts.ts) */
export function xcvrFacts(d:Device,p:string,b?:Board):XcvrFacts|undefined{const so=seatedOptic(d,p,b);return so?.module?xcvrFactsByPn(so.module.pn):undefined;}
