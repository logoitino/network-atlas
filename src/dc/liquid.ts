/* AI-hall liquid cooling: rack-scale liquid racks (GB300/GB200 NVL72-class), in-row / facility CDUs, the TCS (CDU ↔
   cold plates) and FWS (CDU ↔ plant) loops, flow per rack (Q = ṁ·cp·ΔT), air/liquid heat split, rear-door HX for the
   air residual, leak detection and the related design checks. Values are approx teaching values. */
import type {Board,Site} from '../board.ts';
import {CDUS,CABINETS,COOLING_TYPES,LIQUID,LIQUID_FRACTION,RACK_PDUS} from './catalog.ts';
import {rackPower} from '../power.ts';
import {addRow,allSlots,dcSite,readDc,resizePlant,rowRect,slotCooling,withDc,type DcHall,type DcIssue,type DcModel} from './model.ts';

/** TCS flow (L/min) for `kW` of liquid heat at ΔT (K). */
export const flowLpm=(kW:number,dT:number=LIQUID.designDeltaT)=>Math.round(kW/(LIQUID.tcsRho/1000*LIQUID.tcsCp*dT)*60*10)/10;
const isLiquid=(c?:string)=>c==='dlc'||c==='immersion';
export const liquidFraction=(cooling?:string,rdhx?:boolean)=>cooling==='dlc'?(rdhx?.97:LIQUID_FRACTION.dlc):cooling==='immersion'?LIQUID_FRACTION.immersion:cooling==='rdhx'||rdhx?LIQUID_FRACTION.rdhx:0;

/** Add a row pair of NVL72-class liquid racks with in-row CDUs at the row ends (N+1), sized to the rows' liquid heat. */
export function addAiRow(board:Board,siteId:string,hallId:string,o:{count?:number;cabinet?:string;kW?:number;cdu?:string;rdhx?:boolean;pair?:boolean}={}):Board{
 const before=new Set(readDc(dcSite(board,siteId))?.halls.find(h=>h.id===hallId)?.rows.map(r=>r.id)??[]);
 const cab=o.cabinet&&CABINETS[o.cabinet]?o.cabinet:'nvidia-gb300-nvl72',kW=o.kW??135;
 const b=addRow(board,siteId,hallId,{cabinet:cab,count:o.count??4,kW,pair:o.pair,resize:false,freshPair:true,role:'ai'});
 return resizePlant(withDc(b,siteId,m=>{const h=m.halls.find(x=>x.id===hallId);if(!h)return;const cdu=CDUS[o.cdu??'coolit-chx750']??CDUS['coolit-chx750'];
  for(const row of h.rows.filter(r=>!before.has(r.id))){row.role='ai';
   const liq=row.racks.length*kW*liquidFraction('dlc',o.rdhx),n=Math.max(1,Math.ceil(liq/cdu.kW))+1,rr=rowRect(row);(h.cdus??=[]);
   const ids:string[]=[];for(let i=0;i<n;i++){const east=i%2===1,k=Math.floor(i/2),id=`${row.id}-cdu-${i+1}`;ids.push(id);
    h.cdus.push({id,model:cdu.key,kind:cdu.kind==='facility'?'facility':'in-row',kW:cdu.kW,x:Math.round((east?rr.x+rr.w+.2+k*(cdu.widthMm/1000+.1):rr.x-.2-(k+1)*(cdu.widthMm/1000+.1)+.1)*10)/10,y:rr.y,row:row.name});}
   row.racks.forEach((s,i)=>{s.cooling='dlc';s.liquid={cdu:ids[i%Math.max(1,n-1)],...(o.rdhx?{rdhx:true}:{})};s.rackPdu='servertech-pro3x-60';s.pdus=Math.max(1,Math.ceil(kW/RACK_PDUS['servertech-pro3x-60'].kW));});
  }
  const right=Math.max(...h.cdus!.map(c=>c.x+1.4)),left=Math.min(...h.cdus!.map(c=>c.x));
  if(right>h.x+h.w-1.8)h.w=Math.round((right-h.x+1.8)*10)/10;
  if(left<h.x+1.2){const dx=Math.round((h.x+1.2-left)*10)/10;for(const r of h.rows)r.x=Math.round((r.x+dx)*10)/10;for(const c of h.cdus!)c.x=Math.round((c.x+dx)*10)/10;for(const t of h.trays)t.path=t.path.map(([x,y])=>[Math.round((x+dx)*100)/100,y]);for(const bw of h.busways)bw.path=bw.path.map(([x,y])=>[Math.round((x+dx)*100)/100,y]);h.w=Math.round((h.w+dx)*10)/10;}
 }),siteId);
}
export type LiquidRack={slotId:string;label:string;hallId:string;kW:number;liquidKW:number;airKW:number;flowLpm:number;supplyC:number;returnC:number;cdu?:string;rdhx:boolean};
export type CduLoad={id:string;hallId:string;model:string;kW:number;loadKW:number;loadPct:number;flowLpm:number;flowMaxLpm:number;racks:number};
export type LiquidPlan={racks:LiquidRack[];cdus:CduLoad[];totalLiquidKW:number;totalAirKW:number;fwsFlowLpm:number;tcsSupplyC:number;fwsSupplyC:number;spareCdus:number};
/** Liquid-side plan: per rack flow and loop temps, per CDU loading (heat and flow), facility-water flow. */
export function liquidPlan(board:Board,site:Site|string,o:{tcsSupplyC?:number;fwsClass?:keyof typeof LIQUID.fwsSupplyC}={}):LiquidPlan|undefined{
 const s=typeof site==='string'?dcSite(board,site):site,m=readDc(s);if(!m)return;
 const tcs=o.tcsSupplyC??30,fws=LIQUID.fwsSupplyC[o.fwsClass??'W27'],racks:LiquidRack[]=[];
 for(const p of allSlots(m)){const devs=p.slot.rackId?board.devices.filter(d=>d.rack===p.slot.rackId):[],cl=slotCooling(p.slot,devs),frac=liquidFraction(cl,p.slot.liquid?.rdhx);if(!frac||cl==='rdhx')continue;
  const live=p.slot.rackId&&devs.length?rackPower(board,p.slot.rackId,{traffic:1}).drawW/1000:0,kW=Math.max(p.slot.kWDesign,live),liq=kW*frac,f=flowLpm(liq);racks.push({slotId:p.slot.id,label:p.slot.label??p.slot.id,hallId:p.hall.id,kW,liquidKW:Math.round(liq*10)/10,airKW:Math.round((kW-liq)*10)/10,flowLpm:f,supplyC:tcs,returnC:tcs+LIQUID.designDeltaT,...(p.slot.liquid?.cdu?{cdu:p.slot.liquid.cdu}:{}),rdhx:Boolean(p.slot.liquid?.rdhx)});}
 const cdus:CduLoad[]=m.halls.flatMap(h=>(h.cdus??[]).map(c=>{const spec=CDUS[c.model],rs=racks.filter(r=>r.cdu===c.id),load=rs.reduce((a,r)=>a+r.liquidKW,0),flow=rs.reduce((a,r)=>a+r.flowLpm,0);
  return {id:c.id,hallId:h.id,model:spec?`${spec.vendor} ${spec.model}`:c.model,kW:c.kW,loadKW:Math.round(load*10)/10,loadPct:Math.round(load/c.kW*100),flowLpm:Math.round(flow),flowMaxLpm:spec?.flowLpm??0,racks:rs.length};}));
 const totalLiquid=racks.reduce((a,r)=>a+r.liquidKW,0);
 return {racks,cdus,totalLiquidKW:Math.round(totalLiquid*10)/10,totalAirKW:Math.round(racks.reduce((a,r)=>a+r.airKW,0)*10)/10,fwsFlowLpm:flowLpm(totalLiquid,8),tcsSupplyC:tcs,fwsSupplyC:fws,spareCdus:cdus.filter(c=>c.racks===0).length};
}
export function liquidIssues(board:Board,site:Site|string):DcIssue[]{
 const s=typeof site==='string'?dcSite(board,site):site,m=readDc(s),lp=liquidPlan(board,site);if(!m||!lp)return [];
 const out:DcIssue[]=[],slots=allSlots(m);
 for(const r of lp.racks){const p=slots.find(x=>x.slot.id===r.slotId)!;
  if(!r.cdu||!(p.hall.cdus??[]).some(c=>c.id===r.cdu))out.push({id:`liq-nocdu-${r.slotId}`,group:'liq-nocdu',item:`${r.label} · ${r.liquidKW} kW`,severity:'error',category:'cooling',title:`Rack ${r.label}: liquid-cooled but no CDU`,detail:'Direct-to-chip racks need a CDU on the TCS loop (in-row or facility).',target:{slotId:r.slotId}});
  const maxAir=COOLING_TYPES[p.hall.coolingType].maxRackKW;
  if(!r.rdhx&&r.airKW>maxAir)out.push({id:`liq-air-${r.slotId}`,group:'liq-air',item:`${r.label} · ${r.airKW} kW air`,severity:'warn',category:'cooling',title:`Rack ${r.label}: ${r.airKW} kW residual air heat`,detail:`~${Math.round((1-LIQUID_FRACTION.dlc)*100)} % of a liquid rack's heat still goes to air (PSUs, NICs, storage). That exceeds ${maxAir} kW per rack for ${COOLING_TYPES[p.hall.coolingType].label}: add a rear-door heat exchanger or in-row cooling.`,target:{slotId:r.slotId}});
 }
 for(const c of lp.cdus){if(c.loadPct>100)out.push({id:`cdu-over-${c.id}`,severity:'error',category:'cooling',title:`CDU ${c.id} at ${c.loadPct} %`,detail:`${c.loadKW} kW on a ${c.kW} kW ${c.model}; flow ${c.flowLpm} of ${c.flowMaxLpm} L/min.`});
  else if(c.flowMaxLpm&&c.flowLpm>c.flowMaxLpm)out.push({id:`cdu-flow-${c.id}`,severity:'error',category:'cooling',title:`CDU ${c.id} flow ${c.flowLpm} L/min exceeds ${c.flowMaxLpm}`,detail:'Racks would run starved at the design ΔT: add a CDU or raise ΔT.'});}
 for(const h of m.halls){const used=lp.cdus.filter(c=>c.hallId===h.id),liq=lp.racks.filter(r=>r.hallId===h.id).reduce((a,r)=>a+r.liquidKW,0);
  if(liq>0){const cap=used.reduce((a,c)=>a+c.kW,0),big=Math.max(0,...used.map(c=>c.kW));if(cap-big<liq)out.push({id:`cdu-n1-${h.id}`,severity:'warn',category:'cooling',title:`${h.name}: CDUs are not N+1`,detail:`${Math.round(liq)} kW of liquid heat on ${cap} kW of CDU capacity: losing the largest CDU leaves ${cap-big} kW.`});
   if(!m.facility?.leakDetection)out.push({id:`leak-${h.id}`,severity:'warn',category:'cooling',title:`${h.name}: no leak detection on the liquid loop`,detail:'Run leak-detection rope under CDUs, manifolds and pipe runs, and spot sensors in rack drip trays; interlock with CDU isolation valves.'});}}
 return out;
}
export {isLiquid};
export type {DcHall,DcModel};
