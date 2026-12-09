/* v45 lab builders shared by the protocol tests and the diagnosis tests. */
import {newLab,rtr,host,wire,lo,ospf,bgp,ifc,patchNet,setDev,type Lab} from './net-v45-kit.ts';
import {place,cable} from './scenario-net-kit.ts';
export const G='239.1.1.1';
/** AS100: R1 (core) – R2 – R3 in OSPF (loopbacks 1.1.1.x), iBGP R2↔R1 and R3↔R1 over loopbacks (no R2↔R3 session);
    R2 eBGP ISP-A (AS200), R3 eBGP ISP-B (AS300); both ISPs originate 203.0.113.0/24, ISP-A also 203.0.114.0/24. */
export function bgpLab(o:{nhs?:boolean;rr?:boolean;ispBAs?:number}={}):Lab{const L=newLab();
 for(const n of ['R1','R2','R3','ISP-A','ISP-B'])rtr(L,n);
 wire(L,'R1','Cu1','R2','Cu1','10.0.12.0');wire(L,'R1','Cu2','R3','Cu1','10.0.13.0');wire(L,'R2','Cu2','R3','Cu2','10.0.23.0');
 wire(L,'ISP-A','Cu1','R2','Cu3','192.0.2.0');wire(L,'ISP-B','Cu1','R3','Cu3','198.51.100.0');
 lo(L,'r1','0','1.1.1.1');lo(L,'r2','0','1.1.1.2');lo(L,'r3','0','1.1.1.3');lo(L,'r1','1','10.100.0.1','255.255.255.0');
 lo(L,'isp-a','1','203.0.113.1','255.255.255.0');lo(L,'isp-b','1','203.0.113.1','255.255.255.0');lo(L,'isp-a','2','203.0.114.1','255.255.255.0');
 for(const [id,rid] of [['r1','1.1.1.1'],['r2','1.1.1.2'],['r3','1.1.1.3']])ospf(L,id,rid,[['10.0.0.0','0.255.255.255'],['1.1.1.0','0.0.0.255']]);
 const ib=(ip:string)=>({ip,remoteAs:100,updateSource:'Loopback0',sendCommunity:'both',...(o.nhs?{nextHopSelf:true}:{})});
 bgp(L,'r1',{asn:100,routerId:'1.1.1.1',neighbors:[{...ib('1.1.1.2'),...(o.rr?{routeReflectorClient:true}:{}),nextHopSelf:undefined},{...ib('1.1.1.3'),...(o.rr?{routeReflectorClient:true}:{}),nextHopSelf:undefined}],networks:[{prefix:'10.100.0.0',mask:'255.255.255.0'}]});
 bgp(L,'r2',{asn:100,routerId:'1.1.1.2',neighbors:[ib('1.1.1.1'),{ip:'192.0.2.1',remoteAs:200}]});
 bgp(L,'r3',{asn:100,routerId:'1.1.1.3',neighbors:[ib('1.1.1.1'),{ip:'198.51.100.1',remoteAs:o.ispBAs??300}]});
 bgp(L,'isp-a',{asn:200,routerId:'9.9.9.1',neighbors:[{ip:'192.0.2.2',remoteAs:100,sendCommunity:'both'}],networks:[{prefix:'203.0.113.0',mask:'255.255.255.0'},{prefix:'203.0.114.0',mask:'255.255.255.0'}]});
 bgp(L,'isp-b',{asn:o.ispBAs??300,routerId:'9.9.9.2',neighbors:[{ip:'198.51.100.2',remoteAs:100}],networks:[{prefix:'203.0.113.0',mask:'255.255.255.0'}]});
 return L;}
/** CE1/CE3 — PE1 — P — PE2 — CE2/CE4. VRF A (RT 100:1): CE1 10.1.1.0/24 ↔ CE2 10.2.2.0/24. VRF B (RT 100:2): CE3 and CE4 reuse
    the very same prefixes. Core: OSPF + `mpls ip`, iBGP PE1↔PE2 over loopbacks with address-family vpnv4. */
/** wan: the CEs also advertise their PE–CE link (so traffic sourced from it, e.g. an unsourced ping, has a way back) */
export function l3vpn(o:{wan?:boolean}={}):Lab{const L=newLab();for(const n of ['CE1','CE2','CE3','CE4','PE1','P','PE2'])rtr(L,n);
 wire(L,'PE1','Cu1','P','Cu1','10.0.1.0',{mpls:true});wire(L,'P','Cu2','PE2','Cu1','10.0.2.0',{mpls:true});
 lo(L,'pe1','0','2.2.2.1');lo(L,'p','0','2.2.2.9');lo(L,'pe2','0','2.2.2.2');
 for(const [id,rid] of [['pe1','2.2.2.1'],['p','2.2.2.9'],['pe2','2.2.2.2']])ospf(L,id,rid,[['10.0.0.0','0.255.255.255'],['2.2.2.0','0.0.0.255']]);
 wire(L,'PE1','Cu2','CE1','Cu1','172.16.1.0');wire(L,'PE1','Cu3','CE3','Cu1','172.16.1.4');wire(L,'PE2','Cu2','CE2','Cu1','172.16.2.0');wire(L,'PE2','Cu3','CE4','Cu1','172.16.2.4');
 ifc(L,'pe1','Cu2',{vrf:'A'});ifc(L,'pe1','Cu3',{vrf:'B'});ifc(L,'pe2','Cu2',{vrf:'A'});ifc(L,'pe2','Cu3',{vrf:'B'});
 for(const pe of ['pe1','pe2'])patchNet(L,pe,n=>{n.vrfs={A:{rd:pe==='pe1'?'100:11':'100:21',rtImport:['100:1'],rtExport:['100:1']},B:{rd:pe==='pe1'?'100:12':'100:22',rtImport:['100:2'],rtExport:['100:2']}};});
 const ce=(id:string,as:number,pe:string,lan:string)=>{lo(L,id,'1',lan,'255.255.255.0');bgp(L,id,{asn:as,routerId:lan,neighbors:[{ip:pe,remoteAs:100}],networks:[{prefix:lan.replace(/\.1$/,'.0'),mask:'255.255.255.0'}]});};
 ce('ce1',65001,'172.16.1.1','10.1.1.1');ce('ce3',65003,'172.16.1.5','10.1.1.1');ce('ce2',65002,'172.16.2.1','10.2.2.1');ce('ce4',65004,'172.16.2.5','10.2.2.1');
 bgp(L,'pe1',{asn:100,routerId:'2.2.2.1',neighbors:[{ip:'2.2.2.2',remoteAs:100,updateSource:'Loopback0'}],networks:[],vpnv4:{neighbors:['2.2.2.2']},vrfs:{A:{neighbors:[{ip:'172.16.1.2',remoteAs:65001}]},B:{neighbors:[{ip:'172.16.1.6',remoteAs:65003}]}}});
 bgp(L,'pe2',{asn:100,routerId:'2.2.2.2',neighbors:[{ip:'2.2.2.1',remoteAs:100,updateSource:'Loopback0'}],networks:[],vpnv4:{neighbors:['2.2.2.1']},vrfs:{A:{neighbors:[{ip:'172.16.2.2',remoteAs:65002}]},B:{neighbors:[{ip:'172.16.2.6',remoteAs:65004}]}}});
 if(o.wan)for(const [id,n] of [['ce1','172.16.1.0'],['ce2','172.16.2.0'],['ce3','172.16.1.4'],['ce4','172.16.2.4']] as const)patchNet(L,id,x=>{(x.bgp as unknown as {networks:{prefix:string;mask:string}[]}).networks.push({prefix:n,mask:'255.255.255.252'});});
 return L;}
export function nacLab(o:{sysAuth?:boolean;key?:string;authz?:boolean}={}):Lab{const L=newLab();place(L,'switch','SW','c9300-48p' as never);setDev(L,'sw',d=>{d.name='SW';});
 host(L,'PC1','10.20.20.11','10.20.20.1');host(L,'PC2','10.99.0.12','10.99.0.1');host(L,'PR','10.10.10.13','10.10.10.1');host(L,'PC4','10.99.0.14','10.99.0.1');host(L,'PC5','10.10.10.15','10.10.10.1');host(L,'ISE','10.100.0.10','10.100.0.1');
 const ports=[['pc1','Cu1'],['pc2','Cu2'],['pr','Cu3'],['pc4','Cu4'],['pc5','Cu5'],['ise','Cu24']] as const;for(const [h,p] of ports)cable(L,h,'Cu1','sw',p);
 setDev(L,'sw',d=>{d.portProfiles={Cu1:{mode:'access',vlan:10},Cu2:{mode:'access',vlan:10},Cu3:{mode:'access',vlan:10},Cu4:{mode:'access',vlan:10},Cu5:{mode:'access',vlan:10},Cu24:{mode:'access',vlan:100}} as never;
  d.net={...(d.net??{}),hostname:'SW',ipRouting:true,vlans:{'10':'DATA','20':'STAFF','99':'GUEST','100':'SERVERS'},svis:{'10':{ip:'10.10.10.1',mask:'255.255.255.0'},'20':{ip:'10.20.20.1',mask:'255.255.255.0'},'99':{ip:'10.99.0.1',mask:'255.255.255.0'},'100':{ip:'10.100.0.1',mask:'255.255.255.0'}},
   aaa:{newModel:true,dot1x:['group radius'],...(o.authz!==false?{authz:{network:['group radius']}}:{})},radius:{servers:[{name:'ISE',ip:'10.100.0.10',key:o.key??'S3cret'}]},...(o.sysAuth!==false?{dot1xSystemAuth:true}:{})} as never;});
 ifc(L,'sw','Cu1',{auth:{control:'auto',dot1x:true,mab:true}});ifc(L,'sw','Cu2',{auth:{control:'auto',dot1x:true,failVlan:99}});ifc(L,'sw','Cu3',{auth:{control:'auto',dot1x:true,mab:true}});
 ifc(L,'sw','Cu4',{auth:{control:'auto',dot1x:true,mab:true,guestVlan:99}});ifc(L,'sw','Cu5',{auth:{control:'auto',dot1x:true}});
 patchNet(L,'pc1',n=>{(n.host as Record<string,unknown>).dot1x={user:'alice',password:'pa55',eap:'peap'};});patchNet(L,'pc2',n=>{(n.host as Record<string,unknown>).dot1x={user:'bob',password:'wrong',eap:'peap'};});
 patchNet(L,'pc5',n=>{(n.host as Record<string,unknown>).dot1x={user:'carol',password:'c4rol',eap:'peap'};});
 patchNet(L,'ise',n=>{n.services={radius:{clients:[{ip:'10.100.0.1',key:'S3cret'}],users:[{user:'alice',password:'pa55',vlan:20},{user:'bob',password:'b0b'},{user:'carol',password:'c4rol'}],mab:[]}} as never;});
 // the printer's MAC goes into the MAB database (as an admin would copy it from `show access-session`)
 const prMac=L.rt.authSessions!(L.b,'sw').find(s=>s.port==='Cu3')!.mac;patchNet(L,'ise',n=>{((n.services as {radius:{mab:{mac:string;vlan?:number}[]}}).radius.mab).push({mac:prMac,vlan:10});});
 return L;}
/** SRC + RX3 on SW-A behind R1; R1 – R2 (RP 2.2.2.2) – R3; RX1, RX2 and a non-member NM on SW-B behind R3. OSPF everywhere. */
export function mlab(o:{rp3?:boolean;pimR2toR3?:boolean;snoopB?:boolean}={}):Lab{const L=newLab();for(const n of ['R1','R2','R3'])rtr(L,n);
 place(L,'switch','SW-A','c9300-48p' as never);place(L,'switch','SW-B','c9300-48p' as never);setDev(L,'sw-a',d=>{d.name='SW-A';});setDev(L,'sw-b',d=>{d.name='SW-B';if(o.snoopB===false)d.net={...(d.net??{}),igmpSnooping:false} as never;});
 host(L,'SRC','10.1.0.10','10.1.0.1');host(L,'RX3','10.1.0.13','10.1.0.1');host(L,'RX1','10.3.0.11','10.3.0.1');host(L,'RX2','10.3.0.12','10.3.0.1');host(L,'NM','10.3.0.20','10.3.0.1');
 cable(L,'src','Cu1','sw-a','Cu1');cable(L,'rx3','Cu1','sw-a','Cu2');cable(L,'r1','Cu2','sw-a','Cu24');cable(L,'rx1','Cu1','sw-b','Cu1');cable(L,'rx2','Cu1','sw-b','Cu2');cable(L,'nm','Cu1','sw-b','Cu3');cable(L,'r3','Cu2','sw-b','Cu24');
 wire(L,'R1','Cu1','R2','Cu1','10.0.12.0',{pim:'sparse-mode'});wire(L,'R2','Cu2','R3','Cu1','10.0.23.0',{pim:'sparse-mode'});
 ifc(L,'r1','Cu2',{ip:'10.1.0.1',mask:'255.255.255.0',pim:'sparse-mode'});ifc(L,'r3','Cu2',{ip:'10.3.0.1',mask:'255.255.255.0',pim:'sparse-mode'});
 if(o.pimR2toR3===false)ifc(L,'r2','Cu2',{pim:undefined});
 lo(L,'r1','0','1.1.1.1');lo(L,'r2','0','2.2.2.2','255.255.255.255',{pim:'sparse-mode'});lo(L,'r3','0','3.3.3.3');
 for(const [id,rid] of [['r1','1.1.1.1'],['r2','2.2.2.2'],['r3','3.3.3.3']])ospf(L,id,rid,[['10.0.0.0','0.255.255.255'],[rid,'0.0.0.0']]);
 for(const id of ['r1','r2','r3'])patchNet(L,id,n=>{n.multicastRouting=true;if(id!=='r3'||o.rp3!==false)n.pimRp={address:'2.2.2.2'};});
 for(const h of ['rx1','rx2','rx3'])patchNet(L,h,n=>{(n.host as Record<string,unknown>).igmpJoins=[G];});
 return L;}
