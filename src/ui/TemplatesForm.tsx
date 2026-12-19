import {useMemo,useState} from 'react';
import {CopyButton} from './CopyButton';
import type {Device} from '../board';
import {templatesFor,renderTemplate,type Template} from '../templates';

/** Quick setup from proven baselines: pick a template, fill in the blanks, preview the exact commands, run them in the CLI. */
export function TemplatesForm({device,onRunCli}:{device:Device;onRunCli:(lines:string[])=>void}){
 const list=useMemo(()=>{try{return templatesFor(device);}catch{return [] as Template[];}},[device]);
 const [id,setId]=useState(''),[vars,setVars]=useState<Record<string,string>>({});
 const t=list.find(x=>x.id===id);
 const out=useMemo(()=>{if(!t)return null;try{return renderTemplate(t,vars,device);}catch(e){return {lines:[],errors:[(e as Error).message]};}},[t,vars,device]);
 if(!list.length)return <p className="fine">No templates for this device type yet — use the CLI or the other sections.</p>;
 if(!t)return <div className="tpl-list">
  <p className="svc-hint">Start from a proven baseline. Each template shows every command before anything changes, so you learn what it does.</p>
  {list.map(x=><button key={x.id} className="tpl-card" onClick={()=>{setId(x.id);setVars(Object.fromEntries(x.vars.map(v=>[v.key,v.default??''])));}}><strong>{x.title}</strong><small>{x.description}</small></button>)}
 </div>;
 return <div className="tpl-form">
  <div className="tpl-head"><button onClick={()=>setId('')} aria-label="Back to templates">←</button><strong>{t.title}</strong></div>
  <p className="svc-hint">{t.description}</p>
  <div className="cfg-grid3">{t.vars.map(v=><label key={v.key} title={v.help}><span>{v.label}</span><input type={v.kind==='secret'?'password':'text'} value={vars[v.key]??''} placeholder={v.default??''} onChange={e=>setVars(s=>({...s,[v.key]:e.target.value}))}/><small className="svc-hint">{v.help}</small></label>)}</div>
  {out&&out.errors.length>0&&<ul className="ex-warn">{out.errors.map((e,i)=><li key={i}>{e}</li>)}</ul>}
  {out&&out.lines.length>0&&<><h5>Commands that will run</h5><pre className="f-cli">{out.lines.join('\n')}</pre></>}
  <div className="lg-actions"><button className="primary" disabled={!out||out.errors.length>0||!out.lines.length} onClick={()=>out&&onRunCli(out.lines)}>Run in CLI</button><CopyButton text={out?.lines.join('\n')??''} label="Template commands to copy"/></div>
 </div>;
}
