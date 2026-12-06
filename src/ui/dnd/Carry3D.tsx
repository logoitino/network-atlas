/* Carrying a cable over the 3D views: the real connector follows the pointer (DOM-positioned, no re-render), with
   the held state, the far-end instruction, and the last refusal reason from the engine's compatibility check. */
import {useEffect,useRef} from 'react';
import {ConnectorHead} from './ConnectorHead';
import {cableMech} from '../../motion/cable';
import {CABLE_TYPES,type CableType} from '../../cabling';

export function Carry3D({type,fromLabel,why,onCancel}:{type:CableType;fromLabel?:string;why?:string;onCancel:()=>void}){
 const el=useRef<HTMLDivElement>(null);
 useEffect(()=>{const mv=(e:PointerEvent)=>{const d=el.current;if(d){d.style.transform=`translate3d(${e.clientX+14}px,${e.clientY-62}px,0)`;d.style.opacity='1';}};window.addEventListener('pointermove',mv,{passive:true});return ()=>window.removeEventListener('pointermove',mv);},[]);
 const m=cableMech(type);
 return <>
  {/* once the first end is seated, the 3D scene draws the real plug and lead (heldCable); the page icon would look like a plug standing on the chassis */}
  {!fromLabel&&<div ref={el} className="dnd-carry3d" aria-hidden="true" style={{opacity:0}}><ConnectorHead family={m.connector} color={m.color} scale={1.2}/></div>}
  <div className="dnd-carry3d-card" role="note" aria-live="polite">
   <b>{fromLabel?`${CABLE_TYPES[type].label} plugged into ${fromLabel}`:`Holding ${CABLE_TYPES[type].label}`}</b>
   <span>{fromLabel?'Click the far-end port in 3D to plug the other end.':'Click a port in 3D to plug it in.'}</span>
   {why&&<span className="why">Can't plug there: {why}</span>}
   <button type="button" onClick={onCancel}>Put it back (Esc)</button>
  </div>
 </>;
}
