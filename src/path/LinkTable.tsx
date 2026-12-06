/* "Lengths & reach" table for the whole board — mount in the export dialog: <LinkTable board={board} onFocus={…}/> */
import {useMemo,useState} from 'react';
import type {Board} from '../board.ts';
import {rateLabel} from '../portTelemetry.ts';
import {linkTable,linkTableCsv,linkTableSummary,type LinkRow} from './linkTable.ts';
import './path.css';

type SortKey='from'|'to'|'type'|'lengthM'|'speedMbps'|'reachPct'|'marginDb'|'poeDropV'|'verdict';
const RANK={fail:0,warn:1,unknown:2,pass:3} as const;
const fmtM=(m:number)=>m>=1000?`${(m/1000).toFixed(2)} km`:`${m.toFixed(m<10?1:0)} m`;

export default function LinkTable({board,onFocus,fileName='lengths-and-reach.csv'}:{board:Board;onFocus?:(deviceId:string)=>void;fileName?:string}){
 const rows=useMemo(()=>linkTable(board),[board]);
 const [only,setOnly]=useState<'all'|'issues'>('all');const [sort,setSort]=useState<{k:SortKey;dir:1|-1}>({k:'verdict',dir:1});
 const sum=linkTableSummary(rows);
 const view=useMemo(()=>{const v=only==='issues'?rows.filter(r=>r.verdict==='fail'||r.verdict==='warn'):rows;
  const val=(r:LinkRow)=>sort.k==='verdict'?RANK[r.verdict]:sort.k==='marginDb'?(r.marginDb??1e9):sort.k==='poeDropV'?(r.poeDropV??-1):r[sort.k];
  return [...v].sort((a,b)=>{const x=val(a),y=val(b);return (x<y?-1:x>y?1:0)*sort.dir||a.from.localeCompare(b.from,undefined,{numeric:true});});},[rows,only,sort]);
 const download=()=>{const blob=new Blob([linkTableCsv(rows)],{type:'text/csv;charset=utf-8'});const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=fileName;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),1000);};
 const th=(k:SortKey,label:string,num=false)=><th className={num?'num':''} aria-sort={sort.k===k?(sort.dir===1?'ascending':'descending'):'none'}><button onClick={()=>setSort(s=>({k,dir:s.k===k?(s.dir===1?-1:1):1}))}>{label}{sort.k===k?(sort.dir===1?' ↑':' ↓'):''}</button></th>;
 return <section className="pi pi-lt" aria-label="Lengths and reach">
  <header className="pi-lt-head">
   <div><h2>Lengths &amp; reach</h2><p>{sum.links} links · {sum.estimated?<><b className="warn">{sum.estimated} length{sum.estimated===1?'':'s'} estimated</b> · </>:null}{sum.copperM} m copper · {sum.fibreM} m fibre (our cables; provider access excluded) · <b className="pass">{sum.pass} within spec</b>{sum.warn?<> · <b className="warn">{sum.warn} marginal</b></>:null}{sum.fail?<> · <b className="fail">{sum.fail} out of spec</b></>:null}</p></div>
   <div className="pi-lt-tools"><label><input type="checkbox" checked={only==='issues'} onChange={e=>setOnly(e.target.checked?'issues':'all')}/> Issues only</label><button onClick={download}>Export CSV</button></div>
  </header>
  <div className="pi-lt-scroll"><table className="pi-lt-table">
   <thead><tr>{th('from','From')}{th('to','To')}{th('type','Cable')}{th('lengthM','Our cable',true)}{th('speedMbps','Speed',true)}<th>Standard</th>{th('reachPct','Reach',true)}{th('marginDb','Optical margin (dB)',true)}{th('poeDropV','PoE drop (V)',true)}{th('verdict','Status')}</tr></thead>
   <tbody>{view.map(r=><tr key={r.cableId} className={r.verdict}>
    <td><button className="pi-lt-dev" onClick={()=>onFocus?.(r.fromId)} disabled={!onFocus}>{r.from}</button><small>{r.fromPort}</small></td>
    <td><button className="pi-lt-dev" onClick={()=>onFocus?.(r.toId)} disabled={!onFocus}>{r.to}</button><small>{r.toPort}</small></td>
    <td>{r.type}<small>{r.basis}</small></td>
    <td className="num">{r.confidence==='measured'?fmtM(r.lengthM):`≈ ${fmtM(r.lengthM)}`}{r.confidence!=='measured'&&<small className={r.confidence==='typical'?'est':''}>{r.confidence==='typical'?'estimated — set the real length':'estimated from geometry'}</small>}{r.providerM!==undefined&&<small title={r.accessNote}>+ {fmtM(r.providerM)} {r.access}</small>}</td>
    <td className="num">{r.speedMbps?rateLabel(r.speedMbps):'—'}</td>
    <td>{r.standard||'—'}</td>
    <td className="num">{r.limitM?<span className="pi-lt-bar" title={`limit ${fmtM(r.limitM)}`}><i className={r.verdict} style={{width:`${Math.min(100,r.reachPct)}%`}}/></span>:null}{r.limitM?`${r.reachPct}%`:'—'}</td>
    <td className="num">{r.marginDb!==undefined?r.marginDb.toFixed(1):'—'}</td>
    <td className="num">{r.poeDropV!==undefined?r.poeDropV.toFixed(1):'—'}</td>
    <td><span className={`pi-dot ${r.verdict}`}/> {r.note||({pass:'OK',warn:'Marginal',fail:'Out of spec',unknown:'—'}[r.verdict])}</td>
   </tr>)}</tbody>
  </table></div>
 </section>;
}
