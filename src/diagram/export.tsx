/* v39 Diagram view: SVG / PNG export and an offscreen render for the design package / project export. */
import {createRoot} from 'react-dom/client';
import {flushSync} from 'react-dom';
import type {Board} from '../board';
import type {NetRuntime} from '../net/types';
import {plainColours} from '../ui/theme.ts';
import {buildModel,groupSimilar} from './model';
import {autoLayout,placed} from './layout';
import {DiagramSvg,geometry,footprint,DEFAULT_LAYERS,type DiagramLayers} from './DiagramSvg';

/** Serialise a rendered diagram <svg> as a standalone SVG document (inline symbols, white background, real size). */
export function svgDocument(svg:SVGSVGElement,opts:{title?:string}={}):string{
 const c=svg.cloneNode(true) as SVGSVGElement,[,,w,h]=(c.getAttribute('viewBox')??'0 0 1200 800').split(/\s+/).map(Number);
 c.setAttribute('xmlns','http://www.w3.org/2000/svg');c.setAttribute('xmlns:xlink','http://www.w3.org/1999/xlink');c.setAttribute('width',String(Math.round(w)));c.setAttribute('height',String(Math.round(h)));c.removeAttribute('style');
 c.querySelectorAll('use').forEach(u=>{const v=u.getAttribute('href');if(v)u.setAttribute('xlink:href',v);});
 if(opts.title&&!c.querySelector('title')){const t=document.createElementNS('http://www.w3.org/2000/svg','title');t.textContent=opts.title;c.insertBefore(t,c.firstChild);}
 return '<?xml version="1.0" encoding="UTF-8"?>\n'+plainColours(new XMLSerializer().serializeToString(c));
}
/** Rasterise an SVG document to PNG (2× by default) on a white canvas. */
export async function svgToPng(svgText:string,scale=2):Promise<Blob>{
 const m=/viewBox="([^"]+)"/.exec(svgText),[,,w,h]=(m?.[1]??'0 0 1200 800').split(/\s+/).map(Number);
 const url=URL.createObjectURL(new Blob([svgText],{type:'image/svg+xml'}));
 try{const img=new Image();img.decoding='sync';await new Promise<void>((ok,bad)=>{img.onload=()=>ok();img.onerror=()=>bad(new Error('The diagram could not be rasterised.'));img.src=url;});
  const cv=document.createElement('canvas');cv.width=Math.max(1,Math.round(w*scale));cv.height=Math.max(1,Math.round(h*scale));const ctx=cv.getContext('2d')!;ctx.fillStyle='#ffffff';ctx.fillRect(0,0,cv.width,cv.height);ctx.drawImage(img,0,0,cv.width,cv.height);
  return await new Promise<Blob>((ok,bad)=>cv.toBlob(b=>b?ok(b):bad(new Error('PNG encode failed')),'image/png'));}
 finally{URL.revokeObjectURL(url);}
}
/** Render the board's diagram offscreen (auto layout + the learner's manual positions) and return the SVG document. */
export function renderDiagramSvg(b:Board,o:{rt?:NetRuntime;layers?:DiagramLayers;title?:string;/** fold identical devices (default: above 40 devices) */group?:boolean}={}):string|undefined{
 if(typeof document==='undefined')return;const m0=buildModel(b,o.rt);if(!m0.devices.length)return;const m=(o.group??m0.devices.length>40)?groupSimilar(m0):m0;
 const layers=o.layers??DEFAULT_LAYERS,pos=placed(autoLayout({devices:m.devices as never,links:m.links as never,tiers:m.tiers},id=>{const d=m.devices.find(x=>x.id===id);return d?footprint(d,layers,i=>m.devices.find(x=>x.id===i)?.name??i):0;}),b.diagramLayout),g=geometry(m,pos,layers);
 const host=document.createElement('div');host.style.cssText='position:fixed;left:-99999px;top:0;width:10px;height:10px;overflow:hidden';document.body.appendChild(host);
 const root=createRoot(host);try{flushSync(()=>root.render(<DiagramSvg m={m} g={g} layers={layers} title={o.title}/>));const svg=host.querySelector('svg');return svg?svgDocument(svg,{title:o.title}):undefined;}
 finally{root.unmount();host.remove();}
}
export function download(name:string,data:Blob|string,type='application/octet-stream'){const url=URL.createObjectURL(typeof data==='string'?new Blob([data],{type}):data);const a=document.createElement('a');a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();window.setTimeout(()=>URL.revokeObjectURL(url),4000);}
