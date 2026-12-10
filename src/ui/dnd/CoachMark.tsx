/* First-use coach marks for drag interactions: one short real-world procedure the first time a user carries a
   device, cable (per medium), optic or PSU. Remembered per kind in localStorage; the host hides it whenever a
   larger guide (build guide, career path, failure lab, guided exercise) is open — one guide at a time. */
export type CoachKind='device'|'rack'|'cable:copper'|'cable:fibre'|'cable:dac'|'cable:aoc'|'cable:power'|'cable:console'|'cable:stack'|'optic'|'psu';
const KEY='atlas.coach.';
export function coachSeen(k:CoachKind):boolean{try{return window.localStorage.getItem(KEY+k)==='1';}catch{return false;}}
export function markCoach(k:CoachKind){try{window.localStorage.setItem(KEY+k,'1');}catch{/* private mode: show again next time */}}
export function resetCoaches(){try{for(const k of Object.keys(window.localStorage))if(k.startsWith(KEY))window.localStorage.removeItem(k);}catch{/* ignore */}}

export const COACH_TEXT:Record<'device'|'rack'|'optic'|'psu',{title:string;body:string}>={
 device:{title:'Placing equipment',body:'Real installs start with a survey: check the rack has free U, rails that fit the depth, two power feeds and front-to-back airflow matching the aisle. Drop on the map, or in Data Center on a green slot.'},
 rack:{title:'Rack mounting',body:'Two people for anything over 2U. Fit rails at the same U front and rear, slide the chassis in until the rail latches click, then fit screws. Heaviest gear lowest; leave the slot green only if depth, rails and power all fit.'},
 optic:{title:'Seating an optic',body:'Match the optic to the port (SFP/QSFP generation) and to the fibre (SR = multimode, LR/FR = single-mode). Open the bail, slide in until it clicks, close the bail. Keep dust caps on until the fibre is clean and ready.'},
 psu:{title:'Hot-swap PSU',body:'Confirm the other PSU is OK first: green LED, and the power-supply status (e.g. "show environment power" on IOS / NX-OS / EOS, "show chassis environment" on Junos). Unplug that PSU\'s cord, release the latch, pull the handle straight out. Insert the new one until the latch clicks, then reconnect power and confirm OK.'},
};

export function CoachMark({title,body,onClose,onMore,onWalk,cancel,style}:{title:string;body:string;onClose:()=>void;onMore?:()=>void;onWalk?:()=>void;
 /** While something is carried, the coach keeps the put-back affordance (the Live guide is hidden under it). */cancel?:{label:string;run:()=>void};style?:React.CSSProperties}){
 return <div className="dnd-coach" role="note" aria-live="polite" style={style} onPointerDown={e=>e.stopPropagation()}>
  <b>{title}</b><p>{body}</p>
  <button type="button" onClick={onClose}>Got it</button>{onMore&&<button type="button" className="more" onClick={onMore}>Open the full procedure</button>}{onWalk&&<button type="button" className="more" onClick={onWalk}>Walk me through it</button>}{cancel&&<button type="button" className="more cancel" onClick={cancel.run}>{cancel.label}</button>}
 </div>;
}
