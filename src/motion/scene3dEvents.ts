/* v50 (provisional — UX will name the final hooks): the 3D views' bridge to the shared selection model and context menu.
   Right-click / long-press and double-click on a device or port in the 3D bench, 3D racks and 360° viewer emit ONE event shape
   at the cursor, so the shared context menu and Configure panel work in every view. Rename here only. */
export type Scene3dView='3d-bench'|'3d-racks'|'360';
export type Scene3dTarget={view:Scene3dView;kind:'device'|'port'|'canvas';id?:string;port?:string;x:number;y:number};
export const SCENE3D_CONTEXT='atlas:3d-context',SCENE3D_SELECT='atlas:3d-select';
const fire=(name:string,d:Scene3dTarget)=>{if(typeof window!=='undefined')window.dispatchEvent(new CustomEvent(name,{detail:d}));};
/** Right-click (context menu) on a device / port / empty canvas in a 3D view. */
export const emit3dContext=(d:Scene3dTarget)=>fire(SCENE3D_CONTEXT,d);
/** Double-click / explicit select on a device or port in a 3D view. */
export const emit3dSelect=(d:Scene3dTarget&{via:'dblclick'|'click'|'key'})=>fire(SCENE3D_SELECT,d);
/** Wire right-click on a 3D canvas: `pick` resolves what is under the cursor. A right-DRAG pans the camera and opens no menu. Works with
    both platform orders: Linux/macOS fire `contextmenu` on press (decided on release), Windows after release (decided at once).
    Returns the detach function. */
export function attach3dContext(el:HTMLElement,view:Scene3dView,pick:(e:MouseEvent)=>{device?:string;port?:{device:string;port:string}|null}){
 let press:{x:number;y:number;moved:boolean;pending:MouseEvent|null}|null=null,last:{moved:boolean;t:number}|null=null;
 const emit=(e:MouseEvent,x:number,y:number)=>{const h=pick(e);emit3dContext(h.port?{view,kind:'port',id:h.port.device,port:h.port.port,x,y}:h.device?{view,kind:'device',id:h.device,x,y}:{view,kind:'canvas',x,y});};
 const down=(e:PointerEvent)=>{if(e.button===2)press={x:e.clientX,y:e.clientY,moved:false,pending:null};};
 const move=(e:PointerEvent)=>{if(press&&Math.hypot(e.clientX-press.x,e.clientY-press.y)>5)press.moved=true;};
 const up=(e:PointerEvent)=>{if(e.button!==2||!press)return;const p=press;press=null;last={moved:p.moved,t:performance.now()};if(p.pending&&!p.moved)emit(p.pending,p.x,p.y);};
 const ctx=(e:MouseEvent)=>{e.preventDefault();
  if(press){press.pending=e;return;}                                                     // press-time contextmenu: decide on release
  if(last&&performance.now()-last.t<600){const m=last.moved;last=null;if(!m)emit(e,e.clientX,e.clientY);return;} // release-time (Windows)
  emit(e,e.clientX,e.clientY);};                                                          // keyboard Menu key / Shift+F10
 el.addEventListener('pointerdown',down,true);el.addEventListener('pointermove',move,true);el.addEventListener('pointerup',up,true);el.addEventListener('contextmenu',ctx);
 return ()=>{el.removeEventListener('pointerdown',down,true);el.removeEventListener('pointermove',move,true);el.removeEventListener('pointerup',up,true);el.removeEventListener('contextmenu',ctx);};
}
