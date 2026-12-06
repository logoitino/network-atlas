/* 3D data hall: 600 mm floor tiles, cabinet rows with containment panels, CRAH units, overhead ladder rack and
   yellow fibre raceway, busway with tap-offs, and an optional inlet-temperature heat map. Light studio look
   (same palette as RackScene); own renderer, disposed on unmount. Props: {board, siteId, hallId?, heatMap?, onPickRack?}. */
import {useEffect,useRef,useState} from 'react';
import * as T from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import type {Board} from '../board.ts';
import {CABINETS,COOLING_UNITS} from './catalog.ts';
import {calc,crahRect,dcSite,readDc,rowRect,COLD_AISLE_M,HOT_AISLE_M,TRAY_HEIGHT_M} from './model.ts';

export type DcHall3DProps={board:Board;siteId:string;hallId?:string;heatMap?:boolean;onPickRack?:(rackId:string)=>void};
const heatColor=(c:number)=>{const t=Math.max(0,Math.min(1,(c-18)/17));return new T.Color().setHSL((1-t)*.62,.75,.55);};

export function DcHall3D({board,siteId,hallId,heatMap:heat0=false,onPickRack}:DcHall3DProps){
 const host=useRef<HTMLDivElement>(null),[heat,setHeat]=useState(heat0),[fallback,setFallback]=useState(false);
 useEffect(()=>{
  const el=host.current,m=readDc(dcSite(board,siteId));if(!el||!m)return;
  const hall=m.halls.find(h=>h.id===hallId)??m.halls[0];if(!hall)return;
  const c=calc(board,siteId),rc=new Map(c?.racks.map(r=>[r.slotId,r]));
  let renderer:T.WebGLRenderer;try{renderer=new T.WebGLRenderer({antialias:true});}catch{setFallback(true);return;}
  renderer.setPixelRatio(Math.min(2,window.devicePixelRatio));el.appendChild(renderer.domElement);
  const scene=new T.Scene();scene.background=new T.Color(0xe9eef2);
  scene.add(new T.HemisphereLight(0xffffff,0xc5ced3,1.5));const key=new T.DirectionalLight(0xffffff,1.6);key.position.set(20,40,25);scene.add(key);
  const cx=hall.x+hall.w/2,cz=hall.y+hall.d/2,g=new T.Group();g.position.set(-cx,0,-cz);scene.add(g);
  const mat=(color:number,o:Partial<T.MeshStandardMaterialParameters>={})=>new T.MeshStandardMaterial({color,roughness:.75,metalness:.05,...o});
  const box=(w:number,h:number,d:number,x:number,y:number,z:number,mt:T.Material)=>{const b=new T.Mesh(new T.BoxGeometry(w,h,d),mt);b.position.set(x+w/2,y+h/2,z+d/2);g.add(b);return b;};
  // floor + tile grid (600 mm)
  box(hall.w,.02,hall.d,hall.x,-.02,hall.y,mat(0xf4f6f8));
  const pts:number[]=[];for(let x=0;x<=hall.w+1e-6;x+=.6)pts.push(hall.x+x,.002,hall.y,hall.x+x,.002,hall.y+hall.d);for(let z=0;z<=hall.d+1e-6;z+=.6)pts.push(hall.x,.002,hall.y+z,hall.x+hall.w,.002,hall.y+z);
  const gg=new T.BufferGeometry();gg.setAttribute('position',new T.Float32BufferAttribute(pts,3));g.add(new T.LineSegments(gg,new T.LineBasicMaterial({color:0xcfd8df})));
  // low perimeter walls
  const wall=mat(0xdfe5ea,{transparent:true,opacity:.6});box(hall.w,.6,.1,hall.x,0,hall.y-.1,wall);box(.1,.6,hall.d,hall.x-.1,0,hall.y,wall);box(.1,.6,hall.d,hall.x+hall.w,0,hall.y,wall);
  const pick:T.Object3D[]=[],body=mat(0x2b3138,{metalness:.3,roughness:.5}),door=mat(0x3b434c,{metalness:.4,roughness:.45}),planned=mat(0xcbd5e1,{transparent:true,opacity:.45});
  for(const row of hall.rows){let x=row.x;const rr=rowRect(row);
   for(const s of row.racks){const cab=CABINETS[s.cabinet],w=cab.widthMm/1000,d=cab.depthMm/1000,h=Math.min(2.3,cab.heightMm/1000),r=rc.get(s.id);
    const feet=mat(0x111827);for(const [fx,fz] of [[.04,.04],[w-.1,.04],[.04,d-.08],[w-.1,d-.08]])box(.05,.04,.05,x+fx,0,row.y+fz,feet);
    const b=box(w-.02,h-.04,d,x+.01,.04,row.y,s.rackId?(heat&&r?mat(heatColor(r.inletC).getHex()):body):planned);b.userData.rackId=s.rackId;pick.push(b);
    if(s.rackId){const fz=row.facing==='south'?row.y+d:row.y-.01;box(w-.06,h-.08,.012,x+.03,.04,fz,door);}
    x+=w;}
   // busway above the row, tap-offs per cabinet
   const by=TRAY_HEIGHT_M-.25,bus=mat(0xd0473b,{metalness:.4});box(rr.w,.12,.15,rr.x,by,rr.y+rr.d/2-.18,bus);
   for(let i=0;i<row.racks.length;i++)box(.18,.16,.2,rr.x+i*(rr.w/row.racks.length)+rr.w/row.racks.length/2-.09,by-.16,rr.y+rr.d/2-.2,mat(0x9ca3af));
  }
  // containment panels
  const glass=new T.MeshStandardMaterial({color:hall.containment==='hot'?0xfca5a5:0x93c5fd,transparent:true,opacity:.22,side:T.DoubleSide,depthWrite:false});
  for(let i=0;i<hall.rows.length;i++){const a=hall.rows[i],ra=rowRect(a),top=Math.min(2.3,CABINETS[a.racks[0]?.cabinet]?.heightMm/1000||2.1);
   let z0:number|undefined,dz=0;
   if(hall.containment==='cold'&&a.facing==='south'&&hall.rows[i+1]){z0=ra.y+ra.d;dz=rowRect(hall.rows[i+1]).y-z0;}
   if(hall.containment==='hot'&&(a.facing==='south'?i===0||true:false)){z0=ra.y-HOT_AISLE_M;dz=HOT_AISLE_M;}
   if(z0===undefined)continue;
   const roof=new T.Mesh(new T.PlaneGeometry(ra.w,dz),glass);roof.rotation.x=-Math.PI/2;roof.position.set(ra.x+ra.w/2,top+.01,z0+dz/2);g.add(roof);
   for(const ex of [ra.x,ra.x+ra.w]){const end=new T.Mesh(new T.PlaneGeometry(dz,top),glass);end.rotation.y=Math.PI/2;end.position.set(ex,top/2,z0+dz/2);g.add(end);}
  }
  // trays: fibre raceway (yellow) and ladder (grey) at their heights
  for(const t of hall.trays){const y=t.heightM??TRAY_HEIGHT_M,w=t.widthMm/1000,col=t.kind==='fibre-raceway'?0xf2c200:t.kind==='ladder'?0x8a96a3:0x94a3b8;
   for(let i=1;i<t.path.length;i++){const [a,b]=[t.path[i-1],t.path[i]],dx=b[0]-a[0],dz2=b[1]-a[1],len=Math.hypot(dx,dz2);if(len<.01)continue;
    const seg=new T.Mesh(new T.BoxGeometry(len,t.kind==='fibre-raceway'?.1:.05,w),mat(col,{roughness:.6}));seg.position.set((a[0]+b[0])/2,y,(a[1]+b[1])/2);seg.rotation.y=-Math.atan2(dz2,dx);g.add(seg);}}
  // fibre drops: raceway → each cabinet top
  for(const row of hall.rows){const tr=hall.trays.find(t=>t.id===`tray-fibre-${row.id}`);if(!tr)continue;const ty=tr.heightM??TRAY_HEIGHT_M,z=tr.path[0][1];let x=row.x;for(const s2 of row.racks){const c2=CABINETS[s2.cabinet],w2=c2.widthMm/1000,top=Math.min(2.3,c2.heightMm/1000);if(s2.rackId)box(.08,Math.max(.05,ty-top),.08,x+w2/2-.04,top,z-.04,mat(0xf2c200));x+=w2;}}
  // CRAH units
  for(const u of hall.crah){const spec=COOLING_UNITS[u.model],cr=crahRect(u);box(cr.w,1.95,cr.d,cr.x,0,cr.y,mat(0xe5edf3));if(u.rot===90||u.rot===270)continue;box((spec?.widthMm??2550)/1000-.1,1.4,.01,u.x+.05,.3,u.rot===180?u.y-.005:u.y+(spec?.depthMm??900)/1000,mat(0x94a3b8));}
  // CDUs (in-row) with blue/red TCS headers along liquid rows
  for(const c of hall.cdus??[])box(.6,2,1.2,c.x,0,c.y,mat(0x67e8f9));
  for(const row of hall.rows.filter(r=>r.racks.some(x=>x.cooling==='dlc'))){const rr=rowRect(row),fz=row.facing==='south'?rr.y+rr.d+.1:rr.y-.2;box(rr.w,.08,.08,rr.x,.15,fz,mat(0x0ea5e9));box(rr.w,.08,.08,rr.x,.3,fz,mat(0xef4444));}
  // PDUs
  for(const p of hall.pdus)box(.8,1.9,1.2,p.x,0,p.y,mat(p.side==='A'?0x93b4f5:0xf8b98a));
  // cold aisles tint on the floor
  for(const row of hall.rows){const rr=rowRect(row),fz=row.facing==='south'?rr.y+rr.d:rr.y-COLD_AISLE_M/2;box(rr.w,.004,COLD_AISLE_M/2,rr.x,0,fz,mat(0xbfdbfe,{transparent:true,opacity:.7}));}
  const span=Math.max(hall.w,hall.d),cam=new T.PerspectiveCamera(42,1,.1,span*20);cam.position.set(span*.62,span*.72,span*.95);
  const controls=new OrbitControls(cam,renderer.domElement);controls.target.set(0,1,0);controls.enableDamping=true;controls.maxPolarAngle=Math.PI*.49;
  const resize=()=>{const w=el.clientWidth||800,h=el.clientHeight||500;renderer.setSize(w,h);cam.aspect=w/h;cam.updateProjectionMatrix();};
  const ro=new ResizeObserver(resize);ro.observe(el);resize();
  const ray=new T.Raycaster(),ndc=new T.Vector2();
  const click=(e:MouseEvent)=>{const r=renderer.domElement.getBoundingClientRect();ndc.set((e.clientX-r.left)/r.width*2-1,-(e.clientY-r.top)/r.height*2+1);ray.setFromCamera(ndc,cam);const hit=ray.intersectObjects(pick)[0];const id=hit?.object.userData.rackId;if(id&&onPickRack)onPickRack(id);};
  renderer.domElement.addEventListener('dblclick',click);
  let raf=0;const draw=()=>{controls.update();renderer.render(scene,cam);raf=requestAnimationFrame(draw);};draw();
  return()=>{cancelAnimationFrame(raf);ro.disconnect();controls.dispose();renderer.domElement.removeEventListener('dblclick',click);
   scene.traverse(o=>{const mm=o as T.Mesh;mm.geometry?.dispose();const ms=mm.material;if(Array.isArray(ms))ms.forEach(x=>x.dispose());else (ms as T.Material|undefined)?.dispose();});renderer.dispose();renderer.domElement.remove();};
 },[board,siteId,hallId,heat,onPickRack]);
 return <div style={{position:'relative',width:'100%',height:'100%',minHeight:420}}>
  <div ref={host} style={{position:'absolute',inset:0}}/>
  {fallback&&<p style={{padding:20}}>3D needs WebGL; use the 2D floor plan.</p>}
  <label style={{position:'absolute',right:12,top:10,background:'#fff',border:'1px solid #e3e8ee',borderRadius:8,padding:'4px 10px',font:'12px system-ui'}}><input type="checkbox" checked={heat} onChange={e=>setHeat(e.target.checked)}/> Inlet heat map</label>
 </div>;
}
export default DcHall3D;
