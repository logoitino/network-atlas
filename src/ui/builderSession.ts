import type {Board} from '../board.ts';
import type {MapFocus} from '../MapCards.tsx';
import type {Progress} from '../exercises/skills.ts';
import type {GuideMode,HowTo} from '../learn/howto.ts';
import type {Cam} from '../motion/mapCamera.ts';
import type {Flow} from '../net/traffic.ts';
import type {SimEvent} from '../net/types.ts';
import type {BuildStep} from '../planner/guide.ts';
import type {WorkspaceArrival} from '../world/handoff.ts';
import type {DockTab,Scenario} from './BottomDock.tsx';
import type {CliTab} from './cliDock.ts';
import type {HistEntry} from './HistoryPanel.tsx';
import type {PduRecord} from './SimPanel.tsx';
import type {WorkspaceLayout} from './layout/workspaceLayout.ts';
import {takeOpen,type StudioOpen} from './studio/bridge.ts';

// One page, one shared board. Keep data, not the component, its engine, timers or DOM.
// Reference identity matters for export dirtiness, undo, and GuidePanel2's reset token.
type View='network'|'dc'|'world'|'plans';
type BuildGuide={title:string;steps:BuildStep[]};
type BuilderSession={
 board:Board;exportedBoard:Board|null;stockLab:boolean;saved:boolean;projectId?:string;projectName:string;projectNotes:string;
 history:{past:HistEntry[];future:HistEntry[];last:Board;skip:boolean;/** undo/redo crossed a board swap onto an empty map: the camera belongs to that other board, so fit when gear comes back */orphan?:boolean};undoBoard:Board|null;undoAfter:Board|null;undoKind:'delete'|'replace';
 viewProp:View;cam2d:Cam;viewCams:Map<string,Cam>;net3d:boolean;diagramOn:boolean;three:boolean;dcFloor:boolean;dcSide:'front'|'rear';dcSitePick?:string;worldIn3D:boolean;worldPlace:WorkspaceArrival|null;
 pick:string;focus:MapFocus|null;multi:string[];portSel:string[];selCables?:string[];chosenCable?:string;traceId?:string;highlight?:string[];configPort:string;liveOpen:boolean;inspTab:'physical'|'config'|'desktop'|'facility';
 tools:boolean;tool:'device'|'configure'|'stack'|'cables'|'test'|'inspect'|'guide';toolMode?:string;trayOpen:boolean;ws:WorkspaceLayout;dockOpen:boolean;dockTab:DockTab;/** the 2D camera was a fit, for a map of this size */camFit?:{w:number;h:number};cliSt?:{gen:number;tabs:CliTab[];dev?:string};
 simMode:'realtime'|'simulation';pdus:PduRecord[];pduSeq:number;simEvents:SimEvent[];simCursor:number;scenarios:Scenario[];scenario:string;scenarioPdus:Map<string,PduRecord[]>;
 flows:Flow[];trafficOn:boolean;progress:Progress;level:'beginner'|'intermediate'|'expert';experience?:string|null;guideOpen:boolean;exLive:boolean;guideHidden:boolean;
 howto:HowTo|null;buildGuide:BuildGuide|null;lastGuide:BuildGuide|null;guideAssist?:{assistedSteps:number;totalSteps:number;verified?:boolean};
 walk:{procId:string;i:number;deviceId?:string;ticks?:boolean[]}|null;missionRef:{id:string;title?:string;vendor?:string}|null;
};
let current:BuilderSession|undefined;
export function rememberBuilder(state:BuilderSession){current=state;}
export function resumeBuilder(view:View):BuilderSession|undefined{
 const s=current;if(!s)return;
 const cams=new Map(s.viewCams);cams.set(s.viewProp==='dc'?'dc':'network',s.cam2d);
 const cam2d=cams.get(view==='dc'?'dc':'network')??{x:0,y:0,zoom:1};
 // Match a normal view change: no stale inspector in another surface, no map selection in World.
 return {...s,viewCams:cams,cam2d,...(view!==s.viewProp?{focus:null,liveOpen:false,portSel:[],worldPlace:null}:{}),
  ...(view==='world'||view==='plans'?{pick:'',multi:[],selCables:[],focus:null,liveOpen:false}: {})};
}

// Studio both queues and dispatches. A live listener must drain the queue too.
export function consumeStudioOpen(event?:StudioOpen){return takeOpen()??event??null;}

export const EXERCISE_KEY='network-atlas-exercise-v1';
export type ExerciseState={id:string;startedAt:number;fresh?:boolean;open?:boolean;hints?:string[];revealed?:string[];selected?:string;minimized?:boolean};
// The catalog can request a new exercise while Builder is unmounted. This is deliberately
// separate from the snapshot. null is an explicit clear, even if removeItem failed.
let exercise:ExerciseState|null|undefined;
export function loadExerciseState():ExerciseState|null{
 if(exercise!==undefined)return exercise;
 try{const v=JSON.parse(localStorage.getItem(EXERCISE_KEY)||'null');return v&&typeof v.id==='string'?v:null;}catch{return null;}
}
export function saveExerciseState(s:ExerciseState|null){
 exercise=s;try{if(s)localStorage.setItem(EXERCISE_KEY,JSON.stringify(s));else localStorage.removeItem(EXERCISE_KEY);}catch{/* page memory only */}
}

const guides=new Map<string,{progress:string|null;mode?:GuideMode}>();
const KEY='atlas-guide:';
export function readGuideSession(id:string):{progress:string|null;mode?:GuideMode}{
 const hit=guides.get(id);if(hit)return hit;
 try{return {progress:sessionStorage.getItem(KEY+id)};}catch{return {progress:null};}
}
export function writeGuideSession(id:string,progress:string,mode:GuideMode){
 guides.set(id,{progress,mode});try{sessionStorage.setItem(KEY+id,progress);}catch{/* page memory only */}
}
export function clearGuideSession(id:string){
 guides.set(id,{progress:null});try{sessionStorage.removeItem(KEY+id);}catch{/* page memory only */}
}
