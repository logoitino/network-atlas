import type {Board} from '../board';
import type {NetRuntime} from '../net/types';
import type {BuildStep,ApplyLog} from '../planner/guide';
import type {CliSession} from '../cli/ios';
import {runLiveCli,consoleStartCli} from '../manage.ts';
import {runHostCommand} from '../hostShell.ts';

const ERR=/^%|Invalid input|Unknown command|command parse error|Syntax error|Incomplete command|Ambiguous command|not supported|Validation Error|Commit failed/im;
const BENIGN=/LICENSE-4|% use 'write'|% The key modulus|% Generating|%LINK|%LINEPROTO|%SYS-5|%OSPF-5|%EC-5|%BGP-5|%HSRP-5|%DUAL-5|%PLATFORM/;
 /** Type one step's lines into the device's own console (a session that persists between steps, like a real console cable) or its host shell. */
export function typeGuideStep(b0:Board,s:BuildStep,i:number,rt:NetRuntime,sessions:Map<string,CliSession>):{board:Board;log:ApplyLog}{
  let b=b0;const log:ApplyLog=[];
  if(s.apply)return {board:s.apply(b),log};
  if(!s.cli||!s.device)return {board:b,log};
  const d0=b.devices.find(x=>x.id===s.device);if(!d0)return {board:b,log};
  for(const line of s.cli){
   if(s.shell==='host'){const r=runHostCommand(b,rt,d0.id,line);b=r.board;const first=(r.output.split('\n')[0]??'');log.push({step:i,device:d0.name,line,output:r.output,error:/is not recognized|command not found|Invalid|failed|Error:/i.test(first)});continue;}
   let ss=sessions.get(d0.id)??consoleStartCli(b.devices.find(x=>x.id===d0.id)!);
   if(ss.mode==='user'&&!/^(en|enable)$/i.test(line.trim())&&/^(conf|configure|interface|hostname|vlan|router|ip |no |show run|write|copy)/i.test(line.trim())){const e=runLiveCli(b,d0.id,ss,'enable',rt);b=e.board;ss=e.session;}
   const r=runLiveCli(b,d0.id,ss,line,rt);b=r.board;ss=r.session;sessions.set(d0.id,ss);
   log.push({step:i,device:d0.name,line,output:r.output,error:ERR.test(r.output)&&!BENIGN.test(r.output)});
  }
  return {board:b,log};
 }
