/* Physical-layer and environmental behaviour of devices and links: FEC / speed / duplex negotiation, optical
   margin (src/path/budget.ts) and damaged fibre → CRC errors, flaps and err-disable, copper over length, PoE power
   cycling (voltage drop, police limit), thermal coupling (DCIM inlet or ambient → fans → throttling/shutdown,
   airflow mismatch). Pure: the topology builder applies the verdicts to its links. */
import type {Board,Cable,Device} from '../board.ts';
import {portDisplayName} from '../portNames.ts';
import {at} from '../board.ts';
import {fanBays,psuBays,scopeMemo} from '../hardware.ts';
import {SPECS} from '../specs/data.ts';
import {portMaxRate,boardCopperRate} from '../portTelemetry.ts';
import type {DeviceSpec} from '../specs/types.ts';
import * as budget from '../path/budget.ts';
import * as dcim from '../dc/dcim.ts';

export type PhysKind='fec'|'speed'|'duplex'|'optical'|'flap'|'copper'|'poe-cycle'|'thermal'|'airflow'|'power';
export type PhysIssue={kind:PhysKind;severity:'error'|'warning';device:string;port?:string;peer?:string;cable?:string;title:string;detail:string;log:string;
 /** link verdict */down?:boolean;errDisabled?:boolean;/** share of line rate that survives (CRC retransmits, collisions, throttling) */eff?:number;crcPerMin?:number};
type End={dev:Device;port:string};
const cfg=(d:Device,p:string)=>(d.net?.ifaces?.[p]??{}) as {fec?:'auto'|'rs'|'fc'|'none';speed?:string;duplex?:'auto'|'full'|'half';lldp?:boolean};
const isOptic=(c:Cable)=>c.media==='fiber'||/dac|aoc|sfp|qsfp/i.test(String(c.type??''));

/** IEEE default FEC per lane rate: 25G → RS (CL108) [FC CL74 optional], 50/100G-4 lanes → RS (CL91), 200/400G PAM4 → RS (KP4, mandatory). */
function fecOf(e:End,mbps:number):'rs'|'fc'|'none'{const f=cfg(e.dev,e.port).fec as string|undefined;if(f==='off'||f==='none')return 'none';if(f==='rs'||f==='fc')return f;return mbps>=25000?'rs':'none';}
/** Contaminated connector end face (fails IEC 61300-3-35 inspection): typical 0.5–1.0 dB extra insertion loss per mated pair. */
export const DIRTY_DB=0.75;
export const isDirty=(d:Device,p:string)=>!!(d as {hw?:{dirty?:Record<string,boolean>}}).hw?.dirty?.[p];
export function linkPhys(b:Board,a:End,z:End,c:Cable,speedMbps:number,errFlapDetect:(d:Device)=>boolean,skipDirty=false):PhysIssue[]{
 const out:PhysIssue[]=[],nm=(e:End)=>`${e.dev.name} ${portDisplayName(e.dev,e.port,'cli')}`;
 // ---- FEC (25G and faster)
 if(speedMbps>=25000&&isOptic(c)){const fa=fecOf(a,speedMbps),fz=fecOf(z,speedMbps);
  if(fa!==fz)out.push({kind:'fec',severity:'error',device:a.dev.id,port:a.port,peer:z.dev.id,cable:c.id,down:true,title:`FEC mismatch on ${nm(a)} ↔ ${nm(z)}`,detail:`${a.dev.name} uses ${FEC_NAME[fa]}, ${z.dev.name} uses ${FEC_NAME[fz]}: the PCS cannot lock, so the link stays down.`,log:`%ETHPORT-5-IF_DOWN_LINK_FAILURE: Interface ${a.port} is down (Link failure: FEC mismatch ${FEC_NAME[fa]} vs ${FEC_NAME[fz]})`});
  else if(speedMbps>=200000&&fa==='none')out.push({kind:'fec',severity:'error',device:a.dev.id,port:a.port,peer:z.dev.id,cable:c.id,down:true,title:`${speedMbps/1000}G link without FEC on ${nm(a)}`,detail:'200/400G PAM4 lanes need RS-FEC (KP4); with FEC off the pre-FEC error rate makes the link unusable.',log:`%ETHPORT-5-IF_DOWN_LINK_FAILURE: Interface ${a.port} is down (PAM4 requires RS-FEC)`});}
 // ---- speed / duplex
 const sa=cfg(a.dev,a.port),sz=cfg(z.dev,z.port),fixed=(s?:string)=>s&&s!=='auto'?Number(s):undefined;
 const fa=fixed(sa.speed),fz=fixed(sz.speed);
 const nat=Math.min(portMaxRate(a.dev,a.port),portMaxRate(z.dev,z.port))||speedMbps;void speedMbps;
 if(isOptic(c)){if((fa&&fz&&fa!==fz)||(fa&&!fz&&fa!==nat)||(fz&&!fa&&fz!==nat))out.push({kind:'speed',severity:'error',device:a.dev.id,port:a.port,peer:z.dev.id,cable:c.id,down:true,title:`Speed mismatch on ${nm(a)} ↔ ${nm(z)}`,detail:`Optics do not auto-negotiate speed: ${a.dev.name} is fixed at ${(fa??nat)/1000}G, ${z.dev.name} at ${(fz??nat)/1000}G.`,log:`%LINK-3-UPDOWN: Interface ${a.port}, changed state to down (speed mismatch)`});}
 else{if(fa&&fz&&fa!==fz)out.push({kind:'speed',severity:'error',device:a.dev.id,port:a.port,peer:z.dev.id,cable:c.id,down:true,title:`Speed mismatch on ${nm(a)} ↔ ${nm(z)}`,detail:`Both ends are hard-set to different speeds (${fa} vs ${fz} Mb/s): no carrier.`,log:`%LINK-3-UPDOWN: Interface ${a.port}, changed state to down`});
  else{// a hard-set end does not negotiate; the auto end parallel-detects speed but must assume half duplex
   const dup=(s:typeof sa,o:typeof sa)=>s.duplex&&s.duplex!=='auto'?s.duplex:(fixed(o.speed)&&o.duplex&&o.duplex!=='auto')?'half':s.duplex==='auto'||!s.duplex?(fixed(s.speed)?'half':'full'):'full';
   const da=dup(sa,sz),dz=dup(sz,sa);
   if(da!==dz){const half=da==='half'?a:z,full=da==='half'?z:a;out.push({kind:'duplex',severity:'warning',device:half.dev.id,port:half.port,peer:full.dev.id,cable:c.id,eff:0.08,crcPerMin:1200,
    title:`Duplex mismatch on ${nm(a)} ↔ ${nm(z)}`,detail:`${half.dev.name} runs half duplex, ${full.dev.name} full duplex (one end is hard-set, the other auto-negotiates): late collisions on the half-duplex side, CRC/runt errors on the full-duplex side, throughput collapses to a few percent.`,
    log:`%CDP-4-DUPLEX_MISMATCH: duplex mismatch discovered on ${half.port} (not half duplex), with ${full.dev.name} ${full.port} (full duplex)`});}}}
 // ---- twisted pair: NBASE-T / mGig down-shift (IEEE 802.3bz) — the link comes up, slower than the ports can do
 if(!isOptic(c)){let cr:ReturnType<typeof boardCopperRate>;try{cr=boardCopperRate(b,c,a.dev,a.port,z.dev,z.port);}catch{cr=undefined;}
  if(cr?.downshifted&&!fa&&!fz)out.push({kind:'speed',severity:'warning',device:a.dev.id,port:a.port,peer:z.dev.id,cable:c.id,title:`${nm(a)} ↔ ${nm(z)} negotiated down to ${cr.standard}`,detail:cr.reason??'',log:`%LINK-4-SPEED_DOWNSHIFT: Interface ${a.port}: link up at ${cr.mbps} Mb/s (advertised ${cr.nominalMbps}), cable category or length limits the rate`});}
 // ---- optical margin (path/budget.ts) and damage
 if(c.media==='fiber'&&!/dac|aoc/i.test(String(c.type??''))){let margin:number|undefined;try{margin=budget.linkBudget(b,c).optical?.marginDb;}catch{margin=undefined;}
  const dmg=(c as unknown as {damage?:{lossDb?:number;bend?:boolean}}).damage,dmgDb=(dmg?.lossDb??0)+(dmg?.bend?(String(c.type).includes('om')?2.5:1.5):0);
  const dirty=skipDirty?[]:[a,z].filter(e=>isDirty(e.dev,e.port)),dirtyDb=dirty.length*DIRTY_DB,extra=dmgDb+dirtyDb;
  if(margin!==undefined||extra){const m=(margin??3)-extra,why=(dmgDb?` (${dmg?.bend?'over-bent':'damaged'} fibre adds ${dmgDb.toFixed(1)} dB)`:'')+(dirtyDb?` (dirty connector on ${dirty.map(e=>`${e.dev.name} ${e.port}`).join(' and ')} — fails IEC 61300-3-35 end-face inspection, +${dirtyDb.toFixed(2)} dB)`:'');
   if(m<-3)out.push({kind:'optical',severity:'error',device:a.dev.id,port:a.port,peer:z.dev.id,cable:c.id,down:true,title:`Loss of signal on ${nm(a)} ↔ ${nm(z)}`,detail:`Rx power is ${(-m).toFixed(1)} dB below receiver sensitivity${why}.`,log:`%SFF8472-5-THRESHOLD_VIOLATION: ${a.port}: Rx power low alarm; %LINK-3-UPDOWN: Interface ${a.port}, changed state to down`});
   else if(m<0){const ed=errFlapDetect(a.dev)||errFlapDetect(z.dev);out.push({kind:'flap',severity:'error',device:a.dev.id,port:a.port,peer:z.dev.id,cable:c.id,eff:0.25,crcPerMin:5000,down:ed,errDisabled:ed,title:`Link flapping on ${nm(a)} ↔ ${nm(z)}${ed?' (err-disabled)':''}`,detail:`Optical margin is ${m.toFixed(1)} dB${why}: the receiver loses lock intermittently, so the link bounces and every bounce drops traffic.${ed?' errdisable detect cause link-flap shut the port.':''}`,log:ed?`%PM-4-ERR_DISABLE: link-flap error detected on ${a.port}, putting ${a.port} in err-disable state`:`%LINK-3-UPDOWN: Interface ${a.port}, changed state to down (flapping)`});}
   else if(m<0.3)out.push({kind:'optical',severity:'warning',device:a.dev.id,port:a.port,peer:z.dev.id,cable:c.id,eff:0.97,crcPerMin:40,title:`Low optical margin on ${nm(a)} ↔ ${nm(z)}`,detail:`Only ${m.toFixed(1)} dB of margin${why}: bit errors show up as input CRC errors and retransmits.`,log:`%SFF8472-5-THRESHOLD_VIOLATION: ${a.port}: Rx power low warning`});}}
 return out;}
const FEC_NAME={rs:'RS-FEC (CL91/CL108)',fc:'FC-FEC (CL74)',none:'no FEC'} as const;

/** Copper channel: within 100 m clean; 100–110 m marginal (CRC errors, the link stays up); beyond that no link. */
export function copperLength(lengthM:number):{state:'ok'|'errors'|'down';reason?:string;eff?:number}{
 if(lengthM>110)return {state:'down',reason:`copper run of ${lengthM} m exceeds the 100 m Ethernet channel limit (no link)`};
 if(lengthM>100)return {state:'errors',eff:0.85,reason:`copper run of ${lengthM} m exceeds the 100 m channel limit: insertion loss causes CRC errors`};
 return {state:'ok'};}

/** PoE at the PD: voltage drop over the run (Ohm's law per class) and a police limit. Returns a cycling verdict. */
export function poeCycle(cls:number|undefined,watts:number,lengthM:number,policeW?:number):{cycling:boolean;reason?:string}{
 if(policeW!==undefined&&watts>policeW)return {cycling:true,reason:`PD draws ${watts} W, above the ${policeW} W police limit: the PSE cuts power and the PD reboots in a loop`};
 if(cls===undefined)return {cycling:false};
 try{const r=budget.poeDrop({cls,lengthM,pdW:watts}),row=budget.POE_CLASSES.find(x=>x.cls===cls);if(lengthM<=110&&row&&(r.pdV<row.pdMinV||r.notes.some(n=>/loop resistance/.test(n))))return {cycling:true,reason:`voltage at the PD is ${r.pdV} V over ${lengthM} m, below its ${row.pdMinV} V minimum: it browns out and power-cycles`};}catch{/* optional */}
 return {cycling:false};}

// ------------------------------------------------------------------ thermal
export type Thermal={inletC:number;fanPct:number;asicC:number;maxInletC:number;state:'ok'|'warn'|'throttle'|'shutdown';reason?:string;source:'override'|'dcim'|'ambient'};
const specOf=(d:Device):DeviceSpec|undefined=>{try{return (SPECS as Record<string,DeviceSpec>)[String(d.reference??d.modelKey??'')];}catch{return undefined;}};
const thermCache=new WeakMap<Board,Map<string,Thermal>>();
/** Inlet temperature: per-device override → DCIM device reading (data-centre sites) → board ambient (+8 °C when its airflow fights the rack). */
export function thermals(b:Board):Map<string,Thermal>{return scopeMemo(b,'net:thermals',()=>thermalsRaw(b));} /* per-scope: in-place edits between calls are always seen */
function thermalsRaw(b:Board):Map<string,Thermal>{const m=new Map<string,Thermal>();
 const amb=(b as unknown as {ambientC?:number}).ambientC??24;const dc=new Map<string,dcim.DeviceReading>();
 for(const s of new Set(b.devices.map(d=>d.site).filter(Boolean) as string[])){const site=b.sites?.find(x=>x.id===s);if(!site||site.kind!=='datacenter')continue;
  try{const t=dcim.dcimTelemetry(b,site,{t:14*3600});for(const r of t.racks)for(const d of r.devices)dc.set(d.id,d);}catch{/* optional */}}
 const rackFlow=new Map<string,string>();for(const r of new Set(b.devices.map(d=>d.rack).filter(Boolean))){const cnt=new Map<string,number>();for(const d of b.devices)if(d.rack===r){const f=d.airflow??'front-to-back';cnt.set(f,(cnt.get(f)??0)+1);}rackFlow.set(r,[...cnt].sort((x,y)=>y[1]-x[1])[0][0]);}
 for(const d of b.devices){if(!d.power||d.kind==='patch')continue;const sp=specOf(d),maxIn=sp?.operatingTempC?.max??(d.kind==='server'?35:45);
  const ov=(d as unknown as {inletC?:number}).inletC,rd=dc.get(d.id);let inlet:number,source:Thermal['source'],reason:string|undefined;
  if(typeof ov==='number'){inlet=ov;source='override';}else if(rd&&rd.inletC){inlet=rd.inletC;source='dcim';}else{inlet=amb;source='ambient';}
  if(source!=='override'&&d.rack&&(d.airflow??'front-to-back')!==rackFlow.get(d.rack)){inlet+=8;reason=`airflow ${d.airflow??'front-to-back'} fights the rack's ${rackFlow.get(d.rack)}: it breathes hot-aisle exhaust (+8 °C)`;}
  let badFans=0;try{badFans=fanBays(d).filter(f=>!f.ok).length;}catch{badFans=0;}
  const fanPct=Math.round(Math.min(100,Math.max(30,30+(inlet-20)*(70/Math.max(1,maxIn-20)))+badFans*15));
  const asic=Math.round(inlet+24+11*badFans+(fanPct>=100?6:0));
  let state:Thermal['state']='ok';
  if(rd?.shutdown||inlet>maxIn+10||asic>=110){state='shutdown';reason=(reason?reason+'; ':'')+`inlet ${inlet} °C / ASIC ${asic} °C beyond the shutdown threshold`;}
  else if(rd?.throttled||inlet>maxIn||asic>=95){state='throttle';reason=(reason?reason+'; ':'')+`inlet ${inlet} °C above the ${maxIn} °C operating limit: forwarding throttled`;}
  else if(inlet>maxIn-5||badFans){state='warn';reason=reason??(badFans?`${badFans} fan(s) failed: remaining fans at ${fanPct} %`:`inlet ${inlet} °C close to the ${maxIn} °C limit`);}
  else if(reason)state='warn';
  m.set(d.id,{inletC:Math.round(inlet*10)/10,fanPct,asicC:asic,maxInletC:maxIn,state,...(reason?{reason}:{}),source});}
 thermCache.set(b,m);return m;}
export function thermalIssues(b:Board):PhysIssue[]{const out:PhysIssue[]=[];for(const [id,t] of thermals(b)){const d=at(b,id);if(!d||t.state==='ok')continue;
  out.push({kind:/airflow/.test(t.reason??'')&&t.state==='warn'?'airflow':'thermal',severity:t.state==='warn'?'warning':'error',device:id,title:t.state==='shutdown'?`${d.name} shut down on temperature`:t.state==='throttle'?`${d.name} is thermally throttling`:`${d.name} running hot`,
   detail:`${t.reason??''}. Fans at ${t.fanPct} %, inlet ${t.inletC} °C, ASIC ${t.asicC} °C (limit ${t.maxInletC} °C inlet).`,eff:t.state==='throttle'?0.5:undefined,down:t.state==='shutdown',
   log:t.state==='shutdown'?`%ENVMON-0-SHUTDOWN: Temperature critical (inlet ${t.inletC} C): shutting down`:t.state==='throttle'?`%ENVMON-1-TEMP_CRITICAL: inlet ${t.inletC} C above limit, throttling`:`%ENVMON-4-TEMP_WARN: inlet ${t.inletC} C, fans ${t.fanPct}%`});}
 return out;}
export const singlePsuDown=(d:Device)=>{try{const p=psuBays(d);return p.length>0&&!p.some(x=>x.ok);}catch{return false;}};

/** LLDP / CDP neighbour discovery: the global protocol must run on both devices, the local port must receive and the peer port transmit. */
export function discoveryOn(proto:'lldp'|'cdp',d:Device,p:string,peer:Device,peerPort:string):boolean{
 type X={lldp?:boolean|{tx?:boolean;rx?:boolean};cdp?:boolean};type N={lldpRun?:boolean;lldp?:boolean;cdpRun?:boolean};
 const n=(x:Device)=>(x.net??{}) as N,i=(x:Device,q:string)=>(x.net?.ifaces?.[q]??{}) as X;
 if(proto==='cdp')return n(d).cdpRun!==false&&n(peer).cdpRun!==false&&i(d,p).cdp!==false&&i(peer,peerPort).cdp!==false;
 const on=(x:Device,q:string,dir:'tx'|'rx')=>{const l=i(x,q).lldp;return n(x).lldpRun!==false&&n(x).lldp!==false&&l!==false&&!(typeof l==='object'&&l[dir]===false);};
 return on(d,p,'rx')&&on(peer,peerPort,'tx');}

/** Power budget: a device whose working PSUs together deliver less than its draw cannot stay up (it boots into a power
    deny / reboot loop); a redundant pair that lost one PSU but still covers the draw keeps running with an alarm. */
export function powerIssues(b:Board):PhysIssue[]{const out:PhysIssue[]=[];
 for(const d of b.devices){if(!d.power||d.kind==='patch')continue;let bays:ReturnType<typeof psuBays>=[];try{bays=psuBays(d);}catch{bays=[];}const inst=bays.filter(x=>x.installed&&!x.blank);if(!inst.length)continue;
  const ok=inst.filter(x=>x.ok),cap=ok.reduce((t,x)=>t+(x.ratingW||0),0);const pw=(specOf(d) as {powerW?:{typical?:number;max?:number}}|undefined)?.powerW;const draw=pw?.typical??(pw?.max?Math.round(pw.max*0.6):undefined);
  if(!ok.length||draw===undefined||cap<=0)continue;
  if(cap<draw)out.push({kind:'power',severity:'error',device:d.id,title:`${d.name} has too little PSU capacity`,detail:`Working PSUs deliver ${cap} W but the device draws about ${draw} W: it cannot boot fully (power-deny / reboot loop).`,down:true,log:`%PLATFORM_ENV-1-PWR_INSUFFICIENT: available power ${cap} W below required ${draw} W`});
  else if(ok.length<inst.length&&cap<draw*1.0+1)out.push({kind:'power',severity:'warning',device:d.id,title:`${d.name} lost PSU redundancy`,detail:`${inst.length-ok.length} PSU(s) failed or unfed; the remaining ${cap} W just covers the ${draw} W draw — another failure takes it down.`,log:`%PLATFORM_ENV-1-PWR_REDUNDANCY_LOST: PSU redundancy lost`});}
 return out;}
