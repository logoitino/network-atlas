/* v46 tactile micro-interactions for every 3D view (bench, racks, 360°): optics and cable plugs slide home with a short
   spring and a seated "click" glint; a fresh link negotiates on the port LED (amber → green at real timing); racked gear
   settles into its U with a soft spring. One global registry: scenes call tactileTick(ts) in their render loop and keep
   drawing only while it reports work — idle stays at 0 fps. Reduced motion: no travel, no glint; LED states still show. */
import * as T from 'three';
import {haloTexture} from './pbr.ts';
import {uiSound} from './sounds.ts';

type Tween={t0:number;dur:number;step:(f:number,el:number)=>void;end?:()=>void};
const tweens=new Set<Tween>();
const reduced=()=>typeof matchMedia!=='undefined'&&matchMedia('(prefers-reduced-motion: reduce)').matches;
const now=()=>typeof performance!=='undefined'?performance.now():Date.now();
let wake:(()=>void)[]=[];
/** Register a scene's "draw again" callback so a new tween can wake an idle (0 fps) scene. Returns the unregister function. */
const gone:(()=>void)[]=[];
/** Run `f` whenever the last 3D scene unmounts (state recorded while no scene is showing must not animate later). */
export function onAllScenesGone(f:()=>void){gone.push(f);}
export function onTactileWake(f:()=>void){wake.push(f);return ()=>{wake=wake.filter(x=>x!==f);/* a rebuilt scene re-registers at once: clear only when none came back */setTimeout(()=>{if(!wake.length)for(const g of gone)g();},1500);};}
function add(t:Tween){tweens.add(t);for(const f of wake)f();}

/** Under-damped "click" spring (one small overshoot, settles in ~260 ms): connector seating. */
const CLICK={stiffness:900,damping:39};
export function clickSpring(t:number):number{const w0=Math.sqrt(CLICK.stiffness),z=CLICK.damping/(2*w0);if(t<=0)return 0;const wd=w0*Math.sqrt(1-z*z);return 1-Math.exp(-z*w0*t)*(Math.cos(wd*t)+z*w0/wd*Math.sin(wd*t));}
/** Soft settle spring (~420 ms, tiny overshoot): racked gear sinking into its U. */
export function settleSpring(t:number):number{const w0=Math.sqrt(380),z=.82;if(t<=0)return 0;const wd=w0*Math.sqrt(1-z*z);return 1-Math.exp(-z*w0*t)*(Math.cos(wd*t)+z*w0/wd*Math.sin(wd*t));}

/** Advance every tween; true while anything still animates (the scene keeps rendering). */
export function tactileTick(ts=now()):boolean{
 for(const t of [...tweens]){const el=(ts-t.t0)/1000;if(el>=t.dur){t.step(1,t.dur);tweens.delete(t);t.end?.();}else t.step(Math.min(1,el/t.dur),el);}
 return tweens.size>0;
}
export const tactileActive=()=>tweens.size>0;
/** QA: what is animating right now */
export const tactileState=()=>[...tweens].map(t=>(t as Tween&{kind?:string}).kind??'?');

/** A plug (cable connector or bare optic) slides into its cage along the frame normal and clicks home, then a glint flashes. */
export function seatPlug(plug:T.Object3D,normal:T.Vector3,depth:number,kind:'cable'|'optic'){
 if(reduced()){uiSound('seat');return;}
 const base=plug.position.clone(),n=normal.clone().normalize(),travel=depth;
 const tw:Tween&{kind?:string}={t0:now(),dur:.32,step:(_f,el)=>{plug.position.copy(base).addScaledVector(n,travel*(1-clickSpring(el)));},end:()=>{plug.position.copy(base);uiSound('seat');glint(plug,n,depth);}};tw.kind=`seat-${kind}`;add(tw);
}
/** Seated "click" glint: a quick additive flash at the connector face. */
function glint(plug:T.Object3D,n:T.Vector3,size:number){
 const tex=haloTexture();if(!tex||!plug.parent)return;const sp=new T.Sprite(new T.SpriteMaterial({map:tex,color:0xffffff,transparent:true,blending:T.AdditiveBlending,depthWrite:false,toneMapped:false}));
 const box=new T.Box3().setFromObject(plug);const c=box.getCenter(new T.Vector3());plug.parent.worldToLocal(c);sp.position.copy(c).addScaledVector(n,size*.2);sp.raycast=()=>{};sp.renderOrder=40;sp.name='seat glint';plug.parent.add(sp);
 const s0=Math.max(size*2.2,1e-4),tw:Tween&{kind?:string}={t0:now(),dur:.24,step:f=>{const k=f<.25?f/.25:1-(f-.25)/.75;sp.scale.setScalar(s0*(.6+.8*f));(sp.material as T.SpriteMaterial).opacity=k;},end:()=>{sp.removeFromParent();(sp.material as T.SpriteMaterial).dispose();}};tw.kind='glint';add(tw);
}
/** Link negotiation on a port's LEDs: amber blinking for `ms` (auto-negotiation / training), then the real link colour + chime. */
export function negotiate(leds:T.Mesh[],amber:T.Material,ms:number,finish:()=>void){
 if(!leds.length){finish();return;}
 for(const m of leds){m.userData.negotiating=true;m.material=amber;m.visible=true;}
 const tw:Tween&{kind?:string}={t0:now(),dur:ms/1000,step:(_f,el)=>{const on=reduced()||Math.floor(el*4)%2===0;for(const m of leds)m.visible=on;},end:()=>{for(const m of leds)delete m.userData.negotiating;finish();uiSound('link');}};tw.kind='negotiate';add(tw);
}
/** Real link-up timing (ms) by medium: 1000BASE-T auto-negotiation + master/slave ≈ 2.5–3 s, 10GBASE-T ≈ 3 s,
    optical / DAC link training ≈ 0.8–1.2 s. */
export function negotiationMs(cable:string|undefined,speedMbps?:number):number{
 const c=String(cable??'');if(/dac|aoc|aec|twinax/i.test(c))return 800;if(/om\d|os2|mpo|lc|sc|fiber/i.test(c))return 1100;if(/cat|rj|ethernet/i.test(c))return (speedMbps??1000)>=10000?3000:2600;return 1500;
}
/** Racked gear sinks into its U with a soft spring (from `drop` above). */
export function settleInto(obj:T.Object3D,drop:number){
 if(reduced())return;const y=obj.position.y;obj.position.y=y+drop;
 const tw:Tween&{kind?:string}={t0:now(),dur:.5,step:(_f,el)=>{obj.position.y=y+drop*(1-settleSpring(el));},end:()=>{obj.position.y=y;}};tw.kind='settle';add(tw);
}
/** Stop every tween at once (scene teardown / tests). */
export function tactileClear(){for(const t of [...tweens]){t.step(1,t.dur);t.end?.();}tweens.clear();}
