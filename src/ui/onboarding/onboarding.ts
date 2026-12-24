/* v40 first-day experience: who the learner is (start screen), how much of the app they see (progressive disclosure),
   where they are on the progression ladder and how far the guided first run got. One small persisted store that both the
   workspace shell (main.tsx) and the builder read; nothing here renders. */
import {useSyncExternalStore} from 'react';

export type Experience='new'|'some'|'engineer';
/** basic: the essentials (build, cable, configure, ping) · more: + simulation, analysis, labs, Data Center · all: everything */
export type Tier='basic'|'more'|'all';
export type OnboardingState={experience?:Experience;tier:Tier;
 /** the guided first run: current step, finished, or skipped */firstRun?:{step:number;done?:boolean;skipped?:boolean};
 /** a start the builder should run once it mounts (the start screen's "I'm new" door → Day one, lesson 1) */pending?:'dayone';
 /** the next-step card is folded to its pill */ladderFolded?:boolean};

const KEY='atlas.onboarding.v1';
const DEFAULT:OnboardingState={tier:'all'}; // people who never saw the start screen keep the whole app
function load():OnboardingState{try{const j=JSON.parse(localStorage.getItem(KEY)??'null');if(j&&typeof j==='object'){const t=j.tier==='basic'||j.tier==='more'||j.tier==='all'?j.tier:'all';
 return {...DEFAULT,...j,tier:t};}}catch{/* private mode */}return DEFAULT;}
let state:OnboardingState=(()=>{try{return typeof localStorage==='undefined'?DEFAULT:load();}catch{return DEFAULT;}})();
const subs=new Set<()=>void>();
function set(next:OnboardingState){state=next;try{localStorage.setItem(KEY,JSON.stringify(next));}catch{/* private mode */}for(const f of subs)f();}
export const onboarding=()=>state;
export function useOnboarding():OnboardingState{return useSyncExternalStore(f=>{subs.add(f);return()=>{subs.delete(f);};},()=>state,()=>state);}

/** The start screen's answer: sets the tier and the learning level. Newcomers go straight into Day one (learn's lessons,
    run in the guide panel); "I know some" gets the short app first run; engineers get everything. */
export function chooseExperience(e:Experience){
 set({...state,experience:e,tier:e==='new'?'basic':e==='some'?'more':'all',firstRun:e==='some'?{step:0}:state.firstRun,pending:e==='new'?'dayone':undefined});
 try{localStorage.setItem('network-atlas-level',e==='new'?'beginner':e==='some'?'intermediate':'expert');}catch{/* private mode */}
}
export const LEVEL_OF:Record<Experience,'beginner'|'intermediate'|'expert'>={new:'beginner',some:'intermediate',engineer:'expert'};
export function setTier(t:Tier){if(state.tier!==t)set({...state,tier:t});}
export function clearPending(){if(state.pending)set({...state,pending:undefined});}
export function setFirstRunStep(step:number){set({...state,firstRun:{...(state.firstRun??{step:0}),step}});}
export function finishFirstRun(skipped=false){set({...state,firstRun:{step:FIRST_RUN_STEPS.length,done:true,skipped},tier:state.tier==='basic'?'more':state.tier,ladderFolded:false});}
export function restartFirstRun(){set({...state,firstRun:{step:0}});}
/** More of the app unlocks as the learner climbs learn's ladder: Day one (or the app first run) → more tools; the small
    business level → everything. Never takes tools away. */
export function syncTier(done:Set<string>,dayOneTotal:number){
 if(state.tier==='all')return;const d1=[...done].filter(x=>x.startsWith('dayone:')).length;
 const want:Tier=done.has('career:small-business')?'all':(d1>=dayOneTotal&&dayOneTotal>0)||state.firstRun?.done?'more':state.tier;
 if(want!==state.tier&&(want==='all'||state.tier==='basic'))set({...state,tier:want,ladderFolded:false});
}
export function setLadderFolded(v:boolean){if((state.ladderFolded??true)===v)return;set({...state,ladderFolded:v});}

/** The guided first run teaches the app by doing: each step is checked against what the learner actually did. */
export type FirstRunCtx={devices:number;endpoints:number;cables:number;configOpen:boolean;pinged:boolean;trayOpen:boolean;/** endpoints with an IP address */addressed:number};
export const FIRST_RUN_STEPS:{id:string;title:string;body:string;target?:string;/** a "do it for me" button for this step */assist?:string;done:(c:FirstRunCtx,start:FirstRunCtx)=>boolean}[]=[
 {id:'tray',title:'This is the device tray',body:'Every switch, router, server and PC lives down here, grouped by kind. Scroll it sideways to see more.',target:'.device-tray',done:()=>true},
 {id:'drag-switch',title:'Drag a switch onto the map',body:'Press on a switch tile and drag it into the big empty area — or just tap it to drop it in the middle.',target:'.device-tray .dtray-tile',done:(c,s)=>c.devices>s.devices},
 {id:'drag-pc',title:'Now add two computers',body:'Open “End devices” in the tray and add two PCs or laptops the same way. A network needs at least two things to talk.',target:'.device-tray .tray-cats',done:(c)=>c.endpoints>=2},
 {id:'cable',title:'Connect them with cables',body:'Drag from a port dot on each computer to a port dot on the switch — the right cable is picked for you. The ports light up when they are compatible.',target:'.map-stage [data-device]',done:(c)=>c.cables>=2},
 {id:'configure',title:'Give each computer an address',body:'Click a computer, then “Configure”. Set IP 192.168.1.10 and mask 255.255.255.0 on the first and 192.168.1.11 on the second — addresses are how devices find each other.',target:'.map-stage [data-device]',assist:'Fill them in for me',done:(c)=>c.addressed>=2},
 {id:'ping',title:'Send a ping',body:'Right-click a computer (or long-press it) and choose “Ping from here to” the other one. A reply means your first network works.',target:'.map-stage [data-device]',done:(c)=>c.pinged},
];

/* ─── progressive disclosure: what each tier shows ─── */
const MENUS:Record<Tier,string[]|null>={basic:['File','Edit','View','Learn'],more:['File','Edit','View','Insert','Simulate','Analyze','Learn','Labs'],all:null};
export const menuShown=(t:Tier,label:string)=>{const m=MENUS[t];return !m||m.includes(label);};
const TRAY:Record<Tier,string[]|null>={basic:['switch','router','end','wireless','cables'],more:['switch','router','end','wireless','security','server','cabling','cables','modules','labs'],all:null};
/** Tray category ids (DeviceTray) shown at a tier; null = all. */
export const trayAllowed=(t:Tier)=>TRAY[t];
export const workspaceShown=(t:Tier,id:string)=>t==='all'||t==='more'||id==='network'||id==='career'||id==='exercises'; /* v49: "I know some" sees every workspace (World included); only the first-day tier is kept to the Network Builder */ /* v46: Project Studio shows from "I know some" up; beginners reach it from File ▸ New project… */
