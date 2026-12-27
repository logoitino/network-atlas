/* Which VLAN a room uses, read from the devices standing in it (never from the spec, so a learner's change shows), and what the lists on
   the gateways let that VLAN reach. */
import type {Board,Device,Site} from '../board.ts';
import {vlanColor} from '../cableColors.ts';
import {devicesIn} from '../world/sites.ts';
import {place} from './specs.ts';
import {ruleText} from './ask.ts';
import {vlanAcl} from './build.ts';

export type RoomVlan={id:number;name:string;color:string};
/** The VLAN of a device on this board: its switch port's, or its SSID's when it is on Wi-Fi. */
export function deviceVlan(b:Board,d:Device,by:Map<string,Device>=new Map(b.devices.map(x=>[x.id,x]))):number|undefined{
 const w=d.net?.wifi;if(w){for(const a of b.devices){const s=a.net?.ssids?.find(x=>x.name===w.ssid);if(s)return s.vlan;}return;}
 const c=b.cables.find(x=>x.a.device===d.id||x.b.device===d.id);if(!c)return;const far=c.a.device===d.id?c.b:c.a,sw=by.get(far.device),p=sw?.portProfiles?.[far.port];
 return p?.mode==='access'?p.vlan:sw?.kind==='switch'&&!p?1:undefined;
}
export const vlanName=(b:Board,v:number):string=>{for(const d of b.devices){const n=d.net?.vlans?.[String(v)];if(n)return n;}return `VLAN ${v}`;};
export const placeVlanColor=(b:Board,v:number):string=>place(b.place?.id)?.vlans.find(x=>x.id===v)?.color??vlanColor(v);
/** The VLAN most of a room's desk devices use (phones and access points follow their own). */
export function roomVlans(b:Board,s:Site):Map<string,RoomVlan>{
 const by=new Map(b.devices.map(x=>[x.id,x])),n=new Map<string,Map<number,number>>(),out=new Map<string,RoomVlan>();
 for(const d of devicesIn(b,s.id)){if(!d.zone||d.rack||d.kind!=='workstation')continue;const v=deviceVlan(b,d,by);if(!v||v===1)continue;const m=n.get(d.zone)??n.set(d.zone,new Map()).get(d.zone)!;m.set(v,(m.get(v)??0)+1);}
 for(const [z,m] of n){const v=[...m].sort((x,y)=>y[1]-x[1]||x[0]-y[0])[0][0];out.set(z,{id:v,name:vlanName(b,v),color:placeVlanColor(b,v)});}
 return out;
}
/** What a VLAN may reach. In words only while its list is the place's own; a list someone changed is shown line by line instead, because
    what it adds up to depends on the order. `list` undefined = no list, so the router lets the VLAN talk to every network it knows. */
export type Reach={gateway?:string;subnet?:string;list?:string;may:string[];never:string[];lines:string[];changed?:boolean};
export function vlanReach(b:Board,vlan:number):Reach{
 type Svi={ip:string;mask:string;aclIn?:string;standby?:Record<string,{ip:string;priority?:number}>};
 const svi=(d:Device)=>d.net?.svis?.[String(vlan)] as Svi|undefined,prio=(d:Device)=>Object.values(svi(d)?.standby??{})[0]?.priority??100;
 /* the switch that answers as the gateway now: powered, highest priority */
 const g=b.devices.filter(d=>d.power&&svi(d)?.ip&&d.net!.ipRouting).sort((x,y)=>prio(y)-prio(x))[0],v=g&&svi(g);if(!g||!v)return {may:[],never:[],lines:[]};
 const base={gateway:Object.values(v.standby??{})[0]?.ip??v.ip,...(v.mask==='255.255.255.0'?{subnet:v.ip.replace(/\d+$/,'0/24')}:{})},acl=v.aclIn?g.net!.acls?.[v.aclIn]:undefined;
 if(!v.aclIn||!acl)return {...base,may:[],never:[],lines:[]};
 const p=place(b.place?.id),pv=p?.vlans.find(x=>x.id===vlan),lines=[...acl.rules].sort((x,y)=>x.seq-y.seq).map(ruleText);
 if(!p||!pv?.only||lines.join('\n')!==vlanAcl(p,pv).rules.map(ruleText).join('\n'))return {...base,list:v.aclIn,may:[],never:[],lines,changed:true};
 return {...base,list:v.aclIn,lines,...(pv.only==='internet'?{may:['the internet'],never:['any network inside (10.0.0.0/8)']}:{may:pv.only.map(o=>`${o.server}${o.port===443?' over HTTPS':` on port ${o.port}`}`),never:['anything else']})};
}
