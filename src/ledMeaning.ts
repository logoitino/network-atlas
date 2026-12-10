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
import {isPdu} from './service.ts';
import {isPowerShelf} from './dc/powerMeter.ts';
import {familyOfBrand,portLinkLed,isNexusModel,type LedFamily,type LedPattern} from './ledBehavior.ts';
import {portStat} from './portTelemetry.ts';
import {portDisplayName} from './portNames.ts';
/* v43: no static import of the engine (src/net/portDetail → CLI registry) — that made a module-order cycle that crashed startup
   when ledMeaning was imported early. The engine's port detail is injected instead: portView registers it, and callers may pass
   an `rt` carrying `portDetail(dev, port)`. */
type ErrDis={cause?:string;since?:string};type DetailFn=(b:Board,rt:unknown,dev:string,port:string)=>{status?:{errDisabled?:ErrDis}}|undefined;
let detailFn:DetailFn|undefined;
/** Wire the engine's portDetail(board, rt, dev, port) in (called by portView at load). */
export const registerLedPortDetail=(f:DetailFn)=>{detailFn=f;};

export type Level='beginner'|'intermediate'|'expert';
export type LedRow={look:string;colour:string;hz:number;beginner:string;expert:string;causes:string[];check:string[]};
export type LedMeaning={id:string;device:string;title:string;look:string;/** the table row that matched (equals `look` when the table covers it exactly) */rowLook:string;colour:string;hz:number;meaning:string;causes:string[];check:string[];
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
 /* v49 A143/A144 — Arista 7100-series 1RU gen3 QSG, App. A: blinking green = powering up; green = normal (stays green with ONE failed
    PSU or fan: redundancy); blue = locator; amber = two or more fans down → graceful shutdown shortly. */
 arista:{SYS:[R('off','off',0,'The switch has no power.','No input power on either PSU.',['Both cords unplugged / PDU off'],['Check the power cords']),
  R('blinking green','green',1,'The switch is powering up.','STATUS blinking green: system powering up (Aboot, then EOS).',['Normal boot'],['Wait for boot to finish']),
  R('solid green','green',0,'The switch is working normally.','STATUS green: normal operations — it stays green if a single PSU or fan is missing or failed (redundancy), so check PSU/FAN LEDs too.',['Normal operation','One PSU or fan down (redundant — STATUS stays green)'],['show environment all if a PSU/FAN LED is not green']),
  R('solid blue','blue',0,'Someone turned on the locator.','STATUS blue: the locator function is active.',['locator-led / beacon on'],['Turn the locator off after the work']),
  R('solid amber','amber',0,'Two or more fans have failed — the switch will shut down.','STATUS amber: two or more fans disconnected or malfunctioning; the switch executes a graceful shutdown shortly.',['Two or more fan modules failed or removed'],['Reseat / replace fans immediately','show system environment cooling'])]},
 juniper:{SYS:[...SYS_COMMON,R('solid red','red',0,'A major alarm is active.','Junos SYS/ALM red: major alarm (e.g. a FRU failure or over-temperature).',['Fan/PSU failure','Over-temperature'],['show chassis alarms','show chassis environment'])]},
 unifi:{SYS:[R('solid white','white',0,'The device is waiting to be adopted.','Factory default: not adopted by a UniFi Network application.',['New device / reset'],['Adopt it in UniFi Network']),R('blinking white','white',2,'The device is starting up or updating.','Initialising or firmware upgrade in progress.',['Boot / upgrade'],['Wait; do not unplug during an upgrade']),R('solid blue','blue',0,'The device is adopted and working.','Adopted, connected to the controller.',['Normal'],['Nothing to do']),R('blinking blue','blue',2,'Locate is on (or the device lost its controller).','Locating via the app, or isolated from the controller.',['Locate pressed','Uplink lost'],['Check the uplink and the controller'])]},
};

/* v49 A141 — Cisco Nexus 93180YC-FX3 HIG: STS flashing amber = booting (normal); green = operational; amber = temperature above
   the minor alarm threshold; red = temperature above the major alarm threshold. PSU / fan faults show on ENV, not STS. */
const NEXUS_SYS:LedRow[]=[
 R('off','off',0,'The switch has no power.','No input power.',['Cords unplugged / PDU off'],['Check the power cords']),
 R('blinking amber','amber',1,'The switch is starting up (normal).','STS flashing amber: the switch is booting up.',['Normal boot'],['Wait for NX-OS to finish booting']),
 R('solid green','green',0,'The switch is operational.','STS green: the switch is operational.',['Normal operation'],['Nothing to do']),
 R('solid amber','amber',0,'The switch is running warm (minor temperature alarm).','STS amber: temperature exceeds the minor alarm threshold.',['Blocked or reversed airflow','Fan module problem','Hot inlet air'],['show environment temperature','Check airflow direction and fans']),
 R('solid red','red',0,'The switch is overheating (major temperature alarm).','STS red: temperature exceeds the major alarm threshold.',['Fans failed','Airflow blocked','Inlet far too hot'],['Act now: show environment temperature','Restore cooling or power the switch down'])];
const NEXUS_PORT:LedRow[]=[
 R('off','off',0,'No link on this port.','Port enabled with a transceiver, but no link.',['Far end off / shut','Cable or optic fault'],['show interface … transceiver details']),
 R('solid green','green',0,'Link is up.','Green: admin state enabled, SFP present, interface connected.',['Normal'],['Nothing to do']),
 R('blinking green','green',4,'Link is up and traffic is flowing.','Activity.',['Normal'],['Nothing to do']),
 R('solid amber','amber',0,'The port is disabled or has no transceiver.','Amber: admin state disabled, or the SFP is absent, or both (Nexus 93180YC-FX3 HIG).',['shutdown on the interface','Empty cage'],['no shutdown','Seat a transceiver']),
 R('blinking blue','blue',2,'Locate: someone is marking this port.','Port beacon on.',['A technician is finding this port'],['Turn the port beacon off after the work'])];
/* v49 A165 — Arista 7368X4 QSG, supervisor LEDs: System green = all linecards OK, red = a linecard failed; Fan amber = a fan missing
   or failed, red = more functional fans needed; Power Supply / Switch Card green / red. No blue or blinking-green states. */
const ARISTA_7368:Record<string,LedRow[]>={
 SYS:[R('solid green','green',0,'All linecards are working.','System green: all linecards are operating normally.',['Normal'],['Nothing to do']),R('solid red','red',0,'A linecard has failed.','System red: at least one linecard has failed.',['Linecard fault or unseated linecard'],['show module','Reseat or replace the linecard']),R('off','off',0,'The switch has no power.','No input power.',['Cords unplugged'],['Check the power cords'])],
 FAN:[R('solid green','green',0,'Fans are working.','Fan green: all modules operating normally.',['Normal'],['Nothing to do']),R('solid amber','amber',0,'A fan is missing or has failed.','Fan amber: at least one fan is missing or has failed.',['Fan module failed or removed'],['Replace the fan module']),R('solid red','red',0,'Not enough fans to cool the switch.','Fan red: additional functional fans need to be installed.',['Several fans missing or failed'],['Install / replace fans now'])],
 PSU:[R('solid green','green',0,'This power supply is working.','Power Supply green: operating normally.',['Normal'],['Nothing to do']),R('solid red','red',0,'This power supply has failed.','Power Supply red: failed or no input.',['No input / PSU fault'],['Check the cord, replace the PSU'])],
};
/* v49 A166 — Arista 710P QSG (fanless): STATUS off = no power / power cycle, blinking green = powering up, green = normal, blue = locator,
   amber = malfunction: overheating / temperature past the critical threshold → graceful shutdown shortly (nothing about fans). */
const ARISTA_710P_SYS:LedRow[]=[
 R('off','off',0,'The switch has no power (or is power-cycling).','STATUS off: no power or in the midst of a power cycle.',['No power','Power cycle in progress'],['Check the power / PoE input']),
 R('blinking green','green',1,'The switch is powering up.','STATUS blinking green: the system is powering up.',['Normal boot'],['Wait for boot to finish']),
 R('solid green','green',0,'The switch is working normally.','STATUS green: normal operations.',['Normal'],['Nothing to do']),
 R('solid blue','blue',0,'Someone turned on the locator.','STATUS blue: the locator function is active.',['locator-led on'],['Turn the locator off after the work']),
 R('solid amber','amber',0,'The switch is overheating and will shut down.','STATUS amber: the system is malfunctioning — overheating, or temperature sensors passed the critical threshold; a graceful shutdown follows shortly (fanless switch).',['Blocked vents / no airflow around the fanless chassis','Ambient temperature too high'],['show system environment temperature','Improve ventilation before it shuts down'])];
/* ───────────── device-specific LEDs by name (v43 phase 2) ───────────── */
const PA:Record<string,LedRow[]>={/* Palo Alto PA-3200 Series Hardware Reference: front-panel LEDs */
 PWR:[R('solid green','green',0,'The firewall has power.','PWR: green = powered on.',['Normal'],['Nothing to do']),R('off','off',0,'The firewall has no power.','PWR off: no input on either supply.',['Both cords unplugged / PDU off'],['Check both power cords'])],
 STS:[R('solid green','green',0,'PAN-OS is running normally.','STS green: the firewall is operating normally.',['Normal'],['Nothing to do']),R('blinking green','green',1,'The firewall is booting.','STS green blinking / yellow: booting, PAN-OS loading (several minutes).',['Boot in progress'],['Wait for boot to finish']),R('solid amber','amber',0,'PAN-OS runs with a hardware warning.','STS yellow: booting or degraded.',['Booting','A hardware warning'],['show system environmentals']),R('solid red','red',0,'The firewall has failed.','STS red: system failure.',['Boot failure','Hardware fault'],['Console: check maint mode / boot messages'])],
 HA:[R('solid green','green',0,'This firewall is the active HA member.','HA green: active.',['Normal'],['Nothing to do']),R('solid amber','amber',0,'This firewall is the passive HA member.','HA yellow: passive — synchronised, ready to take over.',['Normal for the standby unit'],['show high-availability state']),R('off','off',0,'High availability is off (or no peer found).','HA off: HA disabled, or the HA1 control link / peer is missing.',['HA not configured','HA1 cable or peer down','Group ID mismatch'],['Check HA1 (and HA2 / HSCI) cables','show high-availability all']),R('solid red','red',0,'Both firewalls think they are active (split-brain).','HA red: non-functional / suspended, or split-brain.',['HA1 + backup links down','Peer unreachable'],['Restore the HA1 link; suspend one unit'])],
 TMP:[R('solid green','green',0,'Temperature is normal.','TMP green: normal.',['Normal'],['Nothing to do']),R('solid red','red',0,'The firewall is too hot.','TMP red: temperature outside the operating range.',['Blocked airflow','Room too hot','Fan failure'],['show system environmentals','Check inlet temperature and fans'])],
 ALM:[R('off','off',0,'No hardware alarm.','ALM off: no hardware failure.',['Normal'],['Nothing to do']),R('solid red','red',0,'A hardware part has failed.','ALM red: hardware failure — power supply, fan or disk.',['Power supply failed','Fan failed','Drive failure'],['show system environmentals','Check PWR1/PWR2 and FANS LEDs'])],
 FANS:[R('solid green','green',0,'Fans are working.','FANS green: all fans operating.',['Normal'],['Nothing to do']),R('solid red','red',0,'A fan has failed.','FANS red: one or more fans failed.',['Fan tray failed or removed'],['Replace the fan tray (hot-swap)'])],
 PWR1:[R('solid green','green',0,'Power supply 1 works.','PWR1 green: installed and OK.',['Normal'],['Nothing to do']),R('solid red','red',0,'Power supply 1 has failed or has no power.','PWR1 red: failed, or no input power.',['Cord unplugged','PSU failed'],['Check the cord, reseat or replace the PSU']),R('off','off',0,'No power supply in bay 1.','PWR1 off: not present.',['Bay empty'],['Install a PSU for redundancy'])],
};PA.PWR2=PA.PWR1.map(r=>({...r,beginner:r.beginner.replace('1','2'),expert:r.expert.replace('PWR1','PWR2').replace('bay 1','bay 2')}));
const FORTI:Record<string,LedRow[]>={/* FortiGate 100F QuickStart: front-panel LEDs */
 PWR:[R('solid green','green',0,'The FortiGate has power.','Power green: on.',['Normal'],['Nothing to do']),R('off','off',0,'No power.','Power off.',['Cords unplugged'],['Check the power cords'])],
 STATUS:[R('solid green','green',0,'FortiOS is running normally.','Status green: normal operation.',['Normal'],['Nothing to do']),R('blinking green','green',1,'The FortiGate is booting.','Status flashing green: booting / firmware loading.',['Boot'],['Wait']),R('off','off',0,'FortiOS is not running.','Status off: powered off or not booted.',['No power','Boot failure'],['Check power, then the console'])],
 HA:[R('solid green','green',0,'The HA cluster is healthy.','HA green: HA mode, cluster OK.',['Normal'],['Nothing to do']),R('solid red','red',0,'The HA cluster has a problem.','HA red: HA failover / heartbeat lost.',['Heartbeat cable down','Peer offline','Config mismatch'],['get system ha status','diagnose sys ha checksum cluster']),R('off','off',0,'Not in an HA cluster.','HA off: standalone mode.',['HA not configured'],['Nothing to do unless it should be clustered'])],
 ALARM:[R('off','off',0,'No alarms.','Alarm off.',['Normal'],['Nothing to do']),R('solid red','red',0,'A major alarm.','Alarm red: major hardware alarm.',['PSU / fan failure'],['get system status / diagnose hardware sysinfo'])],
};
const AP:Record<'cisco'|'aruba'|'unifi',LedRow[]>={
 cisco:[/* CW9166 hardware installation guide: status LED */R('solid green','green',0,'The access point is working and has joined its controller.','Green: normal operation, joined the controller (or Meraki cloud), radios up.',['Normal'],['Nothing to do']),
  R('blinking green','green',1,'The access point is starting up.','Blinking green: boot loader / image loading.',['Booting'],['Wait 2–3 minutes']),
  R('blinking green/amber','green',1,'The access point is looking for its controller.','Cycling green/red/amber: discovery — DHCP, CAPWAP discovery or no uplink.',['No uplink / switch port down','No DHCP or controller unreachable','Wrong VLAN on the switch port'],['Check the switch port (PoE, VLAN)','Check DHCP option 43 / DNS for the controller']),
  R('blinking amber','amber',2,'The access point does not get enough power.','Blinking amber: insufficient PoE (802.3bt needed for full radio set) or image download.',['Switch port gives 802.3at only','PoE budget exhausted'],['show power inline on the switch','Use an 802.3bt port or injector']),
  R('solid red','red',0,'The access point has failed.','Red: firmware failure — boot failed.',['Image corrupted','Hardware fault'],['Console: check boot messages; re-image']),
  R('off','off',0,'The access point has no power.','Off: no PoE / power, or LED disabled.',['Switch port has no PoE','Cable fault','LED turned off in config'],['Check PoE on the switch port and the cable'])],
 aruba:[/* AP-635 installation guide: SYS LED */R('solid green','green',0,'The access point is ready.','SYS green: ready, fully functional, no restrictions.',['Normal'],['Nothing to do']),
  R('blinking green','green',1,'The access point is starting up (or searching for its controller).','SYS flashing green: booting, not ready.',['Booting','No uplink / no controller'],['Wait; check the uplink and Central / controller reachability']),
  R('solid amber','amber',0,'The access point runs with reduced power.','SYS amber: restricted power mode (insufficient PoE) — some radios or USB disabled.',['802.3af/at instead of bt','PoE budget low'],['Use 802.3bt or a power injector']),
  R('solid red','red',0,'The access point has a system error.','SYS red: system error — attention required.',['Hardware / firmware fault'],['Check the AP console / Central events']),
  R('off','off',0,'The access point has no power.','SYS off: no power.',['No PoE'],['Check PoE and the cable'])],
 unifi:[/* UniFi LED guide (light ring) */R('solid white','white',0,'The access point is waiting to be adopted.','Steady white: factory default, ready for adoption.',['New / reset device'],['Adopt it in UniFi Network']),
  R('blinking white','white',2,'The access point is starting up or updating.','Flashing white: initialising; alternating white/blue: firmware upgrade.',['Boot','Upgrade'],['Wait — do not power off during an upgrade']),
  R('solid blue','blue',0,'The access point is adopted and working.','Steady blue: adopted, normal operation.',['Normal'],['Nothing to do']),
  R('blinking blue','blue',4,'Someone pressed Locate (or the AP lost its uplink).','Quickly flashing blue: Locate; blue with periodic flash: isolated (no uplink / mesh).',['Locate pressed','Uplink lost'],['Check the uplink; turn Locate off']),
  R('off','off',0,'The light ring is off.','LED disabled in the app, or no power.',['LED turned off','No PoE'],['Check PoE; the LED setting in UniFi Network'])],
};
const PHONE:LedRow[]=[/* Cisco IP Phone 8800 user guide: line and feature buttons */
 R('off','off',0,'This line is idle.','Line key off: line idle, no call.',['Normal'],['Nothing to do']),
 R('solid green','green',0,'You are on a call on this line.','Steady green: active call on this line.',['Call in progress'],['Nothing to do']),
 R('blinking green','green',1,'A call is on hold on this line.','Flashing green: held call.',['Call on hold'],['Press the line key to resume']),
 R('blinking amber','amber',2,'A call is ringing on this line.','Flashing amber: incoming call.',['Incoming call'],['Answer or decline']),
 R('solid red','red',0,'A shared line is busy on another phone.','Steady red: shared line in use remotely.',['Someone else is using the shared line'],['Wait or use another line']),
 R('blinking red','red',1,'A shared-line call is on hold elsewhere.','Flashing red: remote hold on a shared line.',['Held on another phone'],['Press the key to pick it up'])];
const PDU:LedRow[]=[/* APC AP88xx metered PDU: load / status */
 R('solid green','green',0,'The power strip is working; the load is normal.','Load OK: below the near-overload threshold.',['Normal'],['Nothing to do']),
 R('solid amber','amber',0,'The power strip is close to its limit.','Near overload: load above the warning threshold (≈80 % of the breaker).',['Too many devices on this bank'],['Move load to another PDU or bank']),
 R('solid red','red',0,'The power strip is overloaded.','Overload: phase or bank current at the critical threshold (default 90 % of the breaker); at 100 % the breaker trips.',['Too much load','Failover put both PSUs on one feed'],['Shed load now; balance A/B feeds']),
 R('off','off',0,'The power strip has no power.','No input power.',['Upstream breaker off','Inlet unplugged'],['Check the inlet and the upstream breaker'])];
/* ORv3 / HPR power shelf: a rectifier shelf, not a PDU. The lab model mirrors the shelf's facility panel (AC, DC and Alarm LEDs,
   alarms from dc/powerMeter); LED names and colours vary by shelf vendor. */
const SHELF:Record<'AC'|'DC'|'ALM',LedRow[]>={
 AC:[R('solid green','green',0,'The shelf has AC input.','AC input present (415 V 3Φ from the rack feed).',['Normal'],['Nothing to do']),
  R('off','off',0,'The shelf has no AC input.','No AC input: the rack feed or its upstream breaker is off; the other shelves now carry the busbar.',['Feed lost','Upstream breaker off'],['Check the rack feed and its breaker'])],
 DC:[R('solid green','green',0,'The shelf is powering the busbar.','48/50 V DC output on the rack busbar.',['Normal'],['Nothing to do']),
  R('off','off',0,'The shelf is not powering the busbar.','No DC output.',['No AC input','Shelf off'],['Check AC input, then the shelf'])],
 ALM:[R('off','off',0,'The shelf has no alarms.','No shelf alarms.',['Normal'],['Nothing to do']),
  R('solid red','red',0,'The shelf has an alarm.','Shelf alarm: overloaded, below N+1 (the load needs every PSU module), a PSU module disabled or failed, or modules over temperature — the alarms its facility panel lists.',['Load above N+1 capacity','PSU module disabled or failed','High inlet temperature'],['Open the shelf facility panel → Alarms','Enable or replace the module, or move load'])],
};
const NIC:LedRow[]=[/* Dell PowerEdge / Broadcom / Intel NIC port LEDs */
 R('off','off',0,'No network link on this server port.','NIC link LED off: no link — cable, switch port, or speed/FEC mismatch.',['Cable unplugged','Switch port shut','Speed / FEC / optic mismatch'],['ethtool <nic> on the server','Check the switch side']),
 R('solid green','green',0,'The server port is linked at full speed.','Link green: link at the port\'s maximum speed.',['Normal'],['Nothing to do']),
 R('blinking green','green',4,'The server port is linked and passing traffic.','Activity blinking: frames sent / received.',['Normal'],['Nothing to do']),
 R('solid amber','amber',0,'The server port is linked at a lower speed.','Link amber: link below maximum speed (e.g. 10 G on a 25 G NIC).',['Switch port configured lower','Cable / optic limits speed'],['Check both ends\' speed settings'])];
function deviceRows(d:Device,name:string):LedRow[]|undefined{
 const br=panelSpec(d).brand,mk=d.modelKey??d.reference??'';
 if(/arista-7368/.test(mk)){const r=ledRole(name);return r==='SYS'?ARISTA_7368.SYS:r==='FAN'?ARISTA_7368.FAN:r==='PSU'?ARISTA_7368.PSU:undefined;}
 if(/arista-710p/.test(mk)&&ledRole(name)==='SYS')return ARISTA_710P_SYS;
 if(/palo alto/i.test(br))return PA[name];if(/fortinet/i.test(br))return FORTI[name];
 if(d.kind==='ap'&&/^STATUS$/.test(name))return AP[/ubiquiti|unifi/i.test(br)?'unifi':/aruba|hpe/i.test(br)?'aruba':'cisco'];
 if(/^LINE\d+$/.test(name))return PHONE;
 if(isPowerShelf(d))return (SHELF as Record<string,LedRow[]>)[name];
 if(isPdu(d)&&/^STATUS$/.test(name))return PDU;
}
export const DEVICE_LED_TABLES={PA,FORTI,AP,PHONE,PDU,SHELF,NIC};

/* ───────────── port LEDs ───────────── */
const P_OFF=R('off','off',0,'No link on this port.','No carrier: nothing plugged in, the far end is off or shut, a bad cable / optic, or a speed/FEC mismatch.',['Nothing connected','Far end off or shut down','Cable or optic fault','Speed / FEC / media mismatch'],['Check the cable and the far end','show interfaces status / transceiver detail']);
const P_UP=R('solid green','green',0,'Link is up.','Physical link established; no traffic right now.',['Normal'],['Nothing to do']);
const P_ACT=R('blinking green','green',4,'Link is up and traffic is flowing.','Activity: the blink rate follows the traffic.',['Normal'],['Nothing to do']);
const P_LOC=R('blinking blue','blue',2,'Locate: someone is marking this port.','Port locator on: both port LEDs blink blue at 2 Hz (port card Locate / locator-led interface …).',['A technician is finding this port'],['Turn the port beacon off after the work']);
/** v49 A136/A142/A147: port LED rows per family. Catalyst (C9300 HIG, STAT mode) and Arista (QSG App. A) are confirmed; the other
    families keep the generic table, marked as typical until each model's HIG is checked. */
export const PORT_ROWS:Record<LedFamily,LedRow[]>={
 cisco:[P_OFF,P_UP,P_ACT,
  R('alternating green/amber','amber',1,'The link has errors.','Alternating green-amber: link fault — error frames can affect connectivity (excessive collisions, CRC, alignment or jabber errors).',['Bad cable or connector','Duplex mismatch','Failing optic / NIC'],['show interfaces … counters errors','Replace the cable, check duplex on both ends']),
  R('solid amber','amber',0,'Spanning tree is blocking this port (not forwarding).','Amber: port blocked by STP and not forwarding data (C9300 HIG). An administratively shut port is OFF, not amber. The lab also shows err-disabled ports amber — that mapping is not in the C9300 HIG (older Catalyst guides list it).',['STP blocking (redundant path)','err-disabled (lab convention, not in the C9300 HIG)'],['show spanning-tree interface …','show interfaces status (err-disabled?)']),
  R('blinking amber','amber',1,'Spanning tree is blocking this port.','Blinking amber: port blocked by STP and only receiving control frames (BPDUs).',['Redundant path — STP prevents a loop (normal)','Wrong root bridge'],['show spanning-tree interface …','Check the root bridge placement']),
  P_LOC],
 arista:[P_OFF,P_UP,P_ACT,
  R('solid amber','amber',0,'The port is disabled in software.','Yellow: port software disabled (shutdown / errdisabled).',['shutdown','errdisable'],['show interfaces status errdisabled','no shutdown once fixed']),
  R('blinking amber','amber',1,'The port failed its diagnostics.','Flashing yellow: port failed diagnostics.',['Port / PHY hardware fault'],['Move the link to another port','Open a support case']),
  P_LOC],
 ...Object.fromEntries((['juniper','aruba','unifi','nvidia','meta','generic'] as LedFamily[]).map(f=>[f,[P_OFF,P_UP,P_ACT,
  R('solid amber','amber',0,'The port has a fault or is disabled.','Port fault / disabled (typical; not yet confirmed against this model\'s HIG).',['Port administratively down','Port fault'],['show interfaces status']),
  R('blinking amber','amber',2,'The port was shut down by the switch because of a problem.','Err-disabled: BPDU guard, port security, link flap, UDLD, or a PoE fault (typical; check this model\'s HIG).',['BPDU guard tripped (a switch was plugged into an edge port)','Port-security violation','Link flapping','Unsupported transceiver'],['show interfaces status err-disabled','Fix the cause, then shut / no shut (or wait for errdisable recovery)']),
  P_LOC]])),
} as Record<LedFamily,LedRow[]>;

const lookOf=(p:LedPattern)=>p.colour==='off'?'off':p.alt?`alternating ${p.alt}/${p.colour}`:`${p.hz?'blinking':'solid'} ${p.colour}`;
const pick=(rows:LedRow[],look:string)=>rows.find(r=>r.look===look)??rows.find(r=>look.endsWith(r.colour)&&r.colour!=='off')??rows.find(r=>r.look.split(' ').pop()===look.split(' ').pop());
const say=(r:LedRow,level:Level)=>level==='beginner'?r.beginner:level==='intermediate'?`${r.beginner} ${r.expert}`:r.expert;

/** Catalyst MODE button cycle: what the port LEDs show in each mode (Cisco C9200/C9300 HIG). */
export const CATALYST_MODES=[{mode:'STAT',meaning:'link / activity (default)'},{mode:'SPEED',meaning:'off 10 Mb/s · green 100 Mb/s · single green flash (100 ms on / 1900 ms off) 1 Gb/s · blinking twice 2.5/5/10 Gb/s'},{mode:'DUPLX',meaning:'green full duplex · off half'},{mode:'STACK',meaning:'stack member number (1–8) on the first ports'},{mode:'PoE',meaning:'green power on · amber denied/fault · alternating amber/green error'}] as const;

/** What one LED means right now: `ledId` is 'led:SYST' (system) or 'port:<slot>' (port LED), on device `devId`. */
export function ledMeaning(b:Board,devId:string,ledId:string,level:Level='beginner',lookHint?:string,rt?:unknown):LedMeaning|undefined{
 const d=at(b,devId);
 // a faceplate shown for a device that is not on this board (catalog / tray previews): explain the look from the generic tables
 if(!d){if(!lookHint)return;const port=ledId.startsWith('port:'),name=ledId.replace(/^(led|port):/,''),rows=port?PORT_ROWS.generic:TABLE[ledRole(ledId)],row=pick(rows,lookHint)??(port?undefined:pick(TABLE.SYS,lookHint));if(!row)return;
  return {id:ledId,device:devId,title:port?`${name} port LED`:`${name} LED`,look:lookHint,rowLook:row.look,colour:row.colour,hz:row.hz,meaning:say(row,level),causes:row.causes,check:row.check,related:{kind:port?'port':'system'}};}
 const fam=familyOfBrand(panelSpec(d).brand),model=panelSpec(d).model;
 if(ledId.startsWith('port:')){
  const p=ledId.slice(5);if(!ports(d).includes(p))return;const st=portStat(b,d,p),pl=portLinkLed(fam,model,(st.state??'notconnect') as never,{speed:st.speed,util:st.counters?.util,reason:st.reason});
  const look=lookHint??lookOf(pl),row=pick(d.kind==='server'?NIC:isNexusModel(model)?NEXUS_PORT:PORT_ROWS[fam],look);if(!row)return;
  const name=portDisplayName(d,p);let live:string|undefined;
  let ed:{cause?:string;since?:string}|undefined;try{ed=(detailFn?.(b,rt,d.id,p)??(rt as {portDetail?:(dev:string,port:string)=>{status?:{errDisabled?:ErrDis}}|undefined}|undefined)?.portDetail?.(d.id,p))?.status?.errDisabled;}catch{ed=undefined;}
  const CAUSE:Record<string,string>={'bpduguard':'BPDU guard','psecure-violation':'port security','link-flap':'link flap','udld':'UDLD','gbic-invalid':'an unsupported transceiver','loopback':'loopback detection','storm-control':'storm control','inline-power':'a PoE fault','arp-inspection':'dynamic ARP inspection','dhcp-rate-limit':'DHCP snooping rate limit'};
  if(ed||(st.state as string)==='err-disabled'||/err/.test(String(st.reason??'')))live=`${name} err-disabled${ed?.cause?` by ${CAUSE[ed.cause]??ed.cause}`:st.reason?`: ${st.reason}`:''}${ed?.since?` at ${ed.since}`:''}`;
  else if(st.state==='up')live=`${name} up at ${st.speed>=1000?`${st.speed/1000} Gb/s`:`${st.speed} Mb/s`}${st.counters?.util?` · ${Math.round(st.counters.util)} % busy`:''}`;
  else if(st.state==='disabled')live=`${name} is administratively shut down`;
  else if(st.reason)live=`${name}: ${st.reason}`;
  return {id:ledId,device:d.id,title:`${name} port LED`,look,rowLook:row.look,colour:row.colour,hz:pl.hz,meaning:say(row,level),causes:row.causes,check:row.check,...(live?{live}:{}),related:{kind:'port',ref:p}};
 }
 const role=ledRole(ledId);let ls;try{ls=ledState(b,d,ledId.startsWith('led:')?ledId:`led:${ledId}`);}catch{ls=undefined;}
 const look=(lookHint??ls?.look??'off').replace(/^solid off$/,'off'),bare=ledId.replace(/^led:/,'').replace(/#\d+$/,'');const rows=deviceRows(d,bare)??(role==='SYS'&&isNexusModel(panelSpec(d).model)?NEXUS_SYS:undefined)??VENDOR[fam]?.[role]??TABLE[role];const row=pick(rows,look)??pick(TABLE.SYS,look);if(!row)return;
 const name=ledId.replace(/^led:/,'');
 return {id:ledId,device:d.id,title:`${name} LED`,look,rowLook:row.look,colour:row.colour,hz:ls?.blink&&ls.hz&&!lookHint?ls.hz:row.hz,meaning:say(row,level),causes:row.causes,check:row.check,...(ls?.meaning?{live:ls.meaning}:{}),
  related:{kind:role==='PSU'||role==='PWR'?'psu':role==='FAN'||role==='ENV'||role==='TMP'?'fan':role==='STACK'||role==='MST'?'stack':role==='POE'?'poe':'system'}};
}
/** Table blink rate (Hz) of a status LED look on this device — what the 3D and 2D renderers use when the live state carries
    no vendor-specific rate (boot sequence / UniFi patterns carry their own). */
export function ledTableHz(d:Device,name:string,look:string):number{if(!look.startsWith('blinking'))return 0;const fam=familyOfBrand(panelSpec(d).brand),role=ledRole(name);
 const rows=deviceRows(d,name.replace(/^led:/,''))??(role==='SYS'&&isNexusModel(panelSpec(d).model)?NEXUS_SYS:undefined)??VENDOR[fam]?.[role]??TABLE[role];return (pick(rows,look)??pick(TABLE.SYS,look))?.hz||1;}
/** Every LED table row, for coverage tests: role → looks. */
export const LED_TABLE=TABLE;
