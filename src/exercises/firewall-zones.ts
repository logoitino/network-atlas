import type {Exercise} from './types.ts';
import {board,dev,wire,pass,fail,problems,net,reach,type ExerciseModule} from './kit.ts';

const M24='255.255.255.0';
type FwModel={zones?:Record<string,{members:string[]}>;policies?:{name:string;from:string[];to:string[];action:string;disabled?:boolean}[]};

export const exercise:Exercise={
 id:'firewall-zones',title:'Next-Gen Firewall zones and security policy (PAN-OS)',level:'Advanced',track:'Services',minutes:20,
 summary:'A Palo Alto PA-3220 sits between your corporate LAN (trust) and an external web server (untrust). Assign each interface to its security zone, write a least-privilege allow policy from trust to untrust, commit, and verify stateful traffic.',
 concept:'Zone-based firewalls deny inter-zone traffic by default (`interzone-default: deny`). Traffic crosses zones only when a committed policy allows it, while stateful tracking permits return replies automatically.',
 objectives:['Assign ethernet1/1 to trust and ethernet1/2 to untrust','Create a PAN-OS security policy permitting trust → untrust traffic and commit','Verify PC1 reaches WEB1 while unsolicited untrust → trust probes stay blocked'],
 setup:()=>board([
  dev('pc1','workstation','PC1',180,300,{net:{host:{mode:'static',ip:'10.10.10.10',mask:M24,gateway:'10.10.10.1'}}}),
  dev('fw1','firewall','FW1',560,300,{modelKey:'pa-3220',net:{ifaces:{Cu1:{ip:'10.10.10.1',mask:M24},Cu2:{ip:'203.0.113.1',mask:M24}}}}),
  dev('web1','server','WEB1',940,300,{net:{host:{mode:'static',ip:'203.0.113.10',mask:M24,gateway:'203.0.113.1'},services:{http:{enabled:true}}}}),
 ],[
  wire('w-in','pc1','Cu1','fw1','Cu1','cat6-ethernet'),
  wire('w-out','fw1','Cu2','web1','Cu1','cat6-ethernet'),
 ]),
 tasks:[
  {id:'zones',title:'Assign ethernet1/1 to zone trust and ethernet1/2 to zone untrust on FW1, then commit',
   why:'PAN-OS evaluates security policies between named security zones — an interface outside any zone cannot forward traffic.',
   check:({board:b})=>{const fm=(net(b,'fw1') as {fwModel?:FwModel}).fwModel;
    const tr=fm?.zones?.trust?.members??[],un=fm?.zones?.untrust?.members??[];
    return problems([!tr.includes('Cu1')&&'Assign ethernet1/1 to zone trust (`set zone trust network layer3 ethernet1/1`).',!un.includes('Cu2')&&'Assign ethernet1/2 to zone untrust (`set zone untrust network layer3 ethernet1/2`).']);},
   hint:'On FW1: configure → set zone trust network layer3 ethernet1/1 → set zone untrust network layer3 ethernet1/2 → commit.',
   solution:[{device:'fw1',mode:'cli',lines:['configure','set zone trust network layer3 ethernet1/1','set zone untrust network layer3 ethernet1/2','commit','exit']}],
   focus:{device:'fw1'}},
  {id:'policy',title:'Allow trust → untrust traffic with a PAN-OS security policy and commit',
   why:'Inter-zone traffic is denied by default (`interzone-default`); an explicit allow rule from trust to untrust opens outbound access while keeping untrust → trust closed.',
   check:({board:b})=>{const fm=(net(b,'fw1') as {fwModel?:FwModel}).fwModel;
    const allow=(fm?.policies??[]).some(p=>!p.disabled&&p.action==='allow'&&(p.from.includes('trust')||p.from.includes('any'))&&(p.to.includes('untrust')||p.to.includes('any')));
    const badIn=(fm?.policies??[]).some(p=>!p.disabled&&p.action==='allow'&&p.from.includes('untrust')&&p.to.includes('trust'));
    return problems([!allow&&'Add an allow rule from trust to untrust and commit.',badIn&&'Do not open untrust → trust: keep inbound unsolicited traffic blocked.']);},
   hint:'On FW1: configure → set rulebase security rules allow-out from trust to untrust source any destination any application any service any action allow → commit.',
   solution:[{device:'fw1',mode:'cli',lines:['configure','set rulebase security rules allow-out from trust to untrust source any destination any application any service any action allow','commit','exit']}],
   focus:{device:'fw1'}},
  {id:'verify',title:'Verify PC1 reaches WEB1 (203.0.113.10) while WEB1 cannot initiate traffic to PC1',
   why:'Stateful inspection permits WEB1’s reply packets back to PC1 automatically while blocking new sessions initiated from the untrust zone.',
   check:({board:b})=>problems([!reach(b,'pc1','203.0.113.10')&&'PC1 cannot reach WEB1 (203.0.113.10) yet.',reach(b,'web1','10.10.10.10')&&'WEB1 (untrust) should NOT be able to initiate pings to PC1 (trust).']),
   hint:'On PC1: ping 203.0.113.10. On FW1: show running security-policy and show session all.',
   solution:[{device:'pc1',mode:'host',lines:['ping 203.0.113.10']},{device:'fw1',mode:'cli',lines:['show running security-policy','show session all']}],
   focus:{device:'pc1'}},
 ],
 debrief:'You configured real PAN-OS security zones and a stateful trust → untrust policy. Because firewalls track sessions, return traffic flows automatically without opening an untrust → trust rule.',
};
export default {exercise} satisfies ExerciseModule;
