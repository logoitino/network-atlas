import type {Exercise} from './types.ts';
import {board,dev,host,wire,pass,fail,problems,runCfg,net,hostOut,svc,reach,type ExerciseModule} from './kit.ts';

const LAN='255.255.255.0';
export const exercise:Exercise={
 id:'name-things',title:'Name things with DNS',level:'Starter',track:'Services',minutes:12,
 summary:'Nobody remembers IP addresses. Make R1 a small DNS server with records for the file server and the printer, point the PCs at it, and ping by name.',
 concept:'DNS turns names like files.lab.local into IP addresses; hosts ask a DNS server, then connect to the address it returns.',
 objectives:['Run a DNS server and add host records','Give clients a DNS server address','Resolve with nslookup and ping by name'],
 setup:()=>board([dev('r1','router','R1',580,120,{net:{ifaces:{Cu1:{ip:'192.168.1.1',mask:LAN}}}}),dev('sw1','switch','SW1',580,290),
  host('pc1','PC1',320,470,'192.168.1.11',LAN,'192.168.1.1'),dev('srv1','server','FILES',840,470,{net:{host:{mode:'static',ip:'192.168.1.20',mask:LAN,gateway:'192.168.1.1'}}})],
  [wire('u','sw1','Cu24','r1','Cu1','cat6-ethernet'),wire('h','pc1','Cu1','sw1','Cu1','cat6-ethernet'),wire('s','srv1','Cu2','sw1','Cu2','cat6-ethernet')]),
 tasks:[
  {id:'server',title:'Turn R1 into a DNS server (ip dns server)',check:({board:b})=>/^ip dns server$/m.test(runCfg(b,'r1'))?pass():fail('R1 is not running a DNS server.'),hint:'ip dns server.',
   solution:[{device:'r1',mode:'cli',lines:['configure terminal','ip dns server','end']}],focus:{device:'r1'}},
  {id:'records',title:'Add the record files.lab.local → 192.168.1.20',why:'A static host record is the simplest DNS entry: one name, one address.',
   check:({board:b})=>/^ip host files\.lab\.local 192\.168\.1\.20$/m.test(runCfg(b,'r1'))?pass():fail('No record for files.lab.local.'),hint:'ip host files.lab.local 192.168.1.20.',
   solution:[{device:'r1',mode:'cli',lines:['configure terminal','ip host files.lab.local 192.168.1.20','end']}],focus:{device:'r1'}},
  {id:'client',title:'Set PC1\'s DNS server to 192.168.1.1',check:({board:b})=>net(b,'pc1').host?.dns==='192.168.1.1'?pass():fail('PC1 has no DNS server 192.168.1.1.'),hint:'netsh interface ip set dns "Ethernet" static 192.168.1.1.',
   solution:[{device:'pc1',mode:'host',lines:['netsh interface ip set dns "Ethernet" static 192.168.1.1']}],focus:{device:'pc1',port:'Cu1'}},
  {id:'verify',title:'Resolve files.lab.local with nslookup and ping it by name',
   check:({board:b})=>{const d=svc(b,'pc1','dns','files.lab.local');return problems([!d.ok&&!/192\.168\.1\.20/.test(hostOut(b,'pc1','nslookup files.lab.local'))&&'files.lab.local does not resolve to 192.168.1.20.',!reach(b,'pc1','192.168.1.20')&&'PC1 cannot reach FILES.']);},
   hint:'nslookup files.lab.local, then ping files.lab.local.',solution:[{device:'pc1',mode:'host',lines:['nslookup files.lab.local','ping files.lab.local']}],focus:{device:'pc1',port:'Cu1'}},
 ],
 debrief:'Names now resolve centrally; change an address once on the DNS server and every client follows.',
};
export default {exercise} satisfies ExerciseModule;
