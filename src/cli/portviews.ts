/* v40: one per-port object (engine src/net/portDetail.ts → PortDetail) rendered in each vendor's real format, so the CLI and the
   port hover card always agree. Pure functions: PortDetail in, console text out (golden-tested in tests/cli-v40-port.test.ts).
   IOS-XE first, then NX-OS / EOS / Junos equivalents. */
import {xcvrFactsByPn,type XcvrFacts} from './xcvrfacts.ts';

export type Reading={value:number;unit:'C'|'V'|'mA'|'dBm';highAlarm:number;highWarn:number;lowWarn:number;lowAlarm:number;flag:'++'|'+'|''|'-'|'--'};
export type PortDetail={
 device:string;port:string;name:string;shortName:string;description?:string;
 status:{admin:'up'|'down';oper:'up'|'down'|'notconnect'|'err-disabled'|'disabled'|'off';lineProtocol:'up'|'down';reason:string;
  errDisabled?:{cause:string;since:string;recovery?:{enabled:boolean;intervalS:number;remainingS?:number}}};
 hw:{type:string;mac:string;bia:string;mtu:number;bandwidthKbit:number;delayUsec:number};
 phy:{media:string;connector:string;configured:{speed:'auto'|number;duplex:'auto'|'full'|'half'};
  negotiated:{speed:number;duplex:'full'|'half'|'—';autoneg:'on'|'off'|'failed';detail:string};
  capabilities:{local:number[];peer?:number[]};mdix:'on'|'off'|'auto';mdixOper?:'on'|'off';
  fec:{mode:'off'|'rs'|'fc'|'rs544';configured:'auto'|'off'|'rs'|'fc';reason:string;correctedCw?:number;uncorrectedCw?:number};
  breakout?:{mode:string;lanes:number;thisLane?:number;parent?:string};
  cable?:{id:string;type:string;lengthM:number;grade?:string;dirtyEnds:number;damaged?:boolean;viaPanels:string[]}};
 transceiver?:{present:boolean;type:string;vendor:string;pn:string;sn:string;rev:string;wavelengthNm?:number;reachM?:number;
  dom?:{supported:boolean;temperature:Reading;voltage:Reading;lanes:{lane:number;txBiasMa:Reading;txPowerDbm:Reading;rxPowerDbm:Reading}[]}};
 switching?:{mode:'access'|'trunk'|'routed'|'dynamic'|'private';accessVlan?:number;voiceVlan?:number;native?:number;allowed?:number[];active?:number[];pruned?:number[];channel?:{id:number;protocol:'LACP'|'PAgP'|'on';state:string;partner?:string}};
 stp?:{mode:string;portfast:boolean;bpduguard:boolean;bpdufilter:boolean;rootguard:boolean;loopguard:boolean;
  perVlan:{vlan:number;instance?:number;role:'root'|'designated'|'alternate'|'backup'|'disabled';state:'forwarding'|'blocking'|'learning'|'listening'|'disabled';cost:number;priority:number;portId:string;type:string}[]};
 portSecurity?:{enabled:boolean;status:'Secure-up'|'Secure-down'|'Secure-shutdown';mode:'shutdown'|'restrict'|'protect';max:number;current:number;sticky:boolean;violations:number;lastSource?:string};
 poe?:{capable:boolean;admin:'auto'|'static'|'never';oper:'on'|'off'|'faulty'|'power-deny';device?:string;cls?:number;allocatedW:number;consumedW:number;maxW:number;standard:string;switchBudget:{totalW:number;usedW:number;remainingW:number}};
 neighbor?:{protocol:'CDP'|'LLDP';deviceId:string;platform:string;capabilities:string[];portId:string;portDescription?:string;mgmtIp?:string;nativeVlan?:number;duplex?:string;version?:string;ttlS:number;systemName:string;vlanName?:string;poe?:{cls:number;requestedW:number}};
 counters:{inputRateBps:number;inputPps:number;outputRateBps:number;outputPps:number;load:{tx:number;rx:number};
  inPackets:number;inBytes:number;outPackets:number;outBytes:number;broadcasts:number;multicasts:number;
  runts:number;giants:number;throttles:number;inErrors:number;crc:number;frame:number;overrun:number;ignored:number;
  outErrors:number;collisions:number;lateCollisions:number;deferred:number;lostCarrier:number;noCarrier:number;babbles:number;
  inDrops:number;outDrops:number;unknownProto:number;resets:number;lastInput:string;lastOutput:string;lastClearing:string};
 flaps:{count:number;lastChange:string;lastFlapAgo?:string};
 macs:{mac:string;vlan:number;type:'dynamic'|'static'|'secure'}[];
 ipv4?:{ip:string;prefix:number}[];ipv6?:string[];
};

const pad=(s:unknown,n:number)=>String(s).padEnd(n);const lpad=(s:unknown,n:number)=>String(s).padStart(n);
const ciscoMac=(m:string)=>{const h=m.toLowerCase().replace(/[^0-9a-f]/g,'');return h.length===12?`${h.slice(0,4)}.${h.slice(4,8)}.${h.slice(8)}`:m;};
const colonMac=(m:string)=>{const h=m.toLowerCase().replace(/[^0-9a-f]/g,'');return h.length===12?h.replace(/(..)(?=.)/g,'$1:'):m;};
const spdTxt=(mb:number)=>mb>=10000?`${mb/1000}Gb/s`:`${mb}Mb/s`; /* IOS: 1000Mb/s, 10Gb/s, 25Gb/s */
const isUp=(p:PortDetail)=>p.status.oper==='up';
/** IOS "(connected)" / "(notconnect)" / "(err-disabled)" / "(disabled)" suffix — switch ports only */
const iosLineSuffix=(p:PortDetail)=>p.status.oper==='up'?'connected':p.status.oper==='err-disabled'?'err-disabled':p.status.admin==='down'?'disabled':'notconnect';
const iosFirst=(p:PortDetail,switchPort:boolean)=>{const st=p.status.admin==='down'?'administratively down':isUp(p)?'up':'down';return `${p.name} is ${st}, line protocol is ${p.status.lineProtocol}${switchPort?` (${iosLineSuffix(p)})`:''} `;};

// ================================================================ IOS-XE
/** `show interfaces X` — the exact IOS-XE layout */
export function iosInterface(p:PortDetail,o:{switchPort:boolean}):string{const c=p.counters,ph=p.phy;
 const up=isUp(p);const dup=ph.configured.duplex!=='auto'?`${ph.configured.duplex==='half'?'Half':'Full'}-duplex`:up?`${ph.negotiated.duplex==='half'?'Half':'Full'}-duplex`:'Auto-duplex';
 const spd=ph.configured.speed!=='auto'?spdTxt(ph.configured.speed):up?spdTxt(ph.negotiated.speed):'Auto-speed';
 const L=[iosFirst(p,o.switchPort),`  Hardware is ${p.hw.type}, address is ${ciscoMac(p.hw.mac)} (bia ${ciscoMac(p.hw.bia)})`,...(p.description?[`  Description: ${p.description}`]:[]),
  ...(p.ipv4??[]).slice(0,1).map(a=>`  Internet address is ${a.ip}/${a.prefix}`),
  `  MTU ${p.hw.mtu} bytes, BW ${p.hw.bandwidthKbit} Kbit/sec, DLY ${p.hw.delayUsec} usec, `,`     reliability 255/255, txload ${c.load.tx}/255, rxload ${c.load.rx}/255`,
  '  Encapsulation ARPA, loopback not set','  Keepalive set (10 sec)',`  ${dup}, ${spd}, ${p.phy.breakout?`link type is force-up, `:''}media type is ${ph.media}`,...(p.phy.fec.mode!=='off'?[`  Fec is ${p.phy.fec.mode==='rs'?'cl91':p.phy.fec.mode==='fc'?'cl74':'cl119'}`]:[]),
  '  input flow-control is off, output flow-control is unsupported ','  ARP type: ARPA, ARP Timeout 04:00:00',
  `  Last input ${c.lastInput}, output ${c.lastOutput}, output hang never`,`  Last clearing of "show interface" counters ${c.lastClearing}`,
  `  Input queue: 0/2000/${c.inDrops}/0 (size/max/drops/flushes); Total output drops: ${c.outDrops}`,'  Queueing strategy: fifo','  Output queue: 0/40 (size/max)',
  `  5 minute input rate ${c.inputRateBps} bits/sec, ${c.inputPps} packets/sec`,`  5 minute output rate ${c.outputRateBps} bits/sec, ${c.outputPps} packets/sec`,
  `     ${c.inPackets} packets input, ${c.inBytes} bytes, 0 no buffer`,`     Received ${c.broadcasts} broadcasts (${c.multicasts} multicasts)`,
  `     ${c.runts} runts, ${c.giants} giants, ${c.throttles} throttles `,`     ${c.inErrors} input errors, ${c.crc} CRC, ${c.frame} frame, ${c.overrun} overrun, ${c.ignored} ignored`,
  `     0 watchdog, ${c.multicasts} multicast, 0 pause input`,'     0 input packets with dribble condition detected',
  `     ${c.outPackets} packets output, ${c.outBytes} bytes, 0 underruns`,'     Output 0 broadcasts (0 multicasts)',
  `     ${c.outErrors} output errors, ${c.collisions} collisions, ${c.resets} interface resets`,`     ${c.unknownProto} unknown protocol drops`,
  `     ${c.babbles} babbles, ${c.lateCollisions} late collision, ${c.deferred} deferred`,`     ${c.lostCarrier} lost carrier, ${c.noCarrier} no carrier, 0 pause output`,
  '     0 output buffer failures, 0 output buffers swapped out'];
 return L.join('\n');}

const iosStatusCol=(p:PortDetail)=>p.status.oper==='up'?'connected':p.status.oper==='err-disabled'?'err-disabled':p.status.admin==='down'?'disabled':'notconnect';
const iosVlanCol=(p:PortDetail)=>{const s=p.switching;if(!s||s.mode==='routed')return 'routed';if(s.mode==='trunk')return 'trunk';return String(s.accessVlan??1);};
const auto=(p:PortDetail)=>p.phy.negotiated.autoneg==='on'?'a-':'';
const iosDupCol=(p:PortDetail)=>p.phy.configured.duplex!=='auto'?p.phy.configured.duplex:isUp(p)?`${auto(p)}${p.phy.negotiated.duplex==='half'?'half':'full'}`:'auto';
const spdCol=(n:number)=>n>=10000?`${n/1000}G`:String(n);
const iosSpdCol=(p:PortDetail)=>p.phy.configured.speed!=='auto'?spdCol(p.phy.configured.speed):isUp(p)?`${auto(p)}${spdCol(p.phy.negotiated.speed)}`:'auto';
/** `show interfaces status` rows */
export function iosStatus(ps:PortDetail[]):string{return ['','Port         Name               Status       Vlan       Duplex  Speed Type ',
 ...ps.map(p=>`${pad(p.shortName,13)}${pad((p.description??'').slice(0,18),19)}${pad(iosStatusCol(p),13)}${pad(iosVlanCol(p),11)}${lpad(iosDupCol(p),6)} ${lpad(iosSpdCol(p),6)} ${p.transceiver&&!p.transceiver.present&&p.phy.connector!=='RJ45'?'Not Present':p.phy.media}`)].join('\n');}

/** `show interfaces counters errors` */
export function iosCountersErrors(ps:PortDetail[]):string{const w=(v:number,n=13)=>lpad(v,n);
 return ['','Port        Align-Err     FCS-Err    Xmit-Err     Rcv-Err  UnderSize  OutDiscards',...ps.map(p=>`${pad(p.shortName,12)}${w(p.counters.frame,9)}${w(p.counters.crc,12)}${w(p.counters.outErrors,12)}${w(p.counters.inErrors,12)}${w(p.counters.runts,11)}${w(p.counters.outDrops,13)}`),
  '','Port      Single-Col  Multi-Col   Late-Col  Excess-Col  Carri-Sen      Runts     Giants',...ps.map(p=>`${pad(p.shortName,10)}${w(p.counters.collisions,10)}${w(0,11)}${w(p.counters.lateCollisions,11)}${w(0,12)}${w(p.counters.lostCarrier,11)}${w(p.counters.runts,11)}${w(p.counters.giants,11)}`)].join('\n');}

/** `show interfaces X transceiver detail` — Cisco DOM tables with thresholds and ++/+/-/-- flags */
export function iosTransceiverDetail(ps:PortDetail[]):string{const rows=ps.filter(p=>p.transceiver?.present&&p.transceiver.dom?.supported);
 if(!rows.length)return ps.length===1?`% ${ps[0].name}: ${ps[0].transceiver?.present?'transceiver does not support DOM (digital optical monitoring)':'transceiver not present'}`:'% No transceivers with digital optical monitoring are present.';
 const noDom=ps.filter(p=>p.transceiver?.present&&!p.transceiver.dom?.supported);
 const f=(n:number,u?:string)=>n.toFixed(u==='V'?2:1);const val=(r:Reading)=>`  ${lpad(f(r.value,r.unit),6)} ${pad(r.flag,2)}`;
 const head=['ITU Channel not available (Wavelength not available),','Transceiver is internally calibrated.','mA: milliamperes, dBm: decibels (milliwatts), NA or N/A: not applicable.','++ : high alarm, +  : high warning, -  : low warning, -- : low alarm.','A2D readouts (if they differ), are reported in parentheses.','The threshold values are calibrated.',''];
 const table=(title:string,unit:string,pick:(p:PortDetail)=>{lane?:number;r:Reading}[])=>{const u=`(${unit})`,tu=unit==='milliamperes'?'(mA)':u;const lc=lanesAny?6:0;
  const opt=title.startsWith('Optical ');const t2=opt?title.slice(8):title;
  const L=[`${''.padEnd(11+lc)}${pad(opt?'Optical':'',26)}High Alarm  High Warn  Low Warn   Low Alarm`,`${''.padEnd(11+lc)}${pad(t2,26)}Threshold   Threshold  Threshold  Threshold`,`Port       ${lanesAny?pad('Lane',6):''}${pad(u,26)}${pad(tu,12)}${pad(tu,11)}${pad(tu,11)}${tu}`,`---------  ${lanesAny?'----  ':''}------------------------  ----------  ---------  ---------  ---------`];
  for(const p of rows)for(const x of pick(p))L.push(`${pad(p.shortName,11)}${lanesAny?pad(x.lane??'',6):''}${pad(val(x.r),26)}${lpad(f(x.r.highAlarm,x.r.unit),10)}${lpad(f(x.r.highWarn,x.r.unit),11)}${lpad(f(x.r.lowWarn,x.r.unit),11)}${lpad(f(x.r.lowAlarm,x.r.unit),11)}`);L.push('');return L;};
 const lanesAny=rows.some(p=>p.transceiver!.dom!.lanes.length>1);
 const lanes=(p:PortDetail)=>p.transceiver!.dom!.lanes;const multi=(p:PortDetail)=>lanes(p).length>1;
 return [...head,...table('Temperature','Celsius',p=>[{r:p.transceiver!.dom!.temperature}]),...table('Voltage','Volts',p=>[{r:p.transceiver!.dom!.voltage}]),
  ...table('Current','milliamperes',p=>lanes(p).map(l=>({lane:multi(p)?l.lane:undefined,r:l.txBiasMa}))),...table('Optical Transmit Power','dBm',p=>lanes(p).map(l=>({lane:multi(p)?l.lane:undefined,r:l.txPowerDbm}))),
  ...table('Optical Receive Power','dBm',p=>lanes(p).map(l=>({lane:multi(p)?l.lane:undefined,r:l.rxPowerDbm}))),...noDom.map(p=>`${p.shortName}: ${p.transceiver!.type} — DOM not supported (passive copper / no digital diagnostics)`)].join('\n').trimEnd();}

/** `show power inline [X] [detail]` */
export function iosPowerInline(ps:PortDetail[],detail:boolean,module='1'):string{const pp=ps.filter(p=>p.poe?.capable);if(!pp.length)return '% PoE is not supported on this interface';const b=pp[0].poe!.switchBudget;
 const w=(n:number)=>n.toFixed(1);const oper=(p:PortDetail)=>p.poe!.oper;
 if(detail)return pp.map(p=>{const x=p.poe!;return [` Interface: ${p.shortName}`,` Inline Power Mode: ${x.admin}`,` Operational status: ${oper(p)}`,` Device Detected: ${x.oper==='on'?'yes':'no'}`,` Device Type: ${x.device??'n/a'}`,` IEEE Class: ${x.cls??'n/a'}`,` Discovery mechanism used/configured: Ieee and Cisco`,` Police: off`,'',` Power Allocated `,` Admin Value: ${w(x.maxW)}`,` Power drawn from the source: ${w(x.allocatedW)}`,` Power available to the device: ${w(x.allocatedW)}`,'',` Actual consumption`,` Measured at the port: ${w(x.consumedW)}`,` Maximum Power drawn by the device since powered on: ${w(x.consumedW)}`,'',` Absent Counter: 0`,` Over Current Counter: 0`,` Short Current Counter: 0`,` Invalid Signature Counter: 0`,` Power Denied Counter: ${x.oper==='power-deny'?1:0}`,'',` Power Negotiation Used: ${x.standard.startsWith('802.3bt')?'IEEE 802.3bt':x.standard.startsWith('UPOE')?'UPOE':'IEEE 802.3at LLDP'}`].join('\n');}).join('\n\n');
 return [`Module   Available     Used     Remaining`,`          (Watts)     (Watts)    (Watts) `,`------   ---------   --------   ---------`,`${pad(module,9)}${lpad(w(b.totalW),9)}${lpad(w(b.usedW),11)}${lpad(w(b.remainingW),12)}`,
  'Interface Admin  Oper       Power   Device              Class Max','                           (Watts)                            ','--------- ------ ---------- ------- ------------------- ----- ----',
  ...pp.map(p=>{const x=p.poe!;return `${pad(p.shortName,10)}${pad(x.admin,7)}${pad(oper(p),11)}${lpad(w(x.consumedW),7)} ${pad((x.device??'n/a').slice(0,19),20)}${pad(x.cls??'n/a',6)}${lpad(w(x.maxW),4)}`;}),'',
  '--------- ------ ---------- ------- ------------------- ----- ----',`Totals:          ${lpad(pp.filter(p=>p.poe!.oper==='on').length,4)}    on      ${w(pp.reduce((a,p)=>a+p.poe!.consumedW,0))}`].join('\n');}

/** `show port-security interface X` */
export function iosPortSecurity(p:PortDetail):string{const s=p.portSecurity;if(!s?.enabled)return ['Port Security              : Disabled','Port Status                : Secure-down','Violation Mode             : Shutdown','Aging Time                 : 0 mins','Aging Type                 : Absolute','SecureStatic Address Aging : Disabled',`Maximum MAC Addresses      : 1`,'Total MAC Addresses        : 0','Configured MAC Addresses   : 0','Sticky MAC Addresses       : 0','Last Source Address:Vlan   : 0000.0000.0000:0','Security Violation Count   : 0'].join('\n');
 const vlan=p.switching?.accessVlan??1;return ['Port Security              : Enabled',`Port Status                : ${s.status}`,`Violation Mode             : ${s.mode[0].toUpperCase()+s.mode.slice(1)}`,'Aging Time                 : 0 mins','Aging Type                 : Absolute','SecureStatic Address Aging : Disabled',
  `Maximum MAC Addresses      : ${s.max}`,`Total MAC Addresses        : ${s.current}`,`Configured MAC Addresses   : ${p.macs.filter(m=>m.type==='static').length}`,`Sticky MAC Addresses       : ${s.sticky?s.current:0}`,`Last Source Address:Vlan   : ${s.lastSource?`${ciscoMac(s.lastSource)}:${vlan}`:'0000.0000.0000:0'}`,`Security Violation Count   : ${s.violations}`].join('\n');}

/** `show spanning-tree interface X detail` */
export function iosStpInterfaceDetail(p:PortDetail):string{const s=p.stp;if(!s||!s.perVlan.length)return `no spanning tree info available for ${p.name}`;
 return s.perVlan.map(v=>{const [prio,num]=v.portId.split('.');return [` Port ${num??v.portId} (${p.name}) of VLAN${String(v.vlan).padStart(4,'0')} is ${v.role} ${v.state} `,`   Port path cost ${v.cost}, Port priority ${prio??v.priority}, Port Identifier ${v.portId}.`,
  `   Number of transitions to forwarding state: ${v.state==='forwarding'?Math.max(1,p.flaps.count):0}`,`   Link type is ${/Shr/.test(v.type)?'shared':'point-to-point'} by default${s.portfast||/Edge/.test(v.type)?'\n   The port is in the portfast edge mode':''}`,
  ...(s.bpduguard?['   Bpdu guard is enabled']:[]),...(s.bpdufilter?['   Bpdu filter is enabled']:[]),...(s.rootguard?['   Root guard is enabled on the port']:[]),...(s.loopguard?['   Loop guard is enabled on the port']:[])].join('\n');}).join('\n\n');}

/** `show cdp neighbors detail` (all ports with a CDP neighbour) */
export function iosCdpDetail(ps:PortDetail[]):string{const ns=ps.filter(p=>p.neighbor?.protocol==='CDP');
 return ns.map(p=>{const n=p.neighbor!;return ['-------------------------',`Device ID: ${n.deviceId}`,'Entry address(es): ',...(n.mgmtIp?[`  IP address: ${n.mgmtIp}`]:[]),`Platform: ${n.platform},  Capabilities: ${n.capabilities.join(' ')} `,`Interface: ${p.name},  Port ID (outgoing port): ${n.portId}`,`Holdtime : ${n.ttlS} sec`,'',
  'Version :',n.version??'',`advertisement version: 2`,...(n.nativeVlan!==undefined?[`Native VLAN: ${n.nativeVlan}`]:[]),`Duplex: ${n.duplex??'full'}`,...(n.mgmtIp?['Management address(es): ',`  IP address: ${n.mgmtIp}`]:[]),...(n.poe?[`Power request levels are:${n.poe.requestedW*1000} 0 0 0 0 `]:[]),''].join('\n');}).join('\n')+`\n\nTotal cdp entries displayed : ${ns.length}`;}

/** `show lldp neighbors detail` */
export function iosLldpDetail(ps:PortDetail[]):string{const ns=ps.filter(p=>p.neighbor?.protocol==='LLDP');
 return ns.map(p=>{const n=p.neighbor!;return ['------------------------------------------------',`Local Intf: ${p.shortName}`,`Chassis id: ${n.deviceId}`,`Port id: ${n.portId}`,`Port Description: ${n.portDescription??n.portId}`,`System Name: ${n.systemName}`,'','System Description: ',n.version??n.platform,'',`Time remaining: ${n.ttlS} seconds`,`System Capabilities: ${n.capabilities.join(',')}`,`Enabled Capabilities: ${n.capabilities.join(',')}`,'Management Addresses:',...(n.mgmtIp?[`    IP: ${n.mgmtIp}`]:['    not advertised']),'Auto Negotiation - supported, enabled',...(n.vlanName?[`Vlan ID: ${n.nativeVlan??1}`]:[]),...(n.poe?['','Power requested: ',`    Class: ${n.poe.cls}  Power: ${n.poe.requestedW.toFixed(1)} W`]:[]),''].join('\n');}).join('\n')+`\n\nTotal entries displayed: ${ns.length}`;}

/** `show interfaces X capabilities` */
export function iosCapabilities(p:PortDetail,model:string):string{const sp=p.phy.capabilities.local;const sx=(n:number)=>n>=1000?`${n/1000}000`:String(n);
 return [p.name,`  Model:                 ${model}`,`  Type:                  ${p.phy.media}`,`  Speed:                 ${sp.map(sx).join(',')},auto`,`  Duplex:                ${sp.every(x=>x>=1000)?'full':'half,full'},auto`,`  Trunk encap. type:     802.1Q`,'  Trunk mode:            on,off,desirable,nonegotiate','  Channel:               yes','  Broadcast suppression: percentage(0-100)','  Flowcontrol:           rx-(off,on,desired),tx-(none)','  Fast Start:            yes','  QoS scheduling:        rx-(not configurable on per port basis),','                         tx-(2p6q3t)','  CoS rewrite:           yes','  ToS rewrite:           yes','  UDLD:                  yes','  Inline power:          '+(p.poe?.capable?`yes (${p.poe.standard})`:'no'),'  SPAN:                  source/destination','  PortSecure:            yes','  Dot1x:                 yes',`  Multiple Media Types:  ${p.phy.connector==='RJ45'?'no':'yes'}`,`  Mdix:                  ${p.phy.connector==='RJ45'?'yes':'no'}`,`  Fec:                   ${p.phy.capabilities.local.some(x=>x>=25000)?'auto,cl74,cl91,off':'no'}`].join('\n');}

const ERR_CAUSES=['arp-inspection','bpduguard','channel-misconfig','dhcp-rate-limit','dtp-flap','gbic-invalid','inline-power','l2ptguard','link-flap','loopback','mac-limit','pagp-flap','port-mode-failure','pppoe-ia-rate-limit','psecure-violation','psp','security-violation','sfp-config-mismatch','storm-control','udld','unicast-flood','vmps'];
/** `show errdisable recovery` — the configured timer causes + interfaces that recover at the next timeout */
export function iosErrdisableRecovery(enabled:string[],intervalS:number,ps:PortDetail[]):string{const due=ps.filter(p=>p.status.errDisabled&&(p.status.errDisabled.recovery?.enabled??enabled.includes(p.status.errDisabled.cause)));
 return ['ErrDisable Reason            Timer Status','-----------------            --------------',...ERR_CAUSES.map(c=>`${pad(c,29)}${enabled.includes(c)?'Enabled':'Disabled'}`),'',`Timer interval: ${intervalS} seconds`,'','Interfaces that will be enabled at the next timeout:','',
  ...(due.length?['Interface       Errdisable reason       Time left(sec)','---------       -----------------       --------------',...due.map(p=>`${pad(p.shortName,16)}${pad(p.status.errDisabled!.cause,24)}${lpad(p.status.errDisabled!.recovery?.remainingS??intervalS,14)}`)]:[])].join('\n');}

// ================================================================ NX-OS
/** AUDIT-2 A376: NX-OS 9000 "Hardware: <speeds> Ethernet" lists the port's supported rates in Mb/s
    (a Nexus 9000 100G capture prints "1000/10000/25000/40000/50000/100000") */
export function nxHwSpeeds(maxMb:number):string{const L=maxMb>=400000?[10000,25000,40000,50000,100000,200000,400000]:maxMb>=100000?[1000,10000,25000,40000,50000,100000]:maxMb>=40000?[1000,10000,40000]:maxMb>=25000?[1000,10000,25000]:maxMb>=10000?[1000,10000]:[100,1000];return L.join('/');}
export function nxInterface(p:PortDetail):string{const c=p.counters,up=isUp(p);const st=p.status.admin==='down'?'down (Administratively down)':up?'up':p.status.oper==='err-disabled'?`down (${p.status.errDisabled?.cause??'errDisabled'})`:'down (Link not connected)';
 const spd=up?p.phy.negotiated.speed:(p.phy.configured.speed==='auto'?0:p.phy.configured.speed);
 return [`${p.name} is ${st}`,`admin state is ${p.status.admin}, Dedicated Interface`,...(p.switching?.channel?[`  Belongs to Po${p.switching.channel.id}`]:[]),`  Hardware: ${nxHwSpeeds(Math.max(p.hw.bandwidthKbit/1000,...(p.phy.capabilities?.local??[])))} Ethernet, address: ${ciscoMac(p.hw.mac)} (bia ${ciscoMac(p.hw.bia)})` /* A376: NX-OS 9000 "Hardware: 40000/100000 Ethernet" */,...(p.description?[`  Description: ${p.description}`]:[]),...(p.ipv4??[]).slice(0,1).map(a=>`  Internet Address is ${a.ip}/${a.prefix}`),
  `  MTU ${p.hw.mtu} bytes, BW ${p.hw.bandwidthKbit} Kbit , DLY ${p.hw.delayUsec} usec`,`  reliability 255/255, txload ${c.load.tx}/255, rxload ${c.load.rx}/255`,'  Encapsulation ARPA, medium is broadcast',`  Port mode is ${p.switching?.mode==='trunk'?'trunk':p.switching?.mode==='routed'||!p.switching?'routed':'access'}`,
  `  ${up?'full':'auto'}-duplex, ${up?`${spd/1000} Gb/s`:'auto-speed'}, media type is ${p.phy.media}`,'  Beacon is turned off',`  Auto-Negotiation is turned ${p.phy.negotiated.autoneg==='on'?'on':'off'}  FEC mode is ${p.phy.fec.mode==='off'?'Auto':p.phy.fec.mode==='rs'?'rs-fec':p.phy.fec.mode==='fc'?'fc-fec':'rs-cons16'}`,
  '  Input flow-control is off, output flow-control is off','  Auto-mdix is turned off','  Rate mode is dedicated','  Switchport monitor is off','  EtherType is 0x8100','  EEE (efficient-ethernet) : n/a',`  Last link flapped ${p.flaps.lastFlapAgo??'never'}`,`  Last clearing of "show interface" counters ${c.lastClearing}`,`  ${c.resets} interface resets`,
  `  30 seconds input rate ${c.inputRateBps} bits/sec, ${c.inputPps} packets/sec`,`  30 seconds output rate ${c.outputRateBps} bits/sec, ${c.outputPps} packets/sec`,'  Load-Interval #2: 5 minute (300 seconds)',`    input rate ${c.inputRateBps} bps, ${c.inputPps} pps; output rate ${c.outputRateBps} bps, ${c.outputPps} pps`,
  '  RX',`    ${c.inPackets-c.broadcasts-c.multicasts} unicast packets  ${c.multicasts} multicast packets  ${c.broadcasts} broadcast packets`,`    ${c.inPackets} input packets  ${c.inBytes} bytes`,`    0 jumbo packets  0 storm suppression packets`,`    ${c.runts} runts  ${c.giants} giants  ${c.crc} CRC  0 no buffer`,`    ${c.inErrors} input error  0 short frame  ${c.overrun} overrun   0 underrun  ${c.ignored} ignored`,`    0 watchdog  0 bad etype drop  0 bad proto drop  0 if down drop`,`    0 input with dribble  ${c.inDrops} input discard`,'    0 Rx pause',
  '  TX',`    ${c.outPackets} unicast packets  0 multicast packets  0 broadcast packets`,`    ${c.outPackets} output packets  ${c.outBytes} bytes`,'    0 jumbo packets',`    ${c.outErrors} output error  ${c.collisions} collision  ${c.deferred} deferred  ${c.lateCollisions} late collision`,`    ${c.lostCarrier} lost carrier  ${c.noCarrier} no carrier  ${c.babbles} babble  ${c.outDrops} output discard`,'    0 Tx pause'].join('\n');}
export function nxStatus(ps:PortDetail[]):string{const sc=(p:PortDetail)=>p.status.oper==='up'?'connected':p.status.oper==='err-disabled'?'errDisabled':p.status.admin==='down'?'disabled':'notconnec';
 return ['','--------------------------------------------------------------------------------','Port          Name               Status    Vlan      Duplex  Speed   Type','--------------------------------------------------------------------------------',
  ...ps.map(p=>`${pad(p.shortName,14)}${pad((p.description??'--').slice(0,18),19)}${pad(sc(p),10)}${pad(iosVlanCol(p)==='routed'?'routed':iosVlanCol(p)==='trunk'?'trunk':iosVlanCol(p),10)}${pad(isUp(p)?'full':'auto',8)}${pad(isUp(p)?(p.phy.negotiated.speed>=1000?`${p.phy.negotiated.speed/1000}G`:p.phy.negotiated.speed):'auto',8)}${p.transceiver?.present===false?'--':p.transceiver?.type??p.phy.media}`)].join('\n');}
export function nxTransceiverDetails(ps:PortDetail[]):string{return ps.map(p=>{const t=p.transceiver;if(!t?.present)return `${p.name}\n    transceiver is not present`;const d=t.dom;const f=(n:number)=>n.toFixed(2);
 const row=(nm:string,r:Reading,u:string)=>`  ${pad(nm,13)}${lpad(`${f(r.value)} ${u}`,12)}${lpad(`${f(r.highAlarm)} ${u}`,13)}${lpad(`${f(r.lowAlarm)} ${u}`,13)}${lpad(`${f(r.highWarn)} ${u}`,13)}${lpad(`${f(r.lowWarn)} ${u}`,13)}${r.flag?`  ${r.flag}`:''}`;
 return [p.name,'    transceiver is present',`    type is ${xcvrFactsByPn(t.pn)?.type??t.type}`,`    name is ${t.vendor}`,`    part number is ${t.pn}`,`    revision is ${t.rev}`,`    serial number is ${t.sn}`,...((x=>x?[`    nominal bitrate is ${x.laneMbps} MBit/sec`,...x.reach.map((z:XcvrFacts['reach'][number])=>`    Link length supported for ${z.text}`)]:t.wavelengthNm?[`    nominal bitrate is ${p.phy.capabilities.local.at(-1)??0} MBit/sec`,...(t.reachM?[`    Link length supported for ${t.reachM} m`]:[])]:[])(xcvrFactsByPn(t.pn))),'    cisco id is 17','    cisco extended id number is 4',
  ...(d?.supported?['','           SFP Detail Diagnostics Information (internal calibration)','  ----------------------------------------------------------------------------','                Current              Alarms                  Warnings','                Measurement     High        Low         High          Low','  ----------------------------------------------------------------------------',
   row('Temperature',d.temperature,'C'),row('Voltage',d.voltage,'V'),...d.lanes.flatMap(l=>[...(d.lanes.length>1?[`  Lane Number:${l.lane} Network Lane`]:[]),row('Current',l.txBiasMa,'mA'),row('Tx Power',l.txPowerDbm,'dBm'),row('Rx Power',l.rxPowerDbm,'dBm')]),'  ----------------------------------------------------------------------------','  Note: ++  high-alarm; +  high-warning; --  low-alarm; -  low-warning']:['    DOM is not supported'])].join('\n');}).join('\n\n');}
export function nxCountersErrors(ps:PortDetail[]):string{const w=(v:number,n:number)=>lpad(v,n);return ['','--------------------------------------------------------------------------------','Port          Align-Err    FCS-Err   Xmit-Err    Rcv-Err  UnderSize OutDiscards','--------------------------------------------------------------------------------',
 ...ps.map(p=>`${pad(p.shortName,13)}${w(p.counters.frame,11)}${w(p.counters.crc,11)}${w(p.counters.outErrors,11)}${w(p.counters.inErrors,11)}${w(p.counters.runts,11)}${w(p.counters.outDrops,12)}`)].join('\n');}

// ================================================================ EOS
export function eosInterface(p:PortDetail):string{const c=p.counters,up=isUp(p);const st=p.status.admin==='down'?'administratively down':up?'up':p.status.oper==='err-disabled'?'down':'down';
 return [`${p.name} is ${st}, line protocol is ${p.status.lineProtocol} (${up?'connected':p.status.oper==='err-disabled'?'errdisabled':p.status.admin==='down'?'disabled':'notconnect'})`,`  Hardware is Ethernet, address is ${ciscoMac(p.hw.mac)} (bia ${ciscoMac(p.hw.bia)})`,...(p.description?[`  Description: ${p.description}`]:[]),...(p.ipv4??[]).slice(0,1).map(a=>`  Internet address is ${a.ip}/${a.prefix}`),
  `  Ethernet MTU ${p.hw.mtu} bytes, BW ${p.hw.bandwidthKbit} kbit`,`  ${up?'Full-duplex':'Unknown duplex'}, ${up?spdTxt(p.phy.negotiated.speed):'Unconfigured speed'}, auto negotiation: ${p.phy.negotiated.autoneg==='on'?'on':'off'}, uni-link: n/a`,...(p.phy.fec.mode!=='off'?[`  Forward error correction: ${p.phy.fec.mode==='rs'?'Reed-Solomon':p.phy.fec.mode==='fc'?'Fire-code':'Reed-Solomon (544,514)'}`]:[]),`  ${up?'Up':'Down'} ${p.flaps.lastFlapAgo??'never'}`,`  Loopback Mode : None`,`  ${p.flaps.count} link status changes since last clear`,'  Last clearing of "show interface" counters '+c.lastClearing,
  `  5 minutes input rate ${c.inputRateBps} bps (${(c.load.rx/2.55).toFixed(1)}% with framing overhead), ${c.inputPps} packets/sec`,`  5 minutes output rate ${c.outputRateBps} bps (${(c.load.tx/2.55).toFixed(1)}% with framing overhead), ${c.outputPps} packets/sec`,
  `     ${c.inPackets} packets input, ${c.inBytes} bytes`,`     Received ${c.broadcasts} broadcasts, ${c.multicasts} multicast`,`     ${c.runts} runts, ${c.giants} giants`,`     ${c.inErrors} input errors, ${c.crc} CRC, ${c.frame} alignment, 0 symbol, 0 input discards`,'     0 PAUSE input',
  `     ${c.outPackets} packets output, ${c.outBytes} bytes`,'     Sent 0 broadcasts, 0 multicast',`     ${c.outErrors} output errors, ${c.collisions} collisions`,`     ${c.lateCollisions} late collision, ${c.deferred} deferred, ${c.outDrops} output discards`,'     0 PAUSE output'].join('\n');}
export function eosStatus(ps:PortDetail[]):string{const sc=(p:PortDetail)=>p.status.oper==='up'?'connected':p.status.oper==='err-disabled'?'errdisabled':p.status.admin==='down'?'disabled':'notconnect';
 return ['Port       Name        Status       Vlan     Duplex Speed  Type            Flags Encapsulation',...ps.map(p=>`${pad(p.shortName,11)}${pad((p.description??'').slice(0,11),12)}${pad(sc(p),13)}${pad(iosVlanCol(p),9)}${pad(isUp(p)?'full':'auto',7)}${pad(isUp(p)?(p.phy.negotiated.speed>=1000?`${p.phy.negotiated.speed/1000}G`:`${p.phy.negotiated.speed}M`):'auto',7)}${pad(p.transceiver?.present===false?'Not Present':p.phy.media,16)}`.trimEnd())].join('\n');} /* EOS Type = the media (100GBASE-SR4), not the PID */
export function eosTransceiverDetail(ps:PortDetail[]):string{const rows=ps.filter(p=>p.transceiver?.present&&p.transceiver.dom?.supported);const f=(n:number)=>n.toFixed(2);
 const blk=(title:string,unit:string,pick:(p:PortDetail)=>{lane?:number;r:Reading}[])=>[`${title}`,`                         High Alarm  High Warn   Low Warn  Low Alarm`,`Port        Value (${unit}) Threshold  Threshold  Threshold  Threshold  Indicator`,'---------   ---------- ---------- ---------- ---------- ---------- ---------',
  ...rows.flatMap(p=>pick(p).map(x=>`${pad(x.lane!==undefined?`${p.shortName}/${x.lane}`:p.shortName,12)}${lpad(f(x.r.value),10)}${lpad(f(x.r.highAlarm),11)}${lpad(f(x.r.highWarn),11)}${lpad(f(x.r.lowWarn),11)}${lpad(f(x.r.lowAlarm),11)}${x.r.flag?`  ${x.r.flag}`:''}`)),''];
 if(!rows.length)return '';const ln=(p:PortDetail)=>p.transceiver!.dom!.lanes;const lane=(p:PortDetail,l:{lane:number})=>ln(p).length>1?l.lane:undefined;
 return ['If device is externally calibrated, only calibrated values are printed.','N/A: not applicable, Tx: transmit, Rx: receive.','mA: milliamperes, dBm: decibels (milliwatts).','',...blk('Temperature','Celsius',p=>[{r:p.transceiver!.dom!.temperature}]),...blk('Voltage','Volts',p=>[{r:p.transceiver!.dom!.voltage}]),
  ...blk('Current','mA',p=>ln(p).map(l=>({lane:lane(p,l),r:l.txBiasMa}))),...blk('Tx Power','dBm',p=>ln(p).map(l=>({lane:lane(p,l),r:l.txPowerDbm}))),...blk('Rx Power','dBm',p=>ln(p).map(l=>({lane:lane(p,l),r:l.rxPowerDbm})))].join('\n').trimEnd();}

// ================================================================ Junos
export function junosInterface(p:PortDetail,extensive=false):string{const c=p.counters,up=isUp(p);const sp=up?p.phy.negotiated.speed:(p.phy.configured.speed==='auto'?p.phy.capabilities.local.at(-1)??1000:p.phy.configured.speed);
 const L=[`Physical interface: ${p.name}, ${p.status.admin==='down'?'Administratively down':'Enabled'}, Physical link is ${up?'Up':'Down'}`,`  Interface index: ${150+(parseInt(p.port.replace(/\D/g,''),10)||0)}, SNMP ifIndex: ${500+(parseInt(p.port.replace(/\D/g,''),10)||0)}`,...(p.description?[`  Description: ${p.description}`]:[]),
  `  Link-level type: Ethernet, MTU: ${p.hw.mtu}, LAN-PHY mode, Speed: ${sp>=1000?`${sp/1000}Gbps`:`${sp}mbps`}, BPDU Error: ${p.status.errDisabled?.cause==='bpduguard'?'Detected':'None'}, Loop Detect PDU Error: None, Ethernet-Switching Error: None, MAC-REWRITE Error: None, Loopback: Disabled,`,
  `  Source filtering: Disabled, Flow control: Disabled, Auto-negotiation: ${p.phy.negotiated.autoneg==='on'?'Enabled':'Disabled'}, Remote fault: Online, Media type: ${p.phy.connector==='RJ45'?'Copper':'Fiber'}`,...(p.phy.fec.mode!=='off'?[`  Ethernet FEC Mode  :                ${p.phy.fec.mode==='rs'?'FEC91':p.phy.fec.mode==='fc'?'FEC74':'FEC119'}`]:[]),
  '  Device flags   : Present Running','  Interface flags: SNMP-Traps Internal: 0x4000','  Link flags     : None','  CoS queues     : 12 supported, 12 maximum usable queues',
  `  Current address: ${colonMac(p.hw.mac)}, Hardware address: ${colonMac(p.hw.bia)}`,`  Last flapped   : ${p.flaps.lastChange}`,`  Input rate     : ${c.inputRateBps} bps (${c.inputPps} pps)`,`  Output rate    : ${c.outputRateBps} bps (${c.outputPps} pps)`];
 if(extensive)L.push('  Traffic statistics:',`   Input  bytes  :          ${lpad(c.inBytes,20)}`,`   Output bytes  :          ${lpad(c.outBytes,20)}`,`   Input  packets:          ${lpad(c.inPackets,20)}`,`   Output packets:          ${lpad(c.outPackets,20)}`,
  '  Input errors:',`    Errors: ${c.inErrors}, Drops: ${c.inDrops}, Framing errors: ${c.frame}, Runts: ${c.runts}, Policed discards: 0, L3 incompletes: 0, L2 channel errors: 0, L2 mismatch timeouts: 0, FIFO errors: 0, Resource errors: 0`,
  '  Output errors:',`    Carrier transitions: ${p.flaps.count}, Errors: ${c.outErrors}, Drops: ${c.outDrops}, Collisions: ${c.collisions}, Aged packets: 0, FIFO errors: 0, HS link CRC errors: 0, MTU errors: 0, Resource errors: 0`,
  '  MAC statistics:                      Receive         Transmit',`    Total octets                 ${lpad(c.inBytes,15)}  ${lpad(c.outBytes,15)}`,`    Total packets                ${lpad(c.inPackets,15)}  ${lpad(c.outPackets,15)}`,`    CRC/Align errors             ${lpad(c.crc,15)}  ${lpad(0,15)}`,`    Oversized frames             ${lpad(c.giants,15)}`,`    Fragment frames              ${lpad(c.runts,15)}`);
 for(const a of p.ipv4??[])L.push('',`  Logical interface ${p.name}.0`,`    Protocol inet, MTU: ${p.hw.mtu}`,`      Addresses, Flags: Is-Preferred Is-Primary`,`        Destination: ${a.ip}/${a.prefix}, Local: ${a.ip}`);
 return L.join('\n');}
export function junosOptics(p:PortDetail):string{const t=p.transceiver;if(!t?.present||!t.dom?.supported)return `Physical interface: ${p.name}\n    Optical diagnostics                       :  N/A`;const d=t.dom;const f=(n:number,k=2)=>n.toFixed(k);const dbmMw=(dbm:number)=>(10**(dbm/10)).toFixed(4);const on=(r:Reading,hi:boolean,alarm:boolean)=>(alarm?(hi?r.flag==='++':r.flag==='--'):(hi?r.flag==='+'||r.flag==='++':r.flag==='-'||r.flag==='--'))?'On':'Off';
 const L=[`Physical interface: ${p.name}`,`    Module temperature                        :  ${f(d.temperature.value,0)} degrees C / ${f(d.temperature.value*9/5+32,0)} degrees F`,`    Module voltage                            :  ${f(d.voltage.value,4)} V`];
 for(const l of d.lanes){if(d.lanes.length>1)L.push(`    Lane ${l.lane}`);L.push(`    Laser bias current                        :  ${f(l.txBiasMa.value,3)} mA`,`    Laser output power                        :  ${dbmMw(l.txPowerDbm.value)} mW / ${f(l.txPowerDbm.value)} dBm`,`    Receiver signal average optical power     :  ${dbmMw(l.rxPowerDbm.value)} mW / ${f(l.rxPowerDbm.value)} dBm`,
  `    Laser bias current high alarm             :  ${on(l.txBiasMa,true,true)}`,`    Laser bias current low alarm              :  ${on(l.txBiasMa,false,true)}`,`    Laser output power high alarm             :  ${on(l.txPowerDbm,true,true)}`,`    Laser output power low alarm              :  ${on(l.txPowerDbm,false,true)}`,`    Laser rx power high alarm                 :  ${on(l.rxPowerDbm,true,true)}`,`    Laser rx power low alarm                  :  ${on(l.rxPowerDbm,false,true)}`,`    Laser rx power high warning               :  ${on(l.rxPowerDbm,true,false)}`,`    Laser rx power low warning                :  ${on(l.rxPowerDbm,false,false)}`);}
 L.push(`    Module temperature high alarm threshold   :  ${f(d.temperature.highAlarm,0)} degrees C`,`    Module temperature low alarm threshold    :  ${f(d.temperature.lowAlarm,0)} degrees C`,`    Laser rx power high alarm threshold       :  ${dbmMw(d.lanes[0].rxPowerDbm.highAlarm)} mW / ${f(d.lanes[0].rxPowerDbm.highAlarm)} dBm`,`    Laser rx power low alarm threshold        :  ${dbmMw(d.lanes[0].rxPowerDbm.lowAlarm)} mW / ${f(d.lanes[0].rxPowerDbm.lowAlarm)} dBm`);
 return L.join('\n');}
