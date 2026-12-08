import assert from 'node:assert/strict';
import {parseTia606} from '../src/learn/procedures.ts';
import {test} from 'node:test';
import {blank,carrier,make,ports,type Board,type Device,dataPorts} from '../src/board.ts';
import {plugCable} from '../src/liveGuide.ts';
import {CABLE_TYPES,type CableType} from '../src/cabling.ts';
import {CABLE_SPEC,cableSpec,cableSpecLines,dacAwg} from '../src/cableSpec.ts';
import {PSU_SPECS,psuSpec,airflowProblems,neededAirflow} from '../src/psuSpec.ts';
import {PATCH_SPEC,keystonePinout,mpoPolarity,panelSpec,tia606Label,jackLegend} from '../src/panels.ts';
import {hwStatus} from '../src/anatomy.ts';
import {rackThermal} from '../src/power.ts';
import {explainCable} from '../src/explain.ts';
import {applianceModels} from '../src/references.ts';

test('cableSpec covers every cable type with jacket, gauge/core, shielding, bend radius and connectors', ()=>{
 for(const t of Object.keys(CABLE_TYPES) as CableType[]){const s=cableSpec(t);assert.ok(s&&s.jacket.options.includes(s.jacket.default)&&s.odMm>0&&s.bendRadius.installedMm>0&&s.connectors.length===2,t);assert.ok(cableSpecLines(t).length>=6,t);}
 assert.equal(CABLE_SPEC['cat8-ethernet'].shielding,'S/FTP');assert.equal(CABLE_SPEC['os2-lc-lc'].core,'9/125 µm single-mode');assert.equal(CABLE_SPEC['mpo12-os2'].connectors[0].polish,'APC');
 assert.equal(dacAwg('qsfp28-dac',1),30);assert.equal(dacAwg('qsfp28-dac',5),26);assert.match(CABLE_SPEC['cat6a-ethernet'].poe!,/TSB-184/);
 const s={...make('switch',0),id:'s',name:'S'} as Device,pc={...make('workstation',1),id:'pc',name:'PC'} as Device;
 const b=plugCable({...blank(),devices:[s,pc]},{device:'s',port:'Cu1'},{device:'pc',port:'Cu1'},'cat6a-ethernet').board!;
 const specs=explainCable(b,b.cables[0].id).specs.map(([k])=>k);for(const k of ['Jacket','Conductor','Bend radius','Connectors'])assert.ok(specs.includes(k),k);
});

test('PSU detail: real PIDs, rating, input and airflow options; mixed or wrong airflow raises alarms', ()=>{
 assert.equal(PSU_SPECS['nexus-93180yc-fx3'].airflow.find(a=>a.dir==='port-side-exhaust')!.handle,'blue');
 assert.equal(PSU_SPECS['arista-7050cx3-32s'].airflow.find(a=>a.dir==='port-side-intake')!.handle,'red');
 assert.equal(psuSpec({kind:'switch',modelKey:'c9200l-24p-4x'})!.pid,'PWR-C5-600WAC');assert.equal(psuSpec({kind:'firewall',modelKey:'fpr-1140'})!.fixed,true);
 for(const m of Object.values(applianceModels).flat()){const s=psuSpec({kind:'switch',modelKey:m.key as Device['modelKey']});if(s)assert.ok(s.watts>0&&s.input&&s.connector,m.key);}
 const n:Device={...make('switch',0),id:'n',name:'LEAF',reference:'nexus-93180yc-fx3',rack:'r1',unit:10,hw:{psus:[{slot:1,installed:true},{slot:2,installed:true,airflow:'port-side-exhaust'}]}} as Device;
 assert.equal(neededAirflow(n),'port-side-intake');assert.match(airflowProblems(n)[0],/Mixed airflow/);assert.ok(hwStatus(n).alarms.some(a=>/Mixed airflow/.test(a)));
 const allE={...n,hw:{psus:[{slot:1,installed:true,airflow:'port-side-exhaust' as const},{slot:2,installed:true,airflow:'port-side-exhaust' as const}]}};
 assert.match(airflowProblems(allE)[0],/exhaust into the cold aisle/);
 const b:Board={...blank(),racks:[{id:'r1',name:'R1',x:0,y:0}] as Board['racks'],devices:[allE]};assert.ok(rackThermal(b,'r1').warnings.some(w=>/cold aisle/.test(w)));
 assert.deepEqual(airflowProblems({...n,hw:{}}),[]);
});

test('structured cabling: keystone panels pass copper end to end, fibre cassettes, TIA-606 labels, pinouts and polarity', ()=>{
 const p={...make('patch',0),id:'pp',name:'PP-A01',modelKey:'cat6a-24-stp'} as Device,s={...make('switch',1),id:'s',name:'S'} as Device,pc={...make('workstation',2),id:'pc',name:'PC'} as Device;
 assert.equal(dataPorts(p).length,24);assert.equal(jackLegend(panelSpec(p).jacks[6]),'7');
 let b:Board={...blank(),devices:[p,s,pc]};b=plugCable(b,{device:'s',port:'Cu1'},{device:'pp',port:'Cu1'},'cat6a-ethernet').board!;b=plugCable(b,{device:'pp',port:'Cu2'},{device:'pc',port:'Cu1'},'cat6a-ethernet').board!;
 assert.ok(b.cables.every(c=>carrier(b,c)));
 const f={...make('patch',0),modelKey:'fhd-1u-4cas'} as Device;assert.equal(dataPorts(f).filter(p=>p.startsWith('Fo')).length,24);assert.deepEqual(dataPorts(f).filter(p=>p.startsWith('Mpo')),['Mpo1','Mpo2','Mpo3','Mpo4']);assert.equal(PATCH_SPEC['fhd-1u-4cas'].cassettes!.length,4);
 assert.equal(dataPorts({...make('patch',0),modelKey:'hcm-1u'} as Device).length,0);
 assert.equal(tia606Label('AB01',42,7,'1A'),'1A.AB01-42:07');
 const B=keystonePinout('T568B'),A=keystonePinout('T568A');assert.equal(B[0].colour,'white/orange');assert.equal(A[0].colour,'white/green');assert.equal(B[3].colour,A[3].colour,'pins 4/5 are the same blue pair');
 assert.equal(mpoPolarity('B').map[0],12);assert.equal(mpoPolarity('A').map[0],1);assert.equal(mpoPolarity('C').map[0],2);
});

test('GB300 NVL72 rack: trays, NVLink switch trays, HPR shelves, liquid loop, 800G OSFP fabric', async ()=>{
 const {gb300Nvl72Preset}=await import('../src/presets.ts');const {rackPower,rackLiquid}=await import('../src/power.ts');const {moduleSlots,moduleOfPort,deviceComponents}=await import('../src/anatomy.ts');
 const {portMaxRate}=await import('../src/portTelemetry.ts');const {mountIssue}=await import('../src/board.ts');
 const b=gb300Nvl72Preset(),nvl=b.racks[0];
 assert.equal(b.devices.filter(d=>d.modelKey==='gb300-compute-tray').length,18);assert.equal(b.devices.filter(d=>d.modelKey==='gb300-nvswitch-tray').length,9);
 for(const d of b.devices)assert.equal(mountIssue({...b,devices:b.devices.filter(x=>x.id!==d.id)},d,d.rack,d.unit),'',d.name);
 const rp=rackPower(b,nvl.id);assert.ok(rp.drawW>=110000&&rp.drawW<=145000,`${rp.drawW} W`);assert.equal(rp.capacityW,8*33000);assert.ok(!rp.overloaded,rp.warnings.join('; '));
 const lq=rackLiquid(b,nvl.id);assert.ok(lq.flowLpm>150&&lq.returnC>lq.supplyC&&lq.returnC<55,JSON.stringify(lq));
 assert.equal(b.cables.length,72+36+35+1,'72 backend 800G, 36 frontend 200G, 35 OOB Cat6, 1 OOB uplink');const down=b.cables.filter(c=>!carrier(b,c));assert.deepEqual(down.map(c=>c.label),[]);
 assert.ok(b.cables.every(c=>{const [x,y]=(c.label??'').split(' / ');return Boolean(x&&y&&parseTia606(x)&&parseTia606(y));}),'TIA-606-C labels (shared grammar, src/learn/procedures.ts)');
 const {liveSuggestion}=await import('../src/liveGuide.ts');assert.doesNotMatch(liveSuggestion(b,{}).title,/isn't connected/);
 assert.equal(b.cables.filter(c=>c.type==='cat6-ethernet').length,36); // 35 OOB drops + leaf-a eth0 (Mgmt0) to the OOB switch
 const tray=b.devices.find(d=>d.modelKey==='gb300-compute-tray')!;assert.equal(portMaxRate(tray,'Fo1'),800000);assert.equal(moduleOfPort(tray,'Fo3'),'CX8-3');
 assert.ok(moduleSlots(tray).some(m=>m.slot==='DPU'));assert.ok(deviceComponents(tray).some(c=>c.kind==='bmc'));
 assert.equal(ports({...make('switch',0),modelKey:'sn5600'} as Device).filter(p=>p.startsWith('Fo')).length,65);
 assert.equal(dataPorts({...make('switch',0),modelKey:'q3400'} as Device).length,144,'72 twin-port OSFP cages × 2 logical 800G ports (NVOS swNp1/swNp2)');
});

test('GB300 NVL72 pod: 144 GPUs, 2 NVLink domains, lossless RoCE fabric → cross-rack collective is fabric-bound with PFC, no drops', async ()=>{
 const {gb300Nvl72PodPreset}=await import('../src/presets.ts');const {createNetRuntime}=await import('../src/net/engine.ts');
 const b=gb300Nvl72PodPreset();const down=b.cables.filter(c=>!carrier(b,c));assert.deepEqual(down.map(c=>c.label),[]);
 assert.equal(b.devices.filter(d=>d.modelKey==='gb300-compute-tray').length,36);
 assert.equal(b.cables.filter(c=>c.type==='os2-lc-lc').length,72,'every BlueField-3 port cabled to the frontend pair');
 const {liveSuggestion}=await import('../src/liveGuide.ts');assert.doesNotMatch(liveSuggestion(b,{}).title,/isn't connected/);
 const rt=createNetRuntime();const tray=b.devices.find(d=>d.name==='gpu01.r1.nvl72')!;const far=b.devices.find(d=>d.name==='gpu18.r2.nvl72')!;
 const ip=(far.net as {host:{ip:string}}).host.ip;assert.ok(rt.ping(b,tray.id,ip).replies?.some(r=>r.type==='echo-reply'),'cross-rack ping over the routed fabric');
 const r=rt.aiJob(b,{gpus:144,pattern:'ring',sizeMB:1024});assert.ok(r.ok,r.reason);assert.equal(r.domains.length,2);assert.equal(r.bottleneck.kind,'fabric',r.bottleneck.detail);
 assert.ok(r.lossless,r.notes.join(' '));assert.equal(r.drops,0);
});

test('GB300 labs survive save → reload (names and labels within parse limits)', async ()=>{
 const {gb300Nvl72Preset,gb300Nvl72PodPreset}=await import('../src/presets.ts');const {parseBoard,serializeBoard}=await import('../src/board.ts');
 for(const mk of [gb300Nvl72Preset,gb300Nvl72PodPreset]){const b=mk(),r=parseBoard(serializeBoard(b));assert.equal(r.devices.length,b.devices.length);assert.equal(r.cables.length,b.cables.length);assert.ok(r.cables.every(c=>c.label));}
});

test('QA: busbar trays check "Busbar connected"; shelves report their share of output and efficiency; airflow options follow Cisco part numbers', async ()=>{
 const {gb300Nvl72Preset}=await import('../src/presets.ts');const {devicePower,shelfLoad}=await import('../src/power.ts');const {deviceChecklist}=await import('../src/liveGuide.ts');const {airflowOptions}=await import('../src/psuSpec.ts');
 const b=gb300Nvl72Preset(),tray=b.devices.find(d=>d.modelKey==='gb300-compute-tray')!,shelf=b.devices.find(d=>d.modelKey==='gb300-power-shelf')!;
 const items=deviceChecklist(b,tray).map(i=>i.label);assert.ok(items.includes('Busbar connected'));assert.ok(!items.includes('Redundant power'));
 const s=shelfLoad(b,shelf)!;assert.equal(s.shelves,8);assert.ok(s.outputW>12000&&s.outputW<18000,String(s.outputW));assert.ok(s.efficiencyPct>94&&s.efficiencyPct<98);assert.ok(s.inputW>s.outputW);
 const p=devicePower(shelf,{board:b});assert.equal(p.shelf?.outputW,s.outputW);assert.equal(p.actualW,s.lossW);
 const nx={...make('switch',0),reference:'nexus-93180yc-fx3'} as Device;assert.deepEqual(airflowOptions(nx,'fan').map(o=>o.pid),['NXA-FAN-35CFM-PI','NXA-FAN-35CFM-PE']);
 assert.deepEqual(airflowOptions(nx,'psu').map(o=>o.pid),['NXA-PAC-650W-PI','NXA-PAC-650W-PE']);
 assert.equal(airflowOptions({...nx,airflow:'back-to-front'} as Device,'psu')[0].pid,'NXA-PAC-650W-PE','reversed mounting prefers port-side exhaust');
});
