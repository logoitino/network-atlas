/* Activities (Packet Tracer Activity Wizard–like, our way): instructions pages, an initial network, an answer network and an
   assessment tree of checks with points; variables for per-learner values; optional timer and locks. "Check results" scores any
   board against the activity ("3 of 7 checks pass"). Author mode builds one from the current board: the board becomes the answer,
   the assessment items are generated from what differs from the initial network, and the learner starts from the initial.
   Stored as Atlas JSON (format 'network-atlas-activity'); the interop agent maps it to/from PT .pka (instructions, initial and
   answer networks, assessment tree with points, variables). Pure functions — no UI. */
import {portDisplayName} from '../portNames.ts';
import {migrateActivity} from '../boardMigrate.ts';
import {migrateResolve,stampActivity,parseBoard,ports,type Board,type CableType,type Device} from '../board.ts';
import {createNetRuntime,hostAddressOf} from '../net/engine.ts';
import {linkDetail} from '../hardware.ts';
import {realPortName} from '../references.ts';
import {factoryReset} from '../planner/guide.ts';
import {runCfg,svc} from '../exercises/kit.ts';
import type {AppRequest} from '../net/engine.ts';
import {EXERCISES} from '../exercises/index.ts';
import type {Exercise} from '../exercises/types.ts';
const EX=():Exercise[]=>EXERCISES;

export type Endpoint={device:string;port:string};
/** One check in the assessment tree. Device references are board device ids. */
export type ActivityCheck=
 /** A device field equals a value: `path` is a dot path into the device ("name", "net.ifaces.Cu1.ip", "portProfiles.Cu2.vlan",
     "net.ssids"): arrays/objects compare as JSON. */
 |{kind:'config';device:string;path:string;expect:unknown}
 /** Admin state of a port (shutdown / no shutdown). */
 |{kind:'port';device:string;port:string;up:boolean}
 /** A cable joins these two ports (either orientation), optionally of a type, optionally with carrier. */
 |{kind:'link';a:Endpoint;b:Endpoint;cable?:CableType;up?:boolean}
 /** Ping on a fresh simulator: `to` is an IP or a device id (its current address). */
 |{kind:'reach';from:string;to:string;expect:'reach'|'block'}
 /** Application request (http/https/dns/ssh/telnet/ntp/snmp/syslog/tftp/ftp). */
 |{kind:'service';from:string;app:AppRequest['app'];target:string;expect:'ok'|'fail';name?:string;user?:string;password?:string}
 /** The device's IOS running-config contains this line (regex when `regex`). */
 |{kind:'running';device:string;line:string;regex?:boolean}
 /** A guided-exercise task's own check (built-in activities made from exercises). */
 |{kind:'task';exercise:string;task:string};
export type AssessmentItem={id:string;/** Tree path, "/"-separated (e.g. "SW1/Ports/Gi1/0/1"). */group:string;label:string;points:number;check:ActivityCheck;
 /** Shown after Check results when this item fails. */feedback?:string};
export type ActivityPage={title:string;/** Plain text with light markdown (**bold**, `code`, - lists); {{var}} substituted. */text:string};
export type ActivityVariable={kind:'number';min:number;max:number}|{kind:'pick';choices:string[]}|{kind:'text';value:string};
export type Activity={format:'network-atlas-activity';version:1;id:string;title:string;author?:string;created?:number;
 pages:ActivityPage[];initial:Board;answer?:Board;items:AssessmentItem[];
 variables?:Record<string,ActivityVariable>;
 /** Minutes; 0/undefined = untimed. */timerMin?:number;
 /** Lock features while the activity runs (UI honours these). */lock?:{cli?:boolean;topology?:boolean;answerHidden?:boolean};
 feedback?:{complete?:string;incomplete?:string}};
export type ItemResult={id:string;group:string;label:string;points:number;ok:boolean;detail:string;feedback?:string};
export type CheckResults={passed:number;total:number;score:number;maxScore:number;pct:number;summary:string;items:ItemResult[];complete:boolean};

// ------------------------------------------------------------------------------------------------ evaluation
const at=(b:Board,id:string)=>b.devices.find(d=>d.id===id);
const nameOf=(b:Board,id:string)=>at(b,id)?.name??id;
function getPath(o:unknown,path:string):unknown{let x:unknown=o;for(const k of path.split('.')){if(x==null||typeof x!=='object')return undefined;x=(x as Record<string,unknown>)[k];}return x;}
const norm=(v:unknown)=>v===undefined||v===null?'':typeof v==='object'?JSON.stringify(v):String(v);
const LEASED=new WeakMap<Board,Board>();
function leased(b0:Board):Board{const h=LEASED.get(b0);if(h)return h;const rt=createNetRuntime();let b=b0;for(const d of b0.devices)if(d.net?.host?.mode==='dhcp'&&!d.net.lease){try{b=rt.dhcpRenew(b,d.id).board;}catch{/* no server */}}LEASED.set(b0,b);return b;}
const addrOf=(b:Board,to:string)=>{const d=at(b,to);return d?hostAddressOf(d)?.ip:to;};
function pingOk(b:Board,from:string,ip:string):number{const rt=createNetRuntime();return (rt.ping(b,from,ip,{count:5}).replies??[]).filter((r:{type:string})=>r.type==='echo-reply').length;}

/** Evaluate one check on a board. */
export function evalCheck(b:Board,c:ActivityCheck):{ok:boolean;detail:string}{
 try{switch(c.kind){
  case 'config':{const d=at(b,c.device);if(!d)return {ok:false,detail:`${c.device} is missing`};const v=getPath(d,c.path);const ok=norm(v)===norm(c.expect);
   return {ok,detail:ok?`${d.name} ${c.path} = ${norm(v)}`:`${d.name} ${c.path} is ${norm(v)||'(not set)'}`};}
  case 'port':{const d=at(b,c.device);if(!d)return {ok:false,detail:`${c.device} is missing`};const up=!d.disabled.includes(c.port);const pn=portDisplayName(d,c.port);
   return up===c.up?{ok:true,detail:`${d.name} ${pn} is ${up?'enabled':'shut down'}`}:{ok:false,detail:`${d.name} ${pn} is ${up?'enabled':'shut down'}`};}
  case 'link':{const cb=b.cables.find(x=>(x.a.device===c.a.device&&x.a.port===c.a.port&&x.b.device===c.b.device&&x.b.port===c.b.port)||(x.b.device===c.a.device&&x.b.port===c.a.port&&x.a.device===c.b.device&&x.a.port===c.b.port));
   const A=at(b,c.a.device),B=at(b,c.b.device),lbl=`${A?.name??c.a.device} ${A?portDisplayName(A,c.a.port):c.a.port} ↔ ${B?.name??c.b.device} ${B?portDisplayName(B,c.b.port):c.b.port}`;
   if(!cb)return {ok:false,detail:`No cable ${lbl}`};if(c.cable&&cb.type!==c.cable)return {ok:false,detail:`${lbl} uses ${cb.type??'an untyped cable'}`};
   if(c.up){const l=linkDetail(b,cb);if(!l.up)return {ok:false,detail:`${lbl}: ${l.reason}`};}return {ok:true,detail:`${lbl}${c.up?' up':''}`};}
  case 'reach':{const B=leased(b),ip=addrOf(B,c.to);if(!ip)return {ok:false,detail:`${nameOf(b,c.to)} has no address`};const n=pingOk(B,c.from,ip);
   return c.expect==='reach'?(n?{ok:true,detail:`${nameOf(b,c.from)} → ${ip}: ${n}/5 replies`}:{ok:false,detail:`${nameOf(b,c.from)} cannot reach ${ip}`}):(n?{ok:false,detail:`${nameOf(b,c.from)} still reaches ${ip}`}:{ok:true,detail:`${nameOf(b,c.from)} → ${ip} blocked`});}
  case 'service':{const r=svc(leased(b),c.from,c.app,c.target,{...(c.name?{name:c.name}:{}),...(c.user?{user:c.user}:{}),...(c.password?{password:c.password}:{})});const ok=(c.expect==='ok')===r.ok;return {ok,detail:r.detail};}
  case 'task':{const e=EX().find(x=>x.id===c.exercise),t=e?.tasks.find(x=>x.id===c.task);if(!t)return {ok:false,detail:`Unknown task ${c.exercise}/${c.task}`};const r=t.check({board:b,rt:createNetRuntime()});return {ok:r.ok,detail:r.detail??(r.ok?'Done':'Not done yet')};}
  case 'running':{const t=runCfg(b,c.device);const ok=c.regex?new RegExp(c.line,'m').test(t):t.split('\n').some(l=>l.trim()===c.line.trim());return {ok,detail:ok?`${nameOf(b,c.device)}: "${c.line}" present`:`${nameOf(b,c.device)}: "${c.line}" missing`};}
 }}catch(e){return {ok:false,detail:`Could not check: ${(e as Error).message}`};}
}
/** Check results: "3 of 7 checks pass", score/points and per-item pass/fail. */
export function checkActivity(b:Board,a:Activity):CheckResults{
 const items=a.items.map(it=>{const r=evalCheck(b,it.check);return {id:it.id,group:it.group,label:it.label,points:it.points,ok:r.ok,detail:r.detail,...(!r.ok&&it.feedback?{feedback:it.feedback}:{})};});
 const passed=items.filter(x=>x.ok).length,score=items.filter(x=>x.ok).reduce((t,x)=>t+x.points,0),maxScore=items.reduce((t,x)=>t+x.points,0);
 const complete=items.length>0&&passed===items.length;
 return {passed,total:items.length,score,maxScore,pct:maxScore?Math.round(score/maxScore*100):0,summary:`${passed} of ${items.length} check${items.length===1?'':'s'} pass`,items,complete};
}
/** Group results (or items) into the assessment tree by their "/"-separated group path. */
export type TreeNode={name:string;children:TreeNode[];items:ItemResult[];passed:number;total:number};
export function assessmentTree(results:ItemResult[]):TreeNode{
 const root:TreeNode={name:'',children:[],items:[],passed:0,total:0};
 for(const r of results){let n=root;n.total++;if(r.ok)n.passed++;for(const part of r.group.split('/').filter(Boolean)){let c=n.children.find(x=>x.name===part);if(!c){c={name:part,children:[],items:[],passed:0,total:0};n.children.push(c);}c.total++;if(r.ok)c.passed++;n=c;}n.items.push(r);}
 return root;
}

// ------------------------------------------------------------------------------------------------ authoring
const isNetDev=(d:Device)=>['switch','router','firewall'].includes(d.kind);
const HOSTS=new Set(['workstation','server','phone']);
/** Leaf paths worth assessing in a device's config (arrays and small objects compare whole). */
function leaves(o:unknown,prefix:string,out:[string,unknown][]){
 if(o==null)return;if(typeof o!=='object'||Array.isArray(o)){out.push([prefix,o]);return;}
 const keys=Object.keys(o as object);if(!keys.length)return;
 for(const k of keys){if(['startup','startupSnap','saved','lease','unifiNotes','setupDone','arp','counters'].includes(k))continue;leaves((o as Record<string,unknown>)[k],prefix?`${prefix}.${k}`:k,out);}
}
const LABEL:Record<string,string>={ip:'address',mask:'mask',gateway:'gateway',vlan:'VLAN',mode:'mode',allowed:'allowed VLANs',nat:'NAT',dns:'DNS server',ipRouting:'IP routing',ssids:'Wi-Fi SSIDs',routes:'static routes',dhcpPools:'DHCP pools',vlans:'VLANs',enableSecret:'enable secret',users:'local users',ospf:'OSPF',bgp:'BGP',acls:'access lists',native:'native VLAN',helpers:'DHCP relay'};
function pathLabel(d:Device,path:string):string{
 const p=path.split('.');if(p[0]==='name')return 'hostname';
 const port=p.find(x=>/^(Cu|Fo|Mgmt)\d/.test(x));const last=p[p.length-1];
 return `${port?`${portDisplayName(d,port)} `:''}${LABEL[last]??(p[1]&&LABEL[p[1]]&&!port?LABEL[p[1]]:last)}`;
}
export type AuthorOptions={title?:string;author?:string;
 /** What the learner starts from: 'config' clears configuration (factory defaults, cables kept); 'all' also removes cables;
     a Board uses that board as the initial network. Default 'config'. */
 initial?:'config'|'all'|Board;
 /** Add reachability checks between hosts that reach each other in the answer (default true, at most 6). */
 reach?:boolean;maxItems?:number;pages?:ActivityPage[]};
/** Author mode: snapshot `answer` (the current board) as the answer network, derive the initial network, and generate the
    assessment items from every difference (config fields, port states, links, reachability). */
export function authorActivity(answer:Board,o:AuthorOptions={}):Activity{
 const init0=o.initial??'config';
 const initial:Board=typeof init0==='object'?structuredClone(init0):(()=>{const r=factoryReset(structuredClone(answer));return init0==='all'?{...r,cables:[]}:r;})();
 const items:AssessmentItem[]=[];let n=0;const add=(it:Omit<AssessmentItem,'id'>)=>{items.push({id:`i${++n}`,...it});};
 for(const d of answer.devices){const i0=initial.devices.find(x=>x.id===d.id);
  if(i0&&i0.name!==d.name&&isNetDev(d))add({group:`${d.name}/Settings`,label:`${d.name}: hostname ${d.name}`,points:1,check:{kind:'config',device:d.id,path:'name',expect:d.name}});
  const A:[string,unknown][]=[],I:[string,unknown][]=[];leaves(d.net,'net',A);leaves(d.portProfiles,'portProfiles',A);leaves(i0?.net,'net',I);leaves(i0?.portProfiles,'portProfiles',I);
  const im=new Map(I.map(([k,v])=>[k,norm(v)]));
  for(const [path,v] of A){if(im.get(path)===norm(v))continue;if(HOSTS.has(d.kind)&&!/^net\.host\.(ip|mask|gateway|mode|dns)$|^net\.wifi\.ssid$/.test(path))continue;
   const top=path.split('.')[1]==='ifaces'||path.startsWith('portProfiles')?'Ports':path.split('.')[1]==='host'?'IP configuration':'Settings';
   const shown=typeof v==='object'?'(as designed)':String(v);
   add({group:`${d.name}/${top}`,label:`${d.name}: ${pathLabel(d,path)} ${shown}`.slice(0,120),points:1,check:{kind:'config',device:d.id,path,expect:structuredClone(v)}});}
  for(const p of ports(d)){const upA=!d.disabled.includes(p),upI=i0?!i0.disabled.includes(p):true;if(upA!==upI)add({group:`${d.name}/Ports`,label:`${d.name}: ${portDisplayName(d,p)} ${upA?'enabled':'shut down'}`,points:1,check:{kind:'port',device:d.id,port:p,up:upA}});}
 }
 for(const c of answer.cables){const had=initial.cables.some(x=>(x.a.device===c.a.device&&x.a.port===c.a.port&&x.b.device===c.b.device&&x.b.port===c.b.port)||(x.b.device===c.a.device&&x.b.port===c.a.port&&x.a.device===c.b.device&&x.a.port===c.b.port));
  if(!had){const A=at(answer,c.a.device)!,B=at(answer,c.b.device)!;add({group:'Cabling',label:`${A.name} ${portDisplayName(A,c.a.port)} ↔ ${B.name} ${portDisplayName(B,c.b.port)}${c.type?` (${c.type})`:''}`,points:1,check:{kind:'link',a:c.a,b:c.b,...(c.type?{cable:c.type}:{}),up:true}});}}
 if(o.reach!==false){const B=leased(answer),hosts=B.devices.filter(d=>HOSTS.has(d.kind)&&hostAddressOf(d)?.ip);let k=0;
  for(let i=0;i<hosts.length&&k<6;i++)for(let j=i+1;j<hosts.length&&k<6;j++){const ip=hostAddressOf(hosts[j])!.ip!;if(pingOk(B,hosts[i].id,ip)){k++;add({group:'Connectivity',label:`${hosts[i].name} reaches ${hosts[j].name}`,points:2,check:{kind:'reach',from:hosts[i].id,to:hosts[j].id,expect:'reach'}});}}}
 const max=o.maxItems??80;
 return {format:'network-atlas-activity',version:1,id:`act-${Date.now().toString(36)}`,title:o.title??'Untitled activity',...(o.author?{author:o.author}:{}),created:Date.now(),
  pages:o.pages??[{title:'Your task',text:'Build the network so every check passes. Use **Check results** to see your progress.'}],initial,answer:structuredClone(answer),items:items.slice(0,max)};
}
/** Start (or reset) the activity: the learner's board is a fresh copy of the initial network. */
export const startActivity=(a:Activity):Board=>structuredClone(a.initial);

// ------------------------------------------------------------------------------------------------ variables
/** Deterministic per-learner values (seeded), substituted as {{name}} into pages, labels, feedback and string expectations. */
export function instantiate(a:Activity,seed=1):{activity:Activity;values:Record<string,string>}{
 let s=seed>>>0||1;const rnd=()=>{s=(s*1664525+1013904223)>>>0;return s/4294967296;};
 const values:Record<string,string>={};
 for(const [k,v] of Object.entries(a.variables??{}))values[k]=v.kind==='number'?String(v.min+Math.floor(rnd()*(v.max-v.min+1))):v.kind==='pick'?v.choices[Math.floor(rnd()*v.choices.length)]:v.value;
 const sub=(t:string)=>t.replace(/\{\{(\w+)\}\}/g,(m,k)=>values[k]??m);
 const subDeep=(x:unknown):unknown=>typeof x==='string'?sub(x):Array.isArray(x)?x.map(subDeep):x&&typeof x==='object'?Object.fromEntries(Object.entries(x).map(([k,v])=>[k,subDeep(v)])):x;
 return {values,activity:{...a,title:sub(a.title),pages:a.pages.map(p=>({title:sub(p.title),text:sub(p.text)})),items:a.items.map(it=>({...it,label:sub(it.label),...(it.feedback?{feedback:sub(it.feedback)}:{}),check:subDeep(it.check) as ActivityCheck}))}};
}

// ------------------------------------------------------------------------------------------------ import / export
export const exportActivity=(a:Activity):string=>JSON.stringify(stampActivity(a));
/** Parse and validate an activity file (boards through parseBoard; checks reference existing devices). */
export function importActivity(text:string):Activity{
 let j:Activity;try{j=JSON.parse(text);}catch{throw new Error('Not a valid activity file (JSON).');}
 if(j?.format!=='network-atlas-activity'||j.version!==1)throw new Error('Not a Network Atlas activity (format/version).');
 if(!Array.isArray(j.pages)||!Array.isArray(j.items))throw new Error('Activity needs pages and items.');
 migrateActivity(j,migrateResolve); // before the boards are read one by one: the checks move with the answer
 const initial=parseBoard(JSON.stringify(j.initial)),answer=j.answer?parseBoard(JSON.stringify(j.answer)):undefined;
 const ids=new Set(initial.devices.map(d=>d.id));
 for(const it of j.items){const c=it.check as {device?:string;from?:string};const ref=c.device??c.from;if(ref&&!ids.has(ref))throw new Error(`Item "${it.label}" refers to a device that is not in the initial network.`);
  if(!(typeof it.points==='number'&&it.points>=0))throw new Error(`Item "${it.label}" needs points ≥ 0.`);}
 return {...j,initial,...(answer?{answer}:{})};
}

// ------------------------------------------------------------------------------------------------ built-in gallery (LRN-11)
/** Any guided exercise as an activity: its setup is the initial network, each task is a 1-point item checked by the task's own check. */
export function activityFromExercise(e:Exercise):Activity{
 return {format:'network-atlas-activity',version:1,id:`ex-${e.id}`,title:e.title,author:'Network Atlas',
  pages:[{title:e.title,text:[e.summary,e.concept?`**What you'll learn:** ${e.concept}`:'',...e.tasks.map((t,i)=>`${i+1}. ${t.title}`)].filter(Boolean).join('\n')}],
  initial:e.setup(),items:e.tasks.map((t,i)=>({id:`t${i+1}`,group:e.title,label:t.title,points:1,check:{kind:'task',exercise:e.id,task:t.id},...(t.hint?{feedback:t.hint}:{})}))};
}
/** Built-in activities shown first in "Open activity…": one per guided exercise, in learning-path order. */
export function builtinActivities():{id:string;title:string;level:string;track:string;minutes:number;items:number;make:()=>Activity}[]{
 return EX().map(e=>({id:`ex-${e.id}`,title:e.title,level:e.level,track:e.track,minutes:e.minutes,items:e.tasks.length,make:()=>activityFromExercise(e)}));
}
