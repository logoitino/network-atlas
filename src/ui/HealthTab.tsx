import {useEffect,useMemo,useState} from 'react';
import type {EngineClient} from '../net/worker/browser';
import type {Board} from '../board';
import type {NetRuntime} from '../net/types';
import {diagnose,type Finding} from '../net/doctor';

const SEV:Record<Finding['severity'],{label:string;cls:string}>={error:{label:'Problem',cls:'sev-err'},warning:{label:'Warning',cls:'sev-warn'},tip:{label:'Tip',cls:'sev-tip'}};
const AREA:Record<Finding['area'],string>={physical:'Physical',l2:'Switching',l3:'Routing',services:'Services',security:'Security',design:'Design',power:'Power'};

/** Health check: everything wrong with the network, why it matters, and a one-click fix. */
export function HealthTab({board,rt,engine,onApply,onFocus,onRunCli}:{engine?:EngineClient;board:Board;rt:NetRuntime;onApply:(b:Board,msg:string)=>void;onFocus:(f:{device:string;port?:string})=>void;onRunCli:(device:string,lines:string[])=>void}){
 // v36: with the engine worker the diagnosis runs off the UI thread (fixes apply through it); without it, in place as before
 const local=useMemo(()=>{if(engine)return null;try{return diagnose(board,{rt});}catch(e){return {findings:[],score:100,summary:`Health check unavailable: ${(e as Error).message}`};}},[board,rt,engine]);
 const [remote,setRemote]=useState<{findings:Finding[];score:number;summary:string}|null>(null);
 useEffect(()=>{if(!engine)return;let alive=true;const go=(n:number)=>{engine.update(board);engine.analyze({limit:80}).then(r=>{if(!alive)return;if(r?.value.diagnosis)setRemote(r.value.diagnosis);else if(!r&&n>0)go(n-1);}).catch(e=>{if(alive)setRemote({findings:[],score:100,summary:`Health check unavailable: ${(e as Error).message}`});});};go(3);return()=>{alive=false;};},[board,engine]);
 const res=local??remote??{findings:[] as Finding[],score:100,summary:'Checking the network…'};
 const fixOf=async(b:Board,f:Finding):Promise<Board|null>=>{if(f.fix?.apply)return f.fix.apply(b);if(!engine||!(f.fix as {hasApply?:boolean}|undefined)?.hasApply)return null;engine.update(b);const r=await engine.applyFix(f.id);return r?r.value.board:null;};
 const [area,setArea]=useState<string>('all'),[open,setOpen]=useState<string>('');
 const areas=[...new Set(res.findings.map(f=>f.area))];
 const list=res.findings.filter(f=>area==='all'||f.area===area);
 const fixAll=res.findings.filter(f=>f.fix&&f.severity!=='tip');
 const ring=Math.max(0,Math.min(100,res.score)),col=ring>=85?'#17a35f':ring>=60?'#e0a400':'#d23b3b';
 return <div className="health">
  <div className="health-head">
   <svg viewBox="0 0 44 44" className="health-ring" aria-label={`Health ${ring} of 100`}><circle cx="22" cy="22" r="18" className="hr-bg"/><circle cx="22" cy="22" r="18" className="hr-fg" style={{stroke:col,strokeDasharray:`${ring*1.131} 113.1`}}/><text x="22" y="26.5" textAnchor="middle">{ring}</text></svg>
   <div><strong>{ring>=85?'Healthy network':ring>=60?'Needs attention':'Not working yet'}</strong><p>{res.summary}</p></div>
  </div>
  {res.findings.length>0&&<div className="lg-filters" role="group" aria-label="Finding areas"><button aria-pressed={area==='all'} onClick={()=>setArea('all')}>All {res.findings.length}</button>{areas.map(a=><button key={a} aria-pressed={area===a} onClick={()=>setArea(a)}>{AREA[a as Finding['area']]} {res.findings.filter(f=>f.area===a).length}</button>)}</div>}
  {fixAll.length>1&&<button className="primary fix-all" onClick={async()=>{let b=board;const done:string[]=[];for(const f of fixAll){try{const nb=await fixOf(b,f);if(nb&&nb!==b){b=nb;done.push(f.title);}}catch{/* skip */}}onApply(b,`Fixed ${done.length} issue${done.length===1?'':'s'}: ${done.slice(0,3).join('; ')}${done.length>3?'…':''}`);}}>Fix {fixAll.length} problems automatically</button>}
  {!res.findings.length&&<p className="fine">No problems found. Try the traffic generator (T) or a guided exercise to test it further.</p>}
  <ul className="findings">{list.map(f=>{const o=open===f.id;return <li key={f.id} className={SEV[f.severity].cls}>
   <button className="f-head" aria-expanded={o} onClick={()=>{setOpen(o?'':f.id);const tgt=f.port??(f.devices[0]?{device:f.devices[0]}:undefined);if(tgt)onFocus(tgt);}}><span className="f-sev">{SEV[f.severity].label}</span><span className="f-title">{f.title}</span><span className="f-area">{AREA[f.area]}</span></button>
   {o&&<div className="f-body"><p>{f.detail}</p>{f.learn&&<p className="f-learn">💡 {f.learn}</p>}
    <div className="lg-actions">{f.fix&&<button className="primary" onClick={()=>{fixOf(board,f).then(nb=>{if(nb)onApply(nb,`Fixed: ${f.title}`);}).catch(()=>{/* */});}}>{f.fix.label}</button>}
     {f.fix?.cli?.map((c,i)=><button key={i} onClick={()=>onRunCli(c.device,c.lines)} title={c.lines.join('\n')}>Do it in the CLI{f.fix!.cli!.length>1?` (${board.devices.find(d=>d.id===c.device)?.name??c.device})`:''}</button>)}</div>
    {f.fix?.cli&&<pre className="f-cli">{f.fix.cli.map(c=>`! ${board.devices.find(d=>d.id===c.device)?.name??c.device}\n${c.lines.join('\n')}`).join('\n')}</pre>}
   </div>}
  </li>;})}</ul>
 </div>;
}
