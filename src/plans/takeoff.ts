/* Quantity takeoff and design checks for one plan sheet: every outlet's cable home-run to its telecom room, cable and
   hardware totals, pathway lengths, room areas, and the rules a telecom designer checks before issuing a drawing. */
import type {Markup,PlanPt,PlanSheet,PlanUnit,SymbolKind} from './types.ts';
import {DEFAULT_CEILING_M} from './types.ts';
import {bbox,centroid,dist,fmtArea,fmtLength,inside,polyLength,polygonArea,px2ToM2,pxToM} from './measure.ts';
import {CONDUIT_MAX_BEND_DEG,CONDUIT_MAX_RUN_M,JHOOK_SPACING_M,OUTLET_SYMBOLS,PATHWAY_INFO,SYMBOL_INFO,isRoomSymbol} from './catalog.ts';
import {TIA_PERMANENT_LINK_M} from '../path/lengths.ts';

/** Recommended slack: 3 m in the telecom room, 0.3 m at the outlet (TIA-568 cabling practice). */
export const SLACK_TR_M=3,SLACK_OUTLET_M=0.3;
/** Rack-top height in the telecom room; the run drops from the ceiling to here. */
export const RACK_TOP_M=2.1;
export const WASTE_FACTOR=0.1,BOX_M=304.8; // 1000 ft box
/** Floor area one telecom room should serve before the floor needs another (TIA-569). */
export const TR_MAX_SERVED_M2=1000;

type SymbolMarkup=Extract<Markup,{kind:'symbol'}>;type RoomMarkup=Extract<Markup,{kind:'room'}>;
export const symbolsOf=(s:PlanSheet)=>s.markups.filter((m):m is SymbolMarkup=>m.kind==='symbol');
export const roomsOf=(s:PlanSheet)=>s.markups.filter((m):m is RoomMarkup=>m.kind==='room');
const manhattan=(a:PlanPt,b:PlanPt)=>Math.abs(a.x-b.x)+Math.abs(a.y-b.y);

export type Link={outlet:string;symbol:SymbolKind;tr?:string;trLabel?:string;routed:boolean;horizontalM:number;verticalM:number;slackM:number;totalM:number;cables:number;label:string};

/** The room symbols on the sheet, named TR1, TR2… / MDF unless the user labelled them. */
export function rooms(s:PlanSheet){let n=0,m=0;return symbolsOf(s).filter(x=>isRoomSymbol(x.symbol)).map(x=>({m:x,name:x.label??(x.symbol==='mdf'?`MDF${++m>1?m:''}`:`TR${++n}`)}));}
export const outletsOf=(s:PlanSheet)=>symbolsOf(s).filter(x=>OUTLET_SYMBOLS.includes(x.symbol));

/** Every outlet's home-run. A drawn cable run is measured along its route; otherwise the estimate follows right angles
    (cable goes along corridors, not diagonally through rooms). Vertical rise and slack are added either way. */
export function links(s:PlanSheet):Link[]{
 const sc=s.scale;if(!sc)return [];
 const trs=rooms(s),ceil=s.ceilingM??DEFAULT_CEILING_M,runs=s.markups.filter((m):m is Extract<Markup,{kind:'run'}>=>m.kind==='run');
 const perTr=new Map<string,number>();
 return outletsOf(s).map((o,i)=>{
  const info=SYMBOL_INFO[o.symbol],run=runs.find(r=>r.from===o.id);
  const tr=(run?.to?trs.find(t=>t.m.id===run.to):undefined)??trs.slice().sort((a,b)=>manhattan(o.at,a.m.at)-manhattan(o.at,b.m.at))[0];
  const horizontalM=run?pxToM(polyLength(run.pts),sc):tr?pxToM(manhattan(o.at,tr.m.at),sc):0;
  const up=info.mountM==='ceiling'?0.3:Math.max(0,ceil-info.mountM),down=Math.max(0.5,ceil-RACK_TOP_M);
  const verticalM=tr?up+down:0,slackM=tr?SLACK_TR_M+SLACK_OUTLET_M:0;
  const k=tr?(perTr.get(tr.m.id)??0)+1:i+1;if(tr)perTr.set(tr.m.id,k);
  const label=tr?`${tr.name}-${String(k).padStart(3,'0')}`:`—${i+1}`;
  return {outlet:o.id,symbol:o.symbol,...(tr?{tr:tr.m.id,trLabel:tr.name}:{}),routed:Boolean(run),horizontalM,verticalM,slackM,totalM:horizontalM+verticalM+slackM,cables:info.cables,label};
 });
}

export type Takeoff={counts:{symbol:SymbolKind;label:string;count:number}[];links:Link[];
 cable:{runs:number;meters:number;withWasteM:number;boxes:number};jacks:number;faceplates:number;ceilingBoxes:number;panelPorts:number;panels48:number;patchCords:number;
 pathways:{kind:keyof typeof PATHWAY_INFO;label:string;meters:number;supports?:number}[];rooms:{id:string;name:string;areaM2:number}[];areaM2:number;longestM:number};

export function takeoff(s:PlanSheet):Takeoff{
 const sc=s.scale,ls=links(s),syms=symbolsOf(s);
 const counts=(Object.keys(SYMBOL_INFO) as SymbolKind[]).map(k=>({symbol:k,label:SYMBOL_INFO[k].label,count:syms.filter(x=>x.symbol===k).length})).filter(c=>c.count>0);
 const runs=ls.reduce((n,l)=>n+(l.tr?l.cables:0),0),meters=ls.reduce((n,l)=>n+(l.tr?l.totalM*l.cables:0),0),withWasteM=meters*(1+WASTE_FACTOR);
 const wall=ls.filter(l=>l.tr&&SYMBOL_INFO[l.symbol].mountM!=='ceiling'),ceil=ls.filter(l=>l.tr&&SYMBOL_INFO[l.symbol].mountM==='ceiling');
 const pathways=(['tray','conduit','jhook'] as const).map(k=>{const len=sc?s.markups.filter(m=>m.kind==='pathway'&&m.pathway===k).reduce((n,m)=>n+pxToM(polyLength((m as {pts:PlanPt[]}).pts),sc),0):0;
  const runsOf=s.markups.filter(m=>m.kind==='pathway'&&m.pathway===k).length;
  return {kind:k,label:PATHWAY_INFO[k].label,meters:len,...(k==='jhook'&&len>0?{supports:Math.ceil(len/JHOOK_SPACING_M)+runsOf}:{})};}).filter(p=>p.meters>0);
 const rs=roomsOf(s).map(r=>({id:r.id,name:r.name,areaM2:sc?px2ToM2(polygonArea(r.pts),sc):0}));
 return {counts,links:ls,cable:{runs,meters,withWasteM,boxes:Math.ceil(withWasteM/BOX_M)},jacks:runs*2,faceplates:wall.length,ceilingBoxes:ceil.length,
  panelPorts:runs,panels48:Math.ceil(runs/48),patchCords:runs*2,pathways,rooms:rs,areaM2:rs.reduce((n,r)=>n+r.areaM2,0),longestM:Math.max(0,...ls.map(l=>l.totalM))};
}

export type Check={id:string;level:'error'|'warn'|'info';title:string;detail:string;markup?:string;standard?:string};

/** Total change of direction along a polyline, in degrees (a 90° elbow adds 90). */
export function bendDegrees(p:readonly PlanPt[]):number{let t=0;for(let i=1;i<p.length-1;i++){const a={x:p[i].x-p[i-1].x,y:p[i].y-p[i-1].y},b={x:p[i+1].x-p[i].x,y:p[i+1].y-p[i].y};const la=Math.hypot(a.x,a.y),lb=Math.hypot(b.x,b.y);if(!la||!lb)continue;t+=Math.acos(Math.max(-1,Math.min(1,(a.x*b.x+a.y*b.y)/(la*lb))))*180/Math.PI;}return Math.round(t);}

export function checks(s:PlanSheet,unit:PlanUnit='m'):Check[]{
 const L=(m:number)=>fmtLength(m,unit),A=(m2:number)=>fmtArea(m2,unit);
 const out:Check[]=[],outs=outletsOf(s),trs=rooms(s),rs=roomsOf(s);
 if(!s.scale){out.push({id:'scale',level:'error',title:'Calibrate the sheet',detail:'Lengths, areas and cable estimates need the drawing scale. Use Calibrate on a dimension you know.'});return out;}
 const sc=s.scale;
 if(outs.length&&!trs.length)out.push({id:'no-tr',level:'error',title:'No telecom room on this floor',detail:`${outs.length} outlet${outs.length===1?'':'s'} have nowhere to home-run. Stamp a TR (IDF) or MDF.`,standard:'TIA-569: at least one telecom room per floor'});
 for(const l of links(s)){if(!l.tr)continue;
  if(l.totalM>TIA_PERMANENT_LINK_M)out.push({id:`link-${l.outlet}`,level:'error',markup:l.outlet,title:`${l.label} is ${L(l.totalM)} — over 90 m (295 ft)`,detail:'Move the outlet, route it shorter, or serve it from another telecom room. The permanent link cannot exceed 90 m.',standard:'TIA-568: 90 m permanent link'});
  else if(l.totalM>TIA_PERMANENT_LINK_M-10)out.push({id:`near-${l.outlet}`,level:'warn',markup:l.outlet,title:`${l.label} is ${L(l.totalM)}`,detail:`Less than 10 m of margin to the 90 m limit${l.routed?'':' on a right-angle estimate'}; draw the real route to confirm.`,standard:'TIA-568: 90 m permanent link'});}
 // floor area each telecom room serves, by nearest room symbol to each traced room's centre
 if(trs.length){const served=new Map<string,number>();
  for(const r of rs){if(['stairs','elevator','idf','mdf'].includes(r.roomKind))continue;const c=centroid(r.pts),t=trs.slice().sort((a,b)=>dist(c,a.m.at)-dist(c,b.m.at))[0];served.set(t.m.id,(served.get(t.m.id)??0)+px2ToM2(polygonArea(r.pts),sc));}
  for(const t of trs){const a=served.get(t.m.id)??0;if(a>TR_MAX_SERVED_M2)out.push({id:`served-${t.m.id}`,level:'warn',markup:t.m.id,title:`${t.name} serves ${A(a)}`,detail:'Plan another telecom room: one room should serve at most about 1,000 m² (10,000 ft²) of floor.',standard:'TIA-569'});}}
 for(const r of rs.filter(r=>r.roomKind==='office')){const n=outs.filter(o=>inside(o.at,r.pts)&&(o.symbol==='data-drop'||o.symbol==='phone')).reduce((k,o)=>k+SYMBOL_INFO[o.symbol].cables,0);
  if(n<2)out.push({id:`wa-${r.id}`,level:'warn',markup:r.id,title:`${r.name} has ${n} outlet${n===1?'':'s'}`,detail:'A work area needs at least two outlet/connectors — one dual data outlet is enough.',standard:'TIA-568.1'});}
 if(rs.length)for(const o of outs)if(!rs.some(r=>inside(o.at,r.pts)))out.push({id:`out-${o.id}`,level:'info',markup:o.id,title:`${SYMBOL_INFO[o.symbol].label} outside every traced room`,detail:'Fine for corridors and open areas; otherwise trace the room so Build in World places it there.'});
 for(const m of s.markups){
  if(m.kind==='pathway'&&m.pathway==='conduit'){const deg=bendDegrees(m.pts),len=pxToM(polyLength(m.pts),sc);
   if(deg>CONDUIT_MAX_BEND_DEG)out.push({id:`bends-${m.id}`,level:'warn',markup:m.id,title:`Conduit bends total ${deg}°`,detail:'Add a pull box so no section bends more than 180° in total — two 90° elbows.',standard:'TIA-569'});
   if(len>CONDUIT_MAX_RUN_M)out.push({id:`clen-${m.id}`,level:'warn',markup:m.id,title:`Conduit section is ${L(len)}`,detail:'Add a pull box so no section is longer than 30 m (100 ft).',standard:'TIA-569'});}
  if(m.kind==='run'&&(!m.from||!m.to))out.push({id:`run-${m.id}`,level:'warn',markup:m.id,title:'Cable run is not connected',detail:'Start a run on an outlet and finish it on a telecom room so it replaces the estimate.'});}
 const big=bbox([{x:0,y:0},{x:s.widthPx,y:s.heightPx}]),wM=pxToM(big.w,sc),hM=pxToM(big.h,sc);
 if(wM>2000||hM>2000||wM<3)out.push({id:'scale-sanity',level:'warn',title:`Sheet reads ${L(wM)} × ${L(hM)}`,detail:'That is an unusual size for one floor. Re-check the calibration dimension.'});
 return out;
}
