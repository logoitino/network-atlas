/* v39 Diagram view: automatic hierarchical layout. Rows follow the facts' tiers (Internet/ISP → edge/WAN → firewall → core →
   distribution → access → wireless → servers / endpoints). Within a row devices are ordered to minimise crossings
   (barycentre sweeps down and up), redundant pairs (same tier, same neighbours) sit side by side and mirror about the
   centre, and endpoints group under the switch they plug into. Manual drags live in board.diagramLayout and win. */
import type {DiagramFacts} from './facts';

export type Pt={x:number;y:number};
export const ROW_GAP=190,COL_GAP=190,HOST_GAP=170;

export function autoLayout(f:{devices:Pick<DiagramFacts['devices'][number],'id'|'tier'|'rank'>[];links:{a:{device:string};b:{device:string};cableId?:string}[];tiers:DiagramFacts['tiers'];physicalLinks?:DiagramFacts['physicalLinks']},/** a device's drawn width (icon, name, callout) so neighbours never overlap */width?:(id:string)=>number):Map<string,Pt>{
 const ids=f.devices.map(d=>d.id),adj=new Map<string,Set<string>>(ids.map(i=>[i,new Set()])),tierOf=new Map(f.devices.map(d=>[d.id,d.tier]));
 for(const l of f.links){if(l.a.device===l.b.device||l.cableId)continue;adj.get(l.a.device)?.add(l.b.device);adj.get(l.b.device)?.add(l.a.device);}
 // Physical cords position facility gear near the network equipment, not the reverse.
 for(const l of [...(f.physicalLinks??[]),...f.links.filter(l=>l.cableId)])for(const [a,b] of [[l.a,l.b],[l.b,l.a]])if(a.device!==b.device&&tierOf.get(a.device)==='facility')adj.get(a.device)?.add(b.device);
 const isLeaf=(t:string)=>t==='endpoint'||t==='server'||t==='wireless';
 // rows: infrastructure tiers keep their rank; endpoints / servers attach under their switch
 const rowsOf=new Map<number,string[]>(),rankOf=new Map<string,number>();
 // all leaves (APs, servers, endpoints) share one bottom row, like a printed diagram: no line runs through a host above it
 const leafRank=Math.min(...f.devices.filter(d=>isLeaf(d.tier)).map(d=>d.rank??0),Infinity);
 for(const d of f.devices){const r=isLeaf(d.tier)&&Number.isFinite(leafRank)?leafRank:(d.rank??0);rankOf.set(d.id,r);(rowsOf.get(r)??rowsOf.set(r,[]).get(r)!).push(d.id);}
 const ranks=[...rowsOf.keys()].sort((a,b)=>a-b);
 // compact empty ranks: rows are consecutive
 const rowIdx=new Map(ranks.map((r,i)=>[r,i]));
 const order=new Map<number,string[]>(ranks.map(r=>[r,[...rowsOf.get(r)!].sort()]));
 const pos=(r:number,id:string)=>order.get(r)!.indexOf(id);
 const bary=(id:string,useRanks:number[])=>{const ns=[...adj.get(id)!].filter(n=>useRanks.includes(rankOf.get(n)!));if(!ns.length)return undefined;return ns.reduce((a,n)=>a+pos(rankOf.get(n)!,n)/Math.max(1,order.get(rankOf.get(n)!)!.length-1||1),0)/ns.length;};
 for(let sweep=0;sweep<4;sweep++){const seq=sweep%2===0?ranks:[...ranks].reverse();
  for(const r of seq){const i=ranks.indexOf(r),near=[ranks[i-1],ranks[i+1]].filter((x):x is number=>x!==undefined),ref=sweep%2===0?near.slice(0,1):near.slice(-1);
   const row=order.get(r)!,keyed=row.map((id,k)=>({id,b:bary(id,ref.length?ref:near)??k/Math.max(1,row.length-1)}));keyed.sort((a,b)=>a.b-b.b||a.id.localeCompare(b.id));order.set(r,keyed.map(k=>k.id));}}
 // redundant pairs: same tier and the same neighbour set → adjacent
 for(const r of ranks){const row=order.get(r)!,sig=(id:string)=>[...adj.get(id)!].sort().join(',');
  for(let i=0;i<row.length;i++)for(let j=i+2;j<row.length;j++)if(sig(row[i])&&sig(row[i])===sig(row[j])&&tierOf.get(row[i])===tierOf.get(row[j])){const [m]=row.splice(j,1);row.splice(i+1,0,m);break;}}
 // x: infrastructure rows centred; leaf rows group under their parent
 const out=new Map<string,Pt>(),widths:number[]=[];
 for(const r of ranks){const row=order.get(r)!,leaf=row.every(id=>isLeaf(tierOf.get(id)!));widths.push((row.length-1)*(leaf?HOST_GAP:COL_GAP));}
 const maxW=Math.max(0,...widths);
 for(const r of ranks){const row=order.get(r)!,facility=row.every(id=>tierOf.get(id)==='facility'),y=rowIdx.get(r)!*ROW_GAP-(facility&&r!==ranks[0]?80:0),leaf=row.length>0&&(facility||row.every(id=>isLeaf(tierOf.get(id)!)));
  if(!leaf){const gap=Math.max(COL_GAP,row.length>1?Math.min(COL_GAP*4,maxW*.92/(row.length-1)):COL_GAP); /* small rows spread toward the widest row (redundant pairs sit wide apart, like a printed diagram) */
   const xs=[0];for(let k=1;k<row.length;k++){const need=width?(width(row[k-1])+width(row[k]))/2+36:0;xs.push(xs[k-1]+Math.max(gap,need));}
   const mid=(xs[0]+xs[xs.length-1])/2;row.forEach((id,k)=>out.set(id,{x:Math.round(xs[k]-mid),y}));continue;}
  // leaves: under the mean x of their placed parents, then spread to HOST_GAP without overlap
  const want=row.map(id=>{const ps=[...adj.get(id)!].map(n=>out.get(n)).filter((p):p is Pt=>Boolean(p));return {id,x:ps.length?ps.reduce((a,p)=>a+p.x,0)/ps.length:0};}).sort((a,b)=>a.x-b.x);
  for(let k=1;k<want.length;k++){const g=Math.max(HOST_GAP,width?(width(want[k-1].id)+width(want[k].id))/2+24:0);if(want[k].x<want[k-1].x+g)want[k].x=want[k-1].x+g;}
  const shift=(want.length?(want[0].x+want[want.length-1].x)/2:0)-(want.length?want.reduce((a,w)=>a+w.x,0)/want.length:0);
  for(const w of want)out.set(w.id,{x:Math.round(w.x-shift*.5),y});}
 // mirror symmetric pairs about their common parent's x
 return out;
}

/** Placed positions: manual entries from board.diagramLayout, the rest from the auto layout (manual entries kept). */
export function placed(auto:Map<string,Pt>,manual?:Record<string,Pt>):Map<string,Pt>{
 if(!manual)return auto;const m=new Map(auto);for(const [k,v] of Object.entries(manual))if(m.has(k))m.set(k,v);return m;
}
