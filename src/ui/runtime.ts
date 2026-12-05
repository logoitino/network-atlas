import type {Board} from '../board';
import type {NetRuntime,SimEvent} from '../net/types';
import {createNetRuntime} from '../net/engine';
import {runHostCommand} from '../hostShell';

/* Bridge between the UI and the engine / host shells. */
export type Runtime=ReturnType<typeof createNetRuntime>;
export function createRuntime():Runtime{return createNetRuntime();}
export function hostCommand(board:Board,rt:NetRuntime,id:string,line:string):{board:Board;output:string;events?:SimEvent[]}{return runHostCommand(board,rt,id,line);}
