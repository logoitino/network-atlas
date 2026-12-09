/* v49 — ONE highlight system for the app.
   Tokens (CSS custom properties on :root) drive every highlight: 2D map selection / hover / multi-select / guide targets /
   problems / tour pulses / traced paths, the world city (world agent's --atlas-hl-* contract) and the 3D/faceplate ports
   (hardware). Settings ▸ Highlights edits them live and persists them.

   Token names (share with hardware / world):
     --hl-thickness    stroke thickness in px (1–6, default 2)
     --hl-fill-opacity translucent fill opacity (0.2–1, default .35)   --hl-hover-opacity  half of it, for hover
     --hl-stroke-opacity stroke opacity (default 1)
     --hl-selected     selected (blue)            --hl-hover    hover (lighter blue, drawn thinner)
     --hl-multi        multi-select (indigo)      --hl-guide    guide / target (green)
     --hl-problem      problem (red)              --hl-warn     warning (amber)
     --hl-tour         tour pulse (teal)          --hl-path     path / trace (violet)
     --hl-glow         a drop-shadow filter when glow is on, else none
     --hl-port-fill    1 when ports get the translucent fill, else 0
     --hl-port-stroke  1 when ports get the outline, else 0
   World contract (set from the same settings): --atlas-hl-color (hover), --atlas-hl-color-select, --atlas-hl-color-wan,
   --atlas-hl-width (1–4 multiplier), --atlas-hl-opacity (0.15–1); JSON in localStorage 'atlas.highlight'; event
   'atlas-highlight-change' after every change. */

export type HlTheme='default'|'high-contrast'|'cb-safe';
export type HlPortStyle='fill'|'outline'|'both';
export type HlSettings={thickness:number;fillOpacity:number;strokeOpacity:number;portStyle:HlPortStyle;glow:boolean;theme:HlTheme};
export const HL_DEFAULTS:HlSettings={thickness:2,fillOpacity:35,strokeOpacity:100,portStyle:'both',glow:false,theme:'default'};
export type HlRole='select'|'hover'|'multi'|'guide'|'problem'|'warn'|'tour'|'path'|'wan';
/** One semantic palette per theme. cb-safe = Okabe–Ito (distinguishable with the common colour-vision deficiencies). */
export const HL_THEMES:Record<HlTheme,Record<HlRole,string>>={
 default:{select:'#2563eb',hover:'#60a5fa',multi:'#4f46e5',guide:'#16a34a',problem:'#dc2626',warn:'#d97706',tour:'#0d9488',path:'#7c3aed',wan:'#0891b2'},
 'high-contrast':{select:'#0033cc',hover:'#0066ff',multi:'#3300aa',guide:'#006600',problem:'#cc0000',warn:'#b35900',tour:'#006666',path:'#660099',wan:'#004466'},
 'cb-safe':{select:'#0072B2',hover:'#56B4E9',multi:'#332288',guide:'#009E73',problem:'#D55E00',warn:'#E69F00',tour:'#44AA99',path:'#CC79A7',wan:'#117733'},
};
export const HL_ROLE_LABEL:Record<HlRole,string>={select:'Selected',hover:'Hover',multi:'Multi-select',guide:'Guide / target',problem:'Problem',warn:'Warning',tour:'Tour stop',path:'Path / trace',wan:'WAN link'};
const KEY='atlas.hl';
const clamp=(v:number,a:number,b:number)=>Math.max(a,Math.min(b,v));
export function loadHighlight():HlSettings{try{const j=JSON.parse(localStorage.getItem(KEY)??'null');if(!j||typeof j!=='object')return {...HL_DEFAULTS};
 return {thickness:clamp(Number(j.thickness)||HL_DEFAULTS.thickness,1,6),fillOpacity:clamp(Number(j.fillOpacity)||HL_DEFAULTS.fillOpacity,20,100),strokeOpacity:clamp(Number(j.strokeOpacity)||HL_DEFAULTS.strokeOpacity,20,100),
  portStyle:(['fill','outline','both'] as const).includes(j.portStyle)?j.portStyle:HL_DEFAULTS.portStyle,glow:Boolean(j.glow),theme:(['default','high-contrast','cb-safe'] as const).includes(j.theme)?j.theme:HL_DEFAULTS.theme};}catch{return {...HL_DEFAULTS};}}
/** Write every token for these settings (and the world's contract), persist, and tell listeners. */
export function applyHighlight(s:HlSettings,persist=true){
 if(typeof document==='undefined')return;const r=document.documentElement.style,pal=HL_THEMES[s.theme];
 r.setProperty('--hl-thickness',`${s.thickness}px`);r.setProperty('--hl-fill-opacity',String(s.fillOpacity/100));r.setProperty('--hl-hover-opacity',String(+(s.fillOpacity/200).toFixed(3)));r.setProperty('--hl-stroke-opacity',String(s.strokeOpacity/100));
 for(const [k,v] of Object.entries(pal))r.setProperty(`--hl-${k==='select'?'selected':k}`,v);
 r.setProperty('--hl-glow',s.glow?`drop-shadow(0 0 ${2+s.thickness}px ${pal.select})`:'none');
 r.setProperty('--hl-port-fill',s.portStyle==='outline'?'0':'1');r.setProperty('--hl-port-stroke',s.portStyle==='fill'?'0':'1');
 // the world city's contract
 const mult=+(1+(s.thickness-1)*.6).toFixed(2);
 r.setProperty('--atlas-hl-color',pal.hover);r.setProperty('--atlas-hl-color-select',pal.select);r.setProperty('--atlas-hl-color-wan',pal.wan);
 r.setProperty('--atlas-hl-width',String(clamp(mult,1,4)));r.setProperty('--atlas-hl-opacity',String(clamp(s.fillOpacity/100,.15,1)));
 document.documentElement.dataset.hlTheme=s.theme;document.documentElement.dataset.hlPort=s.portStyle;
 if(persist){try{localStorage.setItem(KEY,JSON.stringify(s));localStorage.setItem('atlas.highlight',JSON.stringify({color:pal.hover,selectColor:pal.select,wanColor:pal.wan,width:clamp(mult,1,4),opacity:clamp(s.fillOpacity/100,.15,1)}));}catch{/* private mode */}}
 try{window.dispatchEvent(new Event('atlas-highlight-change'));}catch{/* no window */}
}
/** Apply the saved settings once at start-up. */
export function initHighlight(){applyHighlight(loadHighlight(),false);}

/* ── Colour by VLAN / subnet / VRF: one colour-blind-safe palette with a dash pattern as a second cue ── */
export const SEG_PALETTE=['#0072B2','#E69F00','#009E73','#CC79A7','#D55E00','#56B4E9','#332288','#117733','#882255','#999933','#44AA99','#AA4499'];
export const SEG_DASH=['','8 3','2 3','10 3 2 3','5 5','1 3','12 4','4 2 1 2'];
/** A stable colour + dash for the n-th distinct segment value (index in a sorted list), so the legend and the map agree. */
export const segStyle=(i:number)=>({color:SEG_PALETTE[i%SEG_PALETTE.length],dash:SEG_DASH[Math.floor(i/SEG_PALETTE.length)%SEG_DASH.length]||undefined});
