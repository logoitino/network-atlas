/* The spanning-tree mode a switch runs, for every place that names it (running-config, `show spanning-tree [summary]`, the port
   detail): the engine's MST rule first (topology.ts stpIsMst: `mode mst(p)`, or Arista EOS with no mode, whose default is MSTP),
   then the stored per-VLAN mode with each OS's default. EOS (mstp, rapid-pvst, backup, none) and NX-OS (rapid-pvst, mst) have no
   PVST+, so a stored 'pvst' there (an old save) reads as the per-VLAN mode the OS really has. */
import type {Device} from '../board.ts';
import {stpIsMst} from './topology.ts';
import {flavorOf} from '../cli/common.ts';
export type StpMode='mst'|'rapid-pvst'|'pvst';
export function stpModeOf(d:Device):StpMode{if(stpIsMst(d))return 'mst';const f=String(flavorOf(d)),m=d.net?.stp?.mode;
 if(f==='eos'||f==='nxos')return 'rapid-pvst';return m??'rapid-pvst';} /* no stored mode: Junos runs RSTP and AOS-CX's default is open (HANDOFF task 7); neither has PVST+, so never 'pvst' */
/** The mode as the OS spells it: EOS calls MST `mstp`. */
export const stpModeName=(d:Device):string=>{const m=stpModeOf(d);return m==='mst'&&String(flavorOf(d))==='eos'?'mstp':m;};
