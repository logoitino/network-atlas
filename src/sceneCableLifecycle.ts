import * as T from 'three';

/** Detach cable objects and release their owned resources once; shared labels, heads, split boots and retention stay usable. */
export function removeSceneCableObjects(objects:Iterable<T.Object3D>):void{
 const nodes=new Set<T.Object3D>(),geometries=new Set<T.BufferGeometry>(),materials=new Set<T.Material>();
 for(const object of objects)object.traverse(o=>nodes.add(o));
 for(const o of nodes){if(o instanceof T.InstancedMesh)o.dispose();if(o instanceof T.Mesh||o instanceof T.Line){const u=o.userData,legacyTube=o.geometry instanceof T.TubeGeometry&&Boolean(u.cableId||u.serviceCableId||u.breakoutTrunk),legacyRing=o.name==='port VLAN ring',legacyStrap=o.geometry instanceof T.TorusGeometry&&o.name==='velcro strap';
   if(u.ownCableGeometry===true||u.ownCableGeometry===undefined&&(legacyTube||legacyRing||legacyStrap))geometries.add(o.geometry);
   if(u.ownCableMaterial===true||u.ownCableMaterial===undefined&&(legacyTube||legacyRing))for(const material of Array.isArray(o.material)?o.material:[o.material])materials.add(material);
  }o.removeFromParent();}
 for(const geometry of geometries)geometry.dispose();for(const material of materials)material.dispose();
}
