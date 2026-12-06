/* Hands-on fibre end-face inspection: a scope view of the ferrule (IEC 61300-3-35 zones), a one-click cleaner, and a
   required re-inspection. Whether the end-face starts dirty comes from the host (an active dirty-fibre fault, or a
   seeded coin-flip — most real field connectors need cleaning). The result is reported back so a skipped clean leaves
   a measurable dirty-connector loss on the port. */
import {useEffect,useState} from 'react';
import {reducedMotion} from '../../motion/index';

type Stage='idle'|'viewing'|'cleaning';
const rnd=(seed:number)=>{let x=seed>>>0||1;return ()=>{x^=x<<13;x^=x>>>17;x^=x<<5;return ((x>>>0)%10000)/10000;};};

export function FibreScope({seed,startsDirty,onPass,onSkip}:{seed:number;startsDirty:boolean;onPass:()=>void;onSkip:()=>void}){
 const [dirty,setDirty]=useState(startsDirty),[stage,setStage]=useState<Stage>('idle'),[inspected,setInspected]=useState(false),[cleanP,setCleanP]=useState(0),[cleans,setCleans]=useState(0);
 const r=rnd(seed),specks=Array.from({length:9},()=>({x:(r()-.5)*70,y:(r()-.5)*70,s:1.2+r()*3.5,zone:r()}));
 // one-click cleaner: ~1.2 s push, the tape advances and wipes the end-face
 useEffect(()=>{if(stage!=='cleaning')return;if(reducedMotion()){setCleanP(1);return;}let raf=0;const t0=performance.now();const f=(t:number)=>{const p=Math.min(1,(t-t0)/1200);setCleanP(p);if(p<1)raf=requestAnimationFrame(f);};raf=requestAnimationFrame(f);return ()=>cancelAnimationFrame(raf);},[stage]);
 useEffect(()=>{if(stage==='cleaning'&&cleanP>=1){/* a heavily contaminated face may need a second clean */setDirty(cleans===0&&r()<.15);setCleans(c=>c+1);setInspected(false);setStage('idle');}},[cleanP,stage]);// eslint-disable-line react-hooks/exhaustive-deps
 const pass=inspected&&!dirty;
 return <div className="dnd-scope" aria-label="Fibre inspection scope">
  <svg viewBox="-60 -60 120 120" className={`face${stage==='viewing'?' on':''}`} aria-hidden="true">
   <circle r="58" className="bg"/>
   {stage==='viewing'||inspected?<>
    <circle r="50" className="ferrule"/><circle r="25" className="zone-c"/><circle r="12.5" className="zone-b"/><circle r="4.6" className="core"/>
    {dirty&&specks.map((p,i)=><circle key={i} cx={p.x*(p.zone<.4?.25:1)} cy={p.y*(p.zone<.4?.25:1)} r={p.s} className="speck"/>)}
    <text y="54" textAnchor="middle" className={dirty?'fail':'ok'}>{dirty?'FAIL · debris in zone A/B':'PASS · IEC 61300-3-35'}</text>
   </>:stage==='cleaning'?<g><rect x="-40" y="-10" width="80" height="20" rx="4" className="cleaner"/><rect x={-38+cleanP*60} y="-8" width="16" height="16" rx="2" className="tape"/><text y="34" textAnchor="middle" className="hint">one-click cleaner · {Math.round(cleanP*100)}%</text></g>
   :<text y="4" textAnchor="middle" className="hint">scope off</text>}
  </svg>
  <div className="ctl">
   <p>{pass?'End-face is clean — mate it now, before it collects dust again.':inspected?'Debris on the end-face: clean it, then inspect again. Never mate a dirty connector — it scratches both faces.':cleans>0?'Cleaned — inspect again to confirm.':'Inspect the end-face with the scope before mating (optic receptacle and the fibre).'}</p>
   <div className="row">
    <button type="button" disabled={stage==='cleaning'} onClick={()=>{setStage('viewing');window.setTimeout(()=>{setInspected(true);setStage('idle');},reducedMotion()?0:500);}}>{inspected||cleans>0?'Inspect again':'Inspect'}</button>
    <button type="button" disabled={stage==='cleaning'||!inspected||!dirty} onClick={()=>{setCleanP(0);setStage('cleaning');}}>Clean</button>
    <button type="button" className="primary" disabled={!pass} onClick={onPass}>Mate it</button>
    <button type="button" className="danger" onClick={onSkip}>Skip (leaves a dirty-connector loss)</button>
   </div>
  </div>
 </div>;
}
