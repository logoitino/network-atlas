/* Module first, then cable. Pure rules behind the manual fitting mode, the module picker and the guide's fitting list:
   what a cage holds, what a cable needs in it, which modules fit and why one is suggested over another.
   Compatibility itself is not decided here: acceptsCable / plugCable (liveGuide.ts) and opticsForPort (hardware.ts) stay the
   single source, so the picker can never offer something the link engine refuses. */
import {at,ports,CABLE_TYPES,type Board,type Cable,type CableType,type Device,type Endpoint} from './board.ts';
import {BO_LEG,BREAKOUT,breakoutLegRate,cageClass,modulesPair,nextBreakoutLane,portOptic} from './cabling.ts';
import {opticsForPort,type OpticKind} from './hardware.ts';
import {acceptsCable,plugCable} from './liveGuide.ts';
import {META_SLOTS,panelSpec} from './panels.ts';
import {physicalPortForSlot} from './physicalPorts.ts';
import {portTitle} from './portNames.ts';
import {overPower} from './net/optlink.ts';
import {CAGE_RATE,QSFP_OPTICS,SFP_OPTICS,isQsfpOptic,isSfpOptic,opticReachOn,qsaInner,type FibreKind,type SfpOptic,spanAmplified} from './optics.ts';
import {defaultModule,opticType,typesForKind,type OpticType} from './opticsCatalog.ts';
import {cableLength} from './path/lengths.ts';

const SFP=new Set(['SFP','SFP+','SFP28','SFP56']);
/** Passes light from port to port with no electronics (patch panel, optical circuit switch): fiber goes straight in, never a module. */
const passesLight=(d:Device)=>d.kind==='patch'||d.modelKey==='polatis-7000n';
/** The cage's name when this port takes a pluggable module ("SFP+", "QSFP28"), else undefined. */
export function cageOf(d:Device,port:string):string|undefined{if(passesLight(d))return;const c=physicalPortForSlot(d,port)?.connector;return cageClass(d,port)??(c&&SFP.has(c)?c:undefined);}
/** What is really in the cage. An older model's untouched QSFP cage reports the historical 'SR' lane in portOptic; no module is in it. */
export function seatedModule(d:Device,port:string):OpticKind{
 if(d.optics?.[port])return d.optics[port];
 if(cageClass(d,port)&&!(d.modelKey&&Object.hasOwn(META_SLOTS,d.modelKey)))return 'empty';
 return portOptic(d,port);
}
/** DAC, AEC and AOC ends: the plug is part of the cable, so there is no separate module to fit. */
export const isCableEnd=(o:string|undefined):boolean=>/^(DAC|AEC|AOC|ACC)/.test(o??'');
/** Catalogue entry for an optic kind at the speed it runs here. */
export function typeOf(kind:string,speedG?:number):OpticType|undefined{return typesForKind(kind).sort((a,b)=>Math.abs(a.speedG-(speedG??a.speedG))-Math.abs(b.speedG-(speedG??b.speedG)))[0];}
export const moduleName=(kind:string,speedG?:number):string=>typeOf(kind,speedG)?.printed??(QSFP_OPTICS as Record<string,{short:string}>)[kind]?.short??(SFP_OPTICS as Record<string,{short:string}>)[kind]?.short??kind;

// ------------------------------------------------------------------------------------------------ manual plug
export type FitNeed={end:Endpoint;cage:string;/** module in the cage now */current:OpticKind;/** the cage must be emptied first */remove:boolean;/** module this cable needs ('empty' = none, the cable has its own plug) */want:OpticKind;/** speed it will run at with this partner */speedG:number};
/** What the learner has to do in this cage before `type` can go in; undefined when the cable can go straight in. */
export function fitNeed(b:Board,e:Endpoint,type:CableType,peer?:Endpoint|null):FitNeed|undefined{
 const d=at(b,e.device),cage=d&&cageOf(d,e.port);if(!d||!cage)return;
 const acc=acceptsCable(b,e,type);if(!acc.ok||!acc.optic)return;
 /* Cat5e is not specified for 10GBASE-T: the module that goes with it is the 1G one */
 return needOf(b,e,cage,type==='cat5e-ethernet'&&acc.optic==='T10G'&&acc.choices?.includes('T1G')?'T1G':partnerOf(b,e,acc.optic,type,peer),peer);
}
/** The module in a cage, set on a copy of the board: every suggestion is tried on the real link rules before it is offered. */
const seatOn=(b:Board,e:Endpoint,kind:OpticKind):Board=>({...b,devices:b.devices.map(d=>d.id===e.device?{...d,optics:{...d.optics,[e.port]:kind}}:d)});
const clear=(b:Board,...es:(Endpoint|null|undefined)[]):Board=>({...b,cables:b.cables.filter(c=>!es.some(e=>e&&on(c,e)))});
/** The usual module for this cable, unless the far end already holds something it does not talk to (a GPON OLT needs an ONT). */
function partnerOf(b:Board,e:Endpoint,want:OpticKind,type:CableType,peer?:Endpoint|null):OpticKind{
 const far=peer&&at(b,peer.device),d=at(b,e.device);if(!far||!d||!cageOf(far,peer.port)||isCableEnd(want))return want;
 if(want==='SR4-BO'&&!cageClass(far,peer.port)&&!ratesOf(far,peer.port).includes(25))return 'SR4-40'; /* the lanes must run at the far port's speed */
 const m=seatedModule(far,peer.port);if(m==='empty'||modulesPair(want,m))return want;
 return opticsForPort(d,e.port).find(o=>o!=='empty'&&!isCableEnd(o)&&modulesPair(o,m)&&(a=>a.ok&&(!a.optic||a.optic===o))(acceptsCable(seatOn(clear(b,e),e,o),e,type)))??want;
}
/** '' when the link engine takes this module with this cable here (and links it to the far end, when known), else its reason. */
function engineProblem(b:Board,e:Endpoint,kind:OpticKind,cable:CableType,peer?:Endpoint|null,distM?:number):string{
 const own=isCableEnd(kind),b0=clear(b,e,peer),s=own?b0:seatOn(b0,e,kind),acc=acceptsCable(s,e,cable);
 if(!acc.ok)return acc.reason;if(!own&&acc.optic&&acc.optic!==kind)return `Does not take the ${CABLE_TYPES[cable].label}.`;
 const far=peer&&at(b,peer.device);if(!far)return '';
 if(own||!cageOf(far,peer.port)||seatedModule(far,peer.port)!=='empty'){const r=manualPlug(s,e,peer,cable);return r.board?'':r.reason;}
 let last=`Nothing that fits ${portTitle(far,peer.port)} (${cageOf(far,peer.port)}) links with this module.`;
 for(const o of opticsForPort(far,peer.port)){if(o==='empty'||isCableEnd(o)||!modulesPair(kind,o))continue;
  const reach=distM===undefined?undefined:moduleReach(o,portSpeed(far,peer.port));if(reach!==undefined&&distM!>reach){last=`The best match that fits ${portTitle(far,peer.port)} reaches ${metres(reach)}; this run is ${metres(distM!)}.`;continue;}
  const r=manualPlug(seatOn(s,peer,o),e,peer,cable);if(r.board)return '';last=r.reason;}
 return last;
}
/** Both ends are seated: does the cable link them? '' or the engine's reason. Used before the picker says "plug the cable". */
export function pairProblem(b:Board,e:Endpoint,peer:Endpoint,type:CableType):string{
 const far=at(b,peer.device);if(!far||cageOf(far,peer.port)&&seatedModule(far,peer.port)==='empty')return '';
 const r=manualPlug(clear(b,e,peer),e,peer,type);return r.board||r.need?'':r.reason;
}
function needOf(b:Board,e:Endpoint,cage:string,want:OpticKind,peer?:Endpoint|null):FitNeed|undefined{
 const d=at(b,e.device)!,far=peer?at(b,peer.device):undefined,speedG=speedHere(want==='empty'?'SR':want,d,e.port,far&&peer?{d:far,p:peer.port}:undefined);
 const current=seatedModule(d,e.port);if(current===want)return;
 if(isCableEnd(want))return current==='empty'?undefined:{end:e,cage,current,remove:true,want:'empty',speedG};
 return {end:e,cage,current,remove:current!=='empty',want,speedG};
}
/** plugCable without the helping hand: the cable goes in only when both cages already hold what it needs. */
export function manualPlug(b:Board,a:Endpoint,z:Endpoint,type:CableType):ReturnType<typeof plugCable>&{need?:FitNeed}{
 const r=plugOnce(b,a,z,type);if(r.board)return r;
 const back=plugOnce(b,z,a,type);return back.board?back:r; /* the engine gives PON and breakout links a direction; which end was plugged first is not the learner's mistake */
}
function plugOnce(b:Board,a:Endpoint,z:Endpoint,type:CableType):ReturnType<typeof plugCable>&{need?:FitNeed}{
 const r=plugCable(b,a,z,type,true);if(!r.board)return r;
 for(const [e,peer] of [[a,z],[z,a]] as const){const d=at(b,e.device),after=at(r.board,e.device),cage=d&&cageOf(d,e.port);if(!d||!after||!cage)continue;
  const want=after.optics?.[e.port];if(!want||want===d.optics?.[e.port])continue;
  const need=needOf(b,e,cage,want,peer);if(need)return {reason:needText(b,need,type),seated:[],need};}
 return r;
}
export function needText(b:Board,n:FitNeed,type:CableType):string{
 const d=at(b,n.end.device)!,where=portTitle(d,n.end.port),cable=CABLE_TYPES[type].label,sp=n.speedG;
 if(n.want==='empty')return `${where} still holds a ${moduleName(n.current,sp)} module. ${cable} has its own plug, so take the module out first.`;
 if(type==='cat5e-ethernet'&&n.want==='T10G')return `${where} runs 10G or faster over copper, and Cat5e only carries 1G. Use a Cat6A cable with a 10GBASE-T module.`;
 if(n.remove)return `${where} holds a ${moduleName(n.current,sp)} module, which does not work with ${cable}. Take it out and fit a ${moduleName(n.want,sp)}, or use the cable that module needs.`;
 return `${where} is an empty ${n.cage} cage. Fit the module first: ${moduleName(n.want,sp)} works with ${cable}.`;
}

// ------------------------------------------------------------------------------------------------ choosing a module
/** Fastest rate the cage runs, in Gb/s. */
export function portSpeed(d:Device,port:string):number{const cls=cageClass(d,port);if(cls)return CAGE_RATE[cls];const p=physicalPortForSlot(d,port);return Math.max(...(p?.opticalRates?.length?p.opticalRates:[p?.rate??1]));}
const FIBRE_OF=(t:OpticType|undefined,kind:string):FibreKind|undefined=>t?(t.reach.OS2?'OS2':t.reach.OM4?'OM4':t.reach.OM3?'OM3':undefined):kind==='SR'?'OM4':undefined;
/** The cable a module takes. */
export function cableForModule(kind:string):CableType|undefined{
 if(isQsfpOptic(kind))return QSFP_OPTICS[kind].cable;
 if(kind==='DAC')return 'sfp28-dac';
 const s=(SFP_OPTICS as Record<string,{mode:string}>)[kind];
 return s?.mode==='mmf'?'om4-lc-lc':s?.mode==='smf'?'os2-lc-lc':s?.mode==='gpon'?'os2-sc-apc':s?.mode==='copper'?'cat6a-ethernet':undefined;
}
/** The cable to plug, in words. The MPO-16 single-mode trunk of a DR8 is drawn with the lab's MPO-12 trunk, so say both. */
export function cableWords(kind:string,connector=''):string{const c=cableForModule(kind);return !c?connector:/^MPO-16/.test(connector)&&/^mpo12-os2/.test(c)?`Single-mode MPO-16 trunk (the lab uses its ${CABLE_TYPES[c].label})`:CABLE_TYPES[c].label;}
/** Reach in metres of a module on the fibre it is made for, at the speed it runs. */
export const moduleReach=(kind:string,speedG:number):number|undefined=>kind==='empty'?undefined:opticReachOn(kind,FIBRE_OF(typeOf(kind,speedG),kind),speedG);
export const metres=(m:number)=>m>=1000?`${+(m/1000).toFixed(1)} km`:`${+m.toFixed(1)} m`;

/** Order of preference when several modules would work: the simplest, cheapest thing that covers the distance comes first. */
export type Family='dac'|'copper'|'multimode'|'aec'|'aoc'|'bidi'|'dr'|'fr'|'lr'|'bx'|'er'|'zr'|'coherent'|'wdm'|'breakout'|'adapter'|'pon';
const TIER:Record<Family,number>={dac:0,multimode:2,aec:3,aoc:4,bidi:5,dr:6,fr:7,lr:8,bx:8.2,copper:8.5,er:9,zr:10,coherent:11,wdm:12,adapter:13,breakout:14,pon:15};
export function familyOf(kind:string):Family{
 if(/PON/.test(kind))return 'pon';if(/^QSA/.test(kind))return 'adapter';if(/-BO$/.test(kind))return 'breakout';
 if(/^(DAC|ACC)/.test(kind))return 'dac';if(/^AEC/.test(kind))return 'aec';if(/^AOC/.test(kind))return 'aoc';if(/^T\d+G$/.test(kind))return 'copper';
 if(/^(CWDM10|CWDM25|DWDM)/.test(kind))return 'wdm';if(/^ZRP?-\d/.test(kind))return 'coherent';if(/^BIDI|^SR42/.test(kind))return 'bidi';if(/^BX/.test(kind))return 'bx';
 if(/^Z[RX]/.test(kind))return 'zr';if(/^ER|^4WDM40/.test(kind))return 'er';if(/LR|^LX/.test(kind))return 'lr';if(kind==='CWDM4')return 'dr'/* the OCP version: 500 m; CWDM4-2K is the 2 km one */;if(/FR|CWDM4|DR4P|XDR4/.test(kind))return 'fr';if(/DR|PSM4/.test(kind))return 'dr';
 return 'multimode';
}
/** Why a technician picks this family, and what it costs them. One line each, used by the picker, the guide and the lessons. */
export const FAMILY_WHY:Record<Family,{pick:string;cost:string}>={
 dac:{pick:'A copper cable with the plugs built in: nothing to clean, the least power and usually the lowest price.',cost:'Only a few meters, so the same rack or the next one.'},
 aec:{pick:'Copper with a small chip in each plug, so it stays thin and reaches further than a plain DAC.',cost:'Uses more power than a DAC and still stops at a few meters.'},
 aoc:{pick:'Fiber with the modules bonded on: light, thin and no connector to clean.',cost:'Fixed length, and one fault means replacing the whole cable.'},
 copper:{pick:'Puts an RJ-45 jack into a module cage, so it can meet ordinary copper Ethernet.',cost:'Runs warmer than an optical module, and 10G copper modules stop at about 30 m.'},
 multimode:{pick:'The usual choice inside a building: low-cost 850 nm light on multimode fiber.',cost:'Reach drops as speed rises, and it needs multimode fiber.'},
 bidi:{pick:'Uses two colors of light on multimode fiber, so each fiber carries twice as much.',cost:'Only links with the same BiDi type at the other end.'},
 dr:{pick:'Up to 500 m of single-mode fiber, the usual next step when multimode runs out.',cost:'The versions with several lanes (PSM4, DR4, DR8) need an MPO connector instead of LC.'},
 fr:{pick:'Up to 2 km of single-mode, enough for a campus or a large data center.',cost:'More than you need inside one room.'},
 lr:{pick:'The standard step for 10 km of single-mode fiber.',cost:'Costs more than a short-reach module on a run that both can cover.'},
 bx:{pick:'Uses one strand of single-mode fiber instead of two, for up to 10 km.',cost:'The two ends are different parts (U and D) and must be used as a pair. The lab draws it with a normal duplex cord.'},
 er:{pick:'About 40 km of single-mode fiber.',cost:'The light can be too strong for a short run: check receive power and add an attenuator if needed.'},
 zr:{pick:'70 to 80 km of single-mode fiber.',cost:'Too much light for a short run without an attenuator.'},
 coherent:{pick:'Carries 400G or 800G between cities on one wavelength of a DWDM system.',cost:'The most power and the highest price, and a long span also needs optical amplifiers.'},
 wdm:{pick:'Each module uses its own color of light, so many links share one fiber pair through a filter.',cost:'Needs WDM filters and careful wavelength planning.'},
 breakout:{pick:'Splits one fast port into several slower ones.',cost:'Needs a breakout harness, and the port must be set to breakout mode.'},
 adapter:{pick:'Holds an SFP module inside a QSFP cage, to meet a slower device.',cost:'The large port then runs at the small module’s speed.'},
 pon:{pick:'Fiber-to-the-home: one provider port shares a fiber with many homes through a passive splitter.',cost:'Only talks to its PON partner, never to an ordinary Ethernet module.'},
};
/** A part number worth ordering: catalogue placeholders (GEN-…) are not one. */
const ownPart=(m:{brand:string;pn:string}|undefined):string=>m&&m.brand!=='Generic MSA'?m.pn:'';
export type ModuleOption={kind:OpticKind;family:Family;name:string;/** the maker's own part number, '' when the catalogue has none */pn:string;speedG:number;reachM?:number;powerW?:number;connector:string;cable?:CableType;/** why it is offered, or why it is ruled out */why:string;/** what to watch for */note?:string};
export type ModuleChoice={/** best first */fits:ModuleOption[];ruledOut:ModuleOption[];/** run length used, when known */lengthM?:number;/** the length was measured or set, not guessed from the drawing */lengthKnown?:boolean};

const ratesOf=(d:Device,p:string):readonly number[]=>{const cls=cageClass(d,p);if(cls)return [CAGE_RATE[cls]];const q=physicalPortForSlot(d,p);return q?.opticalRates?.length?q.opticalRates:[q?.rate??1];};
/** Speed this module runs at here: fixed for most, the best shared rate for the lab's rate-agnostic SR / LR / DAC. */
function speedHere(kind:string,d:Device,p:string,peer?:{d:Device;p:string}):number{
 if(isQsfpOptic(kind))return QSFP_OPTICS[kind].rate;
 const own=ratesOf(d,p),mine=isSfpOptic(kind)?own.filter(r=>(SFP_OPTICS[kind].rates as readonly number[]).includes(r)):own;
 const far=peer&&!cageClass(peer.d,peer.p)&&peer.d.kind!=='patch'?ratesOf(peer.d,peer.p):undefined,both=far?mine.filter(r=>far.includes(r)):mine;
 return Math.max(...(both.length?both:mine.length?mine:[1]));
}
export {modulesPair} from './cabling.ts';
/** Can the far port hold something that links with `kind`? '' when it can, else the reason. */
function peerProblem(kind:string,d:Device,p:string,far:Device,fp:string):string{
 const name=portTitle(far,fp),c=physicalPortForSlot(far,fp)?.connector;
 if(far.modelKey==='polatis-7000n')return cableForModule(kind)==='os2-lc-lc'?'':`${name} is an optical switch: it passes light straight through and takes single-mode LC fiber.`;
 if(far.kind==='patch'){if(isCableEnd(kind)||familyOf(kind)==='copper')return `${name} is a fiber patch panel: it passes light, not a cable with fixed plugs.`;
  const mpo=(cableForModule(kind)??'').startsWith('mpo');return mpo===(c==='MPO')?'':`${name} takes ${c==='MPO'?'MPO':'duplex LC'} fiber.`;}
 if(!cageOf(far,fp)){return c==='RJ45'||c==='management'?familyOf(kind)==='copper'?'':`${name} is a copper RJ-45 jack.`:c==='PON'?familyOf(kind)==='pon'?'':`${name} is a PON port.`:`${name} does not take a module.`;}
 const seated=seatedModule(far,fp);
 if(seated!=='empty')return modulesPair(kind,seated)?'':`${name} already holds ${moduleName(seated,portSpeed(far,fp))}, which does not link with this one.`;
 if(!(opticsForPort(far,fp) as string[]).some(o=>o!=='empty'&&modulesPair(kind,o)))return `Nothing that fits ${name} (${cageOf(far,fp)}) links with this module.`;
 if(!isQsfpOptic(kind)&&!cageClass(far,fp)&&!ratesOf(d,p).some(r=>ratesOf(far,fp).includes(r)))return `${portTitle(d,p)} and ${name} share no speed.`;
 return '';
}
/** The cable between this module and what the far end holds: its own cable, or the harness when one end is a breakout module.
    `own`: the port the module is in. An SR in a 10G port meets an empty QSFP cage only as one leg of a 40G SR4 split. */
export function linkCable(b:Board,kind:string,peer?:Endpoint|null,own?:Endpoint):CableType|undefined{
 const far=peer&&at(b,peer.device),cage=far&&cageOf(far,peer.port),m=cage?seatedModule(far,peer.port):'',od=own&&at(b,own.device);
 const h=(o:string,leg:string)=>BO_LEG[o]===leg?(o==='SR4-40'?'mpo12-lc-harness-om4' as const:cableForModule(o)):undefined;
 if(kind==='SR'&&cage&&m==='empty'&&cageClass(far,peer.port)&&od&&!cageClass(od,own.port)&&cageOf(od,own.port)&&!ratesOf(od,own.port).includes(25))return 'mpo12-lc-harness-om4';
 return h(m,kind)??(cage&&!cageClass(far,peer.port)&&m!==kind?h(kind,BO_LEG[kind]):undefined)??cableForModule(kind);}
/** Every module this cage takes, sorted: what suits this run first, and what is ruled out with the reason. */
export function moduleOptions(b:Board,e:Endpoint,ctx:{peer?:Endpoint|null;/** cable in hand */type?:CableType;/** the learner's own answer to "how far?" */distanceM?:number}={}):ModuleChoice{
 const d=at(b,e.device);if(!d||!cageOf(d,e.port))return {fits:[],ruledOut:[]};
 const pd=ctx.peer?at(b,ctx.peer.device):undefined,peer=pd&&ctx.peer?{d:pd,p:ctx.peer.port}:undefined;
 let lengthM=ctx.distanceM,known=ctx.distanceM!==undefined;
 if(lengthM===undefined&&ctx.peer&&pd){const L=cableLength(b,{id:'',a:e,b:ctx.peer,media:'fiber',type:ctx.type??'om4-lc-lc'} as Cable);lengthM=L.premisesM;known=L.confidence!=='typical';}
 const fits:ModuleOption[]=[],ruledOut:ModuleOption[]=[],brand=panelSpec(d).brand;
 const inHand=ctx.type?acceptsCable({...b,cables:b.cables.filter(c=>!on(c,e))},e,ctx.type):undefined,takes=inHand?.ok?new Set<string>([...(inHand.choices??[]),...(inHand.optic?[inHand.optic]:[seatedModule(d,e.port)])]):undefined;if(takes?.has('SR4-BO')||ctx.type==='mpo12-lc-harness-om4'&&takes?.has('SR4-40'))for(const o of ['SR4-BO','SR4-40'])takes.add(o); /* the harness takes either; the far port decides */
 for(const kind of opticsForPort(d,e.port)){
  if(kind==='empty'||(kind==='DAC'&&!ports(d).includes(e.port)))continue;
  const speedG=speedHere(kind,d,e.port,peer),t=typeOf(kind,speedG),reachM=moduleReach(kind,speedG),cable=linkCable(b,kind,ctx.peer,e),family=/harness/.test(cable??'')&&isQsfpOptic(kind)?'breakout':familyOf(kind),W=FAMILY_WHY[family];
  const o:ModuleOption={kind,family,name:moduleName(kind,speedG),pn:ownPart(defaultModule(kind,brand,speedG,d.kind==='server'||d.kind==='workstation')),speedG,...(reachM?{reachM}:{}),...(t?{powerW:t.powerW}:{}),connector:t?.connector??'',...(cable?{cable}:{}),...(kind==='SR'&&/harness/.test(cable??'')?{why:'Takes one lane of the fast module at the far end, through a breakout harness.',note:FAMILY_WHY.breakout.cost}:{why:W.pick,note:W.cost})};
  const no=ctx.type&&inHand?.ok&&!takes!.has(kind)?`Does not take the ${CABLE_TYPES[ctx.type].label} in your hand.`
   :ctx.type==='cat5e-ethernet'&&kind==='T10G'?'10G over copper needs Cat6A; Cat5e carries 1G.'
   :peer?peerProblem(kind,d,e.port,peer.d,peer.p):'';
  if(no){ruledOut.push({...o,why:no});continue;}
  const hot=overPower(d,e.port,kind);if(hot){ruledOut.push({...o,why:`Draws ${hot.w} W; this ${hot.cls} cage gives ${hot.cap} W.`});continue;}
  if(lengthM!==undefined&&known&&reachM!==undefined&&lengthM>reachM){ruledOut.push({...o,why:`Reaches ${metres(reachM)}; this run is ${metres(lengthM)}.`});continue;}
  const link=ctx.type??cable,refused=link?engineProblem(b,e,kind,link,ctx.peer,known?lengthM:undefined):'';
  if(refused){ruledOut.push({...o,why:refused});continue;}
  fits.push(o);
 }
 // no far end chosen yet: an RJ-45 module, a PON optic or an adapter is only right for a particular partner, so it never leads
 const odd=(o:ModuleOption)=>!peer&&!ctx.type&&o.family==='copper'?1:0,tight=(o:ModuleOption)=>lengthM!==undefined&&!known&&o.reachM!==undefined&&lengthM>o.reachM?1:0;
 const special=(o:ModuleOption)=>TIER[o.family]>=TIER.wdm?1:0;
 const rate=(o:ModuleOption)=>o.family==='breakout'?o.speedG/4:o.speedG; /* what one far port gets, so an adapter comes before a four-way split */
 const farHas=pd&&ctx.peer&&cageOf(pd,ctx.peer.port)?seatedModule(pd,ctx.peer.port):'',twin=(o:ModuleOption)=>o.kind===farHas?0:1; /* the far end is fitted: the same module here, not a shorter-reach cousin */
 fits.sort((x,y)=>odd(x)-odd(y)||twin(x)-twin(y)||tight(x)-tight(y)||special(x)-special(y)||rate(y)-rate(x)||TIER[x.family]-TIER[y.family]||mpo(x.connector)-mpo(y.connector)||ocp(x.name)-ocp(y.name)||(x.powerW??0)-(y.powerW??0));
 return {fits,ruledOut,...(lengthM!==undefined?{lengthM,lengthKnown:known}:{})};
}
const on=(c:Cable,e:Endpoint)=>(c.a.device===e.device&&c.a.port===e.port)||(c.b.device===e.device&&c.b.port===e.port);
/** A run near the top of the reach, or one that only an amplified line covers. */
export const atLimit=(m:number,reachM:number,kind=''):string=>spanAmplified(kind,m)?' Over this distance it needs optical amplifiers; the lab assumes they are in the line.':m>=300&&m>=reachM*.9?' That is its limit, so check the light level before you rely on it.':'';
/** Why the first choice leads, in plain words: what it is good at, that it covers the run, and what the runner-up would cost. */
export function whyFirst(c:ModuleChoice):string{
 const [x,y]=c.fits;if(!x)return '';
 const cover=x.reachM===undefined?'':c.lengthM!==undefined?c.lengthM<=x.reachM?`The run is ${c.lengthKnown?'':'about '}${metres(c.lengthM)} and it reaches ${metres(x.reachM)}.${atLimit(c.lengthM,x.reachM,x.kind)}`:`It reaches ${metres(x.reachM)}; check the run, which looks like about ${metres(c.lengthM)}.`:`It reaches ${metres(x.reachM)}.`;
 const next=!y||y.family===x.family?'':x.speedG>y.speedG?`${y.name} also fits, at ${y.speedG}G instead of ${x.speedG}G.`:`${y.name} also works. ${y.note??''}`;
 const split=x.family==='breakout'?'Set the port to breakout mode as well.':'';
 return [x.why,cover,split,next].filter(Boolean).join(' ').trim();
}
/** Give a module's distance in the words a technician uses. */
export const DISTANCES:{id:string;label:string;m:number}[]=[{id:'rack',label:'Same rack (2 m)',m:2},{id:'row',label:'Same row (20 m)',m:20},{id:'room',label:'Same room (80 m)',m:80},{id:'building',label:'Same building (400 m)',m:400},{id:'campus',label:'Campus (2 km)',m:2000},{id:'metro',label:'Across town (10 km)',m:10000},{id:'region',label:'Between towns (40 km)',m:40000},{id:'long',label:'Long haul (80 km)',m:80000}];

/** Catalogue view of the same question, without a board: which module types do this speed over this distance? */
/** Between two modules that both reach, the one on an ordinary LC pair is simpler to cable than a multi-fiber MPO. */
/** An IEEE type before an OCP-only variant that does the same job. */
const ocp=(name:string)=>/OCP/.test(name)?1:0;
const mpo=(connector:string)=>/MPO/.test(connector)?1:0;
export type TypeAdvice={type:OpticType;family:Family;reachM:number;fibre:string;ok:boolean;why:string;note:string};
export function adviseTypes(speedG:number,distanceM:number,types:readonly OpticType[]):TypeAdvice[]{
 const rows=types.filter(t=>t.speedG===speedG&&t.engineKind&&!/PON/.test(t.engineKind)).map((t):TypeAdvice=>{
  const family=familyOf(t.engineKind!),[fibre,reachM]=Object.entries(t.reach).sort((a,b)=>b[1]-a[1])[0]??['',0],ok=distanceM<=reachM,W=FAMILY_WHY[family];
  return {type:t,family,reachM,fibre,ok,why:ok?W.pick:`Reaches ${metres(reachM)}, short of ${metres(distanceM)}.`,note:W.cost};});
 const sp=(r:TypeAdvice)=>TIER[r.family]>=TIER.wdm?1:0;
 return rows.sort((a,b)=>Number(b.ok)-Number(a.ok)||sp(a)-sp(b)||TIER[a.family]-TIER[b.family]||Number(/RHS/.test(a.type.id))-Number(/RHS/.test(b.type.id))||mpo(a.type.connector)-mpo(b.type.connector)||ocp(a.type.printed)-ocp(b.type.printed)||a.type.powerW-b.type.powerW||a.reachM-b.reachM);
}

// ------------------------------------------------------------------------------------------------ guide steps
/** What a guide step asks the learner to fit, in the order it is done by hand: module, module, cable. */
export type FitItem={kind:'module';end:Endpoint;module:OpticKind;name:string;why:string;cable:CableType;peer:Endpoint}|{kind:'cable';a:Endpoint;b:Endpoint;type:CableType};
/** Read the fitting work out of a step's own "Do it for me" result, so the list can never disagree with the guide. */
export function fitPlan(before:Board,after:Board):FitItem[]{
 const had=new Set(before.cables.map(c=>c.id)),same=(c:Cable)=>before.cables.some(x=>x.type===c.type&&((x.a.device===c.a.device&&x.a.port===c.a.port&&x.b.device===c.b.device&&x.b.port===c.b.port)||(x.a.device===c.b.device&&x.a.port===c.b.port&&x.b.device===c.a.device&&x.b.port===c.a.port)));
 const out:FitItem[]=[];
 for(const c of after.cables){if(had.has(c.id)||same(c)||!c.type)continue;const mods:FitItem[]=[];
  for(const [e,peer] of [[c.a,c.b],[c.b,c.a]] as const){const d=at(after,e.device),cage=d&&cageOf(d,e.port);if(!d||!cage)continue;const m=seatedModule(d,e.port);if(m==='empty'||isCableEnd(m))continue;
   mods.push({kind:'module',end:e,module:m,name:moduleName(m,speedHere(m,d,e.port,{d:at(after,peer.device)!,p:peer.port})),why:FAMILY_WHY[familyOf(m)].pick,cable:c.type,peer});}
  out.push(...mods,{kind:'cable',a:c.a,b:c.b,type:c.type});}
 return out;
}
/** Has the learner done this item on the live board? */
export function fitDone(b:Board,i:FitItem):boolean{
 if(i.kind==='module'){const d=at(b,i.end.device);return Boolean(d&&seatedModule(d,i.end.port)===i.module);}
 return b.cables.some(c=>on(c,i.a)&&on(c,i.b));
}
export {opticType};

// ------------------------------------------------------------------------------------------------ connect a guide's links by hand
/** Links a guide built for the learner, taken apart so they can connect them: the cables, and the module each cage held. */
export type TakenApart={cables:Cable[];modules:{end:Endpoint;module:string;pn?:string}[]};
type Checked={check?:(b:Board)=>{ok:boolean}};
/** The cables a cabling step stands for, found by asking the step's own check: without this cable, does it still pass? */
export function stepCables(b:Board,step:Checked):Cable[]{
 const ok=(x:Board)=>{try{return Boolean(step.check?.(x).ok);}catch{return false;}};
 return step.check&&ok(b)?b.cables.filter(c=>!ok({...b,cables:b.cables.filter(x=>x.id!==c.id)})):[];
}
export function takeApart(b:Board,cables:readonly Cable[]):{board:Board;taken:TakenApart}{
 const ids=new Set(cables.map(c=>c.id)),modules:TakenApart['modules']=[],left=b.cables.filter(c=>!ids.has(c.id));
 for(const c of cables)for(const e of [c.a,c.b]){const d=at(b,e.device);if(!d||!cageOf(d,e.port)||left.some(x=>on(x,e))||modules.some(m=>m.end.device===e.device&&m.end.port===e.port))continue;const module=seatedModule(d,e.port);if(module!=='empty')modules.push({end:e,module,...(d.opticPn?.[e.port]?{pn:d.opticPn[e.port]}:{})});}
 return {board:{...b,cables:left,devices:b.devices.map(d=>{const mine=modules.filter(m=>m.end.device===d.id);if(!mine.length)return d;const optics={...d.optics},opticPn={...d.opticPn};for(const m of mine){optics[m.end.port]='empty';delete opticPn[m.end.port];}return {...d,optics,...(d.opticPn?{opticPn}:{})};})},taken:{cables:[...cables],modules}};
}
/** Put back whatever the learner has not connected yet; their own cables and modules stay as they are. */
export function putBack(b:Board,t:TakenApart,keep=false):Board{
 const head=(c:Cable,e:Endpoint)=>{const d=at(b,e.device),k=d&&cageClass(d,e.port),bo=c.type&&BREAKOUT[c.type];return Boolean(k&&bo&&bo.head.includes(k));};
 const clash=(x:Cable,c:Cable)=>[c.a,c.b].some(e=>on(x,e)&&!(x.type===c.type&&head(c,e))); /* legs of one breakout share its fast end */
 const todo=t.cables.filter(c=>at(b,c.a.device)&&at(b,c.b.device)&&!b.cables.some(x=>x.id===c.id||on(x,c.a)&&on(x,c.b))&&!(keep&&b.cables.some(x=>clash(x,c))));if(!todo.length)return b;
 let cables=b.cables.filter(x=>!todo.some(c=>clash(x,c))); /* in the guide, a wrong cable on its port gives way, as with any "Do it for me"; `keep` leaves it */
 for(const c of todo){const h=[c.a,c.b].find(e=>head(c,e)),lane=h&&c.type?nextBreakoutLane({...b,cables},h,c.type):undefined;cables=[...cables,h&&lane&&cables.some(x=>x.type===c.type&&on(x,h)&&(x.lane??1)===(c.lane??1))?{...c,lane}:c];}
 const mods=t.modules.filter(m=>todo.some(c=>on(c,m.end)));
 return {...b,cables,devices:b.devices.map(d=>{const mine=mods.filter(m=>m.end.device===d.id);if(!mine.length)return d;const optics={...d.optics},opticPn={...d.opticPn};for(const m of mine){optics[m.end.port]=m.module as OpticKind;if(m.pn)opticPn[m.end.port]=m.pn;else delete opticPn[m.end.port];}return {...d,optics,...(Object.keys(opticPn).length||d.opticPn?{opticPn}:{})};})};
}
/** Mark the taken-apart steps whose links are all in place again, so nothing offers to restore them later. Run on every board change. */
export function settleHand(b:Board):Board{
 const h=b.handLinks;if(!h?.some(x=>!x.done&&putBack(b,x)===b))return b;
 return {...b,handLinks:h.map(x=>!x.done&&putBack(b,x)===b?{...x,done:true as const}:x)};
}
/** Links still waiting while no guide is open. */
export const handWaiting=(b:Board)=>(b.handLinks??[]).filter(h=>!h.done&&!h.left&&putBack(b,h,true)!==b);
/** Put them back without touching any other cable, and without credit. */
export function restoreHand(b:Board):Board{const w=handWaiting(b);if(!w.length)return b;const nb=w.reduce((x,h)=>putBack(x,h,true),b);return settleHand({...nb,handLinks:(b.handLinks??[]).map(h=>w.includes(h)?{...h,given:true as const}:h)});}
