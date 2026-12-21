import test from 'node:test';
import assert from 'node:assert/strict';
import {auditAllSelectableModels} from '../src/cliParityAudit.ts';
import {EXERCISES} from '../src/exercises/index.ts';
import {
 MNEMONIC_CARDS,
 MATCH_PAIRS,
 SEQUENCE_PUZZLES,
 ROSETTA_ROUNDS,
 dealMatchBoard,
 scrambleSequence,
} from '../src/learn/memoryArcade.ts';
import {dev,board,wire} from '../src/exercises/kit.ts';
import {initialCli,runLiveCli} from '../src/manage.ts';
import {at,ports} from '../src/board.ts';
import {cliPortName,patchDevice} from '../src/cli/common.ts';
import {familyOf,fromIosLines,vendorLabel} from '../src/cli/intents.ts';
import {applianceModels,realPortName,type ApplianceModel} from '../src/references.ts';

test('all 129 selectable catalog models pass CLI status, ConfigTab->CLI intent translation, CLI->UI state sync, and defined vendorLabel with 0 gaps',()=>{
 const res=auditAllSelectableModels();
 assert.equal(res.checked,129);
 assert.deepEqual(res.gaps,[],`Unexpected CLI↔UI parity gaps:\n${res.gaps.map(g=>`${g.modelKey} (${g.flavor}) [${g.stage}]: ${g.detail}`).join('\n')}`);
 for(const [kind,list] of Object.entries(applianceModels)){
  for(const m of list){
   const d={...dev('vl',kind as never,'vl-1',0,0),modelKey:m.key as ApplianceModel};
   const lbl=vendorLabel(d);
   assert.ok(typeof lbl==='string'&&lbl.length>0&&lbl!=='undefined',`Missing vendorLabel for ${m.key}: ${lbl}`);
  }
 }
});

test('two-way CLI <-> UI sync across FortiOS, PAN-OS, RouterOS, F5 & NetCloud (including unset/delete and GUI edits surviving next CLI commit)',async ()=>{
 // FortiGate 100F: set -> unset -> GUI edit -> unrelated CLI edit preserves GUI edit
 {
  let b=board([{...dev('fg','firewall','fg-1',0,0),modelKey:'fortigate-100f'}],[]),s={...initialCli};
  for(const l of ['config system interface','edit wan1','set description ISP-PRIMARY','set status down','next','end']){
   const r=runLiveCli(b,'fg',s,l);b=r.board;s=r.session;
  }
  assert.equal(at(b,'fg')!.net?.ifaces?.Cu1?.description,'ISP-PRIMARY');
  assert.ok(at(b,'fg')!.disabled.includes('Cu1'));
  // unset clears both
  for(const l of ['config system interface','edit wan1','unset description','unset status','next','end']){
   const r=runLiveCli(b,'fg',s,l);b=r.board;s=r.session;
  }
  assert.equal(at(b,'fg')!.net?.ifaces?.Cu1?.description,undefined);
  assert.ok(!at(b,'fg')!.disabled.includes('Cu1'));
  // GUI ConfigTab sets description + disabled, then unrelated CLI hostname edit must keep GUI values
  const cur=at(b,'fg')!;
  b=patchDevice(b,'fg',{disabled:['Cu1'],net:{...cur.net,ifaces:{...cur.net?.ifaces,Cu1:{...(cur.net?.ifaces?.Cu1??{}),description:'GUI-WAN'}}}});
  for(const l of ['config system global','set hostname FG-HQ','end']){
   const r=runLiveCli(b,'fg',s,l);b=r.board;s=r.session;
  }
  assert.equal(at(b,'fg')!.name,'FG-HQ');
  assert.equal(at(b,'fg')!.net?.ifaces?.Cu1?.description,'GUI-WAN');
  assert.ok(at(b,'fg')!.disabled.includes('Cu1'));
 }
 // Palo Alto PA-3220: set -> delete -> GUI edit -> unrelated CLI commit preserves GUI edit & shows in running config
 {
  let b=board([{...dev('pa','firewall','pa-1',0,0),modelKey:'pa-3220'}],[]),s={...initialCli};
  for(const l of ['configure','set network interface ethernet ethernet1/1 comment WAN-EDGE','set network interface ethernet ethernet1/1 link-state down','commit']){
   const r=runLiveCli(b,'pa',s,l);b=r.board;s=r.session;
  }
  assert.equal(at(b,'pa')!.net?.ifaces?.Cu1?.description,'WAN-EDGE');
  assert.ok(at(b,'pa')!.disabled.includes('Cu1'));
  // delete clears both on commit
  for(const l of ['delete network interface ethernet ethernet1/1 comment','delete network interface ethernet ethernet1/1 link-state','commit']){
   const r=runLiveCli(b,'pa',s,l);b=r.board;s=r.session;
  }
  assert.equal(at(b,'pa')!.net?.ifaces?.Cu1?.description,undefined);
  assert.ok(!at(b,'pa')!.disabled.includes('Cu1'));
  // GUI ConfigTab sets description + disabled, then unrelated CLI hostname commit keeps GUI values
  const cur=at(b,'pa')!;
  b=patchDevice(b,'pa',{disabled:['Cu1'],net:{...cur.net,ifaces:{...cur.net?.ifaces,Cu1:{...(cur.net?.ifaces?.Cu1??{}),description:'GUI-PA-WAN'}}}});
  s={...initialCli};
  for(const l of ['configure','set deviceconfig system hostname PA-HQ','commit']){
   const r=runLiveCli(b,'pa',s,l);b=r.board;s=r.session;
  }
  assert.equal(at(b,'pa')!.name,'PA-HQ');
  assert.equal(at(b,'pa')!.net?.ifaces?.Cu1?.description,'GUI-PA-WAN');
  assert.ok(at(b,'pa')!.disabled.includes('Cu1'));
 }
 // MikroTik CCR2004 (RouterOS v7)
 {
  let b=board([{...dev('mk','router','mk-1',0,0),modelKey:'mikrotik-ccr2004-16g-2s'}],[]),s={...initialCli};
  const r=runLiveCli(b,'mk',s,'/interface ethernet set [ find default-name=ether1 ] comment="BRANCH-UPLINK" disabled=yes');
  const mk=at(r.board,'mk')!;
  assert.equal(mk.net?.ifaces?.Cu1?.description,'BRANCH-UPLINK');
  assert.ok(mk.disabled.includes('Cu1'));
 }
  // F5 BIG-IP r2800 (TMOS tmsh)
  {
   let b=board([{...dev('f5','firewall','f5-1',0,0),modelKey:'f5-r2800'}],[]),s={...initialCli};
   for(const l of ['modify sys global-settings hostname F5-ADC-PROD','modify net interface 1.1 description VIP-TRUNK disabled','create net vlan external interfaces add { 1.1 } tag 20']){
    const r=runLiveCli(b,'f5',s,l);b=r.board;s=r.session;
    assert.ok(!/Syntax Error/i.test(r.output),r.output);
   }
   const f5=at(b,'f5')!;
   assert.equal(f5.name,'F5-ADC-PROD');
   assert.equal(f5.net?.ifaces?.Fo1?.description,'VIP-TRUNK');
   assert.ok(f5.disabled.includes('Fo1'));
  }
  // FortiSwitch 148F-FPOE: CLI description -> GUI update -> unrelated CLI edit preserves GUI description
  {
   let b=board([{...dev('fs','switch','fs-1',0,0),modelKey:'fs-148f-poe'}],[]),s={...initialCli};
   for(const l of ['config switch interface','edit "port1"','set description "CLI-DESC"','next','end']){
    const r=runLiveCli(b,'fs',s,l);b=r.board;s=r.session;
   }
   assert.equal(at(b,'fs')!.net?.ifaces?.Cu1?.description,'CLI-DESC');
   const cur=at(b,'fs')!;
   b=patchDevice(b,'fs',{net:{...cur.net,ifaces:{...cur.net?.ifaces,Cu1:{...(cur.net?.ifaces?.Cu1??{}),description:'GUI-SW-DESC'}}}});
   for(const l of ['config system global','set hostname FS-HQ','end']){
    const r=runLiveCli(b,'fs',s,l);b=r.board;s=r.session;
   }
   assert.equal(at(b,'fs')!.name,'FS-HQ');
   assert.equal(at(b,'fs')!.net?.ifaces?.Cu1?.description,'GUI-SW-DESC');
  }
  // Aruba AOS-CX Mgmt0 description (including show running-config persistence)
  {
   let b=board([{...dev('ar','switch','ar-1',0,0),modelKey:'cx6300m-48p'}],[]),s={...initialCli};
   const tr=fromIosLines(at(b,'ar')!,['interface mgmt',' description OOB-MGMT']);
   for(const l of tr.lines){const r=runLiveCli(b,'ar',s,l);b=r.board;s=r.session;assert.ok(!/Invalid input/i.test(r.output),r.output);}
   assert.equal((at(b,'ar')!.net as {mgmt?:{description?:string}})?.mgmt?.description,'OOB-MGMT');
   assert.equal(at(b,'ar')!.net?.ifaces?.Mgmt0,undefined,'AOS-CX Mgmt0 stays in net.mgmt, not net.ifaces');
   const rc=runLiveCli(b,'ar',initialCli,'show running-config').output;
   assert.match(rc,/interface mgmt[\s\S]*description OOB-MGMT/);
  }
  // Loopback0 interface-mode OSPF advertises into live OSPF engine & show ip ospf interface
  {
   const r1=dev('r1','router','R1',0,0),r2=dev('r2','router','R2',100,0);
   let b=board([r1,r2],[wire('c1','r1','Cu1','r2','Cu1','cat6-ethernet')]);
   const {createNetRuntime}=await import('../src/net/engine.ts');
   const rt=createNetRuntime();
   for(const [id,ip,withLo] of [['r1','10.0.0.1',true],['r2','10.0.0.2',false]] as const){
    let s={...initialCli};
    const pn=cliPortName(b,at(b,id)!,'Cu1');
    const cmds=['enable','configure terminal',`interface ${pn}`,`ip address ${ip} 255.255.255.252`,'no shutdown','ip ospf 1 area 0',...(withLo?['interface Loopback0','ip address 10.255.0.1 255.255.255.255','ip ospf 1 area 0']:[]),'end'];
    for(const l of cmds){const r=runLiveCli(b,id,s,l,rt);b=r.board;s=r.session;}
   }
   assert.match(runLiveCli(b,'r1',initialCli,'show ip ospf interface Loopback0',rt).output,/Loopback0 is up/);
   assert.ok(rt.routes(b,'r2').some(r=>r.prefix==='10.255.0.1'&&r.code.startsWith('O')),'R2 learns R1 Loopback0 via OSPF');
   // Logical Diagram never renders "[object Object]" for interface-mode OSPF
   const {diagramFacts}=await import('../src/diagram/facts.ts');
   const df=JSON.stringify(diagramFacts(b,rt));
   assert.ok(!df.includes('[object Object]'),df);
  }
  // NX-OS show running-config renders clean `ip router ospf 1 area 0.0.0.X` with zero NaN or undefined
  {
   let b=board([{...dev('nx','switch','NX1',0,0),modelKey:'nexus-9336c-fx2'}],[]),s={...initialCli};
   for(const l of ['configure terminal','feature ospf','interface Ethernet1/1','no switchport','ip address 10.1.1.1/30','ip router ospf 1 area 1','interface loopback0','ip address 10.255.0.9/32','ip router ospf 1 area 0','end']){
    const r=runLiveCli(b,'nx',s,l);b=r.board;s=r.session;
   }
   const rc=runLiveCli(b,'nx',initialCli,'show running-config').output;
   assert.ok(!/NaN|undefined/.test(rc),rc);
   assert.match(rc,/ip router ospf 1 area 0\.0\.0\.1/);
   assert.match(rc,/ip router ospf 1 area 0\.0\.0\.0/);
  }
  // Cumulus NVUE preserves GUI ConfigTab edits (including OspfForm networks) across subsequent `nv config apply`
  {
   let b=board([{...dev('nv','switch','NV1',0,0),modelKey:'sn5600'}],[]),s={...initialCli};
   for(const l of ['nv set system hostname NV-LEAF1','nv config apply']){const r=runLiveCli(b,'nv',s,l);b=r.board;s=r.session;}
   const cur=at(b,'nv')!;
   b=patchDevice(b,'nv',{net:{...cur.net,ospf:{pid:1,networks:[{net:'10.0.0.0',wildcard:'0.0.0.255',area:0}]},ifaces:{...cur.net?.ifaces,Fo1:{...(cur.net?.ifaces?.Fo1??{}),ip:'10.0.0.1',mask:'255.255.255.0',routed:true,description:'GUI-FABRIC'}}}});
   for(const l of ['nv set system hostname NV-LEAF1B','nv config apply']){const r=runLiveCli(b,'nv',s,l);b=r.board;s=r.session;}
   assert.equal(at(b,'nv')!.name,'NV-LEAF1B');
   assert.equal(at(b,'nv')!.net?.ifaces?.Fo1?.description,'GUI-FABRIC');
   assert.ok(at(b,'nv')!.net?.ospf,'NVUE preserves OSPF across hostname apply');
  }
  // IOS-XR preserves OspfForm networks across unrelated `commit` and cleanly removes Loopback0 when OSPF was enabled on it
  {
   let b=board([{...dev('xr','router','XR1',0,0),modelKey:'asr9902'}],[]),s={...initialCli};
   const cur=at(b,'xr')!;
   b=patchDevice(b,'xr',{net:{...cur.net,ifaces:{Fo1:{ip:'10.0.0.1',mask:'255.255.255.0'}},ospf:{pid:1,networks:[{net:'10.0.0.0',wildcard:'0.0.0.255',area:0}]}}});
   for(const l of ['configure','hostname XR-CORE','commit']){const r=runLiveCli(b,'xr',s,l);b=r.board;s=r.session;}
   assert.equal(at(b,'xr')!.net?.ospf?.networks.length,1,'IOS-XR preserves ospf.networks across hostname commit');
   for(const l of ['interface Loopback0','ipv4 address 10.255.0.7 255.255.255.255','router ospf 1','area 0','interface Loopback0','commit','root','no interface Loopback0','commit']){const r=runLiveCli(b,'xr',s,l);b=r.board;s=r.session;}
   assert.equal(at(b,'xr')!.net?.loopbacks?.['0'],undefined,'IOS-XR global no interface Loopback0 removes Loopback0 even when in OSPF');
   assert.deepEqual(at(b,'xr')!.net?.ospf?.networks,[{net:'10.0.0.0',wildcard:'0.0.0.255',area:0}],'IOS-XR no interface Loopback0 prunes Loopback0 /32 while keeping 10.0.0.0/24');
  }
  // EOS show running-config renders `ip ospf area 0.0.0.0` (not IOS `ip ospf 1 area 0`)
  {
   let b=board([{...dev('eo','switch','EOS1',0,0),modelKey:'arista-7050sx3-48yc8'}],[]),s={...initialCli};
   for(const l of ['enable','configure','router ospf 1','interface Loopback0','ip address 10.255.0.4/32','ip ospf area 0.0.0.0','end']){const r=runLiveCli(b,'eo',s,l);b=r.board;s=r.session;}
   const rc=runLiveCli(b,'eo',initialCli,'show running-config').output;
   assert.match(rc,/ip ospf area 0\.0\.0\.0/);
   assert.doesNotMatch(rc,/ip ospf 1 area/);
  }
  // Deleting Loopback0 or Vlan20 while OSPF is still enabled on it cleanly removes the interface (zero zombies / commit errors) across PAN-OS, Junos, NVUE & FortiSwitch
  {
   for(const [kind,mk] of [['firewall','pa-3220'],['router','mx204'],['switch','sn5600']] as [Parameters<typeof dev>[1],ApplianceModel][]){
    let b=board([{...dev('x',kind,'X1',0,0),modelKey:mk}],[]),s={...initialCli};
    for(const l of fromIosLines(at(b,'x')!,['interface Loopback0',' ip address 10.255.0.9 255.255.255.255','interface Loopback0',' ip ospf 1 area 0']).lines){if(!l.trim()||l.trim().startsWith('#'))continue;const r=runLiveCli(b,'x',s,l);b=r.board;s=r.session;}
    for(const l of fromIosLines(at(b,'x')!,['no interface Loopback0']).lines){if(!l.trim()||l.trim().startsWith('#'))continue;const r=runLiveCli(b,'x',s,l);assert.doesNotMatch(r.output,/Validation Error|Commit failed|error:/i);b=r.board;s=r.session;}
    assert.equal(at(b,'x')!.net?.loopbacks?.['0'],undefined,`${mk} removes Loopback0 cleanly even when OSPF was active`);
   }
   for(const mk of ['ex4400-48p','fs-148f-poe'] as ApplianceModel[]){
    let b=board([{...dev('sw','switch','SW1',0,0),modelKey:mk}],[]),s={...initialCli};
    for(const l of fromIosLines(at(b,'sw')!,['interface vlan 20',' ip address 10.0.20.1 255.255.255.0','interface vlan 20',' ip ospf 1 area 0','interface vlan 20',' shutdown']).lines){if(!l.trim()||l.trim().startsWith('#'))continue;const r=runLiveCli(b,'sw',s,l);assert.doesNotMatch(r.output,/error:|Command fail|Invalid/i);b=r.board;s=r.session;}
    for(const l of fromIosLines(at(b,'sw')!,['no interface vlan 20']).lines){if(!l.trim()||l.trim().startsWith('#'))continue;const r=runLiveCli(b,'sw',s,l);assert.doesNotMatch(r.output,/error:|Command fail|Invalid/i);b=r.board;s=r.session;}
    assert.equal(at(b,'sw')!.net?.svis?.['20'],undefined,`${mk} removes Vlan20 SVI cleanly`);
   }
  }
  // FortiGate interface-mode OSPF configured in ConfigTab survives subsequent FortiOS CLI edits
  {
   let b=board([{...dev('fg','firewall','FG1',0,0),modelKey:'fortigate-100f'}],[]),s={...initialCli};
   const d0=at(b,'fg')!;
   b=patchDevice(b,'fg',{net:{...d0.net,ospf:{pid:1,networks:[]},ifaces:{Cu1:{ip:'10.0.0.1',mask:'255.255.255.0',ospfArea:{pid:1,area:0}}}}});
   for(const l of ['config system global','set hostname FG-SYNC','end']){const r=runLiveCli(b,'fg',s,l);b=r.board;s=r.session;}
   assert.ok(at(b,'fg')!.net?.ospf?.networks.some(x=>x.net==='10.0.0.1'&&x.area===0),'FortiGate preserves GUI interface-mode OSPF across CLI edits');
   const d1=at(b,'fg')!;
   b=patchDevice(b,'fg',{net:{...d1.net,routes:[{prefix:'10.1.0.0',mask:'255.255.255.0',nextHop:'10.0.0.2'}]}} );
   for(const l of ['config router static','edit 2','set dst 192.168.99.0 255.255.255.0','set gateway 10.0.0.254','next','end']){const r=runLiveCli(b,'fg',s,l);b=r.board;s=r.session;}
   assert.equal(at(b,'fg')!.net?.routes?.length,2,'FortiGate preserves both GUI static route and multi-line CLI edit 2');
  }
  // Chronological L3+OSPF -> GUI switchport + access VLAN on EOS & Junos, and physical no ip address / no description across vendors
  {
   for(const mk of ['arista-7050sx3-48yc8','ex4400-48p'] as ApplianceModel[]){
    let b=board([{...dev('sw','switch','SW1',0,0),modelKey:mk}],[]),s={...initialCli};
    const p=ports(at(b,'sw')!).find(q=>/^(Cu|Fo)\d+$/.test(q))!,cliIf=cliPortName(b,at(b,'sw')!,p);
    for(const l of fromIosLines(at(b,'sw')!,[`interface ${cliIf}`,' no switchport',`interface ${cliIf}`,' ip address 10.0.9.1 255.255.255.0',`interface ${cliIf}`,' ip ospf 1 area 0']).lines){if(!l.trim()||l.trim().startsWith('#'))continue;const r=runLiveCli(b,'sw',s,l);b=r.board;s=r.session;}
    const mutated=patchDevice(b,'sw',{portProfiles:{[p]:{mode:'access',vlan:20}},net:{...at(b,'sw')!.net,ifaces:{...at(b,'sw')!.net?.ifaces,[p]:{routed:false}}}});
    const tr=fromIosLines(at(mutated,'sw')!,[`interface ${cliIf}`,' switchport',`interface ${cliIf}`,' switchport access vlan 20']);
    for(const l of tr.lines){if(!l.trim()||l.trim().startsWith('#'))continue;const r=runLiveCli(b,'sw',s,l);assert.doesNotMatch(r.output,/Command rejected|error:/i);b=r.board;s=r.session;}
    assert.deepEqual(at(b,'sw')!.portProfiles?.[p],{mode:'access',vlan:20},`${mk} transitions existing L3+OSPF port to L2 access VLAN 20`);
   }
   for(const [kind,mk] of [['router','asr9902'],['firewall','pa-3220'],['switch','wedge400'],['router','mikrotik-ccr2004-16g-2s']] as [Parameters<typeof dev>[1],ApplianceModel][]){
    let b=board([{...dev('r',kind,'R1',0,0),modelKey:mk}],[]),s={...initialCli};
    const p=ports(at(b,'r')!).find(q=>/^(Cu|Fo)\d+$/.test(q))!,cliIf=cliPortName(b,at(b,'r')!,p);
    const tr=fromIosLines(at(b,'r')!,[`interface ${cliIf}`,' description UPLINK',`interface ${cliIf}`,' ip address 10.0.5.1 255.255.255.0',`interface ${cliIf}`,' no description',`interface ${cliIf}`,' no ip address']);
    assert.deepEqual(tr.untranslated,[],`${mk} translates physical no description & no ip address`);
    for(const l of tr.lines){if(!l.trim()||l.trim().startsWith('#'))continue;const r=runLiveCli(b,'r',s,l);assert.doesNotMatch(r.output,/Validation Error|Commit failed|Error:|failure:|Invalid/i);b=r.board;s=r.session;}
    assert.equal(at(b,'r')!.net?.ifaces?.[p]?.ip,undefined,`${mk} clears physical IP`);
    assert.equal(at(b,'r')!.net?.ifaces?.[p]?.description,undefined,`${mk} clears physical description`);
   }
  }
  // NX-OS & AOS-CX overwriting an OSPF interface IP prunes the superseded /32 from ospf.networks
  {
   let b=board([{...dev('nx','switch','NX1',0,0),modelKey:'nexus-9336c-fx2'}],[]),s={...initialCli};
   for(const l of ['configure terminal','feature ospf','interface Ethernet1/1','no switchport','ip address 10.0.0.1/24','ip router ospf 1 area 0','ip address 10.0.0.9/24','end']){const r=runLiveCli(b,'nx',s,l);b=r.board;s=r.session;}
   const rc=runLiveCli(b,'nx',initialCli,'show running-config').output;
   assert.doesNotMatch(rc,/network 10\.0\.0\.1/);
   // NX-OS SVI OSPF via fromIosLines emits `feature interface-vlan` on a fresh switch
   let bSv=board([{...dev('nx2','switch','NX2',0,0),modelKey:'nexus-9336c-fx2'}],[]),sSv={...initialCli};
   for(const l of fromIosLines(at(bSv,'nx2')!,['interface Vlan20',' ip ospf 1 area 0','interface Vlan20',' no ip ospf 1 area 0']).lines){if(!l.trim()||l.trim().startsWith('#'))continue;const r=runLiveCli(bSv,'nx2',sSv,l);assert.doesNotMatch(r.output,/Invalid command/i);bSv=r.board;sSv=r.session;}
  }
  // Junos `no router ospf 1` (`delete protocols ospf`) clears `net.ospf` even when `routing-options router-id` is set
  {
   let b=board([{...dev('jr','router','JR1',0,0),modelKey:'mx204'}],[]),s={...initialCli};
   for(const l of ['configure','set routing-options router-id 1.1.1.1','set interfaces et-0/0/0 unit 0 family inet address 10.10.10.1/24','set protocols ospf area 0.0.0.0 interface et-0/0/0.0','commit and-quit']){const r=runLiveCli(b,'jr',s,l);b=r.board;s=r.session;}
   assert.equal(at(b,'jr')!.net?.ospf?.routerId,'1.1.1.1');
   for(const l of fromIosLines(at(b,'jr')!,['no router ospf 1']).lines){const r=runLiveCli(b,'jr',s,l);b=r.board;s=r.session;}
   assert.equal(at(b,'jr')!.net?.ospf,undefined,'Junos delete protocols ospf clears net.ospf cleanly');
   assert.match(runLiveCli(b,'jr',initialCli,'show configuration | display set').output,/set routing-options router-id 1\.1\.1\.1/);
   // GUI OSPF enable after Junos `routing-options router-id` preserves `set routing-options router-id`
   const jrCur=at(b,'jr')!;
   b=patchDevice(b,'jr',{net:{...jrCur.net,ospf:{pid:1,networks:[{net:'10.10.10.0',wildcard:'0.0.0.255',area:0}]}}});
   assert.match(runLiveCli(b,'jr',initialCli,'show configuration | display set').output,/set routing-options router-id 1\.1\.1\.1/);
   // Junos BGP inheriting `routing-options router-id` does NOT fabricate `set protocols bgp router-id`, so updating/deleting `routing-options router-id` updates `net.bgp.routerId`
   let b2=board([{...dev('jb','router','JB1',0,0),modelKey:'mx204'}],[]),s2={...initialCli};
   for(const l of ['configure','set routing-options router-id 1.1.1.1','set routing-options autonomous-system 65001','set protocols bgp group IBGP type internal','set protocols bgp group IBGP neighbor 10.0.0.2','commit']){const r=runLiveCli(b2,'jb',s2,l);b2=r.board;s2=r.session;}
   assert.equal(at(b2,'jb')!.net?.bgp?.routerId,'1.1.1.1');
   assert.doesNotMatch(runLiveCli(b2,'jb',initialCli,'show configuration | display set').output,/set protocols bgp router-id/);
   for(const l of ['set routing-options router-id 2.2.2.2','commit']){const r=runLiveCli(b2,'jb',s2,l);b2=r.board;s2=r.session;}
   assert.equal(at(b2,'jb')!.net?.bgp?.routerId,'2.2.2.2');
   for(const l of ['delete routing-options router-id','commit and-quit']){const r=runLiveCli(b2,'jb',s2,l);b2=r.board;s2=r.session;}
   assert.equal(at(b2,'jb')!.net?.bgp?.routerId,undefined);
   // OSPF `(no )?router-id` translates and clears `net.ospf.routerId` cleanly on AOS-CX, IOS-XR & SONiC, and Cradlepoint `interface-ip` targets the exact port
   for(const [kind,mk] of [['switch','cx6300m-48p'],['router','asr9902'],['switch','wedge400']] as [Parameters<typeof dev>[1],ApplianceModel][]){
    let br=board([{...dev('ro',kind,'RO1',0,0),modelKey:mk}],[]),sr={...initialCli};
    for(const l of fromIosLines(at(br,'ro')!,['router ospf 1',' router-id 9.9.9.9']).lines){const r=runLiveCli(br,'ro',sr,l);assert.doesNotMatch(r.output,/Invalid|Unknown command/i);br=r.board;sr=r.session;}
    assert.equal(at(br,'ro')!.net?.ospf?.routerId,'9.9.9.9');
    for(const l of fromIosLines(at(br,'ro')!,['router ospf 1',' no router-id']).lines){const r=runLiveCli(br,'ro',sr,l);assert.doesNotMatch(r.output,/Invalid|Unknown command/i);br=r.board;sr=r.session;}
    assert.equal(at(br,'ro')!.net?.ospf?.routerId,undefined,`${mk} clears OSPF router-id`);
   }
   {
    let bc=board([{...dev('cp','router','CP1',0,0),modelKey:'cradlepoint-e3000'}],[]),sc={...initialCli};
    for(const l of fromIosLines(at(bc,'cp')!,['interface lan2',' ip address 192.168.50.1 255.255.255.0']).lines){const r=runLiveCli(bc,'cp',sc,l);assert.doesNotMatch(r.output,/Invalid|Unknown/i);bc=r.board;sc=r.session;}
    assert.equal(at(bc,'cp')!.net?.ifaces?.Cu4?.ip,'192.168.50.1','Cradlepoint lan2 sets Cu4 IP, not Cu3');
    // Cisco ISE `cisco-sns-3615` per-port IP, no ip address, and shutdown/no shutdown target the exact interface without fabricating default-gateway
    let bi=board([{...dev('is','server','ISE1',0,0),modelKey:'cisco-sns-3615'}],[]),si={...initialCli};
    const trIse=fromIosLines(at(bi,'is')!,['interface GigabitEthernet1',' ip address 10.55.0.1 255.255.255.0','interface GigabitEthernet1',' shutdown']);
    assert.deepEqual(trIse.untranslated,[],'ISE translates per-port IP and shutdown');
    for(const l of trIse.lines){const r=runLiveCli(bi,'is',si,l);assert.doesNotMatch(r.output,/Invalid/i);bi=r.board;si=r.session;}
    assert.equal(at(bi,'is')!.net?.ifaces?.Cu3?.ip,'10.55.0.1','ISE GigabitEthernet1 sets Cu3 IP');
    assert.equal(at(bi,'is')!.net?.host?.gateway,undefined,'ISE interface-ip does not invent default-gateway');
    assert.ok(at(bi,'is')!.disabled.includes('Cu3'),'ISE GigabitEthernet1 shutdown disables Cu3');
    // OSPF Process ID change in ConfigTab keeps OSPF active across both multi-process (EOS) and single-instance (Junos) CLIs
    let be=board([{...dev('eo2','switch','EO2',0,0),modelKey:'arista-7050sx3-48yc8'}],[]),se={...initialCli};
    for(const l of fromIosLines(at(be,'eo2')!,['no router ospf 1','router ospf 10',' router-id 10.10.10.10',' network 10.0.0.0 0.0.0.255 area 0']).lines){if(!l.trim()||l.trim().startsWith('#'))continue;const r=runLiveCli(be,'eo2',se,l);assert.doesNotMatch(r.output,/Invalid|Lab supports one/i);be=r.board;se=r.session;}
    assert.equal(at(be,'eo2')!.net?.ospf?.pid,10,'EOS updates OSPF PID to 10');
    assert.equal(at(be,'eo2')!.net?.ospf?.routerId,'10.10.10.10');
    let bj=board([{...dev('jr3','router','JR3',0,0),modelKey:'mx204'}],[]),sj={...initialCli};
    for(const l of fromIosLines(at(bj,'jr3')!,['interface et-0/0/0',' ip address 10.0.0.1 255.255.255.0','no router ospf 1','router ospf 10',' router-id 10.10.10.10',' network 10.0.0.0 0.0.0.255 area 0']).lines){if(!l.trim()||l.trim().startsWith('#'))continue;const r=runLiveCli(bj,'jr3',sj,l);assert.doesNotMatch(r.output,/error:|syntax/i);bj=r.board;sj=r.session;}
    assert.ok(at(bj,'jr3')!.net?.ospf,'Junos keeps OSPF active across single-instance PID edit');
    assert.equal(at(bj,'jr3')!.net?.ifaces?.[ports(at(bj,'jr3')!)[0]]?.ip,'10.0.0.1','Junos OSPF network statement never clobbers interface IP with 10.10.10.1');
    // Mgmt0 `description` / `no description` round-trips cleanly across IOS-XE, EOS, NX-OS & IOS-XR, and ISE `CIMC` never rewrites `Gi0`
    for(const [kind,mk] of [['switch','c9300-48p'],['switch','arista-7050sx3-48yc8'],['switch','nexus-9336c-fx2'],['router','asr9902'],['router','mx204'],['switch','cx6300m-48p']] as [Parameters<typeof dev>[1],ApplianceModel][]){
     let bm=board([{...dev('mg',kind,'MG1',0,0),modelKey:mk}],[]),sm={...initialCli};
     const pn=cliPortName(bm,at(bm,'mg')!,'Mgmt0');
     const wrap=(ls:string[])=>mk==='c9300-48p'?['enable','configure terminal',...ls,'end']:ls;
     for(const l of wrap(fromIosLines(at(bm,'mg')!,[`interface ${pn}`,' description OOB-NET',`interface ${pn}`,' ip address 192.168.100.11 255.255.255.0']).lines)){if(!l.trim()||l.trim().startsWith('#'))continue;const r=runLiveCli(bm,'mg',sm,l);assert.doesNotMatch(r.output,/Invalid|No configuration changes|error:/i);bm=r.board;sm=r.session;}
     assert.equal((at(bm,'mg')!.net as {mgmt?:{description?:string}})?.mgmt?.description,'OOB-NET',`${mk} Mgmt0 description syncs to net.mgmt`);
     assert.equal(at(bm,'mg')!.net?.ifaces?.Mgmt0,undefined,`${mk} Mgmt0 keeps net.ifaces.Mgmt0 undefined`);
     for(const l of wrap(fromIosLines(at(bm,'mg')!,[`interface ${pn}`,' no description',`interface ${pn}`,' no ip address']).lines)){if(!l.trim()||l.trim().startsWith('#'))continue;const r=runLiveCli(bm,'mg',sm,l);assert.doesNotMatch(r.output,/Invalid|No configuration changes|error:/i);bm=r.board;sm=r.session;}
     assert.equal((at(bm,'mg')!.net as {mgmt?:{description?:string}})?.mgmt?.description,undefined,`${mk} Mgmt0 no description clears net.mgmt`);
    }
    // FortiGate `edit 0` auto-numbers multiple OSPF networks and `no network` removes only the targeted entry (including post-mutation ConfigTab `d`)
    {
     const fgPost={...dev('fgp','firewall','FGP',0,0),modelKey:'fortigate-100f' as ApplianceModel,net:{ospf:{pid:1,networks:[{net:'10.2.0.0',wildcard:'0.0.0.255',area:0}]}}};
     const trPost=fromIosLines(fgPost,['router ospf 1',' network 10.1.0.0 0.0.0.255 area 0','router ospf 1',' network 10.2.0.0 0.0.0.255 area 0','router ospf 1',' no network 10.1.0.0 0.0.0.255 area 0']);
     assert.ok(trPost.lines.some(l=>/delete 1/.test(l)),'Post-mutation ConfigTab FortiGate emits delete 1');
     let bf=board([{...dev('fg2','firewall','FG2',0,0),modelKey:'fortigate-100f'}],[]),sf={...initialCli};
     for(const l of trPost.lines){if(!l.trim()||l.trim().startsWith('#'))continue;const r=runLiveCli(bf,'fg2',sf,l);bf=r.board;sf=r.session;}
     assert.deepEqual(at(bf,'fg2')!.net?.ospf?.networks.map(x=>x.net),['10.2.0.0'],'FortiGate cumulative log removes only 10.1.0.0');
    }
    // PTX10008 fxp0 Mgmt0, Cumulus NVUE eth0 survival across nv config apply, and FortiSwitch internal Mgmt0 IP
    {
     let bp=board([{...dev('ptx','router','PTX1',0,0),modelKey:'ptx10008'}],[]),sp={...initialCli};
     const pnPtx=cliPortName(bp,at(bp,'ptx')!,'Mgmt0');
     assert.equal(pnPtx,'fxp0');
     for(const l of fromIosLines(at(bp,'ptx')!,[`interface ${pnPtx}`,' description CORE-OOB',`interface ${pnPtx}`,' ip address 192.168.100.50 255.255.255.0']).lines){const r=runLiveCli(bp,'ptx',sp,l);bp=r.board;sp=r.session;}
     for(const l of fromIosLines(at(bp,'ptx')!,[`interface ${pnPtx}`,' no description',`interface ${pnPtx}`,' no ip address']).lines){const r=runLiveCli(bp,'ptx',sp,l);bp=r.board;sp=r.session;}
     assert.equal((at(bp,'ptx')!.net as {mgmt?:unknown})?.mgmt,undefined,'ptx10008 clears fxp0 Mgmt0 cleanly');
     let bfs=board([{...dev('fss','switch','FSW1',0,0),modelKey:'fs-148f-poe'}],[]),sfs={...initialCli};
     for(const l of fromIosLines(at(bfs,'fss')!,['interface mgmt',' ip address 192.168.100.60 255.255.255.0']).lines){const r=runLiveCli(bfs,'fss',sfs,l);bfs=r.board;sfs=r.session;}
     assert.equal(at(bfs,'fss')!.net?.ifaces?.Mgmt0?.ip,'192.168.100.60','FortiSwitch edit "internal" populates Mgmt0 IP');
     // PAN-OS `MGT` (`Mgmt0`) uses `deviceconfig system ip-address` + `netmask`, EOS/FortiGate/PAN-OS static route targeted removal
     let bpa=board([{...dev('pa2','firewall','PA2',0,0),modelKey:'pa-3220'}],[]),spa={...initialCli};
     for(const l of fromIosLines(at(bpa,'pa2')!,['interface MGT',' ip address 192.168.100.70 255.255.255.0','ip route 10.1.0.0 255.255.255.0 10.0.0.2','ip route 10.2.0.0 255.255.255.0 10.0.0.2']).lines){const r=runLiveCli(bpa,'pa2',spa,l);assert.doesNotMatch(r.output,/Validation Error|Invalid/i);bpa=r.board;spa=r.session;}
     assert.equal((at(bpa,'pa2')!.net as {mgmt?:{ip?:string}})?.mgmt?.ip,'192.168.100.70','PAN-OS MGT syncs to net.mgmt');
     assert.equal(at(bpa,'pa2')!.net?.routes?.length,2,'PAN-OS keeps both static routes');
     for(const l of fromIosLines(at(bpa,'pa2')!,['interface MGT',' no ip address','no ip route 10.1.0.0 255.255.255.0 10.0.0.2']).lines){const r=runLiveCli(bpa,'pa2',spa,l);assert.doesNotMatch(r.output,/Validation Error|Invalid/i);bpa=r.board;spa=r.session;}
     assert.equal((at(bpa,'pa2')!.net as {mgmt?:unknown})?.mgmt,undefined,'PAN-OS MGT clears net.mgmt');
     assert.deepEqual(at(bpa,'pa2')!.net?.routes?.map(r=>r.prefix),['10.2.0.0'],'PAN-OS removes only targeted static route');
    }
    const iseCimc=fromIosLines(at(bi,'is')!,['interface CIMC',' ip address 10.99.0.5 255.255.255.0']);
    assert.ok(iseCimc.untranslated.some(u=>/CIMC/.test(u)),'ISE CIMC reports BMC note instead of overwriting GigabitEthernet 0');
   }
  }
 });

 test('ConfigTab LoopbackForm, interface-mode OSPF (including on Loopback0), cumulative no switchport, and port-label strings translate, replay cleanly, and update state across all 15 vendor CLI families',()=>{
  const ERR=/(^|\n)\s*(% ?(?!Tip)(Invalid|Incomplete|Ambiguous|Unknown|Bad|Command rejected|Interface .* not found|Not simulated|Can't)|-(?:ba)?sh: .*: (?:command )?not found|syntax error|error: |Error: |ERROR: |unknown command|Unknown command|Validation Error|command parse error|Command fail|value parse error|entry not found|not a valid|Commit failed|input does not match|bad command name|failure:|Invalid syntax|warning: statement not found)/i;
  // Cumulative ConfigTab log: `ip address` on Loopback0 must NOT suppress `no switchport` on a subsequent physical switch port
  {
   const eosSw={...dev('e','switch','eos-1',0,0),modelKey:'arista-7050sx3-48yc8' as ApplianceModel};
   const tr=fromIosLines(eosSw,['interface Loopback0',' ip address 10.255.0.1 255.255.255.255','interface Ethernet1/1',' no switchport']);
   assert.ok(tr.lines.some(l=>l.trim()==='no switchport'),`Expected no switchport in cumulative log: ${tr.lines.join(' | ')}`);
  }
  const targetFams=['ios-rt','ios-sw','eos','nxos','junos-rt','junos-sw','junos-fw','iosxr','aoscx','panos','fos-fw','fos-sw','sonic','nvue','routeros'];
  const seen=new Set<string>();
  const picked:[Parameters<typeof dev>[1],ApplianceModel][]=[];
  for(const [kind,list] of Object.entries(applianceModels)){
   for(const m of list){
    const d={...dev('x',kind as never,'x1',0,0),modelKey:m.key as ApplianceModel};
    const fam=familyOf(d);
    if(targetFams.includes(fam)&&!seen.has(fam)){seen.add(fam);picked.push([kind as never,m.key as ApplianceModel]);}
   }
  }
  assert.equal(picked.length,15);
  for(const [kind,mk] of picked){
   let b=board([{...dev('x',kind,'x1',0,0),modelKey:mk as ApplianceModel}],[]);
   const d0=at(b,'x')!;
   const fam=familyOf(d0);
   const firstPort=ports(d0).find(p=>/^(Cu|Fo)\d+$/.test(p)&&!/^(HSCI|HA\d)/i.test(realPortName(d0,p)))!;
   const rn=realPortName(d0,firstPort);
   const cliPn=rn.split(/\s*·\s*/)[0];
   const l3PortOk=fam!=='fos-sw';
   const runSeq=(seq:string[])=>{
    const curD=at(b,'x')!;
    const tr=fromIosLines(curD,seq);
    assert.deepEqual(tr.untranslated,[],`${mk} untranslated for ${seq.join(' / ')}: ${tr.untranslated.join(', ')}`);
    assert.ok(tr.lines.length>0);
    let s={...initialCli};
    const rawLines=tr.lines.filter(l=>l.trim()&&!l.trim().startsWith('#'));
    const wrapIos=fam==='ios-rt'||fam==='ios-sw';
    const script=wrapIos?['enable','configure terminal',...rawLines,'end']:rawLines;
    for(const l of script){
     const r=runLiveCli(b,'x',s,l);b=r.board;s=r.session;
     assert.ok(!ERR.test(r.output),`${mk} (${fam}) failed on "${l}" (from ${seq.join(' / ')}):\n${r.output}`);
    }
    return tr;
   };
   runSeq(['interface Loopback0',' ip address 10.255.0.2 255.255.255.255']);
   assert.equal(at(b,'x')!.net?.loopbacks?.['0']?.ip,'10.255.0.2',`${mk} Loopback0 ip set`);
   if(l3PortOk){
    runSeq(['interface Loopback0',' ip ospf 1 area 0']);
    runSeq(['interface Loopback0',' no ip ospf 1 area 0']);
   }
   const descTr=runSeq(['interface Loopback0',' description CORE-RID']);
   if(descTr.lines.some(l=>!l.trim().startsWith('#'))){
    assert.equal(at(b,'x')!.net?.loopbacks?.['0']?.description,'CORE-RID',`${mk} Loopback0 description set`);
    runSeq(['interface Loopback0',' no description']);
    assert.equal(at(b,'x')!.net?.loopbacks?.['0']?.description,undefined,`${mk} Loopback0 description cleared`);
   }
   const shutTr=runSeq(['interface Loopback0',' shutdown']);
   if(shutTr.lines.some(l=>!l.trim().startsWith('#'))){
    assert.equal(Boolean(at(b,'x')!.net?.loopbacks?.['0']?.shutdown),true,`${mk} Loopback0 shutdown`);
    runSeq(['interface Loopback0',' no shutdown']);
    assert.equal(Boolean(at(b,'x')!.net?.loopbacks?.['0']?.shutdown),false,`${mk} Loopback0 no shutdown`);
   }
   const noIpTr=runSeq(['interface Loopback0',' no ip address']);
   if(noIpTr.lines.some(l=>!l.trim().startsWith('#'))){
    assert.ok(!at(b,'x')!.net?.loopbacks?.['0']?.ip,`${mk} Loopback0 ip cleared`);
   }
   const rmLoTr=runSeq(['no interface Loopback0']);
   if(rmLoTr.lines.some(l=>!l.trim().startsWith('#'))){
    assert.equal(at(b,'x')!.net?.loopbacks?.['0'],undefined,`${mk} Loopback0 removed`);
   }
   runSeq([`interface ${cliPn} · 10G SFP+`,' description UPLINK-LAB']);
   if(kind==='switch'){
    runSeq([`interface ${cliPn}`,' no switchport']);
    runSeq([`interface ${cliPn}`,' switchport']);
   }
   if(l3PortOk){
    runSeq([`interface ${cliPn}`,...(kind==='switch'?[' no switchport']:[]),' ip address 10.0.0.1 255.255.255.0']);
    runSeq([`interface ${cliPn}`,' ip ospf 1 area 0']);
    runSeq([`interface ${cliPn}`,' no ip ospf 1 area 0']);
   }
  }
 });

test('Memory Arcade cards, varied answer positions, and every CLI Rosetta winning answer replaying cleanly on its target vendor CLI',()=>{
 const exIds=new Set(EXERCISES.map(e=>e.id));
 assert.equal(MNEMONIC_CARDS.length,16);
 const cardAnswerSet=new Set(MNEMONIC_CARDS.map(c=>c.check.answer));
 assert.equal(cardAnswerSet.size,4,'MNEMONIC_CARDS answers span all 4 positions (0..3)');
 for(const c of MNEMONIC_CARDS){
  assert.ok(exIds.has(c.exerciseId),`Mnemonic card "${c.id}" references missing exercise "${c.exerciseId}"`);
  assert.ok(c.check.answer>=0&&c.check.answer<c.check.choices.length);
 }
 assert.ok(MATCH_PAIRS.length>=24);
 assert.equal(dealMatchBoard('mixed',42,6).length,12);
 for(const pz of SEQUENCE_PUZZLES){
  const scr=scrambleSequence(pz,99);
  assert.equal(scr.length,pz.steps.length);
  assert.notDeepEqual(scr,pz.steps);
 }
 const rosAnswerSet=new Set(ROSETTA_ROUNDS.map(r=>r.answer));
 assert.equal(rosAnswerSet.size,4,'ROSETTA_ROUNDS answers span all 4 positions (0..3)');

 // Replay every ROSETTA_ROUNDS winning command on its real target vendor model (committing candidate-config platforms)
 const targetModel:Record<string,[Parameters<typeof dev>[1],ApplianceModel,string[],string[]]>={
  'ros-junos-ospf':['firewall','srx1500',['configure','set interfaces ge-0/0/0 unit 0 family inet address 10.0.0.1/30'],['commit']],
  'ros-sonic-vlan':['switch','wedge400',[],[]],
  'ros-xr-route':['router','asr9902',['configure'],[]],
  'ros-eos-routed':['switch','arista-7050sx3-48yc8',['enable','configure'],[]],
  'ros-panos-shut':['firewall','pa-3220',['configure'],[]],
  'ros-routeros-id':['router','mikrotik-ccr2004-16g-2s',[],[]],
  'ros-fortios-route':['firewall','fortigate-100f',[],[]],
  'ros-f5-vip':['firewall','f5-r2800',[],[]],
 };
 for(const rr of ROSETTA_ROUNDS){
  const [kind,mk,pre,post]=targetModel[rr.id];
  let b=board([{...dev('t',kind,'t-1',0,0),modelKey:mk}],[]),s={...initialCli};
  const lines=[...pre,...rr.choices[rr.answer].split('\n').map(l=>l.trim()).filter(Boolean),...post];
  for(const l of lines){
   const res=runLiveCli(b,'t',s,l);b=res.board;s=res.session;
   assert.ok(!/(% Invalid|Unknown command|Syntax Error:|Error: No such command|Validation Error|command parse error|bad command name|failure:|error: configuration check-out failed)/i.test(res.output),`${rr.id} line "${l}" failed on ${mk}: ${res.output}`);
  }
  if(rr.id==='ros-junos-ospf')assert.ok(at(b,'t')!.net?.ospf,'srx1500 committed OSPF on ge-0/0/0.0');
 }
});
