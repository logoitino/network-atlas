/* Brand- and model-accurate CLIs across all 174 catalog models, with SONiC on OCP whitebox switches (no FBOSS on gear
   with real CLI commands) and zero Meta-internal command paths, kernel tags, Tupperware hostnames or internal ticket IDs. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {readdirSync,readFileSync,statSync} from 'node:fs';
import {join} from 'node:path';
import {blank,make,ports,type Board,type Device} from '../src/board.ts';
import {PANEL_MODELS,panelSpec} from '../src/panels.ts';
import {SPECS} from '../src/specs/index.ts';
import {applianceModels} from '../src/references.ts';
import {flavorOf,cliName} from '../src/cli/common.ts';
import {fwFamily} from '../src/cli/firmware.ts';
import {commandsFor} from '../src/cli/intents.ts';
import {consoleStartCli,cliPrompt,runLiveCli,vendorQuickCommands} from '../src/manage.ts';
import {quickCommands} from '../src/ui/quickCommands.ts';
import {plugService} from '../src/service.ts';
import {dev,board,link,cli,host,show,newRt} from './enterprise-kit.ts';

function walkTs(dir:string):string[]{
 const out:string[]=[];
 for(const e of readdirSync(dir)){const p=join(dir,e),st=statSync(p);if(st.isDirectory())out.push(...walkTs(p));else if(/\.(ts|tsx)$/.test(e))out.push(p);}
 return out;
}

test('no catalog model uses FBOSS: OCP whitebox switches (Wedge, Minipack, Backpack) run SONiC with real CLI & FRR vtysh commands',()=>{
 const ocp=['wedge100s-32x','wedge400','wedge400c','minipack','minipack2','minipack3','backpack'] as const;
 const rt=newRt();
 for(const mk of ocp){
  const d=dev('switch','s','TOR1',mk);
  assert.equal(flavorOf(d),'sonic',`${mk} should run SONiC, not ${flavorOf(d)}`);
  assert.equal(fwFamily(d),'sonic',`${mk} fwFamily should be sonic`);
  assert.equal(cliPrompt(d,consoleStartCli(d)),'admin@tor1:~$');
  assert.match(cliName(d,'Fo1'),/^Ethernet\d+$/,`${mk} SONiC interface naming`);
  const ver=show(board([d]),'s','show version',rt);
  assert.match(ver,/SONiC Software Version:\s+SONiC\./);
  assert.match(ver,mk==='wedge400c'?/ASIC:\s+cisco-8000/:/ASIC:\s+broadcom/,`${mk} ASIC in show version`);
  // CLI intents must produce real runnable SONiC commands, never "UNSUPPORTED: FBOSS..."
  const bgpIntent=commandsFor(d,'bgp',{asn:65101,routerId:'10.0.0.1',peer:'10.1.0.0',remoteAs:65000,net:'10.10.1.0',mask:'255.255.255.0'} as never);
  assert.equal(bgpIntent.kind,'cli',`${mk} bgp intent should be CLI, got ${JSON.stringify(bgpIntent)}`);
 }
 // End-to-end SONiC config + vtysh BGP between Wedge 400 leaf and Minipack2 spine
 let b=board([dev('switch','sp','SP1','minipack2',{optics:{Fo1:'FR4-200',Fo2:'CWDM4'} as never}),dev('switch','lf','LF1','wedge400',{optics:{Fo5:'FR4-200'} as never}),dev('server','h1','SRV1','yosemite-v3'),dev('switch','lf2','LF2','arista-7050cx3-32s',{optics:{Fo1:'CWDM4'} as never}),dev('server','h2','SRV2','r760')]);
 const spP1=cliName(b.devices[0],'Fo1'),spP2=cliName(b.devices[0],'Fo2'),lfUp=cliName(b.devices[1],'Fo5'),lfDn=cliName(b.devices[1],'Fo1');
 b=link(b,'sp',spP1,'lf',lfUp);b=link(b,'sp',spP2,'lf2','Ethernet1/1');b=link(b,'lf',lfDn,'h1','eth0');b=link(b,'lf2','Ethernet2/1','h2','ens3f0');
 let r=cli(b,'sp',['sudo config hostname SPINE-01',`sudo config interface ip add ${spP1} 10.1.0.0/31`,`sudo config interface ip add ${spP2} 10.1.0.2/31`,
  `sudo config interface startup ${spP1}`,`sudo config interface startup ${spP2}`,
  'vtysh','configure terminal','router bgp 65000','bgp router-id 10.255.0.1','neighbor 10.1.0.1 remote-as 65101','neighbor 10.1.0.3 remote-as 65102','end','exit','sudo config save -y'],rt);
 assert.deepEqual(r.errors,[]);b=r.b;
 r=cli(b,'lf',['sudo config hostname LEAF-01','sudo config vlan add 10',`sudo config vlan member add -u 10 ${lfDn}`,'sudo config interface ip add Vlan10 10.10.1.1/24',
  `sudo config interface ip add ${lfUp} 10.1.0.1/31`,`sudo config interface description ${lfUp} "to SPINE-01"`,
  'vtysh -c "configure terminal" -c "router bgp 65101" -c "bgp router-id 10.255.1.1" -c "neighbor 10.1.0.0 remote-as 65000" -c "address-family ipv4 unicast" -c "network 10.10.1.0/24"','sudo config save -y'],rt);
 assert.deepEqual(r.errors,[]);b=r.b;
 r=cli(b,'lf2',['enable','configure terminal','ip routing','vlan 20','interface Ethernet2/1','switchport access vlan 20','interface Vlan20','ip address 10.10.2.1/24',
  'interface Ethernet1/1','no switchport','ip address 10.1.0.3/31','router bgp 65102','router-id 10.255.1.2','neighbor 10.1.0.2 remote-as 65000','network 10.10.2.0/24','end','write memory'],rt);
 assert.deepEqual(r.errors,[]);b=r.b;
 b=host(b,'h1',['ip addr add 10.10.1.11/24 dev eth0','ip route add default via 10.10.1.1'],rt).b;
 b=host(b,'h2',['ip addr add 10.10.2.11/24 dev ens3f0','ip route add default via 10.10.2.1'],rt).b;
 assert.match(show(b,'lf','show interfaces status',rt),new RegExp(`${lfUp}\\s+.*up\\s+up`));
 assert.match(show(b,'lf','show ip bgp summary',rt),/10\.1\.0\.0\s+4\s+65000/);
 assert.match(show(b,'lf','show ip route',rt),/B>\*\s+10\.10\.2\.0\/24/);
 assert.match(show(b,'lf','show lldp table',rt),/SPINE-01/);
 assert.match(show(b,'lf',`show interfaces transceiver eeprom ${lfUp}`,rt),/Application Advertisement|Vendor PN|Temperature/i);
 rt.ping(b,'h1','10.10.2.11',{count:1});
 assert.ok(rt.ping(b,'h1','10.10.2.11').ok,'SRV1 behind SONiC Wedge 400 reaches SRV2 behind EOS leaf over SONiC Minipack2 spine');
});

test('source tree is clean of Meta-internal command paths, kernel strings, Tupperware hostnames, DC site codes and internal ticket/diff IDs',()=>{
 const files=walkTs(new URL('../src',import.meta.url).pathname).filter(p=>!p.endsWith('citations.data.ts'));
 const banned:[RegExp,string][]=[
  [/\/etc\/coop\/agent\.conf/,'Meta-internal /etc/coop/agent.conf path'],
  [/\bfbk\d+\b/,'Meta-internal fbk kernel tag'],
  [/\btwshared\d*/i,'Meta-internal twshared host prefix'],
  [/\banchorman-ocs\b/i,'Meta-internal anchorman-ocs codename'],
  [/\b(rackhawk|glacier2|7304csw)\b/i,'Meta-internal hardware role codename'],
  [/\bFacNet\b/,'Meta-internal FacNet term'],
  [/\b(wedge_agent|qsfp_service)\b/,'Meta-internal FBOSS daemon name'],
  [/\b(T277760\d+|D124098\d+|D130178\d+)\b/,'Meta-internal Phabricator Task/Diff ID'],
  [/\b(EAG|UCO|SCU)\b/,'Meta-internal DC site codes'],
  [/\bfboss2\b/,'Meta fboss2 CLI command'],
 ];
 const hits:string[]=[];
 for(const f of files){const txt=readFileSync(f,'utf8');for(const [re,why] of banned){const m=txt.match(re);if(m)hits.push(`${f.replace(/^.*\/src\//,'src/')}: ${why} ("${m[0]}")`);}}
 assert.deepEqual(hits,[],`Meta-specific artefacts remaining:\n${hits.join('\n')}`);
 // No catalog model resolves to fboss
 for(const k of new Set([...PANEL_MODELS,...Object.keys(SPECS)])){
  const d={...make('switch',0),modelKey:k as never};
  assert.notEqual(flavorOf(d),'fboss',`${k} still resolves to fboss`);
 }
});

test('Cisco IOS XR (ASR 9001, ASR 9902, Cisco 8808): RP/RSP prompt per model, 4-tuple interfaces, candidate config + commit, show route/bgp/platform',()=>{
 const rt=newRt();
 const r9001=dev('router','a1','EDGE-1','asr9001'),r9902=dev('router','a2','CORE-2','asr9902'),r8808=dev('router','c8','BONE-1','cisco-8808');
 assert.equal(flavorOf(r9001),'iosxr');assert.equal(flavorOf(r9902),'iosxr');assert.equal(flavorOf(r8808),'iosxr');
 assert.equal(fwFamily(r9001),'iosxr');
 assert.equal(cliPrompt(r9001,consoleStartCli(r9001)),'RP/0/RSP0/CPU0:EDGE-1#');
 assert.equal(cliPrompt(r9902,consoleStartCli(r9902)),'RP/0/RP0/CPU0:CORE-2#');
 assert.equal(cliName(r9001,'Fo1'),'TenGigE0/0/0/0');
 assert.equal(cliName(r9902,'Fo17'),'HundredGigE0/0/0/8');
 assert.equal(cliName(r8808,'Fo1'),'FourHundredGigE0/0/0/0');
 let b=board([r9001,r9902]);b=link(b,'a1','TenGigE0/0/0/0','a2','TenGigE0/0/0/12');
 // Candidate config does NOT take effect before `commit`
 let st=runLiveCli(b,'a1',consoleStartCli(r9001),'configure',rt);
 assert.equal(cliPrompt(r9001,st.session),'RP/0/RSP0/CPU0:EDGE-1(config)#');
 st=runLiveCli(st.board,'a1',st.session,'hostname XR-EDGE-1',rt);
 assert.equal(st.board.devices[0].name,'EDGE-1','IOS XR stages hostname until commit');
 assert.match(runLiveCli(st.board,'a1',st.session,'show commit changes diff',rt).output,/\+\s*hostname XR-EDGE-1/);
 const c1=cli(b,'a1',['configure','hostname XR-EDGE-1','interface TenGigE0/0/0/0','description to CORE-2','ipv4 address 10.0.12.1 255.255.255.252','no shutdown','exit',
  'interface Loopback0','ipv4 address 10.255.0.1/32','exit',
  'router bgp 65001','bgp router-id 10.255.0.1','address-family ipv4 unicast','network 10.255.0.1/32','exit','neighbor 10.0.12.2','remote-as 65002','address-family ipv4 unicast','exit','exit','exit',
  'router static','address-family ipv4 unicast','192.168.99.0/24 10.0.12.2','commit','end'],rt);
 assert.deepEqual(c1.errors,[]);b=c1.b;
 const c2=cli(b,'a2',['configure','interface TenGigE0/0/0/12','ipv4 address 10.0.12.2/30','no shutdown','exit',
  'interface Loopback0','ipv4 address 10.255.0.2/32','exit',
  'router bgp 65002','bgp router-id 10.255.0.2','address-family ipv4 unicast','network 10.255.0.2/32','exit','neighbor 10.0.12.1','remote-as 65001','address-family ipv4 unicast','commit','end'],rt);
 assert.deepEqual(c2.errors,[]);b=c2.b;
 assert.equal(b.devices[0].name,'XR-EDGE-1');
 assert.match(show(b,'a1','show ipv4 interface brief',rt),/TenGigE0\/0\/0\/0\s+10\.0\.12\.1\s+Up\s+Up/);
 assert.match(show(b,'a1','show route',rt),/B\s+10\.255\.0\.2\/32/);
 assert.match(show(b,'a1','show bgp summary',rt),/10\.0\.12\.2\s+0\s+65002/);
 assert.match(show(b,'a1','show platform',rt),/0\/RSP0\/CPU0[\s\S]*IOS XR RUN/);
});

test('Ciena SAOS 10 (8112), Waveserver 5 and 6500 RLS run real Ciena CLIs; Polatis 7000n runs OCS optical cross-connect CLI',()=>{
 const rt=newRt();
 const c8112=dev('switch','olt','OLT-1','ciena-8112',{optics:{Fo1:'XGSPON-OLT'} as never});
 const onu=dev('switch','onu','ONU-1','ciena-3803-mtl');
 const ws5=dev('router','ws','WS5-1','ciena-waveserver-5');
 const rls=dev('router','rls','RLS-1','ciena-rls');
 const ocs=dev('router','ocs','OCS-1','polatis-7000n');
 assert.equal(flavorOf(c8112),'ciena');assert.equal(flavorOf(ws5),'ciena');assert.equal(flavorOf(rls),'ciena');
 let b=board([c8112,onu,ws5,rls,ocs]);
 assert.match(cliPrompt(c8112,consoleStartCli(c8112)),/^diag@OLT-1>$/);
 assert.match(show(b,'olt','software show',rt),/saos-10/i);
 assert.match(show(b,'olt','port show',rt),/Ethernet1/);
 assert.match(show(b,'olt','xcvr show',rt),/XGSPON-OLT|1577/);
 assert.match(show(b,'olt','pon olt show',rt),/XGS-PON/);
 // Waveserver 5 coherent optical PTP & chassis commands
 assert.match(show(b,'ws','chassis show',rt),/Waveserver 5/i);
 assert.match(show(b,'ws','ptp show',rt),/WaveLogic|193\./i);
 // 6500 RLS ROADM / optical commands
 assert.match(show(b,'rls','show system',rt),/6500 RLS/i);
 assert.match(show(b,'rls','show optical-power',rt),/DWDM-1/);
 // Polatis 7000n OCS never claims to be an ISP ONT
 const ocsOut=show(b,'ocs','show cross-connects',rt);
 assert.doesNotMatch(ocsOut,/ONT is provisioned by the ISP/i);
 assert.match(ocsOut,/OPT-1|DirectLight|cross-connect/i);
});

test('ZPE Nodegrid T48R runs Nodegrid OS CLI (show /system/about/, /settings/devices/, connect ttyS1), not Opengear ogcli',()=>{
 const rt=newRt();
 let b:Board=board([dev('server','z','NG-OOB-1','zpe-nodegrid-t48r'),dev('switch','sw','CORE-SW','c9300-48p')]);
 b=plugService(b,{device:'z',port:'Ser1'},{device:'sw',port:'Con1'},'console-rollover').board!;
 const z=b.devices[0];
 assert.equal(flavorOf(z),'nodegrid');
 assert.equal(cliPrompt(z,consoleStartCli(z)),'[admin@ng-oob-1 /]#');
 const about=show(b,'z','show /system/about/',rt);
 assert.match(about,/Nodegrid/i);assert.match(about,/NSC-T48R/i);assert.doesNotMatch(about,/CM8148/);
 assert.match(show(b,'z','show /settings/devices/',rt),/ttyS1.*CORE-SW/);
 // Connect to ttyS1 bridges live to CORE-SW console and ~. disconnects
 let r=runLiveCli(b,'z',consoleStartCli(z),'connect ttyS1',rt);
 assert.equal(cliPrompt(z,r.session),'CORE-SW>');
 r=runLiveCli(b,'z',r.session,'enable',rt);
 r=runLiveCli(b,'z',r.session,'show version | include IOS XE',rt);
 assert.match(r.output,/Cisco IOS XE Software/);
 r=runLiveCli(b,'z',r.session,'~.',rt);
 assert.equal(cliPrompt(z,r.session),'[admin@ng-oob-1 /]#');
});

test('model-level accuracy: FortiSwitchOS vs FortiGate, Junos SRX security zones/policies vs MX/PTX vs EX, C9800 WLC, Nexus/QFX/CX/UniFi/Camera/Passive',()=>{
 const rt=newRt();
 // FortiSwitch 148F-POE: FortiSwitchOS switch commands & quick chips (never FortiGate firewall policy chips)
 const fsw=dev('switch','fs','FSW-1','fs-148f-poe');
 const fsChips=quickCommands(fsw).map(q=>q.cmd);
 assert.ok(!fsChips.includes('show firewall policy')&&!fsChips.includes('diagnose sys session list'),`FortiSwitch chips: ${fsChips.join(', ')}`);
 assert.ok(fsChips.some(c=>/switch/.test(c)),`FortiSwitch chips should include switch commands: ${fsChips.join(', ')}`);
 let fb=board([fsw]);
 assert.match(show(fb,'fs','diagnose switch physical-ports summary',rt),/port1/);
 assert.match(show(fb,'fs','diagnose switch physical-ports poe summary',rt),/port1/);
 const fr=cli(fb,'fs',['config switch physical-port','edit "port1"','set status down','next','end'],rt);
 assert.deepEqual(fr.errors,[]);assert.ok(fr.b.devices[0].disabled.includes('Cu1'));

 // Juniper SRX1500: security zones & stateful policies + SRX quick commands; PTX10008 has junos firmware (not iosxe)
 const srx=dev('firewall','srx','SRX-1','srx1500'),ptx=dev('router','ptx','PTX-1','ptx10008');
 assert.equal(fwFamily(ptx),'junos');
 assert.ok(!vendorQuickCommands('junos',ptx).some(q=>/vlans|ethernet-switching/.test(q.cmd)),'PTX router has no L2 switching chips');
 assert.ok(vendorQuickCommands('junos',srx).some(q=>/security/.test(q.cmd)),'SRX firewall offers security chips');
 let sb=board([srx,dev('workstation','pc','PC','optiplex-7010t'),dev('server','srv','WEB','r760')]);
 sb=link(sb,'pc','Ethernet','srx','ge-0/0/0');sb=link(sb,'srv','eno1','srx','ge-0/0/1');
 const sr=cli(sb,'srx',['configure','set interfaces ge-0/0/0 unit 0 family inet address 10.1.0.1/24','set interfaces ge-0/0/1 unit 0 family inet address 10.2.0.1/24',
  'set security zones security-zone trust interfaces ge-0/0/0.0','set security zones security-zone dmz interfaces ge-0/0/1.0',
  'set security policies from-zone trust to-zone dmz policy ALLOW-WEB match source-address any destination-address any application junos-icmp','set security policies from-zone trust to-zone dmz policy ALLOW-WEB then permit','commit and-quit'],rt);
 assert.deepEqual(sr.errors,[]);sb=sr.b;
 assert.match(show(sb,'srx','show security zones',rt),/trust[\s\S]*ge-0\/0\/0\.0/);
 assert.match(show(sb,'srx','show security policies',rt),/ALLOW-WEB/);

 // Catalyst 9800-40 WLC: wireless show commands & WLC quick chips
 const wlc=dev('switch','wlc','WLC-1','c9800-40');
 assert.ok(quickCommands(wlc).some(q=>/wireless|ap summary|wlan/i.test(q.cmd)));
 assert.match(show(board([wlc]),'wlc','show wireless summary',rt),/9800-40|Wireless/i);
 assert.match(show(board([wlc]),'wlc','show ap summary',rt),/Number of APs/i);

 // Port-name & OS fidelity when addressed by modelKey
 assert.equal(cliName(dev('switch','n','N','nexus-93180yc-fx3'),'Cu1'),'Ethernet1/1');
 assert.equal(cliName(dev('switch','q','Q','qfx5120-48y'),'Cu1'),'xe-0/0/0');
 assert.equal(cliName(dev('switch','c','C','cx-8325-jl625a'),'Cu1'),'1/1/1');
 assert.equal(cliName(dev('switch','u','U','usw-flex-2.5g-8-poe'),'Cu1'),'Port1');
 // UniFi Protect camera is embedded camera firmware, never Windows C:\>
 const cam=dev('workstation','cam','CAM-1','g5-bullet');
 assert.doesNotMatch(cliPrompt(cam,consoleStartCli(cam)),/^C:\\>/);
 // Passive panels/blanks/shelves never get IOS CLI
 for(const pk of ['cch-01u','blank-1u-toolless','shelf-1u-cantilever','vcm-6in','c9300-nm-blank','n9k-sup-blank']){
  const pd={...make('switch',0),modelKey:pk as never};
  assert.equal(flavorOf(pd),'none',`${pk} passive/blank should have flavor 'none'`);
 }
 void applianceModels;
});

test('checker & contradiction-auditor round-1 regressions: Polatis Layer-0 live cross-connect, IOS XR end/OSPF/install, SONiC set-default/breakout, SRX order-independent NAT, PTX Evolved, Nodegrid cd, depot & guide',async()=>{
 const {resolveIf}=await import('../src/cli/common.ts');
 const {vendorDepot}=await import('../src/cli/firmware.ts');
 const {buildGuide,configurableByCli}=await import('../src/planner/guide.ts');
 const {planNetwork,defaultRequest}=await import('../src/planner/index.ts');
 const {poeBudget}=await import('../src/portTelemetry.ts');
 const {powerProfile}=await import('../src/power.ts');
 const {bootLog,nextCommands,runHostSession}=await import('../src/manage.ts');
 const {cliContextHelp}=await import('../src/cli/assist.ts');
 const {combineIntents}=await import('../src/cli/intents.ts');
 const rt=newRt();

 // 1. SONiC sonic-installer set-default accepts SONiC.202311.12 without doubling SONiC.SONiC., and breakout splits lanes + resolves eth1/29/2
 let sb=board([dev('switch','w','W1','wedge100s-32x')]);
 const sd=runLiveCli(sb,'w',consoleStartCli(sb.devices[0]),'sudo sonic-installer set-default SONiC.202311.12',rt);
 assert.match(sd.output,/Setting SONiC\.202311\.12 as default/);assert.doesNotMatch(sd.output,/SONiC\.SONiC\./);
 sb=cli(sb,'w',['sudo config interface breakout Ethernet112 4x25G -y'],rt).b;
 assert.equal(resolveIf(sb.devices[0],'eth1/29/1'),'Fo5/1');assert.equal(resolveIf(sb.devices[0],'eth1/29/2'),'Fo5/2');
 assert.match(show(sb,'w','show interfaces status Ethernet113',rt),/Ethernet113\s+113\s+25G/);
 assert.ok(!cliContextHelp(sb.devices[0],consoleStartCli(sb.devices[0]),'').some(l=>/\bdig\b|\bethtool\b/.test(l)));

 // 2. IOS XR: `end` refuses uncommitted candidate changes; OSPF area before IP works; `show running-config username` works
 let xb=board([dev('router','xr','XR-1','asr9902')]);
 let xs=runLiveCli(xb,'xr',consoleStartCli(xb.devices[0]),'configure',rt);
 xs=runLiveCli(xs.board,'xr',xs.session,'hostname UNCOMMITTED',rt);
 const endRes=runLiveCli(xs.board,'xr',xs.session,'end',rt);
 assert.equal(endRes.board.devices[0].name,'XR-1','`end` must never auto-commit candidate changes on IOS XR');
 assert.match(endRes.output,/Uncommitted changes found/i);
 const xrCfg=cli(xb,'xr',['configure','username netops group root-lr','username netops secret N3t0ps!','router ospf 1','area 0','interface TenGigE0/0/0/12','root','interface TenGigE0/0/0/12','ipv4 address 10.55.0.1/30','no shutdown','commit','end'],rt);
 assert.deepEqual(xrCfg.errors,[]);
 assert.equal(xrCfg.b.devices[0].net?.ospf?.networks.length,1);
 assert.match(show(xrCfg.b,'xr','show ospf interface',rt),/TenGigE0\/0\/0\/12[\s\S]*Area 0/);
 assert.match(show(xrCfg.b,'xr','show running-config username',rt),/username netops/);

 // 3. Polatis 7000n OCS: live Layer-0 optical cross-connect passes packets when connected and drops when disconnected
 let ob=board([dev('router','r1','R1','c8300-2n2s-4t2x',{optics:{Fo1:'LR-10'} as never}),dev('router','ocs','OCS','polatis-7000n',{optics:{Fo1:'LR-10',Fo2:'LR-10'} as never}),dev('router','r2','R2','c8300-2n2s-4t2x',{optics:{Fo1:'LR-10'} as never})]);
 ob=link(ob,'r1','Te0/0/4','ocs','OPT-1');ob=link(ob,'ocs','OPT-2','r2','Te0/0/4');
 ob=cli(ob,'r1',['enable','configure terminal','interface Te0/0/4','ip address 10.77.0.1 255.255.255.252','no shutdown','end'],rt).b;
 ob=cli(ob,'r2',['enable','configure terminal','interface Te0/0/4','ip address 10.77.0.2 255.255.255.252','no shutdown','end'],rt).b;
 assert.equal(rt.ping(ob,'r1','10.77.0.2',{count:2}).ok,false,'unmapped OPT-1 / OPT-2 passes no light');
 ob=cli(ob,'ocs',['connect OPT-1 OPT-2'],rt).b;
 rt.ping(ob,'r1','10.77.0.2',{count:1});
 assert.equal(rt.ping(ob,'r1','10.77.0.2',{count:2}).ok,true,'Polatis `connect OPT-1 OPT-2` completes Layer-0 optical circuit');
 assert.match(show(ob,'ocs','show port-power',rt),/OPT-2[\s\S]*OPT-1/);
 ob=cli(ob,'ocs',['disconnect OPT-1'],rt).b;
 assert.equal(rt.ping(ob,'r1','10.77.0.2',{count:2}).ok,false,'Polatis `disconnect OPT-1` opens optical circuit');

 // 4. Waveserver 5 combineIntents (no `config`/`exit` wrapper) + save; 6500 RLS Express-1 trunk vs DWDM-1 add/drop
 const ws=dev('router','ws','WS','ciena-waveserver-5');
 const comb=combineIntents(ws,[{intent:'hostname',params:{hostname:'WS-NEW'}},{intent:'save'}]);
 assert.ok(!comb.lines.includes('config')&&!comb.lines.includes('exit'),comb.lines.join(' | '));
 const wsb=cli(board([ws]),'ws',comb.lines,rt);assert.deepEqual(wsb.errors,[]);assert.equal(wsb.b.devices[0].net?.saved,true);
 const rlsOut=show(board([dev('router','rls','RLS','ciena-rls')]),'rls','show optical-power',rt);
 assert.match(rlsOut,/DWDM-1\s*\|\s*C\/L-Band Add\/Drop/);assert.match(rlsOut,/Express-1\s*\|\s*ROADM Optical Trunk/);

 // 5. SRX1500 order-independent security nat + host-inbound-traffic; PTX10008 Junos Evolved `-EVO`
 let jb=board([dev('firewall','srx','SRX','srx1500')]);
 const jr=cli(jb,'srx',['configure','set security nat source rule-set PAT from zone trust','set security nat source rule-set PAT to zone untrust','set security nat source rule-set PAT rule r1 match source-address 0.0.0.0/0','set security nat source rule-set PAT rule r1 then source-nat interface',
  'set security zones security-zone trust host-inbound-traffic system-services all','set security zones security-zone trust interfaces ge-0/0/0.0','set security zones security-zone untrust interfaces ge-0/0/1.0','commit and-quit'],rt);
 assert.deepEqual(jr.errors,[]);
 assert.match(show(jr.b,'srx','show security nat source rule all',rt),/source NAT rule: PAT[\s\S]*ge-0\/0\/1\.0/);
 assert.match(show(board([dev('router','ptx','PTX','ptx10008')]),'ptx','show version',rt),/EVO[\s\S]*Linux Kernel/);

 // 6. ZPE Nodegrid `cd /settings/devices/` -> `show` and unplugged `connect ttyS2`
 const ngb=board([dev('server','ng','NG1','zpe-nodegrid-t48r')]);
 let ngs=runLiveCli(ngb,'ng',consoleStartCli(ngb.devices[0]),'cd /settings/devices/',rt);
 assert.match(runLiveCli(ngs.board,'ng',ngs.session,'show',rt).output,/connected_console/);
 ngs=runLiveCli(ngb,'ng',consoleStartCli(ngb.devices[0]),'connect ttyS2',rt);
 assert.equal(cliPrompt(ngb.devices[0],ngs.session),'');
 assert.doesNotMatch(runLiveCli(ngs.board,'ng',ngs.session,'',rt).output,/device removed/);

 // 7. Depot families, Build Guide CLI support, USW-Flex-2.5G-8-PoE, FS-148F-POE 24 PoE ports, G5 camera boot/status
 const fams=new Set(vendorDepot().map(i=>i.family));
 for(const f of ['sonic','iosxr','ciena','nodegrid','opengear'])assert.ok(fams.has(f as never),`vendorDepot missing ${f}`);
 const dcPlan=planNetwork({...defaultRequest('data-center'),vendor:'meta-ocp',racks:2});
 assert.ok(dcPlan.board.devices.filter(d=>d.kind==='switch').every(d=>configurableByCli(d)));
 const dcGuide=buildGuide(dcPlan.board);
 assert.ok(!dcGuide.some(s=>/Adopt .* in its management app/i.test(s.title)),'SONiC switches are CLI-configured, not adopted');
 const u25=dev('switch','u','U','usw-flex-2.5g-8-poe');
 assert.equal(poeBudget(u25),76);assert.equal(powerProfile(u25).feed,'adapter');
 const fsPoe=show(board([dev('switch','fs','FS','fs-148f-poe')]),'fs','diagnose switch physical-ports poe summary',rt);
 assert.match(fsPoe,/port24\b/);assert.doesNotMatch(fsPoe,/port25\b/);
 const cam=dev('workstation','cam','CAM-1','g5-bullet');
 assert.doesNotMatch(bootLog(cam).join('\n'),/Dell BIOS|Windows 11/);
 assert.match(runHostSession(board([cam]),rt,'cam',{},'status').output,/Camera Network Interface/);
 assert.deepEqual(nextCommands(board([cam]),'cam',consoleStartCli(cam)),[]);
 // Round-2 regressions: vtysh completion ("conf" -> "configure "), UNVR nextCommands (no iwconfig), Polatis bidirectional In-Service
 const {autocompleteCli}=await import('../src/manage.ts');
 const vtyS=runLiveCli(sb,'w',consoleStartCli(sb.devices[0]),'vtysh',rt).session;
 assert.equal(autocompleteCli(sb.devices[0],vtyS,'conf'),'configure ');
 const unvr=dev('server','nvr','NVR-1','unvr');
 assert.ok(!nextCommands(board([unvr]),'nvr',consoleStartCli(unvr)).some(c=>/iwconfig|wlanconfig/.test(c.cmd)));
 // Round-3 regressions: Junos combined `unit <v> vlan-id <v> family inet address ...` + DHCP range low/high round-trip across commits
 let srxB=board([dev('firewall','fw','SRX-EDGE','srx1500')]);
 const srxR=cli(srxB,'fw',['configure','set interfaces ge-0/0/0 vlan-tagging','set interfaces ge-0/0/0 unit 10 vlan-id 10 family inet address 10.1.10.1/24',
  'set access address-assignment pool LAN family inet network 10.1.10.0/24','set access address-assignment pool LAN family inet range R1 low 10.1.10.21','set access address-assignment pool LAN family inet range R1 high 10.1.10.254','set access address-assignment pool LAN family inet dhcp-attributes router 10.1.10.1','commit',
  'set system host-name SRX-EDGE-2','commit and-quit'],rt);
 assert.deepEqual(srxR.errors,[]);
 assert.equal(srxR.b.devices[0].net?.ifaces?.Cu1?.sub?.['10']?.ip,'10.1.10.1');
 const excl=srxR.b.devices[0].net?.dhcpPools?.[0]?.excluded??[];
 assert.ok(excl.includes('10.1.10.1')&&excl.includes('10.1.10.20'),`excluded preserved across commits: ${excl.join(',')}`);
});
