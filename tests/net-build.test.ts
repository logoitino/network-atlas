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
import {runLiveCli,runHostSession,consoleStartCli,cliAccess,type CliSession,type HostSession} from '../src/manage.ts';
import {flavorOf} from '../src/cli/common.ts';
import {newLab,place,cable,cli,sh} from './scenario-net-kit.ts';

type Tier='home'|'small-business'|'commercial'|'enterprise'|'data-center';
type Vendor='cisco'|'juniper'|'aruba'|'mixed'|'arista';
/** The planner's unconfigured build: devices placed and cabled with factory configs (hosts on DHCP, ISP side configured). */
export function unconfigured(t:Tier,vendor?:Vendor):Board{return structuredClone(planNetwork({...defaultRequest(t),...(vendor?{vendor}:{})},{unconfigured:true}).board);}
const BAD=/^% (Invalid|Incomplete|Ambiguous|Unknown|Bad|Inconsistent|Error|Please|Access VLAN does not exist)|% Invalid|% Incomplete|% Ambiguous|% Unknown|Command fail|Unknown action|Invalid syntax|Unknown command|unknown command|syntax error|error: configuration check-out failed|Commit failed|Validation Error|Cannot find device|Error: /m;
const GUI=new Set(['webui','unifi','none','ftd']); /* FTD: configured in FDM/FMC (the diagnostic CLI is read-only) */
type RT=ReturnType<typeof createNetRuntime>;
/** Apply one advice through each device's own CLI (network OS via the console, endpoints/APs via their shell);
    only consumer GUI gear — or an advice without CLI — uses the structured apply. */
function applyAdvice(b:Board,a:Advice,rt:RT):{board:Board;viaCli:boolean;why?:string}{
 if(!a.cli?.length||a.cli.some(x=>GUI.has(flavorOf(b.devices.find(d=>d.id===x.device)!))))return {board:a.apply!(b),viaCli:false,why:'gui'};
 let y=b;
 for(const blk of a.cli){const d=y.devices.find(x=>x.id===blk.device)!;
  if(isHostDev(d)){let hs:HostSession={};for(const line of blk.lines){const r=runHostSession(y,rt,blk.device,hs,line);if(BAD.test(r.output))return {board:a.apply!(b),viaCli:false,why:`${d.name}> ${line}: ${r.output.slice(0,160)}`};y=r.board;hs=r.session;}continue;}
  let s:CliSession=consoleStartCli(d);if(s.setup){const r=runLiveCli(y,blk.device,s,'no',rt);y=r.board;s=r.session;}
  for(const line of ['enable',...blk.lines]){if(/^[#!]/.test(line.trim()))continue;const r=runLiveCli(y,blk.device,s,line,rt);if(line!=='enable'&&BAD.test(r.output))return {board:a.apply!(b),viaCli:false,why:`${d.name}# ${line}: ${r.output.split('\n').slice(-3).join(' / ').slice(0,200)}`};y=r.board;s=r.session;}}
 // a build step must actually be complete afterwards (vendor-neutral check of what the engine sees)
 const st=buildPlan(y).steps.find(x=>x.id===a.id);if(st&&!st.done)return {board:a.apply!(b),viaCli:false,why:`${a.id}: CLI parsed but the step is not complete`};
 return {board:y,viaCli:true};}
function renew(b:Board,rt:RT):Board{for(const d of b.devices)if(d.net?.host?.mode==='dhcp'&&!d.net.lease)b=rt.dhcpRenew(b,d.id).board;return b;}

function build(t:Tier,maxSteps:number,vendor?:Vendor){let b=unconfigured(t,vendor);const rt=createNetRuntime();let steps=0,viaCli=0,gui=0;const titles:string[]=[],fallbacks:string[]=[],ids:string[]=[];
 assert.ok(buildPlan(b).active,`${t}: plan recognises the factory-fresh build`);
 for(;steps<=maxSteps;steps++){const list=nextBestActions(b,{limit:40,rt});const a=list[0]&&list[0].priority>=60?list[0]:list.find(x=>x.id.startsWith('build:')); /* then the optional build steps (Wi-Fi, SSH management) too */if(!a||!a.apply)break;
  {const gui=GUI.has(flavorOf(b.devices.find(d=>d.id===a.target.device)!))||!['cli','shell'].includes(cliAccess(b.devices.find(d=>d.id===a.target.device)!)); /* web-UI / controller gear: configured in its UI, so no CLI lines */
   assert.ok((a.cli||gui)&&a.why&&(a.verify||gui),`${t}: advice "${a.title}" carries CLI, why and verify`);}titles.push(a.title);ids.push(a.id);
  const r=applyAdvice(b,a,rt);b=renew(r.board,rt);if(r.viaCli)viaCli++;else if(r.why==='gui')gui++;else fallbacks.push(r.why!);}
 {const rep=ids.filter((x,i)=>ids.indexOf(x)!==i);assert.deepEqual(rep,[],`${t}: a build step had to be applied twice (steps undo each other): ${rep.join(', ')}`);}
 assert.ok(steps<=maxSteps,`${t}: converged in ${steps} steps (max ${maxSteps}); last: ${titles.slice(-3).join(' | ')}`);
 return {b,rt,steps,viaCli,gui,fallbacks,titles};}
function healthy(t:Tier,b:Board,rt:RT){
 const d=diagnose(b,{rt});assert.deepEqual(d.findings.filter(f=>f.severity==='error').map(f=>f.title),[],`${t}: doctor errors`);
 const c=buildCtx(b),prov=new Set(b.devices.filter(x=>isInternetNode(c,x)).map(x=>x.id));
 const hosts=b.devices.filter(h=>isHostDev(h)&&!prov.has(h.id)&&h.kind!=='ap');
 for(const h of hosts){const a=rt.hostAddress(b,h.id);assert.ok(a.ip&&a.gateway,`${t}: ${h.name} has an address (${JSON.stringify(a)})`);
  assert.ok(rt.ping(b,h.id,a.gateway!,{count:2}).ok,`${t}: ${h.name} reaches its gateway ${a.gateway}`);
  /* cameras are isolated (CAMERAS-IN, 2026-12-12): their gateway and the server VLAN only, no internet */
  const cam=/(^|-)CAM-\d/.test(h.name);
  if(t!=='data-center')assert.equal(rt.ping(b,h.id,'8.8.8.8',{count:3}).ok,!cam,`${t}: ${h.name} ${cam?'does not reach':'reaches'} the internet`);}
 if(t==='data-center'){const s=hosts.filter(h=>h.kind==='server');const far=rt.hostAddress(b,s[s.length-1].id).ip!;assert.ok(rt.ping(b,s[0].id,far,{count:3}).ok,'server to server across the fabric (ECMP)');}
 return d;}

/* data centre: leaf pairs (MLAG/vPC racks) double the per-leaf steps — 8 leaves, 4 spines, 2 border leaves, 2 edges, firewalls */
const VARIANTS:[Tier,Vendor|undefined,number,string][]=[
 ['home',undefined,15,'consumer Wi-Fi router (GUI) + UniFi switch'],
 ['small-business','cisco',25,'Firepower FTD + Catalyst 9300'],
 ['small-business','mixed',25,'FortiGate + FortiSwitch'],
 ['small-business','juniper',25,'FortiGate + Juniper EX2300'],
 ['commercial','cisco',70,'FortiGate + Catalyst 9500/9300'],
 ['commercial','aruba',70,'FortiGate + Aruba CX 8325/6300'],
 ['commercial','juniper',70,'FortiGate + Juniper QFX/EX'],
 ['commercial','arista',70,'FortiGate + Arista campus (was built as a DC fabric; HANDOFF 8b)'],
 ['enterprise','cisco',200,'Palo Alto + Catalyst + ISR'],
 ['enterprise','juniper',200,'Palo Alto + Juniper QFX/EX access + ISR'],
 ['enterprise','aruba',200,'Palo Alto + Aruba CX + ISR'],
 ['enterprise','arista',200,'Palo Alto + Arista campus + ISR'],
 ['data-center','cisco',90,'Nexus 9000 spine/leaf'],
 ['data-center','mixed',90,'Arista 7050/7280 spine/leaf'],
 ['data-center','juniper',90,'Juniper QFX spine/leaf'],
 ['data-center','aruba',90,'Aruba CX spine/leaf']];
for(const [t,v,max,label] of VARIANTS)
 test(`from scratch — ${t}${v?` (${v})`:''}: ${label} — every step through the device's own CLI, healthy at the end`,()=>{const r=build(t,max,v);healthy(t,r.b,r.rt);
  console.log(`${t}/${v??"default"}: steps ${r.steps}, via CLI ${r.viaCli}, GUI ${r.gui}, fallbacks ${r.fallbacks.length}`);for(const f of [...new Set(r.fallbacks.map(x=>x.slice(0,230)))].slice(0,6))console.log("   FB",f);
  assert.deepEqual(r.fallbacks,[],`${t}/${v}: every non-GUI step applied through its CLI`);
  {const left=nextBestActions(r.b,{limit:20,rt:r.rt}).filter(a=>a.priority>=60&&(a.kind==="setup"||a.kind==="fix")&&!/^doctor:(power:|design:(spof|oversub))/.test(a.id)); /* rack power redundancy, single points of failure and oversubscription are design/hardware choices, not configuration */assert.deepEqual(left.map(a=>`${a.priority} ${a.id} ${a.title}`),[],`${t}: nothing important left`);}});

test('build advice speaks each device\'s own CLI (IOS, NX-OS, EOS, Junos, AOS-CX, FortiOS, PAN-OS, FTD, GUI)',()=>{
 const pick=(t:Tier,v:Vendor|undefined,re:RegExp)=>{const st=buildPlan(unconfigured(t,v)).steps.find(s=>re.test(s.id));assert.ok(st,`${t}/${v}: step ${re}`);return st!.cli.map(c=>c.lines.join('\n')).join('\n');};
 assert.match(pick('commercial','cisco',/^build:gw:core-1,core-2:core-1/),/interface Vlan10\n ip address 10\.\d+\.10\.2 255\.255\.255\.0\n standby 10 ip 10\.\d+\.10\.1/,'IOS SVI + HSRP');
 assert.match(pick('commercial','cisco',/^build:nat:/),/config firewall policy[\s\S]*set nat enable/,'FortiGate NAT as a firewall policy');
 assert.match(pick('commercial','cisco',/^build:ospf:fw-1/),/config router ospf[\s\S]*set default-information-originate enable/,'FortiOS OSPF');
 assert.match(pick('commercial','aruba',/^build:gw:core-1,core-2:core-1/),/interface vlan 10\n no shutdown\n ip address 10\.\d+\.10\.2\/24\n active-gateway ip 10\.\d+\.10\.1/,'AOS-CX active gateway');
 assert.match(pick('enterprise','cisco',/^build:nat:fw-1/),/set rulebase nat rules PAT/,'PAN-OS NAT rule');
 assert.match(pick('enterprise','juniper',/^build:gw:b1-dist-1,b1-dist-2:b1-dist-1/),/set interfaces irb unit 10 family inet address 10\.1\.10\.2\/24 vrrp-group 10 virtual-address 10\.1\.10\.1/,'Junos irb + VRRP');
 assert.match(pick('data-center','cisco',/^build:bgp:.*spine-1/),/feature bgp\nrouter bgp 65000[\s\S]*maximum-paths 64/,'NX-OS eBGP with ECMP');
 assert.match(pick('data-center','mixed',/^build:bgp:.*spine-1/),/router bgp 65000\n router-id \S+\n maximum-paths 64/,'EOS eBGP');
 {const ftd=buildPlan(unconfigured('small-business','cisco')).steps.find(x=>/^build:wan:/.test(x.id))!;assert.equal(ftd.cli.length,0,'FTD: no CLI (diagnostic CLI is read-only)');assert.match(ftd.why,/Firepower Device Manager/);}
 assert.match(pick('home',undefined,/^build:wan:/),/Web UI/,'consumer router: GUI steps');
 const s=pick('small-business','cisco',/^build:l2:acc-1/);assert.match(s,/switchport voice vlan 20[\s\S]*channel-group 1 mode active/);
});

test('DHCP: `ip dhcp excluded-address` is global — typed before the pool exists, it still applies to the pool (IOS)',()=>{
 const L=newLab();place(L,'router','R1','c8300-2n2s-4t2x');place(L,'switch','SW','c9300-48p');place(L,'workstation','PC1','optiplex-7010t');cable(L,'r1','Cu2','sw','Cu24');cable(L,'pc1','Cu1','sw','Cu1');
 cli(L,'r1',['configure terminal','ip dhcp excluded-address 192.168.5.1 192.168.5.100','interface GigabitEthernet0/0/1','ip address 192.168.5.1 255.255.255.0','no shutdown','exit','ip dhcp pool P','network 192.168.5.0 255.255.255.0','default-router 192.168.5.1','end']);
 assert.match(sh(L,'pc1','ipconfig /renew').out,/IPv4 Address[ .]*: 192\.168\.5\.101/);
 // the engine honours the device-wide list even when a pool carries no exclusions of its own
 const r1=L.b.devices.find(d=>d.id==='r1')!;r1.net!.dhcpPools=r1.net!.dhcpPools!.map(p=>({...p,excluded:[]}));r1.net!.dhcpExcluded=['192.168.5.1-192.168.5.150'];
 const pc=L.b.devices.find(d=>d.id==='pc1')!;delete pc.net!.lease;assert.equal(L.rt.dhcpRenew(L.b,'pc1').board.devices.find(d=>d.id==='pc1')!.net!.lease!.ip,'192.168.5.151');
});

test('physical path advice: an over-length copper run gets a fibre/optic suggestion with its length',()=>{
 let b=unconfigured('small-business');const acc2=b.devices.find(d=>d.id==='acc-2')!;const pc2=b.devices.find(d=>/PC-2/.test(d.name))!;
 b={...b,devices:b.devices.map(d=>d.id===pc2.id?{...d,x:acc2.x+5200,rack:''}:d)};
 const a=nextBestActions(b,{limit:30}).find(x=>x.id.startsWith('path:copper-reach:'));assert.ok(a,'advice present');assert.match(a!.title,/\d+ m copper run/);assert.match(a!.why,/100 m/);
});

test('from scratch — home: the Wi-Fi router serves HOME + HOME-GUEST itself; guests are isolated on 192.168.30.0/24; the unmanaged switch is left alone',()=>{
 const r=build('home',15);const b=r.b,rt=r.rt;const gw=b.devices.find(d=>d.name==='Wi-Fi router')!,sw=b.devices.find(d=>/unmanaged/i.test(d.name))!;
 assert.deepEqual((gw.net?.ssids??[]).map(s=>`${s.name}:${s.vlan}`).sort(),['HOME-GUEST:30','HOME:1']);
 const g=b.devices.find(d=>d.name==='GUEST-LAPTOP-1')!,pc=b.devices.find(d=>d.name==='PC-1')!;const ga=rt.hostAddress(b,g.id),pa=rt.hostAddress(b,pc.id);
 assert.match(ga.ip??'',/^192\.168\.30\./);assert.ok(rt.ping(b,g.id,'8.8.8.8',{count:2}).ok,'guest reaches the internet');
 assert.ok(!rt.ping(b,g.id,pa.ip!,{count:2}).ok,'guest cannot reach the home LAN');
 assert.ok(!r.titles.some(t=>t.includes(sw.name)),'no step for the unmanaged switch');assert.equal(sw.portProfiles,undefined);});

test('engine-protocols-3: the redundant-gateway build step names the protocol its own CLI configures (HSRP on Cisco, VRRP on Junos, VSX active gateway on AOS-CX)',()=>{
 const want:Record<string,{label:RegExp;cli:RegExp}>={cisco:{label:/HSRP/,cli:/standby \d+ ip|hsrp \d+/},juniper:{label:/VRRP/,cli:/vrrp-group \d+ virtual-address/},aruba:{label:/VSX active gateway/,cli:/active-gateway ip/}};
 for(const [vendor,w] of Object.entries(want)){const b=unconfigured('enterprise',vendor as Vendor);const steps=buildPlan(b).steps.filter(s=>/^build:gw:/.test(s.id)&&(s.cli?.[0]?.lines??[]).some(l=>w.cli.test(l)));
  assert.ok(steps.length,`${vendor}: a redundant gateway step`);
  for(const s of steps){assert.match(s.title,w.label,`${vendor}: ${s.title}`);assert.match(s.why,w.label,`${vendor}: ${s.why}`);if(vendor!=='cisco'){assert.doesNotMatch(s.title,/HSRP/,`${vendor}: ${s.title}`);assert.doesNotMatch(s.why,/HSRP/,`${vendor}: ${s.why}`);}}}});

test('checker follow-up: on Arista (EOS defaults to MSTP) the build plan roots the tree with the MST instance, never the no-op per-VLAN form or the IOS spelling',()=>{
 const b=unconfigured('enterprise','arista' as Vendor);const lines=buildPlan(b).steps.flatMap(s=>(s.cli??[]).flatMap(c=>c.lines));
 const stp=lines.filter(l=>/^spanning-tree (vlan|mst) .*priority/.test(l));
 assert.ok(stp.length,'an Arista build plan pins the STP root');
 for(const l of stp)assert.match(l,/^spanning-tree mst 0 priority \d+$/,`EOS MSTP root line: ${l}`);
});

test('checker B1: a build step\'s Apply leaves the same root line in running-config that its CLI types (EOS MST, IOS)',async()=>{
 const {runningConfig}=await import('../src/cli/ios.ts');
 for(const vendor of ['arista','cisco'] as const){const b=unconfigured('enterprise',vendor as Vendor);
  for(const s of buildPlan(b).steps){const root=(s.cli??[]).flatMap(c=>c.lines).find(l=>/^spanning-tree (vlan|vlan-id|mst) \S+ priority \d+$/.test(l));if(!root||!s.apply)continue;
   const after=s.apply(b),dev=after.devices.find(d=>JSON.stringify(d.net?.stp??null)+JSON.stringify(d.net?.mst??null)+JSON.stringify(d.net?.stpVlan??null)!==JSON.stringify(b.devices.find(o=>o.id===d.id)?.net?.stp??null)+JSON.stringify(b.devices.find(o=>o.id===d.id)?.net?.mst??null)+JSON.stringify(b.devices.find(o=>o.id===d.id)?.net?.stpVlan??null))!;assert.ok(dev,`${vendor}: ${s.title} changes a switch's STP`);
   // compare per VLAN / instance, not text: IOS prints one line per VLAN where the step typed a list
   const exp=(l:string)=>l.split(',').flatMap(r=>{const [a,z]=r.split('-').map(Number);return Array.from({length:(z??a)-a+1},(_,i)=>a+i);});
   const cfg=runningConfig(dev).split('\n'),m=root.match(/^spanning-tree (vlan|vlan-id|mst) (\S+) priority (\d+)$/)!;
   const have=new Map<string,string>();for(const l of cfg){const x=l.match(/^spanning-tree (vlan|vlan-id|mst) (\S+) priority (\d+)$/);if(x)for(const v of exp(x[2]))have.set(`${x[1]==='mst'?'mst':'vlan'}:${v}`,x[3]);}
   for(const v of exp(m[2]))assert.equal(have.get(`${m[1]==='mst'?'mst':'vlan'}:${v}`),m[3],`${vendor} ${dev.name}: after Apply running-config gives ${m[1]} ${v} priority ${m[3]} (step types "${root}")`);}}
});
