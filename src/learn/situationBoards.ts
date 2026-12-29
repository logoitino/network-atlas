/* Situations for exam questions (Ian, 2026-12-29: questions should "show an example so users can understand the situation").
   Each one is a small network built on the real simulator from the commands below: the picture, the command output in the
   questions and the answers are all taken from this one board, and the learner can open it and try. Commands run through the
   same CLI the learner types into, so a situation can never show something the lab would not do. */
import {board,dev,host,wire} from '../exercises/kit.ts';
import {portDisplayName} from '../portNames.ts';
import {initialCli,runLiveCli} from '../manage.ts';
import {createNetRuntime} from '../net/engine.ts';
import type {Board,CableType,Device} from '../board.ts';

export type Situation={
 id:string;title:string;
 /** What is going on, in plain words, before any question is asked. */
 story:string;
 /** One line per device or link that needs explaining to a newcomer. */
 facts:string[];
 build:()=>Board;
};

const CAT:CableType='cat6-ethernet',MM:CableType='om4-lc-lc';
/** Column and row on the picture. */
const at=(c:number,r:number)=>[120+c*230,90+r*150] as const;
const rtr=(id:string,name:string,c:number,r:number,o:Partial<Device>={})=>dev(id,'router',name,...at(c,r),o);
const sw=(id:string,name:string,c:number,r:number,o:Partial<Device>={})=>dev(id,'switch',name,...at(c,r),o);
const pc=(id:string,name:string,c:number,r:number,ip?:string,gw?:string,mask='255.255.255.0')=>host(id,name,...at(c,r),ip,mask,gw);
const srv=(id:string,name:string,c:number,r:number,ip:string,gw?:string,o:Partial<Device>={})=>dev(id,'server',name,...at(c,r),{modelKey:'r660',net:{host:{mode:'static',ip,mask:'255.255.255.0',...(gw?{gateway:gw}:{})}},...o});
const leaf=(id:string,name:string,c:number,r:number)=>sw(id,name,c,r,{modelKey:'arista-7050sx3-48yc8',optics:{Fo1:'SR',Fo49:'SR4',Fo50:'SR4'}});
const spine=(id:string,name:string,c:number,r:number)=>sw(id,name,c,r,{modelKey:'arista-7050cx3-32s',optics:{Fo1:'SR4',Fo2:'SR4'}});

/** Type each device's lines at its console, in order. A refused line is a broken situation, so it throws. */
export function configure(b:Board,lines:Record<string,string>):Board{
 for(const [id,text] of Object.entries(lines)){
  let s={...initialCli};
  for(const raw of text.split('\n')){const l=raw.trim();if(!l)continue;
   const r=runLiveCli(b,id,s,l,createNetRuntime());
   if(/^\s*%|Invalid input|Unknown command/m.test(r.output)&&!/^%\s*(Warning|LINE)/m.test(r.output))throw new Error(`${id}: ${l} → ${r.output}`);
   b=r.board;s=r.session;}
 }
 return b;
}
const cache=new Map<string,Board>();
/** The finished board of a situation. Built once; boards are never mutated. */
export function situationBoard(s:Situation):Board{let b=cache.get(s.id);if(!b)cache.set(s.id,b=s.build());return b;}

export const SITUATIONS:Situation[]=[
 {id:'office-trunk',title:'Two switches, two departments',
  story:'A small office has two switches joined by one fiber uplink. Sales uses VLAN 10 and HR uses VLAN 20. After SW2 was replaced last night, HR staff on SW2 say they can no longer reach the HR printer server on SW1. Sales works.',
  facts:['VLAN 10 (Sales) is 10.1.10.0/24, VLAN 20 (HR) is 10.1.20.0/24.','The uplink between the switches is a trunk: one cable that carries several VLANs.'],
  build:()=>configure(board([sw('sw1','SW1',1,0),sw('sw2','SW2',2,0),pc('sa','SALES-1',0,0,'10.1.10.11'),srv('hp','HR-PRINT',0,1,'10.1.20.10'),pc('sb','SALES-2',3,0,'10.1.10.12'),pc('hb','HR-2',3,1,'10.1.20.12')],
   [wire('u1','sw1','Fo1','sw2','Fo1',MM),wire('c1','sa','Cu1','sw1','Cu1',CAT),wire('c2','hp','Cu2','sw1','Cu2',CAT),wire('c3','sb','Cu1','sw2','Cu1',CAT),wire('c4','hb','Cu1','sw2','Cu2',CAT)]),{
   sw1:'configure terminal\nvlan 10\nname SALES\nvlan 20\nname HR\ninterface gi1/0/1\nswitchport mode access\nswitchport access vlan 10\ninterface gi1/0/2\nswitchport mode access\nswitchport access vlan 20\ninterface te1/1/1\nswitchport mode trunk\nswitchport trunk allowed vlan 10,20\nend',
   sw2:'configure terminal\nvlan 10\nname SALES\nvlan 20\nname HR\ninterface gi1/0/1\nswitchport mode access\nswitchport access vlan 10\ninterface gi1/0/2\nswitchport mode access\nswitchport access vlan 20\ninterface te1/1/1\nswitchport mode trunk\nswitchport trunk allowed vlan 10\nend'})},
 {id:'wrong-gateway',title:'One PC cannot leave its own network',
  story:'Two PCs sit in the same office network. Both can reach each other. PC2 opens the file server in the data room without trouble, but PC1 gets "Destination host unreachable" for everything outside the office.',
  facts:['The office network is 192.168.1.0/24 and the router R1 is its way out, at 192.168.1.1.','PC2 gets its settings automatically. PC1 was set up by hand.'],
  build:()=>configure(board([pc('pc1','PC1',0,0,'192.168.1.10','192.168.1.254'),pc('pc2','PC2',0,1,'192.168.1.20','192.168.1.1'),sw('sw1','SW1',1,0),rtr('r1','R1',2,0),srv('fs','FILES',3,0,'192.168.3.10','192.168.3.1')],
   [wire('c1','pc1','Cu1','sw1','Cu1',CAT),wire('c2','pc2','Cu1','sw1','Cu2',CAT),wire('c3','sw1','Cu24','r1','Cu1',CAT),wire('c4','r1','Cu2','fs','Cu2',CAT)]),{
   r1:'configure terminal\ninterface gi0/0/0\nip address 192.168.1.1 255.255.255.0\nno shutdown\ninterface gi0/0/1\nip address 192.168.3.1 255.255.255.0\nno shutdown\nend'})},
 {id:'no-way-back',title:'The packet arrives, the answer does not',
  story:'A branch PC must reach a server at head office across three routers. The engineer added static routes on R1 and R2 and checked R1: the route is there. Pings to the server still fail.',
  facts:['PC1 is in 192.168.1.0/24, the server in 192.168.3.0/24.','A ping needs a route in both directions: request out, reply back.'],
  build:()=>configure(board([pc('pc1','PC1',0,0,'192.168.1.11','192.168.1.1'),rtr('r1','R1',1,0),rtr('r2','R2',2,0),rtr('r3','R3',3,0),srv('srv','SRV1',3,1,'192.168.3.10','192.168.3.1')],
   [wire('c1','pc1','Cu1','r1','Cu2',CAT),wire('c2','r1','Cu1','r2','Cu1',CAT),wire('c3','r2','Cu2','r3','Cu1',CAT),wire('c4','r3','Cu2','srv','Cu2',CAT)]),{
   r1:'configure terminal\ninterface gi0/0/0\nip address 10.0.12.1 255.255.255.252\nno shutdown\ninterface gi0/0/1\nip address 192.168.1.1 255.255.255.0\nno shutdown\nexit\nip route 0.0.0.0 0.0.0.0 10.0.12.2\nend',
   r2:'configure terminal\ninterface gi0/0/0\nip address 10.0.12.2 255.255.255.252\nno shutdown\ninterface gi0/0/1\nip address 10.0.23.1 255.255.255.252\nno shutdown\nexit\nip route 192.168.1.0 255.255.255.0 10.0.12.1\nip route 192.168.3.0 255.255.255.0 10.0.23.2\nend',
   r3:'configure terminal\ninterface gi0/0/0\nip address 10.0.23.2 255.255.255.252\nno shutdown\ninterface gi0/0/1\nip address 192.168.3.1 255.255.255.0\nno shutdown\nend'})},
 {id:'stp-triangle',title:'Three switches in a loop',
  story:'Three switches are cabled in a triangle so that one broken cable never cuts anyone off. Spanning Tree keeps the triangle from becoming an endless loop by blocking one port. The team wants DSW1, the strongest switch, to be in charge.',
  facts:['DSW1 was given priority 24576 for VLAN 10; the others keep the default 32768.','All three uplinks are 10 Gb/s, so each costs 2 (IOS XE default short-mode cost).'],
  build:()=>configure(board([sw('d1','DSW1',1,0),sw('a1','ASW1',0,1),sw('a2','ASW2',2,1),pc('pc1','PC1',0,2,'10.0.10.11'),pc('pc2','PC2',2,2,'10.0.10.12')],
   [wire('u1','d1','Fo1','a1','Fo1',MM),wire('u2','d1','Fo2','a2','Fo1',MM),wire('u3','a1','Fo2','a2','Fo2',MM),wire('c1','pc1','Cu1','a1','Cu1',CAT),wire('c2','pc2','Cu1','a2','Cu1',CAT)]),Object.fromEntries((['d1','a1','a2'] as const).map(id=>[id,`configure terminal\nvlan 10\nname USERS\nexit\n${id==='d1'?'spanning-tree vlan 10 priority 24576\n':'interface gi1/0/1\nswitchport mode access\nswitchport access vlan 10\n'}interface range te1/1/1 - 2\nswitchport mode trunk\nend`])))},
 {id:'dhcp-far-server',title:'The DHCP server is in another network',
  story:'Phones and PCs in the user VLAN should get addresses automatically from the router R1, which also hands out addresses for the whole site. A new PC in the user VLAN never gets one.',
  facts:['Users are in VLAN 10 (10.1.10.0/24), and so is the port of NEW-PC. Their gateway is the switch DSW1 at 10.1.10.1.','R1 has a DHCP pool for 10.1.10.0/24, but it sits in 10.1.0.0/24, behind DSW1.'],
  build:()=>configure(board([pc('pc1','NEW-PC',0,0),sw('ds','DSW1',1,0),rtr('r1','R1',2,0)],[wire('c1','pc1','Cu1','ds','Cu1',CAT),wire('c2','ds','Cu24','r1','Cu1',CAT)]),{
   ds:'configure terminal\nip routing\nvlan 10\nname USERS\ninterface gi1/0/1\nswitchport mode access\nswitchport access vlan 10\ninterface vlan 10\nip address 10.1.10.1 255.255.255.0\nno shutdown\ninterface gi1/0/24\nno switchport\nip address 10.1.0.2 255.255.255.0\nno shutdown\nend',
   r1:'configure terminal\ninterface gi0/0/0\nip address 10.1.0.1 255.255.255.0\nno shutdown\nexit\nip dhcp excluded-address 10.1.10.1 10.1.10.10\nip dhcp pool USERS\nnetwork 10.1.10.0 255.255.255.0\ndefault-router 10.1.10.1\ndns-server 10.1.0.53\nexit\nip route 10.1.10.0 255.255.255.0 10.1.0.2\nend'})},
 {id:'server-acl',title:'Only the admin may log in to the server',
  story:'Users need the web page on the server but must not log in to it. Only the admin PC may use SSH. An access list (a list of permit and deny lines read from the top) was put on the router port that faces the users.',
  facts:['Users are in 192.168.1.0/24, the admin PC in 192.168.9.0/24, the server is 10.0.0.10.','SSH uses TCP port 22, the web page TCP port 80.'],
  build:()=>configure(board([pc('u','USER-1',0,0,'192.168.1.11','192.168.1.1'),pc('adm','ADMIN',0,1,'192.168.9.11','192.168.9.1'),rtr('r1','R1',1,0),srv('srv','WEB-1',2,0,'10.0.0.10','10.0.0.1')],
   [wire('c1','u','Cu1','r1','Cu1',CAT),wire('c2','adm','Cu1','r1','Cu3',CAT),wire('c3','r1','Cu2','srv','Cu2',CAT)]),{
   r1:'configure terminal\ninterface gi0/0/0\nip address 192.168.1.1 255.255.255.0\nno shutdown\ninterface gi0/0/1\nip address 10.0.0.1 255.255.255.0\nno shutdown\ninterface gi0/0/2\nip address 192.168.9.1 255.255.255.0\nno shutdown\nexit\naccess-list 110 deny tcp 192.168.1.0 0.0.0.255 host 10.0.0.10 eq 22\naccess-list 110 permit ip any any\ninterface gi0/0/0\nip access-group 110 in\nend'})},
 {id:'shared-address',title:'A whole office behind one public address',
  story:'The provider gave this office a single public address, 203.0.113.2. Every PC uses a private address inside. The router R1 swaps private addresses for the public one on the way out (NAT with overload, also called PAT).',
  facts:['Inside is 192.168.1.0/24, outside is the link to the provider.','Both PCs have just pinged 198.51.100.1 on the internet side.'],
  build:()=>configure(board([pc('pc1','PC1',0,0,'192.168.1.10','192.168.1.1'),pc('pc2','PC2',0,1,'192.168.1.20','192.168.1.1'),sw('sw1','SW1',1,0),rtr('r1','R1',2,0),rtr('isp','ISP',3,0)],
   [wire('c1','pc1','Cu1','sw1','Cu1',CAT),wire('c2','pc2','Cu1','sw1','Cu2',CAT),wire('c3','sw1','Cu24','r1','Cu1',CAT),wire('c4','r1','Cu2','isp','Cu1',CAT)]),{
   r1:'configure terminal\ninterface gi0/0/0\nip address 192.168.1.1 255.255.255.0\nip nat inside\nno shutdown\ninterface gi0/0/1\nip address 203.0.113.2 255.255.255.252\nip nat outside\nno shutdown\nexit\naccess-list 1 permit 192.168.1.0 0.0.0.255\nip nat inside source list 1 interface gi0/0/1 overload\nip route 0.0.0.0 0.0.0.0 203.0.113.1\nend',
   isp:'configure terminal\ninterface gi0/0/0\nip address 203.0.113.1 255.255.255.252\nno shutdown\ninterface loopback 0\nip address 198.51.100.1 255.255.255.255\nend'})},
 {id:'hsrp-uplink',title:'The gateway that forgets to step aside',
  story:'Two routers share one gateway address for the users, 10.10.10.1, with HSRP. R1 normally does the work and R2 waits. Last week R1 lost its internet link, yet users stayed on R1 and lost the internet, although R2 was fine.',
  facts:['R1 has priority 110, R2 the default 100. Both have preempt.','Each router has its own link to the provider, on Gi0/0/1.'],
  build:()=>configure(board([pc('pc1','PC1',0,0,'10.10.10.50','10.10.10.1'),sw('sw1','SW1',1,0),rtr('r1','R1',2,0),rtr('r2','R2',2,1),rtr('isp','ISP',3,0)],
   [wire('c1','pc1','Cu1','sw1','Cu1',CAT),wire('c2','sw1','Cu23','r1','Cu1',CAT),wire('c3','sw1','Cu24','r2','Cu1',CAT),wire('c4','r1','Cu2','isp','Cu1',CAT),wire('c5','r2','Cu2','isp','Cu2',CAT)]),{
   r1:'configure terminal\ninterface gi0/0/0\nip address 10.10.10.2 255.255.255.0\nstandby 10 ip 10.10.10.1\nstandby 10 priority 110\nstandby 10 preempt\nno shutdown\ninterface gi0/0/1\nip address 203.0.113.2 255.255.255.252\nno shutdown\nexit\nip route 0.0.0.0 0.0.0.0 203.0.113.1\nend',
   r2:'configure terminal\ninterface gi0/0/0\nip address 10.10.10.3 255.255.255.0\nstandby 10 ip 10.10.10.1\nstandby 10 preempt\nno shutdown\ninterface gi0/0/1\nip address 203.0.113.6 255.255.255.252\nno shutdown\nexit\nip route 0.0.0.0 0.0.0.0 203.0.113.5\nend',
   isp:'configure terminal\ninterface gi0/0/0\nip address 203.0.113.1 255.255.255.252\nno shutdown\ninterface gi0/0/1\nip address 203.0.113.5 255.255.255.252\nno shutdown\nexit\nip route 10.10.10.0 255.255.255.0 203.0.113.2\nend'})},
 {id:'bundle-uplink',title:'Two cables acting as one',
  story:'Two switches are joined with two 1 Gb/s cables. Without a bundle, Spanning Tree would block one of them. The engineer wants both to carry traffic as one logical link (an EtherChannel) agreed with LACP.',
  facts:['Both ports of SW1 are set to mode passive, both ports of SW2 to mode active.','All four ports run at 1 Gb/s and carry the same VLANs.'],
  build:()=>configure(board([pc('pc1','PC1',0,0,'10.0.0.11'),sw('sw1','SW1',1,0),sw('sw2','SW2',2,0),pc('pc2','PC2',3,0,'10.0.0.12')],
   [wire('c1','pc1','Cu1','sw1','Cu1',CAT),wire('c2','sw1','Cu23','sw2','Cu23',CAT),wire('c3','sw1','Cu24','sw2','Cu24',CAT),wire('c4','sw2','Cu1','pc2','Cu1',CAT)]),{
   sw1:'configure terminal\ninterface range gi1/0/23 - 24\nchannel-group 1 mode passive\ninterface port-channel 1\nswitchport mode trunk\nend',
   sw2:'configure terminal\ninterface range gi1/0/23 - 24\nchannel-group 1 mode active\ninterface port-channel 1\nswitchport mode trunk\nend'})},
 {id:'twin-tenants',title:'Two companies, one router, same addresses',
  story:'A building router serves two tenants who both picked 10.10.10.0/24 for their PCs. They must never see each other. The router keeps a separate routing table for each tenant (a VRF).',
  facts:['VRF RED holds the ports facing tenant Red, VRF BLUE those facing tenant Blue.','Red also has a server network, 10.30.30.0/24.'],
  build:()=>configure(board([pc('rp','RED-PC',0,0,'10.10.10.11','10.10.10.1'),pc('bp','BLUE-PC',0,1,'10.10.10.11','10.10.10.1'),rtr('r1','BLDG-R1',1,0),srv('rs','RED-SRV',2,0,'10.30.30.10','10.30.30.1')],
   [wire('c1','rp','Cu1','r1','Cu1',CAT),wire('c2','bp','Cu1','r1','Cu3',CAT),wire('c3','r1','Cu2','rs','Cu2',CAT)]),{
   r1:'configure terminal\nvrf definition RED\naddress-family ipv4\nexit-address-family\nexit\nvrf definition BLUE\naddress-family ipv4\nexit-address-family\nexit\ninterface gi0/0/0\nvrf forwarding RED\nip address 10.10.10.1 255.255.255.0\nno shutdown\ninterface gi0/0/1\nvrf forwarding RED\nip address 10.30.30.1 255.255.255.0\nno shutdown\ninterface gi0/0/2\nvrf forwarding BLUE\nip address 10.10.10.1 255.255.255.0\nno shutdown\nend'})},
 {id:'ospf-areas',title:'Head office, a border router and a branch area',
  story:'A company splits OSPF into areas so a flapping branch link does not disturb everyone. CORE sits in area 0, BRANCH in area 10, and ABR joins the two. The branch has four service addresses, and CORE lists each one separately.',
  facts:['Four branch services use the addresses 10.10.0.1, 10.10.1.1, 10.10.2.1 and 10.10.3.1.','No summary has been configured yet.'],
  build:()=>configure(board([rtr('core','CORE',0,0),rtr('abr','ABR',1,0),rtr('br','BRANCH',2,0)],[wire('c1','core','Cu1','abr','Cu1',CAT),wire('c2','abr','Cu2','br','Cu1',CAT)]),{
   core:'configure terminal\ninterface gi0/0/0\nip address 172.16.0.1 255.255.255.252\nno shutdown\nexit\nrouter ospf 1\nrouter-id 1.1.1.1\nnetwork 172.16.0.0 0.0.0.3 area 0\nend',
   abr:'configure terminal\ninterface gi0/0/0\nip address 172.16.0.2 255.255.255.252\nno shutdown\ninterface gi0/0/1\nip address 172.16.10.1 255.255.255.252\nno shutdown\nexit\nrouter ospf 1\nrouter-id 2.2.2.2\nnetwork 172.16.0.0 0.0.0.3 area 0\nnetwork 172.16.10.0 0.0.0.3 area 10\nend',
   br:`configure terminal\ninterface gi0/0/0\nip address 172.16.10.2 255.255.255.252\nno shutdown\n${[0,1,2,3].map(n=>`interface loopback ${n}\nip address 10.10.${n}.1 255.255.255.255`).join('\n')}\nexit\nrouter ospf 1\nrouter-id 3.3.3.3\nnetwork 172.16.10.0 0.0.0.3 area 10\nnetwork 10.10.0.0 0.0.3.255 area 10\nend`})},
 {id:'two-providers',title:'Two internet providers, one preferred',
  story:'The company (AS 65010) buys internet from ISP-A and ISP-B. ISP-A is faster, so all outgoing traffic should use it while it works. EDGE-A and EDGE-B each talk to one provider and share what they learn with each other.',
  facts:['EDGE-A and EDGE-B are iBGP neighbors (same AS); each provider is an eBGP neighbor.','EDGE-A gives routes from ISP-A local preference 200. The default is 100.'],
  build:()=>configure(board([rtr('ea','EDGE-A',0,0),rtr('eb','EDGE-B',0,1),rtr('ia','ISP-A',1,0),rtr('ib','ISP-B',1,1)],
   [wire('c1','ea','Cu1','eb','Cu1',CAT),wire('c2','ea','Cu2','ia','Cu1',CAT),wire('c3','eb','Cu2','ib','Cu1',CAT)]),{
   ea:'configure terminal\ninterface gi0/0/0\nip address 10.0.0.1 255.255.255.252\nno shutdown\ninterface gi0/0/1\nip address 198.51.100.2 255.255.255.252\nno shutdown\nexit\nroute-map PREFER-A permit 10\nset local-preference 200\nexit\nrouter bgp 65010\nbgp router-id 10.0.0.1\nneighbor 198.51.100.1 remote-as 65100\nneighbor 198.51.100.1 route-map PREFER-A in\nneighbor 10.0.0.2 remote-as 65010\nneighbor 10.0.0.2 next-hop-self\nend',
   eb:'configure terminal\ninterface gi0/0/0\nip address 10.0.0.2 255.255.255.252\nno shutdown\ninterface gi0/0/1\nip address 203.0.113.2 255.255.255.252\nno shutdown\nexit\nrouter bgp 65010\nbgp router-id 10.0.0.2\nneighbor 203.0.113.1 remote-as 65200\nneighbor 10.0.0.1 remote-as 65010\nneighbor 10.0.0.1 next-hop-self\nend',
   ia:'configure terminal\ninterface gi0/0/0\nip address 198.51.100.1 255.255.255.252\nno shutdown\ninterface loopback 8\nip address 8.8.8.1 255.255.255.0\nexit\nrouter bgp 65100\nbgp router-id 198.51.100.1\nneighbor 198.51.100.2 remote-as 65010\nnetwork 8.8.8.0 mask 255.255.255.0\nend',
   ib:'configure terminal\ninterface gi0/0/0\nip address 203.0.113.1 255.255.255.252\nno shutdown\ninterface loopback 8\nip address 8.8.8.1 255.255.255.0\nexit\nrouter bgp 65200\nbgp router-id 203.0.113.1\nneighbor 203.0.113.2 remote-as 65010\nnetwork 8.8.8.0 mask 255.255.255.0\nend'})},
 {id:'ibgp-next-hop',title:'A route that is known but not used',
  story:'EDGE learned 8.8.8.0/24 from the provider and passed it to CORE. CORE lists the route, but never puts it in its routing table, so users behind CORE cannot reach it.',
  facts:['EDGE and CORE are iBGP neighbors in AS 65010. The provider is AS 65100.','CORE has no route to the provider link 198.51.100.0/30.'],
  build:()=>configure(board([rtr('core','CORE',0,0),rtr('edge','EDGE',1,0),rtr('isp','ISP',2,0)],[wire('c1','core','Cu1','edge','Cu1',CAT),wire('c2','edge','Cu2','isp','Cu1',CAT)]),{
   core:'configure terminal\ninterface gi0/0/0\nip address 10.0.0.1 255.255.255.252\nno shutdown\nexit\nrouter bgp 65010\nbgp router-id 10.0.0.1\nneighbor 10.0.0.2 remote-as 65010\nend',
   edge:'configure terminal\ninterface gi0/0/0\nip address 10.0.0.2 255.255.255.252\nno shutdown\ninterface gi0/0/1\nip address 198.51.100.2 255.255.255.252\nno shutdown\nexit\nrouter bgp 65010\nbgp router-id 10.0.0.2\nneighbor 198.51.100.1 remote-as 65100\nneighbor 10.0.0.1 remote-as 65010\nend',
   isp:'configure terminal\ninterface gi0/0/0\nip address 198.51.100.1 255.255.255.252\nno shutdown\ninterface loopback 8\nip address 8.8.8.1 255.255.255.0\nexit\nrouter bgp 65100\nbgp router-id 198.51.100.1\nneighbor 198.51.100.2 remote-as 65010\nnetwork 8.8.8.0 mask 255.255.255.0\nend'})},
 {id:'eigrp-backup',title:'A spare path, ready or not',
  story:'R1 can reach the server network behind R4 through R2 or through R3. EIGRP uses the better path and may keep the other as a ready backup, called a feasible successor, so a failure costs no waiting time.',
  facts:['The path through R2 is all 1 Gb/s. The link from R1 to R3 was slowed with bandwidth 100000 (100 Mb/s).','A backup is only allowed when the neighbor\'s own distance is smaller than R1\'s best distance.'],
  build:()=>configure(board([rtr('r1','R1',0,0),rtr('r2','R2',1,0),rtr('r3','R3',1,1),rtr('r4','R4',2,0)],
   [wire('c1','r1','Cu1','r2','Cu1',CAT),wire('c2','r1','Cu2','r3','Cu1',CAT),wire('c3','r2','Cu2','r4','Cu1',CAT),wire('c4','r3','Cu2','r4','Cu2',CAT)]),{
   r1:'configure terminal\ninterface gi0/0/0\nip address 10.0.12.1 255.255.255.252\nno shutdown\ninterface gi0/0/1\nip address 10.0.13.1 255.255.255.252\nbandwidth 100000\nno shutdown\nexit\nrouter eigrp 100\nnetwork 10.0.0.0 0.0.255.255\nend',
   r2:'configure terminal\ninterface gi0/0/0\nip address 10.0.12.2 255.255.255.252\nno shutdown\ninterface gi0/0/1\nip address 10.0.24.1 255.255.255.252\nno shutdown\nexit\nrouter eigrp 100\nnetwork 10.0.0.0 0.0.255.255\nend',
   r3:'configure terminal\ninterface gi0/0/0\nip address 10.0.13.2 255.255.255.252\nno shutdown\ninterface gi0/0/1\nip address 10.0.34.1 255.255.255.252\nno shutdown\nexit\nrouter eigrp 100\nnetwork 10.0.0.0 0.0.255.255\nend',
   r4:'configure terminal\ninterface gi0/0/0\nip address 10.0.24.2 255.255.255.252\nno shutdown\ninterface gi0/0/1\nip address 10.0.34.2 255.255.255.252\nno shutdown\ninterface loopback 0\nip address 10.50.0.1 255.255.255.0\nexit\nrouter eigrp 100\nnetwork 10.0.0.0 0.0.255.255\nnetwork 10.50.0.0 0.0.0.255\nend'})},
 {id:'ospf-quiet',title:'Two routers that will not become neighbors',
  story:'R1 and R2 are cabled together and can ping each other, but OSPF shows no neighbor on either side, so neither learns the other\'s networks.',
  facts:['The link between them is 10.0.12.0/30 and is up on both ends.','A new engineer typed the OSPF settings on R2 yesterday.'],
  build:()=>configure(board([rtr('r1','R1',0,0),rtr('r2','R2',1,0)],[wire('c1','r1','Cu1','r2','Cu1',CAT)]),{
   r1:'configure terminal\ninterface gi0/0/0\nip address 10.0.12.1 255.255.255.252\nno shutdown\ninterface loopback 0\nip address 1.1.1.1 255.255.255.255\nexit\nrouter ospf 1\nrouter-id 1.1.1.1\nnetwork 10.0.12.0 0.0.0.3 area 0\nnetwork 1.1.1.1 0.0.0.0 area 0\nend',
   r2:'configure terminal\ninterface gi0/0/0\nip address 10.0.12.2 255.255.255.252\nno shutdown\ninterface loopback 0\nip address 2.2.2.2 255.255.255.255\nexit\nrouter ospf 1\nrouter-id 2.2.2.2\nnetwork 10.0.12.0 0.0.0.3 area 1\nnetwork 2.2.2.2 0.0.0.0 area 0\nend'})},
 {id:'branch-tunnel',title:'Two offices joined over the internet',
  story:'Head office and a branch each have an internet link. A GRE tunnel makes them look directly connected, so private addresses can travel between them wrapped inside packets with public addresses.',
  facts:['The tunnel network is 10.255.0.0/30. The public addresses are 198.51.100.2 and 203.0.113.2.','OSPF runs inside the tunnel and carries the office networks.'],
  build:()=>configure(board([pc('p1','HQ-PC',0,0,'10.1.1.10','10.1.1.1'),rtr('hq','HQ',1,0),rtr('isp','ISP',2,0),rtr('br','BRANCH',3,0),pc('p2','BR-PC',4,0,'10.2.2.10','10.2.2.1')],
   [wire('c1','p1','Cu1','hq','Cu2',CAT),wire('c2','hq','Cu1','isp','Cu1',CAT),wire('c3','isp','Cu2','br','Cu1',CAT),wire('c4','br','Cu2','p2','Cu1',CAT)]),{
   isp:'configure terminal\ninterface gi0/0/0\nip address 198.51.100.1 255.255.255.252\nno shutdown\ninterface gi0/0/1\nip address 203.0.113.1 255.255.255.252\nno shutdown\nend',
   hq:'configure terminal\ninterface gi0/0/0\nip address 198.51.100.2 255.255.255.252\nno shutdown\ninterface gi0/0/1\nip address 10.1.1.1 255.255.255.0\nno shutdown\nexit\nip route 0.0.0.0 0.0.0.0 198.51.100.1\ninterface tunnel 0\nip address 10.255.0.1 255.255.255.252\ntunnel source gi0/0/0\ntunnel destination 203.0.113.2\nexit\nrouter ospf 1\nrouter-id 1.1.1.1\nnetwork 10.255.0.0 0.0.0.3 area 0\nnetwork 10.1.1.0 0.0.0.255 area 0\nend',
   br:'configure terminal\ninterface gi0/0/0\nip address 203.0.113.2 255.255.255.252\nno shutdown\ninterface gi0/0/1\nip address 10.2.2.1 255.255.255.0\nno shutdown\nexit\nip route 0.0.0.0 0.0.0.0 203.0.113.1\ninterface tunnel 0\nip address 10.255.0.2 255.255.255.252\ntunnel source gi0/0/0\ntunnel destination 198.51.100.2\nexit\nrouter ospf 1\nrouter-id 2.2.2.2\nnetwork 10.255.0.0 0.0.0.3 area 0\nnetwork 10.2.2.0 0.0.0.255 area 0\nend'})},
 {id:'eos-clos',title:'Two spines, two leaves',
  story:'A small data center connects every leaf switch to every spine switch. There is no Spanning Tree between them: each link is routed, and BGP tells every switch where the server networks are. Two equal paths exist between any two leaves.',
  facts:['Both spines use AS 65000. LEAF-1 is AS 65101, LEAF-2 is AS 65102.','Servers behind LEAF-1 are in 10.1.1.0/24, behind LEAF-2 in 10.1.2.0/24.'],
  build:()=>configure(board([spine('s1','SPINE-1',0,0),spine('s2','SPINE-2',1,0),leaf('l1','LEAF-1',0,1),leaf('l2','LEAF-2',1,1),srv('a','SRV-A',0,2,'10.1.1.10','10.1.1.1',{optics:{Fo1:'SR'}}),srv('b','SRV-B',1,2,'10.1.2.10','10.1.2.1',{optics:{Fo1:'SR'}})],
   [wire('c1','l1','Fo49','s1','Fo1','mpo12-om4'),wire('c2','l1','Fo50','s2','Fo1','mpo12-om4'),wire('c3','l2','Fo49','s1','Fo2','mpo12-om4'),wire('c4','l2','Fo50','s2','Fo2','mpo12-om4'),wire('c5','a','Fo1','l1','Fo1',MM),wire('c6','b','Fo1','l2','Fo1',MM)]),{
   ...Object.fromEntries([1,2].map(n=>[`s${n}`,`configure\nip routing\ninterface Loopback0\nip address 10.255.0.${n}/32\n${[1,2].map(l=>`interface Ethernet${l}/1\nno switchport\nip address 10.0.${n}${l}.0/31`).join('\n')}\nrouter bgp 65000\nrouter-id 10.255.0.${n}\nneighbor 10.0.${n}1.1 remote-as 65101\nneighbor 10.0.${n}2.1 remote-as 65102\nend`])),
   ...Object.fromEntries([1,2].map(l=>[`l${l}`,`configure\nip routing\nvlan 10\nname SERVERS\ninterface Ethernet1\nswitchport mode access\nswitchport access vlan 10\ninterface Vlan10\nip address 10.1.${l}.1/24\ninterface Loopback0\nip address 10.255.0.1${l}/32\n${[1,2].map(n=>`interface Ethernet${48+n}/1\nno switchport\nip address 10.0.${n}${l}.1/31`).join('\n')}\nrouter bgp 6510${l}\nrouter-id 10.255.0.1${l}\nmaximum-paths 2\n${[1,2].map(n=>`neighbor 10.0.${n}${l}.0 remote-as 65000`).join('\n')}\nnetwork 10.1.${l}.0/24\nend`]))})},
 {id:'eos-mlag',title:'One server, two switches, one bundle',
  story:'A server has two network cables, one to LEAF-1 and one to LEAF-2, so either switch can fail. MLAG makes the two switches look like a single switch to the server, which then bundles both cables.',
  facts:['LEAF-1 and LEAF-2 talk to each other over the peer link, using VLAN 4094.','The server sees one LACP partner although there are two switches.'],
  build:()=>configure(board([leaf('l1','LEAF-1',0,0),leaf('l2','LEAF-2',1,0),srv('s','SRV-1',0,1,'10.1.10.10',undefined,{optics:{Fo1:'SR',Fo2:'SR'},net:{host:{mode:'static',ip:'10.1.10.10',mask:'255.255.255.0'},hostExtra:{bond:{name:'bond0',mode:'802.3ad',members:['Fo1','Fo2']}}}})],
   [wire('c1','l1','Fo49','l2','Fo49','mpo12-om4'),wire('c2','l1','Fo50','l2','Fo50','mpo12-om4'),wire('c3','s','Fo1','l1','Fo1',MM),wire('c4','s','Fo2','l2','Fo1',MM)]),Object.fromEntries([1,2].map(n=>[`l${n}`,`configure\nvlan 10\nname SERVERS\nvlan 4094\nexit\nno spanning-tree vlan-id 4094\ninterface range Ethernet49/1, Ethernet50/1\nchannel-group 1000 mode active\ninterface Port-Channel1000\nswitchport mode trunk\ninterface Vlan4094\nip address 10.255.255.${n}/30\nmlag configuration\ndomain-id RACK1\nlocal-interface Vlan4094\npeer-address 10.255.255.${3-n}\npeer-link Port-Channel1000\nexit\ninterface Ethernet1\nchannel-group 10 mode active\ninterface Port-Channel10\nswitchport access vlan 10\nmlag 10\nend`])))},
 ...(['eos-vxlan','eos-vni'] as const).map((id):Situation=>({id,title:id==='eos-vxlan'?'One VLAN stretched over a routed network':'A stretched VLAN that stops at the second leaf',
  story:id==='eos-vxlan'?'Two servers in different racks must be in the same VLAN, but the racks are joined by routed links. VXLAN wraps the VLAN 10 frames in ordinary IP packets between the two leaf switches, and EVPN tells each leaf which servers sit behind the other.'
   :'The same design as many others in this data center: VLAN 10 is carried between two racks with VXLAN and EVPN. The BGP session between the leaves is up, the underlay is fine, yet the two servers cannot reach each other.',
  facts:id==='eos-vxlan'?['LEAF-1 uses its own Loopback1, 10.255.0.11, as its end of the tunnel.','VLAN 10 uses VXLAN network number (VNI) 10010 on both leaves. The server addresses are in 10.10.10.0/24.']
   :['The tunnel endpoints are 10.255.0.11 and 10.255.0.12, and they can ping each other.','LEAF-2 was configured by hand from a printed sheet.'],
  build:()=>configure(board([srv('a','SRV-A',0,2,'10.10.10.11',undefined,{optics:{Fo1:'SR'}}),leaf('l1','LEAF-1',0,1),spine('sp','SPINE-1',1,0),leaf('l2','LEAF-2',2,1),srv('b','SRV-B',2,2,'10.10.10.12',undefined,{optics:{Fo1:'SR'}})],
   [wire('c1','a','Fo1','l1','Fo1',MM),wire('c2','l1','Fo49','sp','Fo1','mpo12-om4'),wire('c3','sp','Fo2','l2','Fo49','mpo12-om4'),wire('c4','l2','Fo1','b','Fo1',MM)]),{
   sp:'configure\nip routing\ninterface Loopback0\nip address 10.255.0.1/32\ninterface Ethernet1/1\nno switchport\nmtu 9214\nip address 172.16.1.1/30\ninterface Ethernet2/1\nno switchport\nmtu 9214\nip address 172.16.2.1/30\nrouter ospf 1\nrouter-id 10.255.0.1\nnetwork 172.16.0.0/16 area 0\nnetwork 10.255.0.1/32 area 0\nend',
   ...Object.fromEntries([1,2].map(n=>[`l${n}`,`configure\nip routing\nvlan 10\nname APP\ninterface Ethernet1\nswitchport mode access\nswitchport access vlan 10\ninterface Loopback1\nip address 10.255.0.1${n}/32\ninterface Ethernet49/1\nno switchport\nmtu 9214\nip address 172.16.${n}.2/30\nrouter ospf 1\nrouter-id 10.255.0.1${n}\nnetwork 172.16.${n}.0/30 area 0\nnetwork 10.255.0.1${n}/32 area 0\ninterface Vxlan1\nvxlan source-interface Loopback1\nvxlan vlan 10 vni ${id==='eos-vni'&&n===2?10100:10010}\nrouter bgp 65000\nrouter-id 10.255.0.1${n}\nneighbor 10.255.0.1${3-n} remote-as 65000\nneighbor 10.255.0.1${3-n} update-source Loopback1\nneighbor 10.255.0.1${3-n} send-community extended\nvlan 10\nrd 10.255.0.1${n}:10010\nroute-target both 10:10010\nredistribute learned\nexit\naddress-family evpn\nneighbor 10.255.0.1${3-n} activate\nend`]))})})),
];
/** The port name as the device's own output abbreviates it: Gi0/0/0, Te1/1/1, Et49/1, eth0. */
export function shortPortLabel(b:Board,id:string,port:string):string{
 const d=b.devices.find(x=>x.id===id)!,n=portDisplayName(d,port);
 return n.replace(/^TenGigabitEthernet/,'Te').replace(/^GigabitEthernet/,'Gi').replace(/^Ethernet/,'Et');
}
export const situationById=(id?:string)=>SITUATIONS.find(s=>s.id===id);
