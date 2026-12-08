/* v38: planner build guides and career levels run in the unified guide panel. A planner BuildStep list becomes a HowTo
   (learn/howto.ts fromBuildSteps) whose "Do it for me" types the step into the device's own console / shell exactly as the
   old Build-guide panel did (ui/guideRunner typeGuideStep, one CLI session per device), and whose verify / acceptance steps
   run their command on demand ("Run the check") instead of on every board change. */
import type {Board} from '../board';
import type {NetRuntime} from '../net/types';
import type {CliSession} from '../cli/ios';
import {phaseLabel,type BuildStep} from '../planner/guide';
import {fromBuildSteps,type GuideCheck,type GuideStep,type HowTo} from '../learn/howto';
import {typeGuideStep,pingReached} from './guideRunner';

const VERIFY_FAIL=/timed out|unreachable|prohibited|filtered|General failure|transmit failed|% ?Invalid|not found|0 received|100% (packet )?loss|Lost = 4|could not|failed/i;
export const isVerifyStep=(s:Pick<BuildStep,'phase'>)=>s.phase==='verify'||s.phase==='acceptance';

/** Run a verify / acceptance step's command on the current board and judge its output (a step titled "… blocked" or whose
    expected output is a failure passes when the probe fails). */
export function runVerify(b:Board,s:BuildStep,i:number,rt:NetRuntime):GuideCheck&{output:string}{
 let all='';try{all=typeGuideStep(b,s,i,rt,new Map()).log.map(l=>`${l.line}\n${l.output}`).join('\n');}catch(e){return {ok:false,detail:(e as Error).message,output:''};}
 const failed=/ping/i.test(s.cli?.[0]??'')?!pingReached(all):VERIFY_FAIL.test(all),expectBlocked=/timed out|U\.U|unreachable|blocked/i.test(s.verify??'')||/blocked/i.test(s.title),ok=expectBlocked?failed:!failed;
 const tail=all.trim().split('\n').filter(Boolean).slice(-3).join(' · ');
 return {ok,detail:ok?`Verified${s.verify?` — expected ${s.verify}`:''}.`:`Not working yet: ${tail||'no output'}`,output:all};
}

export function buildGuideHowTo(title:string,steps:BuildStep[],rt:()=>NetRuntime,sessions:Map<string,CliSession>):HowTo{
 const gs=fromBuildSteps(steps,'b').map((g,i):GuideStep=>{const s=steps[i];
  // typed steps: "Do it for me" types the lines into the device's own console, like a person would
  if(!g.apply&&s.cli?.length&&s.device&&!isVerifyStep(s))return {...g,apply:(b:Board)=>{try{return typeGuideStep(b,s,i,rt(),sessions).board;}catch{return b;}}};
  return g;});
 const seen:string[]=[];for(const s of steps)if(!s.extra&&!seen.includes(s.phase))seen.push(s.phase);
 return {id:'build:'+title,title,scenario:'build',level:'beginner',mode:'expert',summary:'',
  phases:seen.map(id=>({id,title:(()=>{try{return phaseLabel(id as BuildStep['phase']);}catch{return id;}})()})),steps:gs};
}
