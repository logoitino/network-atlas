import {LABS,routeLabel,useWorkspaceHistory,type LabPage,type Panel} from './motion/workspaceHistory.ts';
import {requestLearnScreen} from './motion/navTarget.ts';
import {ProjectStudio,lastStudioPhase} from './ui/studio/ProjectStudio.tsx';
import type {Phase} from './ui/studio/studioData.ts';
import {useSessionField} from './motion/useSessionField.ts';
import {withViewTransition} from './motion/viewTransition.ts';
import {initHighlight} from './ui/highlightTokens.ts';
import {initTheme,isDark,setTheme} from './ui/theme.ts';
import './ui/highlight.css';
import {ExamCenter} from './ui/ExamCenter.tsx';
import {MemoryArcade} from './ui/MemoryArcade.tsx';
import {OpticsGuide} from './ui/optics/OpticsGuide.tsx';
import {requestOpticsLesson} from './learn/opticsGuide.ts';
import {VisualLab} from './ui/VisualLab.tsx';
import {requestOpen} from './ui/studio/bridge.ts';
import {situationBoard,situationById} from './learn/situationBoards.ts';
import {StartScreen,type QuickTemplate} from './ui/onboarding/StartScreen.tsx';
import {onboarding,useOnboarding,workspaceShown,setTier,chooseExperience} from './ui/onboarding/onboarding.ts';
import {requestOpenProject,useActiveProject} from './ui/projects.ts';
import {ProjectsDialog} from './ui/ProjectsDialog.tsx';
import {FeedbackDialog} from './ui/FeedbackDialog.tsx';
import {ResumeWork} from './ui/ResumeWork.tsx';
import type {WorkTarget} from './ui/recentWork.ts';
import {useActiveExam} from './learn/examState.ts';
import {createRoot} from 'react-dom/client';
import {useEffect,useMemo,useRef,useState} from 'react';
import {Hardware} from './Hardware.tsx';
import {change,cli,initial,link,forwarding,scenario,trace,tutor,verifiedEvidence,type Mode,type NodeId,type Optic,type Change,type Exercise} from './model.ts';
import {Builder} from './Builder.tsx';
import {Toolbox} from './Toolbox.tsx';
import {CommandPalette} from './CommandPalette.tsx';
import {globalLearningPaletteItems,type QuickSearchHit} from './search.ts';
import {requestExamTrack} from './learn/examContext.ts';
import {isMac} from './ui/keys.ts';
import {ExerciseCatalog,saveExerciseState} from './ui/LabGuide.tsx';
import {CliLog,editLineShortcut,setLineAndCaret} from './ui/cliKit.tsx';
import {TOP_BAR_WORKSPACES,LEARN_SECTIONS,isWorkspaceActive,type LearnMenuItem} from './ui/navOrder.ts';
import './app.css';import './ui/light-panels.css';
import './ui/workspace-navigation.css';
import './ui/dark.css';

const nodes:{id:NodeId;name:string;detail:string;x:number}[]=[{id:'host',name:'Laptop',detail:'192.0.2.20',x:90},{id:'access',name:'Access switch',detail:'Te1/1/1 · uplink',x:310},{id:'core',name:'Core gateway',detail:'192.0.2.1 · VLAN 10',x:530}];
const names=Object.fromEntries(nodes.map(n=>[n.id,n.name]));
const prompt={exec:'Access#',config:'Access(config)#',port:'Access(config-if)#','access-port':'Access(config-if)#'};

function App(){
 const [tools,setTools]=useSessionField('classic.tools',true),[lab,setLab]=useSessionField('classic.lab',initial),[view,setView]=useSessionField<'logical'|'hardware'>('classic.view','logical'),[selected,setSelected]=useSessionField<NodeId>('classic.node','access'),[running,setRunning]=useState(false),[cursor,setCursor]=useState<NodeId|null>(null),[mode,setMode]=useSessionField<Mode>('classic.mode','exec'),[cmd,setCmd]=useSessionField('classic.input',''),[log,setLog]=useSessionField('classic.log','Local teaching console. Type ? to list supported commands.'),[notice,setNotice]=useState('Ready to trace.'),[consoleOpen,setConsole]=useSessionField('classic.console',false);
 const timer=useRef<number[]>([]),input=useRef<HTMLInputElement>(null),directInput=useRef<HTMLInputElement>(null),activeConsoleTarget=useRef<'direct'|'bar'>('bar'),output=useRef<HTMLPreElement>(null),[classicHist,setClassicHist]=useState<string[]>([]),[classicHi,setClassicHi]=useState(-1),classicDraft=useRef('');
 const focusClassicInput=()=>{const el=activeConsoleTarget.current==='direct'?(directInput.current??input.current):(input.current??directInput.current);if(el&&document.activeElement!==el)el.focus({preventScroll:true});};
 const state=link(lab),coach=tutor(lab);
 const busy=running,vlanLab=lab.exercise==='vlan',forwards=forwarding(lab),[frameVlan,setFrameVlan]=useState<number|null>(null);

 const cancel=()=>{timer.current.forEach(clearTimeout);timer.current=[];setRunning(false);setCursor(null);setFrameVlan(null);};
 useEffect(()=>()=>timer.current.forEach(clearTimeout),[]);
 useEffect(()=>{if(output.current)output.current.scrollTop=output.current.scrollHeight;},[log]);
 useEffect(()=>{if(consoleOpen)input.current?.focus();},[consoleOpen]);

 function run(){
  cancel();setView('logical');
  const t=trace(lab),reduce=matchMedia('(prefers-reduced-motion: reduce)').matches;
  setNotice('Tracing an untagged ARP request from the laptop…');setRunning(true);setCursor(t.nodes[0]);
  if(reduce){if(t.nodes.includes('access'))setFrameVlan(lab.accessVlan);setCursor(t.nodes.at(-1)||null);setLab(t.lab);setNotice(t.text);setRunning(false);return;}
  for(let i=1;i<t.nodes.length;i++)timer.current.push(window.setTimeout(()=>{setCursor(t.nodes[i]);if(t.nodes[i]==='access')setFrameVlan(lab.accessVlan);},i*370));
  timer.current.push(window.setTimeout(()=>{setLab(t.lab);setNotice(t.text);setRunning(false);timer.current=[];},t.nodes.length*370));
 }
 function alter(a:Change){cancel();const next=change(lab,a);setLab(next.lab);setNotice(next.text);if(a.type==='power')setMode('exec');}
 function runCli(raw:string,keepCmd=false){if(busy)return;if(!raw.trim()){setLog(s=>(s+'\n'+prompt[mode]).slice(-16000));window.setTimeout(()=>focusClassicInput(),0);return;}const r=cli(lab,mode,raw);if(r.lab.rev!==lab.rev)cancel();setLab(r.lab);setMode(r.mode);setLog(s=>(s+'\n\n'+prompt[mode]+' '+raw+'\n'+r.text).slice(-16000));if(!keepCmd){setCmd('');setClassicHist(h=>[raw,...h.filter(x=>x!==raw)].slice(0,25));setClassicHi(-1);classicDraft.current='';}if(r.lab.rev!==lab.rev)setNotice(r.text);window.setTimeout(()=>focusClassicInput(),0);}
 function reset(exercise:Exercise=lab.exercise){cancel();setLab(scenario(exercise));setView('logical');setSelected('access');setConsole(false);setMode('exec');setCmd('');setLog('Local teaching console. Type ? to list supported commands.');setNotice('Ready to trace.');}
 function next(){if(coach.action==='Trace request')run();else if(coach.action==='Hardware')withViewTransition(()=>{setSelected('access');setView('hardware');},{kind:'view'});else if(coach.action==='Console'){setSelected('access');setConsole(true);input.current?.focus();}else reset();}

 return <main className="full-lab">
  <div className={tools?'lab-stage':'lab-stage tools-closed'}>
   <header className="lab-hud-top">
    <div className="hud-title">
     <span className="tag">{vlanLab?'DATA LINK':'PHYSICAL'}</span>
     <h1>{vlanLab?'Restore the right VLAN.':'Recover the uplink.'}</h1>
     <span className={'badge '+(state.up?'good':'bad')}><span aria-hidden="true">*</span> Uplink {state.up?'up':'down'}</span>
    </div>
    <div className="builder-bar hud-actions">
     <nav className="exercise-picker" aria-label="Exercises">
      <button onClick={()=>reset('uplink')} aria-pressed={!vlanLab}>01 · Uplink recovery</button>
      <button onClick={()=>reset('vlan')} aria-pressed={vlanLab}>02 · VLAN mismatch</button>
     </nav>
     <div role="group" aria-label="Lab view" className="view-switch">
      <button aria-pressed={view==='logical'} onClick={()=>withViewTransition(()=>setView('logical'),{kind:'view'})}>2D topology</button>
      <button aria-pressed={view==='hardware'} onClick={()=>withViewTransition(()=>setView('hardware'),{kind:'view'})}>3D hardware</button>
     </div>
     <button onClick={()=>setConsole(v=>!v)} aria-expanded={consoleOpen}>Console</button>
     <button onClick={()=>reset()}>Reset exercise</button>
    </div>
   </header>

   <section className="scene full-canvas" aria-label="Lab workspace">
    {view==='logical'?<div className="logical">
     <svg viewBox="0 0 620 238" role="group" aria-label="Laptop connected through an access switch to the core gateway">
      <path d="M90 115H310" stroke={lab.power?'#73d3b8':'#cf786e'} strokeWidth="4"/>
      <path d="M310 115H530" stroke={state.up?'#73d3b8':'#cf786e'} strokeWidth="4" strokeDasharray={state.up?undefined:'8 10'}/>
      <text x="200" y="83" textAnchor="middle">{vlanLab?'COPPER · UNTAGGED':'COPPER'}</text>
      <text x="420" y="83" textAnchor="middle">{vlanLab?'FIBER · 802.1Q TRUNK':'DUPLEX FIBER'}</text>
      {nodes.map(n=><g key={n.id} tabIndex={0} role="button" aria-pressed={selected===n.id} aria-label={n.name} onClick={()=>setSelected(n.id)} onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();setSelected(n.id);}}}>
       <rect x={n.x-55} y="96" width="110" height="38" rx="7" className={selected===n.id?'active-node':'node'}/>
       <text x={n.x} y="120" textAnchor="middle" className="node-title">{n.name}</text>
       <text x={n.x} y="157" textAnchor="middle" className="node-detail">{vlanLab&&n.id==='access'?'Gi1/0/1 · client access':n.detail}</text>
      </g>)}
      {cursor&&<circle className="packet" cx={nodes.find(n=>n.id===cursor)?.x} cy="68" r="6"/>}
     </svg>
     <div className="scene-note">Selected: <strong>{names[selected]}</strong> · {state.why}{frameVlan!==null&&<span className="frame-note"> Access switch classifies the request as VLAN {frameVlan}.</span>}{vlanLab&&lab.trace==='blocked'&&<span className="frame-note"> Forwarding: blocked.</span>}</div>
    </div>:<Hardware lab={lab} selected={selected} onSelect={setSelected}/>}
    {consoleOpen&&(()=>{const onClassicKey=(e:React.KeyboardEvent<HTMLInputElement>)=>{if((e.key==='z'||e.key==='Z')&&e.ctrlKey&&!e.metaKey){e.preventDefault();e.stopPropagation();if(mode!=='exec')runCli('end');return;}if(e.ctrlKey&&!e.metaKey&&!e.altKey&&(e.key==='c'||e.key==='C')){const inpEl=e.currentTarget;if(window.getSelection()?.toString()||(inpEl.selectionStart!==null&&inpEl.selectionEnd!==null&&inpEl.selectionStart!==inpEl.selectionEnd))return;e.preventDefault();e.stopPropagation();setLog(s=>(s+'\n'+prompt[mode]+' '+cmd+'^C').slice(-16000));setCmd('');setClassicHi(-1);return;}{const inpEl=e.currentTarget;const sc=editLineShortcut(cmd,inpEl.selectionStart??cmd.length,inpEl.selectionEnd??cmd.length,e.key,e.ctrlKey,e.metaKey,e.altKey);if(sc){e.preventDefault();e.stopPropagation();if(sc.kind==='clear'){setLog('');return;}setLineAndCaret(inpEl,sc.cursor,()=>setCmd(sc.cmd));return;}}if(e.key==='?'&&!e.ctrlKey&&!e.metaKey&&!e.altKey){e.preventDefault();runCli('?',true);return;}if(e.key==='Enter'){e.preventDefault();runCli(cmd);return;}if(e.key==='ArrowUp'&&classicHist.length){e.preventDefault();if(classicHi<0)classicDraft.current=cmd;const n=Math.min(classicHist.length-1,classicHi+1);setClassicHi(n);setCmd(classicHist[n]);}else if(e.key==='ArrowDown'){e.preventDefault();const n=classicHi-1;if(n>=-1){setClassicHi(n);setCmd(n>=0?classicHist[n]:classicDraft.current);}}};return <div className="terminal"><header><span>ACCESS SWITCH · IOS-STYLE TRAINING</span><button type="button" onClick={()=>runCli('?')} disabled={busy}>Commands</button></header><CliLog preRef={output} label="Console output" text={log} direct={{prompt:prompt[mode],cmd,disabled:busy,ariaLabel:'Direct console input',inputRef:directInput,onFocus:()=>{activeConsoleTarget.current='direct';},onChange:setCmd,onKeyDown:onClassicKey}}/><div className="terminal-row" role="group" aria-label="Console command"><label htmlFor="command">{prompt[mode]}</label><input ref={input} id="command" value={cmd} onFocus={()=>{activeConsoleTarget.current='bar';}} onChange={e=>setCmd(e.target.value)} onKeyDown={onClassicKey} autoComplete="off" spellCheck={false} placeholder="Enter a practice command — or click in the console above" disabled={busy}/><button type="button" disabled={busy} onClick={()=>runCli(cmd)}>Run</button></div></div>;})()}
    <div className="notice hud-status" role="status">{notice}</div>
   </section>

   <Toolbox open={tools} onToggle={setTools} id="guided-toolbox">
    <div className="rail">
     <section className="coach">
      <div className="tag">LIVE TUTOR</div>
      <h2>{coach.heading}</h2>
      <p>{coach.why}</p>
      <button className="primary" onClick={next} disabled={busy}>{coach.action}</button>
      {busy&&<button onClick={()=>{cancel();setNotice('Trace stopped. Run again to restart.');}}>Stop trace</button>}
      {vlanLab&&lab.trace==='blocked'&&state.up&&<details className="repair-hint"><summary>Show a CLI repair hint</summary><ol><li><code>configure terminal</code></li><li><code>{lab.accessVlan!==10?'interface Gi1/0/1':'interface Te1/1/1'}</code></li><li><code>{lab.accessVlan!==10?'switchport access vlan 10':'switchport trunk allowed vlan 10'}</code></li><li><code>end</code>, then verify with <code>show vlan brief</code>.</li></ol></details>}
     </section>
     <section className="controls">
      <div className="tag">{vlanLab?'LINK VS. FORWARDING':'ACCESS UPLINK / TE1/1/1'}</div>
      <dl>
       {vlanLab&&<><div><dt>Gateway SVI</dt><dd>VLAN 10</dd></div><div><dt>Physical carrier</dt><dd>{state.up?'Up':'Down'}</dd></div><div><dt>Teaching path</dt><dd>{lab.trace==='idle'?'Not traced':forwards.up?'Reachable':'Blocked'}</dd></div></>}
       <div><dt>Local optic</dt><dd>{lab.optic==='empty'?'Empty cage':`10GBASE-${lab.optic}`}</dd></div>
       <div><dt>Peer / cable</dt><dd>SR / multimode</dd></div>
       <div><dt>Chassis</dt><dd>{lab.power?'On':'Maintenance'}</dd></div>
       <div><dt>Evidence</dt><dd>{verifiedEvidence(lab)?'Current verification':'Not recorded'}</dd></div>
      </dl>
      <button onClick={()=>alter({type:'power'})} disabled={busy}>{lab.power?'Enter maintenance':'Power on chassis'}</button>
      <label htmlFor="optic">Install simulated optic</label>
      <select id="optic" value={lab.optic} onChange={e=>alter({type:'optic',optic:e.target.value as Optic})} disabled={lab.power||busy}><option value="LR">LR — single-mode</option><option value="SR">SR — multimode</option><option value="empty">Remove optic</option></select>
      <p className="fine">{vlanLab&&<>Configure the laptop port in the console; the optic swap is not needed for the seeded VLAN fault. </>}Illustrative chassis and link behavior. No real equipment access or vendor certification.</p>
     </section>
    </div>
   </Toolbox>
  </div>
 </main>;
}

// v31: the "Guided exercises" tab is the full 36-exercise catalog; #guided stays as the classic uplink lab (deep link)
// The classic lab stays under Guided exercises, but has its own history entry.
// v33 (B26): a first visit with no saved work opens the Career path (the beginner's front door); afterwards the app
// reopens wherever the hash says, else the Network Builder
const FIRST_KEY='network-atlas-visited';
function LearnMenu({page,go,learn,onOpenStart,onFeedback}:{page:LabPage;go:(p:LabPage)=>void;learn:(p:Panel)=>void;onOpenStart:()=>void;onFeedback:()=>void}){
 const [open,setOpen]=useState(false),ref=useRef<HTMLDivElement>(null);
 useEffect(()=>{if(!open)return;const off=(e:PointerEvent)=>{if(!ref.current?.contains(e.target as Node))setOpen(false);};const k=(e:KeyboardEvent)=>{if(e.key==='Escape')setOpen(false);};window.addEventListener('pointerdown',off);window.addEventListener('keydown',k);return()=>{window.removeEventListener('pointerdown',off);window.removeEventListener('keydown',k);};},[open]);
 const learning=page==='career'||page==='exercises'||page==='guided'||page==='arcade'||page==='optics'||page==='visuals';
 const runItem=(it:LearnMenuItem)=>{
  setOpen(false);
  if(it.kind==='page'){go(it.page);return;}
  if(it.kind==='panel'){if(it.panel==='handbook'&&page==='studio'){window.dispatchEvent(new CustomEvent('atlas:handbook',{detail:''}));return;}learn(it.panel);return;}
  if(it.kind==='procedures'){requestLearnScreen({kind:'procedures'});go('network');return;}
  if(it.kind==='builds'){requestLearnScreen({kind:'builds'});go('network');return;}
  if(it.kind==='bootcamp'){requestLearnScreen({kind:'bootcamp'});go('network');return;}
  if(it.kind==='start'){onOpenStart();return;}
  if(it.kind==='look'){setTheme(isDark()?'light':'dark');return;}
  onFeedback();
 };
 return <div className="learn-menu" ref={ref}><button type="button" aria-haspopup="menu" aria-expanded={open} aria-pressed={learning} onClick={()=>setOpen(o=>!o)}>Learn ▾</button>
  {open&&<div className="learn-pop" role="menu" aria-label="Learn">
   {LEARN_SECTIONS.map(sec=><div key={sec.stage} className="learn-group" role="group" aria-label={sec.stage}>
    <div className="learn-sec" role="presentation">{sec.stage}</div>
    {sec.items.map(it=><button key={it.id} role="menuitem" onClick={()=>runItem(it)}>{it.label}</button>)}
   </div>)}
  </div>}</div>;
}
function labPage():LabPage{let hash='';try{hash=location.hash.slice(1);}catch{/* sandboxed */}if(hash.startsWith('studio/'))return 'studio';if(hash==='exams/run')return 'exams';if(hash==='guided'||hash==='exercises'||hash==='datacenter'||hash==='world'||hash==='plans'||hash==='career'||hash==='network'||hash==='studio'||hash==='exams'||hash==='arcade'||hash==='optics'||hash==='visuals')return hash;
 try{const first=!localStorage.getItem(FIRST_KEY)&&!localStorage.getItem('network-atlas-builder-v1');localStorage.setItem(FIRST_KEY,'1');if(first&&!hash)return 'career';}catch{/* private mode */}
 return 'network';}
/* Always open on the level-select Start screen when visiting without a deep link (including inside sandboxed iframes like Meta Artifacts); automated Playwright runs (navigator.webdriver) still jump straight to the hash/workspace. */
function wantsStart():boolean{
 let hash='';try{hash=location.hash;}catch{/* sandboxed */}
 if(hash==='#start')return true;
 if(hash)return false;
 try{if((navigator as {webdriver?:boolean}).webdriver)return false;}catch{/* */}
 return true;
}
function Workspace(){
 const [initial]=useState(()=>({start:wantsStart(),page:labPage(),phase:lastStudioPhase()}));
 const {entry,visit,move,previous,next}=useWorkspaceHistory(initial.page,initial.start);
 const {page,route}=entry,start=route==='start';
 const [shellProjectsOpen,setShellProjectsOpen]=useState(false);
 const [shellFeedbackOpen,setShellFeedbackOpen]=useState(false);
 const [shellPaletteOpen,setShellPaletteOpen]=useState(false);
 const [workRequest,setWorkRequest]=useState<WorkTarget|null>(null);
 function resumeWork(target:WorkTarget){setWorkRequest(target);if(route!==target.view)visit(target.view);}
 const ob=useOnboarding();
 const activeProj=useActiveProject();
 const activeExam=useActiveExam();
 const onBuilder=page!=='guided'&&page!=='exercises'&&page!=='studio'&&page!=='exams'&&page!=='arcade'&&page!=='optics'&&page!=='visuals';
 const [drawer,setDrawer]=useState(()=>innerWidth>=1100);
 function go(to:LabPage){if(!start&&page===to&&to==='studio')return;visit(to==='studio'?`studio/${lastStudioPhase()}`:to);}
 const panel=route.startsWith('network/')?route.slice(8) as Panel:undefined;
 function showPanel(p:Panel|null){
  if(start||page!=='network')return;
  if(p)visit(`network/${p}`);else if(panel)visit('network',false,true);
 }
 const openStart=()=>visit('start');
 const resumeExam=()=>previous==='exams/run'&&start?move(-1):visit('exams/run');
 function closeStartTo(target:LabPage='network'){
  try{localStorage.setItem(FIRST_KEY,'1');}catch{/* restricted frame */}
  if(previous===target)move(-1);else visit(target,false,!previous);
 }
 useEffect(()=>{setShellProjectsOpen(false);setShellFeedbackOpen(false);setShellPaletteOpen(false);setWorkRequest(v=>v?.view===entry.route?v:null);},[entry]);
 function openProjects(){if(onBuilder&&!start){requestOpenProject({kind:'dialog'});}else setShellProjectsOpen(true);}
 function openFeedback(){if(onBuilder&&!start){window.dispatchEvent(new CustomEvent('atlas:open-feedback'));}else setShellFeedbackOpen(true);}
 function openSearch(){if(onBuilder&&!start){window.dispatchEvent(new CustomEvent('atlas:palette'));}else setShellPaletteOpen(true);}
 useEffect(()=>{
  if(onBuilder&&!start)return;
  const onKey=(e:KeyboardEvent)=>{
   if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){e.preventDefault();setShellPaletteOpen(o=>!o);}
   else if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='s'){e.preventDefault();openProjects();}
  };
  window.addEventListener('keydown',onKey);
  return()=>window.removeEventListener('keydown',onKey);
 },[onBuilder,start]); // eslint-disable-line react-hooks/exhaustive-deps
 const ensureOnboarded=()=>{if(!ob.experience)chooseExperience('some');};
 const toPage=(target:LabPage)=>{if(start)closeStartTo(target);else if(target==='exams'&&route==='exams/run')visit('exams');else if(page!==target)go(target);};
 const toNetwork=()=>toPage('network');
 const launchExercise=(id:string)=>{ensureOnboarded();if(onBuilder)requestLearnScreen({kind:'exercise',id});else saveExerciseState({id,startedAt:Date.now(),fresh:true,open:true});toNetwork();};
 const shellPaletteItems=useMemo(()=>globalLearningPaletteItems({
  openExercise:id=>launchExercise(id),
  openDayOne:(lessonId,title)=>{ensureOnboarded();requestLearnScreen({kind:'dayone',lessonId,title});toNetwork();},
  openLab:(labId,label)=>{ensureOnboarded();requestOpenProject({kind:'lab',labId,name:label});toNetwork();},
  openProtocolLab:scenario=>{ensureOnboarded();requestLearnScreen({kind:'protolab',scenario});toNetwork();},
  openHowTo:(scenarioId,title)=>{ensureOnboarded();requestLearnScreen({kind:'howto',scenarioId,title});toNetwork();},
  openMission:(missionId,title)=>{ensureOnboarded();requestLearnScreen({kind:'mission',missionId,title});toNetwork();},
  openAcademy:ticketId=>{ensureOnboarded();requestLearnScreen({kind:'academy',ticketId});toNetwork();},
  openDrill:deck=>{ensureOnboarded();requestLearnScreen({kind:'drills',deck});toNetwork();},
  openHandbook:card=>{if(page==='studio'&&!start){window.dispatchEvent(new CustomEvent('atlas:handbook',{detail:card??''}));return;}ensureOnboarded();requestLearnScreen({kind:'handbook',card});toNetwork();},
  openExams:tid=>{ensureOnboarded();if(tid)requestExamTrack(tid);toPage('exams');},
  openLearnPath:()=>{ensureOnboarded();requestLearnScreen({kind:'path'});toNetwork();},
  openCoach:(tab,query)=>{ensureOnboarded();requestLearnScreen({kind:'coach',tab,query});toNetwork();},
  goWorkspace:to=>{ensureOnboarded();toPage(to);},
  openProjects:()=>openProjects(),
  openStart:()=>openStart(),
  openLiveOps:tab=>{ensureOnboarded();requestLearnScreen({kind:'liveops',tab});toNetwork();},
 }),[page,route,start,onBuilder,ob.experience]); // eslint-disable-line react-hooks/exhaustive-deps
 function handleLaunchHit(hit:QuickSearchHit){
  const a=hit.action;
  if(a.kind==='exercise')launchExercise(a.id);
  else if(a.kind==='dayone'){requestLearnScreen({kind:'dayone',lessonId:a.lessonId,title:a.title});toNetwork();}
  else if(a.kind==='lab'){requestOpenProject({kind:'lab',labId:a.labId,name:a.name});toNetwork();}
  else if(a.kind==='protolab'){requestLearnScreen({kind:'protolab',scenario:a.scenario});toNetwork();}
  else if(a.kind==='howto'){requestLearnScreen({kind:'howto',scenarioId:a.scenarioId,title:a.title});toNetwork();}
  else if(a.kind==='exams'){requestExamTrack(a.trackId);toPage('exams');}
  else if(a.kind==='arcade'){toPage('arcade');}
  else if(a.kind==='optics'){requestOpticsLesson(a.lessonId);toPage('optics');}
 }
 function handleQuickStart(tpl:QuickTemplate){
  requestOpenProject(tpl.kind==='lab'&&tpl.labId?{kind:'lab',labId:tpl.labId,name:tpl.title}:{kind:'blank',name:tpl.title});
  closeStartTo('network');
 }
 return <>
  {start&&<StartScreen
   onDone={()=>closeStartTo('network')}
   onOpenProject={(b,name,id,notes)=>{requestOpenProject({kind:'board',board:b,name,id,notes});closeStartTo('network');}}
   onQuickStart={handleQuickStart}
   onLaunchHit={handleLaunchHit}
   onOpenSearch={()=>setShellPaletteOpen(true)}
   onDismiss={previous?()=>move(-1):next?()=>move(1):undefined}
   returnLabel={previous==='exams/run'&&activeExam?'Exam in progress':previous||next?routeLabel((previous??next)!):undefined}
   onResume={activeExam?resumeExam:undefined}
   onNavigate={previous||next?go:undefined}
   onFeedback={()=>setShellFeedbackOpen(true)}
  />}
  <nav className="workspaces" aria-label="Lab workspaces" inert={start}>
   <span className="workspace-label">NETWORK ATLAS</span>
   <span className="ws-history" role="group" aria-label="Workspace history">
    <button type="button" className="ws-back-btn" aria-label="Back" title={previous?`Back to ${routeLabel(previous)}`:'No previous screen'} disabled={!previous} onClick={()=>move(-1)}><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M10 3 5 8l5 5"/></svg><span>Back</span></button>
    <button type="button" className="ws-forward-btn" aria-label="Forward" title={next?`Forward to ${routeLabel(next)}`:'No next screen'} disabled={!next} onClick={()=>move(1)}><svg viewBox="0 0 16 16" aria-hidden="true"><path d="m6 3 5 5-5 5"/></svg></button>
    <button type="button" className="ws-home-btn" aria-label="Home" title="Home · Return to a workspace or choose your level" onClick={openStart}><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M1 7 8 1l7 6M3 6v8h3v-4h4v4h3V6"/></svg><span>Home</span></button>
   </span>
   {/* v34 IA: the top bar is about where you are (workspaces); what to study lives under Learn ▾ */}
   <LearnMenu page={page} go={go} learn={p=>visit(`network/${p}`)} onOpenStart={openStart} onFeedback={openFeedback}/>
   {TOP_BAR_WORKSPACES.filter(id=>workspaceShown(ob.tier,id)).map(id=>{const name=LABS.find(([k])=>k===id)?.[1]??id;return <button key={id} aria-label={name} aria-pressed={isWorkspaceActive(id,page)} title={id==='studio'?'Project Studio — Plan, Floor Plans & Takeoff, Design, Materials & Estimating, Build, Execute, Handover':undefined} onClick={()=>go(id)}>{name}{id==='studio'&&page==='plans'?<span className="ws-sub-pill" aria-hidden="true"> · Plans</span>:null}</button>;})}
   {/* v49: workspaces tucked away while you learn are one visible click away (not only in Learn ▾) */}
   {TOP_BAR_WORKSPACES.some(id=>!workspaceShown(ob.tier,id))&&<button type="button" className="ws-more" title="Some workspaces are tucked away while you learn — show them all" onClick={()=>setTier('all')}>Show everything</button>}
   {/* v33 (B14): on phones the workspace tabs become one select (placed before .ws-util so compact phones never overflow) */}
   <select className="workspace-select" aria-label="Workspace" value={page} onChange={e=>{if(e.target.value==='__start'){openStart();return;}go(e.target.value as LabPage);}}>{LABS.map(([id,name])=><option key={id} value={id}>{name}</option>)}<option value="__start">Choose level / Start screen…</option></select>
   {/* the free width of the bar: Builder measures this slot and lays its "You are here" trail over it, so the trail shortens (or hides) instead of overlapping a button */}
   <span className="ws-context-slot" hidden={!onBuilder||start}/>
   <span className="ws-util">
    <button type="button" className="ws-search-btn" aria-label="Search" title="Search labs, guided lessons, exercises, devices & tools (Ctrl/⌘ K)" onClick={openSearch}>
     <svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="7" cy="7" r="4.8"/><path d="m10.6 10.6 3.4 3.4"/></svg>
     <span className="ws-search-lbl">Search</span>
     <kbd aria-hidden="true">{isMac?'⌘K':'Ctrl K'}</kbd>
    </button>
    {!start&&<ResumeWork route={route} onResume={resumeWork}/>}
    {activeExam&&page!=='exams'&&<button type="button" className="ws-exam-pill" aria-label="Resume Exam" title="Return to your paused exam" onClick={resumeExam}><span>Resume </span>Exam</button>}
    <button type="button" className="ws-proj-btn" aria-label={activeProj.id?`Projects: ${activeProj.name}`:'Projects'} title={`Project: ${activeProj.name}${activeProj.dirty?' (unsaved changes)':''} — click to save, export .atlas.json, or open Recent Projects`} onClick={openProjects}>
     {activeProj.dirty&&<i className="ws-dirty-dot" aria-hidden="true"/>}
     <span className="ws-proj-label">{activeProj.id?activeProj.name:'Projects'}</span>
    </button>
    <button type="button" className="ws-fb-btn" title="Report a bug, CLI issue, 3D glitch, or feature idea" onClick={openFeedback}>Feedback</button>
   </span>
  </nav>
  {shellProjectsOpen&&<ProjectsDialog projectName={activeProj.name} projectId={activeProj.id} projectNotes={activeProj.notes} level={ob.experience}
   onOpenBoard={(b,name,id,notes)=>{ensureOnboarded();requestOpenProject({kind:'board',board:b,name,id,notes});setShellProjectsOpen(false);toNetwork();}}
   onLoadLab={(labId,label)=>{ensureOnboarded();requestOpenProject({kind:'lab',labId,name:label});setShellProjectsOpen(false);toNetwork();}}
   onSaved={()=>{}} onClose={()=>setShellProjectsOpen(false)}/>}
  {shellFeedbackOpen&&<FeedbackDialog context={{workspace:start?'start':page,level:ob.experience??ob.tier}} onClose={()=>setShellFeedbackOpen(false)}/>}
  {shellPaletteOpen&&(!onBuilder||start)&&<CommandPalette items={shellPaletteItems} onClose={()=>setShellPaletteOpen(false)}/>}
  {/* v31 (E-7): the guided lab starts above the fold; the exercise gallery is a collapsible left drawer beside it */}
  {page==='exercises'&&<div className="ex-page">
   <ExerciseCatalog onOpen={id=>{saveExerciseState({id,startedAt:Date.now(),fresh:true,open:true});go('network');}}/>
   <aside className="ex-classic"><strong>Classic lab</strong><p>Recover the uplink: a two-step troubleshooting drill (optic mismatch, then a VLAN mismatch) on a simplified topology.</p><button onClick={()=>go('guided')}>Open the classic uplink lab</button></aside>
  </div>}
  <div className={`guided-layout${drawer?'':' drawer-closed'}`} hidden={page!=='guided'}>
   {page==='guided'&&<aside className="guided-drawer" aria-label="Exercise catalog">
    <button className="guided-drawer-toggle" aria-expanded={drawer} onClick={()=>setDrawer(o=>!o)} title={drawer?'Hide the exercise catalog':'Show the exercise catalog'}>{drawer?'‹ Exercises':'Exercises ›'}</button>
    {drawer&&<div className="guided-drawer-body"><ExerciseCatalog onOpen={id=>{saveExerciseState({id,startedAt:Date.now(),fresh:true,open:true});go('network');}}/></div>}
   </aside>}
   {/* v37 UX-9/18: the classic uplink lab is mounted only on its own page — its tutor and optic picker never leak into the builder */}
   {page==='guided'&&<div className="guided-lab"><App/></div>}
  </div>
  {page==='studio'&&<ProjectStudio phase={route.startsWith('studio/')?route.slice(7) as Phase:route==='studio'?initial.phase:undefined} onPhase={phase=>visit(`studio/${phase}`)} onOpenPlans={()=>go('plans')} onNavigate={(to,o)=>{requestOpen({...(o?.lab?{lab:o.lab}:{}),...(o?.diagram?{diagram:true}:{}),...(o?.name?{name:o.name}:{})});go(to);}}/>}
  {page==='exams'&&!start&&<ExamCenter running={route==='exams/run'} onRoute={(run,replace)=>visit(run?'exams/run':'exams',false,replace)} onBack={()=>go('network')} onOpenSituation={id=>{const s=situationById(id);if(!s)return;requestOpen({lab:situationBoard(s),name:s.title,note:`Exam situation: ${s.title}. Try things out; your exam is paused in Exam Center. Ctrl+Z restores your previous workspace.`});go('network');}} onOpenLab={l=>{
   if(l.kind==='exercise'){saveExerciseState({id:l.ref,startedAt:Date.now(),fresh:true,open:true});go('network');}
   else if(l.kind==='protolab'){requestLearnScreen({kind:'protolab',scenario:l.ref});go('network');}
   else if(l.kind==='drills'){requestLearnScreen({kind:'drills',deck:l.ref});go('network');}
   else{requestLearnScreen({kind:'path'});go('network');}
  }}/>}
  {page==='arcade'&&!start&&<MemoryArcade onOpenExercise={id=>{saveExerciseState({id,startedAt:Date.now(),fresh:true,open:true});go('network');}} onBackToBuilder={()=>go('network')}/>}
  {page==='optics'&&!start&&<OpticsGuide onBack={()=>go('network')} onLab={id=>{saveExerciseState({id,startedAt:Date.now(),fresh:true,open:true});go('network');}}/>}
  {page==='visuals'&&!start&&<VisualLab onBack={()=>go('network')} onOpenBootcamp={(trackId,moduleIdx)=>{requestLearnScreen({kind:'bootcamp',trackId,moduleIdx});go('network');}}/>}
  {page!=='guided'&&page!=='exercises'&&page!=='studio'&&page!=='exams'&&page!=='arcade'&&page!=='optics'&&page!=='visuals'&&<Builder workRequest={!start&&route===workRequest?.view?workRequest:null} onWorkHandled={t=>setWorkRequest(v=>v===t?null:v)} panel={panel} onPanel={showPanel} view={page==='datacenter'?'dc':page==='world'?'world':page==='plans'?'plans':'network'} career={page==='career'} onNavigate={p=>go(p as LabPage)}/>}
 </>;
}
initTheme();
initHighlight(); /* v49: the saved highlight settings before the first paint */
createRoot(document.getElementById('root')!).render(<Workspace/>);
