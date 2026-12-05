import * as T from 'three';
import {references,type Reference} from './references.ts';
import type {Board,Device} from './board.ts';
import {carrier,ports} from './board.ts';
import {deviceOnline,hasDualPsu,portOptic,psuPair,transceivers} from './hardware.ts';

export type PortLive={cabled:boolean;up:boolean;disabled:boolean;media:'copper'|'fiber';optic:'SR'|'LR'|'DAC'|'empty'};
export type ChassisLive={online:boolean;ports:Record<string,PortLive>;psus:[boolean,boolean];pulledFan?:number};

export function liveFromBoard(b:Board,d:Device):ChassisLive{
 const map:Record<string,PortLive>={};
 for(const p of ports(d)){
  const c=b.cables.find(x=>(x.a.device===d.id&&x.a.port===p)||(x.b.device===d.id&&x.b.port===p));
  map[p]={cabled:Boolean(c),up:c?carrier(b,c):false,disabled:d.disabled.includes(p),media:p.startsWith('Fo')?'fiber':'copper',optic:portOptic(d,p)};
 }
 return {online:deviceOnline(d),ports:map,psus:psuPair(d),pulledFan:d.pulledFan};
}

const PORT_MAP=['Cu1','Cu2','Cu3','Cu4','Fo1','Fo2'] as const;

export function chassis(key:Reference,detail=true,live?:ChassisLive){
 const spec=references[key],root=new T.Group();root.name=spec.model;const depth=spec.ratio*10,z=depth/2;
 const materials=new Map<string,T.Material>(),geometries=new Map<string,T.BufferGeometry>();
 function mat(c:number,metal=.38,rough=.48,emissive=0,ei=0){
  const k=`${c}/${metal}/${rough}/${emissive}/${ei}`;
  let m=materials.get(k);
  if(!m){m=new T.MeshStandardMaterial({color:c,metalness:metal,roughness:rough,emissive,emissiveIntensity:ei});materials.set(k,m);}
  return m;
 }
 function boxTo(parent:T.Object3D,w:number,h:number,d:number,x:number,y:number,zz:number,c:number,name='',metal=.38,rough=.48,emissive=0,ei=0){
  const k=`b:${w}/${h}/${d}`;let g=geometries.get(k);if(!g){g=new T.BoxGeometry(w,h,d);geometries.set(k,g);}
  const o=new T.Mesh(g,mat(c,metal,rough,emissive,ei));o.position.set(x,y,zz);o.name=name;parent.add(o);return o;
 }
 const box=(w:number,h:number,d:number,x:number,y:number,zz:number,c:number,name='',metal=.38,rough=.48,emissive=0,ei=0)=>boxTo(root,w,h,d,x,y,zz,c,name,metal,rough,emissive,ei);

 const steel=spec.finish,frame=0x5d6e73,black=0x101719,hole=0x222e30,silver=0xc2cfd2,front=z+.034,rear=-z-.034;
 const online=live?live.online:true;
 box(9.92,.98,depth,0,0,0,steel,'body',.46,.42);
 box(9.88,.92,.07,0,0,z,frame,'front panel',.35,.5);
 box(9.88,.92,.07,0,0,-z,steel,'rear panel',.42,.48);
 if(detail){
  box(9.86,.03,.09,0,.455,z+.01,spec.accent,'bezel accent',.25,.4);
  for(const sx of [-4.99,4.99]){
   box(.05,.22,depth*.78,sx,0,0,silver,'side slide rail',.62,.32);
   for(let v=0;v<8;v++)box(.03,.42,.22,sx,0,-z*.55+v*.65,hole,'side vent');
  }
  for(const bx of [-4.1,4.1])for(const bz of [-z*.65,z*.65])box(.42,.03,.42,bx,-.50,bz,0x1c2629,'bottom pad',.15,.8);
 }

 for(const x of [-5.13,5.13]){
  box(.32,.98,.085,x,0,z,steel,'rack ear',.5,.4);
  for(const y of [-.30,.30])box(.12,.10,.015,x,y,front+.014,black,'rack screw opening');
 }

 const mark=key==='nexus-93180yc-fx3'?0x73a9e8:key==='qfx5120-48y'?0xa5ce78:0xffad64;
 box(.74,.71,.028,-4.48,0,front+.01,0x253236,'front status panel',.2,.6);
 const sysColor=!online?0xe05d52:0x63e89e;
 const psuOk=!live||(live.psus[0]&&live.psus[1]);
 const psuColor=!online?0x505a5c:psuOk?0x63e89e:0xf5b952;
 const fanColor=!online?0x505a5c:live?.pulledFan?0xf5b952:mark;
 const leds=[[-0.17,sysColor],[0,psuColor],[0.17,fanColor]] as const;
 for(const [y,col] of leds)box(.065,.052,.042,-4.71,y,front+.046,col,'status LED',.15,.3,col,online?.55:.15);

 if(key==='nexus-93180yc-fx3')for(const y of [-.19,0,.19]){box(.14,.13,.08,-4.40,y,front+.035,silver,'timing connector collar',.65,.3);box(.055,.055,.02,-4.4,y,front+.082,black,'timing connector');}
 else{box(.24,.12,.022,-4.28,.15,front+.02,black,'service marker');box(.21,.095,.028,-4.28,-.13,front+.02,spec.accent,'family accent',.25,.4);}

 function buildPort(x:number,y:number,w:number,i:number,fam:'SFP28'|'QSFP28'){
  const mapped=fam==='SFP28'&&i<=PORT_MAP.length?PORT_MAP[i-1]:undefined;
  const slot=mapped??`${fam} ${i}`;
  const grp=new T.Group();grp.name=`${fam} cage ${i}`;
  grp.userData={slot,side:'front',anchor:[x,y,front+.12],mapped:Boolean(mapped)};
  root.add(grp);
  const rimCol=mapped?0xd7e6e4:silver;
  boxTo(grp,w,.248,.042,x,y,front+.017,rimCol,'cage bezel',.58,.32);
  boxTo(grp,w-.032,.182,.02,x,y,front+.042,black,'cage bore',.15,.8);
  const pState=mapped?live?.ports[mapped]:undefined;
  const ledCol=!online||pState?.disabled?0x454f52:pState?.cabled?(pState.up?0x5af09d:0xf46d61):(mapped?0x557775:0x6ba670);
  const ledGlow=pState?.cabled&&online&&!pState.disabled?.7:0;
  if(detail){
   boxTo(grp,w-.06,.032,.018,x,y-.056,front+.052,hole,'cage latch');
   boxTo(grp,.038,.03,.026,x-w*.32,y+.095,front+.05,ledCol,'port LED',.15,.35,ledCol,ledGlow);
   if(mapped)boxTo(grp,w,.026,.024,x,y+(i%2===1?.148:-.148),front+.032,mapped.startsWith('Fo')?0x6bc7ff:0x78dfb9,'mapped marker',.2,.4);
  }
  if(mapped&&detail){
   const mod=new T.Group();mod.name=`module-${mapped}`;
   mod.position.set(x,y,front+.045);
   mod.userData={slot,baseZ:front+.045};
   grp.add(mod);
   if(mapped.startsWith('Fo')){
    const op=pState?.optic??'SR';
    if(op!=='empty'){
     const specOp=transceivers[op];
     boxTo(mod,w-.038,.162,.26,0,0,.11,0xaab8be,'transceiver body',.62,.28);
     boxTo(mod,w-.05,.045,.045,0,-.05,.25,specOp.tab,'bail clasp',.2,.35);
     boxTo(mod,w-.066,.092,.03,0,.015,.245,0x192326,'duplex LC bore');
    }
    if(pState?.cabled&&op!=='empty'){
     const cordCol=op==='LR'?0xf2d15b:op==='DAC'?0x48545c:0x5ce0d2;
     boxTo(mod,.07,.08,.14,-.038,.015,.31,cordCol,'LC boot A',.15,.6);
     boxTo(mod,.07,.08,.14,.038,.015,.31,cordCol,'LC boot B',.15,.6);
     const curve=new T.CatmullRomCurve3([new T.Vector3(0,.01,.37),new T.Vector3(0,-.08,.68),new T.Vector3(.18,-.42,.92)]);
     const tube=new T.Mesh(new T.TubeGeometry(curve,12,.024,6,false),mat(cordCol,.12,.55));
     mod.add(tube);
    }
   }else{
    boxTo(mod,w-.04,.158,.15,0,0,.06,0x8c9ca2,'copper SFP sleeve',.5,.38);
    if(pState?.cabled){
     boxTo(mod,w-.05,.13,.15,0,0,.18,0x43b592,'RJ45 boot',.15,.62);
     const curve=new T.CatmullRomCurve3([new T.Vector3(0,0,.25),new T.Vector3(0,-.11,.56),new T.Vector3(-.15,-.44,.82)]);
     const tube=new T.Mesh(new T.TubeGeometry(curve,12,.028,6,false),mat(0x6fd4b0,.1,.6));
     mod.add(tube);
    }
   }
  }
 }

 for(let i=0;i<spec.sfp;i++)buildPort(-3.91+Math.floor(i/2)*.266+(Math.floor(i/12)*.055),i%2===0?.17:-.17,.209,i+1,'SFP28');
 for(let i=0;i<spec.qsfp;i++)buildPort(2.98+Math.floor(i/2)*.478,i%2===0?.17:-.17,.39,i+1,'QSFP28');

 const span=6.05/spec.fans;
 for(let i=0;i<spec.fans;i++){
  const x=-2.7+(i+.5)*span,idx=i+1,pulled=live?.pulledFan===idx;
  const tray=new T.Group();tray.name=`Fan tray ${idx}`;
  tray.position.set(0,0,pulled?-.62:0);
  tray.userData={slot:`Fan ${idx}`,side:'rear',anchor:[x,0,rear-.18],baseZ:0,targetZ:pulled?-.62:0};
  root.add(tray);
  boxTo(tray,span-.08,.78,.06,x,0,rear-.02,0x344043,'fan faceplate',.38,.5);
  if(detail)boxTo(tray,span-.13,.71,.58,x,0,rear+.29,0x5a696d,'fan canister',.5,.42);
  for(let n=0;n<(detail?7:3);n++)boxTo(tray,(span-.08)*.70,.035,.02,x,.26-n*(detail?.084:.25),rear-.062,black,'fan louver');
  boxTo(tray,.052,.13,.035,x+(span-.08)*.38,-.21,rear-.07,spec.accent,'fan release latch',.22,.4);
  const fLed=!online?0x485254:pulled?0xf5b04c:0x5ce89b;
  boxTo(tray,.05,.042,.022,x-(span-.08)*0.35,.28,rear-.065,fLed,'fan LED',.15,.35,fLed,online?.45:0);
 }

 for(let i=0;i<spec.psus;i++){
  const x=i===0?-4.05:4.22,idx=i+1,seated=live?live.psus[i]:true;
  const bay=new T.Group();bay.name=`PSU bay ${idx}`;
  bay.position.set(0,0,seated?0:-.72);
  bay.userData={slot:`PSU ${idx}`,side:'rear',anchor:[x,0,rear-.2],baseZ:0,targetZ:seated?0:-.72};
  root.add(bay);
  boxTo(bay,1.08,.79,.075,x,0,rear-.025,0x435154,'PSU faceplate',.42,.46);
  if(detail){
   boxTo(bay,1.02,.73,.68,x,0,rear+.34,0x6e7d82,'PSU casing',.55,.38);
   boxTo(bay,.05,.38,.16,x-.42,0,rear-.12,silver,'PSU handle post',.6,.3);
   boxTo(bay,.06,.42,.04,x-.42,0,rear-.2,0x232d30,'PSU grip',.2,.7);
  }
  boxTo(bay,.56,.34,.035,x+.04,.07,rear-.076,black,'power inlet');
  boxTo(bay,.12,.36,.032,x+.40,-.10,rear-.082,spec.accent,'supply latch',.22,.4);
  const pLed=seated&&online?0x5fe89d:0xf29d4b;
  boxTo(bay,.10,.05,.022,x-.22,-.24,rear-.078,pLed,'power indicator',.15,.35,pLed,.5);
 }

 for(let i=0;i<3;i++)box(.23,.17,.025,-3.30,.26-i*.25,rear-.015,black,`Rear service I/O ${i+1}`);
 if(detail){
  for(let i=0;i<14;i++)box(.23,.015,.058,-4.25+i*.27,.494,-z+.49,0x2b3538,'top vent');
  for(const x of [-4.6,4.6])for(const zz of [-z+.2,z-.2])box(.08,.016,.08,x,.493,zz,silver,'cover fastener',.65,.3);
 }
 return root;
}

export function inspectMesh(d:Device,b:Board):T.Group{
 const live=liveFromBoard(b,d);
 if(d.kind==='switch')return chassis(d.reference??'nexus-93180yc-fx3',true,live);
 const root=new T.Group(),online=live.online;
 const box=(parent:T.Object3D,w:number,h:number,dp:number,x:number,y:number,z:number,c:number,name='',metal=.4,rough=.46,em=0,ei=0)=>{
  const m=new T.Mesh(new T.BoxGeometry(w,h,dp),new T.MeshStandardMaterial({color:c,metalness:metal,roughness:rough,emissive:em,emissiveIntensity:ei}));
  m.position.set(x,y,z);m.name=name;parent.add(m);return m;
 };
 if(d.kind==='workstation'){
  box(root,6.8,.32,4.6,0,-.95,.4,0x495b65,'desk base',.48,.42);
  box(root,5.6,.06,2.1,0,-.77,.7,0x222f36,'keyboard deck',.25,.65);
  box(root,1.5,.04,.95,0,-.77,2.05,0x2e3e47,'trackpad',.3,.5);
  box(root,6.4,3.8,.28,0,1.25,-1.35,0x2d3d46,'display housing',.5,.38);
  box(root,6.0,3.4,.04,0,1.25,-1.19,online?0x1e5c6b:0x131a1e,'screen',.15,.35,online?0x1c5966:0,online?.55:0);
  box(root,1.1,1.6,.35,0,-.15,-1.45,0x677b86,'stand neck',.6,.3);
  for(const sx of [-2.9,2.9])for(const sz of [-1.4,2.2])box(root,.45,.08,.45,sx,-1.13,sz,0x1b2428,'rubber foot',.1,.85);
  const rj=new T.Group();rj.name='Cu1 port';rj.userData={slot:'Cu1',side:'rear',anchor:[2.1,-.92,-1.95]};root.add(rj);
  box(rj,.42,.28,.12,2.1,-.92,-1.92,0xbecdd1,'RJ45 shield',.6,.3);
  const ps=live.ports.Cu1;
  box(rj,.08,.06,.05,1.95,-.78,-1.97,ps?.cabled?(ps.up?0x5af09d:0xf46d61):0x4e5c60,'Cu1 LED',.2,.3,ps?.cabled&&ps.up?0x5af09d:0,.6);
  return root;
 }

 const u=d.kind==='router'||d.kind==='server'?2:1,h=u*.96,depth=d.kind==='patch'?4.2:10.8,z=depth/2;
 const bodyCol=d.kind==='server'?0x566985:d.kind==='router'?0x466b76:d.kind==='firewall'?0x6d584f:0x394b4f;
 const accent=d.kind==='server'?0x63a8f0:d.kind==='router'?0x5fe0c0:d.kind==='firewall'?0xf29354:0x8bc2ba;
 box(root,9.9,h,depth,0,0,0,bodyCol,'body',.45,.43);
 box(root,9.86,h-.06,.08,0,0,z,0x2c3b41,'front panel',.36,.5);
 box(root,9.86,h-.06,.08,0,0,-z,bodyCol,'rear panel',.42,.48);
 box(root,9.84,.04,.10,0,h/2-.04,z+.02,accent,'bezel trim',.25,.4);
 for(const x of [-5.12,5.12]){
  box(root,.32,h,.09,x,0,z,bodyCol,'rack ear',.5,.4);
  for(const y of [-h*.3,h*.3])box(root,.12,.10,.02,x,y,z+.055,0x11181a,'ear slot');
 }
 for(const sx of [-4.98,4.98]){
  box(root,.05,.24,depth*.76,sx,0,0,0xbccad0,'slide rail',.62,.32);
  for(let i=0;i<6;i++)box(root,.03,h*.45,.28,sx,0,-z*.55+i*(depth*.18),0x1d282b,'side louver');
 }
 for(const bx of [-4.1,4.1])for(const bz of [-z*.6,z*.6])box(root,.44,.04,.44,bx,-h/2-.02,bz,0x1a2326,'bottom pad');

 if(d.kind==='server'){
  for(let i=0;i<8;i++){
   const dx=-3.85+i*.68;
   box(root,.58,h*.72,.06,dx,0,z+.05,0x1d272e,`NVMe bay ${i+1}`,.3,.55);
   box(root,.46,.06,.07,dx,-h*.24,z+.07,accent,'caddy latch',.25,.4);
   box(root,.05,.05,.04,dx-.2,h*.26,z+.075,online?0x5ce89b:0x4b5558,'drive LED',.15,.3,online?0x5ce89b:0,.5);
  }
 }

 const devPorts=ports(d);
 devPorts.forEach((p,idx)=>{
  const px=(d.kind==='server'?1.85:-2.4)+idx*.72,py=d.kind==='router'?-.22:0,frontZ=z+.05;
  const grp=new T.Group();grp.name=`port-${p}`;
  grp.userData={slot:p,side:'front',anchor:[px,py,frontZ+.14]};
  root.add(grp);
  box(grp,.46,.32,.05,px,py,frontZ,0xcbd8db,'port bezel',.58,.32);
  box(grp,.36,.22,.03,px,py,frontZ+.03,0x12191c,'port bore');
  const ps=live.ports[p];
  const led=ps?.disabled||!online?0x485254:ps?.cabled?(ps.up?0x5af09d:0xf46d61):0x567874;
  box(grp,.06,.045,.03,px-.14,py+.13,frontZ+.04,led,'port LED',.15,.3,led,ps?.cabled&&online?.65:0);
  const mod=new T.Group();mod.name=`module-${p}`;mod.position.set(px,py,frontZ+.04);grp.add(mod);
  if(p.startsWith('Fo')&&d.kind!=='patch'){
   const op=ps?.optic??'SR';
   if(op!=='empty'){
    box(mod,.34,.19,.28,0,0,.12,0xaab8be,'optic body',.6,.3);
    box(mod,.30,.05,.05,0,-.06,.27,transceivers[op].tab,'optic tab',.2,.35);
   }
  }
  if(ps?.cabled&&(d.kind==='patch'||!p.startsWith('Fo')||ps.optic!=='empty')){
   const col=p.startsWith('Fo')?0x6cd8ff:0x6fd4b0;
   box(mod,.22,.15,.16,0,0,.24,col,'cable boot',.15,.6);
  }
 });

 if(hasDualPsu(d.kind)){
  for(let i=0;i<2;i++){
   const px=i===0?-3.95:4.05,idx=i+1,seated=live.psus[i];
   const bay=new T.Group();bay.name=`PSU bay ${idx}`;
   bay.position.set(0,0,seated?0:-.72);
   bay.userData={slot:`PSU ${idx}`,side:'rear',anchor:[px,0,-z-.22]};
   root.add(bay);
   box(bay,1.25,h*.78,.08,px,0,-z-.04,0x425054,'PSU face',.42,.46);
   box(bay,1.18,h*.72,.68,px,0,-z+.32,0x6b7a80,'PSU body',.55,.38);
   box(bay,.58,.34,.04,px,.04,-z-.09,0x11181b,'AC inlet');
   const pLed=seated&&online?0x5fe89d:0xf29d4b;
   box(bay,.10,.055,.03,px-.32,-.22,-z-.09,pLed,'PSU LED',.15,.3,pLed,.5);
  }
  for(let i=0;i<4;i++){
   const fx=-2.1+i*1.4,idx=i+1,pulled=live.pulledFan===idx;
   const tray=new T.Group();tray.name=`Fan tray ${idx}`;
   tray.position.set(0,0,pulled?-.62:0);
   tray.userData={slot:`Fan ${idx}`,side:'rear',anchor:[fx,0,-z-.2]};
   root.add(tray);
   box(tray,1.22,h*.76,.06,fx,0,-z-.04,0x334044,'fan face',.38,.5);
   box(tray,1.14,h*.68,.55,fx,0,-z+.26,0x58676b,'fan body',.5,.42);
   box(tray,.07,.16,.04,fx+.44,-.18,-z-.08,accent,'fan latch',.22,.4);
  }
 }
 return root;
}

export function applianceMesh(d:Device,b:Board):T.Group{
 if(d.reference)return chassis(d.reference,false,liveFromBoard(b,d));
 const g=new T.Group(),online=deviceOnline(d);
 const add=(w:number,h:number,dp:number,x:number,y:number,z:number,c:number,em=0)=>{
  const m=new T.Mesh(new T.BoxGeometry(w,h,dp),new T.MeshStandardMaterial({color:c,metalness:.36,roughness:.5,emissive:em,emissiveIntensity:em?.55:0}));
  m.position.set(x,y,z);g.add(m);return m;
 };
 if(d.kind==='workstation'){
  add(.72,.05,.48,0,.025,0,0x485861);
  add(.66,.42,.04,0,.28,-.16,0x26353d);
  add(.60,.35,.01,0,.28,-.135,online?0x2b6e78:0x1b2226,online?0x1f5c66:0);
  add(.14,.08,.12,0,.07,-.16,0x647882);
  return g;
 }
 const u=d.kind==='router'||d.kind==='server'?2:1,h=u*.09-.008;
 const bodyCol=!online?0x454a4f:d.kind==='server'?0x586b8a:d.kind==='router'?0x486d78:d.kind==='firewall'?0x6e5b52:d.kind==='patch'?0x364649:0x4a736a;
 add(1.08,h,1.02,0,0,0,bodyCol);
 add(1.14,h,.03,0,0,.505,0x2d3c42);
 add(1.08,h-.01,.025,0,0,-.505,0x35444a);
 if(d.kind==='server'){
  for(let i=0;i<8;i++)add(.105,h*.68,.025,-.41+i*.117,0,.525,0x1c252b);
  add(.04,.03,.02,-.48,h*.24,.528,online?0x5fe89d:0xd9655b,online?0x5fe89d:0);
 }else if(d.kind==='firewall'){
  add(1.06,.02,.035,0,h*.28,.525,0xf09254);
 }
 const ps=ports(d);
 ps.forEach((p,idx)=>{
  const px=-.36+idx*.14,c=b.cables.find(x=>(x.a.device===d.id&&x.a.port===p)||(x.b.device===d.id&&x.b.port===p));
  const up=c?carrier(b,c):false;
  add(.09,.038,.024,px,-.01,.525,p.startsWith('Fo')?0x2b3e4f:0x182326);
  add(.032,.018,.026,px,.02,.528,c?(up?0x5ce89b:0xf06d61):0x46585c,c&&up?0x5ce89b:0);
 });
 return g;
}

export function disposeGroup(root:T.Object3D){const g=new Set<T.BufferGeometry>(),m=new Set<T.Material>();root.traverse(o=>{if(o instanceof T.Mesh||o instanceof T.LineSegments){g.add(o.geometry);for(const item of Array.isArray(o.material)?o.material:[o.material])m.add(item);}});g.forEach(x=>x.dispose());m.forEach(x=>x.dispose());}
