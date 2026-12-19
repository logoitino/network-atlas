import assert from 'node:assert/strict';
import {test} from 'node:test';
import {blank,carrier,make,parseBoard,ports,type Board,type Device,dataPorts} from '../src/board.ts';
import {plugCable,acceptsCable} from '../src/liveGuide.ts';
import {cableTypeProblem} from '../src/cabling.ts';
import {availablePorts,deviceComponents,ledState,moduleOfPort,moduleSlots,partState,portLedState,stackMembers,stackStatus} from '../src/anatomy.ts';
import {breakoutPortName,applianceModels} from '../src/references.ts';
import {linkDetail} from '../src/hardware.ts';
import {panelSpec} from '../src/panels.ts';
import {poeBudget,portStat} from '../src/portTelemetry.ts';

const sw=(id:string,o:Partial<Device>={}):Device=>({...make('switch',0),id,name:id.toUpperCase(),...o}) as Device;

test('new catalog models exist with datasheet sources; Meraki is cloud-managed', ()=>{
 const keys=Object.values(applianceModels).flat();
 for(const k of ['c9200-48p','ex4400-48p','mx68','ms120-48lp','c9407r'])assert.ok(keys.find(m=>m.key===k)?.source?.startsWith('https://'),k);
 assert.equal(keys.find(m=>m.key==='mx68')!.managedBy,'cloud');assert.equal(keys.find(m=>m.key==='ms120-48lp')!.managedBy,'cloud');
 assert.equal(dataPorts(sw('a',{modelKey:'c9200-48p'})).length,54,'48 RJ-45 + 4 SFP+ + 2 StackWise-160');
 assert.equal(dataPorts(sw('a',{modelKey:'ex4400-48p'})).length,54,'48 RJ-45 + 4 SFP28 (EM-4Y) + 2 rear QSFP28');
 assert.equal(dataPorts(sw('a',{modelKey:'ms120-48lp'})).length,52);assert.equal(poeBudget(sw('a',{modelKey:'ms120-48lp'})),370);
 assert.equal(dataPorts({...make('router',0),modelKey:'mx68'} as Device).length,12);
});

test('C9407R: supervisor + line cards are modules; removing a card downs and hides its ports', ()=>{
 const c=sw('c',{modelKey:'c9407r'});
 assert.deepEqual(moduleSlots(c).map(m=>m.slot),['LC1','LC2','SUP3','SUP4','LC5','LC6','LC7']);
 assert.equal(dataPorts(c).length,48+48+8+24+48);
 const gi=ports(c).find(p=>panelSpec(c).jacks.find(j=>j.slot===p)?.label==='GigabitEthernet2/0/7')!;assert.equal(moduleOfPort(c,gi),'LC2');
 const pc={...make('workstation',0),id:'pc',name:'PC',modelKey:'optiplex-7010t'} as Device;let b:Board={...blank(),devices:[c,pc]};
 b=plugCable(b,{device:'c',port:gi},{device:'pc',port:'Cu1'},'cat6-ethernet').board!;assert.equal(carrier(b,b.cables[0]),true);
 const pulled={...c,hw:{modules:[{slot:'LC2',installed:false}]}};b={...b,devices:[pulled,pc]};
 assert.match(linkDetail(b,b.cables[0]).reason,/module LC2 removed/);assert.ok(!availablePorts(pulled).includes(gi));
 assert.match(partState(b,c,'module:LC7')!.meaning,/Blank cover/);assert.match(partState(b,pulled,'module:LC2')!.meaning,/Empty slot/);
 assert.equal(deviceComponents(c).filter(x=>x.kind==='psu').length,8);
});

test('stack cables: only stack ports, same family, STACK LED follows ring health', ()=>{
 const a=sw('a'),z=sw('z'),c=sw('c');let b:Board={...blank(),devices:[a,z,c]};
 assert.equal(acceptsCable(b,{device:'a',port:'Sk1'},'cat6-ethernet').ok,false);assert.equal(acceptsCable(b,{device:'a',port:'Cu1'},'stack-cable').ok,false);
 assert.equal(ledState(b,a,'led:STACK').look,'off');
 b=plugCable(b,{device:'a',port:'Sk1'},{device:'z',port:'Sk2'},'stack-cable').board!;
 assert.equal(carrier(b,b.cables[0]),true);assert.equal(stackStatus(b,a).up,1);assert.equal(ledState(b,a,'led:STACK').look,'solid amber');
 b=plugCable(b,{device:'z',port:'Sk1'},{device:'c',port:'Sk2'},'stack-cable').board!;b=plugCable(b,{device:'c',port:'Sk1'},{device:'a',port:'Sk2'},'stack-cable').board!;
 assert.equal(ledState(b,a,'led:STACK').look,'solid green');assert.deepEqual(stackMembers(b,a).sort(),['a','c','z']);
 const x=sw('x',{modelKey:'c9300x-48hx'});assert.match(cableTypeProblem({...blank(),devices:[a,x]},{device:'a',port:'Sk1'},{device:'x',port:'Sk1'},'stack-cable'),/do not mix/);
 assert.equal(parseBoard(JSON.stringify(b)).cables.length,3);
});

test('breakout: QSFP28 head takes four SFP28 legs with lanes; names follow the platform', ()=>{
 const nx=sw('nx',{reference:'nexus-93180yc-fx3',modelKey:undefined});const servers=[1,2,3,4,5].map(i=>({...make('server',i),id:`s${i}`,name:`S${i}`}) as Device);
 let b:Board={...blank(),devices:[nx,...servers]};const head={device:'nx',port:'Fo1'};
 for(let i=0;i<4;i++){const r=plugCable(b,head,{device:`s${i+1}`,port:'Fo1'},'qsfp28-4x25g-dac');assert.ok(r.board,r.reason);b=r.board!;}
 assert.deepEqual(b.cables.map(c=>c.lane),[1,2,3,4]);assert.ok(b.cables.every(c=>carrier(b,c)));
 assert.equal(plugCable(b,head,{device:'s5',port:'Fo1'},'qsfp28-4x25g-dac').board,undefined,'only four legs');
 assert.equal(portStat(b,servers[0],'Fo1').speed,25000);
 assert.equal(breakoutPortName(nx,'Fo1',3),'Ethernet1/49/3');
 assert.equal(breakoutPortName(sw('w',{modelKey:'wedge100s-32x'}),'Fo5',2),'Ethernet113');
 assert.equal(breakoutPortName(sw('ar',{modelKey:'arista-7050cx3-32s'}),ports(sw('ar',{modelKey:'arista-7050cx3-32s'})).find(p=>/Ethernet1\/1$/.test(panelSpec(sw('ar',{modelKey:'arista-7050cx3-32s'})).jacks.find(j=>j.slot===p)?.label??''))!,4),'Ethernet1/4');
 assert.equal(parseBoard(JSON.stringify(b)).cables.length,4);
 const w4=sw('w4',{modelKey:'wedge400'}),mp=sw('mp',{modelKey:'minipack'});let b2:Board={...blank(),devices:[w4,mp]};
 const r=plugCable(b2,{device:'w4',port:'Fo5'},{device:'mp',port:'Fo1'},'qsfpdd-2x100g-dac');assert.ok(r.board,r.reason);b2=r.board!;assert.equal(portStat(b2,mp,'Fo1').speed,100000);
});

test('per-port LEDs: link, PoE delivery and Meraki/UniFi speed colours', ()=>{
 const s=sw('s'),ap={...make('ap',0),id:'ap',name:'AP'} as Device;let b:Board={...blank(),devices:[s,ap]};
 assert.equal(portLedState(b,s,'Cu1').link.look,'off');
 b=plugCable(b,{device:'s',port:'Cu1'},{device:'ap',port:'Cu1'},'cat6a-ethernet').board!;
 const l=portLedState(b,s,'Cu1');assert.match(l.link.look,/green/);assert.equal(l.poe?.look,'solid green');
 const down={...b,devices:[{...s,disabled:['Cu1']},ap]};assert.match(portLedState(down,down.devices[0],'Cu1').link.meaning,/Administratively down/);
});
