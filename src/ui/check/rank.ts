/* v45 QA P1-3 / P1-4: which failing expectation Check walks first ("First cause").
   - A protocol fault (L3VPN route-targets / VRF, BGP, 802.1X / RADIUS / NAC, PIM / multicast) comes before the generic
     reachability faults it explains — "RED-CE-2 has no route" is a consequence of PE-2's missing route-target import, so
     its static-route fix must not be offered first.
   - A cable fault on an unused out-of-band port (iDRAC / BMC / iLO / IPMI / mgmt) is never the first cause.
   The engine's own root-cause order refines this where it exists (pilot: src/net/mission.ts rootCauses). */
import type {FixWalk,Fault} from '../../learn/guidedFix';

export const PROTO=/route[- ]?target|\brt\b|\bvrf\b|l3vpn|\bvpn\b|\bmpls\b|\bldp\b|\bbgp\b|next[- ]hop|802\.1x|dot1x|\bnac\b|radius|\bmab\b|\bpim\b|multicast|mroute|igmp|rendezvous|\brp\b/i;
const OOB=/idrac|\bbmc\b|\bilo\b|ipmi|\bmgmt0?\b|out[- ]of[- ]band|\boob\b/i;
const CABLE=/cable|no link|unplugged|not cabled|carrier|no carrier/i;
export const isOobCable=(f?:Fault,label='')=>Boolean(f)&&CABLE.test(f!.title)&&OOB.test(`${f!.title} ${label} ${JSON.stringify(f!.targets??'')}`);
export const isProtocolFault=(f?:Fault,label='',kind='')=>kind==='protocol'||kind==='routeLearned'||kind==='neighborUp'||Boolean(f&&PROTO.test(`${f.title} ${label}`));

/** rank of a failing result (lower first); Infinity when it is not a candidate */
export function causeRank(r:FixWalk['results'][number]):number{
 if(r.ok||r.blockedOnPurpose||!r.faults.length)return Infinity;const f=r.faults[0],k=r.goal.kind;
 if(isOobCable(f,r.label))return 90;
 if(isProtocolFault(f,r.label,k))return 0;
 if(k==='reach'||k==='internet'||k==='getDhcp')return 20;
 return 10;
}
/** the walk with its current goal / fault chosen by causeRank (stable: equal ranks keep the walk's own order);
    `prefer` (fault ids in the engine's root-cause order) wins when one of them is present and is not an unused OOB cable */
export function rankWalk(w:FixWalk,prefer:string[]=[]):FixWalk{
 if(!w.results.length)return w;
 for(const id of prefer){for(let i=0;i<w.results.length;i++){const r=w.results[i];if(r.ok||r.blockedOnPurpose)continue;const f=r.faults.find(x=>x.id===id);if(f&&!isOobCable(f,r.label))return {...w,current:{goalIdx:i,fault:f}};}}
 let best=-1,br=Infinity;w.results.forEach((r,i)=>{const k=causeRank(r);if(k<br){br=k;best=i;}});
 if(best<0)return w;const r=w.results[best];
 /* inside the chosen goal, an unused OOB cable fault is never the first cause either */
 const f=r.faults.find(x=>!isOobCable(x,r.label))??r.faults[0];
 return {...w,current:{goalIdx:best,fault:f}};
}
/** a reachability fault that a failing protocol expectation explains (its fix would paper over the real cause) */
export function explainedBy(w:FixWalk,i:number):string|undefined{
 const r=w.results[i];if(!r||r.ok||causeRank(r)<20)return undefined;
 const p=w.results.find(x=>!x.ok&&!x.blockedOnPurpose&&causeRank(x)===0);return p?(p.faults[0]?.title??p.label):undefined;
}
