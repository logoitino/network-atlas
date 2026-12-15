/* Pure helpers for intuitive Connections cable interactions:
   - pickDropPortForCable: when a user drags/clicks a cable onto a device body (not just a tiny port dot),
     automatically pick the best free compatible data port on that device.
   - pickAutoPortForDevice: same smart port picking for Automatic connection mode.
   - toggleCableSelection: single-click select or Shift-click multi-select cables on the canvas. */
import {cableTypesForPair,endpointConnectorText,ports,type Board,type CableType,type Endpoint} from './board.ts';
import {cableAt} from './builderGuide.ts';
import {acceptsCable} from './liveGuide.ts';

const preferData=(dv:Board['devices'][number],candidates:string[])=>
 candidates.find(p=>!/mgmt|console|oob|idrac|ipmi|bmc|pwr|power/i.test(endpointConnectorText(dv,p)))??candidates[0]??null;

/** Pick the first free compatible port on `deviceId` for `type` (preferring non-management data ports first). */
export function pickDropPortForCable(board:Board,deviceId:string,type:CableType,from?:Endpoint|null):string|null{
 if(from&&from.device===deviceId)return null;
 const dv=board.devices.find(d=>d.id===deviceId);
 if(!dv)return null;
 const candidates=ports(dv).filter(p=>{
  const e={device:deviceId,port:p};
  if(cableAt(board,e))return false;
  return acceptsCable(board,e,type).ok;
 });
 return preferData(dv,candidates);
}

/** Pick the first free port on `deviceId` for Automatic connection mode (compatible with `from` if already set). */
export function pickAutoPortForDevice(board:Board,deviceId:string,from?:Endpoint|null):string|null{
 if(from&&from.device===deviceId)return null;
 const dv=board.devices.find(d=>d.id===deviceId);
 if(!dv)return null;
 const candidates=ports(dv).filter(p=>{
  const e={device:deviceId,port:p};
  if(cableAt(board,e))return false;
  return from?cableTypesForPair(board,from,e).length>0:true;
 });
 return preferData(dv,candidates);
}

/** Update selected cable IDs on click (plain click selects one; Shift-click toggles membership). */
export function toggleCableSelection(current:readonly string[],id:string,additive:boolean):string[]{
 if(!additive)return [id];
 return current.includes(id)?current.filter(x=>x!==id):[...current,id];
}

/** Resolve a Logical Diagram link id (`c.id` or `po:...#<cableId>`) back to its real board cable id, or null for virtual/grouped links. */
export function diagramLinkCableId(linkId:string,board:Board):string|null{
 const raw=linkId.includes('#')?linkId.slice(linkId.indexOf('#')+1):linkId;
 return board.cables.some(c=>c.id===raw)?raw:null;
}

export type MagneticPortCandidate={endpoint:Endpoint;cx:number;cy:number;w:number;h:number};

/**
 * Tight magnetic snap onto a compatible free port, tuned for closely-packed switch ports:
 * - Snap-IN: cursor must almost cover the port itself (≤ 1.15× half-size, clamped to ≤ 45% of
 *   the nearest same-device neighbor pitch so adjacent ports never steal focus).
 * - Pull-OUT hysteresis: once snapped to `prev`, stays seated up to ≤ 1.45× half-size
 *   (clamped to ≤ 58% of neighbor pitch) unless another port's snap-in zone is closer,
 *   so the user can pull the plug cleanly back out of the port without fighting it.
 */
export function findMagneticPort(
 pt:{x:number;y:number},
 candidates:readonly MagneticPortCandidate[],
 prev?:Endpoint|null,
):MagneticPortCandidate|null{
 if(!candidates.length)return null;
 // Precompute axis-specific same-device neighbor pitches (matching portHitBox) so wide 2-row cages
 // keep full left/right snap width without dead zones while dense rows never steal neighbor focus.
 const pitches=(i:number)=>{
  const c=candidates[i];let bx=Infinity,by=Infinity;
  for(let j=0;j<candidates.length;j++){
   if(i===j||candidates[j].endpoint.device!==c.endpoint.device)continue;
   const o=candidates[j],dx=Math.abs(o.cx-c.cx),dy=Math.abs(o.cy-c.cy);
   if(dy<(c.h+o.h)*0.5&&dx>0&&dx<bx)bx=dx;
   if(dx<(c.w+o.w)*0.5&&dy>0&&dy<by)by=dy;
  }
  return [bx,by] as const;
 };
 let snapHit:{c:MagneticPortCandidate;d:number}|null=null;
 let heldHit:MagneticPortCandidate|null=null;
 for(let i=0;i<candidates.length;i++){
  const c=candidates[i];
  const dx=Math.abs(pt.x-c.cx),dy=Math.abs(pt.y-c.cy);
  const hx=Math.max(c.w*0.5,4),hy=Math.max(c.h*0.5,4);
  const [nbX,nbY]=pitches(i);
  const inX=Math.min(hx*1.15,nbX*0.45),inY=Math.min(hy*1.15,nbY*0.45);
  if(dx<=inX&&dy<=inY){
   const d=Math.hypot(dx,dy);
   if(!snapHit||d<snapHit.d)snapHit={c,d};
  }
  if(prev&&prev.device===c.endpoint.device&&prev.port===c.endpoint.port){
   const outX=Math.min(hx*1.45,nbX*0.58),outY=Math.min(hy*1.45,nbY*0.58);
   if(dx<=outX&&dy<=outY)heldHit=c;
  }
 }
 if(snapHit)return snapHit.c;
 return heldHit;
}

/** Decide whether a pointer press on a plugged cable is close enough to end A or B to pull that plug out of its port. */
export function pickPullOutEnd(
 pt:{x:number;y:number},
 endA:{x:number;y:number},
 endB:{x:number;y:number},
 maxDist=24,
):'a'|'b'|null{
 const da=Math.hypot(pt.x-endA.x,pt.y-endA.y),db=Math.hypot(pt.x-endB.x,pt.y-endB.y);
 if(da>maxDist&&db>maxDist)return null;
 return da<=db?'a':'b';
}
