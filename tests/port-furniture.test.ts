import {pullTabColour} from '../src/optics.ts';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import * as T from 'three';
import {blank,key,make,ports,starter,type Board,type Device,type Kind} from '../src/board.ts';
import {applianceMesh,applyPortLive,chassis,disposeGroup,inspectMesh,LED_COLORS,meshUsesPanel,PLUG_COLORS} from '../src/chassis.ts';
import {applianceModels,references,type ApplianceKind,type Reference} from '../src/references.ts';
import {addPortHitTargets,portFromHits,sceneAppliance,worldSocket} from '../src/sceneCableAnchors.ts';
import {portStat} from '../src/portTelemetry.ts';

const every=():Device[]=>[
 ...(Object.keys(applianceModels) as ApplianceKind[]).flatMap(kind=>applianceModels[kind].map(m=>({...make(kind as Kind,0),modelKey:m.key}))),
 ...(['switch','router','server','firewall','patch','workstation'] as Kind[]).map(kind=>({...make(kind,0),modelKey:undefined})),
 ...(Object.keys(references) as Reference[]).map(reference=>({...make('switch',0),reference,modelKey:undefined})),
];
const tag=(d:Device)=>d.reference??`${d.kind}/${d.modelKey??'legacy'}`;
const leds=(g:T.Object3D,slot:string)=>{const out:T.Mesh[]=[];g.traverse(o=>{if(o instanceof T.Mesh&&o.userData.portLed?.slot===slot)out.push(o);});return out;};
const boots=(g:T.Object3D,slot:string)=>{const out:T.Mesh[]=[];g.traverse(o=>{if(o instanceof T.Mesh&&o.userData.plugBoot===slot)out.push(o);});return out;};
const hex=(m:T.Mesh)=>(m.material as T.MeshStandardMaterial).color.getHex();
const withBoard=(...ds:Device[]):Board=>{const b=blank();b.devices=ds;return b;};

test('every model exposes link LEDs for each simulated port on the map and 360° meshes (patch panels are passive)',()=>{
 for(const d of every()){
  const b=withBoard(d),map=applianceMesh(d,b),inspect=inspectMesh(d,b),scene=sceneAppliance(d,b);
  try{
   for(const slot of ports(d)){
    if(d.kind==='patch')continue;
    for(const [name,g] of [['map',map],['inspect',inspect],['scene',scene.mesh]] as const){
     // The compact laptop has no native jack: its USB-C adapter (and LEDs) is added by sceneAppliance.
     if(name==='map'&&d.kind==='workstation'&&!meshUsesPanel(d))continue;
     const l=leds(g,slot);
     assert.ok(l.length>=1,`${tag(d)} ${name} ${slot} has an LED`);
     // Uncabled ports are dark; LEDs never steal port clicks.
     for(const m of l){assert.equal(hex(m),LED_COLORS.off,`${tag(d)} ${name} ${slot} dark`);const hits:T.Intersection[]=[];m.raycast(new T.Raycaster(),hits);assert.equal(hits.length,0);}
    }
    assert.equal(boots(inspect,slot).length,0,`${tag(d)} ${slot} no boot without a cable`);
   }
  }finally{disposeGroup(map);disposeGroup(inspect);disposeGroup(scene.mesh);}
 }
});

test('plugging a cable adds a boot coloured by cable type; LEDs follow portStat; updates apply in place',()=>{
 const b=starter(),[laptop,sw,server]=b.devices;
 for(const build of [inspectMesh,applianceMesh]){
  const m=build(sw,b);
  try{
   const cu=boots(m,'Cu1');assert.ok(cu.length>=1,'RJ45 boot in Cu1');assert.equal(hex(cu[0]),PLUG_COLORS['cat6-ethernet']);
   assert.equal(portStat(b,sw,'Cu1').state,'up');
   assert.equal(hex(leds(m,'Cu1').find(l=>l.userData.portLed.role==='link')!),LED_COLORS.green);
   const fo=boots(m,'Fo1');assert.ok(fo.length>=1,'LC boot in Fo1');assert.equal(hex(fo[0]),PLUG_COLORS['om4-lc-lc']);
   const bail=m.getObjectByName('module-Fo1')!.getObjectByName('bail clasp') as T.Mesh;assert.equal(hex(bail),PLUG_COLORS.SR);
   assert.equal(boots(m,'Cu2').length,0);
   // Unplug, shut and re-plug without rebuilding: same root, same chassis meshes.
   const count=()=>{let n=0;m.traverse(o=>{if(o instanceof T.Mesh&&!o.parent?.userData.plugRig)n++;});return n;},before=count();
   const unplugged={...b,cables:b.cables.filter(c=>c.a.port!=='Cu1'&&c.b.port!=='Cu1')};
   applyPortLive(m,unplugged,sw);assert.equal(boots(m,'Cu1').length,0);assert.equal(hex(leds(m,'Cu1')[0]),LED_COLORS.off);
   const shut={...sw,disabled:['Fo1']};applyPortLive(m,{...b,devices:[laptop,shut,server]},shut);
   assert.ok(leds(m,'Fo1').every(l=>hex(l)===LED_COLORS.off),'shutdown port is dark');
   applyPortLive(m,b,sw);assert.equal(boots(m,'Cu1').length>=1,true);assert.equal(count(),before);
  }finally{disposeGroup(m);}
 }
});

test('PoE switch lights the amber PoE LED for a powered AP; Cat6A, OS2/LR and DAC plugs use their colours',()=>{
 const sw:Device={...make('switch',0),modelKey:'c9200l-24p-4x'},ap=make('ap',1),b=withBoard(sw,ap);
 b.cables=[{id:key(),a:{device:sw.id,port:'Cu1'},b:{device:ap.id,port:'Cu1'},media:'copper',type:'cat6a-ethernet'}];
 const m=inspectMesh(sw,b);
 try{
  assert.equal(portStat(b,sw,'Cu1').poe?.status,'delivering');
  const poe=leds(m,'Cu1').find(l=>l.userData.portLed.role==='poe')!;assert.equal(hex(poe),LED_COLORS.amber);
  assert.equal(hex(boots(m,'Cu1')[0]),PLUG_COLORS['cat6a-ethernet']);
 }finally{disposeGroup(m);}
 const a:Device={...make('switch',0),reference:'nexus-93180yc-fx3',modelKey:undefined,optics:{Fo1:'LR',Fo2:'empty'}},z:Device={...make('switch',1),reference:'qfx5120-48y',modelKey:undefined,optics:{Fo1:'LR'}};
 const b2=withBoard(a,z);b2.cables=[{id:key(),a:{device:a.id,port:'Fo1'},b:{device:z.id,port:'Fo1'},media:'fiber',type:'os2-lc-lc'}];
 const n=inspectMesh(a,b2);
 try{
  assert.equal(hex(boots(n,'Fo1')[0]),PLUG_COLORS['os2-lc-lc']);
  // one bail-colour source for 2D and 3D: optics.pullTabColour (reference switches use the generic table)
  assert.equal(hex(n.getObjectByName('module-Fo1')!.getObjectByName('bail clasp') as T.Mesh),parseInt(pullTabColour('LR').hex.slice(1),16));
  assert.equal(n.getObjectByName('module-Fo2')!.children.length,0,'empty cage stays empty');
 }finally{disposeGroup(n);}
 const c:Device={...make('switch',0),modelKey:'c9500-48y4c'},e:Device={...make('switch',1),modelKey:'c9500-48y4c'};
 const b3=withBoard(c,e);b3.cables=[{id:key(),a:{device:c.id,port:'Fo1'},b:{device:e.id,port:'Fo1'},media:'fiber',type:'sfp28-dac'}];
 const o=inspectMesh(c,b3);
 try{
  assert.ok(o.getObjectByName('module-Fo1')!.getObjectByName('DAC SFP shell'));
  assert.equal(hex(boots(o,'Fo1')[0]),PLUG_COLORS['sfp28-dac']);
 }finally{disposeGroup(o);}
});

test('plugged boots never block port picking from the front',()=>{
 const b=starter();
 for(const d of b.devices){
  const appliance=sceneAppliance(d,b),root=new T.Group();root.add(appliance.mesh);
  try{
   addPortHitTargets(appliance,d.id);root.updateMatrixWorld(true);const ray=new T.Raycaster();
   for(const [port,s] of appliance.sockets){const {point,normal}=worldSocket(s);ray.set(point.clone().addScaledVector(normal,3),normal.clone().negate());assert.deepEqual(portFromHits(ray.intersectObject(root,true)),{device:d.id,port},`${d.kind} ${port}`);}
  }finally{disposeGroup(root);}
 }
});

test('chassis() without a board still seats default SR optics in the simulated Fo cages',()=>{
 const m=chassis('cx-8325-jl625a');
 try{assert.ok(m.getObjectByName('module-Fo1')!.getObjectByName('transceiver body'));assert.equal(leds(m,'Cu1').length,1);}finally{disposeGroup(m);}
});
