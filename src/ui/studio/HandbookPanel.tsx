/* v46 Field Handbook panel (Learn ▸ Field Handbook): tips and tricks for network engineering from a home to a data center,
   searchable and filtered by phase, scale and level. Docked on the right like the guide / Academy panels. */
import {FidelityBadge} from '../FidelityBadge';
import {useSessionField} from '../../motion/useSessionField.ts';
import {useEffect,useMemo,useRef} from 'react';
import {PHASES,searchCards,handbook,type Phase,type Scale,type HandbookCard,type HandbookLink} from './studioData';
import './handbook.css';

const SCALES:[Scale,string][]=[['home','Home'],['soho','Small office'],['branch','Branch / WAN'],['campus','Campus'],['datacenter','Data center'],['ai-pod','AI pod']];
export function HandbookPanel({onClose,initial,level,onLink,scope='builder'}:{scope?:'builder'|'studio';onClose:()=>void;initial?:string;level?:'beginner'|'intermediate'|'expert';/** open a "Do it in the app" link */onLink?:(l:HandbookLink)=>void}){
 const [q,setQ]=useSessionField(`${scope}.handbook.search`,''),[phase,setPhase]=useSessionField<Phase|''>(`${scope}.handbook.phase`,''),[scale,setScale]=useSessionField<Scale|''>(`${scope}.handbook.scale`,''),[lv,setLv]=useSessionField<HandbookCard['level']|''>(`${scope}.handbook.level`,''),[openId,setOpenId]=useSessionField<string|undefined>(`${scope}.handbook.card`,initial);
 /* a topic id the Handbook has no card for (e.g. a planner check's "redundancy") becomes a search, and its first card opens */
 useEffect(()=>{if(!initial)return;setPhase('');setScale('');setLv('');if(handbook.card(initial)){setOpenId(initial);setQ('');}else{const t=initial.replace(/^hb-/,'').replace(/-/g,' ');setQ(t);setOpenId(searchCards(t)[0]?.id);}},[initial]);
 const list=useMemo(()=>searchCards(q,{...(phase?{phase}:{}),...(scale?{scale}:{}),...(lv?{level:lv}:{})}),[q,phase,scale,lv]);
 const openRef=useRef<HTMLElement|null>(null);
 const listRef=useRef<HTMLOListElement|null>(null);
 /* bring the opened card into view inside the list only (never scroll the page) */
 useEffect(()=>{const el=openRef.current,l=listRef.current;if(!openId||!el||!l)return;const top=el.offsetTop-l.offsetTop;if(top<l.scrollTop||top+el.offsetHeight>l.scrollTop+l.clientHeight)l.scrollTop=Math.max(0,top-8);},[openId]);
 return <section className="handbook" aria-label="Field Handbook">
  <header><h3>Field Handbook</h3><small>{handbook.cards().length} cards · {handbook.source==='stub'?'preview':'full'}</small><button type="button" className="plab-close" onClick={onClose} aria-label="Close Field Handbook">×</button></header>
  <div className="hb-filters" role="search">
   <input type="search" aria-label="Search the Handbook" placeholder="Search: PoE, optics, labels, MOP…" value={q} onChange={e=>setQ(e.target.value)}/>
   <div className="hb-chips" role="group" aria-label="Phase">{PHASES.map(p=><button key={p.id} type="button" aria-pressed={phase===p.id} onClick={()=>setPhase(v=>v===p.id?'':p.id)}>{p.label}</button>)}</div>
   <div className="hb-row"><label><span>Scale</span><select aria-label="Scale" value={scale} onChange={e=>setScale(e.target.value as Scale|'')}><option value="">Any</option>{SCALES.map(([id,l])=><option key={id} value={id}>{l}</option>)}</select></label>
    <label><span>Level</span><select aria-label="Level" value={lv} onChange={e=>setLv(e.target.value as HandbookCard['level']|'')}><option value="">Any{level?` (you: ${level})`:''}</option><option value="beginner">Beginner</option><option value="intermediate">Intermediate</option><option value="expert">Expert</option></select></label></div>
  </div>
  <ol className="hb-list" aria-label="Cards" ref={listRef} style={{position:'relative'}}>{list.length?list.map(c=><li key={c.id} ref={el=>{if(c.id===openId)openRef.current=el;}} className={c.id===openId?'open':''}>
   <button type="button" className="hb-title" aria-expanded={c.id===openId} onClick={()=>setOpenId(v=>v===c.id?undefined:c.id)}><b>{c.title}</b><span className="hb-meta">{PHASES.find(p=>p.id===c.phase)?.label} · {c.level}</span></button>{c.cite?.length?<span className="hb-fid"><FidelityBadge cites={c.cite} compact={c.id!==openId}/></span>:null}
   {c.id===openId&&(()=>{const a=handbook.at(c,level??'beginner');return <div className="hb-body"><p>{a.body}</p>
    {a.why&&<p className="hb-why"><b>Why:</b> {a.why}</p>}
    {a.tips.length>0&&<ul className="hb-tips">{a.tips.map((t,i)=><li key={i}>💡 {t}</li>)}</ul>}
    {a.rules.length>0&&<><h4>Rules of thumb</h4><ul className="hb-rules">{a.rules.map((t,i)=><li key={i}>{t}</li>)}</ul></>}
    {a.pitfalls.length>0&&<><h4>Pitfalls</h4><ul className="hb-pitfalls">{a.pitfalls.map((t,i)=><li key={i}>{t}</li>)}</ul></>}
    {c.vendor&&Object.keys(c.vendor).length>0&&<details className="hb-vendor"><summary>Vendor notes</summary><dl>{Object.entries(c.vendor).map(([k,v])=><div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl></details>}
    {onLink&&c.links&&c.links.length>0&&<div className="hb-links" role="group" aria-label="Do it in the app">{c.links.map(l=><button key={`${l.kind}:${l.id}`} type="button" onClick={()=>onLink(l)}>▶ {l.label}{l.id&&l.kind!=='dc-guide'?`: ${l.id.replace(/-/g,' ')}`:''}</button>)}</div>}
    <p className="hb-tags">{c.scale.map(s=>SCALES.find(x=>x[0]===s)?.[1]).join(' · ')}</p></div>;})()}
  </li>):<li className="empty-state"><span>No cards match.</span><button type="button" className="es-action" onClick={()=>{setQ('');setPhase('');setScale('');setLv('');}}>Clear search and filters</button></li>}</ol>
 </section>;
}
