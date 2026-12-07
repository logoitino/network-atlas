import assert from 'node:assert/strict';
import {test} from 'node:test';
import {blank,make,parseBoard,serializeBoard,ports,type Board,type Device} from '../src/board.ts';
import {plugCable,acceptsCable,deviceChecklist} from '../src/liveGuide.ts';
import {deviceOnline,linkDetail} from '../src/hardware.ts';
import {servicePorts,consoleSource,pduSummary,pduLoad,psuFeeds,syncPowerFeeds,unplugService,serviceTargets,cordManaged} from '../src/service.ts';
import {deviceComponents} from '../src/anatomy.ts';
import {CABLE_SPEC} from '../src/cableSpec.ts';
import {CABLE_TYPES} from '../src/cabling.ts';
import {buildGuide} from '../src/planner/guide.ts';
import {planNetwork} from '../src/planner/index.ts';
import {defaultRequest} from '../src/planner/types.ts';

const R={id:'r',name:'R1',units:42};
const lab=()=>{
 const sw={...make('switch',0),id:'sw',name:'SW1',modelKey:'c9300-48p',rack:'r',unit:10} as Device,sv={...make('server',1),id:'srv',name:'SRV1',modelKey:'r760',rack:'r',unit:20} as Device;
 const pa={...make('power',0),id:'pa',name:'PDU-A',modelKey:'pdu-1u-c13c19',rack:'r',unit:1} as Device,pb={...make('power',1),id:'pb',name:'PDU-B',modelKey:'pdu-1u-c13c19',rack:'r',unit:2} as Device;
 const ts={...make('server',2),id:'ts',name:'TS1',modelKey:'opengear-cm8148',rack:'r',unit:40} as Device,lap={...make('workstation',3),id:'lap',name:'Laptop'} as Device;
 return syncPowerFeeds({...blank(),racks:[R],devices:[sw,sv,pa,pb,ts,lap]} as Board);
};
const on=(b:Board,id:string)=>deviceOnline(b.devices.find(d=>d.id===id)!);

test('service ports: console jacks, PSU inlets, PDU outlets, terminal-server serial ports; never data ports', ()=>{
 const b=lab(),[sw,,pa,,ts,lap]=b.devices;
 assert.deepEqual(servicePorts(sw).map(p=>`${p.port}:${p.conn}`),['Con1:RJ45-console','Con2:USB-console','Pwr1:C16','Pwr2:C16']);
 assert.equal(servicePorts(pa).filter(p=>p.conn==='C13').length,24);assert.equal(servicePorts(pa).filter(p=>p.conn==='C19').length,6);
 assert.equal(servicePorts(ts).filter(p=>p.kind==='serial').length,48);assert.deepEqual(servicePorts(lap).map(p=>p.port),['Usb1','Pwr1']);
 for(const d of b.devices)assert.ok(!ports(d).some(p=>/^(Con|Pwr|Out|Ser|Usb)\d/.test(p)),d.name);
 assert.deepEqual(ports(pa),['Cu1']);assert.deepEqual(ports(ts),['Cu1','Cu2','Fo1','Fo2']);
 for(const t of ['console-rollover','console-usbc','pwr-c13-c14','pwr-c15-c14','pwr-c15-c20','pwr-c19-c20','pwr-nema515-c13','pwr-l630-c19'] as const){assert.ok(CABLE_SPEC[t]);assert.equal(CABLE_TYPES[t].media,t.startsWith('pwr')?'power':'console');}
 assert.ok(deviceComponents(pa).some(c=>c.kind==='power-inlet'));
});

test('power cords: a rack with a PDU powers gear only through corded PSUs; A/B feeds, outlet load, save/reload', ()=>{
 let b=lab();assert.equal(cordManaged(b,b.devices[0]),true);assert.equal(on(b,'sw'),false);assert.equal(on(b,'pa'),true);
 assert.match(deviceChecklist(b,b.devices[0]).find(i=>i.label==='Powered on')!.detail,/cord/);
 // C9300 PWR-C1 PSUs have IEC C16 inlets: a plain C13 cord does not fit (C16 ridge), the notched C15 does (IEC 60320).
 assert.equal(servicePorts(b.devices[0]).find(p=>p.port==='Pwr1')!.conn,'C16');
 assert.equal(acceptsCable(b,{device:'sw',port:'Pwr1'},'pwr-c13-c14').ok,false);assert.equal(acceptsCable(b,{device:'sw',port:'Pwr1'},'pwr-c15-c14').ok,true);assert.equal(acceptsCable(b,{device:'sw',port:'Pwr1'},'pwr-c19-c20').ok,false);
 assert.match(plugCable(b,{device:'sw',port:'Pwr1'},{device:'pa',port:'Out1'},'pwr-c13-c14').reason,/C16/);
 assert.match(plugCable(b,{device:'sw',port:'Pwr1'},{device:'pa',port:'Out25'},'pwr-c15-c14').reason,/C19/);
 assert.ok(plugCable(b,{device:'sw',port:'Pwr1'},{device:'pa',port:'Out25'},'pwr-c15-c20').board,'C15 → C20 feeds a C16 PSU from a C19 outlet');
 b=plugCable(b,{device:'sw',port:'Pwr1'},{device:'pa',port:'Out1'},'pwr-c15-c14').board!;assert.equal(on(b,'sw'),true);
 b=plugCable(b,{device:'sw',port:'Pwr2'},{device:'pb',port:'Out1'},'pwr-c15-c14').board!;
 assert.deepEqual(psuFeeds(b,b.devices[0])!.map(f=>f.feed),['A','B']);assert.ok(deviceChecklist(b,b.devices[0]).find(i=>i.label==='Power cords to PDU')!.done);
 assert.equal(b.cables.length,0,'cords never enter the data plane');assert.equal(b.serviceCables!.length,2);
 assert.ok(pduSummary(b,b.devices[2])!.watts>0);assert.equal(pduLoad(b,b.devices[2]).find(l=>l.outlet==='Out1')!.device,'SW1');
 // PDU A loses power → the switch rides on PSU 2 (feed B); both down → device down, its links lose carrier
 b={...b,devices:b.devices.map(d=>d.id==='pa'?{...d,power:false}:d)};b=syncPowerFeeds(b);assert.equal(on(b,'sw'),true);
 b={...b,devices:b.devices.map(d=>d.id==='pb'?{...d,power:false}:d)};b=syncPowerFeeds(b);assert.equal(on(b,'sw'),false);
 const r=parseBoard(serializeBoard(b));assert.equal(r.serviceCables!.length,2);assert.equal(on(r,'sw'),false);
 const back=syncPowerFeeds({...r,devices:r.devices.map(d=>d.kind==='power'?{...d,power:true}:d)});assert.equal(on(back,'sw'),true);
 const un=unplugService(unplugService(back,back.serviceCables![0].id),back.serviceCables![1].id);assert.equal(on(un,'sw'),false);
 // gear outside a PDU rack is unaffected
 const loose={...blank(),devices:[{...make('switch',0),id:'x',modelKey:'c9300-48p'} as Device]} as Board;assert.equal(on(syncPowerFeeds(loose),'x'),true);
 // a deleted PDU takes its cords with it on reload
 const gone=parseBoard(serializeBoard({...b,devices:b.devices.filter(d=>d.id!=='pa')}));assert.equal(gone.serviceCables!.length,1);
});

test('console cables: device console → terminal server / laptop; CLI source and build-guide check', ()=>{
 let b=lab();
 assert.match(plugCable(b,{device:'sw',port:'Con1'},{device:'srv',port:'Pwr1'},'console-rollover').reason,/mates/);
 assert.ok(serviceTargets(b,'console-rollover',{device:'sw',port:'Con1'}).some(t=>t.device.id==='ts'&&t.port.port==='Ser7'));
 b=plugCable(b,{device:'sw',port:'Con1'},{device:'ts',port:'Ser7'},'console-rollover').board!;
 assert.equal(consoleSource(b,b.devices[0])!.via,'TS1 port 7');assert.equal(b.cables.length,0);
 const rt={...make('router',0),id:'rt',name:'RT1',modelKey:'c8300-2n2s-4t2x'} as Device;b={...b,devices:[...b.devices,rt]};
 assert.equal(servicePorts(b.devices[1]).some(p=>p.kind==='console'),false,'R760: iDRAC/serial over LAN, no RJ-45 console jack');
 b=plugCable(b,{device:'rt',port:'Con1'},{device:'lap',port:'Usb1'},'console-rollover').board!;assert.equal(consoleSource(b,rt)!.via,'Laptop (USB)');
 assert.match(plugCable(b,{device:'sw',port:'Con2'},{device:'lap',port:'Usb1'},'console-usbc').reason,/already has a cord/);
 const pb=planNetwork(defaultRequest('small-business')).board;
 const steps=buildGuide(pb).filter(s=>s.phase==='console'&&s.check);assert.ok(steps.length>0);assert.equal(steps[0].check!(pb).ok,true);assert.match(steps[0].check!(pb).detail,/virtual console/);
 const withTs={...pb,devices:[...pb.devices,{...make('server',9),id:'ts9',name:'TS9',modelKey:'opengear-cm8148'} as Device]};assert.equal(steps[0].check!(withTs).ok,false);
});

test('0U PDUs: AP8868 vertical strip, zeroU side sets the feed, deviceUnits 0, rackPower A/B from PDU ratings', async ()=>{
 const {deviceUnits}=await import('../src/board.ts');const {rackPower}=await import('../src/power.ts');const {pduFeed}=await import('../src/service.ts');
 const R2={id:'r2',name:'R2',units:42};
 const a={...make('power',0),id:'za',name:'PDU 0U L',modelKey:'pdu-0u-ap8868',rack:'r2',unit:1,zeroU:{side:'left' as const}} as Device,bb={...make('power',1),id:'zb',name:'PDU 0U R',modelKey:'pdu-0u-ap8868',rack:'r2',unit:1,zeroU:{side:'right' as const}} as Device;
 const sw={...make('switch',0),id:'s2',name:'SW2',modelKey:'arista-7050dx4-32s',rack:'r2',unit:20} as Device;
 assert.equal(deviceUnits(a),0);assert.equal(pduFeed(a),'A');assert.equal(pduFeed(bb),'B');
 assert.equal(servicePorts(a).filter(p=>p.conn==='C13').length,36);assert.equal(servicePorts(a).filter(p=>p.conn==='C19').length,6);assert.ok(servicePorts(a).some(p=>p.port==='Out42'&&p.conn==='C19'));
 let b=syncPowerFeeds({...blank(),racks:[R2],devices:[a,bb,sw]} as Board);assert.equal(on(b,'s2'),false);
 b=plugCable(b,{device:'s2',port:'Pwr1'},{device:'za',port:'Out1'},'pwr-c13-c14').board!;b=plugCable(b,{device:'s2',port:'Pwr2'},{device:'zb',port:'Out1'},'pwr-c13-c14').board!;
 assert.equal(on(b,'s2'),true);const rp=rackPower(b,'r2');assert.equal(rp.capacityW,16000);assert.equal(rp.usableW,8000);assert.ok(rp.feedLoad!.A.watts>0&&rp.feedLoad!.B.watts>0);
 const r=parseBoard(serializeBoard(b));assert.deepEqual(r.devices.find(d=>d.id==='zb')!.zeroU,{side:'right'});
 const onlyA=syncPowerFeeds({...blank(),racks:[R2],devices:[a,sw]} as Board);assert.ok(rackPower(onlyA,'r2').warnings.some(w=>/no A\/B redundancy/.test(w)));
});

test('module swap: the slot keeps the old card (not installed) until the new one is inserted; optics only in real cages', async ()=>{
 const {moduleSwapSteps}=await import('../src/anatomy.ts');const {opticsForPort}=await import('../src/hardware.ts');const {bayCard}=await import('../src/panels.ts');
 const k={...make('switch',0),id:'k',modelKey:'c9407r'} as Device;const st=moduleSwapSteps({...blank(),devices:[k]},k,'LC2','C9400-LC-48HX');
 const mid={...k,...st[1].device} as Device;assert.equal(bayCard(mid,'LC2')!.pid,'C9400-LC-48U');assert.equal(mid.hw!.modules![0].installed,false);
 const fin={...k,...st[2].device} as Device;assert.equal(bayCard(fin,'LC2')!.pid,'C9400-LC-48HX');assert.equal(fin.hw!.modules![0].installed,true);
 const c={...make('switch',0),modelKey:'c9300-48p'} as Device;assert.deepEqual(opticsForPort(c,'Cu1'),[]);assert.deepEqual(opticsForPort(c,'Sk1'),[]);assert.ok(opticsForPort(c,'Fo1').includes('LR'));
 assert.ok(opticsForPort({...make('switch',0),modelKey:'arista-7060x6-64pe'} as Device,'Fo1').includes('DR8-800'));
});

test('3D swap pose: PSU slides out along its pull axis, latch rotates, reset restores', async ()=>{
 const {applianceMesh,applySwapPose,resetSwapPoses,swapTargets}=await import('../src/chassis.ts');
 const d={...make('switch',0),id:'n',modelKey:'nexus-93180yc-fx3'} as Device;const m=applianceMesh(d,{...blank(),devices:[d]});m.updateMatrixWorld(true);
 const {objects,axis}=swapTargets(m,'psu',1);assert.ok(objects.length===1,'PSU 1 group found');const p0=objects[0].position.clone();
 assert.equal(applySwapPose(m,{part:'psu',slot:1,pose:{out:.16,latch:{part:'release-tab',deg:20,open:true},led:'off'}}),1);
 const moved=objects[0].position.clone().sub(p0);assert.ok(moved.length()>0);assert.ok(moved.clone().normalize().dot(axis)>.9,'moves along the pull axis');
 resetSwapPoses(m);assert.ok(objects[0].position.distanceTo(p0)<1e-9);
 assert.ok(swapTargets(m,'fan',1).objects.length>=1);
});

test('every service jack (PDU outlet, PSU inlet, console, USB) sits on its drawn face, so the 2D hit target is on the jack', async ()=>{
 const {applianceModels}=await import('../src/references.ts');const {panelSpec}=await import('../src/panels.ts');const {servicePorts:sp}=await import('../src/service.ts');const {make:mk}=await import('../src/board.ts');
 const {SERVICE_JACK}=await import('../src/Faceplate.tsx').catch(()=>({SERVICE_JACK:undefined as never}));
 for(const [k,list] of Object.entries(applianceModels as Record<string,{key:string}[]>))for(const m of list){const d={...mk(k as never,0),modelKey:m.key} as never;
  for(const p of sp(d)){const s=panelSpec(d,{side:p.face});assert.ok(Math.abs(p.x)<=s.w/2+.5&&Math.abs(p.y)<=s.h/2+.5,`${m.key} ${p.port} (${p.label}) at ${p.x},${p.y} is off its ${p.face} face ${s.w}×${s.h}`);
   if(SERVICE_JACK)assert.ok(SERVICE_JACK[p.conn],`${m.key} ${p.port}: no hit size for ${p.conn}`);}}
});
