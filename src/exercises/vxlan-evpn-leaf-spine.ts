import type {Exercise} from './types.ts';
import {board,dev,host,wire,pass,fail,problems,reach,type ExerciseModule} from './kit.ts';

const M24='255.255.255.0',P30='255.255.255.252';
export const exercise:Exercise={
 id:'vxlan-evpn-leaf-spine',title:'Data center VXLAN + BGP EVPN leaf-spine overlay',level:'Data center',track:'Data center',minutes:25,
 summary:'Stretch VLAN 10 (VNI 10010) across a pure Layer-3 Arista EOS spine using VXLAN UDP encapsulation and BGP EVPN control-plane peering.',
 concept:'Modern Clos data centers keep spines purely Layer-3 (no spanning tree between racks) and tunnel Layer-2 segments over IP/UDP 4789 using VXLAN VNIs advertised by MP-BGP EVPN.',
 objectives:['Configure interface Vxlan1 on LEAF-1 and LEAF-2 sourcing from Loopback1 and mapping VLAN 10 to VNI 10010','Activate BGP EVPN peering between LEAF-1 and LEAF-2 over their VTEP loopbacks','Verify SRV-RACK1 pings SRV-RACK2 on 10.10.10.0/24 across the L3 spine'],
 setup:()=>board([
  dev('srv1','server','SRV-RACK1',114,380,{modelKey:'r660',optics:{Fo1:'SR'},net:{host:{mode:'static',ip:'10.10.10.11',mask:M24}}}),
  dev('leaf1','switch','LEAF-1',302,320,{modelKey:'arista-7050sx3-48yc8',optics:{Fo1:'SR',Fo49:'SR4'},portProfiles:{Fo1:{mode:'access',vlan:10}},net:{ipRouting:true,vlans:{'10':'APP_OVERLAY'},loopbacks:{'1':{ip:'10.255.0.11',mask:'255.255.255.255'}},ifaces:{Fo49:{ip:'172.16.1.2',mask:P30,routed:true,mtu:9214}},ospf:{pid:1,routerId:'10.255.0.11',networks:[{net:'172.16.1.0',wildcard:'0.0.0.3',area:0},{net:'10.255.0.11',wildcard:'0.0.0.0',area:0}]},bgp:{asn:65000,routerId:'10.255.0.11',neighbors:[{ip:'10.255.0.12',remoteAs:65000,updateSource:'Loopback1'} as never],networks:[]}}}),
  dev('spine1','switch','SPINE-1',503,160,{modelKey:'arista-7050cx3-32s',optics:{Fo1:'SR4',Fo2:'SR4'},net:{ipRouting:true,loopbacks:{'0':{ip:'10.255.0.1',mask:'255.255.255.255'}},ifaces:{Fo1:{ip:'172.16.1.1',mask:P30,routed:true,mtu:9214},Fo2:{ip:'172.16.2.1',mask:P30,routed:true,mtu:9214}},ospf:{pid:1,routerId:'10.255.0.1',networks:[{net:'172.16.0.0',wildcard:'0.0.255.255',area:0},{net:'10.255.0.1',wildcard:'0.0.0.0',area:0}]}}}),
  dev('leaf2','switch','LEAF-2',705,320,{modelKey:'arista-7050sx3-48yc8',optics:{Fo1:'SR',Fo49:'SR4'},portProfiles:{Fo1:{mode:'access',vlan:10}},net:{ipRouting:true,vlans:{'10':'APP_OVERLAY'},loopbacks:{'1':{ip:'10.255.0.12',mask:'255.255.255.255'}},ifaces:{Fo49:{ip:'172.16.2.2',mask:P30,routed:true,mtu:9214}},ospf:{pid:1,routerId:'10.255.0.12',networks:[{net:'172.16.2.0',wildcard:'0.0.0.3',area:0},{net:'10.255.0.12',wildcard:'0.0.0.0',area:0}]},bgp:{asn:65000,routerId:'10.255.0.12',neighbors:[{ip:'10.255.0.11',remoteAs:65000,updateSource:'Loopback1'} as never],networks:[]}}}),
  dev('srv2','server','SRV-RACK2',892,380,{modelKey:'r660',optics:{Fo1:'SR'},net:{host:{mode:'static',ip:'10.10.10.12',mask:M24}}}),
 ],[
  wire('w1','srv1','Fo1','leaf1','Fo1','om4-lc-lc'),
  wire('w2','leaf1','Fo49','spine1','Fo1','mpo12-om4'),
  wire('w3','spine1','Fo2','leaf2','Fo49','mpo12-om4'),
  wire('w4','leaf2','Fo1','srv2','Fo1','om4-lc-lc'),
 ]),
 tasks:[
  {id:'vtep1',title:'Configure Vxlan1 (source Loopback1, VLAN 10 → VNI 10010) and EVPN peer activation on LEAF-1',
   why:'The VTEP encapsulates VLAN 10 Ethernet frames inside UDP 4789 packets sourced from Loopback1 (10.255.0.11).',
   check:({board:b})=>{const eos=(b.devices.find(d=>d.id==='leaf1')?.net as {eos?:{vxlan?:{src?:string;vlanVni?:Record<string,number>};evpn?:{peers?:string[]}}})?.eos;return eos?.vxlan?.src==='Loopback1'&&eos?.vxlan?.vlanVni?.['10']===10010&&eos?.evpn?.peers?.includes('10.255.0.12')?pass():fail('Configure interface Vxlan1 (source-interface Loopback1, vxlan vlan 10 vni 10010) and activate 10.255.0.12 under address-family evpn on LEAF-1.');},
   hint:'On LEAF-1: interface Vxlan1 → vxlan source-interface Loopback1 → vxlan vlan 10 vni 10010 → exit → router bgp 65000 → address-family evpn → neighbor 10.255.0.12 activate.',
   solution:[{device:'leaf1',mode:'cli',lines:['configure','interface Vxlan1','vxlan source-interface Loopback1','vxlan vlan 10 vni 10010','exit','router bgp 65000','address-family evpn','neighbor 10.255.0.12 activate','end']}],
   focus:{device:'leaf1'}},
  {id:'vtep2',title:'Configure Vxlan1 (VLAN 10 → VNI 10010) and EVPN activation on LEAF-2, then verify SRV-RACK1 pings SRV-RACK2',
   why:'When both leaves map VLAN 10 to VNI 10010 and exchange EVPN Type-2/Type-3 routes, Layer-2 frames cross the Layer-3 spine without STP.',
   check:({board:b})=>problems([
    !reach(b,'srv1','10.10.10.12')&&'SRV-RACK1 (10.10.10.11) cannot ping SRV-RACK2 (10.10.10.12) across VNI 10010 yet.',
   ]),
   hint:'On LEAF-2: interface Vxlan1 → vxlan source-interface Loopback1 → vxlan vlan 10 vni 10010 → exit → router bgp 65000 → address-family evpn → neighbor 10.255.0.11 activate.',
   solution:[{device:'leaf2',mode:'cli',lines:['configure','interface Vxlan1','vxlan source-interface Loopback1','vxlan vlan 10 vni 10010','exit','router bgp 65000','address-family evpn','neighbor 10.255.0.11 activate','end']}],
   focus:{device:'leaf2'}},
 ],
 debrief:'You stretched VLAN 10 across an L3 Clos spine using VXLAN VNI 10010 and MP-BGP EVPN — the foundation of modern data center overlays.',
};
export default {exercise} satisfies ExerciseModule;
