/* v40 first-day experience: who the learner is (start screen), how much of the app they see (progressive disclosure),
   where they are on the progression ladder and how far the guided first run got. One small persisted store that both the
   workspace shell (main.tsx) and the builder read; nothing here renders. */
import {useSyncExternalStore} from 'react';

export type Experience='new'|'some'|'engineer';
/** basic: the essentials (build, cable, configure, ping) · more: + simulation, analysis, labs, Data Center · all: everything */
export type Tier='basic'|'more'|'all';
export type RungId='app'|'dayone'|'home'|'small-business'|'commercial'|'enterprise'|'data-center';
export type OnboardingState={experience?:Experience;tier:Tier;
 /** the guided first run: current step, finished, or skipped */firstRun?:{step:number;done?:boolean;skipped?:boolean};
 /** rungs finished on the ladder */done:RungId[];
 /** the ladder card is folded to its pill */ladderFolded?:boolean};

const KEY='atlas.onboarding.v1';
const DEFAULT:OnboardingState={tier:'all',done:[]}; // people who never saw the start screen keep the whole app
function load():OnboardingState{try{const j=JSON.parse(localStorage.getItem(KEY)??'null');if(j&&typeof j==='object'){const t=j.tier==='basic'||j.tier==='more'||j.tier==='all'?j.tier:'all';
 return {...DEFAULT,...j,tier:t,done:Array.isArray(j.done)?j.done.filter((x:unknown)=>typeof x==='string'):[]};}}catch{/* private mode */}return DEFAULT;}
let state:OnboardingState=typeof localStorage==='undefined'?DEFAULT:load();
const subs=new Set<()=>void>();
function set(next:OnboardingState){state=next;try{localStorage.setItem(KEY,JSON.stringify(next));}catch{/* private mode */}for(const f of subs)f();}
export const onboarding=()=>state;
export function useOnboarding():OnboardingState{return useSyncExternalStore(f=>{subs.add(f);return()=>{subs.delete(f);};},()=>state,()=>state);}

/** The start screen's answer: sets the tier, the learning level and (for newcomers) starts the guided first run. */
export function chooseExperience(e:Experience){
 set({...state,experience:e,tier:e==='new'?'basic':e==='some'?'more':'all',firstRun:e==='engineer'?state.firstRun:{step:0},done:state.done});
 try{localStorage.setItem('network-atlas-level',e==='new'?'beginner':e==='some'?'intermediate':'expert');}catch{/* private mode */}
}
export const LEVEL_OF:Record<Experience,'beginner'|'intermediate'|'expert'>={new:'beginner',some:'intermediate',engineer:'expert'};
export function setTier(t:Tier){set({...state,tier:t});}
export function setFirstRunStep(step:number){set({...state,firstRun:{...(state.firstRun??{step:0}),step}});}
export function finishFirstRun(skipped=false){set({...state,firstRun:{step:FIRST_RUN_STEPS.length,done:true,skipped},done:[...new Set([...state.done,'app' as RungId])],tier:state.tier==='basic'?'more':state.tier});}
export function restartFirstRun(){set({...state,firstRun:{step:0}});}
export function markRung(id:RungId){if(state.done.includes(id))return;const done=[...state.done,id];
 // more of the app unlocks as the learner climbs: the app basics → more tools; a small business build → everything
 const tier:Tier=state.tier==='all'||done.includes('small-business')?'all':done.includes('app')?'more':state.tier;set({...state,done,tier});}
export function setLadderFolded(v:boolean){set({...state,ladderFolded:v});}
export function resetOnboarding(){set({tier:'basic',done:[]});}

/** The guided first run teaches the app by doing: each step is checked against what the learner actually did. */
export type FirstRunCtx={devices:number;endpoints:number;cables:number;configOpen:boolean;pinged:boolean;trayOpen:boolean};
export const FIRST_RUN_STEPS:{id:string;title:string;body:string;target?:string;done:(c:FirstRunCtx,start:FirstRunCtx)=>boolean}[]=[
 {id:'tray',title:'This is the device tray',body:'Every switch, router, server and PC lives down here, grouped by kind. Scroll it sideways to see more.',target:'.device-tray',done:()=>true},
 {id:'drag-switch',title:'Drag a switch onto the map',body:'Press on a switch tile and drag it into the big empty area — or just tap it to drop it in the middle.',target:'.device-tray .dtray-tile',done:(c,s)=>c.devices>s.devices},
 {id:'drag-pc',title:'Now add a computer',body:'Open “End devices” in the tray and add a PC or laptop the same way.',target:'.device-tray .tray-cats',done:(c)=>c.endpoints>0&&c.devices>=2},
 {id:'cable',title:'Connect them with a cable',body:'Open “Connections” in the tray, pick a copper cable, then drag from a port dot on the PC to a port dot on the switch.',target:'.device-tray .tray-cats',done:(c,s)=>c.cables>s.cables},
 {id:'configure',title:'Open Configure',body:'Click the switch, then “Configure” in the bar that appears. This is where every setting lives — you can type commands too.',target:'.map-stage [data-device]',done:(c)=>c.configOpen},
 {id:'ping',title:'Send a ping',body:'Right-click the PC (or long-press it) and choose “Ping from here to”. A reply means your first network works.',target:'.map-stage [data-device]',done:(c)=>c.pinged},
];

/** The progression ladder: what the rungs are, which is next, and the Builder action that starts each. */
export const LADDER:{id:RungId;title:string;sub:string}[]=[
 {id:'app',title:'Learn the app',sub:'Drag, cable, configure, ping — 3 minutes'},
 {id:'dayone',title:'Day-one lessons',sub:'What a network is, addresses, switches vs routers'},
 {id:'home',title:'Home network',sub:'Career level 1'},
 {id:'small-business',title:'Small business',sub:'Career level 2 — VLANs and a firewall'},
 {id:'commercial',title:'Commercial building',sub:'Career level 3'},
 {id:'enterprise',title:'Enterprise campus',sub:'Career level 4'},
 {id:'data-center',title:'Data center',sub:'Career level 5'},
];
export function nextRung(s:OnboardingState=state):typeof LADDER[number]|undefined{return LADDER.find(r=>!s.done.includes(r.id));}

/* ─── progressive disclosure: what each tier shows ─── */
const MENUS:Record<Tier,string[]|null>={basic:['File','Edit','View','Learn'],more:['File','Edit','View','Insert','Simulate','Analyze','Learn','Labs'],all:null};
export const menuShown=(t:Tier,label:string)=>{const m=MENUS[t];return !m||m.includes(label);};
const TRAY:Record<Tier,string[]|null>={basic:['switch','router','end','wireless','cables'],more:['switch','router','end','wireless','security','server','cabling','cables','labs'],all:null};
/** Tray category ids (DeviceTray) shown at a tier; null = all. */
export const trayAllowed=(t:Tier)=>TRAY[t];
export const workspaceShown=(t:Tier,id:string)=>t==='all'||(t==='more'?id!=='world':id==='network'||id==='career'||id==='exercises');
