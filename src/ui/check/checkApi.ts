/* v41 Check my setup — the UI's view of the engine's diagnosis API (src/net/diagnose.ts, owned by the engine agent).
   The learner's own expectations (board.goals, "I expect…") are diagnosed one by one; without any, the engine's
   checkSetup runs on the inferred expectations (failing first; deliberate ACL / zone isolation comes back as ok with an
   "info" fault — "Blocked on purpose?"). */
import type {Board} from '../../board';
import type {NetRuntime} from '../../net/types';
import * as engine from '../../net/diagnose';
export type {Goal,Fault,Diagnosis,Layer} from '../../net/diagnose';
import type {Goal,Diagnosis} from '../../net/diagnose';

export type Inferred={goal:Goal;label:string;why:string};
const name=(b:Board,id:string)=>b.devices.find(d=>d.id===id)?.name??id;
export function goalLabel(b:Board,g:Goal):string{
 const n=(id:string)=>name(b,id);
 switch(g.kind){case 'reach':return `${n(g.from)} ${g.expect==='block'?'cannot reach':'reaches'} ${typeof g.to==='string'?n(g.to):g.to.ip}${g.proto?` (${g.proto}${g.port?` ${g.port}`:''})`:''}`;
  case 'getDhcp':return `${n(g.host)} gets an address by DHCP`;case 'internet':return `${n(g.host)} reaches the internet`;case 'vlanMember':return `${n(g.host)} is in VLAN ${g.vlan}`;
  case 'redundancy':return `${n(g.from)} still reaches ${typeof g.to==='string'?n(g.to):g.to.ip} if ${g.fail.device?n(g.fail.device):g.fail.cable??(g.fail.port?`${n(g.fail.port.device)} ${g.fail.port.port}`:'a link')} fails`;
  case 'routeLearned':return `${n(g.device)} learns ${g.prefix}${g.protocol?` by ${g.protocol.toUpperCase()}`:''}`;
  case 'neighborUp':return `${n(g.device)} has its ${g.protocol.toUpperCase()} neighbor${g.peer?` ${n(g.peer)}`:''} up`;case 'wifiJoin':return `${n(g.client)} joins Wi-Fi${g.ssid?` "${g.ssid}"`:''}`;
  case 'linkUp':return `link ${n(g.a.device)}${g.a.port?` ${g.a.port}`:''} ↔ ${n(g.b.device)}${g.b.port?` ${g.b.port}`:''} is up`;}
}
export const engineReady=true;
export function inferGoals(b:Board):Inferred[]{try{return engine.inferGoals(b);}catch{return [];}}
export function diagnoseGoal(b:Board,rt:NetRuntime|undefined,g:Goal):Diagnosis{try{return engine.diagnoseGoal(b,rt,g);}catch(e){return {goal:g,label:goalLabel(b,g),ok:false,faults:[],summary:`The check could not run: ${(e as Error).message}`};}}
/** The learner's own goals (board.goals) when there are any, else the engine's inferred check; failing first. */
export function checkSetup(b:Board,rt?:NetRuntime):Diagnosis[]{
 const own=(b.goals??[]) as unknown as {goal:Goal;label:string}[];
 if(!own.length){try{return engine.checkSetup(b,rt);}catch(e){return [{goal:{kind:'internet',host:''},label:'Check',ok:false,faults:[],summary:`The check could not run: ${(e as Error).message}`}];}}
 return own.map(x=>({...diagnoseGoal(b,rt,x.goal),label:x.label})).sort((a,z)=>Number(a.ok)-Number(z.ok));
}
/** ok, but only because of a deliberate block (the engine downgrades those faults to "info") */
export const blockedOnPurpose=(d:Diagnosis)=>d.ok&&d.faults.length>0&&d.faults.every(f=>f.severity==='info');
