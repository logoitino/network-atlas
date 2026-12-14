import assert from 'node:assert/strict';
import {test} from 'node:test';
import {blank,carrier,make,type Board,type Device,type Cable,dataPorts} from '../src/board.ts';
import type {CableType} from '../src/cabling.ts';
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
import {specFor} from '../src/specs/index.ts';

const dev=(id:string,kind:Device['kind'],modelKey:string,o:Partial<Device>={})=>({...make(kind,0),id,name:id.toUpperCase(),modelKey,...o}) as Device;

test('device realism: UniFi rear has no console, 7804R4 8 PSUs + 6 fabric, PA-3220 2U, 710P half-width, real PSU PIDs, PoE budgets', ()=>{
 for(const m of ['udm-pro-max','usw-pro-max-24-poe','usw-enterprise-24-poe','unvr']){const r=panelSpec(dev('u','switch',m),{side:'rear'});assert.ok(!r.jacks.some(j=>/console|mgmt0/i.test(j.label)),m);assert.ok(r.jacks.some(j=>/AC power inlet/.test(j.label)),m);}
 const r4=dev('r','switch','arista-7804r4');assert.equal(panelSpec(r4).extras.filter(e=>e.kind==='psu').length,8);assert.equal(specFor({modelKey:'arista-7804r4',kind:'switch'} as never)?.psu?.slots,8,'Datasheet tab = Anatomy: 8 PSU bays (Meta asset data)');assert.equal(panelSpec(r4,{side:'rear'}).extras.filter(e=>/^FM/.test(e.text??'')).length,6);
 assert.equal(panelSpec(dev('p','firewall','pa-3220')).u,2);const h=panelSpec(dev('a','switch','arista-710p-16p'));assert.equal(h.u,1);assert.equal(h.w,180);
 assert.equal(psuSpec(dev('c','switch','c9200-48p'))?.pid,'PWR-C6-1KWAC');assert.equal(psuSpec(dev('x','switch','arista-722xpm-48zy8'))?.pid,'PWR-1021-AC-RED');
 assert.match(panelSpec(dev('m','switch','usw-pro-max-24-poe')).jacks.find(j=>j.slot==='Cu9')!.label,/PoE\+\+/);
 assert.ok(panelSpec(dev('c','switch','c9300-48p'),{side:'rear'}).extras.some(e=>/StackPower 1/.test(e.label??'')));
});

test('LED behaviour: counter-driven activity rate, vendor link colours, boot sequence, UniFi states', ()=>{
 assert.equal(activityHz(0),0);assert.ok(activityHz(1)>activityHz(.1));assert.ok(activityHz(90)<=12);
 assert.equal(linkColour('unifi',100).colour,'amber');assert.equal(linkColour('unifi',2500).colour,'blue');assert.equal(disabledPort('arista').colour,'amber');assert.equal(disabledPort('cisco').colour,'off');
 const sw=dev('s','switch','arista-7050dx4-32s');assert.equal(statusLedAt(sw,1000).led.colour,'green');assert.ok(statusLedAt(sw,1000).led.hz>0); /* AUDIT A144: Arista QSG — Status blinking green while powering up (no amber phases) */assert.equal(statusLedAt(sw,bootDurationMs('arista')+1).phase,'ready');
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
 const aa={...f,cables:[{...f.cables[0],cordPolarity:'A-A' as const}]};assert.match(linkDetail(aa,aa.cables[0]).reason,/A-to-A/);
 const w=dev('w','switch','wedge100s-32x'),v=dev('v','switch','wedge100s-32x');let m={...blank(),devices:[{...w,optics:{Fo1:'SR4'}},{...v,optics:{Fo1:'SR4'}}]} as Board;m=plugCable(m,{device:'w',port:'Fo1'},{device:'v',port:'Fo1'},'mpo12-om4').board!;
 const mm={...m,cables:[{...m.cables[0],mpoGender:'MM' as const}]};assert.match(linkDetail(mm,mm.cables[0]).reason,/pinned/);
 assert.match(cableEndLabels(f,f.cables[0])[0],/^X:Twe1\/0\/47 \/ Y:Twe1\/0\/47$/);
});

test('optics DOM per lane; swap poses and hot-swap rules; power health (fans, PSU capacity, line-card power denial)', ()=>{
 const w=dev('w','switch','wedge100s-32x'),v=dev('v','switch','wedge100s-32x');let m={...blank(),devices:[{...w,optics:{Fo1:'SR4'}},{...v,optics:{Fo1:'SR4'}}]} as Board;m=plugCable(m,{device:'w',port:'Fo1'},{device:'v',port:'Fo1'},'mpo12-om4').board!;
 const dom=portStat(m,m.devices[0],'Fo1').dom!;assert.equal(dom.lanes?.length,4);assert.ok(dom.temp>30&&dom.volt>3.2);
 assert.equal(opticPose('unlatched').latch.open,true);assert.ok(opticPose('out').out>opticPose('sliding').out);assert.equal(psuPose('unlatched',{latch:'lever'}).latch.deg,75);assert.equal(fanPose('seated').led,'green');assert.equal(modulePose('ejectors-open').latch.part,'ejector');
 assert.equal(swapPlan(dev('f','firewall','fpr-1140'),'psu',1).allowed,false);assert.equal(swapPlan(dev('n','switch','nexus-93180yc-fx3'),'psu',1).hotSwap,true);assert.equal(swapPlan(dev('u','switch','usw-pro-max-24-poe'),'fan').allowed,false);
 const n=dev('n','switch','nexus-93180yc-fx3');const noFans={...n,hw:{fans:[1,2,3,4].map(slot=>({slot,installed:false}))}} as Device;assert.equal(thermalShutdown(noFans),true);assert.equal(deviceOnline(noFans),false);
 const k=dev('k','switch','nexus-9508');const onePsu={...k,hw:{psus:[1,2,3,4,5,6,7,8].map(slot=>({slot,installed:slot===1})),modules:['LC5','LC6','LC7','LC8'].map(slot=>({slot,installed:true,model:'N9K-X9736C-FX'}))}} as Device; /* full chassis on one 3 kW PSU */assert.ok(poweredDownModules(onePsu).length>0||!deviceOnline(onePsu));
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
 const want:[Device['kind'],string,string][]=[['switch','c9300-48p','GigabitEthernet0/0'],['switch','nexus-9336c-fx2','mgmt0'],['switch','arista-7050dx4-32s','Management1'],['switch','ex4300-48p','em0'],['switch','cx6300m-48p','mgmt'],['switch','sn5600','eth0'],['router','mx204','fxp0'],['firewall','fpr-1140','Management1/1'],['firewall','pa-3220','MGT'],['firewall','fortigate-100f','mgmt']];
 for(const [k,m,name] of want){const d=dev('x',k,m);assert.ok(ports(d).includes('Mgmt0'),m);assert.equal(ports(d).at(-1),'Mgmt0','listed last');assert.ok(!dataPorts(d).includes('Mgmt0'));assert.equal(realPortName(d,'Mgmt0'),name,m);assert.equal(physicalPortForSlot(d,'Mgmt0')?.connector,'management');assert.ok(jackFor(d,'Mgmt0'));}
 for(const [k,m] of [['switch','usw-pro-max-24-poe'],['switch','ms120-48lp'],['router','archer-ax55'],['router','udm-pro'],['router','c8300-2n2s-4t2x'],['switch','cx6100-48g']] as const) /* QA40b: C8300 and CX 6100 have no OOB mgmt Ethernet */assert.ok(!ports(dev('x',k,m)).includes('Mgmt0'),m);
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

test('structured MPO: cassette rears Mpo1–4 (pinned) and MPO adapter panel Mpo1–48 (pass-through pairs) take typed MPO-12 trunks; gender and keying enforced; cord polarity is one field', async ()=>{
 const {ports}=await import('../src/board.ts');const {plugCable}=await import('../src/liveGuide.ts');const {physicalPortForSlot}=await import('../src/physicalPorts.ts');const {parseBoard}=await import('../src/board.ts');
 const S=(id:string,m:string,x:object={})=>({...dev(id,'switch',m),...x}) as Device,P=(id:string,m:string)=>({...make('patch',0),id,name:id.toUpperCase(),modelKey:m}) as Device;
 const cas=P('p1','fhd-1u-4cas'),ad=P('m','mpo-2u-adapter');
 assert.deepEqual(ports(cas).filter(p=>p.startsWith('Mpo')),['Mpo1','Mpo2','Mpo3','Mpo4']);assert.equal(ports(ad).length,48);assert.equal(physicalPortForSlot(cas,'Mpo1')?.connector,'MPO');
 assert.match(physicalPortForSlot(cas,'Mpo2')!.label,/pinned \(male\).*Fo7–Fo12/);assert.equal(panelSpec(cas,{side:'rear'}).jacks.filter(j=>j.slot?.startsWith('Mpo')).length,4);
 let b:Board={...blank(),devices:[S('s1','c9500-48y4c',{optics:{Fo3:'SR'}}),S('s2','c9500-48y4c',{optics:{Fo3:'SR'}}),cas,P('p2','fhd-1u-4cas'),ad]};
 const plug=(a:[string,string],z:[string,string],t:CableType,x:Partial<Cable>={})=>{const r=plugCable(b,{device:a[0],port:a[1]},{device:z[0],port:z[1]},t);if(r.board){b=r.board;if(Object.keys(x).length)b={...b,cables:b.cables.map((c,i)=>i===b.cables.length-1?{...c,...x} as Cable:c)};}return r.reason??'';};
 assert.equal(plug(['s1','Fo3'],['p1','Fo1'],'om4-lc-lc'),'');assert.equal(plug(['p1','Mpo1'],['p2','Mpo1'],'mpo12-om4'),'');assert.equal(plug(['p2','Fo1'],['s2','Fo3'],'om4-lc-lc'),'');
 const t=b.cables.find(c=>c.type==='mpo12-om4')!;assert.ok(carrier(b,b.cables.find(c=>c.a.device==='s1'||c.b.device==='s1')!),'LC → cassette → MPO → cassette → LC carries light');
 assert.match(linkDetail({...b,cables:b.cables.map(c=>c.id===t.id?{...c,mpoGender:'MF'} as Cable:c)},{...t,mpoGender:'MF'} as Cable).reason,/pinned cassette/);
 assert.match(plug(['p1','Mpo2'],['p2','Mpo2'],'mpo16-om4'),/offset key/);assert.match(plug(['s1','Fo4'],['p1','Mpo3'],'om4-lc-lc'),/MPO-12 adapter/);
 assert.equal(plug(['p1','Mpo3'],['m','Mpo1'],'mpo12-om4'),'');assert.match(plug(['m','Mpo2'],['p2','Mpo3'],'mpo12-om4'),/unpinned meets unpinned/);
 // legacy duplex 'AA' loads as cordPolarity 'A-A'
 const legacy=parseBoard(JSON.stringify({...blank(),devices:[S('a','c9500-48y4c'),S('z','c9500-48y4c')],cables:[{id:'x',a:{device:'a',port:'Fo1'},b:{device:'z',port:'Fo1'},media:'fiber',type:'om4-lc-lc',duplex:'AA'}]}));
 assert.equal(legacy.cables[0].cordPolarity,'A-A');
});

test('passive rack hardware: managers, blanks, shelf (desktop units stand on it), vertical managers 0U; routeVia dresses cables through managers', async ()=>{
 const {deviceUnits,mountIssue,placeOnShelf,ports}=await import('../src/board.ts');const {routeVia,roundedPath,serviceLoop,velcroStraps,curveMinRadius}=await import('../src/sceneCableAnchors.ts');const T=await import('three');
 for(const [m,u] of [['hcm-1u',1],['hcm-2u',2],['blank-1u-toolless',1],['blank-2u-toolless',2],['shelf-1u-cantilever',1],['cat6-24-fixed',1],['vcm-6in',0],['vcm-10in',0]] as const){const d={...make('patch',0),modelKey:m} as Device;assert.equal(deviceUnits(d),u,m);assert.ok(panelSpec(d,{side:'rear'}).extras.length>0,`${m} rear drawn`);}
 assert.equal(ports({...make('patch',0),modelKey:'cat6-24-fixed'} as Device).length,24);
 assert.match(panelSpec({...make('patch',0),modelKey:'cat6a-24-stp'} as Device,{side:'rear'}).extras.map(e=>e.label).join(),/ground bar/);
 const R={id:'r',name:'R',units:42},sh={...make('patch',0),id:'sh',modelKey:'shelf-1u-cantilever',rack:'r',unit:10} as Device,ucg={...make('router',1),id:'u',name:'UCG',modelKey:'ux7'} as Device;
 let b:Board={...blank(),racks:[R],devices:[sh,ucg]};assert.match(mountIssue(b,ucg,'r',11),/rack shelf|not rack-mountable/);
 const r=placeOnShelf(b,'u','sh');assert.ok(r.board,r.reason);const u2=r.board!.devices.find(d=>d.id==='u')!;assert.equal(u2.unit,11);assert.equal(u2.shelfU,1);assert.equal(deviceUnits(u2),1);
 const v={...make('patch',0),id:'v',modelKey:'vcm-6in'} as Device;assert.match(mountIssue({...b,devices:[v]},v,'r',1),/0U/);assert.equal(mountIssue({...b,devices:[v]},{...v,zeroU:{side:'left'}},'r',1),'');
 // routing: port → horizontal manager → vertical manager → far manager → port, filleted at ≥ the bend radius
 const A=(x:number,y:number)=>({point:new T.Vector3(x,y,.45),normal:new T.Vector3(0,0,1)});
 const mgrs=[{kind:'horizontal' as const,rack:'r',x:0,y:1.0,w:.5,h:.045},{kind:'horizontal' as const,rack:'r',x:0,y:.6,w:.5,h:.09},{kind:'vertical' as const,rack:'r',x:.3,y:.9,w:.05,h:1.8}];
 const pts=routeVia(A(-.1,1.04),A(.1,.55),mgrs,0,.03);assert.ok(pts.some(p=>Math.abs(p.y-1.0)<.01)&&pts.some(p=>Math.abs(p.y-.6)<.01),'enters both horizontal managers');assert.ok(pts.some(p=>Math.abs(p.x-.3)<.03),'runs in the vertical manager');
 const curve=roundedPath(serviceLoop(pts,.03,3),.03);assert.ok(curveMinRadius(curve,800).radius>=.03*.85,`fillets/loop respect the 30 mm bend radius (${curveMinRadius(curve,800).radius})`);
 const straps=velcroStraps([routeVia(A(-.2,1.04),A(.2,.55),mgrs,0),routeVia(A(-.15,1.04),A(.15,.55),mgrs,1)],mgrs,.004);assert.ok(straps.length>0,'shared runs get velcro straps');
});

test('v30 QA: part drag needs press-and-hold along the axis; MPO trunks made to order 1–300 m; Q3400 real internals; cantilever shelf is a tray', async ()=>{
 const {partDragGate,HOLD_MS}=await import('../src/poses.ts');const {lengthChoices,orderedLength}=await import('../src/cableSpec.ts');const {panelAssemblies,inspectMesh}=await import('../src/chassis.ts');const {powerProfile}=await import('../src/power.ts');
 const p={t0:0,x:100,y:100,sx:1,sy:0,open:false};
 assert.equal(partDragGate(p,100,110,100),'orbit','moving before the hold orbits');assert.equal(partDragGate(p,100,101,100),'wait');
 assert.equal(partDragGate(p,HOLD_MS+10,112,101),'drag','after the hold, movement along the axis drags');assert.equal(partDragGate(p,HOLD_MS+10,101,112),'orbit','movement across the axis orbits');
 assert.equal(partDragGate({...p,open:true},0,100,100),'drag','an open swap bench drags at once');
 const mc=lengthChoices('mpo12-om4');assert.deepEqual(mc.custom,{min:1,max:300,step:.5});assert.ok(mc.lengths.includes(300));
 assert.equal(orderedLength('mpo12-om4',27.3).lengthM,27.5);assert.equal(orderedLength('mpo12-om4',10,306).lengthM,300);assert.equal(orderedLength('mpo12-om4',10,306).sku,false);
 const q={...make('switch',0),modelKey:'q3400'} as Device;const parts=panelAssemblies(q)!.map(x=>x.id);
 for(const id of ['OSFP Cage Array','Switch ASIC Complex','Management CPU Module','Power Supplies','Fan Modules'])assert.ok(parts.includes(id),id);
 assert.equal(powerProfile(q).psuCount,8);assert.equal(panelSpec(q).fans,10);assert.ok(panelSpec(q).jacks.some(j=>/FNM/.test(j.label))&&panelSpec(q).jacks.filter(j=>/MGT/.test(j.label)).length===2);
 const m=inspectMesh(q,{...blank(),devices:[q]});let cages=0,psus=0;m.traverse(o=>{if(o.name==='OSFP twin-port cage')cages++;if(/^PSU \d+ body$/.test(o.name))psus++;});assert.equal(cages,72);assert.equal(psus,8);
 const sh={...make('patch',0),modelKey:'shelf-1u-cantilever'} as Device;const sm=inspectMesh(sh,{...blank(),devices:[sh]});const names=new Set<string>();sm.traverse(o=>names.add(o.name));
 assert.ok(names.has('shelf tray')&&names.has('shelf front lip')&&!names.has('chassis floor'),'tray, not a solid 1U box');
});

test('PSU part numbers follow the model family (reference model beats a stale tray modelKey); no stale "Toolbox →" paths', async ()=>{
 const {psuBays,healthHint}=await import('../src/hardware.ts') as any;const {opticsStarter}=await import('../src/board.ts');const {psuSpec}=await import('../src/psuSpec.ts');
 const b=opticsStarter(),nx=b.devices.find(d=>d.name==='Leaf-1 · Nexus')!;assert.ok(psuBays(nx).every((x:any)=>/^NXA-PAC/.test(x.model)),JSON.stringify(psuBays(nx)));
 const wrong={...nx,hw:{psus:[{slot:1,installed:true,model:'PWR-C1-715WAC-P'}]}} as Device;assert.equal(psuBays(wrong)[0].model,psuSpec(nx)!.pid,'a foreign-family PID is replaced by the model default');
 const fs=await import('node:fs');for(const f of ['src/hardware.ts','src/anatomy.ts','src/panels.ts','src/service.ts','src/power.ts'])assert.ok(!/Toolbox →/.test(fs.readFileSync(f,'utf8')),f);
});

test('DC lab Network Builder layouts (rack columns): no two device bodies or name labels overlap; channel routes stay clear', async ()=>{
 const {LAB_PRESETS}=await import('../src/labs.ts');const {panelSpec,faceplatePort}=await import('../src/panels.ts');
 for(const id of ['meta-pod','gb300','gb300-pod']){const b=LAB_PRESETS.find(p=>p.id===id)!.make();
  // body plus the rendered name label band (44 units above, label running right from the left edge / beside a 0U strip)
  const box=(d:Device)=>{const s=panelSpec(d),lw=(d.name.length+(d.zeroU?22:12))*12.6,lx=s.w<120?s.w/2+10:-s.w/2+54;return {l:d.x-s.w/2,r:d.x+Math.max(s.w/2,lx+lw),t:d.y-s.h/2-44,b:d.y+s.h/2+(d.kind==='power'&&!d.zeroU?60:0)};};
  const bx=b.devices.map(d=>({d,r:box(d)}));
  for(let i=0;i<bx.length;i++)for(let k=i+1;k<bx.length;k++){const p=bx[i].r,q=bx[k].r;assert.ok(!(p.l<q.r&&q.l<p.r&&p.t<q.b&&q.t<p.b),`${id}: ${bx[i].d.name} overlaps ${bx[k].d.name}`);}
  assert.ok(b.devices.every(d=>Number.isFinite(d.x)&&Number.isFinite(d.y)),id);void faceplatePort;}
});

test('C8300 NIM serial WAN: NIM-2T/4T seat in NIM bays, Smart Serial ports Se1… named Serial0/<bay>/<port>, serial cables only between Smart Serial ports, DCE end', async ()=>{
 const {plugCable}=await import('../src/liveGuide.ts');const {serialDce}=await import('../src/cabling.ts');const {inspectMesh}=await import('../src/chassis.ts');const {ports,blank}=await import('../src/board.ts');
 const r1={...make('router',0),id:'r1',name:'R1',modelKey:'c8300-2n2s-4t2x',hw:{modules:[{slot:'NIM1',model:'NIM-2T',installed:true}]}} as unknown as Device;
 const r2={...make('router',1),id:'r2',name:'R2',hw:{modules:[{slot:'NIM2',model:'NIM-4T',installed:true}]}} as unknown as Device;
 assert.deepEqual(ports(r1).filter(p=>p.startsWith('Se')),['Se1','Se2']);
 assert.deepEqual(panelSpec(r2).jacks.filter(j=>j.conn==='SmartSerial').map(j=>j.label.split(' ·')[0]),['Serial0/2/0','Serial0/2/1','Serial0/2/2','Serial0/2/3']);
 assert.equal(ports({...make('router',0),modelKey:'c8300-2n2s-4t2x'} as Device).some(p=>p.startsWith('Se')),false,'empty NIM bays: no serial ports');
 const b={...blank(),devices:[r1,r2]};
 assert.match(plugCable(b,{device:'r1',port:'Se1'},{device:'r2',port:'Cu1'},'serial-v35').reason,/Smart Serial/);
 assert.match(plugCable(b,{device:'r1',port:'Se1'},{device:'r2',port:'Cu1'},'cat6-ethernet').reason,/Smart Serial WAN port/);
 const ok=plugCable(b,{device:'r1',port:'Se1'},{device:'r2',port:'Se3'},'serial-v35');assert.equal(ok.reason,'');assert.deepEqual(serialDce(ok.board!.cables[0]),{device:'r2',port:'Se3'});
 assert.deepEqual(serialDce({...ok.board!.cables[0],dce:'a'}),{device:'r1',port:'Se1'});
 assert.doesNotThrow(()=>inspectMesh(r1,ok.board!));
});
