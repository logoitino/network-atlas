import type {Exercise} from './types.ts';
import {board,dev,host,wire,pass,fail,net,runCfg,D,type ExerciseModule} from './kit.ts';

export const exercise:Exercise={
 id:'first-boot',title:'First boot from scratch',level:'Starter',track:'Switching',minutes:10,
 summary:'Console into a brand-new switch, skip the initial configuration dialog, then give it a name, an enable secret and a banner — and save.',
 concept:'A new switch boots with no configuration; you connect over the console cable and build the configuration yourself, then save it so it survives a reboot.',
 objectives:['Connect over the console and read the boot log','Decline the setup dialog and enter the CLI','Know running-config vs startup-config'],
 setup:()=>board([dev('sw1','switch','Switch',580,220),host('pc1','PC1',340,440,'192.168.1.11')],[wire('c1','pc1','Cu1','sw1','Cu1','cat6-ethernet')]),
 tasks:[
  {id:'dialog',title:'Open the console and answer "no" to the initial configuration dialog',why:'The dialog is a guided wizard; network engineers usually skip it and configure the CLI directly.',
   check:({board:b})=>(net(b,'sw1') as {setupDone?:boolean}).setupDone?pass():fail('The initial configuration dialog has not been answered yet.'),
   hint:'"Would you like to enter the initial configuration dialog? [yes/no]:" → no.',solution:[{device:'sw1',mode:'cli',lines:['no']}],focus:{device:'sw1'}},
  {id:'hostname',title:'Name the switch SW1',check:({board:b})=>D(b,'sw1')?.name==='SW1'?pass():fail('The hostname is still Switch.'),hint:'enable → configure terminal → hostname SW1.',
   solution:[{device:'sw1',mode:'cli',lines:['enable','configure terminal','hostname SW1','end']}],focus:{device:'sw1'}},
  {id:'secret',title:'Protect privileged mode with enable secret class',check:({board:b})=>/^enable secret /m.test(runCfg(b,'sw1'))?pass():fail('No enable secret in the running-config.'),hint:'enable secret class.',
   solution:[{device:'sw1',mode:'cli',lines:['configure terminal','enable secret class','end']}],focus:{device:'sw1'}},
  {id:'banner',title:'Add a banner: "Authorized access only"',check:({board:b})=>/authorized access only/i.test(net(b,'sw1').banner??'')?pass():fail('No MOTD banner yet.'),hint:'banner motd #Authorized access only#.',
   solution:[{device:'sw1',mode:'cli',lines:['configure terminal','banner motd #Authorized access only#','end']}],focus:{device:'sw1'}},
  {id:'save',title:'Save the configuration',why:'Unsaved changes live only in RAM; copy them to NVRAM (startup-config).',
   check:({board:b})=>{const n=net(b,'sw1');return n.saved&&/hostname SW1/.test(n.startup??'')?pass():fail('Running-config is not saved to startup-config.');},hint:'copy running-config startup-config.',
   solution:[{device:'sw1',mode:'cli',lines:['copy running-config startup-config']}],focus:{device:'sw1'}},
 ],
 debrief:'From blank to named, secured and saved — every switch you will ever deploy starts this way.',
};
export default {exercise} satisfies ExerciseModule;
