import type {Exercise} from './types.ts';
import {board,dev,host,wire,pass,fail,problems,net,hasRoute,reach,setHost,type ExerciseModule,type UiSolver} from './kit.ts';

const LAN='255.255.255.0',P30='255.255.255.252';
export const exercise:Exercise={
 id:'ts-host-gateway',title:'Troubleshoot: wrong gateway, wrong mask, missing route',level:'Core',track:'Troubleshooting',minutes:20,
 summary:'PC1 at the branch cannot reach PC2 at HQ. Work bottom-up with ipconfig, ping and show ip route to find the three faults.',
 concept:'Troubleshoot from the host up: IP address, mask and gateway first, then each router\'s routes in both directions.',
 objectives:['Check host IP settings with ipconfig','Explain how a wrong subnet mask breaks off-subnet traffic','Find a missing return route with show ip route'],
 setup:()=>board([
  dev('r1','router','R1',360,160,{net:{ifaces:{Cu1:{ip:'10.0.0.1',mask:P30},Cu2:{ip:'192.168.10.1',mask:LAN}},routes:[{prefix:'192.168.20.0',mask:LAN,nextHop:'10.0.0.2'}]}}),
  dev('r2','router','R2',800,160,{net:{ifaces:{Cu1:{ip:'10.0.0.2',mask:P30},Cu2:{ip:'192.168.20.1',mask:LAN}}}}),
  dev('sw1','switch','SW1',360,330),
  host('pc1','PC1',260,500,'192.168.10.11',LAN,'192.168.10.254'),
  host('pc2','PC2',860,460,'192.168.20.12','255.255.0.0','192.168.20.1'),
 ],[wire('wan','r1','Cu1','r2','Cu1','cat6-ethernet'),wire('l1','sw1','Cu24','r1','Cu2','cat6-ethernet'),wire('h1','pc1','Cu1','sw1','Cu1','cat6-ethernet'),wire('h2','pc2','Cu1','r2','Cu2','cat6-ethernet')]),
 tasks:[
  {id:'gateway',title:'Fix PC1\'s default gateway (R1 GigabitEthernet0/0/1 is 192.168.10.1)',why:'A host sends every off-subnet packet to its gateway; if nothing owns that address, ARP fails and nothing leaves the LAN.',
   check:({board:b})=>{const h=net(b,'pc1').host;return h?.gateway==='192.168.10.1'?pass():fail(`PC1 gateway is ${h?.gateway??'unset'}; nothing answers ARP there.`);},
   hint:'ipconfig on PC1, then compare with show ip interface brief on R1.',
   solution:[{device:'pc1',mode:'host',lines:['ipconfig','netsh interface ip set address "Ethernet" static 192.168.10.11 255.255.255.0 192.168.10.1']},{device:'pc1',mode:'ui',lines:['Or: Select PC1 → Desktop → IP Configuration → Default Gateway 192.168.10.1']}],focus:{device:'pc1',port:'Cu1'}},
  {id:'mask',title:'Fix PC2\'s subnet mask (HQ LAN is 192.168.20.0/24)',why:'With /16, PC2 thinks 192.168.10.11 is on its own wire, ARPs for it directly and never uses the gateway.',
   check:({board:b})=>{const h=net(b,'pc2').host;return h?.mask===LAN?pass():fail(`PC2 mask is ${h?.mask}; it should be ${LAN}.`);},
   hint:'Compare PC2\'s mask with R2 GigabitEthernet0/0/1.',
   solution:[{device:'pc2',mode:'host',lines:['netsh interface ip set address "Ethernet" static 192.168.20.12 255.255.255.0 192.168.20.1']},{device:'pc2',mode:'ui',lines:['Or: Select PC2 → Desktop → IP Configuration → Subnet Mask 255.255.255.0']}],focus:{device:'pc2',port:'Cu1'}},
  {id:'route',title:'Add the missing return route on R2 to 192.168.10.0/24',why:'Traffic got to HQ, but R2 had no way back to the branch LAN.',
   check:({board:b})=>hasRoute(b,'r2','192.168.10.0',['S','S*']).some(r=>r.nextHop==='10.0.0.1')||hasRoute(b,'r2','0.0.0.0',['S*','S']).some(r=>r.nextHop==='10.0.0.1')?pass():fail('R2 has no route to 192.168.10.0/24.'),
   hint:'show ip route on R2: is 192.168.10.0/24 there?',
   solution:[{device:'r2',mode:'cli',lines:['show ip route','configure terminal','ip route 192.168.10.0 255.255.255.0 10.0.0.1','end']}],focus:{device:'r2',port:'Cu1'}},
  {id:'verify',title:'Ping PC2 (192.168.20.12) from PC1',check:({board:b})=>reach(b,'pc1','192.168.20.12')?pass():fail('PC1 still cannot reach PC2.'),
   hint:'If it still fails, ping step by step: gateway, R2, PC2.',solution:[{device:'pc1',mode:'host',lines:['ping 192.168.20.12']}],focus:{device:'pc1',port:'Cu1'}},
 ],
 debrief:'Bottom-up wins: host settings first (IP, mask, gateway), then each router\'s table in both directions.',
};
export const ui:Record<string,UiSolver>={
 gateway:b=>setHost(b,'pc1',{...net(b,'pc1').host!,gateway:'192.168.10.1'}),
 mask:b=>setHost(b,'pc2',{...net(b,'pc2').host!,mask:LAN}),
};
export default {exercise,ui} satisfies ExerciseModule;
