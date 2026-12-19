/* v31 realism audit for every guided exercise and lab preset:
   hardware-valid boards (ports, models, cable/optic compatibility), real hostnames, model answers solving every task through the
   engine, instructions naming real ports / UI labels / tray cables, and every CLI command in a hint parsing in that vendor's CLI. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {EXERCISES,UI_SOLVERS} from '../src/exercises/index.ts';
import {LAB_PRESETS} from '../src/labs.ts';
import {parseBoard,catalog,ports,CABLE_TYPES,type Board,type Device} from '../src/board.ts';
import {cableCompatibilityProblem} from '../src/cabling.ts';
import {linkDetail} from '../src/hardware.ts';
import {realPortName} from '../src/references.ts';
import {resolveIf,cliName} from '../src/cli/common.ts';
import {runLiveCli,initialCli,consoleStartCli,needsSetup,runHostSession,type HostSession} from '../src/manage.ts';
import {createNetRuntime} from '../src/net/engine.ts';
import {diagnose} from '../src/net/doctor.ts';
import {isPdu,pduFeed,psuFeeds} from '../src/service.ts';
import {powerProfile} from '../src/power.ts';
import {TRAY} from '../src/liveGuide.ts';
import type {Exercise,ExerciseTask} from '../src/exercises/types.ts';

const CLI_ERR=/% ?(Invalid|Incomplete|Ambiguous|Unknown|Unrecognized)|subcommand not found|command not found/i;
const DEFAULT_NAMES=new Set(Object.values(catalog).map(c=>c.name));
/** Real hostname shape (letters, digits, . _ -); passive rack items (blanks) are labels, not hosts. */
const HOSTNAME=/^[A-Za-z][A-Za-z0-9._-]{0,62}$/;
/** UI vocabulary verified against the built app's DOM (inspector tabs, Physical tab, Anatomy, Config sections, Desktop, Data Center, menus). */
const UI_WORDS=['Select','Physical','Config','CLI','Desktop','IP Configuration','Default Gateway','Subnet Mask','Anatomy','Status lights','Power on','Beacon','PSU','Fan','Insert…','Remove','Swap to',
 'Data Center','Rack elevation','Optics tray','Tools','Traffic generator','Access, DNS, web, time & monitoring','tick HTTP server (80)','Pick','Click','Connect','Delete','Pull','Drag','drag','Unplug','Plug','Or:','Remove the'];
const IFRE=/\b((?:GigabitEthernet|TenGigabitEthernet|TwentyFiveGigE|HundredGigE|Gi|Te|Twe|Hu|TenGi)\d[\d/:]*\d(?:\.\d+)?|eth\d+\/\d+\/\d+)\b/g;

type Rt=ReturnType<typeof createNetRuntime>;
function applyTask(e:Exercise,t:ExerciseTask,b:Board,rt:Rt):Board{
 let usedUi=false;
 for(const st of t.solution??[]){
  if(st.mode==='cli'){const dv=b.devices.find(x=>x.id===st.device);let s=dv&&needsSetup(dv)?consoleStartCli(dv):initialCli;for(const l of st.lines){const r=runLiveCli(b,st.device,s,l,rt);b=r.board;s=r.session;}}
  else if(st.mode==='host'){let hs:HostSession={};for(const l of st.lines){const r=runHostSession(b,rt,st.device,hs,l);b=r.board;hs=r.session;}}
  else if(!usedUi){const u=UI_SOLVERS[e.id]?.[t.id];if(u&&!t.check({board:b,rt}).ok){b=u(b);usedUi=true;}}
 }
 return b;
}
const cablesProblems=(b:Board,requireUp:boolean)=>b.cables.flatMap(c=>{const p=cableCompatibilityProblem(b,c);if(p)return [`cable ${c.id}: ${p}`];if(!requireUp)return [];const l=linkDetail(b,c);return l.up||/administratively down/.test(l.reason??'')?[]:[`cable ${c.id} down: ${l.reason}`];});
function portRefProblems(b:Board,text:string):string[]{
 const out:string[]=[];
 for(const m of text.matchAll(IFRE)){const tok=m[1].replace(/\.\d+$/,'');
  const exact=b.devices.some(d=>{const p=resolveIf(d,tok);return p!==undefined&&[cliName(d,p),realPortName(d,p)].some(n=>n.toLowerCase()===tok.toLowerCase());});
  if(!exact)out.push(`"${tok}" is not a real port name on this board${b.devices.some(d=>resolveIf(d,tok))?' (resolves, but not as the real/CLI spelling)':''}`);}
 return out;
}
const PROSE=/ on (?:both|each|all|\S+\d)| — | should | shows | is .*\?|…|\(or |\bfrom privileged\b| for /;
const CMD=/^(configure terminal|interface |switchport |ip |no |vlan |name |spanning-tree |router |network |hostname |enable |banner |line |password |login|copy |show |encapsulation |channel-group |access-list |username |crypto |ntp |logging |snmp-server |default-router |dns-server |transport |router-id |sudo |shutdown|standby |write memory|service |exec-timeout )/;
export function hintCommands(h:string):string[]{return h.replace(/\.$/,'').split(/\s*(?:→|;|, then |\bthen\b|, and | and (?=ip |no |show )|\/ (?=[a-z]))\s*/).map(x=>x.replace(/^(On \S+: |Global config: |In \S+: |On both: )/i,'').replace(/\.$/,'').replace(/\s*\([^)]*\)$/,'').replace(/, fix the cause$/,'').trim()).filter(x=>CMD.test(x)&&!PROSE.test(x));}

for(const e of EXERCISES){
 test(`audit ${e.id}: real hardware, hostnames, ports and UI wording`,()=>{
  const b=e.setup(),out:string[]=[];
  parseBoard(JSON.stringify(b));
  for(const d of b.devices){if(d.kind==='patch'||d.kind==='power')continue;if(DEFAULT_NAMES.has(d.name.replace(/ \d+$/,'')))out.push(`default device name "${d.name}"`);if(!HOSTNAME.test(d.name))out.push(`"${d.name}" is not a valid hostname`);}
  for(const t of e.tasks){
   for(const s of [t.title,t.hint??'',t.why??''])out.push(...portRefProblems(b,s).map(x=>`${t.id}: ${x}`));
   if(t.focus&&!b.devices.some(d=>d.id===t.focus!.device))out.push(`${t.id}: focus device ${t.focus.device} does not exist`);
   if(t.focus?.port){const d=b.devices.find(x=>x.id===t.focus!.device);if(d&&!ports(d).includes(t.focus.port))out.push(`${t.id}: focus port ${t.focus.port} is not on ${d.name}`);}
   for(const st of t.solution??[])if(st.mode==='ui')for(const l of st.lines){
    out.push(...portRefProblems(b,l).map(x=>`${t.id} ui: ${x}`));
    const pick=l.match(/^Pick (.+?)(?: from the cable tray| in the tray| and | \(|$)/);if(pick&&!TRAY.some(k=>CABLE_TYPES[k].label===pick[1]))out.push(`${t.id} ui: "${pick[1]}" is not a cable-tray label`);
    for(const [i,seg] of l.split(/\s*→\s*/).entries()){const head=seg.trim();if(!head||(i>0&&/^[a-z]/.test(head)))continue;
     const ok=UI_WORDS.some(w=>head.startsWith(w))||b.devices.some(d=>head.startsWith(d.name)||head.startsWith(d.name.split('.')[0]))||/^(Rack|OpenU|U\d|PSU|Fan|Ethernet|eth|Gi|Te|Twe|Hu|PP\d|LC|Default|Subnet|check|SYST|both|every|\d)/.test(head);
     if(!ok)out.push(`${t.id} ui: "${head}" does not name a real UI control, device or port`);}
   }
  }
  assert.deepEqual(out,[]);
 });
 test(`audit ${e.id}: model answer solves every task and leaves valid, lit cabling`,()=>{
  let b=e.setup();const rt=createNetRuntime(),out:string[]=[];
  for(const t of e.tasks){b=applyTask(e,t,b,rt);const c=t.check({board:b,rt});if(!c.ok)out.push(`${t.id}: ${c.detail}`);}
  out.push(...cablesProblems(b,true));
  assert.deepEqual(out,[]);
 });
 test(`audit ${e.id}: every CLI command in a hint parses in that vendor's CLI`,()=>{
  const out:string[]=[];const tok2=(l:string)=>l.trim().split(/\s+/).slice(0,2).join(' ').toLowerCase();
  let b0=e.setup();const rt=createNetRuntime();
  for(const t of e.tasks){
   const cmds=t.hint?hintCommands(t.hint):[],steps=(t.solution??[]).filter(s=>s.mode==='cli');
   if(cmds.length&&!steps.length)out.push(`${t.id}: hint shows CLI (${cmds[0]}) but the model answer has no CLI step`);
   for(const h of cmds){if(!steps.length)break;
    const st=steps.find(s=>s.lines.some(l=>tok2(l)===tok2(h)||l.trim().toLowerCase()===h.toLowerCase()))??steps[0];
    const idx=st.lines.findIndex(l=>tok2(l)===tok2(h)||l.trim().toLowerCase()===h.toLowerCase());
    const dv=b0.devices.find(x=>x.id===st.device);let b=b0,ss=dv&&needsSetup(dv)?consoleStartCli(dv):initialCli;
    const prefix=idx>=0?st.lines.slice(0,idx):(/^(show|copy|write|sudo|configure)/.test(h)?[]:['configure terminal']);
    for(const l of prefix){const r=runLiveCli(b,st.device,ss,l,rt);b=r.board;ss=r.session;}
    const r=runLiveCli(b,st.device,ss,h,rt);if(CLI_ERR.test(r.output))out.push(`${t.id}: hint command "${h}" → ${r.output.split('\n').find(x=>CLI_ERR.test(x))?.trim()}`);
   }
   b0=applyTask(e,t,b0,rt);
  }
  assert.deepEqual(out,[]);
 });
}

for(const l of LAB_PRESETS){
 test(`audit lab ${l.id}: valid hardware, lit cabling, real power and a clean health check`,()=>{
  const b=l.make(),out:string[]=[];
  parseBoard(JSON.stringify(b));
  for(const d of b.devices){if(['patch','power'].includes(d.kind))continue;if(DEFAULT_NAMES.has(d.name.replace(/ \d+$/,'')))out.push(`default device name "${d.name}"`);if(!HOSTNAME.test(d.name))out.push(`"${d.name}" is not a valid hostname`);
   if(!d.modelKey&&!(d as Device&{reference?:string}).reference&&['switch','router','firewall'].includes(d.kind))out.push(`${d.name} has no explicit hardware model`);}
  out.push(...cablesProblems(b,true));
  for(const r of b.racks){if(r.standard==='orv3')continue;const gear=b.devices.filter(d=>d.rack===r.id&&!isPdu(d)&&powerProfile(d).feed==='ac'&&(psuFeeds(b,d)?.length??0)>0);if(!gear.length)continue;
   const feeds=new Set(b.devices.filter(d=>d.rack===r.id&&isPdu(d)).map(pduFeed));if(!feeds.has('A')||!feeds.has('B'))out.push(`${r.name}: needs PDU A and PDU B`);
   for(const d of gear){const f=psuFeeds(b,d)??[];if(f.some(x=>!x.fed))out.push(`${d.name}: PSU ${f.find(x=>!x.fed)!.psu} not corded`);else if(f.length>1&&new Set(f.map(x=>x.feed)).size<2)out.push(`${d.name}: both PSUs on one feed`);}}
  const errs=diagnose(b,{rt:createNetRuntime()}).findings.filter(f=>f.severity==='error');out.push(...errs.map(f=>`doctor: ${f.title}`));
  assert.deepEqual(out,[]);
 });
}

test('audit checkers catch bad wording (self-test)',()=>{
 const b=parseBoard(JSON.stringify(EXERCISES.find(e=>e.id==='cable-small-office')!.setup()));
 assert.equal(portRefProblems(b,'SW1 GigabitEthernet1/0/1 and R1 TenGigabitEthernet0/0/4').length,0);
 assert.equal(portRefProblems(b,'SW1 GigabitEthernet9/9/9').length,1);
 assert.equal(portRefProblems(b,'R1 TenGi0/0/4').length,1,'non-real abbreviation is flagged');
 assert.ok(!TRAY.some(k=>CABLE_TYPES[k].label==='100G QSFP28 DAC'));
 assert.deepEqual(hintCommands('interface Gi1/0/1 → switchport mode access → show vlan brief on SW2'),['interface Gi1/0/1','switchport mode access']);
});
test('live guide holds the rack-power-first nag while an exercise is open (QA D-12)',async()=>{
 const {liveSuggestion}=await import('../src/liveGuide.ts');
 const b=EXERCISES.find(e=>e.id==='rack-and-stack')!.setup();const racked={...b,devices:b.devices.map(d=>d.id==='sw1'?{...d,rack:'rk1',unit:41}:d)};
 assert.match(liveSuggestion(racked,{view:'dc'}).title,/Power|PDU|cord/i);
 assert.doesNotMatch(liveSuggestion(racked,{view:'dc',exercise:true}).title,/Power .* first|PDU/i);
});
