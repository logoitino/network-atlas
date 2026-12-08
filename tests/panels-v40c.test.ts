/* QA40c part C: device-accuracy fixes for UniFi, Meta/OCP, NVIDIA, servers and desktops (counts, labels, parts; port ids unchanged). */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {make,ports,type Device} from '../src/board.ts';
import {panelSpec} from '../src/panels.ts';
import {portDisplayName} from '../src/portNames.ts';
import {servicePorts} from '../src/service.ts';
import {specFor} from '../src/specs/index.ts';

const dev=(kind:Device['kind'],modelKey:string)=>({...make(kind,0),id:modelKey,modelKey}) as Device;
const face=(d:Device,side?:'front'|'rear')=>panelSpec(d,side?{side}:undefined);
const labels=(d:Device,side?:'front'|'rear')=>{const s=face(d,side);return [...s.jacks.map(j=>j.label),...s.extras.map(e=>e.label??e.text??'')];};
const has=(d:Device,re:RegExp,side?:'front'|'rear')=>labels(d,side).some(l=>re.test(l));
const count=(d:Device,re:RegExp,side?:'front'|'rear')=>labels(d,side).filter(l=>re.test(l)).length;

test('UniFi desktop gateways: factory reset + 0.96" display; UDR7 no USB, internal AC PSU, microSD; UCG-Max USB-C 5 V/5 A',()=>{
 for(const m of ['ucg-ultra','ucg-max','udr7','ux7']){const d=dev('router',m);assert.ok(has(d,/factory reset/i),`${m} reset`);assert.ok(has(d,/0\.96" status display/,'rear')&&!has(d,/0\.96" status display/),`${m} display on the real front, not the port face`);assert.deepEqual(face(d).legend,['STATUS']);}
 const udr=dev('router','udr7');
 assert.equal(face(udr).jacks.filter(j=>j.type==='usb').length,0,'UDR7 has no USB');
 assert.ok(has(udr,/AC power inlet \(internal 50 W PSU/));assert.ok(has(udr,/microSD slot \(64 GB pre-installed/));
 assert.deepEqual(ports(udr),['Cu1','Cu2','Cu3','Cu4','Fo1'],'UDR7 port ids unchanged');
 const max=dev('router','ucg-max');assert.ok(face(max).jacks.some(j=>j.type==='usb'&&/USB-C power \(5 V \/ 5 A/.test(j.label)));assert.ok(!has(max,/DC power input/));
 assert.ok(has(dev('router','udm-pro-max'),/Factory reset/));
 const pm24=dev('switch','usw-pro-max-24-poe');assert.ok(has(pm24,/Factory reset/));assert.ok(has(pm24,/Etherlighting/));
});

test('UniFi switches/cameras: Flex 2.5G PoE++ 64 W, Lite 16 AC inlet, G5 10/100',()=>{
 const flex=dev('switch','usw-flex-25g-8-poe');
 assert.equal(count(flex,/^Port [1-8] \(2\.5 GbE PoE\+\+ 64 W\)$/),8);assert.ok(!has(flex,/PoE\+\)$/));assert.ok(has(flex,/Factory reset/));
 assert.deepEqual(ports(flex).slice(0,10),['Cu1','Cu2','Cu3','Cu4','Cu5','Cu6','Cu7','Cu8','Cu9','Fo1']);
 assert.ok(has(dev('switch','usw-lite-16-poe'),/AC power inlet/,'rear'),'Lite 16 internal AC PSU inlet on the rear');
 for(const m of ['g5-bullet','g5-dome']){const d=dev('ap',m),j=face(d).jacks[0];assert.match(j.label,/10\/100 MbE/);assert.equal(j.rate,0.1);}
 assert.ok(has(dev('ap','g5-bullet'),/Factory reset/));assert.ok(has(dev('ap','g5-bullet'),/Microphone/));
});

test('Meta/OCP: Wedge 100S 4+1 fans and Power/Heartbeat LEDs; Wedge 400 Rackmon; Backpack CMM + SCM',()=>{
 const w=dev('switch','wedge100s-32x');
 assert.equal(face(w).fans,5);assert.equal(specFor(w)?.fans?.trays,5);
 assert.deepEqual(face(w).legend,['PWR','HB']);assert.equal(face(w).extras.filter(e=>e.kind==='led').length,2);
 assert.equal(face(w,'rear').extras.filter(e=>e.kind==='module'&&/^FAN \d/.test(e.text??'')).length,5);
 const w4=dev('switch','wedge400');
 assert.equal(count(w4,/^Rackmon RS-485 [1-3]/),3);assert.equal(count(w4,/^Rackmon GPIO/),1);
 for(const p of ['Fo1','Fo2','Fo3','Fo4','Fo5','Fo6','Fo7','Fo8'])assert.ok(ports(w4).includes(p),p);assert.equal(ports(w4).filter(p=>/^Fo\d+$/.test(p)).length,48,'48 data cages, Rackmon jacks are not data ports');
 assert.ok(!servicePorts(w4).some(p=>/Rackmon/.test(p.label)),'Rackmon jacks are not console ports');
 const bp=dev('switch','backpack');assert.ok(has(bp,/Chassis management module \(CMM/));assert.ok(has(bp,/System control module \(SCM/));
});

test('NVIDIA: GB300 tray front I/O (Mini DP, USB 3.0 + USB 2.0 UART), 2 ConnectX-8 boards × 2 OSFP; SN5600 blue UID',()=>{
 const t=dev('server','gb300-compute-tray');
 assert.ok(has(t,/Mini DisplayPort/));assert.equal(face(t).jacks.filter(j=>j.type==='usb').length,2);
 assert.equal(count(t,/^ConnectX-8 IO board [12] \(2 × 800G OSFP/),2);assert.equal(face(t).jacks.filter(j=>j.conn==='OSFP-RHS').length,4,'CX8 cages are flat-top OSFP-RHS');assert.equal(face(t).jacks.filter(j=>j.conn==='QSFP112').length,2,'BlueField-3 QSFP112');
 assert.deepEqual(['Fo1','Fo2','Fo3','Fo4'].map(p=>portDisplayName(t,p,'label')),['CX8-1','CX8-2','CX8-3','CX8-4']);
 assert.ok(servicePorts(t).some(p=>p.port==='Con2'),'USB 2.0 UART stays the USB console');
 const sn=dev('switch','sn5600'),s=face(sn);assert.deepEqual(s.legend,['STATUS','FAN','PSU','UID']);
 const leds=s.extras.filter(e=>e.kind==='led').sort((a,b)=>a.x-b.x||a.y-b.y);assert.equal(leds[3].fill,'#3b82f6');
});

test('Servers: R660 rear USB 2.0 + 3.0, BOSS-N1, ID button; DL380 Gen11 8 slots / 3 risers, 2 USB, OCP, UID; R760 own faces',()=>{
 const r660=dev('server','r660');
 assert.equal(face(r660).jacks.filter(j=>j.type==='usb').length,2);assert.ok(has(r660,/BOSS-N1/));assert.ok(has(r660,/System ID button \(rear\)/));
 const hp=dev('server','dl380-g11');
 assert.equal(count(hp,/riser · PCIe slot \d$/),8);assert.deepEqual([1,2,3,4,5,6,7,8].map(n=>count(hp,new RegExp(`riser · PCIe slot ${n}$`))),[1,1,1,1,1,1,1,1]);
 assert.equal(count(hp,/^Primary riser/),3);assert.equal(count(hp,/^Secondary riser/),3);assert.equal(count(hp,/^Tertiary riser/),2);
 assert.equal(count(hp,/^USB 3\.0/),2);assert.equal(count(hp,/^OCP 3\.0 slot [12]/),2);assert.ok(has(hp,/^UID$/));assert.ok(has(hp,/NS204i-u/));
 const r760=dev('server','r760');
 assert.deepEqual(['Cu1','Cu2','Cu3','Fo1','Fo2'].map(p=>portDisplayName(r760,p)),['idrac','eno1','eno2','ens3f0','ens3f1'],'R760 names/ids unchanged');
 assert.equal(count(r760,/^Riser [1-4] · PCIe slot \d$/),8);assert.ok(has(r760,/BOSS-N1/));assert.ok(has(r760,/^USB 3\.0$/));assert.ok(has(r760,/^USB 2\.0$/));assert.ok(has(r760,/System ID button/));
 const ps=face(r760).extras.filter(e=>e.kind==='psu');assert.equal(ps.length,2);assert.ok(ps[0].x<0&&ps[1].x>0,'PSU 1 left, PSU 2 right (seen from the rear)');
 const fr=face(r760,'front');assert.equal(fr.extras.filter(e=>/^Drive bay \d+/.test(e.label??'')).length,24);
 for(const re of [/^Front USB 2\.0$/,/iDRAC Direct \(micro-AB USB\)/,/^Front VGA$/])assert.ok(fr.jacks.some(j=>re.test(j.label)),String(re));
 assert.ok(has(r760,/System health \/ ID/,'front'));
 const gen={...make('server',0),id:'g'} as Device;assert.equal(face(gen,'front').extras.filter(e=>/^Drive bay/.test(e.label??'')).length,24,'default server = R760');
});

test('OptiPlex 7010T rear: HDMI 1.4b and 2 × USB 2.0 added; NIC1 and the workstation USB service port unchanged',()=>{
 const pc=dev('workstation','optiplex-7010t');
 assert.ok(has(pc,/^HDMI 1\.4b$/));assert.equal(count(pc,/^USB 2\.0 \(Smart Power On\)/),2);assert.equal(face(pc).jacks.filter(j=>j.type==='usb').length,4);
 assert.equal(portDisplayName(pc,'Cu1'),'NIC1');assert.deepEqual(ports(pc),['Cu1']);
 const usb=servicePorts(pc).find(p=>p.port==='Usb1')!,first=face(pc).jacks.find(j=>j.type==='usb')!;assert.equal(usb.x,first.x);assert.match(first.label,/USB 3\.2 Gen 1 \(1\)/);
});
