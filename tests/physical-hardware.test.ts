import assert from 'node:assert/strict';
import {test} from 'node:test';
import {physicalPortPositions,realPortName,compactPortName} from '../src/physicalPorts.ts';
import {deviceModelLabel,internalAssemblies,realHardwareModels} from '../src/references.ts';
import {make,parseBoard,starter} from '../src/board.ts';

test('named models are printable and new switches default to Catalyst 9300-48P',()=>{
 const sw=make('switch',0);assert.equal(sw.modelKey,'c9300-48p');assert.match(deviceModelLabel(sw),/Cisco Catalyst C9300-48P/);assert.equal(realPortName(sw,'Cu1'),'Gi1/0/1');assert.match(realPortName(sw,'Fo1'),/SFP\+ uplink cage 1/);
 const b=starter();assert.equal(parseBoard(JSON.stringify(b)).devices.find(d=>d.kind==='switch')?.modelKey,'c9300-48p');
});
test('reference switch faceplates expose exactly their catalog port counts and real name ranges',()=>{
 const nexus=physicalPortPositions({kind:'switch',reference:'nexus-93180yc-fx3'});assert.equal(nexus.length,54);assert.equal(nexus.filter(x=>x.label.startsWith('Ethernet1/')).length,54);assert.equal(nexus.find(x=>x.slot==='Fo1')?.label,'Ethernet1/49');assert.equal(nexus.find(x=>x.slot==='Fo2')?.label,'Ethernet1/50');
 const juniper=physicalPortPositions({kind:'switch',reference:'qfx5120-48y'});assert.equal(juniper.length,56);assert.equal(juniper.find(x=>x.slot==='Fo1')?.label,'QSFP uplink cage 1 · numbering to verify');
 const aruba=physicalPortPositions({kind:'switch',reference:'cx-8325-jl625a'});assert.equal(aruba.length,56);assert.equal(aruba.find(x=>x.slot==='Fo2')?.label,'1/1/50');
});
test('C9300 access jacks, optional uplinks and connector categories are distinct',()=>{
 const p=physicalPortPositions({kind:'switch',modelKey:'c9300-48p'});assert.equal(p.filter(x=>x.connector==='RJ45').length,48);assert.equal(p.filter(x=>x.connector==='SFP+').length,8);assert.equal(p.find(x=>x.slot==='Cu1')?.label,'Gi1/0/1');assert.equal(p.find(x=>x.label.includes('uplink cage 1'))?.slot,'Fo1');
});
test('workstation avoids fictitious onboard Ethernet; server card ports remain configuration-specific examples',()=>{
 const pc=physicalPortPositions({kind:'workstation'});assert.equal(pc.find(x=>x.slot==='Cu1')?.label,'USB-C Ethernet adapter · simulated lab endpoint');assert.ok(!pc.some(x=>/built.?in|onboard.*RJ-?45/i.test(x.label)));
 const r=physicalPortPositions({kind:'server'});assert.ok(r.find(x=>x.slot==='Fo1')?.label.includes('example card'));assert.ok(!r.some(x=>/ens1f0/.test(x.label)));
});
test('each device role has inspectable, labeled assembly groups for the exploded hardware view',()=>{
 for(const kind of ['switch','router','server','firewall','patch','workstation'] as const){const parts=internalAssemblies(kind);assert.ok(parts.length>=3,kind);assert.ok(parts.every(x=>x.id&&x.label&&x.role),kind);const map=realHardwareModels[kind];assert.ok(map.brand&&map.model,kind);}
 assert.equal(compactPortName('GigabitEthernet0/0/1'),'Gi0/0/1');
});
