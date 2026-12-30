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
   // Blocker 5: Modules 3 (LACP), 4 (STP root), 7 (OSPF FULL neighbors), 8 (Cisco NAT) MUST FAIL verify BEFORE being configured!
   if(idx===3||idx===4||idx===7||idx===8){
    const beforeVs=runBootcampVerifies(track.id,idx,b);
    assert.ok(beforeVs.some(v=>!v.ok),`${track.id} mod ${idx} verify should NOT already pass before configuring module ${idx}: ${JSON.stringify(beforeVs)}`);
   }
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
    // Blocker 3: On Cisco CCNA Mod 0, `show ip ssh` MUST report SSH Enabled (with RSA key generated!)
    if(track.id==='cisco-ccna'&&idx===0&&t.deviceName==='CORE-SW1'){
     const out=runLiveCli(b,t.deviceId,consoleStartCli(at(b,t.deviceId)!),'show ip ssh',rt).output;
     assert.match(out,/SSH Enabled - version 2\.0/i,`Cisco show ip ssh must say Enabled after Mod 0: ${out}`);
    }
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

 // Strict negative checks: Cisco without RSA key, bogus OSPF network 1.1.1.1 area 9, Cisco internet without NAT, Guest ACL permit-first MUST ALL FAIL
 const ciscoFull=bootcampJumpTo('cisco-ccna',9);
 const c1Target=bootcampModuleTasks('cisco-ccna',9,ciscoFull).find(t=>t.deviceName==='CORE-SW1')!.target;
 const noRsa=structuredClone(c1Target);delete noRsa.net!.rsaKeyBits;
 assert.ok(!checkBootcampDevice(noRsa,c1Target,0).every(c=>c.ok),'Cisco without RSA key must fail SSH check');
 const badOspf=structuredClone(c1Target);badOspf.net!.ospf!.networks=[{net:'1.1.1.1',wildcard:'0.0.0.0',area:9}];
 assert.ok(!checkBootcampDevice(badOspf,c1Target,7).every(c=>c.ok),'Bogus OSPF network 1.1.1.1 area 9 must fail');
 const permFirst=structuredClone(c1Target);permFirst.net!.acls!['GUEST-ONLY'].rules.reverse();
 assert.ok(!checkBootcampDevice(permFirst,c1Target,9).every(c=>c.ok),'GUEST-ONLY with permit ip any any first must fail');
 // Cisco Module 8 without NAT on R1/R2 must fail internet reachability (proves ISP has no private route on Cisco!)
 const noNat={...ciscoFull,devices:ciscoFull.devices.map(d=>d.name==='R1'||d.name==='R2'?{...d,net:{...d.net,nat:undefined}}:d)};
 const natVerify=runBootcampVerifies('cisco-ccna',8,noNat);
 assert.equal(natVerify[0].ok,false,'Cisco PC-1 -> 8.8.8.8 must fail without NAT/PAT');

 // Equivalent textbook OSPF & HSRP configs MUST pass checkBootcampDevice:
 // 1) Per-link /30 `network 10.60.250.0 0.0.0.3 area 0` (Cisco & Arista)
 const ciscoMod7=bootcampJumpTo('cisco-ccna',7);
 const c1Mod7Target=bootcampModuleTasks('cisco-ccna',7,ciscoMod7).find(t=>t.deviceName==='CORE-SW1')!.target;
 const perLink=structuredClone(c1Mod7Target);
 perLink.net!.ospf!.networks=[
  {net:'10.60.250.0',wildcard:'0.0.0.3',area:0},{net:'10.60.250.8',wildcard:'0.0.0.3',area:0},
  {net:'10.255.60.11',wildcard:'0.0.0.0',area:0},
  {net:'10.60.10.0',wildcard:'0.0.0.255',area:0},{net:'10.60.20.0',wildcard:'0.0.0.255',area:0},
  {net:'10.60.30.0',wildcard:'0.0.0.255',area:0},{net:'10.60.99.0',wildcard:'0.0.0.255',area:0},
 ];
 assert.ok(checkBootcampDevice(perLink,c1Mod7Target,7).every(c=>c.ok),'Per-link /30 OSPF networks must pass');
 // 2) Interface-mode `ip ospf 1 area 0` (no `network` lines at all!)
 const ifMode=structuredClone(c1Mod7Target);
 ifMode.net!.ospf!.networks=[];
 for(const c of Object.values(ifMode.net!.ifaces??{}))if(c.ip&&c.routed)(c as {ospfArea?:unknown}).ospfArea={pid:1,area:0};
 for(const s of Object.values(ifMode.net!.svis??{}))if(s.ip)(s as {ospfArea?:unknown}).ospfArea={pid:1,area:0};
 (ifMode.net!.loopbacks!['0'] as {ospfArea?:unknown}).ospfArea={pid:1,area:0};
 assert.ok(checkBootcampDevice(ifMode,c1Mod7Target,7).every(c=>c.ok),'Interface-mode ip ospf 1 area 0 must pass');
 // 3) HSRP group 1 (`standby 1 ip ...`) on every VLAN instead of group == VLAN id
 const ciscoMod6=bootcampJumpTo('cisco-ccna',6);
 const c1Mod6Target=bootcampModuleTasks('cisco-ccna',6,ciscoMod6).find(t=>t.deviceName==='CORE-SW1')!.target;
 const hsrpGrp1=structuredClone(c1Mod6Target);
 for(const s of Object.values(hsrpGrp1.net!.svis??{})){
  const first=Object.values(s.standby??{})[0];
  if(first)s.standby={'1':first};
 }
 assert.ok(checkBootcampDevice(hsrpGrp1,c1Mod6Target,6).every(c=>c.ok),'HSRP group 1 on every VLAN must pass');
});
