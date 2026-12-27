/* v38: "Show me" — one entry point that takes a guide step's target (learn/howto.ts GuideTarget) to the place it lives
   and highlights it: devices / ports / optics / cables on the 2D map, PSUs and fans on the faceplate, rack units in the
   elevation, menus in the menu bar, inspector tabs, and data-center floor views (DcFloor mode / focus). The Builder owns
   the navigation (hosts); this module resolves the element and draws a ring + coach mark over it. */
import type {GuideTarget} from '../learn/howto';
import type {DcFocus} from '../dc/placement';

export type HighlightHosts={
 /** Optional active 3D representation; a device target can be framed without flattening to the map. */frameDevice3d?:(id:string)=>Promise<boolean>;
 /** 2D map: frame a device (pans / zooms it into the free area) */zoomToDevice:(id:string)=>void;
 select:(id:string)=>void;
 inspectPort:(e:{device:string;port:string})=>void;
 openTab:(id:string|undefined,tab:'physical'|'config'|'cli'|'desktop'|'facility')=>void;
 /** data center: switch to the floor / 3D hall / bring-up / monitor view and frame a focus */openDc:(siteId:string,view:string,focus?:DcFocus)=>void;
 /** rack elevation: show a rack (and unit) */openRack:(rack:string,u?:number,deviceId?:string)=>void;
 /** open a menu path in the menu bar (top menu, then items) */openMenu?:(path:string[])=>boolean;
 /** a rect the highlight should stay clear of (the guide panel) — the map pans the target out from under it */avoid?:()=>DOMRect|null;
 panBy?:(dx:number,dy:number)=>void;
};

/** "zone:mmr" / "rack:B01" → {kind,id}; a bare TIA role ("ER", "MDA") → a space by role. */
export function dcFocusOf(f?:string):DcFocus|undefined{
 if(!f)return;const m=/^(zone|space|hall|row|rack|slot|tray|crah|cdu|pdu|entrance|tmgb|site):(.+)$/.exec(f);
 if(m)return {kind:m[1] as DcFocus['kind'],id:m[2]};
 return {kind:'space',role:f as DcFocus['role'],label:f};
}

const esc=(s:string)=>typeof CSS!=='undefined'&&CSS.escape?CSS.escape(s):s.replace(/"/g,'\\"');
/** The on-screen element for a target, once the host has navigated to it (undefined when it is not rendered). */
export function targetElement(t:GuideTarget):Element|undefined{
 const q=(s:string)=>document.querySelector(s)??undefined;
 switch(t.kind){
  case 'device':return q(`svg.builder-diagram [data-device="${esc(t.deviceId)}"] > [role=button]`)??q(`[data-device="${esc(t.deviceId)}"]`);
  case 'port':case 'optic':return q(`[data-port="${esc(t.deviceId)}:${esc(t.slot)}"]`)??q(`svg.builder-diagram [data-device="${esc(t.deviceId)}"] > [role=button]`);
  case 'psu':case 'fan':{const s=t.slot.replace(/\D/g,'');return q(`.dock-inspector [data-part*="${t.kind}${s}" i]`)??[...document.querySelectorAll('.dock-inspector .an-card, .dock-inspector [data-part]')].find(e=>new RegExp(`\\b${t.kind==='psu'?'PSU':'Fan'}\\s*${s}\\b`,'i').test(e.textContent??''))??q(`svg.builder-diagram [data-device="${esc(t.deviceId)}"] > [role=button]`);}
  case 'rack-u':return (t.deviceId&&q(`svg.builder-diagram [data-device="${esc(t.deviceId)}"] > [role=button]`))||q(`svg.builder-diagram .rack-frame[data-rack="${esc(t.rack)}"]`)||q('svg.builder-diagram .rack-frame');
  case 'cable':return q(`svg.builder-diagram [data-cable="${esc(t.cableId)}"]`);
  case 'menu':{const items=[...document.querySelectorAll('.menu-list [role=menuitem], [role=menubar] [role=menuitem]')];const last=t.path[t.path.length-1];return items.reverse().find(e=>(e.textContent??'').trim().startsWith(last));}
  case 'tab':{const name=t.tab==='cli'?'CLI':t.tab[0].toUpperCase()+t.tab.slice(1);return [...document.querySelectorAll('.inspector-bar [role=tab]')].find(e=>(e.textContent??'').trim()===name||(t.tab==='facility'&&/Facility|Fiber map/.test(e.textContent??'')));}
  case 'zone':case 'dc':{
   // the floor plan's own focus highlight (DcFloor draws .dc-focus for the focused space / rack / tray)
   const f=q('.dc-floor-host .dc-focus rect,.dc-floor-host .dc-focus');if(f)return f;
   // else the control that opens the asked view (Design / Monitor / Bring-up / Facility tab), never the whole canvas
   const view=t.kind==='dc'?t.view:'floor',want=view==='bringup'?/bring.?up/i:view==='monitor'?/monitor/i:view==='facility'?/facility/i:view==='hall3d'?/3d/i:/design|floor/i;
   const tab=[...document.querySelectorAll<HTMLElement>('.dc-floor-host [role=tab], .dc-floor-host button')].find(e=>want.test(e.textContent??'')&&e.getBoundingClientRect().width>0);
   if(tab)return tab;
   if(t.kind==='dc'&&t.focus){const fx=t.focus.replace(/^\w+:/,'');const hit=[...document.querySelectorAll<HTMLElement>('.dc-floor-host label, .dc-floor-host h3, .dc-floor-host h4, .dc-floor-host summary')].find(e=>(e.textContent??'').toLowerCase().includes(fx.toLowerCase())&&e.getBoundingClientRect().width>0);if(hit)return hit;}
   return undefined;}
 }
}

/** Navigate to the target (through the hosts) — returns a short line for the coach mark. */
export function navigateTo(t:GuideTarget,h:HighlightHosts):string{
 switch(t.kind){
  case 'device':h.zoomToDevice(t.deviceId);h.select(t.deviceId);return 'This device';
  case 'port':case 'optic':h.zoomToDevice(t.deviceId);h.inspectPort({device:t.deviceId,port:t.slot});return t.kind==='optic'?'This cage — the transceiver goes here':'This port';
  case 'psu':case 'fan':h.openTab(t.deviceId,'physical');return t.kind==='psu'?`Power supply ${t.slot.replace(/\D/g,'')||''}`.trim():`Fan ${t.slot.replace(/\D/g,'')||''}`.trim();
  case 'rack-u':h.openRack(t.rack,t.u,t.deviceId);return t.u?`Rack ${t.rack} · U${t.u}`:`Rack ${t.rack}`;
  case 'cable':return 'This cable';
  case 'menu':h.openMenu?.(t.path);return t.path.join(' ▸ ');
  case 'tab':h.openTab(t.deviceId,t.tab);return `The ${t.tab==='cli'?'CLI':t.tab} tab`;
  case 'zone':h.openDc(t.siteId,'floor',{kind:'zone',id:t.zoneId});return 'This space on the floor plan';
  case 'dc':h.openDc(t.siteId,t.view,dcFocusOf(t.focus));return t.focus?`Data center · ${t.focus}`:'Data center';
 }
}

let active:{ring:HTMLElement;mark:HTMLElement;off:()=>void}|null=null;
/** Remove the current highlight (Esc, a click elsewhere, a new highlight, or after `ms`). */
export function clearHighlight(){if(!active)return;active.off();active.ring.remove();active.mark.remove();active=null;}

/** Draw a ring + coach mark over an element; it follows the element (scroll, camera moves) until cleared. */
export function ringElement(el:Element,label:string,ms=6000,/** v76: a red ring that leaves the rest of the screen as it is */stop=false){
 clearHighlight();
 const ring=document.createElement('div'),mark=document.createElement('div');ring.className='hl-ring';mark.className='hl-mark';mark.setAttribute('role','status');mark.textContent=label;if(stop){ring.classList.add('is-stop');mark.classList.add('is-stop');}
 const reduce=window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;if(reduce)ring.classList.add('still');
 document.body.append(ring,mark);
 let raf=0;const place=()=>{if(!el.isConnected){clearHighlight();return;}const r=el.getBoundingClientRect(),pad=6;
  Object.assign(ring.style,{left:r.left-pad+'px',top:r.top-pad+'px',width:r.width+pad*2+'px',height:r.height+pad*2+'px'});
  const below=r.bottom+44<innerHeight,mw=mark.offsetWidth;Object.assign(mark.style,{left:Math.max(8,Math.min(innerWidth-mw-8,r.left+r.width/2-mw/2))+'px',top:(below?r.bottom+10:r.top-mark.offsetHeight-10)+'px'});
  raf=requestAnimationFrame(place);};
 place();
 const key=(e:KeyboardEvent)=>{if(e.key==='Escape')clearHighlight();},down=(e:PointerEvent)=>{if(!(e.target as Element).closest?.('.guide2-showme'))clearHighlight();};
 window.addEventListener('keydown',key);window.addEventListener('pointerdown',down,true);const tm=window.setTimeout(clearHighlight,ms);
 active={ring,mark,off:()=>{cancelAnimationFrame(raf);window.clearTimeout(tm);window.removeEventListener('keydown',key);window.removeEventListener('pointerdown',down,true);}};
}

/** "Show me": navigate, wait for the target to render, keep it clear of the guide panel, and ring it. Resolves true when
    something was highlighted. */
export async function showTarget(t:GuideTarget,h:HighlightHosts,coachLabel?:string):Promise<boolean>{
 if(t.kind==='device'&&h.frameDevice3d&&await h.frameDevice3d(t.deviceId))return true;
 const label=coachLabel||navigateTo(t,h);
 if(coachLabel)navigateTo(t,h);
 // map targets: let the camera glide (zoom-to-device ≈ 320 ms) finish before measuring
 if(t.kind==='device'||t.kind==='port'||t.kind==='optic'||t.kind==='cable')await new Promise(r=>setTimeout(r,520));
 for(let i=0;i<24;i++){await new Promise(r=>setTimeout(r,i<4?60:120));const el=targetElement(t);if(!el)continue;
  const av=h.avoid?.(),r=el.getBoundingClientRect();
  // the target sits under the guide panel: pan the map so it lands in the free area beside the panel
  if(av&&h.panBy&&r.right>av.left&&r.left<av.right&&r.bottom>av.top&&r.top<av.bottom&&el.closest('svg.builder-diagram')){const free=av.left>innerWidth/2?av.left/2:(av.right+innerWidth)/2;const dx=r.width<av.left-16?free-(r.left+r.width/2):(av.left-16)-r.right;h.panBy(dx,0);await new Promise(res=>setTimeout(res,520));}
  ringElement(el,label);return true;}
 // the asked tab / part is not there (an AP has no Desktop tab): point at the device instead
 const dev=('deviceId' in t&&t.deviceId)||undefined;if(dev&&t.kind!=='device'){const el=targetElement({kind:'device',deviceId:dev});if(el){ringElement(el,coachLabel||'This device');return true;}}
 return false;
}
