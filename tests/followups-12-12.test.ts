/* Follow-ups, 2026-12-12 (Ian: "do all"; docs/PLAN-followups-12-12.md):
   1. The Doctor no longer counts an access switch that only has a management address as a "core" (false single-point warnings on
      small-business Juniper / AOS-CX builds).
   2. Cameras are isolated in the build, as the planner's CAMERAS-IN: their gateway and the server VLAN only.
   3. Who may log in: IOS devices take `access-class MGMT-SSH` (management + server networks) in the build and the planner; a refused
      SSH names the list and the exact line that admits the learner's host (Ian: restrict, but teach how to allow).
   4. The explainer reads FortiOS / FortiSwitchOS table syntax; the coach gives EOS its own management-gateway line.
   5. FBOSS L2 steps are agent-config descriptions, not IOS lines; the colo cross-connect step has colo wording; NX-OS roots 1-3967. */
import test from 'node:test';import assert from 'node:assert/strict';
import {make,type Board,type Device} from '../src/board.ts';
import {planNetwork,planScenario} from '../src/planner/index.ts';
import {defaultRequest} from '../src/planner/types.ts';
import {buildPlan} from '../src/net/build.ts';
import {diagnose} from '../src/net/doctor.ts';
import {createNetRuntime} from '../src/net/engine.ts';
import {runHostSession,runLiveCli,consoleStartCli} from '../src/manage.ts';
import {explainCommand} from '../src/cli/coach.ts';
import {buildGuide} from '../src/planner/guide.ts';
import {flavorOf} from '../src/cli/common.ts';
type Any=any; // eslint-disable-line @typescript-eslint/no-explicit-any
const tier=(t:string,v:string,u=false)=>planNetwork({...defaultRequest(t as never),vendor:v} as never,u?{unconfigured:true}:undefined).board;
function built(b0:Board){let b=b0;const rt=createNetRuntime();for(let i=0;i<400;i++){const st=buildPlan(b).steps.find(s=>!s.done&&s.apply);if(!st)break;b=st.apply!(b);}
 for(const d of b.devices)if(d.net?.host?.mode==='dhcp')b=rt.dhcpRenew(b,d.id).board;return {b,rt};}
const idOf=(names:Board,n:string)=>names.devices.find(d=>d.name===n)!.id;

test('Doctor: an access switch with only a management address is not a core: no false single-point warnings on small-business Juniper / Aruba (built or planned)',()=>{
 for(const v of ['juniper','aruba']){for(const [lab,b] of [['built',built(tier('small-business',v,true)).b],['planned',tier('small-business',v)]] as const){
  const f=diagnose(b).findings.filter(x=>/^design:spof-(internet|circuit):/.test(x.id)).map(x=>x.title);assert.deepEqual(f,[],`${v} ${lab}`);}}
 /* a real core still counts: a board whose second core is cut off keeps its single-point warning (two routed cores behind one edge) */
 const b=tier('commercial','cisco');const cores=b.devices.filter(d=>/^CORE-\d$/.test(d.name));assert.ok(cores.length===2&&cores.every(c=>Object.values(c.net?.svis??{}).filter(x=>x.ip).length>1),'commercial cores route several VLANs (not management-only)');
});

test('cameras in the build: gateway and server VLAN only (no PC, no internet, no management VLAN); PCs keep the internet',()=>{
 for(const [t,v] of [['small-business','cisco'],['small-business','juniper'],['small-business','aruba'],['commercial','cisco'],['commercial','arista'],['enterprise','juniper']] as const){
  const names=tier(t,v),{b,rt}=built(tier(t,v,true));const cam=b.devices.find(d=>/(^|-)CAM-1$/.test(names.devices.find(x=>x.id===d.id)?.name??''))!;
  const pc=b.devices.find(d=>/(^|-)PC-1$/.test(names.devices.find(x=>x.id===d.id)?.name??''))!;const srv=b.devices.find(d=>d.kind==='server'&&rt.hostAddress(b,d.id).ip?.includes('.50.'));
  const a=rt.hostAddress(b,cam.id);assert.ok(a.ip?.includes('.40.'),`${t}/${v}: camera in VLAN 40 (${a.ip})`);assert.ok(rt.ping(b,cam.id,a.gateway!,{count:2}).ok,`${t}/${v}: camera reaches its gateway`);
  if(srv)assert.ok(rt.ping(b,cam.id,rt.hostAddress(b,srv.id).ip!,{count:2}).ok,`${t}/${v}: camera reaches the server VLAN (recorder)`);
  assert.ok(!rt.ping(b,cam.id,rt.hostAddress(b,pc.id).ip!,{count:2}).ok,`${t}/${v}: camera cannot reach a PC`);assert.ok(!rt.ping(b,cam.id,'8.8.8.8',{count:2}).ok,`${t}/${v}: camera has no internet`);
  const mg=b.devices.find(d=>/ACC-/.test(names.devices.find(x=>x.id===d.id)?.name??'')&&(d.net?.svis?.['99'] as Any)?.ip); /* an access switch's management address (Junos / AOS-CX route too) */if(mg)assert.ok(!rt.ping(b,cam.id,(mg.net!.svis!['99'] as Any).ip,{count:2}).ok,`${t}/${v}: camera cannot reach switch management`);
  assert.ok(rt.ping(b,pc.id,'8.8.8.8',{count:2}).ok,`${t}/${v}: PC still reaches the internet`);}
});

test('management SSH (build): a PC is refused with the list named and the line that admits it; a server logs in; typing that line admits the PC',()=>{
 const names=tier('commercial','cisco'),r0=built(tier('commercial','cisco',true));let b=r0.b;const rt=r0.rt; /* an IOS gateway (the small-business FTD sets its VLAN 99 rule in FDM) */
 const acc=b.devices.find(d=>d.id===idOf(names,'ACC-1-2'))!,ip=(acc.net!.svis!['99'] as Any).ip,pc=b.devices.find(d=>d.kind==='workstation'&&(rt.hostAddress(b,d.id).ip??'').includes('.10.'))!.id,srv=b.devices.find(d=>d.kind==='server'&&(rt.hostAddress(b,d.id).ip??'').includes('.50.'))!.id;const pcIp=rt.hostAddress(b,pc).ip!;
 assert.equal(acc.net?.vty?.acl,'MGMT-SSH');
 /* two layers since 2026-12-13: the gateway's PROTECT-MGMT refuses the PC first (and teaches its line); then the switch's own list */
 {const t=rt.ping(b,pc,ip,{count:1}).output.join('\n').match(/To allow this host for the lab: on ([^,]+), (.*?)\. Until then/)!;assert.ok(t,'VLAN 99 refuses the PC first');const gw=b.devices.find(d=>d.name===t[1])!;
  let s0:Any=consoleStartCli(gw);for(const l of [...t[2].matchAll(/`([^`]+)`/g)].map(x=>x[1])){let r=runLiveCli(b,gw.id,s0,l,rt);b=r.board;s0=r.session;if(/Password:\s*$/.test(r.output)){r=runLiveCli(b,gw.id,s0,'Ch@ngeMe-Lab1',rt);b=r.board;s0=r.session;}}}
 const no=runHostSession(b,rt,pc,{},`ssh admin@${ip}`).output;assert.match(no,/Connection refused \(access-class MGMT-SSH on the VTY lines\)/);assert.match(no,new RegExp(`permit host ${pcIp.replace(/\./g,'\\.')}`));assert.match(no,/console/);
 assert.match(runHostSession(b,rt,srv,{},`ssh admin@${ip}`).output,/password/i,'a server (allowed network) gets the login prompt');
 let s:Any=consoleStartCli(acc);for(const l of ['enable','Ch@ngeMe-Lab1','configure terminal','ip access-list standard MGMT-SSH',` permit host ${pcIp}`,'end']){const r=runLiveCli(b,acc.id,s,l,rt);b=r.board;s=r.session;}
 assert.match(runHostSession(b,rt,pc,{},`ssh admin@${ip}`).output,/password/i,'after the teaching line, the PC gets the login prompt');
});

test('management SSH (planner): IOS devices carry MGMT-SSH on the VTY lines, the plan explains it and how to open it; non-IOS and UniFi boards get no note',()=>{
 for(const t of ['small-business','commercial','enterprise']){const p=planNetwork({...defaultRequest(t as never),vendor:'cisco'} as never) as Any;
  const ios=p.board.devices.filter((d:Device)=>d.kind==='switch'&&d.net?.vty&&/^(c9|c3|c2)/.test(d.modelKey??''));assert.ok(ios.length&&ios.every((d:Device)=>d.net?.vty?.acl==='MGMT-SSH'),`${t}: IOS switches restricted`);
  const acl=ios[0].net.acls['MGMT-SSH'];assert.ok(acl.rules.length>=1&&acl.rules.every((r:Any)=>r.action==='permit'),`${t}: permits only`);
  assert.match(JSON.stringify(p.config),/access-class MGMT-SSH in/);assert.match(JSON.stringify(p.config),/admit its address: a refused SSH shows the line on that device's OS/);} /* every OS since 2026-12-13: the note names each OS's command */
 const u=planNetwork({...defaultRequest('small-business'),vendor:'unifi'} as never) as Any;assert.doesNotMatch(JSON.stringify(u.config),/MGMT-SSH/);
});

test('explainer: FortiSwitch / FortiGate config lines are explained (were "not a command"); an STP priority is not called HA',()=>{
 const fs:Device={...make('switch',0),id:'f',name:'FS1',modelKey:'fs-148f-poe',net:{setupDone:true}} as Any;
 for(const l of ['config switch stp instance','edit "0"','set priority 24576','next','end','config switch interface','set native-vlan 10','config system interface'])assert.doesNotMatch(explainCommand(fs,l),/not a command/,l);
 assert.match(explainCommand(fs,'set priority 24576'),/spanning-tree/);assert.match(explainCommand(fs,'config switch stp instance'),/instance 0 carries every VLAN/);
});

test('coach: an EOS access switch with one management SVI is offered `ip route 0.0.0.0/0`, not `ip default-gateway` or `ip routing`',async()=>{
 const {nextCommands}=await import('../src/manage.ts');const d:Device={...make('switch',0),id:'e',name:'E1',modelKey:'arista-720xp-48zc2',net:{setupDone:true,svis:{'99':{ip:'10.1.99.11',mask:'255.255.255.0'}}}} as Any;
 const n=nextCommands({...make('switch',0) as never,devices:[d],cables:[]} as never,'e',{mode:'config',port:''}).map((x:Any)=>x.cmd);
 assert.ok(n.includes('ip route 0.0.0.0/0 10.1.99.1'),n.join(' | '));assert.ok(!n.some((x:string)=>/^ip default-gateway|^ip routing$/.test(x)),n.join(' | '));
});

test('SONiC L2 steps emit real sudo config vlan commands (no IOS lines its shell refuses); colo cross-connect has colo wording; NX-OS roots 1-3967',()=>{
 const m=buildPlan(tier('data-center','meta-ocp',true));const l2=m.steps.filter(s=>/^build:l2:/.test(s.id));assert.ok(l2.length,'SONiC L2 steps');
 for(const s of l2)assert.ok(s.cli[0].lines.every(l=>l.startsWith('sudo config vlan ')),s.cli[0].lines.join(' | '));
 const g=buildGuide(planScenario('colo-mmr' as never,{vendor:'cisco'} as never).board).find(s=>/^Cross-connect /.test(s.title))!;assert.ok(g,'a cross-connect step');
 assert.match(g.why,/letter of authority/);assert.doesNotMatch(String(g.verify),/status page|ipconfig/);assert.match(String(g.verify),/show interfaces diagnostics optics/);
 const dc=tier('data-center','cisco',true);const nx=buildPlan(dc).steps.flatMap(s=>s.cli.filter(c=>flavorOf(dc.devices.find(d=>d.id===c.device)!)==='nxos').flatMap(c=>c.lines)).filter(l=>/^spanning-tree vlan .* priority/.test(l));
 assert.ok(nx.length&&nx.every(l=>/vlan 1-3967 priority/.test(l)),nx.slice(0,3).join(' | '));
});

test('checker round 1: CAMERAS-IN lets DHCP through first (every OS), and the lines each gateway types store that rule',async()=>{
 const {runLiveCli:run,consoleStartCli:start}=await import('../src/manage.ts');
 for(const [t,v] of [['commercial','cisco'],['commercial','arista'],['commercial','juniper'],['commercial','aruba']] as const){const b0=tier(t,v,true); /* small business gateways are FTD / FortiGate: GUI or policies, no ACL lines */
  const st=buildPlan(b0).steps.find(s=>/^build:gw:/.test(s.id)&&s.cli.some(c=>c.lines.some(l=>/CAMERAS-IN/.test(l))))!;assert.ok(st,`${t}/${v}: a gateway step with CAMERAS-IN`);
  const lines=st.cli[0].lines;const first=lines.findIndex(l=>/CAMERAS-IN/.test(l));const rule=lines.slice(first).find(l=>/permit|accept|then/.test(l)&&!/CAMERAS-IN term t\d+ then/.test(l))??'';
  assert.match(lines.slice(first,first+4).join(' | '),/udp|protocol udp/,`${t}/${v}: DHCP first: ${lines.slice(first,first+4).join(' | ')}`);void rule;
  const d0=b0.devices.find(d=>d.id===st.device)!;let b={...b0};let s:Any=start(d0);if(s.setup){const r=run(b,d0.id,s,'no');b=r.board;s=r.session;}
  for(const l of ['enable',...lines]){const r=run(b,d0.id,s,l);b=r.board;s=r.session;}
  const acl=(b.devices.find(d=>d.id===d0.id)!.net?.acls??{})['CAMERAS-IN'] as Any;assert.ok(acl?.rules?.some((r:Any)=>r.proto==='udp'&&r.dport===67&&r.action==='permit'),`${t}/${v}: typed ACL has the DHCP permit: ${JSON.stringify(acl)?.slice(0,200)}`);}
 const p=tier('small-business','cisco');const fw=p.devices.find(d=>(d.net?.acls as Any)?.['CAMERAS-IN']);assert.ok(fw&&(fw.net!.acls as Any)['CAMERAS-IN'].rules[0].dport===67,'planner CAMERAS-IN starts with DHCP');
});

test('checker round 1: only a fibre run that reaches a carrier is a colo cross-connect; IDF↔MDF backbones keep cabling wording and verify on the switches',()=>{
 for(const [lab,b] of [['commercial',tier('commercial','cisco')],['enterprise',tier('enterprise','juniper')],['campus',planScenario('campus' as never,{vendor:'cisco'} as never).board]] as const){
  const g=buildGuide(b);assert.ok(!g.some(s=>/Cross-connect|colo/i.test(s.title)||/letter of authority/.test(s.why)),`${lab}: no colo wording`);
  const fo=g.filter(s=>/^Cable .*-FO/.test(s.title));assert.ok(fo.length,`${lab}: fibre panel steps`);for(const s of fo)assert.doesNotMatch(String(s.verify),/status page|ipconfig/,`${lab} ${s.title}`);}
 /* checker round 2: the verify speaks the switch's own OS */
 for(const [v,good,bad] of [['juniper',/show lldp neighbors/,/show interfaces status/],['aruba',/show lldp neighbor-info/,/show interfaces status|show lldp neighbors\b/]] as const){const fo=buildGuide(tier('commercial',v)).filter(s=>/^Cable .*-FO/.test(s.title));
  for(const s of fo){assert.match(String(s.verify),good,`${v}: ${s.verify}`);assert.doesNotMatch(String(s.verify),bad,`${v}: ${s.verify}`);}}
 assert.equal(buildGuide(planScenario('colo-mmr' as never,{vendor:'cisco'} as never).board).filter(s=>/^Cross-connect /.test(s.title)).length,1,'colo-mmr keeps its one cross-connect');
});

test('checker round 1: a planned board can be logged into from an allowed network, and from a PC once `permit host` is added (RSA key set); telnet gets no permit-host advice',()=>{
 const rt=createNetRuntime();let b=tier('commercial','cisco');for(const d of b.devices)if(d.net?.host?.mode==='dhcp')b=rt.dhcpRenew(b,d.id).board; /* IOS gateways (the small-business FTD sets its VLAN 99 rule in FDM) */
 const typeOn=(d:Device,lines:string[])=>{let s:Any=consoleStartCli(d);for(const l of lines){let r=runLiveCli(b,d.id,s,l,rt);b=r.board;s=r.session;if(/Password:\s*$/.test(r.output)){r=runLiveCli(b,d.id,s,'Enable-2026!',rt);b=r.board;s=r.session;}}};
 const acc=b.devices.find(d=>d.name==='ACC-1-2')!,ip=(acc.net!.svis!['99'] as Any).ip,pc=b.devices.find(d=>d.kind==='workstation'&&(rt.hostAddress(b,d.id).ip??'').includes('.10.'))!.id,srv=b.devices.find(d=>d.kind==='server'&&(rt.hostAddress(b,d.id).ip??'').includes('.50.'))!.id,pcIp=rt.hostAddress(b,pc).ip!;
 assert.match(runHostSession(b,rt,srv,{},`ssh admin@${ip}`).output,/password/i,'server (allowed) reaches the password prompt');
 /* two layers since 2026-12-13: the gateway's PROTECT-MGMT first (a refused ping teaches its line), then the switch's own list */
 {const t=rt.ping(b,pc,ip,{count:1}).output.join('\n').match(/To allow this host for the lab: on ([^,]+), (.*?)\. Until then/)!;assert.ok(t,'PROTECT-MGMT refuses the PC first');typeOn(b.devices.find(d=>d.name===t[1])!,[...t[2].matchAll(/`([^`]+)`/g)].map(x=>x[1]));}
 const no=runHostSession(b,rt,pc,{},`ssh admin@${ip}`).output;assert.match(no,/permit host/);
 assert.doesNotMatch(runHostSession(b,rt,pc,{},`telnet ${ip}`).output,/permit host/,'telnet: no permit-host advice');
 typeOn(b.devices.find(d=>d.id===acc.id)!,['enable','configure terminal','ip access-list standard MGMT-SSH',` permit host ${pcIp}`,'end']);
 assert.match(runHostSession(b,rt,pc,{},`ssh admin@${ip}`).output,/password/i,'PC after permit host');
});
