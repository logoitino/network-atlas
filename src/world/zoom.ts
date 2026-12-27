/* Semantic zoom for the 3D city (pure, unit-tested in tests/world-zoom.test.ts).
   CITY (massing + WAN arcs) → SITE (roof lifts, walls go x-ray, rooms and gear fade in) → BUILDING (cutaway: walls cut
   to waist height, every device in its room, ceiling APs, racks with their gear, cable trays).
   The reveal of each site is a continuous 0…1 value from the camera's distance to that site (relative to its size),
   smoothed with a critically damped follow so nothing pops; the level badge uses hysteresis so it never flickers.
   Also holds the hand-off between the city and the Network Builder ("Open in Network Builder" / "Back to city"). */
import {asItems,roomProps,stationDev,stationFor} from '../places/furnish.ts';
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
export type Item={kind:'desk'|'chair'|'table'|'sofa'|'bed'|'tvstand'|'shelf'|'rack'|'tray'|'wall'|'counter'|'rug'|'plant'|'elevator'|'stairs'|'riser'|'doorframe'|'prop';floor?:number;x:number;y:number;z:number;w:number;h:number;d:number;rotY?:number;color:string};
export type DevPlace={id:string;role:Role;x:number;y:number;z:number;w:number;h:number;d:number;shape:'box'|'disc';zone?:string;floor:number};
const S=.1,FLOOR_H=3.6;
/** Exterior shell height (metres) for a site — scales multi-floor homes and custom buildings accurately. */
export function siteShellHeight(s:Pick<Site,'kind'|'floors'>):number{
 const f=Math.max(1,s.floors??1);
 if(s.kind==='home')return f<=1?3.2:f*FLOOR_H;
 if(s.kind==='datacenter')return Math.max(9,f*FLOOR_H);
 return f*FLOOR_H;
}
const WALL_COLOR:Record<string,string>={drywall:'#e3e7ea',brick:'#c47b60',concrete:'#94a3b8',glass:'#a5d8e8',wood:'#c6a074'};
const homeRoom=(z:SiteZone)=>/living|lounge|family/i.test(z.name)?'living':/bed/i.test(z.name)?'bed':/office|study/i.test(z.name)?'office':/kitchen|dining/i.test(z.name)?'kitchen':'other';
/** Split a 1D wall span [0, len] around opening intervals [lo, hi], returning solid wall segments. */
function splitWallSpan(len:number,gaps:readonly [number,number][]):[number,number][]{
 const clamped=gaps.map(([a,b])=>[Math.max(0.05,a),Math.min(len-0.05,b)] as [number,number]).filter(([a,b])=>b>a+0.05).sort((p,q)=>p[0]-q[0]);
 const out:[number,number][]=[];let cur=0;
 for(const [a,b] of clamped){if(a>cur+0.05)out.push([cur,a]);cur=Math.max(cur,b);}
 if(len>cur+0.05)out.push([cur,len]);
 return out;
}
/** Where everything inside a site goes in 3D: devices by role (APs on the ceiling, PCs and phones on desks, the TV on a
    stand, rack gear at its rack unit), plus the furniture, racks, trays, explicit doors, elevators, stairs, risers and walls. */
export function furnishSite(board:Board,site:Site):{items:Item[];devices:DevPlace[]}{
 const items:Item[]=[],devices:DevPlace[]=[];const floors=Math.max(1,site.floors??1),home=site.kind==='home';
 const ceil=home?2.7:3.2,all=devicesIn(board,site.id),racks=new Map(board.racks.map(r=>[r.id,r]));
 for(let f=1;f<=floors;f++){const yb=(f-1)*FLOOR_H,placed=placeDevices(board,site,f),i0=items.length;
  const zones=zonesOnFloor(site,f).filter(z=>z.kind!=='yard');
  const floorOpens=(site.openings??[]).filter(o=>o.floor===f);
  // cutaway walls: waist-height partitions on every room edge (explicit openings punch exact walls; rooms without openings keep a south door gap)
  for(const z of zones){const x0=(site.x+z.x)*S,z0=(site.y+z.y)*S,w=z.w*S,d=z.h*S,t=.12,h=home?1.1:1.2,c=z.kind==='elevator'||z.kind==='stairs'||z.kind==='riser'?'#94a3b8':home?'#efe7da':'#e3e7ea';
   if(z.kind==='elevator'){
    // Elevator shaft (3 solid structural walls + overhead header transom) and metallic cab with brushed-steel split doors
    const sh=FLOOR_H*.88,cw=Math.max(.6,w-.36),cd=Math.max(.6,d-.36);
    items.push({kind:'wall',x:x0+w/2,y:yb+sh/2,z:z0,w,h:sh,d:t,color:'#64748b'},{kind:'wall',x:x0,y:yb+sh/2,z:z0+d/2,w:t,h:sh,d,color:'#64748b'},{kind:'wall',x:x0+w,y:yb+sh/2,z:z0+d/2,w:t,h:sh,d,color:'#64748b'});
    items.push({kind:'elevator',x:x0+w/2,y:yb+1.15,z:z0+d/2-.06,w:cw,h:2.2,d:Math.max(.45,cd-.12),color:'#cbd5e1'});
    // Split brushed-steel elevator doors + dark centre seam + floor-indicator header transom
    const dw=Math.max(.26,(cw-.08)/2);
    items.push({kind:'elevator',x:x0+w/2-dw/2-.02,y:yb+1.08,z:z0+d-.12,w:dw,h:2.1,d:.06,color:'#94a3b8'},{kind:'elevator',x:x0+w/2+dw/2+.02,y:yb+1.08,z:z0+d-.12,w:dw,h:2.1,d:.06,color:'#94a3b8'},{kind:'wall',x:x0+w/2,y:yb+2.36,z:z0+d-.1,w:Math.max(.6,w-.12),h:.36,d:.14,color:'#334155'});
    continue;
   }
   if(z.kind==='stairs'){
    // Stepped flight of 8 crisp treads climbing along the longer room axis + side stringer rails
    const steps=8,alongZ=d>=w;
    for(let si=0;si<steps;si++){const frac=(si+1)/steps,sh=FLOOR_H*.84*frac;
     if(alongZ)items.push({kind:'stairs',x:x0+w/2,y:yb+sh/2,z:z0+(si+.5)*(d/steps),w:Math.max(.5,w-.26),h:sh,d:Math.max(.14,d/steps*.92),color:si%2?'#cbd5e1':'#b4c0cc'});
     else items.push({kind:'stairs',x:x0+(si+.5)*(w/steps),y:yb+sh/2,z:z0+d/2,w:Math.max(.14,w/steps*.92),h:sh,d:Math.max(.5,d-.26),color:si%2?'#cbd5e1':'#b4c0cc'});}
    if(alongZ)items.push({kind:'wall',x:x0+.08,y:yb+1.05,z:z0+d/2,w:.08,h:1.2,d,color:'#64748b'},{kind:'wall',x:x0+w-.08,y:yb+1.05,z:z0+d/2,w:.08,h:1.2,d,color:'#64748b'});
    else items.push({kind:'wall',x:x0+w/2,y:yb+1.05,z:z0+.08,w,h:1.2,d:.08,color:'#64748b'},{kind:'wall',x:x0+w/2,y:yb+1.05,z:z0+d-.08,w,h:1.2,d:.08,color:'#64748b'});
    continue;
   }
   if(z.kind==='riser'){
    // Telecom riser closet + firestop collar plate + vertical backbone conduits (yellow OS2 SMF, orange OM4 MMF, steel conduit)
    const sh=FLOOR_H*.88;
    items.push({kind:'wall',x:x0+w/2,y:yb+h/2,z:z0,w,h,d:t,color:'#cbd5e1'},{kind:'wall',x:x0,y:yb+h/2,z:z0+d/2,w:t,h,d,color:'#cbd5e1'},{kind:'wall',x:x0+w,y:yb+h/2,z:z0+d/2,w:t,h,d,color:'#cbd5e1'});
    items.push({kind:'riser',x:x0+w/2,y:yb+.12,z:z0+d*.45,w:Math.max(.4,w*.72),h:.08,d:Math.max(.3,d*.4),color:'#475569'});
    items.push({kind:'riser',x:x0+w*.28,y:yb+sh/2,z:z0+d*.45,w:.14,h:sh,d:.14,color:'#eab308'},{kind:'riser',x:x0+w*.5,y:yb+sh/2,z:z0+d*.45,w:.15,h:sh,d:.15,color:'#ea580c'},{kind:'riser',x:x0+w*.72,y:yb+sh/2,z:z0+d*.45,w:.16,h:sh,d:.16,color:'#64748b'});
    continue;
   }
   const roomOpens=floorOpens.filter(o=>o.zoneId===z.id||(!o.zoneId&&((o.edge==='n'&&Math.abs(o.y-z.y)<2&&o.x>=z.x&&o.x<=z.x+z.w)||(o.edge==='s'&&Math.abs(o.y-(z.y+z.h))<2&&o.x>=z.x&&o.x<=z.x+z.w)||(o.edge==='w'&&Math.abs(o.x-z.x)<2&&o.y>=z.y&&o.y<=z.y+z.h)||(o.edge==='e'&&Math.abs(o.x-(z.x+z.w))<2&&o.y>=z.y&&o.y<=z.y+z.h))));
   const hasExplicit=roomOpens.length>0;
   const edgeGaps=(edge:'n'|'s'|'e'|'w',span:number):[number,number][]=>{
    const matched=roomOpens.filter(o=>o.edge===edge);
    if(matched.length)return matched.map(o=>{const pos=(edge==='n'||edge==='s'?(o.x-z.x)*S:(o.y-z.y)*S),half=Math.min(span*.4,o.widthM/2);return [pos-half,pos+half] as [number,number];});
    if(!hasExplicit&&edge==='s'){const g=Math.min(1.2,span*.3);return [[(span-g)/2,(span+g)/2]];}
    return [];
   };
   for(const [a,b] of splitWallSpan(w,edgeGaps('n',w)))items.push({kind:'wall',x:x0+(a+b)/2,y:yb+h/2,z:z0,w:b-a,h,d:t,color:c});
   for(const [a,b] of splitWallSpan(w,edgeGaps('s',w)))items.push({kind:'wall',x:x0+(a+b)/2,y:yb+h/2,z:z0+d,w:b-a,h,d:t,color:c});
   for(const [a,b] of splitWallSpan(d,edgeGaps('w',d)))items.push({kind:'wall',x:x0,y:yb+h/2,z:z0+(a+b)/2,w:t,h,d:b-a,color:c});
   for(const [a,b] of splitWallSpan(d,edgeGaps('e',d)))items.push({kind:'wall',x:x0+w,y:yb+h/2,z:z0+(a+b)/2,w:t,h,d:b-a,color:c});
   for(const o of roomOpens){
    const fc=o.kind==='window'?'#38bdf8':'#8b6b4a',fy=o.kind==='window'?yb+.35:yb+.06,fh=o.kind==='window'?.35:.08;
    const ox=(site.x+o.x)*S,oz=(site.y+o.y)*S;
    items.push({kind:'doorframe',x:ox,y:fy,z:oz,w:o.edge==='n'||o.edge==='s'?Math.min(w*.8,o.widthM):.16,h:fh,d:o.edge==='e'||o.edge==='w'?Math.min(d*.8,o.widthM):.16,color:fc});
   }
   if(z.use)items.push(...asItems(roomProps(z,x0,z0,yb)));
   if(home){const k=homeRoom(z),cx=x0+w/2,cz=z0+d/2;
    if(k==='living'){items.push({kind:'rug',x:cx,y:yb+.13,z:cz,w:Math.min(3,w*.55),h:.02,d:Math.min(2.2,d*.45),color:'#b9837a'},{kind:'plant',x:x0+.5,y:yb+.45,z:z0+.5,w:.45,h:.9,d:.45,color:'#5f8f4a'});items.push({kind:'sofa',x:cx,y:yb+.4,z:z0+d*.72,w:Math.min(2.4,w*.5),h:.8,d:.9,color:'#8a9bb0'},{kind:'tvstand',x:cx,y:yb+.25,z:z0+.45,w:Math.min(1.8,w*.4),h:.5,d:.45,color:'#6b5a4b'});}
    else if(k==='bed')items.push({kind:'bed',x:cx,y:yb+.3,z:cz,w:Math.min(1.8,w*.5),h:.6,d:Math.min(2.1,d*.6),color:'#d9d2c5'});
    else if(k==='kitchen')items.push({kind:'counter',x:cx,y:yb+.45,z:z0+.4,w:w*.8,h:.9,d:.6,color:'#cfc8bd'});}
   if(z.kind==='mdf'||z.kind==='idf'||z.kind==='row'||z.kind==='cage'||z.kind==='mmr'||z.kind==='closet'&&!home)
    items.push({kind:'tray',x:x0+w/2,y:yb+ceil-.35,z:z0+Math.min(d*.3,1.6),w:w*.9,h:.08,d:.45,color:'#9aa6ad'});}
  // Custom traced walls on this floor rendered at their exact traced angle (rotY) and true length in 3D
  for(const cw of (site.walls??[]).filter(w=>w.floor===f)){
   const ax=(site.x+cw.x1)*S,az=(site.y+cw.y1)*S,bx=(site.x+cw.x2)*S,bz=(site.y+cw.y2)*S,len=Math.hypot(bx-ax,bz-az);
   if(len<0.1)continue;
   const h=home?1.15:1.25,col=WALL_COLOR[cw.material]??'#cfd6dc',ang=-Math.atan2(bz-az,bx-ax);
   items.push({kind:'wall',x:(ax+bx)/2,y:yb+h/2,z:(az+bz)/2,w:Math.max(.15,len),h,d:.14,rotY:Math.abs(ang)>1e-4?ang:undefined,color:col});
  }
  // racks (standard 600 mm × 1070 mm × 42U), aligned in a row along the zone's top
  for(const [rid,r] of placed.rack){const rk=racks.get(rid);const cx=(r.x+r.w/2)*S,cz=r.y*S+.6;
   items.push({kind:'rack',x:cx,y:yb+1.0,z:cz,w:Math.min(.6,Math.max(.45,r.w*S*.8)),h:2.0,d:1.07,color:'#1f2d36'});
   for(const d of all){if(d.rack!==rid||placed.hidden.has(d.id))continue;const u=Math.max(1,deviceUnits(d)),units=rk?.units??42,uh=1.9/units;
    devices.push({id:d.id,role:deviceRole(d,board),x:cx,y:yb+.05+((d.unit-1)+u/2)*uh,z:cz+.02,w:.5,h:Math.max(.03,u*uh*.92),d:1.08,shape:'box',zone:rk?.zone,floor:f});}}
  // loose devices by role
  const zoneOf=(d:Device)=>site.zones?.find(z=>z.id===d.zone);
  for(const d of all){if(d.rack&&placed.rack.has(d.rack))continue;const q=placed.dev.get(d.id);if(!q||placed.hidden.has(d.id))continue;
   const zf=zoneOf(d)?.floor??1;if(zf!==f&&!(f===1&&!d.zone))continue;const role=deviceRole(d,board),x=q.x*S,z=q.y*S,zn=zoneOf(d);
   /* v76: a place's rooms (a bank's ATM lobby, a ward …) stand their devices where such a room would */
   const st=role==='pc'||role==='laptop'&&zn?.use==='reception'?stationFor(zn?.use,d.name):undefined;
   if(st){items.push(...asItems(st.props,x,yb,z));devices.push({id:d.id,role,...stationDev(st,x,yb,z),shape:'box',zone:d.zone,floor:f});continue;}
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
