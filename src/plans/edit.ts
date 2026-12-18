/* Editing operations on a plan book: pure, so every change goes through the board's undo history. */
import type {Board} from '../board.ts';
import type {Markup,NewMarkup,PlanBook,PlanLayer,PlanPt,PlanSheet} from './types.ts';
import {inside,segDist} from './measure.ts';
import {sampleSheet} from './sample.ts';

export const bookOf=(b:Board):PlanBook=>b.plans??{unit:'ft',sheets:[sampleSheet()],active:'sample'};
export const withBook=(b:Board,book:PlanBook):Board=>({...b,plans:book});
export const activeSheet=(book:PlanBook):PlanSheet=>book.sheets.find(s=>s.id===book.active)??book.sheets[0];
export const mapSheet=(book:PlanBook,id:string,fn:(s:PlanSheet)=>PlanSheet):PlanBook=>({...book,sheets:book.sheets.map(s=>s.id===id?fn(s):s)});

/** Short ids (m1, m2 …) keep generated World ids readable and under their length limits. */
export const nextId=(prefix:string,existing:readonly {id:string}[])=>{let n=existing.length+1;const ids=new Set(existing.map(x=>x.id));while(ids.has(`${prefix}${n}`))n++;return `${prefix}${n}`;};
export const addMarkup=(s:PlanSheet,m:NewMarkup):{sheet:PlanSheet;id:string}=>{const id=m.id??nextId('m',s.markups);return {sheet:{...s,markups:[...s.markups,{...m,id,createdAt:Date.now()} as Markup]},id};};
export const updateMarkup=(s:PlanSheet,id:string,patch:Partial<Markup>):PlanSheet=>({...s,markups:s.markups.map(m=>m.id===id?{...m,...patch} as Markup:m)});
/** Deleting a stamp also disconnects any cable run that started or ended on it. */
export const deleteMarkup=(s:PlanSheet,id:string):PlanSheet=>({...s,markups:s.markups.filter(m=>m.id!==id).map(m=>m.kind==='run'&&(m.from===id||m.to===id)?(()=>{const {from,to,...r}=m;return {...r,...(from!==id&&from?{from}:{}),...(to!==id&&to?{to}:{})} as Markup;})():m)});
export function moveMarkup(s:PlanSheet,id:string,dx:number,dy:number):PlanSheet{
 const mv=(p:PlanPt)=>({x:Math.round((p.x+dx)*10)/10,y:Math.round((p.y+dy)*10)/10});
 return {...s,markups:s.markups.map(m=>m.id!==id?m:'at' in m?{...m,at:mv(m.at)}:{...m,pts:m.pts.map(mv)} as Markup)};
}
export const vertices=(s:PlanSheet,layers?:ReadonlySet<PlanLayer>)=>s.markups.flatMap(m=>layers&&!layers.has(m.layer)?[]:'at' in m?[m.at]:m.pts);

/** Topmost markup under a point: stamps and notes first, then lines, then filled shapes. */
export function hitTest(s:PlanSheet,p:PlanPt,tolPx:number,layers?:ReadonlySet<PlanLayer>):string|undefined{
 const vis=s.markups.filter(m=>!layers||layers.has(m.layer)).slice().reverse();
 for(const m of vis)if('at' in m&&Math.hypot(m.at.x-p.x,m.at.y-p.y)<=tolPx*1.6)return m.id;
 for(const m of vis)if(!('at' in m)){const closed=m.kind==='area'||m.kind==='room'||m.kind==='cloud';const ring=closed?[...m.pts,m.pts[0]]:m.pts;
  for(let i=1;i<ring.length;i++)if(segDist(p,ring[i-1],ring[i])<=tolPx)return m.id;}
 for(const m of vis)if((m.kind==='area'||m.kind==='room')&&inside(p,m.pts))return m.id;
}
