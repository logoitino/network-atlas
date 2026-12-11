import assert from 'node:assert/strict';
import {test} from 'node:test';
import * as T from 'three';
import {cableFx} from '../src/motion/cablePick.ts';
import {disposeGroup} from '../src/chassis.ts';
const run=(y:number)=>{const curve=new T.LineCurve3(new T.Vector3(0,y,0),new T.Vector3(1,y,0)),mesh=new T.Mesh(new T.TubeGeometry(curve,12,.005,6),new T.MeshStandardMaterial());mesh.userData={cableId:'connected',curve};return mesh;};
test('replacing a cable during a device move refreshes its selection sheath and removes it with the cable',()=>{
 const root=new T.Scene(),original=run(1);root.add(original);const fx=cableFx(root,{reduced:()=>true,mode:()=> 'real'});root.add(fx.obj);
 try{fx.select('connected');const before=root.getObjectByName('cable selection sheath') as T.Mesh<T.TubeGeometry>;assert.equal(before.geometry.parameters.path.getPoint(0).y,1);
  original.removeFromParent();const moved=run(3);root.add(moved);fx.invalidate();const after=root.getObjectByName('cable selection sheath') as T.Mesh<T.TubeGeometry>;
  assert.equal(after.geometry.parameters.path.getPoint(0).y,3,'selection sheath must anchor to the replacement curve');assert.notEqual(after,before);
  moved.removeFromParent();fx.invalidate();assert.equal(root.getObjectByName('cable selection sheath'),undefined);disposeGroup(moved);
 }finally{disposeGroup(original);disposeGroup(root);}
});
