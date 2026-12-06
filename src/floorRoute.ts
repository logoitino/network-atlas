/* Floor cable routing for the 3D bench: a coarse grid A* on the floor plane that keeps cable runs out from under the
   gear standing on the floor (devices, rack frames, desks), with a turn penalty so runs stay orthogonal and tidy. */
export type Footprint={minX:number;maxX:number;minZ:number;maxZ:number};
const CELL=.15;
const segHits=(x1:number,z1:number,x2:number,z2:number,o:Footprint,pad:number)=>Math.max(x1,x2)>=o.minX-pad&&Math.min(x1,x2)<=o.maxX+pad&&Math.max(z1,z2)>=o.minZ-pad&&Math.min(z1,z2)<=o.maxZ+pad;
/** Corner points (x,z) of a floor run from a to b avoiding the footprints; falls back to an L when no path exists. */
export function floorPath(a:[number,number],b:[number,number],obstacles:readonly Footprint[],pad=.06):[number,number][]{
 // fast path: a clear L (either order) needs no search
 for(const m of [[b[0],a[1]],[a[0],b[1]]] as [number,number][])if(!obstacles.some(o=>segHits(a[0],a[1],m[0],m[1],o,pad)||segHits(m[0],m[1],b[0],b[1],o,pad)))return [a,m,b];
 const minX=Math.min(a[0],b[0])-2.5,maxX=Math.max(a[0],b[0])+2.5,minZ=Math.min(a[1],b[1])-2.5,maxZ=Math.max(a[1],b[1])+2.5;
 const W=Math.ceil((maxX-minX)/CELL)+1,H=Math.ceil((maxZ-minZ)/CELL)+1;if(W*H>250000)return [a,[b[0],a[1]],b];
 const blocked=new Uint8Array(W*H),cx=(x:number)=>Math.max(0,Math.min(W-1,Math.round((x-minX)/CELL))),cz=(z:number)=>Math.max(0,Math.min(H-1,Math.round((z-minZ)/CELL)));
 for(const o of obstacles){if(o.maxX<minX||o.minX>maxX||o.maxZ<minZ||o.minZ>maxZ)continue;for(let z=cz(o.minZ-pad);z<=cz(o.maxZ+pad);z++)for(let x=cx(o.minX-pad);x<=cx(o.maxX+pad);x++)blocked[z*W+x]=1;}
 const s=[cx(a[0]),cz(a[1])],g=[cx(b[0]),cz(b[1])];
 for(const [px,pz] of [s,g])for(let dz=-1;dz<=1;dz++)for(let dx=-1;dx<=1;dx++){const x=px+dx,z=pz+dz;if(x>=0&&z>=0&&x<W&&z<H)blocked[z*W+x]=0;}
 // A* over (cell, incoming direction); 4-neighbour moves, turn penalty 2 cells
 const N=W*H,cost=new Float32Array(N*4).fill(Infinity),prev=new Int32Array(N*4).fill(-1),open:number[]=[],f=new Float32Array(N*4);
 const h=(i:number)=>Math.abs(i%W-g[0])+Math.abs(Math.floor(i/W)-g[1]);
 const DX=[1,-1,0,0],DZ=[0,0,1,-1];
 const push=(st:number)=>{open.push(st);let i=open.length-1;while(i>0){const p=(i-1)>>1;if(f[open[p]]<=f[open[i]])break;[open[p],open[i]]=[open[i],open[p]];i=p;}};
 const pop=()=>{const top=open[0],last=open.pop()!;if(open.length){open[0]=last;let i=0;for(;;){const l=2*i+1,r=l+1;let m=i;if(l<open.length&&f[open[l]]<f[open[m]])m=l;if(r<open.length&&f[open[r]]<f[open[m]])m=r;if(m===i)break;[open[m],open[i]]=[open[i],open[m]];i=m;}}return top;};
 const si=s[1]*W+s[0],gi=g[1]*W+g[0];for(let d=0;d<4;d++){cost[si*4+d]=0;f[si*4+d]=h(si);push(si*4+d);}
 let end=-1,it=0;
 while(open.length&&it++<400000){const st=pop(),i=st>>2,d=st&3;if(i===gi){end=st;break;}const x=i%W,z=Math.floor(i/W);
  for(let nd=0;nd<4;nd++){const nx=x+DX[nd],nz=z+DZ[nd];if(nx<0||nz<0||nx>=W||nz>=H)continue;const ni=nz*W+nx;if(blocked[ni])continue;const c=cost[st]+1+(nd!==d?2:0),ns=ni*4+nd;if(c<cost[ns]){cost[ns]=c;prev[ns]=st;f[ns]=c+h(ni);push(ns);}}}
 if(end<0)return [a,[b[0],a[1]],b];
 const cells:number[]=[];for(let st=end;st>=0;st=prev[st])cells.push(st>>2);cells.reverse();
 const pts:[number,number][]=[a];
 for(let k=1;k<cells.length-1;k++){const p=cells[k-1],c=cells[k],n=cells[k+1];if((c-p)!==(n-c))pts.push([minX+(c%W)*CELL,minZ+Math.floor(c/W)*CELL]);}
 // snap the first and last legs onto the real endpoints so the run stays orthogonal
 if(pts.length>1){const f1=pts[1];if(Math.abs(f1[0]-a[0])<Math.abs(f1[1]-a[1]))f1[0]=a[0];else f1[1]=a[1];}
 pts.push(b);if(pts.length>2){const l=pts[pts.length-2];if(Math.abs(l[0]-b[0])<Math.abs(l[1]-b[1]))l[0]=b[0];else l[1]=b[1];}
 return pts;
}
