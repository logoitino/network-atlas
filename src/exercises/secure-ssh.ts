import type {Exercise} from './types.ts';
import {board,dev,host,wire,pass,fail,problems,runCfg,net,svc,type ExerciseModule} from './kit.ts';

const LAN='255.255.255.0';
export const exercise:Exercise={
 id:'secure-ssh',title:'Secure remote access with SSH',level:'Starter',track:'Switching',minutes:15,
 summary:'Replace clear-text Telnet with SSH: give SW1 a domain name and RSA keys, create a local admin account, and allow only SSH on the VTY lines.',
 concept:'Telnet sends passwords in clear text; SSH encrypts the session using keys the switch generates, and checks a username and password.',
 objectives:['Generate RSA keys (needs hostname + domain name)','Create a local user and use login local','Restrict VTY lines to SSH'],
 setup:()=>board([dev('sw1','switch','SW1',580,220,{net:{svis:{'1':{ip:'192.168.1.2',mask:LAN}},enableSecret:'Str0ng!Lab'}}),host('pc1','PC1',360,440,'192.168.1.11',LAN)],[wire('h','pc1','Cu1','sw1','Cu1','cat6-ethernet')]),
 tasks:[
  {id:'domain',title:'Set the domain name lab.local on SW1',why:'RSA keys are named after hostname + domain, so both must exist first.',
   check:({board:b})=>/^ip domain[ -]name lab\.local$/m.test(runCfg(b,'sw1'))?pass():fail('No ip domain name lab.local.'),hint:'ip domain-name lab.local.',
   solution:[{device:'sw1',mode:'cli',lines:['configure terminal','ip domain-name lab.local','end']}],focus:{device:'sw1'}},
  {id:'keys',title:'Generate a 2048-bit RSA key and enable SSH version 2',why:'The key pair encrypts SSH sessions; version 2 fixes weaknesses in v1.',
   check:({board:b})=>{const n=net(b,'sw1');return problems([!((n.rsaKeyBits??0)>=2048)&&'No 2048-bit RSA key generated.',n.services?.ssh?.version!==2&&'ip ssh version 2 is not set.']);},
   hint:'crypto key generate rsa modulus 2048, then ip ssh version 2.',solution:[{device:'sw1',mode:'cli',lines:['configure terminal','crypto key generate rsa modulus 2048','ip ssh version 2','end']}],focus:{device:'sw1'}},
  {id:'user',title:'Create local user admin with secret Str0ng!Lab',check:({board:b})=>(net(b,'sw1').users??[]).some(u=>u.name==='admin'&&u.secret)?pass():fail('No local user admin with a secret.'),hint:'username admin privilege 15 secret Str0ng!Lab.',
   solution:[{device:'sw1',mode:'cli',lines:['configure terminal','username admin privilege 15 secret Str0ng!Lab','end']}],focus:{device:'sw1'}},
  {id:'vty',title:'Allow only SSH on line vty 0 15 and authenticate with local users',why:'transport input ssh blocks Telnet; login local checks the username database.',
   check:({board:b})=>{const v=net(b,'sw1').vty;return problems([v?.login!=='local'&&'VTY lines do not use login local.',!(v&&v.transport.length===1&&v.transport[0]==='ssh')&&'VTY lines still accept protocols other than SSH.']);},
   hint:'line vty 0 15 → login local → transport input ssh.',solution:[{device:'sw1',mode:'cli',lines:['configure terminal','line vty 0 15','login local','transport input ssh','end']}],focus:{device:'sw1'}},
  {id:'verify',title:'Verify PC1 can SSH to SW1 and Telnet is refused',
   check:({board:b})=>{const s=svc(b,'pc1','ssh','192.168.1.2',{user:'admin',password:'Str0ng!Lab'}),t=svc(b,'pc1','telnet','192.168.1.2');return problems([!s.ok&&`SSH failed: ${s.detail}`,t.ok&&'Telnet still works.']);},
   hint:'From PC1: ssh -l admin 192.168.1.2, then telnet 192.168.1.2.',solution:[{device:'pc1',mode:'host',lines:['ssh -l admin 192.168.1.2','Str0ng!Lab','exit','telnet 192.168.1.2']}],focus:{device:'pc1',port:'Cu1'}},
 ],
 debrief:'SW1 now accepts only encrypted, authenticated management sessions.',
};
export default {exercise} satisfies ExerciseModule;
