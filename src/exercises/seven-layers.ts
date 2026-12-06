import type {Exercise} from './types.ts';
import {board,dev,host,wire,pass,fail,problems,net,linkProblem,cableOn,accessProblem,svc,plug,unplug,setHost,type ExerciseModule,type UiSolver} from './kit.ts';
import {simulateTraffic} from '../net/traffic.ts';
import {runLiveCli,initialCli} from '../manage.ts';
import {parseBoard,type Board} from '../board.ts';

const LAN='255.255.255.0',P30='255.255.255.252',WEB='198.51.100.10';
let cached='';
/** Built once: R1's NAT (ACL + overload) is entered through the real CLI so the stored shape always matches the engine. */
function setup():Board{
 if(cached)return parseBoard(cached);
 let b=board([
  host('pc1','PC1',220,500,'192.168.10.11',LAN,'192.168.10.254'),
  dev('sw1','switch','SW1',360,320,{optics:{Fo1:'LR'},portProfiles:{Cu1:{mode:'access',vlan:20},Fo1:{mode:'access',vlan:10}},net:{vlans:{'10':'USERS','20':'GUEST'}}}),
  dev('r1','router','R1',600,180,{optics:{Fo1:'LR'},net:{ifaces:{Fo1:{ip:'192.168.10.1',mask:LAN},Cu2:{ip:'203.0.113.2',mask:P30}},routes:[{prefix:'0.0.0.0',mask:'0.0.0.0',nextHop:'203.0.113.1'}]}}),
  dev('isp','router','ISP',860,180,{net:{ifaces:{Cu1:{ip:'203.0.113.1',mask:P30},Cu2:{ip:'198.51.100.1',mask:LAN}}}}),
  dev('web','server','WEB',980,440,{net:{host:{mode:'static',ip:WEB,mask:LAN,gateway:'198.51.100.1'}}}),
 ],[wire('h1','pc1','Cu1','sw1','Cu1','cat6-ethernet'),wire('up','sw1','Fo1','r1','Fo1','om4-lc-lc'),wire('wan','r1','Cu2','isp','Cu1','cat6-ethernet'),wire('w','web','Cu2','isp','Cu2','cat6-ethernet')]);
 let s=initialCli;
 for(const line of ['configure terminal','access-list 1 permit 192.168.10.0 0.0.0.255','interface TenGigabitEthernet0/0/4','ip nat inside','interface GigabitEthernet0/0/1','ip nat outside','exit','ip nat inside source list 1 interface GigabitEthernet0/0/1 overload','end','copy running-config startup-config']){const r=runLiveCli(b,'r1',s,line);b=r.board;s=r.session;}
 cached=JSON.stringify(b);return parseBoard(cached);
}
const webFlow=(b:Board)=>simulateTraffic(b,[{id:'web',src:'pc1',dst:WEB,proto:'tcp',dport:80,rateMbps:2,app:'web',label:'PC1 → WEB http'}]).flows[0];
export const exercise:Exercise={
 id:'seven-layers',title:'Follow a packet through all 7 layers',level:'Starter',track:'Troubleshooting',minutes:20,
 summary:'PC1 cannot open the web page on WEB, out on the internet. Use the OSI layers lens to follow the request and fix one fault at Layer 1, one at Layer 2 and one at Layer 3.',
 concept:'Every request travels down the 7 OSI layers on the sender, across cables, switches and routers, and back up on the receiver; a fault at any layer stops it.',
 objectives:['Name what each layer does (cable, frame/VLAN, IP/routing, TCP port, application)','Troubleshoot bottom-up','See NAT change the source address at the edge router'],
 setup,
 tasks:[
  {id:'l1',title:'Layer 1 — Physical: fix the dark uplink SW1 Te1/1/1 → R1 Te0/0/4',why:'Both ends have 10GBASE-LR (single-mode) optics, but the patch is OM4 multimode: no light, no link.',
   check:({board:b})=>{const p=linkProblem(b,'sw1','Fo1');return p?fail(`Layer 1: ${p}`):pass();},hint:'Replace the aqua OM4 patch with a yellow OS2 single-mode patch.',
   solution:[{device:'sw1',mode:'ui',lines:['Delete the OM4 cable on SW1 Te1/1/1','Pick OS2 single-mode duplex and connect SW1 Te1/1/1 → R1 Te0/0/4']}],
   focus:{device:'sw1',port:'Fo1'},ghost:{a:{device:'sw1',port:'Fo1'},b:{device:'r1',port:'Fo1'},type:'os2-lc-lc'}},
  {id:'l2',title:'Layer 2 — Data link: put PC1\'s port SW1 Gi1/0/1 in VLAN 10',why:'Frames stay inside their VLAN; PC1 sits in GUEST VLAN 20 while its gateway is in USERS VLAN 10.',
   check:({board:b})=>{const p=accessProblem(b,'sw1','Cu1',10);return p?fail(`Layer 2: ${p}`):pass();},hint:'show vlan brief → interface Gi1/0/1 → switchport access vlan 10.',
   solution:[{device:'sw1',mode:'cli',lines:['show vlan brief','configure terminal','interface GigabitEthernet1/0/1','switchport access vlan 10','end']}],focus:{device:'sw1',port:'Cu1'}},
  {id:'l3',title:'Layer 3 — Network: fix PC1\'s default gateway (R1 is 192.168.10.1)',why:'PC1 sends every off-subnet packet to its gateway; 192.168.10.254 does not exist.',
   check:({board:b})=>net(b,'pc1').host?.gateway==='192.168.10.1'?pass():fail(`Layer 3: PC1's gateway is ${net(b,'pc1').host?.gateway}.`),hint:'ipconfig, then netsh to set the gateway.',
   solution:[{device:'pc1',mode:'host',lines:['ipconfig','netsh interface ip set address "Ethernet" static 192.168.10.11 255.255.255.0 192.168.10.1']},{device:'pc1',mode:'ui',lines:['Or: Select PC1 → Desktop → IP Configuration → Default Gateway 192.168.10.1']}],focus:{device:'pc1',port:'Cu1'}},
  {id:'l7',title:'Layers 4–7: load http://198.51.100.10 from PC1 (TCP 80 through R1\'s NAT)',why:'With the lower layers fixed, TCP reaches port 80 and HTTP answers; R1 rewrites PC1\'s private source address to 203.0.113.2 on the way out.',
   check:({board:b})=>{const f=webFlow(b);if(!f.ok)return fail(`The HTTP request fails: ${f.reason}.`);const h=svc(b,'pc1','http',WEB);return h.ok?pass():fail(`HTTP does not complete: ${h.detail} (check NAT on R1).`);},
   hint:'Learn → OSI layers for a flow… (O), PC1 → WEB, shows each header.',solution:[{device:'pc1',mode:'host',lines:['tracert 198.51.100.10','curl http://198.51.100.10']}],focus:{device:'pc1',port:'Cu1'}},
 ],
 debrief:'Physical, data link, network, then transport and application — fixing faults bottom-up is how engineers troubleshoot anything.',
};
export const ui:Record<string,UiSolver>={
 l1:b=>plug(unplug(b,'sw1','Fo1'),'sw1','Fo1','r1','Fo1','os2-lc-lc'),
 l3:b=>setHost(b,'pc1',{...net(b,'pc1').host!,gateway:'192.168.10.1'}),
};
export default {exercise,ui} satisfies ExerciseModule;
