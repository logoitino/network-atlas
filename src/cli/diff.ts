/* Hierarchy-aware configuration diff (no device imports, safe to use from every CLI module). */
// ------------------------------------------------------------------ diffs
type Blk={head:string;kids:string[]};
const NOISE=/^(Building configuration|Current configuration :|Using \d+ out of|!Time:|!Command:|!Running configuration last done|## Last (changed|commit)|end$)/;
function blocks(text:string):Blk[]{const out:Blk[]=[];for(const raw of text.split(/\r?\n/)){const l=raw.replace(/\s+$/,'');if(!l.trim()||/^!+$/.test(l.trim())||NOISE.test(l.trim()))continue;
 if(/^\s/.test(l)&&out.length)out[out.length-1].kids.push(l);else out.push({head:l,kids:[]});}return out;}
function lcs<T>(a:T[],b:T[],eq:(x:T,y:T)=>boolean):[number,number][]{const n=a.length,m=b.length;const dp=Array.from({length:n+1},()=>new Uint32Array(m+1));
 for(let i=n-1;i>=0;i--)for(let j=m-1;j>=0;j--)dp[i][j]=eq(a[i],b[j])?dp[i+1][j+1]+1:Math.max(dp[i+1][j],dp[i][j+1]);
 const pairs:[number,number][]=[];let i=0,j=0;while(i<n&&j<m){if(eq(a[i],b[j])){pairs.push([i,j]);i++;j++;}else if(dp[i+1][j]>=dp[i][j+1])i++;else j++;}return pairs;}
export type DiffLine={op:' '|'+'|'-';line:string};
/** Hierarchy-aware diff: unchanged blocks are omitted; changed children keep their parent line as context. */
export function configDiff(a:string,b:string):DiffLine[]{
 const A=blocks(a),B=blocks(b),out:DiffLine[]=[];
 const pairs=lcs(A,B,(x,y)=>x.head===y.head);let i=0,j=0;
 const all=(blk:Blk,op:'+'|'-')=>{out.push({op,line:blk.head});for(const k of blk.kids)out.push({op,line:k});};
 for(const [pi,pj] of [...pairs,[A.length,B.length] as [number,number]]){
  while(i<pi)all(A[i++],'-');while(j<pj)all(B[j++],'+');
  if(pi>=A.length||pj>=B.length)break;
  const x=A[pi],y=B[pj];const kp=lcs(x.kids,y.kids,(p,q)=>p===q);
  if(kp.length!==x.kids.length||kp.length!==y.kids.length){out.push({op:' ',line:x.head});let ki=0,kj=0;
   for(const [qi,qj] of [...kp,[x.kids.length,y.kids.length] as [number,number]]){while(ki<qi)out.push({op:'-',line:x.kids[ki++]});while(kj<qj)out.push({op:'+',line:y.kids[kj++]});ki=qi+1;kj=qj+1;}}
  i=pi+1;j=pj+1;
 }
 return out;
}
