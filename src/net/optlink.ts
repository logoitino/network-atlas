/* Optical / twinax link realism (v42): what real gear checks once a module is seated and light (or signal) arrives —
   FEC per PMD (IEEE clause defaults; a mismatch keeps the PCS from locking), breakout mode configured on the head port,
   vendor-coded optics (Cisco err-disables uncoded modules, Arista warns, Juniper raises an alarm), and the module's power
   class against the cage. Optic/fibre/reach/polarity/cage mating is checked by the cabling layer (cabling.ts
   inspectCableCompatibility) and the optical budget by path/budget.ts; these issues ride on the engine's physical-layer
   analysis (phys.ts) so the link state, portDetail, the CLI and Check my setup all see the same verdict and reason.
   Teaching-grade defaults modelled on IEEE 802.3 and vendor guides, not a certification reference. */
import type {Board,Cable,Device} from '../board.ts';
import {portDisplayName} from '../portNames.ts';
import {portOptic,cageClass,BREAKOUT,breakoutHead,breakoutWant,cableLegRate} from '../cabling.ts';
import {QSFP_OPTICS,SFP_OPTICS,isQsfpOptic,isSfpOptic} from '../optics.ts';
import {slotModule,vendorCheck,moduleByPn,opticType} from '../opticsCatalog.ts';
import {panelSpec} from '../panels.ts';
import {flavorOf} from '../cli/common.ts';
import {portMaxRate} from '../portTelemetry.ts';
import {setOpticRateHook} from '../hardware.ts';
import {cageLanes,eosBreakoutLines,moveLaneConfig} from '../cageLanes.ts';
import {physicalPortForSlot} from '../physicalPorts.ts';
import type {PhysIssue} from './phys.ts';

type End={dev:Device;port:string};
export type FecMode='none'|'fc'|'rs'|'rs544';
export const FEC_LABEL:Record<FecMode,string>={none:'off',fc:'FC-FEC / BASE-R (CL74)',rs:'RS-FEC RS(528,514) (CL91/CL108)',rs544:'RS-FEC RS(544,514) "KP4" (CL119)'};
const PAM4_100=/^(DR1|FR1|LR1|DR4-BO|X?DR4P?-(400|800)|DR4-400R|DR8-800R?|2xDR4-800R?|SR4-400|VR4-400|2x[SV]R4-800|[SV]R8-800)$/; /* 100G lanes: the single-lambda modules, and one lane of a 400G/800G parallel module */
/** Default FEC of a PMD at a lane rate: what `fec auto` resolves to, and whether the PMD's error budget needs it. */
export function fecDefault(optic:string|undefined,rateMbps:number,cable?:Cable,lengthM=2):{mode:FecMode;required:boolean;why:string}{const o=String(optic??''),g=rateMbps/1000,t=String(cable?.type??'');
 const twinax=/dac|cr|twinax/i.test(t)||/^DAC/.test(o);
 if(g>=200||g===50||PAM4_100.test(o))return {mode:'rs544',required:true,why:`${g}G${PAM4_100.test(o)?` ${o}`:''} uses PAM4 lanes: RS(544,514) "KP4" FEC (IEEE 802.3 cl119/cl91) is mandatory`};
 if(g>=100){if(o==='LR4'||o==='LR4-40')return {mode:'none',required:false,why:'100GBASE-LR4 meets its BER without FEC (off by default; RS-FEC optional)'};
  return {mode:'rs',required:true,why:`100G ${twinax?'CR4 twinax':o||'4-lane NRZ'}: RS(528,514) FEC (cl91) is required by the PMD`};}
 if(g>=40)return {mode:'none',required:false,why:'40G (4 × 10G NRZ) runs without FEC'};
 if(g>=25){if(twinax){if(lengthM<=2)return {mode:'fc',required:false,why:'25GBASE-CR-S (≤ 2–3 m twinax): BASE-R FC-FEC (cl74)'};return {mode:'rs',required:true,why:'25GBASE-CR-L (> 3 m twinax): RS-FEC (cl108) required'};}
  return {mode:'rs',required:true,why:`25G ${o||'optic'}: RS-FEC (cl108) required by 25GBASE-SR/LR/BX/CWDM (Cisco 25G SFP28 data sheet: "requires RS-FEC on the host ports")`};}
 return {mode:'none',required:false,why:'10G and slower: no FEC'};}
/** Effective FEC on a port: explicit config wins (`fec rs|fc|off`; `rs` on a PAM4 port means KP4), else the PMD default. */
export function fecEffective(d:Device,port:string,rateMbps:number,cable?:Cable,lengthM?:number):{mode:FecMode;configured:'auto'|'off'|'rs'|'fc';required:boolean;why:string}{
 const f=String((d.net?.ifaces?.[port] as {fec?:string}|undefined)?.fec??'auto');const def=fecDefault(portOptic(d,port.replace(/\/\d$/,'')),rateMbps,cable,lengthM); /* a lane ('Fo1/2') runs the FEC of the module in its cage */
 const cfg=f==='none'||f==='off'?'off':f==='rs'||f==='rs-fec'||f==='cl91'||f==='cl108'||f==='kp4'?'rs':f==='fc'||f==='fc-fec'||f==='cl74'||f==='base-r'?'fc':'auto';
 const mode:FecMode=cfg==='auto'?def.mode:cfg==='off'?'none':cfg==='fc'?'fc':def.mode==='rs544'?'rs544':'rs';return {mode,configured:cfg,required:def.required,why:def.why};}

const nm=(e:End)=>`${e.dev.name} ${portDisplayName(e.dev,e.port,'cli')}`;
/** `hw-module breakout` / `interface breakout … map` / EOS per-lane speed / `channel-speed` per platform, as the reason text shows it.
    EOS: the same per-leg lines the interface-breakout intent types (cageLanes.ts), joined with " / " (`interface Ethernet1/1 / speed forced 25gfull / …`). */
export function breakoutCommand(d:Device,port:string,legs:number,legGbps:number):string{const f=String(flavorOf(d)),n=portDisplayName(d,port,'cli');
 const mod=/(\d+)\/(\d+)/.exec(n);const cage=f==='eos'?cageLanes(physicalPortForSlot(d,port)?.connector):undefined;
 return f==='ios'?`hw-module breakout ${mod?.[2]??1}`:f==='nxos'?`interface breakout module ${mod?.[1]??1} port ${mod?.[2]??1} map ${legGbps}g-${legs}x`:f==='eos'?((cage&&eosBreakoutLines(n,cage,legs,legGbps))??[`interface ${n}`,`speed forced ${legGbps}gfull`]).join(' / '):f==='junos'?`set chassis fpc 0 pic 0 port ${mod?.[2]??0} channel-speed ${legGbps}g`:f==='nvue'||f==='cumulus'?`nv set interface ${n} link breakout ${legs}x${legGbps}G`:f==='sonic'?`sudo config interface breakout ${n} ${legs}x${legGbps}G -y`:f==='aoscx'?`interface ${n} / split ${legs}x${legGbps}G`:`breakout ${legs}x${legGbps}G on ${n}`;}
/** Platforms that keep a QSFP head as one port until breakout is configured. */
const BREAKOUT_CFG=new Set(['nxos','eos','ios','junos','nvue','cumulus','sonic']); /* NX-OS, EOS, Catalyst hw-module breakout, Junos channel-speed, NVUE/SONiC breakout: all store net.breakout[head] */
const BREAKOUT_OPTIC:Record<string,{legs:number;legGbps:number}>={'SR4-BO':{legs:4,legGbps:25},'DR4-BO':{legs:4,legGbps:100}};

/** Automatic cabling also sets the fast port to breakout mode, as the technician would (Manual leaves that to the learner). */
export function withBreakoutMode(b:Board,c:Cable):{board:Board;what:string}|undefined{
 const w=breakoutWant(b,c),d=w&&b.devices.find(x=>x.id===w.head.device);if(!w||!d||!BREAKOUT_CFG.has(String(flavorOf(d))))return;
 const set=(d.net as {breakout?:Record<string,{legs:number;speed:string}>}|undefined)?.breakout?.[w.head.port],at=(e:{device:string;port:string})=>e.device===w.head.device&&e.port===w.head.port;
 if(set&&(set.legs===w.legs&&(flavorOf(d)==='ios'||String(set.speed).toLowerCase()===`${w.legG}g`)||b.cables.some(x=>x!==c&&(at(x.a)||at(x.b)))))return; /* already right, or other legs are using it */
 const p=w.head.port,net=structuredClone(d.net??{}) as {ifaces?:Record<string,object>;breakout?:Record<string,{legs:number;speed:string}>};net.breakout={...net.breakout,[p]:{legs:w.legs,speed:`${w.legG}g`}};
 const moved=flavorOf(d)==='eos'&&!set?moveLaneConfig(net,d,p,`${p}/1`):{}; /* EOS keeps the port's config on lane 1 */
 return {board:{...b,devices:b.devices.map(x=>x.id===d.id?{...x,...moved,net:net as Device['net']}:x)},what:`${w.legs} × ${w.legG}G breakout mode on ${d.name} ${portDisplayName(d,p)}`};
}

/** The way back: a whole-port cable goes into a port that is still split, so automatic cabling joins its lanes again. A run into a patch
    panel is left alone: a breakout cassette behind it may still need the split. */
export function withWholePort(b:Board,c:Cable):{board:Board;what:string[]}|undefined{
 if(!c.type||BREAKOUT[c.type]||[c.a,c.b].some(e=>b.devices.find(x=>x.id===e.device)?.kind==='patch'))return;
 let next=b;const what:string[]=[];
 for(const e of [c.a,c.b]){const d=next.devices.find(x=>x.id===e.device);if(!d||!(d.net as {breakout?:Record<string,unknown>}|undefined)?.breakout?.[e.port])continue;
  const net=structuredClone(d.net!) as {ifaces?:Record<string,object>;breakout?:Record<string,unknown>};delete net.breakout![e.port];if(!Object.keys(net.breakout!).length)delete net.breakout;
  const moved=flavorOf(d)==='eos'?moveLaneConfig(net,d,`${e.port}/1`,e.port):{};
  next={...next,devices:next.devices.map(x=>x.id===d.id?{...x,...moved,net:net as Device['net']}:x)};what.push(`breakout mode off on ${d.name} ${portDisplayName(next.devices.find(x=>x.id===d.id)!,e.port)}`);}
 return what.length?{board:next,what}:undefined;
}

/** Power class a cage supplies by default (W); datasheets with high-power ports override via spec.optics.maxPortPowerW. */
const CAGE_W:Record<string,number>={SFP:1.5,'SFP+':2.5,SFP28:2.5,SFP56:3.5,'QSFP+':3.5,QSFP28:5.5,QSFP56:10,'QSFP-DD':20,OSFP:30,OSFP1600:40};
function opticPowerW(o:string):number|undefined{const q=isQsfpOptic(o)?(QSFP_OPTICS[o] as {powerW?:number}).powerW:isSfpOptic(o)?(SFP_OPTICS[o] as {powerW?:number}).powerW:undefined;return q;}
/** The module needs more power than this cage gives (it stays in low-power mode, no light). */
export function overPower(d:Device,port:string,optic:string):{w:number;cap:number;cls:string}|undefined{const w=opticPowerW(optic),cls=String(cageClass(d,port)),cap=d.modelKey?CAGE_W[cls]:undefined;return w&&cap&&w>cap?{w,cap,cls}:undefined;}

/** v49 truth (AUDIT A101, A109): the log lines a rejected third-party optic produces, per platform.
    - Catalyst IOS-XE (Cisco doc 200296, https://www.cisco.com/c/en/us/support/docs/interfaces-modules/gbics/200296-Unsupported-GBIC-SFP-in-sub-module-of.html):
      %PLATFORM_PM-6-MODULE_ERRDISABLE: The inserted SFP module with interface name X is not supported / %PM-4-ERR_DISABLE: gbic-invalid error detected on X …
    - classic IOS 15 Catalyst (2960/3560/3750): %PHY-4-UNSUPPORTED_TRANSCEIVER (older IOS, per the same Cisco doc) + %PM-4-ERR_DISABLE gbic-invalid.
    - NX-OS: interface state "Ethernet1/14 is down (SFP vendor not supported)" (https://community.cisco.com/t5/switching/sfp-vendor-not-supported/td-p/2663718); no syslog mnemonic is invented.
    - EOS: no documented syslog text was found (A109) — the previous XCVR-4-UNSUPPORTED line was invented and is removed; a plain status line names the errdisable cause. */
export function unsupportedOpticLog(d:Device,cause:string,nm:string,pn:string):string{const m=String(d.modelKey??'').toLowerCase(),r=String((d as {reference?:unknown}).reference??'').toLowerCase();
 if(cause==='gbic-invalid'){if(/^(n9k|nexus)/.test(m)||r.startsWith('nexus'))return `${nm} is down (SFP vendor not supported)`;
  const ios15=/^(ws-)?c?(2960|3560|3750|3850)|^isr(19|29|39)|^c(19|29|39)\d\d/.test(m);
  return `${ios15?`%PHY-4-UNSUPPORTED_TRANSCEIVER: Unsupported transceiver found in ${nm}`:`%PLATFORM_PM-6-MODULE_ERRDISABLE: The inserted SFP module with interface name ${nm} is not supported`}\n%PM-4-ERR_DISABLE: gbic-invalid error detected on ${nm}, putting ${nm} in err-disable state`;}
 if(cause==='xcvr-unsupported')return `${nm} errdisabled: transceiver ${pn} is not supported on this switch (xcvr-unsupported)`;
 return `Port ${nm} disabled: unsupported transceiver ${pn}`;}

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
  log:v.level==='errdisable'?unsupportedOpticLog(d,cause,nm2,mod.pn):`${nm2}: ${v.reason}`,
  fix:v.level==='errdisable'?`fit a ${brand.split(/\s/)[0]}-coded module, or ${v.override?.replace(/\n/g,' + ')??'the platform override'}`:'none needed (the link comes up; vendor support may be declined)'};}

export function opticLinkIssues(b:Board,a:End,z:End,c:Cable,speedMbps:number,lengthM?:number):PhysIssue[]{const out:PhysIssue[]=[];
 const optical=c.media==='fiber'||/dac|aoc|aec|sfp|qsfp|osfp/i.test(String(c.type??''));if(!optical)return out;
 // ---- vendor-coded optics
 for(const e of [a,z]){if(e.dev.kind==='patch')continue;const u=unsupportedOptic(e.dev,e.port);if(!u)continue;
  out.push({kind:'optic',severity:u.policy==='err-disable'?'error':'warning',device:e.dev.id,port:e.port,peer:(e===a?z:a).dev.id,cable:c.id,...(u.policy==='err-disable'?{down:true,errDisabled:true}:{}),
   title:u.policy==='err-disable'?`Unsupported transceiver in ${nm(e)} (${u.cause})`:`Third-party optic warning on ${nm(e)}`,
   detail:`${e.dev.name} does not accept ${u.module}: ${u.policy==='err-disable'?'the port is err-disabled':'the link comes up, but the platform flags it'}. Fix: ${u.fix}.`,log:u.log});}
 // ---- optic rate vs the link speed (AUDIT A372): an optic runs only at its own rates — a 25GBASE-SR module never links at 1 Gb/s,
 //      so a far end that cannot reach a common rate leaves the link down instead of "a-1G"
 for(const e of [a,z]){if(e.dev.kind==='patch'||/\/\d$/.test(e.port))continue;const o=String(portOptic(e.dev,e.port)??'');const r=opticRates(o,portMaxRate(e.dev,e.port),(e.dev as {opticPn?:Record<string,string>}).opticPn?.[e.port]);if(!r||r.includes(speedMbps))continue;
  const g=(m:number)=>m>=1000?`${m/1000} Gb/s`:`${m} Mb/s`,std=((isSfpOptic(o)?SFP_OPTICS[o as keyof typeof SFP_OPTICS]:isQsfpOptic(o)?QSFP_OPTICS[o as keyof typeof QSFP_OPTICS]:undefined) as {standard?:string}|undefined)?.standard??o;
  out.push({kind:'optic',severity:'error',device:e.dev.id,port:e.port,peer:(e===a?z:a).dev.id,cable:c.id,down:true,title:`${nm(e)}: the ${r.map(g).join(' / ')} optic cannot run at ${g(speedMbps)}`,
   detail:`${e.dev.name} ${nm(e)} holds a ${std} module (runs at ${r.map(g).join(' or ')} only); the far end is limited to ${g(speedMbps)}, so there is no common rate and the link stays down. Fit optics of the same rate on both ends (or a port / optic that supports ${g(speedMbps)}).`,
   log:`%LINK-3-UPDOWN: Interface ${e.port}, changed state to down`});}
 // ---- module power class vs cage
 for(const e of [a,z]){if(e.dev.kind==='patch')continue;const o=portOptic(e.dev,e.port),over=o?overPower(e.dev,e.port,String(o)):undefined;
  if(over){const {w,cap,cls}=over;out.push({kind:'optic',severity:'error',device:e.dev.id,port:e.port,peer:(e===a?z:a).dev.id,cable:c.id,down:true,title:`${o} draws ${w} W, above the ${cap} W power class of ${nm(e)}`,detail:`The ${cls} cage on ${e.dev.name} supplies up to ${cap} W; the module stays in low-power mode and the laser never turns on. Use a high-power port or a lower-power module.`,log:`%PHY-3-TRANSCEIVER_POWER: ${e.port}: module power class exceeds port capability, held in low-power mode`});}}
 // ---- breakout mode on the head port
 const req=breakoutRequirement(b,c,a,z);
 if(req&&BREAKOUT_CFG.has(String(flavorOf(req.e.dev)))){const headPort=req.e.port.split('/')[0];const H:End={dev:req.e.dev,port:headPort};const conf=((req.e.dev.net as {breakout?:Record<string,{legs:number;speed:string}>}|undefined)?.breakout)?.[headPort];const want=`${req.leg}g`;
  if(!conf)out.push({kind:'breakout',severity:'error',device:req.e.dev.id,port:headPort,peer:(req.e===a?z:a).dev.id,cable:c.id,down:true,title:`${nm(H)} is not configured for breakout (${req.legs} × ${req.leg}G)`,detail:`A ${req.legs}-way breakout is fitted, but the port still runs as one ${req.legs*req.leg}G interface, so the legs never come up. Configure: ${breakoutCommand(req.e.dev,headPort,req.legs,req.leg)}.`,log:`%ETHPORT-5-IF_DOWN_LINK_FAILURE: Interface ${portDisplayName(req.e.dev,headPort,'cli')} is down (Link not connected: breakout cable on a non-breakout port)`});
  else if(conf.legs!==req.legs||(flavorOf(req.e.dev)!=='ios'&&String(conf.speed).toLowerCase()!==want)/* Catalyst `hw-module breakout` names no speed: the module sets it */)out.push({kind:'breakout',severity:'error',device:req.e.dev.id,port:headPort,peer:(req.e===a?z:a).dev.id,cable:c.id,down:true,title:`Breakout mode on ${nm(H)} is ${conf.legs} × ${conf.speed}, the cable is ${req.legs} × ${req.leg}G`,detail:`The configured lanes do not match the fitted breakout. Configure: ${breakoutCommand(req.e.dev,headPort,req.legs,req.leg)}.`,log:`%ETHPORT-5-IF_DOWN_LINK_FAILURE: Interface ${portDisplayName(req.e.dev,headPort,'cli')} is down (breakout mode mismatch)`});}
 // ---- FEC (25G and faster), per PMD
 if(speedMbps>=25000){const fa=fecEffective(a.dev,a.port,speedMbps,c,lengthM),fz=fecEffective(z.dev,z.port,speedMbps,c,lengthM);
  if(fa.mode!==fz.mode)out.push({kind:'fec',severity:'error',device:a.dev.id,port:a.port,peer:z.dev.id,cable:c.id,down:true,title:`FEC mismatch on ${nm(a)} ↔ ${nm(z)}`,detail:`${a.dev.name} runs ${FEC_LABEL[fa.mode]}${fa.configured==='auto'?' (auto)':''}, ${z.dev.name} runs ${FEC_LABEL[fz.mode]}${fz.configured==='auto'?' (auto)':''}: the receivers cannot find alignment markers, so the PCS never locks and the link stays down. ${fa.why}.`,log:`%ETHPORT-5-IF_DOWN_LINK_FAILURE: Interface ${a.port} is down (Link failure: FEC mismatch)`});
  else if(fa.required&&fa.mode==='none'){const pam4=fecDefault(portOptic(a.dev,a.port),speedMbps,c,lengthM).mode==='rs544';
   out.push({kind:'fec',severity:'error',device:a.dev.id,port:a.port,peer:z.dev.id,cable:c.id,...(pam4?{down:true}:{eff:0.85,crcPerMin:3000}),title:`FEC turned off on a link that needs it (${nm(a)} ↔ ${nm(z)})`,detail:`${fa.why}. With FEC off on both ends ${pam4?'the PAM4 pre-FEC error rate makes the link unusable (down)':'the link comes up but uncorrected bit errors show as input CRC errors'}.`,log:pam4?`%ETHPORT-5-IF_DOWN_LINK_FAILURE: Interface ${a.port} is down (PAM4 requires RS-FEC)`:`${a.port}: input CRC errors rising (FEC disabled) — see show interfaces counters errors` /* A107: CRC errors are interface counters, not a syslog mnemonic */});}}
 return out;}

/** The line rates (Mb/s) an optic can run, from its kind and the cage it sits in (`cageMbps`); undefined = not an optic, or no rule.
    Dual-standard SFP kinds take the cage's rate: a 25G cage runs 25GBASE-SR/LR (dual-rate 10G modules are common), a 10G cage
    10GBASE-SR/LR, a 1G cage 1000BASE-SX/LX. Fixed-rate kinds run their own rate. */
export function opticRates(o:string,cageMbps:number,pn?:string):number[]|undefined{if(!o||o==='empty'||o==='DAC'||/^T(1|10)G$/.test(o)||/AOC|DAC|AEC|BO$/i.test(o))return;void cageMbps;
 /* a named module (part number fitted in the slot) runs its catalogue rate; a 25G SR/LR SFP28 is commonly dual-rate 10/25G */
 const m=pn?moduleByPn(pn):undefined;const t=m?opticType(m.type):undefined;
 if(t?.speedG&&!t.breakout){const r=t.speedG*1000;return r===25000&&(o==='SR'||o==='LR')?[25000,10000]:[r];}
 /* the generic SR / LR kinds stand for whichever 1G / 10G / 25G module fits the far end (1000BASE-SX … 25GBASE-SR): no rule */
 if(o==='SR'||o==='LR')return;
 if(o==='LX'||o==='ZX')return [1000];if(o==='ER'||o==='ZR')return [10000];
 const q=isQsfpOptic(o)?(QSFP_OPTICS[o as keyof typeof QSFP_OPTICS] as {rate?:number}|undefined)?.rate:undefined;return q?[q*1000]:undefined;}
/** The line rate a direct link negotiates (the slower end's configured or maximum rate) and whether an end's optic cannot run it. */
export function opticRateProblem(b:Board,c:Cable):string|undefined{if(!(c.media==='fiber'||/sfp|qsfp|osfp/i.test(String(c.type??''))))return;
 const A=b.devices.find(d=>d.id===c.a.device),Z=b.devices.find(d=>d.id===c.b.device);if(!A||!Z||A.kind==='patch'||Z.kind==='patch'||cableLegRate(b,c))return; /* a breakout: each lane has its own rate (cabling.ts checks the leg) */
 const sp=(d:Device,p:string)=>{const s=d.net?.ifaces?.[p]?.speed;if(s&&s!=='auto')return Number(s);try{return portMaxRate(d,p)||1000;}catch{return 1000;}};
 const speed=Math.min(sp(A,c.a.port),sp(Z,c.b.port));const g=(m:number)=>m>=1000?`${m/1000} Gb/s`:`${m} Mb/s`;
 for(const [d,p] of [[A,c.a.port],[Z,c.b.port]] as const){if(/\/\d$/.test(p))continue;const r=opticRates(String(portOptic(d,p)??''),portMaxRate(d,p),(d as {opticPn?:Record<string,string>}).opticPn?.[p]);if(r&&!r.includes(speed))return `${d.name} ${portDisplayName(d,p)}: the ${r.map(g).join(' / ')} optic cannot run at ${g(speed)} — no common rate with the far end (link down).`;}
 return;}
/** The breakout a cable/optic needs on its head port (legs × leg rate), if any. */
export function breakoutRequirement(b:Board,c:Cable,a?:End,z?:End):{e:End;legs:number;leg:number}|undefined{
 const A=a??{dev:b.devices.find(d=>d.id===c.a.device)!,port:c.a.port},Z=z??{dev:b.devices.find(d=>d.id===c.b.device)!,port:c.b.port};if(!A.dev||!Z.dev)return;
 const bo=c.type?BREAKOUT[c.type]:undefined;const head=bo?breakoutHead(b,c):undefined;
 const optBo=[A,Z].map(e=>({e,spec:BREAKOUT_OPTIC[String(portOptic(e.dev,e.port))]})).find(x=>x.spec);
 return bo&&head?{e:head.device===A.dev.id&&head.port===A.port.replace(/\/\d$/,'')?A:Z,legs:bo.legs,leg:cableLegRate(b,c)??bo.legRate}:optBo?{e:optBo.e,legs:optBo.spec.legs,leg:optBo.spec.legGbps}:undefined;}
setOpticRateHook(opticRateProblem);
