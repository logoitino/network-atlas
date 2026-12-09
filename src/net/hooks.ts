/* Late-bound hooks from the UI/CLI layers into the engine's port detail. A module with no imports, so registering
   during a circular import (CLI ↔ engine) can never hit an uninitialised binding. */
import type {Board,Device} from '../board.ts';
export type FirmwareHook={runningImage:(d:Device)=>unknown};
export type PidHook=(brand:string,optic:string,rateG:number,device?:Device,slot?:string)=>string;
export type LiveCounters=(b:Board,d:Device,p:string)=>{inBps:number;outBps:number;inPkts:number;outPkts:number;inBytes:number;outBytes:number;bcast:number;mcast:number;lastInS?:number;cleared?:number};
/** the device's own clock and syslog timestamp (CLI layer: deviceNow / syslogStamp per `service timestamps`) — one clock for console, logs and events */
export type ClockHook={now:(d:Device)=>Date;stamp:(d:Device,at?:Date)=>string};
export const HOOKS:{firmware?:FirmwareHook;opticPid?:PidHook;live?:LiveCounters;clock?:ClockHook}={};
export function registerClock(f:ClockHook){HOOKS.clock=f;}
export function registerFirmware(f:FirmwareHook){HOOKS.firmware=f;}
export function registerOpticPid(f:PidHook){HOOKS.opticPid=f;}
export function registerLiveCounters(f:LiveCounters){HOOKS.live=f;}
