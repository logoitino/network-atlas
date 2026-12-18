/// <reference types="vite/client" />
/* Browser-only: render the pages of a PDF drawing set into sheet images with pdf.js. The worker is bundled as text and
   started from a blob URL so it also runs offline and inside a sandboxed viewer frame. */
import {GlobalWorkerOptions,getDocument} from 'pdfjs-dist';
import workerSource from 'pdfjs-dist/build/pdf.worker.min.mjs?raw';
import {encodeSheet,type SheetImage} from './image.ts';

export const MAX_PDF_PAGES=12,MAX_PDF_BYTES=60_000_000;
let workerUrl='';
function worker(){if(!workerUrl){workerUrl=URL.createObjectURL(new Blob([workerSource],{type:'text/javascript'}));GlobalWorkerOptions.workerSrc=workerUrl;}}

/** One sheet per page (up to 12), each rendered so its long side is about 2,400 px before compression. */
export async function pdfFileToSheets(file:Blob,onPage?:(n:number)=>void):Promise<SheetImage[]>{
 if(file.size>MAX_PDF_BYTES)throw new Error('That PDF is over 60 MB. Split the floors you need into a smaller file.');
 worker();
 const task=getDocument({data:new Uint8Array(await file.arrayBuffer())});
 const doc=await task.promise.catch((e:Error)=>{throw new Error(/password/i.test(e.message)?'That PDF is password-protected. Save an unlocked copy and try again.':'That PDF could not be opened.');});
 const out:SheetImage[]=[];
 try{
  for(let n=1;n<=Math.min(doc.numPages,MAX_PDF_PAGES);n++){
   onPage?.(n);const page=await doc.getPage(n),base=page.getViewport({scale:1}),scale=Math.min(6,2400/Math.max(base.width,base.height)),vp=page.getViewport({scale});
   const canvas=document.createElement('canvas');canvas.width=Math.round(vp.width);canvas.height=Math.round(vp.height);
   const g=canvas.getContext('2d');if(!g)throw new Error('This browser cannot draw the PDF.');
   g.fillStyle='#fff';g.fillRect(0,0,canvas.width,canvas.height);
   await page.render({canvas,canvasContext:g,viewport:vp}).promise;
   out.push(encodeSheet(canvas,canvas.width,canvas.height));page.cleanup();
  }
 }finally{void task.destroy();}
 if(!out.length)throw new Error('That PDF has no pages.');
 return out;
}
