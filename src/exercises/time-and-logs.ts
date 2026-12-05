import type {Exercise} from './types.ts';
import {board,dev,wire,pass,fail,problems,runCfg,svc,type ExerciseModule} from './kit.ts';

const LAN='255.255.255.0';
export const exercise:Exercise={
 id:'time-and-logs',title:'Keep time and collect logs',level:'Starter',track:'Services',minutes:15,
 summary:'Make R1 the time source, sync SW1 to it, send both devices\' logs to a syslog server and let the monitoring server read SW1 with SNMP.',
 concept:'Correct time makes logs comparable across devices; syslog collects those logs centrally and SNMP lets monitoring tools read device status.',
 objectives:['Configure an NTP master and NTP clients','Send logs to a syslog host','Enable read-only SNMP'],
 setup:()=>board([dev('r1','router','R1',580,120,{net:{ifaces:{Cu1:{ip:'192.168.1.1',mask:LAN}}}}),dev('sw1','switch','SW1',580,290,{net:{svis:{'1':{ip:'192.168.1.2',mask:LAN}}}}),
  dev('nms','server','NMS',840,470,{net:{host:{mode:'static',ip:'192.168.1.50',mask:LAN,gateway:'192.168.1.1'}}})],
  [wire('u','sw1','Cu24','r1','Cu1','cat6-ethernet'),wire('s','nms','Cu2','sw1','Cu2','cat6-ethernet')]),
 tasks:[
  {id:'master',title:'Make R1 an NTP master (stratum 3)',check:({board:b})=>/^ntp master/m.test(runCfg(b,'r1'))?pass():fail('R1 is not an NTP master.'),hint:'ntp master 3.',
   solution:[{device:'r1',mode:'cli',lines:['configure terminal','ntp master 3','end']}],focus:{device:'r1'}},
  {id:'client',title:'Sync SW1 to R1 (ntp server 192.168.1.1)',check:({board:b})=>{const s=svc(b,'sw1','ntp','192.168.1.1');return /^ntp server 192\.168\.1\.1/m.test(runCfg(b,'sw1'))&&s.ok?pass():fail(/^ntp server/m.test(runCfg(b,'sw1'))?`SW1 is not synchronized: ${s.detail}`:'SW1 has no ntp server.');},
   hint:'ntp server 192.168.1.1, then show ntp status.',solution:[{device:'sw1',mode:'cli',lines:['configure terminal','ntp server 192.168.1.1','end','show ntp status']}],focus:{device:'sw1'}},
  {id:'syslog',title:'Send SW1 and R1 logs to the syslog server NMS (192.168.1.50)',check:({board:b})=>problems(['sw1','r1'].map(d=>!/^logging host 192\.168\.1\.50/m.test(runCfg(b,d))&&`${d.toUpperCase()} does not log to 192.168.1.50.`)),
   hint:'logging host 192.168.1.50 on both.',solution:['sw1','r1'].map(device=>({device,mode:'cli' as const,lines:['configure terminal','logging host 192.168.1.50','end']})),focus:{device:'sw1'}},
  {id:'snmp',title:'Allow NMS to read SW1 with SNMP community LABRO (read-only)',why:'RO lets monitoring read counters and status but never change configuration.',
   check:({board:b})=>{const s=svc(b,'nms','snmp','192.168.1.2',{password:'LABRO'});return /^snmp-server community LABRO RO/m.test(runCfg(b,'sw1'))&&s.ok?pass():fail(/snmp-server community LABRO/.test(runCfg(b,'sw1'))?`SNMP poll failed: ${s.detail}`:'No read-only community LABRO.');},
   hint:'snmp-server community LABRO RO.',solution:[{device:'sw1',mode:'cli',lines:['configure terminal','snmp-server community LABRO RO','end']}],focus:{device:'sw1'}},
 ],
 debrief:'Time is consistent, logs are collected centrally and SW1 is monitored — the basics of operating a network.',
};
export default {exercise} satisfies ExerciseModule;
