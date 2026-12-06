/* Interface names for path and link tables: the CLI's own interface name when the CLI exports `cliPortName(board,d,port)`
   (read defensively — the export may not exist yet), else the faceplate label. */
import type {Board,Device} from '../board.ts';
import * as cliCommon from '../cli/common.ts';
import {realPortName} from '../references.ts';

type CliNamer=(b:Board,d:Device,port:string)=>string;
const cliNamer=():CliNamer|undefined=>{const f=(cliCommon as unknown as Record<string,unknown>).cliPortName;return typeof f==='function'?f as CliNamer:undefined;};

export function portLabel(b:Board,d:Device,port:string):string{
 const f=cliNamer();
 if(f){try{const n=f(b,d,port);if(typeof n==='string'&&n.trim())return n;}catch{/* fall through to the panel label */}}
 try{return realPortName(d,port);}catch{return port;}
}
