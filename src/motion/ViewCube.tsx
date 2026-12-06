/* Compact view cube for every 3D view (audit E-5 / C-8): replaces a 49 px preset bar with a 64 px corner control.
   Drives the shared CameraRig: click a face → that preset view (animated; reduced motion snaps), Iso / Frame buttons,
   and the cube itself turns with the camera. Finds the rig of the on-screen 3D view through the rig registry, so a
   scene only needs to use CameraRig (directly or via rigControls) — no props threading.
   <ViewCube host={containerEl}/>  or  <ViewCube rig={rig}/> */
import {useEffect,useReducer,useState} from 'react';
import {rigIn,onRigsChange,type CameraRig,type ViewPreset} from './camera';

const FACES:[ViewPreset,string,string][]=[
 ['front','Front','translateZ(28px)'],['rear','Rear','rotateY(180deg) translateZ(28px)'],
 ['right','Right','rotateY(90deg) translateZ(28px)'],['left','Left','rotateY(-90deg) translateZ(28px)'],
 ['top','Top','rotateX(90deg) translateZ(28px)'],['bottom','Base','rotateX(-90deg) translateZ(28px)'],
];

export function ViewCube({host,rig:given,label='3D view'}:{host?:Element|null;rig?:CameraRig|null;label?:string}){
 const [rig,setRig]=useState<CameraRig|undefined>(given??undefined);
 const [,tick]=useReducer((n:number)=>n+1,0);
 // find (and keep finding, as scenes mount/unmount their renderers) the rig of the view in `host`
 useEffect(()=>{if(given){setRig(given);return;}let raf=0;const find=()=>{const r=rigIn(host);setRig(prev=>prev===r?prev:r);if(!r)raf=requestAnimationFrame(find);};find();const off=onRigsChange(()=>{cancelAnimationFrame(raf);find();});return()=>{off();cancelAnimationFrame(raf);};},[host,given]);
 // follow the camera: re-render (throttled to animation frames) whenever the rig moves
 useEffect(()=>{if(!rig)return;let pending=0;const off=rig.subscribe(()=>{if(!pending)pending=requestAnimationFrame(()=>{pending=0;tick();});});return()=>{off();cancelAnimationFrame(pending);};},[rig]);
 if(!rig)return null;
 const {theta,phi}=rig.orientation;
 const rx=(phi-Math.PI/2)*180/Math.PI,ry=-theta*180/Math.PI;
 const go=(v:ViewPreset)=>{rig.setView(v);(rig.dom as HTMLElement).focus?.({preventScroll:true});};
 return <div className="viewcube" role="group" aria-label={`${label} camera`}>
  <div className="viewcube-stage" aria-hidden="false">
   <div className="viewcube-cube" style={{transform:`rotateX(${rx.toFixed(1)}deg) rotateY(${ry.toFixed(1)}deg)`}}>
    {FACES.map(([v,l,t])=><button key={v} type="button" className={`viewcube-face f-${v}`} style={{transform:t}} onClick={()=>go(v)} title={`${l} view (${'123456'[FACES.findIndex(f=>f[0]===v)]})`} aria-label={`${l} view`}>{l}</button>)}
   </div>
  </div>
  <div className="viewcube-row">
   <button type="button" onClick={()=>go('iso')} title="Isometric view (0)" aria-label="Isometric view">Iso</button>
   <button type="button" onClick={()=>rig.frameSelection()} title="Frame the selection (F) — double-click a part to focus it" aria-label="Frame selection">Frame</button>
  </div>
 </div>;
}
