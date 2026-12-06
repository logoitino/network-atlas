/* Presence: keeps a panel mounted for its exit animation, then unmounts it. Enter/exit motion comes from CSS
   (`.atlas-presence.is-in > *` / `.is-out > *`) using the library's spring easings; reduced motion unmounts at once. */
import {useEffect,useRef,useState,type ReactNode} from 'react';
import {reducedMotion} from './index';

export function Presence({show,children,exitMs=200}:{show:boolean;children:ReactNode;exitMs?:number}){
 const [mounted,setMounted]=useState(show),last=useRef<ReactNode>(children);
 if(show)last.current=children;
 useEffect(()=>{
  if(show){setMounted(true);return;}
  if(reducedMotion()){setMounted(false);return;}
  const id=window.setTimeout(()=>setMounted(false),exitMs);return ()=>window.clearTimeout(id);
 },[show,exitMs]);
 if(!show&&!mounted)return null;
 return <div className={`atlas-presence ${show?'is-in':'is-out'}`} style={{display:'contents'}} aria-hidden={show?undefined:true}>{show?children:last.current}</div>;
}
