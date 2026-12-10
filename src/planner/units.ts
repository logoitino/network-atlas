/* v52: measurement units for planner text. Values stay metric (m²) everywhere; only what a person reads switches.
   US readers (browser region US/LR/MM, or a saved `atlas.units` = 'us') see square feet; everyone else, and node
   (tests, exports), sees m². */
export type UnitSystem='metric'|'us';
export const M2_TO_FT2=10.7639;
const US_REGIONS=new Set(['US','LR','MM']);
export function unitSystem():UnitSystem{
 if(typeof window==='undefined')return 'metric';
 try{const s=window.localStorage?.getItem('atlas.units');if(s==='metric'||s==='us')return s;}catch{/* private mode */}
 try{const lang=window.navigator?.language||'';if(!lang)return 'metric';
  const L=(Intl as unknown as {Locale?:new(t:string)=>{maximize():{region?:string}}}).Locale;
  const region=L?new L(lang).maximize().region:lang.split('-')[1]?.toUpperCase();
  return region&&US_REGIONS.has(region)?'us':'metric';}catch{return 'metric';}
}
/** "320 m²" or "3,444 ft²" for an area given in m². */
export function areaText(m2:number,u:UnitSystem=unitSystem()):string{
 return u==='us'?`${Math.round(m2*M2_TO_FT2).toLocaleString('en-US')} ft²`:`${Math.round(m2).toLocaleString('en-US')} m²`;
}
