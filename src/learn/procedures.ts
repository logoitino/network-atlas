/* Real-life field procedures (rack, power, optics, cabling, console, boot, firmware, Wi-Fi, data-center build and
   commissioning): steps, tools, safety notes, common mistakes and — where the simulator can see it — a live check
   against the board. `procedureFor(context)` picks the right one when the learner drags or does something. */
import type {Board,Device} from '../board.ts';
import {at,mountIssue,deviceUnits} from '../board.ts';
import {linkDetail,deviceOnline} from '../hardware.ts';
import {hwStatus} from '../anatomy.ts';
import {specFor,liftInfo} from '../specs/index.ts';
import {flavorOf} from '../cli/common.ts';

export type ProcCategory='Rack & power'|'Hardware'|'Optics & cabling'|'Console & boot'|'Software'|'Wireless'|'Data center';
export type ProcCheck={ok:boolean;detail:string};
export type ProcCtx={board:Board;device?:Device};
export type ProcStep={text:string;detail?:string;
 /** Where this step happens in the UI (see resolveStepTarget). */target?:{kind:'port'|'psu'|'fan'|'rack-u'|'menu'|'tab'|'cable'|'optic';menu?:string};
 /** Optional per-step check (only where the board can show it). */check?:(c:ProcCtx)=>ProcCheck|null};
export type Procedure={id:string;title:string;category:ProcCategory;summary:string;tools:string[];safety:string[];steps:ProcStep[];mistakes:string[];
 /** Words/actions that should open this procedure (used by procedureFor). */triggers:string[];
 /** Whole-procedure check against the board; null when the simulator cannot observe it. */check?:(c:ProcCtx)=>ProcCheck|null;
 /** Extra notes for a specific device (weight, hot-swap support …). */notesFor?:(d:Device)=>string[]};

const ok=(detail:string):ProcCheck=>({ok:true,detail});
const no=(detail:string):ProcCheck=>({ok:false,detail});
const cables=(b:Board)=>b.cables;
const svc=(b:Board)=>b.serviceCables??[];
/** Lift guidance for rack-mounting from the spec's weight (liftInfo): ≥55 kg mechanical lift, ≥18 kg team lift. */
export function rackLiftNotes(d:Device):string[]{
 if(isDesktopUnit(d)&&!d.zeroU)return [`${d.name} is a desktop / wall-mount unit (no rack ears): place it on a vented rack shelf (or a desk / wall bracket), keep its vents clear and secure the power adapter and cables.`];
 let li:ReturnType<typeof liftInfo>;try{li=liftInfo(d);}catch{li={teamLift:false,mechanicalLift:false,approx:true};}
 const out:string[]=[],w=li.weightKg,kg=w!==undefined?`${li.approx?'≈':''}${w} kg`:'';
 if(w!==undefined)out.push(li.mechanicalLift?`${d.name} weighs ${kg} — mechanical lift / server lift required; never lift it by hand.`:li.teamLift?`${d.name} weighs ${kg} — two people (team lift).`:`${d.name} weighs ${kg} — one person can lift it; still support it while starting the screws.`);
 else{const u=deviceUnits(d);if(u>=3)out.push(`${d.name} is a ${u} RU chassis with no published weight here — assume a team lift (two people) or a mechanical lift.`);}
 if(li.rails)out.push(`Mounting: ${li.rails}.`);if(li.note)out.push(li.note);
 return out;
}
const listOrAll=(c:ProcCtx)=>c.device?[c.device]:c.board.devices;
const net=(d:Device)=>(d.net??{}) as Record<string,unknown>&NonNullable<Device['net']>;

// ---------------------------------------------------------------- board checks
/** Desktop / wall-mount / 0U gear (no rack units of its own): sits on a rack shelf, a desk or a wall — never 'must be racked'. */
export const isDesktopUnit=(d:Device)=>{if(d.zeroU)return true;try{if(deviceUnits(d)===0)return true;const sp=specFor(d);return sp?.rackUnits===0||/desktop|wall[- ]?mount/i.test(String(sp?.rails??''));}catch{return false;}};
function rackedCheck(c:ProcCtx):ProcCheck|null{
 const all=listOrAll(c).filter(d=>!['workstation','phone','ap'].includes(d.kind)),desk=all.filter(isDesktopUnit),ds=all.filter(d=>!isDesktopUnit(d));
 if(!ds.length)return desk.length?ok(`${desk.map(d=>d.name).slice(0,3).join(', ')} ${desk.length===1?'is a desktop unit':'are desktop units'} — place on a rack shelf, desk or wall mount (no rack U needed).`):null;
 const loose=ds.filter(d=>!d.rack),bad=ds.filter(d=>d.rack&&mountIssue(c.board,d,d.rack,d.unit));
 return bad.length?no(`${bad[0].name}: ${mountIssue(c.board,bad[0],bad[0].rack,bad[0].unit)}`):loose.length?no(`${loose.length} device(s) not mounted in a rack: ${loose.slice(0,3).map(d=>d.name).join(', ')}.`):ok(`${ds.length} device(s) mounted at valid U positions${desk.length?`; ${desk.length} desktop unit(s) on a shelf (${desk.slice(0,2).map(d=>d.name).join(', ')})`:''}.`);
}
function psuCheck(c:ProcCtx):ProcCheck|null{
 const ds=listOrAll(c).filter(d=>['switch','router','server','firewall'].includes(d.kind));if(!ds.length)return null;
 for(const d of ds){const st=hwStatus(d);const bad=st.psus.filter(p=>!p.ok);if(bad.length)return no(`${d.name}: PSU ${bad.map(p=>p.slot).join(', ')} ${bad.some(p=>!p.installed)?'missing':'failed / no input'}.`);}
 return ok('All PSUs installed and powered.');
}
function fanCheck(c:ProcCtx):ProcCheck|null{
 const ds=listOrAll(c).filter(d=>['switch','router','server','firewall'].includes(d.kind));if(!ds.length)return null;
 for(const d of ds){const bad=hwStatus(d).fans.filter(f=>!f.ok);if(bad.length)return no(`${d.name}: fan tray ${bad.map(f=>f.slot).join(', ')} ${bad.some(f=>!f.installed)?'missing':'failed'}.`);}
 return ok('All fan trays healthy.');
}
function moduleCheck(c:ProcCtx):ProcCheck|null{
 const ds=listOrAll(c);const mods=ds.flatMap(d=>hwStatus(d).modules.map(m=>({d,m})));if(!mods.length)return null;
 const out=mods.filter(x=>!x.m.installed);return out.length?no(`${out[0].d.name}: slot ${out[0].m.slot} is empty (${out[0].m.model}).`):ok(`${mods.length} module(s) installed.`);
}
function linksOf(c:ProcCtx,pred:(cb:Board['cables'][number])=>boolean){return cables(c.board).filter(x=>pred(x)&&(!c.device||x.a.device===c.device.id||x.b.device===c.device.id));}
function upCheck(list:Board['cables'],b:Board,noun:string):ProcCheck|null{
 if(!list.length)return null;const down=list.filter(x=>!linkDetail(b,x).up);
 return down.length?no(`${down.length} ${noun} link(s) dark — e.g. ${linkDetail(b,down[0]).reason}`):ok(`${list.length} ${noun} link(s) up.`);
}
const opticCheck=(c:ProcCtx)=>upCheck(linksOf(c,x=>x.media==='fiber'&&!/dac/i.test(x.type??'')),c.board,'optical');
const copperCheck=(c:ProcCtx)=>{const l=linksOf(c,x=>x.media==='copper'&&!/dac/i.test(x.type??''));const untyped=l.filter(x=>!x.type);if(untyped.length)return no(`${untyped.length} copper cable(s) have no category — use Cat6/Cat6A.`);return upCheck(l,c.board,'copper');};
const fiberCheck=(c:ProcCtx)=>upCheck(linksOf(c,x=>x.media==='fiber'),c.board,'fiber');
function labelCheck(c:ProcCtx):ProcCheck|null{const l=linksOf(c,()=>true);if(!l.length)return null;const un=l.filter(x=>!x.label);return un.length?no(`${un.length} of ${l.length} cable(s) have no label — label both ends (TIA-606-C).`):ok(`All ${l.length} cables labelled.`);}
function consoleCheck(c:ProcCtx):ProcCheck|null{const ds=c.device?[c.device]:c.board.devices.filter(d=>['switch','router','firewall'].includes(d.kind));if(!ds.length)return null;const con=ds.filter(d=>svc(c.board).some(x=>x.media==='console'&&(x.a.device===d.id||x.b.device===d.id)));return con.length?ok(`Console cable connected to ${con.map(d=>d.name).slice(0,3).join(', ')}.`):no('No console cable connected — run a rollover/USB console cable from your laptop.');}
function poweredCheck(c:ProcCtx):ProcCheck|null{const ds=listOrAll(c).filter(d=>d.kind!=='patch');if(!ds.length)return null;const off=ds.filter(d=>!deviceOnline(d));return off.length?no(`${off.length} device(s) without power: ${off.slice(0,3).map(d=>d.name).join(', ')}.`):ok('All devices powered and booted.');}
function setupCheck(c:ProcCtx):ProcCheck|null{const ds=(c.device?[c.device]:c.board.devices).filter(d=>['switch','router','firewall'].includes(d.kind)&&['ios','nxos','eos','junos'].includes(flavorOf(d)));if(!ds.length)return null;const raw=ds.filter(d=>!d.net||(!d.net.setupDone&&!d.net.saved&&Object.keys(d.net).length===0));return raw.length?no(`${raw[0].name} is still factory-default — console in and finish first boot.`):ok('Every managed device has a base configuration.');}
function adoptCheck(c:ProcCtx):ProcCheck|null{const ds=(c.device?[c.device]:c.board.devices).filter(d=>flavorOf(d)==='unifi'||flavorOf(d)==='ap'&&/^u/.test(String(d.modelKey??'')));if(!ds.length)return null;const pending=ds.filter(d=>!net(d).inform&&!net(d).adopted&&!net(d).controller);return pending.length?no(`${pending.length} UniFi device(s) not adopted yet.`):ok('All UniFi devices adopted.');}
function apCheck(c:ProcCtx):ProcCheck|null{const aps=c.board.devices.filter(d=>d.kind==='ap'&&(!c.device||d.id===c.device.id));if(!aps.length)return null;const dark=aps.filter(a=>!cables(c.board).some(x=>(x.a.device===a.id||x.b.device===a.id)&&linkDetail(c.board,x).up));return dark.length?no(`${dark[0].name} has no working PoE uplink.`):ok(`${aps.length} AP(s) mounted and powered over PoE.`);}
const dcModel=(b:Board)=>(b.sites??[]).map(s=>s.dc as {rows?:{containment?:string}[];containment?:string}|undefined).find(Boolean);
function containmentCheck(c:ProcCtx):ProcCheck|null{const m=dcModel(c.board);if(!m)return null;const none=(m.rows??[]).filter(r=>(r.containment??m.containment)==='none');return none.length?no(`${none.length} row(s) have no aisle containment.`):ok('Aisle containment fitted on every row.');}
function abCheck(c:ProcCtx):ProcCheck|null{const ds=listOrAll(c).filter(d=>['switch','router','server','firewall'].includes(d.kind)&&d.rack);if(!ds.length)return null;const single=ds.filter(d=>{const ps=hwStatus(d).psus;return ps.length>=2&&ps.filter(p=>p.ok).length<2;});return single.length?no(`${single[0].name} runs on one feed — plug PSU 1 into PDU A and PSU 2 into PDU B.`):ok('Every dual-PSU device is fed from A and B.');}

// ---------------------------------------------------------------- procedures
export const PROCEDURES:Procedure[]=[
 {id:'rack-mount',title:'Rack-mount a switch',category:'Rack & power',summary:'Install a 1–2 RU switch in a 19-inch 4-post rack with cage nuts or a rail kit.',
  tools:['Cage nut tool','M6 cage nuts and screws (or the vendor rail kit)','#2 Phillips / torque screwdriver','Rack elevation drawing','ESD wrist strap'],
  safety:['Two-person lift for anything over 18 kg (40 lb); use a lift for heavy chassis.','Load racks bottom-up and extend the anti-tip foot before sliding gear out.','Keep fingers clear of rail slides.'],
  steps:[{text:'Find the U position on the elevation drawing and mark it on the rails.',detail:'U1 is at the bottom; 1 RU = 44.45 mm (three holes).'},
   {text:'Fit cage nuts at the correct holes on front (and rear) posts.',detail:'Insert from inside the post with the cage nut tool — never a screwdriver.'},
   {text:'Attach the mounting ears (front, mid or rear) or rails to the chassis.',detail:'Match the ear position to whether ports face the cold or hot aisle.'},
   {text:'Lift the switch into place (two people if heavy) and start the bottom screws by hand.'},
   {text:'Install all screws, then tighten to the vendor torque.',detail:'Typically ~3 N·m (25–30 in-lb) for M6 rack screws — use the value in the hardware guide.'},
   {text:'Attach the rear support brackets/rails for deep or heavy chassis.'},
   {text:'Bond the chassis ground lug to the rack ground bar before power.',detail:'Two-hole lug, usually 6 AWG to the rack/TGB.'},
   {text:'Record the U position and asset tag in DCIM.',check:c=>rackedCheck(c)}],
  mistakes:['Mounting by the front ears only on a deep, heavy chassis (it sags and bends).','Wrong airflow orientation for the aisle.','Over-tightening and stripping cage nuts.','Skipping the chassis ground.'],
  triggers:['rack','mount','drag-to-rack','u position','cage nut','rail'],check:rackedCheck,
  notesFor:d=>rackLiftNotes(d)},
 {id:'psu-hot-swap',title:'Install or hot-swap a power supply',category:'Hardware',summary:'Replace a failed PSU without taking the device down.',
  tools:['Replacement PSU with the same part number, wattage and airflow','ESD wrist strap'],
  safety:['Confirm the other PSU is healthy before pulling one (redundancy).','Unplug the power cord from the PSU being removed first.','Never mix AC and DC or different airflow directions.'],
  steps:[{text:'Check redundancy: show environment power — the remaining PSU must carry the load.'},
   {text:'Verify the replacement: same PID, wattage and airflow direction (port-side intake/exhaust).'},
   {text:'Disconnect the power cord (and release the cord retainer) from the failed PSU.'},
   {text:'Press the release latch and pull the PSU out by its handle, supporting it underneath.'},
   {text:'Slide the new PSU in until the latch clicks.'},
   {text:'Connect the power cord to the correct feed (PSU 1 → A, PSU 2 → B) and fit the retainer.'},
   {text:'Check the PSU LED is green and show environment reports both PSUs OK.',check:c=>psuCheck(c)}],
  mistakes:['Pulling the only working PSU.','Mixing airflow directions (triggers overheating alarms).','Both PSUs on the same PDU — no feed redundancy.'],
  triggers:['psu','power supply','hot-swap psu','insert psu'],check:psuCheck,
  notesFor:d=>{const s=specFor(d)?.psu;return s?[`${d.name}: ${s.slots} PSU slot(s)${s.redundancy?`, ${s.redundancy}`:''}${s.fixed?' (fixed — not field-replaceable)':''}.`]:[];}},
 {id:'fan-swap',title:'Swap a fan tray',category:'Hardware',summary:'Replace a failed hot-swap fan tray while the device runs.',
  tools:['Replacement fan tray (same airflow)','ESD wrist strap'],safety:['Have the new tray ready — most chassis allow only 1–3 minutes without a tray before thermal shutdown (check the guide).','Keep hair and fingers away from spinning blades.'],
  steps:[{text:'Identify the failed tray: amber FAN LED, show environment fan.'},{text:'Unpack the replacement and confirm the airflow direction matches the other trays.'},
   {text:'Release the tray latch and pull it out.'},{text:'Insert the new tray immediately until it seats and latches.'},
   {text:'Confirm the FAN/SYST LEDs are green and fan speeds normal.',check:c=>fanCheck(c)}],
  mistakes:['Leaving the bay open while hunting for the spare.','Wrong airflow (red/blue handle colours often mark direction).'],triggers:['fan','fan tray'],check:fanCheck,
  notesFor:d=>{const f=specFor(d)?.fans;return f?[`${d.name}: ${f.trays} fan tray(s), ${f.hotSwap?'hot-swappable':'NOT hot-swappable — power down first'}.`]:[];}},
 {id:'line-card',title:'Install a line card / network module',category:'Hardware',summary:'Insert a line card or uplink module, checking whether the model supports online insertion (OIR).',
  tools:['ESD wrist strap connected to the chassis ground point','Module and blank panel','Torque screwdriver'],
  safety:['Always wear an ESD strap; handle modules by the edges/handles only.','If the model does not support hot-swap, power the chassis down first.'],
  steps:[{text:'Check the hardware guide: is this slot/module hot-swappable (OIR)?',detail:'Some fixed switches need the module port admin-shut or the switch reloaded.'},
   {text:'Remove the blank panel (keep it for the future).'},{text:'Align the module with the guide rails and slide it in evenly.'},
   {text:'Close the ejector levers and tighten the captive screws.'},{text:'Verify with show module / show inventory and check the status LED.',check:c=>moduleCheck(c)},
   {text:'Fit blank panels in any empty slots to keep airflow correct.'}],
  mistakes:['No ESD strap.','Forcing a module that is not aligned with the rails.','Leaving slots open (breaks the airflow path).'],triggers:['module','line card','network module','slot'],check:moduleCheck},
 {id:'optic',title:'Inspect, clean and insert an optic',category:'Optics & cabling',summary:'Fit a transceiver and fiber so the link comes up with healthy light levels.',
  tools:['Fiber inspection scope','One-click cleaner (LC/MPO) and lint-free wipes','Dust caps','Optical power meter (optional)'],
  safety:['Never look into a fiber or transceiver — invisible laser light can damage eyes.','Keep dust caps on until the moment you connect.'],
  steps:[{text:'Check the optic matches the port and the far end (same type, speed and wavelength).',detail:'SR ↔ OM3/OM4 multimode; LR/FR4 ↔ OS2 single-mode; DAC for a few metres.'},
   {text:'Insert the transceiver until it clicks, with the bail latch open; then close the latch.'},
   {text:'Inspect both fiber end-faces with the scope (IEC 61300-3-35 pass/fail).'},
   {text:'Clean with a one-click cleaner, then inspect again — "inspect, clean, inspect".'},
   {text:'Connect the fiber: Tx on one end must reach Rx on the other.'},
   {text:'Check DOM: show interfaces transceiver — Rx/Tx power within the low/high thresholds.',check:c=>opticCheck(c)}],
  mistakes:['Plugging an unscoped (dirty) connector — one speck can take a 100G link down.','Mixing SR and LR optics.','Forcing an optic in upside down.'],triggers:['optic','transceiver','sfp','qsfp','seat optic'],check:opticCheck},
 {id:'patch-cord',title:'Patch a cord (copper or fiber)',category:'Optics & cabling',summary:'Connect two ports with a factory-made patch cord: right type and length, clean, correctly oriented, routed, labelled and verified.',
  tools:['Patch cords of the right type and length (Cat6/Cat6A, OM4 aqua, OS2 yellow, DAC/AOC)','Fiber inspection scope and one-click cleaner','Hook-and-loop (Velcro) ties','Cable labels'],
  safety:['Never look into a fiber or an optic.','Do not yank cords by the jacket — press the latch and pull the connector.'],
  steps:[{text:'Pick the cord type for the ports: Cat6/Cat6A for RJ-45, OM4 with SR optics, OS2 with LR/FR4/DR optics, DAC/AOC for short QSFP/SFP runs.'},
   {text:'Pick the shortest length that reaches through the cable managers with a small service loop.',detail:'Too long = clutter and blocked airflow; too short = strain on the connector.'},
   {text:'Check the jacket print: category (Cat6A), fiber type (OM4/OS2) and any damage.'},
   {text:'Fiber: inspect both end-faces with the scope and clean if needed — inspect, clean, inspect.'},
   {text:'Fiber: keep polarity — an A-to-B duplex cord connects Tx on one end to Rx on the other.'},
   {text:'Seat each connector until it clicks (LC/RJ-45 latch, MPO key up); a DAC/optic bail latch closes.'},
   {text:'Route the cord through horizontal and vertical managers, away from fans and PSUs; bundle with Velcro.'},
   {text:'Label both ends with the same ID (TIA-606-C).',check:c=>labelCheck(c)},
   {text:'Verify: link LED green at both ends, then show interfaces — no input errors/CRC climbing.',check:c=>upCheck(linksOf(c,()=>true),c.board,'patched')}],
  mistakes:['Wrong fiber type for the optics (OM4 on LR optics).','Polarity flipped on duplex fiber.','Connector not fully seated (link flaps).','Cord far too long, coiled in front of the fans.','Label on one end only.'],
  triggers:['patch','patch cord','plug cable','connect cable','cord'],check:c=>{const l=upCheck(linksOf(c,()=>true),c.board,'patched');if(!l||!l.ok)return l;return labelCheck(c)??l;}},
 {id:'copper',title:'Terminate and patch copper (T568B)',category:'Optics & cabling',summary:'Terminate Cat6/Cat6A to T568B, patch it and test the link.',
  tools:['Cable stripper','Punch-down tool or RJ-45 crimper','Cat6/Cat6A cable and keystones/plugs','Cable tester or certifier'],
  safety:['Mind sharp blades and wire ends.','Keep data cable away from power cable runs.'],
  steps:[{text:'Strip about 25 mm of jacket without nicking the pairs.'},
   {text:'Arrange to T568B: white-orange, orange, white-green, blue, white-blue, green, white-brown, brown.'},
   {text:'Keep pairs twisted to within 13 mm (½ in) of the termination.'},{text:'Punch down / crimp and fit the strain relief.'},
   {text:'Keep the channel ≤ 100 m (90 m permanent link + 10 m cords).'},
   {text:'Test wire map (and certify for Cat6A) before patching.'},{text:'Patch the device and confirm the link LED.',check:c=>copperCheck(c)}],
  mistakes:['Mixing T568A and T568B on the same link.','Untwisting pairs too far (crosstalk).','Skipping the test.'],triggers:['copper','cat6','rj45','t568b','punch down','terminate','crimp'],check:copperCheck},
 {id:'fiber',title:'Patch fiber (polarity, end-face, bend radius)',category:'Optics & cabling',summary:'Patch duplex LC or MPO fiber so Tx meets Rx with clean end-faces and no tight bends.',
  tools:['Inspection scope and cleaner','LC/MPO patch cords of the right type (OM4 aqua, OS2 yellow)','Velcro straps'],
  safety:['Never look into fiber ends.','Dispose of fiber offcuts in a sharps container.'],
  steps:[{text:'Pick the right cord: OM4 (aqua) with SR optics, OS2 (yellow) with LR/FR4/DR optics.'},
   {text:'Check polarity: A-to-B duplex cords cross Tx→Rx; MPO trunks use one TIA-568.3 method (usually B) end to end.'},
   {text:'Inspect and clean both end-faces before every connection.'},
   {text:'Route without kinks: keep bends above the minimum radius (≈10× the cable diameter, or the cord\'s rating).'},
   {text:'Connect, then confirm link and DOM light levels.',check:c=>fiberCheck(c)}],
  mistakes:['Polarity flipped (both ends transmit into each other).','Multimode cord on single-mode optics.','Tight bends at the patch panel door.'],triggers:['fiber','fibre','lc','mpo','polarity'],check:fiberCheck},
 {id:'dress',title:'Dress and label cables',category:'Optics & cabling',summary:'Route, bundle and label cables so they are serviceable and do not block airflow.',
  tools:['Hook-and-loop (Velcro) ties','Cable labels / label printer','Horizontal and vertical cable managers'],
  safety:['Do not over-tighten bundles (crushes cable and breaks fiber).'],
  steps:[{text:'Route through cable managers; keep power and data on opposite sides.'},{text:'Bundle with Velcro, not zip ties.'},
   {text:'Leave a small service loop so equipment can slide out.'},{text:'Keep the fan and PSU areas clear for airflow.'},
   {text:'Label both ends with the same ID (TIA-606-C: cabinet-U:port to cabinet-U:port).',check:c=>labelCheck(c)}],
  mistakes:['Zip ties cutting into cable jackets.','Cables draped over fan trays.','Labels on one end only.'],triggers:['dress','label','velcro','cable management'],check:labelCheck},
 {id:'console',title:'Console into a device',category:'Console & boot',summary:'Reach the CLI over the serial console when the device has no network configuration.',
  tools:['Rollover (RJ-45 to DB9/USB) or USB-C/mini-USB console cable','Laptop with a terminal emulator (PuTTY, screen, SecureCRT)'],
  safety:['Use the console port, never an Ethernet port, for a rollover cable.'],
  steps:[{text:'Connect the console cable to the device\'s CONSOLE port and your laptop.'},
   {text:'Find the serial port (COMx / /dev/ttyUSB0) and open it at 9600 baud, 8 data bits, no parity, 1 stop bit, no flow control (9600 8N1).'},
   {text:'Press Enter until you see the prompt or the boot log.'},{text:'Log in (or answer the setup dialog on a new device).',check:c=>consoleCheck(c)}],
  mistakes:['Wrong baud rate (garbage characters).','Using a straight-through Ethernet cable.','Missing USB console driver.'],triggers:['console','serial','9600','rollover'],check:consoleCheck},
 {id:'power-on',title:'Power-on sequence and POST',category:'Console & boot',summary:'Power up in the right order and confirm a clean power-on self-test.',
  tools:['Console session (to watch the boot log)'],safety:['Ground the chassis and check the feed voltage before connecting power.'],
  steps:[{text:'Check grounding, airflow direction and that every PSU has a cord to its own feed (A/B).'},
   {text:'Connect the console first so you can watch POST.'},{text:'Switch on or plug in the PSUs.'},
   {text:'Watch the SYST LED: blinking green during POST, solid green when up; amber means a fault.'},
   {text:'Do not interrupt the boot; check show version and show environment when it finishes.',check:c=>poweredCheck(c)}],
  mistakes:['Powering on before grounding.','Pressing the MODE button during boot (can trigger a reset).'],triggers:['power on','boot','post','power-on'],check:poweredCheck},
 {id:'first-boot',title:'First boot: setup dialog, ZTP/POAP',category:'Console & boot',summary:'Bring a factory-default device to a base configuration manually or with zero-touch provisioning.',
  tools:['Console session','(ZTP) DHCP server with option 67/43 and a provisioning server'],safety:['Do not connect production uplinks until the base config and secrets are in place.'],
  steps:[{text:'On first boot, answer "no" to the setup dialog for a manual build (or let ZTP/PnP/POAP run).',detail:'IOS-XE: PnP/ZTP via DHCP; NX-OS: POAP; EOS: ZTP; Junos: ZTP.'},
   {text:'Set hostname, enable secret, management IP and default gateway.'},{text:'Create a local admin user and enable SSH.'},
   {text:'Save: copy running-config startup-config.',check:c=>setupCheck(c)}],
  mistakes:['Leaving the default/no password.','Forgetting to save.','Letting ZTP pull an unintended config (check the provisioning server).'],triggers:['first boot','setup dialog','ztp','poap','initial'],check:setupCheck},
 {id:'firmware',title:'Upgrade firmware safely',category:'Software',summary:'Upgrade the network OS in a maintenance window with a verified image and a rollback plan.',
  tools:['Release notes and compatibility matrix','Verified image and its published hash','TFTP/SCP/HTTP server','Console access'],
  safety:['Upgrade in a change window with a tested rollback plan.','Never power off during an install.'],
  steps:[{text:'Read the release notes; check upgrade path, ROMMON/FPGA and module compatibility.'},
   {text:'Back up the running configuration.'},{text:'Copy the image to flash and check free space.'},
   {text:'Verify the image hash (verify /md5 or /sha512) against the vendor\'s published value.'},
   {text:'Install in install mode (IOS-XE: install add file flash:<img> activate commit).'},
   {text:'After reload, check show version, show install summary, and that every service is back.'}],
  mistakes:['Skipping the hash check (corrupt image = boot loop).','Running out of flash space mid-copy.','Upgrading both members of a redundant pair at once.'],triggers:['firmware','upgrade','image','install'],check:()=>null},
 {id:'unifi-adopt',title:'Adopt a UniFi device',category:'Software',summary:'Bring a UniFi switch or AP under the UniFi Network application.',
  tools:['UniFi gateway/controller reachable from the device','(If needed) SSH client'],safety:['Change default credentials immediately after adoption.'],
  steps:[{text:'Connect the device to a port in the management network (it gets DHCP).'},
   {text:'If it is in another subnet, SSH in (default ubnt/ubnt) and run set-inform http://<controller>:8080/inform.'},
   {text:'In UniFi Network → Devices, click Adopt.'},{text:'Let it upgrade firmware and provision; assign port profiles / SSIDs.',check:c=>adoptCheck(c)}],
  mistakes:['Device in a VLAN that cannot reach the controller.','Forgetting the second set-inform after the first adoption request.'],triggers:['unifi','adopt','set-inform'],check:adoptCheck},
 {id:'ap-mount',title:'Mount a Wi-Fi AP and survey coverage',category:'Wireless',summary:'Place, mount and validate access points from a site survey.',
  tools:['Floor plan and predictive survey','Ceiling mount kit','PoE switch with enough budget','Survey tool / spectrum analyser'],
  safety:['Use a ladder rated for the height; have a spotter.','Respect plenum ratings for cables in air-handling spaces.'],
  steps:[{text:'Plan AP positions from a predictive survey (aim for −67 dBm or better for voice).'},
   {text:'Mount on the ceiling, antennas down, away from metal objects and ducts.'},{text:'Run Cat6/Cat6A to a PoE port with enough budget (802.3at/bt).'},
   {text:'Set channels and power (or RRM), and map SSIDs to VLANs.'},{text:'Do a validation survey and fix gaps or co-channel interference.',check:c=>apCheck(c)}],
  mistakes:['Mounting APs above the ceiling tiles or near metal.','Too many SSIDs (airtime overhead).','Insufficient PoE budget.'],triggers:['ap','access point','wifi','wi-fi','survey'],check:apCheck},
 {id:'cabinet',title:'Install and bay cabinets',category:'Data center',summary:'Position, level, bay and anchor data-center cabinets.',
  tools:['Pallet jack / dolly','Spirit level','Baying kit','Anchor kit (seismic zones)'],safety:['Move empty cabinets only; use enough people.','Anchor cabinets where seismic codes require it.'],
  steps:[{text:'Roll the empty cabinet into position on the floor grid / slab marks.'},{text:'Lower the leveling feet and level front-to-back and side-to-side.'},
   {text:'Bay adjacent cabinets with the baying kit; remove inner side panels between bayed cabinets if allowed.'},
   {text:'Anchor to the floor where required.'},{text:'Fit blanking panels, brush grommets and doors.'}],
  mistakes:['Leaving cabinets on their casters (they roll).','Uneven rows that prevent containment from fitting.'],triggers:['cabinet','baying','bay','row'],check:c=>{const m=dcModel(c.board);return m?ok('Data-hall rows and cabinets placed.'):null;}},
 {id:'grounding',title:'Ground and bond racks',category:'Data center',summary:'Bond every rack and chassis to the telecom grounding system (TIA-607).',
  tools:['Grounding lugs and bonding conductors (typically 6 AWG)','Paint-piercing washers','Crimper','Earth-resistance tester'],
  safety:['Bond before energising equipment.'],
  steps:[{text:'Run a bonding conductor from each rack to the row\'s ground bus / TGB.'},{text:'Use paint-piercing hardware so the bond reaches bare metal.'},
   {text:'Bond each chassis ground lug to the rack.'},{text:'Verify continuity and resistance to the TMGB.'}],
  mistakes:['Bonding to painted surfaces.','Daisy-chaining racks in series instead of to a bus.'],triggers:['ground','grounding','bond'],check:()=>null},
 {id:'containment',title:'Fit aisle containment',category:'Data center',summary:'Separate hot and cold air so cooling is efficient and inlets stay in range.',
  tools:['Containment kit (doors, roof panels or chimneys)','Blanking panels and brush grommets'],safety:['Keep fire-suppression and smoke detection effective (drop-away panels where required).'],
  steps:[{text:'Choose hot- or cold-aisle containment to match the cooling design.'},{text:'Fit end-of-row doors and roof panels.'},
   {text:'Install blanking panels in every empty U and seal cable cut-outs.'},{text:'Check inlet temperatures are within ASHRAE recommended (18–27 °C).',check:c=>containmentCheck(c)}],
  mistakes:['Gaps from missing blanking panels.','Blocking sprinkler coverage.'],triggers:['containment','hot aisle','cold aisle','blanking'],check:containmentCheck},
 {id:'pdu',title:'Install PDUs and A/B power',category:'Data center',summary:'Install rack PDUs on separate feeds and plug dual-PSU equipment A and B.',
  tools:['Rack PDUs (A and B)','Power cords (C13/C19) in two colours','Clamp meter'],safety:['Have an electrician connect PDUs to the branch circuits.','Keep continuous load ≤ 80% of the breaker rating.'],
  steps:[{text:'Mount PDU A and PDU B on opposite sides; feed them from different UPS/sources.'},{text:'Plug PSU 1 into PDU A and PSU 2 into PDU B (colour-coded cords).'},
   {text:'Balance load across phases.'},{text:'Test: switch off feed A and confirm everything stays up on B (and vice versa).',check:c=>abCheck(c)}],
  mistakes:['Both PSUs on the same PDU.','Overloading one phase.','Exceeding 80% of the circuit.'],triggers:['pdu','a/b','power feed','power cord'],check:abCheck},
 {id:'structured',title:'Install structured cabling',category:'Data center',summary:'Plan and install trunk cabling between patch panels, test it and document it.',
  tools:['Pre-terminated MPO/LC trunks or copper bundles','Patch panels/cassettes','OLTS/OTDR or copper certifier','Label printer'],safety:['Use overhead tray or underfloor pathways; never block airflow.'],
  steps:[{text:'Design pathways and patch-panel positions (TOR/EOR/MOR).'},{text:'Install trunks between panels; keep MPO polarity consistent.'},
   {text:'Test every link (Tier 1 loss, OTDR if long) and keep the reports.'},{text:'Label both ends (TIA-606-C) and update the pull list / DCIM.',check:c=>labelCheck(c)}],
  mistakes:['Untested links handed over.','Mixed polarity methods.','No documentation.'],triggers:['structured','trunk','patch panel','pull list'],check:labelCheck},
 {id:'commissioning',title:'Commission the data hall',category:'Data center',summary:'Prove the facility and network work before go-live (L1–L5 commissioning).',
  tools:['Commissioning plan and scripts','Load banks','Test reports and sign-off sheets'],safety:['Follow lock-out/tag-out on electrical tests.'],
  steps:[{text:'L1–L2: factory witness tests and installation verification of every component.'},{text:'L3: start-up of power and cooling systems.'},
   {text:'L4: functional tests — failover A/B, UPS, generator, CRAH redundancy.'},{text:'L5: integrated systems test ("pull the plug") with load banks.'},
   {text:'Network: links up, routing converged, monitoring and labels complete; sign off.',check:c=>poweredCheck(c)}],
  mistakes:['Skipping integrated failover tests.','Going live with open punch-list items.'],triggers:['commission','commissioning','go-live','bring-up'],check:poweredCheck},
];
export const PROCEDURE_CATEGORIES:ProcCategory[]=['Rack & power','Hardware','Optics & cabling','Console & boot','Software','Wireless','Data center'];
export const procedureById=(id:string)=>PROCEDURES.find(p=>p.id===id);

export type ProcContext={action?:string;device?:Device|string;port?:string;cableType?:string;text?:string;board?:Board};
const ACTION_MAP:Record<string,string>={'install-blanking':'blanking',blanking:'blanking','cable-manager':'cable-managers',shelf:'desktop-shelf','place-desktop':'desktop-shelf',keystone:'keystone-panel',cassette:'mpo-cassette',trace:'trace-cable','unifi-firmware':'unifi-firmware','drag-to-rack':'rack-mount',mount:'rack-mount',rack:'rack-mount','insert-psu':'psu-hot-swap','remove-psu':'psu-hot-swap',psu:'psu-hot-swap','swap-fan':'fan-swap',fan:'fan-swap','insert-module':'line-card',module:'line-card',
 'seat-optic':'optic',optic:'optic','plug-cable':'patch-cord',cable:'patch-cord',patch:'patch-cord',terminate:'copper','punch-down':'copper',crimp:'copper',console:'console','power-on':'power-on',power:'power-on','first-boot':'first-boot',firmware:'firmware',upgrade:'firmware',adopt:'unifi-adopt','place-ap':'ap-mount',ap:'ap-mount',
 cabinet:'cabinet',ground:'grounding',containment:'containment',pdu:'pdu','power-cord':'pdu',structured:'structured',label:'dress',commission:'commissioning'};
/** The procedure to show for what the learner is doing (action, device, cable type or free text). */
export function procedureFor(ctx:ProcContext):(Procedure&{notes:string[]})|undefined{
 const d=typeof ctx.device==='string'?(ctx.board?at(ctx.board,ctx.device):undefined):ctx.device;
 let id=ctx.action?ACTION_MAP[ctx.action]??(procedureById(ctx.action)?ctx.action:undefined):undefined;
 if(!id&&ctx.port&&/^Fo/.test(ctx.port))id='optic';
 if(!id&&d&&flavorOf(d)==='unifi'&&/adopt|setup/i.test(ctx.text??''))id='unifi-adopt';
 if(!id&&ctx.text){const t=ctx.text.toLowerCase();id=PROCEDURES.map(p=>({p,s:p.triggers.filter(k=>t.includes(k)).length+(p.title.toLowerCase().includes(t)?2:0)})).filter(x=>x.s>0).sort((a,b)=>b.s-a.s)[0]?.p.id;}
 const p=id?procedureById(id):undefined;if(!p)return undefined;
 return {...p,notes:d&&p.notesFor?p.notesFor(d):[]};
}
/** Full-text search over titles, summaries, triggers and steps (for the library). */
export function searchProcedures(q:string,cat?:ProcCategory):Procedure[]{
 const t=q.trim().toLowerCase();
 return PROCEDURES.filter(p=>(!cat||p.category===cat)&&(!t||[p.title,p.summary,...p.triggers,...p.steps.map(s=>s.text)].some(x=>x.toLowerCase().includes(t))));
}
/** Run a procedure's board check (null when the simulator cannot observe this procedure). */
export function checkProcedure(p:Procedure|string,c:ProcCtx):ProcCheck|null{const P=typeof p==='string'?procedureById(p):p;if(!P?.check)return null;try{return P.check(c);}catch(e){return no(`Could not evaluate: ${(e as Error).message}`);}}

// ---------------------------------------------------------------- Tools → "Label all cables (TIA-606-C)"
import {ports as slotPorts} from '../board.ts';
import {readDc,slotOfRack} from '../dc/model.ts';
import {cliName} from '../cli/common.ts';
import {realPortName} from '../references.ts';
/* TIA-606-C identifier used everywhere a cable end is labelled (label maker, planner riser cords, career objectives):
     FS.CAB-UU:PORT          e.g. 1A.A03-42:Te1/1/1   1A.IDF1-19:Gi1/0/49   WA.PC1F01-00:NIC1
   FS   floor space: hall number + row for data-center racks (1A); 1 + the rack row (default A) elsewhere; WA for work-area
        (unracked) gear.
   CAB  cabinet: row + position in a data hall (A03); otherwise the rack's short name — the text before " · ", alphanumerics,
        never truncated (IDF-1 · access → IDF1); unracked gear: the device name (alphanumerics).
   UU   top-of-device rack unit, two digits; 00 for unracked gear.
   PORT the port as the person reads it: the CLI short name on network gear (Gi1/0/49, Te1/1/1, Twe1/0/1, eth1/33/1),
        the printed position on patch panels (01, 24), the OS NIC name on servers (eno1, ens1f0), NIC<n> on PCs.
   A cable label carries both ends, "A / B", identical on both labels. */
const ABBR:[RegExp,string][]=[[/^HundredGigE/,'Hu'],[/^FortyGigabitEthernet/,'Fo'],[/^TwentyFiveGigE/,'Twe'],[/^TenGigabitEthernet/,'Te'],[/^GigabitEthernet/,'Gi'],[/^FastEthernet/,'Fa'],[/^Ethernet(?=\d+\/)/,'Eth']];
const abbr=(n:string)=>{for(const [re,a] of ABBR)if(re.test(n))return n.replace(re,a);return n;};
const alnum=(s:string)=>s.replace(/[^A-Za-z0-9]/g,'').toUpperCase();
/** The port token of a TIA-606 identifier (see the grammar above). */
export function labelPortToken(d:Device,port:string):string{
 const real=realPortName(d,port);
 if(d.kind==='patch'){const m=real.match(/(\d+)/);return m?m[1].padStart(2,'0'):port;}
 if(d.kind==='server'){
  // the faceplate name before " · " (GB300 tray: "CX8 1"…"CX8 4", "DPU p0", "BMC"; servers: eno1/ens1f0); spaces → "-" so each port is
  // distinct and the token stays one word; an internal slot id (Cu3/Fo2) falls back to the OS interface name
  const face=real.split(' · ')[0].split(' (')[0].trim().replace(/\s+/g,'-');
  if(face&&!/^(Cu|Fo|Se|Mgmt)\d+$/.test(face)&&/^[A-Za-z][\w./-]{0,15}$/.test(face))return face;
  // never collide with another port's printed name on the same box (the catalog's OS names can overlap the faceplate's)
  const faceOf=(p:string)=>realPortName(d,p).split(' · ')[0].split(' (')[0].trim().replace(/\s+/g,'-');
  const os=cliName(d,port),taken=slotPorts(d).some(p=>p!==port&&faceOf(p)===os);
  if(/^[A-Za-z][\w./-]{0,15}$/.test(os)&&!taken)return os;return `P${Math.max(1,slotPorts(d).indexOf(port)+1)}`;}
 if(d.kind==='workstation')return `NIC${Math.max(1,slotPorts(d).indexOf(port)+1)}`;
 const c=abbr(cliName(d,port));return /^[A-Za-z][\w/.:-]*$/.test(c)?c:`P${Math.max(1,slotPorts(d).indexOf(port)+1)}`;
}
/** Cabinet code and floor space for a rack (data hall row+position, else the rack's untruncated short name). */
export function cabinetOf(b:Board,rackId:string):{fs:string;cab:string}{
 const rack=b.racks.find(r=>r.id===rackId);if(!rack)return {fs:'WA',cab:'R'};
 for(const s of b.sites??[]){const m=readDc(s);if(!m)continue;const p=slotOfRack(m,rack.id);if(!p)continue;
  const hall=m.halls.findIndex(h=>h.id===p.hall.id)+1;return {fs:`${hall}${p.row.name}`,cab:`${p.row.name}${String(p.slot.position+1).padStart(2,'0')}`};}
 let cab=alnum(rack.name.split(' · ')[0])||`R${b.racks.indexOf(rack)+1}`;
 // two racks with the same short name stay distinct
 const same=b.racks.filter(r=>(alnum(r.name.split(' · ')[0])||'')===cab);if(same.length>1)cab=`${cab}${String(same.indexOf(rack)+1).padStart(2,'0')}`;
 return {fs:`1${rack.row??'A'}`,cab};
}
/** TIA-606-C identifier of one cable end. */
export function tia606Id(b:Board,d:Device|undefined,port:string):string{
 if(!d)return port;const p=labelPortToken(d,port);
 if(!d.rack||!b.racks.some(r=>r.id===d.rack))return `WA.${alnum(d.name)||'DEV'}-00:${p}`;
 const {fs,cab}=cabinetOf(b,d.rack);return `${fs}.${cab}-${String(d.unit).padStart(2,'0')}:${p}`;
}
/** Parse an identifier back into its fields (null when it is not in this grammar). */
export function parseTia606(id:string):{fs:string;cab:string;u:number;port:string}|null{const m=id.match(/^([0-9A-Z]+)\.([0-9A-Z]+)-(\d{2}):(\S+)$/);return m?{fs:m[1],cab:m[2],u:Number(m[3]),port:m[4]}:null;}
/** Both-ends label for a cable: "A / B" (printed identically on both labels). */
export const cableLabelFor=(b:Board,c:Board['cables'][number]):string=>`${tia606Id(b,b.devices.find(d=>d.id===c.a.device),c.a.port)} / ${tia606Id(b,b.devices.find(d=>d.id===c.b.device),c.b.port)}`;
const endCode=tia606Id;
/** Label every unlabelled cable at both ends with TIA-606-C identifiers (grammar above). Pure; keeps existing labels. */
export function autoLabelCables(board:Board):{board:Board;labelled:number}{
 let n=0;const dev=(id:string)=>board.devices.find(d=>d.id===id);
 const lab=(c:Board['cables'][number])=>{if(c.label)return c;n++;return {...c,label:`${endCode(board,dev(c.a.device),c.a.port)} / ${endCode(board,dev(c.b.device),c.b.port)}`};};
 const cables=board.cables.map(lab),svcCables=board.serviceCables?.map(lab);
 return {board:{...board,cables,...(svcCables?{serviceCables:svcCables}:{})},labelled:n};
}

// ================================================================ v30: passive-hardware procedures
import {psuFeeds,isPdu,pduFeed,serviceCables as svcCablesOf} from '../service.ts';
const modelIn=(b:Board,re:RegExp)=>b.devices.filter(d=>re.test(String(d.modelKey??'')));
const rackOf=(b:Board,d?:Device)=>d?.rack?b.racks.find(r=>r.id===d.rack):b.racks[0];
function managersCheck(c:ProcCtx):ProcCheck|null{if(!c.board.racks.length)return null;const m=modelIn(c.board,/^hcm-/);const racks=new Set(m.map(d=>d.rack).filter(Boolean));const need=c.board.racks.filter(r=>c.board.devices.some(d=>d.rack===r.id&&['switch','patch'].includes(d.kind)&&!/^hcm-/.test(String(d.modelKey??''))));const miss=need.filter(r=>!racks.has(r.id));return !need.length?null:miss.length?no(`${miss[0].name} has no horizontal cable manager next to its switch/patch panel.`):ok(`${m.length} cable manager(s) installed in ${racks.size} rack(s).`);}
function blankingCheck(c:ProcCtx):ProcCheck|null{const r=c.board.racks.filter(x=>!c.device||x.id===c.device.rack);if(!r.length)return null;const open=r.filter(x=>x.blanking===false);return open.length?no(`${open[0].name} has open U without blanking panels — hot exhaust recirculates to the inlets.`):ok(`Blanking panels fitted in ${r.length} rack(s).`);}
function shelfCheck(c:ProcCtx):ProcCheck|null{const desk=listOrAll(c).filter(d=>isDesktopUnit(d)&&!d.zeroU&&['router','firewall','switch'].includes(d.kind));if(!desk.length)return null;const off=desk.filter(d=>!deviceOnline(d));return off.length?no(`${off[0].name} is placed but not powered — connect its adapter / cord.`):ok(`${desk.map(d=>d.name).slice(0,3).join(', ')} on a shelf and powered.`);}
function keystoneCheck(c:ProcCtx):ProcCheck|null{const p=modelIn(c.board,/^(cat6a-24-stp|cat6-48-utp)$/);if(!p.length)return null;const loose=p.filter(d=>!d.rack);if(loose.length)return no(`${loose[0].name} is not mounted in a rack.`);const used=p.filter(d=>cables(c.board).some(x=>x.a.device===d.id||x.b.device===d.id));return used.length?ok(`${p.length} keystone panel(s) mounted; ${used.length} patched.`):no(`${p[0].name} is mounted but nothing is patched to it yet.`);}
function cassetteCheck(c:ProcCtx):ProcCheck|null{const p=modelIn(c.board,/^(fhd-1u-4cas|mpo-2u-adapter)$/);const mpo=cables(c.board).filter(x=>/mpo/i.test(x.type??''));if(!p.length&&!mpo.length)return null;const pol=new Set(mpo.map(x=>x.polarity??'B'));if(pol.size>1)return no(`MPO trunks mix polarity methods (${[...pol].join(', ')}) — use one TIA-568.3 method (usually B) end to end.`);const down=mpo.filter(x=>!linkDetail(c.board,x).up);return down.length?no(`MPO link dark: ${linkDetail(c.board,down[0]).reason}`):ok(`${p.length} cassette enclosure(s); ${mpo.length} MPO trunk(s) on method ${[...pol][0]??'B'}.`);}
function traceCheck(c:ProcCtx):ProcCheck|null{const l=linksOf(c,()=>true);if(!l.length)return null;const un=l.filter(x=>!x.label);if(un.length)return no(`${un.length} cable(s) have no label — you cannot trace what is not labelled.`);const down=l.filter(x=>!linkDetail(c.board,x).up);return down.length?no(`Traced: ${linkDetail(c.board,down[0]).reason}`):ok(`${l.length} cable(s) labelled and lit end to end.`);}
function thermalCheck(c:ProcCtx):ProcCheck|null{const r=fanCheck(c);if(!r)return null;const hot=listOrAll(c).filter(d=>hwStatus(d).fans.length&&hwStatus(d).fans.every(f=>!f.ok));return hot.length?no(`${hot[0].name} is in thermal shutdown — every fan tray is out.`):r;}
function unifiFwCheck(c:ProcCtx):ProcCheck|null{const a=adoptCheck(c);if(!a)return null;if(!a.ok)return a;const off=(c.device?[c.device]:c.board.devices).filter(d=>flavorOf(d)==='unifi'&&!deviceOnline(d));return off.length?no(`${off[0].name} is offline — it must stay powered while upgrading.`):ok('All adopted UniFi devices online.');}
PROCEDURES.push(
 {id:'cable-managers',title:'Install horizontal and vertical cable managers',category:'Optics & cabling',summary:'Fit 1U–2U horizontal managers next to switches and patch panels, and vertical managers on the rack sides, before patching.',
  tools:['1U/2U horizontal cable managers (finger duct / D-rings)','Vertical cable managers (per rack side)','Cage nuts and M6 screws','Cage nut tool'],
  safety:['Mind sharp duct fingers.','Do not block front-to-back airflow with oversized managers.'],
  steps:[{text:'Plan one horizontal manager for every 1U–2U of patch panel or 48-port switch (panel – manager – switch).'},
   {text:'Mount the horizontal managers at the planned U with cage nuts and screws.'},
   {text:'Fit vertical managers on both rack sides (or between bayed racks), sized for the cable count.'},
   {text:'Route patch cords: out of the port, into the nearest horizontal manager, then to the vertical manager.'},
   {text:'Close the covers; check nothing blocks fans or PSUs.',check:c=>managersCheck(c)}],
  mistakes:['No managers — cords hang across ports and fans.','Managers too small for the cord count.','Zip-tying bundles to the duct.'],triggers:['cable manager','horizontal manager','vertical manager','finger duct','d-ring'],check:managersCheck},
 {id:'blanking',title:'Install blanking panels (airflow)',category:'Data center',summary:'Close every empty U so hot exhaust cannot recirculate to the cold-aisle inlets.',
  tools:['1U/2U tool-less or screw-in blanking panels','Brush grommets for cable cut-outs'],safety:['Keep panels clear of rails that equipment will slide on.'],
  steps:[{text:'Identify every empty U on the rack front (elevation view).'},{text:'Snap or screw a blanking panel into each empty U.'},
   {text:'Seal cable cut-outs and gaps beside the rails with brush grommets / side strips.'},{text:'Re-check inlet temperatures after closing the gaps.',check:c=>blankingCheck(c)}],
  mistakes:['Leaving a few U open "for later" (they recirculate hot air).','Removing blanks to look inside and not putting them back.'],triggers:['blanking','blank panel','empty u'],check:blankingCheck},
 {id:'desktop-shelf',title:'Mount a desktop unit on a vented shelf',category:'Rack & power',summary:'Place desktop / wall-mount gear (UniFi gateways, small routers, modems) on a vented rack shelf, secured, with its adapter managed.',
  tools:['Vented cantilever or 4-post rack shelf','Velcro or a shelf strap','Cage nuts and screws'],safety:['Use a 4-post shelf for anything heavy; cantilever shelves have a weight limit.','Keep the unit\'s vents unobstructed.'],
  steps:[{text:'Mount the vented shelf at the planned U (cantilever on the front posts, or 4-post for heavy loads).'},
   {text:'Place the unit with its vents clear and ports facing the patching side.'},{text:'Strap it to the shelf so cords cannot pull it off.'},
   {text:'Secure the power adapter (shelf tray or Velcro) and cord it to the PDU / outlet.'},{text:'Power on and confirm it boots.',check:c=>shelfCheck(c)}],
  mistakes:['Stacking gear directly on top of a hot switch.','Leaving the power brick dangling from the outlet.','Blocking side vents against the rack wall.'],triggers:['shelf','desktop','vented shelf','wall mount','ucg'],check:shelfCheck},
 {id:'keystone-panel',title:'Install a keystone patch panel and ground a shielded panel',category:'Optics & cabling',summary:'Mount a keystone panel, punch down the horizontal cables to T568B jacks, and bond a shielded (STP) panel to the rack ground.',
  tools:['Keystone patch panel (UTP or shielded STP)','Keystone jacks of the same category','Punch-down tool','Ground wire and lug (shielded panels)','Cable certifier'],
  safety:['Bond shielded panels to ground — an unbonded shield can carry noise or fault current.'],
  steps:[{text:'Mount the panel at the planned U, usually above a horizontal cable manager.'},
   {text:'Dress the horizontal cables to the rear bar and cut to length with a small service loop.'},
   {text:'Terminate each cable to a keystone jack (T568B) and snap it into its numbered position.'},
   {text:'Shielded panel: bond the panel ground stud to the rack ground bar (and terminate the cable drain wire on the jack).'},
   {text:'Label the panel ports and certify every permanent link before patching.',check:c=>keystoneCheck(c)}],
  mistakes:['Unbonded shielded panel (shield becomes an antenna).','Mixing T568A and T568B jacks.','Jack category lower than the cable.'],triggers:['keystone','patch panel','stp panel','shielded panel'],check:keystoneCheck},
 {id:'mpo-cassette',title:'Install an MPO cassette (polarity)',category:'Optics & cabling',summary:'Fit MPO-to-LC cassettes in a fiber enclosure so trunks break out to LC with the right polarity.',
  tools:['Fiber enclosure (e.g. 1U, 4 cassettes)','MPO-12 to LC cassettes','MPO trunk (method B typical)','Inspection scope and MPO cleaner'],
  safety:['Never look into an MPO end-face — 12 lasers at once.'],
  steps:[{text:'Mount the enclosure and open the cassette tray.'},
   {text:'Check the polarity method: method B trunks (key up–key up) with matching cassettes; keep one method end to end.'},
   {text:'Inspect and clean the trunk MPO and the cassette rear MPO.'},{text:'Connect the trunk to the cassette rear (key orientation as the cassette marks).'},
   {text:'Slide the cassette in until it locks; LC fronts face the patching side.'},{text:'Patch LC cords and confirm the links come up.',check:c=>cassetteCheck(c)}],
  mistakes:['Mixed polarity methods (Tx meets Tx).','Pinned-to-pinned MPO (damages pins).','Dirty MPO end-faces.'],triggers:['mpo','cassette','polarity','breakout'],check:cassetteCheck},
 {id:'trace-cable',title:'Trace a cable end to end',category:'Optics & cabling',summary:'Follow a link from one port to the other through patch panels using labels, LEDs and a toner/VFL.',
  tools:['Cable labels / documentation','Tone generator and probe (copper)','Visual fault locator (fiber)','Flashlight'],safety:['Never look into a fiber with a VFL connected — look at the end-face from the side.'],
  steps:[{text:'Read the label at the near end: it names both ends (cabinet-U:port / cabinet-U:port).'},
   {text:'Find the port on the far device (or patch panel) from the label.'},
   {text:'If unlabelled: copper — tone it; fiber — shine a visual fault locator and look for the red glow.'},
   {text:'Through a patch panel, follow the front port to its rear through-run and on to the next segment.'},
   {text:'Confirm with the link LED / show interfaces / LLDP neighbours, and fix or add labels.',check:c=>traceCheck(c)}],
  mistakes:['Trusting the drawing instead of the label.','Unplugging live cords to "see which one goes dark".'],triggers:['trace','toner','tone','vfl','which cable'],check:traceCheck},
 {id:'fan-thermal',title:'Replace a failed fan tray within the thermal window',category:'Hardware',summary:'Swap a failed fan tray before the chassis overheats — most switches allow only 1–3 minutes with a tray out.',
  tools:['Replacement fan tray (same airflow)','ESD strap','Timer'],safety:['Have the spare out of its bag before pulling the old tray.','If two trays fail, plan a shutdown instead of racing the clock.'],
  steps:[{text:'Confirm which tray failed (amber FAN LED, show environment fan) and that the others run.'},
   {text:'Check the hardware guide for the time limit with a tray removed (typically 1–3 minutes) and start a timer.'},
   {text:'Pull the failed tray.'},{text:'Insert the replacement immediately until it latches.'},
   {text:'Confirm fan speeds and inlet temperature return to normal.',check:c=>thermalCheck(c)}],
  mistakes:['Pulling the tray before the spare is ready.','Wrong airflow tray.','Pulling a working tray by mistake.'],triggers:['fan thermal','thermal window','fan failed'],check:thermalCheck},
 {id:'unifi-firmware',title:'Upgrade UniFi firmware from the controller',category:'Software',summary:'Upgrade adopted UniFi switches, APs and the gateway from UniFi Network, in a safe order.',
  tools:['UniFi Network application (gateway / controller)','Release notes','Maintenance window'],safety:['Back up the UniFi Network settings first.','Upgrade the gateway last — it hosts the controller.'],
  steps:[{text:'Back up UniFi Network (Settings → System → Backups).'},{text:'Read the release notes; check controller-to-firmware compatibility.'},
   {text:'Devices → filter "Upgradable"; upgrade APs, then switches (they reboot one at a time).'},{text:'Upgrade the gateway / console last.'},
   {text:'Confirm every device is back online and adopted.',check:c=>unifiFwCheck(c)}],
  mistakes:['Upgrading every switch at once (whole site down).','Upgrading the gateway first and losing the controller mid-rollout.'],triggers:['unifi firmware','unifi upgrade','controller upgrade'],check:unifiFwCheck},
);

// ================================================================ v30: walkthrough targets
export type StepTargetKind='port'|'psu'|'fan'|'rack-u'|'menu'|'tab'|'cable'|'optic';
/** Static description of where a step happens; `menu` names a menu path or inspector tab. */
export type StepTargetSpec={kind:StepTargetKind;menu?:string};
/** Resolved UI target for the walkthrough: what to highlight on the current board. */
export type StepTarget={kind:StepTargetKind;deviceId?:string;slot?:string;rack?:string;u?:number;menu?:string;cableId?:string;label:string};
const T=(kind:StepTargetKind,menu?:string):StepTargetSpec=>({kind,...(menu?{menu}:{})});
/** Where each step happens, by procedure id (one entry per step). */
export const STEP_TARGETS:Record<string,StepTargetSpec[]>={
 'rack-mount':[T('rack-u'),T('rack-u'),T('tab','Physical'),T('rack-u'),T('rack-u'),T('tab','Physical · Rear'),T('tab','Physical · Rear'),T('rack-u')],
 'psu-hot-swap':[T('tab','CLI'),T('tab','Datasheet'),T('psu'),T('psu'),T('psu'),T('psu'),T('psu')],
 'fan-swap':[T('fan'),T('tab','Datasheet'),T('fan'),T('fan'),T('fan')],
 'line-card':[T('tab','Datasheet'),T('tab','Physical'),T('tab','Physical'),T('tab','Physical'),T('tab','CLI'),T('tab','Physical')],
 optic:[T('optic'),T('optic'),T('optic'),T('optic'),T('cable'),T('tab','CLI')],
 'patch-cord':[T('port'),T('cable'),T('cable'),T('port'),T('cable'),T('port'),T('cable'),T('cable'),T('port')],
 copper:[T('cable'),T('cable'),T('cable'),T('port'),T('cable'),T('cable'),T('port')],
 fiber:[T('cable'),T('cable'),T('port'),T('cable'),T('port')],
 dress:[T('cable'),T('cable'),T('cable'),T('tab','Physical · Rear'),T('cable')],
 console:[T('port'),T('tab','CLI'),T('tab','CLI'),T('tab','CLI')],
 'power-on':[T('psu'),T('tab','CLI'),T('psu'),T('tab','Physical'),T('tab','CLI')],
 'first-boot':[T('tab','CLI'),T('tab','CLI'),T('tab','CLI'),T('tab','CLI')],
 firmware:[T('tab','Datasheet'),T('tab','CLI'),T('tab','CLI'),T('tab','CLI'),T('tab','CLI'),T('tab','CLI')],
 'unifi-adopt':[T('port'),T('tab','CLI'),T('tab','Config'),T('tab','Config')],
 'ap-mount':[T('tab','Config · Wireless'),T('rack-u'),T('port'),T('tab','Config · Wireless'),T('tab','Config · Wireless')],
 cabinet:[T('rack-u'),T('rack-u'),T('rack-u'),T('rack-u'),T('rack-u')],
 grounding:[T('rack-u'),T('rack-u'),T('tab','Physical · Rear'),T('rack-u')],
 containment:[T('menu','View › Data Center'),T('menu','View › Data Center'),T('rack-u'),T('menu','View › Data Center · Monitor')],
 pdu:[T('rack-u'),T('psu'),T('menu','View › Data Center · Monitor'),T('psu')],
 structured:[T('menu','View › Data Center · Cabling'),T('cable'),T('cable'),T('cable')],
 commissioning:[T('menu','View › Data Center · Bring-up'),T('menu','View › Data Center · Bring-up'),T('psu'),T('menu','View › Data Center · Monitor'),T('menu','Tools › Health check')],
 'cable-managers':[T('rack-u'),T('rack-u'),T('rack-u'),T('cable'),T('rack-u')],
 blanking:[T('rack-u'),T('rack-u'),T('rack-u'),T('menu','View › Data Center · Monitor')],
 'desktop-shelf':[T('rack-u'),T('rack-u'),T('rack-u'),T('psu'),T('tab','Physical')],
 'keystone-panel':[T('rack-u'),T('cable'),T('port'),T('tab','Physical · Rear'),T('port')],
 'mpo-cassette':[T('rack-u'),T('cable'),T('port'),T('port'),T('rack-u'),T('cable')],
 'trace-cable':[T('cable'),T('port'),T('cable'),T('port'),T('port')],
 'fan-thermal':[T('fan'),T('tab','Datasheet'),T('fan'),T('fan'),T('fan')],
 'unifi-firmware':[T('tab','Config'),T('tab','Datasheet'),T('tab','Config'),T('tab','Config'),T('tab','Config')],
};
for(const p of PROCEDURES){const t=STEP_TARGETS[p.id];if(t)p.steps.forEach((s,i)=>{if(t[i])(s as ProcStep&{target?:StepTargetSpec}).target=t[i];});}

// Subject device for a procedure: the one the learner should act on (a problem first, else the first relevant device).
const firstWith=(b:Board,f:(d:Device)=>boolean)=>b.devices.find(f);
function subjectOf(b:Board,id:string):Device|undefined{
 const net=(d:Device)=>['switch','router','firewall','server'].includes(d.kind);
 const badPsu=(d:Device)=>{try{return hwStatus(d).psus.some(p=>!p.ok);}catch{return false;}},badFan=(d:Device)=>{try{return hwStatus(d).fans.some(f=>!f.ok);}catch{return false;}};
 const downFiber=cables(b).find(x=>x.media==='fiber'&&!linkDetail(b,x).up);
 switch(id){
  case 'psu-hot-swap':case 'pdu':case 'power-on':return firstWith(b,d=>net(d)&&badPsu(d))??firstWith(b,d=>net(d)&&!!d.rack)??firstWith(b,net);
  case 'fan-swap':case 'fan-thermal':return firstWith(b,d=>net(d)&&badFan(d))??firstWith(b,net);
  case 'optic':case 'fiber':return downFiber?at(b,downFiber.a.device):firstWith(b,d=>net(d)&&cables(b).some(x=>x.media==='fiber'&&(x.a.device===d.id||x.b.device===d.id)))??firstWith(b,net);
  case 'rack-mount':return firstWith(b,d=>net(d)&&!d.rack&&!isDesktopUnit(d))??firstWith(b,d=>net(d)&&!!d.rack);
  case 'desktop-shelf':return firstWith(b,d=>isDesktopUnit(d)&&!d.zeroU&&net(d));
  case 'keystone-panel':return modelIn(b,/^(cat6a-24-stp|cat6-48-utp)$/)[0]??firstWith(b,d=>d.kind==='patch');
  case 'mpo-cassette':return modelIn(b,/^(fhd-1u-4cas|mpo-2u-adapter)$/)[0]??firstWith(b,d=>d.kind==='patch');
  case 'cable-managers':return modelIn(b,/^hcm-/)[0]??firstWith(b,d=>d.kind==='switch'&&!!d.rack);
  case 'unifi-adopt':case 'unifi-firmware':return firstWith(b,d=>flavorOf(d)==='unifi');
  case 'ap-mount':return firstWith(b,d=>d.kind==='ap');
  case 'console':case 'first-boot':case 'firmware':case 'line-card':return firstWith(b,d=>['switch','router','firewall'].includes(d.kind));
  default:return firstWith(b,d=>net(d)&&!!d.rack)??firstWith(b,net);
 }
}
const cableFor=(b:Board,id:string,d?:Device)=>{const mine=(x:Board['cables'][number])=>!d||x.a.device===d.id||x.b.device===d.id;
 const pick=id==='dress'||id==='structured'||id==='trace-cable'||id==='patch-cord'?cables(b).find(x=>mine(x)&&!x.label):id==='mpo-cassette'?cables(b).find(x=>/mpo/i.test(x.type??'')):cables(b).find(x=>mine(x)&&!linkDetail(b,x).up);
 return pick??cables(b).find(mine);};
const nm=(b:Board,id?:string)=>id?at(b,id)?.name??id:'';
/** Resolve a procedure step's walkthrough target on the current board (null when the step has none or the board has nothing to point at). */
export function resolveStepTarget(board:Board,procedureId:string,stepIndex:number,deviceId?:string):StepTarget|null{
 const p=procedureById(procedureId);const step=p?.steps[stepIndex] as (ProcStep&{target?:StepTargetSpec})|undefined;const spec=step?.target;if(!p||!spec)return null;
 const d=deviceId?at(board,deviceId):subjectOf(board,procedureId);
 switch(spec.kind){
  case 'menu':case 'tab':return {kind:spec.kind,menu:spec.menu,...(d&&spec.kind==='tab'?{deviceId:d.id}:{}),label:spec.kind==='tab'&&d?`${d.name} → ${spec.menu}`:spec.menu??''};
  case 'psu':{if(!d)return null;let slot=1;try{const ps=hwStatus(d).psus;const f=psuFeeds(board,d);slot=(ps.find(x=>!x.ok)?.slot)??(f?.find(x=>!x.fed)?.psu)??1;}catch{/* default */}return {kind:'psu',deviceId:d.id,slot:String(slot),label:`${d.name} PSU ${slot}`};}
  case 'fan':{if(!d)return null;let slot=1;try{slot=hwStatus(d).fans.find(x=>!x.ok)?.slot??1;}catch{/* default */}return {kind:'fan',deviceId:d.id,slot:String(slot),label:`${d.name} fan tray ${slot}`};}
  case 'rack-u':{const r=rackOf(board,d);if(!r)return null;let u=d?.rack===r.id?d.unit:undefined;
   if(u===undefined){const used=new Set<number>();for(const x of board.devices)if(x.rack===r.id)for(let k=0;k<Math.max(1,deviceUnits(x));k++)used.add(x.unit+k);for(let k=r.units;k>=1;k--)if(!used.has(k)){u=k;break;}}
   return {kind:'rack-u',rack:r.id,...(u!==undefined?{u}:{}),...(d?{deviceId:d.id}:{}),label:`${r.name}${u!==undefined?` U${u}`:''}`};}
  case 'cable':{const c=cableFor(board,procedureId,d);if(!c)return null;return {kind:'cable',cableId:c.id,deviceId:c.a.device,slot:c.a.port,label:c.label??`${nm(board,c.a.device)} ${c.a.port} ↔ ${nm(board,c.b.device)} ${c.b.port}`};}
  case 'port':case 'optic':{
   const c=cableFor(board,procedureId,d);const dev=d??(c?at(board,c.a.device):undefined);if(!dev)return null;
   let slot=c&&(c.a.device===dev.id?c.a.port:c.b.device===dev.id?c.b.port:undefined);
   if(!slot){const ps=slotPorts(dev);slot=spec.kind==='optic'?ps.find(x=>x.startsWith('Fo')&&!cables(board).some(y=>(y.a.device===dev.id&&y.a.port===x)||(y.b.device===dev.id&&y.b.port===x))):ps.find(x=>!cables(board).some(y=>(y.a.device===dev.id&&y.a.port===x)||(y.b.device===dev.id&&y.b.port===x)));}
   if(procedureId==='console'){const con=svcCablesOf(board).find(x=>x.media==='console'&&(x.a.device===dev.id||x.b.device===dev.id));slot=con?(con.a.device===dev.id?con.a.port:con.b.port):'Con1';}
   return slot?{kind:spec.kind,deviceId:dev.id,slot,label:`${dev.name} ${slot}`}:{kind:spec.kind,deviceId:dev.id,label:dev.name};}
 }
}

// ================================================================ v30: per-step board checks
const psuSlot=(b:Board,d?:Device)=>{if(!d)return 1;try{return hwStatus(d).psus.find(x=>!x.ok)?.slot??1;}catch{return 1;}};
const STEP_CHECKS:Record<string,Record<number,(c:ProcCtx)=>ProcCheck|null>>={
 'rack-mount':{0:c=>{const d=c.device??subjectOf(c.board,'rack-mount');if(!d)return null;return d.rack?ok(`${d.name} is at ${rackOf(c.board,d)?.name} U${d.unit}.`):no(`${d.name} has no U position yet — drop it on the rack elevation.`);},3:c=>{const d=c.device??subjectOf(c.board,'rack-mount');if(!d)return null;return d.rack&&!mountIssue(c.board,d,d.rack,d.unit)?ok(`${d.name} occupies U${d.unit}${deviceUnits(d)>1?`–U${d.unit+deviceUnits(d)-1}`:''}.`):no(d.rack?mountIssue(c.board,d,d.rack,d.unit):`${d.name} is not in the rack yet.`);}},
 'psu-hot-swap':{
  2:c=>{const d=c.device??subjectOf(c.board,'psu-hot-swap');if(!d)return null;const s=psuSlot(c.board,d);const f=psuFeeds(c.board,d);if(!f)return null;const x=f.find(y=>y.psu===s);return x&&!x.pdu?ok(`PSU ${s} cord unplugged.`):no(`PSU ${s} still has its cord — unplug it before pulling the PSU.`);},
  3:c=>{const d=c.device??subjectOf(c.board,'psu-hot-swap');if(!d)return null;const p=hwStatus(d).psus;const out=p.find(x=>!x.installed);return out?ok(`PSU ${out.slot} is out of the chassis.`):no('Every PSU bay is still occupied.');},
  4:c=>{const d=c.device??subjectOf(c.board,'psu-hot-swap');if(!d)return null;const p=hwStatus(d).psus;return p.every(x=>x.installed&&!x.failed)?ok('Every PSU bay holds a working PSU.'):no(`PSU ${p.find(x=>!x.installed||x.failed)!.slot} is ${p.find(x=>!x.installed||x.failed)!.installed?'failed':'still empty'}.`);},
  5:c=>{const d=c.device??subjectOf(c.board,'psu-hot-swap');if(!d)return null;const f=psuFeeds(c.board,d);if(!f)return null;const m=f.find(x=>!x.fed);return m?no(`PSU ${m.psu} has no cord to a powered PDU outlet.`):ok(`PSUs fed from ${[...new Set(f.map(x=>`feed ${x.feed}`))].join(' and ')}.`);}},
 'fan-swap':{2:c=>{const d=c.device??subjectOf(c.board,'fan-swap');if(!d)return null;const o=hwStatus(d).fans.find(x=>!x.installed);return o?ok(`Fan tray ${o.slot} removed.`):no('All fan trays are still in.');},3:c=>fanCheck(c)},
 'fan-thermal':{2:c=>{const d=c.device??subjectOf(c.board,'fan-thermal');if(!d)return null;const o=hwStatus(d).fans.find(x=>!x.installed);return o?ok(`Fan tray ${o.slot} removed — the clock is running.`):no('All fan trays are still in.');},3:c=>thermalCheck(c)},
 optic:{1:c=>{const t=resolveStepTarget(c.board,'optic',1,c.device?.id);const d=t?.deviceId?at(c.board,t.deviceId):undefined;if(!d||!t?.slot)return null;const o=d.optics?.[t.slot];return o&&o!=='empty'?ok(`${o} module seated in ${d.name} ${t.slot}.`):no(`${d.name} ${t.slot} has no transceiver yet.`);},4:c=>{const t=resolveStepTarget(c.board,'optic',4,c.device?.id);return t?.cableId?ok('Fiber connected.'):no('No fiber connected yet.');}},
 'patch-cord':{5:c=>{const l=linksOf(c,()=>true);return l.length?ok(`${l.length} cord(s) seated.`):no('No cord plugged in yet.');}},
 console:{0:c=>consoleCheck(c)},
 'power-on':{0:c=>abCheck(c),2:c=>poweredCheck(c)},
 'line-card':{2:c=>moduleCheck(c)},
 pdu:{0:c=>{const r=rackOf(c.board,c.device);if(!r)return null;const p=c.board.devices.filter(d=>d.rack===r.id&&isPdu(d));const f=new Set(p.map(x=>pduFeed(x)));return f.has('A')&&f.has('B')?ok(`${r.name} has PDU A and PDU B.`):no(`${r.name} needs ${!f.has('A')?'PDU A':''}${!f.has('A')&&!f.has('B')?' and ':''}${!f.has('B')?'PDU B':''}.`);},1:c=>abCheck(c)},
 blanking:{1:c=>blankingCheck(c)},
 'cable-managers':{1:c=>managersCheck(c)},
 'mpo-cassette':{1:c=>cassetteCheck(c)},
 'trace-cable':{0:c=>labelCheck(c)},
 'keystone-panel':{0:c=>{const p=modelIn(c.board,/^(cat6a-24-stp|cat6-48-utp)$/)[0];return p?(p.rack?ok(`${p.name} at U${p.unit}.`):no(`${p.name} is not mounted yet.`)):null;}},
};
for(const p of PROCEDURES){const m=STEP_CHECKS[p.id];if(m)p.steps.forEach((s,i)=>{if(m[i]&&!s.check)s.check=m[i];});}
/** Run one step's board check (null when the step is not observable). */
export function checkStep(procedureId:string,stepIndex:number,c:ProcCtx):ProcCheck|null{const s=procedureById(procedureId)?.steps[stepIndex];if(!s?.check)return null;try{return s.check(c);}catch(e){return no(`Could not evaluate: ${(e as Error).message}`);}}
