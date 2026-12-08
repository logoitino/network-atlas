/* v42: floor-plan group edits for the Select tool — move whole rows by tile steps, delete cabinet positions.
   A cabinet position lives in its row (positions are contiguous), so dragging selected cabinets moves the rows that hold them. */
import type {Board} from '../board.ts';
import {allSlots,dcSite,layoutTrays,readDc,resizePlant,rowRect,withDc,COLD_AISLE_M,HOT_AISLE_M,type DcHall,type DcModel,type DcRow,type Rect} from './model.ts';

export const TILE_M=.6;
const overlap=(a:Rect,b:Rect)=>a.x<b.x+b.w-1e-6&&b.x<a.x+a.w-1e-6&&a.y<b.y+b.d-1e-6&&b.y<a.y+a.d-1e-6;
const aisles=(r:DcRow,dx=0,dy=0):Rect[]=>{const rr=rowRect(r),x=rr.x+dx,y=rr.y+dy,fy=r.facing==='south'?y+rr.d:y-COLD_AISLE_M,by=r.facing==='south'?y-HOT_AISLE_M:y+rr.d;
 return [{x:x-.6,y:fy,w:rr.w+1.2,d:COLD_AISLE_M},{x:x-.6,y:by,w:rr.w+1.2,d:HOT_AISLE_M}];};
/** Rows (by hall) holding these slot ids. */
export function rowsOfSlots(m:DcModel,slotIds:Iterable<string>):{hall:DcHall;rows:DcRow[]}[]{
 const want=new Set(slotIds),out=new Map<string,{hall:DcHall;rows:Set<DcRow>}>();
 for(const p of allSlots(m))if(want.has(p.slot.id)){const e=out.get(p.hall.id)??{hall:p.hall,rows:new Set<DcRow>()};e.rows.add(p.row);out.set(p.hall.id,e);}
 return [...out.values()].map(e=>({hall:e.hall,rows:[...e.rows]}));
}
/** Snap a metre offset to whole floor tiles. */
export const snapTiles=(v:number)=>Math.round(v/TILE_M)*TILE_M;
/** Can these rows move by (dx, dy)? Cabinets stay inside the hall walls and never land on another row's cabinets or
    aisles, a unit, a PDU or a cage; a moved row's aisles never cover other cabinets (shared aisles between paired rows are fine). */
export function canMoveRows(m:DcModel,slotIds:Iterable<string>,dx:number,dy:number):{ok:boolean;why?:string}{
 if(!dx&&!dy)return {ok:false,why:'No move'};
 for(const {hall,rows} of rowsOfSlots(m,slotIds)){const moving=new Set(rows.map(r=>r.id)),others=hall.rows.filter(r=>!moving.has(r.id));
  const fixed:{rect:Rect;label:string}[]=[...others.map(r=>({rect:rowRect(r),label:`row ${r.name}`})),...hall.crah.map((u,i)=>({rect:{x:u.x,y:u.y,w:2.5,d:.9},label:`CRAH-${i+1}`})),...hall.pdus.map(p=>({rect:{x:p.x,y:p.y,w:.8,d:1.2},label:p.kind==='rpp'?'RPP':'PDU'})),...(hall.cages??[]).map(c=>({rect:c.rect,label:`cage ${c.name}`}))];
  for(const r of rows){const rr=rowRect(r),n={x:rr.x+dx,y:rr.y+dy,w:rr.w,d:rr.d};
   if(n.x<hall.x+.3||n.y<hall.y+.3||n.x+n.w>hall.x+hall.w-.3||n.y+n.d>hall.y+hall.d-.3)return {ok:false,why:`Row ${r.name} would leave ${hall.name}`};
   for(const f of fixed)if(overlap(n,f.rect))return {ok:false,why:`Row ${r.name} would land on ${f.label}`};
   for(const o of others)for(const a of aisles(o))if(overlap(n,a))return {ok:false,why:`Row ${r.name} would block row ${o.name}'s aisle`};
   for(const a of aisles(r,dx,dy))for(const o of others)if(overlap(a,rowRect(o)))return {ok:false,why:`Row ${r.name}'s aisle would run into row ${o.name}`};}}
 return {ok:true};
}
/** Move the rows holding these slots by (dx, dy) metres (snapped to tiles), with their trays and busway; refuses with a reason. */
export function moveRows(board:Board,siteId:string,slotIds:string[],dx0:number,dy0:number):{board:Board;ok:boolean;msg:string}{
 const m=readDc(dcSite(board,siteId));if(!m)return {board,ok:false,msg:'No data-center model'};
 const dx=snapTiles(dx0),dy=snapTiles(dy0),chk=canMoveRows(m,slotIds,dx,dy);if(!chk.ok)return {board,ok:false,msg:chk.why??'Cannot move'};
 const ids=new Set(slotIds);let names:string[]=[];
 const b=withDc(board,siteId,mm=>{for(const {hall,rows} of rowsOfSlots(mm,ids)){names=[...names,...rows.map(r=>r.name)];
  for(const r of rows){r.x=+(r.x+dx).toFixed(2);r.y=+(r.y+dy).toFixed(2);
   for(const t of hall.trays)if(t.id.endsWith(`-${r.id}`))t.path=t.path.map(([x,y])=>[+(x+dx).toFixed(2),+(y+dy).toFixed(2)]);
   for(const bw of hall.busways)if(bw.id.includes(`-bus-${r.name}-`))bw.path=bw.path.map(([x,y])=>[+(x+dx).toFixed(2),+(y+dy).toFixed(2)]);}
  layoutTrays(hall);}});
 const dist=`${Math.abs(dx)>1e-6?`${dx>0?'+':''}${dx.toFixed(1)} m x`:''}${Math.abs(dx)>1e-6&&Math.abs(dy)>1e-6?', ':''}${Math.abs(dy)>1e-6?`${dy>0?'+':''}${dy.toFixed(1)} m y`:''}`;
 return {board:b,ok:true,msg:`Moved row${names.length>1?'s':''} ${names.join(', ')} by ${dist} (${Math.round(Math.hypot(dx,dy)/TILE_M)} tile${Math.round(Math.hypot(dx,dy)/TILE_M)===1?'':'s'}).`};
}
/** Delete cabinet positions: built cabinets leave the board (their devices go to the staging bench, cables kept); rows
    left empty are removed with their trays and busway; the plant is re-sized. */
export function removeSlots(board:Board,siteId:string,slotIds:string[]):{board:Board;msg:string;n:number}{
 const m=readDc(dcSite(board,siteId));if(!m)return {board,msg:'',n:0};
 const ids=new Set(slotIds),racks=new Set(allSlots(m).filter(p=>ids.has(p.slot.id)&&p.slot.rackId).map(p=>p.slot.rackId!));let n=0,rowsGone=0;
 let b=withDc(board,siteId,mm=>{for(const h of mm.halls){for(const r of h.rows){const before=r.racks.length;r.racks=r.racks.filter(s=>!ids.has(s.id));n+=before-r.racks.length;r.racks.forEach((s,i)=>{s.position=i;});}
  const empty=new Set(h.rows.filter(r=>!r.racks.length).map(r=>r.id));rowsGone+=empty.size;
  h.rows=h.rows.filter(r=>!empty.has(r.id));h.trays=h.trays.filter(t=>![...empty].some(id=>t.id.endsWith(`-${id}`)));
  const names=new Set(m.halls.flatMap(hh=>hh.rows).filter(r=>empty.has(r.id)).map(r=>r.name));h.busways=h.busways.filter(bw=>![...names].some(nm=>bw.id.includes(`-bus-${nm}-`)));
  for(const r of h.rows)if(r.racks.length)layoutTrays(h);}});
 const benched=b.devices.filter(d=>d.rack&&racks.has(d.rack)).length;
 b={...b,racks:b.racks.filter(r=>!racks.has(r.id)),devices:b.devices.map(d=>d.rack&&racks.has(d.rack)?{...d,rack:'',unit:1,zeroU:undefined}:d)};
 b=resizePlant(b,siteId);
 return {board:b,n,msg:`Deleted ${n} cabinet position${n===1?'':'s'}${racks.size?` (${racks.size} built)`:''}${rowsGone?`, ${rowsGone} empty row${rowsGone===1?'':'s'} removed`:''}${benched?`; ${benched} device${benched===1?'':'s'} moved to the staging bench`:''}. Undo with Ctrl+Z.`};
}
