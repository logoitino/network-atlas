import {useState,type KeyboardEvent as RKE} from 'react';
import {createPortal} from 'react-dom';
import type {Board,Device} from '../board';
import {deviceComponents,ledState,hwStatus,partState,type Component} from '../anatomy';
import {Faceplate} from '../Faceplate';
import {panelSpec} from '../panels';
import {psuBays,fanBays} from '../hardware';

const KIND_LABEL:Record<string,string>={led:'Status lights',psu:'Power supplies',fan:'Fans & airflow',console:'Console',mgmt:'Management',usb:'USB',button:'Buttons',module:'Modules','port-group':'Ports','sfp-cage-group':'Uplink cages',drive:'Drives',bmc:'BMC',ground:'Grounding',airflow:'Airflow',label:'Labels','power-inlet':'Power inlets'};

/** Every physical part of a device: where it is, what it does, what each light means, and hot-swap actions. */
export function AnatomyPanel({board,device,booting,onPatch}:{board:Board;device:Device;booting?:boolean;onPatch:(delta:Partial<Device>,msg:string)=>void}){
 const [side,setSide]=useState<'front'|'rear'>('front'),[sel,setSel]=useState<string>(''),[big,setBig]=useState(false);
 let comps:Component[]=[];try{comps=deviceComponents(device);}catch{comps=[];}
 const hs=(()=>{try{return hwStatus(device);}catch{return null;}})();
 const here=comps.filter(c=>c.side===side).sort((a,b)=>b.w*b.h-a.w*a.h),spec=panelSpec(device,{side}),pad=10;
 const cur=comps.find(c=>c.id===sel);
 const slotOf=(c:Component)=>Number(c.id.match(/(\d+)\D*$/)?.[1]??0);
 const partActions=(c:Component)=>{const n=slotOf(c);if(c.kind==='psu'){const b=bays.find(x=>x.slot===n);if(!b)return null;return <div className="an-act"><span>Now: <b>{!b.installed?'Empty bay':b.failed?'Failed (amber fault LED)':`Installed · OK · ${b.ratingW} W`}</b></span><button onClick={()=>togglePsu(n,'installed')}>{b.installed?'Remove PSU':'Insert PSU'}</button>{b.installed&&<button onClick={()=>togglePsu(n,'failed')}>{b.failed?'Repair':'Simulate failure'}</button>}</div>;}
  if(c.kind==='fan'){const f=fans.find(x=>x.slot===n)??fans[0];if(!f)return null;return <div className="an-act"><span>Now: <b>{!f.installed?'Empty':f.failed?'Failed':'Spinning · OK'}</b></span><button onClick={()=>toggleFan(f.slot,'installed')}>{f.installed?'Remove fan':'Insert fan'}</button>{f.installed&&<button onClick={()=>toggleFan(f.slot,'failed')}>{f.failed?'Repair':'Simulate failure'}</button>}</div>;}return null;};
 const groups=[...new Set(comps.map(c=>c.kind))];
 const hw=device.hw??{};
 const bays=psuBays(device),fans=fanBays(device);
 const togglePsu=(slot:number,field:'installed'|'failed')=>{const list=bays.map(b=>({slot:b.slot,installed:b.installed,failed:b.failed,...(b.model?{model:b.model}:{})}));const p=list.find(x=>x.slot===slot);if(p){p[field]=!p[field];if(field==='installed'&&!p.installed)p.failed=false;}onPatch({hw:{...hw,psus:list}},`${device.name}: PSU ${slot} ${field==='installed'?(p?.installed?'inserted':'removed'):(p?.failed?'failed (simulated)':'restored')}.`);};
 const toggleFan=(slot:number,field:'installed'|'failed')=>{const list=fans.map(b=>({slot:b.slot,installed:b.installed,failed:b.failed}));const f=list.find(x=>x.slot===slot);if(f)f[field]=!f[field];onPatch({hw:{...hw,fans:list}},`${device.name}: fan ${slot} ${field==='installed'?(f?.installed?'inserted':'removed'):(f?.failed?'failed (simulated)':'restored')}.`);};
 return <section className="anatomy" aria-label="Device anatomy">
  <div className="an-toolbar"><div className="pd-tabs an-side" role="tablist"><button role="tab" aria-selected={side==='front'} onClick={()=>{setSide('front');setSel('');}}>Front</button><button role="tab" aria-selected={side==='rear'} onClick={()=>{setSide('rear');setSel('');}}>Rear</button></div>
   <button onClick={()=>setBig(true)}>Enlarge</button><button aria-pressed={Boolean(hw.beacon)} title="Blink the blue ID light" onClick={()=>onPatch({hw:{...hw,beacon:!hw.beacon}},`${device.name}: beacon ${hw.beacon?'off':'on'} — the blue ID light helps you find it in the rack.`)}>Beacon</button></div>
  {big?createPortal(<>{big&&<div className="an-big-backdrop" onClick={()=>setBig(false)}/>}
  <div className={big?'an-stage big':'an-stage'} {...(big?{role:'dialog','aria-modal':true,'aria-label':`${device.name} anatomy`,tabIndex:-1,onKeyDown:(e:RKE)=>{if(e.key==='Escape'){e.stopPropagation();setBig(false);}}}:{})}>{big&&<div className="an-big-head"><strong>{device.name} · {side==='front'?'Front':'Rear'}</strong><span className="fine">Click a highlighted part</span><button onClick={()=>{setSide(side==='front'?'rear':'front');setSel('');}}>Show {side==='front'?'rear':'front'}</button><button onClick={()=>setBig(false)} aria-label="Close large view">×</button></div>}
  <svg className="an-svg" viewBox={`${-spec.w/2-pad} ${-spec.h/2-pad} ${spec.w+pad*2} ${spec.h+pad*2}`} role="img" aria-label={`${device.name} ${side} panel`}>
   <Faceplate board={board} device={device} lod={big?2:1} side={side==='rear'?'rear':undefined}/>
   <g>{here.map(c=>{const ls=c.kind==='led'?(()=>{try{return ledState(board,device,c.id,{booting});}catch{return null;}})():null;return <g key={c.id} className={`an-hot${sel===c.id?' sel':''}`} onClick={()=>setSel(c.id)}>
    <title>{c.label}{ls?` — ${ls.look}: ${ls.meaning}`:''}</title>
    {ls&&<circle cx={c.x+c.w/2} cy={c.y+c.h/2} r={Math.max(c.w,c.h)/2+.6} fill={ls.color} className={ls.blink?'led-blink':''}/>}
    <rect x={c.x-1} y={c.y-1} width={c.w+2} height={c.h+2} rx="1.5"/></g>;})}</g>
  </svg>{big&&cur&&<div className="an-big-detail"><b>{cur.label}</b><p>{cur.what} {cur.why}</p>{partActions(cur)}{cur.kind==='led'&&(()=>{try{const ls=ledState(board,device,cur.id,{booting});return <p className="an-now"><span className={`an-dot${ls.blink?' led-blink':''}`} style={{background:ls.color}}/> Now: <b>{ls.look}</b> — {ls.meaning}</p>;}catch{return null;}})()}{cur.states&&<table className="cfg-table"><tbody>{cur.states.map((x,i)=><tr key={i}><td>{x.look}</td><td>{x.meaning}</td></tr>)}</tbody></table>}</div>}</div></>,document.body):
  <div className={big?'an-stage big':'an-stage'} {...(big?{role:'dialog','aria-modal':true,'aria-label':`${device.name} anatomy`,tabIndex:-1,onKeyDown:(e:RKE)=>{if(e.key==='Escape'){e.stopPropagation();setBig(false);}}}:{})}>{big&&<div className="an-big-head"><strong>{device.name} · {side==='front'?'Front':'Rear'}</strong><span className="fine">Click a highlighted part</span><button onClick={()=>{setSide(side==='front'?'rear':'front');setSel('');}}>Show {side==='front'?'rear':'front'}</button><button onClick={()=>setBig(false)} aria-label="Close large view">×</button></div>}
  <svg className="an-svg" viewBox={`${-spec.w/2-pad} ${-spec.h/2-pad} ${spec.w+pad*2} ${spec.h+pad*2}`} role="img" aria-label={`${device.name} ${side} panel`}>
   <Faceplate board={board} device={device} lod={big?2:1} side={side==='rear'?'rear':undefined}/>
   <g>{here.map(c=>{const ls=c.kind==='led'?(()=>{try{return ledState(board,device,c.id,{booting});}catch{return null;}})():null;return <g key={c.id} className={`an-hot${sel===c.id?' sel':''}`} onClick={()=>setSel(c.id)}>
    <title>{c.label}{ls?` — ${ls.look}: ${ls.meaning}`:''}</title>
    {ls&&<circle cx={c.x+c.w/2} cy={c.y+c.h/2} r={Math.max(c.w,c.h)/2+.6} fill={ls.color} className={ls.blink?'led-blink':''}/>}
    <rect x={c.x-1} y={c.y-1} width={c.w+2} height={c.h+2} rx="1.5"/></g>;})}</g>
  </svg>{big&&cur&&<div className="an-big-detail"><b>{cur.label}</b><p>{cur.what} {cur.why}</p>{partActions(cur)}{cur.kind==='led'&&(()=>{try{const ls=ledState(board,device,cur.id,{booting});return <p className="an-now"><span className={`an-dot${ls.blink?' led-blink':''}`} style={{background:ls.color}}/> Now: <b>{ls.look}</b> — {ls.meaning}</p>;}catch{return null;}})()}{cur.states&&<table className="cfg-table"><tbody>{cur.states.map((x,i)=><tr key={i}><td>{x.look}</td><td>{x.meaning}</td></tr>)}</tbody></table>}</div>}</div>}
  {cur?<div className="an-detail"><h5>{cur.label}</h5><p><b>What:</b> {cur.what}</p><p><b>Why:</b> {cur.why}</p>
   {cur.kind==='led'&&(()=>{try{const ls=ledState(board,device,cur.id,{booting});return <p className="an-now"><span className={`an-dot${ls.blink?' led-blink':''}`} style={{background:ls.color}}/> Now: <b>{ls.look}</b> — {ls.meaning}</p>;}catch{return null;}})()}
   {cur.states&&<table className="cfg-table"><thead><tr><th>Looks like</th><th>Means</th></tr></thead><tbody>{cur.states.map((s,i)=><tr key={i}><td>{s.look}</td><td>{s.meaning}</td></tr>)}</tbody></table>}
   {partActions(cur)??(()=>{if(!['module','drive'].includes(cur.kind))return null;try{const ps=partState(board,device,cur.id);return ps?<p className="an-now"><span className="an-dot" style={{background:ps.color}}/> Now: {ps.meaning}</p>:null;}catch{return null;}})()}
   {cur.hotSwap&&<p className="fine">Hot-swappable: you can replace it while the device runs.</p>}
  </div>:<p className="fine">Click any highlighted part to learn what it is, why it's there and what its lights mean.</p>}
  {(bays.length>0||fans.length>0)&&<div className="an-hw">
   <h5>Power &amp; cooling</h5>
   <div className="an-bays">{bays.map(p=><div key={'p'+p.slot} className={`an-bay${!p.installed?' empty':p.failed?' failed':''}`}><b>PSU {p.slot}</b><small>{!p.installed?'Empty bay':p.failed?'Failed':`OK · ${p.ratingW} W`}{p.model?` · ${p.model}`:''}</small><div><button onClick={()=>togglePsu(p.slot,'installed')}>{p.installed?'Remove':'Insert'}</button>{p.installed&&<button onClick={()=>togglePsu(p.slot,'failed')}>{p.failed?'Repair':'Fail it'}</button>}</div></div>)}
    {fans.map(f=><div key={'f'+f.slot} className={`an-bay${!f.installed?' empty':f.failed?' failed':''}`}><b>Fan {f.slot}</b><small>{!f.installed?'Empty':f.failed?'Failed':'OK'}</small><div><button onClick={()=>toggleFan(f.slot,'installed')}>{f.installed?'Remove':'Insert'}</button>{f.installed&&<button onClick={()=>toggleFan(f.slot,'failed')}>{f.failed?'Repair':'Fail it'}</button>}</div></div>)}</div>
   {hs?.temps&&<p className="fine">Temperatures: inlet {hs.temps.inlet} °C · CPU {hs.temps.cpu} °C{hs.temps.asic?` · ASIC ${hs.temps.asic} °C`:''}</p>}
   {hs&&hs.alarms.length>0&&<ul className="ex-warn">{hs.alarms.map((a,i)=><li key={i}>{a}</li>)}</ul>}
  </div>}
  <details><summary>All parts ({comps.length})</summary>{groups.map(g=><div key={g} className="an-group"><h6>{KIND_LABEL[g]??g}</h6><div>{comps.filter(c=>c.kind===g).map(c=><button key={c.id} className={sel===c.id?'on':''} onClick={()=>{setSide(c.side);setSel(c.id);}}>{c.label}</button>)}</div></div>)}</details>
 </section>;
}
