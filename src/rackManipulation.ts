import {at,deviceUnits,mountIssue,type Board,type Device} from './board.ts';

export type RackDrop={rack:string;unit:number};
export type RackDropGeometry={centerX:number;halfWidth:number;base:number;unitHeight:number};
/** Pointer coordinates are in the rack's local face plane, so front/rear and rotated rows share one U rule. */
export function rackDropAt(board:Board,device:Device,p:{rack:string;x:number;y:number},g:RackDropGeometry):(RackDrop&{issue:string})|null{
 const rack=board.racks.find(r=>r.id===p.rack);
 if(!rack||![p.x,p.y,g.centerX,g.halfWidth,g.base,g.unitHeight].every(Number.isFinite)||g.halfWidth<=0||g.unitHeight<=0||Math.abs(p.x-g.centerX)>g.halfWidth||p.y<g.base||p.y>g.base+rack.units*g.unitHeight)return null;
 const unit=Math.round((p.y-g.base)/g.unitHeight-deviceUnits(device)/2+1);
 return {rack:rack.id,unit,issue:deviceUnits(device)===0?'This device uses a side channel or a shelf, rather than a rack U slot.':mountIssue(board,device,rack.id,unit)};
}
/** Revalidate on release: an occupied or removed rack may have changed since the visual preview. Cables retain their ports. */
export function applyRackDrop(board:Board,id:string,drop:RackDrop):{board:Board;issue:string}{
 const device=at(board,id);if(!device)return {board,issue:'The device is no longer in this workspace.'};
 const issue=mountIssue(board,device,drop.rack,drop.unit);if(issue)return {board,issue};
 const rack=board.racks.find(r=>r.id===drop.rack),next:Device={...device,rack:drop.rack,unit:drop.rack?drop.unit:1};
 if(rack){delete next.stackOn;delete next.stackBackplane;if(rack.site){next.site=rack.site;if(rack.zone)next.zone=rack.zone;else delete next.zone;}}
 return {board:{...board,devices:board.devices.map(d=>d.id===id?next:d)},issue:''};
}
