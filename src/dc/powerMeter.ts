/* Electrical state and alarms of board-level power gear (rack PDUs, ORv3 / HPR power shelves). One implementation shared by
   the facility panel (dc/devicePower deviceFacility) and the Anatomy LEDs (anatomy ledState), so a PDU whose panel lights
   Overload can't show a green "load normal" STATUS LED. Kept light on purpose: anatomy imports it, so no dc/model here. Pure. */
import type {Board,Device} from '../board.ts';
import {PDU_MODELS,pduFeed,pduLoad} from '../service.ts';
import {HPR_SHELF_W,ORV3_SHELF_W,devicePower,powerProfile,rectifierEfficiency} from '../power.ts';
import {deviceOnline} from '../hardware.ts';
import type {Alarm} from './dcim.ts';

/** Input breaker = the 100 % circuit rating (pdu-1u-c13c19: 60 A, 208 V 3Φ = 21.6 kVA rated; its 80 % continuous limit is
    48 A ≈ 17.3 kW = PDU_MODELS.inputW). AP8868: 35 A max line current (APC data sheet). The 80 % rule is applied once,
    by the warnPct alarm default, never by derating the breaker itself. */
export const PDU_BREAKER_A:Record<string,number>={'pdu-0u-ap8868':35,'pdu-1u-c13c19':60,'pdu-1u-nema':30};
/** Facility setpoint defaults (DEVICE_SETPOINTS in devicePower.ts uses these as its `def`). */
export const PDU_SP_DEF={warnPct:80,critPct:90,imbalancePct:20},SHELF_SP_DEF={voutV:51,n1:true,psuMask:6,otC:75};
type Fac={facility?:Record<string,number|boolean|string>};
const sp=<T,>(d:Device,key:string,def:T):T=>{const v=(d as Device&Fac).facility?.[key];return (v!==undefined?v:def) as T;};
const r0=(x:number)=>Math.round(x),r1=(x:number)=>Math.round(x*10)/10;
export const isPowerShelf=(d:Pick<Device,'modelKey'>)=>d.modelKey==='orv3-power-shelf'||d.modelKey==='gb300-power-shelf';
type AlarmIn=Omit<Alarm,'source'>;

/** Rack PDU meter: per-phase and per-bank currents against the breakers, and the alarms they raise. */
export function pduMeter(b:Board,d:Device){
 const feed:'A'|'B'=pduFeed(d);
 const metered=d.modelKey!=='pdu-1u-nema',pm=PDU_MODELS[d.modelKey!],load=pduLoad(b,d),V=pm.volts,brk=PDU_BREAKER_A[d.modelKey!]??30,total=load.reduce((a,o)=>a+o.watts,0),on=Boolean(d.power);
 // 208 V 3Φ delta: outlet k sits on pair k mod 3 (L1-L2, L2-L3, L3-L1); a line carries ≈ √3/2 × the sum of its two pair currents
 const pairA=[0,1,2].map(i=>load.filter((_,k)=>k%3===i).reduce((a,o)=>a+o.watts,0)/V),phaseA=[0,1,2].map(i=>r1((pairA[i]+pairA[(i+2)%3])*Math.sqrt(3)/2));
 const avg=phaseA.reduce((a,x)=>a+x,0)/3,imb=avg>0?r0(Math.max(...phaseA.map(x=>Math.abs(x-avg)))/avg*100):0;
 // branch-circuit banks: 6 × 20 A breakers, outlets interleaved (AP8868: 6 groups of 6 C13 + 1 C19)
 const banks=metered?6:1,bankOf=(k:number)=>k%banks,bankA=Array.from({length:banks},(_,i)=>r1(load.filter((_,k)=>bankOf(k)===i).reduce((a,o)=>a+o.watts,0)/V)),bankBrk=metered?20:brk;
 const warn=sp<number>(d,'warnPct',PDU_SP_DEF.warnPct),crit=sp<number>(d,'critPct',PDU_SP_DEF.critPct),ithr=sp<number>(d,'imbalancePct',PDU_SP_DEF.imbalancePct),L=['L1','L2','L3'];
 const alarms:AlarmIn[]=[],alarm=(id:string,severity:Alarm['severity'],message:string,action:string)=>alarms.push({id,severity,message,action});
 if(!on)alarm('feed-lost','critical',`${d.name}: input lost — devices corded only to it are off.`,'Check the upstream breaker / RPP circuit.');
 for(let i=0;i<3;i++){const pct=r0(phaseA[i]/brk*100);if(pct>=100)alarm(`trip-${i}`,'critical',`${d.name} ${L[i]} at ${phaseA[i]} A ≥ ${brk} A: the breaker trips.`,'Move load off this phase.');else if(metered&&pct>=crit)alarm(`over-${i}`,'critical',`${d.name} ${L[i]} overload: ${pct} % of ${brk} A.`,'Move load to another PDU or phase.');else if(metered&&pct>=warn)alarm(`near-${i}`,'warn',`${d.name} ${L[i]} near overload: ${pct} % of ${brk} A.`,'Rebalance outlets across phases.');}
 for(let i=0;i<banks;i++){const p=bankA[i]/bankBrk*100;if(p>=100)alarm(`bank-${i}`,'critical',`${d.name} bank ${i+1}: ${bankA[i]} A on a ${bankBrk} A breaker — it trips.`,'Spread cords across banks.');else if(metered&&p>=crit)alarm(`bankc-${i}`,'warn',`${d.name} bank ${i+1} at ${r0(p)} % of ${bankBrk} A.`,'Spread cords across banks.');}
 if(metered&&imb>ithr&&avg>1)alarm('imb','warn',`${d.name} phase imbalance ${imb} % (> ${ithr} %).`,'Move cords so each phase pair carries a similar load.');
 return {metered,pm,load,feed,V,brk,total,on,phaseA,avg,imb,banks,bankOf,bankA,bankBrk,warn,crit,ithr,alarms};
}

/** Power shelf meter: its share of the busbar load, module capacity, N+1 state and the alarms they raise. */
export function shelfMeter(b:Board,d:Device){
 const shelves=b.devices.filter(x=>x.rack===d.rack&&isPowerShelf(x)&&x.power&&deviceOnline(x)),busDevs=b.devices.filter(x=>x.rack===d.rack&&powerProfile(x).feed==='busbar');
 const busW=busDevs.reduce((a,x)=>a+devicePower(x).actualW,0);
 const hpr=d.modelKey==='gb300-power-shelf',modW=(hpr?HPR_SHELF_W:ORV3_SHELF_W)/6,n=sp<number>(d,'psuMask',SHELF_SP_DEF.psuMask),n1=sp<boolean>(d,'n1',SHELF_SP_DEF.n1),V=sp<number>(d,'voutV',SHELF_SP_DEF.voutV),on=Boolean(d.power&&deviceOnline(d));
 const out=on&&shelves.length?busW/shelves.length:0,cap=n*modW,usable=n1?(n-1)*modW:cap,eff=rectifierEfficiency(out/Math.max(1,cap)),inp=out/eff,per=n?out/n:0,temp=r0(32+18*(per/modW));
 const alarms:AlarmIn[]=[],alarm=(id:string,severity:Alarm['severity'],message:string,action:string)=>alarms.push({id,severity,message,action});
 if(!on)alarm('off','critical',`${d.name} off: the busbar loses ${r1(modW*6/1000)} kW of capacity.`,'Restore its AC input.');
 if(on&&out>cap)alarm('over','critical',`${d.name} overloaded: ${r1(out/1000)} kW on ${n} modules (${r1(cap/1000)} kW).`,'Enable modules or add a shelf.');
 else if(on&&n1&&out>usable)alarm('n1','warn',`${d.name} below N+1: ${r1(out/1000)} kW needs all ${n} modules (N+1 limit ${r1(usable/1000)} kW).`,'Enable another PSU module or move load.');
 if(n<6)alarm('psu','warn',`${d.name}: ${6-n} PSU module(s) disabled.`,'Re-enable or replace them.');
 if(on&&temp>sp<number>(d,'otC',SHELF_SP_DEF.otC))alarm('ot','warn',`${d.name}: PSU modules at ${temp} °C.`,'Check the rack inlet temperature and shelf fans.');
 return {shelves,busDevs,busW,hpr,modW,n,n1,V,on,out,cap,usable,eff,inp,per,temp,alarms};
}
