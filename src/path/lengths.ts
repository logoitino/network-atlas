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
import {guessSiteKind,isWanNode} from '../world/sites.ts';

export type LengthPart='patch cord'|'horizontal'|'riser/backbone'|'tray route'|'slack'|'service loop'|'outside plant'|'drop';
export type LengthBasis='explicit'|'rack'|'zone'|'site'|'map'|'wan';
export type Environment='home'|'office'|'campus'|'datacenter';
export type LengthSegment={part:LengthPart;m:number};
export type CableLength={
 meters:number;basis:LengthBasis;breakdown:LengthSegment[];
 /** Length of the customer-premises part (what the named cable type must carry). Equals `meters` except on WAN cables,
     where the outside plant and drop are the provider's fibre, not the hand-off cord. */
 premisesM:number;
 env:Environment;notes:string[];
 /** WAN / access-network detail when this cable reaches the ISP. */
 wan?:{ospM:number;dropM:number;gpon:boolean;geometric:boolean;popSite?:string};
};

/** Metres per world unit (sites, zones). */
export const WORLD_M=0.1;
export const ROUTE_FACTOR_BUILDING=1.3,ROUTE_FACTOR_OSP=1.5,FLOOR_HEIGHT_M=4;
export const RACK_PITCH_M=0.6,VERTICAL_DROP_M=1.2,ROW_PITCH_M=2.4;
export const TIA_PERMANENT_LINK_M=90,TIA_CORDS_M=10,TIA_CHANNEL_M=100;
/** Default outside-plant route length when site geometry is absent (assumption, by environment). */
export const DEFAULT_OSP_M:Record<Environment,number>={home:1500,office:2500,campus:4000,datacenter:8000};

const r1=(n:number)=>Math.round(n*10)/10;
function h01(s:string){let h=2166136261;for(let i=0;i<s.length;i++){h^=s.charCodeAt(i);h=Math.imul(h,16777619);}return (h>>>0)/4294967296;}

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
 e=KIND_ENV[guessSiteKind(b,b.devices.map(x=>x.id))];envCache.set(b.devices,e);return e;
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
 return {meters,basis,breakdown,premisesM:meters,env,notes,...extra};
}

function rackIndex(b:Board,r:Rack){const rows=floorRows(b),ri=rows.findIndex(x=>x.row===rackRow(r));return {row:Math.max(0,ri),pos:Math.max(0,rows[ri]?.racks.findIndex(x=>x.id===r.id)??0)};}

/** Physical length of one cable, with basis and per-part breakdown. Pure; never throws. */
export function cableLength(b:Board,c:Cable):CableLength{
 const a=at(b,c.a.device),z=at(b,c.b.device);
 const env=environmentOf(b,a&&!isWanNode(b,a)?a:z);
 const ex=explicitLength(c);
 if(!a||!z)return make(ex?'explicit':'map',[{part:'patch cord',m:ex??2}],env,['Endpoint missing from the board.']);
 const wanEnd=isWanNode(b,a)?a:isWanNode(b,z)?z:undefined;
 if(ex!==undefined&&!wanEnd)return make('explicit',[{part:explicitPart(b,a,z),m:ex}],env,['Measured / user-entered length.']);
 if(wanEnd)return wanLength(b,c,wanEnd===a?z:a,wanEnd,env,ex);
 const ra=a.rack?b.racks.find(r=>r.id===a.rack):undefined,rz=z.rack?b.racks.find(r=>r.id===z.rack):undefined;
 // same rack
 if(ra&&ra===rz){const per=rackStandard(ra)==='orv3'?0.048:0.04445;return make('rack',[{part:'patch cord',m:Math.abs(a.unit-z.unit)*per+0.5}],env,[`Same rack ${ra.name}: ${Math.abs(a.unit-z.unit)} U apart + 0.5 m dressing.`]);}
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
   const ep=infraA&&!infraZ?z:a,epZone=ep===a?za:zz,swZone=(ep===a?zz:za)??(epZone?servingRoom(sa,epZone):undefined);
   if(epZone&&swZone){
    const [x1,y1]=centre(epZone),[x2,y2]=centre(swZone),flat=Math.hypot(x1-x2,y1-y2)*WORLD_M*ROUTE_FACTOR_BUILDING;
    const floors=Math.abs((epZone.floor??1)-(swZone.floor??1)),bldg=building(epZone)!==building(swZone);
    if(infraA&&infraZ||bldg){
     return make(bldg?'site':'zone',[{part:'patch cord',m:4},{part:'riser/backbone',m:flat+FLOOR_HEIGHT_M*floors},{part:'service loop',m:bldg?10:3}],env,[bldg?`Campus backbone ${building(epZone)} → ${building(swZone)}.`:`Backbone ${epZone.name} → ${swZone.name}${floors?`, ${floors} floor${floors>1?'s':''} × ${FLOOR_HEIGHT_M} m riser`:''}.`]);
    }
    const horiz=flat+FLOOR_HEIGHT_M*floors+3;// +3 m service loop at the telecom room counts inside the permanent link
    const notes=[`${epZone.name} → ${swZone.name}: centroid distance × ${ROUTE_FACTOR_BUILDING} route factor${floors?` + ${floors} × ${FLOOR_HEIGHT_M} m floor`:''}, incl. 3 m service loop.`];
    if(env!=='home'&&horiz>TIA_PERMANENT_LINK_M)notes.push(`Permanent link ${r1(horiz)} m exceeds TIA-568 ${TIA_PERMANENT_LINK_M} m: serve this room from a closer IDF.`);
    return make('zone',[{part:'patch cord',m:env==='home'?2:5},{part:'horizontal',m:horiz-3},{part:'service loop',m:3}],env,notes);
   }
  }
 }
 return typicalRun(b,c,a,z,env);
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
 // infrastructure without racks
 if(env==='home')return make('map',[{part:'patch cord',m:1+Math.round(f*2)/2}],env,['Home: router and switch sit together in the utility closet.']);
 if(a.kind==='server'||z.kind==='server')return make('map',[{part:'patch cord',m:3},{part:'horizontal',m:5+f*15}],env,['Unracked server: equipment-room run assumed.',note]);
 return make('map',[{part:'patch cord',m:4},{part:'riser/backbone',m:10+f*40},{part:'service loop',m:3}],env,['Unracked infrastructure link: inter-closet backbone assumed.',note]);
}

/** Cable to the ISP / WAN node: hand-off cord at the demarc + building entrance / drop + provider outside plant. */
function wanLength(b:Board,c:Cable,cpe:Device,wan:Device,env:Environment,ex?:number):CableLength{
 const gpon=boardHasOnt(b);
 const s=siteOfDev(b,cpe),pop=siteOfDev(b,wan)??b.sites?.find(x=>x.kind==='isp');
 let osp:number,geometric=false;const notes:string[]=[];
 if(ex!==undefined){osp=Math.max(0,ex-2-(env==='home'?30:40)-20);notes.push('Measured / user-entered end-to-end length (POP → CPE); split into hand-off, drop and outside plant.');}
 else if(s&&pop&&s!==pop){geometric=true;osp=Math.hypot((s.x+s.w/2)-(pop.x+pop.w/2),(s.y+s.h/2)-(pop.y+pop.h/2))*WORLD_M*ROUTE_FACTOR_OSP;notes.push(`Outside plant ${pop.name} → ${s.name}: straight-line ${r1(osp/ROUTE_FACTOR_OSP)} m × ${ROUTE_FACTOR_OSP} route factor (ducts follow streets).`);}
 else{osp=DEFAULT_OSP_M[env];notes.push(`Assumed ${(osp/1000).toFixed(1)} km provider fibre route to the ISP POP (no site geometry — place the site and the ISP POP on the world map for a computed distance).`);}
 const drop=env==='home'?30:40,handoff=2,loop=20;
 notes.push(env==='home'?`${gpon?'ONT':'Provider NTE'} hand-off: 2 m cord to the router; 30 m aerial/buried drop from the street terminal.`:'Demarc: 2 m hand-off cord in the MDF; 40 m building-entrance conduit to the property line.');
 if(gpon)notes.push('GPON passive optical network: 1:32 splitter in the street cabinet (see the access budget).');
 const parts:LengthSegment[]=[{part:'patch cord',m:handoff},{part:'drop',m:drop},{part:'outside plant',m:osp},{part:'service loop',m:loop}];
 const out=make('wan',parts,env,notes,{wan:{ospM:r1(osp),dropM:drop,gpon,geometric,...(pop?{popSite:pop.name}:{})}});
 out.premisesM=handoff;
 return out;
}

/** Board with one cable's measured length set (undefined clears it back to the estimate). */
export function setCableLength(b:Board,cableId:string,m:number|undefined):Board{
 return {...b,cables:b.cables.map(c=>{if(c.id!==cableId)return c;const {lengthM:_drop,...rest}=c as Cable&{lengthM?:number};void _drop;return m===undefined?rest as Cable:{...rest,lengthM:Math.round(Math.min(200000,Math.max(0.1,m))*10)/10} as Cable;})};
}
