import type {Cite} from '../learn/citations';
import {fidelity} from '../learn/citations';
import './fidelity.css';
/** v49 fidelity badge: how well a fact is backed — "Verified · source", "Simplified — …", "Not yet verified". Renders
    nothing for content that has no audited claim (no badge is better than a guess). */
export function FidelityBadge({cites,compact=false}:{cites?:Cite[];compact?:boolean}){
 const f=fidelity(cites);if(!f)return null;
 return <span className={`fid fid-${f.verdict}`} title={f.detail}>
  <span className="fid-dot" aria-hidden="true"/>{f.label}
  {f.url&&<> · <a href={f.url} target="_blank" rel="noopener noreferrer">{compact?'source':f.sourceLabel}</a></>}
  {!compact&&f.note&&<span className="fid-note"> — {f.note}</span>}
 </span>;
}
