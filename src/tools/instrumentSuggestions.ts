/* Smart cable/port target suggestions and plain-English "where to use" guidance for every field instrument.
   Ranks faulted/down links first, then ISP/inter-site WAN links, then backbone uplinks, then access runs. Pure. */
import type {Board,Cable} from '../board.ts';
import {linkDetail} from '../hardware.ts';
import {copperCategory} from '../linkRate.ts';
import {fibreKindOf} from './instruments/index.ts';
import {portTitle} from '../portNames.ts';
import {deviceRole} from '../roles.ts';

export interface InstrumentSuggestion{
 cableId:string;
 label:string;
 badge:string;
 tone:'warn'|'wan'|'info';
 reason:string;
 media:'copper'|'fiber';
}

export const INSTRUMENT_GUIDE:Record<string,{where:string;media:'copper'|'fiber'|'any'}>={
 certifier:{media:'copper',where:'Use on Cat5e/Cat6/Cat6A copper patch or horizontal runs to check wiremap, NEXT crosstalk, length (≤100 m), and PoE readiness.'},
 crimp:{media:'copper',where:'Use on copper cables to re-terminate RJ-45 plugs or patch panels (T568A/T568B) and practice diagnosing split/open/reversed pairs.'},
 tone:{media:'copper',where:'Use on copper wall jacks and patch panels to trace an unlabelled run back to the right switch port in the closet.'},
 olts:{media:'fiber',where:'Use on OS2 single-mode or OM3/OM4 multimode fiber uplinks (including ISP/WAN and MDF↔IDF trunks) to measure optical loss (dB) and Rx power.'},
 light:{media:'fiber',where:'Use on OS2 single-mode or OM3/OM4 multimode fiber uplinks (including ISP/WAN and MDF↔IDF trunks) to measure optical loss (dB) and Rx power.'},
 otdr:{media:'fiber',where:'Use on long fiber runs (ISP↔Home, building-to-building, or campus backbones) to pinpoint exact break, splice, or dirty-connector distance.'},
 vfl:{media:'fiber',where:'Use red laser light on fiber patch cords and patch panels to confirm polarity, continuity, and sharp macrobends visually.'},
 labels:{media:'any',where:'Use on any copper or fiber cable (WAN, rack trunk, or wall drop) to print TIA-606 compliant end-to-end labels.'},
 label:{media:'any',where:'Use on any copper or fiber cable (WAN, rack trunk, or wall drop) to print TIA-606 compliant end-to-end labels.'},
};

const devName=(b:Board,id:string)=>b.devices.find(d=>d.id===id)?.name??id;
const portShort=(b:Board,devId:string,port:string)=>{const d=b.devices.find(x=>x.id===devId);return d?portTitle(d,port):port;};

/** Rank the best live cables on the board to test with a copper, fiber, or universal instrument. */
export function suggestInstrumentTargets(board:Board,media:'copper'|'fiber'|'any',max=4):InstrumentSuggestion[]{
 const sites=new Map((board.sites??[]).map(s=>[s.id,s]));
 const scored:{item:InstrumentSuggestion;score:number}[]=[];

 for(const c of board.cables){
  const isCu=Boolean(copperCategory(c.type,c.media));
  const isFo=Boolean(fibreKindOf(c));
  if(media==='copper'&&!isCu)continue;
  if(media==='fiber'&&!isFo)continue;
  if(!isCu&&!isFo)continue;

  const da=board.devices.find(d=>d.id===c.a.device),db=board.devices.find(d=>d.id===c.b.device);
  const sa=da?.site?sites.get(da.site):undefined,sb=db?.site?sites.get(db.site):undefined;
  const interSite=Boolean(sa&&sb&&sa.id!==sb.id);
  const hasIsp=sa?.kind==='isp'||sb?.kind==='isp'||(da?deviceRole(da,board)==='internet':false)||(db?deviceRole(db,board)==='internet':false);
  let ld:{up:boolean;reason:string}={up:true,reason:''};
  try{ld=linkDetail(board,c);}catch{/* keep default */}
  const down=!ld.up;

  let score=10,badge='Link',tone:InstrumentSuggestion['tone']='info',reason='Active run ready to verify';
  if(down){score=100;badge='⚠ Down';tone='warn';reason=ld.reason||'Link is down — test here first';}
  else if(interSite&&hasIsp){score=85;badge='WAN · ISP';tone='wan';reason=`ISP link (${sa?.name??devName(board,c.a.device)} ↔ ${sb?.name??devName(board,c.b.device)})`;}
  else if(interSite){score=75;badge='WAN';tone='wan';reason=`Inter-site (${sa!.name} ↔ ${sb!.name})`;}
  else if(isFo){score=55;badge='Fiber uplink';tone='info';reason='Optical trunk / backbone run';}
  else if((da?.kind==='switch'||da?.kind==='router')&&(db?.kind==='switch'||db?.kind==='router')){score=45;badge='Uplink';tone='info';reason='Switch/router interconnect';}

  const label=`${portShort(board,c.a.device,c.a.port)} ↔ ${portShort(board,c.b.device,c.b.port)}`;
  scored.push({score,item:{cableId:c.id,label,badge,tone,reason,media:isFo?'fiber':'copper'}});
 }

 return scored.sort((a,b)=>b.score-a.score).slice(0,max).map(x=>x.item);
}
