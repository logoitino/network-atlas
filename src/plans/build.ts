/* Build in World (plan ids are alphanumeric, ≤ 24 chars — types.ts PLAN_ID — so every generated id is a valid board id): turn traced plan sheets into a real building on the board — rooms, walls, the drawing as the floor
   backdrop, a switch in every telecom room, and the APs, cameras and phones from the stamps cabled to it with their
   measured lengths and TIA-606 style labels. Rebuilding the same sheets updates what they made and never touches
   anything the learner built by hand. */
import {make,ports,type Board,type Cable,type Device,type Site,type SiteFloorPlan,type SiteWall,type SiteZone,type SiteZoneKind} from '../board.ts';
import {freeSpot} from '../world/sites.ts';
import type {PlanBook,PlanSheet,SymbolKind} from './types.ts';
import {bbox,inside} from './measure.ts';
import {links,rooms,roomsOf,symbolsOf} from './takeoff.ts';

const UNIT_M=0.1,MARGIN=10; // world units are 0.1 m; 1 m of yard around the drawing
const r1=(n:number)=>Math.round(n*10)/10;
export const zoneId=(s:PlanSheet,m:string)=>`pz-${s.id}-${m}`;
export const deviceId=(s:PlanSheet,m:string)=>`pd-${s.id}-${m}`;
const wallId=(s:PlanSheet,m:string)=>`pw-${s.id}-${m}`;
const cableId=(s:PlanSheet,m:string)=>`pc-${s.id}-${m}`;
const generated=(id:string,s:PlanSheet,kind:'pz'|'pd'|'pw'|'pc')=>id.startsWith(`${kind}-${s.id}-`);

/** Devices a stamp becomes in the network. Outlets that are only jacks (data drops, card readers, printers) stay in the takeoff. */
const DEVICE_FOR:Partial<Record<SymbolKind,{kind:Device['kind'];modelKey:Device['modelKey'];name:string}>>={
 wap:{kind:'ap',modelKey:'cw9166i' as Device['modelKey'],name:'AP'},camera:{kind:'workstation',modelKey:'g5-bullet' as Device['modelKey'],name:'CAM'},phone:{kind:'phone',modelKey:'cp-8841' as Device['modelKey'],name:'Phone'},
};
const ROOM_KIND:Record<string,SiteZoneKind>={office:'office',room:'room',hall:'hall',lobby:'lobby',closet:'closet',idf:'idf',mdf:'mdf',restroom:'restroom',stairs:'stairs',elevator:'elevator'};

export type BuildResult={board:Board;siteId:string;rooms:number;walls:number;devices:number;cables:number;notes:string[]};

/** Build every scaled sheet of the book into one building (sheets stack by floor). `backdrops` are World-sized copies of
    each sheet image (≤ 350 KB, made in the browser); sheets without one still get rooms and walls. */
export function buildInWorld(board:Board,book:PlanBook,opts:{sheetIds?:string[];backdrops?:Record<string,{dataUrl:string;widthPx:number;heightPx:number}>;name?:string}={}):BuildResult{
 const sheets=book.sheets.filter(s=>(!opts.sheetIds||opts.sheetIds.includes(s.id))&&s.scale).sort((a,b)=>a.floor-b.floor);
 if(!sheets.length)throw new Error('Calibrate a sheet before building it.');
 const notes:string[]=[];
 const u=(s:PlanSheet,px:number)=>r1(px/s.scale!.pxPerM/UNIT_M);
 const wU=Math.max(...sheets.map(s=>u(s,s.widthPx)))+2*MARGIN,hU=Math.max(...sheets.map(s=>u(s,s.heightPx)))+2*MARGIN;
 const existing=sheets.map(s=>s.siteId).find(id=>id&&board.sites?.some(x=>x.id===id));
 let site:Site;
 if(existing){const s0=board.sites!.find(x=>x.id===existing)!;site={...s0,w:Math.max(s0.w,wU),h:Math.max(s0.h,hU),floors:Math.max(s0.floors??1,...sheets.map(s=>s.floor))};}
 else{const p=freeSpot(board,wU,hU);let id='bldg-plan',n=1;const ids=new Set((board.sites??[]).map(x=>x.id));while(ids.has(id))id=`bldg-plan-${++n}`;
  site={id,name:(opts.name??sheets[0].name).slice(0,60)||'Plan building',kind:'commercial',x:p.x,y:p.y,w:wU,h:hU,floors:Math.max(...sheets.map(s=>s.floor)),zones:[],walls:[]};}
 let zones:SiteZone[]=(site.zones??[]).filter(z=>!sheets.some(s=>generated(z.id,s,'pz')));
 /* same rule as floorplan.ts pinGroundZones: a floor-less room only needs pinning to floor 1 once there are upper floors */
 if((site.floors??1)>1)zones=zones.map(z=>z.floor===undefined&&z.kind!=='yard'?{...z,floor:1}:z);
 let walls:SiteWall[]=(site.walls??[]).filter(w=>!sheets.some(s=>generated(w.id,s,'pw')));
 let plans:SiteFloorPlan[]=site.floorPlans??[];
 const keepDev=new Set<string>(),newDevices:Device[]=[],newCables:Cable[]=[],dropCables=new Set<string>(),refresh=new Map<string,{lengthM:number;label:string}>(),touched:Record<string,{site:string;zone?:string;name:string}>={};
 let roomN=0,wallN=0;
 for(const s of sheets){
  const P=(x:number)=>r1(u(s,x)+MARGIN);
  for(const r of roomsOf(s)){const b=bbox(r.pts);zones.push({id:zoneId(s,r.id),name:r.name,kind:ROOM_KIND[r.roomKind]??'room',x:P(b.x),y:P(b.y),w:Math.max(8,u(s,b.w)),h:Math.max(8,u(s,b.h)),floor:s.floor});roomN++;}
  for(const m of s.markups)if(m.kind==='wall'){walls.push({id:wallId(s,m.id),floor:s.floor,x1:P(m.pts[0].x),y1:P(m.pts[0].y),x2:P(m.pts[1].x),y2:P(m.pts[1].y),material:m.material});wallN++;}
  const roomAt=(p:{x:number;y:number})=>roomsOf(s).find(r=>inside(p,r.pts));
  // telecom rooms: the traced room they sit in becomes an IDF / MDF; otherwise a 3 × 3 m room is drawn around the stamp
  const trZone=new Map<string,string>();
  for(const t of rooms(s)){const host=roomAt(t.m.at),kind:SiteZoneKind=t.m.symbol==='mdf'?'mdf':'idf';
   if(host){zones=zones.map(z=>z.id===zoneId(s,host.id)?{...z,kind}:z);trZone.set(t.m.id,zoneId(s,host.id));}
   else{const half=15;zones.push({id:zoneId(s,t.m.id),name:t.name,kind,x:P(t.m.at.x)-half,y:P(t.m.at.y)-half,w:30,h:30,floor:s.floor});trZone.set(t.m.id,zoneId(s,t.m.id));}}
  const ls=links(s),swFor=new Map<string,Device>();
  for(const t of rooms(s)){const id=deviceId(s,t.m.id),old=board.devices.find(d=>d.id===id);keepDev.add(id);
   const name=`${t.name}-SW1`.slice(0,40);touched[id]={site:site.id,zone:trZone.get(t.m.id),name};
   swFor.set(t.m.id,old??{...make('switch',board.devices.length+newDevices.length),id,name});if(!old)newDevices.push(swFor.get(t.m.id)!);}
  const used=new Map<string,Set<string>>();
  for(const c of [...board.cables,...newCables])for(const e of [c.a,c.b])(used.get(e.device)??used.set(e.device,new Set()).get(e.device)!).add(e.port);
  let i=0;
  for(const o of symbolsOf(s)){const spec=DEVICE_FOR[o.symbol];if(!spec)continue;
   const id=deviceId(s,o.id),old=board.devices.find(d=>d.id===id),host=roomAt(o.at),l=ls.find(x=>x.outlet===o.id);keepDev.add(id);
   const name=(o.label??`${spec.name}-${l?.label??++i}`).slice(0,40);touched[id]={site:site.id,zone:host?zoneId(s,host.id):undefined,name};
   const dev:Device=old??{...make(spec.kind,board.devices.length+newDevices.length),id,name,modelKey:spec.modelKey};if(!old)newDevices.push(dev);
   const sw=l?.tr?swFor.get(l.tr):undefined,cid=cableId(s,o.id),mine=board.cables.find(c=>c.id===cid);
   const handBuilt=board.cables.some(c=>c.id!==cid&&(c.a.device===id||c.b.device===id));
   // a rebuild refreshes the cable Plans made (new length, label, telecom room); a cable the learner made stays as it is
   if(mine){if(!sw||handBuilt||mine.b.device!==sw.id)dropCables.add(cid);else{refresh.set(cid,{lengthM:Math.round(l!.totalM*10)/10,label:l!.label});continue;}}
   if(sw&&!handBuilt){
    const swUsed=used.get(sw.id)??used.set(sw.id,new Set()).get(sw.id)!,port=ports(sw).find(p=>/^Cu\d+$/.test(p)&&!swUsed.has(p)),devPort=ports(dev)[0];
    if(port&&devPort){swUsed.add(port);newCables.push({id:cid,a:{device:id,port:devPort},b:{device:sw.id,port},media:'copper',type:'cat6a-ethernet',lengthM:Math.round(l!.totalM*10)/10,label:l!.label});}
    else notes.push(`${sw.name} has no free copper port for ${name}.`);}}
  const bd=opts.backdrops?.[s.id];
  if(bd){plans=[...plans.filter(p=>p.floor!==s.floor),{floor:s.floor,label:s.name,dataUrl:bd.dataUrl,widthPx:bd.widthPx,heightPx:bd.heightPx,pxPerUnit:(bd.widthPx/s.widthPx)*s.scale!.pxPerM*UNIT_M,offsetX:MARGIN,offsetY:MARGIN,opacity:0.65}].sort((a,b)=>a.floor-b.floor);}
  else if(s.image)notes.push(`${s.name}: the drawing was not copied into World (too large); rooms and walls were.`);
 }
 // generated devices whose stamp was removed go away with their cables
 const gone=new Set(board.devices.filter(d=>sheets.some(s=>generated(d.id,s,'pd'))&&!keepDev.has(d.id)).map(d=>d.id));
 const devices=[...board.devices.filter(d=>!gone.has(d.id)),...newDevices].map(d=>{const t=touched[d.id];if(!t)return d;const {zone:_z,...rest}=d;void _z;return {...rest,name:t.name,site:t.site,...(t.zone?{zone:t.zone}:{})};});
 const cables=[...board.cables.filter(c=>!gone.has(c.a.device)&&!gone.has(c.b.device)&&!dropCables.has(c.id)).map(c=>{const r=refresh.get(c.id);return r?{...c,...r}:c;}),...newCables];
 const nextSite:Site={...site,zones,walls,...(plans.length?{floorPlans:plans}:{})};
 const sitesOut=existing?(board.sites??[]).map(x=>x.id===site.id?nextSite:x):[...(board.sites??[]),nextSite];
 if(gone.size)notes.push(`Removed ${gone.size} device${gone.size===1?'':'s'} whose stamp is no longer on the sheet.`);
 return {board:{...board,sites:sitesOut,devices,cables},siteId:site.id,rooms:roomN,walls:wallN,devices:newDevices.length,cables:newCables.length,notes};
}
