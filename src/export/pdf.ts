/* Dependency-free PDF 1.4 vector document writer for Network Atlas estimates, BOMs, and logistics reports.
   Uses built-in Type1 fonts (Helvetica, Helvetica-Bold, Courier) with strict single-byte WinAnsi (Latin-1)
   encoding, crisp vector rules, shaded callouts, multi-page pagination, and clickable /Subtype /Link URIs. */

/** Encode string as 1-byte-per-char Latin-1 / WinAnsi so PDF /Length and xref offsets match /WinAnsiEncoding. */
function latin1Bytes(s:string):Uint8Array{
 const out=new Uint8Array(s.length);
 for(let i=0;i<s.length;i++)out[i]=s.charCodeAt(i)&0xff;
 return out;
}

/** Normalize Unicode punctuation to WinAnsi (ISO-8859-1 / Windows-1252 printable subset) and escape PDF delimiters. */
export function pdfEscape(raw:string):string{
 const clean=raw
  .replace(/[\u2018\u2019]/g,"'")
  .replace(/[\u201C\u201D]/g,'"')
  .replace(/\u2014/g,'--')
  .replace(/\u2013/g,'-')
  .replace(/\u2026/g,'...')
  .replace(/\u00B7|\u2022/g,'-')
  .replace(/\u00D7/g,'x')
  .replace(/\u00B2/g,'2')
  .replace(/\u2192|\u2197/g,'->')
  .replace(/\u2194/g,'<->')
  .replace(/[^\x20-\x7E\xA0-\xFF]/g,'?');
 return clean.replace(/\\/g,'\\\\').replace(/\(/g,'\\(').replace(/\)/g,'\\)');
}

/** Approximate width in points for Helvetica / Helvetica-Bold at `size` pt so right-aligned & truncated text fits cleanly. */
function textWidthPt(text:string,size:number,bold=false,mono=false):number{
 if(mono)return text.length*size*0.6;
 let units=0;
 for(const ch of text){
  if('il.,:;!|\' '.includes(ch))units+=0.28;
  else if('ftrj()[]-'.includes(ch))units+=0.35;
  else if('mwMW@%&QGO0'.includes(ch))units+=0.78;
  else if(ch>='A'&&ch<='Z')units+=0.66;
  else units+=0.53;
 }
 return units*size*(bold?1.04:1);
}

export function fitText(text:string,maxWidthPt:number,size:number,bold=false,mono=false):string{
 if(textWidthPt(text,size,bold,mono)<=maxWidthPt)return text;
 let out=text;
 while(out.length>1&&textWidthPt(out+'...',size,bold,mono)>maxWidthPt)out=out.slice(0,-1);
 return out+'...';
}

export type PdfLinkAnnot={x:number;y:number;w:number;h:number;url:string};
type PageBuf={ops:string[];links:PdfLinkAnnot[]};

export class PdfDocBuilder{
 readonly pageW=612; // US Letter 8.5 x 11 in
 readonly pageH=792;
 readonly marginX=36;
 pages:PageBuf[]=[];
 y=742;
 private onNewPage?:(doc:PdfDocBuilder,pageNum:number)=>void;

 constructor(onNewPage?:(doc:PdfDocBuilder,pageNum:number)=>void){
  this.onNewPage=onNewPage;
  this.addPage();
 }

 get cur():PageBuf{return this.pages[this.pages.length-1];}

 addPage():void{
  this.pages.push({ops:[],links:[]});
  this.y=this.pageH-42;
  if(this.onNewPage)this.onNewPage(this,this.pages.length);
 }

 ensureSpace(needPt:number):void{
  if(this.y-needPt<48)this.addPage();
 }

 rect(x:number,yBottom:number,w:number,h:number,fillRgb?:[number,number,number],strokeRgb?:[number,number,number],lineW=0.6):void{
  const ops=this.cur.ops;
  ops.push('q');
  if(fillRgb)ops.push(`${fillRgb[0].toFixed(3)} ${fillRgb[1].toFixed(3)} ${fillRgb[2].toFixed(3)} rg`);
  if(strokeRgb)ops.push(`${strokeRgb[0].toFixed(3)} ${strokeRgb[1].toFixed(3)} ${strokeRgb[2].toFixed(3)} RG ${lineW.toFixed(2)} w`);
  const op=fillRgb&&strokeRgb?'B':fillRgb?'f':'S';
  ops.push(`${x.toFixed(2)} ${yBottom.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re ${op}`);
  ops.push('Q');
 }

 line(x1:number,y1:number,x2:number,y2:number,rgb:[number,number,number]=[0.85,0.88,0.9],lineW=0.6):void{
  this.cur.ops.push(`q ${rgb[0].toFixed(3)} ${rgb[1].toFixed(3)} ${rgb[2].toFixed(3)} RG ${lineW.toFixed(2)} w ${x1.toFixed(2)} ${y1.toFixed(2)} m ${x2.toFixed(2)} ${y2.toFixed(2)} l S Q`);
 }

 text(str:string,x:number,yBaseline:number,opts:{size?:number;font?:'F1'|'F2'|'F3';rgb?:[number,number,number];align?:'left'|'right';maxW?:number}={}){
  const size=opts.size??9,font=opts.font??'F1',rgb=opts.rgb??[0.1,0.15,0.18];
  const bold=font==='F2',mono=font==='F3';
  const shown=opts.maxW?fitText(str,opts.maxW,size,bold,mono):str;
  const w=textWidthPt(shown,size,bold,mono);
  const drawX=opts.align==='right'?x-w:x;
  this.cur.ops.push(`BT /${font} ${size.toFixed(2)} Tf ${rgb[0].toFixed(3)} ${rgb[1].toFixed(3)} ${rgb[2].toFixed(3)} rg 1 0 0 1 ${drawX.toFixed(2)} ${yBaseline.toFixed(2)} Tm (${pdfEscape(shown)}) Tj ET`);
  return {x:drawX,w};
 }

 linkText(label:string,url:string,x:number,yBaseline:number,opts:{size?:number;maxW?:number}={}){
  const size=opts.size??8.5;
  const {x:dx,w}=this.text(label,x,yBaseline,{size,font:'F1',rgb:[0.04,0.42,0.68],maxW:opts.maxW});
  this.line(dx,yBaseline-1.2,dx+w,yBaseline-1.2,[0.04,0.42,0.68],0.45);
  // Ensure URI inside PDF annotation is strictly ASCII RFC 3986 encoded
  let safeUrl=url;
  try{if(!/^[\x20-\x7E]+$/.test(url))safeUrl=new URL(url).href;}catch{/* keep */}
  this.cur.links.push({x:dx,y:yBaseline-2,w:Math.max(12,w),h:size+3,url:safeUrl});
 }

 build(footerLeft:string):Uint8Array{
  const totalPages=this.pages.length;
  this.pages.forEach((pg,idx)=>{
   const fOps:string[]=[];
   fOps.push(`q 0.850 0.880 0.900 RG 0.5 w ${this.marginX} 34 m ${this.pageW-this.marginX} 34 l S Q`);
   fOps.push(`BT /F1 7.5 Tf 0.400 0.460 0.500 rg 1 0 0 1 ${this.marginX} 22 Tm (${pdfEscape(footerLeft)}) Tj ET`);
   const pgTxt=`Page ${idx+1} of ${totalPages}`;
   const pw=textWidthPt(pgTxt,7.5,false,false);
   fOps.push(`BT /F1 7.5 Tf 0.400 0.460 0.500 rg 1 0 0 1 ${(this.pageW-this.marginX-pw).toFixed(2)} 22 Tm (${pdfEscape(pgTxt)}) Tj ET`);
   pg.ops.push(...fOps);
  });

  // 1: Catalog, 2: Pages, 3: Helvetica (F1), 4: Helvetica-Bold (F2), 5: Courier (F3)
  const objs:string[]=['','','','',''];
  objs[2]='<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';
  objs[3]='<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>';
  objs[4]='<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>';

  const pageObjNums:number[]=[];
  for(const pg of this.pages){
   const streamBody=pg.ops.join('\n')+'\n';
   const streamBytes=latin1Bytes(streamBody).length;
   const contentNum=objs.length+1;
   objs.push(`<< /Length ${streamBytes} >>\nstream\n${streamBody}endstream`);

   const annotNums:number[]=[];
   for(const lk of pg.links){
    const aNum=objs.length+1;
    annotNums.push(aNum);
    objs.push(`<< /Type /Annot /Subtype /Link /Rect [${lk.x.toFixed(2)} ${lk.y.toFixed(2)} ${(lk.x+lk.w).toFixed(2)} ${(lk.y+lk.h).toFixed(2)}] /Border [0 0 0] /A << /S /URI /URI (${pdfEscape(lk.url)}) >> >>`);
   }

   const pageNum=objs.length+1;
   pageObjNums.push(pageNum);
   const annotsPart=annotNums.length?` /Annots [${annotNums.map(n=>`${n} 0 R`).join(' ')}]`:'';
   objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${this.pageW} ${this.pageH}] /Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R >> >> /Contents ${contentNum} 0 R${annotsPart} >>`);
  }

  objs[0]='<< /Type /Catalog /Pages 2 0 R >>';
  objs[1]=`<< /Type /Pages /Kids [${pageObjNums.map(n=>`${n} 0 R`).join(' ')}] /Count ${pageObjNums.length} >>`;

  const chunks:Uint8Array[]=[];
  const offsets:number[]=[0];
  let pos=0;
  const pushStr=(s:string)=>{const b=latin1Bytes(s);chunks.push(b);pos+=b.length;};

  pushStr('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
  for(let i=0;i<objs.length;i++){
   offsets.push(pos);
   pushStr(`${i+1} 0 obj\n${objs[i]}\nendobj\n`);
  }
  const xrefPos=pos;
  pushStr(`xref\n0 ${objs.length+1}\n0000000000 65535 f \n`);
  for(let i=1;i<=objs.length;i++){
   pushStr(`${String(offsets[i]).padStart(10,'0')} 00000 n \n`);
  }
  pushStr(`trailer\n<< /Size ${objs.length+1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`);

  const out=new Uint8Array(pos);
  let o=0;
  for(const c of chunks){out.set(c,o);o+=c.length;}
  return out;
 }
}
