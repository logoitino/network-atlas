/* Models the hardware agent added during this pass (c9200-48p, ex4400-48p, ms120-48lp, c9407r, mx68). */
import type {DeviceSpec,PortGroup} from './types.ts';
import {FS_C9200L,FS_C9300,FS_JUNOS_EX,Y,N,L} from './features.ts';
const g=(count:number,connector:PortGroup['connector'],speedsG:number[],o:Partial<PortGroup>={}):PortGroup=>({count,connector,speedsG,...o});
const CAT_LIC=[{name:'Network Essentials',unlocks:'L2, static/RIP, OSPF routed access, HSRP, 802.1X'},{name:'Network Advantage',unlocks:'Full OSPF, EIGRP, IS-IS, BGP, VRF, VXLAN, MPLS, StackWise Virtual'},{name:'DNA / Catalyst Essentials or Advantage',unlocks:'Catalyst Center automation and assurance (subscription)'}];
const MERAKI_LIC=[{name:'Enterprise',unlocks:'All switching/security features, cloud management'},{name:'Advanced Security / SD-WAN Plus (MX)',unlocks:'Content filtering, IDS/IPS, AMP, SD-WAN policies'}];
const MERAKI_SW={lldp:Y(),lacp:Y(),stp:Y('RSTP'),qos:Y(),dot1x:Y(),mab:Y(),'port-security':Y('Sticky MAC / MAC allow list'),'dhcp-snooping':Y('DHCP server guard'),dai:Y(undefined,true),ipv6:Y(),
 svi:N('MS120 is Layer 2 (management IP only)'),static:N('Layer 2 access switch'),ospf:N(),bgp:N(),eigrp:N(),isis:N(),rip:N(),vrf:N(),hsrp:N(),vrrp:N(),vxlan:N(),mpls:N(),macsec:N(),
 stacking:N('No physical stacking on MS120 (virtual stacking in Dashboard only)'),mlag:N(),nat:N(),ipsec:N(),'ssl-vpn':N(),ips:N(),appid:N(),url:N()};

export const ADDED_SPECS:Record<string,DeviceSpec>={
 'c9200-48p':{vendor:'Cisco',model:'Catalyst C9200-48P',sku:['C9200-48P-E','C9200-48P-A'],family:'Catalyst 9200',osFamily:'IOS-XE',licenceTiers:CAT_LIC,rackUnits:1,dimensionsMm:{w:445,d:350,h:44},airflow:['front-to-back'],operatingTempC:{min:-5,max:45},
  psu:{slots:2,options:[{pid:'PWR-C6-600WAC',watts:600,type:'AC'},{pid:'PWR-C6-1KWAC',watts:1000,type:'AC'},{pid:'PWR-C6-715WDC',watts:715,type:'DC'}],redundancy:'1+1 FRU',default:'PWR-C6-1KWAC'},fans:{trays:2,hotSwap:true},
  ports:[g(48,'RJ45',[0.01,0.1,1],{poe:'802.3at',role:'access'})],uplinkModules:[{pid:'C9200-NM-4X',ports:[g(4,'SFP+',[1,10],{role:'uplink'})]},{pid:'C9200-NM-4G',ports:[g(4,'SFP',[1],{role:'uplink'})]},{pid:'C9200-NM-2Y',ports:[g(2,'SFP28',[10,25],{role:'uplink'})]},{pid:'C9200-NM-2Q',ports:[g(2,'QSFP+',[40],{role:'uplink'})]}],modelledModule:'C9200-NM-4X',
  console:'RJ-45 / USB mini-B',mgmt:'1 × RJ-45 OOB',poeBudgetW:{1:740,2:1440},poeNote:'PWR-C6-1KWAC: 740 W; two 1 kW PSUs: 1,440 W',switchingCapacityGbps:176,forwardingMpps:130.95,
  macEntries:32000,ipv4Routes:14000,ipv6Routes:2000,multicastRoutes:1000,qosEntries:1000,aclEntries:1600,bufferMB:6,dramGB:4,flashGB:4,vlansMax:4094,vlanIdRange:[1,4094],reservedVlans:[[1002,1005]],stpInstances:128,svisMax:512,lagGroups:48,lagMembersMax:8,jumboMtu:9198,
  stack:{technology:'StackWise-160',members:8,bandwidthGbps:160,note:'C9200 SKUs only (not C9200L)'},
  features:{...FS_C9200L,vrf:{s:'yes',note:'4 virtual networks (VRF-lite) on C9200-48P'},stacking:Y('StackWise-160, up to 8 C9200 members')},
  source:{title:'Cisco Catalyst 9200 Series Switches Data Sheet',url:'https://www.cisco.com/c/en/us/products/collateral/switches/catalyst-9200-series-switches/nb-06-cat9200-ser-data-sheet-cte-en.html'},confidence:'datasheet',approx:['lagGroups','fans']},
 'ex4400-48p':{vendor:'Juniper',model:'EX4400-48P',sku:['EX4400-48P'],family:'EX4400',osFamily:'Junos',licenceTiers:[{name:'Standard',unlocks:'L2, static, RIP, 802.1X'},{name:'Advanced',unlocks:'OSPF, VRRP, PIM, VXLAN-EVPN'},{name:'Premium',unlocks:'BGP, IS-IS, MPLS'}],rackUnits:1,
  psu:{slots:2,options:[{watts:1050,type:'AC'},{watts:1600,type:'AC'},{watts:920,type:'DC'}],redundancy:'1+1'},fans:{trays:2,hotSwap:true},
  ports:[g(48,'RJ45',[0.01,0.1,1],{poe:'802.3bt-t3',role:'access'}),g(2,'QSFP28',[40,100],{role:'Virtual Chassis / uplink (rear)'})],uplinkModules:[{pid:'EX4400-EM-4Y',ports:[g(4,'SFP28',[1,10,25],{role:'uplink'})]},{pid:'EX4400-EM-4S',ports:[g(4,'SFP+',[1,10],{role:'uplink'})]},{pid:'EX4400-EM-1C',ports:[g(1,'QSFP28',[40,100],{role:'uplink'})]}],modelledModule:'EX4400-EM-4Y',
  vlansMax:4093,vlanIdRange:[1,4094],jumboMtu:9216,stack:{technology:'Virtual Chassis',members:10},
  features:{...FS_JUNOS_EX,mlag:N('No MC-LAG on EX4400 — use Virtual Chassis, or EVPN-VXLAN ESI-LAG multihoming'),ospf:L('Advanced licence'),vrrp:L('Advanced licence'),bgp:L('Premium licence'),isis:L('Premium licence'),vxlan:L('Advanced licence','VXLAN with EVPN',true),evpn:L('Advanced licence',undefined,true),macsec:Y('AES-256 MACsec')},
  source:{title:'EX4400 Multigigabit Ethernet Switch Datasheet',url:'https://www.juniper.net/us/en/products/switches/ex-series/ex4400-multigigabit-ethernet-switch-datasheet.html'},confidence:'approx',
  notes:['Datasheet page did not load during research. PoE per port is 802.3bt (90 W class on select ports per Juniper); budget is PSU-dependent — left undefined.']},
 'ms120-48lp':{vendor:'Cisco Meraki',model:'MS120-48LP',sku:['MS120-48LP-HW'],family:'MS120',osFamily:'Meraki',licenceTiers:MERAKI_LIC,rackUnits:1,psu:{slots:1,options:[{watts:500,type:'AC'}],fixed:true},
  ports:[g(48,'RJ45',[0.01,0.1,1],{poe:'802.3at',role:'access'}),g(4,'SFP',[1],{role:'uplink'})],poeBudgetW:{1:370},vlansMax:1000,vlanIdRange:[1,4094],jumboMtu:9578,features:MERAKI_SW,
  notes:['Cloud-managed from the Meraki Dashboard; no local CLI.'],source:{title:'Meraki MS120 Datasheet',url:'https://documentation.meraki.com/MS/MS_Overviews_and_Datasheets/MS120_Datasheet'},confidence:'approx',approx:['vlansMax','jumboMtu']},
 'c9407r':{vendor:'Cisco',model:'Catalyst C9407R',sku:['C9407R'],family:'Catalyst 9400',osFamily:'IOS-XE',licenceTiers:CAT_LIC,rackUnits:10,mtbfHours:1571010,
  psu:{slots:8,options:[{pid:'C9400-PWR-2100AC',watts:2100,type:'AC'},{pid:'C9400-PWR-3200AC',watts:3200,type:'AC'},{pid:'C9400-PWR-3200DC',watts:3200,type:'DC'}],redundancy:'N+1 / N+N'},fans:{trays:1,hotSwap:true},
  ports:[g(96,'RJ45',[0.01,0.1,1],{poe:'UPOE',role:'LC1–LC2: 2 × C9400-LC-48U'}),g(8,'SFP+',[1,10],{role:'SUP-1 uplinks'}),g(24,'SFP+',[1,10],{role:'LC5: C9400-LC-24XS'}),g(48,'RJ45',[0.01,0.1,1],{role:'LC6: C9400-LC-48T (no PoE)'})],
  uplinkModules:[{pid:'C9400-SUP-1',ports:[g(8,'SFP+',[1,10])],note:'2 supervisor slots (3–4)'},{pid:'C9400-LC-48U',ports:[g(48,'RJ45',[1],{poe:'UPOE'})]},{pid:'C9400-LC-48UX',ports:[g(48,'RJ45',[1,2.5,5,10],{mgig:true,poe:'UPOE'})]},{pid:'C9400-LC-24XS',ports:[g(24,'SFP+',[1,10])]},{pid:'C9400-LC-48T',ports:[g(48,'RJ45',[1])]}],
  vlansMax:4094,vlanIdRange:[1,4094],reservedVlans:[[1002,1005]],jumboMtu:9198,stack:{technology:'StackWise Virtual',members:2,note:'Two chassis'},
  features:{...FS_C9300,stacking:N('Modular chassis; pair two with StackWise Virtual'),mlag:L('Network Advantage','StackWise Virtual with Multichassis EtherChannel — not MLAG/vPC')},
  notes:['7 slots: 5 line-card slots + 2 supervisor slots. Ports listed are the population drawn on the faceplate. Scale figures depend on the supervisor (SUP-1/1XL/2) and are left undefined.'],
  source:{title:'Cisco Catalyst 9400 Series Switches Data Sheet',url:'https://www.cisco.com/c/en/us/products/collateral/switches/catalyst-9400-series-switches/nb-06-cat9400-ser-data-sheet-cte-en.html'},confidence:'datasheet',approx:['psu.options','jumboMtu']},
 'mx68':{vendor:'Cisco Meraki',model:'MX68',sku:['MX68-HW'],family:'Meraki MX',osFamily:'Meraki',licenceTiers:MERAKI_LIC,rackUnits:0,
  ports:[g(2,'RJ45',[1],{role:'WAN'}),g(8,'RJ45',[1],{role:'LAN'}),g(2,'RJ45',[1],{role:'LAN (PoE+ out)',poe:'802.3at'})],usb:'USB 2.0 (cellular modem)',
  firewall:{firewallThroughputGbps:0.7,ipsecVpnGbps:0.4,interfaces:'2 × GbE WAN, 10 × GbE LAN (2 PoE+)'},
  features:{nat:Y('1:1 and 1:many NAT'),static:Y(),ipsec:Y('AutoVPN / IPsec'),'ssl-vpn':Y('Client VPN (L2TP/IPsec, Secure Client)',true),ips:L('Advanced Security','IDS/IPS (Snort)'),url:L('Advanced Security','Content filtering'),appid:Y('L7 firewall rules'),
   svi:Y('VLANs / DHCP'),dhcp:Y(),ospf:N('Static routing only on MX68 (OSPF advertisement limited to VPN concentrator mode)',),bgp:N('BGP only in VPN concentrator mode on larger MX'),eigrp:N(),stacking:N(),mlag:N(),hsrp:N(),vrrp:Y('Warm spare (VRRP-based)',true)},
  notes:['Cloud-managed from the Meraki Dashboard; no local CLI.'],source:{title:'MX67 and MX68 Datasheet (Meraki)',url:'https://documentation.meraki.com/MX/MX_Overviews_and_Specifications/MX67_and_MX68_Datasheet'},confidence:'datasheet',approx:['features']},
};
