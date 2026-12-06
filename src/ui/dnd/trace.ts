/* Physical cable trace: follow a run end to end through passive patch panels (front jumper → through-run → rear
   trunk → …), so a learner sees every cable, both printed end labels and where the link really terminates. */
import type {Board,Cable,Endpoint} from '../../board.ts';
import {at} from '../../board.ts';
import {patchPartner} from '../../panels.ts';
import {fibreRunOf} from '../../net/topology.ts';

export interface TraceHop{cable:Cable;from:Endpoint;to:Endpoint}
export interface TraceRun{hops:TraceHop[];start:Endpoint;end:Endpoint;panels:string[]}

const same=(a:Endpoint,b:Endpoint)=>a.device===b.device&&a.port===b.port;
const cableAtEnd=(b:Board,e:Endpoint,skip?:string)=>b.cables.find(c=>c.id!==skip&&(same(c.a,e)||same(c.b,e)));
const other=(c:Cable,e:Endpoint)=>same(c.a,e)?c.b:c.a;
/** Across a passive panel, the signal continues on the through-run partner port. */
function passThrough(b:Board,e:Endpoint):Endpoint|undefined{const d=at(b,e.device);if(!d||d.kind!=='patch')return undefined;const p=patchPartner(e.port);return p?{device:e.device,port:p}:undefined;}

/** Walk outward from one cable in both directions until an active port (or an empty panel side) ends the run. */
export function traceRun(b:Board,cableId:string):TraceRun|undefined{
 const c0=b.cables.find(c=>c.id===cableId);if(!c0)return undefined;
 // runs through MPO cassettes: follow the engine's light path (front LC position → rear MPO → trunk → far cassette position)
 const fr=fibreRunOf(b,cableId);if(fr&&fr.cables.length>1&&fr.cables.some(id=>{const c=b.cables.find(x=>x.id===id);return !!c&&(/^Mpo\d/.test(c.a.port)||/^Mpo\d/.test(c.b.port));})){
  const hops:TraceHop[]=[],panels:string[]=[];let cur:Endpoint=fr.ends[0];
  for(const id of fr.cables){const c=b.cables.find(x=>x.id===id);if(!c)break;const from=c.a.device===cur.device?c.a:c.b,to=other(c,from);hops.push({cable:c,from,to});if(at(b,to.device)?.kind==='patch')panels.push(to.device);cur=to;}
  return {hops,start:fr.ends[0],end:fr.ends[1],panels:[...new Set(panels)]};}
 const walk=(from:Endpoint,via:Cable):{hops:TraceHop[];end:Endpoint;panels:string[]}=>{
  const hops:TraceHop[]=[],panels:string[]=[];let cur=from,cab=via;const seen=new Set([via.id]);
  for(let i=0;i<16;i++){const nxt=passThrough(b,cur);if(!nxt)break;const c=cableAtEnd(b,nxt,cab.id);panels.push(cur.device);if(!c||seen.has(c.id))return {hops,end:nxt,panels};seen.add(c.id);const far=other(c,nxt);hops.push({cable:c,from:nxt,to:far});cur=far;cab=c;}
  return {hops,end:cur,panels};
 };
 const right=walk(c0.b,c0),left=walk(c0.a,c0);
 // left hops were walked outward from A: reverse them so the run reads start → end
 const leftRev=left.hops.slice().reverse().map(h=>({cable:h.cable,from:h.to,to:h.from}));
 const hops=[...leftRev,{cable:c0,from:c0.a,to:c0.b},...right.hops];
 return {hops,start:left.end,end:right.end,panels:[...new Set([...left.panels,...right.panels])]};
}
/** Run through a port: its cable's run, or undefined for a free port. */
export function traceFromPort(b:Board,e:Endpoint):TraceRun|undefined{const c=cableAtEnd(b,e);return c?traceRun(b,c.id):undefined;}
