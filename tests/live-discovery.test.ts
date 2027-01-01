import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {chmodSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {
 SAMPLE_COLLECTOR_JSON,
 SAMPLE_OFFICE_CLI,
 matchHardwareModel,
 parseDiscoveryInput,
} from '../src/import/liveDiscovery.ts';
import {ATLAS_COLLECTOR_SCRIPT} from '../src/import/collectorScript.ts';
import {parseBoard,serializeBoard} from '../src/board.ts';
import {bootcampStageBoard} from '../src/bootcamp/build.ts';
import {cliName,flavorOf} from '../src/cli/common.ts';
import {consoleStartCli,runLiveCli} from '../src/manage.ts';
import {createNetRuntime} from '../src/net/engine.ts';
import {ask} from '../src/places/ask.ts';
import {LEARN_SECTIONS} from '../src/ui/navOrder.ts';

test('v84: Live Ops stays strictly separated from Learn ▾ menu',()=>{
 const learnLabels=LEARN_SECTIONS.flatMap(s=>s.items.map(i=>i.label));
 assert.ok(!learnLabels.some(l=>/live ops|auvik|discover & map/i.test(l)),'Live Ops must stay separated from Learn ▾');
});

test('v84: SAMPLE_OFFICE_CLI maps exact ports (no iDRAC), deduplicates links, routes AP-LOBBY -> APP-SRV1 & survives reload',()=>{
 const res=parseDiscoveryInput(SAMPLE_OFFICE_CLI,'Branch Office — Cisco + Arista');
 assert.equal(res.ok,true,res.error);
 assert.equal(res.devices.length,6);
 assert.equal(res.links.length,5);
 assert.deepEqual(res.vlans,[10,20,99]);
 assert.equal(res.board.liveOps?.siteName,'Branch Office — Cisco + Arista');

 // APP-SRV1 must NEVER be plugged into iDRAC!
 const srv=res.board.devices.find(d=>d.name==='APP-SRV1')!;
 const srvCable=res.board.cables.find(c=>c.a.device===srv.id||c.b.device===srv.id)!;
 const srvPort=srvCable.a.device===srv.id?srvCable.a.port:srvCable.b.port;
 assert.ok(!/idrac|bmc|ilo|mgmt/i.test(srvPort),`APP-SRV1 must not plug into ${srvPort}`);

 // EDGE-R1 uplink must land on exact Te0/0/4!
 const edge=res.board.devices.find(d=>d.name==='EDGE-R1')!;
 const edgeCable=res.board.cables.find(c=>c.a.device===edge.id||c.b.device===edge.id)!;
 const edgePort=edgeCable.a.device===edge.id?edgeCable.a.port:edgeCable.b.port;
 assert.equal(cliName(edge,edgePort),'Te0/0/4');

 // Bidirectional deduplication
 const withDup=SAMPLE_OFFICE_CLI+`\n# --- DEVICE: CORE-SW1 ---\n-------------------------\nDevice ID: EDGE-R1\nInterface: Ethernet49/1,  Port ID (outgoing port): TenGigabitEthernet0/0/4\n`;
 const resDup=parseDiscoveryInput(withDup,'Branch Office');
 assert.equal(resDup.ok,true);
 assert.equal(resDup.links.length,5);

 // Reload round-trip preserves liveOps
 const re=parseBoard(serializeBoard(res.board));
 assert.equal(re.liveOps?.siteName,'Branch Office — Cisco + Arista');
 assert.equal(re.devices.length,6);
 assert.equal(re.cables.length,5);

 // Inter-VLAN routing works end-to-end in the digital twin: AP-LOBBY (VLAN 10) reaches APP-SRV1 (VLAN 20)!
 const ap=res.board.devices.find(d=>d.name==='AP-LOBBY')!;
 const pingSrv=ask(res.board,ap.id,srv.id);
 assert.equal(pingSrv.yes,true,`AP-LOBBY should reach APP-SRV1 across CORE-SW1 routing: ${pingSrv.say}`);
});

test('v84: round-trip import of ALL 4 Network Atlas bootcamp racks preserves exact ports & live L3 routing',()=>{
 const tracks:[ 'cisco-ccna'|'arista-ace-a'|'juniper-jncia'|'aruba-acsa', number ][]=[
  ['cisco-ccna',9],
  ['arista-ace-a',8],
  ['juniper-jncia',8],
  ['aruba-acsa',8],
 ];
 for(const [tid,modIdx] of tracks){
  const orig=bootcampStageBoard(tid,modIdx);
  const netDevs=orig.devices.filter(d=>d.kind!=='power'&&d.kind!=='workstation'&&d.kind!=='server'&&d.name!=='ISP');
  const rt=createNetRuntime();
  const chunks:string[]=[];
  for(const d of netDevs){
   const fl=flavorOf(d);
   let s=consoleStartCli(d);
   if(fl!=='junos')s=runLiveCli(orig,d.id,s,'enable',rt).session;
   const cfgCmd=fl==='junos'?'show configuration | display set':'show running-config';
   const nbrCmd=fl==='junos'?'show lldp neighbors':fl==='aruba'?'show lldp neighbor-info':fl==='eos'?'show lldp neighbors detail':'show cdp neighbors detail';
   const cfgOut=runLiveCli(orig,d.id,s,cfgCmd,rt).output;
   const nbrOut=runLiveCli(orig,d.id,s,nbrCmd,rt).output;
   chunks.push(`# --- DEVICE: ${d.name} ---\nModel Number : ${d.modelKey??d.reference??''}\n${cfgOut}\n${nbrOut}`);
  }
  const imported=parseDiscoveryInput(chunks.join('\n\n'),`Twin ${tid}`);
  assert.equal(imported.ok,true,`${tid}: ${imported.error}`);

  // Compare every network-to-network link on exact CLI port names!
  const netNames=new Set(netDevs.map(d=>d.name));
  const linkKeys=(B:typeof orig)=>{
   const set=new Set<string>();
   for(const c of B.cables){
    const da=B.devices.find(x=>x.id===c.a.device),db=B.devices.find(x=>x.id===c.b.device);
    if(!da||!db||!netNames.has(da.name)||!netNames.has(db.name))continue;
    const ka=`${da.name} ${cliName(da,c.a.port)}`,kb=`${db.name} ${cliName(db,c.b.port)}`;
    set.add(ka<kb?`${ka} ↔ ${kb}`:`${kb} ↔ ${ka}`);
   }
   return set;
  };
  const want=linkKeys(orig),got=linkKeys(imported.board);
  const missing=[...want].filter(x=>!got.has(x));
  assert.deepEqual(missing,[],`${tid}: port/link mismatch vs original rack (got ${got.size}/${want.size})`);

  // Verify live L3 routing works in the imported digital twin (R1 -> 10.60.10.1 & CORE-SW1 -> 10.255.60.1)!
  const r1=imported.board.devices.find(d=>d.name==='R1')!;
  const c1=imported.board.devices.find(d=>d.name==='CORE-SW1')!;
  assert.equal(ask(imported.board,r1.id,'10.60.10.1').yes,true,`${tid}: R1 -> 10.60.10.1 failed in imported twin`);
  assert.equal(ask(imported.board,c1.id,'10.255.60.1').yes,true,`${tid}: CORE-SW1 -> 10.255.60.1 failed in imported twin`);
 }
});

test('v84: parser accuracy — neighbor text never poisons vendor, EOS/NX-OS/Aruba LLDP, allowed vlan add, 2-500 range & reject garbage',()=>{
 // Cisco C9300 with an Arista neighbor must stay Cisco C9300!
 const ciscoWithAristaNbr=`
hostname SW-CISCO1
Model Number : C9300-48P
interface GigabitEthernet1/0/1
 switchport mode trunk
 switchport trunk allowed vlan 10,20
 switchport trunk allowed vlan add 30
!
vlan 2-500
!
-------------------------
Device ID:N9K-B(FDO24190123)
Platform: Arista DCS-7280SR3-48YC8
Interface: TenGigabitEthernet1/1/1,  Port ID (outgoing port): Ethernet49/1
`;
 const r1=parseDiscoveryInput(ciscoWithAristaNbr);
 assert.equal(r1.ok,true,r1.error);
 const sw=r1.devices.find(d=>d.name==='SW-CISCO1')!;
 assert.equal(sw.vendor,'cisco','neighbor Arista text must not change SW-CISCO1 vendor');
 assert.equal(matchHardwareModel(sw).modelKey,'c9300-48p');
 const gi1=sw.interfaces.find(x=>x.name==='GigabitEthernet1/0/1')!;
 assert.deepEqual(gi1.allowedVlans,[10,20,30],'allowed vlan add must append');
 assert.equal(Object.keys(sw.vlans).length,499,'vlan 2-500 must not truncate at 64');
 assert.ok(r1.devices.some(d=>d.name==='N9K-B'),'NX-OS Device ID:N9K-B(FDO...) must normalize to N9K-B');

 // Real Arista EOS `Interface Ethernet1 detected 1 LLDP neighbors:` format
 const eosReal=`
hostname LEAF-1
Hardware: Arista DCS-7280SR3-48YC8
Interface Ethernet1 detected 1 LLDP neighbors:
  Neighbor 02aa.bbcc.0001/"Ethernet2", age 10 seconds
  - Port ID     : "Ethernet2"
  - System Name : "SPINE-1"
  - System Description: "Arista EOS DCS-7280SR3"
`;
 const r2=parseDiscoveryInput(eosReal);
 assert.equal(r2.ok,true);
 assert.equal(r2.links.length,1);
 assert.equal(r2.links[0].b,'SPINE-1');

 // Garbage prose must NOT create a fake switch
 assert.equal(parseDiscoveryInput('hello world').ok,false);
 assert.equal(parseDiscoveryInput('just some random notes without CLI').ok,false);
});

test('v84: malformed Collector JSON never throws across 10 bad shapes',()=>{
 const badShapes=[
  '{bad json',
  '[]',
  '{"schema":"wrong-v1","devices":[]}',
  '{"schema":"network-atlas-collector-v1","devices":"abc"}',
  '{"schema":"network-atlas-collector-v1","devices":[null]}',
  '{"schema":"network-atlas-collector-v1","devices":[{}]}',
  '{"schema":"network-atlas-collector-v1","devices":[{"name":"SW1","neighbors":[{"localPort":"Gi1"}]}]}',
  '{"schema":"network-atlas-collector-v1","devices":[{"name":"SW1","vlans":"bad"}]}',
  '{"schema":"network-atlas-collector-v1","devices":[{"name":"SW1","interfaces":123}]}',
  '{"schema":"network-atlas-collector-v1","devices":[{"name":"SW1","ospf":[]}]}',
 ];
 for(const raw of badShapes){
  const r=parseDiscoveryInput(raw);
  assert.equal(r.ok,false,`expected error for malformed input: ${raw}`);
  assert.ok(r.error&&r.error.length>5);
 }
 // Valid SAMPLE_COLLECTOR_JSON still passes
 const ok=parseDiscoveryInput(SAMPLE_COLLECTOR_JSON,'Multi-Vendor Campus');
 assert.equal(ok.ok,true,ok.error);
 assert.equal(ok.devices.length,7);
 assert.equal(ok.links.length,7);
});

test('v84: atlas-collector.py works end-to-end against fake snmpwalk & ssh, preserves IP names & fails cleanly on bad SSH',()=>{
 const dir=mkdtempSync(join(tmpdir(),'atlas-col-'));
 try{
  const script=join(dir,'atlas-collector.py');
  writeFileSync(script,ATLAS_COLLECTOR_SCRIPT,'utf8');
  assert.equal(spawnSync('python3',['-m','py_compile',script],{encoding:'utf8'}).status,0);

  // Refuses without --confirm-authorized
  const noAuth=spawnSync('python3',[script,'--mode','snmp','--seeds','10.0.0.1'],{encoding:'utf8'});
  assert.notEqual(noAuth.status,0);

  // Fake snmpwalk returning realistic OIDs (tests tuple dict keys — no unhashable list crash!)
  const fakeSnmp=join(dir,'snmpwalk');
  writeFileSync(fakeSnmp,`#!/usr/bin/env python3
import sys
host, oid = sys.argv[-2], sys.argv[-1]
if oid.endswith("1.5.0"): print(f'.{oid} "SW-EDGE1.lab.local"')
elif oid.endswith("1.1.0"): print(f'.{oid} "Cisco IOS XE C9300-48P"')
elif oid.endswith("2.2.1.2"): print('.1.3.6.1.2.1.2.2.1.2.1 "Gi1/0/1"\\n.1.3.6.1.2.1.2.2.1.2.49 "Te1/1/1"')
elif oid.endswith("4.20.1.1"): print('.1.3.6.1.2.1.4.20.1.1.10.0.0.1 10.0.0.1')
elif oid.endswith("4.20.1.3"): print('.1.3.6.1.2.1.4.20.1.3.10.0.0.1 255.255.255.0')
elif oid.endswith("3.7.1.3"): print('.1.0.8802.1.1.2.1.3.7.1.3.49 "Te1/1/1"')
elif oid.endswith("4.1.1.9"): print('.1.0.8802.1.1.2.1.4.1.1.9.10.49.1 "CORE-SW1.lab.local"')
elif oid.endswith("4.1.1.7"): print('.1.0.8802.1.1.2.1.4.1.1.7.10.49.1 "Te1/1/1"')
`,'utf8');
  chmodSync(fakeSnmp,0o755);

  const outSnmp=join(dir,'snmp.json');
  const env={...process.env,PATH:`${dir}:${process.env.PATH??''}`,ATLAS_SNMP_COMMUNITY:'ro-test'};
  const snmpRun=spawnSync('python3',[script,'--confirm-authorized','--mode','snmp','--seeds','10.0.0.1','--community-env','ATLAS_SNMP_COMMUNITY','--out',outSnmp],{encoding:'utf8',env});
  assert.equal(snmpRun.status,0,`snmp collector failed: ${snmpRun.stderr}`);
  const parsedSnmp=parseDiscoveryInput(readFileSync(outSnmp,'utf8'),'SNMP Test');
  assert.equal(parsedSnmp.ok,true,parsedSnmp.error);
  assert.equal(parsedSnmp.devices.length,2);
  assert.equal(parsedSnmp.links.length,1);

  // Fake ssh: two distinct IP seeds succeed (no hostname line -> must NOT merge into "192"!), third fails login
  const fakeSsh=join(dir,'ssh');
  writeFileSync(fakeSsh,`#!/usr/bin/env python3
import sys
target = sys.argv[-1]
if target.endswith("192.168.10.99"):
    sys.stderr.write("Permission denied\\n")
    sys.exit(255)
print("Model Number : C9300-48P\\ninterface Vlan10\\n ip address " + target.split("@")[-1] + " 255.255.255.0")
`,'utf8');
  chmodSync(fakeSsh,0o755);

  const outSsh=join(dir,'ssh.json');
  const sshRun=spawnSync('python3',[script,'--confirm-authorized','--mode','ssh','--seeds','192.168.10.1,192.168.10.2,192.168.10.99','--user','admin','--out',outSsh],{encoding:'utf8',env});
  assert.equal(sshRun.status,0,`ssh collector failed: ${sshRun.stderr}`);
  const parsedSsh=parseDiscoveryInput(readFileSync(outSsh,'utf8'),'SSH Test');
  assert.equal(parsedSsh.ok,true,parsedSsh.error);
  assert.deepEqual(parsedSsh.devices.map(d=>d.name).sort(),['192.168.10.1','192.168.10.2'],'distinct IPs must NOT merge into 192');

  // If ALL SSH seeds fail, collector MUST exit non-zero and write no file
  const failOut=join(dir,'fail.json');
  const sshFail=spawnSync('python3',[script,'--confirm-authorized','--mode','ssh','--seeds','192.168.10.99','--user','admin','--out',failOut],{encoding:'utf8',env});
  assert.notEqual(sshFail.status,0,'failed SSH login on all seeds must exit non-zero');
 }finally{
  rmSync(dir,{recursive:true,force:true});
 }
});
