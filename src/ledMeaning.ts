/* v43: "the why behind every light" — per-vendor LED state tables and a resolver that joins a LED's live look (anatomy.ledState,
   ledBehavior.portLinkLed) with the engine's reason (port detail: err-disable cause and time, STP role, PoE status …).
   Sources: vendor hardware installation guides — Cisco Catalyst 9200/9300/9500 HIG (LEDs + MODE button), Nexus 9300 HIG,
   Arista 7000-series quick start, Juniper EX/QFX/MX hardware guides, HPE Aruba CX 6000/6300/8325 install guides, NVIDIA
   SN-series manuals, Palo Alto PA-3200 hardware reference, FortiGate 100F QuickStart, Cisco CW9166 and Aruba AP-635 guides,
   UniFi LED docs, Dell iDRAC9 / HPE iLO front-panel LEDs, APC rack PDU guides. Colours and blink rates match ledBehavior. */
import type {Board,Device} from './board.ts';
import {at,ports} from './board.ts';
import {panelSpec} from './panels.ts';
import {ledState} from './anatomy.ts';
import {familyOfBrand,portLinkLed,type LedFamily,type LedPattern} from './ledBehavior.ts';
import {portStat} from './portTelemetry.ts';
import {portDisplayName} from './portNames.ts';
import {portDetail} from './net/portDetail.ts';

export type Level='beginner'|'intermediate'|'expert';
export type LedRow={look:string;colour:string;hz:number;beginner:string;expert:string;causes:string[];check:string[]};
export type LedMeaning={id:string;device:string;title:string;look:string;colour:string;hz:number;meaning:string;causes:string[];check:string[];
 /** live reason from the engine / device state ("err-disabled by BPDU guard at 14:02") */live?:string;related?:{kind:'port'|'psu'|'fan'|'stack'|'poe'|'system';ref?:string}};

const R=(look:string,colour:string,hz:number,beginner:string,expert:string,causes:string[],check:string[]):LedRow=>({look,colour,hz,beginner,expert,causes,check});

/* ───────────── system LEDs by role, per vendor family ───────────── */
type Role='SYS'|'STAT'|'ENV'|'FAN'|'PSU'|'BEACON'|'ALM'|'MST'|'STACK'|'POE'|'HA'|'TMP'|'PWR'|'SSD'|'SPD'|'DUPLX'|'RPS'|'XPS'|'UID'|'GLOBAL'|'BMC'|'BKP';
const ROLE_OF:[RegExp,Role][]=[[/^(SYST?|STS|STATUS|SYSTEM|HEALTH|HLTH|OK\/FAIL|ONLINE)$/i,'SYS'],[/^STAT$/i,'STAT'],[/^ENV$/i,'ENV'],[/^FANS?$/i,'FAN'],[/^(PSU\d?|PS\d|PWR\d)$/i,'PSU'],[/^(BCN|BEACON|LOC|LOCATOR)$/i,'BEACON'],
 [/^(UID|ID)$/i,'UID'],[/^(ALM|ALARM)$/i,'ALM'],[/^MST$/i,'MST'],[/^(STCK|STACK|ACTV)$/i,'STACK'],[/^POE$/i,'POE'],[/^HA$/i,'HA'],[/^(TMP|TEMP)$/i,'TMP'],[/^(PWR|POWER)$/i,'PWR'],[/^SSD\d?$/i,'SSD'],[/^(SPD|SPED|SPEED)$/i,'SPD'],[/^(DUPLX|DX)$/i,'DUPLX'],[/^RPS$/i,'RPS'],[/^XPS$/i,'XPS'],[/^GLOBAL$/i,'GLOBAL'],[/^(IDRAC|ILO|BMC)$/i,'BMC'],[/^(BKP|CHG)$/i,'BKP']];
export const ledRole=(id:string):Role=>{const k=id.replace(/^led:/,'').replace(/#\d+$/,'');return ROLE_OF.find(([re])=>re.test(k))?.[1]??'SYS';};

const SYS_COMMON:LedRow[]=[
 R('off','off',0,'The device has no power or has not started.','No power to the system board, or the CPU has not left reset.',['Power cord unplugged or PDU outlet off','Both PSUs failed','System board fault'],['Check the PSU LEDs and the power cords','Check the PDU outlet / breaker']),
 R('blinking green','green',1,'The device is starting up.','POST / boot loader running; the NOS has not finished loading.',['Normal boot (takes 2–10 minutes on large platforms)','Boot loop (ROMMON / loader prompt)'],['Wait for boot to finish','If it never stops blinking, check the console for ROMMON / boot errors']),
 R('solid green','green',0,'The device is healthy.','POST passed; the operating system is running normally.',['Normal operation'],['Nothing to do']),
 R('solid amber','amber',0,'The device runs, but something needs attention.','A non-fatal fault: redundancy lost (one PSU or fan), a temperature warning, or a POST warning.',['One PSU failed or unplugged','A fan tray failed or was pulled','Temperature above the warning threshold'],['show environment (all) / show system alarms','Check the PSU and fan LEDs']),
 R('blinking amber','amber',2,'The device has a serious problem.','POST failure, critical temperature, or a fault that stops forwarding.',['POST failed (hardware fault)','Critical temperature — shutdown imminent'],['Check the console and logs at once','Open a hardware case if POST failed']),
];
const TABLE:Record<Role,LedRow[]>={
 SYS:SYS_COMMON,
 STAT:[R('solid green','green',0,'Port LEDs now show link status.','STAT mode selected (default): each port LED shows link/activity.',['MODE button left on STAT'],['Press MODE to cycle to SPEED / DUPLX / STACK / PoE'])],
 ENV:[R('solid green','green',0,'Fans, power and temperature are OK.','All environmental sensors in range.',['Normal'],['Nothing to do']),R('solid amber','amber',0,'A fan, power supply or temperature problem.','An environmental sensor is out of range or a FRU is missing/failed.',['Fan tray failed or removed','PSU failed or no input','Inlet temperature too high'],['show environment','Check airflow direction matches the rack (port-side intake vs exhaust)'])],
 FAN:[R('solid green','green',0,'Fans are working.','All fan modules present and in tolerance.',['Normal'],['Nothing to do']),R('solid amber','amber',0,'A fan has a problem.','Fan failure, speed out of tolerance, or airflow mismatch.',['Fan module failed or pulled','Mixed airflow (intake/exhaust) modules'],['Replace the fan within the thermal window (often 2–5 min)','Check fan handle colours all match'])],
 PSU:[R('solid green','green',0,'This power supply is working.','AC/DC input present and output within limits.',['Normal'],['Nothing to do']),R('solid amber','amber',0,'This power supply has a problem.','PSU present but no input power, or output fault.',['Power cord unplugged or PDU outlet off','PSU failed'],['Check the cord and the PDU breaker','Reseat or replace the PSU']),R('off','off',0,'This power supply bay has no power (or is blank).','No PSU, a blank cover, or no input and no standby.',['Bay empty / blank','Cord unplugged'],['Seat a PSU or confirm the bay is meant to be blank'])],
 BEACON:[R('blinking blue','blue',1,'Someone turned on the locator light to find this device.','Beacon/locator LED on (locator led / beacon command or the UID button).',['A technician is locating this box'],['Find the box, then turn the beacon off (no effect on traffic)']),R('off','off',0,'The locator light is off.','Beacon off.',['Normal'],['Nothing to do'])],
 UID:[R('solid blue','blue',0,'The unit identification light is on.','UID LED lit from the button or the management controller.',['Someone marked this server/switch for service'],['Turn it off after the work']),R('blinking blue','blue',1,'The management controller is busy (or a remote locate).','UID blinking: remote session, firmware update or locate request.',['iLO/iDRAC update or remote console in progress'],['Do not pull power during a firmware update']),R('off','off',0,'The unit identification light is off.','UID off.',['Normal'],['Nothing to do'])],
 ALM:[R('off','off',0,'No alarms.','No active chassis alarm.',['Normal'],['Nothing to do']),R('solid amber','amber',0,'A minor alarm is active.','Minor alarm (yellow/amber): redundancy lost, maintenance needed.',['One PSU or fan failed','A license or temperature warning'],['show chassis alarms / show system alarms']),R('solid red','red',0,'A major alarm is active.','Major alarm: a critical condition that can stop the system.',['Overheating','Multiple FRU failures'],['Act immediately: check environment and logs'])],
 MST:[R('solid green','green',0,'This switch is the stack/VC primary.','Master / primary member of the Virtual Chassis or stack.',['Normal'],['Nothing to do']),R('off','off',0,'This switch is a stack member (not primary).','Backup or linecard member.',['Normal for members'],['show virtual-chassis / show switch'])],
 STACK:[R('solid green','green',0,'Stacking is healthy.','Both stack ports up: the ring is complete.',['Normal'],['Nothing to do']),R('solid amber','amber',0,'Half the stack ring is down.','One stack cable or port is down — no stack-link redundancy.',['Stack cable unseated or faulty'],['Reseat the stack cables (ring: last → first)','show switch stack-ports']),R('off','off',0,'Not stacked.','Standalone switch.',['No stack cables'],['Nothing to do unless it should be stacked'])],
 POE:[R('off','off',0,'No PoE problem (or PoE mode not selected).','No PoE fault; in PoE mode the port LEDs show per-port power.',['Normal'],['Press MODE to see per-port PoE']),R('blinking amber','amber',1,'A PoE problem on at least one port.','PoE fault: budget exceeded, overload, or a non-compliant device.',['Budget exhausted','Device drawing more than its class','Short on the pair'],['show power inline','Check the switch PoE budget and device classes'])],
 HA:[R('solid green','green',0,'High availability is healthy (this unit is active).','HA enabled; this firewall is active and the peer is in sync.',['Normal'],['Nothing to do']),R('solid amber','amber',0,'This unit is the HA passive/standby.','HA passive (Palo Alto) / secondary (FortiGate): ready to take over.',['Normal for the standby unit'],['show high-availability state']),R('off','off',0,'High availability is off or the peer is lost.','HA disabled, or HA1 control link to the peer is down.',['HA not configured','HA1 / HSCI link down'],['Check the HA1 and HSCI cables','show high-availability all'])],
 TMP:[R('solid green','green',0,'Temperature is normal.','All temperature sensors below the warning threshold.',['Normal'],['Nothing to do']),R('solid amber','amber',0,'Temperature is high.','A sensor is above the warning threshold.',['Blocked airflow','Wrong airflow direction','Hot aisle too hot'],['show system environmentals','Check the inlet temperature and airflow'])],
 PWR:[R('solid green','green',0,'The device has power.','System power on.',['Normal'],['Nothing to do']),R('off','off',0,'No power.','No input power.',['Cords unplugged'],['Check the power cords'])],
 SSD:[R('blinking green','green',4,'The disk is being read or written.','SSD activity.',['Normal'],['Nothing to do']),R('off','off',0,'The disk is idle (or not present).','No SSD activity.',['Idle'],['Nothing to do'])],
 SPD:[R('off','off',0,'Speed mode is not selected.','Press MODE until SPEED lights; port LEDs then show speed.',['MODE not on SPEED'],['Press MODE'])],
 DUPLX:[R('off','off',0,'Duplex mode is not selected.','Press MODE until DUPLX lights; port LEDs then show duplex (green full, off half).',['MODE not on DUPLX'],['Press MODE'])],
 RPS:[R('off','off',0,'No redundant power system is connected.','RPS cable not connected / RPS absent.',['No RPS'],['Nothing to do']),R('solid green','green',0,'The redundant power system is ready.','RPS connected and backing up the switch.',['Normal'],['Nothing to do'])],
 XPS:[R('off','off',0,'No StackPower/XPS.','XPS absent.',['None'],['Nothing to do'])],
 GLOBAL:[R('solid green','green',0,'The switch is healthy.','Global status: normal operation (AOS-CX).',['Normal'],['Nothing to do']),R('solid amber','amber',0,'A fault needs attention.','Global status amber: hardware fault or a FRU missing.',['PSU / fan fault'],['show system / show environment'])],
 BMC:[R('solid green','green',0,'The management controller is ready.','iDRAC/iLO up.',['Normal'],['Nothing to do']),R('blinking amber','amber',1,'The server needs attention.','System health amber: a hardware fault logged in the SEL.',['DIMM, PSU, fan or disk fault'],['Check the iDRAC/iLO health page and the SEL'])],
 BKP:[R('off','off',0,'On utility power.','UPS not on battery.',['Normal'],['Nothing to do']),R('solid green','green',0,'Batteries charged.','Battery fully charged.',['Normal'],['Nothing to do'])],
};
/* vendor-specific overrides (system LED looks that mean something different on that family) */
const VENDOR:Partial<Record<LedFamily,Partial<Record<Role,LedRow[]>>>>={
 arista:{SYS:[...SYS_COMMON.filter(r=>r.look!=='solid amber'),R('solid amber','amber',0,'The switch runs, but something needs attention.','Arista STATUS amber: a component failed or is missing (PSU, fan) or a temperature alarm.',['PSU or fan failed/missing','Temperature alarm'],['show environment all','show system environment cooling'])]},
 juniper:{SYS:[...SYS_COMMON,R('solid red','red',0,'A major alarm is active.','Junos SYS/ALM red: major alarm (e.g. a FRU failure or over-temperature).',['Fan/PSU failure','Over-temperature'],['show chassis alarms','show chassis environment'])]},
 unifi:{SYS:[R('solid white','white',0,'The device is waiting to be adopted.','Factory default: not adopted by a UniFi Network application.',['New device / reset'],['Adopt it in UniFi Network']),R('blinking white','white',2,'The device is starting up or updating.','Initialising or firmware upgrade in progress.',['Boot / upgrade'],['Wait; do not unplug during an upgrade']),R('solid blue','blue',0,'The device is adopted and working.','Adopted, connected to the controller.',['Normal'],['Nothing to do']),R('blinking blue','blue',2,'Locate is on (or the device lost its controller).','Locating via the app, or isolated from the controller.',['Locate pressed','Uplink lost'],['Check the uplink and the controller'])]},
};

/* ───────────── port LEDs ───────────── */
export const PORT_ROWS:Record<LedFamily,LedRow[]>=Object.fromEntries((['cisco','arista','juniper','aruba','unifi','nvidia','meta','generic'] as LedFamily[]).map(f=>[f,[
 R('off','off',0,'No link on this port.','No carrier: nothing plugged in, the far end is off or shut, a bad cable / optic, or a speed/FEC mismatch.',['Nothing connected','Far end off or shut down','Cable or optic fault','Speed / FEC / media mismatch'],['Check the cable and the far end','show interfaces status / transceiver detail']),
 R('solid green','green',0,'Link is up.','Physical link established; no traffic right now.',['Normal'],['Nothing to do']),
 R('blinking green','green',4,'Link is up and traffic is flowing.','Activity: the blink rate follows the traffic.',['Normal'],['Nothing to do']),
 R('solid amber','amber',0,f==='cisco'?'The port is up but blocked by spanning tree (or still starting).':'The port has a fault or is disabled.',f==='cisco'?'STP blocking / listening-learning (amber for ~30 s after link-up is normal).':f==='arista'?'Arista: port admin-disabled (yellow).':'Port fault / disabled.',['Spanning tree blocking (loop prevention)','Port administratively down (vendor-dependent)'],['show spanning-tree interface …','Wait 30 s after link-up']),
 R('blinking amber','amber',2,'The port was shut down by the switch because of a problem.','Err-disabled: BPDU guard, port security, link flap, UDLD, or a PoE fault.',['BPDU guard tripped (a switch was plugged into an edge port)','Port-security violation','Link flapping','Unsupported transceiver'],['show interfaces status err-disabled','Fix the cause, then shut / no shut (or wait for errdisable recovery)']),
 R('solid blue','blue',0,'Locate: someone is marking this port.','Port locator / beacon on (locator-led interface …).',['A technician is finding this port'],['Turn the port beacon off after the work']),
]])) as Record<LedFamily,LedRow[]>;

const lookOf=(p:LedPattern)=>p.colour==='off'?'off':`${p.hz?'blinking':'solid'} ${p.colour}`;
const pick=(rows:LedRow[],look:string)=>rows.find(r=>r.look===look)??rows.find(r=>look.endsWith(r.colour)&&r.colour!=='off')??rows.find(r=>r.look.split(' ').pop()===look.split(' ').pop());
const say=(r:LedRow,level:Level)=>level==='beginner'?r.beginner:level==='intermediate'?`${r.beginner} ${r.expert}`:r.expert;

/** Catalyst MODE button cycle: what the port LEDs show in each mode (Cisco C9200/C9300 HIG). */
export const CATALYST_MODES=[{mode:'STAT',meaning:'link / activity (default)'},{mode:'SPEED',meaning:'off 10 Mb/s · green blink 100 Mb/s · green 1 Gb/s · green fast-blink 2.5/5/10 Gb/s'},{mode:'DUPLX',meaning:'green full duplex · off half'},{mode:'STACK',meaning:'stack member number (1–8) on the first ports'},{mode:'PoE',meaning:'green power on · amber denied/fault · alternating amber/green error'}] as const;

/** What one LED means right now: `ledId` is 'led:SYST' (system) or 'port:<slot>' (port LED), on device `devId`. */
export function ledMeaning(b:Board,devId:string,ledId:string,level:Level='beginner',lookHint?:string,rt?:Parameters<typeof portDetail>[1]):LedMeaning|undefined{
 const d=at(b,devId);if(!d)return;const fam=familyOfBrand(panelSpec(d).brand),model=panelSpec(d).model;
 if(ledId.startsWith('port:')){
  const p=ledId.slice(5);if(!ports(d).includes(p))return;const st=portStat(b,d,p),pl=portLinkLed(fam,model,(st.state??'notconnect') as never,{speed:st.speed,util:st.counters?.util,reason:st.reason});
  const look=lookHint??lookOf(pl),row=pick(PORT_ROWS[fam],look);if(!row)return;
  const name=portDisplayName(d,p);let live:string|undefined;
  let ed:{cause?:string;since?:string}|undefined;try{ed=portDetail(b,rt,d.id,p)?.status.errDisabled;}catch{ed=undefined;}
  const CAUSE:Record<string,string>={'bpduguard':'BPDU guard','psecure-violation':'port security','link-flap':'link flap','udld':'UDLD','gbic-invalid':'an unsupported transceiver','loopback':'loopback detection','storm-control':'storm control','inline-power':'a PoE fault','arp-inspection':'dynamic ARP inspection','dhcp-rate-limit':'DHCP snooping rate limit'};
  if(ed||(st.state as string)==='err-disabled'||/err/.test(String(st.reason??'')))live=`${name} err-disabled${ed?.cause?` by ${CAUSE[ed.cause]??ed.cause}`:st.reason?`: ${st.reason}`:''}${ed?.since?` at ${ed.since}`:''}`;
  else if(st.state==='up')live=`${name} up at ${st.speed>=1000?`${st.speed/1000} Gb/s`:`${st.speed} Mb/s`}${st.counters?.util?` · ${Math.round(st.counters.util)} % busy`:''}`;
  else if(st.state==='disabled')live=`${name} is administratively shut down`;
  else if(st.reason)live=`${name}: ${st.reason}`;
  return {id:ledId,device:d.id,title:`${name} port LED: ${look}`,look,colour:row.colour,hz:pl.hz,meaning:say(row,level),causes:row.causes,check:row.check,...(live?{live}:{}),related:{kind:'port',ref:p}};
 }
 const role=ledRole(ledId);let ls;try{ls=ledState(b,d,ledId.startsWith('led:')?ledId:`led:${ledId}`);}catch{ls=undefined;}
 const look=(lookHint??ls?.look??'off').replace(/^solid off$/,'off');const rows=VENDOR[fam]?.[role]??TABLE[role];const row=pick(rows,look)??pick(TABLE.SYS,look);if(!row)return;
 const name=ledId.replace(/^led:/,'');
 return {id:ledId,device:d.id,title:`${name} LED: ${look}`,look,colour:row.colour,hz:row.hz,meaning:say(row,level),causes:row.causes,check:row.check,...(ls?.meaning?{live:ls.meaning}:{}),
  related:{kind:role==='PSU'||role==='PWR'?'psu':role==='FAN'||role==='ENV'||role==='TMP'?'fan':role==='STACK'||role==='MST'?'stack':role==='POE'?'poe':'system'}};
}
/** Every LED table row, for coverage tests: role → looks. */
export const LED_TABLE=TABLE;
