/* Guided-tour hooks ("Walk me through this design"): one API the learn agent's narration calls, served by whichever
   view is on screen — the 3D city registers here when mounted, the 2D map (UX) can register too. Each call eases the
   camera to its target with the World spring, adds a subtle highlight once the camera has arrived, and resolves when
   it has. A call made while no view is registered waits (up to `timeoutMs`) for one to mount. */
export type TourResult={ok:boolean;reason?:string;/** which view served the call */host?:string;/** something the narration may say (e.g. the devices are in no building yet) */note?:string};
export interface TourHost{
 name:string;
 focusDevice(id:string):Promise<TourResult>;
 /** `'__outside'` frames the devices that are in no building */focusBuilding(siteId:string):Promise<TourResult>;
 focusPath(deviceIds:readonly string[]):Promise<TourResult>;
 clear():void;
 /** false while the host's view is hidden (another tab) */visible?():boolean;
}
const hosts:TourHost[]=[];const waiters=new Set<()=>void>();
export function registerTourHost(h:TourHost):()=>void{hosts.push(h);for(const w of [...waiters])w();return ()=>{const i=hosts.indexOf(h);if(i>=0)hosts.splice(i,1);};}
function current():TourHost|undefined{for(let i=hosts.length-1;i>=0;i--){const h=hosts[i];if(!h.visible||h.visible())return h;}return undefined;}
function withHost(run:(h:TourHost)=>Promise<TourResult>,timeoutMs=4000):Promise<TourResult>{
 const h=current();if(h)return run(h).then(r=>({...r,host:h.name}));
 return new Promise(res=>{const done=()=>{const x=current();if(!x)return;waiters.delete(done);clearTimeout(t);run(x).then(r=>res({...r,host:x.name}));};
  const t=setTimeout(()=>{waiters.delete(done);res({ok:false,reason:'No map or 3D view is open'});},timeoutMs);waiters.add(done);});
}
export const tour={
 focusDevice:(id:string,o?:{timeoutMs?:number})=>withHost(h=>h.focusDevice(id),o?.timeoutMs),
 focusBuilding:(siteId:string,o?:{timeoutMs?:number})=>withHost(h=>h.focusBuilding(siteId),o?.timeoutMs),
 focusPath:(ids:readonly string[],o?:{timeoutMs?:number})=>withHost(h=>h.focusPath(ids),o?.timeoutMs),
 clear:()=>{for(const h of hosts)h.clear();},
 hosts:()=>hosts.map(h=>h.name),
};
declare global{interface Window{__atlasTour?:typeof tour}}
if(typeof window!=='undefined')window.__atlasTour=tour;
