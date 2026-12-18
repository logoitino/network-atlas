/* Packet Tracer-style port chooser (Ian, 2026-12-18): with a cable in hand, clicking a device lists its ports — then the
   second device lists its own — and the link is made on the two ports the learner picked. Our take: every row says why it
   can or cannot take this cable (already used, wrong connector, same device), the best free port is offered first so one
   Enter still works, and ports are grouped the way the faceplate groups them. Pure: Builder/Diagram render the list. */
import {ports,type Board,type CableType,type Endpoint} from './board.ts';
import {cableAt} from './builderGuide.ts';
import {acceptsCable} from './liveGuide.ts';
import {endpointConnectorText,realPortName} from './physicalPorts.ts';
import {pickDropPortForCable} from './cableOps.ts';

export type PortChoiceState='free'|'taken'|'unfit'|'same';
export type PortChoice={port:string;name:string;media:string;state:PortChoiceState;why?:string;far?:string};
export type PortGroup={label:string;items:PortChoice[]};
export type PortChoices={device:string;deviceName:string;recommended?:string;groups:PortGroup[];free:number;total:number};

const groupOf=(media:string,name:string):string=>
 /management|mgmt|console|oob|idrac|ipmi|bmc/i.test(media+' '+name)?'Management':
 /QSFP|OSFP/i.test(media)?'Uplinks (QSFP/OSFP)':
 /SFP/i.test(media)?'SFP cages':
 /serial/i.test(media)?'Serial WAN':
 /RJ-45|Ethernet/i.test(media)?'Ethernet (RJ-45)':'Other ports';
const ORDER=['Ethernet (RJ-45)','SFP cages','Uplinks (QSFP/OSFP)','Serial WAN','Management','Other ports'];

/** Every data port on `deviceId` with whether it can take `type` (when given) from `from` (when the first end is set). */
export function portChoices(board:Board,deviceId:string,opts:{type?:CableType;from?:Endpoint|null}={}):PortChoices|undefined{
 const d=board.devices.find(x=>x.id===deviceId);if(!d)return undefined;
 const name=(id:string)=>board.devices.find(x=>x.id===id)?.name??id;
 const items:PortChoice[]=ports(d).map(port=>{
  const e={device:deviceId,port},label=realPortName(d,port),media=endpointConnectorText(d,port),c=cableAt(board,e);
  if(opts.from&&opts.from.device===deviceId)return {port,name:label,media,state:'same',why:'This is the device the cable starts on — choose a port on the other device.'};
  if(c){const far=c.a.device===deviceId&&c.a.port===port?c.b:c.a;const fd=board.devices.find(x=>x.id===far.device);
   return {port,name:label,media,state:'taken',why:`Already connected to ${name(far.device)}${fd?` ${realPortName(fd,far.port)}`:''}.`,far:far.device};}
  if(opts.type){const a=acceptsCable(board,e,opts.type);if(!a.ok)return {port,name:label,media,state:'unfit',why:a.reason};}
  return {port,name:label,media,state:'free'};
 });
 const by=new Map<string,PortChoice[]>();for(const it of items){const g=groupOf(it.media,it.name);(by.get(g)??by.set(g,[]).get(g)!).push(it);}
 const groups=[...by.entries()].sort((a,b)=>ORDER.indexOf(a[0])-ORDER.indexOf(b[0])).map(([label,its])=>({label,items:its}));
 const rec=opts.type?pickDropPortForCable(board,deviceId,opts.type,opts.from):items.find(i=>i.state==='free')?.port??null;
 const free=items.filter(i=>i.state==='free').length;
 return {device:deviceId,deviceName:d.name,...(rec&&items.some(i=>i.port===rec&&i.state==='free')?{recommended:rec}:{}),groups,free,total:items.length};
}

/** Case-insensitive filter on name, media or slot ("gi1/0/2", "sfp", "10"); groups that empty out are dropped. */
export function filterChoices(c:PortChoices,q:string):PortGroup[]{
 const t=q.trim().toLowerCase();if(!t)return c.groups;
 return c.groups.map(g=>({label:g.label,items:g.items.filter(i=>`${i.name} ${i.media} ${i.port}`.toLowerCase().includes(t))})).filter(g=>g.items.length);
}

/** One sentence for the chooser's header: what is in hand and which end comes next. */
export function chooserPrompt(cableLabel:string,deviceName:string,fromLabel?:string):string{
 return fromLabel?`${cableLabel} from ${fromLabel} — choose the port on ${deviceName} to finish the link.`:`${cableLabel} — choose the port on ${deviceName} for the first end.`;
}
