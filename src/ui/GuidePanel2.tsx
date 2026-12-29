/* v38: the unified guide panel — one shell for how-to guides, the data-center build guide and (via adapters) exercises,
   procedures and activities. Docked on the right of the map by default, draggable into a floating card (snaps to the
   nearest corner, remembered), collapses to a slim rail with the progress ring, and becomes a bottom sheet on a phone.
   State and checks come from useGuide (learn agent); "Show me" goes through ui/highlight.ts. */
import {ProTip} from './studio/ProTip.tsx';
import {CopyButton,CopySelection} from './CopyButton.tsx';
import {DeviceCommandsView,type CommandDeviceEntry} from './DeviceCommandsView.tsx';
import {suggestCloneSource} from './configClone.ts';
import {deviceCommandBook} from '../learn/deviceCommands.ts';
import {copyText} from './clipboard.ts';
import {WhyChips} from './LearnPath.tsx';
import {restMessage,useGuide} from './useGuide.ts';
import {WhyItFailed} from './GuidedFix.tsx';
import {explainStepFailure} from '../learn/guidedFix.ts';
/** does learn's diagnosis find a cause for this failed step? (else the panel shows the step's own failure detail) */
const hasDiagnosis=(b:Board,s:GuideStep,detail:string,level?:LearnerLevel)=>{try{return Boolean(explainStepFailure(b,s,detail,level??'beginner').fault);}catch{return false;}};
import {stepWhy,assistStep,tickProgress,initProgress,commandMatchesVerifyStep,type HowTo,type GuideStep,type GuideCheck,type GuideTarget} from '../learn/howto.ts';
import {onCommand} from './commandBus.ts';
import {clearGuideSession} from './builderSession.ts';
import {useEffect,useMemo,useRef,useState,type PointerEvent as RPointerEvent} from 'react';
import type {Board} from '../board.ts';
import type {LearnerLevel} from '../learn/levels.ts';
import {walkNext,walkOrder,walkStart} from '../learn/walkthrough.ts';
import {loadPopQuizEnabled,popQuizForStep,savePopQuizEnabled} from '../learn/popQuiz.ts';
import {showTarget,clearHighlight,type HighlightHosts} from './highlight.ts';
import {openDesktopApp} from './DesktopTab.tsx';
import {isHost} from './ConfigTab.tsx';
import {matchSearch} from '../search.ts';
import {SearchBar} from './SearchBar.tsx';
import {FitPlan,type FitHandlers} from './optics/FitPlan.tsx';
import {learnerCables,loadHandSeen,saveHandSeen,withByHand} from './optics/byHand.ts';
import {stepCables,takeApart} from '../fitting.ts';
import './guide-panel.css';

type Place={mode:'dock'|'float';x:number;y:number;collapsed:boolean};
const RESET=new WeakSet<object>();
const POS_KEY='atlas-guide-pos';
const loadPlace=():Place=>{try{const j=JSON.parse(localStorage.getItem(POS_KEY)??'null');if(j&&(j.mode==='dock'||j.mode==='float'))return {mode:j.mode,x:Number(j.x)||0,y:Number(j.y)||0,collapsed:Boolean(j.collapsed)};}catch{/* default */}return {mode:'dock',x:0,y:0,collapsed:false};};

function Ring({done,total,size=34}:{done:number;total:number;size?:number}){
 const r=size/2-3,c=2*Math.PI*r,f=total?done/total:0;
 return <svg className="g2-ring" width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={`${done} of ${total} steps done`}>
  <circle cx={size/2} cy={size/2} r={r} className="g2-ring-track"/><circle cx={size/2} cy={size/2} r={r} className="g2-ring-fill" strokeDasharray={`${c*f} ${c}`} transform={`rotate(-90 ${size/2} ${size/2})`}/>
  <text x="50%" y="54%" textAnchor="middle" dominantBaseline="middle">{done}</text></svg>;
}

export function GuidePanel2({fit,extra,completion,howTo:howToIn,board,level,onBoard,onClose,onProgress,hosts,onTypeCli,onComplete,runCheck,openCli,onLoadIntoPaste,label='Guide',onScore,resetToken,collapseSignal}:{/** v72: fit modules and cables by hand from a step */fit?:FitHandlers;/** v41: extra content under the step card (Check my setup results while a guide is open) */extra?:import('react').ReactNode;howTo:HowTo;
 /** career scoring (recordLevel shape) on every progress change */onScore?:(s:{assistedSteps:number;totalSteps:number;verified:boolean;mine:number})=>void;
 /** a new build: progress from an earlier run of the same guide is dropped once per token */resetToken?:object;board:Board;level?:LearnerLevel;
 /** bump when blank canvas is clicked to tuck the guide to its slim progress rail without cancelling */collapseSignal?:number;
 /** on-demand check for steps without a board check (planner verify / acceptance probes) */runCheck?:(s:GuideStep)=>GuideCheck|undefined;
 /** open the device's CLI or Desktop (the step's shell) */openCli?:(device:string,shell?:'console'|'host')=>void;
 /** v78: open a device's Paste config box pre-loaded with a config or another device to clone & tweak */onLoadIntoPaste?:(deviceId:string,sourceId?:string,script?:string,targetRef?:import('../board.ts').Device)=>void;
 /** kicker shown above the title ('Build guide', 'How-to', 'Career level') */label?:string;
 onBoard:(b:Board,msg:string)=>void;onClose:()=>void;onProgress?:(c:{mine:number;assisted:number;total:number;done:number;all:number})=>void;
 hosts:HighlightHosts;/** type a CLI step into the device's console (or the host's shell) so the learner sees it */onTypeCli?:(device:string,lines:string[],shell?:'console'|'host')=>void;onComplete?:()=>void;
 /** v41: the win card shown inside the panel once every step checks out (learn/dayOne guideCompletion + GuideCompleteCard) */completion?:React.ReactNode}){
 const hand=useMemo(()=>(board.handLinks??[]).filter(h=>h.guide===howToIn.id),[board.handLinks,howToIn.id]);
 const howTo=useMemo(()=>withByHand(howToIn,hand),[howToIn,hand]);
 const g=useGuide(howTo,board,{onBoard,level,onProgress});
 const handSeen=useRef<string[]>(loadHandSeen(howToIn.id)); /* remembered while the guide is closed: Ctrl+Z may bring the links back in the meantime */
 useEffect(()=>{if(resetToken&&!RESET.has(resetToken)){RESET.add(resetToken);handSeen.current=[];saveHandSeen(howToIn.id,[]);g.reset();}},[resetToken]); // eslint-disable-line react-hooks/exhaustive-deps
 useEffect(()=>{if(!onScore)return;const sc=g.careerScore?.();if(sc)onScore(sc);},[g.progress]); // eslint-disable-line react-hooks/exhaustive-deps
 const [place,setPlaceRaw]=useState<Place>(loadPlace),[menu,setMenu]=useState(false),[result,setResult]=useState<{id:string;ok:boolean;detail:string}|null>(null);
 const [openPhase,setOpenPhase]=useState<string|null>(null),[viewId,setViewId]=useState<string|null>(null),[stepQ,setStepQ]=useState('');
 const [g2Tab,setG2Tab]=useState<'steps'|'commands'>('steps');
 const cmdDevices=useMemo<CommandDeviceEntry[]>(()=>{
  const src=howToIn.targetBoard??board;
  const liveIds=new Set(board.devices.map(d=>d.id));
  return src.devices.filter(d=>d.kind==='router'||d.kind==='switch'||d.kind==='firewall').map(d=>{
   const peer=suggestCloneSource(src.devices,d);
   const peerLive=peer?board.devices.find(x=>x.id===peer.id):undefined;
   const peerReady=Boolean(peerLive&&deviceCommandBook(peerLive).sections.reduce((n,s)=>n+s.lines.length,0)>=2);
   return {id:d.id,name:d.name,role:d.kind,device:d,placed:liveIds.has(d.id),...(peer&&peerReady?{cloneFrom:{id:peer.id,name:peer.name}}:undefined)};
  });
 },[howToIn.targetBoard,board]);
 const [checklistCopy,setChecklistCopy]=useState<{text:string;copied:boolean;id:number}|null>(null);
 const [popOn,setPopOn]=useState<boolean>(()=>loadPopQuizEnabled()),[popIdx,setPopIdx]=useState(0),[popPick,setPopPick]=useState<number|undefined>(undefined),[popShow,setPopShow]=useState(false);
 const panel=useRef<HTMLElement>(null);
 const setPlace=(f:(p:Place)=>Place)=>setPlaceRaw(p=>{const n=f(p);try{localStorage.setItem(POS_KEY,JSON.stringify(n));}catch{/* private mode */}return n;});
 const collapseSeen=useRef(collapseSignal);useEffect(()=>{if(collapseSignal===collapseSeen.current)return;collapseSeen.current=collapseSignal;if(collapseSignal){setPlace(q=>q.collapsed?q:{...q,collapsed:true});setSheet('peek');}},[collapseSignal]);
 /* Check my setup shows its results inside this panel: opening it brings a tucked guide back, or the results would be nowhere */
 const hasExtra=Boolean(extra);useEffect(()=>{if(hasExtra){setPlace(q=>q.collapsed?{...q,collapsed:false}:q);setSheet('open');}},[hasExtra]); // eslint-disable-line react-hooks/exhaustive-deps
 const steps=g.steps,p=g.progress,core=steps.filter(s=>!s.extra),done=p?core.filter(s=>p.done.has(s.id)).length:0,total=core.length; /* optional extras are not counted in the ring */
 const current=g.current,shown:GuideStep|undefined=(viewId?steps.find(s=>s.id===viewId):undefined)??current;
 const phases=useMemo(()=>howTo.phases.filter(ph=>steps.some(s=>s.phase===ph.id&&!s.extra)),[howTo,steps]);
 const extras=steps.filter(s=>s.extra);
 useEffect(()=>{setResult(null);setPopIdx(0);setPopPick(undefined);setPopShow(false);},[shown?.id]);
 const popQuiz=useMemo(()=>shown&&popOn?popQuizForStep(shown,popIdx):undefined,[shown,popOn,popIdx]);
 useEffect(()=>{if(current)setOpenPhase(current.phase);},[current?.phase]);
 useEffect(()=>()=>clearHighlight(),[]);
 const allDone=total>0&&!current;
 /* v72: a guide starts with its links in place. On a cabling step the learner can take them apart and connect them by hand;
    "Do it for me" then really connects them, and the step counts as theirs again. */
 const built=useMemo(()=>fit&&shown&&learnerCables(shown)&&p?.done.has(shown.id)&&p.pre.has(shown.id)?stepCables(board,shown):[],[shown?.id,board.cables,p]); // eslint-disable-line react-hooks/exhaustive-deps
 const cableStep=fit&&p&&!hand.length&&[...p.done].every(x=>p.pre.has(x))&&!(shown&&learnerCables(shown))?steps.find(s=>learnerCables(s)&&p.pre.has(s.id)):undefined;
 /* the board decides: a taken-apart step is open again (also after redo), links that came back by Ctrl+Z or from outside the guide are the guide's own work */
 useEffect(()=>{if(!p)return;const done=new Set(p.done),pre=new Set(p.pre),assisted=new Set(p.assisted);let changed=false;const ok=(id:string)=>{const s=howTo.steps.find(x=>x.id===id);try{return !s?.check||s.check(board).ok;}catch{return false;}};
  const guides=(id:string)=>{if(!assisted.has(id)&&!pre.has(id)){done.add(id);pre.add(id);changed=true;}};
  for(const h of hand){if(!ok(h.step)){if(done.has(h.step)||pre.has(h.step)){done.delete(h.step);pre.delete(h.step);assisted.delete(h.step);changed=true;}}else if(h.given)guides(h.step);}
  for(const id of handSeen.current)if(!hand.some(h=>h.step===id)&&ok(id))guides(id);
  handSeen.current=hand.map(h=>h.step);saveHandSeen(howToIn.id,handSeen.current);if(changed)g.setProgress({...p,done,pre,assisted});},[board.cables,hand,Boolean(p)]); // eslint-disable-line react-hooks/exhaustive-deps
 function connectMyself(s:GuideStep){const cs=stepCables(board,s);if(!cs.length)return;const {board:nb,taken}=takeApart(board,cs);setViewId(s.id);
  onBoard({...nb,handLinks:[...(board.handLinks??[]).filter(h=>!(h.guide===howToIn.id&&h.step===s.id)),{guide:howToIn.id,step:s.id,...taken}]},`Unplugged ${cs.length} link${cs.length===1?'':'s'}. Connect ${cs.length===1?'it':'them'} by hand, or press Do it for me. Ctrl+Z brings ${cs.length===1?'it':'them'} back.`);}
 useEffect(()=>{if(allDone)onComplete?.();},[allDone]); // eslint-disable-line react-hooks/exhaustive-deps
 const hint=shown?g.hintLevel(shown.id):0,hasExpert=howTo.steps.some(s=>s.expertOnly);
 // "Do the rest for me": apply every remaining step, then (once the new board arrives) run the on-demand verify probes
 const [verifyAfter,setVerifyAfter]=useState(0);
 // chunked so a 200-step campus build never freezes the page: a few steps per frame, a live count, one board update at the end
 const [resting,setResting]=useState<{done:number;total:number}|null>(null),restAbort=useRef(false);
 const doRest=()=>{if(!p||resting)return;const todo=howTo.steps.filter(s=>!p.done.has(s.id)&&s.apply&&!s.extra&&!s.realGear);
  if(todo.length<=8){g.doRest();if(runCheck)setVerifyAfter(n=>n+1);return;}
  let b=board,pr=p,k=0;restAbort.current=false;setResting({done:0,total:todo.length});
  const step=()=>{if(restAbort.current){setResting(null);return;}const t0=performance.now();
   while(k<todo.length&&performance.now()-t0<40){const r=assistStep(howTo,pr,b,todo[k].id);b=r.board;pr=r.progress;k++;}
   setResting({done:k,total:todo.length});
   if(k<todo.length){window.setTimeout(step,0);return;}
   const side=tickProgress(howTo,pr,b),extra=[...side.done].filter(id=>!pr.done.has(id));
   g.setProgress({...side,assisted:new Set([...side.assisted,...extra])});onBoard(b,restMessage(steps.filter(x=>!side.done.has(x.id)&&x.realGear).length,todo.length,steps.some(x=>!side.done.has(x.id)&&x.onDemand&&x.requiresCheck)));setResting(null);if(runCheck)setVerifyAfter(n=>n+1);};
  window.setTimeout(step,0);};
 useEffect(()=>{if(!verifyAfter||!runCheck||!p)return;const t=window.setTimeout(()=>{for(const s of steps)if(!p.done.has(s.id)&&!s.check&&!s.apply&&s.do.cli){const r=runCheck(s);if(r?.ok)g.mark(s.id,true);}setVerifyAfter(0);},450);return()=>window.clearTimeout(t);},[verifyAfter,board]); // eslint-disable-line react-hooks/exhaustive-deps
 const checkStep=(s:GuideStep)=>{if(s.check){const r=g.check(s.id);if(r)setResult({id:s.id,...r});return;}const r=runCheck?.(s);if(!r)return;setResult({id:s.id,...r});if(r.ok)g.mark(s.id,true);};
 const liveRef=useRef({board,shown,current,done:p?.done,mark:g.mark,runCheck});
 liveRef.current={board,shown,current,done:p?.done,mark:g.mark,runCheck};
 // Auto-complete `onDemand` / verify steps when the learner actually runs a succeeding ping / probe command in Command Prompt or CLI
 useEffect(()=>onCommand((devId,cmdLine,cmdOut)=>{
  window.setTimeout(()=>{
   const lv=liveRef.current,cands=[...new Set([lv.shown,lv.current].filter((x):x is GuideStep=>Boolean(x)))];
   for(const st of cands){
    if(lv.done?.has(st.id))continue;
    if(!commandMatchesVerifyStep(st,lv.board,devId,cmdLine,cmdOut))continue;
    let r:GuideCheck|undefined;try{r=st.check?st.check(lv.board):lv.runCheck?.(st);}catch{r=undefined;}
    if(r?.ok){lv.mark(st.id,true);setResult({id:st.id,...r});break;}
   }
  },0);
 }),[]);

 // drag the header: tear off into a floating card; on release it snaps to the nearest corner of the workspace
 const onHeadDown=(e:RPointerEvent<HTMLElement>)=>{if(e.button!==0||(e.target as HTMLElement).closest('button,select,input'))return;const el=panel.current,host=el?.offsetParent as HTMLElement|null;if(!el||!host)return;
  const hr=host.getBoundingClientRect(),r0=el.getBoundingClientRect(),ox=e.clientX-r0.left,oy=e.clientY-r0.top,sx=e.clientX,sy=e.clientY;let moved=false,x=r0.left-hr.left,y=r0.top-hr.top;
  /* React owns the floating card's inline left/top: put them back after a drag (wiping them made a plain click on the header jump the card to the workspace's left edge) */
  const keep=el.style.cssText;
  const mv=(ev:PointerEvent)=>{if(!moved&&Math.hypot(ev.clientX-sx,ev.clientY-sy)<5)return;moved=true;x=Math.max(4,Math.min(hr.width-r0.width-4,ev.clientX-hr.left-ox));y=Math.max(4,Math.min(hr.height-60,ev.clientY-hr.top-oy));
   Object.assign(el.style,{left:x+'px',top:y+'px',right:'auto',bottom:'auto'});el.classList.add('g2-dragging');};
  const up=()=>{window.removeEventListener('pointermove',mv);window.removeEventListener('pointerup',up);el.classList.remove('g2-dragging');el.style.cssText=keep;if(!moved)return;
   // near the right edge → dock; else snap to the nearest corner
   if(hr.width-(x+r0.width)<40&&x>hr.width/2){setPlace(q=>({...q,mode:'dock'}));return;}
   const c=cornerFor(host,r0.width,r0.height,x+r0.width/2<hr.width/2?'l':'r',y+Math.min(r0.height,420)/2<hr.height/2?'t':'b');setPlace(q=>({...q,mode:'float',x:c.x,y:c.y}));};
  window.addEventListener('pointermove',mv);window.addEventListener('pointerup',up);};

 const avoid=()=>panel.current?.getBoundingClientRect()??null;
 /** A corner of the workspace clear of the docked tool rail, device tray and configure window (QA P1-9). */
 function cornerFor(host:HTMLElement,w:number,h:number,hx:'l'|'r',vy:'t'|'b'){const hr=host.getBoundingClientRect();let l=12,r=hr.width-12,t=12,bt=hr.height-12;
  for(const el of host.querySelectorAll<HTMLElement>(':scope > .ws-panel.ws-dock, :scope > .ws-rail')){const e=el.getBoundingClientRect();if(!e.width)continue;const rx=e.left-hr.left,ry=e.top-hr.top;
   if(e.height>hr.height*.5){if(rx<hr.width/2)l=Math.max(l,rx+e.width+12);else r=Math.min(r,rx-12);}else if(e.width>hr.width*.5){if(ry>hr.height/2)bt=Math.min(bt,ry-12);else t=Math.max(t,ry+e.height+12);}
   else if(rx<hr.width/2&&ry<hr.height/2)l=Math.max(l,rx+e.width+12);}
  const hh=Math.min(h,bt-t);return {x:hx==='l'?l:Math.max(l,r-w),y:vy==='t'?t:Math.max(t,bt-hh)};}
 const floatIt=()=>{const host=panel.current?.offsetParent as HTMLElement|null;if(!host){setPlace(q=>({...q,mode:'float'}));return;}const w=Math.min(360,host.clientWidth-24),c=cornerFor(host,w,Math.min(560,host.clientHeight-24),'r','t');setPlace(q=>({...q,mode:'float',x:c.x,y:c.y}));};
 /** v38 QA P1-6: a step without its own target points at the device it types into, else a device it names, else the
     guide's topology (the first racked device, else the first device). */
 const defaultTarget=(st:GuideStep):GuideTarget|undefined=>{if(st.do.cli?.device&&board.devices.some(d=>d.id===st.do.cli!.device))return {kind:'device',deviceId:st.do.cli.device};
  const text=`${st.title} ${st.why}`.toLowerCase(),named=[...board.devices].sort((a,b)=>b.name.length-a.name.length).find(d=>d.name.length>2&&new RegExp(`(^|[^a-z0-9-])${d.name.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g,'\\$&')}([^a-z0-9-]|$)`).test(text));
  if(named)return {kind:'device',deviceId:named.id};const d=board.devices.find(x=>x.rack&&x.kind!=='power')??board.devices.find(x=>x.kind!=='power');return d?{kind:'device',deviceId:d.id}:undefined;};
 const showMe=async(s:GuideStep)=>{
  const t=g.target(s)??defaultTarget(s);
  if(!t){setResult({id:s.id,ok:false,detail:'This step has nothing on screen to point at — follow the instructions below.'});return;}
  /* Make "Show me" genuinely actionable: open the right device tab + desktop app and reveal the first hint if hidden */
  const devId='deviceId' in t?t.deviceId:undefined;
  const dev=devId?board.devices.find(d=>d.id===devId):undefined;
  const txt=`${s.title} ${(s.do.ui??[]).join(' ')} ${s.why}`.toLowerCase();
  if(dev&&(t.kind==='device'||(t.kind==='tab'&&t.tab==='desktop'))){
   if(isHost(dev)&&dev.kind!=='ap'){
    if(dev.kind==='server'&&/dhcp|dns|http|ftp|tftp|aaa|mail|syslog|ntp|server service/.test(txt)&&!s.do.cli)hosts.openTab(dev.id,'config');
    else if(s.do.cli||/ping|command prompt|terminal|ipconfig|tracert|nslookup|curl|shell/.test(txt)){openDesktopApp(dev.id,'cmd');hosts.openTab(dev.id,'desktop');}
    else if(/wi-?fi|ssid|passphrase|wireless/.test(txt)){openDesktopApp(dev.id,'wifi');hosts.openTab(dev.id,'desktop');}
    else if(/ip address|subnet|gateway|dhcp|dns|ip config/.test(txt)){openDesktopApp(dev.id,'ip');hosts.openTab(dev.id,'desktop');}
    else if(/browser|http|web page/.test(txt)){openDesktopApp(dev.id,'web');hosts.openTab(dev.id,'desktop');}
    else if(t.kind==='device')hosts.openTab(dev.id,'desktop');
   }else if(t.kind==='device'){
    if(s.do.cli)hosts.openTab(dev.id,'cli');
    else if(/wi-?fi|ssid|wps|config|vlan|dhcp|nat|acl|password|route|settings|web ui/.test(txt))hosts.openTab(dev.id,'config');
    else if(/psu|fan|optic|power|cable|port|led/.test(txt))hosts.openTab(dev.id,'physical');
   }
  }
  if((p?.hint[s.id]??0)===0&&s.hints?.length)g.moreHint(s.id);
  const ok=await showTarget(t,{...hosts,avoid},s.title);
  setResult({id:s.id,ok:true,detail:ok?`Opened & highlighted ${dev?dev.name:'the target'} — follow the highlighted instructions below.`:t.kind==='dc'||t.kind==='zone'?'Opened the data-center view for this step — the instructions below say where to look.':'Brought the right view up — follow the instructions below.'});
  // a floating card that covers the target moves to the opposite corner
  if(ok&&place.mode==='float'){const ring=document.querySelector('.hl-ring')?.getBoundingClientRect(),me=panel.current?.getBoundingClientRect();
   if(ring&&me&&ring.right>me.left&&ring.left<me.right&&ring.bottom>me.top&&ring.top<me.bottom){const host=(panel.current?.offsetParent as HTMLElement|null)?.getBoundingClientRect();if(host)setPlace(q=>({...q,x:q.x>host.width/2-me.width/2?12:host.width-me.width-12}));}}};

 // Walk-me-through (Dec 21 Form request): reveal the answer + highlight the target, then step through the guide.
 // Revealing never applies anything, so walked steps keep full learner credit — the learner still does the work.
 const word=useMemo(()=>walkOrder(steps),[steps]);
 const [walkId,setWalkId]=useState<string|null>(null);
 const wi=walkId?word.indexOf(walkId):-1;
 const startWalk=(s:GuideStep)=>{const id=walkStart(word,p?.done??new Set<string>(),s.id)??s.id,st=steps.find(x=>x.id===id)??s;g.reveal(st.id);setViewId(st.id);setWalkId(st.id);void showMe(st);};
 const stepWalk=(dir:1|-1)=>{if(!walkId||wi<0)return;const n=walkNext(word,walkId,dir);if(!n)return;const st=steps.find(x=>x.id===n);if(!st)return;g.reveal(st.id);setViewId(st.id);setWalkId(st.id);void showMe(st);};
 // the walked step checks out: carry the walk to the next unfinished step (or end it when nothing is left)
 useEffect(()=>{if(!walkId||wi<0||!p||!p.done.has(walkId))return;const n=word.slice(wi+1).find(id=>!p.done.has(id));if(!n){setWalkId(null);return;}
  const st=steps.find(x=>x.id===n);if(!st){setWalkId(null);return;}g.reveal(st.id);setViewId(st.id);setWalkId(st.id);void showMe(st);},[p]); // eslint-disable-line react-hooks/exhaustive-deps
 // a new step list (Simple/Expert switch, another guide) ends any walk pointing at the old one
 useEffect(()=>{setWalkId(null);},[word]);

 // phone (≤ 860 px): a bottom sheet that opens peeking (current step title + actions); tap the handle for the full card
 const [sheet,setSheet]=useState<'peek'|'open'>('peek');
 const cls=`guide2 ${place.mode==='float'?'g2-float':'g2-dock'}${place.collapsed?' g2-collapsed':''} sheet-${sheet}`;
 const style=place.mode==='float'?{left:place.x,top:place.y}:undefined;
 if(place.collapsed)return <aside ref={panel} className={cls} style={style} aria-label={`${howTo.title} guide`}>
  <button type="button" className="g2-rail" onClick={()=>setPlace(q=>({...q,collapsed:false}))} aria-label={`Expand guide: ${current?.title??'all steps done'}`} title="Expand the guide">
   <Ring done={done} total={total} size={30}/><span className="g2-rail-title">{current?.title??'All done'}</span></button></aside>;

 return <aside ref={panel} className={cls} style={style} aria-label={`${howTo.title} guide`}>
  <button type="button" className="g2-sheet-handle" aria-label={sheet==='peek'?'Expand the guide':'Shrink the guide'} aria-expanded={sheet==='open'} onClick={()=>setSheet(x=>x==='peek'?'open':'peek')}><i/></button>
  <header className="g2-head" onPointerDown={onHeadDown} onDoubleClick={()=>{if(place.mode==='dock')floatIt();else setPlace(q=>({...q,mode:'dock'}));}} title="Drag to move · double-click to dock / float">
   <Ring done={done} total={total}/>
   <div className="g2-title"><span className="g2-kicker">{label}</span><strong>{howTo.title}</strong><small>{done} of {total} done{g.credit?` · ${g.credit.mine} by you`:''}</small></div>
   {hasExpert&&<div className="g2-mode" role="radiogroup" aria-label="Guide detail">{(['simple','expert'] as const).map(m=><button key={m} type="button" role="radio" aria-checked={g.mode===m} onClick={()=>{setWalkId(null);g.setMode(m);}}>{m==='simple'?'Simple':'Expert'}</button>)}</div>}
   <button type="button" className="g2-icon" aria-label="Collapse guide" title="Collapse to a slim rail" onClick={()=>setPlace(q=>({...q,collapsed:true}))}>▸</button>
   <button type="button" className="g2-icon" aria-haspopup="menu" aria-expanded={menu} aria-label="Guide options" onClick={()=>setMenu(m=>!m)}>⋯</button>
   {menu&&<div className="g2-menu" role="menu" onMouseLeave={()=>setMenu(false)}>
    <button role="menuitem" type="button" onClick={()=>{setMenu(false);if(place.mode==='dock')floatIt();else setPlace(q=>({...q,mode:'dock'}));}}>{place.mode==='dock'?'Float the guide':'Dock on the right'}</button>
    <button role="menuitem" type="button" onClick={()=>{setMenu(false);doRest();}}>Do the rest for me</button>
    <button role="menuitem" type="button" onClick={()=>{setMenu(false);const text=[howTo.title,'',...steps.map(s=>`${p?.done.has(s.id)?'[x]':'[ ]'} ${s.title}`)].join('\n');void copyText(text).then(copied=>setChecklistCopy(previous=>({text,copied,id:(previous?.id??0)+1})));}}>Copy checklist</button>
    <button role="menuitem" type="button" onClick={()=>{setMenu(false);setWalkId(null);if(howTo.keepUnsaved&&howTo.start){const fresh=howTo.start();clearGuideSession(howTo.id);onBoard(fresh,`Restarted: ${howTo.title}`);g.setProgress(initProgress(howTo,fresh));}else g.reset();}}>Start over</button>
    <button role="menuitem" type="button" onClick={()=>{setMenu(false);onClose();}}>Close guide</button>
   </div>}
  </header>
  {checklistCopy&&<div className="g2-checklist-copy">{checklistCopy.copied?<span role="status">Checklist copied to clipboard.</span>:<CopySelection key={checklistCopy.id} text={checklistCopy.text} label="Checklist to copy"/>}<button type="button" onClick={()=>setChecklistCopy(null)}>Dismiss</button></div>}
  {cmdDevices.length>0&&<div className="g2-subtabs" role="tablist" aria-label="Guide view">
   <button type="button" role="tab" aria-selected={g2Tab==='steps'} onClick={()=>setG2Tab('steps')}>Steps</button>
   <button type="button" role="tab" aria-selected={g2Tab==='commands'} onClick={()=>setG2Tab('commands')}>Commands ({cmdDevices.length})</button>
  </div>}
  <div className="g2-body">
   {g2Tab==='commands'&&cmdDevices.length>0?<DeviceCommandsView devices={cmdDevices} focusDeviceId={shown?.do.cli?.device} onOpenCli={openCli?id=>openCli(id,'console'):undefined} onLoadIntoPaste={onLoadIntoPaste} onRunLines={onTypeCli?(id,ls)=>onTypeCli(id,ls,'console'):undefined}/>:<>
   <nav className="g2-phases" aria-label="Steps">
    {core.length>=6&&<div style={{marginBottom:6}}><SearchBar value={stepQ} onChange={setStepQ} ariaLabel="Filter guide steps" placeholder="Filter steps or devices…" compact/></div>}
    {phases.map(ph=>{const psAll=steps.filter(s=>s.phase===ph.id&&!s.extra),ps=stepQ.trim()?psAll.filter(s=>matchSearch(stepQ,s.title,`${s.why} ${s.do.cli?.device??''} ${(s.do.cli?.lines??[]).join(' ')}`)>=0):psAll,d=psAll.filter(s=>p?.done.has(s.id)).length,open=Boolean(stepQ.trim())||openPhase===ph.id;
     if(stepQ.trim()&&!ps.length)return null;
     return <section key={ph.id} className={`g2-phase${d===psAll.length?' done':''}`}><button type="button" className="g2-phase-head" aria-expanded={open} onClick={()=>setOpenPhase(openPhase===ph.id?null:ph.id)}><span className="g2-check" aria-hidden="true">{d===psAll.length?'✓':''}</span>{ph.title}<small>{d}/{psAll.length}</small></button>
      {open&&<ol>{ps.map(s=><li key={s.id}><button type="button" className={`g2-step${p?.done.has(s.id)?' done':''}${s.id===shown?.id?' on':''}`} aria-current={s.id===current?.id?'step':undefined} onClick={()=>{setWalkId(null);setViewId(s.id===current?.id?null:s.id);}}>
       <span className="g2-check" aria-hidden="true">{p?.done.has(s.id)?'✓':''}</span>{s.title}{s.realGear&&<em className="g2-real">On real gear</em>}</button></li>)}</ol>}</section>;})}
    {extras.length>0&&!stepQ.trim()&&<details className="g2-extras"><summary>Pro install extras (optional) · {extras.length}</summary><ol>{extras.map(s=><li key={s.id}><button type="button" className={`g2-step${p?.done.has(s.id)?' done':''}`} onClick={()=>{setWalkId(null);setViewId(s.id);}}><span className="g2-check" aria-hidden="true">{p?.done.has(s.id)?'✓':''}</span>{s.title}</button></li>)}</ol></details>}
   </nav>
   {allDone&&completion}
   {cableStep&&!allDone&&<p className="fine g2-byhand">The cabling was done for you. <button type="button" onClick={()=>{setWalkId(null);setViewId(cableStep.id);}}>Connect it by hand</button></p>}
   {shown?<article className="g2-card" aria-label={`Step: ${shown.title}`}>
    <h3>{shown.title}{shown.realGear&&<em className="g2-real">On real gear</em>}<ProTip compact ctx={{where:'guide-step',topic:`${shown.title} ${shown.phase??''}`}}/></h3>
    {shown.why&&<p className="g2-why">{shown.why}</p>}
    <WhyChips level={level} items={(()=>{try{return stepWhy(shown as never,level,2,board);}catch{return [];}})()}/>
    {hint>=1&&shown.hints&&<p className="g2-hint"><b>Hint:</b> {shown.hints[0]}{hint>=2?` — ${shown.hints[1]}`:''}</p>}
    {(hint>=3||!shown.hints||g.mode==='expert')&&<div className="g2-do">
     {shown.do.cli&&<div className="g2-cli"><div className="g2-cli-head"><span>{shown.do.cli.shell==='host'?'Command prompt':'CLI'} · {board.devices.find(d=>d.id===shown.do.cli!.device)?.name??shown.do.cli.device}</span>
      <CopyButton key={shown.id} text={shown.do.cli.lines.join('\n')} label="Commands to copy"/>
      {(onTypeCli||shown.apply)&&!p?.done.has(shown.id)&&!(runCheck&&!shown.check&&!shown.apply)&&<button type="button" onClick={()=>{const c=shown.do.cli!;if(shown.apply){openCli?.(c.device,c.shell==='host'?'host':'console');g.doIt(shown.id);}else onTypeCli?.(c.device,c.lines,c.shell==='host'?'host':'console');}}>Type it in the {shown.do.cli.shell==='host'?'shell':'CLI'}</button>}
      {openCli&&<button type="button" onClick={()=>openCli(shown.do.cli!.device,shown.do.cli!.shell==='host'?'host':'console')}>Open {shown.do.cli.shell==='host'?'Desktop':'CLI'}</button>}</div><pre>{shown.do.cli.lines.join('\n')}</pre></div>}
     {shown.do.ui&&shown.do.ui.length>0&&<ol className="g2-ui">{shown.do.ui.map((u,i)=><li key={i}>{u}</li>)}</ol>}
     {shown.do.physical&&shown.do.physical.length>0&&<ul className="g2-phys">{shown.do.physical.map((u,i)=><li key={i}>{u}</li>)}</ul>}
    </div>}
    {shown.expect&&<p className="g2-expect">Expect: {shown.expect}</p>}
    {fit&&!p?.done.has(shown.id)&&<FitPlan key={shown.id} board={board} step={shown} done={false} always={hand.some(h=>h.step===shown.id)} {...fit}/>}
    {built.length>0&&<section className="fit-plan" aria-label="Connect it yourself"><h4>Already connected for you</h4><p>{built.length} link{built.length===1?' is':'s are'} in place. For practice, unplug {built.length===1?'it':'them'} and fit {built.length===1?'it':'each one'} yourself.</p><div><button type="button" onClick={()=>connectMyself(shown)}>Connect {built.length===1?'it':'them'} myself</button></div></section>}
    <div className="g2-actions">
     <button type="button" className="guide2-showme" onClick={()=>void showMe(shown)}>Show me</button>
     {(()=>{const cid=shown.do.cli?.device;const entry=cid?cmdDevices.find(x=>x.id===cid):undefined;return onLoadIntoPaste&&entry?.cloneFrom?<button type="button" title={`Load ${entry.cloneFrom.name}'s running config into ${entry.name}'s Paste config box and tweak what changes`} onClick={()=>onLoadIntoPaste(entry.id,entry.cloneFrom!.id,undefined,entry.device)}>Load &amp; tweak from {entry.cloneFrom.name}</button>:null;})()}
     {walkId===shown.id?<button type="button" onClick={()=>setWalkId(null)}>Exit walk-through</button>:<button type="button" onClick={()=>startWalk(shown)}>Walk me through</button>}
     {shown.apply&&!p?.done.has(shown.id)&&<button type="button" onClick={()=>g.doIt(shown.id)}>Do it for me</button>}
     {shown.check||(runCheck&&shown.do.cli&&!shown.apply)?<button type="button" className="primary" onClick={()=>checkStep(shown)}>{shown.check?'Check':'Run the check'}</button>
      :<button type="button" className="primary" onClick={()=>g.mark(shown.id,!p?.done.has(shown.id))}>{p?.done.has(shown.id)?'Mark not done':shown.plugIn?"Done — it's plugged in":'Mark done'}</button>}
     {shown.hints&&hint<3&&<button type="button" onClick={()=>g.moreHint(shown.id)}>{hint===0?'Hint':hint===1?'More hint':'Show the answer'}</button>}
     {!shown.requiresCheck&&(shown.check||runCheck&&shown.do.cli&&!shown.apply)&&!p?.done.has(shown.id)&&<button type="button" className="g2-manual" title="Tick it yourself — e.g. you did it a different way" onClick={()=>g.mark(shown.id,true)}>Mark done</button>}
     {g.mode==='expert'&&!shown.requiresCheck&&!p?.done.has(shown.id)&&<button type="button" onClick={()=>g.mark(shown.id,true)}>Skip</button>}
    </div>
    {result&&result.id===shown.id&&<p className={`g2-result ${result.ok?'ok':'bad'}`} role="status">{result.ok?'✓ ':'✕ '}{result.detail}</p>}
    {result&&result.id===shown.id&&!result.ok&&(hasDiagnosis(board,shown,result.detail,level)
     ?<WhyItFailed board={board} step={shown} detail={result.detail} level={level} onRecheck={()=>checkStep(shown)} onBoard={onBoard} onShow={t=>{void showTarget(t,{...hosts,avoid:()=>panel.current?.getBoundingClientRect()??null});}} onType={onTypeCli?(d,l)=>onTypeCli(d,l):undefined}/>
     /* v41 QA: a step the network engine can't diagnose (labeling, firmware, paperwork) still says why it failed and what to do */
     :<section className="gf-why g2-why-fallback" aria-label="Why it failed"><h4>Why it failed</h4><p className="gf-title">{result.detail}</p>
      {shown.why&&<p>{shown.why}</p>}
      <p className="fine">Do what the step describes{shown.apply?', or press Do it for me':''}, then Check again.</p>
      <div className="gf-actions"><button type="button" onClick={()=>void showMe(shown)}>Show me</button>{shown.apply&&!p?.done.has(shown.id)&&<button type="button" onClick={()=>g.doIt(shown.id)}>Do it for me</button>}<button type="button" onClick={()=>checkStep(shown)}>Re-check</button></div></section>)}
    {shown&&<details className="g2-popquiz" open={popOn} onToggle={e=>{const isOpen=(e.currentTarget as HTMLDetailsElement).open;setPopOn(isOpen);savePopQuizEnabled(isOpen);}}>
     <summary><strong>Pop quiz</strong> <small>{popOn?'Test yourself on this step':'Off — click to test yourself'}</small></summary>
     {popQuiz&&<div className="g2-popquiz-body">
      <p className="g2-popquiz-q">{popQuiz.q}</p>
      <div className="g2-popquiz-choices">{popQuiz.choices.map((c,i)=>{const done=popPick!==undefined||popShow;const cls=!done?'':i===popQuiz.answer?' ok':i===popPick?' bad':'';
       return <button key={c} type="button" className={`acad-choice${cls}`} disabled={done} onClick={()=>setPopPick(i)}>{String.fromCharCode(65+i)}. {c}</button>;})}</div>
      {(popPick!==undefined||popShow)&&<div className={`g2-popquiz-ans ${popPick===popQuiz.answer||popShow?'ok':'bad'}`} role="status">
       <p><strong>{popShow?'Answer:':popPick===popQuiz.answer?'✓ Correct!':'✕ Answer:'}</strong> {popQuiz.choices[popQuiz.answer]}</p>
       <p>{popQuiz.explain}</p>
       {popQuiz.verifyCmd&&<p><code>{popQuiz.verifyCmd}</code></p>}
      </div>}
      <div className="g2-popquiz-acts">
       {popPick===undefined&&!popShow&&<button type="button" onClick={()=>setPopShow(true)}>Reveal answer</button>}
       <button type="button" onClick={()=>{setPopIdx(n=>n+1);setPopPick(undefined);setPopShow(false);}}>Next question ↻</button>
      </div>
     </div>}
    </details>}
   </article>:<article className="g2-card g2-done"><h3>All steps done</h3><p>Everything in this guide checks out.</p></article>}
   {extra}</>}
  </div>
  {walkId&&wi>=0
   ?<footer className="g2-foot g2-walk"><span>Walking through · {wi+1} of {word.length}</span><button type="button" disabled={wi<=0} onClick={()=>stepWalk(-1)}>← Back</button><button type="button" disabled={wi>=word.length-1} onClick={()=>stepWalk(1)}>Next step →</button><button type="button" onClick={()=>setWalkId(null)}>Exit</button></footer>
   :<>{current&&viewId&&viewId!==current.id&&<footer className="g2-foot"><button type="button" onClick={()=>setViewId(null)}>Back to the current step: {current.title} ▸</button></footer>}
  {current&&!viewId&&(()=>{const i=steps.findIndex(s=>s.id===current.id),nx=steps.slice(i+1).find(s=>!p?.done.has(s.id)&&!s.extra);return <footer className="g2-foot">{nx?<span>Next: {nx.title}</span>:<span>Last step</span>}{resting?<span className="g2-resting" role="status">Building… {resting.done}/{resting.total} <button type="button" onClick={()=>{restAbort.current=true;}}>Stop</button></span>:<button type="button" className="g2-rest" onClick={doRest} title="Do every remaining step for me (counts as assisted)">Do the rest for me</button>}</footer>;})()}</>}
 </aside>;
}
