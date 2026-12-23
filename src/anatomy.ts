/* Device anatomy: every visible part of a model (status LEDs, PSU and fan bays, console/management/USB,
   buttons, modules, port groups, drives, BMC, ground lug, airflow labels) with what it is, why it exists and
   what its states mean — positioned on the same panelSpec(front/rear) drawings the 2D and 3D use. LED looks
   are computed from live board state. LED meanings follow each vendor's public hardware guides; simplified. */
import {activityHz,disabledPort,ledFamily,linkColour,statusLedAt} from './ledBehavior.ts';
import type {Board,Device} from './board.ts';
import {panelSpec,C9407R_SLOTS,BEACON_LEGENDS,type Extra,type Jack,type PanelSpec,modSig,modKey,MODULE_BAYS,bayCard,moduleOptions as cardOptions,type ModuleCard} from './panels.ts';
import {deviceOnline,fanBays,psuBays,thermalShutdown,psuUnderpowered,psuCapacity,poweredDownModules} from './hardware.ts';
import {powerProfile} from './power.ts';
import {isPdu} from './service.ts';
import {pduMeter,shelfMeter,isPowerShelf} from './dc/powerMeter.ts';
import {airflowProblems,psuSpec} from './psuSpec.ts';
import {poePort,poeSummary,portStat} from './portTelemetry.ts';
import {carrier,ports} from './board.ts';
import {UNIFI_LED,unifiState,isNexusModel} from './ledBehavior.ts';
import {physicalPortForSlot} from './physicalPorts.ts';

export type ComponentKind='led'|'psu'|'fan'|'console'|'mgmt'|'usb'|'button'|'module'|'port-group'|'label'|'ground'|'airflow'|'sfp-cage-group'|'drive'|'bmc'|'power-inlet';
export type ComponentState={state:string;look:string;meaning:string};
export type Component={id:string;kind:ComponentKind;label:string;side:'front'|'rear';x:number;y:number;w:number;h:number;what:string;why:string;states?:ComponentState[];hotSwap?:boolean;failable?:boolean};
export type LedLook={look:string;color:string;blink:boolean;meaning:string;/** Blink rate (Hz) when blinking (activity from port counters, vendor patterns). */hz?:number};

type D=Pick<Device,'kind'|'reference'|'modelKey'>;
const GREEN='#2fd27a',AMBER='#f2a531',RED='#e0473a',BLUE='#3b82f6',OFF='#23292d';

/* ---------------- modules (expansion slots that carry ports) ---------------- */
/** Field-replaceable module that carries this port, e.g. 'PIM3', 'LC5', 'NM', 'PIC2'; undefined for fixed ports. */
export function moduleOfPort(d:D,port:string):string|undefined{
 const m=d.modelKey,j=panelSpec(d).jacks.find(x=>x.slot===port);if(!j)return;
 if(j.module)return j.module;
 if(m==='minipack'||m==='minipack2'){const n=(j.label.match(/PIM(\d+)\//)??j.label.match(/^eth(\d+)\//))?.[1];return n?`PIM${n}`:undefined;}
 if(m==='backpack'){const n=(j.label.match(/LC(\d+)\//)??j.label.match(/^eth(\d+)\//))?.[1];return n?`LC${n}`:undefined;}
 if(m==='arista-7368x4'){const n=j.label.match(/^Ethernet(\d+)\//)?.[1];return n?`LC${n}`:undefined;}
 if((m==='c9300-48p'||(!m&&d.kind==='switch'&&!d.reference))&&/^(Te|Gi|Twe|Fo)1\/1\//.test(j.label))return 'NM';
 if(m==='gb300-compute-tray'){const cx=j.label.match(/^CX8 (\d)/)?.[1];if(cx)return `CX8-${cx}`;if(/^DPU/.test(j.label))return 'DPU';}
 if(m==='c9200-48p'&&/^(TenGigabitEthernet|GigabitEthernet)1\/1\//.test(j.label))return 'NM';
 if(m==='c9300x-48hx'&&/^(TwentyFiveGigE1|HundredGigE1|TenGigabitEthernet1)\/1\//.test(j.label))return 'NM';
 if(m==='ex4400-48p'&&/^xe-0\/2\//.test(j.label))return 'EM';
 if(m==='ex4300-48p'&&/^xe-0\/2\//.test(j.label))return 'PIC2';
}
/** Module bays of a model with their default part numbers. */
export function moduleSlots(d:D):{slot:string;model:string}[]{
 const bays=MODULE_BAYS[modKey(d)];
 if(bays)return bays.map(b=>{const c=bayCard(d,b.bay)!;return {slot:b.bay,model:c.kind==='blank'?`${c.pid} · ${c.label} (empty)`:`${c.pid} (${c.label})`};});
 const m=d.modelKey,range=(p:string,n:number,model:string)=>Array.from({length:n},(_,i)=>({slot:`${p}${i+1}`,model}));
 if(m==='minipack')return range('PIM',8,'PIM-16Q (16 × 100G QSFP28)');
 if(m==='minipack2')return range('PIM',8,'PIM-16Q2 (16 × 200G QSFP56)');
 if(m==='backpack')return range('LC',8,'Backpack line card (16 × 100G)');
 if(m==='arista-7368x4')return range('LC',8,'7368X4-16C (16 × 100G QSFP28)');
 if(m==='c9300-48p'||(!m&&d.kind==='switch'&&!d.reference))return [{slot:'NM',model:'C9300-NM-8X (8 × 10G SFP+)'}];
 if(m==='ex4300-48p')return [{slot:'PIC2',model:'EX-UM-4X4SFP (4 × 10G SFP+)'}];
 if(m==='gb300-compute-tray')return [...[1,2,3,4].map(i=>({slot:`CX8-${i}`,model:'ConnectX-8 SuperNIC (800G OSFP)'})),{slot:'DPU',model:'BlueField-3 DPU (2 × 200G)'},{slot:'GPU-BOARD',model:'4 × Blackwell Ultra + 2 × Grace on cold plates'}];
 if(m==='gb300-nvswitch-tray')return [{slot:'CARTRIDGE',model:'NVLink 5 copper cable cartridge (rear spine)'}];
 if(m==='c9200-48p')return [{slot:'NM',model:'C9200-NM-4X (4 × 10G SFP+)'}];
 if(m==='c9300x-48hx')return [{slot:'NM',model:'C9300X-NM-8Y (8 × 1/10/25G SFP28)'}];
 if(m==='ex4400-48p')return [{slot:'EM',model:'EX4400-EM-4Y (4 × 1/10/25G SFP28)'}];
 if(m==='c9407r')return C9407R_SLOTS.map(s=>({slot:s.slot,model:s.kind==='blank'?`${s.model} (empty)`:s.model}));
 if(m==='c8300-2n2s-4t2x')return [...['NIM1','NIM2'].map(b=>{const c=bayCard(d,b);return {slot:b,model:c&&c.kind!=='blank'?`${c.pid} · ${c.label}`:'NIM (empty)'};}),{slot:'SM1',model:'SM (empty)'},{slot:'SM2',model:'SM (empty)'}];
 return [];
}
export const moduleInstalled=(d:Device,slot:string)=>d.hw?.modules?.find(x=>x.slot===slot)?.installed??true;

/* ---------------- LED meanings per legend ---------------- */
const LED_INFO:Record<string,{what:string;states:ComponentState[]}>={
 SYST:{what:'System LED (Cisco Catalyst)',states:[{state:'ok',look:'solid green',meaning:'System operating normally'},{state:'boot',look:'blinking green',meaning:'POST / IOS XE booting'},{state:'fault',look:'solid amber',meaning:'System powered but a fault (PSU, fan, temperature) is present'},{state:'off',look:'off',meaning:'No power'}]},
 STAT:{what:'Port-status mode LED (Cisco)',states:[{state:'selected',look:'solid green',meaning:'Port LEDs show link status (default mode; press MODE to cycle)'},{state:'off',look:'off',meaning:'Another mode is selected'}]},
 SPD:{what:'Speed mode LED (Cisco)',states:[{state:'selected',look:'solid green',meaning:'Port LEDs show speed (off 10M, 1 blink 100M, 2 blinks 1G)'},{state:'off',look:'off',meaning:'Not selected'}]},
 PoE:{what:'PoE mode LED (Cisco)',states:[{state:'off',look:'off',meaning:'PoE mode not selected, no PoE fault'},{state:'fault',look:'blinking amber',meaning:'PoE fault or power budget exceeded on a port'},{state:'selected',look:'solid green',meaning:'Port LEDs show PoE status'}]},
 SYS:{what:'System LED',states:[{state:'ok',look:'solid green',meaning:'Routing engine/OS running normally'},{state:'boot',look:'blinking green',meaning:'Booting'},{state:'off',look:'off',meaning:'No power or halted'}]},
 ALM:{what:'Alarm LED (Juniper)',states:[{state:'ok',look:'off',meaning:'No alarms'},{state:'minor',look:'solid amber',meaning:'Minor alarm (e.g. one PSU or fan missing)'},{state:'major',look:'solid red',meaning:'Major alarm (e.g. overtemperature)'}]},
 MST:{what:'Master LED (Juniper Virtual Chassis)',states:[{state:'master',look:'solid green',meaning:'This member is the Virtual Chassis primary / standalone'},{state:'off',look:'off',meaning:'Backup or linecard member'}]},
 STS:{what:'Status LED (Cisco Nexus)',states:[{state:'ok',look:'solid green',meaning:'All diagnostics pass'},{state:'boot',look:'blinking green',meaning:'Booting'},{state:'fault',look:'solid amber',meaning:'Minor fault: PSU/fan redundancy lost'}]},
 ENV:{what:'Environment LED (Cisco Nexus)',states:[{state:'ok',look:'solid green',meaning:'Fans and power supplies OK'},{state:'fault',look:'solid amber',meaning:'A fan or PSU has failed or is missing'}]},
 BEACON:{what:'Beacon LED (blue)',states:[{state:'off',look:'off',meaning:'Beacon off'},{state:'on',look:'blinking blue',meaning:'Beacon on — someone is asking you to find this box'}]},
 BCN:{what:'Beacon / locator LED',states:[{state:'off',look:'off',meaning:'Beacon off'},{state:'on',look:'blinking blue',meaning:'Beacon on — someone is asking you to find this box'}]},
 LOCATOR:{what:'Locator LED',states:[{state:'off',look:'off',meaning:'Off'},{state:'on',look:'blinking blue',meaning:'Locator on'}]},
 LOC:{what:'Locator LED',states:[{state:'off',look:'off',meaning:'Off'},{state:'on',look:'blinking blue',meaning:'Locator on'}]},
 ID:{what:'Identify (UID) LED',states:[{state:'off',look:'off',meaning:'Off'},{state:'on',look:'blinking blue',meaning:'Identify requested from the BMC or front button'}]},
 HEALTH:{what:'Health LED (HPE Aruba)',states:[{state:'ok',look:'solid green',meaning:'Normal'},{state:'boot',look:'blinking green',meaning:'Booting'},{state:'fault',look:'solid amber',meaning:'Fault'}]},
 HLTH:{what:'Health LED',states:[{state:'ok',look:'solid green',meaning:'Normal'},{state:'fault',look:'solid amber',meaning:'Fault'}]},
 FAN:{what:'Fan status LED',states:[{state:'ok',look:'solid green',meaning:'All fan trays present and spinning'},{state:'fault',look:'solid amber',meaning:'A fan tray failed or is missing'}]},
 PSU:{what:'Power-supply status LED',states:[{state:'ok',look:'solid green',meaning:'All PSUs present and healthy'},{state:'fault',look:'solid amber',meaning:'A PSU failed, lost input or is missing'}]},
 PSU1:{what:'PSU 1 status LED',states:[{state:'ok',look:'solid green',meaning:'PSU 1 OK'},{state:'fault',look:'solid amber',meaning:'PSU 1 failed or missing'}]},
 PSU2:{what:'PSU 2 status LED',states:[{state:'ok',look:'solid green',meaning:'PSU 2 OK'},{state:'fault',look:'solid amber',meaning:'PSU 2 failed or missing'}]},
 SCM:{what:'System control module LED (Meta/OCP)',states:[{state:'ok',look:'solid green',meaning:'SCM/BMC up'},{state:'off',look:'off',meaning:'SCM down'}]},
 SMB:{what:'Switch main board LED (Meta/OCP)',states:[{state:'ok',look:'solid green',meaning:'ASIC board powered'}]},
 FC:{what:'Fabric-card LED (Backpack)',states:[{state:'ok',look:'solid green',meaning:'All fabric cards up'},{state:'fault',look:'solid amber',meaning:'A fabric card failed'}]},
 PWR:{what:'Power LED',states:[{state:'ok',look:'solid green',meaning:'Powered on'},{state:'off',look:'off',meaning:'Powered off or no input'}]},
 STATUS:{what:'Status LED',states:[{state:'ok',look:'solid green',meaning:'Healthy'},{state:'boot',look:'blinking green',meaning:'Booting'},{state:'fault',look:'solid amber',meaning:'Fault'}]},
 EN:{what:'USB console LED (Cisco)',states:[{state:'off',look:'off',meaning:'USB console not in use'},{state:'on',look:'solid green',meaning:'The USB console is active; the RJ-45 console is disabled'}]},
 'SSD ACT':{what:'SSD activity LED',states:[{state:'off',look:'off',meaning:'No drive activity'},{state:'activity',look:'blinking green',meaning:'Drive activity'}]},
 LINK:{what:'SFP redundancy-port link LED',states:[{state:'off',look:'off',meaning:'No link'},{state:'up',look:'solid green',meaning:'Link up'}]},
 VPN:{what:'VPN LED (Cradlepoint)',states:[{state:'off',look:'off',meaning:'No VPN'},{state:'vpn',look:'solid blue',meaning:'Connected to an active VPN'},{state:'captive',look:'solid green',meaning:'Connected to a remote (captive) modem over a WAN port'}]},
 MC400:{what:'Plug-in modem LED (Cradlepoint)',states:[{state:'off',look:'off',meaning:'No removable modem detected'},{state:'up',look:'solid green',meaning:'Modem has an active connection'},{state:'fault',look:'blinking amber',meaning:'Data connection error'}]},
 MODEM:{what:'Internal modem LED (Cradlepoint)',states:[{state:'up',look:'solid green',meaning:'Active WAN connection'},{state:'standby',look:'solid yellow',meaning:'Modem is not active'},{state:'off',look:'off',meaning:'Modem not connected'}]},
 'WI-FI':{what:'Wi-Fi LED (Cradlepoint)',states:[{state:'on',look:'solid blue',meaning:'Wi-Fi is on'},{state:'off',look:'off',meaning:'Wi-Fi is off'}]},
 HA:{what:'High-availability LED',states:[{state:'active',look:'solid green',meaning:'HA active (or standalone)'},{state:'off',look:'off',meaning:'HA not configured'}]},
 GPU:{what:'GPU tray status LED',states:[{state:'ok',look:'solid green',meaning:'All accelerators healthy'},{state:'fault',look:'solid amber',meaning:'An accelerator reports an error'}]},
 NIC:{what:'Network activity LED',states:[{state:'ok',look:'solid green',meaning:'Links up'},{state:'off',look:'off',meaning:'No link'}]},
 HDD:{what:'Drive activity/fault LED',states:[{state:'ok',look:'solid green',meaning:'Drives healthy'},{state:'fault',look:'solid amber',meaning:'A drive failed'}]},
 STACK:{what:'Stack LED (ring health, simplified)',states:[{state:'full',look:'solid green',meaning:'Both stack ports up: stack ring complete'},{state:'half',look:'solid amber',meaning:'One stack link down: half ring, no stack-link redundancy'},{state:'off',look:'off',meaning:'Standalone (no stack cables)'}]},
 AC:{what:'AC input LED',states:[{state:'ok',look:'solid green',meaning:'AC input present'},{state:'off',look:'off',meaning:'No AC input'}]},
 DC:{what:'48 V DC output LED',states:[{state:'ok',look:'solid green',meaning:'Busbar energised'},{state:'off',look:'off',meaning:'No output'}]},
 CHG:{what:'BBU charge LED',states:[{state:'ok',look:'solid green',meaning:'Batteries charged'},{state:'charging',look:'blinking green',meaning:'Charging'}]},
 BKP:{what:'Backup-active LED',states:[{state:'off',look:'off',meaning:'On utility power'},{state:'on',look:'solid amber',meaning:'Discharging — carrying the rack'}]},
};

/* ---------------- component builders ---------------- */
const inBounds=(s:PanelSpec,r:{x:number;y:number;w:number;h:number})=>{const x=Math.max(-s.w/2,r.x),y=Math.max(-s.h/2,r.y);return {x,y,w:Math.max(.5,Math.min(s.w/2,r.x+r.w)-x),h:Math.max(.5,Math.min(s.h/2,r.y+r.h)-y)};};
const box=(rs:{x:number;y:number;w:number;h:number}[])=>{const x=Math.min(...rs.map(r=>r.x)),y=Math.min(...rs.map(r=>r.y));return {x,y,w:Math.max(...rs.map(r=>r.x+r.w))-x,h:Math.max(...rs.map(r=>r.y+r.h))-y};};
const CONN_TXT:Record<string,string>={RJ45:'RJ-45 copper','SFP+':'SFP+ (10G)',SFP28:'SFP28 (10/25G)',SFP:'SFP (1G)',QSFP:'QSFP28 (100G)',QSFP28:'QSFP28 (100G)',QSFP56:'QSFP56 (200G)','QSFP-DD':'QSFP-DD (400G)',LC:'LC duplex adapter'};

function faceComponents(d:D,s:PanelSpec,side:'front'|'rear'):Component[]{
 const out:Component[]=[],add=(c:Omit<Component,'side'|'x'|'y'|'w'|'h'>&{x:number;y:number;w:number;h:number})=>out.push({...c,side,...inBounds(s,c)});
 const p=`${side}:`;
 // Status LEDs, in the same order the decal labels them.
 const leds=s.extras.filter(e=>e.kind==='led').sort((a,b)=>a.x-b.x||a.y-b.y);
 leds.forEach((e,i)=>{const name=s.legend?.[i]??e.label??(leds.length===1?'STATUS':`LED${i+1}`),info=LED_INFO[name]??LED_INFO.STATUS,beacon=BEACON_LEGENDS.has(name);
  add({id:beacon?BEACON_LED_ID:`led:${name}`,kind:'led',label:beacon?`${name} LED (beacon, blue)`:`${name} LED`,x:e.x,y:e.y,w:e.w,h:e.h,what:info.what,why:'Read it first when walking up to the box: it summarises health without a console.',states:info.states});});
 // Jacks: console / management / USB / BMC / power inlets / data-port groups.
 const groups=new Map<string,Jack[]>();
 s.jacks.forEach((j,i)=>{
  const L=j.label,id=`${p}jack${i}`;
  if(/console|debug|vga/i.test(L)&&(j.conn==='management'||j.type==='usb'||j.type==='blank'||j.type==='rj45'))add({id,kind:'console',label:L,x:j.x,y:j.y,w:j.w,h:j.h,what:/vga/i.test(L)?'Local video console (VGA)':/usb/i.test(L)||j.type==='usb'?'USB console / debug port':'Serial console (RS-232 on RJ-45)',why:'Out-of-band CLI access for first boot, recovery and when the network is down. Use a rollover/USB serial cable; 9600 8N1 on Cisco, 115200 on many OCP boxes.'});
  else if(d.kind==='server'&&/\b(idrac|ilo|bmc)\b/i.test(L))add({id,kind:'bmc',label:L,x:j.x,y:j.y,w:j.w,h:j.h,what:'Baseboard management controller NIC (iDRAC / iLO / OpenBMC)',why:'Remote power control, sensors, virtual console and firmware updates, independent of the host OS.'});
  else if(/inlet|power input|power cube|dc power|ac input|usb-c power/i.test(L))add({id,kind:'power-inlet',label:L,x:j.x,y:j.y,w:j.w,h:j.h,what:'Power input',why:'Where facility power enters the device. Feed PSU 1 and PSU 2 from different PDUs (A/B) for redundancy.'});
  else if(j.type==='usb')add({id,kind:'usb',label:L,x:j.x,y:j.y,w:j.w,h:j.h,what:'USB port',why:'Load images/configs, or recover the device from a USB stick; on some models it is also a console.'});
  else if(j.conn==='management')add({id,kind:'mgmt',label:L,x:j.x,y:j.y,w:j.w,h:j.h,what:'Out-of-band management Ethernet',why:'A separate management network keeps you in control when the data plane is broken. Connect it to the OOB switch, not to a production port.'});
  else if(j.type!=='blank'){const k=`${j.conn}|${moduleOfPort(d,j.slot??'')??''}`;(groups.get(k)??groups.set(k,[]).get(k)!).push(j);}
 });
 for(const [k,js] of groups){const [conn,mod]=k.split('|'),b=box(js),cage=js[0].type==='sfp'||js[0].type==='qsfp';
  add({id:`${p}ports:${conn}${mod?':'+mod:''}`,kind:cage?'sfp-cage-group':'port-group',label:`${js.length} × ${CONN_TXT[conn]??conn}${mod?` · ${mod}`:''} (${js[0].label.split(' ')[0]}…${js[js.length-1].label.split(' ')[0]})`,...b,
   what:cage?'Transceiver cages: insert an optic or DAC, then cable it':js[0].type==='lc'?'LC fibre adapters':'RJ-45 copper data ports',why:cage?'Uplinks/fabric links need speed and distance copper cannot reach; the pluggable module chooses the medium.':'Access ports for endpoints; on PoE models they also power phones and APs.',
   states:js[0].type==='lc'?undefined:[{state:'off',look:'off',meaning:'No link'},{state:'up',look:'solid green',meaning:'Link up'},{state:'activity',look:'blinking green',meaning:'Link up, passing traffic'},{state:'blocked',look:'solid amber',meaning:'Disabled, err-disabled or STP blocking'},{state:'fault',look:'alternating green/amber',meaning:'Link fault (errors, mismatch)'},...(s.poe?[{state:'poe',look:'amber PoE LED',meaning:'PoE fault / denied (budget)'}]:[])]});}
 // Extras: PSUs, fans, modules, drives, buttons, ground, airflow, labels.
 const mods=moduleSlots(d);
 s.extras.forEach((e:Extra,i)=>{
  const t=e.text??'',id=`${p}x${i}`;
  if(e.kind==='psu'){const n=Number(t.match(/(\d+)/)?.[1]??i+1),pr=powerProfile(d),ps=psuSpec(d),pid=ps&&ps.pid!=='generic'?ps.pid:undefined;add({id:`psu:${n}`,kind:'psu',label:`PSU ${n}${pid?` · ${pid}`:''}${pr.psuW?` · ${pr.psuW} W`:''}`,x:e.x,y:e.y,w:e.w,h:e.h,what:'Hot-swap power supply',why:'Two or more supplies on separate feeds keep the device up when one PSU or one PDU fails (N+1 / A+B).',hotSwap:true,failable:true,states:[{state:'ok',look:'solid green',meaning:'Input OK, output OK'},{state:'noinput',look:'solid amber',meaning:'Installed but no AC input / failed'},{state:'off',look:'off',meaning:'Not installed or device off'}]});}
  else if(e.kind==='module'&&/^FAN\s*(\d+)/i.test(t)){const n=Number(t.match(/(\d+)/)![1]);add({id:`fan:${n}`,kind:'fan',label:`Fan tray ${n}`,x:e.x,y:e.y,w:e.w,h:e.h,what:'Hot-swap fan tray',why:'Moves air front-to-back (or back-to-front) through the chassis; one failed tray is tolerated, temperature rises until it is replaced.',hotSwap:true,failable:true,states:[{state:'ok',look:'solid green',meaning:'Spinning at speed'},{state:'fault',look:'solid amber',meaning:'Failed or removed'}]});}
  else if(e.kind==='module'&&/^BBU\s*(\d+)/i.test(t)){const n=Number(t.match(/(\d+)/)![1]);add({id:`psu:${n}`,kind:'psu',label:`BBU module ${n}`,x:e.x,y:e.y,w:e.w,h:e.h,what:'Lithium-ion battery backup module',why:'Holds the 48 V busbar up through utility interruptions until generators start.',hotSwap:true,failable:true});}
  else if(e.kind==='module'&&/busbar/i.test(t))add({id:'power:busbar',kind:'power-inlet',label:t,x:e.x,y:e.y,w:e.w,h:e.h,what:'48 V DC busbar connector (Open Rack V3)',why:'Blind-mates to the rack busbar: no power cords, power comes from the rack power shelf.'});
  else if(e.kind==='module'&&/^\d+$/.test(t))add({id:`drive:${t}`,kind:'drive',label:`Drive bay ${t}`,x:e.x,y:e.y,w:e.w,h:e.h,what:'Hot-swap drive carrier',why:'Local boot/data storage; replaceable without opening the chassis.',hotSwap:true,failable:true});
  else if(e.kind==='module'){
   const tl=t||(e.label?.match(/^((PIM|LC|SUP)\d+):/i)?.[1]??'');
   const blankBay=t.match(/^Slot (\d) · blank/i)?.[1];
   const slot=blankBay?MODULE_BAYS[modKey(d)]?.find(x=>x.num===Number(blankBay))?.bay:tl.match(/^(PIM|LC|SUP)\s*(\d+)/i)?`${tl.match(/^(PIM|LC|SUP)/i)![1].toUpperCase()}${tl.match(/(\d+)/)![1]}`:/^(NIM|SM)\s*\d/i.test(t)?t.replace(/\s+/g,''):undefined;
   const mm=slot?mods.find(x=>x.slot===slot):!t&&mods.length===1?mods[0]:undefined;
   add({id:mm?`module:${mm.slot}`:id,kind:'module',label:mm?`${mm.slot} · ${mm.model}`:t||'Module',x:e.x,y:e.y,w:e.w,h:e.h,what:mm?'Field-replaceable port/expansion module':/ocp|nic/i.test(t)?'OCP NIC 3.0 mezzanine':/riser|pcie|slot/i.test(t)?'PCIe expansion slot':'Internal module / panel',why:mm?'Adds or replaces ports without replacing the chassis; ports on it go down when it is removed.':'Expansion for NICs, accelerators or storage controllers.',...(mm?{hotSwap:true,failable:true}:{})});
  }
  else if(e.kind==='button'){const t2=e.label??t;add({id:`button:${t2||'RESET'}`,kind:'button',label:`${t2||'RESET'} button`,x:e.x,y:e.y,w:e.w,h:e.h,what:t2==='MODE'?'MODE button (Cisco)':t2==='POWER'?'Power button':'Recessed reset button',why:t2==='MODE'?'Cycles the port-LED mode (STAT → SPD → PoE…); held 10 s at boot it starts Express Setup / password recovery.':t2==='POWER'?'Graceful power on/off; hold to force off.':'Press briefly to reboot the control plane; hold to restore factory defaults (model-dependent).'});}
  else if(e.kind==='ground')add({id:'ground',kind:'ground',label:'Ground lug',x:e.x,y:e.y,w:e.w,h:e.h,what:'Chassis protective-earth point',why:'Bond the chassis to the rack ground bar (two-hole lug, 6 AWG typical) before powering on — ESD and safety.'});
  else if(e.kind==='vent'||(e.kind==='text'&&/[⊙⊗]|airflow|intake|exhaust/i.test(t)))add({id:`${p}airflow${i}`,kind:'airflow',label:e.label??(t||'Air vents'),x:e.x,y:e.y,w:e.w,h:e.h,what:'Airflow direction',why:'Mount the intake side in the cold aisle; reversed airflow recirculates hot air and overheats the rack.'});
  else if(e.kind==='text')add({id:`${p}label${i}`,kind:'label',label:t,x:e.x,y:e.y,w:e.w,h:e.h,what:'Badge / silkscreen label',why:'Identifies the model or port block.'});
 });
 return out;
}

const compCache=new Map<string,Component[]>();
/** Every visible part on both faces of this model (positions in panelSpec(d,{side}) coordinates). */
export function deviceComponents(d:D):Component[]{
 const k=`${d.kind}|${d.reference??''}|${d.modelKey??''}|${(d as {airflow?:string}).airflow??''}|${modSig(d)}`;let hit=compCache.get(k);
 if(!hit){
  const primary=panelSpec(d),pSide:'front'|'rear'=/^rear/i.test(primary.view)?'rear':'front',oSide=pSide==='front'?'rear':'front';
  const seen=new Set<string>();hit=[...faceComponents(d,primary,pSide),...(primary.shape==='rack'?faceComponents(d,panelSpec(d,{side:oSide}),oSide):[])].map(c=>{let id=c.id;for(let n=2;seen.has(id);n++)id=`${c.id}#${n}`;seen.add(id);return {...c,id};});
  compCache.set(k,hit);
 }
 return hit;
}
export const componentsAt=(d:D,side:'front'|'rear')=>deviceComponents(d).filter(c=>c.side===side);

/* ---------------- beacon ---------------- */
/** Component id of the blue beacon/locator/UID LED on every model that has one (vendor legend kept in its label). */
export const BEACON_LED_ID='led:BEACON';
export const hasBeacon=(d:D)=>deviceComponents(d).some(c=>c.id===BEACON_LED_ID);
/** True while the device's locator beacon is switched on (Device.hw.beacon). */
export const beaconOn=(d:Pick<Device,'hw'>)=>Boolean(d.hw?.beacon);

/* ---------------- live LED state ---------------- */
/** v43: HA LED role from the HA config (same rules as net/topology haRoles, kept local to avoid an import cycle): a peer in the
    same group joined by an up heartbeat link; the higher priority (then lower id) online member is active. */
type HaLed={role:'active'|'passive'|'standalone';peer?:string;reason:string;split?:boolean};
function haLedRole(b:Board,d:Device):HaLed|undefined{
 type H={group?:string;mode?:string;priority?:number;hbPorts?:string[]};const h=(d as {net?:{ha?:H}}).net?.ha;if(!h?.group)return;
 const up=(x:Device,p:string)=>{const c=b.cables.find(k=>(k.a.device===x.id&&k.a.port===p)||(k.b.device===x.id&&k.b.port===p));return c?carrier(b,c):false;};
 const peers=b.devices.filter(x=>x.id!==d.id&&(x as {net?:{ha?:H}}).net?.ha?.group===h.group);if(!peers.length)return {role:'standalone',reason:'no HA peer found (check the group ID)'};
 const hb=(h.hbPorts??[]).some(p=>up(d,p)),cfg=(x:Device)=>(x as {net?:{ha?:H}}).net!.ha!,live=[d,...peers].filter(x=>deviceOnline(x));
 if(!hb&&peers.some(x=>deviceOnline(x)))return {role:'active',split:true,reason:'heartbeat link down while the peer is up',peer:peers[0].id};
 const top=[...live].sort((x,y)=>(cfg(y).priority??0)-(cfg(x).priority??0)||(x.id<y.id?-1:1))[0];
 return {role:top?.id===d.id?'active':'passive',peer:peers[0].id,reason:'in sync'};
}
const L=(look:string,color:string,blink:boolean,meaning:string):LedLook=>({look,color,blink,meaning});
/** Current look of a status LED (component id 'led:SYST' or legend name) from real device state. */
export function ledState(board:Board,d:Device,ledId:string,opts:{booting?:boolean;/** ms since power-on: follows the vendor boot sequence (ledBehavior.BOOT_SEQUENCE). */bootMs?:number}={}):LedLook{
 const name=ledId.replace(/^led:/,'').replace(/#\d+$/,''),on=deviceOnline(d);
 if(name==='BEACON'&&on)return d.hw?.beacon?L('blinking blue',BLUE,true,'Beacon on — locate this device'):L('off',OFF,false,'Beacon off');
 if(!on)return L('off',OFF,false,d.power?'No working power supply':'Powered off');
 const ps=psuBays(d),fans=fanBays(d),psuBad=ps.some(x=>!x.ok&&!x.blank),fanBad=fans.some(x=>!x.ok),fault=psuBad||fanBad;
 const poe=poeSummary(board,d),poeFault=Boolean(poe&&poe.used>poe.budget),beacon=Boolean(d.hw?.beacon);
 const HEX:Record<string,string>={green:GREEN,amber:AMBER,blue:BLUE,off:OFF,red:'#ef4444',white:'#f4f6f8'};
 const boot=opts.bootMs!==undefined?statusLedAt(d,opts.bootMs):undefined;
 const sys=(okMeaning:string)=>boot&&boot.phase!=='ready'?{...L(`${boot.led.hz?'blinking':'solid'} ${boot.led.colour}`,HEX[boot.led.colour]??GREEN,boot.led.hz>0,`${boot.phase}: ${boot.led.meaning}`),hz:boot.led.hz}:opts.booting?L('blinking green',GREEN,true,'Booting'):fault?L('solid amber',AMBER,false,`Fault: ${psuBad?'PSU redundancy lost':''}${psuBad&&fanBad?', ':''}${fanBad?'fan tray failed or missing':''}`):L('solid green',GREEN,false,okMeaning);
 // Rack PDU STATUS and power-shelf ALM follow the facility panel's own alarms (dc/powerMeter, one model): an overloaded PDU
 // can't show a green "load normal" STATUS while its panel lights Overload. Imbalance alarms don't drive the load LED.
 if(name==='STATUS'&&isPdu(d)){const al=pduMeter(board,d).alarms,c=al.find(a=>a.severity==='critical'),w=al.find(a=>/^(near|bankc)-/.test(a.id));return c?L('solid red',RED,false,`Overload: ${c.message}`):w?L('solid amber',AMBER,false,`Near overload: ${w.message}`):L('solid green',GREEN,false,'Load below the near-overload threshold');}
 if(name==='ALM'&&isPowerShelf(d)){const al=shelfMeter(board,d).alarms.filter(a=>a.severity!=='info');return al.length?L('solid red',RED,false,al.map(a=>a.message).join(' · ')):L('off',OFF,false,'No shelf alarms');}
 switch(name){
  case 'SYST':case 'SYS':case 'HEALTH':case 'HLTH':return sys('System operating normally');
  case 'ALM':return opts.booting?L('off',OFF,false,'No alarms yet (booting)'):fault&&/palo/i.test(panelSpec(d).brand)?L('solid red',RED,false,'Hardware alarm: '+(psuBad?'power supply':'fan')+' failure'):fault?L('solid amber',AMBER,false,'Minor alarm: '+(psuBad?'PSU':'fan')+' redundancy lost'):L('off',OFF,false,'No alarms');
  case 'ENV':return fault?L('solid amber',AMBER,false,'A fan or PSU has failed or is missing'):L('solid green',GREEN,false,'Fans and PSUs OK');
  case 'FAN':return fanBad?L('solid amber',AMBER,false,'A fan tray failed or is missing'):L('solid green',GREEN,false,'All fans OK');
  case 'PSU':return psuBad?L('solid amber',AMBER,false,'A PSU failed or is missing'):L('solid green',GREEN,false,'All PSUs OK');
  case 'PSU1':case 'PSU2':{const b=ps[Number(name.slice(3))-1];if(b?.blank)return L('off',OFF,false,`${name} bay blank (optional PSU not installed)`);return !b||b.ok?L('solid green',GREEN,false,`${name} OK`):L('solid amber',AMBER,false,`${name} ${b.installed?'failed / no input':'missing'}`);}
  case 'STAT':return L('solid green',GREEN,false,'Port LEDs show link status');
  case 'ACTV':{const s=stackStatus(board,d);return s.up>=1?L('solid green',GREEN,false,'Active switch of the stack'):L('off',OFF,false,'Standalone (no stack)');}
  case 'SPED':return L('off',OFF,false,'Speed mode not selected (press MODE)');
  case 'STCK':{const s=stackStatus(board,d);return s.up>=2?L('solid green',GREEN,false,'Stack ring complete'):s.up===1?L('solid amber',AMBER,false,'Half ring: one stack link down'):L('off',OFF,false,'Not stacked');}
  case 'SPD':return L('off',OFF,false,'Speed mode not selected');
  case 'PoE':return poeFault?L('blinking amber',AMBER,true,'PoE fault'):L('off',OFF,false,'No PoE fault; PoE mode not selected');
  case 'BCN':case 'BEACON':case 'LOCATOR':case 'LOC':case 'ID':case 'UID':return beacon?L('blinking blue',BLUE,true,'Beacon on — locate this device'):L('off',OFF,false,'Beacon off');
  case 'MST':return L('solid green',GREEN,false,'Primary / standalone member');
  case 'STACK':{const s=stackStatus(board,d);return s.up>=2?L('solid green',GREEN,false,'Stack ring complete (both stack ports up)'):s.up===1?L('solid amber',AMBER,false,'Half ring: one stack link down — no stack-link redundancy'):s.backplane?L('solid green',GREEN,false,'Stacked over the backplane'):L('off',OFF,false,s.ports?'Standalone (no stack cables connected)':'No stack ports');}
  case 'BKP':return L('off',OFF,false,'On utility power');
  case 'CHG':return L('solid green',GREEN,false,'Batteries charged');
  case 'ALARM':return fault?L('solid red',RED,false,'Alarm'):L('off',OFF,false,'No alarm');
  /* v43: vendor LEDs by name (PA-3200 hardware reference, FortiGate 100F QuickStart, CW9166 / AP-635 / UniFi LED guides, Cisco 8800 line keys) */
  case 'HA':{const r=haLedRole(board,d),fort=/fortinet/i.test(panelSpec(d).brand);
   if(!r)return L('off',OFF,false,'HA not configured (standalone)');if(r.split)return L('solid red',RED,false,`HA split-brain: both units active (${r.reason})`);
   if(r.role==='active')return L('solid green',GREEN,false,`HA active${r.peer?' — peer in sync':''}`);if(r.role==='passive')return fort?L('solid green',GREEN,false,'HA secondary (cluster healthy)'):L('solid amber',AMBER,false,'HA passive — standing by for failover');
   return fort?L('solid red',RED,false,`HA failure: ${r.reason}`):L('off',OFF,false,`HA enabled but no peer: ${r.reason}`);}
  case 'FANS':return fanBad?L('solid red',RED,false,'Fan failure'):L('solid green',GREEN,false,'All fans OK');
  case 'TMP':return L('solid green',GREEN,false,'Temperature normal');
  case 'PWR1':case 'PWR2':{const b=ps[Number(name.slice(3))-1];if(!b||b.blank||!b.installed)return L('off',OFF,false,`${name}: no power supply installed`);return b.ok?L('solid green',GREEN,false,`${name} OK`):L('solid red',RED,false,`${name} failed or has no input`);}
  case 'LINE1':return L('off',OFF,false,'Line idle (no call on this line)');
  case 'STATUS':case 'STS':{
   if(d.kind==='ap'){const br=panelSpec(d).brand;
    if(/ubiquiti|unifi/i.test(br)){const u=UNIFI_LED[unifiState(d as never)];return {...L(u.colour==='off'?'off':`${u.hz?'blinking':'solid'} ${u.colour}`,HEX[u.colour]??BLUE,u.hz>0,u.meaning),hz:u.hz};}
    const up=board.cables.some(c=>(c.a.device===d.id||c.b.device===d.id)&&carrier(board,c));
    if(opts.booting)return L('blinking green',GREEN,true,'Booting');
    if(!up)return /aruba/i.test(br)?L('blinking green',GREEN,true,'No uplink: AP still searching for its controller / Central'):{...L('blinking green/amber',GREEN,true,'Cycling green/red/amber: discovering its controller (no uplink yet)'),hz:1};
    return L('solid green',GREEN,false,/aruba/i.test(br)?'Ready: AP up and broadcasting':'Normal: joined the controller, radios up');}
   if(name==='STS'&&/palo/i.test(panelSpec(d).brand))return fault?L('solid amber',AMBER,false,'PAN-OS running with a hardware warning'):sys('PAN-OS running normally');
   // v49 A141: Nexus STS reports boot and temperature only (flashing amber boot, amber minor / red major temp alarm); PSU and fan
   // faults show on ENV, not STS. A143: Arista STATUS stays green with one failed PSU or fan (redundancy); amber = 2+ fans down.
   if(isNexusModel(panelSpec(d).model)){if(opts.booting)return {...L('blinking amber',AMBER,true,'STS flashing amber: booting'),hz:1};const b=boot&&boot.phase!=='ready'?boot:undefined;if(b)return {...L(`${b.led.hz?'blinking':'solid'} ${b.led.colour}`,HEX[b.led.colour]??AMBER,b.led.hz>0,b.led.meaning),hz:b.led.hz};return L('solid green',GREEN,false,fault?'Operational (a PSU / fan fault shows on the ENV LED, not STS)':'The switch is operational');}
   if(/arista-7368/.test(d.modelKey??'')&&(!boot||boot.phase==='ready')&&!opts.booting)return L('solid green',GREEN,false,'All linecards operating normally'); /* A165 */
   if(/arista-710p/.test(d.modelKey??'')&&(!boot||boot.phase==='ready')&&!opts.booting)return thermalShutdown(d)?L('solid amber',AMBER,false,'Overheating — graceful shutdown'):L('solid green',GREEN,false,'Normal operations'); /* A166: fanless — amber is temperature only */
   if(/arista/i.test(panelSpec(d).brand)){const fansDown=fans.filter(x=>!x.ok).length;if(!boot||boot.phase==='ready'){if(!opts.booting&&fansDown>=2)return L('solid amber',AMBER,false,`${fansDown} fans down — graceful shutdown imminent`);if(!opts.booting)return L('solid green',GREEN,false,fault?'Normal (redundancy: a single PSU / fan failure keeps STATUS green)':'Normal operations');}}
   return sys('System operating normally');}
  /* C9800-40 (HIG "LEDs"): EN lights while the USB console is in use, SSD ACT on disk access, LINK with the SFP redundancy port */
  case 'EN':return L('off',OFF,false,'USB console not in use');case 'SSD ACT':return L('off',OFF,false,'No drive activity');case 'LINK':return L('off',OFF,false,'SFP redundancy port not connected');
  /* Cradlepoint E3000 quick start guide, "Understanding LEDs" */
  case 'VPN':return board.cables.some(c=>[c.a,c.b].some(e=>e.device===d.id&&e.port==='Cu2'))?L('solid green',GREEN,false,'Connected to a captive modem (the 5G adapter on wan2)'):L('off',OFF,false,'No VPN and no captive modem');
  case 'MC400':return L('off',OFF,false,'No removable modem in the slot');case 'MODEM':return L('solid yellow','#facc15',false,'Internal LTE modem is not the active WAN (standby)');case 'WI-FI':return L('solid blue',BLUE,false,'Wi-Fi is on');
  default:return opts.booting?L('blinking green',GREEN,true,'Booting'):L('solid green',GREEN,false,(LED_INFO[name]?.states[0]?.meaning)??'OK');
 }
}

/* ---------------- stacking ---------------- */
/** Stack-port health: how many dedicated stack ports have a stacking cable with carrier, and the peers they reach. */
export function stackStatus(board:Board,d:Device):{ports:number;up:number;peers:string[];backplane:boolean}{
 const sp=ports(d).filter(p=>physicalPortForSlot(d,p)?.connector==='STACK'),peers:string[]=[];let up=0;
 for(const p of sp){const c=board.cables.find(x=>x.type==='stack-cable'&&((x.a.device===d.id&&x.a.port===p)||(x.b.device===d.id&&x.b.port===p)));if(c&&carrier(board,c)){up++;peers.push(c.a.device===d.id?c.b.device:c.a.device);}}
 const backplane=Boolean(d.stackBackplane)||board.devices.some(x=>x.stackOn===d.id&&x.stackBackplane);
 return {ports:sp.length,up,peers:[...new Set(peers)],backplane};
}
/** Members of the stack this device belongs to (connected by stacking cables with carrier), including itself. */
export function stackMembers(board:Board,d:Device):string[]{
 const seen=new Set([d.id]),q=[d.id];
 while(q.length){const id=q.shift()!,x=board.devices.find(v=>v.id===id);if(!x)continue;for(const p of stackStatus(board,x).peers)if(!seen.has(p)){seen.add(p);q.push(p);}}
 return [...seen];
}
/** Ports that physically exist right now (ports on a removed module/line card are hidden). Save files keep using ports(d). */
export const availablePorts=(d:Device)=>ports(d).filter(p=>{const m=moduleOfPort(d,p);return !m||moduleInstalled(d,m);});

/* ---------------- per-port LEDs ---------------- */
export type PortLeds={link:LedLook;poe?:LedLook};
/** Vendors whose copper port LED colour shows speed: green = 1 Gb/s+, amber = 10/100 Mb/s (Meraki MS, UniFi). */
const SPEED_COLOUR_MODELS=new Set(['ms120-48lp','usw-pro-24-poe']);
/** Port LED looks from live state: link/activity, link-fault, speed colour where the vendor uses it, PoE delivery/fault. */
export function portLedState(board:Board,d:Device,port:string,pre?:{st?:ReturnType<typeof portStat>;sum?:ReturnType<typeof poeSummary>|null}):PortLeds{
 const st=pre?.st??portStat(board,d,port),cisco=/cisco|catalyst/i.test(panelSpec(d).brand),poeOn=poePort(d,port);
 let link:LedLook;
 if(st.state==='up'){
  const slow=st.speed>0&&st.speed<1000;
  const fam=ledFamily(d),hz=activityHz(st.counters.util),lc=linkColour(fam,st.speed||1000);
  if(fam==='unifi'){const hex=lc.colour==='amber'?AMBER:lc.colour==='blue'?'#4f8cff':GREEN;link={...L(`${hz?'blinking':'solid'} ${lc.colour}`,hex,hz>0,`${lc.meaning}${hz?` · activity ${hz} Hz`:''}`),hz};}
  else link=SPEED_COLOUR_MODELS.has(d.modelKey??'')&&slow?L('solid amber',AMBER,false,`Link up at ${st.speedLabel} (amber = 10/100 on this vendor)`):L(hz>0?'blinking green':'solid green',GREEN,hz>0,`Link up at ${st.speedLabel}${st.counters.util>1?', passing traffic':''}`);
 }else if(st.state==='down')link=cisco?L('alternating green/amber',AMBER,true,`Link fault: ${st.reason}`):L('off',OFF,false,`No link: ${st.reason}`);
 else link=L('off',OFF,false,st.state==='disabled'?'Administratively down (shutdown)':st.state==='off'?'Device off':'No cable');
 if(!poeOn)return {link};
 const sum=pre&&pre.sum!==undefined?pre.sum:poeSummary(board,d),over=Boolean(sum&&sum.used>sum.budget);
 const poe=st.poe?.status==='delivering'?(over?L('blinking amber',AMBER,true,`PoE fault: budget exceeded (${sum!.used} W of ${sum!.budget} W)`):L('solid green',GREEN,false,`Delivering ${st.poe.watts} W (class ${st.poe.cls})`)):st.poe?.status==='disabled'?L('off',OFF,false,'PoE disabled'):L('off',OFF,false,'No powered device');
 return {link,poe};
}

/* ---------------- non-LED part state ---------------- */
export type PartLook={look:string;color:string;meaning:string};
/** Current state of a PSU, fan tray, module or drive component ('psu:2', 'fan:1', 'module:PIM3', 'drive:4'). */
export function partState(board:Board,d:Device,componentId:string):PartLook|undefined{
 const [kind,arg]=componentId.split(':'),on=deviceOnline(d);
 if(kind==='psu'){
  const n=Number(arg),b=psuBays(d).find(x=>x.slot===n);
  if(!b){const bbu=d.modelKey==='orv3-bbu-shelf';return bbu?{look:on?'solid green':'off',color:on?GREEN:OFF,meaning:on?`BBU ${n} · charged, standing by`:`BBU ${n} · shelf off`}:undefined;}
  if(b.blank)return {look:'blank cover',color:OFF,meaning:`PSU ${n} · Blank cover (optional second PSU not installed)`};
  if(!b.installed)return {look:'empty bay',color:OFF,meaning:`PSU ${n} · Empty bay (blank or missing)`};
  if(b.failed)return {look:'solid amber',color:AMBER,meaning:`PSU ${n} · Failed — amber fault LED, no output`};
  if(!d.power)return {look:'off',color:OFF,meaning:`PSU ${n} · Installed, chassis switched off`};
  const ok=psuBays(d).filter(x=>x.ok).length,w=Math.round(devicePowerShare(d)/Math.max(1,ok));
  return {look:'solid green',color:GREEN,meaning:`PSU ${n} · OK, ${w} W of ${b.ratingW} W`};
 }
 if(kind==='fan'){
  const n=Number(arg),f=fanBays(d).find(x=>x.slot===n);if(!f)return;
  if(!f.installed)return {look:'empty bay',color:OFF,meaning:`Fan tray ${n} · Removed — chassis running hot`};
  if(f.failed)return {look:'solid amber',color:AMBER,meaning:`Fan tray ${n} · Failed — amber fault LED`};
  if(!on)return {look:'off',color:OFF,meaning:`Fan tray ${n} · Stopped (no power)`};
  const rpm=hwStatus(d).fans.find(x=>x.slot===n)?.rpm??0;return {look:'solid green',color:GREEN,meaning:`Fan tray ${n} · OK, ${rpm} rpm`};
 }
 if(kind==='module'){
  const m=moduleSlots(d).find(x=>x.slot===arg);if(!m)return;
  const h=d.hw?.modules?.find(x=>x.slot===arg);if(h&&!h.installed)return {look:'empty slot',color:OFF,meaning:`${arg} · Empty slot — its ports are down`};
  if(/empty|blank/i.test(m.model)||/BLANK/.test(h?.model??''))return {look:'blank',color:OFF,meaning:`${arg} · Blank cover (no module)`};
  return {look:on?'solid green':'off',color:on?GREEN:OFF,meaning:`${arg} · ${h?.model??m.model}${on?' · online':' · no power'}`};
 }
 if(kind==='drive')return {look:on?'solid green':'off',color:on?GREEN:OFF,meaning:on?`Drive ${arg} · healthy (example population)`:`Drive ${arg} · spun down`};
 return undefined;
}
const devicePowerShare=(d:Device)=>{const p=powerProfile(d);return deviceOnline(d)?p.typicalW:0;};

/* ---------------- environment / inventory ---------------- */
export type HwStatus={psus:(ReturnType<typeof psuBays>[number])[];fans:(ReturnType<typeof fanBays>[number]&{rpm:number})[];modules:{slot:string;model:string;installed:boolean}[];temps:{inlet:number;cpu:number;asic:number};alarms:string[];redundant:boolean};
/** For `show environment` / `show inventory` / `show power` and the UI. Fan failure raises temperatures (warning only, no shutdown). */
export function hwStatus(d:Device,o:{inletC?:number;traffic?:number}={}):HwStatus{
 const psus=psuBays(d),fanList=fanBays(d),on=deviceOnline(d),bad=fanList.filter(f=>!f.ok).length;
 const fans=fanList.map(f=>({...f,rpm:on&&f.ok?Math.round(9800+(bad?3200:0)+f.slot*37):0}));
 const modules=moduleSlots(d).map(m=>{const h=d.hw?.modules?.find(x=>x.slot===m.slot);return {slot:m.slot,model:h?.model??m.model,installed:h?.installed??true};});
 const inlet=o.inletC??24,t=o.traffic??0;
 const temps=on?{inlet,cpu:Math.round(inlet+16+8*t+7*bad),asic:Math.round(inlet+24+14*t+11*bad)}:{inlet,cpu:inlet,asic:inlet};
 const alarms:string[]=[];
 if(thermalShutdown(d))alarms.push('Thermal shutdown: every fan tray has failed or been removed — the switch powered itself off to protect the ASIC.');
 if(psuUnderpowered(d))alarms.push(`Insufficient power: the working PSU(s) supply ${psuCapacity(d).availableW} W against a ${psuCapacity(d).baseW} W system load.`);
 {const den=poweredDownModules(d);if(den.length)alarms.push(`Power denied to ${den.join(', ')}: not enough PSU capacity for every module (supervisors first, then line cards by slot).`);}
 // 10GBASE-T SFP+ modules draw ~2.5 W and run hot: vendors ask for an empty cage between them and cap how many a switch takes.
 {const t10=ports(d).filter(p=>d.optics?.[p]==='T10G');const adj=t10.filter(p=>{const n=Number(p.slice(2));return t10.includes(`Fo${n+1}`);});
  if(adj.length)alarms.push(`Thermal: 10GBASE-T SFP+ modules in adjacent cages (${adj.map(p=>`${p}/Fo${Number(p.slice(2))+1}`).join(', ')}) — leave an empty cage between them or use fibre/DAC.`);
  if(t10.length>8)alarms.push(`Power class: ${t10.length} × 10GBASE-T SFP+ (≈ ${(t10.length*2.5).toFixed(0)} W) exceeds the typical per-switch limit of 8 — check the vendor's supported count.`);}
 for(const p of psus)if(p.blank)continue;else if(!p.installed)alarms.push(`PSU ${p.slot} not present`);else if(p.failed)alarms.push(`PSU ${p.slot} failed / no input`);
 const okP=psus.filter(p=>p.ok).length,redundant=psus.length<2||okP>=2;
 if(psus.length>=2&&okP===1&&!psus.some(p=>p.blank))alarms.push('Power redundancy lost (running on one PSU)');
 if(psus.length&&okP===0&&d.power)alarms.push('No working PSU: device is down');
 for(const f of fanList)if(!f.installed)alarms.push(`Fan tray ${f.slot} not present`);else if(f.failed)alarms.push(`Fan tray ${f.slot} failed`);
 for(const m of modules)if(!m.installed)alarms.push(`Module ${m.slot} removed: its ports are down`);
 if(temps.asic>=85)alarms.push(`ASIC temperature ${temps.asic} °C above warning threshold (85 °C)`);
 alarms.push(...airflowProblems(d));
 return {psus,fans,modules,temps,alarms,redundant};
}

/** Cards a technician can seat in a bay (real PIDs), current first. Selecting one sets hw.modules[].model. */
export function moduleChoices(d:D,slot:string):ModuleCard[]{const cur=bayCard(d,slot);const all=cardOptions(d,slot);return cur?[cur,...all.filter(c=>c.pid!==cur.pid)]:all;}
/** Board change for seating a card: device patch plus the cables that lose their port (to remove). */
/** Pull the card out of a bay: the slot keeps the OLD card's PID with installed:false (its ports go dark), so the
    board never shows the replacement before it is inserted. */
export function removeModule(d:Device,slot:string):Partial<Device>{
 const cur=bayCard(d,slot)?.pid,mods=[...(d.hw?.modules??[]).filter(x=>x.slot!==slot),{slot,installed:false,...(cur?{model:cur}:{})}];
 return {hw:{...d.hw,modules:mods}};
}
/** Whole swap as board-ready steps for the UX agent: open ejectors (old card, seated) → old card out (installed:false,
    old PID) → new card in (installed:true, new PID, cables on vanished ports dropped). */
export function moduleSwapSteps(board:Board,d:Device,slot:string,pid:string):{stage:'ejectors-open'|'out'|'inserted';device:Partial<Device>;dropCables:string[]}[]{
 const out=removeModule(d,slot),inserted=seatModule(board,{...d,...out} as Device,slot,pid);
 return [{stage:'ejectors-open',device:{},dropCables:[]},{stage:'out',device:out,dropCables:[]},{stage:'inserted',device:inserted.device,dropCables:inserted.dropCables}];
}
export function seatModule(board:Board,d:Device,slot:string,pid:string):{device:Partial<Device>;dropCables:string[]}{
 const mods=[...(d.hw?.modules??[]).filter(x=>x.slot!==slot),{slot,installed:true,model:pid}];
 const next={...d,hw:{...d.hw,modules:mods}},keep=new Set(ports(next));
 return {device:{hw:next.hw},dropCables:board.cables.filter(c=>(c.a.device===d.id&&!keep.has(c.a.port))||(c.b.device===d.id&&!keep.has(c.b.port))).map(c=>c.id)};
}
