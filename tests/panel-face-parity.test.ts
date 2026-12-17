import assert from 'node:assert/strict';
import {test} from 'node:test';
import * as T from 'three';
import {blank,make,type Device} from '../src/board.ts';
import {disposeGroup,panelMesh} from '../src/chassis.ts';
import {jackLegend,panelSpec} from '../src/panels.ts';

// Capture the actual canvas lettering attached to each face, including cached decal textures.
function canvas(){const texts:string[]=[];const g=new Proxy({createLinearGradient:()=>({addColorStop:()=>{}}),fillText:(s:string)=>texts.push(s),measureText:(s:string)=>({width:s.length*3})},{get:(o,k)=>k in o?o[k as keyof typeof o]:()=>{}});return {width:0,height:0,texts,getContext:()=>g};}
test('map and inspector engrave each rack face from that face’s 2D panel',()=>{
 const old=Object.getOwnPropertyDescriptor(globalThis,'document');Object.defineProperty(globalThis,'document',{configurable:true,value:{createElement:()=>canvas()}});
 try{for(const [kind,model] of [['switch','c9500-48y4c'],['server','r660'],['server','dl380-g11'],['patch','cat6a-24-stp']] as const)for(const scale of ['map','inspect'] as const){
  const d={...make(kind,0),modelKey:model} as Device,b=blank();b.devices=[d];const root=panelMesh(d,b,scale);
  try{for(const side of ['front','rear'] as const){
   const sp=panelSpec(d,{side}),decals:T.Mesh[]=[];root.traverse(o=>{if(o instanceof T.Mesh&&o.userData.decal){const normal=new T.Vector3(0,0,1).applyQuaternion(o.quaternion);if(side==='rear'?normal.z<-.9:normal.z>.9)decals.push(o);}});
   assert.equal(decals.length,1,`${model} ${scale} ${side}: one face decal`);
   const mat=decals[0].material as T.MeshBasicMaterial,texts=(mat.map!.image as ReturnType<typeof canvas>).texts;
   for(const j of sp.jacks.filter(j=>j.type!=='blank'))assert.ok(texts.includes(jackLegend(j)),`${model} ${scale} ${side}: ${jackLegend(j)}`);
   for(const e of sp.extras.filter(e=>e.kind==='text'&&e.text))assert.ok(texts.includes(e.text!),`${model} ${scale} ${side}: ${e.text}`);
   assert.equal(decals[0].scale.x,sp.w*(scale==='map'?1.08/340:9.86/340));
   assert.equal(Math.sign(decals[0].position.z-root.getObjectByName(`${side} panel`)!.position.z),side==='rear'?-1:1,'lettering sits outside the matching face');
  }}finally{disposeGroup(root);}
 }}finally{if(old)Object.defineProperty(globalThis,'document',old);else delete (globalThis as {document?:unknown}).document;}
});
