/* EAX authenticated-encryption mode, written from the published specification:
   M. Bellare, P. Rogaway, D. Wagner, "The EAX Mode of Operation" (https://www.cs.ucdavis.edu/~rogaway/papers/eax.pdf),
   with CMAC/OMAC1 as that paper defines it (also RFC 4493). No third-party implementation was read or copied.
   Verified against the EAX-AES128 vectors of the paper's Appendix G in tests/interop-pkt.test.ts.

   EAX:  N' = OMAC⁰(nonce) · H' = OMAC¹(header) · C = CTR_{N'}(message) · C' = OMAC²(C) · tag = N' ⊕ C' ⊕ H'.
   CTR runs the counter as one big-endian 128-bit integer starting at N', incremented per block. */
import type {BlockCipher} from './twofish.ts';

const BLK=16;
const xorInto=(a:Uint8Array,b:Uint8Array,n=Math.min(a.length,b.length)):Uint8Array=>{for(let i=0;i<n;i++)a[i]^=b[i];return a;};
/** Double in GF(2^128) as CMAC defines it (left shift, conditional 0x87). */
function dbl(x:Uint8Array):Uint8Array{const o=new Uint8Array(BLK);let carry=0;
 for(let i=BLK-1;i>=0;i--){const v=(x[i]<<1)|carry;o[i]=v&0xFF;carry=(v>>>8)&1;}
 if(x[0]&0x80)o[BLK-1]^=0x87;return o;}

/** CMAC (OMAC1) of `msg` under the block cipher. */
export function cmac(c:BlockCipher,msg:Uint8Array):Uint8Array{
 const L=c.encrypt(new Uint8Array(BLK)),B=dbl(L),P=dbl(B);
 const n=Math.max(1,Math.ceil(msg.length/BLK)),full=msg.length>0&&msg.length%BLK===0;
 let x=new Uint8Array(BLK);
 for(let i=0;i<n-1;i++)x=c.encrypt(xorInto(x.slice(),msg.subarray(i*BLK,(i+1)*BLK)));
 const last=new Uint8Array(BLK),tailLen=msg.length-(n-1)*BLK;
 last.set(msg.subarray((n-1)*BLK,(n-1)*BLK+Math.max(0,tailLen)));
 if(full)xorInto(last,B);else{last[tailLen]=0x80;xorInto(last,P);}
 return c.encrypt(xorInto(x,last));
}
/** OMAC^t: CMAC of a 16-byte block holding t, followed by the message. */
export function omacT(c:BlockCipher,t:number,msg:Uint8Array):Uint8Array{
 const m=new Uint8Array(BLK+msg.length);m[BLK-1]=t;m.set(msg,BLK);return cmac(c,m);
}
/** CTR mode with a 128-bit big-endian counter starting at `iv`. */
export function ctr(c:BlockCipher,iv:Uint8Array,data:Uint8Array):Uint8Array{
 const out=new Uint8Array(data.length),ctrb=iv.slice();
 for(let off=0;off<data.length;off+=BLK){
  const ks=c.encrypt(ctrb);
  for(let i=0;i<BLK&&off+i<data.length;i++)out[off+i]=data[off+i]^ks[i];
  for(let i=BLK-1;i>=0;i--){ctrb[i]=(ctrb[i]+1)&0xFF;if(ctrb[i])break;}
 }
 return out;
}
/** EAX encrypt: returns ciphertext ‖ 16-byte tag. */
export function eaxEncrypt(c:BlockCipher,nonce:Uint8Array,header:Uint8Array,msg:Uint8Array):Uint8Array{
 const N=omacT(c,0,nonce),H=omacT(c,1,header),C=ctr(c,N,msg),Cm=omacT(c,2,C);
 const out=new Uint8Array(C.length+BLK);out.set(C);
 for(let i=0;i<BLK;i++)out[C.length+i]=N[i]^Cm[i]^H[i];
 return out;
}
/** EAX decrypt: returns the plaintext, or undefined when the tag does not authenticate the data. */
export function eaxDecrypt(c:BlockCipher,nonce:Uint8Array,header:Uint8Array,ct:Uint8Array):Uint8Array|undefined{
 if(ct.length<BLK)return undefined;
 const C=ct.subarray(0,ct.length-BLK),tag=ct.subarray(ct.length-BLK);
 const N=omacT(c,0,nonce),H=omacT(c,1,header),Cm=omacT(c,2,C);
 let diff=0;for(let i=0;i<BLK;i++)diff|=tag[i]^N[i]^Cm[i]^H[i];
 if(diff)return undefined;
 return ctr(c,N,C);
}
