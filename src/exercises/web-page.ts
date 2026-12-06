import type {Exercise} from './types.ts';
import {board,dev,host,wire,pass,fail,problems,net,svc,patch,type ExerciseModule,type UiSolver} from './kit.ts';
import {simulateTraffic} from '../net/traffic.ts';

const LAN='255.255.255.0';
export const exercise:Exercise={
 id:'web-page',title:'Publish a web page',level:'Starter',track:'Services',minutes:15,
 summary:'Start a web server on SRV1, browse to it from PC1, then lock SRV1 down so the user VLAN can reach only HTTP and HTTPS.',
 concept:'A web server listens on TCP port 80 (HTTP) or 443 (HTTPS); an access list on the router can allow those ports and block everything else.',
 objectives:['Run a service on a server','Test it from a client (browser/curl)','Filter by TCP port with an ACL'],
 setup:()=>board([dev('r1','router','R1',580,140,{net:{ifaces:{Cu1:{ip:'192.168.10.1',mask:LAN},Cu2:{ip:'10.0.0.1',mask:LAN}}}}),
  host('pc1','PC1',300,440,'192.168.10.11',LAN,'192.168.10.1'),dev('srv1','server','SRV1',860,440,{net:{host:{mode:'static',ip:'10.0.0.80',mask:LAN,gateway:'10.0.0.1'},services:{http:{enabled:false}}}})],
  [wire('a','pc1','Cu1','r1','Cu1','cat6-ethernet'),wire('b','srv1','Cu2','r1','Cu2','cat6-ethernet')]),
 tasks:[
  {id:'serve',title:'Start the HTTP service on SRV1',check:({board:b})=>{const s=svc(b,'pc1','http','10.0.0.80');return s.ok?pass():fail(`http://10.0.0.80 does not answer: ${s.detail}`);},hint:'Select SRV1 → Config → Access, DNS, web, time & monitoring → tick HTTP server (80).',
   solution:[{device:'srv1',mode:'ui',lines:['Select SRV1 → Config → Access, DNS, web, time & monitoring → tick HTTP server (80)']}],focus:{device:'srv1'}},
  {id:'browse',title:'Browse to http://10.0.0.80 from PC1',check:({board:b})=>svc(b,'pc1','http','10.0.0.80').ok?pass():fail('PC1 cannot load the page.'),hint:'curl http://10.0.0.80 on PC1.',
   solution:[{device:'pc1',mode:'host',lines:['curl http://10.0.0.80']}],focus:{device:'pc1',port:'Cu1'}},
  {id:'acl',title:'On R1, permit only TCP 80 and 443 from 192.168.10.0/24 to SRV1 and apply it inbound on Gi0/0/0',why:'Least privilege: users need the website, not SSH or anything else on the server.',
   check:({board:b})=>{const r=simulateTraffic(b,[{id:'web',src:'pc1',dst:'srv1',proto:'tcp',dport:80,rateMbps:1},{id:'ssh',src:'pc1',dst:'srv1',proto:'tcp',dport:22,rateMbps:1}]).flows;
    return problems([!(net(b,'r1').ifaces?.Cu1 as {aclIn?:string}|undefined)?.aclIn&&'No ACL applied inbound on Gi0/0/0.',!r[0].ok&&`HTTP is blocked: ${r[0].reason}`,r[1].ok&&'SSH from the user VLAN still reaches SRV1.']);},
   hint:'ip access-list extended WEB-ONLY → permit tcp 192.168.10.0 0.0.0.255 host 10.0.0.80 eq 80 / eq 443 → interface Gi0/0/0 → ip access-group WEB-ONLY in.',
   solution:[{device:'r1',mode:'cli',lines:['configure terminal','ip access-list extended WEB-ONLY','permit tcp 192.168.10.0 0.0.0.255 host 10.0.0.80 eq 80','permit tcp 192.168.10.0 0.0.0.255 host 10.0.0.80 eq 443','exit','interface GigabitEthernet0/0/0','ip access-group WEB-ONLY in','end']}],focus:{device:'r1',port:'Cu1'}},
 ],
 debrief:'A service, a client and a filter: the pattern behind every application you will publish.',
};
export const ui:Record<string,UiSolver>={serve:b=>patch(b,'srv1',d=>({...d,net:{...d.net,services:{...d.net?.services,http:{...d.net?.services?.http,enabled:true}}}}))};
export default {exercise,ui} satisfies ExerciseModule;
