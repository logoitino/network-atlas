/* Latest steady-state traffic snapshot (set by the UI when the traffic generator runs) so CLIs and
   telemetry can report measured rates. Pure module state; null when no traffic is running. */
import type {TrafficResult} from './traffic.ts';
let current:TrafficResult|null=null;
export const setTrafficSnapshot=(t:TrafficResult|null)=>{current=t;};
export const getTrafficSnapshot=()=>current;
export const portTraffic=(device:string,port:string)=>{const p=current?.ports[`${device}:${port}`];return p?{inBps:p.inBps,outBps:p.outBps,dropsPps:p.dropsPps,util:p.util}:undefined;};
