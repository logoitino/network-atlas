/* v38: Meraki MX — Security & SD-WAN › SD-WAN & traffic shaping (dashboard-style). Uplinks wan1 / wan2, the primary
   uplink and load balancing, flow preferences (traffic class → preferred uplink, fail over on poor performance, or load
   balance), performance classes (latency / jitter / loss), and the uplink health-check target. Writes net.sdwan with
   vendor 'meraki'; status comes from the engine (rt.sdwanStatus). */
import {useMemo,useState} from 'react';
import {ports,type Board,type Device} from '../board';
import type {NetConfig,Sdwan,SdwanRule,SdwanSla} from '../net/types';
import type {NetRuntime} from '../net/types';
import {portDisplayName} from '../portNames';
import {flavorOf as cliFlavorOf} from '../cli/common';

const CLASSES:{id:string;label:string;app?:string;dst?:string}[]=[
 {id:'voice',label:'VoIP & video conferencing',app:'voice'},{id:'video',label:'Video streaming',app:'video'},{id:'saas',label:'SaaS (Microsoft 365, Google Workspace)',app:'saas'},
 {id:'web',label:'Web browsing',app:'web'},{id:'dns',label:'DNS',app:'dns'},{id:'backup',label:'Backup & file sync',app:'backup'}];
/** Meraki's built-in performance classes. */
const BUILTIN:{name:string;sla:Omit<SdwanSla,'id'>}[]=[{name:'VoIP',sla:{latencyMs:150,jitterMs:30,lossPct:5}},{name:'Video',sla:{latencyMs:250,jitterMs:50,lossPct:3}},{name:'Bulk',sla:{latencyMs:600,lossPct:10}}];
type Pref={cls:string;policy:'wan1'|'wan2'|'load-balance';failover:boolean;slaId?:number};

/** The MX's two Internet ports (printed "Internet 1/2" or "WAN 1/2"), else the first two ports. */
export function merakiWans(d:Device):[string,string]{
 const ps=ports(d),named=ps.filter(p=>/internet|wan/i.test(portDisplayName(d,p,'long')));const two=(named.length>=2?named:ps).slice(0,2);
 return [two[0]??'Cu1',two[1]??two[0]??'Cu2'];
}
/** Meraki MX security appliances only (MX64 / MX68 / MX85 / MX105 …) — never Juniper's MX routers (MX204, MX480): the
    model family / vendor decides, not the model number. */
export function isMerakiMx(d:Device):boolean{
 if(!(d.kind==='firewall'||d.kind==='router'))return false;const k=(d.modelKey??'').toLowerCase();
 try{const f=String(cliFlavorOf(d));if(f==='meraki')return true;if(f&&f!=='webui'&&f!=='none')return false;}catch{/* fall through */}
 return /^mx(6[47]|68|7[5]|8[45]|95|10[05]|250|450)\b/.test(k)||/meraki/.test(k);
}

function fromSdwan(sw:Sdwan|undefined):{prefs:Pref[];classes:(SdwanSla&{name:string})[]}{
 const names=((sw as unknown as {classNames?:Record<number,string>})?.classNames)??{};
 const hc=sw?.healthChecks?.[0],classes=(hc?.sla??BUILTIN.map((b,i)=>({id:i+1,...b.sla}))).map(s=>({...s,name:names[s.id]??BUILTIN[s.id-1]?.name??`Class ${s.id}`}));
 const prefs=(sw?.rules??[]).map(r=>({cls:r.app?.[0]??'web',policy:r.mode==='load-balance'?'load-balance' as const:r.members[0]===2?'wan2' as const:'wan1' as const,failover:r.mode==='sla',slaId:r.slaIds?.[0]}));
 return {prefs,classes};
}

export function MerakiSdwan({board,device:d,rt,apply,note}:{board:Board;device:Device;rt?:NetRuntime;apply:(n:NetConfig,cmds:string[])=>void;note:(m:string)=>void}){
 const net=d.net??{},sw=net.sdwan as Sdwan|undefined,[w1,w2]=merakiWans(d);
 const init=useMemo(()=>fromSdwan(sw),[sw]);
 const [enabled,setEnabled]=useState(sw?.enabled??false),[primary,setPrimary]=useState<1|2>(((sw?.members??[]).find(m=>(m.cost??0)===0)?.id as 1|2)??1),[lb,setLb]=useState(sw?.implicit==='load-balance');
 const [target,setTarget]=useState(sw?.healthChecks?.[0]?.server?.[0]??'8.8.8.8'),[prefs,setPrefs]=useState<Pref[]>(init.prefs),[classes,setClasses]=useState(init.classes);
 const st=(()=>{try{return rt?.sdwanStatus?.(board,d.id);}catch{return undefined;}})();
 const wanName=(n:1|2)=>{const l=portDisplayName(d,n===1?w1:w2,'long').replace(/\s*\([^)]*\)/g,'').trim();return /^wan\s*\d/i.test(l)?l:`WAN ${n} · ${l}`;}; /* "WAN 1 · Internet 1", never "WAN 1 · WAN 1" */
 function save(){
  if(!/^[\w.:-]+$/.test(target.trim()))return note('Enter a health-check target: an IP address or hostname (8.8.8.8, or the HQ VPN peer).');
  for(const c of classes)if([c.latencyMs,c.jitterMs,c.lossPct].some(v=>v!==undefined&&(!Number.isFinite(v)||v<0)))return note(`Performance class "${c.name}": thresholds must be 0 or more.`);
  const members=[{id:1,iface:w1,cost:primary===1?0:10},{id:2,iface:w2,cost:primary===2?0:10}];
  const rules:SdwanRule[]=prefs.map((p,i)=>{const cls=CLASSES.find(c=>c.id===p.cls);const pref=p.policy==='wan2'?[2,1]:[1,2];
   return {id:i+1,name:cls?.label??p.cls,app:cls?.app?[cls.app]:undefined,dst:cls?.dst?[cls.dst]:undefined,
    mode:p.policy==='load-balance'?'load-balance':p.failover?'sla':'manual',members:pref,healthCheck:'meraki-uplink',...(p.failover||p.policy==='load-balance'?{slaIds:[p.slaId??classes[0]?.id??1]}:{})};});
  const next:Sdwan&{classNames:Record<number,string>}={enabled,vendor:'meraki',members,rules,implicit:lb?'load-balance':'route',
   healthChecks:[{name:'meraki-uplink',server:[target.trim()],protocol:'ping',members:[1,2],sla:classes.map(({name:_n,...s})=>s),intervalMs:1000,failtime:5,recoverytime:5}],
   classNames:Object.fromEntries(classes.map(c=>[c.id,c.name]))};
  apply({...net,sdwan:next as Sdwan},[]);note(`${d.name}: SD-WAN & traffic shaping saved — ${enabled?`${rules.length} flow preference${rules.length===1?'':'s'}, primary ${wanName(primary)}${lb?', load balancing on':''}`:'SD-WAN off'}.`);
 }
 const numIn=(v:number|undefined,set:(n:number|undefined)=>void,label:string)=><label><span>{label}</span><input inputMode="numeric" value={v??''} placeholder="—" onChange={e=>{const s=e.target.value.trim();set(s===''?undefined:Number(s));}}/></label>;
 return <div className="cfg-form meraki-sdwan">
  <p className="mk-crumb">Security &amp; SD-WAN › <b>SD-WAN &amp; traffic shaping</b></p>
  <label className="cfg-check"><input type="checkbox" checked={enabled} onChange={e=>setEnabled(e.target.checked)}/> SD-WAN on (steer flows across both uplinks)</label>
  <h4>Uplink selection</h4>
  <div className="cfg-grid3">
   <label><span>Primary uplink</span><select value={primary} onChange={e=>setPrimary(Number(e.target.value) as 1|2)}><option value={1}>{wanName(1)}</option><option value={2}>{wanName(2)}</option></select></label>
   <label className="cfg-check"><input type="checkbox" checked={lb} onChange={e=>setLb(e.target.checked)}/> Load balancing (traffic with no preference uses both)</label>
   <label><span>Uplink health check target</span><input value={target} onChange={e=>setTarget(e.target.value)} placeholder="8.8.8.8 or HQ VPN peer"/></label>
  </div>
  <h4>Flow preferences</h4>
  <table className="cfg-table"><thead><tr><th>Traffic</th><th>Preferred uplink</th><th>Fail over on poor performance</th><th>Class</th><th/></tr></thead><tbody>
   {prefs.map((p,i)=><tr key={i}>
    <td><select aria-label={`Flow ${i+1} traffic`} value={p.cls} onChange={e=>setPrefs(ps=>ps.map((q,k)=>k===i?{...q,cls:e.target.value}:q))}>{CLASSES.map(c=><option key={c.id} value={c.id}>{c.label}</option>)}</select></td>
    <td><select aria-label={`Flow ${i+1} uplink`} value={p.policy} onChange={e=>setPrefs(ps=>ps.map((q,k)=>k===i?{...q,policy:e.target.value as Pref['policy']}:q))}><option value="wan1">WAN 1</option><option value="wan2">WAN 2</option><option value="load-balance">Load balance (best for class)</option></select></td>
    <td><input type="checkbox" aria-label={`Flow ${i+1} fail over`} checked={p.failover||p.policy==='load-balance'} disabled={p.policy==='load-balance'} onChange={e=>setPrefs(ps=>ps.map((q,k)=>k===i?{...q,failover:e.target.checked}:q))}/></td>
    <td><select aria-label={`Flow ${i+1} performance class`} value={p.slaId??classes[0]?.id} onChange={e=>setPrefs(ps=>ps.map((q,k)=>k===i?{...q,slaId:Number(e.target.value)}:q))}>{classes.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></td>
    <td><button type="button" aria-label={`Remove flow ${i+1}`} onClick={()=>setPrefs(ps=>ps.filter((_,k)=>k!==i))}>×</button></td></tr>)}
  </tbody></table>
  <button type="button" onClick={()=>setPrefs(ps=>[...ps,{cls:'voice',policy:primary===1?'wan1':'wan2',failover:true,slaId:classes[0]?.id}])}>+ Add a preference</button>
  <h4>Performance classes</h4>
  <table className="cfg-table"><thead><tr><th>Name</th><th>Max latency (ms)</th><th>Max jitter (ms)</th><th>Max loss (%)</th><th/></tr></thead><tbody>
   {classes.map((c,i)=><tr key={c.id}><td><input aria-label={`Class ${i+1} name`} value={c.name} onChange={e=>setClasses(cs=>cs.map((q,k)=>k===i?{...q,name:e.target.value}:q))}/></td>
    {(['latencyMs','jitterMs','lossPct'] as const).map(k=><td key={k}>{numIn(c[k],v=>setClasses(cs=>cs.map((q,j)=>j===i?{...q,[k]:v}:q)),'')}</td>)}
    <td><button type="button" aria-label={`Remove class ${c.name}`} disabled={classes.length<=1} onClick={()=>setClasses(cs=>cs.filter((_,k)=>k!==i))}>×</button></td></tr>)}
  </tbody></table>
  <button type="button" onClick={()=>setClasses(cs=>[...cs,{id:Math.max(0,...cs.map(c=>c.id))+1,name:'Custom',latencyMs:200,jitterMs:40,lossPct:5}])}>+ Add a class</button>
  <div className="workflow-row"><button type="button" className="primary" onClick={save}>Save changes</button></div>
  {st&&st.enabled&&<><h4>Uplink status</h4>
   <table className="cfg-table"><thead><tr><th>Uplink</th><th>State</th><th>Latency</th><th>Jitter</th><th>Loss</th></tr></thead><tbody>
    {st.members.map(m=><tr key={m.id}><td>{m.id===1?'WAN 1':m.id===2?'WAN 2':`Uplink ${m.id}`}{m.cost===0?' (primary)':''}</td><td className={m.alive?'ok':'bad'}>{m.alive?'Active':'Failed'}</td><td>{m.latencyMs!==undefined?`${Math.round(m.latencyMs)} ms`:'—'}</td><td>{m.jitterMs!==undefined?`${Math.round(m.jitterMs)} ms`:'—'}</td><td>{m.lossPct!==undefined?`${Math.round(m.lossPct)} %`:'—'}</td></tr>)}
   </tbody></table>
   {st.rules.length>0&&<ul className="mk-steer">{st.rules.map(r=><li key={r.id}><b>{r.name}</b> → {r.selected?<span className="ok">{r.selected}</span>:<span className="bad">routing table</span>}<small> · {r.why}</small></li>)}</ul>}</>}
 </div>;
}
