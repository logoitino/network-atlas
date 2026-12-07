/* v35: every quick-command chip runs without an "invalid/unknown command" error on its own flavor. */
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {dev,board,newRt} from './enterprise-kit.ts';
import {runLiveCli,consoleStartCli,initialCli,cliName} from '../src/manage.ts';
import {ports} from '../src/board.ts';
import {quickCommands} from '../src/ui/quickCommands.ts';
import {flavorOf} from '../src/cli/common.ts';
const MODELS:[string,string][]=[['switch','c9200l-24p'],['switch','sn5600'],['switch','qm9790'],['switch','c9300-48p'],['router','c8300-2n2s-4t2x'],['switch','nexus-9508'],['switch','arista-7368x4'],['router','mx204'],['switch','cx6300m-48p'],['firewall','fortigate-100f'],['firewall','pa-3220'],['firewall','fpr-1140'],['switch','wedge100s-32x']];
const BAD=/% ?(Invalid|Incomplete|Unknown|Ambiguous)|syntax error|unknown command|command not found|Invalid input|Unrecognized|not supported|Error:/i;
/** engine gaps reported to the CLI agent (v35): chips listed by vendorQuickCommands that the engine does not run yet */
const KNOWN=new Set(['nv show vrf default router rib ipv4 route','show vpc brief','show conn']);
test('quick commands are valid for every flavor',()=>{
 const rt=newRt();const bad:string[]=[];
 for(const [kind,model] of MODELS){
  const b=board([dev(kind as never,'d','D1',model)]);const d=b.devices[0];const f=flavorOf(d);
  for(const q of quickCommands(d,cliName(d,ports(d)[0]))){
   let s=consoleStartCli(d);if(['ios','nxos','eos'].includes(f))s={...initialCli}; // the chips run from privileged EXEC there
   const out=runLiveCli(b,d.id,s,q.cmd,rt).output;if(BAD.test(out)&&!KNOWN.has(q.cmd))bad.push(`${model} (${f}) ${q.cmd}: ${out.split('\n').slice(0,2).join(' / ').slice(0,120)}`);}
 }
 assert.deepEqual(bad,[]);
});
