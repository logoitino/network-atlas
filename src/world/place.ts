/* Deterministic positions of devices and racks inside a site (world/site units), shared by the 2D map, the 3D city and
   the semantic-zoom furnishing (pure, no React). */
import {deviceUnits,type Board,type Device,type Site} from '../board.ts';
import {devicesIn,zonesOnFloor} from './sites.ts';
type Rect={x:number;y:number;w:number;h:number};
/** Positions of devices/racks inside a site (world coordinates), deterministic grid per zone. */
export function placeDevices(board:Board,site:Site,floor:number):{dev:Map<string,{x:number;y:number}>;rack:Map<string,Rect>;hidden:Set<string>}{
 const dev=new Map<string,{x:number;y:number}>(),rack=new Map<string,Rect>(),hidden=new Set<string>();
 const zones=new Map((site.zones??[]).map(z=>[z.id,z])),onFloor=new Set(zonesOnFloor(site,floor).map(z=>z.id));
 const ds=devicesIn(board,site.id),racks=board.racks.filter(r=>r.site===site.id);
 const byZone=new Map<string,{racks:typeof racks;devs:Device[]}>();
 const slot=(z:string)=>byZone.get(z)??byZone.set(z,{racks:[],devs:[]}).get(z)!;
 for(const r of racks)slot(r.zone&&zones.has(r.zone)?r.zone:'').racks.push(r);
 for(const d of ds){if(d.rack&&racks.some(r=>r.id===d.rack))continue;slot(d.zone&&zones.has(d.zone)?d.zone:'').devs.push(d);}
 for(const [zid,g] of byZone){
  const z:Rect=zid?zones.get(zid)!:{x:8,y:site.h+14,w:site.w-16,h:60};
  if(zid&&!onFloor.has(zid)){for(const d of g.devs)hidden.add(d.id);for(const r of g.racks)for(const d of ds)if(d.rack===r.id)hidden.add(d.id);continue;}
  const pad=Math.min(10,z.w*0.08,z.h*0.08),ix=site.x+z.x+pad,iy=site.y+z.y+pad,iw=z.w-2*pad,ih=z.h-2*pad;
  // racks: a row along the top of the zone (6 m deep rows in halls → vertical racks)
  const rw=Math.max(5,Math.min(22,iw/Math.max(1,g.racks.length)-4)),rh=Math.max(8,Math.min(46,ih*(g.devs.length?0.55:0.9)));
  g.racks.forEach((r,i)=>{const rr={x:ix+i*(rw+4),y:iy,w:rw,h:rh};rack.set(r.id,rr);
   // rack-mounted gear at its rack unit (U1 at the bottom)
   for(const d of ds)if(d.rack===r.id){const u=Math.max(1,deviceUnits(d)),top=d.unit+u-1;dev.set(d.id,{x:rr.x+rr.w/2,y:rr.y+1+(rr.h-2)*(1-(top-u/2)/r.units)});}});
  const top=g.racks.length?iy+rh+6:iy,area=ih-(top-iy),n=g.devs.length;
  if(!n)continue;const cols=Math.max(1,Math.ceil(Math.sqrt(n*iw/Math.max(1,area)))),rows=Math.ceil(n/cols);
  g.devs.forEach((d,i)=>dev.set(d.id,{x:ix+iw*((i%cols)+0.5)/cols,y:top+area*(Math.floor(i/cols)+0.5)/rows}));
 }
 return {dev,rack,hidden};
}

