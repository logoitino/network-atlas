import {useMemo,useState} from 'react';
import {howToCards,filterCards,HOWTO_VENDORS,HOWTO_VARIANTS,variantFor,type HowToLevel,type HowToCategory,type HowToCard,type HowToVendor} from '../learn/howtos.ts';
import {PLACES} from '../places/specs.ts';
import type {PlaceId} from '../places/types.ts';
import './howto-library.css';

const LEVELS:{v:HowToLevel|'';l:string}[]=[{v:'',l:'All levels'},{v:'beginner',l:'Beginner'},{v:'intermediate',l:'Intermediate'},{v:'expert',l:'Expert'}];
type CatFilter=HowToCategory|''|'3D Buildings';
const CATS:{v:CatFilter;l:string}[]=[{v:'',l:'All scenarios'},{v:'3D Buildings',l:'3D Buildings (Bank, Hospital, Airport)'},{v:'Home & office',l:'Home & office'},{v:'WAN & sites',l:'WAN & sites'},{v:'Applications',l:'Applications'},{v:'Data center',l:'Data center'}];

/** Learn ▾ ▸ Real-world builds & how-to guides (v38, unified v78):
    Combines 3D Real Places (Build from scratch + Quick tour) with all 17 multi-vendor architecture builds. */
export function HowToLibrary({onStart,onStartPlace,onStartDc,onClose}:{
 onStart:(id:HowToCard['id'],mode:'simple'|'expert',vendor?:HowToVendor)=>void;
 onStartPlace?:(id:PlaceId,handsOn:boolean)=>void;
 onStartDc?:(mode:'simple'|'expert')=>void;
 onClose:()=>void;
}){
 const cards=useMemo(()=>howToCards(),[]);
 const [pick,setPick]=useState<Record<string,HowToVendor>>({});
 const [level,setLevel]=useState<HowToLevel|''>(''),[vendor,setVendor]=useState(''),[cat,setCat]=useState<CatFilter>(''),[q,setQ]=useState(''),[mode,setMode]=useState<'simple'|'expert'>('simple');
 const FEATURED:Record<string,number>={'remote-ring':0,'sdwan-branch':1};
 const shown=useMemo(()=>{
  if(cat==='3D Buildings')return [];
  const list=filterCards(cards,{level,vendor,category:cat,q});
  return [...list].sort((a,b)=>(FEATURED[a.id]??99)-(FEATURED[b.id]??99));
 },[cards,level,vendor,cat,q]);
 const placesShown=useMemo(()=>{
  if(!onStartPlace)return [];
  if(cat&&cat!=='3D Buildings')return [];
  if(level&&level!=='intermediate')return [];
  if(vendor&&!/cisco/i.test(vendor))return [];
  const qq=q.trim().toLowerCase();
  return PLACES.filter(p=>!qq||`${p.title} ${p.site.name} ${p.blurb} ${p.learn.join(' ')}`.toLowerCase().includes(qq));
 },[onStartPlace,cat,level,vendor,q]);

 return <section className="howto-lib" aria-label="How-to guides">
  <header><h3>Real-world builds &amp; how-to guides</h3><p className="fine">Build real networks from scratch for muscle memory—configure the first switch by hand, clone &amp; tweak onto the rest, and inspect every device’s full explained command set.</p>
   <button className="howto-close" onClick={onClose} aria-label="Close how-to guides">×</button></header>
  <div className="howto-filters" role="group" aria-label="Filters">
   <input type="search" placeholder="Search builds (bank, airport, ring, SD-WAN, BGP…)" aria-label="Search guides" value={q} onChange={e=>setQ(e.target.value)}/>
   <select aria-label="Level" value={level} onChange={e=>setLevel(e.target.value as HowToLevel|'')}>{LEVELS.map(x=><option key={x.v} value={x.v}>{x.l}</option>)}</select>
   <select aria-label="Vendor" value={vendor} onChange={e=>setVendor(e.target.value)}><option value="">All vendors</option>{HOWTO_VENDORS.map(v=><option key={v}>{v}</option>)}</select>
   <select aria-label="Scenario" value={cat} onChange={e=>setCat(e.target.value as CatFilter)}>{CATS.map(c=><option key={c.v} value={c.v}>{c.l}</option>)}</select>
   <label className="howto-mode" title="Simple hides optional pro-install steps; Expert shows every step and parameter"><input type="checkbox" checked={mode==='expert'} onChange={e=>setMode(e.target.checked?'expert':'simple')}/> Expert mode</label>
  </div>
  <ul className="howto-cards">
   {placesShown.map(p=><li key={`place-${p.id}`} className="howto-card is-place">
    <div className="howto-top"><strong>{p.title}</strong><span className="howto-level lvl-place">3D Building · Hands-on</span></div>
    <p>{p.blurb}</p>
    <ul className="howto-teaches">{p.learn.slice(0,4).map(t=><li key={t}>{t}</li>)}</ul>
    <p className="fine">{p.site.floors} floors · {p.rooms.length} rooms · {p.vlans.length} VLANs · Cisco IOS-XE · Full CLI + Clone &amp; tweak</p>
    <div className="howto-card-acts">
     <button type="button" className="primary" onClick={()=>onStartPlace!(p.id,true)} aria-label={`Build ${p.site.name} from scratch`}>Build from scratch</button>
     <button type="button" onClick={()=>onStartPlace!(p.id,false)} aria-label={`Quick tour ${p.site.name}`}>Quick tour</button>
    </div>
   </li>)}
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
   {!shown.length&&!placesShown.length&&<li className="howto-empty">No guide matches these filters.</li>}
  </ul>
 </section>;
}
