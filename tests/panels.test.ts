import assert from 'node:assert/strict';
import {test} from 'node:test';
import {catalog,deviceUnits,make,ports,type Kind} from '../src/board.ts';
import {applianceModels,realPortName,references,type Reference} from '../src/references.ts';
import {panelSpec,rackUnitH} from '../src/panels.ts';
import {physicalPortForSlot,endpointConnectorText} from '../src/physicalPorts.ts';

const devices=()=>(Object.keys(catalog) as Kind[]).flatMap(kind=>[
 ...applianceModels[kind].map(m=>({...make(kind,0),modelKey:m.key})),
 ...(kind==='switch'?(Object.keys(references) as Reference[]).map(r=>({...make(kind,0),reference:r,modelKey:undefined})):[]),
]);

test('every model draws one in-bounds, non-overlapping jack for each simulated port',()=>{
 for(const d of devices()){
  const s=panelSpec(d),tag=`${d.kind}/${d.reference??d.modelKey}`;
  for(const slot of ports(d))assert.equal([...s.jacks,...(s.rearJacks??[])].filter(j=>j.slot===slot).length,1,`${tag} ${slot}`);
  for(const j of s.jacks){
   assert.ok(j.x>=-s.w/2-1&&j.x+j.w<=s.w/2+16&&j.y>=-s.h/2-1&&j.y+j.h<=s.h/2+1,`${tag} ${j.label} out of bounds`);
  }
  for(let a=0;a<s.jacks.length;a++)for(let b=a+1;b<s.jacks.length;b++){
   const p=s.jacks[a],q=s.jacks[b];
   assert.ok(p.x+p.w<=q.x+.01||q.x+q.w<=p.x+.01||p.y+p.h<=q.y+.01||q.y+q.h<=p.y+.01,`${tag} ${p.label} overlaps ${q.label}`);
  }
  if(s.shape==='rack'&&s.u>0)assert.equal(s.h,deviceUnits(d)*rackUnitH(s.rackStandard),`${tag} panel height matches rack units`);
 }
});

test('new models name ports as the vendor does and expose the right connector',()=>{
 const sw={...make('switch',0),modelKey:'ex4300-48p' as const};
 assert.equal(realPortName(sw,'Cu1'),'ge-0/0/0');assert.equal(realPortName(sw,'Fo2'),'xe-0/2/1');
 assert.equal(physicalPortForSlot(sw,'Cu1')?.connector,'RJ45');assert.equal(physicalPortForSlot(sw,'Fo1')?.connector,'SFP+');
 const core={...make('switch',0),modelKey:'c9500-48y4c' as const};
 assert.match(endpointConnectorText(core,'Cu1'),/not Cat6/);
 const ap={...make('ap',0),modelKey:'cw9166i' as const};
 assert.equal(physicalPortForSlot(ap,'Cu1')?.connector,'RJ45');assert.equal(deviceUnits(ap),0);
 assert.equal(deviceUnits({kind:'router',modelKey:'mx204'}),1);assert.equal(deviceUnits({kind:'router',modelKey:'c8300-2n2s-4t2x'}),2);
});
