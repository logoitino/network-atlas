import type {Board,Cable,Device,Endpoint,PortProfile} from './board.ts';
import {qsaInner} from './optics.ts';
import {at,carrier} from './board.ts';
import {deviceOnline,linkDetail,portOptic,type OpticKind} from './hardware.ts';
import {backplaneNeighbors} from './stacking.ts';
export type Hop={cable:string;from:string;to:string;frame:string;detail:string;ok:boolean};
export const portProfile=(d:Device,p:string):PortProfile=>d.portProfiles?.[p]??{mode:'access',vlan:d.vlan};
export function vlanList(raw:string):number[]|null{const parts=raw.trim().split(/\s*,\s*/);if(parts.length>32||parts.some(s=>!/^\d{1,4}$/.test(s)||Number(s)<1||Number(s)>4094))return null;return [...new Set(parts.map(Number))].sort((a,b)=>a-b);}
export function diagnosePath(b:Board,from:string,to:string):{links:string[];message:string;hops:Hop[]}{
 const a=at(b,from),z=at(b,to),out=(message:string,hops:Hop[]=[])=>({links:hops.filter(x=>x.ok).map(x=>x.cable),message,hops});
 if(!a||!z||a===z||a.kind==='patch'||z.kind==='patch')return out('Choose two different devices, not passive patch panels.');
 if(!deviceOnline(a)||!deviceOnline(z)){const down=!deviceOnline(a)?a:z;return out(down.power?`${down.name} has no chassis power (both PSU 1 and PSU 2 unseated).`:'An endpoint is powered off.');}
 if(a.vlan!==z.vlan&&a.kind!=='switch'&&z.kind!=='switch')return out('Endpoints are on different VLANs: Layer 2 alone cannot join them. Route between the VLANs (router-on-a-stick or L3 switch SVIs) and test with Send test ping or ping.');const vlan=a.vlan;
 const profile=(d:Device,e:Endpoint)=>d.kind==='patch'?null:portProfile(d,e.port);
 type Step={kind:'cable';c:Cable;src:Endpoint;dst:Endpoint}|{kind:'stack';srcId:string;dstId:string;id:string};
 type Node={id:string;steps:Step[]};
 function check(steps:Step[]):Hop[]{const hops:Hop[]=[];let wire:'tagged'|'untagged'='untagged';let tx:PortProfile|null=null;let txOptic:OpticKind|null=null;for(const st of steps){
  if(st.kind==='stack'){
   const x=at(b,st.srcId)!,y=at(b,st.dstId)!;
   wire='tagged';tx=null;txOptic=null;
   hops.push({cable:st.id,from:`${x.name} · StackBackplane`,to:`${y.name} · StackBackplane`,frame:`Stack ring · VLAN ${vlan}`,detail:`Switch stack backplane carries VLAN ${vlan} across stacked members.`,ok:true});
   continue;
  }
  const {c,src,dst}=st,x=at(b,src.device)!,y=at(b,dst.device)!;
  const txHere=profile(x,src),rx=profile(y,dst);if(txHere){tx=txHere;wire=txHere.mode==='trunk'?'tagged':'untagged';}if(x.kind!=='patch')txOptic=c.media==='fiber'?portOptic(x,src.port):null;let detail='';let error='';const has=(v:PortProfile)=>v.mode==='access'?v.vlan===vlan:v.allowed.includes(vlan);
  if(!carrier(b,c)){error=linkDetail(b,c).reason;}
  else if(c.media==='fiber'&&y.kind!=='patch'&&txOptic&&portOptic(y,dst.port)!==txOptic&&qsaInner(txOptic)!==portOptic(y,dst.port)&&qsaInner(portOptic(y,dst.port))!==txOptic)error=`Optical mismatch across patched fiber (no carrier): ${txOptic} cannot link with ${portOptic(y,dst.port)}.`;
  else if(tx&&!has(tx))error=`Sending port does not carry VLAN ${vlan}.`;
  else if(rx&&rx.mode!==(wire==='tagged'?'trunk':'access'))error='Tagged/untagged mode mismatch. Native VLAN is not modeled.';
  else if(rx&&!has(rx))error=rx.mode==='trunk'?`Receiving trunk does not allow VLAN ${vlan}.`:`Receiving access port is in VLAN ${rx.vlan}, not VLAN ${vlan}.`;
  else detail=y.kind==='patch'?'Passive patch preserves the optical signal.':wire==='tagged'?`Receiving trunk accepts tagged VLAN ${vlan}.`:`Receiving access port accepts untagged traffic for VLAN ${vlan}.`;
  hops.push({cable:c.id,from:`${x.name} · ${src.port}`,to:`${y.name} · ${dst.port}`,frame:wire==='tagged'?`802.1Q VLAN ${vlan}`:'Untagged',detail:error||detail,ok:!error});if(error)break;
 }return hops;}
 function find(active:boolean){const q:Node[]=[{id:from,steps:[]}],seen=new Set([from]);while(q.length){const n=q.shift()!;if(n.id===to)return n.steps;const d=at(b,n.id)!;if(n.id!==from&&d.kind!=='switch'&&d.kind!=='patch')continue;
  for(const peer of backplaneNeighbors(b,d)){
   const sid=`stack:${[d.id,peer.id].sort().join(':')}`;
   if(n.steps.some(x=>x.kind==='stack'&&x.id===sid)||seen.has(peer.id))continue;
   const steps:Step[]=[...n.steps,{kind:'stack',srcId:d.id,dstId:peer.id,id:sid}];
   if(active&&check(steps).some(h=>!h.ok))continue;
   seen.add(peer.id);q.push({id:peer.id,steps});
  }
  for(const c of b.cables){const e=c.a.device===n.id?{kind:'cable' as const,c,src:c.a,dst:c.b}:c.b.device===n.id?{kind:'cable' as const,c,src:c.b,dst:c.a}:null;if(!e||n.steps.some(x=>x.kind==='cable'&&x.c.id===c.id))continue;const next=at(b,e.dst.device)!;const steps=[...n.steps,e];const hops=active?check(steps):[];const sig=next.kind==='patch'?`${next.id}/${e.dst.port}/${hops.at(-1)?.frame||''}`:next.id;if(seen.has(sig)||hops.some(h=>!h.ok))continue;seen.add(sig);q.push({id:next.id,steps});}}return null;}
 const good=find(true);if(good){const cCount=good.filter(x=>x.kind==='cable').length,sCount=good.filter(x=>x.kind==='stack').length;return out(`VLAN ${vlan}: modeled Layer 2 path through ${cCount} cable${cCount===1?'':'s'}${sCount?` and ${sCount} stack backplane hop${sCount===1?'':'s'}`:''}. This is not a packet capture.`,check(good));}
 const physical=find(false);if(physical){const hops=check(physical);return out('Path blocked: '+hops.at(-1)?.detail,hops);}return out('No cabled Layer 2 path. Check connections and device roles.');
}
