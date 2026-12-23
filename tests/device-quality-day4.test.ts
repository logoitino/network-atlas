/* Device quality, day 4 (Dec 21, 2026 findings, fixed Dec 23) and the ASR 9902. Sources opened:
   C9800-40 HIG "Front View"/"Rear View" · Firepower 1100 HIG "Front panel"/"Rear panel" · Catalyst 9500 HIG figures 2 and 16 ·
   Cradlepoint E3000 data sheet 2021-08-24 "Interfaces" · ASR 9902 data sheet (datasheet-c78-744663) and ASR 9000 fixed-port HIG. */
import assert from 'node:assert/strict';
import test from 'node:test';
import {make,ports,type Device} from '../src/board.ts';
import {jackLegend,panelSpec} from '../src/panels.ts';
import {ledState} from '../src/anatomy.ts';
import {portDisplayName} from '../src/portNames.ts';
import {physicalPortForSlot} from '../src/physicalPorts.ts';
import {servicePorts} from '../src/service.ts';
import {fanBays} from '../src/hardware.ts';
import {specByKey} from '../src/specs/index.ts';

const dev=(kind:Device['kind'],modelKey:string)=>({...make(kind,0),id:'d',name:'D',modelKey}) as Device;
const face=(d:Device,side:'front'|'rear')=>panelSpec(d,{side});
const labels=(d:Device,side:'front'|'rear')=>face(d,side).jacks.map(j=>j.label).join(' | ');

test('day 4: C9800-40 front carries both consoles, two USB 3.0 ports, SP and both RP ports; LEDs PWR SYS ALM HA; six internal fans',()=>{
 const d=dev('switch','c9800-40'),f=labels(d,'front');
 for(const re of [/Console · RJ-45/,/USB mini-B console/,/USB 3\.0 port 0/,/USB 3\.0 port 1/,/SP service/,/RP · redundancy port \(RJ-45/,/RP · redundancy port \(1G SFP\)/])assert.match(f,re);
 assert.deepEqual(panelSpec(d).legend,['PWR','SYS','ALM','HA']);assert.deepEqual(specByKey('c9800-40')!.fans,{trays:6,hotSwap:false});assert.equal(fanBays(d).length,0,'no fan tray to pull');
 assert.deepEqual(ports(d).filter(p=>p!=='Mgmt0').map(p=>portDisplayName(d,p)),[0,1,2,3].map(n=>`TenGigabitEthernet0/0/${n}`),'the redundancy ports are not data ports');
});
test('day 4: C9500-32C has MGMT, RJ-45 and USB console, and USB 3.0 on the front; five fan modules',()=>{
 const d=dev('switch','c9500-32c'),f=labels(d,'front');
 for(const re of [/MGMT/,/Console · RS-232/,/USB mini-B console/,/USB 3\.0 Type-A/])assert.match(f,re);
 assert.doesNotMatch(labels(d,'rear'),/MGMT|management|Console|USB/i,'and not a second set on the rear');
 assert.equal(fanBays(d).length,5);assert.equal(portDisplayName(d,'Mgmt0'),'GigabitEthernet0/0');
});
test('day 4: FPR-1140 has nothing on the front; ports, consoles and the inlet are on the rear, in the same slots as before',()=>{
 const d=dev('firewall','fpr-1140');
 assert.equal(face(d,'front').jacks.length,0);assert.equal(face(d,'front').extras.filter(e=>e.kind==='led').length,0);
 assert.deepEqual(ports(d).map(p=>portDisplayName(d,p)),[...[1,2,3,4,5,6,7,8,9,10,11,12].map(n=>`Ethernet1/${n}`),'Management1/1']);
 const sv=servicePorts(d);assert.ok(sv.some(p=>p.kind==='console'&&p.face==='rear'));assert.equal(sv.filter(p=>p.kind==='inlet').length,1);assert.equal(sv.find(p=>p.kind==='inlet')!.face,'rear');
});
test('day 4: Cradlepoint E3000-C18B: 1 × 2.5GbE + 9 × GbE + SFP+, no RJ-45 pretends to be the modem, 140 W of 802.3bt',()=>{
 const d=dev('router','cradlepoint-e3000'),s=panelSpec(d),rj=s.jacks.filter(j=>j.conn==='RJ45');
 assert.equal(rj.length,10);assert.equal(rj.filter(j=>j.rate===2.5).length,1);assert.ok(rj.every(j=>!/cell|modem|lte|5g\b/i.test(j.label)),rj.map(j=>j.label).join());
 assert.equal(s.extras.filter(e=>/^Cellular antenna/.test(e.label??'')).length,4);
 const sp=specByKey('cradlepoint-e3000')!;assert.deepEqual(sp.poeBudgetW,{1:140});assert.doesNotMatch(sp.model,/5G/);assert.deepEqual(sp.dimensionsMm,{w:320,d:160,h:44});
 assert.equal(portDisplayName(d,'Cu2'),'wan2');assert.ok(servicePorts(d).some(p=>p.kind==='inlet'));
});
test('ASR 9902: 48 ports with the published numbering, 100G at most, old slots on the same kind of cage',()=>{
 const d=dev('router','asr9902'),by=new Map(ports(d).filter(p=>p!=='Mgmt0').map(p=>[Number(portDisplayName(d,p).split('/').at(-1)),{p,name:portDisplayName(d,p),conn:physicalPortForSlot(d,p)!.connector}]));
 assert.equal(by.size,48);
 for(let n=0;n<48;n++){const want=n<8||n>=40?['TwentyFiveGigE','SFP28']:(n<=11||n>=36)?['HundredGigE','QSFP28']:['TenGigE','SFP+'];assert.deepEqual([by.get(n)!.name,by.get(n)!.conn],[`${want[0]}0/0/0/${n}`,want[1]]);}
 for(let i=1;i<=22;i++)assert.equal(physicalPortForSlot(d,`Fo${i}`)!.connector,i<=16?'SFP+':'QSFP28',`Fo${i}`);
 const sp=specByKey('asr9902')!;assert.match(sp.model,/High-Performance/);assert.equal(sp.psu!.options![0].watts,1600);assert.equal(sp.fans!.trays,3);assert.equal(Math.max(...sp.ports.flatMap(g=>g.speedsG)),100);
});
test('the printed port number is the port, not a breakout lane, on Cisco names; EOS and FBOSS lanes still read as their port',()=>{
 for(const [k,m] of [['switch','c9500-32c'],['router','cisco-8808']] as const){const l=panelSpec(dev(k,m)).jacks.filter(j=>j.type==='qsfp').map(j=>[jackLegend(j),j.label.split(' · ')[0].split('/').at(-1)]);assert.ok(l.length);for(const [a,b] of l)assert.equal(a,b,m);}
 assert.equal(jackLegend({label:'Ethernet29/1',type:'qsfp',conn:'QSFP28'}),'29');assert.equal(jackLegend({label:'eth1/29/1',type:'qsfp',conn:'QSFP28'}),'29');
});
test('day 4: LEDs and buttons: no MODE button on a wireless controller, E3000 lights by their guide, nothing hidden behind another part',()=>{
 assert.ok(!panelSpec(dev('switch','c9800-40')).extras.some(e=>e.kind==='button'));
 const e=dev('router','cradlepoint-e3000'),b={version:1 as const,devices:[e],racks:[],cables:[]};assert.deepEqual(face(e,'front').legend,['PWR','VPN','MC400','MODEM','WI-FI']);
 assert.equal(ledState(b,e,'led:VPN').look,'off');assert.equal(ledState(b,e,'led:MODEM').look,'solid yellow');assert.equal(ledState(b,dev('switch','c9800-40'),'led:EN').look,'off');
 for(const [k,m] of [['switch','c9800-40'],['switch','c9500-32c'],['firewall','fpr-1140'],['router','cradlepoint-e3000'],['router','asr9902']] as const)for(const side of ['front','rear'] as const){
  const x=face(dev(k,m),side).extras.filter(e=>e.kind!=='vent');
  for(let i=0;i<x.length;i++)for(let n=i+1;n<x.length;n++){const p=x[i],q=x[n];assert.ok(!(p.x<q.x+q.w&&q.x<p.x+p.w&&p.y<q.y+q.h&&q.y<p.y+p.h),`${m} ${side}: ${p.text||p.label} over ${q.text||q.label}`);}}
});
test('ASR 9902: odd ports are the top row, so both QSFP-DD cages (11, 39) are on top; FPR-1140 has one fixed fan',()=>{
 const y=new Map(panelSpec(dev('router','asr9902')).jacks.filter(j=>j.slot?.startsWith('Fo')).map(j=>[Number(j.label.split(' ')[0].split('/').at(-1)),j.y]));
 for(let n=0;n<48;n+=2)assert.ok(y.get(n+1)!<y.get(n)!,String(n));
 for(const d of [dev('firewall','fpr-1140'),{...make('firewall',0),modelKey:undefined} as Device])assert.equal(fanBays(d).length,0);assert.deepEqual(specByKey('fpr-1140')!.fans,{trays:1,hotSwap:false});
});
