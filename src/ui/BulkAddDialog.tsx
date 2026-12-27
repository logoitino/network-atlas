import {useMemo,useState} from 'react';
import type {Board} from '../board';
import {BULK_KINDS,bulkAdd,freeCopper,usualOn,vlansOf,type BulkResult} from '../places/bulk';
import {DialogShell} from './DialogShell';
import './place.css';

/** Add many devices to one switch: how many of what, in which VLAN. */
export function BulkAddDialog({board,hub,onDone,onClose}:{board:Board;hub?:string;onDone:(r:BulkResult,hub:string)=>void;onClose:()=>void}){
 const switches=useMemo(()=>board.devices.filter(d=>d.kind==='switch').map(d=>({d,free:freeCopper(board,d.id).length})).filter(x=>x.free>0),[board]);
 const [sw,setSw]=useState(()=>switches.find(x=>x.d.id===hub)?.d.id??[...switches].sort((a,b)=>b.free-a.free)[0]?.d.id??''),[what,setWhat]=useState('pc'),[count,setCount]=useState('10'),[err,setErr]=useState('');
 const cur=switches.find(x=>x.d.id===sw),vlans=useMemo(()=>vlansOf(board,sw),[board,sw]),[vlan,setVlan]=useState('');
 const usual=useMemo(()=>usualOn(board,sw),[board,sw]);
 const rooms=(cur?.d.site?board.sites?.find(s=>s.id===cur.d.site)?.zones:undefined)?.filter(z=>z.kind!=='yard')??[],[zone,setZone]=useState('');
 const v=vlans.some(x=>String(x.id)===vlan)?vlan:String(vlans.find(x=>x.id===usual.vlan)?.id??vlans[0]?.id??1),z=rooms.some(x=>x.id===zone)?zone:rooms.find(x=>x.id===usual.zone)?.id??rooms.find(x=>x.kind==='office'||x.kind==='room')?.id??rooms[0]?.id;
 const add=()=>{const r=bulkAdd(board,{hub:sw,what,count:Number(count),vlan:Number(v),...(z?{zone:z}:{})});if('error' in r){setErr(r.error);return;}onDone(r,sw);};
 return <DialogShell label="Add many devices" initialFocus="input" onClose={onClose}>
  {!switches.length?<p className="bulk-none">No switch on this map has a free copper port. Add a switch first.</p>:<div className="bulk" /* not a form: the published app runs in a frame that blocks them */ onKeyDown={e=>{if(e.key==='Enter'&&(e.target as HTMLElement).tagName==='INPUT'){e.preventDefault();add();}}}>
   <label><span>How many</span><input type="number" min={1} max={cur?.free} value={count} onChange={e=>{setCount(e.target.value);setErr('');}}/></label>
   <label><span>What</span><select value={what} onChange={e=>setWhat(e.target.value)}>{BULK_KINDS.map(k=><option key={k.id} value={k.id}>{k.label}</option>)}</select></label>
   <label className="wide"><span>On which switch</span><select value={sw} onChange={e=>{setSw(e.target.value);setErr('');}}>{switches.map(x=><option key={x.d.id} value={x.d.id}>{x.d.name} · {x.free} free ports</option>)}</select></label>
   <label className={rooms.length?'':'wide'}><span>VLAN</span><select value={v} onChange={e=>setVlan(e.target.value)}>{vlans.length?vlans.map(x=><option key={x.id} value={x.id}>{x.id} {x.name}</option>):<option value="1">1 (default)</option>}</select></label>
   {rooms.length>0&&<label><span>Room</span><select value={z} onChange={e=>setZone(e.target.value)}>{rooms.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label>}
   <p className="bulk-what wide">Each one is named, cabled to a free port, put in the VLAN and given an address, then placed in a ring around the switch.</p>
   {err&&<p className="bulk-err wide" role="alert">{err}</p>}
   <div className="bulk-act wide"><button type="button" onClick={onClose}>Cancel</button><button type="button" className="primary" onClick={add}>Add {Number(count)>0?Math.floor(Number(count)):''} {BULK_KINDS.find(k=>k.id===what)?.many}</button></div>
  </div>}
 </DialogShell>;
}
