import type {Board} from '../board';
import type {NetRuntime} from '../net/types';
import type {BuildStep,ApplyLog} from '../planner/guide';
import type {CliSession} from '../cli/ios';
import {runLiveCli,consoleStartCli} from '../manage.ts';
import {runHostCommand} from '../hostShell.ts';

const ERR=/^%|Invalid input|Unknown command|command parse error|Syntax error|Incomplete command|Ambiguous command|not supported|Validation Error|Commit failed/im;
const BENIGN=/LICENSE-4|% Note: |% use 'write|% The key modulus|% Generating|%LINK|%LINEPROTO|%SYS-5|%OSPF-5|%EC-5|%BGP-5|%HSRP-5|%DUAL-5|%PLATFORM/;
 /** Type one step's lines into the device's own console (a session that persists between steps, like a real console cable) or its host shell. */
export function typeGuideStep(b0:Board,s:BuildStep,i:number,rt:NetRuntime,sessions:Map<string,CliSession>):{board:Board;log:ApplyLog}{
  let b=b0;const log:ApplyLog=[];
  if(s.apply)return {board:s.apply(b),log};
  if(!s.cli||!s.device)return {board:b,log};
  const d0=b.devices.find(x=>x.id===s.device);if(!d0)return {board:b,log};
  for(const line of s.cli){
   if(s.shell==='host'){const r=runHostCommand(b,rt,d0.id,line);b=r.board;const first=(r.output.split('\n')[0]??'');log.push({step:i,device:d0.name,line,output:r.output,error:/is not recognized|command not found|Invalid|failed|Error:/i.test(first)});continue;}
   let ss=sessions.get(d0.id)??consoleStartCli(b.devices.find(x=>x.id===d0.id)!);
   if(ss.mode==='user'&&!/^(en|enable)$/i.test(line.trim())&&/^(conf|configure|interface|hostname|vlan|router|ip |no |show run|write|copy)/i.test(line.trim())){const e=runLiveCli(b,d0.id,ss,'enable',rt);b=e.board;ss=e.session;
    // a fresh console on a device that already has an enable secret: answer the Password: prompt
    const sec=(b.devices.find(x=>x.id===d0.id)?.net as {enableSecret?:string}|undefined)?.enableSecret;if(sec&&/Password:\s*$/.test(e.output)){const p=runLiveCli(b,d0.id,ss,sec,rt);b=p.board;ss=p.session;}}
   const r=runLiveCli(b,d0.id,ss,line,rt);b=r.board;ss=r.session;sessions.set(d0.id,ss);
   // `enable` on a device that already has an enable secret: answer the Password: prompt so the next line is not taken as the password
   if(/^(en|enable)$/i.test(line.trim())&&/Password:\s*$/.test(r.output)){const sec=(b.devices.find(x=>x.id===d0.id)?.net as {enableSecret?:string}|undefined)?.enableSecret;if(sec){const p=runLiveCli(b,d0.id,ss,sec,rt);b=p.board;ss=p.session;sessions.set(d0.id,ss);}}
   log.push({step:i,device:d0.name,line,output:r.output,error:ERR.test(r.output)&&!BENIGN.test(r.output)});
  }
  return {board:b,log};
 }

/** A ping/verify output that means "did not get through". */
export const VERIFY_FAIL=/timed out|unreachable|prohibited|filtered|General failure|transmit failed|% ?Invalid|not found|0 received|100% (packet )?loss|Lost = 4|could not|failed/i;
/** Did a ping get through? Any echo reply counts (the first packet is often lost to ARP, like on real gear). */
export function pingReached(out:string):boolean{
 if(/Reply from \S+: bytes|\d+ bytes from \S+|Success rate is [1-9]\d* percent|!{1,}/.test(out)&&!/Success rate is 0 percent/.test(out))return true;
 const m=out.match(/(\d+) (?:packets )?received/i);return Boolean(m&&Number(m[1])>0);
}
/** Run one step the way the guide's buttons do and say whether it is done: typed lines without errors, an apply,
    a verify ping that behaves as designed (reach or blocked), or a commissioning check that passes. */
export function runGuideStep(b0:Board,s:BuildStep,i:number,rt:NetRuntime,sessions:Map<string,CliSession>):{board:Board;log:ApplyLog;ok:boolean;reason?:string}{
 let r:{board:Board;log:ApplyLog};
 try{r=typeGuideStep(b0,s,i,rt,sessions);}catch(e){return {board:b0,log:[{step:i,line:'(step)',output:(e as Error).message,error:true}],ok:false,reason:(e as Error).message};}
 const verifyLike=(s.phase==='verify'||s.phase==='acceptance')&&Boolean(s.cli?.length)&&!s.apply;
 if(verifyLike){const all=r.log.map(l=>l.output).join('\n'),failed=!pingReached(all),blocked=/blocked/i.test(s.title)||/timed out|U\.U|unreachable|blocked/i.test(s.verify??'');
  const ok=blocked?failed:!failed;return {...r,log:r.log.map(l=>({...l,error:false})),ok,...(ok?{}:{reason:blocked?'still reachable — the block is not in place yet':'no reply — check the earlier steps on this path'})};}
 const bad=r.log.find(l=>l.error);if(bad)return {...r,ok:false,reason:`${bad.device??''} rejected "${bad.line.trim()}"`};
 if(s.check){let c:{ok:boolean;detail:string};try{c=s.check(r.board);}catch(e){c={ok:false,detail:(e as Error).message};}return {...r,ok:c.ok,...(c.ok?{}:{reason:c.detail})};}
 if(!s.apply&&!s.cli?.length)return {...r,ok:false,reason:'nothing to type — do it by hand and tick it'};
 return {...r,ok:true};
}
/** "Do the rest for me": run every step not yet done, in order; each ends done or with a reason. */
export function runRemainingSteps(b0:Board,steps:BuildStep[],done:ReadonlySet<number>,rt:NetRuntime,sessions:Map<string,CliSession>):{board:Board;done:Set<number>;problems:{i:number;reason:string}[];logs:Record<number,ApplyLog>}{
 let b=b0;const nd=new Set(done),problems:{i:number;reason:string}[]=[],logs:Record<number,ApplyLog>={};
 steps.forEach((s,i)=>{if(done.has(i))return;const r=runGuideStep(b,s,i,rt,sessions);b=r.board;logs[i]=r.log;if(r.ok)nd.add(i);else problems.push({i,reason:r.reason??'did not complete'});});
 return {board:b,done:nd,problems,logs};
}
