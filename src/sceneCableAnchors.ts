import * as T from 'three';
import {hlTokens} from './graphics/hlTokens.ts';
import {rebatch,lodTier} from './batch.ts';
import {addFarFaces} from './farFace.ts';
import {CABLE_STYLE,CABLE_TYPES,type CableType} from './cabling.ts';
import {servicePorts,serviceCables} from './service.ts';
import {CABLE_SPEC,minBendM} from './cableSpec.ts';
import {panelSpec,hasMgmtPort} from './panels.ts';
import {basePorts,ports,type Board,type Cable,type Device} from './board.ts';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {applianceMesh,applyPortLive,meshUsesPanel,portRig} from './chassis.ts';

export type PortSocket={mesh:T.Mesh;side:'front'|'rear'};
export type SceneAppliance={mesh:T.Group;sockets:ReadonlyMap<string,PortSocket>;/** Service ports (console, PSU inlets, PDU outlets) for console cables and power cords. */service?:ReadonlyMap<string,PortSocket>};
/** Shared physical lookup keeps service leads and picking on the actual front/rear socket. */
export function sceneSocket(appliance:SceneAppliance|undefined,port:string):PortSocket|undefined{return appliance?.sockets.get(port)??appliance?.service?.get(port);}
export type SceneAnchor={point:T.Vector3;normal:T.Vector3};

/** Use the ports on the actual map mesh, not the differently scaled 360° teardown. */
export function sceneAppliance(d:Device,b:Board):SceneAppliance{
 const mesh=applianceMesh(d,b),sockets=new Map<string,PortSocket>();
 if(meshUsesPanel(d)){
  // Panel-driven models tag each simulated bore with its slot and face; bind them in canonical slot order.
  const found=new Map<string,PortSocket>();
  mesh.traverse(o=>{const {socket,side}=o.userData??{};if(o instanceof T.Mesh&&typeof socket==='string'&&(side==='front'||side==='rear')&&!found.has(socket))found.set(socket,{mesh:o,side});});
  for(const slot of ports(d)){const s=found.get(slot);if(s)sockets.set(slot,s);}
 }else if(d.reference){
  for(const cage of mesh.children){
   const {mapped,slot,side}=cage.userData;
   if(!mapped||!ports(d).includes(slot)||(side!=='front'&&side!=='rear'))continue;
   const bore=cage.getObjectByName('cage bore');
   if(bore instanceof T.Mesh)sockets.set(slot,{mesh:bore,side});
  }
 }else if(d.kind==='workstation'){
  // The compact workstation has no native jack. Draw the pilot's simulated USB-C adapter at the rear edge.
  const adapter=new T.Group();adapter.name='Simulated USB-C Ethernet adapter';adapter.position.set(.22,.03,-.25);mesh.add(adapter);
  const housing=new T.Mesh(new T.BoxGeometry(.095,.061,.080),new T.MeshStandardMaterial({color:0x3a3f44,metalness:.3,roughness:.5}));
  const jack=new T.Mesh(new T.BoxGeometry(.062,.037,.014),new T.MeshStandardMaterial({color:0x0b0d0f,roughness:.85}));
  jack.name='Cu1 socket';jack.position.z=-.041;adapter.add(housing,jack);
  // Link/activity LEDs on the adapter jack and the plugged boot, refreshed from the board.
  portRig(adapter,{c:new T.Vector3(0,0,-.041),u:new T.Vector3(-1,0,0),v:new T.Vector3(0,1,0),n:new T.Vector3(0,0,-1),w:.07,h:.05,lift:.008},{slot:'Cu1',kind:'rj45',detail:false});
  applyPortLive(mesh,b,d);
  sockets.set('Cu1',{mesh:jack,side:'rear'});
 }else{
  // Legacy compact appliance sockets have no slot metadata. Select the bore boxes, not the LED or bezel,
  // then bind left-to-right using the same canonical slot order as applianceMesh.
  const bores=mesh.children.filter((o):o is T.Mesh<T.BoxGeometry>=>{
   if(!(o instanceof T.Mesh&&o.geometry instanceof T.BoxGeometry))return false;
   const {width,height,depth}=o.geometry.parameters;
   return width===.09&&height===.038&&depth===.024;
  }).sort((a,b)=>a.position.x-b.position.x);
  const slots=basePorts(d);
  if(bores.length===slots.length)slots.forEach((slot,i)=>sockets.set(slot,{mesh:bores[i],side:'front'}));
 }
 // Full port maps: slots beyond the legacy six carry tagged sockets (see chassis addExtraSockets).
 if(sockets.size<ports(d).length)mesh.traverse(o=>{const {socket,side}=o.userData??{};if(o instanceof T.Mesh&&typeof socket==='string'&&(side==='front'||side==='rear')&&!sockets.has(socket)&&ports(d).includes(socket))sockets.set(socket,{mesh:o,side});});
 const ordered=new Map<string,PortSocket>();for(const slot of ports(d)){const s=sockets.get(slot);if(s)ordered.set(slot,s);}
 // OOB management jack (service port Mgmt0): bind its tagged bore so a cable to it renders in 3D.
 if(hasMgmtPort(d)){let m:PortSocket|undefined;mesh.traverse(o=>{const {socket,side}=o.userData??{};if(!m&&o instanceof T.Mesh&&socket==='Mgmt0'&&(side==='front'||side==='rear'))m={mesh:o,side};});if(m)ordered.set('Mgmt0',m);}
 // Service-plane sockets: invisible anchors on the chassis face at the panel position of each console jack,
 // PSU inlet or PDU outlet (rear-face x is mirrored as seen from the front).
 const service=new Map<string,PortSocket>(),sp=servicePorts(d);
 if(sp.length){mesh.updateMatrixWorld(true);const box=new T.Box3().setFromObject(mesh);if(!box.isEmpty()){const W=panelSpec(d).w,H=panelSpec(d).h;
  for(const p of sp){const m=new T.Mesh(SVC_GEO,HIDDEN);m.name=`service socket ${p.port}`;const fx=(p.face==='rear'?-p.x:p.x)/W+.5,fy=p.y/H+.5;
   m.position.set(box.min.x+fx*(box.max.x-box.min.x),box.max.y-fy*(box.max.y-box.min.y),p.face==='front'?box.max.z:box.min.z);m.userData.serviceSocket=p.port;m.raycast=()=>{};mesh.add(m);service.set(p.port,{mesh:m,side:p.face});}}}
 mergeStatic(mesh,new Set([...ordered.values(),...service.values()].map(s=>s.mesh)));
 // draw-call batching: parts stay pickable/poseable, drawn through one merged mesh per material (batch.ts)
 addFarFaces(mesh,d);mesh.userData.wantBatch=true;rebatch(mesh);
 return {mesh,sockets:ordered,...(service.size?{service}:{})};
}

/* Draw-call reduction: static, non-interactive meshes of one appliance that share a material are merged into
   one mesh. Sockets, LEDs, plug rigs, hit targets and x-ray covers stay separate so live state and picking work. */
const HIDDEN=new T.MeshBasicMaterial({visible:false});
const SVC_GEO=new T.BoxGeometry(.012,.012,.004);
const KEEP_NAMES=new Set(['cabinet post','chassis','removable top service cover','front panel chassis wall','rear panel chassis wall','chassis side wall','chassis floor','Top Cover']);
function keepSeparate(o:T.Object3D):boolean{
 for(let cur:T.Object3D|null=o;cur;cur=cur.parent){const u=cur.userData??{};if(u.socket!==undefined||u.swappable||u.portLed||u.plugRig||u.plugBoot||u.portHit||u.blinkLed||u.statusLed||u.component||cur.name==='cage bore'||KEEP_NAMES.has(cur.name))return true;if(u.deviceId)break;}
 return false;
}
export function mergeStatic(root:T.Object3D,keep:ReadonlySet<T.Object3D>=new Set()):number{
 root.updateMatrixWorld(true);const inv=root.matrixWorld.clone().invert(),groups=new Map<string,T.Mesh[]>(),sockGroups=new Map<string,T.Mesh[]>();
 const matKey=(m:T.Material)=>{const s=m as T.MeshStandardMaterial;return `${m.type}|${s.color?.getHex()}|${s.emissive?.getHex()}|${s.emissiveIntensity}|${s.metalness}|${s.roughness}|${m.transparent}|${m.opacity}|${s.map?.uuid??''}|${m.side}|${m.depthWrite}`;};
 const insideOtherDevice=(o:T.Object3D)=>{for(let cur:T.Object3D|null=o;cur&&cur!==root;cur=cur.parent)if(cur.userData?.deviceId||cur.userData?.sharedBlob)return true;return false;};
 root.traverse(o=>{if(o instanceof T.Mesh&&!(o instanceof T.InstancedMesh)&&!Array.isArray(o.material)&&o.visible&&o.geometry.index&&!o.userData.cableId&&!keep.has(o)&&!keepSeparate(o)&&!insideOtherDevice(o)){const k=matKey(o.material)+'|'+lodTier(o);const l=groups.get(k);if(l)l.push(o);else groups.set(k,[o]);}
  // Socket bores keep their mesh (anchor, picking, highlight parent) but draw through the merged copy.
  else if(o instanceof T.Mesh&&keep.has(o)&&!Array.isArray(o.material)&&o.geometry.index&&o.material!==HIDDEN){const k=matKey(o.material)+'|'+lodTier(o);(sockGroups.get(k)??sockGroups.set(k,[]).get(k)!).push(o);}});
 for(const [k,list] of sockGroups){const l=groups.get(k);if(l)l.push(...list);else groups.set(k,[...list]);}
 let merged=0;
 for(const list of groups.values()){const mat=list[0].material as T.Material;
  if(list.length<2)continue;
  const geos=list.map(m=>{const g=m.geometry.clone();g.applyMatrix4(inv.clone().multiply(m.matrixWorld));for(const k of Object.keys(g.attributes))if(!['position','normal','uv'].includes(k))g.deleteAttribute(k);g.clearGroups();return g;});
  const out=mergeGeometries(geos,false);geos.forEach(g=>g.dispose());if(!out)continue;
  const m=new T.Mesh(out,mat);m.name='merged static';m.userData.lodTier=lodTier(list[0]);m.castShadow=list[0].castShadow;m.receiveShadow=list[0].receiveShadow;root.add(m);
  for(const x of list){if(keep.has(x)){x.userData.visualMat=x.material;x.material=HIDDEN;}else x.parent?.remove(x);}merged+=list.length;
 }
 return merged;
}
/** Center of the socket's outward face, in world space after all parent transforms. */
export function worldSocket({mesh,side}:PortSocket):SceneAnchor{
 if(!mesh.geometry.boundingBox)mesh.geometry.computeBoundingBox();
 const bounds=mesh.geometry.boundingBox!,front=side==='front';
 const point=bounds.getCenter(new T.Vector3());point.z=front?bounds.max.z:bounds.min.z;
 mesh.localToWorld(point);
 const normal=new T.Vector3(0,0,front?1:-1).applyNormalMatrix(new T.Matrix3().getNormalMatrix(mesh.matrixWorld));
 return {point,normal};
}

/** Jacket colours tuned for the light 3D environment. */
export const CABLE_COLORS={
 'os2-sc-apc':0xe3b800,'osfp-dac':0x141a20,'cat5e-ethernet':0x9ca3af,'cat8-ethernet':0xea7a14,'om3-lc-lc':0x18c3d1,'om5-lc-lc':0x84cc16,'mpo16-om4':0x7c3aed,'cat6-ethernet':0x2f6fd6,'cat6a-ethernet':0x5b4fd0,'om4-lc-lc':0x12a5b8,'os2-lc-lc':0xd9a400,'sfp28-dac':0x3d434a,
 'stack-cable':0x4b5563,'serial-v35':0x1e3a8a,'serial-ss-2626x':0x334155,'qsfp28-4x25g-dac':0x1f2937,'qsfpdd-2x100g-dac':0x111827,'qsfp28-dac':0x2b3036,'qsfp56-dac':0x3a3340,'qsfpdd-dac':0x1f2a33,'qsfp28-aoc':0x22b8cf,'mpo12-om4':0x12a5b8,'mpo12-om4-apc':0x12a5b8,'mpo12-os2':0xe8c21a,
 down:0xd23b3b,verified:0xf08c00,
} as const;
const sheath={
 'os2-sc-apc':{color:CABLE_COLORS['os2-sc-apc'],medium:'fiber',gauge:.6,roughness:.42},
 'osfp-dac':{color:CABLE_COLORS['osfp-dac'],medium:'copper',gauge:2,roughness:.6},
 'cat5e-ethernet':{color:CABLE_COLORS['cat5e-ethernet'],medium:'copper',gauge:.95,roughness:.55},
 'cat8-ethernet':{color:CABLE_COLORS['cat8-ethernet'],medium:'copper',gauge:1.3,roughness:.5},
 'om3-lc-lc':{color:CABLE_COLORS['om3-lc-lc'],medium:'fiber',gauge:.75,roughness:.42},
 'om5-lc-lc':{color:CABLE_COLORS['om5-lc-lc'],medium:'fiber',gauge:.75,roughness:.42},
 'mpo16-om4':{color:CABLE_COLORS['mpo16-om4'],medium:'fiber',gauge:1.2,roughness:.42},
 'cat6-ethernet':{color:CABLE_COLORS['cat6-ethernet'],medium:'copper',gauge:1,roughness:.55},
 'cat6a-ethernet':{color:CABLE_COLORS['cat6a-ethernet'],medium:'copper',gauge:1.12,roughness:.55},
 'om4-lc-lc':{color:CABLE_COLORS['om4-lc-lc'],medium:'fiber',gauge:.82,roughness:.42},
 'os2-lc-lc':{color:CABLE_COLORS['os2-lc-lc'],medium:'fiber',gauge:.82,roughness:.42},
 'sfp28-dac':{color:CABLE_COLORS['sfp28-dac'],medium:'copper',gauge:1.26,roughness:.6},
 'qsfp28-dac':{color:CABLE_COLORS['qsfp28-dac'],medium:'copper',gauge:1.5,roughness:.6},
 'qsfp56-dac':{color:CABLE_COLORS['qsfp56-dac'],medium:'copper',gauge:1.6,roughness:.6},
 'qsfpdd-dac':{color:CABLE_COLORS['qsfpdd-dac'],medium:'copper',gauge:1.75,roughness:.6},
 'qsfp28-aoc':{color:CABLE_COLORS['qsfp28-aoc'],medium:'fiber',gauge:.95,roughness:.45},
 'mpo12-om4':{color:CABLE_COLORS['mpo12-om4'],medium:'fiber',gauge:1.1,roughness:.42},
 'mpo12-om4-apc':{color:CABLE_COLORS['mpo12-om4-apc'],medium:'fiber',gauge:1.1,roughness:.42},
 'mpo12-os2':{color:CABLE_COLORS['mpo12-os2'],medium:'fiber',gauge:1.1,roughness:.42},
 'stack-cable':{color:CABLE_COLORS['stack-cable'],medium:'copper',gauge:1.9,roughness:.55},
 'serial-v35':{color:CABLE_COLORS['serial-v35'],medium:'copper',gauge:1.5,roughness:.6},
 'serial-ss-2626x':{color:CABLE_COLORS['serial-ss-2626x'],medium:'copper',gauge:1.3,roughness:.6},
 'qsfp28-4x25g-dac':{color:CABLE_COLORS['qsfp28-4x25g-dac'],medium:'copper',gauge:1.3,roughness:.6},
 'qsfpdd-2x100g-dac':{color:CABLE_COLORS['qsfpdd-2x100g-dac'],medium:'copper',gauge:1.6,roughness:.6},
} as const;

/** Jacket look for cable types without a hand-tuned entry: colour from the tray style, gauge by family. */
function genericSheath(t:CableType){const st=CABLE_STYLE[t],copper=CABLE_TYPES[t].material==='copper',dac=/dac|aec/.test(t);return {color:parseInt(st.color.slice(1),16),medium:copper?'copper':'fiber',gauge:dac?1.5:t.startsWith('pwr-')?1.6:copper?1:t.includes('armored')?1.4:.9,roughness:copper?.55:.42};}
export function sceneCableAppearance(c:Pick<Cable,'type'|'media'>&{jacket?:string},up:boolean,verified:boolean){
 // media is the legacy connection lane; a typed DAC uses that cage but has a copper twinax jacket.
 const t=c.type??(c.media==='fiber'?'om4-lc-lc':'cat6-ethernet'),profile=(sheath as Record<string,{color:number;medium:string;gauge:number;roughness:number}>)[t]??genericSheath(t);
 const color=new T.Color(c.jacket??profile.color);
 // Verified runs turn orange but keep a trace of the jacket so media stay distinguishable; down runs are red.
 if(verified)color.lerp(new T.Color(CABLE_COLORS.verified),.72);
 else if(!up)color.set(CABLE_COLORS.down);
 return {...profile,color};
}

export type PortRef={device:string;port:string};
/** Port hit targets carry this userData; walk up from a raycast hit to find it. */
export type PortHitData={portHit:true;deviceId:string;port:string};

function socketBounds(socket:PortSocket){
 if(!socket.mesh.geometry.boundingBox)socket.mesh.geometry.computeBoundingBox();
 return socket.mesh.geometry.boundingBox!;
}

/**
 * Add one invisible, forgiving pick box per simulated socket. Each box is a child of the socket mesh,
 * so the click target and the cable anchor share one transform. It is wider/taller than the bore and
 * protrudes outward from the face, so a ray from the front reaches it before the chassis.
 */
export function addPortHitTargets(appliance:SceneAppliance,deviceId:string,includeService=false):T.Mesh[]{
 const out:T.Mesh[]=[];
 // Forgiving targets (1.45 × bore wide, 1.8 × tall) clamped to half the gap to the nearest port on the same face, so a
 // click at 48-port pitch never lands on the neighbour.
 appliance.mesh.updateMatrixWorld(true);
 const sockets=includeService?new Map([...appliance.sockets,...appliance.service??[]]):appliance.sockets;
 const all=[...sockets].map(([p,s])=>{const b=socketBounds(s);return {p,s,c:b.getCenter(new T.Vector3()),z:b.getSize(new T.Vector3())};});
 for(const [port,socket] of sockets){
  const bounds=socketBounds(socket),size=bounds.getSize(new T.Vector3()),center=bounds.getCenter(new T.Vector3());
  let hx=size.x*.725,hy=size.y*.9;
  for(const o of all){if(o.p===port||o.s.side!==socket.side)continue;const dx=Math.abs(o.c.x-center.x),dy=Math.abs(o.c.y-center.y);
   // neighbours split the space between their centres: hit boxes tile, never overlap
   if(dy<(o.z.y+size.y)*.45&&dx>1e-6)hx=Math.min(hx,Math.max(size.x*.5,dx/2-1e-5));if(dx<(o.z.x+size.x)*.45&&dy>1e-6)hy=Math.min(hy,Math.max(size.y*.5,dy/2-1e-5));}
  const depth=Math.max(size.z*3,size.y*.9),out_=socket.side==='front'?1:-1;
  const hit=new T.Mesh(new T.BoxGeometry(hx*2,hy*2,depth),new T.MeshBasicMaterial({color:0xffffff}));
  hit.position.set(center.x,center.y,(socket.side==='front'?bounds.max.z:bounds.min.z)+out_*(depth/2-size.z*.9));
  hit.visible=false;hit.castShadow=false;hit.name=`${port} hit target`;
  hit.userData={portHit:true,deviceId,port} satisfies PortHitData;
  socket.mesh.add(hit);out.push(hit);
 }
 return out;
}

/** The first port target along a sorted raycast hit list, if a port (not a chassis) is nearest. */
export function portFromHits(hits:readonly T.Intersection[]):PortRef|null{
 const first=hits[0];if(!first)return null;
 const data=first.object.userData as Partial<PortHitData>;
 return data.portHit?{device:String(data.deviceId),port:String(data.port)}:null;
}

/** A flat outline (plus optional fill) placed just outside a socket face, in the socket's local space. */
/** v49: port highlight = a translucent fill exactly over the socket aperture plus an INSET outline of the token thickness — clipped to
    the port's own rectangle, so it never spills onto neighbouring ports. `color` (legacy constant) is overridden by the highlight token. */
/** v49: a thin VLAN-coloured ring on a socket's aperture edge, in WORLD space (added to the cable layer, so it is rebuilt with the
    cables when the colour mode changes and never accumulates on the socket mesh). */
export function portVlanRing(socket:PortSocket,color:string):T.Mesh{
 const bounds=socketBounds(socket),size=bounds.getSize(new T.Vector3()),center=bounds.getCenter(new T.Vector3()),w=size.x,h=size.y,vt=Math.min(w,h)*.12;
 const f=new T.Shape([new T.Vector2(-w/2,-h/2),new T.Vector2(w/2,-h/2),new T.Vector2(w/2,h/2),new T.Vector2(-w/2,h/2)]);
 f.holes.push(new T.Path([new T.Vector2(-w/2+vt,-h/2+vt),new T.Vector2(-w/2+vt,h/2-vt),new T.Vector2(w/2-vt,h/2-vt),new T.Vector2(w/2-vt,-h/2+vt)]));
 const m=new T.Mesh(new T.ShapeGeometry(f),new T.MeshBasicMaterial({color:new T.Color(color),side:T.DoubleSide,transparent:true,opacity:.95,depthWrite:false,toneMapped:false}));
 m.position.set(center.x,center.y,(socket.side==='front'?bounds.max.z:bounds.min.z)+(socket.side==='front'?1:-1)*size.z*.3);
 socket.mesh.updateMatrixWorld(true);m.applyMatrix4(socket.mesh.matrixWorld);m.renderOrder=19;m.raycast=()=>{};m.name='port VLAN ring';m.userData.noBatch=true;return m;
}
export function portHighlight(socket:PortSocket,color:number,selected:boolean,o:{tint?:string}={}):T.Group{
 const bounds=socketBounds(socket),size=bounds.getSize(new T.Vector3()),center=bounds.getCenter(new T.Vector3()),tk=hlTokens();
 const c=selected?tk.selected:tk.hover.clone();void color;
 const w=size.x,h=size.y,t=Math.min(w,h)*Math.min(.3,.055*tk.thicknessPx),iw=Math.max(w*.2,w-2*t),ih=Math.max(h*.2,h-2*t);
 const frame=new T.Shape([new T.Vector2(-w/2,-h/2),new T.Vector2(w/2,-h/2),new T.Vector2(w/2,h/2),new T.Vector2(-w/2,h/2)]);
 frame.holes.push(new T.Path([new T.Vector2(-iw/2,-ih/2),new T.Vector2(-iw/2,ih/2),new T.Vector2(iw/2,ih/2),new T.Vector2(iw/2,-ih/2)]));
 const g=new T.Group();g.name=selected?'selected port highlight':'hover port highlight';
 const ring=new T.Mesh(new T.ShapeGeometry(frame),new T.MeshBasicMaterial({color:c,side:T.DoubleSide,transparent:true,opacity:selected?.95:.7,depthWrite:false,toneMapped:false}));
 ring.renderOrder=20;ring.raycast=()=>{};ring.name='port highlight outline';ring.visible=tk.portStyle!=='fill';(ring.material as T.MeshBasicMaterial).opacity*=tk.strokeOpacity;g.add(ring);
 const fill=new T.Mesh(new T.PlaneGeometry(iw,ih),new T.MeshBasicMaterial({color:c,side:T.DoubleSide,transparent:true,opacity:selected?tk.fill:tk.hoverFill,depthWrite:false,toneMapped:false}));
 fill.renderOrder=21;fill.raycast=()=>{};fill.name=selected?'selected port fill':'hover port fill';fill.visible=tk.portStyle!=='outline';g.add(fill);
 if(o.tint){/* VLAN overlay: a thin coloured ring on the aperture edge */const vt=Math.min(w,h)*.09,vf=new T.Shape([new T.Vector2(-w/2,-h/2),new T.Vector2(w/2,-h/2),new T.Vector2(w/2,h/2),new T.Vector2(-w/2,h/2)]);vf.holes.push(new T.Path([new T.Vector2(-w/2+vt,-h/2+vt),new T.Vector2(-w/2+vt,h/2-vt),new T.Vector2(w/2-vt,h/2-vt),new T.Vector2(w/2-vt,-h/2+vt)]));
  const vr=new T.Mesh(new T.ShapeGeometry(vf),new T.MeshBasicMaterial({color:new T.Color(o.tint),side:T.DoubleSide,transparent:true,opacity:.95,depthWrite:false,toneMapped:false}));vr.renderOrder=19;vr.raycast=()=>{};vr.name='port VLAN ring';g.add(vr);}
 g.userData.aperture={w,h};
 const out_=socket.side==='front'?1:-1;
 g.position.set(center.x,center.y,(socket.side==='front'?bounds.max.z:bounds.min.z)+out_*size.z*.35);
 g.userData.portHighlight=true;
 socket.mesh.add(g);
 return g;
}

/** A continuous, slightly slack run whose end tangents follow the two physical jack normals. */
/** minBend (m): the straight lead out of each connector is at least the cable's minimum bend radius, so the
    first turn can't kink tighter than the spec (cableSpec.minBendM). */
export function sceneCableCurve(a:SceneAnchor,b:SceneAnchor,twinax=false,minBend=0):T.CurvePath<T.Vector3>{
 const span=a.point.distanceTo(b.point),tight=minBend>0&&span<5*minBend,lead=Math.max(T.MathUtils.clamp(span*.21,.032,.31),minBend*(tight?2.2:1.15));
 const head=a.point.clone().addScaledVector(a.normal,lead),tail=b.point.clone().addScaledVector(b.normal,lead);
 const middle=head.clone().lerp(tail,.5);
 // Limit droop near the network floor, in particular for a workstation's low adapter.
 middle.y-=Math.min(Math.max(twinax?.08:.17,tight?minBend*2:0),Math.max(span*(twinax?.029:.055),tight?minBend*1.8:0),Math.max(0,middle.y-.036));
 // A short patch forms a service loop (out, down and back) so its bends stay at or above the minimum radius.
 const tangent=tail.clone().sub(head).multiplyScalar(.19);
 const floorClearance=Math.max(0,middle.y-.036);
 tangent.y=T.MathUtils.clamp(tangent.y,-floorClearance,floorClearance);
 const cable=new T.CurvePath<T.Vector3>();
 cable.add(new T.CubicBezierCurve3(a.point,head,middle.clone().sub(tangent),middle));
 cable.add(new T.CubicBezierCurve3(middle,middle.clone().add(tangent),tail,b.point));
 return cable;
}

/** Tightest bend along a cable curve (m): smallest circumradius of consecutive sample triples, and where it occurs. */
export function curveMinRadius(curve:T.Curve<T.Vector3>,samples=64):{radius:number;at:T.Vector3}{
 let best=Infinity,at=curve.getPointAt(0);const p=Array.from({length:samples+1},(_,i)=>curve.getPointAt(i/samples));
 for(let i=1;i<samples;i++){const a=p[i-1],b=p[i],c=p[i+1],ab=a.distanceTo(b),bc=b.distanceTo(c),ca=c.distanceTo(a);
  const area=new T.Vector3().subVectors(b,a).cross(new T.Vector3().subVectors(c,a)).length()/2;if(area<1e-12)continue;
  const r=ab*bc*ca/(4*area);if(r<best){best=r;at=b;}}
 return {radius:best,at};
}
/** Cables whose drawn route bends tighter than their minimum bend radius (id → message), refreshed on each 3D build. */
export const BEND_WARNINGS=new Map<string,string>();

/* ───────── cable managers: routeVia / service loops / velcro bundles (UX agent animates along these) ───────── */
/** A cable manager in world space. horizontal: finger duct across the rack (x centre, y centre, w × h);
    vertical: side channel (x centre, y centre, h tall). */
export type CableManager={kind:'horizontal'|'vertical';rack:string;x:number;y:number;w:number;h:number;id?:string};
/** Waypoints for a dressed cable: out of the port, into the nearest horizontal manager (finger duct), along it, through the
    vertical manager when the far end sits behind another horizontal manager, back out and into the far port. Cables get
    small lane offsets so a bundle stays readable. Without a horizontal manager the route is simply out → in. */
export function routeVia(a:SceneAnchor,b:SceneAnchor,managers:readonly CableManager[],lane=0,bend=0):T.Vector3[]{
 // Lead-out and stand-off leave room for two fillets of the cable's minimum bend radius (a Cat6A cord sticks out ~7 cm).
 const lead=Math.max(.05,2.9*bend),stand=Math.max(.025,2.9*bend);
 const off=((lane%7)-3)*.007,out=(s:SceneAnchor)=>s.point.clone().addScaledVector(s.normal,lead),p=out(a),q=out(b);
 const front=Math.sign(a.normal.z+b.normal.z)||Math.sign(a.normal.z)||1,zc=(front>0?Math.max(p.z,q.z):Math.min(p.z,q.z))+front*(stand+Math.abs(off));
 const hs=managers.filter(m=>m.kind==='horizontal'),near=(y:number)=>hs.reduce<CableManager|undefined>((best,m)=>!best||Math.abs(m.y-y)<Math.abs(best.y-y)?m:best,undefined);
 const ha=near(p.y),hb=near(q.y);if(!ha||!hb)return [a.point.clone(),p,q,b.point.clone()];
 const pts=[a.point.clone(),p,new T.Vector3(p.x,p.y,zc),new T.Vector3(p.x,ha.y+off*.4,zc)];
 if(ha!==hb){
  const vs=managers.filter(m=>m.kind==='vertical'),mid=(p.x+q.x)/2,v=vs.reduce<CableManager|undefined>((best,m)=>!best||Math.abs(m.x-mid)<Math.abs(best.x-mid)?m:best,undefined);
  const vx=v?v.x+off*.6:ha.x+(mid>=ha.x?1:-1)*(ha.w/2-.02);
  pts.push(new T.Vector3(vx,ha.y+off*.4,zc),new T.Vector3(vx,hb.y+off*.4,zc));
 }
 pts.push(new T.Vector3(q.x,hb.y+off*.4,zc),new T.Vector3(q.x,q.y,zc),q,b.point.clone());
 return pts.filter((x,i,arr)=>i===0||x.distanceTo(arr[i-1])>1e-5);
}
/** A service loop (spare length coiled at or above the minimum bend radius) inserted before waypoint `at`. */
export function serviceLoop(pts:readonly T.Vector3[],radius:number,at=pts.length-3):T.Vector3[]{
 if(pts.length<3||at<1||at>=pts.length)return [...pts];
 const c=pts[at].clone(),dir=pts[at].clone().sub(pts[at-1]).normalize(),up=Math.abs(dir.y)>.9?new T.Vector3(1,0,0):new T.Vector3(0,1,0);
 const side=new T.Vector3().crossVectors(dir,up).normalize(),centre=c.clone().addScaledVector(up,-radius),loop:T.Vector3[]=[];
 for(let k=0;k<=24;k++){const t=Math.PI/2-k*(2*Math.PI/24);loop.push(centre.clone().addScaledVector(up,Math.sin(t)*radius).addScaledVector(dir,Math.cos(t)*radius).addScaledVector(side,k/24*radius*.25));}
 return [...pts.slice(0,at),...loop,...pts.slice(at+1)];
}
/** Waypoints → a smooth path whose corners are filleted at `bend` (≥ the cable's minimum bend radius). */
export function roundedPath(input:readonly T.Vector3[],bend:number):T.CurvePath<T.Vector3>{
 const path=new T.CurvePath<T.Vector3>();if(input.length<2)return path;
 // A jog shorter than two fillets cannot hold the bend radius: merge its corners into one (keep the port lead-outs).
 const pts=input.map(p=>p.clone());
 for(let guard=0;guard<64;guard++){let hit=-1;for(let i=2;i<pts.length-3;i++){const d=pts[i].distanceTo(pts[i+1]);if(d<2.84*bend*.9&&d>1e-6){const a=pts[i].clone().sub(pts[i-1]).normalize(),b=pts[i+2].clone().sub(pts[i+1]).normalize();if(a.dot(b)>.5)continue;hit=i;break;}}
  if(hit<0)break;pts.splice(hit,2,pts[hit].clone().lerp(pts[hit+1],.5));}
 let prev=pts[0].clone();
 for(let i=1;i<pts.length-1;i++){
  // Quadratic fillet: tangent length 1.42 × bend gives a minimum curvature radius ≈ bend on a 90° corner.
  const a=pts[i-1],b=pts[i],c=pts[i+1],r=Math.min(bend*1.42,a.distanceTo(b)/2,b.distanceTo(c)/2);
  const p1=b.clone().addScaledVector(a.clone().sub(b).normalize(),r),p2=b.clone().addScaledVector(c.clone().sub(b).normalize(),r);
  if(prev.distanceTo(p1)>1e-6)path.add(new T.LineCurve3(prev.clone(),p1));
  if(r>1e-6)path.add(new T.QuadraticBezierCurve3(p1,b.clone(),p2));prev=r>1e-6?p2:b.clone();
 }
 const last=pts[pts.length-1];if(prev.distanceTo(last)>1e-6)path.add(new T.LineCurve3(prev,last.clone()));
 return path;
}
/** Hook-and-loop (velcro) straps where two or more dressed cables share a manager: positions along the manager and a
    ring radius that fits the bundle. */
export function velcroStraps(routes:readonly T.Vector3[][],managers:readonly CableManager[],cableR:number,step=.25):{at:T.Vector3;axis:'x'|'y';r:number;manager:CableManager}[]{
 const out:{at:T.Vector3;axis:'x'|'y';r:number;manager:CableManager}[]=[];
 for(const m of managers){
  const segs:{lo:number;hi:number;z:number}[]=[];
  for(const pts of routes)for(let i=1;i<pts.length;i++){const a=pts[i-1],b=pts[i];
   if(m.kind==='horizontal'&&Math.abs(a.y-m.y)<m.h/2+.02&&Math.abs(b.y-m.y)<m.h/2+.02&&Math.abs(a.x-b.x)>.05)segs.push({lo:Math.min(a.x,b.x),hi:Math.max(a.x,b.x),z:a.z});
   if(m.kind==='vertical'&&Math.abs(a.x-m.x)<.05&&Math.abs(b.x-m.x)<.05&&Math.abs(a.y-b.y)>.05)segs.push({lo:Math.min(a.y,b.y),hi:Math.max(a.y,b.y),z:a.z});}
  if(segs.length<2)continue;
  const lo=Math.max(Math.min(...segs.map(s=>s.lo)),-1e9),hi=Math.max(...segs.map(s=>s.hi)),z=segs.reduce((s,x)=>s+x.z,0)/segs.length;
  for(let t=lo+step/2;t<hi;t+=step){const n=segs.filter(s=>s.lo<=t&&s.hi>=t).length;if(n<2)continue;
   out.push({at:m.kind==='horizontal'?new T.Vector3(t,m.y,z):new T.Vector3(m.x,t,z),axis:m.kind==='horizontal'?'x':'y',r:cableR*(1.4+Math.sqrt(n)*1.1)+.004,manager:m});}
 }
 return out;
}

/* ───────── 360° inspect view: cords leaving the chassis ───────── */
/** For the device being inspected: every cabled data port and corded service port gets its cord — out of the connector
    straight along the socket normal for the minimum-bend length, then a smooth bend down and away toward the floor (the
    far end is off-screen). Returns a group to add beside the chassis (dispose with disposeGroup). */
export function inspectCords(mesh:T.Object3D,b:Board,d:Device):T.Group{
 const g=new T.Group();g.name='inspect cords';mesh.updateMatrixWorld(true);
 const box=new T.Box3().setFromObject(mesh),size=box.getSize(new T.Vector3()),R=Math.max(size.x,size.y,size.z),floorY=box.min.y+R*.004; /* v45 QA: cords drop onto the 360° turntable the chassis stands on (never dangle off the stage) */
 const socket=(port:string):SceneAnchor|undefined=>{let o:T.Mesh|undefined;mesh.traverse(x=>{if(!o&&x instanceof T.Mesh&&x.userData?.socket===port)o=x;});if(!o)return;return worldSocket({mesh:o,side:(o.userData.side as 'front'|'rear')??'front'});};
 const tube=(a:SceneAnchor,color:number,r:number,lead:number,name:string)=>{
  const p0=a.point.clone(),p1=p0.clone().addScaledVector(a.normal,lead),p2=p1.clone().addScaledVector(a.normal,lead*1.6);p2.y=Math.max(floorY+R*.03,Math.min(p2.y,p0.y)-R*.12);
  const p3=new T.Vector3(p2.x,floorY,p2.z+a.normal.z*R*.25);
  const curve=new T.CurvePath<T.Vector3>();curve.add(new T.LineCurve3(p0,p1));curve.add(new T.CubicBezierCurve3(p1,p1.clone().addScaledVector(a.normal,lead),p2.clone().setY(p1.y),p2));curve.add(new T.QuadraticBezierCurve3(p2,new T.Vector3(p2.x,floorY,p2.z),p3));
  const m=new T.Mesh(new T.TubeGeometry(curve,40,r,8,false),new T.MeshStandardMaterial({color,roughness:.6,metalness:.04}));m.name=name;m.raycast=()=>{};g.add(m);};
 const sc=Math.max(size.x/482.6,1e-6); // world units per mm (chassis is 19 inches wide)
 for(const c of b.cables){const end=c.a.device===d.id?c.a:c.b.device===d.id?c.b:undefined;if(!end)continue;const a=socket(end.port);if(!a)continue;
  const look=sceneCableAppearance(c,true,false),od=c.type?Math.max(2,(CABLE_SPEC[c.type]?.odMm??5)):5;
  tube(a,look.color.getHex(),od/2*sc,Math.max(c.type?minBendM(c.type)*1000:30,30)*sc,`cord ${c.id}`);}
 const sp=servicePorts(d);if(sp.length){const W=panelSpec(d).w,H=panelSpec(d).h;
  for(const c of serviceCables(b)){const end=c.a.device===d.id?c.a:c.b.device===d.id?c.b:undefined;if(!end)continue;const p=sp.find(x=>x.port===end.port);if(!p)continue;
   const fx=(p.face==='rear'?-p.x:p.x)/W+.5,fy=p.y/H+.5,pt=new T.Vector3(box.min.x+fx*size.x,box.max.y-fy*size.y,p.face==='front'?box.max.z:box.min.z),n=new T.Vector3(0,0,p.face==='front'?1:-1);
   const head=new T.Mesh(new T.BoxGeometry(14*sc,11*sc,26*sc),new T.MeshStandardMaterial({color:c.media==='power'?0x16181b:0x3b82f6,roughness:.55}));head.position.copy(pt).addScaledVector(n,13*sc);head.name=`cord head ${c.id}`;g.add(head);
   tube({point:pt.clone().addScaledVector(n,26*sc),normal:n},parseInt((CABLE_STYLE[c.type!]?.color??'#1f2937').slice(1),16),(c.media==='power'?4:2.5)*sc,40*sc,`${c.media} cord ${c.id}`);}}
 return g;
}
