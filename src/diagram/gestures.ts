import type {Pt} from './layout';

export type DiagramHit={kind:'canvas'}|{kind:'device';id:string}|{kind:'cable';id:string}|{kind:'aggregate';id:string}|{kind:'port';id:string;port:string};
export type MarqueeOp='replace'|'add'|'sub';
export type MoveMember=Pt&{id:string};

/** CSS/client pixels to logical coordinates, including the live viewBox and SVG's letterboxing. */
export function clientToDiagram(svg:SVGSVGElement|null,cx:number,cy:number):Pt|null{
 const m=svg?.getScreenCTM()?.inverse();if(!m)return null;
 const x=m.a*cx+m.c*cy+m.e,y=m.b*cx+m.d*cy+m.f;
 return Number.isFinite(x)&&Number.isFinite(y)?{x,y}:null;
}

export function diagramHit(el:Element|null,pills:ReadonlyMap<string,{id:string;port:string}>):DiagramHit{
 const value=(key:string)=>el?.closest(`[${key}]`)?.getAttribute(key);
 const pill=value('data-pill'),end=pill===undefined||pill===null?undefined:pills.get(pill);
 if(end)return end.port?{kind:'port',...end}:{kind:'device',id:end.id};
 const id=value('data-dev');if(id)return {kind:'device',id};
 const cable=value('data-cable-id');if(cable)return {kind:'cable',id:cable};
 const link=value('data-link');return link?{kind:'aggregate',id:link}:{kind:'canvas'};
}

export function sameDiagramHit(a:DiagramHit,b:DiagramHit):boolean{
 return a.kind===b.kind&&('id' in a?a.id===('id' in b?b.id:undefined):true)&&('port' in a?a.port===('port' in b?b.port:undefined):true);
}
export const gestureMoved=(start:Pt,end:Pt,alreadyMoved:boolean)=>alreadyMoved||Math.hypot(end.x-start.x,end.y-start.y)>=4;

/** Snap only the lead, then translate the whole set. Pixel tolerances keep a deeply zoomed drag from jumping. */
export function diagramMove(start:Pt,end:Pt,lead:Pt,peers:readonly Pt[],scale:number,free=false):Pt{
 const dx=end.x-start.x,dy=end.y-start.y;
 if(free||(!dx&&!dy))return {x:dx,y:dy};
 const k=scale>0?scale:1;
 const snap=(axis:'x'|'y',delta:number)=>{
  if(!delta)return 0;
  const value=lead[axis]+delta;let best=6/k,hit:number|undefined;
  for(const peer of peers){const d=Math.abs(peer[axis]-value);if(d<best){best=d;hit=peer[axis];}}
  if(hit!==undefined)return hit-lead[axis];
  const grid=Math.round(value/10)*10;
  return Math.abs(grid-value)<=3/k?grid-lead[axis]:delta;
 };
 return {x:snap('x',dx),y:snap('y',dy)};
}

export function finishMove(layout:Readonly<Record<string,Pt>>|undefined,members:readonly MoveMember[],delta:Pt):Record<string,Pt>|null{
 const dx=Math.round(delta.x),dy=Math.round(delta.y);
 if((!dx&&!dy)||!members.length)return null;
 const next={...layout};for(const {id,x,y} of members)next[id]={x:Math.round(x)+dx,y:Math.round(y)+dy};
 return next;
}

export function marqueeHits(start:Pt,end:Pt,nodes:readonly {id:string;center:Pt;half:Pt}[]):string[]{
 const x0=Math.min(start.x,end.x),x1=Math.max(start.x,end.x),y0=Math.min(start.y,end.y),y1=Math.max(start.y,end.y),fully=end.x>=start.x;
 return nodes.filter(({center:{x,y},half:{x:w,y:h}})=>fully?x-w>=x0&&x+w<=x1&&y-h>=y0&&y+h<=y1:x+w>=x0&&x-w<=x1&&y+h>=y0&&y-h<=y1).map(n=>n.id);
}
export function marqueeSelection(current:readonly string[],hit:readonly string[],op:MarqueeOp):string[]{
 return op==='add'?[...new Set([...current,...hit])]:op==='sub'?current.filter(id=>!hit.includes(id)):[...new Set(hit)];
}
export const pinchSample=(a:Pt,b:Pt)=>({center:{x:(a.x+b.x)/2,y:(a.y+b.y)/2},distance:Math.max(1,Math.hypot(b.x-a.x,b.y-a.y))});
