/* Twofish block cipher (128/192/256-bit keys, 128-bit blocks), written from the published specification:
   B. Schneier, J. Kelsey, D. Whiting, D. Wagner, C. Hall, N. Ferguson, "Twofish: A 128-Bit Block Cipher"
   (https://www.schneier.com/academic/twofish/). Only the algorithm description was used — the q0/q1 4-bit tables,
   the MDS and RS matrices, the h function, the key schedule and the 16-round Feistel structure. No third-party
   implementation was read or copied. Verified against the published known-answer vectors in tests/interop-pkt.test.ts.

   Encryption only: EAX uses the block cipher in CTR and OMAC, which never call the inverse. */

// 4-bit permutations the specification tabulates for q0 and q1
const T0=[[0x8,0x1,0x7,0xD,0x6,0xF,0x3,0x2,0x0,0xB,0x5,0x9,0xE,0xC,0xA,0x4],[0x2,0x8,0xB,0xD,0xF,0x7,0x6,0xE,0x3,0x1,0x9,0x4,0x0,0xA,0xC,0x5]];
const T1=[[0xE,0xC,0xB,0x8,0x1,0x2,0x3,0x5,0xF,0x4,0xA,0x6,0x7,0x0,0x9,0xD],[0x1,0xE,0x2,0xB,0x4,0xC,0x3,0x7,0x6,0xD,0xA,0x5,0xF,0x9,0x0,0x8]];
const T2=[[0xB,0xA,0x5,0xE,0x6,0xD,0x9,0x0,0xC,0x8,0xF,0x3,0x2,0x4,0x7,0x1],[0x4,0xC,0x7,0x5,0x1,0x6,0x9,0xA,0x0,0xE,0xD,0x8,0x2,0xB,0x3,0xF]];
const T3=[[0xD,0x7,0xF,0x4,0x1,0x2,0x6,0xE,0x9,0xB,0x3,0x0,0x8,0x5,0xC,0xA],[0xB,0x9,0x5,0x1,0xC,0x3,0xD,0xE,0x6,0x4,0x7,0xF,0x2,0x0,0x8,0xA]];
const ror4=(x:number,n:number)=>((x>>>n)|(x<<(4-n)))&0xF;
/** q0 (i=0) and q1 (i=1), built as the specification defines them from the four 4-bit permutations. */
function buildQ(i:0|1):Uint8Array{const q=new Uint8Array(256);
 for(let x=0;x<256;x++){const a0=x>>>4,b0=x&0xF;const a1=a0^b0,b1=(a0^ror4(b0,1)^((8*a0)&0xF))&0xF;
  const a2=T0[i][a1],b2=T1[i][b1];const a3=a2^b2,b3=(a2^ror4(b2,1)^((8*a2)&0xF))&0xF;
  q[x]=(T3[i][b3]<<4)|T2[i][a3];}
 return q;}
const Q0=buildQ(0),Q1=buildQ(1);

/** GF(2^8) multiplication modulo the given primitive polynomial (low 9 bits). */
function gmul(a:number,b:number,poly:number):number{let r=0;for(let i=0;i<8;i++){if(b&1)r^=a;const hi=a&0x80;a=(a<<1)&0xFF;if(hi)a^=poly&0xFF;b>>>=1;}return r;}
const MDS_POLY=0x169,RS_POLY=0x14D;
// MDS matrix of the specification (rows of the 4×4 matrix over GF(2^8)/0x169)
const MDS=[[0x01,0xEF,0x5B,0x5B],[0x5B,0xEF,0xEF,0x01],[0xEF,0x5B,0x01,0xEF],[0xEF,0x01,0xEF,0x5B]];
// RS matrix of the specification (4×8 over GF(2^8)/0x14D), used to derive the S-box key words
const RS=[[0x01,0xA4,0x55,0x87,0x5A,0x58,0xDB,0x9E],[0xA4,0x56,0x82,0xF3,0x1E,0xC6,0x68,0xE5],[0x02,0xA1,0xFC,0xC1,0x47,0xAE,0x3D,0x19],[0xA4,0x55,0x87,0x5A,0x58,0xDB,0x9E,0x03]];
/** MDS × (4 bytes) → a 32-bit word (byte 0 is the least significant). */
function mds(z:number[]):number{let w=0;for(let r=0;r<4;r++){let v=0;for(let c=0;c<4;c++)v^=gmul(z[c],MDS[r][c],MDS_POLY);w|=v<<(8*r);}return w>>>0;}
const rol=(x:number,n:number)=>((x<<n)|(x>>>(32-n)))>>>0,ror=(x:number,n:number)=>((x>>>n)|(x<<(32-n)))>>>0;
const b=(w:number,i:number)=>(w>>>(8*i))&0xFF;

/** The h function of the specification: byte-wise q permutations interleaved with the key words, then MDS. */
function h(x:number,L:number[],k:number):number{
 let y0=b(x,0),y1=b(x,1),y2=b(x,2),y3=b(x,3);
 if(k===4){y0=Q1[y0]^b(L[3],0);y1=Q0[y1]^b(L[3],1);y2=Q0[y2]^b(L[3],2);y3=Q1[y3]^b(L[3],3);}
 if(k>=3){y0=Q1[y0]^b(L[2],0);y1=Q1[y1]^b(L[2],1);y2=Q0[y2]^b(L[2],2);y3=Q0[y3]^b(L[2],3);}
 y0=Q1[Q0[Q0[y0]^b(L[1],0)]^b(L[0],0)];
 y1=Q0[Q0[Q1[y1]^b(L[1],1)]^b(L[0],1)];
 y2=Q1[Q1[Q0[y2]^b(L[1],2)]^b(L[0],2)];
 y3=Q0[Q1[Q1[y3]^b(L[1],3)]^b(L[0],3)];
 return mds([y0,y1,y2,y3]);
}
const le32=(a:Uint8Array,o:number)=>((a[o]|(a[o+1]<<8)|(a[o+2]<<16)|(a[o+3]<<24))>>>0);

export type TwofishKey={K:Uint32Array;S:number[];k:number};
/** Key schedule: the 40 round subkeys K0…K39 and the key-dependent S-box words. */
export function twofishKey(key:Uint8Array):TwofishKey{
 if(key.length!==16&&key.length!==24&&key.length!==32)throw new Error(`twofish: key must be 16, 24 or 32 bytes (got ${key.length})`);
 const k=key.length/8,Me:number[]=[],Mo:number[]=[],S:number[]=[];
 for(let i=0;i<2*k;i++)(i%2?Mo:Me).push(le32(key,4*i));
 for(let i=0;i<k;i++){const z:number[]=[];for(let r=0;r<4;r++){let v=0;for(let c=0;c<8;c++)v^=gmul(key[8*i+c],RS[r][c],RS_POLY);z.push(v);}
  S[k-1-i]=((z[0]|(z[1]<<8)|(z[2]<<16)|(z[3]<<24))>>>0);}
 const K=new Uint32Array(40);
 for(let i=0;i<20;i++){const A=h((0x01010101*(2*i))>>>0,Me,k),B=rol(h((0x01010101*(2*i+1))>>>0,Mo,k),8);
  K[2*i]=(A+B)>>>0;K[2*i+1]=rol((A+2*B)>>>0,9);}
 return {K,S,k};
}
/** Encrypt one 16-byte block in place-free fashion (returns a new array). */
export function twofishEncryptBlock(kk:TwofishKey,inp:Uint8Array):Uint8Array{
 const {K,S,k}=kk;
 let R0=(le32(inp,0)^K[0])>>>0,R1=(le32(inp,4)^K[1])>>>0,R2=(le32(inp,8)^K[2])>>>0,R3=(le32(inp,12)^K[3])>>>0;
 for(let r=0;r<16;r++){
  const T0v=h(R0,S,k),T1v=h(rol(R1,8),S,k);
  const F0=(T0v+T1v+K[2*r+8])>>>0,F1=(T0v+2*T1v+K[2*r+9])>>>0;
  const n2=ror((R2^F0)>>>0,1),n3=(rol(R3,1)^F1)>>>0;
  R2=R0;R3=R1;R0=n2;R1=n3;
 }
 const out=new Uint8Array(16),w=[(R2^K[4])>>>0,(R3^K[5])>>>0,(R0^K[6])>>>0,(R1^K[7])>>>0];
 for(let i=0;i<4;i++)for(let j=0;j<4;j++)out[4*i+j]=b(w[i],j);
 return out;
}
/** A 16-byte block cipher as EAX consumes it. */
export type BlockCipher={blockSize:16;encrypt(block:Uint8Array):Uint8Array};
export const twofish=(key:Uint8Array):BlockCipher=>{const kk=twofishKey(key);return {blockSize:16,encrypt:(x:Uint8Array)=>twofishEncryptBlock(kk,x)};};
