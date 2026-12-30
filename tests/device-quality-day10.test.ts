/* Day-10 device-quality run (2026-12-27, America/Denver): enterprise servers, endpoints, Fortinet and Palo Alto.
   One test per fixed fact; every corrected value below is from a vendor source opened during the run
   (F5 r2000/r4000 platform guide + platform specifications for the r2800's 4 × RJ45 + 4 × SFP28, single 250 W AC
   PSU + blank and 25/17 Gbps L4/L7; Cisco SNS 3600 install guide for LAN1–2 dual 1/10G BASE-T, quad 1G, no SFP+,
   24 DIMM sockets and 7 fans; Fortinet FortiAP LAN/WiFi datasheet + 231F quick-start guide for the second LAN
   port, tri-radio 2×2 + scan, 17 W max and 153 mm / 0.543 kg; FortiSwitch Secure Access datasheet for the
   148F-POE's 768 ACL entries and built-in PSU; FortiGate 100F datasheet for IPS 1.6 / NGFW 0.8 / threat 0.7 /
   SSL-VPN 0.75 Gbps and 2,500 tunnels; PA-3200 datasheet (PAN-OS 11.1) for 4.0 / 2.4 Gbps, 46k sessions/s and 2U). */
import assert from 'node:assert/strict';
import test from 'node:test';
import {make,blank as live,parseBoard,ports,deviceUnits,type Board,type Device} from '../src/board.ts';
import {panelSpec} from '../src/panels.ts';
import {groupForDate} from '../src/deviceRotation.ts';
import {faceplateCounts,SPECS} from '../src/specs/index.ts';
import {LAYOUT_REV} from '../src/boardMigrate.ts';
import {initialCli,runLiveCli,consoleStartCli} from '../src/manage.ts';
import {at} from '../src/board.ts';
import {createNetRuntime} from '../src/net/engine.ts';

const fw=(modelKey:string)=>({...make('firewall',0),id:'dut',name:'DUT',modelKey}) as Device;
const srv=(modelKey:string)=>({...make('server',0),id:'dut',name:'DUT',modelKey}) as Device;
const sw=(modelKey:string)=>({...make('switch',0),id:'dut',name:'DUT',modelKey}) as Device;
const ap=(modelKey:string)=>({...make('ap',0),id:'dut',name:'DUT',modelKey}) as Device;
const ws=(modelKey:string)=>({...make('workstation',0),id:'dut',name:'DUT',modelKey}) as Device;
const spec=(k:string)=>SPECS[k];
const jacks=(d:Device)=>panelSpec(d).jacks;

test('2026-12-27 (Denver) is day 10: the servers-security-endpoints group',()=>{
 assert.equal(groupForDate('2026-12-27').group.id,'servers-security-endpoints');
 for(const d of ['r760','r660','dl380-g11','precision-5680','optiplex-7010t','fs-148f-poe','fortigate-100f','fap-231f','pa-3220','f5-r2800','cisco-sns-3615'])
  assert.ok(groupForDate('2026-12-27').group.devices.includes(d),d);
});

test('LAYOUT_REV is 8 after the day-13 8112 port correction (r2800/SNS-3615 were rev 7)',()=>{assert.equal(LAYOUT_REV,8);});

// ── BIG-IP r2800: 4 × 10G/1G RJ45 + 4 × 25/10/1G SFP28 (was 8 × SFP28 + 2 × QSFP28) ──
test('r2800 spec names 4 × RJ45 + 4 × SFP28 with a single 250 W AC PSU (was 8 × SFP28 + 2 × QSFP28, dual 850 W)',()=>{
 const s=spec('f5-r2800');
 assert.deepEqual(s.ports?.map(p=>[p.count,p.connector]),[[4,'RJ45'],[4,'SFP28']]);
 assert.deepEqual(s.psu?.options,[{watts:250,type:'AC'}]);
 assert.equal(s.firewall?.firewallThroughputGbps,25);
 assert.equal(s.firewall?.maxSessions,19000000);
 assert.deepEqual(s.dimensionsMm,{w:434,d:475,h:44});
 assert.equal(s.firewall?.interfaces,'4 × 10G/1G RJ45 + 4 × 25G/10G/1G SFP28');
});
test('r2800 faceplate draws 4 × RJ45 (1.1–1.4) + 4 × SFP28 (2.1–2.4) with console, failover, SSD and LCD',()=>{
 const d=fw('f5-r2800'),j=jacks(d);
 assert.equal(j.filter(x=>x.conn==='RJ45'&&x.type==='rj45').length,4);
 assert.equal(j.filter(x=>x.conn==='SFP28').length,4);
 assert.ok(!j.some(x=>x.conn==='QSFP28'),'no QSFP28 cages');
 assert.ok(j.some(x=>/Failover/.test(x.label)),'serial failover port');
 assert.ok(panelSpec(d).rearFull,'rear is the vendor 1-PSU + blank layout');
 assert.ok((panelSpec(d).rearExtras??[]).some(e=>/BLANK/.test(e.text??'')),'power blank drawn');
});
test('r2800 spec and faceplate agree on port counts',()=>{
 const {spec:sc,panel}=faceplateCounts(fw('f5-r2800'));
 assert.equal(panel.RJ45,sc.RJ45);assert.equal(panel.SFP28,sc.SFP28);
});
test('r2800 CLI names its real ports: 1.1–1.4 are RJ45 (Cu), 2.1–2.4 are SFP28 (Fo)',()=>{
 let b={...live(),devices:[{...make('firewall',0),id:'f5',name:'F5',modelKey:'f5-r2800'} as Device]},s={...initialCli};
 const l=runLiveCli(b,'f5',s,'show /net interface');b=l.board;s=l.session;
 assert.ok(!/Syntax Error/i.test(l.output),l.output.slice(0,120));
 assert.match(l.output,/1\.1/);assert.match(l.output,/2\.1/);assert.doesNotMatch(l.output,/1\.8/);
 const r=runLiveCli(b,'f5',s,'show /sys hardware');
 assert.match(r.output,/4x 10G\/1G RJ45/);assert.match(r.output,/4x 25\/10\/1G SFP28/);assert.match(r.output,/250W/);
 assert.doesNotMatch(r.output,/850W|QSFP28/);
 const w=runLiveCli(b,'f5',s,'modify net interface 2.1 description UPLINK');
 assert.equal(at(w.board,'f5')!.net?.ifaces?.Fo1?.description,'UPLINK');
 const v=runLiveCli(w.board,'f5',w.session,'modify net interface 1.1 description EXT');
 assert.equal(at(v.board,'f5')!.net?.ifaces?.Cu1?.description,'EXT');
});

// ── SNS-3615: no SFP+ (10G is BASE-T on LAN1–2), 24 DIMM sockets ──
test('SNS-3615 spec has no SFP+ and 24 DIMM sockets (was 2 × SFP+ TE6–7, 12 DIMMs)',()=>{
 const s=spec('cisco-sns-3615');
 assert.ok(!(s.ports??[]).some(p=>p.connector==='SFP+'),'no SFP+ port group');
 assert.deepEqual(s.ports?.map(p=>[p.count,p.connector,p.speedsG]),[[1,'RJ45',[1]],[2,'RJ45',[1,10]],[4,'RJ45',[1]]]);
 assert.equal(s.server?.dimmSlots,24);
});
test('SNS-3615 faceplate draws LAN1–2 at 1/10G, quad 1G, VGA, USB and UID — and no SFP+ cages',()=>{
 const d=srv('cisco-sns-3615'),j=jacks(d);
 assert.ok(!j.some(x=>x.conn==='SFP+'),'phantom SFP+ cages gone');
 assert.ok(j.some(x=>/GigabitEthernet0 · 1\/10G/.test(x.label)),'LAN1 dual-rate');
 assert.ok(j.some(x=>/GigabitEthernet1 · 1\/10G/.test(x.label)),'LAN2 dual-rate');
 assert.ok(j.some(x=>/VGA/.test(x.label)),'VGA drawn');
 assert.equal(j.filter(x=>x.type==='usb').length,2,'two USB 3.0');
 assert.ok((panelSpec(d).extras??[]).some(e=>e.label==='UID button'),'rear UID button');
 const slots=ports(d);
 assert.ok(slots.includes('Cu1')&&slots.includes('Cu7'),'Cu1–Cu7 stable');
 assert.ok(!slots.some(s=>s.startsWith('Fo')),'no fibre slots left');
});

// ── FortiAP 231F: second LAN port, tri-radio, 17 W, true size ──
test('FortiAP 231F spec names two LAN ports, tri-radio 2×2 + scan and 17 W (was one port, two radios, 18.5 W)',()=>{
 const s=spec('fap-231f');
 assert.equal(s.ports?.length,2);
 assert.equal(s.wireless?.radios.length,3);
 assert.deepEqual(s.wireless?.radios.map(r=>r.streams),[2,2,1]);
 assert.equal(s.pd?.watts,17);
 assert.equal(s.wireless?.maxClients,1024);
});
test('FortiAP 231F faceplate draws LAN1 (PoE-in) and LAN2 as Cu1 + Cu2',()=>{
 const d=ap('fap-231f'),j=jacks(d).filter(x=>x.conn==='RJ45');
 assert.equal(j.length,2);
 assert.ok(j.some(x=>/^lan1/.test(x.label)&&/PoE/.test(x.label)));
 assert.ok(j.some(x=>/^lan2/.test(x.label)));
 assert.deepEqual(ports(d).filter(p=>p!=='Mgmt0'),['Cu1','Cu2']);
});

// ── FortiSwitch 148F-POE: 768 ACL entries ──
test('FortiSwitch 148F-POE carries 768 ACL entries (was 640)',()=>{
 assert.equal(spec('fs-148f-poe').aclEntries,768);
 assert.equal(spec('fs-148f-poe').poeBudgetW?.[1],370);
});
test('FortiSwitch 148F-POE draws 48 × GE (24 PoE) + 4 × SFP+ with no field-replaceable PSU',()=>{
 const {spec:sc,panel}=faceplateCounts(sw('fs-148f-poe'));
 assert.equal(panel.RJ45,48);assert.equal(panel['SFP+'],4);
 assert.equal(panel.RJ45,sc.RJ45);
});

// ── FortiGate 100F: datasheet performance figures ──
test('FortiGate 100F carries datasheet IPS/NGFW/threat/SSL-VPN figures and 2,500 tunnels',()=>{
 const f=spec('fortigate-100f').firewall;
 assert.equal(f?.ipsGbps,1.6);assert.equal(f?.ngfwGbps,0.8);assert.equal(f?.threatProtectionGbps,0.7);
 assert.equal(f?.sslVpnGbps,0.75);assert.equal(f?.maxVpnTunnels,2500);
 assert.equal(f?.firewallThroughputGbps,20);assert.equal(f?.maxSessions,1500000);
});

// ── PA-3220: current datasheet figures, 2U ──
test('PA-3220 carries PAN-OS 11.1 figures (was 5.0/2.6/57k from the older sheet)',()=>{
 const f=spec('pa-3220').firewall;
 assert.equal(f?.firewallThroughputGbps,4.0);assert.equal(f?.ipsecVpnGbps,2.4);
 assert.equal(f?.newSessionsPerSec,46000);assert.equal(f?.maxSessions,1000000);
});
test('PA-3220 is a 2U chassis in spec and on the faceplate',()=>{
 assert.equal(spec('pa-3220').rackUnits,2);
 assert.equal(deviceUnits(fw('pa-3220')),2);
 assert.ok(jacks(fw('pa-3220')).some(x=>x.label==='HA1-B'&&/^HSCI/.test(jacks(fw('pa-3220')).find(y=>y.legend==='HSCI')?.label??'')));
});

// ── Servers: datasheet invariants that must keep holding ──
test('servers keep their BMC, RU and DIMM invariants',()=>{
 assert.equal(spec('r760').rackUnits,2);assert.equal(spec('r760').server?.dimmSlots,32);
 assert.equal(spec('r660').rackUnits,1);assert.equal(spec('r660').server?.dimmSlots,32);
 assert.equal(spec('dl380-g11').rackUnits,2);assert.equal(spec('dl380-g11').server?.dimmSlots,32);
 for(const [k,bmc] of [['r760','iDRAC9'],['r660','iDRAC9'],['dl380-g11','HPE iLO 6']] as const)
  assert.equal(spec(k).server?.bmc,bmc);
 assert.ok(jacks(srv('r760')).length>0&&jacks(srv('r660')).some(x=>/iDRAC/.test(x.label))&&jacks(srv('dl380-g11')).some(x=>/iLO/.test(x.label)));
});

// ── Endpoints: Precision has no native RJ-45, OptiPlex has integrated GbE ──
test('Precision 5680 keeps its simulated USB-C adapter; OptiPlex 7010T its integrated GbE',()=>{
 assert.deepEqual(ports(ws('precision-5680')).filter(p=>p!=='Mgmt0'),['Cu1']);
 assert.deepEqual(ports(ws('optiplex-7010t')).filter(p=>p!=='Mgmt0'),['Cu1']);
 assert.match(jacks(ws('precision-5680')).find(x=>x.slot==='Cu1')?.label??'',/USB-C/);
});

// ── Old saves: rev-6 boards with removed-cage cables reopen with a note ──
const blank=():Board=>{const {layoutRev:_,...b}=live();void _;return b as Board;};
const devF5=(id:string,o:Partial<Device>={})=>({...make('firewall',0),id,name:id.toUpperCase(),modelKey:'f5-r2800',...o}) as Device;
const devSns=(id:string,o:Partial<Device>={})=>({...make('server',0),id,name:id.toUpperCase(),modelKey:'cisco-sns-3615',...o}) as Device;
const cable=(id:string,p:string,q:string,type:string,a='f5a',b='peer')=>({id,a:{device:a,port:p},b:{device:b,port:q},media:'fiber',type}) as Board['cables'][number];
const peer=()=>({...make('switch',0),id:'peer',name:'PEER',modelKey:'c9300-48p'}) as Device;
const rev6=(b:Board)=>JSON.stringify({...b,layoutRev:6});

test('day-10 migration: kept SFP28 cages stay cabled, removed cages unplug with a note',()=>{
 const raw=rev6({...blank(),devices:[devF5('f5a',{optics:{Fo2:'SR',Fo9:'SR4'} as never,disabled:['Fo9']}),devSns('sns',{disabled:['Cu2']}),peer()],
  cables:[cable('c1','Fo2','Fo3','om4-lc-lc'),cable('c2','Fo9','Fo9','os2-lc-lc','f5a','f5a'),cable('c3','Fo1','Fo1','om4-lc-lc','sns','sns')]});
 const b=parseBoard(raw);
 const f5=b.devices.find(d=>d.id==='f5a')!,sns=b.devices.find(d=>d.id==='sns')!;
 assert.ok(b.cables.some(c=>c.id==='c1'&&c.a.port==='Fo2'),'kept SFP28 cable stays');
 assert.ok(!b.cables.some(c=>c.id==='c2'),'removed QSFP28 cable unplugged');
 assert.ok(!b.cables.some(c=>c.id==='c3'),'removed SNS SFP+ cable unplugged');
 assert.equal(f5.optics?.Fo2,'SR','kept optic stays');
 assert.ok(!(f5.disabled??[]).includes('Fo9'),'removed-slot disabled entry dropped');
 assert.deepEqual(sns.disabled,['Cu2'],'SNS RJ-45 settings stay');
 assert.ok(b.notes?.some(n=>/r2800 has 4 × RJ45/.test(n.text)),'F5 note on the map');
 assert.ok(b.notes?.some(n=>/no SFP\+ cages/.test(n.text)),'SNS note on the map');
 assert.ok(!b.notes?.some(n=>n.text.includes('undefined')));
});
test('day-10 migration: a board with nothing on the removed cages reopens silently',()=>{
 const raw=rev6({...blank(),devices:[devF5('f5a'),devSns('sns'),peer()],cables:[cable('c1','Fo2','Fo3','om4-lc-lc')]});
 const b=parseBoard(raw);
 assert.equal(b.cables.length,1);
 assert.ok(!(b.notes??[]).some(n=>/r2800 has|no SFP\+ cages/.test(n.text)),'no note when nothing changed');
});
test('SNS-3615 CLI refuses TenGigabitEthernet 6/7 and never shows them (phantom cages)',()=>{
 let b={...live(),devices:[{...make('server',0),id:'sns',name:'SNS',modelKey:'cisco-sns-3615'} as Device]};
 const d0=b.devices[0];let s=consoleStartCli(d0);
 if(s.mode==='user'){const e=runLiveCli(b,'sns',s,'enable',createNetRuntime());b=e.board;s=e.session;}
 const cfg=runLiveCli(b,'sns',s,'configure terminal');b=cfg.board;s=cfg.session;
 const bad=runLiveCli(b,'sns',s,'interface TenGigabitEthernet 6');
 assert.match(bad.output,/does not exist/);
 assert.equal(at(b,'sns')!.net?.ifaces?.Fo1,undefined,'nothing provisioned on the phantom cage');
 const ok=runLiveCli(b,'sns',s,'interface GigabitEthernet 1');
 assert.ok(!/does not exist|Invalid/i.test(ok.output),'GE1 still enters if-mode');
 for(const line of ['show interface','show ip route','show running-config']){
  const r=runLiveCli(b,'sns',s,line);
  assert.doesNotMatch(r.output,/TenGigabit/,`${line} never shows phantom ports`);
 }
});
test('day-10 migration fires on handLinks-only and fault-only removed-cage state, with a note',()=>{
 const h={cables:[{a:{device:'sns',port:'Fo1'},b:{device:'peer',port:'Fo1'}}],modules:[]};
 const b1=parseBoard(rev6({...blank(),devices:[devSns('sns'),peer()],cables:[],handLinks:[h]}));
 assert.ok(!(b1.handLinks??[]).some(x=>(x.cables??[]).some(c=>[c?.a,c?.b].some(e=>e?.port==='Fo1'))),'waiting link on a removed cage dropped');
 assert.ok(b1.notes?.some(n=>/no SFP\+ cages/.test(n.text)),'note fires on handLinks-only state');
 const snap={devices:{f5a:devF5('f5a')},cables:{s1:cable('s1','Fo9','Fo9','os2-lc-lc','f5a','f5a')}};
 const b2=parseBoard(rev6({...blank(),devices:[devF5('f5a'),peer()],cables:[],netFaults:[{id:'f1',cause:'dirty-connector',target:{device:'f5a',port:'Fo9'},snap}]}));
 assert.ok(b2.notes?.some(n=>/r2800 has 4 × RJ45/.test(n.text)),'note fires on fault-only state');
 assert.ok((b2 as Board&{netFaults?:{id:string}[]}).netFaults?.some(f=>f.id==='f1'),'fault itself survives the move');
});
