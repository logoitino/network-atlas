import {useState} from 'react';
import {BOOTCAMP_TRACKS,bootcampTrack} from '../bootcamp/tracks.ts';
import type {BootcampBoardState,BootcampBrand,BootcampTrackId} from '../bootcamp/types.ts';
import './bootcamp.css';

const BRANDS:{v:BootcampBrand|'';l:string}[]=[
 {v:'',l:'All brands'},
 {v:'cisco',l:'Cisco (CCNA)'},
 {v:'arista',l:'Arista (ACE-A)'},
 {v:'juniper',l:'Juniper (JNCIA)'},
 {v:'aruba',l:'HPE Aruba (ACSA)'},
];

/** Learn ▾ ▸ Live Bootcamp Bench (v80):
    Choose a certification brand track (Cisco CCNA, Arista ACE-A, Juniper JNCIA-Junos, HPE Aruba ACSA).
    Every track puts one persistent enterprise rack in front of the learner and teaches each fundamental step by step. */
export function BootcampLobby({activeBootcamp,onResume,onStart,onClose}:{
 activeBootcamp?:BootcampBoardState;
 onResume?:()=>void;
 onStart:(trackId:BootcampTrackId,startModuleIdx:number)=>void;
 onClose:()=>void;
}){
 const [brand,setBrand]=useState<BootcampBrand|''>('');
 const [startMod,setStartMod]=useState<Record<string,number>>({});
 const shown=BOOTCAMP_TRACKS.filter(t=>!brand||t.brand===brand);
 const activeSpec=activeBootcamp?bootcampTrack(activeBootcamp.trackId):undefined;

 return <section className="bc-lobby" aria-label="Live Bootcamp Bench">
  <header className="bc-lobby-head">
   <div>
    <h3>Live Bootcamp Bench — Multi-Brand Certification Racks</h3>
    <p>Pick your brand focus. All 11 enterprise rack devices sit live in front of you from Module 1—layer each networking fundamental step by step in real vendor CLI, clone &amp; tweak onto twin switches, and prove failover live.</p>
   </div>
   <button type="button" className="bc-close" aria-label="Close Live Bootcamp Bench" onClick={onClose}>×</button>
  </header>

  {activeBootcamp&&activeSpec&&onResume&&<div className="bc-resume-bar" role="status">
   <div><strong>Active bootcamp on your rack:</strong> {activeSpec.title} · Module {activeBootcamp.moduleIdx+1} of {activeSpec.modules.length}</div>
   <button type="button" className="bc-btn primary" onClick={onResume}>Resume active bootcamp (keep my rack)</button>
  </div>}

  <div className="bc-brand-bar" role="group" aria-label="Filter bootcamps by brand">
   {BRANDS.map(b=><button key={b.v||'all'} type="button" className="bc-brand-pill" aria-pressed={brand===b.v} onClick={()=>setBrand(b.v)}>{b.l}</button>)}
  </div>

  <ul className="bc-grid">
   {shown.map(t=>{
    const chosen=startMod[t.id]??0;
    return <li key={t.id} className="bc-card">
     <div className="bc-card-top">
      <span className="bc-brand-tag">{t.brandLabel} · {t.certCode}</span>
      <span className="bc-os-tag">{t.osLabel} · {t.fhrpLabel}</span>
     </div>
     <h4>{t.title}</h4>
     <p className="bc-card-sum">{t.summary}</p>
     <p className="bc-card-hw">{t.hardwareNote} · {t.modules.length} progressive modules · ~{t.minutes} min</p>
     <details className="bc-mod-details">
      <summary>See all {t.modules.length} bootcamp modules</summary>
      <ol>{t.modules.map(m=><li key={m.id}>{m.title.replace(/^\d+\.\s*/,'')}</li>)}</ol>
     </details>
     <label className="bc-jump-row">
      <span>Start at:</span>
      <select aria-label={`${t.title}: starting module`} value={chosen} onChange={e=>setStartMod({...startMod,[t.id]:Number(e.target.value)})}>
       {t.modules.map((m,i)=><option key={m.id} value={i}>{m.title}{i>0?' (pre-configures earlier modules)':''}</option>)}
      </select>
     </label>
     <div className="bc-card-acts">
      <button type="button" className="bc-btn primary" aria-label={`Start ${t.title}`} onClick={()=>onStart(t.id,chosen)}>
       {chosen===0?'Start from Module 1':`Start at Module ${chosen+1}`}
      </button>
     </div>
    </li>;
   })}
  </ul>
 </section>;
}
