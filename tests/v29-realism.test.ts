import assert from 'node:assert/strict';
import {test} from 'node:test';
import {blank,carrier,make,type Board,type Device,dataPorts} from '../src/board.ts';
import {plugCable} from '../src/liveGuide.ts';
import {linkDetail,deviceOnline,poweredDownModules,thermalShutdown} from '../src/hardware.ts';
import {portStat} from '../src/portTelemetry.ts';
import {panelSpec} from '../src/panels.ts';
import {activityHz,statusLedAt,bootDurationMs,UNIFI_LED,linkColour,disabledPort} from '../src/ledBehavior.ts';
import {ledState,portLedState,hwStatus} from '../src/anatomy.ts';
import {opticPose,psuPose,fanPose,modulePose,swapPlan} from '../src/poses.ts';
import {cableConnectors,lengthChoices,orderedLength,snapFixedLength,minBendM,breakoutLegLabel,JACKET_OPTIONS,cableTooltip} from '../src/cableSpec.ts';
import {cableEndLabels} from '../src/cabling.ts';
import {psuSpec} from '../src/psuSpec.ts';

const dev=(id:string,kind:Device['kind'],modelKey:string,o:Partial<Device>={})=>({...make(kind,0),id,name:id.toUpperCase(),modelKey,...o}) as Device;

test('device realism: UniFi rear has no console, 7804R4 8 PSUs + 6 fabric, PA-3220 2U, 710P half-width, real PSU PIDs, PoE budgets', ()=>{
 for(const m of ['udm-pro-max','usw-pro-max-24-poe','usw-enterprise-24-poe','unvr']){const r=panelSpec(dev('u','switch',m),{side:'rear'});assert.ok(!r.jacks.some(j=>/console|mgmt0/i.test(j.label)),m);assert.ok(r.jacks.some(j=>/AC power inlet/.test(j.label)),m);}
 const r4=dev('r','switch','arista-7804r4');assert.equal(panelSpec(r4).extras.filter(e=>e.kind==='psu').length,8);assert.equal(panelSpec(r4,{side:'rear'}).extras.filter(e=>/^FM/.test(e.text??'')).length,6);
 assert.equal(panelSpec(dev('p','firewall','pa-3220')).u,2);const h=panelSpec(dev('a','switch','arista-710p-16p'));assert.equal(h.u,1);assert.equal(h.w,180);
 assert.equal(psuSpec(dev('c','switch','c9200-48p'))?.pid,'PWR-C6-1KWAC');assert.equal(psuSpec(dev('x','switch','arista-722xpm-48zy8'))?.pid,'PWR-1021-AC-RED');
 assert.match(panelSpec(dev('m','switch','usw-pro-max-24-poe')).jacks.find(j=>j.slot==='Cu9')!.label,/PoE\+\+/);
 assert.ok(panelSpec(dev('c','switch','c9300-48p'),{side:'rear'}).extras.some(e=>/StackPower 1/.test(e.label??'')));
});

test('LED behaviour: counter-driven activity rate, vendor link colours, boot sequence, UniFi states', ()=>{
 assert.equal(activityHz(0),0);assert.ok(activityHz(1)>activityHz(.1));assert.ok(activityHz(90)<=12);
 assert.equal(linkColour('unifi',100).colour,'amber');assert.equal(linkColour('unifi',2500).colour,'blue');assert.equal(disabledPort('arista').colour,'amber');assert.equal(disabledPort('cisco').colour,'off');
 const sw=dev('s','switch','arista-7050dx4-32s');assert.equal(statusLedAt(sw,1000).led.colour,'amber');assert.equal(statusLedAt(sw,bootDurationMs('arista')+1).phase,'ready');
 const ls=ledState({...blank(),devices:[sw]},sw,'led:STATUS',{bootMs:60_000});assert.ok(ls.blink&&ls.hz===1,ls.look);
 assert.equal(UNIFI_LED.upgrading.alt,'blue');
 const a=dev('a','switch','c9300-48p'),pc=dev('pc','workstation','optiplex-7010t');const b=plugCable({...blank(),devices:[a,pc]},{device:'a',port:'Cu1'},{device:'pc',port:'Cu1'},'cat6-ethernet').board!;
 const pl=portLedState(b,a,'Cu1');assert.ok(pl.link.color);
});

test('cables: connectors, jackets, SKU lengths, too-short DAC, duplex A-to-A, MPO gender, bend radius, leg labels, end labels', ()=>{
 assert.equal(cableConnectors('os2-sc-apc')[0].polish,'APC');assert.equal(cableConnectors('mpo12-om4')[0].key,'up');assert.equal(cableConnectors('mpo12-lc-harness-om4')[1].kind,'lc-duplex');assert.equal(cableConnectors('pwr-c19-c20')[1].kind,'c20');
 assert.ok(JACKET_OPTIONS['om4-lc-lc']!.some(o=>/violet/i.test(o.name)));assert.deepEqual(lengthChoices('sfp28-dac').lengths,[.5,1,1.5,2,2.5,3,5]);assert.equal(lengthChoices('cat6-ethernet').cutToLength,true);
 assert.equal(snapFixedLength('qsfp28-dac',2.2),2.5);assert.equal(snapFixedLength('qsfp28-dac',6),undefined);assert.deepEqual(orderedLength('qsfp28-dac',1.2),{lengthM:1.5,sku:true,fits:true});
 assert.ok(minBendM('cat6-ethernet')>0);assert.equal(breakoutLegLabel(8,3),'C');assert.equal(breakoutLegLabel(4,3),'3');assert.match(cableTooltip('qsfpp-dac'),/40GBASE-CR4/);
 const x=dev('x','switch','c9500-48y4c',{rack:'r',unit:1}),y=dev('y','switch','c9500-48y4c',{rack:'r',unit:40});const R={id:'r',name:'R',units:42};
 let b={...blank(),racks:[R],devices:[x,y]} as Board;b=plugCable(b,{device:'x',port:'Fo1'},{device:'y',port:'Fo1'},'sfp28-dac').board!;assert.ok(carrier(b,b.cables[0]));
 const short={...b,cables:[{...b.cables[0],lengthM:.5}]};assert.match(linkDetail(short,short.cables[0]).reason,/run needs/);
 let f={...blank(),devices:[{...x,rack:''},{...y,rack:''}]} as Board;f=plugCable(f,{device:'x',port:'Fo1'},{device:'y',port:'Fo1'},'os2-lc-lc').board!;
 const aa={...f,cables:[{...f.cables[0],duplex:'AA' as const}]};assert.match(linkDetail(aa,aa.cables[0]).reason,/A-to-A/);
 const w=dev('w','switch','wedge100s-32x'),v=dev('v','switch','wedge100s-32x');let m={...blank(),devices:[{...w,optics:{Fo1:'SR4'}},{...v,optics:{Fo1:'SR4'}}]} as Board;m=plugCable(m,{device:'w',port:'Fo1'},{device:'v',port:'Fo1'},'mpo12-om4').board!;
 const mm={...m,cables:[{...m.cables[0],mpoGender:'MM' as const}]};assert.match(linkDetail(mm,mm.cables[0]).reason,/pinned/);
 assert.match(cableEndLabels(f,f.cables[0])[0],/^X:Fo1 \/ Y:Fo1$/);
});

test('optics DOM per lane; swap poses and hot-swap rules; power health (fans, PSU capacity, line-card power denial)', ()=>{
 const w=dev('w','switch','wedge100s-32x'),v=dev('v','switch','wedge100s-32x');let m={...blank(),devices:[{...w,optics:{Fo1:'SR4'}},{...v,optics:{Fo1:'SR4'}}]} as Board;m=plugCable(m,{device:'w',port:'Fo1'},{device:'v',port:'Fo1'},'mpo12-om4').board!;
 const dom=portStat(m,m.devices[0],'Fo1').dom!;assert.equal(dom.lanes?.length,4);assert.ok(dom.temp>30&&dom.volt>3.2);
 assert.equal(opticPose('unlatched').latch.open,true);assert.ok(opticPose('out').out>opticPose('sliding').out);assert.equal(psuPose('unlatched',{latch:'lever'}).latch.deg,75);assert.equal(fanPose('seated').led,'green');assert.equal(modulePose('ejectors-open').latch.part,'ejector');
 assert.equal(swapPlan(dev('f','firewall','fpr-1140'),'psu',1).allowed,false);assert.equal(swapPlan(dev('n','switch','nexus-93180yc-fx3'),'psu',1).hotSwap,true);assert.equal(swapPlan(dev('u','switch','usw-pro-max-24-poe'),'fan').allowed,false);
 const n=dev('n','switch','nexus-93180yc-fx3');const noFans={...n,hw:{fans:[1,2,3,4].map(slot=>({slot,installed:false}))}} as Device;assert.equal(thermalShutdown(noFans),true);assert.equal(deviceOnline(noFans),false);
 const k=dev('k','switch','nexus-9508');const onePsu={...k,hw:{psus:[1,2,3,4,5,6,7,8].map(slot=>({slot,installed:slot===1}))}} as Device;assert.ok(poweredDownModules(onePsu).length>0||!deviceOnline(onePsu));
 assert.ok(hwStatus(onePsu).alarms.some(a=>/power/i.test(a)));
});

test('v29b: printed port numbers ignore label notes (PoE per port), vendor breakout names, Q3400 twin ports, pull tabs, bend radius', async ()=>{
 const {frontPortNumber}=await import('../src/panels.ts');const {poePort}=await import('../src/portTelemetry.ts');const {breakoutPortName}=await import('../src/references.ts');
 const {pullTabColour}=await import('../src/optics.ts');const {sceneCableCurve,curveMinRadius}=await import('../src/sceneCableAnchors.ts');const T=await import('three');const {ports,dataPorts}=await import('../src/board.ts');
 assert.equal(frontPortNumber('Port 3 (GbE PoE+ 30 W)'),3);assert.equal(frontPortNumber('Ethernet15 (5G · PoE PD in, up to 90 W)'),15);
 const u=dev('u','switch','usw-pro-max-24-poe');assert.ok(['Cu1','Cu9','Cu24'].every(p=>poePort(u,p)));const l8=dev('l','switch','usw-lite-8-poe');assert.equal(poePort(l8,'Cu4'),true);assert.equal(poePort(l8,'Cu5'),false);
 const q=dev('q','switch','q3400');assert.equal(dataPorts(q).length,144);assert.match(panelSpec(q).jacks.find(j=>j.slot==='Fo46')!.label,/^sw23p2 /);
 assert.equal(breakoutPortName({kind:'switch',modelKey:'q3400'} as never,'Fo45',1),'sw23p1s1');
 assert.equal(breakoutPortName({kind:'switch',modelKey:'arista-7050dx4-32s'} as never,'Fo1',3),'Ethernet1/3');
 assert.equal(pullTabColour('LR4','cisco').name,'blue');assert.equal(pullTabColour('SR4','arista').name,'black (SR/SR4)');assert.equal(pullTabColour('CWDM4','generic').name,'green');
 const a={point:new T.Vector3(0,.3,0),normal:new T.Vector3(0,0,1)},b={point:new T.Vector3(.6,.25,0),normal:new T.Vector3(0,0,1)};assert.ok(curveMinRadius(sceneCableCurve(a,b,false,.03)).radius>=.03*.9);
});

test('Mgmt0: real RJ-45 OOB jack on managed switches/routers/firewalls, platform CLI name, Cat6 plugs in, not on UniFi/desktop gear', async ()=>{
 const {ports,dataPorts}=await import('../src/board.ts');const {realPortName}=await import('../src/references.ts');const {physicalPortForSlot}=await import('../src/physicalPorts.ts');const {jackFor}=await import('../src/panels.ts');
 const want:[Device['kind'],string,string][]=[['switch','c9300-48p','GigabitEthernet0/0'],['switch','nexus-9336c-fx2','mgmt0'],['switch','arista-7050dx4-32s','Management1'],['switch','ex4300-48p','em0'],['switch','cx6300m-48p','mgmt'],['switch','sn5600','eth0'],['router','mx204','fxp0'],['router','c8300-2n2s-4t2x','GigabitEthernet0'],['firewall','fpr-1140','Management1/1'],['firewall','pa-3220','MGT'],['firewall','fortigate-100f','mgmt']];
 for(const [k,m,name] of want){const d=dev('x',k,m);assert.ok(ports(d).includes('Mgmt0'),m);assert.equal(ports(d).at(-1),'Mgmt0','listed last');assert.ok(!dataPorts(d).includes('Mgmt0'));assert.equal(realPortName(d,'Mgmt0'),name,m);assert.equal(physicalPortForSlot(d,'Mgmt0')?.connector,'management');assert.ok(jackFor(d,'Mgmt0'));}
 for(const [k,m] of [['switch','usw-pro-max-24-poe'],['switch','ms120-48lp'],['router','archer-ax55'],['router','udm-pro']] as const)assert.ok(!ports(dev('x',k,m)).includes('Mgmt0'),m);
 assert.ok(panelSpec(dev('x','switch','c9300-48p'),{side:'rear'}).jacks.some(j=>j.slot==='Mgmt0'&&/^GigabitEthernet0\/0/.test(j.label)),'C9300 Mgmt0 drawn on the rear beside the console');
 assert.equal(panelSpec(dev('x','firewall','pa-3220'),{side:'rear'}).jacks.filter(j=>/OOB management/.test(j.label)).length,0,'PA-3220: no duplicate rear mgmt (MGT is on the front)');
 const a=dev('a','switch','c9300-48p'),o=dev('o','switch','c9200-48p');const r=plugCable({...blank(),devices:[a,o]},{device:'a',port:'Mgmt0'},{device:'o',port:'Cu1'},'cat6-ethernet');assert.ok(r.board&&carrier(r.board,r.board.cables[0]),r.reason);
});

test('QA: server front = drive bays + control-panel ears; seated-optic wording and articles; rack stability (heaviest lowest)', async ()=>{
 const {seatedPhrase,article}=await import('../src/hardware.ts');const {rackStabilityWarnings,mountWarning,rackPower}=await import('../src/power.ts');
 for(const m of ['r760','r660','dl380-g11']){const f=panelSpec(dev('s','server',m),{side:'front'});assert.match(f.view,/drive bays/,m);assert.ok(!f.extras.some(e=>e.kind==='psu'),`${m} front has no PSUs`);
  assert.ok(f.extras.some(e=>/Power button/.test(e.label??'')),m);assert.ok(f.jacks.some(j=>/iDRAC Direct|iLO service/.test(j.label)),m);assert.ok(f.extras.some(e=>/System ID/.test(e.label??'')),m);}
 assert.equal(seatedPhrase('SR'),'an SR optic');assert.equal(seatedPhrase('LR'),'an LR optic');assert.match(seatedPhrase('T10G'),/^a 10GBASE-T copper transceiver/);assert.equal(seatedPhrase('DAC'),'the DAC plug');
 assert.equal(article('CWDM4'),'a');assert.equal(article('800G'),'an');assert.equal(article('ER4'),'an');
 const R={id:'r',name:'R',units:42};const heavy=dev('h','switch','c9407r',{rack:'r',unit:30}),light=dev('l','switch','c9300-48p',{rack:'r',unit:2});
 const b={...blank(),racks:[R],devices:[heavy,light]} as Board;assert.equal(rackStabilityWarnings(b,'r').length,1);assert.match(rackStabilityWarnings(b,'r')[0],/heaviest gear at the bottom/);assert.ok(rackPower(b,'r').warnings.some(w=>/heaviest/.test(w)));
 assert.match(mountWarning({...b,devices:[light]},{...heavy,rack:''},'r',30),/Rack stability/);assert.equal(mountWarning({...b,devices:[light]},{...heavy,rack:''},'r',1),'');
});
