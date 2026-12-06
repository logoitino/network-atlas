/* Motion-ready poses for field-replaceable parts (for the UX agent to animate) and hot-swap rules.
   Units: metres along the part's own insertion axis (+z = out of the bay, towards the technician), degrees for
   latches/bails/levers. Every pose function is pure: stage in, pose out; interpolate between consecutive stages.
   Shapes:
     PartPose = {stage, out:number (m pulled out of the bay), latch:{part, deg, open}, tip, led?}
     swapPlan(device, part, slot) = {allowed, reason, steps:[{stage, action, ms}], warnings}                      */
import type {Device} from './board.ts';
import {psuBays,fanBays} from './hardware.ts';
import {psuSpec} from './psuSpec.ts';
import {powerProfile,FIXED_PSU} from './power.ts';

export type LatchPart='bail'|'pull-tab'|'lever'|'thumbscrew'|'release-tab'|'ejector'|'none';
export type PartPose={stage:string;/** Distance pulled out of the bay (m). */out:number;latch:{part:LatchPart;deg:number;open:boolean};tip:string;/** Status LED on the part, if any. */led?:'off'|'green'|'amber'|'red'|'blue'};

/** Optic (SFP/QSFP/OSFP) removal stages: bail-latch modules flip the bail down ~90°; pull-tab modules (QSFP-DD/OSFP, DAC heads) pull the tab. */
export type OpticStage='seated'|'cable-out'|'unlatched'|'sliding'|'out';
export function opticPose(stage:OpticStage,o:{latch?:'bail'|'pull-tab';lengthM?:number}={}):PartPose{
 const latch=o.latch??'bail',L=o.lengthM??.0565;// SFP body ≈ 56.5 mm; QSFP28 ≈ 72 mm; OSFP ≈ 100 mm
 const open=latch==='bail'?{part:'bail' as const,deg:90,open:true}:{part:'pull-tab' as const,deg:0,open:true};
 switch(stage){
  case 'seated':return {stage,out:0,latch:{part:latch,deg:0,open:false},tip:'Fully seated: latched in the cage, LC/MPO cable attached.'};
  case 'cable-out':return {stage,out:0,latch:{part:latch,deg:0,open:false},tip:'Unplug the fibre first (press the LC clip / pull the MPO housing); cap the ferrules.'};
  case 'unlatched':return {stage,out:.001,latch:open,tip:latch==='bail'?'Flip the bail clasp down 90° to release the latch.':'Pull the tab straight back to release the latch.'};
  case 'sliding':return {stage,out:L*.5,latch:open,tip:'Slide the module straight out; never pull on the fibre.'};
  case 'out':return {stage,out:L+.01,latch:open,tip:'Module out: put dust plugs in the cage and the optic.'};
 }
}
/** Hot-swap PSU stages: release lever/tab, unplug the cord, slide out (≈ module depth). */
export type PsuStage='seated'|'cord-out'|'unlatched'|'sliding'|'out';
export function psuPose(stage:PsuStage,o:{latch?:'release-tab'|'lever'|'thumbscrew';depthM?:number}={}):PartPose{
 const latch=o.latch??'release-tab',D=o.depthM??.32,deg=latch==='lever'?75:latch==='thumbscrew'?720:20;
 switch(stage){
  case 'seated':return {stage,out:0,latch:{part:latch,deg:0,open:false},tip:'PSU seated and latched; cord plugged with the retention clip.',led:'green'};
  case 'cord-out':return {stage,out:0,latch:{part:latch,deg:0,open:false},tip:'Remove the power cord (open the retention clip); the PSU LED goes amber/off.',led:'amber'};
  case 'unlatched':return {stage,out:.004,latch:{part:latch,deg,open:true},tip:latch==='lever'?'Swing the handle/lever out to unseat the PSU from the backplane.':latch==='thumbscrew'?'Loosen the captive thumbscrews.':'Press the release tab towards the handle.',led:'off'};
  case 'sliding':return {stage,out:D*.4,latch:{part:latch,deg,open:true},tip:'Support the PSU underneath and slide it out.',led:'off'};
  case 'out':return {stage,out:D+.02,latch:{part:latch,deg,open:true},tip:'PSU out: fit the new one (same airflow colour) or a blank within the allowed time.',led:'off'};
 }
}
/** Fan tray / fan module stages (squeeze the release tabs or loosen thumbscrews, pull by the handle). */
export type FanStage='seated'|'unlatched'|'sliding'|'out';
export function fanPose(stage:FanStage,o:{latch?:'release-tab'|'thumbscrew';depthM?:number}={}):PartPose{
 const latch=o.latch??'release-tab',D=o.depthM??.12;
 switch(stage){
  case 'seated':return {stage,out:0,latch:{part:latch,deg:0,open:false},tip:'Fan module seated; status LED green.',led:'green'};
  case 'unlatched':return {stage,out:.003,latch:{part:latch,deg:latch==='thumbscrew'?720:15,open:true},tip:'Squeeze the release latch (or loosen the thumbscrew).',led:'green'};
  case 'sliding':return {stage,out:D*.5,latch:{part:latch,deg:15,open:true},tip:'Pull the handle; wait for the rotors to stop before fully removing.',led:'off'};
  case 'out':return {stage,out:D+.01,latch:{part:latch,deg:15,open:true},tip:'Fan out: replace within the vendor limit (typically ≤ 60–120 s) or the switch shuts down on temperature.',led:'off'};
 }
}
/** Line card / network module / supervisor stages: ejector levers open, then slide out on the guides. */
export type ModuleStage='seated'|'ejectors-open'|'sliding'|'out';
export function modulePose(stage:ModuleStage,o:{depthM?:number}={}):PartPose{
 const D=o.depthM??.4;
 switch(stage){
  case 'seated':return {stage,out:0,latch:{part:'ejector',deg:0,open:false},tip:'Card seated; captive screws tight; ejectors closed.',led:'green'};
  case 'ejectors-open':return {stage,out:.006,latch:{part:'ejector',deg:60,open:true},tip:'Loosen the captive screws and rotate both ejector levers outward to unseat the card (OIR: the card powers down).',led:'amber'};
  case 'sliding':return {stage,out:D*.5,latch:{part:'ejector',deg:60,open:true},tip:'Slide the card out on its guides, supporting it underneath.',led:'off'};
  case 'out':return {stage,out:D+.02,latch:{part:'ejector',deg:60,open:true},tip:'Card out: fit a blank cover to keep airflow and EMI sealing.',led:'off'};
 }
}
/** Blanking panel: snap in/out (no latch hardware beyond spring clips). */
export const blankPose=(stage:'in'|'out'):PartPose=>({stage,out:stage==='in'?0:.02,latch:{part:'none',deg:0,open:stage==='out'},tip:stage==='in'?'Blank fitted: keeps front-to-back airflow from short-circuiting.':'Blank removed: fill the slot again before leaving the rack.'});

export type SwapStep={stage:string;action:string;ms:number};
export type SwapPlan={allowed:boolean;hotSwap:boolean;reason:string;steps:SwapStep[];warnings:string[]};
/** Can this part be replaced, live or only powered down, and in what order? */
export function swapPlan(d:Device,part:'psu'|'fan'|'optic'|'module',slot?:number|string):SwapPlan{
 const prof=powerProfile(d);
 if(part==='optic')return {allowed:true,hotSwap:true,reason:'SFP/QSFP/OSFP modules are hot-pluggable (MSA).',warnings:['Expect a link flap on that port only.'],steps:(['seated','cable-out','unlatched','sliding','out'] as OpticStage[]).map((stage,i)=>({stage,action:opticPose(stage).tip,ms:[0,1500,800,1200,500][i]}))};
 if(part==='psu'){
  const bays=psuBays(d),spec=psuSpec(d),fixed=FIXED_PSU.has(d.modelKey??'')||Boolean(spec?.fixed)||(!bays.length&&prof.psuCount<=1);
  if(prof.feed==='busbar')return {allowed:false,hotSwap:false,reason:'Busbar-fed: no PSU in the tray — power comes from the rack power shelf.',steps:[],warnings:[]};
  if(prof.feed==='poe'||prof.feed==='adapter')return {allowed:prof.feed==='adapter',hotSwap:false,reason:prof.feed==='poe'?'Powered over Ethernet: replace the PoE source or the cable.':'External adapter: unplug and replace the brick (device goes down).',steps:[],warnings:[]};
  if(fixed)return {allowed:false,hotSwap:false,reason:'Fixed internal PSU: not field-replaceable — RMA the unit.',steps:[],warnings:[]};
  const n=Number(slot??1),others=bays.filter(b=>b.slot!==n&&b.ok).length,hot=spec?.hotSwap!==false;
  const warnings=others?[]:['This is the only working PSU: the device will lose power.'];
  return {allowed:true,hotSwap:hot&&others>0,reason:hot?(others?'Hot-swappable: the remaining PSU(s) carry the load.':'Hot-swap capable, but no redundant PSU is working.'):'Not hot-swappable: power the device down first.',warnings,steps:(['seated','cord-out','unlatched','sliding','out'] as PsuStage[]).map((stage,i)=>({stage,action:psuPose(stage).tip,ms:[0,2000,1000,1500,600][i]}))};
 }
 if(part==='fan'){
  const fans=fanBays(d),hot=psuSpec(d)?.fanTray?.hotSwap!==false;
  if(!fans.length)return {allowed:false,hotSwap:false,reason:'Fanless or fixed internal fans: not field-replaceable.',steps:[],warnings:[]};
  return {allowed:hot,hotSwap:hot,reason:hot?'Hot-swap fan module: replace it within the vendor time limit.':'Fixed fans: RMA.',warnings:hot?['Replace within ~60–120 s or the switch may shut down on temperature.']:[],steps:hot?(['seated','unlatched','sliding','out'] as FanStage[]).map((stage,i)=>({stage,action:fanPose(stage).tip,ms:[0,800,3000,600][i]})):[]};
 }
 return {allowed:true,hotSwap:true,reason:'Online insertion and removal (OIR) supported for this module type.',warnings:['Ports on the module go down while it is out.'],steps:(['seated','ejectors-open','sliding','out'] as ModuleStage[]).map((stage,i)=>({stage,action:modulePose(stage).tip,ms:[0,2500,2000,800][i]}))};
}

/* ───────── part-drag gate: orbiting must never pull a live part ───────── */
export const HOLD_MS=400;
/** Whether a press on a swappable part becomes a part drag. Immediately when the swap bench has that part open;
    otherwise only after a still press-and-hold (≥ 400 ms, < 4 px) followed by movement along the insertion axis
    (screen direction sx/sy). Any earlier movement, or movement across the axis, is an orbit. */
export function partDragGate(p:{t0:number;x:number;y:number;sx:number;sy:number;open:boolean},now:number,x:number,y:number):'drag'|'wait'|'orbit'{
 if(p.open)return 'drag';
 const dx=x-p.x,dy=y-p.y,dist=Math.hypot(dx,dy);
 if(now-p.t0<HOLD_MS)return dist>4?'orbit':'wait';
 if(dist<6)return 'wait';
 return Math.abs(dx*p.sx+dy*p.sy)/dist>=.7?'drag':'orbit';
}
