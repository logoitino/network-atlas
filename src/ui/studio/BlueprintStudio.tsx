import {useEffect,useId,useRef,useState} from 'react';
import {unitSystem} from '../../planner/units.ts';
import {Blueprint3D} from './Blueprint3D.tsx'; /* explicit .tsx: on case-insensitive macOS './Blueprint3D' resolves to blueprint3d.ts */
import {confirmedExterior,isOutline,loadPlanImage,MAX_CORNERS,MARKER_KINDS,planArea,planPerimeter,pointInOutline,restoreBlueprintBackup,surveyScale,type Blueprint,type BlueprintMarker,type OutlinePoint} from './blueprint.ts';
import './blueprint.css';

type Mode='original'|'trace'|'3d';type Tool='trace'|'scale'|'mark';
const distance=(a:OutlinePoint,b:OutlinePoint)=>Math.hypot(a.x-b.x,a.y-b.y);
export function BlueprintStudio({plan,onChange}:{plan?:Blueprint;onChange:(plan:Blueprint)=>void}){
 const id=useId(),[mode,setMode]=useState<Mode>(plan?.view??(plan?.points.length?'trace':'original')),[tool,setTool]=useState<Tool|null>(null),[clicks,setClicks]=useState<OutlinePoint[]>([]),[cursor,setCursor]=useState<OutlinePoint>(),[len,setLen]=useState(''),[unit,setUnit]=useState<'m'|'ft'>(()=>unitSystem()==='us'?'ft':'m'),[overlay,setOverlay]=useState(true),[zoom,setZoom]=useState(1),[kind,setKind]=useState<BlueprintMarker['kind']>('Receiving'),[label,setLabel]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false),[replace,setReplace]=useState(false);
 const [backup,setBackup]=useState<'copy'|'restore'|null>(null),[backupInput,setBackupInput]=useState('');
 const input=useRef<HTMLInputElement>(null),fileSequence=useRef(0);
 useEffect(()=>()=>{fileSequence.current++;},[]);
 const resetTool=()=>{setTool(null);setClicks([]);setCursor(undefined);};
 const choose=(m:Mode)=>{resetTool();setMode(m);setError('');};
 const begin=(t:Tool)=>{setTool(t);setMode(t==='trace'?'trace':'original');setClicks([]);setCursor(undefined);setError('');};
 async function upload(f:File){const seq=++fileSequence.current;setBusy(true);setError('');setReplace(false);
  try{const r=await loadPlanImage(f);if(seq!==fileSequence.current)return;
   onChange({...r,checked:false,wallM:3,markers:[]});setOverlay(true);setZoom(1);choose(r.points.length?'trace':'original');
  }catch(e){if(seq===fileSequence.current)setError(e instanceof Error?e.message:'The drawing could not be loaded.');}
  finally{if(seq===fileSequence.current)setBusy(false);}}
 async function restore(){const seq=++fileSequence.current;setBusy(true);setError('');
  try{const restored=await restoreBlueprintBackup(backupInput);if(seq!==fileSequence.current)return;onChange(restored);setOverlay(true);setZoom(1);choose(restored.view??(restored.points.length?'trace':'original'));setBackup(null);setBackupInput('');}
  catch(e){if(seq===fileSequence.current)setError(e instanceof SyntaxError?'Paste the complete backup text.':e instanceof Error?e.message:'Could not restore this blueprint.');}
  finally{if(seq===fileSequence.current)setBusy(false);}}
 const hasOutline=Boolean(plan?.points.length),confirmed=confirmedExterior(plan),w=plan?.source.width??1,h=plan?.source.height??1,max=Math.max(w,h);
 const tap=(p:OutlinePoint)=>{if(!tool||!plan)return;if(tool==='trace'){if(clicks.length>=MAX_CORNERS){setError(`Use at most ${MAX_CORNERS} corners.`);return;}if(clicks.some(q=>distance(p,q)<1)){setError('Pick a distinct corner. Close with Finish outline.');return;}}
  if(tool==='mark'&&hasOutline&&!pointInOutline(p,plan.points)){setError('Pick a point on or inside the current outline.');return;}
  setError('');setClicks(t=>tool==='trace'?[...t,p]:tool==='scale'&&t.length===1?[...t,p]:[p]);};
 function finish(){if(!plan)return;
  if(tool==='trace'){if(!isOutline(clicks,w,h)){setError('Trace at least three distinct corners in order with no crossing lines.');return;}
   // Keep field pins in place, even if the new line excludes them: warn rather than silently delete notes.
   onChange({...plan,points:clicks,checked:false,view:'trace'});setMode('trace');setOverlay(true);}
  if(tool==='scale'){const [a,b]=clicks,meters=Number(len)*(unit==='ft'?.3048:1),metersPerPixel=a&&b?surveyScale(a,b,meters):null;
   if(!metersPerPixel){setError('Pick two distinct points and enter a positive known distance.');return;}
   onChange({...plan,metersPerPixel,reference:{a,b,meters}});setMode(hasOutline?'trace':'original');}
  if(tool==='mark'){const p=clicks[0];if(!p||!label.trim()){setError('Place the marker on the drawing and give it a name.');return;}
   if(plan.markers.length>=60){setError('Remove a marker before adding more than 60.');return;}
   onChange({...plan,markers:[...plan.markers,{...p,label:label.trim(),kind,id:crypto.randomUUID?.()??`mark-${Date.now()}-${Math.random()}`}]});setLabel('');setMode(hasOutline?'trace':'original');}
  resetTool();setError('');
 }
 const ptext=(p:readonly OutlinePoint[])=>p.map(a=>`${a.x},${a.y}`).join(' ');
 const scale=plan?.metersPerPixel,r=max/155,range=tool==='trace'?clicks:tool==='scale'?clicks:[];
 const factor=unit==='ft'?1/.3048:1,fmt=(n:number)=>n.toLocaleString(undefined,{maximumFractionDigits:1});
 const area=scale&&plan&&confirmed?planArea(plan.points)*(scale*factor)**2:undefined;
 const perimeter=scale&&plan&&confirmed?planPerimeter(plan.points)*scale*factor:undefined;
 const activeTrace=mode==='trace'&&hasOutline&&tool!=='trace';
 const dots=tool==='mark'||(mode==='trace'&&tool!=='trace');
 return <section className="st-bp st-card" aria-labelledby={`${id}-title`}>
  <header className="st-bp-heading"><div><span className="st-bp-kicker">SITE PLAN</span><h3 id={`${id}-title`}>Construction blueprint</h3><p>{plan?plan.source.name:'Start with the real site outline, then place the points the crew needs in the field.'}</p></div>{plan&&<span className={`st-bp-status${plan.checked?' reviewed':''}`}>{hasOutline?(plan.checked?'Outline reviewed':'Review the outline'):'Source only'}</span>}</header>
  <input ref={input} type="file" hidden accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp" aria-label="Upload blueprint image" onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)void upload(f);}}/>
  {!plan&&<div className="st-bp-empty"><p>Keep a byte-for-byte copy of your source. Atlas can trace a closed exterior outline and turn it into a 3D planning model.</p><button type="button" className="primary" disabled={busy} onClick={()=>input.current?.click()}>{busy?'Reading blueprint…':'Upload blueprint'}</button><small>PNG, JPG or WebP · up to 2 MB · processed in this browser, not uploaded to a server</small></div>}
  {plan&&<>
   <div className="st-bp-nav"><div role="group" aria-label="Blueprint view">{([['original','Original'],['trace','Clean outline'],['3d','3D preview']] as const).map(([k,t])=><button type="button" key={k} aria-pressed={mode===k} disabled={busy||(k==='3d'&&!confirmed)} title={k==='3d'&&!confirmed?'Confirm the exterior outline first':undefined} onClick={()=>{choose(k);onChange({...plan,view:k});}}>{t}</button>)}</div>
    <button type="button" className="ghost" disabled={busy} onClick={()=>setReplace(v=>!v)}>{busy?'Reading blueprint…':'Replace blueprint'}</button></div>
   {replace&&<div className="st-bp-help"><span>Replacing the source clears this outline, calibration and field markers.</span><button type="button" onClick={()=>input.current?.click()}>Choose replacement</button><button type="button" onClick={()=>setReplace(false)}>Keep current plan</button></div>}
   <div className="st-bp-sheet">
    {mode==='3d'&&confirmed?<Blueprint3D points={plan.points} width={w} height={h} wallHeight={scale?Math.min(max*1.5,plan.wallM/scale):max*.075} markers={plan.markers.map((m,i)=>({...m,ordinal:i+1})).filter(m=>pointInOutline(m,plan.points))}/>:<div className="st-bp-scroll"><figure style={{width:`calc(min(100%, min(56dvh, 540px) * ${w/h}) * ${zoom})`,aspectRatio:`${w}/${h}`}}>
     {(mode==='original'||tool==='trace'||(activeTrace&&overlay))&&<img src={plan.source.dataUrl} alt="Original uploaded blueprint" className={activeTrace&&overlay?'reference':''} draggable={false}/>}
     <svg viewBox={`0 0 ${w} ${h}`} aria-label={tool?'Blueprint drawing canvas':'Blueprint outline'} tabIndex={tool?0:undefined} className={tool?'drawing':''} onClick={e=>{if(!tool)return;const m=e.currentTarget.getScreenCTM();if(!m)return;const p=new DOMPoint(e.clientX,e.clientY).matrixTransform(m.inverse());if(p.x>=0&&p.y>=0&&p.x<=w&&p.y<=h)tap({x:Math.round(p.x*10)/10,y:Math.round(p.y*10)/10});}}
      onKeyDown={e=>{if(!tool)return;const q=cursor??{x:w/2,y:h/2},n=(e.shiftKey?10:1)*max/400;if(e.key==='Enter'||e.key===' '){e.preventDefault();tap(q);return;}
       const d=({ArrowUp:[0,-n],ArrowDown:[0,n],ArrowLeft:[-n,0],ArrowRight:[n,0]} as Record<string,number[]>)[e.key];if(d){e.preventDefault();setCursor({x:Math.min(w,Math.max(0,q.x+d[0])),y:Math.min(h,Math.max(0,q.y+d[1]))});}}}>
      {activeTrace&&<polygon data-testid="clean-outline" points={ptext(plan.points)} fill={overlay?'rgba(49,122,111,.15)':'#e4f0ee'} stroke="#165b52" vectorEffect="non-scaling-stroke" strokeWidth="2" strokeLinejoin="round"/>}
      {range.length>0&&<><polyline points={ptext(range)} fill="none" stroke="#20665d" vectorEffect="non-scaling-stroke" strokeWidth={2}/>{range.map((p,i)=><circle key={i} cx={p.x} cy={p.y} r={r} fill="#174d47" stroke="#fff" vectorEffect="non-scaling-stroke" strokeWidth={1.5}/>)}</>}
      {!tool&&mode==='trace'&&plan.reference&&<line x1={plan.reference.a.x} y1={plan.reference.a.y} x2={plan.reference.b.x} y2={plan.reference.b.y} stroke="#647782" vectorEffect="non-scaling-stroke" strokeDasharray="4 4"/>}
      {dots&&plan.markers.map((m,i)=><g key={m.id}><circle cx={m.x} cy={m.y} r={r*1.7} fill="#165b52" stroke="#fff" vectorEffect="non-scaling-stroke"/><text x={m.x} y={m.y} fill="#fff" textAnchor="middle" dominantBaseline="central" fontSize={r*1.95}>{i+1}</text></g>)}
      {tool==='mark'&&clicks[0]&&<circle cx={clicks[0].x} cy={clicks[0].y} r={r*2} fill="#fff" stroke="#165b52" vectorEffect="non-scaling-stroke" strokeWidth={2}/>}
      {tool&&cursor&&<path d={`M${cursor.x-r*2} ${cursor.y}h${r*4}M${cursor.x} ${cursor.y-r*2}v${r*4}`} stroke="#865821" vectorEffect="non-scaling-stroke" strokeWidth={2}/>}
     </svg></figure></div>}
    <div className="st-bp-caption"><span>{mode==='original'&&!tool?`Original image · ${w} × ${h} px`:mode==='3d'?'Schematic exterior · no interior walls inferred':hasOutline?`${plan.points.length} corners · same source coordinates`:'No closed outline found. Trace the exterior corners manually.'}</span>{mode!=='3d'&&<div role="group" aria-label="Drawing zoom"><button type="button" aria-label="Zoom out drawing" disabled={zoom<=1} onClick={()=>setZoom(v=>Math.max(1,v-.5))}>−</button><button type="button" onClick={()=>setZoom(1)} aria-label="Reset drawing zoom">{Math.round(zoom*100)}%</button><button type="button" aria-label="Zoom in drawing" disabled={zoom>=3} onClick={()=>setZoom(v=>Math.min(3,v+.5))}>+</button></div>}</div>
   </div>
   {mode==='3d'&&<div className="st-bp-help"><span>{scale?`Wall height ${plan.wallM.toFixed(1)} m is an estimate, not read from the drawing.${plan.wallM/scale>max*1.5?' Height limited to fit the preview.':''}`:'Not to scale. Calibrate the drawing for dimensions; wall height is illustrative.'}</span>{scale&&<label>Wall height (m) <input type="number" aria-label="Wall height in meters" min="1" max="30" step=".1" value={plan.wallM} onChange={e=>{const wallM=Number(e.target.value);if(wallM>=1&&wallM<=30)onChange({...plan,wallM});}}/></label>}</div>}
   {!tool&&<div className="st-bp-actions">{mode==='trace'&&hasOutline&&<label><input type="checkbox" checked={overlay} onChange={e=>setOverlay(e.target.checked)}/> Overlay original</label>}
    {hasOutline&&!plan.checked&&mode==='trace'&&<button type="button" className="primary" onClick={()=>{onChange({...plan,checked:true});setOverlay(false);}}>Confirm exterior outline</button>}
    {plan.checked&&mode==='trace'&&<button type="button" onClick={()=>onChange({...plan,checked:false})}>Reopen outline review</button>}
    <button type="button" className={!hasOutline?'primary':''} onClick={()=>begin('trace')}>{hasOutline?'Redraw outline':'Trace outline'}</button><button type="button" onClick={()=>begin('scale')}>{scale?'Recalibrate scale':'Calibrate scale'}</button><button type="button" onClick={()=>begin('mark')}>Place field marker</button></div>}
   {tool&&<div className="st-bp-edit"><b>{tool==='trace'?'Trace the perimeter':tool==='scale'?'Calibrate with a known distance':'Place a field marker'}</b><span>{tool==='trace'?'Place exterior corners in order. Finish closes the last edge.':tool==='scale'?'Pick both ends of a known span, then enter its length.':'Pick the location on the drawing.'} Keyboard: arrows and Enter.</span>
    <div className="st-bp-actions">{tool==='trace'&&<><output>{clicks.length} corners</output><button type="button" disabled={!clicks.length} onClick={()=>setClicks(v=>v.slice(0,-1))}>Undo corner</button></>}
     {tool==='scale'&&<><label>Known length <input type="number" min="0.01" step="any" value={len} onChange={e=>setLen(e.target.value)}/></label><select aria-label="Length unit" value={unit} onChange={e=>setUnit(e.target.value as 'm'|'ft')}><option value="m">Meters</option><option value="ft">Feet</option></select><output>{clicks.length}/2 points</output></>}
     {tool==='mark'&&<><select aria-label="Marker type" value={kind} onChange={e=>setKind(e.target.value as BlueprintMarker['kind'])}>{MARKER_KINDS.map(k=><option key={k}>{k}</option>)}</select><input aria-label="Marker name" placeholder="e.g. East loading door" maxLength={70} value={label} onChange={e=>setLabel(e.target.value)}/></>}
     <button type="button" className="primary" onClick={finish}>{tool==='trace'?'Finish outline':tool==='scale'?'Set scale':'Save marker'}</button><button type="button" onClick={()=>{resetTool();setError('');}}>Cancel</button></div></div>}
   {(scale||plan.markers.length>0)&&<div className="st-bp-field"><p>{scale&&`User-calibrated scale${area!==undefined&&perimeter!==undefined?` · approx. ${fmt(area)} ${unit}² enclosed · ${fmt(perimeter)} ${unit} perimeter`:''}.`}{plan.markers.length>0&&` ${plan.markers.length} field marker${plan.markers.length===1?'':'s'}.`}</p>{plan.markers.length>0&&<ol>{plan.markers.map(m=><li key={m.id}><span><b>{m.label}</b> · {m.kind}{hasOutline&&!pointInOutline(m,plan.points)?' · outside current outline':''}</span><button className="ghost" type="button" aria-label={`Remove marker ${m.label}`} onClick={()=>onChange({...plan,markers:plan.markers.filter(x=>x.id!==m.id)})}>Remove</button></li>)}</ol>}</div>}
   <p className="st-bp-limit">{hasOutline&&!plan.checked?'This draft may follow a sheet border or a room instead of the building. Compare it with the original and redraw if needed. Confirm the exterior before using 3D, dimensions or a clean-outline export. ':'Use the original drawing for reference. '}For coordination only; verify dimensions, clearance and routing in the field.</p>
  </>}
  <div className="st-bp-actions">{plan&&<button type="button" className="ghost" aria-expanded={backup==='copy'} onClick={()=>{setError('');setBackup(v=>v==='copy'?null:'copy');}}>Blueprint backup</button>}<button type="button" className="ghost" aria-expanded={backup==='restore'} onClick={()=>{setError('');setBackup(v=>v==='restore'?null:'restore');}}>Restore blueprint backup</button></div>
  {backup==='copy'&&plan&&<div className="st-field-copy"><p>Copy this text to a local file before refreshing the shared Artifact. It contains the original image, outline, scale reference and field markers.</p><textarea aria-label="Blueprint backup text" readOnly value={JSON.stringify({format:'network-atlas-blueprint-v1',blueprint:plan})} onFocus={e=>e.currentTarget.select()}/></div>}
  {backup==='restore'&&<div className="st-field-copy"><p>{plan?'Restoring replaces the current blueprint and its field markers. ':''}Paste your saved blueprint text here.</p><textarea aria-label="Paste blueprint backup" maxLength={2_760_000} value={backupInput} onChange={e=>setBackupInput(e.target.value)}/><div><button type="button" className="primary" disabled={!backupInput.trim()||busy} onClick={()=>void restore()}>Restore saved blueprint</button></div></div>}
  {error&&<p className="st-bp-error" role="alert">{error}</p>}
 </section>;
}
