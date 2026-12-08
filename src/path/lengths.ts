/* Physical length model for one cable, in metres, with a breakdown of where the copper/fibre actually runs.
   Rules (in priority order):
     explicit  – Cable.lengthM stored on the board (field measurement / user edit) wins.
     wan       – a cable to the ISP / WAN node: premises hand-off cord + building entrance/drop + outside-plant fibre
                 from the ISP POP (site geometry when both sites exist, ×1.5 route factor; otherwise a stated default).
     rack      – same rack: U distance + 0.5 m dressing; different racks: overhead tray route (+0.6 m per rack position,
                 2 × 1.2 m vertical drops, rows crossed via the row-pitch) or the DC model's routed trunk path.
     zone      – office / home structured cabling from site-zone geometry (room centroid → IDF/closet distance × 1.3 route
                 factor, + 4 m per floor), TIA-568 permanent link ≤ 90 m + ≤ 10 m of cords.
     site      – campus backbone between buildings / sites (centre distance × 1.3).
     map       – no floor plan: a typical run for the environment (deterministic per cable id), flagged as an estimate.
   World coordinates: 1 unit ≈ 0.1 m (src/world/sites.ts). All figures are teaching estimates, not a survey. */
import {at,rackRow,rackStandard,floorRows,type Board,type Cable,type Device,type Rack,type Site,type SiteZone,type SiteKind} from '../board.ts';
import {deviceRole,type Role} from '../roles.ts';
import {readDc,slotOfRack,routeTrunk} from '../dc/model.ts';

export type LengthPart='patch cord'|'horizontal'|'riser/backbone'|'tray route'|'slack'|'service loop'|'outside plant'|'drop';
export type LengthBasis='explicit'|'rack'|'zone'|'site'|'map'|'wan';
export type AccessKind='gpon'|'fibre'|'dsl'|'coax';
export const ACCESS_LABEL:Record<AccessKind,string>={gpon:'GPON fibre (provider)',fibre:'Point-to-point fibre (provider)',dsl:'DSL copper loop (provider)',coax:'HFC coax / DOCSIS (provider)'};
export type Environment='home'|'office'|'campus'|'datacenter';
export type LengthSegment={part:LengthPart;m:number};
export type CableLength={
 meters:number;basis:LengthBasis;breakdown:LengthSegment[];
 /** True when the geometry came from a synthesized floor plan (board has no sites): an estimate, never a carrier verdict. */
 synthetic?:boolean;
 /** measured = Cable.lengthM; geometry = from racks, site zones, world sites or map distance; typical = an environment-typical
     or synthesized-plan estimate. Anything but measured is an estimate the learner should replace with the real length. */
 confidence?:'measured'|'geometry'|'typical';estimated?:boolean;
 /** Measured, or derived from real geometry (rack, site zones, map distance): firm enough to decide carrier (> 100 m copper = no link).
     Synthesized-plan and environment-typical estimates are not. */
 authoritative?:boolean;
 /** Length of the customer-premises part (what the named cable type must carry). Equals `meters` except on WAN cables,
     where the outside plant and drop are the provider's fibre, not the hand-off cord. */
 premisesM:number;
 env:Environment;notes:string[];
 /** WAN / access-network detail when this cable reaches the ISP. */
 wan?:{ospM:number;dropM:number;gpon:boolean;geometric:boolean;popSite?:string;
  /** Provider access medium (provider-owned): GPON / point-to-point fibre / DSL copper loop / HFC coax. */access:AccessKind;
  /** Our cable: the hand-off cord from our router/firewall to the provider's CPE / ONT / NTE (m). */handoffM:number};
};

/** Metres per world unit (sites, zones). */
export const WORLD_M=0.1;
export const ROUTE_FACTOR_BUILDING=1.3,ROUTE_FACTOR_OSP=1.5,FLOOR_HEIGHT_M=4;
export const RACK_PITCH_M=0.6,VERTICAL_DROP_M=1.2,ROW_PITCH_M=2.4;
/** Longest plausible in-wall run inside one house (m). */
export const HOME_MAX_RUN_M=40;
/** Map distance only counts as a cable length beyond this (deliberate over-length scenarios); below it, typical lengths. */
export const MAP_OVERLENGTH_M=90;
export const TIA_PERMANENT_LINK_M=90,TIA_CORDS_M=10,TIA_CHANNEL_M=100;
/** Default outside-plant route length when site geometry is absent (assumption, by environment). */
export const DEFAULT_OSP_M:Record<Environment,number>={home:1500,office:2500,campus:4000,datacenter:8000};

const r1=(n:number)=>Math.round(n*10)/10;
function h01(s:string){let h=2166136261;for(let i=0;i<s.length;i++){h^=s.charCodeAt(i);h=Math.imul(h,16777619);}return (h>>>0)/4294967296;}

/** Internet/WAN boundary (same rule as src/world/sites.ts isWanNode; local so this module stays dependency-light). */
export const isWanNode=(b:Board,d:Device)=>deviceRole(d,b)==='internet'||(d.kind==='router'&&/\b(wan|mpls|carrier|isp|pop)\b/i.test(d.name));
/** Board environment guess (mirrors src/world/sites.ts guessSiteKind). */
function guessKind(b:Board):SiteKind{
 const ds=b.devices,roles=ds.map(d=>deviceRole(d,b));
 if(roles.includes('fabric')||roles.filter(r=>r==='rsw').length>=2||roles.includes('gpu'))return 'datacenter';
 if(ds.some(d=>/wi-?fi router|home|archer|nighthawk|eero/i.test(d.name+' '+(d.modelKey??''))))return 'home';
 const sw=ds.filter(d=>d.kind==='switch').length,hosts=ds.filter(d=>['workstation','ap','phone'].includes(d.kind)).length,l3=ds.filter(d=>d.kind==='switch'&&d.net?.ipRouting).length;
 if(sw>=10||hosts>=80||l3>=3)return 'enterprise';
 if(sw>=3||hosts>=20||l3>=1)return 'commercial';
 if(sw<=1&&hosts<=6&&!ds.some(d=>d.kind==='server'&&d.rack))return ds.length<=10?'home':'small-business';
 return 'small-business';
}
export const ENDPOINT_ROLES=new Set<Role>(['pc','laptop','phone','camera','ap']);
const INFRA_KINDS=new Set(['switch','router','firewall','patch']);
/** An ONT / GPON terminal anywhere on the board (enables the GPON split-loss budget on the ISP link). */
export const isOnt=(d:Device)=>/\b(ont|onu|gpon|xgs-?pon|optical network terminal|fiber modem|fibre modem)\b/i.test(d.name+' '+(d.modelKey??''));
export const boardHasOnt=(b:Board)=>b.devices.some(isOnt);

const KIND_ENV:Record<SiteKind,Environment>={home:'home','small-business':'office',branch:'office',commercial:'office',enterprise:'campus',campus:'campus',datacenter:'datacenter',isp:'datacenter'};
const envCache=new WeakMap<Board['devices'],Environment>();
/** Environment of a device: its site kind, else the board's guessed kind. */
export function environmentOf(b:Board,d?:Device):Environment{
 const s=d?.site?b.sites?.find(x=>x.id===d.site):undefined;
 if(s&&s.kind!=='isp')return KIND_ENV[s.kind];
 let e=envCache.get(b.devices);if(e)return e;
 e=KIND_ENV[guessKind(b)];envCache.set(b.devices,e);return e;
}

export const explicitLength=(c:Cable):number|undefined=>{const v=(c as {lengthM?:unknown}).lengthM;return typeof v==='number'&&Number.isFinite(v)&&v>0?v:undefined;};

function siteOfDev(b:Board,d:Device):Site|undefined{
 const sid=d.site??(d.rack?b.racks.find(r=>r.id===d.rack)?.site:undefined);return sid?b.sites?.find(s=>s.id===sid):undefined;
}
function zoneOfDev(b:Board,d:Device,s:Site|undefined):SiteZone|undefined{
 if(!s?.zones)return;const zid=d.zone??(d.rack?b.racks.find(r=>r.id===d.rack)?.zone:undefined);return zid?s.zones.find(z=>z.id===zid):undefined;
}
const centre=(z:{x:number;y:number;w:number;h:number})=>[z.x+z.w/2,z.y+z.h/2] as const;
const building=(z:SiteZone)=>z.name.includes(' · ')?z.name.split(' · ')[0]:'';
/** The telecom room serving a zone: the IDF/MDF/closet on the same floor (and building), nearest first. */
function servingRoom(s:Site,z:SiteZone):SiteZone|undefined{
 const rooms=(s.zones??[]).filter(x=>(x.kind==='idf'||x.kind==='mdf'||x.kind==='closet')&&(x.floor===undefined||z.floor===undefined||x.floor===z.floor)&&building(x)===building(z));
 const [cx,cy]=centre(z);return rooms.sort((a,b)=>Math.hypot(centre(a)[0]-cx,centre(a)[1]-cy)-Math.hypot(centre(b)[0]-cx,centre(b)[1]-cy))[0];
}

function make(basis:LengthBasis,parts:LengthSegment[],env:Environment,notes:string[]=[],extra:Partial<CableLength>={}):CableLength{
 const breakdown=parts.filter(p=>p.m>0).map(p=>({part:p.part,m:r1(p.m)}));
 const meters=r1(breakdown.reduce((s,p)=>s+p.m,0));
 return {meters,basis,breakdown,premisesM:meters,env,notes,...(basis==='explicit'||basis==='rack'||basis==='zone'?{authoritative:true}:{}),...extra};
}

function rackIndex(b:Board,r:Rack){const rows=floorRows(b),ri=rows.findIndex(x=>x.row===rackRow(r));return {row:Math.max(0,ri),pos:Math.max(0,rows[ri]?.racks.findIndex(x=>x.id===r.id)??0)};}

/** Physical length of one cable, with basis, per-part breakdown and confidence. Pure; never throws. */
export function cableLength(b:Board,c:Cable):CableLength{
 /* a copper WAN hand-off is only its premises cord (the provider's plant is not this cable): never report map distance for Cat6 */
 const L0=cableLengthRaw(b,c),cu=c.media==='copper'&&(!c.type||c.type.startsWith('cat'));const L=cu&&L0.basis==='wan'?{...L0,meters:L0.premisesM}:L0;
 const confidence:CableLength['confidence']=L.basis==='explicit'||(L.basis==='wan'&&explicitLength(c)!==undefined)?'measured':L.synthetic?'typical':L.basis==='wan'?(L.wan?.geometric?'geometry':'typical'):L.basis==='map'?(L.authoritative?'geometry':'typical'):'geometry';
 return {...L,confidence,estimated:confidence!=='measured'};
}
/** Display text for a length everywhere in the UI: "≈" for estimates, plus a call to set the real length when it is only typical. */
export function lengthLabel(L:CableLength):{text:string;badge:string;tone:'measured'|'geometry'|'typical'}{
 const m=L.wan?L.wan.handoffM:L.premisesM,v=Math.round(m*10)/10,t=m>=1000?`${(m/1000).toFixed(2)} km`:`${v>=100?Math.round(v):v} m`;
 const c=L.confidence??'typical';
 return c==='measured'?{text:t,badge:'measured',tone:c}:c==='geometry'?{text:`≈ ${t}`,badge:`estimated from ${L.basis==='rack'?'rack positions':L.basis==='map'?'map distance':L.basis==='wan'?'site geometry':'floor plan'} — set the real length`,tone:c}:{text:`≈ ${t}`,badge:'estimated — set the real length',tone:c};
}
/** Stock lengths a technician can order, per cable family (m); the shortest that covers the run is suggested. */
export const STOCK_LENGTHS:Record<'patch'|'dac'|'aoc'|'fibre',number[]>={patch:[0.5,1,2,3,5,7,10,15,20,30],dac:[0.5,1,1.5,2,2.5,3,5],aoc:[1,3,5,7,10,15,20,30,50,100],fibre:[0.5,1,2,3,5,7,10,15,20,30,50]};
export function stockLengthFor(type:Cable['type'],m:number):number|undefined{
 const fam=!type||type.startsWith('cat')?'patch':/dac/.test(type)?'dac':/aoc/.test(type)?'aoc':'fibre';
 return STOCK_LENGTHS[fam].find(x=>x>=m);
}
function cableLengthRaw(b:Board,c:Cable):CableLength{
 const a=at(b,c.a.device),z=at(b,c.b.device);
 const env=environmentOf(b,a&&!isWanNode(b,a)?a:z);
 const ex=explicitLength(c);
 if(!a||!z)return make(ex?'explicit':'map',[{part:'patch cord',m:ex??2}],env,['Endpoint missing from the board.']);
 const wanEnd=isWanNode(b,a)?a:isWanNode(b,z)?z:undefined;
 if(ex!==undefined&&!wanEnd)return make('explicit',[{part:explicitPart(b,a,z),m:ex}],env,['Measured / user-entered length.']);
 if(wanEnd)return wanLength(b,c,wanEnd===a?z:a,wanEnd,env,ex);
 const ra=a.rack?b.racks.find(r=>r.id===a.rack):undefined,rz=z.rack?b.racks.find(r=>r.id===z.rack):undefined;
 const va=virtualLoc(b,a,env),vz=virtualLoc(b,z,env);
 // same rack
 if(ra&&ra===rz){const per=rackStandard(ra)==='orv3'?0.048:0.04445;return make('rack',[{part:'patch cord',m:Math.abs(a.unit-z.unit)*per+0.5}],env,[`Same rack ${ra.name}: ${Math.abs(a.unit-z.unit)} U apart + 0.5 m dressing.`]);}
 // devices in two different sites: inter-site backbone even when both are racked
 {const sa=siteOfDev(b,a),sz=siteOfDev(b,z);if(sa&&sz&&sa!==sz){const d=Math.hypot((sa.x+sa.w/2)-(sz.x+sz.w/2),(sa.y+sa.h/2)-(sz.y+sz.h/2))*WORLD_M*ROUTE_FACTOR_BUILDING;
  return make('site',[{part:'patch cord',m:4},{part:'riser/backbone',m:d},{part:'service loop',m:10}],env,[`Inter-site backbone ${sa.name} ↔ ${sz.name}: centre distance × ${ROUTE_FACTOR_BUILDING}.`]);}}
 // two racks in different telecom rooms of a synthesized plan (no sites): riser / campus backbone
 if(ra&&rz&&va&&vz&&(va.bldg!==vz.bldg||va.floor!==vz.floor))return virtualBackbone(va,vz,env,c);
 // two racks
 if(ra&&rz){
  const sa=siteOfDev(b,a),dc=readDc(sa);
  if(dc&&sa&&slotOfRack(dc,ra.id)&&slotOfRack(dc,rz.id)){
   const route=routeTrunk(dc,ra.id,rz.id);
   if(route){const pl=route.path.slice(1).reduce((s,q,i)=>s+Math.abs(q[0]-route.path[i][0])+Math.abs(q[1]-route.path[i][1]),0);
    const raw=route.lengthM/1.1,loops=6,vert=Math.max(0,raw-pl-loops);
    return make('rack',[{part:'tray route',m:pl+vert},{part:'service loop',m:loops},{part:'slack',m:route.lengthM-raw}],env,[`Routed on DC trays ${route.trays.join(', ')||'(row raceway)'} incl. vertical drops; +3 m service loop per end, +10 % slack.`]);}
  }
  const ia=rackIndex(b,ra),iz=rackIndex(b,rz),dpos=Math.abs(ia.pos-iz.pos),drow=Math.abs(ia.row-iz.row);
  const tray=RACK_PITCH_M*dpos+ROW_PITCH_M*drow+2*VERTICAL_DROP_M;
  const parts:LengthSegment[]=[{part:'tray route',m:tray},{part:'service loop',m:drow?1:0.5},{part:'slack',m:tray*0.05}];
  return make('rack',parts,env,[drow?`Across ${drow} row${drow>1?'s':''} via overhead trays (${ROW_PITCH_M} m row pitch), ${dpos} rack position${dpos===1?'':'s'} along, 2 × ${VERTICAL_DROP_M} m drops.`:`Same row, ${dpos} rack${dpos===1?'':'s'} apart over the top-of-rack tray (+${RACK_PITCH_M} m per rack, 2 × ${VERTICAL_DROP_M} m drops).`]);
 }
 // geometry from sites/zones
 const sa=siteOfDev(b,a),sz=siteOfDev(b,z);
 if(sa&&sz&&sa!==sz){
  const d=Math.hypot((sa.x+sa.w/2)-(sz.x+sz.w/2),(sa.y+sa.h/2)-(sz.y+sz.h/2))*WORLD_M*ROUTE_FACTOR_BUILDING;
  return make('site',[{part:'patch cord',m:4},{part:'riser/backbone',m:d},{part:'service loop',m:10}],env,[`Inter-site backbone ${sa.name} ↔ ${sz.name}: centre distance × ${ROUTE_FACTOR_BUILDING}.`]);
 }
 if(sa&&sa===sz){
  const za=zoneOfDev(b,a,sa),zz=zoneOfDev(b,z,sa);
  if(za||zz){
   const infraA=INFRA_KINDS.has(a.kind),infraZ=INFRA_KINDS.has(z.kind);
   const ep=infraA&&!infraZ?z:a,swZone=(ep===a?zz:za)??((ep===a?za:zz)?servingRoom(sa,(ep===a?za:zz)!):undefined);
   let epZone=ep===a?za:zz;const remap:string[]=[];
   // A desk outlet is fed from a telecom room in its own building: an endpoint zoned in another building than its switch
   // is measured as if its outlet sat in the equivalent room of the switch's building (horizontal cabling never crosses buildings).
   if(epZone&&swZone&&!(infraA&&infraZ)&&building(epZone)!==building(swZone)){
    const inB=(sa.zones??[]).filter(x=>building(x)===building(swZone)&&x.kind!=='idf'&&x.kind!=='mdf'&&x.kind!=='closet');
    const pick=inB.find(x=>x.kind===epZone!.kind&&x.floor===epZone!.floor)??inB.find(x=>x.kind===epZone!.kind&&x.floor===swZone.floor)??inB.filter(x=>x.kind==='office'||x.kind==='room').sort((p,q)=>Math.hypot(centre(p)[0]-centre(swZone)[0],centre(p)[1]-centre(swZone)[1])-Math.hypot(centre(q)[0]-centre(swZone)[0],centre(q)[1]-centre(swZone)[1]))[0];
    if(pick){remap.push(`${ep.name} is zoned in ${epZone.name} but patched to ${swZone.name}: measured from ${pick.name} (horizontal cabling stays inside one building).`);epZone=pick;}
   }
   if(epZone&&swZone){
    const [x1,y1]=centre(epZone),[x2,y2]=centre(swZone),flat=Math.hypot(x1-x2,y1-y2)*WORLD_M*ROUTE_FACTOR_BUILDING;
    const floors=Math.abs((epZone.floor??1)-(swZone.floor??1)),bldg=building(epZone)!==building(swZone);
    if(bldg&&c.media==='copper'&&c.type!=='stack-cable'){
     // Twisted pair is not run between buildings (ground-potential / lightning, TIA-568 backbone is fibre): the two ends
     // must really share a room, so the zone assignment is treated as stale and the run as an in-room patch.
     return make('zone',[{part:'patch cord',m:3}],env,[`Copper between ${building(epZone)} and ${building(swZone)} is not a real install (inter-building backbone is fibre): treated as co-located in ${swZone.name}. Move both devices into one zone, or use fibre.`]);
    }
    if(infraA&&infraZ||bldg){
     return make(bldg?'site':'zone',[{part:'patch cord',m:4},{part:'riser/backbone',m:flat+FLOOR_HEIGHT_M*floors},{part:'service loop',m:bldg?10:3}],env,[bldg?`Campus backbone ${building(epZone)} → ${building(swZone)}.`:`Backbone ${epZone.name} → ${swZone.name}${floors?`, ${floors} floor${floors>1?'s':''} × ${FLOOR_HEIGHT_M} m riser`:''}.`]);
    }
    let horiz=flat+FLOOR_HEIGHT_M*floors+3;// +3 m service loop at the telecom room counts inside the permanent link
    const notes=[...remap,`${epZone.name} → ${swZone.name}: centroid distance × ${ROUTE_FACTOR_BUILDING} route factor${floors?` + ${floors} × ${FLOOR_HEIGHT_M} m floor`:''}, incl. 3 m service loop.`];
    if(env==='home'&&horiz>HOME_MAX_RUN_M){notes.push(`Capped at ${HOME_MAX_RUN_M} m: no run inside one house is longer.`);horiz=HOME_MAX_RUN_M;}
    if(env!=='home'&&horiz>TIA_PERMANENT_LINK_M)notes.push(`Permanent link ${r1(horiz)} m exceeds TIA-568 ${TIA_PERMANENT_LINK_M} m: serve this room from a closer IDF.`);
    return make('zone',[{part:'patch cord',m:env==='home'?2:5},{part:'horizontal',m:horiz-3},{part:'service loop',m:3}],env,notes);
   }
  }
 }
 // No rack or floor geometry: a stable typical length per link type (never icon spacing on the map), labelled typical.
 const est=(va&&vz&&!sa&&!sz?virtualRun(b,c,a,z,va,vz,env):undefined)??typicalRun(b,c,a,z,env);
 // Legacy convention kept only for deliberate over-length runs: a device dragged > 90 m away on the map (40 px ≈ 1 m)
 // still means a long cable (scenario labs use it); normal icon spacing never changes the length.
 const far=a.site&&a.site===z.site?0:Math.round(Math.hypot(a.x-z.x,a.y-z.y)/40);
 if(far>MAP_OVERLENGTH_M&&far>est.meters){const out=make('map',[{part:'patch cord',m:2},{part:'horizontal',m:far-2}],env,[`Dragged ${far} m away on the map (> ${MAP_OVERLENGTH_M} m, 40 px ≈ 1 m): treated as a deliberate over-length run. Set the real length to override.`]);out.authoritative=true;return out;}
 return est;
}

// ───────────────────────────── synthesized floor plan (boards without sites)
/** Floor-plate size (m) and telecom-room position per environment — modelled on src/world/sites.ts templates
    (house 22 × 16 m with a utility closet; office floor 36 × 22 m with an IDF; campus building 45 × 30 m with an IDF per floor). */
export const VIRTUAL_PLAN:Record<Exclude<Environment,'datacenter'>,{w:number;d:number;room:[number,number];bldgPitch:number}>={
 home:{w:22,d:16,room:[19,3],bldgPitch:0},office:{w:36,d:22,room:[33,17],bldgPitch:0},campus:{w:45,d:30,room:[22,27],bldgPitch:35}};
type VLoc={bldg:number;floor:number;room:'mdf'|'idf'|'desk';sw?:Device};
const vCache=new WeakMap<Board['cables'],Map<string,VLoc|undefined>>();
/** Building / floor of a device from its rack name ("MDF · core", "IDF-2 · access", "DIST-3 · bldg 3", "IDF-3A") or,
    for an unracked endpoint, from the switch it is cabled to. Undefined in data centers or when the board has sites. */
function virtualLoc(b:Board,d:Device,env:Environment):VLoc|undefined{
 if(env==='datacenter'||d.site||(b.sites?.length??0)>0)return;
 let m=vCache.get(b.cables);if(!m){m=new Map();vCache.set(b.cables,m);}
 if(m.has(d.id))return m.get(d.id);
 const fromRack=(r:Rack):VLoc=>{const n0=r.name;
  const pl=n0.match(/^B(\d+)-(?:IDF-(\d+)|MDF)\b/i);if(pl)return {bldg:Number(pl[1]),floor:pl[2]?Number(pl[2]):1,room:pl[2]?'idf':'mdf'};
  const pf=n0.match(/^IDF-(\d+)$/i);if(pf)return {bldg:1,floor:Number(pf[1]),room:'idf'};
  const n=n0,lettered=n.match(/IDF-(\d+)([A-Z])\b/i),plain=n.match(/IDF-(\d+)/i),bl=n.match(/bldg\s*(\d+)|DIST-(\d+)/i);
  if(lettered)return {bldg:Number(lettered[1]),floor:1+lettered[2].toUpperCase().charCodeAt(0)-65,room:'idf'};
  if(plain)return {bldg:1,floor:1+Number(plain[1]),room:'idf'};// MDF on floor 1, IDF-n serves floor n+1
  if(bl)return {bldg:Number(bl[1]??bl[2]),floor:1,room:'idf'};
  return {bldg:1,floor:1,room:'mdf'};};
 let v:VLoc|undefined;
 const r=d.rack?b.racks.find(x=>x.id===d.rack):undefined;
 if(r)v=fromRack(r);
 else if(INFRA_KINDS.has(d.kind)||d.kind==='server')v={bldg:1,floor:1,room:'mdf'};
 else{const c=b.cables.find(x=>x.a.device===d.id||x.b.device===d.id);const o=c?at(b,c.a.device===d.id?c.b.device:c.a.device):undefined;
  const ov=o&&o.rack?fromRack(b.racks.find(x=>x.id===o.rack)!):o&&INFRA_KINDS.has(o.kind)?{bldg:1,floor:1,room:'mdf' as const}:undefined;
  v=ov?{bldg:ov.bldg,floor:ov.floor,room:'desk',sw:o}:undefined;}
 m.set(d.id,v);return v;
}
function virtualRun(b:Board,c:Cable,a:Device,z:Device,va:VLoc,vz:VLoc,env:Environment):CableLength|undefined{
 if(env==='datacenter')return;
 const ep=va.room==='desk'?va:vz.room==='desk'?vz:undefined;if(!ep)return;
 const dev=ep===va?a:z,P=VIRTUAL_PLAN[env],f1=h01(dev.id+'x'),f2=h01(dev.id+'y');
 const role=deviceRole(dev,b),x=P.w*(0.05+0.9*f1),y=P.d*(0.05+0.9*f2);
 const flat=Math.hypot(x-P.room[0],y-P.room[1])*ROUTE_FACTOR_BUILDING+(role==='ap'||role==='camera'?3:0);// ceiling drop
 const horiz=Math.max(env==='home'?4:6,Math.min(TIA_PERMANENT_LINK_M-3,flat));
 const notes=[`Synthesized ${env==='home'?'house':'floor'} plan (the board has no sites): ${role} at (${r1(x)}, ${r1(y)}) m → ${env==='home'?'utility closet':'IDF'} × ${ROUTE_FACTOR_BUILDING} route factor${role==='ap'||role==='camera'?' + 3 m ceiling drop':''}. Place the site on the world map for real geometry.`];
 const out=make('zone',env==='home'?[{part:'patch cord',m:2},{part:'horizontal',m:horiz}]:[{part:'patch cord',m:5},{part:'horizontal',m:horiz},{part:'service loop',m:3}],env,notes);
 out.synthetic=true;out.authoritative=false;void c;return out;
}
function virtualBackbone(va:VLoc,vz:VLoc,env:Environment,c:Cable):CableLength{
 const P=env==='datacenter'?VIRTUAL_PLAN.campus:VIRTUAL_PLAN[env],floors=Math.abs(va.floor-vz.floor)+(va.bldg!==vz.bldg?Math.max(va.floor,vz.floor)-1:0),bl=va.bldg===vz.bldg?0:1;// buildings arranged around a courtyard, each one pitch from the core building
 const toRiser=12+h01(c.id)*6,campus=bl*(P.bldgPitch||35)*ROUTE_FACTOR_BUILDING;
 const out=make(bl?'site':'zone',[{part:'patch cord',m:4},{part:'riser/backbone',m:toRiser+FLOOR_HEIGHT_M*floors+campus},{part:'service loop',m:bl?10:6}],env,
  [bl?`Synthesized campus: building ${va.bldg} ↔ ${vz.bldg} (${P.bldgPitch||35} m apart around a courtyard × ${ROUTE_FACTOR_BUILDING}) + risers.`:`Synthesized building: ${floors} floor${floors===1?'':'s'} × ${FLOOR_HEIGHT_M} m riser + ${r1(toRiser)} m to the riser.`]);
 out.synthetic=true;out.authoritative=false;return out;
}

function explicitPart(b:Board,a:Device,z:Device):LengthPart{
 if(a.rack&&a.rack===z.rack)return 'patch cord';
 if(a.rack&&z.rack)return 'tray route';
 const ea=ENDPOINT_ROLES.has(deviceRole(a,b)),ez=ENDPOINT_ROLES.has(deviceRole(z,b));
 return ea||ez?'horizontal':'patch cord';
}

/** No floor plan: environment-typical runs, deterministic per cable so the same lab always shows the same lengths. */
function typicalRun(b:Board,c:Cable,a:Device,z:Device,env:Environment):CableLength{
 const ra=deviceRole(a,b),rz=deviceRole(z,b),f=h01(c.id);
 const ep=ENDPOINT_ROLES.has(ra)?a:ENDPOINT_ROLES.has(rz)?z:undefined,role=ep?deviceRole(ep,b):undefined;
 const note='No floor plan for this run: typical length for the environment (place both devices in site zones for a geometric estimate, or set a measured length).';
 if(env==='datacenter'){
  if(a.kind==='server'||z.kind==='server'||a.kind==='switch'&&z.kind==='switch')return make('map',[{part:'patch cord',m:2+Math.round(f*6)/2}],env,['Unracked in a data hall: in-row patch assumed.',note]);
 }
 if(ep){
  if(env==='home'){
   const h=role==='ap'?10+f*12:6+f*19;
   return make('map',[{part:'patch cord',m:2},{part:'horizontal',m:h}],env,[`Home: in-wall run from the utility closet to the ${role==='ap'?'ceiling AP':'room'} outlet + 1 m cord each end.`,note]);
  }
  // office / campus horizontal: TIA-568 permanent link + cords
  const h=role==='ap'?25+f*45:role==='camera'?30+f*55:18+f*62;
  return make('map',[{part:'patch cord',m:5},{part:'horizontal',m:h},{part:'service loop',m:3}],env,['TIA-568 horizontal: permanent link (incl. 3 m service loop at the IDF) + 3 m work-area cord + 2 m equipment cord.',note]);
 }
 // infrastructure without racks or sites: fixed typical lengths per link type (the 2D map is a diagram, not a floor plan)
 const edge=(d:Device)=>d.kind==='router'||d.kind==='firewall';
 if(env==='home')return make('map',[{part:'patch cord',m:1.5}],env,['Home: router and switch sit together in the utility closet (typical 1.5 m cord).',note]);
 if(env==='datacenter'||a.kind==='server'||z.kind==='server')return make('map',[{part:'patch cord',m:3}],env,['Same equipment room: typical 3 m patch.',note]);
 if(edge(a)||edge(z))return make('map',[{part:'patch cord',m:3}],env,['Router / firewall beside its switch in the MDF: typical 3 m patch.',note]);
 return make('map',[{part:'patch cord',m:4},{part:'riser/backbone',m:23},{part:'service loop',m:3}],env,['Switch to switch with no rack or site: typical 30 m inter-closet backbone.',note]);
}

/** Cable to the ISP / WAN node: hand-off cord at the demarc + building entrance / drop + provider outside plant. */
function wanLength(b:Board,c:Cable,cpe:Device,wan:Device,env:Environment,ex?:number):CableLength{
 const gpon=boardHasOnt(b);
 const txt=(d:Device)=>d.name+' '+(d.modelKey??'');
 const access:AccessKind=[cpe,wan].some(d=>/\b(v?dsl|adsl2?\+?|g\.fast)\b/i.test(txt(d)))?'dsl':[cpe,wan].some(d=>/docsis|cable modem|coax|hfc/i.test(txt(d)))?'coax':gpon?'gpon':'fibre';
 const s=siteOfDev(b,cpe),pop=siteOfDev(b,wan)??b.sites?.find(x=>x.kind==='isp');
 let osp:number,geometric=false;const notes:string[]=[];
 if(ex!==undefined){osp=Math.max(0,ex-2-(env==='home'?30:40)-20);notes.push('Measured / user-entered end-to-end length (POP → CPE); split into hand-off, drop and outside plant.');}
 else if(s&&pop&&s!==pop){geometric=true;osp=Math.hypot((s.x+s.w/2)-(pop.x+pop.w/2),(s.y+s.h/2)-(pop.y+pop.h/2))*WORLD_M*ROUTE_FACTOR_OSP;notes.push(`Outside plant ${pop.name} → ${s.name}: straight-line ${r1(osp/ROUTE_FACTOR_OSP)} m × ${ROUTE_FACTOR_OSP} route factor (ducts follow streets).`);}
 else{osp=DEFAULT_OSP_M[env];notes.push(`Assumed ${(osp/1000).toFixed(1)} km provider fibre route to the ISP POP (no site geometry — place the site and the ISP POP on the world map for a computed distance).`);}
 const drop=env==='home'?30:40,handoff=2,loop=20;
 notes.push(env==='home'?`${gpon?'ONT':'Provider NTE'} hand-off: 2 m cord to the router; 30 m aerial/buried drop from the street terminal.`:'Demarc: 2 m hand-off cord in the MDF; 40 m building-entrance conduit to the property line.');
 if(access==='gpon')notes.push('GPON passive optical network: 1:32 splitter in the street cabinet (see the access budget).');
 else if(access==='dsl')notes.push('DSL: the provider loop is twisted-pair telephone copper from the street cabinet / exchange; rate falls with loop length.');
 else if(access==='coax')notes.push('Cable broadband: amplified HFC coax plant (DOCSIS); rate is set by the provider tier and node sharing, not by distance.');
 notes.push(`Only the ${handoff} m hand-off cord is our cable; the ${access==='gpon'||access==='fibre'?'fibre':access==='dsl'?'copper loop':'coax'} beyond the demarc is provider-owned.`);
 const parts:LengthSegment[]=[{part:'patch cord',m:handoff},{part:'drop',m:drop},{part:'outside plant',m:osp},{part:'service loop',m:loop}];
 const out=make('wan',parts,env,notes,{wan:{ospM:r1(osp),dropM:drop,gpon:access==='gpon',geometric,access,handoffM:handoff,...(pop?{popSite:pop.name}:{})}});
 out.premisesM=handoff;
 return out;
}

/** Board with one cable's measured length set (undefined clears it back to the estimate). */
export function setCableLength(b:Board,cableId:string,m:number|undefined):Board{
 return {...b,cables:b.cables.map(c=>{if(c.id!==cableId)return c;const {lengthM:_drop,...rest}=c as Cable&{lengthM?:number};void _drop;return m===undefined?rest as Cable:{...rest,lengthM:Math.round(Math.min(200000,Math.max(0.1,m))*10)/10} as Cable;})};
}

/** Twisted-pair channel check for carrier: a copper Ethernet cable whose measured length, or same-site geometry estimate,
    exceeds the 100 m channel has no link. Cross-site / WAN / map-distance / synthesized estimates never decide carrier. */
export function copperChannelProblem(b:Board,c:Cable):string{
 if(c.media!=='copper'||c.type==='stack-cable')return '';
 const ex=explicitLength(c);let m=ex;
 if(m===undefined){
  // Estimates decide carrier only inside one real site (zone / rack geometry); map-distance and synthesized lengths stay advisory.
  const a=at(b,c.a.device),z=at(b,c.b.device),sa=a&&siteOfDev(b,a),sz=z&&siteOfDev(b,z);if(!sa||sa!==sz)return '';
  const L=cableLength(b,c);if(!L.authoritative)return '';m=L.premisesM;}
 return m>TIA_CHANNEL_M?`Copper run of ${Math.round(m*10)/10} m exceeds the ${TIA_CHANNEL_M} m Ethernet channel limit (no link): use fibre or a closer switch.`:'';
}
