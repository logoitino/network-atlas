/* One port-naming helper for every UI string (v38). A person never reads an internal slot id (Cu1, Fo3, Sk1, Pwr1, Out7…).
   Single source of truth: the faceplate label — the text before " · " (panels.ts jacks / rear jacks / service ports). Fallbacks,
   in order: the device CLI's interface name for managed gear, the service-port label, then a kind-specific generic name.
   Contexts:
   - 'short' (default): the clean printed name — Gi1/0/1, Ethernet1/49, eno1, iDRAC, Port 3, LAN 1, WAN, PoE In, Outlet 7, PSU 1
   - 'long':  the full faceplate label incl. notes ("GigabitEthernet1/0/1 · 1G PoE+")
   - 'cli':   the name the device's console prints (cliName; stack-aware), short for non-CLI gear
   - 'label': the printed short name as one TIA-606 token (Gi1/0/49, 03 on a patch panel, CX8-1, NIC1, eno1, PSU-1, Outlet-7)
   - 'aria':  `${device name} ${short}` */
import {ports,type Device} from './board.ts';
import {panelSpec,mgmtCliName} from './panels.ts';
/* The CLI namer registers itself (src/cli/common.ts) so this module stays at the bottom of the import graph — it is used by
   cabling/hardware during module initialisation, before the CLI modules exist. */
type CliNamer={cliName:(d:Device,p:string)=>string;flavorOf:(d:Device)=>unknown};
let CLI:CliNamer|undefined;
export function registerCliNamer(c:CliNamer):void{CLI=c;}
const cliName=(d:Device,p:string):string=>{if(!CLI)throw new Error('no cli');return CLI.cliName(d,p);};
const flavorOf=(d:Device):unknown=>{if(!CLI)throw new Error('no cli');return CLI.flavorOf(d);};
import {servicePort} from './service.ts';

export type PortCtx='short'|'long'|'cli'|'label'|'aria';
/** Internal slot ids that must never reach a person. */
export const INTERNAL_PORT_ID=/^(Cu|Fo|Sk|Ser|Se|Pwr|Con|Usb|Out|Mpo|Mgmt)\d+(?:\/\d)?$/;
const MANAGED=new Set(['switch','router','firewall']);
const SERVICE=/^(Pwr|Out|Con|Usb|Ser)\d+$/;
/** Gear with an interface CLI (IOS, NX-OS, EOS, Junos, AOS-CX, FortiOS, PAN-OS, FBOSS, NVUE, Linux hosts); consumer web-UI, UniFi and
    Meraki gear, patch panels and PDUs name ports by their printed labels only. */
const hasCli=(d:Device)=>{if(!MANAGED.has(d.kind)&&d.kind!=='server')return false;try{const f=String(flavorOf(d));return !['webui','unifi','meraki','none'].includes(f);}catch{return false;}};

/** Full faceplate label of a slot: front or rear jack, else a service socket's label. */
export function faceLabel(d:Device,port:string):string|undefined{
 try{const s=panelSpec(d),j=s.jacks.find(x=>x.slot===port)??s.rearJacks?.find(x=>x.slot===port);if(j)return j.label;
  const r=panelSpec(d,{side:'rear'}).jacks.find(x=>x.slot===port);if(r)return r.label;}catch{/* no panel */}
 try{const sp=servicePort(d,port);if(sp)return sp.label;}catch{/* no service plane */}
 return undefined;
}
/** The name part of a label: before " · ", without "(notes)", trimmed; host labels "CX8 1 · ens1f0 · …" keep the printed tag. */
function headOf(label:string):string{return label.split(' · ')[0].replace(/\s*\([^)]*\)/g,'').replace(/\s+(inlet|input)$/i,'').trim();}
/** A head reads as a port name (not a sentence): ≤ 24 chars, ≤ 3 words, no internal id. */
const isName=(h:string)=>Boolean(h)&&h.length<=24&&h.split(/\s+/).length<=3&&!INTERNAL_PORT_ID.test(h)&&/^[A-Za-z0-9]/.test(h);
const GENERIC:[RegExp,(n:string)=>string][]=[[/^Cu(\d+)$/,n=>`Port ${n}`],[/^Fo(\d+)$/,n=>`SFP ${n}`],[/^Sk(\d+)$/,n=>`StackPort${n}`],[/^Pwr(\d+)$/,n=>`PSU ${n}`],[/^Out(\d+)$/,n=>`Outlet ${n}`],
 [/^Con(\d+)$/,n=>n==='1'?'Console':`Console ${n}`],[/^Usb(\d+)$/,n=>`USB ${n}`],[/^Se(?:r)?(\d+)$/,n=>`Serial ${n}`],[/^Mpo(\d+)$/,n=>`MPO ${n}`],[/^Mgmt(\d+)$/,()=>'MGMT']];
/** Last-resort generic name for an id (never the id itself). */
export function genericPortName(port:string):string{const lane=/^(\w+?)\/(\d)$/.exec(port);if(lane)return `${genericPortName(lane[1])}/${lane[2]}`;for(const [re,f] of GENERIC){const m=re.exec(port);if(m)return f(m[1]);}return port;}
const ABBR:[RegExp,string][]=[[/^HundredGigE/,'Hu'],[/^FortyGigabitEthernet/,'Fo'],[/^TwentyFiveGigE/,'Twe'],[/^TenGigabitEthernet/,'Te'],[/^GigabitEthernet/,'Gi'],[/^FastEthernet/,'Fa'],[/^Ethernet(?=\d)/,'Eth']];

function shortName(d:Device,port:string):string{
 if(port==='Mgmt0'&&MANAGED.has(d.kind)){try{return mgmtCliName(d);}catch{return 'MGMT';}}
 const lab=faceLabel(d,port),h=lab?headOf(lab):'';
 if(isName(h))return h;
 if(!SERVICE.test(port)&&hasCli(d)){try{const c=cliName(d,port);if(c&&!INTERNAL_PORT_ID.test(c))return c;}catch{/* fall through */}}
 return genericPortName(port);
}
/** The name a person reads for this port (never an internal slot id). */
// Naming a port reads the faceplate spec, so the same question costs the same work every time it is asked — and the
// guide, the labels and the cabling list ask about the same ports over and over. Devices are immutable while a view
// is rendered, so memoise per device object.
const nameCache=new WeakMap<Device,Map<string,string>>();
export function portDisplayName(d:Device,port:string,ctx:PortCtx='short'):string{
 if(!d)return genericPortName(port);
 const key=`${ctx}|${port}`;let byPort=nameCache.get(d);
 const hit=byPort?.get(key);if(hit!==undefined)return hit;
 const out=portDisplayNameRaw(d,port,ctx);
 if(!byPort){byPort=new Map();nameCache.set(d,byPort);}
 byPort.set(key,out);return out;
}
function portDisplayNameRaw(d:Device,port:string,ctx:PortCtx):string{
 if(!d)return genericPortName(port);
 switch(ctx){
  case 'aria':return `${d.name} ${shortName(d,port)}`;
  case 'long':{const lab=faceLabel(d,port);return lab&&!INTERNAL_PORT_ID.test(headOf(lab))?lab:shortName(d,port);}
  case 'cli':{if(SERVICE.test(port)||!hasCli(d))return shortName(d,port);try{const c=cliName(d,port);if(c&&!INTERNAL_PORT_ID.test(c))return c;}catch{/* fall back */}return shortName(d,port);}
  case 'label':{
   if(d.kind==='patch'){const m=shortName(d,port).match(/(\d+)(?!.*\d)/);return m?m[1].padStart(2,'0'):genericPortName(port).replace(/\s+/g,'');}
   // the printed short name, tokenised (CX8 1 → CX8-1, NIC1, Gi1/0/49, eno1, PSU-1); shortName already falls back to the CLI name
   // and then to a generic name only when nothing is printed
   let s=shortName(d,port);for(const [re,a] of ABBR)s=s.replace(re,a);
   return s.replace(/\s+/g,'-').replace(/[^\w./:-]/g,'')||genericPortName(port).replace(/\s+/g,'');}
  default:return shortName(d,port);
 }
}
/** `${device} ${port}` for messages, e.g. "SW1 Gi1/0/1". */
export const portTitle=(d:Device,port:string)=>`${d.name} ${portDisplayName(d,port)}`;
/** Every port id of a device that has a display name (data, management, stack and service ports). */
export function allPortIds(d:Device):string[]{
 const ids=new Set<string>(ports(d));try{for(const j of [...panelSpec(d).jacks,...(panelSpec(d).rearJacks??[])])if(j.slot)ids.add(j.slot);}catch{/* no panel */}
 return [...ids];
}
