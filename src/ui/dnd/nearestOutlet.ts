/* Nearest free outlet for a power cord: same feed as the PSU (PSU 1 → A, PSU 2 → B, alternating), same rack first,
   then the outlet closest in height to the device (0U strips run the full rack height; 1U PDUs sit at their U). */
import type {Board,Device} from '../../board';
import {servicePort,pduFeed} from '../../service';
import {deviceUnits} from '../../board';
import {panelSpec} from '../../Faceplate';

type Target={device:Device;port:{port:string;label:string;y:number}};
const mmPerU=(b:Board,rack:string)=>b.racks.find(r=>r.id===rack)?.standard==='orv3'?48:44.45;
/** Height of a point below the rack top, in mm. */
function deviceHeightMm(b:Board,d:Device):number|undefined{
 const r=b.racks.find(x=>x.id===d.rack);if(!r)return undefined;const mm=mmPerU(b,r.id),u=Math.max(1,deviceUnits(d));
 return (r.units-(d.unit+u-1))*mm+u*mm/2;
}
function outletHeightMm(b:Board,pdu:Device,y:number):number|undefined{
 const r=b.racks.find(x=>x.id===pdu.rack);if(!r)return undefined;
 if(pdu.zeroU){const h=panelSpec(pdu).h||600,stripMm=1829,rackMm=r.units*mmPerU(b,r.id);return (rackMm-stripMm)/2+(y+h/2)/h*stripMm;}
 return deviceHeightMm(b,pdu);
}
export function feedForInlet(d:Device,port:string):'A'|'B'{const n=servicePort(d,port)?.psu??1;return n%2===1?'A':'B';}
export function nearestOutlet(b:Board,d:Device,port:string,targets:Target[]):{key:string;feed:'A'|'B';why:string}|undefined{
 if(!targets.length)return undefined;const feed=feedForInlet(d,port),hd=deviceHeightMm(b,d);
 const score=(t:Target)=>{const sameFeed=pduFeed(t.device)===feed,sameRack=Boolean(d.rack)&&t.device.rack===d.rack,ho=outletHeightMm(b,t.device,t.port.y);
  return (sameFeed?0:1e7)+(sameRack?0:1e6)+(hd!==undefined&&ho!==undefined?Math.abs(hd-ho):5e5);};
 const best=[...targets].sort((x,y)=>score(x)-score(y))[0];
 const ok=pduFeed(best.device)===feed;
 return {key:`${best.device.id}:${best.port.port}`,feed,why:ok?`nearest free outlet on feed ${feed}`:`no free outlet on feed ${feed} — nearest on feed ${pduFeed(best.device)} (no A/B redundancy)`};
}
