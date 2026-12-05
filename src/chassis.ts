import * as T from 'three';
import {references,type Reference} from './references.ts';
import type {Board,Device} from './board.ts';
import {carrier,ports} from './board.ts';
import {deviceOnline,hasDualPsu,portOptic,psuPair,transceivers} from './hardware.ts';
import {physicalPortPositions} from './physicalPorts.ts';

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

export function applyDisassembly(root:T.Object3D,amount:number){
 const t=Math.max(0,Math.min(1,amount));
 root.traverse(o=>{const delta=o.userData?.explode as [number,number,number]|undefined,origin=o.userData?.basePos as [number,number,number]|undefined;if(!delta||!origin)return;const start=Number(o.userData?.explodeStart??0),span=Math.max(.15,1-start),x=Math.max(0,Math.min(1,(t-start)/span)),ease=x*x*(3-2*x);o.position.set(origin[0]+delta[0]*ease,origin[1]+delta[1]*ease,origin[2]+delta[2]*ease);});
}
function tagExplode(o:T.Object3D,x:number,y:number,z:number,start=0){o.userData={...o.userData,basePos:[o.position.x,o.position.y,o.position.z],explode:[x,y,z],explodeStart:start};}

const PORT_MAP=['Cu1','Cu2','Cu3','Cu4','Fo1','Fo2'] as const;

/**
 * Finish palette for the 3D map/inspection meshes. Colours follow published product photos of each
 * family (paint, cage metal, front bezel) and match the 2D faceplates; geometry stays schematic.
 */
export const FINISH={
 silver:0xc9d0d4,cageMetal:0xbcc4c9,jack:0x0b0d0f,jackShield:0x343a40,ledOff:0x3c4348,ledUp:0x2fd27a,ledDown:0xe2483d,ledWarn:0xf2a531,
 lcAqua:0x19b3c2,
 'c9300-48p':{body:0x1f2327,face:0x23282c},
 'c8300-2n2s-4t2x':{body:0x2b3036,face:0x30363c},
 r760:{body:0x33383d,face:0x2a2e32},
 'fpr-1140':{body:0x1d2024,face:0x202428},
 'cch-01u':{body:0x16191b,face:0x1a1d20},
 'precision-5680':{body:0xc7cdd2,face:0xb9c0c5},
} as const;
/** Reference switch finishes: body paint, front bezel, cage metal and bore. */
const REF_FINISH:Record<Reference,{body:number;front:number;cage:number;bore:number;status:number;metal:number}>={
 'nexus-93180yc-fx3':{body:0x2d3338,front:0x2d3338,cage:0xc3cad0,bore:0x0b0d0f,status:0x1c2024,metal:.3},
 'qfx5120-48y':{body:0x2a2d30,front:0x2a2d30,cage:0xbac2c7,bore:0x0b0d0f,status:0x1b1e20,metal:.3},
 'cx-8325-jl625a':{body:0xc2c7c4,front:0xd7dbd8,cage:0xa9b1b6,bore:0x15181a,status:0xb7bcb9,metal:.2},
};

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

 const fin=REF_FINISH[key],steel=fin.body,frame=fin.front,black=fin.bore,hole=0x1b1f22,silver=fin.cage,front=z+.034,rear=-z-.034;
 const online=live?live.online:true;
 if(detail){
  // Split shell into an open training tray + removable lid so the installed parts become visible.
  box(9.92,.08,depth,0,-.45,0,steel,'chassis floor',fin.metal,.55);
  for(const side of [-1,1])box(.07,.91,depth,side*4.92,0,0,steel,'chassis side wall',fin.metal,.55);
  box(9.45,.045,depth-.36,0,-.38,0,0x17483d,'main system board',.2,.65);
  const cover=new T.Group();cover.name='Top Cover';cover.userData={slot:'Top Cover',side:'front',anchor:[0,.48,0]};
  boxTo(cover,9.92,.09,depth,0,.45,0,steel,'service lid',fin.metal,.55);boxTo(cover,9.86,.03,.09,0,.455,z+.01,spec.accent,'bezel accent',.25,.4);
  tagExplode(cover,0,3,0);root.add(cover);
  const asic=new T.Group();asic.name='ASIC Complex';asic.userData={slot:'ASIC Complex',side:'front',anchor:[.15,.05,.25]};boxTo(asic,1.5,.12,1.6,.15,-.26,.25,0x26343b,'forwarding ASIC substrate',.4,.48);boxTo(asic,.9,.07,.95,.15,-.17,.25,0x9caeb2,'ASIC lid',.62,.3);for(let i=0;i<9;i++)boxTo(asic,1.25,.3,.05,.15,-.02,-.4+i*.16,0xb57745,'heatsink fin',.65,.3);tagExplode(asic,0,1.3,0,.45);root.add(asic);
  const cpu=new T.Group();cpu.name='Control Plane';cpu.userData={slot:'Control Plane',side:'front',anchor:[-2.5,.1,.4]};boxTo(cpu,.9,.26,.85,-2.5,-.22,.4,0x74868b,'control processor heatsink',.55,.34);for(let i=0;i<4;i++)boxTo(cpu,.09,.23,.75,-1.55+i*.17,-.24,-.5,0x287356,'ECC memory',.28,.52);tagExplode(cpu,-.45,1.05,0,.54);root.add(cpu);
  const power=new T.Group();power.name='Power Bus';power.userData={slot:'Power Bus',side:'rear',anchor:[0,0,-z+.6]};boxTo(power,7.7,.15,.12,0,-.27,-z+.55,0x35474a,'power distribution backplane',.38,.45);tagExplode(power,0,.8,0,.62);root.add(power);
 }else box(9.92,.98,depth,0,0,0,steel,'body',fin.metal,.55);
 box(9.88,.92,.07,0,0,z,frame,'front panel',fin.metal,.58);
 box(9.88,.92,.07,0,0,-z,steel,'rear panel',fin.metal,.55);
 if(detail){
  for(const sx of [-4.99,4.99]){
   box(.05,.22,depth*.78,sx,0,0,silver,'side slide rail',.62,.32);
   for(let v=0;v<8;v++)box(.03,.42,.22,sx,0,-z*.55+v*.65,hole,'side vent');
  }
  for(const bx of [-4.1,4.1])for(const bz of [-z*.65,z*.65])box(.42,.03,.42,bx,-.50,bz,0x1c2629,'bottom pad',.15,.8);
 }

 for(const x of [-5.13,5.13]){
  box(.32,.98,.085,x,0,z,frame,'rack ear',fin.metal,.5);
  for(const y of [-.30,.30])box(.12,.10,.015,x,y,front+.014,black,'rack screw opening');
 }

 const mark=key==='nexus-93180yc-fx3'?0x73a9e8:key==='qfx5120-48y'?0xa5ce78:0xffad64;
 box(.74,.71,.028,-4.48,0,front+.01,fin.status,'front status panel',.2,.6);
 const sysColor=!online?FINISH.ledDown:FINISH.ledUp;
 const psuOk=!live||(live.psus[0]&&live.psus[1]);
 const psuColor=!online?FINISH.ledOff:psuOk?FINISH.ledUp:FINISH.ledWarn;
 const fanColor=!online?FINISH.ledOff:live?.pulledFan?FINISH.ledWarn:mark;
 const leds=[[-0.17,sysColor],[0,psuColor],[0.17,fanColor]] as const;
 for(const [y,col] of leds)box(.065,.052,.042,-4.71,y,front+.046,col,'status LED',.15,.3,col,online?.55:.15);

 if(key==='nexus-93180yc-fx3')for(const y of [-.19,0,.19]){box(.14,.13,.08,-4.40,y,front+.035,silver,'timing connector collar',.65,.3);box(.055,.055,.02,-4.4,y,front+.082,black,'timing connector');}
 else{box(.24,.12,.022,-4.28,.15,front+.02,black,'service marker');box(.21,.095,.028,-4.28,-.13,front+.02,spec.accent,'family accent',.25,.4);}

 function buildPort(x:number,y:number,w:number,i:number,fam:'SFP28'|'QSFP28'){
  const mapped=fam==='SFP28'?(i<=4?PORT_MAP[i-1]:undefined):i<=2?PORT_MAP[3+i]:undefined;
  const modelPort=physicalPortPositions({kind:'switch',reference:key}).find(p=>p.family===fam&&p.index===i);
  if(modelPort){x=modelPort.x;y=modelPort.y;}
  const slot=mapped??`${fam} ${i}`;
  const grp=new T.Group();grp.name=`${fam} cage ${i}`;
  grp.userData={slot,side:'front',anchor:[x,y,front+.12],mapped:Boolean(mapped)};
  root.add(grp);
  boxTo(grp,w,.248,.042,x,y,front+.017,silver,'cage bezel',.42,.34);
  boxTo(grp,w-.032,.182,.02,x,y,front+.042,black,'cage bore',.1,.85);
  const pState=mapped?live?.ports[mapped]:undefined;
  const ledCol=!online||pState?.disabled?FINISH.ledOff:pState?.cabled?(pState.up?FINISH.ledUp:FINISH.ledDown):FINISH.ledOff;
  const ledGlow=pState?.cabled&&online&&!pState.disabled?.7:0;
  // Map-scale meshes keep link LEDs on the six simulated cages only.
  if(!detail&&mapped)boxTo(grp,.05,.04,.026,x-w*.32,y+(i%2===1?.15:-.15),front+.03,ledCol,'port LED',.15,.35,ledCol,ledGlow);
  if(detail){
   boxTo(grp,w-.06,.032,.018,x,y-.056,front+.052,hole,'cage latch');
   boxTo(grp,.038,.03,.026,x-w*.32,y+.095,front+.05,ledCol,'port LED',.15,.35,ledCol,ledGlow);
   if(mapped)boxTo(grp,w,.026,.024,x,y+(i%2===1?.148:-.148),front+.032,mapped.startsWith('Fo')?0x12a5b8:0x2f6fd6,'mapped marker',.2,.4);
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
     const cordCol=op==='LR'?0xd9a400:op==='DAC'?0x3d434a:0x12a5b8;
     boxTo(mod,.07,.08,.14,-.038,.015,.31,cordCol,'LC boot A',.15,.6);
     boxTo(mod,.07,.08,.14,.038,.015,.31,cordCol,'LC boot B',.15,.6);
     const curve=new T.CatmullRomCurve3([new T.Vector3(0,.01,.37),new T.Vector3(0,-.08,.68),new T.Vector3(.18,-.42,.92)]);
     const tube=new T.Mesh(new T.TubeGeometry(curve,12,.024,6,false),mat(cordCol,.12,.55));
     mod.add(tube);
    }
   }else{
    boxTo(mod,w-.04,.158,.15,0,0,.06,0x8c9ca2,'copper SFP sleeve',.5,.38);
    if(pState?.cabled){
     boxTo(mod,w-.05,.13,.15,0,0,.18,0x2f6fd6,'RJ45 boot',.15,.62);
     const curve=new T.CatmullRomCurve3([new T.Vector3(0,0,.25),new T.Vector3(0,-.11,.56),new T.Vector3(-.15,-.44,.82)]);
     const tube=new T.Mesh(new T.TubeGeometry(curve,12,.028,6,false),mat(0x2f6fd6,.1,.6));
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
  boxTo(tray,span-.08,.78,.06,x,0,rear-.02,key==='cx-8325-jl625a'?0x9aa09d:0x24282c,'fan faceplate',.3,.55);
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
  boxTo(bay,1.08,.79,.075,x,0,rear-.025,FINISH.silver,'PSU faceplate',.4,.4);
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

function catalystMesh(d:Device,b:Board):T.Group{
 const root=new T.Group();root.name='Cisco Catalyst C9300-48P · C9300-NM-8X1 example';
 const materials=new Map<number,T.Material>(),geometries=new Map<string,T.BoxGeometry>();
 const box=(parent:T.Object3D,w:number,h:number,dep:number,x:number,y:number,z:number,color:number,name:string)=>{let g=geometries.get(`${w}/${h}/${dep}`);if(!g){g=new T.BoxGeometry(w,h,dep);geometries.set(`${w}/${h}/${dep}`,g);}let m=materials.get(color);if(!m){m=new T.MeshStandardMaterial({color,metalness:color===FINISH.silver?.42:.28,roughness:color===FINISH.silver?.34:.55});materials.set(color,m);}const o=new T.Mesh(g,m);o.position.set(x,y,z);o.name=name;parent.add(o);return o;};
 const front=2.17,rear=-2.17,steel=FINISH['c9300-48p'].body,black=FINISH.jack,pcb=0x1a4a3d;
 box(root,9.8,.09,4.35,0,-.46,0,steel,'chassis floor');box(root,9.4,.045,3.9,0,-.39,0,pcb,'main board');
 for(const side of [-1,1])box(root,.06,.9,4.35,side*4.86,0,0,steel,'chassis sidewall');
 box(root,9.78,.9,.07,0,0,front,FINISH['c9300-48p'].face,'front panel');box(root,9.78,.9,.07,0,0,rear,steel,'rear panel');
 const lid=new T.Group();lid.name='Top Cover';lid.userData={slot:'Top Cover',side:'front',anchor:[0,.45,0]};box(lid,9.8,.07,4.35,0,.45,0,steel,'removable service lid');tagExplode(lid,0,2.8,0);root.add(lid);
 const a=new T.Group();a.name='ASIC Complex';a.userData={slot:'ASIC Complex',side:'front',anchor:[0,0,0]};box(a,1.4,.13,1.4,0,-.25,0,0x87969b,'forwarding ASIC');for(let i=0;i<8;i++)box(a,1.5,.3,.06,0,-.02,-.4+i*.12,0x99683e,'ASIC heatsink fin');tagExplode(a,0,1.15,0,.45);root.add(a);
 const c=new T.Group();c.name='Control Plane';c.userData={slot:'Control Plane',side:'front',anchor:[-2,.08,.3]};box(c,.9,.24,.7,-2,-.23,.3,0x89999d,'control CPU');for(let i=0;i<4;i++)box(c,.09,.2,.7,-1.3+i*.16,-.25,-.4,0x2c795b,'ECC DIMM');tagExplode(c,-.4,1,0,.55);root.add(c);
 const labels=physicalPortPositions(d);
 for(const p of labels){
  if(p.connector==='RJ45'){
   const face=new T.Group();face.name=p.label;face.userData={...(p.slot?{slot:p.slot}:{slot:p.label}),side:'front',anchor:[p.x,p.y,front+.12],physical:true};root.add(face);
   box(face,.25,.2,.06,p.x,p.y,front+.035,FINISH.jackShield,'RJ45 shield');box(face,.19,.13,.025,p.x,p.y,front+.075,black,'RJ45 socket');
   if(p.slot){const has=b.cables.some(x=>(x.a.device===d.id&&x.a.port===p.slot)||(x.b.device===d.id&&x.b.port===p.slot));box(face,.028,.023,.022,p.x-.08,p.y+.075,front+.094,has&&deviceOnline(d)?FINISH.ledUp:FINISH.ledOff,'Link indicator');}
  }else if(p.connector==='SFP+'){
   const slot=p.slot??p.label,face=new T.Group();face.name=p.label;face.userData={slot,side:'front',anchor:[p.x,p.y,front+.12],physical:true};root.add(face);
   box(face,.26,.23,.065,p.x,p.y,front+.035,FINISH.silver,'SFP+ cage rim');box(face,.2,.16,.032,p.x,p.y,front+.08,black,'SFP+ opening');
   if(p.slot){const optic=portOptic(d,p.slot);if(optic!=='empty')box(face,.16,.1,.19,p.x,p.y,front+.16,optic==='SR'?0x568e78:0xb18a51,'Simulated optics module');}
  }
 }
 return root;
}

export function inspectMesh(d:Device,b:Board):T.Group{
 const live=liveFromBoard(b,d);
 if(d.modelKey==='c9300-48p'&&!d.reference)return catalystMesh(d,b);
 if(d.kind==='switch')return chassis(d.reference??'nexus-93180yc-fx3',true,live);
 const root=new T.Group(),online=live.online;
 const box=(parent:T.Object3D,w:number,h:number,dp:number,x:number,y:number,z:number,c:number,name='',metal=.4,rough=.46,em=0,ei=0)=>{
  const m=new T.Mesh(new T.BoxGeometry(w,h,dp),new T.MeshStandardMaterial({color:c,metalness:metal,roughness:rough,emissive:em,emissiveIntensity:ei}));
  m.position.set(x,y,z);m.name=name;parent.add(m);return m;
 };
 if(d.kind==='workstation'){
  box(root,6.8,.12,4.6,0,-1.05,.4,FINISH['precision-5680'].body,'unibody bottom',.4,.4);
  const deck=new T.Group();deck.name='Display & Deck';deck.userData={slot:'Display & Deck',side:'front',anchor:[0,.8,-.4]};box(deck,5.6,.06,2.1,0,-.77,.7,0x24282c,'keyboard deck',.2,.7);box(deck,1.5,.04,.95,0,-.77,2.05,0xaeb5bb,'trackpad',.3,.4);box(deck,6.4,3.8,.28,0,1.25,-1.35,FINISH['precision-5680'].body,'display housing',.4,.4);box(deck,6.0,3.4,.04,0,1.25,-1.19,online?0x1e5c6b:0x131a1e,'screen',.15,.35,online?0x1c5966:0,online?.55:0);box(deck,1.1,1.6,.35,0,-.15,-1.45,0x8e979e,'display hinge',.5,.35);tagExplode(deck,0,2.3,0);root.add(deck);
  const cool=new T.Group();cool.name='Vapor Chamber';cool.userData={slot:'Vapor Chamber',side:'front',anchor:[0,-.75,-.35]};box(cool,2.6,.07,1.1,0,-.86,-.35,0xb87542,'copper vapor chamber',.75,.3);for(const x of [-1.8,1.8])box(cool,.8,.12,.8,x,-.85,-.35,0x384a53,'cooling fan',.4,.5);tagExplode(cool,0,.75,0,.45);root.add(cool);
  const nvme=new T.Group();nvme.name='Memory & NVMe';nvme.userData={slot:'Memory & NVMe',side:'front',anchor:[0,-.8,.6]};for(let i=0;i<2;i++)box(nvme,.65,.04,.4,-1+i*.8,-.88,.35,0x297455,'DDR5 SO-DIMM',.3,.5);box(nvme,.38,.04,1,1.5,-.88,.5,0x295b88,'M.2 NVMe storage',.3,.5);tagExplode(nvme,0,.55,.3,.58);root.add(nvme);
  const rj=new T.Group();rj.name='Cu1 port';rj.userData={slot:'Cu1',side:'rear',anchor:[2.1,-.92,-1.95]};root.add(rj);box(rj,.42,.28,.12,2.1,-.92,-1.92,0xbecdd1,'USB-C Ethernet adapter · simulated lab endpoint',.6,.3);
  const ps=live.ports.Cu1;box(rj,.08,.06,.05,1.95,-.78,-1.97,ps?.cabled?(ps.up?0x5af09d:0xf46d61):0x4e5c60,'simulated endpoint LED',.2,.3,ps?.cabled&&ps.up?0x5af09d:0,.6);return root;
 }

 const u=d.kind==='router'||d.kind==='server'?2:1,h=u*.96,depth=d.kind==='patch'?4.2:10.8,z=depth/2;
 const look=kindFinish(d.kind),bodyCol=look.body;
 const accent=d.kind==='server'?0x8a939a:d.kind==='router'?0x4a535b:d.kind==='firewall'?0x3a4046:0x2a2f33;
 // Open tray renders a recognizable shell without occluding the modeled internal assemblies.
 box(root,9.9,.08,depth,0,-h/2+.04,0,bodyCol,'chassis floor',.45,.43);
 for(const side of [-1,1])box(root,.06,h-.08,depth,side*4.93,0,0,bodyCol,'chassis side wall',.45,.43);
 const lid=new T.Group();lid.name=d.kind==='patch'?'Sliding Lid':'Top Cover';lid.userData={slot:lid.name,side:'front',anchor:[0,h/2,0]};
 box(lid,9.86,.06,depth,0,h/2-.03,0,bodyCol,'removable top service cover',.45,.4);box(lid,9.84,.04,.10,0,h/2-.04,z+.02,accent,'front bezel trim',.25,.4);tagExplode(lid,0,3.05,d.kind==='patch'?1.15:0);root.add(lid);
 box(root,9.86,h-.06,.08,0,0,z,look.face,'front panel',.28,.55);
 box(root,9.86,h-.06,.08,0,0,-z,bodyCol,'rear panel',.42,.48);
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
   box(root,.58,h*.72,.06,dx,0,z+.05,0x1a1d20,`NVMe bay ${i+1}`,.3,.55);
   box(root,.46,.06,.07,dx,-h*.24,z+.07,accent,'caddy latch',.25,.4);
   box(root,.05,.05,.04,dx-.2,h*.26,z+.075,online?0x5ce89b:0x4b5558,'drive LED',.15,.3,online?0x5ce89b:0,.5);
  }
 }

 if(d.kind==='server'){
  box(root,9.42,.045,depth-.55,0,-h/2+.12,0,0x174438,'R760 example planar board',.2,.65);
  const cpu=new T.Group();cpu.name='Dual CPUs';cpu.userData={slot:'Dual CPUs',side:'front',anchor:[0,.1,.1]};
  for(const x of [-1.9,1.9]){box(cpu,1.5,.58,1.45,x,-h/2+.48,.12,0x87959b,'illustrative CPU heatsink');box(cpu,1.62,.05,1.52,x,-h/2+.78,.12,0x4785ce,'socket retention plate');}tagExplode(cpu,0,1.25,0,.42);root.add(cpu);
  const dimm=new T.Group();dimm.name='DDR5 DIMMs';dimm.userData={slot:'DDR5 DIMMs',side:'front',anchor:[0,.1,0]};for(const x of [-3.2,-.95,.95,3.2])for(let i=0;i<4;i++)box(dimm,.07,.42,1.55,x+i*.13,-h/2+.36,.1,0x287454,'illustrative ECC RDIMM');tagExplode(dimm,0,.9,0,.5);root.add(dimm);
  const riser=new T.Group();riser.name='OCP & Risers';riser.userData={slot:'OCP & Risers',side:'rear',anchor:[0,.2,-z+1.2]};box(riser,2.1,.58,1.8,-2,-h/2+.48,-z+1.3,0x42505a,'illustrative PCIe riser');box(riser,1.7,.16,1.6,.5,-h/2+.28,-z+1.1,0x286084,'illustrative network-card area');tagExplode(riser,0,1.1,-.55,.55);root.add(riser);
  for(let i=1;i<=6;i++){const fan=new T.Group();fan.name=`Fan ${i}`;fan.userData={slot:`Fan ${i}`,side:'front',anchor:[-3.5+(i-1)*1.3,.1,z-1]};box(fan,1.0,.78,.55,-3.5+(i-1)*1.3,-h/2+.52,z-1,0x35434a,'illustrative server fan module');tagExplode(fan,0,0,.85,.32);root.add(fan);}
 }else if(d.kind==='router'){
  const qfp=new T.Group();qfp.name='QFP & CPU';qfp.userData={slot:'QFP & CPU',side:'front',anchor:[-.9,.1,0]};box(qfp,2,.54,1.75,-.9,-h/2+.44,0,0x77868a,'illustrative forwarding processor');for(let i=0;i<7;i++)box(qfp,2.1,.25,.06,-.9,-h/2+.72,-.25+i*.13,0x9a6a43,'processor heatsink fin');tagExplode(qfp,0,1.15,0,.42);root.add(qfp);
  const bays=new T.Group();bays.name='NIM & SM Bays';bays.userData={slot:'NIM & SM Bays',side:'front',anchor:[2,.2,z-1]};for(let i=0;i<3;i++)box(bays,1.45,.44,1.3,1.8+i*1.55,h*.16,z-1.1,0x42535a,`Illustrative modular bay ${i+1}`);tagExplode(bays,0,.75,.8,.3);root.add(bays);
  const mem=new T.Group();mem.name='DRAM & M.2';mem.userData={slot:'DRAM & M.2',side:'front',anchor:[2,-.1,0]};for(let i=0;i<3;i++)box(mem,.08,.34,1.4,1.2+i*.17,-h/2+.35,.2,0x277150,'illustrative memory DIMM');box(mem,.35,.045,.9,2,-h/2+.18,.2,0x275780,'illustrative storage device');tagExplode(mem,0,.9,0,.5);root.add(mem);
 }else if(d.kind==='firewall'){
  const npu=new T.Group();npu.name='Crypto NPU';npu.userData={slot:'Crypto NPU',side:'front',anchor:[-.6,.1,0]};box(npu,1.9,.38,1.7,-.6,-.18,0,0x7e8990,'illustrative packet-acceleration package');for(let i=0;i<7;i++)box(npu,2,.24,.06,-.6,.05,-.25+i*.13,0x966947,'heatsink fin');tagExplode(npu,0,1.1,0,.42);root.add(npu);
  const mgmt=new T.Group();mgmt.name='Mgmt Complex';mgmt.userData={slot:'Mgmt Complex',side:'front',anchor:[2,.08,.1]};box(mgmt,1.05,.25,.9,2,-.18,.1,0x829298,'illustrative control processor');box(mgmt,.35,.045,.9,2.9,-.28,.1,0x275780,'illustrative storage');tagExplode(mgmt,0,.85,0,.52);root.add(mgmt);
 }else if(d.kind==='patch'){
  const cassette=new T.Group();cassette.name='LC Cassettes';cassette.userData={slot:'LC Cassettes',side:'front',anchor:[0,.1,z-1]};box(cassette,3.6,.42,1.1,-2,-.12,z-1,0x285565,'illustrative LC cassette 1');box(cassette,3.6,.42,1.1,2,-.12,z-1,0x285565,'illustrative LC cassette 2');tagExplode(cassette,0,.75,.65,.25);root.add(cassette);
  const tray=new T.Group();tray.name='Splice Tray';tray.userData={slot:'Splice Tray',side:'rear',anchor:[0,.1,-.6]};box(tray,5,.12,1.4,0,-.3,-.7,0x33413f,'illustrative fiber-management tray');tagExplode(tray,0,1,0,.48);root.add(tray);
 }

 const devPorts=ports(d);
 devPorts.forEach((p,idx)=>{
  const px=(d.kind==='server'?1.85:-2.4)+idx*.72,py=d.kind==='router'?-.22:0,frontZ=z+.05;
  const grp=new T.Group();grp.name=`port-${p}`;
  grp.userData={slot:p,side:'front',anchor:[px,py,frontZ+.14]};
  root.add(grp);
  const fiber=p.startsWith('Fo');
  box(grp,.46,.32,.05,px,py,frontZ,d.kind==='patch'?look.face:fiber?FINISH.silver:FINISH.jackShield,'port bezel',fiber?.42:.25,fiber?.34:.6);
  box(grp,.36,.22,.03,px,py,frontZ+.03,d.kind==='patch'?FINISH.lcAqua:FINISH.jack,'port bore');
  const ps=live.ports[p];
  const led=ps?.disabled||!online?FINISH.ledOff:ps?.cabled?(ps.up?FINISH.ledUp:FINISH.ledDown):FINISH.ledOff;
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
   const col=p.startsWith('Fo')?0x12a5b8:0x2f6fd6;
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
   box(bay,1.25,h*.78,.08,px,0,-z-.04,FINISH.silver,'PSU face',.42,.36);
   box(bay,1.18,h*.72,.68,px,0,-z+.32,0x9ea6ac,'PSU body',.45,.4);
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
   box(tray,1.22,h*.76,.06,fx,0,-z-.04,0x24282c,'fan face',.3,.55);
   box(tray,1.14,h*.68,.55,fx,0,-z+.26,0x58676b,'fan body',.5,.42);
   box(tray,.07,.16,.04,fx+.44,-.18,-z-.08,accent,'fan latch',.22,.4);
  }
 }
 return root;
}

const KIND_MODEL={switch:'c9300-48p',router:'c8300-2n2s-4t2x',server:'r760',firewall:'fpr-1140',patch:'cch-01u',workstation:'precision-5680'} as const;
function kindFinish(kind:Device['kind']):{body:number;face:number}{return FINISH[KIND_MODEL[kind]];}

export function applianceMesh(d:Device,b:Board):T.Group{
 if(d.reference)return chassis(d.reference,false,liveFromBoard(b,d));
 const g=new T.Group(),online=deviceOnline(d),look=kindFinish(d.kind);
 g.name=KIND_MODEL[d.kind];
 const mats=new Map<string,T.MeshStandardMaterial>();
 const material=(c:number,metal:number,rough:number,em:number)=>{const k=`${c}/${metal}/${rough}/${em}`;let m=mats.get(k);if(!m){m=new T.MeshStandardMaterial({color:c,metalness:metal,roughness:rough,emissive:em,emissiveIntensity:em?.6:0});mats.set(k,m);}return m;};
 const add=(w:number,h:number,dp:number,x:number,y:number,z:number,c:number,em=0,name='',metal=.26,rough=.56,parent:T.Object3D=g)=>{
  const m=new T.Mesh(new T.BoxGeometry(w,h,dp),material(c,metal,rough,em));
  m.position.set(x,y,z);m.name=name;parent.add(m);return m;
 };
 const silver=(w:number,h:number,dp:number,x:number,y:number,z:number,name='')=>add(w,h,dp,x,y,z,FINISH.silver,0,name,.42,.34);
 if(d.kind==='workstation'){
  // Precision 5680-style silver unibody, black keyboard deck and display bezel (schematic proportions).
  add(.72,.05,.48,0,.025,0,look.body,0,'unibody base',.4,.4);
  add(.6,.004,.2,0,.052,.03,0x24282c,0,'keyboard deck',.2,.7);
  add(.17,.003,.1,0,.052,.17,0xaeb5bb,0,'trackpad',.3,.4);
  add(.66,.42,.04,0,.28,-.16,look.body,0,'display lid',.4,.4);
  add(.64,.40,.006,0,.28,-.138,0x111315,0,'display bezel',.1,.6);
  add(.60,.35,.01,0,.28,-.135,online?0x3b78a8:0x15181a,online?0x1d4f78:0,'screen',.1,.3);
  add(.14,.08,.12,0,.07,-.16,0x8e979e,0,'hinge',.5,.35);
  return g;
 }
 const u=d.kind==='router'||d.kind==='server'?2:1,h=u*.09-.008;
 add(1.08,h,1.02,0,0,0,look.body,0,'chassis');
 add(1.14,h,.03,0,0,.505,look.face,0,'front bezel',.24,.6);
 add(1.08,h-.01,.025,0,0,-.505,look.body,0,'rear panel');
 // Top vents and rack-ear screws read as real sheet metal on the light bench.
 for(const x of [-.3,.3])for(let i=0;i<7;i++)add(.3,.002,.014,x,h/2+.001,-.05+i*.045,0x17191c,0,'top vent slot',.2,.7);
 for(const x of [-.555,.555])add(.012,.012,.006,x,0,.523,FINISH.silver,0,'rack screw',.5,.3);
 const led=(x:number,y:number,col:number,on:boolean,name='status LED')=>add(.022,.014,.008,x,y,.524,on?col:FINISH.ledOff,on?col:0,name,.1,.35);
 if(d.kind!=='patch'){
  led(-.5,h/2-.022,online?FINISH.ledUp:FINISH.ledDown,true,'system LED');
  led(-.5,h/2-.042,FINISH.ledUp,online,'power LED');
 }
 const ps=ports(d);
 // Port housings sit behind each simulated socket; the socket bore itself stays at its anchor position.
 ps.forEach((p,idx)=>{
  const px=-.36+idx*.14,fiber=p.startsWith('Fo');
  if(d.kind==='patch')add(.11,.05,.008,px,-.01,.522,0x0f1113,0,'LC adapter frame');
  else if(fiber)silver(.11,.054,.01,px,-.01,.522,'SFP+ cage');
  else add(.108,.052,.01,px,-.01,.522,FINISH.jackShield,0,'RJ45 housing',.3,.5);
 });
 if(d.kind==='switch'){
  // C9300-48P: black chassis; the Fo cages sit on the C9300-NM-8X1-style uplink module.
  const fo=ps.map((p,i)=>[p,-.36+i*.14] as const).filter(([p])=>p.startsWith('Fo'));
  if(fo.length){const x0=fo[0][1]-.075,x1=fo[fo.length-1][1]+.075;add(x1-x0,h-.012,.004,(x0+x1)/2,0,.5205,0x2a2f34,0,'uplink module plate',.3,.5);}
  silver(.2,.05,.03,-.32,0,-.52,'PSU 1');silver(.2,.05,.03,.1,0,-.52,'PSU 2');
  add(.1,.05,.03,.38,0,-.52,0x15181b,0,'fan module');
 }else if(d.kind==='router'){
  // Catalyst 8300: two NIM bay blanks to the right of the fixed ports.
  for(const y of [.042,-.042])add(.36,.07,.01,.33,y,.522,0x3a4148,0,'NIM bay blank',.3,.5);
  for(const y of [.042,-.042])for(const x of [.16,.5])add(.01,.01,.006,x,y,.528,FINISH.silver,0,'NIM screw',.5,.3);
  silver(.22,.13,.03,-.4,0,-.52,'PSU 1');silver(.22,.13,.03,.4,0,-.52,'PSU 2');
 }else if(d.kind==='server'){
  // R760: 2U front with 2x6 drive carriers, silver hot-swap PSUs at the rear.
  for(let r=0;r<2;r++)for(let i=0;i<6;i++){
   const x=.06+i*.083,y=r===0?.04:-.04;
   add(.074,.07,.01,x,y,.522,0x1a1d20,0,'drive carrier');
   add(.06,.008,.004,x,y-.026,.528,0x9aa2a8,0,'drive handle',.45,.35);
   led(x+.028,y+.026,FINISH.ledUp,online,'drive LED');
  }
  silver(.24,.13,.03,-.4,0,-.52,'PSU 1');silver(.24,.13,.03,.4,0,-.52,'PSU 2');
 }else if(d.kind==='firewall'){
  // FPR-1140: black 1U front with a vent field to the right of the ports.
  for(let i=0;i<5;i++)add(.3,.005,.004,.33,.026-i*.013,.522,0x0e1012,0,'front vent');
 }else if(d.kind==='patch'){
  // CCH-01U: black housing with aqua duplex LC adapters and a white label strip.
  for(let i=0;i<10;i++){const x=-.08+i*.058;add(.05,.034,.012,x,-.01,.522,FINISH.lcAqua,0,'LC adapter (unsimulated)',.15,.5);}
  add(1.0,.008,.003,0,.028,.522,0xe8ecee,0,'label strip',.05,.7);
 }
 ps.forEach((p,idx)=>{
  const px=-.36+idx*.14,c=b.cables.find(x=>(x.a.device===d.id&&x.a.port===p)||(x.b.device===d.id&&x.b.port===p));
  const up=c?carrier(b,c):false;
  // Socket bore: dimensions/position are the cable anchor contract read by sceneAppliance.
  add(.09,.038,.024,px,-.01,.525,d.kind==='patch'?FINISH.lcAqua:FINISH.jack,0,`${p} socket`,.1,.85);
  if(d.kind!=='patch')add(.032,.018,.026,px,.02,.528,c&&online?(up?FINISH.ledUp:FINISH.ledDown):FINISH.ledOff,c&&up&&online?FINISH.ledUp:0,`${p} link LED`,.1,.35);
 });
 return g;
}

export function disposeGroup(root:T.Object3D){const g=new Set<T.BufferGeometry>(),m=new Set<T.Material>();root.traverse(o=>{if(o instanceof T.Mesh||o instanceof T.LineSegments){g.add(o.geometry);for(const item of Array.isArray(o.material)?o.material:[o.material])m.add(item);}});g.forEach(x=>x.dispose());m.forEach(x=>x.dispose());}
