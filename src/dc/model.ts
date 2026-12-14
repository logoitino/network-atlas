/* Data-center construction model stored in Site.dc (a site of kind 'datacenter'), plus pure helpers:
   site generation, rows/cages, trunk routing, the fibre plan derived from the board's cables, the engineering
   calculator and the design-issue checker. Coordinates are metres relative to the site origin (x east, y south).
   Teaching values — see catalog.ts for sources and `approx` flags. */
import {PDU_MODELS,isPdu,pduFeed} from '../service.ts';
import {SPECS} from '../specs/data.ts';
import {withBoardCache,cableReachM} from '../hardware.ts';
import {QSFP_OPTICS,QSFP_OPTIC_KEYS,opticReachOn} from '../optics.ts';
import {MAX_RACKS,deviceUnits,rackStandard,type Board,type Cable,type CableType,type Device,type Rack,type Site,type SiteZone} from '../board.ts';
import {CABLE_TYPES,portOptic} from '../cabling.ts';
import {physicalPortForSlot} from '../physicalPorts.ts';
import {rackPower,rackThermal} from '../power.ts';
import {TILE_AIRFLOW,type PerfOpenPct,RACK_U_MAX,LIQUID_MODEL_RE,TIERS,CDUS,ASHRAE,CABINETS,CASSETTES,CFM_PER_KW,COOLING_TYPES,COOLING_UNITS,ECONOMISERS,FIBRES,GENERATORS,KW_PER_TON,LOSS_DEFAULTS,OPTICS,RACK_PDUS,TILE_MM,TOPOLOGIES,TRAY_FILL_MAX_PCT,TRUNKS,UPS_UNITS,CHILLERS,DISTRIBUTION,
 connectorFitsOptic,coolingLadder,opticFibreProblem,opticForSim,opticReach,type CabinetModel,type Connector,type CoolingType,type EconomiserKind,type FibreType,type OpticSpec,type Topology,type TrayKind} from './catalog.ts';

export type Pt=[number,number];
export type Rect={x:number;y:number;w:number;d:number};
export type Orientation='front-cold'|'front-hot';
export type RackCooling='air'|'rdhx'|'dlc'|'immersion';
export type DcRackSlot={id:string;/** Board rack id, or null for a planned (not yet built) position. */rackId:string|null;cabinet:string;/** Index in the row (0 = west end). */position:number;
 orientation:Orientation;powerFeedA:string;powerFeedB:string|null;kWDesign:number;rackPdu?:string;cooling?:RackCooling;blanking?:boolean;label?:string;/** Liquid-cooled racks: serving CDU and options. */liquid?:{cdu?:string;rdhx?:boolean};/** Rack PDUs per feed side (default: enough for the design kW on one side). */pdus?:number};
/** A row runs west→east from (x,y); `facing` is the direction its fronts (cold side) face. */
export type DcRow={id:string;name:string;x:number;y:number;facing:'north'|'south';racks:DcRackSlot[];/** Row purpose; 'network' rows hold spines/MDA/HDA. */role?:'compute'|'network'|'ai'|'storage'};
export type DcCage={id:string;name:string;tenant:string;rect:Rect;doorSide?:'north'|'south'|'east'|'west'};
export type DcCrah={id:string;model:string;kW:number;x:number;y:number;rot?:number};
export type DcTray={id:string;kind:TrayKind;path:Pt[];widthMm:number;/** Baseline fill (pre-existing cable), %. */fillPct:number;heightM?:number};
export type DcPdu={id:string;model:string;side:'A'|'B';x:number;y:number;kind:'pdu'|'rpp'};
export type DcBusway={id:string;model:string;side:'A'|'B';path:Pt[];tapOffs:number};
export type DcHall={id:string;name:string;x:number;y:number;w:number;d:number;ceilingM:number;raisedFloorMm?:number;containment:'none'|'hot'|'cold';coolingType:CoolingType;
 /** Raised floor only: airflow tiles in each cold aisle, per cabinet (default 1 × 56 % grate). */perfTiles?:{openPct:PerfOpenPct;perRack:number};
 rows:DcRow[];cages?:DcCage[];crah:DcCrah[];cdus?:DcCdu[];trays:DcTray[];pdus:DcPdu[];busways:DcBusway[];supplyC?:number};
export type DcCdu={id:string;model:string;kind:'in-row'|'in-rack'|'facility';kW:number;x:number;y:number;row?:string};
export type DcEntrance={id:string;name:string;x:number;y:number;carriers:string[];conduits:number};
export type DcFacility={tier?:'I'|'II'|'III'|'IV';grounding:{tmgb?:{x:number;y:number};tgbs:{hallId:string;x:number;y:number}[];rackBonding:boolean};
 fire:{system:import('./catalog.ts').FireSystem;vesda:boolean;zones:number};security:{mantrap:boolean;cageAccess:'badge'|'badge+pin'|'badge+biometric';zones:string[];cctv:boolean};
 seismic:{zone:typeof import('./catalog.ts').SEISMIC_ZONES[number];bracing:boolean};lighting:{lux:number;occupancySensors:boolean};bms:boolean;epms:boolean;entrances:DcEntrance[];leakDetection:boolean;floorRatingKgM2?:number;
 /** v38 expert design inputs (all optional; old saves keep their defaults). */
 /** Raised-floor panel concentrated (point) load rating, kg per caster/foot (CISCA; typ. 454 kg = 1 000 lbf). */tileRatingKg?:number;
 /** Emergency power off (NFPA 70 Art. 645 / NFPA 75): installed, what it de-energises, guarded (cover / two-step) against accidental press. */epo?:{installed:boolean;covers?:'hall'|'room';guarded?:boolean};
 /** Cabinets anchored to the slab / seismic frames (per site). */anchors?:boolean;
 /** Room humidity control (ASHRAE TC9.9): relative humidity target %. */humidity?:{rhPct:number};
 /** Generator start-and-transfer time (s) — UPS runtime must exceed it with margin. */generatorStartS?:number;
 /** Utility medium-voltage feeds from separate substations (Tier III/IV prefer 2). */utilityFeeds?:1|2;
 /** Site-selection risk review (expert checklist). */risks?:Partial<Record<SiteRisk,'clear'|'mitigated'|'exposed'>>;
 /** Planned IT growth over five years (%), reserving space/power. */growthPct?:number;
 /** Commissioning level-1 factory witness tests signed off (UPS, generator, switchgear). */factoryWitness?:boolean};
export type SiteRisk='flood'|'seismic'|'utility'|'fibre'|'flightpath'|'rail'|'hazmat';
export type CrossConnect={id:string;carrier:string;/** Letter of authorisation reference */loa:string;demarc:string;/** MMR panel port */port:string;status:'ordered'|'installed'|'tested'|'live'};
export type DcCarrier={name:string;demarc:string;crossConnects:number;/** v38 cross-connect records (crossConnects stays the count for old saves) */xc?:CrossConnect[]};
export type DcTrunk={id:string;from:string;to:string;type:string;fibreCount:number;fibre:FibreType;lengthM:number;trays?:string[];cassette?:string;manual?:boolean};
export type DcPanel={id:string;rackId:string;enclosure:string;cassettes:string[]};
export type DcModel={/** Operator setpoints / alarm thresholds for facility units (see setpoints.ts). */setpoints?:import('./setpoints.ts').SetpointMap;version:1;halls:DcHall[];mmr:{rect:Rect;carriers:DcCarrier[]};
 electrical:{utility:string;transformers:number;generator:{model:string;count:number};ups:{model:string;count:number;/** Modular UPS: power modules installed per frame (capacity = modules × module kVA). */modules?:number};switchgear:string;topology:Topology};
 mechanical:{chiller:{model:string;count:number};towers:number;economiser:EconomiserKind};
 structuredCabling:{trunks:DcTrunk[];panels:DcPanel[];polarity:'A'|'B'|'C';/** Network placement for server access switches. */layout?:'TOR'|'EOR'|'MOR';/** Cross-connect (separate patch field at the MDA/HDA) vs inter-connect. */crossConnect?:boolean;oob?:boolean};
 facility?:DcFacility;
 /** Commissioning (bring-up) test results, keyed by test id; `fp` = design fingerprint the test ran against. */bringup?:{tests:Record<string,{pass:boolean;at:number;fp:string;details:string[]}>}};

const r1=(n:number)=>Math.round(n*10)/10,r2=(n:number)=>Math.round(n*100)/100;
const ROW_LETTERS='ABCDEFGHIJKLMNOPQRSTUVWXYZ';
export const COLD_AISLE_M=1.2,HOT_AISLE_M=1.2,END_AISLE_M=2.4,WALL_M=1.8,TRAY_HEIGHT_M=2.75;
const uid=(p:string)=>`${p}-${Math.random().toString(36).slice(2,8)}`;
const slug=(s:string)=>s.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,20)||'dc';

// ───────────────────────────── storage
export function readDc(site:Site|undefined):DcModel|undefined{
 const v=site?.dc as Partial<DcModel>|undefined;
 if(!v||v.version!==1||!Array.isArray(v.halls)||!v.electrical||!v.mechanical||!v.structuredCabling||!v.mmr)return;
 // layouts saved before v33 had a full-depth spine across open floor: re-run the (idempotent) pathway layout once
 if(!trayLaid.has(v)){trayLaid.add(v);for(const h of v.halls)if(Array.isArray(h.rows)&&Array.isArray(h.trays))layoutTrays(h);if(v.facility)sanitizeFacility(v.facility);for(const c of v.mmr.carriers??[])if(c.xc&&!Array.isArray(c.xc))delete c.xc;}
 return v as DcModel;
}
/** Drop malformed v38 facility fields from a loaded layout (the board parser keeps `dc` as opaque JSON). */
function sanitizeFacility(f:DcFacility){const o=f as Record<string,unknown>,num=(k:string,lo:number,hi:number)=>{if(o[k]!==undefined&&!(typeof o[k]==='number'&&o[k]>=lo&&o[k]<=hi))delete o[k];};
 num('tileRatingKg',50,5000);num('generatorStartS',1,600);num('growthPct',0,1000);num('floorRatingKgM2',100,50000);
 if(o.utilityFeeds!==undefined&&o.utilityFeeds!==1&&o.utilityFeeds!==2)delete o.utilityFeeds;
 for(const k of ['anchors','factoryWitness'])if(o[k]!==undefined&&typeof o[k]!=='boolean')delete o[k];
 const e=o.epo as Record<string,unknown>|undefined;if(e!==undefined&&!(e&&typeof e==='object'&&typeof e.installed==='boolean'&&(e.covers===undefined||e.covers==='hall'||e.covers==='room')&&(e.guarded===undefined||typeof e.guarded==='boolean')))delete o.epo;
 const h=o.humidity as Record<string,unknown>|undefined;if(h!==undefined&&!(h&&typeof h==='object'&&typeof h.rhPct==='number'&&h.rhPct>=5&&h.rhPct<=95))delete o.humidity;
 const r=o.risks as Record<string,unknown>|undefined;if(r!==undefined){if(!r||typeof r!=='object')delete o.risks;else for(const [k,v] of Object.entries(r))if(!['clear','mitigated','exposed'].includes(String(v)))delete r[k];}}
const trayLaid=new WeakSet<object>();
export const writeDc=(site:Site,model:DcModel):Site=>({...site,dc:model as unknown as Record<string,unknown>});
export const dcSite=(board:Board,siteId:string)=>board.sites?.find(s=>s.id===siteId);
export function withDc(board:Board,siteId:string,fn:(m:DcModel,site:Site)=>DcModel|void):Board{
 const site=dcSite(board,siteId),m=readDc(site);if(!site||!m)return board;
 const next=structuredClone(m),out=fn(next,site)??next;
 return {...board,sites:(board.sites??[]).map(s=>s.id===siteId?writeDc(s,out):s)};
}

// ───────────────────────────── geometry
/** Rack PDUs per side: each side must carry the whole rack on failover. */
export const pdusPerSide=(slot:Pick<DcRackSlot,'pdus'|'kWDesign'|'rackPdu'>)=>slot.pdus??Math.max(1,Math.ceil(slot.kWDesign/(RACK_PDUS[slot.rackPdu??'apc-ap8941']??RACK_PDUS['apc-ap8941']).kW-1e-9));
/** Effective rack cooling: a rack holding a liquid AI system (by device model key) is direct-to-chip. */
export const slotCooling=(slot:Pick<DcRackSlot,'cooling'>,devs:readonly Pick<Device,'modelKey'|'reference'>[]):RackCooling=>{const c=slot.cooling??'air';return c==='air'&&devs.some(d=>LIQUID_MODEL_RE.test(`${d.modelKey??''} ${d.reference??''}`))?'dlc':c;};
/** Plan footprint of a cooling unit (rot 90/270 = on a west/east wall, footprint turned). */
export function crahRect(u:Pick<DcCrah,'model'|'x'|'y'|'rot'>):Rect{const s=COOLING_UNITS[u.model],w=(s?.widthMm??2550)/1000,d=(s?.depthMm??900)/1000,side=u.rot===90||u.rot===270;return {x:u.x,y:u.y,w:side?d:w,d:side?w:d};}
/** Human label for an internal id: CRAH-07 · Hall 1, PDU A3 · Hall 1, CDU C-1 · Hall 1, row-A fibre raceway … */
const labelCache=new WeakMap<DcModel,Map<string,string>>();
export function labelOf(m:DcModel|undefined,id:string):string{
 if(!m)return id;let lc=labelCache.get(m);if(!lc)labelCache.set(m,lc=new Map());const hit=lc.get(id);if(hit!==undefined)return hit;const v=labelOfRaw(m,id);lc.set(id,v);return v;
}
function labelOfRaw(m:DcModel,id:string):string{
 for(const [hi,h] of m.halls.entries()){const hn=`Hall ${hi+1}`;
  const ci=h.crah.findIndex(u=>u.id===id);if(ci>=0)return `CRAH-${String(ci+1).padStart(2,'0')} · ${hn}`;
  const p=h.pdus.find(x=>x.id===id);if(p){const same=h.pdus.filter(x=>x.side===p.side&&x.kind===p.kind);return `${p.kind==='rpp'?'RPP':'PDU'}-${p.side}${same.indexOf(p)+1} · ${hn}`;}
  const cd=(h.cdus??[]).find(x=>x.id===id);if(cd){const same=(h.cdus??[]).filter(x=>x.row===cd.row);return `CDU ${cd.row??''}-${same.indexOf(cd)+1} · ${hn}`;}
  const t=h.trays.find(x=>x.id===id);if(t){const row=h.rows.find(r=>t.id.endsWith(r.id));return `${t.kind==='fibre-raceway'?'Fibre raceway':t.kind==='ladder'?'Ladder rack':'Tray'} ${row?`row ${row.name}`:t.id.includes('spine')?'(spine)':''} · ${hn}`.replace(/\s+/g,' ');}
  const b=h.busways.find(x=>x.id===id);if(b)return `Busway ${b.id.split('-bus-')[1]?.replace('-',' ')??''} · ${hn}`;
  const sl=h.rows.flatMap(r=>r.racks).find(x=>x.id===id);if(sl)return `${sl.label??id} · ${hn}`;
  if(h.id===id)return h.name;}
 return id;
}
/** Tier implied by a power topology when the facility has not chosen one (single source for defaults). */
export const defaultTier=(t:Topology):'I'|'II'|'III'|'IV'=>t==='2N'||t==='2N+1'?'IV':t==='N+1'?'III':'I';
/** Effective capacity (kW) of one installed UPS frame: modular frames count their installed power modules. */
export const upsUnitKW=(e:{ups:{model:string;modules?:number}}):number=>{const u=UPS_UNITS.find(x=>x.key===e.ups.model)??UPS_UNITS[0];return u.kind==='modular'&&u.moduleKva&&e.ups.modules?Math.min(u.kW,e.ups.modules*u.moduleKva):u.kW;};
/** Right-size a UPS for `kW` of critical load per side: small loads get a modular frame with N+1 modules (high
    efficiency at light load), large ones a big static/modular frame. Returns model, frames needed per side and modules. */
export function pickUps(kW:number):{model:string;framesPerSide:number;modules?:number}{
 if(kW<=400){const u=UPS_UNITS.find(x=>x.key==='eaton-93pm-500')!,mod=u.moduleKva!;return {model:u.key,framesPerSide:1,modules:Math.min(u.kW/mod,Math.max(2,Math.ceil(kW/mod)+1))};}
 const u=kW<=900?UPS_UNITS.find(x=>x.key==='apc-galaxy-vm-500')!:kW<=2400?UPS_UNITS.find(x=>x.key==='vertiv-trinergy-1600')!:UPS_UNITS.find(x=>x.key==='apc-galaxy-vx-1500')!;
 return {model:u.key,framesPerSide:Math.max(1,Math.ceil(kW/u.kW))};
}
export const cabinetOf=(slot:Pick<DcRackSlot,'cabinet'>):CabinetModel=>CABINETS[slot.cabinet]??CABINETS['apc-ar3100'];
/** Plan footprint of one cabinet slot. */
export function slotRect(row:DcRow,slot:DcRackSlot):Rect{
 let x=row.x;for(const s of row.racks){if(s===slot)break;x+=cabinetOf(s).widthMm/1000;}
 const c=cabinetOf(slot);return {x,y:row.y,w:c.widthMm/1000,d:c.depthMm/1000};
}
export function rowRect(row:DcRow):Rect{
 const w=row.racks.reduce((s,x)=>s+cabinetOf(x).widthMm/1000,0),d=Math.max(1,...row.racks.map(x=>cabinetOf(x).depthMm/1000));
 return {x:row.x,y:row.y,w,d};
}
const centre=(r:Rect):Pt=>[r.x+r.w/2,r.y+r.d/2];
export const overlaps=(a:Rect,b:Rect)=>a.x<b.x+b.w-1e-6&&b.x<a.x+a.w-1e-6&&a.y<b.y+b.d-1e-6&&b.y<a.y+a.d-1e-6;
export const inside=(a:Rect,b:Rect)=>a.x>=b.x-1e-6&&a.y>=b.y-1e-6&&a.x+a.w<=b.x+b.w+1e-6&&a.y+a.d<=b.y+b.d+1e-6;
export type PlacedSlot={hall:DcHall;row:DcRow;slot:DcRackSlot;rect:Rect};
/** Every cabinet position with its floor rectangle — linear (accumulates x along each row). Cached per model object
    while its row / cabinet layout signature is unchanged (models are cloned by withDc, so the cache is effectively by revision). */
const slotCache=new WeakMap<DcModel,{sig:string;v:PlacedSlot[]}>();
export function allSlots(m:DcModel):PlacedSlot[]{
 let sig='';for(const h of m.halls)for(const r of h.rows){sig+=`${r.x},${r.y},${r.racks.length};`;}
 const c=slotCache.get(m);if(c&&c.sig===sig&&c.v.every((p,i)=>p.slot===c.v[i].slot)){let ok=true,i=0;for(const h of m.halls){for(const r of h.rows)for(const sl of r.racks){const q=c.v[i++];if(!q||q.slot!==sl||q.row!==r||q.hall!==h){ok=false;break;}}if(!ok)break;}if(ok&&i===c.v.length)return c.v;}
 const out:PlacedSlot[]=[];for(const hall of m.halls)for(const row of hall.rows){let x=row.x;for(const slot of row.racks){const cb=cabinetOf(slot),w=cb.widthMm/1000;out.push({hall,row,slot,rect:{x,y:row.y,w,d:cb.depthMm/1000}});x+=w;}}
 slotCache.set(m,{sig,v:out});return out;
}
export const slotOfRack=(m:DcModel,rackId:string)=>allSlots(m).find(p=>p.slot.rackId===rackId);
/** Cold side (front) aisle y-centre of a row and its row-tray y. */
const frontY=(row:DcRow)=>{const r=rowRect(row);return row.facing==='south'?r.y+r.d:r.y;};
const trayY=(row:DcRow)=>{const r=rowRect(row);return r.y+r.d/2;};
/** Row fibre raceway centre line: 0.25 m from the row centre toward the cabinet rears (cable entry), so waterfalls drop
    straight onto the top cable-entry brush; the copper ladder runs over the front half. */
export const fibreY=(row:DcRow)=>trayY(row)+(row.facing==='south'?-.25:.25),ladderY=(row:DcRow)=>trayY(row)+(row.facing==='south'?.25:-.25);

// ───────────────────────────── generator
export type NewDcOpts={halls?:number;rowsPerHall?:number;racksPerRow?:number;rackModel?:string;kWPerRack?:number;containment?:'none'|'hot'|'cold';
 redundancy?:Topology;coolingType?:CoolingType;x?:number;y?:number;rackPdu?:string;/** Cap on board racks created (the rest are planned positions). */maxBoardRacks?:number;
 /** First row letter (continue after existing board rows). */firstRow?:string;id?:string};
/** Build a data-center Site (zones for halls, MMR, electrical, mechanical, NOC, generator yard) with its DcModel and board racks in lettered rows. */
export function newDcSite(name:string,opts:NewDcOpts={}):{site:Site;racks:Rack[]}{
 const halls=Math.max(1,Math.min(4,Math.round(opts.halls??1))),rowsPerHall=Math.max(1,Math.min(12,Math.round(opts.rowsPerHall??4))),perRow=Math.max(1,Math.min(40,Math.round(opts.racksPerRow??10)));
 const cab=CABINETS[opts.rackModel??'apc-ar3100']??CABINETS['apc-ar3100'],kW=Math.max(0,opts.kWPerRack??8),containment=opts.containment??'hot',topology=opts.redundancy??'2N';
 const coolingType=opts.coolingType??(kW>25?'dlc':kW>15?'rdhx':'crah-slab'),siteId=opts.id??`dc-${slug(name)}-${Math.random().toString(36).slice(2,6)}`;
 const cw=cab.widthMm/1000,cd=cab.depthMm/1000,rowW=perRow*cw,pairPitch=cd*2+COLD_AISLE_M+HOT_AISLE_M;
 const hallW=r1(Math.ceil((rowW+2*END_AISLE_M+2*WALL_M)/.6)*.6),hallD=r1(Math.ceil((WALL_M*2+HOT_AISLE_M+Math.ceil(rowsPerHall/2)*pairPitch)/.6)*.6);
 const ox=opts.x??0,oy=opts.y??0,support=10,yard=10,siteW=r1(Math.max(halls*(hallW+2)+2,44)),siteD=r1(hallD+support+yard+4);
 const racks:Rack[]=[],maxRacks=opts.maxBoardRacks??MAX_RACKS,first=Math.max(0,ROW_LETTERS.indexOf(opts.firstRow??'A'));
 const model:DcModel={version:1,halls:[],mmr:{rect:{x:5.5,y:hallD+3,w:5.5,d:support-2},carriers:[{name:'Carrier 1',demarc:'MMR-DEMARC-01',crossConnects:4},{name:'Carrier 2',demarc:'MMR-DEMARC-02',crossConnects:4}]},
  electrical:{utility:'mv-13.8',transformers:2,generator:{model:'cat-3516c',count:2},ups:{model:'apc-galaxy-vx-1500',count:2},switchgear:'swgr-4000',topology},
  mechanical:{chiller:{model:'trane-cvhf-1000',count:2},towers:2,economiser:'waterside'},structuredCabling:{trunks:[],panels:[],polarity:'B'}};
 let letter=first;
 for(let h=0;h<halls;h++){
  const hx=2+h*(hallW+2),hy=2,hid=`hall-${h+1}`;
  const hall:DcHall={id:hid,name:`Data Hall ${h+1}`,x:hx,y:hy,w:hallW,d:hallD,ceilingM:coolingType==='crah-raised-floor'?4.5:5.5,...(coolingType==='crah-raised-floor'?{raisedFloorMm:900}:{}),containment,coolingType,rows:[],cages:[],crah:[],trays:[],pdus:[],busways:[]};
  // PDUs / busways: A on the west wall, B on the east (2N/2N+1/N+1 have both; N has A only)
  const dual=TOPOLOGIES[topology].feeds===2;
  hall.pdus.push({id:`${hid}-pdu-a`,model:'pdu-300',side:'A',x:hx+.4,y:hy+hallD/2-.6,kind:'pdu'});
  if(dual)hall.pdus.push({id:`${hid}-pdu-b`,model:'pdu-300',side:'B',x:hx+hallW-1.2,y:hy+hallD/2-.6,kind:'pdu'});
  const rx=hx+WALL_M+END_AISLE_M,hallKW=rowsPerHall*perRow*kW,perSide=Math.max(1,Math.ceil(hallKW/(300*.9*.8)));
  for(let i=1;i<perSide;i++){hall.pdus.push({id:`${hid}-pdu-a${i+1}`,model:'pdu-300',side:'A',x:hx+.4,y:r1(hy+hallD/2-.6+(i%2?1:-1)*Math.ceil(i/2)*1.6),kind:'pdu'});if(dual)hall.pdus.push({id:`${hid}-pdu-b${i+1}`,model:'pdu-300',side:'B',x:hx+hallW-1.2,y:r1(hy+hallD/2-.6+(i%2?1:-1)*Math.ceil(i/2)*1.6),kind:'pdu'});}
  const feedsA=hall.pdus.filter(p=>p.side==='A'),feedsB=hall.pdus.filter(p=>p.side==='B');let fi=0;
  for(let r=0;r<rowsPerHall&&letter<ROW_LETTERS.length;r++,letter++){
   const pair=Math.floor(r/2),y=hy+WALL_M+HOT_AISLE_M+pair*pairPitch+(r%2?cd+COLD_AISLE_M:0),facing:'north'|'south'=r%2?'north':'south',L=ROW_LETTERS[letter];
   const row:DcRow={id:`${hid}-row-${L}`,name:L,x:r1(rx),y:r2(y),facing,racks:[]};
   for(let i=0;i<perRow;i++){
    const label=`${L}${String(i+1).padStart(2,'0')}`,build=racks.length<maxRacks,rackId=build?`${siteId}-${label}`.slice(0,64):null;
    if(build)racks.push({id:rackId!,name:`${hall.name} ${label}`.slice(0,40),units:Math.min(RACK_U_MAX,cab.units),...rackDims(cab),...(cab.standard==='orv3'?{standard:'orv3' as const}:{}),row:L,site:siteId,zone:hid});
    row.racks.push({id:`${row.id}-${i+1}`,rackId,cabinet:cab.key,position:i,orientation:'front-cold',powerFeedA:feedsA[fi%feedsA.length].id,powerFeedB:dual?feedsB[fi%feedsB.length].id:null,kWDesign:kW,rackPdu:opts.rackPdu??(kW>15?'servertech-pro3x-60':kW>9?'raritan-px3-5902v':'apc-ap8941'),cooling:coolingType==='dlc'?'dlc':coolingType==='rdhx'?'rdhx':coolingType==='immersion'?'immersion':'air',label});fi++;
   }
   hall.rows.push(row);
   hall.trays.push({id:`tray-fibre-${row.id}`,kind:'fibre-raceway',path:[[row.x-.6,r2(fibreY(row))],[r2(row.x+rowW+.6),r2(fibreY(row))]],widthMm:300,fillPct:5,heightM:TRAY_HEIGHT_M});
   hall.trays.push({id:`tray-ladder-${row.id}`,kind:'ladder',path:[[row.x-.6,r2(ladderY(row))],[r2(row.x+rowW+.6),r2(ladderY(row))]],widthMm:450,fillPct:10,heightM:TRAY_HEIGHT_M+.35});
   hall.busways.push({id:`${hid}-bus-${L}-A`,model:'busway-800',side:'A',path:[[row.x,r2(trayY(row)-.1)],[r2(row.x+rowW),r2(trayY(row)-.1)]],tapOffs:perRow});
  }
  const spineX=r1(rx-1.2);
  hall.trays.push({id:`tray-fibre-spine-${hid}`,kind:'fibre-raceway',path:[[spineX,hy+.9],[spineX,r1(hy+hallD-.9)]],widthMm:600,fillPct:5,heightM:TRAY_HEIGHT_M});
  layoutTrays(hall);
  // CRAH / cooling units along the north and south walls, sized N+1 for the hall design load
  const designKW=hall.rows.reduce((s,r)=>s+r.racks.reduce((t,x)=>t+x.kWDesign,0),0),airKW=coolingType==='dlc'?designKW*.25:coolingType==='immersion'?designKW*.05:designKW;
  const unit=airKW>1200?COOLING_UNITS['stulz-cybercool-200']:COOLING_UNITS['liebert-pex4-100'],n=Math.max(2,Math.ceil(airKW/unit.kW)+1),uw=unit.widthMm/1000;
  for(let i=0;i<n;i++){const north=i%2===0,k=Math.floor(i/2),per=Math.ceil(n/2),span=hallW-2*WALL_M;hall.crah.push({id:`${hid}-crah-${i+1}`,model:unit.key,kW:unit.kW,x:r1(hx+WALL_M+(span/per)*(k+.5)-uw/2),y:north?hy+.15:r1(hy+hallD-.15-unit.depthMm/1000),rot:north?0:180});}
  model.halls.push(hall);
 }
 // plant sized to the topology: UPS for the critical load, generators for the facility load (≈ IT × est. PUE), chillers N+1
 {const it0=halls*rowsPerHall*perRow*kW,pue0=(COOLING_TYPES[coolingType].pue[0]+COOLING_TYPES[coolingType].pue[1])/2;
  {const pu=pickUps(it0);model.electrical.ups.model=pu.model;if(pu.modules)model.electrical.ups.modules=pu.modules;}model.electrical.generator.model=it0*pue0<=1800?'kohler-kd1000':'cat-3516c';model.mechanical.chiller.model=it0*1.05/KW_PER_TON<=900?'carrier-30xv-500':'trane-cvhf-1000';
  const it=it0,ups=UPS_UNITS.find(u=>u.key===model.electrical.ups.model)!,gen=GENERATORS.find(g=>g.key===model.electrical.generator.model)!,ch=CHILLERS.find(c=>c.key===model.mechanical.chiller.model)!;
  const pue=(COOLING_TYPES[coolingType].pue[0]+COOLING_TYPES[coolingType].pue[1])/2;
  model.electrical.ups.count=unitsFor(Math.max(1,Math.ceil(it/upsUnitKW(model.electrical))),topology);model.electrical.generator.count=unitsFor(Math.max(1,Math.ceil(it*pue/gen.kW)),topology);
  model.mechanical.chiller.count=unitsFor(Math.max(1,Math.ceil(it*1.05/KW_PER_TON/ch.tons)),topology==='N'?'N':'N+1');model.electrical.transformers=Math.max(2,unitsFor(Math.ceil(it*pue/2500),topology==='N'?'N':'2N'));}
 const zones:SiteZone[]=[
  ...model.halls.map(h=>({id:h.id,name:h.name,kind:'hall' as const,x:h.x,y:h.y,w:h.w,h:h.d})),
  ...model.halls.flatMap(h=>h.rows.map(r=>{const rr=rowRect(r);return {id:r.id,name:`Row ${r.name}`,kind:'row' as const,x:rr.x,y:rr.y,w:r1(rr.w),h:r2(rr.d)};})),
  {id:'er-a',name:'Entrance room A (ER)',kind:'mmr',x:2,y:hallD+3,w:3,h:support-2},
  {id:'mmr',name:'Meet-me room (MMR)',kind:'mmr',x:5.5,y:hallD+3,w:5.5,h:support-2},
  {id:'noc',name:'NOC',kind:'noc',x:12,y:hallD+3,w:7,h:support-2},
  {id:'battery',name:'Battery room (UPS strings)',kind:'power',x:20,y:hallD+3,w:5,h:support-2},
  {id:'electrical',name:'Electrical room (UPS / switchgear)',kind:'power',x:25.5,y:hallD+3,w:r1(siteW-38.5),h:support-2},
  {id:'mechanical',name:'Mechanical plant (chillers)',kind:'cooling',x:r1(siteW-12),y:hallD+3,w:10,h:support-2},
  {id:'dock',name:'Loading dock & staging',kind:'room',x:2,y:r1(hallD+support+3),w:8,h:yard-1},
  {id:'gen-yard',name:'Generator yard',kind:'yard',x:10.5,y:r1(hallD+support+3),w:r1(siteW-12.5),h:yard-1},
 ];
 const site:Site={id:siteId,name:name.slice(0,60),kind:'datacenter',x:ox,y:oy,w:siteW,h:siteD,zones,notes:`Generated DC: ${halls} hall(s) × ${rowsPerHall} rows × ${perRow} ${cab.model}, ${kW} kW/rack, ${topology}, ${COOLING_TYPES[coolingType].label}. Units: metres.`};
 return {site:writeDc(site,model),racks};
}
/** newDcSite + append the site and its racks to a board (rows continue after existing board row letters). */
export function addDcSite(board:Board,name:string,opts:NewDcOpts={}):{board:Board;siteId:string}{
 const used=new Set(board.racks.map(r=>r.row??'A')),next=[...ROW_LETTERS].find(l=>!used.has(l))??'Z';
 const {site,racks}=newDcSite(name,{firstRow:board.racks.length?next:'A',maxBoardRacks:Math.max(0,MAX_RACKS-board.racks.length),...opts});
 return {board:{...board,racks:[...board.racks,...racks],sites:[...(board.sites??[]),site]},siteId:site.id};
}
/** Where the next row goes: rows come in pairs that share a cold aisle (south-facing then north-facing);
    a new pair starts behind the last north-facing row, sharing its hot aisle. Fronts always face a cold aisle. */
export function nextRowSlot(hall:DcHall,depthM:number):{y:number;facing:'north'|'south'}{
 const last=hall.rows.reduce<DcRow|undefined>((a,r)=>!a||rowRect(r).y+rowRect(r).d>rowRect(a).y+rowRect(a).d?r:a,undefined);
 if(!last)return {y:r2(hall.y+WALL_M+HOT_AISLE_M),facing:'south'};
 const lr=rowRect(last);
 return last.facing==='south'?{y:r2(lr.y+lr.d+COLD_AISLE_M),facing:'north'}:{y:r2(lr.y+lr.d+HOT_AISLE_M),facing:'south'};
 void depthM;
}
const freeLetters=(board:Board,m:DcModel)=>{const used=new Set([...board.racks.map(r=>r.row??'A'),...m.halls.flatMap(h=>h.rows.map(r=>r.name))]);return [...ROW_LETTERS].filter(l=>!used.has(l));};
function rowTray(hall:DcHall,row:DcRow){const rw=rowRect(row),path:Pt[]=[[r2(row.x-.6),r2(fibreY(row))],[r2(row.x+rw.w+.6),r2(fibreY(row))]],t=hall.trays.find(x=>x.id===`tray-fibre-${row.id}`);
 if(t)t.path=path;else hall.trays.push({id:`tray-fibre-${row.id}`,kind:'fibre-raceway',path,widthMm:300,fillPct:5,heightM:TRAY_HEIGHT_M});layoutTrays(hall);}
/** Overhead pathways follow the rows, as installed: each row's fibre raceway runs above the cabinet rears and tees into
    the hall spine at the row end; the spine runs in the end-of-row cross aisle only between the first and last row raceways (trunks to the MMR /
    next hall leave from there through the wall sleeve) — never across open floor beyond the rows. */
export function layoutTrays(hall:DcHall){
 const spine=hall.trays.find(t=>t.id===`tray-fibre-spine-${hall.id}`);if(!spine||!hall.rows.length)return;
 const sx=spine.path[0][0],ys=hall.rows.map(r=>r2(fibreY(r)));
 spine.path=[[sx,Math.min(...ys)],[sx,Math.max(...ys)]];
 for(const row of hall.rows){const t=hall.trays.find(x=>x.id===`tray-fibre-${row.id}`);if(t&&t.path.length===2&&t.path[0][1]===t.path[1][1]){const y=t.path[0][1];t.path=[[sx,y],[t.path[1][0],y]];}}
}
/** Grow a hall to enclose its rows (+ hot aisle and wall clearance); south-wall CRAHs, the spine raceway and
    zones south of the hall move with the wall. Returns the growth in metres (depth, width). */
function growHall(hall:DcHall):{dy:number;dx:number;oldBottom:number;oldRight:number}{
 const oldBottom=hall.y+hall.d,oldRight=hall.x+hall.w;if(!hall.rows.length)return {dy:0,dx:0,oldBottom,oldRight};
 const bottom=Math.max(...hall.rows.map(r=>{const rr=rowRect(r);return rr.y+rr.d+(r.facing==='north'?HOT_AISLE_M:COLD_AISLE_M);}))+WALL_M,right=Math.max(...hall.rows.map(r=>rowRect(r).x+rowRect(r).w))+END_AISLE_M+WALL_M;
 const nd=r1(Math.max(hall.d,Math.ceil((bottom-hall.y)/.6)*.6)),nw=r1(Math.max(hall.w,Math.ceil((right-hall.x)/.6)*.6)),dy=r1(nd-hall.d),dx=r1(nw-hall.w);
 hall.d=nd;hall.w=nw;
 if(dy>0){for(const u of hall.crah)if(u.y>hall.y+(hall.d-dy)/2)u.y=r1(u.y+dy);for(const p of hall.pdus)if(p.y>hall.y+(hall.d-dy)*.75)p.y=r1(p.y+dy);}
 if(dx>0){for(const p of hall.pdus)if(p.x>hall.x+(hall.w-dx)/2)p.x=r1(p.x+dx);for(const u of hall.crah)if(u.x>hall.x+(hall.w-dx)*.75)u.x=r1(u.x+dx);}
 layoutTrays(hall);
 return {dy,dx,oldBottom,oldRight};
}
/** After halls grew: push support zones / halls east and south, keep the site enclosing everything. */
function relayoutSite(board:Board,siteId:string,growth:{hallId:string;dy:number;dx:number;oldBottom:number;oldRight:number}[]):Board{
 if(!growth.some(g=>g.dy>0||g.dx>0))return board;
 return {...board,sites:(board.sites??[]).map(s=>{if(s.id!==siteId)return s;const m=readDc(s)!;let zones=s.zones??[];
  for(const g of growth){
   if(g.dx>0){for(const h of m.halls)if(h.id!==g.hallId&&h.x>=g.oldRight-1e-6)shiftHall(h,g.dx,0);}
   if(g.dy>0){zones=zones.map(z=>z.kind!=='hall'&&z.kind!=='row'&&z.y>=g.oldBottom-1e-6?{...z,y:r1(z.y+g.dy)}:z);if(m.mmr.rect.y>=g.oldBottom-1e-6)m.mmr.rect={...m.mmr.rect,y:r1(m.mmr.rect.y+g.dy)};}
  }
  zones=zones.filter(z=>z.kind!=='hall'&&z.kind!=='row');
  const hz:SiteZone[]=[...m.halls.map(h=>({id:h.id,name:h.name,kind:'hall' as const,x:h.x,y:h.y,w:h.w,h:h.d})),...m.halls.flatMap(h=>h.rows.map(r=>{const rr=rowRect(r);return {id:r.id,name:`Row ${r.name}`,kind:'row' as const,x:rr.x,y:rr.y,w:r1(rr.w),h:r2(rr.d)};}))];
  const all=[...hz,...zones],w=r1(Math.max(s.w,...all.map(z=>z.x+z.w+2))),h=r1(Math.max(s.h,...all.map(z=>z.y+z.h+1)));
  // stretch the generator yard / support strip to the new width
  zones=zones.map(z=>z.kind==='yard'?{...z,w:r1(w-z.x-2)}:z);
  return writeDc({...s,w,h,zones:[...hz,...zones]},m);})};
}
function shiftHall(h:DcHall,dx:number,dy:number){const mv=(p:Pt):Pt=>[r2(p[0]+dx),r2(p[1]+dy)];h.x=r1(h.x+dx);h.y=r1(h.y+dy);
 for(const r of h.rows){r.x=r1(r.x+dx);r.y=r2(r.y+dy);}for(const c of h.crah){c.x=r1(c.x+dx);c.y=r1(c.y+dy);}for(const p of h.pdus){p.x=r1(p.x+dx);p.y=r1(p.y+dy);}
 for(const t of h.trays)t.path=t.path.map(mv);for(const b of h.busways)b.path=b.path.map(mv);for(const c of h.cages??[])c.rect={...c.rect,x:r1(c.rect.x+dx),y:r1(c.rect.y+dy)};}
function newRow(hall:DcHall,L:string,cabinetKey:string,facing:'north'|'south',y:number):DcRow{
 const row:DcRow={id:`${hall.id}-row-${L}`,name:L,x:r1(hall.x+WALL_M+END_AISLE_M),y,facing,racks:[]};hall.rows.push(row);void cabinetKey;return row;}
/** Size floor PDUs per side to the hall design load (each ≤ 80 % on failover) and spread racks over them round-robin. */
export function sizeFloorPdus(hall:DcHall,dual:boolean){
 const racks=hall.rows.flatMap(r=>r.racks).sort((x,y)=>y.kWDesign-x.kWDesign),cap=(DISTRIBUTION.find(x=>x.key==='pdu-300')?.kva??300)*.9*.8;
 // fewest PDUs per side for which a largest-first spread keeps every PDU ≤ 80 % (each side carries 100 % on failover)
 const spread=(n:number)=>{const l=Array(n).fill(0);for(const s of racks){const i=l.indexOf(Math.min(...l));l[i]+=s.kWDesign;}return Math.max(...l);};
 let n=Math.max(1,hall.pdus.filter(p=>p.side==='A'&&p.kind==='pdu').length);while(n<60&&spread(n)>cap)n++;
 for(const side of dual?['A','B'] as const:['A'] as const){const have=hall.pdus.filter(p=>p.side===side&&p.kind==='pdu');for(let i=have.length;i<n;i++)hall.pdus.push({id:`${hall.id}-pdu-${side.toLowerCase()}${i+1}`,model:'pdu-300',side,x:side==='A'?r1(hall.x+.4):r1(hall.x+hall.w-1.2),y:r1(hall.y+1+(i%Math.max(1,Math.floor((hall.d-2)/1.6)))*1.6),kind:'pdu'});}
 const A=hall.pdus.filter(p=>p.side==='A'&&p.kind==='pdu'),B=hall.pdus.filter(p=>p.side==='B'&&p.kind==='pdu'),loadA=new Map(A.map(p=>[p.id,0])),loadB=new Map(B.map(p=>[p.id,0]));
 const least=(mp:Map<string,number>)=>[...mp.entries()].sort((x,y)=>x[1]-y[1])[0][0];
 for(const s of racks){const a=least(loadA);s.powerFeedA=a;loadA.set(a,loadA.get(a)!+s.kWDesign);if(dual&&B.length){const b=least(loadB);s.powerFeedB=b;loadB.set(b,loadB.get(b)!+s.kWDesign);}else s.powerFeedB=null;}
}
const feedFor=(hall:DcHall,side:'A'|'B',i:number)=>{const f=hall.pdus.filter(p=>p.side===side);return f.length?f[i%f.length].id:null;};
/** Place existing board racks (e.g. a planner board) that are not on the floor into the first hall. Each board row letter
    becomes its own row (letters are kept); new rows go to the next free position as cold-aisle pairs, inside containment.
    Rows that only held planned positions are reused. The hall (and the site around it) grows to fit. */
/** Board-rack depth fields from a DC cabinet model: external depth and the rail mounting span (vendor min/max). */
export function rackDims(cab:CabinetModel):Pick<Rack,'depthMm'|'railSpanMm'>{
 const span=cab.railSpanMm;return {depthMm:cab.depthMm,...(span?{railSpanMm:{min:span.min,max:Math.min(span.max,cab.depthMm)}}:{})};
}
/** Fill depth / rail span on every board rack placed in this site's halls that lacks them (adopted racks take their slot's cabinet). */
export function withRackDims(board:Board,siteId:string):Board{
 const m=readDc(dcSite(board,siteId));if(!m)return board;const by=new Map(allSlots(m).filter(p=>p.slot.rackId).map(p=>[p.slot.rackId!,cabinetOf(p.slot)]));let changed=false;
 const racks=board.racks.map(r=>{const c=by.get(r.id);if(!c||r.depthMm!==undefined)return r;changed=true;return {...r,...rackDims(c)};});return changed?{...board,racks}:board;
}
export function adoptBoardRacks(board:Board,siteId:string):Board{
 let growth:ReturnType<typeof growHall>&{hallId:string}|undefined;
 const b=withDc(board,siteId,m=>{
  const placed=new Set(allSlots(m).map(p=>p.slot.rackId).filter(Boolean)),hall=m.halls[0];if(!hall)return;
  const todo=board.racks.filter(r=>!placed.has(r.id));if(!todo.length)return;
  if(hall.rows.length&&hall.rows.every(r=>r.racks.every(s=>!s.rackId))){hall.trays=hall.trays.filter(t=>!hall.rows.some(r=>t.id.endsWith(r.id)));hall.busways=[];hall.rows=[];}
  let i=allSlots(m).length;
  for(const L of [...new Set(todo.map(r=>r.row??'A'))].sort()){
   const rs=todo.filter(x=>(x.row??'A')===L),cab=(r:Rack)=>rackStandard(r)==='orv3'?'ocp-orv3':'apc-ar3100';
   let row=hall.rows.find(x=>x.name===L);
   if(!row){const d=Math.max(...rs.map(r=>CABINETS[cab(r)].depthMm/1000)),at=nextRowSlot(hall,d);row=newRow(hall,L,cab(rs[0]),at.facing,at.y);}
   for(const r of rs){const n=row.racks.length+1;
    row.racks.push({id:`${row.id}-${n}`,rackId:r.id,cabinet:cab(r),position:n-1,orientation:'front-cold',powerFeedA:feedFor(hall,'A',i)??'',powerFeedB:feedFor(hall,'B',i),kWDesign:Math.max(1,r1(rackPower(board,r.id,{traffic:1}).drawW/1000)),label:`${L}${String(n).padStart(2,'0')}`,cooling:'air'});i++;}
   rowTray(hall,row);
  }
  growth={hallId:hall.id,...growHall(hall)};
 });
 const out=growth?relayoutSite(b,siteId,[growth]):b,m=readDc(dcSite(out,siteId));if(!m)return out;
 const where=new Map(allSlots(m).filter(p=>p.slot.rackId).map(p=>[p.slot.rackId!,p.hall.id]));
 const tagged={...out,racks:out.racks.map(r=>where.has(r.id)&&!r.site?{...r,site:siteId,zone:where.get(r.id)}:r)};
 const dimmed=withRackDims(tagged,siteId);return growth?resizePlant(dimmed,siteId):dimmed;
}
/** Add cabinet rows to a hall in hot/cold-aisle pairs: if the last row is unpaired it gets its partner, otherwise a full
    pair is added (`pair:false` adds one row). Fronts face the shared cold aisle; containment extends with the rows. */
export function addRow(board:Board,siteId:string,hallId:string,o:{cabinet?:string;count?:number;kW?:number;createRacks?:boolean;pair?:boolean;/** Start a new aisle pair even if the last row is unpaired (its cold aisle stays open). */freshPair?:boolean;role?:DcRow['role'];/** Re-size UPS/generators/chillers/PDUs/CRAH afterwards (default true). */resize?:boolean}={}):Board{
 const created:Rack[]=[];let growth:ReturnType<typeof growHall>&{hallId:string}|undefined;
 const b=withDc(board,siteId,m=>{
  const hall=m.halls.find(h=>h.id===hallId);if(!hall)return;
  const cab=CABINETS[o.cabinet??'apc-ar3100']??CABINETS['apc-ar3100'],n=Math.max(1,Math.min(40,o.count??10)),letters=freeLetters(board,m);
  const last=hall.rows.reduce<DcRow|undefined>((a,r)=>!a||rowRect(r).y>rowRect(a).y?r:a,undefined),fresh=Boolean(o.freshPair&&last&&last.facing==='south'&&last.role!==o.role);
  const lastFacing=hall.rows.length&&!fresh?nextRowSlot(hall,0).facing:'south',rows=o.pair===false||lastFacing==='north'?1:2;
  let i=allSlots(m).length,cap=48-board.racks.length;
  for(let k=0;k<rows&&letters.length;k++){
   const L=letters.shift()!,at=k===0&&fresh?{y:r2(rowRect(last!).y+rowRect(last!).d+COLD_AISLE_M+HOT_AISLE_M),facing:'south' as const}:nextRowSlot(hall,cab.depthMm/1000),row=newRow(hall,L,cab.key,at.facing,at.y);if(o.role)row.role=o.role;
   for(let j=0;j<n;j++){const label=`${L}${String(j+1).padStart(2,'0')}`,build=(o.createRacks??true)&&created.length<cap,rackId=build?`${siteId}-${label}`.slice(0,64):null;
    if(build)created.push({id:rackId!,name:`${hall.name} ${label}`.slice(0,40),units:Math.min(RACK_U_MAX,cab.units),...rackDims(cab),...(cab.standard==='orv3'?{standard:'orv3' as const}:{}),row:L,site:siteId,zone:hall.id});
    row.racks.push({id:`${row.id}-${j+1}`,rackId,cabinet:cab.key,position:j,orientation:'front-cold',powerFeedA:feedFor(hall,'A',i)??'',powerFeedB:feedFor(hall,'B',i),kWDesign:o.kW??8,label,cooling:hall.coolingType==='dlc'?'dlc':hall.coolingType==='rdhx'?'rdhx':'air'});i++;}
   rowTray(hall,row);
   hall.busways.push({id:`${hall.id}-bus-${L}-A`,model:'busway-800',side:'A',path:[[row.x,r2(trayY(row)-.1)],[r2(row.x+rowRect(row).w),r2(trayY(row)-.1)]],tapOffs:n});
  }
  void cap;sizeFloorPdus(hall,TOPOLOGIES[m.electrical.topology].feeds===2);growth={hallId:hall.id,...growHall(hall)};
 });
 const out=growth?relayoutSite(b,siteId,[growth]):b,withRacks=created.length?{...out,racks:[...out.racks,...created]}:out;
 return o.resize===false?withRacks:resizePlant(withRacks,siteId);
}
export type PlaceResult={ok:true;board:Board;msg:string}|{ok:false;msg:string};
// ───────────────────────────── drag-and-drop cabinet placement
export type CabinetDrop={ok:boolean;reason:string;cabinet:string;rect?:Rect;mode?:'extend-end'|'extend-start'|'new-row';rowId?:string;rowName?:string;facing?:'north'|'south';hints:string[]};
const EGRESS_M=1.2;
/** Where a cabinet dropped at `at` (metres) lands: appended to a row end (same depth, fronts aligned), or a new row
    paired across a 1.2 m cold or hot aisle with its neighbour, snapped to the 600 mm tile grid. Refused with the reason. */
export function cabinetDrop(m:DcModel,hallId:string,cabinet:string,at:Pt):CabinetDrop{
 const hall=m.halls.find(h=>h.id===hallId),cab=CABINETS[cabinet];if(!hall||!cab)return {ok:false,reason:'No hall or cabinet model.',cabinet,hints:[]};
 const w=cab.widthMm/1000,d=cab.depthMm/1000,hints:string[]=[],base={cabinet,hints};
 if(!inside({x:at[0],y:at[1],w:0,d:0},{x:hall.x,y:hall.y,w:hall.w,d:hall.d}))return {...base,ok:false,reason:`Outside ${hall.name}.`};
 const inner={x:hall.x+EGRESS_M,y:hall.y+EGRESS_M,w:hall.w-2*EGRESS_M,d:hall.d-2*EGRESS_M};
 const check=(rect:Rect,facing:'north'|'south',except?:string):string=>{
  if(!inside(rect,inner))return `${EGRESS_M} m egress clearance to the hall walls is needed (life-safety path)`;
  const front=facing==='south'?{x:rect.x,y:rect.y+rect.d,w:rect.w,d:COLD_AISLE_M}:{x:rect.x,y:rect.y-COLD_AISLE_M,w:rect.w,d:COLD_AISLE_M},back=facing==='south'?{x:rect.x,y:rect.y-HOT_AISLE_M,w:rect.w,d:HOT_AISLE_M}:{x:rect.x,y:rect.y+rect.d,w:rect.w,d:HOT_AISLE_M};
  const all=hallBodies(hall,{exceptRow:except});
  const hit=all.find(o=>overlaps(o.rect,rect));if(hit)return `the footprint overlaps ${hit.label}`;
  const solid=all.filter(o=>o.kind!=='aisle'&&o.kind!=='service');
  const fb=solid.find(o=>overlaps(o.rect,front));if(fb)return `its ${COLD_AISLE_M} m front (cold) aisle would be blocked by ${fb.label}`;
  const bb=solid.find(o=>overlaps(o.rect,back));if(bb)return `its ${HOT_AISLE_M} m rear (hot) aisle would be blocked by ${bb.label}`;
  return '';};
 // 1) extend an existing row at either end
 for(const row of hall.rows){const rr=rowRect(row);if(at[1]<rr.y-.3||at[1]>rr.y+rr.d+.3)continue;
  const end=at[0]>=rr.x+rr.w-.3&&at[0]<=rr.x+rr.w+w+.6,start=at[0]<=rr.x+.3&&at[0]>=rr.x-w-.6;if(!end&&!start)continue;
  const rowDepth=cabinetOf(row.racks[0]??{cabinet}).depthMm;
  if(rowDepth!==cab.depthMm)return {...base,ok:false,reason:`Row ${row.name} is ${rowDepth} mm deep; a ${cab.depthMm} mm cabinet would break the aligned front line (containment doors and blanking seal against it). Use a ${rowDepth} mm cabinet or start a new row.`};
  const rect={x:end?rr.x+rr.w:rr.x-w,y:row.y,w,d};
  const r=check(rect,row.facing,row.id);if(r)return {...base,ok:false,reason:`Can't extend row ${row.name}: ${r}.`};
  const nb=end?row.racks[row.racks.length-1]:row.racks[0];
  hints.push(`Bays to ${nb?.label??`row ${row.name}`} with a baying kit; roll in on casters, then lower the 4 levelling feet and bond to the row ground bar.`);
  if(cab.widthMm===800)hints.push('800 mm wide: room for vertical cable managers — typical for network / MDA racks.');
  return {...base,ok:true,reason:'',rect,mode:end?'extend-end':'extend-start',rowId:row.id,rowName:row.name,facing:row.facing};}
 // 2) new row: pair across a shared aisle when close, else free (snapped)
 const x=Math.round((at[0]-w/2)/TILE_MM*1000)*TILE_MM/1000;
 const cand:{y:number;facing:'north'|'south';why:string}[]=[];
 for(const row of hall.rows){const rr=rowRect(row);
  if(row.facing==='south'){cand.push({y:rr.y+rr.d+COLD_AISLE_M,facing:'north',why:`shares row ${row.name}'s cold aisle (fronts face each other)`},{y:rr.y-HOT_AISLE_M-d,facing:'north',why:`shares row ${row.name}'s hot aisle (backs face each other)`});}
  else{cand.push({y:rr.y-COLD_AISLE_M-d,facing:'south',why:`shares row ${row.name}'s cold aisle (fronts face each other)`},{y:rr.y+rr.d+HOT_AISLE_M,facing:'south',why:`shares row ${row.name}'s hot aisle (backs face each other)`});}}
 const top=at[1]-d/2,best=cand.map(c=>({...c,dist:Math.abs(c.y-top)})).filter(c=>c.dist<1.5).sort((a,b)=>a.dist-b.dist)[0];
 const y=best?Math.round(best.y*100)/100:Math.round(top/TILE_MM*1000)*TILE_MM/1000,facing=best?.facing??'south',rect={x,y,w,d};
 const r=check(rect,facing);if(r)return {...base,ok:false,reason:`Can't start a row here: ${r}.`};
 hints.push(best?`New row ${best.why}.`:'Unpaired row: place the next row 1.2 m in front so the pair shares a cold aisle you can contain.');
 hints.push('Roll in on casters, level on the 4 feet, then anchor (seismic) and bond to the ground bar.');
 return {...base,ok:true,reason:'',rect,mode:'new-row',facing};
}
/** Apply a cabinet drop: extend the row or create a new paired row; creates the board rack when there is room. */
export function placeCabinet(board:Board,siteId:string,hallId:string,cabinet:string,at:Pt,kW=8):PlaceResult{
 const m0=readDc(dcSite(board,siteId));if(!m0)return {ok:false,msg:'No data-center model.'};
 const drop=cabinetDrop(m0,hallId,cabinet,at);if(!drop.ok)return {ok:false,msg:drop.reason};
 const cab=CABINETS[cabinet],created:Rack[]=[];let label='';
 const b=withDc(board,siteId,m=>{const hall=m.halls.find(h=>h.id===hallId)!;let row:DcRow;
  if(drop.mode==='new-row'){const L=freeLetters(board,m)[0];if(!L)return;row=newRow(hall,L,cabinet,drop.facing!,drop.rect!.y);row.x=drop.rect!.x;}
  else{row=hall.rows.find(r=>r.id===drop.rowId)!;if(drop.mode==='extend-start')row.x=r2(row.x-cab.widthMm/1000);}
  const n=Math.max(0,...row.racks.map(s=>Number(/\d+$/.exec(s.label??'')?.[0]??0)))+1;label=`${row.name}${String(n).padStart(2,'0')}`;
  const build=board.racks.length+created.length<MAX_RACKS,rackId=build?`${siteId}-${label}`.slice(0,64):null;
  if(build)created.push({id:rackId!,name:`${hall.name} ${label}`.slice(0,40),units:Math.min(RACK_U_MAX,cab.units),...rackDims(cab),...(cab.standard==='orv3'?{standard:'orv3' as const}:{}),row:row.name,site:siteId,zone:hall.id});
  const slot:DcRackSlot={id:`${row.id}-${n}`,rackId,cabinet,position:0,orientation:'front-cold',powerFeedA:feedFor(hall,'A',n)??'',powerFeedB:feedFor(hall,'B',n),kWDesign:kW,label,cooling:'air'};
  if(drop.mode==='extend-start')row.racks.unshift(slot);else row.racks.push(slot);row.racks.forEach((s,i)=>s.position=i);
  rowTray(hall,row);
 });
 if(!label)return {ok:false,msg:'No free row letters (A–Z) left.'};
 const nb=created.length?{...b,racks:[...b.racks,...created]}:b;
 return {ok:true,board:resizePlant(nb,siteId),msg:`Cabinet ${label} (${cab.vendor} ${cab.model.split(' ').slice(0,3).join(' ')}, ${cab.widthMm}×${cab.depthMm} mm) placed — ${drop.hints[0]} ${drop.hints[1]??''}`.trim()};
}

/** Service / working clearance in front of a unit (m): CRAH coil & filter pull 1.2 m (vendor IOM), CDU 1.0 m,
    electrical panels 1.0 m (NEC 110.26 working space 0.9–1.2 m for 0–600 V). */
export const SERVICE_M={crah:1.2,cdu:1.0,pdu:1.0,rpp:1.0} as const;
export type ServiceKind=keyof typeof SERVICE_M;
/** Front-side service zone: the unit faces away from its nearest wall. */
export function serviceZone(hall:Pick<DcHall,'x'|'y'|'w'|'d'>,kind:ServiceKind,b:Rect):Rect{
 const c=SERVICE_M[kind],dN=b.y-hall.y,dS=hall.y+hall.d-(b.y+b.d),dW=b.x-hall.x,dE=hall.x+hall.w-(b.x+b.w),mn=Math.min(dN,dS,dW,dE);
 return mn===dN?{x:b.x,y:b.y+b.d,w:b.w,d:c}:mn===dS?{x:b.x,y:b.y-c,w:b.w,d:c}:mn===dW?{x:b.x+b.w,y:b.y,w:c,d:b.d}:{x:b.x-c,y:b.y,w:c,d:b.d};
}
export type Body={rect:Rect;label:string;kind:'cabinets'|'aisle'|'crah'|'cdu'|'pdu'|'cage'|'service'};
/** Everything a new unit or cabinet can collide with, labelled for refusal messages. */
export function hallBodies(hall:DcHall,o:{aisles?:boolean;service?:boolean;exceptRow?:string}={}):Body[]{
 const out:Body[]=[],hn=hall.name;
 for(const r of hall.rows){if(r.id===o.exceptRow)continue;const rr=rowRect(r);out.push({rect:rr,label:`row ${r.name} cabinets`,kind:'cabinets'});
  if(o.aisles!==false){const fy=r.facing==='south'?rr.y+rr.d:rr.y-COLD_AISLE_M,by=r.facing==='south'?rr.y-HOT_AISLE_M:rr.y+rr.d;
   out.push({rect:{x:rr.x-.6,y:fy,w:rr.w+1.2,d:COLD_AISLE_M},label:`row ${r.name} cold aisle (front access)`,kind:'aisle'},{rect:{x:rr.x-.6,y:by,w:rr.w+1.2,d:HOT_AISLE_M},label:`row ${r.name} hot aisle (rear access)`,kind:'aisle'});}}
 hall.crah.forEach((u,i)=>{const b=crahRect(u);out.push({rect:b,label:`CRAH-${String(i+1).padStart(2,'0')}`,kind:'crah'});if(o.service!==false)out.push({rect:serviceZone(hall,'crah',b),label:`CRAH-${String(i+1).padStart(2,'0')} service clearance (1.2 m)`,kind:'service'});});
 for(const c of hall.cdus??[]){const sp=CDUS[c.model],b={x:c.x,y:c.y,w:(sp?.widthMm??600)/1000,d:(sp?.depthMm??1200)/1000};out.push({rect:b,label:`CDU ${c.row??''}`.trim(),kind:'cdu'});}
 for(const p of hall.pdus){const b={x:p.x,y:p.y,w:.8,d:1.2},n=`${p.kind==='rpp'?'RPP':'PDU'} ${p.side}`;out.push({rect:b,label:n,kind:'pdu'});if(o.service!==false)out.push({rect:serviceZone(hall,p.kind==='rpp'?'rpp':'pdu',b),label:`${n} working space (1.0 m, NEC 110.26)`,kind:'service'});}
 for(const c of hall.cages??[])out.push({rect:c.rect,label:`cage ${c.name}`,kind:'cage'});void hn;
 return out;
}
/** Footprints a new unit must not overlap: cabinets with their front/rear aisles, CRAH units, PDUs/RPPs, cages. */
export function obstacles(hall:DcHall):Rect[]{
 const out:Rect[]=[];
 for(const r of hall.rows){const rr=rowRect(r),front=r.facing==='south'?COLD_AISLE_M:HOT_AISLE_M,back=r.facing==='south'?HOT_AISLE_M:COLD_AISLE_M;
  out.push({x:rr.x-.6,y:rr.y-(r.facing==='south'?back:front),w:rr.w+1.2,d:rr.d+front+back});}
 for(const u of hall.crah)out.push(crahRect(u));
 for(const p of hall.pdus)out.push({x:p.x,y:p.y,w:.8,d:1.2});
 for(const c of hall.cages??[])out.push(c.rect);
 for(const c of hall.cdus??[]){const sp=CDUS[c.model];out.push({x:c.x,y:c.y,w:(sp?.widthMm??600)/1000,d:(sp?.depthMm??1200)/1000});}
 return out;
}
/** Place a CRAH or RPP at a point, snapped to the 600 mm grid; if that spot collides it slides to the nearest free
    position along the nearest wall. Refuses (ok:false) with a reason when nothing fits. */
export function placeUnit(board:Board,siteId:string,hallId:string,kind:'crah'|'rpp',at:Pt,model?:string):PlaceResult{
 const m=readDc(dcSite(board,siteId)),hall=m?.halls.find(h=>h.id===hallId);if(!m||!hall)return {ok:false,msg:'No such hall.'};
 const spec=kind==='crah'?COOLING_UNITS[model??'liebert-pex4-100']??COOLING_UNITS['liebert-pex4-100']:undefined,w=spec?spec.widthMm/1000:.8,d=spec?spec.depthMm/1000:1.2;
 const obs=obstacles(hall),snap=(v:number)=>Math.round(v/.6)*.6;
 const solid=hallBodies(hall,{aisles:false,service:false}),sk:ServiceKind=kind==='crah'?'crah':'rpp';
 const why=(x:number,y:number,turned=false):string=>{const r={x,y,w:turned?d:w,d:turned?w:d};if(!inside(r,{x:hall.x+.1,y:hall.y+.1,w:hall.w-.2,d:hall.d-.2}))return 'it would sit outside the hall walls';
  const hit=hallBodies(hall).find(o=>overlaps(o.rect,r));if(hit)return `it overlaps ${hit.label}`;
  const z=serviceZone(hall,sk,r);if(!inside(z,{x:hall.x,y:hall.y,w:hall.w,d:hall.d}))return `its ${SERVICE_M[sk]} m service clearance would run into the wall`;
  const zb=solid.find(o=>overlaps(o.rect,z));return zb?`its ${SERVICE_M[sk]} m service clearance would be blocked by ${zb.label}`:'';};
 const fits=(x:number,y:number,turned=false)=>!why(x,y,turned)&&(obs.length>=0);
 const want:Pt=[snap(at[0]-w/2),snap(at[1]-d/2)];
 const wantWhy=why(...want);let pos:Pt|undefined=wantWhy?undefined:want,snapped=false,turn=0;
 if(!pos){snapped=true;const cand:Pt[]=[];
  if(kind==='crah'){for(let x=hall.x+.2;x+w<hall.x+hall.w;x+=.3){cand.push([r1(x),r1(hall.y+.15)],[r1(x),r1(hall.y+hall.d-.15-d)]);}
   // west / east walls (unit turned 90°)
   const side:Pt[]=[];for(let y=hall.y+.2;y+w<hall.y+hall.d;y+=.3)side.push([r1(hall.x+.15),r1(y)],[r1(hall.x+hall.w-.15-d),r1(y)]);
   const best=(l:Pt[],t:boolean)=>l.filter(([x,y])=>fits(x,y,t)).sort((a,b)=>Math.hypot(a[0]-want[0],a[1]-want[1])-Math.hypot(b[0]-want[0],b[1]-want[1]))[0];
   pos=best(cand,false);if(!pos){pos=best(side,true);if(pos)turn=pos[0]<hall.x+hall.w/2?90:270;}cand.length=0;}
  else{for(let y=hall.y+.4;y+d<hall.y+hall.d;y+=.3){cand.push([r1(hall.x+.4),r1(y)],[r1(hall.x+hall.w-.4-w),r1(y)]);}
   for(const r of hall.rows){const rr=rowRect(r);cand.push([r1(rr.x-1.2-w+.3),r1(rr.y)],[r1(rr.x+rr.w+.9),r1(rr.y)]);}}
  if(kind!=='crah')pos=cand.filter(([x,y])=>fits(x,y)).sort((a,b)=>Math.hypot(a[0]-want[0],a[1]-want[1])-Math.hypot(b[0]-want[0],b[1]-want[1]))[0];}
 if(!pos)return {ok:false,msg:`Can't place the ${kind==='crah'?'CRAH':'RPP'} there: ${wantWhy}. No other wall position in ${hall.name} keeps its body and ${SERVICE_M[sk]} m service clearance free of aisles, cabinets and other units.`};
 const id=`${hall.id}-${kind}-${Date.now().toString(36)}${Math.random().toString(36).slice(2,4)}`;
 if(kind==='crah'){const north=pos[1]<hall.y+hall.d/2;
  return {ok:true,board:withDc(board,siteId,mm=>{mm.halls.find(h=>h.id===hallId)!.crah.push({id,model:spec!.key,kW:spec!.kW,x:pos![0],y:pos![1],rot:turn||(north?0:180)});}),msg:`Placed ${spec!.vendor} ${spec!.model}${snapped?` — moved to the nearest free wall position (requested spot: ${wantWhy})`:''}. Keep its 1.2 m service clearance clear.`};}
 const side=hall.pdus.filter(p=>p.kind==='rpp').length%2?'B':'A';
 return {ok:true,board:withDc(board,siteId,mm=>{mm.halls.find(h=>h.id===hallId)!.pdus.push({id,model:'rpp-225',side,x:pos![0],y:pos![1],kind:'rpp'});}),msg:`Placed RPP on feed ${side}${snapped?` — moved to the nearest free position (requested spot: ${wantWhy})`:''}. Keep 1.0 m working space in front (NEC 110.26).`};
}
export function addCage(board:Board,siteId:string,hallId:string,cage:{name:string;tenant:string;rect:Rect;doorSide?:DcCage['doorSide']}):Board{
 return withDc(board,siteId,m=>{const h=m.halls.find(x=>x.id===hallId);if(!h)return;(h.cages??=[]).push({id:uid('cage'),...cage});});
}

// ───────────────────────────── structured cabling
export type Route={path:Pt[];lengthM:number;trays:string[]};
const plen=(p:Pt[])=>p.slice(1).reduce((s,q,i)=>s+Math.abs(q[0]-p[i][0])+Math.abs(q[1]-p[i][1]),0);
/** Route between two rack slots (or panel ids = rack ids) along the row raceways and the hall spine raceway.
    Length adds two vertical drops (tray → patch panel), service loops (3 m per end) and 10 % slack. */
export function routeTrunk(m:DcModel,fromRack:string,toRack:string):Route|undefined{
 const a=slotOfRack(m,fromRack),b=slotOfRack(m,toRack);if(!a||!b)return;return routeSlots(a,b);
}
/** Route between two placed cabinet positions (built or planned). */
export function routeSlots(a:PlacedSlot,b:PlacedSlot):Route{
 const [ax]=centre(a.rect),[bx]=centre(b.rect),ay=fibreY(a.row),by=fibreY(b.row);
 let path:Pt[],trays:string[];
 if(a.row===b.row){path=[[ax,ay],[bx,by]];trays=[`tray-fibre-${a.row.id}`];}
 else{
  const spineA=a.hall.trays.find(t=>t.id===`tray-fibre-spine-${a.hall.id}`)?.path[0][0]??a.hall.x+WALL_M;
  if(a.hall===b.hall){path=[[ax,ay],[spineA,ay],[spineA,by],[bx,by]];trays=[`tray-fibre-${a.row.id}`,`tray-fibre-spine-${a.hall.id}`,`tray-fibre-${b.row.id}`];}
  else{const spineB=b.hall.trays.find(t=>t.id===`tray-fibre-spine-${b.hall.id}`)?.path[0][0]??b.hall.x+WALL_M,cy=a.hall.y+a.hall.d+1;
   path=[[ax,ay],[spineA,ay],[spineA,cy],[spineB,cy],[spineB,by],[bx,by]];trays=[`tray-fibre-${a.row.id}`,`tray-fibre-spine-${a.hall.id}`,`tray-fibre-spine-${b.hall.id}`,`tray-fibre-${b.row.id}`];}
 }
 const drop=(TRAY_HEIGHT_M-cabinetOf(a.slot).heightMm/1000)+(TRAY_HEIGHT_M-cabinetOf(b.slot).heightMm/1000)+2*1.5;
 return {path:path.map(([x,y])=>[r2(x),r2(y)] as Pt),lengthM:r1((plen(path)+drop+6)*1.1),trays:trays.filter(t=>[a.hall,b.hall].some(h=>h.trays.some(x=>x.id===t)))};
}
export type PlanLink={cableId:string;fromRack:string;toRack:string;fromDevice:string;toDevice:string;cableType:string;optic?:OpticSpec;fibre?:FibreType;connector:Connector|'twinax';fibres:number;lengthM:number;lossDb:number;budgetDb:number;reachM:number;problems:string[]};
export type PlanTrunk={id:string;from:string;to:string;fromName:string;toName:string;fibre:FibreType;fibreCount:number;fibresUsed:number;type:string;cassette:string;lengthM:number;lossDb:number;trays:string[];links:number;path:Pt[]};
export type FibrePlan={trunks:PlanTrunk[];links:PlanLink[];virtual:boolean};
const cableFibre=(c:Cable):FibreType|undefined=>{const t=c.type;if(!t)return c.media==='fiber'?'OM4':undefined;if(t==='os2-lc-lc'||t==='mpo12-os2')return 'OS2';if(t==='om4-lc-lc'||t==='mpo12-om4'||t==='mpo12-om4-apc')return 'OM4';};
function endOptic(d:Device|undefined,port:string):OpticSpec|undefined{
 if(!d)return;const k=portOptic(d,port);if(k==='empty')return;const rates=physicalPortForSlot(d,port)?.opticalRates;
 return opticForSim(k,rates&&!rates.includes(25)?10:25);
}
/** Virtual DC used when a board has no DC site (e.g. the planner board): one hall, rows from rack row letters. */
export function virtualModel(board:Board):DcModel{
 const rows=[...new Set(board.racks.map(r=>r.row??'A'))].sort(),perRow=Math.max(1,...rows.map(L=>board.racks.filter(r=>(r.row??'A')===L).length));
 const {site}=newDcSite('virtual',{rowsPerHall:Math.max(1,rows.length),racksPerRow:perRow,maxBoardRacks:0,id:'virtual'});const m=readDc(site)!;
 rows.forEach((L,i)=>{const row=m.halls[0].rows[i];const rs=board.racks.filter(r=>(r.row??'A')===L);row.racks.forEach((s,j)=>{s.rackId=rs[j]?.id??null;if(rs[j]&&rackStandard(rs[j])==='orv3')s.cabinet='ocp-orv3';});});
 return m;
}
/** Engine reach (m) of a direct-attach / active cable type: the QSFP_OPTICS DAC/AEC/AOC kind it carries; SFP28 DAC is the engine's 'DAC'. */
const attachKindReachM=(t:CableType):number|undefined=>{const k=QSFP_OPTIC_KEYS.find(k=>/^(DAC|AEC|AOC)\d/.test(k)&&QSFP_OPTICS[k].cable===t);return k?QSFP_OPTICS[k].reachM:/dac/.test(t)?opticReachOn('DAC'):undefined;};
/** Structured-cabling plan for the board's inter-rack links: one trunk per rack pair (MPO-12/24/48/144 sized to the fibres
    needed ×2 for growth), MPO-LC (or MPO-SN / pass-through) cassettes at each end, length via routeTrunk, and a loss budget per link. */
export function fibrePlan(board:Board,siteId?:string):FibrePlan{
 const site=siteId?dcSite(board,siteId):undefined,stored=readDc(site),known=stored&&board.racks.some(r=>slotOfRack(stored,r.id)),m=known?stored!:virtualModel(board);
 const dev=new Map(board.devices.map(d=>[d.id,d])),links:PlanLink[]=[],groups=new Map<string,PlanLink[]>();
 for(const c of board.cables){
  const A=dev.get(c.a.device),B=dev.get(c.b.device);if(!A||!B||!A.rack||!B.rack||A.rack===B.rack)continue;
  if(!slotOfRack(m,A.rack)||!slotOfRack(m,B.rack))continue;
  const [from,to]=A.rack<B.rack?[A.rack,B.rack]:[B.rack,A.rack],route=routeTrunk(m,from,to)!,manual=m.structuredCabling.trunks.find(t=>t.manual&&(t.from===from&&t.to===to||t.from===to&&t.to===from));
  const lengthM=manual?.lengthM??route.lengthM,t=c.type,material=t?CABLE_TYPES[t].material:c.media==='fiber'?'fiber':'copper';
  const oa=endOptic(A,c.a.port),ob=endOptic(B,c.b.port),optic=oa&&ob?(oa.speed<=ob.speed?oa:ob):oa??ob,problems:string[]=[];
  if(material==='copper'||/aoc/.test(t??'')){ // DAC / AOC (straight or breakout, e.g. qsfpdd-4x100g-aoc: factory-terminated, B4-4) / copper: point-to-point, no structured trunk
   /* DAC / AEC / AOC reach is the link engine's for this cable (hardware.cableReachM: the seated ends' QSFP_OPTICS.reachM), else
      the engine kind that cable type is (optics.ts, as dc/catalog reads it); copper patch keeps the 100 m channel (checker F2) */
   const reach=cableReachM(board,c)?.reachM??(t?attachKindReachM(t):undefined)??100;
   const direct=r1(Math.abs(centre(slotOfRack(m,A.rack)!.rect)[0]-centre(slotOfRack(m,B.rack)!.rect)[0])+Math.abs(centre(slotOfRack(m,A.rack)!.rect)[1]-centre(slotOfRack(m,B.rack)!.rect)[1])+2);
   if(direct>reach)problems.push(`${t??c.media} between ${A.name} and ${B.name} needs ≈${direct} m but reaches ${reach} m — use optics over structured fibre.`);
   links.push({cableId:c.id,fromRack:from,toRack:to,fromDevice:A.id,toDevice:B.id,cableType:t??c.media,connector:'twinax',fibres:0,lengthM:direct,lossDb:0,budgetDb:0,reachM:reach,problems});continue;
  }
  const fibre=cableFibre(c)??manual?.fibre??'OM4',parallel=optic?optic.connector.startsWith('MPO'):Boolean(t?.startsWith('mpo')),fibres=optic&&optic.connector!=='twinax'?(optic.connector==='MPO-16'?16:parallel?8:2):parallel?8:2;
  if(oa&&ob&&oa.key!==ob.key&&!(oa.simKey&&oa.simKey===ob.simKey)&&!(oa.reach===ob.reach&&oa.fibre===ob.fibre))problems.push(`Mismatched optics: ${oa.standard} ↔ ${ob.standard}.`);
  let budget=optic?.budgetDb??3,reach=optic?opticReach(optic,fibre):fibre==='OS2'?10000:400;
  if(optic){const fp=opticFibreProblem(optic,fibre);if(fp){problems.push(`${A.name}–${B.name}: ${fp}`);reach=0;}}
  const conn:Connector=optic&&optic.connector!=='twinax'?optic.connector:parallel?'MPO-12':'LC';
  if(optic&&!connectorFitsOptic(optic,conn))problems.push(`${optic.standard} does not mate with ${conn}.`);
  // Channel: patch cord → cassette (front LC / MPO) → trunk → cassette → patch cord.
  const mates=parallel?2:2,cassettes=parallel?0:2,mateDb=parallel?LOSS_DEFAULTS.mpoConnectorDb:LOSS_DEFAULTS.connectorDb;
  const lossDb=r2(lengthM/1000*FIBRES[fibre].dbPerKm+mates*mateDb+cassettes*LOSS_DEFAULTS.cassetteDb);
  if(optic&&lossDb>budget)problems.push(`${A.name}–${B.name}: channel loss ${lossDb} dB exceeds the ${optic.standard} budget ${budget} dB.`);
  if(optic&&reach>0&&lengthM>reach)problems.push(`${A.name}–${B.name}: ${lengthM} m exceeds ${optic.standard} reach on ${fibre} (${reach} m).`);
  const l:PlanLink={cableId:c.id,fromRack:from,toRack:to,fromDevice:A.id,toDevice:B.id,cableType:t??c.media,...(optic?{optic}:{}),fibre,connector:conn,fibres,lengthM,lossDb,budgetDb:budget,reachM:reach,problems};
  links.push(l);const g=`${from}|${to}|${fibre}`;groups.set(g,[...(groups.get(g)??[]),l]);
 }
 const name=(id:string)=>board.racks.find(r=>r.id===id)?.name??id;
 const trunks:PlanTrunk[]=[...groups.entries()].map(([g,ls])=>{
  const [from,to,fibre]=g.split('|') as [string,string,FibreType],used=ls.reduce((s,l)=>s+l.fibres,0),want=used*2;
  const size=([12,24,48,144,288] as const).find(n=>n>=want)??288,tr=TRUNKS.find(t=>t.fibre===fibre&&t.fibreCount===size)!,route=routeTrunk(m,from,to)!;
  const par=ls.some(l=>l.connector.startsWith('MPO')),sn=ls.some(l=>l.optic?.connector==='SN'||l.optic?.connector==='CS');
  const cas=CASSETTES.find(c=>c.fibre===fibre&&(par?c.front.startsWith('MPO'):sn?c.front==='SN':size>=24?c.rear==='MPO-24':c.rear==='MPO-12'&&c.front==='LC'))??CASSETTES[0];
  return {id:`trunk-${from}-${to}-${fibre}`.slice(0,90),from,to,fromName:name(from),toName:name(to),fibre,fibreCount:size,fibresUsed:used,type:tr.label,cassette:cas.label,lengthM:ls[0].lengthM,lossDb:Math.max(...ls.map(l=>l.lossDb)),trays:route.trays,links:ls.length,path:route.path};
 });
 return {trunks,links,virtual:!known};
}
/** Persist the auto fibre plan into the site's structured cabling (manual trunks are kept). */
export function autoRouteTrunks(board:Board,siteId:string):Board{
 const plan=fibrePlan(board,siteId);
 return withDc(board,siteId,m=>{
  const manual=m.structuredCabling.trunks.filter(t=>t.manual);
  m.structuredCabling.trunks=[...manual,...plan.trunks.filter(t=>!manual.some(x=>x.from===t.from&&x.to===t.to)).map(t=>({id:t.id,from:t.from,to:t.to,type:t.type,fibreCount:t.fibreCount,fibre:t.fibre,lengthM:t.lengthM,trays:t.trays,cassette:t.cassette}))];
  const racks=new Set(plan.trunks.flatMap(t=>[t.from,t.to]));
  m.structuredCabling.panels=[...racks].map(r=>({id:`panel-${r}`.slice(0,90),rackId:r,enclosure:plan.trunks.filter(t=>t.from===r||t.to===r).length>4?'enc-2u':'enc-1u',cassettes:plan.trunks.filter(t=>t.from===r||t.to===r).map(t=>t.cassette)}));
 });
}
const TRUNK_OD:Record<number,number>={12:3,24:3.8,48:6.5,72:7.5,96:8.5,144:10.5,288:14.5};

// ───────────────────────────── calculator
export type RackCalc={slotId:string;rackId:string|null;label:string;hallId:string;row:string;kW:number;/** Draw at 100 % utilisation (sizing value for rack PDUs). */peakKW:number;designKW:number;uUsed:number;uTotal:number;feedA:string;feedB:string|null;
 feedAPct:number;feedBPct:number;rackPduKW:number;inletC:number;risk:'ok'|'watch'|'high';weightKg:number;/** How weightKg was derived: datasheet weights for every device, some, none (per-U estimates), or design load (no devices). */weightSource:'datasheet'|'mixed'|'estimate'|'design';floorKgM2:number;cooling:RackCooling;rect:Rect};
export type FeedCalc={id:string;side:'A'|'B';model:string;capacityKW:number;normalKW:number;failoverKW:number;normalPct:number;failoverPct:number};
export type TrayCalc={id:string;kind:TrayKind;fillPct:number;trunks:number};
export type DcCalc={itLoadKW:number;designKW:number;sizingKW:number;perRackKW:number;pue:number;facilityKW:number;coolingKW:number;coolingTons:number;crahCapacityKW:number;crahNeeded:number;crahInstalled:number;
 airflowCFM:[number,number];ups:{model:string;unitKW:number;needed:number;installed:number;installedKVA:number;requiredKVA:number;runtimeMin:number;battery:string};
 generator:{model:string;unitKW:number;needed:number;installed:number;loadKW:number;fuelHours:number};chiller:{model:string;tons:number;installed:number;needed:number};
 feeds:FeedCalc[];racks:RackCalc[];trays:TrayCalc[];fibre:FibrePlan;uUsed:number;uTotal:number;uPct:number;maxFloorKgM2:number;floorLimitKgM2:number;topology:Topology};
const DEVICE_KG_PER_U:Record<string,number>={server:14,switch:7,router:9,firewall:7,patch:2,power:22};
/** Device weight: the datasheet weight (loaded if published) of its exact model in src/specs, else a per-U estimate by kind. */
export function deviceWeight(d:Device):{kg:number;source:'datasheet'|'estimate'}{
 const sp=(SPECS as Record<string,{weightKg?:number;weightKgLoaded?:number}>)[String(d.reference??d.modelKey??'')],w=sp?.weightKgLoaded??sp?.weightKg;
 return w&&w>0?{kg:w,source:'datasheet'}:{kg:(DEVICE_KG_PER_U[d.kind]??8)*Math.max(1,deviceUnits(d)),source:'estimate'};
}
const deviceKg=(d:Device)=>deviceWeight(d).kg;
/** Cabling + rack PDU allowance (kg): patch cords ≈ 0.25 kg per corded port, a 10 kg trunk/panel bundle, 9 kg per 0U rack PDU (ServerTech PRO3X class). */
export function cablingAllowanceKg(board:Board,rackId:string|null,pdus:number):number{
 if(!rackId)return 10+pdus*9;const ids=new Set(board.devices.filter(d=>d.rack===rackId).map(d=>d.id)),cords=board.cables.filter(c=>ids.has(c.a.device)||ids.has(c.b.device)).length;
 return Math.round(10+cords*.25+pdus*9);
}
/** Install count per topology for `n` units needed. */
export const unitsFor=(n:number,t:Topology)=>t==='N'?n:t==='N+1'?n+1:t==='2N'?2*n:2*n+2;
/** Board revision signature for caches: changes whenever a device, rack, cord or the DC model changes — including in-place
    edits of the fields the DC maths reads (tests and engines edit boards in place; the UI replaces them). */
export function boardSig(board:Board):string{
 let s=`${board.racks.length}|${board.cables.length}|${(board.serviceCables??[]).length}|`;
 for(const r of board.racks)s+=`${r.id}:${r.units}:${r.blanking}:${r.site};`;
 for(const d of board.devices)s+=`${d.id}:${d.rack}:${d.unit}:${d.power}:${d.modelKey}:${d.reference}:${d.zeroU?.side}:${d.pulledFan}:${d.psus}:${d.hw?JSON.stringify(d.hw):''};`;
 return s;
}
/** Cheap layout/design signature of a DC model (catches in-place edits of rows, cabinets, design load, feeds and plant). */
function modelSig(m:DcModel):string{let s=`${m.electrical.topology}|${m.electrical.ups.model}${m.electrical.ups.count}${m.electrical.ups.modules}|${m.electrical.generator.count}|${m.mechanical.chiller.count}|${m.mechanical.economiser}|${m.structuredCabling.trunks.length}|${m.facility?.tier}|`;
 for(const h of m.halls){s+=`${h.id}${h.x},${h.y},${h.w},${h.d},${h.containment},${h.coolingType},${h.raisedFloorMm},${h.crah.length},${h.pdus.length},${(h.cdus??[]).length},${h.trays.length};`;for(const r of h.rows){s+=`${r.x},${r.y},${r.facing}:`;for(const x of r.racks)s+=`${x.cabinet},${x.rackId},${x.kWDesign},${x.cooling},${x.powerFeedA},${x.powerFeedB},${x.pdus},${x.blanking},${x.orientation};`;}}
 return s;}
const calcCache=new WeakMap<Board,Map<string,{sig:string;dc:unknown;dcJson:string;v:DcCalc|undefined}>>();
export function calc(board:Board,site:Site|string,o:{traffic?:number}={}):DcCalc|undefined{
 const s=typeof site==='string'?dcSite(board,site):site,key=`${s?.id}|${o.traffic??''}`,sig=boardSig(board);let mm=calcCache.get(board);if(!mm)calcCache.set(board,mm=new Map());
 const m=readDc(s),msig=m?modelSig(m):'',c=mm.get(key);if(c&&c.sig===sig&&c.dc===s?.dc&&c.dcJson===msig)return c.v;
 const v=withBoardCache(board,()=>calcCore(board,site,o));mm.set(key,{sig,dc:s?.dc,dcJson:msig,v});return v;
}
function calcCore(board:Board,site:Site|string,o:{traffic?:number}={}):DcCalc|undefined{
 const s=typeof site==='string'?dcSite(board,site):site,m=readDc(s);if(!s||!m)return;
 const traffic=o.traffic??.5,topology=m.electrical.topology,tp=TOPOLOGIES[topology],racks:RackCalc[]=[];
 const slots=allSlots(m),feedLoad=new Map<string,{normal:number;fail:number}>();
 for(const p of slots){
  const r=p.slot.rackId?board.racks.find(x=>x.id===p.slot.rackId):undefined,devs=r?board.devices.filter(d=>d.rack===r.id&&deviceUnits(d)>0):[];
  const kW=r?r2(rackPower(board,r.id,{traffic}).drawW/1000):0,peakKW=r&&devs.length?r2(rackPower(board,r.id,{traffic:1}).drawW/1000):0,load=Math.max(kW,p.slot.kWDesign);
  const cab=cabinetOf(p.slot),uTotal=r?.units??Math.min(RACK_U_MAX,cab.units),uUsed=devs.reduce((a,d)=>a+deviceUnits(d),0);
  const realP=devs.filter(isPdu),realA=realP.filter(x=>pduFeed(x)==='A'),pdu0=RACK_PDUS[p.slot.rackPdu??'apc-ap8941']??RACK_PDUS['apc-ap8941'],pdu={...pdu0,kW:realP.length?Math.round((realA.length?realA:realP).reduce((t,x)=>t+(PDU_MODELS[x.modelKey??'']?.inputW??0),0)/100)/10:Math.round(pdu0.kW*pdusPerSide(p.slot)*10)/10},dual=Boolean(p.slot.powerFeedB);
  for(const [id,share,fail] of [[p.slot.powerFeedA,dual?.5:1,1],...(dual?[[p.slot.powerFeedB!,.5,1] as const]:[])] as [string,number,number][]){const f=feedLoad.get(id)??{normal:0,fail:0};f.normal+=load*share;f.fail+=load*fail;feedLoad.set(id,f);}
  const cooling=slotCooling(p.slot,devs),maxAir=COOLING_TYPES[p.hall.coolingType].maxRackKW;
  let inlet=r?rackThermal(board,r.id,{traffic,supplyC:p.hall.supplyC??22}).inletC:(p.hall.supplyC??22);
  if(p.slot.orientation==='front-hot')inlet+=8;
  if(p.hall.containment==='none'&&load>5)inlet+=Math.min(6,(load-5)*.5);
  if(cooling==='air'&&load>maxAir)inlet+=Math.min(10,(load-maxAir)*.6);
  if((p.slot.blanking===false||r?.blanking===false)&&p.hall.containment!=='none')inlet+=1.5;
  inlet=r1(inlet);
  const realPdus=devs.filter(isPdu).length,ws=devs.filter(d=>!isPdu(d)).map(deviceWeight),weightSource:RackCalc['weightSource']=!devs.length?'design':ws.every(w=>w.source==='datasheet')?'datasheet':ws.some(w=>w.source==='datasheet')?'mixed':'estimate';
  const weightKg=Math.round(cab.weightKg+ws.reduce((a,w)=>a+w.kg,0)+realPdus*9+cablingAllowanceKg(board,p.slot.rackId,realPdus?0:2*pdusPerSide(p.slot))+(devs.length||cab.weightKg>600?0:load*25)),floor=Math.round(weightKg/((cab.widthMm/1000)*(cab.depthMm/1000)));
  racks.push({slotId:p.slot.id,rackId:p.slot.rackId,label:p.slot.label??p.slot.id,hallId:p.hall.id,row:p.row.name,kW,peakKW,designKW:p.slot.kWDesign,uUsed,uTotal,feedA:p.slot.powerFeedA,feedB:p.slot.powerFeedB,
   feedAPct:Math.round(load*(dual?.5:1)/pdu.kW*100),feedBPct:dual?Math.round(load*.5/pdu.kW*100):0,rackPduKW:pdu.kW,inletC:inlet,risk:inlet>ASHRAE.classes.A1.maxC?'high':inlet>ASHRAE.recommended.maxC?'watch':'ok',weightKg,weightSource,floorKgM2:floor,cooling,rect:p.rect});
 }
 const itLoadKW=r1(racks.reduce((a,x)=>a+x.kW,0)),designKW=r1(racks.reduce((a,x)=>a+x.designKW,0)),sizingKW=r1(racks.reduce((a,x)=>a+Math.max(x.kW,x.designKW),0));
 const feeds:FeedCalc[]=m.halls.flatMap(h=>h.pdus.map(p=>{const d=DISTRIBUTION.find(x=>x.key===p.model)??DISTRIBUTION[0],cap=r1(d.kva*.9),f=feedLoad.get(p.id)??{normal:0,fail:0};
  return {id:p.id,side:p.side,model:d.label,capacityKW:cap,normalKW:r1(f.normal),failoverKW:r1(f.fail),normalPct:Math.round(f.normal/cap*100),failoverPct:Math.round(f.fail/cap*100)};}));
 // PUE: midpoint of the cooling type's range, adjusted by economiser hours and containment; plus UPS/distribution losses.
 const ct=m.halls[0]?.coolingType??'crah-slab',[lo,hi]=COOLING_TYPES[ct].pue,eco=ECONOMISERS.find(e=>e.key===m.mechanical.economiser)?.freeHoursPct??0;
 const uncontained=m.halls.some(h=>h.containment==='none')?.08:0,upsSpec=UPS_UNITS.find(u=>u.key===m.electrical.ups.model)??UPS_UNITS[0];
 const pue=r2(Math.min(2,Math.max(1.03,(lo+hi)/2-(hi-lo)*eco/100*.8+uncontained+(1-upsSpec.efficiency)*1.5)));
 const facilityKW=r1(sizingKW*pue),coolingKW=r1(sizingKW*1.05),coolingTons=r1(coolingKW/KW_PER_TON);
 const airKW=racks.reduce((a,x)=>a+Math.max(x.kW,x.designKW)*(x.cooling==='dlc'?.15:x.cooling==='immersion'?.03:x.cooling==='rdhx'?.1:1),0);
 const crahCapacityKW=m.halls.reduce((a,h)=>a+h.crah.reduce((t,c)=>t+c.kW,0),0),crahInstalled=m.halls.reduce((a,h)=>a+h.crah.length,0),crahUnit=Math.max(1,...m.halls.flatMap(h=>h.crah.map(c=>c.kW)));
 const crahNeeded=Math.ceil(airKW/crahUnit);
 // UPS: modules needed for the critical load, installed per topology; runtime scales ~ (rated/load)^1.15 with the batteries of the active side.
 const unitKW=upsUnitKW(m.electrical),needed=Math.max(1,Math.ceil(sizingKW/unitKW)),installed=m.electrical.ups.count,active=tp.multiplier===2?Math.floor(installed/2):installed;
 const runtimeMin=r1(sizingKW>0?upsSpec.runtimeMin*Math.pow(Math.max(.05,active*unitKW/sizingKW),1.15):upsSpec.runtimeMin);
 const gen=GENERATORS.find(g=>g.key===m.electrical.generator.model)??GENERATORS[0],genLoad=r1(facilityKW),genNeeded=Math.max(1,Math.ceil(genLoad/gen.kW)),genActive=Math.max(1,tp.multiplier===2?Math.floor(m.electrical.generator.count/2):m.electrical.generator.count);
 const frac=Math.min(1,genLoad/(genActive*gen.kW)),fuelHours=r1(gen.tankL/(gen.burnLph*(.25+.75*frac)));
 const ch=CHILLERS.find(c=>c.key===m.mechanical.chiller.model)??CHILLERS[0];
 // Tray fill: baseline + trunk cross-sections routed through it.
 const fibre=fibrePlan(board,s.id),trays:TrayCalc[]=m.halls.flatMap(h=>h.trays.map(t=>{const ts=fibre.trunks.filter(x=>x.trays.includes(t.id)),area=ts.reduce((a,x)=>a+Math.PI*(TRUNK_OD[x.fibreCount]??6)**2/4,0),cap=t.widthMm*(t.kind==='basket'?54:100);
  return {id:t.id,kind:t.kind,fillPct:r1(t.fillPct+area/cap*100),trunks:ts.length};}));
 const uUsed=racks.reduce((a,x)=>a+x.uUsed,0),uTotal=racks.filter(x=>x.rackId).reduce((a,x)=>a+x.uTotal,0);
 return {itLoadKW,designKW,sizingKW,perRackKW:racks.length?r2(sizingKW/racks.length):0,pue,facilityKW,coolingKW,coolingTons,crahCapacityKW,crahNeeded,crahInstalled,
  airflowCFM:[Math.round(airKW*CFM_PER_KW[0]),Math.round(airKW*CFM_PER_KW[1])],
  ups:{model:`${upsSpec.vendor} ${m.electrical.ups.modules&&upsSpec.moduleKva?upsSpec.model.replace(/\s*\([^)]*modules\)/,''):upsSpec.model}${m.electrical.ups.modules&&upsSpec.moduleKva?` (${m.electrical.ups.modules} × ${upsSpec.moduleKva} kW modules)`:''}`,unitKW,needed,installed,installedKVA:Math.round(installed*unitKW*upsSpec.kva/upsSpec.kW),requiredKVA:Math.round(sizingKW/.95),runtimeMin,battery:upsSpec.battery},
  generator:{model:`${gen.vendor} ${gen.model}`,unitKW:gen.kW,needed:genNeeded,installed:m.electrical.generator.count,loadKW:genLoad,fuelHours},
  chiller:{model:ch.label,tons:ch.tons,installed:m.mechanical.chiller.count,needed:Math.max(1,Math.ceil(coolingTons/ch.tons))},
  feeds,racks,trays,fibre,uUsed,uTotal,uPct:uTotal?Math.round(uUsed/uTotal*100):0,maxFloorKgM2:Math.max(0,...racks.map(x=>x.floorKgM2)),floorLimitKgM2:m.halls.some(h=>h.raisedFloorMm)?1220:2440,topology};
}
/** Re-size the whole plant to the current load, topology and Tier: UPS and generator counts (upsizing the module when the
    count would exceed 8), chillers N+1, floor PDUs per side (each ≤ 80 % on failover), CRAH/in-row units to the Tier's
    cooling redundancy (placed collision-free on the walls). Called after every structural change. */
export function resizePlant(board:Board,siteId:string):Board{
 const c0=calc(board,siteId);if(!c0)return board;
 let b=withDc(board,siteId,m=>{const t=m.electrical.topology,dual=TOPOLOGIES[t].feeds===2;
  for(const h of m.halls){if(!dual)h.pdus=h.pdus.filter(p=>p.side==='A'||p.kind==='rpp');sizeFloorPdus(h,dual);}
  const big=(list:{key:string;kW:number}[],cur:string,need:number)=>{const sorted=[...list].sort((x,y)=>x.kW-y.kW),now=list.find(x=>x.key===cur)??sorted[0];if(Math.ceil(need/now.kW)<=4)return now;return sorted.find(x=>Math.ceil(need/x.kW)<=4)??sorted.at(-1)!;};
  const pu=pickUps(c0.sizingKW),gen=big(GENERATORS,m.electrical.generator.model,c0.facilityKW);
  m.electrical.ups.model=pu.model;if(pu.modules)m.electrical.ups.modules=pu.modules;else delete m.electrical.ups.modules;m.electrical.generator.model=gen.key;
  m.electrical.ups.count=unitsFor(pu.framesPerSide,t);m.electrical.generator.count=unitsFor(Math.max(1,Math.ceil(c0.facilityKW/gen.kW)),t);
  const ch=[...CHILLERS].sort((x,y)=>x.tons-y.tons).find(x=>Math.ceil(c0.coolingTons/x.tons)<=4)??CHILLERS.find(x=>x.tons===Math.max(...CHILLERS.map(y=>y.tons)))!;
  m.mechanical.chiller.model=ch.key;m.mechanical.chiller.count=unitsFor(Math.max(1,Math.ceil(c0.coolingTons/ch.tons)),t==='N'?'N':'N+1');m.mechanical.towers=Math.max(m.mechanical.towers,m.mechanical.chiller.count);
  m.electrical.transformers=Math.max(2,unitsFor(Math.ceil(c0.facilityKW/2500),t==='N'?'N':'2N'));});
 // cooling units to the Tier's redundancy (default N+1)
 const m=readDc(dcSite(b,siteId))!,tier=m.facility?.tier??defaultTier(m.electrical.topology),level=TIERS[tier].cooling,c=calc(b,siteId)!;
 for(const h of m.halls){const unit=h.crah[0];if(!unit)continue;const air=c.racks.filter(r=>r.hallId===h.id).reduce((a,r)=>a+Math.max(r.kW,r.designKW)*(r.cooling==='air'?1:r.cooling==='dlc'?.15:r.cooling==='immersion'?.03:.1),0);
  // try the current unit, then larger units (more kW per metre of wall) until the Tier's redundancy fits on the walls
  const models=[unit.model,...['liebert-pex4-100','stulz-cybercool-200','fanwall-400'].filter(k=>k!==unit.model&&(COOLING_UNITS[k]?.kW??0)>(COOLING_UNITS[unit.model]?.kW??0))];
  for(const [mi,model] of models.entries()){const kw=COOLING_UNITS[model]?.kW??unit.kW,n=Math.max(1,Math.ceil(air/kw)),want=level==='2N'?2*n:level==='N+1'?n+1:n;
   let trial=mi===0?b:withDc(b,siteId,mm=>{mm.halls.find(x=>x.id===h.id)!.crah=[];});
   let have=readDc(dcSite(trial,siteId))!.halls.find(x=>x.id===h.id)!.crah.length,guard=0;
   while(have<want&&guard++<60){const k=have,north=k%2===0,pt:Pt=[h.x+2+((Math.floor(k/2)*3.1)%Math.max(3,h.w-4)),north?h.y+.6:h.y+h.d-.6];const r=placeUnit(trial,siteId,h.id,'crah',pt,model);if(!r.ok)break;trial=r.board;have++;}
   if(have>=want||mi===models.length-1){b=trial;break;}}}
 return b;
}
/** Change the power topology (A/B feeds) and re-size the plant. */
/** Perforated tiles in front of each cabinet (raised floor): their open area caps the cold air a rack can draw. */
export const perfTilesOf=(h:Pick<DcHall,'perfTiles'|'raisedFloorMm'>)=>h.raisedFloorMm?{openPct:h.perfTiles?.openPct??56,perRack:h.perfTiles?.perRack??1}:undefined;
export const tileCfmPerRack=(h:Pick<DcHall,'perfTiles'|'raisedFloorMm'>):number|undefined=>{const t=perfTilesOf(h);return t?TILE_AIRFLOW[t.openPct].cfm*t.perRack:undefined;};
export function setPerfTiles(board:Board,siteId:string,hallId:string,t:{openPct:PerfOpenPct;perRack:number}):Board{
 return withDc(board,siteId,m=>{const h=m.halls.find(x=>x.id===hallId);if(h&&h.raisedFloorMm)h.perfTiles={openPct:t.openPct,perRack:Math.max(0,Math.min(4,Math.round(t.perRack)))};});
}
/** Change a hall's cooling type. Choosing "CRAH + raised floor" gives the hall a 600 mm raised floor (if it had none)
    with the default cold-aisle grates; leaving it removes the floor and its tiles. */
export function setHallCooling(board:Board,siteId:string,hallId:string,coolingType:CoolingType):Board{
 return withDc(board,siteId,m=>{const h=m.halls.find(x=>x.id===hallId);if(!h)return;h.coolingType=coolingType;
  if(coolingType==='crah-raised-floor'){if(!h.raisedFloorMm)h.raisedFloorMm=600;}else{delete h.raisedFloorMm;delete h.perfTiles;}});
}
export function setRedundancy(board:Board,siteId:string,topology:Topology):Board{
 const b=withDc(board,siteId,(m)=>{m.electrical.topology=topology;const dual=TOPOLOGIES[topology].feeds===2;
  for(const h of m.halls){if(dual&&!h.pdus.some(p=>p.side==='B'))h.pdus.push({id:`${h.id}-pdu-b`,model:'pdu-300',side:'B',x:h.x+h.w-1.2,y:h.y+h.d/2-.6,kind:'pdu'});
   if(!dual)h.pdus=h.pdus.filter(p=>p.side==='A');
   for(const r of h.rows)for(const s of r.racks)s.powerFeedB=dual?h.pdus.find(p=>p.side==='B')!.id:null;}});
 return resizePlant(b,siteId);
}

// ───────────────────────────── issues
export type DcIssue={id:string;severity:'error'|'warn'|'info';category:'power'|'cooling'|'cabling'|'space'|'structure'|'security';title:string;detail:string;target?:{rackId?:string;slotId?:string;trayId?:string;cableId?:string;feedId?:string};
 /** Grouped issues: every affected rack/slot (the first is also `target`). */targets?:{slotId?:string;rackId?:string;label:string}[];group?:string;item?:string};

const GROUPS:Record<string,{title:(n:number,first:DcIssue)=>string;note:(first:DcIssue)=>string}>={
 'feed-fail-crit':{title:n=>`${n} floor PDUs cannot carry the load if the other side fails`,note:()=>'Each side must take 100 % of its racks on failover: add PDUs per side or rebalance racks.'},
 'feed-fail-warn':{title:n=>`${n} floor PDUs above 80 % on failover`,note:()=>'Above 80 % continuous on failover leaves no headroom (breakers are rated for 80 % continuous).'},
 rpdu:{title:n=>`${n} racks overload their rack PDUs (> 80 %)`,note:()=>'Choose higher-amp or 3-phase rack PDUs (e.g. Server Technology PRO3X 60 A) or spread the load.'},
 'rpdu-fail':{title:n=>`${n} racks: rack PDU capacity below load`,note:()=>'Each side must carry the whole rack on failover: add PDUs per side (415 V 3Φ 60 A × N) or use power shelves / busway tap-offs.'},
 air:{title:(n,f)=>`${n} racks beyond air cooling (${/≈(\d+) kW/.exec(f.detail)?.[0]??'> 15 kW'}/rack)`,note:f=>f.detail},
 inlet:{title:n=>`${n} racks with inlet above the ASHRAE recommended 27 °C`,note:f=>f.detail},
 orient:{title:n=>`${n} cabinets face the hot aisle`,note:f=>f.detail},
 blank:{title:n=>`${n} racks missing blanking panels in a contained aisle`,note:()=>'Open U let hot air short-circuit the containment: fit 1U blanking panels.'},
 load:{title:n=>`${n} racks exceed their cabinet static rating`,note:()=>'Move heavy gear or choose a cabinet with a higher static load rating.'},
 floor:{title:n=>`${n} racks exceed the floor loading`,note:f=>f.detail},
 tiles:{title:n=>`${n} racks: perforated tiles deliver less air than the rack draws`,note:f=>f.detail},
 hot:{title:n=>`${n} hot spots (≥ 2× the hall average)`,note:f=>f.detail},
 'liq-nocdu':{title:n=>`${n} liquid racks without a CDU`,note:f=>f.detail},
 'liq-air':{title:n=>`${n} liquid racks with residual air heat above the air limit`,note:f=>f.detail.replace(/^.*?% of a/,'Part of a')},
 tia569:{title:n=>`${n} trays above the 40 % TIA-569 design fill`,note:f=>f.detail},
 panel:{title:n=>`${n} racks: no rack space for patch panels`,note:()=>'Free 1–2 U or use 0U / rear-mounted panels.'},
};
/** Collapse per-rack issues of the same kind into one issue that lists every affected rack. */
export function groupIssues(list:DcIssue[]):DcIssue[]{
 const out:DcIssue[]=[],seen=new Map<string,DcIssue[]>();
 for(const i of list){if(!i.group){out.push(i);continue;}const k=i.group;if(!seen.has(k)){seen.set(k,[]);out.push({...i,id:`group-${k}`});}seen.get(k)!.push(i);}
 return out.map(i=>{if(!i.id.startsWith('group-'))return i;const g=seen.get(i.group!)!;if(g.length===1)return {...g[0],targets:[{...g[0].target,label:g[0].item??''}]};
  const sev=g.some(x=>x.severity==='error')?'error':g.some(x=>x.severity==='warn')?'warn':'info',T=GROUPS[i.group!];
  return {...i,severity:sev,title:T.title(g.length,g[0]),detail:`${T.note(g[0])} ${i.group!.startsWith('feed')?'Feeds':'Racks'}: ${g.slice(0,24).map(x=>x.item).join(', ')}${g.length>24?` … +${g.length-24} more`:''}.`,targets:g.map(x=>({...x.target,label:x.item??''}))};});
}
export function issues(board:Board,site:Site|string,pre?:DcCalc,o:{grouped?:boolean}={}):DcIssue[]{
 const s=typeof site==='string'?dcSite(board,site):site,m=readDc(s),c=pre??(s?calc(board,s):undefined);if(!s||!m||!c)return [];
 const out:DcIssue[]=[],add=(i:DcIssue)=>out.push(i),tp=TOPOLOGIES[c.topology];
 for(const f of c.feeds){
  if(f.normalPct>80)add({id:`feed-${f.id}`,severity:'error',category:'power',title:`${labelOf(m,f.id)} overloaded (${f.normalPct} %)`,detail:`${f.normalKW} kW on ${f.capacityKW} kW: keep normal load under 80 % of rating.`,target:{feedId:f.id}});
  else if(tp.feeds===2&&f.failoverPct>=80)add({id:`feed-fail-${f.id}`,group:f.failoverPct>=100?'feed-fail-crit':'feed-fail-warn',item:`${labelOf(m,f.id)} · ${f.failoverPct} %`,severity:f.failoverPct>=100?'error':'warn',category:'power',title:f.failoverPct>=100?`Feed ${f.side} cannot carry the load if the other side fails`:`Feed ${f.side} at ${f.failoverPct} % on failover`,detail:`On failover ${f.id} would carry ${f.failoverKW} kW = ${f.failoverPct} % of ${f.capacityKW} kW. ${f.failoverPct>=100?`${c.topology} needs each side able to take 100 %.`:'Above 80 % continuous on failover leaves no headroom (breakers are rated for 80 % continuous).'}`,target:{feedId:f.id}});
 }
 if(tp.feeds===2){const noB=c.racks.filter(r=>!r.feedB);if(noB.length)add({id:'no-b-feed',severity:'error',category:'power',title:`${noB.length} rack(s) have no B feed under ${c.topology}`,detail:`${noB.slice(0,6).map(r=>r.label).join(', ')} — single-corded racks break the ${c.topology} promise.`,target:{slotId:noB[0].slotId}});}
 if(c.ups.installed<unitsFor(c.ups.needed,c.topology))add({id:'ups-redundancy',severity:'error',category:'power',title:`UPS below ${c.topology}`,detail:`${c.ups.needed} × ${c.ups.unitKW} kW needed for ${c.sizingKW} kW; ${c.topology} wants ${unitsFor(c.ups.needed,c.topology)}, ${c.ups.installed} installed.`});
 if(c.generator.installed<unitsFor(c.generator.needed,c.topology))add({id:'gen-redundancy',severity:'error',category:'power',title:`Generators below ${c.topology}`,detail:`${c.generator.needed} × ${c.generator.unitKW} kW needed for ${c.generator.loadKW} kW facility load; ${unitsFor(c.generator.needed,c.topology)} required, ${c.generator.installed} installed.`});
 if(c.ups.runtimeMin<5)add({id:'ups-runtime',severity:'warn',category:'power',title:`UPS runtime ${c.ups.runtimeMin} min`,detail:'Under 5 min leaves little margin for generator start + transfer retries (typical design 5–10 min).'});
 if(c.generator.fuelHours<24)add({id:'fuel',severity:'warn',category:'power',title:`Generator fuel ${c.generator.fuelHours} h`,detail:'Most designs keep ≥ 24–48 h on site at full load (Tier III/IV often 12 h minimum + refuel contract).'});
 for(const r of c.racks){
  const load=Math.max(r.kW,r.designKW),peak=Math.max(load,r.peakKW);
  if(r.feedAPct>80||r.feedBPct>80)add({id:`rpdu-${r.slotId}`,group:'rpdu',item:`${r.label} · ${Math.max(r.feedAPct,r.feedBPct)} %`,severity:'error',category:'power',title:`Rack ${r.label} PDU at ${Math.max(r.feedAPct,r.feedBPct)} %`,detail:`${load} kW per rack on ${r.rackPduKW} kW rack PDUs${r.feedB?' (A/B share)':''}. ${r.feedB&&load>r.rackPduKW?'One PDU cannot carry the rack alone on failover.':'Choose a higher-amp or 3-phase PDU.'}`,target:{slotId:r.slotId,...(r.rackId?{rackId:r.rackId}:{})}});
  if(peak>r.rackPduKW/.8+1e-6||load>r.rackPduKW)add({id:`rpdu-fail-${r.slotId}`,group:'rpdu-fail',item:`${r.label} · ${peak} kW on ${r.rackPduKW} kW`,severity:'error',category:'power',title:`Rack ${r.label}: rack PDU capacity ${r.rackPduKW} kW < ${peak>load?'peak ':''}load ${peak} kW`,detail:`${r.feedB?'Each side must carry the whole rack on failover':'The rack PDUs cannot carry the load'}: add PDUs per side (e.g. 4 × 415 V 3Φ 60 A for a 135 kW rack) or feed it from power shelves / busway tap-offs.`,target:{slotId:r.slotId,...(r.rackId?{rackId:r.rackId}:{})}});
  const p=allSlots(m).find(x=>x.slot.id===r.slotId)!,maxAir=COOLING_TYPES[p.hall.coolingType].maxRackKW;
  if(r.cooling==='air'&&load>maxAir)add({id:`air-${r.slotId}`,group:'air',item:`${r.label} · ${load} kW`,severity:'error',category:'cooling',title:`Rack ${r.label} ${load} kW is beyond air cooling (${maxAir} kW)`,detail:`${COOLING_TYPES[p.hall.coolingType].label} handles ≈${maxAir} kW/rack. Next steps: ${coolingLadder(maxAir)}.`,target:{slotId:r.slotId,...(r.rackId?{rackId:r.rackId}:{})}});
  if(r.risk!=='ok')add({id:`inlet-${r.slotId}`,group:'inlet',item:`${r.label} · ${r.inletC} °C`,severity:r.risk==='high'?'error':'warn',category:'cooling',title:`Rack ${r.label} inlet ${r.inletC} °C`,detail:`ASHRAE recommended ${ASHRAE.recommended.minC}–${ASHRAE.recommended.maxC} °C; A1 allowable to ${ASHRAE.classes.A1.maxC} °C.`,target:{slotId:r.slotId,...(r.rackId?{rackId:r.rackId}:{})}});
  if(p.slot.orientation==='front-hot')add({id:`orient-${r.slotId}`,group:'orient',item:r.label,severity:'error',category:'cooling',title:`Rack ${r.label} faces the hot aisle`,detail:'Its intake draws exhaust air. Turn the cabinet so the front faces the cold aisle.',target:{slotId:r.slotId,...(r.rackId?{rackId:r.rackId}:{})}});
  const rack=r.rackId?board.racks.find(x=>x.id===r.rackId):undefined;
  if(p.hall.containment!=='none'&&(rack?.blanking===false||p.slot.blanking===false)&&r.uUsed<r.uTotal)add({id:`blank-${r.slotId}`,group:'blank',item:`${r.label} · ${r.uTotal-r.uUsed} U open`,severity:'warn',category:'cooling',title:`Rack ${r.label}: missing blanking panels in a contained aisle`,detail:`${r.uTotal-r.uUsed} open U let hot air short-circuit the ${p.hall.containment}-aisle containment.`,target:{slotId:r.slotId,...(r.rackId?{rackId:r.rackId}:{})}});
  if(r.weightKg>cabinetOf(p.slot).staticKg)add({id:`load-${r.slotId}`,group:'load',item:`${r.label} · ${r.weightKg} kg`,severity:'error',category:'structure',title:`Rack ${r.label} exceeds cabinet static rating`,detail:`${r.weightKg} kg > ${cabinetOf(p.slot).staticKg} kg.`,target:{slotId:r.slotId}});
  {const h=m.halls.find(x=>x.id===r.hallId),tc=h?tileCfmPerRack(h):undefined,kw=Math.max(r.kW,r.designKW),need=Math.round(kw*140*(r.cooling==='air'?1:r.cooling==='rdhx'?.1:.15));if(h&&tc!==undefined&&kw>.05&&need>tc){const t=perfTilesOf(h)!;add({id:`tiles-${r.slotId}`,group:'tiles',item:`${r.label} · needs ${need} CFM, tiles ${tc} CFM`,severity:'warn',category:'cooling',title:`Rack ${r.label}: tile airflow ${tc} CFM < ${need} CFM needed`,detail:`${t.perRack} × ${TILE_AIRFLOW[t.openPct].label} in front of the cabinet. The shortfall is pulled over the top from the hot aisle. Use 56 % grates, add tiles in the cold aisle, or contain the aisle.`});}}
  if(r.floorKgM2>c.floorLimitKgM2)add({id:`floor-${r.slotId}`,group:'floor',item:`${r.label} · ${r.floorKgM2} kg/m²`,severity:'warn',category:'structure',title:`Rack ${r.label} floor load ${r.floorKgM2} kg/m²`,detail:`Above the ${c.floorLimitKgM2} kg/m² ${m.halls.some(h=>h.raisedFloorMm)?'raised-floor':'slab'} rating — spread load or use plinths.`,target:{slotId:r.slotId}});
 }
 // hot spots: racks ≥ 2× the hall average and > 10 kW
 for(const h of m.halls){const rs=c.racks.filter(r=>r.hallId===h.id),avg=rs.reduce((a,r)=>a+Math.max(r.kW,r.designKW),0)/Math.max(1,rs.length);
  for(const r of rs){const l=Math.max(r.kW,r.designKW);if(r.cooling==='air'&&l>10&&l>=2*avg)add({id:`hot-${r.slotId}`,group:'hot',item:`${r.label} · ${l} kW`,severity:'warn',category:'cooling',title:`Hot spot at ${r.label}: ${l} kW (hall average ${r1(avg)} kW)`,detail:'Spread high-density racks, add in-row cooling or an RDHx at this position.',target:{slotId:r.slotId}});}
  if(h.containment==='none'&&avg>6)add({id:`contain-${h.id}`,severity:'warn',category:'cooling',title:`${h.name}: no aisle containment at ${r1(avg)} kW/rack`,detail:'Above ~5–6 kW/rack, hot/cold aisle containment stops recirculation and lets supply temperature rise.'});
  for(const cg of h.cages??[]){
   if(!inside(cg.rect,{x:h.x,y:h.y,w:h.w,d:h.d}))add({id:`cage-out-${cg.id}`,severity:'warn',category:'security',title:`Cage ${cg.name} extends outside ${h.name}`,detail:'Fence must sit within the hall walls.'});
   for(const row of h.rows){const rr=rowRect(row);if(!overlaps(rr,cg.rect))continue;const ins=row.racks.filter(s=>inside(slotRect(row,s),cg.rect)).length,cut=row.racks.filter(s=>{const sr=slotRect(row,s);return overlaps(sr,cg.rect)&&!inside(sr,cg.rect);});
    if(cut.length)add({id:`cage-cut-${cg.id}-${row.id}`,severity:'error',category:'security',title:`Cage ${cg.name} fence cuts through row ${row.name}`,detail:`${cut.map(s=>s.label).join(', ')} straddle the fence line — cabinets must be fully inside or outside.`});
    else if(ins&&ins<row.racks.length){const fy=frontY(row),aisle=row.facing==='south'?{x:rr.x,y:fy,w:rr.w,d:COLD_AISLE_M}:{x:rr.x,y:fy-COLD_AISLE_M,w:rr.w,d:COLD_AISLE_M};
     if(!overlaps(aisle,cg.rect))add({id:`cage-access-${cg.id}-${row.id}`,severity:'warn',category:'security',title:`Cage ${cg.name}: tenant racks in row ${row.name} have no front access inside the fence`,detail:'Include the cold aisle in front of caged cabinets (or add a fence door) so the tenant can reach their equipment.'});}}
  }
 }
 if(c.crahNeeded+1>c.crahInstalled&&c.crahNeeded>0)add({id:'crah',severity:c.crahNeeded>c.crahInstalled?'error':'warn',category:'cooling',title:`Cooling units: ${c.crahInstalled} installed, ${c.crahNeeded}+1 needed`,detail:`${r1(c.airflowCFM[0]/CFM_PER_KW[0])} kW of air-side heat. Keep at least N+1 CRAH/in-row units.`});
 if(c.chiller.installed<c.chiller.needed+(c.topology==='N'?0:1))add({id:'chiller',severity:'warn',category:'cooling',title:`Chillers: ${c.chiller.installed} × ${c.chiller.tons} t for ${c.coolingTons} t`,detail:`Needed ${c.chiller.needed}${c.topology==='N'?'':' + 1 spare'}.`});
 for(const t of c.trays)if(t.fillPct>TRAY_FILL_MAX_PCT)add({id:`tray-${t.id}`,severity:'error',category:'cabling',title:`${labelOf(m,t.id)} at ${t.fillPct} % fill`,detail:`Above the ${TRAY_FILL_MAX_PCT} % design fill: add a parallel tray or widen it.`,target:{trayId:t.id}});
 for(const l of c.fibre.links)for(const p of l.problems)add({id:`link-${l.cableId}-${out.length}`,severity:'error',category:'cabling',title:p.split(':')[0].slice(0,80),detail:p,target:{cableId:l.cableId,rackId:l.fromRack}});
 // racks that are in the model but whose board rack vanished
 for(const p of allSlots(m))if(p.slot.rackId&&!board.racks.some(r=>r.id===p.slot.rackId))add({id:`stale-${p.slot.id}`,severity:'info',category:'space',title:`Position ${p.slot.label} points at a deleted rack`,detail:'Re-link the cabinet or clear it.'});
 return o.grouped===false?out:groupIssues(out);
}
export {OPTICS,CABINETS,TILE_MM};
/** Give an existing site (any kind) a generated DC model: it becomes kind 'datacenter', keeps its id/position, gains DC zones and racks. */
export function ensureDc(board:Board,siteId:string,opts:NewDcOpts={}):Board{
 const site=dcSite(board,siteId);if(!site)return addDcSite(board,'Data center',{...opts,id:siteId}).board;
 if(readDc(site))return board;
 const used=new Set(board.racks.map(r=>r.row??'A')),next=[...ROW_LETTERS].find(l=>!used.has(l))??'Z';
 const {site:gen,racks}=newDcSite(site.name,{firstRow:board.racks.length?next:'A',maxBoardRacks:Math.max(0,MAX_RACKS-board.racks.length),...opts,id:siteId,x:site.x,y:site.y});
 return {...board,racks:[...board.racks,...racks],sites:(board.sites??[]).map(s=>s.id===siteId?{...s,kind:'datacenter',w:Math.max(s.w,gen.w),h:Math.max(s.h,gen.h),zones:[...(s.zones??[]),...(gen.zones??[])],dc:gen.dc,notes:s.notes??gen.notes}:s)};
}
