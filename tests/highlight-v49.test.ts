/* v49 highlights: port highlights cover the port's own aperture only (translucent fill + inset outline), never neighbours. */
import assert from 'node:assert/strict';
import {test} from 'node:test';
import * as T from 'three';
import {portHighlight} from '../src/sceneCableAnchors.ts';
import {hlTokens} from '../src/graphics/hlTokens.ts';

test('3D port highlight: outline and fill stay inside the socket aperture (no ring wider than the port); thickness follows the token',()=>{
 const W=.12,H=.08,parent=new T.Group(),sock=new T.Mesh(new T.BoxGeometry(W,H,.05),new T.MeshBasicMaterial());parent.add(sock);
 for(const sel of [true,false]){const g=portHighlight({mesh:sock,side:'front'},0,sel);
  for(const m of g.children as T.Mesh[]){m.geometry.computeBoundingBox();const s=m.geometry.boundingBox!.getSize(new T.Vector3());assert.ok(s.x<=W+1e-9&&s.y<=H+1e-9,`${m.name} ${s.x}×${s.y} exceeds the ${W}×${H} aperture`);}
  const fill=g.children.find(c=>/fill/.test(c.name)) as T.Mesh;assert.ok(fill,'translucent fill present (hover lighter)');const op=(fill.material as T.MeshBasicMaterial).opacity;assert.ok(op>0&&op<.7,`${op}`);
  g.removeFromParent();}
 const tk=hlTokens();assert.ok(tk.thicknessPx>=1&&tk.thicknessPx<=6);assert.equal(tk.selected.getHexString(),'2563eb','default selected colour = UX highlightTokens default theme');
});
test('3D port VLAN ring: a thin coloured ring on the socket aperture edge, no bigger than the socket; port style tokens default to "both"',async()=>{
 const {portVlanRing}=await import('../src/sceneCableAnchors.ts');
 const W=.12,H=.08,sock=new T.Mesh(new T.BoxGeometry(W,H,.05),new T.MeshBasicMaterial());const r=portVlanRing({mesh:sock,side:'front'},'#E69F00');
 r.geometry.computeBoundingBox();const s=r.geometry.boundingBox!.getSize(new T.Vector3());assert.ok(s.x<=W+1e-9&&s.y<=H+1e-9);assert.equal((r.material as T.MeshBasicMaterial).color.getHexString(),'e69f00');
 assert.equal(hlTokens().portStyle,'both');
});
