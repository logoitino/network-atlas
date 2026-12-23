/* World model helpers (pure, no React): site styles and interior templates, city layout, device/site
   assignment, automatic site inference and merging planner builds into one shared board as new sites.

   Coordinates
   - Site.x/y/w/h live on the WORLD plane (1 unit ≈ 10 cm, so a 22 m × 16 m house is 220 × 160).
   - SiteZone.x/y/w/h are RELATIVE to the site's top-left corner (so moving a site moves its rooms).
   - Device.x/y stay network-map coordinates; importAsSite keeps every imported site in its own map region. */
import {MAX_X,MAX_Y,MIN_X,MIN_Y,SITE_KINDS,at,key,ports as portsOf,type Board,type Cable,type CableType,type Device,type Rack,type Site,type SiteKind,type SiteZone,type SiteZoneKind} from '../board.ts';
import {deviceRole,type Role} from '../roles.ts';
import {plugCable} from '../liveGuide.ts';
import type {NetConfig} from '../net/types.ts';

export type BuildingArt={roof:'pitched'|'flat'|'sawtooth'|'tower';floors:number;yard?:'garden'|'parking'|'generators'|'antenna';fence?:boolean;windows?:'house'|'band'|'curtain'|'none'};
export type SiteStyle={label:string;color:string;fill:string;icon:string;art:BuildingArt;size:{w:number;h:number};district:'residential'|'downtown'|'core'|'edge'};

/** One style per site kind: label, enclosure colour, 24×24 stroke icon, building art and default footprint. */
export const SITE_STYLE:Record<SiteKind,SiteStyle>={
 home:{label:'Home',color:'#17a35f',fill:'#eef8f1',icon:'M3 11l9-7 9 7M5 10v10h14V10M10 20v-6h4v6',art:{roof:'pitched',floors:1,yard:'garden',windows:'house'},size:{w:220,h:160},district:'residential'},
 'small-business':{label:'Small business',color:'#ea580c',fill:'#fff4ec',icon:'M3 9l2-5h14l2 5M4 9v11h16V9M3 9h18M9 20v-6h6v6',art:{roof:'flat',floors:1,yard:'parking',windows:'band'},size:{w:400,h:260},district:'downtown'},
 branch:{label:'Branch office',color:'#ca8a04',fill:'#fdf8e7',icon:'M4 20V8l8-4 8 4v12M9 20v-5h6v5M8 11h2M14 11h2',art:{roof:'flat',floors:1,yard:'parking',windows:'band'},size:{w:360,h:240},district:'downtown'},
 commercial:{label:'Commercial building',color:'#2563eb',fill:'#eef3fe',icon:'M6 21V3h12v18M9 7h2M13 7h2M9 11h2M13 11h2M9 15h2M13 15h2M4 21h16',art:{roof:'tower',floors:6,windows:'curtain'},size:{w:520,h:380},district:'downtown'},
 enterprise:{label:'Enterprise HQ',color:'#7c3aed',fill:'#f4effe',icon:'M3 21V9h6v12M9 21V4h8v17M17 21v-8h4v8M2 21h20',art:{roof:'flat',floors:4,yard:'parking',windows:'curtain'},size:{w:1100,h:700},district:'downtown'},
 campus:{label:'Campus',color:'#0d9488',fill:'#ecf8f6',icon:'M2 21h20M4 21v-8h5v8M10 21V9h5v12M16 21v-6h4v6M12 3l-3 3h6z',art:{roof:'flat',floors:3,yard:'parking',windows:'band'},size:{w:1500,h:1000},district:'edge'},
 datacenter:{label:'Data center',color:'#475569',fill:'#f1f4f7',icon:'M4 4h16v6H4zM4 14h16v6H4zM8 7h.01M8 17h.01M12 7h5M12 17h5',art:{roof:'flat',floors:1,yard:'generators',fence:true,windows:'none'},size:{w:1800,h:1100},district:'edge'},
 isp:{label:'ISP central office / POP',color:'#0369a1',fill:'#ecf5fb',icon:'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18',art:{roof:'flat',floors:2,yard:'antenna',fence:true,windows:'band'},size:{w:600,h:400},district:'core'},
};

/** Colour of a zone kind (light fill for rooms, stronger for network spaces). */
export const ZONE_STYLE:Record<SiteZoneKind,{fill:string;stroke:string;label:string;network?:boolean}>={
 room:{fill:'#fbfaf6',stroke:'#c9c2b2',label:'Room'},office:{fill:'#f7f9fb',stroke:'#b9c3cc',label:'Office'},closet:{fill:'#e9f6ef',stroke:'#17a35f',label:'Comms closet',network:true},
 idf:{fill:'#e9f6ef',stroke:'#17a35f',label:'IDF',network:true},mdf:{fill:'#dff3e8',stroke:'#0f8a4e',label:'MDF',network:true},lobby:{fill:'#f6f3ee',stroke:'#c4b9a8',label:'Lobby'},
 hall:{fill:'#f1f4f7',stroke:'#94a3b8',label:'Hall'},row:{fill:'#eef2f6',stroke:'#7b8a9c',label:'Rack row',network:true},cage:{fill:'#f3eefc',stroke:'#7c3aed',label:'Cage',network:true},
 mmr:{fill:'#e6f1fa',stroke:'#0369a1',label:'Meet-me room',network:true},power:{fill:'#fdf6e3',stroke:'#a16207',label:'Electrical'},cooling:{fill:'#e8f6fb',stroke:'#0891b2',label:'Mechanical'},
 noc:{fill:'#eef3fe',stroke:'#2563eb',label:'NOC',network:true},yard:{fill:'#eef0e8',stroke:'#8a9278',label:'Yard'},floor:{fill:'#f7f7f5',stroke:'#b8b8b0',label:'Floor'},
 elevator:{fill:'#e2e8f0',stroke:'#475569',label:'Elevator'},stairs:{fill:'#ede9fe',stroke:'#6d28d9',label:'Stairs'},riser:{fill:'#fef3c7',stroke:'#d97706',label:'Telecom riser',network:true},restroom:{fill:'#ecfeff',stroke:'#0891b2',label:'Restroom'},
};

/** The part of a zone name before " · " groups zones into a building / data hall ("Hall 1 · Row A" → "Hall 1"). */
export const zoneGroup=(z:Pick<SiteZone,'name'>)=>z.name.includes(' · ')?z.name.split(' · ')[0]:'';

/* ------------------------------------------------------------------ templates */
type Cell={name:string;kind:SiteZoneKind;w:number};
type Band={h:number;cells:Cell[]};
/** Lay rows of cells (w,h are weights) into the rectangle [x0,y0,w,h] with `gap` walls between them. */
function bands(prefix:string,floor:number|undefined,x0:number,y0:number,w:number,h:number,rows:Band[],gap=4):SiteZone[]{
 const out:SiteZone[]=[],th=rows.reduce((s,r)=>s+r.h,0);let y=y0;
 rows.forEach((r,ri)=>{const rh=(h-gap*(rows.length-1))*r.h/th,tw=r.cells.reduce((s,c)=>s+c.w,0);let x=x0;
  r.cells.forEach((c,ci)=>{const cw=(w-gap*(r.cells.length-1))*c.w/tw;
   out.push({id:`${prefix}${floor!==undefined?`f${floor}-`:''}${slug(c.name)}-${ri}${ci}`,name:c.name,kind:c.kind,x:round1(x),y:round1(y),w:round1(cw),h:round1(rh),...(floor!==undefined?{floor}:{})});x+=cw+gap;});
  y+=rh+gap;});
 return out;
}
const round1=(n:number)=>Math.round(n*10)/10;
const slug=(s:string)=>s.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,40)||'z';
const M=10; // outer wall margin inside the site enclosure

export type TemplateOpts={id?:string;name?:string;x?:number;y?:number;floors?:number;buildings?:number;halls?:number;address?:string};

/** A site of this kind with realistic interior zones (zone coordinates are relative to the site). */
export function siteTemplate(kind:SiteKind,opts:TemplateOpts={}):Site{
 const st=SITE_STYLE[kind];let {w,h}=st.size;let floors=opts.floors??st.art.floors;let zones:SiteZone[]=[];
 const id=opts.id??`${kind}-${key().slice(0,8)}`;
 switch(kind){
  case 'home':{
   // house footprint on the left 2/3 (garden on the right), utility closet with the ONT + Wi-Fi router
   const hw=w*0.72-M;
   zones=bands('',undefined,M,M,hw,h-2*M,[
    {h:5,cells:[{name:'Living room',kind:'room',w:5},{name:'Kitchen',kind:'room',w:3},{name:'Utility closet',kind:'closet',w:1.4}]},
    {h:1.4,cells:[{name:'Hall',kind:'hall',w:1}]},
    {h:4,cells:[{name:'Home office',kind:'office',w:3},{name:'Bedroom 1',kind:'room',w:3.4},{name:'Bedroom 2',kind:'room',w:3}]}]);
   zones.push({id:'garden',name:'Garden',kind:'yard',x:round1(M+hw+8),y:M,w:round1(w-M-(M+hw+8)),h:h-2*M});
   floors=1;break;}
  case 'small-business':case 'branch':{
   const br=kind==='branch';
   zones=bands('',undefined,M,M,w-2*M,(h-2*M)*0.78,[
    {h:3,cells:[{name:'Reception',kind:'lobby',w:2},{name:br?'Teller / service area':'Open office',kind:'office',w:5},{name:'Conference',kind:'room',w:2.2}]},
    {h:2.2,cells:[{name:br?'Branch manager':'Manager office',kind:'office',w:2},{name:'Break room',kind:'room',w:2},{name:br?'Secure room':'Storage',kind:'room',w:1.6},{name:'Comms closet (IDF)',kind:'idf',w:1.5}]}]);
   zones.push({id:'parking',name:'Parking',kind:'yard',x:M,y:round1(M+(h-2*M)*0.78+6),w:w-2*M,h:round1((h-2*M)*0.22-6)});
   floors=1;break;}
  case 'commercial':{
   floors=Math.max(2,Math.min(60,floors));
   for(let f=1;f<=floors;f++){
    const top:Cell[]=f===1?[{name:'Lobby',kind:'lobby',w:4},{name:'Security desk',kind:'room',w:1.6},{name:'MDF',kind:'mdf',w:1.8}]:[{name:'Open office A',kind:'office',w:4},{name:'Conference',kind:'room',w:1.8},{name:'IDF',kind:'idf',w:1.4}];
    const bot:Cell[]=f===1?[{name:'Retail / café',kind:'room',w:3},{name:'Mail & loading',kind:'room',w:2},{name:'Electrical',kind:'power',w:1.4}]:[{name:'Open office B',kind:'office',w:4},{name:'Offices',kind:'office',w:2},{name:'Core (lifts / stairs)',kind:'hall',w:1.4}];
    zones.push(...bands('',f,M,M,w-2*M,h-2*M,[{h:3,cells:top},{h:2.4,cells:bot}]));
   }
   if(floors>=2){const t=zones.find(z=>z.floor===floors&&z.kind==='hall');if(t){t.name='Roof plant / core';t.kind='cooling';}}
   break;}
  case 'enterprise':case 'campus':{
   const nb=Math.max(2,Math.min(6,opts.buildings??(kind==='campus'?4:3)));floors=Math.max(1,Math.min(12,floors));
   const cols=Math.min(nb,3),rowsN=Math.ceil(nb/cols),gx=40,gy=50;
   const bw=(w-2*M-gx*(cols-1))/cols,bh=(h-2*M-gy*(rowsN-1)-(kind==='campus'?120:0))/rowsN;
   for(let i=0;i<nb;i++){
    const L=String.fromCharCode(65+i),bx=M+(i%cols)*(bw+gx),by=M+Math.floor(i/cols)*(bh+gy);
    for(let f=1;f<=floors;f++){
     const net:Cell=i===0&&f===1?{name:`Bldg ${L} · MDF`,kind:'mdf',w:1.4}:{name:`Bldg ${L} · IDF`,kind:'idf',w:1};
     const top:Cell[]=i===0&&f===1?[{name:`Bldg ${L} · Lobby`,kind:'lobby',w:2.5},{name:`Bldg ${L} · NOC`,kind:'noc',w:2},net]:[{name:`Bldg ${L} · Open office`,kind:'office',w:4},net];
     const bot:Cell[]=[{name:`Bldg ${L} · ${kind==='campus'&&i>0?'Classrooms':'Offices'}`,kind:'office',w:3},{name:`Bldg ${L} · Conference`,kind:'room',w:1.6},...(i===0&&f===1?[{name:`Bldg ${L} · Data room`,kind:'closet' as const,w:1.4}]:[])];
     zones.push(...bands(`b${L.toLowerCase()}-`,f,bx,by,bw,bh,[{h:3,cells:top},{h:2.2,cells:bot}]));
    }
   }
   if(kind==='campus')zones.push({id:'quad',name:'Quad & parking',kind:'yard',x:M,y:round1(h-M-114),w:w-2*M,h:114});
   break;}
  case 'datacenter':{
   const halls=Math.max(1,Math.min(6,opts.halls??2));floors=1;
   // left service spine | data halls | right plant; generator yard along the bottom behind the fence
   const yardH=180,iw=w-2*M,ih=h-2*M-yardH-10,sx=M,spW=iw*0.17,px=M+iw*0.83,hallX=M+spW+12,hallW=px-12-hallX;
   zones.push(...bands('',undefined,sx,M,spW,ih,[
    {h:1.6,cells:[{name:'Security & lobby',kind:'lobby',w:1}]},{h:1.6,cells:[{name:'Meet-me room (MMR)',kind:'mmr',w:1}]},
    {h:1.4,cells:[{name:'NOC',kind:'noc',w:1}]},{h:1.4,cells:[{name:'Loading dock & staging',kind:'hall',w:1}]}]));
   const hh=(ih-12*(halls-1))/halls;
   for(let i=0;i<halls;i++){const y=M+i*(hh+12),rows=4;
    zones.push(...bands(`h${i+1}-`,undefined,hallX,y,hallW*0.82,hh,Array.from({length:rows},(_,r)=>({h:1,cells:[{name:`Hall ${i+1} · Row ${String.fromCharCode(65+r)}`,kind:'row' as const,w:1}]})),10));
    zones.push({id:`h${i+1}-cage`,name:`Hall ${i+1} · Customer cage`,kind:'cage',x:round1(hallX+hallW*0.82+8),y:round1(y),w:round1(hallW*0.18-8),h:round1(hh)});
   }
   zones.push(...bands('',undefined,px,M,M+iw-px,ih,[{h:1,cells:[{name:'UPS room',kind:'power',w:1}]},{h:1,cells:[{name:'Switchgear',kind:'power',w:1}]},{h:1,cells:[{name:'Chiller plant',kind:'cooling',w:1}]},{h:1,cells:[{name:'CRAH gallery',kind:'cooling',w:1}]}]));
   zones.push(...bands('',undefined,M,M+ih+10,iw,yardH,[{h:1,cells:[{name:'Generator yard',kind:'yard',w:3},{name:'Fuel & transformer yard',kind:'yard',w:1.4},{name:'Fibre vault (diverse entry)',kind:'mmr',w:0.8}]}]));
   break;}
  case 'isp':{
   floors=Math.max(1,Math.min(4,floors));
   zones=bands('',undefined,M,M,w-2*M,h-2*M,[
    {h:1.2,cells:[{name:'Lobby & security',kind:'lobby',w:1.3},{name:'NOC',kind:'noc',w:1.5},{name:'Meet-me room (MMR)',kind:'mmr',w:1.6}]},
    {h:2.4,cells:[{name:'Equipment floor · Row A',kind:'row',w:1},{name:'Equipment floor · Row B',kind:'row',w:1},{name:'Equipment floor · Row C',kind:'row',w:1},{name:'-48 V DC plant & batteries',kind:'power',w:1.3}]},
    {h:1,cells:[{name:'Cable vault',kind:'mmr',w:1.2},{name:'Generator & antenna yard',kind:'yard',w:2.4}]}]);
   break;}
 }
 return {id,name:(opts.name??st.label).slice(0,60),kind,x:opts.x??0,y:opts.y??0,w,h,color:st.color,...(opts.address?{address:opts.address.slice(0,160)}:{}),...(floors>1?{floors}:{}),zones};
}

/** Zones on one floor (single-floor sites: every zone). */
export const zonesOnFloor=(s:Site,floor:number)=>(s.zones??[]).filter(z=>z.floor===undefined||z.floor===floor);
const overlap=(a:{x:number;y:number;w:number;h:number},b:{x:number;y:number;w:number;h:number},pad=0)=>a.x<b.x+b.w+pad&&b.x<a.x+a.w+pad&&a.y<b.y+b.h+pad&&b.y<a.y+a.h+pad;
export const rectsOverlap=overlap;

/* ------------------------------------------------------------------ city layout */
export type Road={x1:number;y1:number;x2:number;y2:number;w:number;kind:'street'|'avenue'|'highway'};
export type CityPlan={roads:Road[];blocks:{x:number;y:number;w:number;h:number;kind:'park'|'water'|'block'}[];bounds:{x:number;y:number;w:number;h:number}};
const DISTRICTS:SiteStyle['district'][]=['residential','core','downtown','edge'];
const DISTRICT_W:Record<SiteStyle['district'],number>={residential:2000,core:700,downtown:2600,edge:1900};
const STREET=120;

/** Deterministic placement of every site into districts (residential street → ISP POP core → downtown → edge campuses). */
function placements(sites:readonly Site[]):{pos:Map<string,{x:number;y:number}>;plan:CityPlan}{
 const pos=new Map<string,{x:number;y:number}>(),roads:Road[]=[],blocks:CityPlan['blocks']=[];
 let x0=0,maxBottom=0;const columns:{x:number;w:number}[]=[];
 for(const dist of DISTRICTS){
  const list=sites.filter(s=>SITE_STYLE[s.kind].district===dist);
  if(!list.length)continue;
  const area=list.reduce((a,s)=>a+(s.w+110)*(s.h+STREET),0),width=Math.max(...list.map(s=>s.w),Math.min(DISTRICT_W[dist],Math.sqrt(area)*1.25));
  let x=0,y=STREET,rowH=0,right=0;
  for(const s of list){
   if(x>0&&x+s.w>width){roads.push({x1:x0-STREET/2,y1:y+rowH+STREET/2,x2:x0+width+STREET/2,y2:y+rowH+STREET/2,w:STREET*0.7,kind:'street'});y+=rowH+STREET;x=0;rowH=0;}
   pos.set(s.id,{x:x0+x,y});x+=s.w+(dist==='residential'?50:110);rowH=Math.max(rowH,s.h);right=Math.max(right,x);
  }
  roads.push({x1:x0-STREET/2,y1:y+rowH+STREET/2,x2:x0+width+STREET/2,y2:y+rowH+STREET/2,w:STREET*0.7,kind:'street'});
  maxBottom=Math.max(maxBottom,y+rowH+STREET);columns.push({x:x0,w:width});x0+=width+STREET*2;
 }
 const top=0,bottom=Math.max(maxBottom,600);
 for(const c of columns)roads.push({x1:c.x-STREET,y1:top,x2:c.x-STREET,y2:bottom+STREET,w:STREET,kind:'avenue'});
 const right=x0-STREET;
 roads.push({x1:-STREET,y1:STREET/2-STREET*0.6,x2:right,y2:STREET/2-STREET*0.6,w:STREET*1.2,kind:'highway'});
 roads.push({x1:right,y1:top,x2:right,y2:bottom+STREET,w:STREET,kind:'avenue'});
 blocks.push({x:-STREET*2-900,y:top,w:700,h:bottom*0.6,kind:'park'},{x:-STREET*2-900,y:top+bottom*0.6+80,w:700,h:bottom*0.4,kind:'water'});
 return {pos,plan:{roads,blocks,bounds:{x:-STREET*2-900,y:-STREET,w:right+STREET*3+900,h:bottom+STREET*3}}};
}
/** Re-place every site on the city grid with no overlaps (pure). */
export function layoutWorld(board:Board):Board{
 const sites=board.sites??[];if(!sites.length)return board;
 const {pos}=placements(sites);
 return {...board,sites:sites.map(s=>{const p=pos.get(s.id)!;return {...s,x:p.x,y:p.y};})};
}
/** Roads, park/water blocks and bounds for drawing the city around the current sites. */
export function cityPlan(board:Board):CityPlan{
 const sites=board.sites??[];
 if(!sites.length)return {roads:[],blocks:[],bounds:{x:-1200,y:-800,w:2400,h:1600}}; // empty world: open terrain; the street grid is drawn by the view and grows with the sites
 const {pos,plan:laid}=placements(sites);
 // streets/park/river come from the city layout only while the sites sit where the layout put them (after Tidy city or a
 // planner import); hand-placed sites keep the open street grid the view draws, so no road ever runs through a building
 const onLayout=sites.every(s=>{const p=pos.get(s.id);return p&&Math.abs(p.x-s.x)<1&&Math.abs(p.y-s.y)<1;});
 const plan:CityPlan=onLayout?{...laid,blocks:sites.length>=4?laid.blocks:[]}:{roads:[],blocks:[],bounds:{x:Math.min(...sites.map(s=>s.x))-STREET*2,y:Math.min(...sites.map(s=>s.y))-STREET*2,w:0,h:0}};
 if(!onLayout){plan.bounds.w=Math.max(...sites.map(s=>s.x+s.w))+STREET*2-plan.bounds.x;plan.bounds.h=Math.max(...sites.map(s=>s.y+s.h))+STREET*2-plan.bounds.y;}
 // extend bounds to include manually moved sites
 let {x,y,w,h}=plan.bounds;for(const s of sites){const r=Math.max(x+w,s.x+s.w+STREET),b=Math.max(y+h,s.y+s.h+STREET);x=Math.min(x,s.x-STREET);y=Math.min(y,s.y-STREET);w=r-x;h=b-y;}
 return {...plan,bounds:{x,y,w,h}};
}
/** A free top-left spot for a new site of this size (to the right of / below existing sites, never overlapping). */
export function freeSpot(board:Board,w:number,h:number,near?:{x:number;y:number}):{x:number;y:number}{
 const sites=board.sites??[],pad=80;
 if(!sites.length)return near??{x:0,y:STREET};
 const ok=(x:number,y:number)=>!sites.some(s=>overlap({x,y,w,h},s,pad));
 if(near){for(let r=0;r<40;r++)for(let a=0;a<Math.max(1,r*8);a++){const t=a/Math.max(1,r*8)*Math.PI*2,x=Math.round(near.x+Math.cos(t)*r*120),y=Math.round(near.y+Math.sin(t)*r*120);if(ok(x,y))return {x,y};}}
 const minX=Math.min(...sites.map(s=>s.x)),maxR=Math.max(...sites.map(s=>s.x+s.w)),minY=Math.min(...sites.map(s=>s.y)),maxB=Math.max(...sites.map(s=>s.y+s.h));
 for(let y=minY;y<=maxB+h;y+=60)for(let x=minX;x<=maxR+w;x+=60)if(ok(x,y))return {x,y};
 return {x:maxR+pad*2,y:minY};
}

/* ------------------------------------------------------------------ queries & assignment */
export const siteOf=(board:Board,deviceId:string):Site|undefined=>{const d=at(board,deviceId);return d?.site?board.sites?.find(s=>s.id===d.site):undefined;};
export const devicesIn=(board:Board,siteId:string,zoneId?:string):Device[]=>board.devices.filter(d=>d.site===siteId&&(zoneId===undefined||d.zone===zoneId));
export const racksIn=(board:Board,siteId:string,zoneId?:string):Rack[]=>board.racks.filter(r=>r.site===siteId&&(zoneId===undefined||r.zone===zoneId));
/** Assign devices (and racks with these ids) to a site/zone; siteId null removes the assignment. Devices in a rack follow it. */
export function assignToSite(board:Board,ids:readonly string[],siteId:string|null,zoneId?:string):Board{
 const set=new Set(ids),site=siteId?board.sites?.find(s=>s.id===siteId):undefined;
 if(siteId&&!site)return board;
 const zone=zoneId&&site?.zones?.some(z=>z.id===zoneId)?zoneId:undefined;
 const apply=<T extends {site?:string;zone?:string}>(x:T):T=>{const {site:_s,zone:_z,...rest}=x;void _s;void _z;return (site?{...rest,site:site.id,...(zone?{zone}:{})}:rest) as T;};
 const racks=board.racks.map(r=>set.has(r.id)?apply(r):r);
 const movedRacks=new Set(board.racks.filter(r=>set.has(r.id)).map(r=>r.id));
 return {...board,racks,devices:board.devices.map(d=>set.has(d.id)||(d.rack&&movedRacks.has(d.rack))?apply(d):d)};
}
/** Remove a site; its devices and racks stay on the board, unassigned. */
export function deleteSite(board:Board,siteId:string):Board{
 const strip=<T extends {site?:string;zone?:string}>(x:T):T=>{if(x.site!==siteId)return x;const {site:_s,zone:_z,...r}=x;void _s;void _z;return r as T;};
 return {...board,sites:(board.sites??[]).filter(s=>s.id!==siteId),devices:board.devices.map(strip),racks:board.racks.map(strip)};
}
export function updateSite(board:Board,siteId:string,patch:Partial<Omit<Site,'id'>>):Board{return {...board,sites:(board.sites??[]).map(s=>s.id===siteId?{...s,...patch}:s)};}
export function addSite(board:Board,kind:SiteKind,opts:TemplateOpts={}):{board:Board;site:Site}{
 const st=SITE_STYLE[kind],n=(board.sites??[]).filter(s=>s.kind===kind).length+1;
 const id=uniqueSiteId(board,kind);
 const base=siteTemplate(kind,{...opts,id,name:opts.name??`${st.label} ${n}`});
 const p=opts.x!==undefined&&opts.y!==undefined?{x:opts.x,y:opts.y}:freeSpot(board,base.w,base.h);
 const site={...base,...p};return {board:{...board,sites:[...(board.sites??[]),site]},site};
}
function uniqueSiteId(board:Board,kind:SiteKind){const short:Record<SiteKind,string>={home:'home','small-business':'smb',branch:'branch',commercial:'bldg',enterprise:'hq',campus:'campus',datacenter:'dc',isp:'pop'};let n=1;const ids=new Set((board.sites??[]).map(s=>s.id));while(ids.has(`${short[kind]}-${n}`))n++;return `${short[kind]}-${n}`;}

/** Which zone a device of this role should live in (network gear → closet/IDF/MDF/MMR/rows, people → offices/rooms). */
export function zoneForRole(site:Site,role:Role,index=0,inRack=false):string|undefined{
 const zs=site.zones??[];if(!zs.length)return;
 const pick=(...kinds:SiteZoneKind[])=>{for(const k of kinds){const list=zs.filter(z=>z.kind===k);if(list.length)return list[index%list.length].id;}};
 switch(role){
  case 'internet':return pick('mmr','closet','mdf','idf','noc');
  case 'router':case 'firewall':return site.kind==='datacenter'||site.kind==='isp'?pick('mmr','row'):pick('mdf','closet','idf');
  case 'core':case 'patch':case 'power':return site.kind==='datacenter'||site.kind==='isp'?pick('row'):pick('mdf','closet','idf');
  case 'switch':return site.kind==='datacenter'||site.kind==='isp'?pick('row'):(site.kind==='commercial'||site.kind==='enterprise'||site.kind==='campus'?pick('idf','mdf','closet'):pick('closet','idf','mdf'));
  case 'fabric':case 'rsw':case 'gpu':case 'storage':return pick('row','cage','closet','mdf','idf');
  case 'server':return inRack||site.kind==='datacenter'?pick('row','closet','mdf','idf'):pick('closet','mdf','idf','office');
  case 'ap':return pick('hall','office','room','lobby');
  default:{const list=zs.filter(z=>z.kind==='office'||z.kind==='room');return list.length?list[index%list.length].id:pick('lobby','noc','hall');}
 }
}
/** Building (0-based) and floor (1-based) a device belongs to from planner naming: "B2-PC-3" → building 1;
    the trailing number of ACC/PC/AP/PHONE/CAM names spreads floors ((n-1) mod floors) + 1. */
export function placementHint(site:Site,name:string):{building?:number;floor?:number}{
 const floors=Math.max(1,site.floors??1),bm=name.match(/\bB(\d{1,2})-/),nm=name.match(/\b(?:ACC|PC|AP|PHONE|CAM|LAPTOP|IDF|DIST)-?(\d{1,3})\b/i);
 const buildings=new Set((site.zones??[]).map(zoneGroup).filter(g=>/^Bldg /.test(g))).size;
 return {...(bm&&buildings?{building:(Number(bm[1])-1)%buildings}:{}),...(nm&&floors>1&&!/DIST/i.test(name)?{floor:((Number(nm[1])-1)%floors)+1}:{})};
}
/** Give every device of a site (that has no zone yet) a sensible room: network gear → closets/IDF/MDF/rows,
    people's devices spread evenly across offices/rooms; planner name hints pick the building and floor. */
export function autoZone(board:Board,siteId:string,force=false):Board{
 const site=board.sites?.find(s=>s.id===siteId);if(!site?.zones?.length)return board;
 const zs=site.zones,groups=[...new Set(zs.map(zoneGroup).filter(g=>/^Bldg /.test(g)))].sort();
 const counter=new Map<string,number>();const next=(k:string)=>{const n=counter.get(k)??0;counter.set(k,n+1);return n;};
 const scoped=(h:{building?:number;floor?:number})=>{let list=zs;if(h.building!==undefined&&groups[h.building])list=list.filter(z=>zoneGroup(z)===groups[h.building!]);if(h.floor!==undefined){const f=list.filter(z=>(z.floor??1)===h.floor);if(f.length)list=f;}return list;};
 const pickIn=(list:SiteZone[],role:Role,key:string,inRack:boolean)=>{const sub:Site={...site,zones:list};return zoneForRole(sub,role,next(key),inRack);};
 const rackZone=new Map<string,string>();
 const racks=board.racks.map(r=>{if(r.site!==siteId)return r;if(r.zone&&!force){rackZone.set(r.id,r.zone);return r;}
  const members=board.devices.filter(d=>d.rack===r.id),hint=members.map(d=>placementHint(site,d.name)).find(h=>h.building!==undefined||h.floor!==undefined)??{};
  const core=members.some(d=>/core|fw|edge|firewall/i.test(d.name));
  let z:string|undefined;
  if(site.kind==='datacenter'||site.kind==='isp')z=pickIn(zs,'rsw','rack',true);
  else if(core||(hint.building===undefined&&hint.floor===undefined))z=zs.find(x=>x.kind==='mdf')?.id??zs.find(x=>x.kind==='closet')?.id??pickIn(zs,'switch','rack',true);
  else{const list=scoped(hint);z=list.find(x=>x.kind==='idf')?.id??list.find(x=>x.kind==='mdf'||x.kind==='closet')?.id;}
  if(z)rackZone.set(r.id,z);return z?{...r,zone:z}:r;});
 const b2={...board,racks};
 return {...b2,devices:board.devices.map(d=>{if(d.site!==siteId||(d.zone&&!force))return d;
  if(d.rack&&rackZone.has(d.rack))return {...d,zone:rackZone.get(d.rack)};
  const role=deviceRole(d,b2),h=placementHint(site,d.name),list=scoped(h),key=`${role}|${h.building??''}|${h.floor??''}`;
  const z=pickIn(list,role,key,Boolean(d.rack))??zoneForRole(site,role,next(role),Boolean(d.rack));return z?{...d,zone:z}:d;})};
}

/* ------------------------------------------------------------------ auto-assign */
const TIER_KIND:Record<string,SiteKind>={home:'home','small-business':'small-business',commercial:'commercial',enterprise:'enterprise','data-center':'datacenter'};
/** Guess a site kind from a group of devices (pure heuristics mirroring the planner tiers). */
export function guessSiteKind(board:Board,ids:readonly string[]):SiteKind{
 const set=new Set(ids),ds=board.devices.filter(d=>set.has(d.id)),roles=ds.map(d=>deviceRole(d,board));
 if(roles.includes('fabric')||roles.filter(r=>r==='rsw').length>=2||roles.includes('gpu'))return 'datacenter';
 if(ds.some(d=>/wi-?fi router|home|archer|nighthawk|eero/i.test(d.name+' '+(d.modelKey??''))))return 'home';
 const sw=ds.filter(d=>d.kind==='switch').length,hosts=ds.filter(d=>['workstation','ap','phone'].includes(d.kind)).length,l3=ds.filter(d=>d.kind==='switch'&&d.net?.ipRouting).length;
 if(sw>=10||hosts>=80||l3>=3)return 'enterprise';
 if(sw>=3||hosts>=20||l3>=1)return 'commercial';
 if(sw<=1&&hosts<=6&&!ds.some(d=>d.kind==='server'&&d.rack))return ds.length<=10?'home':'small-business';
 return 'small-business';
}
void TIER_KIND;
/** Internet/WAN boundary: an ISP/internet node (deviceRole 'internet') or a router named WAN/MPLS/carrier. */
export const isWanNode=(board:Board,d:Device)=>deviceRole(d,board)==='internet'||((d.kind==='router'||d.kind==='switch')&&/\b(wan|mpls|carrier|isp|pop)\b/i.test(d.name));
/** Infer sites: devices connected without passing through an ISP/WAN node form one site (named by kind).
    Already-assigned devices keep their site; groups touching an existing site join it. WAN nodes go to an ISP site. */
export function autoAssignSites(board:Board):Board{
 let b:Board={...board,sites:[...(board.sites??[])]};
 const wan=new Set(b.devices.filter(d=>isWanNode(b,d)).map(d=>d.id));
 const adj=new Map<string,string[]>();for(const d of b.devices)adj.set(d.id,[]);
 for(const c of b.cables){if(wan.has(c.a.device)||wan.has(c.b.device))continue;adj.get(c.a.device)?.push(c.b.device);adj.get(c.b.device)?.push(c.a.device);}
 // Wi-Fi clients have no cable: they belong with the AP they associate to (by id, else an AP broadcasting their SSID)
 for(const d of b.devices){const w=d.net?.wifi;if(!w||wan.has(d.id))continue;const ap=(w.ap&&b.devices.find(x=>x.id===w.ap))||b.devices.find(x=>x.kind==='ap'&&(x.net?.ssids??[]).some(z=>z.name===w.ssid));if(ap&&!wan.has(ap.id)){adj.get(d.id)?.push(ap.id);adj.get(ap.id)?.push(d.id);}}
 for(const d of b.devices)if(d.stackOn&&!wan.has(d.id)&&!wan.has(d.stackOn)){adj.get(d.id)?.push(d.stackOn);adj.get(d.stackOn)?.push(d.id);}
 // devices sharing a rack belong together
 const byRack=new Map<string,string[]>();for(const d of b.devices)if(d.rack&&!wan.has(d.id))(byRack.get(d.rack)??byRack.set(d.rack,[]).get(d.rack)!).push(d.id);
 for(const list of byRack.values())for(let i=1;i<list.length;i++){adj.get(list[0])!.push(list[i]);adj.get(list[i])!.push(list[0]);}
 const seen=new Set<string>(),groups:string[][]=[];
 for(const d of b.devices){if(seen.has(d.id)||wan.has(d.id))continue;const g:string[]=[],q=[d.id];seen.add(d.id);while(q.length){const x=q.pop()!;g.push(x);for(const y of adj.get(x)??[])if(!seen.has(y)){seen.add(y);q.push(y);}}groups.push(g);}
 const assigned:{site:string;ids:string[]}[]=[];
 for(const g of groups){
  const existing=g.map(id=>at(b,id)!.site).filter((s):s is string=>Boolean(s)&&Boolean(b.sites!.some(x=>x.id===s)));
  let siteId:string;
  if(existing.length){const cnt=new Map<string,number>();for(const s of existing)cnt.set(s,(cnt.get(s)??0)+1);siteId=[...cnt].sort((a,z)=>z[1]-a[1])[0][0];}
  else{const kind=guessSiteKind(b,g);const r=addSite(b,kind);b=r.board;siteId=r.site.id;}
  const free=g.filter(id=>!at(b,id)!.site);if(free.length){b=assignToSite(b,free,siteId);assigned.push({site:siteId,ids:free});}
  const racks=[...new Set(g.map(id=>at(b,id)!.rack).filter(Boolean))].filter(r=>!b.racks.find(x=>x.id===r)?.site);
  if(racks.length)b={...b,racks:b.racks.map(r=>racks.includes(r.id)?{...r,site:siteId}:r)};
 }
 const freeWan=[...wan].filter(id=>!at(b,id)!.site);
 if(freeWan.length){let isp=b.sites!.find(s=>s.kind==='isp');if(!isp){const r=addSite(b,'isp',{name:'ISP POP'});b=r.board;isp=r.site;}b=assignToSite(b,freeWan,isp.id);assigned.push({site:isp.id,ids:freeWan});}
 for(const a of new Set(assigned.map(x=>x.site)))b=autoZone(b,a);
 return b;
}

/* ------------------------------------------------------------------ import a board as a new site */
export type ImportOpts={at?:{x:number;y:number};name?:string;/** 'shared-isp' (default): re-home the imported ISP node(s) onto the world's ISP POP with renumbered WAN /30s; 'keep': import as-is (isolated copy of the internet). */wan?:'shared-isp'|'keep';/** Prefix device names with a short site code (default true). */prefixNames?:boolean;/** Network-map bounds to pack into (defaults to board.ts MIN/MAX). */mapBounds?:{minX:number;maxX:number;minY:number;maxY:number};/** Internal: keep device/rack/cable ids and map positions (used when adopting unassigned devices). */keepIds?:boolean;/** Leave unassigned devices alone (default: adopt them into their own site first so every device has a site). */noAdopt?:boolean;/** Data centers etc. with no ISP node get an edge router uplinked to the POP (default true). */connectWan?:boolean};
export type ImportResult={board:Board;site:Site;warnings:string[];/** Network-map scale applied to the imported layout (1 = unchanged). */scale:number;region:{x:number;y:number;w:number;h:number}};

const ID_RE=/^[a-zA-Z0-9-]{1,64}$/;
function hashId(s:string){let h=2166136261;for(let i=0;i<s.length;i++){h^=s.charCodeAt(i);h=Math.imul(h,16777619);}return (h>>>0).toString(36);}
/** Short code for names: "Home 3" → "H3", "Small business 1" → "SB1". */
export function siteCode(s:Pick<Site,'name'|'kind'>){const words=s.name.split(/\s+/).filter(Boolean),num=s.name.match(/\d+/)?.[0]??'';const letters=words.filter(w=>!/^\d+$/.test(w)).map(w=>w[0].toUpperCase()).join('').slice(0,3);return (letters+num)||SITE_STYLE[s.kind].label[0];}

/** Bounding box of devices on the network map (with a margin for icons/labels). */
export function mapBox(devs:readonly Pick<Device,'x'|'y'>[]){if(!devs.length)return {x:0,y:0,w:0,h:0};const xs=devs.map(d=>d.x),ys=devs.map(d=>d.y),x=Math.min(...xs)-120,y=Math.min(...ys)-90;return {x,y,w:Math.max(...xs)+120-x,h:Math.max(...ys)+90-y};}
/** Network-map regions already used: one box per site plus one for unassigned devices. */
export function mapRegions(board:Board){const groups=new Map<string,Device[]>();for(const d of board.devices){const k=d.site??'';(groups.get(k)??groups.set(k,[]).get(k)!).push(d);}return [...groups.values()].map(mapBox);}

/** Merge another board (e.g. a planner build) into this board as a new site (pure). */
export function importAsSite(board:Board,other:Board,kind:SiteKind,at0?:{x:number;y:number}|ImportOpts):Board{return importAsSiteDetailed(board,other,kind,at0&&'x' in at0?{at:at0}:(at0 as ImportOpts|undefined)).board;}
export function importAsSiteDetailed(board:Board,other:Board,kind:SiteKind,opts:ImportOpts={}):ImportResult{
 const warnings:string[]=[];
 if(!opts.noAdopt&&!opts.keepIds){const a=adoptUnassigned(board);board=a.board;warnings.push(...a.warnings);}
 let b:Board={...board,devices:[...board.devices],racks:[...board.racks],cables:[...board.cables],sites:[...(board.sites??[])]};
 const st=SITE_STYLE[kind],n=b.sites!.filter(s=>s.kind===kind).length+1;
 const siteId=uniqueSiteId(b,kind);void n;
 const tpl=siteTemplate(kind,{id:siteId,name:opts.name??`${st.label} ${n}`});
 const spot=opts.at??freeSpot(b,tpl.w,tpl.h);
 const site:Site={...tpl,...spot};b.sites!.push(site);
 // --- ids
 const used=new Set<string>([...b.devices.map(d=>d.id),...b.racks.map(r=>r.id),...b.cables.map(c=>c.id)]);
 const idMap=new Map<string,string>();
 const fresh=(old:string)=>{if(opts.keepIds){used.add(old);idMap.set(old,old);return old;}let id=`${siteId}-${old}`;if(!ID_RE.test(id)||used.has(id))id=`${siteId}-${hashId(old)}`;let i=2;while(used.has(id)||!ID_RE.test(id))id=`${siteId}-${hashId(old+i++)}`.slice(0,64);used.add(id);idMap.set(old,id);return id;};
 for(const x of [...other.devices,...other.racks,...other.cables,...(other.serviceCables??[])])fresh(x.id);
 const rid=(id:string)=>idMap.get(id)??id;
 // --- network map region
 const bounds=opts.mapBounds??{minX:MIN_X,maxX:MAX_X,minY:MIN_Y,maxY:MAX_Y};
 const box=mapBox(other.devices),regions=opts.keepIds?[]:mapRegions(board);
 let scale=1,origin={x:bounds.minX,y:bounds.minY},placed=false;
 for(const s of [1,0.8,0.65,0.5,0.4,0.3,0.22,0.16]){const w=box.w*s,h=box.h*s;
  if(w>bounds.maxX-bounds.minX||h>bounds.maxY-bounds.minY)continue;
  // try candidates: right of / below each region, then a scan
  const cands:{x:number;y:number}[]=[{x:bounds.minX,y:bounds.minY}];for(const r of regions){cands.push({x:r.x+r.w+60,y:r.y},{x:r.x,y:r.y+r.h+60},{x:bounds.minX,y:r.y+r.h+60});}
  for(let y=bounds.minY;y+h<=bounds.maxY;y+=100)for(let x=bounds.minX;x+w<=bounds.maxX;x+=100)cands.push({x,y});
  const fit=cands.find(c=>c.x>=bounds.minX&&c.y>=bounds.minY&&c.x+w<=bounds.maxX&&c.y+h<=bounds.maxY&&!regions.some(r=>overlap({x:c.x,y:c.y,w,h},r,20)));
  if(fit){scale=s;origin=fit;placed=true;break;}}
 if(!placed){warnings.push('The network map has no free region for this site; its devices overlap others on the 2D map (raise MIN/MAX map bounds).');scale=Math.min(1,(bounds.maxX-bounds.minX)/Math.max(1,box.w),(bounds.maxY-bounds.minY)/Math.max(1,box.h));}
 else if(scale<1)warnings.push(`Network map is crowded: this site's 2D layout was scaled to ${Math.round(scale*100)}% to fit (raise MIN/MAX map bounds to keep full size).`);
 if(opts.keepIds){scale=1;origin={x:box.x,y:box.y};placed=true;warnings.splice(0);}
 const mx=(x:number)=>Math.round(Math.min(bounds.maxX,Math.max(bounds.minX,origin.x+(x-box.x)*scale)));
 const my=(y:number)=>Math.round(Math.min(bounds.maxY,Math.max(bounds.minY,origin.y+(y-box.y)*scale)));
 // --- copy racks, devices, cables
 const code=siteCode(site),pfx=(name:string)=>opts.prefixNames===false?name:`${code} ${name}`.length<=40?`${code} ${name}`:name;
 for(const r of other.racks)b.racks.push({...r,id:rid(r.id),name:pfx(r.name).slice(0,40),site:siteId});
 const newDevs:Device[]=other.devices.map(d=>{const c:Device=structuredClone(d);c.id=rid(d.id);c.name=pfx(d.name).slice(0,40);c.x=mx(d.x);c.y=my(d.y);c.site=siteId;delete c.zone;
  if(c.rack)c.rack=rid(c.rack);if(c.stackOn)c.stackOn=rid(c.stackOn);if(c.net?.wifi?.ap)c.net.wifi.ap=rid(c.net.wifi.ap);return c;});
 b.devices.push(...newDevs);
 for(const c of other.cables)b.cables.push({...structuredClone(c),id:rid(c.id),a:{...c.a,device:rid(c.a.device)},b:{...c.b,device:rid(c.b.device)}});
 // v48 QA P1-2: power cords and console cables (board.serviceCables) come along too, ids remapped — without them every PSU behind a
 // rack PDU reads unfed after syncPowerFeeds and the imported site comes up dark
 if(other.serviceCables?.length){const ids=new Set(b.devices.map(d=>d.id));b.serviceCables=[...(b.serviceCables??[]),...other.serviceCables.map(c=>({...structuredClone(c),id:rid(c.id),a:{...c.a,device:rid(c.a.device)},b:{...c.b,device:rid(c.b.device)}})).filter(c=>ids.has(c.a.device)&&ids.has(c.b.device))];}
 // --- WAN: re-home onto the shared ISP POP
 if((opts.wan??'shared-isp')==='shared-isp'){
  // The provider's ONT/modem stays in the customer premises; only the internet stand-in is re-homed onto the POP.
  const isps=newDevs.filter(d=>!/^nokia-g-010g/.test(String(d.modelKey??''))&&(deviceRole(d,b)==='internet'||Object.values(d.net?.loopbacks??{}).some(l=>l.ip==='8.8.8.8')));
  if(isps.length){const r=rehomeWan(b,siteId,isps.map(d=>d.id),newDevs.map(d=>d.id));b=r.board;warnings.push(...r.warnings);}
  else if(kind!=='isp'&&opts.connectWan!==false){b=autoZone(b,siteId);const r=connectSiteToIsp(b,siteId);b=r.board;warnings.push(...r.warnings);}
  else if(kind!=='isp')warnings.push(`${site.name} has no ISP/internet node; it is imported without a WAN link.`);
 }
 // enterprise/campus planner builds carry their branch offices (BR1-*, BR2-* …) and the carrier MPLS PE: branches are
 // separate buildings, so each becomes its own branch site next to HQ
 if(kind==='enterprise'||kind==='campus'){
  const groups=new Map<string,string[]>();for(const d of devicesIn(b,siteId)){const m=d.name.match(/\bBR(\d+)-/);if(m)(groups.get(m[1])??groups.set(m[1],[]).get(m[1])!).push(d.id);}
  const hq=b.sites!.find(x=>x.id===siteId)!;
  for(const [n,ids] of [...groups].sort((x,y)=>Number(x[0])-Number(y[0]))){const tpl=SITE_STYLE.branch.size,spot=freeSpot(b,tpl.w,tpl.h,{x:hq.x+hq.w+150,y:hq.y+(Number(n)-1)*(tpl.h+120)});
   const r=addSite(b,'branch',{x:spot.x,y:spot.y,name:`${hq.name.replace(/\s+\d+$/,'')} branch ${n}`});b=assignToSite(r.board,ids,r.site.id);b=autoZone(b,r.site.id);}
  // the carrier MPLS PE stays with HQ (it is the private WAN hand-off, not the internet: moving it into the ISP site would make the HQ edge look internet-facing)
 }
 b=autoZone(b,siteId);
 return {board:b,site:b.sites!.find(s=>s.id===siteId)!,warnings,scale,region:{x:origin.x,y:origin.y,w:box.w*scale,h:box.h*scale}};
}

/** Next free site index for public WAN numbering (100.64.<k>.0/24 per site). */
function wanIndex(b:Board){const usedK=new Set<number>();for(const d of b.devices)for(const f of Object.values(d.net?.ifaces??{})){const m=f.ip?.match(/^100\.6[45]\.(\d+)\./);if(m)usedK.add(Number(m[1]));}let k=1;while(usedK.has(k))k++;return k;}
const POP_NAME='ISP POP core';
/** World ISP: the ISP site's POP router (Loopback0 8.8.8.8). Created on first use. */
export function ensureIspPop(board:Board):{board:Board;pop:string;site:string}{
 let b=board;let isp=b.sites?.find(s=>s.kind==='isp');
 if(!isp){const r=addSite(b,'isp',{name:'ISP POP'});b=r.board;isp=r.site;}
 const existing=b.devices.find(d=>d.site===isp!.id&&Object.values(d.net?.loopbacks??{}).some(l=>l.ip==='8.8.8.8'));
 if(existing)return {board:b,pop:existing.id,site:isp.id};
 const used=new Set(b.devices.map(d=>d.id));let id='isp-pop-core',i=2;while(used.has(id))id=`isp-pop-core-${i++}`;
 /* v46 QA P2-15: the POP gets its own patch of the 2D map — to the right of every existing region (or below them when the
    map is full to the right), never on top of the first site that was imported into the top-left corner */
 const box=mapRegions(b).filter(r=>r.w>0),pad=260,pw=420,ph=320;
 const clear=(x0:number,y0:number)=>!box.some(r=>x0-pw/2<r.x+r.w+pad&&x0+pw/2>r.x-pad&&y0-ph/2<r.y+r.h+pad&&y0+ph/2>r.y-pad);
 let x=0,y=0;if(box.length){const top=Math.min(...box.map(r=>r.y)),right=Math.max(...box.map(r=>r.x+r.w)),bottom=Math.max(...box.map(r=>r.y+r.h)),left=Math.min(...box.map(r=>r.x));
  const cands:[number,number][]=[[right+pad+pw/2,top+ph/2],[left+pw/2,bottom+pad+ph/2],[right+pad+pw/2,bottom+pad+ph/2]];
  [x,y]=cands.map(([cx,cy]):[number,number]=>[Math.min(MAX_X-100,Math.max(MIN_X+100,cx)),Math.min(MAX_Y-100,Math.max(MIN_Y+80,cy))]).find(([cx,cy])=>clear(cx,cy))??[Math.min(MAX_X-100,right+pad),Math.max(MIN_Y+80,top)];}
 x=Math.round(x);y=Math.round(y);
 const net:NetConfig={loopbacks:{'0':{ip:'8.8.8.8',mask:'255.255.255.255',description:'Internet test host / resolver'}},ifaces:{},services:{dns:{enabled:true,records:[]}}};
 const pop:Device={id,kind:'router',name:POP_NAME,x,y,power:true,vlan:1,rack:'',unit:1,disabled:[],modelKey:'mx204',net,site:isp.id};
 b={...b,devices:[...b.devices,pop]};b=autoZone(b,isp.id);
 return {board:b,pop:id,site:isp.id};
}
const WAN_TYPES:CableType[]=['os2-lc-lc','cat6-ethernet','cat6a-ethernet','om4-lc-lc'];
const AGG_NAME='ISP POP aggregation';
type Plug={pa:string;pz:string};
const busyPorts=(b:Board,id:string)=>new Set(b.cables.flatMap(c=>[c.a,c.b]).filter(e=>e.device===id).map(e=>e.port));
/** Cable a ↔ z on the first free compatible port pair; returns the new board and ports, or the last reason. */
function plugAny(b:Board,a:string,z:string,types=WAN_TYPES):{board?:Board;plug?:Plug;why:string}{
 let why='no free port';
 for(const type of types){const da=at(b,a)!,dz=at(b,z)!,ba=busyPorts(b,a),bz=busyPorts(b,z);
  for(const pa of portList(da)){if(ba.has(pa))continue;for(const pz of portList(dz)){if(bz.has(pz))continue;const r=plugCable(b,{device:a,port:pa},{device:z,port:pz},type);if(r.board)return {board:r.board,plug:{pa,pz},why:''};why=r.reason;}}}
 return {why};
}
const setNet=(b:Board,id:string,f:(n:NetConfig)=>void):Board=>({...b,devices:b.devices.map(x=>{if(x.id!==id)return x;const n=structuredClone(x.net??{});f(n);delete n.saved;delete n.startup;return {...x,net:n};})});
const MASK30='255.255.255.252';
/** Add an ISP aggregation L3 switch (48 × RJ-45 routed ports) uplinked to the POP core on fibre. */
function addAggregation(b:Board,pop:string,ispSite:string):{board:Board;agg?:string;why:string}{
 const used=new Set(b.devices.map(d=>d.id)),n=b.devices.filter(d=>d.name.startsWith(AGG_NAME)).length+1;let id=`isp-pop-agg-${n}`,i=2;while(used.has(id))id=`isp-pop-agg-${n}-${i++}`;
 const core=at(b,pop)!;
 const agg:Device={id,kind:'switch',name:`${AGG_NAME} ${n}`,x:Math.min(MAX_X,core.x+160*n),y:Math.min(MAX_Y,core.y+120),power:true,vlan:1,rack:'',unit:1,disabled:[],modelKey:'c9300-48p',site:ispSite,net:{ipRouting:true,ifaces:{}}};
 let nb:Board={...b,devices:[...b.devices,agg]};
 const r=plugAny(nb,id,pop,['os2-lc-lc']);if(!r.board)return {board:b,why:`POP core has no free fibre port for another aggregation switch (${r.why})`};
 nb=r.board;const j=n,aIp=`100.66.${Math.floor(j/64)}.${(j%64)*4+2}`,cIp=`100.66.${Math.floor(j/64)}.${(j%64)*4+1}`;
 nb=setNet(nb,id,x=>{x.ifaces={...x.ifaces,[r.plug!.pa]:{ip:aIp,mask:MASK30,routed:true,description:'Uplink to ISP POP core'}};x.routes=[{prefix:'0.0.0.0',mask:'0.0.0.0',nextHop:cIp}];});
 nb=setNet(nb,pop,x=>{x.ifaces={...x.ifaces,[r.plug!.pz]:{...x.ifaces?.[r.plug!.pz],ip:cIp,mask:MASK30,description:`To ${agg.name}`}};});
 return {board:autoZone(nb,ispSite),agg:id,why:''};
}
/** Re-home imported ISP stand-ins onto the world POP: they become per-site ISP handoffs (demarc) with a renumbered
    public /24 (203.0.113.x → 100.64.k.x everywhere in the site) and an uplink /30 (100.65.0.0/16) to the POP core
    (fibre) or to an ISP aggregation switch (copper; added on demand and uplinked to the core). */
function rehomeWan(board:Board,siteId:string,ispIds:string[],siteDevIds:string[],o:{rename?:boolean;publicLoopback?:boolean}={}):{board:Board;warnings:string[]}{
 const warnings:string[]=[];const k=wanIndex(board);
 if(k>255){warnings.push('More than 255 sites share the ISP POP; WAN left as imported.');return {board,warnings};}
 let {board:b,pop,site:ispSite}=ensureIspPop(board);
 const siteSet=new Set(siteDevIds);
 // Public addressing of the replaced ISP node(s), whatever numbering the build used: the subnets on their interfaces,
 // the customer prefixes they route (e.g. a WAN /30 behind an ONT), and any documentation range (203.0.113/24,
 // 198.51.100/24, 192.0.2/24) used in the site. Each /24 involved gets its own 100.64.k.0/24 (host part kept), so default
 // routes, NAT outside interfaces, BGP neighbours and saved configs on every edge device follow the new circuit(s).
 const ip2n=(ip:string)=>ip.split('.').reduce((x,o)=>x*256+Number(o),0)>>>0;
 const mlen=(m:string)=>ip2n(m).toString(2).replace(/0/g,'').length;
 const groups=new Map<number,{k:number;all:boolean;subnets:{net:number;size:number}[]}>();
 const want=(net:number,size:number,all=false)=>{const g24=net>>>8;const g=groups.get(g24)??{k:0,all:false,subnets:[]};g.all||=all;if(!all&&!g.subnets.some(x=>x.net===net))g.subnets.push({net,size});groups.set(g24,g);};
 for(const id of ispIds){const d=at(b,id);
  for(const f of Object.values(d?.net?.ifaces??{})){if(!f.ip||!f.mask)continue;const len=mlen(f.mask);if(len<24||len>31)continue;const size=2**(32-len);want((ip2n(f.ip)&~(size-1))>>>0,size);}
  for(const r of d?.net?.routes??[]){if(!/^\d+\.\d+\.\d+\.\d+$/.test(r.prefix)||r.prefix==='0.0.0.0')continue;const len=mlen(r.mask);if(len<24||len>32)continue;const size=2**(32-len);want((ip2n(r.prefix)&~(size-1))>>>0,size);}}
 const siteJson=JSON.stringify(b.devices.filter(d=>siteSet.has(d.id)).map(d=>d.net??{}));
 for(const doc of ['203.0.113','198.51.100','192.0.2'])if(siteJson.includes(doc+'.'))want(ip2n(doc+'.0'),256,true);
 const taken=new Set<number>();for(const d of b.devices)for(const f of Object.values(d.net?.ifaces??{})){const m=f.ip?.match(/^100\.64\.(\d+)\./);if(m)taken.add(Number(m[1]));}
 const ks:number[]=[];{let next=k;for(const g of [...groups.values()]){while(taken.has(next)||ks.includes(next))next++;g.k=next;ks.push(next);next++;}}
 if(!ks.length)ks.push(k);
 const mapIp=(ip:string)=>{const n=ip2n(ip),g=groups.get(n>>>8);if(!g)return ip;if(g.all||g.subnets.some(x=>n>=x.net&&n<x.net+x.size))return `100.64.${g.k}.${n&255}`;return ip;};
 const remap=(s:string)=>s.replace(/\b(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})\b/g,ip=>ip.split('.').every(o=>Number(o)<256)?mapIp(ip):ip);
 b={...b,devices:b.devices.map(d=>{if(!siteSet.has(d.id)||!d.net)return d;const net=JSON.parse(remap(JSON.stringify(d.net))) as NetConfig;if(d.net.startup)delete net.saved;return {...d,net};})};
 const site=b.sites!.find(s=>s.id===siteId)!;
 ispIds.forEach((ispId,i)=>{
  b=setNet(b,ispId,net=>{for(const [lk,l] of Object.entries(net.loopbacks??{}))if(l.ip==='8.8.8.8'||l.ip==='1.1.1.1')delete net.loopbacks![lk];});
  if(o.rename!==false)b={...b,devices:b.devices.map(x=>x.id===ispId?{...x,name:`ISP handoff · ${siteCode(site)}${ispIds.length>1?`-${i+1}`:''}`.slice(0,40)}:x)};
  if(o.publicLoopback)b=setNet(b,ispId,n=>{n.loopbacks={...n.loopbacks,'0':{ip:`100.64.${k}.1`,mask:'255.255.255.255',description:'Public address of the site'}};});
  const aggs=b.devices.filter(d=>d.site===ispSite&&d.name.startsWith(AGG_NAME)).map(d=>d.id);
  let via:string|undefined,plug:Plug|undefined,why='';
  // sites attach to aggregation switches (48 × RJ-45 + 7 × SFP+ each); the core's 12 fibre ports uplink aggregations
  for(const t of aggs){const r=plugAny(b,ispId,t);if(r.board){b=r.board;via=t;plug=r.plug;break;}why=r.why;}
  if(!via){const a=addAggregation(b,pop,ispSite);if(a.agg){b=a.board;const r=plugAny(b,ispId,a.agg);if(r.board){b=r.board;via=a.agg;plug=r.plug;}else why=r.why;}else why=a.why;}
  if(!via){const r=plugAny(b,ispId,pop);if(r.board){b=r.board;via=pop;plug=r.plug;}else why=r.why;}
  if(!via||!plug){warnings.push(`Could not cable ${at(b,ispId)!.name} to the ISP POP (${why}).`);return;}
  const sub=k*4+i,mask=MASK30,a=`100.65.${Math.floor(sub/64)}.${(sub%64)*4+2}`,z=`100.65.${Math.floor(sub/64)}.${(sub%64)*4+1}`;
  const viaDev=at(b,via)!,routed=viaDev.kind==='switch';
  b=setNet(b,ispId,n=>{n.ifaces={...n.ifaces,[plug!.pa]:{...n.ifaces?.[plug!.pa],ip:a,mask,description:'Uplink to ISP POP'}};n.routes=[...(n.routes??[]).filter(r=>r.prefix!=='0.0.0.0'),{prefix:'0.0.0.0',mask:'0.0.0.0',nextHop:z}];});
  b=setNet(b,via,n=>{n.ifaces={...n.ifaces,[plug!.pz]:{...n.ifaces?.[plug!.pz],ip:z,mask,...(routed?{routed:true}:{}),description:`To ${at(b,ispId)!.name}`.slice(0,60)}};n.routes=[...(n.routes??[]),...ks.map(kk=>({prefix:`100.64.${kk}.0`,mask:'255.255.255.0',nextHop:a}))];});
  if(via!==pop){const up=Object.values(at(b,via)!.net?.ifaces??{}).find(f=>f.description==='Uplink to ISP POP core')?.ip;
   if(up)b=setNet(b,pop,n=>{n.routes=[...(n.routes??[]),...ks.map(kk=>({prefix:`100.64.${kk}.0`,mask:'255.255.255.0',nextHop:up})),{prefix:z.replace(/\d+$/,String(Number(z.split('.')[3])-1)),mask,nextHop:up}];});}
 });
 return {board:b,warnings};
}
/** Give a site with no WAN link an edge router (Juniper MX204) in its MMR/MDF, uplinked on fibre to the world ISP POP,
    with a public address 100.64.k.1 routed by the POP. No-op when the site already has a link to another site. */
export function connectSiteToIsp(board:Board,siteId:string):{board:Board;warnings:string[];edge?:string}{
 const site=board.sites?.find(s=>s.id===siteId);if(!site||site.kind==='isp')return {board,warnings:[]};
 const ids=new Set(devicesIn(board,siteId).map(d=>d.id));
 if(board.cables.some(c=>ids.has(c.a.device)!==ids.has(c.b.device)))return {board,warnings:[]};
 const used=new Set([...board.devices.map(d=>d.id),...board.racks.map(r=>r.id),...board.cables.map(c=>c.id)]);let id=`${siteId}-edge`,i=2;while(used.has(id))id=`${siteId}-edge-${i++}`;
 const box=mapBox(devicesIn(board,siteId));
 const edge:Device={id,kind:'router',name:`${siteCode(site)} edge router`.slice(0,40),x:Math.round(clampN(box.w?box.x+box.w/2:0,MIN_X,MAX_X)),y:Math.round(clampN(box.w?box.y+40:0,MIN_Y,MAX_Y)),power:true,vlan:1,rack:'',unit:1,disabled:[],modelKey:'mx204',site:siteId,net:{ifaces:{}}};
 let b:Board={...board,devices:[...board.devices,edge]};b=autoZone(b,siteId);
 const r=rehomeWan(b,siteId,[id],[id],{rename:false,publicLoopback:true});
 const warnings=[...r.warnings];if(!warnings.length)warnings.push(`${site.name} had no internet edge, so an edge router (${edge.name}) now uplinks it to the ISP POP on fibre; route its inside networks to it when you are ready.`);
 return {board:r.board,warnings,edge:id};
}
const clampN=(v:number,a:number,z:number)=>Math.min(z,Math.max(a,v));
/** Adopt devices with no (valid) site: each connected group becomes its own site, keeping ids and map positions, and
    its ISP node is re-homed onto the world POP like any import. */
export function adoptUnassigned(board:Board):{board:Board;warnings:string[]}{
 const valid=new Set((board.sites??[]).map(s=>s.id)),un=board.devices.filter(d=>!d.site||!valid.has(d.site));
 if(!un.length)return {board,warnings:[]};
 const unIds=new Set(un.map(d=>d.id));
 const view:Board={...board,sites:[],devices:un.map(({site:_s,zone:_z,...d})=>d),cables:board.cables.filter(c=>unIds.has(c.a.device)&&unIds.has(c.b.device)),racks:board.racks.filter(r=>un.some(d=>d.rack===r.id)).map(({site:_s,zone:_z,...r})=>r)};
 const inferred=autoAssignSites(view);let b={...board,devices:board.devices.map(d=>unIds.has(d.id)?(({site:_s,zone:_z,...x})=>x)(d) as Device:d)};const warnings:string[]=[];
 for(const s of inferred.sites!){if(s.kind==='isp')continue;
  const grp=new Set(inferred.devices.filter(d=>d.site===s.id).map(d=>d.id));
  for(const c of view.cables){if(grp.has(c.a.device)&&isWanNode(view,at(view,c.b.device)!))grp.add(c.b.device);if(grp.has(c.b.device)&&isWanNode(view,at(view,c.a.device)!))grp.add(c.a.device);}
  const devs=b.devices.filter(d=>grp.has(d.id)&&!d.site);if(!devs.length)continue;const ds=new Set(devs.map(d=>d.id));
  const rk=new Set(devs.map(d=>d.rack).filter(Boolean));
  const sub:Board={version:1,layoutRev:b.layoutRev,devices:devs,racks:b.racks.filter(r=>rk.has(r.id)),cables:b.cables.filter(c=>ds.has(c.a.device)&&ds.has(c.b.device))};
  const rest:Board={...b,devices:b.devices.filter(d=>!ds.has(d.id)),racks:b.racks.filter(r=>!rk.has(r.id)),cables:b.cables.filter(c=>!ds.has(c.a.device)&&!ds.has(c.b.device))};
  const cross=b.cables.filter(c=>ds.has(c.a.device)!==ds.has(c.b.device));
  const r=importAsSiteDetailed(rest,sub,s.kind,{keepIds:true,prefixNames:false,noAdopt:true});
  b={...r.board,cables:[...r.board.cables,...cross]};warnings.push(`Your existing network became the site “${r.site.name}”.`,...r.warnings);
 }
 return {board:b,warnings};
}
const portList=(d:Device)=>{try{return [...portsOf(d)];}catch{return [];}};

/* ------------------------------------------------------------------ summary */
export type SiteSummary={devices:number;racks:number;cables:number;wanLinks:number;byRole:Partial<Record<Role,number>>;byZone:Record<string,number>;subnets:string[];vlans:number[];unzoned:number;gateways:string[]};
/** Counts, subnets and VLANs of one site (health is a caller hook, e.g. doctor findings filtered by site). */
export function siteSummary(board:Board,site:Site):SiteSummary{
 const ds=devicesIn(board,site.id),ids=new Set(ds.map(d=>d.id)),byRole:SiteSummary['byRole']={},byZone:Record<string,number>={};
 const subnets=new Set<string>(),vlans=new Set<number>(),gateways:string[]=[];
 for(const d of ds){const r=deviceRole(d,board);byRole[r]=(byRole[r]??0)+1;if(d.zone)byZone[d.zone]=(byZone[d.zone]??0)+1;
  for(const v of Object.keys(d.net?.vlans??{}))vlans.add(Number(v));for(const p of Object.values(d.portProfiles??{}))p.mode==='access'?vlans.add(p.vlan):p.allowed.length<64&&p.allowed.forEach(v=>vlans.add(v));
  for(const p of d.net?.dhcpPools??[])subnets.add(`${p.network}/${maskLen(p.mask)}`);
  for(const f of Object.values(d.net?.ifaces??{})){if(f.nat==='outside')gateways.push(d.name);}
 }
 const inner=board.cables.filter(c=>ids.has(c.a.device)&&ids.has(c.b.device)).length,wan=board.cables.filter(c=>ids.has(c.a.device)!==ids.has(c.b.device)).length;
 return {devices:ds.length,racks:racksIn(board,site.id).length,cables:inner,wanLinks:wan,byRole,byZone,subnets:[...subnets].sort(),vlans:[...vlans].filter(v=>v>0).sort((a,z)=>a-z),unzoned:ds.filter(d=>!d.zone).length,gateways:[...new Set(gateways)]};
}
const maskLen=(m:string)=>m.split('.').reduce((s,o)=>s+(Number(o)>>>0).toString(2).replace(/0/g,'').length,0);

/** Cables whose two ends are in different sites (WAN / ISP / fibre between buildings). */
export function interSiteCables(board:Board):{cable:Cable;from:string;to:string}[]{
 const siteOfDev=new Map(board.devices.map(d=>[d.id,d.site]));const out:{cable:Cable;from:string;to:string}[]=[];
 for(const c of board.cables){const a=siteOfDev.get(c.a.device),z=siteOfDev.get(c.b.device);if(a&&z&&a!==z)out.push({cable:c,from:a,to:z});}
 return out;
}
export {SITE_KINDS};
