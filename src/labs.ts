import {parseBoard,deviceUnits,type Board,type Device} from './board.ts';
import {seatCabledOptics} from './opticsSeat.ts';
import {powerProfile,rackPower} from './power.ts';
import {plugService,serviceTypesFor,servicePorts,syncPowerFeeds,isPdu,PDU_MODELS} from './service.ts';
import {campusPreset,metaPodPreset,gb300Nvl72Preset,gb300Nvl72PodPreset,rackColumns} from './presets.ts';
import {planScenario} from './planner/index.ts';

/* Router-on-a-stick: two VLANs on one access switch, routed by R1's dot1Q subinterfaces. */
const ROUTING_LAB='{"version":1,"devices":[{"id":"sw","kind":"switch","name":"SW1","x":500,"y":200,"power":true,"vlan":10,"rack":"","unit":1,"disabled":[],"modelKey":"c9300-48p","portProfiles":{"Cu1":{"mode":"access","vlan":10},"Cu2":{"mode":"access","vlan":20},"Cu4":{"mode":"trunk","allowed":[10,20]}}},{"id":"r1","kind":"router","name":"R1","x":500,"y":40,"power":true,"vlan":10,"rack":"","unit":1,"disabled":[],"modelKey":"c8300-2n2s-4t2x","net":{"ifaces":{"Cu1":{"sub":{"10":{"vlan":10,"ip":"10.0.10.1","mask":"255.255.255.0"},"20":{"vlan":20,"ip":"10.0.20.1","mask":"255.255.255.0"}}}}}},{"id":"pc1","kind":"workstation","name":"PC1","x":300,"y":420,"power":true,"vlan":10,"rack":"","unit":1,"disabled":[],"net":{"host":{"mode":"static","ip":"10.0.10.11","mask":"255.255.255.0","gateway":"10.0.10.1"}}},{"id":"pc2","kind":"workstation","name":"PC2","x":700,"y":420,"power":true,"vlan":20,"rack":"","unit":1,"disabled":[],"net":{"host":{"mode":"static","ip":"10.0.20.12","mask":"255.255.255.0","gateway":"10.0.20.1"}}}],"racks":[],"cables":[{"id":"24230af4-3e07-4fbe-8063-b4ebec0f2cf9","a":{"device":"sw","port":"Cu1"},"b":{"device":"pc1","port":"Cu1"},"media":"copper","type":"cat6-ethernet"},{"id":"aa53ff31-1728-4ab7-828c-581fc6cb2ef7","a":{"device":"sw","port":"Cu2"},"b":{"device":"pc2","port":"Cu1"},"media":"copper","type":"cat6-ethernet"},{"id":"c82fe964-684c-4a56-941f-f7d8e43de207","a":{"device":"sw","port":"Cu4"},"b":{"device":"r1","port":"Cu1"},"media":"copper","type":"cat6-ethernet"}]}';
/* unconfigured switch ports stay in VLAN 1 (default): only the ports the design assigns are in VLAN 10/20 */
export const routingLab=():Board=>{const b=withVlanDb(parseBoard(ROUTING_LAB));return {...b,devices:b.devices.map(d=>d.kind==='switch'?{...d,vlan:1}:d)};};
/** Presets carry their VLAN database explicitly: every VLAN an access port or a (short) trunk list uses exists on the
    switch, named after the same VLAN elsewhere on the board — `show vlan brief` / running-config agree with forwarding. */
export function withVlanDb(b:Board):Board{const names=new Map<string,string>();for(const d of b.devices)for(const [v,nm] of Object.entries(d.net?.vlans??{}))if(!/^VLAN\d{4}$/.test(nm))names.set(v,nm);
 return {...b,devices:b.devices.map(d=>{if(d.kind!=='switch')return d;const need=new Set<number>();for(const [,pr] of Object.entries(d.portProfiles??{})){if(pr.mode==='access'&&pr.vlan>1)need.add(pr.vlan);if(pr.mode==='trunk'&&pr.allowed.length<64)for(const v of pr.allowed)if(v>1&&v<1002)need.add(v);}
  const have=d.net?.vlans??{};const add=[...need].filter(v=>!have[String(v)]);if(!add.length)return d;return {...d,net:{...(d.net??{}),vlans:{...have,...Object.fromEntries(add.map(v=>[String(v),names.get(String(v))??`VLAN${String(v).padStart(4,'0')}`]))}}};})};}
/** Real rack power for a lab: every 19-inch rack with AC gear gets a feed-A and feed-B PDU sized for its load (0U AP8868 8 kW, or 1U 17.3 kW 3-phase), and every PSU is corded PSU odd → A,
    even → B — so the lab opens with redundant power, exactly as a commissioned rack would. */
export function withRackPower(b:Board):Board{
 let out=b;let n=0;
 for(const r of b.racks){
  if(r.standard==='orv3'||out.devices.some(d=>d.rack===r.id&&isPdu(d)))continue;
  const gear=out.devices.filter(d=>d.rack===r.id&&!isPdu(d)&&powerProfile(d).feed==='ac'&&servicePorts(d).some(p=>p.kind==='inlet'));if(!gear.length)continue;
  const draw=rackPower(out,r.id).drawW;
  const big=draw>8000*0.9,model=big?'pdu-1u-c13c19':'pdu-0u-ap8868';
  const used=new Set<number>();for(const d of out.devices)if(d.rack===r.id&&!d.zeroU)for(let k=0;k<Math.max(1,deviceUnits(d));k++)used.add(d.unit+k);
  const freeU=()=>{for(let u=r.units;u>=1;u--)if(!used.has(u)){used.add(u);return u;}return 1;};
  const count={A:0,B:0};
  const mk=(f:'A'|'B',oneU=big):Device=>{count[f]++;const id=`${r.id}-pdu-${f.toLowerCase()}${count[f]}`.slice(0,64);n++;return {id,kind:'power',name:`PDU-${f}${count[f]} · ${r.name}`.slice(0,40),x:(gear[0]?.x??600)+(f==='A'?-120:120),y:(gear[0]?.y??200)+40*count[f],power:true,vlan:1,rack:r.id,unit:oneU?freeU():1,disabled:[],modelKey:(oneU?'pdu-1u-c13c19':model) as Device['modelKey'],...(oneU?{}:{zeroU:{side:f==='A'?'left':'right'} as Device['zeroU']})};};
  const feeds:{A:Device[];B:Device[]}={A:[mk('A')],B:[mk('B')]};out={...out,devices:[...out.devices,...feeds.A,...feeds.B]};
  const outlets=(p:Device)=>servicePorts(p).filter(x=>x.kind==='outlet').map(x=>x.port);const usedOut=new Set<string>();
  const tryCord=(d:Device,inlet:string,pdu:Device)=>{for(const t of serviceTypesFor(d,inlet))for(const o of outlets(pdu)){const k=pdu.id+o;if(usedOut.has(k))continue;const res=plugService(out,{device:d.id,port:inlet},{device:pdu.id,port:o},t);if(res.board){out=res.board;usedOut.add(k);return true;}}return false;};
  for(const d of gear)for(const inlet of servicePorts(d).filter(x=>x.kind==='inlet')){const f=(inlet.psu??1)%2===1?'A':'B';
   if(feeds[f].some(p=>tryCord(d,inlet.port,p)))continue;
   const extra=mk(f,true);feeds[f].push(extra);out={...out,devices:[...out.devices,extra]};tryCord(d,inlet.port,extra);}
 }
 return n?syncPowerFeeds(out):out;
}
/** The reference campus of the v39 diagram, built by the planner scenario of the same name (one source of truth for
    the topology, its addressing and its verification). */
export const dualIspCampusLab=(vendor?:'arista'|'juniper'|'aruba'):Board=>planScenario('dual-isp-campus',vendor?{vendor} as never:{}).board;
export type LabPreset={id:string;label:string;sub:string;make:()=>Board;message:string;/** the preset carries its own Network Builder layout (rack columns): loading it must not auto-tidy by role */keepLayout?:boolean};
export const LAB_PRESETS:LabPreset[]=[
 {id:'meta-pod',label:'Meta F16-style pod',sub:'Wedge RSWs · Minipack2 fabric · Yosemite · ORv3',keepLayout:true,make:()=>rackColumns(withRackPower(metaPodPreset())),message:'Loaded a Meta F16-style pod: 2 Open Rack V3 racks with Wedge rack switches and Yosemite V3 sleds, uplinked to four Minipack2 fabric planes in a 19-inch network rack. The racks are in Data Center → Rack elevation.'},
 {id:'gb300',label:'NVIDIA GB300 NVL72 AI rack',sub:'72 Blackwell Ultra GPUs · NVLink · 800G Spectrum-X · liquid-cooled',keepLayout:true,make:()=>rackColumns(withRackPower(gb300Nvl72Preset())),message:'Loaded a GB300 NVL72 AI rack: 18 compute trays and 9 NVLink switch trays on a liquid-cooled busbar rack (≈120–135 kW, approx), each tray’s four ConnectX-8 SuperNICs cabled at 800G to two Spectrum-X SN5600 leaves. Open a tray to see GPUs, cold plates and NICs; Data Center → Monitor shows power and coolant.'},
 {id:'gb300-pod',label:'GB300 AI pod · 144 GPUs',sub:'2× NVL72 · Spectrum-X leaf/spine · eBGP · RoCE lossless',keepLayout:true,make:()=>rackColumns(withRackPower(gb300Nvl72PodPreset())),message:'Loaded a 2-rack GB300 AI pod: 144 GPUs in two NVLink domains, four SN5600 leaves and two spines (eBGP, RoCE lossless with PFC priority 3 + ECN). Open Tools → AI job simulator and run a 144-GPU all-reduce; then shut a spine uplink or remove PFC on a leaf and run it again.'},
 {id:'campus',label:'Campus core / access',sub:'Catalyst 9500 core · 9300 access · AP · phone',make:()=>withVlanDb(withRackPower(campusPreset())),message:'Loaded Campus core / access: a Catalyst 9500 core, two Catalyst 9300 access switches, an AP, an IP phone and PCs.'},
 {id:'dual-isp-campus',label:'Dual ISP · HSRP · EtherChannel campus',sub:'2 providers · R1/R2 NAT · HSRP gateways · LACP bundle · 4 dual-homed access switches',make:dualIspCampusLab,message:'Loaded the dual-ISP campus: two providers, R1 and R2 doing NAT per circuit, D-SW1/D-SW2 sharing each VLAN gateway with HSRP (and holding the spanning-tree root) over an EtherChannel, and A-SW1–A-SW4 dual-homed. Console in with enable secret Enable-2026! (admin / Admin-2026!). Ping 8.8.8.8 from PC1, then power off D-SW1 (or pull R1\'s ISP-1 cable) and watch it keep working.'},
 ...(['arista','juniper','aruba'] as const).map(v=>({id:`dual-isp-campus-${v}`,label:`Dual ISP campus · ${v==='arista'?'Arista':v==='juniper'?'Juniper':'HPE Aruba'}`,sub:`Same design on ${v==='arista'?'Arista 7280':v==='juniper'?'Juniper EX4400':'Aruba CX'} distribution/access · VRRP gateways · LACP bundle`,make:()=>dualIspCampusLab(v),
  message:`Loaded the dual-ISP campus on ${v==='arista'?'Arista':v==='juniper'?'Juniper':'HPE Aruba'}: the same two providers and NAT routers, with the distribution pair sharing each VLAN gateway with VRRP over an LACP bundle and dual-homed access switches.`})),
 {id:'capstone',label:'Capstone: HQ + data centre + WAN',sub:'802.1X · dual-ISP BGP TE · MPLS L3VPN to 2 branches · EVPN data centre · multicast video',make:()=>planScenario('capstone').board,message:'Loaded the capstone network: an HQ campus with 802.1X, two providers with traffic engineering, an MPLS L3VPN carrying two branches, an EVPN data centre with dual-homed servers, and a video stream from the data centre to HQ. Try: show authentication sessions on HQ-ACC-1, show ip bgp on HQ-EDGE-2, show ip route vrf CORP on PE-1, show ip mroute on HQ-CORE-1. Console: enable secret Enable-2026!.'},
 {id:'bgp-te',label:'Enterprise BGP traffic engineering',sub:'Dual-homed AS · local-pref out · prepend + MED in · route reflectors',make:()=>planScenario('bgp-te').board,message:'Loaded the BGP traffic-engineering lab: AS 65010 dual-homed to ISP-A and ISP-B with two route reflectors. Try show ip bgp 8.8.8.8 on EDGE-B (local-preference 200 wins), then shut EDGE-A\'s ISP circuit and watch both directions move to ISP-B. Console: enable secret Enable-2026!.'},
 {id:'mpls-l3vpn',label:'Service provider MPLS L3VPN',sub:'PE · P · PE · two customers with the same addresses · VRF + RD/RT',make:()=>planScenario('mpls-l3vpn').board,message:'Loaded the MPLS L3VPN lab: RED and BLUE both use 10.1.0.0/24 and 10.2.0.0/24. Ping 10.2.0.10 from RED-PC-1 and from BLUE-PC-1 — each reaches its own site. On PE-1 try show ip route vrf RED and show bgp vpnv4 unicast all; on P-1, show mpls forwarding-table.'},
 {id:'dot1x-nac',label:'Campus 802.1X NAC',sub:'802.1X · MAB · RADIUS VLANs · guest + critical VLAN',make:()=>planScenario('dot1x-nac').board,message:'Loaded the 802.1X lab: PC-1 authenticates by 802.1X, the phone and printer by MAB, PC-2 fails into the guest / auth-fail VLAN 900. Run show authentication sessions on ACC-1, then power off RADIUS-1 and re-authenticate a port to see the critical VLAN.'},
 {id:'multicast-video',label:'Live multicast video',sub:'PIM-SM · static RP · IGMP snooping · joined vs unjoined',make:()=>planScenario('multicast-video').board,message:'Loaded the multicast lab: SRC-1 streams to 239.1.1.1, RX-1 and RX-2 have joined, PC-NOJOIN has not. Run iperf -c 239.1.1.1 -u -T 32 on SRC-1 (-T 32 sets the multicast TTL: the default of 1 never leaves the first router), then show ip mroute on R2 and show ip igmp snooping groups on SW-2.'},
 {id:'routing',label:'Inter-VLAN routing',sub:'Router-on-a-stick · VLAN 10 & 20 · ping across',make:routingLab,message:'Loaded an inter-VLAN routing lab. Press P (send a test ping), click PC1 then PC2; switch to Simulation to watch every frame.'},
];
// Every lab seats the transceivers its cabling uses (cages are empty unless a module is seated).
for(const l of LAB_PRESETS){const mk=l.make;l.make=()=>seatCabledOptics(mk());}

