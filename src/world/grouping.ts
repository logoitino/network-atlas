/* Building grouping for the World view (pure, unit-tested in tests/world-sites.test.ts): which devices belong to which
   building, the name plate text, devices outside every building, link end points on the boundaries, and moving a
   device from one building to another. */
import type {Board,Device,Site} from '../board.ts';
import {deviceRole,ROLE_STYLE,type Role} from '../roles.ts';
import {SITE_STYLE,devicesIn,interSiteCables,zoneForRole} from './sites.ts';

export const plural=(n:number,w:string)=>`${n} ${w}${n===1?'':'s'}`;
/** Name plate: "Smith House · 6 devices". */
export function plateText(board:Board,site:Site):string{return `${site.name} · ${plural(devicesIn(board,site.id).length,'device')}`;}
/** Devices that are on the board but in no building (street cabinets, ISP gear, anything not yet placed). */
export function outsideDevices(board:Board):Device[]{const ids=new Set((board.sites??[]).map(s=>s.id));return board.devices.filter(d=>!d.site||!ids.has(d.site));}
export type SiteGroupSummary={id:string;name:string;kind:string;color:string;count:number;roles:{role:Role;label:string;color:string;n:number}[];sample:{id:string;name:string;role:Role}[];more:number};
const ORDER:Role[]=['internet','router','firewall','core','fabric','switch','rsw','ap','server','storage','gpu','pc','laptop','phone','camera','patch','power'];
/** Hover card for a building (or the "outside" group): role counts and the first devices, most important first. */
export function groupSummary(board:Board,devs:readonly Device[],meta:{id:string;name:string;kind:string;color:string},max=8):SiteGroupSummary{
 const by=new Map<Role,number>();const withRole=devs.map(d=>({d,r:deviceRole(d,board)}));for(const x of withRole)by.set(x.r,(by.get(x.r)??0)+1);
 const rank=(r:Role)=>{const i=ORDER.indexOf(r);return i<0?99:i;};
 const sorted=[...withRole].sort((a,b)=>rank(a.r)-rank(b.r)||a.d.name.localeCompare(b.d.name));
 return {...meta,count:devs.length,roles:[...by].sort((a,b)=>rank(a[0])-rank(b[0])).map(([role,n])=>({role,label:ROLE_STYLE[role].label,color:ROLE_STYLE[role].color,n})),sample:sorted.slice(0,max).map(x=>({id:x.d.id,name:x.d.name,role:x.r})),more:Math.max(0,devs.length-max)};
}
export function siteSummary3d(board:Board,site:Site,max=8){return groupSummary(board,devicesIn(board,site.id),{id:site.id,name:site.name,kind:SITE_STYLE[site.kind].label,color:site.color??SITE_STYLE[site.kind].color},max);}
/** Point where the straight line from a rectangle's centre toward (tx,ty) leaves the rectangle (plus `pad`). */
export function edgePoint(r:{x:number;y:number;w:number;h:number},tx:number,ty:number,pad=0):{x:number;y:number}{
 const cx=r.x+r.w/2,cy=r.y+r.h/2,dx=tx-cx,dy=ty-cy,hw=r.w/2+pad,hh=r.h/2+pad;if(!dx&&!dy)return {x:cx,y:cy};
 const t=Math.min(dx?hw/Math.abs(dx):Infinity,dy?hh/Math.abs(dy):Infinity);return {x:cx+dx*t,y:cy+dy*t};
}
/** Links between buildings, one per pair, with a readable label ("Fibre WAN · 2 links"). */
export function wanLinks(board:Board):{a:string;b:string;n:number;fibre:boolean;label:string}[]{
 const m=new Map<string,{a:string;b:string;n:number;fibre:boolean}>();
 for(const x of interSiteCables(board)){const k=[x.from,x.to].sort().join('|');const e=m.get(k)??{a:x.from,b:x.to,n:0,fibre:false};e.n++;e.fibre||=x.cable.media==='fiber';m.set(k,e);}
 return [...m.values()].map(e=>({...e,label:`${e.fibre?'Fibre':'Copper'} WAN · ${plural(e.n,'link')}`}));
}
/** Move one device (and nothing else) to another building — or out of every building (siteId null). It lands in the room
    its role belongs in (APs and PCs in rooms/offices, network gear in the closet/MDF) and leaves a rack it no longer shares
    a building with. */
export function moveDeviceToSite(board:Board,id:string,siteId:string|null):{board:Board;message:string}{
 const d=board.devices.find(v=>v.id===id);if(!d)return {board,message:''};
 const to=siteId?board.sites?.find(s=>s.id===siteId):undefined;if(siteId&&!to)return {board,message:''};
 if((d.site??null)===(siteId??null))return {board,message:`${d.name} is already ${to?`in ${to.name}`:'outside every building'}.`};
 const rack=d.rack?board.racks.find(r=>r.id===d.rack):undefined,keepRack=Boolean(rack&&to&&rack.site===to.id);
 const zone=to?zoneForRole(to,deviceRole(d,board),0,keepRack):undefined;
 const devices=board.devices.map(v=>{if(v.id!==id)return v;const {site:_s,zone:_z,...rest}=v;void _s;void _z;const base={...rest} as Device;
  if(!keepRack&&base.rack)base.rack='';
  return to?{...base,site:to.id,...(zone?{zone}:{})}:base;});
 const from=board.sites?.find(s=>s.id===d.site);
 return {board:{...board,devices},message:`${d.name}: ${from?from.name:'outside'} → ${to?to.name:'outside every building'}`};
}
/** Outline around a group of devices (ground points, metres): the convex hull pushed out by `pad` with rounded corners,
    so it hugs the devices that belong to one building. Fewer than 3 distinct points → a rounded capsule/circle. */
export function outlineHull(pts:readonly {x:number;y:number}[],pad=2,seg=6):{x:number;y:number}[]{
 const u=[...new Map(pts.map(p=>[`${p.x.toFixed(2)},${p.y.toFixed(2)}`,p])).values()].sort((a,b)=>a.x-b.x||a.y-b.y);if(!u.length)return [];
 const cr=(o:{x:number;y:number},a:{x:number;y:number},b:{x:number;y:number})=>(a.x-o.x)*(b.y-o.y)-(a.y-o.y)*(b.x-o.x);
 let hull:{x:number;y:number}[];
 if(u.length<3)hull=u;else{const lo:typeof u=[],hi:typeof u=[];for(const p of u){while(lo.length>=2&&cr(lo[lo.length-2],lo[lo.length-1],p)<=0)lo.pop();lo.push(p);}
  for(let i=u.length-1;i>=0;i--){const p=u[i];while(hi.length>=2&&cr(hi[hi.length-2],hi[hi.length-1],p)<=0)hi.pop();hi.push(p);}hull=lo.slice(0,-1).concat(hi.slice(0,-1));}
 if(hull.length===1){const c=hull[0];return Array.from({length:seg*4},(_,i)=>{const a=i/(seg*4)*Math.PI*2;return {x:c.x+Math.cos(a)*pad,y:c.y+Math.sin(a)*pad};});}
 // counter-clockwise hull → offset each vertex with an arc between its two edge normals
 const out:{x:number;y:number}[]=[];const n=hull.length;
 for(let i=0;i<n;i++){const p=hull[i],a=hull[(i-1+n)%n],b=hull[(i+1)%n];const a0=Math.atan2(p.y-a.y,p.x-a.x)-Math.PI/2,a1=Math.atan2(b.y-p.y,b.x-p.x)-Math.PI/2;let d=a1-a0;while(d<0)d+=Math.PI*2;if(n===2)d=Math.PI;
  for(let k=0;k<=seg;k++){const t=a0+d*k/seg;out.push({x:p.x+Math.cos(t)*pad,y:p.y+Math.sin(t)*pad});}}
 return out;
}
