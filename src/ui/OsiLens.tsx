import {readableInk,readableOnDark} from './readableInk.ts';
import {useDark} from './theme.ts';
import {useMemo,useState} from 'react';
import type {Board} from '../board';
import {osiView} from '../net/engine';

const LAYER_COL=['','#7c3aed','#2563eb','#0891b2','#16a34a','#ca8a04','#ea580c','#db2777'];
const APPS=['icmp','dns','http','https','ssh','ntp','snmp','syslog'];

/** OSI lens: what happens at each of the 7 layers for a flow between two devices, from the real configuration. */
export function OsiLens({board,initialFrom,initialTo,onHighlight,onClose}:{board:Board;initialFrom?:string;initialTo?:string;onHighlight:(device:string)=>void;onClose:()=>void}){
 const dark=useDark();
 const hosts=board.devices.filter(d=>d.kind!=='patch'&&(d.kind as string)!=='power');
 const ipOk=(id?:string)=>{const d=board.devices.find(x=>x.id===id);return Boolean(d?.net&&/"ip":"\d/.test(JSON.stringify(d.net)));};
 if(initialFrom&&!ipOk(initialFrom))initialFrom=undefined;
 const withIp=hosts.filter(d=>ipOk(d.id)),pcs=withIp.filter(d=>['workstation','laptop'].includes(d.kind as string)),srvs=withIp.filter(d=>d.kind==='server'),firstHost=initialFrom??pcs[0]?.id??withIp[0]?.id??hosts[0]?.id??'',other=initialTo??(srvs.find(d=>d.id!==firstHost)??pcs.find(d=>d.id!==firstHost)??withIp.find(d=>d.id!==firstHost))?.id??'';
 const [from,setFrom]=useState(initialFrom??firstHost),[to,setTo]=useState(initialTo??other),[app,setApp]=useState(()=>board.devices.find(d=>d.id===other)?.kind==='server'?'http':'icmp'),[open,setOpen]=useState<number>(1);
 const ipOf=(id:string)=>{const d=board.devices.find(x=>x.id===id);if(!d?.net)return '';const h=d.net.host?.ip??(d.net as {lease?:{ip?:string}}).lease?.ip;if(h)return h;return JSON.stringify(d.net).match(/"ip":"(\d+\.\d+\.\d+\.\d+)"/)?.[1]??'';};
 const view=useMemo(()=>{if(!from||!to||from===to)return null;const ip=ipOf(to);if(!ip)return {error:`${board.devices.find(d=>d.id===to)?.name} has no IP address yet.`};try{return osiView(board,from,ip,app==='icmp'?undefined:app);}catch(e){return {error:(e as Error).message};}},[board,from,to,app]);
 const err=(view as {error?:string})?.error;
 const name=(id:string)=>board.devices.find(d=>d.id===id)?.name??id;
 return <section className="osi-lens" role="dialog" aria-label="OSI layers">
  <header><strong>OSI layers</strong><span className="lg-spacer"/><button onClick={onClose} aria-label="Close OSI layers">×</button></header>
  <div className="osi-pick">
   <select aria-label="From device" value={from} onChange={e=>setFrom(e.target.value)}>{hosts.map(d=><option key={d.id} value={d.id}>{d.name}</option>)}</select>
   <span>→</span>
   <select aria-label="To device" value={to} onChange={e=>setTo(e.target.value)}>{hosts.map(d=><option key={d.id} value={d.id}>{d.name}</option>)}</select>
   <select aria-label="Application" value={app} onChange={e=>setApp(e.target.value)}>{APPS.map(a=><option key={a} value={a}>{a.toUpperCase()}</option>)}</select>
  </div>
  <div className="osi-body">
   {err&&<p className="lg-detail">{err}</p>}
   {view&&!err&&(view as {layers:{n:number;name:string;summary:string;hops:{device:string;detail:string}[]}[]}).layers.slice().sort((a,b)=>b.n-a.n).map(l=><div key={l.n} className={`osi-row${open===l.n?' open':''}`} style={{['--lc' as string]:(dark?readableOnDark:readableInk)(LAYER_COL[l.n])}}>
    <button className="osi-head" onClick={()=>setOpen(open===l.n?0:l.n)} aria-expanded={open===l.n}><span className="osi-n">L{l.n}</span><span className="osi-name">{l.name}</span><span className="osi-sum">{l.summary}</span></button>
    {open===l.n&&<ol className="osi-hops">{l.hops.map((h,i)=><li key={i} onClick={()=>onHighlight(h.device)}><b>{name(h.device)}</b> — {h.detail}</li>)}</ol>}
   </div>)}
  </div>
  <p className="fine osi-foot">Built from the live configuration: change a cable, VLAN, route or ACL and the layers update. Click a hop to find the device.</p>
 </section>;
}
