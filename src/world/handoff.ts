import type {Board,Device} from '../board.ts';

export type WorkspaceArrival={page:'network'|'datacenter';surface:'2d-map'|'3d-bench'|'3d-racks'|'floor';ids:string[];siteId?:string;zoneId?:string;openInspector:boolean};
export type WorldTarget={deviceId:string}|{siteId:string};
type Modes={bench3D:boolean;racks3D:boolean;dcFloor:boolean};

const siteById=(b:Board,id?:string)=>id?b.sites?.find(s=>s.id===id):undefined;
const deviceSite=(b:Board,d:Device)=>siteById(b,d.site)??siteById(b,b.racks.find(r=>r.id===d.rack)?.site);

/** Preserve the device ID and preferred destination view; a floor overview is not a device inspector. */
export function planWorkspaceArrival(b:Board,target:WorldTarget,modes:Modes):WorkspaceArrival|undefined{
 const d='deviceId' in target?b.devices.find(x=>x.id===target.deviceId):undefined;
 const site='siteId' in target?siteById(b,target.siteId):d?deviceSite(b,d):undefined;
 if('deviceId' in target?!d:!site)return;
 const page=site?.kind==='datacenter'?'datacenter':'network';
 const surface=page==='network'?(modes.bench3D?'3d-bench':'2d-map'):(!d&&modes.dcFloor?'floor':modes.racks3D?'3d-racks':'2d-map');
 const ids=d?[d.id]:b.devices.filter(x=>deviceSite(b,x)?.id===site?.id).map(x=>x.id);
 const rack=d?.rack?b.racks.find(r=>r.id===d.rack&&r.site===site?.id):undefined;
 const zoneId=site?.zones?.find(z=>z.id===(d?.zone??rack?.zone))?.id;
 return {page,surface,ids,openInspector:Boolean(d),...(site?{siteId:site.id}:{}),...(zoneId?{zoneId}:{})};
}

/** A device newly mounted in a located rack belongs to the same building and room; an unlocated rack says nothing. */
export function inheritRackLocation(b:Board,d:Device):Device{
 const rack=d.rack?b.racks.find(r=>r.id===d.rack):undefined,site=siteById(b,rack?.site);
 if(!rack||!site)return d;
 const zone=site.zones?.find(z=>z.id===rack.zone)?.id;
 if(d.site===site.id&&d.zone===zone)return d;
 const {zone:_zone,...rest}=d;return {...rest,site:site.id,...(zone?{zone}:{})};
}

/** Compare the edited board with its predecessor so ordinary edits do not override explicit room assignments. */
export function syncRackArrivals(previous:Board,next:Board):Board{
 if(next.devices===previous.devices||!next.sites?.length||!next.racks.some(r=>r.site))return next;
 const before=new Map(previous.devices.map(d=>[d.id,d.rack]));let changed=false;
 const devices=next.devices.map(d=>{if(!d.rack||before.get(d.id)===d.rack)return d;const n=inheritRackLocation(next,d);changed||=n!==d;return n;});
 return changed?{...next,devices}:next;
}

/** How far left a device label may slide to clear an obstacle (like a diagonal site-hull border); accounts for the +20 px role-badge shift. */
export function labelSlideLeftMax(own:{left:number;right:number}|undefined,label:{left:number;right:number}):number{
 if(!own)return 0;
 return Math.max(0,label.right-own.right,(own.right-own.left)*.45);
}
