/* Pure transition classification: keeps persistent navigation chrome anchored and gives Back/Forward and Studio steps calm directional motion. */

export type TransitionKind='page'|'view'|'studio-step'|'start'|'chassis'|'screen';
export type TransitionDir='forward'|'back'|'none';
export type TransitionChrome='none'|'nav'|'hud';

const STUDIO_ORDER=['plan','design','materials','build','execute','handover'] as const;

export function chromeForKind(kind:TransitionKind):TransitionChrome{
 if(kind==='view'||kind==='chassis')return 'hud';
 if(kind==='page'||kind==='studio-step')return 'nav';
 return 'none';
}

export function classifyRouteTransition(fromRoute:string,toRoute:string,delta:-1|0|1=0):{kind:TransitionKind;dir:TransitionDir;chrome:TransitionChrome}{
 // StartScreen sits fixed over the whole viewport (z-index 200): never anchor nav above it.
 if(fromRoute==='start'||toRoute==='start'){
  const dir:TransitionDir=toRoute==='start'?'back':'forward';
  return {kind:'start',dir,chrome:'none'};
 }
 if(fromRoute.startsWith('studio/')&&toRoute.startsWith('studio/')){
  const a=STUDIO_ORDER.indexOf(fromRoute.slice(7) as (typeof STUDIO_ORDER)[number]);
  const b=STUDIO_ORDER.indexOf(toRoute.slice(7) as (typeof STUDIO_ORDER)[number]);
  const dir:TransitionDir=delta<0?'back':delta>0?'forward':(a>=0&&b>=0&&b<a?'back':'forward');
  return {kind:'studio-step',dir,chrome:'nav'};
 }
 const kind:TransitionKind='page';
 const dir:TransitionDir=delta<0?'back':delta>0?'forward':'none';
 return {kind,dir,chrome:chromeForKind(kind)};
}
