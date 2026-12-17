/* v45: PBR finishing pass for every 3D view (bench, racks, 360° chassis viewer, DC hall). Procedural maps only (canvas
   generated once and shared): brushed-aluminium anisotropic-looking normal + roughness streaks, fine powder-coat orange
   peel, and a perforation map for vented doors / side panels. `pbrFinish(root)` upgrades the materials of a built model by
   part name (chassis shells, cages, contacts, heatsinks, rack steel), once per material. LED halos are one additive Points
   cloud per model whose per-LED colour follows the LED mesh (visibility / blink) — no per-frame work while idle. */
import * as T from 'three';
import {finishInspection} from './precision.ts';

const hasDOM=typeof document!=='undefined';
let BRUSH_N:T.Texture|null=null,BRUSH_R:T.Texture|null=null,POWDER_N:T.Texture|null=null,PERF:T.Texture|null=null,HALO:T.Texture|null=null;

function canvas(w:number,h:number){const c=document.createElement('canvas');c.width=w;c.height=h;return [c,c.getContext('2d')!] as const;}
/** deterministic noise (tests and screenshots stay stable) */
function rng(seed:number){let s=seed>>>0||1;return ()=>{s^=s<<13;s^=s>>>17;s^=s<<5;return ((s>>>0)%100000)/100000;};}

/** Brushed metal: long horizontal streaks — a tangent-space normal map (tiny vertical slope noise) and a roughness map. */
export function brushedMaps():{normal:T.Texture;rough:T.Texture}|null{
 if(!hasDOM)return null;if(BRUSH_N&&BRUSH_R)return {normal:BRUSH_N,rough:BRUSH_R};
 const W=256,H=256,r=rng(7),[cn,gn]=canvas(W,H),[cr,gr]=canvas(W,H);const rows=new Float32Array(H);
 for(let y=0;y<H;y++)rows[y]=(r()-.5)*2;
 // smooth along x heavily (streaks), little along y
 const nImg=gn.createImageData(W,H),rImg=gr.createImageData(W,H);
 for(let y=0;y<H;y++){const a=rows[y],b=rows[(y+1)%H],slope=(b-a)*.5;for(let x=0;x<W;x++){const jitter=(r()-.5)*.25,i=(y*W+x)*4;
  const ny=Math.max(-1,Math.min(1,slope*.6+jitter*.15));nImg.data[i]=128;nImg.data[i+1]=Math.round(128+ny*40);nImg.data[i+2]=255;nImg.data[i+3]=255;
  const rv=Math.round(150+a*38+jitter*30);rImg.data[i]=rImg.data[i+1]=rImg.data[i+2]=Math.max(60,Math.min(230,rv));rImg.data[i+3]=255;}}
 gn.putImageData(nImg,0,0);gr.putImageData(rImg,0,0);
 const mk=(c:HTMLCanvasElement)=>{const t=new T.CanvasTexture(c);t.wrapS=t.wrapT=T.RepeatWrapping;t.repeat.set(3,3);t.anisotropy=4;t.colorSpace=T.NoColorSpace;return t;};
 BRUSH_N=mk(cn);BRUSH_R=mk(cr);return {normal:BRUSH_N,rough:BRUSH_R};
}
/** Powder coat: fine "orange peel" bumps (normal map) for painted steel — racks, painted chassis lids. */
export function powderNormal():T.Texture|null{
 if(!hasDOM)return null;if(POWDER_N)return POWDER_N;const W=128,r=rng(11),[c,g]=canvas(W,W);const img=g.createImageData(W,W);
 const h=new Float32Array(W*W);for(let i=0;i<h.length;i++)h[i]=r();
 for(let k=0;k<2;k++){const t=h.slice();for(let y=0;y<W;y++)for(let x=0;x<W;x++){let s=0;for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++)s+=t[((y+dy+W)%W)*W+(x+dx+W)%W];h[y*W+x]=s/9;}}
 for(let y=0;y<W;y++)for(let x=0;x<W;x++){const i=(y*W+x)*4,dx=h[y*W+(x+1)%W]-h[y*W+(x-1+W)%W],dy=h[((y+1)%W)*W+x]-h[((y-1+W)%W)*W+x];img.data[i]=Math.round(128-dx*260);img.data[i+1]=Math.round(128-dy*260);img.data[i+2]=255;img.data[i+3]=255;}
 g.putImageData(img,0,0);const t=new T.CanvasTexture(c);t.wrapS=t.wrapT=T.RepeatWrapping;t.repeat.set(28,28);t.colorSpace=T.NoColorSpace;POWDER_N=t;return t;
}
/** Perforation (hex-staggered round holes, ~63 % open like a server-cabinet door) as an alpha map. */
export function perforationMap():T.Texture|null{
 if(!hasDOM)return null;if(PERF)return PERF;const W=64,[c,g]=canvas(W,W);g.fillStyle='#fff';g.fillRect(0,0,W,W);g.fillStyle='#000';
 for(let row=0;row<4;row++)for(let col=0;col<5;col++){const x=(col+(row%2?.5:0))*(W/4),y=(row+.5)*(W/4);g.beginPath();g.arc(x%W,y,W/9.2,0,Math.PI*2);g.fill();}
 const t=new T.CanvasTexture(c);t.wrapS=t.wrapT=T.RepeatWrapping;t.colorSpace=T.NoColorSpace;PERF=t;return t;
}
/** Soft round halo sprite (additive). */
export function haloTexture():T.Texture|null{
 if(!hasDOM)return null;if(HALO)return HALO;const W=64,[c,g]=canvas(W,W);const gr=g.createRadialGradient(32,32,0,32,32,32);
 gr.addColorStop(0,'rgba(255,255,255,1)');gr.addColorStop(.18,'rgba(255,255,255,.55)');gr.addColorStop(.5,'rgba(255,255,255,.12)');gr.addColorStop(1,'rgba(255,255,255,0)');g.fillStyle=gr;g.fillRect(0,0,W,W);
 const t=new T.CanvasTexture(c);t.colorSpace=T.SRGBColorSpace;HALO=t;return t;
}

/* ───────────── material finishing by part name ───────────── */
type Finish='aluminium'|'powder'|'stainless'|'gold'|'heatsink'|'plastic';
const RULES:[RegExp,Finish][]=[
 [/contact|pins?\b|gold/i,'gold'],
 [/heat ?sink|fins?\b|riding heatsink/i,'heatsink'],
 [/frame$|cage|shield|bail|ground (lug|screw)|thumbscrew|screw|busbar insulator/i,'stainless'],
 [/^(service lid|chassis|front panel|rear panel|chassis (floor|side wall)|removable top service cover|front panel chassis wall|rear panel chassis wall|rack ear|bezel trim|tower body|ap body|phone body|shelf .*|tray .*)$/i,'aluminium'],
 [/cabinet (post|plinth|roof|top rail|side rail)|U rail|OpenU rail|vertical cable manager|rack side panel|staging bench|bench rack post/i,'powder'],
];
export function finishOf(name:string):Finish|undefined{return RULES.find(([re])=>re.test(name))?.[1];}
const lum=(c:T.Color)=>.2126*c.r+.7152*c.g+.0722*c.b;
const DONE=new WeakSet<T.Material>();
/** v45 QA: near-black paint (racks, Cisco/Nexus charcoal) keeps its albedo but never renders as a void — a faint neutral self-light,
    stronger the darker the paint, so edges and panels stay readable under any camera angle (rear faces included). */
function liftCharcoal(m:T.MeshStandardMaterial,L:number){if(L>=.12)return;const k=(.12-L)/.12;if(lum(m.emissive)<.01){m.emissive.setHex(0x30363c);m.emissiveIntensity=.42*k+.08;}}

function finishMaterial(m:T.MeshStandardMaterial,f:Finish){
 if(DONE.has(m))return;DONE.add(m);
 const L=lum(m.color);
 switch(f){
  case 'gold':m.color.setHex(0xd8b45a);m.metalness=1;m.roughness=.28;m.envMapIntensity=1.3;break;
  case 'stainless':m.metalness=Math.max(m.metalness,.82);m.roughness=Math.min(m.roughness,.34);m.envMapIntensity=Math.max(m.envMapIntensity??1,1.15);break;
  case 'heatsink':{m.metalness=.85;m.roughness=.36;const b=brushedMaps();if(b){m.normalMap=b.normal;m.normalScale.set(.35,.35);}break;}
  case 'aluminium':{const b=brushedMaps();
   if(L>.35){/* light / silver bodies: brushed anodised aluminium */m.metalness=.78;m.roughness=.36;if(b){m.roughnessMap=b.rough;m.normalMap=b.normal;m.normalScale.set(.22,.22);}}
   else{/* dark painted chassis: satin powder coat — mostly diffuse so charcoal reads as charcoal, with soft studio highlights */const p=powderNormal();m.metalness=.18;m.roughness=.52;if(p){m.normalMap=p;m.normalScale.set(.05,.05);}m.envMapIntensity=Math.max(m.envMapIntensity??1,1.5);liftCharcoal(m,L);}
   break;}
  case 'powder':{const p=powderNormal();m.metalness=.12;m.roughness=.56;if(p){m.normalMap=p;m.normalScale.set(.06,.06);}m.envMapIntensity=Math.max(m.envMapIntensity??1,1.5);liftCharcoal(m,L);break;}
  case 'plastic':m.metalness=0;m.roughness=Math.max(m.roughness,.5);break;
 }
 m.needsUpdate=true;
}
/** Upgrade the materials of a built model (chassis / rack / bench) by part name. Shared materials are finished once. */
export function pbrFinish(root:T.Object3D){
 root.traverse(o=>{if(!(o instanceof T.Mesh)||o.userData.noPbr)return;const f=finishOf(o.name);if(!f)return;
  const mats=Array.isArray(o.material)?o.material:[o.material];for(const m of mats)if(m instanceof T.MeshStandardMaterial&&!(m as T.MeshStandardMaterial&{transparent?:boolean}).transparent)finishMaterial(m,f);});
 if(root.userData.inspect)root.traverse(o=>{if(o instanceof T.Mesh&&!o.userData.noPbr){const original=o.material;finishInspection(o);if(o.material!==original)DONE.add(o.material);}});
}

/* ───────────── LED halos ───────────── */
const LED_NAME=/(link|activity|PoE) LED$|^status LED|^(fan|PSU) LED$/;
/** One additive Points cloud of soft halos over every LED of a model; call syncHalos after LED state / blink changes. */
export function addLedHalos(root:T.Object3D,sizeWorld?:number):T.Points|undefined{
 const tex=haloTexture();if(!tex)return;const leds:T.Mesh[]=[];root.updateMatrixWorld(true);
 root.traverse(o=>{if(o instanceof T.Mesh&&LED_NAME.test(o.name))leds.push(o);});if(!leds.length)return;
 if(!sizeWorld){/* ~4.5× the LED lens, in the model's own units */const bb=new T.Box3().setFromObject(leds[0]),sz=bb.getSize(new T.Vector3()),sc=new T.Vector3();root.getWorldScale(sc);sizeWorld=Math.max(sz.x,sz.y,sz.z)/Math.max(1e-6,sc.x)*4.5;} /* model-local units; point size ignores object scale, so it is rescaled per draw below */
 const inv=new T.Matrix4().copy(root.matrixWorld).invert(),pos=new Float32Array(leds.length*3),col=new Float32Array(leds.length*3),v=new T.Vector3();
 leds.forEach((m,i)=>{m.getWorldPosition(v).applyMatrix4(inv);const n=new T.Vector3(0,0,1).applyQuaternion(m.getWorldQuaternion(new T.Quaternion()));v.addScaledVector(n,sizeWorld*.08);pos.set([v.x,v.y,v.z],i*3);m.userData.haloIdx=i;});
 const g=new T.BufferGeometry();g.setAttribute('position',new T.BufferAttribute(pos,3));g.setAttribute('color',new T.BufferAttribute(col,3));
 const mat=new T.PointsMaterial({size:sizeWorld,map:tex,vertexColors:true,transparent:true,depthWrite:false,blending:T.AdditiveBlending,sizeAttenuation:true,toneMapped:false});
 const pts=new T.Points(g,mat);pts.name='LED halos';pts.raycast=()=>{};pts.renderOrder=27;pts.userData.noBatch=true;pts.userData.haloLeds=leds;pts.frustumCulled=false;root.add(pts);for(const m of leds)m.userData.haloPts=pts;const local=sizeWorld,ws=new T.Vector3();pts.onBeforeRender=()=>{pts.getWorldScale(ws);mat.size=local*Math.max(ws.x,ws.y);};syncHalos(pts);return pts;
}
const _c=new T.Color();
/** Copy every LED's lit colour (black when off / hidden in a blink phase) into its halo; returns true when anything changed. */
export function syncHalos(pts:T.Points|undefined):boolean{
 if(!pts)return false;const leds=pts.userData.haloLeds as T.Mesh[],col=pts.geometry.getAttribute('color') as T.BufferAttribute;let ch=false;
 leds.forEach((m,i)=>{const mm=(Array.isArray(m.material)?m.material[0]:m.material) as T.MeshStandardMaterial;let vis=m.visible||Boolean(m.userData.rackBatched||m.userData.batched);for(let p=m.parent;vis&&p&&p!==pts.parent;p=p.parent)vis=p.visible;
  const lit=vis&&mm&&(mm.emissiveIntensity??0)>.05&&lum(mm.emissive??_c.setRGB(0,0,0))>.02;
  if(lit)_c.copy(mm.emissive).multiplyScalar(.55);else _c.setRGB(0,0,0);
  if(Math.abs(col.getX(i)-_c.r)+Math.abs(col.getY(i)-_c.g)+Math.abs(col.getZ(i)-_c.b)>1e-3){col.setXYZ(i,_c.r,_c.g,_c.b);ch=true;}});
 if(ch)col.needsUpdate=true;return ch;
}
/** The halo cloud of a model root (if any). */
export const halosOf=(root:T.Object3D)=>root.children.find(c=>c.name==='LED halos') as T.Points|undefined;

/* ───────────── packet-trace pulse ───────────── */
/** A clean comet for packet traces: bright core, additive halo, and a short fading tail that follows the cable curve. */
export function tracePulse(radius:number,color:number):T.Group{
 const g=new T.Group();g.name='trace pulse';
 const core=new T.Mesh(new T.SphereGeometry(radius*.55,16,12),new T.MeshBasicMaterial({color:new T.Color(color).lerp(new T.Color(0xffffff),.45),toneMapped:false}));core.raycast=()=>{};g.add(core);
 const tex=haloTexture(),tail:T.Sprite[]=[];
 for(let k=0;k<7;k++){const s=new T.Sprite(new T.SpriteMaterial({map:tex??undefined,color,transparent:true,opacity:k===0?.95:.55*(1-k/7),blending:T.AdditiveBlending,depthWrite:false,toneMapped:false}));const sc=radius*(k===0?3.4:2.4*(1-k/9));s.scale.set(sc,sc,1);s.raycast=()=>{};s.renderOrder=26;g.add(s);tail.push(s);}
 g.userData.place=(curve:T.Curve<T.Vector3>,u:number)=>{const len=Math.max(1e-6,curve.getLength()),step=Math.min(.035,(radius*1.6)/len);core.position.copy(curve.getPointAt(u));tail[0].position.copy(core.position);
  for(let k=1;k<tail.length;k++){const uu=u-k*step;tail[k].visible=uu>=0;if(uu>=0)tail[k].position.copy(curve.getPointAt(uu));}};
 return g;
}
