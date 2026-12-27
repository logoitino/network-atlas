/* Guided-tour hooks ("Walk me through this design"): one API the learn agent's narration calls, served by whichever
   view is on screen — the 3D city registers here when mounted, the 2D map (UX) can register too. Each call eases the
   camera to its target with the World spring, adds a subtle highlight once the camera has arrived, and resolves when
   it has. A call made while no view is registered waits (up to `timeoutMs`) for one to mount. */
export type TourResult={ok:boolean;reason?:string;/** which view served the call */host?:string;/** something the narration may say (e.g. the devices are in no building yet) */note?:string};
export interface TourHost{
 name:string;
 focusDevice(id:string):Promise<TourResult>;
 /** `'__outside'` frames the devices that are in no building */focusBuilding(siteId:string):Promise<TourResult>;
 /** `blocked`: the traffic stopped at the last device */focusPath(deviceIds:readonly string[],o?:{blocked?:boolean}):Promise<TourResult>;
 /** v76: one room of a building */focusRoom?(siteId:string,zoneId:string):Promise<TourResult>;
 clear():void;
 /** false while the host's view is hidden (another tab) */visible?():boolean;
}
const hosts:TourHost[]=[];const waiters=new Set<()=>void>();
export function registerTourHost(h:TourHost):()=>void{hosts.push(h);for(const w of [...waiters])w();return ()=>{const i=hosts.indexOf(h);if(i>=0)hosts.splice(i,1);};}
type TourOptions={timeoutMs?:number;host?:string;signal?:AbortSignal};
function current(name?:string):TourHost|undefined{for(let i=hosts.length-1;i>=0;i--){const h=hosts[i];if((!name||h.name===name)&&(!h.visible||h.visible()))return h;}return undefined;}
function withHost(run:(h:TourHost)=>Promise<TourResult>,{timeoutMs=4000,host,signal}:TourOptions={}):Promise<TourResult>{
 const cancelled={ok:false,reason:'View changed before arrival'};
 if(signal?.aborted)return Promise.resolve(cancelled);
 const serve=(h:TourHost)=>Promise.resolve().then<TourResult>(()=>signal?.aborted?cancelled:run(h).then(r=>({...r,host:h.name}))).catch(()=>({ok:false,reason:'Could not frame the target',host:h.name}));
 const h=current(host);if(h)return serve(h);
 return new Promise(res=>{const clean=()=>{waiters.delete(done);clearTimeout(t);signal?.removeEventListener('abort',abort);};
  const done=()=>{const x=current(host);if(!x)return;clean();void serve(x).then(res);};
  const abort=()=>{clean();res(cancelled);};
  const t=setTimeout(()=>{clean();res({ok:false,reason:'No map or 3D view is open'});},timeoutMs);waiters.add(done);signal?.addEventListener('abort',abort,{once:true});});
}
export const tour={
 focusDevice:(id:string,o?:TourOptions)=>withHost(h=>h.focusDevice(id),o),
 focusBuilding:(siteId:string,o?:TourOptions)=>withHost(h=>h.focusBuilding(siteId),o),
 focusPath:(ids:readonly string[],o?:TourOptions&{blocked?:boolean})=>withHost(h=>h.focusPath(ids,{blocked:o?.blocked}),o),
 focusRoom:(siteId:string,zoneId:string,o?:TourOptions)=>withHost(h=>h.focusRoom?h.focusRoom(siteId,zoneId):h.focusBuilding(siteId),o),
 clear:()=>{for(const h of hosts)h.clear();},
 hosts:()=>hosts.map(h=>h.name),
};
declare global{interface Window{__atlasTour?:typeof tour}}
if(typeof window!=='undefined')window.__atlasTour=tour;
