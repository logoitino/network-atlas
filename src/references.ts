export const references={
 'nexus-93180yc-fx3':{brand:'Cisco',model:'Nexus N9K-C93180YC-FX3',sfp:48,qsfp:6,fans:4,psus:2,finish:0x515b63,accent:0x5c97db,ratio:1.24,source:'https://www.cisco.com/c/en/us/td/docs/dcn/hw/nx-os/nexus9000/93180yc-fx3/cisco-nexus-93180yc-fx3-nx-os-mode-switch-hardware-installation-guide/m_overview1.html'},
 'qfx5120-48y':{brand:'Juniper',model:'QFX5120-48Y',sfp:48,qsfp:8,fans:5,psus:2,finish:0x8a9593,accent:0x8baf65,ratio:1.13,source:'https://www.juniper.net/documentation/us/en/quick-start/qfx5120/qfx5120-day-one-plus.pdf'},
 'cx-8325-jl625a':{brand:'HPE Aruba',model:'CX 8325-48Y8C · JL625A',sfp:48,qsfp:8,fans:6,psus:2,finish:0xadb1a9,accent:0xf4a458,ratio:1.18,source:'https://www.hpe.com/psnow/doc/a00056519enw'},
} as const;
export type Reference=keyof typeof references;
export function isReference(v:unknown):v is Reference{return typeof v==='string'&&Object.hasOwn(references,v);}

import {panelSpec,usesPanelPorts,mgmtCliName} from './panels.ts';
import {faceLabel,genericPortName} from './portNames.ts';
import type {Device} from './board.ts';
export type ApplianceKind='switch'|'router'|'server'|'patch'|'workstation'|'firewall'|'ap'|'phone'|'power';
export type ApplianceModel='c9300-48p'|'c9200l-24p-4x'|'c9500-48y4c'|'ex4300-48p'|'cx6300m-48p'|'c8300-2n2s-4t2x'|'mx204'|'r760'|'r660'|'dl380-g11'|'fpr-1140'|'pa-3220'|'fortigate-100f'|'cch-01u'|'precision-5680'|'optiplex-7010t'|'cw9166i'|'ap-635'|'cp-8841'
 |'arista-7060x6-64pe'|'arista-7050dx4-32s'|'arista-7050cx4-24d8'|'arista-7280cr3a-32d4'|'arista-7804r4'|'arista-720xp-48zc2'|'arista-722xpm-48zy8'|'arista-710p-16p'|'nexus-9508'|'udm-pro-max'|'ucg-ultra'|'ucg-max'|'udr7'|'ux7'|'usw-pro-max-24-poe'|'usw-pro-max-48-poe'|'usw-enterprise-24-poe'|'usw-pro-aggregation'|'usw-flex-25g-8-poe'|'usw-lite-8-poe'|'usw-lite-16-poe'|'u7-pro'|'u7-pro-max'|'u7-pro-wall'|'u7-outdoor'|'unvr'|'unvr-pro'|'g5-bullet'|'g5-dome'
 |'opengear-cm8148'|'pdu-1u-c13c19'|'pdu-1u-nema'|'pdu-0u-ap8868'
 |'gb300-compute-tray'|'gb300-nvswitch-tray'|'gb300-power-shelf'|'sn5600'|'q3400'
 |'cat6a-24-stp'|'cat6-48-utp'|'cat6-24-fixed'|'fhd-1u-4cas'|'mpo-2u-adapter'|'hcm-1u'|'hcm-2u'|'vcm-6in'|'vcm-10in'|'blank-1u-toolless'|'blank-2u-toolless'|'shelf-1u-cantilever'
 |'c9200-48p'|'ex4400-48p'|'mx68'|'ms120-48lp'|'c9407r'
 |'archer-ax55'|'nokia-g-010g-p'|'udm-pro'|'usw-pro-24-poe'|'u6-pro'|'c9300x-48hx'|'cx6100-48g'|'ex2300-48p'|'fs-148f-poe'|'fap-231f'|'arista-7050cx3-32s'|'arista-7280sr3-48yc8'|'nexus-9336c-fx2'
 |'wedge100s-32x'|'wedge400'|'minipack'|'minipack2'|'backpack'|'arista-7368x4'|'yosemite-v3'|'tioga-pass'|'grand-teton'|'bryce-canyon'|'orv3-power-shelf'|'orv3-bbu-shelf'
 |'ciena-8112'|'ciena-3803-mtl'|'pon-splitter-1x32'|'ciena-rls'|'ciena-waveserver-5'
 |'wedge400c'|'arista-7060dx4-32'|'minipack3'|'arista-7388x5'|'arista-7808r3'
 |'zpe-nodegrid-t48r'|'qfx10002-72q'|'mx304'|'srx1500'|'asr9902'|'asr9001'|'c9800-40'|'c9500-32c'|'arista-720xp-48txh'
 |'arista-7010tx-48'|'arista-7050sx3-48yc8'|'arista-7304x3'|'ptx10008'|'cisco-8808'|'polatis-7000n'|'fap-ose-4u'
 |'f5-r2800'|'cisco-sns-3615'|'cradlepoint-e3000'|'mikrotik-ccr2004-16g-2s';
/** How a model mounts: 21-inch Open Rack V3 only, 19-inch EIA only, or 19-inch that also fits an ORv3 bay with adapter brackets (default). */
export type MountStandard='orv3'|'eia19'|'eia19-adapter';
export const applianceModels:Record<ApplianceKind,{key:ApplianceModel;brand:string;model:string;u?:number;source?:string;mount?:MountStandard;meta?:boolean;/** 'cloud' = configured from a cloud dashboard (Meraki); no local CLI. */managedBy?:'cloud'}[]>={
 switch:[
  {key:'wedge100s-32x',brand:'Edgecore · OCP',model:'Wedge 100BF-32X (AS7712-32X) · ToR · 32×100G QSFP28',u:1,meta:true,source:'https://www.opencompute.org/products/75/edgecore-networks-wedge100bf-32x-100gbe-data-center-switch'},
  {key:'wedge400',brand:'Edgecore · OCP',model:'Wedge 400 · ToR · 32×200G QSFP56 + 16×400G QSFP-DD',u:2,meta:true,source:'https://www.opencompute.org/documents/wedge400c-ocp-specification-2-pdf'},
  {key:'wedge400c',brand:'Celestica · OCP',model:'Wedge 400C · ToR (Silicon One G100) · 32×200G + 16×400G',u:2,meta:true,source:'https://www.opencompute.org/documents/wedge400c-ocp-specification-2-pdf'},
  {key:'minipack',brand:'Edgecore · OCP',model:'Minipack (AS8000) · fabric · 8 PIM × 16×100G',u:4,mount:'eia19',meta:true,source:'https://www.opencompute.org/documents/minipack-generic-ocp-specification-rev2-0-pdf/'},
  {key:'minipack2',brand:'Celestica · OCP',model:'Minipack2 · fabric · 8 PIM × 16×200G QSFP56',u:4,mount:'eia19',meta:true,source:'https://www.opencompute.org/documents/minipack2-generic-ocp-specification-rev1-0-pdf/'},
  {key:'minipack3',brand:'Celestica · OCP',model:'Minipack3 · 64×800G OSFP fixed (TH5, 51.2T)',u:4,mount:'eia19',meta:true,source:'https://www.opencompute.org/wiki/Networking'},
  {key:'backpack',brand:'Edgecore · OCP',model:'Backpack (OMP800) · modular fabric · 128×100G',u:8,mount:'eia19',meta:true,source:'https://www.opencompute.org/wiki/Networking'},
  {key:'arista-7368x4',brand:'Arista',model:'7368X4 · OCP co-designed 4RU modular',u:4,mount:'eia19',meta:true,source:'https://www.arista.com/assets/data/pdf/Datasheets/7368X4-Datasheet.pdf'},
  {key:'arista-7388x5',brand:'Arista',model:'7388X5 · 8-module 400G modular chassis (25.6T)',u:4,mount:'eia19',meta:true,source:'https://www.arista.com/assets/data/pdf/Datasheets/7388X5-Datasheet.pdf'},
  {key:'c9300-48p',brand:'Cisco',model:'Catalyst C9300-48P · 48×1G RJ45, optional C9300-NM-8X1 uplink module'},
  {key:'c9200l-24p-4x',brand:'Cisco',model:'Catalyst C9200L-24P-4X · 24×1G PoE+, 4×10G SFP+'},
  {key:'c9500-48y4c',brand:'Cisco',model:'Catalyst C9500-48Y4C · 48×25G SFP28, 4×100G QSFP28'},
  {key:'c9500-32c',brand:'Cisco',model:'Catalyst C9500-32C · 32×100G QSFP28 core/WAN switch',u:1,source:'https://www.cisco.com/c/en/us/products/collateral/switches/catalyst-9500-series-switches/nb-06-cat9500-ser-data-sheet-cte-en.html'},
  {key:'c9800-40',brand:'Cisco',model:'Catalyst 9800-40 · Wireless LAN Controller (4×10G SFP+)',u:1,source:'https://www.cisco.com/c/en/us/products/collateral/wireless/catalyst-9800-series-wireless-controllers/nb-06-cat9800-40-wirel-contr-data-sheet-cte-en.html'},
  {key:'arista-7060dx4-32',brand:'Arista',model:'7060DX4-32 · 32×400G QSFP-DD ToR/leaf',u:1,source:'https://www.arista.com/assets/data/pdf/Datasheets/7060X4-Datasheet.pdf'},
  {key:'arista-7808r3',brand:'Arista',model:'7808R3 · 8-slot modular AI/DC chassis (400G line cards)',u:16,mount:'eia19',source:'https://www.arista.com/assets/data/pdf/Datasheets/7800R3-Datasheet.pdf'},
  {key:'ciena-8112',brand:'Ciena',model:'8112 · XGS-PON OLT Aggregator (36×SFP28/uOLT + 4×QSFP-DD)',u:1,source:'https://www.ciena.com/products/8112'},
  {key:'ciena-3803-mtl',brand:'Ciena',model:'3803-MTL · DCOM 4-Port XGS-PON ONU (OMCI, canopy-mount)',u:0,source:'https://www.ciena.com/__data/assets/pdf_file/0033/176388/DCOM_3803-MTL_DS.pdf'},
  {key:'qfx10002-72q',brand:'Juniper',model:'QFX10002-72Q · 72×40G/100G QSFP core/distribution switch',u:2,source:'https://www.juniper.net/us/en/products/switches/qfx-series/qfx10002-switches-datasheet.html'},
  {key:'ex4300-48p',brand:'Juniper',model:'EX4300-48P · 48×1G PoE+, 4×10G SFP+ module'},
  {key:'cx6300m-48p',brand:'HPE Aruba',model:'CX 6300M 48G PoE · JL661A'},
  {key:'sn5600',brand:'NVIDIA',model:'Spectrum-X SN5600 · 64 × 800G OSFP (AI Ethernet fabric)',u:2,source:'https://www.nvidia.com/en-us/networking/ethernet-switching/spectrum-sn5000/'},
  {key:'q3400',brand:'NVIDIA',model:'Quantum-X800 Q3400 · 144 × 800G XDR InfiniBand',u:4,source:'https://www.nvidia.com/en-us/networking/products/infiniband/quantum-x800/'},
  {key:'gb300-nvswitch-tray',brand:'NVIDIA',model:'GB300 NVL72 · NVLink 5 switch tray',u:1,mount:'orv3',source:'https://www.nvidia.com/en-us/data-center/gb300-nvl72/'},
  {key:'c9200-48p',brand:'Cisco',model:'Catalyst C9200-48P · 48×1G PoE+, C9200-NM-4X, StackWise-160 (commercial)',u:1,source:'https://www.cisco.com/c/en/us/products/collateral/switches/catalyst-9200-series-switches/nb-06-cat9200-ser-data-sheet-cte-en.html'},
  {key:'ex4400-48p',brand:'Juniper',model:'EX4400-48P · 48×1G PoE++ (90W), 2×100G rear, EM-4Y (enterprise)',u:1,source:'https://www.juniper.net/us/en/products/switches/ex-series/ex4400-multigigabit-ethernet-switch-datasheet.html'},
  {key:'ms120-48lp',brand:'Cisco Meraki',model:'MS120-48LP · 48×GbE PoE+, 4×1G SFP (cloud-managed, SMB)',u:1,managedBy:'cloud',source:'https://documentation.meraki.com/MS/MS_Overviews_and_Datasheets/MS120_Datasheet'},
  {key:'c9407r',brand:'Cisco',model:'Catalyst C9407R · 7-slot modular chassis (enterprise core/access)',u:10,source:'https://www.cisco.com/c/en/us/products/collateral/switches/catalyst-9400-series-switches/nb-06-cat9400-ser-data-sheet-cte-en.html'},
  {key:'usw-pro-24-poe',brand:'Ubiquiti',model:'UniFi Switch Pro 24 PoE · 24×GbE PoE+/++, 2×10G SFP+ (SMB)',u:1,source:'https://techspecs.ui.com/unifi/switching/usw-pro-24-poe'},
  {key:'c9300x-48hx',brand:'Cisco',model:'Catalyst C9300X-48HX · 48×mGig UPOE+, C9300X-NM-8Y (enterprise)',u:1,source:'https://www.cisco.com/c/en/us/products/collateral/switches/catalyst-9300-series-switches/nb-06-cat9300-ser-data-sheet-cte-en.html'},
  {key:'cx6100-48g',brand:'HPE Aruba',model:'CX 6100 48G Class4 PoE 4SFP+ · JL675A (commercial)',u:1,source:'https://www.hpe.com/psnow/doc/a50002589enw'},
  {key:'ex2300-48p',brand:'Juniper',model:'EX2300-48P · 48×1G PoE+, 4×10G SFP+ (commercial)',u:1,source:'https://www.juniper.net/us/en/products/switches/ex-series/ex2300-ethernet-switch-datasheet.html'},
  {key:'fs-148f-poe',brand:'Fortinet',model:'FortiSwitch 148F-POE · 48×GE (24×PoE+), 4×10GE SFP+ (commercial)',u:1,source:'https://www.fortinet.com/content/dam/fortinet/assets/data-sheets/fortiswitch-secure-access.pdf'},
  {key:'arista-7050cx3-32s',brand:'Arista',model:'7050CX3-32S · 32×100G QSFP28 (DC leaf/spine)',u:1,source:'https://www.arista.com/assets/data/pdf/Datasheets/7050X3-Datasheet.pdf'},
  {key:'arista-7280sr3-48yc8',brand:'Arista',model:'7280SR3-48YC8 · 48×25G + 8×100G (DC deep-buffer leaf)',u:1,source:'https://www.arista.com/assets/data/pdf/Datasheets/7280R3-Data-Sheet.pdf'},
  {key:'nexus-9336c-fx2',brand:'Cisco',model:'Nexus N9K-C9336C-FX2 · 36×100G QSFP28 (DC spine)',u:1,source:'https://www.cisco.com/c/en/us/products/collateral/switches/nexus-9000-series-switches/datasheet-c78-742282.html'},{key:'arista-7060x6-64pe',brand:'Arista',model:'7060X6-64PE · 64 × 800G OSFP (Tomahawk 5, AI/DC spine)',u:2,source:'https://www.arista.com/en/products/7060x6-series'},{key:'arista-7050dx4-32s',brand:'Arista',model:'7050DX4-32S · 32 × 400G QSFP-DD',u:1,source:'https://www.arista.com/en/products/7050x4-series'},{key:'arista-7050cx4-24d8',brand:'Arista',model:'7050CX4-24D8 · 24 × 200G + 8 × 400G',u:1,source:'https://www.arista.com/en/products/7050x4-series'},{key:'arista-7280cr3a-32d4',brand:'Arista',model:'7280CR3-32D4 · 32 × 100G + 4 × 400G (deep buffer)',u:1,source:'https://www.arista.com/en/products/7280r3-series'},{key:'arista-7804r4',brand:'Arista',model:'7804R4 · 4-slot 7800R4 modular (36 × 800G line cards)',u:10,source:'https://www.arista.com/en/products/7800r4-series'},{key:'arista-720xp-48zc2',brand:'Arista',model:'720XP-48ZC2 · 48 mGig PoE + 4 × 25G + 2 × 100G (campus)',u:1,source:'https://www.arista.com/en/products/720xp-series'},{key:'arista-720xp-48txh',brand:'Arista',model:'CCS-720XP-48TXH-2C-S · 48×mGig PoE + 4×25G + 2×100G QSFP28',u:1,source:'https://www.arista.com/assets/data/pdf/Datasheets/CCS-720XP-Datasheet.pdf'},{key:'arista-7010tx-48',brand:'Arista',model:'7010TX-48 · 48×1GbE + 4×10G SFP+ (IDF / OOB management)',u:1,source:'https://www.arista.com/assets/data/pdf/Datasheets/7010TX-Datasheet.pdf'},{key:'arista-7050sx3-48yc8',brand:'Arista',model:'7050SX3-48YC8 · 48×25G SFP28 + 8×100G QSFP28 (DC leaf)',u:1,source:'https://www.arista.com/assets/data/pdf/Datasheets/7050X3-Datasheet.pdf'},{key:'arista-7304x3',brand:'Arista',model:'7304X3 · 8RU 4-slot modular chassis switch (BDF / MDF)',u:8,mount:'eia19',source:'https://www.arista.com/assets/data/pdf/Datasheets/7300X3-Datasheet.pdf'},{key:'arista-722xpm-48zy8',brand:'Arista',model:'722XPM-48ZY8 · 48 × 2.5G 60 W PoE + 8 × 25G (MACsec)',u:1,source:'https://www.arista.com/en/products/722xpm-series'},{key:'arista-710p-16p',brand:'Arista',model:'710P-16P · half-width 1U fanless PoE (12 × 1G + 4 × 5G + 2 × SFP+)',u:1,source:'https://www.arista.com/en/products/710p-series'},{key:'nexus-9508',brand:'Cisco',model:'Nexus 9508 · 8-slot modular (X9736C-FX / X9716D-GX line cards)',u:13,source:'https://www.cisco.com/c/en/us/products/switches/nexus-9508-switch/index.html'},{key:'usw-pro-max-24-poe',brand:'Ubiquiti',model:'UniFi Pro Max 24 PoE · 8 × 2.5G + 16 × 1G PoE, 2 × 10G',u:1,source:'https://techspecs.ui.com/unifi/switching/usw-pro-max-24-poe'},{key:'usw-pro-max-48-poe',brand:'Ubiquiti',model:'UniFi Pro Max 48 PoE · 16 × 2.5G + 32 × 1G PoE, 4 × 10G',u:1,source:'https://techspecs.ui.com/unifi/switching/usw-pro-max-48-poe'},{key:'usw-enterprise-24-poe',brand:'Ubiquiti',model:'UniFi Enterprise 24 PoE · 12 × 2.5G + 12 × 1G PoE+',u:1,source:'https://store.ui.com/us/en/products/usw-enterprise-24-poe'},{key:'usw-pro-aggregation',brand:'Ubiquiti',model:'UniFi Pro Aggregation · 28 × 10G SFP+ + 4 × 25G SFP28',u:1,source:'https://dl.ubnt.com/ds/usw-pro-aggregation_ds.pdf'},{key:'usw-flex-25g-8-poe',brand:'Ubiquiti',model:'UniFi Flex 2.5G 8 PoE · 8 × 2.5G PoE++, 10G uplink (PoE+++ powered)',u:0,source:'https://techspecs.ui.com/unifi/switching/usw-flex-2-5g-8-poe'},{key:'usw-lite-8-poe',brand:'Ubiquiti',model:'UniFi Lite 8 PoE · 8 × GbE (4 PoE+)',u:0,source:'https://www.landatel.com/web/image/4110102?unique=d436985e79e7fd6469f83c7611eb064854155c6f'},{key:'usw-lite-16-poe',brand:'Ubiquiti',model:'UniFi Lite 16 PoE · 16 × GbE (8 PoE+)',u:0,source:'https://dl.ui.com/ds/usw-lite-16-poe.pdf'}],
 router:[{key:'mx204',brand:'Juniper',model:'MX204 · 4×100G QSFP28, 8×10G SFP+',u:1},{key:'mx304',brand:'Juniper',model:'MX304 · 2RU universal routing platform (100G/400G, 4.8T)',u:2,source:'https://www.juniper.net/us/en/products/routers/mx-series/mx304-universal-routing-platform-datasheet.html'},{key:'asr9902',brand:'Cisco',model:'ASR 9902 · 2RU compact IOS-XR WAN router (800G)',u:2,source:'https://www.cisco.com/c/en/us/products/collateral/routers/asr-9000-series-aggregation-services-routers/datasheet-c78-744663.html'},{key:'asr9001',brand:'Cisco',model:'ASR 9001 · 2RU IOS-XR edge/WAN router (4×10G + MPA)',u:2,source:'https://www.cisco.com/c/en/us/products/collateral/routers/asr-9000-series-aggregation-services-routers/data_sheet_c78-704922.html'},{key:'ciena-rls',brand:'Ciena',model:'6500 RLS · R4 8-slot DWDM Reconfigurable Line System (ROADM/ILA)',u:4,mount:'eia19',source:'https://www.ciena.com/products/6500-rls'},{key:'ciena-waveserver-5',brand:'Ciena',model:'Waveserver 5 · 2RU DCI optical transponder (400G/800G)',u:2,source:'https://www.ciena.com/products/waveserver-5'},{key:'ptx10008',brand:'Juniper',model:'PTX10008 · 13RU 8-slot core/backbone router',u:13,mount:'eia19',source:'https://www.juniper.net/us/en/products/routers/ptx-series/ptx10004-ptx10008-ptx10016-routers-datasheet.html'},{key:'cisco-8808',brand:'Cisco',model:'8808 · 16RU 8-slot IOS-XR core router',u:16,mount:'eia19',source:'https://www.cisco.com/c/en/us/products/collateral/routers/8000-series-routers/datasheet-c78-742571.html'},{key:'polatis-7000n',brand:'HUBER+SUHNER Polatis',model:'Series 7000n · 4RU all-optical circuit switch (OCS)',u:4,mount:'eia19',source:'https://www.hubersuhner.com/en/products/fiber-optics/optical-switches/series-7000n'},{key:'c8300-2n2s-4t2x',brand:'Cisco',model:'Catalyst C8300-2N2S-4T2X',source:'https://www.cisco.com/c/en/us/products/collateral/routers/catalyst-8300-series-edge-platforms/datasheet-c78-744088.html'},{key:'archer-ax55',brand:'TP-Link',model:'Archer AX55 · Wi-Fi 6 home router (1×WAN, 4×LAN GbE)',u:0,source:'https://www.tp-link.com/us/home-networking/wifi-router/archer-ax55/'},{key:'nokia-g-010g-p',brand:'Nokia',model:'G-010G-P · GPON fibre ONT (home)',u:0,source:'https://www.nokia.com/networks/fixed-networks/fiber-broadband/'},{key:'mx68',brand:'Cisco Meraki',model:'MX68 · cloud-managed security appliance (2×WAN, 10×LAN, 2 PoE+)',u:0,managedBy:'cloud',source:'https://documentation.meraki.com/MX/MX_Overviews_and_Specifications/MX67_and_MX68_Datasheet'},{key:'udm-pro',brand:'Ubiquiti',model:'UniFi Dream Machine Pro · SMB gateway (8×GbE LAN + GbE WAN, 2×10G SFP+)',u:1,source:'https://techspecs.ui.com/unifi/switching/udm-pro'},{key:'udm-pro-max',brand:'Ubiquiti',model:'UniFi Dream Machine Pro Max · 10G gateway, 2 HDD bays',u:1,source:'https://techspecs.ui.com/unifi/cloud-gateways/udm-pro-max'},{key:'ucg-ultra',brand:'Ubiquiti',model:'UniFi Cloud Gateway Ultra · 4 × GbE + 2.5G WAN',u:0,source:'https://techspecs.ui.com/unifi/other/ucg-ultra'},{key:'ucg-max',brand:'Ubiquiti',model:'UniFi Cloud Gateway Max · 5 × 2.5G, NVMe',u:0,source:'https://techspecs.ui.com/unifi/cloud-gateways/ucg-max'},{key:'udr7',brand:'Ubiquiti',model:'UniFi Dream Router 7 · Wi-Fi 7, 4 × 2.5G + 10G SFP+',u:0,source:'https://techspecs.ui.com/unifi/wifi/udr7'},{key:'ux7',brand:'Ubiquiti',model:'UniFi Express 7 · Wi-Fi 7, 10G WAN + 2.5G LAN',u:0,source:'https://techspecs.ui.com/unifi/wifi/ux7'},{key:'cradlepoint-e3000',brand:'Cradlepoint',model:'E3000-C18B · Enterprise LTE branch router (2.5GbE + 9×GbE + 10G SFP+)',u:1,source:'https://cradlepoint.com/product/endpoints/e3000/'},{key:'mikrotik-ccr2004-16g-2s',brand:'MikroTik',model:'CCR2004-16G-2S+ · 16×GbE + 2×10G SFP+ RouterOS v7 router',u:1,source:'https://mikrotik.com/product/ccr2004_16g_2splus'}],
 server:[{key:'opengear-cm8148',brand:'Opengear',model:'CM8148 console server · 48 serial ports (OOB)',u:1,source:'https://opengear.com/products/cm8100-console-server/'},
  {key:'zpe-nodegrid-t48r',brand:'ZPE Systems',model:'Nodegrid T48R console server · 48 serial ports (OOB)',u:1,source:'https://www.zpesystems.com/products/nodegrid-serial-console-plus/'},
  {key:'yosemite-v3',brand:'OCP',model:'Yosemite V3 · 4 × Delta Lake 1S multi-host sled',u:4,mount:'orv3',meta:true,source:'https://www.opencompute.org/documents/ocp-yosemite-v3-platform-design-specification-1v16-pdf/'},
  {key:'tioga-pass',brand:'OCP',model:'Tioga Pass · 2S compute',u:2,mount:'orv3',meta:true,source:'https://www.opencompute.org/documents/facebook-2s-server-tioga-pass-specification/'},
  {key:'grand-teton',brand:'OCP',model:'Grand Teton · 8-GPU AI training',u:8,mount:'orv3',meta:true,source:'https://www.opencompute.org/wiki/Server'},
  {key:'bryce-canyon',brand:'OCP',model:'Bryce Canyon · 72-HDD storage',u:4,mount:'orv3',meta:true,source:'https://www.opencompute.org/wiki/Storage'},
  {key:'r660',brand:'Dell',model:'PowerEdge R660 (1U)',u:1},{key:'dl380-g11',brand:'HPE',model:'ProLiant DL380 Gen11 (2U)',u:2},{key:'r760',brand:'Dell',model:'PowerEdge R760 (2U)',source:'https://www.delltechnologies.com/asset/es-es/products/servers/technical-support/poweredge-r760-technical-guide.pdf'},{key:'cisco-sns-3615',brand:'Cisco',model:'SNS-3615 (ISE 3.3) · 802.1X RADIUS & TACACS+ AAA server (1U)',u:1,source:'https://www.cisco.com/c/en/us/products/collateral/security/identity-services-engine/datasheet-c78-741506.html'},{key:'gb300-compute-tray',brand:'NVIDIA',model:'GB300 NVL72 · compute tray (2 × Grace, 4 × Blackwell Ultra)',u:1,mount:'orv3',source:'https://www.nvidia.com/en-us/data-center/gb300-nvl72/'},{key:'unvr',brand:'Ubiquiti',model:'UniFi Network Video Recorder (UNVR) · 4 bays',u:1,source:'https://techspecs.ui.com/unifi/cameras-nvrs/unvr'},{key:'unvr-pro',brand:'Ubiquiti',model:'UniFi Protect NVR Pro (UNVR-Pro) · 7 bays',u:2,source:'https://techspecs.ui.com/unifi/cameras-nvrs/unvr-pro'}],
 firewall:[{key:'fpr-1140',brand:'Cisco',model:'Secure Firewall FPR-1140'},{key:'pa-3220',brand:'Palo Alto Networks',model:'PA-3220',u:2},{key:'fortigate-100f',brand:'Fortinet',model:'FortiGate 100F'},{key:'srx1500',brand:'Juniper',model:'SRX1500 · 12×1GbE + 4×1G SFP + 4×10G SFP+ OOB/WAN firewall',u:1,source:'https://www.juniper.net/us/en/products/security/srx-series/srx1500-firewall-datasheet.html'},{key:'f5-r2800',brand:'F5',model:'BIG-IP r2800 · L4–L7 Load Balancer / ADC (4×10G + 4×25G)',u:1,source:'https://www.f5.com/pdf/products/f5-rseries-hardware-datasheet.pdf'}],
 patch:[{key:'cch-01u',brand:'Corning',model:'LANscape CCH-01U 24-LC',u:1,source:'https://www.accu-tech.com/hs-fs/hub/54495/file-17747906-pdf/docs/specs/cch-01u-corning.pdf'},{key:'pon-splitter-1x32',brand:'Ciena / Generic',model:'1×32 Passive PON Optical Splitter (SC/APC, 1U)',u:1,source:'https://www.itu.int/rec/T-REC-G.9807.1'},{key:'fap-ose-4u',brand:'Corning / Generic',model:'4U MPOE Fiber Entrance Panel / Optical Splice Enclosure (48-LC)',u:4,source:'https://www.corning.com/optical-communications/worldwide/en/home/products/fiber-optic-hardware.html'},{key:'fhd-1u-4cas',brand:'Generic',model:'1U fibre enclosure · 4 × MPO-12 cassettes (24 LC duplex)',u:1},{key:'mpo-2u-adapter',brand:'Generic',model:'2U MPO adapter enclosure (24 × MPO-12)',u:2},{key:'cat6a-24-stp',brand:'Generic',model:'24-port Cat6A shielded keystone panel',u:1},{key:'cat6-48-utp',brand:'Generic',model:'48-port Cat6 keystone panel',u:2},{key:'cat6-24-fixed',brand:'Generic',model:'24-port Cat6 fixed punch-down panel (110 IDC rear)',u:1},{key:'hcm-1u',brand:'Panduit',model:'NetManager NM1 1RU horizontal cable manager (front + rear finger duct)',u:1},{key:'hcm-2u',brand:'Panduit',model:'NetManager NM2 2RU horizontal cable manager (front + rear finger duct)',u:2},{key:'vcm-6in',brand:'Panduit',model:'PatchRunner 2 · 6 in. dual-sided vertical cable manager (0U)',u:0},{key:'vcm-10in',brand:'Panduit',model:'PatchRunner 2 · 10 in. dual-sided vertical cable manager (0U)',u:0},{key:'blank-1u-toolless',brand:'APC',model:'AR8136BLK 1U tool-less blanking panel',u:1},{key:'blank-2u-toolless',brand:'APC',model:'2U tool-less blanking (2 × AR8136BLK)',u:2},{key:'shelf-1u-cantilever',brand:'Tripp Lite',model:'SRSHELF2P1U 1U vented cantilever shelf (18.1 kg, 305 mm)',u:1}],
 workstation:[{key:'precision-5680',brand:'Dell',model:'Precision 5680 Laptop'},{key:'optiplex-7010t',brand:'Dell',model:'OptiPlex 7010 Tower'},{key:'g5-bullet',brand:'Ubiquiti',model:'UniFi Protect G5 Bullet camera (PoE)',u:0,source:'https://techspecs.ui.com/unifi/physical-security/uvc-g5-bullet'},{key:'g5-dome',brand:'Ubiquiti',model:'UniFi Protect G5 Dome camera (PoE)',u:0,source:'https://techspecs.ui.com/unifi/physical-security/uvc-g5-dome'}],
 ap:[{key:'cw9166i',brand:'Cisco',model:'Catalyst CW9166I Wi-Fi 6E AP'},{key:'ap-635',brand:'HPE Aruba',model:'AP-635 Wi-Fi 6E AP'},{key:'u6-pro',brand:'Ubiquiti',model:'UniFi U6 Pro Wi-Fi 6 AP',source:'https://techspecs.ui.com/unifi/wifi/u6-pro'},{key:'fap-231f',brand:'Fortinet',model:'FortiAP 231F Wi-Fi 6 AP',source:'https://www.fortinet.com/content/dam/fortinet/assets/data-sheets/fortiap-series.pdf'},{key:'u7-pro',brand:'Ubiquiti',model:'UniFi U7 Pro · Wi-Fi 7 tri-band, 2.5G PoE+',u:0,source:'https://techspecs.ui.com/unifi/wifi/u7-pro'},{key:'u7-pro-max',brand:'Ubiquiti',model:'UniFi U7 Pro Max · Wi-Fi 7 tri-band, 2.5G PoE+',u:0,source:'https://techspecs.ui.com/unifi/wifi/u7-pro-max'},{key:'u7-pro-wall',brand:'Ubiquiti',model:'UniFi U7 Pro Wall · Wi-Fi 7 wall AP',u:0,source:'https://techspecs.ui.com/unifi/wifi/u7-pro-wall'},{key:'u7-outdoor',brand:'Ubiquiti',model:'UniFi U7 Outdoor · Wi-Fi 7 IPX6',u:0,source:'https://techspecs.ui.com/unifi/wifi/u7-outdoor'}],
 phone:[{key:'cp-8841',brand:'Cisco',model:'IP Phone 8841'}],
 power:[
  {key:'pdu-0u-ap8868',brand:'APC',model:'AP8868 Metered Rack PDU 2G · ZeroU · 36 × C13 + 6 × C19 (10 kVA 208 V, CS8365)',u:0,source:'https://www.se.com/us/en/product/AP8868/'},
  {key:'pdu-1u-c13c19',brand:'Rack PDU',model:'Metered rack PDU · 24 × C13 + 6 × C19 (A/B feed)',u:1,source:'https://www.apc.com/us/en/product-range/61799-rack-power-distribution-units-pdu/'},
  {key:'pdu-1u-nema',brand:'Rack PDU',model:'Basic PDU · 8 × NEMA 5-15R + 2 × L6-30R',u:1,source:'https://www.tripplite.com/products/pdu'},
  {key:'orv3-power-shelf',brand:'OCP',model:'Open Rack V3 power shelf (48 V)',u:1,mount:'orv3',meta:true,source:'https://www.opencompute.org/wiki/Open_Rack/SpecsAndDesigns'},
  {key:'orv3-bbu-shelf',brand:'OCP',model:'Open Rack V3 battery backup (BBU) shelf',u:1,mount:'orv3',meta:true,source:'https://www.opencompute.org/documents/open-rack-v3-bbu-module-spec-1-4-pdf'},{key:'gb300-power-shelf',brand:'ORv3 HPR',model:'33 kW power shelf · 6 × 5.5 kW (NVL72)',u:1,mount:'orv3',meta:true,source:'https://www.opencompute.org/wiki/Open_Rack/SpecsAndDesigns'}],
};
const PREFERRED=new Set<string>(['c8300-2n2s-4t2x','r760','orv3-power-shelf']);
// Classic enterprise models first so defaults stay Cisco; Meta/OCP gear follows in its own tray category.
for(const k of Object.keys(applianceModels) as ApplianceKind[])applianceModels[k].sort((a,b)=>Number(Boolean(a.meta))-Number(Boolean(b.meta))||(PREFERRED.has(b.key)?1:0)-(PREFERRED.has(a.key)?1:0));

/** Mount standard of a model (19-inch with ORv3 adapter when not stated). */
export const modelMount=(kind:ApplianceKind,key?:ApplianceModel):MountStandard=>applianceModels[kind]?.find(m=>m.key===key)?.mount??'eia19-adapter';
/** Source URL for a model (public spec/datasheet/post). */
export const modelSource=(kind:ApplianceKind,key?:ApplianceModel)=>applianceModels[kind]?.find(m=>m.key===key)?.source;
export const modelUnits=(kind:ApplianceKind,key?:ApplianceModel):number|undefined=>applianceModels[kind]?.find(m=>m.key===key)?.u;
export const isApplianceModel=(kind:ApplianceKind,v:unknown):v is ApplianceModel=>typeof v==='string'&&Boolean(applianceModels[kind]?.some(x=>x.key===v));

export const realHardwareModels:Record<ApplianceKind,{brand:string;model:string;source?:string}>={
 switch:{brand:'Cisco',model:'Catalyst C9300-48P / Nexus 93180YC-FX3',source:'https://www.cisco.com/c/en/us/td/docs/dcn/hw/nx-os/nexus9000/93180yc-fx3/cisco-nexus-93180yc-fx3-nx-os-mode-switch-hardware-installation-guide/m_overview1.html'},
 router:{brand:'Cisco',model:'Catalyst C8300-2N2S-4T2X',source:'https://www.cisco.com/c/en/us/products/collateral/routers/catalyst-8300-series-edge-platforms/datasheet-c78-744088.html'},
 server:{brand:'Dell',model:'PowerEdge R760 (2U)',source:'https://www.delltechnologies.com/asset/es-es/products/servers/technical-support/poweredge-r760-technical-guide.pdf'},
 firewall:{brand:'Cisco',model:'Secure Firewall FPR-1140',source:'https://www.cisco.com/c/en/us/products/security/firewalls/index.html'},
 patch:{brand:'Corning',model:'LANscape CCH-01U 24-LC'},
 workstation:{brand:'Dell',model:'Precision 5680 Laptop'},
 ap:{brand:'Cisco',model:'Catalyst CW9166I'},
 phone:{brand:'Cisco',model:'IP Phone 8841'},
 power:{brand:'OCP',model:'Open Rack V3 power shelf (48 V)',source:'https://www.opencompute.org/wiki/Open_Rack/SpecsAndDesigns'},
};

export function deviceModelLabel(d:{kind:ApplianceKind;reference?:Reference;modelKey?:ApplianceModel}):string{
 if(d.reference)return `${references[d.reference].brand} ${references[d.reference].model}`;
 const m=applianceModels[d.kind].find(x=>x.key===d.modelKey);
 if(m)return `${m.brand} ${m.model}`;
 const fallback=realHardwareModels[d.kind];return `${fallback.brand} ${fallback.model}`;
}

const LEGACY_SLOTS=new Set(['Cu1','Cu2','Cu3','Cu4','Fo1','Fo2']);
export function realPortName(d:{kind:ApplianceKind;reference?:Reference;modelKey?:ApplianceModel},port:string):string{
 if(port==='Mgmt0'&&(d.kind==='switch'||d.kind==='router'||d.kind==='firewall'))return mgmtCliName(d);
 // v38: the faceplate label (front/rear jack or service socket) is the one source for every kind — map, inspector, tooltips and
 // CLI agree (src/portNames.ts). The legacy per-kind maps below only apply when a model has no jack for the slot.
 {const f=faceLabel(d as Device,port);if(f)return d.kind==='switch'||d.kind==='router'||d.kind==='firewall'?f.replace(/^Gi(?=\d)/,'GigabitEthernet').replace(/^Te(?=\d)/,'TenGigabitEthernet'):f;}
 void usesPanelPorts;void LEGACY_SLOTS;
 if(d.kind==='switch'){
  if(d.modelKey==='c9300-48p')return port.startsWith('Cu')?`GigabitEthernet1/0/${Number(port.slice(2))}`:port==='Fo1'?'SFP+ uplink cage 1 · C9300-NM-8X1':port==='Fo2'?'SFP+ uplink cage 2 · C9300-NM-8X1':genericPortName(port);
  if(d.reference==='qfx5120-48y'){
   const maps:Record<string,string>={Cu1:'SFP28 front-panel port 1',Cu2:'SFP28 front-panel port 2',Cu3:'SFP28 front-panel port 3',Cu4:'SFP28 front-panel port 4',Fo1:'QSFP28 uplink cage 1',Fo2:'QSFP28 uplink cage 2'};return maps[port]??genericPortName(port);
  }
  if(d.reference==='cx-8325-jl625a'){
   const maps:Record<string,string>={Cu1:'SFP28 front-panel port 1',Cu2:'SFP28 front-panel port 2',Cu3:'SFP28 front-panel port 3',Cu4:'SFP28 front-panel port 4',Fo1:'QSFP28 uplink cage 1',Fo2:'QSFP28 uplink cage 2'};return maps[port]??genericPortName(port);
  }
  if(d.reference==='nexus-93180yc-fx3'){
   const maps:Record<string,string>={Cu1:'SFP28 front-panel port 1',Cu2:'SFP28 front-panel port 2',Cu3:'SFP28 front-panel port 3',Cu4:'SFP28 front-panel port 4',Fo1:'QSFP28 uplink cage 1 (front-panel port 49)',Fo2:'QSFP28 uplink cage 2 (front-panel port 50)'};return maps[port]??genericPortName(port);
  }
  const map:Record<string,string>={Cu1:'GigabitEthernet1/0/1',Cu2:'GigabitEthernet1/0/2',Cu3:'GigabitEthernet1/0/3',Cu4:'GigabitEthernet1/0/4',Fo1:'TenGigabitEthernet1/1/1',Fo2:'TenGigabitEthernet1/1/2'};
  return map[port]??genericPortName(port);
 }
 if(d.kind==='router'){
  const map:Record<string,string>=d.modelKey==='c8300-2n2s-4t2x'?{Cu1:'GigabitEthernet0/0/0',Cu2:'GigabitEthernet0/0/1',Fo1:'TenGigabitEthernet0/0/4',Fo2:'TenGigabitEthernet0/0/5'}:{Cu1:'GigabitEthernet0/0/0',Cu2:'GigabitEthernet0/0/1',Fo1:'TenGigabitEthernet0/0/4',Fo2:'TenGigabitEthernet0/0/5'};
  return map[port]??genericPortName(port);
 }
 if(d.kind==='server'){
  const map:Record<string,string>={Cu1:'eno1',Cu2:'eno2',Fo1:'ens1f0'};
  return map[port]??genericPortName(port);
 }
 if(d.kind==='firewall'){
  const map:Record<string,string>={Cu1:'Ethernet1/1',Cu2:'Ethernet1/2',Fo1:'Ethernet1/9'};
  return map[port]??genericPortName(port);
 }
 if(d.kind==='patch'){
  // Panel adapters are numbered 01–24; Fo1/Fo2 are the first through-run pair.
  const n=Number(port.slice(2));return Number.isInteger(n)&&n>0?`LC ${String(n).padStart(2,'0')}`:genericPortName(port);
 }
 return port==='Cu1'?'eth0':port;
}

export function physicalPortNames(d:{kind:ApplianceKind;reference?:Reference;modelKey?:ApplianceModel}):string[]{
 if(usesPanelPorts(d))return panelSpec(d).jacks.filter(j=>j.type!=='usb'&&j.type!=='blank'&&j.conn!=='management').map(j=>j.label);
 if(d.kind==='switch'){
  if(d.reference==='nexus-93180yc-fx3')return [...Array.from({length:48},(_,i)=>`Ethernet1/${i+1}`),...Array.from({length:6},(_,i)=>`Ethernet1/${i+49}`)];
  if(d.reference==='qfx5120-48y')return [...Array.from({length:48},(_,i)=>`xe-0/0/${i}`),...Array.from({length:8},(_,i)=>`et-0/0/${i+48}`)];
  if(d.reference==='cx-8325-jl625a')return [...Array.from({length:48},(_,i)=>`1/1/${i+1}`),...Array.from({length:8},(_,i)=>`1/1/${i+49}`)];
  return [...Array.from({length:48},(_,i)=>`GigabitEthernet1/0/${i+1}`),...Array.from({length:4},(_,i)=>`TenGigabitEthernet1/1/${i+1}`)];
 }
 return portsForDevice(d.kind).map(p=>realPortName(d,p));
}

function portsForDevice(kind:ApplianceKind):string[]{
 return kind==='switch'?['Cu1','Cu2','Cu3','Cu4','Fo1','Fo2']:
 kind==='router'?['Cu1','Cu2','Fo1','Fo2']:
 kind==='server'?['Cu1','Cu2','Fo1']:
 kind==='firewall'?['Cu1','Cu2','Fo1']:
 kind==='patch'?['Fo1','Fo2']:kind==='power'?[]:['Cu1'];
}

export function shortPortTag(d:{kind:ApplianceKind;reference?:Reference;modelKey?:ApplianceModel},port:string):string{
 const full=realPortName(d,port);
 return full.replace('xe-0/0/','xe0/').replace('et-0/0/','et0/').replace('Gi1/0/','G1/').replace('Te1/1/','T1/').replace('Gi0/0/','G0/').replace('Te0/0/','T0/').replace('LC-0','LC');
}

export type InternalPartInfo={id:string;label:string;role:string};

export function internalAssemblies(kind:ApplianceKind):InternalPartInfo[]{
 if(kind==='power')return [
  {id:'Top Cover',label:'Shelf Cover',role:'Steel shelf enclosure over the PSU or battery bays.'},
  {id:'Busbar Clip',label:'Rear 48 V Busbar Connector',role:'Blind-mates to the ORv3 rear busbar that powers every sled in the rack.'},
  {id:'Shelf Manager',label:'Shelf Controller',role:'Reports PSU/BBU state over RS-485 Modbus to the rack manager.'},
 ];
 if(kind==='switch')return [
  {id:'Top Cover',label:'Service Lid & EMI Baffle',role:'Stamped steel top cover with tool-less latch and airflow channel seal.'},
  {id:'ASIC Complex',label:'Packet Switching ASIC & Heatsink',role:'High-radix forwarding silicon under an anodized finned heatsink; performs wire-rate L2/L3 lookups and 802.1Q tagging.'},
  {id:'Control Plane',label:'Control-Plane CPU, ECC DRAM & M.2 Flash',role:'Runs NOS control protocols (LLDP, LACP, STP, CLI) and stores boot images.'},
  {id:'Power Bus',label:'Redundant Power Backplane & Busbars',role:'Combines hot-swap PSU 1 & PSU 2 12V rails so removing one supply never drops forwarding.'},
 ];
 if(kind==='server')return [
  {id:'Top Cover',label:'2U Latch Cover & Air Shroud',role:'Directs high-static-pressure airflow from the 6-fan wall across both Xeon heatsinks and DDR5 channels.'},
  {id:'Dual CPUs',label:'CPU 1 & CPU 2 Sockets (Dual Xeon)',role:'Dual-socket compute complex with multi-heatpipe finned towers.'},
  {id:'DDR5 DIMMs',label:'16× DDR5 ECC RDIMM Banks',role:'Balanced memory channels flanking both processor sockets.'},
  {id:'OCP & Risers',label:'OCP 3.0 x16 Mezzanine NIC & PCIe Gen5 Risers',role:'Provides ens1f0 SFP28 25GbE fiber connectivity, LOM eno1/eno2, and expansion slots.'},
 ];
 if(kind==='router')return [
  {id:'Top Cover',label:'2RU Chassis Cover',role:'Protects internal WAN forwarding complex and modular NIM/SM bays.'},
  {id:'QFP & CPU',label:'12-Core x86 / QFP Forwarding Complex',role:'Handles line-rate IPv4/IPv6 forwarding, NAT, QoS, and hardware IPsec encryption.'},
  {id:'NIM & SM Bays',label:'2× NIM + 2× Service Module Carriers',role:'Modular WAN/LAN expansion bays alongside embedded Gi0/0/0–1 and Te0/0/4–5 ports.'},
  {id:'DRAM & M.2',label:'ECC DRAM & M.2 NVMe Storage',role:'Holds routing tables (FIB/RIB), packet buffers, and telemetry logs.'},
 ];
 if(kind==='firewall')return [
  {id:'Top Cover',label:'1U Security Enclosure Lid',role:'Tamper-evident top cover and directed cooling plenum.'},
  {id:'Crypto NPU',label:'NGFW Flow & TLS/IPsec Crypto Processor',role:'Hardware-accelerated stateful inspection, IPS signature matching, and tunnel offload.'},
  {id:'Mgmt Complex',label:'Policy CPU, DRAM & Log SSD',role:'Compiles security rules, manages sessions, and buffers event telemetry.'},
 ];
 if(kind==='ap')return [
  {id:'Top Cover',label:'Radome & Antenna Array',role:'Plastic radome over internal tri-band (2.4/5/6 GHz) antenna elements.'},
  {id:'Radio Board',label:'Wi-Fi 6E Radio & SoC Board',role:'Radio chains and CPU; radios are not simulated in this lab.'},
  {id:'Mount',label:'Ceiling Bracket & PoE Ethernet Port',role:'T-bar/ceiling mount; the single mGig port takes PoE power and data.'},
 ];
 if(kind==='phone')return [
  {id:'Top Cover',label:'Display, Keypad & Handset',role:'User-facing display, keys and corded handset.'},
  {id:'Switch Board',label:'Internal 2-port Ethernet Switch',role:'Bridges the SW network port to the PC passthrough port; voice VLAN tagging is taught as access VLAN here.'},
 ];
 if(kind==='patch')return [
  {id:'Sliding Lid',label:'Smoked Tray Cover',role:'Slides forward for technician access to LC fiber cassettes and splice trays.'},
  {id:'LC Cassettes',label:'Dual 12-Fiber LC Duplex Adapter Modules',role:'Precision zirconia ceramic alignment sleeves coupling front jumpers to trunk fibers.'},
  {id:'Splice Tray',label:'Bend-Radius Spools & Fusion Splice Tray',role:'Maintains >=30 mm minimum optical bend radius to prevent macro-bend attenuation.'},
 ];
 return [
  {id:'Display & Deck',label:'Aluminum Palmrest & IPS Display Assembly',role:'Machined enclosure housing keyboard, trackpad, and high-DPI field terminal screen.'},
  {id:'Vapor Chamber',label:'CPU/GPU Die & Dual-Fan Copper Vapor Chamber',role:'Transfers heat from processor package to side fin stacks.'},
  {id:'Memory & NVMe',label:'DDR5 SO-DIMMs, M.2 2280 NVMe & Battery Pack',role:'Field-replaceable memory, solid-state storage, and 86 Wh Li-ion cell array.'},
 ];
}

/** Sub-interface name of one breakout leg on a head port, in the platform's own naming
    (NX-OS Ethernet1/49/2, EOS Ethernet29/2, FBOSS eth1/29/2, Junos et-0/0/48:1, IOS-XE HundredGigE1/0/49/2 — IOS-XE form simplified). */
/** Leg name of a breakout lane as each NOS prints it:
    FBOSS eth1/29/1→/2…; EOS Ethernet29/1→Ethernet29/2…; NX-OS Ethernet1/49→Ethernet1/49/1…; Junos et-0/0/48→et-0/0/48:0…
    (xe- for 10G legs); Cumulus/NVUE swp49→swp49s0…; NVOS (InfiniBand) sw1p1→sw1p1s1…; IOS-XE keeps the parent name
    with a lane suffix (HundredGigE1/0/49/1). Lane is 1-based. */
export function breakoutPortName(d:{kind:ApplianceKind;reference?:Reference;modelKey?:ApplianceModel},port:string,lane:number,legRateG?:number):string{
 const full=realPortName(d,port).split(' · ')[0];
 if(/^Ethernet\d+$/.test(full)&&/^(wedge|minipack|backpack)/.test(String(d.modelKey??'')))return `Ethernet${Number(full.slice(8))+(lane-1)}`;
 if(/^eth\d+\/\d+\/\d+$/.test(full))return full.replace(/\/\d+$/,`/${lane}`);
 if(/^Ethernet\d+\/\d+$/.test(full)&&/arista/i.test(deviceModelLabel(d)))return full.replace(/\/\d+$/,`/${lane}`);
 if(/^Ethernet\d+\/\d+\/1$/.test(full))return full.replace(/\/1$/,`/${lane}`);
 if(/^(et|xe)-\d+\/\d+\/\d+$/.test(full))return `${full.replace(/^(et|xe)-/,(legRateG??25)>=25?'et-':'xe-')}:${lane-1}`;
 if(/^swp\d+$/.test(full))return `${full}s${lane-1}`;
 if(/^sw\d+p\d+$/.test(full))return `${full}s${lane}`;
 return `${full}/${lane}`;
}
