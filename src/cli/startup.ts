/* Running vs startup configuration for platforms that separate them (IOS/IOS-XE, NX-OS, EOS, AOS-CX).
   The startup configuration is a snapshot of the device's configuration state taken at `write memory`
   (or, for a device nobody has touched from the CLI yet, the deployed configuration it booted with).
   A reload replays it: anything not saved is lost, exactly as on the real switch. */
import type {Board,Device} from '../board.ts';
import {patchDevice} from './common.ts';

export type StartupSnap={net:Record<string,unknown>;portProfiles:Device['portProfiles'];disabled:string[];name?:string}|'factory';
type NS={saved?:boolean;startup?:string;startupSnap?:StartupSnap;bootedAt?:number;pendingReload?:unknown;svlPendingReload?:boolean;setupDone?:boolean};
const RUNTIME_KEYS=['saved','startup','startupSnap','bootedAt','pendingReload','svlPendingReload','lease','clockSkewMs','logs','arpCache'];
/** configuration state worth persisting (runtime and bookkeeping keys stripped) */
export function snapOf(d:Device):StartupSnap{const n={...(d.net??{})} as Record<string,unknown>;for(const k of RUNTIME_KEYS)delete n[k];return structuredClone({net:n,portProfiles:d.portProfiles??{},disabled:[...(d.disabled??[])],name:d.name});}
/** First unsaved change on a device: remember what it booted with as its startup configuration. */
export function keepBaseline(b:Board,before:Device):Board{const after=b.devices.find(x=>x.id===before.id);if(!after)return b;const na=(after.net??{}) as NS,nb=(before.net??{}) as NS;
 if(na.saved!==false||na.startupSnap||nb.saved===false)return b;return patchDevice(b,after.id,{net:{...(after.net??{}),startupSnap:nb.startupSnap??snapOf(before)} as never});}
/** `write memory` / `copy running-config startup-config` */
export function saveStartup(d:Device,extra:Record<string,unknown>={}):NonNullable<Device['net']>{return {...(d.net??{}),...extra,saved:true,startupSnap:snapOf({...d,net:{...(d.net??{}),...extra}} as Device)} as never;}
/** `erase startup-config` / `erase nvram:` / `erase startup-config` (AOS-CX): the next boot comes up with factory defaults */
export function eraseStartup(d:Device):NonNullable<Device['net']>{const n={...(d.net??{})} as NS&Record<string,unknown>;delete n.startup;n.startupSnap='factory';n.saved=false;return n as never;}
/** Reload: the device comes back with its startup configuration. Returns the restored device and what was discarded. */
export function bootFromStartup(d:Device):{device:Device;lost:boolean;factory:boolean}{const n=(d.net??{}) as NS;
 if(n.saved!==false)return {device:d,lost:false,factory:false};const snap=n.startupSnap;
 if(snap==='factory')return {device:{...d,name:d.kind==='router'?'Router':'Switch',net:{saved:false} as never,portProfiles:{},disabled:[]},lost:true,factory:true}; /* factory hostname, as the real box */
 if(!snap)return {device:d,lost:false,factory:false};
 return {device:{...d,net:{...structuredClone(snap.net),saved:true,startupSnap:snap,...(n.startup?{startup:n.startup}:{})} as never,portProfiles:structuredClone(snap.portProfiles??{}),disabled:[...snap.disabled],...(snap.name?{name:snap.name}:{})},lost:true,factory:false};}
