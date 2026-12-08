import {at,carrier,cableLabel,cableTypeProblem,cableTypesForPair,CABLE_TYPES,endpointConnectorText,medium,ports,type Board,type CableType,type Device,type Endpoint,type PortProfile} from './board';
import {portMedium} from './board';
import {commandsFor} from './cli/intents';
import {deviceOnline,hardwareCoach,hasDualPsu,linkDetail,portOptic,psuPair,transceivers,type OpticKind,psuBays} from './hardware';
import {opticsForPort} from './hardware';
import {deviceModelLabel,realPortName} from './references';
import {portProfile} from './switching';
import {SwitchProfileEditor} from './PortSettings';
import {physicalPortForSlot,portSupportsSfp28Dac} from './physicalPorts';
import {cableAt,nextPracticeConfig,nextPracticeLink,noEnd,opposite,profileMatches,wantedProfile} from './builderGuide';

export function endpointLabel(board:Board,e:Endpoint){
 const d=at(board,e.device);return !d?'Not selected':e.port?`${d.name} · ${realPortName(d,e.port)}`:d.name;
}

function EndpointPicker({board,side,end,other,onChange}:{board:Board;side:'A'|'B';end:Endpoint;other:Endpoint;onChange:(e:Endpoint)=>void}){
 const d=at(board,end.device);
 return <fieldset className="wire-end">
  <legend>{side==='A'?'A · Start port':'B · Far-end port'}</legend>
  <label>Device<select aria-label={`${side} device`} value={end.device} onChange={e=>onChange({device:e.target.value,port:''})}><option value="">Choose device</option>{board.devices.filter(x=>x.id!==other.device||x.id===end.device).map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
  <label>Port<select aria-label={`${side} port`} value={end.port} disabled={!d} onChange={e=>onChange({...end,port:e.target.value})}><option value="">Choose port</option>{d&&ports(d).map(p=>{
   const selected={device:d.id,port:p},busy=Boolean(cableAt(board,selected)),fit=other.port&&cableTypesForPair(board,other,selected).length>0;
   return <option key={p} value={p} disabled={busy&&p!==end.port}>{realPortName(d,p)} ({p}){busy?' · occupied':fit?' · fits':''}</option>;
  })}</select></label>
  {d&&end.port&&<p className="workflow-meta endpoint-connector">{endpointConnectorText(d,end.port)}</p>}
 </fieldset>;
}

export function WiringPanel({board,start,end,type,onStart,onEnd,onType,onConnect,onInspect,onBuild,onConfigure,onConfigurePort}:{board:Board;start:Endpoint;end:Endpoint;type:CableType;onStart:(e:Endpoint)=>void;onEnd:(e:Endpoint)=>void;onType:(t:CableType)=>void;onConnect:()=>void;onInspect:(id:string)=>void;onBuild:()=>void;onConfigure:()=>void;onConfigurePort:(e:Endpoint)=>void}){
 const complete=Boolean(start.port&&end.port),fits=complete?cableTypesForPair(board,start,end):[];
 const issueType=medium(start.port)==='fiber'&&medium(end.port)==='fiber'?'om4-lc-lc':'cat6-ethernet';
 const error=complete&&!fits.length?cableTypeProblem(board,start,end,issueType):'';
 const practice=nextPracticeLink(board);
 const d=at(board,start.device);
 const matches=start.port?board.devices.flatMap(dev=>ports(dev).filter(p=>cableTypesForPair(board,start,{device:dev.id,port:p}).length>0)).length:0;
 return <>
  <h2>Connect two ports</h2>
  <p className="workflow-copy">Drag from one port dot to another on the map — compatible free ports light up and the right cable is chosen for you. Or pick exact endpoints here.</p>
  {board.devices.length<2?<div className="workflow-hint"><strong>Two devices are needed.</strong><p>Add another device before patching a link.</p><button onClick={onBuild}>Add equipment</button></div>:<>
   {practice&&<div className="workflow-hint"><strong>Next practice link</strong><p>{practice.purpose}</p><button onClick={()=>{onStart(practice.a);onEnd(practice.b);}}>Use this port pair</button></div>}
   <EndpointPicker board={board} side="A" end={start} other={end} onChange={onStart}/>
   <EndpointPicker board={board} side="B" end={end} other={start} onChange={onEnd}/>
   {error?<p className="workflow-error" aria-live="polite">{error}</p>:complete&&fits.length?<>
    <label>Cable type<select aria-label="Cable type" value={type} onChange={e=>onType(e.target.value as CableType)}>{fits.map(t=><option key={t} value={t}>{CABLE_TYPES[t].label}</option>)}</select></label>
    <p className="workflow-meta">{CABLE_TYPES[type].connector} · {CABLE_TYPES[type].category}</p>
   </>:start.port&&d?<p className="workflow-meta">{matches?`${matches} compatible free ${matches===1?'port':'ports'} found. Matching ports are lit on the 2D map.`:'No compatible free ports. Check the destination connector or install matching optics in Configure.'}</p>:null}
   {(error||start.port&&!matches)&&<div className="workflow-row wire-repair">{start.port&&<button onClick={()=>onConfigurePort(start)}>Check A port settings</button>}{end.port&&<button onClick={()=>onConfigurePort(end)}>Check B port settings</button>}</div>}
   <div className="workflow-row"><button className="primary" disabled={!complete||!fits.length} onClick={onConnect}>Create direct link</button>{(start.device||end.device)&&<button onClick={()=>{onStart(noEnd());onEnd(noEnd());}}>Reset ends</button>}</div>
   {board.cables.length>0&&!practice&&<button onClick={onConfigure}>Continue to Configure</button>}
  </>}
  {board.cables.length>0&&<details className="link-inventory"><summary>Installed links ({board.cables.length})</summary><ul className="cable-list">{board.cables.map(c=><li key={c.id}><span>{endpointLabel(board,c.a)} ↔ {endpointLabel(board,c.b)}</span><small>{c.type?cableLabel(c):`Legacy ${c.media} link`} · {carrier(board,c)?'Carrier up':'Carrier down'}</small><button onClick={()=>onInspect(c.id)}>Inspect link</button></li>)}</ul></details>}
 </>;
}

export function ConfigurePanel({board,device,port,onDevice,onPort,onPatch,note,onFocus,onManage,onVerify}:{board:Board;device:Device|undefined;port:string;onDevice:(id:string)=>void;onPort:(port:string)=>void;onPatch:(delta:Partial<Device>,msg:string)=>void;note:(message:string)=>void;onFocus:(e:Endpoint)=>void;onManage:()=>void;onVerify:()=>void}){
 const task=nextPracticeConfig(board);
 const d=device,p=d&&(ports(d).includes(port)?port:ports(d)[0]);
 const end=d&&p?{device:d.id,port:p}:undefined;
 const attached=end&&cableAt(board,end),far=attached&&end&&opposite(attached,end);
 const activeProfile=d?.kind==='switch'&&p?portProfile(d,p):undefined;
 const rec=d&&p?wantedProfile(board,d,p):undefined;
 const coach=hardwareCoach(board,d,p);
 const physical=d&&p?physicalPortForSlot(d,p):undefined;
 const currentOptic=d&&p?portOptic(d,p):'empty';
 const opticChoices=d&&p?opticsForPort(d,p).filter(k=>k!=='DAC'||k===currentOptic||portSupportsSfp28Dac(d,p)).map(k=>[k,transceivers[k]] as const):[];
 const cliPort=d&&p?realPortName(d,p):'';
 /* v41: in this switch's own syntax (src/cli/intents.ts); GUI-managed switches get their click path */
 const commands=rec&&p&&d?(()=>{const r=commandsFor(d,rec.profile.mode==='access'?'access-port':'trunk-port',rec.profile.mode==='access'?{port:p,vlan:rec.profile.vlan}:{port:p,vlans:rec.profile.allowed});return r.kind==='cli'?r.lines:r.kind==='gui'?r.steps:[];})():[];
 function apply(profile:PortProfile){if(!d||!p)return;onPatch({portProfiles:{...d.portProfiles,[p]:profile}},`${d.name} ${realPortName(d,p)}: ${profile.mode==='access'?`access VLAN ${profile.vlan}`:`trunk allows ${profile.allowed.join(', ')}`}.`);}
 return <>
  <h2>Configure the selected port</h2>
  <p className="workflow-copy">Select a device and interface. The tutor uses the far end and current settings to suggest what to change.</p>
  {task&&(task.device!==d?.id||task.port!==p)&&<div className="workflow-hint"><strong>Next practice setting</strong><p>{endpointLabel(board,task)}</p><button onClick={()=>onFocus(task)}>Open next port</button></div>}
  <label>Device<select aria-label="Selected device" value={d?.id??''} onChange={e=>onDevice(e.target.value)}><option value="">Choose device</option>{board.devices.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
  {d&&p&&<>
   <p className="workflow-meta">{deviceModelLabel(d)} · {d.kind==='patch'?'Passive':deviceOnline(d)?'Online':'Off'}</p>
   <label>Interface<select aria-label="Configure port" value={p} onChange={e=>onPort(e.target.value)}>{ports(d).map(slot=><option key={slot} value={slot}>{realPortName(d,slot)} ({slot}){cableAt(board,{device:d.id,port:slot})?' · wired':''}</option>)}</select></label>
   <p className="workflow-meta endpoint-connector">{endpointConnectorText(d,p)}</p>
   <div className="workflow-hint" aria-live="polite">
    <strong>{attached?`${carrier(board,attached)?'Carrier up':'Carrier down'} · ${attached.type?cableLabel(attached):`Legacy ${attached.media} link`}`:d.kind==='patch'?'Passive LC port':'Port is not cabled'}</strong>
    {attached&&far&&<p>Far end: {endpointLabel(board,far)}</p>}
    {attached&&!carrier(board,attached)?<p>{linkDetail(board,attached).reason}</p>:rec?<p>{activeProfile&&profileMatches(activeProfile,rec.profile)?'Configuration matches the recommended profile. ':''}{rec.why}</p>:<p>{d.kind==='switch'&&attached?'Carrier is physical. Verify the path separately to check VLAN forwarding.':coach.body}</p>}
    {rec&&activeProfile&&!profileMatches(activeProfile,rec.profile)&&<button className="primary" onClick={()=>apply(rec.profile)}>{rec.profile.mode==='access'?`Apply access VLAN ${rec.profile.vlan}`:`Set trunk · allow ${rec.profile.allowed.join(', ')}`}</button>}
   </div>
   {d.kind!=='patch'&&<>
    <div className="workflow-row"><button onClick={()=>onPatch({disabled:d.disabled.includes(p)?d.disabled.filter(x=>x!==p):[...d.disabled,p]},`${d.name} ${realPortName(d,p)}: port ${d.disabled.includes(p)?'enabled':'disabled'}.`)}>{d.disabled.includes(p)?'Enable port':'Disable port'}</button><button onClick={()=>onPatch({power:!d.power},`${d.name}: power ${d.power?'off':'on'}.`)}>{d.power?'Power off':'Power on'}</button></div>
    {d&&portMedium(d,p)==='fiber'&&<label>{physical?.opticalRates?'Port optic / DAC mode':'Legacy optic setting'}<select aria-label="Port optic" value={currentOptic} onChange={e=>{const optic=e.target.value as OpticKind;onPatch({optics:{...d.optics,[p]:optic}},`${d.name} ${realPortName(d,p)}: ${transceivers[optic].short}.`);}}>{opticChoices.map(([id,o])=><option key={id} value={id}>{o.short}{id==='DAC'&&!portSupportsSfp28Dac(d,p)?' (not supported on this cage)':''}</option>)}</select></label>}
    {activeProfile?<details className="port-settings"><summary>Manual switch settings</summary><SwitchProfileEditor key={`${d.id}:${p}:${JSON.stringify(activeProfile)}`} profile={activeProfile} apply={apply} note={note}/></details>:<label>Endpoint VLAN<input type="number" min="1" max="4094" key={`${d.id}:${d.vlan}`} defaultValue={d.vlan} onBlur={e=>{const v=Number(e.target.value);if(Number.isInteger(v)&&v>=1&&v<=4094){if(v!==d.vlan)onPatch({vlan:v},`${d.name}: VLAN ${v}.`);}else{e.target.value=String(d.vlan);note('Use a VLAN from 1 through 4094.');}}}/></label>}
    {hasDualPsu(d.kind)&&psuBays(d).length>=2&&<details><summary>Power modules</summary><div className="workflow-row">{psuPair(d).map((seated,i)=><button key={i} aria-pressed={seated} onClick={()=>{const next=psuPair(d);next[i]=!seated;onPatch({psus:next},`${d.name}: PSU ${i+1} ${seated?'unseated':'seated'}.`);}}>PSU {i+1} · {seated?'seated':'out'}</button>)}</div></details>}
    {commands.length>0&&<details><summary>Show IOS-style practice commands</summary><pre className="workflow-commands">{commands.join('\n')}</pre><p className="fine">Cu/Fo are simulator aliases. On physical gear, use the exact interface name for that model and software.</p></details>}
    <button onClick={onManage}>Open simulated CLI</button>
   </>}
  </>}
  {!task&&board.cables.length>0&&<div className="workflow-row"><button onClick={onVerify}>Continue to Verify</button></div>}
 </>;
}
