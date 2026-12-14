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
