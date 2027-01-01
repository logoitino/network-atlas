/* One copy of the small number helpers. `tests/one-home.test.ts` fails when a file writes its own again. */
export const r0=(n:number)=>Math.round(n);
export const r1=(n:number)=>Math.round(n*10)/10;
export const r2=(n:number)=>Math.round(n*100)/100;
export const r3=(n:number)=>Math.round(n*1000)/1000;
/** dotted IPv4 <-> number, for text that is already a valid address (the engine's own, cached, pair is net/ip.ts) */
export const ip2n=(ip:string)=>ip.split('.').reduce((a,o)=>a*256+Number(o),0);
export const n2ip=(n:number)=>[24,16,8,0].map(s=>Math.floor(n/2**s)%256).join('.');
/** prefix length -> dotted mask */
export const maskOfLen=(len:number)=>[0,1,2,3].map(i=>{const bits=Math.max(0,Math.min(8,len-8*i));return (0xff<<(8-bits))&0xff;}).join('.');
/** dotted mask -> wildcard mask */
export const wildOf=(m:string)=>m.split('.').map(x=>255-Number(x)).join('.');
/** a cable length as people read it: 850 m, 1.25 km */
export const fmtMetres=(m:number)=>m>=1000?`${(m/1000).toFixed(2)} km`:`${m.toFixed(m<10?1:0)} m`;
/** dotted mask -> prefix length, counting the ones */
export const onesIn=(m:string)=>m.split('.').reduce((a,o)=>a+(Number(o)>>>0).toString(2).replace(/0/g,'').length,0);
