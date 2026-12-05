import {ChassisViewer} from './ChassisViewer';
import {references,isReference} from './references';
import {useEffect,useRef,useState,type PointerEvent} from 'react';
import './builder.css';
import {Toolbox} from './Toolbox';
import {portProfile} from './switching';
import {PortSettings} from './PortSettings';
import type {Hop} from './switching';
import {RackScene,NetworkScene} from './RackScene';
import {deviceOnline,hardwareCoach,hasDualPsu,linkDetail,portOptic,psuPair,transceivers,type OpticKind} from './hardware';
import {detachFromStack,placeOnStack,reorderInStack,stackAboveInRack,stackChain,stackRoot,stackTier,unstackDevice} from './stacking';
import {blank,starter,trunkStarter,opticsStarter,stackStarter,catalog,key,make,medium as portMedium,at,ports,carrier,path,cableIssue,mountIssue,parseBoard,W,H,type Board,type Device,type Kind,type Cable} from './board';

const STORE='network-atlas-builder-v1';
function read(){try{const s=localStorage.getItem(STORE);return s?parseBoard(s):blank();}catch{return blank();}}

export function Builder({view}:{view:'network'|'dc'}){
 const [tools,setTools]=useState(true),[chosenCable,setChosenCable]=useState(''),[board,setBoard]=useState(read),[pick,setPick]=useState(''),[kind,setKind]=useState<Kind>('switch'),[tool,setTool]=useState<'device'|'stack'|'cables'|'test'|'inspect'|'guide'>('device'),[notice,note]=useState('Full-screen lab ready. Add devices, stack gear, or load a preset in the toolbox.'),[saved,setSaved]=useState(true),[three,setThree]=useState(false),[net3d,setNet3d]=useState(false),[chassisOpen,setChassisOpen]=useState(false),[rackName,setRackName]=useState(''),[height,setHeight]=useState(24),[placement,setPlacement]=useState(''),[unit,setUnit]=useState('1'),[stackTarget,setStackTarget]=useState(''),[file,setFile]=useState<Board|null>(null),[fileMessage,setFileMessage]=useState('');
 const [a,A]=useState(''),[ap,AP]=useState(''),[b,B]=useState(''),[bp,BP]=useState(''),[medium,setMedium]=useState<Cable['media']>('copper'),[highlight,setHighlight]=useState<string[]>([]),[hops,setHops]=useState<Hop[]>([]);
 const diagram=useRef<SVGSVGElement>(null),drag=useRef<{id:string;pid:number;dx:number;dy:number}|null>(null),ticket=useRef(0);
 const d=at(board,pick),inspected=board.cables.find(c=>c.id===chosenCable),coach=hardwareCoach(board,d);
 const chain=d?stackChain(board,d.id):[];

 useEffect(()=>{try{localStorage.setItem(STORE,JSON.stringify(board));setSaved(true);}catch{setSaved(false);}},[board]);
 function update(next:Board,message?:string,keepPath=false){setBoard(next);if(!keepPath){setHighlight([]);setHops([]);}if(message)note(message);}
 function select(id:string){setPick(id);setChassisOpen(false);const x=at(board,id);setPlacement(x?.rack||'');setUnit(String(x?.unit||1));setStackTarget('');if(tool!=='stack')setTool('device');}
 function patch(id:string,delta:Partial<Device>,message?:string){update({...board,devices:board.devices.map(x=>x.id===id?{...x,...delta}:x)},message);}
 function point(e:PointerEvent<SVGElement>){const svg=diagram.current!,p=svg.createSVGPoint();p.x=e.clientX;p.y=e.clientY;const m=svg.getScreenCTM();return m?p.matrixTransform(m.inverse()):p;}

 function shift(id:string,x:number,y:number){
  const nx=Math.round(Math.max(60,Math.min(W-60,x))),ny=Math.round(Math.max(44,Math.min(H-32,y)));
  setBoard(old=>{
   const dev=at(old,id);if(!dev)return old;
   const members=new Set(stackChain(old,dev.id).map(m=>m.id));
   return {...old,devices:old.devices.map(item=>members.has(item.id)?{...item,x:nx,y:ny}:item)};
  });
 }

 function mount(){if(!d)return;const why=mountIssue(board,d,placement,Number(unit));if(why)return note(why);patch(d.id,{rack:placement,unit:placement?Number(unit):1},placement?`Mounted ${d.name} at U${unit}. Existing cables still connect to its ports.`:`${d.name} moved off-rack.`);}
 function add(){if(board.devices.length>=60)return note('The pilot supports up to 60 devices per workspace.');const x=make(kind,board.devices.length);update({...board,devices:[...board.devices,x]},'Added '+x.name+'. Select a second device and open Cables or Stack.');setPick(x.id);setChassisOpen(false);setPlacement('');setUnit('1');setTool('device');}

 function addOnTop(){
  if(!d)return;
  if(board.devices.length>=60)return note('The pilot supports up to 60 devices per workspace.');
  const nextDev=make(d.kind,board.devices.length);
  if(d.reference&&nextDev.kind==='switch')nextDev.reference=d.reference;
  const withDev:Board={...board,devices:[...board.devices,nextDev]};
  const res=view==='dc'&&d.rack?stackAboveInRack(withDev,nextDev.id,stackChain(board,d.id).at(-1)!.id):placeOnStack(withDev,nextDev.id,d.id);
  update(res.board,res.message);
  setPick(nextDev.id);
  const placed=at(res.board,nextDev.id);
  setPlacement(placed?.rack||'');setUnit(String(placed?.unit||1));
 }

 function rack(){const n=rackName.trim()||`Rack ${board.racks.length+1}`;if(board.racks.length>=12||!Number.isInteger(height)||height<6||height>48)return note('Use 6–48 U, with a maximum of 12 racks.');update({...board,racks:[...board.racks,{id:key(),name:n,units:height}]},'Added '+n+'. Select a rack-mountable device to choose its starting unit or stack.');setRackName('');}
 function wire(){if(board.cables.length>=160)return note('The pilot supports up to 160 cables.');const x={device:a,port:ap},y={device:b,port:bp},why=cableIssue(board,x,y,medium);if(why)return note(why);update({...board,cables:[...board.cables,{id:key(),a:x,b:y,media:medium}]},`Connected ${at(board,a)?.name} ${ap} to ${at(board,b)?.name} ${bp}. Open Path check to verify.`);}
 const options=(devices:Device[])=>devices.map(x=><option key={x.id} value={x.id}>{x.name}</option>);
 const end=(name:string,v:string,set:(s:string)=>void,port?:string,setPort?:(s:string)=>void)=><div className="builder-fields"><label>{name}<select aria-label={name} value={v} onChange={e=>{set(e.target.value);setPort?.('');}}><option value="">Choose device</option>{options(board.devices)}</select></label>{setPort&&<label>{name} port<select aria-label={name+' port'} value={port} onChange={e=>setPort(e.target.value)}><option value="">Choose port</option>{(at(board,v)?ports(at(board,v)!):[]).map(p=><option key={p}>{p}</option>)}</select></label>}</div>;
 function replace(next:Board,message:string){update(next,message);setPick('');setChassisOpen(false);setPlacement('');setStackTarget('');setFile(null);setFileMessage('');A('');AP('');B('');BP('');}
 function exportBoard(){const url=URL.createObjectURL(new Blob([JSON.stringify(board,null,2)],{type:'application/json'}));const link=document.createElement('a');link.href=url;link.download='network-atlas-layout.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}

 const canInspectChassis=Boolean(d&&(d.reference||d.kind==='switch'));
 const fiberPorts=d&&d.kind!=='patch'?ports(d).filter(p=>portMedium(p)==='fiber'):[];
 const nodeCoords=(dev:Device):[number,number]=>{
  const t=stackTier(board,dev);
  return [t.root.x+t.index*6,Math.max(28,t.root.y-t.index*30)];
 };
 const stackCandidates=d?board.devices.filter(x=>x.id!==d.id&&!chain.some(m=>m.id===x.id)):[];
 const benchStacks=board.devices.filter(x=>!x.rack&&(!x.stackOn||Boolean(at(board,x.stackOn)?.rack)));

 return <main className="builder full-lab">
  <div className={tools?'lab-stage':'lab-stage tools-closed'}>
   <header className="lab-hud-top">
    <div className="hud-title">
     <span className="tag">{view==='network'?'LAB BENCH':'DATA CENTER'}</span>
     <h1>{view==='network'?'Network Builder':'Data Center'}</h1>
     <span className="badge good">{saved?'Saved locally':'Unsaved'}</span>
    </div>
    <div className="builder-bar hud-actions">
     <label>Device type <select aria-label="Device type" value={kind} onChange={e=>setKind(e.target.value as Kind)}>{Object.entries(catalog).map(([id,x])=><option key={id} value={id}>{x.name}</option>)}</select></label>
     <button className="primary" onClick={add}>Add device</button>
     {d&&<button onClick={addOnTop}>Stack +1 on top</button>}
     {canInspectChassis&&<button aria-pressed={chassisOpen} onClick={()=>setChassisOpen(v=>!v)}>{chassisOpen?'Return to layout':'Inspect 3D chassis'}</button>}
     {view==='network'&&<button aria-pressed={net3d&&!chassisOpen} onClick={()=>{setChassisOpen(false);setNet3d(x=>!x);}}>{net3d?'Show 2D diagram':'Show 3D network'}</button>}
     {view==='dc'&&<button aria-pressed={three&&!chassisOpen} onClick={()=>{setChassisOpen(false);setThree(x=>!x);}}>{three?'Show rack elevations':'Show 3D racks'}</button>}
    </div>
   </header>

   <section className="scene full-canvas" aria-label="Build canvas">
    {chassisOpen&&d&&canInspectChassis?<ChassisViewer board={board} device={d} onPatch={(delta,msg)=>patch(d.id,delta,msg)}/>:view==='network'?(
     net3d?<NetworkScene board={board} highlight={highlight} selected={pick} onSelect={select} onMove={shift}/>:
     <svg className="builder-diagram" ref={diagram} viewBox={`0 0 ${W} ${H}`} role="group" aria-label="Editable network diagram" onPointerMove={e=>{const g=drag.current;if(!g||e.pointerId!==g.pid)return;const p=point(e);shift(g.id,p.x-g.dx,p.y-g.dy);}} onPointerUp={()=>{drag.current=null;}} onLostPointerCapture={()=>{drag.current=null;}} onPointerCancel={()=>{drag.current=null;}}>
      <defs><pattern id="board-grid" width="22" height="22" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r="1" fill="#48615e"/></pattern></defs>
      <rect width={W} height={H} fill="url(#board-grid)"/>
      {board.devices.length===0&&<text x={W/2} y={H/2} textAnchor="middle" className="empty-board">Add your first device</text>}
      {board.devices.filter(x=>Boolean(x.stackOn)).map(x=>{
       const under=at(board,x.stackOn!);if(!under)return null;
       const [ux,uy]=nodeCoords(under),[cx,cy]=nodeCoords(x);
       const sid=`stack:${[x.id,under.id].sort().join(':')}`;
       return <path key={sid} d={`M${ux-56} ${uy} C ${ux-74} ${uy}, ${cx-74} ${cy}, ${cx-56} ${cy}`} fill="none" className={highlight.includes(sid)?'verified-cable':x.stackBackplane?'stack-ring':'copper-cable'}/>;
      })}
      {board.cables.map(c=>{const [x1,y1]=nodeCoords(at(board,c.a.device)!),[x2,y2]=nodeCoords(at(board,c.b.device)!);return <line key={c.id} x1={x1} y1={y1} x2={x2} y2={y2} className={hops.some(h=>h.cable===c.id&&!h.ok)?'down-cable':highlight.includes(c.id)?'verified-cable':!carrier(board,c)?'down-cable':c.media==='fiber'?'fiber-cable':'copper-cable'}/>;})}
      {[...board.devices].sort((u,v)=>stackTier(board,u).index-stackTier(board,v).index).map(x=>{
       const [nx,ny]=nodeCoords(x),tier=stackTier(board,x),base=stackRoot(board,x);
       return <g key={x.id} data-device={x.id} role="button" tabIndex={0} aria-label={'Select '+x.name} aria-pressed={pick===x.id} transform={`translate(${nx} ${ny})`} onPointerDown={e=>{if(e.button!==0)return;select(x.id);const p=point(e);drag.current={id:base.id,pid:e.pointerId,dx:p.x-base.x,dy:p.y-base.y};diagram.current?.setPointerCapture(e.pointerId);}} onKeyDown={e=>{const arrow:Record<string,[number,number]>={ArrowLeft:[-10,0],ArrowRight:[10,0],ArrowUp:[0,-10],ArrowDown:[0,10]};if(arrow[e.key]){e.preventDefault();const [dx,dy]=arrow[e.key];shift(base.id,base.x+dx,base.y+dy);}else if(e.key==='Enter'||e.key===' '){e.preventDefault();select(x.id);}}}>
        <rect x="-57" y="-23" width="114" height="46" rx="6" className={pick===x.id?'active-node':'node'}/>
        {tier.total>1&&<g><rect x="33" y="-20" width="21" height="14" rx="3" fill="#29524a"/><text x="43.5" y="-10" textAnchor="middle" className="stack-badge">S{tier.index+1}</text></g>}
        <text textAnchor="middle" y="-3">{x.name.length>16?x.name.slice(0,15)+'…':x.name}</text>
        <text textAnchor="middle" y="13" className="kind">{x.reference?references[x.reference].brand:x.kind}{x.kind==='patch'?' · passive':deviceOnline(x)?` · VLAN ${x.vlan}`:' · off'}</text>
       </g>;
      })}
     </svg>
    ):three&&(board.racks.length>0||board.devices.length>0)?<RackScene board={board} highlight={highlight} selected={pick} onSelect={select}/>:
    <div className="rack-elevations">
     {!board.racks.length&&<p>No racks yet. Add one in the toolbox.</p>}
     {board.racks.map(r=><section key={r.id}><h3>{r.name} · {r.units}U</h3><div className="rack-units" style={{gridTemplateRows:`repeat(${r.units},17px)`}}>{Array.from({length:r.units},(_,i)=><span key={i} style={{gridRow:i+1}}>{r.units-i}</span>)}{board.devices.filter(x=>x.rack===r.id).map(x=><button key={x.id} style={{gridRow:`${r.units-x.unit-catalog[x.kind].u+2} / span ${catalog[x.kind].u}`}} aria-pressed={pick===x.id} onClick={()=>select(x.id)}>{x.reference?references[x.reference].model:x.name}</button>)}</div></section>)}
     {benchStacks.length>0&&<section className="bench-stack-card"><h3>Staging bench / un-racked stacks</h3>{benchStacks.map(root=>{const members=stackChain(board,root.id).filter(m=>!m.rack);return <div key={root.id} className="bench-stack-tower">{[...members].reverse().map((m,i)=><button key={m.id} aria-pressed={pick===m.id} onClick={()=>select(m.id)}>Tier {members.length-i} · {m.name}</button>)}</div>;})}</section>}
    </div>}
    <div className="notice hud-status" role="status">{notice}</div>
   </section>

   <Toolbox open={tools} onToggle={setTools} id="builder-toolbox">
    <div className="builder-tools">
     <div className="builder-bar" role="group" aria-label="Builder tools">
      {([['device','Devices'],['stack','Stack'],['cables','Cables'],['test','Path check'],['inspect','Cable inspector'],['guide','Guide']] as const).map(([k,t])=><button key={k} onClick={()=>setTool(k)} aria-pressed={k===tool}>{t}</button>)}
     </div>
     <section className="controls builder-form">
      {tool==='device'&&<>
       <div className="coach-inline" role="note"><strong>{coach.title}:</strong> {coach.body}</div>
       <label>Selected device<select aria-label="Selected device" value={pick} onChange={e=>select(e.target.value)}><option value="">Choose device</option>{options(board.devices)}</select></label>
       {view==='dc'&&<details><summary>Add a rack</summary><label>Rack name<input value={rackName} maxLength={40} onChange={e=>setRackName(e.target.value)}/></label><label>Rack height (U)<input type="number" min="6" max="48" value={height} onChange={e=>setHeight(Number(e.target.value))}/></label><button onClick={rack}>Add rack</button></details>}
       {d&&<>
        <label>Device name<input key={d.id} defaultValue={d.name} maxLength={40} onBlur={e=>{if(e.target.value.trim())patch(d.id,{name:e.target.value.trim()},'Device name updated.');else e.target.value=d.name;}}/></label>
        {d.kind!=='patch'&&<>
         <label>{d.kind==='switch'?'Default VLAN for unconfigured ports':'Teaching VLAN'}<input type="number" min="1" max="4094" key={d.id} defaultValue={d.vlan} onBlur={e=>{const n=Number(e.target.value);if(Number.isInteger(n)&&n>=1&&n<=4094){if(n!==d.vlan)patch(d.id,{vlan:n},`${d.name} uses VLAN ${n}.`);}else{e.target.value=String(d.vlan);note('Use an integer VLAN from 1 through 4094.');}}}/></label>
         <button onClick={()=>patch(d.id,{power:!d.power},`${d.name}: ${d.power?'power off':'power on'}.`)}>{d.power?'Power off':'Power on'}</button>
         {d.kind==='switch'&&<label>Brand and chassis reference<select aria-label="Brand and chassis reference" value={d.reference||''} onChange={e=>{const ref=e.target.value;patch(d.id,{reference:isReference(ref)?ref:undefined},isReference(ref)?'Reference chassis applied. Open Inspect 3D chassis to explore ports and FRUs.':'Generic chassis restored.');}}><option value="">Generic switch</option>{Object.entries(references).map(([id,ref])=><option key={id} value={id}>{ref.brand} {ref.model}</option>)}</select></label>}
         {d.kind==='switch'&&<PortSettings key={d.id} device={d} note={note} onApply={(port,profile)=>patch(d.id,{portProfiles:{...d.portProfiles,[port]:profile}},`${d.name} ${port}: ${profile.mode==='access'?'access VLAN '+profile.vlan:'trunk allows '+profile.allowed.join(', ')}.`)}/>}
         {(fiberPorts.length>0||hasDualPsu(d.kind))&&<details><summary>Optics and power modules</summary>
          {fiberPorts.map(fp=><label key={fp}>{fp} transceiver<select aria-label={`${fp} transceiver`} value={portOptic(d,fp)} onChange={e=>{const next=e.target.value as OpticKind;patch(d.id,{optics:{...d.optics,[fp]:next}},`${d.name} ${fp}: ${transceivers[next].label}.`);}}>{Object.entries(transceivers).map(([id,o])=><option key={id} value={id}>{o.label}</option>)}</select></label>)}
          {hasDualPsu(d.kind)&&<div className="fru-row">{[0,1].map(idx=>{const pair=psuPair(d);return <button key={idx} aria-pressed={pair[idx]} onClick={()=>{const next:[boolean,boolean]=[pair[0],pair[1]];next[idx]=!next[idx];patch(d.id,{psus:next},`${d.name} PSU ${idx+1} ${next[idx]?'seated':'unseated'}.`);}}>PSU {idx+1}: {pair[idx]?'seated':'unseated'}</button>;})}</div>}
         </details>}
         <details><summary>Port admin state</summary>{ports(d).map(p=><button key={p} aria-pressed={!d.disabled.includes(p)} onClick={()=>patch(d.id,{disabled:d.disabled.includes(p)?d.disabled.filter(x=>x!==p):[...d.disabled,p]},`${p} administrative state changed.`)}>{p} {d.disabled.includes(p)?'disabled':'enabled'}</button>)}</details>
        </>}
        {view==='dc'&&<>
         <label>Rack<select aria-label="Rack" value={placement} onChange={e=>setPlacement(e.target.value)}><option value="">Off-rack</option>{board.racks.map(r=><option key={r.id} value={r.id}>{r.name}</option>)}</select></label>
         <label>Starting rack unit<input type="number" min="1" max="48" value={unit} onChange={e=>setUnit(e.target.value)}/></label>
         <button onClick={mount}>Apply rack placement</button>
        </>}
        <button onClick={()=>{const cleaned=detachFromStack(board.devices,d.id).filter(x=>x.id!==d.id);update({...board,devices:cleaned,cables:board.cables.filter(c=>c.a.device!==d.id&&c.b.device!==d.id)},`Removed ${d.name} and its attached cables.`);setPick('');}}>Remove device</button>
       </>}
      </>}

      {tool==='stack'&&<>
       <p className="fine">Stack devices physically on top of each other on the lab bench or flush in a Data Center rack. Stacked switches can also share a rear stack backplane.</p>
       <label>Device to stack<select aria-label="Device to stack" value={pick} onChange={e=>{setPick(e.target.value);setStackTarget('');}}><option value="">Choose device</option>{options(board.devices)}</select></label>
       {d&&<>
        <label>Stack on top of<select aria-label="Stack on top of" value={stackTarget} onChange={e=>setStackTarget(e.target.value)}><option value="">Choose base or stack</option>{options(stackCandidates)}</select></label>
        <div className="fru-row">
         <button className="primary" disabled={!stackTarget} onClick={()=>{
          const target=at(board,stackTarget);if(!target)return;
          const res=view==='dc'&&target.rack?stackAboveInRack(board,d.id,target.id):placeOnStack(board,d.id,target.id);
          update(res.board,res.message);
          const placed=at(res.board,d.id);setPlacement(placed?.rack||'');setUnit(String(placed?.unit||1));setStackTarget('');
         }}>Stack on selected</button>
         <button onClick={addOnTop}>Create &amp; stack +1 above</button>
        </div>
        {chain.length>1&&<div className="stack-order-card" role="group" aria-label="Current device stack">
         <strong>Stack order (top → bottom)</strong>
         <ol reversed className="stack-list">
          {[...chain].reverse().map((m,revIdx)=>{
           const tierNum=chain.length-revIdx;
           return <li key={m.id} className={m.id===d.id?'active-stack-row':''}>
            <span>Tier {tierNum} · {m.name}{m.rack?` (U${m.unit})`:''}</span>
            {m.id===d.id&&<div>
             <button disabled={tierNum===chain.length} onClick={()=>{const r=reorderInStack(board,d.id,'up');update(r.board,r.message);}}>Move up</button>
             <button disabled={tierNum===1} onClick={()=>{const r=reorderInStack(board,d.id,'down');update(r.board,r.message);}}>Move down</button>
             <button onClick={()=>{const r=unstackDevice(board,d.id);update(r.board,r.message);}}>Unstack</button>
            </div>}
           </li>;
          })}
         </ol>
         {d.kind==='switch'&&d.stackOn&&at(board,d.stackOn)?.kind==='switch'&&<button aria-pressed={Boolean(d.stackBackplane)} onClick={()=>patch(d.id,{stackBackplane:!d.stackBackplane},`${d.name} switch stack backplane ${!d.stackBackplane?'enabled':'disabled'}.`)}>Switch stack backplane: {d.stackBackplane?'Enabled':'Disabled'}</button>}
        </div>}
       </>}
      </>}

      {tool==='cables'&&<>{end('A',a,A,ap,AP)}{end('B',b,B,bp,BP)}<label>Cable medium<select aria-label="Cable medium" value={medium} onChange={e=>setMedium(e.target.value as Cable['media'])}><option value="copper">Copper</option><option value="fiber">Fiber</option></select></label><button className="primary" onClick={wire}>Connect ports</button><ul className="cable-list">{board.cables.map(c=><li key={c.id}>{at(board,c.a.device)?.name} {c.a.port} ↔ {at(board,c.b.device)?.name} {c.b.port}<br/><small>{c.media} · {carrier(board,c)?'carrier':'down'}</small><button onClick={()=>update({...board,cables:board.cables.filter(x=>x.id!==c.id)},'Cable disconnected.')}>Disconnect</button></li>)}</ul></>}
      {tool==='test'&&<>{end('Source',a,A)}{end('Destination',b,B)}<button className="primary" onClick={()=>{const r=path(board,a,b);setHighlight(r.links);setHops(r.hops);note(r.message);}}>Check Layer 2 path</button><ol className="path-ledger" aria-label="Frame path">{hops.map(h=><li key={h.cable}><strong>{h.ok?'Passed':'Blocked'} · {h.frame}</strong><span>{h.from} → {h.to}</span><small>{h.detail}</small></li>)}</ol><p className="fine">Active traces highlight in 2D and animate packet pulses across cables and switch stack rings in 3D.</p></>}
      {tool==='inspect'&&<><p className="fine">See link carrier, transceivers, and switch port settings side by side. A green link can still block a VLAN.</p><label>Cable to inspect<select aria-label="Cable to inspect" value={chosenCable} onChange={e=>setChosenCable(e.target.value)}><option value="">Choose a cable</option>{board.cables.map(c=><option key={c.id} value={c.id}>{at(board,c.a.device)?.name} {c.a.port} → {at(board,c.b.device)?.name} {c.b.port}</option>)}</select></label>{inspected&&<div className="inspect-result"><strong>{inspected.media==='fiber'?'Fiber':'Copper'} · {carrier(board,inspected)?'Carrier up':'Carrier down'}</strong><small>{linkDetail(board,inspected).reason}</small>{[inspected.a,inspected.b].map(e=>{const x=at(board,e.device)!,p=portProfile(x,e.port),op=inspected.media==='fiber'&&x.kind!=='patch'?` · ${transceivers[portOptic(x,e.port)].short}`:'';return <div key={e.device}><span>{x.name} · {e.port}</span><small>{x.kind==='patch'?'Passive patch':!deviceOnline(x)?'Powered off / no PSU':x.disabled.includes(e.port)?'Administratively down':'Enabled'}{op}{x.kind==='switch'?' · '+(p.mode==='access'?'Access VLAN '+p.vlan:'Trunk allows '+p.allowed.join(', ')):''}</small><button onClick={()=>select(x.id)}>Open device</button></div>;})}</div>}</>}
      {tool==='guide'&&<div className="guide-notes">
       <div className="coach-inline" role="note"><strong>Live tutor · {coach.title}:</strong> {coach.body}</div>
       <article><strong>Physical vs. logical stacking</strong><p className="fine">Any bench or rack equipment can sit physically on top of another chassis. When switches enable the rear stack backplane, they forward VLAN frames between stacked members without consuming front-panel SFP28 ports.</p></article>
       <article><strong>Optical carrier vs. VLAN forwarding</strong><p className="fine">25G-SR (850 nm) and 25G-LR (1310 nm) must match end-to-end—even across passive patch panels—to bring carrier up. Once carrier is green, access and 802.1Q trunk VLAN lists decide whether frames pass.</p></article>
       <article><strong>Full-screen workflow</strong><p className="fine">Press Escape or click Hide tools at any time to clear the overlay toolbox and view the entire 2D or 3D lab unobstructed.</p></article>
      </div>}

      <details><summary>Sample, save and import</summary>
       <button disabled={board.devices.length>0||board.racks.length>0} onClick={()=>replace(starter(),'Sample loaded. The laptop and rack server share a switch.')}>Load sample into empty workspace</button>
       <button disabled={board.devices.length>0||board.racks.length>0} onClick={()=>replace(trunkStarter(),'Loaded a two-switch trunk lab with a fault. Check the path from the workstation to the server.')}>Load VLAN trunk challenge</button>
       <button disabled={board.devices.length>0||board.racks.length>0} onClick={()=>replace(opticsStarter(),'Loaded two racked switches with an optical mismatch and unseated PSU. Inspect in 3D or Path check.')}>Load optics &amp; PSU lab</button>
       <button disabled={board.devices.length>0||board.racks.length>0} onClick={()=>replace(stackStarter(),'Loaded a 3-switch stack and 2-server stack across Network Builder and Data Center.')}>Load stacked lab &amp; rack</button>
       <button onClick={exportBoard}>Download layout</button>
       <label>Open layout JSON<input type="file" accept=".json,application/json" onChange={async e=>{const f=e.target.files?.[0];e.target.value='';if(!f)return;const n=++ticket.current;setFile(null);try{if(f.size>256_000)throw new Error('Layout is larger than 256 KB.');const next=parseBoard(await f.text());if(n!==ticket.current)return;setFile(next);setFileMessage(`${next.devices.length} devices, ${next.racks.length} racks. Apply to replace this local workspace.`);}catch(err){if(n===ticket.current)setFileMessage(err instanceof Error?err.message:'Unable to read layout.');}}}/></label>
       <p className="fine" aria-live="polite">{fileMessage}</p>
       {file&&<button onClick={()=>replace(file,'Imported layout. No data was sent from the browser.')}>Apply imported layout</button>}
      </details>
     </section>
    </div>
   </Toolbox>
  </div>
 </main>;
}
