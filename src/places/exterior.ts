/* The outside of a place in the 3D city: what makes a bank look like a bank from across the street. Everything it adds to the building
   itself uses a shell material, so it fades with the walls when you zoom in. Original shapes, no real brand. */
import * as T from 'three';
import type {Site} from '../board.ts';

export type Ext={/** building box, metres */bx:number;bz:number;w:number;d:number;h:number;
 shell:(color:string,map?:T.Texture)=>T.Material;roof:(color:string)=>T.Material;add:(m:T.Mesh,part:'shell'|'roof'|'ground')=>void;track:<X extends {dispose():void}>(x:X)=>X};
function sign(text:string,bg:string,fg:string):T.CanvasTexture{const c=document.createElement('canvas');c.width=512;c.height=128;const g=c.getContext('2d')!;g.fillStyle=bg;g.fillRect(0,0,512,128);g.fillStyle=fg;g.font='700 84px system-ui,sans-serif';g.textAlign='center';g.textBaseline='middle';g.fillText(text,256,68);const t=new T.CanvasTexture(c);t.colorSpace=T.SRGBColorSpace;return t;}
export function placeExterior(s:Site,e:Ext):void{
 const front=e.bz+e.d/2,box=(w:number,h:number,d:number,m:T.Material,x:number,y:number,z:number,part:'shell'|'roof'|'ground')=>{const o=new T.Mesh(e.track(new T.BoxGeometry(w,h,d)),m);o.position.set(x,y,z);o.castShadow=true;e.add(o,part);return o;};
 const flat=new T.MeshLambertMaterial({color:'#e5e9ec'}),plate=(text:string,bg:string,fg:string,w:number,x:number,y:number,z:number)=>box(w,w/4,.3,e.shell('#ffffff',e.track(sign(text,bg,fg))),x,y,z,'shell');
 if(s.theme==='bank'){
  const pw=Math.min(28,e.w*.45),stone=e.shell('#efe9dc'),n=6;
  for(let i=0;i<3;i++)box(pw+3-i,.3,4.6-i,e.shell('#ddd5c4'),e.bx,.15+i*.3,front+2.4-i*.4,'shell');
  for(let i=0;i<n;i++){const c=new T.Mesh(e.track(new T.CylinderGeometry(.62,.72,7.6,16)),stone);c.position.set(e.bx-pw/2+1+i*(pw-2)/(n-1),4.7,front+2);c.castShadow=true;e.add(c,'shell');}
  box(pw+1,1.2,3.4,stone,e.bx,9.1,front+1.6,'shell');
  const tri=new T.Shape([new T.Vector2(-pw/2-.8,0),new T.Vector2(pw/2+.8,0),new T.Vector2(0,3.4)]),ped=new T.Mesh(e.track(new T.ExtrudeGeometry(tri,{depth:3.4,bevelEnabled:false})),stone);ped.position.set(e.bx,9.7,front-.1);ped.castShadow=true;e.add(ped,'shell');
  plate('BANK','#efe9dc','#1f2937',9,e.bx,10.9,front+3.5);
 }else if(s.theme==='hospital'){
  const red=e.shell('#dc2626'),x=e.bx-e.w*.3,y=e.h-3.4;box(5,5,.3,e.shell('#ffffff'),x,y,front+.25,'shell');box(3.6,1.2,.34,red,x,y,front+.35,'shell');box(1.2,3.6,.36,red,x,y,front+.35,'shell');
  plate('EMERGENCY','#dc2626','#ffffff',11,e.bx+e.w*.24,5.1,front+3.9);box(16,.4,8,e.shell('#e2e8f0'),e.bx+e.w*.24,3.9,front+4,'shell');for(const dx of [-7,7])box(.4,3.7,.4,e.shell('#94a3b8'),e.bx+e.w*.24+dx,1.9,front+7.4,'shell');
  // the ambulance under the canopy
  const ax=e.bx+e.w*.24;box(5.4,2.1,2.2,flat,ax,1.5,front+4.4,'ground');box(5.5,.35,2.24,new T.MeshLambertMaterial({color:'#dc2626'}),ax,1.3,front+4.4,'ground');box(1.2,.2,1.4,new T.MeshLambertMaterial({color:'#2563eb'}),ax+1.4,2.65,front+4.4,'ground');
  // helipad on the roof
  const pad=new T.Mesh(e.track(new T.CylinderGeometry(7,7,.4,40)),e.roof('#64748b'));pad.position.set(e.bx+e.w*.28,e.h+1,e.bz);e.add(pad,'roof');const ring=new T.Mesh(e.track(new T.TorusGeometry(5.8,.18,6,40)),e.roof('#fbbf24'));ring.rotation.x=Math.PI/2;ring.position.set(e.bx+e.w*.28,e.h+1.25,e.bz);e.add(ring,'roof');
  for(const [w,d,dx] of [[.7,5,-1.6],[.7,5,1.6],[3,.7,0]] as const)box(w,.1,d,e.roof('#ffffff'),e.bx+e.w*.28+dx,e.h+1.26,e.bz,'roof');
 }else if(s.theme==='airport'){
  // the terminal's swept roof, the tower and the aircraft at the gates
  const vault=['#f1f5f9','#e2e8f0'].map(c=>{const m=e.roof(c);m.side=T.DoubleSide;return m;});for(let i=0;i<Math.floor(e.w/11);i++){const v=new T.Mesh(e.track(new T.CylinderGeometry(5.6,5.6,e.d+5,20,1,false,-Math.PI/2,Math.PI)),vault[i%2]);v.rotation.x=-Math.PI/2;v.scale.z=.42;v.position.set(e.bx-e.w/2+5.5+i*11,e.h+.6,e.bz+1);v.castShadow=true;e.add(v,'roof');}
  const tx=e.bx+e.w/2-7,tz=e.bz-e.d/2+7,shaft=new T.Mesh(e.track(new T.CylinderGeometry(2,2.8,24,16)),e.roof('#e2e8f0'));shaft.position.set(tx,e.h+12,tz);shaft.castShadow=true;e.add(shaft,'roof');
  const cab=new T.Mesh(e.track(new T.CylinderGeometry(5,3.6,3.6,8)),e.roof('#38648c'));cab.position.set(tx,e.h+25.6,tz);cab.castShadow=true;e.add(cab,'roof');const cap=new T.Mesh(e.track(new T.CylinderGeometry(4.4,5.3,.8,8)),e.roof('#f1f5f9'));cap.position.set(tx,e.h+27.8,tz);e.add(cap,'roof');
  const apron=(s.zones??[]).find(z=>z.kind==='yard');if(apron){const az=(s.y+apron.y+apron.h/2)*.1,ax0=(s.x+apron.x)*.1,aw=apron.w*.1;const tar=new T.Mesh(e.track(new T.PlaneGeometry(aw,apron.h*.1)),new T.MeshLambertMaterial({color:'#8b959e'}));tar.rotation.x=-Math.PI/2;tar.position.set(ax0+aw/2,.055,az);tar.receiveShadow=true;e.add(tar,'ground');
   const white=new T.MeshLambertMaterial({color:'#f8fafc'}),trim=['#2563eb','#dc2626','#0d9488'];
   for(let i=0;i<3;i++){const px=ax0+aw*(i+.5)/3,tm=new T.MeshLambertMaterial({color:trim[i]});
    const body=new T.Mesh(e.track(new T.CapsuleGeometry(1.7,20,6,16)),white);body.rotation.x=Math.PI/2;body.position.set(px,3.2,az+2);body.castShadow=true;e.add(body,'ground');
    const wing=new T.Shape([new T.Vector2(0,2.4),new T.Vector2(12,-3.2),new T.Vector2(12,-4.4),new T.Vector2(0,-1.8),new T.Vector2(-12,-4.4),new T.Vector2(-12,-3.2)]),wg=new T.Mesh(e.track(new T.ExtrudeGeometry(wing,{depth:.3,bevelEnabled:false})),white);wg.rotation.x=-Math.PI/2;wg.position.set(px,2.5,az+2);wg.castShadow=true;e.add(wg,'ground');
    const fin=new T.Mesh(e.track(new T.BoxGeometry(.3,4.6,2.6)),tm);fin.position.set(px,6.2,az+12);fin.castShadow=true;e.add(fin,'ground');const tail=new T.Mesh(e.track(new T.BoxGeometry(8,.25,1.8)),white);tail.position.set(px,4,az+12.4);e.add(tail,'ground');
    for(const dx of [-4.2,4.2]){const en=new T.Mesh(e.track(new T.CylinderGeometry(.9,.8,3,14)),tm);en.rotation.x=Math.PI/2;en.position.set(px+dx,1.7,az+1);e.add(en,'ground');}
    // the jet bridge to the terminal
    const z1=az-9,z0=e.bz+e.d/2;box(2,2.2,Math.max(1,z1-z0),e.roof('#94a3b8'),px-3.4,4.6,(z0+z1)/2,'ground');}}
  plate('AIRPORT','#0c4a6e','#ffffff',14,e.bx,e.h-2.2,front+.3);
 }
}
