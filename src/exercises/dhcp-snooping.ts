import type {Exercise} from './types.ts';
import {board,dev,host,wire,pass,fail,problems,runCfg,hostOut,type ExerciseModule} from './kit.ts';
import {createNetRuntime} from '../net/engine.ts';
const LAN='255.255.255.0';
export const exercise:Exercise={
 id:'dhcp-snooping',title:'Stop a rogue DHCP server with DHCP snooping',level:'Advanced',track:'Services',minutes:15,
 summary:'Someone plugged a home router into SW1 Gi1/0/5 and PCs get the wrong gateway. Enable DHCP snooping so only the real server behind the uplink can answer.',
 concept:'DHCP snooping lets OFFERs in only on trusted ports (uplinks, the real server); a rogue server on an access port is silently ignored.',
 objectives:['Enable DHCP snooping for a VLAN','Trust only the uplink toward the real DHCP server','Verify clients lease from the right server'],
 setup:()=>board([
  dev('r1','router','R1',560,100,{net:{ifaces:{Cu1:{ip:'10.0.10.1',mask:LAN}},dhcpPools:[{name:'USERS',network:'10.0.10.0',mask:LAN,gateway:'10.0.10.1',dns:'10.0.10.1'}]} as never}),
  dev('sw1','switch','SW1',560,280,{portProfiles:{Cu1:{mode:'access',vlan:10},Cu5:{mode:'access',vlan:10},Cu24:{mode:'access',vlan:10}},net:{vlans:{'10':'USERS'}}}),
  dev('rogue','router','HOME-ROUTER',860,280,{modelKey:'archer-ax55' as never,net:{ifaces:{Cu2:{ip:'192.168.0.1',mask:LAN}},dhcpPools:[{name:'ROGUE',network:'192.168.0.0',mask:LAN,gateway:'192.168.0.1',dns:'192.168.0.1'}]} as never}),
  {...host('pc1','PC1',400,460,'',LAN,''),net:{host:{mode:'dhcp' as const}}},
 ],[wire('u','sw1','Cu24','r1','Cu1','cat6-ethernet'),wire('r','rogue','Cu2','sw1','Cu5','cat6-ethernet'),wire('p','pc1','Cu1','sw1','Cu1','cat6-ethernet')]),
 tasks:[
  {id:'enable',title:'On SW1, enable DHCP snooping globally and for VLAN 10',why:'Snooping starts dropping server messages on every untrusted port in VLAN 10.',
   check:({board:b})=>{const t=runCfg(b,'sw1');return problems([!/^ip dhcp snooping$/m.test(t)&&'DHCP snooping is not enabled.',!/^ip dhcp snooping vlan 10/m.test(t)&&'Snooping is not on for VLAN 10.']);},
   hint:'ip dhcp snooping → ip dhcp snooping vlan 10.',solution:[{device:'sw1',mode:'cli',lines:['configure terminal','ip dhcp snooping','ip dhcp snooping vlan 10','end']}],focus:{device:'sw1'}},
  {id:'trust',title:'Trust only the uplink GigabitEthernet1/0/24 toward R1',why:'Without a trusted port even the real server is blocked.',
   check:({board:b})=>/interface GigabitEthernet1\/0\/24[^!]*ip dhcp snooping trust/.test(runCfg(b,'sw1'))?pass():fail('GigabitEthernet1/0/24 is not trusted.'),hint:'interface GigabitEthernet1/0/24 → ip dhcp snooping trust.',
   solution:[{device:'sw1',mode:'cli',lines:['configure terminal','interface GigabitEthernet1/0/24','ip dhcp snooping trust','end']}],focus:{device:'sw1',port:'Cu24'}},
  {id:'lease',title:'Renew PC1 and confirm it leases from R1 (10.0.10.0/24)',why:'The rogue router\'s OFFERs are now dropped on Gi1/0/5.',
   check:({board:b})=>{const lease=/10\.0\.10\.\d+/.test(hostOut(b,'pc1','ipconfig /renew'));const rt=createNetRuntime();let bd=b;try{bd=rt.dhcpRenew(b,'pc1').board;}catch{/* no server */}const bind=(rt.snoopBindings?.(bd,'sw1')??[]).length>0;
    return problems([!lease&&'PC1 does not get a 10.0.10.x address yet.',!bind&&'SW1 has no DHCP snooping binding for PC1 yet — snooping must be on and the uplink trusted.']);},hint:'ipconfig /renew; show ip dhcp snooping binding on SW1.',
   solution:[{device:'pc1',mode:'host',lines:['ipconfig /renew']}],focus:{device:'pc1'}},
 ],
 debrief:'Only the trusted uplink may answer DHCP now; find the rogue by its MAC (show mac address-table) and remove it.',
};
export default {exercise} satisfies ExerciseModule;
