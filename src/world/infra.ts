/* Physical infrastructure inside a site that the network depends on (pure, derived — nothing is stored on the board):
   - HOME: ISP demarc on the outside wall (fibre ONT / coax NID + splitter / DSL NID + phone jack), the drop path from the
     street, the structured-media enclosure (SME) in the utility closet, keystone wall plates per room, outlets and a UPS
     for the router, everyday client devices in rooms (TV, console, IoT, camera, printer).
   - COMMERCIAL / ENTERPRISE / SMB / BRANCH: TIA-568 entrance facility with two carrier demarcs on diverse paths, MDF + IDF per
     floor stacked on a riser, horizontal runs IDF → each work-area outlet (permanent link ≤ 90 m flagged), ceiling APs
     (planned where coverage is weak), badge readers / cameras / phones / printers, PoE budget, UPS runtime and cooling per IDF.
   - Wi-Fi: RSSI heat map per floor and band from AP positions (log-distance path loss + per-wall attenuation by material
     + 15 dB per floor), channel plan (2.4 GHz 1/6/11; 5 GHz 36–48/149–161 non-overlapping; 6 GHz PSC), mesh backhaul quality.
   Coordinates are world units (1 unit = 0.1 m) on the site; zones are relative to the site (see sites.ts). */
import type {Board,Device,Site,SiteZone} from '../board.ts';
import {deviceRole} from '../roles.ts';
import {powerProfile} from '../power.ts';
import {poeBudget} from '../portTelemetry.ts';
import {devicesIn,interSiteCables,zoneGroup,zonesOnFloor} from './sites.ts';
import {cableLength,ROUTE_FACTOR_BUILDING,FLOOR_HEIGHT_M,TIA_PERMANENT_LINK_M,WORLD_M} from '../path/lengths.ts';

export type Pt={x:number;y:number};
export type Material='drywall'|'brick'|'concrete'|'glass'|'wood';
/** Attenuation per wall crossing (dB), typical planning values. A floor/ceiling slab is FLOOR_DB. */
export const WALL_DB:Record<Material,number>={drywall:3,brick:8,concrete:12,glass:4,wood:4};
export const FLOOR_DB=15;
export type Wall={x1:number;y1:number;x2:number;y2:number;floor:number;material:Material;exterior?:boolean;added?:boolean};
export type Band='2.4'|'5'|'6';
export const BANDS:Band[]=['2.4','5','6'];
const FREQ_MHZ:Record<Band,number>={'2.4':2437,'5':5250,'6':6115};
const TX_DBM:Record<Band,number>={'2.4':17,'5':20,'6':20};
export type FixtureKind='demarc'|'splitter'|'phone-jack'|'drop-entry'|'sme'|'wall-plate'|'outlet'|'ups'|'client'|'badge-reader'|'camera'|'printer'|'phone'|'ap-planned'|'riser'|'entrance'|'patch-panel'|'pdu'|'cooling';
export type Fixture={id:string;kind:FixtureKind;name:string;x:number;y:number;floor:number;zone?:string;detail?:string;watts?:number;poe?:boolean;sub?:string};
export type RunKind='drop'|'coax'|'horizontal'|'riser'|'entrance'|'patch';
export type Run={id:string;kind:RunKind;floor:number;points:Pt[];m:number;ok:boolean;note?:string;to?:string;from?:string;/** Board cable this run carries (length from src/path/lengths.ts cableLength). */cable?:string};
export type AccessPoint={id:string;name:string;x:number;y:number;floor:number;planned:boolean;device?:string;ch:Record<Band,number>;mesh?:{parent?:string;rssi:number;quality:'excellent'|'good'|'fair'|'poor'}};
export type IdfStat={zone:string;name:string;floor:number;switches:{id:string;name:string;budgetW:number}[];loads:{name:string;w:number;kind:string}[];poeW:number;budgetW:number;itW:number;upsVA:number;upsWh:number;runtimeMin:number;heatBtuH:number;coolingBtuH:number;ok:boolean;notes:string[]};
export type Demarc={kind:'fibre'|'coax'|'dsl';x:number;y:number;label:string;entries:Pt[];diverse:boolean};
export type SiteInfra={site:string;floors:number;/** Advisory design notes (not problems), e.g. a room partly beyond 90 m of its IDF. */designNotes:string[];fixtures:Fixture[];runs:Run[];walls:Wall[];aps:AccessPoint[];idfs:IdfStat[];demarc?:Demarc;warnings:string[];clients:Fixture[]};
export type WhatIf={moveAp?:Record<string,Pt>;walls?:Wall[]};

/* same rules as src/path/lengths.ts (route factor, floor height, TIA permanent link) so both agree */
const M_PER_UNIT=WORLD_M,ROUTE=ROUTE_FACTOR_BUILDING,FLOOR_M=FLOOR_HEIGHT_M,TIA_M=TIA_PERMANENT_LINK_M;
const dist=(a:Pt,b:Pt)=>Math.hypot(a.x-b.x,a.y-b.y);
const centre=(s:Site,z:SiteZone):Pt=>({x:s.x+z.x+z.w/2,y:s.y+z.y+z.h/2});
const isHome=(s:Site)=>s.kind==='home';
const isBuilding=(s:Site)=>['commercial','enterprise','campus','small-business','branch'].includes(s.kind);

/** Walls from the room layout: every zone edge (deduplicated); site outline = exterior material. */
export function wallsOf(s:Site,extra:Wall[]=[]):Wall[]{
 const floors=Math.max(1,s.floors??1),out:Wall[]=[],seen=new Set<string>();
 const ext:Material=isHome(s)?'brick':s.kind==='datacenter'||s.kind==='isp'?'concrete':'glass';
 for(let f=1;f<=floors;f++){
  for(const z of zonesOnFloor(s,f)){if(z.kind==='yard')continue;
   const mat:Material=z.kind==='elevator'||z.kind==='stairs'||z.kind==='riser'||(z.kind==='hall'&&/core|lift|stair/i.test(z.name))||z.kind==='mdf'||z.kind==='power'?'concrete':z.kind==='idf'||z.kind==='closet'?'drywall':'drywall';
   const x0=s.x+z.x,y0=s.y+z.y,x1=x0+z.w,y1=y0+z.h;
   for(const [a,b,c,d] of [[x0,y0,x1,y0],[x1,y0,x1,y1],[x0,y1,x1,y1],[x0,y0,x0,y1]]){const k=`${f}|${Math.round(a)}|${Math.round(b)}|${Math.round(c)}|${Math.round(d)}`;if(seen.has(k))continue;seen.add(k);out.push({x1:a,y1:b,x2:c,y2:d,floor:f,material:mat});}
  }
  // exterior envelope of the building part (non-yard zones)
  const bz=zonesOnFloor(s,f).filter(z=>z.kind!=='yard');if(bz.length){const x0=s.x+Math.min(...bz.map(z=>z.x))-2,y0=s.y+Math.min(...bz.map(z=>z.y))-2,x1=s.x+Math.max(...bz.map(z=>z.x+z.w))+2,y1=s.y+Math.max(...bz.map(z=>z.y+z.h))+2;
   for(const [a,b,c,d] of [[x0,y0,x1,y0],[x1,y0,x1,y1],[x0,y1,x1,y1],[x0,y0,x0,y1]])out.push({x1:a,y1:b,x2:c,y2:d,floor:f,material:ext,exterior:true});}
 }
 // User-traced persistent structural walls from Floor-Plan Studio (site-relative -> world coordinates)
 for(const w of s.walls??[])out.push({x1:s.x+w.x1,y1:s.y+w.y1,x2:s.x+w.x2,y2:s.y+w.y2,floor:w.floor,material:w.material,added:true});
 return [...out,...extra];
}
function crosses(a:Pt,b:Pt,w:Wall){const d=(px:number,py:number,qx:number,qy:number,rx:number,ry:number)=>(qx-px)*(ry-py)-(qy-py)*(rx-px);
 const d1=d(w.x1,w.y1,w.x2,w.y2,a.x,a.y),d2=d(w.x1,w.y1,w.x2,w.y2,b.x,b.y),d3=d(a.x,a.y,b.x,b.y,w.x1,w.y1),d4=d(a.x,a.y,b.x,b.y,w.x2,w.y2);
 return ((d1>0)!==(d2>0))&&((d3>0)!==(d4>0));}
/** Received signal (dBm) at `p` from an AP at `ap` (log-distance model, n = 2.0 indoors-LOS + walls + floors). */
export function rssiAt(ap:Pt&{floor:number},p:Pt&{floor:number},band:Band,walls:readonly Wall[]):number{
 const dm=Math.max(1,dist(ap,p)*M_PER_UNIT+Math.abs(ap.floor-p.floor)*FLOOR_M*0.5);
 const fspl=20*Math.log10(dm)+20*Math.log10(FREQ_MHZ[band])-27.55;
 let wall=0;for(const w of walls)if(w.floor===p.floor&&crosses(ap,p,w))wall+=WALL_DB[w.material];
 // walls on the AP's floor also count when crossing floors (rough)
 return TX_DBM[band]+4-fspl-wall-Math.abs(ap.floor-p.floor)*FLOOR_DB;
}
export type HeatCell={x:number;y:number;rssi:number;ap?:string};
export type HeatMap={band:Band;floor:number;cell:number;cols:number;rows:number;x0:number;y0:number;cells:HeatCell[];coveragePct:number;threshold:number};
/** RSSI grid over the building part of a floor (≈1 m cells for homes, ≈2 m for big buildings). */
export function heatmap(s:Site,aps:readonly AccessPoint[],band:Band,floor:number,walls:readonly Wall[],threshold=-67):HeatMap{
 const bz=zonesOnFloor(s,floor).filter(z=>z.kind!=='yard'),cell=s.w*s.h>200_000?20:s.w*s.h>60_000?14:10;
 const x0=s.x+(bz.length?Math.min(...bz.map(z=>z.x)):0),y0=s.y+(bz.length?Math.min(...bz.map(z=>z.y)):0),x1=s.x+(bz.length?Math.max(...bz.map(z=>z.x+z.w)):s.w),y1=s.y+(bz.length?Math.max(...bz.map(z=>z.y+z.h)):s.h);
 const cols=Math.max(1,Math.ceil((x1-x0)/cell)),rows=Math.max(1,Math.ceil((y1-y0)/cell)),cells:HeatCell[]=[];
 const fw=walls.filter(w=>w.floor===floor);let good=0;
 for(let r=0;r<rows;r++)for(let c=0;c<cols;c++){const p={x:x0+(c+0.5)*cell,y:y0+(r+0.5)*cell,floor};let best=-120,who:string|undefined;
  for(const a of aps){const v=rssiAt(a,p,band,fw);if(v>best){best=v;who=a.id;}}
  cells.push({x:p.x,y:p.y,rssi:Math.round(best*10)/10,...(who?{ap:who}:{})});if(best>=threshold)good++;}
 return {band,floor,cell,cols,rows,x0,y0,cells,coveragePct:cells.length?Math.round(good/cells.length*100):0,threshold};
}
/** Heat-map colour: ≥ −55 excellent (green) … < −80 no service (grey). */
export function rssiColor(v:number):string{return v>=-55?'#16a34a':v>=-62?'#65c23a':v>=-67?'#c3d62e':v>=-72?'#f2b705':v>=-78?'#f07f1f':v>=-85?'#e0473a':'#9aa3a9';}
export const rssiLabel=(v:number)=>v>=-55?'excellent':v>=-67?'good (voice/video)':v>=-72?'fair (web)':v>=-80?'weak':'no service';
const quality=(v:number):'excellent'|'good'|'fair'|'poor'=>v>=-60?'excellent':v>=-67?'good':v>=-75?'fair':'poor';

/** Greedy channel plan: 2.4 GHz uses only 1/6/11; 5 GHz 20/40 MHz non-overlapping (UNII-1/3, no DFS); 6 GHz PSCs. */
export function channelPlan(aps:{id:string;x:number;y:number;floor:number}[]):Record<string,Record<Band,number>>{
 const sets:Record<Band,number[]>={'2.4':[1,6,11],'5':[36,149,44,157,40,153,48,161],'6':[5,21,37,53,69,85]};
 const out:Record<string,Record<Band,number>>={};
 const order=[...aps].sort((a,b)=>a.floor-b.floor||a.x-b.x||a.y-b.y);
 for(const a of order){out[a.id]={'2.4':0,'5':0,'6':0};
  for(const band of BANDS){const near=order.filter(o=>o.id!==a.id&&out[o.id]?.[band]).map(o=>({ch:out[o.id][band],d:dist(o,a)+Math.abs(o.floor-a.floor)*200})).sort((x,y)=>x.d-y.d);
   let best=sets[band][0],bestScore=-1;for(const ch of sets[band]){const nearest=near.find(n=>n.ch===ch)?.d??1e9;if(nearest>bestScore){bestScore=nearest;best=ch;}}
   out[a.id][band]=best;}}
 return out;
}

/* ---------------------------------------------------------------- the model */
const POE_W:Record<string,number>={ap:25.5,phone:6.5,camera:12.95,'badge-reader':6,printer:0};
export function siteInfra(board:Board,s:Site,whatIf:WhatIf={},devPos?:(id:string)=>Pt|undefined):SiteInfra{
 const floors=Math.max(1,s.floors??1),fixtures:Fixture[]=[],runs:Run[]=[],warnings:string[]=[],clients:Fixture[]=[],designNotes:string[]=[];
 const walls=wallsOf(s,whatIf.walls??[]),zones=s.zones??[],ds=devicesIn(board,s.id);
 const zf=(z?:SiteZone)=>z?.floor??1,byId=new Map(zones.map(z=>[z.id,z]));
 const add=(f:Fixture)=>{fixtures.push(f);return f;};
 const bld=zones.filter(z=>z.kind!=='yard');
 const bx0=s.x+(bld.length?Math.min(...bld.map(z=>z.x)):0),by0=s.y+(bld.length?Math.min(...bld.map(z=>z.y)):0),bx1=s.x+(bld.length?Math.max(...bld.map(z=>z.x+z.w)):s.w),by1=s.y+(bld.length?Math.max(...bld.map(z=>z.y+z.h)):s.h);
 const pos=(d:Device):Pt|undefined=>devPos?.(d.id)??(d.zone&&byId.get(d.zone)?centre(s,byId.get(d.zone)!):undefined);
 // ---- APs (real devices first; their floor from the zone)
 const apDevs=ds.filter(d=>deviceRole(d,board)==='ap');
 let aps:AccessPoint[]=apDevs.map(d=>{const p=whatIf.moveAp?.[d.id]??pos(d)??{x:s.x+s.w/2,y:s.y+s.h/2};return {id:d.id,name:d.name,x:p.x,y:p.y,floor:zf(d.zone?byId.get(d.zone):undefined),planned:false,device:d.id,ch:{'2.4':0,'5':0,'6':0}};});
 let demarc:Demarc|undefined;
 if(isHome(s)){
  // ---- demarc on the street-facing (bottom) exterior wall, nearest the utility closet
  const closet=zones.find(z=>z.kind==='closet')??bld[0],cc=closet?centre(s,closet):{x:bx0,y:by1};
  const handoff=ds.find(d=>deviceRole(d,board)==='internet'),model=String(handoff?.modelKey??'')+(handoff?.name??'');
  const kind:Demarc['kind']=/coax|cable|docsis|modem/i.test(model)?'coax':/dsl|vdsl|adsl/i.test(model)?'dsl':'fibre';
  const dx=Math.min(bx1-8,Math.max(bx0+8,cc.x)),dy=by1;
  demarc={kind,x:dx,y:dy,label:kind==='fibre'?'Fibre ONT / NID (outside wall)':kind==='coax'?'Coax NID + ground block':'DSL NID (telco box)',entries:[{x:dx,y:s.y+s.h}],diverse:false};
  add({id:'demarc',kind:'demarc',name:demarc.label,x:dx,y:dy+3,floor:1,detail:kind==='fibre'?'GPON ONT: the ISP fibre ends here; Ethernet goes to the router':kind==='coax'?'Grounded coax entry; a splitter feeds the modem and TVs':'Phone-line demarcation; filters split voice and DSL',sub:kind});
  add({id:'drop',kind:'drop-entry',name:kind==='fibre'?'Fibre drop from the street pedestal':kind==='coax'?'Coax drop from the tap':'Copper pair from the street pedestal',x:dx,y:s.y+s.h-4,floor:1});
  runs.push({id:'drop',kind:'drop',floor:1,points:[{x:dx,y:s.y+s.h+40},{x:dx,y:dy}],m:Math.round((s.y+s.h+40-dy)*M_PER_UNIT+25),ok:true,note:'Provider drop (aerial or buried) to the demarc'});
  if(kind==='coax')add({id:'splitter',kind:'splitter',name:'2-way coax splitter (−3.5 dB per leg)',x:cc.x-14,y:cc.y+10,floor:1,zone:closet?.id});
  if(kind!=='fibre'||true)add({id:'phone-jack',kind:'phone-jack',name:kind==='dsl'?'Phone jack + DSL filter':'Phone jack (RJ11, voice from the router ATA)',x:cc.x+14,y:cc.y+12,floor:1,zone:closet?.id});
  // inside run demarc → closet
  runs.push({id:'demarc-closet',kind:kind==='coax'?'coax':'patch',floor:1,points:[{x:dx,y:dy},{x:dx,y:cc.y+18},{x:cc.x,y:cc.y+18}],m:Math.round((Math.abs(cc.y-dy)+Math.abs(cc.x-dx))*M_PER_UNIT*ROUTE+2),ok:true,note:kind==='fibre'?'Cat6 from the ONT to the router WAN port':kind==='coax'?'RG-6 to the splitter and cable modem':'Phone cord to the DSL modem'});
  if(closet){const c=centre(s,closet);
   add({id:'sme',kind:'sme',name:'Structured media enclosure (patch panel + PoE switch)',x:c.x,y:s.y+closet.y+6,floor:1,zone:closet.id,detail:'Every room’s keystone jack lands on a patch panel here'});
   add({id:'ups',kind:'ups',name:'UPS 600 VA (router, switch, ONT)',x:s.x+closet.x+closet.w-8,y:s.y+closet.y+closet.h-8,floor:1,zone:closet.id,detail:`≈${Math.round(340*0.9/Math.max(1,homeLoad(board,ds))*60)} min runtime at ${homeLoad(board,ds)} W`});
   add({id:'outlet-closet',kind:'outlet',name:'Duplex outlet (dedicated 15 A circuit)',x:s.x+closet.x+6,y:s.y+closet.y+closet.h-6,floor:1,zone:closet.id});}
  // wall plates per room + home runs from the SME
  const sme=fixtures.find(f=>f.kind==='sme');
  for(const z of zones.filter(z=>z.kind==='room'||z.kind==='office')){const plates=z.kind==='office'||/living/i.test(z.name)?2:1;
   for(let i=0;i<plates;i++){const p={x:s.x+z.x+z.w*(i+1)/(plates+1),y:s.y+z.y+z.h-2};const fx=add({id:`plate-${z.id}-${i}`,kind:'wall-plate',name:`${z.name} wall plate ${i+1} (2 × Cat6 keystone)`,x:p.x,y:p.y,floor:zf(z),zone:z.id});
    if(sme){const m=Math.round((Math.abs(p.x-sme.x)+Math.abs(p.y-sme.y))*M_PER_UNIT*ROUTE+3);runs.push({id:`h-${fx.id}`,kind:'horizontal',floor:zf(z),points:[{x:sme.x,y:sme.y},{x:sme.x,y:p.y-6},{x:p.x,y:p.y-6},p],m,ok:m<=TIA_M,from:'sme',to:fx.id});}}
   add({id:`outlet-${z.id}`,kind:'outlet',name:`${z.name} outlets`,x:s.x+z.x+4,y:s.y+z.y+z.h/2,floor:zf(z),zone:z.id});}
  // everyday clients
  const room=(re:RegExp)=>zones.find(z=>re.test(z.name));
  const put=(z:SiteZone|undefined,kind:Fixture['kind'],name:string,sub:string,fx:number,fy:number,watts?:number)=>{if(!z)return;clients.push(add({id:`client-${sub}`,kind,name,x:s.x+z.x+z.w*fx,y:s.y+z.y+z.h*fy,floor:zf(z),zone:z.id,sub,...(watts?{watts}:{})}));};
  put(room(/living/i),'client','Smart TV (Wi-Fi 5 GHz, 4K streaming ≈25 Mb/s)','tv',0.3,0.2);
  put(room(/living/i),'client','Game console (wired to wall plate)','console',0.6,0.25);
  put(room(/kitchen/i),'client','Smart speaker / IoT hub (2.4 GHz)','iot',0.5,0.4);
  put(room(/office/i),'printer','Printer (Wi-Fi 2.4 GHz)','printer',0.75,0.3);
  put(room(/bedroom 1/i),'client','Phone + laptop (Wi-Fi 6)','phone',0.5,0.5);
  put(room(/hall/i)??room(/living/i),'camera','Doorbell camera (2.4 GHz)','doorbell',0.1,0.5);
 }
 if(isBuilding(s)){
  // ---- entrance facility: two carrier entries on opposite exterior walls (diverse paths)
  const ef=zones.find(z=>z.kind==='mdf')??zones.find(z=>z.kind==='closet')??zones.find(z=>z.kind==='idf'),efc=ef?centre(s,ef):{x:bx0+20,y:by1-20};
  const e1={x:efc.x,y:by1},e2={x:bx0,y:efc.y};
  demarc={kind:'fibre',x:efc.x,y:efc.y,label:'Entrance facility: carrier demarc A (south) + B (west), diverse paths',entries:[e1,e2],diverse:true};
  add({id:'ef',kind:'entrance',name:'Entrance facility (TIA-569 EF) with carrier demarcs',x:efc.x-10,y:efc.y+8,floor:1,zone:ef?.id,detail:'Two carriers enter through separate conduits on opposite sides — one backhoe cannot cut both'});
  runs.push({id:'entry-a',kind:'entrance',floor:1,points:[{x:e1.x,y:s.y+s.h+40},e1,efc],m:Math.round((s.y+s.h+40-efc.y)*M_PER_UNIT*1.1+30),ok:true,note:'Carrier A: underground duct from the street (south)'});
  runs.push({id:'entry-b',kind:'entrance',floor:1,points:[{x:s.x-40,y:e2.y},e2,efc],m:Math.round((efc.x-s.x+40)*M_PER_UNIT*1.1+30),ok:true,note:'Carrier B: diverse duct (west side)'});
  // ---- telecom rooms: MDF + IDF per floor/building; riser through the IDF stack
  const tr=zones.filter(z=>z.kind==='idf'||z.kind==='mdf'||z.kind==='closet');
  const groups=new Map<string,SiteZone[]>();for(const z of tr){const g=zoneGroup(z)||'main';(groups.get(g)??groups.set(g,[]).get(g)!).push(z);}
  for(const [g,list] of groups){const sorted=[...list].sort((a,b)=>zf(a)-zf(b));
   for(let i=1;i<sorted.length;i++){const a=centre(s,sorted[i-1]),b=centre(s,sorted[i]);if(zf(sorted[i])===zf(sorted[i-1]))continue;
    runs.push({id:`riser-${g}-${i}`,kind:'riser',floor:zf(sorted[i]),points:[a,b],m:Math.round((Math.abs(zf(sorted[i])-zf(sorted[i-1]))*FLOOR_M+dist(a,b)*M_PER_UNIT)*1.1+5),ok:true,note:`Riser ${zf(sorted[i-1])}→${zf(sorted[i])}: OM4/OS2 fibre backbone + Cat6A tie (sleeves fire-stopped)`,from:sorted[i-1].id,to:sorted[i].id});
    add({id:`riser-${sorted[i].id}`,kind:'riser',name:'Riser sleeves (fire-stopped)',x:s.x+sorted[i].x+5,y:s.y+sorted[i].y+5,floor:zf(sorted[i]),zone:sorted[i].id});}
   for(const z of sorted)add({id:`pp-${z.id}`,kind:'patch-panel',name:`${z.name}: patch panels + cable management`,x:s.x+z.x+z.w-6,y:s.y+z.y+6,floor:zf(z),zone:z.id});}
  // building-to-building backbone (campus / enterprise)
  const mdf=zones.find(z=>z.kind==='mdf');
  if(mdf)for(const [g,list] of groups){if(g==='main'||list.includes(mdf))continue;const first=[...list].sort((a,b)=>zf(a)-zf(b))[0],a=centre(s,mdf),b=centre(s,first);runs.push({id:`backbone-${g}`,kind:'riser',floor:1,points:[a,{x:a.x,y:by1+20},{x:b.x,y:by1+20},b],m:Math.round(dist(a,b)*M_PER_UNIT*1.4+20),ok:true,note:`Inter-building backbone MDF → ${g} (OS2 in underground duct)`,from:mdf.id,to:first.id});}
  // ---- work-area outlets + horizontal runs from the IDF serving that floor (and building)
  const servingIdf=(z:SiteZone)=>{const g=zoneGroup(z),f=zf(z),cands=tr.filter(t=>(zoneGroup(t)||'')===(g||'')&&zf(t)===f);return cands.sort((a,b)=>dist(centre(s,a),centre(s,z))-dist(centre(s,b),centre(s,z)))[0]??tr.filter(t=>zf(t)===f)[0]??tr[0];};
  for(const z of zones.filter(z=>z.kind==='office'||z.kind==='room'||z.kind==='lobby')){const idf=servingIdf(z);if(!idf)continue;
   const area=z.w*z.h*M_PER_UNIT*M_PER_UNIT,n=Math.max(1,Math.min(z.kind==='office'?12:4,Math.round(area/(z.kind==='office'?9:20))));
   const cols=Math.ceil(Math.sqrt(n*z.w/Math.max(1,z.h))),rows=Math.ceil(n/cols),ic=centre(s,idf);
   const reach=(TIA_M-3)/ROUTE/M_PER_UNIT*0.98; // tray distance (world units) an outlet may sit from its IDF
   for(let i=0;i<n;i++){let p={x:s.x+z.x+z.w*((i%cols)+0.5)/cols,y:s.y+z.y+z.h*(Math.floor(i/cols)+0.5)/rows};
    // designed like a real building: outlets are placed within 90 m of the serving IDF (pulled toward it, kept in the room)
    const span=Math.abs(p.x-ic.x)+Math.abs(p.y-ic.y);
    if(span>reach){const t=reach/span;p={x:Math.min(s.x+z.x+z.w-2,Math.max(s.x+z.x+2,ic.x+(p.x-ic.x)*t)),y:Math.min(s.y+z.y+z.h-2,Math.max(s.y+z.y+2,ic.y+(p.y-ic.y)*t))};
     if(Math.abs(p.x-ic.x)+Math.abs(p.y-ic.y)>reach){designNotes.push(`${z.name}: part of this room is beyond 90 m of ${idf.name}; a real design adds an IDF here.`);continue;}}
    const fx=add({id:`wao-${z.id}-${i}`,kind:'wall-plate',name:`Work-area outlet ${idf.name.replace(/^.* · /,'')}-${z.name.replace(/^.* · /,'').slice(0,10)}-${i+1}`,x:p.x,y:p.y,floor:zf(z),zone:z.id,detail:'2 × Cat6A, TIA-568 T568B'});
    // horizontal: ceiling tray from the IDF along the corridor, then drop to the outlet (+ 3 m slack/drop)
    const m=Math.round((Math.abs(p.x-ic.x)+Math.abs(p.y-ic.y))*M_PER_UNIT*ROUTE+3);
    runs.push({id:`h-${fx.id}`,kind:'horizontal',floor:zf(z),points:[ic,{x:ic.x,y:p.y},p],m,ok:m<=TIA_M,from:idf.id,to:fx.id,...(m>TIA_M?{note:`${m} m exceeds the TIA-568 90 m permanent link: add an IDF closer to this area or use fibre + a remote switch`}:{})});}
   // devices in the room
   if(z.kind==='lobby'||/reception/i.test(z.name))add({id:`badge-${z.id}`,kind:'badge-reader',name:'Badge reader (PoE, OSDP to the access panel)',x:s.x+z.x+4,y:s.y+z.y+z.h-6,floor:zf(z),zone:z.id,watts:POE_W['badge-reader'],poe:true});
   if(z.kind==='office'&&z.w*z.h>12000)add({id:`printer-${z.id}`,kind:'printer',name:'Multifunction printer (wired)',x:s.x+z.x+z.w-8,y:s.y+z.y+8,floor:zf(z),zone:z.id});
   add({id:`cam-${z.id}`,kind:'camera',name:'Dome camera (PoE 802.3af)',x:s.x+z.x+6,y:s.y+z.y+6,floor:zf(z),zone:z.id,watts:POE_W.camera,poe:true});
  }
  for(const z of zones.filter(z=>z.kind==='idf'||z.kind==='mdf')){const c=centre(s,z);add({id:`ups-${z.id}`,kind:'ups',name:'Rack UPS',x:s.x+z.x+6,y:s.y+z.y+z.h-6,floor:zf(z),zone:z.id});add({id:`cool-${z.id}`,kind:'cooling',name:'Ducted split / exhaust',x:c.x,y:s.y+z.y+4,floor:zf(z),zone:z.id});}
  // ---- plan APs where coverage is weak (one AP per ≈ 250 m² of office, ceiling-mounted, 5 GHz design at −67 dBm)
  for(let f=1;f<=floors;f++){
   const fw=walls.filter(w=>w.floor===f),offices=zonesOnFloor(s,f).filter(z=>z.kind==='office'||z.kind==='lobby'||z.kind==='room');
   for(const z of offices){const c=centre(s,z),onFloor=aps.filter(a=>a.floor===f);const best=onFloor.length?Math.max(...onFloor.map(a=>rssiAt(a,{...c,floor:f},'5',fw))):-120;
    const area=z.w*z.h*M_PER_UNIT*M_PER_UNIT;if(best<-67&&area>25){const id=`plan-ap-${z.id}`;const p=whatIf.moveAp?.[id]??c;aps.push({id,name:`Planned AP ${z.name.replace(/^.* · /,'')}${floors>1?` F${f}`:''}`,x:p.x,y:p.y,floor:f,planned:true,ch:{'2.4':0,'5':0,'6':0}});}}
  }
 }
 // ---- real horizontal cables: endpoint ↔ switch in this site, length from the shared cable-length model
 {const ids=new Set(ds.map(d=>d.id));
  for(const c of board.cables){if(!ids.has(c.a.device)||!ids.has(c.b.device))continue;const A=ds.find(d=>d.id===c.a.device)!,B=ds.find(d=>d.id===c.b.device)!;
   const sw=A.kind==='switch'?A:B.kind==='switch'?B:undefined,ep=sw===A?B:A;if(!sw||ep.kind==='switch'||ep.rack)continue;
   const pa=pos(sw),pb=pos(ep);if(!pa||!pb)continue;let L;try{L=cableLength(board,c);}catch{continue;}
   const m=Math.round(L.premisesM*10)/10,f=zf(ep.zone?byId.get(ep.zone):undefined);
   runs.push({id:`cable-${c.id}`,kind:'horizontal',floor:f,points:[pa,{x:pa.x,y:pb.y},pb],m,ok:m<=TIA_M,cable:c.id,from:sw.id,to:ep.id,note:`${sw.name} → ${ep.name}: ${m} m (${L.basis} model${L.authoritative?'':', estimate'})${m>TIA_M?' — over the 90 m permanent link':''}`});}}
 // ---- channel plan + mesh backhaul (home mesh: nodes link to the AP nearest the router)
 const plan=channelPlan(aps);aps=aps.map(a=>({...a,ch:plan[a.id]}));
 if(isHome(s)&&aps.length>1){const root=aps[0];for(const a of aps.slice(1)){const v=rssiAt(root,a,'5',walls.filter(w=>w.floor===a.floor));a.mesh={parent:root.id,rssi:Math.round(v),quality:quality(v)};if(v<-75)warnings.push(`${a.name}: mesh backhaul is ${quality(v)} (${Math.round(v)} dBm) — wire it (Ethernet backhaul) or move it closer.`);}}
 // ---- IDF power: PoE budget vs loads in the zones it serves, UPS runtime, cooling
 const idfs:IdfStat[]=[];
 if(isBuilding(s)){const tr=zones.filter(z=>z.kind==='idf'||z.kind==='mdf'||z.kind==='closet');
  const serve=(z:SiteZone)=>{const g=zoneGroup(z),f=zf(z);return tr.filter(t=>(zoneGroup(t)||'')===(g||'')&&zf(t)===f).sort((a,b)=>dist(centre(s,a),centre(s,z))-dist(centre(s,b),centre(s,z)))[0]?.id;};
  // real PoE loads follow the cable to the switch that powers them; generated fixtures (typical cameras/badges/planned APs) count as planned load of the room serving them
  const swOf=new Map<string,string>();for(const c of board.cables){const A=ds.find(d=>d.id===c.a.device),B=ds.find(d=>d.id===c.b.device);if(!A||!B)continue;if(A.kind==='switch'&&B.kind!=='switch')swOf.set(B.id,A.id);if(B.kind==='switch'&&A.kind!=='switch')swOf.set(A.id,B.id);}
  for(const t of tr){const sw=ds.filter(d=>d.zone===t.id&&d.kind==='switch'),swIds=new Set(sw.map(d=>d.id)),loads:IdfStat['loads']=[];
   for(const d of ds){const r=deviceRole(d,board);if(r!=='ap'&&r!=='phone'&&r!=='camera')continue;if(!swIds.has(swOf.get(d.id)??''))continue;const p=powerProfile(d);loads.push({name:d.name,w:p.feed==='poe'?p.maxW:POE_W[r]??6,kind:r});}
   const planned:IdfStat['loads']=[];
   for(const f of fixtures){if(!f.poe||!f.zone||f.zone===t.id)continue;const z=byId.get(f.zone);if(z&&serve(z)===t.id)planned.push({name:f.name,w:f.watts??6,kind:f.kind});}
   for(const a of aps)if(a.planned){const z=zones.find(z=>zf(z)===a.floor&&a.x>=s.x+z.x&&a.x<=s.x+z.x+z.w&&a.y>=s.y+z.y&&a.y<=s.y+z.y+z.h);if(z&&serve(z)===t.id)planned.push({name:a.name,w:POE_W.ap,kind:'ap'});}
   if(sw.length)loads.push(...planned.map(x=>({...x,kind:`planned ${x.kind}`})));
   const budgetW=sw.reduce((x,d)=>x+(poeBudget(d)??0),0),poeW=Math.round(loads.reduce((x,l)=>x+l.w,0)*10)/10;
   const itW=Math.round(ds.filter(d=>d.zone===t.id).reduce((x,d)=>x+powerProfile(d).typicalW,0)+poeW);
   const upsVA=itW<=500?1000:itW<=1200?2200:3000,upsWh=upsVA===1000?600:upsVA===2200?1400:2200,runtimeMin=itW?Math.round(upsWh*0.9/itW*60):0;
   const heat=Math.round(itW*3.412),cooling=t.kind==='mdf'?24000:12000;const notes:string[]=[];
   if(budgetW&&poeW>budgetW)notes.push(`PoE over budget: ${poeW} W needed, ${budgetW} W available — add a PoE switch or a second PSU.`);
   if(!sw.length&&planned.length)notes.push(`No switch here yet: its ${planned.length} PoE devices (${Math.round(planned.reduce((x,l)=>x+l.w,0))} W) are patched back to the switch that serves them.`);
   if(!budgetW&&poeW)notes.push(`${loads.length} powered device${loads.length>1?'s':''} (${poeW} W) on a switch without PoE — use a PoE switch or injectors.`);
   if(runtimeMin&&runtimeMin<15)notes.push(`UPS runtime ${runtimeMin} min is below the 15 min target.`);
   if(heat>cooling)notes.push(`Heat ${heat} BTU/h exceeds the ${cooling} BTU/h cooling.`);
   idfs.push({zone:t.id,name:t.name,floor:zf(t),switches:sw.map(d=>({id:d.id,name:d.name,budgetW:poeBudget(d)??0})),loads,poeW,budgetW,itW,upsVA,upsWh,runtimeMin,heatBtuH:heat,coolingBtuH:cooling,ok:!notes.some(n=>!n.startsWith('No switch here')),notes});
   warnings.push(...notes.filter(n=>!n.startsWith('No switch here')).map(n=>`${t.name}${floors>1?` (floor ${zf(t)})`:''}: ${n}`));
  }
  const long=runs.filter(r=>r.kind==='horizontal'&&!r.ok);if(long.length)warnings.push(`${long.length} horizontal run${long.length>1?'s':''} exceed${long.length>1?'':'s'} 90 m (TIA-568 permanent link).`);
 }
 return {site:s.id,floors,designNotes:[...new Set(designNotes)],fixtures,runs,walls,aps,idfs,...(demarc?{demarc}:{}),warnings,clients};
}
function homeLoad(board:Board,ds:Device[]){return Math.max(10,Math.round(ds.filter(d=>{const r=deviceRole(d,board);return r==='router'||r==='firewall'||r==='switch'||r==='core'||r==='internet'||r==='ap';}).reduce((x,d)=>x+powerProfile(d).typicalW,0)*0.35+8));}
/** Signal a client fixture or device location receives (best AP on its floor) — for tooltips. */
export function signalAt(infra:SiteInfra,p:Pt&{floor:number},band:Band):{rssi:number;ap?:AccessPoint}{let best=-120,ap:AccessPoint|undefined;for(const a of infra.aps){const v=rssiAt(a,p,band,infra.walls.filter(w=>w.floor===p.floor));if(v>best){best=v;ap=a;}}return {rssi:Math.round(best),...(ap?{ap}:{})};}

/** Everything worth telling the user about one site's physical plant and connectivity (for health tooltips / cards). */
export function siteWarnings(board:Board,siteId:string):string[]{
 const s=board.sites?.find(x=>x.id===siteId);if(!s)return [];
 const out:string[]=[];
 if(s.kind!=='isp'&&devicesIn(board,siteId).length&&!interSiteCables(board).some(x=>x.from===siteId||x.to===siteId))out.push('No WAN uplink: this site cannot reach the internet or other sites.');
 try{out.push(...siteInfra(board,s).warnings);}catch{/* infra is advisory */}
 return [...new Set(out)];
}
