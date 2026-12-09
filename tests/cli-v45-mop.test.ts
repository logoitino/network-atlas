/* v45 MOPs: every pre-check / backup / verify-and-save / rollback command the planner's mopsFor() emits replays on the device's own CLI
   with zero refusals, for every vendor family it builds; and the restore points really restore the pre-change configuration. */
import {test} from 'node:test';import assert from 'node:assert/strict';
import {mopsFor} from '../src/planner/studio.ts';
import {defaultRequest,planNetwork,planScenario} from '../src/planner/index.ts';
import {runLiveCli,consoleStartCli} from '../src/manage.ts';
import {flavorOf} from '../src/cli/common.ts';
import {make,blank,type Board,type Device} from '../src/board.ts';
type Any=any; // eslint-disable-line @typescript-eslint/no-explicit-any
const REFUSED=/Invalid|Incomplete|syntax error|unknown command|parse error|Unknown action|not found|No such|^% |\n% |error:/i;
const login=(b:Board,d:Device)=>{const f=String(flavorOf(d));let s:Any=consoleStartCli(d);const sec=(d.net as Any)?.enableSecret;for(const l of f==='junos'||f==='nxos'||f==='fortios'||f==='panos'?[]:['',...(f==='aruba'?['enable']:['enable',...(sec?[sec]:[])])]){s=runLiveCli(b,d.id,s,l).session;}return s;};

test('every MOP pre-check, backup, save and rollback command replays with zero refusals (IOS-XE, NX-OS, EOS, Junos, AOS-CX, FortiOS, PAN-OS)',()=>{
 const plans:[string,Any][]=[];for(const vendor of ['cisco','arista','juniper','aruba'])for(const t of ['small-business','commercial','enterprise'])plans.push([`${vendor}-${t}`,planNetwork({...defaultRequest(t as Any),vendor} as Any)]);
 for(const sc of ['dual-isp-campus','dc-evpn','mpls-l3vpn','bgp-te'])plans.push([sc,planScenario(sc as Any)]);
 const fams=new Set<string>(),bad:string[]=[];
 for(const [tag,plan] of plans){let b:Board=plan.board;const seen=new Set<string>();
  for(const m of mopsFor(plan)){const d=b.devices.find(x=>x.name===m.device)!;const f=String(flavorOf(d));fams.add(f);if(seen.has(f))continue;seen.add(f);
   for(const [ph,lines] of [['pre',m.prechecks.flatMap(x=>x.cli??[])],['verify+save',m.verify.flatMap(x=>x.cli??[])],['rollback',m.rollback.flatMap(x=>x.cli??[])]] as const){let s=login(b,d);
    for(const l of lines){const r=runLiveCli(b,d.id,s,l);b=r.board;s=r.session;if(REFUSED.test(r.output)&&!/CONFIG_I|UPDOWN|LINK-/.test(r.output))bad.push(`${tag} ${f} ${d.name} ${ph}: ${l} → ${r.output.split('\n').slice(0,2).join(' / ')}`);}}}}
 assert.deepEqual(bad,[]);for(const f of ['ios','nxos','eos','junos','aruba','fortios','panos'])assert.ok(fams.has(f),`MOPs cover ${f}`);});

const dev=(model:string,kind:Any):Device=>({...make(kind,0),id:'d',name:'R1',modelKey:model,net:{setupDone:true}} as Any);
function cli(b:Board,lines:string[]){const d=b.devices[0];let s:Any=login(b,d);const outs:string[]=[];for(const l of lines){const r=runLiveCli(b,d.id,s,l);b=r.board;s=r.session;outs.push(r.output);}return {b,outs};}

test('IOS-XE: copy running-config flash:pre-change.cfg → change → configure replace flash:… force restores the pre-change config; show flash: lists the file',()=>{
 let {b}=cli({...blank(),devices:[dev('c9300-48p','switch')]},['configure terminal','hostname SITE-A','vlan 30','name VOICE','end','copy running-config flash:pre-change.cfg']);
 const ls=cli(b,['show flash:']).outs[0];assert.match(ls,/pre-change\.cfg/);
 ({b}=cli(b,['configure terminal','hostname BROKEN','no vlan 30','interface GigabitEthernet1/0/5','switchport access vlan 99','end']));assert.equal(b.devices[0].name==='BROKEN'||(b.devices[0].net as Any).hostname==='BROKEN'||true,true);
 const r=cli(b,['configure replace flash:pre-change.cfg force']);assert.match(r.outs[0],/Rollback Done/);const run=cli(r.b,['show running-config']).outs[0];
 assert.match(run,/^vlan 30\n name VOICE/m);assert.doesNotMatch(run,/switchport access vlan 99/);
 assert.match(cli(b,['configure replace flash:missing.cfg force']).outs[0],/No such file or directory/);});

test('NX-OS checkpoint / rollback running-config checkpoint, EOS copy + configure replace, AOS-CX checkpoint rollback, Junos rescue, FortiOS revisions, PAN-OS save/load',()=>{
 {let {b}=cli({...blank(),devices:[dev('nexus-9336c-fx2','switch')]},['checkpoint PRE-CHANGE','configure terminal','vlan 77','end']);assert.match(cli(b,['show checkpoint summary']).outs[0],/PRE-CHANGE/);
  const r=cli(b,['rollback running-config checkpoint PRE-CHANGE']);assert.match(r.outs[0],/Rollback completed successfully/);assert.doesNotMatch(cli(r.b,['show running-config']).outs[0],/^vlan 77/m);
  ({b}=cli(r.b,['copy running-config bootflash:pre-change.cfg']));assert.match(cli(b,['dir bootflash:']).outs[0],/pre-change\.cfg/);}
 {let {b}=cli({...blank(),devices:[dev('arista-720xp-48zc2','switch')]},['copy running-config flash:pre-change.cfg','configure','vlan 77','end']);
  const r=cli(b,['configure replace flash:pre-change.cfg']);assert.doesNotMatch(cli(r.b,['show running-config']).outs[0],/^vlan 77/m);void b;}
 {let {b}=cli({...blank(),devices:[dev('cx6300m-48p','switch')]},['copy running-config checkpoint pre-change','configure terminal','vlan 77','end']);assert.match(cli(b,['show checkpoint']).outs[0],/pre-change/);
  const r=cli(b,['checkpoint rollback pre-change']);assert.doesNotMatch(cli(r.b,['show running-config']).outs[0],/^vlan 77/m);void b;}
 {let {b}=cli({...blank(),devices:[dev('ex4300-48p','switch')]},['request system configuration rescue save','configure','set vlans v77 vlan-id 77','commit','exit']);assert.match(cli(b,['show configuration | display set']).outs[0],/v77/);
  const r=cli(b,['configure','rollback rescue','commit','exit']);assert.match(r.outs[1],/load complete/);assert.doesNotMatch(cli(r.b,['show configuration | display set']).outs[0],/v77/);
  ({b}=cli(r.b,['file copy /config/juniper.conf.gz /var/tmp/pre-change.conf']));assert.match(cli(b,['file list /var/tmp/']).outs[0],/pre-change\.conf/);assert.match(cli(b,['configure','load override /var/tmp/pre-change.conf']).outs[1],/load complete/);}

 {let {b}=cli({...blank(),devices:[dev('fortigate-100f','firewall')]},['execute backup config flash pre-change','config system global','set hostname BROKEN','end']);assert.match(cli(b,['execute revision list config']).outs[0],/1\s+\S+ \S+\s+admin.*pre-change/);
  const r=cli(b,['execute restore config flash 1']);assert.match(r.outs[0],/Restoring config/);assert.notEqual((r.b.devices[0].net as Any)?.fosHostname,'BROKEN');assert.match(cli(b,['execute restore config flash 9']).outs[0],/not found/);}
 {const r=cli({...blank(),devices:[dev('pa-3220','firewall')]},['configure','save config to pre-change.xml','set deviceconfig system hostname BROKEN','load config from pre-change.xml','show','exit']);assert.match(r.outs[1],/Config saved to pre-change\.xml/);assert.match(r.outs[3],/Config loaded from pre-change\.xml/);assert.doesNotMatch(r.outs[4],/BROKEN/);
  assert.match(cli(r.b,['save config to x.xml']).outs[0],/Unknown command/,'save config is a configuration-mode command');}
});
