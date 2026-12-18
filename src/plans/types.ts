/* Plans workspace data (construction drawings for the network build). A sheet is one floor drawing in its own pixel
   space; a two-point calibration turns pixels into metres. Markups are Bluebeam-style objects (measure, trace, stamp,
   route, review). Everything here is plain data so it saves and exports with the board; parsePlanBook is the only way
   untrusted JSON gets in. */

export type PlanPt={x:number;y:number};
export type PlanUnit='ft'|'m';
export type PlanLayer='architecture'|'telecom'|'review';
export type MarkupStatus='open'|'accepted'|'rejected'|'done';
/** Work-area devices and outlets the horizontal cabling serves, plus the rooms that terminate it. */
export type SymbolKind='data-drop'|'wap'|'camera'|'card-reader'|'phone'|'printer'|'tr'|'mdf';
export type PathwayKind='tray'|'conduit'|'jhook';
export type RoomKind='office'|'room'|'hall'|'lobby'|'closet'|'idf'|'mdf'|'restroom'|'stairs'|'elevator';
export type WallMaterial='drywall'|'brick'|'concrete'|'glass'|'wood';

type Base={id:string;layer:PlanLayer;status?:MarkupStatus;note?:string;label?:string;createdAt?:number};
export type Markup=Base&(
 |{kind:'length';pts:PlanPt[]}
 |{kind:'polylength';pts:PlanPt[]}
 |{kind:'area';pts:PlanPt[]}
 |{kind:'room';pts:PlanPt[];name:string;roomKind:RoomKind}
 |{kind:'wall';pts:PlanPt[];material:WallMaterial}
 |{kind:'symbol';at:PlanPt;symbol:SymbolKind}
 |{kind:'pathway';pts:PlanPt[];pathway:PathwayKind}
 |{kind:'run';pts:PlanPt[];from?:string;to?:string}
 |{kind:'cloud';pts:PlanPt[]}
 |{kind:'text';at:PlanPt;text:string}
);
export type MarkupKind=Markup['kind'];
/** A markup before it has an id (Omit spread over each member of the union). */
export type NewMarkup=(Markup extends infer M?M extends Markup?Omit<M,'id'>:never:never)&{id?:string};
export type PlanScale={a:PlanPt;b:PlanPt;lengthM:number;pxPerM:number};
export type PlanSheet={
 id:string;name:string;floor:number;widthPx:number;heightPx:number;
 /** Uploaded drawing (compressed raster). Absent for the built-in sample, which is drawn from its own markups. */image?:{dataUrl:string;source?:string};
 scale?:PlanScale;markups:Markup[];
 /** Finished ceiling height (m) used for vertical cable drops; default 2.7 m (9 ft). */ceilingM?:number;
 /** World site this sheet was last built into. */siteId?:string;
};
export type PlanBook={unit:PlanUnit;sheets:PlanSheet[];active?:string};

export const MAX_SHEETS=24,MAX_MARKUPS=2000,MAX_POINTS=400;
/** Sheet images are kept sharper than World backdrops so markups stay precise; still capped to keep saves portable. */
export const MAX_SHEET_IMAGE_LEN=1_400_000;
export const DEFAULT_CEILING_M=2.7;

const KINDS:MarkupKind[]=['length','polylength','area','room','wall','symbol','pathway','run','cloud','text'];
export const SYMBOLS:SymbolKind[]=['data-drop','wap','camera','card-reader','phone','printer','tr','mdf'];
export const PATHWAYS:PathwayKind[]=['tray','conduit','jhook'];
export const ROOM_KINDS:RoomKind[]=['office','room','hall','lobby','closet','idf','mdf','restroom','stairs','elevator'];
export const WALL_MATERIALS:WallMaterial[]=['drywall','brick','concrete','glass','wood'];
const LAYERS:PlanLayer[]=['architecture','telecom','review'];
const STATUSES:MarkupStatus[]=['open','accepted','rejected','done'];

const SAFE_IMG=/^data:image\/(webp|jpeg|png);base64,[A-Za-z0-9+/=]+$/;
export const isSafeSheetImage=(u:unknown):u is string=>typeof u==='string'&&u.length<=MAX_SHEET_IMAGE_LEN&&SAFE_IMG.test(u);
const num=(v:unknown,lo=-1e7,hi=1e7):v is number=>typeof v==='number'&&Number.isFinite(v)&&v>=lo&&v<=hi;
const str=(v:unknown,max:number):string|undefined=>typeof v==='string'&&v.length>0?v.slice(0,max):undefined;
/** Plan ids become parts of board ids (pd-<sheet>-<markup>), so they stay short and alphanumeric: no separator can make one id a prefix of another. */
export const PLAN_ID=/^[A-Za-z0-9]{1,24}$/;
const pid=(v:unknown):string|undefined=>typeof v==='string'&&PLAN_ID.test(v)?v:undefined;
const pt=(v:unknown):PlanPt|undefined=>{const p=v as Partial<PlanPt>|null;return p&&num(p.x)&&num(p.y)?{x:Math.round(p.x*10)/10,y:Math.round(p.y*10)/10}:undefined;};
const pts=(v:unknown,min:number):PlanPt[]|undefined=>{if(!Array.isArray(v))return;const out=v.slice(0,MAX_POINTS).map(pt);return out.length>=min&&out.every(Boolean)?out as PlanPt[]:undefined;};
/** How many points each drawn kind needs before it means anything. */
export const MIN_POINTS:Partial<Record<MarkupKind,number>>={length:2,polylength:2,area:3,room:3,wall:2,pathway:2,run:2,cloud:2};

function parseMarkup(v:unknown,ids:Set<string>):Markup|undefined{
 const m=v as Record<string,unknown>|null;if(!m||typeof m!=='object')return;
 const id=pid(m.id),kind=m.kind as MarkupKind;if(!id||ids.has(id)||!KINDS.includes(kind))return;
 const base:Base={id,layer:LAYERS.includes(m.layer as PlanLayer)?m.layer as PlanLayer:'review',
  ...(STATUSES.includes(m.status as MarkupStatus)?{status:m.status as MarkupStatus}:{}),
  ...(str(m.note,600)?{note:str(m.note,600)}:{}),...(str(m.label,60)?{label:str(m.label,60)}:{}),...(num(m.createdAt,0,8.64e15)?{createdAt:m.createdAt}:{})};
 let out:Markup|undefined;
 if(kind==='symbol'){const at=pt(m.at);if(at&&SYMBOLS.includes(m.symbol as SymbolKind))out={...base,kind,at,symbol:m.symbol as SymbolKind};}
 else if(kind==='text'){const at=pt(m.at),text=str(m.text,240);if(at&&text)out={...base,kind,at,text};}
 else{const p=pts(m.pts,MIN_POINTS[kind]??2);if(!p)return;
  if(kind==='room'){out={...base,kind,pts:p,name:str(m.name,60)??'Room',roomKind:ROOM_KINDS.includes(m.roomKind as RoomKind)?m.roomKind as RoomKind:'room'};}
  else if(kind==='wall')out={...base,kind,pts:p.slice(0,2),material:WALL_MATERIALS.includes(m.material as WallMaterial)?m.material as WallMaterial:'drywall'};
  else if(kind==='pathway'){if(PATHWAYS.includes(m.pathway as PathwayKind))out={...base,kind,pts:p,pathway:m.pathway as PathwayKind};}
  else if(kind==='run')out={...base,kind,pts:p,...(pid(m.from)?{from:pid(m.from)}:{}),...(pid(m.to)?{to:pid(m.to)}:{})};
  else out={...base,kind,pts:kind==='length'?p.slice(0,2):p} as Markup;}
 if(out)ids.add(id);return out;
}

/** Validate untrusted saved JSON; anything malformed is dropped, never thrown, so a bad markup cannot block opening a board. */
export function parsePlanBook(raw:unknown):PlanBook|undefined{
 const j=raw as Record<string,unknown>|null;if(!j||typeof j!=='object'||!Array.isArray(j.sheets))return;
 const sheets:PlanSheet[]=[],sid=new Set<string>();
 for(const v of j.sheets.slice(0,MAX_SHEETS)){const s=v as Record<string,unknown>|null;if(!s)continue;
  const id=pid(s.id);if(!id||sid.has(id)||!num(s.widthPx,1,20000)||!num(s.heightPx,1,20000))continue;sid.add(id);
  const ids=new Set<string>(),markups=(Array.isArray(s.markups)?s.markups.slice(0,MAX_MARKUPS):[]).map(m=>parseMarkup(m,ids)).filter((m):m is Markup=>Boolean(m));
  const sc=s.scale as Record<string,unknown>|undefined,a=pt(sc?.a),b=pt(sc?.b);
  const img=s.image as Record<string,unknown>|undefined;
  sheets.push({id,name:str(s.name,60)??'Sheet',floor:num(s.floor,1,200)?Math.round(s.floor):1,widthPx:Math.round(s.widthPx),heightPx:Math.round(s.heightPx),markups,
   ...(img&&isSafeSheetImage(img.dataUrl)?{image:{dataUrl:img.dataUrl,...(str(img.source,120)?{source:str(img.source,120)}:{})}}:{}),
   ...(a&&b&&num(sc?.lengthM,0.01,100000)&&num(sc?.pxPerM,1e-4,1e6)?{scale:{a,b,lengthM:sc!.lengthM as number,pxPerM:sc!.pxPerM as number}}:{}),
   ...(num(s.ceilingM,2,30)?{ceilingM:s.ceilingM}:{}),...(str(s.siteId,80)?{siteId:str(s.siteId,80)}:{})});}
 if(!sheets.length)return;
 return {unit:j.unit==='m'?'m':'ft',sheets,...(typeof j.active==='string'&&sid.has(j.active)?{active:j.active}:{})};
}
