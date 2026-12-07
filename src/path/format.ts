/* One time format for every Path card: below 1 ms in µs (below 1 µs in ns), else ms. */
const trim=(n:number,d:number)=>String(Number(n.toFixed(d)));
/** Milliseconds → "37 µs", "2.4 ms", "120 ms". */
export function fmtTime(ms:number):string{
 if(!Number.isFinite(ms))return '—';
 const a=Math.abs(ms);
 if(a<0.001)return `${trim(ms*1e6,0)} ns`;
 if(a<1)return `${trim(ms*1000,a<0.01?1:0)} µs`;
 return `${trim(ms,a<10?2:a<100?1:0)} ms`;
}
/** Microseconds → same format. */
export const fmtTimeUs=(us:number)=>fmtTime(us/1000);
