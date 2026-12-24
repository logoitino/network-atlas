import {cageOf,seatedModule} from './fitting';
import {portAdminPhrase} from './cli/intents';
import {modulesForKind,slotModule,vendorCheck,opticLine} from './opticsCatalog';
import {memo} from 'react';
import {portDisplayName} from './portNames';
import {hasFacilityPanel} from './dc/devicePower';
import {at,blank,make,carrier,cableLabel,cableTypesForPair,CABLE_TYPES,endpointConnectorText,medium,ports,type Board,type CableType,type Device,type Endpoint,type Kind,type PortProfile} from './board';
import {portMedium} from './board';
import {deviceOnline,linkDetail,portOptic,transceivers,type OpticKind} from './hardware';
import {opticsForPort} from './hardware';
import {applianceModels,deviceModelLabel,isApplianceModel,isReference,realPortName,references,type ApplianceModel,type Reference} from './references';
import {Faceplate,panelSpec} from './Faceplate';
import {PortDeepDive,DeviceHealth} from './PortDetail';
import {mountNote} from './board';
import {deviceRole} from './roles';
/** v33: the Model list only offers swaps of the same form and role (a laptop never lists towers or cameras). */
function sameFormModels(d:Device){if(d.kind==='switch'||d.kind==='router'||d.kind==='firewall')return applianceModels[d.kind];let cur='',role='';try{cur=panelSpec(d).shape;role=deviceRole(d);}catch{return applianceModels[d.kind];}
 // same product family too: a console server or an AI compute tray is not a swap for a general-purpose server (QA37 HW-4)
 const fam=(k:string)=>/^opengear|^zpe-nodegrid/.test(k)?'console':/^gb300|^q3400|^sn5600/.test(k)?'ai':/^(yosemite|tioga|grand-teton|bryce)/.test(k)?'ocp':'general',curFam=fam(d.modelKey||applianceModels[d.kind][0].key);
 return applianceModels[d.kind].filter(m=>{if(m.key===(d.modelKey||applianceModels[d.kind][0].key))return true;if(fam(m.key)!==curFam)return false;try{const t={...d,modelKey:m.key,reference:undefined};return panelSpec(t).shape===cur&&deviceRole(t)===role;}catch{return true;}});}
import {portProfile} from './switching';
import {SwitchProfileEditor} from './PortSettings';
import {portSupportsSfp28Dac} from './physicalPorts';
import {cableAt,opposite,profileMatches,wantedProfile} from './builderGuide';

export type MapFocus={kind:'device';id:string}|{kind:'port';device:string;port:string};

/** Equipment library: every modeled product, grouped the way a network team thinks about gear. */
export type LibraryItem={kind:Kind;model:string;brand:string;label:string;sub:string};
export const libraryGroups:{id:string;label:string;kinds:Kind[]}[]=[
 {id:'switching',label:'Switching',kinds:['switch']},
 {id:'routing',label:'Routing',kinds:['router']},
 {id:'security',label:'Security',kinds:['firewall']},
 {id:'compute',label:'Servers',kinds:['server']},
 {id:'wireless',label:'Wireless & voice',kinds:['ap','phone']},
 {id:'endpoints',label:'Endpoints',kinds:['workstation']},
 {id:'cabling',label:'Structured cabling',kinds:['patch']},
 {id:'power',label:'Rack power',kinds:['power']},
];
export function libraryItems(kind:Kind):LibraryItem[]{
 const own=applianceModels[kind].map(m=>{const [label,...rest]=m.model.split(' · ');return {kind,model:m.key as string,brand:m.brand,label,sub:(rest.join(' · ')||catalogLabel(kind))+(/^pdu-/.test(m.key)?' · PDU · power strip':'')};});
 const refs=kind==='switch'?Object.entries(references).map(([id,r])=>({kind,model:'reference:'+id,brand:r.brand,label:r.model.split(' · ')[0],sub:`${r.sfp}×SFP28 · ${r.qsfp}×QSFP28`})):[];
 return [...own,...refs];
}
const catalogLabel=(k:Kind)=>({switch:'Switch',router:'Router',firewall:'Firewall',server:'Server',workstation:'Workstation',patch:'Patch panel',ap:'Access point',phone:'IP phone',power:'Rack power'} as Record<Kind,string>)[k];
/** Kept for the 3D/rack toolbars and older tests: one default per family. */
export const paletteItems:{kind:Kind;label:string;hint:string}[]=libraryGroups.flatMap(g=>g.kinds).map(kind=>({kind,label:catalogLabel(kind),hint:libraryItems(kind)[0].label}));

/** Small to-scale-ish preview of the real panel, drawn with the same component as the map. */
/** Memoised by kind+model (v32 perf): the tray shows dozens of these; re-drawing them on every Builder render cost ~100 ms. */
export const PanelPreview=memo(function PanelPreview({kind,model}:{kind:Kind;model:string}){
 const d:Device={...make(kind,0),...(model.startsWith('reference:')?{reference:model.slice(10) as Reference,modelKey:undefined}:{modelKey:model as ApplianceModel})};
 const s=panelSpec(d),pad=8;
 return <svg className="panel-preview" viewBox={`${-s.w/2-pad} ${-s.h/2-pad} ${s.w+pad*2+(s.shape==='laptop'?20:0)} ${s.h+pad*2}`} aria-hidden="true" preserveAspectRatio="xMidYMid meet"><Faceplate board={previewBoard} device={d} lod={0}/></svg>;
})
const previewBoard=blank();

function Glyph({kind}:{kind:Kind}){
 // Small schematic glyphs (not product drawings) so tiles are scannable without emoji.
 const p={fill:'none',stroke:'currentColor',strokeWidth:1.6,strokeLinecap:'round' as const,strokeLinejoin:'round' as const};
 return <svg viewBox="0 0 32 20" aria-hidden="true" className="palette-glyph">
  {kind==='switch'&&<><rect x="2" y="5" width="28" height="10" rx="2" {...p}/>{[7,11,15,19].map(x=><rect key={x} x={x} y="9" width="2.4" height="2.4" fill="currentColor"/>)}<rect x="24" y="8.5" width="3.5" height="3" {...p}/></>}
  {kind==='router'&&<><circle cx="16" cy="10" r="7" {...p}/><path d="M11 10h10M16 5v10M13 7l3-2 3 2M13 13l3 2 3-2" {...p}/></>}
  {kind==='firewall'&&<><rect x="4" y="4" width="24" height="12" rx="1.5" {...p}/><path d="M4 10h24M12 4v6M20 10v6" {...p}/></>}
  {kind==='server'&&<><rect x="5" y="2.5" width="22" height="6.5" rx="1.5" {...p}/><rect x="5" y="11" width="22" height="6.5" rx="1.5" {...p}/><circle cx="23" cy="5.8" r="1" fill="currentColor"/><circle cx="23" cy="14.2" r="1" fill="currentColor"/></>}
  {kind==='workstation'&&<><rect x="7" y="3" width="18" height="11" rx="1.5" {...p}/><path d="M4 17h24" {...p}/></>}
  {kind==='ap'&&<><circle cx="16" cy="11" r="6" {...p}/><path d="M9 5a10 10 0 0 1 14 0M6 2a14 14 0 0 1 20 0" {...p}/></>}
  {kind==='phone'&&<><rect x="8" y="3" width="18" height="14" rx="2" {...p}/><rect x="4" y="4" width="4" height="12" rx="2" {...p}/><path d="M12 7h10" {...p}/></>}
  {kind==='patch'&&<><rect x="2" y="6" width="28" height="8" rx="1.5" {...p}/>{[6,10,14,18,22,26].map(x=><circle key={x} cx={x} cy="10" r="1.3" fill="currentColor"/>)}</>}
 </svg>;
}
export {Glyph as PaletteGlyph};

export function DeviceCard({board,device,onPatch,onPort,onClose,onChassis,onCLI,onDelete}:{board:Board;device:Device;onPatch:(delta:Partial<Device>,msg:string)=>void;onPort:(port:string)=>void;onClose:()=>void;onChassis:()=>void;onCLI:()=>void;onDelete:()=>void}){
 const d=device;
 return <>
  <header className="map-card-head">
   <div><span className="map-card-kicker">{d.kind==='patch'?'Passive':deviceOnline(d)?'Online':'Off'}</span><strong>{d.name}</strong></div>
   <button className="map-card-close" aria-label="Close" onClick={onClose}>×</button>
  </header>
  <label>Name<input key={`${d.id}:${d.name}`} defaultValue={d.name} maxLength={40} onBlur={e=>{const name=e.target.value.trim();if(name&&name!==d.name)onPatch({name},'Device renamed.');else e.target.value=d.name;}} onKeyDown={e=>{if(e.key==='Enter')(e.target as HTMLInputElement).blur();}}/></label>
  <label>Model<select aria-label="Card hardware model" value={d.reference||d.modelKey||applianceModels[d.kind][0].key} onChange={e=>{const v=e.target.value;if(isReference(v))onPatch({reference:v,modelKey:undefined},`${d.name}: ${references[v].brand} ${references[v].model}. Check its links.`);else if(isApplianceModel(d.kind,v))onPatch({reference:undefined,modelKey:v},`${d.name}: model changed. Check its links.`);}}>{sameFormModels(d).map(m=><option key={m.key} value={m.key}>{m.brand} · {m.model}</option>)}{d.kind==='switch'&&Object.entries(references).map(([id,r])=><option key={id} value={id}>{r.brand} · {r.model}</option>)}</select></label>
  {panelSpec(d).note&&<p className="map-card-note">{panelSpec(d).note}</p>}
  {mountNote(board,d)&&<p className="map-card-note">{mountNote(board,d)}</p>}
  <DeviceHealth board={board} device={d} onPort={onPort}/>
  <p className="map-card-sub">Ports · click one to configure it, or drag from its dot on the map to cable it.</p>
  {(()=>{const all=ports(d),chip=(p:string)=>{
   const c=cableAt(board,{device:d.id,port:p}),far=c&&opposite(c,{device:d.id,port:p}),peer=far&&at(board,far.device);
   const state=!c?'free':carrier(board,c)?'up':'down';
   return <button key={p} className={`map-port-chip chip-${state}`} onClick={()=>onPort(p)} title={portDisplayName(d,p,'long')}>
    <span className="chip-name">{portDisplayName(d,p,'short')}</span><small>{!c?'Free':`${state==='up'?'Up':'Down'} → ${peer?.name??'?'}`}</small>
   </button>;};
   const used=all.filter(p=>cableAt(board,{device:d.id,port:p})),free=all.filter(p=>!used.includes(p));
   if(all.length<=12)return <div className="map-card-ports">{all.map(chip)}</div>;
   return <><div className="map-card-ports">{used.map(chip)}{free.slice(0,Math.max(0,6-used.length)).map(chip)}</div>
    <details className="all-ports"><summary>All {all.length} ports · {used.length} cabled</summary><div className="port-mini-grid">{all.map(p=>{const c=cableAt(board,{device:d.id,port:p});return <button key={p} className={`mini-port ${!c?'free':carrier(board,c)?'up':'down'}`} onClick={()=>onPort(p)} title={portDisplayName(d,p,'long')}>{portDisplayName(d,p,'short')}</button>;})}</div></details></>;
  })()}
  <div className="map-card-row">
   {d.kind!=='patch'&&<button onClick={()=>onPatch({power:!d.power},`${d.name}: power ${d.power?'off':'on'}.`)}>{d.power?'Power off':'Power on'}</button>}
   <button onClick={onChassis}>360° view</button>
   {d.kind!=='patch'&&d.kind!=='power'&&!hasFacilityPanel(d)&&<button onClick={onCLI}>CLI</button>}
   <button className="danger-btn" onClick={onDelete}>Delete</button>
  </div>
 </>;
}

export function PortCard({board,device,port,onPatch,onBoard,onBack,onClose,note,onExplain,onModule}:{/** v72: open the module picker for this cage */onModule?:(e:{device:string;port:string})=>void;board:Board;device:Device;port:string;onPatch:(delta:Partial<Device>,msg:string)=>void;onBoard:(next:Board,msg:string)=>void;onBack:()=>void;onClose:()=>void;note:(m:string)=>void;onExplain?:(e:{device:string;port:string})=>void}){
 const d=device,p=port,end:Endpoint={device:d.id,port:p};
 const c=cableAt(board,end),far=c&&opposite(c,end),peer=far&&at(board,far.device);
 const rec=wantedProfile(board,d,p),current=d.kind==='switch'?portProfile(d,p):undefined;
 const others=c?{...board,cables:board.cables.filter(x=>x.id!==c.id)}:board;
 const swaps=c?cableTypesForPair(others,c.a,c.b):[];
 const optic=portOptic(d,p);
 const opticChoices=opticsForPort(d,p).filter(k=>k!=='DAC'||k===optic||portSupportsSfp28Dac(d,p)).map(k=>[k,transceivers[k]] as const);
 function apply(profile:PortProfile){onPatch({portProfiles:{...d.portProfiles,[p]:profile}},`${d.name} ${realPortName(d,p)}: ${profile.mode==='access'?`access VLAN ${profile.vlan}`:`trunk allows ${profile.allowed.join(', ')}`}.`);}
 return <>
  <header className="map-card-head">
   <div><button className="map-card-back" onClick={onBack} aria-label={`Back to ${d.name}`}>‹ {d.name}</button><strong>{portDisplayName(d,p,'long')}</strong></div>
   <button className="map-card-close" aria-label="Close" onClick={onClose}>×</button>
  </header>
  <p className="map-card-sub mono">{endpointConnectorText(d,p)}</p>
  <div className={`map-card-status ${!c?'is-free':carrier(board,c)?'is-up':'is-down'}`} aria-live="polite">
   {!c?<><strong>Not cabled</strong><p>Drag from this port’s dot to a highlighted port on another device.</p></>:<>
    <strong>{carrier(board,c)?'Carrier up':'Carrier down'} · {cableLabel(c)}</strong>
    <p>To {peer?.name} · {peer&&far?realPortName(peer,far.port):''}</p>
    {!carrier(board,c)&&<p>{linkDetail(board,c).reason}</p>}
   </>}
  </div>
  {onExplain&&<button className="explain-btn" onClick={()=>onExplain({device:d.id,port:p})}>Why this port, cable &amp; module?</button>}
  {onModule&&cageOf(d,p)&&<button className="explain-btn" onClick={()=>onModule({device:d.id,port:p})}>{seatedModule(d,p)==='empty'?'Fit a module…':'Module options…'}</button>}
  <PortDeepDive key={`${d.id}:${p}`} board={board} device={d} port={p}/>
  {rec&&current&&(profileMatches(current,rec.profile)?<p className="map-card-ok">✓ {rec.profile.mode==='access'?`Access VLAN ${rec.profile.vlan}`:`Trunk · ${rec.profile.allowed.join(', ')}`} — matches what this link needs.</p>:<div className="map-card-rec"><p>{rec.why}</p><button className="primary" onClick={()=>apply(rec.profile)}>{rec.profile.mode==='access'?`Apply access VLAN ${rec.profile.vlan}`:`Set trunk · allow ${rec.profile.allowed.join(', ')}`}</button></div>)}
  {current&&<details className="map-card-more" open={!rec}><summary>Port mode · {current.mode==='access'?`access ${current.vlan}`:`trunk ${current.allowed.join(',')}`}</summary><SwitchProfileEditor key={`${d.id}:${p}:${JSON.stringify(current)}`} profile={current} apply={apply} note={note}/></details>}
  {!current&&d.kind!=='patch'&&<label>Device VLAN<input type="number" min="1" max="4094" key={`${d.id}:${d.vlan}`} defaultValue={d.vlan} onBlur={e=>{const v=Number(e.target.value);if(Number.isInteger(v)&&v>=1&&v<=4094){if(v!==d.vlan)onPatch({vlan:v},`${d.name}: VLAN ${v}.`);}else{e.target.value=String(d.vlan);note('Use a VLAN from 1 through 4094.');}}}/></label>}
  {portMedium(d,p)==='fiber'&&d.kind!=='patch'&&<label>Optic<select aria-label="Card port optic" value={optic} onChange={e=>{const o=e.target.value as OpticKind;onPatch({optics:{...d.optics,[p]:o},opticPn:Object.fromEntries(Object.entries(d.opticPn??{}).filter(([k])=>k!==p))},`${d.name} ${realPortName(d,p)}: ${transceivers[o].short}.`);}}>{opticChoices.map(([k,o])=><option key={k} value={k}>{o.short}</option>)}</select></label>}
  {portMedium(d,p)==='fiber'&&d.kind!=='patch'&&optic&&optic!=='empty'&&(()=>{/* v42: brand + part number of the seated module, with the host's vendor-coding verdict */
   const brand=panelSpec(d).brand,mods=modulesForKind(optic,brand),cur=slotModule(d,p,optic,brand),picked=d.opticPn?.[p],chk=vendorCheck(brand,picked?cur:undefined),coded=!picked&&cur?.brand==='Generic MSA';if(!mods.length)return null;
   return <div className="map-card-module"><label>Module<select aria-label="Card port module" value={coded?'':cur?.pn??''} onChange={e=>{const m=mods.find(x=>x.pn===e.target.value);if(!m)return;onPatch({opticPn:{...d.opticPn,[p]:m.pn}},`${d.name} ${realPortName(d,p)}: ${m.brand} ${m.pn} seated.${vendorCheck(brand,m).level==='ok'?'':` ${vendorCheck(brand,m).reason}`}`);}}>
    {coded&&<option value="">{brand}’s own module</option>}{mods.map(m=>{const v=vendorCheck(brand,m);return <option key={m.brand+m.pn} value={m.pn}>{m.brand==='Generic MSA'?'Generic':m.brand} {m.pn}{v.level==='errdisable'?' — not supported here':v.level==='warn'?' — 3rd-party (warning)':''}</option>;})}</select></label>
    {cur&&<p className="map-card-optic">{coded?opticLine(undefined,cur.type):opticLine(cur)}</p>}
    {chk.level!=='ok'&&<p className={chk.level==='errdisable'?'map-card-warn err':'map-card-warn'} role="note">{chk.reason}{chk.override?<> — override: <code>{chk.override.split('\n')[0]}</code></>:null}</p>}</div>;})()}
  {c&&swaps.length>1&&<label>Installed cable<select aria-label="Installed cable" value={c.type??''} onChange={e=>{const t=e.target.value as CableType;onBoard({...board,cables:board.cables.map(x=>x.id===c.id?{...x,type:t,media:CABLE_TYPES[t].media}:x)},`Swapped to ${CABLE_TYPES[t].label}.`);}}>{!c.type&&<option value="">Legacy link</option>}{swaps.map(t=><option key={t} value={t}>{CABLE_TYPES[t].label}</option>)}</select></label>}
  <div className="map-card-row">
   {d.kind!=='patch'&&<button onClick={()=>onPatch({disabled:d.disabled.includes(p)?d.disabled.filter(x=>x!==p):[...d.disabled,p]},`${d.name} ${realPortName(d,p)}: ${portAdminPhrase(d,p,d.disabled.includes(p))}.`)}>{d.disabled.includes(p)?'Enable port':'Disable port'}</button>}
   {c&&<button className="danger-btn" onClick={()=>onBoard({...board,cables:board.cables.filter(x=>x.id!==c.id)},`Unplugged ${cableLabel(c)} from ${d.name} ${realPortName(d,p)}.`)}>Unplug cable</button>}
  </div>
 </>;
}

export {deviceModelLabel};
