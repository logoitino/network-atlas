import type {Board} from '../board';
import type {NetRuntime,SimEvent} from '../net/types';
import {createNetRuntime} from '../net/engine';
import {runHostCommand} from '../hostShell';
import {runHostSession,type HostSession} from '../manage';

/* Bridge between the UI and the engine / host shells. */
export type Runtime=ReturnType<typeof createNetRuntime>;
export function createRuntime():Runtime{return createNetRuntime();}
// Host consoles keep a session per device so `ssh user@ip` / `telnet` can log into other devices.
const hostSessions=new Map<string,HostSession>();
export function hostCommand(board:Board,rt:NetRuntime,id:string,line:string):{board:Board;output:string;events?:SimEvent[];prompt?:string}{
 const r=runHostSession(board,rt,id,hostSessions.get(id)??{},line);hostSessions.set(id,r.session);return {board:r.board,output:r.output,prompt:r.prompt,...(r.events?{events:r.events}:{})};
}
export const resetHostSession=(id:string)=>hostSessions.delete(id);
void runHostCommand;
