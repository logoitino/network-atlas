/* Planner board kit: a small mutable builder used by the tier generators. It tracks rack units, free ports
   and bill-of-materials lines, and cables through plugCable so optics/DAC plugs are seated the way a real
   technician would seat them. Device objects are always re-read from the current board (plugCable copies
   devices whose optics change), so configuration helpers look the device up by id every time. */
import {at,blank,catalog,deviceUnits,ports,type Board,type Cable,type CableType,type Device,type Kind,type Rack} from '../board.ts';
import {acceptsCable,plugCable} from '../liveGuide.ts';
import {physicalPortForSlot} from '../physicalPorts.ts';
import {deviceModelLabel,type ApplianceModel,type Reference} from '../references.ts';
import {powerProfile} from '../power.ts';
import {cliName,flavorOf} from '../cli/common.ts';
import {plugService,servicePorts,syncPowerFeeds} from '../service.ts';
import {CABLE_TYPES} from '../cabling.ts';
import {seatCabledOptics} from '../opticsSeat.ts';
import type {NetConfig} from '../net/types.ts';

export type BomLine={role:string;kind:string;modelKey:string;label:string;qty:number;why:string;ports?:string;powerW?:number};
export type CableRow={from:string;to:string;cable:string;why:string};

const slug=(s:string)=>s.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,56)||'dev';
export const clampX=(x:number)=>Math.round(Math.min(2200,Math.max(80,x)));
export const clampY=(y:number)=>Math.round(Math.min(900,Math.max(60,y)));

/** The first-hop redundancy a vendor actually runs, as the SVI entry to store.
    Cisco speaks HSRP; Juniper and Aruba speak VRRP; Arista speaks VRRP on a standalone pair and VARP on an MLAG pair
    (both peers answer for the shared address at once, so there is no priority and nothing to pre-empt). The engine
    and every CLI renderer read the stored `proto`, so the guide types the syntax that device really takes. */
export function fhrpEntry(d:Device,group:number,o:{ip:string;active:boolean}):{key:string;value:NonNullable<NonNullable<NetConfig['svis']>[string]['standby']>[string]}{
 const f=flavorOf(d);
 if(f==='eos'&&Boolean((d.net as {eos?:{mlag?:unknown}}|undefined)?.eos?.mlag))return {key:'varp',value:{ip:o.ip,proto:'varp' as never}};
 const proto=f==='ios'||f==='nxos'?undefined:'vrrp' as const;
 return {key:String(group),value:{ip:o.ip,priority:o.active?110:100,...(o.active?{preempt:true}:{}),...(proto?{proto}:{})}};
}
/** The protocol name to print for this device's first-hop redundancy ("HSRP", "VRRP", "VARP"). */
export const fhrpName=(d:Device):string=>{const f=flavorOf(d);
 if(f==='eos')return Boolean((d.net as {eos?:{mlag?:unknown}}|undefined)?.eos?.mlag)?'VARP':'VRRP';
 return f==='ios'||f==='nxos'?'HSRP':'VRRP';};

export class Kit{
 b:Board=blank();
 private ids=new Set<string>();
 used=new Set<string>();
 private needPowerSync=false;
 private top=new Map<string,number>();
 bom=new Map<string,BomLine>();
 cabling=new Map<string,CableRow>();
 /** Add a rack; returns its id. */
 rack(name:string,o:{units?:number;standard?:'eia19'|'orv3';row?:string}={}):string{
  const id=this.uid('rk-'+name),r:Rack={id,name:name.slice(0,40),units:o.units??42,...(o.standard==='orv3'?{standard:'orv3' as const}:{}),...(o.row?{row:o.row}:{})};
  this.b.racks.push(r);this.top.set(id,r.units);return id;
 }
 uid(base:string){let id=slug(base),n=2;while(this.ids.has(id))id=`${slug(base).slice(0,52)}-${n++}`;this.ids.add(id);return id;}
 /** Add a device; rack-mounted devices take the next free units from the top of the rack down. */
 add(kind:Kind,name:string,x:number,y:number,o:{modelKey?:ApplianceModel;reference?:Reference;rack?:string;vlan?:number;net?:NetConfig;unit?:number;/** ports shut on purpose (an unused BMC should not read as a fault) */disabled?:string[]}={}):string{
  const id=this.uid(name);
  const d:Device={id,kind,name:name.slice(0,40),x:clampX(x),y:clampY(y),power:true,vlan:o.vlan??1,rack:'',unit:1,disabled:o.disabled??[],...(o.modelKey&&!o.reference?{modelKey:o.modelKey}:{}),...(o.reference?{reference:o.reference}:{}),...(o.net?{net:o.net}:{})};
  const h=deviceUnits(d);
  if(o.rack&&h>0){
   if(o.unit){d.rack=o.rack;d.unit=o.unit;}
   else{const t=this.top.get(o.rack)??0,unit=t-h+1;if(unit>=1){d.rack=o.rack;d.unit=unit;this.top.set(o.rack,unit-1);}}
  }
  this.b.devices.push(d);return id;
 }
 /** Free rack units left in a rack. */
 freeUnits(rack:string){return this.top.get(rack)??0;}
 d(id:string):Device{const d=at(this.b,id);if(!d)throw new Error(`planner: no device ${id}`);return d;}
 net(id:string):NetConfig{const d=this.d(id);if(!d.net)d.net={};return d.net;}
 iface(id:string,port:string){const n=this.net(id);n.ifaces??={};return n.ifaces[port]??={};}
 access(id:string,port:string,vlan:number){const d=this.d(id);d.portProfiles={...d.portProfiles,[port]:{mode:'access',vlan}};}
 trunk(id:string,port:string,allowed:number[],native?:number){const d=this.d(id);d.portProfiles={...d.portProfiles,[port]:{mode:'trunk',allowed:[...new Set(allowed)].sort((a,b)=>a-b)}};if(native&&native!==1)this.iface(id,port).nativeVlan=native;}
 /** First free port on a device that takes this cable type (optionally restricted to connector classes). */
 /** Slots whose CLI name another slot on the same device also carries — a shared-media (combo) pair draws two jacks
     for one interface. A design must not cable the second of such a pair: both ends would answer to the same name and
     the one the device resolves is not the one the cable is on. */
 private ambiguous(d:Device):Set<string>{
  const hit=this.ambig.get(d.id);if(hit)return hit;
  const byName=new Map<string,string[]>();
  for(const p of ports(d)){let n:string;try{n=cliName(d,p);}catch{continue;}byName.set(n,[...(byName.get(n)??[]),p]);}
  const out=new Set<string>();
  for(const [,slots] of byName)if(slots.length>1)for(const s of slots.slice(1))out.add(s); // keep the first, avoid the rest
  this.ambig.set(d.id,out);return out;
 }
 private ambig=new Map<string,Set<string>>();
 freePort(id:string,type:CableType,conn?:string[],skip:string[]=[],filter?:(d:Device,p:string)=>boolean):string|undefined{
  const d=this.d(id),dup=this.ambiguous(d);
  for(const p of ports(d)){
   if(this.used.has(id+'|'+p)||skip.includes(p)||dup.has(p))continue;
   if(filter&&!filter(d,p))continue;
   if(conn&&!conn.includes(String(physicalPortForSlot(d,p)?.connector)))continue;
   if(acceptsCable(this.b,{device:id,port:p},type).ok)return p;
  }
 }
 /** Cable two devices with the first cable type that fits free ports on both. Throws if nothing fits. */
 link(a:string,z:string,types:CableType[],o:{pa?:string;pz?:string;conA?:string[];conZ?:string[];filterZ?:(d:Device,p:string)=>boolean;lengthM?:number}={}):{pa:string;pz:string;type:CableType}{
  let why='';
  for(const type of types){
   const pa=o.pa??this.freePort(a,type,o.conA),pz=o.pz??this.freePort(z,type,o.conZ,[],o.filterZ);
   if(!pa||!pz){why=`no free ${type} port`;continue;}
   const r=plugCable(this.b,{device:a,port:pa},{device:z,port:pz},type);
   if(!r.board){why=r.reason;continue;}
   this.b=r.board;this.used.add(a+'|'+pa);this.used.add(z+'|'+pz);
   if(o.lengthM)this.b.cables[this.b.cables.length-1].lengthM=Math.round(o.lengthM*10)/10;
   return {pa,pz,type};
  }
  throw new Error(`planner: cannot cable ${a} ↔ ${z}: ${why}`);
 }
 /* ---- structured cabling: fibre enclosures (passive LC patch, Fo2n-1 ⇄ Fo2n pass light through) */
 private panels=new Map<string,string[]>();
 /** A free front/back pair on a fibre enclosure in `rack` (a new 24-LC enclosure is mounted when the last one is full). */
 panelPair(rack:string,name:string,x:number,y:number):{id:string;front:string;back:string}{
  const list=this.panels.get(rack)??[];this.panels.set(rack,list);
  for(const id of list){const d=this.d(id);for(let n=1;n+1<=ports(d).length;n+=2){const f=`Fo${n}`,bk=`Fo${n+1}`;if(!this.used.has(id+'|'+f)&&!this.used.has(id+'|'+bk))return {id,front:f,back:bk};}}
  const id=this.add('patch',`${name}${list.length?`-${list.length+1}`:''}`,x,y,{modelKey:'cch-01u',rack});list.push(id);
  return {id,front:'Fo1',back:'Fo2'};
 }
 /** Riser / backbone run a ⇄ z through a fibre enclosure at each end: patch cord, permanent link, patch cord. */
 linkVia(a:string,z:string,types:CableType[],o:{conA?:string[];conZ?:string[];near:{rack:string;name:string};far:{rack:string;name:string};riserM:number}):{pa:string;pz:string;type:CableType}{
  const da=this.d(a),dz=this.d(z);
  for(const type of types){
   const pa=this.freePort(a,type,o.conA),pz=this.freePort(z,type,o.conZ);if(!pa||!pz)continue;
   const p1=this.panelPair(o.near.rack,o.near.name,da.x,da.y+60),p2=this.panelPair(o.far.rack,o.far.name,dz.x,dz.y+60);
   this.link(a,p1.id,[type],{pa,pz:p1.front});
   this.link(p1.id,p2.id,[type],{pa:p1.back,pz:p2.back});
   this.link(p2.id,z,[type],{pa:p2.front,pz});void o.riserM;
   return {pa,pz,type};
  }
  throw new Error(`planner: no riser path ${a} ↔ ${z}`);
 }

 /** Record a BOM line (qty adds up per role+model). */
 item(role:string,kind:Kind|'optic'|'camera'|'cable'|'module'|'other',model:{modelKey?:ApplianceModel;reference?:Reference},qty:number,why:string,ports?:string){
  if(qty<=0)return;
  const real=Object.hasOwn(catalog,kind);
  const key=role+'|'+(model.reference??model.modelKey??kind),label=real?deviceModelLabel({kind,...model} as Parameters<typeof deviceModelLabel>[0]):role;
  const prev=this.bom.get(key);if(prev){prev.qty+=qty;return;}
  let powerW:number|undefined;if(real)try{const p=powerProfile({kind,...model} as Device);powerW=p?.typicalW||undefined;}catch{powerW=undefined;}
  this.bom.set(key,{role,kind,modelKey:String(model.reference??model.modelKey??(real?kind:slug(role))),label,qty,why,...(ports?{ports}:{}),...(powerW?{powerW}:{})});
 }
 /** Mount PDU A and PDU B (zero-U, rear) in a rack and cord every racked device's PSUs to them, A/B alternating.
     Racks the planner builds come powered: a plan whose kit has no PDUs is not a plan you can rack. Returns the PDUs. */
 powerRack(rack:string,o:{model?:ApplianceModel;label?:string}={}):string[]{
  const r=this.b.racks.find(x=>x.id===rack);if(!r||(r as {standard?:string}).standard==='orv3')return []; // ORv3 racks feed from the busbar shelf
  const model=o.model??'pdu-0u-ap8868',name=o.label??r.name;
  const ids=(['A','B'] as const).map(side=>{
   const id=this.uid(`PDU-${side} ${name}`);
   this.b.devices.push({id,kind:'power',name:`PDU-${side} · ${name}`,x:0,y:0,power:true,vlan:1,rack,unit:1,disabled:[],modelKey:model,zeroU:{side:side==='A'?'left':'right'}} as Device);
   return id;});
  this.cordRack(rack,ids);
  return ids;
 }
 /** Cord each racked device's PSUs to the rack's PDUs: odd PSUs on feed A, even on feed B. */
 cordRack(rack:string,pdus:string[]){
  const [a,z]=pdus;if(!a||!z)return;
  const used=new Map<string,number>(),cords:Cable[]=[];
  // servicePorts() builds a faceplate spec: ask once per device, not once per inlet
  const outlets=new Map<string,ReturnType<typeof servicePorts>>();
  const outletsOf=(id:string)=>{const hit=outlets.get(id);if(hit)return hit;const v=servicePorts(this.d(id)).filter(p=>p.kind==='outlet');outlets.set(id,v);return v;};
  for(const d of this.b.devices.filter(x=>x.rack===rack&&x.kind!=='power'&&!x.zeroU)){
   const inlets=servicePorts(d).filter(p=>p.kind==='inlet');
   inlets.forEach((inlet,i)=>{
    // the cord a given inlet takes: C13→C14, notched C15→C16, C19→C20, and a NEMA adapter for wall-wart gear
    const [want,type]:[string,CableType]=inlet.conn==='C20'?['C19','pwr-c19-c20']:inlet.conn==='C16'?['C13','pwr-c15-c14']:inlet.conn==='adapter'?['5-15R','pwr-nema515-c13']:['C13','pwr-c13-c14'];
    for(const pdu of [this.d(i%2?z:a),this.d(i%2?a:z)]){ // the other feed when this one has no outlet of that kind left
     const outs=outletsOf(pdu.id).filter(p=>p.conn===want);
     const n=used.get(pdu.id+want)??0,out=outs[n];if(!out)continue;
     // built straight onto the board (the pairs come from the ports themselves); feed state is synced once at the end
     cords.push({id:this.uid(`cord-${d.id}-${inlet.port}`),a:{device:pdu.id,port:out.port},b:{device:d.id,port:inlet.port},media:'power',type,createdAt:Date.now()});
     used.set(pdu.id+want,n+1);break;
    }
   });
  }
  if(cords.length)this.b={...this.b,serviceCables:[...(this.b.serviceCables??[]),...cords]};
  this.needPowerSync=true;
 }
 /** Patch a device's console port to the next free serial port on a console server (the site's out-of-band path).
     Returns false when either end has no free port left. */
 consoleTo(device:string,server:string):boolean{
  const d=this.d(device),srv=this.d(server);
  const con=servicePorts(d).find(p=>p.kind==='console'&&p.conn==='RJ45-console');
  const used=new Set((this.b.serviceCables??[]).filter(c=>c.a.device===server||c.b.device===server).map(c=>c.a.device===server?c.a.port:c.b.port));
  const ser=servicePorts(srv).find(p=>p.kind==='serial'&&!used.has(p.port));
  if(!con||!ser)return false;
  const r=plugService(this.b,{device:server,port:ser.port},{device,port:con.port},'console-rollover');
  if(!r.board)return false;
  this.b=r.board;return true;
 }
 /** Recompute which PSUs are fed, once, after every rack has its cords (syncing per cord is O(board) each time). */
 finishPower(){if(!this.needPowerSync)return;this.needPowerSync=false;this.b=syncPowerFeeds(this.b);}
 /** BOM lines for the transceivers the built cabling actually needs: seat optics the way the app does
     (seatCabledOptics), then count both ends of every link, by optic type and cage. `sparesPct` adds cold spares
     (rounded up, at least one per type) because a dead optic is the commonest DC failure. */
 opticItems(sparesPct=5){
  seatCabledOptics(this.b);
  const n=new Map<string,{qty:number;ports:string}>();
  for(const d of this.b.devices)for(const [port,o] of Object.entries(d.optics??{})){
   if(o==='empty'||/^DAC/.test(String(o)))continue; // direct-attach copper is a cable, counted with the cabling
   const conn=String(physicalPortForSlot(d,port)?.connector??'SFP');
   const key=`${conn}|${o}`,prev=n.get(key);if(prev)prev.qty++;else n.set(key,{qty:1,ports:conn});
  }
  for(const [key,v] of [...n].sort((a,b)=>b[1].qty-a[1].qty)){
   const [conn,o]=key.split('|'),spares=Math.max(1,Math.ceil(v.qty*sparesPct/100));
   const copper=/^T\d+G$/.test(o),role=copper?`${conn} ${o.slice(1)} copper transceiver (RJ-45)`:`${conn} ${o} optic`;
   // seated and spares are separate lines. One per link END, so a link between two like cages needs two of these;
   // a link whose ends differ (SFP28 one side, SFP+ the other) takes one of each.
   const links=v.qty/2,even=Number.isInteger(links);
   this.item(role,'optic',{},v.qty,even?`One per link end: both ends of ${links} ${conn} ${copper?'copper':'fibre'} link${links===1?'':'s'} (2 × ${links}).`
    :`One per link end: ${v.qty} ${conn} ends (some links pair a ${conn} cage with another cage, so this count is not a multiple of two).`,conn);
   this.item(`${role} · cold spares`,'optic',{},spares,`${sparesPct}% of ${v.qty} seated, rounded up: a failed transceiver is the commonest swap.`,conn);
  }
  // direct-attach copper is a cable, not an optic: count the links themselves
  const dac=new Map<string,number>();
  for(const c of this.b.cables)if(c.type&&/dac|aoc|aec/.test(c.type))dac.set(c.type,(dac.get(c.type)??0)+1);
  for(const [t,q] of dac)this.item(`${CABLE_TYPES[t as CableType].label}`,'cable',{},q,'One per link (the transceiver ends are part of the cable).');
 }
 /** Record a cabling class (one row per from/to/type). */
 run(from:string,to:string,type:CableType,why:string,extra=''){
  const cable=CABLE_TYPES[type].label+(extra?` · ${extra}`:'');
  const k=from+'|'+to+'|'+cable;if(!this.cabling.has(k))this.cabling.set(k,{from,to,cable,why});
 }
}

/* ---------------- IPv4 helpers (planner-local, plain numbers) ---------------- */
export const ip2n=(ip:string)=>ip.split('.').reduce((a,o)=>a*256+Number(o),0);
export const n2ip=(n:number)=>[24,16,8,0].map(s=>Math.floor(n/2**s)%256).join('.');
export const lenMask=(len:number)=>n2ip(len===0?0:(2**32-2**(32-len)));
export const wildcard=(len:number)=>n2ip(2**(32-len)-1);
/** Smallest prefix (≤ /24, ≥ /20) holding `hosts` addresses with 30 % growth. */
export const prefixFor=(hosts:number)=>{const need=Math.ceil(Math.max(1,hosts)*1.3)+10;let len=24;while(len>20&&2**(32-len)-2<need)len--;return len;};
export type Subnet={network:string;mask:string;len:number;gw:string;gw2:string;host:(i:number)=>string;cidr:string};
export function subnet(base:string,len:number):Subnet{
 const size=2**(32-len),n=Math.floor(ip2n(base)/size)*size;
 return {network:n2ip(n),mask:lenMask(len),len,gw:n2ip(n+1),gw2:n2ip(n+2),host:(i:number)=>n2ip(n+i),cidr:`${n2ip(n)}/${len}`};
}
