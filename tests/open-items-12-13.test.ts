/* The open items left by the 8b / VLAN 99 / follow-ups work (Ian, 2026-12-13: "let's do all"; docs/PLAN-open-items-12-13.md). */
import test from 'node:test';import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {blank,type Board,type Device} from '../src/board.ts';
import {planNetwork} from '../src/planner/index.ts';
import {defaultRequest} from '../src/planner/types.ts';
import {buildPlan} from '../src/net/build.ts';
import {portProfile} from '../src/switching.ts';
import {createNetRuntime} from '../src/net/engine.ts';
import {runLiveCli,consoleStartCli} from '../src/manage.ts';
import {deviceRole} from '../src/roles.ts';
import {flavorOf} from '../src/cli/common.ts';
type Any=any; // eslint-disable-line @typescript-eslint/no-explicit-any
const tier=(t:string,v:string,u=false)=>planNetwork({...defaultRequest(t as never),vendor:v} as never,u?{unconfigured:true}:undefined).board;
function built(b0:Board){let b=b0;const rt=createNetRuntime();for(let i=0;i<400;i++){const st=buildPlan(b).steps.find(s=>!s.done&&s.apply);if(!st)break;b=st.apply!(b);}
 for(const d of b.devices)if(d.net?.host?.mode==='dhcp')b=rt.dhcpRenew(b,d.id).board;return {b,rt};}
const byName=(b:Board,n:string)=>b.devices.find(d=>d.name===n)!;
function typeInto(d0:Device,lines:string[]){let b:Board={...blank(),devices:[structuredClone(d0)]};let s:Any=consoleStartCli(b.devices[0]);if(s.setup){const r=runLiveCli(b,d0.id,s,'no');b=r.board;s=r.session;}
 const out:string[]=[];for(const l of lines){const r=runLiveCli(b,d0.id,s,l);b=r.board;s=r.session;out.push(r.output);}return {d:b.devices[0],out};}

test('reduced motion: the dock, the Check sheet and the Mission guide do not slide in (they were missing from the list)',()=>{
 const css=readFileSync(new URL('../src/ui/apple.css',import.meta.url),'utf8');const rm=css.match(/@media \(prefers-reduced-motion:reduce\)\{:is\(([^)]*)\)\{animation:none!important\}\}/);
 assert.ok(rm,'the reduced-motion rule');
 for(const sel of ['main.builder .bottom-dock','main.builder .check-panel.sheet','main.builder aside.mission-host','main.builder .sel-bar'])assert.ok(rm[1].split(',').includes(sel),sel);
 /* every element given a slide-in in apple.css is in the list */
 for(const m of css.matchAll(/(?:^|\n)([^{}\n@]*)\{animation:atlas-slide-(?:up|r)[^}]*\}/g)){const sels=m[1].replace(/^main\.builder :is\((.*)\)$/,'$1').split(',').map(x=>x.trim());
  for(const x of sels){const full=/^(main\.|\.st-)/.test(x)?x:`main.builder ${x}`;assert.ok(rm[1].split(',').includes(full)||rm[1].split(',').includes(x),`${full} slides in but is not in the reduced-motion list`);}}
});

test('a camera placed by hand (a UniFi G5 with its own name) goes in VLAN 40 like a planner CAM-n, and draws as a camera',()=>{
 for(const v of ['cisco','juniper']){const b0=tier('small-business',v,true);const cam=byName(b0,'CAM-1');
  const b1={...b0,devices:b0.devices.map(d=>d.id===cam.id?{...d,name:'Lobby',modelKey:'g5-dome' as never}:d)};
  const {b}=built(b1);const c=b.cables.find(x=>x.a.device===cam.id||x.b.device===cam.id)!;const sw=b.devices.find(d=>d.id===(c.a.device===cam.id?c.b.device:c.a.device))!;const port=c.a.device===cam.id?c.b.port:c.a.port;
  assert.deepEqual(portProfile(sw,port),{mode:'access',vlan:40},`${v}: Lobby (G5 Dome) is on the cameras VLAN`);
  assert.equal(deviceRole(b.devices.find(d=>d.id===cam.id)!),'camera');}
 /* a plain workstation keeps VLAN 10 */
 const b0=tier('small-business','cisco',true);const pc=byName(b0,'PC-1');const {b}=built(b0);const c=b.cables.find(x=>x.a.device===pc.id||x.b.device===pc.id)!;
 const sw=b.devices.find(d=>d.id===(c.a.device===pc.id?c.b.device:c.a.device))!;assert.deepEqual(portProfile(sw,c.a.device===pc.id?c.b.port:c.a.port),{mode:'access',vlan:10});
});

test('NX-OS: `spanning-tree vlan 1-4094 priority` keeps only the usable VLANs (a Nexus 9000 leaves 3968-4094 out), as real NX-OS does',()=>{
 const sw=tier('data-center','cisco',true).devices.find(d=>d.kind==='switch'&&/93180|9300|nexus/i.test(String(d.modelKey)))!;assert.ok(sw,'a Nexus');
 const {d,out}=typeInto(sw,['enable','configure terminal','spanning-tree vlan 1-4094 priority 24576','end','show running-config']);
 assert.ok(!out.slice(0,4).some(o=>/% Invalid|reserved|ERROR/i.test(o)),out.join('|'));
 const sv=(d.net as Any).stpVlan;assert.equal(sv['3967'],24576);assert.equal(sv['1'],24576);assert.equal(sv['3968'],undefined);assert.equal(sv['4094'],undefined);
 assert.match(out[4],/spanning-tree vlan 1-3967 priority 24576/);
 /* IOS keeps every VLAN it is given */
 const ios=tier('small-business','cisco',true).devices.find(d=>d.kind==='switch'&&flavorOf(d)==='ios')!;assert.ok(ios,'an IOS switch');const r=typeInto(ios,['enable','configure terminal','spanning-tree vlan 1-4094 priority 24576','end']);
 assert.equal((r.d.net as Any).stpVlan['4000'],24576);
});

test('PAN-OS gateway behind router-on-a-stick: cameras get their own zone and reach only the gateway and the servers (no board had this layout)',()=>{
 const b0=tier('small-business','cisco',true);const fw=b0.devices.find(d=>d.kind==='firewall')!;
 const b1={...b0,devices:b0.devices.map(d=>d.id===fw.id?{...d,modelKey:'pa-3220' as never}:d)};
 const plan=buildPlan(b1);const gw=plan.steps.find(s=>/^build:gw:/.test(s.id)&&s.device===fw.id);assert.ok(gw,'a gateway step on the PAN-OS firewall');
 const lines=gw!.cli.flatMap(c=>c.lines);assert.ok(lines.some(l=>/set zone cameras network layer3 \S+\.40/.test(l)),lines.join('\n'));
 const {b,rt}=built(b1);const cam=byName(b,'CAM-1'),pc=byName(b,'PC-1');const a=rt.hostAddress(b,cam.id);
 assert.ok(a.ip?.includes('.40.'),`camera in VLAN 40 (${a.ip})`);assert.ok(rt.ping(b,cam.id,a.gateway!,{count:2}).ok,'camera reaches its gateway');
 assert.ok(!rt.ping(b,cam.id,rt.hostAddress(b,pc.id).ip!,{count:2}).ok,'camera cannot reach a PC');assert.ok(!rt.ping(b,cam.id,'8.8.8.8',{count:2}).ok,'camera has no internet');
 assert.ok(rt.ping(b,pc.id,'8.8.8.8',{count:2}).ok,'PCs keep the internet');
 const srv=b.devices.find(d=>d.kind==='server'&&rt.hostAddress(b,d.id).ip?.includes('.50.'));if(srv)assert.ok(rt.ping(b,cam.id,rt.hostAddress(b,srv.id).ip!,{count:2}).ok,'camera reaches the servers');
});

test('Simulation mode: a lab load keeps the dock on PDUs / Scenarios as on the Simulation tab (it closed before); Realtime still closes it',async()=>{
 const {dismissFor,frontFor}=await import('../src/ui/contextSwitch.ts');
 for(const tab of ['sim','pdus'] as const){assert.equal(dismissFor('lab',{dockOpen:true,dockTab:tab,simMode:'simulation'}).closeDock,false,`${tab} in Simulation`);
  assert.equal(dismissFor('lab',{dockOpen:true,dockTab:tab,simMode:'realtime'}).closeDock,true,`${tab} in Realtime`);
  assert.equal(frontFor('path',{dockOpen:true,dockMode:'floating',dockTab:tab,simMode:'simulation',fromDock:false}).minimizeDock,false,`${tab}: a floating Simulation dock stays for a panel`);}
 for(const tab of ['events','console','check','tools'] as const)assert.equal(dismissFor('lab',{dockOpen:true,dockTab:tab,simMode:'simulation'}).closeDock,true,`${tab} closes`);
});

/* ---- management logins on every OS (docs/PLAN-open-items-12-13.md) ---- */
import {mgmtGate,admitLines,RESTRICT_OS} from '../src/net/mgmtAccess.ts';
import {runHostSession} from '../src/manage.ts';
const consoleType=(b:Board,d:Device,rt:Any,lines:string[])=>{let s:Any=consoleStartCli(d);for(const l of lines){let r=runLiveCli(b,d.id,s,l,rt);b=r.board;s=r.session;if(/Password:\s*$/.test(r.output)){r=runLiveCli(b,d.id,s,'Ch@ngeMe-Lab1',rt);b=r.board;s=r.session;}}return b;};

test('every CLI OS limits logins to the management and server networks: a PC is refused with its OS\'s own lines, a server gets the login prompt, the taught lines admit the PC',()=>{
 const seen=new Set<string>();
 for(const [t,v] of [['commercial','arista'],['commercial','juniper'],['commercial','aruba'],['commercial','cisco']] as const){const r0=built(tier(t,v,true));let b=r0.b;const rt=r0.rt; /* an IOS gateway: the FTD's VLAN 99 rule is set in FDM, not typed */
  const sw=b.devices.find(d=>d.kind==='switch'&&(d.net?.svis?.['99'] as Any)?.ip&&mgmtGate(d)&&!/CORE/.test(d.name))!;assert.ok(sw,`${t}/${v}: a restricted access switch`);const ip=(sw.net!.svis!['99'] as Any).ip,os=flavorOf(sw);seen.add(os);
  const pc=b.devices.find(d=>d.kind==='workstation'&&(rt.hostAddress(b,d.id).ip??'').includes('.10.'))!,srv=b.devices.find(d=>d.kind==='server'&&(rt.hostAddress(b,d.id).ip??'').includes('.50.'))!;const pcIp=rt.hostAddress(b,pc.id).ip!;
  {const t=taught(rt.ping(b,pc.id,ip,{count:1}).output.join('\n'));assert.ok(t,`${t}/${v}: VLAN 99 refuses the PC first`);b=consoleType(b,b.devices.find(d=>d.name===t!.gw)!,rt,t!.lines);} /* two layers: the VLAN 99 filter on the gateway, then the switch's own login list */
  const no=runHostSession(b,rt,pc.id,{},`ssh admin@${ip}`).output;const want=admitLines(sw,mgmtGate(sw)!,pcIp);
  assert.match(no,os==='ios'?/Connection refused \(access-class MGMT-SSH on the VTY lines\)/:/Connection timed out \(/,`${t}/${v} ${os}: ${no.slice(0,160)}`);
  for(const l of want)assert.ok(no.includes(`\`${l}\``),`${t}/${v} ${os}: teaches ${l}`);
  assert.match(runHostSession(b,rt,srv.id,{},`ssh admin@${ip}`).output,/password/i,`${t}/${v} ${os}: a server logs in`);
  b=consoleType(b,b.devices.find(d=>d.id===sw.id)!,rt,want);
  assert.match(runHostSession(b,rt,pc.id,{},`ssh admin@${ip}`).output,/password/i,`${t}/${v} ${os}: the taught lines admit the PC`);}
 assert.deepEqual([...seen].sort(),['aruba','eos','ios','junos']);
});

test('each management step: the lines typed into the device store exactly what Apply stores (B1), on every OS that restricts logins',()=>{
 const pick=(d:Device)=>{const g=mgmtGate(d);return g?{name:g.name,rules:g.acl.rules.map(r=>({...r})),vty:d.net?.vty?.acl,m:d.net?.mgmtAcl,th:(d.net?.users??[]).map(u=>u.trusthosts)}:undefined;};const os=new Set<string>();
 for(const [t,v] of [['commercial','arista'],['commercial','juniper'],['commercial','aruba'],['small-business','cisco'],['commercial','cisco'],['data-center','cisco']] as const){const b0=tier(t,v,true);
  for(const st of buildPlan(b0).steps.filter(s=>/^build:mgmt:/.test(s.id))){const d0=b0.devices.find(d=>d.id===st.device)!;if(!(RESTRICT_OS as readonly string[]).includes(flavorOf(d0)))continue;
   const typed=typeInto(d0,['enable',...st.cli[0].lines]);const applied=st.apply!({...blank(),devices:[structuredClone(d0)]}).devices[0];
   assert.ok(!typed.out.slice(1).some(o=>/% Invalid|% Incomplete|syntax error|Unknown command|unknown command|Invalid input|error:/i.test(o)),`${t}/${v} ${st.title}: ${typed.out.join(' | ').slice(0,300)}`);
   if(!pick(applied))continue;os.add(flavorOf(d0));assert.deepEqual(pick(typed.d),pick(applied),`${t}/${v} ${st.title}`);}}
 for(const o of ['eos','junos','aruba','fortios','ios','nxos'])assert.ok(os.has(o),`covered ${o}`);
});

/* ---- VLAN 99: only the management and server networks reach it (Ian: "Block, and teach allow") ---- */
/** the gateway and lines a refused ping teaches (PROTECT-MGMT on <gw> … To allow this host for the lab: on <gw>, `l1` → `l2` …) */
export function taught(out:string){const m=out.match(/To allow this host for the lab: on ([^,]+), (.*?)\. Until then/);return m?{gw:m[1],lines:[...m[2].matchAll(/`([^`]+)`/g)].map(x=>x[1])}:undefined;}
test('VLAN 99: a user PC cannot reach a switch\'s management address (the refusal names the gateway and its own lines); servers and APs still can; typing those lines admits the PC, on every gateway',()=>{
 const cases:[string,()=>Board][]=[['commercial/cisco',()=>tier('commercial','cisco',true)],['commercial/arista',()=>tier('commercial','arista',true)],['commercial/juniper',()=>tier('commercial','juniper',true)],['commercial/aruba',()=>tier('commercial','aruba',true)],
  ['small-business/cisco (FTD)',()=>tier('small-business','cisco',true)],['small-business/juniper (FortiGate)',()=>tier('small-business','juniper',true)],
  ['small-business/PA-3220',()=>{const b0=tier('small-business','cisco',true);const fw=b0.devices.find(d=>d.kind==='firewall')!;return {...b0,devices:b0.devices.map(d=>d.id===fw.id?{...d,modelKey:'pa-3220' as never}:d)};}]];
 const gwOs=new Set<string>();
 for(const [lab,mk] of cases){const r0=built(mk());let b=r0.b;const rt=r0.rt;
  const sw=b.devices.find(d=>d.kind==='switch'&&(d.net?.svis?.['99'] as Any)?.ip&&/ACC/.test(d.name))!;assert.ok(sw,`${lab}: an access switch on VLAN 99`);const ip=(sw.net!.svis!['99'] as Any).ip;
  const pc=b.devices.find(d=>d.kind==='workstation'&&(rt.hostAddress(b,d.id).ip??'').includes('.10.'))!,srv=b.devices.find(d=>d.kind==='server'&&(rt.hostAddress(b,d.id).ip??'').includes('.50.'))!;
  const no=rt.ping(b,pc.id,ip,{count:2});assert.ok(!no.ok,`${lab}: the PC is refused`);const t=taught(no.output.join('\n'));assert.ok(t,`${lab}: the refusal teaches: ${no.output.slice(-1)[0]?.slice(0,160)}`);
  assert.match(no.output.join('\n'),/PROTECT-MGMT on .* keeps the user VLANs out of the management VLAN/);
  assert.ok(rt.ping(b,srv.id,ip,{count:2}).ok,`${lab}: a server reaches it`);
  const ap=b.devices.find(d=>d.kind==='ap');if(ap)assert.ok((rt.hostAddress(b,ap.id).ip??'').includes('.99.'),`${lab}: the AP still leases on VLAN 99`);
  const gw=b.devices.find(d=>d.name===t!.gw)!;gwOs.add(flavorOf(gw));
  if(flavorOf(gw)==='ftd'){assert.match(t!.lines.join(' '),/Firepower Device Manager.*Allow.*Deploy/,'FTD: its diagnostic CLI is read-only, so the teaching is the FDM rule');continue;}
  b=consoleType(b,gw,rt,t!.lines);
  assert.ok(rt.ping(b,pc.id,ip,{count:2}).ok,`${lab}: the taught lines (${t!.lines.join(' | ')}) admit the PC`);
  assert.ok(!rt.ping(b,b.devices.find(d=>d.kind==='workstation'&&d.id!==pc.id&&(rt.hostAddress(b,d.id).ip??'').includes('.10.'))?.id??pc.id,ip,{count:2}).ok||!b.devices.some(d=>d.kind==='workstation'&&d.id!==pc.id&&(rt.hostAddress(b,d.id).ip??'').includes('.10.')),`${lab}: only that PC`);}
 assert.deepEqual([...gwOs].sort(),['aruba','eos','fortios','ftd','ios','junos','panos']);
});

test('checker: the OSI lens reports a filtered login or a PROTECT-MGMT refusal as blocked, not "Server reached"',async()=>{
 const {osiView}=await import('../src/net/osi.ts');const r0=built(tier('commercial','juniper',true));let b=r0.b;const rt=r0.rt;
 const sw=b.devices.find(d=>d.kind==='switch'&&/ACC/.test(d.name)&&(d.net?.svis?.['99'] as Any)?.ip)!,ip=(sw.net!.svis!['99'] as Any).ip,pc=b.devices.find(d=>d.kind==='workstation'&&(rt.hostAddress(b,d.id).ip??'').includes('.10.'))!;
 const v1=osiView(b,pc.id,ip,'ssh');assert.ok(v1.layers.some(l=>l.blocked&&/PROTECT-MGMT|prohibited/.test(l.summary)),JSON.stringify(v1.layers.map(l=>l.summary)).slice(0,400));
 const t=taught(rt.ping(b,pc.id,ip,{count:1}).output.join('\n'))!;b=consoleType(b,b.devices.find(d=>d.name===t.gw)!,rt,t.lines);
 const v2=osiView(b,pc.id,ip,'ssh');assert.ok(v2.layers.some(l=>l.blocked&&/filter MGMT-SSH on lo0/.test(l.summary)),JSON.stringify(v2.layers.map(l=>l.summary)).slice(0,400));
 assert.ok(!v2.layers.some(l=>/Server reached/.test(l.summary)));
});

test('checker round 2: the planner protects a user network that also holds a server (DHCP users count), and never a transit link to a router or firewall',async()=>{
 const {planScenario}=await import('../src/planner/index.ts');
 for(const v of ['cisco','arista','juniper','aruba']){let b=planScenario('full-build' as never,{vendor:v} as never).board;const rt=createNetRuntime();for(const d of b.devices)if(d.net?.host?.mode==='dhcp')b=rt.dhcpRenew(b,d.id).board;
  const pc=byName(b,'PC-1');for(const n of ['DIST-1','DIST-2','ACC-1']){const ip=(byName(b,n).net?.svis?.['99'] as Any)?.ip;if(ip)assert.ok(!rt.ping(b,pc.id,ip,{count:2}).ok,`full-build/${v}: PC-1 (DHCP, beside SRV-2) is kept out of ${n} ${ip}`);}
  assert.ok(!Object.values(byName(b,'EDGE-RTR').net?.ifaces??{}).some(i=>(i as Any).aclIn==='PROTECT-MGMT'),`full-build/${v}: EDGE-RTR's link to FW-1 is transit`);}
 for(const v of ['cisco','juniper']){const b=planScenario('dual-isp-campus' as never,{vendor:v} as never).board;for(const n of ['R1','R2'])assert.ok(!Object.values(byName(b,n).net?.ifaces??{}).some(i=>(i as Any).aclIn==='PROTECT-MGMT'),`dual-isp/${v}: ${n}'s links to the distribution pair are transit`);
  assert.ok(['D-SW1','D-SW2'].every(n=>Object.values(byName(b,n).net?.svis??{}).some(x=>(x as Any).aclIn==='PROTECT-MGMT')),`dual-isp/${v}: PROTECT-MGMT on the distribution pair, as its note says`);}
});
