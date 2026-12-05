import type {Board,Cable,Device,Endpoint,PortProfile} from './board.ts';
import {at,carrier} from './board.ts';
import {deviceOnline,linkDetail,portOptic,type OpticKind} from './hardware.ts';
export type Hop={cable:string;from:string;to:string;frame:string;detail:string;ok:boolean};
export const portProfile=(d:Device,p:string):PortProfile=>d.portProfiles?.[p]??{mode:'access',vlan:d.vlan};
export function vlanList(raw:string):number[]|null{const parts=raw.trim().split(/\s*,\s*/);if(parts.length>32||parts.some(s=>!/^\d{1,4}$/.test(s)||Number(s)<1||Number(s)>4094))return null;return [...new Set(parts.map(Number))].sort((a,b)=>a-b);}
export function diagnosePath(b:Board,from:string,to:string):{links:string[];message:string;hops:Hop[]}{
 const a=at(b,from),z=at(b,to),out=(message:string,hops:Hop[]=[])=>({links:hops.filter(x=>x.ok).map(x=>x.cable),message,hops});
 if(!a||!z||a===z||a.kind==='patch'||z.kind==='patch')return out('Choose two different devices, not passive patch panels.');
 if(!deviceOnline(a)||!deviceOnline(z)){const down=!deviceOnline(a)?a:z;return out(down.power?`${down.name} has no chassis power (both PSU 1 and PSU 2 unseated).`:'An endpoint is powered off.');}
 if(a.vlan!==z.vlan&&a.kind!=='switch'&&z.kind!=='switch')return out('Endpoints are on different VLANs. This builder does not route between them.');const vlan=a.vlan;
 const profile=(d:Device,e:Endpoint)=>d.kind==='patch'?null:portProfile(d,e.port);
 type Edge={c:Cable;src:Endpoint;dst:Endpoint};type Node={id:string;edges:Edge[]};
 // Passive panels carry the optical signal and 802.1Q tag unchanged across the patched run.
 function check(edges:Edge[]):Hop[]{const hops:Hop[]=[];let wire:'tagged'|'untagged'='untagged';let tx:PortProfile|null=null;let txOptic:OpticKind|null=null;for(const {c,src,dst} of edges){const x=at(b,src.device)!,y=at(b,dst.device)!;const txHere=profile(x,src),rx=profile(y,dst);if(txHere){tx=txHere;wire=txHere.mode==='trunk'?'tagged':'untagged';}if(x.kind!=='patch')txOptic=c.media==='fiber'?portOptic(x,src.port):null;let detail='';let error='';const has=(v:PortProfile)=>v.mode==='access'?v.vlan===vlan:v.allowed.includes(vlan);
  if(!carrier(b,c)){error=linkDetail(b,c).reason;}
  else if(c.media==='fiber'&&y.kind!=='patch'&&txOptic&&portOptic(y,dst.port)!==txOptic)error=`Optical mismatch across patched fiber (no carrier): ${txOptic} cannot link with ${portOptic(y,dst.port)}.`;
  else if(tx&&!has(tx))error=`Sending port does not carry VLAN ${vlan}.`;
  else if(rx&&rx.mode!==(wire==='tagged'?'trunk':'access'))error='Tagged/untagged mode mismatch. Native VLAN is not modeled.';
  else if(rx&&!has(rx))error=rx.mode==='trunk'?`Receiving trunk does not allow VLAN ${vlan}.`:`Receiving access port is in VLAN ${rx.vlan}, not VLAN ${vlan}.`;
  else detail=y.kind==='patch'?'Passive patch preserves the optical signal.':wire==='tagged'?`Receiving trunk accepts tagged VLAN ${vlan}.`:`Receiving access port accepts untagged traffic for VLAN ${vlan}.`;
  hops.push({cable:c.id,from:`${x.name} · ${src.port}`,to:`${y.name} · ${dst.port}`,frame:wire==='tagged'?`802.1Q VLAN ${vlan}`:'Untagged',detail:error||detail,ok:!error});if(error)break;
 }return hops;}
 function find(active:boolean){const q:Node[]=[{id:from,edges:[]}],seen=new Set([from]);while(q.length){const n=q.shift()!;if(n.id===to)return n.edges;const d=at(b,n.id)!;if(n.id!==from&&d.kind!=='switch'&&d.kind!=='patch')continue;for(const c of b.cables){const e=c.a.device===n.id?{c,src:c.a,dst:c.b}:c.b.device===n.id?{c,src:c.b,dst:c.a}:null;if(!e||n.edges.some(x=>x.c.id===c.id))continue;const next=at(b,e.dst.device)!;const edges=[...n.edges,e];const hops=active?check(edges):[];const sig=next.kind==='patch'?`${next.id}/${e.dst.port}/${hops.at(-1)?.frame||''}`:next.id;if(seen.has(sig)||hops.some(h=>!h.ok))continue;seen.add(sig);q.push({id:next.id,edges});}}return null;}
 const good=find(true);if(good)return out(`VLAN ${vlan}: modeled Layer 2 path through ${good.length} cable${good.length===1?'':'s'}. This is not a packet capture.`,check(good));const physical=find(false);if(physical){const hops=check(physical);return out('Path blocked: '+hops.at(-1)?.detail,hops);}return out('No cabled Layer 2 path. Check connections and device roles.');
}
