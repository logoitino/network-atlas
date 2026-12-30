/* Public-datasheet / OCP-public specs for Ciena (optical + XGS-PON), OCP fabric, and commercial OOB/WAN/office
   platforms used across data center sites. Every source is a public vendor or OCP document; class estimates are marked approx. */
import type {DeviceSpec,PortGroup,FeatureEntry} from './types.ts';
import {Y,N,L,FS_SONIC,FS_EOS,FS_JUNOS_EX,FS_JUNOS_MX,FS_C9500,FS_IOSXE_ROUTER} from './features.ts';

const g=(count:number,connector:PortGroup['connector'],speedsG:number[],o:Partial<PortGroup>={}):PortGroup=>({count,connector,speedsG,...o});
const OCP_LIC=[{name:'Open source (SONiC)',unlocks:'Linux Foundation SONiC + FRRouting; no feature licences'}];
const EOS_LIC=[{name:'EOS base',unlocks:'L2, static, MLAG, VXLAN (static), ACLs'},{name:'EOS Enhanced (E)',unlocks:'OSPF, BGP, IS-IS, PIM, EVPN'}];
const JUNOS_LIC=[{name:'Junos Base',unlocks:'L2, static, basic OSPF'},{name:'Junos Advanced / Premium',unlocks:'Full BGP, IS-IS, EVPN-VXLAN, MPLS/SR'}];
const SAOS_FEAT:Record<string,FeatureEntry>={bgp:Y('BGP / IS-IS / OSPF (SAOS 10)'),ospf:Y(),isis:Y(),static:Y(),mpls:Y('Segment Routing / MPLS'),lacp:Y(),lldp:Y(),ipv6:Y(),svi:Y(),qos:Y(),stp:N('Carrier Ethernet / G.8032 / XGS-PON aggregation'),hsrp:N(),eigrp:N(),nat:N()};
const OPT_FEAT:Record<string,FeatureEntry>={lldp:Y(),ipv6:Y('IPv6 management / OSC'),static:Y(),ospf:Y('Optical supervisory control plane',true),bgp:N('Layer 0/1 optical transport — no IP BGP forwarding'),stp:N(),nat:N(),vlan:N()};
const XR_FEAT:Record<string,FeatureEntry>={...FS_IOSXE_ROUTER,mpls:Y('MPLS / SR-MPLS / SRv6 (IOS-XR)'),isis:Y('IS-IS'),bgp:Y('Full-scale BGP / EVPN / L3VPN'),ecmp:Y(),vrf:Y(),ipv6:Y(),hsrp:Y(),vrrp:Y(),eigrp:N('IOS-XR uses OSPF/IS-IS/BGP'),stp:N('Carrier edge router')};
const SRX_FEAT:Record<string,FeatureEntry>={...FS_JUNOS_MX,nat:Y('Source / destination / static NAT'),ipsec:Y('Route- and policy-based IPsec VPN'),'zone-firewall':Y('Security zones & policies'),ips:L('IDP signature licence'),appid:L('AppSecure licence'),url:L('Web filtering licence'),vrrp:Y(),hsrp:N(),eigrp:N()};
const ARISTA_CAMPUS:Record<string,FeatureEntry>={...FS_EOS,poe:Y(),'perpetual-poe':Y(undefined,true),'fast-poe':Y(undefined,true),dot1x:Y('802.1X / MAB, dynamic VLAN'),cdp:N('LLDP only'),stacking:N('Arista uses MLAG / CloudVision campus fabric')};

export const SITE_HARDWARE_SPECS:Record<string,DeviceSpec>={
 // ── Ciena optical & Ciena XGS-PON ──
 'ciena-8112':{vendor:'Ciena',model:'8112 Coherent Aggregation Router (XGS-PON OLT)',keys:['ciena-8112','8112'],family:'8100 Series',osFamily:'SAOS',rackUnits:1,
  psu:{slots:2,options:[{watts:650,type:'AC'},{watts:650,type:'DC'}],redundancy:'1+1'},fans:{trays:4,hotSwap:true},
  ports:[g(36,'SFP28',[1,10,25],{role:'1/10/25GbE SFP28 (XGS-PON Micro-OLT SFP+ cages in the lab)'}),g(4,'QSFP-DD',[100,200,400],{role:'100/200/400G QSFP-DD (2 grey + 2 grey/coherent)'})],
  switchingCapacityGbps:2400,powerW:{typical:210,max:400},features:SAOS_FEAT,
  notes:['1RU SAOS 10 coherent aggregation router (2.4 Tb/s fabric): 36 × 1/10/25G SFP28 + 4 × 100/200/400G QSFP-DD. In this lab the SFP28 cages take 10G XGS-PON Micro-OLT SFP+ pluggables (ITU-T G.9807.1) for rack-scale management PON (OLTA).','Temperature-hardened (-40 to +65 °C) with integrated GNSS receiver, SyncE/IEEE 1588v2, SZTP and NETCONF/YANG + gRPC streaming telemetry. Supports Type-B PON protection (active/standby OLT failover) and diverse dual-PON HA pairs.'],
  source:{title:'Ciena 8112 Coherent Aggregation Router Data Sheet',url:'https://www.ciena.com/products/8112'},confidence:'approx'},

 'ciena-3803-mtl':{vendor:'Ciena',model:'3803-MTL DCOM 4-Port XGS-PON ONU',keys:['ciena-3803','3803-mtl','ciena-3803-mtl'],family:'3800 Series ONU',osFamily:'none',rackUnits:0,
  psu:{slots:1,options:[{watts:12,type:'DC'}],fixed:true},fans:{trays:0,hotSwap:false},
  ports:[g(1,'SC/APC',[10],{role:'XGS-PON uplink (ITU-T G.9807.1, 10G sym, Rx 1577 nm / Tx 1270 nm)',faceplateAs:'PON'}),g(4,'RJ45',[0.01,0.1,1],{role:'10/100/1000BASE-T management / OOB client ports (bridge mode)'}),g(1,'USB',[],{role:'USB-C 2.0 host: data + power to the 0473 console server',passive:true})],
  powerW:{typical:7,max:8.5},features:{lldp:Y(),static:N('OMCI-managed by upstream OLT — no local management IP or persistent config')},
  notes:['Fanless chassis-based DCOM ONU module (632 g, 48 VDC): 1 × SC/APC XGS-PON uplink, 4 × 10/100/1000BASE-T RJ-45, 1 × USB-C 2.0 host. Slides into the Ciena 0480 canopy chassis (10 ONU slots + fiber-splitter slot, zero RU above an ORv3 rack).','Pairs over USB-C with the Ciena 0473 console server (4 × RJ-45 RS-232 @ 115.2 Kb/s, USB-powered < 2 W) for serial OOB; up to 128 ONUs aggregate over 5 km of shared PON. Firmware, VLAN/QoS profiles and software push via OMCI from the parent Ciena 8112 OLT.'],
  source:{title:'Ciena 3803-MTL DCOM ONU Data Sheet',url:'https://www.ciena.com/__data/assets/pdf_file/0033/176388/DCOM_3803-MTL_DS.pdf'},confidence:'approx'},

 'pon-splitter-1x32':{vendor:'Generic (Ciena-compatible)',model:'1×32 Passive PON Optical Splitter (SC/APC)',keys:['pon-splitter','ciena-0480','pon-splitter-1x32'],family:'Passive Optical Splitter',osFamily:'none',rackUnits:1,
  psu:{slots:0,options:[]},fans:{trays:0,hotSwap:false},
  ports:[g(1,'SC/APC',[2.488,10],{role:'Trunk input from OLT (SC/APC, OS2)',faceplateAs:'PON'}),g(32,'SC/APC',[2.488,10],{role:'32 passive branch drops to ONUs (≈17 dB insertion loss)',faceplateAs:'PON'})],
  powerW:{typical:0,max:0},features:{},
  notes:['Unpowered 1×32 PLC optical splitter (SC/APC, OS2 single-mode). Typical 1×32 split loss is ≈16.5–17.5 dB — budget against the 29 dB XGS-PON Class N1 optical link budget.','Connect Fo1 (Trunk) to an OLT port with an XGSPON-OLT or GPON-OLT optic; Fo2–Fo33 feed ONUs/ONTs.'],
  source:{title:'ITU-T G.9807.1 XGS-PON & Passive Optical Splitter Reference',url:'https://www.itu.int/rec/T-REC-G.9807.1'},confidence:'approx'},

 'ciena-rls':{vendor:'Ciena',model:'6500 RLS (Reconfigurable Line System · R4 8-slot)',keys:['ciena-rls','rls','ciena-6500-rls'],family:'6500 RLS',osFamily:'RLS',rackUnits:4,
  psu:{slots:2,options:[{watts:1200,type:'DC'},{watts:1200,type:'AC'}],redundancy:'1+1'},fans:{trays:3,hotSwap:true},
  ports:[g(16,'SFP28',[10,25],{role:'DWDM C/L-band optical add/drop & tunable ports'}),g(4,'QSFP28',[40,100],{role:'Optical mux/demux express trunks'})],
  powerW:{typical:450,max:900},features:OPT_FEAT,
  notes:['4RU R4 8-slot modular DWDM optical line system (ROADM, ILA, edge DWDM) with C+L-band amplification (60+ Tb/s per fiber pair), colorless/directionless/contentionless (CDC) add/drop, Raman support and integrated bi-directional OTDR.','Slot cards include RLA/DLA/DLE line amplifiers, SRA Raman, TPS protection switching and CCMD 8×24 mux/demux; ZTP commissioning, photonic connection validation and open APIs (NETCONF/YANG, gRPC telemetry). Managed via NETCONF / YANG, SSH and serial console on the CTM controller card.'],
  source:{title:'Ciena 6500 Reconfigurable Line System (RLS) Data Sheet',url:'https://www.ciena.com/products/6500-rls'},confidence:'approx'},

 'ciena-waveserver-5':{vendor:'Ciena',model:'Waveserver 5 (Compact DCI Transponder)',keys:['ciena-waveserver-5','waveserver-5','ws5'],family:'Waveserver',osFamily:'SAOS',rackUnits:2,
  psu:{slots:2,options:[{watts:2000,type:'AC'},{watts:3000,type:'AC'},{watts:2300,type:'DC'}],redundancy:'1+1'},fans:{trays:4,hotSwap:true},
  ports:[g(16,'QSFP-DD',[100,200,400],{role:'Client ports (4 × sleds × 4 × 400G QSFP-DD)'}),g(8,'QSFP-DD',[100,400],{role:'WaveLogic coherent 400G-ZR+ DWDM line ports'})],
  switchingCapacityGbps:12800,powerW:{typical:750,max:2000},features:OPT_FEAT,
  notes:['2RU compact interconnect platform (up to 12.8 Tb/s): 8 module slots take single-width or up to 4 double-width traffic modules (double-width: 16 × QSFP28 + 4 × QSFP-DD client and 2 × coherent line for 1.6 Tb/s; DCO option: 12 × QSFP28 + 3 × QSFP-DD client and 3 × coherent line). This lab draws the 4-sled QSFP-DD complement (16 client + 8 line); the 64 × QSFP28 client side is not drawn.','Tunable 200–800 Gb/s per wavelength (WaveLogic 5 Extreme, 50G steps), 38.4 Tb/s C-band fiber capacity, ZTP turn-up, redundant field-replaceable PSUs and fan unit, front-to-rear airflow.'],
  source:{title:'Ciena Waveserver 5 Data Sheet',url:'https://www.ciena.com/products/waveserver-5'},confidence:'approx'},

 // ── OCP / Data Center Fabric platforms ──
 'wedge400c':{vendor:'Celestica (OCP)',model:'Wedge 400C',keys:['wedge400c','wedge-400c'],family:'Wedge',osFamily:'SONiC',licenceTiers:OCP_LIC,rackUnits:2,
  psu:{slots:2,options:[{watts:1500,type:'AC'}],redundancy:'1+1'},fans:{trays:4,hotSwap:true},
  ports:[g(32,'QSFP56',[50,100,200],{role:'downlink (server-facing)'}),g(16,'QSFP-DD',[100,200,400],{role:'uplink (fabric-facing)'})],
  switchingCapacityGbps:25600,powerW:{typical:420,max:850},features:FS_SONIC,
  notes:['Cisco Silicon One G100 ASIC (12.8 Tb/s, 25.6 Tb/s full duplex) in the OCP Wedge 400 2RU form factor; runs SONiC (`cisco-8000` SAI) as a top-of-rack switch.'],
  source:{title:'Wedge 400C OCP Specification',url:'https://www.opencompute.org/documents/wedge400c-ocp-specification-2-pdf'},confidence:'approx'},

 'arista-7060dx4-32':{vendor:'Arista',model:'7060DX4-32',keys:['arista-7060dx4-32','7060dx4-32','dcs-7060dx4-32'],sku:['DCS-7060DX4-32'],family:'7060X4',osFamily:'EOS',licenceTiers:EOS_LIC,rackUnits:1,
  psu:{slots:2,options:[{watts:1100,type:'AC'}],redundancy:'1+1'},fans:{trays:4,hotSwap:true},
  ports:[g(32,'QSFP-DD',[100,200,400],{role:'400G ToR / leaf ports'}),g(2,'SFP+',[1,10],{role:'management / auxiliary'})],
  switchingCapacityGbps:25600,powerW:{typical:380,max:760},features:FS_EOS,
  notes:['1RU 32 × 400G QSFP-DD Broadcom Tomahawk 3 (12.8 Tb/s) ToR/leaf switch running Arista EOS.'],
  source:{title:'Arista 7060X4 Series Data Sheet',url:'https://www.arista.com/assets/data/pdf/Datasheets/7060X4-Datasheet.pdf'},confidence:'approx'},

 'minipack3':{vendor:'Celestica (OCP)',model:'Minipack3 (64×800G · 51.2T)',keys:['minipack3','montblanc','minipack-3'],family:'Minipack',osFamily:'SONiC',licenceTiers:OCP_LIC,rackUnits:4,
  psu:{slots:4,options:[{watts:3000,type:'AC'}],redundancy:'N+N'},fans:{trays:4,hotSwap:true},
  ports:[g(64,'OSFP',[400,800],{role:'64 × 800G OSFP (fixed chassis, 51.2 Tb/s)'})],
  switchingCapacityGbps:102400,powerW:{typical:1500,max:2800},features:FS_SONIC,
  notes:['4RU fixed-configuration Broadcom Tomahawk 5 (51.2 Tb/s) OCP switch running SONiC (64 × 800G OSFP); serves leaf, spine and 800G AI cluster roles.'],
  source:{title:'Open Compute Project Minipack3 Specification',url:'https://www.opencompute.org/wiki/Networking'},confidence:'approx'},

 'arista-7388x5':{vendor:'Arista',model:'7388X5 Modular Chassis',keys:['elbert','arista-7388x5','7388x5','dcs-7388x5'],sku:['DCS-7388X5'],family:'7388X5',osFamily:'EOS',licenceTiers:EOS_LIC,rackUnits:4,
  psu:{slots:4,options:[{watts:3000,type:'AC'}],redundancy:'N+N'},fans:{trays:5,hotSwap:true},
  ports:[g(64,'QSFP-DD',[100,200,400],{role:'8 interface modules × 8 × 400G QSFP-DD (25.6 Tb/s)'})],
  switchingCapacityGbps:25600,powerW:{typical:1800,max:3458},features:FS_EOS,
  notes:['4RU modular chassis, 8 interface-module slots (up to 64 × 400G QSFP-DD); supervisor DCS-7388-SUP; 4 × PSU (N+N), 5 fans (N+1).','Interface modules: 16 × 100G/200G QSFP56 (16CD2), 8 × 400G QSFP-DD (8DR), 8 × 400G MACsec QSFP-DD (8D).'],
  source:{title:'Arista 7388X5 Series Data Sheet',url:'https://www.arista.com/assets/data/pdf/Datasheets/7388X5-Datasheet.pdf'},confidence:'approx'},

 'arista-7808r3':{vendor:'Arista',model:'7808R3 Modular Chassis',keys:['arista-7808r3','7808r3','7808'],sku:['DCS-7808R3'],family:'7800R3',osFamily:'EOS',licenceTiers:EOS_LIC,rackUnits:16,modulesCounted:true,
  psu:{slots:12,options:[{watts:3000,type:'AC'}],redundancy:'N+N'},fans:{trays:6,hotSwap:true},
  ports:[g(72,'QSFP-DD',[100,200,400],{role:'2 × 36×400G QSFP-DD line cards (drawn population of 8-slot chassis)'})],
  switchingCapacityGbps:230400,powerW:{typical:4800,max:19698},features:{...FS_EOS,roce:Y('RoCEv2 with PFC / ECN'),pfc:Y(),ecn:Y(),mpls:L('EOS FLX'),mlag:Y()},
  notes:['16RU 8-slot Jericho2C+ deep-buffer modular chassis (up to 288 × 400G QSFP-DD); 2 supervisors, 6 fabric modules, 12 × 3 kW PSUs (36 kW).'],
  source:{title:'Arista 7800R3 Series Data Sheet',url:'https://www.arista.com/assets/data/pdf/Datasheets/7800R3-Datasheet.pdf'},confidence:'approx'},

 // ── Commercial OOB / Office / WAN / Core platforms ──
 'zpe-nodegrid-t48r':{vendor:'ZPE Systems',model:'Nodegrid Serial Console T48R (48-port OOB)',keys:['zpe-nodegrid-t48r','nodegrid-t48r','nodegrid-nsc-t48r-stnd-dac-sfp'],sku:['NSC-T48R-STND-DAC-SFP'],family:'Nodegrid Serial Console',osFamily:'Nodegrid OS',rackUnits:1,
  psu:{slots:2,options:[{watts:100,type:'AC'}],redundancy:'1+1',fixed:true},fans:{trays:2,hotSwap:false},
  ports:[g(2,'RJ45',[0.01,0.1,1],{role:'NET1–NET2 GbE management'}),g(2,'SFP+',[1,10],{role:'SFP+ uplinks (1/2.5/10G, SFP variant SKU)'}),g(48,'RJ45-console',[],{role:'RS-232 serial console ports (Cisco pinout)',passive:true})],
  powerW:{typical:45,max:55},features:{ssh:{s:'yes',note:'SSH / web access to all 48 serial ports'},ipsec:Y(),static:Y(),ipv6:Y(),lldp:Y()},
  notes:['1RU 48-port out-of-band serial console server (dual AC PSU, 2 × GbE + 2 × SFP uplinks); reaches switch, router and optical consoles when in-band management is down.','R-series gated facts: 48 × RS-232 RJ45 @ 230.4 Kb/s max, 1 × RJ45 console, 1 × USB 3.0 + 2 × USB 2.0 Type-A, HDMI output; Intel x86-64 multi-core, 4 GB DDR3, 32 GB mSATA; single/dual AC (100–240 V) or dual DC (40–63 V); 443 × 312 × 43 mm, 4.9 kg.'],
  source:{title:'ZPE Systems Nodegrid Serial Console Plus / T48R Data Sheet',url:'https://www.zpesystems.com/products/nodegrid-serial-console-plus/'},confidence:'approx'},

 'qfx10002-72q':{vendor:'Juniper',model:'QFX10002-72Q',keys:['qfx10002-72q','juniper-qfx10002-72q'],sku:['QFX10002-72Q'],family:'QFX10000',osFamily:'Junos',licenceTiers:JUNOS_LIC,rackUnits:2,
  psu:{slots:2,options:[{watts:1600,type:'AC'}],redundancy:'1+1'},fans:{trays:3,hotSwap:true},
  ports:[g(72,'QSFP+',[40,100],{role:'72 × 40G QSFP+ (24 ports support 100G QSFP28)'})],
  switchingCapacityGbps:5760,powerW:{typical:650,max:1100},features:FS_JUNOS_EX,
  notes:['2RU deep-buffer Q5-ASIC spine/core switch (2.88 Tb/s full duplex); used for campus/office core and distribution gateways.'],
  source:{title:'Juniper QFX10002 Fixed-Configuration Switches Data Sheet',url:'https://www.juniper.net/us/en/products/switches/qfx-series/qfx10002-switches-datasheet.html'},confidence:'datasheet',approx:['powerW']},

 'mx304':{vendor:'Juniper',model:'MX304 Universal Routing Platform',keys:['mx304','juniper-mx-304','juniper-mx304'],sku:['MX304-BASE'],family:'MX',osFamily:'Junos',licenceTiers:JUNOS_LIC,rackUnits:2,
  psu:{slots:2,options:[{watts:1600,type:'AC'},{watts:1600,type:'DC'}],redundancy:'1+1'},fans:{trays:4,hotSwap:true},
  ports:[g(16,'QSFP28',[40,100],{role:'LMIC 100G ports'}),g(4,'QSFP-DD',[100,400],{role:'LMIC 400G uplinks'})],
  switchingCapacityGbps:9600,powerW:{typical:600,max:1200},features:{...FS_JUNOS_MX,mpls:Y('MPLS / SR / L3VPN'),isis:Y()},
  notes:['2RU Trio 6 modular universal router (3 LMIC slots, up to 4.8 Tb/s throughput); used for border leaf, peering and regional WAN routing.'],
  source:{title:'Juniper MX304 Universal Routing Platform Data Sheet',url:'https://www.juniper.net/us/en/products/routers/mx-series/mx304-universal-routing-platform-datasheet.html'},confidence:'approx'},

 'srx1500':{vendor:'Juniper',model:'SRX1500 Services Gateway',keys:['srx1500','juniper-srx-1500','juniper-srx1500'],sku:['SRX1500-SYS-JB-AC'],family:'SRX1500',osFamily:'Junos',licenceTiers:JUNOS_LIC,rackUnits:1,
  psu:{slots:2,options:[{watts:400,type:'AC'}],redundancy:'1+1'},fans:{trays:4,hotSwap:true},
  ports:[g(12,'RJ45',[0.01,0.1,1],{role:'1GbE RJ-45 security zones (ge-0/0/0–11)'}),g(4,'SFP',[0.1,1],{role:'100M/1G SFP (ge-0/0/12–15)'}),g(4,'SFP+',[1,10],{role:'10G SFP+ WAN / uplink (xe-0/0/16–19)'})],
  firewall:{ipsGbps:9,interfaces:'12 × 1GbE RJ-45 + 4 × 1G SFP + 4 × 10G SFP+'},powerW:{typical:110,max:220},features:SRX_FEAT,
  notes:['1RU services gateway (12 × 1GbE RJ-45 + 4 × 1G SFP + 4 × 10G SFP+, dual PSU, Junos security zones & IPsec).','2 Mini-PIM slots (WAN modules), 1 SSD slot and 2 PSU slots; PIM/SSD modules are noted, not separately cableable.'],
  source:{title:'Juniper SRX1500 Services Gateway Data Sheet',url:'https://www.juniper.net/us/en/products/security/srx-series/srx1500-firewall-datasheet.html'},confidence:'datasheet',approx:['powerW']},

 'asr9902':{vendor:'Cisco',model:'ASR 9902 Compact High-Performance Router',keys:['asr9902','cisco-asr9k-9902','cisco-asr9902'],sku:['ASR-9902'],family:'ASR 9000',osFamily:'IOS-XR',rackUnits:2,
  psu:{slots:2,options:[{watts:1600,type:'AC'},{watts:1600,type:'DC'}],redundancy:'1+1'},fans:{trays:3,hotSwap:true},
  ports:[g(24,'SFP+',[10],{role:'10G SFP+ (LAN / OTN WAN)'}),g(16,'SFP28',[10,25],{role:'10/25G dual-rate SFP28'}),g(6,'QSFP28',[10,40,100],{role:'100G QSFP28'}),g(2,'QSFP28',[10,40,100],{role:'QSFP-DD cages, up to 100G each'})],
  switchingCapacityGbps:1600,powerW:{typical:450,max:850},features:XR_FEAT,
  notes:['2RU compact 800 Gb/s IOS-XR edge/WAN router (dual RPS/PSUs, Lightspeed-Plus ASIC); supports full BGP, MPLS/SR and L3VPN.'],
  source:{title:'Cisco ASR 9902 Compact High-Performance Router Data Sheet',url:'https://www.cisco.com/c/en/us/products/collateral/routers/asr-9000-series-aggregation-services-routers/datasheet-c78-744663.html'},confidence:'datasheet',approx:['powerW']},

 'asr9001':{vendor:'Cisco',model:'ASR 9001 Edge Router',keys:['asr9001','cisco-asr9k-9001','cisco-asr9001'],sku:['ASR-9001'],family:'ASR 9000',osFamily:'IOS-XR',rackUnits:2,
  psu:{slots:2,options:[{watts:750,type:'AC'},{watts:750,type:'DC'}],redundancy:'1+1'},fans:{trays:1,hotSwap:true},
  ports:[g(4,'SFP+',[1,10],{role:'4 × 10G SFP+ fixed ports'}),g(2,'QSFP+',[40],{role:'MPA modular bay uplinks (drawn as 2 × 40G QSFP+)'})],
  switchingCapacityGbps:240,powerW:{typical:320,max:550},features:XR_FEAT,
  notes:['2RU 120 Gb/s IOS-XR WAN gateway router with 4 built-in 10G SFP+ ports plus 2 modular port adapter (MPA) bays.'],
  source:{title:'Cisco ASR 9001 Router Data Sheet',url:'https://www.cisco.com/c/en/us/products/collateral/routers/asr-9000-series-aggregation-services-routers/data_sheet_c78-704922.html'},confidence:'approx'},

 'c9800-40':{vendor:'Cisco',model:'Catalyst 9800-40 Wireless Controller',keys:['c9800-40','cisco-cat-9800-40','cisco-c9800-40'],sku:['C9800-40-K9'],family:'Catalyst 9800',osFamily:'IOS-XE',rackUnits:1,
  psu:{slots:2,options:[{watts:750,type:'AC'}],redundancy:'1+1'},fans:{trays:6,hotSwap:false},
  ports:[g(4,'SFP+',[1,10],{role:'10G SFP+ CAPWAP / data uplinks'})],
  switchingCapacityGbps:80,powerW:{typical:150,max:350},features:{...FS_C9500,stp:N('Wireless controller — uplinks via LACP/etherchannel')},
  notes:['1RU IOS-XE wireless LAN controller supporting up to 2,000 APs, 32,000 clients and 40 Gbps throughput (4 × 10G SFP+ + SP management and RP redundancy ports).'],
  source:{title:'Cisco Catalyst 9800-40 Wireless Controller Data Sheet',url:'https://www.cisco.com/c/en/us/products/collateral/wireless/catalyst-9800-series-wireless-controllers/nb-06-cat9800-40-wirel-contr-data-sheet-cte-en.html'},confidence:'datasheet',approx:['powerW']},

 'c9500-32c':{vendor:'Cisco',model:'Catalyst C9500-32C',keys:['c9500-32c','cisco-cat-9500-32c','cisco-c9500-32c'],sku:['C9500-32C-A','C9500-32C-E'],family:'Catalyst 9500 high performance',osFamily:'IOS-XE',rackUnits:1,
  psu:{slots:2,options:[{watts:1600,type:'AC'}],redundancy:'1+1'},fans:{trays:5,hotSwap:true},
  ports:[g(32,'QSFP28',[40,100],{role:'32 × 40/100G QSFP28 core/WAN ports'})],
  switchingCapacityGbps:6400,forwardingMpps:2000,powerW:{typical:350,max:750},features:FS_C9500,
  notes:['1RU high-density 32 × 100G QSFP28 Catalyst 9500 core/WAN switch (6.4 Tb/s switching capacity, StackWise Virtual).'],
  source:{title:'Cisco Catalyst 9500 Series Switches Data Sheet',url:'https://www.cisco.com/c/en/us/products/collateral/switches/catalyst-9500-series-switches/nb-06-cat9500-ser-data-sheet-cte-en.html'},confidence:'datasheet',approx:['powerW']},

 'arista-720xp-48txh':{vendor:'Arista',model:'CCS-720XP-48TXH-2C-S',keys:['arista-720xp-48txh','ccs-720xp-48txh-2c-s','arista_ccs_720xp_48txh_2c_s'],sku:['CCS-720XP-48TXH-2C-S'],family:'720XP',osFamily:'EOS',licenceTiers:EOS_LIC,rackUnits:1,
  psu:{slots:2,options:[{watts:650,type:'AC'},{watts:1050,type:'AC'},{watts:2000,type:'AC'},{watts:500,type:'DC'}],redundancy:'1+1'},fans:{trays:3,hotSwap:true},
  ports:[g(48,'RJ45',[0.1,1,2.5,5,10],{poe:'802.3bt-t4',mgig:true,role:'48 × mGig PoE access (up to 90 W)'}),g(4,'SFP28',[1,10,25],{role:'4 × 25G SFP28 uplinks'}),g(2,'QSFP28',[40,100],{role:'2 × 100G QSFP28 uplinks'})],
  switchingCapacityGbps:1360,powerW:{typical:168,max:199,excludesPoe:true},poeBudgetW:{2:1775},poeNote:'Up to 90 W per port (802.3bt); ≈1,775 W available with dual 1050 W PSUs under typical load (CCS-720XP datasheet)',features:ARISTA_CAMPUS,
  notes:['1RU campus/lab access switch: 48 × mGig (100M–10G) RJ-45 @ 90W PoE + 4 × 25G SFP28 + 2 × 100G QSFP28 uplinks; three hot-swap fans; default 2 × 1050W PSUs.'],
  source:{title:'Arista CCS-720XP Series Data Sheet',url:'https://www.arista.com/assets/data/pdf/Datasheets/CCS-720XP-Datasheet.pdf'},confidence:'datasheet',approx:['switchingCapacityGbps']},

 // ── MPOE / BDF / MDF / IDF facility & core platforms ──
 'arista-7010tx-48':{vendor:'Arista',model:'7010TX-48 (IDF / OOB Management)',keys:['arista-7010tx-48','7010tx','dcs-7010tx-48'],sku:['DCS-7010TX-48'],family:'7010TX',osFamily:'EOS',licenceTiers:EOS_LIC,rackUnits:1,
  psu:{slots:2,options:[{watts:150,type:'AC'}],redundancy:'1+1'},fans:{trays:2,hotSwap:true},
  ports:[g(48,'RJ45',[0.01,0.1,1],{role:'48 × 1GbE IDF / OOB / BMC access'}),g(4,'SFP+',[1,10],{role:'4 × 10G SFP+ uplinks'})],
  switchingCapacityGbps:176,powerW:{typical:48,max:85},features:FS_EOS,
  notes:['1RU low-power 1GbE management / IDF / OOB switch (48 × 1GbE RJ-45 + 4 × 10G SFP+, dual hot-swap PSUs).'],
  source:{title:'Arista 7010TX Series Data Sheet',url:'https://www.arista.com/assets/data/pdf/Datasheets/7010TX-Datasheet.pdf'},confidence:'approx'},

 'arista-7050sx3-48yc8':{vendor:'Arista',model:'7050SX3-48YC8 (25G / 100G DC Leaf)',keys:['arista-7050sx3-48yc8','7050sx3','dcs-7050sx3-48yc8'],sku:['DCS-7050SX3-48YC8'],family:'7050X3',osFamily:'EOS',licenceTiers:EOS_LIC,rackUnits:1,
  psu:{slots:2,options:[{watts:500,type:'AC'}],redundancy:'1+1'},fans:{trays:4,hotSwap:true},
  ports:[g(48,'SFP28',[1,10,25],{role:'48 × 25G SFP28 server downlinks'}),g(8,'QSFP28',[40,100],{role:'8 × 100G QSFP28 spine uplinks'})],
  switchingCapacityGbps:4000,powerW:{typical:195,max:390},features:FS_EOS,
  notes:['1RU 48 × 25G SFP28 + 8 × 100G QSFP28 leaf switch (2.0 Tb/s full duplex) for general compute racks and DC leaf tiers.'],
  source:{title:'Arista 7050X3 Series Data Sheet',url:'https://www.arista.com/assets/data/pdf/Datasheets/7050X3-Datasheet.pdf'},confidence:'approx'},

 'arista-7304x3':{vendor:'Arista',model:'7304X3 Modular Chassis (BDF / MDF Aggregation)',keys:['arista-7304x3','7304x3','dcs-7304x3'],sku:['DCS-7304X3'],family:'7300X3',osFamily:'EOS',licenceTiers:EOS_LIC,rackUnits:8,modulesCounted:true,
  psu:{slots:4,options:[{watts:3000,type:'AC'}],redundancy:'N+N'},fans:{trays:4,hotSwap:true},
  ports:[g(64,'QSFP28',[40,100],{role:'2 × 32×100G QSFP28 line cards (drawn population of 4-slot chassis)'})],
  switchingCapacityGbps:25600,powerW:{typical:1600,max:3200},features:FS_EOS,
  notes:['8RU 4-slot modular spline/aggregation chassis (dual supervisors, 4 line-card slots, N+N PSUs) for BDF / MDF building aggregation.'],
  source:{title:'Arista 7300X3 Series Data Sheet',url:'https://www.arista.com/assets/data/pdf/Datasheets/7300X3-Datasheet.pdf'},confidence:'approx'},

 'ptx10008':{vendor:'Juniper',model:'PTX10008 Modular Core Router',keys:['ptx10008','juniper-ptx10008'],sku:['PTX10008-PREM3'],family:'PTX10000',osFamily:'Junos',licenceTiers:JUNOS_LIC,rackUnits:13,modulesCounted:true,
  psu:{slots:6,options:[{watts:5500,type:'AC'},{watts:5500,type:'DC'}],redundancy:'N+N'},fans:{trays:2,hotSwap:true},
  ports:[g(72,'QSFP-DD',[100,400],{role:'2 × 36×400G QSFP-DD line cards (drawn population of 8-slot chassis)'})],
  switchingCapacityGbps:230400,powerW:{typical:4200,max:8800},features:{...FS_JUNOS_MX,mpls:Y('MPLS / SR-MPLS / SRv6'),isis:Y(),nat:N('Core / backbone router: translate at the edge'),ipsec:N('Core / backbone router: terminate IPsec at the edge')} /* not the MX services NAT note (B5 checker round 1) */,
  notes:['13RU 8-slot Express-silicon core/backbone router (MPOE / WAN backbone class); dual routing engines, hot-swap SIBs and 400G/800G line cards.'],
  source:{title:'Juniper PTX10004 / PTX10008 / PTX10016 Modular Routers Data Sheet',url:'https://www.juniper.net/us/en/products/routers/ptx-series/ptx10004-ptx10008-ptx10016-routers-datasheet.html'},confidence:'approx'},

 'cisco-8808':{vendor:'Cisco',model:'8808 Modular Core Router',keys:['cisco-8808','8808'],sku:['8808-SYS'],family:'Cisco 8000',osFamily:'IOS-XR',rackUnits:16,modulesCounted:true,
  psu:{slots:8,options:[{watts:4800,type:'AC'},{watts:4800,type:'DC'}],redundancy:'N+N'},fans:{trays:4,hotSwap:true},
  ports:[g(72,'QSFP-DD',[100,400],{role:'2 × 36×400G QSFP-DD line cards (drawn population of 8-slot chassis)'})],
  switchingCapacityGbps:230400,powerW:{typical:4800,max:9600},features:XR_FEAT,
  notes:['16RU 8-slot Silicon One IOS-XR backbone/core router (MPOE / WAN backbone class); dual route processors, rear fabric cards and 400G/800G line cards.'],
  source:{title:'Cisco 8800 Series Modular Routers Data Sheet',url:'https://www.cisco.com/c/en/us/products/collateral/routers/8000-series-routers/datasheet-c78-742571.html'},confidence:'approx'},

 'polatis-7000n':{vendor:'HUBER+SUHNER Polatis',model:'Series 7000n Optical Circuit Switch (OCS)',keys:['polatis-7000n','polatis','polatis-ocs'],sku:['N-7000-384x384'],family:'Series 7000n OCS',osFamily:'Polatis OCS',rackUnits:4,
  psu:{slots:2,options:[{watts:200,type:'AC'},{watts:200,type:'DC'}],redundancy:'1+1'},fans:{trays:2,hotSwap:true},
  ports:[g(32,'SFP28',[10,25],{role:'All-optical dark-fiber switch ports (beam-steering matrix)'}),g(4,'QSFP28',[40,100],{role:'High-density optical trunk ports'})],
  powerW:{typical:100,max:140},features:OPT_FEAT,
  notes:['4RU all-optical DirectLight piezoelectric beam-steering Optical Circuit Switch (up to 384×384 dark-fiber cross-connects in symmetric NxN or asymmetric MxN, protocol/rate agnostic to 400G+). Typical insertion loss 1.5 dB (2.7 dB max), 50 ms switching, 25 ns latency, 1260–1675 nm, bidirectional dark-fiber capable.','Front bulkheads are LC/LC-HD or MTP-8/12 array connectors (APC/UPC); this lab draws the modeled 36-fiber complement as cages so links can land. Control via NETCONF/RESTCONF/SNMP/TL1/SCPI + Web GUI, RADIUS login, optional per-connection power monitors/taps; dual redundant hot-swap RJ45 GbE + RS-232 craft + USB; dual hot-swap AC or -48 VDC feeds.','Used in MPOE / optical rooms for software-controlled fiber patching and automated optical rerouting without O-E-O conversion.'],
  source:{title:'HUBER+SUHNER Polatis Series 7000n Optical Circuit Switch Data Sheet',url:'https://www.hubersuhner.com/en/products/fiber-optics/optical-switches/series-7000n'},confidence:'approx'},

 'fap-ose-4u':{vendor:'Corning / Generic',model:'4U MPOE Fiber Entrance Panel / Optical Splice Enclosure (OSE)',keys:['fap-ose-4u','ose','fap-4u'],family:'MPOE Fiber Entrance Panel',osFamily:'none',rackUnits:4,
  psu:{slots:0,options:[]},fans:{trays:0,hotSwap:false},
  ports:[g(48,'LC',[10,100,400],{role:'48 × LC duplex OS2 single-mode entrance/trunk terminations (Fo1↔Fo2 …)'})],
  powerW:{typical:0,max:0},features:{},
  notes:['Unpowered 4RU MPOE fiber entrance / optical splice enclosure (OSE / FAP): terminates outside-plant ribbon fiber (e.g., 3456-SMFO) and patches OS2 trunks to BDF/MDF panels (paired Fo1↔Fo2 … Fo47↔Fo48).'],
  source:{title:'Corning Optical Splice Enclosure (OSE) & Fiber Entrance Housing Reference',url:'https://www.corning.com/optical-communications/worldwide/en/home/products/fiber-optic-hardware.html'},confidence:'approx'},
};
