/* One copy of the small questions about a port and what is plugged into it. */
import {ports,type Board,type Cable,type Device} from '../board.ts';
import {portDisplayName,portTitle} from '../portNames.ts';
export const cableAt=(b:Board,id:string,p:string):Cable|undefined=>b.cables.find(c=>(c.a.device===id&&c.a.port===p)||(c.b.device===id&&c.b.port===p));
export const isPlugged=(b:Board,d:Device,p:string)=>cableAt(b,d.id,p)!==undefined;
/** the port's printed name, or the plain port when the device is not on the board */
export const portNameOn=(b:Board,id:string,port:string)=>{const d=b.devices.find(x=>x.id===id);return d?portTitle(d,port):port;};
/** a Meraki MX's two internet ports */
export const merakiWans=(d:Device):[string,string]=>{const ps=ports(d),named=ps.filter(p=>/internet|wan/i.test(portDisplayName(d,p,'long')));const two=(named.length>=2?named:ps).slice(0,2);return [two[0]??'Cu1',two[1]??two[0]??'Cu2'];};
