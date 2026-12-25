/* Optics & Fiber (#optics): lessons, a "which module?" chooser, the module catalogue with what each device takes, and devices
   by speed. All figures come from the tables the simulator links with. */
import {useEffect,useMemo,useRef,useState} from 'react';
import {OPTIC_MODULES,OPTIC_TYPES} from '../../opticsCatalog.ts';
import {adviseTypes,atLimit,cableForModule,cableWords,DISTANCES,FAMILY_WHY,familyOf,metres} from '../../fitting.ts';
import {CAGE_LADDER,cageTakes,devicesBySpeed,LINK_SPEEDS,loadOpticsDone,OPTICS_LESSONS,OPTICS_SOURCES,runsAt,saveOpticsDone,takeOpticsLesson,type OpticsLesson} from '../../learn/opticsGuide.ts';
import {setFitMode} from '../../fitMode.ts';
import {matchSearch} from '../../search.ts';
import {SearchBar} from '../SearchBar.tsx';
import {FitModeSwitch} from './FitModeSwitch.tsx';
import './optics.css';

type Tab='learn'|'choose'|'modules'|'devices';
const TABS:[Tab,string][]=[['learn','Lessons'],['choose','Which module?'],['modules','Modules'],['devices','Devices by speed']];

/** Module widths to scale (SFP 13.4 mm, QSFP 18.35 mm, OSFP 22.58 mm) and fiber cores to scale. */
const SizeArt=()=><svg className="og-art" viewBox="0 0 520 120" role="img" aria-label="SFP, QSFP and OSFP modules drawn to scale by width">
 {([['SFP family',13.4,'1 lane',20],['QSFP family',18.35,'4 lanes, 8 in QSFP-DD',170],['OSFP',22.58,'8 lanes',345]] as const).map(([n,w,l,x])=><g key={n} transform={`translate(${x} 14)`}><rect width={w*5} height="38" rx="3" fill="#c3cad0" stroke="#5f7078"/><rect x={w*5/2-14} y="12" width="12" height="13" rx="2" fill="#1f3640"/><rect x={w*5/2+2} y="12" width="12" height="13" rx="2" fill="#1f3640"/><text y="58" className="t1">{n}</text><text y="74" className="t2">{l}</text></g>)}
 <text x="20" y="112" className="t2">Seen from the front, drawn to the same scale.</text></svg>;
const CoreArt=()=><svg className="og-art" viewBox="0 0 520 132" role="img" aria-label="Multimode and single-mode fiber cores drawn to scale">
 {([['Multimode OM3 / OM4','50 micron core',50,'#18a9b8',60],['Single-mode OS2','about 9 micron core',9,'#e0ad00',320]] as const).map(([n,l,core,c,x])=><g key={n} transform={`translate(${x} 48)`}><circle r="42" fill="#eef4f6" stroke={c} strokeWidth="4"/><circle r={core*42/125} fill={c}/><text x="54" y="-6" className="t1">{n}</text><text x="54" y="11" className="t2">{l}</text><text x="54" y="26" className="t2">in 125 micron glass</text></g>)}
 <text x="18" y="124" className="t2">Same outside size, very different core.</text></svg>;

function Lesson({l,done,onDone,onNext,next,onLab}:{l:OpticsLesson;done:boolean;onDone:()=>void;onNext?:()=>void;next?:string;onLab:(id:string,manual?:boolean)=>void}){
 const [pick,setPick]=useState<number|undefined>(undefined),ok=pick===l.check.answer;
 return <article className="og-lesson" aria-label={l.title}>
  <header><h2>{l.title}</h2><span>{l.minutes} min{done?' · done':''}</span></header>
  <p className="og-idea">{l.idea}</p>
  {l.id==='form-factors'&&<div className="og-artbox"><SizeArt/></div>}{l.id==='fiber'&&<div className="og-artbox"><CoreArt/></div>}
  <ul className="og-points">{l.points.map(p=><li key={p}>{p}</li>)}</ul>
  {l.table&&<div className="og-table"><table><caption>{l.table.caption}</caption><thead><tr>{l.table.head.map(h=><th key={h} scope="col">{h}</th>)}</tr></thead><tbody>{l.table.rows.map(r=><tr key={r.join('|')}>{r.map((c,i)=>i?<td key={i}>{c}</td>:<th key={i} scope="row">{c}</th>)}</tr>)}</tbody></table></div>}
  {l.versus&&<section className="og-versus" aria-label="Why this one"><h3>Why this one</h3><dl>{l.versus.map(v=><div key={v.pick+v.over}><dt>{v.pick} <span>over {v.over}</span></dt><dd>{v.why[0].toUpperCase()+v.why.slice(1)}</dd></div>)}</dl></section>}
  <section className="og-check" aria-label="Quick check"><h3>Quick check</h3><p>{l.check.q}</p>
   <div>{l.check.choices.map((c,i)=><button key={c} type="button" className={pick===undefined?'':i===l.check.answer&&ok?'ok':i===pick?(ok?'ok':'bad'):''} aria-pressed={pick===i} onClick={()=>{setPick(i);if(i===l.check.answer)onDone();}}>{c}</button>)}</div>
   {pick!==undefined&&<p className={ok?'og-why ok':'og-why bad'} role="status">{ok?`Right. ${l.check.why}`:'Not quite. Read the points above and try again.'}</p>}</section>
  <footer>{l.lab&&<button type="button" className="primary" onClick={()=>onLab(l.lab!.exercise,l.lab!.manual)}>{l.lab.label}</button>}{onNext&&<button type="button" className={l.lab?'':'primary'} onClick={onNext}>Next: {next}</button>}</footer>
  <p className="og-src">Checked against {l.src.map((s,i)=><span key={s}>{i?', ':''}<a href={OPTICS_SOURCES[s].url} target="_blank" rel="noreferrer">{OPTICS_SOURCES[s].label}</a></span>)}.</p>
 </article>;
}

function Chooser(){
 const [speed,setSpeed]=useState(10),[dist,setDist]=useState(80),rows=useMemo(()=>adviseTypes(speed,dist,Object.values(OPTIC_TYPES)),[speed,dist]),fits=rows.filter(r=>r.ok),out=rows.filter(r=>!r.ok),best=fits[0],second=fits.find(r=>best&&r.family!==best.family);
 return <section className="og-choose" aria-label="Which module">
  <div className="og-ask"><fieldset><legend>Speed</legend>{LINK_SPEEDS.map(s=><button key={s} type="button" aria-pressed={speed===s} onClick={()=>setSpeed(s)}>{s}G</button>)}</fieldset>
   <fieldset><legend>Distance</legend>{DISTANCES.map(d=><button key={d.id} type="button" aria-pressed={dist===d.m} onClick={()=>setDist(d.m)}>{d.label}</button>)}</fieldset></div>
  {best?<article className="og-answer" aria-live="polite"><span className="mp-tag">Suggested</span><h2>{best.type.printed}</h2><p>{best.why} It reaches {metres(best.reachM)}{best.fibre==='twinax'?'':` on ${best.fibre}`}.{atLimit(dist,best.reachM,best.type.engineKind)}</p>
    <dl><div><dt>Cable</dt><dd>{cableWords(best.type.engineKind!,best.type.connector)}</dd></div><div><dt>Fits</dt><dd>{best.type.ff.join(', ')} cages</dd></div><div><dt>Power</dt><dd>{best.type.powerW} W per end</dd></div><div><dt>Watch for</dt><dd>{best.note}</dd></div></dl>
    {second&&<p className="og-second"><b>Why not {second.type.printed}?</b> It also works. {second.note}</p>}</article>
   :<p className="og-answer">Nothing in the catalogue runs {speed}G over {metres(dist)} on its own. Use a lower speed, or an amplified DWDM system.</p>}
  <div className="og-two"><section aria-label="Other modules that work"><h3>Also works ({Math.max(0,fits.length-1)})</h3><ul>{fits.slice(1).map(r=><li key={r.type.id}><b>{r.type.printed}</b><small>{metres(r.reachM)} · {r.type.connector} · {r.type.powerW} W</small></li>)}</ul></section>
   <section aria-label="Modules that do not reach"><h3>Does not reach ({out.length})</h3><ul>{out.map(r=><li key={r.type.id} className="no"><b>{r.type.printed}</b><small>{r.why}</small></li>)}</ul></section></div>
 </section>;
}

function Modules(){
 const [q,setQ]=useState(''),[speed,setSpeed]=useState(0),types=useMemo(()=>Object.values(OPTIC_TYPES).filter(t=>t.engineKind),[]);
 const shown=types.filter(t=>(!speed||t.speedG===speed)&&(!q.trim()||matchSearch(q,t.printed,`${t.standard} ${t.connector} ${t.ff.join(' ')} ${OPTIC_MODULES.filter(m=>m.type===t.id).map(m=>m.pn).join(' ')}`)>=0)).sort((a,b)=>a.speedG-b.speedG);
 return <section aria-label="Module catalogue"><div className="og-tools"><SearchBar value={q} onChange={setQ} ariaLabel="Search modules" placeholder="Search a module, connector or part number" count={shown.length} total={types.length}/>
   <div className="og-pills" role="group" aria-label="Speed"><button type="button" aria-pressed={!speed} onClick={()=>setSpeed(0)}>All</button>{LINK_SPEEDS.map(s=><button key={s} type="button" aria-pressed={speed===s} onClick={()=>setSpeed(s)}>{s}G</button>)}</div></div>
  <details className="og-fit"><summary>Which module fits which cage?</summary><table><thead><tr><th scope="col">Cage</th><th scope="col">Takes</th></tr></thead><tbody><tr><th scope="row">SFP</th><td>SFP</td></tr><tr><th scope="row">SFP+</th><td>SFP+, SFP</td></tr><tr><th scope="row">SFP28</th><td>SFP28, SFP+, SFP</td></tr>{CAGE_LADDER.map(c=><tr key={c}><th scope="row">{c}</th><td>{cageTakes(c).join(', ')}</td></tr>)}</tbody></table><p>The switch must also support that speed on the port.</p></details>
  <ul className="og-cards">{shown.map(t=>{const pns=OPTIC_MODULES.filter(m=>m.type===t.id&&m.brand!=='Generic MSA'),reach=Object.entries(t.reach).map(([f,m])=>`${metres(m)}${f==='twinax'||f==='copper'?'':` ${f}`}`).join(', '),c=cableForModule(t.engineKind!);
   return <li key={t.id}><h3>{t.printed}</h3><p>{FAMILY_WHY[familyOf(t.engineKind!)].pick}</p><dl><div><dt>Reach</dt><dd>{reach}</dd></div><div><dt>Fits</dt><dd>{t.ff.join(', ')}</dd></div><div><dt>Plug</dt><dd>{t.connector}</dd></div>{c&&<div><dt>Cable</dt><dd>{cableWords(t.engineKind!,t.connector)}</dd></div>}<div><dt>Power</dt><dd>{t.powerW} W{t.approx?' (typical)':''}</dd></div>{pns.length>0&&<div><dt>Parts</dt><dd>{pns.slice(0,4).map(m=>`${m.brand} ${m.pn}`).join(', ')}</dd></div>}</dl></li>;})}</ul>
  {!shown.length&&<p>No module matches that.</p>}</section>;
}

const ROLE:Record<number,string>={1:'Desks, phones and small offices.',10:'Uplinks from access switches, and older servers.',25:'Servers to the top-of-rack switch.',40:'Older data-center links. New builds use 100G.',100:'Uplinks, campus cores and data-center leaf switches.',200:'Data-center fabric and AI servers.',400:'Data-center spine, large routers and AI back-end networks.',800:'The newest AI and spine switches.'};
function Devices(){
 const [speed,setSpeed]=useState(25),list=useMemo(()=>devicesBySpeed().filter(d=>runsAt(d,speed)),[speed]),adv=useMemo(()=>[2,80,2000].map(m=>({m,r:adviseTypes(speed,m,Object.values(OPTIC_TYPES)).find(x=>x.ok)})),[speed]);
 const groups=[...new Set(list.map(d=>d.kind))];
 return <section aria-label="Devices by speed"><div className="og-pills" role="group" aria-label="Link speed">{LINK_SPEEDS.map(s=><button key={s} type="button" aria-pressed={speed===s} onClick={()=>setSpeed(s)}>{s}G</button>)}</div>
  <article className="og-answer"><h2>To run {speed}G</h2><p>{ROLE[speed]} Both ends need a {speed}G port, a module for the distance, and matching speed and FEC settings.</p>
   <dl>{adv.map(a=><div key={a.m}><dt>{metres(a.m)}</dt><dd>{a.r?`${a.r.type.printed} with ${cableWords(a.r.type.engineKind!,a.r.type.connector)}`:'No module covers this'}</dd></div>)}</dl></article>
  {groups.map(k=><section key={k} className="og-devs"><h3>{({switch:'Switches',router:'Routers',server:'Servers',firewall:'Firewalls',ap:'Wireless',workstation:'Computers'} as Record<string,string>)[k]??k}</h3><ul>{list.filter(d=>d.kind===k).map(d=><li key={d.key}><b>{d.brand} {d.name.split(' · ')[0]}</b><small>{d.ports.map(p=>`${p.count} × ${p.rates.join('/')}G ${p.type}`).join(', ')}</small></li>)}</ul></section>)}
  <p className="og-src">Ports are listed at the speeds they run natively. Many QSFP ports also take slower modules, if the switch supports it.</p>
  {!list.length&&<p>No device in the library has a {speed}G module port.</p>}</section>;
}

export function OpticsGuide({onBack,onLab}:{onBack:()=>void;onLab:(exercise:string)=>void}){
 const [tab,setTab]=useState<Tab>('learn'),[done,setDone]=useState<string[]>(loadOpticsDone),[id,setId]=useState(()=>takeOpticsLesson()??OPTICS_LESSONS.find(l=>!done.includes(l.id))?.id??OPTICS_LESSONS[0].id),main=useRef<HTMLDivElement>(null);
 const i=OPTICS_LESSONS.findIndex(l=>l.id===id),l=OPTICS_LESSONS[i],nx=OPTICS_LESSONS[i+1];
 useEffect(()=>{saveOpticsDone(done);},[done]);
 useEffect(()=>{const f=()=>{const w=takeOpticsLesson();if(w){setTab('learn');setId(w);}};window.addEventListener('atlas:optics-lesson',f);return()=>window.removeEventListener('atlas:optics-lesson',f);},[]);
 const open=(x:string)=>{setId(x);main.current?.scrollIntoView({block:'start'});};
 const lab=(ex:string,manual?:boolean)=>{if(manual)setFitMode('manual');onLab(ex);};
 return <main className="optics-guide" aria-label="Optics and fiber">
  <header className="og-head"><div><h1>Optics &amp; Fiber</h1><p>What modules, connectors and fibers do, and how to pick the right one.</p></div><button type="button" className="primary" onClick={onBack}>Open Network Builder</button></header>
  <div className="og-tabs" role="tablist" aria-label="Optics sections" onKeyDown={e=>{const d=e.key==='ArrowRight'?1:e.key==='ArrowLeft'?-1:0;if(!d)return;e.preventDefault();const n=TABS[(TABS.findIndex(x=>x[0]===tab)+d+TABS.length)%TABS.length][0];setTab(n);document.getElementById(`og-tab-${n}`)?.focus();}}>{TABS.map(([t,n])=><button key={t} id={`og-tab-${t}`} type="button" role="tab" aria-selected={tab===t} aria-controls="og-panel" tabIndex={tab===t?0:-1} onClick={()=>setTab(t)}>{n}</button>)}</div>
  <div ref={main} id="og-panel" role="tabpanel" aria-labelledby={`og-tab-${tab}`}>
  {tab==='learn'&&<div className="og-learn">
   <nav aria-label="Optics lessons"><p>{done.length} of {OPTICS_LESSONS.length} done</p><ol>{OPTICS_LESSONS.map((x,n)=><li key={x.id}><button type="button" aria-current={x.id===id?'step':undefined} className={done.includes(x.id)?'done':''} onClick={()=>open(x.id)}><span aria-hidden="true">{done.includes(x.id)?'✓':n+1}</span>{x.title}</button></li>)}</ol>
    <FitModeSwitch label="In the Builder"/></nav>
   <Lesson key={l.id} l={l} done={done.includes(l.id)} onDone={()=>setDone(d=>d.includes(l.id)?d:[...d,l.id])} next={nx?.title} onNext={nx?()=>open(nx.id):undefined} onLab={lab}/></div>}
  {tab==='choose'&&<Chooser/>}{tab==='modules'&&<Modules/>}{tab==='devices'&&<Devices/>}</div>
 </main>;
}
