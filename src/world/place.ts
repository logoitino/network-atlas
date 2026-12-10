/* Deterministic positions of devices and racks inside a site (world/site units), shared by the 2D map, the 3D city and
   the semantic-zoom furnishing (pure, no React). */
import {deviceUnits,type Board,type Device,type Site} from '../board.ts';
import {devicesIn,zoneForRole,zonesOnFloor} from './sites.ts';
import {deviceRole} from '../roles.ts';
import {readDc,slotOfRack} from '../dc/model.ts';
import type {Rack,SiteZone} from '../board.ts';
type Rect={x:number;y:number;w:number;h:number};
/** v50 QA P1-1: the zone a rack (or a device) belongs to inside its building. Planner data centres tag racks with the HALL
    ('hall-1', row 'B') while the site's zones are its row slots ('h1-hall-1-row-b-10' = "Hall 1 · Row B"): map hall + row to
    that slot, then any row of the hall, then any row/cage, then the largest room — never outside the building. */
export function resolveZone(site:Site,zone:string|undefined,row?:string,index=0,name=''):SiteZone|undefined{
 const zs=(site.zones??[]).filter(z=>z.kind!=='yard');if(!zs.length)return;
 const exact=zone?zs.find(z=>z.id===zone):undefined;if(exact)return exact;
 const hall=/hall[\s_-]*(\d+)/i.exec(zone??'')?.[1]??/hall[\s_-]*(\d+)/i.exec(name)?.[1],r=(row??'').trim().toUpperCase();
 const rows=zs.filter(z=>z.kind==='row'||z.kind==='cage');
 const inHall=hall?rows.filter(z=>new RegExp(`hall\\s*${hall}\\b`,'i').test(z.name)):[];
 const rowOf=(z:SiteZone)=>/row\s*([a-z0-9]+)\s*$/i.exec(z.name)?.[1]?.toUpperCase();
 if(r){const m=(inHall.length?inHall:rows).find(z=>rowOf(z)===r);if(m)return m;}
 const pool=inHall.length?inHall.filter(z=>z.kind==='row'):rows.filter(z=>z.kind==='row');
 if(pool.length){const k=r?Math.max(0,r.charCodeAt(0)-65):index;return pool[k%pool.length];}
 if(rows.length)return rows[index%rows.length];
 return [...zs].sort((a,b)=>b.w*b.h-a.w*a.h)[0];
}
/** Positions of devices/racks inside a site (world coordinates), deterministic grid per zone. */
export function placeDevices(board:Board,site:Site,floor:number):{dev:Map<string,{x:number;y:number}>;rack:Map<string,Rect>;hidden:Set<string>}{
 const dev=new Map<string,{x:number;y:number}>(),rack=new Map<string,Rect>(),hidden=new Set<string>();
 const zones=new Map((site.zones??[]).map(z=>[z.id,z])),onFloor=new Set(zonesOnFloor(site,floor).map(z=>z.id));
 const ds=devicesIn(board,site.id),racks=board.racks.filter(r=>r.site===site.id);
 const byZone=new Map<string,{racks:typeof racks;devs:Device[]}>();
 const slot=(z:string)=>byZone.get(z)??byZone.set(z,{racks:[],devs:[]}).get(z)!;
 racks.forEach((r:Rack,i)=>slot(resolveZone(site,r.zone,r.row,i,r.name)?.id??'').racks.push(r));
 ds.forEach((d,i)=>{if(d.rack&&racks.some(r=>r.id===d.rack))return;
  // a zone the site does not have (planner hall ids…) maps like a rack's; a device with no zone stays in the "not placed" strip
  const z=d.zone&&!zones.has(d.zone)?(resolveZone(site,d.zone,undefined,i,d.name)?.id??zoneForRole(site,deviceRole(d,board),i)):d.zone&&zones.has(d.zone)?d.zone:'';
  slot(z??'').devs.push(d);});
 for(const [zid,g] of byZone){
  const z:Rect=zid?zones.get(zid)!:{x:8,y:site.h+14,w:site.w-16,h:60};
  if(zid&&!onFloor.has(zid)){for(const d of g.devs)hidden.add(d.id);for(const r of g.racks)for(const d of ds)if(d.rack===r.id)hidden.add(d.id);continue;}
  const pad=Math.min(10,z.w*0.08,z.h*0.08),ix=site.x+z.x+pad,iy=site.y+z.y+pad,iw=z.w-2*pad,ih=z.h-2*pad;
  // racks: a row along the top of the zone (6 m deep rows in halls → vertical racks)
  const rw=Math.max(5,Math.min(22,iw/Math.max(1,g.racks.length)-4)),rh=Math.max(8,Math.min(46,ih*(g.devs.length?0.55:0.9)));
  /* v51: racks spread along their row the way a hall fills it — at the floor plan's slot position when the site has a DC model,
     else evenly spaced in rack order (the number in its name, then board order) — never bunched at the row's west end */
  const dm=g.racks.length?readDc(site):undefined,num=(n:string)=>Number(/(\d+)(?!.*\d)/.exec(n)?.[1]??NaN);
  const order=g.racks.map((r,i)=>({r,i,slot:dm?slotOfRack(dm,r.id):undefined,n:num(r.name)})).sort((a,b)=>(a.slot&&b.slot?a.slot.slot.position-b.slot.slot.position:0)||((Number.isFinite(a.n)&&Number.isFinite(b.n))?a.n-b.n:0)||a.i-b.i);
  const at=new Map(order.map((o,k)=>[o.r.id,o.slot?(o.slot.slot.position+.5)/Math.max(1,o.slot.row.racks.length):(k+.5)/order.length]));
  g.racks.forEach(r=>{const f=at.get(r.id)!,x=Math.max(ix,Math.min(ix+iw-rw,ix+f*iw-rw/2)),rr={x,y:iy,w:rw,h:rh};rack.set(r.id,rr);
   // rack-mounted gear at its rack unit (U1 at the bottom)
   for(const d of ds)if(d.rack===r.id){const u=Math.max(1,deviceUnits(d)),top=d.unit+u-1;dev.set(d.id,{x:rr.x+rr.w/2,y:rr.y+1+(rr.h-2)*(1-(top-u/2)/r.units)});}});
  const top=g.racks.length?iy+rh+6:iy,area=ih-(top-iy),n=g.devs.length;
  if(!n)continue;const cols=Math.max(1,Math.ceil(Math.sqrt(n*iw/Math.max(1,area)))),rows=Math.ceil(n/cols);
  g.devs.forEach((d,i)=>dev.set(d.id,{x:ix+iw*((i%cols)+0.5)/cols,y:top+area*(Math.floor(i/cols)+0.5)/rows}));
 }
 return {dev,rack,hidden};
}

