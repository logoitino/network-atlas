/* Built-in Feedback & Bug Reporter store, screenshot attachment helpers, Slack #network-atlas-feedback formatting, and search/filter.
   Sandboxed-iframe safe (localStorage with in-memory fallback + QuotaExceededError protection) and zero-PII diagnostics. */
import {useSyncExternalStore} from 'react';
import type {Board} from '../board.ts';
import {serializeBoardForHumans} from '../export/index.ts';
import {isPersistentStorageAvailable} from './projects.ts';

export type FeedbackCategory='bug'|'cli'|'3d'|'exercise'|'feature';
export type FeedbackSeverity='blocker'|'annoying'|'polish';

export const SLACK_FEEDBACK_CHANNEL='#network-atlas-feedback';
export const SLACK_FEEDBACK_CHANNEL_ID='C0CSYB7JR5G';
export const SLACK_FEEDBACK_URL=`https://fb.enterprise.slack.com/archives/${SLACK_FEEDBACK_CHANNEL_ID}`;
export const FEEDBACK_FORM_ID='1zTLN0mhBJz4y4DtscqIEYCEWcPK0zRZYgnfCdT29Cjs';
export const FEEDBACK_FORM_URL='https://docs.google.com/forms/d/e/1FAIpQLSfZXqUsBlx0Ntt78kLpCNsQHMnuDGN4C8Zc-88s3yl6j9hXVw/viewform';
export const FEEDBACK_FORM_RESPONSES_URL=`https://docs.google.com/forms/d/${FEEDBACK_FORM_ID}/edit#responses`;
export const METAHUB_REPO_URL='https://metahub.internalmeta.com/seiuliian/network-atlas';

export const MAX_FEEDBACK_IMAGES=4;
export const MAX_IMAGE_BYTES=8*1024*1024;
const ALLOWED_IMAGE_MIME=new Set(['image/png','image/jpeg','image/webp','image/gif']);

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

export type FeedbackImage={
 id:string;
 name:string;
 mime:string;
 size:number;
 dataUrl:string;
 width?:number;
 height?:number;
};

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
 images?:FeedbackImage[];
 context:FeedbackContext;
};

const STORAGE_KEY='atlas.feedback.v1';
const MAX_ENTRIES=40;

const SAFE_IMG_DATA_URL=/^data:image\/(png|jpeg|webp|gif);base64,[a-z0-9+/=]+$/i;
function sanitizeImages(raw:unknown):FeedbackImage[]|undefined{
 if(!Array.isArray(raw))return undefined;
 const out=raw.filter((im):im is FeedbackImage=>Boolean(im&&typeof im==='object'&&typeof (im as FeedbackImage).id==='string'&&typeof (im as FeedbackImage).name==='string'&&typeof (im as FeedbackImage).mime==='string'&&typeof (im as FeedbackImage).size==='number'&&Number.isFinite((im as FeedbackImage).size)&&typeof (im as FeedbackImage).dataUrl==='string'&&SAFE_IMG_DATA_URL.test((im as FeedbackImage).dataUrl))).slice(0,MAX_FEEDBACK_IMAGES);
 return out.length?out:undefined;
}

function load():FeedbackEntry[]{
 try{
  if(typeof localStorage==='undefined')return [];
  const raw=localStorage.getItem(STORAGE_KEY);
  if(!raw)return [];
  const arr=JSON.parse(raw);
  if(!Array.isArray(arr))return [];
  return arr.filter((x):x is FeedbackEntry=>Boolean(x&&typeof x.id==='string'&&typeof x.title==='string'&&typeof x.createdAt==='number'))
   .map(x=>{const imgs=sanitizeImages(x.images);return {...x,severity:x.severity==='blocker'||x.severity==='annoying'||x.severity==='polish'?x.severity:'annoying',...(imgs?{images:imgs}:{images:undefined})};})
   .slice(0,MAX_ENTRIES);
 }catch{return [];}
}

let entries:FeedbackEntry[]=load();
const subs=new Set<()=>void>();
const emit=()=>{for(const fn of subs)fn();};

function persist(next:FeedbackEntry[]){
 entries=next.slice(0,MAX_ENTRIES);
 try{
  if(typeof localStorage!=='undefined'){
   try{
    localStorage.setItem(STORAGE_KEY,JSON.stringify(entries));
   }catch{
    /* QuotaExceededError with large screenshots: strip image payloads from older items in storage while keeping full session memory */
    const slim=entries.map((e,i)=>i===0?e:{...e,images:undefined});
    try{localStorage.setItem(STORAGE_KEY,JSON.stringify(slim));}
    catch{
     const textOnly=entries.map(e=>({...e,images:undefined}));
     try{localStorage.setItem(STORAGE_KEY,JSON.stringify(textOnly));}catch{/* ignore */}
    }
   }
  }
 }catch{/* sandboxed iframe */}
 emit();
}

export const listFeedback=():FeedbackEntry[]=>entries;
export function useFeedbackLog():FeedbackEntry[]{
 return useSyncExternalStore(fn=>{subs.add(fn);return()=>{subs.delete(fn);};},()=>entries,()=>entries);
}

export function validateFeedbackImage(file:{name:string;type:string;size:number}):string|null{
 const mime=(file.type||'').toLowerCase();
 if(!ALLOWED_IMAGE_MIME.has(mime))return `“${file.name||'file'}” is not a supported image (use PNG, JPEG, WebP, or GIF).`;
 if(file.size>MAX_IMAGE_BYTES)return `“${file.name||'image'}” exceeds the 8 MB screenshot limit.`;
 return null;
}

export function formatBytes(bytes:number):string{
 if(bytes<1024)return `${bytes} B`;
 if(bytes<1024*1024)return `${Math.round(bytes/1024)} KB`;
 return `${(bytes/(1024*1024)).toFixed(1)} MB`;
}

const EXT_FOR_MIME:Record<string,string>={'image/png':'png','image/jpeg':'jpg','image/webp':'webp','image/gif':'gif'};

/** Reads an uploaded or pasted image File into a compact FeedbackImage (resizing >1600px screenshots on canvas when possible). */
export async function readImageAttachment(file:File):Promise<FeedbackImage>{
 const err=validateFeedbackImage(file);
 if(err)throw new Error(err);
 const mime=(file.type||'').toLowerCase();
 const ext=EXT_FOR_MIME[mime]??'png';
 const safeName=(file.name&&file.name.trim())||`screenshot-${Date.now().toString(36)}.${ext}`;
 const rawUrl=await new Promise<string>((resolve,reject)=>{
  const r=new FileReader();
  r.onload=()=>resolve(String(r.result??''));
  r.onerror=()=>reject(new Error(`Could not read ${safeName}.`));
  r.readAsDataURL(file);
 });
 const id=`img-${Date.now().toString(36)}-${Math.random().toString(36).slice(2,6)}`;
 if(mime==='image/gif'||typeof document==='undefined'||typeof Image==='undefined'){
  return {id,name:safeName,mime,size:file.size,dataUrl:rawUrl};
 }
 try{
  const img=await new Promise<HTMLImageElement>((resolve,reject)=>{
   const el=new Image();
   el.onload=()=>resolve(el);
   el.onerror=()=>reject(new Error('decode failed'));
   el.src=rawUrl;
  });
  const maxDim=1600;
  const scale=Math.min(1,maxDim/Math.max(img.naturalWidth||1,img.naturalHeight||1));
  const w=Math.max(1,Math.round((img.naturalWidth||1)*scale));
  const h=Math.max(1,Math.round((img.naturalHeight||1)*scale));
  if(scale===1&&file.size<=900*1024){
   return {id,name:safeName,mime,size:file.size,dataUrl:rawUrl,width:w,height:h};
  }
  const c=document.createElement('canvas');c.width=w;c.height=h;
  const ctx=c.getContext('2d');
  if(!ctx)return {id,name:safeName,mime,size:file.size,dataUrl:rawUrl,width:w,height:h};
  ctx.drawImage(img,0,0,w,h);
  const outMime=mime==='image/png'&&file.size<=1_500_000?'image/png':'image/jpeg';
  const outUrl=c.toDataURL(outMime,outMime==='image/jpeg'?0.86:undefined);
  const approxSize=Math.round((outUrl.length*3)/4);
  const outName=outMime==='image/jpeg'&&/\.(png|webp)$/i.test(safeName)?safeName.replace(/\.(png|webp)$/i,'.jpg'):safeName;
  return {id,name:outName,mime:outMime,size:approxSize,dataUrl:outUrl,width:w,height:h};
 }catch{
  return {id,name:safeName,mime,size:file.size,dataUrl:rawUrl};
 }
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

export function saveFeedback(input:{category:FeedbackCategory;severity?:FeedbackSeverity;title:string;details:string;steps?:string;expected?:string;images?:FeedbackImage[];context:FeedbackContext;now?:number}):FeedbackEntry{
 const title=input.title.trim();
 const details=input.details.trim();
 if(!title)throw new Error('Please add a short summary before submitting.');
 if(!details)throw new Error('Please describe what happened or what you would like improved.');
 const now=input.now??Date.now();
 const imgs=(input.images??[]).slice(0,MAX_FEEDBACK_IMAGES);
 const entry:FeedbackEntry={
  id:`fb-${now.toString(36)}-${Math.random().toString(36).slice(2,6)}`,
  createdAt:now,
  category:input.category,
  severity:input.severity??(input.category==='feature'?'polish':'annoying'),
  title,
  details,
  ...(input.steps?.trim()?{steps:input.steps.trim()}:{}),
  ...(input.expected?.trim()?{expected:input.expected.trim()}:{}),
  ...(imgs.length?{images:imgs}:{}),
  context:input.context,
 };
 persist([entry,...entries]);
 return entry;
}

export function deleteFeedback(id:string){persist(entries.filter(x=>x.id!==id));}
export function clearFeedback(){persist([]);}

export function filterFeedback(list:readonly FeedbackEntry[],opts:{category?:FeedbackCategory|'all';severity?:FeedbackSeverity|'all';query?:string}={}):FeedbackEntry[]{
 const q=(opts.query??'').trim().toLowerCase();
 return list.filter(e=>{
  if(opts.category&&opts.category!=='all'&&e.category!==opts.category)return false;
  if(opts.severity&&opts.severity!=='all'&&e.severity!==opts.severity)return false;
  if(q&&!e.title.toLowerCase().includes(q)&&!e.details.toLowerCase().includes(q)&&!(e.context.selectedModel??'').toLowerCase().includes(q))return false;
  return true;
 });
}

export function formatFeedbackMarkdown(entry:FeedbackEntry):string{
 const cat=FEEDBACK_CATEGORIES.find(c=>c.id===entry.category)?.label??entry.category;
 const sev=FEEDBACK_SEVERITIES.find(s=>s.id===entry.severity)?.label??entry.severity;
 const c=entry.context;
 const lines=[
  `## [Network Atlas · ${cat} · ${sev}] ${entry.title}`,
  '',
  `**Logged:** ${new Date(entry.createdAt).toISOString()}  `,
  `**ID:** \`${entry.id}\`  `,
  `**Slack channel:** ${SLACK_FEEDBACK_CHANNEL}`,
  '',
  '### Details',
  entry.details,
  ...(entry.steps?['','### Steps to reproduce',entry.steps]:[]),
  ...(entry.expected?['','### Expected behavior',entry.expected]:[]),
  ...(entry.images?.length?['',`### Screenshots attached (${entry.images.length})`,...entry.images.map(im=>`- \`${im.name}\` (${formatBytes(im.size)}${im.width&&im.height?`, ${im.width}×${im.height}`:''})`)]:[]),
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

/** Crisp Slack mrkdwn ready to paste straight into #network-atlas-feedback. */
export function formatFeedbackSlackText(entry:FeedbackEntry):string{
 const cat=FEEDBACK_CATEGORIES.find(c=>c.id===entry.category)?.label??entry.category;
 const sev=FEEDBACK_SEVERITIES.find(s=>s.id===entry.severity)?.label??entry.severity;
 const c=entry.context;
 const lines=[
  `*[Network Atlas · ${cat} · ${sev}]* ${entry.title}`,
  '',
  entry.details,
  ...(entry.steps?['','*Steps to reproduce:*',entry.steps]:[]),
  ...(entry.expected?['',`*Expected:* ${entry.expected}`]:[]),
  ...(entry.images?.length?['',`*Screenshots (${entry.images.length}):* ${entry.images.map(im=>`\`${im.name}\``).join(', ')} _(drop image files into this message)_`]:[]),
  '',
  `_Diagnostics:_ workspace \`${c.workspace}\` · level \`${c.level}\` · ${c.devices} dev / ${c.cables} links${c.selectedDevice?` · selected \`${c.selectedDevice}\`${c.selectedModel?` (\`${c.selectedModel}\`)`:''}`:''} · \`${c.storage}\`${c.viewport?` · ${c.viewport}`:''}`,
  ...(c.recentActions?.length?[`_Recent events:_ ${c.recentActions.slice(0,3).join(' → ')}`]:[]),
 ];
 return lines.join('\n');
}

export function formatFeedbackDigestMarkdown(list:readonly FeedbackEntry[]):string{
 const hdr=[
  `# Network Atlas Feedback Digest (${list.length} report${list.length===1?'':'s'})`,
  `Channel: ${SLACK_FEEDBACK_CHANNEL} (${SLACK_FEEDBACK_URL})`,
  `Exported: ${new Date().toISOString()}`,
  '',
 ];
 return [...hdr,...list.map(formatFeedbackMarkdown)].join('\n\n---\n\n');
}

export function downloadFeedbackImage(img:FeedbackImage){
 const a=document.createElement('a');
 a.href=img.dataUrl;
 a.download=img.name||'screenshot.png';
 document.body.appendChild(a);a.click();a.remove();
}

export function downloadFeedbackFile(entry:FeedbackEntry,opts:{includeBoard?:Board;format?:'md'|'json'}={}){
 const fmt=opts.format??(opts.includeBoard?'json':'md');
 const slug=entry.title.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,40)||'report';
 const fileName=`network-atlas-feedback-${slug}.${fmt}`;
 const content=fmt==='md'
  ?formatFeedbackMarkdown(entry)
  :JSON.stringify({format:'network-atlas-feedback',version:1,channel:SLACK_FEEDBACK_CHANNEL,entry,...(opts.includeBoard?{board:JSON.parse(serializeBoardForHumans(opts.includeBoard,2))}:{})},null,2);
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
