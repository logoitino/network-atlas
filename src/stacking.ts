import {at,catalog,mountIssue,MAX_X,MAX_Y,type Board,type Device} from './board.ts';
import {deviceOnline} from './hardware.ts';

export const MAX_STACK=8;

export function stackRoot(b:Board,d:Device):Device{
 let cur=d;const seen=new Set([d.id]);
 while(cur.stackOn){
  const below=at(b,cur.stackOn);
  if(!below||seen.has(below.id))break;
  seen.add(below.id);cur=below;
 }
 return cur;
}

export function stackChain(b:Board,id:string):Device[]{
 const start=at(b,id);if(!start)return [];
 const root=stackRoot(b,start),chain=[root],seen=new Set([root.id]);
 while(chain.length<MAX_STACK){
  const top=chain[chain.length-1];
  const above=b.devices.find(x=>x.stackOn===top.id&&!seen.has(x.id));
  if(!above)break;
  seen.add(above.id);chain.push(above);
 }
 return chain;
}

export function stackTier(b:Board,d:Device):{root:Device;index:number;total:number}{
 const chain=stackChain(b,d.id),idx=Math.max(0,chain.findIndex(x=>x.id===d.id));
 return {root:chain[0]??d,index:idx,total:chain.length||1};
}

export function detachFromStack(devices:Device[],targetId:string):Device[]{
 const target=devices.find(x=>x.id===targetId);
 if(!target)return devices;
 return devices.map(d=>{
  if(d.id===targetId){const copy={...d};delete copy.stackOn;delete copy.stackBackplane;return copy;}
  if(d.stackOn===targetId){
   const copy={...d};
   if(target.stackOn)copy.stackOn=target.stackOn;else delete copy.stackOn;
   return copy;
  }
  return d;
 });
}

export function placeOnStack(b:Board,childId:string,ontoId:string):{board:Board;message:string}{
 if(!childId||!ontoId||childId===ontoId)return {board:b,message:'Choose another device to stack onto.'};
 const child=at(b,childId),onto=at(b,ontoId);
 if(!child||!onto)return {board:b,message:'Selected device not found.'};
 const cleaned:Board={...b,devices:detachFromStack(b.devices,childId)};
 const chain=stackChain(cleaned,ontoId);
 if(chain.length>=MAX_STACK)return {board:b,message:`Stacks support up to ${MAX_STACK} devices.`};
 const root=chain[0],top=chain[chain.length-1];
 let rack=child.rack,unit=child.unit,rackNote='';
 if(top.rack&&catalog[child.kind].u>0){
  const nextUnit=top.unit+catalog[top.kind].u;
  const withoutChild={...cleaned,devices:cleaned.devices.filter(x=>x.id!==childId)};
  if(!mountIssue(withoutChild,child,top.rack,nextUnit)){
   rack=top.rack;unit=nextUnit;rackNote=` and racked at U${nextUnit}`;
  }
 }
 const bothSwitches=child.kind==='switch'&&top.kind==='switch';
 const devices=cleaned.devices.map(d=>d.id===childId?{
  ...d,
  x:root.x,
  y:root.y,
  rack,
  unit,
  stackOn:top.id,
  ...(bothSwitches?{stackBackplane:d.stackBackplane??true}:{}),
 }:d);
 return {
  board:{...cleaned,devices},
  message:`Stacked ${child.name} on top of ${top.name} (tier ${chain.length+1})${rackNote}.${bothSwitches?' Switch stack backplane enabled.':''}`,
 };
}

export function unstackDevice(b:Board,childId:string):{board:Board;message:string}{
 const child=at(b,childId);
 if(!child||!child.stackOn&&!b.devices.some(x=>x.stackOn===childId))return {board:b,message:'Device is not in a stack.'};
 const root=stackRoot(b,child);
 const devices=detachFromStack(b.devices,childId).map(d=>d.id===childId?{
  ...d,
  x:Math.min(MAX_X,root.x+95),
  y:Math.min(MAX_Y,root.y+18),
 }:d);
 return {board:{...b,devices},message:`Unstacked ${child.name} onto the lab bench.`};
}

export function reorderInStack(b:Board,deviceId:string,dir:'up'|'down'):{board:Board;message:string}{
 const chain=stackChain(b,deviceId),idx=chain.findIndex(x=>x.id===deviceId);
 const swapIdx=dir==='up'?idx+1:idx-1;
 if(idx<0||swapIdx<0||swapIdx>=chain.length)return {board:b,message:'Already at the end of this stack.'};
 const order=chain.map(x=>x.id);
 [order[idx],order[swapIdx]]=[order[swapIdx],order[idx]];
 const base=chain[0];
 const sameRack=base.rack&&chain.every(x=>x.rack===base.rack&&catalog[x.kind].u>0);
 let curUnit=Math.min(...chain.map(x=>x.unit));
 const unitMap=new Map<string,number>();
 if(sameRack){
  for(const id of order){const d=at(b,id)!;unitMap.set(id,curUnit);curUnit+=catalog[d.kind].u;}
 }
 const devices=b.devices.map(d=>{
  const pos=order.indexOf(d.id);
  if(pos<0)return d;
  const next={...d,x:base.x,y:base.y,...(unitMap.has(d.id)?{unit:unitMap.get(d.id)!}:{})};
  if(pos===0){delete next.stackOn;delete next.stackBackplane;}
  else{
   const under=at(b,order[pos-1])!;
   next.stackOn=under.id;
   if(next.kind==='switch'&&under.kind==='switch')next.stackBackplane=d.stackBackplane??true;
   else delete next.stackBackplane;
  }
  return next;
 });
 return {board:{...b,devices},message:`Moved ${at(b,deviceId)?.name} ${dir} to tier ${swapIdx+1} of ${order.length}.`};
}

export function stackAboveInRack(b:Board,childId:string,underId:string):{board:Board;message:string}{
 const child=at(b,childId),under=at(b,underId);
 if(!child||!under||child.id===under.id)return {board:b,message:'Choose another racked device.'};
 if(!under.rack)return {board:b,message:`Mount ${under.name} in a rack first, or stack on the bench.`};
 if(!catalog[child.kind].u)return {board:b,message:'This workstation is not rack-mountable (stack it on the bench instead).'};
 const targetUnit=under.unit+catalog[under.kind].u;
 const err=mountIssue(b,child,under.rack,targetUnit);
 if(err)return {board:b,message:`Cannot stack directly above ${under.name} (U${targetUnit}): ${err}`};
 const cleaned=detachFromStack(b.devices,childId);
 const bothSwitches=child.kind==='switch'&&under.kind==='switch';
 const devices=cleaned.map(d=>d.id===childId?{
  ...d,
  rack:under.rack,
  unit:targetUnit,
  stackOn:under.id,
  ...(bothSwitches?{stackBackplane:d.stackBackplane??true}:{}),
 }:d);
 return {board:{...b,devices},message:`Stacked ${child.name} directly on top of ${under.name} at U${targetUnit}.${bothSwitches?' Switch stack backplane enabled.':''}`};
}

export function backplaneNeighbors(b:Board,sw:Device):Device[]{
 if(sw.kind!=='switch'||!deviceOnline(sw))return [];
 const out:Device[]=[];
 if(sw.stackOn&&sw.stackBackplane){
  const below=at(b,sw.stackOn);
  if(below&&below.kind==='switch'&&deviceOnline(below))out.push(below);
 }
 for(const above of b.devices){
  if(above.stackOn===sw.id&&above.kind==='switch'&&above.stackBackplane&&deviceOnline(above))out.push(above);
 }
 return out;
}
