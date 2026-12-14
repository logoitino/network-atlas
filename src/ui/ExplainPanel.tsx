import {mpoPolarityChoices,setCablePolarity} from '../cabling';
import {useRef,useState} from 'react';
import type {Board,Endpoint} from '../board';
import {explainCable,explainEndpoint,explainModule,type Explain} from '../explain';
import {ConnectorArt,type ArtKind} from './ConnectorArt';

const JACKET:Record<string,string>={'cat6-ethernet':'#2f6fd6','cat6a-ethernet':'#5b4fd0','om4-lc-lc':'#12a5b8','os2-lc-lc':'#d9a400','sfp28-dac':'#3d434a','qsfp28-dac':'#3d434a','qsfp56-dac':'#3d434a','qsfpdd-dac':'#3d434a','mpo12-om4':'#7c3aa8','mpo12-om4-apc':'#7c3aa8','mpo12-os2':'#c9a000','qsfp28-aoc':'#e07a1f'};

function Section({ex,art,color}:{ex:Explain;art?:boolean;color?:string}){
 return <div className="ex-section">
  {art&&<ConnectorArt kind={ex.connector.img as ArtKind} color={color}/>}
  <p className="ex-summary">{ex.summary}</p>
  {ex.warnings.length>0&&<ul className="ex-warn">{ex.warnings.map((w,i)=><li key={i}>{w}</li>)}</ul>}
  <h5>Why it's done this way</h5><ul className="ex-why">{ex.why.map((w,i)=><li key={i}>{w}</li>)}</ul>
  {ex.specs.length>0&&<><h5>Specs</h5><dl className="ex-specs">{ex.specs.map(([k,v])=><div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl></>}
  {ex.alternatives.length>0&&<details><summary>Alternatives &amp; trade-offs</summary><ul>{ex.alternatives.map((a,i)=><li key={i}><b>{a.option}</b> — {a.tradeoff}</li>)}</ul></details>}
  {ex.install.length>0&&<details><summary>Installation tips</summary><ul>{ex.install.map((a,i)=><li key={i}>{a}</li>)}</ul></details>}
 </div>;
}

/** Floating "why is it plugged in like this?" card: connector art, reasons, specs and install tips. */
export function ExplainPanel({board,target,onClose,onBoard}:{board:Board;target:{kind:'port';e:Endpoint}|{kind:'cable';id:string};onClose:()=>void;onBoard?:(b:Board,msg:string)=>void}){
 const cable=target.kind==='cable'?board.cables.find(c=>c.id===target.id):undefined;
 const [tab,setTab]=useState<'link'|'a'|'b'|'module'>(target.kind==='cable'?'link':'a');
 const [pos,setPos]=useState<{x:number;y:number}|null>(null);const drag=useRef<{dx:number;dy:number}|null>(null),box=useRef<HTMLElement>(null);
 let main:Explain|undefined,mod:Explain|undefined,a:Explain|undefined,b:Explain|undefined;
 try{
  if(target.kind==='cable'&&cable){main=explainCable(board,cable.id);a=explainEndpoint(board,cable.a);b=explainEndpoint(board,cable.b);mod=explainModule(board,cable.a);}
  if(target.kind==='port'){a=explainEndpoint(board,target.e);mod=explainModule(board,target.e);}
 }catch{/* stale target */}
 if(!a&&!main)return null;
 const head=(main??a)!;
 const tabs:[typeof tab,string,Explain|undefined][]=target.kind==='cable'?[['link','The cable',main],['a','End A',a],['b','End B',b],['module','Module',mod]]:[['a','The port',a],['module','Module',mod]];
 const cur=tabs.find(x=>x[0]===tab&&x[2])??tabs.find(x=>x[2])!;
 const style=pos?{left:pos.x,top:pos.y,right:'auto'}:undefined;
 return <section ref={box} className="explain-panel" style={style} role="dialog" aria-label="Connection explainer">
  <header onPointerDown={e=>{if((e.target as HTMLElement).closest('button'))return;const r=box.current?.getBoundingClientRect(),p=box.current?.offsetParent?.getBoundingClientRect();if(!r||!p)return;drag.current={dx:e.clientX-r.left+p.left,dy:e.clientY-r.top+p.top};(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);}}
   onPointerMove={e=>{const d=drag.current;if(!d)return;setPos({x:Math.max(0,e.clientX-d.dx),y:Math.max(0,e.clientY-d.dy)});}} onPointerUp={()=>{drag.current=null;}}>
   <span className="lg-grip" aria-hidden="true">⋮⋮</span><div><strong>{head.title}</strong><small>{head.connector.name}{head.medium?` · ${head.medium}`:''}{target.kind==='cable'&&cable&&(cable as {label?:string}).label?` · Label ${(cable as {label?:string}).label}`:''}{target.kind==='cable'&&cable&&(cable as {lengthM?:number}).lengthM?` · ${(cable as {lengthM?:number}).lengthM} m`:''}</small></div><span className="lg-spacer"/><button onClick={onClose} aria-label="Close connection explainer">×</button>
  </header>
  {target.kind==='cable'&&cable&&mpoPolarityChoices(cable.type).length>0&&onBoard&&<label className="ex-pol">MPO polarity <select value={(cable as {polarity?:string}).polarity??'B'} onChange={e=>onBoard(setCablePolarity(board,cable.id,e.target.value as 'A'|'B'|'C'),`MPO polarity set to Type ${e.target.value}`)}>{mpoPolarityChoices(cable.type).map(o=><option key={o.value} value={o.value}>{o.label}{o.works?'':' — no light on this link'}</option>)}</select></label>}
  <div className="pd-tabs ex-tabs" role="tablist">{tabs.filter(x=>x[2]).map(([k,l])=><button key={k} role="tab" aria-selected={cur[0]===k} onClick={()=>setTab(k)}>{l}</button>)}</div>
  <div className="ex-body"><Section ex={cur[2]!} art color={cable?JACKET[cable.type??'']:undefined}/></div>
 </section>;
}
