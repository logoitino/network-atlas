/* Packet Tracer .pkt / .pka container codec (Layer B).

   Built clean-room from PROSE descriptions of the container only (see ../SOURCES.md): no implementation source from
   pka2xml, packet-tracer-pkt-format, securedypkt, pktfile/pktctl, dsh-ptforge or any other project was read or copied.
   Twofish and EAX are our own implementations from their published specifications, verified against official vectors.

   Modern container (PT 5.3.3 → 9.0.1), decode order:
     1. byte reversal with a position-dependent XOR  (`SCRAMBLE`)
     2. Twofish-EAX with a fixed key and nonce; the last 16 bytes are the tag (no magic header — the tag IS the
        format check, so a wrong or damaged file fails here instead of yielding noise)
     3. a second position-dependent XOR: byte i ⊕ ((len − i) & 0xFF)  (`MASK`)
     4. Qt qCompress framing: a 4-byte big-endian uncompressed length, then a zlib stream → UTF-8 XML
   Legacy container (PT 4.1 → 5.3.2): step 4 alone.

   The decoded document is NOT always well-formed XML (IOS banner text carries raw control bytes, and PT 4.x files
   end with a NUL), so it is handed to our tolerant reader, never to a validating parser.

   Verified on a genuine Packet Tracer 8.x file (a NetAcad-style DHCP-snooping lab the owner supplied, kept outside the
   repository): the key, the nonce, both XOR stages and the qCompress framing are confirmed by the EAX tag and by the
   XML that comes out, and encode(decode(file)) decodes back to the same document. */

const KEY=new Uint8Array(16).fill(0x89);   // fixed 128-bit Twofish key reported for .pkt/.pka
const NONCE=new Uint8Array(16).fill(0x10); // fixed EAX nonce reported for .pkt/.pka
import {twofish} from './twofish.ts';
import {eaxDecrypt,eaxEncrypt} from './eax.ts';

export type PktErrorKind='integrity'|'format'|'protected'|'unsupported';
export class PktError extends Error{kind:PktErrorKind;constructor(msg:string,kind:PktErrorKind){super(msg);this.kind=kind;this.name='PktError';}}
const NOT_A_FILE='This is not a Packet Tracer file, or it is damaged, or it comes from a Packet Tracer version this reader does not support (its integrity check failed).';

/** Step 1 of the decode: reverse the bytes, XOR each with its position mask. */
/** The mask of step 1, read literally as the public description gives it: (len − i × len) & 0xFF — confirmed by the
    EAX tag on a genuine Packet Tracer 8.x file. */
const s1=(n:number,i:number)=>(n-i*n)&0xFF;
function unscramble(src:Uint8Array):Uint8Array{const n=src.length,o=new Uint8Array(n);for(let i=0;i<n;i++)o[i]=src[n-1-i]^s1(n,i);return o;}
function scramble(src:Uint8Array):Uint8Array{const n=src.length,o=new Uint8Array(n);for(let i=0;i<n;i++)o[n-1-i]=src[i]^s1(n,i);return o;}
/** Step 3: XOR every byte with (len − i). */
function mask(src:Uint8Array):Uint8Array{const n=src.length,o=new Uint8Array(n);for(let i=0;i<n;i++)o[i]=(src[i]^(n-i))&0xFF;return o;}

/* ---- zlib: the platform streams where they exist (browser and Node 18+), else node:zlib */
async function through(data:Uint8Array,s:ReadableWritablePair<Uint8Array,Uint8Array>):Promise<Uint8Array>{
 const rs=new Blob([data as BlobPart]).stream().pipeThrough(s as never) as ReadableStream<Uint8Array>;
 const parts:Uint8Array[]=[];const rd=rs.getReader();
 for(;;){const {done,value}=await rd.read();if(done)break;parts.push(value);}
 const n=parts.reduce((a,p)=>a+p.length,0),out=new Uint8Array(n);let o=0;for(const p of parts){out.set(p,o);o+=p.length;}
 return out;
}
type ZFn=(b:Uint8Array,cb:(e:Error|null,r:Uint8Array)=>void)=>void;
async function nodeZlib():Promise<{inflate(b:Uint8Array):Promise<Uint8Array>;deflate(b:Uint8Array):Promise<Uint8Array>}|undefined>{
 try{const z=await import(/* @vite-ignore */'node:'+'zlib') as unknown as {inflate:ZFn;deflate:ZFn};
  const run=(f:ZFn)=>(b:Uint8Array)=>new Promise<Uint8Array>((res,rej)=>f(b,(e,r)=>e?rej(e):res(new Uint8Array(r))));
  return {inflate:run(z.inflate),deflate:run(z.deflate)};}catch{return undefined;}
}
async function inflate(b:Uint8Array):Promise<Uint8Array>{
 if(typeof DecompressionStream!=='undefined')return through(b,new DecompressionStream('deflate') as never);
 const z=await nodeZlib();if(!z)throw new PktError('This browser cannot decompress Packet Tracer files.','unsupported');return z.inflate(b);
}
async function deflate(b:Uint8Array):Promise<Uint8Array>{
 if(typeof CompressionStream!=='undefined')return through(b,new CompressionStream('deflate') as never);
 const z=await nodeZlib();if(!z)throw new PktError('This browser cannot compress Packet Tracer files.','unsupported');return z.deflate(b);
}
/** Qt qCompress framing: 4-byte big-endian uncompressed length, then the zlib stream. */
async function qUncompress(b:Uint8Array):Promise<Uint8Array>{
 if(b.length<5)throw new PktError(NOT_A_FILE,'format');
 const want=((b[0]<<24)|(b[1]<<16)|(b[2]<<8)|b[3])>>>0;
 let out:Uint8Array;try{out=await inflate(b.subarray(4));}catch{throw new PktError(NOT_A_FILE,'format');}
 if(want&&out.length!==want)throw new PktError(`Packet Tracer file is damaged: it says ${want} bytes but holds ${out.length}.`,'format');
 return out;
}
async function qCompress(b:Uint8Array):Promise<Uint8Array>{
 const z=await deflate(b),out=new Uint8Array(4+z.length);
 out[0]=(b.length>>>24)&0xFF;out[1]=(b.length>>>16)&0xFF;out[2]=(b.length>>>8)&0xFF;out[3]=b.length&0xFF;out.set(z,4);return out;
}

const dec=new TextDecoder('utf-8'),enc=new TextEncoder();
export type PktFormat='modern'|'legacy';
export type DecodedPkt={xml:string;format:PktFormat;rootTag:string;activity:boolean};

/** Decode a .pkt / .pka file to its XML. Throws PktError when the file is not one, is damaged, or is locked. */
export async function decodePkt(bytes:Uint8Array):Promise<DecodedPkt>{
 if(!bytes?.length)throw new PktError(NOT_A_FILE,'format');
 let xmlBytes:Uint8Array|undefined,format:PktFormat='modern';
 const plain=eaxDecrypt(twofish(KEY),NONCE,new Uint8Array(0),unscramble(bytes));
 if(plain)xmlBytes=await qUncompress(mask(plain));
 else{ // legacy PT 4.1–5.3.2: plain qCompress, no AEAD and no reversal
  try{xmlBytes=await qUncompress(bytes);format='legacy';}catch{throw new PktError(NOT_A_FILE,'integrity');}
 }
 const xml=dec.decode(xmlBytes).replace(/\0+$/,'');
 const m=xml.match(/<\s*(PACKETTRACER[A-Z0-9_]*)/i);
 if(!m)throw new PktError('That file decoded, but it holds no Packet Tracer network.','format');
 const rootTag=m[1].toUpperCase(),activity=/ACTIVITY/.test(rootTag);
 const lock=activityLock(xml,rootTag);
 if(lock)throw new PktError(lock,'protected');
 return {xml,format,rootTag,activity};
}

/** Encode XML back into a .pkt container (modern format). */
export async function encodePkt(xml:string,o:{format?:PktFormat}={}):Promise<Uint8Array>{
 const q=await qCompress(enc.encode(xml));
 if(o.format==='legacy')return q;
 return scramble(eaxEncrypt(twofish(KEY),NONCE,new Uint8Array(0),mask(q)));
}

/** A locked / password-protected activity: we never read or bypass the password, so such a file is refused. */
export function activityLock(xml:string,rootTag=''):string|undefined{
 // Only an activity can be locked. A plain .pkt holds <PASSWORD> elements for device line passwords, which are not locks.
 if(!/ACTIVITY/.test(rootTag||(xml.match(/<\s*(PACKETTRACER[A-Z0-9_]*)/i)?.[1]??'').toUpperCase()))return undefined;
 const pw=/<\s*(ACTIVITYPASSWORD|WIZARDPASSWORD|ACTIVITY_PASSWORD|PASSWORD)[^>]*>\s*([^<\s][^<]*)</i.exec(xml);
 const locked=/<\s*(LOCKED|ISLOCKED|PASSWORDPROTECTED)[^>]*>\s*(1|true)\s*</i.exec(xml);
 if(pw||locked)return 'This activity is password-protected. Network Atlas never opens or bypasses an activity password — ask whoever made it for an unlocked copy, or export the network from Packet Tracer as XML.';
 return undefined;
}
