/* v41: every command the app SUGGESTS for a device is valid on that device's own CLI (Cisco syntax only on Cisco, Arista on Arista,
   Junos set-style …) — or the device is GUI-only and gets click paths. Producers audited per catalog model on a small board:
   liveGuide deviceCommands / liveSuggestion, advisor nextBestActions (cli + verify), coach nextCommands, the console quick
   commands, config templates. */
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {blank,make,ports,type Board,type Device,type Kind} from '../src/board.ts';
import {applianceModels,references,type ApplianceKind,type Reference} from '../src/references.ts';
import {checkLines,familyOf,combineIntents,bulkPortIntents,fromIosLines} from '../src/cli/intents.ts';
import '../src/manage.ts';
import {initialCli} from '../src/manage.ts';
import {deviceCommands,liveSuggestion} from '../src/liveGuide.ts';
import {nextBestActions} from '../src/net/advisor.ts';
import {nextCommands} from '../src/cli/coach.ts';
import {quickCommands} from '../src/ui/quickCommands.ts';
import {templatesFor,renderTemplate} from '../src/templates.ts';
import {createNetRuntime} from '../src/net/engine.ts';
import {cliName} from '../src/cli/common.ts';

const all=():Device[]=>[...(Object.keys(applianceModels) as ApplianceKind[]).flatMap(kind=>applianceModels[kind].map(m=>({...make(kind as Kind,0),id:'dut',name:'DUT',modelKey:m.key}) as Device)),
 ...(Object.keys(references) as Reference[]).map(reference=>({...make('switch',0),id:'dut',name:'DUT',reference,modelKey:undefined}) as Device)];
const tag=(d:Device)=>String(d.modelKey??d.reference);
const GUI=new Set(['unifi','meraki','webui','ftd','nvos','ap','none']); /* these still have a (limited) console in the app: suggested lines must be accepted by it */
const isExec=(l:string)=>/^(show|ping|traceroute|tracert|ipconfig|get |diagnose|diag |execute |nv show|fboss2|ip (addr|route|link|-br|neigh)|ogcli get|pmshell|netstat|nslookup|arp|request |monitor |run |write|copy )/.test(l.trim());
/** a suggested command block, judged on the device's own CLI: full sequences as typed, exec lines from the prompt, config fragments inside config mode */
export function judge(d:Device,lines:string[]):string|undefined{const fam=familyOf(d);if(!lines.length)return;
 if(fam==='none')return `CLI suggested for gear with no management interface: ${lines[0]}`;
 const enter=/^(enable|configure( terminal)?|config|conf t)$/;const priv=fam==='ios-sw'||fam==='ios-rt'||fam==='eos';const seq=lines.some(l=>enter.test(l.trim()))?(priv&&lines[0].trim()!=='enable'?['enable',...lines]:lines):lines.every(isExec)?(fam==='ios-sw'||fam==='ios-rt'||fam==='eos'?['enable',...lines]:lines)
  :fam==='ios-sw'||fam==='ios-rt'?['enable','configure terminal',...lines]:fam==='eos'?['enable','configure',...lines]:fam==='nxos'||fam==='aoscx'?['configure terminal',...lines]:fam==='junos-sw'||fam==='junos-rt'||fam==='panos'?['configure',...lines]:lines;
 const r=checkLines(undefined,d,seq);return r.ok?undefined:`${r.refusals[0].line.trim()} => ${r.refusals[0].output.slice(0,100)}`;}
function boardFor(d:Device):Board{const host={...make('workstation',1),id:'pc',name:'PC1',modelKey:'optiplex-7010t'} as Device;return {...blank(),devices:[{...d},host]};}
export function audit():{checked:number;bad:string[]}{const bad:string[]=[];let checked=0;const rt=createNetRuntime();
 for(const d0 of all()){const b=boardFor(d0);const d=b.devices[0];const fam=familyOf(d);const p=ports(d).find(x=>/^(Cu|Fo)\d/.test(x));const add=(src:string,lines:string[]|undefined)=>{if(!lines?.length)return;checked++;const e=judge(d,lines);if(e)bad.push(`${tag(d)} [${src}] ${e}`);};
  try{add('deviceCommands',deviceCommands(b,d,p)?.lines);}catch(e){bad.push(`${tag(d)} [deviceCommands] threw ${e}`);}
  try{const s=liveSuggestion(b,{device:d.id,port:p});if(s.commands?.device===d.id)add('liveSuggestion',s.commands.lines);}catch(e){bad.push(`${tag(d)} [liveSuggestion] threw ${e}`);}
  try{for(const a of nextBestActions(b,{device:d.id,rt,limit:8})){for(const c of a.cli??[])if(c.device===d.id)add(`advisor:${a.id}`,c.lines);if(a.verify?.device===d.id)add(`advisor-verify:${a.id}`,[a.verify.command]);}}catch(e){bad.push(`${tag(d)} [advisor] threw ${e}`);}
  if(!GUI.has(fam)&&fam!=='win'&&fam!=='linux'&&fam!=='appliance'){try{for(const n of nextCommands(b,d.id,{...initialCli}))add('nextCommands',[n.cmd]);}catch(e){bad.push(`${tag(d)} [nextCommands] threw ${e}`);}}
  try{for(const q of quickCommands(d,p?cliName(d,p):undefined))add('quickCommands',[q.cmd]);}catch(e){bad.push(`${tag(d)} [quickCommands] threw ${e}`);}
  try{const dp=ports(d).filter(x=>/^(Cu|Fo)\d/.test(x)).slice(0,3);if(dp.length){const sw=d.kind==='switch';const c=combineIntents(d,bulkPortIntents(dp,{description:'Floor 2',mode:sw?'access':undefined,vlan:20,edge:sw,admin:'up'}));if(c.kind==='cli')add('bulkPorts',c.lines);
   const n=cliName(d,dp[0]);const t=fromIosLines(d,['hostname EDGE1',`interface ${n}`,' description uplink',' no shutdown',...(sw?[' switchport mode access',' switchport access vlan 20']:[]),'ip route 0.0.0.0 0.0.0.0 10.10.10.254']);if(familyOf(d)!=='ios-sw'&&familyOf(d)!=='ios-rt'&&t.lines.length&&!GUI.has(familyOf(d)))add('configTabEcho',t.lines);}}catch(e){bad.push(`${tag(d)} [bulk/configTab] threw ${e}`);}
  try{for(const t of templatesFor(d)){const r=renderTemplate(t,{},d);if(!r.errors.length)add(`template:${t.id}`,r.lines);}}catch(e){bad.push(`${tag(d)} [templates] threw ${e}`);}}
 return {checked,bad};}

test('every suggested command is valid on that device (or the device is GUI-only)',()=>{const {checked,bad}=audit();
 if(process.env.AUDIT_LIST)console.log(bad.join('\n'));assert.ok(checked>300,`${checked} suggestion blocks checked`);assert.deepEqual(bad,[]);});
