/* The look: light (default), dark, or the same as the computer. The colours come from the build (scripts/darkTheme.mjs); this keeps the choice.
   index.html reads the same key before the first paint, so a dark page never flashes white.
   The mark is data-look, not data-theme: the page that hosts the live app (Meta Artifacts) writes data-theme itself, from the reader's own
   setting, and would switch people to dark who never asked. */
import {useSyncExternalStore} from 'react';

export type ThemeChoice='light'|'dark'|'auto';
export const THEME_KEY='atlas.theme';
export const THEME_CHOICES:readonly {id:ThemeChoice;label:string}[]=[{id:'light',label:'Light'},{id:'dark',label:'Dark'},{id:'auto',label:'Same as my computer'}];
const mq=()=>{try{return typeof matchMedia==='function'?matchMedia('(prefers-color-scheme: dark)'):undefined;}catch{return undefined;}};
let choice:ThemeChoice=read();
function read():ThemeChoice{try{const v=localStorage.getItem(THEME_KEY);return v==='dark'||v==='auto'?v:'light';}catch{return 'light';/* storage blocked: the choice lasts until the page closes */}}
const listeners=new Set<()=>void>();
/** false where the browser blocks storage (the live app's frame): the choice then lasts until the page closes */
export const canRemember=():boolean=>{try{localStorage.setItem('atlas.try','1');localStorage.removeItem('atlas.try');return true;}catch{return false;}};
export const themeChoice=():ThemeChoice=>choice;
export const isDark=():boolean=>choice==='dark'||choice==='auto'&&Boolean(mq()?.matches);
function apply():void{if(typeof document!=='undefined'){document.documentElement.dataset.look=isDark()?'dark':'light';}for(const f of listeners)f();}
export function setTheme(v:ThemeChoice):void{choice=v;try{localStorage.setItem(THEME_KEY,v);}catch{/* storage blocked */}apply();}
/** called once at start: follow the computer while "Same as my computer" is chosen, and another tab's choice */
export function initTheme():void{apply();mq()?.addEventListener?.('change',()=>{if(choice==='auto')apply();});if(typeof window!=='undefined')window.addEventListener('storage',e=>{if(e.key===THEME_KEY){choice=read();apply();}});}
const subscribe=(f:()=>void)=>{listeners.add(f);return()=>{listeners.delete(f);};};
export const onTheme=subscribe;
export const useDark=():boolean=>useSyncExternalStore(subscribe,isDark,()=>false);
export const useThemeChoice=():ThemeChoice=>useSyncExternalStore(subscribe,themeChoice,()=>'light' as const);

/** A drawing's colour that is data (a room kind, a site kind): the light colour with its dark partner. Same names as the build makes. */
export const paper=(hex:string,role:'bg'|'ln'|'fg'='bg'):string=>/^#[0-9a-f]{3,8}$/i.test(hex)?`var(--d-${role}-${hex.slice(1).toLowerCase()},${hex})`:hex;
/** Drawings that leave the app (SVG, PNG, print packages) are always on white paper: the names go, the light colours stay. */
export const plainColours=(s:string):string=>{for(let t;(t=s.replace(/var\(--d-[a-z0-9_-]+,\s*((?:[^()]|\([^()]*\))*)\)/g,'$1'))!==s;)s=t;return s;};
