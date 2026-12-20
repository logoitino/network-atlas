/* Shared Apple-grade inline search bar (div role="search" so Meta Artifacts sandbox="allow-scripts" never blocks Enter). */
import {useRef} from 'react';
import './search.css';

export function SearchBar({
 value,
 onChange,
 placeholder='Search…',
 ariaLabel='Search',
 count,
 total,
 compact=false,
 autoFocus=false,
 onEnterFirst,
 className='',
}:{
 value:string;
 onChange:(next:string)=>void;
 placeholder?:string;
 ariaLabel?:string;
 count?:number;
 total?:number;
 compact?:boolean;
 autoFocus?:boolean;
 onEnterFirst?:()=>void;
 className?:string;
}){
 const ref=useRef<HTMLInputElement>(null);
 const hasQuery=value.trim().length>0;
 return <div className={`atlas-search${compact?' is-compact':''}${className?` ${className}`:''}`} role="search">
  <svg className="atlas-search-icon" viewBox="0 0 16 16" aria-hidden="true"><circle cx="7" cy="7" r="4.8"/><path d="m10.6 10.6 3.4 3.4"/></svg>
  <input
   ref={ref}
   type="search"
   value={value}
   autoFocus={autoFocus}
   aria-label={ariaLabel}
   placeholder={placeholder}
   onChange={e=>onChange(e.target.value)}
   onKeyDown={e=>{
    if(e.key==='Escape'&&value){
     e.preventDefault();
     e.stopPropagation();
     onChange('');
    }else if(e.key==='Enter'&&hasQuery&&onEnterFirst){
     e.preventDefault();
     onEnterFirst();
    }
   }}
  />
  {hasQuery&&count!==undefined&&<span className="atlas-search-count" aria-live="polite">{total!==undefined?`${count}/${total}`:`${count}`}</span>}
  {hasQuery&&<button type="button" className="atlas-search-clear" aria-label={`Clear ${ariaLabel.toLowerCase()}`} onClick={()=>{onChange('');ref.current?.focus();}}>×</button>}
 </div>;
}
