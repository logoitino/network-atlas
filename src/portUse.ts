/* What a cabled port is used for: separate lanes or one port. One rule for the link state, Automatic cabling, the interface list and the
   upgrade of old saves. Kept apart from net/optlink.ts so board.ts can use it while a save is read. */
import type {Board,Cable} from './board.ts';
import {BREAKOUT,breakoutWant,portOptic} from './cabling.ts';
import {QSFP_OPTICS,isQsfpOptic} from './optics.ts';
import {cassetteInfo,isMpoAdapter,isMpoPort,mpoPartner} from './net/fiberPath.ts';

/** Lanes of a parallel module on an MPO trunk, and what each one runs (Gb/s): 40G SR4 = 4 × 10, 100G SR4 = 4 × 25, 400G DR4 = 4 × 100, SR8 / DR8 = 8 lanes. */
export function moduleLanes(o:string|undefined):{legs:number;leg:number}|undefined{const rate=isQsfpOptic(o as never)?QSFP_OPTICS[o as keyof typeof QSFP_OPTICS]?.rate:undefined;
 const legs=/[SDV]R8/.test(String(o))||/^2x[SDV]R4/.test(String(o))?8:/^X?[SDV]R4/.test(String(o))?4:0;return rate&&legs?{legs,leg:rate/legs}:undefined;}
/** How the cable in a port uses it: as separate lanes (a breakout cable, or an MPO trunk into a breakout cassette), or as one port.
    Undefined while that is not known: no cable, an MPO run that ends nowhere yet, or a pair-wise cassette (which cannot link either way). */
export function portUse(b:Board,e:{device:string;port:string}):{legs:number;leg:number;cassette?:string}|'whole'|undefined{
 const same=(x:{device:string;port:string},y:{device:string;port:string})=>x.device===y.device&&x.port===y.port;
 let c=b.cables.find(x=>same(x.a,e)||same(x.b,e));if(!c)return;
 if(c.type&&BREAKOUT[c.type]){const w=breakoutWant(b,c);return w&&same(w.head,e)?{legs:w.legs,leg:w.legG}:'whole';}
 let far=same(c.a,e)?c.b:c.a;
 for(let guard=0;guard<64;guard++){const d=b.devices.find(x=>x.id===far.device);if(!d)return;if(d.kind!=='patch'||!isMpoPort(far.port))return 'whole';
  if(!isMpoAdapter(d)){const ci=cassetteInfo(d),m=moduleLanes(portOptic(b.devices.find(x=>x.id===e.device)!,e.port));return ci?.breakoutLanes&&m?{legs:Math.min(ci.breakoutLanes,m.legs),leg:m.leg,cassette:d.name}:undefined;}
  const on={device:d.id,port:mpoPartner(far.port)??''},next=b.cables.find(x=>x!==c&&(same(x.a,on)||same(x.b,on)));if(!next)return;c=next;far=same(next.a,on)?next.b:next.a;}
 return;
}
/** Device ports at the ends of the run this cable belongs to, through MPO adapter panels. */
export function runEnds(b:Board,c:Cable):{device:string;port:string}[]{const out:{device:string;port:string}[]=[];
 for(const s of [c.a,c.b]){let e=s,cur=c;for(let guard=0;guard<64;guard++){const d=b.devices.find(x=>x.id===e.device);if(!d)break;if(d.kind!=='patch'){out.push(e);break;}if(!isMpoAdapter(d))break;
  const p=mpoPartner(e.port),next=b.cables.find(x=>x!==cur&&[x.a,x.b].some(y=>y.device===d.id&&y.port===p));if(!next)break;cur=next;e=next.a.device===d.id&&next.a.port===p?next.b:next.a;}}
 return out;}
