/* v80 unit tests: Multi-Brand Live Bootcamp Bench (Cisco CCNA, Arista ACE-A, Juniper JNCIA-Junos, HPE Aruba ACSA).
   Proves for ALL 4 brand tracks:
   1. Start blank -> step through EVERY module 0..N-1 strictly by running deviceCommandBook via runLiveCli (from consoleStartCli):
      - ZERO CLI refusals on any vendor (IOS-XE, EOS, Junos set/commit, AOS-CX),
      - parseBoard(serializeBoard(b)) reload round-trip succeeds at every module & preserves board.bootcamp,
      - every checkBootcampDevice check turns green,
      - every live runBootcampVerifies probe (L2 trunking, inter-VLAN routing, CORE-SW1 off HSRP/VRRP failover, internet breakout, R1 off WAN failover, Guest ACL block) passes!
   2. Jump-to-module (`bootcampJumpTo(track, 6)`) pre-configures modules 0..5 cleanly and leaves module 6 unconfigured.
   3. Load & tweak (`checkClonePaste`) gives 0 false warnings on target's own config and >= 1 warning on unmodified source across all 4 brands. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {at,parseBoard,serializeBoard} from '../src/board.ts';
import {BOOTCAMP_TRACKS} from '../src/bootcamp/tracks.ts';
import {startBootcamp} from '../src/bootcamp/build.ts';
import {bootcampAdvanceModule,bootcampJumpTo,bootcampModuleTasks,checkBootcampDevice,runBootcampVerifies} from '../src/bootcamp/engine.ts';
import {deviceCommandBook} from '../src/learn/deviceCommands.ts';
import {checkClonePaste,cloneConfigScript,suggestCloneSource} from '../src/ui/configClone.ts';
import {consoleStartCli,runLiveCli} from '../src/manage.ts';
import {createNetRuntime} from '../src/net/engine.ts';

const ERR_RE=/% ?(Invalid|Incomplete|Unknown|Ambiguous)|syntax error|Unknown command|Command fail|^Error:|not supported|Commit failed|Validation Error|Translating /i;

function execScript(board:ReturnType<typeof startBootcamp>,deviceId:string,script:string[],rt:ReturnType<typeof createNetRuntime>){
 let b=board;
 const d0=at(b,deviceId)!;
 let s=consoleStartCli(d0);
 const errs:string[]=[];
 for(const line of script){
  const tl=line.trim().toLowerCase();
  if(tl==='enable'&&s.mode!=='user')continue;
  const r=runLiveCli(b,deviceId,s,line,rt);
  b=r.board;s=r.session;
  if(ERR_RE.test(r.output))errs.push(`${d0.name}: "${line}" => ${r.output.trim().slice(0,120)}`);
 }
 return {board:b,errs};
}

for(const track of BOOTCAMP_TRACKS){
 test(`v80: ${track.title} (${track.id}) — full module 0..${track.modules.length-1} CLI rollout, reloads, failover & verify`,()=>{
  let b=startBootcamp(track.id);
  // Reload blank starting rack
  b=parseBoard(serializeBoard(b));
  assert.deepEqual(b.bootcamp,{trackId:track.id,moduleIdx:0});
  assert.equal(b.devices.filter(d=>d.kind!=='power').length,11,`${track.id}: expected 11 rack devices`);

  for(let idx=0;idx<track.modules.length;idx++){
   b=bootcampAdvanceModule(b,track.id,idx);
   const tasks=bootcampModuleTasks(track.id,idx,b);
   assert.ok(tasks.length>=2,`${track.id} mod ${idx}: expected >=2 tasks`);

   for(const t of tasks){
    const bk=deviceCommandBook(t.target);
    assert.ok(bk.sections.length>=1,`${track.id} mod ${idx} ${t.deviceName}: empty command book`);
    const rt=createNetRuntime();
    const res=execScript(b,t.deviceId,bk.script,rt);
    assert.deepEqual(res.errs,[],`${track.id} mod ${idx} ${t.deviceName} CLI errors:\n${res.errs.join('\n')}`);
    b=res.board;
    const after=checkBootcampDevice(at(b,t.deviceId),t.target,idx);
    assert.ok(after.every(c=>c.ok),`${track.id} mod ${idx} ${t.deviceName} checks failed: ${JSON.stringify(after)}`);
   }

   // Reload round-trip after every module preserves state & board.bootcamp
   b=parseBoard(serializeBoard(b));
   assert.deepEqual(b.bootcamp,{trackId:track.id,moduleIdx:idx});

   // Run live end-to-end verification tests for this module (pings, failover, ACL block)
   const vs=runBootcampVerifies(track.id,idx,b);
   for(const v of vs){
    assert.equal(v.ok,true,`${track.id} mod ${idx} verify "${v.label}" failed: ${v.detail}`);
   }
  }
 });
}

test('v80: Jump-to-module checkpointing & Load-and-tweak clone checks work across all 4 brand tracks',()=>{
 for(const track of BOOTCAMP_TRACKS){
  // Jump straight to Module 6 (HSRP / VRRP): Modules 0..5 are done, Module 6 is unconfigured & ready for hands-on CLI
  const jumped=parseBoard(serializeBoard(bootcampJumpTo(track.id,6)));
  assert.deepEqual(jumped.bootcamp,{trackId:track.id,moduleIdx:6});
  const mod5Tasks=bootcampModuleTasks(track.id,5,jumped);
  assert.ok(mod5Tasks.every(t=>t.done),`${track.id}: baseline module 5 should be complete after Jump-to 6`);
  const mod6Tasks=bootcampModuleTasks(track.id,6,jumped);
  assert.ok(mod6Tasks.some(t=>!t.done),`${track.id}: target module 6 should be unconfigured after Jump-to 6`);

  // Twin Load & tweak checks on the final module (CORE-SW1 -> CORE-SW2, R1 -> R2)
  const lastIdx=track.modules.length-1;
  const finTasks=bootcampModuleTasks(track.id,lastIdx,bootcampJumpTo(track.id,lastIdx));
  const full=parseBoard(serializeBoard(bootcampJumpTo(track.id,lastIdx)));
  for(const t of finTasks){
   if(t.mode!=='clone'||!t.cloneFromId)continue;
   const src=at(full,t.cloneFromId)!;
   const peer=suggestCloneSource(full.devices,t.target);
   assert.equal(peer?.id,src.id);
   assert.deepEqual(checkClonePaste(full,at(full,t.deviceId)!,src,cloneConfigScript(t.target),t.target),[],`${track.id}: ${t.deviceName} own config should give 0 warnings`);
   assert.ok(checkClonePaste(full,at(full,t.deviceId)!,src,cloneConfigScript(src),t.target).length>0,`${track.id}: unmodified ${src.name} -> ${t.deviceName} should warn`);
  }
 }
});
