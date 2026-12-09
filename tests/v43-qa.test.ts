/* v43 QA blockers (CLI): the static-route fix honours the mask on every vendor and typing it fixes the goal; optic readouts come
   from the seated module; explain covers Junos "unknown command" and the app's own tip lines. */
import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {Board,Device,Kind} from '../src/board.ts';
import {make} from '../src/board.ts';
import {runLiveCli,consoleStartCli} from '../src/manage.ts';
import {createNetRuntime} from '../src/net/engine.ts';
import {checkSetup} from '../src/net/diagnose.ts';
import {renderFix} from '../src/learn/guidedFix.ts';
import {labEnableSecret,commandsFor} from '../src/cli/intents.ts';
import {planScenario} from '../src/planner/index.ts';

const dev=(k:Kind,m:string)=>({...make(k,0),id:'d',name:'D',modelKey:m} as Device);
function typeFix(b:Board,fix:NonNullable<ReturnType<typeof renderFix>>):{b:Board;refused:string[]}{const rt=createNetRuntime();const refused:string[]=[];
 for(const st of fix.steps){if(st.kind!=='cli')continue;const d=b.devices.find(x=>x.id===st.device)!;let s=consoleStartCli(d);
  for(const l of st.lines){const r=runLiveCli(b,d.id,s,l,rt);b=r.board;s=r.session;if(/% ?(Invalid|Incomplete|Ambiguous)|Bad secrets/.test(r.output))refused.push(`${l} => ${r.output.trim().split('\n').pop()}`);
   if((s as {confirm?:string}).confirm==='password'){const r2=runLiveCli(b,d.id,s,labEnableSecret(b.devices.find(x=>x.id===d.id)!)??'',rt);b=r2.board;s=r2.session;}}}
 return {b,refused};}

test('P0-1: the static-route fix keeps the /24 mask (every vendor) and typing it makes PC3 work again (Dual ISP, R1 route removed)',()=>{
 for(const [k,m,want] of [['router','c8300-2n2s-4t2x',/^ip route 192\.168\.3\.0 255\.255\.255\.0 10\.1\.1\.2$/],['switch','ex4400-48p',/static route 192\.168\.3\.0\/24 next-hop/],['switch','arista-720xp-48zc2',/^ip route 192\.168\.3\.0\/24 /],['firewall','fortigate-100f',/set dst 192\.168\.3\.0 255\.255\.255\.0/],['firewall','pa-3220',/destination 192\.168\.3\.0\/24/],['switch','cx6300m-48p',/^ip route 192\.168\.3\.0\/24 /],['switch','sn5600',/static 192\.168\.3\.0\/24 via/]] as const){
  const r=commandsFor(dev(k,m),'staticRoute',{prefix:'192.168.3.0',mask:'255.255.255.0',nextHop:'10.1.1.2'} as never);assert.ok(r.kind==='cli'&&r.body.some(l=>want.test(l.trim())),`${m}: ${JSON.stringify(r)}`);}
 const b0=structuredClone(planScenario('dual-isp-campus' as never).board);const r1=b0.devices.find(d=>d.name==='R1')!;r1.net!.routes=(r1.net!.routes??[]).filter(r=>r.prefix!=='192.168.3.0');
 const bad=checkSetup(b0,createNetRuntime()).filter(x=>!x.ok);assert.ok(bad.some(x=>/PC3/.test(x.label)),bad.map(x=>x.label).join('|'));
 const f=bad.find(x=>/PC3/.test(x.label))!.faults[0];const fix=renderFix(b0,f)!;const lines=fix.steps.flatMap(s=>s.lines);
 assert.ok(lines.some(l=>/^ip route 192\.168\.3\.0 255\.255\.255\.0 /.test(l)),lines.join('\n'));assert.ok(!lines.some(l=>/255\.255\.255\.255/.test(l)));
 const t=typeFix(b0,fix);assert.deepEqual(t.refused,[]);assert.deepEqual(checkSetup(t.b,createNetRuntime()).filter(x=>!x.ok).map(x=>x.label),[]);
});

import {blank,ports,portMedium} from '../src/board.ts';
import {cliName} from '../src/cli/common.ts';
import {explainLine} from '../src/cli/messages.ts';
test('P1-4: NX-OS transceiver details read the seated module from the catalogue (type, per-lane bitrate, reach per fibre) — with and without the engine',()=>{
 const d0=dev('switch','nexus-9336c-fx2');const p=ports(d0).find(x=>portMedium(d0,x)==='fiber')!;
 for(const [kind,pn,reach,rate] of [['LR4','GEN-100GBASE-LR4',/9\/125um fiber is 10 km/,/nominal bitrate is 25800 MBit\/sec/],['SR4','QSFP-100G-SR4',/50\/125um OM4 fiber is 100 m/,/nominal bitrate is 25800/]] as const){
  const d={...d0,optics:{[p]:kind},opticPn:{[p]:pn}} as Device;for(const rt of [undefined,createNetRuntime()]){const out=runLiveCli({...blank(),devices:[d]} as Board,'d',consoleStartCli(d),`show interface ${cliName(d,p)} transceiver details`,rt).output;
   assert.match(out,reach,`${pn}: ${out.split('\n').slice(0,10).join(' / ')}`);assert.match(out,rate);assert.match(out,new RegExp(`part number is ${pn}`));assert.doesNotMatch(out,/is 2 km/);}}
});
test('P2-7/P2-8: Junos "unknown command" and the lab\'s own tip lines are explained; Invalid input wording is vendor-neutral; EOS prints one consistent tip for HSRP',()=>{
 const ex=dev('switch','ex4400-48p'),eo=dev('switch','arista-720xp-48zc2'),cx=dev('switch','cx6300m-48p');
 assert.equal(explainLine(ex,'unknown command.')?.id,'junos-unknown');assert.equal(explainLine(ex,"% Tip: Junos has no `enable` — you are logged in with full rights")?.id,'app-tip');assert.equal(explainLine(eo,"% Tip: HSRP isn't supported on Arista")?.id,'app-tip');
 for(const d of [eo,cx]){const e=explainLine(d,"% Invalid input detected at '^' marker.")!;assert.doesNotMatch([e.expert,...e.causes].join(' '),/IOS feature set/);}
 assert.doesNotMatch(explainLine(ex,'error: something odd')!.causes.join(' '),/see the message text/);
 let b:Board={...blank(),devices:[eo]} as Board,s=consoleStartCli(eo);let out='';for(const l of ['enable','configure','standby 1 ip 10.0.0.1']){const r=runLiveCli(b,'d',s,l);b=r.board;s=r.session;out=r.output;}
 assert.match(out,/HSRP isn't supported/);assert.equal((out.match(/% Tip:/g)??[]).length,1,out);
});

test('EOS / NX-OS running-config keeps the floating static distance and replays it (round trip)',()=>{
 for(const m of ['arista-720xp-48zc2','nexus-9336c-fx2']){const d=dev('switch',m);let b:Board={...blank(),devices:[d]} as Board;let s=consoleStartCli(d);
  for(const l of [...(m.startsWith('arista')?['enable','configure']:['configure terminal']),'ip route 0.0.0.0/0 10.1.1.1','ip route 0.0.0.0/0 10.1.4.1 250','end']){const r=runLiveCli(b,'d',s,l);b=r.board;s=r.session;}
  let s2=consoleStartCli(b.devices[0]);let run='';for(const l of [...(m.startsWith('arista')?['enable']:[]),'show running-config']){const r=runLiveCli(b,'d',s2,l);s2=r.session;run=r.output;}
  assert.match(run,/^ip route 0\.0\.0\.0\/0 10\.1\.4\.1 250$/m,m);assert.match(run,/^ip route 0\.0\.0\.0\/0 10\.1\.1\.1$/m);
  const fac={...d} as Device;let b2:Board={...blank(),devices:[fac]} as Board;let s3=consoleStartCli(fac);for(const l of [...(m.startsWith('arista')?['enable','configure']:['configure terminal']),...run.split('\n').filter(l=>/^ip route /.test(l)),'end']){const r=runLiveCli(b2,'d',s3,l);b2=r.board;s3=r.session;}
  assert.deepEqual((b2.devices[0].net?.routes??[]).map(r=>[r.nextHop,r.ad??null]),[['10.1.1.1',null],['10.1.4.1',250]],m);}
});
import {startTicket} from '../src/learn/academy.ts';
test('PoE fault log names a real powered-device port (no "Interface interface" placeholder) — Academy voip ticket',()=>{
 const t=startTicket('voip-choppy') as unknown as {board:Board};const rt=createNetRuntime() as unknown as {logs:(b:Board,id:string)=>string[]};const lines=rt.logs(t.board,'acc-1');
 const il=lines.filter(l=>/ILPOWER/.test(l));assert.ok(il.length,lines.slice(-5).join(' | '));for(const l of il){assert.doesNotMatch(l,/Interface interface/);assert.match(l,/Interface (Gi|GigabitEthernet|Fa|Te|Twe|Fo|Hu|Ethernet|ge-|mge-)\S*\d/);}
});

test('R-P0-a: the FHRP VIP-mismatch fix types only the group lines — SVI address unchanged, Check all green — Cisco, Arista, Juniper, Aruba',()=>{
 for(const vendor of ['cisco','arista','juniper','aruba'] as const){
  const b0=structuredClone(planScenario('dual-isp-campus' as never,{vendor} as never).board);const dsw=b0.devices.find(d=>d.name==='D-SW1')!;
  const sv=(dsw.net!.svis as Record<string,{ip?:string;standby?:Record<string,{ip?:string}>}>)['10'];const g=Object.keys(sv.standby??{})[0];assert.ok(g,`${vendor}: D-SW1 Vlan10 has an FHRP group`);
  const svIp=sv.ip;sv.standby![g].ip='192.168.1.2';
  const bad=checkSetup(b0,createNetRuntime()).filter(x=>!x.ok);const f=bad.flatMap(x=>x.faults).find(x=>/VIP .*vs.*split/.test(x.title));assert.ok(f,`${vendor}: ${bad.map(x=>x.faults[0]?.title).join(' | ')}`);
  const fix=renderFix(b0,f!)!;const lines=fix.steps.flatMap(s=>s.lines);assert.ok(!lines.some(l=>/ip address|family inet address \S+\/\d+$/.test(l.trim())&&!/vrrp-group/.test(l)),`${vendor}: no interface address typed: ${lines.join(' / ')}`);
  const t=typeFix(b0,fix);assert.deepEqual(t.refused,[],vendor);
  const after=(t.b.devices.find(d=>d.name==='D-SW1')!.net!.svis as Record<string,{ip?:string;standby?:Record<string,{ip?:string}>}>)['10'];assert.equal(after.ip,svIp,`${vendor}: SVI address unchanged`);assert.equal(after.standby?.[g]?.ip,'192.168.1.1',`${vendor}: VIP corrected`);
  assert.deepEqual(checkSetup(t.b,createNetRuntime()).filter(x=>!x.ok).map(x=>x.label),[],`${vendor}: all green`);}
});
test('R-P2-e/d: IOS accepts `no standby N ip` (removes the VIP); an admin shutdown logs the real %LINK-5-CHANGED (no LINK-3 "administratively down")',()=>{
 const d=dev('switch','c9300-48p');let b:Board={...blank(),devices:[d]} as Board;let s=consoleStartCli(d);for(const l of ['','no','','enable','configure terminal','interface Vlan10','standby 10 ip 10.0.0.1','standby 10 priority 110','no standby 10 ip']){const r=runLiveCli(b,'d',s,l);b=r.board;s=r.session;if(/standby/.test(l))assert.doesNotMatch(r.output,/Invalid/);}
 const g=(b.devices[0].net!.svis as Record<string,{standby?:Record<string,{ip?:string;priority?:number}>}>)['10'].standby!['10'];assert.equal(g.ip,undefined);assert.equal(g.priority,110);
 const b0=structuredClone(planScenario('dual-isp-campus' as never).board);const rt=createNetRuntime() as unknown as {logs:(b:Board,id:string)=>string[]};const a=b0.devices.find(x=>x.name==='A-SW1')!;rt.logs(b0,a.id);
 const b1=structuredClone(b0);const a1=b1.devices.find(x=>x.id===a.id)!;const p=Object.keys(a1.portProfiles??{}).find(k=>/^Cu/.test(k))??'Cu3';a1.disabled=[...a1.disabled,p];const lg=rt.logs(b1,a.id).join('\n');
 assert.match(lg,/%LINK-5-CHANGED: Interface \S+, changed state to administratively down/);assert.doesNotMatch(lg,/%LINK-3-UPDOWN: [^\n]*administratively down/);
});
test('R-P1-c: NVUE transceiver shows the seated module (OSFP 800G part, not a fixed QSFP28 PN)',()=>{
 const sn=dev('switch','sn5600');const p=ports(sn).find(x=>portMedium(sn,x)==='fiber')!;const d={...sn,optics:{[p]:'2xDR4-800'},opticPn:{}} as Device;
 const out=runLiveCli({...blank(),devices:[d]} as Board,'d',consoleStartCli(d),`nv show interface ${cliName(d,p)} transceiver`).output;
 assert.match(out,/identifier\s+OSFP/,out);assert.doesNotMatch(out,/MMA4Z00-NS400|QSFP28/);assert.match(out,/vendor-pn\s+\S+/);
});

test('R2-P1-b: AOS-CX edits the modelled VRRP group in place (priority/preempt/up kept); show vrrp [brief]; Aruba dual-ISP VIP edit → Check flags it → Type it → 0 failing',()=>{
 const b0=structuredClone(planScenario('dual-isp-campus' as never,{vendor:'aruba'} as never).board);const id=b0.devices.find(d=>d.name==='D-SW1')!.id;
 const g0=(b0.devices.find(d=>d.id===id)!.net!.svis as Record<string,{standby?:Record<string,{ip?:string;priority?:number}>}>)['10'].standby!;const grp=Object.keys(g0)[0];const prio=g0[grp].priority;
 let b=b0;let s=consoleStartCli(b.devices.find(d=>d.id===id)!);const T=(l:string)=>{const r=runLiveCli(b,id,s,l);b=r.board;s=r.session;return r.output;};
 assert.match(T('show vrrp brief'),new RegExp(`vlan10\\s+${grp}\\s+N\\s+ACTIVE\\s+${prio}`));
 for(const l of ['configure terminal','interface vlan 10',`vrrp ${grp} address-family ipv4`,'address 192.168.1.2 primary','exit','exit','end'])assert.doesNotMatch(T(l),/Invalid|Unrecognized/,l);
 const g1=(b.devices.find(d=>d.id===id)!.net!.svis as Record<string,{standby?:Record<string,{ip?:string;priority?:number}>}>)['10'].standby![grp];assert.equal(g1.ip,'192.168.1.2','VIP edited in place');assert.equal(g1.priority,prio,'priority kept');
 assert.match(T('show vrrp'),/Virtual IP address is 192\.168\.1\.2/);
 const bad=checkSetup(b,createNetRuntime()).filter(x=>!x.ok);const f=bad.flatMap(x=>x.faults).find(x=>/VIP .*vs.*split/.test(x.title));assert.ok(f,bad.map(x=>x.faults[0]?.title).join(' | '));
 const t=typeFix(b,renderFix(b,f!)!);assert.deepEqual(t.refused,[]);assert.deepEqual(checkSetup(t.b,createNetRuntime()).filter(x=>!x.ok).map(x=>x.label),[]);
});
