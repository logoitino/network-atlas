import {useSyncExternalStore} from 'react';
import {FIT_MODE_TEXT,getFitMode,setFitMode,subscribeFitMode,type FitMode} from '../../fitMode.ts';
import './optics.css';
export const useFitMode=():FitMode=>useSyncExternalStore(subscribeFitMode,getFitMode,getFitMode);
/** Automatic / Manual module fitting. The same switch everywhere, so the choice is visible wherever a cable is in play. */
export function FitModeSwitch({compact,label='Modules',onChange}:{compact?:boolean;label?:string;onChange?:(m:FitMode)=>void}){
 const mode=useFitMode();
 return <div className={`fit-switch${compact?' compact':''}`}>
  <span className="fit-switch-l">{label}</span>
  <span className="fit-seg" role="radiogroup" aria-label="Module fitting">{(['auto','manual'] as const).map(m=><button key={m} type="button" role="radio" aria-checked={mode===m} title={FIT_MODE_TEXT[m].hint} onClick={()=>{setFitMode(m);onChange?.(m);}}>{FIT_MODE_TEXT[m].label}</button>)}</span>
  {!compact&&<small>{FIT_MODE_TEXT[mode].hint}</small>}
 </div>;
}
