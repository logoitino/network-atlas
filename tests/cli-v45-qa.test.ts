/* v45 QA P1-8 sweep: every command the four deep labs tell the learner to type — how-to step text ("On X: cmd"), the
   drills, the Academy tickets' proof lines, the guide's CLI and the MOPs — is accepted by that device's CLI. */
import test from 'node:test';import assert from 'node:assert/strict';
import {planScenario} from '../src/planner/index.ts';
import {buildHowTo,deepDrills} from '../src/learn/howtos.ts';
import {TICKETS} from '../src/learn/academy.ts';
import {mopsFor} from '../src/planner/studio.ts';
import {runLiveCli,consoleStartCli} from '../src/manage.ts';
import {runHostCommand} from '../src/hostShell.ts';
import {createNetRuntime} from '../src/net/engine.ts';
import {flavorOf} from '../src/cli/common.ts';
import {make,blank,type Board,type Device} from '../src/board.ts';
type Any=any; // eslint-disable-line @typescript-eslint/no-explicit-any
const LABS=['bgp-te','mpls-l3vpn','dot1x-nac','multicast-video'] as const;
const REFUSED=/% ?Invalid|% ?Incomplete|% ?Unknown command|Unknown command:|syntax error|parse error|command not found|is not recognized|not found|Bad command|% Ambiguous/i;
/** "On PE-1: show ip route vrf RED, then show ip route vrf BLUE" → [[PE-1, show ip route vrf RED],[PE-1, show ip route vrf BLUE]] */
export function commandsInText(t:string):[string,string][]{const out:[string,string][]=[];const m=/^(?:On|From) ([A-Za-z0-9._-]+(?: \([^)]*\))?)(?: \([^)]*\))?: (.+)$/.exec(t.trim());if(!m)return out;const dev=m[1].replace(/ \(.*$/,'');
 for(let part of m[2].split(/, then |; then |, and then /)){part=part.replace(/\s+—.*$/,'').replace(/\s+\((?:leave|it|RED|BLUE|the|every|labels|only)[^)]*\)\s*$/,'').replace(/\s+(?:—|–|-{2}).*$/,'').trim();
  part=part.replace(/\s+\([^)]*$/,'').trim(); /* an unclosed aside: "ping 10.2.0.10 (BLUE-PC-2 answers" */
  if(!part||/^(send to|compare|watch|select|delete|put|power|leave)/i.test(part)||/ toward | → /.test(part))continue;if(!/^[a-z]/.test(part))continue;if(/<[^>]+>/.test(part))continue;out.push([dev,part]);}
 return out;}
function run(b:Board,d:Device,lines:string[],rt:Any):{line:string;out:string}[]{const res:{line:string;out:string}[]=[];const f=String(flavorOf(d));
 if(['workstation','server','phone'].includes(d.kind)&&f==='host'){for(const l of lines)res.push({line:l,out:runHostCommand(b,rt,d.id,l).output});return res;}
 let s:Any=consoleStartCli(d);const sec=(d.net as Any)?.enableSecret;const pre=f==='junos'||f==='nxos'?[]:['',...(f==='aruba'?['enable']:['enable',...(sec?[sec]:[])])];for(const l of pre)s=runLiveCli(b,d.id,s,l,rt).session;
 for(const l of lines){const r=runLiveCli(b,d.id,s,l,rt);s=r.session;res.push({line:l,out:r.output});}return res;}

test('every command the deep labs tell you to type is accepted on that device (how-to steps, drills, Academy proof lines, MOPs)',()=>{
 const rt=createNetRuntime();const bad:string[]=[];let n=0;
 for(const id of LABS){const plan=planScenario(id as Any);const b=plan.board;const by=(name:string)=>b.devices.find(d=>d.name===name)??b.devices.find(d=>d.id===name.toLowerCase());
  const want:[string,string,string][]=[];
  const h=buildHowTo(id as Any,'detailed');for(const st of (h as Any).steps??[])for(const u of st.do?.ui??[])for(const [dv,c] of commandsInText(u))want.push([dv,c,`how-to "${st.title}"`]);
  for(const st of deepDrills(id as Any,b))for(const u of st.do?.ui??[])for(const [dv,c] of commandsInText(u))want.push([dv,c,`drill "${st.title}"`]);
  for(const t of TICKETS.filter(x=>x.scenario===id))for(const f of t.faults)for(const c of (f as Any).proofLines??[])want.push([String((f as Any).device),c,`academy ${t.id}`]);
  for(const m of mopsFor(plan))for(const c of [...m.prechecks,...m.verify,...m.rollback].flatMap(x=>x.cli??[]))want.push([m.device,c,`MOP ${m.title}`]);
  for(const [dv,c,src] of want){const d=by(dv);if(!d){bad.push(`${id} ${src}: device ${dv} not in the lab`);continue;}n++;
   const r=run(b,d,[c],rt)[0];if(REFUSED.test(r.out))bad.push(`${id} ${src} ${d.name}: ${c} → ${r.out.split('\n').filter(Boolean).slice(0,2).join(' / ')}`);}}
 assert.ok(n>60,`swept ${n} commands`);assert.deepEqual(bad,[]);});

test('P1-8 commands: show ip mroute <group>, show ip cef vrf <vrf> <prefix>, show radius statistics',()=>{
 const rt=createNetRuntime();
 {const b=planScenario('multicast-video' as Any).board;const r2=b.devices.find(d=>d.name==='R2')??b.devices.find(d=>/^R\d/.test(d.name))!;const o=run(b,r2,['show ip mroute 239.1.1.1','show ip mroute 239.9.9.9','show ip mroute count'],rt);
  assert.match(o[0].out,/\(\*, 239\.1\.1\.1\)|\(\d+\.\d+\.\d+\.\d+, 239\.1\.1\.1\)/);assert.doesNotMatch(o[0].out,/239\.2\./);assert.match(o[1].out,/Group 239\.9\.9\.9 not found/);assert.match(o[2].out,/IP Multicast Statistics/);}
 {const b=planScenario('mpls-l3vpn' as Any).board;const pe=b.devices.find(d=>d.name==='PE-1')!;const o=run(b,pe,['show ip cef vrf RED 10.2.0.0','show ip cef vrf RED','show ip cef vrf NOPE 10.2.0.0'],rt);
  assert.match(o[0].out,/^10\.2\.0\.0\/24\n  nexthop \S+ \S+ label \S+/m);assert.match(o[1].out,/10\.1\.0\.0\/24/);assert.match(o[2].out,/does not exist/);}
 {const b=planScenario('multicast-video' as Any).board;const r3=b.devices.find(d=>d.name==='R3')!;const src=b.devices.find(d=>d.name==='SRC-1');const ip=(src?.net as Any)?.host?.ip??'10.10.10.10';const o=run(b,r3,[`show ip rpf ${ip}`],rt);assert.match(o[0].out,/RPF interface: \S+\n  RPF neighbor: \? \(\d/);}
 {const b=planScenario('dot1x-nac' as Any).board;const sw=b.devices.find(d=>d.name==='ACC-1')!;const o=run(b,sw,['show radius statistics'],rt);assert.match(o[0].out,/Access Accepts:\s+\d+/);assert.match(o[0].out,/RADIUS-1/i);}});

test('P1-7: ping vrf RED from PE-1 to the far customer site succeeds (sourced from the VRF interface)',()=>{
 const rt=createNetRuntime();const b=planScenario('mpls-l3vpn' as Any).board;const pe=b.devices.find(d=>d.name==='PE-1')!;const o=run(b,pe,['ping vrf RED 10.2.0.10','ping vrf BLUE 10.2.0.10'],rt);
 for(const x of o){assert.match(x.out,/Success rate is [1-9]\d* percent/,x.out);assert.match(x.out,/source address of 172\.1[67]\.1\.1/);}});

test('P1-1: show ip bgp keeps an inaccessible path (no *, no >) and the prefix view marks it (inaccessible)',()=>{
 const rt=createNetRuntime();let b:Board=planScenario('bgp-te' as Any).board;const e=b.devices.find(x=>x.name==='EDGE-A')!;let s:Any=consoleStartCli(e);
 for(const c of ['','enable',(e.net as Any).enableSecret,'configure terminal','router bgp 65010','no neighbor 10.255.0.11 next-hop-self','no neighbor 10.255.0.12 next-hop-self','end']){const r=runLiveCli(b,e.id,s,c,rt);b=r.board;s=r.session;}
 const rr=b.devices.find(x=>x.name==='RR-1')!;const o=run(b,rr,['show ip bgp','show ip bgp 8.8.8.8'],rt);
 assert.match(o[0].out,/^ {3}i8\.8\.8\.8\/32\s+192\.0\.2\.1 /m,'the unresolved path stays in the table without * or >');assert.match(o[0].out,/^ \*>i\s+10\.255\.0\.2 /m);
 assert.match(o[1].out,/192\.0\.2\.1 \(inaccessible\) from/);assert.match(o[1].out,/localpref 200, internal\n/);});

test('P1-9: NX-OS refuses IOS-only lines with the real error and names the NX-OS way',()=>{
 const d={...(planScenario('dc-evpn' as Any).board.devices.find(x=>String(x.modelKey).startsWith('nexus'))!)} as Device;const b={devices:[d],cables:[],racks:[]} as Any as Board;const rt=createNetRuntime();
 const o=run(b,d,['configure terminal','enable secret Cisco123','username netadmin privilege 15 secret Lab-Pass1','ip ssh version 2','ip domain name lab.local','spanning-tree mode pvst','service password-encryption','crypto key generate rsa modulus 2048',
  'username netadmin password Lab-Pass1 role network-admin','feature ssh','ip domain-name lab.local','spanning-tree mode rapid-pvst','ssh key rsa 2048'],rt);
 const want=[/role network-admin/,/role network-admin/,/feature ssh/,/ip domain-name/,/rapid-pvst/,/always stores passwords encrypted/,/ssh key rsa 2048/];
 for(let i=0;i<want.length;i++){assert.match(o[i+1].out,/% Invalid command at '\^' marker\./,o[i+1].line);assert.match(o[i+1].out,want[i],o[i+1].line);}
 for(const x of o.slice(8))assert.doesNotMatch(x.out,/Invalid|Incomplete/,x.line);});

test('P2-15: configure replace / rollback with no saved restore point explains how to make one',()=>{
 const rt=createNetRuntime();for(const [m,lines,re] of [['c9300-48p',['configure replace flash:pre-change.cfg force'],/Run the pre-check first: copy running-config flash:pre-change\.cfg/],['arista-720xp-48zc2',['configure replace flash:pre-change.cfg'],/copy running-config flash:pre-change\.cfg/],
  ['nexus-9336c-fx2',['rollback running-config checkpoint PRE-CHANGE'],/checkpoint PRE-CHANGE/],['cx6300m-48p',['checkpoint rollback pre-change'],/copy running-config checkpoint pre-change/]] as const){
  const d={...make('switch' as Any,0),id:'d',name:'SW',modelKey:m,net:{setupDone:true}} as Any as Device;const b={...blank(),devices:[d]} as Board;const o=run(b,d,[...lines],rt);assert.match(o.at(-1)!.out,re,`${m}: ${o.at(-1)!.out}`);}});
