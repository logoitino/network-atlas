/* DHCP pool exclusions, read one way everywhere (B6-1). A pool's `excluded` list comes in every shape the lab stores:
   Apply / the planners keep compact runs ('10.1.10.1-10.1.10.20'), the Doctor's fixes and the Packet Tracer import keep IOS's
   `ip dhcp excluded-address A B` form ('A B'), and the CLI parsers (Junos / AOS-CX range, dnsmasq dhcp-range, UniFi, IOS sync)
   expand a range into one entry per address. A display that tested single addresses against that list as a Set missed every
   run, so an Apply-built pool showed its range starting at .1 while the engine leased .21. The engine's own reader
   (engine.ts, DHCP allocation) accepts the same three shapes. */
import {isIp,ip2n,n2ip,netOf,broadcastOf} from './ip.ts';

/** Sorted, merged numeric runs [low, high] of an exclusion list (bad entries are skipped). */
export function exclRuns(list:readonly string[]|undefined):[number,number][]{
 const r=(list??[]).flatMap(e=>{const [a,z]=String(e).trim().split(/\s*-\s*|\s+/);if(!isIp(a))return [];const lo=ip2n(a),hi=isIp(z)?ip2n(z):lo;return [[Math.min(lo,hi),Math.max(lo,hi)] as [number,number]];}).sort((x,y)=>x[0]-y[0]);
 const out:[number,number][]=[];for(const [a,z] of r){const l=out.at(-1);if(l&&a<=l[1]+1)l[1]=Math.max(l[1],z);else out.push([a,z]);}return out;}

/** True when `ip` falls in any excluded run. */
export const isExcluded=(ip:string,list:readonly string[]|undefined)=>{const n=ip2n(ip);return exclRuns(list).some(([a,z])=>n>=a&&n<=z);};

/** The first and last address a pool can lease: its host range minus the exclusions (undefined when nothing is left).
    The pool's dynamic range (`range`, Kea / isc-dhcp / dnsmasq / Windows) bounds it too, as it bounds the engine's allocation. */
type PoolLike={network:string;mask:string;excluded?:string[];range?:{start:string;end:string}};
/** Every free stretch a pool leases from, in order: its host range (bounded by `range`) minus the exclusions and any `skip` addresses
    (ones the server holds itself: an ASA / FTD range must not contain its interface address, FortiOS leaves the gateway out). FortiOS
    and PAN-OS print one ip-range per stretch (firewall.ts poolSpans); the other OSes print the first and last (`poolSpan`). */
export function freeSpans(p:PoolLike,o:{skip?:(string|undefined)[]}={}):{first:string;last:string}[]{
 if(!isIp(p.network)||!isIp(p.mask))return [];const base=ip2n(netOf(p.network,p.mask)),bc=ip2n(broadcastOf(p.network,p.mask));
 let lo=base+1;const hi0=p.range&&isIp(p.range.end)?Math.min(bc-1,ip2n(p.range.end)):bc-1;if(p.range&&isIp(p.range.start))lo=Math.max(lo,ip2n(p.range.start));
 const out:{first:string;last:string}[]=[];for(const [a,z] of exclRuns([...(p.excluded??[]),...(o.skip??[]).filter((x):x is string=>isIp(x))])){if(z<lo)continue;if(a>hi0)break;if(a>lo)out.push({first:n2ip(lo),last:n2ip(a-1)});lo=z+1;}
 if(lo<=hi0)out.push({first:n2ip(lo),last:n2ip(hi0)});return out;}

/** The first and last address a pool can lease (undefined when nothing is left): the ends of `freeSpans`. */
export function poolSpan(p:PoolLike,o:{skip?:(string|undefined)[]}={}):{first:string;last:string}|undefined{const f=freeSpans(p,o);return f.length?{first:f[0].first,last:f[f.length-1].last}:undefined;}

/** The exclusion runs as address pairs, for a CLI that prints one line per run (IOS `ip dhcp excluded-address A [B]`). */
export const exclPairs=(list:readonly string[]|undefined):{lo:string;hi:string}[]=>exclRuns(list).map(([a,z])=>({lo:n2ip(a),hi:n2ip(z)}));
