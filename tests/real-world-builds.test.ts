/* v78 unit tests:
   1. Full explained per-device command book across all 3 Places and all 17 How-To guides (multi-vendor: IOS, EOS, NX-OS, Junos, FortiOS, PAN-OS, FTD, Aruba) with zero CLI refusals.
   2. End-to-end hands-on rollout for Bank, Hospital AND Airport from empty building -> rules:
      - parseBoard(saveBoard(b)) reload round-trip at every stage (including handsOn mode persistence),
      - learner-added devices & cables survive Stage next,
      - running every device's command book from consoleStartCli (User EXEC / FTD CLISH) turns every live check green,
      - final ask() answers match Quick tour on every single question (proving ISP Cu3, optics & DC-FW all work end-to-end).
   3. Multi-vendor Clone & Tweak (IOS, Junos, FortiOS, PAN-OS + backup-core STP/DHCP checks).
   4. Stricter checkDeviceAgainstTarget (wrong hostname, shutdown port, missing NAT inside, unapplied / permit-any ACL all fail). */
import test from 'node:test';
import assert from 'node:assert/strict';
import {at,blank,make,parseBoard,serializeBoard} from '../src/board.ts';
import {deviceId,stageBoard,startPlace,STAGE_IDS} from '../src/places/build.ts';
import {place} from '../src/places/specs.ts';
import {ask} from '../src/places/ask.ts';
import {stageUnconfigured,placeStageTasks,checkDeviceAgainstTarget,applyPlaceTask} from '../src/places/handsOn.ts';
import {deviceCommandBook} from '../src/learn/deviceCommands.ts';
import {clonePeers,cloneConfigScript,suggestCloneSource,tweakChecklist,checkClonePaste} from '../src/ui/configClone.ts';
import {planScenario,SCENARIOS} from '../src/planner/index.ts';
import {consoleStartCli,runLiveCli} from '../src/manage.ts';
import {labEnableSecret} from '../src/cli/intents.ts';
import {createNetRuntime} from '../src/net/engine.ts';

const ERR_RE=/% ?(Invalid|Incomplete|Unknown|Ambiguous)|syntax error|Unknown command|Command fail|^Error:|not supported|Commit failed|Validation Error/i;

function execBook(board:ReturnType<typeof blank>,deviceId:string,script:string[],rt:ReturnType<typeof createNetRuntime>){
 let b=board;
 const d0=at(b,deviceId)!;
 let s=consoleStartCli(d0);
 const errs:string[]=[];
 for(const line of script){
  const tl=line.trim().toLowerCase();
  if(tl==='enable'&&s.mode!=='user')continue;
  if(tl==='system support diagnostic-cli'&&s.ftd==='diag')continue;
  const r=runLiveCli(b,deviceId,s,line,rt);
  b=r.board;s=r.session;
  if(ERR_RE.test(r.output))errs.push(`${d0.name}: "${line}" => ${r.output.trim().slice(0,120)}`);
  if((s as {confirm?:string}).confirm==='password'){
   const sec=labEnableSecret(at(b,deviceId)??d0);
   assert.ok(sec,`Missing labEnableSecret for ${d0.name}`);
   const r2=runLiveCli(b,deviceId,s,sec!,rt);
   b=r2.board;s=r2.session;
   if(ERR_RE.test(r2.output))errs.push(`${d0.name}: <secret> => ${r2.output.trim().slice(0,120)}`);
  }
 }
 return {board:b,errs};
}

test('v78: end-to-end hands-on rollout of Bank, Hospital AND Airport from empty -> rules matches Quick tour on every ask() and survives reload',()=>{
 for(const id of ['bank','hospital','airport'] as const){
  const spec=place(id)!;
  let b=startPlace(id);
  // Add a learner-owned extra workstation to verify Stage next preserves user additions
  const extra=make('workstation',0);extra.name='MY-LAPTOP';
  b={...b,devices:[...b.devices,extra]};

  for(const st of STAGE_IDS.slice(1)){
   b=stageUnconfigured(id,b,st);
   // 1. Reload / project-file round-trip with regenerated cable ids (matching a fresh browser load!) MUST succeed and preserve handsOn: true
   const saved=serializeBoard({...b,cables:b.cables.map((c,i)=>({...c,id:`reloaded-${st}-${i}`}))});
   const reloaded=parseBoard(saved);
   assert.equal(reloaded.place?.id,id);
   assert.equal(reloaded.place?.stage,st);
   assert.equal(reloaded.place?.handsOn,true,`handsOn lost on reload for ${id}/${st}`);
   b=reloaded;
   // 2. Learner-added device survived Stage next
   assert.ok(b.devices.some(d=>d.id===extra.id),`extra device dropped at ${id}/${st}`);
   // 2b. Edit a pre-staged endpoint in rooms-1 and verify subsequent Stage next never resets its IP or name
   if(id==='bank'&&st==='rooms-1'){
    const atm=b.devices.find(d=>d.name.startsWith('ATM-'));
    if(atm)b={...b,devices:b.devices.map(d=>d.id===atm.id?{...d,name:'ATM-CUSTOM',net:{...d.net,host:{...(d.net?.host??{}),ip:'10.20.20.77',mask:'255.255.255.0',gateway:'10.20.20.1'}}}:d)};
   }
   if(id==='bank'&&st==='rooms-2'){
    const atm=b.devices.find(d=>d.name==='ATM-CUSTOM');
    assert.ok(atm&&atm.net?.host?.ip==='10.20.20.77','Stage next reset learner-edited endpoint ATM-CUSTOM!');
   }

   // 3. Configure every stage task strictly by executing its explained command book from consoleStartCli
   const tasks=placeStageTasks(id,st,b);
   for(const t of tasks){
    const bk=deviceCommandBook(t.target);
    assert.ok(bk.sections.length>=1,`no sections for ${id}/${st}/${t.deviceName}`);
    for(const sec of bk.sections){
     for(const l of sec.lines){
      assert.ok(!/is not a command this/i.test(l.explain),`refusal text on ${l.cmd}`);
      assert.ok(!/\bDenys\b/.test(l.explain),`typo "Denys" on ${l.cmd}`);
     }
    }
    const rt=createNetRuntime();
    if(bk.guiManaged){
     // GUI-managed firewall (Cisco FTD via FDM/Configure tab): apply via FDM/Configure and verify CLISH book runs cleanly
     b=applyPlaceTask(id,st,b,t.deviceId);
     const vRes=execBook(b,t.deviceId,bk.script,rt);
     assert.deepEqual(vRes.errs,[],`${id}/${st}/${t.deviceName} CLISH verify errors:\n${vRes.errs.join('\n')}`);
    }else{
     const res=execBook(b,t.deviceId,bk.script,rt);
     assert.deepEqual(res.errs,[],`${id}/${st}/${t.deviceName} CLI errors:\n${res.errs.join('\n')}`);
     b=res.board;
    }
    const after=checkDeviceAgainstTarget(at(b,t.deviceId),t.target);
    assert.ok(after.every(c=>c.ok),`${id}/${st}/${t.deviceName} checks failed: ${JSON.stringify(after)}`);
   }
  }

  // 4. Every test question in the building MUST match Quick tour's finished answer (proves ISP Cu3, optics, tunnels & ACLs)
  const tour=stageBoard(id,'rules');
  const who=(bd:typeof b,x:string)=>{const did=deviceId(id,x)??x;return bd.devices.some(d=>d.id===did)?did:x;};
  for(const q of spec.tests){
   const aTour=ask(tour,who(tour,q.from),who(tour,q.to),q.port);
   const aHand=ask(b,who(b,q.from),who(b,q.to),q.port);
   assert.equal(aHand.yes,aTour.yes,`${id} ask "${q.question}": hands-on=${aHand.yes} (${aHand.say}) vs quick-tour=${aTour.yes} (${aTour.say})`);
  }
 }
});

test('v78: deviceCommandBook runs cleanly with zero CLI refusals across all 17 How-To scenarios and multi-vendor variants',()=>{
 const runs:[string,Record<string,string>|undefined][]=[
  ...SCENARIOS.map(s=>[s.id,undefined] as [string,undefined]),
  ['sdwan-branch',{vendor:'fortinet'}],
  ['sdwan-branch',{vendor:'paloalto'}],
  ['dual-isp-campus',{vendor:'juniper'}],
  ['dual-isp-campus',{vendor:'arista'}],
 ];
 const allErrs:string[]=[];
 for(const [sid,opts] of runs){
  const plan=planScenario(sid as never,opts as never);
  const rt=createNetRuntime();
  for(const d of plan.board.devices.filter(x=>x.kind==='router'||x.kind==='switch'||x.kind==='firewall')){
   const bk=deviceCommandBook(d);
   assert.ok(bk.sections.length>=1,`empty book for ${sid}/${d.name}`);
   const res=execBook(plan.board,d.id,bk.script,rt);
   for(const e of res.errs)allErrs.push(`${sid}${opts?`(${opts.vendor})`:''} ${e}`);
  }
 }
 assert.deepEqual(allErrs,[],`How-To command book CLI refusals (${allErrs.length}):\n${allErrs.slice(0,15).join('\n')}`);
});

test('v78: Clone & tweak catches conflicts on IOS, Junos, FortiOS, PAN-OS and backup-core STP/DHCP',()=>{
 // IOS backup core: hostname, IP, HSRP priority, STP priority & DHCP pool warnings
 const dep=stageBoard('bank','departments');
 const c1=dep.devices.find(d=>d.name==='CORE-1')!;
 const c2Target=dep.devices.find(d=>d.name==='CORE-2')!;
 const bBlank=stageUnconfigured('bank',stageBoard('bank','core'),'departments');
 const bWithC1=applyPlaceTask('bank','departments',bBlank,c1.id);
 const c2Live=at(bWithC1,c2Target.id)!;
 const peers=clonePeers(bWithC1,c2Live);
 assert.ok(peers.some(p=>p.id===c1.id));
 const rawC1=cloneConfigScript(at(bWithC1,c1.id)!);
 const warns=checkClonePaste(bWithC1,c2Live,at(bWithC1,c1.id)!,rawC1,c2Target);
 assert.ok(warns.some(w=>/Hostname is still "CORE-1"/i.test(w.message)));
 assert.ok(warns.some(w=>/already used by CORE-1/i.test(w.message)));
 assert.ok(warns.some(w=>/HSRP\/VRRP mismatch/i.test(w.message)));
 assert.ok(warns.some(w=>/Spanning Tree priority/i.test(w.message)));
 assert.ok(warns.some(w=>/ip dhcp pool/i.test(w.message)));

 // Junos unchanged copy MUST trigger hostname + IP warnings
 const sd=planScenario('sdwan-branch');
 const ispA=sd.board.devices.find(d=>d.name==='ISP-A')!;
 const ispB=sd.board.devices.find(d=>d.name==='ISP-B')!;
 const jWarns=checkClonePaste(sd.board,ispB,ispA,cloneConfigScript(ispA),ispB);
 assert.ok(jWarns.some(w=>/Hostname is still "ISP-A"/i.test(w.message)),`Junos hostname missed: ${JSON.stringify(jWarns)}`);
 assert.ok(jWarns.some(w=>/already used by ISP-A/i.test(w.message)),`Junos IP missed: ${JSON.stringify(jWarns)}`);

 // FortiOS unchanged copy MUST trigger hostname + IP warnings
 const fgPlan=planScenario('sdwan-branch',{vendor:'fortinet'});
 const fg1=fgPlan.board.devices.find(d=>d.name==='BR1-FW')!;
 const fg2=fgPlan.board.devices.find(d=>d.name==='BR2-FW')!;
 const fWarns=checkClonePaste(fgPlan.board,fg2,fg1,cloneConfigScript(fg1),fg2);
 assert.ok(fWarns.some(w=>/Hostname is still "BR1-FW"/i.test(w.message)),`FortiOS hostname missed: ${JSON.stringify(fWarns)}`);
 assert.ok(fWarns.some(w=>/already used by BR1-FW/i.test(w.message)),`FortiOS IP missed: ${JSON.stringify(fWarns)}`);

 // PAN-OS unchanged copy MUST trigger hostname + IP warnings
 const paPlan=planScenario('sdwan-branch',{vendor:'paloalto'});
 const pa1=paPlan.board.devices.find(d=>d.name==='BR1-FW')!;
 const pa2=paPlan.board.devices.find(d=>d.name==='BR2-FW')!;
 const pWarns=checkClonePaste(paPlan.board,pa2,pa1,cloneConfigScript(pa1),pa2);
 assert.ok(pWarns.some(w=>/Hostname is still "BR1-FW"/i.test(w.message)),`PAN-OS hostname missed: ${JSON.stringify(pWarns)}`);
 assert.ok(pWarns.some(w=>/already used by BR1-FW/i.test(w.message)),`PAN-OS IP missed: ${JSON.stringify(pWarns)}`);
 // GUI-managed firewall (DC-FW / FTD) must NOT be offered as a clone source for switches
 const dc=stageBoard('bank','datacenter');
 const dcSw=dc.devices.find(d=>d.name==='DC-SW')!;
 const dcFw=dc.devices.find(d=>d.name==='DC-FW')!;
 assert.ok(!clonePeers(dc,dcSw).some(p=>p.id===dcFw.id),'DC-FW should not be offered as a clone peer');
});

test('v78: checkDeviceAgainstTarget rejects wrong hostname, shut ports, missing NAT inside, unapplied/blanket ACLs, bad OSPF and CORE-2 backup mismatches',()=>{
 const rules=stageBoard('bank','rules');
 const e1=rules.devices.find(d=>d.name==='EDGE-1')!;
 const c1=rules.devices.find(d=>d.name==='CORE-1')!;
 const c2=rules.devices.find(d=>d.name==='CORE-2')!;

 // Wrong hostname -> fails
 assert.ok(!checkDeviceAgainstTarget({...e1,name:'WRONG'},e1).every(c=>c.ok));
 // Shutdown routed interface -> fails
 assert.ok(!checkDeviceAgainstTarget({...e1,disabled:[...e1.disabled,'Cu1']},e1).every(c=>c.ok));
 // Missing `ip nat inside` -> fails
 const noNatIn=structuredClone(e1);delete noNatIn.net!.ifaces!.Fo1.nat;
 assert.ok(!checkDeviceAgainstTarget(noNatIn,e1).every(c=>c.ok));
 // OSPF covering only 1.1.1.1 -> fails
 const badOspf=structuredClone(e1);badOspf.net!.ospf!.networks=[{net:'1.1.1.1',wildcard:'0.0.0.0',area:0}];
 assert.ok(!checkDeviceAgainstTarget(badOspf,e1).every(c=>c.ok));
 // Unapplied ACL (defined but not bound to SVI) -> fails
 const unbound=structuredClone(c1);for(const s of Object.values(unbound.net!.svis!))delete (s as {aclIn?:string}).aclIn;
 assert.ok(!checkDeviceAgainstTarget(unbound,c1).every(c=>c.ok));
 // `permit ip any any` or `deny ip any any` as first line -> fails
 for(const act of ['permit','deny'] as const){
  const blanket=structuredClone(c1);
  for(const [k,a] of Object.entries(blanket.net!.acls!))if(k!=='NAT')a.rules=[{action:act,proto:'ip',src:'any',dst:'any'},...a.rules];
  assert.ok(!checkDeviceAgainstTarget(blanket,c1).every(c=>c.ok),`blanket ${act} ip any any first should fail`);
 }
 // CORE-2 keeping CORE-1's primary HSRP priority, STP priority or DHCP pools -> fails
 const badHsrp=structuredClone(c2);for(const s of Object.values(badHsrp.net!.svis!))for(const h of Object.values(s.standby??{}))h.priority=110;
 assert.ok(!checkDeviceAgainstTarget(badHsrp,c2).every(c=>c.ok),'CORE-2 with HSRP priority 110 should fail');
 const badStp=structuredClone(c2);for(const k of Object.keys(badStp.net!.stpVlan??{}))badStp.net!.stpVlan![k]=24576;
 assert.ok(!checkDeviceAgainstTarget(badStp,c2).every(c=>c.ok),'CORE-2 with STP priority 24576 should fail');
 const badDhcp=structuredClone(c2);badDhcp.net!.dhcpPools=structuredClone(c1.net!.dhcpPools);
 assert.ok(!checkDeviceAgainstTarget(badDhcp,c2).every(c=>c.ok),'CORE-2 with copied DHCP pools should fail');
 // DC-FW working 2-rule TO-SERVERS list (both split CLI form AND ConfigTab combined "10.21.50.0 0.0.0.255" form) MUST pass
 const dcFw=stageBoard('bank','datacenter').devices.find(d=>d.name==='DC-FW')!;
 const twoRule=structuredClone(dcFw);
 twoRule.net!.acls!['TO-SERVERS'].rules=[{seq:10,action:'permit',proto:'tcp',src:'10.20.0.0',srcWild:'0.0.255.255',dst:'10.21.50.0',dstWild:'0.0.0.255',dport:443},{seq:20,action:'deny',proto:'ip',src:'any',dst:'any'}];
 assert.ok(checkDeviceAgainstTarget(twoRule,dcFw).every(c=>c.ok),'DC-FW working 2-rule TO-SERVERS ACL (split form) should pass');
 const cfgTabForm=structuredClone(dcFw);
 cfgTabForm.net!.acls!['TO-SERVERS'].rules=[{seq:10,action:'permit',proto:'tcp',src:'10.20.0.0 0.0.255.255',dst:'10.21.50.0 0.0.0.255',dport:443},{seq:20,action:'deny',proto:'ip',src:'any',dst:'any'}];
 assert.ok(checkDeviceAgainstTarget(cfgTabForm,dcFw).every(c=>c.ok),'DC-FW working 2-rule TO-SERVERS ACL (ConfigTab combined dst+wild form) should pass');
 // Wrong port (80), open destination (`any`), or destination with NO mask MUST fail
 const wrongPort=structuredClone(twoRule);wrongPort.net!.acls!['TO-SERVERS'].rules[0].dport=80;
 assert.ok(!checkDeviceAgainstTarget(wrongPort,dcFw).every(c=>c.ok),'DC-FW ACL allowing port 80 instead of 443 should fail');
 const openDst=structuredClone(twoRule);openDst.net!.acls!['TO-SERVERS'].rules[0].dst='any';delete openDst.net!.acls!['TO-SERVERS'].rules[0].dstWild;
 assert.ok(!checkDeviceAgainstTarget(openDst,dcFw).every(c=>c.ok),'DC-FW ACL allowing 443 to any destination should fail');
 const noMask=structuredClone(cfgTabForm);noMask.net!.acls!['TO-SERVERS'].rules[0].dst='10.21.50.0';
 assert.ok(!checkDeviceAgainstTarget(noMask,dcFw).every(c=>c.ok),'DC-FW ACL destination with no mask should fail');
});

test('v79: 4-Site Remote WAN Ring builds across Cisco/Arista/Juniper, fails over on link cut & router loss, and supports Load & tweak',()=>{
 for(const vendor of ['cisco','arista','juniper'] as const){
  const plan=planScenario('remote-ring',vendor==='cisco'?{}:{vendor});
  const b=plan.board;
  const rA=b.devices.find(d=>d.name==='SITEA-RTR')!;
  const rB=b.devices.find(d=>d.name==='SITEB-RTR')!;
  const rC=b.devices.find(d=>d.name==='SITEC-RTR')!;
  const pcB=b.devices.find(d=>d.name==='SITEB-PC')!;
  const pcC=b.devices.find(d=>d.name==='SITEC-PC')!;
  const pcD=b.devices.find(d=>d.name==='SITED-PC')!;
  const srvA=b.devices.find(d=>d.name==='SITEA-SRV')!;
  const srvC=b.devices.find(d=>d.name==='SITEC-SRV')!;
  assert.ok(rA&&rB&&rC&&pcB&&pcC&&pcD&&srvA&&srvC,`missing ring devices on ${vendor}`);
  // Normal ring reachability
  assert.equal(ask(b,pcB.id,srvA.id).yes,true,`${vendor}: SITEB-PC -> SITEA-SRV`);
  assert.equal(ask(b,pcC.id,srvA.id).yes,true,`${vendor}: SITEC-PC -> SITEA-SRV (ECMP)`);
  assert.equal(ask(b,pcD.id,srvC.id).yes,true,`${vendor}: SITED-PC -> SITEC-SRV`);
  // Cut SITEA <-> SITEB fiber -> OSPF reroutes B -> C -> D -> A automatically!
  const cutAB={...b,cables:b.cables.filter(c=>!((c.a.device===rA.id&&c.b.device===rB.id)||(c.a.device===rB.id&&c.b.device===rA.id)))};
  assert.equal(ask(cutAB,pcB.id,srvA.id).yes,true,`${vendor}: SITEB-PC -> SITEA-SRV after A<->B cut`);
  // Power off SITEC-RTR -> Sites B & D still reach Site A!
  const offC={...b,devices:b.devices.map(d=>d.id===rC.id?{...d,power:false}:d)};
  assert.equal(ask(offC,pcB.id,srvA.id).yes,true,`${vendor}: SITEB-PC -> SITEA-SRV with SITEC-RTR off`);
  assert.equal(ask(offC,pcD.id,srvA.id).yes,true,`${vendor}: SITED-PC -> SITEA-SRV with SITEC-RTR off`);
  // Canonical clone suggestions + full port list + extra SERVERS port + passive-interface warnings
  assert.equal(suggestCloneSource(b.devices,rB)?.id,rA.id,`${vendor}: SITEB-RTR should clone from SITEA-RTR`);
  const tw=tweakChecklist(rA,rB,rB);
  assert.ok(tw.some(t=>t.id==='extra-ports'),`${vendor}: missing extra-ports tweak for Site A SERVERS port`);
  assert.ok(tw.some(t=>t.id==='ospf-passive'),`${vendor}: missing ospf-passive tweak`);
  const ws=checkClonePaste(b,rB,rA,cloneConfigScript(rA),rB);
  assert.ok(ws.some(w=>/passive-interface/i.test(w.message)),`${vendor}: missing extra passive-interface warning: ${JSON.stringify(ws)}`);
  assert.ok(ws.some(w=>/Update SITEB-RTR interface IP/i.test(w.message)),`${vendor}: missing target interface IP warning`);
  if(vendor==='cisco'){
   assert.ok(tw.some(t=>t.id==='ospf-net'&&t.suggested?.includes('10.52.0.0')),`missing ospf-net tweak: ${JSON.stringify(tw)}`);
   assert.ok(ws.some(w=>/10\.52\.0\.0/.test(w.message)),`missing Site B OSPF warning: ${JSON.stringify(ws)}`);
  }
  if(vendor==='juniper'){
   assert.ok(!ws.some(w=>/OSPF network statement/i.test(w.message)),'Junos must not warn about OSPF network statements');
   const rt0=createNetRuntime();
   const sr=runLiveCli(b,rB.id,consoleStartCli(rB),'show route 10.51.10.0/24',rt0).output;
   assert.match(sr,/10\.51\.10\.0\/24[\s\S]*OSPF/,`Junos show route 10.51.10.0/24 returned empty/wrong: ${JSON.stringify(sr)}`);
  }
  // Every ring device command book executes cleanly from consoleStartCli
  const rt=createNetRuntime();
  for(const d of b.devices.filter(x=>x.kind==='router'||x.kind==='switch')){
   const bk=deviceCommandBook(d);
   const res=execBook(b,d.id,bk.script,rt);
   assert.deepEqual(res.errs,[],`${vendor} ${d.name} CLI errors: ${res.errs.join('\n')}`);
  }
 }
});

test('v79: SD-WAN dual-ISP branch fails over bidirectionally on ISP-A link cut AND full ISP-A outage + flags stale static routes on BR1 -> BR2 clone',()=>{
 for(const vendor of ['cisco','fortinet'] as const){
  const b=planScenario('sdwan-branch',vendor==='cisco'?{}:{vendor}).board;
  const br1=b.devices.find(d=>d.name==='BR1-FW')!;
  const br2=b.devices.find(d=>d.name==='BR2-FW')!;
  const ispA=b.devices.find(d=>d.name==='ISP-A')!;
  const pc1=b.devices.find(d=>d.name==='BR1-PC-1')!;
  const srv1=b.devices.find(d=>d.name==='HQ-SRV-1')!;
  assert.equal(suggestCloneSource(b.devices,br2)?.id,br1.id,`${vendor}: BR2-FW should suggest cloning from BR1-FW`);
  const tw=tweakChecklist(br1,br2,br2);
  assert.ok(tw.some(t=>t.id==='routes'),`${vendor}: SD-WAN tweakChecklist must list static route next-hops`);
  const ws=checkClonePaste(b,br2,br1,cloneConfigScript(br1),br2);
  assert.ok(ws.some(w=>/Static route/i.test(w.message)),`${vendor}: SD-WAN checkClonePaste must warn on stale BR1 static routes: ${JSON.stringify(ws)}`);
  if(vendor==='cisco'){
   // Even after fixing hostname, IPs & next-hops, keeping BR1's peer-branch route (10.42.0.0) or NAT ACL (10.41.0.0) MUST still warn!
   const own=cloneConfigScript(br2);
   assert.deepEqual(checkClonePaste(b,br2,br1,own,br2),[],'BR2-FW own config must have 0 warnings');
   const wrongNat=own.replace('permit 10.42.0.0 0.0.0.255','permit 10.41.0.0 0.0.0.255');
   assert.ok(checkClonePaste(b,br2,br1,wrongNat,br2).some(w=>/NAT access list/i.test(w.message)),'stale BR1 NAT ACL must warn');
   const wrongDest=own.replace(/ip route 10\.41\.0\.0/g,'ip route 10.42.0.0');
   assert.ok(checkClonePaste(b,br2,br1,wrongDest,br2).some(w=>/Static route/i.test(w.message)),'stale BR2-self static route destination must warn');
  }
  const cut={...b,cables:b.cables.filter(c=>!((c.a.device===br1.id&&c.b.device===ispA.id)||(c.a.device===ispA.id&&c.b.device===br1.id)))};
  assert.equal(ask(cut,pc1.id,srv1.id).yes,true,`${vendor}: SD-WAN link cut failed to reach HQ-SRV-1 over Tunnel2`);
  const off={...b,devices:b.devices.map(d=>d.id===ispA.id?{...d,power:false}:d)};
  assert.equal(ask(off,pc1.id,srv1.id).yes,true,`${vendor}: SD-WAN full ISP-A outage failed to reach HQ-SRV-1 over ISP-B`);
 }
});

test('v79: Invariants across ALL 18 scenarios & multi-vendor variants — own config gives 0 warnings, unmodified source ALWAYS warns, and Multi-site VPN catches stale PSK/NAT/routes',()=>{
 const runs:[string,Record<string,string>|undefined][]=[
  ...SCENARIOS.map(s=>[s.id,undefined] as [string,undefined]),
  ['remote-ring',{vendor:'arista'}],
  ['remote-ring',{vendor:'juniper'}],
  ['sdwan-branch',{vendor:'fortinet'}],
  ['dual-isp-campus',{vendor:'arista'}],
  ['dual-isp-campus',{vendor:'juniper'}],
  ['dual-isp-campus',{vendor:'aruba'}],
 ];
 let checked=0;
 const badOwn:string[]=[],badSrc:string[]=[];
 for(const [sid,opts] of runs){
  const plan=planScenario(sid as never,opts as never);
  const start=planScenario(sid as never,opts as never,{unconfigured:true});
  for(const td of plan.board.devices){
   const src=suggestCloneSource(plan.board.devices,td);
   if(!src)continue;
   checked++;
   // Build board where source is configured and target is still factory-blank
   const liveBoard={...start.board,devices:start.board.devices.map(d=>d.id===src.id?src:d)};
   const blankTarget=liveBoard.devices.find(d=>d.id===td.id)!;
   const ownWarns=checkClonePaste(liveBoard,blankTarget,src,cloneConfigScript(td),td);
   if(ownWarns.length)badOwn.push(`${sid}${opts?`(${opts.vendor})`:''} ${src.name}->${td.name}: ${ownWarns.map(w=>w.message).join(' | ')}`);
   const srcWarns=checkClonePaste(liveBoard,blankTarget,src,cloneConfigScript(src),td);
   if(!srcWarns.length)badSrc.push(`${sid}${opts?`(${opts.vendor})`:''} ${src.name}->${td.name} gave 0 warnings on unmodified source!`);
  }
 }
 assert.ok(checked>=40,`expected >=40 sibling pairs, checked ${checked}`);
 assert.deepEqual(badOwn,[],`Own config produced false warnings (${badOwn.length}):\n${badOwn.slice(0,10).join('\n')}`);
 assert.deepEqual(badSrc,[],`Unmodified source produced 0 warnings (${badSrc.length}):\n${badSrc.slice(0,10).join('\n')}`);

 // Multi-site VPN SITE1-RTR -> SITE2-RTR: stale PSK alone must still warn!
 const ms=planScenario('multisite-vpn').board;
 const s1=ms.devices.find(d=>d.name==='SITE1-RTR')!,s2=ms.devices.find(d=>d.name==='SITE2-RTR')!;
 const s2Own=cloneConfigScript(s2);
 assert.deepEqual(checkClonePaste(ms,s2,s1,s2Own,s2),[],'SITE2-RTR own config must be clean');
 const stalePsk=s2Own.replace('Str0ng!Lab-S2S-2','Str0ng!Lab-S2S-1');
 assert.ok(checkClonePaste(ms,s2,s1,stalePsk,s2).some(w=>/PSK/i.test(w.message)),'stale SITE1 PSK on SITE2 must warn');

 // Blocker 1: Ordinary manual Paste config (no Load-from source) never emits false CLI error warnings (comments, sub-mode lines, enable password)
 const bankCore=stageBoard('bank','core');
 const sw=bankCore.devices.find(d=>d.name==='CORE-1')!;
 assert.deepEqual(checkClonePaste(bankCore,sw,undefined,'! my notes\ndescription uplink\nno shutdown'),[],'ordinary paste must give 0 warnings');
 assert.deepEqual(checkClonePaste(bankCore,sw,undefined,'enable\nLab123\nconfigure terminal\nhostname CORE-1\nend'),[],'ordinary enable+password paste must give 0 warnings');
 // Comments and enable password inside a clone paste also never trigger false CLI errors
 const e1=bankCore.devices.find(d=>d.name==='EDGE-1')!,e2=bankCore.devices.find(d=>d.name==='EDGE-2')!;
 const e2WithComments=`! tweaked for EDGE-2\n${cloneConfigScript(e2)}`;
 assert.deepEqual(checkClonePaste(bankCore,e2,e1,e2WithComments,e2),[],'clone paste with ! comments must give 0 warnings');

 // Blocker 2: MPLS PE-2 VRF BGP peers, Capstone DC-LEAF-2 VXLAN flood VTEP, App Hosting EDGE-FW-2 HA priority, Dual-ISP A-SW4 port VLAN
 const mpls=planScenario('mpls-l3vpn').board;
 const pe1=mpls.devices.find(d=>d.name==='PE-1')!,pe2=mpls.devices.find(d=>d.name==='PE-2')!;
 const pe2Own=cloneConfigScript(pe2);
 assert.deepEqual(checkClonePaste(mpls,pe2,pe1,pe2Own,pe2),[],'PE-2 own config must be clean');
 const pe2BadVrf=pe2Own.replace('172.16.2.2','172.16.1.2');
 assert.ok(checkClonePaste(mpls,pe2,pe1,pe2BadVrf,pe2).length>0,'PE-2 with PE-1 VRF BGP peer must warn');

 const cap=planScenario('capstone').board;
 const lf1=cap.devices.find(d=>d.name==='DC-LEAF-1')!,lf2=cap.devices.find(d=>d.name==='DC-LEAF-2')!;
 const lf2Own=cloneConfigScript(lf2);
 assert.deepEqual(checkClonePaste(cap,lf2,lf1,lf2Own,lf2),[],'DC-LEAF-2 own config must be clean');
 const lf2BadVtep=lf2Own.replace('vxlan flood vtep 10.255.2.10','vxlan flood vtep 10.255.2.11');
 assert.ok(checkClonePaste(cap,lf2,lf1,lf2BadVtep,lf2).length>0,'DC-LEAF-2 with stale VXLAN flood vtep must warn');

 const di=planScenario('dual-isp-campus').board;
 const asw1=di.devices.find(d=>d.name==='A-SW1')!,asw4=di.devices.find(d=>d.name==='A-SW4')!;
 const asw4Own=cloneConfigScript(asw4);
 assert.deepEqual(checkClonePaste(di,asw4,asw1,asw4Own,asw4),[],'A-SW4 own config must be clean');
 const asw4BadPort=asw4Own.replace('switchport access vlan 40','switchport access vlan 10');
 assert.ok(checkClonePaste(di,asw4,asw1,asw4BadPort,asw4).length>0,'A-SW4 with one leftover VLAN 10 port must warn');

 // Blocker 3: Cloud-managed Meraki MX68 must NOT be offered in suggestCloneSource or clonePeers
 const mkPlan=planScenario('sdwan-branch',{vendor:'meraki'}).board;
 const mx1=mkPlan.devices.find(d=>d.name==='BR1-FW')!,mx2=mkPlan.devices.find(d=>d.name==='BR2-FW')!;
 assert.equal(suggestCloneSource(mkPlan.devices,mx2),undefined,'Meraki MX68 must not suggest Load & tweak');
 assert.deepEqual(clonePeers(mkPlan,mx2),[],'Meraki MX68 must have no clonePeers');
 assert.equal(deviceCommandBook(mx1).guiManaged,true,'Meraki MX68 command book must be guiManaged');
});
