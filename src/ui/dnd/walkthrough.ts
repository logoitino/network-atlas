/* Interactive procedure walkthroughs: each step points at the real UI target (a port, PSU or fan bay, rack U,
   menu or tab) and advances by itself when the board shows the step is done.

   Shape the learn agent adds to procedure steps (all optional, per step):
     target?: WalkTarget | ((c:ProcCtx)=>WalkTarget|undefined)   // where to point
     done?:   (c:ProcCtx)=>boolean                                 // board check that completes the step
   When a step has no `done`, its existing `check` (ProcCheck.ok) is used; with neither, the learner presses Next.
   Until those land, BUILTIN below supplies targets/checks for the hands-on procedures. */
import type {Board,Device} from '../../board';
import {at,ports,deviceUnits} from '../../board';
import {psuBays,portOptic} from '../../hardware';
import {opticsForPort} from '../../hardware';
import {physicalPortForSlot} from '../../physicalPorts';

export type WalkTarget={kind:'port'|'psu'|'fan'|'rack-u'|'menu'|'tab';deviceId?:string;slot?:string|number;rack?:string;u?:number;
 /** Menu path for kind 'menu' (e.g. ['Insert','Optics tray (drag an optic into a cage)']); tab label for kind 'tab'. */menu?:string[];tab?:string};
export type WalkCtx={board:Board;device?:Device};
export type WalkStepMeta={target?:WalkTarget|((c:WalkCtx)=>WalkTarget|undefined);done?:(c:WalkCtx)=>boolean};

const cage=(d:Device,p:string)=>/^(SFP|QSFP|OSFP)/.test(String(physicalPortForSlot(d,p)?.connector??''));
const emptyCage=(d?:Device)=>d?ports(d).find(p=>cage(d,p)&&opticsForPort(d,p).length>1&&portOptic(d,p)==='empty')??ports(d).find(p=>cage(d,p)):undefined;
const anyCage=(d?:Device)=>d?ports(d).find(p=>cage(d,p)):undefined;
const freeRj45=(b:Board,d?:Device)=>d?ports(d).find(p=>/RJ45/.test(String(physicalPortForSlot(d,p)?.connector??''))&&!b.cables.some(c=>(c.a.device===d.id&&c.a.port===p)||(c.b.device===d.id&&c.b.port===p))):undefined;
/** Remember which port/bay a walkthrough pointed at, so later steps and checks look at the same one. */
const pinned=new Map<string,string>();
const pin=(k:string,v?:string)=>{if(v&&!pinned.has(k))pinned.set(k,v);return pinned.get(k);};
export function resetWalkPins(){pinned.clear();}

export const BUILTIN:Record<string,WalkStepMeta[]>={
 'psu-hot-swap':[
  {target:c=>c.device&&{kind:'psu',deviceId:c.device.id,slot:2}},
  {target:c=>c.device&&{kind:'psu',deviceId:c.device.id,slot:1}},
  {target:c=>c.device&&{kind:'psu',deviceId:c.device.id,slot:1}},
  {target:c=>c.device&&{kind:'psu',deviceId:c.device.id,slot:1},done:c=>Boolean(c.device&&psuBays(c.device).some(b=>b.slot===1&&!b.installed))},
  {target:c=>c.device&&{kind:'psu',deviceId:c.device.id,slot:1},done:c=>Boolean(c.device&&psuBays(c.device).every(b=>b.installed))},
  {target:c=>c.device&&{kind:'psu',deviceId:c.device.id,slot:1}},
  {target:c=>c.device&&{kind:'psu',deviceId:c.device.id,slot:1},done:c=>Boolean(c.device&&psuBays(c.device).every(b=>b.ok))},
 ],
 optic:[
  {target:c=>{const p=pin('optic',anyCage(c.device));return c.device&&p?{kind:'port',deviceId:c.device.id,slot:p}:undefined;}},
  {target:c=>{const p=pin('optic',emptyCage(c.device));return c.device&&p?{kind:'port',deviceId:c.device.id,slot:p}:undefined;},done:c=>{const p=pinned.get('optic');return Boolean(c.device&&p&&portOptic(c.device,p)!=='empty');}},
  {target:()=>({kind:'menu',menu:['Insert','Optics tray (drag an optic into a cage)']})},
  {},
  {target:c=>{const p=pinned.get('optic');return c.device&&p?{kind:'port',deviceId:c.device.id,slot:p}:undefined;},done:c=>{const p=pinned.get('optic');return Boolean(c.device&&p&&c.board.cables.some(x=>(x.a.device===c.device!.id&&x.a.port===p)||(x.b.device===c.device!.id&&x.b.port===p)));}},
  {target:c=>{const p=pinned.get('optic');return c.device&&p?{kind:'port',deviceId:c.device.id,slot:p}:undefined;}},
 ],
 'patch-cord':[
  {target:()=>({kind:'tab',tab:'Connections'})},
  {},{},{},{},
  {target:c=>{const p=pin('patch',freeRj45(c.board,c.device));return c.device&&p?{kind:'port',deviceId:c.device.id,slot:p}:undefined;},done:c=>{const p=pinned.get('patch');return Boolean(c.device&&p&&c.board.cables.some(x=>(x.a.device===c.device!.id&&x.a.port===p)||(x.b.device===c.device!.id&&x.b.port===p)));}},
  {},{},
 ],
 'rack-mount':[
  {target:c=>{const r=c.board.racks[0];if(!r||!c.device)return undefined;const u=Number(pin('rack-u',String(firstFreeU(c.board,r.id,Math.max(1,deviceUnits(c.device)))??'')));return u?{kind:'rack-u',rack:r.id,u,deviceId:c.device.id}:undefined;}},
  {},{},
  {target:c=>{const u=Number(pinned.get('rack-u'));const r=c.board.racks[0];return r&&u&&c.device?{kind:'rack-u',rack:r.id,u,deviceId:c.device.id}:undefined;},done:c=>Boolean(c.device&&at(c.board,c.device.id)?.rack)},
  {},{},{},{},
 ],
};
function firstFreeU(b:Board,rack:string,h:number):number|undefined{
 const r=b.racks.find(x=>x.id===rack);if(!r)return undefined;const used=new Set<number>();
 for(const d of b.devices)if(d.rack===rack&&deviceUnits(d)>0)for(let u=d.unit;u<d.unit+deviceUnits(d);u++)used.add(u);
 for(let u=1;u+h-1<=r.units;u++){let ok=true;for(let k=u;k<u+h;k++)if(used.has(k))ok=false;if(ok)return u;}return undefined;
}
export function resolveTarget(m:WalkStepMeta|undefined,c:WalkCtx):WalkTarget|undefined{const t=m?.target;return typeof t==='function'?t(c):t;}
