/* Day-13 device-quality run (2026-12-30, America/Denver): optical transport, PON and out-of-band consoles.
   One test per fixed fact; every corrected value below is from a vendor source opened during the run
   (Ciena 8112 data sheet for 36 × 1/10/25G SFP28 + 4 × 100/200/400G QSFP-DD, 2.4T fabric, 441×300×43.9 mm,
   10.02/9.89 kg, -40 to +65 °C, GNSS/SZTP; Ciena 3803-MTL DCOM ONU data sheet for 4 × 10/100/1000BASE-T +
   USB-C host, 7/8.5 W at 48 VDC, 96×26×279 mm, 632 g, 0473 console server and 0480 canopy; Ciena 6500 RLS
   data sheet for the R4 8-slot 4U shelf (177×440×580 mm, 11.8 kg chassis, RLA/CCMD/DLA/SRA/TPS, C+L-band,
   OTDR, ZTP); Ciena Waveserver 5 data sheet for 2/3 kW AC + 2.3 kW DC PSUs, 2 kW with four double-width
   modules, 88×444×594 mm, 26 kg full-fill, 200–800G tunable, 38.4 Tb/s C-band; HUBER+SUHNER Polatis 7000n
   data sheet for 1.5/2.7 dB loss, 100/140 W, 22 in depth, 50 ms / 25 ns / 1260–1675 nm; Opengear CM8100-10G
   data sheet for software-selectable pinout, 2 × USB 3.0, 20/39 W, passive cooling, 440×265×44 mm, 3.5 kg;
   ZPE R-series data sheet for 45 W typical, 443×312×43 mm, 4.9 kg, SFP+ 1/2.5/10G, USB 3.0 + 2 × USB 2.0).
   The 1×32 splitter is unpowered physics (ITU-T G.9807.1): verified, unchanged. */
import assert from 'node:assert/strict';
import test from 'node:test';
import {make,blank as live,parseBoard,ports,type Board,type Device} from '../src/board.ts';
import {panelSpec} from '../src/panels.ts';
import {groupForDate} from '../src/deviceRotation.ts';
import {faceplateCounts,SPECS} from '../src/specs/index.ts';
import {PHYSICAL} from '../src/specs/physical.ts';
import {LAYOUT_REV} from '../src/boardMigrate.ts';
import {powerProfile} from '../src/power.ts';
import {initialCli,runLiveCli} from '../src/manage.ts';
import {at} from '../src/board.ts';

const rt=(modelKey:string)=>({...make('router',0),id:'dut',name:'DUT',modelKey}) as Device;
const sw=(modelKey:string)=>({...make('switch',0),id:'dut',name:'DUT',modelKey}) as Device;
const srv=(modelKey:string)=>({...make('server',0),id:'dut',name:'DUT',modelKey}) as Device;
const pt=(modelKey:string)=>({...make('patch',0),id:'dut',name:'DUT',modelKey}) as Device;
const spec=(k:string)=>SPECS[k];
const src=(k:string)=>(spec(k).source??{}) as {title?:string;url?:string};
const jacks=(d:Device)=>panelSpec(d).jacks;

test('2026-12-30 (Denver) is day 13: the optical-oob group',()=>{
 assert.equal(groupForDate('2026-12-30').group.id,'optical-oob');
 for(const d of ['ciena-8112','ciena-3803-mtl','pon-splitter-1x32','ciena-rls','ciena-waveserver-5','polatis-7000n','opengear-cm8148','zpe-nodegrid-t48r'])
  assert.ok(groupForDate('2026-12-30').group.devices.includes(d),d);
});

test('LAYOUT_REV is 8 after the 8112 port correction',()=>{assert.equal(LAYOUT_REV,8);});

// ── Ciena 8112: 36 × SFP28 + 4 × QSFP-DD (was 32 + 4 × QSFP28), 2.4T fabric ──
test('8112 spec names 36 × 1/10/25G SFP28 + 4 × 100/200/400G QSFP-DD with a 2.4T fabric (was 32 + 4 × QSFP28, 1.6T)',()=>{
 const s=spec('ciena-8112');
 assert.deepEqual(s.ports?.map(p=>[p.count,p.connector,p.speedsG]),[[36,'SFP28',[1,10,25]],[4,'QSFP-DD',[100,200,400]]]);
 assert.equal(s.switchingCapacityGbps,2400);
 assert.ok((s.notes??[]).join(' ').includes('36 × 1/10/25G SFP28'));
 assert.ok((s.notes??[]).join(' ').includes('-40 to +65'));
});
test('8112 faceplate draws 36 SFP28 + 4 QSFP-DD as Ethernet1–40 with USB-C console',()=>{
 const d=sw('ciena-8112'),j=jacks(d);
 assert.equal(j.filter(x=>x.conn==='SFP28').length,36);
 assert.equal(j.filter(x=>x.conn==='QSFP-DD').length,4);
 assert.ok(!j.some(x=>x.conn==='QSFP28'),'no QSFP28 cages');
 assert.deepEqual(ports(d).filter(p=>p.startsWith('Fo')).length,40);
 assert.ok(j.some(x=>/USB-C/.test(x.label)),'USB-C console drawn');
 assert.ok((panelSpec(d).note??'').includes('36 × 1/10/25G SFP28'));
});
test('8112 spec and faceplate agree on port counts',()=>{
 const {spec:sc,panel}=faceplateCounts(sw('ciena-8112'));
 assert.equal(panel.SFP28,sc.SFP28);assert.equal(panel['QSFP-DD'],sc['QSFP-DD']);
});
test('8112 physical facts match the data sheet: 10 kg, 300 mm deep',()=>{
 assert.equal(PHYSICAL['ciena-8112'].kg,10);
 assert.equal(PHYSICAL['ciena-8112'].d,300);
});

// ── Ciena 3803-MTL: USB-C host, 7/8.5 W, 632 g, DCOM datasheet ──
test('3803-mtl spec names 4 × 10/100/1000BASE-T + 1 USB-C host at 7/8.5 W (was 2 USB, 9/15 W)',()=>{
 const s=spec('ciena-3803-mtl');
 assert.deepEqual(s.ports?.map(p=>[p.count,p.connector]),[[1,'SC/APC'],[4,'RJ45'],[1,'USB']]);
 assert.deepEqual(s.powerW,{typical:7,max:8.5});
 assert.equal(src('ciena-3803-mtl').url,'https://www.ciena.com/__data/assets/pdf_file/0033/176388/DCOM_3803-MTL_DS.pdf');
 assert.ok((s.notes??[]).join(' ').includes('0473'));
 assert.ok((s.notes??[]).join(' ').includes('128'));
});
test('3803-mtl faceplate draws one USB-C host beside the 4 RJ45',()=>{
 const d=sw('ciena-3803-mtl'),j=jacks(d);
 assert.equal(j.filter(x=>x.conn==='USB').length,1);
 assert.ok(j.some(x=>/USB-C/.test(x.label)),'USB-C host drawn');
 assert.equal(j.filter(x=>x.conn==='RJ45').length,4);
 assert.ok((panelSpec(d).note??'').includes('USB-C'));
});
test('3803-mtl physical facts match the data sheet: 632 g, 279 mm deep',()=>{
 assert.equal(PHYSICAL['ciena-3803-mtl'].kg,0.632);
 assert.equal(PHYSICAL['ciena-3803-mtl'].d,279);
});

// ── PON splitter: verified, unchanged ──
test('pon-splitter-1x32 stays 1 trunk + 32 branches with its N1 budget note',()=>{
 const s=spec('pon-splitter-1x32');
 assert.deepEqual(s.ports?.map(p=>[p.count,p.connector]),[[1,'SC/APC'],[32,'SC/APC']]);
 assert.equal(ports(pt('pon-splitter-1x32')).filter(p=>p.startsWith('Fo')).length,33);
 assert.ok((s.notes??[]).join(' ').includes('17'));
});

// ── Ciena RLS: R4 8-slot 4U, 11.8 kg, 580 mm, module/OTDR/ZTP notes ──
test('rls spec names the R4 8-slot shelf with RLA/CCMD/DLA/OTDR/ZTP notes (was generic 4-slot)',()=>{
 const s=spec('ciena-rls');
 assert.equal(s.rackUnits,4);
 assert.ok((s.model??'').includes('R4 8-slot'));
 assert.ok((s.notes??[]).join(' ').includes('CCMD'));
 assert.ok((s.notes??[]).join(' ').includes('OTDR'));
 assert.ok((s.notes??[]).join(' ').includes('60'));
 assert.equal(ports(rt('ciena-rls')).filter(p=>p.startsWith('Fo')).length,20);
});
test('rls physical facts match the data sheet: 11.8 kg chassis, 580 mm deep',()=>{
 assert.equal(PHYSICAL['ciena-rls'].kg,11.8);
 assert.equal(PHYSICAL['ciena-rls'].d,580);
});

// ── Waveserver 5: 2/3 kW AC + 2.3 kW DC PSUs, 2 kW max, 26 kg, 594 mm ──
test('waveserver-5 spec names 2/3 kW AC + 2.3 kW DC PSUs with a 2 kW max (was 1.6 kW, 1.4 kW max)',()=>{
 const s=spec('ciena-waveserver-5');
 assert.deepEqual(s.psu?.options,[{watts:2000,type:'AC'},{watts:3000,type:'AC'},{watts:2300,type:'DC'}]);
 assert.equal(s.powerW?.max,2000);
 assert.ok((s.notes??[]).join(' ').includes('38.4'));
 assert.ok((s.notes??[]).join(' ').includes('200–800'));
});
test('waveserver-5 physical facts match the data sheet: 26 kg full-fill, 594 mm deep',()=>{
 assert.equal(PHYSICAL['ciena-waveserver-5'].kg,26);
 assert.equal(PHYSICAL['ciena-waveserver-5'].d,594);
});

// ── Polatis 7000n: 100/140 W, 1.5/2.7 dB loss note, 559 mm deep ──
test('polatis-7000n spec carries 100/140 W with the 1.5/2.7 dB loss note (was 90/150 W, ≈1 dB)',()=>{
 const s=spec('polatis-7000n');
 assert.deepEqual(s.powerW,{typical:100,max:140});
 assert.ok((s.notes??[]).join(' ').includes('1.5 dB'));
 assert.ok((s.notes??[]).join(' ').includes('2.7 dB'));
 assert.ok((s.notes??[]).join(' ').includes('384'));
 assert.equal(ports(rt('polatis-7000n')).filter(p=>p.startsWith('Fo')).length,36);
});
test('polatis-7000n depth matches the data sheet: 22 in (559 mm)',()=>{
 assert.equal(PHYSICAL['polatis-7000n'].d,559);
});

// ── Opengear CM8148-10G: selectable pinout, 2 USB 3.0, 20/39 W, passive cooling ──
test('opengear-cm8148 spec names selectable pinout, 2 USB 3.0 and 20/39 W (was Cisco-rolled-only, 1 USB, no power)',()=>{
 const s=spec('opengear-cm8148');
 assert.ok((s.ports??[]).find(p=>p.connector==='RJ45-console')?.role?.includes('selectable')??false);
 assert.equal(s.usb,'2 × USB 3.0 host');
 assert.deepEqual(s.powerW,{typical:20,max:39});
 assert.ok((s.notes??[]).join(' ').includes('passive cooling')||(s.notes??[]).join(' ').includes('Passive cooling'));
 assert.ok((s.notes??[]).join(' ').includes('3.5 kg'));
});
test('opengear-cm8148 faceplate draws 2 USB hosts and keeps Cu1–2/Fo1–2 slots only',()=>{
 const d=srv('opengear-cm8148'),j=jacks(d);
 assert.equal(j.filter(x=>x.conn==='USB').length,2);
 assert.deepEqual(ports(d),['Cu1','Cu2','Fo1','Fo2']);
 assert.ok(j.some(x=>/straight\/rollover/.test(x.label)),'selectable pinout on the serial labels');
 assert.ok(j.some(x=>/X1/.test(x.label)),'local console X1 pinout drawn');
});
test('opengear-cm8148 physical facts match the data sheet: 3.5 kg, 265 mm deep',()=>{
 assert.equal(PHYSICAL['opengear-cm8148'].kg,3.5);
 assert.equal(PHYSICAL['opengear-cm8148'].d,265);
});

// ── ZPE T48R: 45 W typical, 4.9 kg, SFP+ uplinks, 3 USB ──
test('zpe-nodegrid-t48r spec carries 45 W typical with SFP+ uplinks (was 30 W, SFP)',()=>{
 const s=spec('zpe-nodegrid-t48r');
 assert.equal(s.powerW?.typical,45);
 assert.deepEqual(s.ports?.filter(p=>p.connector==='SFP+').map(p=>p.speedsG),[[1,10]]);
 assert.ok((s.notes??[]).join(' ').includes('230.4'));
});
test('zpe-nodegrid-t48r faceplate draws SFP+ cages with 3 USB hosts beside the console',()=>{
 const d=srv('zpe-nodegrid-t48r'),j=jacks(d);
 assert.equal(j.filter(x=>x.conn==='SFP+').length,2);
 assert.equal(j.filter(x=>x.conn==='USB').length,3);
 assert.deepEqual(ports(d),['Cu1','Cu2','Fo1','Fo2']);
 assert.ok((panelSpec(d).note??'').includes('SFP+'));
});
test('zpe-nodegrid-t48r physical facts match the data sheet: 4.9 kg, 312 mm deep',()=>{
 assert.equal(PHYSICAL['zpe-nodegrid-t48r'].kg,4.9);
 assert.equal(PHYSICAL['zpe-nodegrid-t48r'].d,312);
});

// ── Old saves: rev-7 boards with 8112 QSFP cables move Fo33–36 to Fo37–40 ──
const blank=():Board=>{const {layoutRev:_,...b}=live();void _;return b as Board;};
const dev8112=(id:string,o:Partial<Device>={})=>({...make('switch',0),id,name:id.toUpperCase(),modelKey:'ciena-8112',...o}) as Device;
const peer=()=>({...make('switch',0),id:'peer',name:'PEER',modelKey:'c9300-48p'}) as Device;
const cable=(id:string,p:string,q:string,type:string,a='olt',b='peer')=>({id,a:{device:a,port:p},b:{device:b,port:q},media:'fiber',type}) as Board['cables'][number];
const rev7=(b:Board)=>JSON.stringify({...b,layoutRev:7});

test('day-13 migration: 8112 SFP cables stay, QSFP uplinks move Fo33–36 to Fo37–40 with their optics and names',()=>{
 const raw=rev7({...blank(),devices:[dev8112('olt',{optics:{Fo1:'XGSPON-OLT',Fo33:'SR4'} as never,net:{ifaces:{Fo33:{description:'UPLINK'}}} as never}),peer()],
  cables:[cable('c1','Fo1','Fo1','os2-lc-lc'),cable('c2','Fo33','Fo3','mpo12-om4')]});
 const b=parseBoard(raw);
 const olt=b.devices.find(d=>d.id==='olt')!;
 assert.ok(b.cables.some(c=>c.id==='c1'&&c.a.port==='Fo1'),'SFP cage cable stays');
 assert.ok(b.cables.some(c=>c.id==='c2'&&c.a.port==='Fo37'),'QSFP uplink cable moves to Fo37');
 assert.equal((olt.optics as never as Record<string,string>)?.Fo37,'SR4','QSFP optic rides along');
 assert.equal(olt.optics?.Fo1,'XGSPON-OLT','SFP optic stays');
 assert.equal(olt.net?.ifaces?.Fo37?.description,'UPLINK','interface settings move with the slot');
 assert.ok((b.notes??[]).some(n=>/8112/.test(n.text??'')),'map note explains the move');
});

test('day-13 migration: an untouched 8112 board and other optical-oob boards reopen unchanged',()=>{ const raw=rev7({...blank(),devices:[dev8112('olt'),peer()],cables:[cable('c1','Fo5','Fo1','os2-lc-lc')]});
 const b=parseBoard(raw);
 assert.ok(b.cables.some(c=>c.id==='c1'&&c.a.port==='Fo5'),'untouched cable stays');
 assert.ok(!(b.notes??[]).some(n=>/8112/.test(n.text??'')),'no note when nothing moved');
 const rls=({...make('router',0),id:'rls',name:'RLS',modelKey:'ciena-rls'}) as Device;
 const raw2=rev7({...blank(),devices:[rls,peer()],cables:[{id:'c9',a:{device:'rls',port:'Fo20'},b:{device:'peer',port:'Fo1'},media:'fiber',type:'os2-lc-lc'} as never]});
 const b2=parseBoard(raw2);
 assert.ok(b2.cables.some(c=>c.id==='c9'),'rls board unaffected by rev 8');
});

test('day-13 migration: a fault-only rev-7 board still triggers the 8112 move',()=>{
 const snap={devices:{olt:{optics:{Fo36:'SR4'}}},cables:[{id:'c8',a:{device:'olt',port:'Fo36'},b:{device:'peer',port:'Fo1'},media:'fiber',type:'mpo12-om4'}]};
 const raw=rev7({...blank(),devices:[dev8112('olt'),peer()],cables:[],netFaults:[{id:'f1',cause:'dirty-connector',target:{device:'olt',port:'Fo36'},snap}]});
 const b=parseBoard(raw);
 assert.ok((b.notes??[]).some(n=>/8112/.test(n.text??'')),'note when only a fault names the old slot');
});

test('day-13 power card agrees with the corrected specs (no stale illustrative figures)',()=>{
 const pairs:[Device,number,number][]=[[srv('opengear-cm8148'),20,39],[sw('ciena-3803-mtl'),7,8.5],[srv('zpe-nodegrid-t48r'),45,55],[sw('polatis-7000n'),100,140]];
 for(const [d,typ,max] of pairs){const p=powerProfile(d);assert.equal(p.typicalW,typ,d.modelKey);assert.equal(p.maxW,max,d.modelKey);}
 const ws=powerProfile(rt('ciena-waveserver-5'));assert.equal(ws.maxW,2000);assert.equal(ws.psuW,2000);
});

test('8112 CLI chassis line names 400G uplinks (was 100G)',()=>{
 const b={...live(),devices:[{...make('switch',0),id:'olt',name:'OLT',modelKey:'ciena-8112'} as Device]};
 const l=runLiveCli(b,'olt',{...initialCli},'chassis show');
 assert.match(l.output,/1RU 400G\/XGS-PON/);
});
