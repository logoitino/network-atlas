import type {Board} from '../board';

export type HistEntry={b:Board;label:string;t:number;/** this step put another board in place (New workspace, a lab, a file), it did not edit one */swap?:boolean};
/** Change history: every board change with what it was; revert to any point (itself undoable). */
export function HistoryPanel({past,future,onJump,onClose}:{past:HistEntry[];future:HistEntry[];onJump:(kind:'past'|'future',index:number)=>void;onClose:()=>void}){
 const ago=(t:number)=>{const s=Math.round((Date.now()-t)/1000);return s<60?`${s}s ago`:s<3600?`${Math.round(s/60)} min ago`:`${Math.round(s/3600)} h ago`;};
 return <section className="history-panel" role="dialog" aria-label="Change history" tabIndex={-1} ref={el=>el?.focus()} onKeyDown={e=>{if(e.key==='Escape'){e.stopPropagation();onClose();}}}>
  <header><strong>Change history</strong><span className="lg-spacer"/><button onClick={onClose} aria-label="Close change history">×</button></header>
  <p className="fine">Every change you make is kept for this session. Click a step to go back to just before it — you can redo forward again.</p>
  <ol className="hist-list">
   {[...future].reverse().map((h,i)=><li key={'f'+i} className="hist-future"><button onClick={()=>onJump('future',future.length-1-i)}><span>↷ {h.label||'Change'}</span><small>undone</small></button></li>)}
   <li className="hist-now"><span>● Now</span></li>
   {[...past].reverse().map((h,i)=><li key={'p'+i}><button title={h.label} onClick={()=>onJump('past',past.length-1-i)}><span>{h.label||'Change'}</span><small>{ago(h.t)}</small></button></li>)}
   {!past.length&&!future.length&&<li className="fine">No changes yet.</li>}
  </ol>
 </section>;
}
