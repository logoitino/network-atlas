import * as T from 'three';
import {references,type Reference} from './references.ts';
export function chassis(key:Reference,detail=true){
 const spec=references[key],root=new T.Group();root.name=spec.model;const depth=spec.ratio*10,z=depth/2;
 const materials=new Map<number,T.Material>(),geometries=new Map<string,T.BoxGeometry>();
 function box(w:number,h:number,d:number,x:number,y:number,z:number,c:number,name=''){const k=[w,h,d].join('/');let g=geometries.get(k),m=materials.get(c);if(!g){g=new T.BoxGeometry(w,h,d);geometries.set(k,g);}if(!m){m=new T.MeshStandardMaterial({color:c,metalness:.35,roughness:.52});materials.set(c,m);}const o=new T.Mesh(g,m);o.position.set(x,y,z);o.name=name;root.add(o);return o;}
 const steel=spec.finish,frame=0x657678,black=0x111819,hole=0x273333,silver=0xb8c6c9,front=z+.034,rear=-z-.034;
 box(9.92,.98,depth,0,0,0,steel,'body');box(9.85,.9,.065,0,0,z,frame,'front panel');box(9.85,.9,.065,0,0,-z,steel,'rear panel');
 for(const x of [-5.13,5.13]){box(.32,.98,.08,x,0,z,steel,'rack ear');for(const y of [-.30,.30])box(.12,.10,.010,x,y,front+.012,black,'rack screw opening');}
 const mark=key==='nexus-93180yc-fx3'?0x73a9e8:key==='qfx5120-48y'?0xa5ce78:0xffad64;
 box(.72,.69,.025,-4.48,0,front+.01,0x293538,'front status panel');for(const y of [-.16,0,.16])box(.06,.05,.04,-4.71,y,front+.045,mark,'status LED');
 if(key==='nexus-93180yc-fx3')for(const y of [-.19,0,.19]){box(.14,.13,.08,-4.40,y,front+.035,silver,'timing connector collar');box(.055,.055,.02,-4.4,y,front+.082,black,'timing connector');}
 else{box(.22,.11,.02,-4.28,.14,front+.02,black,'service marker');box(.19,.09,.025,-4.28,-.12,front+.02,spec.accent,'family accent');}
 function port(x:number,y:number,w:number,i:number,fam:string){box(w,.247,.038,x,y,front+.016,silver,`${fam} cage ${i}`);box(w-.032,.180,.017,x,y,front+.041,black);if(detail){box(w-.06,.033,.017,x,y-.055,front+.051,hole);box(.03,.027,.024,x-w*.33,y+.093,front+.049,0x7fb877);}}
 for(let i=0;i<spec.sfp;i++)port(-3.91+Math.floor(i/2)*.266+(Math.floor(i/12)*.055),i%2===0?.17:-.17,.209,i+1,'SFP28');
 for(let i=0;i<spec.qsfp;i++)port(2.98+Math.floor(i/2)*.478,i%2===0?.17:-.17,.39,i+1,'QSFP28');
 const span=6.05/spec.fans;for(let i=0;i<spec.fans;i++){const x=-2.7+(i+.5)*span;box(span-.08,.78,.055,x,0,rear-.02,0x384343,`Fan tray ${i+1}`);for(let n=0;n<(detail?7:3);n++)box((span-.08)*.70,.035,.018,x,.26-n*(detail?.084:.25),rear-.061,black);box(.045,.10,.025,x+(span-.08)*.39,-.22,rear-.065,spec.accent,'fan release latch');}
 for(let i=0;i<spec.psus;i++){const x=i===0?-4.05:4.22;box(1.08,.79,.07,x,0,rear-.025,0x445253,`PSU bay ${i+1}`);box(.61,.36,.03,x,.06,rear-.075,black,'power inlet');box(.12,.38,.028,x+.38,-.10,rear-.081,spec.accent,'supply latch');box(.1,.048,.018,x-.29,-.23,rear-.076,0x7cb39a,'power indicator');}
 for(let i=0;i<3;i++)box(.23,.17,.025,-3.30,.26-i*.25,rear-.015,black,`Rear service I/O ${i+1}`);
 if(detail){for(let i=0;i<14;i++)box(.23,.015,.058,-4.25+i*.27,.494,-z+.49,0x2b3538,'top vent');for(const x of [-4.6,4.6])for(const zz of [-z+.2,z-.2])box(.08,.016,.08,x,.493,zz,silver,'cover fastener');}
 return root;
}
export function disposeGroup(root:T.Object3D){const g=new Set<T.BufferGeometry>(),m=new Set<T.Material>();root.traverse(o=>{if(o instanceof T.Mesh||o instanceof T.LineSegments){g.add(o.geometry);for(const item of Array.isArray(o.material)?o.material:[o.material])m.add(item);}});g.forEach(x=>x.dispose());m.forEach(x=>x.dispose());}
