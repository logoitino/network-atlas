/* Which builder makes each scenario, and the two helpers a guide calls.

   Five scenarios are the tier designs the planner already builds, planned with the request that scenario means
   (a campus how-to is the enterprise design at 600 users across three buildings, not a different code path), with
   scenario-specific extras layered on. Five are their own builders in this directory. */
import type {Board} from '../../board.ts';
import type {Check} from '../verify.ts';
import type {Draft} from '../campus.ts';
import type {Plan,PlanRequest} from '../types.ts';
import {planHome,planSmall,planCampus} from '../campus.ts';
import {planDataCenter} from '../dc.ts';
import {SCENARIO_INFO,scenarioInfo,type ScenarioId,type ScenarioInfo} from './index.ts';
import {planSdwanBranch} from './sdwan.ts';
import {planRemoteRing} from './ring.ts';
import {planAppHosting} from './apphosting.ts';
import {planMultisiteVpn} from './multisite.ts';
import {planColoMmr} from './colo.ts';
import {planDrPair} from './dr.ts';
import {planDualIspCampus} from './dualisp.ts';
import {planBgpTe} from './bgpte.ts';
import {planMplsL3vpn} from './mplsvpn.ts';
import {planDot1xNac} from './dot1x.ts';
import {planMulticastVideo} from './mcast.ts';
import {planCapstone} from './capstone.ts';
import {planFullBuild} from './fullbuild.ts';
import {evpnOverlay,aiPod} from './dc-extras.ts';

type Built=Draft|(Draft&{extra:(b:Board)=>Check[]});
type Builder=(req:PlanRequest)=>Built;

const BUILDERS:Record<ScenarioId,Builder>={
 'home':req=>planHome(req),
 'small-office':req=>planSmall(req),
 'campus':req=>planCampus(req,true),
 'sdwan-branch':planSdwanBranch,
 'remote-ring':planRemoteRing,
 'app-hosting':planAppHosting,
 'multisite-vpn':planMultisiteVpn,
 'colo-mmr':planColoMmr,
 'dr-pair':planDrPair,
 'dual-isp-campus':planDualIspCampus,
 'bgp-te':planBgpTe,
 'mpls-l3vpn':planMplsL3vpn,
 'dot1x-nac':planDot1xNac,
 'multicast-video':planMulticastVideo,
 'capstone':planCapstone,
 'full-build':planFullBuild,
 'dc-evpn':req=>evpnOverlay(planDataCenter(req),req),
 'ai-pod':req=>aiPod(planDataCenter(req),req),
};
/** The builder for a scenario id, or undefined for an id we do not know (the plain tier design then runs). */
export const scenarioBuilder=(id:string):Builder|undefined=>Object.hasOwn(BUILDERS,id)?BUILDERS[id as ScenarioId]:undefined;

/** Plan a scenario by id. `overrides` tune the request (users, vendor, redundancy …) the same way the form does. */
export function planScenario(id:ScenarioId,overrides:Partial<PlanRequest>={},opts:{unconfigured?:boolean}={}):Plan{
 const info=scenarioInfo(id);
 if(!info)throw new Error(`planner: no scenario "${id}" (have ${SCENARIO_INFO.map(s=>s.id).join(', ')})`);
 // planNetwork is imported lazily: index.ts imports this module, so a top-level import would be a cycle
 const {planNetwork}=requirePlanner();
 return planNetwork({...info.request,...overrides,scenario:id},opts);
}
/** The scenario's facts and its plan together, for a guide that needs both. */
export function scenarioPlan(id:ScenarioId,overrides:Partial<PlanRequest>={},opts:{unconfigured?:boolean}={}):{info:ScenarioInfo;plan:Plan}{
 return {info:scenarioInfo(id)!,plan:planScenario(id,overrides,opts)};
}
type PlannerModule={planNetwork:(r:PlanRequest,o?:{unconfigured?:boolean})=>Plan};
let cached:PlannerModule|undefined;
function requirePlanner():PlannerModule{
 if(!cached)throw new Error('planner: scenarios are not wired yet (call registerPlanner first)');
 return cached;
}
/** index.ts calls this at module load so `planScenario` can run the full pipeline without an import cycle. */
export const registerPlanner=(m:PlannerModule)=>{cached=m;};
