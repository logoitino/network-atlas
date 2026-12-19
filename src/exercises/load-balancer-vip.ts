import type {Exercise} from './types.ts';
import {board,dev,host,wire,pass,fail,problems,type ExerciseModule} from './kit.ts';
import {createNetRuntime} from '../net/engine.ts';

const M24='255.255.255.0';
export const exercise:Exercise={
 id:'load-balancer-vip',title:'L4/L7 load balancing, VIPs & active health monitors (F5 BIG-IP)',level:'Advanced',track:'Services',minutes:20,
 summary:'Deploy an F5 BIG-IP r2800 Application Delivery Controller (ADC-1) in front of two web servers (WEB-1 and WEB-2) using TMOS tmsh, an active HTTP health monitor, and SNAT Automap.',
 concept:'Unlike DNS round-robin, an L4/L7 Load Balancer proxies client requests on a Virtual Server IP (VIP), actively probes pool members over HTTP/TCP, and steers traffic exclusively to healthy servers.',
 objectives:['Configure external (203.0.113.1/24 on 1.1) and DMZ (10.20.1.1/24 on 1.2) Self-IPs on ADC-1','Create pool WEB_POOL with members 10.20.1.11:80 and 10.20.1.12:80 and an HTTP health monitor','Create virtual server VS_WEB on VIP 203.0.113.10:80 with SNAT automap and verify round-robin HTTP responses'],
 setup:()=>board([
  host('cl1','WEB-CLIENT',100,280,'203.0.113.50',M24,'203.0.113.1'),
  dev('swext','switch','EXT-SW',258,280,{modelKey:'c9300-48p'}),
  dev('lb1','firewall','ADC-1',446,280,{modelKey:'f5-r2800'}),
  dev('swdmz','switch','DMZ-SW',633,280,{modelKey:'c9300-48p'}),
  dev('srv1','server','WEB-1',834,180,{modelKey:'r660',net:{host:{mode:'static',ip:'10.20.1.11',mask:M24,gateway:'10.20.1.1'},services:{http:{enabled:true,title:'WEB-1 Farm Node'}}}}),
  dev('srv2','server','WEB-2',834,380,{modelKey:'r660',net:{host:{mode:'static',ip:'10.20.1.12',mask:M24,gateway:'10.20.1.1'},services:{http:{enabled:true,title:'WEB-2 Farm Node'}}}}),
 ],[
  wire('w0','cl1','Cu1','swext','Cu1','cat6-ethernet'),
  wire('w1','swext','Fo1','lb1','Fo1','om4-lc-lc'),
  wire('w2','lb1','Fo2','swdmz','Fo1','om4-lc-lc'),
  wire('w3','swdmz','Cu1','srv1','Cu2','cat6-ethernet'),
  wire('w4','swdmz','Cu2','srv2','Cu2','cat6-ethernet'),
 ]),
 tasks:[
  {id:'self-ips',title:'Configure Self-IPs on ADC-1: 203.0.113.1/24 on interface 1.1 and 10.20.1.1/24 on interface 1.2',
   why:'Self-IPs give the BIG-IP traffic microkernel Layer-3 presence on both the client-facing VLAN and the backend server VLAN.',
   check:({board:b})=>{const ifs=b.devices.find(d=>d.id==='lb1')?.net?.ifaces;return ifs?.Fo1?.ip==='203.0.113.1'&&ifs?.Fo2?.ip==='10.20.1.1'?pass():fail('Configure SELF_EXT (203.0.113.1/24 on 1.1) and SELF_DMZ (10.20.1.1/24 on 1.2) on ADC-1.');},
   hint:'On ADC-1: tmsh create /net self SELF_EXT address 203.0.113.1/24 interface 1.1; tmsh create /net self SELF_DMZ address 10.20.1.1/24 interface 1.2.',
   solution:[{device:'lb1',mode:'cli',lines:['tmsh create /net self SELF_EXT address 203.0.113.1/24 interface 1.1','tmsh create /net self SELF_DMZ address 10.20.1.1/24 interface 1.2']}],
   focus:{device:'lb1'}},
  {id:'pool-vip',title:'Create pool WEB_POOL (10.20.1.11:80 & 10.20.1.12:80, monitor http) and virtual server VS_WEB (203.0.113.10:80) on ADC-1',
   why:'The HTTP monitor verifies TCP port 80 is actually serving HTTP on each member before VS_WEB sends client sessions to it.',
   check:({board:b})=>{
    const rt=createNetRuntime();
    const r1=rt.request(b,'cl1',{app:'http',target:'203.0.113.10'});
    const r2=rt.request(b,'cl1',{app:'http',target:'203.0.113.10'});
    return problems([
     !r1.app.ok&&`HTTP GET http://203.0.113.10 failed: ${r1.app.summary}`,
     r1.app.ok&&r2.app.ok&&r1.app.details?.title===r2.app.details?.title&&'VS_WEB did not round-robin across both healthy backend servers (WEB-1 and WEB-2).',
    ]);
   },
   hint:'On ADC-1: tmsh create /ltm pool WEB_POOL members add { 10.20.1.11:80 10.20.1.12:80 } monitor http load-balancing-mode round-robin; tmsh create /ltm virtual VS_WEB destination 203.0.113.10:80 ip-protocol tcp pool WEB_POOL source-address-translation { type automap }; tmsh save /sys config.',
   solution:[{device:'lb1',mode:'cli',lines:['tmsh create /ltm pool WEB_POOL members add { 10.20.1.11:80 10.20.1.12:80 } monitor http load-balancing-mode round-robin','tmsh create /ltm virtual VS_WEB destination 203.0.113.10:80 ip-protocol tcp pool WEB_POOL source-address-translation { type automap }','tmsh save /sys config']}],
   focus:{device:'lb1'}},
 ],
 debrief:'ADC-1 now balances HTTP requests across WEB-1 and WEB-2 behind VIP 203.0.113.10:80 and automatically pulls any failed backend server out of rotation.',
};
export default {exercise} satisfies ExerciseModule;
