/* Project save/load (.atlas.json), active-project dirty tracking, and Recent Projects store.
   Works both in standard browsers (localStorage persistence) AND inside sandboxed iframes like Meta Artifacts
   (in-memory session tracking + native file download/open via .atlas.json without ever throwing SecurityError). */
import {useSyncExternalStore} from 'react';
import {parseBoard,type Board} from '../board.ts';
import {serializeBoardForHumans} from '../export/index.ts';

export type RecentProject={
 id:string;
 name:string;
 notes?:string;
 savedAt:number;
 devices:number;
 cables:number;
 sites:number;
 level?:string;
 boardJson:string;
};

export type ProjectFileEnvelope={
 format:'network-atlas-project';
 version:1;
 name:string;
 notes?:string;
 savedAt:string;
 level?:string;
 board:unknown;
};

export type ActiveProjectState={
 id?:string;
 name:string;
 notes?:string;
 dirty:boolean;
};

export type OpenProjectRequest=
 |{kind:'recent';id:string}
 |{kind:'board';name:string;notes?:string;board:Board;id?:string}
 |{kind:'lab';labId:string;name:string}
 |{kind:'blank';name:string}
 |{kind:'dialog'};

const STORAGE_KEY='atlas.recent-projects.v1';
const MAX_RECENT=12;

export function isPersistentStorageAvailable():boolean{
 try{
  if(typeof localStorage==='undefined')return false;
  const probe='__atlas_probe__';
  localStorage.setItem(probe,'1');
  localStorage.removeItem(probe);
  return true;
 }catch{return false;}
}

function loadFromStorage():RecentProject[]{
 try{
  if(typeof localStorage==='undefined')return [];
  const raw=localStorage.getItem(STORAGE_KEY);
  if(!raw)return [];
  const arr=JSON.parse(raw);
  if(!Array.isArray(arr))return [];
  return arr.filter((x):x is RecentProject=>Boolean(x&&typeof x.id==='string'&&typeof x.name==='string'&&typeof x.boardJson==='string'&&typeof x.savedAt==='number')).slice(0,MAX_RECENT);
 }catch{return [];}
}

let projects:RecentProject[]=loadFromStorage();
const subs=new Set<()=>void>();
const emit=()=>{for(const fn of subs)fn();};

function persist(next:RecentProject[]){
 projects=next.slice(0,MAX_RECENT);
 try{
  if(typeof localStorage!=='undefined'){
   let keep=projects;
   while(keep.length>=0){
    try{localStorage.setItem(STORAGE_KEY,JSON.stringify(keep));break;}
    catch{if(keep.length<=1)break;keep=keep.slice(0,-1);}
   }
  }
 }catch{/* sandboxed iframe or private browsing: keep in-memory list */}
 emit();
}

export const listRecentProjects=():RecentProject[]=>projects;
export const getRecentProject=(id:string):RecentProject|undefined=>projects.find(p=>p.id===id);
export function useRecentProjects():RecentProject[]{
 return useSyncExternalStore(fn=>{subs.add(fn);return()=>{subs.delete(fn);};},()=>projects,()=>projects);
}

/* ─── active project indicator (Builder → top workspace bar) ─── */
let activeProj:ActiveProjectState={name:'My Network',dirty:false};
const activeSubs=new Set<()=>void>();
export function setActiveProject(next:ActiveProjectState){
 if(activeProj.id===next.id&&activeProj.name===next.name&&activeProj.notes===next.notes&&activeProj.dirty===next.dirty)return;
 activeProj=next;
 for(const fn of activeSubs)fn();
}
export const getActiveProject=():ActiveProjectState=>activeProj;
export function useActiveProject():ActiveProjectState{
 return useSyncExternalStore(fn=>{activeSubs.add(fn);return()=>{activeSubs.delete(fn);};},()=>activeProj,()=>activeProj);
}

export function slugFileName(name:string):string{
 const clean=name.trim().toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'');
 return `${clean||'network-atlas-project'}.atlas.json`;
}

export function formatRelativeTime(ts:number,now=Date.now()):string{
 const s=Math.max(0,Math.round((now-ts)/1000));
 if(s<60)return 'just now';
 if(s<3600)return `${Math.floor(s/60)}m ago`;
 if(s<86400)return `${Math.floor(s/3600)}h ago`;
 return `${Math.floor(s/86400)}d ago`;
}

export function filterRecentProjects(list:readonly RecentProject[],query:string):RecentProject[]{
 const q=query.trim().toLowerCase();
 if(!q)return [...list];
 return list.filter(p=>p.name.toLowerCase().includes(q)||(p.notes??'').toLowerCase().includes(q)||(p.level??'').toLowerCase().includes(q));
}

export function saveRecentProject(name:string,board:Board,opts:{id?:string;notes?:string;level?:string;now?:number;forceNew?:boolean}={}):RecentProject{
 const cleanName=name.trim()||'Untitled network';
 const cleanNotes=opts.notes?.trim()||undefined;
 const now=opts.now??Date.now();
 const boardJson=serializeBoardForHumans(board,2);
 const existing=opts.forceNew?undefined:(opts.id?projects.find(p=>p.id===opts.id):projects.find(p=>p.name.toLowerCase()===cleanName.toLowerCase()));
 const id=existing?.id??(opts.forceNew?undefined:opts.id)??`proj-${now.toString(36)}-${Math.random().toString(36).slice(2,6)}`;
 const entry:RecentProject={
  id,
  name:cleanName,
  ...(cleanNotes?{notes:cleanNotes}:{}),
  savedAt:now,
  devices:board.devices.length,
  cables:board.cables.length,
  sites:(board.sites??[]).length,
  ...(opts.level?{level:opts.level}:{}),
  boardJson,
 };
 persist([entry,...projects.filter(p=>p.id!==id)]);
 return entry;
}

export function renameRecentProject(id:string,name:string):RecentProject|undefined{
 const clean=name.trim();if(!clean)return undefined;
 const cur=projects.find(p=>p.id===id);if(!cur)return undefined;
 const updated={...cur,name:clean};
 persist(projects.map(p=>p.id===id?updated:p));
 if(activeProj.id===id)setActiveProject({...activeProj,name:clean});
 return updated;
}

export function deleteRecentProject(id:string){
 persist(projects.filter(p=>p.id!==id));
 if(activeProj.id===id)setActiveProject({name:'My Network',dirty:activeProj.dirty});
}

export function clearRecentProjectsForTest(){
 projects=[];
 activeProj={name:'My Network',dirty:false};
 try{if(typeof localStorage!=='undefined')localStorage.removeItem(STORAGE_KEY);}catch{/* */}
 emit();
 for(const fn of activeSubs)fn();
}

export function serializeProjectFile(name:string,board:Board,opts:{level?:string;notes?:string}|string|undefined=undefined):string{
 const cleanName=name.trim()||'Untitled network';
 const level=typeof opts==='string'?opts:opts?.level;
 const notes=typeof opts==='string'?undefined:opts?.notes?.trim()||undefined;
 const parsed=JSON.parse(serializeBoardForHumans(board,2));
 const env:ProjectFileEnvelope={
  format:'network-atlas-project',
  version:1,
  name:cleanName,
  ...(notes?{notes}:{}),
  savedAt:new Date().toISOString(),
  ...(level?{level}:{}),
  board:parsed,
 };
 return JSON.stringify(env,null,2);
}

/** Parses both wrapped `.atlas.json` project files AND legacy raw Network Atlas `Board` JSON layouts. */
export function parseProjectFile(text:string,fallbackFileName?:string):{name:string;notes?:string;board:Board;level?:string;savedAt?:string}{
 const fallback=(fallbackFileName??'Imported project').replace(/\.atlas\.json$/i,'').replace(/\.json$/i,'').trim()||'Imported project';
 let raw:unknown;
 try{raw=JSON.parse(text);}catch{throw new Error('This file is not valid JSON.');}
 if(raw&&typeof raw==='object'&&(raw as {format?:unknown}).format==='network-atlas-project'&&(raw as {board?:unknown}).board){
  const env=raw as Partial<ProjectFileEnvelope>;
  const board=parseBoard(JSON.stringify(env.board));
  const name=typeof env.name==='string'&&env.name.trim()?env.name.trim():fallback;
  const notes=typeof env.notes==='string'&&env.notes.trim()?env.notes.trim():undefined;
  return {name,...(notes?{notes}:{}),board,...(typeof env.level==='string'?{level:env.level}:{}),...(typeof env.savedAt==='string'?{savedAt:env.savedAt}:{})};
 }
 const board=parseBoard(text);
 return {name:fallback,board};
}

export function loadProjectBoard(entry:RecentProject):Board{
 return parseBoard(entry.boardJson);
}

/** Saves a `.atlas.json` file to disk. Uses the native Save File Picker when allowed, else triggers a browser download. */
export async function downloadProjectFile(name:string,board:Board,opts?:{level?:string;notes?:string}|string):Promise<'picker'|'download'|'cancelled'>{
 const fileName=slugFileName(name);
 const content=serializeProjectFile(name,board,opts);
 try{
  const w=window as unknown as {showSaveFilePicker?:(o:unknown)=>Promise<{createWritable:()=>Promise<{write:(s:string)=>Promise<void>;close:()=>Promise<void>}>}>};
  if(typeof w.showSaveFilePicker==='function'){
   const handle=await w.showSaveFilePicker({suggestedName:fileName,types:[{description:'Network Atlas Project',accept:{'application/json':['.atlas.json','.json']}}]});
   const stream=await handle.createWritable();
   await stream.write(content);
   await stream.close();
   return 'picker';
  }
 }catch(err){
  if(err&&typeof err==='object'&&(err as {name?:string}).name==='AbortError')return 'cancelled';
  /* sandboxed iframe or unsupported: fall through to anchor download */
 }
 const url=URL.createObjectURL(new Blob([content],{type:'application/json'}));
 const a=document.createElement('a');
 a.href=url;a.download=fileName;document.body.appendChild(a);a.click();a.remove();
 setTimeout(()=>URL.revokeObjectURL(url),1500);
 return 'download';
}

/* ─── cross-screen bridge (StartScreen / Workspace bar → Builder) ─── */
let pendingOpen:OpenProjectRequest|null=null;
const openSubs=new Set<(req:OpenProjectRequest)=>void>();
export function requestOpenProject(req:OpenProjectRequest){
 pendingOpen=req;
 for(const fn of openSubs)fn(req);
}
export function consumeOpenProject():OpenProjectRequest|null{
 const r=pendingOpen;pendingOpen=null;return r;
}
export function subscribeOpenProject(fn:(req:OpenProjectRequest)=>void):()=>void{
 openSubs.add(fn);return()=>{openSubs.delete(fn);};
}
