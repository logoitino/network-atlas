/* Only traverse entries this instance created. No board, notes or answers in browser history. */
import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {loadActiveExam} from '../learn/examState.ts';
import {classifyRouteTransition} from './transitionMeta.ts';
import {withViewTransition} from './viewTransition.ts';
import type {Phase} from '../ui/studio/studioData.ts';

export const LABS=[['career','Career path'],['network','Network Builder'],['datacenter','Data Center'],['world','World'],['studio','Project Studio'],['plans','Plans'],['exams','Exam Center'],['arcade','Memory Arcade'],['optics','Optics & Fiber'],['visuals','Visual Lab'],['exercises','Guided exercises'],['guided','Classic lab']] as const;
export type LabPage=(typeof LABS)[number][0];
export const LEARN={path:'Learning path',protolab:'Protocol Lab',academy:'Troubleshooting Academy',handbook:'Field Handbook',drills:'Skill drills',coach:'Ask Network Atlas',ccna:'CCNA study plan'};
export type Panel=keyof typeof LEARN;
export type Route=LabPage|'start'|'exams/run'|`studio/${Phase}`|`network/${Panel}`;
export function workspace(route:Route):LabPage|'start'{return route.split('/')[0] as LabPage|'start';}
export function routeLabel(r:Route){
 if(r==='start')return 'Home';
 if(r.startsWith('network/'))return LEARN[r.slice(8) as Panel];
 if(r==='exams/run')return 'Exam in progress';
 if(r.startsWith('studio/'))return `Studio · ${r[7].toUpperCase()}${r.slice(8)}`;
 return LABS.find(([id])=>id===r)?.[1]??'Network Builder';
}
function parse(hash:string):Route|undefined{
 const key=hash.slice(1);
 if(key.startsWith('network/')&&Object.hasOwn(LEARN,key.slice(8)))return key as Route;
 if(key==='exams/run'||key==='start'||/^studio\/(plan|design|materials|build|execute|handover)$/.test(key)||LABS.some(([id])=>id===key))return key as Route;
}
type Entry={route:Route;page:LabPage;key:number;scroll:number;examId?:string};
function available(entry:Entry){return entry.route!=='exams/run'||Boolean(entry.examId&&entry.examId===loadActiveExam()?.id);}
export function useWorkspaceHistory(initialPage:LabPage,initialStart:boolean){
 const [boot]=useState(()=>{
  let route:Route=initialStart?'start':initialPage;
  try{route=parse(location.hash)??route;}catch{/* restricted frame */}
  const dest=workspace(route);
  const examId=loadActiveExam()?.id;
  if(route==='exams/run'&&!examId)route='exams';
  return {route,page:dest==='start'?initialPage:dest,key:0,scroll:0,examId};
 });
 const [entry,setEntry]=useState<Entry>(boot);
 const stack=useRef<Entry[]>([boot]),cursor=useRef(0),sequence=useRef(0),native=useRef(true);
 const [token]=useState(()=>Math.random().toString(36).slice(2));
 const current=()=>stack.current[cursor.current];
 const stamp=(e:Entry)=>({atlas:token,key:e.key});
 function display(next:Entry,fromRoute:Route,delta:-1|0|1=0){
  const commit=()=>{if(current()===next)setEntry(next);};
  if(next.page===entry.page&&next.route!=='start'&&entry.route!=='start'&&(next.page==='exams'||next.page==='network'))commit();
  else{const meta=classifyRouteTransition(fromRoute,next.route,delta);void withViewTransition(commit,{kind:meta.kind,dir:meta.dir});}
 }
 function visit(route:Route,external=false,replace=false){
  const from=current();if(!external&&from.route===route)return;
  // Closing an overlay or pausing an exam returns to its origin, not a second copy of it.
  if(replace&&stack.current[cursor.current-1]?.route===route){move(-1);return;}
  from.scroll=window.scrollY;
  const dest=workspace(route);
  const next={route,page:dest==='start'?from.page:dest,key:++sequence.current,scroll:0,examId:route==='exams/run'?loadActiveExam()?.id:undefined};
  if(replace)stack.current[cursor.current]=next;
  else{stack.current.splice(++cursor.current,Infinity,next);if(stack.current.length>80){stack.current.shift();cursor.current--;}}
  // Relative # URLs in srcdoc resolve against the embedding page. Use the frame's own URL instead.
  if(native.current)try{
   if(external)history.replaceState({...history.state,...stamp(next)},'');
   else history[replace?'replaceState':'pushState']({...history.state,...stamp(next)},'',location.href.split('#')[0]+'#'+route);
  }catch{native.current=false;}
  display(next,from.route,0);
 }
 function adjacent(delta:-1|1){
  let i=cursor.current+delta;
  while(stack.current[i]&&!available(stack.current[i]))i+=delta;
  return i;
 }
 const moving=useRef(false);
 function move(delta:-1|1){
  if(moving.current)return; // one close can be requested by both a guide and its launch action
  const from=current(),index=adjacent(delta),next=stack.current[index];if(!next)return;
  if(native.current)try{
   if(history.state?.atlas===token&&history.state.key===from.key){moving.current=true;history.go(index-cursor.current);return;}
  }catch{moving.current=false;}
  native.current=false;from.scroll=window.scrollY;cursor.current=index;display(next,from.route,delta);
 }
 const sync=useRef(()=>{});
 sync.current=()=>{
  moving.current=false;
  let hash:string,mark;try{hash=location.hash;mark=history.state;}catch{return;}
  const i=mark?.atlas===token?stack.current.findIndex(e=>e.key===mark.key):-1;
  if(i>=0){if(i!==cursor.current){const from=current(),delta:-1|1=i<cursor.current?-1:1;from.scroll=window.scrollY;cursor.current=i;
   if(!available(current())){current().route='exams';try{history.replaceState(mark,'',location.href.split('#')[0]+'#exams');}catch{/* restricted frame */}}
   display(current(),from.route,delta);}return;}
  // Builder, deep links and the viewer may also navigate by writing a fragment directly.
  const route=parse(hash);if(route)visit(route,true);
 };
 useLayoutEffect(()=>{
  let restoration:ScrollRestoration|undefined;
  try{history.replaceState({...history.state,...stamp(boot)},'');restoration=history.scrollRestoration;history.scrollRestoration='manual';}catch{native.current=false;}
  const update=()=>sync.current();window.addEventListener('popstate',update);window.addEventListener('hashchange',update);
  return()=>{window.removeEventListener('popstate',update);window.removeEventListener('hashchange',update);try{if(restoration)history.scrollRestoration=restoration;}catch{/* restricted frame */}};
 },[]);
 useLayoutEffect(()=>{window.scrollTo(0,entry.scroll);},[entry]);
 useEffect(()=>{const open=()=>visit('start');window.addEventListener('atlas:open-start',open);return()=>window.removeEventListener('atlas:open-start',open);},[entry]);
 return {entry,visit,move,previous:stack.current[adjacent(-1)]?.route,next:stack.current[adjacent(1)]?.route};
}
