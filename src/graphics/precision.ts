/* Precision model studio: slate enamel against pale drafting paper, machined edges and soft contact.
   Keep the colour accents for actual links and LEDs. All small surfaces are generated once, not every frame. */
import * as T from 'three';
import {RoundedBoxGeometry} from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

type Print='board'|'lid'|'grid'|'mat'|'contact'|'platter'|'grate'|'blank';
const prints=new Map<Print,T.CanvasTexture>();
/** The backmost point of the equipment sphere must never fade with the floor, even at Fit or on a long staging bench. */
export function keepGearClear(fog:T.Fog,eye:T.Vector3,content:T.Sphere,span:number){
 fog.near=Math.max(span*2.8,eye.distanceTo(content.center)+content.radius+1);
 fog.far=fog.near+span*3.8;
}
/** Colour textures, not normal maps. No per-device pixels or assets. */
export function surfacePrint(kind:Print){
 if(typeof document==='undefined')return null;
 const cached=prints.get(kind);if(cached)return cached;
 const c=document.createElement('canvas'),s=kind==='contact'?128:kind==='grate'?256:kind==='grid'||kind==='mat'||kind==='blank'?512:1024;
 c.width=c.height=s;const g=c.getContext('2d');if(!g)return null;
 let seed=113;const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
 if(kind==='contact'){
  // Feather the corners as well as the edges of the rectangular footprint. A wider second lobe
  // falls away toward the back left, opposite the studio key. Alpha never reaches the tile edge.
  const img=g.createImageData(s,s);for(let j=0;j<s;j++)for(let i=0;i<s;i++){
   const x=(i+.5)*2/s-1,y=(j+.5)*2/s-1;
   const d=(a:number,b:number)=>Math.hypot(Math.max(0,Math.abs(a)-.52),Math.max(0,Math.abs(b)-.52));
   const pen=(a:number,w:number)=>Math.exp(-Math.pow(Math.max(0,a-.09)/w,2));
   const k=4*(j*s+i);img.data.set([8,18,26,Math.round(255*(.43*pen(d(x,y),.115)+.26*pen(d(x+.065,y+.065),.18)))],k);
  }g.putImageData(img,0,0);
 }else if(kind==='grid'||kind==='mat'){
  // Exactly two scene units per major division. Mip filtering removes distant sub-pixel grid shimmer.
  const dark=kind==='mat';g.fillStyle=dark?'#263b43':'#c1cfd6';g.fillRect(0,0,s,s);
  for(let i=0;i<=s;i+=128){g.fillStyle=dark?'#324950':'#b7c6ce';g.fillRect(i-1,0,2,s);g.fillRect(0,i-1,s,2);}
  g.fillStyle=dark?'#446067':'#98aeb9';for(const v of [0,s]){g.fillRect(v-2,0,4,s);g.fillRect(0,v-2,s,4);}
  g.fillStyle=dark?'#5e7679':'#7b939e';for(let x=0;x<=s;x+=128)for(let y=0;y<=s;y+=128){g.fillRect(x-5,y-1,10,2);g.fillRect(x-1,y-5,2,10);}
 }else if(kind==='grate'){
  g.fillStyle='#aecada';g.fillRect(0,0,s,s);g.fillStyle='#7796a8';g.fillRect(26,26,s-52,s-52);g.fillStyle='#cfe2ea';g.fillRect(32,32,s-64,s-64);
  for(let y=44;y<s-32;y+=14)for(let x=44;x<s-32;x+=14){g.fillStyle='#f0f8fc';g.fillRect(x-4,y-3,8,9);g.fillStyle='#465864';g.fillRect(x-4,y-4,8,8);}
 }else if(kind==='blank'){
  const finish=g.createLinearGradient(0,0,0,s);for(const [p,col] of [[0,'#606971'],[.05,'#fafafa'],[.16,'#eef1f3'],[.82,'#bac3c9'],[1,'#596570']] as const)finish.addColorStop(p,col);
  g.fillStyle=finish;g.fillRect(0,0,s,s);g.fillStyle='#6d767d';for(const x of [16,s-22])g.fillRect(x,s*.28,6,s*.44);
 }else if(kind==='board'){
  // Solder-mask grain and etched trace motifs only. Never paint functional labels or extra connectors.
  g.fillStyle='#135045';g.fillRect(0,0,s,s);g.lineWidth=1.6;
  for(let b=0;b<55;b++){g.save();g.translate(rand()*s,rand()*s);g.rotate(Math.floor(rand()*4)*Math.PI/2);
   const x=20+rand()*120,y=12+rand()*85,z=x+y+rand()*130;
   for(let i=0;i<7;i++){const n=6*i;g.strokeStyle=b%3?'#276856':'#0d403b';g.beginPath();g.moveTo(0,n);g.lineTo(x-n*.4,n);g.lineTo(x+y-n*.4,n+y);g.lineTo(z,n+y);g.stroke();
    g.fillStyle='#93a47c';g.beginPath();g.arc(z,n+y,2,0,Math.PI*2);g.fill();}g.restore();}
 }else if(kind==='lid'){
  const tone=g.createLinearGradient(0,0,s,s*.65);tone.addColorStop(0,'#aeb7bd');tone.addColorStop(.42,'#f2f4f4');tone.addColorStop(.67,'#dfe4e6');tone.addColorStop(1,'#adb7be');g.fillStyle=tone;g.fillRect(0,0,s,s);
  for(let i=0;i<s;i++){g.fillStyle=`rgba(17,32,41,${rand()*.085})`;g.fillRect(0,i,s,1);}
  // Subtle rolled lip at the sheet edge, not fictitious vents on solid lids.
  for(const [p,col] of [[6,'#849098'],[8,'#f3f6f6']] as const){g.lineWidth=2;g.strokeStyle=col;g.strokeRect(p,p,s-p*2,s-p*2);}
 }else{
  const v=g.createRadialGradient(512,512,40,512,512,512);v.addColorStop(0,'#4b626d');v.addColorStop(.84,'#354851');v.addColorStop(1,'#1c2b33');g.fillStyle=v;g.fillRect(0,0,s,s);
  for(let i=0;i<120;i++){g.save();g.translate(512,512);g.rotate(i*Math.PI/60);g.fillStyle=i%10?'#5a7079':'#99aeb5';g.fillRect(-1,478,2,i%10?5:12);g.restore();}
  for(const r of [468,496]){g.strokeStyle='#718690';g.lineWidth=1.5;g.beginPath();g.arc(512,512,r,0,Math.PI*2);g.stroke();}
 }
 const t=new T.CanvasTexture(c);t.name=`Atlas ${kind}`;t.colorSpace=T.SRGBColorSpace;t.anisotropy=4;
 if(kind==='grid'||kind==='mat')t.wrapS=t.wrapT=T.RepeatWrapping;
 prints.set(kind,t);return t;
}

const detailed=new WeakSet<T.Mesh>();
/** Only the inspection meshes get bevels. Do not mutate the source geometry/material shared with
    sockets, live LEDs or the distant rack batches. Extents and all physical anchors remain unchanged. */
export function finishInspection(o:T.Mesh){
 if(detailed.has(o)||!(o.geometry instanceof T.BoxGeometry)||!(o.material instanceof T.MeshStandardMaterial)||o.material.transparent)return;
 const lid=/^(service lid|removable top service cover|chassis roof|top cover|unibody bottom)$/i.test(o.name);
 const board=/(^| )(main system board|system board|main board|motherboard)$/i.test(o.name);
 if(!board&&!lid&&!/^(fan faceplate|PSU faceplate|fan face|PSU body|fan canister|PSU casing|rack ear|chassis side wall|front panel|rear panel|fan release latch|PSU grip|radome shell|phone body|side slide rail|display bezel|front bezel trim)$/i.test(o.name))return;
 const {width:w,height:h,depth:d}=o.geometry.parameters;
 if(!(Math.min(w,h,d)>0))return;
 detailed.add(o);
 if(!board)o.geometry=new RoundedBoxGeometry(w,h,d,1,Math.min(.045,Math.min(w,h,d)*.32));
 if((lid||board)&&!o.material.map){const print=surfacePrint(board?'board':'lid');if(!print)return;
  const m=o.material.clone();m.map=print;if(board){m.color.setHex(0xffffff);m.metalness=.14;m.roughness=.56;}else{m.roughness=.5;m.roughnessMap=null;m.envMapIntensity=.72;}
  o.material=m;
 }
}
