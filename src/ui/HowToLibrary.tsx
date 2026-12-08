import {useMemo,useState} from 'react';
import {howToCards,filterCards,HOWTO_VENDORS,HOWTO_VARIANTS,variantFor,type HowToLevel,type HowToCategory,type HowToCard,type HowToVendor} from '../learn/howtos';
import './howto-library.css';

const LEVELS:{v:HowToLevel|'';l:string}[]=[{v:'',l:'All levels'},{v:'beginner',l:'Beginner'},{v:'intermediate',l:'Intermediate'},{v:'expert',l:'Expert'}];
const CATS:(HowToCategory|'')[]=['','Home & office','WAN & sites','Applications','Data center'];
/** Learn ▾ ▸ How-to guides: scenario guides that build a complete, configured network from catalog hardware (v38).
    Filters by level, vendor and scenario category; "Start" plans the scenario as an unconfigured build and opens its guide. */
export function HowToLibrary({onStart,onStartDc,onClose}:{onStart:(id:HowToCard['id'],mode:'simple'|'expert',vendor?:HowToVendor)=>void;onStartDc?:(mode:'simple'|'expert')=>void;onClose:()=>void}){
 const cards=useMemo(()=>howToCards(),[]);
 const [pick,setPick]=useState<Record<string,HowToVendor>>({});
 const [level,setLevel]=useState<HowToLevel|''>(''),[vendor,setVendor]=useState(''),[cat,setCat]=useState<HowToCategory|''>(''),[q,setQ]=useState(''),[mode,setMode]=useState<'simple'|'expert'>('simple');
 const shown=filterCards(cards,{level,vendor,category:cat,q});
 return <section className="howto-lib" aria-label="How-to guides">
  <header><h3>How-to guides</h3><p className="fine">Build a complete network for a real situation — every device racked, cabled, powered and configured, step by step.</p>
   <button className="howto-close" onClick={onClose} aria-label="Close how-to guides">×</button></header>
  <div className="howto-filters" role="group" aria-label="Filters">
   <input type="search" placeholder="Search guides…" aria-label="Search guides" value={q} onChange={e=>setQ(e.target.value)}/>
   <select aria-label="Level" value={level} onChange={e=>setLevel(e.target.value as HowToLevel|'')}>{LEVELS.map(x=><option key={x.v} value={x.v}>{x.l}</option>)}</select>
   <select aria-label="Vendor" value={vendor} onChange={e=>setVendor(e.target.value)}><option value="">All vendors</option>{HOWTO_VENDORS.map(v=><option key={v}>{v}</option>)}</select>
   <select aria-label="Scenario" value={cat} onChange={e=>setCat(e.target.value as HowToCategory|'')}>{CATS.map(c=><option key={c} value={c}>{c||'All scenarios'}</option>)}</select>
   <label className="howto-mode" title="Simple hides optional pro-install steps; Expert shows every step and parameter"><input type="checkbox" checked={mode==='expert'} onChange={e=>setMode(e.target.checked?'expert':'simple')}/> Expert mode</label>
  </div>
  <ul className="howto-cards">
   {onStartDc&&(!cat||cat==='Data center')&&(!level||level==='expert'||level==='intermediate')&&(!q||/data|center|build|tier|power|cool/i.test(q))&&!vendor&&<li className="howto-card is-dc">
    <div className="howto-top"><strong>Build a data center</strong><span className="howto-level lvl-intermediate">Simple or expert</span></div>
    <p>From site selection to handover: spaces (ER, MMR, MDA, HDA, EDA), structure, power, cooling, fire, security, network, bring-up, commissioning L1–L5 and the design package.</p>
    <p className="fine">Data center · {mode==='expert'?'≈ 70 steps':'≈ 18 steps'}</p>
    <button className="primary" onClick={()=>onStartDc(mode)}>Start</button></li>}
   {shown.map(c=><li key={c.id} className="howto-card">
    <div className="howto-top"><strong>{c.title}</strong><span className={`howto-level lvl-${c.level}`}>{c.level[0].toUpperCase()+c.level.slice(1)}</span></div>
    <p>{c.goal}</p>
    <ul className="howto-teaches">{c.teaches.slice(0,4).map(t=><li key={t}>{t}</li>)}</ul>
    <p className="fine">{c.category} · {c.vendors.join(', ')} · ~{c.minutes} min{c.realGear?` · ${c.realGear} real-gear step${c.realGear>1?'s':''}`:''}</p>
    {HOWTO_VARIANTS[c.id]&&(()=>{const v=pick[c.id]??variantFor(c.id,vendor)??HOWTO_VARIANTS[c.id]![0].vendor;return <label className="howto-variant">Build it with <select aria-label={`${c.title}: vendor`} value={v} onChange={e=>setPick({...pick,[c.id]:e.target.value as HowToVendor})}>{HOWTO_VARIANTS[c.id]!.map(x=><option key={x.vendor} value={x.vendor}>{x.label}</option>)}</select></label>;})()}
    <button className="primary" onClick={()=>onStart(c.id,mode,HOWTO_VARIANTS[c.id]?(pick[c.id]??variantFor(c.id,vendor)??HOWTO_VARIANTS[c.id]![0].vendor):undefined)} aria-label={`Start ${c.title}`}>Start</button></li>)}
   {!shown.length&&<li className="howto-empty">No guide matches these filters.</li>}
  </ul>
 </section>;
}
