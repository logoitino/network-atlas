/* v45 helpers: build routed labs directly from config objects (the engine contract the CLI and planner write). */
import type {Board,Device} from '../src/board.ts';
import {newLab,place,cable,type Lab} from './scenario-net-kit.ts';
export type Net=NonNullable<Device['net']>;
export function rtr(L:Lab,name:string,model='c8300'):Device{const d=place(L,'router',name,model as never);setDev(L,d.id,x=>{x.name=name;x.net={hostname:name,ipRouting:true,...(x.net??{})} as Net;});return d;}
export function host(L:Lab,name:string,ip:string,gw:string,mask='255.255.255.0'):Device{const d=place(L,'workstation',name,'optiplex-7010t' as never);setDev(L,d.id,x=>{x.net={...(x.net??{}),host:{mode:'static',ip,mask,gateway:gw}} as Net;});return d;}
export function setDev(L:Lab,id:string,f:(d:Device)=>void){L.b={...L.b,devices:L.b.devices.map(d=>{if(d.id!==id)return d;const x=structuredClone(d);f(x);return x;})};}
export const net=(L:Lab,id:string)=>L.b.devices.find(d=>d.id===id)!.net as Net;
export function ifc(L:Lab,id:string,port:string,cfg:Record<string,unknown>){setDev(L,id,x=>{const n=(x.net??={} as Net) as Net;n.ifaces??={};n.ifaces[port]={...(n.ifaces[port]??{}),...cfg} as never;});}
/** cable a↔z and number both ends from a /30 (a gets .1, z .2) */
export function wire(L:Lab,a:string,pa:string,z:string,pz:string,net30:string,extra:Record<string,unknown>={}){cable(L,a.toLowerCase(),pa,z.toLowerCase(),pz);const b=net30.split('.').map(Number);
 const ip=(n:number)=>`${b[0]}.${b[1]}.${b[2]}.${b[3]+n}`;ifc(L,a.toLowerCase(),pa,{ip:ip(1),mask:'255.255.255.252',...extra});ifc(L,z.toLowerCase(),pz,{ip:ip(2),mask:'255.255.255.252',...extra});return {a:ip(1),z:ip(2)};}
export function lo(L:Lab,id:string,k:string,ip:string,mask='255.255.255.255',extra:Record<string,unknown>={}){setDev(L,id,x=>{const n=x.net as Net;n.loopbacks??={};(n.loopbacks as Record<string,unknown>)[k]={ip,mask,...extra};});}
export function ospf(L:Lab,id:string,rid:string,nets:[string,string][]){setDev(L,id,x=>{(x.net as Net).ospf={pid:1,routerId:rid,networks:nets.map(([n,w])=>({net:n,wildcard:w,area:0}))};});}
export function bgp(L:Lab,id:string,cfg:Record<string,unknown>){setDev(L,id,x=>{(x.net as Net).bgp={neighbors:[],networks:[],...cfg} as never;});}
export function nbr(L:Lab,id:string,ip:string,patch:Record<string,unknown>){setDev(L,id,x=>{const g=(x.net as Net).bgp as unknown as {neighbors:Record<string,unknown>[]};const n=g.neighbors.find(q=>q.ip===ip)!;Object.assign(n,patch);});}
export function patchNet(L:Lab,id:string,f:(n:Net&Record<string,unknown>)=>void){setDev(L,id,x=>f(x.net as Net&Record<string,unknown>));}
export {newLab,type Lab,type Board};
