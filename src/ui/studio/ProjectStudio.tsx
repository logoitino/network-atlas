/* v46 Project Studio: one home for planning, designing, buying, building, executing and handing over a network — from a
   home to a data center. Left stepper Plan → Design → Materials → Build → Execute → Handover; each step works on the same
   project (saved locally), opens the planned network in the Builder / Diagram / Data Center / World, and links to the
   Field Handbook for the why. Data: studioData.ts (planner's studio.ts + learn's handbook.ts when they land). */
import {useLayoutEffect,useEffect,useMemo,useState} from 'react';
import {useSessionField} from '../../motion/useSessionField.ts';
import {PHASES,studio,handbook,defaultRequirements,smartFor,inferredFor,typicalUsers,type Phase,type Requirements,type Scale,type CheckStatus,type Mop} from './studioData.ts';
import {requestRun,openHandbook,requestLink} from './bridge.ts';
const phaseScroll=new Map<Phase,number>();
import {requestLearnScreen} from '../../motion/navTarget.ts';
import {DRILL_DECKS,PROJECT_DRILL_DECKS,type DrillDeckId} from '../../learn/drills.ts';
import {ProTip} from './ProTip.tsx';
import {HandbookPanel} from './HandbookPanel.tsx';
import {BlueprintStudio} from './BlueprintStudio.tsx';
import {blueprintFiles,confirmedExterior,outlineSvg,parseBlueprintBackup,verifyPlanImage,type Blueprint} from './blueprint.ts';
import {ConstructionLogistics} from './ConstructionLogistics.tsx';
import {logisticsFiles,logisticsSummary,type LogisticsPlan} from './logistics.ts';
import {buildEstimatePdf,estimateCsv,estimatePackFiles,estimateRows,estimateSummary,formatMoney,laborDetailLabel} from './estimating.ts';
import {logisticsBackup,MAX_LOGISTICS_BACKUP,restoreLogisticsBackup} from './constructionBackup.ts';
import {zip} from '../../export/files.ts';
import {unitSystem,M2_TO_FT2} from '../../planner/units.ts';
import {matchSearch} from '../../search.ts';
import {SearchBar} from '../SearchBar.tsx';
import './studio.css';

type Project={req:Requirements;step:Phase;done:Record<string,boolean>;mopDone:Record<string,boolean>;updated:number;blueprint?:Blueprint;logistics?:LogisticsPlan;/** fields the user typed (scale changes keep them) */edited?:string[]};
const KEY='atlas.studio.project';
const load=():Project=>{try{const j=JSON.parse(localStorage.getItem(KEY)??'');if(j?.req){
 if(j.blueprint)try{j.blueprint=parseBlueprintBackup(JSON.stringify({format:'network-atlas-blueprint-v1',blueprint:j.blueprint}));}catch{delete j.blueprint;}
 if(j.logistics)try{j.logistics=restoreLogisticsBackup(logisticsBackup(j.logistics));}catch{delete j.logistics;}
 return j;}}catch{/* fresh */}return {req:defaultRequirements(),step:'plan',done:{},mopDone:{},updated:Date.now()};};
const SCALES:{id:Scale;label:string;hint:string}[]=[{id:'home',label:'Home',hint:'A house or flat: one router, mesh Wi-Fi'},{id:'soho',label:'Small office',hint:'Up to ~20 people'},{id:'branch',label:'Branch',hint:'A site of 20–200 people'},{id:'campus',label:'Campus',hint:'Several buildings, core + access'},{id:'datacenter',label:'Data center',hint:'Racks, leaf/spine, A+B power'},{id:'ai-pod',label:'AI pod',hint:'GPU racks, rail-optimised fabric'}];
const ICON:Record<CheckStatus,string>={pass:'✓',warn:'!',fail:'✕'};
export type StudioNav=(to:'network'|'datacenter'|'world',o?:{diagram?:boolean;lab?:string|import('../../board.ts').Board;name?:string})=>void;

let draft:Project|undefined;
const verifiedImages=new WeakSet<Blueprint['source']>();
if(typeof window!=='undefined')window.addEventListener('atlas:studio-new',()=>{draft=undefined;phaseScroll.clear();});
export function lastStudioPhase():Phase{return (draft??load()).step;}
export function ProjectStudio({onNavigate,phase,onPhase,onOpenPlans}:{onNavigate:StudioNav;phase?:Phase;onPhase:(phase:Phase)=>void;onOpenPlans?:()=>void}){
 const [project,setP]=useState<Project>(()=>draft??load());
 const p=useMemo(()=>phase&&phase!==project.step?{...project,step:phase}:project,[project,phase]);
 const [imageResult,setImageResult]=useState<{source:Blueprint['source'];error:string}>();
 const source=p.blueprint?.source,imageError=imageResult?.source===source?imageResult?.error:undefined;
 const blueprint=source&&verifiedImages.has(source)?p.blueprint:undefined;
 const checkingImage=Boolean(source&&!blueprint&&!imageError);
 useEffect(()=>{if(!source||verifiedImages.has(source))return;let active=true;
  void verifyPlanImage(source).then(()=>{if(active){verifiedImages.add(source);setImageResult({source,error:''});}},e=>{if(active)setImageResult({source,error:(e as Error).message});});
  return()=>{active=false;};},[source]);
 useLayoutEffect(()=>{draft=p;if(p!==project)setP(p);},[p,project]);
 const [studioFilter,setStudioFilter]=useState('');
 /* the workspace fills the window under the top bar exactly (nothing scrolls the page; each column scrolls) */
 useEffect(()=>{window.scrollTo(0,0);const w=document.querySelector('.workspaces') as HTMLElement|null;if(!w)return;const set=()=>document.documentElement.style.setProperty('--atlas-topbar-h',`${Math.round(w.getBoundingClientRect().height)}px`);set();const ro=new ResizeObserver(set);ro.observe(w);return()=>ro.disconnect();},[]);
 useEffect(()=>{try{localStorage.setItem(KEY,JSON.stringify(p));}catch{/* private mode */}},[p]);
 useEffect(()=>{const f=()=>{setP({req:defaultRequirements(),step:'plan',done:{},mopDone:{},updated:Date.now()});};window.addEventListener('atlas:studio-new',f);return()=>window.removeEventListener('atlas:studio-new',f);},[]);
 /* the Field Handbook opens beside the Studio (Why? on a check, Handbook on a material, Pro tip ▸ More) */
 const [hb,setHb]=useState<{card?:string}|null>(null),[showPass,setShowPass]=useState(false),[moreOpen,setMoreOpen]=useSessionField('studio.more',false);
 useEffect(()=>{const f=(e:Event)=>setHb({card:(e as CustomEvent<string>).detail||undefined});window.addEventListener('atlas:handbook',f);return()=>window.removeEventListener('atlas:handbook',f);},[]);
 const edited=new Set(p.edited??[]);const inferred=inferredFor(p.req.scale,p.req.users,p.req.vendor);
 /* one list: each field under More options carries the planner's reason for its value (or says it is yours) */
 const why=(k:string)=>{const x=inferred.find(i=>i.key===k);return x?<small className="st-why-line">{edited.has(k)?'Your choice.':x.why}</small>:null;};
 const r=p.req,design=useMemo(()=>studio.design(r),[r]),materials=useMemo(()=>studio.materials(r,design),[r,design]),phases=useMemo(()=>studio.build(r,design),[r,design]),mops=useMemo(()=>studio.mops(r,design),[r,design]);
 const [fieldCopy,setFieldCopy]=useState(false),[logCopy,setLogCopy]=useState<'backup'|'restore'|null>(null),[logText,setLogText]=useState(''),[logError,setLogError]=useState('');
 useEffect(()=>{if(p.step!=='handover'){setFieldCopy(false);setLogCopy(null);setLogText('');setLogError('');}},[p.step]);
 const buildPhaseHours=useMemo(()=>phases.reduce((sum,ph)=>sum+(ph.hours??ph.tasks.reduce((ts,t)=>ts+(t.hours??0),0)),0),[phases]);
 const estCtx=useMemo(()=>({buildPhaseHours,users:r.users,wiredDrops:r.wired,deadline:r.deadline}),[buildPhaseHours,r.users,r.wired,r.deadline]);
 const est=useMemo(()=>estimateSummary(p.logistics,materials,estCtx),[p.logistics,materials,estCtx]);
 const field=useMemo(()=>logisticsSummary(p.logistics,materials),[p.logistics,materials]);
 const scaleLabel=SCALES.find(s=>s.id===r.scale)?.label;
 const pdfInput=useMemo(()=>({projectName:r.name||'New project',scaleLabel,vendorLabel:r.vendor,redundancyLabel:r.redundancy,plan:p.logistics,materials,...estCtx}),[r.name,scaleLabel,r.vendor,r.redundancy,p.logistics,materials,estCtx]);
 const set=(patch:Partial<Project>)=>setP(x=>({...x,...patch,updated:Date.now()}));
 /* constraints are recorded per field (constraints.floorAreaM2 …) so a typed floor area survives a scale change while the UPS runtime still follows it */
 const setReq=(patch:Partial<Requirements>)=>setP(x=>{const ed=new Set(x.edited??[]);for(const k of Object.keys(patch))if(k==='constraints'){for(const c of new Set([...Object.keys(patch.constraints??{}),...Object.keys(x.req.constraints??{})]))if((patch.constraints as Record<string,unknown>)[c]!==(x.req.constraints as Record<string,unknown>|undefined)?.[c])ed.add(`constraints.${c}`);}else if(k!=='scale')ed.add(k);
  /* v45 QA P1-10: a new project type brings its own sensible defaults for everything the user has not typed */
  let req={...x.req,...patch};
  if((patch.scale&&patch.scale!==x.req.scale)||(patch.users!==undefined&&patch.users!==x.req.users)||(patch.vendor&&patch.vendor!==x.req.vendor)){
   /* the three quick answers: the planner infers the rest (smartDefaults); a new scale also gets its typical head count unless typed */
   const users=patch.users??(patch.scale&&!ed.has('users')?typicalUsers(patch.scale):req.users);
   const base=smartFor(req.scale,users,req.vendor);for(const [k,v] of Object.entries(base))if(k==='constraints'){const mine=Object.fromEntries(Object.entries(req.constraints??{}).filter(([c])=>ed.has(`constraints.${c}`)));req.constraints={...(v as Requirements['constraints']),...mine};}else if(k!=='scale'&&k!=='vendor'&&(k==='users'||!ed.has(k)))(req as Record<string,unknown>)[k]=v;req.users=users;
   if(!('servers' in base)&&!ed.has('servers'))delete req.servers;} /* a data-centre server count does not follow you to a branch */
  return {...x,req,edited:[...ed],updated:Date.now()};});
 const setC=(c:'floorAreaM2'|'upsMinutes',v:number|undefined)=>{const n={...(p.req.constraints??{})};if(v===undefined||!(v>0))delete n[c];else n[c]=v;setReq({constraints:n});};
 /* floor area is stored in m² (the planner's unit) and typed in the reader's unit; no rounding on the way in, so ft² round-trips */
 const us=unitSystem()==='us',areaUnit=us?'ft²':'m²',fa=r.constraints?.floorAreaM2,dcScale=r.scale==='datacenter'||r.scale==='ai-pod';
 const go=(s:Phase)=>onPhase(s);
 const allTasks=phases.flatMap(ph=>ph.tasks.flatMap(t=>t.checklist.map((c,i)=>`${ph.id}/${t.id}/${i}`)));
 const doneN=allTasks.filter(k=>p.done[k]).length,mopN=mops.flatMap(m=>m.steps.map((_,i)=>`${m.id}/${i}`)),mopDoneN=mopN.filter(k=>p.mopDone[k]).length;
 const stepState=(s:Phase):'done'|'warn'|''=>s==='plan'?(r.name&&r.users?'done':''):s==='design'?(design.checks.some(c=>c.status==='fail')?'warn':'done'):s==='materials'?(materials.length?'done':''):s==='build'?(doneN===allTasks.length&&allTasks.length?'done':''):s==='execute'?(mopDoneN===mopN.length&&mopN.length?'done':''):'';
 const idx=PHASES.findIndex(x=>x.id===p.step),cur=PHASES[idx];
 return <main className={`studio${hb?' with-hb':''}`} aria-label="Project Studio">
  <aside className="st-rail" aria-label="Project steps">
   <header><small>Project</small><strong title={r.name}>{r.name||'Untitled project'}</strong><span className="st-scale">{scaleLabel}</span>
    {onOpenPlans&&<div className="st-mode-seg" role="group" aria-label="Studio workspace"><button type="button" aria-pressed={true}>Studio</button><button type="button" aria-pressed={false} onClick={onOpenPlans} title="Open Floor Plans & Low-Voltage Takeoff (#plans)">Floor Plans</button></div>}
   </header>
   <ol className="st-steps">{PHASES.map((s,i)=><li key={s.id}><button type="button" aria-current={s.id===p.step?'step':undefined} className={`st-step ${stepState(s.id)}`} onClick={()=>go(s.id)} title={`${s.label} (${i+1})`}>
    <span className="st-num" aria-hidden="true">{stepState(s.id)==='done'?'✓':i+1}</span><span><b>{s.label}</b><small>{s.id==='build'?`${doneN}/${allTasks.length} checks`:s.id==='execute'?`${mopDoneN}/${mopN.length} steps`:s.id==='design'?`${design.checks.filter(c=>c.status==='pass').length}/${design.checks.length} checks pass`:s.id==='materials'?`${est.totalLines} lines · ${formatMoney(est.grandTotal)}`:''}</small></span></button></li>)}</ol>
   <footer><button type="button" className="ghost" onClick={()=>openHandbook()} title="Field Handbook — tips for every phase">📘 Field Handbook</button><small className="st-src">{studio.source==='stub'?'Preview data':'Planner data'}</small></footer>
  </aside>
  <section className="st-main" aria-labelledby="st-title">
   <header className="st-head"><div><small>Step {idx+1} of {PHASES.length}</small><h2 id="st-title">{cur.label}</h2><p>{cur.blurb}</p></div>
    {(['design','materials','build','execute'] as Phase[]).includes(p.step)&&<div style={{minWidth:240,maxWidth:340,flex:'1 1 240px'}}>
     <SearchBar value={studioFilter} onChange={setStudioFilter} ariaLabel={`Filter ${cur.label.toLowerCase()}`} placeholder={`Filter ${cur.label.toLowerCase()} (device, check, material, task, MOP)…`} compact/>
    </div>}
    <ProTip ctx={{where:'studio',phase:p.step,scale:r.scale}}/></header>
   <div className="st-body" key={p.step} ref={el=>{if(el)el.scrollTop=phaseScroll.get(p.step)??0;}} onScroll={e=>phaseScroll.set(p.step,e.currentTarget.scrollTop)}>
    {p.step==='plan'&&<div className="st-form st-quick" role="group" aria-label="Plan requirements">
     {/* v46 QA P1-6: three questions — the planner (smartDefaults) fills the rest, each choice with its reason, under More options */}
     <fieldset className="st-wide st-scales"><legend>1 · What are you building?</legend>{SCALES.map(s=><label key={s.id} className={r.scale===s.id?'on':''}><input type="radio" name="scale" checked={r.scale===s.id} onChange={()=>setReq({scale:s.id})}/><b>{s.label}</b><small>{s.hint}</small></label>)}</fieldset>
     <label><span>2 · How many people?</span><input aria-label="People" type="number" min={1} value={r.users} onChange={e=>setReq({users:Math.max(1,+e.target.value)})}/></label>
     <label><span>3 · Any vendor preference?</span><select aria-label="Vendor" value={r.vendor} onChange={e=>setReq({vendor:e.target.value as Requirements['vendor']})}><option value="any">No preference</option><option value="cisco">Cisco</option><option value="arista">Arista</option><option value="juniper">Juniper</option><option value="aruba">HPE Aruba</option></select></label>
     <div className="st-actions st-wide"><button type="button" className="primary" disabled={!r.name} onClick={()=>go('design')}>Design it →</button>{onOpenPlans&&<button type="button" onClick={onOpenPlans} title="Calibrate 2D floor plans, trace walls, stamp APs/drops & calculate cable takeoff">Floor Plans &amp; Takeoff</button>}</div>
     <details className="st-wide st-more" open={moreOpen} onToggle={e=>setMoreOpen((e.currentTarget as HTMLDetailsElement).open)}><summary>More options — {inferred.length} chosen for you, each with why</summary>
      <div className="st-form st-more-fields">
     <label className="st-wide"><span>Project name</span><input aria-label="Project name" value={r.name} onChange={e=>setReq({name:e.target.value})} required aria-invalid={!r.name||undefined}/>{!r.name&&<span className="field-error">Give the project a name.</span>}</label>
     <label><span>Sites / buildings</span><input aria-label="Sites / buildings" type="number" min={1} value={r.sites} onChange={e=>setReq({sites:Math.max(1,+e.target.value)})}/>{why('sites')}</label>
     <label><span>Wired drops</span><input type="number" min={0} aria-label="Wired drops" aria-describedby="st-help-wired" value={r.wired} onChange={e=>setReq({wired:Math.max(0,+e.target.value)})}/><span className="field-help" id="st-help-wired">Desks, printers, APs — one cable each</span>{why('wired')}</label>
     <label><span>Cameras</span><input aria-label="Cameras" type="number" min={0} value={r.cameras} onChange={e=>setReq({cameras:Math.max(0,+e.target.value)})}/>{why('cameras')}</label>
     <label className="st-check"><input type="checkbox" checked={r.wireless} onChange={e=>setReq({wireless:e.target.checked})}/><span>Wi-Fi for everyone</span>{why('wireless')}</label>
     <label className="st-check"><input type="checkbox" checked={r.voice} onChange={e=>setReq({voice:e.target.checked})}/><span>IP phones (PoE)</span>{why('voice')}</label>
     <label><span>Redundancy</span><select aria-label="Redundancy" value={r.redundancy} onChange={e=>setReq({redundancy:e.target.value as Requirements['redundancy']})}><option value="none">None — lowest cost</option><option value="dual-uplink">Dual uplinks</option><option value="dual-isp">Dual uplinks + dual ISP</option></select>{why('redundancy')}</label>
     <label><span>Budget</span><select aria-label="Budget" value={r.budget??''} onChange={e=>setReq({budget:(e.target.value||undefined) as Requirements['budget']})}><option value="">Not set</option><option value="low">Low — essentials</option><option value="medium">Medium — recommended</option><option value="high">High — best available</option></select>{why('budget')}</label>
     <label><span>Growth headroom (%)</span><input aria-label="Growth headroom" type="number" min={20} value={r.growthPct??20} onChange={e=>setReq({growthPct:Math.max(20,+e.target.value)})}/>{why('growthPct')}</label>
     {(r.wireless||inferred.some(i=>i.key==='constraints.floorAreaM2'))&&<label><span>Floor area to cover ({areaUnit})</span><input aria-label="Floor area" type="number" min={0} placeholder="Not set" value={fa?Math.round(us?fa*M2_TO_FT2:fa):''} onChange={e=>setC('floorAreaM2',e.target.value===''?undefined:(us?+e.target.value/M2_TO_FT2:+e.target.value))}/>{why('constraints.floorAreaM2')}</label>}
     <label><span>UPS runtime (minutes)</span><input aria-label="UPS runtime" type="number" min={0} placeholder="None" value={r.constraints?.upsMinutes??''} onChange={e=>setC('upsMinutes',e.target.value===''?undefined:+e.target.value)}/>{why('constraints.upsMinutes')}</label>
     {(dcScale||r.servers!==undefined)&&<label><span>Servers</span><input aria-label="Servers" type="number" min={0} value={r.servers??0} onChange={e=>setReq({servers:Math.max(0,+e.target.value)})}/>{why('servers')}</label>}
     <label><span>Go-live</span><input aria-label="Go-live" type="date" value={r.deadline??''} onChange={e=>setReq({deadline:e.target.value||undefined})}/></label>
     <label className="st-wide"><span>Notes</span><textarea aria-label="Notes" rows={2} value={r.notes??''} onChange={e=>setReq({notes:e.target.value})} placeholder="Anything special: listed building, outdoor APs, existing gear to reuse…"/></label>
      </div>
     </details>
    </div>}
    {p.step==='design'&&<>
     {checkingImage?<p role="status">Checking the saved blueprint image…</p>:<>{imageError&&<p className="st-bp-error" role="alert">{imageError} Upload the original again or restore a valid backup.</p>}<BlueprintStudio plan={blueprint} onChange={next=>{verifiedImages.add(next.source);set({blueprint:next});}}/></>}
     <div className="st-card"><h3>The planned network <small>{design.summary}</small></h3>
      <table className="st-table"><thead><tr><th>Role</th><th>Model</th><th>Qty</th><th>Why</th></tr></thead><tbody>{design.devices.filter(d=>!studioFilter.trim()||matchSearch(studioFilter,`${d.role} ${d.model}`,d.why)>=0).map(d=><tr key={d.role}><td>{d.role}</td><td>{d.model}</td><td className="n">{d.qty}</td><td>{d.why}</td></tr>)}</tbody></table>
      <div className="st-actions" role="group" aria-label="Open the design">
       <button type="button" className="primary" onClick={()=>onNavigate('network',{lab:design.lab,name:r.name})}>Open in Network Builder</button>
       <button type="button" onClick={()=>onNavigate('network',{diagram:true,lab:design.lab,name:r.name})}>Diagram</button>
       <button type="button" onClick={()=>onNavigate('datacenter',{lab:design.lab,name:r.name})}>Data Center</button>
       <button type="button" onClick={()=>onNavigate('world',{lab:design.lab,name:r.name})}>World</button></div></div>
     <div className="st-card"><h3>Design checks <small>{design.checks.filter(c=>c.status==='fail').length} fail · {design.checks.filter(c=>c.status==='warn').length} warn · {design.checks.filter(c=>c.status==='pass').length} pass</small></h3><ul className="st-checks">{[...design.checks.filter(c=>c.status==='fail'),...design.checks.filter(c=>c.status==='warn'),...design.checks.filter(c=>c.status==='pass').slice(0,showPass||studioFilter.trim()?undefined:3)].filter(c=>!studioFilter.trim()||matchSearch(studioFilter,c.title,`${c.detail} ${c.fix??''}`)>=0).map(c=><li key={c.id} className={`st-${c.status}`}><span className="st-badge" aria-label={c.status}>{ICON[c.status]}</span><div><b>{c.title}</b><p>{c.detail}</p>{c.fix&&c.status!=='pass'&&<p className="st-fix"><b>Fix:</b> {c.fix}{/Plan/.test(c.fix)&&<button type="button" className="ghost" onClick={()=>go('plan')}>Go to Plan</button>}</p>}</div>{c.handbook&&<button type="button" className="ghost st-why" onClick={()=>openHandbook(c.handbook)}>Why?</button>}</li>)}</ul>{!studioFilter.trim()&&design.checks.filter(c=>c.status==='pass').length>3&&<button type="button" className="ghost" onClick={()=>setShowPass(v=>!v)}>{showPass?'Fold the passing checks':`Show all ${design.checks.filter(c=>c.status==='pass').length} passing checks`}</button>}</div>
     <div className="st-card"><h3>Protocols &amp; skill drills for this {scaleLabel?.toLowerCase()} build</h3>
      <p className="field-help">Drill the exact protocols this design relies on with fresh procedural reps, or compare protocols side-by-side before building.</p>
      <div className="st-drills">{PROJECT_DRILL_DECKS[r.scale].map((did:DrillDeckId)=>{const dk=DRILL_DECKS.find(x=>x.id===did)!;return <button key={did} type="button" onClick={()=>{requestLearnScreen({kind:'drills',deck:did});onNavigate('network');}}>{dk.layer} · {dk.title} ↻</button>;})}
       <button type="button" className="ghost" onClick={()=>{requestLearnScreen({kind:'protolab'});onNavigate('network');}}>Protocol Lab ▸</button></div></div>
    </>}
    {p.step==='materials'&&<div className="st-card"><h3>Materials <small>{materials.reduce((a,m)=>a+m.qty,0)} items · Est. {formatMoney(est.grandTotal)}</small></h3>
     <table className="st-table"><thead><tr><th>Item</th><th>Qty</th><th>Category</th><th>Why this</th><th aria-label="Handbook"/></tr></thead><tbody>{materials.filter(m=>!studioFilter.trim()||matchSearch(studioFilter,m.item,`${m.category} ${m.why}`)>=0).map(m=><tr key={m.item}><td>{m.item}</td><td className="n">{m.qty} {m.unit}</td><td><span className={`st-cat c-${m.category}`}>{m.category}</span></td><td>{m.why}</td><td>{m.handbook&&<button type="button" className="ghost" onClick={()=>openHandbook(m.handbook)}>Handbook</button>}</td></tr>)}</tbody></table>
     <div className="st-actions">
      <button type="button" onClick={()=>download(`${slug(r.name)}-materials.csv`,'text/csv',['Item,Qty,Unit,Category,Why',...materials.map(m=>[m.item,m.qty,m.unit,m.category,m.why].map(csv).join(','))].join('\n'))}>Export CSV</button>
      <button type="button" onClick={()=>downloadBytes(`${slug(r.name)}-estimate-logistics.pdf`,'application/pdf',buildEstimatePdf(pdfInput))}>Export PDF (.pdf)</button>
     </div></div>}
    {p.step==='materials'&&<ConstructionLogistics plan={p.logistics} onChange={logistics=>set({logistics})} materials={materials} view="materials" onGoBuild={()=>go('build')} projectName={r.name} scaleLabel={scaleLabel} vendorLabel={r.vendor} estimateCtx={estCtx} onDownloadText={download} onDownloadBytes={downloadBytes}/>}
    {p.step==='build'&&<ConstructionLogistics plan={p.logistics} onChange={logistics=>set({logistics})} materials={materials} view="build"/>}
    {p.step==='build'&&<div className="st-board">{phases.map(ph=>{const tasks=studioFilter.trim()?ph.tasks.filter(t=>matchSearch(studioFilter,`${ph.title} ${t.title}`,`${t.role??''} ${t.checklist.join(' ')}`)>=0):ph.tasks;if(studioFilter.trim()&&!tasks.length)return null;const keys=ph.tasks.flatMap(t=>t.checklist.map((_,i)=>`${ph.id}/${t.id}/${i}`)),n=keys.filter(k=>p.done[k]).length;
     return <section key={ph.id} className="st-col" aria-label={ph.title}><header><b>{ph.title}</b><small>{n}/{keys.length}{ph.hours?` · ${ph.hours} h`:''}</small><progress max={keys.length} value={n}/></header>
      {tasks.map(t=><div key={t.id} className="st-task"><b>{t.title}</b>{(t.role||t.hours)&&<small className="st-role">{t.role}{t.hours?` · ${t.hours} h`:''}</small>}{t.checklist.map((c,i)=>{const k=`${ph.id}/${t.id}/${i}`;return <label key={k} className="st-check"><input type="checkbox" checked={Boolean(p.done[k])} onChange={e=>set({done:{...p.done,[k]:e.target.checked}})}/><span>{c}</span></label>;})}</div>)}</section>;})}</div>}
    {p.step==='execute'&&<div className="st-mops"><p className="field-help">Type it / Do it for me / Verify / Roll back run on the live board in the Network Builder (load the design first: Design ▸ Open in Network Builder).</p>{mops.filter(m=>!studioFilter.trim()||matchSearch(studioFilter,m.title,m.steps.map(s=>`${s.title} ${s.device??''} ${s.commands.join(' ')}`).join(' '))>=0).map((m,mi)=><MopCard key={m.id} open={Boolean(studioFilter.trim())||mi===0} m={m} done={p.mopDone} onDone={(k,v)=>set({mopDone:{...p.mopDone,[k]:v}})} onRun={()=>onNavigate('network')}/>)}</div>}
    {p.step==='handover'&&<div className="st-card"><h3>Project pack</h3>
     <ul className="st-pack"><li>✓ Requirements and design ({design.devices.length} roles, {design.checks.length} checks)</li><li>✓ Materials &amp; estimate ({est.totalLines} lines · {formatMoney(est.grandTotal)} total · {est.exactLines} exact, {est.referenceLines} est.{est.linkedLines?`, ${est.linkedLines} product links`:''})</li><li>{doneN===allTasks.length?'✓':'○'} Build checklist {doneN}/{allTasks.length}</li><li>{mopDoneN===mopN.length?'✓':'○'} MOPs run {mopDoneN}/{mopN.length}</li>{blueprint&&<li>Blueprint: original image{blueprint.points.length?`, ${confirmedExterior(blueprint)?'reviewed':'draft'} outline`:''} · {blueprint.metersPerPixel?'user-calibrated':'not calibrated'} · {blueprint.markers.length} field markers</li>}{checkingImage&&<li role="status">Checking the saved blueprint image…</li>}{imageError&&<li role="alert">Blueprint omitted: {imageError}</li>}{p.logistics&&<li>Receiving: {field.receivedLines} received · {field.shortLines} short · Work register: {field.openEntries} open · {field.blockedEntries} blocked</li>}{est.leadTimeRisk&&r.deadline&&<li>Schedule risk: longest material lead time ({est.maxLeadTimeDays}d) passes Go-live ({r.deadline})</li>}</ul>
     <div className="st-actions">{studio.pack(design)&&<button type="button" className="primary" disabled={checkingImage} onClick={()=>{const f=studio.pack(design)!;const bp=Object.entries({...blueprintFiles(blueprint),...logisticsFiles(p.logistics,materials)}).map(([name,data])=>({name,data}));downloadBytes(`${slug(r.name)}-project-pack.zip`,'application/zip',zip([...f,...bp,...estimatePackFiles(pdfInput)]));}}>Export project pack (.zip)</button>}
      <button type="button" onClick={()=>downloadBytes(`${slug(r.name)}-estimate-logistics.pdf`,'application/pdf',buildEstimatePdf(pdfInput))}>Export PDF report (.pdf)</button>
      <button type="button" onClick={()=>download(`${slug(r.name)}-estimate-logistics.csv`,'text/csv',estimateCsv(p.logistics,materials,pdfInput))}>Export Estimate CSV (.csv)</button>
      <button type="button" className={studio.pack(design)?'':'primary'} onClick={()=>download(`${slug(r.name)}-project-pack.md`,'text/markdown',pack(p,design,materials,phases,mops,estCtx))}>Summary (Markdown)</button>
      <button type="button" disabled={checkingImage} onClick={()=>download(`${slug(r.name)}-project.json`,'application/json',JSON.stringify({project:{...p,blueprint},design,materials,estimate:{summary:est,lines:estimateRows(p.logistics,materials)},phases,mops},null,1))}>Export JSON</button>
      {blueprint&&confirmedExterior(blueprint)?<button type="button" onClick={()=>download(`${slug(r.name)}-outline.svg`,'image/svg+xml',outlineSvg(blueprint))}>Clean outline (SVG)</button>:null}<button type="button" aria-expanded={fieldCopy} onClick={()=>setFieldCopy(v=>!v)}>Show copyable handoff</button>{p.logistics&&<button type="button" aria-expanded={logCopy==='backup'} onClick={()=>{setLogError('');setLogCopy(v=>v==='backup'?null:'backup');}}>Logistics backup</button>}<button type="button" aria-expanded={logCopy==='restore'} onClick={()=>{setLogError('');setLogCopy(v=>v==='restore'?null:'restore');}}>Restore logistics backup</button></div>
     {logCopy==='backup'&&p.logistics&&<div className="st-field-copy"><p>Copy to a local file to preserve receiving, custom items, product links, pricing, and work entries if browser storage is blocked. Blueprint backups are under Design.</p><textarea readOnly aria-label="Logistics backup text" onFocus={e=>e.currentTarget.select()} value={logisticsBackup(p.logistics)}/></div>}
     {logCopy==='restore'&&<div className="st-field-copy"><p>Restoring replaces the receiving, custom items, pricing/links, and work registers, not the planned materials or the blueprint.</p><textarea aria-label="Paste logistics backup" maxLength={MAX_LOGISTICS_BACKUP} value={logText} onChange={e=>setLogText(e.target.value)}/><div><button type="button" disabled={!logText.trim()} onClick={()=>{try{set({logistics:restoreLogisticsBackup(logText)});setLogCopy(null);setLogText('');setLogError('');}catch(e){setLogError(e instanceof SyntaxError?'Paste the complete logistics backup.':e instanceof Error?e.message:'Invalid logistics backup.');}}}>Restore saved logistics</button></div>{logError&&<p role="alert" className="st-bp-error">{logError}</p>}</div>}
     {fieldCopy&&<div className="st-field-copy"><p>Copy these field notes if file downloads are blocked. The original blueprint is available separately under Design → Blueprint backup.</p><textarea readOnly aria-label="Copyable construction handoff" onFocus={e=>e.currentTarget.select()} value={[`# ${r.name} — construction & estimate coordination`,...Object.entries(logisticsFiles(p.logistics,materials)).map(([name,data])=>`## ${name}\n${data}`),`## project/logistics/estimate.csv\n${estimateCsv(p.logistics,materials,pdfInput)}`,...(blueprint?[`## Blueprint\n${blueprint.source.name} · ${confirmedExterior(blueprint)?'reviewed outline':'not reviewed'} · ${blueprint.metersPerPixel?'user-calibrated':'not calibrated'}`,...blueprint.markers.map(m=>`${m.kind}: ${m.label}`)]:[])].join('\n\n')}/></div>}</div>}
   </div>
   <footer className="st-nav">{idx>0&&<button type="button" onClick={()=>go(PHASES[idx-1].id)}>← {PHASES[idx-1].label}</button>}<span className="lg-spacer"/>{idx<PHASES.length-1&&<button type="button" className="primary" onClick={()=>go(PHASES[idx+1].id)}>{PHASES[idx+1].label} →</button>}</footer>
  </section>
  {hb&&<aside className="st-hb"><HandbookPanel scope="studio" initial={hb.card} onClose={()=>setHb(null)} onLink={l=>{requestLink(l);onNavigate(l.kind==='dc-guide'?'datacenter':'network');}}/></aside>}
 </main>;
}

const CLI=/^(show|display|get|ping|traceroute|tracert|ip |ipconfig|nv |net |run |request |test |copy|write|dir|more|terminal|configure|conf t|interface|end|exit|no |commit|rollback|set |delete )/i;
function MopCard({m,done,onDone,onRun,open}:{m:Mop;done:Record<string,boolean>;onDone:(k:string,v:boolean)=>void;onRun:()=>void;open?:boolean}){
 const run=(x:Parameters<typeof requestRun>[0])=>{requestRun(x);onRun();};
 const n=m.steps.filter((_,i)=>done[`${m.id}/${i}`]).length;
 return <details className="st-card st-mop" aria-label={m.title} open={open}><summary><h3>{m.title} <span className={`st-risk r-${m.risk}`}>{m.risk} risk</span><small>{m.window} · {n}/{m.steps.length} done</small></h3></summary>
  <ol>{m.steps.map((s,i)=>{const k=`${m.id}/${i}`;return <li key={k} className={done[k]?'done':''}><div className="st-mop-head"><b>{s.title}</b>{s.device&&<small>on {s.device}</small>}<label className="st-check"><input type="checkbox" checked={Boolean(done[k])} onChange={e=>onDone(k,e.target.checked)}/><span>Done</span></label></div>
   <pre className="st-cmds">{s.commands.join('\n')}</pre>
   <div className="st-actions"><button type="button" onClick={()=>run({mode:'type',device:s.device,lines:s.commands,label:s.title})} title="Type these into the device's console on the live board">Type it</button>
    <button type="button" className="primary" onClick={()=>run({mode:'do',device:s.device,lines:s.commands,label:s.title})} title="Run them on the live board">Do it for me</button>
    {s.verify?.some(v=>CLI.test(v))?<button type="button" onClick={()=>run({mode:'do',device:s.device,lines:s.verify!.filter(v=>CLI.test(v)),label:`Verify: ${s.title}`})}>Verify</button>:null}
    {s.rollback?.length?<button type="button" className="danger" onClick={()=>run({mode:'do',device:s.device,lines:s.rollback!,label:`Roll back: ${s.title}`})}>Roll back</button>:null}</div>
   {s.verify?.some(v=>CLI.test(v))?<p className="field-help">Verify with: <code>{s.verify.filter(v=>CLI.test(v)).join(' · ')}</code></p>:null}
   {s.verify?.some(v=>!CLI.test(v))?<ul className="st-mop-checks">{s.verify.filter(v=>!CLI.test(v)).map((v,j)=><li key={j}>☐ {v}</li>)}</ul>:null}</li>;})}</ol></details>;
}

const slug=(s:string)=>s.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')||'project';
const csv=(v:unknown)=>{const s=String(v);return /[",\n]/.test(s)?`"${s.replace(/"/g,'""')}"`:s;};
function downloadBytes(name:string,type:string,data:Uint8Array){const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([data as BlobPart],{type}));a.download=name;document.body.appendChild(a);a.click();window.setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove();},0);}
function download(name:string,type:string,text:string){const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([text],{type}));a.download=name;document.body.appendChild(a);a.click();window.setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove();},0);}
function pack(p:Project,d:ReturnType<typeof studio.design>,mats:ReturnType<typeof studio.materials>,phases:ReturnType<typeof studio.build>,mops:Mop[],estCtx:Parameters<typeof estimateSummary>[2]){
 const r=p.req,rows=estimateRows(p.logistics,mats),sum=estimateSummary(p.logistics,mats,estCtx);
 return [`# ${r.name} — project pack`,``,`${d.summary} · vendor ${r.vendor} · redundancy ${r.redundancy}${r.deadline?` · go-live ${r.deadline}`:''}`,``,`## Design`,...d.devices.map(x=>`- ${x.qty} × ${x.model} — ${x.role}: ${x.why}`),``,`### Checks`,...d.checks.map(c=>`- [${c.status.toUpperCase()}] ${c.title} — ${c.detail}${c.fix?` Fix: ${c.fix}`:''}`),``,`## Estimate & Materials (${formatMoney(sum.grandTotal)} total)`,`- Materials & equipment: ${formatMoney(sum.materialsSubtotal)}`,`- ${laborDetailLabel(sum)}: ${formatMoney(sum.laborSubtotal)}`,`- Shipping / Tax / Contingency / Markup: ${formatMoney(sum.shippingTotal+sum.taxTotal+sum.contingencyTotal+sum.markupTotal)}`,``,`| Item | Est. Qty | Unit Cost | Line Total | Vendor / SKU | Product Link |`,`|---|---:|---:|---:|---|---|`,...rows.map(x=>`| ${x.item.trim()} | ${x.billableQty} ${x.unit.trim()} | ${formatMoney(x.unitCost)}${x.costSource==='reference'?'*':''} | ${formatMoney(x.extendedCost)} | ${[x.vendor.trim(),x.sku.trim()].filter(Boolean).join(' ')||'—'} | ${x.productUrl||'—'} |`),``,`## Build`,...phases.flatMap(ph=>[`### ${ph.title}`,...ph.tasks.flatMap(t=>t.checklist.map((c,i)=>`- [${p.done[`${ph.id}/${t.id}/${i}`]?'x':' '}] ${t.title}: ${c}`))]),``,`## MOPs`,...mops.flatMap(m=>[`### ${m.title} (${m.risk} risk, ${m.window})`,...m.steps.flatMap(s=>[`- ${s.title}${s.device?` on ${s.device}`:''}${p.mopDone[`${m.id}/${m.steps.indexOf(s)}`]?' ✓':''}`,'```',...s.commands,'```',...(s.verify?.length?[`  Verify: ${s.verify.join('; ')}`]:[]),...(s.rollback?.length?[`  Rollback: ${s.rollback.join('; ')}`]:[])])]),``,`_Generated by Network Atlas Project Studio · ${new Date(p.updated).toISOString().slice(0,10)}_`].join('\n');
}
export {handbook};
