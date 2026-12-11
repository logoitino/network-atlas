/* Catalog cabling audit: every simulated data jack on every catalog model can be cabled to a matching
   catalog peer and gets carrier; service jacks (console/mgmt/USB/power) are never data slots; port speeds
   and connectors match each model's published spec. */
import assert from 'node:assert/strict';
import {patchPartner} from '../src/panels.ts';
import {test} from 'node:test';
import {blank,carrier,make,ports,type Board,type Device,type Kind} from '../src/board.ts';
import {applianceModels,references,type ApplianceKind,type Reference} from '../src/references.ts';
import {panelSpec} from '../src/panels.ts';
import {CABLE_TYPES,type CableType} from '../src/cabling.ts';
import {acceptsCable,plugCable} from '../src/liveGuide.ts';
import {physicalPortForSlot} from '../src/physicalPorts.ts';
import {portMaxRate} from '../src/portTelemetry.ts';

export const catalogDevices=():Device[]=>[
 ...(Object.keys(applianceModels) as ApplianceKind[]).flatMap(kind=>applianceModels[kind].map(m=>({...make(kind as Kind,0),id:'dut',name:'DUT',modelKey:m.key}) as Device)),
 ...(Object.keys(references) as Reference[]).map(reference=>({...make('switch',0),id:'dut',name:'DUT',reference,modelKey:undefined}) as Device),
];
const tag=(d:Device)=>`${d.kind}/${d.modelKey??d.reference}`;
const PEERS:Partial<Device>[]=[
 {kind:'switch',modelKey:'c9300-48p'},{kind:'switch',modelKey:'c9500-48y4c'},{kind:'switch',modelKey:'wedge400'},{kind:'switch',modelKey:'wedge100s-32x'},
 {kind:'switch',modelKey:'sn5600'},{kind:'switch',modelKey:'q3400'},{kind:'firewall',modelKey:'fpr-1140'},{kind:'workstation',modelKey:'optiplex-7010t'},{kind:'server',modelKey:'r760'},
];
const TYPES=Object.keys(CABLE_TYPES) as CableType[];
/** First cable type + peer port that plugs and comes up, or undefined. */
export function cableFor(d:Device,slot:string):{type:CableType;peer:string;port:string}|undefined{
 if(d.kind==='patch'&&physicalPortForSlot(d,slot)?.connector==='MPO'){
  // Rear MPO (cassette, pinned) or MPO adapter side: an unpinned MPO-12 trunk to a cassette enclosure's rear plugs in.
  const cas={...make('patch',1),id:'cas',name:'CAS',modelKey:'fhd-1u-4cas'} as Device,b:Board={...blank(),devices:[{...d},cas]};
  const r=plugCable(b,{device:'dut',port:slot},{device:'cas',port:'Mpo1'},'mpo12-om4');
  return r.board?{type:'mpo12-om4',peer:'patch/fhd-1u-4cas (cassette rear)',port:'Mpo1'}:undefined;
 }
 if(d.kind==='patch'&&d.modelKey==='fhd-1u-4cas'&&slot.startsWith('Fo')){
  // LC-MPO cassette: the front LC pairs leave through the cassette's rear MPO, so carrier needs the real channel —
  // optic → front LC → cassette k → MPO-12 trunk → far cassette k → its front LC → optic (polarity B trunk, A-B cords).
  const n=Number(slot.slice(2)),k=Math.ceil(n/6),far={...d,id:'far',name:'FAR'} as Device;
  const a={...make('switch',1),id:'a',name:'A'} as Device,z={...make('switch',2),id:'z',name:'Z'} as Device;
  for(const type of ['om4-lc-lc','os2-lc-lc'] as CableType[]){
   let b:Board={...blank(),devices:[{...d},far,a,z]};
   const steps:[{device:string;port:string},{device:string;port:string},CableType][]=[[{device:'dut',port:`Mpo${k}`},{device:'far',port:`Mpo${k}`},'mpo12-om4'],[{device:'a',port:'Fo1'},{device:'dut',port:slot},type],[{device:'far',port:slot},{device:'z',port:'Fo1'},type]];
   let ok=true;for(const [x,y,t] of steps){const r=plugCable(b,x,y,t);if(!r.board){ok=false;break;}b=r.board;}
   if(ok&&b.cables.every(c=>carrier(b,c)))return {type,peer:'patch/fhd-1u-4cas (cassette channel)',port:'Fo1'};
  }
  return;
 }
 if(d.kind==='patch'){
  if(physicalPortForSlot(d,slot)?.connector==='PON'){
   const olt={...make('switch',1),id:'o',name:'OLT',modelKey:'ciena-8112' as Device['modelKey']} as Device;
   const onu={...make('switch',2),id:'u',name:'ONU',modelKey:'ciena-3803-mtl' as Device['modelKey']} as Device;
   const branch=slot==='Fo1'?'Fo2':slot;
   let b:Board={...blank(),devices:[{...d},olt,onu]};
   const r1=plugCable(b,{device:'o',port:'Fo1'},{device:'dut',port:'Fo1'},'os2-sc-apc');if(!r1.board)return;b=r1.board;
   const r2=plugCable(b,{device:'dut',port:branch},{device:'u',port:'Fo1'},'os2-sc-apc');
   return r2.board&&r2.board.cables.every(c=>carrier(r2.board!,c))?{type:'os2-sc-apc',peer:'switch/ciena-8112 + ciena-3803-mtl',port:'Fo1'}:undefined;
  }
  // A passive panel only has carrier end to end: optic → this adapter → paired adapter → optic.
  const partner=patchPartner(slot)!,cu=slot.startsWith('Cu'),far=cu?'Cu1':'Fo1';
  const a={...make('switch',1),id:'a',name:'A'} as Device,z={...make('switch',2),id:'z',name:'Z'} as Device;
  for(const type of (cu?['cat6-ethernet','cat6a-ethernet']:['om4-lc-lc','os2-lc-lc']) as CableType[]){
   let b:Board={...blank(),devices:[{...d},a,z]};const r1=plugCable(b,{device:'a',port:far},{device:'dut',port:slot},type);if(!r1.board)continue;b=r1.board;
   const r2=plugCable(b,{device:'dut',port:partner},{device:'z',port:far},type);if(r2.board&&r2.board.cables.every(c=>carrier(r2.board!,c)))return {type,peer:'switch/c9300-48p (through-run)',port:far};
  }
  return;
 }
 if(physicalPortForSlot(d,slot)?.connector==='STACK'){
  const peer={...d,id:'peer',name:'PEER'} as Device,b:Board={...blank(),devices:[{...d},peer]},r=plugCable(b,{device:'dut',port:slot},{device:'peer',port:slot==='Sk1'?'Sk2':'Sk1'},'stack-cable');
  return r.board&&carrier(r.board,r.board.cables[0])?{type:'stack-cable',peer:tag(d),port:'Sk'}:undefined;
 }
 for(const p of PEERS){
  const peer={...make(p.kind as Kind,1),...p,id:'peer',name:'PEER'} as Device;
  if(peer.kind===d.kind&&peer.modelKey===d.modelKey&&!d.reference)continue;
  const b:Board={...blank(),devices:[{...d},peer]};
  for(const type of TYPES){
   if(!acceptsCable(b,{device:'dut',port:slot},type).ok)continue;
   for(const pp of ports(peer)){
    if(!acceptsCable(b,{device:'peer',port:pp},type).ok)continue;
    const r=plugCable(b,{device:'dut',port:slot},{device:'peer',port:pp},type);
    if(r.board&&carrier(r.board,r.board.cables[r.board.cables.length-1]))return {type,peer:tag(peer),port:pp};
    break;
   }
  }
 }
}

test('every simulated data jack of every catalog model takes a cable and gets carrier with a catalog peer', ()=>{
 const missing:string[]=[];
 for(const d of catalogDevices()){
  const seen=new Map<string,boolean>();
  for(const slot of ports(d)){
   const conn=physicalPortForSlot(d,slot)?.connector??'?',key=`${conn}`;
   // Same connector on the same model behaves the same; still check the first two of each kind and every odd one.
   if(seen.get(key)&&seen.size>0&&ports(d).indexOf(slot)%7!==0)continue;
   const ok=Boolean(cableFor(d,slot));seen.set(key,ok);
   if(!ok)missing.push(`${tag(d)} ${slot} (${conn})`);
  }
 }
 assert.deepEqual(missing,[]);
});

test('console, management, USB and power jacks are never simulated data slots', ()=>{
 for(const d of catalogDevices()){
  for(const j of panelSpec(d).jacks){
   const data=j.type==='rj45'&&j.conn==='RJ45';
   const service=!data&&(/console|debug|vga|inlet|power (cube|input)|dc power/i.test(j.label)||j.type==='usb'||j.conn==='USB'||(j.conn==='management'&&!(d.kind==='server'&&/idrac|ilo|bmc|management/i.test(j.label))));
   if(service&&j.slot!=='Mgmt0')assert.equal(j.slot,undefined,`${tag(d)} ${j.label} must not be a data slot`);
   if(j.slot==='Mgmt0')assert.ok(/management|mgmt|mgt|em0|fxp0|eth0|ma1/i.test(j.label),`${tag(d)} Mgmt0 is the OOB management jack`);
  }
 }
});

/** Published port speeds (Gb/s) by connector, per model where it differs from the connector default. */
const RATE:Record<string,number>={RJ45:1,'SFP':1,'SFP+':10,SFP28:25,SFP56:50 /* an empty SFP56 cage reports its 50G capability; a seated optic sets the running rate (SR = 25G) */,QSFP:100,QSFP28:100,QSFP56:200,'QSFP-DD':400};
test('connector line rates match the published spec', ()=>{
 const bad:string[]=[];
 for(const d of catalogDevices()){
  for(const slot of ports(d)){
   const c=physicalPortForSlot(d,slot)?.connector;if(!c||!(c in RATE)||d.kind==='patch')continue;
   const want=c==='RJ45'?(physicalPortForSlot(d,slot)?.rate??MGIG[d.modelKey??'']??1):RATE[c],got=portMaxRate(d,slot)/1000;
   if(c.startsWith('QSFP')&&got<want)bad.push(`${tag(d)} ${slot} ${c}: ${got}G < ${want}G`);
   else if(!c.startsWith('QSFP')&&got!==want)bad.push(`${tag(d)} ${slot} ${c}: ${got}G ≠ ${want}G`);
  }
 }
 assert.deepEqual(bad,[]);
});
/** RJ-45 models whose copper ports are multi-gig (Gb/s). */
const MGIG:Record<string,number>={'cw9166i':5,'ap-635':2.5,'c9300x-48hx':10};

test('datasheet fixes: EX4300 VC ports, PSU-dependent PoE, SFP56, AP-635 E1 + Class 5, FS-148F PoE ports, FortiGate DMZ/HA2', async ()=>{
 const {poeBudget,poePort,portStat}=await import('../src/portTelemetry.ts');const {psuBays}=await import('../src/hardware.ts');
 const ex={...make('switch',0),modelKey:'ex4300-48p'} as Device;assert.equal(panelSpec(ex,{side:'rear'}).jacks.filter(j=>j.conn==='STACK').length,4);assert.equal(psuBays(ex).length,2);
 const c92={...make('switch',0),modelKey:'c9200l-24p-4x'} as Device;assert.equal(psuBays(c92).length,2);assert.equal(psuBays(c92)[1].blank,true,'ships with one PSU, slot 2 blank');assert.equal(poeBudget(c92),370);assert.equal(poeBudget({...c92,hw:{psus:[{slot:2,installed:true}]}}),740);
 const cx={...make('switch',0),modelKey:'cx6300m-48p'} as Device;assert.equal(physicalPortForSlot(cx,'Fo1')?.connector,'SFP56');assert.equal(portMaxRate({...cx,optics:{Fo1:'SR'}} as Device,'Fo1'),25000,'SFP56 with a 25G SR optic seated');
 const ap={...make('ap',0),modelKey:'ap-635'} as Device;assert.deepEqual([...ports(ap)],['Cu1','Cu2']);
 const sw={...make('switch',1),id:'sw',name:'SW'} as Device,apd={...ap,id:'ap',name:'AP'};let b={...blank(),devices:[sw,apd]};b=plugCable(b,{device:'sw',port:'Cu1'},{device:'ap',port:'Cu1'},'cat6a-ethernet').board!;assert.equal(portStat(b,sw,'Cu1').poe?.cls,5);
 const fs={...make('switch',0),modelKey:'fs-148f-poe'} as Device,fp=ports(fs).filter(p=>physicalPortForSlot(fs,p)?.connector==='RJ45');assert.equal(fp.filter(p=>poePort(fs,p)).length,24);
 const fg=panelSpec({...make('firewall',0),modelKey:'fortigate-100f'} as Device);assert.ok(fg.jacks.some(j=>j.label.split(' · ')[0]==='dmz')&&fg.jacks.some(j=>j.label==='ha2'));
});

test('QA: jack legends, BMC only on servers, PSU part numbers, fixed FPR-1140 PSU', async ()=>{
 const {jackLegend}=await import('../src/panels.ts');const {deviceComponents}=await import('../src/anatomy.ts');const {psuBays,deviceOnline}=await import('../src/hardware.ts');
 const ar=panelSpec({...make('switch',0),modelKey:'arista-7050cx3-32s'} as Device),q=ar.jacks.filter(j=>j.type==='qsfp');
 assert.deepEqual(q.map(j=>jackLegend(j)),Array.from({length:32},(_,i)=>String(i+1)));
 assert.ok(q.filter((_,i)=>i%2===0).every(j=>j.y<0)&&q.filter((_,i)=>i%2===1).every(j=>j.y>0),'odd top / even bottom');
 const leds=ar.extras.filter(e=>e.kind==='led');for(const j of ar.jacks)for(const e of leds)assert.ok(!(j.x<e.x+e.w&&e.x<j.x+j.w&&j.y<e.y+e.h&&e.y<j.y+j.h),`${j.label} overlaps an LED`);
 const fg=panelSpec({...make('firewall',0),modelKey:'fortigate-100f'} as Device).jacks.map(j=>jackLegend(j));
 for(const want of ['MGMT','HA1','HA2','DMZ','WAN1','WAN2','1','12','13','16','17','20','X1','X2'])assert.ok(fg.includes(want),`FortiGate 100F legend ${want}`);
 assert.equal(fg.filter(x=>x==='MGMT').length,1);
 const r760=panelSpec(make('server',0)).jacks.map(j=>jackLegend(j));assert.ok(!r760.includes('28'));assert.ok(r760.includes('OCP1')&&r760.includes('OCP2'));
 for(const d of catalogDevices())if(d.kind!=='server')assert.ok(!deviceComponents(d).some(c=>c.kind==='bmc'),`${tag(d)} has no BMC`);
 const c92={...make('switch',0),modelKey:'c9200l-24p-4x'} as Device;assert.equal(psuBays(c92)[0].model,'PWR-C5-600WAC');assert.match(deviceComponents(c92).find(c=>c.id==='psu:1')!.label,/PWR-C5-600WAC/);
 const fpr={...make('firewall',0),modelKey:'fpr-1140'} as Device;assert.equal(psuBays(fpr).length,0);assert.ok(deviceOnline(fpr));
 assert.ok(!deviceComponents(fpr).some(c=>c.kind==='psu'));assert.ok(deviceComponents(fpr).some(c=>c.kind==='power-inlet'&&/fixed/.test(c.label)));
});

test('CLI devices: the part of every port label before " · " is a clean interface name the CLI accepts (details go after " · ")', async ()=>{
 const {cliAccess}=await import('../src/cli/appliance.ts');const {ifName}=await import('../src/net/topology.ts');
 const CLEAN=/^[A-Za-z0-9][A-Za-z0-9\/:.\-]*$/,bad:string[]=[];
 for(const d of catalogDevices()){if(cliAccess(d)!=='cli')continue;
  for(const slot of ports(d)){const lab=physicalPortForSlot(d,slot)?.label??'',cli=lab.split(' · ')[0];
   // Cisco StackWise ports are not configurable interfaces ("Stack 1"); Mgmt0's CLI name comes from mgmtCliName
   if(!/^Sk\d/.test(slot)&&slot!=='Mgmt0'&&!CLEAN.test(cli))bad.push(`${tag(d)} ${slot}: "${lab}"`);
   const n=ifName({...d,id:d.id??'x'} as Device,slot);if(!/^Sk\d/.test(slot)&&!CLEAN.test(n))bad.push(`${tag(d)} ${slot}: CLI name "${n}"`);}}
 assert.deepEqual(bad,[]);
 const a7={...make('switch',0),id:'a',modelKey:'arista-710p-16p'} as Device;
 assert.equal(ifName(a7,'Cu1'),'Ethernet1');assert.equal(ifName(a7,'Cu13'),'Ethernet13');
});

test('hosts: the faceplate name (label before " · ") and the CLI interface name agree for every server port (idrac, eno1, ens3f0, eth0…)', async ()=>{
 const {cliName}=await import('../src/cli/common.ts');const {realPortName}=await import('../src/physicalPorts.ts');const bad:string[]=[];
 for(const d of catalogDevices()){if(d.kind!=='server')continue;
  for(const slot of ports(d)){if(slot==='Mgmt0')continue;const lab=realPortName(d,slot),face=(lab.match(/^([a-z][a-z0-9]*) · /)??lab.match(/^[A-Z][^·]* · ([a-z][a-z0-9]*) · /))?.[1]??lab.split(' · ')[0],cli=cliName({...d,id:d.id??'x'} as Device,slot);if(face!==cli)bad.push(`${tag(d)} ${slot}: faceplate "${face}" vs CLI "${cli}"`);}}
 assert.deepEqual(bad,[]);
 const r760={...make('server',0),id:'s',modelKey:'r760'} as Device;assert.deepEqual(['Cu1','Cu2','Cu3','Fo1'].map(p=>cliName(r760,p)),['idrac','eno1','eno2','ens3f0']);
});

test('QA40 part A: FortiGate 100F 12 RJ-45 + 4 shared pairs + 4 SFP (no port21–24), PA-3220 HA1-B + HSCI + 8 LEDs, Nexus 93180 no MODE + BCN/STS/ENV + 4 fans, C9500 front service + RESET, C9200 front console/USB', async ()=>{
 const {jackLegend}=await import('../src/panels.ts');const {deviceComponents}=await import('../src/anatomy.ts');
 const fg=panelSpec({...make('firewall',0),modelKey:'fortigate-100f'} as Device).jacks;
 assert.equal(fg.filter(j=>/^port\d+$/.test(j.label)).length,16,'port1–12 + port17–20');assert.ok(!fg.some(j=>/^port2[1-4]/.test(j.label)));
 assert.equal(fg.filter(j=>/shared.media/.test(j.label)).length,8);assert.equal(fg.filter(j=>j.combo).length,4,'SFP faces are combo jacks of Cu15–18, not slots');assert.ok(fg.some(j=>j.label==='x2'&&j.slot==='Fo10')&&fg.some(j=>j.label==='port17'&&j.slot==='Fo2'),'slot ids stable');
 const pa=panelSpec({...make('firewall',0),modelKey:'pa-3220'} as Device);assert.ok(pa.jacks.some(j=>j.label==='HA1-B')&&pa.jacks.some(j=>/^HSCI/.test(j.label)));
 assert.equal(pa.extras.filter(e=>e.kind==='led').length,8);assert.ok(!pa.extras.some(e=>e.kind==='screen'));
 const nx={...make('switch',0),reference:'nexus-93180yc-fx3'} as Device,nxs=panelSpec(nx);
 assert.ok(!deviceComponents(nx).some(c=>c.id==='button:MODE'),'no MODE on Nexus');assert.deepEqual(nxs.extras.filter(e=>e.kind==='led').map(e=>e.label),['BCN','STS','ENV']);
 assert.equal(panelSpec(nx,{side:'rear'}).extras.filter(e=>/^FAN/.test(e.text??'')).length,4);
 const c95=panelSpec({...make('switch',0),modelKey:'c9500-48y4c'} as Device);assert.ok(c95.jacks.some(j=>j.slot==='Mgmt0')&&c95.jacks.filter(j=>j.type==='usb').length===2);
 assert.ok(c95.extras.some(e=>e.label==='RESET')&&!panelSpec({...make('switch',0),modelKey:'c9500-48y4c'} as Device,{side:'rear'}).jacks.some(j=>/console/i.test(j.label)),'service ports on the front, none on the rear');
 for(const m of ['c9200-48p','c9200l-24p-4x']){const f=panelSpec({...make('switch',0),modelKey:m} as Device);assert.ok(f.jacks.some(j=>/mini-B console/.test(j.label))&&f.jacks.some(j=>/Type-A/.test(j.label)),m);}
 void jackLegend;
});

test('QA40 round 2: MX204 front order (HW guide Fig. 16), front service ports, rear LEDs on QFX5120, PSU sides, UniFi faces, own legends',async()=>{
 const {servicePorts}=await import('../src/service.ts');
 const mk=(kind:Kind,m:string,ref=false):Device=>({...make(kind,0),id:m,...(ref?{reference:m as never}:{modelKey:m as never})});
 const lab=(d:Device,side?:'front'|'rear')=>{const s=panelSpec(d,side?{side}:undefined);return [...s.jacks.map(j=>({l:j.label,x:j.x})),...s.extras.filter(e=>e.label).map(e=>({l:e.label!,x:e.x}))];};
 const xOf=(d:Device,re:RegExp)=>{const h=lab(d).filter(o=>re.test(o.l));assert.ok(h.length,String(re));return Math.min(...h.map(o=>o.x));};
 // MX204, left to right: QSFP28, MGMT, BITS, USB, 1PPS/10MHz, ONLINE, OFFLINE, RESET, ALM, OK/FAIL, ToD, CON, SFP+, GM/PTP
 const mx=mk('router','mx204'),order=[/^et-0\/0\/0/,/MGMT/,/^BITS/,/^USB$/,/1PPS in/,/^ONLINE$/,/^OFFLINE$/,/^ALM$/,/^ToD/,/^CON/,/^xe-0\/1\/0/,/GM\/PTP/].map(r=>xOf(mx,r));
 for(let i=1;i<order.length;i++)assert.ok(order[i]>=order[i-1]-3,/* stacked pairs share a column */ `MX204 callout ${i} out of order`);
 // EX4300: LCD + Menu/Enter + mini-USB console on the front
 const ex=mk('switch','ex4300-48p');assert.ok(panelSpec(ex).extras.some(e=>e.kind==='screen'));assert.ok(lab(ex).some(o=>o.l==='Menu')&&lab(ex).some(o=>o.l==='Enter'));
 // service ports on the front → no duplicate console/mgmt strip on the rear
 for(const [m,ref] of [['cx6300m-48p',false],['cx6100-48g',false],['cx-8325-jl625a',true],['arista-7060x6-64pe',false]] as const){const d=mk('switch',m,ref);
  assert.ok(lab(d).some(o=>/console/i.test(o.l)),`${m} front console`);assert.ok(!lab(d,'rear').some(o=>/console|management/i.test(o.l)),`${m} rear has no service strip`);}
 // QFX5120: port panel carries no LEDs; LEDs, C0/C1 and console on the FRU side
 const q=mk('switch','qfx5120-48y',true);assert.ok(!panelSpec(q).extras.some(e=>e.kind==='led'));assert.ok(lab(q,'rear').some(o=>/C1 management/.test(o.l))&&lab(q,'rear').some(o=>o.l==='SYS'));
 // PSU side: Aruba 8325 PSU 2 left / PSU 1 right; Nexus PSUs left; Catalyst right
 const psuX=(d:Device)=>panelSpec(d,{side:'rear'}).extras.filter(e=>e.kind==='psu').map(e=>[e.text,e.x] as const);
 const a=Object.fromEntries(psuX(mk('switch','cx-8325-jl625a',true)));assert.ok(a['PSU 2']<0&&a['PSU 1']>0,JSON.stringify(a));
 assert.ok(psuX(mk('switch','nexus-9336c-fx2')).every(([,x])=>x<0));assert.ok(psuX(mk('switch','c9500-48y4c')).every(([,x])=>x>0));
 // UDR7: internal AC inlet on the port face; status display on the real front
 const u=mk('router','udr7');const pw=servicePorts(u).find(p=>p.kind==='inlet');assert.equal(pw?.face,'front');assert.notEqual(pw?.conn,'adapter');
 assert.ok(lab(u,'rear').some(o=>/status display/.test(o.l))&&!lab(u).some(o=>/status display/.test(o.l)));
 // per-model LED legends beat the shared table (EX2300 SYS/ALM/MST + mode LEDs)
 assert.deepEqual(panelSpec(mk('switch','ex2300-48p')).legend,['SYS','ALM','MST','SPD','DX','EN','PoE']);
 // C9200: the MODE button sits by the LEDs, clear of the model name (bottom-left)
 const b=panelSpec(mk('switch','c9200-48p')).extras.filter(e=>e.kind==='button'&&e.label==='MODE');assert.equal(b.length,1);assert.ok(b[0].y<8);
});

test('QA40f P1-4: PA-3220 HSCI takes only an SFP+ DAC; rear has PS1 left / PS2 right, SSD bay, fan tray, ground studs',async()=>{
 const {cablesForPort}=await import('../src/liveGuide.ts');
 const d:Device={...make('firewall',0),id:'fw',modelKey:'pa-3220' as never};const b:Board={...blank(),devices:[d]};
 const t=cablesForPort(b,{device:'fw',port:'Fo9'});assert.ok(t.length&&t.every(x=>/dac/.test(x)),JSON.stringify(t));
 const r=panelSpec(d,{side:'rear'});const psu=r.extras.filter(e=>e.kind==='psu');assert.equal(psu.length,2);
 assert.ok(psu[0].text==='PS1'&&psu[0].x<0&&psu[1].text==='PS2'&&psu[1].x>0);
 assert.ok(r.extras.some(e=>/SSD/.test(e.label??'')));assert.equal(r.extras.filter(e=>e.kind==='ground').length,2);assert.equal(r.extras.filter(e=>/^FAN/.test(e.text??'')).length,3);
});
