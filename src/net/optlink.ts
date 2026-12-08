/* Optical / twinax link realism (v42): what real gear checks once a module is seated and light (or signal) arrives —
   FEC per PMD (IEEE clause defaults; a mismatch keeps the PCS from locking), breakout mode configured on the head port,
   vendor-coded optics (Cisco err-disables uncoded modules, Arista warns, Juniper raises an alarm), and the module's power
   class against the cage. Optic/fibre/reach/polarity/cage mating is checked by the cabling layer (cabling.ts
   inspectCableCompatibility) and the optical budget by path/budget.ts; these issues ride on the engine's physical-layer
   analysis (phys.ts) so the link state, portDetail, the CLI and Check my setup all see the same verdict and reason.
   Teaching-grade defaults modelled on IEEE 802.3 and vendor guides, not a certification reference. */
import type {Board,Cable,Device} from '../board.ts';
import {portDisplayName} from '../portNames.ts';
import {portOptic,cageClass,BREAKOUT,breakoutHead} from '../cabling.ts';
import {QSFP_OPTICS,SFP_OPTICS,isQsfpOptic,isSfpOptic} from '../optics.ts';
import {slotModule,vendorCheck} from '../opticsCatalog.ts';
import {panelSpec} from '../panels.ts';
import {flavorOf} from '../cli/common.ts';
import type {PhysIssue} from './phys.ts';

type End={dev:Device;port:string};
export type FecMode='none'|'fc'|'rs'|'rs544';
export const FEC_LABEL:Record<FecMode,string>={none:'off',fc:'FC-FEC / BASE-R (CL74)',rs:'RS-FEC RS(528,514) (CL91/CL108)',rs544:'RS-FEC RS(544,514) "KP4" (CL119)'};
const PAM4_100=new Set(['DR1','FR1','LR1']);
/** Default FEC of a PMD at a lane rate: what `fec auto` resolves to, and whether the PMD's error budget needs it. */
export function fecDefault(optic:string|undefined,rateMbps:number,cable?:Cable,lengthM=2):{mode:FecMode;required:boolean;why:string}{const o=String(optic??''),g=rateMbps/1000,t=String(cable?.type??'');
 const twinax=/dac|cr|twinax/i.test(t)||/^DAC/.test(o);
 if(g>=200||g===50||PAM4_100.has(o)||/^DR4-BO$/.test(o))return {mode:'rs544',required:true,why:`${g}G${PAM4_100.has(o)?` ${o}`:''} uses PAM4 lanes: RS(544,514) "KP4" FEC (IEEE 802.3 cl119/cl91) is mandatory`};
 if(g>=100){if(o==='LR4'||o==='LR4-40')return {mode:'none',required:false,why:'100GBASE-LR4 meets its BER without FEC (off by default; RS-FEC optional)'};
  return {mode:'rs',required:true,why:`100G ${twinax?'CR4 twinax':o||'4-lane NRZ'}: RS(528,514) FEC (cl91) is required by the PMD`};}
 if(g>=40)return {mode:'none',required:false,why:'40G (4 × 10G NRZ) runs without FEC'};
 if(g>=25){if(twinax){if(lengthM<=2)return {mode:'fc',required:false,why:'25GBASE-CR-S (≤ 2–3 m twinax): BASE-R FC-FEC (cl74)'};return {mode:'rs',required:true,why:'25GBASE-CR-L (> 3 m twinax): RS-FEC (cl108) required'};}
  if(o==='LR')return {mode:'none',required:false,why:'25GBASE-LR: FEC optional (off by default)'};
  return {mode:'rs',required:true,why:`25G ${o||'optic'}: RS-FEC (cl108) required by 25GBASE-SR/BX/CWDM`};}
 return {mode:'none',required:false,why:'10G and slower: no FEC'};}
/** Effective FEC on a port: explicit config wins (`fec rs|fc|off`; `rs` on a PAM4 port means KP4), else the PMD default. */
export function fecEffective(d:Device,port:string,rateMbps:number,cable?:Cable,lengthM?:number):{mode:FecMode;configured:'auto'|'off'|'rs'|'fc';required:boolean;why:string}{
 const f=String((d.net?.ifaces?.[port] as {fec?:string}|undefined)?.fec??'auto');const def=fecDefault(portOptic(d,port),rateMbps,cable,lengthM);
 const cfg=f==='none'||f==='off'?'off':f==='rs'||f==='rs-fec'||f==='cl91'||f==='cl108'||f==='kp4'?'rs':f==='fc'||f==='fc-fec'||f==='cl74'||f==='base-r'?'fc':'auto';
 const mode:FecMode=cfg==='auto'?def.mode:cfg==='off'?'none':cfg==='fc'?'fc':def.mode==='rs544'?'rs544':'rs';return {mode,configured:cfg,required:def.required,why:def.why};}

const nm=(e:End)=>`${e.dev.name} ${portDisplayName(e.dev,e.port,'cli')}`;
/** `interface breakout` / `speed 100g-4` / `channel-speed` per platform, as the reason text shows it */
export function breakoutCommand(d:Device,port:string,legs:number,legGbps:number):string{const f=String(flavorOf(d)),n=portDisplayName(d,port,'cli');
 const mod=/(\d+)\/(\d+)/.exec(n);return f==='ios'?`hw-module breakout ${mod?.[2]??1}`:f==='nxos'?`interface breakout module ${mod?.[1]??1} port ${mod?.[2]??1} map ${legGbps}g-${legs}x`:f==='eos'?`interface ${n} / speed ${legGbps}g-${legs}`:f==='junos'?`set chassis fpc 0 pic 0 port ${mod?.[2]??0} channel-speed ${legGbps}g`:f==='nvue'||f==='cumulus'?`nv set interface ${n} link breakout ${legs}x${legGbps}G`:f==='aoscx'?`interface ${n} / split ${legs}x${legGbps}G`:`breakout ${legs}x${legGbps}G on ${n}`;}
/** Platforms that keep a QSFP head as one port until breakout is configured. */
const BREAKOUT_CFG=new Set(['nxos','eos','ios','junos','nvue','cumulus']); /* NX-OS, EOS, Catalyst hw-module breakout, Junos channel-speed, NVUE link breakout: all store net.breakout[head] */
const BREAKOUT_OPTIC:Record<string,{legs:number;legGbps:number}>={'SR4-BO':{legs:4,legGbps:25},'DR4-BO':{legs:4,legGbps:100}};

/** Power class a cage supplies by default (W); datasheets with high-power ports override via spec.optics.maxPortPowerW. */
const CAGE_W:Record<string,number>={SFP:1.5,'SFP+':2.5,SFP28:2.5,SFP56:3.5,'QSFP+':3.5,QSFP28:5.5,QSFP56:10,'QSFP-DD':20,OSFP:30,OSFP1600:40};
function opticPowerW(o:string):number|undefined{const q=isQsfpOptic(o)?(QSFP_OPTICS[o] as {powerW?:number}).powerW:isSfpOptic(o)?(SFP_OPTICS[o] as {powerW?:number}).powerW:undefined;return q;}

/** Vendor-coded optics (hardware catalogue: the module seated = Device.opticPn[slot], else the host's own coded part).
    Overrides: Cisco/Arista `service unsupported-transceiver` (net.serviceUnsupportedTransceiver; Cisco also honours
    `no errdisable detect cause gbic-invalid` = net.errdisableDetect.gbicInvalid false), Aruba CX `allow-unsupported-transceiver`
    (net.allowUnsupportedTransceiver). */
export function unsupportedOptic(d:Device,port:string):{policy:'err-disable'|'warn';cause:string;log:string;fix:string;override?:string;module?:string}|undefined{const o=portOptic(d,port);if(!o||o==='empty')return;
 let brand='';try{brand=panelSpec(d).brand;}catch{brand='';}/* only a module the user picked (Device.opticPn) can be third-party: an unspecified module is the host's own coded part */
 const pn=(d as Device&{opticPn?:Record<string,string>}).opticPn?.[port];if(!pn)return;const mod=slotModule(d as never,port,String(o),brand);if(!mod)return;
 const n=(d.net??{}) as {serviceUnsupportedTransceiver?:boolean;allowUnsupportedTransceiver?:boolean;errdisableDetect?:{gbicInvalid?:boolean;xcvrUnsupported?:boolean}};
 const over=!!n.serviceUnsupportedTransceiver||!!n.allowUnsupportedTransceiver||n.errdisableDetect?.gbicInvalid===false||n.errdisableDetect?.xcvrUnsupported===false;const v=vendorCheck(brand,mod,over);if(v.level==='ok')return;
 const nm2=portDisplayName(d,port,'cli');const b=brand.toLowerCase();const cause=/arista/.test(b)?'xcvr-unsupported':/aruba|hpe/.test(b)?'unsupported-transceiver':'gbic-invalid';
 return {policy:v.level==='errdisable'?'err-disable':'warn',cause,module:`${mod.brand} ${mod.pn}`,...(v.override?{override:v.override}:{}),
  log:v.level==='errdisable'?(cause==='gbic-invalid'?`%PHY-4-UNSUPPORTED_TRANSCEIVER: Unsupported transceiver found in ${nm2}\n%PM-4-ERR_DISABLE: gbic-invalid error detected on ${nm2}, putting ${nm2} in err-disable state`:cause==='xcvr-unsupported'?`%XCVR-4-UNSUPPORTED: Interface ${nm2} transceiver ${mod.pn} is not supported; errdisabled (xcvr-unsupported)`:`Port ${nm2} disabled: unsupported transceiver ${mod.pn}`):`${nm2}: ${v.reason}`,
  fix:v.level==='errdisable'?`fit a ${brand.split(/\s/)[0]}-coded module, or ${v.override?.replace(/\n/g,' + ')??'the platform override'}`:'none needed (the link comes up; vendor support may be declined)'};}

export function opticLinkIssues(b:Board,a:End,z:End,c:Cable,speedMbps:number,lengthM?:number):PhysIssue[]{const out:PhysIssue[]=[];
 const optical=c.media==='fiber'||/dac|aoc|aec|sfp|qsfp|osfp/i.test(String(c.type??''));if(!optical)return out;
 // ---- vendor-coded optics
 for(const e of [a,z]){if(e.dev.kind==='patch')continue;const u=unsupportedOptic(e.dev,e.port);if(!u)continue;
  out.push({kind:'optic',severity:u.policy==='err-disable'?'error':'warning',device:e.dev.id,port:e.port,peer:(e===a?z:a).dev.id,cable:c.id,...(u.policy==='err-disable'?{down:true,errDisabled:true}:{}),
   title:u.policy==='err-disable'?`Unsupported transceiver in ${nm(e)} (${u.cause})`:`Third-party optic warning on ${nm(e)}`,
   detail:`${e.dev.name} does not accept ${u.module}: ${u.policy==='err-disable'?'the port is err-disabled':'the link comes up, but the platform flags it'}. Fix: ${u.fix}.`,log:u.log});}
 // ---- module power class vs cage
 for(const e of [a,z]){if(e.dev.kind==='patch')continue;const o=portOptic(e.dev,e.port);const w=o?opticPowerW(String(o)):undefined;const cls=cageClass(e.dev,e.port)??undefined;const cap=(e.dev as Device&{optics?:unknown}).modelKey?CAGE_W[String(cls)]:undefined;
  if(w&&cap&&w>cap)out.push({kind:'optic',severity:'error',device:e.dev.id,port:e.port,peer:(e===a?z:a).dev.id,cable:c.id,down:true,title:`${o} draws ${w} W, above the ${cap} W power class of ${nm(e)}`,detail:`The ${cls} cage on ${e.dev.name} supplies up to ${cap} W; the module stays in low-power mode and the laser never turns on. Use a high-power port or a lower-power module.`,log:`%PHY-3-TRANSCEIVER_POWER: ${e.port}: module power class exceeds port capability, held in low-power mode`});}
 // ---- breakout mode on the head port
 const req=breakoutRequirement(b,c,a,z);
 if(req&&BREAKOUT_CFG.has(String(flavorOf(req.e.dev)))){const headPort=req.e.port.split('/')[0];const H:End={dev:req.e.dev,port:headPort};const conf=((req.e.dev.net as {breakout?:Record<string,{legs:number;speed:string}>}|undefined)?.breakout)?.[headPort];const want=`${req.leg}g`;
  if(!conf)out.push({kind:'breakout',severity:'error',device:req.e.dev.id,port:headPort,peer:(req.e===a?z:a).dev.id,cable:c.id,down:true,title:`${nm(H)} is not configured for breakout (${req.legs} × ${req.leg}G)`,detail:`A ${req.legs}-way breakout is fitted, but the port still runs as one ${req.legs*req.leg}G interface, so the legs never come up. Configure: ${breakoutCommand(req.e.dev,headPort,req.legs,req.leg)}.`,log:`%ETHPORT-5-IF_DOWN_LINK_FAILURE: Interface ${portDisplayName(req.e.dev,headPort,'cli')} is down (Link not connected: breakout cable on a non-breakout port)`});
  else if(conf.legs!==req.legs||String(conf.speed).toLowerCase()!==want)out.push({kind:'breakout',severity:'error',device:req.e.dev.id,port:headPort,peer:(req.e===a?z:a).dev.id,cable:c.id,down:true,title:`Breakout mode on ${nm(H)} is ${conf.legs} × ${conf.speed}, the cable is ${req.legs} × ${req.leg}G`,detail:`The configured lanes do not match the fitted breakout. Configure: ${breakoutCommand(req.e.dev,headPort,req.legs,req.leg)}.`,log:`%ETHPORT-5-IF_DOWN_LINK_FAILURE: Interface ${portDisplayName(req.e.dev,headPort,'cli')} is down (breakout mode mismatch)`});}
 // ---- FEC (25G and faster), per PMD
 if(speedMbps>=25000){const fa=fecEffective(a.dev,a.port,speedMbps,c,lengthM),fz=fecEffective(z.dev,z.port,speedMbps,c,lengthM);
  if(fa.mode!==fz.mode)out.push({kind:'fec',severity:'error',device:a.dev.id,port:a.port,peer:z.dev.id,cable:c.id,down:true,title:`FEC mismatch on ${nm(a)} ↔ ${nm(z)}`,detail:`${a.dev.name} runs ${FEC_LABEL[fa.mode]}${fa.configured==='auto'?' (auto)':''}, ${z.dev.name} runs ${FEC_LABEL[fz.mode]}${fz.configured==='auto'?' (auto)':''}: the receivers cannot find alignment markers, so the PCS never locks and the link stays down. ${fa.why}.`,log:`%ETHPORT-5-IF_DOWN_LINK_FAILURE: Interface ${a.port} is down (Link failure: FEC mismatch)`});
  else if(fa.required&&fa.mode==='none'){const pam4=fecDefault(portOptic(a.dev,a.port),speedMbps,c,lengthM).mode==='rs544';
   out.push({kind:'fec',severity:'error',device:a.dev.id,port:a.port,peer:z.dev.id,cable:c.id,...(pam4?{down:true}:{eff:0.85,crcPerMin:3000}),title:`FEC turned off on a link that needs it (${nm(a)} ↔ ${nm(z)})`,detail:`${fa.why}. With FEC off on both ends ${pam4?'the PAM4 pre-FEC error rate makes the link unusable (down)':'the link comes up but uncorrected bit errors show as input CRC errors'}.`,log:pam4?`%ETHPORT-5-IF_DOWN_LINK_FAILURE: Interface ${a.port} is down (PAM4 requires RS-FEC)`:`%ETH_PORT-4-CRC: ${a.port}: input CRC errors rising (FEC disabled)`});}}
 return out;}

/** The breakout a cable/optic needs on its head port (legs × leg rate), if any. */
export function breakoutRequirement(b:Board,c:Cable,a?:End,z?:End):{e:End;legs:number;leg:number}|undefined{
 const A=a??{dev:b.devices.find(d=>d.id===c.a.device)!,port:c.a.port},Z=z??{dev:b.devices.find(d=>d.id===c.b.device)!,port:c.b.port};if(!A.dev||!Z.dev)return;
 const bo=c.type?BREAKOUT[c.type]:undefined;const head=bo?breakoutHead(b,c):undefined;
 const optBo=[A,Z].map(e=>({e,spec:BREAKOUT_OPTIC[String(portOptic(e.dev,e.port))]})).find(x=>x.spec);
 return bo&&head?{e:head.device===A.dev.id&&head.port===A.port?A:Z,legs:bo.legs,leg:bo.legRate}:optBo?{e:optBo.e,legs:optBo.spec.legs,leg:optBo.spec.legGbps}:undefined;}
