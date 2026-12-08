/* v41: 3D cable display setting (View ▸ 3D cables and the 3D toolbar), persisted per browser.
   real   — true-scale outside diameters (cableMech: Cat6 ≈ 6 mm, duplex fibre ≈ 3 mm, DAC ≈ 5–7 mm, power ≈ 7.5 mm)
   slim   — default: 40 % of the real diameter, still colour-coded
   ghost  — every run translucent (≈ 25 %); the hovered / selected cable and the cables of the hovered / selected device opaque
   indicators — no runs: a short coloured boot in each plugged port with a link-state dot; a thin dashed run on hover / select */
import {useSyncExternalStore} from 'react';

export type Cable3dMode='real'|'slim'|'ghost'|'indicators';
export const CABLE3D_MODES:{mode:Cable3dMode;label:string;hint:string}[]=[
 {mode:'real',label:'Real',hint:'True-scale cable diameters'},
 {mode:'slim',label:'Slim',hint:'Thin, colour-coded runs (default)'},
 {mode:'ghost',label:'Ghost',hint:'Translucent runs; the focused device’s cables stay solid'},
 {mode:'indicators',label:'Indicators',hint:'No runs: a boot and link dot in each plugged port'},
];
const KEY='network-atlas-3d-cables';
const valid=(v:unknown):v is Cable3dMode=>v==='real'||v==='slim'||v==='ghost'||v==='indicators';
let mode:Cable3dMode=(()=>{try{const v=localStorage.getItem(KEY);return valid(v)?v:'slim';}catch{return 'slim';}})();
const subs=new Set<()=>void>();
export const cable3dMode=():Cable3dMode=>mode;
export function setCable3dMode(m:Cable3dMode){if(!valid(m)||m===mode)return;mode=m;try{localStorage.setItem(KEY,m);}catch{/* private mode */}for(const f of subs)f();}
export function subscribeCable3d(f:()=>void){subs.add(f);return()=>{subs.delete(f);};}
export const useCable3dMode=()=>useSyncExternalStore(subscribeCable3d,cable3dMode,cable3dMode);
/** Tube radius scale for a mode, relative to the true outside radius. */
export const cable3dScale=(m:Cable3dMode)=>m==='slim'?.4:m==='ghost'?.55:1;
