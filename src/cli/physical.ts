/* Physical layer data for every CLI: environment (PSUs, fans, temperatures, airflow), transceiver DOM from the
   path optical budget, TDR from the cable length, PoE, error counters, alarms. Renderers per vendor live in phys-show.ts. */
import {at,ports,portMedium,type Board,type Cable,type Device} from '../board.ts';
import {hwStatus} from '../anatomy.ts';
import {portOptic,portTransceiverLabel,linkDetail} from '../hardware.ts';
import {seatedOptic} from './opticinfo.ts';
import {portStat,fmtMac,hash} from '../portTelemetry.ts';
import {cableLength} from '../path/lengths.ts';
import {linkBudget} from '../path/budget.ts';
import {deviceAirflow,rackThermal} from '../power.ts';
import {specFor} from '../specs/index.ts';
import {thermals} from '../net/phys.ts';
import {portTraffic} from '../net/trafficStore.ts';
import {serialOf} from './common.ts';
import {neededAirflow,airflowOptions} from '../psuSpec.ts';
import type {NetConfig} from '../net/types.ts';

const r1=(x:number)=>Math.round(x*10)/10,r2=(x:number)=>Math.round(x*100)/100;
const frac=(s:string)=>(hash(s)%1000)/1000;
export const cableAt=(b:Board,id:string,p:string):Cable|undefined=>b.cables.find(c=>(c.a.device===id&&c.a.port===p)||(c.b.device===id&&c.b.port===p));

// ------------------------------------------------------------------ environment
export type PsuRow={slot:number;state:'ok'|'failed'|'absent'|'blank';pid:string;serial:string;capW:number;inW:number;outW:number;inV:number;airflow:'port-side-intake'|'port-side-exhaust'};
export type FanRow={slot:number;state:'ok'|'failed'|'absent';rpm:number;pct:number;airflow:'front-to-back'|'back-to-front';dir:'port-side-intake'|'port-side-exhaust';pid:string};
export type TempRow={name:string;value:number;warn:number;crit:number;state:'ok'|'warning'|'critical'};
export type Env={psus:PsuRow[];fans:FanRow[];temps:TempRow[];alarms:{sev:'critical'|'major'|'minor';source:string;text:string}[];airflow:'front-to-back'|'back-to-front'|'none';rackAirflowBad:boolean;powerW:number;inletC:number};
export function envOf(b:Board,d:Device):Env{
 const th=(()=>{try{return thermals(b).get(d.id);}catch{return undefined;}})();
 const jitter=(k:string)=>((hash(d.id+k)%31)-15)/10; // ±1.5 °C per device and sensor: no two boxes read the same
 const load=(()=>{try{const us=ports(d).map(p=>portTraffic(d.id,p)?.util??0);return us.length?Math.min(1,us.reduce((a,x)=>a+x,0)/Math.max(1,us.filter(x=>x>0).length||1)):0;}catch{return 0;}})();
 const inletC=r1(th?.inletC??(d.rack?(()=>{try{return rackThermal(b,d.rack).inletC;}catch{return 24;}})():24)+jitter('in')*.4);
 const h=hwStatus(d,{inletC,traffic:load});const spec=specFor(d);const af=deviceAirflow(d);
 // model-specific heat: high-power ASICs (DC switches, 400G/800G) run hotter than campus access switches
 const watts=spec?.powerW?.typical??180,heat=Math.min(30,watts/60);
 if(th){h.temps.asic=Math.round(Math.max(th.asicC,inletC+12+heat)+jitter('asic'));h.temps.cpu=Math.round(inletC+10+heat*.5+8*load+jitter('cpu'));}
 else{h.temps.cpu=Math.round(h.temps.cpu+heat*.4+jitter('cpu'));h.temps.asic=Math.round(h.temps.asic+heat*.7+jitter('asic'));}
 h.temps.inlet=inletC;
 const fanPct=th?.fanPct??Math.min(100,Math.round(30+heat*1.5+40*load+(h.fans.some(f=>!f.ok)?25:0)));
 h.fans=h.fans.map(f=>({...f,rpm:f.ok&&d.power?Math.round(16000*fanPct/100+f.slot*37+((hash(d.id+'f'+f.slot)%120)-60)):0}));
 const share=(()=>{const live=h.psus.filter(p=>p.ok).length||1;return Math.round((spec?.powerW?.typical??180)/live);})();
 const psuPid=(cap:number)=>spec?.psu?.options?.find(o=>o.watts===cap)?.pid??spec?.psu?.options?.[0]?.pid??`PWR-${cap}W-AC`;
 const psus:PsuRow[]=h.psus.map(p=>({slot:p.slot,state:p.blank?'blank':!p.installed?'absent':p.failed?'failed':'ok',pid:p.model??psuPid(p.ratingW),serial:serialOf({...d,id:`${d.id}psu${p.slot}`},'DTN'),capW:p.ratingW,inW:p.ok&&d.power?Math.round(share*1.08):0,outW:p.ok&&d.power?share:0,inV:p.ok?230:0,airflow:d.hw?.psus?.find(x=>x.slot===p.slot)?.airflow??neededAirflow(d)}));
 const fans:FanRow[]=h.fans.map(f=>{const hf=d.hw?.fans?.find(x=>x.slot===f.slot);const dir=(hf?.airflow??neededAirflow(d)) as FanRow['dir'];const opt=airflowOptions(d,'fan').find(o=>o.dir===dir);return {slot:f.slot,state:!f.installed?'absent':f.failed?'failed':'ok',rpm:f.rpm,pct:f.rpm?fanPct:0,airflow:(d.kind==='server'?dir==='port-side-intake':dir==='port-side-exhaust')?'back-to-front':'front-to-back',dir,pid:(hf as {model?:string}|undefined)?.model??opt?.pid??`FAN-${String(d.modelKey??'').toUpperCase()}`};});
 const st=(v:number,w:number,c:number):TempRow['state']=>v>=c?'critical':v>=w?'warning':'ok';
 const temps:TempRow[]=[{name:'Inlet',value:h.temps.inlet,warn:42,crit:56},{name:'CPU',value:h.temps.cpu,warn:80,crit:96},{name:'ASIC',value:h.temps.asic,warn:85,crit:105}].map(t=>({...t,state:st(t.value,t.warn,t.crit)}));
 const alarms:Env['alarms']=h.alarms.map(a=>({sev:/No working PSU|down/.test(a)?'critical':/PSU|Power|Fan|Module/.test(a)?'major':'minor',source:/PSU|Power/.test(a)?'Power Supply':/Fan/.test(a)?'Fan Tray':/Module/.test(a)?'Module':'Temperature',text:a}));
 const rackAirflowBad=af==='back-to-front';
 if(rackAirflowBad)alarms.push({sev:'major',source:'Fan Tray',text:'Airflow direction mismatch: fans exhaust port-side (back-to-front) in a front-to-back rack — hot air recirculates into the cold aisle'});
 if(th&&th.state!=='ok'&&th.reason)alarms.push({sev:th.state==='shutdown'||th.state==='throttle'?'critical':'minor',source:'Temperature',text:th.reason});
 for(const t of temps)if(t.state!=='ok')alarms.push({sev:t.state==='critical'?'critical':'minor',source:'Temperature',text:`${t.name} temperature ${t.value} C exceeds ${t.state} threshold (${t.state==='critical'?t.crit:t.warn} C)`});
 return {psus,fans,temps,alarms,airflow:af,rackAirflowBad,powerW:psus.reduce((s,p)=>s+p.outW,0),inletC};
}

// ------------------------------------------------------------------ transceivers (DOM)
export type DomRow={port:string;present:boolean;dac:boolean;optic:string;label:string;pid:string;vendor:string;serial:string;wavelength:number;lanes:number;lengthM?:number;
 temp:number;volt:number;bias:number;tx:number;rx:number;
 th:{temp:[number,number,number,number];volt:[number,number,number,number];bias:[number,number,number,number];tx:[number,number,number,number];rx:[number,number,number,number]};status:'ok'|'low'|'los'|'high'|'off'};
const OPTIC_PID:Record<string,{pid:string;wl:number;lanes:number;tx:number;sens:number;vendor:string}>={SR:{pid:'SFP-10G-SR',wl:850,lanes:1,tx:-2.4,sens:-11.1,vendor:'CISCO-FINISAR'},LR:{pid:'SFP-10G-LR',wl:1310,lanes:1,tx:-0.9,sens:-14.4,vendor:'CISCO-AVAGO'},
 CWDM4:{pid:'QSFP-100G-CWDM4-S',wl:1311,lanes:4,tx:0.5,sens:-11.5,vendor:'CISCO-INNOLIGHT'},PSM4:{pid:'QSFP-100G-PSM4-S',wl:1310,lanes:4,tx:-1,sens:-10.7,vendor:'CISCO-AOI'},'SR4':{pid:'QSFP-100G-SR4-S',wl:850,lanes:4,tx:-1,sens:-10.3,vendor:'CISCO-FINISAR'},
 'FR4-200':{pid:'QSFP-200G-FR4',wl:1311,lanes:4,tx:1,sens:-7.5,vendor:'INNOLIGHT'},'FR4-400':{pid:'QDD-400G-FR4-S',wl:1311,lanes:4,tx:2,sens:-6.5,vendor:'CISCO-INNOLIGHT'},'DR4-400':{pid:'QDD-400G-DR4-S',wl:1311,lanes:4,tx:1.5,sens:-5.9,vendor:'CISCO-INNOLIGHT'}};
export function domOf(b:Board,d:Device,p:string):DomRow|undefined{
 if(portMedium(d,p)!=='fiber')return;
 const op=String(portOptic(d,p));const c=cableAt(b,d.id,p);const present=op!=='empty'&&(Boolean(d.optics?.[p])||Boolean(c)||op!=='SR');
 const label=portTransceiverLabel(d,p);const dac=/DAC|AOC/.test(op)||Boolean(c?.type&&/dac/.test(c.type));
 const meta=OPTIC_PID[op]??{pid:label.replace(/\s.*$/,''),wl:/850|SR/.test(label)?850:1310,lanes:/QSFP|100G|200G|400G/.test(label)?4:1,tx:-1,sens:-11,vendor:'GENERIC'};
 const st=portStat(b,d,p);const off=!d.power||d.disabled.includes(p);const seed=d.id+p;
 const len=c?cableLength(b,c):undefined;
 let tx=off||!present||dac?-40:r1(meta.tx+(frac(seed+'tx')-.5)*.6),rx=-40,status:DomRow['status']=off?'off':'los';
 if(c&&present&&!dac){const lb=(()=>{try{return linkBudget(b,c,len);}catch{return undefined;}})();const up=linkDetail(b,c).up;
  const farTx=meta.tx+(frac(seed+'far')-.5)*.6;
  if(up){const loss=lb?.optical?.lossDb??(st.dom?(meta.tx-st.dom.rx):1.2);rx=r1(farTx-loss);}
  status=!up?'los':rx<meta.sens+1?'low':rx>meta.tx+3?'high':'ok';}
 else if(dac)status=c&&linkDetail(b,c).up?'ok':'los';
 const tempV=r1(34+frac(seed+'t')*10+(st.state==='up'?4:0)),volt=r2(3.27+frac(seed+'v')*.05),bias=off||!present||dac?0:r1((meta.wl===850?6.8:38)+(frac(seed+'b')-.5)*3);
 const th={temp:[75,70,0,-5] as [number,number,number,number],volt:[3.63,3.46,3.13,2.97] as [number,number,number,number],bias:(meta.wl===850?[12,10,2,1]:[85,75,15,10]) as [number,number,number,number],
  tx:[r1(meta.tx+4),r1(meta.tx+3),r1(meta.tx-6),r1(meta.tx-8)] as [number,number,number,number],rx:[r1(meta.tx+4),r1(meta.tx+3),r1(meta.sens+1),r1(meta.sens-1)] as [number,number,number,number]};
 return {port:p,present,dac,optic:op,label,...((so=>so?{pid:so.pn,vendor:so.vendor,serial:so.serial}:{pid:meta.pid,vendor:meta.vendor,serial:serialOf({...d,id:seed+'sfp'},'FNS')})(seatedOptic(d,p))),wavelength:meta.wl,lanes:meta.lanes,...(len?{lengthM:r1(len.meters)}:{}),temp:tempV,volt,bias,tx,rx,th,status};
}
/** Flag like IOS: ++ high alarm, + high warning, - low warning, -- low alarm. */
export const domFlag=(v:number,t:[number,number,number,number])=>v>=t[0]?'++':v>=t[1]?'+':v<=t[3]?'--':v<=t[2]?'-':'';

// ------------------------------------------------------------------ TDR (cable diagnostics)
export type Tdr={port:string;status:'ok'|'not-connected'|'open'|'short'|'fiber'|'dac'|'unknown';lengthM:number;pairs:{pair:string;pins:string;lengthM:number;status:'Normal'|'Open'|'Short'|'Not Completed'|'Impedance Mis'}[];speed:string;note?:string};
export function tdrOf(b:Board,d:Device,p:string):Tdr{
 const c=cableAt(b,d.id,p);const st=portStat(b,d,p);const speed=st.state==='up'?(st.speed>=1000?`${st.speed/1000}G`:`${st.speed}M`):'auto';
 const P=[['A','1-2'],['B','3-6'],['C','4-5'],['D','7-8']];
 if(portMedium(d,p)==='fiber'&&!(c?.type&&/cat/.test(c.type)))return {port:p,status:c?.type&&/dac/.test(c.type)?'dac':'fiber',lengthM:c?r1(cableLength(b,c).meters):0,pairs:[],speed,note:'TDR is only supported on copper (RJ-45) ports'};
 if(!c)return {port:p,status:'not-connected',lengthM:0,pairs:P.map(([pair,pins])=>({pair,pins,lengthM:0,status:'Open'})),speed};
 const T=tdrReading(b,d.id,p);const len=T.lengthM; /* single length truth (portDetail.tdrReading / channelLengthM) */const fault=(c as {fault?:'open'|'short'}).fault;const far=c.a.device===d.id?c.b:c.a;const fd=at(b,far.device);
 const farDead=!fd||fd.kind==='patch'&&!b.cables.some(x=>x!==c&&((x.a.device===far.device&&x.a.port===far.port)||(x.b.device===far.device&&x.b.port===far.port)));
 const ld=linkDetail(b,c);const long=/100 m|exceeds|too long|channel/i.test(ld.reason);
 if(fault==='short')return {port:p,status:'short',lengthM:len,pairs:P.map(([pair,pins],i)=>({pair,pins,lengthM:i===1?Math.max(1,Math.round(len*.4)):len,status:i===1?'Short':'Normal'})),speed};
 if(fault==='open'||farDead)return {port:p,status:'open',lengthM:len,pairs:P.map(([pair,pins])=>({pair,pins,lengthM:fault==='open'?Math.max(1,Math.round(len*.6)):len,status:'Open'})),speed,note:farDead?'far end not terminated':undefined};
 if(long)return {port:p,status:'unknown',lengthM:len,pairs:P.map(([pair,pins])=>({pair,pins,lengthM:len,status:'Impedance Mis'})),speed,note:ld.reason};
 return {port:p,status:'ok',lengthM:len,pairs:T.pairs.map(x=>({pair:x.pair,pins:x.pins,lengthM:x.lengthM,status:'Normal' as const})),speed};
}

// ------------------------------------------------------------------ PoE / counters
export function poeRow(b:Board,d:Device,p:string){const st=portStat(b,d,p);const x=st.poe;const cfg=(d.net?.ifaces?.[p] as {poe?:{mode?:'auto'|'never'|'static';max?:number}}|undefined)?.poe;
 const admin=cfg?.mode==='never'||d.disabled.includes(p)?'off':cfg?.mode==='static'?'static':'auto';const on=x?.status==='delivering'&&admin!=='off';
 return {admin,oper:on?'on':admin==='off'?'off':'off',watts:on?x!.watts:0,cls:on?x!.cls:undefined,device:on?(x!.device||'Ieee PD'):'n/a',max:cfg?.max??x?.max??30,allocated:on?Math.max(x!.watts,[4,7,15.4,15.4,30,45,60,75,90][x!.cls]??15.4):0};}
export function errCounters(b:Board,d:Device,p:string){const st=portStat(b,d,p);const c=cableAt(b,d.id,p);const bad=c&&!linkDetail(b,c).up&&st.state!=='disabled';const seed=d.id+p;const dom=domOf(b,d,p);const marginal=dom&&dom.status==='low';
 const n=(k:string,base:number)=>Math.round(base*(frac(seed+k)+.2));
 return {align:0,fcs:marginal?n('fcs',4800):bad?n('fcs',40):0,xmit:0,rcv:marginal?n('rcv',4800):0,undersize:0,outDiscards:0,single:0,multi:0,late:0,excess:0,carrier:bad?n('car',3):0,runts:0,giants:0,symbol:marginal?n('sym',900):0,crc:marginal?n('crc',4800):bad?n('crcb',40):0};}
export const macOf=(b:Board,d:Device,p:string)=>fmtMac(portStat(b,d,p).mac,'cisco');
export {ports};

// ------------------------------------------------------------------ live interface counters (integrated over time)
/** Control-plane load a port sends when idle, from what is actually enabled: STP BPDUs (2 s), LLDP (30 s), CDP (60 s), OSPF hellos (10 s), BGP keepalives (60 s). */
export function ctlBps(d:Device,p:string):number{const n=d.net as (NetConfig&{lldpRun?:boolean;cdpRun?:boolean})|undefined;const ic=n?.ifaces?.[p] as {routed?:boolean;ip?:string;lldp?:{tx?:boolean};cdp?:boolean}|undefined;
 const l2=d.kind==='switch'&&!ic?.routed&&!ic?.ip;let bps=0;const fl=String(d.modelKey??'');void fl;
 if(l2&&!(n?.stp as {disabledVlans?:number[]}|undefined)?.disabledVlans?.includes(1))bps+=68*8/2;
 if(ic?.lldp?.tx!==false&&n?.lldpRun!==false&&d.kind!=='workstation')bps+=250*8/30;
 if((d.kind==='switch'||d.kind==='router')&&n?.cdpRun!==false&&ic?.cdp!==false)bps+=380*8/60;
 if(n?.ospf&&(ic?.ip||!l2))bps+=90*8/10;if(n?.bgp?.neighbors.length&&(ic?.ip))bps+=59*8/60;
 if(d.kind==='workstation'||d.kind==='server')bps+=(d.net?.host?.mode==='dhcp'?0:0)+120*8/60; // ARP/mDNS chatter
 return Math.round(bps);}
type Acc={t:number;inB:number;outB:number;inP:number;outP:number;bc:number;mc:number;cleared?:number};
const ACC=new Map<string,Acc>();
/** Interface counters that move with real time and the current rate (engine traffic when measured, else control-plane load). `clearCounters` resets them like `clear counters`. */
export function liveCounters(b:Board,d:Device,p:string):{inBps:number;outBps:number;inPkts:number;outPkts:number;inBytes:number;outBytes:number;bcast:number;mcast:number;lastInS?:number;cleared?:number;measured:boolean}{
 const st=portStat(b,d,p);const up=st.state==='up';const tr=up?portTraffic(d.id,p):undefined;const c=cableAt(b,d.id,p);
 const far=c?(c.a.device===d.id&&c.a.port===p?c.b:c.a):undefined;const fd=far?b.devices.find(x=>x.id===far.device):undefined;
 const inBps=up?(tr?Math.round(tr.inBps):fd?ctlBps(fd,far!.port):0):0,outBps=up?(tr?Math.round(tr.outBps):ctlBps(d,p)):0;
 const k=d.id+'|'+p,now=Date.now();let a=ACC.get(k);
 if(!a){const age=up&&c?.createdAt?Math.max(0,(now-c.createdAt)/1000):0;a={t:now,inB:age*inBps/8,outB:age*outBps/8,inP:age*inBps/8/(tr?512:96),outP:age*outBps/8/(tr?512:96),bc:age*inBps/8/96*.2,mc:age*inBps/8/96*.6};ACC.set(k,a);}
 const dt=Math.max(0,(now-a.t)/1000);if(up){a.inB+=dt*inBps/8;a.outB+=dt*outBps/8;a.inP+=dt*inBps/8/(tr?512:96);a.outP+=dt*outBps/8/(tr?512:96);a.bc+=dt*inBps/8/96*(tr?.01:.2);a.mc+=dt*inBps/8/96*(tr?.02:.6);}a.t=now;
 /* bytes imply at least one frame: never "0 packets input, 86 bytes" */const pk=(p0:number,b0:number)=>Math.max(Math.floor(p0),b0>=1?Math.ceil(b0/1518):0);
 return {inBps,outBps,inPkts:pk(a.inP,a.inB),outPkts:pk(a.outP,a.outB),inBytes:Math.floor(a.inB),outBytes:Math.floor(a.outB),bcast:Math.floor(a.bc),mcast:Math.floor(a.mc),lastInS:up&&inBps?Math.min(30,Math.round(8*96/Math.max(1,inBps))):undefined,cleared:a.cleared,measured:Boolean(tr)};}
export function clearCounters(d:Device,p?:string){const now=Date.now();for(const k of [...ACC.keys()])if(k.startsWith(d.id+'|')&&(!p||k===d.id+'|'+p))ACC.set(k,{t:now,inB:0,outB:0,inP:0,outP:0,bc:0,mc:0,cleared:now});
 if(p&&!ACC.has(d.id+'|'+p))ACC.set(d.id+'|'+p,{t:now,inB:0,outB:0,inP:0,outP:0,bc:0,mc:0,cleared:now});}

import {tdrReading} from '../net/portDetail.ts';
import {registerLiveCounters} from '../net/hooks.ts';
registerLiveCounters(liveCounters);
