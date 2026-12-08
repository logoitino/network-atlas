/* Per-port detail (v40): everything a real switch prints about one interface — `show interfaces`, `… transceiver detail`,
   `show power inline`, `show spanning-tree interface … detail`, `show port-security interface`, CDP/LLDP neighbor detail —
   as one typed object the hover card and the CLI both render. Built on the engine (topology context, physical-layer
   analysis, PoE plan, STP, runtime state) and the board (cable, optics, length, grade, dirty ends). Deterministic: values
   that real gear measures (DOM, counters, serial numbers) come from the topology plus a stable hash of ids.
   Teaching-grade values, modelled on vendor datasheets / SFF-8472 / IEEE 802.3 — not certified thresholds. */
import type {Board,Device,Cable} from '../board.ts';
import {at,ports,portMedium} from '../board.ts';
import {portStat,portMaxRate,poePort,poeBudget,macFor,hash,setOuiResolver,defaultMtu,channelLengthM} from '../portTelemetry.ts';
import {traceRun} from '../tools/instruments/common.ts';
import {portDisplayName} from '../portNames.ts';
import {portProfile} from '../switching.ts';
import {portOptic,deviceOnline} from '../hardware.ts';
import {physicalPortForSlot} from '../physicalPorts.ts';
import {cableAt,opposite} from '../builderGuide.ts';
import {patchPartner} from '../panels.ts';
import {deviceModelLabel} from '../references.ts';
import {copperCategory,advertised} from '../linkRate.ts';
import {QSFP_OPTICS,SFP_OPTICS,isQsfpOptic,isSfpOptic,cableFibre} from '../optics.ts';
import {isRouterDev,buildCtx,ifName,shortIf,isL2Port,nativeOf,voiceOf,vlanDatabase,stpStateOf,portfastOn,bpduGuardOn,isHostDev,hostAddressOf,portsWithLanes,type Ctx} from './topology.ts';
import {limitsOf,poeBudgetNow} from './limits.ts';
import {flavorOf} from '../cli/common.ts';
import {v6Of,v6Configured} from './ipv6.ts';
import {maskLen} from './ip.ts';
import type {NetRuntime} from './types.ts';

// ------------------------------------------------------------------ API
export type Reading={value:number;unit:'C'|'V'|'mA'|'dBm';highAlarm:number;highWarn:number;lowWarn:number;lowAlarm:number;flag:'++'|'+'|''|'-'|'--'};
export type ErrDisableCause='psecure-violation'|'bpduguard'|'link-flap'|'udld'|'storm-control'|'loopback'|'dhcp-rate-limit'|'arp-inspection';
export type PortDetail={
 device:string;port:string;name:string;shortName:string;description?:string;
 status:{admin:'up'|'down';oper:'up'|'down'|'notconnect'|'err-disabled'|'disabled'|'off';lineProtocol:'up'|'down';reason:string;
  errDisabled?:{cause:ErrDisableCause;since:string;recovery?:{enabled:boolean;intervalS:number;remainingS?:number}}};
 hw:{type:string;mac:string;bia:string;mtu:number;bandwidthKbit:number;delayUsec:number};
 phy:{media:string;connector:string;configured:{speed:'auto'|number;duplex:'auto'|'full'|'half'};
  negotiated:{speed:number;duplex:'full'|'half'|'—';autoneg:'on'|'off'|'failed';detail:string};
  capabilities:{local:number[];peer?:number[];/** IOS `show interfaces capabilities`: Type, Speed list, Duplex list */labels:{type:string;speed:string;duplex:string}};mdix:'on'|'off'|'auto';mdixOper?:'on'|'off';
  fec:{mode:'off'|'rs'|'fc'|'rs544';configured:'auto'|'off'|'rs'|'fc';reason:string;correctedCw?:number;uncorrectedCw?:number};
  breakout?:{mode:string;lanes:number;thisLane?:number;parent?:string};
  /** lengthM = the run's single truth (channelLengthM: through patch panels to the far active jack); segmentsM per cable; permanentLinkM = the fixed panel-to-panel/outlet cable when the run crosses panels */
  cable?:{id:string;type:string;lengthM:number;segmentsM?:number[];permanentLinkM?:number;grade?:string;dirtyEnds:number;damaged?:boolean;viaPanels:string[]}};
 transceiver?:{present:boolean;type:string;vendor:string;pn:string;sn:string;rev:string;wavelengthNm?:number;reachM?:number;
  dom?:{supported:boolean;temperature:Reading;voltage:Reading;lanes:{lane:number;txBiasMa:Reading;txPowerDbm:Reading;rxPowerDbm:Reading}[]}};
 switching?:{mode:'access'|'trunk'|'routed'|'dynamic'|'private';accessVlan?:number;voiceVlan?:number;native?:number;allowed?:number[];active?:number[];pruned?:number[];channel?:{id:number;protocol:'LACP'|'PAgP'|'on';state:string;partner?:string}};
 stp?:{mode:string;portfast:boolean;bpduguard:boolean;bpdufilter:boolean;rootguard:boolean;loopguard:boolean;
  perVlan:{vlan:number;instance?:number;role:'root'|'designated'|'alternate'|'backup'|'disabled';state:'forwarding'|'blocking'|'learning'|'listening'|'disabled';cost:number;priority:number;portId:string;type:'P2p'|'Shr'|'Edge'|'P2p Edge';/** BPDUs since the link came up (hello 2 s): designated ports send, root/alternate ports receive */bpdu:{sent:number;received:number}}[]};
 portSecurity?:{enabled:boolean;status:'Secure-up'|'Secure-down'|'Secure-shutdown';mode:'shutdown'|'restrict'|'protect';max:number;current:number;sticky:boolean;violations:number;lastSource?:string};
 poe?:{capable:boolean;admin:'auto'|'static'|'never';oper:'on'|'off'|'faulty'|'power-deny';device?:string;cls?:number;allocatedW:number;consumedW:number;maxW:number;
  standard:'802.3af'|'802.3at'|'802.3bt Type 3'|'802.3bt Type 4'|'UPOE'|'UPOE+';switchBudget:{totalW:number;usedW:number;remainingW:number}};
 neighbor?:{protocol:'CDP'|'LLDP';deviceId:string;platform:string;capabilities:string[];portId:string;portDescription?:string;mgmtIp?:string;nativeVlan?:number;duplex?:string;version?:string;ttlS:number;systemName:string;vlanName?:string;poe?:{cls:number;requestedW:number}};
 counters:{inputRateBps:number;inputPps:number;outputRateBps:number;outputPps:number;load:{tx:number;rx:number};
  inPackets:number;inBytes:number;outPackets:number;outBytes:number;broadcasts:number;multicasts:number;
  runts:number;giants:number;throttles:number;inErrors:number;crc:number;frame:number;overrun:number;ignored:number;
  outErrors:number;collisions:number;lateCollisions:number;deferred:number;lostCarrier:number;noCarrier:number;babbles:number;
  inDrops:number;outDrops:number;unknownProto:number;resets:number;lastInput:string;lastOutput:string;lastClearing:string};
 flaps:{count:number;lastChange:string;lastFlapAgo?:string};
 macs:{mac:string;vlan:number;type:'dynamic'|'static'|'secure'}[];
 ipv4?:{ip:string;prefix:number}[];ipv6?:string[]};

// ------------------------------------------------------------------ tables
/** Vendor OUIs for burned-in addresses (public IEEE registry assignments). */
const OUI:Record<string,string>={cisco:'00:2a:6a',arista:'28:99:3a',juniper:'3c:61:04',aruba:'88:3a:30',fortinet:'00:09:0f',paloalto:'00:1b:17',dell:'f8:bc:12',ubiquiti:'74:83:c2',meraki:'0c:8d:db',nvidia:'04:3f:72',meta:'b4:db:91',intel:'a4:bf:01',hp:'00:17:a4',apple:'f0:18:98',generic:'00:50:56'};
function vendorOf(d:Device):keyof typeof OUI{const m=String(d.reference??d.modelKey??'').toLowerCase(),f=String(flavorOf(d));
 if(/^(c9|c8|c1|isr|asr|n9k|nexus|cw9|cp-|catalyst|ie-|fpr|ftd|asa|ncs)/.test(m)||f==='ios'||f==='nxos'||f==='ftd'||f==='asa')return 'cisco';
 if(f==='eos'||/arista|^dcs-|^7\d{3}/.test(m))return 'arista';if(f==='junos'||/^(ex|qfx|mx|srx)/.test(m))return 'juniper';if(f==='aoscx'||f==='aruba'||/^(cx|ap-|aruba)/.test(m))return 'aruba';
 if(/fortigate|^fg|^fs-|^fap/.test(m)||f==='fortios')return 'fortinet';if(/^pa-/.test(m)||f==='panos')return 'paloalto';if(/^ms\d|^mx\d|^mr\d|meraki/.test(m))return 'meraki';
 if(/^(u[67]|usw|udm|ucg|unifi)/.test(m)||f==='unifi')return 'ubiquiti';if(/^sn\d|spectrum|nvue|cumulus/.test(m)||f==='nvue'||f==='cumulus')return 'nvidia';if(/wedge|minipack|backpack/.test(m)||f==='fboss')return 'meta';
 if(/^r\d{3}|optiplex|precision|poweredge|latitude/.test(m))return 'dell';if(d.kind==='server'||d.kind==='workstation')return 'intel';return 'generic';}
/** Burned-in address: the vendor OUI + the stable per-port low 24 bits the engine already uses. */
export function burnedInMac(d:Device,port:string):string{const low=macFor(d.id,port).split(':').slice(3).join(':');return `${OUI[vendorOf(d)]}:${low}`;}
setOuiResolver(d=>d.kind==='patch'||d.kind==='power'?undefined:OUI[vendorOf(d)]);

const RATE_NAME:Record<number,string>={10:'Ethernet',100:'Fast Ethernet',1000:'Gigabit Ethernet',2500:'Two Point Five Gigabit Ethernet',5000:'Five Gigabit Ethernet',10000:'Ten Gigabit Ethernet',25000:'Twenty Five Gigabit Ethernet',40000:'Forty Gigabit Ethernet',50000:'Fifty Gigabit Ethernet',100000:'Hundred Gigabit Ethernet',200000:'Two Hundred Gigabit Ethernet',400000:'Four Hundred Gigabit Ethernet',800000:'Eight Hundred Gigabit Ethernet'};
const COPPER_MEDIA=(max:number)=>max>=10000?'100/1000/2.5G/5G/10GBaseTX':max>=5000?'100/1000/2.5G/5GBaseTX':max>=2500?'100/1000/2.5GBaseTX':max>=1000?'10/100/1000BaseTX':'10/100BaseTX';
const QSFP_MEDIA:Record<string,string>={'CWDM4':'QSFP-100G-CWDM4','CWDM4-2K':'QSFP-100G-CWDM4-2K','SR4':'QSFP-100G-SR4','PSM4':'QSFP-100G-PSM4','LR4':'QSFP-100G-LR4','DR1':'QSFP-100G-DR','FR1':'QSFP-100G-FR','ER4L':'QSFP-100G-ER4L','ZR4':'QSFP-100G-ZR4',
 'BIDI40':'QSFP-40G-SR-BD','BIDI100':'QSFP-100G-SR1.2','SR4-40':'QSFP-40G-SR4','LR4-40':'QSFP-40G-LR4','FR4-200':'QSFP-200G-FR4','FR4-400':'QDD-400G-FR4','DR4-400':'QDD-400G-DR4','SR8-400':'QDD-400G-SR8','LR4-400':'QDD-400G-LR4','ZR-400':'QDD-400G-ZR','2xDR4-800':'OSFP-800G-2xDR4','2xSR4-800':'OSFP-800G-2xSR4'};
const SFP_MEDIA=(o:string,rateG:number):string=>{const r=rateG>=25?'25G':rateG>=10?'10G':'1G';
 switch(o){case 'SR':return r==='1G'?'1000BaseSX SFP':`SFP-${r}Base-SR`;case 'LR':return r==='1G'?'1000BaseLX SFP':`SFP-${r}Base-LR`;case 'LX':return '1000BaseLX SFP';case 'ZX':return '1000BaseZX SFP';case 'ER':return 'SFP-10GBase-ER';case 'ZR':return 'SFP-10GBase-ZR';
  case 'T1G':return '1000BaseT SFP';case 'T10G':return 'SFP-10GBase-T';case 'BX25-U':return 'SFP-25GBase-BX10-U';case 'BX25-D':return 'SFP-25GBase-BX10-D';case 'CWDM10':return 'SFP-10G-CWDM';case 'CWDM25':return 'SFP-25G-CWDM';case 'DWDM10T':return 'SFP-10G-DWDM-T';case 'DWDM25T':return 'SFP-25G-DWDM-T';
  case 'GPON-OLT':return 'GPON-OLT-SFP-B+';case 'GPON-ONT':return 'GPON-ONT-SFP-B+';default:return `SFP-${r}-${o}`;}};
const dacMedia=(rateG:number,lenM:number,aoc:boolean)=>{const L=Math.max(1,Math.min(aoc?30:7,Math.round(lenM)));if(rateG>=400)return `QDD-400G-${aoc?'AOC':'CU'}${L}M`;if(rateG>=100)return `QSFP-100G-${aoc?'AOC':'CU'}${L}M`;if(rateG>=40)return `QSFP-H40G-${aoc?'AOC':'CU'}${L}M`;if(rateG>=25)return `SFP-H25G-${aoc?'AOC':'CU'}${L}M`;return `SFP-H10GB-${aoc?'ACU':'CU'}${L}M`;};
const CLASS_PSE_W=[15.4,4,7,15.4,30,45,60,75,90];
/** product ID as CDP / show inventory print it ("C9300-48P", "C8300-2N2S-4T2X", "CP-8841") */
const pidOf=(d:Device)=>{const m=String(d.reference??d.modelKey??d.kind);const l=deviceModelLabel(d).split(' · ')[0];const pid=/(C\d{4}[\w-]*|CP-\d+|CW\d+\w*|N9K-[\w-]+|ISR\d+[\w/-]*)/i.exec(l)?.[1];return (pid??m).toUpperCase();};
const reading=(value:number,unit:Reading['unit'],t:{ha:number;hw:number;lw:number;la:number}):Reading=>({value:Math.round(value*100)/100,unit,highAlarm:t.ha,highWarn:t.hw,lowWarn:t.lw,lowAlarm:t.la,flag:value>=t.ha?'++':value>=t.hw?'+':value<=t.la?'--':value<=t.lw?'-':''});
const ago=(s:number)=>{s=Math.max(0,Math.round(s));const h=Math.floor(s/3600),m=Math.floor(s%3600/60),x=s%60;return h>=24?`${Math.floor(h/24)}d${h%24}h`:`${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}:${String(x).padStart(2,'0')}`;};

// ------------------------------------------------------------------ implementation
export function portDetail(b:Board,rt:NetRuntime|undefined,devId:string,port:string):PortDetail|undefined{
 const d=at(b,devId);if(!d)return undefined;const c:Ctx=buildCtx(b);const st=portStat(b,d,port);const cfg=(d.net?.ifaces?.[port]??{}) as Record<string,unknown>&{speed?:string;duplex?:string;mdix?:string;fec?:string;description?:string;mtu?:number;portSecurity?:{max?:number;violation?:string;sticky?:boolean;macs?:string[]}};
 const seed=`${d.id}:${port}`,name=ifName(d,port),pe=c.peer.get(d.id+'|'+port),far=pe?.peer,fd=far?.dev;
 const ph=physicalPortForSlot(d,port),connector=ph?.connector??st.connector,max=portMaxRate(d,port);
 const issues=c.phys.filter(x=>(x.device===d.id&&x.port===port)||(x.peer===d.id&&far&&x.port===far.port&&x.device===fd?.id));
 // --- status / err-disable
 const admin=d.disabled.includes(port)?'down':'up';const k=d.id+'|'+port;
 type Sec={port:string;max:number;current:number;violations:number;errDisabled:boolean;lastMac?:string};
 const sec=((rt as unknown as {portSecurity?:(b:Board,id:string)=>Sec[]}|undefined)?.portSecurity?.(b,d.id))?.find(x=>x.port===shortIf(name));
 let ed:PortDetail['status']['errDisabled'];
 if(c.errDisabled.has(k))ed={cause:'bpduguard',since:'00:00:05'};else if(sec?.errDisabled)ed={cause:'psecure-violation',since:'00:00:03'};
 else if(issues.some(x=>x.kind==='flap'&&(d.net?.errdisable as {linkFlap?:boolean}|undefined)?.linkFlap))ed={cause:'link-flap',since:'00:00:30'};
 if(ed){const rc=(d.net?.errdisable as {recovery?:{causes?:string[];interval?:number}}|undefined)?.recovery;const on=!!rc&&(!rc.causes||rc.causes.includes(ed.cause)||rc.causes.includes('all'));const iv=rc?.interval??300;
  ed={...ed,recovery:{enabled:on,intervalS:iv,...(on?{remainingS:iv-(hash(seed+'ed')%Math.max(1,iv))}:{})}};}
 const oper:PortDetail['status']['oper']=ed?'err-disabled':st.state==='disabled'?'disabled':st.state==='off'?'off':st.state==='notconnect'?'notconnect':st.state==='up'?'up':'down';
 const reason=ed?`err-disabled (${ed.cause})${ed.recovery?.enabled?`, recovery in ${ed.recovery.remainingS} s`:', no errdisable recovery configured'}`:st.reason;
 // --- negotiation
 const optic=portMedium(d,port)==='fiber'&&d.kind!=='patch'?(st.cable||d.optics?.[port]?portOptic(d,port):undefined):undefined;
 const fixed=(s?:string)=>s&&s!=='auto'?Number(s):undefined;const fcfg=(far&&fd?(fd.net?.ifaces?.[far.port]??{}):{}) as {speed?:string;duplex?:string;fec?:string};
 const myFix=fixed(cfg.speed),peerFix=fixed(fcfg.speed);const isCopper=connector==='RJ45'&&!optic;
 const dupIssue=issues.find(x=>x.kind==='duplex');const halfHere=!!dupIssue&&dupIssue.device===d.id;
 let autoneg:'on'|'off'|'failed'=isCopper?(myFix&&cfg.duplex&&cfg.duplex!=='auto'?'off':'on'):(max<=1000?'on':'off');let ndetail='';
 /* a hard-set speed wins on its own end; the auto end parallel-detects the peer's fixed speed (copper) */
 const nspeed=st.state!=='up'?0:isCopper?Math.min(st.speed||max,myFix??peerFix??(st.speed||max)):st.speed;let ndup:'full'|'half'|'—'=st.state==='up'?(halfHere||(cfg.duplex==='half')?'half':'full'):'—';
 if(st.state==='up'&&isCopper){
  if(autoneg==='on'&&peerFix&&fcfg.duplex&&fcfg.duplex!=='auto'){autoneg='failed';ndup='half';ndetail=`auto-negotiation failed: ${fd!.name} is hard-set to ${peerFix} Mb/s ${fcfg.duplex} duplex, so this port parallel-detected ${peerFix} Mb/s and must assume half duplex`;}
  else if(autoneg==='off')ndetail=`hard-set to ${myFix} Mb/s ${cfg.duplex} duplex (no negotiation)`;
  else if(nspeed<max)ndetail=`negotiated ${nspeed>=1000?nspeed/1000+' Gb/s':nspeed+' Mb/s'}: ${st.reason.replace(/^Link up\.?\s*/,'')||`${fd?.name??'the peer'} or the cable supports no more`}`;
  else ndetail=`auto-negotiated ${nspeed>=1000?nspeed/1000+' Gb/s':nspeed+' Mb/s'} full duplex`;}
 else if(st.state==='up')ndetail=optic?`${optic} optic: fixed ${nspeed>=1000?nspeed/1000+'G':nspeed+'M'} (optics do not negotiate speed)`:`${nspeed} Mb/s`;
 else ndetail=st.reason;
 if(halfHere&&!ndetail.includes('half'))ndetail+=' — duplex mismatch: this end runs half duplex';
 const capsOf=(dv:Device,p:string)=>{const m=portMaxRate(dv,p),o=portMedium(dv,p)==='fiber'?portOptic(dv,p):undefined;if(o){const sp=isSfpOptic(o)?(SFP_OPTICS[o] as {rates?:readonly number[]}).rates:undefined;return sp?[...sp].map(x=>x*1000).sort((a,b)=>b-a):[m];}const a=advertised(m);return m<=1000?[...a,10]:a;}; /* 1G copper PHYs still advertise 10BASE-T */
 // --- media / transceiver
 const cb=st.cable as Cable|undefined,lenM=st.lengthM??0,ctype=String(cb?.type??'');
 const dac=/dac|twinax|aec/i.test(ctype)&&!!optic||/^DAC/.test(String(optic??'')),aoc=/aoc/i.test(ctype);
 const rateG=(nspeed||max)/1000;
 let media=isCopper?(vendorOf(d)==='cisco'?COPPER_MEDIA(max):max>=10000?'10GBASE-T':max>=5000?'5GBASE-T':max>=2500?'2.5GBASE-T':max>=1000?'1000BASE-T':'100BASE-TX'):'Not Present';
 if(dac||aoc)media=dacMedia(rateG,lenM,aoc);else if(optic&&isQsfpOptic(optic))media=QSFP_MEDIA[optic]??`QSFP-${QSFP_OPTICS[optic].rate}G-${optic}`;else if(optic&&isSfpOptic(optic))media=SFP_MEDIA(optic,rateG);else if(optic)media=String(optic);
 if(connector==='SmartSerial')media='Smart Serial';
 /* non-Cisco gear prints IEEE PMD names (Arista / Juniper / NVIDIA / Dell `show interfaces status` Type) */
 if(vendorOf(d)!=='cisco'&&media!=='Not Present'&&!isCopper){const ieee=(o:string,r:number)=>{const S:Record<string,string>={SR:`${r>=25?'25':r>=10?'10':'1000'}GBASE-${r>=10?'SR':'SX'}`.replace('1000GBASE','1000BASE'),LR:`${r>=25?'25':r>=10?'10':'1000'}GBASE-${r>=10?'LR':'LX'}`.replace('1000GBASE','1000BASE'),LX:'1000BASE-LX',ZX:'1000BASE-ZX',ER:'10GBASE-ER',ZR:'10GBASE-ZR',T1G:'1000BASE-T',T10G:'10GBASE-T',
  CWDM4:'100GBASE-CWDM4','CWDM4-2K':'100GBASE-CWDM4',SR4:'100GBASE-SR4',PSM4:'100GBASE-PSM4',LR4:'100GBASE-LR4',DR1:'100GBASE-DR',FR1:'100GBASE-FR',ER4L:'100GBASE-ER4',ZR4:'100GBASE-ZR4',BIDI40:'40GBASE-SRBD',BIDI100:'100GBASE-SRBD','SR4-40':'40GBASE-SR4','LR4-40':'40GBASE-LR4','FR4-200':'200GBASE-FR4','FR4-400':'400GBASE-FR4','DR4-400':'400GBASE-DR4','SR8-400':'400GBASE-SR8','LR4-400':'400GBASE-LR4','ZR-400':'400GBASE-ZR','2xDR4-800':'800GBASE-2xDR4','2xSR4-800':'800GBASE-2xSR4','BX25-U':'25GBASE-BX10-U','BX25-D':'25GBASE-BX10-D'};const tw=/^(\d)x(\w+?)-(\d+)$/.exec(o),gn=/^(\w+?)-(\d+)$/.exec(o);return S[o]??(tw?`${tw[3]}GBASE-${tw[1]}x${tw[2]}`:gn?`${gn[2]}GBASE-${gn[1]}`:undefined);};
  if(dac||aoc){const r=rateG;media=r>=400?`400GBASE-${aoc?'AOC':'CR8'}`:r>=100?`100GBASE-${aoc?'AR4':'CR4'}`:r>=40?`40GBASE-${aoc?'AR4':'CR4'}`:r>=25?`25GBASE-${aoc?'AR':'CR'}`:`10GBASE-${aoc?'AR':'CR'}`;}
  else if(optic){const m=ieee(String(optic),rateG);if(m)media=m;}}
 const vend=vendorOf(d),hsn=(s:string)=>(hash(seed+s)>>>0).toString(36).toUpperCase().padStart(7,'0').slice(0,7);
 let transceiver:PortDetail['transceiver'];
 if(optic||(!isCopper&&portMedium(d,port)==='fiber')){
  if(!optic)transceiver={present:false,type:'Not Present',vendor:'',pn:'',sn:'',rev:''};
  else{const spec=(isQsfpOptic(optic)?QSFP_OPTICS[optic]:isSfpOptic(optic)?SFP_OPTICS[optic]:undefined) as {wavelength?:number;reachByFibre?:Record<string,number>;txMin?:number;txMax?:number;rxSens?:number}|undefined;
   const ovend=vend==='cisco'?['CISCO-FINISAR','CISCO-AVAGO','CISCO-INNOLIGHT'][hash(seed)%3]:vend==='arista'?'Arista Networks':vend==='juniper'?'JUNIPER-FINISAR':vend==='nvidia'?'Mellanox':['FINISAR CORP.','AVAGO','INNOLIGHT'][hash(seed)%3];
   const pn=dac||aoc?media:OPTIC_PID?OPTIC_PID(deviceModelLabel(d),String(optic),rateG):fallbackPid(vend,String(optic),media); /* the module label's vendor PID (hardware layer: GLC-TE, SFP-10G-SR, QSFP-100G-CWDM4-S …) */
   const noDom=dac||aoc||optic==='T1G';const dom=st.dom;
   transceiver={present:true,type:media,vendor:dac?'CISCO-AMPHENOL':ovend,pn,sn:(vend==='cisco'?'FNS':'XC')+hsn('sn'),rev:['A','B','01','02'][hash(seed+'rev')%4],...(spec?.wavelength?{wavelengthNm:spec.wavelength}:{}),
    ...(spec?.reachByFibre?{reachM:Math.max(...Object.values(spec.reachByFibre))}:{})};
   if(noDom)transceiver.dom={supported:false,temperature:reading(0,'C',{ha:75,hw:70,lw:0,la:-5}),voltage:reading(0,'V',{ha:3.63,hw:3.46,lw:3.13,la:2.97}),lanes:[]};
   else if(dom){const sm=(spec?.wavelength??850)>1000;const txT={ha:Math.round(((spec?.txMax??0)+2)*10)/10,hw:spec?.txMax??0,lw:spec?.txMin??-8,la:Math.round(((spec?.txMin??-8)-2)*10)/10};
    const rxT={ha:Math.round((dom.highWarn+2)*10)/10,hw:dom.highWarn,lw:dom.lowWarn,la:dom.lowAlarm};const biasT=sm?{ha:100,hw:90,lw:10,la:5}:{ha:13,hw:12,lw:3,la:2};
    const lanes=(dom.lanes??[{tx:dom.tx,rx:dom.rx,bias:dom.bias}]).map((x,i)=>({lane:i+1,txBiasMa:reading(x.bias,'mA',biasT),txPowerDbm:reading(x.tx,'dBm',txT),rxPowerDbm:reading(x.rx,'dBm',rxT)}));
    transceiver.dom={supported:true,temperature:reading(dom.temp,'C',{ha:75,hw:70,lw:0,la:-5}),voltage:reading(dom.volt,'V',{ha:3.63,hw:3.46,lw:3.13,la:2.97}),lanes};}}}
 // --- FEC
 const fcf=(cfg.fec as string|undefined)??'auto';const cfgFec:PortDetail['phy']['fec']['configured']=fcf==='none'||fcf==='off'?'off':fcf==='rs'?'rs':fcf==='fc'?'fc':'auto';
 let fec:PortDetail['phy']['fec']['mode']='off',fecWhy='';
 if(cfgFec!=='auto'){fec=cfgFec;fecWhy=`configured fec ${cfgFec==='rs'?'cl91 (RS-FEC)':cfgFec==='fc'?'cl74 (FC-FEC)':'off'}`;}
 else if(rateG>=200&&!isCopper){fec='rs544';fecWhy=`${rateG}G PAM4 always runs RS(544,514) "KP4" FEC (IEEE 802.3 cl119)`;}
 else if(rateG>=25&&!isCopper){if(optic&&/LR4|ER4|ZR4/.test(String(optic))&&rateG===100){fec='off';fecWhy='100GBASE-LR4 needs no FEC (off by default)';}else if(dac&&lenM<=2&&rateG===25){fec='fc';fecWhy='short 25G DAC (CA-N): BASE-R / FC-FEC (cl74) is enough';}else{fec='rs';fecWhy=`${rateG}G ${optic??'link'}: RS(528,514) FEC (cl${rateG===25?108:91}) is mandatory for this PMD`;}}
 else fecWhy=rateG>=10?'10G and slower: no FEC':'no FEC on this media';
 const fecIssue=issues.find(x=>x.kind==='fec');const corr=st.state==='up'&&fec!=='off'?((st.dom?.status==='low'?50000:300)+hash(seed+'fec')%400)*Math.max(1,Math.round(rateG/25)):undefined;
 // --- cable
 const viaPanels:string[]=[];if(cb){let cur={device:d.id,port};for(let i=0;i<6;i++){const cc=cableAt(b,cur);if(!cc)break;const o=opposite(cc,cur),od=at(b,o.device);if(!od||od.kind!=='patch')break;viaPanels.push(od.name);const pp=patchPartner(o.port);if(!pp)break;cur={device:od.id,port:pp};}}
 const dirty=cb?[cb.a,cb.b].filter(e=>(at(b,e.device) as Device&{hw?:{dirty?:Record<string,boolean>}}|undefined)?.hw?.dirty?.[e.port]).length:0;
 const grade=cb?(copperCategory(cb.type,cb.media)??cableFibre(cb.type)):undefined;
 // --- breakout
 const bm=/^(\w+)\/(\d)$/.exec(port);let breakout:PortDetail['phy']['breakout'];if(bm){const lanes=portsWithLanes(b,d).filter(x=>x.startsWith(bm[1]+'/')).length||4;breakout={mode:`${lanes}x${Math.max(1,Math.round(nspeed||max)/1000)}G`,lanes,thisLane:Number(bm[2]),parent:ifName(d,bm[1])};}
 // --- switching / STP
 let switching:PortDetail['switching'],stp:PortDetail['stp'];
 if(d.kind==='switch'&&isL2Port(d,port)){const pr=portProfile(d,port);const db=vlanDatabase(d);
  const ch=c.channels.find(x=>x.dev===d.id&&x.members.some(m=>m.port===port));const chm=ch?.members.find(m=>m.port===port);
  const chan=ch?{channel:{id:ch.id,protocol:(ch.protocol==='none'?'on':ch.protocol) as 'LACP'|'PAgP'|'on',state:chm?.state==='P'?'bundled (P)':chm?.state==='I'?'stand-alone (I)':chm?.state==='s'?'suspended (s)':chm?.state==='H'?'hot-standby (H)':'down (D)',...(ch.peer?{partner:at(b,ch.peer)?.name??ch.peer}:{})}}:{};
  if(pr.mode==='access'){const vv=voiceOf(d,port);switching={mode:'access',accessVlan:pr.vlan,...(vv?{voiceVlan:vv}:{}),...chan};}
  else{const allowed=[...pr.allowed].sort((x,y)=>x-y);const active=allowed.filter(v=>db.has(v));const pruned=active.filter(v=>{const s=stpStateOf(c,d,port,v);return !!s&&s.state!=='forwarding';});
   switching={mode:'trunk',native:nativeOf(d,port),allowed,active,pruned,...chan};}
  const rows=c.stpRes.ports.filter(x=>x.device===d.id&&x.port===port).sort((x,y)=>x.vlan-y.vlan);const pf=portfastOn(d,port);
  const ic=(d.net?.ifaces?.[port]??{}) as {rootguard?:boolean;loopguard?:boolean;bpdufilter?:boolean;guard?:string};
  stp={mode:(d.net?.stp as {mode?:string}|undefined)?.mode??(String(flavorOf(d))==='ios'?'rapid-pvst':'pvst'),portfast:pf,bpduguard:bpduGuardOn(d,port),bpdufilter:!!ic.bpdufilter,rootguard:!!ic.rootguard||ic.guard==='root',loopguard:!!ic.loopguard||ic.guard==='loop',
   perVlan:rows.map(r=>({bpdu:(()=>{if(st.state!=='up')return {sent:0,received:0};const age=Math.max(2,cb?.createdAt?(Date.now()-cb.createdAt)/1000:3600);const n=Math.floor(age/2),toSw=!!fd&&fd.kind==='switch';
    return r.role==='designated'?{sent:n,received:toSw?2:0}:r.role==='root'||r.role==='alternate'?{sent:2,received:n}:{sent:0,received:0};})(),vlan:r.vlan,role:r.role,state:r.state,cost:r.cost,priority:128,portId:r.portId??`128.${ports(d).indexOf(port)+1}`,type:(pf?(st.duplex==='half'?'Edge':'P2p Edge'):st.duplex==='half'?'Shr':'P2p') as 'P2p'|'Shr'|'Edge'|'P2p Edge'}))};}
 else if(c.ifs.get(d.id)?.some(i=>i.port===port&&i.ip))switching={mode:'routed'};
 // --- port security
 let portSecurity:PortDetail['portSecurity'];const psc=cfg.portSecurity;
 if(psc){const max0=psc.max??1;portSecurity={enabled:true,status:ed?.cause==='psecure-violation'?'Secure-shutdown':st.state==='up'?'Secure-up':'Secure-down',mode:(psc.violation==='restrict'||psc.violation==='protect'?psc.violation:'shutdown'),max:sec?.max??max0,current:sec?.current??Math.min(max0,st.macs.length||(st.state==='up'&&fd?1:0)),sticky:!!psc.sticky,violations:sec?.violations??0,...(sec?.lastMac?{lastSource:sec.lastMac}:{})};}
 // --- PoE
 let poe:PortDetail['poe'];const pbud=poeBudget(d);const pse=limitsOf(d).poe??(pbud?{standard:(/48hx|48uxm|uxm|48u\b|mgig|-bt|upoe/i.test(String(d.modelKey))?'bt':'at') as 'af'|'at'|'bt',budgetW:pbud}:undefined);
 if(pse&&poePort(d,port)){const grant=c.poe.find(g=>g.switch===d.id&&g.port===port);const pcfg=(cfg.poe??{}) as {mode?:string;max?:number}|string;const adminP=(typeof pcfg==='string'?pcfg:pcfg.mode)==='never'?'never':typeof pcfg==='object'&&pcfg.max?'static':'auto';
  const need=fd?limitsOf(fd).poeNeed:undefined;const cls=need?need.cls??(need.standard==='bt'?(need.watts>51?8:6):need.standard==='at'?4:need.watts<=3.84?1:need.watts<=6.49?2:3):st.poe?.cls;
  const total=poeBudgetNow(d)??pse.budgetW;const used=Math.round(c.poe.filter(g=>g.switch===d.id).reduce((t,g)=>t+(g.grant==='none'?0:g.watts),0)*10)/10;
  const allocated=grant&&grant.grant!=='none'&&cls!==undefined?Math.min(CLASS_PSE_W[cls]??grant.watts,typeof pcfg==='object'&&pcfg.max?pcfg.max:99):0;
  const consumed=grant&&grant.grant!=='none'?Math.round((grant.watts+((st.lengthM??2)/100)*0.05*grant.watts)*10)/10:0;
  const std=pse.standard==='bt'?(String(d.modelKey).includes('48hx')||String(d.modelKey).includes('c9300')?'UPOE+':'802.3bt Type 4'):pse.standard==='at'?'802.3at':'802.3af';
  poe={capable:true,admin:adminP,oper:adminP==='never'?'off':!grant?'off':grant.grant==='none'?'power-deny':grant.cycling?'faulty':'on',...(fd&&grant?{device:deviceModelLabel(fd)}:{}),...(cls!==undefined&&grant?{cls}:{}),allocatedW:allocated,consumedW:consumed,
   maxW:typeof pcfg==='object'&&pcfg.max?pcfg.max:pse.standard==='bt'?90:pse.standard==='at'?30:15.4,standard:std as NonNullable<PortDetail['poe']>['standard'],switchBudget:{totalW:total,usedW:used,remainingW:Math.round((total-used)*10)/10}};}
 // --- neighbor (CDP between Cisco boxes, else LLDP)
 let neighbor:PortDetail['neighbor'];
 if(st.neighbor&&fd&&far&&deviceOnline(fd)&&st.state==='up'&&!isHostDev(fd)||(st.neighbor&&fd&&(fd.kind==='phone'||fd.kind==='ap'))){const cdp=vendorOf(d)==='cisco'&&vendorOf(fd!)==='cisco';const F=fd!;const fp=far!.port;
  const caps=cdpCapabilities(F,cdp);
  /* the management address CDP/LLDP advertises: the address on the facing interface, else the box's first SVI / loopback */
  const fIfs=c.ifs.get(F.id)??[];const mg=fIfs.find(i=>i.port===fp&&i.ip&&!i.vip)?.ip??fIfs.find(i=>i.ip&&i.up&&!i.vip&&(i.kind==='svi'||i.kind==='phys'||i.kind==='nic'))?.ip??fIfs.find(i=>i.ip&&i.kind==='loop')?.ip??hostAddressOf(F).ip;
  let ver:string|undefined;try{const {runningImage}=await0();const im=runningImage(F) as {version?:string;train?:string}|undefined;ver=im?.version?`${cdp?'Cisco IOS XE Software, ':''}Version ${im.version}`:undefined;}catch{ver=undefined;}
  const fpr=F.kind==='switch'&&isL2Port(F,fp)?portProfile(F,fp):undefined;const need=limitsOf(F).poeNeed;
  neighbor={protocol:cdp?'CDP':'LLDP',deviceId:cdp&&(F.net as {domain?:string}|undefined)?.domain?`${F.name}.${(F.net as {domain?:string}).domain}`:F.name,platform:cdp?`cisco ${pidOf(F)}`:deviceModelLabel(F).split(' · ')[0],capabilities:caps,portId:ifName(F,fp),
   ...((F.net?.ifaces?.[fp] as {description?:string}|undefined)?.description?{portDescription:(F.net!.ifaces![fp] as {description?:string}).description}:{}),...(mg?{mgmtIp:mg}:{}),
   ...(fpr?{nativeVlan:fpr.mode==='access'?fpr.vlan:nativeOf(F,fp)}:{}),duplex:ndup==='—'?undefined:ndup,...(ver?{version:ver}:{}),ttlS:cdp?120+hash(seed+'ttl')%60:90+hash(seed+'ttl')%30,systemName:F.name,
   ...(fpr?.mode==='access'?{vlanName:(F.net?.vlans?.[String(fpr.vlan)])??`VLAN${String(fpr.vlan).padStart(4,'0')}`}:{}),...(need?{poe:{cls:need.cls??(need.watts<=6.49?2:need.watts<=13?3:4),requestedW:need.watts}}:{})};}
 // --- counters
 const pps=(bps:number)=>bps>0?Math.max(1,Math.round(bps/8/512)):0;const cn={...st.counters};
 let runts=0,lateCol=0,coll=0,crc=cn.crc,giants=0;
 if(dupIssue&&st.state==='up'){const k2=1+hash(seed+'dx')%40;if(halfHere){lateCol=120*k2;coll=900*k2;}else{crc+=300*k2;runts=150*k2;}}
 for(const x of issues)if((x.kind==='copper'||x.kind==='optical')&&x.crcPerMin)crc+=x.crcPerMin*(3+hash(seed+x.kind)%20);
 if(fecIssue)crc+=5000+hash(seed+'fecx')%5000;
 const myMtu=defaultMtu(d,port);if(fd&&far){const peerMtu=defaultMtu(fd,far.port);if(peerMtu>myMtu&&st.state==='up')giants=hash(seed+'gi')%30;}
 const up=st.state==='up';const LC=LIVE?.(b,d,port);const clr=LC?.cleared;
 if(LC){cn.inRate=LC.inBps;cn.outRate=LC.outBps;cn.inPkts=LC.inPkts;cn.outPkts=LC.outPkts;cn.inBytes=LC.inBytes;cn.outBytes=LC.outBytes;}
 const errScale=clr?Math.min(1,(Date.now()-clr)/3_600_000):1; /* `clear counters`: error counters restart too */if(errScale<1){crc=Math.round(crc*errScale);runts=Math.round(runts*errScale);lateCol=Math.round(lateCol*errScale);coll=Math.round(coll*errScale);giants=Math.round(giants*errScale);}
 const counters:PortDetail['counters']={inputRateBps:cn.inRate,inputPps:pps(cn.inRate),outputRateBps:cn.outRate,outputPps:pps(cn.outRate),load:{tx:Math.max(1,Math.round(cn.util*255/100)),rx:Math.max(1,Math.round((cn.inRate/((nspeed||1)*1e6))*255))},
  inPackets:cn.inPkts,inBytes:cn.inBytes,outPackets:cn.outPkts,outBytes:cn.outBytes,broadcasts:LC?LC.bcast:Math.round(cn.inPkts*0.02),multicasts:LC?LC.mcast:Math.round(cn.inPkts*0.05),
  runts,giants,throttles:0,inErrors:crc+runts+giants,crc,frame:dupIssue&&!halfHere?Math.round(crc/3):0,overrun:0,ignored:0,
  outErrors:lateCol,collisions:coll,lateCollisions:lateCol,deferred:halfHere?Math.round(coll/4):0,lostCarrier:0,noCarrier:0,babbles:0,
  inDrops:cn.drops,outDrops:Math.round(cn.util>95?cn.outPkts*0.001:0),unknownProto:0,resets:issues.filter(x=>x.kind==='flap').length,
  lastInput:up?(LC?.lastInS!==undefined?ago(LC.lastInS):'00:00:00'):'never',lastOutput:up?(cn.outRate>0?'00:00:00':'00:00:01'):'never',lastClearing:clr?ago((Date.now()-clr)/1000):'never'};
 // --- flaps
 const fl=issues.filter(x=>x.kind==='flap').length;const flaps:PortDetail['flaps']={count:fl?3+hash(seed+'fl')%12:st.flaps,lastChange:st.lastChange,...(fl?{lastFlapAgo:ago(20+hash(seed+'fa')%300)}:{})};
 // --- MACs / addresses
 const live=rt?.macTable?.(b,d.id)?.filter(m=>m.port===port||m.port===shortIf(name)||m.port===name);
 const macs:PortDetail['macs']=live?.length?live.map(m=>({mac:m.mac,vlan:m.vlan,type:m.type})):st.macs.map(m=>({mac:m.mac,vlan:m.vlan,type:psc?'secure':'dynamic'}));
 const v4=(c.ifs.get(d.id)??[]).filter(i=>i.port===port&&(i.kind==='phys'||i.kind==='nic')&&i.ip&&i.mask&&!i.vip).map(i=>({ip:i.ip!,prefix:maskLen(i.mask!)}));
 let v6:string[]=[];if(v6Configured(b)){try{const m=v6Of(c);v6=(m.ifs.get(d.id)??[]).filter(x=>x.l3.port===port).flatMap(x=>x.addrs.filter(a=>a.state==='PREFERRED').map(a=>`${a.addr}/${a.len}`));}catch{v6=[];}}
 const bia=burnedInMac(d,port);const hwType=connector==='SmartSerial'?'NIM-2T Serial':RATE_NAME[max]??`${max/1000} Gigabit Ethernet`;
 const f0=String(flavorOf(d));let shortName=portDisplayName(d,port);
 if(d.kind==='switch'||d.kind==='router'||d.kind==='firewall'){const n=name;shortName=f0==='nxos'?n.replace(/^Ethernet/,'Eth'):f0==='eos'?n.replace(/^Ethernet/,'Et').replace(/^Management/,'Ma'):f0==='junos'||f0==='nvue'||f0==='cumulus'||f0==='fboss'?n:n.replace(/^HundredGigE/,'Hu').replace(/^FortyGigabitEthernet/,'Fo').replace(/^TwentyFiveGigE/,'Twe').replace(/^TenGigabitEthernet/,'Te').replace(/^GigabitEthernet/,'Gi').replace(/^FastEthernet/,'Fa').replace(/^Serial/,'Se').replace(/^AppGigabitEthernet/,'Ap');}
 return {device:d.id,port,name,shortName,...(cfg.description?{description:String(cfg.description)}:{}),
  status:{admin,oper,lineProtocol:up&&!ed?'up':'down',reason,...(ed?{errDisabled:ed}:{})},
  hw:{type:hwType,mac:bia,bia,mtu:myMtu,bandwidthKbit:(up?nspeed:max)*1000,delayUsec:max>=1000?10:max>=100?100:1000},
  phy:{media,connector,configured:{speed:myFix??'auto',duplex:(cfg.duplex==='full'||cfg.duplex==='half')?cfg.duplex:'auto'},negotiated:{speed:up?nspeed:0,duplex:ndup,autoneg,detail:ndetail},
   capabilities:{local:capsOf(d,port),...(fd&&far?{peer:capsOf(fd,far.port)}:{}),labels:(()=>{const l=capsOf(d,port).sort((a,z)=>a-z);const sx=(n:number)=>n>=1000&&n%1000===0&&n>1000?`${n/1000}000`:String(n);
    return {type:media,speed:l.map(n=>n>=10000?`${n/1000}G`:n===2500?'2500':n===5000?'5000':String(n)).join(',')+(isCopper?',auto':''),duplex:isCopper&&l.some(n=>n<1000)?'half,full,auto':'full'};void sx;})()},mdix:isCopper?((cfg.mdix==='off'||cfg.mdix==='on')?cfg.mdix:'auto'):'off',...(isCopper&&up?{mdixOper:hash(seed+'mdix')%2?'on':'off'}:{}),
   fec:{mode:fec,configured:cfgFec,reason:fecIssue?`${fecWhy} — FEC mismatch with ${fd?.name}: ${fecIssue.detail}`:fecWhy,...(corr!==undefined?{correctedCw:corr,uncorrectedCw:fecIssue?2000+hash(seed+'unc')%3000:st.dom?.status==='low'?hash(seed+'unc')%40:0}:{})},
   ...(breakout?{breakout}:{}),...(cb?{cable:{id:cb.id,...(()=>{const r=traceRun(b,cb.id);return r&&r.segLengthM.length>1?{segmentsM:r.segLengthM.map(v=>Math.round(v*10)/10),permanentLinkM:Math.round(Math.max(...r.segLengthM)*10)/10}:{};})(),type:ctype||(cb.media==='fiber'?'fiber patch cord':cb.media==='copper'?'copper patch cord':String(cb.media??'cable')),lengthM:Math.round(lenM*10)/10,...(grade?{grade:String(grade)}:{}),dirtyEnds:dirty,...((cb as {damage?:unknown}).damage?{damaged:true}:{}),viaPanels}}:{})},
  ...(transceiver?{transceiver}:{}),...(switching?{switching}:{}),...(stp?{stp}:{}),...(portSecurity?{portSecurity}:{}),...(poe?{poe}:{}),...(neighbor?{neighbor}:{}),
  counters,flaps,macs,...(v4.length?{ipv4:v4}:{}),...(v6.length?{ipv6:v6}:{})};}
/* firmware lives in the CLI layer: loaded lazily so the engine does not import the CLI at module load */
let FW:{runningImage:(d:Device)=>unknown}|undefined;export function registerFirmware(f:{runningImage:(d:Device)=>unknown}){FW=f;}
function await0(){if(!FW)throw new Error('no firmware module');return FW;}
/** Adapter to the hover card's display shape (src/portView.ts, hardware): numbers formatted, VLAN lists compressed, DOM
    lanes as plain values plus top-level Readings. Keeps the engine type authoritative while the card renders strings. */
export function portDetailForView(d:PortDetail):unknown{
 const cz=(l?:number[])=>{if(!l?.length)return l&&'none';const s=[...l].sort((a,b)=>a-b),out:string[]=[];for(let i=0;i<s.length;){let j=i;while(j+1<s.length&&s[j+1]===s[j]+1)j++;out.push(j>i+1?`${s[i]}-${s[j]}`:j===i+1?`${s[i]},${s[j]}`:`${s[i]}`);i=j+1;}return out.join(',');};
 const sp=(n:number|'auto')=>n==='auto'?'auto':n>=1000?`${n/1000}G`:`${n}M`;
 const dom=d.transceiver?.dom;const l1=dom?.lanes[0];
 return {...d,phy:{...d.phy,configured:{speed:sp(d.phy.configured.speed),duplex:d.phy.configured.duplex},negotiated:{...d.phy.negotiated,speed:d.phy.negotiated.speed?sp(d.phy.negotiated.speed):'—'},
   capabilities:{local:d.phy.capabilities.local.map(sp),...(d.phy.capabilities.peer?{peer:d.phy.capabilities.peer.map(sp)}:{})},breakout:d.phy.breakout?`${d.phy.breakout.mode}${d.phy.breakout.thisLane?` lane ${d.phy.breakout.thisLane}`:''}`:undefined,
   cable:d.phy.cable?{...d.phy.cable,viaPanels:d.phy.cable.viaPanels.length}:undefined},
  transceiver:d.transceiver?{...d.transceiver,dom:dom?{...dom,lanes:dom.lanes.map(x=>({lane:x.lane,txBiasMa:x.txBiasMa.value,txPowerDbm:x.txPowerDbm.value,rxPowerDbm:x.rxPowerDbm.value})),...(l1?{txPower:l1.txPowerDbm,rxPower:l1.rxPowerDbm,bias:l1.txBiasMa}:{})}:undefined}:undefined,
  switching:d.switching?{...d.switching,allowed:cz(d.switching.allowed),active:cz(d.switching.active),pruned:cz(d.switching.pruned)}:undefined,
  stp:d.stp?{...d.stp,perVlan:d.stp.perVlan.map(x=>({...x,instance:x.instance!==undefined?String(x.instance):undefined}))}:undefined,
  neighbor:d.neighbor?{...d.neighbor,poe:d.neighbor.poe?`class ${d.neighbor.poe.cls}, ${d.neighbor.poe.requestedW} W`:undefined}:undefined,
  ipv6:d.ipv6?.map(x=>{const [a,l]=x.split('/');return {addr:a,len:Number(l)};})};}

/* The module label PID comes from the hardware layer (src/portView.ts opticPid, per vendor: GLC-TE, SFP-10G-SR, QSFP-100G-CWDM4-S…),
   which registers itself when the UI loads; Node tools without the UI use this built-in table. */
let OPTIC_PID:((brand:string,optic:string,rateG:number)=>string)|undefined;
export function registerOpticPid(f:(brand:string,optic:string,rateG:number)=>string){OPTIC_PID=f;}
function fallbackPid(v:string,o:string,media:string):string{if(v!=='cisco')return media;
 const T:Record<string,string>={T1G:'GLC-TE',T10G:'SFP-10G-T-X',LX:'GLC-LH-SMD',ZX:'GLC-ZX-SMD',SR:'SFP-10G-SR',LR:'SFP-10G-LR',ER:'SFP-10G-ER',ZR:'SFP-10G-ZR'};
 if(o==='SR'&&/25G/.test(media))return 'SFP-25G-SR-S';if(o==='LR'&&/25G/.test(media))return 'SFP-25G-LR-S';if((o==='SR'||o==='LR')&&/^1000Base/.test(media))return o==='SR'?'GLC-SX-MMD':'GLC-LH-SMD';
 return T[o]??(/^QSFP-100G-/.test(media)?`${media}-S`:media);}

/* `clear counters` lives in the CLI layer (src/cli/physical.ts liveCounters): it registers here so the card and the CLI agree */
type Live=(b:Board,d:Device,p:string)=>{inBps:number;outBps:number;inPkts:number;outPkts:number;inBytes:number;outBytes:number;bcast:number;mcast:number;lastInS?:number;cleared?:number};
let LIVE:Live|undefined;export function registerLiveCounters(f:Live){LIVE=f;}

/** TDR (cable diagnostics) reading of a copper port, derived from the run's single length truth with realistic ±1 m pair
    accuracy (deterministic per cable/pair). Both the card's Cable test and `show cable-diagnostics tdr` use it. */
export type TdrReading={status:'ok'|'open'|'short'|'not-connected'|'fiber'|'dac'|'unknown';lengthM:number;pairs:{pair:'A'|'B'|'C'|'D';pins:string;lengthM:number;status:'Normal'|'Open'|'Short'|'Not Completed'|'Impedance Mis'}[];note?:string};
export function tdrReading(b:Board,devId:string,port:string):TdrReading{const d=at(b,devId);const P:[TdrReading['pairs'][number]['pair'],string][]=[['A','1-2'],['B','3-6'],['C','4-5'],['D','7-8']];
 const cb=d?b.cables.find(c=>(c.a.device===devId&&c.a.port===port)||(c.b.device===devId&&c.b.port===port)):undefined;
 if(!d||!cb)return {status:'not-connected',lengthM:0,pairs:P.map(([pair,pins])=>({pair,pins,lengthM:0,status:'Open'}))};
 const L=channelLengthM(b,cb);if(!(cb.media==='copper'&&(!cb.type||cb.type.startsWith('cat'))))return {status:/dac|aec|twinax/i.test(String(cb.type))?'dac':'fiber',lengthM:Math.round(L*10)/10,pairs:[],note:'TDR is only supported on copper (RJ-45) ports'};
 const len=Math.max(1,Math.round(L));const acc=(i:number)=>Math.max(1,len+((hash(cb.id+'|tdr|'+i)%3)-1)); /* ±1 m */
 const fault=(cb as {fault?:'open'|'short'}).fault;
 if(fault==='short')return {status:'short',lengthM:len,pairs:P.map(([pair,pins],i)=>({pair,pins,lengthM:i===1?Math.max(1,Math.round(len*.4)):acc(i),status:i===1?'Short':'Normal'}))};
 if(fault==='open')return {status:'open',lengthM:len,pairs:P.map(([pair,pins])=>({pair,pins,lengthM:Math.max(1,Math.round(len*.6)),status:'Open'}))};
 if(len>100)return {status:'unknown',lengthM:len,pairs:P.map(([pair,pins],i)=>({pair,pins,lengthM:acc(i),status:'Impedance Mis'})),note:`channel ${len} m exceeds the 100 m limit`};
 return {status:'ok',lengthM:len,pairs:P.map(([pair,pins],i)=>({pair,pins,lengthM:acc(i),status:'Normal'}))};}

/** CDP / LLDP system capabilities a device advertises (CDP words; LLDP letters when cdp=false). The CLI's `show cdp neighbors`
    letters come from the same list (cdpCapabilityLetters), so the card and the CLI never disagree. */
export function cdpCapabilities(F:Device,cdp=true):string[]{return F.kind==='router'?(cdp?['Router','Switch','IGMP']:['R','B']):F.kind==='switch'?(isRouterDev(F)?(cdp?['Router','Switch','IGMP']:['B','R']):(cdp?['Switch','IGMP']:['B'])) /* a routing (L3) switch advertises Router too: CDP "R S I" */:F.kind==='phone'?(cdp?['Host','Phone','Two-port Mac Relay']:['T','B']):F.kind==='ap'?(cdp?['Trans-Bridge','Source-Route-Bridge','IGMP']:['W','B']):F.kind==='firewall'?(cdp?['Router']:['R']):(cdp?['Host']:['S']);}
const CAP_LETTER:Record<string,string>={Router:'R','Trans-Bridge':'T','Source-Route-Bridge':'B',Switch:'S',Host:'H',IGMP:'I',Repeater:'r',Phone:'P','Two-port Mac Relay':'M'};
export const cdpCapabilityLetters=(F:Device)=>cdpCapabilities(F,true).map(w=>CAP_LETTER[w]??w[0]).join(' ');
