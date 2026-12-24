/* Who fits the transceivers when a cable goes in: the app (Automatic) or the learner (Manual: module first, then cable).
   One setting for every place a cable can be plugged (map, 3D, diagram, tray, guides). "Automatic cable" and Quick link
   say what they do, so they stay automatic in both modes. */
export type FitMode='auto'|'manual';
const KEY='atlas.fitMode';
const read=():FitMode=>{try{return localStorage.getItem(KEY)==='manual'?'manual':'auto';}catch{return 'auto';}};
let mode:FitMode=read();
const subs=new Set<()=>void>();
export const getFitMode=():FitMode=>mode;
export function setFitMode(m:FitMode):void{if(m===mode)return;mode=m;try{localStorage.setItem(KEY,m);}catch{/* private mode: lasts for this visit */}for(const f of subs)f();}
export const subscribeFitMode=(f:()=>void)=>{subs.add(f);return()=>{subs.delete(f);};};
export const FIT_MODE_TEXT:Record<FitMode,{label:string;hint:string}>={
 auto:{label:'Automatic',hint:'Plug a cable and the right modules are fitted for you.'},
 manual:{label:'Manual',hint:'You fit the module first, then the cable, like on real gear.'},
};
