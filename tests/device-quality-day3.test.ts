import assert from 'node:assert/strict';
import {test} from 'node:test';
import {make, dataPorts, type Device} from '../src/board.ts';
import {panelSpec, MODULE_BAYS, MODULE_CARDS, bayCard} from '../src/panels.ts';
import {moduleChoices} from '../src/anatomy.ts';
import {physicalPortForSlot} from '../src/physicalPorts.ts';
import {SPECS} from '../src/specs/index.ts';
import {applianceModels} from '../src/references.ts';

const dev=(id:string,kind:Device['kind'],modelKey:string,o:Partial<Device>={})=>({...make(kind,0),id,name:id.toUpperCase(),modelKey,...o}) as Device;

// Day 3 (2026-12-20) cisco-dc-sp: N9K-X9732C-EX was in the rotation and in the
// 9508 uplinkModules list, but had no MODULE_CARD so Anatomy could not seat it.
test('device-quality day3: N9K-X9732C-EX 32x100G seats in Nexus 9508',()=>{
 const card=MODULE_CARDS['N9K-X9732C-EX'];
 assert.ok(card,'MODULE_CARDS has N9K-X9732C-EX');
 assert.equal(card.ports.reduce((t,g)=>t+g.n,0),32);
 assert.equal(card.ports[0].conn,'QSFP28');
 assert.equal(card.ports[0].name(5,1),'Ethernet5/1');
 assert.ok(MODULE_BAYS['nexus-9508'].find(b=>b.bay==='LC1')!.options.includes('N9K-X9732C-EX'),'LC bays offer X9732C-EX');
 const nx=dev('n','switch','nexus-9508');
 assert.ok(moduleChoices(nx,'LC1').some(c=>c.pid==='N9K-X9732C-EX'));
 assert.equal(bayCard(nx,'LC1')!.pid,'N9K-X9736C-FX');
 const seated={...nx,hw:{modules:[{slot:'LC5',installed:true,model:'N9K-X9732C-EX'}]}};
 assert.equal(bayCard(seated,'LC5')!.pid,'N9K-X9732C-EX');
 assert.equal(dataPorts(seated).length,160+32);
 assert.equal(physicalPortForSlot(seated,'Fo501')?.connector,'QSFP28');
 assert.equal(panelSpec(seated).jacks.find(j=>j.slot==='Fo501')?.label,'Ethernet5/1');
 // Catalog truth agrees: 32 x QSFP28 40/100G.
 assert.deepEqual(SPECS['n9k-x9732c-ex'].ports,[{count:32,connector:'QSFP28',speedsG:[40,100]}]);
});

// Day 3: the app cited a dead ASR 9902 datasheet URL (.../datasheet-c78-744699.html,
// no stored copy); the live datasheet is .../datasheet-c78-744663.html.
test('device-quality day3: ASR 9902 source points at the live datasheet',()=>{
 const url='https://www.cisco.com/c/en/us/products/collateral/routers/asr-9000-series-aggregation-services-routers/datasheet-c78-744663.html';
 assert.equal((SPECS['asr9902'].source as {url:string}).url,url);
 const ref=Object.values(applianceModels).flat().find(m=>m.key==='asr9902');
 assert.equal(ref?.source,url);
});
