/* Port view model (v40) for the pro-grade port hover card and deep dive (PortCard.tsx).
   Source: the engine's `portDetail(board, rt, dev, port)` (src/net/portDetail.ts, also `rt.portDetail`) — the same shape is
   declared here so the UI never depends on a module that may not have landed; when the engine is absent the adapter below
   derives the same fields from portStat + the interface config. On top of it this module adds what only the hardware layer
   knows: the port's LED patterns (vendor LED tables), the transceiver's vendor PID and DOM thresholds per optic type, the
   media string, a short traffic history for the sparkline, and which quick actions apply. */
import {at,ports,portMedium,type Board,type Device} from './board.ts';
import {cableAt} from './builderGuide.ts';
import {portStat,poeSummary,portMaxRate,rateLabel,type PortStat} from './portTelemetry.ts';
import {portDisplayName} from './portNames.ts';
import {deviceModelLabel} from './references.ts';
import {panelSpec} from './panels.ts';
import {portOptic} from './cabling.ts';
import {SFP_OPTICS,QSFP_OPTICS,isSfpOptic,isQsfpOptic} from './optics.ts';
import {familyOfBrand,portLinkLed,singlePortLed,poeLed,LED_HEX,type LedPattern} from './ledBehavior.ts';
import {portProfile} from './switching.ts';
import {hash} from './portTelemetry.ts';
import type {NetRuntime,IfaceCfg} from './net/types.ts';

// ───────────────────────────── engine contract (src/net/portDetail.ts)
export type Reading={value:number;unit:string;highAlarm:number;highWarn:number;lowWarn:number;lowAlarm:number;flag:'++'|'+'|''|'-'|'--'};
export type Oper='up'|'down'|'notconnect'|'err-disabled'|'disabled'|'off';
export type PortDetail={
 device:string;port:string;name:string;shortName:string;description?:string;
 status:{admin:'up'|'down';oper:Oper;lineProtocol:'up'|'down';reason:string;errDisabled?:{cause:string;since?:string;recovery?:{enabled:boolean;intervalS:number;remainingS?:number}}};
 hw:{type:string;mac:string;bia?:string;mtu:number;bandwidthKbit:number;delayUsec?:number};
 phy:{media:string;connector:string;configured:{speed:string;duplex:string};negotiated:{speed:string;duplex:string;autoneg:'on'|'off'|'failed';detail?:string};
  capabilities?:{local:string[];peer?:string[]};mdix?:'on'|'off'|'auto'|'n/a';mdixOper?:'on'|'off';fec?:{mode:string;configured:string;reason?:string;correctedCw?:number;uncorrectedCw?:number};
  breakout?:string;cable?:{id:string;type:string;lengthM?:number;grade?:string;dirtyEnds?:number;damaged?:boolean;viaPanels?:number}};
 transceiver?:{/** v42: catalogue line "Cisco QDD-400G-DR4-S · 400GBASE-DR4 · 1310 nm · 500 m SMF · MPO-12 APC · 12 W" */line?:string;/** v42: host vendor-coding verdict */coding?:{level:'ok'|'warn'|'errdisable';reason:string;override?:string};formFactor?:string;connector?:string;powerW?:number;fec?:string;breakout?:string;present:boolean;type:string;vendor:string;pn:string;sn:string;rev?:string;wavelengthNm?:number;reachM?:number;
  dom?:{supported:boolean;temperature:Reading;voltage:Reading;lanes:{lane:number;txBiasMa:number;txPowerDbm:number;rxPowerDbm:number}[];txPower?:Reading;rxPower?:Reading;bias?:Reading}};
 switching?:{mode:string;accessVlan?:number;voiceVlan?:number;native?:number;allowed?:string;active?:string;pruned?:string;channel?:{id:number;protocol:string;state:string;partner?:string}};
 stp?:{mode:string;portfast:boolean;bpduguard:boolean;bpdufilter?:boolean;rootguard?:boolean;loopguard?:boolean;perVlan:{vlan:number;instance?:string;role:string;state:string;cost:number;priority:number;portId:string;type?:string}[]};
 portSecurity?:{enabled:boolean;status:string;mode:string;max:number;current:number;sticky:boolean;violations:number;lastSource?:string};
 poe?:{capable:boolean;admin:string;oper:string;device?:string;cls?:number;allocatedW:number;consumedW:number;maxW:number;standard:string;switchBudget:{totalW:number;usedW:number;remainingW:number}};
 neighbor?:{protocol:'LLDP'|'CDP';deviceId:string;platform:string;capabilities:string[];portId:string;portDescription?:string;mgmtIp?:string;nativeVlan?:number;duplex?:string;version?:string;ttlS:number;systemName:string;vlanName?:string;poe?:string};
 counters:{inputRateBps:number;inputPps:number;outputRateBps:number;outputPps:number;load:{tx:number;rx:number};inPackets:number;inBytes:number;outPackets:number;outBytes:number;broadcasts:number;multicasts:number;
  runts:number;giants:number;throttles:number;inErrors:number;crc:number;frame:number;overrun:number;ignored:number;outErrors:number;collisions:number;lateCollisions:number;deferred:number;lostCarrier:number;noCarrier:number;babbles:number;
  inDrops:number;outDrops:number;unknownProto:number;resets:number;lastInput:string;lastOutput:string;lastClearing:string};
 flaps:{count:number;lastChange:string;lastFlapAgo?:string};
 macs:{mac:string;vlan:number;type:string}[];ipv4?:{ip:string;prefix:number}[];ipv6?:{addr:string;len:number}[];
};
type RtWithDetail=Omit<NetRuntime,'portDetail'>&{portDetail?:unknown};
import {stpModeOf} from './net/stpMode.ts';
import {portDetail as enginePortDetail,portDetailForView,type PortDetail as EnginePortDetail} from './net/portDetail.ts';
import {registerLedPortDetail} from './ledMeaning.ts';
registerLedPortDetail((b,rt,dev,port)=>enginePortDetail(b,rt as never,dev,port)); // v43: LED meanings get the engine's err-disable cause/time without importing the engine
import {registerOpticPid} from './net/hooks.ts';

// ───────────────────────────── hardware-layer additions
export type PortLed={name:string;pattern:LedPattern;hex:string};
export type PortView=PortDetail&{/** v41: firewall HA port role (no switching rows) */ha?:{role:string};
 stat:PortStat;
 /** front-panel LEDs of this port (link/activity, PoE), with colour and blink rate from the vendor LED table */leds:PortLed[];
 /** in/out bit-rate history (oldest first) for the sparkline */history:{t:number;inBps:number;outBps:number}[];
 /** quick actions that apply to this port */actions:{shut:boolean;noShut:boolean;setVlan:boolean;cableTest:boolean;locate:boolean;cli:boolean};
 maxRateMbps:number;cliName:string;longName:string;modelLabel:string;
 /** shared-media (combo) interface: an RJ-45 and an SFP connector serve this one interface */combo?:boolean;
};

const PREFIX=(n:number)=>[32,31,30,29,28,27,26,25,24,23,22,21,20,19,18,17,16,15,14,13,12,11,10,9,8].find(p=>((0xffffffff<<(32-p))>>>0)===n>>>0)??24;
const maskLen=(m:string)=>{const p=m.split('.').map(Number);if(p.length!==4||p.some(x=>!(x>=0&&x<=255)))return 24;return PREFIX(((p[0]<<24)|(p[1]<<16)|(p[2]<<8)|p[3])>>>0);};
const cfgOf=(d:Device,p:string):IfaceCfg=>(d.net?.ifaces?.[p]??{}) as IfaceCfg;

/** Vendor part number printed on the module label (SFF EEPROM vendor PN): per brand naming, generic MSA name otherwise. */
export function opticPid(brand:string,optic:string,rateG:number):string{
 const b=brand.toLowerCase(),cisco=/cisco|meraki/.test(b),arista=/arista/.test(b),juniper=/juniper/.test(b),nvidia=/nvidia|mellanox/.test(b);
 const sfp:Record<string,[string,string,string,string]>={ // cisco · arista · juniper · generic   (10G; 25G variant below)
  SR:['SFP-10G-SR','SFP-10G-SR','SFPP-10GE-SR','10GBASE-SR SFP+'],LR:['SFP-10G-LR','SFP-10G-LR','SFPP-10GE-LR','10GBASE-LR SFP+'],ER:['SFP-10G-ER','SFP-10G-ER','SFPP-10GE-ER','10GBASE-ER SFP+'],ZR:['SFP-10G-ZR','SFP-10G-ZR','SFPP-10GE-ZR','10GBASE-ZR SFP+'],
  LX:['GLC-LH-SMD','SFP-1G-LX','EX-SFP-1GE-LX','1000BASE-LX SFP'],ZX:['GLC-ZX-SMD','SFP-1G-ZX','EX-SFP-1GE-LH','1000BASE-ZX SFP'],T1G:['GLC-TE','SFP-1G-T','EX-SFP-1GE-T','1000BASE-T SFP'],T10G:['SFP-10G-T-X','SFP-10G-T','SFPP-10GE-T','10GBASE-T SFP+'],
  'BX25-U':['SFP-25G-BX-U','SFP-25G-BX-U','SFP28-25G-BX-U','25G-BX10-U SFP28'],'BX25-D':['SFP-25G-BX-D','SFP-25G-BX-D','SFP28-25G-BX-D','25G-BX10-D SFP28'],CWDM10:['CWDM-SFP10G-1x','SFP-10G-CW','SFPP-10G-CW','10G CWDM SFP+'],CWDM25:['SFP-25G-CW','SFP-25G-CW','SFP28-25G-CW','25G CWDM SFP28'],
  DWDM10T:['DWDM-SFP10G-C','SFP-10G-DW-T','SFPP-10G-DT','10G DWDM SFP+ tunable'],DWDM25T:['DWDM-SFP25G-C','SFP-25G-DW-T','SFP28-25G-DT','25G DWDM SFP28 tunable'],'GPON-OLT':['GPON-OLT-B+','GPON-OLT-B+','GPON-OLT-B+','GPON OLT class B+'],'GPON-ONT':['GPON-ONT','GPON-ONT','GPON-ONT','GPON ONT'],
 };
 const qsfp:Record<string,[string,string,string,string]>={
  CWDM4:['QSFP-100G-CWDM4-S','QSFP-100G-CWDM4','QSFP-100G-CWDM4','100G-CWDM4 QSFP28'],'CWDM4-2K':['QSFP-100G-CWDM4-S','QSFP-100G-CWDM4','QSFP-100G-CWDM4','100G-CWDM4 QSFP28'],SR4:['QSFP-100G-SR4-S','QSFP-100G-SR4','QSFP-100GBASE-SR4','100GBASE-SR4 QSFP28'],
  PSM4:['QSFP-100G-PSM4-S','QSFP-100G-PSM4','QSFP-100G-PSM4','100G-PSM4 QSFP28'],LR4:['QSFP-100G-LR4-S','QSFP-100G-LR4','QSFP-100GBASE-LR4','100GBASE-LR4 QSFP28'],ER4L:['QSFP-100G-ER4L-S','QSFP-100G-ERL4','QSFP-100G-ER4L','100G-ER4 Lite QSFP28'],
  'FR4-200':['QSFP-200G-FR4-S','QSFP-200G-FR4','QSFP56-200G-FR4','200GBASE-FR4 QSFP56'],'FR4-400':['QDD-400G-FR4-S','QDD-400G-FR4','QDD-400G-FR4','400GBASE-FR4 QSFP-DD'],'DR4-400':['QDD-400G-DR4-S','QDD-400G-DR4','QDD-400G-DR4','400GBASE-DR4 QSFP-DD'],
  'SR4-40':['QSFP-40G-SR4','QSFP-40G-SR4','QSFPP-40GBASE-SR4','40GBASE-SR4 QSFP+'],'2xDR4-800':['OSFP-800G-2DR4','OSFP-800G-2DR4','OSFP-800G-2DR4','MMS4X00-NM 2xDR4 OSFP'],'QSA28-SR':['CVR-QSFP28-SFP25G + SFP-25G-SR-S','QSFP-SFP28 + SFP-25G-SR','QSFP28-SFP28 + SFP28-25G-SR','QSA28 + 25GBASE-SR'],'QSA28-LR':['CVR-QSFP28-SFP25G + SFP-25G-LR-S','QSFP-SFP28 + SFP-25G-LR','QSFP28-SFP28 + SFP28-25G-LR','QSA28 + 25GBASE-LR'],
 };
 const i=cisco?0:arista?1:juniper?2:3;
 if(nvidia&&optic==='2xDR4-800')return 'MMS4X00-NM';
 let row=sfp[optic]??qsfp[optic];
 if(!row)return optic;
 let pn=row[i];
 if(rateG===25&&(optic==='SR'||optic==='LR'))pn=cisco?`SFP-25G-${optic}-S`:arista?`SFP-25G-${optic}`:juniper?`SFP28-25G-${optic}`:`25GBASE-${optic} SFP28`;
 if(rateG===1&&optic==='SR')pn=cisco?'GLC-SX-MMD':arista?'SFP-1G-SX':juniper?'EX-SFP-1GE-SX':'1000BASE-SX SFP';
 if(rateG===1&&optic==='LR')pn=cisco?'GLC-LH-SMD':arista?'SFP-1G-LX':juniper?'EX-SFP-1GE-LX':'1000BASE-LX SFP';
 void row;row=undefined as never;return pn;
}
import {slotModule,vendorCheck,opticLine,OPTIC_TYPES} from './opticsCatalog.ts';
registerOpticPid(opticPid); /* the engine's port detail (and so the CLI) prints the same module PID as the card */
const VENDOR_NAME=(brand:string)=>/cisco|meraki/i.test(brand)?'CISCO-FINISAR':/arista/i.test(brand)?'Arista Networks':/juniper/i.test(brand)?'JUNIPER-FINISAR':/nvidia|mellanox/i.test(brand)?'NVIDIA':/hpe|aruba/i.test(brand)?'HPE Aruba':/ubiquiti|unifi/i.test(brand)?'Ubiquiti':'OEM';

/** IOS-style media type string for `show interfaces` ("media type is …"). */
export function mediaType(d:Device,p:string,stat:PortStat):string{
 const med=portMedium(d,p),c=stat.cable;
 if(c?.type&&/dac|aec/.test(c.type)){const m=/(\d+(?:\.\d+)?)\s*m/.exec(String(c.lengthM??stat.lengthM??''));const len=Math.max(1,Math.round(stat.lengthM??1));const g=portMaxRate(d,p)/1000;return /aec/.test(c.type)?`${g}G AEC ${len}M`:g>=100?`QSFP-${g}G-CU${len}M`:`SFP-H${g>=25?25:10}GB-CU${len}M`;void m;}
 if(med==='fiber'&&d.kind!=='patch'){const o=c||d.optics?.[p]?portOptic(d,p):undefined;if(!o||o==='empty')return 'Not Present';
  const g=Math.round(portMaxRate(d,p)/1000);if(isQsfpOptic(o))return opticPid(panelSpec(d).brand,o,QSFP_OPTICS[o].rate);if(o==='T1G')return '1000BaseT SFP';if(o==='T10G')return 'SFP-10GBase-T';
  return o==='SR'?(g>=25?'SFP-25GBase-SR':g<=1?'1000BaseSX SFP':'SFP-10GBase-SR'):o==='LR'?(g>=25?'SFP-25GBase-LR':g<=1?'1000BaseLX SFP':'SFP-10GBase-LR'):isSfpOptic(o)?SFP_OPTICS[o].standard.split(' (')[0].split(' / ')[0]:String(o);}
 if(med==='fiber')return 'LC duplex adapter';
 const max=portMaxRate(d,p);
 return max>=10000?'100/1000/2.5G/5G/10GBaseTX':max>=5000?'100/1000/2.5G/5GBaseTX':max>=2500?'100/1000/2.5GBaseTX':max>=1000?'10/100/1000BaseTX':'10/100BaseTX';
}

// DOM thresholds (SFF-8472 / SFF-8636 class values; Tx/Rx from the optic's own spec)
const rd=(value:number,unit:string,ha:number,hw:number,lw:number,la:number):Reading=>({value,unit,highAlarm:ha,highWarn:hw,lowWarn:lw,lowAlarm:la,flag:value>=ha?'++':value>=hw?'+':value<=la?'--':value<=lw?'-':''});

function transceiverOf(d:Device,p:string,stat:PortStat):PortDetail['transceiver']{
 if(portMedium(d,p)!=='fiber'||d.kind==='patch')return undefined;
 const o=stat.cable||d.optics?.[p]?portOptic(d,p):undefined;
 if(!o||o==='empty')return {present:false,type:'Not Present',vendor:'',pn:'',sn:''};
 const brand=panelSpec(d).brand,spec=(isQsfpOptic(o)?QSFP_OPTICS[o]:isSfpOptic(o)?SFP_OPTICS[o]:undefined) as {standard?:string;txMin?:number;txMax?:number;wavelength?:number;reachByFibre?:Record<string,number>;rate?:number;lowWarn?:number;lowAlarm?:number;highWarn?:number}|undefined;
 const rateG=spec?.rate??Math.round(portMaxRate(d,p)/1000);
 const sn=`${/cisco/i.test(brand)?'FNS':/arista/i.test(brand)?'XCS':/juniper/i.test(brand)?'1AC':'OEM'}${(hash(d.id+p)%1e8).toString().padStart(8,'0')}`;
 const reach=spec?.reachByFibre?Math.max(...Object.values(spec.reachByFibre)):undefined;
 const mod=slotModule(d,p,o,brand,rateG),ct=mod?OPTIC_TYPES[mod.type]:undefined,chk=vendorCheck(brand,(d as {opticPn?:Record<string,string>}).opticPn?.[p]?mod:undefined/* not picked by part number: the host's own coded part, as in net/optlink.ts */,Boolean((d as {unsupportedXcvr?:boolean}).unsupportedXcvr));
 const out:NonNullable<PortDetail['transceiver']>={present:true,type:ct?.standard.replace(/^IEEE 802\.3\w+ /,'')??spec?.standard?.split(' (')[0]??String(o),vendor:mod?(mod.brand==='Generic MSA'?((d as {opticPn?:Record<string,string>}).opticPn?.[p]?'OEM':VENDOR_NAME(brand)):mod.brand==='NVIDIA'?'NVIDIA':`${mod.brand}`):VENDOR_NAME(brand),pn:mod&&(mod.brand!=='Generic MSA'||(d as {opticPn?:Record<string,string>}).opticPn?.[p])?mod.pn:opticPid(brand,o,rateG),sn,rev:'A0',wavelengthNm:ct?.wavelengthsNm[0]??(spec?.wavelength||undefined),reachM:reach,
  ...(mod?{line:mod.brand==='Generic MSA'&&!(d as {opticPn?:Record<string,string>}).opticPn?.[p]?opticLine(undefined,mod.type):opticLine(mod),coding:{level:chk.level,reason:chk.reason,...(chk.override?{override:chk.override}:{})}}:{}),...(ct?{formFactor:ct.ff.join(' / '),connector:ct.connector,powerW:ct.powerW,fec:ct.fec,...(ct.breakout?{breakout:ct.breakout}:{})}:{})};
 const dom=stat.dom;
 if(dom){const sr=(spec?.wavelength??dom.wavelength)===850,txMin=spec?.txMin??(sr?-7.3:-8.2),txMax=spec?.txMax??(sr?-1:.5);
  const lanes=(dom.lanes??[{tx:dom.tx,rx:dom.rx,bias:dom.bias}]).map((l,i)=>({lane:i+1,txBiasMa:l.bias,txPowerDbm:l.tx,rxPowerDbm:l.rx}));
  out.dom={supported:true,temperature:rd(dom.temp,'°C',75,70,0,-5),voltage:rd(dom.volt,'V',3.63,3.46,3.13,2.97),lanes,
   txPower:rd(dom.tx,'dBm',txMax+2,txMax,txMin,txMin-2),rxPower:rd(dom.rx,'dBm',dom.highWarn+1,dom.highWarn,dom.lowWarn,dom.lowAlarm),
   bias:rd(dom.bias,'mA',sr?13:90,sr?12:85,sr?4:15,sr?3:10)};}
 return out;
}

/** The adapter used when the engine's portDetail is not available: same shape, from portStat and the interface config. */
export function portDetailFallback(b:Board,rt:NetRuntime|undefined,d:Device,p:string,stat=portStat(b,d,p)):PortDetail{
 const cfg=cfgOf(d,p),errDis=/err-disabled/i.test(stat.reason);
 const oper:Oper=stat.state==='up'?'up':stat.state==='disabled'?'disabled':stat.state==='notconnect'?'notconnect':stat.state==='off'?'off':errDis?'err-disabled':'down';
 const max=portMaxRate(d,p),cop=portMedium(d,p)==='copper';
 const prof=d.kind==='switch'?portProfile(d,p):undefined;
 const stp=rt&&d.kind==='switch'?(()=>{try{return rt.stp(b).ports.filter(x=>x.device===d.id&&x.port===p);}catch{return [];}})():[];
 const ps=cfg.portSecurity?(()=>{const r=(()=>{try{return (rt as unknown as {portSecurity?:(b:Board,id:string)=>{port:string;current:number;violations:number;errDisabled:boolean}[]})?.portSecurity?.(b,d.id).find(x=>x.port===p);}catch{return undefined;}})();
  return {enabled:true,status:r?.errDisabled?'Secure-shutdown':stat.state==='up'?'Secure-up':'Secure-down',mode:cfg.portSecurity!.violation,max:cfg.portSecurity!.max,current:r?.current??Math.min(cfg.portSecurity!.max,stat.macs.length),sticky:Boolean(cfg.portSecurity!.sticky),violations:r?.violations??0};})():undefined;
 const sum=stat.poe?poeSummary(b,d):undefined;
 const cls=stat.poe?.cls??0,clsW=[15.4,4,7,15.4,30,45,60,75,90][cls]??15.4;
 const fd=stat.neighbor?at(b,stat.neighbor.device):undefined;
 const both=(x?:Device)=>x&&/cisco/i.test(panelSpec(x).brand);
 const caps=(x:Device)=>x.kind==='switch'?['Bridge',...((x.net as {ipRouting?:boolean}|undefined)?.ipRouting?['Router']:[])]:x.kind==='router'||x.kind==='firewall'?['Router']:x.kind==='ap'?['WLAN Access Point']:x.kind==='phone'?['Telephone']:['Station Only'];
 const ip=cfg.ip&&cfg.mask?[{ip:cfg.ip,prefix:maskLen(cfg.mask)}]:undefined;
 const mgmtIp=fd?Object.values(fd.net?.ifaces??{}).map(x=>(x as IfaceCfg).ip).find(Boolean)??((fd as {ip?:string}).ip):undefined;
 const rate=stat.counters,load=(bps:number)=>Math.round(Math.min(255,stat.speed?bps/(stat.speed*1e6)*255:0));
 const up=stat.state==='up',g=max/1000;
 return {device:d.id,port:p,name:portDisplayName(d,p,'long'),shortName:portDisplayName(d,p),description:cfg.description,
  status:{admin:d.disabled.includes(p)?'down':'up',oper,lineProtocol:up?'up':'down',reason:stat.reason,...(errDis?{errDisabled:{cause:/bpdu/i.test(stat.reason)?'bpduguard':/udld/i.test(stat.reason)?'udld':/flap/i.test(stat.reason)?'link-flap':/security/i.test(stat.reason)?'psecure-violation':'err-disable'}}:{})},
  hw:{type:cop?(max>=10000?'Ten Gigabit Ethernet (mGig)':max>=2500?'Multigigabit Ethernet':'Gigabit Ethernet'):g>=100?`${g >= 400 ? 'FourHundred' : g >= 200 ? 'TwoHundred' : 'Hundred'} Gigabit Ethernet`:g>=40?'Forty Gigabit Ethernet':g>=25?'Twenty Five Gigabit Ethernet':g>=10?'Ten Gigabit Ethernet':'Gigabit Ethernet',mac:stat.mac,bia:stat.mac,mtu:cfg.mtu??stat.mtu,bandwidthKbit:(stat.speed||max)*1000,delayUsec:max>=10000?10:10},
  phy:{media:mediaType(d,p,stat),connector:stat.connector,configured:{speed:cfg.speed&&cfg.speed!=='auto'?rateLabel(Number(cfg.speed)):'auto',duplex:cfg.duplex??'auto'},
   negotiated:{speed:up?rateLabel(stat.speed):'—',duplex:up?stat.duplex:'—',autoneg:cop?'on':g>=10?'off':'on',...(/Link up at/.test(stat.reason)?{detail:stat.reason}:{})},
   mdix:cop?'auto':'n/a',...(cop&&up?{mdixOper:'on' as const}:{}),
   ...(stat.speed>=25000||(!up&&g>=25)?{fec:{mode:cfg.fec&&cfg.fec!=='auto'?cfg.fec.toUpperCase():g>=100||stat.speed>=100000?'RS-FEC (CL91)':'RS-FEC (CL108)',configured:cfg.fec??'auto',reason:'IEEE default for 25G and faster'}}:{}),
   ...(/\/\d$/.test(portDisplayName(d,p,'cli'))||/:\d$/.test(portDisplayName(d,p,'cli'))?{breakout:'breakout lane'}:{}),
   ...(stat.cable?{cable:{id:stat.cable.id,type:stat.cable.type??stat.cable.media,lengthM:stat.lengthM}}:{})},
  transceiver:transceiverOf(d,p,stat),
  ...(prof?{switching:{mode:prof.mode==='access'?(cfg.voiceVlan?'static access (voice)':'static access'):'trunk',accessVlan:prof.mode==='access'?prof.vlan:undefined,voiceVlan:cfg.voiceVlan,native:prof.mode==='trunk'?cfg.nativeVlan??1:undefined,allowed:prof.mode==='trunk'?prof.allowed.join(','):undefined,
   ...(cfg.channelGroup?{channel:{id:cfg.channelGroup.id,protocol:cfg.channelGroup.mode==='active'||cfg.channelGroup.mode==='passive'?'LACP':cfg.channelGroup.mode==='on'?'static':'PAgP',state:up?'bundled (P)':'down (D)'}}:{})}}:{}),
  ...(prof?{stp:{mode:stpModeOf(d) /* the engine's mode rule (net/stpMode) */,portfast:Boolean(cfg.portfast),bpduguard:Boolean(cfg.bpduguard),rootguard:cfg.guard==='root',loopguard:cfg.guard==='loop',
   perVlan:stp.map(x=>({vlan:x.vlan,role:x.role,state:x.state,cost:x.cost,priority:128,portId:x.portId??'128.1',type:'P2p'}))}}:{}),
  ...(ps?{portSecurity:ps}:{}),
  ...(stat.poe?{poe:{capable:true,admin:cfg.poeMaxW?'static':'auto',oper:stat.poe.status==='delivering'?'on':stat.poe.status==='none'?'off':stat.poe.status,device:stat.poe.device||undefined,cls:stat.poe.cls||undefined,
   allocatedW:stat.poe.status==='delivering'?Math.min(stat.poe.max,clsW):0,consumedW:stat.poe.watts,maxW:stat.poe.max,standard:stat.poe.max>30?'802.3bt':'802.3at',switchBudget:{totalW:sum?.budget??0,usedW:sum?.used??0,remainingW:Math.round(((sum?.budget??0)-(sum?.used??0))*10)/10}}}:{}),
  ...(stat.neighbor&&fd?{neighbor:{protocol:both(d)&&both(fd)?'CDP' as const:'LLDP' as const,deviceId:fd.name,systemName:fd.name,platform:stat.neighbor.model,capabilities:caps(fd),portId:portDisplayName(fd,stat.neighbor.port,'cli'),portDescription:cfgOf(fd,stat.neighbor.port).description,mgmtIp,nativeVlan:undefined,duplex:'full',ttlS:120}}:{}),
  counters:{inputRateBps:rate.inRate,inputPps:Math.round(rate.inRate/8/400),outputRateBps:rate.outRate,outputPps:Math.round(rate.outRate/8/400),load:{tx:load(rate.outRate),rx:load(rate.inRate)},inPackets:rate.inPkts,inBytes:rate.inBytes,outPackets:rate.outPkts,outBytes:rate.outBytes,
   broadcasts:Math.round(rate.inPkts*.02),multicasts:Math.round(rate.inPkts*.05),runts:0,giants:0,throttles:0,inErrors:rate.inErr+rate.crc,crc:rate.crc,frame:0,overrun:0,ignored:0,outErrors:0,collisions:0,lateCollisions:0,deferred:0,lostCarrier:0,noCarrier:0,babbles:0,
   inDrops:0,outDrops:rate.drops,unknownProto:0,resets:stat.flaps,lastInput:up?'00:00:00':'never',lastOutput:up?'00:00:00':'never',lastClearing:'never'},
  flaps:{count:stat.flaps,lastChange:stat.lastChange},
  macs:stat.macs.map(m=>({mac:m.mac,vlan:m.vlan,type:'DYNAMIC'})),...(ip?{ipv4:ip}:{})};
}

const HIST=new Map<string,{t:number;inBps:number;outBps:number}[]>();
function sample(key:string,inBps:number,outBps:number){const h=HIST.get(key)??[];const t=Date.now();if(!h.length||t-h[h.length-1].t>=1000){h.push({t,inBps,outBps});while(h.length>60)h.shift();HIST.set(key,h);}return h;}

/** LEDs of one front-panel port, from the vendor LED tables (same logic the faceplate uses, so card and chassis agree). */
export function portLeds(d:Device,p:string,stat:PortStat):PortLed[]{
 const sp=panelSpec(d),fam=familyOfBrand(sp.brand),st=stat.state,loc=(d as {hw?:{locatePort?:string}}).hw?.locatePort===p;
 const link:LedPattern=loc?{colour:'blue',hz:2,meaning:'Locator: blinking blue'}:portLinkLed(fam,sp.model,st,{speed:stat.speed,util:stat.counters.util,reason:stat.reason});
 const out:PortLed[]=[{name:singlePortLed(sp.model)?'Port LED (STAT mode)':'Link / activity',pattern:link,hex:LED_HEX[link.colour]}];
 if(stat.poe&&!singlePortLed(sp.model)){const pl=poeLed(stat.poe.status==='faulty'?'fault':stat.poe.status);out.push({name:'PoE',pattern:pl,hex:LED_HEX[pl.colour]});}
 return out;
}

/** Everything the port card shows for one port. */
export function portView(b:Board,rt:NetRuntime|undefined,d:Device,p:string):PortView{
 const stat=portStat(b,d,p);
 let det:PortDetail|undefined;
 const r=rt as RtWithDetail|undefined;
 if(r?.portDetail){try{const raw=(r.portDetail as unknown as (b:Board,dev:string,port:string)=>EnginePortDetail|undefined)(b,d.id,p);det=raw?portDetailForView(raw) as PortDetail:undefined;}catch{det=undefined;}} /* engine type (src/net/portDetail.ts) → card display shape */
 det??=portDetailFallback(b,rt,d,p,stat);
 {const t=transceiverOf(d,p,stat);
  // the hardware layer owns the module label: vendor PN per brand/optic/rate (the engine supplies the live DOM)
  if(!det.transceiver){if(t)det={...det,transceiver:t};}
  else if(det.transceiver.present&&t?.present)det={...det,transceiver:{...det.transceiver,...(t.line?{line:t.line}:{}),...(t.coding?{coding:t.coding}:{}),...(t.connector?{connector:t.connector,formFactor:t.formFactor,powerW:t.powerW,fec:t.fec,...(t.breakout?{breakout:t.breakout}:{})}:{}),vendor:t.vendor,pn:t.pn,type:det.transceiver.type||t.type,reachM:det.transceiver.reachM??t.reachM,wavelengthNm:det.transceiver.wavelengthNm??t.wavelengthNm}};}
 // v41: firewall HA ports (PA-3200 HSCI / HA1-x, FortiGate ha) are HA control/data links, not switchports: no VLAN / STP rows; show the HA role
 {const sn=portDisplayName(d,p,'short');const ha=/^HSCI\b/.test(sn)?'HA2 / HA3 data link (HSCI, 10G SFP+ DAC to the HA peer)':/^HA1/.test(sn)?'HA1 control link (heartbeats + config sync to the HA peer)':/^ha\d?$/i.test(sn)&&d.kind==='firewall'?'HA heartbeat link':undefined;
  if(ha){const {switching:_s,stp:_t,...rest}=det as PortDetail&{switching?:unknown;stp?:unknown};void _s;void _t;det={...rest,ha:{role:ha}} as PortDetail;}}
 const svc=/^(Pwr|Out|Con|Usb)\d/.test(p),data=ports(d).includes(p)&&!svc,cli=d.kind==='switch'||d.kind==='router'||d.kind==='firewall';
 const cop=portMedium(d,p)==='copper';
 return {...det,stat,leds:portLeds(d,p,stat),history:sample(`${d.id}|${p}`,det.counters.inputRateBps,det.counters.outputRateBps).slice(),
  actions:{shut:data&&cli&&!d.disabled.includes(p),noShut:data&&cli&&d.disabled.includes(p),setVlan:d.kind==='switch'&&data,cableTest:data&&cop&&Boolean(cableAt(b,{device:d.id,port:p})),locate:data,cli:cli&&data},
  maxRateMbps:portMaxRate(d,p),cliName:portDisplayName(d,p,'cli'),longName:portDisplayName(d,p,'long'),modelLabel:deviceModelLabel(d),
  ...(panelSpec(d).jacks.some(j=>j.combo===p)?{combo:true}:{})};
}
/** Status chip text + tone, as the vendor CLI words it (`show interfaces status`). */
export function statusChip(v:Pick<PortDetail,'status'>):{text:string;tone:'up'|'down'|'idle'|'off'|'err'}{
 const o=v.status.oper;
 return o==='up'?{text:'connected',tone:'up'}:o==='notconnect'?{text:'notconnect',tone:'idle'}:o==='disabled'?{text:'disabled',tone:'off'}:o==='err-disabled'?{text:'err-disabled',tone:'err'}:o==='off'?{text:'no power',tone:'off'}:{text:'down',tone:'down'};
}
