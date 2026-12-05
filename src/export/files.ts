/* RFC 4180 CSV and a dependency-free STORE (uncompressed) ZIP writer with CRC-32. Pure and
   deterministic: fixed DOS timestamp, entries in the order given. */

export type CsvColumn=string|{key:string;label:string};
const pick=(row:unknown,path:string):unknown=>path.split('.').reduce<unknown>((o,k)=>o&&typeof o==='object'?(o as Record<string,unknown>)[k]:undefined,row);
const cell=(v:unknown):string=>v===undefined||v===null?'':Array.isArray(v)?v.map(cell).join('; '):typeof v==='object'?JSON.stringify(v):String(v);
/** RFC 4180 with a UTF-8 byte-order mark (so Excel shows ⇄, ×, °; pass {bom:false} to omit): CRLF line ends, fields with comma, quote, CR/LF or edge spaces are quoted with doubled quotes. Dotted keys read nested fields. */
export function csv(rows:readonly unknown[],columns:readonly CsvColumn[],opts:{bom?:boolean}={}):string{
 const cols=columns.map(c=>typeof c==='string'?{key:c,label:c}:c);
 const esc=(s:string)=>/[",\r\n]|^\s|\s$/.test(s)?`"${s.replace(/"/g,'""')}"`:s;
 const lines=[cols.map(c=>esc(c.label)).join(','),...rows.map(r=>cols.map(c=>esc(cell(pick(r,c.key)))).join(','))];
 return (opts.bom===false?'':'\uFEFF')+lines.join('\r\n')+'\r\n';
}

const CRC_TABLE=(()=>{const t=new Uint32Array(256);for(let n=0;n<256;n++){let c=n;for(let k=0;k<8;k++)c=c&1?0xedb88320^(c>>>1):c>>>1;t[n]=c>>>0;}return t;})();
export function crc32(data:Uint8Array):number{let c=0xffffffff;for(let i=0;i<data.length;i++)c=CRC_TABLE[(c^data[i])&0xff]^(c>>>8);return (c^0xffffffff)>>>0;}
const enc=new TextEncoder();
export const utf8=(s:string)=>enc.encode(s);

/** Minimal ZIP (PKWARE APPNOTE 4.3.7, method 0 = stored, UTF-8 names, 1980-01-01 00:00 timestamps). */
export function zip(files:readonly {name:string;data:string|Uint8Array}[]):Uint8Array{
 const parts:Uint8Array[]=[],central:Uint8Array[]=[];let offset=0;
 const DOS_TIME=0,DOS_DATE=(0<<9)|(1<<5)|1;
 for(const f of files){
  const name=utf8(f.name.replace(/\\/g,'/')),data=typeof f.data==='string'?utf8(f.data):f.data,crc=crc32(data);
  const lh=new Uint8Array(30+name.length),lv=new DataView(lh.buffer);
  lv.setUint32(0,0x04034b50,true);lv.setUint16(4,20,true);lv.setUint16(6,0x0800,true);lv.setUint16(8,0,true);lv.setUint16(10,DOS_TIME,true);lv.setUint16(12,DOS_DATE,true);
  lv.setUint32(14,crc,true);lv.setUint32(18,data.length,true);lv.setUint32(22,data.length,true);lv.setUint16(26,name.length,true);lv.setUint16(28,0,true);lh.set(name,30);
  const ch=new Uint8Array(46+name.length),cv=new DataView(ch.buffer);
  cv.setUint32(0,0x02014b50,true);cv.setUint16(4,20,true);cv.setUint16(6,20,true);cv.setUint16(8,0x0800,true);cv.setUint16(10,0,true);cv.setUint16(12,DOS_TIME,true);cv.setUint16(14,DOS_DATE,true);
  cv.setUint32(16,crc,true);cv.setUint32(20,data.length,true);cv.setUint32(24,data.length,true);cv.setUint16(28,name.length,true);cv.setUint16(30,0,true);cv.setUint16(32,0,true);cv.setUint16(34,0,true);cv.setUint16(36,0,true);cv.setUint32(38,0,true);cv.setUint32(42,offset,true);ch.set(name,46);
  parts.push(lh,data);central.push(ch);offset+=lh.length+data.length;
 }
 const cdSize=central.reduce((a,c)=>a+c.length,0),end=new Uint8Array(22),ev=new DataView(end.buffer);
 ev.setUint32(0,0x06054b50,true);ev.setUint16(4,0,true);ev.setUint16(6,0,true);ev.setUint16(8,files.length,true);ev.setUint16(10,files.length,true);ev.setUint32(12,cdSize,true);ev.setUint32(16,offset,true);ev.setUint16(20,0,true);
 const all=[...parts,...central,end],out=new Uint8Array(all.reduce((a,p)=>a+p.length,0));let o=0;for(const p of all){out.set(p,o);o+=p.length;}
 return out;
}
/** Read back a STORE zip (used by tests and import previews). Throws on a malformed archive or bad CRC. */
export function unzip(buf:Uint8Array):{name:string;data:Uint8Array}[]{
 const v=new DataView(buf.buffer,buf.byteOffset,buf.byteLength);let e=buf.length-22;
 while(e>=0&&v.getUint32(e,true)!==0x06054b50)e--;
 if(e<0)throw new Error('zip: no end of central directory');
 const n=v.getUint16(e+10,true),cdOff=v.getUint32(e+16,true),out:{name:string;data:Uint8Array}[]=[],dec=new TextDecoder();let p=cdOff;
 for(let i=0;i<n;i++){
  if(v.getUint32(p,true)!==0x02014b50)throw new Error('zip: bad central header');
  const crc=v.getUint32(p+16,true),size=v.getUint32(p+20,true),nl=v.getUint16(p+28,true),xl=v.getUint16(p+30,true),cl=v.getUint16(p+32,true),lo=v.getUint32(p+42,true);
  const name=dec.decode(buf.subarray(p+46,p+46+nl));
  if(v.getUint32(lo,true)!==0x04034b50)throw new Error(`zip: bad local header for ${name}`);
  if(v.getUint16(lo+8,true)!==0)throw new Error('zip: only STORE is supported');
  const lnl=v.getUint16(lo+26,true),lxl=v.getUint16(lo+28,true),start=lo+30+lnl+lxl,data=buf.subarray(start,start+size);
  if(dec.decode(buf.subarray(lo+30,lo+30+lnl))!==name)throw new Error(`zip: name mismatch for ${name}`);
  if(crc32(data)!==crc||v.getUint32(lo+14,true)!==crc)throw new Error(`zip: CRC mismatch for ${name}`);
  out.push({name,data});p+=46+nl+xl+cl;
 }
 return out;
}
