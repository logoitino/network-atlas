import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {writeFileSync,unlinkSync} from 'node:fs';
import {
 SAMPLE_COLLECTOR_JSON,
 SAMPLE_OFFICE_CLI,
 matchHardwareModel,
 parseDiscoveryInput,
} from '../src/import/liveDiscovery.ts';
import {ATLAS_COLLECTOR_SCRIPT} from '../src/import/collectorScript.ts';
import {parseBoard,serializeBoard} from '../src/board.ts';
import {ask} from '../src/places/ask.ts';
import {LEARN_SECTIONS} from '../src/ui/navOrder.ts';

test('v84: Live Ops stays strictly separated from Learn ▾ menu',()=>{
 const learnLabels=LEARN_SECTIONS.flatMap(s=>s.items.map(i=>i.label));
 assert.ok(!learnLabels.some(l=>/live ops|auvik|discover & map/i.test(l)),'Live Ops must stay separated from Learn ▾');
});

test('v84: SAMPLE_OFFICE_CLI parses Cisco + Arista CDP/LLDP, deduplicates links, maps hardware, simulates reachability & survives reload',()=>{
 const res=parseDiscoveryInput(SAMPLE_OFFICE_CLI,'Branch Office — Cisco + Arista');
 assert.equal(res.ok,true,res.error);
 assert.equal(res.devices.length,6,'expected EDGE-R1, CORE-SW1, ACC-SW1, ACC-SW2, AP-LOBBY, APP-SRV1');
 assert.equal(res.links.length,5,'expected 5 deduplicated links');
 assert.deepEqual(res.vlans,[10,20,99]);
 assert.equal(res.board.liveOps?.siteName,'Branch Office — Cisco + Arista');
 assert.equal(res.board.liveOps?.readOnly,true);

 // Inferred neighbor-only devices marked clearly
 const acc2=res.devices.find(d=>d.name==='ACC-SW2');
 assert.equal(acc2?.inferred,true);
 assert.equal(matchHardwareModel(acc2!).modelKey,'c9300-48p');

 // Bidirectional link deduplication: pasting reverse CDP from CORE-SW1 -> EDGE-R1 must NOT create a duplicate cable!
 const withDup=SAMPLE_OFFICE_CLI+`\n# --- DEVICE: CORE-SW1 ---\n-------------------------\nDevice ID: EDGE-R1\nInterface: Ethernet49/1,  Port ID (outgoing port): GigabitEthernet0/0/0\n`;
 const resDup=parseDiscoveryInput(withDup,'Branch Office');
 assert.equal(resDup.ok,true);
 assert.equal(resDup.links.length,5,'reverse CDP/LLDP entry must deduplicate to the same 5 links');

 // Board round-trips cleanly through serializeBoard + parseBoard preserving liveOps metadata
 const re=parseBoard(serializeBoard(res.board));
 assert.equal(re.liveOps?.siteName,'Branch Office — Cisco + Arista');
 assert.equal(re.devices.length,6);
 assert.equal(re.cables.length,5);

 // Digital twin is immediately simulatable: AP-LOBBY (10.50.10.20) can reach CORE-SW1 gateway (10.50.10.1)!
 const ap=res.board.devices.find(d=>d.name==='AP-LOBBY')!;
 const pingGw=ask(res.board,ap.id,'10.50.10.1');
 assert.equal(pingGw.yes,true,`AP-LOBBY should reach CORE-SW1 VLAN 10 gateway in discovered twin: ${pingGw.say}`);
});

test('v84: SAMPLE_COLLECTOR_JSON parses Juniper + Aruba + Cisco + Arista campus cleanly with valid board',()=>{
 const res=parseDiscoveryInput(SAMPLE_COLLECTOR_JSON,'Multi-Vendor Campus');
 assert.equal(res.ok,true,res.error);
 assert.equal(res.devices.length,7,'5 collected + 2 neighbor-only devices (DB-SRV1, AP-FLOOR2)');
 assert.equal(res.links.length,7);
 assert.equal(res.board.liveOps?.source,'snmpv2c-sample');
 const fw=res.board.devices.find(d=>d.name==='HQ-FW1');
 assert.equal(fw?.modelKey,'srx1500');
 const arubaCore=res.board.devices.find(d=>d.name==='CORE-SW1');
 assert.equal(arubaCore?.reference,'cx-8325-jl625a');
});

test('v84: Juniper Junos set + tabular LLDP and invalid JSON errors behave cleanly',()=>{
 const junosCli=`
set system host-name DIST-J1
Model: EX4400-48P
set vlans CORP vlan-id 10
set interfaces irb unit 10 family inet address 10.90.10.1/24
set routing-options static route 0.0.0.0/0 next-hop 10.90.250.1
xe-0/2/0    -   aa:bb:cc:dd:ee:01   ge-0/0/1   EDGE-J1
`;
 const jRes=parseDiscoveryInput(junosCli,'Juniper Lab');
 assert.equal(jRes.ok,true,jRes.error);
 assert.equal(jRes.devices.length,2);
 assert.equal(jRes.links.length,1);
 assert.equal(jRes.board.devices.find(d=>d.name==='DIST-J1')?.modelKey,'ex4400-48p');

 assert.equal(parseDiscoveryInput('{bad json').ok,false);
 assert.equal(parseDiscoveryInput('{"schema":"other-v1","devices":[]}').ok,false);
 assert.equal(parseDiscoveryInput('   ').ok,false);
});

test('v84: downloadable atlas-collector.py is valid Python 3 and refuses to run without --confirm-authorized',()=>{
 const tmp='/tmp/test-atlas-collector-v84.py';
 writeFileSync(tmp,ATLAS_COLLECTOR_SCRIPT,'utf8');
 try{
  const comp=spawnSync('python3',['-m','py_compile',tmp],{encoding:'utf8'});
  assert.equal(comp.status,0,`atlas-collector.py syntax error: ${comp.stderr}`);
  const run=spawnSync('python3',[tmp,'--mode','snmp','--seeds','127.0.0.1'],{encoding:'utf8'});
  assert.notEqual(run.status,0,'collector must refuse without --confirm-authorized');
  assert.match(run.stderr,/--confirm-authorized/i);
 }finally{
  try{unlinkSync(tmp);}catch{/* ignore */}
 }
});
