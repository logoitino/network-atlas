import type {Exercise} from './types.ts';
import {board,dev,host,wire,pass,fail,problems,net,reach,type ExerciseModule} from './kit.ts';

const M24='255.255.255.0';
export const exercise:Exercise={
 id:'dai-arp-security',title:'Layer-2 defense: Dynamic ARP Inspection (DAI) & UDLD',level:'Core',track:'Switching',minutes:20,
 summary:'Stop ARP cache poisoning and one-way fiber loops on Catalyst switch ACC-SW1 by combining DHCP Snooping, Dynamic ARP Inspection (DAI) with uplink trust, and aggressive UDLD.',
 concept:'DAI intercepts every ARP packet on untrusted ports and drops any reply whose Sender IP + Sender MAC does not match the DHCP Snooping binding table. UDLD aggressive mode echoes Layer-2 probes across fiber links and err-disables a port if one strand breaks.',
 objectives:['Enable ip dhcp snooping and ip arp inspection on VLAN 10 of ACC-SW1','Trust the router/DHCP-server fiber uplink Te1/1/1 for both DHCP snooping and ARP inspection','Enable udld aggressive globally and on fiber uplink Te1/1/1, then lease DHCP on STAFF-PC1 and verify reachability'],
 setup:()=>board([
  dev('rtr1','router','GW-RTR1',201,260,{modelKey:'c8300-2n2s-4t2x',net:{ifaces:{Fo1:{ip:'10.10.10.1',mask:M24}},dhcpPools:[{name:'STAFF',network:'10.10.10.0',mask:M24,gateway:'10.10.10.1',dns:'8.8.8.8'}],dhcpExcluded:['10.10.10.1-10.10.10.10']}}),
  dev('sw1','switch','ACC-SW1',460,260,{modelKey:'c9300-48p',portProfiles:{Fo1:{mode:'access',vlan:10},Cu1:{mode:'access',vlan:10}},net:{vlans:{'10':'STAFF'}}}),
  host('pc1','STAFF-PC1',719,260),
 ],[
  wire('w1','rtr1','Fo1','sw1','Fo1','om4-lc-lc'),
  wire('w2','sw1','Cu1','pc1','Cu1','cat6-ethernet'),
 ]),
 tasks:[
  {id:'snoop-dai-global',title:'Enable DHCP Snooping and Dynamic ARP Inspection globally for VLAN 10 on ACC-SW1',
   why:'DHCP Snooping records valid IP-to-MAC leases on VLAN 10 so Dynamic ARP Inspection can drop forged ARP replies.',
   check:({board:b})=>{const c=net(b,'sw1');return c.dhcpSnooping?.enabled&&c.dhcpSnooping.vlans.includes(10)&&c.arpInspection?.vlans.includes(10)?pass():fail('Enable ip dhcp snooping, ip dhcp snooping vlan 10, and ip arp inspection vlan 10 on ACC-SW1.');},
   hint:'On ACC-SW1: ip dhcp snooping → ip dhcp snooping vlan 10 → ip arp inspection vlan 10.',
   solution:[{device:'sw1',mode:'cli',lines:['configure terminal','ip dhcp snooping','ip dhcp snooping vlan 10','ip arp inspection vlan 10','end']}],
   focus:{device:'sw1'}},
  {id:'trust-uplink',title:'Trust fiber uplink Te1/1/1 for both DHCP Snooping and Dynamic ARP Inspection on ACC-SW1',
   why:'Uplinks to routers and legitimate DHCP servers carry valid ARP and DHCP Offer frames without local client bindings, so they must be trusted (`ip dhcp snooping trust` + `ip arp inspection trust`).',
   check:({board:b})=>{const c=net(b,'sw1');return c.ifaces?.Fo1?.dhcpTrust&&c.ifaces?.Fo1?.arpTrust?pass():fail('Enter interface Te1/1/1 and configure ip dhcp snooping trust and ip arp inspection trust.');},
   hint:'On ACC-SW1: interface Te1/1/1 → ip dhcp snooping trust → ip arp inspection trust.',
   solution:[{device:'sw1',mode:'cli',lines:['configure terminal','interface Te1/1/1','ip dhcp snooping trust','ip arp inspection trust','end']}],
   focus:{device:'sw1',port:'Fo1'}},
  {id:'udld-lease',title:'Enable UDLD aggressive on ACC-SW1 (Te1/1/1), renew DHCP on STAFF-PC1, and verify gateway reachability',
   why:'STAFF-PC1’s DHCP lease populates the snooping binding table, allowing its legitimate ARP frames through DAI while forged ARP replies are dropped.',
   check:({board:b})=>{const c=net(b,'sw1');return problems([
    c.udld!=='aggressive'&&'Enable udld aggressive on ACC-SW1.',
    c.ifaces?.Fo1?.udld!=='aggressive'&&'Enable udld port aggressive on Te1/1/1.',
    !reach(b,'pc1','10.10.10.1')&&'Renew DHCP on STAFF-PC1 (ipconfig /renew) so it leases an IP and pings 10.10.10.1.',
   ]);},
   hint:'On ACC-SW1: udld aggressive → interface Te1/1/1 → udld port aggressive. On STAFF-PC1: ipconfig /renew.',
   solution:[
    {device:'sw1',mode:'cli',lines:['configure terminal','udld aggressive','interface Te1/1/1','udld port aggressive','end']},
    {device:'pc1',mode:'host',lines:['ipconfig /renew']},
   ],
   focus:{device:'sw1',port:'Fo1'}},
 ],
 debrief:'ACC-SW1 now enforces DHCP Snooping + Dynamic ARP Inspection on untrusted access ports and guards fiber uplink Te1/1/1 against unidirectional strands with UDLD aggressive.',
};
export default {exercise} satisfies ExerciseModule;
