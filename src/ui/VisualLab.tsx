import {useEffect,useMemo,useRef,useState} from 'react';
import {
 VISUAL_TOPICS,
 VISUAL_VENDORS,
 consumeVisualTopic,
 setLastVisualTopic,
 visualTopicById,
 type VisualNode,
 type VisualTopicId,
 type VisualVendor,
} from '../learn/visualLab.ts';
import {copyText} from './clipboard.ts';
import './visual-lab.css';

const TONE_HEX:Record<string,{fill:string;stroke:string;text:string}>={
 cyan:{fill:'#0d2f44',stroke:'#38bdf8',text:'#e0f2fe'},
 amber:{fill:'#3d2807',stroke:'#fbbf24',text:'#fef3c7'},
 violet:{fill:'#2b1c52',stroke:'#a78bfa',text:'#ede9fe'},
 coral:{fill:'#431d10',stroke:'#fb923c',text:'#ffedd5'},
 green:{fill:'#093b2c',stroke:'#34d399',text:'#d1fae5'},
 red:{fill:'#4c1018',stroke:'#f87171',text:'#fee2e2'},
 slate:{fill:'#172436',stroke:'#64748b',text:'#e2e8f0'},
};

const LINK_COLOR:Record<string,string>={
 active:'#38bdf8',
 amber:'#fbbf24',
 danger:'#f87171',
 cut:'#ef4444',
 muted:'#334155',
 default:'#475569',
};

const reducedMotion=()=>{try{return typeof matchMedia==='function'&&matchMedia('(prefers-reduced-motion: reduce)').matches;}catch{return false;}};

type Props={
 onBack:()=>void;
 onOpenBootcamp?:(trackId:'cisco-ccna',moduleIdx:number)=>void;
};

/** v83: Visual Lab (#visuals) — Interactive Synchronized Topology + Expanding Frame Inspector + Live Vendor Config Studio. */
export function VisualLab({onBack,onOpenBootcamp}:Props){
 const [topicId,setTopicId]=useState<VisualTopicId>(()=>consumeVisualTopic());
 const topic=useMemo(()=>visualTopicById(topicId),[topicId]);
 const [modeId,setModeId]=useState<string>(topic.modes[0].id);
 const [stepIdx,setStepIdx]=useState<number>(0);
 const [vendor,setVendor]=useState<VisualVendor>('cisco');
 const [playing,setPlaying]=useState<boolean>(()=>!reducedMotion());
 const [speed,setSpeed]=useState<number>(1);
 const [phase,setPhase]=useState<number>(0);
 const [copied,setCopied]=useState<boolean>(false);
 const scrollRef=useRef<HTMLDivElement>(null);
 const svgRef=useRef<SVGSVGElement>(null);

 // Atomically switch topic + reset mode & step in one batch (never race with a delayed useEffect!)
 const selectTopic=(id:VisualTopicId)=>{
  const next=visualTopicById(id);
  setLastVisualTopic(id);
  setTopicId(id);
  setModeId(next.modes[0].id);
  setStepIdx(0);
  setPhase(0);
 };

 // Allow ⌘K Universal Search to switch Visual Lab topics live while already on #visuals!
 useEffect(()=>{
  const onReq=(e:Event)=>{
   const id=(e as CustomEvent<VisualTopicId>).detail;
   if(id)selectTopic(id);
  };
  window.addEventListener('atlas:visual-topic',onReq);
  return ()=>window.removeEventListener('atlas:visual-topic',onReq);
 },[]);

 const mode=useMemo(()=>topic.modes.find(m=>m.id===modeId)??topic.modes[0],[topic,modeId]);
 const safeIdx=Math.max(0,Math.min(mode.steps.length-1,stepIdx));
 const step=mode.steps[safeIdx];

 const restingPhase=useMemo(()=>{
  const segs=Math.max(1,step.path.length-1);
  const fh=Math.max(0,Math.min(segs-1,step.focusHop));
  return (fh+0.5)/segs;
 },[step.path.length,step.focusHop]);

 // Playback: smooth rAF animation normally; clean discrete step timer under prefers-reduced-motion so Play ALWAYS advances steps!
 useEffect(()=>{
  if(!playing)return;
  if(reducedMotion()){
   const id=window.setInterval(()=>setStepIdx(cur=>(cur+1)%mode.steps.length),Math.round(2400/speed));
   return ()=>window.clearInterval(id);
  }
  let raf=0,last=performance.now(),p=0;
  const stepMs=3200/speed;
  const tick=(now:number)=>{
   const dt=Math.min(80,now-last);
   last=now;
   p+=dt/stepMs;
   if(p>=1){
    p=0;
    setStepIdx(cur=>(cur+1)%mode.steps.length);
   }
   setPhase(p);
   raf=requestAnimationFrame(tick);
  };
  raf=requestAnimationFrame(tick);
  return ()=>cancelAnimationFrame(raf);
 },[playing,speed,mode.id,mode.steps.length]);

 const nodeMap=useMemo(()=>{
  const m=new Map<string,VisualNode>();
  for(const n of topic.nodes)m.set(n.id,n);
  return m;
 },[topic.nodes]);

 const displayPhase=!playing||reducedMotion()?restingPhase:phase;
 const pktState=useMemo(()=>{
  const pts=step.path.map(id=>nodeMap.get(id)).filter((n):n is VisualNode=>Boolean(n));
  if(pts.length<2)return {x:pts[0]?.x??410,y:pts[0]?.y??137,hop:0};
  const segs=pts.length-1;
  const scaled=Math.max(0,Math.min(0.999,displayPhase))*segs;
  const i=Math.min(segs-1,Math.floor(scaled));
  const t=scaled-i;
  const a=pts[i],b=pts[i+1];
  return {x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t,hop:i};
 },[step.path,nodeMap,displayPhase]);

 // Keep the active hop & moving packet centered inside `.vl-svg-scroll` on phones (390px) whenever the step or packet moves!
 useEffect(()=>{
  const sc=scrollRef.current,svg=svgRef.current;
  if(!sc||!svg||sc.scrollWidth<=sc.clientWidth+2)return;
  const px=(pktState.x/920)*svg.clientWidth;
  sc.scrollLeft=Math.max(0,Math.min(sc.scrollWidth-sc.clientWidth,Math.round(px-sc.clientWidth/2)));
 },[pktState.x,topic.id,mode.id,safeIdx]);

 // Dynamic frame strip: if playing and packet hasn't reached focusHop yet, show preHopFrame (e.g. untagged on access link -> 802.1Q pops open on trunk!)
 const usePreHop=Boolean(step.preHopFrame)&&playing&&!reducedMotion()&&pktState.hop<step.focusHop;
 const vOv=step.vendorOverrides?.[vendor];
 const activeCaption=usePreHop?step.preHopFrame!.frameCaption:step.frameCaption;
 const activeFields=usePreHop?step.preHopFrame!.frameFields:(vOv?.frameFields??step.frameFields);
 const activePill=usePreHop?step.preHopFrame!.framePill:(vOv?.framePill??step.framePill);
 const activeStatus=vOv?.statusNote??step.statusNote;

 const cfgLines=topic.configs[vendor];
 const hlSet=useMemo(()=>new Set(step.highlightLines[vendor]??[]),[step,vendor]);
 const vMeta=VISUAL_VENDORS.find(v=>v.id===vendor)??VISUAL_VENDORS[0];

 const doCopy=async()=>{
  const ok=await copyText(cfgLines.join('\n'));
  if(ok){setCopied(true);window.setTimeout(()=>setCopied(false),1600);}
 };

 return <main className="vl-page" aria-label="Visual Lab">
  <header className="vl-head">
   <div>
    <h1>Visual Lab — Packet, Frame &amp; Config Studio</h1>
    <p>Watch frames move across the topology, see headers like 802.1Q tags and NAT translations expand in real time, and follow the exact CLI line driving every hop—across Cisco, Arista, Juniper, and HPE Aruba.</p>
   </div>
   <div className="vl-head-acts">
    {topic.practice?.kind==='bootcamp'&&onOpenBootcamp&&<button type="button" className="vl-btn primary" onClick={()=>onOpenBootcamp(topic.practice!.trackId,topic.practice!.moduleIdx)}>
     {topic.practice.label} →
    </button>}
    <button type="button" className="vl-btn" onClick={onBack}>← Network Builder</button>
   </div>
  </header>

  <nav className="vl-topic-strip" aria-label="Visual Lab topics">
   {VISUAL_TOPICS.map(t=><button key={t.id} type="button" className="vl-topic-pill" aria-pressed={t.id===topic.id} onClick={()=>selectTopic(t.id)}>
    <span className="vl-cat-badge">{t.category}</span>
    <span>{t.title}</span>
   </button>)}
  </nav>

  <div className="vl-shell">
   <section className="vl-stage-card" aria-label={topic.title}>
    <div className="vl-stage-top">
     <div className="vl-title-block">
      <h2>{topic.title}</h2>
      <p>{topic.subtitle}</p>
     </div>
     <div className="vl-mode-bar" role="group" aria-label="Scenario mode">
      {topic.modes.map(m=><button key={m.id} type="button" className={`vl-mode-btn tone-${m.tone??'cyan'}`} aria-pressed={m.id===mode.id} onClick={()=>{setModeId(m.id);setStepIdx(0);}}>
       {m.label}
      </button>)}
     </div>
    </div>

    <div className="vl-headline-row">
     <div>
      <p className={`vl-headline tone-${step.headlineTone??'info'}`}>{step.headline}</p>
      <p className="vl-caption">{step.caption}</p>
     </div>
    </div>

    <div className="vl-svg-wrap">
     <div className="vl-svg-scroll" ref={scrollRef}>
      <svg ref={svgRef} className="vl-svg" viewBox="0 0 920 300" role="img" aria-label={`${topic.title} — ${mode.label}: ${step.headline}`}>
       <defs>
        <pattern id="vl-grid" width="28" height="28" patternUnits="userSpaceOnUse">
         <path d="M 28 0 L 0 0 0 28" fill="none" stroke="#162231" strokeWidth="1"/>
        </pattern>
       </defs>
       <rect width="920" height="300" fill="url(#vl-grid)"/>

       {/* 1. Topology wires (behind nodes) */}
       {topic.links.map(lk=>{
        const a=nodeMap.get(lk.from),b=nodeMap.get(lk.to);
        if(!a||!b)return null;
        const ov=step.linkOverrides?.[lk.id];
        const tone=ov?.tone??'default';
        const stroke=LINK_COLOR[tone]??LINK_COLOR.default;
        const isWide=lk.style==='trunk'||tone==='active'||tone==='danger'||tone==='amber';
        const dash=tone==='cut'||lk.style==='dashed'?'6 5':undefined;
        return <line key={lk.id} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={stroke} strokeWidth={isWide?3.2:1.8} strokeDasharray={dash} opacity={tone==='muted'?0.35:0.95}/>;
       })}

       {/* 2. Topology nodes — dynamically sized with 2-line subtitle support (zero text overflow, narrow horizontal footprint) */}
       {topic.nodes.map(n=>{
        const ov=step.nodeOverrides?.[n.id];
        const tone=TONE_HEX[ov?.tone??n.tone??'slate']??TONE_HEX.slate;
        const sub=ov?.sub??n.sub;
        const subLines=sub?sub.split('\n'):[];
        const down=Boolean(ov?.down);
        if(n.kind==='vlan-chip'){
         return <g key={n.id} className="vl-node" transform={`translate(${n.x},${n.y})`}>
          <rect x="-48" y="-17" width="96" height="34" rx="9" fill={tone.fill} stroke={tone.stroke} strokeWidth="1.8"/>
          <text textAnchor="middle" y="4.5" fill={tone.text} fontSize="12.5" fontWeight="700" fontFamily="ui-monospace,Menlo,monospace">{n.label}</text>
         </g>;
        }
        const maxSubLen=subLines.reduce((m,l)=>Math.max(m,l.length),0);
        const w=Math.max(114,Math.ceil(Math.max(n.label.length*9.8,maxSubLen*8.4)+26));
        const h=subLines.length>1?68:56;
        const topY=-h/2;
        return <g key={n.id} className="vl-node" transform={`translate(${n.x},${n.y})`} opacity={down?0.58:1}>
         <rect x={-w/2} y={topY} width={w} height={h} rx="12" fill={tone.fill} stroke={tone.stroke} strokeWidth="2.2"/>
         {n.kind==='switch'&&<g transform={`translate(-26,${topY+8})`}>
          {[0,1,2,3,4,5].map(i=><rect key={i} x={i*9} y="0" width="6" height="5" rx="1" fill={down?'#f87171':tone.stroke} opacity="0.9"/>)}
         </g>}
         <text textAnchor="middle" y={n.kind==='switch'?topY+28:topY+22} fill="#f8fafc" fontSize="13.5" fontWeight="700">{n.label}</text>
         {subLines.map((ln,idx)=><text key={idx} textAnchor="middle" y={(n.kind==='switch'?topY+44:topY+38)+idx*14} fill={down?'#fca5a5':tone.text} fontSize="10.5" fontWeight="600" fontFamily="ui-monospace,Menlo,monospace">{ln}</text>)}
        </g>;
       })}

       {/* 3. Link labels — placed cleanly clear of every device box (below horizontal links, perpendicular offset on diagonals) */}
       {topic.links.map(lk=>{
        const a=nodeMap.get(lk.from),b=nodeMap.get(lk.to);
        if(!a||!b)return null;
        const ov=step.linkOverrides?.[lk.id];
        const lbl=ov?.label??lk.label;
        if(!lbl)return null;
        const tone=ov?.tone??'default';
        const stroke=LINK_COLOR[tone]??LINK_COLOR.default;
        const mx=(a.x+b.x)/2,my=(a.y+b.y)/2;
        const dy=b.y-a.y;
        const yOff=Math.abs(dy)<10?48:28;
        const xOff=0;
        const lw=Math.max(82,Math.ceil(lbl.length*7.4+18));
        return <g key={`lbl-${lk.id}`} className="vl-link-label" transform={`translate(${mx+xOff},${my+yOff})`}>
         <rect x={-lw/2} y="-10" width={lw} height="20" rx="6" fill="#0d1622" stroke={stroke} strokeWidth="1.2"/>
         <text textAnchor="middle" y="4" fill={tone==='danger'||tone==='cut'?'#fca5a5':tone==='amber'?'#fde68a':'#cfe4f7'} fontSize="10.5" fontWeight="700" fontFamily="ui-monospace,Menlo,monospace">{lbl}</text>
        </g>;
       })}

       {/* 4. Moving packet chip positioned cleanly above the wire so it never covers link labels below */}
       {(()=>{
        const pt=TONE_HEX[step.packetTone]??TONE_HEX.cyan;
        const bw=Math.max(42,Math.ceil(step.packetLabel.length*7.8+18));
        const showSub=Boolean(step.packetSub)&&pktState.hop===step.focusHop;
        return <g className="vl-pkt" transform={`translate(${pktState.x},${pktState.y-28})`}>
         {showSub&&<g transform="translate(0,-20)">
          <rect x="-32" y="-9" width="64" height="17" rx="5" fill="#f59e0b" stroke="#fde68a" strokeWidth="1.2"/>
          <text textAnchor="middle" y="3" fill="#1c1102" fontSize="10" fontWeight="800" fontFamily="ui-monospace,Menlo,monospace">{step.packetSub}</text>
         </g>}
         <rect x={-bw/2} y="-12" width={bw} height="24" rx="7" fill="#f8fafc" stroke={pt.stroke} strokeWidth="2.4"/>
         <text textAnchor="middle" y="4" fill="#0b1320" fontSize="11.5" fontWeight="800" fontFamily="ui-monospace,Menlo,monospace">{step.packetLabel}</text>
        </g>;
       })()}
      </svg>
     </div>
     {step.stageAlert&&<div className={`vl-stage-alert tone-${step.stageAlert.tone}`} role="status">{step.stageAlert.text}</div>}
    </div>

    {/* Synchronized Ethernet / IP / TCP Frame Inspector */}
    <div className="vl-frame-box" aria-label="Live frame inspector">
     <div className="vl-frame-kicker">{activeCaption}</div>
     <div className="vl-frame-strip">
      {activeFields.map(f=><div key={f.id} className={`vl-field tone-${f.tone}${f.emphasis?' is-emphasis':''}`}>
       <strong>{f.label}</strong>
       {f.sub&&<span>{f.sub}</span>}
      </div>)}
     </div>
     <div className={`vl-frame-pill tone-${activePill.tone}`}>{activePill.text}</div>
    </div>

    {/* Playback & Step Controls */}
    <div className="vl-controls">
     <div className="vl-ctrl-group">
      <button type="button" className="vl-ctrl-btn" aria-pressed={playing} onClick={()=>setPlaying(p=>!p)}>{playing?'⏸ Pause':'▶ Play'}</button>
      <button type="button" className="vl-ctrl-btn" aria-label="Previous step" onClick={()=>{setPlaying(false);setStepIdx(i=>(i-1+mode.steps.length)%mode.steps.length);}}>◀ Prev</button>
      <button type="button" className="vl-ctrl-btn" aria-label="Next step" onClick={()=>{setPlaying(false);setStepIdx(i=>(i+1)%mode.steps.length);}}>Next ▶</button>
      <div className="vl-step-dots" role="group" aria-label="Steps in this mode">
       {mode.steps.map((s,i)=><button key={s.id} type="button" className="vl-dot" aria-current={i===safeIdx?'step':undefined} title={s.headline} onClick={()=>{setPlaying(false);setStepIdx(i);}}>{i+1}</button>)}
      </div>
     </div>
     <div className="vl-ctrl-group" role="group" aria-label="Animation speed">
      {[0.75,1,1.5].map(sp=><button key={sp} type="button" className="vl-ctrl-btn" aria-pressed={speed===sp} onClick={()=>setSpeed(sp)}>{sp}×</button>)}
     </div>
    </div>
   </section>

   {/* Synchronized Vendor Config Terminal Window */}
   <section className="vl-cfg-win" aria-label={`${topic.configHost} configuration`}>
    <div className="vl-cfg-bar">
     <div className="vl-cfg-title">
      <span className="vl-dots" aria-hidden="true"><i/><i/><i/></span>
      <span>{topic.configHost}.{vMeta.fileExt}</span>
     </div>
     <div className="vl-vendor-tabs" role="tablist" aria-label="Vendor CLI syntax">
      {VISUAL_VENDORS.map(v=><button key={v.id} type="button" role="tab" className="vl-vtab" aria-selected={vendor===v.id} onClick={()=>setVendor(v.id)}>{v.label}</button>)}
      <button type="button" className="vl-vtab" onClick={doCopy}>{copied?'Copied ✓':'Copy'}</button>
     </div>
    </div>
    <ol className="vl-code">
     {cfgLines.map((line,i)=>{
      const ln=i+1;
      const cls=hlSet.has(ln)?`vl-hl-${step.highlightTone??'info'}`:'';
      return <li key={ln} className={cls}><span className="ln">{ln}</span><span className="tx">{line}</span></li>;
     })}
    </ol>
    <div className={`vl-cfg-foot tone-${step.highlightTone??'info'}`}>
     <span>{activeStatus}</span>
     <span>Step {safeIdx+1}/{mode.steps.length} · {vMeta.label}</span>
    </div>
   </section>
  </div>
 </main>;
}
