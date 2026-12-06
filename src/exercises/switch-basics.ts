import type {Exercise} from './types.ts';
import {board,dev,host,wire,pass,fail,problems,net,type ExerciseModule} from './kit.ts';

type Con={password?:string;login?:boolean;timeout?:string;sync?:boolean};
const con=(n:ReturnType<typeof net>)=>(n as {lines?:{con?:Con}}).lines?.con??{};
export const exercise:Exercise={
 id:'switch-basics',title:'Harden console access',level:'Starter',track:'Switching',minutes:8,
 summary:'SW1 already has a hostname and enable secret. Finish its day-one hardening: protect the console line, encrypt the plain-text passwords in the config, and save.',
 concept:'Physical access is access: lock the console line, keep passwords out of the config in plain text, and save so it survives a reload.',
 objectives:['Configure line console 0 (password, login, exec-timeout, logging synchronous)','Understand service password-encryption (type 7) vs enable secret (hash)','Understand running-config vs startup-config'],
 setup:()=>board([dev('sw1','switch','SW1',560,240,{net:{setupDone:true,enableSecret:'Str0ng!Lab'} as never}),host('pc1','PC1',300,420,'192.168.1.11','255.255.255.0','192.168.1.1')],[wire('c1','pc1','Cu1','sw1','Cu1','cat6-ethernet')]),
 tasks:[
  {id:'console',title:'Protect line console 0: password Str0ng!Lab, login, exec-timeout 5 0',why:'Anyone at the rack can plug into the console; login + password stops casual access, and the timeout logs out a forgotten session.',
   check:({board:b})=>{const c=con(net(b,'sw1'));return problems([c.password!=='Str0ng!Lab'&&(c.password?'The console password is set, but not to Str0ng!Lab.':'line console 0 has no password — expected Str0ng!Lab.'),!c.login&&'Add login under line console 0 so the password is checked.',c.timeout!=='5 0'&&`exec-timeout is ${c.timeout??'the default 10 0'} — the task asks for 5 0.`]);},
   hint:'line console 0 → password Str0ng!Lab → login → exec-timeout 5 0 (add logging synchronous so log messages don\'t break your typing).',
   solution:[{device:'sw1',mode:'cli',lines:['configure terminal','line console 0','password Str0ng!Lab','login','exec-timeout 5 0','logging synchronous','end']}],focus:{device:'sw1'}},
  {id:'encrypt',title:'Encrypt plain-text passwords with service password-encryption',why:'Without it the console password appears in clear text in show running-config and every backup.',
   check:({board:b})=>(net(b,'sw1') as {servicePwEnc?:boolean}).servicePwEnc?pass():fail('Passwords are still stored in clear text — enable service password-encryption.'),
   hint:'Global config: service password-encryption. Then show running-config shows "password 7 …".',solution:[{device:'sw1',mode:'cli',lines:['configure terminal','service password-encryption','end','show running-config | section line con']}],focus:{device:'sw1'}},
  {id:'save',title:'Save the configuration to NVRAM',why:'Changes live only in running-config (RAM) until copied to startup-config; a reload would lose them.',
   check:({board:b})=>{const n=net(b,'sw1') as {saved?:boolean;startup?:string};if(!n.saved)return fail('Running-config has unsaved changes.');return /service password-encryption/.test(n.startup??'')?pass():fail('startup-config does not have the hardening yet — save after configuring.');},
   hint:'copy running-config startup-config (privileged EXEC).',solution:[{device:'sw1',mode:'cli',lines:['copy running-config startup-config']}],focus:{device:'sw1'}},
 ],
 debrief:'The console is locked and times out, passwords are no longer readable in the config, and the change survives a reload.',
};
export default {exercise} satisfies ExerciseModule;
