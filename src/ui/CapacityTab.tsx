import {useEffect,useMemo,useState} from 'react';
import type {EngineClient} from '../net/worker/browser';
import type {CapacityReport} from '../capacity';
import type {Board} from '../board';
import {capacityReport} from '../capacity';

const SEV:Record<string,{label:string;cls:string}>={critical:{label:'Limit',cls:'sev-err'},warning:{label:'Watch',cls:'sev-warn'},info:{label:'Note',cls:'sev-tip'}};

/** Capacity & limits: port/PoE usage, oversubscription, redundancy, and where the gear will perform best. */
export function CapacityTab({board,engine,onFocus,onApply}:{engine?:EngineClient;board:Board;onFocus:(device:string)=>void;onApply?:(b:Board,msg:string)=>void}){
 const [remote,setRemote]=useState<CapacityReport|null>(null);
 useEffect(()=>{if(!engine)return;let alive=true;const go=(n:number)=>{engine.update(board);engine.capacity().then(x=>{if(!alive)return;if(x)setRemote(x.value);else if(n>0)go(n-1);}).catch(()=>{/* local fallback below */});};go(3);return()=>{alive=false;};},[board,engine]);
 const r=useMemo(()=>{if(engine&&remote)return remote as ReturnType<typeof capacityReport>;try{return capacityReport(board);}catch(e){return {devices:[],limits:[{severity:'info' as const,title:'Capacity check unavailable',detail:(e as Error).message,fix:'',device:undefined as string|undefined}],performance:[] as {title:string;detail:string;device?:string}[],score:100};} },[board,engine,remote]);
 const name=(id?:string)=>board.devices.find(d=>d.id===id)?.name??id??'';
 const bar=(pct:number)=><div className={`cap-bar${pct>=85?' hot':pct>=65?' warm':''}`}><span style={{width:`${Math.min(100,pct)}%`}}/></div>;
 const devs=r.devices.filter(d=>d.ports.total>0).sort((a,b)=>b.ports.pct-a.ports.pct);
 return <div className="capacity">
  <div className="health-head"><svg viewBox="0 0 44 44" className="health-ring" aria-label={`Capacity ${r.score} of 100`}><circle cx="22" cy="22" r="18" className="hr-bg"/><circle cx="22" cy="22" r="18" className="hr-fg" style={{stroke:r.score>=85?'#17a35f':r.score>=60?'#e0a400':'#d23b3b',strokeDasharray:`${r.score*1.131} 113.1`}}/><text x="22" y="26.5" textAnchor="middle">{r.score}</text></svg>
   <div><strong>{r.limits.some(l=>l.severity==='critical')?'Hitting limits':r.limits.some(l=>l.severity==='warning')?'Close to limits':'Room to grow'}</strong><p>Ports, PoE power, uplink bandwidth, redundancy and cooling checked against each device's real specs.</p></div></div>
  {r.limits.length>0&&<><h5>Limits &amp; risks</h5><ul className="findings">{r.limits.map((l,i)=><li key={i} className={SEV[l.severity]?.cls}><div className="f-head" onClick={()=>l.device&&onFocus(l.device)}><span className="f-sev">{SEV[l.severity]?.label??l.severity}</span><span className="f-title">{l.title}</span>{l.device&&<span className="f-area">{name(l.device)}</span>}</div><div className="f-body"><p>{l.detail}</p>{l.fix&&<p className="f-learn">➜ {l.fix}</p>}{l.action&&onApply&&<p><button onClick={()=>onApply(((a)=>a?.apply?a.apply(board):(capacityReport(board).limits.find(x=>x.title===l.title&&x.device===l.device)?.action?.apply(board)??board))(l.action as {apply?:(b:Board)=>Board}|undefined),`${l.action!.label} on ${name(l.device??'')}: ${l.action!.cli.join(' · ')}`)} title={l.action.cli.join('\n')}>{l.action.label}</button> <code>{l.action.cli.join(' · ')}</code></p>}</div></li>)}</ul></>}
  {r.performance.length>0&&<><h5>Get the best performance</h5><ul className="cap-tips">{r.performance.map((p,i)=><li key={i} onClick={()=>p.device&&onFocus(p.device)}><strong>{p.title}</strong><span>{p.detail}</span></li>)}</ul></>}
  {devs.length>0&&<><h5>Per device</h5><table className="cfg-table cap-table"><thead><tr><th>Device</th><th>Ports</th><th>PoE</th><th>Uplink : access</th><th>PSU</th></tr></thead><tbody>{devs.map(d=><tr key={d.device} onClick={()=>onFocus(d.device)} title={d.notes.join(' · ')}>
   <td>{name(d.device)}</td><td>{bar(d.ports.pct)}<small>{d.ports.used}/{d.ports.total}</small></td>
   <td>{d.poe?<>{bar(d.poe.budgetW?d.poe.usedW/d.poe.budgetW*100:0)}<small>{Math.round(d.poe.usedW)}/{d.poe.budgetW} W</small></>:'—'}</td>
   <td>{d.uplinkGbps?`${d.uplinkGbps}G : ${d.accessGbps}G`:'—'}{d.oversub?<small className={d.oversub>3?'bad':''}> {d.oversub.toFixed(1)}:1</small>:null}</td>
   <td>{d.psuRedundant?'✓ redundant':'single'}</td></tr>)}</tbody></table></>}
 </div>;
}
