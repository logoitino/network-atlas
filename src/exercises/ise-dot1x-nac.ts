import type {Exercise} from './types.ts';
import {board,dev,wire,pass,fail,problems,reach,type ExerciseModule} from './kit.ts';

const M24='255.255.255.0';
export const exercise:Exercise={
 id:'ise-dot1x-nac',title:'802.1X & RADIUS network access control with Cisco ISE',level:'Advanced',track:'Services',minutes:25,
 summary:'Provision a dedicated Cisco SNS-3615 Identity Services Engine (ISE-1) appliance with a RADIUS client and EAP user, then lock down Catalyst switch port Gi1/0/2 with IEEE 802.1X.',
 concept:'IEEE 802.1X blocks an access port until the supplicant (host) proves its identity via EAP over LAN (EAPOL) to the authenticator (switch), which relays RADIUS Access-Request packets (UDP 1812) to the authentication server (Cisco ISE).',
 objectives:['Configure GigabitEthernet 0 IP, RADIUS client ACC-SW1 and EAP user alice on ISE-1','Configure aaa new-model, radius server ISE-1 and dot1x system-auth-control on ACC-SW1','Enable dot1x pae authenticator and authentication port-control auto on Gi1/0/2 and verify Authorized status'],
 setup:()=>board([
  dev('ise1','server','ISE-1',143,260,{modelKey:'cisco-sns-3615'}),
  dev('sw1','switch','ACC-SW1',402,260,{modelKey:'c9300-48p',portProfiles:{Cu1:{mode:'access',vlan:10},Cu2:{mode:'access',vlan:10}},net:{vlans:{'10':'CORP'},svis:{'10':{ip:'10.10.10.2',mask:M24}}}}),
  dev('pc1','workstation','CORP-PC1',662,260,{modelKey:'optiplex-7010t',net:{host:{mode:'static',ip:'10.10.10.50',mask:M24,gateway:'10.10.10.2',dot1x:{user:'alice',password:'IsePass!2026'}} as never}}),
 ],[
  wire('w1','ise1','Cu2','sw1','Cu1','cat6-ethernet'),
  wire('w2','sw1','Cu2','pc1','Cu1','cat6-ethernet'),
 ]),
 tasks:[
  {id:'ise-setup',title:'Configure ISE-1 (10.10.10.5/24), add RADIUS client ACC-SW1 (10.10.10.2, key IseKey123), and create EAP user alice (password IsePass!2026)',
   why:'ISE refuses RADIUS packets from unknown Network Access Devices (NADs) or mismatched shared secrets.',
   check:({board:b})=>{const aaa=b.devices.find(d=>d.id==='ise1')?.net?.services?.aaa;return aaa?.enabled&&aaa.clients?.some(c=>c.ip==='10.10.10.2'&&c.key==='IseKey123')&&aaa.users?.some(u=>u.name==='alice'&&u.password==='IsePass!2026')?pass():fail('Configure GigabitEthernet 0 (10.10.10.5/24), ise radius-client ACC-SW1 ip 10.10.10.2 key IseKey123, and ise user alice password IsePass!2026 on ISE-1.');},
   hint:'On ISE-1: configure terminal → interface GigabitEthernet 0 → ip address 10.10.10.5 255.255.255.0 → exit → ise radius-client ACC-SW1 ip 10.10.10.2 key IseKey123 → ise user alice password IsePass!2026 vlan 10 priv 15 → end.',
   solution:[{device:'ise1',mode:'cli',lines:['configure terminal','interface GigabitEthernet 0','ip address 10.10.10.5 255.255.255.0','exit','ise radius-client ACC-SW1 ip 10.10.10.2 key IseKey123','ise user alice password IsePass!2026 vlan 10 priv 15','end']}],
   focus:{device:'ise1'}},
  {id:'sw-dot1x',title:'Enable AAA + RADIUS server ISE-1 (10.10.10.5, key IseKey123) and enforce 802.1X on Gi1/0/2 of ACC-SW1',
   why:'dot1x system-auth-control + authentication port-control auto holds Gi1/0/2 unauthorized until ISE returns RADIUS Access-Accept.',
   check:({board:b,rt})=>{
    const s=(rt.authSessions?.(b,'sw1')??[]).find(x=>x.port==='Cu2');
    return problems([
     (!s||s.status!=='authorized')&&`Gi1/0/2 802.1X session is ${s?.status??'not enabled'}.`,
     !reach(b,'pc1','10.10.10.5')&&'CORP-PC1 cannot ping ISE-1 (10.10.10.5) yet.',
    ]);
   },
   hint:'On ACC-SW1: aaa new-model → radius server ISE-1 → address ipv4 10.10.10.5 auth-port 1812 acct-port 1813 → key IseKey123 → exit → aaa authentication dot1x default group radius → dot1x system-auth-control → interface Gi1/0/2 → dot1x pae authenticator → authentication port-control auto.',
   solution:[{device:'sw1',mode:'cli',lines:['configure terminal','aaa new-model','radius server ISE-1','address ipv4 10.10.10.5 auth-port 1812 acct-port 1813','key IseKey123','exit','aaa authentication dot1x default group radius','dot1x system-auth-control','interface Gi1/0/2','dot1x pae authenticator','authentication port-control auto','end']}],
   focus:{device:'sw1'}},
 ],
 debrief:'CORP-PC1 authenticated via EAPOL → ACC-SW1 → RADIUS UDP/1812 → ISE-1, moving Gi1/0/2 to Authorized in VLAN 10.',
};
export default {exercise} satisfies ExerciseModule;
