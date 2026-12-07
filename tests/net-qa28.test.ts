/* v28 QA: STP loop storm consistency (ping/traceroute), controller-managed hardening, faultTargets, no hidden-cause
   leaks anywhere (doctor, advisor, performance), AI job notes consistent with numbers. */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {planNetwork} from '../src/planner/index.ts';
import {defaultRequest} from '../src/planner/types.ts';
import {createNetRuntime,type NetRuntimeX} from '../src/net/engine.ts';
import {diagnose} from '../src/net/doctor.ts';
import {nextBestActions} from '../src/net/advisor.ts';
import {performanceReport} from '../src/net/perf.ts';
import {FAULT_CATALOG} from '../src/net/faults.ts';
import {faultTargets as ftCore} from '../src/net/faults.ts';
const faultTargets=(b:Parameters<typeof ftCore>[0],c:Parameters<typeof ftCore>[1])=>ftCore(b,c).map(x=>({label:x.label,target:x.t}));
import {psuBays} from '../src/hardware.ts';
import {gb300Nvl72PodPreset} from '../src/presets.ts';
import {ports,type Board} from '../src/board.ts';

const rtx=()=>createNetRuntime() as NetRuntimeX;
const leased=(t:'small-business'|'commercial'|'home')=>{const rt=rtx();let b=planNetwork(defaultRequest(t)).board;for(const d of b.devices.filter(d=>d.net?.host?.mode==='dhcp')){const r=rt.dhcpRenew(b,d.id);if(r.result.ok)b=r.board;}return {rt,b};};

test('STP loop: a broadcast storm takes the looped VLANs down for ping AND traceroute alike; storm-control on the loop keeps traffic flowing',()=>{
 const {rt,b}=leased('commercial');const pc=b.devices.find(d=>d.name==='PC-1')!.id;assert.ok(rt.ping(b,pc,'8.8.8.8',{count:3}).ok);
 const bi=rt.inject(b,{cause:'stp-loop',target:{device:'acc-1-1'}});const p=rt.ping(bi,pc,'8.8.8.8',{count:3}),t=rt.traceroute(bi,pc,'8.8.8.8');
 assert.equal(p.ok,false,'storm: pings lost');assert.ok(p.events.some(e=>/broadcast storm in VLAN/.test(e.reason??'')));assert.equal(t.ok,false,'traceroute fails the same way');
 assert.ok(diagnose(bi).findings.some(f=>/Layer 2 loop in VLAN 10/.test(f.title)));
 // storm-control broadcast 1 % on every inter-switch port: the storm is capped, unicast keeps working
 const sc:Board={...bi,devices:bi.devices.map(d=>{if(d.kind!=='switch')return d;const ifs={...d.net?.ifaces};for(const p of ports(d))ifs[p]={...ifs[p],storm:{broadcast:1}} as never;return {...d,net:{...d.net,ifaces:ifs}};})};
 assert.ok(rtx().ping(sc,pc,'8.8.8.8',{count:3}).ok,'storm-control limits the storm');});

test('controller / web-managed devices get an admin-password step in their own UI, never "enable secret" CLI advice',()=>{
 const b=planNetwork(defaultRequest('home')).board;const gui=b.devices.filter(d=>['switch','router','firewall'].includes(d.kind)&&!/isp|internet/i.test(d.name));
 const fs=diagnose(b).findings;for(const d of gui){assert.ok(!fs.some(f=>f.devices.includes(d.id)&&/^sec:(enable-secret|vty|pw-encryption|http-server|ssh)/.test(f.id)),d.name);}
 const ap=fs.find(f=>f.id.startsWith('sec:admin-password:'));assert.ok(ap&&/(set a strong admin password in (UniFi Network|its web UI)|Meraki dashboard)/.test(ap.title)&&!ap.fix?.cli,ap?.title);
 assert.ok(!nextBestActions(b,{limit:40}).some(a=>/enable secret/i.test(a.title)&&gui.some(d=>d.id===a.target.device)));});

const BOARDS=()=>({sb:leased('small-business').b,com:leased('commercial').b,dc:planNetwork(defaultRequest('data-center')).board,pod:gb300Nvl72PodPreset()});

test('faultTargets: only valid targets per cause, and every cause has targets somewhere',()=>{
 const B=BOARDS();const covered=new Set<string>();
 for(const e of FAULT_CATALOG)for(const [k,b] of Object.entries(B)){const ts=faultTargets(b,e.cause);if(ts.length)covered.add(e.cause);
  for(const t of ts){assert.ok(t.label.length>0);const c=t.target.cable?b.cables.find(x=>x.id===t.target.cable):undefined,d=t.target.device?b.devices.find(x=>x.id===t.target.device):undefined;
   if(['dirty-connector','bend-radius','mpo-polarity','wavelength-mismatch','unidirectional'].includes(e.cause))assert.ok(c&&(c.media==='fiber'||/om\d|os\d|mpo/i.test(c.type)),`${e.cause} on ${k}: fibre only (${c?.type})`);
   if(e.cause==='psu-loss')assert.equal(psuBays(d!).length,1,`${d!.name}: single PSU bay`);
   if(e.cause==='poe-overload')assert.ok(d?.kind==='switch');
   if(e.cause==='dhcp-exhaustion')assert.ok((d?.net?.dhcpPools??[]).length>0);
   if(e.cause==='pfc-storm')assert.ok(d?.kind==='switch');
   if(e.cause==='ospf-mtu')assert.ok(d&&t.target.port);}}
 const missing=FAULT_CATALOG.map(e=>e.cause).filter(c=>!covered.has(c));assert.deepEqual(missing.filter(c=>!['wifi-interference','mpo-polarity'].includes(c)),[],'causes without any target on the sample boards');});

test('mystery audit: for every cause with a target, nothing in doctor, advisor or the performance report names the hidden cause',()=>{
 const B=BOARDS(),rt=rtx();let checked=0;
 for(const e of FAULT_CATALOG){const hit=Object.entries(B).map(([k,b])=>({k,b,t:faultTargets(b,e.cause)[0]})).find(x=>x.t);if(!hit)continue;
  const bi=rt.inject(hit.b,{cause:e.cause,target:hit.t!.target,hidden:true});const dg=diagnose(bi);
  const text=[dg.summary,...dg.findings.flatMap(f=>[f.title,f.detail,f.learn,f.fix?.label??''])].join('\n')+'\n'+nextBestActions(bi,{limit:40}).map(a=>a.title+' '+a.why).join('\n')+'\n'
   +(hit.k==='pod'?'':(()=>{const p=performanceReport(bi);return [...p.flows.map(f=>f.limit.factor+' '+f.limit.detail+' '+f.suggestions.join(' ')),...p.notes].join('\n');})())+'\n'+rt.faults(bi).map(f=>f.title).join(' ');
  for(const leak of [e.title,e.rootCause.slice(0,40),e.fix.slice(0,30)])assert.ok(!text.includes(leak),`${e.cause} (${hit.k}) leaks "${leak}"`);
  assert.ok(dg.findings.some(f=>f.id.startsWith('symptom:')),`${e.cause}: symptom finding`);checked++;}
 assert.ok(checked>=25,`${checked} causes audited`);});

test('AI job notes agree with the numbers (no "rarely pauses" beside millions of pauses)',()=>{
 const pod=gb300Nvl72PodPreset();const r=rtx().aiJob(pod,{sizeMB:1024});const n=r.notes.join(' ');
 if(r.pfcPauses>1000)assert.doesNotMatch(n,/rarely/);if(r.ecnMarks&&r.pfcPauses)assert.match(n,/still sent [\d.]+ ?[kM]? PFC pauses/);});

test('controller-managed gear (UniFi): every advice kind uses the controller or the UniFi shell — never IOS commands or IOS port names',async()=>{
 const {cliAccess}=await import('../src/manage.ts');const IOS=/\b(show (ip|vlan|interfaces|running|spanning)|configure terminal|switchport|spanning-tree portfast|enable secret)\b|\b(Gi|Te|Fa)\d+\/\d/;
 let n=0;for(const t of ['home','small-business','commercial'] as const)for(const unconfigured of [false,true]){
  const b=planNetwork({...defaultRequest(t),vendor:'unifi'} as never,{unconfigured}).board;const ctl=new Set(b.devices.filter(d=>['controller','webui'].includes(cliAccess(d))&&!['workstation','server','phone'].includes(d.kind)).map(d=>d.id));
  const all=[...nextBestActions(b,{limit:60}),...[...ctl].flatMap(id=>nextBestActions(b,{device:id,limit:60}))];
  for(const a of all){const mine=ctl.has(a.target.device);
   for(const c of a.cli??[])if(ctl.has(c.device))assert.ok(!c.lines.some(l=>/^\s*(configure terminal|interface |switchport|spanning-tree|ip address|show )/.test(l)),`${t}${unconfigured?' (factory)':''}: IOS lines for controller device in "${a.title}"`);
   if(a.verify&&ctl.has(a.verify.device))assert.doesNotMatch(a.verify.command,/^show /,`${a.title}: verify ${a.verify.command}`);
   if(mine){n++;assert.doesNotMatch(a.title+' '+a.why,IOS,`${t}: "${a.title}" — ${a.why}`);assert.ok(!/^improve:(portfast|bpdu)/.test(a.id));}}}
 assert.ok(n>10,`${n} controller-device advices checked`);
 const sb=planNetwork({...defaultRequest('small-business'),vendor:'unifi'} as never).board;const gw=sb.devices.find(d=>d.kind!=='ap'&&cliAccess(d)==='controller'&&(d.kind==='router'||d.kind==='firewall'))!;
 const v=nextBestActions(sb,{device:gw.id,limit:40}).find(a=>a.kind==='verify'&&a.target.device===gw.id)!;assert.match(v.title,/in UniFi Network/);assert.equal(v.verify?.command,'ip route');});
