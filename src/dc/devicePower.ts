/* Board-level non-network power gear as facility units: rack PDUs (metered / basic), ORv3 and GB300 HPR power shelves,
   BBU shelves — same Setpoints · Monitoring · Supply · Alarms model as the hall units (units.ts). No CLI, no network
   config: the PDU NMC / shelf-manager port stays a read-only monitoring path. Settings live on the device
   (`Device.facility`, a flat map) and are validated against the definitions below. Pure. */
import {at,ports,type Board,type Device} from '../board.ts';
import {PDU_MODELS,isPdu,pduFeed,pduLoad} from '../service.ts';
import {HPR_SHELF_W,ORV3_SHELF_W,devicePower,powerProfile,rackPower,rectifierEfficiency} from '../power.ts';
import {deviceOnline} from '../hardware.ts';
import {allSlots,labelOf,readDc} from './model.ts';
import type {Alarm} from './dcim.ts';
import type {SetpointDef} from './setpoints.ts';
import type {FacilityUnit,Reading,SupplyRow} from './units.ts';

export type DeviceUnitKind='rack-pdu'|'basic-pdu'|'power-shelf'|'bbu';
const PDU_BREAKER_A:Record<string,number>={'pdu-0u-ap8868':35,'pdu-1u-c13c19':48,'pdu-1u-nema':30};
const PDU_PLUG:Record<string,string>={'pdu-0u-ap8868':'CS8365 (50 A California-style) cord, 208 V 3Φ','pdu-1u-c13c19':'IEC 60309 3P+E 60 A, 208 V 3Φ','pdu-1u-nema':'NEMA L21-30P, 208/120 V 3Φ'};
export const DEVICE_SETPOINTS:Record<DeviceUnitKind,SetpointDef[]>={
 'rack-pdu':[
  {key:'display',label:'Display orientation',kind:'select',options:[{value:'up',label:'Normal'},{value:'flip',label:'Flipped (mounted upside down)'}],def:'up',effect:'Rotates the LED meter for a strip mounted upside down.'},
  {key:'bankLabels',label:'Outlet group labels',kind:'select',options:[{value:'by-device',label:'By connected device'},{value:'by-bank',label:'Bank 1 / Bank 2 / …'}],def:'by-device',effect:'How outlet groups are named in Supply and alarms.'},
  {key:'warnPct',label:'Alarm: phase / bank current warning',kind:'number',unit:'% of breaker',min:50,max:95,step:5,def:80,effect:'Near-overload alarm per phase and bank (80 % continuous rule).',alarm:true},
  {key:'critPct',label:'Alarm: phase / bank current critical',kind:'number',unit:'% of breaker',min:60,max:100,step:5,def:90,effect:'Overload alarm before the breaker trips.',alarm:true},
  {key:'imbalancePct',label:'Alarm: phase imbalance',kind:'number',unit:'%',min:5,max:50,step:5,def:20,effect:'Alarm when one phase is this far from the average.',alarm:true}],
 'basic-pdu':[],
 'power-shelf':[
  {key:'voutV',label:'Output voltage setpoint',kind:'number',unit:'V DC',min:48,max:54,step:.5,def:51,effect:'Busbar current I = P / V: a lower setpoint raises busbar and module current.',limit:'ORv3: 48–54 V, nominal 51 V (OCP Open Rack V3).'},
  {key:'n1',label:'N+1 redundancy mode',kind:'bool',def:true,effect:'On → one PSU module is held in reserve; an alarm fires when the load needs every module.'},
  {key:'psuMask',label:'PSU modules enabled',kind:'number',unit:'of 6',min:1,max:6,step:1,def:6,effect:'Disabled modules reduce shelf capacity (5.5 kW each on the 33 kW HPR shelf, 3 kW on the 18 kW ORv3 shelf).'},
  {key:'otC',label:'Alarm: module over-temperature',kind:'number',unit:'°C',min:50,max:90,step:5,def:75,effect:'Alarm when a PSU module runs hotter than this.',alarm:true}],
 'bbu':[
  {key:'chargeA',label:'Charge current limit',kind:'number',unit:'A per module',min:5,max:30,step:1,def:15,effect:'Higher → faster recharge after an outage, more heat and busbar load while charging.'},
  {key:'cutoffV',label:'Discharge cut-off voltage',kind:'number',unit:'V DC',min:40,max:46,step:.5,def:42,effect:'Lower → slightly longer hold-up, more stress on the cells.'},
  {key:'test',label:'Test-discharge schedule',kind:'select',options:[{value:'monthly',label:'Monthly'},{value:'quarterly',label:'Quarterly'},{value:'off',label:'Off'}],def:'quarterly',effect:'A periodic capacity test proves the hold-up time; "off" raises a readiness alarm.'},
  {key:'socLow',label:'Alarm: state of charge low',kind:'number',unit:'%',min:20,max:95,step:5,def:80,effect:'Alarm when the shelf is below this state of charge.',alarm:true}],
};
export const deviceUnitKind=(d:Pick<Device,'modelKey'|'kind'>):DeviceUnitKind|undefined=>d.modelKey==='orv3-power-shelf'||d.modelKey==='gb300-power-shelf'?'power-shelf':d.modelKey==='orv3-bbu-shelf'?'bbu':d.modelKey==='pdu-1u-nema'?'basic-pdu':isPdu(d)?'rack-pdu':undefined;
/** Board devices that get the facility panel instead of Config / CLI. The console server (network-managed OOB) keeps its own. */
export const hasFacilityPanel=(d:Pick<Device,'modelKey'|'kind'>)=>Boolean(deviceUnitKind(d));
type Fac={facility?:Record<string,number|boolean|string>};
export function devSp<T extends number|boolean|string>(d:Device,key:string):T{const k=deviceUnitKind(d)??'rack-pdu';const v=(d as Device&Fac).facility?.[key];return (v!==undefined?v:DEVICE_SETPOINTS[k].find(x=>x.key===key)?.def) as T;}
export function setDeviceSetpoint(b:Board,id:string,key:string,v:unknown):Board{
 const d=at(b,id),k=d&&deviceUnitKind(d),def=k?DEVICE_SETPOINTS[k].find(x=>x.key===key):undefined;if(!d||!def)return b;
 let val:number|boolean|string|undefined;if(def.kind==='bool')val=typeof v==='boolean'?v:undefined;else if(def.kind==='select')val=def.options!.some(o=>o.value===String(v))?String(v):undefined;else{const n=Number(v);if(Number.isFinite(n)){const st=def.step??1;val=Math.min(def.max!,Math.max(def.min!,Math.round(n/st)*st));}}
 if(val===undefined)return b;return {...b,devices:b.devices.map(x=>x.id===id?{...x,facility:{...((x as Device&Fac).facility??{}),[key]:val}} as Device:x)};
}
export function resetDeviceSetpoints(b:Board,id:string):Board{return {...b,devices:b.devices.map(x=>{if(x.id!==id)return x;const {facility:_f,...rest}=x as Device&Fac;return rest as Device;})};}
const r0=(x:number)=>Math.round(x),r1=(x:number)=>Math.round(x*10)/10;
/** The DC floor circuit feeding this rack (RPP / floor PDU), when the rack sits on a DC floor plan. */
function upstream(b:Board,d:Device,feed:'A'|'B'):string|undefined{
 for(const s of b.sites??[]){const m=readDc(s);if(!m)continue;const p=allSlots(m).find(x=>x.slot.rackId===d.rack);if(p){const id=feed==='A'?p.slot.powerFeedA:p.slot.powerFeedB;return id?labelOf(m,id):undefined;}}
 return undefined;
}
const state=(on:boolean,al:Alarm[]):FacilityUnit['state']=>!on?'off':al.some(a=>a.severity==='critical')?'alarm':al.some(a=>a.severity==='warn')?'warning':'normal';
/** Facility view of a board-level power device (undefined for everything else). */
export function deviceFacility(b:Board,d:Device):FacilityUnit|undefined{
 const kind=deviceUnitKind(d);if(!kind)return;const defs=DEVICE_SETPOINTS[kind].map(x=>({...x,value:devSp(d,x.key)}));
 const al:Alarm[]=[],alarm=(id:string,severity:Alarm['severity'],message:string,action:string)=>al.push({id,severity,source:d.name,message,action});
 const mgmtIp=(d.net as {host?:{ip?:string}}|undefined)?.host?.ip;
 if(kind==='rack-pdu'||kind==='basic-pdu'){
  const metered=kind==='rack-pdu',pm=PDU_MODELS[d.modelKey!],load=pduLoad(b,d),feed=pduFeed(d),V=pm.volts,brk=PDU_BREAKER_A[d.modelKey!]??30,total=load.reduce((a,o)=>a+o.watts,0),on=Boolean(d.power);
  // 208 V 3Φ delta: outlet k sits on pair k mod 3 (L1-L2, L2-L3, L3-L1); a line carries ≈ √3/2 × the sum of its two pair currents
  const pairA=[0,1,2].map(i=>load.filter((_,k)=>k%3===i).reduce((a,o)=>a+o.watts,0)/V),phaseA=[0,1,2].map(i=>r1((pairA[i]+pairA[(i+2)%3])*Math.sqrt(3)/2));
  const avg=phaseA.reduce((a,x)=>a+x,0)/3,imb=avg>0?r0(Math.max(...phaseA.map(x=>Math.abs(x-avg)))/avg*100):0,pf=.97,kw=r1(total/1000);
  // branch-circuit banks: 6 × 20 A breakers, outlets interleaved (AP8868: 6 groups of 6 C13 + 1 C19)
  const banks=metered?6:1,bankOf=(k:number)=>k%banks,bankA=Array.from({length:banks},(_,i)=>r1(load.filter((_,k)=>bankOf(k)===i).reduce((a,o)=>a+o.watts,0)/V)),bankBrk=metered?20:brk;
  const warn=devSp<number>(d,'warnPct'),crit=devSp<number>(d,'critPct'),ithr=devSp<number>(d,'imbalancePct'),L=['L1','L2','L3'];
  if(!on)alarm('feed-lost','critical',`${d.name}: input lost — devices corded only to it are off.`,'Check the upstream breaker / RPP circuit.');
  for(let i=0;i<3;i++){const pct=r0(phaseA[i]/brk*100);if(pct>=100)alarm(`trip-${i}`,'critical',`${d.name} ${L[i]} at ${phaseA[i]} A ≥ ${brk} A: the breaker trips.`,'Move load off this phase.');else if(metered&&pct>=crit)alarm(`over-${i}`,'critical',`${d.name} ${L[i]} overload: ${pct} % of ${brk} A.`,'Move load to another PDU or phase.');else if(metered&&pct>=warn)alarm(`near-${i}`,'warn',`${d.name} ${L[i]} near overload: ${pct} % of ${brk} A.`,'Rebalance outlets across phases.');}
  for(let i=0;i<banks;i++){const p=bankA[i]/bankBrk*100;if(p>=100)alarm(`bank-${i}`,'critical',`${d.name} bank ${i+1}: ${bankA[i]} A on a ${bankBrk} A breaker — it trips.`,'Spread cords across banks.');else if(metered&&p>=crit)alarm(`bankc-${i}`,'warn',`${d.name} bank ${i+1} at ${r0(p)} % of ${bankBrk} A.`,'Spread cords across banks.');}
  if(metered&&imb>ithr&&avg>1)alarm('imb','warn',`${d.name} phase imbalance ${imb} % (> ${ithr} %).`,'Move cords so each phase pair carries a similar load.');
  const tone=(pct:number):Reading['tone']=>pct>=crit?'bad':pct>=warn?'warn':'ok';
  const readings:Reading[]=metered?[
   {key:'state',label:'State',value:on?'Energised':'Input lost',tone:on?'ok':'bad'},{key:'v',label:'Input voltage',value:on?V:0,unit:'V 3Φ'},
   ...[0,1,2].map(i=>({key:`a${i}`,label:`Current ${L[i]}`,value:phaseA[i],unit:`A of ${brk}`,n:phaseA[i],tone:tone(phaseA[i]/brk*100)})),
   {key:'kw',label:'Power',value:kw,unit:'kW',n:kw},{key:'kva',label:'Apparent power',value:r1(kw/pf),unit:'kVA'},{key:'pf',label:'Power factor',value:pf},
   ...bankA.map((a,i)=>({key:`b${i}`,label:`Bank ${i+1} (${load.filter((_,k)=>bankOf(k)===i).length} outlets)`,value:a,unit:`A of ${bankBrk}`,tone:tone(a/bankBrk*100)})),
   {key:'kwh',label:'Energy (24 h at this load)',value:r1(kw*24),unit:'kWh'},{key:'bal',label:'Phase balance',value:imb,unit:'% from average',tone:imb>ithr?'warn':'ok'},
   {key:'probe',label:'Temperature / humidity probe',value:'Not fitted (optional)'},{key:'pct',label:'Load',value:r0(total/pm.inputW*100),unit:'% of rating',n:r0(total/pm.inputW*100)}]
   :[{key:'state',label:'State',value:on?'Energised':'Input lost',tone:on?'ok':'bad'},{key:'est',label:'Load (estimated from connected cords)',value:kw,unit:'kW · no meter'}];
  const byBank=devSp<string>(d,'bankLabels')==='by-bank';
  const supply:SupplyRow[]=load.map((o,k)=>({o,k})).filter(x=>x.o.device).map(({o,k})=>({name:byBank?`Bank ${bankOf(k)+1} · ${o.outlet} (${o.device})`:`${o.device} ← ${o.outlet} (${o.conn})`,kW:r1(o.watts/1000),capacityKW:r1(o.maxW/1000),headroomKW:r1((o.maxW-o.watts)/1000),pct:r0(o.watts/o.maxW*100)}));
  supply.unshift({name:`Input: feed ${feed} from ${upstream(b,d,feed)??'the rack feed circuit'} · ${PDU_PLUG[d.modelKey!]??'input cord'} · ${r1(pm.inputW/1000)} kW rated`,kW:kw,capacityKW:r1(pm.inputW/1000),headroomKW:r1((pm.inputW-total)/1000),pct:r0(total/pm.inputW*100)});
  return {id:d.id,kind:'pdu',name:d.name,model:pm.note.split(':')[0].split(',')[0],state:state(on,al),setpoints:defs,readings,supply,alarms:al,
   mgmt:metered?`Network management card: monitoring only — SNMP v3 / HTTPS read${mgmtIp?` at ${mgmtIp}`:''}. Metered PDU: outlets are always on (outlet switching needs a switched PDU).`:'Basic PDU: no meter and no management port — the load shown is estimated from the connected cords.',
   front:{screen:metered?[`${devSp(d,'display')==='flip'?'↻ ':''}${phaseA.map(a=>a.toFixed(1)).join(' / ')} A`,`${kw} kW · FEED ${feed}`]:['NO METER'],leds:[{label:'Input',on,color:'green'},{label:'Overload',on:al.some(a=>a.severity==='critical'),color:'red'}]}};
 }
 const rp=d.rack?rackPower(b,d.rack):undefined,shelves=b.devices.filter(x=>x.rack===d.rack&&deviceUnitKind(x)==='power-shelf'&&x.power&&deviceOnline(x)),busDevs=b.devices.filter(x=>x.rack===d.rack&&powerProfile(x).feed==='busbar');
 const busW=busDevs.reduce((a,x)=>a+devicePower(x).actualW,0);
 if(kind==='power-shelf'){
  const hpr=d.modelKey==='gb300-power-shelf',modW=(hpr?HPR_SHELF_W:ORV3_SHELF_W)/6,n=devSp<number>(d,'psuMask'),n1=devSp<boolean>(d,'n1'),V=devSp<number>(d,'voutV'),on=Boolean(d.power&&deviceOnline(d));
  const out=on&&shelves.length?busW/shelves.length:0,cap=n*modW,usable=n1?(n-1)*modW:cap,eff=rectifierEfficiency(out/Math.max(1,cap)),inp=out/eff,per=n?out/n:0,temp=r0(32+18*(per/modW));
  if(!on)alarm('off','critical',`${d.name} off: the busbar loses ${r1(modW*6/1000)} kW of capacity.`,'Restore its AC input.');
  if(on&&out>cap)alarm('over','critical',`${d.name} overloaded: ${r1(out/1000)} kW on ${n} modules (${r1(cap/1000)} kW).`,'Enable modules or add a shelf.');
  else if(on&&n1&&out>usable)alarm('n1','warn',`${d.name} below N+1: ${r1(out/1000)} kW needs all ${n} modules (N+1 limit ${r1(usable/1000)} kW).`,'Enable another PSU module or move load.');
  if(n<6)alarm('psu','warn',`${d.name}: ${6-n} PSU module(s) disabled.`,'Re-enable or replace them.');
  if(on&&temp>devSp<number>(d,'otC'))alarm('ot','warn',`${d.name}: PSU modules at ${temp} °C.`,'Check the rack inlet temperature and shelf fans.');
  const iin=(p:number)=>r1(p/eff/(415*Math.sqrt(3)));
  const readings:Reading[]=[{key:'state',label:'State',value:on?`On · sharing with ${Math.max(0,shelves.length-1)} other shelf(s)`:'Off',tone:on?'ok':'bad'},{key:'kw',label:'Shelf output',value:r1(out/1000),unit:'kW',n:r1(out/1000)},
   {key:'in',label:'AC input',value:r1(inp/1000),unit:'kW · 415 V 3Φ'},{key:'eff',label:'Efficiency',value:r1(eff*100),unit:'%'},{key:'bus',label:'Busbar voltage',value:on?V:0,unit:'V DC'},{key:'vin',label:'PSU input / output',value:on?`415 V 3Φ AC → ${V} V DC`:'—'},{key:'busA',label:'Output current',value:on?r0(out/V):0,unit:'A',n:on?r0(out/V):0},
   {key:'load',label:'Load',value:r0(out/Math.max(1,cap)*100),unit:`% of ${n} modules`,n:r0(out/Math.max(1,cap)*100)},
   ...Array.from({length:6},(_,i)=>{const en=i<n&&on;return {key:`psu${i}`,label:`PSU ${i+1}`,value:en?`${r1(per/1000)} kW · in ${iin(per)} A · out ${r0(per/V)} A · ${temp} °C · fan ${r0(35+50*per/modW)} %`:'disabled',tone:(en?'ok':'warn') as Reading['tone']};})];
  return {id:d.id,kind:'busway',name:d.name,model:hpr?'ORv3 HPR power shelf 33 kW (6 × 5.5 kW PSU) · GB300 NVL72':'ORv3 power shelf 18 kW (6 × 3 kW PSU)',state:state(on,al),setpoints:defs,readings,
   supply:[{name:'AC input · 415 V 3Φ from the rack feed',kW:r1(inp/1000)},...busDevs.map(x=>({name:`Busbar → ${x.name}`,kW:r1(devicePower(x).actualW/1000/Math.max(1,shelves.length))}))],alarms:al,
   mgmt:'Power-management controller (RJ-45, Modbus / RS-485 or 1 GbE): monitoring only.',
   front:{screen:[`${V}V  ${r0(out/Math.max(1,V))}A`,`${r1(out/1000)} kW  ${n}/6 PSU`],leds:[{label:'AC',on,color:'green'},{label:'DC',on,color:'green'},{label:'Alarm',on:al.some(a=>a.severity!=='info'),color:'red'}]}};
 }
 // BBU shelf
 const on=Boolean(d.power&&deviceOnline(d)),soc=on?(devSp<string>(d,'test')==='off'?92:100):0,soh=98,temp=27,cut=devSp<number>(d,'cutoffV'),hold=r0((rp?.holdupS??0)*(1+(42-cut)*.02));
 if(!on)alarm('off','critical',`${d.name} off: no ride-through on an AC interruption.`,'Restore the shelf.');
 if(on&&soc<devSp<number>(d,'socLow'))alarm('soc','warn',`${d.name}: state of charge ${soc} %.`,'Let it recharge; check the charger.');
 if(devSp<string>(d,'test')==='off')alarm('test','warn',`${d.name}: test discharge is off — the hold-up time is unproven.`,'Schedule a quarterly capacity test.');
 if(on&&busW>0&&hold<10)alarm('hold','warn',`${d.name}: hold-up ${hold} s at ${r1(busW/1000)} kW — shorter than a generator start (≈ 10 s).`,'Add BBU shelves.');
 const readings:Reading[]=[{key:'state',label:'State',value:on?'Charged, standing by':'Off',tone:on?'ok':'bad'},{key:'soc',label:'State of charge',value:soc,unit:'%',n:soc},{key:'soh',label:'Module health (SoH)',value:soh,unit:'% (6 modules)'},
  {key:'t',label:'Temperature',value:temp,unit:'°C'},{key:'hold',label:'Hold-up at the present rack load',value:hold,unit:`s at ${r1(busW/1000)} kW`,n:hold,tone:hold<10?'warn':'ok'},{key:'chg',label:'Charge current limit',value:devSp<number>(d,'chargeA'),unit:'A per module'}];
 return {id:d.id,kind:'busway',name:d.name,model:'ORv3 BBU shelf (Li-ion battery backup units)',state:state(on,al),setpoints:defs,readings,
  supply:[{name:`Busbar (48 V) — no AC input · carries the rack for ${hold} s`,kW:r1(busW/1000)}],alarms:al,mgmt:'BBU shelf controller (Modbus / RS-485 to the power-management controller): monitoring only.',
  front:{screen:[`SOC ${soc}%  SOH ${soh}%`,`HOLD-UP ${hold} s`],leds:[{label:'Charging',on:on&&soc<100,color:'amber'},{label:'Backup ready',on,color:'green'},{label:'Fault',on:!on,color:'red'}]}};
}
/** Read-only fibre map for passive cassettes / MPO panels: front LC position → rear MPO trunk and fibre. */
export function fibreMap(d:Device):{front:string;rear:string}[]{
 if(d.kind!=='patch')return [];return ports(d).filter(p=>/^Fo\d+$/.test(p)).map((p,i)=>({front:p,rear:`MPO-${Math.floor(i/12)+1} · fibre ${(i%12)+1}`}));
}
