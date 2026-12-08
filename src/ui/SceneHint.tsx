/* v39 (B-18): the 3D hint bar names the keys too, can be dismissed, and then folds to a small "?" that brings it back. */
import {useState} from 'react';
const KEY='atlas.hint3d.folded';
export function SceneHint({title,text}:{title:string;text:string}){
 const [folded,setFolded]=useState(()=>{try{return localStorage.getItem(KEY)==='1';}catch{return false;}});
 const set=(v:boolean)=>{setFolded(v);try{localStorage.setItem(KEY,v?'1':'0');}catch{/* private mode */}};
 if(folded)return <button type="button" className="scene-hint-fold" aria-label="Show 3D controls" title={title} onClick={()=>set(false)}>?</button>;
 return <span className="fine scene-hint" style={{color:"#E6EEF2",whiteSpace:"nowrap",opacity:1}} title={title}>{text}<button type="button" className="scene-hint-x" aria-label="Hide 3D controls hint" onClick={()=>set(true)}>×</button></span>;
}
