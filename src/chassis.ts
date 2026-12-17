import {deviceRole,ROLE_STYLE} from './roles.ts';
import {pbrFinish,addLedHalos,syncHalos,halosOf} from './graphics/pbr.ts';
import {seatPlug,negotiate,negotiationMs,onAllScenesGone} from './graphics/tactile.ts';
import {uiSound} from './graphics/sounds.ts';
import {PHYSICAL} from './specs/physical.ts';
import {frontPortNumber} from './panels.ts';
import {activityHz,disabledPort,ledFamily,linkColour} from './ledBehavior.ts';
import * as T from 'three';
import {rebatch,unbatch,rebatchRack,unbatchRack} from './batch.ts';
import {applianceModels,deviceModelLabel,internalAssemblies,realPortName,references,type InternalPartInfo,type Reference} from './references.ts';
import type {Board,Device,Kind} from './board.ts';
import {basePorts,carrier,deviceUnits,portMedium,ports,isShelf} from './board.ts';
import {panelSpec,usesPanelPorts,ledLegend,jackLegend,U_H,RACK_FACE_W,type Extra,type Jack,type PanelSpec
,modSig} from './panels.ts';
import {deviceOnline,fanBays,hasDualPsu,portOptic,psuBays,psuPair,transceivers} from './hardware.ts';
import {deviceComponents,ledState} from './anatomy.ts';
import {physicalPortPositions} from './physicalPorts.ts';
import {portStat,poeBudget,type PortState} from './portTelemetry.ts';
import type {Cable,CableType} from './board.ts';
import type {OpticKind} from './hardware.ts';
import {QSFP_OPTICS,isQsfpOptic,SFP_OPTICS,isSfpOptic,pullTabColour,opticVendor,type OpticVendor} from './optics.ts';
import {opticLook,slotModule,type OpticLook} from './opticsCatalog.ts';
import {cageClass,isRj45Cable,CABLE_STYLE} from './cabling.ts';

export type PortLive={cabled:boolean;up:boolean;disabled:boolean;media:'copper'|'fiber';optic:OpticKind};
export type ChassisLive={online:boolean;ports:Record<string,PortLive>;psus:boolean[];psuBlank?:boolean[];pulledFan?:number;psuFailed?:boolean[];fansOut?:number[];fansFailed?:number[]};

export function liveFromBoard(b:Board,d:Device):ChassisLive{
 const map:Record<string,PortLive>={};
 for(const p of ports(d)){
  const c=b.cables.find(x=>(x.a.device===d.id&&x.a.port===p)||(x.b.device===d.id&&x.b.port===p));
  map[p]={cabled:Boolean(c),up:c?carrier(b,c):false,disabled:d.disabled.includes(p),media:portMedium(d,p),optic:c||d.optics?.[p]?portOptic(d,p):'empty'};
 }
 const pb=psuBays(d),fb=fanBays(d);
 return {online:deviceOnline(d),ports:map,psus:pb.length?pb.map(x=>x.installed||Boolean(x.blank)):psuPair(d),psuBlank:pb.map(x=>Boolean(x.blank)),pulledFan:d.pulledFan,psuFailed:pb.map(x=>x.failed),fansOut:fb.filter(f=>!f.installed).map(f=>f.slot),fansFailed:fb.filter(f=>f.failed).map(f=>f.slot)};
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
 cw9166i:{body:0xf4f6f7,face:0xc8d0d4},
 'cp-8841':{body:0x2b2f33,face:0x4b5156},
} as const;
/** Reference switch finishes: body paint, front bezel, cage metal and bore. */
const REF_FINISH:Record<Reference,{body:number;front:number;cage:number;bore:number;status:number;metal:number}>={
 'nexus-93180yc-fx3':{body:0x2d3338,front:0x2d3338,cage:0xc3cad0,bore:0x0b0d0f,status:0x1c2024,metal:.3},
 'qfx5120-48y':{body:0x2a2d30,front:0x2a2d30,cage:0xbac2c7,bore:0x0b0d0f,status:0x1b1e20,metal:.3},
 'cx-8325-jl625a':{body:0xc2c7c4,front:0xd7dbd8,cage:0xa9b1b6,bore:0x15181a,status:0xb7bcb9,metal:.2},
};

export function chassis(key:Reference,detail=true,live?:ChassisLive){
 const refJacks=panelSpec({kind:'switch',reference:key}).jacks;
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
  // Full port maps: every cage is a simulated slot (legacy six first, the rest from the shared panel layout).
  const mapped=(fam==='SFP28'?(i<=4?PORT_MAP[i-1]:undefined):i<=2?PORT_MAP[3+i]:undefined)??refJacks[(fam==='SFP28'?0:48)+i-1]?.slot;
  const modelPort=physicalPortPositions({kind:'switch',reference:key}).find(p=>p.family===fam&&p.index===i);
  if(modelPort){x=modelPort.x;y=modelPort.y;}
  const slot=mapped??`${fam} ${i}`;
  const grp=new T.Group();grp.name=`${fam} cage ${i}`;
  grp.userData={slot,side:'front',anchor:[x,y,front+.12],mapped:Boolean(mapped)};
  root.add(grp);
  boxTo(grp,w,.248,.042,x,y,front+.017,silver,'cage bezel',.42,.34);
  boxTo(grp,w-.032,.182,.02,x,y,front+.042,black,'cage bore',.1,.85);
  if(detail){
   boxTo(grp,w-.06,.032,.018,x,y-.056,front+.052,hole,'cage latch');
   if(mapped&&(PORT_MAP as readonly string[]).includes(mapped))boxTo(grp,w,.026,.024,x,y+(i%2===1?.148:-.148),front+.032,mapped.startsWith('Fo')?0x12a5b8:0x2f6fd6,'mapped marker',.2,.4);
   portLabels.push({x,y,n:i,top:i%2===1,qsfp:fam==='QSFP28'});
  }
  // Map-scale meshes keep link LEDs (and plugs) on the six simulated cages only.
  if(!detail&&!mapped)return;
  portRig(grp,{c:new T.Vector3(x,y,front+.052),u:new T.Vector3(1,0,0),v:new T.Vector3(0,1,0),n:new T.Vector3(0,0,1),w:w-.032,h:.182,lift:0},{slot:mapped,kind:'cage',below:y<0,detail,copperInCage:Boolean(mapped)&&!mapped!.startsWith('Fo')});
 }
 const portLabels:{x:number;y:number;n:number;top:boolean;qsfp:boolean}[]=[];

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
  const F=(x:number,y:number,zz:number,w=1,h=1,lift=0):PortFrame=>({c:new T.Vector3(x,y,zz),u:new T.Vector3(1,0,0),v:new T.Vector3(0,1,0),n:new T.Vector3(0,0,1),w,h,lift});
  for(const x of [-5.13,5.13])for(const y of [-.30,.30])screwHead(root,F(x,y,front+.022),.05);
  // Engraved legends: LED names, SFP/QSFP numbers above top-row and below bottom-row cages, model badge.
  const legend=ledLegend(spec.brand??'',spec.model,'switch'),ink=key==='cx-8325-jl625a'?'#2a2f33':'#e8edf0';
  decal(root,`ref/${key}|front|inspect`,F(0,0,front+.026,9.88,.92),2600,(g,W)=>{
   const k=W/9.88,X=(x:number)=>(x+4.94)*k,Y=(y:number)=>(.46-y)*k;g.fillStyle=ink;g.strokeStyle=ink;
   g.font=`700 ${(.052*k).toFixed(1)}px Arial, Helvetica, sans-serif`;g.textAlign='left';g.textBaseline='middle';
   leds.forEach(([y],i)=>g.fillText(legend[leds.length-1-i]??'',X(-4.665),Y(y)));
   for(const p of portLabels){g.font=`600 ${((p.qsfp?.07:.058)*k).toFixed(1)}px Arial, Helvetica, sans-serif`;g.textAlign='center';g.textBaseline=p.top?'bottom':'top';g.fillText(String(p.n),X(p.x+(p.qsfp?0:.03)),Y(p.top?p.y+.176:p.y-.176));}
   g.font=`700 ${(.05*k).toFixed(1)}px Arial, Helvetica, sans-serif`;g.textAlign='right';g.textBaseline='middle';g.fillText(spec.model,X(4.85),Y(-.425));
  });
 }
 applyPortViews(root,live?viewsFromLive(live):new Map(PORT_MAP.map(p=>[p,{state:'notconnect',poe:false,optic:p.startsWith('Fo')?'SR':'none'} satisfies PortView])));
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
 const labels=physicalPortPositions(d),X1=new T.Vector3(1,0,0),Y1=new T.Vector3(0,1,0),Z1=new T.Vector3(0,0,1);
 for(const p of labels){
  if(p.connector==='RJ45'){
   const face=new T.Group();face.name=p.label;face.userData={...(p.slot?{slot:p.slot}:{slot:p.label}),side:'front',anchor:[p.x,p.y,front+.12],physical:true};root.add(face);
   box(face,.25,.2,.06,p.x,p.y,front+.035,FINISH.jackShield,'RJ45 shield');box(face,.19,.13,.025,p.x,p.y,front+.075,black,'RJ45 socket');
   portRig(face,{c:new T.Vector3(p.x,p.y,front+.065),u:X1,v:Y1,n:Z1,w:.25,h:.2,lift:.004},{slot:p.slot,kind:'rj45',below:belowOf(labels,p,false),poe:poeBudget(d)!==undefined,detail:true});
  }else if(p.connector==='SFP+'){
   const slot=p.slot??p.label,face=new T.Group();face.name=p.label;face.userData={slot,side:'front',anchor:[p.x,p.y,front+.12],physical:true};root.add(face);
   box(face,.26,.23,.065,p.x,p.y,front+.035,FINISH.silver,'SFP+ cage rim');box(face,.2,.16,.032,p.x,p.y,front+.08,black,'SFP+ opening');
   portRig(face,{c:new T.Vector3(p.x,p.y,front+.0675),u:X1,v:Y1,n:Z1,w:.2,h:.16,lift:.005},{slot:p.slot,kind:'cage',below:belowOf(labels,p,false),detail:true,copperInCage:Boolean(p.slot)&&!p.slot!.startsWith('Fo')});
  }
 }
 // Front furniture: SYST/STAT/SPD/PoE LED column with MODE button, ear screws, engraved numbers and badge.
 const F=(x:number,y:number,zz:number,w=1,h=1,lift=0):PortFrame=>({c:new T.Vector3(x,y,zz),u:X1,v:Y1,n:Z1,w,h,lift});
 const legend=['SYST','STAT','SPD','PoE'],x0=Math.min(...labels.map(p=>p.x))-.42,online=deviceOnline(d);
 box(root,.5,.78,.02,x0-.02,0,front+.045,0x15191c,'front status panel');
 legend.forEach((t,i)=>{const col=i===0?(online?FINISH.ledUp:FINISH.ledOff):i===1&&online?FINISH.ledUp:FINISH.ledOff;const m=box(root,.06,.045,.02,x0-.18,.27-i*.15,front+.062,col,`${t} status LED`);if(col!==FINISH.ledOff)m.material=ledMaterial('green');});
 box(root,.1,.07,.03,x0-.16,-.34,front+.065,0x8b9399,'MODE button');
 for(const x of [-5.03,5.03]){box(root,.3,.9,.06,x,0,front,steel,'rack ear');for(const y of [-.28,.28]){box(root,.12,.1,.012,x,y,front+.034,0x11181a,'rack screw opening');screwHead(root,F(x,y,front+.03),.045);}}
 decal(root,'legacy/c9300-48p|front|inspect',F(0,0,front+.0365,9.78,.9),2600,(g,W)=>{
  const k=W/9.78,X=(x:number)=>(x+4.89)*k,Y=(y:number)=>(.45-y)*k;g.fillStyle='#e8edf0';g.strokeStyle='#e8edf0';
  g.font=`700 ${(.05*k).toFixed(1)}px Arial, Helvetica, sans-serif`;g.textAlign='left';g.textBaseline='middle';
  legend.forEach((t,i)=>g.fillText(t,X(x0-.13),Y(.27-i*.15)));g.fillText('MODE',X(x0-.09),Y(-.34));
  for(const p of labels){const below=belowOf(labels,p,false),hh=p.connector==='RJ45'?.1:.115;g.font=`600 ${(.055*k).toFixed(1)}px Arial, Helvetica, sans-serif`;g.textAlign='center';g.textBaseline=below?'top':'bottom';g.fillText(portNumber(p.label),X(p.x),Y(below?p.y-hh-.008:p.y+hh+.008));}
  g.font=`800 ${(.06*k).toFixed(1)}px Arial, Helvetica, sans-serif`;g.textAlign='right';g.textBaseline='middle';g.fillText('CISCO  Catalyst 9300',X(4.7),Y(.405));
 });
 return root;
}

/** 360° inspector mesh for any device, with port LEDs and plugs reflecting the board. */
export function inspectMesh(d:Device,b:Board):T.Group{
 if(meshUsesPanel(d))return panelMesh(d,b,'inspect');
 const m=legacyInspectMesh(d,b);m.userData.inspect=true;addExtraSockets(m,d,true);pbrFinish(m);addLedHalos(m);applyPortLive(m,b,d);return m;
}
function legacyInspectMesh(d:Device,b:Board):T.Group{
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
  box(rj,.3,.2,.02,2.1,-.92,-1.985,FINISH.jack,'Cu1 adapter jack',.1,.85);
  portRig(rj,{c:new T.Vector3(2.1,-.92,-1.98),u:new T.Vector3(-1,0,0),v:new T.Vector3(0,1,0),n:new T.Vector3(0,0,-1),w:.34,h:.24,lift:.005},{slot:'Cu1',kind:'rj45',detail:true});return root;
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
  // Per-model internals from vendor technical guides where public; otherwise a clearly labelled representative layout.
  const ix=SERVER_INTERNALS[d.modelKey??d.reference??''],tag=ix?ix.model:'representative layout';
  box(root,9.42,.045,depth-.55,0,-h/2+.12,0,0x174438,`${tag} · system board`,.2,.65);
  const cpu=new T.Group();cpu.name=`${ix?.cpus??2} CPUs`;cpu.userData={slot:'Dual CPUs',side:'front',anchor:[0,.1,.1]};
  for(const x of (ix?.cpus??2)===1?[0]:[-1.9,1.9]){box(cpu,1.5,.58,1.45,x,-h/2+.48,.12,0x87959b,`${tag} · CPU heatsink (${ix?.cpu??'2-socket server CPU'})`);box(cpu,1.62,.05,1.52,x,-h/2+.78,.12,0x4785ce,'socket retention plate');}tagExplode(cpu,0,1.25,0,.42);root.add(cpu);
  const nd=ix?.dimms??16,per=Math.max(1,Math.round(nd/4));
  const dimm=new T.Group();dimm.name=`${nd} DDR5 DIMM slots`;dimm.userData={slot:'DDR5 DIMMs',side:'front',anchor:[0,.1,0]};for(const x of [-3.4,-1.15,.75,3.0])for(let i=0;i<per;i++)box(dimm,.05,.42,1.55,x+i*(.5/per),-h/2+.36,.1,0x287454,`${tag} · ECC RDIMM`);tagExplode(dimm,0,.9,0,.5);root.add(dimm);
  const riser=new T.Group();riser.name='OCP & Risers';riser.userData={slot:'OCP & Risers',side:'rear',anchor:[0,.2,-z+1.2]};const nr=ix?.risers??2;for(let r=0;r<nr;r++)box(riser,1.6,.58,1.8,-3+r*(6/Math.max(1,nr)),-h/2+.48,-z+1.3,0x42505a,`${tag} · PCIe riser ${r+1}`);box(riser,1.7,.16,1.6,.5,-h/2+.28,-z+1.1,0x286084,`${tag} · OCP 3.0 NIC slot`);tagExplode(riser,0,1.1,-.55,.55);root.add(riser);
  const nf=ix?.fans??6;for(let i=1;i<=nf;i++){const fx=-3.5+(i-1)*(7/Math.max(1,nf-1||1));const fan=new T.Group();fan.name=`Fan ${i}`;fan.userData={slot:`Fan ${i}`,side:'front',anchor:[fx,.1,z-1]};box(fan,Math.min(1,6.5/nf),.78,.55,fx,-h/2+.52,z-1,0x35434a,`${tag} · hot-plug fan module`);tagExplode(fan,0,0,.85,.32);root.add(fan);}
 }else if(d.kind==='router'){
  const qfp=new T.Group();qfp.name='QFP & CPU';qfp.userData={slot:'QFP & CPU',side:'front',anchor:[-.9,.1,0]};box(qfp,2,.54,1.75,-.9,-h/2+.44,0,0x77868a,'representative layout · forwarding processor');for(let i=0;i<7;i++)box(qfp,2.1,.25,.06,-.9,-h/2+.72,-.25+i*.13,0x9a6a43,'processor heatsink fin');tagExplode(qfp,0,1.15,0,.42);root.add(qfp);
  const bays=new T.Group();bays.name='NIM & SM Bays';bays.userData={slot:'NIM & SM Bays',side:'front',anchor:[2,.2,z-1]};for(let i=0;i<3;i++)box(bays,1.45,.44,1.3,1.8+i*1.55,h*.16,z-1.1,0x42535a,`Illustrative modular bay ${i+1}`);tagExplode(bays,0,.75,.8,.3);root.add(bays);
  const mem=new T.Group();mem.name='DRAM & M.2';mem.userData={slot:'DRAM & M.2',side:'front',anchor:[2,-.1,0]};for(let i=0;i<3;i++)box(mem,.08,.34,1.4,1.2+i*.17,-h/2+.35,.2,0x277150,'representative layout · memory DIMM');box(mem,.35,.045,.9,2,-h/2+.18,.2,0x275780,'representative layout · storage device');tagExplode(mem,0,.9,0,.5);root.add(mem);
 }else if(d.kind==='firewall'){
  const npu=new T.Group();npu.name='Crypto NPU';npu.userData={slot:'Crypto NPU',side:'front',anchor:[-.6,.1,0]};box(npu,1.9,.38,1.7,-.6,-.18,0,0x7e8990,'representative layout · packet-acceleration package');for(let i=0;i<7;i++)box(npu,2,.24,.06,-.6,.05,-.25+i*.13,0x966947,'heatsink fin');tagExplode(npu,0,1.1,0,.42);root.add(npu);
  const mgmt=new T.Group();mgmt.name='Mgmt Complex';mgmt.userData={slot:'Mgmt Complex',side:'front',anchor:[2,.08,.1]};box(mgmt,1.05,.25,.9,2,-.18,.1,0x829298,'representative layout · control processor');box(mgmt,.35,.045,.9,2.9,-.28,.1,0x275780,'representative layout · storage');tagExplode(mgmt,0,.85,0,.52);root.add(mgmt);
 }else if(d.kind==='patch'){
  const cassette=new T.Group();cassette.name='LC Cassettes';cassette.userData={slot:'LC Cassettes',side:'front',anchor:[0,.1,z-1]};box(cassette,3.6,.42,1.1,-2,-.12,z-1,0x285565,'representative layout · LC cassette 1');box(cassette,3.6,.42,1.1,2,-.12,z-1,0x285565,'representative layout · LC cassette 2');tagExplode(cassette,0,.75,.65,.25);root.add(cassette);
  const tray=new T.Group();tray.name='Splice Tray';tray.userData={slot:'Splice Tray',side:'rear',anchor:[0,.1,-.6]};box(tray,5,.12,1.4,0,-.3,-.7,0x33413f,'representative layout · fiber-management tray');tagExplode(tray,0,1,0,.48);root.add(tray);
 }

 const devPorts=basePorts(d);
 devPorts.forEach((p,idx)=>{
  const px=(d.kind==='server'?1.85:-2.4)+idx*.72,py=d.kind==='router'?-.22:0,frontZ=z+.05;
  const grp=new T.Group();grp.name=`port-${p}`;
  grp.userData={slot:p,side:'front',anchor:[px,py,frontZ+.14]};
  root.add(grp);
  const fiber=p.startsWith('Fo');
  box(grp,.46,.32,.05,px,py,frontZ,d.kind==='patch'?look.face:fiber?FINISH.silver:FINISH.jackShield,'port bezel',fiber?.42:.25,fiber?.34:.6);
  box(grp,.36,.22,.03,px,py,frontZ+.03,d.kind==='patch'?FINISH.lcAqua:FINISH.jack,'port bore');
  portRig(grp,{c:new T.Vector3(px,py,frontZ+.025),u:new T.Vector3(1,0,0),v:new T.Vector3(0,1,0),n:new T.Vector3(0,0,1),w:.46,h:.32,lift:.02},{slot:p,kind:d.kind==='patch'?'lc':fiber?'cage':'rj45',below:false,detail:true});
 });
 // Front furniture: LED legend cluster (PWR/STATUS…), ear screws, engraved port names and model badge.
 const F=(x:number,y:number,zz:number,w=1,h=1,lift=0):PortFrame=>({c:new T.Vector3(x,y,zz),u:new T.Vector3(1,0,0),v:new T.Vector3(0,1,0),n:new T.Vector3(0,0,1),w,h,lift});
 for(const x of [-5.12,5.12])for(const y of [-h*.3,h*.3])screwHead(root,F(x,y,z+.065),.05);
 const legend=d.kind==='patch'?[]:ledLegend('',KIND_MODEL[d.kind],d.kind).slice(0,2),lx=d.kind==='server'?-4.55:-4.4;
 legend.forEach((t,i)=>{const m=box(root,.07,.05,.03,lx,h*.22-i*.16,z+.06,FINISH.ledOff,`${t} status LED`,.15,.3);m.material=ledMaterial(online?(i===0||d.kind!=='server'?'green':'green'):'off');});
 decal(root,`legacy/${d.kind}|front|inspect`,F(0,0,z+.042,9.86,h-.06),2400,(g,W,H)=>{
  const k=W/9.86,X=(x:number)=>(x+4.93)*k,Y=(y:number)=>((h-.06)/2-y)*k;g.fillStyle='#e8edf0';
  g.font=`700 ${(.06*k).toFixed(1)}px Arial, Helvetica, sans-serif`;g.textAlign='left';g.textBaseline='middle';
  legend.forEach((t,i)=>g.fillText(t,X(lx+.07),Y(h*.22-i*.16)));
  devPorts.forEach((p,idx)=>{const px=(d.kind==='server'?1.85:-2.4)+idx*.72,py=d.kind==='router'?-.22:0;g.font=`600 ${(.07*k).toFixed(1)}px Arial, Helvetica, sans-serif`;g.textAlign='center';g.textBaseline='bottom';g.fillText(realPortName(d,p),X(px),Y(py+.19));});
  g.font=`800 ${(.075*k).toFixed(1)}px Arial, Helvetica, sans-serif`;g.textAlign='right';g.textBaseline='bottom';g.fillText(deviceModelLabel(d),X(4.75),Y(-(h-.06)/2+.06));void H;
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

const KIND_MODEL:Record<Kind,'c9300-48p'|'c8300-2n2s-4t2x'|'r760'|'fpr-1140'|'cch-01u'|'precision-5680'|'cw9166i'|'cp-8841'>={switch:'c9300-48p',router:'c8300-2n2s-4t2x',server:'r760',firewall:'fpr-1140',patch:'cch-01u',workstation:'precision-5680',ap:'cw9166i',phone:'cp-8841',power:'r760'};
function kindFinish(kind:Device['kind']):{body:number;face:number}{return FINISH[KIND_MODEL[kind]];}

/** Map/bench/rack-scale mesh for any device, with port LEDs and plugs reflecting the board. */
export function applianceMesh(d:Device,b:Board):T.Group{
 if(meshUsesPanel(d))return panelMesh(d,b,'map');
 const m=d.reference?chassis(d.reference,false,liveFromBoard(b,d)):legacyApplianceMesh(d,b);addExtraSockets(m,d,false);pbrFinish(m);addLedHalos(m);applyPortLive(m,b,d);return m;
}
function legacyApplianceMesh(d:Device,b:Board):T.Group{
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
 const ps=basePorts(d);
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
  const px=-.36+idx*.14;
  // Socket bore: dimensions/position are the cable anchor contract read by sceneAppliance.
  add(.09,.038,.024,px,-.01,.525,d.kind==='patch'?FINISH.lcAqua:FINISH.jack,0,`${p} socket`,.1,.85);
  portRig(g,{c:new T.Vector3(px,-.01,.527),u:new T.Vector3(1,0,0),v:new T.Vector3(0,1,0),n:new T.Vector3(0,0,1),w:.108,h:.052,lift:.004},{slot:p,kind:d.kind==='patch'?'lc':p.startsWith('Fo')?'cage':'rj45',poe:d.kind==='switch'&&poeBudget(d)!==undefined&&!p.startsWith('Fo'),detail:false});
 });
 return g;
}

export function disposeGroup(root:T.Object3D){const g=new Set<T.BufferGeometry>(),m=new Set<T.Material>();root.traverse(o=>{if(o instanceof T.Mesh||o instanceof T.LineSegments){g.add(o.geometry);for(const item of Array.isArray(o.material)?o.material:[o.material])m.add(item);}});g.forEach(x=>x.dispose());m.forEach(x=>x.dispose());}

/* ───────────── Port furniture: link/activity LEDs, plugged boots, optics, decals ─────────────
   Shared by every mesh family (reference chassis, legacy compact meshes, panel-driven models).
   LEDs and plugs reference module-level unit geometry and a shared material palette, so a rack full
   of gear adds meshes but almost no new GPU resources. Live state is applied in place by
   applyPortLive(): LED materials are swapped and each `module-<slot>` plug group is rebuilt from a
   handful of boxes, without rebuilding the device or touching the camera. */

const UNIT_BOX=new T.BoxGeometry(1,1,1),UNIT_PLANE=new T.PlaneGeometry(1,1),SCREW=new T.CylinderGeometry(1,1,1,14).rotateX(Math.PI/2);
const noRay=()=>{};
const SHARED=new Map<string,T.MeshStandardMaterial>();
function sharedMat(c:number,em=0,ei=0,metal=.2,rough=.5){const k=`${c}/${em}/${ei}/${metal}/${rough}`;let m=SHARED.get(k);if(!m){m=new T.MeshStandardMaterial({color:c,emissive:em,emissiveIntensity:ei,metalness:metal,roughness:rough});SHARED.set(k,m);}return m;}
/** Boot/jacket colours by cable type, optic bail colours by optic class. */
export const PLUG_COLORS={'os2-sc-apc':0x16a34a,'osfp-dac':0x141a20,'cat5e-ethernet':0x9ca3af,'cat8-ethernet':0xea7a14,'om3-lc-lc':0x18c3d1,'om5-lc-lc':0x84cc16,'mpo16-om4':0x7c3aed,'cat6-ethernet':0x2f6fd6,'cat6a-ethernet':0x5b4fd0,'om4-lc-lc':0x12a5b8,'os2-lc-lc':0xd9a400,'sfp28-dac':0x3d434a,'qsfp28-dac':0x2b3036,'qsfp56-dac':0x3a3340,'qsfpdd-dac':0x1f2a33,'qsfp28-aoc':0x22b8cf,'mpo12-om4':0x12a5b8,'mpo12-om4-apc':0x16a34a,'mpo12-os2':0xe8c21a,'stack-cable':0x4b5563,'qsfp28-4x25g-dac':0x1f2937,'qsfpdd-2x100g-dac':0x111827,SR:0xd8c9a3,LR:0x3b6fd6,dacShell:0xc3cad0,optic:0xb7c0c6} as const;
export const LED_COLORS={off:0x23292d,green:0x2fd27a,amber:0xf2a531} as const;
export type LedColor=keyof typeof LED_COLORS;
export const ledMaterial=(c:LedColor)=>c==='off'?sharedMat(LED_COLORS.off,0,0,.1,.4):sharedMat(LED_COLORS[c],LED_COLORS[c],c==='green'?1.1:1,.1,.3);

/** A jack's face frame: centre on the faceplate, right/up/outward axes, opening size and how far its frame stands proud. */
export type PortFrame={c:T.Vector3;u:T.Vector3;v:T.Vector3;n:T.Vector3;w:number;h:number;lift:number};
export type RigKind='rj45'|'cage'|'lc';
/** `active`: an LC/SC jack on active gear (an ONT's PON port) gets a link LED; passive panel adapters do not. */
export type RigOptions={slot?:string;kind:RigKind;below?:boolean;poe?:boolean;detail:boolean;copperInCage?:boolean;active?:boolean};
function fbox(parent:T.Object3D,f:PortFrame,du:number,dv:number,dn:number,sw:number,sh:number,sd:number,mat:T.Material,name:string){
 const m=new T.Mesh(UNIT_BOX,mat),ax=(k:'x'|'y'|'z')=>Math.max(1e-5,Math.abs(f.u[k])*sw+Math.abs(f.v[k])*sh+Math.abs(f.n[k])*sd);
 m.scale.set(ax('x'),ax('y'),ax('z'));m.position.copy(f.c).addScaledVector(f.u,du).addScaledVector(f.v,dv).addScaledVector(f.n,dn);
 m.name=name;m.raycast=noRay;parent.add(m);return m;
}
/**
 * Link/activity LEDs and an (initially empty) `module-<slot>` plug group for one jack.
 * RJ-45: two LEDs in the top corners (left link/activity, right PoE on PoE switches, else speed/activity).
 * SFP/QSFP cage: one LED above top-row cages and below bottom-row cages. LC adapters carry no LED.
 * Non-simulated jacks (no slot) get dark LEDs only.
 */
export function portRig(parent:T.Object3D,f:PortFrame,o:RigOptions):T.Group{
 const g=new T.Group();g.name=o.slot?`port rig ${o.slot}`:'port rig';g.userData.portRig=o.slot??'';parent.add(g);
 const t=Math.min(f.w,f.h)*.1,id=o.slot??'jack';
 const led=(du:number,dv:number,sw:number,sh:number,role:'link'|'act'|'poe',name:string)=>{const m=fbox(g,f,du,dv,f.lift+t/2,sw,sh,t,ledMaterial('off'),name);m.userData.led=role;if(o.slot)m.userData.portLed={slot:o.slot,role};return m;};
 if(o.kind==='rj45'){const lw=f.w*.17,lh=f.h*.12;led(-f.w*.33,f.h*.37,lw,lh,'link',`${id} link LED`);led(f.w*.33,f.h*.37,lw,lh,o.poe?'poe':'act',o.poe?`${id} PoE LED`:`${id} activity LED`);}
 else if(o.kind==='lc'&&o.active){const lh=Math.min(f.h*.14,f.w*.14),lw=Math.min(f.w*.3,lh*2.4);led(0,f.h/2+lh*.9,lw,lh,'link',`${id} PON LED`);}
 else if(o.kind==='cage'){const lh=Math.min(f.h*.14,f.w*.12),lw=Math.min(f.w*.26,lh*2.4);led(-f.w*.28,(o.below?-1:1)*(f.h/2+lh*.85),lw,lh,'link',`${id} link LED`);}
 if(o.slot){const plug=new T.Group();plug.name=`module-${o.slot}`;plug.userData.plugRig={slot:o.slot,frame:f,kind:o.kind,detail:o.detail,copperInCage:Boolean(o.copperInCage),below:Boolean(o.below)};g.add(plug);}
 return g;
}

/** What a jack shows: link state, PoE delivery, the plugged cable type and the seated optic. */
export type PortView={/** v42: the seated module's look (opticsCatalog: pull tab, fins, twin port, WDM bands) */look?:OpticLook;state:PortState;poe:boolean;cable?:CableType;optic:OpticKind|'none';/** Host vendor's pull-tab colour convention (optics.pullTabColour). */vendor?:OpticVendor;/** Activity blink rate (Hz) from the port counters; 0 = steady. */hz?:number;/** Link LED colour per vendor table. */linkColor?:LedColor};
const ledFor=(role:'link'|'act'|'poe',v:PortView):LedColor=>role==='poe'?(v.poe?'amber':'off'):v.state==='up'?(v.linkColor??'green'):v.state==='down'&&role==='link'?'amber':v.state==='disabled'&&v.linkColor?v.linkColor:'off';

function buildPlug(plug:T.Group,v:PortView){
 plug.clear();
 const {frame:f,kind,detail,copperInCage,slot,below}=plug.userData.plugRig as {frame:PortFrame;kind:RigKind;detail:boolean;copperInCage:boolean;slot:string;below?:boolean};
 const W=f.w,H=f.h,s=Math.min(W,H);
 // Bottom row of a stacked pair: the plug is mounted upside down — RJ-45 latch down, SFP bail / QSFP pull tab at the bottom
 // edge flips to the top (mirror every vertical offset).
 const flip=below?-1:1;
 const part=(du:number,dv:number,dn:number,sw:number,sh:number,sd:number,mat:T.Material,name:string,boot=false)=>{const m=fbox(plug,f,du,dv*flip,dn,sw,sh,sd,mat,name);if(boot)m.userData.plugBoot=slot;return m;};
 const cab=v.cable?sharedMat((PLUG_COLORS as Record<string,number>)[v.cable]??parseInt(CABLE_STYLE[v.cable].color.slice(1),16),0,0,.12,.6):undefined;
 const rj45=(z0:number)=>{
  if(!cab)return;const d=s*1.1;
  part(0,-H*.02,z0+d/2,W*.74,H*.6,d,cab,'RJ45 boot',true);
  part(0,-H*.02,z0+d+s*.3,W*.42,H*.4,s*.6,cab,'cable strain relief');
  if(detail){part(0,H*.25,z0+d*.4,W*.3,H*.12,d*.6,cab,'RJ45 latch tab');part(0,-H*.02,z0-s*.12,W*.62,H*.44,s*.28,sharedMat(0xdfe8ec,0,0,.05,.2),'RJ45 clear plug');}
 };
 if(kind==='rj45'){rj45(f.lift*.4);return;}
 // Duplex LC as shipped: a uniboot (one round boot, both ferrules, rotating latch — single-mode cords here, per
 // cableSpec.cableConnectors) or a classic duplex pair (two boots joined by a duplex clip).
 const uni=v.cable==='os2-lc-lc';
 const lcPair=(dv:number,dn:number,spread:number,bw:number,bh:number,bd:number)=>{if(!cab)return;
  if(!detail){part(0,dv,dn,bw*2.2,bh,bd,cab,uni?'LC uniboot':'LC boot',true);return;}
  if(uni){part(0,dv,dn,spread*2+bw*.9,bh,bd*.55,cab,'LC uniboot head',true);part(0,dv,dn+bd*.5,bw*1.15,bh*.85,bd*.7,cab,'LC uniboot boot');part(0,dv+bh*.5,dn-bd*.15,spread*2,bh*.12,bd*.3,sharedMat(0xd9dee2,0,0,.1,.5),'uniboot polarity latch');return;}
  for(const k of [-1,1])part(k*spread,dv,dn,bw,bh,bd,cab,'LC boot',true);
  part(0,dv+bh*.42,dn-bd*.2,spread*2+bw*.6,bh*.14,bd*.3,sharedMat(0xd9dee2,0,0,.1,.5),'LC duplex clip');};
 if(kind==='lc'){lcPair(0,f.lift+s*.55,W*.2,W*.3,H*.55,s*1.1);return;}
 const q=v.optic!=='none'&&isQsfpOptic(v.optic)?QSFP_OPTICS[v.optic]:undefined;
 const dac=v.cable==='sfp28-dac'||v.cable==='stack-cable'||v.cable==='qsfp28-4x25g-dac'||v.cable==='qsfpdd-2x100g-dac'||(!copperInCage&&v.optic==='DAC')||Boolean(q&&!q.dom);
 if(dac){
  part(0,0,s*.45,W*.88,H*.76,s*.9,sharedMat(PLUG_COLORS.dacShell,0,0,.7,.28),'DAC SFP shell');
  if(detail)part(0,-H*.3,s*.95,W*.5,H*.14,s*.25,sharedMat(0x2b3034,0,0,.2,.6),'DAC pull tab');
  part(0,0,s*1.3,W*.56,H*.56,s*.9,sharedMat(PLUG_COLORS['sfp28-dac'],0,0,.15,.6),'DAC boot',true);
  return;
 }
 if(copperInCage&&(!v.cable||isRj45Cable(v.cable))){if(cab){part(0,0,s*.3,W*.86,H*.74,s*.7,sharedMat(0x8c9ca2,0,0,.5,.38),'copper SFP module');rj45(s*.65);}return;}
 if(q){
  // QSFP-family module: longer metal body, colour-coded pull tab, then LC pair or a single MPO boot (AOC: fixed jacket).
  const lk=v.look,hex=(c:string)=>parseInt(c.slice(1),16);
  part(0,0,s*.35,W*.9,H*.8,s*.8,sharedMat(PLUG_COLORS.optic,0,0,.62,.28),`${q.short} module${lk?` ${lk.label}`:''}`);
  part(0,-H*.32,s*.85,W*.7,H*.14,s*.5,sharedMat(lk?hex(lk.tab):parseInt(pullTabColour(v.optic,v.vendor).hex.slice(1),16),0,0,.2,.45),'QSFP pull tab');
  // v42: OSFP finned top (riding heat-sink fins along the module top), WDM wavelength bands on the label, printed label plate
  if(lk&&detail){
   if(lk.fins)for(let k=0;k<7;k++)part(-W*.36+k*W*.12,H*.44,s*.3,W*.05,H*.1,s*.7,sharedMat(0xa9b2b8,0,0,.75,.3),'OSFP heat-sink fin');
   lk.bands.forEach((b,k)=>part(-W*.3+k*W*.1,H*.36,s*.72,W*.07,H*.05,s*.04,sharedMat(hex(b),0,0,.1,.5),'WDM wavelength band'));
   part(W*.2,H*.36,s*.72,W*.34,H*.05,s*.03,sharedMat(0xe8edf0,0,0,.05,.7),`label ${lk.label}`);
  }
  if(lk?.twinPort&&cab&&q.cable!=='qsfp28-aoc'){ // twin-port module: two MPO-12 or two duplex-LC connectors side by side
   if(q.cable.startsWith('mpo'))for(const k of [-1,1])part(k*W*.22,H*.06,s*1.2,W*.36,H*.34,s,cab,'MPO-12 boot (twin port)',true);
   else for(const k of [-1,1])part(k*W*.22,H*.06,s*1.2,W*.32,H*.32,s,cab,'LC duplex boot (twin port)',true);
   return;
  }
  if(q.cable==='qsfp28-aoc'){part(0,0,s*1.25,W*.5,H*.5,s*.9,sharedMat(PLUG_COLORS['qsfp28-aoc'],0,0,.15,.6),'AOC boot',true);return;}
  if(!cab)return;
  if(q.cable.startsWith('mpo'))part(0,H*.06,s*1.2,W*.62,H*.36,s,cab,q.cable==='mpo16-om4'?'MPO-16 boot':'MPO-12 boot',true);
  else lcPair(H*.06,s*1.2,W*.16,W*.24,H*.36,s);
  return;
 }
 if(v.optic==='none'||!isSfpOptic(v.optic))return;
 part(0,0,s*.25,W*.88,H*.78,s*.6,sharedMat(PLUG_COLORS.optic,0,0,.62,.28),'transceiver body');
 // Bail colour follows the usual convention: SR beige/black, LR blue, ER red, ZR/ZX white.
 // Bail colour: the host vendor's convention (optics.pullTabColour) — the same source as the 2D faceplate.
 part(0,-H*.3,s*.6,W*.82,H*.16,s*.18,sharedMat(parseInt(pullTabColour(v.optic,v.vendor).hex.slice(1),16),0,0,.2,.45),'bail clasp');
 if(detail)part(0,H*.08,s*.56,W*.6,H*.36,s*.06,sharedMat(0x192326,0,0,.1,.8),'duplex LC bore');
 lcPair(H*.06,s*1.1,W*.18,W*.28,H*.42,s);
}

/** Swap LED materials and rebuild plug groups in place from per-slot views. */
/** Refresh LEDs and plugs; a batched device (batch.ts) is re-batched so the merged draw matches. */
export function applyPortViews(root:T.Object3D,views:ReadonlyMap<string,PortView>){
 if(root.userData.wantBatch){unbatch(root);applyPortViewsRaw(root,views);if(!root.userData.posing)rebatch(root);return;}
 applyPortViewsRaw(root,views);
}
/* v46 tactile: the previous port views per device+scale (a rebuilt rack scene keeps them), so a newly seated plug clicks home
   and a fresh link negotiates on its LEDs; the first build of a model never animates. */
type PrevPort={cable?:string;optic:string;up:boolean};
const PREV_VIEWS=new Map<string,Map<string,PrevPort>>();onAllScenesGone(()=>PREV_VIEWS.clear());
function applyPortViewsRaw(root:T.Object3D,views:ReadonlyMap<string,PortView>){
 const plugs:T.Group[]=[],key=root.userData.tactileKey as string|undefined,prev=key?PREV_VIEWS.get(key):undefined,next=new Map<string,PrevPort>(),ledsBy=new Map<string,T.Mesh[]>();
 for(const [s,v] of views)next.set(s,{cable:v.cable,optic:String(v.optic),up:v.state==='up'});
 root.traverse(o=>{
  const L=o.userData?.portLed as {slot:string;role:'link'|'act'|'poe'}|undefined;
  if(L&&o instanceof T.Mesh&&L.role!=='poe')(ledsBy.get(L.slot)??ledsBy.set(L.slot,[]).get(L.slot)!).push(o);
  if(L&&o instanceof T.Mesh&&o.userData.negotiating)return; /* mid-negotiation LEDs keep their amber until the tween hands over */
  if(L&&o instanceof T.Mesh){const v=views.get(L.slot);const col=v?ledFor(L.role,v):'off';o.material=ledMaterial(col);o.userData.ledColor=col;o.userData.blinkHz=L.role!=='poe'&&v?.hz?v.hz:0;o.userData.ledLook=col==='off'?'off':`${o.userData.blinkHz?'blinking':'solid'} ${col}`;
   // An unlit LED reads the same as the faceplate around it: skip its draw call (big win on 128-port chassis).
   o.visible=col!=='off';}
  if(o.userData?.plugRig)plugs.push(o as T.Group);
 });
 for(const p of plugs){const v=views.get(p.userData.plugRig.slot);if(v)buildPlug(p,v);else p.clear();}
 if(prev&&key){
  const empty=(o?:string)=>!o||o==='none'||o==='empty';
  for(const p of plugs){const s=p.userData.plugRig.slot as string,a=prev.get(s),b=next.get(s);if(!b)continue;
   const newCable=Boolean(b.cable&&!a?.cable),newOptic=!b.cable&&!empty(b.optic)&&empty(a?.optic);
   if(newCable||newOptic){const f=p.userData.plugRig.frame as PortFrame;seatPlug(p,f.n,Math.min(f.w,f.h)*1.1,newCable?'cable':'optic');
    if(newCable&&!b.up)setTimeout(()=>uiSound('error'),360); /* seated, but no link: a quiet error tick */}}
  for(const [s,b] of next){const a=prev.get(s);if(!b.up||!a||a.up)continue;const v=views.get(s),leds=ledsBy.get(s)??[];if(!v||!leds.length)continue;
   negotiate(leds,ledMaterial('amber'),negotiationMs(b.cable),()=>{for(const m of leds){const L=m.userData.portLed as {role:'link'|'act'|'poe'};const col=ledFor(L.role,v);m.material=ledMaterial(col);m.visible=col!=='off';}syncHalos(halosOf(root));});}
 }
 if(key)PREV_VIEWS.set(key,next);
 syncHalos(halosOf(root));
}
const defaultCable=(c:Pick<Cable,'type'|'media'>):CableType=>c.type??(c.media==='fiber'?'om4-lc-lc':'cat6-ethernet');
/** Per-slot views from the shared telemetry model (state, PoE, cable type, optic). */
export function portViews(b:Board,d:Device):Map<string,PortView>{
 const pd=panelDevice(d),out=new Map<string,PortView>();
 const fam=ledFamily(d),vendor=opticVendor(panelSpec(pd).brand);
 for(const p of ports(d)){const st=portStat(b,pd,p),lc=st.state==='up'?linkColour(fam,st.speed||1000).colour:st.state==='disabled'?disabledPort(fam).colour:undefined;const opk=portMedium(d,p)==='fiber'&&d.kind!=='patch'?portOptic(d,p):undefined,mod=opk&&opk!=='empty'?slotModule(d,p,opk,panelSpec(pd).brand):undefined;
  out.set(p,{vendor,...(mod?{look:opticLook(mod.type,mod,vendor,opk)}:{}),state:st.state,hz:st.state==='up'?activityHz(st.counters?.util??0):0,...(lc&&lc in LED_COLORS?{linkColor:lc as LedColor}:{}),poe:st.poe?.status==='delivering',cable:st.cable?defaultCable(st.cable):undefined,optic:portMedium(d,p)==='fiber'&&d.kind!=='patch'?(!st.cable&&!d.optics?.[p]&&cageClass(d,p)?'empty':portOptic(d,p)):'none'});}
 return out;
}
/** Views for callers that only hold a ChassisLive snapshot (no board): no PoE, cable type inferred from the optic. */
export function viewsFromLive(live:ChassisLive):Map<string,PortView>{
 const out=new Map<string,PortView>();
 for(const [p,l] of Object.entries(live.ports)){
  const state:PortState=!live.online?'off':l.disabled?'disabled':l.cabled?(l.up?'up':'down'):'notconnect';
  const cable:CableType|undefined=!l.cabled?undefined:l.media==='copper'?'cat6-ethernet':l.optic==='LR'?'os2-lc-lc':l.optic==='DAC'?'sfp28-dac':'om4-lc-lc';
  out.set(p,{state,poe:false,cable,optic:l.media==='fiber'?l.optic:'none'});
 }
 return out;
}
/** Refresh every port LED and plug on an already-built mesh from the board (no rebuild, camera untouched). */
export function applyPortLive(root:T.Object3D,b:Board,d:Device){root.userData.tactileKey??=`${d.id}|${root.userData.inspect?'i':'m'}`;applyPortViews(root,portViews(b,d));root.userData.portLiveKey=portLiveKey(b,d);}
/** A key that changes whenever anything a port LED or plug shows could change. */
export function portLiveKey(b:Board,d:Device){
 const cab=b.cables.filter(c=>c.a.device===d.id||c.b.device===d.id).map(c=>{const o=c.a.device===d.id?c.b:c.a,od=b.devices.find(x=>x.id===o.device);return `${c.id}:${c.type??c.media}:${od?`${od.power}/${od.psus?.join()}/${od.disabled.join()}/${JSON.stringify(od.optics??{})}`:''}`;}).join('|');
 return `${d.power}/${d.psus?.join()}/${d.disabled.join()}/${JSON.stringify(d.optics??{})}/${JSON.stringify(d.opticPn??{})}/${JSON.stringify(d.portProfiles??{})}#${cab}`;
}

/** Phillips rack screw head, axis along the face normal. */
function screwHead(parent:T.Object3D,f:PortFrame,r:number){
 const m=new T.Mesh(SCREW,sharedMat(0xb9c1c6,0,0,.75,.3));m.scale.set(Math.abs(f.n.x)?r*.4:r,Math.abs(f.n.y)?r*.4:r,Math.abs(f.n.z)?r*.4:r);
 m.position.copy(f.c).addScaledVector(f.n,r*.2);m.name='rack screw';m.raycast=noRay;parent.add(m);
 for(const [a,b] of [[1,.22],[.22,1]])fbox(parent,f,0,0,r*.41,r*1.2*a,r*1.2*b,r*.04,sharedMat(0x2a3034,0,0,.3,.6),'screw recess');
}

/* Canvas-texture decals (engraved labels, port numbers, badges, perforation). Built only where a DOM
   canvas exists; cached per key so a rack of identical models shares one texture and material. */
const DECALS=new Map<string,T.MeshBasicMaterial>();
type Draw=(g:CanvasRenderingContext2D,W:number,H:number)=>void;
function decal(parent:T.Object3D,key:string,f:PortFrame,pxW:number,draw:Draw){
 if(typeof document==='undefined')return;
 let mat=DECALS.get(key);
 if(!mat){
  const cv=document.createElement('canvas'),W=pxW,H=Math.max(8,Math.round(pxW*f.h/f.w));cv.width=W;cv.height=H;
  const g=cv.getContext('2d');if(!g)return;draw(g,W,H);
  const tex=new T.CanvasTexture(cv);tex.colorSpace=T.SRGBColorSpace;tex.anisotropy=8;
  mat=new T.MeshBasicMaterial({map:tex,toneMapped:false,transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-2});DECALS.set(key,mat);
 }
 const m=new T.Mesh(UNIT_PLANE,mat);m.quaternion.setFromRotationMatrix(new T.Matrix4().makeBasis(f.u,f.v,f.n));
 m.scale.set(f.w,f.h,1);m.position.copy(f.c).addScaledVector(f.n,f.lift);m.name=`decal ${key.split('|')[0]}`;m.userData.decal=true;m.raycast=noRay;m.renderOrder=2;parent.add(m);return m;
}
/** Status-LED legends by product family, top to bottom (tiny engraved labels beside each LED). */
export {ledLegend};
const portNumber=(label:string)=>{const n=frontPortNumber(label);return Number.isFinite(n)?String(n):label.split(' · ')[0];};
/** Jacks in a two-row field: true when another jack sits directly above this one (label and LED go below). */
function belowOf(jacks:readonly {x:number;y:number;w?:number}[],j:{x:number;y:number;w?:number},yDown=true){const tol=yDown?.5:1e-3;return jacks.some(o=>o!==j&&Math.abs(o.x-j.x)<Math.max(yDown?1:.01,(j.w??0)*.3)&&(yDown?o.y<j.y-tol:o.y>j.y+tol));}

/* ───────────── Panel-driven meshes (v15 models) ─────────────
   Every model listed in panels.ts PANEL_MODELS is drawn from panelSpec(d): the same jack and extra
   rectangles the 2D faceplate draws are projected onto the matching 3D face, so the map, the racks
   and the 360° inspector show one layout. Panel units: x right, y DOWN, origin at the panel centre,
   jack/extra (x,y) is the top-left corner. */

type PanelDev=Pick<Device,'kind'|'reference'|'modelKey'>;
/** AP and phone boards saved without a model key render as the first catalog model of that kind. */
export function panelDevice<Dv extends PanelDev>(d:Dv):Dv{
 if(!d.reference&&!d.modelKey&&(d.kind==='ap'||d.kind==='phone'))return {...d,modelKey:applianceModels[d.kind][0].key};
 return d;
}
/** Rack gear without a reference chassis is drawn from its panel layout too, so every faceplate port has a real socket. */
export const meshUsesPanel=(d:PanelDev)=>!d.reference&&(usesPanelPorts(panelDevice(d))||RACK_KINDS.has(d.kind));
const RACK_KINDS=new Set<Kind>(['switch','router','server','firewall','patch','power']);

/** Rack-gear chassis depth in panel units (rack face = 340): switches shallow, servers deep. */
const RACK_DEPTH:Partial<Record<Kind,number>>={switch:250,router:290,firewall:262,server:430,patch:150,power:300};
/** 3D height of one 48 mm OpenU in map units (an EIA RU is .09). */
export const ORV3_UNIT_3D=.09*48/44.45;
const INSPECT_RACK_S=9.86/RACK_FACE_W,INSPECT_S=.03,MAP_RACK_W=1.08,MAP_FRONT_Z=.505;
const MAP_SIZE={tower:.36,ap:.345,disk:.345,phone:.352,laptop:.72} as const;
const FAN_COUNT:Partial<Record<Kind,number>>={switch:3,router:4,firewall:2,server:4};

/** Number of hot-swap fan trays on a panel-driven model (0 when the model is not panel-driven). */
export function panelFanCount(d:PanelDev):number{return meshUsesPanel(d)?panelSpec(panelDevice(d)).fans??FAN_COUNT[d.kind]??0:0;}

/** Exploded-view assemblies for panel models whose kind has no rack-gear internals list. */
export function panelAssemblies(d:PanelDev):InternalPartInfo[]|undefined{
 if(!meshUsesPanel(d))return undefined;
 const mi=MODEL_INTERNALS[d.modelKey??''];if(mi)return mi.parts;
 const shape=panelSpec(panelDevice(d)).shape;
 if(shape==='tower')return [
  {id:'Side Panel',label:'Tool-less Side Panel',role:'Release latch at the rear lifts the steel side cover for service access.'},
  {id:'Motherboard & CPU',label:'Motherboard, CPU & Cooler',role:'Desktop processor under a tower cooler; the integrated NIC drives the rear RJ-45 port.'},
  {id:'Memory & Storage',label:'DDR5 DIMMs & M.2 NVMe',role:'Field-replaceable memory and solid-state storage.'},
  {id:'Power Supply',label:'Internal ATX Power Supply',role:'Single internal PSU; the AC inlet is at the top of the rear panel.'},
 ];
 if(shape==='ap'||shape==='disk')return [
  {id:'Radome',label:'Radome & Status LED Lens',role:'Plastic cover that passes RF; the centre LED shows boot and client state.'},
  {id:'Radio & Antennas',label:'Wi-Fi Radios & Internal Antennas',role:'2.4/5/6 GHz radios with internal antenna elements (radios are not simulated).'},
  {id:'Ethernet & PoE',label:'mGig Ethernet & PoE Input',role:'The edge RJ-45 port carries data and powers the AP from a PoE switch port.'},
 ];
 if(shape==='phone')return [
  {id:'Handset',label:'Handset & Hook Switch',role:'Lifting the handset takes the line off-hook.'},
  {id:'Display & Keypad',label:'Display, Line Keys & Keypad',role:'Colour display with line/feature keys and the dial pad.'},
  {id:'Main Board',label:'Main Board & Ethernet Switch',role:'Built-in two-port switch: SW port to the network (PoE in), PC port passes a computer through.'},
 ];
 return undefined;
}

type Surface={o:T.Vector3;u:T.Vector3;v:T.Vector3;n:T.Vector3;su:number;sv:number};
const hexColor=(s:string|undefined,fallback:number)=>s&&/^#[0-9a-f]{6}$/i.test(s)?parseInt(s.slice(1),16):fallback;
const V=(x:number,y:number,z:number)=>new T.Vector3(x,y,z);

/** Near-black finishes (Cisco/Arista charcoal, NVIDIA black) render as a void under ACES at room exposure. Keep the real
    albedo, but let very dark finishes pick up more environment light and a faint neutral self-light so their form reads. */
function liftDark(m:T.MeshStandardMaterial,c:number,em:number){const r=(c>>16&255)/255,g=(c>>8&255)/255,b=(c&255)/255,L=.2126*r+.7152*g+.0722*b;if(L>=.16)return;
 const k=(.16-L)/.16;m.envMapIntensity=1+k*.9;if(!em){m.emissive.setHex(0x2a2f34);m.emissiveIntensity=.35*k;}}
class Kit{
 mats=new Map<string,T.MeshStandardMaterial>();geos=new Map<string,T.BufferGeometry>();
 mat(c:number,metal=.3,rough=.55,em=0,ei=0){rough=Math.max(.45,rough);metal=Math.min(.55,metal);const k=`${c}/${metal}/${rough}/${em}/${ei}`;let m=this.mats.get(k);if(!m){m=new T.MeshStandardMaterial({color:c,metalness:metal,roughness:rough,emissive:em,emissiveIntensity:ei});liftDark(m,c,em);this.mats.set(k,m);}return m;}
 geo(k:string,make:()=>T.BufferGeometry){let g=this.geos.get(k);if(!g){g=make();this.geos.set(k,g);}return g;}
 box(parent:T.Object3D,w:number,h:number,d:number,x:number,y:number,z:number,c:number,name='',metal=.3,rough=.55,em=0,ei=0){
  const r=(n:number)=>Math.round(n*1e6)/1e6,k=`b${r(w)}/${r(h)}/${r(d)}`;
  const m=new T.Mesh(this.geo(k,()=>new T.BoxGeometry(w,h,d)),this.mat(c,metal,rough,em,ei));m.position.set(x,y,z);m.name=name;parent.add(m);return m;
 }
 cyl(parent:T.Object3D,r:number,h:number,x:number,y:number,z:number,c:number,name='',metal=.2,rough=.5,em=0,ei=0){
  const m=new T.Mesh(this.geo(`c${r}/${h}`,()=>new T.CylinderGeometry(r,r,h,48)),this.mat(c,metal,rough,em,ei));m.position.set(x,y,z);m.name=name;parent.add(m);return m;
 }
 /** Axis-aligned box on a surface: pw×ph panel units, t world units thick, lifted `lift` along the normal. */
 on(s:Surface,parent:T.Object3D,pw:number,ph:number,t:number,pcx:number,pcy:number,lift:number,c:number,name='',metal=.3,rough=.55,em=0,ei=0){
  const w=pw*s.su,h=ph*s.sv,a=(k:'x'|'y'|'z')=>Math.abs(s.u[k])*w+Math.abs(s.v[k])*h+Math.abs(s.n[k])*t;
  const p=surfPoint(s,pcx,pcy,lift+t/2);
  return this.box(parent,a('x'),a('y'),a('z'),p.x,p.y,p.z,c,name,metal,rough,em,ei);
 }
}
function surfPoint(s:Surface,pcx:number,pcy:number,lift:number){return s.o.clone().addScaledVector(s.u,pcx*s.su).addScaledVector(s.v,pcy*s.sv).addScaledVector(s.n,lift);}

type Ctx={d:Device;spec:PanelSpec;live:ChassisLive;online:boolean;kit:Kit;root:T.Group;detail:boolean;q:number;board?:Board;ledNames?:Map<Extra,string>};

const JACK_LOOK:Record<Jack['type'],{frame:number;bore:number;metal:number}>={
 rj45:{frame:FINISH.jackShield,bore:FINISH.jack,metal:.3},sfp:{frame:FINISH.cageMetal,bore:FINISH.jack,metal:.55},qsfp:{frame:FINISH.cageMetal,bore:FINISH.jack,metal:.55},
 lc:{frame:0x0f1113,bore:FINISH.lcAqua,metal:.2},mpo:{frame:0x121517,bore:FINISH.lcAqua,metal:.2},usb:{frame:0x7a838a,bore:FINISH.jack,metal:.5},serial:{frame:0x8c959b,bore:0x0d0f11,metal:.6},blank:{frame:0x1b1f22,bore:0x0d0f11,metal:.3},
};

/** One jack: shield/cage frame, recessed bore (the cable-anchor socket for simulated slots), link LED, plugged module. */
function addJack(c:Ctx,s:Surface,j:Jack,pcx:number,pcy:number,below=false){
 const {kit,q}=c,side:'front'|'rear'=s.n.z<0?'rear':'front',slot=j.slot,look=JACK_LOOK[j.type];
 const grp=new T.Group();grp.name=slot?`port-${slot}`:`jack ${j.label}`;
 grp.userData={slot:slot??j.label,label:j.label,side,anchor:surfPoint(s,pcx,pcy,2.4*q).toArray(),physical:true,mapped:Boolean(slot),...(j.module?{moduleBay:j.module,swappable:true}:{})};
 c.root.add(grp);
 const bw=j.w*.75,bh=j.h*.7;
 if(c.detail){
  // Four-sided shield/cage around an open bore, so the opening reads as recessed from any angle.
  const sideW=(j.w-bw)/2,capH=(j.h-bh)/2;
  kit.on(s,grp,j.w,capH,2*q,pcx,pcy-(bh+capH)/2,0,look.frame,`${j.conn} frame`,look.metal,.4);
  kit.on(s,grp,j.w,capH,2*q,pcx,pcy+(bh+capH)/2,0,look.frame,`${j.conn} frame`,look.metal,.4);
  kit.on(s,grp,sideW,bh,2*q,pcx-(bw+sideW)/2,pcy,0,look.frame,`${j.conn} frame`,look.metal,.4);
  kit.on(s,grp,sideW,bh,2*q,pcx+(bw+sideW)/2,pcy,0,look.frame,`${j.conn} frame`,look.metal,.4);
 }else kit.on(s,grp,j.w,j.h,q,pcx,pcy,0,look.frame,`${j.conn} frame`,look.metal,.45);
 const bore=kit.on(s,grp,bw,bh,1.5*q,pcx,pcy,-.2*q,look.bore,slot?`${slot} socket`:'jack bore',.1,.85);
 if(slot)bore.userData={socket:slot,side};
 if(c.detail&&j.type==='rj45')kit.on(s,grp,bw*.36,bh*.22,.5*q,pcx,pcy+bh*.3,1.3*q,0x22272b,'RJ45 latch notch',.1,.8);
 if(c.detail&&(j.type==='sfp'||j.type==='qsfp'))kit.on(s,grp,bw*.9,.6,.4*q,pcx,pcy-bh*.38,1.3*q,0x9aa4aa,'cage spring tab',.6,.3);
 if(c.detail&&j.type==='usb')kit.on(s,grp,bw*.7,bh*.35,.5*q,pcx,pcy-bh*.15,1.3*q,0x2f6fd6,'USB tongue',.2,.5);
 if(j.type==='mpo'){kit.on(s,grp,bw*.22,bh*.18,1.2*q,pcx,pcy-bh*.62,.4*q,0x4b5157,'MPO key slot',.2,.6);
  if(c.detail&&/pinned \(male\)/.test(j.label))for(const dx of [-.4,.4])kit.on(s,grp,.5,.5,1.4*q,pcx+dx*bw,pcy,.6*q,0xd6dde2,'MPO guide pin',.8,.3);}
 const rig=j.type==='rj45'?'rj45':j.type==='sfp'||j.type==='qsfp'?'cage':j.type==='lc'||j.type==='mpo'?'lc':undefined;
 if(!rig||(!slot&&!c.detail))return;
 const f:PortFrame={c:surfPoint(s,pcx,pcy,0),u:s.u.clone(),v:s.v.clone().negate(),n:s.n.clone(),w:j.w*s.su,h:j.h*s.sv,lift:(c.detail?2:1)*q};
 portRig(grp,f,{slot,kind:rig,below,poe:rig==='rj45'&&poeBudget(c.d)!==undefined,detail:c.detail,copperInCage:rig==='cage'&&Boolean(slot)&&!slot!.startsWith('Fo'),active:rig==='lc'&&c.d.kind!=='patch'});
}

function addPsu(c:Ctx,s:Surface,cx:number,cy:number,w:number,h:number,fill:number,n:number,bodyDepth:number){
 const {kit,q}=c,side:'front'|'rear'=s.n.z<0?'rear':'front',seated=c.live.psus[n-1]??true,failed=Boolean(c.live.psuFailed?.[n-1]);
 const bay=new T.Group();bay.name=`PSU bay ${n}`;
 const pull=s.n.clone().multiplyScalar(26*q);
 bay.userData={slot:`PSU ${n}`,side,anchor:surfPoint(s,cx,cy,6*q).toArray(),pull:{dir:pull.toArray(),out:!seated},swappable:true};
 if(!seated)bay.position.copy(pull);
 c.root.add(bay);
 kit.on(s,bay,w,h,1.4*q,cx,cy,0,fill,'PSU faceplate',.42,.36);
 kit.on(s,bay,Math.max(1.5,w*.07),h*.62,4*q,cx-w*.4,cy,1.4*q,FINISH.silver,'PSU handle',.6,.3);
 kit.on(s,bay,w*.3,Math.min(h*.36,13),.6*q,cx+w*.08,cy-h*.12,1.4*q,0x11181b,'power inlet',.1,.8);
 kit.on(s,bay,Math.max(1.4,w*.06),h*.36,.8*q,cx+w*.4,cy+h*.12,1.4*q,0xc8622e,'PSU release latch',.2,.45);
 for(let i=0;i<3;i++)kit.on(s,bay,w*.42,.9,.3*q,cx+w*.08,cy+h*.14+i*2.4,1.4*q,0x1d2226,'PSU grille');
 const pLed=!seated||c.live.psuBlank?.[n-1]?FINISH.ledOff:failed?FINISH.ledWarn:c.online?FINISH.ledUp:FINISH.ledWarn;
 kit.on(s,bay,1.8,1.4,.8*q,cx-w*.22,cy+h*.36,1.4*q,pLed,'PSU LED',.15,.35,pLed,.5);
 if(c.detail)kit.on(s,bay,w*.96,h*.94,bodyDepth,cx,cy,-bodyDepth,0x8d969c,'PSU casing',.5,.38);
}

function addExtra(c:Ctx,s:Surface,e:Extra,psuIndex:number,bodyDepth:number){
 if(e.w<=0||e.h<=0)return;
 const {kit,q}=c,cx=e.x+e.w/2,cy=e.y+e.h/2;
 switch(e.kind){
  case 'psu':addPsu(c,s,cx,cy,e.w,e.h,hexColor(e.fill,0x8d969c),Number(e.text?.match(/(\d+)/)?.[1]??psuIndex),bodyDepth);return;
  case 'module':{
   // Line cards / supervisors (label "LC3: PID — …") are their own group so a swap pose can slide them out.
   const bay=e.label?.match(/^((?:LC|SUP|PIM|NM)\d*):/)?.[1],holder=bay?new T.Group():c.root;if(bay){holder.name=`card ${bay}`;holder.userData={swapModule:{slot:bay,dir:s.n.clone().multiplyScalar(30*q).toArray()},swappable:true};c.root.add(holder);}
   const fill=hexColor(e.fill,0x2b3034);kit.on(s,holder,e.w,e.h,.9*q,cx,cy,0,fill,e.text?`module ${e.text}`:'module plate',.3,.5);if(bay){kit.on(s,holder,1.6,e.h*.7,1.2*q,cx-e.w/2+1.5,cy,.9*q,FINISH.silver,'card ejector lever',.6,.3);kit.on(s,holder,1.6,e.h*.7,1.2*q,cx+e.w/2-1.5,cy,.9*q,FINISH.silver,'card ejector lever',.6,.3);}
   if(e.text&&/slot|pcie|sm|nim/i.test(e.text)){
    for(let i=0;i<3;i++)kit.on(s,c.root,e.w*.6,.9,.3*q,cx+e.w*.08,cy-e.h*.25+i*e.h*.25,.9*q,0x15181b,'module vent slot');
    kit.on(s,c.root,1.4,1.4,.6*q,cx-e.w/2+2,cy,.9*q,FINISH.silver,'module thumbscrew',.6,.3);
   }
   return;
  }
  case 'vent':{const rows=Math.max(2,Math.floor(e.h/3.2));for(let i=0;i<rows;i++)kit.on(s,c.root,e.w*.92,1.1,.4*q,cx,e.y+1.6+i*(e.h-3.2)/Math.max(1,rows-1),0,0x101214,'vent slot');return;}
  case 'led':{
   const name=c.ledNames?.get(e),st=name&&c.board?ledState(c.board,c.d,`led:${name}`):undefined;
   const col=st?(st.look==='off'?FINISH.ledOff:hexColor(st.color,FINISH.ledUp)):hexColor(e.fill,FINISH.ledUp),on=st?st.look!=='off':c.online;
   const m=kit.on(s,c.root,e.w,e.h,.9*q,cx,cy,0,on?col:FINISH.ledOff,'status LED',.15,.3,on?col:0,on?.6:0);
   if(name){m.userData.statusLed=name;m.userData.ledLook=st?(st.look==='solid off'?'off':st.look):on?'solid green':'off';}if(st?.blink){m.userData.blinkLed=true;m.userData.blinkHz=st.hz||0;m.userData.ledDev=c.d; /* table rate resolved by the renderer (ledMeaning.ledTableHz) — no ledMeaning import here (module-order cycle) */m.name=`status LED ${name} (blinking)`;}
   return;
  }
  case 'button':{kit.on(s,c.root,e.w,e.h,1.2*q,cx,cy,0,hexColor(e.fill,0xc9d1d6),`${e.label??e.text??'service'} button`,.4,.4);return;}
  case 'ground':{kit.on(s,c.root,e.w,e.h,1*q,cx,cy,0,0xb87333,'ground lug',.8,.3);kit.on(s,c.root,e.w*.35,e.h*.35,1.6*q,cx,cy,0,0xc0c6ca,'ground screw',.7,.3);return;}
  case 'screen':{kit.on(s,c.root,e.w,e.h,.6*q,cx,cy,0,c.online?0x1e5c6b:0x131a1e,'screen',.1,.3,c.online?0x1c5966:0,c.online?.55:0);return;}
  case 'text':{
   // Badge plate in contrast to the ink; the lettering itself is drawn by the face decal.
   const ink=hexColor(c.spec.ink,0xe9eef0),light=((ink>>16&255)+(ink>>8&255)+(ink&255))/3>128;
   kit.on(s,c.root,e.w*.9,Math.min(e.h,6),.3*q,cx,cy,0,light?0x14171a:0xd9dedb,`label ${e.text??''}`.trim(),.4,.45);return;
  }
 }
}

/** Fan tray on a face, or (for rear-I/O servers) an internal fan in the front fan wall. */
function addFanTray(c:Ctx,s:Surface,i:number,cx:number,w:number,h:number){
 const {kit,q}=c,pulled=c.live.fansOut?c.live.fansOut.includes(i):c.live.pulledFan===i,failed=Boolean(c.live.fansFailed?.includes(i)),side:'front'|'rear'=s.n.z<0?'rear':'front';
 const pull=s.n.clone().multiplyScalar(22*q);
 const tray=new T.Group();tray.name=`Fan tray ${i}`;tray.userData={slot:`Fan ${i}`,side,anchor:surfPoint(s,cx,0,6*q).toArray(),pull:{dir:pull.toArray(),out:pulled},swappable:true};
 if(pulled)tray.position.copy(pull);
 c.root.add(tray);
 kit.on(s,tray,w,h,1.2*q,cx,0,0,0x24282c,'fan faceplate',.3,.55);
 const rows=Math.max(3,Math.floor(h/4));
 for(let r=0;r<rows;r++)kit.on(s,tray,w*.7,1,.4*q,cx,-h*.36+r*(h*.72/Math.max(1,rows-1)),1.2*q,0x0b0d0f,'fan louver');
 kit.on(s,tray,1.6,h*.3,.8*q,cx+w*.4,h*.2,1.2*q,0x5c97db,'fan release latch',.22,.4);
 // Airflow arrow moulded on the handle: points out of the face for exhaust (port-side intake / front-to-back gear at the
 // rear), into it for intake (back-to-front "-B"/"PE" variants).
 {const flow=String((c.d as {airflow?:string}).airflow??'front-to-back'),exhaust=(side==='rear')===!/back-to-front|exhaust/.test(flow.replace('port-side-exhaust','back-to-front'));
  const k=Math.min(w,h)*.16*Math.max(s.su,s.sv),cone=new T.Mesh(new T.ConeGeometry(k*.55,k,3),sharedMat(0xd9dee2,0,.2,.5,.4));cone.name=`airflow arrow (${exhaust?'exhaust':'intake'})`;
  cone.position.copy(surfPoint(s,cx-w*.36,h*.22,1.6*q));cone.quaternion.setFromUnitVectors(new T.Vector3(0,1,0),s.n.clone().multiplyScalar(exhaust?1:-1));cone.raycast=()=>{};tray.add(cone);}
 const fLed=!c.online?FINISH.ledOff:pulled||failed?FINISH.ledWarn:FINISH.ledUp;
 kit.on(s,tray,1.6,1.2,.6*q,cx-w*.36,-h*.36,1.2*q,fLed,'fan LED',.15,.35,fLed,c.online?.45:0);
 if(c.detail)kit.on(s,tray,w*.92,h*.9,18*q,cx,0,-18*q,0x5a696d,'fan canister',.5,.42);
}

function rackAssembly(c:Ctx,id:string,i:number,n:number,W:number,H:number,D:number,zc:number){
 const {kit}=c,g=new T.Group();g.name=id;
 const x=n<=1?0:-W*.3+i*(W*.6/(n-1)),z=zc+(i%2?-D*.12:D*.08),yF=-H/2+.12,hh=Math.min(H*.42,.62);
 g.userData={slot:id,side:'front',anchor:[x,yF+hh,z]};
 if(/ASIC|NPU|QFP|Crypto/i.test(id)){
  kit.box(g,1.4,.1,1.4,x,yF+.05,z,0x26343b,`${id} package`,.4,.48);kit.box(g,.9,.06,.95,x,yF+.13,z,0x9caeb2,`${id} lid`,.62,.3);
  for(let k=0;k<8;k++)kit.box(g,1.3,hh,.05,x,yF+.16+hh/2,z-.4+k*.115,0xb57745,'heatsink fin',.65,.3);
 }else if(/CPU/i.test(id)){
  for(const dx of [-.9,.9]){kit.box(g,1.3,hh,1.25,x+dx,yF+hh/2+.04,z,0x87959b,'CPU heatsink',.55,.34);kit.box(g,1.4,.05,1.35,x+dx,yF+hh+.06,z,0x4785ce,'socket retention plate',.3,.4);}
 }else if(/DIMM|DRAM|Memory/i.test(id)){
  for(let k=0;k<6;k++)kit.box(g,.07,hh*.9,1.4,x-.35+k*.14,yF+hh*.45+.03,z,0x287454,'ECC DIMM',.28,.52);
  if(/M\.2|NVMe/i.test(id))kit.box(g,.35,.04,.9,x+.75,yF+.04,z,0x275780,'M.2 storage',.3,.5);
 }else if(/Power/i.test(id)){
  kit.box(g,W*.7,.14,.12,0,yF+.08,zc-D*.42,0x35474a,'power distribution backplane',.38,.45);
  g.userData.anchor=[0,yF+.2,zc-D*.42];
 }else if(/Bay|Riser|OCP/i.test(id)){
  kit.box(g,1.6,hh,1.5,x-.9,yF+hh/2+.03,z,0x42505a,`${id} carrier`,.35,.5);kit.box(g,1.4,.14,1.4,x+.9,yF+.1,z,0x286084,'network card',.3,.5);
 }else{
  kit.box(g,.9,hh*.6,.85,x,yF+hh*.3+.03,z,0x74868b,`${id} heatsink`,.55,.34);
  for(let k=0;k<3;k++)kit.box(g,.08,hh*.55,.75,x+.7+k*.15,yF+hh*.28+.03,z,0x287356,'DIMM',.28,.52);
 }
 tagExplode(g,0,1+.15*i,0,.42+.06*i);c.root.add(g);
}

/** Model-specific chassis internals from public vendor documentation (part counts and placement). */
const MODEL_INTERNALS:Record<string,{parts:InternalPartInfo[];build:(c:Ctx,W:number,H:number,D:number,zc:number,zF:number,zR:number)=>void}>={
 // NVIDIA Q32xx/Q34xx XDR switch user manual: 144 × 800G over 72 twin-port OSFP cages, 8 hot-swap PSUs, 10 hot-swap fans,
 // front management (2 × MGT, FNM, console, USB). Switch-silicon die count is not given there, so one ASIC complex is shown.
 'q3400':{
  parts:[
   {id:'Top Cover',label:'Service Lid',role:'Steel top cover; the 4U chassis is serviced from the front (cages) and rear (PSUs, fans).'},
   {id:'OSFP Cage Array',label:'72 Twin-Port OSFP Cages & Retimer Board',role:'Four rows of 18 cages behind the front panel; each cage carries two 800 Gb/s XDR ports (swNp1/swNp2) over 200 Gb/s-per-lane SerDes.'},
   {id:'Switch ASIC Complex',label:'Quantum-X800 Switch Silicon & Heat Sink',role:'115.2 Tb/s InfiniBand XDR switching under a tall finned heat sink in the airflow path (die count not published in the user manual).'},
   {id:'Management CPU Module',label:'x86 Management CPU Module, DRAM & SSD',role:'Runs NVOS and the subnet-manager agent; drives the front MGT, FNM, console and USB ports.'},
   {id:'Power Supplies',label:'8 × Hot-Swap AC PSUs',role:'N+N redundant supplies at the rear; any one can be replaced live.'},
   {id:'Fan Modules',label:'10 × Hot-Swap Fan Modules',role:'Rear fan wall pulling air front-to-back across the cages and the ASIC heat sink.'},
  ],
  build:(c,W,H,D,zc,zF,zR)=>{
   const {kit}=c,grp=(id:string)=>{const g=new T.Group();g.name=id;g.userData={slot:id,side:'front'};c.root.add(g);return g;},yF=-H/2+H*.04;
   // OSFP cage array: 4 rows × 18 cages, right behind the front panel, on a retimer/cage board
   const cages=grp('OSFP Cage Array'),cw=W*.86/18,ch=H*.17,cd=D*.16;
   kit.box(cages,W*.9,H*.02,cd*1.2,0,yF,zF-cd*.6,0x17483d,'cage carrier board',.2,.65);
   for(let r=0;r<4;r++)for(let k=0;k<18;k++)kit.box(cages,cw*.9,ch*.9,cd,-W*.43+cw*(k+.5),-H/2+H*.12+r*H*.2,zF-cd/2-.002,0x9aa4aa,'OSFP twin-port cage',.55,.35);
   tagExplode(cages,0,0,1,.3);
   // ASIC complex: board, package, tall finned heat sink mid-chassis
   const asic=grp('Switch ASIC Complex'),az=zc+D*.05;
   kit.box(asic,W*.8,H*.02,D*.45,0,yF,az,0x17483d,'switch main board',.2,.65);
   kit.box(asic,W*.22,H*.03,W*.22,0,yF+H*.025,az,0x26343b,'Quantum-X800 package',.4,.48);
   for(let k=0;k<22;k++)kit.box(asic,W*.012,H*.55,W*.26,-W*.15+k*W*.0143,yF+H*.04+H*.275,az,0xb57745,'ASIC heat-sink fin',.62,.3);
   kit.box(asic,W*.34,H*.03,W*.28,0,yF+H*.04,az,0x9caeb2,'heat-sink base / vapour chamber',.6,.3);
   tagExplode(asic,0,1.4,0,.45);
   // management CPU module near the front-right (management ports side)
   const cpu=grp('Management CPU Module'),mx=W*.36,mz=zF-D*.3;
   kit.box(cpu,W*.16,H*.02,D*.18,mx,yF+H*.1,mz,0x1e4d6b,'CPU module board',.2,.6);
   kit.box(cpu,W*.06,H*.12,W*.06,mx,yF+H*.18,mz,0x87959b,'CPU heat sink',.55,.34);
   for(let k=0;k<2;k++)kit.box(cpu,W*.006,H*.1,D*.12,mx+W*.045+k*W*.012,yF+H*.16,mz,0x287454,'DIMM',.28,.52);
   kit.box(cpu,W*.03,H*.008,D*.06,mx-W*.05,yF+H*.115,mz,0x275780,'M.2 SSD',.3,.5);
   tagExplode(cpu,1,1,0,.35);
   // 8 PSUs (rear, two rows of four) and 10 fan modules (rear fan wall)
   const ps=grp('Power Supplies');for(let k=0;k<8;k++)kit.box(ps,W*.1,H*.18,D*.32,-W*.44+(k%4)*W*.11,-H/2+H*.12+Math.floor(k/4)*H*.2,zR+D*.16,0x5d666c,`PSU ${k+1} body`,.4,.5);
   tagExplode(ps,-1,0,-1,.35);
   const fans=grp('Fan Modules');for(let k=0;k<10;k++){const fx=W*.02+(k%5)*W*.09,fy=-H/2+H*.3+Math.floor(k/5)*H*.42;kit.box(fans,W*.085,H*.38,D*.1,fx,fy,zR+D*.05,0x24282c,`fan module ${k+1}`,.3,.55);kit.cyl(fans,W*.035,D*.02,fx,fy,zR+D*.1,0x0b0d0f,'fan rotor',.2,.6).rotation.x=Math.PI/2;}
   tagExplode(fans,1,0,-1,.35);
  }},
 // Arista 7060X6-64PE: 2U 64 × 800G OSFP switch (4 rows × 16 columns) on 51.2 Tb/s Tomahawk 5 silicon, split dual PSUs, 4 centered rear fans.
 'arista-7060x6-64pe':{
  parts:[
   {id:'Top Cover',label:'Service Lid',role:'2U steel top cover enclosing the 51.2 Tb/s switching board and airflow shrouds.'},
   {id:'OSFP Cage Bank',label:'64 × 800G OSFP Cages (4 × 16)',role:'Four rows of 16 finned OSFP cages (32 belly-to-belly pairs) supporting 800G-DR8/VSR8/2VSR4/2FR4 optics and 2×400G breakouts.'},
   {id:'Tomahawk 5 ASIC',label:'51.2 Tb/s Switch ASIC & Copper Heat Sink',role:'Single-chip 51.2 Tb/s Ethernet switching silicon with copper vapor chamber and dense fin array.'},
   {id:'Supervisor CPU',label:'x86 EOS Control Plane Module',role:'Runs Arista EOS, BGP/EVPN routing daemon, gNMI telemetry, and drives front console/Mgmt1.'},
   {id:'Power Supplies',label:'2 × Hot-Swap Split Rear PSUs',role:'N+1 redundant rear power supplies split left and right feeding the 12 V midplane.'},
   {id:'Fan Modules',label:'4 × Hot-Swap Rear Fan Trays',role:'Four centered counter-rotating FAN-7022H trays pulling cool aisle air front-to-back across the OSFP optics and ASIC.'},
  ],
  build:(c,W,H,D,zc,zF,zR)=>{
   const {kit}=c,grp=(id:string)=>{const g=new T.Group();g.name=id;g.userData={slot:id,side:'front'};c.root.add(g);return g;},yF=-H/2+H*.06;
   const cages=grp('OSFP Cage Bank'),cw=W*.86/16,ch=H*.19,cd=D*.16;
   kit.box(cages,W*.92,H*.04,cd*1.15,0,yF,zF-cd*.58,0x17483d,'front optics board',.2,.65);
   for(let r=0;r<4;r++)for(let k=0;k<16;k++)kit.box(cages,cw*.88,ch*.86,cd,-W*.43+cw*(k+.5),-H/2+H*.15+r*H*.22,zF-cd/2-.002,0x9aa4aa,'800G OSFP cage',.55,.35);
   tagExplode(cages,0,0,1,.28);
   const asic=grp('Tomahawk 5 ASIC'),az=zc+D*.04;
   kit.box(asic,W*.84,H*.04,D*.48,0,yF,az,0x17483d,'main switch PCB',.2,.65);
   kit.box(asic,W*.26,H*.06,W*.22,0,yF+H*.05,az,0x26343b,'51.2T ASIC package',.4,.45);
   for(let k=0;k<18;k++)kit.box(asic,W*.013,H*.52,W*.24,-W*.13+k*W*.0152,yF+H*.34,az,0xb57745,'copper fin',.62,.3);
   tagExplode(asic,0,1.4,0,.44);
   const cpu=grp('Supervisor CPU'),mx=W*.34,mz=zF-D*.34;
   kit.box(cpu,W*.18,H*.04,D*.2,mx,yF+H*.14,mz,0x1e4d6b,'x86 EOS supervisor',.2,.6);
   kit.box(cpu,W*.07,H*.18,W*.07,mx,yF+H*.26,mz,0x87959b,'CPU heatsink',.55,.34);
   tagExplode(cpu,1,1,0,.35);
   const ps=grp('Power Supplies');for(const [i,px] of [-W*.36,W*.36].entries())kit.box(ps,W*.18,H*.7,D*.34,px,0,zR+D*.17,0x5d666c,`PSU ${i+1}`,.4,.5);
   tagExplode(ps,0,0,-1,.34);
   const fans=grp('Fan Modules');for(let k=0;k<4;k++){const fx=-W*.18+k*W*.12;kit.box(fans,W*.105,H*.76,D*.12,fx,0,zR+D*.06,0x24282c,`fan tray ${k+1}`,.3,.55);}
   tagExplode(fans,0,0,-1,.38);
  }},
 // Ciena Waveserver 5: 2U high-capacity coherent DWDM optical transport with 4 WaveLogic sleds.
 'ciena-waveserver-5':{
  parts:[
   {id:'Top Cover',label:'2U Optical Chassis Lid',role:'EMI-shielded top enclosure over the coherent DWDM sleds and high-speed midplane.'},
   {id:'WaveLogic Sleds',label:'4 × Coherent Optical Sleds (WaveLogic 5e/6e)',role:'Four hot-swappable front sleds converting client Ethernet (400G/800G) into tunable coherent DWDM line wavelengths.'},
   {id:'Optical Midplane',label:'High-Speed Control & Power Midplane',role:'Interconnects the 4 optical sleds, SAOS control processor, telemetry buses, and dual power feeds.'},
   {id:'SAOS Control Module',label:'x86 SAOS Control & Telemetry Blade',role:'Runs Ciena SAOS, NETCONF/gRPC optical telemetry, and monitors OSNR, chromatic dispersion, and pre-FEC BER.'},
   {id:'Power & Cooling',label:'Dual Redundant PSUs & Rear Fan Wall',role:'Rear hot-swap AC/DC power modules and high-static-pressure fans cooling the coherent DSPs.'},
  ],
  build:(c,W,H,D,zc,zF,zR)=>{
   const {kit}=c,grp=(id:string)=>{const g=new T.Group();g.name=id;g.userData={slot:id,side:'front'};c.root.add(g);return g;},yF=-H/2+H*.06;
   const sleds=grp('WaveLogic Sleds');
   for(let k=0;k<4;k++){
    const sx=-W*.36+k*W*.24;
    kit.box(sleds,W*.21,H*.74,D*.44,sx,0,zF-D*.23,0x2d4854,`WaveLogic sled ${k+1}`,.4,.45);
    kit.box(sleds,W*.16,H*.24,D*.22,sx,H*.18,zF-D*.25,0xb57745,`coherent DSP heatsink ${k+1}`,.62,.3);
   }
   tagExplode(sleds,0,0,1,.32);
   const mid=grp('Optical Midplane');
   kit.box(mid,W*.88,H*.68,D*.03,0,0,zc-D*.02,0x17483d,'optical midplane PCB',.2,.65);
   tagExplode(mid,0,1.1,0,.38);
   const ctrl=grp('SAOS Control Module');
   kit.box(ctrl,W*.3,H*.3,D*.24,0,yF+H*.22,zc-D*.18,0x1e4d6b,'SAOS control blade',.25,.55);
   tagExplode(ctrl,0,1.5,0,.44);
   const pwr=grp('Power & Cooling');
   for(let k=0;k<2;k++)kit.box(pwr,W*.2,H*.72,D*.28,-W*.34+k*W*.68,0,zR+D*.14,0x5d666c,`PSU ${k+1}`,.4,.5);
   for(let k=0;k<4;k++)kit.box(pwr,W*.09,H*.72,D*.12,-W*.14+k*W*.095,0,zR+D*.06,0x24282c,`fan ${k+1}`,.3,.55);
   tagExplode(pwr,0,0,-1,.36);
  }},
 // Palo Alto PA-3220: physical separation of Management Plane CPU and Data Plane NP/SP3 security ASICs.
 'pa-3220':{
  parts:[
   {id:'Top Cover',label:'2U Firewall Cover',role:'Steel service lid enclosing the separated Management Plane and Data Plane boards.'},
   {id:'Data Plane ASICs',label:'NP / SP3 Security Processing Engine',role:'Dedicated hardware packet-forwarding, App-ID, Content-ID, and IPSec crypto processors — insulated from management CPU load.'},
   {id:'Management Plane CPU',label:'Control Plane x86 CPU & Log SSD',role:'Runs PAN-OS WebUI, CLI, commits, routing daemons, and local traffic/system log storage.'},
   {id:'Front I/O Array',label:'12 × RJ45 + 8 × SFP/SFP+ Front Cages',role:'Hardware Layer-3 security-zone interfaces plus dedicated MGT, HA1/HA2, and console ports.'},
   {id:'Power & Cooling',label:'Dual Hot-Swap PSUs & Rear Fan Wall',role:'Redundant rear power modules and front-to-back cooling fans.'},
  ],
  build:(c,W,H,D,zc,zF,zR)=>{
   const {kit}=c,grp=(id:string)=>{const g=new T.Group();g.name=id;g.userData={slot:id,side:'front'};c.root.add(g);return g;},yF=-H/2+H*.06;
   const io=grp('Front I/O Array');
   kit.box(io,W*.9,H*.42,D*.14,0,yF+H*.26,zF-D*.07,0x8b98a0,'front I/O cage assembly',.5,.38);
   tagExplode(io,0,0,1,.28);
   const dp=grp('Data Plane ASICs');
   kit.box(dp,W*.48,H*.04,D*.46,-W*.18,yF,zc,0x17483d,'dataplane PCB',.2,.65);
   for(let k=0;k<2;k++)kit.box(dp,W*.16,H*.38,D*.18,-W*.28+k*W*.2,yF+H*.22,zc,0xb57745,`SP3/NP heatsink ${k+1}`,.62,.3);
   tagExplode(dp,-0.5,1.4,0,.44);
   const mp=grp('Management Plane CPU');
   kit.box(mp,W*.3,H*.04,D*.42,W*.26,yF,zc,0x1e4d6b,'management plane PCB',.2,.6);
   kit.box(mp,W*.12,H*.26,D*.14,W*.24,yF+H*.16,zc+D*.05,0x87959b,'mgmt CPU heatsink',.55,.34);
   kit.box(mp,W*.14,H*.06,D*.18,W*.26,yF+H*.06,zc-D*.12,0x275780,'PAN-OS log SSD',.3,.5);
   tagExplode(mp,0.6,1.3,0,.42);
   const pwr=grp('Power & Cooling');
   for(const [i,px] of [-W*.34,W*.34].entries())kit.box(pwr,W*.2,H*.68,D*.32,px,0,zR+D*.16,0x5d666c,`PSU ${i+1}`,.4,.5);
   for(let k=0;k<3;k++)kit.box(pwr,W*.12,H*.68,D*.12,-W*.14+k*W*.14,0,zR+D*.06,0x24282c,`fan ${k+1}`,.3,.55);
   tagExplode(pwr,0,0,-1,.34);
  }},
};

/** Server internals from vendor technical guides (CPU sockets, DIMM slots, riser count, fan modules). */
const SERVER_INTERNALS:Record<string,{model:string;cpus:number;cpu:string;dimms:number;risers:number;fans:number}>={
 r760:{model:'Dell PowerEdge R760',cpus:2,cpu:'Intel Xeon 4th/5th Gen Scalable',dimms:32,risers:3,fans:6},
 r660:{model:'Dell PowerEdge R660',cpus:2,cpu:'Intel Xeon 4th/5th Gen Scalable',dimms:32,risers:2,fans:4},
 'dl380-g11':{model:'HPE ProLiant DL380 Gen11',cpus:2,cpu:'Intel Xeon 4th/5th Gen Scalable',dimms:32,risers:3,fans:6},
};
function buildRack(c:Ctx,scale:'map'|'inspect'){
 // Desktop units (u = 0: home routers, ONTs) keep their drawn height instead of a full rack unit.
 const {spec,kit,d}=c,u=deviceUnits(d)||spec.u||spec.h/U_H;
 const sx=scale==='map'?MAP_RACK_W/RACK_FACE_W:INSPECT_RACK_S,sy=scale==='map'?(u*(spec.rackStandard==='orv3'?ORV3_UNIT_3D:.09)-.008)/spec.h:INSPECT_RACK_S;
 // Real chassis depth (mm, specs/physical.ts) where known; the class default otherwise.
 c.q=sx;c.root.userData.worldPerM=sx*spec.w/.44;const q=sx,W=spec.w*sx,H=spec.h*sy,depthU=Math.min(1000,PHYSICAL[d.modelKey??d.reference??'']?.d??RACK_DEPTH[d.kind]??260);
 // Map scale: the 3D cabinet is ~1 world unit deep; deep chassis (servers, 2RU 64-port switches) are clamped to the
 // cabinet's inside depth so nothing pokes through the rear doors/sides (QA31a C-1).
 const D=scale==='map'?Math.min(depthU*(1.02/430),.97):depthU*INSPECT_RACK_S,zc=scale==='map'?MAP_FRONT_Z-D/2:0,zF=zc+D/2,zR=zc-D/2;
 const body=hexColor(spec.body,0x2b3036),bezel=hexColor(spec.bezel,0x474e55),plate=.6*q;
 if(isShelf(d)){
  // Cantilever shelf (Tripp Lite SRSHELF2P1U): a 1U vented front lip with rack ears and a thin vented tray (305 mm deep)
  // at the bottom of the U, low side flanges and a rear stop lip — not a solid 1U box.
  const t=Math.max(.004,H*.07);
  // The 1U height is only the mounting brackets at the sides; the tray's front edge is a low lip so the unit on it stays visible.
  kit.box(c.root,W*.96,H*.3,t,0,-H/2+H*.15,zF-t/2,body,'shelf front lip',.45,.45);
  for(let i=0;i<18;i++)kit.box(c.root,W*.035,H*.12,t*1.1,-W*.42+i*W*.049,-H/2+H*.15,zF-t/2,0x050607,'lip vent slot',.2,.7);
  for(const sd of [-1,1]){kit.box(c.root,9*q,H,2*q,sd*(W/2-4.5*q),0,zF+q,bezel,'rack ear',.45,.4);kit.box(c.root,t,H,D*.25,sd*(W*.48-t/2),0,zF-D*.125,body,'shelf mounting bracket',.45,.45);}
  kit.box(c.root,W*.96,t,D,0,-H/2+t/2,zc,body,'shelf tray',.45,.45);
  for(let r=0;r<6;r++)for(let i=0;i<10;i++)kit.box(c.root,W*.05,t*1.1,D*.06,-W*.4+i*W*.09,-H/2+t/2,zF-D*.12-r*D*.14,0x050607,'tray vent slot',.2,.7);
  for(const sd of [-1,1])kit.box(c.root,t,H*.35,D,sd*(W*.48-t/2),-H/2+H*.175,zc,body,'tray side flange',.45,.45);
  kit.box(c.root,W*.96,H*.3,t,0,-H/2+H*.15,zR+t/2,body,'tray rear stop lip',.45,.45);
  c.root.userData.shelfTop=-H/2+t;return;
 }
 const front:Surface={o:V(0,0,zF+plate),u:V(1,0,0),v:V(0,-1,0),n:V(0,0,1),su:sx,sv:sy};
 const rear:Surface={o:V(0,0,zR-plate),u:V(-1,0,0),v:V(0,-1,0),n:V(0,0,-1),su:sx,sv:sy};
 const rearIO=/^rear/i.test(spec.view),io=rearIO?rear:front;
 if(c.detail){
  kit.box(c.root,W,.08,D,0,-H/2+.04,zc,body,'chassis floor',.45,.43);
  for(const sd of [-1,1])kit.box(c.root,.06,H-.08,D,sd*(W/2-.03),0,zc,body,'chassis side wall',.45,.43);
  kit.box(c.root,W-.2,.045,D-.4,0,-H/2+.1,zc,0x17483d,'main system board',.2,.65);
  const lid=new T.Group();lid.name='Top Cover';lid.userData={slot:'Top Cover',side:'front',anchor:[0,H/2,zc]};
  kit.box(lid,W,.06,D,0,H/2-.03,zc,body,'removable top service cover',.45,.4);kit.box(lid,W-.04,.04,.1,0,H/2-.04,zF-.02,bezel,'front bezel trim',.25,.4);
  // Top covers are solid on rack gear (air moves front ↔ rear and through side louvers); only models that declare
  // top vents (e.g. some desktop/half-width units) get them.
  if((spec as {topVents?:boolean}).topVents)for(let i=0;i<12;i++)kit.box(lid,W*.05,.01,D*.25,-W*.4+i*W*.073,H/2+.005,zc-D*.22,0x1d2226,'top vent');
  tagExplode(lid,0,3,0);c.root.add(lid);
  kit.box(c.root,W,H,.07,0,0,zF-.035,body,'front panel chassis wall',.3,.55);kit.box(c.root,W,H,.07,0,0,zR+.035,body,'rear panel chassis wall',.42,.48);
  for(const sd of [-1,1])for(let i=0;i<6;i++)kit.box(c.root,.03,H*.45,D*.06,sd*(W/2+.005),0,zc-D*.35+i*D*.14,0x1d282b,'side louver');
  const mi=MODEL_INTERNALS[d.modelKey??''];
  if(mi)mi.build(c,W,H,D,zc,zF,zR);
  else{const parts=internalAssemblies(d.kind).filter(p=>p.id!=='Top Cover'&&p.id!=='Sliding Lid');
  parts.forEach((p,i)=>rackAssembly(c,p.id,i,parts.length,W,H,D,zc));}
 }else{
  kit.box(c.root,W,H,D,0,0,zc,body,'chassis',.3,.55);
  if((spec as {topVents?:boolean}).topVents)for(const x of [-.3,.3])for(let i=0;i<6;i++)kit.box(c.root,.28,.002,.014,x*W/1.08,H/2+.001,zc-D*.25+i*D*.08,0x17191c,'top vent slot',.2,.7);
 }
 // Faceplates in the body colour with bezel trim, then the rack ears on the front.
 for(const s of [front,rear]){
  kit.on({...s,o:s.o.clone().addScaledVector(s.n,-plate)},c.root,spec.w,spec.h,plate,0,0,0,body,s===front?'front panel':'rear panel',.3,.55);
  for(const y of [-1,1])kit.on(s,c.root,spec.w,1.6,.3*q,0,y*(spec.h/2-.8),0,bezel,'bezel trim',.3,.5);
 }
 for(const sd of spec.rackStandard==='orv3'?[]:[-1,1]){
  kit.on(front,c.root,9,spec.h,2*q,sd*(spec.w/2-4.5),0,0,bezel,'rack ear',.45,.4);
  for(const y of u>1?[-spec.h*.3,spec.h*.3]:[-spec.h*.22,spec.h*.22]){
   kit.on(front,c.root,3.4,3,.4*q,sd*(spec.w/2-4.5),y,2*q,0x11181a,'rack screw opening');
   if(c.detail)screwHead(c.root,{c:surfPoint(front,sd*(spec.w/2-4.5),y,2.4*q),u:front.u,v:front.v.clone().negate(),n:front.n,w:1,h:1,lift:0},1.5*q);
  }
 }
 // Role accent: a slim role-colour strip on the left rack ear's outer edge (the chassis keeps its real finish).
 if(c.board&&spec.rackStandard!=='orv3'){const col=hexColor(ROLE_STYLE[deviceRole(d,c.board)].color,0x888888);kit.on(front,c.root,2.6,spec.h-1,.6*q,-(spec.w/2-1.3),0,2.4*q,col,'role accent',.1,.5,col,.55);}
 const psuBody=c.detail?D*.42:0;let psuN=0;setLedNames(c,spec);
 for(const e of spec.extras)addExtra(c,io,e,e.kind==='psu'?++psuN:0,psuBody);
 for(const j of spec.jacks)addJack(c,io,j,j.x+j.w/2,j.y+j.h/2,belowOf(spec.jacks,j));
 panelDecal(c,io,scale);
 const fans=spec.fans??FAN_COUNT[d.kind]??0;
 // The other face is drawn from panelSpec(d,{side}) so PSU/fan bays, console/mgmt/USB, ground lug, drive bays and
 // buttons line up with the 2D rear/front drawing and with deviceComponents().
 const other=panelSpec(d,{side:rearIO?'front':'rear'}),os=rearIO?front:rear,oc={...c,spec:other};
 setLedNames(oc,other);
 let psuK=0;
 for(const e of other.extras){
  const fan=e.kind==='module'&&/^FAN\s*(\d+)/i.exec(e.text??'');
  if(fan)addFanTray(oc,os,Number(fan[1]),e.x+e.w/2,e.w,e.h);
  else addExtra(oc,os,e,e.kind==='psu'?++psuK:0,psuBody);
 }
 for(const j of other.jacks)addJack(oc,os,j,j.x+j.w/2,j.y+j.h/2,belowOf(other.jacks,j));
 panelDecal(oc,os,scale);
 if(rearIO&&c.detail){
  const fs:Surface={o:V(0,0,zF-D*.3),u:V(1,0,0),v:V(0,-1,0),n:V(0,0,1),su:sx,sv:sy},span=260/Math.max(1,fans);
  for(let i=1;i<=fans;i++)addFanTray(c,fs,i,-130+(i-.5)*span,span-5,spec.h*.7);
 }
 addComponentTargets(c,front,rear);
}

/** Map each LED extra to its legend name in decal order (sorted by x then y). */
function setLedNames(c:Ctx,s:PanelSpec){
 const m=c.ledNames??new Map<Extra,string>();c.ledNames=m;
 s.extras.filter(e=>e.kind==='led').sort((a,b)=>a.x-b.x||a.y-b.y).forEach((e,i,all)=>m.set(e,s.legend?.[i]??e.label??(all.length===1?'STATUS':`LED${i+1}`)));
}
/** Invisible, pickable boxes over every anatomy component (userData.component = component id). */
function addComponentTargets(c:Ctx,front:Surface,rear:Surface){
 for(const comp of deviceComponents(c.d)){
  const s=comp.side==='front'?front:rear,m=c.kit.on(s,c.root,Math.max(1.5,comp.w),Math.max(1.5,comp.h),.6*c.q,comp.x+comp.w/2,comp.y+comp.h/2,2.6*c.q,0xffffff,`component ${comp.id}`);
  m.visible=false;m.userData={component:comp.id,componentKind:comp.kind,side:comp.side};
 }
}
function buildTower(c:Ctx,scale:'map'|'inspect'){
 const {spec,kit}=c,S=scale==='map'?MAP_SIZE.tower/spec.h:INSPECT_S;c.q=S;const q=S;
 const W=spec.w*S,H=spec.h*S,Du=200,D=Du*S,y0=scale==='map'?H/2:0,body=hexColor(spec.body,0x2c3135),bezel=hexColor(spec.bezel,0x4a5257);
 const rear:Surface={o:V(0,y0,-D/2-.6*q),u:V(-1,0,0),v:V(0,-1,0),n:V(0,0,-1),su:S,sv:S};
 const front:Surface={o:V(0,y0,D/2),u:V(1,0,0),v:V(0,-1,0),n:V(0,0,1),su:S,sv:S};
 if(c.detail){
  kit.box(c.root,W,.06,D,0,y0-H/2+.03,0,body,'chassis floor',.35,.5);kit.box(c.root,W,.06,D,0,y0+H/2-.03,0,body,'chassis roof',.35,.5);
  kit.box(c.root,.06,H,D,-W/2+.03,y0,0,body,'left side wall',.35,.5);kit.box(c.root,W,H,.06,0,y0,-D/2+.03,body,'rear wall',.35,.5);kit.box(c.root,W,H,.06,0,y0,D/2-.03,body,'front wall',.35,.5);
  const side=new T.Group();side.name='Side Panel';side.userData={slot:'Side Panel',side:'front',anchor:[W/2,y0,0]};kit.box(side,.06,H,D,W/2-.03,y0,0,body,'tool-less side panel',.35,.5);
  for(let i=0;i<6;i++)kit.box(side,.01,H*.02,D*.3,W/2+.005,y0+H*.3-i*H*.03,-D*.2,0x15181b,'side vent');tagExplode(side,2.6,0,0);c.root.add(side);
  const mb=new T.Group();mb.name='Motherboard & CPU';mb.userData={slot:'Motherboard & CPU',side:'front',anchor:[-W/2+.4,y0+H*.15,-D*.05]};
  kit.box(mb,.05,H*.6,D*.62,-W/2+.09,y0+H*.08,-D*.1,0x17483d,'motherboard',.2,.65);kit.box(mb,W*.42,W*.42,W*.42,-W/2+.12+W*.21,y0+H*.2,-D*.08,0x87959b,'tower CPU cooler',.55,.34);
  for(let i=0;i<8;i++)kit.box(mb,W*.44,.03,W*.44,-W/2+.12+W*.21,y0+H*.2-W*.18+i*W*.05,-D*.08,0xb57745,'cooler fin',.65,.3);
  kit.box(mb,W*.35,.5,1.6,-W/2+.3,y0-H*.18,-D*.12,0x2a3036,'expansion card',.3,.5);tagExplode(mb,1.4,0,0,.45);c.root.add(mb);
  const mem=new T.Group();mem.name='Memory & Storage';mem.userData={slot:'Memory & Storage',side:'front',anchor:[-W/2+.3,y0+H*.2,D*.2]};
  for(let i=0;i<2;i++)kit.box(mem,.4,.9,.06,-W/2+.32,y0+H*.2,D*.16+i*.12,0x287454,'DDR5 DIMM',.28,.52);kit.box(mem,.04,.5,1.2,-W/2+.14,y0-H*.02,D*.18,0x275780,'M.2 NVMe',.3,.5);tagExplode(mem,1,.3,.3,.55);c.root.add(mem);
  const psu=new T.Group();psu.name='Power Supply';psu.userData={slot:'Power Supply',side:'rear',anchor:[0,y0+H*.38,-D*.3]};
  kit.box(psu,W*.8,H*.16,D*.36,0,y0+H*.38,-D*.3,0x6e7d82,'internal PSU',.55,.38);tagExplode(psu,0,1.1,-.8,.6);c.root.add(psu);
 }else kit.box(c.root,W,H,D,0,y0,0,body,'chassis',.35,.5);
 kit.on({...rear,o:rear.o.clone().addScaledVector(rear.n,-.6*q)},c.root,spec.w,spec.h,.6*q,0,0,0,body,'rear panel',.35,.5);
 kit.on(front,c.root,spec.w*.98,spec.h*.98,2.4*q,0,0,0,bezel,'front panel',.3,.55);
 const fs:Surface={...front,o:front.o.clone().addScaledVector(front.n,2.4*q)};
 for(let i=0;i<14;i++)kit.on(fs,c.root,spec.w*.6,1.4,.4*q,0,20+i*4.6,0,0x15181b,'front vent slot');
 kit.on(fs,c.root,7,7,1.2*q,0,-74,0,c.online?0xdfe7ea:0x8b9399,'power button',.6,.3,c.online?0xbfe8ff:0,c.online?.4:0);
 for(const x of [-14,14])kit.on(fs,c.root,9,4,.8*q,x,-60,0,0x0b0d0f,'front USB');
 kit.on(fs,c.root,24,4,.5*q,0,-44,0,0xc4ccd1,'brand badge',.6,.3);
 for(const x of [-W*.35,W*.35])for(const z of [-D*.38,D*.38])kit.box(c.root,W*.18,.02*H,D*.12,x,y0-H/2-.01*H,z,0x15181b,'foot');
 let psuN=0;for(const e of spec.extras)addExtra(c,rear,e,e.kind==='psu'?++psuN:0,0);
 for(const j of spec.jacks)addJack(c,rear,j,j.x+j.w/2,j.y+j.h/2,belowOf(spec.jacks,j));
 if(c.detail)panelDecal(c,rear,scale);
}

function buildAp(c:Ctx,scale:'map'|'inspect'){
 const {spec,kit}=c,S=scale==='map'?MAP_SIZE.ap/spec.w:INSPECT_S;c.q=S;const q=S;
 const W=spec.w*S,Tk=22*S,M=14*S,y0=M/2,body=hexColor(spec.body,0xf4f6f7),bezel=hexColor(spec.bezel,0xc8d0d4),disk=spec.shape==='disk',r=W/2;
 const radome=new T.Group();radome.name='Radome';radome.userData={slot:'Radome',side:'front',anchor:[0,y0+Tk/2,0]};
 const base=c.detail?Tk*.6:Tk;
 if(disk){
  kit.cyl(c.root,r,base,0,y0-Tk/2+base/2,0,body,'AP housing',.1,.6);
  kit.cyl(c.root,r+.6*S,4*S,0,y0-Tk/2+2*S,0,bezel,'trim band',.2,.5);
  if(c.detail)kit.cyl(radome,r,Tk-base,0,y0+Tk/2-(Tk-base)/2,0,body,'radome shell',.1,.6);
  kit.cyl(radome,r-8*S,1.4*S,0,y0+Tk/2+.7*S,0,0xffffff,'radome cap',.05,.45);
 }else{
  kit.box(c.root,W,base,W,0,y0-Tk/2+base/2,0,body,'AP housing',.1,.6);
  kit.box(c.root,W+1.2*S,4*S,W+1.2*S,0,y0-Tk/2+2*S,0,bezel,'trim band',.2,.5);
  if(c.detail)kit.box(radome,W,Tk-base,W,0,y0+Tk/2-(Tk-base)/2,0,body,'radome shell',.1,.6);
  kit.box(radome,W-16*S,1.4*S,W-16*S,0,y0+Tk/2+.7*S,0,0xffffff,'radome cap',.05,.45);
 }
 const led=c.online?0x3fa0e8:FINISH.ledOff;
 kit.cyl(radome,7*S,1*S,0,y0+Tk/2+1.8*S,0,led,'status LED',.1,.3,c.online?led:0,c.online?.7:0);
 kit.box(radome,26*S,.6*S,6*S,0,y0+Tk/2+1.6*S,30*S,bezel,'brand badge',.3,.45);
 if(c.detail)tagExplode(radome,0,2.4,0);
 c.root.add(radome);
 // Ceiling/T-bar mount under the housing.
 kit.box(c.root,70*S,M*.7,70*S,0,y0-Tk/2-M*.35,0,0xa7b0b5,'ceiling mount bracket',.5,.4);
 kit.box(c.root,110*S,M*.3,14*S,0,y0-Tk/2-M*.85,0,0x8d969c,'T-bar clip rail',.55,.35);
 if(c.detail){
  const radio=new T.Group();radio.name='Radio & Antennas';radio.userData={slot:'Radio & Antennas',side:'front',anchor:[0,y0,0]};
  kit.box(radio,W*.7,.05,W*.7,0,y0-Tk/2+base+.03,0,0x17483d,'radio board',.2,.65);
  for(const [x,z] of [[-1,-1],[1,-1],[-1,1],[1,1]])kit.box(radio,W*.12,Tk*.3,.04,x*W*.28,y0-Tk/2+base+Tk*.17,z*W*.28,0xb57745,'antenna element',.6,.3);
  kit.box(radio,W*.22,Tk*.2,W*.22,0,y0-Tk/2+base+.12,0,0x9caeb2,'radio shield can',.6,.3);
  tagExplode(radio,0,1.3,0,.4);c.root.add(radio);
  const poe=new T.Group();poe.name='Ethernet & PoE';poe.userData={slot:'Ethernet & PoE',side:'front',anchor:[0,y0,r*.75]};
  kit.box(poe,W*.3,.05,W*.14,0,y0-Tk/2+base+.03,r*.75,0x1f5a46,'PoE/PHY board',.2,.6);tagExplode(poe,0,.7,.4,.55);c.root.add(poe);
 }
 // The Ethernet port sits on the housing edge, facing +z.
 for(const j of spec.jacks){
  const cx=j.x+j.w/2;let z=disk?Math.sqrt(Math.max(0,r*r-(cx*S)**2)):r;
  if(disk){kit.box(c.root,(j.w+12)*S,base-2*S,8*S,cx*S,y0-Tk/2+base/2,z,body,'port boss',.1,.6);z+=4*S;}
  const edge:Surface={o:V(0,y0-Tk/2+base/2,z),u:V(1,0,0),v:V(0,-1,0),n:V(0,0,1),su:S,sv:S};
  addJack(c,edge,j,cx,0);
 }
}

function buildPhone(c:Ctx,scale:'map'|'inspect'){
 const {spec,kit}=c,S=scale==='map'?MAP_SIZE.phone/spec.w:INSPECT_S;c.q=S;const q=S;
 const Wu=spec.w,Du=spec.h,base=6,blockH=44,blockD=34,faceT=8,yb=-(base+blockH)/2*S;
 const body=hexColor(spec.body,0x2b2f33),bezel=hexColor(spec.bezel,0x4b5156);
 kit.box(c.root,Wu*S,base*S,Du*S,0,yb+base*S/2,0,body,'base',.25,.6);
 kit.box(c.root,Wu*.94*S,blockH*S,blockD*S,0,yb+(base+blockH/2)*S,(-Du/2+blockD/2)*S,body,'rear housing',.25,.6);
 for(const x of [-.4,.4])for(const z of [-.4,.4])kit.box(c.root,10*S,1*S,10*S,x*Wu*S,yb-.5*S,z*Du*S,0x15181b,'rubber foot');
 const P1=V(0,yb+(base+blockH-faceT/2)*S,(-Du/2+blockD*.35)*S),P0=V(0,yb+(base+faceT/2+2)*S,(Du/2-3)*S);
 const L=P0.distanceTo(P1),face=new T.Group();face.name='phone face';face.position.copy(P0.clone().lerp(P1,.5));face.rotation.x=Math.atan2(P1.y-P0.y,P0.z-P1.z);c.root.add(face);
 kit.box(face,Wu*S,faceT*S,L,0,0,0,body,'face plate',.25,.55);
 kit.box(face,Wu*S+.4*S,faceT*.4*S,L+.4*S,0,-faceT*.3*S,0,bezel,'face trim',.3,.5);
 const sf:Surface={o:V(0,faceT*S/2,0),u:V(1,0,0),v:V(0,0,1),n:V(0,1,0),su:S,sv:L/Du};
 const hs=new T.Group();hs.name='Handset';hs.userData={slot:'Handset',side:'front',anchor:[-63*S,P1.y,0]};face.add(hs);
 kit.on(sf,hs,26,Du*.86,9*S,-63,0,0,0x1f2326,'handset',.25,.55);
 for(const y of [-1,1])kit.on(sf,hs,32,22,6*S,-63,y*Du*.36,6*S,0x1f2326,y<0?'handset earpiece':'handset mouthpiece',.25,.55);
 if(c.detail)tagExplode(hs,0,1.6,0);
 const ui=new T.Group();ui.name='Display & Keypad';ui.userData={slot:'Display & Keypad',side:'front',anchor:[10*S,P1.y,0]};face.add(ui);
 kit.on(sf,ui,92,46,.8*S,9,-32,0,0x111315,'display bezel',.1,.6);
 kit.on(sf,ui,84,38,.6*S,9,-32,.8*S,c.online?0x2c6f9e:0x15181a,'display',.1,.3,c.online?0x1d4f78:0,c.online?.55:0);
 for(const x of [-42,60])for(let i=0;i<4;i++)kit.on(sf,ui,6,6,1.2*S,x,-48+i*10,0,0x3a4046,'line key',.2,.5,c.online&&i===0?FINISH.ledUp:0,c.online&&i===0?.35:0);
 kit.on(sf,ui,18,14,1.6*S,9,2,0,0x3a4046,'navigation cluster',.3,.45);
 for(let r=0;r<4;r++)for(let k=0;k<3;k++)kit.on(sf,ui,9,7,1.4*S,-3+k*12,16+r*10,0,0x3a4046,'dial key',.2,.5);
 for(const [x,col] of [[44,0x3a4046],[56,0x3a4046],[68,0xc8462e]] as const)kit.on(sf,ui,9,7,1.4*S,x,44,0,col,'feature key',.2,.5);
 if(c.detail){
  tagExplode(ui,0,.9,0,.45);
  const mb=new T.Group();mb.name='Main Board';mb.userData={slot:'Main Board',side:'rear',anchor:[0,yb+(base+blockH/2)*S,(-Du/2+blockD/2)*S]};
  kit.box(mb,Wu*.8*S,.05,blockD*.8*S,0,yb+(base+blockH/2)*S,(-Du/2+blockD/2)*S,0x17483d,'main board',.2,.65);tagExplode(mb,0,1.2,-1,.6);c.root.add(mb);
 }
 // Network and PC jacks: on the rear housing, same side of the phone as the 2D panel shows them.
 const mean=spec.jacks.reduce((a,j)=>a+j.y+j.h/2,0)/Math.max(1,spec.jacks.length);
 const back:Surface={o:V(0,yb+(base+blockH/2)*S,-Du/2*S),u:V(1,0,0),v:V(0,-1,0),n:V(0,0,-1),su:S,sv:S};
 for(const j of spec.jacks)addJack(c,back,j,j.x+j.w/2,j.y+j.h/2-mean,belowOf(spec.jacks,j));
}

/** Map (`'map'`) or 360° inspector (`'inspect'`) mesh built from the model's panelSpec. */
export function panelMesh(d:Device,b:Board,scale:'map'|'inspect'):T.Group{
 const pd=panelDevice(d),spec=panelSpec(pd),live=liveFromBoard(b,d),root=new T.Group();if(scale==='inspect')root.userData.inspect=true;
 root.name=`${spec.brand} ${spec.model}`;root.userData.panelModel=pd.modelKey;
 const c:Ctx={d:{...d,...pd} as Device,spec,live,online:live.online,kit:new Kit(),root,detail:scale==='inspect',q:1,board:b};
 if(spec.shape==='rack')buildRack(c,scale);
 else if(spec.shape==='tower')buildTower(c,scale);
 else if(spec.shape==='ap'||spec.shape==='disk')buildAp(c,scale);
 else if(spec.shape==='phone')buildPhone(c,scale);
 else buildTower(c,scale);
 pbrFinish(root);addLedHalos(root); // v45: PBR finishes by part name + soft additive LED halos
 applyPortLive(root,b,d);
 return root;
}

/** Engraved face decal for a panel model: port numbers, LED legends, badge text, vent perforation, brand/model. */
function panelDecal(c:Ctx,s:Surface,scale:'map'|'inspect'){
 const {spec,d}=c,face=s.n.z<0?'rear':'front';
 const f:PortFrame={c:surfPoint(s,0,0,0),u:s.u.clone(),v:s.v.clone().negate(),n:s.n.clone(),w:spec.w*s.su,h:spec.h*s.sv,lift:.35*c.q};
 decal(c.root,`${d.kind}/${d.modelKey??'legacy'}|${modSig(d)}|${face}|${scale}`,f,scale==='map'?1024:2048,(g,W)=>{
  const k=W/spec.w,X=(x:number)=>(x+spec.w/2)*k,Y=(y:number)=>(y+spec.h/2)*k,font=(px:number,wt=600)=>`${wt} ${Math.max(6,px*k).toFixed(1)}px Arial, Helvetica, sans-serif`;
  g.fillStyle=spec.ink||'#e9eef0';g.strokeStyle=spec.ink||'#e9eef0';
  // Vent perforation over vent fields.
  g.save();g.fillStyle='rgba(0,0,0,.55)';
  for(const e of spec.extras.filter(e=>e.kind==='vent'))for(let yy=e.y+1;yy<e.y+e.h-.5;yy+=1.6)for(let xx=e.x+1+((yy-e.y)%3.2>1.5?.8:0);xx<e.x+e.w-.5;xx+=1.6){g.beginPath();g.arc(X(xx),Y(yy),.42*k,0,Math.PI*2);g.fill();}
  g.restore();
  // Port numbers above top-row jacks and below bottom-row jacks.
  for(const j of spec.jacks){
   if(j.type==='blank')continue;const below=belowOf(spec.jacks,j),cage=j.type==='sfp'||j.type==='qsfp';
   g.font=font(Math.min(3.2,Math.max(2.2,j.w*.36)));g.textAlign='center';g.textBaseline=below?'top':'bottom';
   g.fillText(jackLegend(j),X(j.x+j.w*(cage?.66:.5)),below?Y(j.y+j.h+.45):Y(j.y-.45));
  }
  // Status LED legends to the right of each LED.
  const leds=spec.extras.filter(e=>e.kind==='led').sort((a,b)=>a.x-b.x||a.y-b.y),legend=spec.legend??ledLegend(spec.brand,spec.model,d.kind);
  leds.forEach((e,i)=>{g.font=font(2.3,700);g.textAlign='left';g.textBaseline='middle';g.fillText(legend[i]??'',X(e.x+e.w+.9),Y(e.y+e.h/2));});
  // Badge text extras.
  for(const e of spec.extras.filter(e=>e.kind==='text'&&e.text)){let px=Math.min(e.h*.62,4.6);g.font=font(px,800);while(px>1.6&&g.measureText(e.text!).width>e.w*.84*k){px-=.2;g.font=font(px,800);}g.textAlign='center';g.textBaseline='middle';g.fillText(e.text!,X(e.x+e.w/2),Y(e.y+e.h/2));}
  // Brand/model badge in the first free corner of the faceplate.
  const label=`${spec.brand} ${spec.model}`.trim(),bh=3.4;g.font=font(2.5,700);const bw=g.measureText(label).width/k+2;
  const busy=[...spec.jacks,...spec.extras].map(r=>({x:r.x-1.6,y:r.y-4.2,w:r.w+3.2,h:r.h+8.4}));
  const ear=spec.shape==='rack'?10:2,spots=[[-spec.w/2+ear,spec.h/2-bh-1.8],[-spec.w/2+ear,-spec.h/2+1.8],[spec.w/2-ear-bw,spec.h/2-bh-1.8],[spec.w/2-ear-bw,-spec.h/2+1.8]];
  const free=spots.find(([x,y])=>!busy.some(r=>x<r.x+r.w&&x+bw>r.x&&y<r.y+r.h&&y+bh>r.y));
  if(free){g.textAlign='left';g.textBaseline='middle';g.fillText(label,X(free[0]+1),Y(free[1]+bh/2));g.lineWidth=Math.max(1,.18*k);g.strokeRect(X(free[0]),Y(free[1]),bw*k,bh*k);}
 });
}

export type PanelAnchor={x:number;y:number;z:number;side:'front'|'rear'};
/** Inspector-space anchor of every physical jack (by label and by simulated slot), for labels and camera focus. */
export function panelInspectAnchors(d:Device,b:Board):Map<string,PanelAnchor>{
 const out=new Map<string,PanelAnchor>();if(!meshUsesPanel(d))return out;
 const mesh=panelMesh(d,b,'inspect');
 try{
  for(const o of mesh.children){
   const {physical,anchor,label,slot,side}=o.userData;if(!physical||!anchor)continue;
   const a={x:anchor[0],y:anchor[1],z:anchor[2],side} as PanelAnchor;
   if(!out.has(label))out.set(label,a);if(o.userData.mapped)out.set(slot,a);
  }
 }finally{disposeGroup(mesh);}
 return out;
}

/* Full port maps on legacy mesh families (reference chassis, compact appliances): those meshes bind only the
   original six slots, so every other faceplate slot gets a socket at its panel position on the mesh face.
   Bores and rigs reuse the module-level unit box and shared materials, so a 56-port switch adds no new GPU resources. */
export function addExtraSockets(root:T.Group,d:Device,detail:boolean){
 const have=new Set<string>();root.traverse(o=>{const u=o.userData??{};if(typeof u.socket==='string')have.add(u.socket);if(u.mapped&&typeof u.slot==='string')have.add(u.slot);});
 const base=new Set(basePorts(d)),extra=ports(d).filter(p=>!base.has(p)&&!have.has(p));if(!extra.length)return;
 const spec=panelSpec(panelDevice(d)),rear=/^rear/i.test(spec.view);
 root.updateMatrixWorld(true);const bb=new T.Box3().setFromObject(root);if(bb.isEmpty())return;
 const su=(bb.max.x-bb.min.x)/spec.w,sv=(bb.max.y-bb.min.y)/spec.h,cx=(bb.max.x+bb.min.x)/2,cy=(bb.max.y+bb.min.y)/2;
 const mat=sharedMat(FINISH.jack,0,0,.1,.85);
 for(const slot of extra){
  // rear jacks (e.g. the Mgmt0 OOB port on the service strip) sit on the opposite face, mirrored in x
  const jf=spec.jacks.find(x=>x.slot===slot),j=jf??spec.rearJacks?.find(x=>x.slot===slot);if(!j)continue;
  const onRear=jf?rear:!rear,n=onRear?-1:1,z=onRear?bb.min.z:bb.max.z;
  const px=cx+(j.x+j.w/2)*su*n,py=cy-(j.y+j.h/2)*sv,w=j.w*su*.8,h=j.h*sv*.7,t=Math.max(1e-4,Math.min(w,h)*.3),side=onRear?'rear':'front';
  const grp=new T.Group();grp.name=`port-${slot}`;grp.userData={slot,label:j.label,side,anchor:[px,py,z+n*t],physical:true,mapped:true};
  const bore=new T.Mesh(UNIT_BOX,mat);bore.scale.set(w,h,t);bore.position.set(px,py,z+n*t*.5);bore.name=`${slot} socket`;bore.userData={socket:slot,side};grp.add(bore);
  portRig(grp,{c:new T.Vector3(px,py,z+n*t),u:new T.Vector3(n,0,0),v:new T.Vector3(0,1,0),n:new T.Vector3(0,0,n),w,h,lift:t*.3},{slot,kind:j.type==='rj45'?'rj45':j.type==='lc'||j.type==='mpo'?'lc':'cage',active:j.type==='lc'&&d.kind!=='patch',detail,copperInCage:j.type!=='rj45'&&slot.startsWith('Cu')});
  root.add(grp);
 }
}

/* ───────── swap poses (UX agent animates poses.ts stages on these meshes) ───────── */
export type SwapPart='optic'|'psu'|'fan'|'module';
/** A pose to show on one field-replaceable part of one device (poses.ts PartPose). */
export type SwapPose={deviceId:string;part:SwapPart;slot:string|number;pose:{out:number;latch:{part:string;deg:number;open:boolean};led?:'off'|'green'|'amber'|'red'|'blue'}};
const LED_HEX3:Record<string,number>={off:0x000000,green:0x22c55e,amber:0xf59e0b,red:0xef4444,blue:0x3b82f6};
/** Meshes/groups that make up a swappable part, with their insertion axis (world, unit vector pointing out of the bay). */
export function swapTargets(root:T.Object3D,part:SwapPart,slot:string|number):{objects:T.Object3D[];axis:T.Vector3}{
 const out:T.Object3D[]=[];let axis=new T.Vector3(0,0,1);const s=String(slot);
 root.traverse(o=>{const u=o.userData??{};
  if(part==='psu'&&u.slot===`PSU ${s}`){out.push(o);if(u.pull?.dir)axis=new T.Vector3(...(u.pull.dir as [number,number,number])).normalize();else if(u.side==='rear')axis=new T.Vector3(0,0,-1);}
  else if(part==='fan'&&u.slot===`Fan ${s}`){out.push(o);if(u.pull?.dir)axis=new T.Vector3(...(u.pull.dir as [number,number,number])).normalize();else if(u.side==='rear')axis=new T.Vector3(0,0,-1);}
  else if(part==='optic'&&u.plugRig?.slot===s){out.push(o);const n=u.plugRig.frame?.n as T.Vector3|undefined;if(n)axis=n.clone().normalize();}
  else if(part==='module'&&(u.swapModule?.slot===s||u.moduleBay===s)){out.push(o);if(u.swapModule?.dir)axis=new T.Vector3(...(u.swapModule.dir as [number,number,number])).normalize();}
 });
 return {objects:out.filter(o=>!out.some(p=>p!==o&&isAncestor(p,o))),axis};
}
const isAncestor=(a:T.Object3D,o:T.Object3D)=>{for(let c=o.parent;c;c=c.parent)if(c===a)return true;return false;};
/** World units per metre for a built appliance (19-in face ≈ 0.44 m wide). */
export function worldPerMetre(root:T.Object3D):number{let k=root.userData?.worldPerM as number|undefined;if(!k)root.traverse(o=>{if(!k&&o.userData?.worldPerM)k=o.userData.worldPerM as number;});if(k){const s=new T.Vector3();root.getWorldScale(s);return k*s.x;}const b=new T.Box3().setFromObject(root);return b.isEmpty()?1:Math.max(1e-6,(b.max.x-b.min.x)/.44);}
/** Show a pose: move the part pose.out metres along its insertion axis, rotate its latch, set its LED. null resets. */
export function applySwapPose(root:T.Object3D,p:Pick<SwapPose,'part'|'slot'>&{pose:SwapPose['pose']|null}):number{
 // the posed part moves for real: draw this device unbatched while a pose is applied
 if(!root.userData.posing&&(root.userData.wantBatch||root.userData.batchRoot)){if(root.userData.batchRoot)unbatchRack(root.userData.batchRoot as T.Object3D);unbatch(root);root.userData.posing=true;}
 const {objects,axis}=swapTargets(root,p.part,p.slot),k=worldPerMetre(root),out=p.pose?p.pose.out:0;
 // The axis is a world direction; convert to each object's parent space.
 for(const o of objects){
  const u=o.userData;
  if(!u.swapBase){const base=o.position.clone();if(u.pull?.out&&u.pull?.dir)base.sub(new T.Vector3(...(u.pull.dir as [number,number,number])));u.swapBase=base;}
  const parentInv=new T.Matrix3().getNormalMatrix(o.parent?.matrixWorld??new T.Matrix4()).invert(),local=axis.clone().applyMatrix3(parentInv).normalize();
  o.position.copy(u.swapBase as T.Vector3).addScaledVector(local,out*k);delete u.tween;
  o.traverse(ch=>{
   if(/latch|bail|lever|ejector|thumbscrew|pull tab/i.test(ch.name)){if(ch.userData.latchBase===undefined)ch.userData.latchBase=ch.rotation.x;ch.rotation.x=(ch.userData.latchBase as number)+T.MathUtils.degToRad(p.pose?.latch.deg??0)*(ch.name.includes('thumbscrew')?0:1);if(ch.name.includes('thumbscrew'))ch.rotation.z=T.MathUtils.degToRad(p.pose?.latch.deg??0);}
   if(p.pose?.led&&ch instanceof T.Mesh&&/LED/i.test(ch.name)&&ch.material instanceof T.MeshStandardMaterial){if(!ch.userData.ownMat){ch.material=ch.material.clone();ch.userData.ownMat=true;}ch.material.emissive.setHex(LED_HEX3[p.pose.led]);ch.material.emissiveIntensity=p.pose.led==='off'?0:1.2;ch.material.color.setHex(p.pose.led==='off'?0x2a2f33:LED_HEX3[p.pose.led]);}
  });
 }
 root.traverse(o=>{if(!o.matrixAutoUpdate)o.updateMatrix();});root.updateMatrixWorld(true);return objects.length;
}
/** Swappable part under a raycast hit (walks up to the tagged group). */
export function swapPartAt(o:T.Object3D|null):{part:SwapPart;slot:string}|undefined{
 for(let c=o;c;c=c.parent){const u=c.userData??{};
  if(typeof u.slot==='string'&&/^PSU \d+$/.test(u.slot))return {part:'psu',slot:u.slot.slice(4)};
  if(typeof u.slot==='string'&&/^Fan \d+$/.test(u.slot))return {part:'fan',slot:u.slot.slice(4)};
  if(u.plugRig?.slot)return {part:'optic',slot:u.plugRig.slot};
  if(u.swapModule?.slot)return {part:'module',slot:u.swapModule.slot};
  if(u.moduleBay)return {part:'module',slot:u.moduleBay};
 }
}
/** Put every posed part back where it was built (positions and latch angles). */
export function resetSwapPoses(root:T.Object3D){resetSwapPosesRaw(root);if(root.userData.posing){delete root.userData.posing;if(root.userData.wantBatch)rebatch(root);if(root.userData.batchRoot)rebatchRack(root.userData.batchRoot as T.Object3D);}}
function resetSwapPosesRaw(root:T.Object3D){root.traverse(o=>{const u=o.userData;if(u?.swapBase){o.position.copy(u.swapBase as T.Vector3);delete u.swapBase;}if(u?.latchBase!==undefined){o.rotation.x=u.latchBase as number;o.rotation.z=0;delete u.latchBase;}});root.traverse(o=>{if(!o.matrixAutoUpdate)o.updateMatrix();});root.updateMatrixWorld(true);}
