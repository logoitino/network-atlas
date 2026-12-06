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
const fiberCheck=(c:ProcCtx)=>upCheck(linksOf(c,x=>x.media==='fiber'),c.board,'fibre');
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
 {id:'optic',title:'Inspect, clean and insert an optic',category:'Optics & cabling',summary:'Fit a transceiver and fibre so the link comes up with healthy light levels.',
  tools:['Fibre inspection scope','One-click cleaner (LC/MPO) and lint-free wipes','Dust caps','Optical power meter (optional)'],
  safety:['Never look into a fibre or transceiver — invisible laser light can damage eyes.','Keep dust caps on until the moment you connect.'],
  steps:[{text:'Check the optic matches the port and the far end (same type, speed and wavelength).',detail:'SR ↔ OM3/OM4 multimode; LR/FR4 ↔ OS2 single-mode; DAC for a few metres.'},
   {text:'Insert the transceiver until it clicks, with the bail latch open; then close the latch.'},
   {text:'Inspect both fibre end-faces with the scope (IEC 61300-3-35 pass/fail).'},
   {text:'Clean with a one-click cleaner, then inspect again — "inspect, clean, inspect".'},
   {text:'Connect the fibre: Tx on one end must reach Rx on the other.'},
   {text:'Check DOM: show interfaces transceiver — Rx/Tx power within the low/high thresholds.',check:c=>opticCheck(c)}],
  mistakes:['Plugging an unscoped (dirty) connector — one speck can take a 100G link down.','Mixing SR and LR optics.','Forcing an optic in upside down.'],triggers:['optic','transceiver','sfp','qsfp','seat optic'],check:opticCheck},
 {id:'patch-cord',title:'Patch a cord (copper or fibre)',category:'Optics & cabling',summary:'Connect two ports with a factory-made patch cord: right type and length, clean, correctly oriented, routed, labelled and verified.',
  tools:['Patch cords of the right type and length (Cat6/Cat6A, OM4 aqua, OS2 yellow, DAC/AOC)','Fibre inspection scope and one-click cleaner','Hook-and-loop (Velcro) ties','Cable labels'],
  safety:['Never look into a fibre or an optic.','Do not yank cords by the jacket — press the latch and pull the connector.'],
  steps:[{text:'Pick the cord type for the ports: Cat6/Cat6A for RJ-45, OM4 with SR optics, OS2 with LR/FR4/DR optics, DAC/AOC for short QSFP/SFP runs.'},
   {text:'Pick the shortest length that reaches through the cable managers with a small service loop.',detail:'Too long = clutter and blocked airflow; too short = strain on the connector.'},
   {text:'Check the jacket print: category (Cat6A), fibre type (OM4/OS2) and any damage.'},
   {text:'Fibre: inspect both end-faces with the scope and clean if needed — inspect, clean, inspect.'},
   {text:'Fibre: keep polarity — an A-to-B duplex cord connects Tx on one end to Rx on the other.'},
   {text:'Seat each connector until it clicks (LC/RJ-45 latch, MPO key up); a DAC/optic bail latch closes.'},
   {text:'Route the cord through horizontal and vertical managers, away from fans and PSUs; bundle with Velcro.'},
   {text:'Label both ends with the same ID (TIA-606-C).',check:c=>labelCheck(c)},
   {text:'Verify: link LED green at both ends, then show interfaces — no input errors/CRC climbing.',check:c=>upCheck(linksOf(c,()=>true),c.board,'patched')}],
  mistakes:['Wrong fibre type for the optics (OM4 on LR optics).','Polarity flipped on duplex fibre.','Connector not fully seated (link flaps).','Cord far too long, coiled in front of the fans.','Label on one end only.'],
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
 {id:'fiber',title:'Patch fibre (polarity, end-face, bend radius)',category:'Optics & cabling',summary:'Patch duplex LC or MPO fibre so Tx meets Rx with clean end-faces and no tight bends.',
  tools:['Inspection scope and cleaner','LC/MPO patch cords of the right type (OM4 aqua, OS2 yellow)','Velcro straps'],
  safety:['Never look into fibre ends.','Dispose of fibre offcuts in a sharps container.'],
  steps:[{text:'Pick the right cord: OM4 (aqua) with SR optics, OS2 (yellow) with LR/FR4/DR optics.'},
   {text:'Check polarity: A-to-B duplex cords cross Tx→Rx; MPO trunks use one TIA-568.3 method (usually B) end to end.'},
   {text:'Inspect and clean both end-faces before every connection.'},
   {text:'Route without kinks: keep bends above the minimum radius (≈10× the cable diameter, or the cord\'s rating).'},
   {text:'Connect, then confirm link and DOM light levels.',check:c=>fiberCheck(c)}],
  mistakes:['Polarity flipped (both ends transmit into each other).','Multimode cord on single-mode optics.','Tight bends at the patch panel door.'],triggers:['fibre','fiber','lc','mpo','polarity'],check:fiberCheck},
 {id:'dress',title:'Dress and label cables',category:'Optics & cabling',summary:'Route, bundle and label cables so they are serviceable and do not block airflow.',
  tools:['Hook-and-loop (Velcro) ties','Cable labels / label printer','Horizontal and vertical cable managers'],
  safety:['Do not over-tighten bundles (crushes cable and breaks fibre).'],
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
const ACTION_MAP:Record<string,string>={'drag-to-rack':'rack-mount',mount:'rack-mount',rack:'rack-mount','insert-psu':'psu-hot-swap','remove-psu':'psu-hot-swap',psu:'psu-hot-swap','swap-fan':'fan-swap',fan:'fan-swap','insert-module':'line-card',module:'line-card',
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
import {tia606Label} from '../panels.ts';
import {readDc,slotOfRack} from '../dc/model.ts';
const endCode=(b:Board,d:Device|undefined,port:string):string=>{
 if(!d)return port;const pn=Math.max(1,slotPorts(d).indexOf(port)+1);
 const rack=b.racks.find(r=>r.id===d.rack);
 if(!rack){const n=d.name.replace(/[^A-Za-z0-9]/g,'').toUpperCase().slice(0,10)||'DEV';return `${n}:${String(pn).padStart(2,'0')}`;}
 // Data-center racks: floor space = hall number + row (e.g. 1A), cabinet = row + position (e.g. A03).
 for(const s of b.sites??[]){const m=readDc(s);if(!m)continue;const p=slotOfRack(m,rack.id);if(!p)continue;
  const hall=m.halls.findIndex(h=>h.id===p.hall.id)+1,cab=`${p.row.name}${String(p.slot.position+1).padStart(2,'0')}`;
  return tia606Label(cab,d.unit,pn,`${hall}${p.row.name}`);}
 return tia606Label(rack.name,d.unit,pn,rack.row?`1${rack.row}`:undefined);
};
/** Label every unlabelled cable at both ends, TIA-606-C style: "<floor>.<cabinet>-<U>:<port> / …"
    (e.g. "1A.A01-42:07 / 1A.A02-40:01"; unracked devices use NAME:port). Pure; keeps existing labels. */
export function autoLabelCables(board:Board):{board:Board;labelled:number}{
 let n=0;const dev=(id:string)=>board.devices.find(d=>d.id===id);
 const lab=(c:Board['cables'][number])=>{if(c.label)return c;n++;return {...c,label:`${endCode(board,dev(c.a.device),c.a.port)} / ${endCode(board,dev(c.b.device),c.b.port)}`};};
 const cables=board.cables.map(lab),svcCables=board.serviceCables?.map(lab);
 return {board:{...board,cables,...(svcCables?{serviceCables:svcCables}:{})},labelled:n};
}
