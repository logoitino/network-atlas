/* Facility devices as operators see them: every non-network unit (UPS, generators, chillers, switchgear, CRAH, CDU,
   floor PDU / RPP, busway) with live readouts, what it feeds, its alarms and its adjustable setpoints. No CLI and no
   configuration — only setpoints, monitoring and supply. Pure (built from the DC model + DCIM telemetry). */
import type {Board} from '../board.ts';
import {CDUS,CHILLERS,COOLING_UNITS,DISTRIBUTION,GENERATORS,SWITCHGEAR,UPS_UNITS} from './catalog.ts';
import {allSlots,calc,dcSite,labelOf,readDc,upsUnitKW,type DcModel} from './model.ts';
import {relHumidity,DEW_POINT_C,type Alarm,type Telemetry} from './dcim.ts';
import {SETPOINTS,sp,type SetpointDef,type UnitKind} from './setpoints.ts';

export type Reading={key:string;label:string;value:number|string;unit?:string;tone?:'ok'|'warn'|'bad';/** Numeric value kept for trends. */n?:number};
export type SupplyRow={name:string;kW:number;capacityKW?:number;headroomKW?:number;pct?:number};
export type FrontPanel={screen:string[];leds:{label:string;on:boolean;color:'green'|'amber'|'red'|'blue'}[]};
export type FacilityUnit={id:string;kind:UnitKind;name:string;model:string;hallId?:string;state:'normal'|'warning'|'alarm'|'off'|'standby';
 setpoints:(SetpointDef&{value:number|boolean|string})[];readings:Reading[];supply:SupplyRow[];alarms:Alarm[];front:FrontPanel;
 /** Management already on the unit (e.g. web / SNMP / Modbus card), shown under Monitoring. */mgmt:string};
const r0=(x:number)=>Math.round(x),r1=(x:number)=>Math.round(x*10)/10,r2=(x:number)=>Math.round(x*100)/100;
const amps3=(kW:number,v:number,pf=.95)=>r0(kW*1000/(Math.sqrt(3)*v*pf));
const defs=(m:DcModel,id:string,kind:UnitKind)=>SETPOINTS[kind].map(d=>({...d,value:sp(m,id,kind,d.key)}));
const st=(al:Alarm[],base:FacilityUnit['state']='normal'):FacilityUnit['state']=>al.some(a=>a.severity==='critical')?'alarm':al.some(a=>a.severity==='warn')?'warning':base;

/** Every facility unit of the site with readings from `tel` (a DCIM sample). */
export function facilityUnits(board:Board,siteId:string,tel:Telemetry):FacilityUnit[]{
 const m=readDc(dcSite(board,siteId));if(!m)return [];const c=calc(board,siteId),f=tel.facility,out:FacilityUnit[]=[],L=(id:string)=>labelOf(m,id);
 const alarmsFor=(...keys:(string|RegExp)[])=>tel.alarms.filter(a=>keys.some(k=>typeof k==='string'?a.source===k||a.id.includes(k):k.test(a.id)||k.test(a.source)));
 // ── UPS (one entry per installed module/frame)
 const ups=UPS_UNITS.find(u=>u.key===m.electrical.ups.model)??UPS_UNITS[0],n=m.electrical.ups.count,unitKW=upsUnitKW(m.electrical),V=Number(sp(m,'ups','ups','outputV'));
 const perUnit=n?f.itKW/n:0,upsAl=alarmsFor('UPS','ups-','f-utility','blackout');
 for(let i=0;i<n;i++){const id=i===0?'ups':`ups-${i+1}`,kW=r1(perUnit),pf=.97,kva=r1(kW/pf),mode=f.ups.blackout?'Off (batteries exhausted)':f.ups.onBattery?'On battery':f.ups.eco?'ECO (static bypass)':'Online (double conversion)';
  out.push({id,kind:'ups',name:`UPS-${i+1}${m.electrical.topology==='2N'||m.electrical.topology==='2N+1'?` (side ${i<n/2?'A':'B'})`:''}`,model:`${ups.vendor} ${ups.model}`,state:f.ups.blackout?'off':st(upsAl),
   setpoints:defs(m,'ups','ups'),mgmt:'Network management card: web UI, SNMP v3 and Modbus TCP (read here).',
   readings:[{key:'mode',label:'Mode',value:mode,tone:f.ups.onBattery||f.ups.blackout?'bad':f.ups.eco?'warn':'ok'},{key:'kW',label:'Output power',value:kW,unit:'kW',n:kW},{key:'kVA',label:'Apparent power',value:kva,unit:'kVA',n:kva},
    {key:'pf',label:'Power factor',value:pf},{key:'v',label:'Output voltage',value:V,unit:'V 3Φ'},
    ...(['L1','L2','L3'] as const).map((p,k)=>({key:`a${p}`,label:`Current ${p}`,value:r0(amps3(kW,V,pf)*(1+(k-1)*.02)),unit:'A',n:r0(amps3(kW,V,pf)*(1+(k-1)*.02))})),
    {key:'load',label:'Load',value:f.ups.loadPct,unit:'% of rating',n:f.ups.loadPct,tone:f.ups.loadPct>80?'bad':f.ups.loadPct>50&&m.electrical.topology.startsWith('2N')?'warn':'ok'},
    {key:'eff',label:'Efficiency',value:r1(f.ups.efficiency*100),unit:'%',n:r1(f.ups.efficiency*100)},{key:'batt',label:'Battery health',value:f.ups.healthPct,unit:'%',n:f.ups.healthPct,tone:f.ups.healthPct<70?'warn':'ok'},
    {key:'xfer',label:'Bypass transfer time',value:sp(m,'ups','ups','eco')?({high:2,normal:4,low:10} as Record<string,number>)[String(sp(m,'ups','ups','transferSens'))]:0,unit:sp(m,'ups','ups','eco')?'ms (ECO)':'ms (online: no transfer)'},{key:'rech',label:'Recharge to 90 % after a full discharge',value:r1(10*.9/Number(sp(m,'ups','ups','chargePct'))),unit:'h'},{key:'test',label:'Battery test',value:String(sp(m,'ups','ups','batteryTest'))},{key:'rt',label:'Runtime at this load',value:f.ups.runtimeMin>=999?'> 999':f.ups.runtimeMin,unit:'min',n:Math.min(999,f.ups.runtimeMin)},{key:'cap',label:'Rating',value:r0(unitKW),unit:'kW'}],
   supply:m.halls.flatMap(h=>h.pdus.filter(p=>n<2||!m.electrical.topology.startsWith('2N')||(i<n/2?p.side==='A':p.side==='B')).map(p=>{const fd=tel.feeds.find(x=>x.id===p.id);return {name:L(p.id),kW:fd?.kW??0,capacityKW:fd?.capacityKW,headroomKW:fd?r1(fd.capacityKW-fd.kW):undefined,pct:fd?.pct};})),
   alarms:upsAl,front:{screen:[f.ups.blackout?'OUTPUT OFF':f.ups.onBattery?'ON BATTERY':f.ups.eco?'ECO MODE':'ONLINE',`LOAD ${f.ups.loadPct}%  ${kW} kW`,`BATT ${f.ups.healthPct}%  ${f.ups.runtimeMin>=999?'>999':f.ups.runtimeMin} min`],
    leds:[{label:'Load on inverter',on:!f.ups.eco&&!f.ups.blackout,color:'green'},{label:'Bypass',on:Boolean(f.ups.eco),color:'amber'},{label:'Battery',on:f.ups.onBattery,color:'amber'},{label:'Fault',on:upsAl.some(a=>a.severity==='critical'),color:'red'}]}});}
 // ── Generators
 const gen=GENERATORS.find(g=>g.key===m.electrical.generator.model)??GENERATORS[0],gn=m.electrical.generator.count,auto=sp<boolean>(m,'generator','generator','autoStart'),genAl=alarmsFor('Generators','gen-','thr-fuel');
 for(let i=0;i<gn;i++){const kW=f.generator.running?r1(f.generator.loadKW/gn):0;
  out.push({id:i===0?'generator':`generator-${i+1}`,kind:'generator',name:`Generator G${i+1}`,model:`${gen.vendor} ${gen.model}`,state:f.generator.running?st(genAl,'normal'):st(genAl,'standby'),setpoints:i===0?defs(m,'generator','generator'):[],
   mgmt:'Deep Sea / EMCP controller: Modbus to the BMS (read here).',
   readings:[{key:'state',label:'State',value:f.generator.running?'Running, on load':auto?'Standby (Auto)':'Standby (Manual)',tone:f.generator.running?'warn':auto?'ok':'bad'},{key:'kW',label:'Output',value:kW,unit:'kW',n:kW},
    {key:'load',label:'Load',value:f.generator.running?f.generator.loadPct:0,unit:'%',n:f.generator.running?f.generator.loadPct:0},{key:'v',label:'Voltage',value:f.generator.running?480:0,unit:'V 3Φ'},{key:'hz',label:'Frequency',value:f.generator.running?60:0,unit:'Hz'},
    {key:'fuel',label:'Fuel at this load',value:f.generator.fuelHours,unit:'h',n:f.generator.fuelHours},{key:'tank',label:'Tank',value:gen.tankL,unit:'L'},{key:'batt',label:'Start battery',value:sp(m,'generator','generator','exercise')==='off'?23.1:25.6,unit:'V DC'},
    {key:'jw',label:'Jacket water heater',value:f.generator.running?'Off (engine hot)':'On (≈ 40 °C)'},{key:'ex',label:'Exercise',value:String(sp(m,'generator','generator','exercise'))}],
   supply:[{name:'Main switchgear (emergency side)',kW:kW,capacityKW:gen.kW,headroomKW:r1(gen.kW-kW),pct:r0(kW/gen.kW*100)}],alarms:genAl,
   front:{screen:[f.generator.running?'RUNNING':auto?'AUTO':'MANUAL',`${kW} kW  ${f.generator.running?'480V 60Hz':'--'}`,`FUEL ${f.generator.fuelHours} h`],leds:[{label:'Auto',on:auto,color:'green'},{label:'Running',on:f.generator.running,color:'green'},{label:'Common alarm',on:genAl.length>0,color:'red'}]}});}
 // ── Chiller plant
 const ch=CHILLERS.find(x=>x.key===m.mechanical.chiller.model)??CHILLERS[0],cn=m.mechanical.chiller.count,cf=f.chiller,chAl=alarmsFor('Chillers','fws-high','thr-cop','chws-');
 for(let i=0;i<cn;i++){const kW=cf?r1(cf.kW/cn):0,load=cf?r1(cf.loadKW/cn):0;
  out.push({id:i===0?'chiller':`chiller-${i+1}`,kind:'chiller',name:`Chiller CH-${i+1}`,model:ch.label,state:st(chAl),setpoints:i===0?defs(m,'chiller','chiller'):[],mgmt:'Chiller controller: BACnet/IP to the BMS (read here).',
   readings:[{key:'lwt',label:'Leaving water (CHWS)',value:cf?.leavingC??7,unit:'°C',n:cf?.leavingC},{key:'ewt',label:'Entering water (CHWR)',value:cf?.enteringC??12,unit:'°C',n:cf?.enteringC},
    {key:'load',label:'Cooling load',value:load,unit:'kW',n:load},{key:'tons',label:'Cooling load',value:r1(load/3.517),unit:'tons'},{key:'kW',label:'Electrical input',value:kW,unit:'kW',n:kW},
    {key:'cop',label:'COP',value:cf?.cop??ch.cop,n:cf?.cop},{key:'eco',label:'Economiser',value:f.economiserPct,unit:'% free cooling',n:f.economiserPct},{key:'oat',label:'Outdoor air',value:f.outdoorC,unit:'°C',n:f.outdoorC}],
   supply:m.halls.map(h=>({name:`${h.name} CRAH coils`,kW:r1((tel.halls.find(x=>x.id===h.id)?.coolingKW??0)/cn)})),alarms:chAl,
   front:{screen:[`CHWS ${cf?.leavingC??7}°C  CHWR ${cf?.enteringC??12}°C`,`LOAD ${load} kW  COP ${cf?.cop??ch.cop}`],leds:[{label:'Run',on:load>0,color:'green'},{label:'Alarm',on:chAl.length>0,color:'red'}]}});}
 // ── Switchgear
 const sw=SWITCHGEAR.find(x=>x.key===m.electrical.switchgear)??SWITCHGEAR[0],swA=amps3(f.facilityKW,sw.volts,.95),swAl=alarmsFor('Utility','f-utility');
 out.push({id:'switchgear',kind:'switchgear',name:'Main switchgear',model:sw.label,state:f.utility?st(swAl):'alarm',setpoints:defs(m,'switchgear','switchgear'),mgmt:'Power meters on each breaker: Modbus to the EPMS (read here).',
  readings:[{key:'src',label:'Source',value:f.utility?'Utility':f.generator.running?'Generators':'None (UPS on battery)',tone:f.utility?'ok':'bad'},{key:'kW',label:'Total load',value:f.facilityKW,unit:'kW',n:f.facilityKW},{key:'a',label:'Bus current',value:swA,unit:'A',n:swA},
   {key:'load',label:'Load',value:r0(swA/sw.amps*100),unit:`% of ${sw.amps} A`,n:r0(swA/sw.amps*100)},{key:'v',label:'Voltage',value:sw.volts,unit:'V 3Φ'},{key:'pue',label:'PUE (live)',value:f.itKW>0?f.pue:'—'}],
  supply:[{name:'UPS input (IT)',kW:r1(f.itKW+f.upsLossKW)},{name:'Mechanical (chillers, CRAH fans, pumps)',kW:f.coolingKW},{name:'Lighting & house',kW:f.lightingKW}],alarms:swAl,
  front:{screen:[`${f.facilityKW} kW  ${swA} A`,f.utility?'UTILITY':'GENERATOR'],leds:[{label:'Utility',on:f.utility,color:'green'},{label:'Generator',on:f.generator.running,color:'amber'}]}});
 // ── Floor units per hall
 const slots=allSlots(m),dew=tel.factors?.condensation?.roomDewC??DEW_POINT_C;
 for(const h of m.halls){
  for(const u of h.crah){const cr=tel.crah.find(x=>x.id===u.id),spec=COOLING_UNITS[u.model],al=alarmsFor(L(u.id),u.id),fan=cr?.fanPct??sp<number>(m,u.id,'crah','fanPct'),fanKW=r1(.015*Math.max(cr?.kW??0,u.kW*.3)*Math.pow(fan/100,3));
   const near=slots.filter(p=>p.hall.id===h.id).map(p=>({p,d:Math.hypot(p.rect.x-u.x,p.rect.y-u.y)})).sort((a,b)=>a.d-b.d).slice(0,6);
   out.push({id:u.id,kind:'crah',name:L(u.id),model:spec?`${spec.vendor} ${spec.model}`:u.model,hallId:h.id,state:cr&&!cr.ok?'alarm':st(al),setpoints:defs(m,u.id,'crah').map(d=>d.key==='supplyC'&&m.setpoints?.[u.id]?.supplyC===undefined?{...d,value:h.supplyC??d.def}:d),
    mgmt:'Unit controller (iCOM / SmartAisle class): BACnet / Modbus to the BMS (read here).',
    readings:[{key:'state',label:'State',value:cr?.ok?'Cooling':'Stopped',tone:cr?.ok?'ok':'bad'},{key:'sup',label:'Supply air',value:cr?.supplyC??0,unit:'°C',n:cr?.supplyC,tone:(cr?.supplyC??0)>27?'bad':'ok'},{key:'ret',label:'Return air',value:cr?.returnC??0,unit:'°C',n:cr?.returnC},
     {key:'rh',label:'Return RH',value:relHumidity(cr?.returnC??24,dew),unit:'%',n:relHumidity(cr?.returnC??24,dew)},{key:'dew',label:'Dew point',value:dew,unit:'°C'},{key:'kW',label:'Cooling',value:cr?.kW??0,unit:'kW',n:cr?.kW},{key:'load',label:'Capacity used',value:cr?.loadPct??0,unit:'%',n:cr?.loadPct},
     {key:'fan',label:'Fan speed',value:fan,unit:'%'},{key:'cfm',label:'Airflow',value:cr?.cfm??0,unit:'CFM',n:cr?.cfm},{key:'dp',label:'Filter ΔP',value:r0(125*Math.pow(fan/100,2)),unit:'Pa'},{key:'fanKW',label:'Fan power',value:fanKW,unit:'kW',n:fanKW}],
    supply:near.map(({p})=>{const rr=tel.racks.find(r=>r.slotId===p.slot.id);return {name:`${p.slot.label} (inlet ${rr?.inletC??'—'} °C)`,kW:rr?.kW??0};}),alarms:al,
    front:{screen:[`SUP ${cr?.supplyC??'--'}°C  RET ${cr?.returnC??'--'}°C`,`FAN ${fan}%  ${cr?.loadPct??0}%`],leds:[{label:'Cooling',on:Boolean(cr?.ok),color:'green'},{label:'Alarm',on:!cr?.ok||al.length>0,color:'red'}]}});}
  for(const cd of h.cdus??[]){const r=tel.cdus.find(x=>x.id===cd.id),spec=CDUS[cd.model],al=alarmsFor(L(cd.id),cd.id),flowPct=sp<number>(m,cd.id,'cdu','flowPct'),served=tel.racks.filter(x=>x.liquid?.cdu===cd.id);
   out.push({id:cd.id,kind:'cdu',name:L(cd.id),model:spec?`${spec.vendor} ${spec.model}`:cd.model,hallId:h.id,state:r&&(r.pumpsOk===0||r.leak)?'alarm':st(al),setpoints:defs(m,cd.id,'cdu'),mgmt:'CDU controller: Redfish / Modbus TCP (read here).',
    readings:[{key:'sup',label:'TCS supply',value:r?.supplyC??0,unit:'°C',n:r?.supplyC},{key:'ret',label:'TCS return',value:r?.returnC??0,unit:'°C',n:r?.returnC},{key:'flow',label:'Flow',value:r?.flowLpm??0,unit:'L/min',n:r?.flowLpm},
     {key:'dp',label:'Pump ΔP',value:r0(120*Math.pow(flowPct/100,2)),unit:'kPa'},{key:'kW',label:'Heat removed',value:r?.loadKW??0,unit:'kW',n:r?.loadKW},{key:'load',label:'Capacity used',value:r?.loadPct??0,unit:'%',n:r?.loadPct},
     {key:'pumps',label:'Pumps running',value:`${r?.pumpsOk??0} / ${r?.pumps??2}`,tone:(r?.pumpsOk??0)<(r?.pumps??2)?'warn':'ok'},{key:'leak',label:'Leak detection',value:r?.leak?'LEAK':'Dry',tone:r?.leak?'bad':'ok'},{key:'dew',label:'Dew point margin',value:r1((r?.supplyC??30)-dew),unit:'K',tone:(r?.supplyC??30)-dew<2?'bad':'ok'}],
    supply:served.map(x=>({name:`${x.label} (GPU ${x.liquid?.gpuC??'—'} °C)`,kW:x.liquid?.liquidKW??0})),alarms:al,
    front:{screen:[`SUP ${r?.supplyC??'--'}°C RET ${r?.returnC??'--'}°C`,`${r?.flowLpm??0} L/min  P ${r?.pumpsOk??0}/${r?.pumps??2}`],leds:[{label:'Pumps',on:(r?.pumpsOk??0)>0,color:'green'},{label:'Leak',on:Boolean(r?.leak),color:'red'}]}});}
  for(const p of h.pdus){const fd=tel.feeds.find(x=>x.id===p.id),dist=DISTRIBUTION.find(x=>x.key===p.model),kind:UnitKind=p.kind==='rpp'?'rpp':'pdu',al=alarmsFor(L(p.id),p.id),v=dist?.volts??208,kW=fd?.kW??0;
   const racks=c?.racks.filter(r=>r.feedA===p.id||r.feedB===p.id)??[];
   out.push({id:p.id,kind,name:L(p.id),model:dist?.label??p.model,hallId:h.id,state:fd?.lost||fd?.tripped?'alarm':st(al),setpoints:defs(m,p.id,kind),mgmt:'Branch-circuit monitoring: per-breaker current via Modbus (read here).',
    readings:[{key:'state',label:'State',value:fd?.tripped?'Main breaker TRIPPED':fd?.lost?'Input lost':'Energised',tone:fd?.tripped||fd?.lost?'bad':'ok'},{key:'kW',label:'Load',value:kW,unit:'kW',n:kW},{key:'kVA',label:'Apparent power',value:r1(kW/.95),unit:'kVA'},
     ...(['L1','L2','L3'] as const).map((ph,k)=>{const a=r0(amps3(kW,v)*(1+(k-1)*.03));return {key:`a${ph}`,label:`Current ${ph}`,value:a,unit:'A',n:a};}),{key:'v',label:'Voltage',value:v,unit:'V 3Φ'},{key:'pf',label:'Power factor',value:.95},
     {key:'load',label:'Load',value:fd?.pct??0,unit:'% of rating',n:fd?.pct,tone:(fd?.pct??0)>80?'bad':(fd?.pct??0)>40?'warn':'ok'}],
    supply:racks.map(r=>{const share=r.feedA===p.id&&r.feedB===p.id?1:r.feedB?.5:1,kWr=r2(r.kW*share);return {name:`${r.label} (feed ${r.feedA===p.id?'A':'B'})`,kW:kWr,capacityKW:r.rackPduKW,headroomKW:r1(r.rackPduKW-r.kW),pct:r0(kWr/Math.max(.1,r.rackPduKW)*100)};}),alarms:al,
    front:{screen:[`${kW} kW  ${fd?.pct??0}%`,`L1 ${r0(amps3(kW,v)*.97)}A L2 ${amps3(kW,v)}A L3 ${r0(amps3(kW,v)*1.03)}A`],leds:[{label:'Input',on:!fd?.lost,color:'green'},{label:'Breaker trip',on:Boolean(fd?.tripped),color:'red'}]}});}
  for(const b of h.busways){const dist=DISTRIBUTION.find(x=>x.key===b.model),rowName=b.id.split('-bus-')[1]?.split('-')[0],rs=tel.racks.filter(r=>r.hallId===h.id&&r.row===rowName),kW=r1(rs.reduce((a,r)=>a+r.feedKW[b.side],0)),cap=r1((dist?.kva??575)*.8),al=alarmsFor(L(b.id));
   out.push({id:b.id,kind:'busway',name:`Busway row ${rowName??'?'} · side ${b.side} · ${h.name}`,model:dist?.label??b.model,hallId:h.id,state:st(al),setpoints:defs(m,b.id,'busway'),mgmt:'Tap-off metering: per-box kW / A via Modbus (read here).',
    readings:[{key:'kW',label:'Load',value:kW,unit:'kW',n:kW},{key:'a',label:'Current',value:amps3(kW,dist?.volts??415),unit:'A',n:amps3(kW,dist?.volts??415)},{key:'load',label:'Load',value:r0(kW/cap*100),unit:'% of rating',n:r0(kW/cap*100)},{key:'taps',label:'Tap-off boxes',value:b.tapOffs}],
    supply:rs.map(r=>({name:`${r.label} (tap-off ${b.side})`,kW:r.feedKW[b.side]})),alarms:al,front:{screen:[`${kW} kW`,`${amps3(kW,dist?.volts??415)} A`],leds:[{label:'Energised',on:true,color:'green'}]}});}
 }
 return out;
}
export const UNIT_GROUPS:{kind:UnitKind;label:string}[]=[{kind:'switchgear',label:'Switchgear'},{kind:'generator',label:'Generators'},{kind:'ups',label:'UPS'},{kind:'pdu',label:'Floor PDUs'},{kind:'rpp',label:'RPPs'},{kind:'busway',label:'Busways'},{kind:'chiller',label:'Chillers'},{kind:'crah',label:'CRAH units'},{kind:'cdu',label:'CDUs'}];
