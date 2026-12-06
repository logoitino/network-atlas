/* Network planner ("suggestive builder"): ask a few questions, get a realistic, explained design for a
   home, small business, commercial building, enterprise campus or data center — with a bill of
   materials, VLAN/IP plan, cabling plan, configuration steps and a fully cabled and configured board
   that is verified by DHCP and ping on a fresh simulation runtime. */
import {planHome,planSmall,planCampus,type Draft} from './campus.ts';
import {planDataCenter} from './dc.ts';
import {verify,type Check} from './verify.ts';
import {layoutBoard} from './layout.ts';
import {recommendEquipment,requestToRequirements} from './advisor.ts';
export {recommendEquipment,requestToRequirements,planRequirementsQuestions,modelSpec,type RecRequest,type RecItem,type Recommendation,type ModelSpec} from './advisor.ts';
export {layoutBoard,overlaps} from './layout.ts';
import {defaultRequest,PLAN_QUESTIONS,TIERS,type NetworkTier,type Plan,type PlanItem,type PlanQuestion,type PlanRequest} from './types.ts';
import type {Board} from '../board.ts';

export {defaultRequest,PLAN_QUESTIONS,TIERS};
export type {NetworkTier,Plan,PlanItem,PlanQuestion,PlanRequest};
export {suggestionsFor,guessTier,type PlannerSuggestion} from './suggest.ts';

const TIER_SET=new Set<NetworkTier>(['home','small-business','commercial','enterprise','data-center']);
/** Fill missing fields from the tier defaults and clamp numbers to sane ranges. */
export function normalizeRequest(req:Partial<PlanRequest>&{tier:NetworkTier}):PlanRequest{
 const tier=TIER_SET.has(req.tier)?req.tier:'small-business',base=defaultRequest(tier);
 const r:PlanRequest={...base,...Object.fromEntries(Object.entries(req).filter(([,v])=>v!==undefined)),tier} as PlanRequest;
 const n=(v:unknown,lo:number,hi:number,d:number)=>{const x=Number(v);return Number.isFinite(x)?Math.min(hi,Math.max(lo,Math.round(x))):d;};
 r.users=n(r.users,tier==='data-center'?0:1,20000,base.users);
 r.wiredDevices=n(r.wiredDevices??r.users,0,20000,r.users);
 r.cameras=n(r.cameras??0,0,2000,0);r.servers=n(r.servers,0,500,base.servers);r.sites=n(r.sites??1,1,20,1);
 r.racks=n(r.racks??4,1,40,4);r.serversPerRack=n(r.serversPerRack??8,1,40,8);r.east_west_gbps=n(r.east_west_gbps??0,0,1_000_000,0);
 if(!['none','basic','high'].includes(r.redundancy))r.redundancy=base.redundancy;
 return r;
}

export function planNetwork(input:PlanRequest):Plan{
 const req=normalizeRequest(input);
 let dr:Draft,extra:(b:Board)=>Check[]=()=>[];
 switch(req.tier){
  case 'home':dr=planHome(req);break;
  case 'small-business':dr=planSmall(req);break;
  case 'commercial':dr=planCampus(req,false);break;
  case 'enterprise':dr=planCampus(req,true);break;
  case 'data-center':{const d=planDataCenter(req);dr=d;extra=d.extra;break;}
 }
 const v=verify(layoutBoard(dr.k.b),dr.dhcp,dr.probes,extra);
 return {title:dr.title,summary:dr.summary,topology:dr.topology,rationale:dr.rationale,bom:[...dr.k.bom.values()],vlans:dr.vlans,cabling:[...dr.k.cabling.values()],config:dr.config,warnings:[...new Set(dr.warnings)],scale:dr.scale,board:v.board,checks:v.checks,equipment:recommendEquipment(requestToRequirements(req)),layoutHint:req.tier==='data-center'?'racks':'rows'};
}
