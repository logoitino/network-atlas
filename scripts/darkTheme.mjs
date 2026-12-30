/* Dark mode for every stylesheet, made at build time.
   The source keeps its plain light colours. The build writes each one as `var(--d-…, <the same light colour>)`, and only
   `:root[data-look=dark]` gives those names a value. So in the light look every name is undefined, the fallback is used, and nothing can change;
   in the dark look each colour gets a partner chosen by its job (surface, line, words). A colour added later gets one too, by itself.
   Where the automatic partner is wrong, write a rule for `[data-look=dark]` in src/ui/dark.css (that file is left alone), or put the
   comment `dark: keep` inside the rule. Checked by tests/dark-theme.test.ts and, on every screen, tests/readable-text.py with ATLAS_THEME=dark. */

import {globSync,readFileSync} from 'node:fs';
const hex2=(v)=>Math.max(0,Math.min(255,Math.round(v))).toString(16).padStart(2,'0');
const lin=v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;},gam=v=>255*(v<=.0031308?12.92*v:1.055*Math.max(0,v)**(1/2.4)-.055);
/** '#rgb', '#rrggbb', '#rrggbbaa', 'rgb()', 'rgba()', 'white', 'black' → [r,g,b,a]; undefined for anything else */
export function parse(s){
 s=s.trim().toLowerCase();if(s==='white')return[255,255,255,1];if(s==='black')return[0,0,0,1];
 let m=/^#([0-9a-f]{3,8})$/.exec(s);if(m){let h=m[1];if(h.length===3||h.length===4)h=[...h].map(c=>c+c).join('');if(h.length!==6&&h.length!==8)return;const n=[0,2,4].map(i=>parseInt(h.slice(i,i+2),16));return[...n,h.length===8?parseInt(h.slice(6),16)/255:1];}
 m=/^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)\s*(?:[,/]\s*([\d.]+%?))?\s*\)$/.exec(s);if(m)return[+m[1],+m[2],+m[3],m[4]===undefined?1:m[4].endsWith('%')?parseFloat(m[4])/100:+m[4]];
}
export function toLch([r,g,b]){const R=lin(r),G=lin(g),B=lin(b),l=Math.cbrt(.4122214708*R+.5363325363*G+.0514459929*B),m=Math.cbrt(.2119034982*R+.6806995451*G+.1073969566*B),s=Math.cbrt(.0883024619*R+.2817188376*G+.6299787005*B);
 const L=.2104542553*l+.793617785*m-.0040720468*s,a=1.9779984951*l-2.428592205*m+.4505937099*s,q=.0259040371*l+.7827717662*m-.808675766*s;return[L,Math.hypot(a,q),Math.atan2(q,a)];}
function raw(L,C,h){const a=C*Math.cos(h),b=C*Math.sin(h),l=(L+.3963377774*a+.2158037573*b)**3,m=(L-.1055613458*a-.0638541728*b)**3,s=(L-.0894841775*a-1.291485548*b)**3;
 return[4.0767416621*l-3.3077115913*m+.2309699292*s,-1.2684380046*l+2.6097574011*m-.3413193965*s,-.0041960863*l-.7034186147*m+1.707614701*s];}
/** oklch → sRGB, giving up saturation (never lightness) when the colour does not exist on a screen */
export function fromLch(L,C,h){for(let c=C;;c-=.004){const v=raw(L,Math.max(0,c),h);if(c<=0||v.every(x=>x>=-.0005&&x<=1.0005))return v.map(x=>Math.max(0,Math.min(255,gam(Math.max(0,x)))));}}
const out=(rgb,a)=>a>=1?'#'+rgb.map(hex2).join(''):`rgba(${rgb.map(v=>Math.round(v)).join(',')},${+a.toFixed(3)})`;

const BASE_H=4.03;/* the app's own blue-green ink: greys lean to it, so dark surfaces look like the top bar */
/** the dark partner of a light-look colour for one job: 'bg' surface · 'ln' line · 'fg' words · 'keep'. Returns undefined when it stays as it is. */
export function darkOf(color,role){
 const c=parse(color);if(!c||c[3]===0)return;const [L,C,h]=toLch(c),a=c[3],grey=C<.03;
 if(role==='bg'){
  if(L<.62)return;                              // already dark, or a strong fill that carries white words
  if(C>.115&&L<.86)return;                      // a signal colour: a dot, a bar, a badge
  if(a<.35&&L>.9)return;                        // a faint white veil on something dark
  const t=Math.max(0,Math.min(1,(L-.86)/.14));  // white is the top surface, greys sit a little lower
  return out(fromLch(grey?.215+.06*t:.3+.035*(1-t),grey?.014:Math.min(.075,C*1.25+.012),grey?BASE_H:h),a);
 }
 if(role==='ring')return L<.68&&!grey?out(fromLch(.76,Math.min(C,.12),h),a):darkOf(color,'ln');   // a focus ring has to be seen: 3:1 on every dark surface
 if(role==='ln'){
  if(L>=.62){if(C>.115&&L<.86)return;return out(fromLch(.36+(1-Math.min(1,L))*.42,grey?.018:Math.min(.09,C*1.1),grey?BASE_H:h),a);}
  if(a<.5)return out(fromLch(.95,.01,BASE_H),Math.min(.5,a*1.1));   // a hairline of dark ink becomes one of light ink
  return grey?out(fromLch(.62+(.6-L)*.3,.02,BASE_H),a):L<.5?out(fromLch(.66,Math.min(C,.14),h),a):undefined;
 }
 if(role==='fg'){
  if(L>.72)return;                              // already light words
  if(grey)return out(fromLch(Math.max(.8,Math.min(.95,1.12-L*.62)),.012,BASE_H),a);
  return out(fromLch(Math.max(.79,.9-L*.16),Math.min(C,.135),h),a);
 }
}
const COLOR=/#[0-9a-fA-F]{3,8}\b|rgba?\([^()]*\)|\bwhite\b/g;
const name=(c,role)=>`--d-${role}-${c.toLowerCase().replace(/[^0-9a-z.]+/g,'_').replace(/\./g,'p').replace(/^_|_$/g,'')}`;
/** one value: every colour in it becomes var(name, colour); `defs` collects name → dark colour */
export function themed(value,role,defs){return value.replace(COLOR,(c,at,all)=>{if(/url\([^)]*$/.test(all.slice(0,at)))return c;const d=darkOf(c,role);if(!d)return c;const n=name(c,role);defs.set(n,d);return`var(${n},${c})`;});}

/** drawings of real hardware, terminals and dark tools: their colours are what the thing looks like */
export const HARDWARE=/\.fp-(?!tick|draw|erase)|\.faceplate|\.an-svg|\.an-hot|\.dnd-swap-art|\.dnd-carry|\.dnd-scope|\.dnd-led\b|\.dnd-optic(?!s)|\.dh-jack|\.rack-(?:cabinet|bay|rail|cagenut|u)\b|\.port-pin|\.cable-(?:copper|fiber|os2|dac|route)|\.terminal|\.term(?![\w-])|\.desk-apps|\.ss-art|\.role-badge|\.led-(?:green|amber|red|off|blue|up|down|neg)\b/;
const SHAPE=/\b(?:rect|path|circle|polygon|ellipse|line)\b|area|zone|tile|track|-bg\b/;
/** what each class is really used on: words (<text>, <tspan>) or a shape, read from the components instead of guessed from the name */
export const USED=(()=>{const words=new Set(),shapes=new Set(),root=new URL('../',import.meta.url);
 for(const p of globSync('src/**/*.tsx',{cwd:root.pathname}))for(const m of readFileSync(new URL(p,root),'utf8').matchAll(/<(text|tspan|rect|path|circle|polygon|polyline|ellipse|line)\b((?:[^<>]|=>|<(?![A-Za-z/]))*?)className=(?:"([^"]*)"|\{`([^`]*)`\}|\{'([^']*)'\})/g))
  for(const c of (m[3]??m[4]??m[5]).replace(/\$\{[^}]*\}/g,' ').split(/\s+/))if(/^[a-z][\w-]*$/i.test(c)&&!c.endsWith('-'))(m[1]==='text'||m[1]==='tspan'?words:shapes).add(c);
 return{words,shapes};})();
const usedOn=selector=>{const cls=[...selector.split(/[\s>+~]+/).pop().matchAll(/\.([\w-]+)/g)].map(m=>m[1]),w=cls.some(c=>USED.words.has(c)&&!USED.shapes.has(c)),s=cls.some(c=>USED.shapes.has(c)&&!USED.words.has(c));return w===s?undefined:w?'fg':'bg';};
export function roleOf(prop,selector,rule){
 if(/^(?:color|caret-color|text-decoration(?:-color)?|-webkit-text-fill-color)$/.test(prop))return'fg';
 if(/^background(?:-color|-image)?$/.test(prop))return'bg';
 if(/^outline(?:-color)?$/.test(prop))return'ring';
 if(/^(?:border|column-rule)/.test(prop)&&!/radius|width|style/.test(prop))return'ln';
 if(prop==='box-shadow')return'shadow';
 if(prop==='fill'){const used=usedOn(selector.split(',')[0]);if(used)return used;if(/\btext\b|title|label|-name|-sub|kind|caption|\.cap\b|tspan/.test(selector.split(/[\s>]+/).pop())&&!/\b(?:rect|circle|path)\b[^ ]*$/.test(selector))return'fg';return rule.some(d=>/^font/.test(d.prop))?'fg':'bg';}
 if(prop==='stroke')return rule.some(d=>d.prop==='paint-order')?'bg':'ln';
 if(prop.startsWith('--')){if(/^--(?:hl|atlas-hl|wl|vlan|site|lc|c|d|map|role)\b/.test(prop)||/shadow|blur|spring|dur/.test(prop))return;if(/-ink$/.test(prop)&&/primary|selected/.test(prop))return;if(/ink|muted|text|fg\b|help|danger$|danger-hover|pass|warn|fail|accent/.test(prop))return'fg';if(/line|border/.test(prop))return'ln';if(/hover$/.test(prop))return;if(/bg|panel|surface|soft|paper/.test(prop))return'bg';}
}
/* ---- drawings whose colours are written in the components: the World map, the hall floor, floor plans ---- */
export const PAPER=['src/world/WorldView.tsx','src/dc/DcFloor.tsx','src/dc/DcBuildSeq.tsx','src/dc/DcFacility.tsx','src/plans/PlansView.tsx','src/path/PathInspector.tsx','src/world/WorldCrumb.tsx'];
/** colours that are data; the components wrap them in paper() */
const PAPER_DATA=['src/world/sites.ts'];
const tagBefore=(code,at)=>/<([A-Za-z][\w.]*)[^<]*$/.exec(code.slice(Math.max(0,at-900),at))?.[1]??'';
/** fill="#…", stroke="#…", fill={cond?'#…':'#…'} → the same with var(name,#…) */
export function themedMarkup(code,defs){
 const role=(attr,at)=>attr==='stroke'?'ln':/^(?:text|tspan|T)$/.test(tagBefore(code,at))?'fg':'bg';
 return code.replace(/\b(fill|stroke)=(?:"(#[0-9a-fA-F]{3,8}|white)"|\{((?:[^{}]|\{[^{}]*\})*)\})/g,(m,attr,hex,expr,at)=>{const r=role(attr,at);
  if(hex)return`${attr}="${themed(hex,r,defs)}"`;return`${attr}={${expr.replace(/(['"])(#[0-9a-fA-F]{3,8}|white)\1/g,(_,q,h)=>q+themed(h,r,defs)+q)}}`;});
}
function paperDefs(root){const defs=new Map();for(const p of PAPER)themedMarkup(readFileSync(new URL(p,root),'utf8'),defs);
 for(const p of PAPER_DATA)for(const m of readFileSync(new URL(p,root),'utf8').matchAll(/\b(fill|stroke|color):'(#[0-9a-fA-F]{6})'/g))themed(m[2],m[1]==='stroke'?'ln':m[1]==='color'?'fg':'bg',defs);
 for(const p of globSync('src/**/*.tsx',{cwd:root.pathname}).sort())for(const m of readFileSync(new URL(p,root),'utf8').matchAll(/\bpaper\('(#[0-9a-fA-F]{3,6})'(?:,'(bg|ln|fg)')?\)/g))themed(m[1],m[2]??'bg',defs);return defs;}
const ROOT=new URL('../',import.meta.url);
/** Vite plugin for the components above */
export const darkMarkup=()=>({name:'atlas-dark-markup',enforce:'pre',transform(code,id){const p=id.replace(/\\/g,'/').split('?')[0];if(PAPER.some(x=>p.endsWith('/'+x)))return{code:themedMarkup(code,new Map()),map:null};}});

/** PostCSS plugin */
export function darkTheme(){return{postcssPlugin:'atlas-dark',Once(root,{Rule,Declaration,AtRule}){
 const file=(root.source?.input?.file??'').replace(/\\/g,'/'),add=defs=>{if(defs.size)root.append(new AtRule({name:'media',params:'screen'/* paper is always white */,nodes:[new Rule({selector:':root[data-look=dark]',nodes:[...defs].map(([prop,value])=>new Declaration({prop,value}))})]}));};
 if(/\/dark\.css$/.test(file)){add(paperDefs(ROOT));return;}const defs=new Map();
 root.walkRules(rule=>{
  for(let p=rule.parent;p;p=p.parent)if(p.type==='atrule'&&(/keyframes/.test(p.name)?false:p.name==='media'&&/print/.test(p.params)))return;
  if(/data-look/.test(rule.selector)||rule.some(n=>n.type==='comment'&&/dark:\s*keep/.test(n.text)))return;
  const decls=rule.nodes.filter(n=>n.type==='decl'),hw=rule.selectors.every(s=>HARDWARE.test(s));if(hw)return;
  const list=decls.map(d=>({prop:d.prop.toLowerCase(),value:d.value}));
  // dark words on a signal colour that stays: the words stay dark too
  const ground=list.filter(d=>/^background(?:-color)?$/.test(d.prop)).flatMap(d=>d.value.match(COLOR)??[]).map(parse).filter(c=>c&&c[3]>.6),bright=ground.length>0&&ground.every(c=>{const[L,C]=toLch(c);return L>=.62&&L<.86&&C>.115;});
  for(const d of decls){const prop=d.prop.toLowerCase();
   if(prop==='color-scheme'){if(/^light$/.test(d.value.trim())){defs.set('--d-scheme','dark');d.value='var(--d-scheme,light)';}continue;}
   const role=roleOf(prop,rule.selector,list);if(!role||(role==='fg'&&prop==='color'&&bright))continue;
   if(role==='shadow'){d.value=d.value.replace(COLOR,c=>{const p=parse(c);if(!p||p[3]<.6)return c;const[L,C]=toLch(p);return L>.86&&C<.1?themed(c,'bg',defs):c;});continue;}
   if(role==='fg'&&/^var\(--atlas-(primary|selected)\)( ?!important)?$/.test(d.value.trim())){defs.set('--d-fg-primary','#7fd8b8');d.value=d.value.trim().replace(/^(var\(--atlas-(?:primary|selected)\))/,'var(--d-fg-primary,$1)');continue;}
   d.value=themed(d.value,role,defs);
  }
 });
 add(defs);
}};}
darkTheme.postcss=true;
