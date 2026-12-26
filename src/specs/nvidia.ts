/* NVIDIA AI-fabric gear (GB300 NVL72 rack family, Spectrum-X SN5600, Quantum-X800 Q3400) and structured-cabling
   passives. Figures are NVIDIA's public product-page / datasheet numbers; anything finer-grained is marked approx. */
import type {DeviceSpec,PortGroup,FeatureEntry} from './types.ts';
import {Y,N} from './features.ts';
const g=(count:number,connector:PortGroup['connector'],speedsG:number[],o:Partial<PortGroup>={}):PortGroup=>({count,connector,speedsG,...o});
const NV_ETH_LIC=[{name:'Cumulus Linux (no feature licence)',unlocks:'All routing, EVPN, RoCE and Spectrum-X features on NVIDIA switches'},{name:'NVIDIA AI Enterprise / support',unlocks:'Support entitlement only'}];
const NOSEC:Record<string,FeatureEntry>={nat:N(),ipsec:N(),'ssl-vpn':N(),ips:N(),appid:N(),url:N(),poe:N('No PoE')};

const FS_CUMULUS:Record<string,FeatureEntry>={...NOSEC,lldp:Y(),lacp:Y(),stp:Y('RSTP / PVRST'),qos:Y('8 traffic classes'),ipv6:Y(),svi:Y('SVIs / VRR anycast gateway'),static:Y(),ospf:Y(),ospfv3:Y(),bgp:Y('BGP unnumbered (FRR)'),isis:N(),eigrp:N(),rip:N(),
 vrf:Y(),pbr:Y(),vrrp:Y('VRR / VRRP'),hsrp:N('Cisco-proprietary'),vxlan:Y('VXLAN with BGP EVPN'),evpn:Y(),mpls:N(),macsec:N(),ptp:Y('IEEE 1588 boundary clock'),sflow:Y(),netflow:N(),dot1x:Y(),
 stacking:N('No stacking; use MLAG or EVPN multihoming'),mlag:Y('Cumulus MLAG or EVPN-MH'),roce:Y('RoCEv2 (lossless or lossy)'),pfc:Y(),ecn:Y(),etsdcbx:Y(),'adaptive-routing':Y('Spectrum-X adaptive routing with packet spraying (pairs with BlueField-3 / ConnectX-8 SuperNICs)'),
 sharp:N('SHARP is InfiniBand (Quantum) only'),nvlink:N(),infiniband:N('Ethernet switch')};
const FS_NVOS_IB:Record<string,FeatureEntry>={...NOSEC,infiniband:Y('XDR 800 Gb/s InfiniBand'),'subnet-manager':Y('Embedded SM (small fabrics) or UFM'),sharp:Y('SHARPv4 in-network reduction'),'adaptive-routing':Y('InfiniBand adaptive routing + congestion control'),
 roce:N('Native InfiniBand RDMA, not RoCE'),pfc:N('Credit-based lossless InfiniBand link layer'),ecn:N('InfiniBand congestion control (CC) instead'),qos:Y('Virtual lanes / SL-to-VL'),lldp:N(),lacp:N(),stp:N(),svi:N(),static:N(),ospf:N(),bgp:N(),eigrp:N(),isis:N(),rip:N(),vrf:N(),vxlan:N(),evpn:N(),mpls:N(),
 hsrp:N(),vrrp:N(),stacking:N(),mlag:N(),nvlink:N(),ipv6:N()};
const FS_NVLINK_TRAY:Record<string,FeatureEntry>={nvlink:Y('NVLink 5 — 2 NVLink Switch chips per tray; 9 trays join 72 GPUs in one NVLink domain'),sharp:Y('NVLink SHARP (in-switch reductions)',true),'subnet-manager':Y('NVLink fabric manager (NVOS)',true),
 roce:N(),pfc:N(),ecn:N(),bgp:N(),ospf:N(),vlan:N(),stacking:N(),mlag:N(),infiniband:N(),poe:N()};
const FS_GB300_TRAY:Record<string,FeatureEntry>={nvlink:Y('NVLink 5, 1.8 TB/s per GPU into the rack NVLink spine'),roce:Y('ConnectX-8 SuperNICs (RoCE or InfiniBand)'),infiniband:Y('ConnectX-8 in InfiniBand mode'),pfc:Y(),ecn:Y(),'adaptive-routing':Y('With Spectrum-X / Quantum-X switches'),
 ipv6:Y(),lldp:Y(undefined,true),poe:N()};

const PASSIVE=(over:Partial<DeviceSpec>&Pick<DeviceSpec,'model'|'source'>):DeviceSpec=>({vendor:'Generic',confidence:'approx',family:'Structured cabling',osFamily:'none',...over});

export const NVIDIA_SPECS:Record<string,DeviceSpec>={
 'sn5600':{vendor:'NVIDIA',model:'Spectrum-X SN5600',family:'Spectrum-4 (SN5000)',osFamily:'Cumulus Linux',licenceTiers:NV_ETH_LIC,rackUnits:2,airflow:['port-to-power','power-to-port'],
  psu:{slots:2,options:[{watts:3000,type:'AC',efficiency:'Titanium-class (approx)'}],redundancy:'1+1 hot-swap'},fans:{trays:4,hotSwap:true},powerW:{typical:1400,max:2200},cooling:{type:'air',note:'Air-cooled 2U'},
  ports:[g(64,'OSFP',[100,200,400,800],{breakout:'2 × 400G / 4 × 200G / 8 × 100G per cage (128 × 400G or 256 × 200G)',role:'fabric'}),g(1,'SFP28',[1,10,25],{role:'service / in-band'})],console:'RJ-45',mgmt:'1 × RJ-45 OOB',usb:'1',
  switchingCapacityGbps:51200,bufferMB:160,vlansMax:4094,vlanIdRange:[1,4094],jumboMtu:9216,features:FS_CUMULUS,
  notes:['Spectrum-4 ASIC: 51.2 Tb/s, 64 × 800G. Spectrum-X = SN5600 + BlueField-3/ConnectX-8 SuperNICs with adaptive routing and congestion control for AI fabrics.','Also runs SONiC.'],
  source:{title:'NVIDIA Spectrum SN5000 Series switches',url:'https://www.nvidia.com/en-us/networking/ethernet-switching/spectrum-sn5000/'},confidence:'approx',approx:['psu','fans','powerW','jumboMtu']},
 'q3400':{vendor:'NVIDIA',model:'Quantum-X800 Q3400',sku:['Q3400-RA'],family:'Quantum-X800',osFamily:'NVOS',licenceTiers:[{name:'NVOS (no feature licence)',unlocks:'All switch features; UFM licensed separately'}],rackUnits:4,airflow:['port-to-power'],
  psu:{slots:8,options:[{watts:2000,type:'AC',efficiency:'Platinum'}],redundancy:'N+N hot-swap (8 PSUs)'},fans:{trays:10,hotSwap:true},powerW:{typical:2900,max:7000},cooling:{type:'air',note:'Q3400-RA is air-cooled; liquid-cooled Quantum-X800 variants exist'},
  ports:[g(144,'OSFP',[400,800],{role:'InfiniBand XDR logical ports (NVOS swNpM, e.g. sw23p1/sw23p2)',note:'72 physical twin-port OSFP cages, each carrying 2 × 800G XDR ports'})],console:'RJ-45',mgmt:'1 × RJ-45 OOB',usb:'1',
  switchingCapacityGbps:115200,features:FS_NVOS_IB,notes:['144 × 800 Gb/s XDR InfiniBand ports over 72 twin-port OSFP cages; 115.2 Tb/s; SHARPv4 in-network computing.'],
  source:{title:'NVIDIA Quantum-X800 InfiniBand platform',url:'https://www.nvidia.com/en-us/networking/products/infiniband/quantum-x800/'},confidence:'approx',approx:['psu','fans','powerW']},
 'gb300-compute-tray':{vendor:'NVIDIA',model:'GB300 NVL72 compute tray',family:'GB300 NVL72',osFamily:'Linux',rackUnits:1,powerW:{typical:6000,max:7400},cooling:{type:'liquid',liquidShare:0.85,note:'CPUs, GPUs and NICs on cold plates; ~85% of heat to liquid, the rest to air'},
  ports:[g(1,'RJ45',[1],{role:'BMC'}),g(1,'RJ45',[1],{role:'OS management'}),g(1,'RJ45',[1],{role:'BlueField-3 DPU OOB'}),g(4,'OSFP-RHS',[400,800],{role:'ConnectX-8 SuperNIC, backend scale-out (1 per GPU; flat-top OSFP-RHS cage)'}),g(2,'QSFP112',[100,200],{role:'BlueField-3 DPU, frontend (QSFP112 cage)'})],
  server:{cpuSockets:2,cpuFamily:'2 × NVIDIA Grace (72 Arm Neoverse V2 cores each)',maxCores:72,gpus:'4 × Blackwell Ultra (288 GB HBM3e each)',driveBays:'8 × E1.S NVMe',nicOptions:['4 × ConnectX-8 800G','BlueField-3 2 × 200G'],bmc:'OpenBMC (AST2600-class)'},
  features:FS_GB300_TRAY,notes:['18 compute trays per NVL72 rack: 36 Grace CPUs + 72 Blackwell Ultra GPUs; rack-scale ≈ 1.1 exaFLOPS FP4 (dense) and ~20 TB HBM3e.','Rear: NVLink spine blind-mate connectors, coolant quick-disconnects, 48/50 V busbar clip.'],
  source:{title:'NVIDIA GB300 NVL72',url:'https://www.nvidia.com/en-us/data-center/gb300-nvl72/'},confidence:'approx'},
 'gb300-nvswitch-tray':{vendor:'NVIDIA',model:'GB300 NVL72 NVLink switch tray',family:'GB300 NVL72',osFamily:'NVOS',rackUnits:1,powerW:{typical:800,max:1100},cooling:{type:'liquid',liquidShare:0.8,note:'NVLink Switch chips on cold plates'},
  ports:[g(1,'RJ45',[1],{role:'OOB management'})],features:FS_NVLINK_TRAY,
  notes:['2 NVLink 5 Switch chips per tray; 9 trays per rack give the 72-GPU NVLink domain (≈130 TB/s aggregate, 1.8 TB/s per GPU).','All NVLink connections run over the rear copper cable cartridges (NVLink spine), not front ports.'],
  source:{title:'NVIDIA GB300 NVL72',url:'https://www.nvidia.com/en-us/data-center/gb300-nvl72/'},confidence:'approx'},
 'gb300-power-shelf':{vendor:'ORv3 HPR',model:'33 kW power shelf (NVL72)',family:'ORv3 high-power rack',rackUnits:1,psu:{slots:6,options:[{watts:5500,type:'AC',efficiency:'97.5 % peak (Titanium-class)'}],redundancy:'N+1 within the shelf; shelves N+N across A/B feeds'},ports:[g(1,'RJ45',[0.1],{role:'Shelf manager (Modbus / RS-485 over RJ-45)'})],
  notes:['6 × 5.5 kW hot-swap rectifiers → 48/50 V busbar, 33 kW per shelf; NVL72 racks (~132–140 kW) use multiple shelves.','Shelf manager: Modbus/RS-485 (RJ-45).'],
  source:{title:'OCP Open Rack — Specs and Designs (ORv3 HPR)',url:'https://www.opencompute.org/wiki/Open_Rack/SpecsAndDesigns'},confidence:'approx'},
 'cat6a-24-stp':PASSIVE({model:'24-port Cat6A shielded keystone patch panel',rackUnits:1,ports:[g(24,'RJ45',[10],{role:'Cat6A STP keystone (10GBASE-T to 100 m)'})],notes:['Bond the panel to the rack ground for shielded cabling.'],source:{title:'TIA-568.2-D Category 6A'}}),
 'cat6-48-utp':PASSIVE({model:'48-port Cat6 UTP keystone patch panel',rackUnits:2,ports:[g(48,'RJ45',[1],{role:'Cat6 UTP keystone (1G to 100 m, 10G to 55 m)'})],source:{title:'TIA-568.2-D Category 6'}}),
 'fhd-1u-4cas':PASSIVE({model:'1U fibre enclosure, 4 × MPO-12 cassettes',rackUnits:1,ports:[g(24,'LC',[],{role:'LC duplex front adapters (6 per cassette)'}),g(4,'MPO',[],{role:'MPO-12 rear trunk adapters (pinned cassettes, key-up)'})],source:{title:'TIA-568.3-D MPO cassette (Method B)'}}),
 'mpo-2u-adapter':PASSIVE({model:'2U MPO adapter enclosure',rackUnits:2,ports:[g(24,'MPO',[],{role:'MPO-12 key-up to key-up pass-through adapters (Type B), front + rear sides'})],source:{title:'TIA-568.3-D MPO connectivity'}}),
 'cat6-24-fixed':PASSIVE({model:'24-port Cat6 fixed punch-down patch panel',rackUnits:1,ports:[g(24,'RJ45',[1],{role:'Cat6 fixed jack, 110 IDC rear'})],source:{title:'TIA-568.2-D Category 6'}}),
 'vcm-6in':PASSIVE({vendor:'Panduit',model:'PatchRunner 2 6 in. vertical cable manager',rackUnits:0,ports:[],notes:['0U between racks; dual-sided fingers.'],source:{title:'Panduit PatchRunner 2 Enhanced'}}),
 'vcm-10in':PASSIVE({vendor:'Panduit',model:'PatchRunner 2 10 in. vertical cable manager',rackUnits:0,ports:[],notes:['0U between racks; dual-sided fingers.'],source:{title:'Panduit PatchRunner 2 Enhanced'}}),
 'blank-1u-toolless':PASSIVE({vendor:'APC',model:'AR8136BLK 1U tool-less blanking panel',rackUnits:1,ports:[],source:{title:'APC AR8136BLK'}}),
 'blank-2u-toolless':PASSIVE({vendor:'APC',model:'2 × AR8136BLK tool-less blanking (2U)',rackUnits:2,ports:[],source:{title:'APC AR8136BLK'}}),
 'shelf-1u-cantilever':PASSIVE({vendor:'Tripp Lite',model:'SRSHELF2P1U 1U cantilever shelf',rackUnits:1,ports:[],notes:['18.1 kg capacity, 305 mm deep, vented.'],source:{title:'Tripp Lite SRSHELF2P1U'}}),
 'hcm-1u':PASSIVE({model:'1U horizontal cable manager',rackUnits:1,ports:[],notes:['D-rings / finger duct; no ports.'],source:{title:'EIA-310 rack accessory'}}),
 'hcm-2u':PASSIVE({model:'2U horizontal cable manager',rackUnits:2,ports:[],notes:['D-rings / finger duct; no ports.'],source:{title:'EIA-310 rack accessory'}}),
};
