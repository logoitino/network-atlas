/* Compact view cube for every 3D view (audit E-5 / C-8): replaces a 49 px preset bar with a 64 px corner control.
   Drives the shared CameraRig: click a face → that preset view (animated; reduced motion snaps), Iso / Frame buttons,
   and the cube itself turns with the camera. Finds the rig of the on-screen 3D view through the rig registry, so a
   scene only needs to use CameraRig (directly or via rigControls) — no props threading.
   <ViewCube host={containerEl}/>  or  <ViewCube rig={rig}/> */
import {useEffect,useRef,useState} from 'react';
import {rigIn,onRigsChange,type CameraRig,type ViewPreset} from './camera';

const FACES:[ViewPreset,string,string][]=[
 ['front','Front','translateZ(28px)'],['rear','Rear','rotateY(180deg) translateZ(28px)'],
 ['right','Right','rotateY(90deg) translateZ(28px)'],['left','Left','rotateY(-90deg) translateZ(28px)'],
 ['top','Top','rotateX(90deg) translateZ(28px)'],['bottom','Base','rotateX(-90deg) translateZ(28px)'],
];

const cubeTf=(rig:CameraRig)=>{const {theta,phi}=rig.orientation;return `rotateX(${((phi-Math.PI/2)*180/Math.PI).toFixed(1)}deg) rotateY(${(-theta*180/Math.PI).toFixed(1)}deg)`;};
export function ViewCube({host,rig:given,label='3D view'}:{host?:Element|null;rig?:CameraRig|null;label?:string}){
 const [rig,setRig]=useState<CameraRig|undefined>(given??undefined);
 const cube=useRef<HTMLDivElement>(null);
 // find (and keep finding, as scenes mount/unmount their renderers) the rig of the view in `host`
 useEffect(()=>{if(given){setRig(given);return;}let raf=0;const find=()=>{const r=rigIn(host);setRig(prev=>prev===r?prev:r);if(!r)raf=requestAnimationFrame(find);};find();const off=onRigsChange(()=>{cancelAnimationFrame(raf);find();});return()=>{off();cancelAnimationFrame(raf);};},[host,given]);
 // follow the camera: re-render (throttled to animation frames) whenever the rig moves
 // v36: follow the camera by writing the cube's transform directly (once per frame) — no React render per camera frame
 useEffect(()=>{if(!rig)return;let pending=0;const off=rig.subscribe(()=>{if(!pending)pending=requestAnimationFrame(()=>{pending=0;if(cube.current)cube.current.style.transform=cubeTf(rig);});});return()=>{off();cancelAnimationFrame(pending);};},[rig]);
 if(!rig)return null;
 const go=(v:ViewPreset)=>{rig.setView(v);(rig.dom as HTMLElement).focus?.({preventScroll:true});};
 return <div className="viewcube" role="group" aria-label={`${label} camera`}>
  <div className="viewcube-stage" aria-hidden="false">
   <div ref={cube} className="viewcube-cube" style={{transform:cubeTf(rig)}}>
    {FACES.map(([v,l,t])=><button key={v} type="button" className={`viewcube-face f-${v}`} style={{transform:t}} onClick={()=>go(v)} title={`${l} view (${({front:1,rear:2,left:3,right:4,top:5,bottom:6} as Record<string,number>)[v]})`} aria-label={`${l} view`}>{l}</button>)}
   </div>
  </div>
  <div className="viewcube-row">
   <button type="button" onClick={()=>go('iso')} title="Isometric view (0)" aria-label="Isometric view">Iso</button>
   <button type="button" onClick={()=>rig.frameSelection()} title="Frame the selection (F); nothing selected = fit all · double-click a part to fly to it" aria-label="Frame selection">Frame</button>
   <button type="button" onClick={()=>{rig.fitAll();(rig.dom as HTMLElement).focus?.({preventScroll:true});}} title="Fit everything (Home)" aria-label="Fit all">Fit</button>
  </div>
 </div>;
}
