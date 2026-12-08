/* v37: one rack layout for every DC view. The floor plan, the 3D racks view and the rack elevation read rack
   positions, order, names and inter-rack cable routes from here, so all three agree:
   - a board with a data-center site uses the floor-plan positions (DcModel slots);
   - any other board gets the same hot/cold-aisle row pairing the floor plan would build (virtualModel).
   Units: metres. 3D convention (RackScene): x → right, z → toward the viewer, front of a rack faces +z at yaw 0. */
import {rackRow,type Board} from '../board.ts';
import {CABINETS} from './catalog.ts';
import {allSlots,crahRect as crahRectOf,dcSite,readDc,routeSlots,rowRect as rowRectOf,slotOfRack,virtualModel,TRAY_HEIGHT_M,type DcModel,type PlacedSlot} from './model.ts';
import {spaces as spacesOf,zoneRole as zoneRoleOf} from './structured.ts';

export type RackPlace={rackId:string;/** floor-plan code, e.g. "B01" */code:string;/** "B01 · Compute rack 01" (code alone when the board name is just the code) */label:string;
 row:string;hall:string;/** order in the elevation: by hall, row, position */order:number;
 /** cabinet centre on the floor (m), centred on the layout */x:number;z:number;/** 0 = front faces +z (south-facing row), π = front faces −z */yaw:number;
 widthM:number;depthM:number;heightM:number};
export type RackLayout={racks:Map<string,RackPlace>;/** ids in elevation order */order:string[];/** centre subtracted from model coordinates */origin:[number,number];model:DcModel;trayY:number};

const cache=new WeakMap<Board,{sig:string;m:DcModel;L:RackLayout}>();
/** The site whose model holds this board's racks (first data-center site that knows any of them), else a virtual hall. */
export function layoutModel(board:Board):DcModel{
 for(const s of board.sites??[]){if(s.kind!=='datacenter')continue;const m=readDc(dcSite(board,s.id));if(m&&board.racks.some(r=>slotOfRack(m,r.id)))return m;}
 return virtualModel(board);
}
export function rackLayout(board:Board):RackLayout{
 const m=layoutModel(board),sig=board.racks.map(r=>`${r.id}|${r.row??''}|${r.name}`).join(',')+'#'+JSON.stringify(m.halls.map(h=>h.rows.map(r=>[r.x,r.y,r.facing,r.racks.map(x=>x.rackId+x.cabinet)])));
 const hit=cache.get(board);if(hit&&hit.m===m&&hit.sig===sig)return hit.L;
 const placed=new Map<string,PlacedSlot>();for(const p of allSlots(m))if(p.slot.rackId)placed.set(p.slot.rackId,p);
 // racks the model does not place (added after the floor plan): an extra row behind the last one, in board order
 const ps=[...placed.values()],minX=ps.length?Math.min(...ps.map(p=>p.rect.x)):0,maxX=ps.length?Math.max(...ps.map(p=>p.rect.x+p.rect.w)):0,minY=ps.length?Math.min(...ps.map(p=>p.rect.y)):0,maxY=ps.length?Math.max(...ps.map(p=>p.rect.y+p.rect.d)):0;
 const ox=(minX+maxX)/2,oz=(minY+maxY)/2;
 const hallIdx=new Map(m.halls.map((h,i)=>[h.id,i])),rows:RackPlace[]=[];let extra=0;
 for(const r of board.racks){const p=placed.get(r.id);
  if(p){const c=CABINETS[p.slot.cabinet],code=`${p.row.name}${String(p.slot.position+1).padStart(2,'0')}`,nm=r.name?.trim()??'';
   rows.push({rackId:r.id,code,label:!nm||nm===code||nm.endsWith(code)?code:`${code} · ${nm}`,row:p.row.name,hall:p.hall.name,order:(hallIdx.get(p.hall.id)??0)*1e6+(p.row.name.charCodeAt(0))*1e3+p.slot.position,
    x:p.rect.x+p.rect.w/2-ox,z:p.rect.y+p.rect.d/2-oz,yaw:p.row.facing==='south'?0:Math.PI,widthM:p.rect.w,depthM:p.rect.d,heightM:(c?.heightMm??2000)/1000});}
  else{const code=`${rackRow(r)}${String(++extra).padStart(2,'0')}+`;rows.push({rackId:r.id,code,label:r.name||code,row:rackRow(r),hall:'',order:9e6+extra,x:minX-ox+extra*.7-.35,z:maxY-oz+2.4,yaw:0,widthM:.6,depthM:1.07,heightM:2});}
 }
 rows.sort((a,b)=>a.order-b.order);rows.forEach((p,i)=>{p.order=i;});
 const out:RackLayout={racks:new Map(rows.map(p=>[p.rackId,p])),order:rows.map(p=>p.rackId),origin:[ox,oz],model:m,trayY:TRAY_HEIGHT_M};
 cache.set(board,{sig,m,L:out});return out;
}
/** Overhead route between two racks as installed: up from rack A's top into its row raceway, along it to the spine,
    along the spine, into rack B's row raceway and down onto rack B. 3D points [x,y,z] in rackLayout coordinates;
    undefined for the same rack or an unplaced rack (draw those locally). */
export function overheadRoute(board:Board,rackA:string,rackB:string,lane=0):{points:[number,number,number][];lengthM:number;trays:string[]}|undefined{
 if(rackA===rackB)return;const L=rackLayout(board),m=L.model,a=slotOfRack(m,rackA),b=slotOfRack(m,rackB),pa=L.racks.get(rackA),pb=L.racks.get(rackB);if(!a||!b||!pa||!pb)return;
 const r=routeSlots(a,b),[ox,oz]=L.origin,y=L.trayY+lane*.012,off=lane*.02;
 const pts:[number,number,number][]=[[pa.x,pa.heightM,pa.z],...r.path.map(([x,z])=>[x-ox+off,y,z-oz+off] as [number,number,number]),[pb.x,pb.heightM,pb.z]];
 // first and last overhead points sit straight above the rack tops (vertical drops)
 pts[1]=[pa.x,y,pts[1][2]];pts[pts.length-2]=[pb.x,y,pts[pts.length-2][2]];
 return {points:pts,lengthM:r.lengthM,trays:r.trays};
}
/** Elevation (2D, racks side by side) route for an inter-rack cable: up the rack's cable manager to the top, along a
    tray band drawn ABOVE the rack headers, down the far rack — never a straight rack-to-rack chord across fronts.
    a / b: port points; topY: y of the rack tops (headers sit above it); bandY: tray band y (< header y). lane spreads cables. */
export function elevationRoute(a:{x:number;y:number;side:-1|1},b:{x:number;y:number;side:-1|1},bandY:number,lane=0,manager=12):[number,number][]{
 const ya=bandY-lane*3,ax=a.x+a.side*manager,bx=b.x+b.side*manager;
 return [[a.x,a.y],[ax,a.y],[ax,ya],[bx,ya],[bx,b.y],[b.x,b.y]];
}

// ───────────────────────────── v38: "Show me" focus targets for the floor plan
/** What a guide step wants the floor plan to show. `role` picks site spaces by TIA role (ER, MMR, MDA, ELEC, MECH…);
    `id` picks one element (zone, hall, row id or name, rack id, slot id, tray, CRAH/CDU/floor-PDU id, entrance id). */
export type DcFocus={kind:'zone'|'space'|'hall'|'row'|'rack'|'slot'|'tray'|'crah'|'cdu'|'pdu'|'entrance'|'tmgb'|'site';id?:string;role?:import('./structured.ts').SpaceRole['tia'];label?:string};
export type FocusRect={x:number;y:number;w:number;d:number;label:string};
/** Floor-plan rectangles (site metres) for a focus target; [] when nothing matches. */
export function focusRects(board:Board,siteId:string,f:DcFocus):FocusRect[]{
 const s=dcSite(board,siteId),m=readDc(s);if(!s||!m)return [];
 const zones=s.zones??[],out:FocusRect[]=[],sq=(x:number,y:number,r:number,label:string)=>out.push({x:x-r,y:y-r,w:2*r,d:2*r,label});
 const role=f.role,id=f.id;
 if(f.kind==='site'){out.push({x:0,y:0,w:s.w,d:s.h,label:f.label??s.name});return out;}
 if(f.kind==='zone'||f.kind==='space'){
  for(const z of zones){if(z.kind==='row'||z.kind==='hall'&&f.kind==='space'&&role!=='HALL')continue;const r=zoneRoleOf(z);if(id?z.id===id:role?r===role:false)out.push({x:z.x,y:z.y,w:z.w,d:z.h,label:f.label??z.name});}
  // rack-level spaces (MDA / HDA / EDA positions) when no zone carries that role
  if(!out.length&&role&&['MDA','HDA','EDA','ZDA'].includes(role)){const L=spacesOf(board,s).filter(x=>x.kind===role);for(const sp of L){const p=allSlots(m).find(q=>q.slot.id===sp.slotId);if(p)out.push({...p.rect,label:f.label??`${role} ${sp.label}`});}}
  return out;}
 for(const h of m.halls){
  if(f.kind==='hall'&&(!id||h.id===id||h.name===id))out.push({x:h.x,y:h.y,w:h.w,d:h.d,label:f.label??h.name});
  if(f.kind==='row')for(const r of h.rows)if(r.id===id||r.name===id){const rr=rowRectOf(r);out.push({...rr,label:f.label??`Row ${r.name}`});}
  if(f.kind==='tray')for(const t of h.trays)if(!id||t.id===id||t.kind===id){const xs=t.path.map(p=>p[0]),ys=t.path.map(p=>p[1]),x0=Math.min(...xs),y0=Math.min(...ys);out.push({x:x0-.2,y:y0-.2,w:Math.max(...xs)-x0+.4,d:Math.max(...ys)-y0+.4,label:f.label??t.id});}
  if(f.kind==='crah')for(const u of h.crah)if(!id||u.id===id){const b=crahRectOf(u);out.push({...b,label:f.label??'CRAH'});}
  if(f.kind==='cdu')for(const u of h.cdus??[])if(!id||u.id===id)out.push({x:u.x,y:u.y,w:.6,d:1.2,label:f.label??'CDU'});
  if(f.kind==='pdu')for(const u of h.pdus)if(!id||u.id===id)out.push({x:u.x,y:u.y,w:.8,d:1.2,label:f.label??(u.kind==='rpp'?'RPP':'PDU')});
 }
 if(f.kind==='rack'||f.kind==='slot')for(const p of allSlots(m))if(f.kind==='rack'?p.slot.rackId===id:p.slot.id===id)out.push({...p.rect,label:f.label??(p.slot.label??p.slot.id)});
 const fac=m.facility;
 if(f.kind==='entrance')for(const e of fac?.entrances??[])if(!id||e.id===id)sq(e.x,e.y,.8,f.label??e.name);
 if(f.kind==='tmgb'&&fac?.grounding.tmgb)sq(fac.grounding.tmgb.x,fac.grounding.tmgb.y,.6,f.label??'TMGB');
 return out;
}
