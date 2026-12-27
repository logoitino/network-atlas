/* Turns a place (specs.ts) into a working network, one stage at a time. The finished board is designed once; a stage is that board with
   everything later left out, and moving on patches only what the new stage adds, so whatever the learner changed on the way stays. */
import {MAX_CABLES,MAX_DEVICES,MAX_X,MAX_Y,MIN_X,MIN_Y,at,mountIssue,ports,type Board,type CableType,type Device,type Site,type SiteZone} from '../board.ts';
import {acceptsCable} from '../liveGuide.ts';
import {physicalPortForSlot} from '../physicalPorts.ts';
import {createNetRuntime} from '../net/engine.ts';
import {hostAddressOf} from '../net/topology.ts';
import {withBoardCache} from '../hardware.ts';
import type {Acl,AclRule,NetConfig} from '../net/types.ts';
import {Kit,subnet,fhrpEntry} from '../planner/kit.ts';
import {routed,addRoute,natAcl,vtiPair,circuit,resetP2p,M24,M30} from '../planner/scenarios/common.ts';
import {leaseAll} from '../planner/verify.ts';
import {markSaved} from '../planner/index.ts';
import {seatCabledOptics} from '../opticsSeat.ts';
import {siteTemplate} from '../world/sites.ts';
import {footprint,ringPlaces} from './ring.ts';
import {place} from './specs.ts';
import {STAGE_LIST} from './types.ts';
import type {PlaceId,PlaceSpec,PlaceVlan,Room,Stage,StageId} from './types.ts';

export const STAGE_IDS:readonly StageId[]=STAGE_LIST;
const at0=(s:StageId)=>STAGE_IDS.indexOf(s);
const SERVERS=50,MGMT=99,TRANSIT=900;
const FIBRE:CableType[]=['om4-lc-lc','os2-lc-lc'],PSK={corp:'Staff-WiFi-2026',guest:'Guest-WiFi-2026'};
export const switchName=(r:Room)=>`SW-${r.id.toUpperCase()}`;
const pad=(n:number)=>String(n).padStart(2,'0');
export const vlanNet=(p:PlaceSpec,v:number)=>subnet(`10.${p.net}.${v}.0`,24);
export const dcNet=(p:PlaceSpec)=>subnet(`10.${p.net+1}.${SERVERS}.0`,24);
/** Where a server of this place answers. */
export function serverIp(p:PlaceSpec,name:string):string{const s=p.servers.find(x=>x.name===name);if(!s)throw new Error(`places: no server ${name}`);
 const i=p.servers.filter(x=>x.at===s.at).indexOf(s);return (s.at==='dc'?dcNet(p):vlanNet(p,SERVERS)).host(10+i);}

/** The list on a department's gateway: what its devices may reach, everything else denied. */
export const aclName=(v:PlaceVlan)=>`${v.name}-IN`;
export function vlanAcl(p:PlaceSpec,v:PlaceVlan):Acl{
 const sn=vlanNet(p,v.id),src=sn.network,srcWild='0.0.0.255';
 if(v.only==='internet')return {type:'extended',rules:[
  {seq:10,action:'permit',proto:'udp',src:'any',dst:'any',dport:67},
  {seq:15,action:'permit',proto:'ip',src,srcWild,dst:`host ${sn.gw}`},
  {seq:20,action:'deny',proto:'ip',src,srcWild,dst:'10.0.0.0',dstWild:'0.255.255.255'},
  {seq:30,action:'permit',proto:'ip',src,srcWild,dst:'any'}] as AclRule[]};
 return {type:'extended',rules:[{seq:10,action:'permit',proto:'udp',src:'any',dst:'any',dport:67},{seq:15,action:'permit',proto:'ip',src,srcWild,dst:`host ${sn.gw}`},
  ...(v.only??[]).map((o,i)=>({seq:20+10*i,action:'permit' as const,proto:'tcp' as const,src,srcWild,dst:`host ${serverIp(p,o.server)}`,dport:o.port})),
  {seq:100,action:'deny',proto:'ip',src:'any',dst:'any'}] as AclRule[]};
}

const siteId=(p:PlaceSpec)=>p.id,DC='dc',POP='pop';
function sitesOf(p:PlaceSpec):Site[]{
 const M=10,zones:SiteZone[]=p.rooms.map(r=>({id:r.id,name:r.name,kind:r.zone,x:r.x*M,y:r.y*M,w:r.w*M,h:r.h*M,floor:r.floor,use:r.use}));
 zones.push({id:'yard',name:p.site.yard.name,kind:'yard',x:M,y:p.site.h,w:p.site.w-2*M,h:p.site.yard.h-M});
 const main:Site={id:siteId(p),name:p.site.name,kind:p.site.kind,x:0,y:0,w:p.site.w,h:p.site.h+p.site.yard.h,floors:p.site.floors,address:p.site.address,theme:p.id,zones};
 const pop=siteTemplate('isp',{id:POP,name:'Internet provider'}),px=p.site.w+260;
 const dc:Site={id:DC,name:p.dc.name,kind:'datacenter',x:px+pop.w+300,y:0,w:560,h:420,floors:1,notes:`${p.dc.distanceKm} km away (drawn closer here)`,
  zones:[{id:'hall',name:'Server hall',kind:'row',x:10,y:10,w:540,h:240},{id:'mmr',name:'Meet-me room',kind:'mmr',x:10,y:260,w:250,h:150},{id:'noc',name:'Operations',kind:'noc',x:270,y:260,w:280,h:150}]};
 return [main,{...pop,x:px,y:0},dc];
}

type Full={board:Board;stage:Map<string,StageId>;edge:[string,string];cores:[string,string];dcEdge:string};
const memo=new Map<PlaceId,Full>();
/** The finished place. Designed once per session; callers must not change it. */
export function fullPlace(id:PlaceId):Full{const hit=memo.get(id);if(hit)return hit;const p=place(id);if(!p)throw new Error(`places: no place ${id}`);const f=design(p);memo.set(id,f);return f;}

function design(p:PlaceSpec):Full{
 resetP2p();
 const k=new Kit(),stage=new Map<string,StageId>(),sites=sitesOf(p);
 const mark=(id:string,s:StageId,site?:string,zone?:string)=>{stage.set(id,s);const d=k.d(id);if(site)d.site=site;if(zone)d.zone=zone;return id;};
 const rack=(name:string,site:string,zone:string,s:StageId)=>{const id=k.rack(name);Object.assign(k.b.racks.at(-1)!,{site,zone});stage.set(id,s);return id;};
 const RTR='c8300-2n2s-4t2x' as const,CORE='c9500-48y4c' as const,ACC='c9300-48p' as const,home=siteId(p);
 const fillOf=(r:Room)=>(`rooms-${p.fill.findIndex(f=>f.rooms.includes(r.id))+1}`) as StageId;
 const comms=(floor:number)=>p.rooms.find(r=>r.use==='comms'&&r.floor===floor)!,mdf=rack('MDF',home,comms(1).id,'core');
 const racks=new Map<number,string>([[1,mdf]]);for(let f=2;f<=p.site.floors;f++)racks.set(f,rack(`IDF-${f}`,home,comms(f).id,'departments'));

 // the provider and the two edge routers, each with its own circuit
 const isp=mark(k.add('router','ISP',0,0,{modelKey:RTR,net:{ipRouting:true,loopbacks:{'0':{ip:'8.8.8.8',mask:'255.255.255.255',description:'Internet test host'}},ifaces:{}}}),'core',POP);
 k.d(isp).zone=sites[1].zones?.find(z=>z.kind==='row'||z.kind==='mmr')?.id;
 const lo=(n:number)=>`10.254.${p.net}.${n}`,ospf=(rid:string,extra:Partial<NonNullable<NetConfig['ospf']>>={}):NonNullable<NetConfig['ospf']>=>({pid:1,routerId:rid,networks:[{net:'10.0.0.0',wildcard:'0.255.255.255',area:0}],...extra});
 const edgeOf=(name:string,block:string,n:number,s:StageId,site:string,zone:string,rk:string,label:string)=>{
  const id=mark(k.add('router',name,0,0,{modelKey:RTR,rack:rk}),s,site,zone),w=circuit(k,isp,id,block,1000,label),net=k.net(id);
  net.ipRouting=true;net.loopbacks={'0':{ip:lo(n),mask:'255.255.255.255'}};net.acls={NAT:natAcl('10.0.0.0',8)};net.nat={overload:{acl:'NAT',iface:w.pz}};net.ospf=ospf(lo(n));addRoute(k,id,'0.0.0.0','0.0.0.0',w.ispIp);
  return {id,ip:w.edgeIp};};
 const e1=edgeOf('EDGE-1','198.51.100.0',1,'core',home,comms(1).id,mdf,'internet circuit 1'),e2=edgeOf('EDGE-2','198.51.100.4',2,'core',home,comms(1).id,mdf,'internet circuit 2');
 for(const e of [e1,e2])k.net(e.id).ospf!.defaultOriginate=true;

 // two core switches: every VLAN's gateway, shared with HSRP
 const vl=[...p.vlans.map(v=>({id:v.id,name:v.name})),{id:SERVERS,name:'SERVERS'},{id:MGMT,name:'MGMT'}],all=vl.map(v=>v.id);
 const cores=[1,2].map(i=>mark(k.add('switch',`CORE-${i}`,0,0,{modelKey:CORE,rack:mdf}),'core',home,comms(1).id)) as [string,string];
 cores.forEach((id,i)=>{const n=k.net(id);n.ipRouting=true;n.loopbacks={'0':{ip:lo(11+i),mask:'255.255.255.255'}};
  n.vlans=Object.fromEntries([...vl,{id:TRANSIT,name:'CORE-TRANSIT'}].map(v=>[String(v.id),v.name]));n.svis={};
  for(const v of vl){const sn=vlanNet(p,v.id),fe=fhrpEntry(k.d(id),v.id,{ip:sn.gw,active:i===0});n.svis[String(v.id)]={ip:sn.host(2+i),mask:M24,description:`${v.name} gateway`,standby:{[fe.key]:fe.value}};}
  n.svis[String(TRANSIT)]={ip:`10.255.${p.net}.${i+1}`,mask:M30,description:'OSPF between the cores'};
  n.ospf=ospf(lo(11+i),{passive:vl.map(v=>`Vlan${v.id}`)});
  n.stpVlan=Object.fromEntries([1,...all].map(v=>[String(v),i===0?24576:28672]));
  n.acls=Object.fromEntries(p.vlans.filter(v=>v.only).map(v=>[aclName(v),vlanAcl(p,v)]));
  for(const v of p.vlans)if(v.only)(n.svis[String(v.id)] as {aclIn?:string}).aclIn=aclName(v);
  /* one DHCP server, on the active gateway: two would need split ranges */
  if(i===0)n.dhcpPools=p.vlans.map(v=>{const sn=vlanNet(p,v.id);return {name:v.name,network:sn.network,mask:M24,gateway:sn.gw,dns:'8.8.8.8',excluded:[`${sn.host(1)}-${sn.host(20)}`,...(p.rooms.some(r=>r.vlan===v.id&&r.gear.some(g=>g.fixed))?[`${sn.host(101)}-${sn.host(254)}`]:[])/* .101 up is for devices with a fixed address */],leaseMin:v.only==='internet'?120:480};});});
 for(let j=0;j<2;j++){const l=k.link(cores[0],cores[1],['qsfp28-dac'],{conA:['QSFP28'],conZ:['QSFP28']});for(const [id,q] of [[cores[0],l.pa],[cores[1],l.pz]] as const){k.trunk(id,q,[...all,TRANSIT]);k.iface(id,q).channelGroup={id:1,mode:'active'};}}
 // EDGE-1 is preferred: the way through EDGE-2 costs more, so it only carries traffic when EDGE-1 is gone
 for(const e of [e1,e2])for(const c of cores){const r=routed(k,e.id,c,FIBRE,{conA:['SFP+'],conZ:['SFP28'],base:`10.${240+p.net/10}`});Object.assign(k.iface(e.id,r.pa),{nat:'inside'});if(e===e2){k.iface(e.id,r.pa).ospfCost=100;k.iface(c,r.pz).ospfCost=100;}}

 const server=(name:string,sw:string,vlan:number,sn:ReturnType<typeof subnet>,ip:string,rk:string,s:StageId,site:string,zone:string)=>{
  const id=mark(k.add('server',name,0,0,{modelKey:'r660',rack:rk,vlan,net:{host:{mode:'static',ip,mask:M24,gateway:sn.gw},services:{http:{enabled:true,https:true}}}}),s,site,zone);
  const l=k.link(id,sw,site===DC?['cat6-ethernet']:FIBRE.concat('cat6-ethernet'),{conA:['SFP28','SFP+','RJ45'],conZ:['SFP28','SFP+','RJ45']});k.access(sw,l.pz,vlan);k.iface(sw,l.pz).description=`server ${name}`;return id;};
 p.servers.filter(s=>s.at==='here').forEach((s,i)=>server(s.name,cores[i%2],SERVERS,vlanNet(p,SERVERS),serverIp(p,s.name),mdf,'core',home,comms(1).id));

 // a switch per room, in the closet on that floor, with an uplink to each core
 const clusters:{sw:string;devs:string[]}[]=[];let mg=11;
 for(const r of p.rooms.filter(r=>r.gear.length)){
  const rk=racks.get(r.floor)!,sw=mark(k.add('switch',switchName(r),0,0,{modelKey:ACC,rack:rk}),'departments',home,comms(r.floor).id),n=k.net(sw),sn=vlanNet(p,MGMT);
  n.vlans=Object.fromEntries(vl.map(v=>[String(v.id),v.name]));n.svis={[String(MGMT)]:{ip:sn.host(mg++),mask:M24,description:'management'}};n.defaultGateway=sn.gw;
  for(const c of cores){const l=k.link(sw,c,FIBRE,{conA:['SFP+'],conZ:['SFP28'],lengthM:12+4*r.floor});k.trunk(sw,l.pa,all);k.trunk(c,l.pz,all);k.iface(sw,l.pa).description=`uplink to ${k.d(c).name}`;k.iface(c,l.pz).description=`to ${r.name}`;}
  const devs:string[]=[],s=fillOf(r),aps:string[]=[];
  for(const g of r.gear)for(let i=1;i<=g.count;i++){
   const v=g.kind==='phone'?45:g.kind==='ap'?MGMT:r.vlan!,sn2=vlanNet(p,v);
   const net:NetConfig=g.kind==='ap'?{host:{mode:'static',ip:sn2.host(100+apN(k)),mask:M24,gateway:sn2.gw},ssids:[{name:'STAFF',vlan:40,security:'wpa3',psk:PSK.corp},{name:'GUEST',vlan:60,security:'wpa2',psk:PSK.guest}]}
    :g.fixed?{host:{mode:'static',ip:sn2.host(100+fixedN(k,v)),mask:M24,gateway:sn2.gw}}
    :{host:{mode:'dhcp'},...(g.wifi?{wifi:{ssid:'GUEST',psk:PSK.guest,ap:aps[(i-1)%aps.length]}}:{})};
   const id=mark(k.add(g.kind,g.kind==='ap'||g.count>1?`${g.name}-${pad(i)}`:g.name,0,0,{modelKey:g.model,vlan:v,net}),s,home,r.id);devs.push(id);
   if(g.wifi)continue;if(g.kind==='ap')aps.push(id);
   const l=k.link(id,sw,g.kind==='ap'?['cat6a-ethernet','cat6-ethernet']:['cat6-ethernet'],{conA:['RJ45'],conZ:['RJ45']});
   if(g.kind==='ap'){k.trunk(sw,l.pz,[40,60,MGMT],MGMT);k.iface(sw,l.pz).description=k.d(id).name;}else k.access(sw,l.pz,v);
  }
  clusters.push({sw,devs});
 }

 // the data center: a router, a firewall in front of the servers, a switch
 const drk=rack('DC-1',DC,'hall','datacenter'),dsn=dcNet(p);
 const de=edgeOf('DC-EDGE','203.0.113.0',21,'datacenter',DC,'hall',drk,'internet circuit');
 const fw=mark(k.add('firewall','DC-FW',0,0,{modelKey:'fpr-1140',rack:drk}),'datacenter',DC,'hall'),dsw=mark(k.add('switch','DC-SW',0,0,{modelKey:ACC,rack:drk}),'datacenter',DC,'hall');
 const fl=routed(k,de.id,fw,FIBRE.concat('cat6-ethernet'),{conA:['SFP+','RJ45'],conZ:['SFP+','RJ45'],base:`10.${240+p.net/10}`});Object.assign(k.iface(de.id,fl.pa),{nat:'inside'});
 const inside=k.link(fw,dsw,FIBRE.concat('cat6-ethernet'),{conA:['SFP+','RJ45'],conZ:['SFP+','RJ45']});
 Object.assign(k.iface(fw,inside.pa),{ip:dsn.gw,mask:M24,description:'servers'});k.access(dsw,inside.pz,SERVERS);
 {const n=k.net(fw);n.loopbacks={'0':{ip:lo(22),mask:'255.255.255.255'}};n.ospf=ospf(lo(22),{passive:[inside.pa]});
  n.acls={'TO-SERVERS':{type:'extended',rules:[{seq:10,action:'permit',proto:'ospf',src:'any',dst:'any'},{seq:20,action:'permit',proto:'tcp',src:`10.${p.net}.0.0`,srcWild:'0.0.255.255',dst:dsn.network,dstWild:'0.0.0.255',dport:443},{seq:100,action:'deny',proto:'ip',src:'any',dst:'any'}] as AclRule[]}};
  (k.iface(fw,fl.pz) as {aclIn?:string}).aclIn='TO-SERVERS';}
 k.net(dsw).vlans={[String(SERVERS)]:'SERVERS'};
 for(const s of p.servers.filter(x=>x.at==='dc'))server(s.name,dsw,SERVERS,dsn,serverIp(p,s.name),drk,'datacenter',DC,'hall');

 // two encrypted tunnels, one from each edge router; OSPF runs across them and picks the way
 const tun=(n:number,e:{id:string;ip:string})=>{const t=subnet(`10.253.${p.net}.${(n-1)*4}`,30);
  const [a,z]=vtiPair({name:'Tunnel0',aPublic:e.ip,zPublic:de.ip,aTunnel:t.gw,zTunnel:t.gw2,psk:`Place-VPN-${n}-2026`,mask:M30});
  k.net(e.id).vpn={ipsec:[a]};return {...z,name:`Tunnel${n}`};};
 k.net(de.id).vpn={ipsec:[tun(1,e1),tun(2,e2)]};

 seatCabledOptics(k.b); // power strips are left out: they add nothing to these lessons and their cords would cross the whole map
 let b:Board=arrange({...k.b,sites},{isp,edges:[e1.id,e2.id],cores,clusters,dc:[de.id,fw,dsw],here:p.servers.filter(s=>s.at==='here').map(s=>s.name),dcs:p.servers.filter(s=>s.at==='dc').map(s=>s.name)});
 const dhcp=b.devices.filter(d=>d.net?.host?.mode==='dhcp').map(d=>d.id),l=leaseAll(b,dhcp);
 if(l.failed.length)throw new Error(`places: no address for ${l.failed.slice(0,4).join(', ')}`);
 b=l.board;
 return {board:b,stage,edge:[e1.id,e2.id],cores,dcEdge:de.id};
}
const apN=(k:Kit)=>k.b.devices.filter(d=>d.kind==='ap').length+1;
const fixedN=(k:Kit,v:number)=>k.b.devices.filter(d=>d.kind==='workstation'&&d.vlan===v&&d.net?.host?.mode==='static').length+1;

/** The map: provider on top, routers and cores under it, then each department as a switch with its devices in rings. */
function arrange(b:Board,g:{isp:string;edges:string[];cores:string[];clusters:{sw:string;devs:string[]}[];dc:string[];here:string[];dcs:string[]}):Board{
 const pos=new Map<string,{x:number;y:number}>(),put=(id:string,x:number,y:number)=>pos.set(id,{x:Math.round(x),y:Math.round(y)}),d=(id:string)=>at(b,id)!;
 const boxes=g.clusters.map(c=>{const f=c.devs.map(id=>footprint(d(id))),box={w:Math.max(...f.map(x=>x.w)),h:Math.max(...f.map(x=>x.h))};return {...c,...ringPlaces(c.devs.length,box)};});
 const rows=Math.max(1,Math.round(Math.sqrt(boxes.length/1.3))),per=Math.ceil(boxes.length/rows),grid=Array.from({length:rows},(_,i)=>boxes.slice(i*per,(i+1)*per)),GAP=160;
 const width=Math.max(...grid.map(r=>r.reduce((a,c)=>a+2*c.radius+GAP,-GAP))),cx=width/2;
 put(g.isp,cx,-330);g.edges.forEach((id,i)=>put(id,cx+(i?320:-320),260));g.cores.forEach((id,i)=>put(id,cx+(i?320:-320),540));
 const by=(n:string)=>b.devices.find(x=>x.name===n)!.id;g.here.forEach((n,i)=>put(by(n),cx+(i%2?860:-860),540+Math.floor(i/2)*140));
 let y=860;for(const row of grid){const r=Math.max(...row.map(c=>c.radius));let x=cx-(row.reduce((a,c)=>a+2*c.radius+GAP,-GAP))/2;
  for(const c of row){const mx=x+c.radius,my=y+r;put(c.sw,mx,my);c.devs.forEach((id,i)=>put(id,mx+c.at[i].x,my+c.at[i].y));x+=2*c.radius+GAP;}y+=2*r+GAP;}
 const dx=cx+1500;g.dc.forEach((id,i)=>put(id,dx,-900+i*240));g.dcs.forEach((n,i)=>put(by(n),dx+(i%2?250:-250),-180)); /* above the building, so the two outlines on the map never cross */
 return {...b,devices:b.devices.map(x=>{const q=pos.get(x.id);return q?{...x,...q}:x;})};
}

/* ------------------------------------------------------------------ stages */
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
const isObj=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
/** Settings kept one entry per name: a stage may add an entry beside the learner's own. Everything else is one decision, taken or left whole. */
const MAPS=new Set(['','svis','vlans','acls','ifaces','loopbacks','vpn','stpVlan']);
/** Apply to `cur` what changes between `before` and `after`, but only where the learner has not made it their own: a value is changed only
    while it still is what the stage before left, a deleted one stays deleted. `kept` collects what was left alone. */
export function patchDiff(cur:unknown,before:unknown,after:unknown,kept:string[]=[],path='',key=''):unknown{
 if(same(before,after)||same(cur,after))return cur;if(same(cur,before))return structuredClone(after);
 if(Array.isArray(cur)&&Array.isArray(after)&&(before===undefined||Array.isArray(before))){ // lists (routes, pools, tunnels): take out what went, add what came
  const was=(before??[]) as unknown[],id=(x:unknown)=>isObj(x)?String(x.name??x.prefix??x.net??JSON.stringify(x)):JSON.stringify(x);
  return [...cur.filter(x=>!was.some(y=>same(x,y))||after.some(y=>same(x,y))),...structuredClone(after).filter(x=>!was.some(y=>same(x,y))&&!cur.some(y=>id(x)===id(y)))];}
 const deep=isObj(cur)&&isObj(after)&&(isObj(before)||(before===undefined&&MAPS.has(key)));
 if(!deep){kept.push(path);return cur;}
 const c={...(cur as Record<string,unknown>)},b0=(before??{}) as Record<string,unknown>,a=after as Record<string,unknown>;
 for(const k of new Set([...Object.keys(b0),...Object.keys(a)])){if(!(k in a)){if(same(c[k],b0[k]))delete c[k];continue;}const v=patchDiff(c[k],b0[k],a[k],kept,path?`${path}.${k}`:k,k);if(v===undefined)delete c[k];else c[k]=v;}
 return c;
}
/** The place as designed, up to and including a stage. */
export function stageBoard(id:PlaceId,s:StageId):Board{
 const f=fullPlace(id),p=place(id)!,n=at0(s),on=(x:string)=>at0(f.stage.get(x)!)<=n,b=f.board;
 const cables=b.cables.filter(c=>on(c.a.device)&&on(c.b.device)),ports=new Set(cables.flatMap(c=>[c.a,c.b]).map(e=>e.device+'|'+e.port)),used=(d:string,q:string)=>ports.has(d+'|'+q);
 const depts=new Set(p.vlans.map(v=>String(v.id)));
 const devices=b.devices.filter(d=>on(d.id)).map(d=>{const x=structuredClone(d),net=x.net;
  if(x.portProfiles)x.portProfiles=Object.fromEntries(Object.entries(x.portProfiles).filter(([q])=>used(d.id,q)));
  if(x.optics)x.optics=Object.fromEntries(Object.entries(x.optics).filter(([q])=>used(d.id,q)));
  if(net?.ifaces)net.ifaces=Object.fromEntries(Object.entries(net.ifaces).filter(([q])=>used(d.id,q)));
  if(net&&f.cores.includes(d.id)){
   if(n<at0('departments')){for(const m of [net.svis,net.vlans])for(const k of Object.keys(m??{}))if(depts.has(k))delete m![k];net.dhcpPools=undefined;}
   if(n<at0('rules')){delete net.acls;for(const v of Object.values(net.svis??{}))delete (v as {aclIn?:string}).aclIn;}
   if(!net.dhcpPools)delete net.dhcpPools;}
  if(net&&n<at0('tunnel'))delete net.vpn;
  return x;});
 const sites=(b.sites??[]).filter(x=>x.id===siteId(p)||(x.id===POP&&n>=at0('core'))||(x.id===DC&&n>=at0('datacenter')));
 return {...b,devices,cables,racks:b.racks.filter(r=>on(r.id)),sites,place:{id,stage:s}};
}
export type Advance={board:Board;/** what the stage added */devices:string[];changed:string[];/** what the learner should know: things kept, moved or left out */notes:string[]};
/** Move a place to its next stage on the learner's own board. Their work comes first: a port, rack unit, address or spot on the map they
    already use is left to them and the new gear goes next to it. */
export function advance(cur:Board):Advance|{error:string}|undefined{
 const pl=cur.place,n=pl?at0(pl.stage):-1;if(!pl||n<0||n+1>=STAGE_IDS.length)return;
 const before=stageBoard(pl.id,pl.stage),after=stageBoard(pl.id,STAGE_IDS[n+1]),had=new Set(before.devices.map(d=>d.id)),have=new Set(cur.devices.map(d=>d.id)),was=new Map(before.devices.map(d=>[d.id,d])),will=new Map(after.devices.map(d=>[d.id,d]));
 const added=after.devices.filter(d=>!had.has(d.id)&&!have.has(d.id)).map(d=>structuredClone(d)),old=new Set(before.cables.map(c=>c.id)),ids=new Set([...have,...added.map(d=>d.id)]),wanted=after.cables.filter(c=>!old.has(c.id)&&ids.has(c.a.device)&&ids.has(c.b.device)),notes:string[]=[];
 const over=(what:string,max:number)=>({error:`This step needs more room: a map holds ${max} ${what}. Delete some you added and try again.`});
 if(cur.devices.length+added.length>MAX_DEVICES)return over('devices',MAX_DEVICES);if(cur.cables.length+wanted.length>MAX_CABLES)return over('cables',MAX_CABLES);
 const sites=[...(cur.sites??[]),...(after.sites??[]).filter(x=>!(before.sites??[]).some(y=>y.id===x.id)&&!(cur.sites??[]).some(y=>y.id===x.id))],racks=[...cur.racks,...after.racks.filter(r=>!before.racks.some(x=>x.id===r.id)&&!cur.racks.some(x=>x.id===r.id))];
 // 1. ports: a new cable takes its designed port unless the learner uses that port or set it up for something else
 const busy=new Set(cur.cables.flatMap(c=>[c.a,c.b]).map(e=>e.device+'|'+e.port)),curBy=new Map(cur.devices.map(d=>[d.id,d]));
 const theirs=(id:string,q:string)=>{const d=curBy.get(id);if(!d)return false;const w=was.get(id);return busy.has(id+'|'+q)||!ports(d).includes(q)||d.disabled.includes(q)&&!w?.disabled.includes(q)||!same(d.portProfiles?.[q],w?.portProfiles?.[q])||!same(d.net?.ifaces?.[q],w?.net?.ifaces?.[q])||!same(d.optics?.[q],w?.optics?.[q]);};
 const plan=new Set(wanted.flatMap(c=>[c.a,c.b]).filter(e=>!theirs(e.device,e.port)).map(e=>e.device+'|'+e.port)),conn=(d:Device,q:string)=>String(physicalPortForSlot(d,q)?.connector);
 const moved=new Map<string,Map<string,string|undefined>>(),cables:Board['cables']=[];let loose=0;
 for(const c of wanted){const end=(e:{device:string;port:string}):{device:string;port:string}|undefined=>{if(!theirs(e.device,e.port))return e;
   const d=curBy.get(e.device)!,to=ports(d).find(q=>!busy.has(e.device+'|'+q)&&!plan.has(e.device+'|'+q)&&!theirs(e.device,q)&&!d.disabled.includes(q)&&conn(d,q)===conn(will.get(e.device)!,e.port)&&acceptsCable(cur,{device:e.device,port:q},c.type!).ok);
   (moved.get(e.device)??moved.set(e.device,new Map()).get(e.device)!).set(e.port,to);if(to)plan.add(e.device+'|'+to);return to?{device:e.device,port:to}:undefined;};
  const a=end(c.a),z=end(c.b);if(a&&z)cables.push({...c,a,b:z});else loose++;}
 // 2. settings of the devices that are already there; what belongs to a moved cable goes to its new port
 const changed:string[]=[],mine:string[]=[];
 const devices=cur.devices.map(d=>{const a=was.get(d.id),z0=will.get(d.id);if(!a||!z0)return d;const mv=moved.get(d.id),z=mv?structuredClone(z0):z0;
  if(mv)for(const m of [z.portProfiles,z.net?.ifaces,z.optics] as (Record<string,unknown>|undefined)[]){if(!m)continue;const take=[...mv].map(([f,t])=>[t,m[f]] as const);for(const f of mv.keys())delete m[f];for(const [t,v] of take)if(t&&v!==undefined)m[t]=v;}
  const kept:string[]=[],net=patchDiff(d.net,a.net,z.net,kept) as Device['net'],pp=patchDiff(d.portProfiles??{},a.portProfiles??{},z.portProfiles??{},kept) as Device['portProfiles'],op=patchDiff(d.optics??{},a.optics??{},z.optics??{},kept) as Device['optics'];
  if(kept.some(k=>/^(svis|acls|vlans|ospf|vpn|routes|dhcpPools)\b/.test(k)))mine.push(d.name);
  if(same(net,d.net)&&same(pp,d.portProfiles??{})&&same(op,d.optics??{}))return d;changed.push(d.id);return {...d,...(net?{net}:{}),...(pp&&Object.keys(pp).length?{portProfiles:pp}:{}),...(op&&Object.keys(op).length?{optics:op}:{})};});
 // 3. rack units, rooms and spots on the map that are taken
 let board:Board={...cur,devices:[...devices],cables:[...cur.cables,...cables],racks,sites,place:{id:pl.id,stage:STAGE_IDS[n+1]}};
 const boxOf=(d:Device)=>({x:d.x,y:d.y,...footprint(d)}),hits=(q:{x:number;y:number;w:number;h:number},l:{x:number;y:number;w:number;h:number}[])=>l.some(t=>Math.abs(t.x-q.x)<(t.w+q.w)/2&&Math.abs(t.y-q.y)<(t.h+q.h)/2),taken=cur.devices.map(boxOf),free=added.filter(d=>!hits(boxOf(d),taken));taken.push(...free.map(boxOf));
 for(const d of added){
  if(d.site&&!sites.some(x=>x.id===d.site)){delete d.site;delete d.zone;}
  if(d.rack&&mountIssue(board,d,d.rack,d.unit)){const r=racks.find(x=>x.id===d.rack);let u=0;if(r)for(let k=r.units;k>=1&&!u;k--)if(!mountIssue(board,d,r.id,k))u=k;if(u)d.unit=u;else{d.rack='';d.unit=1;notes.push(`${d.name} found no space in its rack.`);}}
  if(!free.includes(d)){const q=boxOf(d);search:for(let r=1;r<80;r++)for(let k=0;k<8*r;k++){const t=2*Math.PI*k/(8*r),x=Math.round(d.x+r*60*Math.cos(t)),y=Math.round(d.y+r*60*Math.sin(t));if(x<MIN_X||x>MAX_X||y<MIN_Y||y>MAX_Y||hits({...q,x,y},taken))continue;d.x=x;d.y=y;break search;}taken.push(boxOf(d));}
  board={...board,devices:[...board.devices,d]};}
 // 4. addresses: never one that is already in use
 const used=new Map<string,string>();for(const d of devices){const ip=hostAddressOf(d).ip;if(ip)used.set(ip,d.name);}
 const plugged=new Set(cables.flatMap(c=>[c.a.device,c.b.device])),again:string[]=[],put=(id:string,net:Device['net'])=>{board={...board,devices:board.devices.map(d=>d.id===id?{...d,net}:d)};};
 for(const d of added){const ip=hostAddressOf(d).ip,h=d.net?.host;if(!ip||!h)continue;const dhcp=h.mode==='dhcp',cut=!plugged.has(d.id)&&!d.net?.wifi;if(!used.has(ip)&&!(dhcp&&cut)){used.set(ip,d.name);continue;}
  if(dhcp){const {lease:_l,...net}=d.net!;void _l;put(d.id,net);if(!cut)again.push(d.id);}
  else if(d.kind==='server')notes.push(`${d.name} and ${used.get(ip)} both have ${ip}. Change yours.`);
  else{const net=ip.replace(/\d+$/,''),all=new Set([...used.keys(),...added.map(x=>hostAddressOf(x).ip)]);let k=101;while(k<255&&all.has(net+k))k++;if(k<255){put(d.id,{...d.net,host:{...h,ip:net+k}});used.set(net+k,d.name);}}}
 const rt=createNetRuntime();let none=0;for(const id of again){const r=withBoardCache(board,()=>rt.dhcpRenew(board,id));if(r.result.ok)board=r.board;else none++;}
 const some=(k:number,one:string,many:string)=>`${k} ${k===1?one:many}`;
 if(loose)notes.push(`${some(loose,'new cable','new cables')} found no free port, so ${loose===1?'one device is':'some devices are'} not connected.`);
 if(none)notes.push(`${some(none,'new device','new devices')} got no address: the DHCP pool is full.`);
 if(mine.length)notes.push(`Your own settings on ${mine.join(' and ')} were kept.`);
 const touched=new Set([...added.map(d=>d.id),...changed]),saved=markSaved({...board,devices:board.devices.filter(d=>touched.has(d.id))}).devices,by=new Map(saved.map(d=>[d.id,d]));
 return {board:{...board,devices:board.devices.map(d=>by.get(d.id)??d)},devices:added.map(d=>d.id),changed,notes};
}
/** The id of a device the place's texts name: it stays the same when the learner renames the device. */
export const deviceId=(id:PlaceId,name:string):string|undefined=>fullPlace(id).board.devices.find(d=>d.name===name)?.id;
/** A new place, at its first stage: the empty building. */
export const startPlace=(id:PlaceId):Board=>stageBoard(id,'building');

/** What each stage does, in the words the panel shows. */
export function stagesOf(p:PlaceSpec):Stage[]{
 const wired=p.rooms.filter(r=>r.gear.length),dcs=p.servers.filter(s=>s.at==='dc');
 const limited=p.vlans.filter(v=>v.only),fill=(i:number):Stage=>({id:`rooms-${i}` as StageId,title:p.fill[i-1].title,say:p.fill[i-1].say,look:p.fill[i-1].rooms});
 return [
  {id:'building',title:'The empty building',say:`${p.site.floors} floors and ${p.rooms.length} rooms, with nothing plugged in yet. Take the tour, then start with the server room.`,look:p.rooms.map(r=>r.id)},
  {id:'core',title:'The server room',say:'Two routers to the internet, two core switches and the building\'s own servers. The routers and the core switches come in pairs, so losing one of them does not cut the building off. Each server here has one cable, to one core, and CORE-1 hands out the addresses: lose that core and they stop.',look:[p.rooms.find(r=>r.use==='comms'&&r.floor===1)!.id]},
  {id:'departments',title:'A switch for every department',say:`${wired.length} switches, each with a fiber to both cores. Each kind of device gets its own VLAN: ${p.vlans.map(v=>v.name).join(', ')}.`,look:p.rooms.filter(r=>r.use==='comms').map(r=>r.id)},
  fill(1),fill(2),fill(3),
  {id:'datacenter',title:p.dc.name,say:`${dcs.map(s=>`${s.name} ${s.what}`).join(', and ')}. They sit ${p.dc.distanceKm} km away behind a firewall, and nothing here can reach them yet.`,look:['dc']},
  {id:'tunnel',title:'The encrypted tunnel',say:'Each edge router builds an IPsec tunnel to the data center across the internet. OSPF runs through both, so if one router dies the other takes over by itself.',look:['dc']},
  {id:'rules',title:'Who may talk to whom',say:`Access lists on the core close the doors: ${limited.map(v=>`${v.name} may reach ${v.only==='internet'?'only the internet':`only ${(v.only as {server:string}[]).map(o=>o.server).join(' and ')}`}`).join('; ')}.`,look:limited.map(v=>p.rooms.find(r=>r.vlan===v.id)?.id).filter((x):x is string=>!!x)},
 ];
}
