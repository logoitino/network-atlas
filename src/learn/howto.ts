/* v38 guide model: one step shape for every guide surface — planner build guides, how-to scenarios, the DC build, guided
   exercises, procedures/walkthroughs, DC bring-up and activities — so the guide panel, "Show me" highlights, "Do it for
   me", live checks and hint levels behave the same everywhere (spec: /tmp/atlas/specs38/GUIDE-UX.md).
   Pure module: types, adapters and progress functions. The React hook is src/ui/useGuide.ts. */
import type {Board} from '../board.ts';
import type {BuildStep} from '../planner/guide.ts';
import type {Exercise} from '../exercises/types.ts';
import type {Procedure} from './procedures.ts';
import type {Activity} from './activity.ts';
import type {Bringup,BringupCheck} from '../dc/bringup.ts';
import type {GlossEntry} from './glossary.ts';
import {createNetRuntime} from '../net/engine.ts';
import {whyForStep} from './why.ts';
import type {LearnerLevel} from './levels.ts';

// ------------------------------------------------------------------------------------------------ types
/** What "Show me" highlights. Superset of the walkthrough's WalkTarget and procedures' StepTarget. */
export type GuideTarget=
 |{kind:'device';deviceId:string}
 |{kind:'port'|'optic';deviceId:string;slot:string}
 |{kind:'psu'|'fan';deviceId:string;slot:string}
 |{kind:'rack-u';rack:string;u?:number;deviceId?:string}
 |{kind:'zone';siteId:string;zoneId:string}
 |{kind:'cable';cableId:string}
 |{kind:'menu';path:string[]}
 |{kind:'tab';deviceId?:string;tab:'physical'|'config'|'cli'|'desktop'|'facility'}
 |{kind:'dc';siteId:string;view:'floor'|'hall3d'|'bringup'|'monitor'|'design'|'facility';focus?:string};
export type GuideCheck={ok:boolean;detail:string};
export type GuideStep={/** gateway protocol of the vendor variant (Why chips say VRRP / VARP instead of HSRP) */fhrp?:'HSRP'|'VRRP'|'VARP';id:string;phase:string;title:string;why:string;
 /** What to do, in the device's own language. */
 do:{cli?:{device:string;lines:string[];shell?:'console'|'host'};ui?:string[];physical?:string[]};
 target?:GuideTarget|((b:Board)=>GuideTarget|undefined);
 /** Ticks from board state; absent → manual "Mark done" (documentation / real-gear steps). */
 check?:(b:Board)=>GuideCheck;
 /** "Do it for me". */
 apply?:(b:Board)=>Board;
 /** Hint ladder: [nudge, hint]; the answer is `do`. */
 hints?:[string,string];
 /** Not simulated in this lab (features.ts not-simulated): manual tick, never counted as lab-verified. */
 realGear?:boolean;
 /** Optional pro-install extra (collapsed group). */extra?:boolean;
 /** Plug-and-play gear: the only action is to confirm it is plugged in. */plugIn?:boolean;
 /** Run the check only when asked (Check, "Do it for me", "Do the rest") — verify pings are too costly for every board change. */onDemand?:boolean;
 /** No manual pass or Skip: completing this step requires its board check. */requiresCheck?:boolean;
 /** v40: Why topics this step teaches (shown as Why? chips before topics found in its text). */topics?:import('./why.ts').WhyTopic[];
 /** Expected outcome shown under the step ("Replies from 8.8.8.8"). */expect?:string;
 /** Shown only in expert mode. */expertOnly?:boolean;
 glosses?:GlossEntry[];
 /** Where the step came from (adapter), for analytics and the panel's icon. */source?:'build'|'howto'|'dc'|'exercise'|'procedure'|'bringup'|'activity'};
export type GuideMode='simple'|'expert';
export type HowTo={id:string;title:string;scenario:string;level:'beginner'|'intermediate'|'expert';mode:GuideMode;summary:string;
 phases:{id:string;title:string}[];steps:GuideStep[];
 /** Fresh starting board (undoable replace). */start?:()=>Board;
 /** Finished configured board for the full per-device Commands tab (v78). */targetBoard?:Board;
 /** Preserve intentional unsaved running-config changes on start() (e.g. Day One Lesson 10 teaching write memory). */keepUnsaved?:boolean};

// ------------------------------------------------------------------------------------------------ adapters
/** Human titles for every phase id any guide uses (planner BuildPhase, DC guide, how-to extras, exercises' tracks pass through). */
export const PHASE_TITLES:Record<string,string>={survey:'Site survey',receiving:'Receiving & inventory',rack:'Rack & mount',power:'Power',cable:'Cabling',label:'Labeling',inspect:'Fiber inspection',certify:'Cable certification',console:'Connect & manage',firmware:'Firmware',base:'Base settings',l2:'Layer 2 (switching)',l3:'Layer 3 (routing)',services:'Services',endpoints:'Endpoints',verify:'Verify',save:'Save the configuration',burnin:'Burn-in',failover:'Failover tests',acceptance:'Acceptance tests',handover:'Handover',
 size:'Requirements & site',spaces:'Building spaces',structure:'Structure',cooling:'Cooling',fire:'Fire & life safety',security:'Physical security',network:'Network & cabling',install:'Install sequence',bringup:'Bring-up',cx:'Commissioning L1–L5','real-gear':'On real gear (not simulated)'};
/** A phase title; unknown ids are de-slugged ("bringup-3" → "Bring-up 3", "my_phase" → "My phase"), never shown raw. */
export function phaseTitle(id:string):string{
 if(PHASE_TITLES[id])return PHASE_TITLES[id];const m=/^bringup-(\d+)$/.exec(id);if(m)return `Bring-up stage ${m[1]}`;
 const t=id.replace(/[-_]+/g,' ').trim();return t?t[0].toUpperCase()+t.slice(1):id;
}
const phasesOf=(steps:GuideStep[])=>{const seen:string[]=[];for(const s of steps)if(!seen.includes(s.phase))seen.push(s.phase);return seen.map(id=>({id,title:phaseTitle(id)}));};

/** Planner build guide (planner/guide.ts BuildStep) → guide steps. Targets: the step's device (or the first cable's end). */
export function fromBuildSteps(steps:BuildStep[],prefix='b'):GuideStep[]{
 return steps.map((s,i)=>({id:`${prefix}${i}`,phase:s.phase,title:s.title,why:s.why,source:'build' as const,
  do:{...(s.cli?.length&&s.device?{cli:{device:s.device,lines:s.cli,...(s.shell?{shell:s.shell}:{})}}:{}),...(s.ui?.length?{ui:s.ui}:{})},
  ...(s.device?{target:{kind:'device' as const,deviceId:s.device}}:{}),
  ...(s.check?{check:s.check}:{}),...(s.apply?{apply:s.apply}:{}),...(s.verify?{expect:s.verify}:{}),
  ...(s.extra?{extra:true}:{}),...(s.plugIn?{plugIn:true}:{}),...(s.realGear?{realGear:true}:{})}));
}
/** Guided exercise → guide steps (task check with a fresh runtime; focus → target; UI solver → "Do it for me"). */
export function fromExercise(e:Exercise,uiSolvers:Record<string,(b:Board)=>Board>={}):HowTo{
 const steps:GuideStep[]=e.tasks.map(t=>{const st=t.solution?.[0];
  return {id:`${e.id}/${t.id}`,phase:e.track,title:t.title,why:t.why??'',source:'exercise' as const,
   do:{...(st&&st.mode!=='ui'?{cli:{device:st.device,lines:st.lines,shell:st.mode==='host'?'host' as const:'console' as const}}:{}),...(t.solution?.some(x=>x.mode==='ui')?{ui:t.solution.filter(x=>x.mode==='ui').flatMap(x=>x.lines)}:{})},
   ...(t.focus?{target:t.focus.port?{kind:'port' as const,deviceId:t.focus.device,slot:t.focus.port}:{kind:'device' as const,deviceId:t.focus.device}}:{}),
   check:(b:Board)=>{const r=t.check({board:b,rt:createNetRuntime()});return {ok:r.ok,detail:r.detail??(r.ok?'Done':'Not done yet')};},
   ...(uiSolvers[t.id]?{apply:uiSolvers[t.id]}:{}),...(t.hint?{hints:[`Look at ${t.focus?.device??'the highlighted device'}${t.focus?.port?` ${t.focus.port}`:''}.`,t.hint] as [string,string]}:{})};});
 return {id:`ex-${e.id}`,title:e.title,scenario:'exercise',level:e.level==='Starter'?'beginner':e.level==='Core'?'intermediate':'expert',mode:'simple',summary:e.summary,phases:[{id:e.track,title:e.track}],steps,start:e.setup};
}
/** Procedure → guide steps; targets come from the procedures' STEP_TARGETS resolver, checks from checkStep. */
export function fromProcedure(p:Procedure,resolve:(b:Board,id:string,i:number)=>{kind:string;deviceId?:string;slot?:string;rack?:string;u?:number;menu?:string;cableId?:string}|null,checkStep:(id:string,i:number,c:{board:Board})=>GuideCheck|null):HowTo{
 const steps:GuideStep[]=p.steps.map((s,i)=>({id:`${p.id}/${i}`,phase:p.category,title:s.text,why:s.detail??'',source:'procedure' as const,do:{physical:[s.text]},
  target:(b:Board)=>{const t=resolve(b,p.id,i);if(!t)return undefined;
   switch(t.kind){case 'port':case 'optic':return t.deviceId&&t.slot?{kind:t.kind,deviceId:t.deviceId,slot:t.slot}:t.deviceId?{kind:'device',deviceId:t.deviceId}:undefined;
    case 'psu':case 'fan':return t.deviceId?{kind:t.kind,deviceId:t.deviceId,slot:String(t.slot??'1')}:undefined;
    case 'rack-u':return t.rack?{kind:'rack-u',rack:t.rack,...(t.u!==undefined?{u:t.u}:{}),...(t.deviceId?{deviceId:t.deviceId}:{})}:undefined;
    case 'cable':return t.cableId?{kind:'cable',cableId:t.cableId}:undefined;
    case 'menu':return {kind:'menu',path:String(t.menu??'').split(/\s*[›>]\s*/)};
    case 'tab':{const m=String(t.menu??'').toLowerCase();return {kind:'tab',...(t.deviceId?{deviceId:t.deviceId}:{}),tab:/cli/.test(m)?'cli':/config/.test(m)?'config':/desktop/.test(m)?'desktop':'physical'};}}
   return undefined;},
  ...(s.check?{check:(b:Board)=>checkStep(p.id,i,{board:b})??{ok:false,detail:'Not observable'}}:{})}));
 return {id:`proc-${p.id}`,title:p.title,scenario:'procedure',level:'intermediate',mode:'simple',summary:p.summary,phases:[{id:p.category,title:p.category}],steps};
}
/** DC bring-up stages → guide steps (one per check; fixes become "Do it for me"). */
export function fromBringup(bu:Bringup,siteId:string,applyFix?:(b:Board,siteId:string,fixId:string)=>{board:Board},recompute?:(b:Board,siteId:string)=>Bringup):GuideStep[]{
 const find=(b:Board,id:string):BringupCheck|undefined=>recompute?recompute(b,siteId).stages.flatMap(s=>s.checks).find(c=>c.id===id):undefined;
 return bu.stages.flatMap(st=>st.checks.map(c=>({id:`bu-${c.id}`,phase:`bringup-${st.n}`,title:c.label,why:c.why,source:'bringup' as const,do:{ui:[`Data Center → Bring-up → ${st.title}`]},
  target:{kind:'dc' as const,siteId,view:'bringup' as const,focus:c.id},
  check:(b:Board)=>{const x=find(b,c.id);return x?{ok:x.ok,detail:x.detail??(x.ok?'OK':x.why)}:{ok:c.ok,detail:c.detail??c.why};},
  ...(c.fix&&applyFix?{apply:(b:Board)=>applyFix(b,siteId,c.fix!.id).board}:{}),...(c.optional?{extra:true}:{})})));
}
/** Activity → check-only guide steps (assessment items). */
export function fromActivity(a:Activity,evalCheck:(b:Board,c:Activity['items'][number]['check'])=>GuideCheck):HowTo{
 const steps:GuideStep[]=a.items.map(it=>({id:`act-${it.id}`,phase:it.group.split('/')[0]||'Checks',title:it.label,why:it.feedback??'',source:'activity' as const,do:{},check:(b:Board)=>evalCheck(b,it.check)}));
 return {id:a.id,title:a.title,scenario:'activity',level:'intermediate',mode:'simple',summary:a.pages[0]?.text??'',phases:phasesOf(steps),steps,start:()=>structuredClone(a.initial)};
}

// ------------------------------------------------------------------------------------------------ progress (pure)
export type GuideProgress={done:Set<string>;pre:Set<string>;assisted:Set<string>;hint:Record<string,0|1|2|3>;fails:Record<string,number>;/** Board the guide started on (device-id signature): a replaced board before any work re-baselines `pre`. */sig?:string};
/** Identity of a build: its device ids (a new build replaces them; learner work adds config, cables, placement). */
export const boardSig=(b:Board)=>b.devices.map(d=>d.id).sort().join(',');
/** A different build, not learner edits: most of the devices the guide started with are gone (adding devices keeps them). */
const replaced=(sig:string,b:Board)=>{const old=sig?sig.split(','):[];if(!old.length)return false;const now=new Set(b.devices.map(d=>d.id));return old.filter(x=>now.has(x)).length<old.length/2;};
const safe=(s:GuideStep,b:Board):GuideCheck|undefined=>{if(!s.check)return;try{return s.check(b);}catch(e){return {ok:false,detail:(e as Error).message};}};
/** Start a guide on a board: steps the board already satisfies are done but **not credited** to the learner (pre). */
export function initProgress(h:Pick<HowTo,'steps'>,b:Board):GuideProgress{
 const pre=new Set(h.steps.filter(s=>!s.realGear&&!s.onDemand&&safe(s,b)?.ok).map(s=>s.id));
 return {done:new Set(pre),pre,assisted:new Set(),hint:{},fails:{},sig:boardSig(b)};
}
/** Re-check every step against the board (steps the learner did anywhere — CLI, Desktop, drag — tick themselves). */
export function tickProgress(h:Pick<HowTo,'steps'>,p:GuideProgress,b:Board):GuideProgress{
 // the guide opened before its build replaced the board (or on a different build): nothing done yet → re-baseline
 if(p.sig!==undefined&&p.sig!==boardSig(b)&&!p.assisted.size&&[...p.done].every(id=>p.pre.has(id))&&replaced(p.sig,b))return initProgress(h,b);
 const done=new Set(p.done);let changed=false;for(const s of h.steps){if(done.has(s.id)||s.realGear||s.onDemand)continue;if(safe(s,b)?.ok){done.add(s.id);changed=true;}}
 return changed?{...p,done}:p;
}
/** "Do it for me" on one step: applies it, marks it done and assisted. */
export function assistStep(h:Pick<HowTo,'steps'>,p:GuideProgress,b:Board,id:string):{board:Board;progress:GuideProgress}{
 const s=h.steps.find(x=>x.id===id);if(!s?.apply)return {board:b,progress:p};const nb=s.apply(b);
 if(s.requiresCheck&&!safe(s,nb)?.ok)return {board:nb,progress:p};
 // everything the app's change satisfied is the app's work too (a step's apply often completes later steps as a side effect)
 const side=h.steps.filter(x=>x.id!==id&&!p.done.has(x.id)&&!x.realGear&&!x.onDemand&&safe(x,nb)?.ok).map(x=>x.id);
 return {board:nb,progress:{...p,done:new Set([...p.done,id,...side]),assisted:new Set([...p.assisted,id,...side])}};
}
/** Manual tick (documentation / real-gear / plug-in steps). */
export const markStep=(p:GuideProgress,id:string,on=true):GuideProgress=>{const d=new Set(p.done);if(on)d.add(id);else d.delete(id);return {...p,done:d};};
/** A failed Check raises the offered hint level (1 nudge after 1 fail, 2 hint after `after`, 3 answer after 2×after). */
export function failCheck(p:GuideProgress,id:string,after=2):GuideProgress{
 const n=(p.fails[id]??0)+1,lvl=(n>=after*2?3:n>=after?2:1) as 1|2|3;return {...p,fails:{...p.fails,[id]:n},hint:{...p.hint,[id]:Math.max(p.hint[id]??0,lvl) as 0|1|2|3}};
}
/** Learner credit: steps done by hand = done − pre − assisted, over the steps the learner could do (all − pre). Real-gear and
    extra steps are not scored. */
export function credit(h:Pick<HowTo,'steps'>,p:GuideProgress):{mine:number;assisted:number;total:number;done:number;all:number}{
 const scored=h.steps.filter(s=>!s.realGear&&!s.extra&&!p.pre.has(s.id));
 return {mine:scored.filter(s=>p.done.has(s.id)&&!p.assisted.has(s.id)).length,assisted:scored.filter(s=>p.assisted.has(s.id)).length,total:scored.length,done:h.steps.filter(s=>p.done.has(s.id)).length,all:h.steps.length};
}
/** The step to show: the first not-done, non-extra step (expert-only steps skipped in simple mode). */
export const currentStep=(h:HowTo,p:GuideProgress,mode:GuideMode=h.mode)=>h.steps.find(s=>!p.done.has(s.id)&&!s.extra&&(mode==='expert'||!s.expertOnly));
/** Resolve a step's target on the current board. */
export const targetOf=(s:GuideStep,b:Board):GuideTarget|undefined=>typeof s.target==='function'?s.target(b):s.target;
/** Steps visible in a mode (simple hides expert-only). */
export const stepsFor=(h:HowTo,mode:GuideMode)=>h.steps.filter(s=>mode==='expert'||!s.expertOnly);
/** Serialisable progress (sessionStorage). */
export const saveProgress=(p:GuideProgress)=>JSON.stringify({done:[...p.done],pre:[...p.pre],assisted:[...p.assisted],hint:p.hint,fails:p.fails,sig:p.sig});
export function loadProgress(s:string|null):GuideProgress|undefined{if(!s)return;try{const j=JSON.parse(s);return {done:new Set(j.done),pre:new Set(j.pre),assisted:new Set(j.assisted),hint:j.hint??{},fails:j.fails??{},...(typeof j.sig==='string'?{sig:j.sig}:{})};}catch{return;}}

/** Any guide as planner BuildSteps, so the current Build-guide panel can run it until the v38 panel shell lands
    (targets → device; real-gear steps become manual "Mark done" steps with their how-to lines). */
export function toBuildSteps(h:Pick<HowTo,'steps'>,b:Board,mode:GuideMode='simple'):BuildStep[]{
 return h.steps.filter(s=>mode==='expert'||!s.expertOnly).map(s=>{const t=targetOf(s,b);const dev=s.do.cli?.device??(t&&'deviceId' in t?t.deviceId:undefined);
  return {phase:s.phase as BuildStep['phase'],...(dev?{device:dev}:{}),title:s.realGear?`${s.title} (on real gear)`:s.title,why:s.why,
   ...(s.do.cli?{cli:s.do.cli.lines,...(s.do.cli.shell?{shell:s.do.cli.shell}:{})}:{}),...(s.do.ui||s.do.physical?{ui:[...(s.do.ui??[]),...(s.do.physical??[])]}:{}),
   ...(s.check&&!s.realGear?{check:s.check}:{}),...(s.apply?{apply:s.apply}:{}),...(s.expect?{verify:s.expect}:{}),...(s.extra?{extra:true}:{}),...(s.plugIn?{plugIn:true}:{}),...(s.realGear?{realGear:true}:{})};});
}

/** Run every remaining "Do it for me" step (the app's work: all newly satisfied steps are assisted). */
export function assistRest(h:Pick<HowTo,'steps'>,p:GuideProgress,b:Board):{board:Board;progress:GuideProgress}{
 // apply in order (no per-step side-effect scan: one scan at the end attributes everything newly satisfied to the app)
 let board=b,pr=p;const did:string[]=[];for(const s of h.steps){if(pr.done.has(s.id)||!s.apply||s.extra||s.realGear||s.onDemand)continue;board=s.apply(board);if(!s.requiresCheck||safe(s,board)?.ok)did.push(s.id);}
 pr={...pr,done:new Set([...pr.done,...did]),assisted:new Set([...pr.assisted,...did])};
 const side=h.steps.filter(x=>!pr.done.has(x.id)&&!x.realGear&&!(x.onDemand&&x.requiresCheck)&&safe(x,board)?.ok).map(x=>x.id);
 return {board,progress:{...pr,done:new Set([...pr.done,...side]),assisted:new Set([...pr.assisted,...side])}};
}
/** What career scoring needs (learn/career.ts recordLevel): hands-on = total − assisted, where total excludes steps the build
    already had and anything not done by the learner counts as not theirs; `verified` = every verify-phase check passes now. */
export function careerScore(h:Pick<HowTo,'steps'>,p:GuideProgress,b:Board):{assistedSteps:number;totalSteps:number;verified:boolean;mine:number}{
 const c=credit(h,p),ver=h.steps.filter(s=>s.phase==='verify'&&s.check&&!s.realGear);
 return {assistedSteps:c.total-c.mine,totalSteps:c.total,mine:c.mine,verified:ver.length>0&&ver.every(s=>safe(s,b)?.ok)};
}

/** v40 Why layer for a guide step: up to `n` "Why / What if you didn't" cards at the learner's depth. */
export const stepWhy=(s:GuideStep,level:LearnerLevel='beginner',n=2,board?:Board)=>whyForStep({...(s.topics?{topics:s.topics}:{}),...(s.fhrp?{fhrp:s.fhrp}:{}),title:s.title,phase:s.phase,do:s.do,...(typeof s.target==='object'?{target:s.target}:{})},level,n,board);

function parseProbeTarget(raw:string):string{
 const pm=raw.match(/^(?:tool\s+)?(ping|tracert|traceroute|tracepath)(?:6)?(?:\s+(.+))?$/i);
 if(!pm)return '';
 const isTrace=/^(?:tracert|traceroute|tracepath)/i.test(pm[1]);
 const toks=(pm[2]??'').trim().split(/\s+/).filter(Boolean);
 for(let i=0;i<toks.length;i++){
  const tk=toks[i];
  if(tk==='-t'){if(!isTrace&&/^\d{1,3}$/.test(toks[i+1]??'')&&toks.slice(i+2).some(x=>!x.startsWith('-')))i++;continue;}
  if(tk==='-n'){if(!isTrace)i++;continue;}
  if(/^-(?:4|6|a|d|f|R|v)$/i.test(tk)||/^(?:system|ip|ipv4|ipv6|host|destination)$/i.test(tk))continue;
  if(/^-(?:c|w|l|s|i|S|m|M|p|q|I|W)$/.test(tk)||/^(?:source|vrf|routing-instance|size|repeat|timeout|count)$/i.test(tk)){i++;continue;}
  if(/^address=(.+)$/i.test(tk))return tk.slice(8).replace(/[.,;]+$/,'');
  if(/^[a-z-]+=/i.test(tk)||tk.startsWith('-'))continue;
  return tk.replace(/[.,;]+$/,'');
 }
 return '';
}

/** Whether the actual console / shell output of a verification probe (`ping`, `tracert`, `traceroute`, `curl`) succeeded,
    rejecting unrecognized commands, wrong-OS flags, syntax errors, and 100%-loss / TTL-expired / unreachable / DF-fragmentation failures. */
export function probeOutputSucceeded(line:string,output?:string):boolean{
 if(output===undefined)return true;
 const raw=line.trim().replace(/^(?:do|sudo|execute|run)\s+/i,'').replace(/^\//,'').trim();
 if(/not recognized as an internal or external command|command not found|\bnot found\b|% ?(?:Invalid|Incomplete|Ambiguous|Unknown|Unrecognized)|syntax error|parse error|unknown command|Illegal parameter|Bad (?:value|parameter)|^Error:|^failure:/im.test(output))return false;
 if(/^(?:tool\s+)?ping(?:6)?\b/i.test(raw)){
  if(/TTL expired in transit|Time to live exceeded|Destination (?:host|net|port|protocol) unreachable|Communication administratively prohibited|Packet needs to be fragmented|100% (?:packet )?loss|Success rate is 0 percent|Received = 0\b|0 (?:packets )?received/i.test(output))return false;
  return /Reply from \S+:\s*(?:bytes=\d+\s+)?time[<=]\d+\s*ms|bytes from \S+.*ttl=|!{2,}|Success rate is [1-9]\d* percent|[1-9]\d* packets transmitted,\s*[1-9]\d* (?:packets )?received/i.test(output);
 }
 if(/^(?:tool\s+)?(?:tracert|traceroute|tracepath)(?:6)?\b/i.test(raw)){
  if(/reports:\s*Destination|\(trace stopped after \d+ silent hops\)|Unable to resolve|Unable to contact|Network is unreachable|Name or service not known/i.test(output))return false;
  const hops=output.split('\n').filter(l=>/^\s*\d+\s+/.test(l));
  if(!hops.length)return false;
  const last=hops[hops.length-1];
  if(/Request timed out|\*\s+\*\s*$|![HNPAXUFV]\b/i.test(last))return false;
  if(!/\d+(?:\.\d+)?\s*m?s(?:ec)?\b|<\d+\s*ms\b|\b(?:\d{1,3}\.){3}\d{1,3}\b|[0-9a-f:]*:[0-9a-f:]+/i.test(last))return false;
  const hdrIp=output.match(/(?:traceroute to \S+ \((\d{1,3}(?:\.\d{1,3}){3}|[0-9a-f:]*:[0-9a-f:]+)\)|Tracing route to [^\n[]*\[(\d{1,3}(?:\.\d{1,3}){3}|[0-9a-f:]*:[0-9a-f:]+)\]|Tracing (?:the )?route to (\d{1,3}(?:\.\d{1,3}){3}|[0-9a-f:]*:[0-9a-f:]+))/i);
  const resolvedTarget=(hdrIp?.[1]??hdrIp?.[2]??hdrIp?.[3]??parseProbeTarget(raw)).toLowerCase();
  if(resolvedTarget&&!last.toLowerCase().includes(resolvedTarget))return false;
  return true;
 }
 if(/^curl\b/i.test(raw))return Boolean(output.trim())&&!/curl: \(\d+\)|Failed to connect|Connection refused|timed out|Could not resolve/i.test(output);
 return Boolean(output.trim());
}

/** Whether a live CLI / host-shell command `line` executed on `deviceId` performs the verification probe for `step`
    (so running `ping 192.168.1.11` in Command Prompt / CLI progresses an `onDemand` ping step without a redundant Check click). */
export function commandMatchesVerifyStep(step:GuideStep,board:Board,deviceId:string,line:string,output?:string):boolean{
 if(step.realGear||step.phase==='failover')return false;
 const isVerify=Boolean(step.onDemand&&step.check)||(!step.check&&!step.apply&&Boolean(step.do.cli));
 if(!isVerify)return false;
 const raw=line.trim().replace(/^(?:do|sudo|execute|run)\s+/i,'').replace(/^\//,'').trim();
 if(!raw||!probeOutputSucceeded(raw,output))return false;
 const t=targetOf(step,board);
 const wantDev=step.do.cli?.device??(t&&'deviceId' in t?t.deviceId:undefined);
 if(wantDev&&board.devices.some(d=>d.id===wantDev)&&deviceId!==wantDev)return false;
 const pm=raw.match(/^(?:tool\s+)?(?:ping|tracert|traceroute|tracepath)(?:6)?(?:\s+(.+))?$/i);
 if(pm){
  const typed=parseProbeTarget(raw);
  if(!typed||/^(?:127\.|::1$|localhost6?$)/i.test(typed))return false;
  const srcDev=board.devices.find(d=>d.id===deviceId);
  if(srcDev){
   if(srcDev.name.toLowerCase()===typed.toLowerCase())return false;
   if(srcDev.net?.host?.ip===typed||srcDev.net?.lease?.ip===typed)return false;
   if(Object.values(srcDev.net?.ifaces??{}).some(ic=>ic?.ip===typed))return false;
   if(Object.values(srcDev.net?.svis??{}).some(sv=>sv?.ip===typed))return false;
   if(Object.values(srcDev.net?.loopbacks??{}).some(lb=>lb?.ip===typed))return false;
  }
  const expected=new Set<string>();
  const spanRe=/\b(?:tool\s+)?(?:ping|tracert|traceroute|tracepath)(?:6)?\b[^\n;,)]*/gi;
  for(const ln of step.do.cli?.lines??[]){const tgt=parseProbeTarget(ln.trim().replace(/^(?:do|sudo|execute|run)\s+/i,'').replace(/^\//,'').trim());if(tgt)expected.add(tgt.toLowerCase());}
  for(const txt of [...(step.do.ui??[]),step.title]){
   let m:RegExpExecArray|null;spanRe.lastIndex=0;
   while((m=spanRe.exec(txt))!==null){const tgt=parseProbeTarget(m[0].trim());if(tgt&&/^(?:\d{1,3}\.){3}\d{1,3}$|^[0-9a-f:]*:[0-9a-f:]+$|^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(tgt))expected.add(tgt.toLowerCase());}
  }
  if(expected.size>0)return expected.has(typed.toLowerCase());
  const fallbackIps=[...`${step.title} ${step.expect??''}`.matchAll(/\b(\d{1,3}(?:\.\d{1,3}){3})\b/g)].map(m=>m[1]);
  if(fallbackIps.length>0)return fallbackIps.includes(typed);
  return /\b(?:ping|tracert|traceroute|tracepath)\b/i.test(`${step.title} ${(step.do.ui??[]).join(' ')}`);
 }
 if(step.do.cli?.lines?.length){
  return step.do.cli.lines.some(exp=>{
   const e=exp.trim().replace(/^(?:do|sudo|execute|run)\s+/i,'').replace(/^\//,'').trim();
   if(raw.toLowerCase()===e.toLowerCase())return true;
   if(/^curl\b/i.test(e)&&/^curl\b/i.test(raw)){const u1=e.split(/\s+/).pop()?.toLowerCase(),u2=raw.split(/\s+/).pop()?.toLowerCase();return Boolean(u1&&u1===u2);}
   return false;
  });
 }
 return false;
}
