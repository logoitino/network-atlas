/* v28 catalog additions: Arista campus/DC/AI, UniFi gateways/switches/Wi-Fi 7/Protect, Nexus 9508 + modules, Catalyst
   network modules and C9400 supervisor/line cards. Ubiquiti numbers are from techspecs.ui.com; Arista from the series
   datasheets (7060X6, 7050X4, 7280R3A, 720XP, 710P); entries we could not open are marked approx. `keys` lists the
   naming variants the hardware agent may use. */
import type {DeviceSpec,PortGroup,FeatureEntry} from './types.ts';
import {Y,N,L,FS_EOS,FS_NXOS,FS_C9300,FS_AP} from './features.ts';
const g=(count:number,connector:PortGroup['connector'],speedsG:number[],o:Partial<PortGroup>={}):PortGroup=>({count,connector,speedsG,...o});
const UI='https://techspecs.ui.com/unifi';
const EOS_LIC=[{name:'EOS base',unlocks:'L2, static, MLAG, VXLAN (static), ACLs'},{name:'EOS Enhanced (E)',unlocks:'OSPF, BGP, IS-IS, PIM, EVPN'}];
const ARISTA_CAMPUS:Record<string,FeatureEntry>={...FS_EOS,poe:Y(),'perpetual-poe':Y(undefined,true),'fast-poe':Y(undefined,true),dot1x:Y('802.1X / MAB, dynamic VLAN'),macsec:N(),cdp:N('LLDP only'),stacking:N('No stacking; Arista uses MLAG / CloudVision campus fabric')};
const ARISTA_AI:Record<string,FeatureEntry>={...FS_EOS,roce:Y('RoCEv2 with PFC / ECN'),pfc:Y(),ecn:Y('Latency-, throughput- and dynamic ECN marking'),'adaptive-routing':Y('Dynamic Load Balancing (DLB) + Cluster Load Balancing (CLB)'),sharp:N('InfiniBand-only feature')};
const UNIFI_GW:Record<string,FeatureEntry>={static:Y(),ospf:Y(),bgp:Y(),nat:Y('SNAT / DNAT / masquerade / NAT pooling / 1:1'),'zone-firewall':Y('Zone-based firewall'),ipsec:Y('Site-to-site IPsec + Site Magic SD-WAN'),wireguard:Y('WireGuard server and client'),'ssl-vpn':Y('OpenVPN / L2TP / Teleport / Identity One-Click'),
 ips:Y('IDS/IPS (55,000+ signatures with CyberSecure)'),url:Y('Content filtering'),appid:Y('L7 application-aware firewall + DPI'),lacp:Y(),svi:Y('VLAN/subnet segmentation'),dhcp:Y(),qos:Y('Advanced QoS'),vrrp:Y('Shadow Mode (VRRP) gateway failover'),
 dot1x:Y('Integrated RADIUS (RadSec)'),ipv6:Y(),eigrp:N(),isis:N(),rip:N(),vrf:N(),hsrp:N(),stacking:N(),mlag:N(),mpls:N(),vxlan:N()};
const UNIFI_SW:Record<string,FeatureEntry>={lldp:Y('LLDP-MED'),lacp:Y(),stp:Y('STP & RSTP'),qos:Y('DSCP'),'port-security':Y('MAC-based port restriction'),dot1x:Y(undefined,true),'dhcp-snooping':Y(undefined,true),svi:Y('Inter-VLAN routing (local networks)'),static:Y('256 IPv4 static routes'),dhcp:Y('DHCP server / relay'),
 ospf:N(),bgp:N(),eigrp:N(),rip:N(),isis:N(),vrf:N(),vxlan:N(),mpls:N(),hsrp:N(),vrrp:N(),stacking:N(),mlag:N(),macsec:N(),nat:N(),ipsec:N(),'ssl-vpn':N(),ips:N(),appid:N(),url:N()};
const UNIFI_L2:Record<string,FeatureEntry>={...UNIFI_SW,svi:N('Layer 2 switch'),static:N(),dhcp:N()};
const ap7=(model:string,radios:{band:string;streams:number;maxPhyMbps:number}[],maxClients:number,watts:number,extra:Partial<DeviceSpec>={}):DeviceSpec=>({vendor:'Ubiquiti',model,family:'UniFi U7',osFamily:'AP firmware',rackUnits:0,
 ports:[g(1,'RJ45',[0.1,1,2.5],{role:'uplink (PoE+ in)'})],wireless:{standard:'Wi-Fi 7',radios,uplink:{speedG:2.5,poe:'802.3at',ports:1},maxClients},pd:{class:4,watts,fullFunction:'802.3at',minimum:'802.3at',note:`Max ${watts} W (PoE+)`},features:FS_AP,
 confidence:'datasheet',source:{title:`${model} — Tech Specs`,url:`${UI}/wifi/${model.toLowerCase().replace(/^unifi /,'').replace(/ /g,'-')}`},notes:[`Ubiquiti quotes "${maxClients}+" clients.`],...extra});
const sw=(model:string,keyUrl:string,o:Partial<DeviceSpec>):DeviceSpec=>({vendor:'Ubiquiti',model,family:'UniFi Switch',osFamily:'UniFi OS',features:UNIFI_SW,confidence:'datasheet',source:{title:`${model} — Tech Specs`,url:`${UI}/switching/${keyUrl}`},vlanIdRange:[1,4094],...o});
const gw=(model:string,keyUrl:string,o:Partial<DeviceSpec>):DeviceSpec=>({vendor:'Ubiquiti',model,family:'UniFi Cloud Gateway',osFamily:'UniFi OS',features:UNIFI_GW,confidence:'datasheet',source:{title:`${model} — Tech Specs`,url:`${UI}/cloud-gateways/${keyUrl}`},...o});
const W7_2x2=[{band:'2.4 GHz',streams:2,maxPhyMbps:688},{band:'5 GHz',streams:2,maxPhyMbps:4300},{band:'6 GHz',streams:2,maxPhyMbps:5700}];
const mod=(vendor:string,model:string,ports:PortGroup[],src:{title:string;url?:string},o:Partial<DeviceSpec>={}):DeviceSpec=>({vendor,model,family:'Module',ports,source:src,confidence:'approx',...o});
const C9300_SRC={title:'Cisco Catalyst 9300 Series Switches Data Sheet',url:'https://www.cisco.com/c/en/us/products/collateral/switches/catalyst-9300-series-switches/nb-06-cat9300-ser-data-sheet-cte-en.html'};
const C9400_SRC={title:'Cisco Catalyst 9400 Series Supervisor / Line Card Data Sheets',url:'https://www.cisco.com/c/en/us/products/switches/catalyst-9400-series-switches/'};
const N9500_SRC={title:'Cisco Nexus 9500 Platform Switches Data Sheet',url:'https://www.cisco.com/c/en/us/products/collateral/switches/nexus-9000-series-switches/datasheet-c78-729404.html'};
const A7800_SRC={title:'Arista 7800R4 Series Data Sheet',url:'https://www.arista.com/assets/data/pdf/Datasheets/7800R4-Datasheet.pdf'};

export const V28_SPECS:Record<string,DeviceSpec>={
 // ── Arista ──
 'arista-7060x6-64pe':{vendor:'Arista',model:'7060X6-64PE',keys:['7060x6-64pe','arista-7060x6'],sku:['DCS-7060X6-64PE'],family:'7060X6',osFamily:'EOS',licenceTiers:EOS_LIC,rackUnits:2,airflow:['front-to-rear','rear-to-front'],
  ports:[g(64,'OSFP',[100,200,400,800],{breakout:'2 × 400G / 4 × 200G / 8 × 100G',role:'fabric'}),g(2,'SFP+',[1,10])],switchingCapacityGbps:51200,forwardingMpps:21200,latencyUs:0.7,bufferMB:165,macEntries:136000,ipv4Routes:860000,ipv6Routes:500000,
  vlansMax:4094,vlanIdRange:[1,4094],ecmpPaths:256,jumboMtu:9214,features:ARISTA_AI,notes:['Broadcom Tomahawk 5 single-chip 51.2 Tb/s; AI back-end leaf/spine.'],
  source:{title:'Arista 7060X6 Series Data Sheet',url:'https://www.arista.com/assets/data/pdf/Datasheets/7060X6-Datasheet.pdf'},confidence:'datasheet',approx:['bufferMB','ecmpPaths','jumboMtu']},
 'arista-7050dx4-32s':{vendor:'Arista',model:'7050DX4-32S',keys:['7050dx4-32s','arista-7050dx4'],sku:['DCS-7050DX4-32S'],family:'7050X4',osFamily:'EOS',licenceTiers:EOS_LIC,rackUnits:1,
  ports:[g(32,'QSFP-DD',[10,25,40,50,100,200,400],{breakout:'4 × 100G / 8 × 50G'}),g(2,'SFP+',[1,10])],switchingCapacityGbps:25600,forwardingMpps:5300,latencyUs:0.9,bufferMB:132,ipv4Routes:800000,arpEntries:320000,vlansMax:4094,vlanIdRange:[1,4094],jumboMtu:9214,features:FS_EOS,
  source:{title:'Arista 7050X4 Series Data Sheet',url:'https://www.arista.com/assets/data/pdf/Datasheets/7050X4-Datasheet.pdf'},confidence:'datasheet',approx:['bufferMB','jumboMtu','arpEntries']},
 'arista-7050cx4-24d8':{vendor:'Arista',model:'7050CX4-24D8',keys:['arista-7050cx4','7050cx4-24d8'],family:'7050X4',osFamily:'EOS',licenceTiers:EOS_LIC,rackUnits:1,
  ports:[g(24,'QSFP56',[10,25,40,50,100,200],{role:'200G (2 × 100G breakout)'}),g(8,'QSFP-DD',[40,100,200,400],{role:'400G uplink'}),g(2,'SFP+',[1,10])],switchingCapacityGbps:16000,latencyUs:0.9,vlansMax:4094,vlanIdRange:[1,4094],jumboMtu:9214,features:FS_EOS,
  source:{title:'Arista 7050X4 Series Data Sheet',url:'https://www.arista.com/assets/data/pdf/Datasheets/7050X4-Datasheet.pdf'},confidence:'datasheet',approx:['jumboMtu'],notes:['24 × 200G QSFP56 + 8 × 400G QSFP-DD + 2 × SFP+; 8.0 Tb/s full duplex, up to 72 logical ports with breakouts.']},
 'arista-7280cr3a-32d4':{vendor:'Arista',model:'7280CR3-32D4',keys:['arista-7280cr3a','7280cr3a-32d4','7280cr3-32d4'],family:'7280R3',osFamily:'EOS',licenceTiers:[...EOS_LIC,{name:'EOS FLX',unlocks:'MPLS / SR / large-scale routing'}],rackUnits:1,
  ports:[g(32,'QSFP28',[40,50,100]),g(4,'QSFP-DD',[100,200,400],{role:'400G uplink'})],switchingCapacityGbps:9600,bufferMB:8192,macEntries:224000,vlansMax:4094,vlanIdRange:[1,4094],aclEntries:100000,jumboMtu:9214,
  features:{...FS_EOS,mpls:L('EOS FLX','MPLS, segment routing'),macsec:N()},notes:['Jericho2C+-class deep-buffer router; 8 GB buffer; the 7280CR3K-32D4 variants carry larger route tables.'],
  source:{title:'Arista 7280R3 Series Data Sheet',url:'https://www.arista.com/assets/data/pdf/Datasheets/7280R3-Data-Sheet.pdf'},confidence:'approx'},
 'arista-7804r4':{vendor:'Arista',model:'7804R4 chassis',keys:['arista-7800r4','7800r4-chassis','arista-7808r4'],family:'7800R4',osFamily:'EOS',licenceTiers:EOS_LIC,rackUnits:10,modulesCounted:true,psu:{slots:8 /* 8 × 3 kW bays (1-8), per DCS-7804R4-BNDA-U SKU ("includes 8X3KW PS") */,options:[{watts:3000,type:'AC'}],redundancy:'N+N'},fans:{trays:3,hotSwap:true},
  ports:[g(72,'OSFP',[400,800],{role:'LC3–LC4: 2 × 7800R4-36PE (drawn population)'})],
  uplinkModules:[{pid:'7800R4-36PE (36 × 800G OSFP)',ports:[g(36,'OSFP',[400,800])]},{pid:'7800R4-36D (36 × 400G QSFP-DD)',ports:[g(36,'QSFP-DD',[100,200,400])]}],features:{...FS_EOS,mpls:L('EOS FLX'),stacking:N('Modular chassis'),mlag:Y('MLAG between chassis')},
  notes:['4 line-card slots, 2 supervisors, fabric modules at the rear; Jericho3-based deep-buffer line cards on a cell-based VOQ fabric.'],source:A7800_SRC,confidence:'approx'},
 'arista-7800r4-36pe':mod('Arista','7800R4-36PE line card (36 × 800G OSFP)',[g(36,'OSFP',[400,800])],A7800_SRC,{keys:['7800R4-36PE-LC','7800R4C-36PE-LC','7800r4-36pe'],osFamily:'EOS',notes:['Deep-buffer (HBM) 800G line card.']}),
 'arista-7800r4-36d':mod('Arista','7800R4-36D line card',[g(36,'QSFP-DD',[100,200,400])],A7800_SRC,{keys:['7800R4-36D-LC','7800r4-36d','arista-7800r4-lc'],osFamily:'EOS',notes:['Deep-buffer line card (HBM).']}),
 'arista-7800r4-sup':mod('Arista','7800R4 supervisor',[g(1,'RJ45',[1],{role:'Management'})],A7800_SRC,{keys:['7800R4-SUP','7800-sup','arista-7800-sup1a'],osFamily:'EOS',mgmt:'1 × RJ-45 + 1 × SFP 1G',console:'RS-232 serial',usb:'2 × USB 2.0',notes:['Supervisor for DCS-7808 / DCS-7804 (7800R4 datasheet: x86 CPU, 64 GB DRAM, 1+1 redundancy).']}),
 'arista-7808r4-fm':mod('Arista','7808R4 fabric module',[],A7800_SRC,{keys:['7800r4-fm','arista-7800r4-fabric','7808r4-fm'],osFamily:'EOS',notes:['Rear-mounted cell fabric; 6 per chassis (N+1).']}),
 'arista-720xp-48zc2':{vendor:'Arista',model:'CCS-720XP-48ZC2',keys:['720xp-48zc2','ccs-720xp-48zc2'],family:'720XP',osFamily:'EOS',licenceTiers:EOS_LIC,rackUnits:1,
  psu:{slots:2,options:[{watts:650,type:'AC'},{watts:1050,type:'AC'},{watts:2000,type:'AC'},{watts:500,type:'DC'}],redundancy:'1+1'},fans:{trays:3,hotSwap:true},
  ports:[g(40,'RJ45',[0.1,1,2.5],{poe:'802.3at',mgig:true,role:'access (30 W PoE)'}),g(8,'RJ45',[0.1,1,2.5,5],{poe:'802.3bt-t3',mgig:true,role:'access (60 W 802.3bt)'}),g(4,'SFP28',[1,10,25],{role:'uplink'}),g(2,'QSFP28',[40,100],{role:'uplink / MLAG peer'})],
  switchingCapacityGbps:880,forwardingMpps:654,latencyUs:1.2,bufferMB:8,vlansMax:4094,vlanIdRange:[1,4094],jumboMtu:9214,features:ARISTA_CAMPUS,
  powerW:{typical:141,max:156,excludesPoe:true},poeBudgetW:{1:909},source:{title:'Arista CCS-720XP Series Data Sheet',url:'https://www.arista.com/assets/data/pdf/Datasheets/CCS-720XP-Datasheet.pdf'},confidence:'datasheet',approx:['bufferMB','jumboMtu'],poeNote:'40 × 30W + 8 × 60W ports; ≈909 W available with the default 1050 W PSU under typical load (CCS-720XP datasheet)'},
 'arista-722xpm-48zy8':{vendor:'Arista',model:'CCS-722XPM-48ZY8',keys:['arista-722xpm','722xpm-48zy8','ccs-722xpm-48zy8'],family:'722XPM',osFamily:'EOS',licenceTiers:EOS_LIC,rackUnits:1,
  psu:{slots:2,options:[{watts:650,type:'AC'},{watts:1050,type:'AC'},{watts:2000,type:'AC'},{watts:500,type:'DC'}],redundancy:'1+1'},fans:{trays:3,hotSwap:true},
  ports:[g(48,'RJ45',[0.1,1,2.5],{poe:'802.3bt-t3',mgig:true,role:'access (MACsec, up to 60 W)'}),g(8,'SFP28',[1,10,25],{role:'uplink (MACsec)'})],features:{...ARISTA_CAMPUS,macsec:Y('MACsec on all ports')},
  switchingCapacityGbps:640,powerW:{typical:134,max:160,excludesPoe:true},poeBudgetW:{1:916},poeNote:'Up to 60 W per port (802.3bt); ≈916 W available with the default 1050 W PSU under typical load (CCS-722XPM datasheet)',
  source:{title:'Arista CCS-722XPM Campus Network Switches - Data Sheet',url:'https://www.arista.com/assets/data/pdf/Datasheets/CCS-722XP-Datasheet.pdf'},confidence:'datasheet',notes:['48 × mGig (100M–2.5G) @ 60W + 8 × 25G SFP28; 256-bit MACsec on every port; 640 Gbps switching; default 1050W PSU.']},
 'arista-710p-16p':{vendor:'Arista',model:'CCS-710P-16P',keys:['arista-710p','710p-16p','ccs-710p-16p'],family:'710P',osFamily:'EOS',licenceTiers:EOS_LIC,rackUnits:1,dimensionsMm:{w:269,d:248,h:44},weightKg:2.27,fans:{trays:0,hotSwap:false},
  ports:[g(16,'RJ45',[0.1,1],{poe:'802.3at',role:'access PoE+'}),g(2,'SFP+',[1,10],{role:'uplink'})],poeBudgetW:{1:240},poeNote:'External PSU: 100 W or 230 W PoE budget; can itself be PoE-powered via the 5G uplink (802.3bt Type 4, 90 W)',
  switchingCapacityGbps:104,forwardingMpps:155,latencyUs:1.2,bufferMB:2,macEntries:32000,vlansMax:4094,vlanIdRange:[1,4094],features:ARISTA_CAMPUS,
  source:{title:'Arista CCS-710P Series Data Sheet',url:'https://www.arista.com/assets/data/pdf/Datasheets/CCS-710P-Datasheet.pdf'},confidence:'datasheet',approx:['poeBudgetW','ports'],notes:['Fanless compact switch.']},
 // ── UniFi gateways ──
 'udm-pro-max':gw('UniFi Dream Machine Pro Max','udm-pro-max',{rackUnits:1,dimensionsMm:{w:442,d:286,h:44},weightKg:4.7,powerW:{max:60},psu:{slots:1,options:[{watts:100,type:'AC'}],fixed:true,redundancy:'USP-RPS DC backup'},dramGB:8,flashGB:32,
  ports:[g(8,'RJ45',[0.01,0.1,1],{role:'LAN'}),g(1,'RJ45',[0.01,0.1,1,2.5],{role:'WAN'}),g(2,'SFP+',[1,10],{role:'WAN / LAN'})],macEntries:4000,firewall:{ipsGbps:5,interfaces:'8 × GbE LAN, 1 × 2.5 GbE WAN, 2 × 10G SFP+'},
  notes:['2 × 3.5″ NVR bays, 32 GB eMMC + 128 GB SSD; 200+ UniFi devices, 2,000+ clients; Shadow Mode (VRRP) HA; USP-RPS DC backup. Heat 205 BTU/h.']}),
 'ucg-ultra':gw('UniFi Cloud Gateway Ultra','ucg-ultra',{rackUnits:0,dimensionsMm:{w:142,d:128,h:30},weightKg:0.52,powerW:{max:6.2},dramGB:3,flashGB:16,operatingTempC:{min:-10,max:40},
  ports:[g(4,'RJ45',[0.01,0.1,1],{role:'LAN'}),g(1,'RJ45',[0.01,0.1,1,2.5],{role:'WAN'})],macEntries:2000,firewall:{ipsGbps:1,interfaces:'4 × GbE LAN, 1 × 2.5 GbE WAN'},notes:['USB-C powered (5 V/3 A); 30+ devices, 300+ clients.'],
  source:{title:'UniFi Cloud Gateway Ultra — Tech Specs',url:'https://techspecs.ui.com/unifi/other/ucg-ultra'}}),
 'ucg-max':gw('UniFi Cloud Gateway Max','ucg-max',{rackUnits:0,dimensionsMm:{w:142,d:128,h:30},weightKg:0.46,powerW:{max:16.1},dramGB:3,operatingTempC:{min:-10,max:40},
  ports:[g(4,'RJ45',[0.01,0.1,1,2.5],{role:'LAN'}),g(1,'RJ45',[0.01,0.1,1,2.5],{role:'WAN'})],macEntries:2000,firewall:{ipsGbps:2.3,interfaces:'5 × 2.5 GbE (1 WAN)'},notes:['Optional NVMe SSD up to 2 TB for Protect; 30+ devices, 300+ clients.']}),
 'udr7':gw('UniFi Dream Router 7','udr7',{rackUnits:0,keys:['unifi-dream-router-7','dream-router-7'],dimensionsMm:{w:110,d:110,h:184},weightKg:1.1,powerW:{max:26},psu:{slots:1,options:[{watts:50,type:'AC'}],fixed:true},dramGB:3,
  ports:[g(2,'RJ45',[0.01,0.1,1,2.5],{role:'LAN'}),g(1,'RJ45',[0.01,0.1,1,2.5],{role:'LAN (PoE out, 15.4 W)',poe:'802.3af'}),g(1,'RJ45',[0.01,0.1,1,2.5],{role:'WAN'}),g(1,'SFP+',[1,10],{role:'WAN'})],macEntries:2000,
  firewall:{ipsGbps:2.3,interfaces:'4 × 2.5 GbE (1 PoE), 1 × 10G SFP+'},wireless:{standard:'Wi-Fi 7',radios:W7_2x2,maxClients:300},
  features:{...UNIFI_GW,bgp:N('UDR7 lists OSPF only')},notes:['Built-in Wi-Fi 7 (6 GHz 5.7 Gb/s); microSD 64 GB for Protect; coverage ~160 m². Default WAN: 10G SFP+ or 2.5 GbE port; internal 50 W PSU, 26 W max excl. PoE.'],confidence:'datasheet',approx:['ports'],
  source:{title:'UniFi Dream Router 7 — Tech Specs',url:'https://techspecs.ui.com/unifi/wifi/udr7'}}),
 'ux7':gw('UniFi Express 7','ux7',{rackUnits:0,keys:['express-7','unifi-express-7','ux-7'],dimensionsMm:{w:117,d:117,h:43},powerW:{max:22},dramGB:3,
  ports:[g(1,'RJ45',[0.1,1,2.5,5,10],{role:'WAN (10 GbE)'}),g(1,'RJ45',[0.01,0.1,1,2.5],{role:'LAN'})],firewall:{ipsGbps:2.3,interfaces:'1 × 10 GbE WAN, 1 × 2.5 GbE LAN'},wireless:{standard:'Wi-Fi 7',radios:W7_2x2,maxClients:300,mesh:true},
  features:{...UNIFI_GW,bgp:N('Express 7 lists OSPF only')},notes:['Gateway or mesh AP mode; USB-C powered (5 V/5 A).'],
  source:{title:'UniFi Express 7 — Tech Specs',url:'https://techspecs.ui.com/unifi/wifi/ux7'}}),
 // ── UniFi switches ──
 'usw-pro-max-24-poe':sw('UniFi Pro Max 24 PoE','usw-pro-max-24-poe',{rackUnits:1,weightKg:5.1,powerW:{typical:50,max:450},psu:{slots:1,options:[{watts:550,type:'AC'}],fixed:true,redundancy:'USP-RPS DC backup'},
  ports:[g(8,'RJ45',[0.01,0.1,1],{poe:'802.3at',role:'1G PoE+'}),g(8,'RJ45',[0.01,0.1,1],{poe:'802.3bt-t3',role:'1G PoE++'}),g(8,'RJ45',[0.01,0.1,1,2.5],{poe:'802.3bt-t3',mgig:true,role:'2.5G PoE++'}),g(2,'SFP+',[1,10],{role:'uplink'})],
  poeBudgetW:{1:400},poeNote:'400 W total; PoE+ 32 W, PoE++ 60 W per port',switchingCapacityGbps:112,forwardingMpps:83,bufferMB:1.5,macEntries:16000,aclEntries:128,vlansMax:1000,features:{...UNIFI_SW,etherlighting:Y('Etherlighting port LEDs')},notes:['Layer 3 (static/inter-VLAN), Etherlighting; heat 119 BTU/h excl. PoE.']}),
 'usw-pro-max-48-poe':sw('UniFi Pro Max 48 PoE','usw-pro-max-48-poe',{rackUnits:1,weightKg:6.2,powerW:{typical:100,max:820},psu:{slots:1,options:[{watts:870,type:'AC'}],fixed:true,redundancy:'USP-RPS DC backup'},
  ports:[g(24,'RJ45',[0.01,0.1,1],{poe:'802.3at',role:'1G PoE+'}),g(8,'RJ45',[0.01,0.1,1],{poe:'802.3bt-t3',role:'1G PoE++'}),g(8,'RJ45',[0.01,0.1,1,2.5],{poe:'802.3at',mgig:true,role:'2.5G PoE+'}),g(8,'RJ45',[0.01,0.1,1,2.5],{poe:'802.3bt-t3',mgig:true,role:'2.5G PoE++'}),g(4,'SFP+',[1,10],{role:'uplink'})],
  poeBudgetW:{1:720},poeNote:'720 W total; PoE+ 32 W, PoE++ 64 W per port',switchingCapacityGbps:224,forwardingMpps:167,bufferMB:2,macEntries:32000,aclEntries:128,vlansMax:1000}),
 'usw-enterprise-24-poe':sw('UniFi Enterprise 24 PoE','usw-enterprise-24-poe',{rackUnits:1,weightKg:5.1,powerW:{typical:60,max:460},psu:{slots:1,options:[{watts:550,type:'AC'}],fixed:true},
  ports:[g(12,'RJ45',[0.01,0.1,1],{poe:'802.3at',role:'1G PoE+'}),g(12,'RJ45',[0.01,0.1,1,2.5],{poe:'802.3at',mgig:true,role:'2.5G PoE+'}),g(2,'SFP+',[1,10],{role:'uplink'})],poeBudgetW:{1:400},
  switchingCapacityGbps:124,forwardingMpps:92,bufferMB:2,macEntries:16000,aclEntries:128,vlansMax:1000,
  source:{title:'Switch Enterprise 24 PoE — specifications (Ubiquiti store)',url:'https://store.ui.com/us/en/products/usw-enterprise-24-poe'}}),
 'usw-pro-aggregation':sw('UniFi Switch Pro Aggregation','usw-pro-aggregation',{rackUnits:1,weightKg:4.6,powerW:{max:100},ports:[g(28,'SFP+',[1,10]),g(4,'SFP28',[1,10,25],{role:'uplink'})],
  switchingCapacityGbps:760,forwardingMpps:565,bufferMB:4,macEntries:32000,aclEntries:128,vlansMax:1000,
  source:{title:'USW-Pro-Aggregation datasheet (Ubiquiti)',url:'https://dl.ubnt.com/ds/usw-pro-aggregation_ds.pdf'}}),
 'usw-flex-2.5g-8-poe':sw('UniFi Flex 2.5G 8 PoE','usw-flex-2-5g-8-poe',{keys:['usw-flex-25g-8-poe','usw-flex-2-5g-8-poe'],rackUnits:0,weightKg:0.57,powerW:{typical:17,max:210},
  ports:[g(8,'RJ45',[0.01,0.1,1,2.5],{poe:'802.3bt-t3',mgig:true,role:'2.5G PoE++ out'}),g(1,'RJ45',[0.1,1,2.5,5,10],{role:'10 GbE uplink (PoE+++ in)'}),g(1,'SFP+',[1,10],{role:'uplink'})],
  poeBudgetW:{1:196},poeNote:'PoE budget by power source: 210 W adapter → 196 W; PoE+++ in → 76 W; PoE++ in → 46 W; PoE+ in → 16 W',switchingCapacityGbps:60,forwardingMpps:45,macEntries:4000,vlansMax:256,features:UNIFI_L2}),
 'usw-lite-8-poe':sw('UniFi Switch Lite 8 PoE','usw-lite-8-poe',{rackUnits:0,weightKg:0.3,powerW:{typical:8,max:60},ports:[g(4,'RJ45',[0.01,0.1,1],{poe:'802.3at',role:'PoE+'}),g(4,'RJ45',[0.01,0.1,1],{role:'no PoE'})],
  poeBudgetW:{1:52},switchingCapacityGbps:16,forwardingMpps:12,bufferMB:0.5,macEntries:8000,aclEntries:128,vlansMax:1000,features:UNIFI_L2,
  source:{title:'USW-Lite-8-PoE datasheet (Ubiquiti, via reseller mirror)',url:'https://www.landatel.com/web/image/4110102?unique=d436985e79e7fd6469f83c7611eb064854155c6f'},approx:['bufferMB','macEntries','aclEntries','vlansMax']}),
 'usw-lite-16-poe':sw('UniFi Switch Lite 16 PoE','usw-lite-16-poe',{rackUnits:0,weightKg:1.2,powerW:{typical:15,max:60},ports:[g(8,'RJ45',[0.01,0.1,1],{poe:'802.3at',role:'PoE+'}),g(8,'RJ45',[0.01,0.1,1],{role:'no PoE'})],
  poeBudgetW:{1:45},switchingCapacityGbps:32,forwardingMpps:24,bufferMB:0.5,macEntries:8000,aclEntries:128,vlansMax:1000,features:UNIFI_L2,
  source:{title:'USW-Lite-16-PoE datasheet (Ubiquiti)',url:'https://dl.ui.com/ds/usw-lite-16-poe.pdf'},approx:['bufferMB','macEntries','aclEntries','vlansMax']}),
 // ── UniFi Wi-Fi 7 ──
 'u7-pro':ap7('U7 Pro',W7_2x2.map(r=>r.band==='6 GHz'?{...r,maxPhyMbps:5800}:r),300,21,{weightKg:0.68}),
 'u7-pro-max':ap7('U7 Pro Max',[{band:'2.4 GHz',streams:2,maxPhyMbps:688},{band:'5 GHz',streams:4,maxPhyMbps:8600},{band:'6 GHz',streams:2,maxPhyMbps:5800}],500,25,{weightKg:0.68}),
 'u7-pro-wall':ap7('U7 Pro Wall',W7_2x2.map(r=>r.band==='6 GHz'?{...r,maxPhyMbps:5800}:r),300,22,{weightKg:0.58}),
 'u7-outdoor':ap7('U7 Outdoor',[{band:'2.4 GHz',streams:2,maxPhyMbps:688},{band:'5 GHz',streams:2,maxPhyMbps:4300}],250,19,{weightKg:1.2,notes:['IPX6; no 6 GHz radio; directional/omni switchable antennas.']}),
 // ── UniFi Protect ──
 'unvr':{vendor:'Ubiquiti',model:'UniFi Network Video Recorder (UNVR)',family:'UniFi Protect',osFamily:'UniFi OS',rackUnits:1,weightKg:5.1,powerW:{max:100},psu:{slots:1,options:[{watts:120,type:'AC'}],fixed:true,redundancy:'USP-RPS DC backup'},
  ports:[g(1,'RJ45',[1]),g(1,'SFP+',[1,10])],server:{driveBays:'4 × 2.5/3.5″ HDD/SSD (75 W drive budget)'},features:{},source:{title:'UniFi Network Video Recorder — Tech Specs',url:`${UI}/cameras-nvrs/unvr`},confidence:'datasheet',approx:['ports']},
 'unvr-pro':{vendor:'Ubiquiti',model:'UniFi Network Video Recorder Pro (UNVR-Pro)',family:'UniFi Protect',osFamily:'UniFi OS',rackUnits:2,weightKg:9.2,powerW:{max:160},psu:{slots:1,options:[{watts:200,type:'AC'}],fixed:true,redundancy:'USP-RPS DC backup'},
  ports:[g(1,'RJ45',[1]),g(1,'SFP+',[1,10])],server:{driveBays:'7 × 2.5/3.5″ HDD/SSD (135 W drive budget)'},features:{},source:{title:'UniFi Network Video Recorder Pro — Tech Specs',url:`${UI}/cameras-nvrs/unvr-pro`},confidence:'datasheet',approx:['ports']},
 'g5-bullet':{vendor:'Ubiquiti',model:'UniFi G5 Bullet',keys:['uvc-g5-bullet'],family:'UniFi Protect G5',osFamily:'none',rackUnits:0,weightKg:0.23,powerW:{max:4},ports:[g(1,'RJ45',[0.01,0.1],{role:'PoE in'})],
  endpoint:{nicG:0.1,codecs:['H.264'],display:'2K (4 MP), 30 fps, IR night vision 9 m, IP55'},pd:{class:2,watts:4,fullFunction:'802.3af',minimum:'802.3af',note:'Max 4 W'},features:{},source:{title:'UniFi G5 Bullet — Tech Specs',url:`${UI}/physical-security/uvc-g5-bullet`},confidence:'datasheet',approx:['pd.class','endpoint.codecs']},
 'g5-dome':{vendor:'Ubiquiti',model:'UniFi G5 Dome',keys:['uvc-g5-dome'],family:'UniFi Protect G5',osFamily:'none',rackUnits:0,weightKg:0.37,powerW:{max:5},ports:[g(1,'RJ45',[0.01,0.1],{role:'PoE in'})],
  endpoint:{nicG:0.1,codecs:['H.264'],display:'2K (4 MP), 30 fps, IR night vision 9 m, two-way audio, IK08'},pd:{class:2,watts:5,fullFunction:'802.3af',minimum:'802.3af',note:'Max 5 W'},features:{},source:{title:'UniFi G5 Dome — Tech Specs',url:`${UI}/physical-security/uvc-g5-dome`},confidence:'datasheet',approx:['pd.class','endpoint.codecs']},
 // ── Nexus 9508 ──
 'nexus-9508':{vendor:'Cisco',model:'Nexus N9K-C9508',keys:['n9k-c9508','nexus-9508-chassis'],sku:['N9K-C9508'],family:'Nexus 9500',osFamily:'NX-OS',rackUnits:13,modulesCounted:true,psu:{slots:8,options:[{pid:'N9K-PAC-3000W-B',watts:3000,type:'AC'}],redundancy:'N+1 / N+N'},fans:{trays:3,hotSwap:true},
  ports:[g(72,'QSFP28',[40,100],{role:'LC1–LC2: 2 × N9K-X9736C-FX'}),g(48,'SFP28',[1,10,25],{role:'LC3: N9K-X97160YC-EX'}),g(4,'QSFP28',[40,100],{role:'LC3 uplinks'}),g(36,'QSFP28',[40,100],{role:'LC4: N9K-X9736C-FX (default population is FM-E2 compatible; -GX cards need FM-G)'})],
  uplinkModules:[{pid:'N9K-X9736C-FX',ports:[g(36,'QSFP28',[40,100])]},{pid:'N9K-X97160YC-EX',ports:[g(48,'SFP28',[1,10,25]),g(4,'QSFP28',[40,100])]},{pid:'N9K-X9732C-EX',ports:[g(32,'QSFP28',[40,100])]},{pid:'N9K-X9716D-GX',ports:[g(16,'QSFP-DD',[100,400])]}],
  features:{...FS_NXOS,stacking:N('Modular chassis'),mlag:Y('vPC between chassis')},notes:['8 line-card slots, 2 supervisors, 2 system controllers, up to 6 fabric modules (rear, behind the fan trays), midplane-free design.'],source:N9500_SRC,confidence:'datasheet',approx:['rackUnits','psu.options']},
 'n9k-x9736c-fx':mod('Cisco','N9K-X9736C-FX line card (36 × 100G)',[g(36,'QSFP28',[40,100])],N9500_SRC,{osFamily:'NX-OS',keys:['nexus-x9736c-fx']}),
 'n9k-x97160yc-ex':mod('Cisco','N9K-X97160YC-EX line card (48 × 25G + 4 × 100G)',[g(48,'SFP28',[1,10,25]),g(4,'QSFP28',[40,100])],N9500_SRC,{osFamily:'NX-OS',keys:['nexus-x97160yc-ex']}),
 'n9k-x9732c-ex':mod('Cisco','N9K-X9732C-EX line card (32 × 100G)',[g(32,'QSFP28',[40,100])],N9500_SRC,{osFamily:'NX-OS',keys:['nexus-x9732c-ex']}),
 'n9k-sup-b-plus':mod('Cisco','N9K-SUP-B+ supervisor',[],N9500_SRC,{osFamily:'NX-OS',keys:['n9k-supb','nexus-sup-b','n9k-sup-b'],mgmt:'1 × 10/100/1000 RJ-45',console:'RJ-45 serial',usb:'2 × USB'}),
 'n9k-c9508-fm-e2':mod('Cisco','N9K-C9508-FM-E2 fabric module',[],N9500_SRC,{osFamily:'NX-OS',keys:['n9k-c9508-fm','nexus-9508-fm'],notes:['Up to 6 per chassis.']}),
 // ── Catalyst modules ──
 'c9300-nm-8x':mod('Cisco','C9300-NM-8X (8 × 10G SFP+)',[g(8,'SFP+',[1,10])],C9300_SRC,{confidence:'datasheet'}),
 'c9300-nm-4g':mod('Cisco','C9300-NM-4G (4 × 1G SFP)',[g(4,'SFP',[1])],C9300_SRC,{confidence:'datasheet'}),
 'c9300-nm-4m':mod('Cisco','C9300-NM-4M (4 × mGig)',[g(4,'RJ45',[1,2.5,5,10],{mgig:true})],C9300_SRC,{confidence:'datasheet'}),
 'c9300-nm-2q':mod('Cisco','C9300-NM-2Q (2 × 40G QSFP+)',[g(2,'QSFP+',[40])],C9300_SRC,{confidence:'datasheet'}),
 'c9300-nm-2y':mod('Cisco','C9300-NM-2Y (2 × 25G SFP28)',[g(2,'SFP28',[10,25])],C9300_SRC,{confidence:'datasheet'}),
 'c9300x-nm-8y':mod('Cisco','C9300X-NM-8Y (8 × 25G SFP28)',[g(8,'SFP28',[1,10,25])],C9300_SRC,{confidence:'datasheet'}),
 'c9300x-nm-8m':mod('Cisco','C9300X-NM-8M (8 × mGig)',[g(8,'RJ45',[1,2.5,5,10],{mgig:true})],C9300_SRC,{confidence:'datasheet'}),
 'c9300x-nm-2c':mod('Cisco','C9300X-NM-2C (2 × 100G QSFP28)',[g(2,'QSFP28',[40,100])],C9300_SRC,{confidence:'datasheet'}),
 'c9300x-nm-4c':mod('Cisco','C9300X-NM-4C (4 × 100G QSFP28)',[g(4,'QSFP28',[40,100])],C9300_SRC,{confidence:'datasheet',notes:['Only C9300X-48HX/48TX/24Y.']}),
 'c9200-nm-4x':mod('Cisco','C9200-NM-4X (4 × 10G SFP+)',[g(4,'SFP+',[1,10])],{title:'Cisco Catalyst 9200 Series Switches Data Sheet',url:'https://www.cisco.com/c/en/us/products/collateral/switches/catalyst-9200-series-switches/nb-06-cat9200-ser-data-sheet-cte-en.html'},{confidence:'datasheet'}),
 'c9200-nm-4g':mod('Cisco','C9200-NM-4G (4 × 1G SFP)',[g(4,'SFP',[1])],{title:'Cisco Catalyst 9200 Series Switches Data Sheet',url:'https://www.cisco.com/c/en/us/products/collateral/switches/catalyst-9200-series-switches/nb-06-cat9200-ser-data-sheet-cte-en.html'},{confidence:'datasheet',notes:['Not supported on the C9200-24PXG and C9200-48PXG.']}),
 'c9200-nm-blank':mod('Cisco','C9200 network-module blank',[],{title:'Cisco Catalyst 9200 Series Switches Data Sheet',url:'https://www.cisco.com/c/en/us/products/collateral/switches/catalyst-9200-series-switches/nb-06-cat9200-ser-data-sheet-cte-en.html'},{keys:['C9200-NM-BLANK']}),
 // ── C9400 supervisors and line cards ──
 'c9400-sup-1':mod('Cisco','C9400-SUP-1 supervisor',[g(8,'SFP+',[1,10],{role:'uplinks (or 2 × 40G QSFP+)'})],C9400_SRC,{osFamily:'IOS-XE',keys:['c9400-sup1'],features:FS_C9300,notes:['80 Gb/s per slot; uplinks 8 × 10G or 2 × 40G.']}),
 'c9400-sup-1xl':mod('Cisco','C9400-SUP-1XL supervisor',[g(8,'SFP+',[1,10])],C9400_SRC,{osFamily:'IOS-XE',keys:['c9400-sup1xl'],notes:['120 Gb/s per slot on C9407R (240 on C9404R, 80 on C9410R).']}),
 'c9400-lc-48u':mod('Cisco','C9400-LC-48U (48 × 1G UPOE)',[g(48,'RJ45',[0.01,0.1,1],{poe:'UPOE'})],C9400_SRC,{confidence:'datasheet'}),
 'c9400-lc-48ux':mod('Cisco','C9400-LC-48UX (24 × mGig + 24 × 1G UPOE)',[g(24,'RJ45',[0.1,1,2.5,5,10],{poe:'UPOE',mgig:true}),g(24,'RJ45',[0.01,0.1,1],{poe:'UPOE'})],C9400_SRC),
 'c9400-lc-48p':mod('Cisco','C9400-LC-48P (48 × 1G PoE+)',[g(48,'RJ45',[0.01,0.1,1],{poe:'802.3at'})],C9400_SRC,{confidence:'datasheet'}),
 'c9400-lc-48t':mod('Cisco','C9400-LC-48T (48 × 1G)',[g(48,'RJ45',[0.01,0.1,1])],C9400_SRC,{confidence:'datasheet'}),
 'c9400-lc-24xs':mod('Cisco','C9400-LC-24XS (24 × 10G SFP+)',[g(24,'SFP+',[1,10])],C9400_SRC,{confidence:'datasheet'}),
 'c9400-lc-24s':mod('Cisco','C9400-LC-24S (24 × 1G SFP)',[g(24,'SFP',[1])],C9400_SRC,{confidence:'datasheet'}),

 'n9k-x9716d-gx':mod('Cisco','N9K-X9716D-GX line card (16 × 400G QSFP-DD)',[g(16,'QSFP-DD',[100,400])],N9500_SRC,{osFamily:'NX-OS'}),
 'n9k-sup-a-plus':mod('Cisco','N9K-SUP-A+ supervisor',[],N9500_SRC,{osFamily:'NX-OS',keys:['N9K-SUP-A+'],mgmt:'1 × 10/100/1000 RJ-45',console:'RJ-45 serial',usb:'2 × USB',notes:['4-core CPU, 16 GB RAM class (approx); SUP-B+ has 6 cores / 32 GB.']}),
 'n9k-c9508-lc-blank':mod('Cisco','N9K-C9508 line-card blank',[],N9500_SRC,{keys:['N9K-C9508-LC-BLANK'],notes:['Blank filler: keeps airflow and EMI correct in an empty slot.']}),
 'n9k-sup-blank':mod('Cisco','Nexus 9500 supervisor blank',[],N9500_SRC,{keys:['N9K-SUP-BLANK']}),
 '7800-lc-blank':mod('Arista','7800 line-card blank',[],A7800_SRC,{keys:['7800-LC-BLANK']}),
 '7800-sup-blank':mod('Arista','7800 supervisor blank',[],A7800_SRC,{keys:['7800-SUP-BLANK']}),
 'c9300-nm-blank':mod('Cisco','C9300 network-module blank',[],C9300_SRC,{keys:['C9300-NM-BLANK']}),
 // Cisco NIM serial WAN modules (Catalyst 8300 / ISR 4000 NIM bays): Smart Serial (LFH-26), sync up to 8 Mb/s, async up to 115.2 kb/s
 'nim-2t':mod('Cisco','NIM-2T 2-port serial WAN module',[g(2,'SmartSerial',[0.008],{role:'serial WAN (Serial0/<bay>/0–1)'})],{title:'Cisco Serial Network Interface Modules data sheet',url:'https://www.cisco.com/c/en/us/products/collateral/routers/4000-series-integrated-services-routers-isr/datasheet-c78-732457.html'},{keys:['NIM-2T'],notes:['Smart Serial (LFH-26) ports; DTE or DCE set by the cable; HDLC / PPP / Frame Relay; V.35, X.21, RS-232, RS-449, EIA-530 by cable.']}),
 'nim-4t':mod('Cisco','NIM-4T 4-port serial WAN module',[g(4,'SmartSerial',[0.008],{role:'serial WAN (Serial0/<bay>/0–3)'})],{title:'Cisco Serial Network Interface Modules data sheet',url:'https://www.cisco.com/c/en/us/products/collateral/routers/4000-series-integrated-services-routers-isr/datasheet-c78-732457.html'},{keys:['NIM-4T'],notes:['Smart Serial (LFH-26) ports; DTE or DCE set by the cable.']}),
 'nim-blank':mod('Cisco','NIM slot blank cover',[],{title:'Cisco Catalyst 8300 hardware installation guide'},{keys:['NIM-BLANK']}),
 'c9400-sup-1xl-y':mod('Cisco','C9400-SUP-1XL-Y supervisor',[g(8,'SFP28',[1,10,25],{role:'uplinks'})],C9400_SRC,{osFamily:'IOS-XE',notes:['120 Gb/s per slot on C9407R (240 on C9404R, 80 on C9410R); 25G on uplink ports 1 and 5 only.']}),
 'c9400x-sup-2':mod('Cisco','C9400X-SUP-2 supervisor',[g(4,'SFP28',[10,25]),g(4,'QSFP28',[40,100])],C9400_SRC,{osFamily:'IOS-XE',notes:['UADP 3.0sec; 240 Gb/s per slot (480 is SUP-2XL). Ports 1–4 are 10/25G, ports 5–8 are 40/100G; with all four 100G ports in use the 25G ports are off.']}),
 'c9400-sup-blank':mod('Cisco','C9400 supervisor blank',[],C9400_SRC,{keys:['C9400-SUP-BLANK']}),
 'c9400-lc-48h':mod('Cisco','C9400-LC-48H (48 × 1G UPOE+)',[g(48,'RJ45',[0.01,0.1,1],{poe:'UPOE+'})],C9400_SRC),
 'c9400-lc-48hx':mod('Cisco','C9400-LC-48HX (48 × mGig UPOE+)',[g(48,'RJ45',[0.1,1,2.5,5,10],{poe:'UPOE+',mgig:true})],C9400_SRC),
 'c9400-lc-48s':mod('Cisco','C9400-LC-48S (48 × 1G SFP)',[g(48,'SFP',[1])],C9400_SRC),
 'c9400-lc-48xs':mod('Cisco','C9400-LC-48XS (48 × 10G SFP+)',[g(48,'SFP+',[1,10])],C9400_SRC),
 'c9400-lc-blank':mod('Cisco','C9400 line-card blank',[],C9400_SRC,{keys:['C9400-LC-BLANK']}),

 'pdu-1u-c13c19':{vendor:'Generic (APC/Raritan-class)',model:'Metered rack PDU, 24 × C13 + 6 × C19',family:'Rack PDU',osFamily:'none',rackUnits:1,
  ports:[g(1,'RJ45',[0.01,0.1],{role:'Network (SNMP / HTTPS / Redfish metering)'}),g(1,'RJ45-console',[],{role:'Serial setup console',passive:true})],
  notes:['208 V; outlets: 24 × IEC C13 (10 A) + 6 × IEC C19 (16 A), passive (not data ports). Metered = per-unit/phase current display, not per-outlet switching.','Capacity depends on the input circuit: 208 V 3-phase 30 A ≈ 10.8 kVA (8.6 kW usable at the 80 % continuous derating); 60 A ≈ 21.6 kVA (17.3 kW usable).','Real units of this outlet count are usually 0U vertical; the lab draws it as 1U.'],
  features:{},source:{title:'APC / Raritan metered rack PDU families',url:'https://www.apc.com/us/en/product-range/61799-rack-power-distribution-units-pdu/'},confidence:'approx'},
 'pdu-1u-nema':{vendor:'Generic (Tripp Lite-class)',model:'Basic PDU, 8 × NEMA 5-15R + 2 × L6-30R',family:'Rack PDU',osFamily:'none',rackUnits:1,ports:[],
  notes:['Unmetered, unmanaged: 8 × NEMA 5-15R (120 V 15 A) + 2 × L6-30R (208/240 V 30 A twist-lock) outlets, hardwired input; no network port. Illustrative mix.'],features:{},source:{title:'Tripp Lite basic PDUs',url:'https://www.tripplite.com/products/pdu'},confidence:'approx'},
 'opengear-cm8148':{vendor:'Opengear',model:'CM8148 console server (CM8100 family)',family:'CM8100',osFamily:'Linux',rackUnits:1,
  ports:[g(2,'RJ45',[0.01,0.1,1],{role:'NET1–NET2 (GbE)'}),g(2,'SFP+',[1,10],{role:'NET3–NET4 10G SFP+ (CM8148-10G)'}),g(48,'RJ45-console',[],{role:'RS-232 serial (Cisco rolled pinout)',passive:true})],console:'Local RJ-45 console',usb:'USB',
  features:{ssh:{s:'yes',note:'SSH / web access to every serial port'},ipsec:Y('IPsec / OpenVPN / WireGuard for OOB access',true),wireguard:Y(undefined,true),static:Y(),nat:Y('Masquerade for OOB',true),dot1x:N(),stacking:N(),mlag:N()},
  notes:['Out-of-band console server running Opengear OS (Linux); 48 serial ports reach device consoles when the production network is down. Serial ports are not simulated data ports.'],
  source:{title:'Opengear CM8100 console server',url:'https://opengear.com/products/cm8100-console-server/'},confidence:'approx'},

 'pdu-0u-ap8868':{vendor:'APC (Schneider Electric)',model:'AP8868 Rack PDU 2G, Metered, ZeroU',sku:['AP8868'],family:'NetShelter Rack PDU 2G (Metered)',osFamily:'none',rackUnits:0,
  dimensionsMm:{w:56,d:51,h:1829},weightKg:8.52,rails:'0U vertical: tool-less mounting buttons into the rack side channel (brackets included)',
  ports:[g(1,'RJ45',[0.01,0.1],{role:'Network management (Web / SNMP / CLI)'}),g(1,'RJ45-console',[],{role:'Serial configuration port',passive:true})],
  powerW:{max:10000},
  notes:['Input: 1 × CS8365 (3-phase 208 V, 50 A California Standard plug), max line current 35 A; load capacity 10,000 VA. Note: not NEMA L21-30P (the APC URL slug says L21-30, but the datasheet lists CS8365).','Outlets: 36 × IEC C13 + 6 × IEC C19 (passive). Metered: per-phase load display and remote monitoring/alarms, no per-outlet switching.','Planning: keep sustained load ≤ 80 % of the input rating; at 10 kVA rated, plan ≈ 8 kW continuous.'],
  features:{},source:{title:'APC AP8868 product datasheet (Schneider Electric)',url:'https://www.apc.com/us/en/product/AP8868/'},confidence:'datasheet'},
};
