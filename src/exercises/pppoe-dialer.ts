import type {Exercise} from './types.ts';
import {board,dev,host,wire,pass,fail,problems,runCfg,reach,type ExerciseModule} from './kit.ts';
import {createNetRuntime} from '../net/engine.ts';
const LAN='255.255.255.0';
/** requires: `ip route 0.0.0.0 0.0.0.0 Dialer1` (static route via an interface name) in the IOS CLI, and parseBoard keeping net.dialers / pppoeServer. */
export const exercise:Exercise={
 id:'pppoe-dialer',title:'PPPoE dial-up to the ISP',level:'Core',track:'Services',minutes:15,
 summary:'The ISP\'s broadband server (BRAS) hands out addresses over PPPoE and authenticates you with CHAP as home1 / s3cret. Configure R1\'s dialer so it gets an address and reaches the internet.',
 concept:'PPPoE runs PPP over Ethernet: the router dials a session on its WAN port, authenticates, and the ISP assigns the address to a Dialer interface.',
 objectives:['Enable a PPPoE client on the WAN port','Build a Dialer interface (negotiated address, CHAP credentials, MTU 1492)','Route the default via the dialer'],
 setup:()=>board([dev('r1','router','R1',360,220,{modelKey:'c8300-2n2s-4t2x' as never,net:{ifaces:{Cu2:{ip:'192.168.1.1',mask:LAN}}}}),
  dev('isp','router','ISP-BRAS',820,220,{net:{pppoeServer:{pool:{start:'100.64.0.10',end:'100.64.0.50'},gateway:'100.64.0.1',auth:'chap',users:[{name:'home1',password:'s3cret'}]},loopbacks:{'0':{ip:'8.8.8.8',mask:'255.255.255.255'}}} as never}),
  host('pc1','PC1',300,460,'192.168.1.11',LAN,'192.168.1.1')],[wire('w','r1','Cu1','isp','Cu1','cat6-ethernet'),wire('l','pc1','Cu1','r1','Cu2','cat6-ethernet')]),
 tasks:[
  {id:'client',title:'Enable the PPPoE client on GigabitEthernet0/0/0 (dial pool 1)',why:'The WAN port carries the PPPoE session; it needs no IP address of its own.',
   check:({board:b})=>/pppoe-client dial-pool-number 1/.test(runCfg(b,'r1'))?pass():fail('GigabitEthernet0/0/0 is not a PPPoE client in dial pool 1.'),hint:'interface GigabitEthernet0/0/0 → pppoe enable group global → pppoe-client dial-pool-number 1 → no shutdown.',
   solution:[{device:'r1',mode:'cli',lines:['configure terminal','interface GigabitEthernet0/0/0','pppoe enable group global','pppoe-client dial-pool-number 1','no shutdown','end']}],focus:{device:'r1',port:'Cu1'}},
  {id:'dialer',title:'Create interface Dialer1: negotiated address, MTU 1492, CHAP home1 / s3cret, default route via Dialer1',why:'PPPoE adds 8 bytes of header, so the dialer MTU is 1492; the ISP assigns the address.',
   check:({board:b})=>{const s=createNetRuntime().pppoeSessions?.(b,'r1')?.[0];return problems([!/^interface Dialer1/m.test(runCfg(b,'r1'))&&'No interface Dialer1.',s?.state!=='UP'&&`PPPoE session is ${s?.state??'not started'}.`,!reach(b,'r1','8.8.8.8')&&'R1 cannot reach 8.8.8.8 yet (default route via Dialer1?).']);},
   hint:'interface Dialer1 → ip address negotiated → mtu 1492 → encapsulation ppp → dialer pool 1 → ppp chap hostname home1 → ppp chap password s3cret; ip route 0.0.0.0 0.0.0.0 Dialer1.',
   solution:[{device:'r1',mode:'cli',lines:['configure terminal','interface Dialer1','ip address negotiated','mtu 1492','encapsulation ppp','dialer pool 1','ppp chap hostname home1','ppp chap password s3cret','exit','ip route 0.0.0.0 0.0.0.0 Dialer1','end','show pppoe session']}],focus:{device:'r1',port:'Cu1'}},
 ],
 debrief:'R1 dialed a PPPoE session, authenticated with CHAP and got 100.64.0.x on Dialer1; add NAT overload on Dialer1 so the LAN can share it.',
};
export default {exercise} satisfies ExerciseModule;
