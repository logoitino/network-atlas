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
 assert.deepEqual(servicePorts(sw).map(p=>`${p.port}:${p.conn}`),['Con1:RJ45-console','Con2:USB-console','Pwr1:C14','Pwr2:C14']);
 assert.equal(servicePorts(pa).filter(p=>p.conn==='C13').length,24);assert.equal(servicePorts(pa).filter(p=>p.conn==='C19').length,6);
 assert.equal(servicePorts(ts).filter(p=>p.kind==='serial').length,48);assert.deepEqual(servicePorts(lap).map(p=>p.port),['Usb1','Pwr1']);
 for(const d of b.devices)assert.ok(!ports(d).some(p=>/^(Con|Pwr|Out|Ser|Usb)\d/.test(p)),d.name);
 assert.deepEqual(ports(pa),['Cu1']);assert.deepEqual(ports(ts),['Cu1','Cu2','Fo1','Fo2']);
 for(const t of ['console-rollover','console-usbc','pwr-c13-c14','pwr-c19-c20','pwr-nema515-c13','pwr-l630-c19'] as const){assert.ok(CABLE_SPEC[t]);assert.equal(CABLE_TYPES[t].media,t.startsWith('pwr')?'power':'console');}
 assert.ok(deviceComponents(pa).some(c=>c.kind==='power-inlet'));
});

test('power cords: a rack with a PDU powers gear only through corded PSUs; A/B feeds, outlet load, save/reload', ()=>{
 let b=lab();assert.equal(cordManaged(b,b.devices[0]),true);assert.equal(on(b,'sw'),false);assert.equal(on(b,'pa'),true);
 assert.match(deviceChecklist(b,b.devices[0]).find(i=>i.label==='Powered on')!.detail,/cord/);
 assert.equal(acceptsCable(b,{device:'sw',port:'Pwr1'},'pwr-c13-c14').ok,true);assert.equal(acceptsCable(b,{device:'sw',port:'Pwr1'},'pwr-c19-c20').ok,false);
 assert.match(plugCable(b,{device:'sw',port:'Pwr1'},{device:'pa',port:'Out25'},'pwr-c13-c14').reason,/C19/);
 b=plugCable(b,{device:'sw',port:'Pwr1'},{device:'pa',port:'Out1'},'pwr-c13-c14').board!;assert.equal(on(b,'sw'),true);
 b=plugCable(b,{device:'sw',port:'Pwr2'},{device:'pb',port:'Out1'},'pwr-c13-c14').board!;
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
