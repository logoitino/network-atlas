/* IPv4 helpers for the simulation engine (pure, no board knowledge). */
export const isIp=(s:unknown):s is string=>typeof s==='string'&&/^\d{1,3}(\.\d{1,3}){3}$/.test(s)&&s.split('.').every(x=>Number(x)<=255);
const IPN=new Map<string,number>();
export const ip2n=(s:string)=>{let v=IPN.get(s);if(v!==undefined)return v;const p=s.split('.').map(Number);v=(((p[0]<<24)>>>0)+(p[1]<<16)+(p[2]<<8)+p[3])>>>0;if(IPN.size>200000)IPN.clear();IPN.set(s,v);return v;};
export const n2ip=(n:number)=>[n>>>24,(n>>>16)&255,(n>>>8)&255,n&255].join('.');
export const maskLen=(m:string)=>{let n=ip2n(m),c=0;while(n){c+=n&1;n>>>=1;}return c;};
export const lenMask=(len:number)=>n2ip(len<=0?0:(0xffffffff<<(32-len))>>>0);
export const netOf=(ip:string,mask:string)=>n2ip((ip2n(ip)&ip2n(mask))>>>0);
export const sameNet=(a:string,b:string,mask:string)=>(((ip2n(a)^ip2n(b))&ip2n(mask))>>>0)===0;
export const inPrefix=(ip:string,prefix:string,mask:string)=>sameNet(ip,prefix,mask);
export const wildcardMatch=(ip:string,net:string,wc:string)=>{const care=(~ip2n(wc))>>>0;return ((ip2n(ip)&care)>>>0)===((ip2n(net)&care)>>>0);};
export const broadcastOf=(ip:string,mask:string)=>n2ip(((ip2n(ip)&ip2n(mask))|(~ip2n(mask)>>>0))>>>0);
/** Classful default mask when a host has an address but no mask. */
export const defaultMask=(ip:string)=>{const a=Number(ip.split('.')[0]);return a<128?'255.0.0.0':a<192?'255.255.0.0':'255.255.255.0';};
