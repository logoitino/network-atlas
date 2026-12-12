/* Field test instruments for the Toolbox: one component per instrument over the pure functions in src/tools/instruments.
   Every component takes the same props, acts on the selected cable (or port), and labels its result as simulated. */
import {useMemo,useState,type ReactNode} from 'react';
import {portTitle} from '../../portNames';
import type {Board,Cable,Endpoint} from '../../board';
import * as I from '../../tools/instruments';
import {INSTRUMENT_GUIDE,suggestInstrumentTargets} from '../../tools/instrumentSuggestions';
import {copperCategory,type CopperCat} from '../../linkRate';
import './instruments.css';

export type InstrumentProps={board:Board;/** cable the tool is attached to; without it the tool shows a picker */cableId?:string;/** port / jack for port tools (tone, power meter) */endpoint?:Endpoint;
 /** board edits (crimp, label print); msg is a one-line status */onBoard?:(next:Board,msg:string)=>void;onClose?:()=>void};

/** People pick ports by the names the CLI and faceplate use (Te1/1/1, Gi1/0/3, ens1f0), never internal slot ids. */
const portName=(b:Board,dev:string,port:string)=>{const d=b.devices.find(x=>x.id===dev);return d?portTitle(d,port):port;};
const cableName=(b:Board,c:Cable)=>`${portName(b,c.a.device,c.a.port)} ↔ ${portName(b,c.b.device,c.b.port)}`;
function Shell({title,icon,children,onClose,verdict}:{title:string;icon:string;children:ReactNode;onClose?:()=>void;verdict?:{text:string;tone:'pass'|'warn'|'fail'}}){
 return <section className="instr" aria-label={title}>
  <header className="instr-head"><span className="instr-icon" aria-hidden>{icon}</span><h4>{title}</h4>{verdict&&<b className={`instr-verdict ${verdict.tone}`}>{verdict.text}</b>}{onClose&&<button className="instr-x" aria-label="Close" onClick={onClose}>×</button>}</header>
  <div className="instr-body">{children}</div>
  <footer className="instr-sim">{I.SIMULATED}</footer>
 </section>;
}
function CablePick({board,value,onChange,filter,label,toolId,media}:{board:Board;value?:string;onChange:(id:string)=>void;filter:(c:Cable)=>boolean;label:string;toolId?:string;media?:'copper'|'fiber'|'any'}){
 const list=board.cables.filter(filter);
 const tips=useMemo(()=>suggestInstrumentTargets(board,media??'any',4),[board,media]);
 const guide=toolId?INSTRUMENT_GUIDE[toolId]?.where:undefined;
 return <div className="instr-pick-wrap">
  <label className="instr-pick">{label}<select value={value??''} onChange={e=>onChange(e.target.value)}><option value="" disabled>Choose a cable…</option>{list.map(c=><option key={c.id} value={c.id}>{c.label?`${c.label} — `:''}{cableName(board,c)}</option>)}</select>{!list.length&&<small>No suitable {media==='fiber'?'fiber':media==='copper'?'copper':''} cable on this board yet.</small>}</label>
  {guide&&<p className="instr-guide"><b>Where to use:</b> {guide}</p>}
  {tips.length>0&&<div className="instr-sugg" aria-label="Suggested cables to test">
   <small>Suggested on this map:</small>
   <div className="instr-sugg-list">{tips.map(t=><button key={t.cableId} type="button" className={`instr-sugg-btn tone-${t.tone}${value===t.cableId?' on':''}`} onClick={()=>onChange(t.cableId)} title={t.reason}><span className="instr-sugg-badge">{t.badge}</span> {t.label}</button>)}</div>
  </div>}
 </div>;
}
const isCopper=(c:Cable)=>Boolean(copperCategory(c.type,c.media));
const isFibre=(c:Cable)=>Boolean(I.fibreKindOf(c));
function useCable(p:InstrumentProps,filter:(c:Cable)=>boolean){const [id,setId]=useState(p.cableId&&p.board.cables.some(c=>c.id===p.cableId&&filter(c))?p.cableId:undefined);return [id,setId] as const;}

// ───────────────────────────────────────── copper certifier
export function CableCertifier(p:InstrumentProps){
 const [id,setId]=useCable(p,isCopper),[limit,setLimit]=useState<'auto'|I.CertLimit>('auto'),[cat,setCat]=useState<'auto'|CopperCat>('auto'),[run,setRun]=useState(0);
 const r=useMemo(()=>id&&run?I.certifyCopper(p.board,id,{...(limit!=='auto'?{limit}:{}),...(cat!=='auto'?{category:cat}:{})}):undefined,[p.board,id,limit,cat,run]);
 return <Shell title="Cable certifier" icon="✓" onClose={p.onClose} verdict={r?{text:r.verdict,tone:r.verdict.startsWith('PASS')?(r.verdict==='PASS'?'pass':'warn'):'fail'}:undefined}>
  <CablePick board={p.board} value={id} onChange={x=>{setId(x);setRun(0);}} filter={isCopper} label="Copper run" toolId="certifier" media="copper"/>
  <div className="instr-row"><label>Limit<select value={limit} onChange={e=>setLimit(e.target.value as typeof limit)}><option value="auto">Auto (Perm. Link through a panel, else Channel)</option><option value="permanent">Permanent Link</option><option value="channel">Channel</option></select></label>
   <label>Category<select value={cat} onChange={e=>setCat(e.target.value as typeof cat)}><option value="auto">Cable's own</option><option value="cat5e">Cat5e</option><option value="cat6">Cat6</option><option value="cat6a">Cat6A</option><option value="cat8">Cat8</option></select></label>
   <button className="instr-go" disabled={!id} onClick={()=>setRun(n=>n+1)}>Autotest</button></div>
  {r&&<>
   <p className="instr-meta">{r.standard} · {r.cable} · {r.lengthM} m</p>
   <WiremapView w={r.wiremap}/>
   <table className="instr-table"><thead><tr><th>Test</th><th>Measured</th><th>Limit</th><th>Margin</th><th/></tr></thead><tbody>
    {r.tests.map(t=><tr key={t.name} className={t.pass?'':'bad'}><td>{t.name}{t.note&&<small>{t.note}</small>}</td><td>{t.measured}</td><td>{t.limit}</td><td>{t.marginDb!==undefined?`${t.marginDb} dB`:''}</td><td>{t.pass?(t.marginal?'✓*':'✓'):(t.marginal?'✗*':'✗')}</td></tr>)}
   </tbody></table>
   <ul className="instr-notes">{r.notes.map(n=><li key={n}>{n}</li>)}</ul></>}
 </Shell>;
}
function WiremapView({w}:{w:I.Wiremap}){
 return <div className="instr-wiremap" aria-label="Wiremap">
  <div className="wm-grid">{w.pins.map(p=><div key={p.pinA} className={`wm-pin${p.pinB===null?' open':p.short?' short':p.pinB!==p.pinA?' cross':''}`}><span>{p.pinA}</span><i/><span>{p.pinB??'—'}</span></div>)}</div>
  <p className={w.ok?'ok':'bad'}>{w.summary}</p>
  {w.faults.map((f,i)=><p key={i} className="wm-fault">{f.text}</p>)}
 </div>;
}

// ───────────────────────────────────────── crimp / punch-down
export function CrimpTool(p:InstrumentProps){
 const [id,setId]=useCable(p,isCopper),[end,setEnd]=useState<'a'|'b'>('a'),[scheme,setScheme]=useState<'T568A'|'T568B'>('T568B'),[mistake,setMistake]=useState<I.CrimpMistake>('none'),[msg,setMsg]=useState('');
 const c=p.board.cables.find(x=>x.id===id),ends=c?[c.a,c.b].map(e=>p.board.devices.find(d=>d.id===e.device)):[];
 const preview=c?I.wiremapOf([end==='a'?{scheme,...(mistake!=='none'&&mistake!=='untwisted'?{fault:mistake,pair:mistake==='split'?3:mistake==='reversed'?2:mistake==='open'?4:1}:{}),...(mistake==='untwisted'?{untwistMm:25}:{})} as never:I.wireEndOf(c,'a'),end==='b'?{scheme,...(mistake!=='none'&&mistake!=='untwisted'?{fault:mistake,pair:mistake==='split'?3:mistake==='reversed'?2:mistake==='open'?4:1}:{}),...(mistake==='untwisted'?{untwistMm:25}:{})} as never:I.wireEndOf(c,'b')]):undefined;
 return <Shell title="Crimp & punch-down" icon="✂" onClose={p.onClose}>
  <CablePick board={p.board} value={id} onChange={setId} filter={isCopper} label="Cable" toolId="crimp" media="copper"/>
  {c&&<><div className="instr-row"><label>End<select value={end} onChange={e=>setEnd(e.target.value as 'a'|'b')}><option value="a">A · {portName(p.board,c.a.device,c.a.port)}{ends[0]?.kind==='patch'?' (punch-down)':' (RJ-45 crimp)'}</option><option value="b">B · {portName(p.board,c.b.device,c.b.port)}{ends[1]?.kind==='patch'?' (punch-down)':' (RJ-45 crimp)'}</option></select></label>
   <label>Scheme<select value={scheme} onChange={e=>setScheme(e.target.value as 'T568A'|'T568B')}><option>T568B</option><option>T568A</option></select></label>
   <label>Workmanship<select value={mistake} onChange={e=>setMistake(e.target.value as I.CrimpMistake)}><option value="none">Clean termination</option><option value="untwisted">Untwisted 25 mm (&gt; 13 mm)</option><option value="split">Split pair (3/6 on two pairs)</option><option value="reversed">Reversed pair 1/2</option><option value="open">Open pair 7/8 (not seated)</option><option value="short">Short on pair 4/5</option></select></label></div>
   <p className="instr-meta">Colour order {scheme}: {scheme==='T568B'?'W-O, O, W-G, B, W-B, G, W-Br, Br':'W-G, G, W-O, B, W-B, O, W-Br, Br'}</p>
   {preview&&<WiremapView w={preview}/>}
   <button className="instr-go" onClick={()=>{const r=I.terminate(p.board,c.id,end,{scheme,mistake});setMsg(r.reason);if(r.board)p.onBoard?.(r.board,r.reason);}}>Terminate</button>{msg&&<p className="instr-msg">{msg}</p>}</>}
 </Shell>;
}

// ───────────────────────────────────────── tone & probe
export function ToneProbe(p:InstrumentProps){
 const jacks=p.board.devices.flatMap(d=>p.board.cables.filter(isCopper).flatMap(c=>[c.a,c.b].filter(e=>e.device===d.id).map(e=>({e,label:portName(p.board,d.id,e.port)}))));
 const [src,setSrc]=useState<string>(p.endpoint?`${p.endpoint.device}|${p.endpoint.port}`:''),[probe,setProbe]=useState('');
 const se=src?{device:src.split('|')[0],port:src.split('|')[1]}:undefined,r=se?I.traceTone(p.board,se):undefined;
 const pe=probe?{device:probe.split('|')[0],port:probe.split('|')[1]}:undefined,level=se&&pe?I.probeAt(p.board,se,pe):undefined;
 const allPorts=p.board.devices.flatMap(d=>[...new Set(p.board.cables.flatMap(c=>[c.a,c.b]).filter(e=>e.device===d.id).map(e=>e.port))].map(port=>({v:`${d.id}|${port}`,label:portName(p.board,d.id,port)})));
 return <Shell title="Tone & probe" icon="♪" onClose={p.onClose} verdict={r?{text:r.found?'Tone traced':'No tone',tone:r.found?'pass':'warn'}:undefined}>
  <p className="instr-guide"><b>Where to use:</b> {INSTRUMENT_GUIDE.tone.where}</p>
  <label className="instr-pick">Tone generator on<select value={src} onChange={e=>setSrc(e.target.value)}><option value="" disabled>Choose a jack…</option>{jacks.map(j=><option key={`${j.e.device}|${j.e.port}`} value={`${j.e.device}|${j.e.port}`}>{j.label}</option>)}</select></label>
  {r&&<><p className="instr-meta">{r.note}</p>{r.path.length>0&&<ol className="instr-notes">{r.path.map(x=><li key={x}>{x}</li>)}</ol>}
   <label className="instr-pick">Probe at<select value={probe} onChange={e=>setProbe(e.target.value)}><option value="">Touch a jack…</option>{allPorts.map(x=><option key={x.v} value={x.v}>{x.label}</option>)}</select></label>
   {level&&<p className={`instr-tone ${level}`} aria-live="polite">{level==='loud'?'🔊 Loud tone — this is the cable':level==='faint'?'🔉 Faint — a neighbouring jack (crosstalk bleed)':'🔇 Silent'}</p>}</>}
 </Shell>;
}

// ───────────────────────────────────────── light source + power meter
export function FiberLightMeter(p:InstrumentProps){
 const [id,setId]=useCable(p,isFibre),[nm,setNm]=useState<number|undefined>(),[run,setRun]=useState(0);
 const c=p.board.cables.find(x=>x.id===id),kind=c?I.fibreKindOf(c):undefined,r=id&&run?I.oltsTest(p.board,id,nm):undefined;
 const live=p.endpoint?I.powerMeter(p.board,p.endpoint):c?I.powerMeter(p.board,c.b):undefined;
 return <Shell title="Light source & power meter" icon="◉" onClose={p.onClose} verdict={r?{text:r.pass?`PASS ${r.marginDb} dB margin`:'FAIL',tone:r.pass?'pass':'fail'}:undefined}>
  <CablePick board={p.board} value={id} onChange={x=>{setId(x);setRun(0);}} filter={isFibre} label="Fibre run" toolId="olts" media="fiber"/>
  {kind&&<div className="instr-row"><label>Wavelength<select value={nm??I.WAVELENGTHS[kind][0]} onChange={e=>setNm(Number(e.target.value))}>{I.WAVELENGTHS[kind].map(w=><option key={w} value={w}>{w} nm</option>)}</select></label><button className="instr-go" onClick={()=>setRun(n=>n+1)}>Measure loss</button></div>}
  {r&&<><p className="instr-big">{r.lossDb} dB <small>loss @ {r.wavelengthNm} nm · allowed {r.allowedDb} dB · {r.lengthM} m</small></p>
   {r.app&&<p className="instr-meta">Application {r.app.standard}: channel budget {r.app.budgetDb} dB — {r.app.pass?'within':'exceeded'}.</p>}
   <table className="instr-table"><tbody>{r.items.map((x,i)=><tr key={i}><td>{x.label}</td><td>{x.db} dB</td></tr>)}</tbody></table>
   <ul className="instr-notes">{r.notes.map(n=><li key={n}>{n}</li>)}</ul></>}
  {live&&<p className="instr-meta"><b>Power meter (live port):</b> {live.dbm} dBm — {live.status}. {live.note}</p>}
 </Shell>;
}

// ───────────────────────────────────────── VFL
export function VisualFaultLocator(p:InstrumentProps){
 const [id,setId]=useCable(p,isFibre),r=id?I.vflInspect(p.board,id):undefined;
 return <Shell title="Visual fault locator (650 nm)" icon="✦" onClose={p.onClose} verdict={r?{text:r.exitsFarEnd?(r.glows.length?'Light leaks':'Continuity OK'):'No light at far end',tone:r.exitsFarEnd?(r.glows.length?'warn':'pass'):'fail'}:undefined}>
  <CablePick board={p.board} value={id} onChange={setId} filter={isFibre} label="Fibre" toolId="vfl" media="fiber"/>
  {r&&<><p className="instr-meta">{r.note}</p>{r.glows.length>0&&<ul className="instr-glows">{r.glows.map((g,i)=><li key={i} className={g.kind.replace(' ','-')}><i/>{g.kind}: {g.where}</li>)}</ul>}</>}
 </Shell>;
}

// ───────────────────────────────────────── OTDR
export function OtdrTrace(p:InstrumentProps){
 const [id,setId]=useCable(p,isFibre),[nm,setNm]=useState<number|undefined>();
 const c=p.board.cables.find(x=>x.id===id),kind=c?I.fibreKindOf(c):undefined,r=id?I.otdrTrace(p.board,id,{...(nm?{nm}:{})}):undefined;
 const W=420,H=150,maxX=r?Math.max(...r.trace.map(t=>t[0])):1,minY=r?Math.min(-36,...r.trace.map(t=>t[1])):-36;
 const sx=(x:number)=>8+x/maxX*(W-16),sy=(y:number)=>8+(y/minY)*(H-24);
 return <Shell title="OTDR" icon="⌁" onClose={p.onClose} verdict={r?{text:r.events.every(e=>e.pass)?'All events pass':'Event fails',tone:r.events.every(e=>e.pass)?'pass':'fail'}:undefined}>
  <CablePick board={p.board} value={id} onChange={setId} filter={isFibre} label="Fibre" toolId="otdr" media="fiber"/>
  {kind&&<label className="instr-pick">Wavelength<select value={nm??I.WAVELENGTHS[kind][0]} onChange={e=>setNm(Number(e.target.value))}>{I.WAVELENGTHS[kind].map(w=><option key={w} value={w}>{w} nm</option>)}</select></label>}
  {r&&<><svg className="instr-trace" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`OTDR trace at ${r.wavelengthNm} nm`}>
    <polyline fill="none" stroke="currentColor" strokeWidth="1.4" points={r.trace.map(([x,y])=>`${sx(x).toFixed(1)},${sy(y).toFixed(1)}`).join(' ')}/>
    {r.events.map((e,i)=><g key={i}><line x1={sx(e.distanceM)} x2={sx(e.distanceM)} y1={H-14} y2={8} className={e.pass?'ev ok':'ev bad'}/><text x={sx(e.distanceM)+2} y={H-4} className="ev-n">{i+1}</text></g>)}
   </svg>
   <table className="instr-table"><thead><tr><th>#</th><th>Distance</th><th>Event</th><th>Loss</th><th>Refl.</th><th/></tr></thead><tbody>{r.events.map((e,i)=><tr key={i} className={e.pass?'':'bad'}><td>{i+1}</td><td>{e.distanceM} m</td><td>{e.kind} — {e.where}</td><td>{e.lossDb} dB</td><td>{e.reflectanceDb!==undefined?`${e.reflectanceDb} dB`:'—'}</td><td>{e.pass?'✓':'✗'}</td></tr>)}</tbody></table>
   <p className="instr-meta">Run {r.lengthM} m · total {r.totalLossDb} dB @ {r.wavelengthNm} nm · event dead zone {r.deadZoneM} m</p>
   <ul className="instr-notes">{r.notes.map(n=><li key={n}>{n}</li>)}</ul></>}
 </Shell>;
}

// ───────────────────────────────────────── label maker
export function LabelMaker(p:InstrumentProps){
 const [only,setOnly]=useState(Boolean(p.cableId)),ids=only&&p.cableId?[p.cableId]:undefined,prev=I.previewLabels(p.board,ids).labels;
 return <Shell title="Label maker (TIA-606-C)" icon="#" onClose={p.onClose}>
  {p.cableId&&<label className="instr-check"><input type="checkbox" checked={only} onChange={e=>setOnly(e.target.checked)}/> Only the selected cable</label>}
  {/* v36.2 (UX): each label shows its TIA-606 code; the full end (device, port, rack, U) is in the tooltip and the line under it */}
  <ul className="instr-labels">{prev.slice(0,40).map(l=>{const c=p.board.cables.find(x=>x.id===l.cableId);const end=(e?:Endpoint)=>{if(!e)return '';const d=p.board.devices.find(x=>x.id===e.device);const r=d?.rack?p.board.racks.find(x=>x.id===d.rack):undefined;return `${portName(p.board,e.device,e.port)}${r?` · ${r.name}${d?.unit?` U${d.unit}`:''}`:''}`;};const fa=end(c?.a),fb=end(c?.b);
   return <li key={l.cableId}><span className="tag" title={`A-end label — ${fa}`}>{l.text}</span><span className="tag" title={`B-end label — ${fb}`}>{l.text}</span>{l.existing&&<small>printed</small>}<small className="instr-label-full">{fa} ↔ {fb}</small></li>;})}</ul>
  <p className="instr-meta">Both labels carry the full near / far identifier, each within 300 mm of its termination (TIA-606-C).</p>
  <button className="instr-go" disabled={!prev.some(l=>!l.existing)} onClick={()=>{const r=I.printLabels(p.board,ids);p.onBoard?.(r.board,`Printed ${r.printed} cable label pair${r.printed===1?'':'s'}.`);}}>Print &amp; apply</button>
 </Shell>;
}

/** Toolbox registry: id, title and component for each instrument (UX mounts these). */
export const INSTRUMENTS=[
 {id:'certifier',title:'Cable certifier',media:'copper',Component:CableCertifier},
 {id:'crimp',title:'Crimp & punch-down',media:'copper',Component:CrimpTool},
 {id:'tone',title:'Tone & probe',media:'copper',Component:ToneProbe},
 {id:'olts',title:'Light source & power meter',media:'fiber',Component:FiberLightMeter},
 {id:'vfl',title:'Visual fault locator',media:'fiber',Component:VisualFaultLocator},
 {id:'otdr',title:'OTDR',media:'fiber',Component:OtdrTrace},
 {id:'labels',title:'Label maker',media:'any',Component:LabelMaker},
] as const;
