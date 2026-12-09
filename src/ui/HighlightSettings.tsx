/* v49 Settings ▸ Highlights: thickness, transparency, port style, glow and colour theme for every highlight in the app
   (2D map, ports, 3D, the city). Live preview; changes apply immediately and persist; Reset restores the defaults. */
import {useEffect,useState} from 'react';
import {applyHighlight,loadHighlight,HL_DEFAULTS,HL_THEMES,HL_ROLE_LABEL,type HlSettings,type HlRole} from './highlightTokens';
import './highlight.css';

export function HighlightSettings({onClose}:{onClose:()=>void}){
 const [s,setS]=useState<HlSettings>(loadHighlight);
 useEffect(()=>{applyHighlight(s);},[s]);
 useEffect(()=>{const k=(e:KeyboardEvent)=>{if(e.key==='Escape'){e.stopPropagation();onClose();}};window.addEventListener('keydown',k,true);return ()=>window.removeEventListener('keydown',k,true);},[onClose]);
 const set=(p:Partial<HlSettings>)=>setS(x=>({...x,...p}));
 const pal=HL_THEMES[s.theme];
 return <div className="hl-scrim" onPointerDown={e=>{if(e.target===e.currentTarget)onClose();}}>
  <section className="hl-panel" role="dialog" aria-modal="true" aria-label="Highlights">
   <header><h2>Highlights</h2><button type="button" className="hl-x" aria-label="Close" onClick={onClose}>×</button></header>
   <div className="hl-body">
    <div className="hl-form">
     <label><span>Thickness <output>{s.thickness} px</output></span><input type="range" min={1} max={6} step={1} value={s.thickness} aria-label="Highlight thickness" onChange={e=>set({thickness:+e.target.value})}/></label>
     <label><span>Fill transparency <output>{s.fillOpacity} %</output></span><input type="range" min={20} max={100} step={5} value={s.fillOpacity} aria-label="Highlight fill opacity" onChange={e=>set({fillOpacity:+e.target.value})}/></label>
     <label><span>Outline opacity <output>{s.strokeOpacity} %</output></span><input type="range" min={20} max={100} step={5} value={s.strokeOpacity} aria-label="Highlight outline opacity" onChange={e=>set({strokeOpacity:+e.target.value})}/></label>
     <fieldset><legend>Ports</legend>{([['both','Fill + outline'],['fill','Translucent fill'],['outline','Outline only']] as const).map(([v,l])=><label key={v} className="hl-radio"><input type="radio" name="hl-port" checked={s.portStyle===v} onChange={()=>set({portStyle:v})}/>{l}</label>)}</fieldset>
     <label className="hl-check"><input type="checkbox" checked={s.glow} onChange={e=>set({glow:e.target.checked})}/>Soft glow</label>
     <label><span>Colours</span><select aria-label="Highlight colours" value={s.theme} onChange={e=>set({theme:e.target.value as HlSettings['theme']})}><option value="default">Default</option><option value="high-contrast">High contrast</option><option value="cb-safe">Colour-blind safe</option></select></label>
    </div>
    <figure className="hl-preview" aria-label="Preview">
     <svg viewBox="0 0 240 120" role="img" aria-label="Highlight preview: a selected switch, a selected port and a selected cable">
      <path d="M40 92 C 90 120, 150 120, 200 92" className="hl-prev-cable"/><path d="M40 92 C 90 120, 150 120, 200 92" className="cable-halo"/>
      <g><rect x="18" y="20" width="204" height="40" rx="4" fill="#2b3237" stroke="#555e64"/>{Array.from({length:12},(_,i)=><rect key={i} x={30+i*15} y={32} width={10} height={9} rx="1" fill="#0f1416"/>)}
       <rect x="18" y="20" width="204" height="40" rx="4" className="fp-selected"/><rect x={30} y={32} width={10} height={9} rx="1" className="hl-prev-port"/></g>
     </svg>
     <figcaption><ul className="hl-legend">{(Object.keys(HL_ROLE_LABEL) as HlRole[]).map(r=><li key={r}><i style={{background:pal[r]}}/>{HL_ROLE_LABEL[r]}</li>)}</ul></figcaption>
    </figure>
   </div>
   <footer><button type="button" onClick={()=>setS({...HL_DEFAULTS})}>Reset to defaults</button><button type="button" className="primary" onClick={onClose}>Done</button></footer>
  </section>
 </div>;
}
