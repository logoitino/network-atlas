/* Semantic zoom for the 3D city (pure, unit-tested in tests/world-zoom.test.ts).
   CITY (massing + WAN arcs) → SITE (roof lifts, walls go x-ray, rooms and gear fade in) → BUILDING (cutaway: walls cut
   to waist height, every device in its room, ceiling APs, racks with their gear, cable trays).
   The reveal of each site is a continuous 0…1 value from the camera's distance to that site (relative to its size),
   smoothed with a critically damped follow so nothing pops; the level badge uses hysteresis so it never flickers.
   Also holds the hand-off between the city and the Network Builder ("Open in Network Builder" / "Back to city"). */
import {deviceUnits,type Board,type Device,type Site,type SiteZone} from '../board.ts';
import {deviceRole,type Role} from '../roles.ts';
import {devicesIn,zonesOnFloor} from './sites.ts';
import {placeDevices} from './place.ts';
import {springAt} from '../motion/index.ts';

export type ZoomLevel='city'|'site'|'building';
const clamp01=(v:number)=>Math.min(1,Math.max(0,v));
export const smoothstep=(a:number,b:number,x:number)=>{const t=clamp01((x-a)/(b-a||1e-9));return t*t*(3-2*t);};

/** Distances (in units of the site's footprint radius) where the reveal starts and completes. */
export const REVEAL_FAR=3.4,REVEAL_NEAR=1.35;
/** Reveal (0 = closed building, 1 = full cutaway) for a camera `dist` metres from a site of footprint radius `radius`. */
export function revealFor(dist:number,radius:number):number{
 const r=Math.max(1,radius),x=dist/r;
 return 1-smoothstep(REVEAL_NEAR,REVEAL_FAR,x);
}
/** Level of detail with hysteresis (enter thresholds above exit thresholds), so a camera resting on a threshold is stable. */
export function levelFor(reveal:number,prev:ZoomLevel='city'):ZoomLevel{
 if(prev==='building')return reveal>=.72?'building':reveal>=.08?'site':'city';
 if(prev==='site')return reveal>=.85?'building':reveal>=.06?'site':'city';
 return reveal>=.85?'building':reveal>=.14?'site':'city';
}
/** How each layer follows the reveal: the roof lifts away first, walls go x-ray, then the interior fades in and the
    walls drop to a waist-height cutaway. */
export function layerMix(reveal:number){
 const r=clamp01(reveal);
 return {
  roof:1-smoothstep(.04,.42,r),                 // roof opacity
  roofLift:smoothstep(.04,.42,r),               // 0…1 → roof rises a little as it fades
  walls:1-.9*smoothstep(.12,.62,r),             // shell opacity (never fully gone: the outline keeps context)
  interior:smoothstep(.18,.7,r),                // rooms, furniture, devices
  labels:smoothstep(.6,.92,r),                  // room + device labels
 };
}
/** Critically damped follow toward `goal` (time constant tau seconds); reduced motion snaps. */
export function damp(cur:number,goal:number,dt:number,tau=.14,reduced=false):number{
 if(reduced||tau<=0)return goal;const k=Math.exp(-Math.max(0,dt)/tau);const v=goal+(cur-goal)*k;return Math.abs(v-goal)<1e-4?goal:v;
}
export type SiteDisc={id:string;cx:number;cz:number;radius:number};
/** The site the camera is "looking into": nearest to the orbit target, scored by distance in site radii. */
export function focusSite(target:{x:number;z:number},sites:readonly SiteDisc[],within=1.6):string|undefined{
 let best:string|undefined,score=Infinity;
 for(const s of sites){const d=Math.hypot(target.x-s.cx,target.z-s.cz)/Math.max(1,s.radius);if(d<within&&d<score){score=d;best=s.id;}}
 return best;
}
/** Minimum city-overview distance so any site centred under the camera clears REVEAL_FAR and exits site hysteresis. */
export function cityFitDistance(baseDist:number,target:{x:number;z:number},sites:readonly SiteDisc[]):number{
 let d=baseDist;
 for(const s of sites){const off=Math.hypot(target.x-s.cx,target.z-s.cz);if(off<s.radius*1.6)d=Math.max(d,s.radius*(REVEAL_FAR+.25)+off+4);}
 return d;
}
/** LOD budget: interiors are built and drawn only for the few most-revealed sites (smooth with 2000-device worlds). */
export function interiorBudget(reveals:ReadonlyMap<string,number>,max=4,min=.01):Set<string>{
 return new Set([...reveals].filter(([,r])=>r>min).sort((a,b)=>b[1]-a[1]).slice(0,max).map(([id])=>id));
}

/* ------------------------------------------------------------------ furnishing (metres; 1 site unit = 0.1 m) */
export type Item={kind:'desk'|'chair'|'table'|'sofa'|'bed'|'tvstand'|'shelf'|'rack'|'tray'|'wall'|'counter'|'rug'|'plant';floor?:number;x:number;y:number;z:number;w:number;h:number;d:number;color:string};
export type DevPlace={id:string;role:Role;x:number;y:number;z:number;w:number;h:number;d:number;shape:'box'|'disc';zone?:string;floor:number};
const S=.1,FLOOR_H=3.6;
const homeRoom=(z:SiteZone)=>/living|lounge|family/i.test(z.name)?'living':/bed/i.test(z.name)?'bed':/office|study/i.test(z.name)?'office':/kitchen|dining/i.test(z.name)?'kitchen':'other';
/** Where everything inside a site goes in 3D: devices by role (APs on the ceiling, PCs and phones on desks, the TV on a
    stand, rack gear at its rack unit), plus the furniture, racks, trays and cut-down walls around them. */
export function furnishSite(board:Board,site:Site):{items:Item[];devices:DevPlace[]}{
 const items:Item[]=[],devices:DevPlace[]=[];const floors=Math.max(1,site.floors??1),home=site.kind==='home';
 const ceil=home?2.7:3.2,all=devicesIn(board,site.id),racks=new Map(board.racks.map(r=>[r.id,r]));
 for(let f=1;f<=floors;f++){const yb=(f-1)*FLOOR_H,placed=placeDevices(board,site,f),i0=items.length;
  const zones=zonesOnFloor(site,f).filter(z=>z.kind!=='yard');
  // cutaway walls: waist-height partitions on every room edge (a door gap on the long side)
  for(const z of zones){const x0=(site.x+z.x)*S,z0=(site.y+z.y)*S,w=z.w*S,d=z.h*S,t=.12,h=home?1.1:1.2,c=home?'#efe7da':'#e3e7ea';
   items.push({kind:'wall',x:x0+w/2,y:yb+h/2,z:z0,w,h,d:t,color:c},{kind:'wall',x:x0,y:yb+h/2,z:z0+d/2,w:t,h,d,color:c},{kind:'wall',x:x0+w,y:yb+h/2,z:z0+d/2,w:t,h,d,color:c});
   const gap=Math.min(1.2,w*.3);items.push({kind:'wall',x:x0+(w-gap)/4,y:yb+h/2,z:z0+d,w:(w-gap)/2,h,d:t,color:c},{kind:'wall',x:x0+w-(w-gap)/4,y:yb+h/2,z:z0+d,w:(w-gap)/2,h,d:t,color:c});
   if(home){const k=homeRoom(z),cx=x0+w/2,cz=z0+d/2;
    if(k==='living'){items.push({kind:'rug',x:cx,y:yb+.13,z:cz,w:Math.min(3,w*.55),h:.02,d:Math.min(2.2,d*.45),color:'#b9837a'},{kind:'plant',x:x0+.5,y:yb+.45,z:z0+.5,w:.45,h:.9,d:.45,color:'#5f8f4a'});items.push({kind:'sofa',x:cx,y:yb+.4,z:z0+d*.72,w:Math.min(2.4,w*.5),h:.8,d:.9,color:'#8a9bb0'},{kind:'tvstand',x:cx,y:yb+.25,z:z0+.45,w:Math.min(1.8,w*.4),h:.5,d:.45,color:'#6b5a4b'});}
    else if(k==='bed')items.push({kind:'bed',x:cx,y:yb+.3,z:cz,w:Math.min(1.8,w*.5),h:.6,d:Math.min(2.1,d*.6),color:'#d9d2c5'});
    else if(k==='kitchen')items.push({kind:'counter',x:cx,y:yb+.45,z:z0+.4,w:w*.8,h:.9,d:.6,color:'#cfc8bd'});}
   if(z.kind==='mdf'||z.kind==='idf'||z.kind==='row'||z.kind==='cage'||z.kind==='mmr'||z.kind==='closet'&&!home)
    items.push({kind:'tray',x:x0+w/2,y:yb+ceil-.35,z:z0+Math.min(d*.3,1.6),w:w*.9,h:.08,d:.45,color:'#9aa6ad'});}
  // racks (standard 600 mm × 1070 mm × 42U), aligned in a row along the zone's top
  for(const [rid,r] of placed.rack){const rk=racks.get(rid);const cx=(r.x+r.w/2)*S,cz=r.y*S+.6;
   items.push({kind:'rack',x:cx,y:yb+1.0,z:cz,w:Math.min(.6,Math.max(.45,r.w*S*.8)),h:2.0,d:1.07,color:'#1f2d36'});
   for(const d of all){if(d.rack!==rid||placed.hidden.has(d.id))continue;const u=Math.max(1,deviceUnits(d)),units=rk?.units??42,uh=1.9/units;
    devices.push({id:d.id,role:deviceRole(d,board),x:cx,y:yb+.05+((d.unit-1)+u/2)*uh,z:cz+.02,w:.5,h:Math.max(.03,u*uh*.92),d:1.08,shape:'box',zone:rk?.zone,floor:f});}}
  // loose devices by role
  const zoneOf=(d:Device)=>site.zones?.find(z=>z.id===d.zone);
  for(const d of all){if(d.rack&&placed.rack.has(d.rack))continue;const q=placed.dev.get(d.id);if(!q||placed.hidden.has(d.id))continue;
   const zf=zoneOf(d)?.floor??1;if(zf!==f&&!(f===1&&!d.zone))continue;const role=deviceRole(d,board),x=q.x*S,z=q.y*S,zn=zoneOf(d);
   const tv=/\btv\b|television|roku|apple ?tv|chromecast/i.test(d.name);
   if(role==='ap'){devices.push({id:d.id,role,x,y:yb+ceil-.06,z,w:.36,h:.06,d:.36,shape:'disc',zone:d.zone,floor:f});continue;}
   if(tv){items.push({kind:'tvstand',x,y:yb+.25,z,w:1.3,h:.5,d:.4,color:'#6b5a4b'});devices.push({id:d.id,role,x,y:yb+.5+.4,z,w:1.2,h:.7,d:.06,shape:'box',zone:d.zone,floor:f});continue;}
   if(role==='camera'){devices.push({id:d.id,role,x,y:yb+ceil-.35,z,w:.14,h:.14,d:.24,shape:'box',zone:d.zone,floor:f});continue;}
   if(role==='pc'||role==='laptop'||role==='phone'){items.push({kind:'desk',x,y:yb+.37,z,w:1.4,h:.74,d:.7,color:'#b98e62'},{kind:'chair',x,y:yb+.25,z:z+.62,w:.5,h:.5,d:.5,color:'#3f4b56'},{kind:'chair',x,y:yb+.75,z:z+.84,w:.5,h:.55,d:.08,color:'#3f4b56'});
    const dims=role==='pc'?{w:.56,h:.36,d:.05,y:.74+.26}:role==='laptop'?{w:.34,h:.03,d:.24,y:.74+.02}:{w:.2,h:.08,d:.18,y:.74+.05};
    devices.push({id:d.id,role,x:role==='phone'?x+.45:x,y:yb+dims.y,z,w:dims.w,h:dims.h,d:dims.d,shape:'box',zone:d.zone,floor:f});continue;}
   // network / server gear outside a rack: on a shelf (home) or a small table / wall-mount
   const onShelf=home||zn?.kind==='closet';items.push({kind:onShelf?'shelf':'table',x,y:yb+.45,z,w:.8,h:.9,d:.5,color:onShelf?'#b8a88f':'#aab4ba'});
   const big=role==='server'||role==='storage'||role==='gpu';
   devices.push({id:d.id,role,x,y:yb+.9+(big?.12:.05),z,w:big?.48:.42,h:big?.22:.08,d:big?.6:.28,shape:'box',zone:d.zone,floor:f});}
  for(let i=i0;i<items.length;i++)items[i].floor=f;
 }
 return {items,devices};
}

/** Floor shown in a multi-storey cutaway: everything above it is cut away. Default: the lowest floor with network gear. */
export function defaultFloor(devices:readonly Pick<DevPlace,'floor'|'role'>[]):number{
 const net=devices.filter(d=>d.role!=='pc'&&d.role!=='laptop'&&d.role!=='phone'&&d.role!=='camera');
 return Math.min(...(net.length?net:devices).map(d=>d.floor),Infinity)===Infinity?1:Math.min(...(net.length?net:devices).map(d=>d.floor));
}
/** Device pins (screen-space name tags) for a revealed building: the most important gear first, capped for big sites. */
const PIN_ORDER:Role[]=['internet','router','firewall','core','fabric','switch','rsw','ap','server','storage','gpu','pc','laptop','phone','camera','patch','power'];
export function pinDevices<T extends Pick<DevPlace,'role'|'floor'>>(devices:readonly T[],floor:number,max=48):T[]{
 return devices.filter(d=>d.floor===floor).map((d,i)=>({d,i,r:PIN_ORDER.indexOf(d.role)})).sort((a,b)=>(a.r<0?99:a.r)-(b.r<0?99:b.r)||a.i-b.i).slice(0,max).map(x=>x.d);
}

/* ------------------------------------------------------------------ city ↔ builder hand-off */
export type Pose={target:[number,number,number];radius:number;yaw:number;pitch:number};
export type WorldReturn={siteId:string;siteName:string;/** room / hall the camera was in ("Hall A") */zone?:string;city:Pose;inside:Pose;returning?:boolean;at:number};
/** One set of durations for every World transition (ms): camera glides, the cross-fade (= --atlas-dur-view) and its start
    so the fade ends exactly as the glide does; floor changes and hover emphasis are shorter. */
/** v46: ONE spring for every World camera move (city → building → room → Builder, tour steps, zoom out): critically
    damped — no overshoot, a soft start and a long gentle settle, the way iOS moves a camera. */
export const WORLD_SPRING={stiffness:90,damping:2*Math.sqrt(90),mass:1};
const SPRING_T=(()=>{let last=0;for(let t=0;t<4;t+=1/240){if(Math.abs(springAt(WORLD_SPRING,t)-1)>.002)last=t;}return last+1/240;})();
/** The spring as an easing curve over its natural duration (0 → 1, monotonic, exactly 1 at the end). */
export const worldEase=(p:number)=>p<=0?0:p>=1?1:Math.min(1,springAt(WORLD_SPRING,p*SPRING_T)/springAt(WORLD_SPRING,SPRING_T));
export const WORLD_MOTION={glide:Math.round(SPRING_T*1000),fade:260,step:Math.round(SPRING_T*600),emphasis:.12} as const;
export const fadeStart=()=>WORLD_MOTION.glide-WORLD_MOTION.fade;
/** Breadcrumb trail: World › Site › Room/Hall (room only once the camera is inside). */
export function crumbTrail(site?:{name:string},zone?:string,level:ZoomLevel='city'):string[]{return ['World',...(site?[site.name]:[]),...(site&&zone&&level==='building'?[zone]:[])];}
/** The room / hall that contains a point (site-relative units), on a floor; data-hall rows report their hall ("Hall A · Row 3" → "Hall A"). */
export function zoneAt(site:Site,x:number,y:number,floor=1):string|undefined{
 const z=(site.zones??[]).filter(q=>q.kind!=='yard'&&(q.floor??1)===floor).find(q=>x>=q.x&&x<=q.x+q.w&&y>=q.y&&y<=q.y+q.h);
 if(!z)return undefined;return z.name.includes(' · ')?z.name.split(' · ')[0]:z.name;
}
let ret:WorldReturn|undefined;const subs=new Set<()=>void>();
export const worldReturn={
 get:()=>ret,
 set(v:WorldReturn|undefined){ret=v;for(const f of subs)f();},
 /** "Back to city": the world view reopens in 3D inside the building and pulls back out to `city`. */
 back(){if(ret){ret={...ret,returning:true};for(const f of subs)f();}},
 subscribe(f:()=>void){subs.add(f);return ()=>{subs.delete(f);};},
};
