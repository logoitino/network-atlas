/* v36: 2D map camera maths — letterboxed viewBox ↔ screen, cursor-anchored zoom, wheel/pinch intent, and the
   compositor transform that paints a live camera over the last committed render (no React work during gestures). */
export type Cam={x:number;y:number;zoom:number};
export type Box={W:number;H:number;baseW:number;baseH:number};

/** viewBox (x, y, baseW/zoom × baseH/zoom) letterboxed into a W×H element: scale k and offsets (ox, oy). */
export function letterbox(c:Cam,b:Box){const vw=b.baseW/c.zoom,vh=b.baseH/c.zoom,k=Math.min(b.W/vw,b.H/vh)||1;return {k,ox:(b.W-vw*k)/2,oy:(b.H-vh*k)/2,vw,vh};}
/** screen (element-local px) → map coordinates */
export function toMap(c:Cam,b:Box,px:number,py:number):[number,number]{const l=letterbox(c,b);return [c.x+(px-l.ox)/l.k,c.y+(py-l.oy)/l.k];}
/** zoom by f keeping the map point under (px, py) fixed on screen */
export function zoomAt(c:Cam,b:Box,f:number,px:number,py:number,min:number,max:number):Cam{
 const [mx,my]=toMap(c,b,px,py),zoom=Math.max(min,Math.min(max,c.zoom*f));if(zoom===c.zoom)return c;
 const n={x:0,y:0,zoom},l=letterbox(n,b);return {zoom,x:mx-(px-l.ox)/l.k,y:my-(py-l.oy)/l.k};
}
/** pan by a screen-pixel delta */
export function panBy(c:Cam,b:Box,dxPx:number,dyPx:number):Cam{const {k}=letterbox(c,b);return {...c,x:c.x+dxPx/k,y:c.y+dyPx/k};}
/** CSS transform (origin 0 0, element-local px) that shows camera `live` using the pixels rendered for camera `base` */
export function liveTransform(base:Cam,live:Cam,b:Box):{s:number;tx:number;ty:number}{
 const L0=letterbox(base,b),L1=letterbox(live,b),s=L1.k/L0.k;
 return {s,tx:L1.ox-s*L0.ox+(base.x-live.x)*L1.k,ty:L1.oy-s*L0.oy+(base.y-live.y)*L1.k};
}
export const sameCam=(a:Cam,b:Cam)=>Math.abs(a.x-b.x)<.01&&Math.abs(a.y-b.y)<.01&&Math.abs(a.zoom-b.zoom)<1e-5;

/** What a wheel event means on the map. Pinch (ctrl+wheel, how browsers report trackpad pinch) and mouse-wheel notches zoom,
    proportionally to the delta; two-finger trackpad scrolls (small pixel deltas, or any sideways motion) pan. */
export type WheelIntent={kind:'zoom';f:number}|{kind:'pan';dx:number;dy:number};
export function wheelIntent(e:{deltaX:number;deltaY:number;deltaMode:number;ctrlKey:boolean;metaKey?:boolean},pageH=800,wheelPans=false):WheelIntent{
 const unit=e.deltaMode===1?16:e.deltaMode===2?pageH:1,dx=e.deltaX*unit,dy=e.deltaY*unit;
 if(e.ctrlKey||e.metaKey){return {kind:'zoom',f:clampF(Math.exp(-dy*0.01))};}
 const sideways=Math.abs(dx)>Math.abs(dy);
 const trackpad=e.deltaMode===0&&Math.abs(dy)<50&&(dx!==0||!Number.isInteger(dy)||Math.abs(dy)<16);
 if(sideways||trackpad||wheelPans)return {kind:'pan',dx,dy};
 return {kind:'zoom',f:clampF(Math.exp(-dy*0.0015))};
}
const clampF=(f:number)=>Math.max(.5,Math.min(2,f));

/** zoom tier with hysteresis: a tier changes only once the scale is clearly past its threshold */
export function tierOf(k:number,prev:number|undefined,cuts:number[],h=.06):number{
 let t=0;for(const c of cuts)if(k>=c)t++;
 if(prev===undefined||prev===t)return t;
 // moving up needs k ≥ cut·(1+h); moving down needs k < cut·(1−h)
 if(t>prev)return k>=cuts[t-1]*(1+h)?t:prev;
 return k<cuts[prev-1]*(1-h)?t:prev;
}
/** geometric bucket of a scale (for counter-scaled label sizes): ~9 % steps */
export const scaleBucket=(k:number)=>Math.pow(2,Math.round(Math.log2(Math.max(1e-3,k))*8)/8);

/** v36.2: is a map camera gesture in progress (wheel / pinch / pan / glide)? Timers and background results that would cause
    a React commit check this and wait (or skip a tick) so nothing re-renders while the camera layer moves. */
let gestureOn=false;const idleQ:(()=>void)[]=[];
export const gestureActive=()=>gestureOn;
export function setGestureActive(v:boolean){if(gestureOn===v)return;gestureOn=v;if(!v){const q=idleQ.splice(0);for(const f of q)f();}}
/** run now, or right after the current gesture settles */
export function whenIdle(f:()=>void){if(gestureOn)idleQ.push(f);else f();}
