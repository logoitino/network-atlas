/* Settings ▸ Appearance */
import {THEME_CHOICES,setTheme,useThemeChoice} from './theme.ts';
import './theme-setting.css';
export function ThemeSetting(){
 const now=useThemeChoice();
 return <div className="theme-pick" role="radiogroup" aria-label="Appearance">{THEME_CHOICES.map(c=><button key={c.id} type="button" role="radio" aria-checked={now===c.id} onClick={()=>setTheme(c.id)}><i className={`theme-dot is-${c.id}`} aria-hidden="true"/>{c.label}</button>)}</div>;
}
