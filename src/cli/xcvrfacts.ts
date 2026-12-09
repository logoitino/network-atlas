/* v43: what a NOS prints from a module's EEPROM, from the optics catalogue: type, nominal per-lane bitrate, lanes and the
   supported link length per medium (OS2 / OM3 / OM4 / OM5 / twinax). Leaf module (catalogue only) so pure renderers can use it. */
import {moduleByPn,opticType} from '../opticsCatalog.ts';
export type XcvrFacts={type:string;lanes:number;laneMbps:number;speedG:number;reach:{medium:string;text:string;m:number}[];wavelengthNm?:number};
const FIBRE_TXT:Record<string,string>={OS2:'9/125um fiber',OM3:'50/125um OM3 fiber',OM4:'50/125um OM4 fiber',OM5:'50/125um OM5 fiber',twinax:'copper (twinax)',copper:'copper'};
export function xcvrFactsByPn(pn:string):XcvrFacts|undefined{const m=moduleByPn(pn);const t=m?opticType(m.type):undefined;if(!t)return;
 const reach=Object.entries(t.reach).filter(([,v])=>typeof v==='number'&&v>0).map(([k,v])=>({medium:k,m:v as number,text:`${FIBRE_TXT[k]??k} is ${(v as number)>=1000?`${+((v as number)/1000).toFixed(1)} km`:`${v} m`}`}));
 return {type:t.id,lanes:t.lanes.n,laneMbps:Math.round(t.lanes.gbps*10)*100,speedG:t.speedG,reach,...(t.wavelengthsNm[0]?{wavelengthNm:Math.round(t.wavelengthsNm[0])}:{})};}
