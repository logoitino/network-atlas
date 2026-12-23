import type {Board,Device} from '../board.ts';
import type {NetRuntime,SimEvent} from '../net/types.ts';
import {createNetRuntime} from '../net/engine.ts';
import {runHostCommand} from '../hostShell.ts';
import {runHostSession,type HostSession,type CliSession} from '../manage.ts';

/* Bridge between the UI and the engine / host shells. */
export type Runtime=ReturnType<typeof createNetRuntime>;
export function createRuntime():Runtime{return createNetRuntime();}
// Host consoles keep a session per device so `ssh user@ip` / `telnet` can log into other devices.
const hostSessions=new Map<string,HostSession>();
export function hostCommand(board:Board,rt:NetRuntime,id:string,line:string):{board:Board;output:string;events?:SimEvent[];prompt?:string;pagerSession?:CliSession;remoteDev?:Device;execDevId?:string;noMore?:boolean}{
 const r=runHostSession(board,rt,id,hostSessions.get(id)??{},line);hostSessions.set(id,r.session);return {board:r.board,output:r.output,prompt:r.prompt,...(r.execDevId?{execDevId:r.execDevId}:{}),...(r.pagerSession?{pagerSession:r.pagerSession}:{}),...(r.remoteDev?{remoteDev:r.remoteDev}:{}),...(r.noMore?{noMore:true}:{}),...(r.events?{events:r.events}:{})};
}
/** Cancel an in-progress SSH/Telnet login prompt (`Username:` / `Password:`) or interactive local app (`nslookup` / `ftp`) on `Ctrl+C`. */
export function abortHostPending(id:string):boolean{
 const cur=hostSessions.get(id);
 if(!cur||(!cur.pending&&!cur.app))return false;
 const next:HostSession={...(cur.remote?.length?{remote:cur.remote}:{})};
 if(Object.keys(next).length)hostSessions.set(id,next);else hostSessions.delete(id);
 return true;
}
export const resetHostSession=(id:string)=>hostSessions.delete(id);
void runHostCommand;
