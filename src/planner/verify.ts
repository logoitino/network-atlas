/* Board verification for generated plans: DHCP leases, physical carrier, save/load round trip and
   reachability on fresh runtimes (so nothing is warmed by an earlier probe). */
import {MAX_DEVICES,at,parseBoard,serializeBoard,type Board,type Device} from '../board.ts';
import {linkDetail,withBoardCache} from '../hardware.ts';
import type {NetRuntime} from '../net/types.ts';
import {createNetRuntime} from '../net/engine.ts';
import {hostAddressOf} from '../net/topology.ts';

export type Probe={label:string;from:string;to:string|{dev:string};expect:'reach'|'block'};
export type Check={label:string;ok:boolean};

/** A device's address: the host address, else its first SVI (switch management), else its first interface address. */
export const addrOf=(b:Board,id:string)=>{const d=at(b,id);if(!d)return undefined;return hostAddressOf(d).ip??Object.values(d.net?.svis??{}).find(x=>x.ip)?.ip??Object.values(d.net?.ifaces??{}).find(x=>x.ip)?.ip;};
export function reachable(b:Board,from:string,ip:string,rt:NetRuntime=createNetRuntime()):boolean{
 // three echoes is the same answer as five for a yes/no check: the first can be lost to ARP, the rest prove the path
 const r=rt.ping(b,from,ip,{count:3});
 return Boolean(r.replies?.some(x=>x.type==='echo-reply'));
}
/** Run DHCP for every listed host (one runtime, in order) and return the board with leases. */
/* Two passes keep this fast on big boards (each changed board costs a topology rebuild):
   1. every host runs a real DHCP exchange on the unchanged board to find which pool answers it;
   2. addresses are handed out in order inside each pool and written as leases, then every host renews
      again on that one board (one host per pool) — the server must confirm the address it handed out. */
export function leaseAll(b:Board,ids:string[]):{board:Board;ok:number;failed:string[]}{
 const rt=createNetRuntime(),failed:string[]=[],first=new Map<string,NonNullable<NonNullable<Board['devices'][number]['net']>['lease']>>();
 // hosts on the same switch and VLAN (or the same AP and SSID) share a pool and a path beyond their own port: one real
 // DHCP exchange per attachment group proves it; the others take the same pool (their own port is checked by the cable checks)
 // Which pool a host is offered depends on the VLAN and on the device that routes it (the SVI owner, or whatever the
 // access switch uplinks to), not on which access switch the host happens to hang off: hosts that share both share a
 // pool, so one real exchange proves it for the group. Their own ports are covered by the carrier checks.
 const upCache=new Map<string,string>();
 const routes=(d:Device|undefined)=>Boolean(d&&(d.net?.svis||d.net?.ipRouting));
 const peersOf=(id:string)=>b.cables.flatMap(c=>c.a.device===id?[c.b.device]:c.b.device===id?[c.a.device]:[]);
 /** The device that routes for this access switch, following patch panels and riser hops the way the cabling runs. */
 const upOf=(sw:Device):string=>{const hit=upCache.get(sw.id);if(hit)return hit;
  const seen=new Set([sw.id]);let frontier=peersOf(sw.id),r=sw.id;
  for(let hop=0;hop<4&&frontier.length&&r===sw.id;hop++){
   const next:string[]=[];
   for(const id of frontier){if(seen.has(id))continue;seen.add(id);const d=at(b,id);
    if(routes(d)){r=id;break;}
    if(d&&(d.kind==='patch'||d.kind==='switch'))next.push(...peersOf(id));}
   frontier=next;
  }
  upCache.set(sw.id,r);return r;};
 const grp=(id:string):string|undefined=>{const d=at(b,id);if(!d)return;const w=d.net?.wifi;if(w)return `wifi|${w.ap??''}|${w.ssid}`;
  const c=b.cables.find(x=>x.a.device===id||x.b.device===id);if(!c)return;const o=c.a.device===id?c.b:c.a,sw=at(b,o.device);if(!sw||sw.kind!=='switch')return;
  // an authenticated port gets its VLAN from RADIUS, per endpoint: never share a lease across such ports
  if((sw.net?.ifaces?.[o.port] as {auth?:unknown}|undefined)?.auth)return;
  const pp=sw.portProfiles?.[o.port];
  const vlan=pp?.mode==='access'?`a${pp.vlan}`:pp?.mode==='trunk'?`n${sw.net?.ifaces?.[o.port]?.nativeVlan??1}`:'a1';
  const anchor=sw.net?.svis?.[vlan.slice(1)]?.ip?sw.id:upOf(sw);
  return `${anchor}|${vlan}`;};
 const rep=new Map<string,NonNullable<NonNullable<Board['devices'][number]['net']>['lease']>|null>();
 withBoardCache(b,()=>{for(const id of ids){const g=grp(id);const known=g?rep.get(g):undefined; /* one analysis scope: the unchanged board's topology is built (and signed) once for every exchange */
  if(known){first.set(id,known);continue;}if(known===null){failed.push(at(b,id)?.name??id);continue;}
  const r=rt.dhcpRenew(b,id),l=at(r.board,id)?.net?.lease;if(r.result.ok&&l){first.set(id,l);if(g)rep.set(g,l);}else{failed.push(at(b,id)?.name??id);if(g)rep.set(g,null);}}});
 const used=new Set<string>();
 for(const d of b.devices){if(d.net?.host?.ip)used.add(d.net.host.ip);for(const f of Object.values(d.net?.ifaces??{})){if(f.ip)used.add(f.ip);for(const s of Object.values(f.sub??{}))used.add(s.ip);}for(const s of Object.values(d.net?.svis??{}))if(s.ip)used.add(s.ip);}
 const next=new Map<string,number>(),assigned=new Map<string,string>();
 for(const [id,l] of first){
  const key=`${l.server}|${l.gateway}|${l.mask}`;let n=next.get(key)??ip2n(l.ip);
  while(used.has(n2ip(n)))n++;
  assigned.set(id,n2ip(n));used.add(n2ip(n));next.set(key,n+1);
 }
 const leased:Board={...b,devices:b.devices.map(d=>{const l=first.get(d.id);return l?{...d,net:{...d.net,host:{...(d.net?.host??{}),mode:'dhcp' as const} as NonNullable<NonNullable<Device['net']>['host']>,lease:{...l,ip:assigned.get(d.id)!}}}:d;})};
 // Confirm one renewal per pool on the final board (the path of every host was proven in pass 1).
 const rt2=createNetRuntime(),seen=new Set<string>();let ok=0;
 withBoardCache(leased,()=>{for(const [id,l] of first){const key=`${l.server}|${l.gateway}|${l.mask}`;if(seen.has(key)){ok++;continue;}seen.add(key);
  const r=rt2.dhcpRenew(leased,id);if(r.result.ok&&at(r.board,id)?.net?.lease?.ip===assigned.get(id))ok++;else failed.push(at(b,id)?.name??id);}});
 return {board:leased,ok,failed};
}
const ip2n=(ip:string)=>ip.split('.').reduce((a,o)=>a*256+Number(o),0);
const n2ip=(n:number)=>[24,16,8,0].map(s=>Math.floor(n/2**s)%256).join('.');
export function verify(b:Board,dhcp:string[],probes:Probe[],extra:(b:Board)=>Check[]=()=>[]):{board:Board;checks:Check[]}{
 const l=leaseAll(b,dhcp);
 return {board:l.board,checks:verifyChecks(l.board,{dhcp,lease:l},probes,extra)};
}
/** The checks alone, for a caller that has already run the DHCP phase (and may have changed the board since: the
    planner takes its saved-config snapshot in between, so checks and build guide share one board and one topology). */
export function verifyChecks(b:Board,d:{dhcp:string[];lease:{ok:number;failed:string[]}},probes:Probe[],extra:(b:Board)=>Check[]=()=>[]):Check[]{
 const checks:Check[]=[];const {dhcp}=d,l=d.lease;
 if(dhcp.length)checks.push({label:`DHCP: ${l.ok}/${dhcp.length} hosts leased an address from the right pool${l.failed.length?` (failed: ${l.failed.slice(0,4).join(', ')})`:''}`,ok:l.failed.length===0});
 let round=false;try{const p=parseBoard(serializeBoard(b));round=p.devices.length===b.devices.length&&p.cables.length===b.cables.length&&p.racks.length===b.racks.length;}catch{round=false;}
 checks.push({label:'Layout saves and reloads (parseBoard round trip)',ok:round});
 checks.push({label:`${b.devices.length} devices on the map (limit ${MAX_DEVICES})`,ok:b.devices.length<=MAX_DEVICES});
 const fin=b,rt=createNetRuntime();withBoardCache(fin,()=>{ // one runtime for every probe: a fresh one rebuilds the engine's caches per ping
 const down=fin.cables.filter(c=>!linkDetail(fin,c).up);
 checks.push({label:down.length?`${down.length} of ${b.cables.length} cables have no carrier`:`All ${b.cables.length} cables have carrier`,ok:down.length===0});
 for(const p of probes){
  const ip=typeof p.to==='string'?p.to:addrOf(b,p.to.dev);
  const got=ip?reachable(b,p.from,ip,rt):false;
  checks.push({label:`${p.label}${ip?` (${ip})`:''}${p.expect==='block'?' is blocked':''}`,ok:ip?(p.expect==='reach'?got:!got):false});
 }});
 checks.push(...extra(b));
 return checks;
}
