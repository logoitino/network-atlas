/* City art for the 3D world (v45): procedural canvas textures (offline — no external URLs), lighting presets
   (Daylight / Dusk / Night) and street furniture placement. Placement and presets are pure and unit-tested
   (tests/world-art.test.ts); textures need a DOM canvas. */
import * as T from 'three';

/* ------------------------------------------------------------------ lighting */
import {isDark} from '../ui/theme.ts';
export type LightMode='day'|'dusk'|'night';
export type LightPreset={label:string;sky:string;fog:string;hemiSky:string;hemiGround:string;hemi:number;sun:string;sunI:number;sunDir:[number,number,number];windows:number;street:number;arcs:number;pulses:number;exposure:number};
export const LIGHTING:Record<LightMode,LightPreset>={
 day:{label:'Daylight',sky:'#e8f0f2',fog:'#e8f0f2',hemiSky:'#ffffff',hemiGround:'#b9c4b0',hemi:1.35,sun:'#fff3df',sunI:2.1,sunDir:[-.45,.8,.4],windows:0,street:0,arcs:1,pulses:.9,exposure:1},
 dusk:{label:'Dusk',sky:'#f2c7a5',fog:'#e9b998',hemiSky:'#ffd7b0',hemiGround:'#6a5a6e',hemi:.85,sun:'#ff9a55',sunI:1.25,sunDir:[-.85,.22,.3],windows:.75,street:.7,arcs:1.5,pulses:1.2,exposure:.95},
 night:{label:'Night',sky:'#0f1a2b',fog:'#0f1a2b',hemiSky:'#3a4f78',hemiGround:'#121820',hemi:.6,sun:'#9fb7ff',sunI:.38,sunDir:[.3,.7,-.4],windows:1.6,street:1.25,arcs:2.6,pulses:1.6,exposure:.9},
};
export const LIGHT_MODES:LightMode[]=['day','dusk','night'];
const LKEY='atlas.world.light';
/** the learner's own choice, else day in the light look and night in the dark one */
export const chosenLight=():LightMode|undefined=>{try{const v=localStorage.getItem(LKEY);return v==='day'||v==='dusk'||v==='night'?v:undefined;}catch{return undefined;}};
export function savedLight():LightMode{return chosenLight()??(isDark()?'night':'day');}
export function saveLight(m:LightMode){try{localStorage.setItem(LKEY,m);}catch{/* private mode */}}

/* ------------------------------------------------------------------ street furniture (metres, ground x/z) */
export type Road={x1:number;y1:number;x2:number;y2:number;w:number;kind?:string};
/** Streetlights every `step` m on alternating sides of each road, on the sidewalk just past the kerb; `yaw` points the arm over the road. */
export function streetlights(roads:readonly Road[],step=34,S=.1):{x:number;z:number;yaw:number}[]{
 const out:{x:number;z:number;yaw:number}[]=[];
 for(const r of roads){const x1=r.x1*S,z1=r.y1*S,x2=r.x2*S,z2=r.y2*S,len=Math.hypot(x2-x1,z2-z1);if(len<step*.6)continue;const ux=(x2-x1)/len,uz=(z2-z1)/len,off=r.w*S/2+1.6;
  const n=Math.floor(len/step);for(let i=0;i<=n;i++){const t=(i+.5)*len/(n+1),side=i%2?1:-1,nx=-uz*side,nz=ux*side; /* (nx,nz): from the road out to the sidewalk */out.push({x:x1+ux*t+nx*off,z:z1+uz*t+nz*off,yaw:Math.atan2(-nx,-nz)});}} /* yaw: the arm points back over the road */
 return out.slice(0,600);
}
/** Crosswalks where two roads cross (axis-aligned plan roads): one stripe set on each approach. */
export function crossings(roads:readonly Road[],S=.1):{x:number;z:number;w:number;along:'x'|'z'}[]{
 const out:{x:number;z:number;w:number;along:'x'|'z'}[]=[];const H=roads.filter(r=>Math.abs(r.y1-r.y2)<1),V=roads.filter(r=>Math.abs(r.x1-r.x2)<1);
 for(const h of H)for(const v of V){const x=v.x1,y=h.y1,tx=v.w/2+2,ty=h.w/2+2; /* plan streets stop at the avenue kerb: a T-junction counts */if(x<Math.min(h.x1,h.x2)-tx||x>Math.max(h.x1,h.x2)+tx||y<Math.min(v.y1,v.y2)-ty||y>Math.max(v.y1,v.y2)+ty)continue;
  const hw=h.w*S/2,vw=v.w*S/2;out.push({x:x*S-vw-2,z:y*S,w:h.w*S,along:'z'},{x:x*S+vw+2,z:y*S,w:h.w*S,along:'z'},{x:x*S,z:y*S-hw-2,w:v.w*S,along:'x'},{x:x*S,z:y*S+hw+2,w:v.w*S,along:'x'});}
 return out.slice(0,400);
}
/** Deterministic pseudo-random in [0,1) for scattering trees/shrubs/solar panels. */
export const hash01=(a:number,b=0)=>{const s=Math.sin(a*127.1+b*311.7)*43758.5453;return s-Math.floor(s);};
/** Data pulses along a WAN arc: phase-shifted positions in [0,1) at time t (s); count grows with the number of links. */
export function pulsePhases(n:number,t:number,speed=.22,seed=0):number[]{const k=Math.min(4,Math.max(1,n));return Array.from({length:k},(_,i)=>((t*speed+i/k+hash01(seed,i)*.08)%1+1)%1);}

/* ------------------------------------------------------------------ procedural textures */
type Painter=(g:CanvasRenderingContext2D,w:number,h:number)=>void;
function canvasTex(w:number,h:number,paint:Painter,repeat=true):T.CanvasTexture{
 const c=document.createElement('canvas');c.width=w;c.height=h;const g=c.getContext('2d')!;paint(g,w,h);
 const t=new T.CanvasTexture(c);if(repeat)t.wrapS=t.wrapT=T.RepeatWrapping;t.colorSpace=T.SRGBColorSpace;t.anisotropy=4;return t;
}
const noise=(g:CanvasRenderingContext2D,w:number,h:number,a=.05,n=900)=>{for(let i=0;i<n;i++){const v=hash01(i,7)>.5?255:0;g.fillStyle=`rgba(${v},${v},${v},${a*hash01(i,3)})`;g.fillRect(hash01(i,1)*w,hash01(i,2)*h,2,2);}};
/** Facade kinds: brick + windows (homes), wood siding, glass curtain wall, concrete band windows, DC concrete panels. */
export type Facade='brick'|'siding'|'glass'|'concrete'|'dc';
/** One facade tile (one floor high) and its matching window-light mask (white where windows glow at dusk/night). */
export function facadeTextures(kind:Facade):{map:T.CanvasTexture;glow:T.CanvasTexture}{
 const W=128,H=128;
 const windows=(g:CanvasRenderingContext2D,lit:boolean,rects:[number,number,number,number][],frame:string,pane:string)=>{for(const [x,y,w,h] of rects){if(lit){const k=hash01(x,y);g.fillStyle=k>.28?`rgba(255,${200+Math.round(k*40)},${130+Math.round(k*60)},1)`:'#000';g.fillRect(x,y,w,h);continue;}
  g.fillStyle=frame;g.fillRect(x-2,y-2,w+4,h+4);const gr=g.createLinearGradient(x,y,x+w,y+h);gr.addColorStop(0,pane);gr.addColorStop(.55,'#c9dcec');gr.addColorStop(1,pane);g.fillStyle=gr;g.fillRect(x,y,w,h);g.fillStyle='rgba(255,226,170,.22)';g.fillRect(x,y+h*.55,w,h*.45); /* warm interior hint */g.fillStyle=frame;g.fillRect(x+w/2-1,y,2,h);}};
 const paint=(lit:boolean):Painter=>(g,w,h)=>{
  if(lit){g.fillStyle='#000';g.fillRect(0,0,w,h);}
  if(kind==='brick'){if(!lit){g.fillStyle='#a5553f';g.fillRect(0,0,w,h);for(let y=0;y<h;y+=8)for(let x=-((y/8)%2)*8;x<w;x+=16){const k=hash01(x,y);g.fillStyle=`rgb(${150+k*40|0},${70+k*25|0},${55+k*18|0})`;g.fillRect(x+1,y+1,14,6);}noise(g,w,h);}
   windows(g,lit,[[18,34,30,40],[80,34,30,40]],'#efe6d8','#7f98b3');}
  else if(kind==='siding'){if(!lit){g.fillStyle='#e9e2d4';g.fillRect(0,0,w,h);for(let y=0;y<h;y+=7){g.fillStyle='rgba(120,100,80,.18)';g.fillRect(0,y,w,1);g.fillStyle='rgba(255,255,255,.35)';g.fillRect(0,y+1,w,1);}noise(g,w,h,.04);}
   windows(g,lit,[[20,36,28,38],[82,36,28,38]],'#ffffff','#7f98b3');}
  else if(kind==='glass'){if(!lit){const gr=g.createLinearGradient(0,0,w,h);gr.addColorStop(0,'#86a7c8');gr.addColorStop(.5,'#c8dbee');gr.addColorStop(1,'#7f9fc2');g.fillStyle=gr;g.fillRect(0,0,w,h);g.fillStyle='#5d7795';for(let x=0;x<w;x+=32)g.fillRect(x,0,3,h);g.fillRect(0,h-10,w,10);g.fillStyle='rgba(255,230,180,.16)';for(let x=0;x<w;x+=32)g.fillRect(x+3,h*.55,29,h*.45-10);}
   else for(let x=0;x<w;x+=32){const k=hash01(x,5);g.fillStyle=k>.35?'rgba(255,214,150,1)':'rgba(60,50,40,1)';g.fillRect(x+4,6,25,h-20);}}
  else if(kind==='concrete'){if(!lit){g.fillStyle='#dfe2e3';g.fillRect(0,0,w,h);noise(g,w,h,.06,1400);g.fillStyle='#c9cdd0';g.fillRect(0,h-6,w,6);}
   windows(g,lit,[[6,40,52,34],[70,40,52,34]],'#8a96a1','#6e88a6');}
  else{if(!lit){g.fillStyle='#d9dde0';g.fillRect(0,0,w,h);for(let x=0;x<w;x+=32){g.fillStyle='#c3c9cd';g.fillRect(x,0,2,h);}noise(g,w,h,.05,1200);g.fillStyle='#b6bec4';for(let x=8;x<w;x+=32)g.fillRect(x,h*.2,16,3);}
   else{g.fillStyle='rgba(120,200,255,.5)';g.fillRect(0,h*.2,w,2);}}
 };
 return {map:canvasTex(W,H,paint(false)),glow:canvasTex(W,H,paint(true))};
}
export type Surface='asphalt'|'sidewalk'|'grass'|'wood'|'tile'|'carpet'|'raised'|'roofgravel'|'shingle'|'solar'|'rackdoor'|'crosswalk'|'lane';
/** Ground and interior surfaces (tile = 1 m unless noted). */
export function surfaceTexture(kind:Surface):T.CanvasTexture{
 return canvasTex(128,128,(g,w,h)=>{
  switch(kind){
   case 'asphalt':g.fillStyle='#55595e';g.fillRect(0,0,w,h);noise(g,w,h,.12,2600);break;
   case 'sidewalk':g.fillStyle='#cfccc4';g.fillRect(0,0,w,h);g.fillStyle='#b9b6ae';g.fillRect(0,0,w,2);g.fillRect(0,0,2,h);noise(g,w,h,.05);break;
   case 'grass':g.fillStyle='#a9c98f';g.fillRect(0,0,w,h);for(let i=0;i<900;i++){g.fillStyle=hash01(i,9)>.5?'rgba(80,130,60,.18)':'rgba(220,240,190,.18)';g.fillRect(hash01(i,1)*w,hash01(i,2)*h,2,3);}break;
   case 'wood':for(let y=0;y<h;y+=16){const k=hash01(y,4);g.fillStyle=`rgb(${176+k*30|0},${128+k*22|0},${84+k*16|0})`;g.fillRect(0,y,w,16);g.fillStyle='rgba(70,40,20,.25)';g.fillRect(0,y+15,w,1);g.fillRect((k*w)|0,y,1,16);for(let i=0;i<6;i++){g.fillStyle='rgba(90,55,30,.12)';g.fillRect(hash01(i,y)*w,y+3+i*2,30,1);}}break;
   case 'tile':g.fillStyle='#eae7e1';g.fillRect(0,0,w,h);g.fillStyle='#cfcac1';for(let i=0;i<=w;i+=32){g.fillRect(i,0,2,h);g.fillRect(0,i,w,2);}break;
   case 'carpet':g.fillStyle='#8d97a3';g.fillRect(0,0,w,h);noise(g,w,h,.16,3000);break;
   case 'raised':g.fillStyle='#d9dde2';g.fillRect(0,0,w,h);g.fillStyle='#aab2ba';for(let i=0;i<=w;i+=64){g.fillRect(i,0,3,h);g.fillRect(0,i,w,3);}g.fillStyle='#bfc6cd';for(let i=16;i<w;i+=64)for(let j=16;j<h;j+=64)for(let a=0;a<4;a++)for(let b=0;b<4;b++)g.fillRect(i+a*8,j+b*8,4,4);break;
   case 'roofgravel':g.fillStyle='#a9adb0';g.fillRect(0,0,w,h);noise(g,w,h,.2,2400);break;
   case 'shingle':for(let y=0;y<h;y+=12)for(let x=-((y/12)%2)*10;x<w;x+=20){const k=hash01(x,y);g.fillStyle=`rgb(${120+k*30|0},${58+k*14|0},${46+k*10|0})`;g.fillRect(x,y,19,11);}break;
   case 'solar':g.fillStyle='#1c2d4a';g.fillRect(0,0,w,h);g.fillStyle='#3d5a86';for(let x=0;x<w;x+=16)for(let y=0;y<h;y+=16)g.fillRect(x+1,y+1,14,14);g.fillStyle='rgba(255,255,255,.12)';g.fillRect(0,0,w,h/3);break;
   case 'rackdoor':g.fillStyle='#1d262d';g.fillRect(0,0,w,h);g.fillStyle='#2f3b44';for(let y=4;y<h;y+=6)for(let x=4;x<w;x+=6)g.fillRect(x,y,3,3);g.fillStyle='#43ff9a';for(let y=10;y<h;y+=18)g.fillRect(w-12,y,3,2);break;
   case 'crosswalk':g.fillStyle='rgba(0,0,0,0)';g.clearRect(0,0,w,h);g.fillStyle='#f4f4ef';for(let x=0;x<w;x+=32)g.fillRect(x,0,18,h);break;
   case 'lane':g.clearRect(0,0,w,h);g.fillStyle='#f4f1e1';g.fillRect(0,h*.4,w*.55,h*.2);break;
  }
 });
}

/** Camera distance at which every corner of `box` fits the view from (yaw, pitch) with `pad` margin (1.12 = 12 %). */
export function fitBoxDistance(box:{min:{x:number;y:number;z:number};max:{x:number;y:number;z:number}},yaw:number,pitch:number,fovDeg:number,aspect:number,pad=1.12):number{
 const dir=[Math.sin(pitch)*Math.sin(yaw),Math.cos(pitch),Math.sin(pitch)*Math.cos(yaw)];const up0=[0,1,0];
 const cross=(a:number[],b:number[])=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],norm=(a:number[])=>{const l=Math.hypot(a[0],a[1],a[2])||1;return a.map(x=>x/l);},dot=(a:number[],b:number[])=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
 const right=norm(cross(up0,dir)),up=norm(cross(dir,right)),c=[(box.min.x+box.max.x)/2,0,(box.min.z+box.max.z)/2];
 const tv=Math.tan(fovDeg*Math.PI/360)/pad,th=tv*aspect;let need=0;
 for(let i=0;i<8;i++){const p=[(i&1?box.max.x:box.min.x)-c[0],(i&2?box.max.y:box.min.y)-c[1],(i&4?box.max.z:box.min.z)-c[2]];const z=dot(p,dir);need=Math.max(need,z+Math.abs(dot(p,right))/th,z+Math.abs(dot(p,up))/tv);}
 return need;
}

/** Height of a WAN arc's control point so the quadratic arc from `a` to `c` clears every box in between by `clear` metres
    (it only ever rises — an arc is never routed around a building). */
export function arcApex(a:[number,number,number],c:[number,number,number],boxes:readonly {min:[number,number,number];max:[number,number,number]}[],base:number,clear=3):number{
 let my=base;const mx=(a[0]+c[0])/2,mz=(a[2]+c[2])/2;
 for(let it=0;it<12;it++){let worst=0;
  for(let i=1;i<40;i++){const t=i/40,u=1-t,x=u*u*a[0]+2*u*t*mx+t*t*c[0],y=u*u*a[1]+2*u*t*my+t*t*c[1],z=u*u*a[2]+2*u*t*mz+t*t*c[2];
   for(const b of boxes){if(x<b.min[0]||x>b.max[0]||z<b.min[2]||z>b.max[2])continue;const need=b.max[1]+clear-y;if(need>0)worst=Math.max(worst,need/(2*u*t));}}
  if(worst<=1e-6)break;my+=worst;}
 return my;
}
