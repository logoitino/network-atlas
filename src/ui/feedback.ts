/* Built-in Feedback & Bug Reporter store + structured diagnostic formatter.
   Sandboxed-iframe safe (localStorage with in-memory fallback) and zero-PII diagnostics. */
import {useSyncExternalStore} from 'react';
import type {Board} from '../board.ts';
import {serializeBoardForHumans} from '../export/index.ts';
import {isPersistentStorageAvailable} from './projects.ts';

export type FeedbackCategory='bug'|'cli'|'3d'|'exercise'|'feature';
export type FeedbackSeverity='blocker'|'annoying'|'polish';

export const FEEDBACK_CATEGORIES:{id:FeedbackCategory;label:string;placeholder:string}[]=[
 {id:'bug',label:'Bug / Glitch',placeholder:'e.g., Minimized panel overlapped the bottom dock after resizing'},
 {id:'cli',label:'Device CLI',placeholder:'e.g., show ip bgp neighbors on Arista 7050CX3 returned invalid input'},
 {id:'3d',label:'3D View / Camera',placeholder:'e.g., Clicking empty floor in 3D Data Center zoomed too far in'},
 {id:'exercise',label:'Exercise / Guide',placeholder:'e.g., Step 3 hint in OSPF lab could explain wildcard masks more clearly'},
 {id:'feature',label:'Feature Idea',placeholder:'e.g., Add a guided lab for BGP route-maps and local-preference'},
];

export const FEEDBACK_SEVERITIES:{id:FeedbackSeverity;label:string}[]=[
 {id:'blocker',label:'Blocker'},
 {id:'annoying',label:'Annoying'},
 {id:'polish',label:'Polish / Idea'},
];

export type FeedbackContext={
 workspace:string;
 level:string;
 devices:number;
 cables:number;
 sites:number;
 selectedDevice?:string;
 selectedModel?:string;
 recentActions?:string[];
 storage:'persistent'|'sandboxed';
 viewport?:string;
};

export type FeedbackEntry={
 id:string;
 createdAt:number;
 category:FeedbackCategory;
 severity:FeedbackSeverity;
 title:string;
 details:string;
 steps?:string;
 expected?:string;
 context:FeedbackContext;
};

export const METAHUB_REPO_URL='https://metahub.internalmeta.com/seiuliian/network-atlas';
const STORAGE_KEY='atlas.feedback.v1';
const MAX_ENTRIES=40;

function load():FeedbackEntry[]{
 try{
  if(typeof localStorage==='undefined')return [];
  const raw=localStorage.getItem(STORAGE_KEY);
  if(!raw)return [];
  const arr=JSON.parse(raw);
  if(!Array.isArray(arr))return [];
  return arr.filter((x):x is FeedbackEntry=>Boolean(x&&typeof x.id==='string'&&typeof x.title==='string'&&typeof x.createdAt==='number'))
   .map(x=>({...x,severity:x.severity==='blocker'||x.severity==='annoying'||x.severity==='polish'?x.severity:'annoying'}))
   .slice(0,MAX_ENTRIES);
 }catch{return [];}
}

let entries:FeedbackEntry[]=load();
const subs=new Set<()=>void>();
const emit=()=>{for(const fn of subs)fn();};

function persist(next:FeedbackEntry[]){
 entries=next.slice(0,MAX_ENTRIES);
 try{if(typeof localStorage!=='undefined')localStorage.setItem(STORAGE_KEY,JSON.stringify(entries));}catch{/* sandboxed */}
 emit();
}

export const listFeedback=():FeedbackEntry[]=>entries;
export function useFeedbackLog():FeedbackEntry[]{
 return useSyncExternalStore(fn=>{subs.add(fn);return()=>{subs.delete(fn);};},()=>entries,()=>entries);
}

export function buildFeedbackContext(partial:Partial<FeedbackContext>={}):FeedbackContext{
 const vp=typeof window!=='undefined'?`${window.innerWidth}×${window.innerHeight}`:undefined;
 const actions=(partial.recentActions??[]).map(s=>s.trim()).filter(Boolean).slice(0,5);
 return {
  workspace:partial.workspace??'network',
  level:partial.level??'all',
  devices:partial.devices??0,
  cables:partial.cables??0,
  sites:partial.sites??0,
  ...(partial.selectedDevice?{selectedDevice:partial.selectedDevice}:{}),
  ...(partial.selectedModel?{selectedModel:partial.selectedModel}:{}),
  ...(actions.length?{recentActions:actions}:{}),
  storage:partial.storage??(isPersistentStorageAvailable()?'persistent':'sandboxed'),
  ...(partial.viewport??vp?{viewport:partial.viewport??vp}:{}),
 };
}

export function saveFeedback(input:{category:FeedbackCategory;severity?:FeedbackSeverity;title:string;details:string;steps?:string;expected?:string;context:FeedbackContext;now?:number}):FeedbackEntry{
 const title=input.title.trim();
 const details=input.details.trim();
 if(!title)throw new Error('Please add a short summary before submitting.');
 if(!details)throw new Error('Please describe what happened or what you would like improved.');
 const now=input.now??Date.now();
 const entry:FeedbackEntry={
  id:`fb-${now.toString(36)}-${Math.random().toString(36).slice(2,6)}`,
  createdAt:now,
  category:input.category,
  severity:input.severity??(input.category==='feature'?'polish':'annoying'),
  title,
  details,
  ...(input.steps?.trim()?{steps:input.steps.trim()}:{}),
  ...(input.expected?.trim()?{expected:input.expected.trim()}:{}),
  context:input.context,
 };
 persist([entry,...entries]);
 return entry;
}

export function deleteFeedback(id:string){persist(entries.filter(x=>x.id!==id));}
export function clearFeedback(){persist([]);}

export function formatFeedbackMarkdown(entry:FeedbackEntry):string{
 const cat=FEEDBACK_CATEGORIES.find(c=>c.id===entry.category)?.label??entry.category;
 const sev=FEEDBACK_SEVERITIES.find(s=>s.id===entry.severity)?.label??entry.severity;
 const c=entry.context;
 const lines=[
  `## [Network Atlas · ${cat} · ${sev}] ${entry.title}`,
  '',
  `**Logged:** ${new Date(entry.createdAt).toISOString()}  `,
  `**ID:** \`${entry.id}\``,
  '',
  '### Details',
  entry.details,
  ...(entry.steps?['','### Steps to reproduce',entry.steps]:[]),
  ...(entry.expected?['','### Expected behavior',entry.expected]:[]),
  '',
  '### Diagnostics (auto-captured, no personal data)',
  `- Workspace: \`${c.workspace}\` · Level: \`${c.level}\``,
  `- Topology: ${c.devices} device(s), ${c.cables} cable(s), ${c.sites} site(s)`,
  ...(c.selectedDevice?[`- Selected device: \`${c.selectedDevice}\`${c.selectedModel?` (\`${c.selectedModel}\`)`:''}`]:[]),
  `- Storage: \`${c.storage}\`${c.viewport?` · Viewport: \`${c.viewport}\``:''}`,
  ...(c.recentActions?.length?['','- Recent in-app events:',...c.recentActions.map(a=>`  - ${a}`)]:[]),
 ];
 return lines.join('\n');
}

export function formatFeedbackDigestMarkdown(list:readonly FeedbackEntry[]):string{
 const hdr=[
  `# Network Atlas Feedback Digest (${list.length} report${list.length===1?'':'s'})`,
  `Exported: ${new Date().toISOString()}`,
  '',
 ];
 return [...hdr,...list.map(formatFeedbackMarkdown)].join('\n\n---\n\n');
}

export function downloadFeedbackFile(entry:FeedbackEntry,opts:{includeBoard?:Board;format?:'md'|'json'}={}){
 const fmt=opts.format??(opts.includeBoard?'json':'md');
 const slug=entry.title.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,40)||'report';
 const fileName=`network-atlas-feedback-${slug}.${fmt}`;
 const content=fmt==='md'
  ?formatFeedbackMarkdown(entry)
  :JSON.stringify({format:'network-atlas-feedback',version:1,entry,...(opts.includeBoard?{board:JSON.parse(serializeBoardForHumans(opts.includeBoard,2))}:{})},null,2);
 const url=URL.createObjectURL(new Blob([content],{type:fmt==='md'?'text/markdown':'application/json'}));
 const a=document.createElement('a');a.href=url;a.download=fileName;document.body.appendChild(a);a.click();a.remove();
 setTimeout(()=>URL.revokeObjectURL(url),1500);
}

export function downloadFeedbackDigest(list:readonly FeedbackEntry[]){
 if(!list.length)return;
 const content=formatFeedbackDigestMarkdown(list);
 const url=URL.createObjectURL(new Blob([content],{type:'text/markdown'}));
 const a=document.createElement('a');a.href=url;a.download=`network-atlas-feedback-digest-${new Date().toISOString().slice(0,10)}.md`;document.body.appendChild(a);a.click();a.remove();
 setTimeout(()=>URL.revokeObjectURL(url),1500);
}
