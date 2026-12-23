/* Device quality rotation (Ian, 2026-12-17): every catalog device belongs to exactly one group; one group is improved
   per day and the list cycles. The group is derived from the date, so a scheduled run needs no saved cursor and two runs
   on the same day pick the same group. Adding a device to src/specs without assigning it here fails tests/device-rotation.test.ts. */

export type DeviceGroup={id:string;title:string;devices:readonly string[]};

/** Day 1 of the cycle, America/Denver. */
export const ROTATION_START='2026-12-18';

export const DEVICE_GROUPS:readonly DeviceGroup[]=[
 {id:'cisco-campus-access',title:'Cisco campus access switches and network modules',devices:['c9300-48p','c9300x-48hx','c9200l-24p-4x','c9200-48p','c9300-nm-8x','c9300-nm-4g','c9300-nm-4m','c9300-nm-2q','c9300-nm-2y','c9300x-nm-8y','c9300x-nm-8m','c9300x-nm-2c','c9300x-nm-4c','c9200-nm-4x','c9200-nm-4g','c9200-nm-blank','c9300-nm-blank']},
 {id:'cisco-catalyst-9400',title:'Cisco Catalyst 9400 chassis, supervisors and line cards',devices:['c9407r','c9400-sup-1','c9400-sup-1xl','c9400-sup-1xl-y','c9400x-sup-2','c9400-sup-blank','c9400-lc-48u','c9400-lc-48ux','c9400-lc-48p','c9400-lc-48t','c9400-lc-24xs','c9400-lc-24s','c9400-lc-48h','c9400-lc-48hx','c9400-lc-48s','c9400-lc-48xs','c9400-lc-blank']},
 {id:'cisco-dc-sp',title:'Cisco Nexus data center and service-provider routers',devices:['nexus-93180yc-fx3','nexus-9336c-fx2','nexus-9508','n9k-x9736c-fx','n9k-x97160yc-ex','n9k-x9732c-ex','n9k-x9716d-gx','n9k-sup-a-plus','n9k-sup-b-plus','n9k-c9508-fm-e2','n9k-c9508-lc-blank','n9k-sup-blank','cisco-8808','asr9902','asr9001']},
 {id:'cisco-edge-wireless',title:'Cisco edge, security, core, wireless, voice and Meraki',devices:['c8300-2n2s-4t2x','nim-2t','nim-4t','nim-blank','fpr-1140','c9500-48y4c','c9500-32c','c9800-40','cw9166i','cp-8841','ms120-48lp','mx68','cradlepoint-e3000','mikrotik-ccr2004-16g-2s']},
 {id:'arista-fixed-dc',title:'Arista fixed data center switches',devices:['arista-7050cx3-32s','arista-7050sx3-48yc8','arista-7280sr3-48yc8','arista-7280cr3a-32d4','arista-7060x6-64pe','arista-7050dx4-32s','arista-7050cx4-24d8','arista-7060dx4-32','arista-7010tx-48']},
 {id:'arista-modular-campus',title:'Arista modular chassis, modules and campus switches',devices:['arista-7804r4','arista-7800r4-36pe','arista-7800r4-36d','arista-7800r4-sup','arista-7808r4-fm','7800-lc-blank','7800-sup-blank','arista-7808r3','arista-7368x4','arista-7388x5','arista-7304x3','arista-720xp-48zc2','arista-720xp-48txh','arista-722xpm-48zy8','arista-710p-16p']},
 {id:'juniper-aruba',title:'Juniper and HPE Aruba switching, routing and wireless',devices:['qfx5120-48y','ex4300-48p','ex2300-48p','ex4400-48p','qfx10002-72q','mx204','mx304','srx1500','ptx10008','cx-8325-jl625a','cx6300m-48p','cx6100-48g','ap-635']},
 {id:'meta-ai-network',title:'OCP and NVIDIA AI network switches',devices:['wedge100s-32x','wedge400','wedge400c','minipack','minipack2','minipack3','backpack','sn5600','q3400','gb300-nvswitch-tray']},
 {id:'ai-compute-power',title:'AI and OCP compute, storage and rack power',devices:['grand-teton','yosemite-v3','tioga-pass','bryce-canyon','gb300-compute-tray','gb300-power-shelf','orv3-power-shelf','orv3-bbu-shelf']},
 {id:'servers-security-endpoints',title:'Enterprise servers, endpoints, Fortinet and Palo Alto',devices:['r760','r660','dl380-g11','precision-5680','optiplex-7010t','fs-148f-poe','fortigate-100f','fap-231f','pa-3220','f5-r2800','cisco-sns-3615']},
 {id:'unifi-gateways-switches',title:'UniFi gateways and switches',devices:['udm-pro','udm-pro-max','ucg-ultra','ucg-max','udr7','ux7','usw-pro-24-poe','usw-pro-max-24-poe','usw-pro-max-48-poe','usw-enterprise-24-poe','usw-pro-aggregation','usw-flex-2.5g-8-poe','usw-lite-8-poe','usw-lite-16-poe']},
 {id:'unifi-wireless-home',title:'UniFi wireless and Protect, home router and fiber ONT',devices:['u6-pro','u7-pro','u7-pro-max','u7-pro-wall','u7-outdoor','unvr','unvr-pro','g5-bullet','g5-dome','archer-ax55','nokia-g-010g-p']},
 {id:'optical-oob',title:'Optical transport, PON and out-of-band consoles',devices:['ciena-8112','ciena-3803-mtl','pon-splitter-1x32','ciena-rls','ciena-waveserver-5','polatis-7000n','opengear-cm8148','zpe-nodegrid-t48r']},
 {id:'cabling-rack-power',title:'Structured cabling, rack accessories and PDUs',devices:['cch-01u','fap-ose-4u','cat6a-24-stp','cat6-48-utp','fhd-1u-4cas','mpo-2u-adapter','cat6-24-fixed','vcm-6in','vcm-10in','blank-1u-toolless','blank-2u-toolless','shelf-1u-cantilever','hcm-1u','hcm-2u','pdu-1u-c13c19','pdu-1u-nema','pdu-0u-ap8868']},
];

const DAY=86_400_000;
const dayNumber=(isoDate:string)=>{const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);if(!m)throw new Error(`Expected YYYY-MM-DD, got ${isoDate}`);return Date.UTC(+m[1],+m[2]-1,+m[3])/DAY;};
/** Calendar date in America/Denver, so a 1 AM run is never counted as the previous UTC day. */
export const denverDate=(at:Date)=>{const p=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:'America/Denver',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(at).map(x=>[x.type,x.value]));return `${p.year}-${p.month}-${p.day}`;};

/** Group for a Denver calendar date; cycles forever and also works for dates before the start. */
export function groupForDate(isoDate:string):{group:DeviceGroup;index:number;cycle:number;day:number}{
 const elapsed=dayNumber(isoDate)-dayNumber(ROTATION_START),n=DEVICE_GROUPS.length,index=((elapsed%n)+n)%n;
 return {group:DEVICE_GROUPS[index],index,cycle:Math.floor(elapsed/n)+1,day:index+1};
}
