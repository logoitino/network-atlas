import assert from 'node:assert/strict';
import {test} from 'node:test';
import {blank,floorRows,make,parseBoard,rackLabel,type Board,type Device,type Kind} from '../src/board.ts';
import {applianceModels,references,type ApplianceKind,type Reference} from '../src/references.ts';
import {panelFace,panelSpec} from '../src/panels.ts';
import {FIXED_PSU,BTU_PER_W,ORV3_SHELF_W,PDU_FEED_W,deviceAirflow,devicePower,powerProfile,rackPower,rackThermal} from '../src/power.ts';
import {metaPodPreset} from '../src/presets.ts';

const all=():Device[]=>[...(Object.keys(applianceModels) as ApplianceKind[]).flatMap(kind=>applianceModels[kind].map(m=>({...make(kind as Kind,0),modelKey:m.key}))),...(Object.keys(references) as Reference[]).map(reference=>({...make('switch',0),reference,modelKey:undefined}))];

test('every model has a power profile; actual draw follows power, PSUs and traffic', ()=>{
 for(const d of all()){const p=powerProfile(d);assert.ok(p&&p.maxW>=p.typicalW,`${d.modelKey??d.reference}`);}
 const sw=make('switch',0),p=devicePower(sw);
 assert.equal(p.actualW,p.typicalW);assert.equal(devicePower(sw,{traffic:1}).actualW,p.maxW);
 assert.equal(devicePower({...sw,power:false}).actualW,0);
 assert.equal(devicePower({...sw,psus:[false,false]}).actualW,0);
 assert.equal(devicePower({...sw,psus:[true,false]}).psus.installed,1);
 assert.equal(devicePower(sw).psus.redundant,true);
});

function rackWith(devs:Partial<Device>[],standard?:'orv3'):Board{
 const b=blank();b.racks=[{id:'r1',name:'R1',units:44,...(standard?{standard}:{})}];
 b.devices=devs.map((x,i)=>({...make((x.kind??'switch') as Kind,i),id:`d${i}`,name:`dev${i}`,rack:'r1',unit:1+i*8,...x}) as Device);return b;
}

test('rackPower: 19-inch A/B PDUs (N+N) and ORv3 busbar shelves', ()=>{
 const small=rackPower(rackWith([{modelKey:'c9300-48p'}]),'r1');
 assert.equal(small.feeds,'A/B');assert.equal(small.capacityW,2*PDU_FEED_W);assert.equal(small.usableW,PDU_FEED_W);assert.equal(small.overloaded,false);assert.deepEqual(small.warnings,[]);
 const heavy=rackPower(rackWith([{modelKey:'minipack2'},{modelKey:'minipack2'},{modelKey:'minipack2'},{modelKey:'minipack2'}]),'r1');
 assert.ok(heavy.drawW>PDU_FEED_W);assert.ok(heavy.warnings.some(w=>/not redundant/.test(w)));
 const single=rackPower(rackWith([{kind:'firewall',modelKey:'fpr-1140'}]),'r1');assert.ok(single.warnings.some(w=>/single PSU/.test(w)));
 const pod=rackPower(rackWith([{kind:'power',modelKey:'orv3-power-shelf'},{kind:'power',modelKey:'orv3-bbu-shelf'},{kind:'server',modelKey:'yosemite-v3'}],'orv3'),'r1');
 assert.equal(pod.feeds,'busbar 48V');assert.equal(pod.capacityW,ORV3_SHELF_W);assert.ok(pod.holdupS!>0);assert.deepEqual(pod.warnings,[]);
 const dark=rackPower(rackWith([{kind:'server',modelKey:'yosemite-v3'}],'orv3'),'r1');assert.ok(dark.warnings.some(w=>/unpowered/.test(w)));
 const gt=rackPower(rackWith([{kind:'power',modelKey:'orv3-power-shelf'},{kind:'server',modelKey:'grand-teton'},{kind:'server',modelKey:'grand-teton'},{kind:'server',modelKey:'grand-teton'}],'orv3'),'r1');assert.ok(gt.overloaded);
});

test('rackThermal: heat in BTU/hr, reversed airflow and open U warnings', ()=>{
 const b=rackWith([{modelKey:'c9300-48p'},{modelKey:'wedge100s-32x',airflow:'back-to-front'}]);
 const t=rackThermal(b,'r1');
 assert.equal(t.heatBtu,Math.round(t.heatW*BTU_PER_W));assert.ok(t.exhaustC>t.inletC);
 assert.ok(t.warnings.some(w=>/dev1 exhausts into the cold aisle/.test(w)));
 b.racks[0].blanking=false;assert.ok(rackThermal(b,'r1').warnings.some(w=>/blanking/.test(w)));
 assert.equal(deviceAirflow(make('ap',0)),'none');
 const saved=JSON.parse(JSON.stringify(b));saved.racks[0].row='B';
 const back=parseBoard(JSON.stringify(saved));assert.equal(back.racks[0].blanking,false);assert.equal(back.racks[0].row,'B');assert.equal(back.devices[1].airflow,'back-to-front');
 assert.throws(()=>parseBoard(JSON.stringify({...saved,devices:[{...saved.devices[0],airflow:'sideways'}]})));
});

test('rack labels and floor rows', ()=>{
 const b=metaPodPreset();b.racks[1].row='B';b.racks[2].row='B';
 assert.equal(rackLabel(b,b.racks[0].id),'Row A · Rack A01');assert.equal(rackLabel(b,b.racks[2].id),'Row B · Rack B02');
 assert.deepEqual(floorRows(b).map(r=>[r.row,r.flipped,r.racks.length]),[['A',false,1],['B',true,2]]);
});

test('every model has both faces; default panelSpec is unchanged', ()=>{
 for(const d of all()){
  const def=panelSpec(d),face=panelFace(def),tag=`${d.modelKey??d.reference}`;
  assert.equal(panelSpec(d,{side:face}),def,tag);
  const other=panelSpec(d,{side:face==='front'?'rear':'front'});
  assert.equal(other.w,def.w,tag);assert.equal(other.h,def.h,tag);assert.ok(other.extras.length>0,tag);
  assert.ok(other.jacks.every(j=>!j.slot||def.rearJacks?.includes(j)),`${tag}: the other face carries only its declared rear ports as simulated slots`);
  for(const r of [...other.jacks,...other.extras])assert.ok(r.x>=-other.w/2-.01&&r.x+r.w<=other.w/2+.01&&r.y>=-other.h/2-.01&&r.y+r.h<=other.h/2+.01,`${tag} ${'label' in r?r.label:r.text} out of bounds`);
  if(def.shape==='rack'&&face==='front'){
   const p=powerProfile(d);
   const fp=def.extras.filter(e=>e.kind==='psu').length,rp=other.extras.filter(e=>e.kind==='psu').length;
   // built-in, non-hot-swappable dual PSUs (FortiGate 100F) show their inlets, not PSU modules
   if(p.feed==='ac'&&!FIXED_PSU.has(d.modelKey??'')&&!(other.jacks.filter(j=>/inlet/i.test(j.label)).length>=p.psuCount&&!rp))assert.equal(fp+rp,fp?fp:Math.min(8,p.psuCount),`${tag} PSUs (front ${fp}, rear ${rp})`);
   if(p.feed==='busbar')assert.ok(other.extras.some(e=>/busbar/.test(e.text??'')),tag);
  }
 }
 const rev=panelSpec({kind:'switch',modelKey:'wedge400',airflow:'back-to-front'} as Device,{side:'rear'});
 assert.ok(rev.extras.some(e=>/⊗/.test(e.text??'')));
});
