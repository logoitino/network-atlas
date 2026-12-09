/* v49: highlight tokens for the 3D views, read from UX's Settings ▸ Highlights CSS custom properties on :root (src/ui/highlightTokens.ts) (--hl-selected,
   --hl-hover, --hl-multi, --hl-guide, --hl-problem, --hl-path, --hl-thickness [px], --hl-fill-opacity, --hl-hover-opacity).
   Re-read whenever a highlight is built, so a settings change applies to the next selection without a rebuild. */
import * as T from 'three';

export type HlTokens={selected:T.Color;hover:T.Color;multi:T.Color;guide:T.Color;problem:T.Color;path:T.Color;thicknessPx:number;fill:number;hoverFill:number;strokeOpacity:number;
 /** Settings ▸ Highlights port style (UX's highlightTokens: data-hl-port on <html>) */portStyle:'fill'|'outline'|'both'};
const DEF={selected:'#2563eb',hover:'#60a5fa',multi:'#7c3aed',guide:'#e08e00',problem:'#dc2626',path:'#0ea56b'};
export function hlTokens():HlTokens{
 const cs=typeof document!=='undefined'?getComputedStyle(document.documentElement):undefined;
 const v=(k:string)=>cs?.getPropertyValue(`--hl-${k}`).trim()||'';
 const col=(k:keyof typeof DEF)=>{const c=new T.Color();try{c.setStyle(v(k)||DEF[k]);}catch{c.setStyle(DEF[k]);}return c;};
 const num=(k:string,d:number)=>{const n=parseFloat(v(k));return Number.isFinite(n)?n:d;};
 const ps=typeof document!=='undefined'?document.documentElement.dataset.hlPort:undefined;
 return {portStyle:ps==='fill'||ps==='outline'?ps:'both',strokeOpacity:num('stroke-opacity',1),selected:col('selected'),hover:col('hover'),multi:col('multi'),guide:col('guide'),problem:col('problem'),path:col('path'),thicknessPx:Math.min(6,Math.max(1,num('thickness',2))),fill:num('fill-opacity',.35),hoverFill:num('hover-opacity',.16)};
}
