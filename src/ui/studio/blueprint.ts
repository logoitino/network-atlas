/* Studio keeps the uploaded sheet and its derived, reviewable geometry separate. All plan coordinates are image pixels. */
export type OutlinePoint={x:number;y:number};
export const MARKER_KINDS=['Receiving','Staging','Work area','Test point'] as const;
export type BlueprintMarker=OutlinePoint&{id:string;kind:typeof MARKER_KINDS[number];label:string};
export type PlanImage={name:string;mime:'image/png'|'image/jpeg'|'image/webp';dataUrl:string;width:number;height:number};
export type PlanView='original'|'trace'|'3d';
export type Blueprint={source:PlanImage;points:OutlinePoint[];checked:boolean;wallM:number;view?:PlanView;metersPerPixel?:number;reference?:{a:OutlinePoint;b:OutlinePoint;meters:number};markers:BlueprintMarker[]};
export const MAX_PLAN_BYTES=2_000_000;
export const MAX_CORNERS=96;
const eq=(a:OutlinePoint,b:OutlinePoint)=>a.x===b.x&&a.y===b.y;
const cross=(a:OutlinePoint,b:OutlinePoint,c:OutlinePoint)=>(b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x);
const inSpan=(v:number,a:number,b:number)=>v>=Math.min(a,b)-1e-7&&v<=Math.max(a,b)+1e-7;
const onEdge=(p:OutlinePoint,a:OutlinePoint,b:OutlinePoint)=>Math.abs(cross(a,b,p))<1e-7&&inSpan(p.x,a.x,b.x)&&inSpan(p.y,a.y,b.y);
function intersects(a:OutlinePoint,b:OutlinePoint,c:OutlinePoint,d:OutlinePoint){
 const q=cross(a,b,c),r=cross(a,b,d),s=cross(c,d,a),t=cross(c,d,b);
 return onEdge(c,a,b)||onEdge(d,a,b)||onEdge(a,c,d)||onEdge(b,c,d)||(q*r<0&&s*t<0);
}
export function planPerimeter(p:readonly OutlinePoint[]){return p.reduce((n,a,i)=>{const b=p[(i+1)%p.length];return n+Math.hypot(a.x-b.x,a.y-b.y);},0);}
export function planArea(p:readonly OutlinePoint[]){return Math.abs(p.reduce((n,a,i)=>{const b=p[(i+1)%p.length];return n+a.x*b.y-a.y*b.x;},0))/2;}
export function isOutline(p:readonly OutlinePoint[],w:number,h:number){
 if(!Array.isArray(p)||p.length<3||p.length>MAX_CORNERS||p.some(a=>!a||!Number.isFinite(a.x)||!Number.isFinite(a.y)||a.x<0||a.y<0||a.x>w||a.y>h)||planArea(p)<1)return false;
 for(let i=0;i<p.length;i++){const a=p[i],b=p[(i+1)%p.length],prior=p[(i+p.length-1)%p.length];if(eq(a,b)||onEdge(b,prior,a))return false;
  for(let j=i+2;j<p.length;j++){if(i===0&&j===p.length-1)continue;if(intersects(a,b,p[j],p[(j+1)%p.length]))return false;}}
 return true;
}
export function pointInOutline(p:OutlinePoint,poly:readonly OutlinePoint[]){let inside=false;
 for(let i=0;i<poly.length;i++){const a=poly[i],b=poly[(i+1)%poly.length];if(onEdge(p,a,b))return true;
  if((a.y>p.y)!==(b.y>p.y)&&p.x<(b.x-a.x)*(p.y-a.y)/(b.y-a.y)+a.x)inside=!inside;}
 return inside;
}
export function surveyScale(a:OutlinePoint,b:OutlinePoint,meters:number){const px=Math.hypot(b.x-a.x,b.y-a.y),s=meters/px;return px>=1&&Number.isFinite(s)&&meters>=.001&&meters<=100_000?s:null;}

const dist2=(p:OutlinePoint,a:OutlinePoint,b:OutlinePoint)=>{const x=b.x-a.x,y=b.y-a.y,t=Math.min(1,Math.max(0,((p.x-a.x)*x+(p.y-a.y)*y)/(x*x+y*y||1)));return (p.x-a.x-t*x)**2+(p.y-a.y-t*y)**2;};
function simplify(p:OutlinePoint[],eps:number){const mark=new Uint8Array(p.length),stack=[[0,p.length-1]];mark[0]=mark[p.length-1]=1;
 while(stack.length){const [a,b]=stack.pop()!;let best=eps*eps,idx=0;for(let k=a+1;k<b;k++){const d=dist2(p[k],p[a],p[b]);if(d>best){best=d;idx=k;}}if(idx){mark[idx]=1;stack.push([a,idx],[idx,b]);}}
 return p.filter((_,i)=>mark[i]);
}
/** Trace a single, closed, connected ink component; reject open sketches, page-edge frames and unfit polygons.
    No alignment, stretching or architectural interpretation. Return null rather than fabricating missing walls. */
export function findOutline(gray:Uint8Array,w:number,h:number):OutlinePoint[]|null{
 if(w<8||h<8||w*h!==gray.length||gray.length>650_000)return null;
 const edge:number[]=[];for(let i=0;i<w;i++){edge.push(gray[i],gray[(h-1)*w+i]);}for(let i=1;i<h-1;i++)edge.push(gray[i*w],gray[i*w+w-1]);
 edge.sort((a,b)=>a-b);const paper=edge[edge.length>>1],dark=paper>=128;
 const ink=new Int32Array(w*h),todo=new Int32Array(w*h);for(let i=0;i<ink.length;i++)if(dark?gray[i]<paper-42:gray[i]>paper+42)ink[i]=-1;
 const candidates:{id:number;x:number;y:number;r:number;b:number}[]=[];let comp=0;
 function neighbors(i:number,ww:number,hh:number,visit:(k:number)=>void){if(i%ww>0)visit(i-1);if(i%ww<ww-1)visit(i+1);if(i>=ww)visit(i-ww);if(i<ww*(hh-1))visit(i+ww);}
 for(let i=0;i<ink.length;i++)if(ink[i]===-1){const id=++comp;let x=w,y=h,r=0,b=0,n=1;todo[0]=i;ink[i]=id;const push=(k:number)=>{if(ink[k]===-1){ink[k]=id;todo[n++]=k;}};
  for(let t=0;t<n;t++){const k=todo[t],xx=k%w,yy=(k/w)|0;x=Math.min(x,xx);y=Math.min(y,yy);r=Math.max(r,xx);b=Math.max(b,yy);neighbors(k,w,h,push);}
  if(n>=12&&(r-x)*(b-y)>=w*h*.017)candidates.push({id,x,y,r,b});}
 candidates.sort((a,b)=>(b.r-b.x)*(b.b-b.y)-(a.r-a.x)*(a.b-a.y));
 const largest=candidates[0];
 // Never promote a room inside a larger unresolved boundary. Inset sheet frames are not buildings.
 for(const {id,x,y,r,b} of largest?[largest]:[]){
  if(x<=0||y<=0||r>=w-1||b>=h-1)continue;
  const ww=r-x+3,hh=b-y+3,mask=new Uint8Array(ww*hh);let seeds=1,numInk=0;todo[0]=0;mask[0]=2;
  for(let yy=1;yy<hh-1;yy++)for(let xx=1;xx<ww-1;xx++)if(ink[(y+yy-1)*w+x+xx-1]===id){mask[yy*ww+xx]=1;numInk++;}
  const fill=(k:number)=>{if(mask[k]===0){mask[k]=2;todo[seeds++]=k;}};for(let t=0;t<seeds;t++)neighbors(todo[t],ww,hh,fill);
  const inside=mask.length-seeds-numInk;
  if(inside<Math.max(w*h*.009,numInk*.6)||(ww>w*.85&&hh>h*.85&&inside>ww*hh*.86))continue;
  const rivals=candidates.slice(1).filter(c=>c.x<=r&&c.r>=x&&c.y<=b&&c.b>=y);
  if(rivals.some(c=>(c.r-c.x)*(c.b-c.y)>(r-x)*(b-y)*.6))continue;
  const stride=ww+1;let start=-1;const next=new Map<number,number>();
  const add=(a:number,b:number)=>{if(start<0)start=a;if(next.has(a))next.set(a,-1);else next.set(a,b);};
  for(let yy=1;yy<hh-1;yy++)for(let xx=1;xx<ww-1;xx++){const i=yy*ww+xx,k=yy*stride+xx;if(mask[i]===2)continue;
   if(mask[i-ww]===2)add(k,k+1);if(mask[i+1]===2)add(k+1,k+stride+1);if(mask[i+ww]===2)add(k+stride+1,k+stride);if(mask[i-1]===2)add(k+stride,k);}
  let k=start;const loop:OutlinePoint[]=[];do{loop.push({x:x+k%stride-1,y:y+Math.floor(k/stride)-1});k=next.get(k)??-1;}while(k!==start&&k>=0&&loop.length<=next.size);
  if(k!==start||loop.length<4)continue;
  let far=1;for(let i=2;i<loop.length;i++)if(dist2(loop[i],loop[0],loop[0])>dist2(loop[far],loop[0],loop[0]))far=i;
  for(const eps of [1.2,1.8,2.5]){const p=[...simplify(loop.slice(0,far+1),eps).slice(0,-1),...simplify([...loop.slice(far),loop[0]],eps).slice(0,-1)];
   const frame=ww>w*.85&&hh>h*.85&&planArea(p)>(r-x)*(b-y)*.94;
   if(!frame&&isOutline(p,w,h)&&Math.abs(planArea(p)-planArea(loop))<Math.max(10,planArea(loop)*.06))return p;}
 }
 return null;
}
const ext:Record<PlanImage['mime'],string>={'image/png':'png','image/jpeg':'jpg','image/webp':'webp'};
const esc=(s:string)=>s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]!));
export function outlineSvg(p:Blueprint){const {width:w,height:h}=p.source;return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}"><title>${esc(p.source.name)} — ${p.checked?'reviewed outline':'draft outline'}</title><polygon points="${p.points.map(a=>`${a.x},${a.y}`).join(' ')}" fill="#e5f1ef" stroke="#214b4c" stroke-width="${Math.max(w,h)/380}"/>${p.markers.map((m,i)=>`<circle cx="${m.x}" cy="${m.y}" r="${w/95}" fill="#246b5f"/><text x="${m.x+w/65}" y="${m.y}" font-size="${Math.max(w,h)/65}" font-family="sans-serif">${i+1}. ${esc(m.label)}</text>`).join('')}</svg>`;}
export function confirmedExterior(p:Blueprint|undefined):boolean{return p?.checked===true&&Boolean(p.source)&&isOutline(p.points,p.source.width,p.source.height);}
export function blueprintFiles(p:Blueprint|undefined):Record<string,string|Uint8Array>{if(!p)return {};return {
 [`blueprint/original.${ext[p.source.mime]}`]:Uint8Array.from(atob(p.source.dataUrl.split(',')[1]),ch=>ch.charCodeAt(0)),
 ...(confirmedExterior(p)?{'blueprint/outline.svg':outlineSvg(p)}:{}),
 'blueprint/plan.json':JSON.stringify({...p,source:{...p.source,dataUrl:undefined}},null,2),
 'blueprint/README.txt':`Source sheet: ${p.source.name}\n${p.checked?'Outline marked reviewed against source.':'Draft — outline not reviewed against source.'}\n${p.metersPerPixel?`User-supplied scale: ${p.metersPerPixel} m per image pixel.`:'Not calibrated; no field dimensions.'}\n3D is a planning model of the perimeter, not a survey or engineered drawing. Verify scale and construction details on site.\n`,
 };}
export function imageType(bytes:Uint8Array):PlanImage['mime']|null{
 if([137,80,78,71,13,10,26,10].every((v,i)=>bytes[i]===v))return 'image/png';
 if(bytes[0]===255&&bytes[1]===216&&bytes[2]===255)return 'image/jpeg';
 if(String.fromCharCode(...bytes.slice(0,4))==='RIFF'&&String.fromCharCode(...bytes.slice(8,12))==='WEBP')return 'image/webp';
 return null;
}
export const MAX_BLUEPRINT_BACKUP=2_760_000;
/** Restore only the explicit blueprint schema. No HTML, SVG inputs, remote URLs, or inferred scale. */
export function parseBlueprintBackup(raw:string):Blueprint{
 if(raw.length>MAX_BLUEPRINT_BACKUP)throw Error('Blueprint backup is too large.');
 const shell=JSON.parse(raw) as {format?:string;blueprint?:Blueprint};const p=shell?.blueprint,s=p?.source;
 if(shell?.format!=='network-atlas-blueprint-v1'||!p||!s||typeof s.name!=='string'||s.name.length>160||!Object.hasOwn(ext,s.mime)||!Number.isInteger(s.width)||!Number.isInteger(s.height)||s.width<8||s.height<8||s.width*s.height>40_000_000||typeof s.dataUrl!=='string')throw Error('This is not a Network Atlas blueprint backup.');
 const pre=`data:${s.mime};base64,`,body=s.dataUrl.slice(pre.length),pad=body.endsWith('==')?2:body.endsWith('=')?1:0;
 if(!s.dataUrl.startsWith(pre)||!body||body.length%4!==0||body.length*3/4-pad>MAX_PLAN_BYTES||!/^[A-Za-z0-9+/]+={0,2}$/.test(body)||imageType(Uint8Array.from(atob(body.slice(0,16)),c=>c.charCodeAt(0)))!==s.mime)throw Error('The original image in this backup is invalid.');
 const valid=(a:OutlinePoint)=>a&&Number.isFinite(a.x)&&Number.isFinite(a.y)&&a.x>=0&&a.y>=0&&a.x<=s.width&&a.y<=s.height;
 if(!Array.isArray(p.points)||(p.points.length&&!isOutline(p.points,s.width,s.height))||!Array.isArray(p.markers)||p.markers.length>60||!p.markers.every(m=>valid(m)&&typeof m.id==='string'&&m.id.length<=80&&typeof m.label==='string'&&m.label.length>0&&m.label.length<=70&&MARKER_KINDS.includes(m.kind))||new Set(p.markers.map(m=>m.id)).size!==p.markers.length)throw Error('Invalid outline or field markers in the backup.');
 if(!Number.isFinite(p.wallM)||p.wallM<1||p.wallM>30)throw Error('Invalid wall height in the backup.');
 const ref=p.reference,scale=ref&&valid(ref.a)&&valid(ref.b)?surveyScale(ref.a,ref.b,ref.meters):null;
 if(ref&&!scale)throw Error('Invalid scale reference in the backup.');
 const view=p.view==='original'||p.view==='trace'||(p.view==='3d'&&p.checked===true&&p.points.length)?p.view:undefined;
 return {...(view&&{view}),source:{name:s.name,mime:s.mime,dataUrl:s.dataUrl,width:s.width,height:s.height},points:p.points.map(({x,y})=>({x,y})),checked:p.checked===true&&p.points.length>0,wallM:p.wallM,markers:p.markers.map(({id,x,y,kind,label})=>({id,x,y,kind,label})),...(scale&&ref?{metersPerPixel:scale,reference:{a:{x:ref.a.x,y:ref.a.y},b:{x:ref.b.x,y:ref.b.y},meters:ref.meters}}:{})};
}
export async function verifyPlanImage(p:PlanImage):Promise<void>{
 const img=new Image();img.src=p.dataUrl;
 try{await img.decode();}catch{throw Error('The saved blueprint image could not be decoded.');}
 if(img.naturalWidth!==p.width||img.naturalHeight!==p.height)throw Error('Saved blueprint dimensions do not match the original image.');
}
export async function restoreBlueprintBackup(raw:string):Promise<Blueprint>{
 const p=parseBlueprintBackup(raw);await verifyPlanImage(p.source);return p;
}
export async function loadPlanImage(file:File):Promise<{source:PlanImage;points:OutlinePoint[]}>{
 if(file.size<1||file.size>MAX_PLAN_BYTES)throw Error('Choose a PNG, JPG or WebP up to 2 MB. Keep your full-resolution drawing separately if you need to downsample it.');
 const mime=imageType(new Uint8Array(await file.slice(0,12).arrayBuffer()));if(!mime)throw Error('Use a PNG, JPG or WebP image. Export the drawing page as an image first; PDF and CAD are not supported here.');
 const dataUrl=await new Promise<string>((ok,bad)=>{const rd=new FileReader();rd.onerror=()=>bad(Error('Could not read this file.'));rd.onload=()=>ok(String(rd.result));rd.readAsDataURL(new Blob([file],{type:mime}));});
 const img=await new Promise<HTMLImageElement>((ok,bad)=>{const i=new Image();i.onload=()=>ok(i);i.onerror=()=>bad(Error('Could not decode this image.'));i.src=dataUrl;});
 const width=img.naturalWidth,height=img.naturalHeight;if(width<8||height<8||width*height>40_000_000)throw Error('Choose an image between 8 pixels per side and 40 megapixels.');
 const scale=Math.min(1,620/Math.max(width,height)),w=Math.max(1,Math.round(width*scale)),h=Math.max(1,Math.round(height*scale));
 const c=document.createElement('canvas');c.width=w;c.height=h;const g=c.getContext('2d',{willReadFrequently:true});if(!g)throw Error('Image preview is unavailable in this browser.');
 g.fillStyle='#fff';g.fillRect(0,0,w,h);g.drawImage(img,0,0,w,h);const rgba=g.getImageData(0,0,w,h).data,gray=new Uint8Array(w*h);
 for(let i=0;i<gray.length;i++)gray[i]=.2126*rgba[i*4]+.7152*rgba[i*4+1]+.0722*rgba[i*4+2];
 const points=(findOutline(gray,w,h)??[]).map(p=>({x:p.x*width/w,y:p.y*height/h}));return {source:{name:file.name.slice(0,160),mime,dataUrl,width,height},points};
}
