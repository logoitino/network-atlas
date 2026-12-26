/* Day-9 device-quality run (2026-12-26, America/Denver): AI and OCP compute, storage and rack power.
   One test per fixed fact; every corrected value below is from a vendor source opened during the run
   (coreboot Delta Lake docs for Cooper Lake-SP; LinuxBoot TiogaPass + OCP marketplace for 12 DIMMs;
   NVIDIA blog + ServeTheHome Grand Teton floor report for 8 × H100; Meta engineering OCP Summit 2022
   article for Mono Lake modules, 72 drives, 25/50G IOM and 4-minute BBU ride-through; Lenovo GB300-NVL72
   tech specs for the compute tray's OS-management and DPU-OOB RJ-45; Delta ORv3 18 kW shelf news for
   6 × 3 kW at 97.5% peak; OCP BBU shelf/module spec reporting for 6 × 3 kW 5+1 and 240 s backup). */
import assert from 'node:assert/strict';
import test from 'node:test';
import {make,blank as live,parseBoard,ports,type Board,type Device} from '../src/board.ts';
import {panelSpec} from '../src/panels.ts';
import {groupForDate} from '../src/deviceRotation.ts';
import {dataJacks,faceplateCounts,SPECS} from '../src/specs/index.ts';
import {LAYOUT_REV} from '../src/boardMigrate.ts';

const srv=(modelKey:string)=>({...make('server',0),id:'dut',name:'DUT',modelKey}) as Device;
const pwr=(modelKey:string)=>({...make('power',0),id:'dut',name:'DUT',modelKey}) as Device;
const spec=(k:string)=>SPECS[k];

test('2026-12-26 (Denver) is day 9: the AI-compute-power group',()=>{
 assert.equal(groupForDate('2026-12-26').group.id,'ai-compute-power');
 for(const d of ['grand-teton','yosemite-v3','tioga-pass','bryce-canyon','gb300-compute-tray','gb300-power-shelf','orv3-power-shelf','orv3-bbu-shelf'])
  assert.ok(groupForDate('2026-12-26').group.devices.includes(d),d);
});

test('LAYOUT_REV is at least 6 after the compute-tray management-port correction',()=>{assert.ok(LAYOUT_REV>=6);});

// ── Tioga Pass: 12 DIMM slots (LinuxBoot TiogaPass: "12 DIMM slots, up to 768 GB DDR4") ──
test('Tioga Pass carries 12 DIMM slots (was 24)',()=>{
 assert.equal(spec('tioga-pass').server?.dimmSlots,12);
});

// ── Yosemite V3: Delta Lake is single-socket Cooper Lake-SP (coreboot docs), not Xeon D ──
test('Yosemite V3 names Cooper Lake-SP Delta Lake blades (was Xeon D)',()=>{
 const fam=spec('yosemite-v3').server?.cpuFamily??'';
 assert.match(fam,/Cooper Lake/);assert.doesNotMatch(fam,/Xeon D/);
 assert.equal(spec('yosemite-v3').server?.cpuSockets,4);
});

// ── Grand Teton: 8 × H100 SXM5 (NVIDIA blog + STH floor report), matching the lab's own host shell ──
test('Grand Teton names 8 × NVIDIA H100 GPUs (was generic accelerators)',()=>{
 assert.match(spec('grand-teton').server?.gpus??'',/H100/);
 assert.equal(spec('grand-teton').server?.cpuSockets,2);
});

// ── Bryce Canyon: Mono Lake single-socket modules (Meta engineering: "single or dual Mono Lake") ──
test('Bryce Canyon names Mono Lake single-socket CPU modules',()=>{
 assert.match(spec('bryce-canyon').server?.cpuFamily??'',/Mono Lake/);
 assert.match(spec('bryce-canyon').server?.driveBays??'',/72/);
});

// ── ORv3 power shelf: Delta 3 kW PSUs at 97.5% peak ──
test('ORv3 power shelf PSUs carry the 97.5% peak efficiency (was no rating)',()=>{
 assert.equal(spec('orv3-power-shelf').psu?.slots,6);
 assert.deepEqual(spec('orv3-power-shelf').psu?.options,[{watts:3000,type:'AC',efficiency:'97.5 % peak (Titanium-class)'}]);
});

// ── ORv3 BBU shelf: 6 × 3 kW (5+1), 240 s ride-through ──
test('ORv3 BBU shelf note carries 6 × 3 kW, 5+1 and the 240 s ride-through',()=>{
 const n=(spec('orv3-bbu-shelf').notes??[]).join(' ');
 assert.match(n,/6 × 3 kW/);assert.match(n,/5\+1/);assert.match(n,/240 s/);
});

// ── GB300 compute tray: OS-management + DPU-OOB RJ-45 (Lenovo GB300-NVL72 tech specs) ──
test('compute tray carries BMC + OS-mgmt + DPU-OOB RJ-45 (was BMC only)',()=>{
 const labels=panelSpec(srv('gb300-compute-tray')).jacks.map(j=>j.label);
 assert.ok(labels.some(l=>/^BMC ·/.test(l)),'BMC');
 assert.ok(labels.some(l=>/OS management/.test(l)),'OS mgmt');
 assert.ok(labels.some(l=>/DPU OOB/.test(l)),'DPU OOB');
 assert.deepEqual(ports(srv('gb300-compute-tray')).filter(p=>p.startsWith('Cu')),['Cu1','Cu2','Cu3']);
 assert.equal(dataJacks(srv('gb300-compute-tray')).filter(j=>j.conn==='management').length,3);
});

test('compute-tray spec groups still match the faceplate (RJ45 × 3)',()=>{
 const {spec:s,panel:p}=faceplateCounts(srv('gb300-compute-tray'));
 assert.equal(s.RJ45,3);assert.equal(p.RJ45,3);
 for(const c of new Set([...Object.keys(s),...Object.keys(p)]))assert.equal(p[c]??0,s[c]??0,c);
});

// ── Guard: spec port groups still match the faceplate for all 8 day-9 devices ──
test('day-9 spec port groups match the modelled faceplate (connector and count)',()=>{
 const bad:string[]=[];
 const kinds:Record<string,'server'|'power'>={'grand-teton':'server','yosemite-v3':'server','tioga-pass':'server','bryce-canyon':'server','gb300-compute-tray':'server','gb300-power-shelf':'power','orv3-power-shelf':'power','orv3-bbu-shelf':'power'};
 for(const k of Object.keys(kinds)){
  const d=kinds[k]==='server'?srv(k):pwr(k),{spec:s,panel:p}=faceplateCounts(d);
  for(const c of new Set([...Object.keys(s),...Object.keys(p)]))if((s[c]??0)!==(p[c]??0))bad.push(`${k}: ${c} spec ${s[c]??0} vs faceplate ${p[c]??0}`);
 }
 assert.deepEqual(bad,[]);
});

// ── Old saves (rev 5): the full NVL72 rack preset reopens with every cable, setting, fault copy and activity intact ──
test('rev-5 NVL72 rack saves keep every cable, fault copy and activity across the rev-6 bump',async()=>{
 const {gb300Nvl72Preset}=await import('../src/presets.ts');
 const {importActivity}=await import('../src/learn/activity.ts');
 const before=gb300Nvl72Preset();
 const trayBefore=before.devices.find(d=>d.modelKey==='gb300-compute-tray')!;
 const link=before.cables.find(c=>{const t=before.devices.find(d=>d.id===(c.a as {device:string}).device);return t?.modelKey==='gb300-compute-tray';})!;
 const faultDevice={...trayBefore,net:{...(trayBefore.net??{}),ifaces:{Cu1:{ip:'10.0.0.1'}}}} as Device;
 const board={...live(),layoutRev:5,devices:before.devices,racks:before.racks,cables:before.cables,
  netFaults:[{id:'f1',cause:'link-down',target:{device:trayBefore.id,port:'Fo1'},snap:{devices:{[trayBefore.id]:faultDevice},cables:{}}}]};
 const b=parseBoard(JSON.stringify(board)) as Board;
 assert.equal(b.layoutRev,LAYOUT_REV);
 assert.equal(b.devices.length,before.devices.length);
 assert.equal(b.cables.length,before.cables.length);
 for(const c of b.cables)for(const e of [c.a,c.b] as {device:string;port:string}[]){
  const d=b.devices.find(x=>x.id===e.device)!;assert.ok(d,`cable end ${e.device} survived`);
  assert.ok(ports(d as Device).includes(e.port),`${d.name} kept slot ${e.port} for a cabled link`);
 }
 const tray=b.devices.find(d=>d.id===trayBefore.id)!;
 assert.ok(ports(tray as Device).includes('Cu1')&&ports(tray as Device).includes('Cu2')&&ports(tray as Device).includes('Cu3'));
 const faults=(b as Board&{netFaults?:{snap:{devices:Record<string,Device>}}[]}).netFaults!;
 assert.equal(faults.length,1);
 assert.deepEqual(faults[0].snap.devices[trayBefore.id].optics,trayBefore.optics,'fault-copy optics survived');
 assert.equal((faults[0].snap.devices[trayBefore.id].net as {ifaces:Record<string,{ip:string}>})?.ifaces?.Cu1?.ip,'10.0.0.1','fault-copy address survived');
 const ends=[link.a,link.b].map(e=>before.devices.find(d=>d.id===(e as {device:string}).device)!);
 const a=importActivity(JSON.stringify({format:'network-atlas-activity',version:1,id:'a',title:'t',pages:[],initial:{...live(),layoutRev:5,devices:[trayBefore,...ends.filter(d=>d.id!==trayBefore.id)],racks:before.racks,cables:[]},answer:board,items:[{id:'l',group:'g',label:'l',points:1,check:{kind:'link',a:link.a,b:link.b,up:true}},{id:'i',group:'g',label:'i',points:1,check:{kind:'config',device:trayBefore.id,path:'net.ifaces.Cu1.ip',expect:'10.0.0.1'}}]}));
 assert.ok(a.answer&&(a.answer as Board).cables.length===before.cables.length,'activity answer kept its cables');
});
