import type {Exercise} from './types.ts';
import {board,dev,host,wire,pass,fail,problems,reach,type ExerciseModule} from './kit.ts';

const M24='255.255.255.0',P30='255.255.255.252';
export const exercise:Exercise={
 id:'vrf-mpls-l3vpn',title:'VRF isolation & service provider MPLS L3VPN',level:'Advanced',track:'Routing',minutes:30,
 summary:'Carry Customer RED across a VRF-free MPLS provider core (PE-1 → P-1 → PE-2) using VRF definition RED, Route Distinguisher 65000:1, Route Target 65000:1, LDP label switching, and MP-BGP VPNv4.',
 concept:'MPLS L3VPN (RFC 4364) switches labels across VRF-free P routers while PE routers isolate customer VRFs using RD (uniqueness) and Route Targets (import/export).',
 objectives:['Enable MPLS LDP (`mpls ip`) on the P-1 core transit interfaces','Create VRF RED (RD 65000:1, route-target both 65000:1) on PE-1 and bind customer interface Gi0/0/0','Activate MP-BGP VPNv4 peering between PE-1 and PE-2 and verify CE-WEST pings CE-EAST'],
 setup:()=>board([
  host('cew','RED-WEST',100,280,'192.168.10.10',M24,'192.168.10.1'),
  dev('pe1','router','PE-1',273,280,{net:{loopbacks:{'0':{ip:'10.255.0.1',mask:'255.255.255.255'}},ifaces:{Cu1:{ip:'192.168.10.1',mask:M24},Cu2:{ip:'172.16.1.1',mask:P30,mpls:true} as never},ospf:{pid:1,routerId:'10.255.0.1',networks:[{net:'172.16.1.0',wildcard:'0.0.0.3',area:0},{net:'10.255.0.1',wildcard:'0.0.0.0',area:0}]},bgp:{asn:65000,routerId:'10.255.0.1',neighbors:[{ip:'10.255.0.3',remoteAs:65000,updateSource:'Loopback0'} as never],networks:[]}}}),
  dev('p1','router','P-1',489,280,{net:{loopbacks:{'0':{ip:'10.255.0.2',mask:'255.255.255.255'}},ifaces:{Cu1:{ip:'172.16.1.2',mask:P30},Cu2:{ip:'172.16.2.1',mask:P30}},ospf:{pid:1,routerId:'10.255.0.2',networks:[{net:'172.16.0.0',wildcard:'0.0.255.255',area:0},{net:'10.255.0.2',wildcard:'0.0.0.0',area:0}]}}}),
  dev('pe2','router','PE-2',705,280,{net:{loopbacks:{'0':{ip:'10.255.0.3',mask:'255.255.255.255'}},vrfs:{RED:{rd:'65000:1',rtImport:['65000:1'],rtExport:['65000:1']}},ifaces:{Cu1:{ip:'172.16.2.2',mask:P30,mpls:true},Cu2:{ip:'192.168.20.1',mask:M24,vrf:'RED'}},ospf:{pid:1,routerId:'10.255.0.3',networks:[{net:'172.16.2.0',wildcard:'0.0.0.3',area:0},{net:'10.255.0.3',wildcard:'0.0.0.0',area:0}]},bgp:{asn:65000,routerId:'10.255.0.3',neighbors:[{ip:'10.255.0.1',remoteAs:65000,updateSource:'Loopback0'}],networks:[],vpnv4:{neighbors:['10.255.0.1']},vrfs:{RED:{neighbors:[],networks:[],redistribute:['connected']}}}} as never}),
  host('cee','RED-EAST',878,280,'192.168.20.10',M24,'192.168.20.1'),
 ],[
  wire('w1','cew','Cu1','pe1','Cu1','cat6-ethernet'),
  wire('w2','pe1','Cu2','p1','Cu1','cat6-ethernet'),
  wire('w3','p1','Cu2','pe2','Cu1','cat6-ethernet'),
  wire('w4','pe2','Cu2','cee','Cu1','cat6-ethernet'),
 ]),
 tasks:[
  {id:'ldp-core',title:'Enable MPLS LDP (`mpls ip`) on both transit interfaces (Gi0/0/0 and Gi0/0/1) of core router P-1',
   why:'Without an unbroken end-to-end MPLS LSP between PE-1 (10.255.0.1) and PE-2 (10.255.0.3), P-1 drops customer packets because it has no customer routes.',
   check:({board:b,rt})=>((rt.ldpNeighbors?.(b,'p1')??[]).filter(x=>x.state==='Oper').length>=2)?pass():fail('Enable mpls ip on Gi0/0/0 and Gi0/0/1 of P-1 so both LDP sessions reach Oper.'),
   hint:'On P-1: interface Gi0/0/0 → mpls ip → exit → interface Gi0/0/1 → mpls ip.',
   solution:[{device:'p1',mode:'cli',lines:['configure terminal','interface Gi0/0/0','mpls ip','exit','interface Gi0/0/1','mpls ip','end']}],
   focus:{device:'p1'}},
  {id:'vrf-pe1',title:'Create VRF RED (RD 65000:1, route-target both 65000:1) on PE-1 and bind Gi0/0/0 (192.168.10.1/24)',
   why:'Assigning vrf forwarding RED isolates Gi0/0/0 into VRF RED (and clears any prior global IPv4 address on IOS, so re-apply ip address 192.168.10.1 255.255.255.0).',
   check:({board:b})=>{const n=b.devices.find(d=>d.id==='pe1')?.net as {vrfs?:Record<string,{rd?:string}>;ifaces?:Record<string,{vrf?:string;ip?:string}>}|undefined;return n?.vrfs?.RED?.rd==='65000:1'&&n?.ifaces?.Cu1?.vrf==='RED'&&n?.ifaces?.Cu1?.ip==='192.168.10.1'?pass():fail('Create vrf definition RED (rd 65000:1, route-target both 65000:1) and bind Gi0/0/0 with ip address 192.168.10.1 255.255.255.0.');},
   hint:'On PE-1: vrf definition RED → rd 65000:1 → route-target both 65000:1 → address-family ipv4 → exit → exit → interface Gi0/0/0 → vrf forwarding RED → ip address 192.168.10.1 255.255.255.0.',
   solution:[{device:'pe1',mode:'cli',lines:['configure terminal','vrf definition RED','rd 65000:1','route-target both 65000:1','address-family ipv4','exit','exit','interface Gi0/0/0','vrf forwarding RED','ip address 192.168.10.1 255.255.255.0','no shutdown','end']}],
   focus:{device:'pe1'}},
  {id:'vpnv4-pe1',title:'Activate MP-BGP VPNv4 and redistribute connected routes in VRF RED on PE-1, then verify RED-WEST pings RED-EAST',
   why:'MP-BGP VPNv4 carries the inner VPN label and Route Target between PE loopbacks while LDP switches the outer transport label across P-1.',
   check:({board:b})=>problems([
    !reach(b,'cew','192.168.20.10')&&'RED-WEST (192.168.10.10) cannot reach RED-EAST (192.168.20.10) across the MPLS L3VPN yet.',
   ]),
   hint:'On PE-1: router bgp 65000 → address-family vpnv4 → neighbor 10.255.0.3 activate → exit-address-family → address-family ipv4 vrf RED → redistribute connected.',
   solution:[{device:'pe1',mode:'cli',lines:['configure terminal','router bgp 65000','address-family vpnv4','neighbor 10.255.0.3 activate','exit-address-family','address-family ipv4 vrf RED','redistribute connected','end']}],
   focus:{device:'pe1'}},
 ],
 debrief:'RED-WEST reached RED-EAST using a two-label MPLS stack (outer LDP transport label + inner MP-BGP VPNv4 label) while P-1 held zero customer routes.',
};
export default {exercise} satisfies ExerciseModule;
