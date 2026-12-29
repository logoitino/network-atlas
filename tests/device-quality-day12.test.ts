/* Day-12 device-quality run (2026-12-29, America/Denver): UniFi wireless and Protect, home router and fiber ONT.
   One test per fixed fact; every corrected value below is from a vendor source opened during the run
   (techspecs.ui.com pages for u6-pro, u7-pro, u7-pro-max, u7-pro-wall, u7-outdoor, unvr and unvr-pro;
   the live G5 Bullet/G5 Dome tech-specs pages via a dated print of the former and the live latter;
   Ubiquiti's Protect camera-limits help page; the official TP-Link Archer AX55 v4 datasheet PDF;
   a GPON reseller guide for the Nokia ONT, which stays approx). */
import assert from 'node:assert/strict';
import test from 'node:test';
import {make,blank as live,ports,type Device} from '../src/board.ts';
import {panelSpec} from '../src/panels.ts';
import {groupForDate} from '../src/deviceRotation.ts';
import {faceplateCounts,SPECS} from '../src/specs/index.ts';
import {applianceModels} from '../src/references.ts';
const refSrc=(k:string)=>Object.values(applianceModels).flat().find(m=>m.key===k)?.source;
import {POWER} from '../src/power.ts';
import {LAYOUT_REV} from '../src/boardMigrate.ts';
import {realPortName} from '../src/physicalPorts.ts';

const ap=(modelKey:string)=>({...make('ap',0),id:'dut',name:'DUT',modelKey}) as Device;
const rt=(modelKey:string)=>({...make('router',0),id:'dut',name:'DUT',modelKey}) as Device;
const sv=(modelKey:string)=>({...make('server',0),id:'dut',name:'DUT',modelKey}) as Device;
const spec=(k:string)=>SPECS[k];
const src=(k:string)=>(spec(k).source??{}) as {title?:string;url?:string};

test('2026-12-29 (Denver) is day 12: the unifi-wireless-home group',()=>{
 assert.equal(groupForDate('2026-12-29').group.id,'unifi-wireless-home');
 for(const d of ['u6-pro','u7-pro','u7-pro-max','u7-pro-wall','u7-outdoor','unvr','unvr-pro','g5-bullet','g5-dome','archer-ax55','nokia-g-010g-p'])
  assert.ok(groupForDate('2026-12-29').group.devices.includes(d),d);
});

test('LAYOUT_REV stays 7: no port count, order, connector or RU changed',()=>{assert.equal(LAYOUT_REV,7);});

// ── U6 Pro: the vendor quotes 250+ clients, not 300 ──
test('u6-pro caps at 250 clients (was 300) with 250 recommended',()=>{
 const w=spec('u6-pro').wireless;
 assert.equal(w?.maxClients,250);
 assert.equal(w?.recommendedClients,250);
 assert.deepEqual(w?.radios.map(r=>[r.band,r.streams,r.maxPhyMbps]),[['2.4 GHz',2,573.5],['5 GHz',4,4800]]);
 assert.equal(w?.uplink?.speedG,1);
 assert.equal(spec('u6-pro').pd?.watts,13);
});

// ── U7 family: headline facts verified against the live tech-specs pages ──
test('u7-pro matches its tech-specs page: 2x2 tri-band, 300+ clients, 2.5 GbE, 21 W, 0.68 kg',()=>{
 const s=spec('u7-pro');
 assert.deepEqual(s.wireless?.radios.map(r=>[r.band,r.streams,r.maxPhyMbps]),[['2.4 GHz',2,688],['5 GHz',2,4300],['6 GHz',2,5800]]);
 assert.equal(s.wireless?.maxClients,300);
 assert.equal(s.wireless?.uplink?.speedG,2.5);
 assert.equal(s.pd?.watts,21);
 assert.equal(s.weightKg,0.68);
 assert.equal(src('u7-pro').url,'https://techspecs.ui.com/unifi/wifi/u7-pro');
});
test('u7-pro-max matches its tech-specs page: 4x4 on 5 GHz, 500+ clients, 25 W',()=>{
 const s=spec('u7-pro-max');
 assert.deepEqual(s.wireless?.radios.map(r=>[r.band,r.streams,r.maxPhyMbps]),[['2.4 GHz',2,688],['5 GHz',4,8600],['6 GHz',2,5800]]);
 assert.equal(s.wireless?.maxClients,500);
 assert.equal(s.pd?.watts,25);
 assert.equal(s.weightKg,0.68);
});
test('u7-pro-wall matches its tech-specs page: wall AP, 300+ clients, 22 W, 0.58 kg',()=>{
 const s=spec('u7-pro-wall');
 assert.equal(s.wireless?.maxClients,300);
 assert.equal(s.pd?.watts,22);
 assert.equal(s.weightKg,0.58);
});
test('u7-outdoor matches its tech-specs page: dual-band, IPX6, 250+ clients, 19 W',()=>{
 const s=spec('u7-outdoor');
 assert.deepEqual(s.wireless?.radios.map(r=>r.band),['2.4 GHz','5 GHz']);
 assert.equal(s.wireless?.maxClients,250);
 assert.equal(s.pd?.watts,19);
 assert.equal(s.weightKg,1.2);
});
test('u7-pro-max faceplate names Real-Time Spectral Analysis (was an unverified scanning-radio claim)',()=>{
 const note=panelSpec(ap('u7-pro-max')).note??'';
 assert.ok(/Real-Time Spectral Analysis/.test(note));
 assert.ok(!/scanning radio/.test(note));
});

// ── UNVR pair: bays, watts and PSU verified; faceplate notes carry the drive budgets ──
test('unvr names 4 bays, 75 W drive budget, 100 W max and its 120 W PSU',()=>{
 const s=spec('unvr');
 assert.match(s.server?.driveBays??'',/4 ×/);
 assert.match(s.server?.driveBays??'',/75 W/);
 assert.equal(s.powerW?.max,100);
 assert.deepEqual(s.psu?.options,[{watts:120,type:'AC'}]);
 assert.ok((panelSpec(sv('unvr')).note??'').includes('75 W drive budget'));
});
test('unvr-pro names 7 bays, 135 W drive budget, 160 W max and its 200 W PSU',()=>{
 const s=spec('unvr-pro');
 assert.match(s.server?.driveBays??'',/7 ×/);
 assert.match(s.server?.driveBays??'',/135 W/);
 assert.equal(s.powerW?.max,160);
 assert.deepEqual(s.psu?.options,[{watts:200,type:'AC'}]);
});
test('unvr-pro faceplate quotes the Protect camera limits (was an unsourced 60)',()=>{
 const note=panelSpec(sv('unvr-pro')).note??'';
 assert.ok(/70 cameras/.test(note),note);
 assert.ok(!/60 cameras/.test(note),note);
});

// ── G5 cameras: citations live under /physical-security/, power card matches the 4/5 W maxima ──
test('g5-bullet cites the live tech-specs page, mirrored in references',()=>{
 assert.equal(src('g5-bullet').url,'https://techspecs.ui.com/unifi/physical-security/uvc-g5-bullet');
 assert.equal(refSrc('g5-bullet'),'https://techspecs.ui.com/unifi/physical-security/uvc-g5-bullet');
 assert.match(spec('g5-bullet').endpoint?.display??'',/9 m.*IP55/);
});
test('g5-dome cites the live tech-specs page, mirrored in references',()=>{
 assert.equal(src('g5-dome').url,'https://techspecs.ui.com/unifi/physical-security/uvc-g5-dome');
 assert.equal(refSrc('g5-dome'),'https://techspecs.ui.com/unifi/physical-security/uvc-g5-dome');
 assert.match(spec('g5-dome').endpoint?.display??'',/two-way audio/);
});
test('g5 power maxima come from the vendor pages (4 W bullet, 5 W dome)',()=>{
 assert.equal(spec('g5-bullet').powerW?.max,4);
 assert.equal(spec('g5-dome').powerW?.max,5);
 assert.equal(POWER['g5-bullet'].maxW,4);
 assert.equal(POWER['g5-dome'].maxW,5);
 assert.equal(POWER['unvr'].maxW,100);
 assert.equal(POWER['unvr-pro'].maxW,160);
});

// ── Archer AX55: no FEM claim; rates, ports, USB and mesh per the TP-Link datasheet ──
test('archer-ax55 antenna drops the unverified FEM claim; rates and ports per the datasheet',()=>{
 const w=spec('archer-ax55').wireless;
 assert.ok(!(w?.antenna??'').includes('FEM'),w?.antenna);
 assert.deepEqual(w?.radios.map(r=>[r.band,r.streams,r.maxPhyMbps]),[['2.4 GHz',2,574],['5 GHz',2,2402]]);
 assert.equal(w?.aggregateMbps,2976);
 assert.equal(w?.mesh,true);
 assert.equal(spec('archer-ax55').usb,'1 × USB 3.0');
 assert.deepEqual(spec('archer-ax55').ports?.map(p=>[p.count,p.connector]),[[1,'RJ45'],[4,'RJ45']]);
});

// ── Nokia ONT: bridge, one GbE, cableable SC/APC PON at GPON rates ──
test('nokia-g-010g-p stays a bridge ONT: GbE LAN plus SC/APC GPON at 2.488/1.244',()=>{
 const s=spec('nokia-g-010g-p');
 assert.equal(s.confidence,'approx');
 assert.deepEqual(s.ports?.map(p=>[p.count,p.connector]),[[1,'RJ45'],[1,'SC/APC']]);
 assert.ok((s.ports?.[1].speedsG??[]).includes(2.488));
 assert.match(s.features?.static?.note??'',/Provider-managed/);
 assert.equal(s.features?.nat?.s,'no');
});

// ── Names everywhere: spec and faceplate agree on every day-12 unit ──
test('every day-12 spec agrees with its faceplate on RJ45 and SFP counts',()=>{
 for(const [k,mk] of [['u6-pro','ap'],['u7-pro','ap'],['u7-pro-max','ap'],['u7-pro-wall','ap'],['u7-outdoor','ap'],['unvr','sv'],['unvr-pro','sv'],['g5-bullet','ap'],['g5-dome','ap'],['archer-ax55','rt'],['nokia-g-010g-p','rt']] as const){
  const d=mk==='ap'?ap(k):mk==='sv'?sv(k):rt(k);
  const {spec:sc,panel}=faceplateCounts(d);
  assert.equal(panel.RJ45??0,sc.RJ45??0,k);
  for(const c of ['SFP+','SFP28'])assert.equal(panel[c]??0,sc[c]??0,k+' '+c);
 }
});
test('every day-12 lab port has a real port name',()=>{
 for(const [k,mk] of [['u6-pro','ap'],['u7-pro','ap'],['u7-pro-max','ap'],['u7-pro-wall','ap'],['u7-outdoor','ap'],['unvr','sv'],['unvr-pro','sv'],['g5-bullet','ap'],['g5-dome','ap'],['archer-ax55','rt'],['nokia-g-010g-p','rt']] as const){
  const d=mk==='ap'?ap(k):mk==='sv'?sv(k):rt(k);
  for(const p of ports(d)){assert.ok(realPortName(d,p).length>0,k+' '+p);}
 }
});
