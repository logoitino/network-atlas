/* Tiny external store for per-frame values (swap pose, 3D drag deltas) so a 60 fps animation re-renders only the
   component that consumes it, never the whole Builder tree. */
import {useSyncExternalStore} from 'react';

export interface Store<T>{get():T;set(v:T):void;subscribe(fn:()=>void):()=>void}
export function createStore<T>(init:T):Store<T>{
 let v=init;const subs=new Set<()=>void>();
 return {get:()=>v,set(n){if(Object.is(n,v))return;v=n;subs.forEach(f=>f());},subscribe(fn){subs.add(fn);return ()=>{subs.delete(fn);};}};
}
export function useStore<T>(s:Store<T>):T{return useSyncExternalStore(s.subscribe,s.get,s.get);}
/** Render-prop bridge: `<StoreView store={s}>{v=><Heavy prop={v}/>}</StoreView>` re-renders only that subtree. */
export function StoreView<T>({store,children}:{store:Store<T>;children:(v:T)=>React.ReactNode}){const v=useStore(store);return <>{children(v)}</>;}
