/* v42: the module actually seated in a cage, as the NOS reads it from the EEPROM — part number, vendor name, serial, revision —
   from Device.opticPn (opticsCatalog) when the learner picked a specific part, else the host's default coded part. One source for
   `show inventory`, `show interfaces transceiver detail`, EOS `show inventory`, Junos `show chassis hardware`. */
import {portMedium,type Device} from '../board.ts';
import {portOptic} from '../hardware.ts';
import {moduleByPn,opticType,hostBrand,type Brand,type OpticModule} from '../opticsCatalog.ts';
import {panelSpec} from '../panels.ts';
import {transceiverPid} from '../specs/index.ts';
import {hash} from '../portTelemetry.ts';

/** The vendor-name field real modules carry in their EEPROM (what `show … transceiver` prints). */
const EEPROM:Record<Brand,string>={'Cisco':'CISCO-FINISAR','Arista':'Arista Networks','Juniper':'JUNIPER-FINISAR','NVIDIA':'Mellanox','HPE Aruba':'Aruba','Coherent (Finisar)':'FINISAR CORP.','Innolight':'INNOLIGHT','Eoptolink':'EOPTOLINK','Generic MSA':'OEM'};
const SN_PREFIX:Record<Brand,string>={'Cisco':'FNS','Arista':'XKT','Juniper':'1AC','NVIDIA':'MT','HPE Aruba':'CN','Coherent (Finisar)':'FW','Innolight':'INK','Eoptolink':'EOL','Generic MSA':'G'};
export type SeatedOptic={pn:string;vendor:string;brand?:Brand;serial:string;rev:string;descr:string;module?:OpticModule;/** module brand differs from the host's */thirdParty:boolean};
/** The seated module of a fiber cage, or undefined when the cage is empty / the port is copper. */
export function seatedOptic(d:Device,p:string):SeatedOptic|undefined{if(portMedium(d,p)!=='fiber')return;const o=String(portOptic(d,p));if(!o||o==='empty')return;
 const hb=hostBrand(panelSpec(d).brand??'');const pn=d.opticPn?.[p];const mod=pn?moduleByPn(pn):undefined;
 const serial=(prefix:string)=>`${prefix}${(hash(d.id+p+'xcvr')%900000+100000)}${String.fromCharCode(65+hash(d.id+p)%26)}`;
 if(mod){const t=opticType(mod.type);return {pn:mod.pn,vendor:EEPROM[mod.brand],brand:mod.brand,serial:serial(SN_PREFIX[mod.brand]),rev:String(1+hash(d.id+p+'rev')%3).padStart(2,'0'),descr:t?.standard??mod.type,module:mod,thirdParty:Boolean(hb&&mod.brand!==hb)};}
 const t=transceiverPid(d,p);if(!t)return;const b:Brand=hb??'Generic MSA';
 return {pn:t.pid,vendor:EEPROM[b],brand:b,serial:serial(SN_PREFIX[b]),rev:'01',descr:t.descr,thirdParty:false};}
