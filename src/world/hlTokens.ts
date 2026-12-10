/* v49 highlight tokens for the World (3D city + 2D site outlines). The shared Settings ▸ Highlights (UX, src/ui/highlight*)
   owns the values; this module only READS them, so the World follows whatever the user picks:
     CSS custom properties on :root   --atlas-hl-color  --atlas-hl-color-select  --atlas-hl-color-wan
                                      --atlas-hl-width (1–4, a multiplier)        --atlas-hl-opacity (0.15–1)
     or localStorage 'atlas.highlight' = {color,selectColor,wanColor,width,opacity}  (whichever is set; CSS wins)
   and re-reads on the 'atlas-highlight-change' window event (and on storage events from other tabs).
   Pure geometry helpers for outlines that follow a shape (not a padded box) live here too (unit-tested). */
import type {Board,Cable,Device} from '../board.ts';
import {at} from '../board.ts';
import {vlanColor} from '../cableColors.ts';
import {portProfile} from '../switching.ts';

/** `opacity` = fills (translucent areas, glows); `stroke` = outlines and lines (UX's --hl-stroke-opacity) — kept apart so a faint fill setting never makes outlines faint */
export type HlStyle={color:string;select:string;wan:string;width:number;opacity:number;stroke:number};
export const HL_DEFAULT:HlStyle={color:'#22c55e',select:'#2563eb',wan:'#d946ef' /* distinct from fibre yellow and copper blue */,width:2,opacity:.85,stroke:1};
const clamp=(v:number,a:number,b:number)=>Math.min(b,Math.max(a,v));
/** Parse whatever the settings hold (CSS strings or JSON numbers) into a valid style; anything invalid falls back. */
export function parseHl(src:{color?:unknown;select?:unknown;selectColor?:unknown;wan?:unknown;wanColor?:unknown;width?:unknown;opacity?:unknown;stroke?:unknown;strokeOpacity?:unknown}):HlStyle{
 const col=(v:unknown,d:string)=>typeof v==='string'&&/^(#[0-9a-f]{3,8}|rgba?\(|hsla?\(|[a-z]+$)/i.test(v.trim())?v.trim():d;
 const num=(v:unknown)=>typeof v==='number'?v:typeof v==='string'&&v.trim()!==''?Number(v):NaN;
 const w=num(src.width),o=num(src.opacity),so=num(src.stroke??src.strokeOpacity);
 return {color:col(src.color,HL_DEFAULT.color),select:col(src.select??src.selectColor,HL_DEFAULT.select),wan:col(src.wan??src.wanColor,HL_DEFAULT.wan),
  width:Number.isFinite(w)?clamp(w,1,4):HL_DEFAULT.width,opacity:Number.isFinite(o)?clamp(o,.15,1):HL_DEFAULT.opacity,stroke:Number.isFinite(so)?clamp(so,.2,1):HL_DEFAULT.stroke};
}
export function readHl():HlStyle{
 let j:Record<string,unknown>={};try{j=JSON.parse(localStorage.getItem('atlas.highlight')??'{}')??{};}catch{/* none */}
 if(typeof document!=='undefined'){const cs=getComputedStyle(document.documentElement),v=(k:string)=>cs.getPropertyValue(k).trim()||undefined;
  j={...j,...Object.fromEntries(Object.entries({color:v('--atlas-hl-color'),select:v('--atlas-hl-color-select'),wan:v('--atlas-hl-color-wan'),width:v('--atlas-hl-width'),opacity:v('--atlas-hl-opacity'),stroke:v('--hl-stroke-opacity')}).filter(([,x])=>x!==undefined))};}
 return parseHl(j);
}
/** Call `f` whenever the highlight settings change. */
export function onHlChange(f:()=>void):()=>void{
 if(typeof window==='undefined')return ()=>{};const h=()=>f(),s=(e:StorageEvent)=>{if(e.key==='atlas.highlight')f();};
 window.addEventListener('atlas-highlight-change',h);window.addEventListener('storage',s);return ()=>{window.removeEventListener('atlas-highlight-change',h);window.removeEventListener('storage',s);};
}

/* ------------------------------------------------------------------ outlines that follow a shape */
export type V3=[number,number,number];
/** The 12 edges of an axis-aligned box (a building body, a device chassis). */
export function boxEdges(min:V3,max:V3):[V3,V3][]{
 const c=(i:number):V3=>[i&1?max[0]:min[0],i&2?max[1]:min[1],i&4?max[2]:min[2]];
 const out:[V3,V3][]=[];for(let i=0;i<8;i++)for(const bit of [1,2,4])if(!(i&bit))out.push([c(i),c(i|bit)]);return out;
}
/** Silhouette of a hip-roofed house: the body's 12 edges plus the 4 hips from the eave corners to the apex. */
export function houseEdges(min:V3,max:V3,apexY:number):[V3,V3][]{
 const ax=(min[0]+max[0])/2,az=(min[2]+max[2])/2,y=max[1];
 return [...boxEdges(min,max),...([[min[0],min[2]],[max[0],min[2]],[max[0],max[2]],[min[0],max[2]]] as [number,number][]).map(([x,z]):[V3,V3]=>[[x,y,z],[ax,apexY,az]])];
}
/** One instance matrix (position, yaw/pitch, length) per edge for a unit box scaled to a thin bar — so a whole outline is
    one instanced draw. Returns [cx,cy,cz, len, dirx,diry,dirz] per edge (the caller builds the matrices). */
export function edgeBars(edges:readonly [V3,V3][]):{c:V3;len:number;dir:V3}[]{
 return edges.map(([a,b])=>{const d:V3=[b[0]-a[0],b[1]-a[1],b[2]-a[2]],len=Math.hypot(...d)||1e-6;return {c:[(a[0]+b[0])/2,(a[1]+b[1])/2,(a[2]+b[2])/2],len,dir:[d[0]/len,d[1]/len,d[2]/len]};});
}

/* ------------------------------------------------------------------ VLAN / VRF colour of a WAN link */
export type WanTag={kind:'vlan'|'vrf'|'trunk'|'routed';label:string;color:string};
const hashHue=(s:string)=>{let h=0;for(const ch of s)h=(h*31+ch.charCodeAt(0))>>>0;return h%360;};
export const vrfColor=(name:string)=>`hsl(${hashHue(name)} 70% 45%)`;
/** What a cable carries, for the VLAN/VRF overlay: a VRF on either routed end wins, else the switch port's access VLAN (or "trunk"). */
export function cableTag(b:Board,c:Cable):WanTag{
 for(const e of [c.a,c.b]){const d=at(b,e.device);const v=(d?.net?.ifaces as Record<string,{vrf?:string}>|undefined)?.[e.port]?.vrf;if(v)return {kind:'vrf',label:`VRF ${v}`,color:vrfColor(v)};}
 for(const e of [c.a,c.b]){const d=at(b,e.device) as Device|undefined;if(d?.kind==='switch'){const p=portProfile(d,e.port);if(p.mode==='trunk')return {kind:'trunk',label:'802.1Q trunk',color:'#334155'};return {kind:'vlan',label:`VLAN ${p.vlan}`,color:vlanColor(p.vlan)};}}
 return {kind:'routed',label:'Routed',color:'#64748b'};
}
/** One tag for a WAN arc carrying several cables: the most common, with "+N" when they differ. */
export function arcTag(b:Board,cables:readonly Cable[]):WanTag{
 const tags=cables.map(c=>cableTag(b,c)),by=new Map<string,{t:WanTag;n:number}>();for(const t of tags){const e=by.get(t.label)??{t,n:0};e.n++;by.set(t.label,e);}
 const top=[...by.values()].sort((p,q)=>q.n-p.n||(p.t.kind==='vrf'?-1:1))[0]?.t??{kind:'routed',label:'Routed',color:'#64748b'};
 return by.size>1?{...top,label:`${top.label} +${by.size-1}`}:top;
}
