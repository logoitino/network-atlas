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
import {carrier,parseBoard,serializeBoard} from '../src/board.ts';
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
 const withDup=SAMPLE_OFFICE_CLI+`\n# --- DEVICE: CORE-SW1 ---\n-------------------------\nDevice ID: EDGE-R1\nInterface: Ethernet48,  Port ID (outgoing port): TenGigabitEthernet0/0/4\n`;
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
 // Zero false warnings on SAMPLE_OFFICE_CLI (no spurious router-id skipped notice!)
 assert.deepEqual(res.warnings,[],`SAMPLE_OFFICE_CLI should open with 0 warnings, got: ${res.warnings.join(' | ')}`);
});

test('v84: SSH collector exact command lists (NO enable!) across ALL 4 bootcamp racks INCLUDING ISP — WITH & WITHOUT prompts (8/8 matrix)',()=>{
 // Blocker 1: atlas-collector.py MUST NOT send `enable` over SSH!
 assert.ok(!/\\nenable\\n/.test(ATLAS_COLLECTOR_SCRIPT),'SSH collector must never send enable');
 const cmdsByVendor:{[k:string]:string[]}={
  cisco:['terminal length 0','show version','show running-config','show lldp neighbors detail','show cdp neighbors detail','show ip interface brief','show vlan brief'],
  arista:['terminal length 0','show version','show running-config','show lldp neighbors detail','show ip interface brief','show vlan'],
  juniper:['show version | no-more','show configuration | display set | no-more','show lldp neighbors | no-more','show interfaces terse | no-more'],
  aruba:['no page','show version','show running-config','show lldp neighbor-info','show ip interface brief','show vlan'],
 };
 const racks:[ 'cisco-ccna'|'arista-ace-a'|'juniper-jncia'|'aruba-acsa', number, string ][]=[
  ['cisco-ccna',9,'cisco'],
  ['arista-ace-a',8,'arista'],
  ['juniper-jncia',8,'juniper'],
  ['aruba-acsa',8,'aruba'],
 ];
 for(const [tid,modIdx,vKey] of racks){
  const orig=bootcampStageBoard(tid,modIdx);
  // Include ISP too (7 network devices, 12 links including single-mode LR ISP uplinks!)
  const netDevs=orig.devices.filter(d=>d.kind!=='power'&&d.kind!=='workstation'&&d.kind!=='server');
  const netNames=new Set(netDevs.map(d=>d.name));
  const wantLinks=new Set<string>();
  for(const c of orig.cables){
   const da=orig.devices.find(x=>x.id===c.a.device),db=orig.devices.find(x=>x.id===c.b.device);
   if(!da||!db||!netNames.has(da.name)||!netNames.has(db.name))continue;
   const ka=`${da.name} ${cliName(da,c.a.port)}`,kb=`${db.name} ${cliName(db,c.b.port)}`;
   wantLinks.add(ka<kb?`${ka} ↔ ${kb}`:`${kb} ↔ ${ka}`);
  }
  const wantSvis=netDevs.reduce((n,d)=>n+Object.values(d.net?.svis??{}).filter(s=>Boolean(s.ip)).length,0);
  const wantRouted=netDevs.reduce((n,d)=>n+Object.values(d.net?.ifaces??{}).filter(x=>Boolean(x.ip)).length,0);

  for(const withPrompts of [true,false]){
   const rt=createNetRuntime();
   const chunks:string[]=[];
   netDevs.forEach((d,idx)=>{
    const fl=flavorOf(d);
    const cmds=cmdsByVendor[fl==='ios'?'cisco':fl==='eos'?'arista':fl==='junos'?'juniper':'aruba']??cmdsByVendor[vKey];
    // Simulate a read-only account already privileged to run show running-config (no enable sent!)
    let sess=consoleStartCli(d);
    if(fl!=='junos')sess=runLiveCli(orig,d.id,sess,'enable',rt).session;
    const outLines:string[]=[`# --- DEVICE: 192.168.10.${idx+1} (${vKey}) ---`];
    for(const cmd of cmds){
     const prompt=fl==='junos'?`admin@${d.name}> `:`${d.name}#`;
     const r=runLiveCli(orig,d.id,sess,cmd,rt);
     sess=r.session;
     if(withPrompts)outLines.push(`${prompt}${cmd}`);
     if(r.output.trim())outLines.push(r.output);
    }
    chunks.push(outLines.join('\n'));
   });
   const imp=parseDiscoveryInput(chunks.join('\n\n'),`SSH ${tid} ${withPrompts?'prompts':'noprompts'}`);
   assert.equal(imp.ok,true,`${tid} prompts=${withPrompts}: ${imp.error}`);
   const gotNetDevs=imp.board.devices.filter(d=>netNames.has(d.name));
   assert.equal(gotNetDevs.length,netDevs.length,`${tid} prompts=${withPrompts}: expected ${netDevs.length} net devices, got ${imp.devices.map(x=>x.name).join(',')}`);
   const gotLinks=new Set<string>();
   for(const c of imp.board.cables){
    const da=imp.board.devices.find(x=>x.id===c.a.device),db=imp.board.devices.find(x=>x.id===c.b.device);
    if(!da||!db||!netNames.has(da.name)||!netNames.has(db.name))continue;
    const ka=`${da.name} ${cliName(da,c.a.port)}`,kb=`${db.name} ${cliName(db,c.b.port)}`;
    gotLinks.add(ka<kb?`${ka} ↔ ${kb}`:`${kb} ↔ ${ka}`);
    // Blocker 4: EVERY discovered link (including LR single-mode ISP uplinks!) MUST be UP (carrier === true)!
    assert.equal(carrier(imp.board,c),true,`${tid} prompts=${withPrompts}: link ${ka} ↔ ${kb} (${c.type}) is DOWN after import!`);
   }
   const missing=[...wantLinks].filter(x=>!gotLinks.has(x));
   assert.deepEqual(missing,[],`${tid} prompts=${withPrompts}: missing links (${gotLinks.size}/${wantLinks.size})`);
   const gotSvis=gotNetDevs.reduce((n,d)=>n+Object.values(d.net?.svis??{}).filter(s=>Boolean(s.ip)).length,0);
   assert.equal(gotSvis,wantSvis,`${tid} prompts=${withPrompts}: SVI count mismatch`);
   const gotRouted=gotNetDevs.reduce((n,d)=>n+Object.values(d.net?.ifaces??{}).filter(x=>Boolean(x.ip)).length,0);
   assert.equal(gotRouted,wantRouted,`${tid} prompts=${withPrompts}: routed IP count mismatch (${gotRouted} vs ${wantRouted})`);
   const r1=imp.board.devices.find(d=>d.name==='R1')!,c1=imp.board.devices.find(d=>d.name==='CORE-SW1')!;
   assert.equal(ask(imp.board,r1.id,'10.60.10.1').yes,true,`${tid} prompts=${withPrompts}: R1 -> 10.60.10.1 failed`);
   assert.equal(ask(imp.board,c1.id,'10.255.60.1').yes,true,`${tid} prompts=${withPrompts}: CORE-SW1 -> 10.255.60.1 failed`);
   assert.equal(ask(imp.board,r1.id,'8.8.8.8').yes,true,`${tid} prompts=${withPrompts}: R1 -> 8.8.8.8 (via ISP LR link) failed`);
  }
 }
});

test('v84: 18-canary fail-closed secret scrubbing (importer AND collector) + Nexus Kernel uptime + multi-switch upload + Junos multi-paste + clean warnings',()=>{
 const ciscoSecrets=`
hostname SECRET-SW
Model Number : C9300-48P
Technical Support: http://www.example.com/techsupport
Last reload reason: PowerOn
Serial number: FOC12345678
username ops privilege 15 secret CANARY_USER_1
enable secret CANARY_ENABLE_2
snmp-server community CANARY_SNMP_3 RO
snmp-server host 10.0.0.50 version 2c CANARY_SNMPHOST_4
snmp-server user mon GRP v3 auth sha CANARY_SNMPUSER_5 priv aes 128 CANARY_SNMPPRIV_6
snmpv3 user ops auth sha auth-pass plaintext CANARY_ARUBASNMP_7
tacacs server ISE1
 key 7 CANARY_TACACS_8
tacacs-server host 10.0.0.5 key CANARY_TACHOST_9
radius-server host 10.0.0.6 key CANARY_RADHOST_10
wlan CORP 1 CORP
 security wpa psk set-key ascii 0 CANARY_WIFI_11
archive
 path https://backup:CANARY_URLPASS_12@files.local/cfg
interface GigabitEthernet1/0/1
 ip ospf authentication-key CANARY_OSPF_13
interface Vlan10
 ip address 10.1.10.2 255.255.255.0
 standby 10 ip 10.1.10.1
 standby authentication CANARY_HSRP_NOGROUP_14
 standby 10 authentication md5 key-string CANARY_KEYSTR_15
 glbp 10 authentication md5 key-string CANARY_GLBP_16
line vty 0 4
 password CANARY_VTY_17
`;
 const cs=parseDiscoveryInput(ciscoSecrets);
 assert.equal(cs.ok,true,cs.error);
 const csDump=serializeBoard(cs.board)+' '+cs.warnings.join(' ');
 for(let i=1;i<=17;i++){
  const m=ciscoSecrets.match(new RegExp(`CANARY_[A-Z_]+_${i}\\b`))!;
  assert.ok(!csDump.includes(m[0]),`Cisco secret leaked into board/warnings: ${m[0]}`);
 }
 assert.ok(!/Technical Support|Last reload|Serial number/i.test(cs.warnings.join(' ')),`show version prose must not spam warnings: ${cs.warnings.join(' | ')}`);

 const junosSecrets=`
set system host-name SRX-SEC
set system login user admin authentication encrypted-password CANARY_J_PASS_18
set security ike policy POL pre-shared-key ascii-text CANARY_J_PSK_19
set snmp community CANARY_J_SNMP_20 authorization read-only
set snmp v3 usm local-engine user ops authentication-sha authentication-password CANARY_J_SNMPV3_21
set protocols ospf area 0.0.0.0 interface ge-0/0/1.0 authentication md5 1 key CANARY_J_OSPF_22
set protocols ospf area 0.0.0.0 interface ge-0/0/2.0 authentication simple-password CANARY_J_OSPF2_23
set interfaces pp0 unit 0 ppp-options chap chap-secret CANARY_J_CHAP_24
set interfaces irb unit 10 family inet address 10.2.10.1/24
`;
 const js=parseDiscoveryInput(junosSecrets);
 assert.equal(js.ok,true,js.error);
 const jsDump=serializeBoard(js.board)+' '+js.warnings.join(' ');
 for(const tok of ['CANARY_J_PASS_18','CANARY_J_PSK_19','CANARY_J_SNMP_20','CANARY_J_SNMPV3_21','CANARY_J_OSPF_22','CANARY_J_OSPF2_23','CANARY_J_CHAP_24']){
  assert.ok(!jsDump.includes(tok),`Junos secret leaked into board/warnings: ${tok}`);
 }

 // Also test atlas-collector.py's own strip_secrets() directly against ALL 24 canary tokens!
 const pyCheck=spawnSync('python3',['-c',`
import importlib.util, sys
ns = {}
exec(compile(sys.argv[1], 'atlas-collector.py', 'exec'), ns)
cleaned = ns['strip_secrets'](sys.argv[2])
for i in range(1, 25):
    if f'_{i}' in cleaned and 'CANARY_' in cleaned:
        for ln in cleaned.splitlines():
            if 'CANARY_' in ln:
                print('LEAK:', ln)
                sys.exit(2)
`,ATLAS_COLLECTOR_SCRIPT,ciscoSecrets+'\n'+junosSecrets],{encoding:'utf8'});
 assert.equal(pyCheck.status,0,`atlas-collector.py strip_secrets leaked: ${pyCheck.stdout} ${pyCheck.stderr}`);

 const nexus=`
# --- DEVICE: N9K-LEAF1 ---
Cisco Nexus Operating System (NX-OS) Software
Hardware: cisco Nexus9000 C93180YC-FX3 Chassis
Kernel uptime is 14 day(s), 3 hour(s)
vlan 10
`;
 const nx=parseDiscoveryInput(nexus);
 assert.equal(nx.ok,true,nx.error);
 assert.equal(nx.devices[0].name,'N9K-LEAF1','Nexus switch must not be named Kernel');

 const uploadedMulti=`# --- DEVICE: combined-capture ---
hostname CORE-1
Model Number : C9300-48P
vlan 10
interface Vlan10
 ip address 10.3.10.1 255.255.255.0
!
hostname ACC-1
Model Number : C9300-48P
vlan 20
interface Vlan20
 ip address 10.3.20.1 255.255.255.0
`;
 const um=parseDiscoveryInput(uploadedMulti);
 assert.equal(um.ok,true,um.error);
 assert.deepEqual(um.devices.map(d=>d.name).sort(),['ACC-1','CORE-1'],'multi-switch uploaded file must split into 2 devices');

 const twoJunos=`
set system host-name EX-CORE1
set vlans CORP vlan-id 10
set interfaces irb unit 10 family inet address 10.4.10.1/24
set system host-name EX-CORE2
set vlans CORP vlan-id 10
set interfaces irb unit 10 family inet address 10.4.10.2/24
`;
 const tj=parseDiscoveryInput(twoJunos);
 assert.equal(tj.ok,true,tj.error);
 assert.deepEqual(tj.devices.map(d=>d.name).sort(),['EX-CORE1','EX-CORE2'],'two pasted Junos captures must split cleanly');

 const unsup=`
hostname WARN-SW
Model Number : C9300-48P
service timestamps debug datetime msec
ip forward-protocol nd
router eigrp 100
 network 10.0.0.0
!
router isis CORE
 net 49.0001.0000.0000.0001.00
!
vrf definition MGMT
 rd 65000:99
!
ipv6 unicast-routing
object-group network SERVERS
 host 10.1.20.10
!
monitor session 1 source interface Gi1/0/1
`;
 const uw=parseDiscoveryInput(unsup);
 assert.equal(uw.ok,true,uw.error);
 const wText=uw.warnings.join(' ');
 for(const kw of ['router eigrp','router isis','vrf definition','ipv6 unicast-routing','object-group network','monitor session']){
  assert.ok(wText.toLowerCase().includes(kw),`expected unsupported block "${kw}" in warnings: ${wText}`);
 }
 assert.ok(!/service timestamps|ip forward-protocol/i.test(wText),'routine boilerplate should not spam warnings');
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
 // Valid SAMPLE_COLLECTOR_JSON still passes AND both DB-SRV1 and AP-FLOOR2 reach their gateways!
 const ok=parseDiscoveryInput(SAMPLE_COLLECTOR_JSON,'Multi-Vendor Campus');
 assert.equal(ok.ok,true,ok.error);
 assert.equal(ok.devices.length,7);
 assert.equal(ok.links.length,7);
 const db=ok.board.devices.find(d=>d.name==='DB-SRV1')!;
 const ap2=ok.board.devices.find(d=>d.name==='AP-FLOOR2')!;
 assert.equal(ask(ok.board,db.id,'10.80.20.1').yes,true,`DB-SRV1 should reach its gateway: ${ask(ok.board,db.id,'10.80.20.1').say}`);
 assert.equal(ask(ok.board,ap2.id,'10.80.30.1').yes,true,`AP-FLOOR2 should reach its gateway: ${ask(ok.board,ap2.id,'10.80.30.1').say}`);
});

test('v84: Blocker 1-6 regressions — no ip routing, prompt split, NX-OS Local Port id vs Port id, Aruba detail, exact-first ports, dropped-block warn, credential strip & prose reject',()=>{
 // Blocker 2: `no ip routing` must stay off even with 2 SVIs!
 const noRoute=`
hostname L2-ONLY
Model Number : C9300-48P
no ip routing
vlan 10,20
interface Vlan10
 ip address 10.1.10.1 255.255.255.0
interface Vlan20
 ip address 10.1.20.1 255.255.255.0
`;
 const nr=parseDiscoveryInput(noRoute);
 assert.equal(nr.ok,true,nr.error);
 assert.equal(nr.board.devices[0].net?.ipRouting,false,'no ip routing must not be forced on');

 // Blocker 3: Prompt-name change without `hostname` splits into 2 distinct switches
 const twoPrompts=`
SW-A#show version
Model Number : C9300-48P
SW-A#show cdp neighbors detail
-------------------------
Device ID: SW-B
Interface: TenGigabitEthernet1/1/1,  Port ID (outgoing port): TenGigabitEthernet1/1/1
SW-B#show version
Model Number : C9300-48P
SW-B#show cdp neighbors detail
-------------------------
Device ID: SW-C
Interface: TenGigabitEthernet1/1/2,  Port ID (outgoing port): TenGigabitEthernet1/1/1
`;
 const tp=parseDiscoveryInput(twoPrompts);
 assert.equal(tp.ok,true,tp.error);
 assert.deepEqual(tp.devices.map(d=>d.name).sort(),['SW-A','SW-B','SW-C']);
 assert.ok(tp.links.some(l=>(l.a==='SW-B'&&l.b==='SW-C')||(l.a==='SW-C'&&l.b==='SW-B')),'SW-C neighbor must attach to SW-B, not SW-A');

 // Blocker 4: NX-OS `Local Port id:` vs `Port id:` AND Aruba `Port :` detail blocks
 const nxosLldp=`
hostname N9K-A
Model Number : N9K-C93180YC-FX3
Chassis id: 0011.2233.4455
Port id: Ethernet1/11
Local Port id: Ethernet1/1
System Name: N9K-B(FDO24190123)
`;
 const nx=parseDiscoveryInput(nxosLldp);
 assert.equal(nx.ok,true,nx.error);
 assert.equal(nx.links.length,1);
 assert.equal(nx.devices.find(d=>d.name==='N9K-A')!.neighbors[0].localPort,'Ethernet1/1');
 assert.equal(nx.devices.find(d=>d.name==='N9K-A')!.neighbors[0].remotePort,'Ethernet1/11');

 const arubaDetail=`
hostname ARUBA-1
Model: CX-8325
Port : 1/1/1
Neighbor Port-ID : 1/1/1
Neighbor System-Name : ARUBA-2
Port : 1/1/2
Neighbor Port-ID : 1/1/2
Neighbor System-Name : ARUBA-2
`;
 const ar=parseDiscoveryInput(arubaDetail);
 assert.equal(ar.ok,true,ar.error);
 assert.equal(ar.links.length,2,'both Aruba detail blocks must parse');

 // Blocker 5: Exact port match placed BEFORE fallback guess (guessed port must NOT steal Ethernet1!)
 const exactFirst=`
hostname CORE-E1
Hardware: Arista DCS-7280SR3-48YC8
Local Intf: Ethernet99/9
Port id: TenGigabitEthernet1/1/1
System Name: SW-BADPORT
-------------------------
Local Intf: Ethernet1
Port id: TenGigabitEthernet1/1/1
System Name: SW-REALPORT
`;
 const ef=parseDiscoveryInput(exactFirst);
 assert.equal(ef.ok,true,ef.error);
 const coreE=ef.board.devices.find(d=>d.name==='CORE-E1')!;
 const realSw=ef.board.devices.find(d=>d.name==='SW-REALPORT')!;
 const realCable=ef.board.cables.find(c=>(c.a.device===coreE.id&&c.b.device===realSw.id)||(c.b.device===coreE.id&&c.a.device===realSw.id))!;
 const coreRealPort=realCable.a.device===coreE.id?realCable.a.port:realCable.b.port;
 assert.equal(cliName(coreE,coreRealPort),'Ethernet1','exact Ethernet1 link must not be stolen by earlier unknown port');

 // Blocker 6 + Security: unsupported config block warned, credentials stripped, plain sentence rejected
 const secCfg=`
hostname SEC-SW1
Model Number : C9300-48P
username admin privilege 15 secret SuperSecret99!
enable secret VaultPass42!
crypto isakmp policy 10
 encr aes 256
!
vlan 10
 name CORP
`;
 const sr=parseDiscoveryInput(secCfg);
 assert.equal(sr.ok,true,sr.error);
 const jsonOut=serializeBoard(sr.board);
 assert.ok(!jsonOut.includes('SuperSecret99')&&!jsonOut.includes('VaultPass42'),'passwords must never be stored in board');
 assert.ok(sr.warnings.some(w=>/crypto isakmp/i.test(w)),'dropped unsupported block must be named in warnings');
 assert.ok(sr.warnings.some(w=>/credentials|passwords/i.test(w)),'credential stripping must be noted');
 assert.equal(parseDiscoveryInput('vlan 10 is for staff').ok,false,'plain English sentence must not map as a switch');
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

  // Fake ssh returning realistic prompt-driven output in atlas-collector.py's EXACT command order:
  // show version (<Name> uptime is...) -> show cdp/lldp -> show ip interface brief -> show vlan brief!
  const fakeSshOrder=join(dir,'ssh');
  writeFileSync(fakeSshOrder,`#!/usr/bin/env python3
import sys
target = sys.argv[-1]
if target.endswith("192.168.10.99"):
    sys.stderr.write("Permission denied\\n")
    sys.exit(255)
if target.endswith("192.168.10.1"):
    print("""CORE-SW1#show version
CORE-SW1 uptime is 4 weeks, 2 days
Model Number : C9300-48P
CORE-SW1#show cdp neighbors detail
-------------------------
Device ID: ACC-SW1.corp.local
Interface: TenGigabitEthernet1/1/1,  Port ID (outgoing port): TenGigabitEthernet1/1/1
CORE-SW1#show ip interface brief
Vlan10                 10.70.10.1      YES manual up                    up
Vlan20                 10.70.20.1      YES manual up                    up
CORE-SW1#show vlan brief
VLAN Name                             Status    Ports
10   STAFF                            active    Gi1/0/1
20   SERVERS                          active    Gi1/0/2""")
else:
    print("""ACC-SW1#show version
ACC-SW1 uptime is 2 weeks
Model Number : C9300-48P
ACC-SW1#show cdp neighbors detail
-------------------------
Device ID: CORE-SW1.corp.local
Interface: TenGigabitEthernet1/1/1,  Port ID (outgoing port): TenGigabitEthernet1/1/1
ACC-SW1#show ip interface brief
Vlan10                 10.70.10.11     YES manual up                    up
ACC-SW1#show vlan brief
VLAN Name                             Status    Ports
10   STAFF                            active    Gi1/0/1""")
`,'utf8');
  chmodSync(fakeSshOrder,0o755);

  const outSsh=join(dir,'ssh.json');
  const sshRun=spawnSync('python3',[script,'--confirm-authorized','--mode','ssh','--seeds','192.168.10.1,192.168.10.2,192.168.10.99','--user','admin','--out',outSsh],{encoding:'utf8',env});
  assert.equal(sshRun.status,0,`ssh collector failed: ${sshRun.stderr}`);
  const parsedSsh=parseDiscoveryInput(readFileSync(outSsh,'utf8'),'SSH Order Test');
  assert.equal(parsedSsh.ok,true,parsedSsh.error);
  // MUST produce exactly 2 devices by hostname (CORE-SW1 & ACC-SW1 — NEVER duplicated with 192.168.10.1!), 1 link, AND VLANs 10 & 20 + SVI IPs preserved!
  assert.deepEqual(parsedSsh.devices.map(d=>d.name).sort(),['ACC-SW1','CORE-SW1'],'SSH seeds with prompts must name by hostname, not duplicate by IP');
  assert.equal(parsedSsh.links.length,1,'bidirectional link must deduplicate to 1');
  assert.deepEqual(parsedSsh.vlans,[10,20],'VLANs after neighbor output must NOT be lost');
  assert.equal(parsedSsh.board.devices.find(d=>d.name==='CORE-SW1')?.net?.svis?.['10']?.ip,'10.70.10.1','SVI IP after neighbor output must NOT be lost');

  // If ALL SSH seeds fail, collector MUST exit non-zero and write no file
  const failOut=join(dir,'fail.json');
  const sshFail=spawnSync('python3',[script,'--confirm-authorized','--mode','ssh','--seeds','192.168.10.99','--user','admin','--out',failOut],{encoding:'utf8',env});
  assert.notEqual(sshFail.status,0,'failed SSH login on all seeds must exit non-zero');
 }finally{
  rmSync(dir,{recursive:true,force:true});
 }
});
