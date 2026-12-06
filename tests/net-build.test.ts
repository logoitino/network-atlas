/* From-scratch builds: starting from the planner's unconfigured build (devices + cabling only), repeatedly applying
   the advisor's top suggestion — through the device CLI where it parses, else its apply — must reach a healthy
   network for every tier: doctor has no errors, every host has an address and reaches its gateway and the internet. */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {planNetwork} from '../src/planner/index.ts';
import {defaultRequest} from '../src/planner/types.ts';
import type {Board} from '../src/board.ts';
import {nextBestActions,type Advice} from '../src/net/advisor.ts';
import {diagnose} from '../src/net/doctor.ts';
import {createNetRuntime,isInternetNode} from '../src/net/engine.ts';
import {buildCtx,isHostDev} from '../src/net/topology.ts';
import {buildPlan} from '../src/net/build.ts';
import {runLiveCli,initialCli,type CliSession} from '../src/manage.ts';
import {flavorOf} from '../src/cli/common.ts';

type Tier='home'|'small-business'|'commercial'|'enterprise'|'data-center';
/** The planner's unconfigured build (`{unconfigured:true}` when the planner supports it), else its build with every
    non-provider device wiped back to factory defaults — the ISP side stays configured, as it is the provider's. */
export function unconfigured(t:Tier):Board{
 const plan=(planNetwork as unknown as (r:unknown,o?:{unconfigured?:boolean})=>{board:Board})(defaultRequest(t),{unconfigured:true});
 const b=structuredClone(plan.board),c=buildCtx(b),prov=new Set(b.devices.filter(d=>isInternetNode(c,d)).map(d=>d.id));
 for(const d of b.devices){if(prov.has(d.id))continue;delete (d as {net?:unknown}).net;delete (d as {portProfiles?:unknown}).portProfiles;}
 return b;}
const BAD=/^% |% Invalid|% Incomplete|% Ambiguous|% Unknown|Command fail|Unknown action|Invalid syntax|Unknown command|unknown command|syntax error/m;
/** Apply one advice: IOS-family CLI first (every line must parse and the result must match the structured apply on the target), else the structured apply. */
function applyAdvice(b:Board,a:Advice,rt:ReturnType<typeof createNetRuntime>):{board:Board;viaCli:boolean}{
 const target=a.apply!(b);
 if(a.cli?.length&&a.cli.every(x=>flavorOf(b.devices.find(d=>d.id===x.device)!)==='ios')){let y=b,ok=true;
  for(const blk of a.cli){let s:CliSession=initialCli;for(const line of ['enable',...blk.lines]){const r=runLiveCli(y,blk.device,s,line,rt);if(BAD.test(r.output)){ok=false;break;}y=r.board;s=r.session;}if(!ok)break;}
  // the CLI result is used when it fully realises the step (the plan then reports it done); otherwise the structured apply
  if(ok&&!buildPlan(y).steps.some(st=>st.id===a.id&&!st.done))return {board:y,viaCli:true};}
 return {board:target,viaCli:false};}
function renew(b:Board,rt:ReturnType<typeof createNetRuntime>):Board{for(const d of b.devices)if(d.net?.host?.mode==='dhcp'&&!d.net.lease)b=rt.dhcpRenew(b,d.id).board;return b;}

function build(t:Tier,maxSteps:number){let b=unconfigured(t);const rt=createNetRuntime();let steps=0,viaCli=0;const titles:string[]=[];
 assert.ok(buildPlan(b).active,`${t}: plan recognises the factory-fresh build`);
 for(;steps<=maxSteps;steps++){const a=nextBestActions(b,{limit:1,rt})[0];if(!a||a.priority<60||!a.apply)break;
  assert.ok(a.cli&&a.why&&a.verify,`${t}: advice "${a.title}" carries CLI, why and verify`);titles.push(a.title);
  const r=applyAdvice(b,a,rt);b=renew(r.board,rt);if(r.viaCli)viaCli++;}
 assert.ok(steps<=maxSteps,`${t}: converged in ${steps} steps (max ${maxSteps}); last: ${titles.slice(-3).join(' | ')}`);
 return {b,rt,steps,viaCli,titles};}
function healthy(t:Tier,b:Board,rt:ReturnType<typeof createNetRuntime>){
 const d=diagnose(b,{rt});assert.deepEqual(d.findings.filter(f=>f.severity==='error').map(f=>f.title),[],`${t}: doctor errors`);
 const c=buildCtx(b),prov=new Set(b.devices.filter(x=>isInternetNode(c,x)).map(x=>x.id));
 const hosts=b.devices.filter(h=>isHostDev(h)&&!prov.has(h.id)&&h.kind!=='ap');
 for(const h of hosts){const a=rt.hostAddress(b,h.id);assert.ok(a.ip&&a.gateway,`${t}: ${h.name} has an address (${JSON.stringify(a)})`);
  assert.ok(rt.ping(b,h.id,a.gateway!,{count:2}).ok,`${t}: ${h.name} reaches its gateway ${a.gateway}`);
  if(t!=='data-center')assert.ok(rt.ping(b,h.id,'8.8.8.8',{count:3}).ok,`${t}: ${h.name} reaches the internet`);}
 if(t==='data-center'){const s=hosts.filter(h=>h.kind==='server');const far=rt.hostAddress(b,s[s.length-1].id).ip!;assert.ok(rt.ping(b,s[0].id,far,{count:3}).ok,'server to server across the fabric (ECMP)');}
 return d;}

for(const [t,max] of [['home',15],['small-business',25],['commercial',70],['enterprise',170],['data-center',60]] as [Tier,number][])
 test(`from scratch — ${t}: advisor walks a full build to a healthy network`,()=>{const r=build(t,max);healthy(t,r.b,r.rt);
  assert.ok(!nextBestActions(r.b,{limit:20}).some(a=>a.priority>=60&&(a.kind==='setup'||a.kind==='fix')),`${t}: nothing important left`);
  console.log(t,"steps",r.steps,"via IOS CLI",r.viaCli);if(t==="commercial"||t==="enterprise")assert.ok(r.viaCli>0,`${t}: some steps applied through the real IOS CLI (${r.viaCli}/${r.steps})`);});

test('build advice speaks each device\'s own CLI (IOS, NX-OS, FortiOS, PAN-OS, FTD/ASA-style, GUI)',()=>{
 const pick=(t:Tier,re:RegExp)=>buildPlan(unconfigured(t)).steps.find(s=>re.test(s.id))!;
 assert.match(pick('commercial','build:gw:core-1,core-2:core-1'.length?/^build:gw:core-1,core-2:/:/x/).cli[0].lines.join('\n'),/interface Vlan10\n ip address 10\.\d+\.10\.2 255\.255\.255\.0\n standby 10 ip 10\.\d+\.10\.1/);
 assert.match(pick('commercial',/^build:nat:/).cli[0].lines.join('\n'),/config firewall policy[\s\S]*set nat enable/,'FortiGate NAT as a firewall policy');
 assert.match(pick('enterprise',/^build:nat:fw-1/).cli[0].lines.join('\n'),/set rulebase nat rules PAT/,'PAN-OS NAT rule');
 assert.match(pick('data-center',/^build:bgp:.*spine-1/).cli[0].lines.join('\n'),/feature bgp\nrouter bgp 65000[\s\S]*maximum-paths 64/,'NX-OS eBGP with ECMP');
 assert.match(pick('home',/^build:wan:/).cli[0].lines.join('\n'),/Web UI/,'consumer router: GUI steps');
 const s=pick('small-business',/^build:l2:acc-1/);assert.match(s.cli[0].lines.join('\n'),/switchport voice vlan 20[\s\S]*channel-group 1 mode active/);assert.match(s.verify.command,/show interfaces trunk/);
});

test('physical path advice: an over-length copper run gets a fibre/optic suggestion with its length',()=>{
 let b=unconfigured('small-business');const acc2=b.devices.find(d=>d.id==='acc-2')!;const pc2=b.devices.find(d=>/PC-2/.test(d.name))!;
 b={...b,devices:b.devices.map(d=>d.id===pc2.id?{...d,x:acc2.x+5200,rack:''}:d)};
 const a=nextBestActions(b,{limit:30}).find(x=>x.id.startsWith('path:copper-reach:'));assert.ok(a,'advice present');assert.match(a!.title,/\d+ m copper run/);assert.match(a!.why,/100 m/);
});
