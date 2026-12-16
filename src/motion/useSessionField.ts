import {useLayoutEffect,useState} from 'react';
// Fixed keys only. Keep the last committed value in this document, never in a shared URL.
const fields=new Map<string,unknown>();
export function useSessionField<T>(key:string,initial:T|(()=>T)){
 const [value,set]=useState<T>(()=>fields.has(key)?fields.get(key) as T:typeof initial==='function'?(initial as ()=>T)():initial);
 useLayoutEffect(()=>{fields.set(key,value);},[key,value]);
 return [value,set] as const;
}
