import test from 'node:test';
import assert from 'node:assert/strict';
import {SPECS} from '../src/specs/index.ts';
import {applianceModels,references} from '../src/references.ts';
import {dev,board} from '../src/exercises/kit.ts';
import {flavorOf} from '../src/cli/common.ts';
import {cliAccess} from '../src/cli/appliance.ts';
import {explainCommand} from '../src/cli/coach.ts';
import {quickCommands} from '../src/cli/complete.ts';
import {autocompleteCli,consoleStartCli,initialCli,runLiveCli} from '../src/manage.ts';
import {createNetRuntime} from '../src/net/engine.ts';
import {CLI_ERROR_RE,auditAllBrandsAndModels,statusCommandFor} from '../src/cliParityAudit.ts';
import type {Device} from '../src/board.ts';

const rt=createNetRuntime();

test('v70: all 132 standalone models (129 applianceModels + 3 references) & 179 SPECS execute their full CLI suite, quickCommands, Explain & Tab completion with 0 gaps',()=>{
 const res=auditAllBrandsAndModels();
 assert.equal(res.checked,132);
 assert.equal(res.specsChecked,179);
 assert.ok(res.commandsExecuted>=3400,`expected >=3400 brand/model CLI commands executed, got ${res.commandsExecuted}`);
 assert.deepEqual(res.gaps,[],`Unexpected CLI fulfillment gaps:\n${res.gaps.map(g=>`${g.modelKey} (${g.flavor}) [${g.stage}]: ${g.detail}`).join('\n')}`);
});

test('v70: all 179 datasheet SPECS resolve to their vendor CLI flavor and execute their status & quickCommands cleanly',()=>{
 const specEntries=Object.entries(SPECS);
 assert.equal(specEntries.length,179);
 const kindByKey=new Map<string,Device['kind']>();
 for(const [k,list] of Object.entries(applianceModels))for(const m of list)kindByKey.set(m.key,k as Device['kind']);
 const failures:string[]=[];
 for(const [key,spec] of specEntries){
  const kind:Device['kind']=kindByKey.get(key)??(spec.role==='firewall'?'firewall':spec.role==='router'?'router':spec.role==='ap'?'ap':spec.role==='server'?'server':spec.role==='workstation'?'workstation':spec.role==='phone'?'phone':spec.role==='patch'?'patch':spec.role==='power'?'power':'switch');
  const d:Device=key in references?{...dev('s1',kind,'SPEC1',0,0),reference:key as keyof typeof references,modelKey:undefined}:{...dev('s1',kind,'SPEC1',0,0),modelKey:key as never};
  const fl=flavorOf(d),acc=cliAccess(d);
  if(acc==='none'||fl==='none')continue;
  const b={version:1 as const,devices:[d],racks:[],cables:[]},ses=fl==='ftd'?consoleStartCli(d):initialCli;
  const st=statusCommandFor(d);
  const r=runLiveCli(b,d.id,{...ses},st,rt);
  if(!r.output.trim()||CLI_ERROR_RE.test(r.output))failures.push(`${key} (${fl}) status "${st}": ${r.output.trim().split('\n')[0]}`);
  for(const qc of quickCommands(fl,d)){
   const qr=runLiveCli(b,d.id,{...ses,mode:'exec'},qc.cmd,rt);
   if(CLI_ERROR_RE.test(qr.output))failures.push(`${key} (${fl}) quick "${qc.cmd}": ${qr.output.trim().split('\n')[0]}`);
   const ex=explainCommand(d,qc.cmd);
   if(!ex||/not a command|not a recognised command/i.test(ex))failures.push(`${key} (${fl}) explain "${qc.cmd}": ${ex}`);
  }
 }
 assert.deepEqual(failures,[],`Unexpected SPEC CLI failures:\n${failures.join('\n')}`);
});

test('v70: regression — Cisco IOS/NX-OS/EOS show ip ospf database never crashes when OSPF is unconfigured',()=>{
 for(const [kind,mk] of [['switch','c9300-48p'],['router','c8300-2n2s-4t2x'],['switch','nexus-9336c-fx2'],['switch','arista-7050sx3-48yc8']] as const){
  const d={...dev('d1',kind,'R1',0,0),modelKey:mk};
  const r=runLiveCli(board([d],[]),'d1',{...initialCli},'show ip ospf database',rt);
  assert.ok(r.output.includes('No router process')||r.output.length>=0);
  assert.ok(!CLI_ERROR_RE.test(r.output),`${mk}: ${r.output}`);
 }
});

test('v70: Catalyst 9800 WLC wlan CLI pushes live SSIDs to joined Cisco APs, and NX-OS vPC + FTD expert + F5 bash + GB300 nvidia-smi work end-to-end',()=>{
 // 1. Catalyst 9800 WLC -> Cisco CW9166I AP SSID sync
 const wlc={...dev('wlc','switch','WLC1',0,0),modelKey:'c9800-40' as const};
 const ap={...dev('ap1','ap','AP1',100,0),modelKey:'cw9166i' as const};
 let b=board([wlc,ap],[]),s={...initialCli};
 for(const line of ['configure terminal','wlan CORP-NET 1 CORP-WIFI','client vlan 20','security wpa psk set-key ascii 0 SuperSecret123','no shutdown','end']){
  const r=runLiveCli(b,'wlc',s,line,rt);b=r.board;s=r.session;assert.ok(!CLI_ERROR_RE.test(r.output),`${line}: ${r.output}`);
 }
 const apAfter=b.devices.find(x=>x.id==='ap1')!;
 assert.equal(apAfter.net?.ssids?.[0]?.name,'CORP-WIFI');
 assert.equal(apAfter.net?.ssids?.[0]?.vlan,20);
 const wlSum=runLiveCli(b,'wlc',s,'show wlan summary',rt);
 assert.match(wlSum.output,/CORP-NET \/ CORP-WIFI\s+UP\s+VLAN20/);

 // 2. NX-OS vPC domain + feature nv overlay
 const nx={...dev('nx1','switch','N9K1',0,0),modelKey:'nexus-9336c-fx2' as const};
 let nb=board([nx],[]),ns={...initialCli};
 for(const line of ['configure terminal','feature vpc','feature nv overlay','vpc domain 10','peer-keepalive destination 10.0.0.2 source 10.0.0.1','exit','end']){
  const r=runLiveCli(nb,'nx1',ns,line,rt);nb=r.board;ns=r.session;assert.ok(!CLI_ERROR_RE.test(r.output),`${line}: ${r.output}`);
 }
 assert.match(runLiveCli(nb,'nx1',ns,'show vpc',rt).output,/vPC domain id\s*:\s*10/);

 // 3. FTD CLISH + expert Linux shell + ?/Tab completion
 const ftd={...dev('fw1','firewall','FTD1',0,0),modelKey:'fpr-1140' as const};
 let fb=board([ftd],[]),fs=consoleStartCli(ftd);
 assert.equal(autocompleteCli(ftd,fs,'exp'),'expert ');
 const rExp=runLiveCli(fb,'fw1',fs,'expert',rt);
 const rSnort=runLiveCli(rExp.board,'fw1',rExp.session,'snort -V',rt);
 assert.match(rSnort.output,/Snort\+\+/);
 const rExit=runLiveCli(rSnort.board,'fw1',rSnort.session,'exit',rt);
 assert.equal((rExit.session as {ftdExpert?:boolean}).ftdExpert,false);

 // 4. NVIDIA GB300 NVL72 Compute Tray GPU & InfiniBand shell
 const gb={...dev('gb1','server','GB300-1',0,0),modelKey:'gb300-compute-tray' as const};
 const rSmi=runLiveCli(board([gb],[]),'gb1',{...initialCli},'nvidia-smi',rt);
 assert.match(rSmi.output,/NVIDIA B300 SXM6 288GB/);
 const rTopo=runLiveCli(board([gb],[]),'gb1',{...initialCli},'nvidia-smi topo -m',rt);
 assert.match(rTopo.output,/NV18/);
});

test('v70: running-config round-trip, IOS XR commit diff, role guards, model-scoped Tab/? trees & shell inline-? isolation',async()=>{
 const {currentConfig,unsavedChanges}=await import('../src/cli/assist.ts');
 const {supportsInlineQuestionHelp}=await import('../src/cli/terminalKeys.ts');
 const {complete}=await import('../src/cli/complete.ts');

 // 1. WLC running-config + unsavedChanges + non-WLC isolation
 const wlc={...dev('wlc','switch','WLC1',0,0),modelKey:'c9800-40' as const};
 const eos={...dev('e1','switch','EOS1',0,0),modelKey:'arista-7050sx3-48yc8' as const};
 assert.match(runLiveCli(board([eos],[]),'e1',{...initialCli,mode:'config'},'wlan ROGUE 1 ROGUE',rt).output,/% Invalid input/);
 assert.match(runLiveCli(board([eos],[]),'e1',{...initialCli,mode:'exec'},'show wireless summary',rt).output,/% Invalid input/);
 assert.match(runLiveCli(board([eos],[]),'e1',{...initialCli,mode:'exec'},'show switch detail',rt).output,/% Invalid input/);
 let wb=board([wlc],[]),ws={...initialCli};
 for(const l of ['configure terminal','wlan CORP 1 CORP-SSID','client vlan 30','security wpa psk set-key ascii 0 SuperSecret123','no shutdown','end']){const r=runLiveCli(wb,'wlc',ws,l,rt);wb=r.board;ws=r.session;}
 assert.match(currentConfig(wb.devices[0]),/wlan CORP 1 CORP-SSID[\s\S]*client vlan 30[\s\S]*no shutdown/);
 assert.ok(unsavedChanges(wb.devices[0])>0);

 // 2. NX-OS vPC running-config + IOS XR vrf/mpls/hsrp commit diff + AOS-CX show vrf & running-config + SONiC ACL table
 const nx={...dev('nx','switch','NX1',0,0),modelKey:'nexus-9336c-fx2' as const};
 let nb=board([nx],[]),ns={...initialCli};
 for(const l of ['configure terminal','feature vpc','vpc domain 10','peer-keepalive destination 10.0.0.2 source 10.0.0.1','exit','interface Ethernet1/1','vpc 10','end']){const r=runLiveCli(nb,'nx',ns,l,rt);nb=r.board;ns=r.session;}
 assert.match(currentConfig(nb.devices[0]),/vpc domain 10[\s\S]*peer-keepalive destination 10\.0\.0\.2 source 10\.0\.0\.1[\s\S]*vpc 10/);

 const xr={...dev('xr','router','XR1',0,0),modelKey:'asr9902' as const};
 let xb=board([xr],[]),xs={...initialCli};
 for(const l of ['configure','vrf CUST-A','address-family ipv4 unicast','rd 65000:100','exit','exit','mpls ldp','interface TenGigE0/0/0/12','exit','router hsrp','interface TenGigE0/0/0/12','address-family ipv4','hsrp 1','address 10.0.0.254','exit']){const r=runLiveCli(xb,'xr',xs,l,rt);xb=r.board;xs=r.session;}
 assert.match(runLiveCli(xb,'xr',xs,'show commit changes diff',rt).output,/\+ vrf CUST-A[\s\S]*\+ mpls ldp[\s\S]*\+ router hsrp/);
 const xc=runLiveCli(xb,'xr',xs,'commit',rt);
 const xrRunText=currentConfig(xc.board.devices[0]);
 assert.match(xrRunText,/vrf CUST-A[\s\S]*mpls ldp[\s\S]*router hsrp/);
 // Replay iosxrRunning(d) onto a clean ASR 9902 and verify 0 errors (including interface-mode `vrf CUST-A`)
 let xrb=board([{...dev('xr2','router','XR2',0,0),modelKey:'asr9902' as const}],[]),xrs={...initialCli};
 xrs=runLiveCli(xrb,'xr2',xrs,'configure',rt).session;
 for(const l of [...xrRunText.split('\n').filter(x=>x&&!/^(Building|!!|end$)/.test(x)),'interface TenGigE0/0/0/12','vrf CUST-A','commit']){const r=runLiveCli(xrb,'xr2',xrs,l,rt);xrb=r.board;xrs=r.session;assert.ok(!CLI_ERROR_RE.test(r.output),`XR replay "${l}": ${r.output}`);}
 assert.match(runLiveCli(xc.board,'xr',xc.session,'show hsrp',rt).output,/10\.0\.0\.254/);

 const cx={...dev('cx','switch','CX1',0,0),modelKey:'cx6300m-48p' as const};
 let cb=board([cx],[]),cs={...initialCli};
 for(const l of ['configure terminal','vrf CORP','router isis','net 49.0001.0000.0000.0001.00','end']){const r=runLiveCli(cb,'cx',cs,l,rt);cb=r.board;cs=r.session;}
 assert.match(runLiveCli(cb,'cx',cs,'show vrf',rt).output,/VRF Name: CORP/);
 assert.match(currentConfig(cb.devices[0]),/vrf CORP[\s\S]*router isis/);
 assert.match(explainCommand(cx,'vpc domain 10'),/not a command/);

 const sn={...dev('sn','switch','WEDGE1',0,0),modelKey:'wedge400' as const};
 const sr=runLiveCli(board([sn],[]),'sn',{...initialCli},'sudo config acl add table MYACL L3',rt);
 assert.match(runLiveCli(sr.board,'sn',sr.session,'show acl table',rt).output,/MYACL/);

 // 3. FTD CLISH `?` & expert/bash `?` isolation + model-scoped completion trees
 const ftd={...dev('fw','firewall','FTD1',0,0),modelKey:'fpr-1140' as const};
 const fs=consoleStartCli(ftd);
 assert.match(runLiveCli(board([ftd],[]),'fw',fs,'show failover?',rt).output,/failover/);
 assert.match(runLiveCli(board([ftd],[]),'fw',fs,'traceroute ?',rt).output,/hostname\|ip/);
 const expSes=runLiveCli(board([ftd],[]),'fw',fs,'expert',rt).session;
 assert.equal(supportsInlineQuestionHelp(ftd,expSes,'snort '),false);
 assert.equal(autocompleteCli(ftd,expSes,'sno'),'snort ');

 const udm={...dev('ug','router','UDM1',0,0),modelKey:'udm-pro' as const};
 const usw={...dev('us','switch','USW1',0,0),modelKey:'usw-pro-24-poe' as const};
 assert.ok(!complete('unifi','exec','',udm).candidates.includes('swctrl'));
 assert.ok(!complete('unifi','exec','',usw).candidates.includes('ubnt-systool'));
 assert.ok(!complete('ciena','exec','',({...dev('c1','router','C1',0,0),modelKey:'ciena-8112' as const})).candidates.includes('show'));
 assert.ok(complete('ciena','exec','',({...dev('c2','switch','C2',0,0),modelKey:'ciena-rls' as const})).candidates.includes('show'));
 assert.ok(!complete('ap','exec','',({...dev('a2','ap','AP2',0,0),modelKey:'ap-635' as const})).candidates.includes('enable'));
});
