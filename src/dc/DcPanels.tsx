/* Design-mode side-panel tabs: Cabling (TIA-942 spaces, TOR/EOR/MOR, polarity, cross-connect, OOB, spine placement,
   tray fill, cable schedule + CSV) and Facility (Tier, grounding, fire/VESDA, security, seismic, lighting, BMS/EPMS,
   entrances, floor rating, liquid cooling plan). */
import {useMemo,useState} from 'react';
import type {Board} from '../board.ts';
import {FIRE_SYSTEMS,SEISMIC_ZONES,TIERS,TRAY_FILL_MAX_PCT,type FireSystem,type PolarityMethod,type Tier} from './catalog.ts';
import {dcSite,labelOf,readDc,withDc,type DcCalc,type DcModel} from './model.ts';
import {cableSchedule,compareLayouts,oobPlan,polarityMap,setCrossConnect,setLayout,setPolarity,spaces,spinePlacement,TRAY_FILL} from './structured.ts';
import {applyTier,facilityOf,facilitySummary,setFacility} from './facility.ts';
import {liquidPlan} from './liquid.ts';
import {matchSearch} from '../search.ts';
import {SearchBar} from '../ui/SearchBar.tsx';

type Change=(b:Board,msg:string)=>void;
export function CablingTab({board,siteId,model,c,onChange}:{board:Board;siteId:string;model:DcModel;c:DcCalc;onChange:Change}){
 const sc=model.structuredCabling,layouts=useMemo(()=>compareLayouts(board,siteId),[board,siteId]),sp=useMemo(()=>spaces(board,siteId),[board,siteId]);
 const sched=useMemo(()=>cableSchedule(board,siteId),[board,siteId]),oob=useMemo(()=>oobPlan(board,siteId),[board,siteId]),spine=useMemo(()=>spinePlacement(board,siteId).slice(0,3),[board,siteId]);
 const [showAll,setShowAll]=useState(false),[cableQ,setCableQ]=useState(''),pol=polarityMap(sc.polarity);
 const filteredCables=useMemo(()=>cableQ.trim()?sched.rows.filter(r=>matchSearch(cableQ,`${r.id} ${r.labelA} ${r.labelB}`,`${r.type} ${r.connector}`)>-1):sched.rows,[sched.rows,cableQ]);
 const download=()=>{const blob=new Blob([sched.csv],{type:'text/csv'}),a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=`${dcSite(board,siteId)?.name??'dc'}-cable-schedule.csv`.replace(/\s+/g,'-');a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);};
 const count=(k:string)=>sp.filter(x=>x.kind===k);
 return <div className="dc-dash">
  <h4>TIA-942 spaces</h4>
  <div className="dcp-spaces">{(['ER','MDA','HDA','ZDA','EDA'] as const).map(k=><span key={k} className={`dcp-space k-${k}`}><b>{k}</b>{count(k).length?count(k).slice(0,6).map(x=>x.label).join(', ')+(count(k).length>6?` +${count(k).length-6}`:''):'—'}</span>)}</div>
  <h4>Access layer <small>{sc.layout??'TOR'}</small></h4>
  <div className="dc-scroll"><table className="dc-table dcp-layout"><thead><tr><th></th>{layouts.map(l=><th key={l.mode}><button className={(sc.layout??'TOR')===l.mode?'on':''} onClick={()=>onChange(setLayout(board,siteId,l.mode),`Access layer: ${l.mode}.`)}>{l.mode}</button></th>)}</tr></thead><tbody>
   <tr><td>Switches</td>{layouts.map(l=><td key={l.mode}>{l.switches}</td>)}</tr>
   <tr><td>Server cables</td>{layouts.map(l=><td key={l.mode}>{l.serverCables}</td>)}</tr>
   <tr><td>Uplinks</td>{layouts.map(l=><td key={l.mode}>{l.uplinks}</td>)}</tr>
   <tr><td>Longest / avg</td>{layouts.map(l=><td key={l.mode}>{l.longestServerM} / {l.avgServerM} m</td>)}</tr>
   <tr><td>Media</td>{layouts.map(l=><td key={l.mode}><small>{l.serverMedia}</small></td>)}</tr>
   <tr><td>Total cable</td>{layouts.map(l=><td key={l.mode}>{l.totalCableM} m</td>)}</tr>
   <tr><td>Row tray load</td>{layouts.map(l=><td key={l.mode} className={l.trayLoadPct>TRAY_FILL.recommended?'warn':''}>{l.trayLoadPct} %</td>)}</tr>
  </tbody></table></div>
  <p className="dc-note">{layouts.find(l=>l.mode===(sc.layout??'TOR'))?.notes}</p>
  <h4>Spine / network row</h4>
  <table className="dc-table"><tbody>{spine.map((r,i)=>{const row=model.halls.flatMap(h=>h.rows).find(x=>x.name===r.row);return <tr key={r.row}><td>Row {r.row}{row?.role==='network'?' · network':''}</td><td>max {r.maxM} m · avg {r.avgM} m</td><td>{i===0&&row?.role!=='network'&&<button onClick={()=>onChange(withDc(board,siteId,m=>{for(const x of m.halls.flatMap(h=>h.rows)){if(x.role==='network')delete x.role;if(x.name===r.row)x.role='network';}}),`Row ${r.row} is the network row (MDA, spines).`)}>Make network row</button>}</td></tr>;})}</tbody></table>
  <h4>Polarity &amp; patching</h4>
  <div className="dcp-row"><span className="dc-seg">{(['A','B','C'] as PolarityMethod[]).map(p=><button key={p} className={sc.polarity===p?'on':''} onClick={()=>onChange(setPolarity(board,siteId,p),`MPO polarity Method ${p}.`)}>Method {p}</button>)}</span>
   <label><input type="checkbox" checked={sc.crossConnect??false} onChange={e=>onChange(setCrossConnect(board,siteId,e.target.checked),e.target.checked?'MDA cross-connect: equipment and trunks land on separate patch fields.':'Inter-connect: trunks patch straight to equipment.')}/> Cross-connect at MDA</label></div>
  <table className="dc-table"><tbody><tr><td>Trunk</td><td>{pol.trunk}</td></tr><tr><td>Cassettes</td><td>{pol.cassettes}</td></tr><tr><td>Cords</td><td>{pol.cords}</td></tr>
   <tr><td>Fibre map</td><td className="dcp-map">{pol.map.map((f,i)=><span key={i}>{i+1}→{f}</span>)}</td></tr></tbody></table>
  <h4>Pathways <small>TIA-569: ≤ {TRAY_FILL.recommended} % design, {TRAY_FILL_MAX_PCT} % max</small></h4>
  <table className="dc-table"><tbody>{c.trays.filter(t=>t.trunks||t.fillPct>10).slice(0,10).map(t=><tr key={t.id}><td colSpan={2}>{labelOf(model,t.id)}</td><td className={t.fillPct>TRAY_FILL_MAX_PCT?'bad':t.fillPct>TRAY_FILL.recommended?'warn':''}><span className="dcp-fill"><i style={{width:`${Math.min(100,t.fillPct)}%`}}/><b style={{left:'40%'}}/><b style={{left:'50%'}}/></span>{t.fillPct} %</td></tr>)}</tbody></table>
  <h4>OOB management <label className="dcp-inline"><input type="checkbox" checked={sc.oob!==false} onChange={e=>onChange(withDc(board,siteId,m=>{m.structuredCabling.oob=e.target.checked;}),e.target.checked?'OOB network per row included.':'OOB network excluded.')}/> per row</label></h4>
  {sc.oob!==false&&oob&&<><p className="dc-note">{oob.model.switch} + {oob.model.console}, one set per row at the row end.</p><table className="dc-table"><thead><tr><th>Row</th><th>Mgmt ports</th><th>OOB sw</th><th>Console</th><th>Longest</th></tr></thead><tbody>{oob.rows.map(r=><tr key={r.hallId+r.row}><td>{r.row}</td><td>{r.devices}</td><td>{r.oobSwitches}</td><td>{r.consoleServers}</td><td className={r.longestM>90?'bad':''}>{r.longestM} m</td></tr>)}</tbody></table></>}
  <h4>Cable schedule <small>{sched.rows.length} cables · TIA-606 labels</small> <button className="dcp-dl" onClick={download}>Download CSV</button></h4>
  {sched.rows.length>0&&<SearchBar value={cableQ} onChange={setCableQ} ariaLabel="Filter data center cable schedule" placeholder="Filter cable IDs, racks, ports or fiber types…" count={filteredCables.length} total={sched.rows.length} compact/>}
  <div className="dcp-totals">{sched.totals.map(t=><span key={t.kind}><b>{t.count}</b> {t.kind} · {t.metres} m</span>)}</div>
  <div className="dc-scroll"><table className="dc-table dc-fibre"><thead><tr><th>ID</th><th>Label A → B</th><th>Type</th><th>Len</th></tr></thead><tbody>{(showAll||cableQ.trim()?filteredCables:filteredCables.slice(0,25)).map(r=><tr key={r.id}><td>{r.id}</td><td>{r.labelA}<small>→ {r.labelB}</small></td><td>{r.type}<small>{r.connector}{r.fibres?` · ${r.fibres}f`:''}{r.polarity!=='—'?` · ${r.polarity}`:''}</small></td><td>{r.lengthM} m<small>{r.slackM?`slack ${r.slackM} m`:''}</small></td></tr>)}</tbody></table></div>
  {!cableQ.trim()&&filteredCables.length>25&&<button onClick={()=>setShowAll(x=>!x)}>{showAll?'Show fewer':`Show all ${filteredCables.length}`}</button>}
 </div>;
}

export function FacilityTab({board,siteId,model,onChange}:{board:Board;siteId:string;model:DcModel;onChange:Change}){
 const site=dcSite(board,siteId)!,f=facilityOf(site,model),sum=useMemo(()=>facilitySummary(board,siteId),[board,siteId]),lp=useMemo(()=>liquidPlan(board,siteId),[board,siteId]);
 const set=(fn:(x:typeof f)=>void,msg:string)=>onChange(setFacility(board,siteId,fn),msg);
 const tier=f.tier??'III',T=TIERS[tier];
 return <div className="dc-dash">
  <h4>Tier</h4>
  <div className="dcp-row"><span className="dc-seg">{(['I','II','III','IV'] as Tier[]).map(t=><button key={t} className={tier===t?'on':''} onClick={()=>onChange(applyTier(board,siteId,t),`${TIERS[t].label} (${TIERS[t].tia}): power ${TIERS[t].power}, cooling ${TIERS[t].cooling}, ${TIERS[t].entrances} entrance(s).`)}>Tier {t}</button>)}</span></div>
  <table className="dc-table"><tbody><tr><td>Rating</td><td>{T.label} · {T.tia}</td></tr><tr><td>Availability</td><td>{T.availability} (≈ {T.downtimeH} h/yr)</td></tr><tr><td>Defaults</td><td>Power {T.power} · generators {T.generators} · cooling {T.cooling} · {T.paths} path(s) · {T.entrances} entrance(s)</td></tr><tr><td>Design</td><td>{model.electrical.topology} power · {model.halls.reduce((a,h)=>a+h.crah.length,0)} CRAH · {f.entrances.length} entrance(s)</td></tr></tbody></table>
  <h4>Meet-me room &amp; entrances</h4>
  <table className="dc-table"><tbody>{sum?.entrances.map(e=><tr key={e.id}><td>{e.name}</td><td>{e.carriers.join(', ')}</td><td>{e.toMmrM} m to MMR</td></tr>)}
   <tr><td>Separation</td><td colSpan={2} className={(sum?.entranceSeparationM??0)<20&&f.entrances.length>1?'warn':''}>{f.entrances.length>1?`${sum?.entranceSeparationM} m (TIA-942: ≥ 20 m)`:'single entrance'}</td></tr>
   {model.mmr.carriers.map(cr=><tr key={cr.name}><td>Carrier</td><td>{cr.name} · {cr.demarc}</td><td>{cr.crossConnects} cross-connects</td></tr>)}</tbody></table>
  <h4>Grounding &amp; bonding <small>TIA-607</small></h4>
  <div className="dcp-checks"><span className={f.grounding.tmgb?'ok':'bad'}>TMGB {f.grounding.tmgb?'✓':'✕'}</span><span className={f.grounding.tgbs.length>=model.halls.length?'ok':'bad'}>TGB/SBB {f.grounding.tgbs.length}/{model.halls.length} halls</span>
   <label><input type="checkbox" checked={f.grounding.rackBonding} onChange={e=>set(x=>{x.grounding.rackBonding=e.target.checked;},e.target.checked?'Racks bonded to the mesh-BN.':'Rack bonding removed.')}/> Rack bonding (#6 AWG to MCBN)</label></div>
  <h4>Fire &amp; life safety</h4>
  <div className="dcp-row"><select value={f.fire.system} onChange={e=>set(x=>{x.fire.system=e.target.value as FireSystem;},`Fire suppression: ${FIRE_SYSTEMS[e.target.value as FireSystem].label}.`)}>{(Object.keys(FIRE_SYSTEMS) as FireSystem[]).map(k=><option key={k} value={k}>{FIRE_SYSTEMS[k].label}</option>)}</select>
   <label><input type="checkbox" checked={f.fire.vesda} onChange={e=>set(x=>{x.fire.vesda=e.target.checked;},e.target.checked?'VESDA aspirating detection added.':'VESDA removed.')}/> VESDA</label></div>
  <p className="dc-note">{FIRE_SYSTEMS[f.fire.system].notes}</p>
  <h4>Security</h4>
  <div className="dcp-row"><label><input type="checkbox" checked={f.security.mantrap} onChange={e=>set(x=>{x.security.mantrap=e.target.checked;},'Mantrap updated.')}/> Mantrap</label><label><input type="checkbox" checked={f.security.cctv} onChange={e=>set(x=>{x.security.cctv=e.target.checked;},'CCTV updated.')}/> CCTV</label>
   <label>Cage access <select value={f.security.cageAccess} onChange={e=>set(x=>{x.security.cageAccess=e.target.value as typeof x.security.cageAccess;},`Cage access: ${e.target.value}.`)}><option value="badge">Badge</option><option value="badge+pin">Badge + PIN</option><option value="badge+biometric">Badge + biometric</option></select></label></div>
  <p className="dc-note">Zones: {f.security.zones.join(' → ')}</p>
  <h4>Structure</h4>
  <div className="dcp-row"><label>Seismic zone <select value={f.seismic.zone} onChange={e=>set(x=>{x.seismic.zone=e.target.value as typeof x.seismic.zone;},`Seismic zone ${e.target.value}.`)}>{SEISMIC_ZONES.map(z=><option key={z} value={z}>{z}</option>)}</select></label><label><input type="checkbox" checked={f.seismic.bracing} onChange={e=>set(x=>{x.seismic.bracing=e.target.checked;},'Seismic bracing updated.')}/> Bracing / anchoring</label>
   <label>Floor rating <input type="number" min={500} max={5000} step={50} value={f.floorRatingKgM2??sum?.floor.ratingKgM2??2440} onChange={e=>set(x=>{x.floorRatingKgM2=+e.target.value;},`Floor rating ${e.target.value} kg/m².`)}/> kg/m²</label></div>
  <p className="dc-note">{model.halls.some(h=>h.raisedFloorMm)?`Raised floor ${model.halls.find(h=>h.raisedFloorMm)?.raisedFloorMm} mm`:'Slab on grade'} · heaviest rack {sum?.floor.maxKgM2} kg/m²</p>
  <h4>Lighting &amp; integration</h4>
  <div className="dcp-row"><label>Aisle <input type="number" min={100} max={1000} step={50} value={f.lighting.lux} onChange={e=>set(x=>{x.lighting.lux=+e.target.value;},`Aisle lighting ${e.target.value} lx.`)}/> lx</label><label><input type="checkbox" checked={f.lighting.occupancySensors} onChange={e=>set(x=>{x.lighting.occupancySensors=e.target.checked;},'Occupancy sensors updated.')}/> Occupancy sensors</label>
   <label><input type="checkbox" checked={f.bms} onChange={e=>set(x=>{x.bms=e.target.checked;},'BMS updated.')}/> BMS</label><label><input type="checkbox" checked={f.epms} onChange={e=>set(x=>{x.epms=e.target.checked;},'EPMS updated.')}/> EPMS</label></div>
  <details className="dcp-details"><summary>{sum?.bmsPoints.length} BMS / EPMS integration points</summary><ul>{sum?.bmsPoints.map(p=><li key={p}>{p}</li>)}</ul></details>
  {lp&&lp.racks.length>0&&<><h4>Liquid cooling <label className="dcp-inline"><input type="checkbox" checked={f.leakDetection} onChange={e=>set(x=>{x.leakDetection=e.target.checked;},e.target.checked?'Leak detection rope + rack drip-tray sensors added.':'Leak detection removed.')}/> leak detection</label></h4>
   <table className="dc-table"><tbody><tr><td>Heat split</td><td>{lp.totalLiquidKW} kW liquid · {lp.totalAirKW} kW air</td></tr><tr><td>TCS / FWS</td><td>supply {lp.tcsSupplyC} °C · FWS {lp.fwsSupplyC} °C · facility flow {lp.fwsFlowLpm.toLocaleString()} L/min</td></tr></tbody></table>
   <table className="dc-table"><thead><tr><th>CDU</th><th>Load</th><th>Flow</th><th>Racks</th></tr></thead><tbody>{lp.cdus.map(cd=><tr key={cd.id}><td>{labelOf(model,cd.id)}<small>{cd.model}</small></td><td className={cd.loadPct>100?'bad':cd.loadPct>80?'warn':''}>{cd.loadKW}/{cd.kW} kW</td><td>{cd.flowLpm}/{cd.flowMaxLpm} L/min</td><td>{cd.racks||'spare'}</td></tr>)}</tbody></table>
   <p className="dc-note">Per rack ≈ {lp.racks[0].flowLpm} L/min at ΔT 10 K ({lp.racks[0].supplyC}→{lp.racks[0].returnC} °C), {lp.racks[0].airKW} kW to air{lp.racks[0].rdhx?' (rear-door HX)':''}.</p>
   <button onClick={()=>onChange(withDc(board,siteId,m=>{for(const h of m.halls)for(const r of h.rows)for(const s of r.racks)if(s.cooling==='dlc')s.liquid={...s.liquid,rdhx:!lp.racks[0].rdhx};}),lp.racks[0].rdhx?'Rear-door HX removed from liquid racks.':'Rear-door HX added to liquid racks: residual air heat neutralised at the rack.')}>{lp.racks[0].rdhx?'Remove':'Add'} rear-door HX on liquid racks</button></>}
 </div>;
}
export {readDc};
