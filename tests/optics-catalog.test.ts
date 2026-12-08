/* v42: optics / pluggable-cable catalogue (src/opticsCatalog.ts). */
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {QSFP_OPTIC_KEYS,SFP_OPTIC_KEYS} from '../src/optics.ts';
import {OPTIC_TYPES,OPTIC_MODULES,typesForKind,defaultModule,modulesForKind,vendorCheck,moduleByPn,opticLine,opticLook,slotModule} from '../src/opticsCatalog.ts';

test('every engine optic kind maps to a catalogue type; every type has the engine data (lanes, λ, reach, connector, FEC, power, DOM)',()=>{
 for(const k of [...QSFP_OPTIC_KEYS,...SFP_OPTIC_KEYS])assert.ok(typesForKind(k).length,`no catalogue type for engine kind ${k}`);
 for(const t of Object.values(OPTIC_TYPES)){
  assert.ok(t.speedG>0&&t.ff.length&&t.lanes.n>0&&t.connector&&t.fec&&t.powerW>=0,t.id);assert.ok(Object.keys(t.reach).length,`${t.id} reach`);
  assert.ok(t.engineKind||t.proposedKind,`${t.id} has neither engineKind nor proposedKind`);
  if(t.family!=='DAC'&&t.family!=='AEC'&&t.family!=='ACC'&&t.family!=='copper')assert.ok(t.wavelengthsNm.length&&t.dom?.txDbm&&t.dom.rxDbm,`${t.id} λ + DOM`);
  if(t.dom)for(const v of Object.values(t.dom))assert.ok(v[0]<=v[1]&&v[1]<=v[2]&&v[2]<=v[3],`${t.id} DOM thresholds ordered`);
 }
});
test('speeds 100G → 800G each offer the requested types, with breakouts',()=>{
 const ids=(g:number)=>Object.values(OPTIC_TYPES).filter(t=>t.speedG===g).map(t=>t.id);
 for(const want of ['100GBASE-SR4','100G-SR1.2','100G-PSM4','100G-CWDM4','100GBASE-LR4','100GBASE-ER4','100GBASE-DR','100GBASE-FR1','100GBASE-LR1','100G-ZR4'])assert.ok(ids(100).includes(want),want);
 for(const want of ['200GBASE-SR4','200GBASE-FR4','200GBASE-DR4'])assert.ok(ids(200).includes(want),want);
 for(const want of ['400GBASE-SR8','400GBASE-SR4.2','400GBASE-DR4','400G-DR4+','400G-XDR4','400GBASE-FR4','400GBASE-LR4-10','400G-2FR4','400ZR','400ZR+'])assert.ok(ids(400).includes(want),want);
 for(const want of ['800G-2xSR4','800GBASE-SR8','800G-2xDR4','800GBASE-DR8','800G-2xFR4','800G-FR8','800G-2xLR4','800ZR'])assert.ok(ids(800).includes(want),want);
 for(const fam of ['DAC','AEC','AOC'])assert.ok(Object.values(OPTIC_TYPES).some(t=>t.family===fam&&t.speedG>=400),fam);
 assert.match(OPTIC_TYPES['400GBASE-DR4'].breakout!,/4 × 100GBASE-DR/);assert.match(OPTIC_TYPES['800G-OSFP-DAC'].breakout!,/2 × 400G/);
});
test('brands and part numbers: host-coded defaults, NVIDIA twin-port OSFP, flat top for NIC cages, real PNs',()=>{
 assert.equal(defaultModule('DR4-400','Cisco')?.pn,'QDD-400G-DR4-S');assert.equal(defaultModule('DR4-400','Arista')?.pn,'QDD-400G-DR4');assert.equal(defaultModule('SR4','Cisco')?.pn,'QSFP-100G-SR4-S');
 assert.equal(defaultModule('2xSR4-800','NVIDIA')?.pn,'MMA4Z00-NS');assert.equal(defaultModule('2xDR4-800','NVIDIA')?.pn,'MMS4X00-NM');assert.equal(defaultModule('2xDR4-800','NVIDIA',undefined,true)?.top,'flat');
 assert.equal(defaultModule('SR','Cisco',25)?.pn,'SFP-25G-SR-S');assert.equal(defaultModule('SR','Cisco',1)?.pn,'GLC-SX-MMD');
 assert.equal(slotModule({kind:'server',opticPn:{}},'Fo1','2xDR4-800','NVIDIA')?.top,'flat');
 assert.equal(slotModule({kind:'switch',opticPn:{Fo1:'QDD-400G-XDR4'}},'Fo1','XDR4-400','Arista')?.type,'400G-XDR4');assert.equal(slotModule({kind:'switch',opticPn:{Fo1:'QDD-400G-XDR4'}},'Fo1','FR4-400','Arista')?.pn,'QDD-400G-FR4','a PN of another type is ignored');assert.equal(defaultModule('DR4-400R','NVIDIA')?.pn,'MMS4X00-NS400');
 const mods=modulesForKind('DR4-400','Cisco');assert.equal(mods[0].brand,'Cisco');assert.ok(mods.some(m=>m.brand==='Generic MSA'));
 for(const m of OPTIC_MODULES)assert.ok(OPTIC_TYPES[m.type],`${m.pn} → unknown type ${m.type}`);
 assert.equal(opticLine(moduleByPn('QDD-400G-DR4-S')),'Cisco QDD-400G-DR4-S · 400GBASE-DR4 · 1310 nm · 500 m SMF · MPO-12 APC · 12 W');
});
test('vendor coding: Cisco / Arista / Aruba err-disable third-party modules (override), Juniper warns, NVIDIA / PAN allow',()=>{
 const ari=moduleByPn('QDD-400G-DR4','Arista'),gen=moduleByPn('GEN-400GBASE-DR4');
 assert.equal(vendorCheck('Cisco',moduleByPn('QDD-400G-DR4-S')).level,'ok');
 const c=vendorCheck('Cisco',ari);assert.equal(c.level,'errdisable');assert.match(c.override!,/service unsupported-transceiver/);assert.equal(vendorCheck('Cisco',ari,true).level,'warn');
 assert.equal(vendorCheck('Arista',gen).level,'errdisable');assert.match(vendorCheck('HPE Aruba',gen).override!,/allow-unsupported-transceiver/);
 assert.equal(vendorCheck('Juniper',gen).level,'warn');assert.equal(vendorCheck('NVIDIA',gen).level,'ok');assert.equal(vendorCheck('Palo Alto Networks',gen).level,'ok');
});
test('looks differ by form factor / family: OSFP fins vs flat, twin-port connectors, WDM bands, pull-tab colours',()=>{
 const fin=opticLook('800G-2xSR4',moduleByPn('MMA4Z00-NS')),flat=opticLook('800G-2xSR4',moduleByPn('MMA4Z00-NS-FLT'));assert.ok(fin.fins&&!flat.fins&&flat.flatTop&&fin.twinPort);
 assert.equal(opticLook('400GBASE-FR4').bands.length,4);assert.equal(opticLook('400GBASE-DR4').bands.length,0);
 assert.notEqual(opticLook('100GBASE-LR4').tab,opticLook('100GBASE-SR4').tab);assert.equal(opticLook('10GBASE-SR').bail,'bail');assert.equal(opticLook('400GBASE-DR4').bail,'pull-tab');
 assert.equal(opticLook('400G-QDD-AEC').tab,'#0f766e');assert.equal(opticLook('1000BASE-T').connector,'RJ-45');
});
