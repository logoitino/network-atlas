/* Seat the transceivers a board's cabling implies, explicitly. SFP/SFP+/SFP28 and QSFP-family cages are empty unless a module
   is seated (src/cabling.ts portOptic); boards authored before that rule (labs, planner output, exercise starts, old saves)
   relied on an implicit SR. This seats, only where a fibre or DAC cable lands on an unseated SFP-family cage:
   - typed multimode LC (OM3/OM4/OM5) → SR; typed OS2 LC → LR (ER beyond 10 km, ZR beyond 40 km, by the cable's length);
   - SFP28 DAC → DAC; untyped legacy fibre → SR (exactly what the board used to assume, so lab faults stay as authored).
   Copper into a cage, PON drops and QSFP-family cages are left alone. Mutates the given board's devices and returns it. */
import type {Board,Cable,Device} from './board.ts';
import {physicalPortForSlot} from './physicalPorts.ts';
import type {OpticKind} from './hardware.ts';

const SFP_FAMILY=new Set(['SFP','SFP+','SFP28','SFP56']);
export function impliedOptic(c:Cable):OpticKind|undefined{
 const t=c.type;
 if(!t)return c.media==='fiber'?'SR':undefined;
 if(t==='sfp28-dac')return 'DAC';
 if(t==='om3-lc-lc'||t==='om4-lc-lc'||t==='om5-lc-lc')return 'SR';
 if(t==='os2-lc-lc'||t==='os2-armored-osp'){const L=c.lengthM??0;return L>40000?'ZR':L>10000?'ER':'LR';}
 return undefined;
}
export function seatCabledOptics<B extends Board>(b:B):B{
 const byId=new Map(b.devices.map(d=>[d.id,d] as const));
 for(const c of b.cables){const o=impliedOptic(c);if(!o)continue;
  for(const e of [c.a,c.b]){const d=byId.get(e.device) as Device|undefined;if(!d||d.kind==='patch'||d.optics?.[e.port])continue;
   const conn=physicalPortForSlot(d,e.port)?.connector;if(!conn||!SFP_FAMILY.has(conn))continue;
   d.optics={...d.optics,[e.port]:o};}}
 return b;
}
