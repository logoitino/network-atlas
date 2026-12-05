import {useMemo,useState} from 'react';
import type {Board,Device} from '../board';
import {ports} from '../board';
import {portStat} from '../portTelemetry';
import {BulkPortPanel} from './BulkPortPanel';

const STATE:Record<string,{label:string;cls:string}>={up:{label:'up',cls:'ok'},down:{label:'down',cls:'bad'},disabled:{label:'admin down',cls:'off'},notconnect:{label:'not connected',cls:'idle'},off:{label:'powered off',cls:'off'}};

/** All interfaces at a glance (like `show interfaces status` + descriptions + IPs): filter, select several, edit together, or open one. */
export function InterfacesTable({board,device,onOpen,onRunCli}:{board:Board;device:Device;onOpen:(port:string)=>void;onRunCli:(lines:string[])=>void}){
 const [q,setQ]=useState(''),[sel,setSel]=useState<string[]>([]),[only,setOnly]=useState<'all'|'up'|'free'|'down'>('all');
 const rows=useMemo(()=>ports(device).map(p=>{const s=portStat(board,device,p),cfg=device.net?.ifaces?.[p];return {p,s,desc:cfg?.description??'',ip:cfg?.ip?`${cfg.ip}`:'',sub:Object.keys(cfg?.sub??{}).length};}),[board,device]);
 const shown=rows.filter(r=>(only==='all'||(only==='up'?r.s.state==='up':only==='free'?!r.s.cable:r.s.state==='down'||r.s.state==='disabled'))&&(!q||`${r.s.name} ${r.desc} ${r.ip} ${r.s.mode}`.toLowerCase().includes(q.toLowerCase())));
 const allOn=shown.length>0&&shown.every(r=>sel.includes(r.p));
 const toggle=(p:string)=>setSel(s=>s.includes(p)?s.filter(x=>x!==p):[...s,p]);
 return <div className="if-table">
  <div className="if-tools"><input aria-label="Filter interfaces" placeholder="Filter by name, description, IP, VLAN…" value={q} onChange={e=>setQ(e.target.value)}/>
   <div className="lg-filters" role="group" aria-label="Interface state filter">{(['all','up','free','down'] as const).map(k=><button key={k} aria-pressed={only===k} onClick={()=>setOnly(k)}>{k==='all'?`All ${rows.length}`:k==='up'?`Up ${rows.filter(r=>r.s.state==='up').length}`:k==='free'?`Free ${rows.filter(r=>!r.s.cable).length}`:`Down ${rows.filter(r=>r.s.state==='down'||r.s.state==='disabled').length}`}</button>)}</div></div>
  {sel.length>1&&<BulkPortPanel board={board} device={device} ports={sel} onClear={()=>setSel([])} onRun={lines=>{onRunCli(lines);setSel([]);}}/>}
  <table className="cfg-table if-grid"><thead><tr><th><input type="checkbox" aria-label="Select all shown" checked={allOn} onChange={()=>setSel(allOn?sel.filter(p=>!shown.some(r=>r.p===p)):[...new Set([...sel,...shown.map(r=>r.p)])])}/></th><th>Interface</th><th>Status</th><th>Mode / VLAN</th><th>Speed</th><th>Description</th><th>IP</th></tr></thead>
   <tbody>{shown.map(r=>{const st=STATE[r.s.state]??{label:r.s.state,cls:''};return <tr key={r.p} className={sel.includes(r.p)?'sel':''}>
    <td><input type="checkbox" aria-label={`Select ${r.s.name}`} checked={sel.includes(r.p)} onChange={()=>toggle(r.p)}/></td>
    <td><button className="if-link" onClick={()=>onOpen(r.p)} title={r.s.reason}>{r.s.name.replace(/^TenGigabitEthernet/,'Te').replace(/^GigabitEthernet/,'Gi').replace(/^HundredGigE/,'Hu').replace(/^TwentyFiveGigE/,'Twe').replace(/^FortyGigabitEthernet/,'Fo')}</button></td>
    <td><span className={`if-st ${st.cls}`}>{st.label}</span></td><td>{r.s.mode}{r.sub?` · ${r.sub} sub-if`:''}</td><td>{r.s.state==='up'?r.s.speedLabel:'—'}</td><td className="if-desc">{r.desc||<span className="fine">—</span>}</td><td className="mono">{r.ip||''}</td></tr>;})}
    {!shown.length&&<tr><td colSpan={7} className="fine">No interfaces match.</td></tr>}</tbody></table>
 </div>;
}
