/* v40: silhouette glow for 3D selection / hover — replaces the rectangular box outlines.
   A small screen-space outline pass: the glowing object is drawn flat white into a half-resolution mask, the mask is
   blurred (separable 9-tap Gaussian, two passes), and the blur minus the mask is composited over the finished frame in
   the glow colour — a soft halo that follows the device's exact silhouette (ports, ears, PSUs, cables), never a box.
   Only the selected / hovered object is drawn into the mask (proxies share its geometry; nothing is copied), and the
   pass runs only while something glows, so render-on-demand scenes stay idle. Selection pulses gently for a couple
   of seconds after it lands, then holds steady (no pulse under reduced motion).
   Use: const g=silhouetteGlow(color,opts); g.set(obj); … renderer.render(scene,cam); renderGlows(renderer,cam,[g,…]). */
import * as T from 'three';

export type GlowOpts={/** 0..1 overall intensity (hover ≈ .5, selected 1) */strength?:number;/** pulse after set() */pulse?:boolean;/** reduced motion: never pulse */reduced?:()=>boolean;
 /** keep breathing while set (a failing hop), at ≤ 15 frames a second; otherwise the pulse stops after 2.4 s */loop?:boolean;/** halo radius in CSS px (default 12; cables 8) */radius?:number;/** kept for API compatibility (ignored by the screen-space pass) */thick?:[number,number];radial?:number};
export type SilhouetteGlow={
 /** kept for API compatibility: an empty group callers may add to their scene */
 obj:T.Group;
 /** glow around this object (a device group / mesh / cable); undefined hides. Returns true when something changed. */
 set(target?:T.Object3D|T.Object3D[]|null,key?:string):boolean;
 /** advance the pulse; true while it still needs frames */
 tick(nowMs:number):boolean;
 /** re-sync proxy transforms after the target moved */
 sync():void;
 readonly target:T.Object3D|undefined;
 readonly active:boolean;
 dispose():void;
 /** @internal */_draw(r:T.WebGLRenderer,cam:T.Camera,P:Pass):void;
};

const WHITE=new T.MeshBasicMaterial({color:0xffffff,side:T.DoubleSide});
const QUAD=new T.PlaneGeometry(2,2);
const VQ=`varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}`;
const BLUR=`uniform sampler2D src;uniform vec2 dir;varying vec2 vUv;
void main(){float w[5];w[0]=.227;w[1]=.195;w[2]=.122;w[3]=.054;w[4]=.016;float a=texture2D(src,vUv).r*w[0];
for(int i=1;i<5;i++){a+=texture2D(src,vUv+dir*float(i)).r*w[i];a+=texture2D(src,vUv-dir*float(i)).r*w[i];}gl_FragColor=vec4(a,a,a,1.);}`;
const COMP=`uniform sampler2D mask;uniform sampler2D blur;uniform vec3 color;uniform float strength;varying vec2 vUv;
void main(){float m=texture2D(mask,vUv).r,b=texture2D(blur,vUv).r;float h=pow(clamp(b*2.2,0.,1.),.7)*(1.-m);
 // crisp inner rim right at the silhouette edge + the soft bloom outside it
 float rim=smoothstep(.18,.5,b)*(1.-m);float a=clamp(h*.85+rim*.45,0.,1.)*strength;if(a<.004)discard;
 // the bloom reads lighter than the core colour (a glow, not a dark stroke); the rim keeps the exact colour
 gl_FragColor=vec4(mix(color,min(color*1.6+.18,vec3(1.)),clamp(1.-rim,0.,1.)*.6),a);}`;

type Pass={mask:T.WebGLRenderTarget;a:T.WebGLRenderTarget;b:T.WebGLRenderTarget;quad:T.Mesh;cam:T.OrthographicCamera;blur:T.ShaderMaterial;comp:T.ShaderMaterial;w:number;h:number};
const passes=new WeakMap<T.WebGLRenderer,Pass>();
function passFor(r:T.WebGLRenderer):Pass{
 let P=passes.get(r);const sz=r.getDrawingBufferSize(new T.Vector2()),w=Math.max(2,Math.round(sz.x/2)),h=Math.max(2,Math.round(sz.y/2));
 if(!P){const mk=()=>new T.WebGLRenderTarget(w,h,{depthBuffer:true,format:T.RGBAFormat});
  const blur=new T.ShaderMaterial({uniforms:{src:{value:null},dir:{value:new T.Vector2()}},vertexShader:VQ,fragmentShader:BLUR,depthTest:false,depthWrite:false});
  const comp=new T.ShaderMaterial({uniforms:{mask:{value:null},blur:{value:null},color:{value:new T.Color()},strength:{value:1}},vertexShader:VQ,fragmentShader:COMP,transparent:true,depthTest:false,depthWrite:false,toneMapped:false});
  const quad=new T.Mesh(QUAD,blur);quad.frustumCulled=false;P={mask:mk(),a:mk(),b:mk(),quad,cam:new T.OrthographicCamera(-1,1,1,-1,0,1),blur,comp,w,h};passes.set(r,P);}
 if(P.w!==w||P.h!==h){for(const t of [P.mask,P.a,P.b])t.setSize(w,h);P.w=w;P.h=h;}
 return P;
}

/** Draw every active glow over the frame just rendered (call right after renderer.render). */
export function renderGlows(r:T.WebGLRenderer,cam:T.Camera,glows:(SilhouetteGlow|undefined|null)[]){
 const live=glows.filter((g):g is SilhouetteGlow=>Boolean(g?.active));if(!live.length)return;
 const P=passFor(r),prevRT=r.getRenderTarget(),prevAuto=r.autoClear,prevClear=r.getClearColor(new T.Color()),prevAlpha=r.getClearAlpha();
 try{for(const g of live)g._draw(r,cam,P);}finally{r.setRenderTarget(prevRT);r.autoClear=prevAuto;r.setClearColor(prevClear,prevAlpha);}
}

/** Meshes forming the silhouette: every visible filled mesh of the target (instanced / helper / glow parts skipped), capped.
    Meshes hidden only because they were merged into a static batch (batch.ts) still count — the batch draws them. */
function sources(target:T.Object3D):T.Mesh[]{
 target.updateMatrixWorld(true);const out:T.Mesh[]=[];
 target.traverse(o=>{if(out.length>=900)return;
  if(!(o instanceof T.Mesh)||o instanceof T.InstancedMesh||(!o.visible&&!(o.userData?.cableBatched||o.userData?.batched||o.userData?.rackBatched))||o.userData?.outline||o.userData?.glow)return;
  for(let p:T.Object3D|null=o.parent;p&&p!==target.parent;p=p.parent)if(!p.visible&&p!==target)return;
  const mat=(Array.isArray(o.material)?o.material[0]:o.material) as T.Material|undefined;if(!mat||mat.visible===false||(mat.transparent&&mat.opacity<.15&&!o.userData?.cableId))return; // a faded / ghost cable still glows when asked
  if(!o.geometry?.attributes?.position)return;out.push(o);});
 return out;
}

export function silhouetteGlow(colorHex:number,opts:GlowOpts={}):SilhouetteGlow{
 const base=opts.strength??1,color=new T.Color(colorHex),radius=opts.radius??12;
 const obj=new T.Group();obj.name='silhouette glow';obj.userData.glow=true;obj.visible=false;obj.raycast=()=>{};
 const maskScene=new T.Scene();maskScene.matrixWorldAutoUpdate=false;
 let target:T.Object3D|T.Object3D[]|undefined,key:string|undefined,lastLoop=-1e9,proxies:{src:T.Mesh;m:T.Mesh}[]=[],pulseFrom=-1,pulsing=false,strength=base;
 const clear=()=>{for(const p of proxies)maskScene.remove(p.m);proxies=[];};
 const build=(t:T.Object3D|T.Object3D[])=>{clear();for(const src of (Array.isArray(t)?t:[t]).flatMap(sources)){const m=new T.Mesh(src.geometry,WHITE);m.matrixAutoUpdate=false;m.matrixWorld.copy(src.matrixWorld);m.frustumCulled=false;maskScene.add(m);proxies.push({src,m});}};
 const api:SilhouetteGlow={obj,
  get target(){return Array.isArray(target)?target[0]:target;},get active(){return proxies.length>0&&strength>0;},
  set(t,k){
   if(Array.isArray(t)&&!t.length)t=undefined;
   const nk=t?(k??(Array.isArray(t)?t.map(o=>o.uuid).join(','):t.uuid)):undefined;
   if(!t){if(!target)return false;target=undefined;key=undefined;clear();pulsing=false;return true;}
   if(nk===key&&(t===target||Array.isArray(t)))return false;
   target=t;key=nk;build(t);obj.visible=proxies.length>0;strength=base;
   pulsing=Boolean(opts.pulse)&&!(opts.reduced?.()??false);pulseFrom=-1;return true;
  },
  sync(){if(!target)return;for(const o of Array.isArray(target)?target:[target])o.updateMatrixWorld(true);for(const p of proxies)p.m.matrixWorld.copy(p.src.matrixWorld);},
  tick(now){
   if(opts.loop&&target&&!(opts.reduced?.()??false)){if(pulseFrom<0)pulseFrom=now;if(now-lastLoop<66)return false;lastLoop=now;strength=base*(.62+.38*Math.cos((now-pulseFrom)/1000*Math.PI*2/1.6));return true;}
   if(!pulsing||!target)return false;if(pulseFrom<0)pulseFrom=now;const t=(now-pulseFrom)/1000;
   if(t>2.4||(opts.reduced?.()??false)){pulsing=false;strength=base;return true;}
   strength=base*(.72+.28*Math.cos(t*Math.PI*2/1.2));return true; // two gentle 1.2 s breaths, then steady
  },
  _draw(r,cam,P){
   // 1) mask: the object alone, flat white on black
   r.setRenderTarget(P.mask);r.setClearColor(0x000000,1);r.autoClear=true;r.render(maskScene,cam);
   // 2) separable blur (radius in CSS px → texels at half resolution)
   const px=r.getPixelRatio()*.5,step=Math.max(.6,radius*px/4);
   P.quad.material=P.blur;P.blur.uniforms.src.value=P.mask.texture;P.blur.uniforms.dir.value.set(step/P.w,0);r.setRenderTarget(P.a);r.render(P.quad,P.cam);
   P.blur.uniforms.src.value=P.a.texture;P.blur.uniforms.dir.value.set(0,step/P.h);r.setRenderTarget(P.b);r.render(P.quad,P.cam);
   // 3) composite over the frame
   P.quad.material=P.comp;P.comp.uniforms.mask.value=P.mask.texture;P.comp.uniforms.blur.value=P.b.texture;P.comp.uniforms.color.value.copy(color);P.comp.uniforms.strength.value=strength;
   r.setRenderTarget(null);r.autoClear=false;r.render(P.quad,P.cam);
  },
  dispose(){clear();obj.parent?.remove(obj);},
 };
 return api;
}
