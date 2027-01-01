import {PHYSICAL} from './specs/physical.ts';
import {seatCabledOptics} from './opticsSeat.ts';
import {servicePort,syncPowerFeeds} from './service.ts';
import type {NetConfig} from './net/types.ts';
import {parsePlanBook,type PlanBook} from './plans/types.ts';
import {isReference,references,isApplianceModel,modelUnits,modelMount,type Reference,type ApplianceModel} from './references.ts';
import {MODULE_BAYS,META_SLOTS,MODEL_SLOTS,panelSlots,type RackStandard} from './panels.ts';
import {isOptic,hasDualPsu,linkDetail,type OpticKind} from './hardware.ts';
import {breakoutWant,CABLE_TYPES,cableIssue,cableTypeIsValid,type CableType} from './cabling.ts';
export {CABLE_TYPES,cableIssue,cableTypeIsValid,cableTypesForPair,cableTypeProblem,cableCompatibilityProblem,cableLabel,cableMaterial,type CableType} from './cabling.ts';
export {endpointConnectorText} from './physicalPorts.ts';
import {physicalPortForSlot} from './physicalPorts.ts';
import {portUse} from './portUse.ts';
import {LAYOUT_REV,migrateActivity,migrateLayout,dropStrayModuleSettings,type Resolve} from './boardMigrate.ts';
export const W=860,H=420,MIN_X=-4000,MAX_X=24000,MIN_Y=-3000,MAX_Y=12000;
export const catalog={switch:{name:'Ethernet switch',u:1,ports:['Cu1','Cu2','Cu3','Cu4','Fo1','Fo2']},router:{name:'Router',u:2,ports:['Cu1','Cu2','Fo1','Fo2']},server:{name:'Rack server',u:2,ports:['Cu1','Cu2','Fo1']},patch:{name:'Fiber patch panel',u:1,ports:['Fo1','Fo2']},workstation:{name:'Workstation',u:0,ports:['Cu1']},ap:{name:'Wireless AP',u:0,ports:['Cu1']},phone:{name:'IP phone',u:0,ports:['Cu1']},firewall:{name:'Firewall',u:1,ports:['Cu1','Cu2','Fo1']},power:{name:'Rack power shelf',u:1,ports:[]}} as const;
export type PortProfile={mode:'access';vlan:number}|{mode:'trunk';allowed:number[]};
export type Kind=keyof typeof catalog;
export type Device={/** v42: part number of the module seated in a cage (opticsCatalog), when it is not the host's default coded part. */opticPn?:Record<string,string>;/** Modules Automatic fitted for a cable (port → kind): replaceable once that cable is gone, unlike one the learner chose. */autoOptics?:Record<string,OpticKind>;/** Facility setpoints / alarm thresholds of non-network power gear (rack PDU, power / BBU shelf): flat key → value, see dc/devicePower.ts. */facility?:Record<string,number|boolean|string>;/** Mounted vertically in the rack's side channel (0U: rack PDUs, vertical cable managers); left = feed A, right = feed B. */zeroU?:{side:'left'|'right'};/** Desktop unit standing on a rack shelf: the rack units it takes above the shelf tray (set by placeOnShelf). */shelfU?:number;id:string;kind:Kind;name:string;x:number;y:number;power:boolean;vlan:number;rack:string;unit:number;disabled:string[];portProfiles?:Record<string,PortProfile>;reference?:Reference;optics?:Record<string,OpticKind>;psus?:[boolean,boolean];pulledFan?:number;stackOn?:string;stackBackplane?:boolean;yaw?:number;modelKey?:ApplianceModel;net?:NetConfig;/** Fan/PSU airflow override (default front-to-back = port-side intake). */airflow?:'front-to-back'|'back-to-front';/** Field-replaceable unit state (PSU/fan/module bays, ID beacon). Missing entries = installed and healthy. */hw?:HwState;site?:string;zone?:string};
/** airflow: module direction (port-side intake/exhaust); absent = matches the mounting. */
export type ModuleAirflowDir='port-side-intake'|'port-side-exhaust';
export type HwState={psus?:{slot:number;installed:boolean;failed?:boolean;model?:string;airflow?:ModuleAirflowDir;/** No powered cord on this PSU's inlet (derived from serviceCables by syncPowerFeeds). */unfed?:boolean}[];fans?:{slot:number;installed:boolean;failed?:boolean;airflow?:ModuleAirflowDir}[];modules?:{slot:string;model?:string;installed:boolean}[];beacon?:boolean;/** Fibre enclosure: cassette polarity type (TIA-568.3-D) and kind (pair-wise 12-fibre, or MPO → 4/8 × LC breakout for parallel optics). */cassetteType?:'A'|'B'|'C';cassetteKind?:'pairwise'|'breakout-4xLC'|'breakout-8xLC';/** Ports whose fibre connector failed or skipped end-face inspection (cleared by a clean pass). */dirty?:Record<string,true>};
/** `standard` defaults to 19-inch EIA; 'orv3' is a 21-inch Open Rack V3 bay counted in 48 mm OpenU. */
export type Rack={id:string;name:string;units:number;standard?:RackStandard;/** Floor-plan row letter (default 'A'); rows alternate facing so fronts share a cold aisle. */row?:string;/** Blanking panels in empty U (default true). */blanking?:boolean;site?:string;zone?:string;
 /** Cabinet external depth in mm (from the DC cabinet model). */depthMm?:number;
 /** Front-to-rear rail mounting depth the rails adjust across, mm (vendor "min/max mounting depth"). A device deeper than `max` does not fit. */railSpanMm?:{min:number;max:number}};
export type {RackStandard};
export type Endpoint={device:string;port:string};
/** `media` is the original simulator slot lane; labels and rendering should use the named cable type. */
/** One twisted-pair termination: T568A/B scheme plus an optional workmanship fault on a pair (TIA-568 pair numbers 1–4:
    1 = pins 4/5, 2 = 1/2, 3 = 3/6, 4 = 7/8). untwistMm: jacket/twist removed at the termination (TIA-568.2-D: ≤ 13 mm). */
export type WireEnd={scheme:'T568A'|'T568B';fault?:'open'|'short'|'reversed'|'split';pair?:1|2|3|4;untwistMm?:number};
export type Cable={id:string;a:Endpoint;b:Endpoint;/** 'console' / 'power' only on board.serviceCables (never in board.cables). */media:'copper'|'fiber'|'console'|'power';type?:CableType;/** Epoch ms when the cable was plugged (drives link last-change); optional for old saves. */createdAt?:number;/** Cable-manager device ids this cable is routed through, in order (rack elevation routing). */routeVia?:string[];/** Breakout cables: which leg (1-based) of the head port this cable is. */lane?:number;/** Measured or planned cable length in metres (overrides the estimate). */lengthM?:number;/** Printed cable label (TIA-606-C, e.g. "NVL01-22:01 / FAB01-20:01"). */label?:string;/** MPO trunk polarity (TIA-568.3-D); default B. */polarity?:'A'|'B'|'C';/** Serial WAN cables: which end is DCE (supplies the clock); default 'b'. */dce?:'a'|'b';/** Twisted-pair termination at each end (crimp / punch-down tool): wiring scheme and any termination fault. Absent = factory T568B both ends. */wiring?:{a?:WireEnd;b?:WireEnd};/** Ordered jacket colour (#rrggbb) when it differs from the type's default (cableSpec JACKET_OPTIONS). */jacket?:string;/** Duplex LC cord polarity: 'A-B' (crossed, default) or 'A-A' (straight: Tx lands on Tx). Saves from v29 stored this as duplex 'AB'|'AA'. */cordPolarity?:'A-B'|'A-A';/** MPO end gender: FF (unpinned both ends, default for optic-to-optic), MF, MM. */mpoGender?:'FF'|'MF'|'MM'};
/** Optional design metadata for company mock-ups and exports. */
export type Project={company?:string;site?:string;author?:string;revision?:string;notes?:string;currency?:string;prices?:Record<string,number> /* modelKey/cable type → unit price, user-entered */};
/** A network site in the world view: a house, office, building or data-center campus drawn as an enclosure. */
import {parseScanMemory,type ScanMemory} from './import/scanFacts.ts';
import {PLACE_IDS,ROOM_USES,STAGE_LIST,type PlaceId,type RoomUse,type StageId} from './places/types.ts';
export type SiteKind='home'|'small-business'|'commercial'|'enterprise'|'branch'|'campus'|'datacenter'|'isp';
export type SiteZoneKind='room'|'office'|'closet'|'idf'|'mdf'|'lobby'|'hall'|'row'|'cage'|'mmr'|'power'|'cooling'|'noc'|'yard'|'floor'|'elevator'|'stairs'|'riser'|'restroom';
export type SiteZone={id:string;name:string;kind:SiteZoneKind;x:number;y:number;w:number;h:number;floor?:number;/** Shared shaft id linking stacked elevators, stairwells, or telecom risers across floors. */shaftId?:string;/** v76: what the room is used for (places): its furniture in the 3D building. */use?:RoomUse};
export type SiteFloorPlan={floor:number;label?:string;/** Compressed inline raster data URL (WebP/JPEG/PNG) so .json exports stay self-contained. */dataUrl:string;widthPx:number;heightPx:number;/** Source pixels per world unit (1 world unit = 0.1 m). */pxPerUnit:number;offsetX?:number;offsetY?:number;opacity?:number;visible?:boolean;heightM?:number};
export type SiteOpening={id:string;floor:number;kind:'door'|'double-door'|'window'|'arch';x:number;y:number;edge:'n'|'s'|'e'|'w';widthM:number;zoneId?:string};
export type SiteWallMaterial='drywall'|'brick'|'concrete'|'glass'|'wood';
export type SiteWall={id:string;floor:number;x1:number;y1:number;x2:number;y2:number;material:SiteWallMaterial};
export type Site={id:string;name:string;kind:SiteKind;x:number;y:number;w:number;h:number;color?:string;address?:string;notes?:string;floors?:number;zones?:SiteZone[];floorPlans?:SiteFloorPlan[];openings?:SiteOpening[];walls?:SiteWall[];/** Data-center construction model (halls, power, cooling, structured cabling) — see src/dc. */dc?:Record<string,unknown>;/** v76: the kind of place it is (bank, hospital, airport): its look in the 3D city. */theme?:PlaceId};
export const SITE_KINDS:SiteKind[]=['home','small-business','commercial','enterprise','branch','campus','datacenter','isp'];
/** A sticky note on the 2D map (network or Data Center view); part of the board so add / edit / move / delete are undoable. */
export type BoardNote={id:string;x:number;y:number;text:string;view:'network'|'dc'};
/** Links of a guide step the learner took apart to connect by hand (v72). Kept on the board, so undo, reload and a different network all stay right. */
export type HandLinks={guide:string;step:string;cables:Cable[];modules:{end:Endpoint;module:string;pn?:string}[];/** every link is back, by hand or not */done?:true;/** put back for the learner outside the guide: no credit */given?:true;/** the learner chose to leave them out */left?:true};
/** v84: Live Ops (Auvik-style) discovered-network metadata — separates real-network operations from learning clutter in Network Builder. */
export type LiveOpsMeta={/** v86: what the last range scan saw, for the next one to be compared with */scan?:ScanMemory;siteName:string;source:string;collectedAt:string;readOnly:boolean;deviceCount:number;linkCount:number};
export type Board={version:1;/** v76: the place being built and how far it is (src/places). v78: handsOn persists Build-from-scratch mode across reload & Project Studio. */place?:{id:PlaceId;stage:StageId;handsOn?:boolean};/** v80: Live Multi-Brand Bootcamp Bench state (persists track & current module across reload & Project Studio). */bootcamp?:{trackId:'cisco-ccna'|'arista-ace-a'|'juniper-jncia'|'aruba-acsa';moduleIdx:number};/** v84: Live Ops discovered network state (persists across reload, undo & .atlas.json export). */liveOps?:LiveOpsMeta;/** v72 */handLinks?:HandLinks[];/** Faceplate revision of a live board (boardMigrate.ts): a board without it is an older save. */layoutRev?:number;devices:Device[];racks:Rack[];cables:Cable[];/** Map notes. */notes?:BoardNote[];/** Optional assessed activity (learn/activity.ts) — saved and exported with the board. */activity?:import('./learn/activity').Activity;/** Console cables and power cords (service plane; see service.ts). */serviceCables?:Cable[];project?:Project;sites?:Site[];/** Fibre loss design grade: TIA-568.3-D maxima, vendor standard grade, or vendor low-loss (default). */fiberGrade?:'tia-max'|'standard'|'low-loss';
 /** v39: Diagram view — positions the learner dragged (device id → x,y in diagram units); devices not listed are auto-placed */diagramLayout?:Record<string,{x:number;y:number}>;
 /** Plans workspace: construction drawing sheets and their markups (src/plans). */plans?:PlanBook;
 /** v41: what the learner expects of this network ("I expect…" goals, checked by Check my setup); `goal` is the engine's Goal (src/net/diagnose.ts) */goals?:{goal:Record<string,unknown>&{kind:string};label:string}[]};
export const blank=():Board=>({version:1,layoutRev:LAYOUT_REV,devices:[],racks:[],cables:[]});
/** Simulated slots: per-model for Meta/OCP gear (all QSFP cages are `Fo` lanes), else per kind. */
export const modelPorts=(modelKey:string|undefined):readonly string[]|undefined=>!modelKey?undefined:Object.hasOwn(META_SLOTS,modelKey)?META_SLOTS[modelKey]:Object.hasOwn(MODEL_SLOTS,modelKey)?MODEL_SLOTS[modelKey]:undefined;
/** Slots that existed before full port maps (legacy meshes bind only these). */
export const basePorts=(d:Pick<Device,'kind'|'modelKey'>):readonly string[]=>modelPorts(d.modelKey)??catalog[d.kind].ports;
/** Every simulated data port of this exact model: legacy slots first, then Cu5…/Fo3… for the rest of the faceplate. */
export const ports=(d:Pick<Device,'kind'|'modelKey'|'reference'>):readonly string[]=>d.kind==='workstation'&&!d.modelKey?catalog.workstation.ports:panelSlots(d,basePorts(d));
/** Data ports only: ports(d) minus the out-of-band management jack Mgmt0 (capacity, utilisation, datasheet counts). */
export const dataPorts=(d:Device):readonly string[]=>ports(d).filter(p=>p!=='Mgmt0');
/** Legacy slot lane from the slot name (Fo = transceiver/fiber lane, Cu = copper lane). Prefer portMedium for physical behaviour. */
export const medium=(p:string)=>p.startsWith('Fo')||/^Mpo\d/.test(p)?'fiber':'copper';
/** Physical medium of a slot on this model: RJ-45 jacks are copper; SFP/QSFP cages and LC adapters take optics/DAC
    (so Nexus/QFX/CX Cu1–Cu4 aliases behave as the SFP28 cages they are). Falls back to the slot lane. */
export function portMedium(d:Pick<Device,'kind'|'reference'|'modelKey'>,p:string):'copper'|'fiber'{
 const c=physicalPortForSlot(d,p)?.connector;
 return c==='RJ45'||c==='management'||c==='USB'?'copper':c&&c!=='bay'?'fiber':medium(p);
}
/** Device by id. Indexed per devices array (id → position, re-validated on every hit, so in-place edits stay correct). */
const atIdx=new WeakMap<Device[],Map<string,number>>();
export const at=(b:Board,id:string):Device|undefined=>{const arr=b.devices;let m=atIdx.get(arr);if(m){const i=m.get(id);if(i!==undefined&&arr[i]?.id===id)return arr[i];}
 if(arr.length<16)return arr.find(d=>d.id===id);m=new Map();for(let i=0;i<arr.length;i++)m.set(arr[i].id,i);atIdx.set(arr,m);const i=m.get(id);return i===undefined?undefined:arr[i];};
/** Rack height for this exact model (falls back to the device family). */
export const deviceUnits=(d:Pick<Device,'kind'|'modelKey'>&{zeroU?:Device['zeroU'];shelfU?:number})=>d.zeroU?0:(modelUnits(d.kind,d.modelKey)??catalog[d.kind].u)||(d.shelfU??0);
/** Rack shelves (desktop units stand on them). */
export const isShelf=(d:Pick<Device,'modelKey'>)=>/^shelf-/.test(d.modelKey??'');
/** Models that mount only in the rack's 0U side channel. */
export const ZERO_U_MODELS=new Set(['pdu-0u-ap8868','vcm-6in','vcm-10in']);
export const rackStandard=(r:Pick<Rack,'standard'>|undefined):RackStandard=>r?.standard==='orv3'?'orv3':'eia19';
/** 19-inch gear in an ORv3 bay rides on EIA-19 adapter brackets (one EIA RU per 48 mm OpenU). */
export const usesOrv3Adapter=(d:Pick<Device,'kind'|'modelKey'>,r:Pick<Rack,'standard'>|undefined)=>rackStandard(r)==='orv3'&&modelMount(d.kind,d.modelKey)==='eia19-adapter';
/** Floor-plan row of a rack ('A' by default). */
export const rackRow=(r:Pick<Rack,'row'>|undefined)=>r?.row??'A';
/** Data-center label such as 'Row A · Rack A01' (position = order of the rack within its row). */
export function rackLabel(board:Board,rackId:string):string{
 const r=board.racks.find(x=>x.id===rackId);if(!r)return '';
 const row=rackRow(r),n=board.racks.filter(x=>rackRow(x)===row).findIndex(x=>x.id===rackId)+1;
 return `Row ${row} · Rack ${row}${String(n).padStart(2,'0')}`;
}
/** Rows in order and whether each faces the opposite way (B faces A across a shared cold aisle, C faces D …). */
export function floorRows(board:Board):{row:string;racks:Rack[];flipped:boolean;index:number}[]{
 const rows=[...new Set(board.racks.map(rackRow))].sort();
 return rows.map((row,index)=>({row,index,flipped:index%2===1,racks:board.racks.filter(x=>rackRow(x)===row)}));
}
/** Non-blocking mounting note for the UI ('' when nothing to say). */
export function mountNote(board:Board,d:Pick<Device,'kind'|'modelKey'|'rack'>,rack=d.rack):string{
 const r=board.racks.find(x=>x.id===rack);if(!r)return '';
 return usesOrv3Adapter(d,r)?'Mounted on 19-inch adapter brackets in a 21-inch Open Rack bay (one EIA RU per 48 mm OpenU; its own PSUs plug into a rack PDU, not the busbar).':'';
}
/** parseBoard: optional cabinet depth (300–1500 mm) and rail span ({min,max} 100–1300 mm, min ≤ max ≤ depth). */
function rackDepth(r:Partial<Rack>):Pick<Rack,'depthMm'|'railSpanMm'>{
 const ok=(v:unknown,lo:number,hi:number)=>Number.isInteger(v)&&(v as number)>=lo&&(v as number)<=hi,out:Pick<Rack,'depthMm'|'railSpanMm'>={};
 if(r.depthMm!==undefined){if(!ok(r.depthMm,300,1500))throw new Error('Invalid rack depthMm (300–1500 mm).');out.depthMm=r.depthMm;}
 if(r.railSpanMm!==undefined){const x=r.railSpanMm;if(!x||typeof x!=='object'||!ok(x.min,100,1300)||!ok(x.max,100,1300)||x.min>x.max||(out.depthMm!==undefined&&x.max>out.depthMm))throw new Error('Invalid rack railSpanMm: {min,max} in 100–1300 mm, min ≤ max ≤ depthMm.');out.railSpanMm={min:x.min,max:x.max};}
 return out;
}
/** Vertical ZeroU models (mount in the rack side channel, never in a U slot). */
const isZeroUModel=(d:Pick<Device,'modelKey'>)=>ZERO_U_MODELS.has(d.modelKey??'');
/** parseBoard: device facility settings — up to 24 keys (≤ 24 chars), each a finite number, boolean or short string. */
function facilityMap(v:unknown):{facility?:Record<string,number|boolean|string>}{
 if(v===undefined)return {};if(!v||typeof v!=='object'||Array.isArray(v))throw new Error('Invalid device facility settings.');
 const e=Object.entries(v as Record<string,unknown>);if(e.length>24||e.some(([k,x])=>!/^[A-Za-z][A-Za-z0-9]{0,23}$/.test(k)||!((typeof x==='number'&&Number.isFinite(x))||typeof x==='boolean'||(typeof x==='string'&&x.length<=32))))throw new Error('Invalid device facility settings.');
 return e.length?{facility:Object.fromEntries(e) as Record<string,number|boolean|string>}:{};
}
export function mountIssue(board:Board,d:Device,rack:string,unit:number){if(!rack)return '';const r=board.racks.find(x=>x.id===rack),height=deviceUnits(d);if(!height)return d.zeroU&&r?'':`${d.name} is not rack-mountable${isZeroUModel(d)?' in a U slot — mount it 0U on the left'+(d.modelKey?.startsWith('vcm-')?' or right side channel between racks':' (feed A) or right (feed B) side channel'):' — stand it on a rack shelf (e.g. a 1U vented cantilever shelf) instead'}.`;
 if(d.shelfU&&!(modelUnits(d.kind,d.modelKey)??catalog[d.kind].u)&&!board.devices.some(s=>s.id!==d.id&&isShelf(s)&&s.rack===rack&&s.unit+deviceUnits(s)===unit))return `${d.name} is a desktop unit: it needs a rack shelf directly below U${unit}.`;if(!r||!Number.isInteger(unit)||unit<1||unit+height-1>r.units)return 'The selected rack units do not fit.';
 const mount=modelMount(d.kind,d.modelKey),std=rackStandard(r);
 if(mount==='orv3'&&std!=='orv3')return `${d.name} is 21-inch Open Rack V3 equipment (48 mm OpenU, rear 48 V busbar power); it cannot mount in the 19-inch EIA rack ${r.name}. Use an ORv3 rack.`;
 if(mount==='eia19'&&std==='orv3')return `${d.name} is a 19-inch EIA chassis with no Open Rack adapter in this lab; it cannot mount in the ORv3 rack ${r.name}. Use a 19-inch network rack.`;if(board.devices.some(x=>x.id!==d.id&&x.rack===rack&&deviceUnits(x)>0&&unit<x.unit+deviceUnits(x)&&x.unit<unit+height))return 'Those rack units overlap another device.';return '';}
export function carrier(b:Board,c:Cable){return linkDetail(b,c).up;}
export {diagnosePath as path} from './switching.ts';
export const key=()=>crypto.randomUUID();
export function make(kind:Kind,count:number):Device{return {id:key(),kind,name:catalog[kind].name+' '+(count+1),x:90+(count%6)*135,y:65+Math.floor(count/6)%5*72,power:true,vlan:1,rack:'',unit:1,disabled:[],...(kind==='power'?{modelKey:'orv3-power-shelf' as const}:kind==='switch'?{modelKey:'c9300-48p' as const}:kind==='ap'?{modelKey:'cw9166i' as const,net:{host:{mode:'dhcp' as const}}}:kind==='phone'?{modelKey:'cp-8841' as const,net:{host:{mode:'dhcp' as const}}}:{})};} /* phones and APs ship as DHCP clients */
export function starter():Board{return seatCabledOptics(starterRaw());}
function starterRaw():Board{const board=blank(),r={id:key(),name:'Rack A',units:24};const laptop=make('workstation',0),sw={...make('switch',2),name:catalog.switch.name+' 1',rack:r.id,unit:18},server={...make('server',4),name:catalog.server.name+' 1',rack:r.id,unit:8}; /* v37 UX-20: one of each, numbered 1 */board.racks=[r];board.devices=[laptop,sw,server];board.cables=[{id:key(),a:{device:laptop.id,port:'Cu1'},b:{device:sw.id,port:'Cu1'},media:'copper',type:'cat6-ethernet'},{id:key(),a:{device:sw.id,port:'Fo1'},b:{device:server.id,port:'Fo1'},media:'fiber',type:'om4-lc-lc'}];for(const d of board.devices)d.vlan=10; /* lab design uses VLAN 10 (new tray devices default to VLAN 1) */return board;}
const fail=(message:string):never=>{throw new Error(message);};
const IPV4=/^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/;
/** Keep only well-formed, bounded network config; anything malformed is dropped rather than failing the import. */
export function sanitizeNet(v:unknown):NetConfig|undefined{
 if(!v||typeof v!=='object'||Array.isArray(v))return;
 const raw=JSON.stringify(v);if(raw.length>64_000)return;
 const n=JSON.parse(raw) as Record<string,unknown>;
 const okIp=(x:unknown)=>typeof x==='string'&&(IPV4.test(x)||(/^[0-9a-fA-F:.]+$/.test(x)&&x.includes(':')&&x.length<=45)||/^49(\.[0-9a-fA-F]{2,4}){3,7}\.00$/.test(x)||x==='negotiated'||x==='point-to-point'||x==='broadcast'); /* IPv4, IPv6 (v34), ISO CLNS NET / IS-IS circuit type (v62) or a PPPoE dialer's `ip address negotiated` */
 const scrub=(o:Record<string,unknown>)=>{for(const k of ['ip','mask','gateway','dns','nextHop','prefix','network','routerId','server','net','wildcard'])if(k in o&&!(o[k]&&typeof o[k]==='object')&&typeof o[k]!=='boolean'&&!okIp(o[k]))delete o[k];return o;}; // objects under these names (e.g. services.dns) are structures, not addresses
 const walk=(x:unknown):unknown=>Array.isArray(x)?x.slice(0,256).map(walk):x&&typeof x==='object'?scrub(Object.fromEntries(Object.entries(x as Record<string,unknown>).slice(0,256).map(([k,val])=>[k,walk(val)]))):typeof x==='string'?x.slice(0,200):x;
 const out=walk(n) as NetConfig;
 // Long text fields (saved startup-config, banners) keep up to 60 KB instead of the 200-char default.
 if(typeof (n as {startup?:unknown}).startup==='string')out.startup=String((n as {startup:string}).startup).slice(0,60_000);
 if(typeof (n as {banner?:unknown}).banner==='string')out.banner=String((n as {banner:string}).banner).slice(0,2000);
 return out;
}
const id=(v:unknown):v is string=>typeof v==='string'&&/^[a-zA-Z0-9-]{1,64}$/.test(v);
const name=(v:unknown):v is string=>typeof v==='string'&&v.trim().length>0&&v.length<=40;
const int=(v:unknown,min:number,max:number)=>typeof v==='number'&&Number.isInteger(v)&&v>=min&&v<=max;
/** Layout limits enforced by parseBoard (export for UI caps). */
export const MAX_DEVICES=2000,MAX_CABLES=4000,MAX_RACKS=400,MAX_LAYOUT_BYTES=16_000_000;
/** VLAN list from any stored shape: number[] (old saves), '1-4094,10' strings, or [[first,last],…] ranges. Undefined if invalid. */
export function parseVlanList(v:unknown):number[]|undefined{
 const out=new Set<number>(),ok=(n:unknown):n is number=>int(n,1,4094);
 const range=(a:unknown,z:unknown)=>{if(!ok(a)||!ok(z)||z<a)return false;for(let n=a;n<=z;n++)out.add(n);return true;};
 const parts:unknown[]=typeof v==='string'?v.split(',').map(s=>s.trim()).filter(Boolean):Array.isArray(v)?v:[];
 if(!parts.length)return;
 for(const p of parts){
  if(ok(p))out.add(p);
  else if(typeof p==='string'&&/^\d+(-\d+)?$/.test(p)){const [a,z]=p.split('-').map(Number);if(!range(a,z??a))return;}
  else if(Array.isArray(p)&&p.length===2){if(!range(p[0],p[1]))return;}
  else return;
 }
 return [...out].sort((a,b)=>a-b);
}
/** Compact VLAN list text: [1,2,3,10] → '1-3,10'; 4094 VLANs → '1-4094'. */
export function compactVlans(list:readonly number[]):string{
 const s=[...new Set(list)].sort((a,b)=>a-b),out:string[]=[];
 for(let i=0;i<s.length;){let j=i;while(j+1<s.length&&s[j+1]===s[j]+1)j++;out.push(j>i?`${s[i]}-${s[j]}`:`${s[i]}`);i=j+1;}
 return out.join(',');
}
/** An activity carries its own boards: stamp them too (they are live boards, or were moved when this one was opened). */
export const stampActivity=<A,>(a:A):A=>{const x=a as {initial?:object;answer?:object};return {...x,...(x.initial?{initial:{...x.initial,layoutRev:LAYOUT_REV}}:{}),...(x.answer?{answer:{...x.answer,layoutRev:LAYOUT_REV}}:{})} as A;};
/** Save format: stamped with the faceplate revision it was made on (boardMigrate.ts), and like JSON.stringify(board) but trunk VLAN lists are compact range strings (parseBoard reads both). */
export function serializeBoard(b:Board,space?:number):string{
 return JSON.stringify({...b,layoutRev:LAYOUT_REV,...(b.activity?{activity:stampActivity(b.activity)}:{}),devices:b.devices.map(d=>d.portProfiles?{...d,portProfiles:Object.fromEntries(Object.entries(d.portProfiles).map(([k,v])=>[k,v.mode==='trunk'?{mode:'trunk',allowed:compactVlans(v.allowed)}:v]))}:d)},null,space);
}
function parseHw(v:unknown,dev:string):HwState{
 const bad=()=>fail(`Invalid hardware state on ${dev}.`);
 if(!v||typeof v!=='object'||Array.isArray(v))bad();const h=v as Record<string,unknown>,out:HwState={};
 const arr=(x:unknown)=>{if(x===undefined)return undefined;if(!Array.isArray(x)||x.length>16)bad();return x as Record<string,unknown>[];};
 const model=(m:unknown)=>m===undefined?undefined:typeof m==='string'&&m.length<=40?m:bad();
 const af=(a:unknown)=>a===undefined?{}:a==='port-side-intake'||a==='port-side-exhaust'?{airflow:a as ModuleAirflowDir}:bad();
 const ps=arr(h.psus);if(ps)out.psus=ps.map(p=>{if(!p||!int(p.slot,1,16)||typeof p.installed!=='boolean'||(p.failed!==undefined&&typeof p.failed!=='boolean'))bad();const m=model(p.model);return {slot:p.slot as number,installed:p.installed as boolean,...(p.unfed===true?{unfed:true}:{}),...(p.failed?{failed:true}:{}),...(m?{model:m}:{}),...af(p.airflow)};});
 const fs=arr(h.fans);if(fs)out.fans=fs.map(p=>{if(!p||!int(p.slot,1,16)||typeof p.installed!=='boolean'||(p.failed!==undefined&&typeof p.failed!=='boolean'))bad();return {slot:p.slot as number,installed:p.installed as boolean,...(p.failed?{failed:true}:{}),...af(p.airflow)};});
 const ms=arr(h.modules);if(ms)out.modules=ms.map(p=>{if(!p||typeof p.slot!=='string'||!/^[A-Za-z0-9 -]{1,12}$/.test(p.slot)||typeof p.installed!=='boolean')bad();const m=model(p.model);return {slot:p.slot as string,installed:p.installed as boolean,...(m?{model:m}:{})};});
 if(h.beacon!==undefined){if(typeof h.beacon!=='boolean')bad();if(h.beacon)out.beacon=true;}
 if(h.cassetteType!==undefined){if(h.cassetteType!=='A'&&h.cassetteType!=='B'&&h.cassetteType!=='C')bad();out.cassetteType=h.cassetteType as 'A'|'B'|'C';}
 if(h.dirty!==undefined){if(!h.dirty||typeof h.dirty!=='object'||Array.isArray(h.dirty))bad();const dd:Record<string,true>={};for(const [k,v] of Object.entries(h.dirty as Record<string,unknown>)){if(v!==true||!/^[A-Za-z0-9/:. -]{1,24}$/.test(k))bad();dd[k]=true;}if(Object.keys(dd).length)out.dirty=dd;}
 if(h.cassetteKind!==undefined){if(h.cassetteKind!=='pairwise'&&h.cassetteKind!=='breakout-4xLC'&&h.cassetteKind!=='breakout-8xLC')bad();out.cassetteKind=h.cassetteKind as 'pairwise'|'breakout-4xLC'|'breakout-8xLC';}
 return out;
}
/** Load a saved / imported layout. Boards written before cages were empty-unless-seated get the transceivers their cabling
    implied seated explicitly (src/opticsSeat.ts), so old saves link exactly as they did. */
export function parseBoard(raw:string):Board{return seatCabledOptics(parseBoardRaw(raw));}
/** What the layout migrations need to know about today's faceplates. */
export const migrateResolve:Resolve={connector:(d:Record<string,any>,p:string)=>{try{return physicalPortForSlot(d as Device,p)?.connector;}catch{return undefined;}},split:(j:Record<string,any>,c:Record<string,any>)=>{try{const w=breakoutWant(j as Board,c as Cable);return w&&{device:w.head.device,port:w.head.port,legs:w.legs,speed:`${w.legG}g`};}catch{return undefined;}},uses:(j:Record<string,any>)=>{const out:{device:string;port:string;want?:{legs:number;speed:string};cassette?:boolean}[]=[];for(const c of j.cables)for(const e of [c?.a,c?.b])try{const d=j.devices.find((x:any)=>x?.id===e.device);if(!d||d.kind==='patch')continue;const u=portUse(j as Board,e);if(u)out.push({device:e.device,port:e.port,...(u==='whole'?{}:{want:{legs:u.legs,speed:`${u.leg}g`},cassette:Boolean(u.cassette)})});}catch{/* an unreadable end: parseBoard reports it */}return out;},units:(d:Record<string,any>)=>{try{return deviceUnits(d as Device);}catch{return 0;}}};
function parseBoardRaw(raw:string):Board{
 if(typeof raw!=='string'||!raw.trim())fail('The layout file is empty.');
 if(raw.length>MAX_LAYOUT_BYTES)fail(`Layout is ${(raw.length/1e6).toFixed(1)} MB; the limit is ${MAX_LAYOUT_BYTES/1e6} MB.`);
 let j:any;try{j=JSON.parse(raw);}catch(e){fail(`The layout is not valid JSON (${(e as Error).message}).`);}
 if(!j||typeof j!=='object')fail('The layout is not a Network Atlas board.');
 if(j.version!==1)fail(`Unsupported layout version ${JSON.stringify(j.version)} (expected 1).`);
 if(!Array.isArray(j.racks)||!Array.isArray(j.devices)||!Array.isArray(j.cables))fail('The layout is missing its racks, devices or cables list.');
 if(j.racks.length>MAX_RACKS)fail(`Layout has ${j.racks.length} racks; the limit is ${MAX_RACKS}.`);
 if(j.devices.length>MAX_DEVICES)fail(`Layout has ${j.devices.length} devices; the limit is ${MAX_DEVICES}.`);
 if(j.cables.length>MAX_CABLES)fail(`Layout has ${j.cables.length} cables; the limit is ${MAX_CABLES}.`);
 migrateLayout(j,migrateResolve);migrateActivity(j.activity,migrateResolve);
 dropStrayModuleSettings(j,d=>{try{return MODULE_BAYS[String(d.modelKey??'')]?ports(d as Device):undefined;}catch{return undefined;}});
 const b=blank(),ids=new Set<string>();
 for(const r of j.racks){if(!r||!id(r.id)||ids.has(r.id)||!name(r.name)||!int(r.units,6,48))fail(`Invalid or duplicate rack ${JSON.stringify(r?.name??r?.id)}: needs a unique id, a 1–40 character name and 6–48 units.`);ids.add(r.id);if(r.standard!==undefined&&r.standard!=='eia19'&&r.standard!=='orv3')fail('Invalid rack standard.');if(r.row!==undefined&&!(typeof r.row==='string'&&/^[A-Z]$/.test(r.row)))fail('Invalid rack row.');if(r.blanking!==undefined&&typeof r.blanking!=='boolean')fail('Invalid rack blanking.');b.racks.push({id:r.id,name:r.name,units:r.units,...(r.standard==='orv3'?{standard:'orv3' as const}:{}),...(r.row?{row:r.row}:{}),...(r.blanking===false?{blanking:false}:{}),...(typeof r.site==='string'&&r.site.length<=80?{site:r.site}:{}),...(typeof r.zone==='string'&&r.zone.length<=80?{zone:r.zone}:{}),...rackDepth(r)});}
 for(const v of j.devices){const d=v as Device;if(!d||!id(d.id)||ids.has(d.id)||!Object.hasOwn(catalog,d.kind)||!name(d.name)||!int(d.x,MIN_X,MAX_X)||!int(d.y,MIN_Y,MAX_Y)||typeof d.power!=='boolean'||!int(d.vlan,1,4094)||!int(d.unit,1,48)||typeof d.rack!=='string'||!Array.isArray(d.disabled)||d.disabled.length>ports(d).length||d.disabled.some(p=>!ports(d).includes(p)))fail(`Invalid or duplicate device ${JSON.stringify(d?.name??d?.id)} (${d?.kind}): check its id, kind, name, position, VLAN, rack unit and disabled ports.`);
  const pp:Record<string,PortProfile>={};if(d.portProfiles!==undefined){if(d.kind!=='switch'||!d.portProfiles||typeof d.portProfiles!=='object'||Array.isArray(d.portProfiles))fail('Invalid port profiles.');for(const [k,v] of Object.entries(d.portProfiles)){const allowed=v?.mode==='trunk'?parseVlanList(v.allowed):undefined;if(!ports(d).includes(k)||!v||!((v.mode==='access'&&int(v.vlan,1,4094))||(v.mode==='trunk'&&allowed)))fail(`Invalid switch port profile on ${d.name} ${k}.`);pp[k]=v.mode==='access'?{mode:'access',vlan:v.vlan}:{mode:'trunk',allowed:allowed!};}}
  if(d.reference!==undefined&&(d.kind!=='switch'||!isReference(d.reference)))fail('Unsupported chassis reference.');
  const op:Record<string,OpticKind>={};if(d.optics!==undefined){if(d.kind==='patch'||!d.optics||typeof d.optics!=='object'||Array.isArray(d.optics))fail('Invalid optics map.');for(const [k,val] of Object.entries(d.optics)){if(!ports(d).includes(k)||(medium(k)!=='fiber'&&portMedium(d,k)!=='fiber')||!isOptic(val))fail(`Invalid port optic ${JSON.stringify(val)} on ${d.name} ${k}.`);op[k]=val;}}
  const auto=Object.entries(d.autoOptics&&typeof d.autoOptics==='object'?d.autoOptics:{}).filter(([k,v])=>op[k]!==undefined&&op[k]===v) as [string,OpticKind][];
  let psus:[boolean,boolean]|undefined;if(d.psus!==undefined){if(!hasDualPsu(d.kind)||!Array.isArray(d.psus)||d.psus.length!==2||d.psus.some(x=>typeof x!=='boolean'))fail('Invalid PSU bays.');psus=[d.psus[0],d.psus[1]];}
  const fanMax=d.reference?references[d.reference].fans:16; // like hw.fans: a C9500-32C has five trays, and one bad number refuses the whole layout
  if(d.pulledFan!==undefined&&(!hasDualPsu(d.kind)||!int(d.pulledFan,1,fanMax)))fail('Invalid fan tray.');
  if(d.stackOn!==undefined&&(!id(d.stackOn)||d.stackOn===d.id))fail('Invalid stack reference.');
  if(d.stackBackplane!==undefined&&(d.kind!=='switch'||typeof d.stackBackplane!=='boolean'))fail('Invalid stack backplane.');
  if(d.yaw!==undefined&&!int(d.yaw,0,359))fail('Invalid device rotation.');
  if(d.modelKey!==undefined&&!isApplianceModel(d.kind,d.modelKey))fail('Invalid named hardware profile.');
  if(d.airflow!==undefined&&d.airflow!=='front-to-back'&&d.airflow!=='back-to-front')fail('Invalid airflow.');
  const hw=d.hw===undefined?undefined:parseHw(d.hw,d.name);
  const problem=mountIssue(b,d,d.rack,d.unit);if(problem)fail(problem);ids.add(d.id);
  b.devices.push({...facilityMap(d.facility),...(d.zeroU&&(d.zeroU.side==='left'||d.zeroU.side==='right')?{zeroU:{side:d.zeroU.side}}:{}),...(typeof d.shelfU==='number'&&Number.isInteger(d.shelfU)&&d.shelfU>=1&&d.shelfU<=8?{shelfU:d.shelfU}:{}),...(typeof d.site==='string'&&d.site.length<=80?{site:d.site}:{}),...(typeof d.zone==='string'&&d.zone.length<=80?{zone:d.zone}:{}),id:d.id,name:d.name,kind:d.kind,x:d.x,y:d.y,power:d.power,vlan:d.vlan,unit:d.unit,rack:d.rack,disabled:[...new Set(d.disabled)],...(Object.keys(pp).length?{portProfiles:pp}:{}),...(d.reference?{reference:d.reference}:{}),...(Object.keys(op).length?{optics:op}:{}),...(auto.length?{autoOptics:Object.fromEntries(auto)}:{}),...(psus?{psus}:{}),...(d.pulledFan?{pulledFan:d.pulledFan}:{}),...(d.stackOn?{stackOn:d.stackOn}:{}),...(d.stackBackplane!==undefined?{stackBackplane:d.stackBackplane}:{}),...(d.yaw?{yaw:d.yaw}:{}),...(d.modelKey?{modelKey:d.modelKey}:{}),...(d.airflow?{airflow:d.airflow}:{}),...(hw?{hw}:{}),...(sanitizeNet(d.net)?{net:sanitizeNet(d.net)}:{})});
 }
 const claimed=new Set<string>();
 for(const d of b.devices){
  if(!d.stackOn)continue;
  if(!at(b,d.stackOn)||claimed.has(d.stackOn))fail('Invalid or conflicting stack parent.');
  claimed.add(d.stackOn);
  let cur:Device|undefined=d,depth=1;const seen=new Set([d.id]);
  while(cur?.stackOn){
   if(seen.has(cur.stackOn)||++depth>8)fail('Stack cycle or height limit exceeded.');
   seen.add(cur.stackOn);cur=at(b,cur.stackOn);
  }
 }
 // Validate stored endpoints and slot lanes, not current hardware/optic fit. A down link is
 // still a real board record; the inspector explains how to restore carrier after loading.
 for(const c of j.cables){
  if(!c||!id(c.id)||ids.has(c.id)||!c.a||!c.b||!['copper','fiber'].includes(c.media))fail(`Invalid or duplicate cable ${JSON.stringify(c?.id)}.`);
  const rawType:unknown=c.type,type=cableTypeIsValid(rawType)?rawType:undefined;
  if(rawType!==undefined&&!type)fail('Invalid or duplicate cable.');
  if(type&&CABLE_TYPES[type].media!==c.media)fail('Cable slot lane does not match the named cable type.');
  const why=cableIssue(b,c.a,c.b,c.media,type);if(why){const x=at(b,c.a?.device),y=at(b,c.b?.device);fail(`Cable ${x?.name??c.a?.device} ${c.a?.port} ↔ ${y?.name??c.b?.device} ${c.b?.port}: ${why}`);}
  ids.add(c.id);b.cables.push({id:c.id,a:{device:c.a.device,port:c.a.port},b:{device:c.b.device,port:c.b.port},media:c.media,...(type?{type}:{}),...(int(c.createdAt,0,8.64e15)?{createdAt:c.createdAt}:{}),...(Array.isArray(c.routeVia)&&c.routeVia.length<=8&&c.routeVia.every((x:unknown)=>typeof x==='string'&&x.length>0&&x.length<=120)?{routeVia:[...c.routeVia] as string[]}:{}),...(int(c.lane,1,8)?{lane:c.lane}:{}),...(c.polarity==='A'||c.polarity==='B'||c.polarity==='C'?{polarity:c.polarity}:{}),...(typeof c.jacket==='string'&&/^#[0-9a-f]{6}$/i.test(c.jacket)?{jacket:c.jacket}:{}),...(c.dce==='a'||c.dce==='b'?{dce:c.dce}:{}),...(c.wiring&&typeof c.wiring==='object'?(()=>{const we=(w:unknown):WireEnd|undefined=>{const x=w as Partial<WireEnd>|undefined;if(!x||(x.scheme!=='T568A'&&x.scheme!=='T568B'))return;return {scheme:x.scheme,...(x.fault==='open'||x.fault==='short'||x.fault==='reversed'||x.fault==='split'?{fault:x.fault}:{}),...(x.pair===1||x.pair===2||x.pair===3||x.pair===4?{pair:x.pair}:{}),...(typeof x.untwistMm==='number'&&x.untwistMm>=0&&x.untwistMm<1000?{untwistMm:x.untwistMm}:{})};};const a=we((c.wiring as {a?:unknown}).a),z=we((c.wiring as {b?:unknown}).b);return a||z?{wiring:{...(a?{a}:{}),...(z?{b:z}:{})}}:{};})():{}),...((cp=>cp?{cordPolarity:cp}:{})(c.cordPolarity==='A-A'||c.cordPolarity==='A-B'?c.cordPolarity:c.duplex==='AA'?'A-A':c.duplex==='AB'?'A-B':undefined)),...(c.mpoGender==='FF'||c.mpoGender==='MF'||c.mpoGender==='MM'?{mpoGender:c.mpoGender}:{}),...(typeof c.label==='string'&&c.label.length>0&&c.label.length<=80?{label:c.label}:{}),...(typeof c.lengthM==='number'&&Number.isFinite(c.lengthM)&&c.lengthM>0&&c.lengthM<=200000?{lengthM:Math.round(c.lengthM*10)/10}:{})});
 }
 // Service cords (console / power): lenient — a cord whose device or service port vanished is dropped, never a load error.
 if(Array.isArray(j.serviceCables)){const sv:Cable[]=[];
  for(const c of j.serviceCables.slice(0,4000)){if(!c||!id(c.id)||ids.has(c.id)||!c.a||!c.b||(c.media!=='console'&&c.media!=='power')||!cableTypeIsValid(c.type))continue;
   const x=at(b,c.a.device),y=at(b,c.b.device);if(!x||!y||!servicePort(x,c.a.port)||!servicePort(y,c.b.port))continue;
   ids.add(c.id);sv.push({id:c.id,a:{device:c.a.device,port:c.a.port},b:{device:c.b.device,port:c.b.port},media:c.media,type:c.type,...(int(c.createdAt,0,8.64e15)?{createdAt:c.createdAt}:{}),...(typeof c.label==='string'&&c.label.length>0&&c.label.length<=80?{label:c.label}:{}),...(typeof c.lengthM==='number'&&Number.isFinite(c.lengthM)&&c.lengthM>0&&c.lengthM<=200000?{lengthM:Math.round(c.lengthM*10)/10}:{}),...(Array.isArray(c.routeVia)&&c.routeVia.length<=8&&c.routeVia.every((x:unknown)=>typeof x==='string'&&x.length>0&&x.length<=120)?{routeVia:[...c.routeVia] as string[]}:{}),...(typeof c.jacket==='string'&&/^#[0-9a-f]{6}$/i.test(c.jacket)?{jacket:c.jacket}:{})});}
  if(sv.length)b.serviceCables=sv;}
 if(Array.isArray(j.sites)){const sites:Site[]=[],sid=new Set<string>();const num=(v:unknown)=>typeof v==='number'&&Number.isFinite(v)&&Math.abs(v)<1e7;
  for(const x of j.sites.slice(0,200)){if(!x||typeof x.id!=='string'||!x.id||x.id.length>80||sid.has(x.id)||typeof x.name!=='string'||!SITE_KINDS.includes(x.kind)||![x.x,x.y,x.w,x.h].every(num)||x.w<=0||x.h<=0)fail(`Invalid site ${JSON.stringify(x?.name??x?.id)}.`);sid.add(x.id);
   const ZONE_KINDS=new Set(['room','office','closet','idf','mdf','lobby','hall','row','cage','mmr','power','cooling','noc','yard','floor','elevator','stairs','riser','restroom']);
   const validFloor=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v)&&v>=1&&v<=200;
   const zones=Array.isArray(x.zones)?x.zones.slice(0,400).filter((z:SiteZone)=>z&&typeof z.id==='string'&&z.id.length>0&&typeof z.name==='string'&&ZONE_KINDS.has(z.kind)&&[z.x,z.y,z.w,z.h].every(num)&&z.w>0&&z.h>0&&(z.floor===undefined||validFloor(z.floor))).map((z:SiteZone)=>({id:z.id.slice(0,80),name:z.name.slice(0,60),kind:z.kind,x:z.x,y:z.y,w:z.w,h:z.h,...(validFloor(z.floor)?{floor:Math.round(z.floor)}:{}),...(typeof z.shaftId==='string'&&z.shaftId?{shaftId:z.shaftId.slice(0,80)}:{}),...(ROOM_USES.includes(z.use as RoomUse)?{use:z.use}:{})})):undefined;
   const safeImg=(u:unknown)=>typeof u==='string'&&u.length<=350_000&&/^data:image\/(webp|jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(u);
   const floorPlans=Array.isArray(x.floorPlans)?x.floorPlans.slice(0,24).filter((fp:SiteFloorPlan)=>fp&&validFloor(fp.floor)&&safeImg(fp.dataUrl)&&num(fp.widthPx)&&fp.widthPx>0&&num(fp.heightPx)&&fp.heightPx>0&&num(fp.pxPerUnit)&&fp.pxPerUnit>0).map((fp:SiteFloorPlan)=>({floor:Math.round(fp.floor),dataUrl:fp.dataUrl,widthPx:Math.round(fp.widthPx),heightPx:Math.round(fp.heightPx),pxPerUnit:fp.pxPerUnit,...(typeof fp.label==='string'?{label:fp.label.slice(0,40)}:{}),...(typeof fp.offsetX==='number'&&num(fp.offsetX)?{offsetX:fp.offsetX}:{}),...(typeof fp.offsetY==='number'&&num(fp.offsetY)?{offsetY:fp.offsetY}:{}),...(typeof fp.opacity==='number'&&num(fp.opacity)?{opacity:Math.max(0,Math.min(1,fp.opacity))}:{}),...(typeof fp.visible==='boolean'?{visible:fp.visible}:{}),...(typeof fp.heightM==='number'&&num(fp.heightM)&&fp.heightM>1&&fp.heightM<20?{heightM:fp.heightM}:{}) })):undefined;
   const OPEN_KINDS=new Set(['door','double-door','window','arch']),EDGES=new Set(['n','s','e','w']),WMATS=new Set(['drywall','brick','concrete','glass','wood']);
   const openings=Array.isArray(x.openings)?x.openings.slice(0,600).filter((o:SiteOpening)=>o&&typeof o.id==='string'&&o.id.length>0&&validFloor(o.floor)&&OPEN_KINDS.has(o.kind)&&EDGES.has(o.edge)&&[o.x,o.y,o.widthM].every(num)&&o.widthM>0.2&&o.widthM<20).map((o:SiteOpening)=>({id:o.id.slice(0,80),floor:Math.round(o.floor),kind:o.kind,x:o.x,y:o.y,edge:o.edge,widthM:o.widthM,...(typeof o.zoneId==='string'&&o.zoneId?{zoneId:o.zoneId.slice(0,80)}:{})})):undefined;
   const walls=Array.isArray(x.walls)?x.walls.slice(0,800).filter((w:SiteWall)=>w&&typeof w.id==='string'&&w.id.length>0&&validFloor(w.floor)&&WMATS.has(w.material)&&[w.x1,w.y1,w.x2,w.y2].every(num)).map((w:SiteWall)=>({id:w.id.slice(0,80),floor:Math.round(w.floor),x1:w.x1,y1:w.y1,x2:w.x2,y2:w.y2,material:w.material})):undefined;
   const dc=x.dc&&typeof x.dc==='object'&&!Array.isArray(x.dc)&&JSON.stringify(x.dc).length<400_000?x.dc:undefined;
   sites.push({id:x.id,name:x.name.slice(0,60),kind:x.kind,x:x.x,y:x.y,w:x.w,h:x.h,...(typeof x.color==='string'&&/^#[0-9a-f]{3,8}$/i.test(x.color)?{color:x.color}:{}),...(typeof x.address==='string'?{address:x.address.slice(0,160)}:{}),...(typeof x.notes==='string'?{notes:x.notes.slice(0,2000)}:{}),...(typeof x.floors==='number'&&x.floors>=1&&x.floors<=200?{floors:Math.round(x.floors)}:{}),...(zones?.length?{zones}:{}),...(floorPlans?.length?{floorPlans}:{}),...(openings?.length?{openings}:{}),...(walls?.length?{walls}:{}),...(dc?{dc}:{}),...(PLACE_IDS.includes(x.theme)?{theme:x.theme}:{})});}
  b.sites=sites;for(const d of b.devices)if(d.site&&!sid.has(d.site))delete d.site;for(const r of b.racks)if(r.site&&!sid.has(r.site))delete r.site;}
 if(j.place&&typeof j.place==='object'&&PLACE_IDS.includes(j.place.id)&&STAGE_LIST.includes(j.place.stage))b.place={id:j.place.id,stage:j.place.stage,...(j.place.handsOn===true?{handsOn:true}:{})};
 const BC_IDS=['cisco-ccna','arista-ace-a','juniper-jncia','aruba-acsa'];
 if(j.bootcamp&&typeof j.bootcamp==='object'&&BC_IDS.includes(j.bootcamp.trackId)&&typeof j.bootcamp.moduleIdx==='number'&&Number.isInteger(j.bootcamp.moduleIdx)&&j.bootcamp.moduleIdx>=0&&j.bootcamp.moduleIdx<=20){b.bootcamp={trackId:j.bootcamp.trackId,moduleIdx:j.bootcamp.moduleIdx};}
 if(j.liveOps&&typeof j.liveOps==='object'&&!Array.isArray(j.liveOps)&&typeof j.liveOps.siteName==='string'){
  b.liveOps={
   siteName:j.liveOps.siteName.slice(0,120),
   source:typeof j.liveOps.source==='string'?j.liveOps.source.slice(0,60):'cli-capture',
   collectedAt:typeof j.liveOps.collectedAt==='string'?j.liveOps.collectedAt.slice(0,40):'',
   readOnly:j.liveOps.readOnly!==false,
   deviceCount:typeof j.liveOps.deviceCount==='number'&&Number.isFinite(j.liveOps.deviceCount)?Math.max(0,Math.round(j.liveOps.deviceCount)):b.devices.length,
   linkCount:typeof j.liveOps.linkCount==='number'&&Number.isFinite(j.liveOps.linkCount)?Math.max(0,Math.round(j.liveOps.linkCount)):b.cables.length,
  };
  const scan=parseScanMemory(j.liveOps.scan);if(scan)b.liveOps.scan=scan;
 }
 if(j.project&&typeof j.project==='object'&&!Array.isArray(j.project)){const pr:Project={};for(const k of ['company','site','author','revision','notes','currency'] as const){const v=j.project[k];if(typeof v==='string')pr[k]=v.slice(0,k==='notes'?4000:120);}if(j.project.prices&&typeof j.project.prices==='object'){const pc:Record<string,number>={};for(const [k,v] of Object.entries(j.project.prices).slice(0,500))if(typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<1e8)pc[k.slice(0,80)]=v;pr.prices=pc;}b.project=pr;}

 // activity: kept when it is a well-formed network-atlas-activity object (checked in full by learn/activity.importActivity)
 if(j.activity&&typeof j.activity==='object'&&!Array.isArray(j.activity)&&j.activity.format==='network-atlas-activity'&&JSON.stringify(j.activity).length<2_000_000)b.activity=j.activity;
 if(Array.isArray(j.notes)){const ns:BoardNote[]=[];for(const n of j.notes.slice(0,200)){if(n&&typeof n.id==='string'&&n.id.length<=80&&Number.isFinite(n.x)&&Number.isFinite(n.y)&&typeof n.text==='string'&&(n.view==='network'||n.view==='dc')&&!ns.some(q=>q.id===n.id))ns.push({id:n.id,x:n.x,y:n.y,text:n.text.slice(0,500),view:n.view});}if(ns.length)b.notes=ns;}
 if(Array.isArray(j.goals)){const gs=(j.goals as unknown[]).filter((g):g is {goal:Record<string,unknown>&{kind:string};label:string}=>!!g&&typeof g==='object'&&typeof (g as {label?:unknown}).label==='string'&&!!(g as {goal?:unknown}).goal&&typeof (g as {goal:{kind?:unknown}}).goal.kind==='string').slice(0,100).map(g=>({goal:JSON.parse(JSON.stringify(g.goal)),label:g.label.slice(0,200)}));if(gs.length)b.goals=gs;}
 {const pb=parsePlanBook(j.plans);if(pb)b.plans=pb;}
 if(j.diagramLayout&&typeof j.diagramLayout==='object'&&!Array.isArray(j.diagramLayout)){const dl:Record<string,{x:number;y:number}>={},ids=new Set(b.devices.map(d=>d.id));for(const [k,v] of Object.entries(j.diagramLayout as Record<string,{x?:unknown;y?:unknown}>)){if(ids.has(k)&&v&&typeof v.x==='number'&&typeof v.y==='number'&&Number.isFinite(v.x)&&Number.isFinite(v.y)&&Math.abs(v.x)<1e6&&Math.abs(v.y)<1e6)dl[k]={x:Math.round(v.x),y:Math.round(v.y)};}if(Object.keys(dl).length)b.diagramLayout=dl;}
 if(j.fiberGrade!==undefined){if(j.fiberGrade==='tia-max'||j.fiberGrade==='standard'||j.fiberGrade==='low-loss')b.fiberGrade=j.fiberGrade;else fail('Invalid fibre design grade (tia-max, standard or low-loss).');}
 // Injected faults (Failure lab): lenient — an entry whose snapshot does not validate as devices/cables is dropped
 if(Array.isArray(j.handLinks)){const out:HandLinks[]=[],str=(x:unknown):x is string=>typeof x==='string'&&x.length>0&&x.length<=200;
  for(const h of j.handLinks.slice(0,300)){try{if(!h||!str(h.guide)||!str(h.step)||!Array.isArray(h.cables)||!h.cables.length||!Array.isArray(h.modules))continue;
   const modules=(h.modules as HandLinks['modules']).filter(m=>m&&str(m.module)&&m.end&&b.devices.some(d=>d.id===m.end.device&&ports(d).includes(m.end.port))).map(m=>({end:{device:m.end.device,port:m.end.port},module:m.module,...(str(m.pn)?{pn:m.pn}:{})}));
   /* judged with the entry's own modules in place: the cages are empty now, and a QSFP cable does not load into an empty cage. An unknown module fails here too. */
   const cables=parseBoard(JSON.stringify({version:1,layoutRev:LAYOUT_REV,racks:j.racks,devices:j.devices.map((d:any)=>{const m=modules.filter(x=>x.end.device===d.id);return m.length?{...d,optics:{...d.optics,...Object.fromEntries(m.map(x=>[x.end.port,x.module]))}}:d;}),cables:h.cables})).cables;
   if(cables.length)out.push({guide:h.guide,step:h.step,cables,modules,...(h.done===true?{done:true as const}:{}),...(h.given===true?{given:true as const}:{}),...(h.left===true?{left:true as const}:{})});}catch{/* a link that no longer fits this board: drop the entry */}}
  if(out.length)b.handLinks=out;}
 if(Array.isArray(j.netFaults)){const out:unknown[]=[];
  for(const f of j.netFaults.slice(0,50)){try{if(!f||typeof f.id!=='string'||f.id.length>200||typeof f.cause!=='string'||!/^[a-z-]{2,40}$/.test(f.cause)||!f.target||typeof f.target!=='object'||!f.snap||typeof f.snap!=='object')continue;
   const tg:Record<string,string>={};for(const k of ['device','port','cable','rack'])if(typeof f.target[k]==='string'&&f.target[k].length<=200)tg[k]=f.target[k];
   const sd=Object.entries((f.snap.devices??{}) as Record<string,unknown>).filter(([k,v])=>v&&b.devices.some(d=>d.id===k));const sc=Object.entries((f.snap.cables??{}) as Record<string,unknown>).filter(([k,v])=>v&&b.cables.some(c=>c.id===k));
   const pd=sd.length?parseBoard(JSON.stringify({version:1,layoutRev:LAYOUT_REV,racks:j.racks,devices:sd.map(([,v])=>v),cables:[]})).devices:[];
   const pc=sc.length?parseBoard(JSON.stringify({version:1,layoutRev:LAYOUT_REV,racks:j.racks,devices:j.devices,cables:sc.map(([,v])=>v)})).cables:[];
   out.push({id:f.id,cause:f.cause,target:tg,...(f.hidden===true?{hidden:true}:{}),snap:{devices:Object.fromEntries(pd.map(d=>[d.id,d])),cables:Object.fromEntries(pc.map(c=>[c.id,c]))}});}catch{/* invalid snapshot: drop the fault */}}
  if(out.length)(b as Board&{netFaults?:unknown[]}).netFaults=out;}
 return syncPowerFeeds(b);
}

export function trunkStarter():Board{return seatCabledOptics(trunkStarterRaw());}
function trunkStarterRaw():Board{const b=blank(),a=make('workstation',0),left=make('switch',1),right=make('switch',3),dest=make('server',5);left.portProfiles={Fo1:{mode:'trunk',allowed:[10,20]}};right.portProfiles={Fo1:{mode:'trunk',allowed:[20]}};b.devices=[a,left,right,dest];const wire=(x:Device,y:Device,p:string,q:string,type:CableType):Cable=>({id:key(),a:{device:x.id,port:p},b:{device:y.id,port:q},media:CABLE_TYPES[type].media,type});b.cables=[wire(a,left,'Cu1','Cu1','cat6-ethernet'),wire(left,right,'Fo1','Fo1','om4-lc-lc'),wire(right,dest,'Cu1','Cu2','cat6-ethernet')];for(const d of b.devices)d.vlan=10; /* lab design uses VLAN 10 (new tray devices default to VLAN 1) */return b;}

export function opticsStarter():Board{return seatCabledOptics(opticsStarterRaw());}
function opticsStarterRaw():Board{
 const b=blank(),rackA={id:key(),name:'Row 1 · Spine/Leaf',units:24},rackB={id:key(),name:'Row 1 · Compute',units:24};
 const client={...make('workstation',0),x:130,y:210,name:'Ops Workstation'};
 const bare=(i:number)=>{const {modelKey:_drop,...rest}=make('switch',i);return rest;}; // a reference-design leaf is not a Catalyst
 const leafA:Device={...bare(1),x:340,y:160,name:'Leaf-1 · Nexus',rack:rackA.id,unit:20,reference:'nexus-93180yc-fx3',portProfiles:{Fo1:{mode:'trunk',allowed:[10,20]}},/* Cu1 is an SFP28 cage: the workstation's Cat6 lands on a 1000BASE-T SFP (GLC-TE); Fo1 (QSFP28) carries a 100G-LR4 that does not match Leaf-2's CWDM4 — the lab's optic-mismatch fault */optics:{Cu1:'T1G',Fo1:'LR4'},psus:[true,false]};
 const leafB:Device={...bare(2),x:560,y:160,name:'Leaf-2 · QFX',rack:rackB.id,unit:20,reference:'qfx5120-48y',portProfiles:{Fo1:{mode:'trunk',allowed:[10,20]},Fo2:{mode:'access',vlan:10}},/* Fo2 (QSFP28) reaches the server's SFP28 through a QSA28 adapter + 25G-SR SFP28, port set to 25G */optics:{Fo1:'CWDM4',Fo2:'QSA28-SR'},net:{ifaces:{Fo2:{speed:'25000'}}}} as Device;
 const srv:Device={...make('server',3),x:740,y:220,name:'Compute Node 01',rack:rackB.id,unit:10};
 b.racks=[rackA,rackB];b.devices=[client,leafA,leafB,srv];
 const wire=(x:Device,y:Device,p:string,q:string,media:Cable['media']):Cable=>({id:key(),a:{device:x.id,port:p},b:{device:y.id,port:q},media});
 b.cables=[wire(client,leafA,'Cu1','Cu1','copper'),wire(leafA,leafB,'Fo1','Fo1','fiber'),wire(leafB,srv,'Fo2','Fo1','fiber')];
 for(const d of b.devices)d.vlan=10; /* lab design uses VLAN 10 (new tray devices default to VLAN 1) */return b;
}

export function stackStarter():Board{return seatCabledOptics(stackStarterRaw());}
function stackStarterRaw():Board{
 const b=blank(),rackA={id:key(),name:'IDF Stack Rack',units:24},rackB={id:key(),name:'Server Pod Rack',units:24};
 const client={...make('workstation',0),x:150,y:250,name:'Admin Desk'};
 const sw1:Device={...make('switch',1),x:410,y:250,name:'Stack-1 · Master',rack:rackA.id,unit:16,reference:'nexus-93180yc-fx3',optics:{Cu1:'T1G'}}; /* SFP28 cage: 1000BASE-T SFP for the desk's Cat6 */
 const sw2:Device={...make('switch',2),x:410,y:250,name:'Stack-2 · Member',rack:rackA.id,unit:17,reference:'nexus-93180yc-fx3',stackOn:sw1.id,stackBackplane:true};
 const sw3:Device={...make('switch',3),x:410,y:250,name:'Stack-3 · Top',rack:rackA.id,unit:18,reference:'cx-8325-jl625a',stackOn:sw2.id,stackBackplane:true,optics:{Fo1:'QSA28-SR'},net:{ifaces:{Fo1:{speed:'25000'}}}} as Device; /* QSFP28 → server SFP28 via QSA28 */
 const srv1:Device={...make('server',4),x:690,y:260,name:'Storage Node 1',rack:rackB.id,unit:8};
 const srv2:Device={...make('server',5),x:690,y:260,name:'App Node 2',rack:rackB.id,unit:10,stackOn:srv1.id};
 b.racks=[rackA,rackB];b.devices=[client,sw1,sw2,sw3,srv1,srv2];
 const wire=(x:Device,y:Device,p:string,q:string,media:Cable['media']):Cable=>({id:key(),a:{device:x.id,port:p},b:{device:y.id,port:q},media});
 b.cables=[wire(client,sw1,'Cu1','Cu1','copper'),wire(sw3,srv2,'Fo1','Fo1','fiber')];
 for(const d of b.devices)d.vlan=10; /* lab design uses VLAN 10 (new tray devices default to VLAN 1) */return b;
}

/** Stand a desktop unit (UCG-Max, UX7, home router…) on a rack shelf: it takes the rack units its height needs above the tray. */
export function shelfUnitsFor(d:Pick<Device,'modelKey'|'kind'>,heightMm?:number):number{return Math.max(1,Math.ceil((heightMm??PHYSICAL[d.modelKey??'']?.h??40)/44.45));}
export function placeOnShelf(board:Board,deviceId:string,shelfId:string,heightMm?:number):{board?:Board;reason:string}{
 const d=board.devices.find(x=>x.id===deviceId),s=board.devices.find(x=>x.id===shelfId);
 if(!d||!s||!isShelf(s)||!s.rack)return {reason:'Choose a desktop unit and a racked shelf.'};
 if(modelUnits(d.kind,d.modelKey)??catalog[d.kind].u)return {reason:`${d.name} is rack-mountable: mount it in its own rack units, not on a shelf.`};
 const shelfU=shelfUnitsFor(d,heightMm),unit=s.unit+deviceUnits(s),next={...d,rack:s.rack,unit,shelfU};
 const why=mountIssue(board,next,s.rack,unit);if(why)return {reason:why};
 return {board:{...board,devices:board.devices.map(x=>x.id===d.id?next:x)},reason:''};
}
