/* Studio lighting shared by every 3D view: ACES filmic tone mapping, a room environment for true metal/plastic
   reflections, a warm key with soft shadows, a cool fill and a rim light that separates chassis silhouettes from the
   backdrop — so real chassis colours (Cisco charcoal, Arista grey, UniFi white, NVIDIA black/green) read true. */
import * as T from 'three';
import {studioEnvironment} from './graphics/studioEnv';

export type Studio={key:T.DirectionalLight;fill:T.DirectionalLight;rim:T.DirectionalLight;hemi:T.HemisphereLight;shadows:boolean;dispose:()=>void};

/** Software rasterisers (SwiftShader / llvmpipe) get no shadow maps: blob contact shadows stay instead. */
export function softwareGL(renderer:T.WebGLRenderer):boolean{
 try{const gl=renderer.getContext(),ext=gl.getExtension('WEBGL_debug_renderer_info');const name=String(ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER));return /swiftshader|llvmpipe|software/i.test(name);}catch{return true;}
}

export function applyStudio(scene:T.Scene,renderer:T.WebGLRenderer,o:{span:number;exposure?:number;env?:number;shadows?:boolean;target?:T.Vector3}={span:4}):Studio{
 renderer.outputColorSpace=T.SRGBColorSpace;renderer.toneMapping=T.ACESFilmicToneMapping;renderer.toneMappingExposure=o.exposure??1.0;
 const env=studioEnvironment(renderer); // v45: procedural softbox studio (PMREM, cached per renderer, no assets)
 scene.environment=env;(scene as T.Scene&{environmentIntensity?:number}).environmentIntensity=o.env??.9;
 const shadows=o.shadows??!softwareGL(renderer);
 renderer.shadowMap.enabled=shadows;renderer.shadowMap.type=T.PCFSoftShadowMap;
 const s=o.span,t=o.target??new T.Vector3();
 const hemi=new T.HemisphereLight(0xf4f7fa,0x9aa3a8,.85);
 // key: ~5600 K, high front-right; fill: cool, low front-left; rim: behind and above for edge separation
 const key=new T.DirectionalLight(0xfff4e6,2.1),fill=new T.DirectionalLight(0xdbe8ff,.95),rim=new T.DirectionalLight(0xffffff,1.1),back=new T.DirectionalLight(0xe8eef4,.8);
 key.position.set(t.x+s*.6,t.y+s*1.2,t.z+s*.9);fill.position.set(t.x-s*.9,t.y+s*.45,t.z+s*.6);rim.position.set(t.x-s*.2,t.y+s*.9,t.z-s*1.2);back.position.set(t.x+s*.5,t.y+s*.35,t.z-s*1.1); /* v45 QA: low rear fill so rear panels never crush to black */
 for(const l of [key,fill,rim,back])l.target.position.copy(t);
 key.castShadow=shadows;key.shadow.mapSize.set(2048,2048);key.shadow.radius=4;key.shadow.bias=-.0003;key.shadow.normalBias=.02;
 Object.assign(key.shadow.camera,{left:-s,right:s,top:s,bottom:-s,near:.1,far:s*5});
 for(const n of [hemi,key,fill,rim,back]){n.userData.studio=true;scene.add(n);}scene.add(key.target,fill.target,rim.target,back.target);
 return {key,fill,rim,hemi,shadows,dispose:()=>{if(scene.environment===env)scene.environment=null;}};
}
/** Let every mesh under root cast and receive shadows (only matters when the studio has shadows on). */
export function shadowCasting(root:T.Object3D){root.traverse(o=>{if(o instanceof T.Mesh){o.castShadow=true;o.receiveShadow=true;}});}
