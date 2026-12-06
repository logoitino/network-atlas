import {useMemo,useState} from 'react';
import type {Board,Device} from '../board';
import type {NetRuntime} from '../net/types';
import {specFor,datasheetRows,checkLimits,featureSupport,compareSpecs} from '../specs/index';

/** Hosts, GPU trays and APs only show features that apply to an endpoint; routing/switching chips would be noise. Power and patch gear show none. */
const HOST_KINDS=new Set(['server','workstation','ap','phone']),HOST_FEATURES=['802.1X','MACsec','IPsec','PTP'];
const FEATURES=['OSPF','BGP','EIGRP','VRF','HSRP','VXLAN','MPLS','MACsec','802.1X','NAT','IPsec','PoE','Stacking','MLAG','NetFlow','PTP'];

/** Datasheet: the real specs, limits and licensed features of this model — and where this build is pushing them. */
export function DatasheetPanel({board,device,rt,catalog}:{board:Board;device:Device;rt?:NetRuntime;catalog:{key:string;label:string}[]}){
 const spec=useMemo(()=>{try{return specFor(device);}catch{return undefined;}},[device]);
 const rows=useMemo(()=>{try{return datasheetRows(device);}catch{return [];}},[device]);
 const lim=useMemo(()=>{try{return checkLimits(board,device,rt);}catch{return [];}},[board,device,rt]);
 const [open,setOpen]=useState<string>(''),[cmp,setCmp]=useState<string>('');
 const cmpRows=useMemo(()=>{if(!cmp||!device.modelKey)return null;try{return compareSpecs([device.reference??device.modelKey,cmp]).rows;}catch{return null;}},[cmp,device.modelKey,device.reference]);
 if(!spec)return <p className="fine">No datasheet modelled for this device yet.</p>;
 const s=spec as {vendor?:string;model?:string;source?:{title?:string;url?:string;date?:string};confidence?:string};
 return <section className="datasheet" aria-label="Datasheet">
  <header className="ds-head"><div><strong>{s.vendor} {s.model}</strong>{s.confidence==='approx'&&<span className="ds-approx" title="Some values are approximations where no public datasheet figure was available">approx.</span>}</div>
   {s.source?.title&&<small>Source: {s.source.url?<a href={s.source.url} target="_blank" rel="noreferrer">{s.source.title}</a>:s.source.title}{s.source.date?` (${s.source.date})`:''}</small>}</header>
  {lim.length>0&&<ul className="findings ds-lim">{lim.map(l=><li key={l.id} className={l.severity==='critical'?'sev-err':l.severity==='warning'?'sev-warn':'sev-tip'}><div className="f-head"><span className="f-sev">{l.severity==='critical'?'Over limit':l.severity==='warning'?'Near limit':'Note'}</span><span className="f-title">{l.title}</span><span className="f-area">{l.actual} / {l.limit}</span></div><div className="f-body"><p>{l.detail}</p>{l.fix&&<p className="f-learn">➜ {l.fix}</p>}</div></li>)}</ul>}
  {(device.kind==='switch'||device.kind==='router'||device.kind==='firewall'||HOST_KINDS.has(device.kind))&&<div className="ds-feat" role="list" aria-label="Feature support">{(HOST_KINDS.has(device.kind)?HOST_FEATURES:FEATURES).map(f=>{let r:{supported:boolean;licence?:string;note?:string};try{r=featureSupport(device,f);}catch{r={supported:false,note:'unknown'};}
   return <span key={f} role="listitem" className={`ds-chip ${r.supported?(r.licence?'lic':'yes'):'no'}`} title={[r.licence?`Requires ${r.licence}`:'',r.note??''].filter(Boolean).join(' · ')||(r.supported?'Supported':'Not supported')}>{r.supported?(r.licence?'◐':'✓'):'✕'} {f}</span>;})}</div>}
  {rows.map(sec=><details key={sec.section} className="ds-sec" open={open===sec.section||sec.section===rows[0]?.section} onToggle={e=>{if((e.target as HTMLDetailsElement).open)setOpen(sec.section);}}><summary>{sec.section}</summary>
   <table className="cfg-table"><tbody>{sec.rows.map(([k,v],i)=><tr key={i}><th>{k}</th><td>{v}</td></tr>)}</tbody></table></details>)}
  <div className="ds-cmp"><label><span>Compare with</span><select value={cmp} onChange={e=>setCmp(e.target.value)}><option value="">Choose a model…</option>{catalog.filter(c=>c.key!==device.modelKey).map(c=><option key={c.key} value={c.key}>{c.label}</option>)}</select></label>
   {cmpRows&&<table className="cfg-table ds-cmp-t"><tbody>{cmpRows.map((r,i)=><tr key={i} className={r.values[0]!==r.values[1]?'diff':''}><th>{r.label}</th><td>{r.values[0]}</td><td>{r.values[1]}</td></tr>)}</tbody></table>}</div>
 </section>;
}
