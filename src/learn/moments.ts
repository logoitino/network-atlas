/* Teaching moments: turn a board change into a short, beginner-friendly card (what happened, why it matters,
   OSI layer, one concept and something to try next). Pure: compares two boards, touches no runtime. */
import {CABLE_TYPES,type Board,type Cable,type Device} from '../board.ts';
import {portDisplayName} from '../portNames.ts';
import {realPortName} from '../references.ts';
import type {NetConfig} from '../net/types.ts';
import {psuFeeds,isPdu,pduFeed,servicePort} from '../service.ts';
import {flavorOf} from '../cli/common.ts';
import {stpIsMst,mstInstance} from '../net/topology.ts';

export type Layer=1|2|3|4|7;
/** `tryNext` is a short imperative that fits on a button (≤ 42 chars); `tryWhy` carries any longer explanation. */
export type TeachingCard={title:string;what:string;why:string;layer:Layer;concept?:string;tryNext?:string;tryWhy?:string;topics?:string[];
 /** Every individual change when several landed at once (shown behind "Details"); `what` keeps at most two. */details?:string[]};
export const TRY_NEXT_MAX=42;

const eq=(a:unknown,b:unknown)=>JSON.stringify(a??null)===JSON.stringify(b??null);
const pn=(d:Device,p:string)=>{try{return portDisplayName(d,p);}catch{return p;}};
const card=(c:TeachingCard)=>c;
/** Power-supply card from the real feed state (cords to PDUs) when the device is cord-managed; null otherwise. */
function psuCard(b:Board,d:Device):TeachingCard|null{
 let f:ReturnType<typeof psuFeeds>;try{f=psuFeeds(b,d);}catch{f=undefined;}if(!f||!f.length)return null;
 const fed=f.filter(x=>x.fed),feeds=new Set(fed.map(x=>x.feed)),missing=f.filter(x=>!x.fed),name=d.name;
 const what=f.map(x=>`PSU ${x.psu}: ${x.fed?`${x.pdu} ${x.outletName??x.outlet} (feed ${x.feed})`:'no power — no cord to a powered PDU outlet'}`).join(' · ')+'.';
 const want=(x:{psu:number})=>x.psu%2===1?'A':'B';
 if(!fed.length)return card({title:`${name} has no power yet`,what,why:'In a rack with a PDU, a device is powered only through its cords: PSU 1 → PDU A, PSU 2 → PDU B.',layer:1,concept:'Power before cables: nothing links up until the PSUs have power.',tryNext:`Cord PSU ${missing[0].psu} to PDU ${want(missing[0])}`,tryWhy:'Select the device → Physical → Anatomy → PSU → choose a PDU outlet → Plug (or View → Rear view of racks and drag the cord).',topics:['hardware']});
 if(missing.length)return card({title:`${name} is on one feed only`,what,why:'It runs, but losing that PDU or feed takes it down — there is no redundancy yet.',layer:1,concept:'Redundant (1+1) power needs both PSUs fed from different feeds.',tryNext:`Cord PSU ${missing[0].psu} to PDU ${[...feeds][0]==='A'?'B':'A'}`,topics:['hardware']});
 if(feeds.size<2&&f.length>1)return card({title:`${name}: both PSUs on feed ${[...feeds][0]}`,what,why:'Both cords go to the same feed, so one feed failure still drops the device.',layer:1,concept:'Put PSU 1 on feed A and PSU 2 on feed B.',tryNext:`Move PSU 2 to PDU ${[...feeds][0]==='A'?'B':'A'}`,topics:['hardware']});
 return card({title:`${name}: redundant power on A and B`,what,why:'Each PSU is on its own feed: the device survives one PSU, one PDU or one feed failing.',layer:1,concept:'Redundant (1+1) power removes a single point of failure.',tryNext:'Run show environment',topics:['hardware']});
}
/** Teaching card for a power cord or console cable (service plane). */
function serviceCard(b:Board,c:Cable,added:boolean):TeachingCard|null{
 const a=b.devices.find(d=>d.id===c.a.device),z=b.devices.find(d=>d.id===c.b.device);if(!a||!z)return null;
 if(c.media==='power'){const [pdu,pe,dev,de]=isPdu(a)?[a,c.a,z,c.b]:[z,c.b,a,c.a];const psu=servicePort(dev,de.port)?.psu??1,feed=isPdu(pdu)?pduFeed(pdu):'?';
  let rest:{psu:number}[]=[];try{rest=psuFeeds(b,dev)?.filter(x=>!x.fed&&x.psu!==psu)??[];}catch{rest=[];}
  return card({title:added?`Power cord: ${dev.name} PSU ${psu} → ${pdu.name}`:`Power cord removed from ${dev.name} PSU ${psu}`,what:`${dev.name} PSU ${psu} ${added?'now draws from':'no longer draws from'} ${pdu.name} ${portDisplayName(pdu,pe.port)} (feed ${feed}).`,
   why:added?'Each PSU on its own feed (PSU 1 → A, PSU 2 → B) keeps the device up if one PDU or feed fails.':'With its cord gone the PSU has no input; if no other PSU is fed the device powers off.',layer:1,concept:'Power cords are the first cables in a rack — before any network cable.',
   tryNext:added?(rest.length?`Cord PSU ${rest[0].psu} to PDU ${feed==='A'?'B':'A'}`:'Run show environment'):'Check the PSU LED went amber',topics:['hardware']});}
 if(c.media==='console'){const isTerm=(d:Device)=>d.modelKey==='opengear-cm8148'||d.kind==='workstation';const dev=[a,z].find(d=>d.kind==='switch'||d.kind==='router'||d.kind==='firewall')??[a,z].find(d=>!isTerm(d))??z;return card({title:added?`Console cable to ${dev.name}`:`Console cable removed from ${dev.name}`,what:added?`${a.name} ${c.a.port} ↔ ${z.name} ${c.b.port}.`:'Out-of-band access to this device is gone.',why:'The console port reaches the CLI even with no network configuration (9600 8N1).',layer:1,tryNext:added?'Open the console':undefined,topics:['interfaces']});}
 return null;
}
const maskLen=(m:string)=>m.split('.').reduce((a,o)=>a+(Number(o)>>>0).toString(2).replace(/0/g,'').length,0);
const shortIf=(p:string)=>p.replace(/TenGigabitEthernet(?=\d)/g,'Te').replace(/TwentyFiveGigE(?=\d)/g,'Twe').replace(/HundredGigE(?=\d)/g,'Hu').replace(/FortyGigabitEthernet(?=\d)/g,'Fo').replace(/GigabitEthernet(?=\d)/g,'Gi');
const LAYER_RANK:Record<Layer,number>={3:0,4:1,2:2,7:3,1:4};
/** One short phrase for a card inside a combined summary ("address 10.0.10.1/24", "enabled", "access VLAN 10"). */
function brief(c:TeachingCard,name:string,port?:string):string{
 let t=c.title;
 for(const x of [port&&` on ${name} ${port}`,port&&`${name} ${port} `,port&&` ${port}`,` on ${name}`,`${name} `])if(x)t=t.split(x).join(' ').trim();
 t=t.replace(/^has address /,'address ').replace(/^is in VLAN/,'access VLAN').replace(/^is now a trunk$/,'trunk').replace(/^Allowed VLANs changed$/,'allowed VLANs').replace(/^Edge-port protection$/,'PortFast / BPDU Guard').replace(/^joined /,'').replace(/\s+/g,' ');
 t=shortIf(t).replace(/^(\S+\d) is in VLAN/,'$1 access VLAN');
 return /^[A-Z][a-z]+[\s-]/.test(t)?t[0].toLowerCase()+t.slice(1):t;
}
/** Several changes on one device → one summary card led by the most important change (L3 > L4 > L2 > L7 > L1). */
/** v37 (LRN-7): web-UI / controller gear has no CLI — never suggest "Run show …" there; point at its status page instead. */
function noCliNext(z:Device,c:TeachingCard):TeachingCard{
 if(!consumer(z)||!/^(Run show|Open the console)/.test(c.tryNext??''))return c;
 const app=(()=>{try{return flavorOf(z)==='unifi'?'UniFi Network':flavorOf(z)==='meraki'?'the Meraki dashboard':'the router app';}catch{return 'the router app';}})();
 return {...c,tryNext:`Check the status in ${app}`.slice(0,42),tryWhy:`${z.name} has no command line: open ${app} (Config tab) and read its status page.`};
}
/** Consumer / controller-managed gear (web UI, UniFi, Meraki): no interface or subinterface jargon in its cards. */
const consumer=(z:Device)=>{try{return ['webui','unifi','meraki'].includes(flavorOf(z));}catch{return false;}};
const plain=(z:Device,t:string)=>consumer(z)?t.replace(/[Ss]ubinterface (.+?)\.(\d+) for VLAN (\d+)/g,'network for VLAN $3').replace(/ \((\d+ ?[GM]bE|SFP\+?|PON[^)]*)\)/g,''):t;
function combine(z:Device,out:TeachingCard[]):TeachingCard|null{
 if(!out.length)return null;if(out.length===1)return {...out[0],title:plain(z,out[0].title),what:plain(z,out[0].what)};
 out=[...out].sort((x,y)=>LAYER_RANK[x.layer]-LAYER_RANK[y.layer]);const primary=out[0];
 const port=Object.keys({...z.portProfiles,...z.net?.ifaces,...z.optics}).concat(z.disabled).map(p=>pn(z,p)).find(P=>out.every(c=>c.title.includes(P)));
 const items=out.map(c=>plain(z,brief(c,z.name,port)));
 // one-sentence title by what changed, not a list of interface facts
 const txt=out.map(c=>c.title+' '+c.what).join(' '),has=(re:RegExp)=>re.test(txt);
 const cats=[has(/address|\/\d\d|gateway/i)&&'addresses',has(/\bNAT\b|overload|masquerade/)&&'internet sharing (NAT)',has(/VLAN|trunk|access port/i)&&'VLANs',has(/DHCP/)&&'DHCP',has(/route|OSPF|BGP/)&&'routing',has(/ACL|access-list|SSH|secret|password/i)&&'security',has(/shut|enabled|disabled/i)&&'port state'].filter(Boolean) as string[];
 const title=consumer(z)&&z.kind==='router'&&has(/NAT|outside|WAN|internet/i)&&has(/LAN/)?`Your ${z.name} now has an internet address and a home network`
  :(()=>{const lead=`Configured ${port?shortIf(port):z.name}: `,list=`${items.slice(0,2).join(', ')}${items.length>2?` +${items.length-2} more`:''}`;
    return (lead+list).length<=80?lead+list:`${lead}${cats.slice(0,2).join(' and ')||`${items.length} changes`}${items.length>2?` +${items.length-2} more`:''}`;})();
 const what=items.slice(0,2).map(x=>x[0].toUpperCase()+x.slice(1)).join('; ')+(items.length>2?` — and ${items.length-2} more (see Details)`:'')+'.';
 return {...primary,title,what,details:items.map(x=>x[0].toUpperCase()+x.slice(1)),topics:[...new Set(out.flatMap(c=>c.topics??[]))]};
}
const n=(d?:Device):NetConfig=>d?.net??{};
const hostIp=(d:Device)=>d.net?.host?.ip??d.net?.lease?.ip;
/** A useful ping target from this device: its gateway, else any other host with an address. */
function pingTarget(b:Board,d:Device):string|undefined{
 const gw=d.net?.host?.gateway??d.net?.lease?.gateway;if(gw)return gw;
 return b.devices.map(x=>x.id!==d.id?hostIp(x):undefined).find(Boolean);
}
const firstHostWithIp=(b:Board)=>b.devices.find(x=>['workstation','server'].includes(x.kind)&&hostIp(x));

function cableCard(b:Board,c:Cable,added:boolean):TeachingCard{
 const a=b.devices.find(d=>d.id===c.a.device),z=b.devices.find(d=>d.id===c.b.device);
 const label=c.type?CABLE_TYPES[c.type].label:c.media==='fiber'?'fiber':'copper';
 const ends=`${a?.name??'?'} ${a?pn(a,c.a.port):c.a.port} ↔ ${z?.name??'?'} ${z?pn(z,c.b.port):c.b.port}`;
 const fiber=c.media==='fiber'||/dac|om4|os2|mpo|aoc/i.test(c.type??'');
 const why=!added?'Without a cable there is no carrier: everything above Layer 1 on that link stops.':
  /dac/i.test(c.type??'')?'A DAC is a copper cable with transceivers built in: cheapest and fastest for a few metres inside a rack.':
  /os2/i.test(c.type??'')?'Single-mode OS2 fiber with LR-type optics reaches kilometres — use it between rooms or buildings.':
  /om4|mpo/i.test(c.type??'')?'Multimode OM4 with SR optics is the cheap choice for runs up to a few hundred metres in one room.':
  'Twisted-pair copper (Cat6) connects RJ-45 ports up to 100 m — the usual cable for desks, phones and access points.';
 const h=[a,z].find(d=>d&&['workstation','server'].includes(d.kind)&&hostIp(d))??firstHostWithIp(b),t=h&&pingTarget(b,h);
 return card({title:added?`Cable connected: ${label}`:`Cable removed: ${label}`,what:`${added?'Connected':'Disconnected'} ${ends}.`,why,layer:1,
  concept:'Layer 1 is the physical signal: the right cable and optics at both ends give a link (green LED).',
  tryNext:added?(h&&t?`Ping ${t} from ${h.name}`:'Check both link LEDs are green'):'Check the link LEDs went dark',tryWhy:added?'Both port LEDs should turn green before anything above Layer 1 can work.':'Pings across this link now fail.',topics:[fiber?'optics':'cabling']});
}

/** What a newly placed device is, in real-world terms (never "a new server" for a console server, PDU or power shelf). */
type Placed={what:string;why:string;tryNext:string;tryWhy:string;concept?:string;topics:string[];layer?:1|2|3|4|7};
export function placedRole(d:Device):Placed{
 const m=String(d.modelKey??'');
 if(m==='opengear-cm8148')return {what:'Out-of-band console server: 48 RJ-45 serial ports plus a management port on a separate OOB network.',why:'When the production network is down, the console server is how you still reach every device\'s CLI.',tryNext:'Cable a device console to it',tryWhy:'Run a rollover (RJ-45) or USB-C console cable from each device\'s CONSOLE port to a serial port, and uplink its management port to the OOB switch.',concept:'Out-of-band management uses its own network so you can fix the main one.',topics:['management']};
 if(m==='orv3-power-shelf'||m==='gb300-power-shelf')return {what:`Power shelf: rectifiers turn AC into 48 V DC on the rack busbar${m==='gb300-power-shelf'?' (33 kW, 6 × 5.5 kW)':''}.`,why:'Busbar racks have no PDUs or PSU cords: every sled and tray clips onto the busbar this shelf feeds.',tryNext:m==='orv3-power-shelf'?'Add the BBU shelf above it':'Mount the trays on the busbar',tryWhy:m==='orv3-power-shelf'?'Open Rack V3 pairs the power shelf with a battery backup shelf so the busbar rides through AC interruptions.':'Compute and NVLink switch trays take 48 V straight from the busbar.',concept:'Open Rack: centralised power shelves on a busbar replace per-server PSUs.',topics:['power']};
 if(m==='orv3-bbu-shelf')return {what:'Battery backup (BBU) shelf: holds the 48 V busbar up through AC dips and generator start.',why:'Without it, a short utility glitch reboots every sled in the rack.',tryNext:'Mount sleds on the busbar',tryWhy:'Yosemite sleds take power from the busbar, so they need no cords.',topics:['power']};
 if(/^blank-/.test(m))return {what:'Blanking panel: closes an empty U on the rack front.',why:'Open U let hot exhaust loop back to the cold-aisle inlets.',tryNext:'Fill the other open U',tryWhy:'Every empty U on the front gets a blank; one gap is enough to recirculate hot air.',topics:['power']};
 if(/^hcm-/.test(m))return {what:'Horizontal cable manager: finger duct between a switch and a patch panel.',why:'Cords run sideways through it instead of hanging across ports and fans.',tryNext:'Route patch cords through it',tryWhy:'Lay each cord from the adjacent ports into the nearest finger slot, then to the vertical manager.',topics:['cabling']};
 if(/^vcm-/.test(m))return {what:'Vertical cable manager: carries patch cords up and down the rack side.',why:'Keeps cords off the equipment and holds the bend radius.',tryNext:'Route cords up the rack side',tryWhy:'Run cords from the horizontal managers into it; keep power on the other side.',topics:['cabling']};
 if(/^shelf-/.test(m))return {what:'Vented rack shelf for desktop and wall-mount units.',why:'Desktop gear has no rack ears: it sits on a shelf with its vents clear.',tryNext:'Place a desktop unit on it',tryWhy:'Put the gateway, modem or small router on the shelf and strap it down.',topics:['racking']};
 if(d.kind==='patch')return {what:/stp|utp|cat6/.test(m)?'Copper keystone patch panel: passive, no power.':/mpo|cas/.test(m)?'Fiber enclosure with MPO cassettes: passive, no power.':'Fiber patch panel: passive LC adapters, no power.',why:'Permanent runs end on the panel; short patch cords do the rest.',tryNext:'Patch a cord to a front port',tryWhy:'Patch from the panel front to the switch; the rear side takes the permanent link or trunk.',topics:['cabling']};
 if(isPdu(d))return {what:'Rack PDU.',why:'Gear in the rack is powered through PDU outlets.',tryNext:'Cord each PSU to PDU A and B',tryWhy:'PSU 1 to feed A, PSU 2 to feed B.',topics:['power']};
 if(/^(yosemite|tioga|grand-teton|bryce)/.test(m))return {what:'Open Compute sled: no PSUs of its own — it takes 48 V from the ORv3 busbar.',why:'Sleds are powered by sliding onto the busbar; their network is a DAC to the rack switch.',tryNext:'DAC it to the rack switch',tryWhy:'Use a QSFP28 100G passive DAC from the sled NIC to an RSW downlink.',topics:['datacenter']};
 if(m==='gb300-compute-tray')return {what:'GB300 compute tray: 4 Blackwell Ultra GPUs, 2 Grace CPUs, liquid-cooled and busbar-powered.',why:'GPUs talk over NVLink inside the rack and over ConnectX-8 NICs to the fabric.',tryNext:'Cable its CX8 NICs to the leaves',tryWhy:'Each tray\'s four CX8 OSFP ports go to the Spectrum-X leaves at 800G.',topics:['datacenter']};
 if(m==='gb300-nvswitch-tray')return {what:'NVLink switch tray: joins the 72 GPUs of the rack into one NVLink domain.',why:'NVLink carries GPU-to-GPU traffic inside the rack at far higher bandwidth than Ethernet.',tryNext:'Check the NVLink spine',tryWhy:'NVLink runs over the rack\'s copper spine to every compute tray.',topics:['datacenter']};
 if(/^unvr/.test(m))return {what:'Network video recorder: stores and serves camera streams.',why:'Cameras record to it over the LAN.',tryNext:'Cable it to a switch',tryWhy:`Connect its uplink to an access switch in the camera VLAN.`,topics:['cabling']};
 if(/^g5-/.test(m))return {what:'PoE camera: powered and connected over one Ethernet cable.',why:'802.3af/at PoE carries power on the same Cat6 as data.',tryNext:'Cable it to a PoE switch port',tryWhy:'Use Cat6 to a PoE-capable switch port; check the PoE budget.',topics:['cabling']};
 if(d.kind==='ap')return {what:'Wireless access point, powered by PoE.',why:'It needs a PoE switch port and SSIDs mapped to VLANs.',tryNext:'Cable it to a PoE switch port',tryWhy:'One Cat6 cable carries both power (802.3at/bt) and data.',topics:['cabling']};
 if(d.kind==='phone')return {what:'IP phone, powered by PoE.',why:'Phones usually sit in a voice VLAN with the PC daisy-chained behind them.',tryNext:'Cable it to a PoE switch port',tryWhy:'Use Cat6 to a PoE switch port configured with a voice VLAN.',topics:['cabling']};
 if(d.kind==='workstation')return {what:'End-user PC.',why:'It needs a cable, an address and a gateway before it can reach anything.',tryNext:'Cable it to a switch',tryWhy:'Use Cat6 from its Ethernet port to a switch access port.',topics:['cabling']};
 const kindName:Record<string,string>={switch:'switch',router:'router',firewall:'firewall',server:'server'};
 return {what:`New ${kindName[d.kind]??d.kind}.`,why:'New gear does nothing until it is powered, cabled and configured.',concept:'Build networks bottom-up: power and cables first, then addresses and protocols.',tryNext:d.kind==='switch'?'Cable an uplink to it':'Cable it to a switch',tryWhy:`Pick a cable from the device tray's Connections tab and connect ${d.name} to a switch port.`,topics:['cabling']};
}
const powerOnNext=(z:Device)=>isPdu(z)?'Cord each PSU to PDU A and B':z.kind==='power'?'Mount sleds on the busbar':['switch','router','firewall'].includes(z.kind)?'Open the console':z.kind==='server'&&z.modelKey!=='opengear-cm8148'||z.kind==='workstation'?'Open the desktop':'Check its status LED';
function placedCard(after:Board,z:Device):TeachingCard{
 const r=placedRole(z);return card({title:`Added ${z.name}`,what:r.what,why:r.why,layer:r.layer??1,...(r.concept?{concept:r.concept}:{}),tryNext:r.tryNext,tryWhy:r.tryWhy,topics:r.topics});
}
function deviceCard(before:Board,after:Board,a:Device|undefined,z:Device|undefined):TeachingCard|null{
 if(!z)return a?card({title:`Removed ${a.name}`,what:`${a.name} and its cables are gone from the design.`,why:'Anything that depended on it (links, routes, gateways) now has to go another way or fails.',layer:1,topics:['cabling']}):null;
 if(!a&&isPdu(z)){const f=pduFeed(z),other=f==='A'?'B':'A',rackPdus=after.devices.filter(x=>x.rack&&x.rack===z.rack&&isPdu(x));const hasOther=rackPdus.some(x=>x.id!==z.id&&pduFeed(x)===other);
  return card({title:`Added ${z.name} (feed ${f})`,what:`Rack PDU on feed ${f}${z.rack?' in this rack':''}. Nothing in the rack is powered until each PSU has a cord to an outlet.`,why:'In a rack, power comes from the PDUs: PSU 1 on PDU A and PSU 2 on PDU B, so losing one feed keeps everything up.',layer:1,concept:'Build order in a rack: power (PDUs and cords) → mount → cable → configure.',tryNext:hasOther?'Cord each PSU to PDU A and B':`Add PDU ${other} on feed ${other}`,tryWhy:hasOther?"Open each device's rear view and drag a cord from PSU 1 to PDU A, PSU 2 to PDU B.":`A single PDU is a single point of failure; mount a second PDU on feed ${other}, then cord the PSUs.`,topics:['hardware']});}
 if(!a)return placedCard(after,z);
 const A=n(a),Z=n(z),name=z.name;
 const out:TeachingCard[]=[];const push=(c:TeachingCard)=>{if(!out.some(x=>x.title===c.title))out.push(c);};
 // hardware & power (Layer 1)
 if(a.power!==z.power)push(card({title:z.power?`${name} powered on`:`${name} powered off`,what:z.power?(isPdu(z)||z.kind==='power'?`${name} is live: its outlets / busbar now carry power.`:`${name} is booting; its status LED blinks then turns solid green.`):`${name} has no power${isPdu(z)||z.kind==='power'?': everything it feeds loses that supply':': all its links are down'}.`,why:'Every link, protocol and service depends on the device being powered.',layer:1,concept:'Check power and status LEDs first when nothing works.',tryNext:z.power?powerOnNext(z):undefined,tryWhy:z.power?(isPdu(z)||z.kind==='power'?'Power is distributed; the equipment it feeds can now boot.':['switch','router','firewall'].includes(z.kind)?`Watch ${name}'s boot messages in the console.`:`Open ${name}'s Desktop (IP settings, command prompt) once it has booted.`):undefined,topics:['hardware']}));
 if(!eq(a.psus,z.psus)||!eq(a.hw?.psus,z.hw?.psus))push(psuCard(after,z)??card({title:`Power supplies changed on ${name}`,what:`PSU bays: ${(z.hw?.psus??[]).length?(z.hw!.psus!).map(p=>`PSU ${p.slot} ${!p.installed?'empty':p.failed?'failed':p.unfed?'no power (no cord)':'OK'}${p.model?` (${p.model}${(p as {airflow?:string}).airflow?`, ${String((p as {airflow?:string}).airflow).replace(/-/g,' ')}`:''})`:''}`).join(' · '):z.psus?`PSU 1 ${z.psus[0]?'in':'out'} · PSU 2 ${z.psus[1]?'in':'out'}`:'default'}.`,why:'Two power supplies on separate A/B feeds let the device survive one PSU or one feed failing.',layer:1,concept:'Redundant (1+1) power removes a single point of failure.',tryNext:'Run show environment',topics:['hardware']}));
 if(!eq(a.hw?.fans,z.hw?.fans)||a.pulledFan!==z.pulledFan)push(card({title:`Fan trays changed on ${name}`,what:`Fan trays now: ${JSON.stringify(z.hw?.fans??'default')}.`,why:'A failed or missing fan makes the device run hot and turns the SYST/ALM LED amber.',layer:1,concept:'Hot-swappable fans and PSUs can be replaced without powering off.',tryNext:'Run show environment',tryWhy:'The SYST LED should be solid green again.',topics:['hardware']}));
 if(!eq(a.hw?.modules,z.hw?.modules))push(card({title:`Module changed on ${name}`,what:'A line card / network module was inserted or removed.',why:'Ports on a missing module disappear; their links go down.',layer:1,topics:['hardware']}));
 if(!eq(a.hw?.beacon,z.hw?.beacon))push(card({title:z.hw?.beacon?`Beacon on for ${name}`:`Beacon off for ${name}`,what:'The blue locator LED is '+(z.hw?.beacon?'blinking':'off')+'.',why:'In a room of identical racks, the beacon tells a field technician exactly which box to touch.',layer:1,topics:['hardware']}));
 if(!eq(a.optics,z.optics)){const p=Object.keys({...a.optics,...z.optics}).find(k=>a.optics?.[k]!==z.optics?.[k])!;push(card({title:`Transceiver changed in ${name} ${pn(z,p)}`,what:`${pn(z,p)} now has ${z.optics?.[p]??'no module'} (was ${a.optics?.[p]??'none'}).`,why:'Both ends of a fiber link need matching optics (same type and speed) and the right fiber: SR↔OM4, LR↔OS2.',layer:1,concept:'Optics convert electrical signals to light; mismatched optics = no link.',tryNext:'Run show interfaces transceiver',tryWhy:'Also check the port LED at both ends.',topics:['optics']}));}
 const shut=z.disabled.filter(p=>!a.disabled.includes(p)),noshut=a.disabled.filter(p=>!z.disabled.includes(p));
 if(shut.length)push(card({title:`${name} ${pn(z,shut[0])} shut down`,what:`${shut.map(p=>pn(z,p)).join(', ')} administratively down.`,why:'A shut port sends nothing even with a perfect cable — "administratively down" in show interfaces.',layer:1,concept:'shutdown / no shutdown turn a port off and on in software.',tryNext:'Run show ip interface brief',tryWhy:'Find the port marked administratively down.',topics:['interfaces']}));
 if(noshut.length)push(card({title:`${name} ${pn(z,noshut[0])} enabled`,what:`no shutdown on ${noshut.map(p=>pn(z,p)).join(', ')}.`,why:'Router interfaces start shut down; the port can now bring up a link if it is cabled.',layer:1,concept:'Status up / protocol up means Layers 1 and 2 are working on that interface.',tryNext:'Run show ip interface brief',tryWhy:'The port should now be up/up.',topics:['interfaces']}));
 // Layer 2
 const ports=[...new Set([...Object.keys(a.portProfiles??{}),...Object.keys(z.portProfiles??{})])];
 for(const p of ports){const x=a.portProfiles?.[p],y=z.portProfiles?.[p];if(eq(x,y))continue;
  if(y?.mode==='trunk'&&x?.mode!=='trunk')push(card({title:`${name} ${pn(z,p)} is now a trunk`,what:`Trunk carrying VLAN ${y.allowed.join(', ')}.`,why:'A trunk tags each frame with its VLAN ID (802.1Q) so one link can carry many VLANs between switches or to a router.',layer:2,concept:'Access ports carry one untagged VLAN; trunks carry many tagged VLANs.',tryNext:'Run show interfaces trunk',topics:['trunk']}));
  if(y?.mode==='trunk'&&x?.mode==='trunk')push(card({title:`Allowed VLANs changed on ${name} ${pn(z,p)}`,what:`Trunk now allows VLAN ${y.allowed.join(', ')} (was ${x.allowed.join(', ')}).`,why:'A VLAN missing from the allowed list is dropped on that trunk — a common reason one VLAN cannot cross.',layer:2,concept:'Both ends of a trunk should allow the same VLANs.',tryNext:'Run show interfaces trunk',topics:['trunk']}));
  if(y?.mode==='access')push(card({title:`${name} ${pn(z,p)} is in VLAN ${y.vlan}`,what:`Access port${x?.mode==='access'?` moved from VLAN ${x.vlan}`:''} to VLAN ${y.vlan}.`,why:'Devices only talk directly (at Layer 2) with others in the same VLAN; different VLANs need a router.',layer:2,concept:'A VLAN is a separate broadcast domain on the same switch.',tryNext:'Run show vlan brief',tryWhy:`Then ping a host in VLAN ${y.vlan}.`,topics:['vlan']}));
 }
 const newV=Object.keys(Z.vlans??{}).filter(v=>!A.vlans?.[v]);
 if(newV.length)push(card({title:`VLAN ${newV[0]} created on ${name}`,what:`VLAN ${newV.join(', ')}${Z.vlans?.[newV[0]]?` (${Z.vlans[newV[0]]})`:''} added to the VLAN database.`,why:'A VLAN must exist on the switch before ports can use it.',layer:2,concept:'VLANs split one physical switch into several logical ones.',tryNext:`Assign a port to VLAN ${newV[0]}`,tryWhy:`interface Gi1/0/2 → switchport access vlan ${newV[0]}`,topics:['vlan']}));
 const ifs=[...new Set([...Object.keys(A.ifaces??{}),...Object.keys(Z.ifaces??{})])];
 for(const p of ifs){const x=A.ifaces?.[p]??{},y=Z.ifaces?.[p]??{};if(eq(x,y))continue;
  if(x.nativeVlan!==y.nativeVlan)push(card({title:`Native VLAN ${y.nativeVlan??1} on ${name} ${pn(z,p)}`,what:'Untagged frames on this trunk now belong to VLAN '+(y.nativeVlan??1)+'.',why:'Both ends must use the same native VLAN, or untagged traffic leaks into the wrong VLAN.',layer:2,tryNext:'Compare both ends of the trunk',tryWhy:'Run show interfaces trunk on each switch.',topics:['trunk']}));
  if(!eq(x.channelGroup,y.channelGroup))push(card({title:`${name} ${pn(z,p)} joined Port-channel ${y.channelGroup?.id??'—'}`,what:`EtherChannel member (${y.channelGroup?.mode??'removed'}).`,why:'Bundled links act as one: more bandwidth and no spanning-tree blocking between them.',layer:2,concept:'LACP (mode active/passive) negotiates the bundle with the other switch.',tryNext:'Run show etherchannel summary',topics:['etherchannel']}));
  if(x.portfast!==y.portfast||x.bpduguard!==y.bpduguard)push(card({title:`Edge-port protection on ${name} ${pn(z,p)}`,what:`PortFast ${y.portfast?'on':'off'}, BPDU Guard ${y.bpduguard?'on':'off'}.`,why:'PortFast brings host ports up immediately; BPDU Guard shuts the port if someone plugs in a switch.',layer:2,topics:['stp']}));
  if(!eq(x.portSecurity,y.portSecurity))push(card({title:`Port security on ${name} ${pn(z,p)}`,what:`Max ${y.portSecurity?.max??'-'} MAC, violation ${y.portSecurity?.violation??'-'}${y.portSecurity?.sticky?', sticky':''}.`,why:'Only known devices may use the port; an unknown MAC can shut it down (err-disabled).',layer:2,topics:['port-security']}));
  if(x.ip!==y.ip||x.mask!==y.mask||x.routed!==y.routed)push(card({title:y.ip?`${name} ${pn(z,p)} has address ${y.ip}${y.mask?'/'+maskLen(y.mask):''}`:`${name} ${pn(z,p)} address removed`,what:y.ip?`IP ${y.ip} ${y.mask} on ${pn(z,p)}${y.routed?' (routed port)':''}.`:'IP address removed.',why:'An interface address puts the device on that subnet; it becomes the gateway or next hop for it.',layer:3,concept:'The mask decides which addresses are on the same subnet (reachable without a router).',tryNext:'Run show ip interface brief',topics:['ip-addressing']}));
  if(!eq(x.sub,y.sub)){const k=Object.keys(y.sub??{}).find(s=>!x.sub?.[s]);const s=k?y.sub![k]:undefined;push(card({title:`Subinterface ${pn(z,p)}.${k??''} for VLAN ${s?.vlan??''}`,what:s?`dot1Q ${s.vlan}, ${s.ip} ${s.mask}.`:'Subinterface changed.',why:'Router-on-a-stick: one physical port, one tagged subinterface per VLAN, each the gateway of its VLAN.',layer:3,tryNext:s?`Ping ${s.ip} from VLAN ${s.vlan}`:undefined,topics:['routing']}));}
  const hx=[...(x.helper??[]),...((A as {helpers?:Record<string,string[]>}).helpers?.[p]??[])],hy=[...(y.helper??[]),...((Z as {helpers?:Record<string,string[]>}).helpers?.[p]??[])];
  if(!eq(hx,hy))push(card({title:`DHCP relay on ${name} ${pn(z,p)}`,what:`ip helper-address ${hy.join(', ')}.`,why:'DHCP discovers are broadcasts that routers drop; the helper forwards them to the server as unicast.',layer:7,tryNext:'Run ipconfig /renew on a client',topics:['dhcp']}));
  if(!eq((x as {aclIn?:string}).aclIn,(y as {aclIn?:string}).aclIn)||!eq((x as {aclOut?:string}).aclOut,(y as {aclOut?:string}).aclOut))push(card({title:`Access list applied on ${name} ${pn(z,p)}`,what:`Inbound ${(y as {aclIn?:string}).aclIn??'none'}, outbound ${(y as {aclOut?:string}).aclOut??'none'}.`,why:'Packets are checked against the ACL lines in order; anything not permitted is dropped by the implicit deny.',layer:4,tryNext:'Run show access-lists',tryWhy:'Then test traffic that should be allowed and blocked.',topics:['acl']}));
  if(x.nat!==y.nat)push(card({title:`NAT ${y.nat??'off'} on ${name} ${pn(z,p)}`,what:`Interface marked ip nat ${y.nat??'(none)'}.`,why:'NAT rewrites addresses between inside (private) and outside (public) interfaces.',layer:3,topics:['nat']}));
 }
 const svis=[...new Set([...Object.keys(A.svis??{}),...Object.keys(Z.svis??{})])];
 for(const v of svis){const x=A.svis?.[v],y=Z.svis?.[v];if(eq(x,y))continue;
  if(!eq(x?.helper,y?.helper)||!eq((A as {helpers?:Record<string,string[]>}).helpers?.[`Vlan${v}`],(Z as {helpers?:Record<string,string[]>}).helpers?.[`Vlan${v}`]))push(card({title:`DHCP relay on ${name} Vlan${v}`,what:'ip helper-address configured.',why:'DHCP broadcasts from VLAN '+v+' are forwarded to the DHCP server on another subnet.',layer:7,tryNext:'Run ipconfig /renew on a client',tryWhy:'Use a client in that VLAN.',topics:['dhcp']}));
  if(!x||!y||x.ip!==y.ip||x.mask!==y.mask||x.shutdown!==y.shutdown)push(card({title:`Interface Vlan${v} on ${name}`,what:y?.ip?`Vlan${v} = ${y.ip} ${y.mask}${y.shutdown?' (shut down)':''}.`:'SVI removed or address cleared.',why:z.net?.ipRouting?`With ip routing on, Vlan${v} is the default gateway for every host in VLAN ${v}.`:`On a Layer 2 switch, Vlan${v} is just the management address.`,layer:3,concept:'An SVI is a virtual routed interface for a whole VLAN.',tryNext:y?.ip?`Ping ${y.ip} from VLAN ${v}`:undefined,topics:[z.net?.ipRouting?'routing':'ip-addressing']}));}
 for(const [helperKey,hs] of Object.entries((Z as {helpers?:Record<string,string[]>}).helpers??{}))if(!eq(hs,(A as {helpers?:Record<string,string[]>}).helpers?.[helperKey]))push(card({title:`DHCP relay on ${name} ${helperKey}`,what:`ip helper-address ${hs.join(', ')}.`,why:'DHCP discovers are broadcasts that routers drop; the helper forwards them to the server as unicast.',layer:7,tryNext:'Run ipconfig /renew on a client',topics:['dhcp']}));
 /* MST bridges (EOS with no mode, `spanning-tree mode mst`) elect on MST instance priorities only: a per-VLAN priority is stored
    but moves nothing there, and an instance priority is a real change (the engine's rule, topology stpIsMst; checker N3) */
 const mstP=(x:NetConfig)=>x.mst?.priority,zMst=stpIsMst(z);
 if(zMst&&eq(A.stp,Z.stp)&&eq(mstP(A),mstP(Z))&&!eq(A.stpVlan,Z.stpVlan)){const ch=[...new Set([...Object.keys(A.stpVlan??{}),...Object.keys(Z.stpVlan??{})])].filter(v=>A.stpVlan?.[v]!==Z.stpVlan?.[v]).sort((x,y)=>+x-+y),inst=mstInstance(z,+(ch[0]??1));
  push(card({title:`Per-VLAN spanning-tree priority on ${name} has no effect`,what:`${ch.map(v=>`VLAN ${v} priority ${Z.stpVlan?.[v]??32768}`).join(', ')} ${ch.length>1?'are':'is'} stored, but ${name} runs MSTP, so it has no effect: the root does not move.`,why:`In MSTP mode only the MST instance priority counts. Use spanning-tree mst ${inst} priority <value> to move the root${flavorOf(z)==='eos'?' (or spanning-tree mode rapid-pvst for a root per VLAN)':''}.`,layer:2,concept:'MSTP elects one root per instance, not per VLAN.',tryNext:'Run show spanning-tree',topics:['stp']}));}
 else if(!eq(mstP(A),mstP(Z))&&eq(A.stp,Z.stp)&&eq(A.stpVlan,Z.stpVlan)){const ch=[...new Set([...Object.keys(mstP(A)??{}),...Object.keys(mstP(Z)??{})])].filter(i=>mstP(A)?.[i]!==mstP(Z)?.[i]).sort((x,y)=>+x-+y);
  push(card({title:`Spanning-tree priority on ${name}`,what:ch.map(i=>`MST ${i} bridge priority ${mstP(Z)?.[i]??32768}`).join(', ')+'.',why:zMst?'The lowest bridge priority becomes root of the instance; every VLAN mapped to it builds its paths towards that root and blocks the redundant links.':`Stored for MST, but this switch runs per-VLAN spanning tree, so it applies only after spanning-tree mode ${flavorOf(z)==='eos'?'mstp':'mst'}.`,layer:2,concept:'STP prevents Layer 2 loops (broadcast storms).',tryNext:'Run show spanning-tree',topics:['stp']}));}
 else if(!eq(A.stp,Z.stp)||!eq(A.stpVlan,Z.stpVlan))push(card({title:`Spanning-tree priority on ${name}`,what:(()=>{const ch=[...new Set([...Object.keys(A.stpVlan??{}),...Object.keys(Z.stpVlan??{})])].filter(v=>A.stpVlan?.[v]!==Z.stpVlan?.[v]).sort((x,y)=>+x-+y); /* per-VLAN priority: name the VLANs that changed, not the switch-wide default (engine-protocols-1) */return eq(A.stp,Z.stp)&&ch.length?ch.map(v=>`VLAN ${v} bridge priority ${Z.stpVlan?.[v]??32768}`).join(', ')+'.':`Bridge priority ${Z.stp?.priority??32768}.`;})(),why:'The lowest bridge priority becomes root; all paths are built towards it and redundant links are blocked.',layer:2,concept:'STP prevents Layer 2 loops (broadcast storms).',tryNext:'Run show spanning-tree',topics:['stp']}));
 // hosts (Layer 3)
 if(!eq(A.host,Z.host)||!eq(A.lease,Z.lease)){const h=Z.host,l=Z.lease;
  if(l&&!eq(A.lease,l))push(card({title:`${name} got a DHCP lease`,what:`${l.ip} ${l.mask}, gateway ${l.gateway??'-'} from ${l.server}.`,why:'DHCP (Discover, Offer, Request, Ack) gives hosts an address, mask, gateway and DNS automatically.',layer:7,tryNext:l.gateway?`Ping ${l.gateway} from ${name}`:undefined,topics:['dhcp']}));
  if(h?.dns!==A.host?.dns)push(card({title:`${name} DNS server set to ${h?.dns??'none'}`,what:'The host will ask this server to turn names into addresses.',why:'Without DNS you must type IP addresses; with it, names like files.lab.local work.',layer:7,tryNext:'Try nslookup on this host',topics:['dns']}));
  const t=h?.gateway??pingTarget(after,z);
  if(h?.ip!==A.host?.ip||h?.mask!==A.host?.mask||h?.gateway!==A.host?.gateway||h?.mode!==A.host?.mode)push(card({title:`${name} IP settings changed`,what:h?.mode==='dhcp'?'The host now asks DHCP for its address.':`${h?.ip??'-'} / ${h?.mask??'-'}, gateway ${h?.gateway??'none'}.`,why:'The mask decides which addresses are local; everything else goes to the default gateway.',layer:3,concept:'IP address + mask + gateway: the three settings every host needs.',tryNext:t?`Ping ${t} from ${name}`:undefined,topics:[h?.gateway!==A.host?.gateway?'gateway':'ip-addressing']}));}
 if(A.ipRouting!==Z.ipRouting)push(card({title:Z.ipRouting?`IP routing enabled on ${name}`:`IP routing disabled on ${name}`,what:Z.ipRouting?`${name} now routes between its VLAN interfaces.`:`${name} only switches now.`,why:'A Layer 3 switch routes between VLANs in hardware once ip routing is on.',layer:3,tryNext:'Run show ip route',topics:['routing']}));
 if(!eq(A.routes,Z.routes)){const added=(Z.routes??[]).find(r=>!(A.routes??[]).some(x=>eq(x,r)));const def=added?.prefix==='0.0.0.0';
  push(card({title:added?(def?`Default route on ${name}`:`Static route to ${added.prefix} on ${name}`):`Static route removed on ${name}`,what:added?`${added.prefix} ${added.mask} via ${added.nextHop}.`:'A static route was deleted.',why:def?'Packets to any network not in the table follow the default route (gateway of last resort).':'A router only knows directly connected networks; static routes tell it how to reach the others.',layer:3,concept:'Routes must exist in both directions for replies to come back.',tryNext:'Run show ip route',tryWhy:added?`Then ping something in ${added.prefix}.`:undefined,topics:[def?'gateway':'static-route']}));}
 if(!eq(A.ospf,Z.ospf))push(card({title:`OSPF changed on ${name}`,what:Z.ospf?`OSPF ${Z.ospf.pid}, router-id ${Z.ospf.routerId??'auto'}, ${Z.ospf.networks.length} network statement(s).`:'OSPF removed.',why:'OSPF routers discover neighbors and share link-state information so every router computes best paths automatically.',layer:3,concept:'network statements choose which interfaces run OSPF and in which area.',tryNext:'Run show ip ospf neighbor',topics:['ospf']}));
 if(!eq(A.bgp,Z.bgp))push(card({title:`BGP changed on ${name}`,what:`AS ${Z.bgp?.asn??'-'}, ${Z.bgp?.neighbors.length??0} neighbor(s).`,why:'BGP exchanges routes between autonomous systems — and between rack and fabric switches in Meta data centers.',layer:3,topics:['routing']}));
 if(!eq(A.dhcpPools,Z.dhcpPools)||!eq((A as {dhcpExcluded?:unknown}).dhcpExcluded,(Z as {dhcpExcluded?:unknown}).dhcpExcluded)){const p=(Z.dhcpPools??[]).at(-1);push(card({title:`DHCP pool ${p?.name??''} on ${name}`,what:p?`${p.network} ${p.mask}, gateway ${p.gateway??'-'}, DNS ${p.dns??'-'}.`:'DHCP pools changed.',why:'Clients on that subnet can now get addresses automatically.',layer:7,concept:'Exclude addresses used by routers, servers and printers so they are never leased.',tryNext:'Run ipconfig /renew on a client',tryWhy:'Use a client in that subnet.',topics:['dhcp']}));}
 if(!eq(A.acls,Z.acls))push(card({title:`Access list changed on ${name}`,what:`${Object.keys(Z.acls??{}).length} access list(s) defined.`,why:'ACL lines are checked top to bottom; the first match wins and an implicit deny ends every list.',layer:4,tryNext:'Apply it with ip access-group',tryWhy:'An ACL does nothing until it is applied to an interface.',topics:['acl']}));
 if(!eq(A.nat,Z.nat))push(card({title:`NAT/PAT on ${name}`,what:Z.nat?.overload?`Inside addresses (ACL ${Z.nat.overload.acl}) share the outside interface address (overload).`:'NAT translations changed.',why:'Private addresses are not routed on the internet; PAT lets many hosts share one public address.',layer:3,tryNext:'Ping an outside address',tryWhy:'Then run show ip nat translations.',topics:['nat']}));
 // management & services (Layer 7)
 if(a.name!==z.name)push(card({title:`Hostname is now ${z.name}`,what:`${a.name} → ${z.name}.`,why:'A unique hostname appears in the prompt, logs and neighbor tables so you always know which box you are on.',layer:7,tryNext:'Save with copy run start',tryWhy:'copy running-config startup-config keeps it after a reload.',topics:['save-config']}));
 if(!eq(A.users,Z.users)||!eq(A.vty,Z.vty)||A.rsaKeyBits!==Z.rsaKeyBits||!eq(A.services?.ssh,Z.services?.ssh)||A.domain!==Z.domain)push(card({title:`Remote access changed on ${name}`,what:`SSH ${Z.services?.ssh?.enabled?`v${Z.services.ssh.version??2} on`:'off'}, VTY ${Z.vty?.transport?.join('/')??'default'} with ${Z.vty?.login??'line'} login, ${(Z.users??[]).length} local user(s).`,why:'SSH encrypts the management session; Telnet sends passwords in clear text.',layer:7,concept:'RSA keys need a hostname and a domain name; login local checks the username database.',tryNext:'SSH to it from a PC',tryWhy:'ssh -l <user> <switch address>',topics:['ssh']}));
 if(!eq(A.services,Z.services)||!eq(A.nameServers,Z.nameServers)){const s=Z.services??{};const what=[s.dns?.enabled&&`DNS (${s.dns.records.length} record(s))`,s.http?.enabled&&'HTTP',(s as {ntp?:{master?:boolean}}).ntp?.master&&'NTP master'].filter(Boolean).join(', ');
  push(card({title:`Services changed on ${name}`,what:what?`Now serving: ${what}.`:'Service settings changed.',why:'Applications (DNS, web, time, logging) run on top of a working network — Layer 7.',layer:7,tryNext:s.dns?.enabled?'Run nslookup from a client':s.http?.enabled?'Run curl from a client':undefined,tryWhy:s.http?.enabled&&!s.dns?.enabled?'curl http://<server address>':undefined,topics:[s.dns?.enabled?'dns':'services']}));}
 if(A.enableSecret!==Z.enableSecret||A.banner!==Z.banner||!eq((A as {lines?:unknown}).lines,(Z as {lines?:unknown}).lines))push(card({title:`Device security changed on ${name}`,what:'Enable secret, banner or line passwords updated.',why:'Protect privileged mode and the console/VTY lines; use strong secrets.',layer:7,tryNext:'Save with copy run start',tryWhy:'copy running-config startup-config keeps it after a reload.',topics:['save-config']}));
 if(!A.saved&&Z.saved)push(card({title:`${name} configuration saved`,what:'running-config copied to startup-config.',why:'Changes live in RAM until saved; a reload would lose unsaved work.',layer:7,concept:'running-config = now (RAM); startup-config = after reboot (NVRAM).',topics:['save-config']}));
 if(A.setupDone!==Z.setupDone)push(card({title:`${name} initial setup finished`,what:'The initial configuration dialog was answered.',why:'You can now configure the device from the CLI.',layer:7,tryNext:'Give it a hostname',tryWhy:'enable → configure terminal → hostname …',topics:['save-config']}));
 return combine(z,out);
}

/** Teaching card for the most significant change between two boards (optionally only for one device). */
export function explainChange(before:Board,after:Board,deviceId?:string):TeachingCard|null{
 const touches=(c:Cable)=>!deviceId||c.a.device===deviceId||c.b.device===deviceId;
 const added=after.cables.filter(c=>touches(c)&&!before.cables.some(x=>x.id===c.id));
 if(added.length)return cableCard(after,added[0],true);
 const removed=before.cables.filter(c=>touches(c)&&!after.cables.some(x=>x.id===c.id));
 if(removed.length)return cableCard(before,removed[0],false);
 const changed=after.cables.find(c=>touches(c)&&before.cables.some(x=>x.id===c.id&&x.type!==c.type));
 if(changed)return cableCard(after,changed,true);
 const sa=after.serviceCables??[],sb=before.serviceCables??[];
 const sAdd=sa.find(c=>touches(c)&&!sb.some(x=>x.id===c.id)),sDel=sAdd?undefined:sb.find(c=>touches(c)&&!sa.some(x=>x.id===c.id));
 const sc=sAdd?serviceCard(after,sAdd,true):sDel?serviceCard(before,sDel,false):null;if(sc)return sc;
 const ids=deviceId?[deviceId]:[...new Set([...before.devices.map(d=>d.id),...after.devices.map(d=>d.id)])];
 for(const id of ids){const a=before.devices.find(d=>d.id===id),z=after.devices.find(d=>d.id===id);if(eq(a,z))continue;const c=deviceCard(before,after,a,z);if(c)return z?noCliNext(z,c):c;}
 return null;
}
