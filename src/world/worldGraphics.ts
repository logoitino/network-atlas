/* Architectural details for World. Everything is baked at build/reveal time; no post-processing or additional render loop. */
import * as T from 'three';
import {hash01,type Road,type LightMode} from './cityArt.ts';
import type {Item} from './zoom.ts';

// Cool sky bounce against a warm key. At dusk the paving stays slate, not orange; night still has light on the shaded faces.
export const bounce:Record<LightMode,{sky:string;ground:string;power:number;haze:string;inside:number}>={
 day:{sky:'#e0efff',ground:'#c1c8cb',power:1.65,haze:'#e4eef4',inside:.06},
 dusk:{sky:'#b5c7f8',ground:'#ab93ac',power:1.26,haze:'#e9c4be',inside:.32},
 night:{sky:'#789ad4',ground:'#536588',power:.63,haze:'#192e4a',inside:.46},
};

/** A continuous, narrow contact gradient on the floor itself. Vertex colours avoid extra overlays and z-fighting. */
export function roomPlane(w:number,d:number,edge=.45){
 const g=new T.PlaneGeometry(w,d,3,3),{position:p,uv}=g.attributes,colors:number[]=[];
 const stops=(a:number)=>{const e=Math.min(edge,a*.32);return [-a/2,e-a/2,a/2-e,a/2];};
 const xs=stops(w),ys=stops(d);
 for(let i=0;i<p.count;i++){const x=xs[i%4],y=ys[3-Math.floor(i/4)],k=(Math.abs(x)===w/2?.66:1)*(Math.abs(y)===d/2?.66:1);
  p.setXY(i,x,y);uv.setXY(i,.5+x/w,.5+y/d);colors.push(k,k,k);}
 g.setAttribute('color',new T.Float32BufferAttribute(colors,3));return g;
}

/** Plant the unused verges only, never over a custom site, sidewalk or crossing. Coordinates in metres. */
export function avenueTrees(roads:readonly Road[],sites:readonly {x:number;y:number;w:number;h:number}[]){
 const trees:{x:number;z:number;size:number}[]=[];
 const clear=(x:number,z:number)=>!sites.some(s=>x>s.x*.1-3&&x<(s.x+s.w)*.1+3&&z>s.y*.1-3&&z<(s.y+s.h)*.1+3)&&
  !roads.some(r=>{const pad=r.w*.05+4;return x>Math.min(r.x1,r.x2)*.1-pad&&x<Math.max(r.x1,r.x2)*.1+pad&&z>Math.min(r.y1,r.y2)*.1-pad&&z<Math.max(r.y1,r.y2)*.1+pad;});
 for(const r of roads){if(r.kind==='highway')continue;const vertical=r.x1===r.x2,len=Math.hypot(r.x2-r.x1,r.y2-r.y1)*.1;
  for(let i=7;i<len-3&&i<2500;i+=11)for(const sign of [-1,1]){const off=(r.w*.05+5)*sign;
   const x=Math.min(r.x1,r.x2)*.1+(vertical?off:i),z=Math.min(r.y1,r.y2)*.1+(vertical?i:off);
   if(clear(x,z))trees.push({x,z,size:1.65+hash01(x,z)*.95});if(trees.length>=180)return trees;}}
 return trees;
}

/** Retain the original contact and worktop heights. Small parts share the existing floor instance batch. */
export function detailItems(items:Item[]):Item[]{
 const out:Item[]=[];
 for(const it of items){const {w,h,d}=it;
  const part=(x:number,y:number,z:number,width:number,height:number,depth:number,color=it.color)=>out.push({...it,x:it.x+x,y:it.y+y,z:it.z+z,w:width,h:height,d:depth,color});
  if(it.kind==='desk'||it.kind==='table'||it.kind==='shelf'){
   part(0,h/2-.04,0,w,.08,d);for(const sign of [-1,1])part(sign*(w/2-.085),-.04,0,.055,h-.08,d*.85,'#52616a');
   if(it.kind==='shelf')part(0,-.15,0,w,.05,d);
  }else if(it.kind==='sofa'){
   part(0,.09,d*.4,w,.62,d*.2,'#65798e');for(const sign of [-1,1]){part(sign*w*.21,-.10,-d*.1,w*.41,.6,d*.8);part(sign*w*.46,-.04,-d*.1,w*.08,.72,d*.8,'#76899e');}
  }else if(it.kind==='bed'){
   out.push(it);part(0,h/2+.025,d*.14,w*.99,.05,d*.7,'#88a6b1');part(0,h/2+.055,-d*.33,w*.65,.11,d*.22,'#fffbf3');
  }else out.push(it);
 }return out;
}

/** Soft-edged stamp shared across a whole instance batch, mip-filtered at city distance. */
export function falloff(square=false){
 const c=document.createElement('canvas');c.width=c.height=64;const g=c.getContext('2d')!,image=g.createImageData(64,64);
 for(let i=0;i<4096;i++){const x=Math.abs(i%64-31.5)/31.5,y=Math.abs(Math.floor(i/64)-31.5)/31.5;
  const f=square?Math.min(1,(1-Math.max(x,y))*5):Math.max(0,1-Math.hypot(x,y));
  image.data.set([255,255,255,Math.round(255*f*f)],i*4);}
 g.putImageData(image,0,0);return new T.CanvasTexture(c);
}

// The mechanical unit uses a single atlas: folded steel casing on its sides, twin fan guards on top.
export function mechanicalUnit(){
 const c=document.createElement('canvas');c.width=c.height=128;const g=c.getContext('2d')!;
 g.fillStyle='#c7d1d4';g.fillRect(0,0,128,128);g.fillStyle='#99a8b0';g.fillRect(0,0,128,5);g.fillRect(0,123,128,5);
 g.fillStyle='#465663';g.fillRect(7,9,114,46);g.fillStyle='#9baab0';for(let i=0;i<9;i++)g.fillRect(8,10+i*5,112,2);
 for(const x of [34,94]){g.beginPath();g.arc(x,94,24,0,Math.PI*2);g.fillStyle='#394851';g.fill();g.strokeStyle='#84959e';g.lineWidth=2;
  for(let r=5;r<24;r+=5){g.beginPath();g.arc(x,94,r,0,Math.PI*2);g.stroke();}}
 const t=new T.CanvasTexture(c);t.colorSpace=T.SRGBColorSpace;t.anisotropy=4;
 const geo=new T.BoxGeometry(),u=geo.attributes.uv;for(let i=0;i<u.count;i++)u.setY(i,u.getY(i)*.5+(i>=8&&i<12?0:.5));return {t,geo};
}

export const glassBay=(x:number,y:number)=>{const k=hash01(x+9,y+12);return k>.58?.45+.55*hash01(x+5,y):0;};
/** Sixteen mullions by four floors, with matching emissive and diffuse reveals, so offices don't light in vertical stripes. */
export function glazing(){
 const tile=(lit:boolean)=>{const c=document.createElement('canvas');c.width=c.height=512;const g=c.getContext('2d')!;
  g.fillStyle=lit?'#000':'#435c70';g.fillRect(0,0,512,512);
  for(let row=0;row<4;row++)for(let col=0;col<16;col++){
   const x=col*32,y=row*128,shade=hash01(col,row),lamp=glassBay(col,row);
   if(lit){g.fillStyle=`rgba(255,239,211,${lamp})`;g.fillRect(x+3,y+9,27,88);continue;}
   const grad=g.createLinearGradient(x,y,x+16,y+106);grad.addColorStop(0,'#58758a');grad.addColorStop(.12,'#c0dae6');grad.addColorStop(.63,'#8eb1c5');grad.addColorStop(1,'#53748b');
   g.fillStyle=grad;g.fillRect(x+2,y+5,29,98);g.fillStyle=`rgba(25,57,79,${shade*.32})`;g.fillRect(x+2,y+5,29,98);
   g.fillStyle='#b5c7cf';g.fillRect(x,y,1,108);g.fillRect(x,y+108,32,5);g.fillStyle='#8199a6';g.fillRect(x,y+113,32,11);
  }
  const t=new T.CanvasTexture(c);t.wrapS=t.wrapT=T.RepeatWrapping;t.colorSpace=T.SRGBColorSpace;t.anisotropy=4;return t;};
 return {map:tile(false),glow:tile(true)};
}
