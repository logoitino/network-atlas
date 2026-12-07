/** v34: received-syslog store, per collector (server with the syslog service on). Builder feeds it from the devices'
    own syslog rings — only lines from devices that send to the collector (`logging host <ip>`) and can reach it. */
import {useSyncExternalStore} from 'react';
export type RxLog={t:number;from:string;fromName:string;line:string};
const MAX=500;
const rings=new Map<string,RxLog[]>();const subs=new Set<()=>void>();let ver=0;
export function pushReceived(collector:string,rows:RxLog[]){if(!rows.length)return;const r=[...(rings.get(collector)??[]),...rows];rings.set(collector,r.slice(-MAX));ver++;for(const f of subs)f();}
export function clearReceived(collector:string){rings.delete(collector);ver++;for(const f of subs)f();}
export function receivedOf(collector:string):RxLog[]{return rings.get(collector)??[];}
const sub=(f:()=>void)=>{subs.add(f);return()=>{subs.delete(f);};};
/** React hook: the collector's received messages (re-renders when new ones arrive). */
export function useReceived(collector:string):RxLog[]{useSyncExternalStore(sub,()=>ver);return receivedOf(collector);}
if(typeof window!=='undefined')(window as unknown as {__atlasRx?:typeof receivedOf}).__atlasRx=receivedOf; // test/debug hook
