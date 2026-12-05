import type {Exercise} from './types.ts';
import {board,dev,host,wire,pass,fail,problems,net,type ExerciseModule} from './kit.ts';
import {simulateTraffic,type Flow} from '../net/traffic.ts';
import type {Board} from '../board.ts';

const LAN='255.255.255.0';
const FLOWS:Flow[]=[{id:'ssh',src:'pc1',dst:'srv1',proto:'tcp',dport:22,rateMbps:1,label:'PC1 SSH'},{id:'web',src:'pc1',dst:'srv1',proto:'tcp',dport:443,rateMbps:5,app:'web',label:'PC1 HTTPS'},{id:'admin-ssh',src:'adm1',dst:'srv1',proto:'tcp',dport:22,rateMbps:1,label:'ADM1 SSH'}];
const res=(b:Board)=>Object.fromEntries(simulateTraffic(b,FLOWS).flows.map(f=>[f.id,f]));
export const exercise:Exercise={
 id:'acl-extended',title:'Extended ACL: block SSH, allow web',level:'Advanced',track:'Routing',minutes:20,
 summary:'Users in 192.168.1.0/24 must reach the server over HTTPS but not SSH; the admin subnet keeps SSH. Write an extended ACL and apply it close to the source.',
 concept:'An access list filters traffic by source, destination and port; order matters and anything not permitted is denied.',
 objectives:['Write extended ACL entries (protocol, source/wildcard, destination, port)','Remember the implicit deny and order rules most-specific first','Apply with ip access-group in on the right interface'],
 setup:()=>board([
  dev('r1','router','R1',580,160,{net:{ifaces:{Cu1:{ip:'192.168.1.1',mask:LAN},Cu2:{ip:'10.0.0.1',mask:LAN},Cu3:{ip:'192.168.99.1',mask:LAN}}}}),
  host('pc1','PC1',260,440,'192.168.1.11',LAN,'192.168.1.1'),host('adm1','ADM1',580,480,'192.168.99.10',LAN,'192.168.99.1'),
  dev('srv1','server','SRV1',900,440,{net:{host:{mode:'static',ip:'10.0.0.10',mask:LAN,gateway:'10.0.0.1'}}}),
 ],[wire('a','pc1','Cu1','r1','Cu1','cat6-ethernet'),wire('b','srv1','Cu2','r1','Cu2','cat6-ethernet'),wire('c','adm1','Cu1','r1','Cu3','cat6-ethernet')]),
 tasks:[
  {id:'acl',title:'Create ACL 110: deny TCP 192.168.1.0/24 → host 10.0.0.10 eq 22, then permit ip any any',why:'Without the final permit, the implicit deny would block everything else too.',
   check:({board:b})=>{const a=net(b,'r1').acls?.['110'];return !a?fail('R1 has no access-list 110.'):a.rules.length<2?fail('ACL 110 needs the deny entry and a final permit ip any any.'):pass();},
   hint:'access-list 110 deny tcp 192.168.1.0 0.0.0.255 host 10.0.0.10 eq 22 / access-list 110 permit ip any any.',
   solution:[{device:'r1',mode:'cli',lines:['configure terminal','access-list 110 deny tcp 192.168.1.0 0.0.0.255 host 10.0.0.10 eq 22','access-list 110 permit ip any any','end']}],focus:{device:'r1',port:'Cu1'}},
  {id:'apply',title:'Apply ACL 110 inbound on R1 GigabitEthernet0/0/0 (the user LAN)',why:'Extended ACLs go close to the source so denied traffic never crosses the router.',
   check:({board:b})=>(net(b,'r1').ifaces?.Cu1 as {aclIn?:string}|undefined)?.aclIn==='110'?pass():fail('ACL 110 is not applied in on Gi0/0/0.'),hint:'interface Gi0/0/0 → ip access-group 110 in.',
   solution:[{device:'r1',mode:'cli',lines:['configure terminal','interface GigabitEthernet0/0/0','ip access-group 110 in','end']}],focus:{device:'r1',port:'Cu1'}},
  {id:'verify',title:'Verify: PC1 HTTPS works, PC1 SSH is denied, ADM1 SSH still works',
   check:({board:b})=>{const r=res(b);return problems([!r.web?.ok&&`PC1 HTTPS fails: ${r.web?.reason}.`,r.ssh?.ok&&'PC1 SSH still reaches SRV1.',!r['admin-ssh']?.ok&&`ADM1 SSH fails: ${r['admin-ssh']?.reason}.`]);},
   hint:'show access-lists shows match counters; run the exercise flows in Traffic.',solution:[{device:'r1',mode:'cli',lines:['show access-lists']}],focus:{device:'pc1',port:'Cu1'}},
 ],
 debrief:'Specific deny first, broad permit last, applied inbound near the source.',
};
export default {exercise} satisfies ExerciseModule;
