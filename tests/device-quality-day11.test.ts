/* Day-11 device-quality run (2026-12-28, America/Denver): UniFi gateways and switches.
   One test per fixed fact; every corrected value below is from a vendor source opened during the run
   (techspecs.ui.com pages for udm-pro, udm-pro-max, ucg-ultra, ucg-max, udr7, ux7, usw-pro-24-poe,
   usw-pro-max-24-poe, usw-pro-max-48-poe and usw-flex-2.5g-8-poe; the Ubiquiti store spec table for
   usw-enterprise-24-poe; the dl.ubnt.com datasheet PDF for usw-pro-aggregation; the dl.ui.com datasheet
   PDF for usw-lite-16-poe; the vendor datasheet via reseller mirror for usw-lite-8-poe). */
import assert from 'node:assert/strict';
import test from 'node:test';
import {make,blank as live,ports,type Device} from '../src/board.ts';
import {panelSpec} from '../src/panels.ts';
import {groupForDate} from '../src/deviceRotation.ts';
import {faceplateCounts,SPECS} from '../src/specs/index.ts';
import {applianceModels} from '../src/references.ts';
const refSrc=(k:string)=>Object.values(applianceModels).flat().find(m=>m.key===k)?.source;
import {LAYOUT_REV} from '../src/boardMigrate.ts';
import {initialCli,runLiveCli} from '../src/manage.ts';

const sw=(modelKey:string)=>({...make('switch',0),id:'dut',name:'DUT',modelKey}) as Device;
const rt=(modelKey:string)=>({...make('router',0),id:'dut',name:'DUT',modelKey}) as Device;
const spec=(k:string)=>SPECS[k];
const jacks=(d:Device)=>panelSpec(d).jacks;
const src=(k:string)=>(spec(k).source??{}) as {title?:string;url?:string};

test('2026-12-28 (Denver) is day 11: the unifi-gateways-switches group',()=>{
 assert.equal(groupForDate('2026-12-28').group.id,'unifi-gateways-switches');
 for(const d of ['udm-pro','udm-pro-max','ucg-ultra','ucg-max','udr7','ux7','usw-pro-24-poe','usw-pro-max-24-poe','usw-pro-max-48-poe','usw-enterprise-24-poe','usw-pro-aggregation','usw-flex-2.5g-8-poe','usw-lite-8-poe','usw-lite-16-poe'])
  assert.ok(groupForDate('2026-12-28').group.devices.includes(d),d);
});

test('LAYOUT_REV stays 7: no port count, order, connector or RU changed',()=>{assert.equal(LAYOUT_REV,7);});

// ── UDM-Pro: 33 W max draw, MAC 4000, citation lives under /switching/ ──
test('udm-pro draws 33 W max on its 50 W PSU and learns 4000 MACs (was max 50)',()=>{
 const s=spec('udm-pro');
 assert.equal(s.powerW?.max,33);
 assert.deepEqual(s.psu?.options,[{watts:50,type:'AC'}]);
 assert.equal(s.macEntries,4000);
});
test('udm-pro citation is the live tech-specs page, mirrored in references',()=>{
 assert.equal(src('udm-pro').url,'https://techspecs.ui.com/unifi/switching/udm-pro');
 assert.equal(refSrc('udm-pro'),'https://techspecs.ui.com/unifi/switching/udm-pro');
});

// ── UDM-Pro-Max: the 100 W internal PSU and 32 GB eMMC were missing ──
test('udm-pro-max names its 100 W internal PSU with USP-RPS backup and 32 GB eMMC',()=>{
 const s=spec('udm-pro-max');
 assert.deepEqual(s.psu?.options,[{watts:100,type:'AC'}]);
 assert.equal(s.psu?.redundancy,'USP-RPS DC backup');
 assert.equal(s.flashGB,32);
 assert.match(s.notes?.join(' ')??'',/128 GB SSD/);
});

// ── UCG-Ultra: 16 GB onboard storage was missing; citation lives under /other/ ──
test('ucg-ultra names 16 GB onboard storage and cites the live page',()=>{
 assert.equal(spec('ucg-ultra').flashGB,16);
 assert.equal(src('ucg-ultra').url,'https://techspecs.ui.com/unifi/other/ucg-ultra');
 assert.equal(refSrc('ucg-ultra'),'https://techspecs.ui.com/unifi/other/ucg-ultra');
});

// ── UDR7: plain-PoE (af) port, power, memory and citation ──
test('udr7 PoE-out is 802.3af 15.4 W on the third RJ45 (was 802.3at on the fourth)',()=>{
 const s=spec('udr7');
 assert.deepEqual(s.ports?.map(p=>[p.count,p.connector,p.role]),[[2,'RJ45','LAN'],[1,'RJ45','LAN (PoE out, 15.4 W)'],[1,'RJ45','WAN'],[1,'SFP+','WAN']]);
 assert.equal(s.ports?.[1].poe,'802.3af');
 assert.equal(s.powerW?.max,26);
 assert.deepEqual(s.psu?.options,[{watts:50,type:'AC'}]);
 assert.equal(s.dramGB,3);
 assert.equal(src('udr7').url,'https://techspecs.ui.com/unifi/wifi/udr7');
 assert.equal(refSrc('udr7'),'https://techspecs.ui.com/unifi/wifi/udr7');
});
test('udr7 faceplate agrees: PoE on port 3, WAN on port 4, SFP+ WAN2 on port 5',()=>{
 const j=jacks(rt('udr7'));
 assert.match(j[2].label??'',/PoE out 15\.4 W \(802\.3af\)/);
 assert.match(j[3].label??'',/Port 4 \(WAN/);
 assert.match(j[4].label??'',/Port 5 \(WAN 2, 10G SFP\+\)/);
});

// ── UX7: 3 GB memory was missing; citation lives under /wifi/ ──
test('ux7 names 3 GB memory and cites the live page',()=>{
 assert.equal(spec('ux7').dramGB,3);
 assert.equal(src('ux7').url,'https://techspecs.ui.com/unifi/wifi/ux7');
 assert.equal(refSrc('ux7'),'https://techspecs.ui.com/unifi/wifi/ux7');
});

// ── Pro Max 48: the faceplate called every 1G port PoE+ and every 2.5G port PoE++ ──
test('usw-pro-max-48-poe faceplate splits PoE+/PoE++ per the vendor group order',()=>{
 const j=jacks(sw('usw-pro-max-48-poe'));
 const lab=(n:number)=>j.find(x=>(x.label??'').startsWith(`Port ${n} `))?.label??'';
 assert.match(lab(1),/GbE PoE\+ 32 W/);assert.match(lab(24),/GbE PoE\+ 32 W/);
 assert.match(lab(25),/GbE PoE\+\+ 64 W/);assert.match(lab(32),/GbE PoE\+\+ 64 W/);
 assert.match(lab(33),/2\.5 GbE PoE\+ 32 W/);assert.match(lab(40),/2\.5 GbE PoE\+ 32 W/);
 assert.match(lab(41),/2\.5 GbE PoE\+\+ 64 W/);assert.match(lab(48),/2\.5 GbE PoE\+\+ 64 W/);
 assert.equal(j.filter(x=>/2\.5 GbE/.test(x.label??'')).length,16);
});
test('usw-pro-max-48-poe spec and faceplate agree on port counts',()=>{
 const {spec:sc,panel}=faceplateCounts(sw('usw-pro-max-48-poe'));
 assert.equal(panel.RJ45,sc.RJ45);assert.equal(panel.SFP,sc.SFP ?? panel.SFP);
 assert.equal(sc.RJ45,48);
});

// ── Enterprise 24: the faceplate drew the 2.5G block backwards (spec: 1G first) ──
test('usw-enterprise-24-poe faceplate draws 1–12 GbE and 13–24 2.5GbE like the spec order',()=>{
 const j=jacks(sw('usw-enterprise-24-poe'));
 const lab=(n:number)=>j.find(x=>(x.label??'').startsWith(`Port ${n} `))?.label??'';
 assert.match(lab(1),/GbE PoE\+/);assert.doesNotMatch(lab(1),/2\.5/);
 assert.match(lab(12),/GbE PoE\+/);assert.doesNotMatch(lab(12),/2\.5/);
 assert.match(lab(13),/2\.5 GbE/);assert.match(lab(24),/2\.5 GbE/);
 const s=spec('usw-enterprise-24-poe');
 assert.deepEqual(s.ports?.map(p=>[p.count,p.connector]),[[12,'RJ45'],[12,'RJ45'],[2,'SFP+']]);
});
test('usw-enterprise-24-poe cites the vendor store spec table, mirrored in references',()=>{
 assert.equal(src('usw-enterprise-24-poe').url,'https://store.ui.com/us/en/products/usw-enterprise-24-poe');
 assert.equal(refSrc('usw-enterprise-24-poe'),'https://store.ui.com/us/en/products/usw-enterprise-24-poe');
});

// ── Pro Max 24: per-port PoE+ is 32 W, not 30 W ──
test('usw-pro-max-24-poe faceplate says PoE+ 32 W (was 30 W)',()=>{
 const j=jacks(sw('usw-pro-max-24-poe'));
 assert.ok(j.some(x=>/PoE\+ 32 W/.test(x.label??'')));
 assert.ok(!j.some(x=>/PoE\+ 30 W/.test(x.label??'')));
});

// ── Aggregation: citation is the vendor datasheet PDF ──
test('usw-pro-aggregation cites the vendor datasheet PDF, mirrored in references',()=>{
 assert.equal(src('usw-pro-aggregation').url,'https://dl.ubnt.com/ds/usw-pro-aggregation_ds.pdf');
 assert.equal(refSrc('usw-pro-aggregation'),'https://dl.ubnt.com/ds/usw-pro-aggregation_ds.pdf');
 const s=spec('usw-pro-aggregation');
 assert.deepEqual(s.ports?.map(p=>[p.count,p.connector]),[[28,'SFP+'],[4,'SFP28']]);
 assert.equal(s.switchingCapacityGbps,760);assert.equal(s.bufferMB,4);assert.equal(s.macEntries,32000);
});

// ── Lite 8/16: buffer/MAC/ACL/VLAN are not in the vendor datasheets, marked approx ──
test('usw-lite-8-poe cites a reseller mirror of its datasheet and marks unverified figures approx',()=>{
 assert.ok((src('usw-lite-8-poe').url??'').length>0);
 assert.equal(refSrc('usw-lite-8-poe'),src('usw-lite-8-poe').url);
 for(const f of ['bufferMB','macEntries','aclEntries','vlansMax'])assert.ok((spec('usw-lite-8-poe').approx??[]).includes(f),f);
 assert.equal(spec('usw-lite-8-poe').poeBudgetW?.[1],52);
});
test('usw-lite-16-poe cites the vendor datasheet PDF and marks unverified figures approx',()=>{
 assert.equal(src('usw-lite-16-poe').url,'https://dl.ui.com/ds/usw-lite-16-poe.pdf');
 assert.equal(refSrc('usw-lite-16-poe'),'https://dl.ui.com/ds/usw-lite-16-poe.pdf');
 for(const f of ['bufferMB','macEntries','aclEntries','vlansMax'])assert.ok((spec('usw-lite-16-poe').approx??[]).includes(f),f);
 assert.equal(spec('usw-lite-16-poe').poeBudgetW?.[1],45);
});

// ── Rear power faces name USP-RPS per the tech-specs power method ──
test('udm-pro and udm-pro-max rear faces name the USP-RPS DC input (was USP Connect / Power Backup wording)',()=>{
 for(const k of ['udm-pro','udm-pro-max']){
  const rear=panelSpec({...make('router',0),id:'dut',name:'DUT',modelKey:k} as Device,{side:'rear'});
  assert.ok(rear.jacks.some(j=>/USP-RPS DC input/.test(j.label??'')),k);
  assert.ok(!rear.jacks.some(j=>/USP Connect/.test(j.label??'')),k);
 }
});

// ── Names everywhere: spec and faceplate agree on every day-11 unit ──
test('every day-11 spec agrees with its faceplate on RJ45 and SFP counts',()=>{
 for(const k of ['udm-pro','udm-pro-max','ucg-ultra','ucg-max','udr7','ux7','usw-pro-24-poe','usw-pro-max-24-poe','usw-pro-max-48-poe','usw-enterprise-24-poe','usw-pro-aggregation','usw-flex-2.5g-8-poe','usw-lite-8-poe','usw-lite-16-poe']){
  const d=k==='udm-pro'||k==='udm-pro-max'||k==='ucg-ultra'||k==='ucg-max'||k==='udr7'||k==='ux7'?rt(k):sw(k);
  const {spec:sc,panel}=faceplateCounts(d);
  assert.equal(panel.RJ45??0,sc.RJ45??0,k);
  for(const c of ['SFP+','SFP28'])assert.equal(panel[c]??0,sc[c]??0,k+' '+c);
 }
});

// ── CLI: the Pro Max 48 lists all 52 ports ──
test('usw-pro-max-48-poe swctrl port show lists 48 copper + 4 SFP ports',()=>{
 const b={...live(),devices:[sw('usw-pro-max-48-poe')]};
 const l=runLiveCli(b,'dut',initialCli,'swctrl port show');
 assert.equal(l.output.split('\n').length-1,ports(b.devices[0]).length);
 assert.equal(ports(b.devices[0]).length,52);
});
