/* Hall finishes are generated once per scene, not per cabinet or frame. Mipmaps keep the small
   details quiet at orbit distance. No extra render passes, shadow maps or external assets. */
import * as T from 'three';

/** The catalogue uses zero for an open frame, not a solid door. */
export const hasHallDoor=(cab:{perforationPct:number})=>cab.perforationPct>0;

function pixels(name:string,n:number,sample:(x:number,y:number)=>number[]){
 const data=new Uint8ClampedArray(n*n*4);
 for(let y=0;y<n;y++)for(let x=0;x<n;x++)data.set(sample(x,y),4*(y*n+x));
 const t=new T.DataTexture(new Uint8Array(data.buffer),n,n);t.name=name;t.colorSpace=T.SRGBColorSpace;
 t.generateMipmaps=true;t.minFilter=T.LinearMipmapLinearFilter;t.magFilter=T.LinearFilter;t.needsUpdate=true;return t;
}
export function hallFloor(w:number,d:number){
 // One 600 mm panel. Keep the bevel, rubbed edge and fine aggregate in one texture sample.
 const n=128,t=pixels('hall-floor',n,(x,y)=>{
  const edge=Math.min(x,y,n-1-x,n-1-y),grain=((x*73+y*113+x*y*37) % 23-11)*.65;
  const c=edge===0?132:edge===1?183:edge===2?247:220+grain+6*(x+y)/n;
  return [c-6,c+1,c+6,255];
 });
 t.wrapS=t.wrapT=T.RepeatWrapping;t.repeat.set(w/.6,d/.6);t.offset.y=-d/.6;return t;
}
export function hallContact(){
 // Rectangular penumbra. Fall off to zero before the texture boundary, even at the corners.
 const n=64;return pixels('hall-contact',n,(x,y)=>{
  const u=Math.max(0,Math.abs(x/(n-1)-.5)-.26),v=Math.max(0,Math.abs(y/(n-1)-.5)-.26);
  const f=Math.max(0,1-Math.hypot(u,v)/.24);return [17,31,50,180*f*f];
 });
}

/** Neutral pressed-metal panel multiplies the unit's actual paint colour. For doors the holes
    are cut in the same image as the frame and latch, so they swing together in one draw. */
export function hallPanel(openPct?:number){
 const door=openPct!==undefined,cv=document.createElement('canvas'),w=cv.width=256,h=cv.height=door?1024:512;
 const c=cv.getContext('2d');if(!c)return;
 const rect=(color:string,x:number,y:number,a:number,b:number)=>{c.fillStyle=color;c.fillRect(x,y,a,b);};
 const light=c.createLinearGradient(0,0,w*.28,h);
 for(const [p,col] of [[0,'#eef4fa'],[.18,'#fafcff'],[.54,'#d2dbe4'],[.88,'#b1bfce'],[1,'#8594a6']] as const)light.addColorStop(p,col);
 c.fillStyle=light;c.fillRect(0,0,w,h);
 for(const [inset,tint,line] of [[1,'#273649',3],[4,'#ffffff',2],[10,'#596777',2],[12,'#f6f9fc',1]] as const){c.strokeStyle=tint;c.lineWidth=line;c.strokeRect(inset,inset,w-2*inset,h-2*inset);}
 if(door){
  const dx=(w-36)/24,dy=(h-64)/128,r=Math.sqrt(openPct*.01*dx*dy/Math.PI);
  c.globalCompositeOperation='destination-out';c.beginPath();
  for(let j=0;j<128;j++)for(let i=0;i<24;i++){
   const x=18+(i+.25+(j%2)*.5)*dx,y=32+(j+.5)*dy;c.moveTo(x+r,y);c.arc(x,y,r,0,2*Math.PI);
  }c.fill();c.globalCompositeOperation='source-over';
  rect('#1b2330',w-39,434,30,133);rect('#dde5ed',w-33,442,16,111);rect('#798999',w-30,449,12,97);
  for(const y of [64,h/2,h-84])rect('#627487',1,y,13,28);
 }else{
  for(const x of [17,w-17])for(const y of [18,h-18]){c.fillStyle='#647586';c.beginPath();c.arc(x,y,2,0,2*Math.PI);c.fill();}
 }
 const t=new T.CanvasTexture(cv);t.name=door?'hall-door':'hall-panel';t.colorSpace=T.SRGBColorSpace;return t;
}
