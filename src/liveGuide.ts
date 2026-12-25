import {showCommandsFor,commandsFor,type Intent,type IntentParams} from './cli/intents.ts';
/** the device's own lines for an intent (+ its verify commands); undefined for GUI-only / unsupported gear */
function intentCommands(d:Device,i:Intent,p:IntentParams):GuideCommands|undefined{const r=commandsFor(d,i,p);return r.kind==='cli'&&r.lines.length?{device:d.id,lines:[...r.lines,...r.verify.slice(0,1)]}:undefined;}
import {hasFacilityPanel} from './dc/devicePower.ts';
import {portDisplayName,portTitle} from './portNames.ts';
import {hasMgmtPort} from './panels.ts';
import {psuFeeds,plugService,servicePort,serviceTypesFor,isServicePort,serviceCables as svcCables,isPdu,pduFeed} from './service.ts';
import {deviceUnits,at,portMedium,cableLabel,cableTypeProblem,cableTypesForPair,carrier,CABLE_TYPES,medium,path,ports,type Board,type Cable,type CableType,type Device,type Endpoint,type PortProfile} from './board.ts';
import {powerProfile} from './power.ts';
import {withBoardCache,deviceOnline,hasDualPsu,linkDetail,portOptic,psuPair,type OpticKind,seatedPhrase} from './hardware.ts';
import {physicalPortForSlot,portSupportsSfp28Dac} from './physicalPorts.ts';
import {withPortModes} from './net/optlink.ts';
import {modulesPair,interoperable,BREAKOUT,breakoutHead,cageClass,isBreakout,nextBreakoutLane,opticChoicesFor,isRj45Cable,breakoutOptic,isServiceCable} from './cabling.ts';
import {QSFP_ONLY_CABLES,QSFP_OPTICS,CAGE_RATE,apcMpoFor,isSfpOptic,sfpChoices,SFP_OPTICS,qsaInner,isQsfpOptic} from './optics.ts';
import {portMaxRate} from './portTelemetry.ts';
import {realPortName} from './references.ts';
import {wifiAssociations} from './net/topology.ts';
import {hasWifiNic,wifiScan} from './net/wifiClient.ts';
import {portProfile} from './switching.ts';
import {jackFor} from './panels.ts';
import {cableAt,opposite,profileMatches,wantedProfile} from './builderGuide.ts';

/* Live guidance: pure functions that look at what the learner is on and suggest the next useful
   step, a one-click fix where safe, and the matching practice CLI commands (IOS-style, as accepted
   by the simulated console). Nothing here mutates the board. */

export type GuideAction=
 |{kind:'profile';device:string;port:string;profile:PortProfile;label:string}
 |{kind:'power';device:string;label:string}
 |{kind:'enable';device:string;port:string;label:string}
 |{kind:'optic';device:string;port:string;optic:OpticKind;label:string}
 |{kind:'psu';device:string;label:string}
 |{kind:'focus';device:string;port?:string;label:string}
 |{kind:'cable';type:CableType;from?:Endpoint;label:string}
 |{kind:'verify';from:string;to:string;label:string}
 |{kind:'tidy';label:string};
export type GuideCommands={device:string;lines:string[]};
export type Suggestion={tone:'info'|'warn'|'ok';title:string;body:string;actions:GuideAction[];commands?:GuideCommands};
export type CheckItem={label:string;done:boolean;detail:string;action?:GuideAction};

const endpointKinds=new Set(['workstation','server','ap','phone']);
/** CLI-safe interface name: the vendor name when it is a single token, else the lab slot. */
const hostIp=(d:Device)=>d.net?.lease?.ip??d.net?.host?.ip;
export const cliPort=(d:Device,p:string)=>portDisplayName(d,p,'cli'); /* src/portNames.ts */
const prompt=(d:Device)=>d.kind==='switch'||d.kind==='router'||d.kind==='firewall';


/* ───────── passive rack hardware (no power, no ports) ───────── */
export type PassiveRole='blanking'|'horizontal-manager'|'vertical-manager'|'shelf';
export function passiveRole(d:Pick<Device,'modelKey'>):PassiveRole|undefined{const m=String(d.modelKey??'');return /^blank-/.test(m)?'blanking':/^hcm-/.test(m)?'horizontal-manager':/^vcm-/.test(m)?'vertical-manager':/^shelf-/.test(m)?'shelf':undefined;}
const sameRack=(b:Board,d:Device)=>d.rack?b.devices.filter(x=>x.id!==d.id&&x.rack===d.rack):[];
/** Placement checklist for passive gear: what it is for, not "power / cable it". */
export function passiveChecklist(b:Board,d:Device):CheckItem[]{
 const role=passiveRole(d);if(!role)return [];const r=b.racks.find(x=>x.id===d.rack),items:CheckItem[]=[];
 items.push({label:'Mounted in a rack',done:Boolean(r),detail:r?`${r.name}${(d as {zeroU?:{side:string}}).zeroU?` (${(d as {zeroU?:{side:string}}).zeroU!.side} 0U channel)`:` U${d.unit}`}`:'Drag it onto a rack'});
 if(!r)return items;
 const near=(x:Device,gap:number)=>Math.abs(x.unit-d.unit)<=gap;
 if(role==='blanking')items.push({label:'Covers empty U for airflow',done:r.blanking!==false,detail:r.blanking===false?`${r.name} still has other open U — fill them too (or turn rack blanking on) so hot exhaust cannot recirculate.`:'Empty U are closed; front-to-back airflow is preserved.'});
 if(role==='horizontal-manager'){const nb=sameRack(b,d).filter(x=>(x.kind==='switch'||(x.kind==='patch'&&!passiveRole(x)))&&near(x,2));
  const cords=nb.flatMap(x=>b.cables.filter(c=>c.a.device===x.id||c.b.device===x.id)).length;
  items.push({label:'Next to a switch or patch panel',done:nb.length>0,detail:nb.length?`Serves ${nb.map(x=>x.name).join(' and ')}`:'Mount it directly above/below a switch or patch panel'});
  items.push({label:'Route cables through it',done:cords>0,detail:cords?`${cords} cord(s) from the adjacent ports run through its fingers to the vertical manager`:'Patch the neighbouring ports, then lay each cord into the nearest finger slot'});}
 if(role==='vertical-manager'){const n=b.cables.filter(c=>{const a=b.devices.find(x=>x.id===c.a.device),z=b.devices.find(x=>x.id===c.b.device);return a?.rack===d.rack||z?.rack===d.rack;}).length;
  items.push({label:'Route cables through it',done:n>0,detail:n?`${n} cord(s) in ${r.name} run up/down the vertical manager`:'Run patch cords from the horizontal managers into it, power on the other side'});}
 if(role==='shelf'){const deskOn=sameRack(b,d).filter(x=>!(x as {zeroU?:unknown}).zeroU&&deviceUnits(x)===0&&!passiveRole(x));
  items.push({label:'Place a desktop unit on it',done:deskOn.length>0,detail:deskOn.length?`${deskOn.map(x=>x.name).join(', ')} on the shelf`:'Put a desktop/wall-mount unit (gateway, modem, small router) on it, strap it and keep its vents clear'});}
 return items;
}

/* ───────── Wi-Fi clients (laptops / phones on an SSID never need a cable) ───────── */
/** Host with a Wi-Fi NIC and a planned / joined SSID. */
/** A wireless client: configured for an SSID, or a host with a Wi-Fi card and no cable on a board that has Wi-Fi. */
export const isWifiClient=(d:Device,b?:Board)=>{if(['ap','switch','router','firewall'].includes(d.kind))return false;if(d.net?.wifi?.ssid)return true;
 if(!b||!hasWifiNic(d)||b.cables.some(c=>c.a.device===d.id||c.b.device===d.id))return false;return b.devices.some(x=>x.kind==='ap'||(x.net?.ssids??[]).length>0);};
/** The Wi-Fi step a client still needs ('' when it is associated to an AP broadcasting its SSID). */
export function wifiStep(b:Board,d:Device):{title:string;body:string;action?:GuideAction}|undefined{
 if(!isWifiClient(d,b))return;
 if(!d.net?.wifi){const nets=wifiScan(b,d);return {title:`Join ${d.name} to Wi-Fi`,body:nets.length?`${d.name} is a wireless client — no cable. Select ${d.name} → Desktop → Wi-Fi, pick ${nets.map(x=>x.ssid).join(' or ')} and enter its passphrase.`:`${d.name} is a wireless client — no cable. No network is on the air yet: create the SSID on the Wi-Fi router or AP first (the build guide\'s Wi-Fi step).`,action:{kind:'focus',device:d.id,label:`Open ${d.name}`} as GuideAction};}
 const w=d.net!.wifi!;let a;try{a=wifiAssociations(b).find(x=>x.client.id===d.id);}catch{a=undefined;}
 if(a?.ap)return;
 const ap=(w.ap?at(b,w.ap):undefined)??b.devices.find(x=>x.kind==='ap')??b.devices.find(x=>(x.net?.ssids??[]).length);
 const broadcasting=b.devices.some(x=>(x.net?.ssids??[]).some(y=>y.name===w.ssid));
 const secured=b.devices.some(x=>(x.net?.ssids??[]).some(y=>y.name===w.ssid&&y.security!=='open'));
 if(broadcasting&&secured&&!w.psk)return {title:`Join ${d.name} to Wi-Fi ${w.ssid}`,body:`${d.name} is a wireless client — no cable. Select ${d.name} → Desktop → Wi-Fi → ${w.ssid} → Connect and enter the passphrase.`,action:{kind:'focus',device:d.id,label:`Open ${d.name}`} as GuideAction};
 return broadcasting
  ?{title:`${d.name} can't join Wi-Fi ${w.ssid}`,body:`${d.name} is a wireless client — no cable. ${a?.reason??'It is not associated yet.'}`,action:{kind:'focus',device:(ap??d).id,label:`Open ${(ap??d).name}`} as GuideAction}
  :{title:`Broadcast Wi-Fi ${w.ssid} so ${d.name} can join`,body:`${d.name} is a wireless client — no cable. It joins ${w.ssid}${w.psk?` (passphrase ${w.psk})`:''} on its own once an access point broadcasts it: create SSID ${w.ssid} on ${ap?.name??'the Wi-Fi router or AP'} (the build guide\'s Wi-Fi step, or its web UI / UniFi Network).`,action:{kind:'focus',device:(ap??d).id,label:`Open ${(ap??d).name}`} as GuideAction};
}

/* ───────── rack power order (rack → power → mount → cable) ───────── */
export type GuideView='builder'|'dc'|'dc-rear';
/** Data-center context: the DC view, a data-center site, or any rack PDU on the board. */
const dcContext=(b:Board,view?:GuideView)=>(view==='dc'||view==='dc-rear')||Boolean(b.sites?.some(s=>s.kind==='datacenter'))||b.devices.some(x=>isPdu(x));
/** Racked equipment that takes AC power through PSU cords (not PDUs, patch panels or busbar/PoE gear). */
const needsRackPower=(d:Device)=>Boolean(d.rack)&&!isPdu(d)&&d.kind!=='patch'&&d.kind!=='power'&&powerProfile(d).feed==='ac';
const rackPdus=(b:Board,rack:string)=>b.devices.filter(x=>x.rack===rack&&isPdu(x));
const rackName=(b:Board,id:string)=>b.racks.find(r=>r.id===id)?.name??'this rack';
const SHELF=/^(orv3-power-shelf|gb300-power-shelf)$/;
/** Busbar rack: Open Rack V3 (or a rack holding a 48 V power shelf). Fed by power shelves on the busbar — never by PDUs. */
export const busbarRack=(b:Board,rack:string)=>{const r=b.racks.find(x=>x.id===rack);return r?.standard==='orv3'||b.devices.some(x=>x.rack===rack&&SHELF.test(String(x.modelKey??'')));};
/** The busbar power step for an ORv3 rack ('' when a power shelf — and BBU on ORv3 — is in and on). */
function busbarStep(b:Board,rack:string):{title:string;body:string;action?:GuideAction}|undefined{
 const devs=b.devices.filter(x=>x.rack===rack),shelves=devs.filter(x=>SHELF.test(String(x.modelKey??''))),bbu=devs.some(x=>x.modelKey==='orv3-bbu-shelf');const n=rackName(b,rack);
 if(!shelves.length)return {title:`Power ${n} first: mount its power shelf`,body:`${n} is an Open Rack V3 bay: sleds and the RSW clip onto a 48 V busbar fed by a power shelf, not PDUs. Mount the power shelf (and the BBU shelf above it) mid-rack, then the sleds.`};
 const off=shelves.find(x=>!x.power);if(off)return {title:`Turn on ${off.name}`,body:`The busbar in ${n} is dead until its power shelf is on.`,action:{kind:'power',device:off.id,label:`Power on ${off.name}`}};
 const orv3=b.racks.find(x=>x.id===rack)?.standard==='orv3';
 if(orv3&&!bbu)return {title:`${n}: add the BBU shelf`,body:'Open Rack V3 pairs the power shelf with a battery backup (BBU) shelf so the busbar rides through AC interruptions and generator start.'};
 return;
}
/** The first power step a racked device still needs ('' when its power is done). */
export function rackPowerStep(b:Board,d:Device,view?:GuideView):{title:string;body:string;action?:GuideAction}|undefined{
 if(!needsRackPower(d)&&!(d.rack&&busbarRack(b,d.rack)&&!SHELF.test(String(d.modelKey??''))&&d.modelKey!=='orv3-bbu-shelf'))return;
 if(d.rack&&busbarRack(b,d.rack))return busbarStep(b,d.rack);
 if(!needsRackPower(d))return;
 const pdus=rackPdus(b,d.rack);
 if(!pdus.length&&!dcContext(b,view))return;
 if(!pdus.length)return {title:`Power ${rackName(b,d.rack)} first`,body:`${rackName(b,d.rack)} has no PDU yet. In a rack the order is rack → power → mount → cable: mount PDU A and PDU B in the rear zero-U channels (one per feed), then cord every PSU before any network cable.`};
 const f=psuFeeds(b,d);if(!f)return;
 const missing=f.filter(x=>!x.fed);
 if(missing.length){const want=missing[0].psu%2===1?'A':'B',pdu=pdus.find(x=>pduFeed(x)===want)??pdus[0];
  return {title:`${d.name}: cord PSU ${missing[0].psu} to ${pdu.name}`,body:`${f.map(x=>`PSU ${x.psu} ${x.fed?`on ${x.pdu} (feed ${x.feed})`:'has no cord'}`).join(' · ')}. ${view==='dc-rear'?'Drag':'Open the rear view and drag'} a power cord from PSU ${missing[0].psu}'s inlet to a free outlet on ${pdu.name} (feed ${pduFeed(pdu)}). Power comes before network cables.`,action:view==='dc-rear'?undefined:{kind:'focus',device:d.id,label:'Open rear view'}};}
 const feeds=new Set(f.map(x=>x.feed));
 if(f.length>1&&feeds.size<2){const other=[...feeds][0]==='A'?'B':'A',has=pdus.some(x=>pduFeed(x)===other);
  return {title:`${d.name}: both PSUs on feed ${[...feeds][0]}`,body:has?`Move PSU 2's cord to the feed ${other} PDU so one feed failure cannot drop ${d.name}.`:`${rackName(b,d.rack)} only has feed ${[...feeds][0]}. Mount a PDU on feed ${other} and move PSU 2's cord to it.`,action:{kind:'focus',device:d.id,label:'Open rear view'}};}
 return;
}

/* ---------------- cable tray rules ---------------- */
export const TRAY:CableType[]=['cat6-ethernet','cat6a-ethernet','cat5e-ethernet','cat8-ethernet','cat6a-sftp','cat6-slim28','om3-lc-lc','om4-lc-lc','om5-lc-lc','os2-lc-lc','sfp28-dac','qsfp28-dac','qsfp56-dac','qsfpdd-dac','qsfp28-aoc','mpo12-om4','mpo12-om4-apc','mpo12-os2','mpo12-om5','mpo16-om4','mpo24-om4','os2-sc-apc','os2-armored-osp','osfp-dac','qsfpdd-aec','osfp-aec','mpo12-lc-harness-om4','mpo12-lc-harness-os2','qsfpdd-4x100g-dac','qsfpdd-4x100g-aoc','osfp-2x400g-dac','osfp-8x100g-dac','qsfpp-dac','qsfp28-4x25g-dac','qsfpdd-2x100g-dac','stack-cable','serial-v35','serial-ss-2626x'];
/** `optic` is the module to seat (undefined = keep what is there); `choices` are every QSFP optic that fits, preferred first. */
export type Accept={ok:boolean;reason:string;optic?:OpticKind;choices?:OpticKind[]};
/** Can one end of this cable type plug into this port? Seats the transceiver a real tech would insert. */
const busyService=(b:Board,e:Endpoint)=>svcCables(b).some(c=>(c.a.device===e.device&&c.a.port===e.port)||(c.b.device===e.device&&c.b.port===e.port));
export function acceptsCable(b:Board,e:Endpoint,type:CableType):Accept{
 const d=at(b,e.device);
 if(d&&isServiceCable(type)&&servicePort(d,e.port))return serviceTypesFor(d,e.port).includes(type)?(busyService(b,e)?{ok:false,reason:`${portTitle(d,e.port)} already has a cord.`}:{ok:true,reason:''}):{ok:false,reason:`${CABLE_TYPES[type].label} does not fit ${d.name} ${servicePort(d,e.port)!.label}.`};
 if(!d||!(ports(d).includes(e.port)||(e.port==='Mgmt0'&&hasMgmtPort(d))))return {ok:false,reason:isServicePort(e.port)?`${d?portDisplayName(d,e.port):e.port} is not a service socket of this device.`:'Unknown port.'};
 const name=`${d.name} ${portDisplayName(d,e.port)}`;
 // v41 (QA P1-4): Palo Alto HSCI is a 10G SFP+ high-speed chassis interconnect (HA2/HA3) for a direct-attach copper cable between the HA pair
 if(/^HSCI\b/.test(portDisplayName(d,e.port,'short'))&&!/dac/.test(type))return {ok:false,reason:`${name} is the HSCI port (10G SFP+ HA2/HA3 link to the HA peer): it takes an SFP+ direct-attach copper cable (DAC), not ${CABLE_TYPES[type].label}.`};
 const p=physicalPortForSlot(d,e.port),conn=p?.connector,cls0=cageClass(d,e.port),bo=BREAKOUT[type];
 // Breakout: a head port takes one cable per leg; a leg port takes one cable.
 if(bo){
  const on=b.cables.filter(c=>(c.a.device===e.device&&c.a.port===e.port)||(c.b.device===e.device&&c.b.port===e.port));
  const isHead=Boolean(cls0&&bo.head.includes(cls0)),isLeg=Boolean((cls0??conn)&&bo.leg.includes((cls0??conn)!));
  if(!isHead&&!isLeg)return {ok:false,reason:`${CABLE_TYPES[type].label} plugs into a ${bo.head.join('/')} head port or a ${bo.leg.join('/')} leg port; ${name} is ${conn??'not a cage'}.`};
  if(on.length&&!(isHead&&on.every(c=>c.type===type)&&on.length<bo.legs))return {ok:false,reason:`${name} already has a cable.`};
  const want=breakoutOptic(type,(cls0??conn)!,isHead,portOptic(d,e.port));
  if(!want)return {ok:false,reason:`${CABLE_TYPES[type].label} has no module for ${name} (${cls0??conn}).`};
  return {ok:true,reason:'',optic:portOptic(d,e.port)===want?undefined:want};
 }
 if(cableAt(b,e))return {ok:false,reason:`${name} already has a cable.`};
 if(isServiceCable(type)){const sp=servicePort(d,e.port);if(sp&&serviceTypesFor(d,e.port).includes(type))return busyService(b,e)?{ok:false,reason:`${name} already has a cord.`}:{ok:true,reason:''};
  return {ok:false,reason:`${CABLE_TYPES[type].label} is a ${type.startsWith('pwr-')?'power cord: it plugs a PSU inlet (Pwr n) into a rack PDU outlet':'console cable: it runs from the device console jack (RJ-45 or USB console) to a terminal-server serial port or a laptop USB'}. Use the device's Anatomy panel (console port / PSU inlet) to patch it.`};}
 if(type==='os2-sc-apc'){
  if(conn==='PON')return {ok:true,reason:''};
  if(conn==='SFP'||conn==='SFP+'||conn==='SFP28'){const cur=portOptic(d,e.port),xgs=d.modelKey==='ciena-8112';const isPon=cur==='GPON-OLT'||cur==='GPON-ONT'||cur==='XGSPON-OLT'||cur==='XGSPON-ONU';
   return {ok:true,reason:'',optic:isPon?undefined:(xgs?'XGSPON-OLT':'GPON-OLT'),choices:conn==='SFP'?['GPON-OLT','GPON-ONT']:['XGSPON-OLT','XGSPON-ONU','GPON-OLT','GPON-ONT']};}
  return {ok:false,reason:`An OS2 SC/APC PON drop plugs into a PON port or a GPON / XGS-PON SFP; ${name} is ${conn??'a different port'}.`};
 }
 if(conn==='PON')return {ok:false,reason:`${name} is a PON port (SC/APC): use the OS2 SC/APC simplex drop.`};
 if(type==='serial-v35'||type==='serial-ss-2626x')return conn==='SmartSerial'?{ok:true,reason:''}:{ok:false,reason:`A ${CABLE_TYPES[type].label} plugs only into a Smart Serial WAN port (NIM-2T / NIM-4T); ${name} is ${conn??'a different port'}.`};
 if(conn==='SmartSerial')return {ok:false,reason:`${name} is a Smart Serial WAN port: use a serial cable (V.35 DTE↔DCE or a Smart Serial back-to-back cable).`};
 if(type==='stack-cable')return conn==='STACK'?{ok:true,reason:''}:{ok:false,reason:`A stacking cable plugs only into a dedicated rear stack port; ${name} is ${conn??'a different port'}.`};
 if(conn==='STACK')return {ok:false,reason:`${name} is a dedicated stack port: use a stacking cable.`};
 if(isRj45Cable(type)){
  if(portMedium(d,e.port)==='copper'&&conn==='RJ45')return {ok:true,reason:''};
  // A management jack that is a simulated slot (server BMC/iDRAC/iLO NIC) is a real RJ-45 1G port: cable it to the OOB switch.
  if(conn==='management')return {ok:true,reason:''};
  // SFP/SFP+/SFP28 cage: seat a copper module (1000BASE-T SFP or 10GBASE-T SFP+) and take the RJ-45 cord.
  if(conn==='SFP'||conn==='SFP+'||conn==='SFP28'||conn==='SFP56'){const rates=p?.opticalRates??[1],cur=portOptic(d,e.port),choices=(['T10G','T1G'] as const).filter(o=>SFP_OPTICS[o].rates.some(r=>rates.includes(r)));if(choices.length)return {ok:true,reason:'',optic:(choices as readonly string[]).includes(cur)?undefined:choices[0],choices:[...choices]};}
  return {ok:false,reason:`${CABLE_TYPES[type].label} needs an RJ-45 jack; ${name} is ${conn==='LC'?'an LC fiber adapter':`a${conn==='SFP28'||conn==='SFP'||conn==='SFP+'?'n':''} ${conn??'different'} cage`}.`};
 }
 if(portMedium(d,e.port)!=='fiber')return {ok:false,reason:`${name} is a copper RJ-45 jack. ${CABLE_TYPES[type].label} plugs into transceiver cages or LC adapters.`};
 const cls=cageClass(d,e.port);
 // MPO adapters (cassette rears, MPO adapter panels) take MPO trunks only.
 if(conn==='MPO'){if(!type.startsWith('mpo'))return {ok:false,reason:`${name} is an MPO-12 adapter; ${CABLE_TYPES[type].label} needs an LC adapter or a transceiver cage. Plug an MPO trunk here.`};
  if(type==='mpo16-om4')return {ok:false,reason:`${name} is an MPO-12 adapter; MPO-16 has an offset key and does not mate.`};
  if(type==='mpo24-om4'&&/pinned \(male\)/.test(p?.label??''))return {ok:false,reason:`${name} is an MPO-12 cassette; an MPO-24 does not fit.`};
  return {ok:true,reason:''};}
 if(QSFP_ONLY_CABLES.has(type)&&!cls){
  if(d.kind==='patch')return {ok:false,reason:type.startsWith('mpo')?`${name} is a duplex LC adapter; plug MPO trunks into a cassette rear (Mpo1–Mpo4 on a cassette enclosure) or an MPO adapter panel, or run the MPO directly between the two QSFP cages.`:`Patch panels pass light only; ${CABLE_TYPES[type].label} runs directly between two QSFP cages.`};
  return {ok:false,reason:`${CABLE_TYPES[type].label} needs a QSFP cage; ${name} is ${conn==='SFP28'||conn==='SFP+'||conn==='SFP'?`an ${conn} cage`:conn??'not a cage'}.`};
 }
 if(cls){
  if(type==='sfp28-dac')return {ok:false,reason:`${name} is a ${CAGE_RATE[cls]}G ${cls} cage; an SFP28 DAC does not fit. Use a ${cls==='QSFP28'?'QSFP28 100G':cls==='QSFP56'?'QSFP56 200G (or QSFP28 100G)':'QSFP-DD 400G'} DAC.`};
  const choices=opticChoicesFor(d,e.port,type);
  if(!choices.length){const apc=apcMpoFor(cls,type);if(apc)return {ok:false,reason:`${name} is a ${CAGE_RATE[cls]}G ${cls} cage: its multimode optics use an angled (APC, green) MPO, and the UPC ${CABLE_TYPES[type].label} does not mate it. Use the ${apc.map(t=>CABLE_TYPES[t].label).join(' or the ')}.`};
   const need=type==='qsfp56-dac'?'QSFP56 or QSFP-DD':type==='qsfpdd-dac'?'QSFP-DD':'QSFP';return {ok:false,reason:`${name} is a ${CAGE_RATE[cls]}G ${cls} cage; ${CABLE_TYPES[type].label} needs a ${need} cage (speed class mismatch).`};}
  return {ok:true,reason:'',optic:portOptic(d,e.port)===choices[0]?undefined:choices[0],choices};
 }
 if(type==='sfp28-dac'){
  if(d.kind==='patch')return {ok:false,reason:'Patch panels pass light only; a DAC is a direct copper twinax cable between two cages.'};
  if(!portSupportsSfp28Dac(d,e.port))return {ok:false,reason:`${name} does not take an SFP28 DAC (${conn==='SFP+'?'10G SFP+ cage':conn==='QSFP'?'QSFP28 cage':conn??'unsupported'}). Try two server OCP SFP28 ports.`};
  return {ok:true,reason:'',optic:portOptic(d,e.port)==='DAC'?undefined:'DAC'};
 }
 if(conn==='LC')return {ok:true,reason:''};
 if(!p?.opticalRates?.length)return {ok:false,reason:`${name} has no modeled optic for ${CABLE_TYPES[type].label} (${conn??'cage'}).`};
 // SFP-class optics for this fiber family at a rate the cage runs (SR on multimode; LR, LX, ER, ZR, ZX on OS2).
 const cur=portOptic(d,e.port),list=sfpChoices(p.opticalRates,type),choices=(isSfpOptic(cur)&&list.includes(cur)?[cur,...list.filter(o=>o!==cur)]:list) as OpticKind[];
 if(!choices.length)return {ok:false,reason:`${name} has no modeled optic for ${CABLE_TYPES[type].label} at ${p.opticalRates.join('/')} Gb/s.`};
 return {ok:true,reason:'',optic:cur===choices[0]?undefined:choices[0],choices};
}
/** The harness takes the module whose lanes run at the far port's speed: 40G SR4 (10G lanes) for a 10G port, 100G SR4 (25G lanes) otherwise.
    Once other legs are plugged the module stays, and a port of another speed is refused by the link check. */
function fitBreakoutHead(b:Board,a:Endpoint,z:Endpoint,type:CableType,ea:Accept,ez:Accept):void{
 if(type!=='mpo12-lc-harness-om4')return;
 for(const [acc,e,far] of [[ea,a,z],[ez,z,a]] as const){const d=at(b,e.device)!,fd=at(b,far.device)!,cls=cageClass(d,e.port);if(!cls||cls==='QSFP+'||cageClass(fd,far.port)||cableAt(b,e))continue;
  const rates=physicalPortForSlot(fd,far.port)?.opticalRates as readonly number[]|undefined,now=portOptic(d,e.port);if(!rates?.length)continue; /* the first leg decides, whatever module the port held before */
  const want:OpticKind=rates.includes(25)?'SR4-BO':'SR4-40';acc.optic=now===want?undefined:want;}
}
/** Forget a remembered module once someone took it out or changed it: one they fit later, even of the same kind, is their own choice. */
export function forgetChanged(was:Board,now:Board):Board{if(was.devices===now.devices)return now;const old=new Map(was.devices.map(d=>[d.id,d]));let any=false;
 const devices=now.devices.map(d=>{const auto=d.autoOptics,o=old.get(d.id);if(!auto||o===d)return d;
  const keep=Object.entries(auto).filter(([p,k])=>d.optics?.[p]===k&&!(o&&o.autoOptics?.[p]===k&&(o.optics?.[p]!==k||o.opticPn?.[p]!==d.opticPn?.[p])));if(keep.length===Object.keys(auto).length)return d;any=true;
  const {autoOptics:_drop,...rest}=d;void _drop;return keep.length?{...rest,autoOptics:Object.fromEntries(keep)}:rest;});
 return any?{...now,devices}:now;}
/** Automatic fits modules itself and remembers which (Device.autoOptics). Once the cable is gone, a module it fitted makes room for the next cable,
    as if the port were new; a module the learner chose stays. (A 40G SR4 left behind would hold the next 100G link at 40G.) */
function clearAutoModules(b:Board,a:Endpoint,z:Endpoint):Board{
 const left=(e:Endpoint)=>{const d=at(b,e.device),o=d?.optics?.[e.port];if(!d||!o||o==='empty'||cableAt(b,e)||d.opticPn?.[e.port])return false; /* a part number was chosen by hand */
  const f=e===a?z:a,fd=at(b,f.device),fo=fd?.optics?.[f.port];if(fd&&fo&&fo!=='empty'&&fd.autoOptics?.[f.port]!==fo&&modulesPair(o,fo))return false; /* it already matches the module the learner fitted at the other end */
  return d.autoOptics?.[e.port]===o||o==='SR4-40'&&!['QSFP+',undefined].includes(cageClass(d,e.port))&&(d.net as {breakout?:Record<string,{speed:string}>}|undefined)?.breakout?.[e.port]?.speed==='10g'; /* boards saved before the memory existed: the module of a 10G split */};
 const gone=[a,z].filter(left);if(!gone.length)return b;
 return {...b,devices:b.devices.map(d=>{const mine=gone.filter(e=>e.device===d.id);if(!mine.length)return d;const optics={...d.optics},pn={...d.opticPn},auto={...d.autoOptics};for(const e of mine){delete optics[e.port];delete pn[e.port];delete auto[e.port];}return {...d,optics,...(d.opticPn?{opticPn:pn}:{}),...(d.autoOptics?{autoOptics:auto}:{})};})};
}
/** Seat optics for a typed cable then check the pair; returns the board to commit or the reason. */
export function plugCable(b:Board,a:Endpoint,z:Endpoint,type:CableType,/** leave the switch configuration alone */byHand=false):{board?:Board;reason:string;seated:string[]}{
 if(isServiceCable(type)){const r=plugService(b,a,z,type);return r.board?{board:r.board,reason:r.reason,seated:[]}:{reason:r.reason,seated:[]};}
 if(a.device===z.device)return {reason:'Choose a port on a different device.',seated:[]};
 const was=b;if(!byHand)b=clearAutoModules(b,a,z);
 const ea=acceptsCable(b,a,type),ez=acceptsCable(b,z,type);
 if(!ea.ok)return {reason:ea.reason,seated:[]};if(!ez.ok)return {reason:ez.reason,seated:[]};
 fitBreakoutHead(b,a,z,type,ea,ez);
 const seated:string[]=[];let next=b;
 if(type==='os2-sc-apc'){
  const da=at(b,a.device)!,dz=at(b,z.device)!;
  const xgsEnd=(d:Device,p:string)=>d.modelKey==='ciena-3803-mtl'||d.modelKey==='ciena-8112'||portOptic(d,p)==='XGSPON-OLT'||portOptic(d,p)==='XGSPON-ONU';
  const xgs=xgsEnd(da,a.port)||xgsEnd(dz,z.port);
  if(ea.choices&&ez.choices){
   const olt:OpticKind=xgs?'XGSPON-OLT':'GPON-OLT',ont:OpticKind=xgs?'XGSPON-ONU':'GPON-ONT';
   ea.optic=portOptic(da,a.port)===olt?undefined:olt;ez.optic=portOptic(dz,z.port)===ont?undefined:ont;ea.choices=undefined;ez.choices=undefined;
  }else if(xgs){
   if(ea.choices&&ea.optic==='GPON-OLT'&&ea.choices.includes('XGSPON-OLT'))ea.optic='XGSPON-OLT';
   if(ez.choices&&ez.optic==='GPON-OLT'&&ez.choices.includes('XGSPON-OLT'))ez.optic='XGSPON-OLT';
  }
 }
 // QSFP cage ↔ SFP port over one duplex LC: the QSFP end takes a QSA28 adapter carrying the same SFP optic (port then runs 25G).
 if(ea.choices&&ez.choices){const qa=(ea.choices as string[]).filter(o=>qsaInner(o)),qz=(ez.choices as string[]).filter(o=>qsaInner(o));
  const sfpA=!(ea.choices as string[]).some(o=>isQsfpOptic(o)),sfpZ=!(ez.choices as string[]).some(o=>isQsfpOptic(o));
  for(const [q,acc,other,oe,qe] of [[qa,ea,ez,z,a],[qz,ez,ea,a,z]] as const){if(!q.length||!(q===qa?sfpZ:sfpA))continue;
   const pick=q.find(o=>(other.choices as string[]).includes(qsaInner(o)!));if(!pick)continue;const inner=qsaInner(pick)!;
   acc.optic=portOptic(at(b,qe.device)!,qe.port)===pick?undefined:pick as OpticKind;other.optic=portOptic(at(b,oe.device)!,oe.port)===inner?undefined:inner;acc.choices=undefined;other.choices=undefined;break;}}
 // Copper SFP: a 1G peer (RJ-45 1G jack or a 1000BASE-T SFP) gets a 1000BASE-T SFP (GLC-TE), not a 10GBASE-T SFP+.
 for(const [acc,oe] of [[ea,z],[ez,a]] as const){if(!acc.choices||!(acc.choices as string[]).includes('T1G'))continue;const od=at(b,oe.device)!,oc=physicalPortForSlot(od,oe.port)?.connector;
  const peer1g=(oc==='RJ45'||oc==='management')&&portMaxRate(od,oe.port)<=1000||portOptic(od,oe.port)==='T1G';if(peer1g){const e=oe===z?a:z;acc.optic=portOptic(at(b,e.device)!,e.port)==='T1G'?undefined:'T1G';acc.choices=undefined;}}
 // Two QSFP cages: seat the fastest optic both cages accept (a QSFP56 cage meets a QSFP28 cage at 100G CWDM4).
 const seatedA=at(b,a.device)!.optics?.[a.port]??'',seatedZ=at(b,z.device)!.optics?.[z.port]??'',pairOf=(o:string)=>(SFP_OPTICS as Record<string,{pair?:string}>)[o]?.pair;
 // Already-seated optics that work together stay (same type, or a BiDi U/D pair).
 if(ea.choices&&ez.choices&&(ea.choices as string[]).includes(seatedA)&&(ez.choices as string[]).includes(seatedZ)&&(pairOf(seatedA)?pairOf(seatedA)===seatedZ:interoperable(seatedA,seatedZ))){ea.optic=undefined;ez.optic=undefined;}
 else if(ea.choices&&ez.choices){
  /* the same module at both ends, else an interoperable pair (finned OSFP 2×DR4 on the switch ↔ flat-top OSFP-RHS 2×DR4 on a ConnectX-8) */
  const common=ea.choices.find(o=>ez.choices!.includes(o));const alt=common?undefined:ea.choices.map(o=>[o,ez.choices!.find(x=>interoperable(String(o),String(x)))] as const).find(p=>p[1]);
  if(!common&&!alt)return {reason:`No common ${CABLE_TYPES[type].label} optic for both cages.`,seated:[]};
  const [ka,kz]=common?[common,common]:[alt![0],alt![1]!];
  for(const [acc,e,k] of [[ea,a,ka],[ez,z,kz]] as const){const d=at(b,e.device)!;acc.optic=d.optics?.[e.port]===k?undefined:k;}
 }
 for(const [e,acc] of [[a,ea],[z,ez]] as const){
  if(!acc.optic)continue;const d=at(next,e.device)!;
  next={...next,devices:next.devices.map(v=>v.id===d.id?{...v,optics:{...v.optics,[e.port]:acc.optic!},...(byHand?{}:{autoOptics:{...v.autoOptics,[e.port]:acc.optic!}})}:v)};
  if(at(was,e.device)?.optics?.[e.port]===acc.optic)continue; /* the same module goes back in: nothing to report */
  const q=(QSFP_OPTICS as Record<string,{short:string;dom:boolean}>)[acc.optic];
  seated.push(`${acc.optic==='DAC'?'DAC plug':q?`${q.short} ${q.dom&&!acc.optic.startsWith('DAC')?'module':'plug'}`:seatedPhrase(acc.optic).replace(/^(a|an|the) /,'')} in ${d.name} ${portDisplayName(d,e.port)}`);
 }
 const why=cableTypeProblem(next,a,z,type);
 if(why)return {reason:why,seated:[]};
 const head=isBreakout(type)?breakoutHead(next,{a,b:z,type}):undefined,lane=head?nextBreakoutLane(next,head,type):undefined;
 // DAC/AOC/AEC/stack cables are fixed-length SKUs: order the shortest stocked length that spans the run.
 const draft:Cable={id:crypto.randomUUID(),a,b:z,media:CABLE_TYPES[type].media,type,createdAt:Date.now(),...(lane?{lane}:{})};
 // The SKU length is derived at check time (orderedLength) so moving gear later re-sizes it; only a length the learner picks is enforced.
 const done={...next,cables:[...next.cables,draft]},modes=byHand?undefined:withPortModes(done,draft);if(modes)seated.push(...modes.what);
 return {board:modes?.board??done,reason:'',seated};
}
/** Automatic cabling between two devices, like a tech with a full tray: picks the best free port pair and cable
    (DAC inside one rack, fiber between racks, copper for RJ-45) and seats/swaps the optic or DAC plug at BOTH ends
    through plugCable — a DAC replaces whatever module was in the cage. Use this instead of quickLinkDevices. */
export function autoLink(b:Board,fromId:string,toId:string):{board?:Board;reason:string;seated:string[];type?:CableType;a?:Endpoint;z?:Endpoint}{
 const x=at(b,fromId),y=at(b,toId);
 if(!x||!y||x.id===y.id)return {reason:'Choose two different devices to link.',seated:[]};
 const sameRack=Boolean(x.rack&&x.rack===y.rack);
 const order:CableType[]=sameRack?['qsfpdd-dac','qsfp56-dac','qsfp28-dac','sfp28-dac','os2-lc-lc','om4-lc-lc','mpo12-os2','mpo12-om4','mpo12-om4-apc','qsfp28-aoc','cat6a-ethernet','cat6-ethernet']:['os2-lc-lc','om4-lc-lc','mpo12-os2','mpo12-om4','mpo12-om4-apc','qsfp28-aoc','qsfpdd-dac','qsfp56-dac','qsfp28-dac','sfp28-dac','cat6a-ethernet','cat6-ethernet'];
 const fits=(d:Device)=>ports(d).filter(p=>p!=='Mgmt0'&&!cableAt(b,{device:d.id,port:p})).map(p=>({p,t:new Set(cablesForPort(b,{device:d.id,port:p}))}));
 const fx=fits(x),fy=fits(y);let last='';
 // Quick-link never improvises copper SFP modules: RJ-45 cords only between real RJ-45 jacks.
 const rjOk=(d:Device,p:string)=>{const c=physicalPortForSlot(d,p)?.connector;return c==='RJ45'||c==='management';};
 for(const type of order)for(const pa of fx)if(pa.t.has(type)&&(!isRj45Cable(type)||rjOk(x,pa.p)))for(const pz of fy)if(pz.t.has(type)&&(!isRj45Cable(type)||rjOk(y,pz.p))){
  const a={device:x.id,port:pa.p},z={device:y.id,port:pz.p},r=plugCable(b,a,z,type);
  if(r.board)return {...r,type,a,z};last=r.reason;
 }
 return {reason:last||`No free port pair between ${x.name} and ${y.name} takes a common cable.`,seated:[]};
}
/** Cable types that would fit this free port, best first. */
export function cablesForPort(b:Board,e:Endpoint):CableType[]{return TRAY.filter(t=>acceptsCable(b,e,t).ok);}

/* ---------------- fixes for one link ---------------- */
function linkFix(b:Board,e:Endpoint):{body:string;actions:GuideAction[];commands?:GuideCommands}|undefined{
 const c=cableAt(b,e);if(!c||carrier(b,c))return;
 const ends=[c.a,c.b],reason=linkDetail(b,c).reason,actions:GuideAction[]=[];let commands:GuideCommands|undefined;
 for(const end of ends){
  const d=at(b,end.device)!;if(d.kind==='patch')continue;
  if(!d.power){actions.push({kind:'power',device:d.id,label:`Power on ${d.name}`});break;}
  if(!deviceOnline(d)){actions.push({kind:'psu',device:d.id,label:`Reseat ${d.name} PSU`});break;}
  if(d.disabled.includes(end.port)){actions.push({kind:'enable',device:d.id,port:end.port,label:`Enable ${portDisplayName(d,end.port)}`});commands=intentCommands(d,'no-shutdown',{port:end.port});break;}
 }
 if(!actions.length&&portMedium(at(b,e.device)!,e.port)==='fiber'){
  const qx=c.type?ends.map(en=>{const dv=at(b,en.device)!;return dv.kind==='patch'?undefined:opticChoicesFor(dv,en.port,c.type!);}):[];
  const qcommon=qx.length===2&&qx[0]?.length&&qx[1]?.length?qx[0].find(o=>qx[1]!.includes(o)):undefined;
  const want:OpticKind|undefined=qcommon??(c.type==='om3-lc-lc'||c.type==='om4-lc-lc'||c.type==='om5-lc-lc'?'SR':c.type==='os2-lc-lc'?'LR':c.type==='sfp28-dac'?'DAC':undefined);
  for(const end of ends){
   const d=at(b,end.device)!;if(d.kind==='patch')continue;
   if(c.type&&cageClass(d,end.port)&&!qcommon){const ch=opticChoicesFor(d,end.port,c.type);if(ch[0]&&portOptic(d,end.port)!==ch[0]){actions.push({kind:'optic',device:d.id,port:end.port,optic:ch[0],label:`Seat ${ch[0]} in ${portDisplayName(d,end.port)}`});break;}continue;}
   const cur=portOptic(d,end.port),target=want??portOptic(at(b,opposite(c,end).device)!,opposite(c,end).port);
   if(cur!==target&&target!=='empty'&&(target!=='DAC'||portSupportsSfp28Dac(d,end.port))){actions.push({kind:'optic',device:d.id,port:end.port,optic:target,label:`Seat ${target} in ${portDisplayName(d,end.port)}`});if(prompt(d))commands={device:d.id,lines:['configure terminal',`interface ${cliPort(d,end.port)}`,`transceiver ${target.toLowerCase()}`,'end','show interfaces transceiver']};break;}
  }
 }
 return {body:reason,actions,commands};
}

/* ---------------- per-device setup checklist ---------------- */
export function deviceChecklist(b:Board,d:Device,view?:GuideView):CheckItem[]{
 const items:CheckItem[]=[];
 if(passiveRole(d))return passiveChecklist(b,d);
 const attached=b.cables.filter(c=>c.a.device===d.id||c.b.device===d.id);
 if(isPdu(d)){
  items.push({label:'Powered on',done:deviceOnline(d),detail:deviceOnline(d)?`Feed ${pduFeed(d)} is live`:'The PDU has no input power',action:!d.power?{kind:'power',device:d.id,label:`Power on ${d.name}`}:undefined});
  const gear=d.rack?b.devices.filter(x=>x.rack===d.rack&&needsRackPower(x)):[],unfed=gear.map(x=>({x,f:psuFeeds(b,x)?.filter(p=>!p.fed&&(p.psu%2===1?'A':'B')===pduFeed(d))??[]})).filter(y=>y.f.length);
  items.push({label:`Feeds the rack (feed ${pduFeed(d)})`,done:!unfed.length,detail:unfed.length?unfed.slice(0,3).map(y=>`${y.x.name} PSU ${y.f.map(p=>p.psu).join('/')} has no cord to this PDU`).join(' · '):gear.length?`Every PSU meant for feed ${pduFeed(d)} is corded`:'Mount equipment in this rack, then cord its PSUs here',action:unfed[0]?{kind:'focus',device:unfed[0].x.id,label:`Open ${unfed[0].x.name} rear view`}:undefined});
  if(d.rack){const other=pduFeed(d)==='A'?'B':'A',has=rackPdus(b,d.rack).some(x=>pduFeed(x)===other);items.push({label:`Feed ${other} PDU`,done:has,detail:has?`${rackName(b,d.rack)} has both feeds`:`Mount a second PDU on feed ${other} so every device can be fed from A and B`});}
  const net=b.cables.some(c=>c.a.device===d.id||c.b.device===d.id);
  items.push({label:'Network metering (optional)',done:true,detail:net?'Metering port cabled':'Optional: cable the network port for SNMP/HTTPS metering after the rack is powered'});
  return items;
 }
 const rp=rackPowerStep(b,d,view);if(rp)items.push({label:'Rack power first',done:false,detail:rp.body,action:rp.action});
 if(d.kind!=='patch'){
  items.push({label:'Powered on',done:deviceOnline(d),detail:d.power?(deviceOnline(d)?'Running':psuFeeds(b,d)?.some(x=>!x.fed)?'No PSU inlet has a cord to a powered PDU outlet':'Both PSUs are unseated'):'Power switch is off',action:!d.power?{kind:'power',device:d.id,label:'Power on'}:!deviceOnline(d)?{kind:'psu',device:d.id,label:'Reseat PSU 1'}:undefined});
  const feed=powerProfile(d).feed;
  const cords=psuFeeds(b,d);if(cords)items.push({label:'Power cords to PDU',done:cords.every(x=>x.fed),detail:cords.map(x=>`PSU ${x.psu}: ${x.fed?`${x.pdu} ${x.outletName??x.outlet} (feed ${x.feed})`:'no cord — patch it in Anatomy → PSU inlet'}`).join(' · ')});
  if(feed==='busbar'){const shelf=b.devices.some(x=>x.rack===d.rack&&d.rack&&(x.modelKey==='orv3-power-shelf'||x.modelKey==='gb300-power-shelf')&&x.power);items.push({label:'Busbar connected',done:shelf&&deviceOnline(d),detail:shelf?'Fed from the rack 48/50 V busbar by the power shelves (no PSUs in the tray)':'No powered shelf in this rack: the busbar is dead'});}
  else if(hasDualPsu(d.kind)&&feed==='ac'&&cords){const fs=new Set(cords.filter(x=>x.fed).map(x=>x.feed)),ok=cords.length>1&&cords.every(x=>x.fed)&&fs.size>1;items.push({label:'Redundant power',done:ok,detail:ok?'PSUs fed from feed A and feed B':cords.some(x=>!x.fed)?'Not every PSU has power yet — no redundancy':'Both PSUs on the same feed — no feed redundancy'});}
  else if(hasDualPsu(d.kind)&&feed==='ac'){const [a,z]=psuPair(d);items.push({label:'Redundant power',done:a&&z,detail:a&&z?'Both PSUs seated':'One PSU is out — no N+1 redundancy',action:a&&z?undefined:{kind:'psu',device:d.id,label:'Reseat PSU'}});}
 }
 const free=ports(d).find(p=>!cableAt(b,{device:d.id,port:p})&&!/^(HSCI|HA\d)/.test(portDisplayName(d,p,'short'))) /* HA links are not the first cable a device needs */??ports(d).find(p=>!cableAt(b,{device:d.id,port:p})),freeTypes=free?cablesForPort(b,{device:d.id,port:free}):[];
 if(isWifiClient(d,b)){const ws=wifiStep(b,d);items.push({label:ws?`Join Wi-Fi${d.net?.wifi?` ${d.net.wifi.ssid}`:''}`:`On Wi-Fi ${d.net!.wifi!.ssid}`,done:!ws,detail:ws?ws.body:'Associated — wireless clients need no cable'});}
 else items.push({label:attached.length?'Cabled':'Cable it',done:attached.length>0,detail:attached.length?`${attached.length} link${attached.length===1?'':'s'}`:`No links yet${freeTypes[0]?` — ${portDisplayName(d,free!)} takes ${CABLE_TYPES[freeTypes[0]].label}`:''}`,action:!attached.length&&free&&freeTypes[0]?{kind:'cable',type:freeTypes[0],from:{device:d.id,port:free},label:`Cable ${portDisplayName(d,free)} with ${CABLE_TYPES[freeTypes[0]].label}`}:undefined});
 if(attached.length){
  const down=attached.find(c=>!carrier(b,c));
  const endHere=down?(down.a.device===d.id?down.a:down.b):undefined,fix=endHere?linkFix(b,endHere):undefined;
  items.push({label:'Links up',done:!down,detail:down?fix?.body??'A link has no carrier':'All links have carrier',action:fix?.actions[0]??(endHere?{kind:'focus',device:d.id,port:endHere.port,label:'Open port'}:undefined)});
 }
 if(d.kind==='switch'&&attached.length){
  const wrong=ports(d).map(p=>({p,w:wantedProfile(b,d,p)})).find(x=>x.w&&!profileMatches(portProfile(d,x.p),x.w.profile));
  items.push({label:'Ports configured',done:!wrong,detail:wrong?`${portDisplayName(d,wrong.p)}: ${wrong.w!.why}`:'Access and trunk ports match their links',action:wrong?{kind:'profile',device:d.id,port:wrong.p,profile:wrong.w!.profile,label:wrong.w!.profile.mode==='access'?`Set ${cliPort(d,wrong.p)} access VLAN ${wrong.w!.profile.vlan}`:`Set ${cliPort(d,wrong.p)} trunk ${wrong.w!.profile.allowed.join(',')}`}:undefined});
 }
 if(endpointKinds.has(d.kind)&&attached.length){
  const peer=b.devices.find(v=>v.id!==d.id&&endpointKinds.has(v.kind)&&v.vlan===d.vlan&&(v.site??'')===(d.site??'')); // another site's host is reached by routing (internet/NAT), not Layer 2
  if(peer&&!(hostIp(d)&&hostIp(peer)&&d.vlan!==peer.vlan)){const r=path(b,d.id,peer.id),ok=r.hops.length>0&&r.hops.every(h=>h.ok);items.push({label:`Reaches ${peer.name}`,done:ok,detail:ok?`VLAN ${d.vlan} path passes`:r.message,action:{kind:'verify',from:d.id,to:peer.id,label:ok?'Show path':'Trace path'}});}
 }
 // One button per fix: a later step that would repeat an earlier fix just explains itself.
 const seen=new Set<string>();for(const it of items){if(!it.action||it.done)continue;const a=it.action as {kind:string;device?:string;port?:string},k=`${a.kind}:${a.device??''}:${a.kind==='power'||a.kind==='psu'?'':a.port??''}`;if(seen.has(k))it.action=undefined;else seen.add(k);}
 return items;
}

/** Commands worth trying on this device right now. */
export function deviceCommands(b:Board,d:Device,port?:string):GuideCommands|undefined{
 if(d.kind==='patch')return;
 /* vendor-correct look-around commands from the intent catalogue (src/cli/intents.ts): IOS on Catalyst, NX-OS, EOS, Junos,
    AOS-CX, FortiOS, PAN-OS, NVUE … — never Cisco syntax on other brands; GUI-only gear gets none (its card shows click paths) */
 const lines=showCommandsFor(d,port);if(!lines.length)return;
 return {device:d.id,lines:lines.filter(l=>!/^show interfaces? \S+$/.test(l)||Boolean(port))};
}

/* ---------------- the live suggestion for the current context ---------------- */
/** `exercise`: a guided exercise is open — its own task order wins, so the rack-power-first nag is held back (QA D-12). */
/* one board revision per call: link / run / telemetry caches are shared across every step it checks (boards may be edited in
   place between calls, so nothing is kept across calls — the UI memoises on its immutable board) */
export function liveSuggestion(b:Board,ctx:{device?:string;port?:string;view?:GuideView;exercise?:boolean}):Suggestion{return withBoardCache(b,()=>liveSuggestion0(b,ctx));}
function liveSuggestion0(b:Board,ctx:{device?:string;port?:string;view?:GuideView;exercise?:boolean}):Suggestion{
 const d=ctx.device?at(b,ctx.device):undefined;
 if(d&&ctx.port&&ports(d).includes(ctx.port)){
  const e={device:d.id,port:ctx.port},c=cableAt(b,e),pn=portDisplayName(d,ctx.port);
  if(!c){
   const fits=cablesForPort(b,e);
   return {tone:'info',title:`${pn} is free`,body:fits.length?`This port takes ${fits.map(t=>CABLE_TYPES[t].label).join(', ')}. Drag one from the tray\'s Connections tab onto it, or drag from its dot to another port.`:'Nothing in the tray fits this port as modeled.',actions:fits.slice(0,2).map(t=>({kind:'cable',type:t,from:e,label:`Plug ${CABLE_TYPES[t].label} here`})),commands:showCommandsFor(d).length?{device:d.id,lines:showCommandsFor(d).slice(0,1)}:undefined};
  }
  const fix=linkFix(b,e);
  if(fix)return {tone:'warn',title:`${pn}: no carrier`,body:fix.body,actions:fix.actions,commands:fix.commands??deviceCommands(b,d,ctx.port)};
  const want=wantedProfile(b,d,ctx.port);
  if(want&&!profileMatches(portProfile(d,ctx.port),want.profile)){
   const cp=cliPort(d,ctx.port),pr=want.profile;
   return {tone:'warn',title:`${pn} needs ${pr.mode==='access'?`access VLAN ${pr.vlan}`:`a trunk allowing ${pr.allowed.join(',')}`}`,body:want.why,actions:[{kind:'profile',device:d.id,port:ctx.port,profile:pr,label:pr.mode==='access'?`Apply access VLAN ${pr.vlan}`:`Set trunk · allow ${pr.allowed.join(', ')}`}],
    commands:pr.mode==='access'?intentCommands(d,'access-port',{port:ctx.port,vlan:pr.vlan}):intentCommands(d,'trunk-port',{port:ctx.port,vlans:pr.allowed})};void cp;
  }
  const far=opposite(c,e),peer=at(b,far.device)!;
  return {tone:'ok',title:`${pn} is up`,body:`${cableLabel(c)} to ${peer.name} ${portDisplayName(peer,far.port)}. Check neighbours or trace traffic to confirm.`,actions:[],commands:deviceCommands(b,d,ctx.port)};
 }
 if(d&&passiveRole(d)){const list=passiveChecklist(b,d),next=list.find(i=>!i.done),role=passiveRole(d)!;
  const what={blanking:'Blanking panel — covers empty U so hot exhaust cannot recirculate to the inlets.','horizontal-manager':'Horizontal cable manager — patch cords from the switch/panel beside it run through its fingers.','vertical-manager':'Vertical cable manager — carries patch cords up and down the rack side.',shelf:'Rack shelf — holds desktop / wall-mount units.'}[role];
  return next?{tone:'info',title:`${d.name}: ${next.label.toLowerCase()}`,body:`${what} ${next.detail}.`,actions:[]}:{tone:'ok',title:`${d.name} is in place`,body:`${what} Nothing to power or configure.`,actions:[]};}
 if(d){
  const rp=ctx.exercise?undefined:rackPowerStep(b,d,ctx.view);if(rp)return {tone:'warn',title:rp.title,body:rp.body,actions:rp.action?[rp.action]:[]};
  const list=deviceChecklist(b,d,ctx.view),next=list.find(i=>!i.done);
  if(next)return {tone:'warn',title:`${d.name}: ${next.label.toLowerCase()}`,body:next.detail,actions:next.action?[next.action]:[],commands:next.action?.kind==='profile'?{device:d.id,lines:['configure terminal',`interface ${cliPort(d,next.action.port)}`,...(next.action.profile.mode==='access'?['switchport mode access',`switchport access vlan ${next.action.profile.vlan}`]:['switchport mode trunk',`switchport trunk allowed vlan ${next.action.profile.allowed.join(',')}`]),'end']}:deviceCommands(b,d)};
  // next step per kind of gear: facility/power units are watched on their Facility panel, hosts from their desktop,
  // network devices from the CLI — never "try a show command" on a power shelf
  const fac=hasFacilityPanel(d)||d.kind==='power',host=d.kind==='workstation'||d.kind==='server'||d.kind==='phone'||d.kind==='ap';
  const nextStep=d.kind==='patch'?'Passive gear — nothing to configure. Trace a path through it to check the run end to end.':fac?'Watch its load, outlets and alarms on the Facility tab.':host?(d.kind==='server'||d.kind==='workstation'?'Open its Desktop to check the IP settings and ping across the network.':'Trace a path to it to confirm it can reach the network.'):'Try a show command or trace a path.';
  return {tone:'ok',title:`${d.name} is set up`,body:`${list.length} checks pass. ${nextStep}`,actions:[],commands:fac||d.kind==='patch'?undefined:deviceCommands(b,d)};
 }
 const dc=!ctx.exercise&&dcContext(b,ctx.view);
 if(!b.devices.length&&(dc||b.racks.length))return b.racks.length?(b.racks.every(r=>r.standard==='orv3')?{tone:'info',title:'Power the rack first',body:'Open Rack V3 order: rack → power shelf + BBU → sleds and RSW → cable. ORv3 bays run on a 48 V busbar — mount the power shelf mid-rack, not PDUs.',actions:[]}:{tone:'info',title:'Power the rack first',body:'Data-center order: rack → power → mount → cable. Drag PDU A and PDU B into the rack\'s rear zero-U channels (one per feed), mount the heaviest gear lowest, cord every PSU to A and B — and only then run network cables.',actions:[]})
  :{tone:'info',title:'Start with a rack',body:'Add a rack from the device tray (Racks), then power it: PDU A and PDU B first, then mount switches and servers, cord their PSUs, and cable last.',actions:[]};
 if(!ctx.exercise&&(dc||b.devices.some(x=>isPdu(x)))){const need=b.devices.find(x=>rackPowerStep(b,x,ctx.view));if(need){const st=rackPowerStep(b,need,ctx.view)!;return {tone:'warn',title:st.title,body:st.body,actions:st.action?[st.action]:[]};}}
 if(!b.devices.length)return {tone:'info',title:'Start building',body:'Drag a switch and an endpoint from the device tray onto the map. Cables are in the tray\'s Connections tab: drag one between two ports.',actions:[]};
 const wc=b.devices.find(v=>wifiStep(b,v));if(wc){const st=wifiStep(b,wc)!;return {tone:'info',title:st.title,body:st.body,actions:st.action?[st.action]:[]};}
 const lonely=b.devices.find(v=>ports(v).length>0&&!passiveRole(v)&&!isWifiClient(v,b)&&!isPdu(v)&&v.kind!=='power'&&!b.cables.some(c=>c.a.device===v.id||c.b.device===v.id));
 if(lonely){const free=ports(lonely).find(p=>!cableAt(b,{device:lonely.id,port:p}));const t=free?cablesForPort(b,{device:lonely.id,port:free})[0]:undefined;return {tone:'info',title:`${lonely.name} isn't connected`,body:t?`Its ${portDisplayName(lonely,free!)} takes ${CABLE_TYPES[t].label}. Drag that cable from the tray\'s Connections tab onto it.`:'Click it to see its ports.',actions:[...(t?[{kind:'cable',type:t,from:{device:lonely.id,port:free!},label:`Plug ${CABLE_TYPES[t].label} into ${lonely.name}`} as GuideAction]:[]),{kind:'focus',device:lonely.id,label:`Open ${lonely.name}`}]};}
 const down=b.cables.find(c=>!carrier(b,c));
 if(down){const dv=at(b,down.a.device)!;const fix=linkFix(b,down.a);return {tone:'warn',title:'A link is down',body:`${dv.name} ${portDisplayName(dv,down.a.port)}: ${fix?.body??'no carrier'}`,actions:[...(fix?.actions??[]),{kind:'focus',device:dv.id,port:down.a.port,label:'Open port'}],commands:fix?.commands};}
 for(const sw of b.devices.filter(v=>v.kind==='switch')){
  const wrong=ports(sw).map(p=>({p,w:wantedProfile(b,sw,p)})).find(x=>x.w&&!profileMatches(portProfile(sw,x.p),x.w.profile));
  if(wrong)return {tone:'warn',title:`${sw.name} ${portDisplayName(sw,wrong.p)} needs configuring`,body:wrong.w!.why,actions:[{kind:'profile',device:sw.id,port:wrong.p,profile:wrong.w!.profile,label:wrong.w!.profile.mode==='access'?`Apply access VLAN ${wrong.w!.profile.vlan}`:`Set trunk · allow ${wrong.w!.profile.allowed.join(', ')}`},{kind:'focus',device:sw.id,port:wrong.p,label:'Open port'}]};
 }
 const eps=b.devices.filter(v=>endpointKinds.has(v.kind));
 if(eps.length>=2){const x=eps[0],y=eps.find(v=>v!==x&&(v.site??'')===(x.site??''))??eps[1];const ipx=hostIp(x),ipy=hostIp(y);
  if((x.site??'')!==(y.site??''))return {tone:'info',title:'Test the routed path between sites',body:`${x.name} and ${y.name} are in different sites, so there is no Layer 2 path between them: traffic is routed through each site's edge (and NAT) across the internet. Ping ${y.name}'s public/NAT address from ${x.name}, or trace a path within one site.`,actions:[]};
  const subnetOf=(d:Device,ip:string)=>{const m=d.net?.lease?.mask??d.net?.host?.mask;if(!m)return undefined;const n=(s:string)=>s.split('.').reduce((a,o)=>a*256+Number(o),0);return Math.floor(n(ip)/2**(32-m.split('.').reduce((a,o)=>a+(Number(o).toString(2).match(/1/g)?.length??0),0)));};
  const routed=!!ipx&&!!ipy&&(x.vlan!==y.vlan||(subnetOf(x,ipx)!==undefined&&subnetOf(y,ipy)!==undefined&&subnetOf(x,ipx)!==subnetOf(y,ipy)));
  if(ipx&&ipy&&routed)return {tone:'info',title:'Test the routed path',body:`${x.name} (${ipx}) and ${y.name} (${ipy}) are in different VLANs, so traffic has to be routed by a router or Layer 3 switch. Press P (send a test ping), click ${x.name} then ${y.name} — or open ${x.name} → Desktop → Command Prompt and ping ${ipy}. Switch to Simulation to watch each hop.`,actions:[]};
  const r=path(b,x.id,y.id),ok=r.hops.length>0&&r.hops.every(h=>h.ok);return {tone:ok?'ok':'warn',title:ok?'Network passes traffic':'Trace a path',body:ok?((ctx.view==='dc'||ctx.view==='dc-rear')?`${x.name} reaches ${y.name}. Trace the path in 3D, or open Data Center → Bring-up to commission the racks.`:`${x.name} reaches ${y.name}. Try Tidy layout, or open a device's CLI.`):r.message,actions:[{kind:'verify',from:x.id,to:y.id,label:`Trace ${x.name} → ${y.name}`},...(ok&&ctx.view!=='dc'?[{kind:'tidy',label:'Tidy layout'} as GuideAction]:[])]};}
 return {tone:'ok',title:'Looking good',body:'All links are up and switch ports match their links. Add an endpoint to test reachability.',actions:[]};
}
export const unusedCablePairs=(b:Board,a:Endpoint,z:Endpoint)=>cableTypesForPair(b,a,z);
