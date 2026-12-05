import type {Exercise} from './types.ts';
import {board,dev,host,wire,pass,fail,net,D,type ExerciseModule} from './kit.ts';

export const exercise:Exercise={
 id:'switch-basics',title:'Basic switch setup',level:'Starter',track:'Switching',minutes:10,
 summary:'Give a factory-default Catalyst 9300 its identity: hostname, enable secret, login banner, a console password — then save it so it survives a reload.',
 concept:'A new switch needs a name, a protected privileged mode and a saved configuration before it goes into service.',
 objectives:['Move between user EXEC, privileged EXEC and global configuration','Protect privileged mode with an encrypted enable secret','Understand running-config vs startup-config'],
 setup:()=>board([dev('sw1','switch','Switch',560,240,{net:{setupDone:true}}),host('pc1','PC1',300,420,'192.168.1.11','255.255.255.0','192.168.1.1')],[wire('c1','pc1','Cu1','sw1','Cu1','cat6-ethernet')]),
 tasks:[
  {id:'hostname',title:'Name the switch SW1',why:'A unique hostname shows up in the prompt, CDP/LLDP and logs so you always know which box you are on.',
   check:({board:b})=>{const n=D(b,'sw1')?.name;return n==='SW1'?pass():fail(`Hostname is ${n} — the task asks for SW1.`);},hint:'configure terminal, then hostname SW1.',
   solution:[{device:'sw1',mode:'cli',lines:['configure terminal','hostname SW1','end']}],focus:{device:'sw1'}},
  {id:'secret',title:'Set the enable secret to Str0ng!Lab',why:'enable secret is stored as a one-way hash; enable password is weak and should not be used.',
   check:({board:b})=>{const n=net(b,'sw1');return n.enableSecret==='Str0ng!Lab'?pass():fail(n.enableSecret?'The enable secret is set, but not to Str0ng!Lab (secrets are case-sensitive).':'No enable secret configured yet — expected Str0ng!Lab.');},
   hint:'enable secret Str0ng!Lab (global config). Use a strong secret: mixed case, digits and a symbol.',solution:[{device:'sw1',mode:'cli',lines:['configure terminal','enable secret Str0ng!Lab','end']}],focus:{device:'sw1'}},
  {id:'banner',title:'Add a MOTD banner warning "Authorized access only"',why:'A login banner is the legal notice users see before authenticating.',
   check:({board:b})=>{const t=net(b,'sw1').banner;return /authorized access only/i.test(t??'')?pass():fail(t?`The banner says "${t}" — it must contain "Authorized access only".`:'No MOTD banner yet — add one containing "Authorized access only".');},
   hint:'banner motd #Authorized access only# — the # is the delimiter.',solution:[{device:'sw1',mode:'cli',lines:['configure terminal','banner motd #Authorized access only#','end']}],focus:{device:'sw1'}},
  {id:'console',title:'Require password Str0ng!Lab on the console line',why:'Anyone with physical access can plug into the console port; login + password stops casual access.',
   check:({board:b})=>{const c=(net(b,'sw1') as {lines?:{con?:{password?:string;login?:boolean}}}).lines?.con;return c?.password==='Str0ng!Lab'&&c.login?pass():fail(!c?.password?'line console 0 has no password — expected Str0ng!Lab.':c.password!=='Str0ng!Lab'?'The console password is set, but not to Str0ng!Lab.':'Add login under line console 0 so the password is checked.');},
   hint:'line console 0 → password Str0ng!Lab → login.',solution:[{device:'sw1',mode:'cli',lines:['configure terminal','line console 0','password Str0ng!Lab','login','end']}],focus:{device:'sw1'}},
  {id:'save',title:'Save the configuration to NVRAM',why:'Changes live only in running-config (RAM) until copied to startup-config; a reload would lose them.',
   check:({board:b})=>{const n=net(b,'sw1');if(!n.saved)return fail('Running-config has unsaved changes.');return /hostname SW1/.test(n.startup??'')?pass():fail('startup-config does not contain hostname SW1 yet — save after configuring.');},
   hint:'copy running-config startup-config (or write memory) from privileged EXEC.',solution:[{device:'sw1',mode:'cli',lines:['copy running-config startup-config']}],focus:{device:'sw1'}},
 ],
 debrief:'SW1 now has an identity, a hashed enable secret, a banner and a protected console — and it is saved.',
};
export default {exercise} satisfies ExerciseModule;
