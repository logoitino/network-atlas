import {useState} from 'react';
import type {Board,Device} from '../board';
import {realPortName} from '../references';

/** Configure several ports at once (Shift/Ctrl-click ports to select). Generates the IOS commands and runs them in the CLI so the learner sees them. */
export function BulkPortPanel({board,device,ports,onRun,onClear,onSelect}:{board:Board;device:Device;ports:string[];onRun:(lines:string[])=>void;onClear:()=>void;onSelect?:(which:'free'|'copper'|'fiber'|'all')=>void}){
 const [mode,setMode]=useState<'keep'|'access'|'trunk'>('keep'),[vlan,setVlan]=useState('10'),[allowed,setAllowed]=useState('10,20'),[native,setNative]=useState(''),[desc,setDesc]=useState(''),[admin,setAdmin]=useState<'keep'|'up'|'down'>('keep'),[edge,setEdge]=useState(false),[speed,setSpeed]=useState('keep');
 const names=ports.map(p=>realPortName(device,p));
 const vendorIos=!/junos|fboss/i.test(String(device.modelKey??''))&&device.kind!=='workstation'&&device.kind!=='server';
 const routed=device.kind==='router'||device.kind==='firewall';
 const lines=(()=>{const out:string[]=[];const body:string[]=[];
  if(desc.trim())body.push(` description ${desc.trim()}`);
  if(!routed&&mode==='access'){body.push(' switchport mode access',` switchport access vlan ${vlan}`);}
  if(!routed&&mode==='trunk'){body.push(' switchport mode trunk',` switchport trunk allowed vlan ${allowed.replace(/\s+/g,'')}`);if(native.trim())body.push(` switchport trunk native vlan ${native.trim()}`);}
  if(!routed&&edge&&mode!=='trunk')body.push(' spanning-tree portfast',' spanning-tree bpduguard enable');
  if(speed!=='keep')body.push(speed==='auto'?' speed auto':` speed ${speed}`);
  if(admin==='up')body.push(' no shutdown');if(admin==='down')body.push(' shutdown');
  if(!body.length)return out;
  for(const n of names)out.push(`interface ${n}`,...body);
  return ['configure terminal',...out,'end'];})();
 const okVlan=(v:string)=>/^\d+$/.test(v)&&+v>=1&&+v<=4094;
 const err=mode==='access'&&!okVlan(vlan)?'VLAN must be 1–4094.':mode==='trunk'&&!/^\d+(-\d+)?(,\d+(-\d+)?)*$/.test(allowed.replace(/\s+/g,''))?'Allowed VLANs look like 10,20,30-40.':native&&!okVlan(native)?'Native VLAN must be 1–4094.':'';
 return <section className="bulk-ports" aria-label="Configure selected ports">
  <header><strong>{ports.length} ports selected</strong><span className="fine">{names.slice(0,4).join(', ')}{names.length>4?` +${names.length-4}`:''}</span><button onClick={onClear} aria-label="Clear port selection">Clear</button></header>
  {onSelect&&<div className="bulk-sel" role="group" aria-label="Quick select"><span>Select:</span><button onClick={()=>onSelect('free')}>Free ports</button><button onClick={()=>onSelect('copper')}>All copper</button><button onClick={()=>onSelect('fiber')}>All fiber/uplinks</button><button onClick={()=>onSelect('all')}>All</button></div>}
  <p className="fine">Shift- or Ctrl-click more ports on the faceplate to add or remove them. Changes run as real CLI commands so you can see exactly what they do.</p>
  {!vendorIos&&<p className="lg-detail">This device doesn't use IOS syntax — use its CLI for bulk changes.</p>}
  <div className="cfg-grid3">
   <label><span>Description</span><input value={desc} onChange={e=>setDesc(e.target.value)} placeholder="e.g. Floor 2 desks"/></label>
   <label><span>Admin state</span><select value={admin} onChange={e=>setAdmin(e.target.value as 'keep')}><option value="keep">Keep</option><option value="up">Enable (no shutdown)</option><option value="down">Disable (shutdown)</option></select></label>
   <label><span>Speed</span><select value={speed} onChange={e=>setSpeed(e.target.value)}><option value="keep">Keep</option><option value="auto">Auto</option><option value="1000">1000</option><option value="100">100</option></select></label>
  </div>
  {!routed&&<div className="cfg-grid3">
   <label><span>Mode</span><select value={mode} onChange={e=>setMode(e.target.value as 'keep')}><option value="keep">Keep</option><option value="access">Access (one VLAN, for end devices)</option><option value="trunk">Trunk (many VLANs, to switches/APs)</option></select></label>
   {mode==='access'&&<label><span>Access VLAN</span><input value={vlan} onChange={e=>setVlan(e.target.value)} inputMode="numeric"/></label>}
   {mode==='trunk'&&<><label><span>Allowed VLANs</span><input value={allowed} onChange={e=>setAllowed(e.target.value)}/></label><label><span>Native VLAN</span><input value={native} onChange={e=>setNative(e.target.value)} placeholder="1"/></label></>}
  </div>}
  {!routed&&mode!=='trunk'&&<label className="cfg-check"><input type="checkbox" checked={edge} onChange={e=>setEdge(e.target.checked)}/> Edge port: PortFast + BPDU guard (end devices only — never on links to switches)</label>}
  {err&&<p className="lg-detail">{err}</p>}
  {lines.length>0&&<pre className="f-cli">{lines.join('\n')}</pre>}
  <div className="lg-actions"><button className="primary" disabled={!lines.length||Boolean(err)||!vendorIos} onClick={()=>onRun(lines)}>Apply to {ports.length} ports</button></div>
  <p className="fine">Tip: in the CLI the same thing is <code>interface range {names[0]} - {names[names.length-1]?.split('/').pop()}</code> when the ports are consecutive.</p>
 </section>;
 void board;
}
