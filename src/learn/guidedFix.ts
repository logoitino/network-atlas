/* v41 guided fix: "why isn't it working?" — for a failed guide-step Check and for free building ("Check my setup").
   The engine (src/net/diagnose.ts, engine agent) diagnoses a goal into ordered faults L1→up, each with a level-aware why,
   evidence, Show-me targets and a fix (vendor-correct commands via src/cli/intents.ts commandsFor, GUI steps, or an apply).
   This module owns the flow: which goal a step implies, the first fault to show, the rendered fix, the one-fault-at-a-time
   walkthrough with a re-check after each fix, the "I expect…" goal builder, and the success card. Until the engine API is
   registered (registerDiagnoseEngine) a stub built on the network doctor + live probes answers the same contract. */
import type {Board,Device} from '../board.ts';
import type {NetRuntime} from '../net/types.ts';
import type {GuideStep,GuideTarget} from './howto.ts';
import type {LearnerLevel} from './levels.ts';
import {createNetRuntime,routesFor,ospfNeighborsFor} from '../net/engine.ts';
import {diagnose as doctor} from '../net/doctor.ts';
import {commandsFor} from '../cli/intents.ts';
import {vendorize} from './vendorText.ts';

// ------------------------------------------------------------------------------------------------ contract (engine)
export type {Goal,Fault,Diagnosis,FixIntent,Layer} from '../net/diagnose.ts';
import type {Goal,Fault,Diagnosis} from '../net/diagnose.ts';
import {diagnoseGoal,inferGoals} from '../net/diagnose.ts';
/** Layer badge for a fault (L1 power/physical … L7 service). */
export const layerNum=(l:Fault['layer'])=>({power:1,physical:1,datalink:2,network:3,transport:4,policy:4,service:7} as const)[l]??3;

// ------------------------------------------------------------------------------------------------ goal builder ("I expect…")
const nameOf=(b:Board,id:string)=>b.devices.find(d=>d.id===id)?.name??id;
const T=(b:Board,t:string|{ip:string})=>typeof t==='string'?nameOf(b,t):t.ip;
export function goalLabel(b:Board,g:Goal):string{switch(g.kind){
 case 'reach':return `${nameOf(b,g.from)} ${g.expect==='block'?'is blocked from':'reaches'} ${T(b,g.to)}`;case 'getDhcp':return `${nameOf(b,g.host)} gets an address by DHCP`;
 case 'internet':return `${nameOf(b,g.host)} reaches the internet`;case 'vlanMember':return `${nameOf(b,g.host)} is in VLAN ${g.vlan}`;
 case 'redundancy':return `${nameOf(b,g.from)} reaches ${T(b,g.to)} even if ${g.fail.device?nameOf(b,g.fail.device):g.fail.port?`${nameOf(b,g.fail.port.device)} ${g.fail.port.port}`:'that cable'} fails`;
 case 'routeLearned':return `${nameOf(b,g.device)} learns ${g.prefix}${g.protocol?` via ${g.protocol.toUpperCase()}`:''}`;
 case 'neighborUp':return `${nameOf(b,g.device)} has its ${g.protocol.toUpperCase()} neighbor${g.peer?` ${nameOf(b,g.peer)}`:''} up`;
 case 'wifiJoin':return `${nameOf(b,g.client)} joins Wi-Fi${g.ssid?` "${g.ssid}"`:''}`;case 'linkUp':return `${nameOf(b,g.a.device)} ↔ ${nameOf(b,g.b.device)} link is up`;
 case 'protocol':return ({bgp:'BGP routes and next hops are consistent',vpn:'MPLS L3VPN (LDP, VPNv4, route-targets) lines up',nac:'802.1X / MAB ports authorize their endpoints',mcast:'Multicast members can join through PIM'} as const)[g.area];}}
/** The "I expect…" picker: each kind with the fields the form asks for. */
export const GOAL_KINDS:{kind:Goal['kind'];label:string;fields:{key:string;label:string;pick:'device'|'host'|'router'|'text'|'number'|'goal'}[]}[]=[
 {kind:'reach',label:'A reaches B',fields:[{key:'from',label:'From',pick:'device'},{key:'to',label:'To',pick:'device'}]},
 {kind:'getDhcp',label:'gets an address by DHCP',fields:[{key:'host',label:'Device',pick:'host'}]},
 {kind:'internet',label:'reaches the internet',fields:[{key:'host',label:'Device',pick:'host'}]},
 {kind:'vlanMember',label:'is in a VLAN',fields:[{key:'host',label:'Device',pick:'host'},{key:'vlan',label:'VLAN',pick:'number'}]},
 {kind:'redundancy',label:'survives the failure of…',fields:[{key:'from',label:'From',pick:'device'},{key:'to',label:'To',pick:'device'},{key:'device',label:'If this fails',pick:'device'}]},
 {kind:'routeLearned',label:'learns a route',fields:[{key:'device',label:'Router',pick:'router'},{key:'prefix',label:'Prefix (e.g. 10.2.0.0/24)',pick:'text'}]},
 {kind:'neighborUp',label:'has a neighbor up',fields:[{key:'device',label:'Router / switch',pick:'router'},{key:'protocol',label:'Protocol (ospf, bgp, eigrp, hsrp, lacp, stp)',pick:'text'}]},
 {kind:'wifiJoin',label:'joins Wi-Fi',fields:[{key:'client',label:'Laptop / phone',pick:'host'},{key:'ssid',label:'SSID (optional)',pick:'text'}]},
];
/** Build a goal from the form (undefined while a field is missing). `to` may be a device id or an IP address. */
export function goalFromForm(kind:Goal['kind'],f:Record<string,string|number|undefined>):Goal|undefined{
 const s=(k:string)=>f[k]!==undefined&&String(f[k]).trim()?String(f[k]).trim():undefined;const to=(v?:string)=>v?(/^\d+\.\d+\.\d+\.\d+$/.test(v)?{ip:v}:v):undefined;
 switch(kind){case 'reach':return s('from')&&s('to')?{kind,from:s('from')!,to:to(s('to'))!}:undefined;case 'getDhcp':case 'internet':return s('host')?{kind,host:s('host')!}:undefined;
  case 'vlanMember':return s('host')&&Number(f.vlan)>0?{kind,host:s('host')!,vlan:Number(f.vlan)}:undefined;
  case 'redundancy':return s('from')&&s('to')&&s('device')?{kind,from:s('from')!,to:to(s('to'))!,fail:{device:s('device')}}:undefined;
  case 'routeLearned':return s('device')&&s('prefix')?{kind,device:s('device')!,prefix:s('prefix')!}:undefined;
  case 'neighborUp':{const p=(s('protocol')??'').toLowerCase();return s('device')&&['ospf','bgp','eigrp','lacp','hsrp','stp','cdp','lldp'].includes(p)?{kind,device:s('device')!,protocol:p as 'ospf'}:undefined;}
  case 'wifiJoin':return s('client')?{kind,client:s('client')!,...(s('ssid')?{ssid:s('ssid')}:{})}:undefined;
  case 'linkUp':return undefined;}
}

// ------------------------------------------------------------------------------------------------ what a guide step expects
/** The goal a guide step implies, so a failed Check can be diagnosed: ping lines → reach, DHCP steps → dhcp, Wi-Fi joins,
    routing / neighbor steps; otherwise undefined (the step's own check detail is shown, plus device-level faults). */
export function goalForStep(b:Board,s:GuideStep):Goal|undefined{
 const g=(s as {goal?:Goal}).goal;if(g)return g;
 const dev=s.do.cli?.device??(typeof s.target==='object'&&s.target&&'deviceId' in s.target?s.target.deviceId:undefined);const text=`${s.title} ${(s.do.cli?.lines??[]).join(' ')}`;
 const ping=/\bping\s+(?:-t\s+)?(\d+\.\d+\.\d+\.\d+|[\w.-]+)/i.exec((s.do.cli?.lines??[]).join('\n'))??/\bping\s+(\d+\.\d+\.\d+\.\d+)/i.exec(s.title);
 if(ping&&dev){const t=ping[1],byName=b.devices.find(d=>d.name.toLowerCase()===t.toLowerCase());const blocked=/blocked/i.test(s.title);return {kind:'reach',from:dev,to:byName?.id??(/^\d+\.\d+\.\d+\.\d+$/.test(t)?{ip:t}:t),...(blocked?{expect:'block' as const}:{})};}
 const to=/reaches (?:the internet|8\.8\.8\.8)/i.test(text);if(to&&dev)return {kind:'internet',host:dev};
 if(/DHCP|ipconfig \/renew|get an address/i.test(text)&&dev)return {kind:'getDhcp',host:dev};
 if(/join Wi-Fi|joins Wi-Fi/i.test(text)&&dev)return {kind:'wifiJoin',client:dev};
 const nb=/\b(OSPF|BGP|EIGRP|HSRP)\b.*\bneighbor/i.exec(text);if(nb&&dev)return {kind:'neighborUp',device:dev,protocol:nb[1].toLowerCase() as 'ospf'};
 return undefined;
}

// ------------------------------------------------------------------------------------------------ fix rendering
export type RenderedFix={label:string;steps:{device:string;deviceName:string;kind:'cli'|'gui'|'unsupported';lines:string[];verify:string[];note?:string}[];canApply:boolean};
/** The fix in each device's own syntax (intents → commandsFor), GUI steps for app-managed gear, or the raw lines. */
export function renderFix(b:Board,f:Fault|Fault['fix']):RenderedFix|undefined{
 const fix=f&&'verify' in f&&'layer' in f?(f as Fault).fix:f as Fault['fix'];
 if(!fix)return undefined;const steps:RenderedFix['steps']=[];
 for(const it of fix.intents??[]){const d=b.devices.find(x=>x.id===it.device);if(!d)continue;const r=commandsFor(d,it.intent,(it.params??{}) as never);
  steps.push(r.kind==='cli'?{device:d.id,deviceName:d.name,kind:'cli',lines:r.lines,verify:r.verify,...(r.note?{note:r.note}:{})}:r.kind==='gui'?{device:d.id,deviceName:d.name,kind:'gui',lines:r.steps,verify:r.verify}:{device:d.id,deviceName:d.name,kind:'unsupported',lines:[],verify:[],note:r.reason});}
 if(fix.gui?.length)steps.push({device:'',deviceName:'',kind:'gui',lines:fix.gui,verify:[]});
 return {label:fix.label,steps,canApply:Boolean(fix.apply)};
}
/** One intent on one device in its own syntax (CLI lines, GUI steps, or why it is unsupported). */
export function renderIntent(d:Device,intent:string,params:Record<string,unknown>={}){const r=commandsFor(d,intent,params as never);return r.kind==='cli'?{kind:'cli' as const,lines:r.lines,verify:r.verify,...(r.note?{note:r.note}:{})}:r.kind==='gui'?{kind:'gui' as const,lines:r.steps,verify:r.verify}:{kind:'unsupported' as const,lines:[] as string[],verify:[] as string[],note:r.reason};}
/** Level-aware text for a fault (intermediate reads the expert text). */
export function faultWhy(f:Fault,level:LearnerLevel,board?:Board):string{
 const t=level==='beginner'?f.why.beginner:f.why.expert;if(!board)return t;
 // commands quoted in the text are shown in the syntax of the device the fault is on
 const id=f.hop?.device??f.targets.map(x=>(x as {deviceId?:string}).deviceId).find(Boolean);const d=id?board.devices.find(x=>x.id===id):undefined;return vendorize(t,d);
}

// ------------------------------------------------------------------------------------------------ "Why it failed" (guide step)
export type StepFailure={headline:string;goal?:Goal;goalLabel?:string;fault?:Fault;why?:string;fix?:RenderedFix;more:number;diagnosis?:Diagnosis;
 /** 'diagnosis' = the engine found the cause; 'step' = the step's own check explains it (labeling, physical, documentation steps) */source:'diagnosis'|'step';
 /** what to do, from the step itself, when there is no engine fault */advice?:string[];target?:GuideTarget};
/** When a step's Check fails: the step's own detail, plus the first fault of the goal the step implies (or of the step's
    device), with the level-aware why and the rendered fix. */
export function explainStepFailure(b:Board,s:GuideStep,detail:string,level:LearnerLevel='beginner',rt:NetRuntime=createNetRuntime()):StepFailure{
 const goal=goalForStep(b,s);
 const dev=s.do.cli?.device??(typeof s.target==='object'&&s.target&&'deviceId' in s.target?s.target.deviceId:undefined);
 const target=typeof s.target==='function'?s.target(b):s.target;
 // the step's own words: what its check reported, why the step matters, and what to do (never empty)
 const own=():StepFailure=>{const advice=[...(s.hints?.[1]?[s.hints[1]]:[]),...(s.do.ui??[]),...(s.do.physical??[]),...(s.do.cli?[`On ${b.devices.find(x=>x.id===s.do.cli!.device)?.name??s.do.cli.device}: ${s.do.cli.lines.filter(l=>!/^(enable|configure( terminal)?|end|exit)$/.test(l.trim())).slice(0,3).join('; ')}`]:[])].filter(Boolean).slice(0,4);
  return {headline:detail||'This step is not done yet.',why:s.why?`${detail?`${detail} `:''}${s.why}`.trim():detail||'This step is not done yet.',source:'step',more:0,...(advice.length?{advice}:{}),...(target?{target}:{})};};
 if(goal){const d=diagnoseGoal(b,rt,goal);const f=d.faults[0];
  if(f)return {headline:detail,goal,goalLabel:d.label,diagnosis:d,fault:f,why:faultWhy(f,level,b),fix:renderFix(b,f),source:'diagnosis',more:Math.max(0,d.faults.length-1)};
  return {...own(),goal,goalLabel:d.label,diagnosis:d};}
 const faults=dev&&!/^(rack|power|cable|label|inspect|certify|survey|receiving|handover|real-gear)$/.test(s.phase)?deviceFaults(b,dev,rt):[];const f=faults[0];
 return f?{headline:detail,fault:f,why:faultWhy(f,level,b),fix:renderFix(b,f),source:'diagnosis',more:Math.max(0,faults.length-1)}:own();
}


// ------------------------------------------------------------------------------------------------ "Check my setup" walkthrough
export type FixWalk={/** inferred goals the learner unticked (kept out when goals are re-inferred) */skip?:string[];goals:{goal:Goal;label:string;mine?:boolean;/** an inferred goal the learner said must work ("No, it should work") */promoted?:boolean}[];results:(Diagnosis&{blockedOnPurpose?:boolean})[];/** the goal and fault being worked on */current?:{goalIdx:number;fault:Fault};fixed:string[];done:boolean;rounds:number};
/** Expectations for free build: the user's own goals (board.goals) first, then what the engine infers from the topology. */
export function expectations(b:Board):{goal:Goal;label:string;why:string;mine:boolean}[]{
 const mine=(b.goals??[]).map(x=>({goal:x.goal as unknown as Goal,label:x.label??goalLabel(b,x.goal as unknown as Goal),why:'You expect this.',mine:true}));
 let inferred:{goal:Goal;label:string;why:string}[]=[];try{inferred=inferGoals(b);}catch{inferred=[];}
 const key=(g:Goal)=>JSON.stringify(g);const seen=new Set(mine.map(x=>key(x.goal)));
 // a goal the user marked "blocked on purpose" replaces the inferred reach / internet goal it answers
 const blockedKey=(g:Goal)=>g.kind==='reach'?`${g.from}|${JSON.stringify(g.to)}`:g.kind==='internet'?`${g.host}|${JSON.stringify({ip:'8.8.8.8'})}`:'';
 const answered=new Set(mine.filter(x=>x.goal.kind==='reach'&&x.goal.expect==='block').map(x=>blockedKey(x.goal)));
 return [...mine,...inferred.filter(x=>!seen.has(key(x.goal))&&!answered.has(blockedKey(x.goal))).map(x=>({...x,mine:false}))];
}
/** The goal to save when the learner answers "Yes, intended" to a "Blocked on purpose?" result. */
export function intendedBlock(g:Goal):{goal:Goal;label:string}|undefined{
 const r:Goal|undefined=g.kind==='reach'?{...g,expect:'block'}:g.kind==='internet'?{kind:'reach',from:g.host,to:{ip:'8.8.8.8'},expect:'block'}:undefined;return r?{goal:r,label:''}:undefined;
}
/** Start a walkthrough over a set of goals: diagnose all, focus the first failing goal's first fault. */
export function startFixWalk(b:Board,goals:{goal:Goal;label:string;mine?:boolean}[],rt:NetRuntime=createNetRuntime(),skip:string[]=[]):FixWalk{return advance({goals,results:[],fixed:[],done:false,rounds:0,skip},b,rt);}
const gkey=(g:Goal)=>JSON.stringify(g);
/** After the learner fixed something (or pressed Re-check): re-diagnose and move to the next fault — or finish. */
export function recheckFixWalk(w:FixWalk,b:Board,rt:NetRuntime=createNetRuntime()):FixWalk{
 const was=w.current?.fault;
 // inferred expectations follow the network (a fixed gateway changes "reaches its gateway"); the learner's own goals stay
 // re-read every time: the learner's saved goals (board.goals — added or removed since the last check), goals promoted
 // with "No, it should work", and the inferred expectations of the network as it is now
 const skip=new Set(w.skip??[]);let goals=w.goals;
 try{const ex=expectations(b),promoted=w.goals.filter(g=>g.promoted);const seen=new Set<string>();
  goals=[...ex.filter(x=>x.mine).map(x=>({goal:x.goal,label:x.label,mine:true})),...promoted,...ex.filter(x=>!x.mine&&!skip.has(gkey(x.goal))).map(x=>({goal:x.goal,label:x.label,...(promoted.some(p=>gkey(p.goal)===gkey(x.goal))?{mine:true,promoted:true}:{})}))]
   .filter(g=>{const k=gkey(g.goal);if(seen.has(k))return false;seen.add(k);return true;});}catch{/* keep the previous set */}
 const n=advance({...w,goals,rounds:w.rounds+1},b,rt);
 return was&&(!n.current||n.current.fault.id!==was.id)?{...n,fixed:[...n.fixed,was.title]}:n;
}
/** "Fix it for me" on the current fault, then re-check. */
export function applyCurrentFix(w:FixWalk,b:Board,rt:NetRuntime=createNetRuntime()):{walk:FixWalk;board:Board}{
 const f=w.current?.fault;if(!f?.fix)return {walk:w,board:b};let nb=b;
 if(f.fix.apply)nb=f.fix.apply(b);
 return {walk:recheckFixWalk(w,nb,rt),board:nb};
}
function advance(w:FixWalk,b:Board,rt:NetRuntime):FixWalk{
 const results=w.goals.map((g):Diagnosis&{blockedOnPurpose?:boolean}=>{let d:Diagnosis;try{d=diagnoseGoal(b,rt,g.goal);}catch(e){return {goal:g.goal,label:g.label,ok:false,faults:[],summary:(e as Error).message};}
  // an inferred host-to-host / internet goal stopped only by an ACL or zone policy is probably deliberate isolation: ask, don't fail
  if(!g.mine&&!d.ok&&((g.goal.kind==='reach'&&typeof g.goal.to==='string')||g.goal.kind==='internet')&&d.faults[0]?.layer==='policy'&&/access list|policy|zone/i.test(d.faults[0].title))
   return {...d,blockedOnPurpose:true,faults:d.faults.map(f=>({...f,severity:'info' as const})),summary:`Blocked on purpose? ${d.faults[0].title}`};
  return d;});
 const gi=results.findIndex(r=>!r.ok&&!r.blockedOnPurpose&&r.faults.length);const {current:_c,...rest}=w;void _c;
 return {...rest,results,...(gi>=0?{current:{goalIdx:gi,fault:results[gi].faults[0]}}:{}),done:results.every(r=>r.ok||r.blockedOnPurpose)};
}
/** "No, it should work": treat a "Blocked on purpose?" goal as a real expectation and focus its first fault. */
export function notIntended(w:FixWalk,goalIdx:number,b:Board,rt:NetRuntime=createNetRuntime()):FixWalk{
 return advance({...w,goals:w.goals.map((g,i)=>i===goalIdx?{...g,mine:true,promoted:true}:g)},b,rt);
}
/** The success card at the end of a walkthrough. */
export function fixWalkSuccess(w:FixWalk):{title:string;body:string;fixed:string[]}|undefined{
 if(!w.done)return undefined;const blocked=w.results.filter(r=>r.blockedOnPurpose).length;
 return {title:blocked?'Everything you expect works (check the blocked ones)':'Everything you expect works',body:`${w.goals.length} expectation${w.goals.length===1?'':'s'} checked${w.fixed.length?`, ${w.fixed.length} problem${w.fixed.length===1?'':'s'} fixed along the way`:''}.`,fixed:w.fixed};
}

// ------------------------------------------------------------------------------------------------ device-level faults
/** Faults on one device when a step implies no goal: every inferred goal touching the device, first faults only. */
function deviceFaults(b:Board,dev:string,rt:NetRuntime):Fault[]{
 let gs:{goal:Goal}[]=[];try{gs=inferGoals(b);}catch{return [];}
 const touches=(g:Goal)=>JSON.stringify(g).includes(`"${dev}"`);const out:Fault[]=[];
 for(const g of gs.filter(x=>touches(x.goal)).slice(0,6)){try{const d=diagnoseGoal(b,rt,g.goal);if(!d.ok&&d.faults[0]&&!out.some(f=>f.id===d.faults[0].id))out.push(d.faults[0]);}catch{/* skip */}}
 return out;
}
void ({} as Device);void routesFor;void ospfNeighborsFor;void doctor;
