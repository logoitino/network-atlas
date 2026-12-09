/* DCIM "Monitor" mode for the DC floor plan: simulated clock (play/pause, 1×–3600×), live telemetry, sparklines,
   alarms, per-rack drill-down (PDU phases, outlets, sensors, devices), power path, fault injection and the power plan. */
import {RUNTIME_WHY,CFM_PER_KW_WHY} from './dcim.ts';
import {useEffect,useMemo,useRef,useState,useDeferredValue} from 'react';
import type {Board} from '../board.ts';
import {facilityUnits,type FacilityUnit} from './units.ts';
import {FacilityDevicePanel,FacilityList} from './DcFacility.tsx';
import {dcimTelemetry,faultKey,powerPath,type Fault,type RackReading,type Telemetry} from './dcim.ts';
import {powerPlan} from './powerPlan.ts';
import {dcSite,labelOf,readDc} from './model.ts';

export type Excursion={above27S:number;above32S:number;above35S:number;maxRateCph:number;lastC:number;lastT:number};
export type Sim={units:FacilityUnit[];unitHist:Map<string,number[]>;exc:Map<string,Excursion>;t:number;playing:boolean;speed:number;faults:Fault[];tel:Telemetry;hist:Map<string,{kW:number[];inlet:number[]}>;facHist:{kW:number[];pue:number[];inlet:number[]};
 setPlaying:(b:boolean)=>void;setSpeed:(n:number)=>void;setT:(n:number)=>void;addFault:(f:Fault)=>void;clearFaults:()=>void;msPerSample:number};
export const SPEEDS=[1,10,60,300,900,3600];
const HIST=120;
/** Simulation hook: advances simulated time on animation frames; recomputes telemetry ≤ 10×/s (each sample ≈ 1–8 ms on 40 racks). */
export function useDcimSim(board:Board,siteId:string,enabled:boolean,o:{units?:boolean}={}):Sim{
 const wantUnits=enabled&&(o.units??true);
 const [t,setT]=useState(14*3600),[playing,setPlaying]=useState(false),[speed,setSpeed]=useState(60),[faults,setFaults]=useState<Fault[]>([]),[,bump]=useState(0);
 const exc=useRef(new Map<string,Excursion>()),hist=useRef(new Map<string,{kW:number[];inlet:number[]}>()),facHist=useRef({kW:[] as number[],pue:[] as number[],inlet:[] as number[]}),ms=useRef(0),tRef=useRef(t),unitHist=useRef(new Map<string,number[]>());tRef.current=t;
 // scrubbing / playback: the clock and slider update at once; the telemetry sample follows as a deferred (interruptible) render
 const tLag=useDeferredValue(t);
 const tel=useMemo(()=>{const a=performance.now(),x=dcimTelemetry(board,siteId,{t:tLag,faults});ms.current=performance.now()-a;return x;},[board,siteId,tLag,faults]);
 // facility units (panel readouts) are only built while their panel is open: the floor badges read telemetry directly
 const units=useMemo(()=>wantUnits?facilityUnits(board,siteId,tel):[],[board,siteId,tel,wantUnits]);
 useEffect(()=>{if(!enabled)return;for(const r of tel.racks){const e=exc.current.get(r.slotId);if(!e)exc.current.set(r.slotId,{above27S:0,above32S:0,above35S:0,maxRateCph:0,lastC:r.inletC,lastT:tel.t});else{const dt=tel.t-e.lastT;if(dt>0&&dt<7200){if(r.inletC>27)e.above27S+=dt;if(r.inletC>32)e.above32S+=dt;if(r.inletC>35)e.above35S+=dt;const rate=Math.abs(r.inletC-e.lastC)/(dt/3600);if(dt>=30)e.maxRateCph=Math.max(e.maxRateCph,Math.round(rate*10)/10);}else if(dt<0){Object.assign(e,{above27S:0,above32S:0,above35S:0,maxRateCph:0});}e.lastC=r.inletC;e.lastT=tel.t;}}
  for(const r of tel.racks){const h=hist.current.get(r.slotId)??{kW:[],inlet:[]};h.kW.push(r.kW);h.inlet.push(r.inletC);if(h.kW.length>HIST){h.kW.shift();h.inlet.shift();}hist.current.set(r.slotId,h);}
  const f=facHist.current;f.kW.push(tel.facility.itKW);f.pue.push(tel.facility.pue);f.inlet.push(Math.max(0,...tel.racks.map(r=>r.inletC)));for(const k of ['kW','pue','inlet'] as const)if(f[k].length>HIST)f[k].shift();
  for(const u of units)for(const r of u.readings)if(typeof r.n==='number'){const k=`${u.id}:${r.key}`,h=unitHist.current.get(k)??[];h.push(r.n);if(h.length>HIST)h.shift();unitHist.current.set(k,h);}},[tel,enabled]);
 useEffect(()=>{if(!enabled||!playing)return;let raf=0,last=performance.now(),acc=0;
  const step=(now:number)=>{const dt=(now-last)/1000;last=now;acc+=dt;if(acc>=.1){setT(x=>x+acc*speed);acc=0;}raf=requestAnimationFrame(step);};raf=requestAnimationFrame(step);return()=>cancelAnimationFrame(raf);},[enabled,playing,speed]);
 return {units,unitHist:unitHist.current,exc:exc.current,t,playing,speed,faults,tel,hist:hist.current,facHist:facHist.current,setPlaying,setSpeed,setT:(n:number)=>{setT(n);bump(x=>x+1);},addFault:f=>setFaults(x=>x.some(y=>faultKey(y)===faultKey(f))?x:[...x,{...f,at:tRef.current}]),clearFaults:()=>setFaults([]),msPerSample:ms.current};
}
const clock=(t:number)=>{const d=Math.floor(t/86400),h=Math.floor(t/3600)%24,m=Math.floor(t/60)%60;return `Day ${d+1} · ${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}`;};
export function ClockBar({sim}:{sim:Sim}){
 return <div className="dcm-clock" onPointerDown={e=>e.stopPropagation()}>
  <button className={sim.playing?'on':''} onClick={()=>sim.setPlaying(!sim.playing)} aria-label={sim.playing?'Pause':'Play'}>{sim.playing?'❚❚':'▶'}</button>
  <b>{clock(sim.t)}</b>
  <select value={sim.speed} onChange={e=>sim.setSpeed(+e.target.value)} aria-label="Speed">{SPEEDS.map(s=><option key={s} value={s}>{s}×</option>)}</select>
  <input type="range" min={0} max={86400} step={300} value={sim.t%86400} onChange={e=>sim.setT(Math.floor(sim.t/86400)*86400+ +e.target.value)} aria-label="Time of day"/>
  <span className="dcm-util" title="Demand = diurnal utilisation profile; IT = what is actually drawing power">Demand {Math.round(sim.tel.util*100)} % · IT {Math.round(sim.tel.facility.itKW)} kW</span>
  {sim.faults.length>0&&<span className="dcm-faultpill">{sim.faults.length} fault{sim.faults.length>1?'s':''}</span>}
 </div>;
}
export function Sparkline({data,w=90,h=22,color='#1f5fbf',max,min}:{data:number[];w?:number;h?:number;color?:string;max?:number;min?:number}){
 if(data.length<2)return <svg width={w} height={h} className="dcm-spark"/>;
 const lo=min??Math.min(...data),hi=Math.max(max??-Infinity,...data,lo+.001),pts=data.map((v,i)=>`${(i/(data.length-1))*w},${h-2-(v-lo)/(hi-lo)*(h-4)}`).join(' ');
 return <svg width={w} height={h} className="dcm-spark"><polyline points={pts} fill="none" stroke={color} strokeWidth={1.4}/><circle cx={w} cy={h-2-(data.at(-1)!-lo)/(hi-lo)*(h-4)} r={2} fill={color}/></svg>;
}
const sevIcon={critical:'●',warn:'▲',info:'ℹ'};
type MTab='overview'|'facility'|'alarms'|'factors'|'rack'|'path'|'faults'|'plan';
export function MonitorPanel({board,siteId,sim,selSlot,setSel,onOpenRack,onChange,unitSel,setUnitSel}:{board:Board;siteId:string;sim:Sim;selSlot?:string;setSel:(id:string)=>void;onOpenRack:(id:string)=>void;onChange?:(b:Board,msg:string)=>void;unitSel?:string;setUnitSel?:(id:string|undefined)=>void}){
 const [tab,setTab]=useState<MTab>('overview'),[dev,setDev]=useState<string|undefined>(),tel=sim.tel,f=tel.facility,mdl=readDc(dcSite(board,siteId)),L=(id:string)=>labelOf(mdl,id);
 const rack=tel.racks.find(r=>r.slotId===selSlot);
 useEffect(()=>{if(selSlot)setTab(t=>t==='overview'||t==='alarms'||t==='facility'?'rack':t);},[selSlot]);
 useEffect(()=>{if(unitSel)setTab('facility');},[unitSel]);
 const unit=sim.units.find(u=>u.id===unitSel);
 const plan=useMemo(()=>tab==='plan'?powerPlan(board,siteId):undefined,[tab,board,siteId]);
 const crit=tel.alarms.filter(a=>a.severity==='critical').length,warn=tel.alarms.filter(a=>a.severity==='warn').length;
 const K=({l,v,s,tone,spark,color}:{l:string;v:string;s?:string;tone?:string;spark?:number[];color?:string})=><div className={`dc-kpi ${tone??''}`}><span>{l}</span><b>{v}</b>{s&&<small>{s}</small>}{spark&&<Sparkline data={spark} w={140} h={20} color={color}/>}</div>;
 return <aside className="dc-side dcm">
  <div className="dc-tabs dcm-tabs">{([['overview','Live'],['facility','Facility'],['alarms','Alarms'],['factors','Factors'],['rack','Rack'],['path','Power path'],['faults','Faults'],['plan','Plan']] as [MTab,string][]).map(([k,l])=><button key={k} className={tab===k?'on':''} onClick={()=>setTab(k)}>{l}{k==='alarms'&&crit>0&&<em className="bad">{crit}</em>}{k==='alarms'&&warn>0&&<em className="warn">{warn}</em>}</button>)}</div>
  <div className="dc-dash">
  {tab==='facility'&&(unit&&onChange?<FacilityDevicePanel unit={unit} board={board} siteId={siteId} onChange={onChange} hist={sim.unitHist} onBack={()=>setUnitSel?.(undefined)}/>:<><p className="dc-note">Every non-network unit: adjust setpoints, watch live readouts and what each one feeds. Click a unit here or on the floor.</p><FacilityList units={sim.units} onPick={id=>setUnitSel?.(id)}/></>)}
  {tab==='overview'&&<>
   <div className="dc-kpis">
    <K l="IT load" v={`${f.itKW} kW`} s={`facility ${f.facilityKW} kW`} spark={sim.facHist.kW}/>
    <K l="PUE (live)" v={f.itKW>0?f.pue.toFixed(2):'—'} s={`cooling ${f.coolingKW} · UPS loss ${f.upsLossKW} kW`} tone={f.pue<1.4?'ok':f.pue<1.6?'warn':'bad'} spark={sim.facHist.pue} color="#15803d"/>
    <K l="UPS" v={`${f.ups.loadPct} %`} s={`${f.ups.onBattery?'ON BATTERY · ':''}${Number.isFinite(f.ups.runtimeMin)?f.ups.runtimeMin:'∞'} min runtime`} tone={f.ups.onBattery||f.ups.loadPct>=80?'bad':''}/>
    <K l="Hottest inlet" v={`${Math.max(0,...tel.racks.map(r=>r.inletC))} °C`} s={`outdoor ${f.outdoorC} °C · econ ${f.economiserPct} %`} tone={Math.max(0,...tel.racks.map(r=>r.inletC))>27?'bad':'ok'} spark={sim.facHist.inlet} color="#dc2626"/>
   </div>
   <table className="dc-table"><tbody>
    <tr><td>Generators</td><td>{f.generator.running?`running · ${f.generator.loadKW} kW (${f.generator.loadPct} %)`:'standby'}</td><td>{f.generator.fuelHours} h fuel</td></tr>
    {f.wueLPerKWh>0&&<tr><td>WUE</td><td colSpan={2}>{f.wueLPerKWh} L/kWh</td></tr>}
    {tel.halls.map(h=><tr key={h.id}><td>{h.name}</td><td>{h.kW} kW · {h.capacityKW?`cooling ${h.usedPct} % of ${h.capacityKW} kW`:'NO COOLING'}</td><td className={h.supplyC>25?'bad':''}>supply {h.supplyC} / return {h.returnC} °C</td></tr>)}
    {tel.cdus.map(cd=><tr key={cd.id}><td>CDU</td><td>{L(cd.id)} · {cd.pumpsOk}/{cd.pumps} pumps</td><td className={cd.pumpsOk===0||cd.leak?'bad':cd.loadPct>100?'warn':''}>{cd.loadKW} kW · {cd.flowLpm} L/min · {cd.supplyC}→{cd.returnC} °C</td></tr>)}
    {(['A','B'] as const).map(side=>{const fs=tel.feeds.filter(x=>x.side===side);if(!fs.length)return null;const worst=fs.reduce((a,x)=>x.pct>a.pct?x:a,fs[0]),bad=fs.filter(x=>x.tripped||x.lost);
     return <tr key={side}><td>Feed {side}</td><td>{fs.length} PDU{fs.length>1?'s':''} · {Math.round(fs.reduce((a,x)=>a+x.kW,0))} kW</td><td className={bad.length||worst.pct>=100?'bad':worst.pct>=80?'warn':''}>{bad.length?`${bad.filter(x=>x.tripped).length?`${bad.filter(x=>x.tripped).length} TRIPPED`:''}${bad.filter(x=>x.lost).length?` ${bad.filter(x=>x.lost).length} LOST`:''}`:`worst ${L(worst.id).split(' · ')[0]} ${worst.pct} %`}</td></tr>;})}
   </tbody></table>
   <h4>Racks <small>kW · inlet °C (last {sim.hist.values().next().value?.kW.length??0} samples)</small></h4>
   <div className="dcm-grid">{tel.racks.map(r=>{const h=sim.hist.get(r.slotId);return <button key={r.slotId} className={`dcm-cell risk-${r.risk}${selSlot===r.slotId?' sel':''}`} onClick={()=>setSel(r.slotId)}>
    <span className="l">{r.label}</span><span className="v">{r.kW} kW · {r.inletC}°</span><Sparkline data={h?.kW??[]} w={78} h={14}/><Sparkline data={h?.inlet??[]} w={78} h={14} color="#dc2626" min={18}/></button>;})}</div>
  </>}
  {tab==='alarms'&&<>{!tel.alarms.length&&<p className="dc-ok">No active alarms. ✓</p>}<ul className="dc-issues">{tel.alarms.map(a=><li key={a.id} className={a.severity==='critical'?'error':a.severity}><span className="tag">{a.source.slice(0,40)}</span><b>{sevIcon[a.severity]} {a.message}</b><p>→ {a.action}</p></li>)}</ul></>}
  {tab==='factors'&&<FactorsView sim={sim} L={L}/>}
  {tab==='rack'&&(rack?<RackDrill L={L} r={rack} hist={sim.hist.get(rack.slotId)} onDev={id=>{setDev(id);setTab('path');}} onOpenRack={onOpenRack}/>:<p className="dc-note">Click a cabinet on the floor to drill down.</p>)}
  {tab==='path'&&<PathView board={board} siteId={siteId} tel={tel} rack={rack} dev={dev} setDev={setDev}/>}
  {tab==='faults'&&<Faults sim={sim} rack={rack} board={board} L={L}/>}
  {tab==='plan'&&plan&&<>
   <div className="dc-kpis"><K l="UPS" v={`${plan.ups.install} × ${plan.ups.kva} kVA`} s={`${plan.topology} · ${plan.ups.runtimeMin} min`}/><K l="Generators" v={`${plan.generator.install} × ${plan.generator.kW} kW`} s={`${plan.generator.fuelHours} h fuel`}/><K l="Cooling" v={`${plan.cooling.tons} t`} s={`${plan.cooling.crahCount} CRAH (N+1) · ${plan.cooling.chillers} chillers`}/><K l="First limit" v={`${plan.binding?.headroomKW??0} kW`} s={`${plan.binding?.name??''} · ≈ +${plan.binding?.racksMore??0} average racks`} tone={(plan.binding?.headroomKW??0)<=0?'bad':(plan.binding?.racksMore??0)<2?'warn':'ok'}/></div>
   {plan.suggestions.length>0&&<ul className="dcm-sugg">{plan.suggestions.slice(0,8).map((s,i)=><li key={i}>{s}</li>)}{plan.suggestions.length>8&&<li>… {plan.suggestions.length-8} more</li>}</ul>}
   <h4>Headroom</h4><table className="dc-table"><tbody>{plan.limits.map(l=><tr key={l.name}><td>{l.name}</td><td>{l.usedKW} / {l.capacityKW} kW</td><td className={l.racksMore<2?'bad':l.racksMore<6?'warn':''}>+{l.racksMore}</td></tr>)}</tbody></table>
   <h4>Per rack</h4><div className="dc-scroll"><table className="dc-table dc-fibre"><thead><tr><th>Rack</th><th>kW/cord</th><th>Whip</th><th>Rack PDU</th><th>Whip A / B</th></tr></thead><tbody>{plan.racks.map(r=><tr key={r.slotId}><td>{r.label}</td><td>{r.perFeedKW}</td><td>{r.circuit.label}<small>{r.circuit.conductor} · {r.circuit.receptacle} · {r.circuit.kW} kW</small></td><td>{r.pdu}<small>{r.pdusPerRack} per rack</small></td><td>{r.whipA} m / {r.whipB??'—'} m</td></tr>)}</tbody></table></div>
  </>}
  <p className="dcm-perf">Sample {sim.msPerSample.toFixed(1)} ms · {tel.racks.length} racks</p>
  </div>
 </aside>;
}
function Bar({v,max=100,label}:{v:number;max?:number;label?:string}){const p=Math.min(100,v/max*100);return <span className="dcm-bar"><i style={{width:`${p}%`,background:p>=100?'#dc2626':p>=80?'#f59e0b':'#22c55e'}}/>{label&&<em>{label}</em>}</span>;}
function RackDrill({L,r,hist,onDev,onOpenRack}:{L:(id:string)=>string;r:RackReading;hist?:{kW:number[];inlet:number[]};onDev:(id:string)=>void;onOpenRack:(id:string)=>void}){
 const names=r.phaseKW.A.length===1?['L1-L2']:r.outlets.some(o=>o.phase==='L1')?['L1','L2','L3']:['L1-L2','L2-L3','L3-L1'];
 return <div className="dcm-rack">
  <div className="dcm-rack-h"><b>{r.label}</b><span>{r.kW} kW · {r.pdu.model}</span>{r.rackId&&<button onClick={()=>onOpenRack(r.rackId)}>Open rack</button>}</div>
  <div className="dcm-sens"><div className="dcm-cab"><span style={{background:heatCss(r.sensors.top)}}>Top {r.sensors.top}°</span><span style={{background:heatCss(r.sensors.mid)}}>Mid {r.sensors.mid}°</span><span style={{background:heatCss(r.sensors.bottom)}}>Bottom {r.sensors.bottom}°</span></div>
   <table className="dc-table"><tbody><tr><td>Inlet / exhaust</td><td>{r.inletC} / {r.exhaustC} °C (ΔT {r.deltaT})</td></tr><tr><td title={CFM_PER_KW_WHY}>Airflow</td><td className={r.cfmAvailable<r.cfmNeeded?'bad':''}>{r.cfmAvailable.toLocaleString()} of {r.cfmNeeded.toLocaleString()} CFM</td></tr><tr><td>RH / dew point</td><td>{r.rh} % / {r.dewC} °C</td></tr>
    <tr><td>Trend</td><td><Sparkline data={hist?.kW??[]} w={110}/> <Sparkline data={hist?.inlet??[]} w={110} color="#dc2626" min={18}/></td></tr></tbody></table></div>
  {r.liquid&&<><h4>Liquid loop (TCS){r.liquid.cdu?` · ${L(r.liquid.cdu)}`:''}{r.liquid.failoverFrom?` (failed over from ${L(r.liquid.failoverFrom)})`:''}</h4>
   <table className="dc-table"><tbody><tr><td>Heat to liquid</td><td>{r.liquid.liquidKW} kW ({Math.round(r.liquid.liquidKW/Math.max(.01,r.kW)*100)} %)</td></tr>
    <tr><td>Flow</td><td className={r.liquid.flowLpm<r.liquid.designFlowLpm*.9?'bad':''}>{r.liquid.flowLpm} / {r.liquid.designFlowLpm} L/min</td></tr>
    <tr><td>Supply → return</td><td className={r.liquid.returnC>50?'bad':r.liquid.returnC>45?'warn':''}>{r.liquid.supplyC} → {r.liquid.returnC} °C</td></tr>
    <tr><td>GPU cold plate</td><td className={r.liquid.shutdown?'bad':r.liquid.throttled?'warn':''}>{r.liquid.gpuC} °C{r.liquid.shutdown?' · SHUTDOWN':r.liquid.throttled?' · power capped':''}</td></tr>
    <tr><td>CDU / leak</td><td className={!r.liquid.cduOk||r.liquid.leak?'bad':''}>{r.liquid.cduOk?'CDU OK':'CDU fault'}{r.liquid.leak?' · LEAK — isolated':''}</td></tr></tbody></table></>}
  <h4>Feeds &amp; phases</h4>
  <table className="dc-table"><thead><tr><th>Feed</th>{names.map(n=><th key={n}>{n}</th>)}<th>Imbal.</th><th>PDU</th></tr></thead><tbody>
   {(['A','B'] as const).map(s=><tr key={s}><td>{s} · {r.feedKW[s]} kW</td>{r.phaseKW[s].map((k,i)=><td key={i}>{k} kW<small>{r.phaseAmps[s][i]} A</small></td>)}<td className={r.imbalancePct[s]>20?'warn':''}>{r.imbalancePct[s]} %</td><td><Bar v={r.pdu.loadPct[s]} label={`${r.pdu.loadPct[s]} %`}/></td></tr>)}
  </tbody></table>
  <h4>Outlets <small>{r.outlets.length} in use · breaker {r.pdu.breakerKW} kW</small></h4>
  <div className="dc-scroll dcm-outlets"><table className="dc-table"><thead><tr><th>Outlet</th><th>Phase</th><th>Device</th><th>W</th><th>A</th></tr></thead><tbody>{r.outlets.map(o=><tr key={o.id}><td>{o.id}</td><td>{o.phase}</td><td>{r.devices.find(d=>d.id===o.device)?.name??'design load'}</td><td>{o.watts}</td><td>{o.amps}</td></tr>)}</tbody></table></div>
  <h4>Devices</h4>
  <ul className="dcm-devs">{[...r.devices].sort((a,b)=>b.unit-a.unit).map(d=><li key={d.id} className={!d.online?'down':d.throttled?'warn':''}><button onClick={()=>onDev(d.id)}>U{d.unit} {d.name}</button><span>{d.drawW} W · in {d.inletC}° · CPU {d.cpuC}° · ASIC {d.asicC}° · fans {d.fans.map(f=>f.ok?`${f.pct}%`:'✕').join('/')}</span>{d.alarms.length>0&&<em>{d.alarms.join('; ')}</em>}</li>)}</ul>
 </div>;
}
const heatCss=(c:number)=>{const t=Math.max(0,Math.min(1,(c-18)/17));return `hsl(${(1-t)*220},70%,${88-t*20}%)`;};
function PathView({board,siteId,tel,rack,dev,setDev}:{board:Board;siteId:string;tel:Telemetry;rack?:RackReading;dev?:string;setDev:(id:string)=>void}){
 const id=dev&&tel.racks.some(r=>r.devices.some(d=>d.id===dev))?dev:rack?.devices[0]?.id??rack?.slotId;
 if(!id)return <p className="dc-note">Click a cabinet on the floor to trace its power path.</p>;
 const paths=powerPath(board,siteId,id,tel),d=tel.racks.flatMap(r=>r.devices).find(x=>x.id===id);
 return <div className="dcm-path"><div className="dcm-rack-h"><b>{d?.name??`${rack?.label} (design load)`}</b>{rack&&rack.devices.length>0&&<select value={id} onChange={e=>setDev(e.target.value)}>{rack.devices.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select>}</div>
  <div className="dcm-paths">{paths.map(p=><div key={p.feed} className={`dcm-chain side-${p.feed}`}><h5>Feed {p.feed}</h5>{p.hops.map((h,i)=><div key={i} className={`dcm-hop k-${h.kind}${h.loadPct>=100?' bad':h.loadPct>=80?' warn':''}`}><span className="dcm-hop-l">{h.label}</span><span className="dcm-hop-d">{h.detail}</span><Bar v={h.loadPct} label={`${h.loadPct} % · ${h.capacity}`}/></div>)}</div>)}</div></div>;
}
function Faults({sim,rack,board,L}:{sim:Sim;rack?:RackReading;board:Board;L:(id:string)=>string}){
 const crahs=sim.tel.crah,[crah,setCrah]=useState(crahs[0]?.id??''),[cdu,setCdu]=useState(sim.tel.cdus[0]?.id??''),tgt=rack?.rackId?rack:sim.tel.racks.find(r=>r.rackId),dev=(rack??sim.tel.racks.find(r=>r.devices.length))?.devices[0],liqRack=rack?.liquid?rack:sim.tel.racks.find(r=>r.liquid&&r.rackId);
 const B=({label,f,disabled,hint}:{label:string;f:()=>Fault|undefined;disabled?:boolean;hint:string})=><button className="dcm-fault" disabled={disabled} title={hint} onClick={()=>{const x=f();if(x){sim.addFault(x);if(!sim.playing)sim.setPlaying(true);}}}>{label}<small>{hint}</small></button>;
 return <div><p className="dc-note">Faults start at the current simulated time; press ▶ to watch failover, inlet rise and alarms. Speed 60–300× shows minutes in seconds.</p>
  <div className="dcm-faults">
   <div className="dcm-fault-row"><select value={crah} onChange={e=>setCrah(e.target.value)}>{crahs.map(c=><option key={c.id} value={c.id}>{L(c.id)}</option>)}</select><B label="Fail CRAH" f={()=>crah?{kind:'crah-fail',id:crah}:undefined} hint="Cooling unit trips"/></div>
   <B label="Fail all CRAHs" f={()=>{for(const c of crahs.slice(1))sim.addFault({kind:'crah-fail',id:c.id});return crahs[0]?{kind:'crah-fail',id:crahs[0].id}:undefined;}} hint="Total cooling loss"/>
   <B label="Lose feed A" f={()=>({kind:'feed-loss',side:'A'})} hint="A-side UPS/PDU output lost"/>
   <B label="Lose feed B" f={()=>({kind:'feed-loss',side:'B'})} hint="B-side lost"/>
   <B label="Utility outage" f={()=>({kind:'utility-loss'})} hint="UPS battery → generators in 12 s"/>
   <B label={`Fail PSU 1${dev?` · ${dev.name}`:''}`} disabled={!dev} f={()=>dev?{kind:'psu-fail',device:dev.id,slot:1}:undefined} hint={dev?'Click a cabinet to pick another device':'No devices in the halls yet'}/>
   <B label={`Fail fan${dev?` · ${dev.name}`:''}`} disabled={!dev} f={()=>dev?{kind:'fan-fail',device:dev.id}:undefined} hint={dev?'Remaining fans to 100 %':'No devices in the halls yet'}/>
   {sim.tel.cdus.length>0&&<><div className="dcm-fault-row"><select value={cdu} onChange={e=>setCdu(e.target.value)}>{sim.tel.cdus.map(c=><option key={c.id} value={c.id}>{L(c.id)}</option>)}</select><B label="CDU pump fail" f={()=>cdu?{kind:'cdu-pump-fail',id:cdu,pumps:1}:undefined} hint="1 of 2 pumps (N+1)"/><B label="CDU down" f={()=>cdu?{kind:'cdu-pump-fail',id:cdu,pumps:2}:undefined} hint="No TCS flow"/></div>
    <B label="Facility water +8 K" f={()=>({kind:'fws-high',deltaC:8})} hint="Chiller / dry-cooler issue"/>
    <B label={`Leak${liqRack?` · ${liqRack.label}`:''}`} disabled={!liqRack} f={()=>liqRack?{kind:'leak',rackId:liqRack.rackId}:undefined} hint="Rack manifold leak"/></>}
   <B label="Generator fails to start" f={()=>{sim.addFault({kind:'gen-start-fail',units:sim.tel.facility.generator.units});return {kind:'utility-loss'};}} hint="+ utility outage → battery countdown"/>
   <B label="Batteries 5 years old" f={()=>({kind:'battery-aging',years:5})} hint="Capacity fade → shorter runtime"/>
   <B label="Humid air (dew 21 °C)" f={()=>({kind:'humidity-high',dewC:21})} hint="Condensation on cold surfaces"/>
   <B label="TCS flow imbalance 35 %" disabled={!sim.tel.cdus.length} f={()=>sim.tel.cdus.length?({kind:'flow-imbalance',cdu:sim.tel.cdus.find(c=>c.loadKW>0)?.id??sim.tel.cdus[0].id,pct:35}):undefined} hint={sim.tel.cdus.length?'Clogged strainer on one rack':'Needs a liquid-cooled row (+ AI row)'}/>
   <B label={`Remove blanking${tgt?` · ${tgt.label}`:''}`} disabled={!tgt} f={()=>tgt?{kind:'blanking-removed',rackId:tgt.rackId}:undefined} hint={tgt?'Exhaust recirculates':'No built racks yet'}/>
  </div>
  {sim.faults.length>0&&<><h4>Active</h4><ul className="dcm-sugg">{sim.faults.map((f,i)=><li key={i}>{faultLabel(f,board,sim,L)} · since {Math.max(0,Math.round(((sim.t-(f.at??0))/60)))} min</li>)}</ul><button onClick={sim.clearFaults}>Clear all faults</button></>}
 </div>;
}

const mmss=(s:number)=>s>=3600?`${Math.floor(s/3600)} h ${Math.round(s%3600/60)} min`:s>=60?`${Math.round(s/60)} min`:`${Math.round(s)} s`;
function FactorsView({sim,L}:{sim:Sim;L:(id:string)=>string}){
 const f=sim.tel.factors,tel=sim.tel;if(!f)return <p className="dc-note">No data.</p>;
 const ex=[...sim.exc.entries()].map(([id,e])=>({id,label:tel.racks.find(r=>r.slotId===id)?.label??id,...e})).filter(x=>x.above27S>=30||x.maxRateCph>5).sort((a,b)=>b.above27S-a.above27S);
 const Row=({k,v,tone,sub}:{k:string;v:string;tone?:string;sub?:string})=><tr><td>{k}</td><td className={tone}>{v}{sub&&<small>{sub}</small>}</td></tr>;
 return <div className="dcm-factors">
  <h4>Airflow</h4><table className="dc-table"><tbody>
   {f.recirculation.map(x=><Row key={x.hallId} k={`Recirculation · ${L(x.hallId)}`} v={`avg +${x.avgRiseC} K · leakage ${x.leakagePct} %`} sub={x.worst?`worst ${x.worst.label} +${x.worst.riseC} K`:undefined} tone={(x.worst?.riseC??0)>6?'bad':(x.worst?.riseC??0)>3?'warn':''}/>)}
   {f.bypass.map(x=><Row key={`b-${x.hallId}`} k={`Bypass airflow · ${L(x.hallId)}`} v={`${x.bypassPct} %${x.openURacks?` · ${x.openURacks} rack(s) open U`:''}`} sub={x.note} tone={x.bypassPct>50||x.openURacks?'warn':''}/>)}
  </tbody></table>
  <h4>Thermal excursions <small>ASHRAE: recommended 18–27 °C · A1 ≤ 32 · A2 ≤ 35 · rate ≤ 20 °C/h</small></h4>
  {ex.length?<table className="dc-table"><thead><tr><th>Rack</th><th>&gt;27 °C</th><th>&gt;32 °C</th><th>&gt;35 °C</th><th>Max rate</th></tr></thead><tbody>{ex.slice(0,12).map(x=><tr key={x.id}><td>{x.label}</td><td className={x.above27S>0?'warn':''}>{mmss(x.above27S)}</td><td className={x.above32S>0?'bad':''}>{x.above32S?mmss(x.above32S):'—'}</td><td className={x.above35S>0?'bad':''}>{x.above35S?mmss(x.above35S):'—'}</td><td className={x.maxRateCph>20?'bad':x.maxRateCph>5?'warn':''}>{x.maxRateCph} °C/h</td></tr>)}</tbody></table>:<p className="dc-note">No excursions since the simulation started (press ▶; durations accumulate in simulated time).</p>}
  <h4>Humidity</h4><table className="dc-table"><tbody><Row k="Dew point / RH" v={`${f.condensation.roomDewC} °C · ${f.condensation.roomRhPct} % RH`} tone={f.condensation.roomRhPct>70?'warn':''}/><Row k="Coldest surface" v={`${f.condensation.minSurfaceC} °C · margin ${f.condensation.marginC} K`} sub={`${f.condensation.source} — must stay ≥ 2 K above dew point`} tone={f.condensation.risk==='condensing'?'bad':f.condensation.risk==='watch'?'warn':''}/></tbody></table>
  <h4>Power quality &amp; protection</h4><table className="dc-table"><tbody>
   <Row k="Harmonics / PF" v={`THDi ${f.harmonics.thdiPct} % · PF ${f.harmonics.pf}`} sub={f.harmonics.worst?`worst ${f.harmonics.worst.label} ${f.harmonics.worst.thdiPct} % · ${f.harmonics.note.split(';')[0]}`:undefined} tone={f.harmonics.thdiPct>15?'warn':''}/>
   <Row k="Breaker coordination" v={f.coordination.ok?'selective (every step ≥ 2:1)':`not selective at ${f.coordination.pairs.filter(p=>p.ratio<2).length} step(s)`} sub={f.coordination.pairs.map(p=>`${p.down.split(' (')[0]} → ${p.up.split(' (')[0]} ${p.ratio}:1${p.ratio<2?' ✖':''}`).join(' · ')} tone={f.coordination.ok?'':'warn'}/>
   <Row k="UPS batteries" v={`${f.battery.healthPct} % capacity · ${f.battery.runtimeMin} min (rated ${f.battery.ratedMin} min at full load; ${RUNTIME_WHY})`} sub={f.battery.ageYears?`${f.battery.ageYears} years old${f.battery.eol?' — end of life':''}`:'new strings'} tone={f.battery.eol?'bad':''}/>
   <Row k="Generators" v={`${f.generators.available} available / ${f.generators.needed} needed`} sub={f.generators.failedToStart?`${f.generators.failedToStart} failed to start`:'all start on demand'} tone={f.generators.ok?'':'bad'}/>
  </tbody></table>
  {f.flow.length>0&&<><h4>Liquid flow balance</h4><table className="dc-table"><tbody>{f.flow.map(x=><Row key={x.cdu} k={L(x.cdu)} v={`imbalance ${x.imbalancePct} %`} sub={x.worst?`lowest ${x.worst.label} at ${x.worst.pct} % of design flow`:'no racks served'} tone={x.imbalancePct>=25?'bad':x.imbalancePct>=10?'warn':''}/>)}</tbody></table></>}
  <p className="dc-note">Failure causes injected under Faults show up here as they develop; each also raises an alarm with the suggested action.</p>
 </div>;
}

const FAULT_NAMES:Record<Fault['kind'],string>={'crah-fail':'Cooling unit failed','feed-loss':'Feed lost','utility-loss':'Utility outage','psu-fail':'PSU failed','fan-fail':'Fan tray failed','blanking-removed':'Blanking panels removed','cdu-pump-fail':'CDU pumps failed','fws-high':'Facility water high','leak':'Coolant leak','gen-start-fail':'Generators failed to start','battery-aging':'Aged UPS batteries','flow-imbalance':'TCS flow imbalance','humidity-high':'High humidity'};
export function faultLabel(f:Fault,board:Board,sim:Sim,L:(id:string)=>string):string{
 const name=FAULT_NAMES[f.kind],rk=(id:string)=>sim.tel.racks.find(r=>r.rackId===id)?.label??id,dv=(id:string)=>board.devices.find(d=>d.id===id)?.name??id;
 switch(f.kind){case 'crah-fail':return `${name}: ${L(f.id)}`;case 'feed-loss':return `${name}: ${f.side}`;case 'psu-fail':return `${name}: ${dv(f.device)} PSU ${f.slot}`;case 'fan-fail':return `${name}: ${dv(f.device)}`;
  case 'blanking-removed':return `${name}: ${rk(f.rackId)}`;case 'cdu-pump-fail':return `${name}: ${L(f.id)} (${f.pumps??1})`;case 'fws-high':return `${name}: +${f.deltaC} K`;case 'leak':return `${name}: ${f.rackId?rk(f.rackId):L(f.cdu??'')}`;
  case 'gen-start-fail':return `${name}: ${f.units??1}`;case 'battery-aging':return `${name}: ${f.years} yr`;case 'flow-imbalance':return `${name}: ${f.rackId?rk(f.rackId):L(f.cdu??'')} −${f.pct} %`;case 'humidity-high':return `${name}: dew ${f.dewC} °C`;default:return name;}
}
export {faultKey};
