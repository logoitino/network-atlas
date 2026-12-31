/* Settings ▸ Appearance */
import {useState} from 'react';
import {THEME_CHOICES,canRemember,setTheme,useThemeChoice} from './theme.ts';
import './theme-setting.css';
export function ThemeSetting(){
 const now=useThemeChoice(),[kept]=useState(canRemember);
 return <><div className="theme-pick" role="radiogroup" aria-label="Appearance">{THEME_CHOICES.map(c=><button key={c.id} type="button" role="radio" aria-checked={now===c.id} onClick={()=>setTheme(c.id)}><i className={`theme-dot is-${c.id}`} aria-hidden="true"/>{c.label}</button>)}</div><p className="fine">{kept?'Exports and printed pages stay on white paper.':'This page is not allowed to save settings, so it opens in light each time. Exports and printed pages stay on white paper.'}</p></>;
}
