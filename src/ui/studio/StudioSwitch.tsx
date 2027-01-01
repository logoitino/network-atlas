import './studio-switch.css';
/** Project Studio has two halves, the project steps and the floor plans. This one control moves between them, in the same place on both. */
export function StudioSwitch({at,onGo}:{at:'studio'|'plans';onGo:()=>void}){
 return <div className="st-mode-seg" role="group" aria-label="Studio workspace">
  <button type="button" aria-pressed={at==='studio'} onClick={at==='studio'?undefined:onGo} title="Plan, design, materials, build, execute and hand over">Studio</button>
  <button type="button" aria-pressed={at==='plans'} onClick={at==='plans'?undefined:onGo} title="Calibrate floor plans, trace walls, place APs and drops, measure cable">Floor Plans</button>
 </div>;
}
