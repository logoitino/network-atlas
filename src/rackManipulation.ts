import {at,deviceUnits,isShelf,make,mountIssue,placeOnShelf,shelfUnitsFor,ZERO_U_MODELS,type Board,type Device} from './board.ts';

const nativeUnits=(d:Device)=>deviceUnits({...d,shelfU:undefined});
const isZeroU=(d:Pick<Device,'modelKey'>)=>ZERO_U_MODELS.has(d.modelKey??'');
const shelfRiderOf=(board:Board,shelf:Device)=>isShelf(shelf)&&shelf.rack?board.devices.find(x=>x.id!==shelf.id&&x.rack===shelf.rack&&Boolean(x.shelfU)&&!nativeUnits(x)&&x.unit===shelf.unit+deviceUnits(shelf)):undefined;
const clearRider=(d:Device):Device=>{const n:Device={...d,rack:'',unit:1};delete n.shelfU;delete n.zeroU;delete n.stackOn;delete n.stackBackplane;return n;};
const syncRackSite=(d:Device,rack:{site?:string;zone?:string}|undefined):Device=>{const n:Device={...d};delete n.stackOn;delete n.stackBackplane;if(rack?.site){n.site=rack.site;if(rack.zone)n.zone=rack.zone;else delete n.zone;}return n;};

export type RackDrop={rack:string;unit:number};
export type RackDropGeometry={centerX:number;halfWidth:number;base:number;unitHeight:number};
/** Pointer coordinates are in the rack's local face plane, so front/rear and rotated rows share one U rule. */
export function rackDropAt(board:Board,device:Device,p:{rack:string;x:number;y:number},g:RackDropGeometry):(RackDrop&{issue:string})|null{
 const rack=board.racks.find(r=>r.id===p.rack);
 if(!rack||![p.x,p.y,g.centerX,g.halfWidth,g.base,g.unitHeight].every(Number.isFinite)||g.halfWidth<=0||g.unitHeight<=0||Math.abs(p.x-g.centerX)>g.halfWidth||p.y<g.base||p.y>g.base+rack.units*g.unitHeight)return null;
 const unit=Math.round((p.y-g.base)/g.unitHeight-deviceUnits(device)/2+1);
 return {rack:rack.id,unit,issue:deviceUnits(device)===0?'This device uses a side channel or a shelf, rather than a rack U slot.':mountIssue(board,device,rack.id,unit)};
}
/** Revalidate on release: an occupied or removed rack may have changed since the visual preview. Cables retain their ports.
    Moving or removing a shelf cleanly unracks any desktop rider sitting on it so saved boards never carry orphaned shelfU entries. */
export function applyRackDrop(board:Board,id:string,drop:RackDrop):{board:Board;issue:string}{
 const device=at(board,id);if(!device)return {board,issue:'The device is no longer in this workspace.'};
 const issue=mountIssue(board,device,drop.rack,drop.unit);if(issue)return {board,issue};
 const rider=shelfRiderOf(board,device);
 const movedAway=Boolean(rider&&(drop.rack!==device.rack||drop.unit!==device.unit));
 const rack=board.racks.find(r=>r.id===drop.rack);
 const baseNext:Device={...device,rack:drop.rack,unit:drop.rack?drop.unit:1};
 const next:Device=rack?syncRackSite(baseNext,rack):clearRider(baseNext);
 return {board:{...board,devices:board.devices.map(d=>d.id===id?next:movedAway&&d.id===rider!.id?clearRider(d):d)},issue:''};
}

/** Find the closest valid open U slot in `rackId` for `device` (prefers `preferredUnit` if supplied, else top-down for switches/patch and bottom-up for servers/power). */
export function findOpenRackUnit(board:Board,rackId:string,device:Device,preferredUnit?:number):number|null{
 const rack=board.racks.find(r=>r.id===rackId);if(!rack)return null;
 const h=deviceUnits(device);if(h<=0)return null;
 const maxU=rack.units-h+1;if(maxU<1)return null;
 const order:number[]=[];
 if(preferredUnit!==undefined&&Number.isFinite(preferredUnit)){
  const base=Math.max(1,Math.min(maxU,Math.round(preferredUnit)));
  for(let delta=0;delta<=rack.units;delta++){
   if(base+delta<=maxU)order.push(base+delta);
   if(delta>0&&base-delta>=1)order.push(base-delta);
  }
 }else if(device.kind==='switch'||device.kind==='patch'||device.kind==='router'||device.kind==='firewall'){
  for(let u=maxU;u>=1;u--)order.push(u);
 }else{
  for(let u=1;u<=maxU;u++)order.push(u);
 }
 for(const u of order)if(!mountIssue(board,device,rackId,u))return u;
 return null;
}

/** Nudge a racked device Up (+1) or Down (-1) to the next valid open U slot in the same rack (jumps over occupied gear and keeps shelf+rider paired). */
export function nudgeDeviceUnit(board:Board,deviceId:string,dir:1|-1):{board:Board;unit:number;issue:string}{
 const d=at(board,deviceId);
 if(!d||!d.rack)return {board,unit:1,issue:'Mount this device in a rack first.'};
 const rack=board.racks.find(r=>r.id===d.rack);
 if(!rack)return {board,unit:1,issue:'Rack not found.'};
 const h=deviceUnits(d);
 if(h<=0)return {board,unit:d.unit,issue:`${d.name} does not occupy rack U slots.`};
 // Shelf + desktop rider move together whether the user nudges the rider OR the shelf itself
 const baseShelf=d.shelfU&&!nativeUnits(d)
  ?board.devices.find(s=>s.id!==d.id&&isShelf(s)&&s.rack===d.rack&&s.unit+deviceUnits(s)===d.unit)
  :isShelf(d)?d:undefined;
 const rider=baseShelf?(baseShelf.id===d.id?shelfRiderOf(board,d):d):undefined;
 if(baseShelf&&rider){
  const sh=deviceUnits(baseShelf),rh=deviceUnits(rider),total=sh+rh;
  for(let su=baseShelf.unit+dir;su>=1&&su+total-1<=rack.units;su+=dir){
   const clash=board.devices.some(x=>x.id!==rider.id&&x.id!==baseShelf.id&&x.rack===d.rack&&deviceUnits(x)>0&&su<x.unit+deviceUnits(x)&&x.unit<su+total);
   if(!clash){
    const next={...board,devices:board.devices.map(x=>x.id===baseShelf.id?{...x,unit:su}:x.id===rider.id?{...x,unit:su+sh}:x)};
    return {board:next,unit:d.id===baseShelf.id?su:su+sh,issue:''};
   }
  }
  return {board,unit:d.unit,issue:dir>0?`${d.name} is already at the highest open U in ${rack.name}.`:`${d.name} is already at the lowest open U in ${rack.name}.`};
 }
 for(let u=d.unit+dir;u>=1&&u+h-1<=rack.units;u+=dir){
  if(!mountIssue(board,d,d.rack,u)){
   const res=applyRackDrop(board,deviceId,{rack:d.rack,unit:u});
   return {board:res.board,unit:u,issue:res.issue};
  }
 }
 return {board,unit:d.unit,issue:dir>0?`${d.name} is already at the highest open U in ${rack.name}.`:`${d.name} is already at the lowest open U in ${rack.name}.`};
}

/** Remove any device cleanly from its rack (or shelf) back to the staging bench / desk, keeping all cables intact; unracks any desktop rider sitting on a removed shelf. */
export function unrackDevice(board:Board,deviceId:string):{board:Board;message:string}{
 const d=at(board,deviceId);
 if(!d)return {board,message:'Device not found.'};
 if(!d.rack&&!d.zeroU&&!d.shelfU)return {board,message:`${d.name} is already off-rack.`};
 const rider=shelfRiderOf(board,d);
 const nextBoard:Board={...board,devices:board.devices.map(x=>x.id===deviceId||x.id===rider?.id?clearRider(x):x)};
 return {board:nextBoard,message:rider?`Removed ${d.name} (and ${rider.name} on it) from rack onto staging bench / desk.`:`Removed ${d.name} from rack onto staging bench / desk.`};
}

/** Mount ANY device into a rack: 0U side-channel gear mounts on left/right side channel, rackable gear lands in the best open U, and desktop units auto-mount onto an existing or newly installed 1U vented shelf. */
export function placeOnRackWithAutoShelf(board:Board,deviceId:string,rackId:string):{board:Board;message:string;ok:boolean}{
 const d=at(board,deviceId),rack=board.racks.find(x=>x.id===rackId);
 if(!d||!rack)return {board,message:'Choose a device and a rack.',ok:false};
 if(isZeroU(d)){
  const leftUsed=board.devices.some(x=>x.id!==d.id&&x.rack===rackId&&x.zeroU?.side==='left');
  const side:'left'|'right'=leftUsed?'right':'left';
  const next=syncRackSite({...d,rack:rackId,unit:1,zeroU:{side}},rack);delete next.shelfU;
  return {board:{...board,devices:board.devices.map(x=>x.id===deviceId?next:x)},message:`Mounted ${d.name} 0U on the ${side} side channel of ${rack.name}.`,ok:true};
 }
 const nativeU=nativeUnits(d);
 if(nativeU>0){
  const u=findOpenRackUnit(board,rackId,d);
  if(u===null){
   const stdWhy=mountIssue(board,d,rackId,1);
   return {board,message:stdWhy&&!/overlap/.test(stdWhy)?stdWhy:`No ${nativeU}U slot available in ${rack.name}.`,ok:false};
  }
  const r=applyRackDrop(board,deviceId,{rack:rackId,unit:u});
  return r.issue?{board,message:r.issue,ok:false}:{board:r.board,message:`Mounted ${d.name} in ${rack.name} at U${u}.`,ok:true};
 }
 // Desktop unit: try existing shelves in this rack first
 for(const s of board.devices.filter(x=>x.rack===rackId&&isShelf(x))){
  const res=placeOnShelf(board,deviceId,s.id);
  if(res.board){
   const synced:Board={...res.board,devices:res.board.devices.map(x=>x.id===deviceId?syncRackSite(x,rack):x)};
   return {board:synced,message:`Placed ${d.name} on ${s.name} in ${rack.name} (U${s.unit+deviceUnits(s)}).`,ok:true};
  }
 }
 // Otherwise install a 1U cantilever shelf in the first open (1 + needU) block and place the desktop unit right on top
 const needU=shelfUnitsFor(d),blockU=1+needU;
 let shelfU:number|null=null;
 for(let u=Math.min(rack.units-blockU+1,Math.max(1,Math.floor(rack.units/2)));u>=1;u--){
  const busy=board.devices.some(x=>x.id!==d.id&&x.rack===rackId&&deviceUnits(x)>0&&u<x.unit+deviceUnits(x)&&x.unit<u+blockU);
  if(!busy){shelfU=u;break;}
 }
 if(shelfU===null){
  for(let u=1;u<=rack.units-blockU+1;u++){
   const busy=board.devices.some(x=>x.id!==d.id&&x.rack===rackId&&deviceUnits(x)>0&&u<x.unit+deviceUnits(x)&&x.unit<u+blockU);
   if(!busy){shelfU=u;break;}
  }
 }
 if(shelfU===null)return {board,message:`No ${blockU}U space in ${rack.name} for a 1U shelf + ${d.name}.`,ok:false};
 const shelfCount=board.devices.filter(isShelf).length;
 const shelf:Device={...make('patch',board.devices.length),name:`Shelf ${shelfCount+1}`,modelKey:'shelf-1u-cantilever',rack:rackId,unit:shelfU,...(rack.site?{site:rack.site,...(rack.zone?{zone:rack.zone}:{})}:{})};
 const withShelf:Board={...board,devices:[...board.devices,shelf]};
 const placed=placeOnShelf(withShelf,deviceId,shelf.id);
 if(!placed.board)return {board,message:placed.reason,ok:false};
 const synced:Board={...placed.board,devices:placed.board.devices.map(x=>x.id===deviceId?syncRackSite(x,rack):x)};
 return {board:synced,message:`Installed 1U shelf at U${shelfU} in ${rack.name} and placed ${d.name} on top (U${shelfU+1}).`,ok:true};
}
