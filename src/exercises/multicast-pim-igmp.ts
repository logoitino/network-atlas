import type {Exercise} from './types.ts';
import {board,dev,host,wire,pass,fail,problems,type ExerciseModule} from './kit.ts';

const M24='255.255.255.0',P30='255.255.255.252';
export const exercise:Exercise={
 id:'multicast-pim-igmp',title:'IP multicast: PIM Sparse-Mode, Static RP & IGMP snooping',level:'Advanced',track:'Routing',minutes:25,
 summary:'Deliver a 239.1.1.10 live video multicast stream from STREAM-SRV to RECEIVER-PC1 across two routers using PIM Sparse-Mode, a static Rendezvous Point (RP), RPF-clean OSPF, and IGMP snooping.',
 concept:'IPv4 multicast (224.0.0.0/4) delivers one stream only to IGMP-joined receivers. PIM Sparse-Mode builds a shared (*,G) tree via a Rendezvous Point (RP) and verifies Reverse Path Forwarding (RPF) at every hop.',
 objectives:['Enable ip multicast-routing, ip pim sparse-mode, and static RP 10.255.0.1 on RP-RTR1 and LEAF-RTR2','Join multicast group 239.1.1.10 on RECEIVER-PC1 using iperf','Verify end-to-end multicast delivery exclusively to RECEIVER-PC1 (while QUIET-PC2 receives zero flooded copies)'],
 setup:()=>board([
  dev('src','server','STREAM-SRV',100,280,{modelKey:'r660',net:{host:{mode:'static',ip:'10.1.0.10',mask:M24,gateway:'10.1.0.1'}}}),
  dev('r1','router','RP-RTR1',287,280,{net:{loopbacks:{'0':{ip:'10.255.0.1',mask:'255.255.255.255'}},ifaces:{Cu1:{ip:'10.1.0.1',mask:M24},Cu2:{ip:'172.16.0.1',mask:P30}},ospf:{pid:1,routerId:'10.255.0.1',networks:[{net:'10.1.0.0',wildcard:'0.0.0.255',area:0},{net:'172.16.0.0',wildcard:'0.0.0.3',area:0},{net:'10.255.0.1',wildcard:'0.0.0.0',area:0}]}}}),
  dev('r2','router','LEAF-RTR2',503,280,{net:{loopbacks:{'0':{ip:'10.255.0.2',mask:'255.255.255.255'}},ifaces:{Cu1:{ip:'172.16.0.2',mask:P30},Cu2:{ip:'10.2.0.1',mask:M24}},ospf:{pid:1,routerId:'10.255.0.2',networks:[{net:'172.16.0.0',wildcard:'0.0.0.3',area:0},{net:'10.2.0.0',wildcard:'0.0.0.255',area:0},{net:'10.255.0.2',wildcard:'0.0.0.0',area:0}]}}}),
  dev('sw2','switch','ACC-SW2',690,280,{modelKey:'c9300-48p'}),
  host('rcv1','RECEIVER-PC1',878,180,'10.2.0.11',M24,'10.2.0.1'),
  host('rcv2','QUIET-PC2',878,380,'10.2.0.12',M24,'10.2.0.1'),
 ],[
  wire('w1','src','Cu2','r1','Cu1','cat6-ethernet'),
  wire('w2','r1','Cu2','r2','Cu1','cat6-ethernet'),
  wire('w3','r2','Cu2','sw2','Cu1','cat6-ethernet'),
  wire('w4','sw2','Cu2','rcv1','Cu1','cat6-ethernet'),
  wire('w5','sw2','Cu3','rcv2','Cu1','cat6-ethernet'),
 ]),
 tasks:[
  {id:'pim-r1',title:'Enable multicast routing, PIM Sparse-Mode on Loopback0/Gi0/0/0/Gi0/0/1, and static RP 10.255.0.1 on RP-RTR1',
   why:'The Rendezvous Point (10.255.0.1 on RP-RTR1 Loopback0) is the meeting point where source registers meet receiver (*,G) joins.',
   check:({board:b})=>{const n=b.devices.find(d=>d.id==='r1')?.net as {multicastRouting?:boolean;pimRp?:{address?:string}}|undefined;return n?.multicastRouting&&n?.pimRp?.address==='10.255.0.1'?pass():fail('Enable ip multicast-routing, ip pim rp-address 10.255.0.1, and ip pim sparse-mode on Loopback0, Gi0/0/0 and Gi0/0/1 of RP-RTR1.');},
   hint:'On RP-RTR1: ip multicast-routing; ip pim rp-address 10.255.0.1; ip pim sparse-mode on Loopback0, Gi0/0/0 and Gi0/0/1.',
   solution:[{device:'r1',mode:'cli',lines:['configure terminal','ip multicast-routing','ip pim rp-address 10.255.0.1','interface Loopback0','ip pim sparse-mode','exit','interface Gi0/0/0','ip pim sparse-mode','exit','interface Gi0/0/1','ip pim sparse-mode','end']}],
   focus:{device:'r1'}},
  {id:'pim-r2-join',title:'Enable multicast routing + PIM Sparse-Mode + RP 10.255.0.1 on LEAF-RTR2, and join 239.1.1.10 on RECEIVER-PC1',
   why:'RECEIVER-PC1 sends an IGMPv2 Membership Report for 239.1.1.10; ACC-SW2 snoops it so QUIET-PC2 never gets flooded, and LEAF-RTR2 sends a PIM (*,239.1.1.10) Join toward 10.255.0.1.',
   check:({board:b,rt})=>{
    const m=rt.mcastSend?.(b,'src','239.1.1.10');
    return problems([
     !m?.ok&&`Multicast stream 239.1.1.10 did not reach RECEIVER-PC1 (${m?.missed?.[0]?.why??'check PIM-SM and IGMP join'}).`,
     !(m?.receivers??[]).includes('rcv1')&&'RECEIVER-PC1 has not joined 239.1.1.10 yet (run iperf.exe -s -u -B 239.1.1.10 on RECEIVER-PC1).',
     (m?.receivers??[]).includes('rcv2')&&'QUIET-PC2 should not receive the stream (keep IGMP snooping enabled on ACC-SW2).',
    ]);
   },
   hint:'On LEAF-RTR2: ip multicast-routing; ip pim rp-address 10.255.0.1; ip pim sparse-mode on Gi0/0/0 and Gi0/0/1; then on RECEIVER-PC1 run iperf.exe -s -u -B 239.1.1.10.',
   solution:[
    {device:'r2',mode:'cli',lines:['configure terminal','ip multicast-routing','ip pim rp-address 10.255.0.1','interface Gi0/0/0','ip pim sparse-mode','exit','interface Gi0/0/1','ip pim sparse-mode','end']},
    {device:'rcv1',mode:'host',lines:['iperf.exe -s -u -B 239.1.1.10']},
   ],
   focus:{device:'r2'}},
 ],
 debrief:'PIM Sparse-Mode built an RPF-verified multicast distribution tree via RP 10.255.0.1, while IGMP snooping pruned the stream away from QUIET-PC2.',
};
export default {exercise} satisfies ExerciseModule;
