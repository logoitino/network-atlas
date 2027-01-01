/* Physical handling data for every catalog model: weight (kg), depth (mm), rack units and rail/mount kit.
   Sources are the vendor datasheets / hardware-installation guides opened during research (Dec 2026); `a:true`
   marks values that could not be verified and are class estimates. Used by the procedures library for the
   18 kg two-person-lift rule. Fields only fill gaps: a value already in the spec record wins. */
import type {DeviceSpec} from './types.ts';

type P={kg?:number;loaded?:number;empty?:number;d?:number;w?:number;h?:number;ru?:number;rails?:string;note?:string;a?:boolean;src?:string};
const CAT_RAILS='19-in brackets for 2-post (included); 4-post kit optional (C9K-RACK-4PT)';
const NX_RAILS='4-post rack-mount kit (NXK-ACC-KIT-1RU, included); 2-post not supported';
const ARISTA_RAILS='Tool-less 4-post rails (included); 2-post kit optional';
const JNPR_RAILS='Front 2-post brackets (included); adjustable 4-post kit EX-4PST-RMK optional';
const ARUBA_RAILS='X414 4-post universal kit or X472 2-post kit';
const UI_RACK='Rack ears for 2-post/4-post 19-in racks (included)';
const SRV_RAILS='Sliding rails (tool-less, 4-post, square/round holes) or static rails for 2-post; cable-management arm optional';
const ORV3='Open Rack V3 sled/shelf — slides onto the rack ledges, no rails';
const DESK='Desktop / wall mount';

export const PHYSICAL:Record<string,P>={
 // Cisco Catalyst
 'c9300-48p':{kg:7.59,d:409,ru:1,rails:CAT_RAILS},
 'c9300x-48hx':{kg:6.62,d:483,ru:1,rails:CAT_RAILS},
 'c9200l-24p-4x':{kg:4.71,d:288,ru:1,rails:CAT_RAILS+' (C9200L)',a:true,note:'Weight from reseller listing of the datasheet value; depth from Cisco datasheet.'},
 'c9200-48p':{kg:5.0,d:350,ru:1,rails:CAT_RAILS,a:true},
 'c9500-48y4c':{kg:9.96,d:457,ru:1,rails:'4-post extension rails and brackets (C9500-ACC-KIT-19I)',a:true,note:'Weight/depth from reseller copies of Cisco data; verify against the C9500 hardware installation guide.'},
 'c9407r':{kg:28.58,empty:28.58,loaded:75,d:414,ru:10,rails:'19-in brackets with optional shelf brackets (2-post or 4-post); NEBS mount front-to-back',note:'28.58 kg is chassis with fan tray (Cisco HIG). Each C9400-PWR-3200AC adds 3.0 kg; line cards ≈ 4.5–5.2 kg; a populated chassis is ≈ 70–80 kg (approx) — always a two-person (or lift) job.'},
 'c8300-2n2s-4t2x':{kg:18.1,d:470,ru:2,rails:'19-in front brackets + adjustable-depth rear slider brackets (4-post); flush or recessed mount',note:'18.1 kg (40 lb) with 2 AC PSUs and fan tray (Cisco datasheet).'},
 'fpr-1140':{kg:3.6,d:269,ru:1,rails:'2-post mounting brackets included'},
 // Nexus
 'nexus-93180yc-fx3':{kg:12.4,empty:9.52,d:496,ru:1,rails:NX_RAILS,note:'9.52 kg without PSUs/fans + 2 × 1.1 kg PSUs + 4 fan trays (Cisco datasheet).'},
 'nexus-9336c-fx2':{kg:11.2,empty:8.5,d:623,ru:1,rails:NX_RAILS,note:'8.5 kg without PSUs/fans (Cisco datasheet); ≈ 11 kg as shipped (approx).'},
 'nexus-9508':{kg:68.2,empty:68.2,loaded:150,d:807,ru:13,rails:'Chassis rack-mount kit with bottom support rails (4-post); mechanical lift recommended',note:'68.2 kg chassis (Cisco N9500 datasheet). Line cards ≈ 5.5–6.8 kg, fabric modules 2.6–5.2 kg, supervisors 2.2–2.7 kg, PSUs 2.8–4.5 kg; fully loaded ≈ 150 kg (approx).'},
 'n9k-x9736c-fx':{kg:6.5,a:true},'n9k-x97160yc-ex':{kg:6.8,a:true},'n9k-x9732c-ex':{kg:5.5},'n9k-x9716d-gx':{kg:6.8,a:true},
 'n9k-sup-b-plus':{kg:2.39},'n9k-sup-a-plus':{kg:2.2},'n9k-c9508-fm-e2':{kg:3.7,a:true},'n9k-c9508-lc-blank':{kg:1.0,a:true},'n9k-sup-blank':{kg:0.5,a:true},
 // Juniper
 'ex4300-48p':{kg:8.4,empty:5.9,d:417,ru:1,rails:JNPR_RAILS,note:'5.9 kg bare; 7.3 kg with one PSU and two fans; ≈ 8.4 kg with two PSUs (Juniper datasheet).'},
 'ex2300-48p':{kg:5.02,d:310,ru:1,rails:JNPR_RAILS},
 'ex4400-48p':{kg:7.5,d:430,ru:1,rails:JNPR_RAILS,a:true},
 'qfx5120-48y':{kg:10.75,d:520,ru:1,rails:'4-post rack-mount kit (included)'},
 'mx204':{kg:10.3,empty:7.71,d:470,ru:1,rails:'Front + movable rear mounting brackets (4-post, adjustable depth) or 2-post',note:'10.3 kg fully loaded (Juniper HW guide); depth 470 mm (519 mm with FRU handles).'},
 // Aruba
 'cx6300m-48p':{kg:5.72,d:385,ru:1,rails:ARUBA_RAILS},
 'cx6100-48g':{kg:5.02,d:305,ru:1,rails:ARUBA_RAILS},
 'cx-8325-jl625a':{kg:10,d:536,ru:1,rails:ARUBA_RAILS},
 'ap-635':{kg:1.3,d:220,w:220,h:51,ru:0,rails:'Ceiling T-bar / wall mount bracket'},
 // Fortinet / Palo Alto / Meraki
 'fortigate-100f':{kg:3.43,d:254,ru:1,rails:'Rack ears included (2-post)'},
 'fs-148f-poe':{kg:4.68,d:310,ru:1,rails:'Rack ears included (2-post)'},
 'fap-231f':{kg:0.543,d:153.2,w:153.2,h:53,ru:0,rails:'Ceiling / T-rail / wall kit',a:true},
 'pa-3220':{kg:13.2,d:521,ru:2,rails:'2-post/4-post front or mid-mount brackets (included); 4-post rail kit optional',note:'PA-3220 is a 2RU appliance (3.5 in H × 20.53 in D × 17.34 in W per the PA-3200 datasheet).'},
 'mx68':{kg:1.12,d:178,w:284,h:27,ru:0,rails:DESK},
 'ms120-48lp':{kg:5.76,d:340,ru:1,rails:'Rack ears included (2-post)',a:true},
 // Arista
 'arista-7050cx3-32s':{kg:9.1,d:406,ru:1,rails:ARISTA_RAILS},
 'arista-7280sr3-48yc8':{kg:9.18,d:467,ru:1,rails:ARISTA_RAILS},
 'arista-7368x4':{kg:38.6,empty:13.6,loaded:38.6,d:559,ru:4,rails:ARISTA_RAILS,note:'13.6 kg chassis only; 38.6 kg fully configured (Arista datasheet).'},
 'arista-7060x6-64pe':{kg:20.86,d:607,ru:2,rails:ARISTA_RAILS},
 'arista-7050dx4-32s':{kg:11.1,d:506,ru:1,rails:ARISTA_RAILS},
 'arista-7050cx4-24d8':{kg:10.4,d:475,ru:1,rails:ARISTA_RAILS,a:true},
 'arista-7280cr3a-32d4':{kg:12,d:558,ru:1,rails:ARISTA_RAILS,a:true,note:'Depth from reseller data; weight is a 1RU Jericho2C+ class estimate.'},
 'arista-7804r4':{kg:74,empty:74,loaded:203,d:940,ru:10,rails:'Chassis shelf / support rails (4-post); mechanical lift required',note:'74 kg chassis only; 203 kg full system (Arista 7800R4 datasheet).'},
 'arista-7800r4-36pe':{kg:15,a:true},'arista-7800r4-36d':{kg:15,a:true},'arista-7800r4-sup':{kg:4,a:true},'arista-7808r4-fm':{kg:10,a:true},'7800-lc-blank':{kg:1.5,a:true},'7800-sup-blank':{kg:0.5,a:true},
 'arista-720xp-48zc2':{kg:7.0,d:375,ru:1,rails:'4-post kit KIT-7010-4POST / 2-post 23-in kit'},
 'arista-722xpm-48zy8':{kg:7.5,d:400,ru:1,rails:'4-post / 2-post kits',a:true},
 'arista-710p-16p':{kg:2.27,d:248,ru:1,rails:'Half-width 1U; rack tray (two side by side), desk or wall mount'},
 // NVIDIA
 'sn5600':{kg:23.5,d:745,ru:2,rails:'Tool-less rail kit (4-post)',note:'Depth 720–745 mm depending on fan levers.'},
 'q3400':{kg:60,d:850,ru:4,rails:'19-in rail kit (standard depth)',note:'60 kg with 8 PSUs (NVIDIA Quantum-X800 datasheet).'},
 'gb300-compute-tray':{kg:35,d:900,ru:1,rails:ORV3,a:true,note:'NVIDIA has not published tray weight; estimate. A full GB300/GB200 NVL72 rack weighs ≈ 1,360 kg (3,000 lb) — floor loading must be checked.'},
 'gb300-nvswitch-tray':{kg:20,d:900,ru:1,rails:ORV3,a:true},
 'gb300-power-shelf':{kg:35,empty:12,d:840,ru:1,rails:ORV3,note:'ORv3 HPR power shelf: 12 kg empty, ≤ 35 kg with 6 × 5.5 kW PSUs (3.3 kg each).',src:'Eaton ORv3 HPR power shelf data'},
 'orv3-power-shelf':{kg:25,d:840,ru:1,rails:ORV3,a:true},
 'orv3-bbu-shelf':{kg:32.4,empty:9.6,d:840,ru:1,rails:ORV3,note:'9.6 kg empty, 32.4 kg fully populated (ORv3 HPR BBU shelf data).'},
 // Meta / OCP
 'wedge100s-32x':{kg:8.8,d:507,ru:1,rails:'Front + rear post brackets (4-post)',a:true},
 'wedge400':{kg:16,d:509,ru:2,rails:'Front + rear post brackets (4-post)',a:true,note:'Estimate (the 1RU AS9516-32D variant is 11.35 kg).'},
 'minipack':{kg:55,d:755,ru:4,rails:'L-shaped rack rails (ordered separately)',note:'55 kg fully loaded (Minipack/AS8000 install guide).'},
 'minipack2':{kg:55,d:755,ru:4,rails:'L-shaped rack rails',a:true},
 'backpack':{kg:90,d:760,ru:8,rails:'Chassis rails; mechanical lift',a:true},
 'yosemite-v3':{kg:20,d:760,ru:4,rails:ORV3,a:true},
 'tioga-pass':{kg:15,d:865,ru:2,rails:ORV3,a:true},
 'grand-teton':{kg:160,d:1000,ru:8,rails:ORV3+'; mechanical lift required',a:true,note:'≈ 160 kg (350 lb) system weight reported for the platform; service the GPU tray in place.'},
 'bryce-canyon':{kg:115,d:1000,ru:4,rails:ORV3+'; remove drives before lifting',a:true},
 // servers / endpoints
 'r760':{kg:36.1,empty:25.1,d:772,ru:2,rails:SRV_RAILS,note:'36.1 kg fully populated; 25.1 kg without drives and PSUs (Dell R760 technical guide).'},
 'r660':{kg:22.51,empty:18.5,d:823,ru:1,rails:SRV_RAILS},
 'dl380-g11':{kg:33,empty:16,d:727,ru:2,rails:'HPE Easy Install sliding rails (tool-less) or 2-post kit',note:'16–33 kg depending on drives/PSUs (HPE QuickSpecs).'},
 'precision-5680':{kg:1.905,d:240,w:354,h:26,ru:0,rails:'Laptop'},
 'optiplex-7010t':{kg:5.93,d:301,w:169,h:367,ru:0,rails:'Tower (floor/desk)',a:true},
 'cp-8841':{kg:1.17,d:40,w:257,h:229,ru:0,rails:'Desk stand / wall mount kit'},
 // home / SMB
 'archer-ax55':{kg:0.55,d:135,w:260,h:39,ru:0,rails:DESK,a:true},
 'nokia-g-010g-p':{kg:0.109,d:82,w:105,h:37,ru:0,rails:DESK},
 'udm-pro':{kg:3.9,d:286,ru:1,rails:UI_RACK},
 'udm-pro-max':{kg:4.7,d:286,ru:1,rails:UI_RACK},
 'usw-pro-24-poe':{kg:4.3,d:285,ru:1,rails:UI_RACK},
 'usw-pro-max-24-poe':{kg:5.1,d:325,ru:1,rails:UI_RACK},'usw-pro-max-48-poe':{kg:6.2,d:400,ru:1,rails:UI_RACK},'usw-enterprise-24-poe':{kg:5.1,d:325,ru:1,rails:UI_RACK},'usw-pro-aggregation':{kg:4.6,d:325,ru:1,rails:UI_RACK},
 'usw-flex-2.5g-8-poe':{kg:0.567,d:99,w:213,h:34,ru:0,rails:DESK},'usw-lite-8-poe':{kg:0.295,d:164,w:100,h:32,ru:0,rails:DESK},'usw-lite-16-poe':{kg:1.2,d:185,w:192,h:44,ru:0,rails:'Desktop/wall; optional 1U rack mount'},
 'u6-pro':{kg:0.58,d:197,w:197,h:35,ru:0,rails:'Ceiling / wall (Pro mount)'},
 'u7-pro':{kg:0.68,d:206,w:206,h:46,ru:0,rails:'Ceiling / wall (Pro mount)'},'u7-pro-max':{kg:0.68,d:206,w:206,h:46,ru:0,rails:'Ceiling / wall (Pro mount)'},'u7-pro-wall':{kg:0.58,d:36,w:150,h:103,ru:0,rails:'Wall mount'},'u7-outdoor':{kg:1.2,d:55,w:170,h:208,ru:0,rails:'Wall / pole mount'},
 'unvr':{kg:5.1,d:285,ru:1,rails:UI_RACK,a:true},'unvr-pro':{kg:9.2,d:400,ru:2,rails:UI_RACK,a:true,note:'9.2 kg without drives (Ubiquiti); add ≈ 0.7 kg per 3.5″ HDD (7 bays → ≈ 14 kg loaded).'},
 'g5-bullet':{kg:0.225,d:74,w:76,h:76,ru:0,rails:'Wall / ceiling / pole mount'},'g5-dome':{kg:0.37,d:109,w:109,h:65,ru:0,rails:'Wall / ceiling mount'},
 'ucg-ultra':{rails:DESK},'ucg-max':{rails:DESK},'cw9166i':{rails:'Ceiling grid / T-bar or wall bracket (AIR-AP-BRACKET-1/-2)'},
 'udr7':{kg:1.1,d:110,w:110,h:184,ru:0,rails:DESK},'ux7':{kg:0.443,d:117,w:117,h:43,ru:0,rails:DESK},
 // passive / infrastructure
 'cch-01u':{kg:3,d:400,ru:1,rails:'19-in or 23-in brackets (included)',a:true},
 'fhd-1u-4cas':{kg:3.5,d:400,ru:1,rails:'19-in brackets',a:true},'mpo-2u-adapter':{kg:4,d:300,ru:2,rails:'19-in brackets',a:true},
 'cat6a-24-stp':{kg:1.2,d:110,ru:1,rails:'19-in brackets',a:true},'cat6-48-utp':{kg:1.8,d:110,ru:2,rails:'19-in brackets',a:true},'hcm-1u':{kg:0.8,d:333,ru:1,rails:'19-in brackets',a:true},'hcm-2u':{kg:1.3,d:333,h:89,w:483,ru:2,rails:'19-in brackets',a:true,src:'Panduit NM2: 3.5 × 19.0 × 13.1 in.'},'cat6-24-fixed':{kg:1.0,d:90,ru:1,rails:'19-in brackets',a:true},'vcm-6in':{kg:13.6,w:152,d:419,ru:0,rails:'bolts between rack frames (0U)',a:true},'vcm-10in':{kg:18.1,w:254,d:419,ru:0,rails:'bolts between rack frames (0U)',a:true},'blank-1u-toolless':{kg:0.2,d:18,ru:1,rails:'tool-less snap-in (square-hole rails)',a:true},'blank-2u-toolless':{kg:0.4,d:18,ru:2,rails:'tool-less snap-in (square-hole rails)',a:true},'shelf-1u-cantilever':{kg:2.7,d:305,ru:1,rails:'2-post front mount (cantilever)',a:true,note:'18.1 kg load capacity',src:'Tripp Lite SRSHELF2P1U'},
 'pdu-1u-c13c19':{kg:7,d:300,ru:1,rails:'19-in brackets (real units of this outlet count are 0U vertical, toolless buttons)',a:true},
 'pdu-0u-ap8868':{kg:8.52,d:51,w:56,h:1829,ru:0,rails:'0U vertical: tool-less mounting buttons into the rack side channel'},
 'pdu-1u-nema':{kg:3.5,d:250,ru:1,rails:'19-in brackets',a:true},
 'opengear-cm8148':{kg:3.5,d:265,ru:1,rails:'Rack ears (2-post)',a:true,src:'Opengear CM8100-10G data sheet: 440 x 265 x 44 mm, 3.5 kg'},
 // Ciena, Ciena PON, OCP fabric & DC-site commercial platforms
 'ciena-8112':{kg:10,d:300,ru:1,rails:'4-post rail kit',a:true,src:'Ciena 8112 data sheet: 441 x 300 x 43.9 mm, AC 10.02 kg / DC 9.89 kg'},
 'ciena-3803-mtl':{kg:0.632,d:279,w:26,h:96,ru:0,rails:'Ciena 0480 canopy chassis slot (zero RU above ORv3 rack)',a:true,src:'Ciena 3803-MTL DCOM data sheet: 96 x 26 x 279 mm, 632 g'},
 'pon-splitter-1x32':{kg:2.4,d:240,ru:1,rails:'19-in brackets',a:true},
 'ciena-rls':{kg:11.8,d:580,ru:4,rails:'19-in / 23-in telco rack brackets (two-person lift)',a:true,src:'Ciena 6500 RLS data sheet (R4 8-slot): 177 x 440 x 580 mm, chassis 11.8 kg'},
 'ciena-waveserver-5':{kg:26,d:594,ru:2,rails:'4-post slide rail kit (two-person lift)',a:true,src:'Ciena Waveserver 5 data sheet: 88 x 444 x 594 mm, 26 kg full-fill'},
 'wedge400c':{kg:16,d:509,ru:2,rails:'Front + rear post brackets (4-post)',a:true},
 'arista-7060dx4-32':{kg:11.5,d:530,ru:1,rails:ARISTA_RAILS,a:true},
 'minipack3':{kg:56,d:760,ru:4,rails:'L-shaped rack rails (mechanical lift required)',a:true},
 'arista-7388x5':{kg:49.4,empty:16.3,loaded:49.4,d:680,ru:4,rails:'4-post heavy chassis rails (mechanical lift required)',note:'DCS-7388 chassis: 36 lbs (16.3 kg) chassis-only; 109 lbs (49.4 kg) fully configured (Arista 7388X5 datasheet).'},
 'arista-7808r3':{kg:325,empty:101,loaded:325,d:940,ru:16,rails:'4-post heavy chassis rails (mechanical lift required)',note:'DCS-7808: 222 lbs (101 kg) chassis-only; 717 lbs (325 kg) full system (Arista 7800R3 datasheet).'},
 'zpe-nodegrid-t48r':{kg:4.9,d:312,ru:1,rails:'Rack ears (2-post / 4-post)',a:true,src:'ZPE R-series data sheet: 443 x 312 x 43 mm, 4.9 kg'},
 'qfx10002-72q':{kg:15.4,d:742,ru:2,rails:'4-post slide rail kit',a:true},
 'mx304':{kg:25.8,d:552,ru:2,rails:'4-post slide rail kit (two-person lift)',a:true},
 'srx1500':{kg:7.4,d:462,ru:1,rails:'4-post rail kit',a:true},
 'asr9902':{kg:21.04,d:483,ru:2,rails:'2-post or 4-post mounting kit (two-person lift)'},
 'asr9001':{kg:19.1,d:457,ru:2,rails:'4-post rail kit (two-person lift)',a:true},
 'c9800-40':{kg:9.8,d:546,ru:1,rails:'4-post slide rail kit',a:true},
 'c9500-32c':{kg:11.7,d:547,ru:1,rails:'4-post slide rail kit',a:true},
 'arista-720xp-48txh':{kg:6.6,d:409,ru:1,rails:ARISTA_RAILS,a:true},
 'arista-7010tx-48':{kg:4.6,d:254,ru:1,rails:ARISTA_RAILS,a:true},
 'arista-7050sx3-48yc8':{kg:8.6,d:406,ru:1,rails:ARISTA_RAILS,a:true},
 'arista-7304x3':{kg:72,d:742,ru:8,rails:'4-post heavy chassis rails (mechanical lift required)',a:true},
 'ptx10008':{kg:155,d:851,ru:13,rails:'4-post heavy chassis rails (mechanical lift required)',a:true},
 'cisco-8808':{kg:195,d:894,ru:16,rails:'4-post heavy chassis rails (mechanical lift required)',a:true},
 'polatis-7000n':{kg:18,d:559,ru:4,rails:'4-post rail kit (two-person lift)',a:true,src:'Polatis 7000n data sheet: 19 in wide, 22 in deep'},
 'fap-ose-4u':{kg:12,d:380,ru:4,rails:'19-in / 23-in brackets',a:true},
 'f5-r2800':{kg:9.07,d:475,ru:1,rails:'F5 4-post rack-mount rail kit included'},
 'cisco-sns-3615':{kg:13.6,d:756,ru:1,rails:'Cisco UCS C220 M5 4-post slide rail kit'},
 'cradlepoint-e3000':{kg:1.98,d:160,ru:1,rails:'19-in rack-mount brackets included'},
 'mikrotik-ccr2004-16g-2s':{kg:2.9,d:210,ru:1,rails:'19-in rack-mount ears included'},
 // modules
 'nim-2t':{kg:0.3,a:true},'nim-4t':{kg:0.3,a:true},'nim-blank':{kg:0.05,a:true},'c9300-nm-8x':{kg:0.5,a:true},'c9300-nm-4g':{kg:0.4,a:true},'c9200-nm-4g':{kg:0.4,a:true},'c9200-nm-blank':{kg:0.1,a:true},'c9300-nm-4m':{kg:0.5,a:true},'c9300-nm-2q':{kg:0.5,a:true},'c9300-nm-2y':{kg:0.4,a:true},'c9300x-nm-8y':{kg:0.5,a:true},'c9300x-nm-8m':{kg:0.5,a:true},'c9300x-nm-2c':{kg:0.5,a:true},'c9300x-nm-4c':{kg:0.6,a:true},'c9200-nm-4x':{kg:0.3,a:true},'c9300-nm-blank':{kg:0.1,a:true},'ex-um-4x4sfp':{kg:0.3,a:true},'ex-um-blank':{kg:0.1,a:true},'ex4400-em-4s':{kg:0.3,a:true},'ex4400-em-4y':{kg:0.3,a:true},'ex4400-em-1c':{kg:0.3,a:true},'ex4400-em-blank':{kg:0.1,a:true},
 'c9400-sup-1':{kg:4.5,a:true},'c9400-sup-1xl':{kg:4.5,a:true},'c9400-sup-1xl-y':{kg:4.5,a:true},'c9400x-sup-2':{kg:4.8,a:true},'c9400-sup-blank':{kg:0.6,a:true},
 'c9400-lc-48u':{kg:5.2,a:true},'c9400-lc-48ux':{kg:5.2,a:true},'c9400-lc-48p':{kg:5.0,a:true},'c9400-lc-48t':{kg:4.5,a:true},'c9400-lc-24xs':{kg:4.5,a:true},'c9400-lc-24s':{kg:4.5,a:true},'c9400-lc-48h':{kg:5.2,a:true},'c9400-lc-48hx':{kg:5.2,a:true},'c9400-lc-48s':{kg:4.6,a:true},'c9400-lc-48xs':{kg:4.6,a:true},'c9400-lc-blank':{kg:0.8,a:true},
};

/** Fill each spec's physical gaps from PHYSICAL (existing spec values win). */
export function applyPhysical(specs:Record<string,DeviceSpec>):void{
 for(const [k,p] of Object.entries(PHYSICAL)){const s=specs[k];if(!s)continue;
  const mark=(f:string)=>{if(p.a&&s.confidence==='datasheet')s.approx=[...new Set([...(s.approx??[]),f])];};
  if(s.weightKg===undefined&&p.kg!==undefined){s.weightKg=p.kg;mark('weightKg');}
  if(s.weightKgLoaded===undefined&&p.loaded!==undefined)s.weightKgLoaded=p.loaded;
  if(s.weightKgEmpty===undefined&&p.empty!==undefined)s.weightKgEmpty=p.empty;
  if(p.ru!==undefined&&s.rackUnits===undefined)s.rackUnits=p.ru;
  if(p.d!==undefined&&!s.dimensionsMm){s.dimensionsMm={w:p.w??(p.ru?(s.rails?.startsWith('Open Rack')||/ORv3|Open Rack/.test(p.rails??'')?537:440):0),d:p.d,h:p.h??(p.ru?Math.round(p.ru*(/Open Rack/.test(p.rails??'')?48:44.45)):0)};mark('dimensionsMm');}
  if(p.rails&&!s.rails)s.rails=p.rails;
  if(p.note&&!s.weightNote)s.weightNote=p.note;
 }
}
/** Two-person lift rule (18 kg) for the procedures library. */
export const TEAM_LIFT_KG=18;
