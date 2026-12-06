import assert from 'node:assert/strict';
import {test} from 'node:test';
import * as T from 'three';
import {blank,make,parseBoard,type Device,type Kind} from '../src/board.ts';
import {applianceModels,references,type ApplianceKind,type Reference} from '../src/references.ts';
import {panelSpec} from '../src/panels.ts';
import {componentsAt,deviceComponents,hwStatus,ledState,moduleOfPort} from '../src/anatomy.ts';
import {deviceOnline,linkDetail,psuBays} from '../src/hardware.ts';
import {inspectMesh,disposeGroup} from '../src/chassis.ts';
import {metaPodPreset} from '../src/presets.ts';
import {rackThermal} from '../src/power.ts';

const all=():Device[]=>[...(Object.keys(applianceModels) as ApplianceKind[]).flatMap(kind=>applianceModels[kind].map(m=>({...make(kind as Kind,0),modelKey:m.key}))),...(Object.keys(references) as Reference[]).map(reference=>({...make('switch',0),reference,modelKey:undefined}))];
const tag=(d:Device)=>`${d.kind}/${d.modelKey??d.reference}`;

test('every model exposes status LED + power (+ console on rack gear); components sit inside their face', ()=>{
 for(const d of all()){
  const cs=deviceComponents(d),kinds=new Set(cs.map(c=>c.kind)),spec=panelSpec(d);
  assert.ok(cs.length>0,tag(d));
  if(d.kind!=='patch'){
   assert.ok(kinds.has('led'),`${tag(d)} status LED`);
   assert.ok(kinds.has('psu')||kinds.has('power-inlet')||spec.jacks.some(j=>/PoE (in|\+ in)|PoE\)|802\.3a[tf] PoE/i.test(j.label)),`${tag(d)} power`);
   // A basic (unmetered) PDU is a passive power strip with no management console.
   // ORv3 power/BBU shelves are managed over the shelf-manager port, not a serial console (QA31a F-3).
   if(spec.shape==='rack'&&spec.u>0&&!['pdu-1u-nema','ms120-48lp'].includes(d.modelKey??'')&&spec.brand!=='Ubiquiti'&&!(d.kind==='power'&&!/^pdu-/.test(d.modelKey??'')))assert.ok(kinds.has('console'),`${tag(d)} console`);
  }
  for(const side of ['front','rear'] as const){
   const s=spec.shape==='rack'?panelSpec(d,{side}):spec;
   for(const c of componentsAt(d,side))assert.ok(c.x>=-s.w/2-.01&&c.x+c.w<=s.w/2+.01&&c.y>=-s.h/2-.01&&c.y+c.h<=s.h/2+.01,`${tag(d)} ${c.id} out of bounds on ${side}`);
  }
  assert.equal(new Set(cs.map(c=>c.id)).size,cs.length,`${tag(d)} unique ids`);
  for(const c of cs)assert.ok(c.what&&c.why,`${tag(d)} ${c.id} explained`);
 }
 const c9300=deviceComponents(make('switch',0));
 assert.ok(c9300.some(c=>c.id==='button:MODE')&&c9300.some(c=>c.id==='module:NM')&&c9300.some(c=>c.id==='led:SYST'));
 const mp2=deviceComponents({...make('switch',0),modelKey:'minipack2'});assert.equal(mp2.filter(c=>c.id.startsWith('module:PIM')).length,8);assert.equal(mp2.filter(c=>c.kind==='psu').length,4);
});

test('ledState follows PSU/fan faults, booting and beacon', ()=>{
 const b=blank(),sw:Device={...make('switch',0),id:'s'};b.devices=[sw];
 assert.equal(ledState(b,sw,'led:SYST').look,'solid green');
 assert.equal(ledState(b,sw,'led:SYST',{booting:true}).blink,true);
 const failed={...sw,hw:{psus:[{slot:2,installed:true,failed:true}]}};
 assert.equal(ledState(b,failed,'led:SYST').look,'solid amber');assert.equal(deviceOnline(failed),true);
 assert.ok(hwStatus(failed).alarms.some(a=>/redundancy lost/.test(a)));
 const dead={...sw,hw:{psus:[{slot:1,installed:false},{slot:2,installed:true,failed:true}]}};assert.equal(deviceOnline(dead),false);assert.equal(ledState(b,dead,'led:SYST').look,'off');
 const nx:Device={...make('switch',0),reference:'nexus-93180yc-fx3',modelKey:undefined,hw:{beacon:true}};assert.equal(ledState(b,nx,'led:BCN').look,'blinking blue');
 const fan={...sw,hw:{fans:[{slot:1,installed:false}]}};const h=hwStatus(fan);assert.ok(h.temps.asic>hwStatus(sw).temps.asic);assert.ok(h.alarms.some(a=>/Fan tray 1/.test(a)));
 const meta={...make('switch',0),modelKey:'wedge100s-32x' as const,hw:{fans:[{slot:2,installed:true,failed:true}]}};assert.equal(ledState(b,meta,'led:FAN').look,'solid amber');
});

test('removing a module downs its ports; fan failures feed rack thermal', ()=>{
 const pod=metaPodPreset(),fsw=pod.devices.find(d=>d.modelKey==='minipack2')!,c=pod.cables.find(x=>x.b.device===fsw.id||x.a.device===fsw.id)!;
 const port=c.a.device===fsw.id?c.a.port:c.b.port,mod=moduleOfPort(fsw,port)!;assert.match(mod,/^PIM\d$/);
 assert.equal(linkDetail(pod,c).up,true);
 fsw.hw={modules:[{slot:mod,installed:false}]};assert.match(linkDetail(pod,c).reason,/module PIM\d removed/);
 const rsw=pod.devices.find(d=>d.name.startsWith('rsw001'))!;rsw.hw={fans:[{slot:1,installed:true,failed:true}]};
 assert.ok(rackThermal(pod,rsw.rack).warnings.some(w=>/fan tray/.test(w)));
});

test('hw state round-trips through parseBoard and legacy psus still map', ()=>{
 const b=blank(),sw:Device={...make('switch',0),id:'s1',name:'S1',psus:[true,false],hw:{fans:[{slot:2,installed:false}],modules:[{slot:'NM',installed:false,model:'C9300-NM-8X'}],beacon:true}};b.devices=[sw];
 const back=parseBoard(JSON.stringify(b)).devices[0];assert.deepEqual(back.hw,sw.hw);assert.deepEqual(psuBays(back).map(p=>p.installed),[true,false]);
 assert.throws(()=>parseBoard(JSON.stringify({...b,devices:[{...sw,hw:{psus:[{slot:0,installed:true}]}}]})),/hardware state/);
});

test('3D: every component has a pickable target; pulled bays carry pull data; blinking LEDs flagged', ()=>{
 const b=blank(),sw:Device={...make('switch',0),id:'s',modelKey:'wedge400',hw:{psus:[{slot:2,installed:false}],beacon:true}};b.devices=[sw];
 const m=inspectMesh(sw,b);
 try{
  const ids=new Set<string>();m.traverse(o=>{if(o.userData?.component)ids.add(o.userData.component);});
  for(const c of deviceComponents(sw))assert.ok(ids.has(c.id),c.id);
  const bay=m.getObjectByName('PSU bay 2')!;assert.equal(bay.userData.pull.out,true);assert.ok(bay.position.length()>0);
  const nx:Device={...make('switch',0),id:'n',modelKey:'arista-7368x4',hw:{beacon:true}};let blink=0;const mx=inspectMesh(nx,b);mx.traverse(o=>{if(o.userData?.blinkLed)blink++;});disposeGroup(mx);
  assert.equal(blink,0,'Arista legend has no beacon LED');
 }finally{disposeGroup(m);}
});

test('v24 review: beacon LED ids, partState, jack legends, plug tags and rear label placement', async ()=>{
 const {BEACON_LED_ID,beaconOn,hasBeacon,partState}=await import('../src/anatomy.ts');
 const {jackLegend,plugTagAnchor}=await import('../src/panels.ts');
 const b=blank();
 for(const d of [make('switch',0),{...make('switch',0),modelKey:'c9200l-24p-4x' as const},{...make('switch',0),modelKey:'c9500-48y4c' as const},{...make('switch',0),reference:'nexus-93180yc-fx3' as const,modelKey:undefined},{...make('switch',0),reference:'cx-8325-jl625a' as const,modelKey:undefined},make('server',0)]){
  assert.ok(hasBeacon(d),`${tag(d)} beacon`);const led=deviceComponents(d).find(c=>c.id===BEACON_LED_ID)!;assert.match(led.label,/beacon/);
  assert.equal(ledState(b,{...d,hw:{beacon:true}},BEACON_LED_ID).look,'blinking blue');assert.equal(ledState(b,d,BEACON_LED_ID).look,'off');
 }
 assert.equal(beaconOn({hw:{beacon:true}}),true);assert.equal(beaconOn({}),false);
 const sw:Device={...make('switch',0),id:'s',hw:{psus:[{slot:2,installed:false}],fans:[{slot:1,installed:true,failed:true}],modules:[{slot:'NM',installed:false}]}};
 assert.match(partState(b,sw,'psu:1')!.meaning,/PSU 1 · OK, \d+ W of 715 W/);assert.match(partState(b,sw,'psu:2')!.meaning,/Empty bay/);
 assert.match(partState(b,sw,'fan:1')!.meaning,/Failed — amber/);assert.match(partState(b,sw,'module:NM')!.meaning,/Empty slot/);
 assert.equal(partState(b,{...sw,hw:{psus:[{slot:1,installed:true,failed:true}]}},'psu:1')!.look,'solid amber');
 assert.equal(jackLegend({label:'Console · RS-232 (RJ-45)',type:'rj45',conn:'management'}),'CON');assert.equal(jackLegend({label:'Mgmt0 · OOB management (RJ-45)',type:'rj45',conn:'management'}),'MGMT');assert.equal(jackLegend({label:'Gi1/0/12',type:'rj45',conn:'RJ45'}),'12');
 const spec=panelSpec(make('switch',0));for(const j of spec.jacks.filter(x=>x.slot)){const t=plugTagAnchor(spec,j);assert.ok(!spec.jacks.some(o=>t.x>o.x&&t.x<o.x+o.w&&t.y-2.5<o.y+o.h&&t.y>o.y),`tag for ${j.label} covers a jack`);}
 const rear=panelSpec(make('switch',0),{side:'rear'}),air=rear.extras.find(e=>/F→B|front-to-back/.test(e.text??''))!;assert.ok(air.x>-rear.w/2+60,'airflow legend clear of the bottom-left brand line');
 const btn=panelSpec(make('switch',0)).extras.find(e=>e.kind==='button')!;assert.equal(btn.text,undefined);assert.equal(btn.label,'MODE');
});
