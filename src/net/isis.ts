/* Integrated IS-IS (ISO 10589 / RFC 1195 / RFC 5305 wide metrics) & BFD (RFC 5880) control-plane engine.
   Models ISO NET parsing (AFI + Area ID + 6-byte System ID + NSEL 00), Level-1 (intra-area: areas must match) and
   Level-2 (backbone/inter-area: areas may differ) adjacencies over active Layer-2 segments, L1→L2 route propagation,
   ATT-bit default route for L1-only routers, and vendor-accurate Administrative Distance (115 on Cisco/EOS/SONiC/RouterOS;
   preference 15 for L1 and 18 for L2 on Juniper Junos). */
import type {Board,Device} from '../board.ts';
import type {RouteEntry} from './types.ts';
import {isIp,netOf,maskLen,ip2n} from './ip.ts';

export type IsisLevel='level-1'|'level-2-only'|'level-1-2';
export type IsisNeighbor={
 systemId:string;      // hostname (CORE-XR) when dynamic hostname TLV 137 is active
 sysHex:string;        // 0000.0000.0002
 neighborId:string;    // device.id
 iface:string;         // local CLI interface name
 port?:string;         // local simulator slot
 peerIface:string;
 snpa:string;          // peer MAC or 'PtoP'
 ip?:string;           // peer IPv4 next-hop
 state:'Up'|'Init';
 level:'L1'|'L2'|'L1L2';
 holdTime:number;
 circuitId:string;
 p2p:boolean;
 area:string;
};
export type IsisLsp={
 lspId:string;         // CORE-IOS.00-00
 level:'L1'|'L2';
 seq:string;
 checksum:string;
 holdtime:number;
 att:0|1;
 prefixes:{cidr:string;metric:number}[];
 neighbors:{systemId:string;metric:number}[];
};
export type BfdNeighbor={
 neighborIp:string;
 neighborId:string;
 neighborName:string;
 iface:string;
 ldRd:string;
 state:'Up'|'Down';
 txMs:number;
 rxMs:number;
 mult:number;
 detectMs:number;
 protocols:string[];
};

export type IsisIfView={
 dev:Device;
 key:string;
 name:string;
 port?:string;
 kind:string;
 ip?:string;
 mask?:string;
 mac:string;
 up:boolean;
 isisOn:boolean;
 passive:boolean;
 metric:number;
 circuitType:IsisLevel;
 p2p:boolean;
};

export type IsisResult={
 neighbors:Map<string,IsisNeighbor[]>;
 lsdb:Map<string,IsisLsp[]>;
 routes:Map<string,RouteEntry[]>;
};

export function parseIsoNet(net?:string):{area:string;sysId:string;nsel:string}|undefined{
 if(!net)return undefined;
 const s=net.trim().toLowerCase();
 // Standard ISO NET: e.g. 49.0001.0000.0000.0001.00 or 49.0001.0010.0200.3004.00
 const parts=s.split('.');
 if(parts.length<5||parts.at(-1)!=='00')return undefined;
 const sysParts=parts.slice(-4,-1);
 if(sysParts.some(p=>!/^[0-9a-f]{4}$/.test(p)))return undefined;
 const areaParts=parts.slice(0,-4);
 if(!areaParts.length||areaParts.some(p=>!/^[0-9a-f]{2,4}$/.test(p)))return undefined;
 return {area:areaParts.join('.'),sysId:sysParts.join('.'),nsel:'00'};
}

const allowsL1=(lv:IsisLevel)=>lv==='level-1'||lv==='level-1-2';
const allowsL2=(lv:IsisLevel)=>lv==='level-2-only'||lv==='level-1-2';
const fmtMacDot=(mac:string)=>{const h=mac.replace(/[^0-9a-fA-F]/g,'').toLowerCase().padEnd(12,'0');return `${h.slice(0,4)}.${h.slice(4,8)}.${h.slice(8,12)}`;};
const csum=(s:string)=>{let h=0x4a3d;for(let i=0;i<s.length;i++)h=((h<<5)-h+s.charCodeAt(i))&0xffff;return '0x'+((h||0x1234)&0xffff).toString(16).padStart(4,'0').toUpperCase();};
const sysName=(d:Device)=>String((d.net as {hostname?:string}|undefined)?.hostname||d.name).replace(/\s+/g,'-');

export function isisAdFor(d:Device,level:'L1'|'L2'):number{
 const m=String(d.reference??d.modelKey??'').toLowerCase();
 if(/^(ex|qfx|mx|srx|ptx)\d/.test(m))return level==='L1'?15:18; // Juniper Junos: IS-IS L1 = 15, L2 = 18
 return 115; // Cisco IOS / IOS-XR / NX-OS, Arista EOS, SONiC FRR, MikroTik RouterOS = 115
}

export function extractIsisSpeaker(d:Device,ifs:{key:string;name:string;port?:string;kind:string;ip?:string;mask?:string;mac:string;up:boolean}[]):{
 net?:{area:string;sysId:string;nsel:string};
 isType:IsisLevel;
 bfd:boolean;
 ifViews:IsisIfView[];
}|undefined{
 const cfg=d.net?.isis;
 if(!cfg)return undefined;
 const parsed=parseIsoNet(cfg.net);
 if(!parsed)return undefined;
 const isType:IsisLevel=cfg.isType??'level-1-2';
 const passSet=new Set((cfg.passive??[]).map(x=>x.toLowerCase()));
 const ifViews:IsisIfView[]=ifs.map(i=>{
  const ic=i.port?d.net?.ifaces?.[i.port]?.isis:undefined;
  const loopIso=i.kind==='loop'&&Boolean(cfg.net);
  const on=Boolean(ic)||loopIso;
  const nmLow=i.name.toLowerCase(),ptLow=(i.port??'').toLowerCase();
  const passive=loopIso||Boolean(ic?.passive)||(cfg.passiveDefault?!passSet.has('!'+nmLow):passSet.has(nmLow)||passSet.has(ptLow));
  return {
   dev:d,key:i.key,name:i.name,port:i.port,kind:i.kind,ip:i.ip,mask:i.mask,mac:i.mac,up:i.up,
   isisOn:on,passive,metric:ic?.metric??10,circuitType:ic?.circuitType??isType,p2p:ic?.network==='point-to-point',
  };
 });
 return {net:parsed,isType,bfd:Boolean(cfg.bfd),ifViews};
}

export function runIsis(
 b:Board,
 routers:Device[],
 ifsByDev:Map<string,{key:string;name:string;port?:string;kind:string;ip?:string;mask?:string;mac:string;up:boolean}[]>,
 sameSegment:(aKey:string,bKey:string)=>boolean,
):IsisResult{
 const neighbors=new Map<string,IsisNeighbor[]>();
 const lsdb=new Map<string,IsisLsp[]>();
 const routes=new Map<string,RouteEntry[]>();

 const speakers=new Map<string,{dev:Device;area:string;sysId:string;isType:IsisLevel;ifViews:IsisIfView[]}>();
 for(const d of routers){
  const sp=extractIsisSpeaker(d,ifsByDev.get(d.id)??[]);
  if(sp?.net){
   speakers.set(d.id,{dev:d,area:sp.net.area,sysId:sp.net.sysId,isType:sp.isType,ifViews:sp.ifViews});
   neighbors.set(d.id,[]);
  }
 }
 if(!speakers.size)return {neighbors,lsdb,routes};

 const spList=[...speakers.values()];
 type Edge={from:string;to:string;me:IsisIfView;nbr:IsisIfView;l1:boolean;l2:boolean;metric:number};
 const edges:Edge[]=[];

 for(let i=0;i<spList.length;i++){
  for(let j=i+1;j<spList.length;j++){
   const A=spList[i],B=spList[j];
   for(const ia of A.ifViews){
    if(!ia.isisOn||ia.passive||!ia.up||ia.kind==='loop')continue;
    for(const ib of B.ifViews){
     if(!ib.isisOn||ib.passive||!ib.up||ib.kind==='loop')continue;
     if(!sameSegment(ia.key,ib.key))continue;
     // Network type compatibility: point-to-point on one side and broadcast on the other prevents adjacency
     if(ia.p2p!==ib.p2p)continue;
     const sameArea=A.area===B.area;
     const l1=sameArea&&allowsL1(A.isType)&&allowsL1(ia.circuitType)&&allowsL1(B.isType)&&allowsL1(ib.circuitType);
     const l2=allowsL2(A.isType)&&allowsL2(ia.circuitType)&&allowsL2(B.isType)&&allowsL2(ib.circuitType);
     if(!l1&&!l2)continue;
     const level:'L1'|'L2'|'L1L2'=l1&&l2?'L1L2':l1?'L1':'L2';
     const p2p=ia.p2p&&ib.p2p;
     neighbors.get(A.dev.id)!.push({
      systemId:sysName(B.dev),sysHex:B.sysId,neighborId:B.dev.id,iface:ia.name,port:ia.port,peerIface:ib.name,
      snpa:p2p?'*PtoP*':fmtMacDot(ib.mac),ip:ib.ip,state:'Up',level,holdTime:p2p?27:9,circuitId:p2p?'01':`${sysName(A.dev)}.01`,p2p,area:B.area,
     });
     neighbors.get(B.dev.id)!.push({
      systemId:sysName(A.dev),sysHex:A.sysId,neighborId:A.dev.id,iface:ib.name,port:ib.port,peerIface:ia.name,
      snpa:p2p?'*PtoP*':fmtMacDot(ia.mac),ip:ia.ip,state:'Up',level,holdTime:p2p?27:9,circuitId:p2p?'01':`${sysName(A.dev)}.01`,p2p,area:A.area,
     });
     edges.push({from:A.dev.id,to:B.dev.id,me:ia,nbr:ib,l1,l2,metric:ia.metric});
     edges.push({from:B.dev.id,to:A.dev.id,me:ib,nbr:ia,l1,l2,metric:ib.metric});
    }
   }
  }
 }

 // Direct prefixes advertised by each IS-IS router
 const ownPfxs=new Map<string,{prefix:string;mask:string;len:number;metric:number}[]>();
 for(const [id,sp] of speakers){
  const pfx:{prefix:string;mask:string;len:number;metric:number}[]=[];
  for(const iv of sp.ifViews){
   if(!iv.isisOn||!iv.up||!isIp(iv.ip)||!isIp(iv.mask))continue;
   const len=maskLen(iv.mask!);
   const p=len===32?iv.ip!:netOf(iv.ip!,iv.mask!);
   if(!pfx.some(x=>x.prefix===p&&x.mask===iv.mask))pfx.push({prefix:p,mask:iv.mask!,len,metric:iv.kind==='loop'?0:iv.metric});
  }
  ownPfxs.set(id,pfx);
 }

 // Shortest-path Dijkstra helper for one level ('l1' or 'l2')
 function spf(srcId:string,lvl:'l1'|'l2'):Map<string,{dist:number;firstHops:{me:IsisIfView;nbr:IsisIfView}[]}>{
  const res=new Map<string,{dist:number;firstHops:{me:IsisIfView;nbr:IsisIfView}[]}>();
  res.set(srcId,{dist:0,firstHops:[]});
  const visited=new Set<string>();
  while(visited.size<speakers.size){
   let u:string|undefined,best=Infinity;
   for(const [k,v] of res)if(!visited.has(k)&&v.dist<best){best=v.dist;u=k;}
   if(!u)break;
   visited.add(u);
   const uEntry=res.get(u)!;
   for(const e of edges){
    if(e.from!==u||!(lvl==='l1'?e.l1:e.l2))continue;
    if(!isIp(e.nbr.ip))continue;
    const nd=uEntry.dist+e.metric;
    const hops=u===srcId?[{me:e.me,nbr:e.nbr}]:uEntry.firstHops;
    const cur=res.get(e.to);
    if(!cur||nd<cur.dist){res.set(e.to,{dist:nd,firstHops:[...hops]});}
    else if(nd===cur.dist){
     const merged=[...cur.firstHops];
     for(const h of hops)if(!merged.some(x=>x.me.key===h.me.key&&x.nbr.ip===h.nbr.ip))merged.push(h);
     res.set(e.to,{dist:nd,firstHops:merged});
    }
   }
  }
  return res;
 }

 const l1Trees=new Map<string,ReturnType<typeof spf>>();
 const l2Trees=new Map<string,ReturnType<typeof spf>>();
 for(const id of speakers.keys()){
  l1Trees.set(id,spf(id,'l1'));
  l2Trees.set(id,spf(id,'l2'));
 }

 // L1/L2 routers with an active L2 neighbor in a DIFFERENT area set ATT=1 in their L1 LSP
 const attRouters=new Set<string>();
 for(const [id,sp] of speakers){
  if(sp.isType!=='level-1-2')continue;
  const l2t=l2Trees.get(id)!;
  for(const dstId of l2t.keys()){
   if(dstId!==id&&speakers.get(dstId)!.area!==sp.area){attRouters.add(id);break;}
  }
 }

 // Build LSDB per router
 for(const [id,sp] of speakers){
  const list:IsisLsp[]=[];
  if(allowsL1(sp.isType)){
   const t1=l1Trees.get(id)!;
   for(const rId of t1.keys()){
    const rsp=speakers.get(rId)!;
    const lid=`${sysName(rsp.dev)}.00-00`;
    list.push({
     lspId:lid,level:'L1',seq:'0x00000004',checksum:csum(lid+'L1'),holdtime:1184,att:attRouters.has(rId)?1:0,
     prefixes:(ownPfxs.get(rId)??[]).map(p=>({cidr:`${p.prefix}/${p.len}`,metric:p.metric})),
     neighbors:edges.filter(e=>e.from===rId&&e.l1).map(e=>({systemId:`${sysName(speakers.get(e.to)!.dev)}.00`,metric:e.metric})),
    });
   }
  }
  if(allowsL2(sp.isType)){
   const t2=l2Trees.get(id)!;
   for(const rId of t2.keys()){
    const rsp=speakers.get(rId)!;
    // L2 LSP carries router's own prefixes + any prefixes learned via its L1 area (L1->L2 redistribution)
    const pfMap=new Map<string,{cidr:string;metric:number}>();
    for(const p of ownPfxs.get(rId)??[])pfMap.set(`${p.prefix}/${p.len}`,{cidr:`${p.prefix}/${p.len}`,metric:p.metric});
    if(rsp.isType==='level-1-2'){
     for(const [l1Node,st] of l1Trees.get(rId)??[]){
      if(l1Node===rId)continue;
      for(const p of ownPfxs.get(l1Node)??[]){
       const k=`${p.prefix}/${p.len}`,m=st.dist+p.metric,prev=pfMap.get(k);
       if(!prev||m<prev.metric)pfMap.set(k,{cidr:k,metric:m});
      }
     }
    }
    const lid=`${sysName(rsp.dev)}.00-00`;
    list.push({
     lspId:lid,level:'L2',seq:'0x00000007',checksum:csum(lid+'L2'),holdtime:1191,att:0,
     prefixes:[...pfMap.values()],
     neighbors:edges.filter(e=>e.from===rId&&e.l2).map(e=>({systemId:`${sysName(speakers.get(e.to)!.dev)}.00`,metric:e.metric})),
    });
   }
  }
  lsdb.set(id,list);
 }

 // Compute RIB entries per IS-IS speaker (L1 preferred over L2 per ISO 10589 / RFC 1195)
 for(const [id,sp] of speakers){
  const ownSet=new Set((ownPfxs.get(id)??[]).map(p=>`${p.prefix}|${p.mask}`));
  const best=new Map<string,{prefix:string;mask:string;level:'L1'|'L2';metric:number;hops:{me:IsisIfView;nbr:IsisIfView}[]}>();

  if(allowsL1(sp.isType)){
   for(const [dstId,st] of l1Trees.get(id)!){
    if(dstId===id||!st.firstHops.length)continue;
    for(const p of ownPfxs.get(dstId)??[]){
     const k=`${p.prefix}|${p.mask}`;if(ownSet.has(k))continue;
     const m=st.dist+p.metric,cur=best.get(k);
     if(!cur||m<cur.metric)best.set(k,{prefix:p.prefix,mask:p.mask,level:'L1',metric:m,hops:[...st.firstHops]});
     else if(m===cur.metric&&cur.level==='L1'){
      for(const h of st.firstHops)if(!cur.hops.some(x=>x.me.key===h.me.key&&x.nbr.ip===h.nbr.ip))cur.hops.push(h);
     }
    }
   }
  }

  if(allowsL2(sp.isType)){
   for(const [dstId,st] of l2Trees.get(id)!){
    if(dstId===id||!st.firstHops.length)continue;
    const dstSp=speakers.get(dstId)!;
    const candidates:{prefix:string;mask:string;metric:number}[]=[...(ownPfxs.get(dstId)??[]).map(p=>({prefix:p.prefix,mask:p.mask,metric:p.metric}))];
    if(dstSp.isType==='level-1-2'){
     for(const [l1Node,l1St] of l1Trees.get(dstId)??[]){
      if(l1Node===dstId)continue;
      for(const p of ownPfxs.get(l1Node)??[])candidates.push({prefix:p.prefix,mask:p.mask,metric:l1St.dist+p.metric});
     }
    }
    for(const p of candidates){
     const k=`${p.prefix}|${p.mask}`;if(ownSet.has(k))continue;
     const m=st.dist+p.metric,cur=best.get(k);
     if(cur&&cur.level==='L1')continue; // L1 always beats L2
     if(!cur||m<cur.metric)best.set(k,{prefix:p.prefix,mask:p.mask,level:'L2',metric:m,hops:[...st.firstHops]});
     else if(m===cur.metric){
      for(const h of st.firstHops)if(!cur.hops.some(x=>x.me.key===h.me.key&&x.nbr.ip===h.nbr.ip))cur.hops.push(h);
     }
    }
   }
  }

  const rList:RouteEntry[]=[];
  for(const r of best.values()){
   const ad=isisAdFor(sp.dev,r.level);
   const sorted=[...r.hops].sort((a,z)=>ip2n(a.nbr.ip!)-ip2n(z.nbr.ip!)).slice(0,4);
   for(const h of sorted){
    rList.push({code:r.level==='L1'?'i L1':'i L2',prefix:r.prefix,mask:r.mask,nextHop:h.nbr.ip,iface:h.me.name,ad,metric:r.metric});
   }
  }
  // L1-only router installs `i*L1 0.0.0.0/0` toward the nearest L1/L2 ATT=1 router in its area
  if(sp.isType==='level-1'){
   let bestAtt:{dist:number;hops:{me:IsisIfView;nbr:IsisIfView}[]}|undefined;
   for(const [dstId,st] of l1Trees.get(id)!){
    if(dstId===id||!attRouters.has(dstId)||!st.firstHops.length)continue;
    if(!bestAtt||st.dist<bestAtt.dist)bestAtt={dist:st.dist,hops:[...st.firstHops]};
   }
   if(bestAtt){
    const ad=isisAdFor(sp.dev,'L1');
    for(const h of bestAtt.hops.slice(0,4)){
     rList.push({code:'i*L1',prefix:'0.0.0.0',mask:'0.0.0.0',nextHop:h.nbr.ip,iface:h.me.name,ad,metric:bestAtt.dist});
    }
   }
  }
  routes.set(id,rList);
 }
 void b;
 return {neighbors,lsdb,routes};
}

export function computeBfdNeighbors(
 b:Board,
 d:Device,
 ifsByDev:Map<string,{key:string;name:string;port?:string;kind:string;ip?:string;mask?:string;mac:string;up:boolean}[]>,
 sameSegment:(aKey:string,bKey:string)=>boolean,
):BfdNeighbor[]{
 const out:BfdNeighbor[]=[];
 const myIfs=ifsByDev.get(d.id)??[];
 const ospfBfd=Boolean((d.net?.ospf as {bfd?:boolean}|undefined)?.bfd);
 const isisBfd=Boolean(d.net?.isis?.bfd);
 const bgpBfdIps=new Set((d.net?.bgp?.neighbors??[]).filter(n=>(n as {bfd?:boolean}).bfd).map(n=>n.ip));

 const wildMatch=(ip:string,net:string,wild:string)=>{if(!isIp(ip)||!isIp(net)||!isIp(wild))return false;const a=ip.split('.').map(Number),n=net.split('.').map(Number),w=wild.split('.').map(Number);return a.every((o,k)=>(o&(~w[k]&255))===(n[k]&(~w[k]&255)));};
 const ospfOn=(dev:Device,i:{name:string;port?:string;ip?:string})=>{
  if(!i.ip)return false;
  const o=dev.net?.ospf,ic=i.port?dev.net?.ifaces?.[i.port]:undefined;
  const pass=(o?.passive??[]).map(x=>x.toLowerCase());
  if(pass.includes('default')&&!pass.includes('!'+i.name.toLowerCase())&&!pass.includes('!'+(i.port??'').toLowerCase()))return false;
  if(pass.includes(i.name.toLowerCase())||pass.includes((i.port??'').toLowerCase()))return false;
  return Boolean(ic?.ospfArea||(o?.networks??[]).some(nw=>wildMatch(i.ip!,nw.net,nw.wildcard)));
 };
 for(const mi of myIfs){
  if(!mi.up||!mi.port||!isIp(mi.ip)||(mi as {vip?:boolean}).vip)continue;
  const ic=d.net?.ifaces?.[mi.port];
  const miOspf=ospfOn(d,mi);
  const localBfd=Boolean(ic?.bfd)||(ospfBfd&&miOspf)||(isisBfd&&Boolean(ic?.isis));
  for(const peer of b.devices){
   if(peer.id===d.id)continue;
   const pOspfBfd=Boolean((peer.net?.ospf as {bfd?:boolean}|undefined)?.bfd);
   const pIsisBfd=Boolean(peer.net?.isis?.bfd);
   const pBgpIps=new Set((peer.net?.bgp?.neighbors??[]).filter(n=>(n as {bfd?:boolean}).bfd).map(n=>n.ip));
   for(const pi of ifsByDev.get(peer.id)??[]){
    if(!pi.up||!pi.port||!isIp(pi.ip)||(pi as {vip?:boolean}).vip)continue;
    if(!sameSegment(mi.key,pi.key))continue;
    const pic=peer.net?.ifaces?.[pi.port];
    const piOspf=ospfOn(peer,pi);
    const peerBfd=Boolean(pic?.bfd)||(pOspfBfd&&piOspf)||(pIsisBfd&&Boolean(pic?.isis))||pBgpIps.has(mi.ip!);
    if(!(localBfd||bgpBfdIps.has(pi.ip!))||!peerBfd)continue;
    const tx=Math.max(ic?.bfdTimers?.tx??50,pic?.bfdTimers?.rx??50);
    const rx=Math.max(ic?.bfdTimers?.rx??50,pic?.bfdTimers?.tx??50);
    const mult=ic?.bfdTimers?.mult??3;
    const protos:string[]=[];
    if(miOspf&&piOspf&&(ospfBfd||pOspfBfd||ic?.bfd||pic?.bfd))protos.push('OSPF');
    if(Boolean(ic?.isis)&&Boolean(pic?.isis)&&(isisBfd||pIsisBfd||ic?.bfd||pic?.bfd))protos.push('ISIS');
    if(bgpBfdIps.has(pi.ip!)||pBgpIps.has(mi.ip!)||(d.net?.bgp?.neighbors??[]).some(n=>n.ip===pi.ip))protos.push('BGP');
    if(!protos.length)protos.push('CEF');
    out.push({
     neighborIp:pi.ip!,neighborId:peer.id,neighborName:sysName(peer),iface:mi.name,
     ldRd:`${100+(d.id.charCodeAt(0)%899)}/${100+(peer.id.charCodeAt(0)%899)}`,
     state:'Up',txMs:tx,rxMs:rx,mult,detectMs:Math.max(tx,rx)*mult,protocols:protos,
    });
   }
  }
 }
 return out;
}
