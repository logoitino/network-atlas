/* Map layout for planner boards: non-overlapping rows using each device's real 2D footprint
   (panelSpec w/h, device x/y = centre). Rows top to bottom: internet → edge → core → distribution →
   servers → access blocks. An access block is an access switch (or a data-center RSW/leaf) with its
   endpoints (or servers and rack power) packed underneath it, so cables stay short. Any row wider than
   the target width wraps onto further lines; very large boards widen the target until the drawing fits
   the board's coordinate limits. Pure: returns a new board. */
import {MAX_X,MAX_Y,MIN_X,MIN_Y,at,type Board,type Device} from '../board.ts';
import {panelSpec} from '../panels.ts';

const GAP=40,ROW_GAP=90,BLOCK_GAP=70;
const ENDPOINT=new Set(['workstation','ap','phone']);
type Box={id:string;w:number;h:number};
const sizeCache=new WeakMap<Device,{w:number;h:number}>();
/* Rendered label metrics (Builder.tsx + builder-workflow.css at 100 % zoom): a role badge (r 9) at the faceplate's top-left
   corner, then text starting 20 px in, baseline 8 px above the faceplate: "● NAME" in 600 11px system-ui, then two spaces and
   the view sub-line ("Front" / "Ports (back of unit)" …) in 500 9.5px. Glyph widths are system-ui averages per class. */
const glyphW=(ch:string,px:number,bold:boolean)=>{const k=/[A-Z0-9#@%&MW]/.test(ch)?(/[MW@%]/.test(ch)?.9:.66):/[a-z]/.test(ch)?(/[mw]/.test(ch)?.8:/[iljtf]/.test(ch)?.3:.55):/[ .,:;'|!]/.test(ch)?.28:/[-–·()\/]/.test(ch)?.36:ch==='●'?.62:.6;return k*px*(bold?1.05:1);};
export const textW=(t:string,px:number,bold=false)=>[...t].reduce((a,c)=>a+glyphW(c,px,bold),0);
/** Box of the device's label on the 2D map (badge + name + sub-line), in board coordinates. */
export const labelBox=(d:Device)=>{const s=panelSpec(d),name=textW(`● ${d.name}`,11,true),sub=textW(`  ${s.view??''}`,9.5);
 return {x:d.x-s.w/2-2,y:d.y-s.h/2-8-13,w:Math.ceil(22+name+sub+4),h:17};};
let compact=false;const compactCache=new WeakMap<Device,{w:number;h:number}>();
const size=(d:Device)=>{const c=compact?compactCache:sizeCache;let z=c.get(d);if(!z){const s=panelSpec(d);z=compact?{w:Math.ceil(s.w),h:Math.ceil(s.h)}:{w:Math.ceil(Math.max(s.w,2*labelBox(d).w-s.w-4)),h:Math.ceil(s.h+52)};c.set(d,z);}return z;};
export type Row='isp'|'edge'|'core'|'dist'|'server'|'access';

export function layoutBoard(b:Board):Board{
 const nb=new Map<string,string[]>();
 for(const c of b.cables){(nb.get(c.a.device)??nb.set(c.a.device,[]).get(c.a.device)!).push(c.b.device);(nb.get(c.b.device)??nb.set(c.b.device,[]).get(c.b.device)!).push(c.a.device);}
 const raw=(id:string)=>(nb.get(id)??[]).map(x=>at(b,x)!).filter(Boolean);
 /** Logical neighbours: passive patch panels / fibre enclosures are looked through (a riser is one link). Patch panels keep their raw peers. */
 const peers=(id:string)=>{const me=at(b,id);if(me?.kind==='patch')return raw(id);const out=new Map<string,Device>(),seen=new Set([id]),q=[...raw(id)];
  while(q.length){const d=q.shift()!;if(seen.has(d.id))continue;seen.add(d.id);if(d.kind==='patch')q.push(...raw(d.id));else out.set(d.id,d);}return [...out.values()];};
 const campus=b.devices.some(d=>ENDPOINT.has(d.kind));
 const isAccess=(d:Device)=>d.kind==='switch'&&peers(d.id).some(p=>ENDPOINT.has(p.kind)||(!campus&&p.kind==='server'));
 const row=new Map<string,Row>(),child=new Map<string,string>();
 for(const d of b.devices){
  if(d.kind==='router')row.set(d.id,/isp|internet/i.test(d.name)?'isp':'dist');
  else if(d.kind==='firewall')row.set(d.id,'edge');
  else if(d.kind==='switch')row.set(d.id,isAccess(d)?'access':peers(d.id).some(p=>isAccess(p)||p.kind==='server')?'dist':'core');
 }
 // children of access blocks: endpoints on the switch; DC servers and rack power in the same rack
 for(const d of b.devices){
  if(row.has(d.id))continue;
  const up=peers(d.id).find(p=>row.get(p.id)==='access');
  if((ENDPOINT.has(d.kind)||(!campus&&d.kind==='server'))&&up){child.set(d.id,up.id);continue;}
  if(d.kind==='power'){const tor=b.devices.find(x=>row.get(x.id)==='access'&&x.rack&&x.rack===d.rack);if(tor){child.set(d.id,tor.id);continue;}}
  // a Wi-Fi client has no cable: draw it in the block of an AP that serves its SSID (same building first), so it sits within
  // radio range of that AP — sited boards associate over RF from these positions
  {const ssid=(d.net as {wifi?:{ssid?:string}}|undefined)?.wifi?.ssid;if(ssid&&!up&&d.kind!=='ap'){const pre=d.name.split('-')[0];const aps=b.devices.filter(x=>x.kind==='ap');
   const serves=(x:Device)=>((x.net as {ssids?:{name?:string;ssid?:string}[]}|undefined)?.ssids??[]).some(s=>(s.name??s.ssid)===ssid);
   const ap=aps.find(x=>serves(x)&&x.name.split('-')[0]===pre)??aps.find(x=>x.name.split('-')[0]===pre)??aps.find(serves)??aps[0];
   const sw=ap?peers(ap.id).find(p=>row.get(p.id)==='access'):undefined;if(sw){child.set(d.id,sw.id);continue;}}}
  if(d.kind==='server')row.set(d.id,'server');else if(up)child.set(d.id,up.id);else row.set(d.id,'server');
 }
 const pos=new Map<string,[number,number]>();
 const fits=(maxW:number)=>place(maxW);
 type Item={id:string;w:number;h:number};
 /** Pack items into lines no wider than `limit`; returns lines and the overall box. */
 const pack=(items:Item[],limit:number,gap=GAP)=>{const lines:Item[][]=[];let cur:Item[]=[],lw=0;
  for(const it of items){if(cur.length&&lw+gap+it.w>limit){lines.push(cur);cur=[];lw=0;}lw+=(cur.length?gap:0)+it.w;cur.push(it);}
  if(cur.length)lines.push(cur);
  // balance: spread items evenly over the same number of lines (no lone straggler on the last line)
  if(lines.length>1){const c=Math.ceil(items.length/lines.length),even:Item[][]=[];for(let i=0;i<items.length;i+=c)even.push(items.slice(i,i+c));
   if(even.length===lines.length&&even.every(l=>l.reduce((a,k)=>a+k.w,0)+gap*(l.length-1)<=limit))lines.splice(0,lines.length,...even);}
  const widths=lines.map(l=>l.reduce((a,k)=>a+k.w,0)+gap*(l.length-1)),heights=lines.map(l=>Math.max(...l.map(k=>k.h)));
  return {lines,widths,heights,w:Math.max(0,...widths),h:heights.reduce((a,v)=>a+v,0)+GAP*Math.max(0,lines.length-1)};};
 /** Place packed lines centred on cx starting at top y (local coordinates into `out`). */
 const put=(pk:ReturnType<typeof pack>,cx:number,y:number,out:Map<string,[number,number]>)=>{pk.lines.forEach((l,i)=>{let x=cx-pk.widths[i]/2;for(const k of l){out.set(k.id,[x+k.w/2,y+pk.heights[i]/2]);x+=k.w+(pk.lines[i].length>1?GAP:0);}y+=pk.heights[i]+GAP;});return y;};
 function place(maxW:number):number{
  pos.clear();
  // ---- access blocks: switch on top, its endpoints / rack servers / rack power packed underneath
  const blockOf=new Map<string,{id:string;w:number;h:number;local:Map<string,[number,number]>}>();
  for(const sw of b.devices.filter(d=>row.get(d.id)==='access')){
   const s=size(sw),kids=b.devices.filter(d=>child.get(d.id)===sw.id).map(d=>({id:d.id,...size(d)})).sort((p,q)=>p.h-q.h);
   const widest=Math.max(0,...kids.map(k=>k.w)),per=kids.length>4?3:2,kp=pack(kids,Math.max(s.w,per*widest+(per-1)*GAP+1));
   const w=Math.max(s.w,kp.w),local=new Map<string,[number,number]>();
   local.set(sw.id,[w/2,s.h/2]);const h=kids.length?put(kp,w/2,s.h+GAP,local)-GAP:s.h;
   blockOf.set(sw.id,{id:sw.id,w,h,local});
  }
  // ---- groups: a distribution/core pair (or branch router, or fabric planes) with the access blocks and servers under it
  const ups=(id:string)=>peers(id).filter(p=>row.get(p.id)==='dist').map(p=>p.id);
  const claimed=new Set<string>(),groups:{heads:string[];blocks:string[];servers:string[]}[]=[];
  const keyOf=(id:string)=>ups(id).sort().join('|');
  for(const sw of b.devices.filter(d=>row.get(d.id)==='access')){
   const k=keyOf(sw.id);let g=groups.find(x=>(x as {key?:string}).key===k);
   if(!g){g={heads:ups(sw.id).filter(h=>!claimed.has(h)),blocks:[],servers:[]};(g as {key?:string}).key=k;g.heads.forEach(h=>claimed.add(h));groups.push(g);}
   g.blocks.push(sw.id);
  }
  for(const d of b.devices.filter(d=>row.get(d.id)==='dist'&&!claimed.has(d.id))){
   const mates=peers(d.id).filter(p=>row.get(p.id)==='dist'&&!claimed.has(p.id)&&p.kind===d.kind);
   const g={heads:[d.id,...mates.map(m=>m.id)],blocks:[],servers:[]};g.heads.forEach(h=>claimed.add(h));groups.push(g);
  }
  const grouped=new Set<string>();
  for(const s of b.devices.filter(d=>row.get(d.id)==='server')){const up=peers(s.id).map(p=>p.id).find(id=>claimed.has(id));const g=up&&groups.find(x=>x.heads.includes(up));if(g){g.servers.push(s.id);grouped.add(s.id);}}
  const gbox=groups.filter(g=>g.heads.length||g.blocks.length||g.servers.length).map(g=>{
   const local=new Map<string,[number,number]>();
   const heads=pack(g.heads.map(id=>({id,...size(at(b,id)!)})),maxW),srv=pack(g.servers.map(id=>({id,...size(at(b,id)!)})),maxW);
   const blocks=pack(g.blocks.map(id=>blockOf.get(id)!),maxW,BLOCK_GAP);
   const w=Math.max(heads.w,srv.w,blocks.w);let y=0;
   if(heads.lines.length)y=put(heads,w/2,y,local)+ROW_GAP-GAP;
   if(srv.lines.length)y=put(srv,w/2,y,local)+ROW_GAP-GAP;
   blocks.lines.forEach((l,i)=>{let x=w/2-blocks.widths[i]/2;for(const bk of l){const bb=blockOf.get(bk.id)!;for(const [id,[lx,ly]] of bb.local)local.set(id,[x+lx,y+ly]);x+=bk.w+BLOCK_GAP;}y+=blocks.heights[i]+ROW_GAP;});
   return {w,h:y-ROW_GAP,local};
  });
  // ---- pack groups side by side, wrapping at maxW
  const gi=pack(gbox.map((g,i)=>({id:String(i),w:g.w,h:g.h})),maxW,BLOCK_GAP*2),glines=gi.lines.map(l=>l.map(it=>gbox[Number(it.id)]));
  const xOf=new Map<string,number>(),gx:number[][]=[];
  for(const line of glines){const total=line.reduce((a,g)=>a+g.w,0)+BLOCK_GAP*2*(line.length-1);let x=-total/2;const xs:number[]=[];for(const g of line){xs.push(x);for(const [id,[lx]] of g.local)xOf.set(id,x+lx);x+=g.w+BLOCK_GAP*2;}gx.push(xs);}
  // ---- top rows (internet, edge, core, and anything not grouped), bottom-up for x
  const top:Row[]=['isp','edge','core','dist','server'],lines=new Map<Row,{id:string;x:number;w:number;h:number}[][]>();
  for(const r of ['server','dist','core','edge','isp'] as Row[]){
   const list=b.devices.filter(d=>row.get(d.id)===r&&!claimed.has(d.id)&&!grouped.has(d.id)).map((d,i)=>{const xs=peers(d.id).map(p=>xOf.get(p.id)).filter((v):v is number=>v!==undefined);return {d,want:xs.length?xs.reduce((a,v)=>a+v,0)/xs.length:i*400,...size(d)};}).sort((p,q)=>p.want-q.want);
   const rl:{id:string;x:number;w:number;h:number}[][]=[];let cur:{id:string;x:number;w:number;h:number}[]=[],lw=0;
   for(const it of list){if(cur.length&&lw+GAP+it.w>maxW){rl.push(cur);cur=[];lw=0;}lw+=(cur.length?GAP:0)+it.w;cur.push({id:it.d.id,x:it.want,w:it.w,h:it.h});}
   if(cur.length)rl.push(cur);
   for(const line of rl){
    let right=-Infinity;for(const it of line){const l=Math.max(it.x-it.w/2,right+GAP);it.x=l+it.w/2;right=l+it.w;}
    const le=line[0].x-line[0].w/2,re=line[line.length-1].x+line[line.length-1].w/2;let shift=0;
    if(re>maxW/2)shift=maxW/2-re;if(le+shift<-maxW/2)shift=-maxW/2-le;
    for(const it of line){it.x+=shift;xOf.set(it.id,it.x);}
   }
   lines.set(r,rl);
  }
  // ---- y, top-down
  let y=0;
  for(const r of top)for(const line of lines.get(r)??[]){const h=Math.max(...line.map(it=>it.h));for(const it of line)pos.set(it.id,[it.x,y+h/2]);y+=h+ROW_GAP;}
  glines.forEach((line,li)=>{const h=Math.max(...line.map(g=>g.h));line.forEach((g,gi)=>{for(const [id,[lx,ly]] of g.local)pos.set(id,[gx[li][gi]+lx,y+ly]);});y+=h+ROW_GAP+40;});
  return y;
 }
 const spanY=MAX_Y-MIN_Y-200,spanX=MAX_X-MIN_X-200;
 // Wrap rows at ~2200 px, widening the wrap only when that gives a drawing closer to a landscape screen
 // (≈1.8:1, what fit-to-view shows best) and the result stays inside the board's coordinate range.
 const bboxW=()=>{let l=Infinity,r=-Infinity;for(const [id,[x]] of pos){const w=size(at(b,id)!).w;l=Math.min(l,x-w/2);r=Math.max(r,x+w/2);}return r-l;};
 const widths=[2200,2600,3000,3400,3800,4400,5000,spanX];
 const choose=()=>{let pick:number|undefined,best=Infinity;for(const w of widths){const h=fits(w),bw=bboxW();if(h>spanY||bw>spanX)continue;const score=Math.abs(Math.log(bw/Math.max(1,h)/1.8))+(w-2200)/20000;if(score<best){best=score;pick=w;}}return pick;};
 // label room first; very large boards fall back to faceplate-only spacing so everything still fits the board's coordinates
 compact=false;let pick=choose();if(pick===undefined){compact=true;pick=choose()??widths[widths.length-1];}
 fits(pick);
 // bounding box → translate so the drawing starts at (80, 60) when it fits, else centre it in the legal area
 const xs=[...pos].map(([id,[x]])=>[x-size(at(b,id)!).w/2,x+size(at(b,id)!).w/2]).flat(),ys=[...pos].map(([id,[,y]])=>[y-size(at(b,id)!).h/2,y+size(at(b,id)!).h/2]).flat();
 const x0=Math.min(...xs),x1=Math.max(...xs),y0=Math.min(...ys),y1=Math.max(...ys);
 const dx=x1-x0+80<=MAX_X-40?80-x0:Math.max(MIN_X+100,MAX_X-100-(x1-x0))-x0,dy=y1-y0+60<=MAX_Y-40?60-y0:Math.max(MIN_Y+100,MAX_Y-100-(y1-y0))-y0;
 const clamp=(v:number,lo:number,hi:number)=>Math.round(Math.min(hi,Math.max(lo,v)));
 compact=false;
 return {...b,devices:b.devices.map(d=>{const p=pos.get(d.id);return p?{...d,x:clamp(p[0]+dx,MIN_X,MAX_X),y:clamp(p[1]+dy,MIN_Y,MAX_Y)}:d;})};
}

/** Axis-aligned footprint overlaps on the 2D map (pairs of device names). */
export function overlaps(b:Board,pad=0,o:{labels?:boolean}={}):[string,string][]{
 const box=b.devices.flatMap(d=>{const s=panelSpec(d),L=labelBox(d);return [{n:d.name,l:d.x-s.w/2-pad,r:d.x+s.w/2+pad,t:d.y-s.h/2-pad,bt:d.y+s.h/2+pad},...(o.labels?[{n:`${d.name} (label)`,l:L.x,r:L.x+L.w,t:L.y,bt:L.y+L.h}]:[])];}),out:[string,string][]=[];
 for(let i=0;i<box.length;i++)for(let j=i+1;j<box.length;j++){const a=box[i],c=box[j];if(a.l<c.r&&c.l<a.r&&a.t<c.bt&&c.t<a.bt)out.push([a.n,c.n]);}
 return out;
}
