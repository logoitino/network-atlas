/* Construction steps for "Watch it get built" (see DcBuildSeq.tsx). */
import type {DcHall} from './model.ts';

export type BuildStep={id:string;title:string;crew:string;detail:string};
export function buildSteps(h:DcHall):BuildStep[]{
 const raised=Boolean(h.raisedFloorMm);
 return [
  {id:'slab',title:'Slab, survey & grounding',crew:'Surveyors snap the 600 mm tile grid and row lines on the slab; electricians lay the mesh bonding network and land it on the TGB.',detail:'Everything else is located from these lines: a 20 mm error here becomes a misaligned containment door later.'},
  {id:'floor',title:raised?`Raised floor ${h.raisedFloorMm} mm`:'Slab sealed & anchored',crew:raised?'Pedestals are glued and levelled, stringers fitted, then 600 × 600 mm tiles laid; perforated tiles only in cold aisles.':'The slab is sealed (dust is a contaminant), seismic anchor points drilled and a static-dissipative coating applied.',detail:raised?'Cable cut-outs get brush grommets; every unsealed hole is bypass air.':'Slab designs supply air from the walls / overhead and rely on containment.'},
  {id:'mep',title:'Cooling & electrical gear set',crew:'CRAH units are rigged in and piped (chilled water, condensate), floor PDUs / RPPs set and fed from the UPS output boards.',detail:'Service clearances (1.2 m CRAH, 1.0 m panel working space) are taped on the floor so nothing is placed into them.'},
  {id:'cabinets',title:'Cabinets roll in',crew:'Cabinets roll in on casters, are lowered onto 4 levelling feet, bayed together with baying kits and bonded to the row ground bar with #6 AWG.',detail:'Fronts align on the cold-aisle line; seismic zones get anchor bolts through the base.'},
  {id:'contain',title:'Containment',crew:'Aisle end doors and roof panels (or chimneys) are installed; blanking panels fill every empty U.',detail:'Containment is only as good as its leaks: gaps under cabinets and open U are sealed now.'},
  {id:'whips',title:'Power whips',crew:'Electricians pull A-side and B-side whips from separate PDUs/RPPs (or install busway tap-offs), label both ends and test polarity.',detail:'A and B are routed on different paths so one incident cannot cut both.'},
  {id:'trays',title:'Overhead trays & fibre raceway',crew:'Threaded-rod supports carry the ladder rack (copper / power) and the yellow fibre raceway above the cabinets, with drops into each rack.',detail:'Fibre raceway sits above the ladder; trays are planned to ≤ 40 % fill (TIA-569).'},
  {id:'trunks',title:'Trunks pulled & terminated',crew:'Pre-terminated MPO trunks are pulled along the raceway from each rack panel to the MDA, dressed, labelled (TIA-606) and polarity-checked.',detail:'Every end face is inspected and cleaned before mating; OLTS certifies each link.'},
  {id:'devices',title:'Devices racked & powered',crew:'Switches and servers are racked on rails, PSUs corded to PDU A and B, and powered up one rack at a time.',detail:'Bring-up then configures the fabric and runs the integrated systems test.'},
 ];
}

import {rowRect,COLD_AISLE_M,type PlacedSlot,type Pt} from './model.ts';
/** The path a cabinet rolls in along (top-left corner, metres): loading dock → lane in front of the last row →
    end aisle → down its own cold aisle → into position. Never crosses another row. */
export function rollInPath(hall:DcHall,p:PlacedSlot):Pt[]{
 const r=p.rect,door:Pt=[hall.x+hall.w/2,hall.y+hall.d+1],aisleY=p.row.facing==='south'?r.y+r.d+COLD_AISLE_M/2:r.y-COLD_AISLE_M/2;
 const rw=rowRect(p.row),lane=Math.max(...hall.rows.map(x=>rowRect(x).y+rowRect(x).d))+.2,endX=rw.x-1.1-r.w/2;
 return [[door[0]-r.w/2,door[1]],[door[0]-r.w/2,lane],[endX,lane],[endX,aisleY-r.d/2],[r.x,aisleY-r.d/2],[r.x,r.y]];
}
/** Point at fraction u (0..1) along a polyline. */
export function alongPath(path:Pt[],u:number):Pt{
 const seg=path.slice(1).map((q,j)=>Math.hypot(q[0]-path[j][0],q[1]-path[j][1])),tot=seg.reduce((a,b)=>a+b,0)||1;let d=Math.max(0,Math.min(1,u))*tot,j=0;
 while(j<seg.length-1&&d>seg[j]){d-=seg[j];j++;}const f=seg[j]?Math.min(1,d/seg[j]):1,a=path[j],b=path[j+1]??a;return [a[0]+(b[0]-a[0])*f,a[1]+(b[1]-a[1])*f];
}
/** Roll-in progress (0..1) of cabinet i of n at build time t (step 3 = cabinets, finished by t = 4). */
export const rollProgress=(t:number,i:number,n:number,spread=1.5)=>Math.max(0,Math.min(1,(t-3)*(1+spread)-spread*i/Math.max(1,n-1)));
