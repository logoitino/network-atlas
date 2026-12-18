/* Browser-only: turn an uploaded drawing into a sheet image. Raster images are redrawn onto a white canvas and
   compressed (WebP, JPEG fallback) so the sheet stays sharp enough to trace but small enough to save with the board. */
import {MAX_SHEET_IMAGE_LEN} from './types.ts';

export type SheetImage={dataUrl:string;widthPx:number;heightPx:number};

function loadImage(src:string):Promise<HTMLImageElement>{return new Promise((ok,bad)=>{const img=new Image();img.onload=()=>ok(img);img.onerror=()=>bad(new Error('That file could not be read as an image.'));img.src=src;});}
const readAsDataUrl=(f:Blob)=>new Promise<string>((ok,bad)=>{const r=new FileReader();r.onload=()=>ok(String(r.result));r.onerror=()=>bad(new Error('The file could not be read.'));r.readAsDataURL(f);});

/** Redraw any drawable source at up to `maxDim` px on its long side, stepping quality and size down until it fits. */
export function encodeSheet(src:CanvasImageSource,w:number,h:number,maxLen=MAX_SHEET_IMAGE_LEN,maxDim=2400):SheetImage{
 const canvas=document.createElement('canvas');
 for(let dim=maxDim;dim>=600;dim=Math.round(dim*0.8)){
  const s=Math.min(1,dim/Math.max(w,h)),cw=Math.max(1,Math.round(w*s)),ch=Math.max(1,Math.round(h*s));
  canvas.width=cw;canvas.height=ch;const g=canvas.getContext('2d');if(!g)throw new Error('This browser cannot draw images.');
  g.fillStyle='#ffffff';g.fillRect(0,0,cw,ch);g.imageSmoothingQuality='high';g.drawImage(src,0,0,cw,ch);
  for(const q of [0.9,0.8,0.7,0.6]){let url=canvas.toDataURL('image/webp',q);if(!url.startsWith('data:image/webp'))url=canvas.toDataURL('image/jpeg',q);if(url.length<=maxLen)return {dataUrl:url,widthPx:cw,heightPx:ch};}
 }
 throw new Error('The drawing is still too large after compression. Crop it to one floor and try again.');
}

export async function imageFileToSheet(file:Blob):Promise<SheetImage>{
 if(!/^image\/(png|jpeg|webp|gif|bmp|svg\+xml)$/.test(file.type))throw new Error('Choose a PNG, JPG, WebP or SVG image, or a PDF.');
 const img=await loadImage(await readAsDataUrl(file));
 const w=img.naturalWidth||1600,h=img.naturalHeight||1000;
 return encodeSheet(img,w,h);
}

/** A World-sized copy of a sheet image (World backdrops are capped at 350 KB). */
export async function backdropFrom(dataUrl:string,maxLen=350_000):Promise<SheetImage>{
 const img=await loadImage(dataUrl);return encodeSheet(img,img.naturalWidth,img.naturalHeight,maxLen,1600);
}
