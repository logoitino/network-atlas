/* Service cabling: console cables and power cords.
   They are real Cable records (media 'console' | 'power') kept in board.serviceCables, apart from board.cables,
   so the data plane (topology, L2/L3, path, traffic, doctor, …) never sees them. Endpoints are service ports:
     Con1  RJ-45 console jack (Con2: USB-C / micro-USB console)     Usb1  laptop / workstation USB (USB-serial adapter)
     Ser n terminal-server serial port (RJ-45, Cisco rolled pinout) Pwr n PSU inlet n (C14 / C20 / adapter)
     Out n rack PDU outlet n (C13 / C19 / NEMA 5-15R / L6-30R)
   A device is "cord-managed" when its rack holds a PDU or any power cord reaches it: then a PSU without a cord to a
   PDU outlet is unpowered (hw.psus[].unfed), and with every PSU unfed the device is down (deviceOnline / carrier). */
import {at,ports,type Board,type Cable,type Device,type Endpoint} from './board.ts';
import {scopeMemo,inBoardScope,withBoardCache} from './hardware.ts';
/* inside a board cache scope (or for the pinned UI board) the board is one immutable revision: indexes are safe */
const isPinnedOrScoped=(b:Board)=>inBoardScope(b);
import {portDisplayName} from './portNames.ts';
import {CABLE_TYPES,type CableType} from './cabling.ts';
import {panelSpec} from './panels.ts';
import {powerProfile} from './power.ts';
import {psuSpec} from './psuSpec.ts';

export type ServiceConn='RJ45-console'|'USB-console'|'USB'|'C14'|'C16'|'C20'|'adapter'|'C13'|'C19'|'5-15R'|'L6-30R';
export type ServicePort={port:string;kind:'console'|'serial'|'usb'|'inlet'|'outlet';conn:ServiceConn;label:string;
 /** PSU bay an inlet feeds. */psu?:number;
 /** Panel position (panel units) and face, for 2D/3D cable anchors. */x:number;y:number;face:'front'|'rear'};

/** Rack PDU models: outlet plan, feed and per-outlet rating. */
/** inputW = continuous limit (80 % of the circuit, NEC 210.20 practice); ratedW = 100 % circuit capacity. */
export const PDU_MODELS:Record<string,{outlets:{conn:'C13'|'C19'|'5-15R'|'L6-30R';n:number;maxW:number}[];volts:number;inputW:number;ratedW:number;note:string}>={
 'pdu-1u-c13c19':{outlets:[{conn:'C13',n:24,maxW:2080},{conn:'C19',n:6,maxW:3330}],volts:208,inputW:17300,ratedW:21600,note:'Metered rack PDU, 208 V 3-phase 60 A input (21.6 kVA rated; 48 A / ≈17.3 kW continuous at 80 %), 24 × C13 + 6 × C19. Real units of this outlet mix are 0U vertical; drawn as a strip in the elevation.'},
 'pdu-0u-ap8868':{outlets:[{conn:'C13',n:36,maxW:2080},{conn:'C19',n:6,maxW:3330}],volts:208,inputW:8000,ratedW:10000,note:'APC NetShelter AP8868 Metered Rack PDU 2G, ZeroU: 10,000 VA, 208 V 3-phase, 35 A max line current, CS8365 (50 A California-style) input on a 1.83 m cord; ≈ 8 kW usable at the 80 % continuous rating; 36 × C13 + 6 × C19; 1829 × 56 × 51 mm, 8.52 kg (APC product data sheet).'},
 'pdu-1u-nema':{outlets:[{conn:'5-15R',n:8,maxW:1440},{conn:'L6-30R',n:2,maxW:4990}],volts:120,inputW:5760,ratedW:7200,note:'Basic 1U power distribution: 8 × NEMA 5-15R (120 V 15 A) and 2 × NEMA L6-30R (208 V 30 A) receptacles (illustrative).'},
};
export const isPdu=(d:Pick<Device,'modelKey'>|undefined)=>Boolean(d?.modelKey&&PDU_MODELS[d.modelKey]);
export const isTerminalServer=(d:Pick<Device,'modelKey'>|undefined)=>d?.modelKey==='opengear-cm8148'||d?.modelKey==='zpe-nodegrid-t48r';
export const SERIAL_PORTS=48;
/** Feed (A/B) of a PDU: from its name ("PDU-A", "… B feed") or rack position, default A. */
export const pduFeed=(d:Pick<Device,'name'>&{zeroU?:Device['zeroU']})=>d.zeroU?(d.zeroU.side==='left'?'A':'B'):/(^|[^a-z])b([^a-z]|$)|feed\s*b|-b$/i.test(d.name)?'B':'A';

const svcCache=new Map<string,ServicePort[]>();
/** Service ports of a device (console, USB, serial, PSU inlets, PDU outlets). */
export function servicePorts(d:Device):ServicePort[]{
 const k=`${d.kind}|${d.reference??''}|${d.modelKey??''}|${d.psus?'p':''}`;const hit=svcCache.get(k);if(hit)return hit;
 const out:ServicePort[]=[];
 const faces=(['front','rear'] as const).map(face=>({face,s:panelSpec(d,{side:face})}));
 // Console jacks (any face): first RJ-45 console, then a USB console.
 for(const {face,s} of faces){
  for(const j of s.jacks){
   if(!out.some(p=>p.port==='Con1')&&j.type==='rj45'&&j.conn==='management'&&/console|^con\b|serial/i.test(j.label)&&!/serial \d/i.test(j.label))out.push({port:'Con1',kind:'console',conn:'RJ45-console',label:`Console (RJ-45) · ${j.label}`,x:j.x+j.w/2,y:j.y+j.h/2,face});
   if(!out.some(p=>p.port==='Con2')&&/usb[- ]?c?.*console|console.*usb|micro-usb/i.test(j.label)&&!/idrac|ilo/i.test(j.label))out.push({port:'Con2',kind:'console',conn:'USB-console',label:`USB console · ${j.label}`,x:j.x+j.w/2,y:j.y+j.h/2,face});
  }
 }
 out.sort((a,b)=>a.port.localeCompare(b.port)); // Con1 (RJ-45) before Con2 (USB) whichever face carries them
 if(d.kind==='workstation'){const usb=faces.flatMap(({face,s})=>s.jacks.filter(j=>j.type==='usb').map(j=>({j,face})))[0];out.push({port:'Usb1',kind:'usb',conn:'USB',label:'USB (USB-serial / USB-C console)',x:usb?usb.j.x:0,y:usb?usb.j.y:0,face:usb?.face??'front'});}
 if(isTerminalServer(d)){const s=faces[0].s;let n=0;for(const j of s.jacks)if(/^((?:ports-\d+|ttyS\d+) · )?Serial \d+/.test(j.label))out.push({port:`Ser${++n}`,kind:'serial',conn:'RJ45-console',label:j.label,x:j.x+j.w/2,y:j.y+j.h/2,face:'front'});}
 // PSU inlets: one per PSU bay (rear PSU drawing), or a single inlet for adapter / fixed-PSU gear.
 const p=powerProfile(d);
 if(p.feed!=='busbar'&&p.feed!=='poe'&&p.feed!=='none'&&d.kind!=='patch'&&!isPdu(d)){
  const rear=faces[1].s,psuEx=rear.extras.filter(e=>e.kind==='psu'),inlet:ServiceConn=p.feed==='adapter'?'adapter':/C20|C19/i.test(psuSpec(d)?.connector??'')?'C20':/C16/i.test(psuSpec(d)?.connector??'')&&!/C14\/C16/i.test(psuSpec(d)?.connector??'')?'C16':'C14';
  const n=p.feed==='adapter'?1:Math.max(1,p.psuCount);
  const isInlet=(j:{type:string;label:string})=>j.type==='blank'&&/inlet|power (input|cube)|adapter|dc power|dc input/i.test(j.label)&&!/rps|usp|backup|reserved/i.test(j.label);
  // the inlet sits on whichever face the model draws it (desk units: the port face, e.g. UDR7's internal AC inlet)
  const frontIn=faces[0].s.jacks.filter(isInlet),useFront=frontIn.length>0&&!rear.jacks.some(isInlet)&&!psuEx.length,inletJacks=useFront?frontIn:rear.jacks.filter(isInlet);
  for(let i=1;i<=n;i++){const e=psuEx[i-1]??(inletJacks[i-1]?{x:inletJacks[i-1].x-inletJacks[i-1].w*.945,y:inletJacks[i-1].y,w:inletJacks[i-1].w*1.7,h:inletJacks[i-1].h}:undefined);out.push({port:`Pwr${i}`,kind:'inlet',conn:inlet,psu:i,label:`${p.feed==='adapter'?'Power adapter input':`PSU ${i} inlet`} (${inlet==='adapter'?'external adapter, NEMA 5-15 cord':inlet==='C16'?'IEC C16 — needs a C15 cord':`IEC ${inlet}`})`,x:e?e.x+e.w*.85:rear.w/2-14-(n-i)*16,y:e?e.y+e.h*.5:0,face:useFront?'front':'rear'});}
 }
 // PDU outlets.
 const pm=d.modelKey?PDU_MODELS[d.modelKey]:undefined;
 if(pm){const s=faces[0].s;let n=0;for(const j of s.jacks)if(/^Outlet \d+/.test(j.label)){n=Number(j.label.match(/^Outlet (\d+)/)![1]);const g=pm.outlets.find(o=>j.label.includes(o.conn))!;out.push({port:`Out${n}`,kind:'outlet',conn:g.conn,label:j.label,x:j.x+j.w/2,y:j.y+j.h/2,face:'front'});}}
 svcCache.set(k,out);return out;
}
export const servicePort=(d:Device|undefined,port:string)=>d?servicePorts(d).find(p=>p.port===port):undefined;
export const isServicePort=(port:string)=>/^(Con|Usb|Ser|Pwr|Out)\d+$/.test(port);
/** Service cords whose both devices still exist (a deleted device takes its cords with it). */
export const serviceCables=(b:Board):Cable[]=>scopeMemo(b,'svc:cables',()=>(b.serviceCables??[]).filter(c=>at(b,c.a.device)&&at(b,c.b.device)));
const busy=(b:Board,e:Endpoint)=>serviceCables(b).some(c=>(c.a.device===e.device&&c.a.port===e.port)||(c.b.device===e.device&&c.b.port===e.port));

/** Which end-pairs a service cable type mates (connector of each end). */
const MATES:Partial<Record<CableType,[ServiceConn[],ServiceConn[]]>>={
 'console-rollover':[['RJ45-console'],['RJ45-console','USB']],
 'console-usbc':[['USB-console'],['USB']],
 'pwr-c13-c14':[['C14'],['C13']],              // C13 fits C14 only (a C16 inlet's ridge rejects it)
 'pwr-c15-c14':[['C14','C16'],['C13']],        // notched C15 fits C16 and C14 inlets
 'pwr-c15-c20':[['C14','C16'],['C19']],
 'pwr-c19-c20':[['C20'],['C19']],
 'pwr-c13-c20':[['C14'],['C19']],             // C13→C20 jumper: C14 inlet fed from a C19 outlet (10 A cord rating)
 'pwr-nema515-c13':[['C14','adapter'],['5-15R']],
 'pwr-l630-c19':[['C20'],['L6-30R']],
};
/** Why a service cable of this type cannot join a and z ('' when it can). Order-free. */
export function serviceProblem(b:Board,a:Endpoint,z:Endpoint,type:CableType,ignore?:string):string{
 const m=MATES[type];if(!m)return `${CABLE_TYPES[type]?.label??type} is not a console or power cord.`;
 const x=at(b,a.device),y=at(b,z.device);if(!x||!y)return 'Disconnected endpoint.';if(x.id===y.id)return 'A cord needs two different devices.';
 const pa=servicePort(x,a.port),pz=servicePort(y,z.port);
 // Say why: a console or power cord aimed at a data port (or a port that is not a console / PSU / PDU socket).
 const why=(d:typeof x,port:string)=>{const svc=servicePorts(d!),con=svc.filter(p=>p.kind==='console').map(p=>p.label.split(' · ')[0]),pwr=svc.filter(p=>p.kind==='inlet'||p.kind==='outlet').map(p=>p.port);
  if(type.startsWith('console'))return `${d!.name} ${portDisplayName(d!,port)} is ${/^(Cu|Fo|Mgmt)/.test(port)?'a network data port':'not a console port'}: a ${CABLE_TYPES[type].label} plugs into the device's ${type==='console-usbc'?'USB-C console':'RJ-45 / USB console'} port${con.length?` (${con.join(', ')})`:''} and a terminal-server serial port or laptop USB — drag it to the Console jack.`;
  return `${d!.name} ${portDisplayName(d!,port)} is not a power socket: a ${CABLE_TYPES[type].label} runs from a PSU inlet to a rack PDU outlet${pwr.length?` (here: ${pwr.slice(0,4).map(q=>portDisplayName(d!,q)).join(', ')}${pwr.length>4?'…':''})`:''}.`;};
 if(!pa)return why(x,a.port);if(!pz)return why(y,z.port);
 for(const e of [a,z])if(serviceCables(b).some(c=>c.id!==ignore&&((c.a.device===e.device&&c.a.port===e.port)||(c.b.device===e.device&&c.b.port===e.port))))return `${at(b,e.device)!.name} ${portDisplayName(at(b,e.device)!,e.port)} already has a cord.`;
 const fits=(p:ServicePort,q:ServicePort)=>m[0].includes(p.conn)&&m[1].includes(q.conn);
 if(!fits(pa,pz)&&!fits(pz,pa)){const want=`${m[0].join('/')} ↔ ${m[1].join('/')}`;return `${CABLE_TYPES[type].label} mates ${want}; ${x.name} ${portDisplayName(x,a.port)} is ${pa.conn} and ${y.name} ${portDisplayName(y,z.port)} is ${pz.conn}.`;}
 if(type==='console-rollover'){const tsOrLaptop=(d:Device,p:ServicePort)=>p.kind==='serial'||p.kind==='usb'||d.kind==='workstation';if(!tsOrLaptop(x,pa)&&!tsOrLaptop(y,pz))return 'A console cable runs from the device console to a terminal-server serial port or a laptop (USB-serial adapter).';}
 return '';
}
/** Ports on `d` a cord of `type` could take (free, matching connector on either end). */
export function serviceTargets(b:Board,type:CableType,from:Endpoint):{device:Device;port:ServicePort}[]{
 const out:{device:Device;port:ServicePort}[]=[];
 for(const d of b.devices)if(d.id!==from.device)for(const p of servicePorts(d))if(!busy(b,{device:d.id,port:p.port})&&!serviceProblem(b,from,{device:d.id,port:p.port},type))out.push({device:d,port:p});
 return out;
}
/** Cord types that fit a service port. */
export function serviceTypesFor(d:Device,port:string):CableType[]{
 const p=servicePort(d,port);if(!p)return [];
 return (Object.keys(MATES) as CableType[]).filter(t=>MATES[t]!.some(side=>side.includes(p.conn)));
}
let seq=0;
/** Plug a console cable or power cord: validated, stored in board.serviceCables, PSU feeds re-synced. */
export function plugService(b:Board,a:Endpoint,z:Endpoint,type:CableType):{board?:Board;reason:string;cable?:Cable}{
 const why=serviceProblem(b,a,z,type);if(why)return {reason:why};
 const media=type.startsWith('pwr-')?'power':'console';
 const cable:Cable={id:`svc-${Date.now().toString(36)}-${(seq++).toString(36)}`,a,b:z,media,type,createdAt:Date.now()};
 const next=syncPowerFeeds({...b,serviceCables:[...serviceCables(b),cable]});
 const [x,y]=[at(b,a.device)!,at(b,z.device)!];
 return {board:next,cable,reason:`${CABLE_TYPES[type].label}: ${x.name} ${servicePort(x,a.port)!.label} ↔ ${y.name} ${servicePort(y,z.port)!.label}.`};
}
export function unplugService(b:Board,id:string):Board{return syncPowerFeeds({...b,serviceCables:serviceCables(b).filter(c=>c.id!==id)});}

/* ───────── power ───────── */
/* per board cache scope: the racks holding a PDU, and every device's inlet cords (a guide pass asks for each of 2000 devices) */
const pduRacks=(b:Board)=>scopeMemo(b,'svc:pduRacks',()=>new Set(b.devices.filter(x=>x.rack&&isPdu(x)).map(x=>x.rack!)));
const rackHasPdu=(b:Board,d:Device)=>Boolean(d.rack)&&(isPinnedOrScoped(b)?pduRacks(b).has(d.rack!):b.devices.some(x=>x.rack===d.rack&&isPdu(x)));
const inletIndex=(b:Board)=>scopeMemo(b,'svc:inlets',()=>{const by=new Map<string,Map<string,{pdu:Device;outlet:string}>>();
 for(const c of serviceCables(b))if(c.media==='power')for(const [me,other] of [[c.a,c.b],[c.b,c.a]] as const)if(/^Pwr\d+$/.test(me.port)){const p=at(b,other.device);if(p&&isPdu(p)){let m=by.get(me.device);if(!m)by.set(me.device,m=new Map());m.set(me.port,{pdu:p,outlet:other.port});}}
 return by;});
/** Power cords on a device's inlets (inlet port → PDU endpoint). */
export function inletFeeds(b:Board,d:Device):Map<string,{pdu:Device;outlet:string}>{
 if(isPinnedOrScoped(b))return new Map(inletIndex(b).get(d.id)??[]);
 const m=new Map<string,{pdu:Device;outlet:string}>();
 for(const c of serviceCables(b))if(c.media==='power')for(const [me,other] of [[c.a,c.b],[c.b,c.a]] as const)if(me.device===d.id&&/^Pwr\d+$/.test(me.port)){const p=at(b,other.device);if(p&&isPdu(p))m.set(me.port,{pdu:p,outlet:other.port});}
 return m;
}
/** True when this device's power is decided by cords (its rack holds a PDU, or a cord reaches it). */
export const cordManaged=(b:Board,d:Device)=>!isPdu(d)&&d.kind!=='patch'&&servicePorts(d).some(p=>p.kind==='inlet')&&(rackHasPdu(b,d)||inletFeeds(b,d).size>0);
/** Per-PSU feed state for a cord-managed device (undefined when cords don't apply). */
export function psuFeeds(b:Board,d:Device):{psu:number;port:string;fed:boolean;pdu?:string;outlet?:string;/** v38: the outlet as printed ("Outlet 1"), for people; `outlet` stays the slot id */outletName?:string;feed?:'A'|'B'}[]|undefined{
 if(!cordManaged(b,d))return;const f=inletFeeds(b,d);
 return servicePorts(d).filter(p=>p.kind==='inlet').map(p=>{const x=f.get(p.port);return {psu:p.psu??1,port:p.port,fed:Boolean(x&&x.pdu.power),...(x?{pdu:x.pdu.name,outlet:x.outlet,outletName:outletLabel(x.pdu,x.outlet),feed:pduFeed(x.pdu)}:{})};});
}
/** A PDU outlet as printed on the strip ("Outlet 1", "C13 outlet 4"), never the slot id. */
function outletLabel(pdu:Device,outlet:string):string{try{const l=servicePort(pdu,outlet)?.label;const h=l?.split(' · ')[0]?.replace(/\s*\([^)]*\)/g,'').trim();if(h&&!/^Out\d+$/.test(h))return h;}catch{/* no service plane */}const m=/^Out(\d+)$/.exec(outlet);return m?`Outlet ${m[1]}`:outlet;}
/** Write hw.psus[].unfed from the cords (devices that are not cord-managed are cleared). Pure; returns a new board. */
export function syncPowerFeeds(b:Board):Board{return withBoardCache(b,()=>syncPowerFeedsRaw(b));} /* the cord index is built once for the pass, not searched again for every device */
function syncPowerFeedsRaw(b:Board):Board{
 let changed=false;
 const devices=b.devices.map(d=>{
  const feeds=psuFeeds(b,d),cur=d.hw?.psus;
  const want=new Map<number,boolean>();if(feeds)for(const f of feeds)if(f.psu)want.set(f.psu,!f.fed);
  const had=(cur??[]).some(p=>p.unfed);if(!feeds&&!had)return d;
  type P=NonNullable<NonNullable<Device['hw']>['psus']>[number];
  let psus:P[]=(cur??[]).map(p=>{const u=want.get(p.slot)??false;return u===Boolean(p.unfed)?p:{...p,...(u?{unfed:true}:{unfed:undefined})} as P;}).map(p=>p.unfed===undefined?(({unfed:_u,...r})=>r)(p) as P:p);
  for(const [slot,u] of want)if(u&&!psus.some(p=>p.slot===slot))psus=[...psus,{slot,installed:true,unfed:true}];
  if(JSON.stringify(psus)===JSON.stringify(cur??[]))return d;
  changed=true;return {...d,hw:{...d.hw,psus}};
 });
 return changed?{...b,devices}:b;
}
/** Load on each PDU outlet (W, from the corded device's typical draw shared across its fed PSUs). */
export function pduLoad(b:Board,pdu:Device):{outlet:string;conn:ServiceConn;device?:string;watts:number;maxW:number}[]{
 const pm=PDU_MODELS[pdu.modelKey??''];if(!pm)return [];
 return servicePorts(pdu).filter(p=>p.kind==='outlet').map(p=>{
  const c=serviceCables(b).find(x=>x.media==='power'&&((x.a.device===pdu.id&&x.a.port===p.port)||(x.b.device===pdu.id&&x.b.port===p.port)));
  const maxW=pm.outlets.find(o=>o.conn===p.conn)!.maxW;if(!c)return {outlet:p.port,conn:p.conn,watts:0,maxW};
  const other=c.a.device===pdu.id?c.b:c.a,d=at(b,other.device);if(!d)return {outlet:p.port,conn:p.conn,watts:0,maxW};
  const fed=[...inletFeeds(b,d).values()].filter(f=>f.pdu.power).length||1,on=d.power?powerProfile(d).typicalW:0;
  return {outlet:p.port,conn:p.conn,device:d.name,watts:Math.round(on/fed),maxW};
 });
}
/** PDU summary for telemetry / DCIM: total W, % of input rating, feed. */
export function pduSummary(b:Board,pdu:Device):{feed:'A'|'B';watts:number;inputW:number;pct:number;used:number;outlets:number}|undefined{
 const pm=PDU_MODELS[pdu.modelKey??''];if(!pm)return;const l=pduLoad(b,pdu),w=l.reduce((t,x)=>t+x.watts,0);
 return {feed:pduFeed(pdu),watts:w,inputW:pm.inputW,pct:Math.round(w/pm.inputW*100),used:l.filter(x=>x.device).length,outlets:l.length};
}
/** Reason a device has no carrier because every PSU lacks a powered cord ('' otherwise). */
export function cordPowerReason(b:Board,d:Device):string{
 const f=psuFeeds(b,d);if(!f||!f.length||f.some(x=>x.fed))return '';
 return `${d.name} has no power: no PSU inlet is corded to a powered PDU outlet.`;
}

/* ───────── console ───────── */
/** Where this device's console is cabled from (terminal server port or laptop), if anywhere. */
export function consoleSource(b:Board,d:Device):{device:Device;port:string;via:string;type:CableType}|undefined{
 for(const c of serviceCables(b))if(c.media==='console')for(const [me,other] of [[c.a,c.b],[c.b,c.a]] as const)if(me.device===d.id&&/^Con\d$/.test(me.port)){const o=at(b,other.device);if(o)return {device:o,port:other.port,type:c.type!,via:`${o.name}${/^Ser/.test(other.port)?` port ${other.port.slice(3)}`:' (USB)'}`};}
}
/** Data ports never include service ports: guard for callers that mix them. */
export const isDataPort=(d:Device,port:string)=>ports(d).includes(port);

/** How a seated power cord is held in its inlet/outlet, as the vendor ships it: Cisco Catalyst PSUs have a wire
    power-cord retainer (C9300 HIG: "thread the cord through the power cord retainer"; 1900 W uses a cable-tie clip),
    Dell/HPE servers a hook-and-loop retention strap, IEC C19/C20 high-current cords a latching (P-lock style) connector on
    the PDU end; plain C13/C14 elsewhere are friction-fit. */
export function cordRetention(d:Device,port:string):'wire-bail'|'tie-clip'|'strap'|'p-lock'|'none'{
 const sp=servicePort(d,port);if(!sp||(sp.kind!=='inlet'&&sp.kind!=='outlet'))return 'none';
 if(sp.kind==='outlet')return sp.conn==='C19'?'p-lock':'none';
 const pid=psuSpec(d)?.pid??'',brand=panelSpec(d).brand.toLowerCase();
 if(/PWR-C1-1900/.test(pid))return 'tie-clip';
 if(/cisco/.test(brand)&&/^PWR-C[1-6]/.test(pid))return 'wire-bail';
 if(d.kind==='server'&&/dell|hpe/.test(brand))return 'strap';
 return sp.conn==='C20'?'p-lock':'none';
}
