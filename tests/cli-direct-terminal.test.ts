import {describe,it} from 'node:test';
import assert from 'node:assert/strict';
import {dev,board,wire} from '../src/exercises/kit.ts';
import {initialCli,runLiveCli,runHostSession} from '../src/manage.ts';
import {createNetRuntime} from '../src/net/engine.ts';
import type {ApplianceModel} from '../src/references.ts';
import {
 pageSize,
 paginate,
 pagerAction,
 supportsInlineQuestionHelp,
 editLineShortcut,
} from '../src/cli/terminalKeys.ts';

describe('v68 Direct-Click CLI Terminal, Real-Life --More-- Pager & Multi-Vendor Paging Controls',()=>{
 it('pagerAction implements Cisco IOS Space (page), Enter (1 line), q/Esc/Ctrl+C (quit), and ignores modifier keys & Cmd+C',()=>{
  const lines=Array.from({length:60},(_,i)=>`line-${i+1}`).join('\n');
  const pg0=paginate(lines,initialCli);
  assert.equal(pageSize(initialCli),23);
  assert.equal(pg0.shown.split('\n').length,23);
  assert.ok(pg0.pager);
  assert.equal(pg0.pager!.rest.length,37);

  // Pure modifier keys and macOS Cmd+C copy never abort --More--
  for(const mod of ['Shift','Control','Alt','Meta','CapsLock']){
   const rMod=pagerAction(pg0.pager!,mod,false,false,initialCli);
   assert.equal(rMod.kind,'ignore',`modifier ${mod} should not quit --More--`);
   assert.equal(rMod.pager,pg0.pager);
  }
  const rCopy=pagerAction(pg0.pager!,'c',false,true,initialCli);
  assert.equal(rCopy.kind,'ignore','Cmd+C copy should not quit --More--');
  const rAlt=pagerAction(pg0.pager!,'g',false,false,initialCli,true);
  assert.equal(rAlt.kind,'ignore','Alt+G shortcut should not quit --More--');
  const rCtrlCopy=pagerAction(pg0.pager!,'c',true,false,initialCli,false,true);
  assert.equal(rCtrlCopy.kind,'ignore','Ctrl+C with selected text copies instead of quitting --More--');

  // Space advances a full 23-line page
  const rSpace=pagerAction(pg0.pager!,' ',false,false,initialCli);
  assert.equal(rSpace.kind,'page');
  assert.equal(rSpace.add.slice(1).split('\n').length,23);
  assert.equal(rSpace.pager?.rest.length,14);

  // Enter advances exactly 1 line
  const rEnter=pagerAction(rSpace.pager!,'Enter',false,false,initialCli);
  assert.equal(rEnter.kind,'line');
  assert.equal(rEnter.add,'\nline-47');
  assert.equal(rEnter.pager?.rest.length,13);

  // q, Escape, and Ctrl+C quit --More-- immediately
  for(const [k,ctrl] of [['q',false],['Q',false],['Escape',false],['c',true]] as const){
   const rQuit=pagerAction(rEnter.pager!,k,ctrl,false,initialCli);
   assert.equal(rQuit.kind,'quit');
   assert.equal(rQuit.pager,null);
   assert.equal(rQuit.add,'');
  }

  // noMore bypasses pagination even when termLen is 24
  const unpaged=paginate(lines,initialCli,true);
  assert.equal(unpaged.pager,null);
  assert.equal(unpaged.shown,lines);
 });

 it('supportsInlineQuestionHelp activates on network OS CLIs (and SSH hops) while respecting password prompts, quotes, and bash/cmd',()=>{
  const cisco={...dev('r1','router','R1',0,0),modelKey:'c8300-2n2s-4t2x' as ApplianceModel};
  const junos={...dev('j1','switch','J1',0,0),modelKey:'ex4400-48p' as ApplianceModel};
  const sonic={...dev('s1','switch','S1',0,0),modelKey:'wedge400' as ApplianceModel};
  const pc=dev('pc1','workstation','PC1',0,0);

  assert.equal(supportsInlineQuestionHelp(cisco,initialCli,'show ip '),true);
  assert.equal(supportsInlineQuestionHelp(junos,initialCli,'show '),true);
  assert.equal(supportsInlineQuestionHelp(cisco,{...initialCli,confirm:'password'},''),false,'password prompt suppresses ?');
  assert.equal(supportsInlineQuestionHelp(cisco,{...initialCli,mode:'if'},'description "Why'),false,'unclosed quote allows literal ?');
  assert.equal(supportsInlineQuestionHelp(sonic,initialCli,'ls '),false,'SONiC Linux bash leaves ? literal');
  assert.equal(supportsInlineQuestionHelp(sonic,{...initialCli,vty:{mode:'exec'}} as never,'show ip '),true,'SONiC vtysh enables ? help');
  assert.equal(supportsInlineQuestionHelp(pc,initialCli,'dir '),false,'Windows cmd leaves ? literal');
  assert.equal(supportsInlineQuestionHelp(pc,{...initialCli,remote:[{deviceId:'r1',name:'R1',proto:'ssh',dev:cisco,session:initialCli}]},'show '),true,'SSH hop into router enables ? help');
 });

 it('editLineShortcut supports readline / Cisco IOS Ctrl+A, Ctrl+E, Ctrl+U, Ctrl+W, and Ctrl+L without hijacking Cmd/Alt',()=>{
  assert.deepEqual(editLineShortcut('show ip route',13,13,'a',true,false,false),{kind:'edit',cmd:'show ip route',cursor:0});
  assert.deepEqual(editLineShortcut('show ip route',0,0,'e',true,false,false),{kind:'edit',cmd:'show ip route',cursor:13});
  assert.deepEqual(editLineShortcut('show ip route',8,8,'u',true,false,false),{kind:'edit',cmd:'route',cursor:0});
  assert.deepEqual(editLineShortcut('show ip interface ',18,18,'w',true,false,false),{kind:'edit',cmd:'show ip ',cursor:8});
  assert.deepEqual(editLineShortcut('show ip route',4,4,'l',true,false,false),{kind:'clear'});
  assert.equal(editLineShortcut('show ip route',4,4,'a',false,true,false),null,'Cmd+A is left to the browser');
  assert.equal(editLineShortcut('show ip route',4,4,'k',true,false,false),null,'Ctrl+K stays bound to Universal Search');
 });

 it('multi-vendor paging commands (terminal length 0, set cli screen-length 0, no page, set cli pager off, console output standard, | no-more) control --More-- across platforms',()=>{
  const rt=createNetRuntime();
  // 1. Cisco IOS-XE: terminal length 0 & terminal length 12
  {
   const b=board([{...dev('r','router','R1',0,0),modelKey:'c8300-2n2s-4t2x'}],[]);
   let r=runLiveCli(b,'r',initialCli,'terminal length 0',rt);
   assert.equal(r.session.termLen,0);
   assert.equal(pageSize(r.session),0);
   r=runLiveCli(b,'r',r.session,'terminal length 12',rt);
   assert.equal(r.session.termLen,12);
   assert.equal(pageSize(r.session),11);
  }
  // 2. Cisco IOS XR: terminal length 0 & `terminal length ?` shows `<0..512>` without `<cr>`
  {
   const b=board([{...dev('xr','router','XR1',0,0),modelKey:'asr9902'}],[]);
   const qLen=runLiveCli(b,'xr',initialCli,'terminal length ?',rt);
   assert.equal(qLen.output,'  <0..512>');
   const r=runLiveCli(b,'xr',initialCli,'terminal length 0',rt);
   assert.equal(r.session.termLen,0);
   assert.equal(r.output,'');
  }
  // 3. Juniper Junos: set cli screen-length 0 & | no-more
  {
   const b=board([{...dev('j','router','MX1',0,0),modelKey:'mx204'}],[]);
   const rNoMore=runLiveCli(b,'j',initialCli,'show interfaces terse | no-more',rt) as {output:string;noMore?:boolean};
   assert.equal(rNoMore.noMore,true);
   assert.match(rNoMore.output,/Interface\s+Admin\s+Link/);
   const rLen=runLiveCli(b,'j',initialCli,'set cli screen-length 0',rt);
   assert.equal(rLen.session.termLen,0);
  }
  // 4. Arista EOS: show running-config | no-more
  {
   const b=board([{...dev('e','switch','EOS1',0,0),modelKey:'arista-7050sx3-48yc8'}],[]);
   const r=runLiveCli(b,'e',initialCli,'show running-config | no-more',rt) as {output:string;noMore?:boolean};
   assert.equal(r.noMore,true);
   assert.match(r.output,/hostname EOS1/);
  }
  // 5. HPE Aruba AOS-CX: no page & page
  {
   const b=board([{...dev('cx','switch','CX1',0,0),modelKey:'cx6300m-48p'}],[]);
   let r=runLiveCli(b,'cx',initialCli,'no page',rt);
   assert.equal(r.session.termLen,0);
   r=runLiveCli(b,'cx',r.session,'page',rt);
   assert.equal(r.session.termLen,24);
  }
  // 6. Palo Alto PAN-OS: set cli pager off & on
  {
   const b=board([{...dev('pa','firewall','PA1',0,0),modelKey:'pa-3220'}],[]);
   let r=runLiveCli(b,'pa',initialCli,'set cli pager off',rt);
   assert.equal(r.session.termLen,0);
   r=runLiveCli(b,'pa',r.session,'set cli pager on',rt);
   assert.equal(r.session.termLen,24);
  }
  // 7. Fortinet FortiOS: config system console -> set output standard / abort / unset output / invalid value
  {
   let b=board([{...dev('fg','firewall','FG1',0,0),modelKey:'fortigate-100f'}],[]),s={...initialCli};
   for(const l of ['config system console','set output standard','abort']){const r=runLiveCli(b,'fg',s,l,rt);b=r.board;s=r.session;}
   assert.equal(s.termLen??24,24,'FortiOS abort discards staged console output standard');
   assert.doesNotMatch(runLiveCli(b,'fg',s,'show system console',rt).output,/standard/,'FortiOS abort reverts system console tree');
   const badOut=runLiveCli(b,'fg',runLiveCli(b,'fg',s,'config system console',rt).session,'set output banana',rt);
   assert.match(badOut.output,/value parse error/,'FortiOS rejects invalid console output value');
   for(const l of ['config system console','set output standard','end']){const r=runLiveCli(b,'fg',s,l,rt);b=r.board;s=r.session;}
   assert.equal(s.termLen,0);
   for(const l of ['config system console','unset output','end']){const r=runLiveCli(b,'fg',s,l,rt);b=r.board;s=r.session;}
   assert.equal(s.termLen,24,'FortiOS unset output restores more paging');
  }
  // 8. SONiC vtysh: terminal length 0
  {
   let b=board([{...dev('sn','switch','SN1',0,0),modelKey:'wedge400'}],[]),s={...initialCli};
   for(const l of ['vtysh','terminal length 0']){const r=runLiveCli(b,'sn',s,l,rt);b=r.board;s=r.session;}
   assert.equal(s.termLen,0);
  }
  // 9. Host SSH into IOS router exposes remote pagerSession and honors terminal length 0
  {
   let b=board([
    {...dev('pc','workstation','PC1',0,0),net:{host:{mode:'static',ip:'10.0.0.10',mask:'255.255.255.0',gateway:'10.0.0.1'}}},
    {...dev('rt1','router','R1',120,0),modelKey:'c8300-2n2s-4t2x',net:{domain:'lab.local',rsaKeyBits:2048,vty:{transport:['ssh','telnet'],login:'local'},services:{ssh:{enabled:true,version:2}},users:[{name:'admin',privilege:15,secret:'Pa55!'}],ifaces:{Cu1:{ip:'10.0.0.1',mask:'255.255.255.0'}}}},
   ],[wire('w1','pc','Cu1','rt1','Cu1','cat6-ethernet')]);
   let hs={};
   let r=runHostSession(b,rt,'pc',hs,'ssh -l admin 10.0.0.1') as ReturnType<typeof runHostSession>&{pagerSession?:typeof initialCli};
   b=r.board;hs=r.session;
   r=runHostSession(b,rt,'pc',hs,'Pa55!') as ReturnType<typeof runHostSession>&{pagerSession?:typeof initialCli};
   b=r.board;hs=r.session;
   assert.ok(r.pagerSession,'SSH hop exposes remote CliSession for --More-- paging');
   assert.equal(pageSize(r.pagerSession!),23);
   r=runHostSession(b,rt,'pc',hs,'terminal length 0') as ReturnType<typeof runHostSession>&{pagerSession?:typeof initialCli};
   assert.equal(r.pagerSession?.termLen,0);
  }
 });
});
