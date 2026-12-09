/* Scenario: campus 802.1X network access control (v45).

   Every access port authenticates before it forwards. A managed PC with valid credentials passes 802.1X and RADIUS puts
   it in VLAN 10. The IP phone and the printer have no supplicant, so MAB (their MAC address) lets them in to VLAN 20 and
   VLAN 40. A laptop whose user is unknown is rejected and lands in the guest VLAN 900, which reaches only its gateway —
   never the servers. If RADIUS stops answering, new sessions go to the critical VLAN 950.

     PC-1 (alice) ─┐
     PC-2 (bob?) ──┤
     PHONE-1 ──────┼─ ACC-1 ═ trunk ═ CORE-1 ─┬─ RADIUS-1 (VLAN 99)
     PRN-1 ────────┘                          └─ SRV-1    (VLAN 50)

   Both switches are configured by typing IOS-XE through the lab's CLI; the RADIUS server's user and MAB tables are its
   own service settings (like any server). Stable names: CORE-1, ACC-1, RADIUS-1, SRV-1, PC-1, PC-2, PHONE-1, PRN-1. */
import type {PlanRequest} from '../types.ts';
import type {Board} from '../../board.ts';
import type {Check} from '../verify.ts';
import {Kit} from '../kit.ts';
import {draft,mk,typeConfig,ifName,resetP2p,type Draft,type M} from './common.ts';
import {createNetRuntime} from '../../net/engine.ts';

const SW:M={kind:'switch',modelKey:'c9300-48p',label:'Cisco Catalyst C9300-48P'};
const SRV:M={kind:'server',modelKey:'r760',label:'Dell PowerEdge R760'};
const PC:M={kind:'workstation',modelKey:'optiplex-7010t',label:'Dell OptiPlex 7010 Tower'};
const PHONE:M={kind:'phone',modelKey:'cp-8841',label:'Cisco IP Phone 8841'};
export const VL={DATA:10,VOICE:20,DEVICES:40,SERVERS:50,MGMT:99,GUEST:900,CRITICAL:950} as const;
export const RADIUS_KEY='Lab-Radius1';
const NAMES:Record<number,string>={10:'DATA',20:'VOICE',40:'DEVICES',50:'SERVERS',99:'MGMT',900:'GUEST',950:'CRITICAL'};
const net=(v:number)=>`10.0.${v===900?190:v===950?195:v}`; // 10.0.10.0/24 … guest 10.0.190.0/24, critical 10.0.195.0/24

export function planDot1xNac(req:PlanRequest):Draft&{extra:(b:Board)=>Check[]}{
 resetP2p();
 const k=new Kit(),dr=draft(k);
 const idf=k.rack('IDF',{units:42}),mdf=k.rack('MDF',{units:42});
 // the access switch (where 802.1X happens) follows the vendor; the core stays a Catalyst 9300 in every variant.
 // Arista is not offered: this lab does not model RADIUS servers on EOS yet.
 const JUN=req.vendor==='juniper',ACC:M=JUN?{kind:'switch',modelKey:'ex4300-48p',label:'Juniper EX4300-48P'}:SW;
 const core=k.add('switch','CORE-1',900,200,{...mk(SW),rack:mdf}),acc=k.add('switch','ACC-1',900,460,{...mk(ACC),rack:idf});
 const radius=k.add('server','RADIUS-1',1300,120,{...mk(SRV),rack:mdf,net:{host:{mode:'static',ip:'10.0.99.20',mask:'255.255.255.0',gateway:'10.0.99.1'},
  services:{radius:{clients:[{ip:'10.0.99.2',key:RADIUS_KEY}],users:[{user:'alice',password:'Lab-Pass1',vlan:VL.DATA}],mab:[]}}} as never});
 const srv=k.add('server','SRV-1',1300,280,{...mk(SRV),rack:mdf,net:{host:{mode:'static',ip:'10.0.50.10',mask:'255.255.255.0',gateway:'10.0.50.1'},services:{http:{enabled:true}}} as never});
 const dhcp=(dot1x?:{user:string;password:string})=>({host:{mode:'dhcp',...(dot1x?{dot1x:{eap:'peap',...dot1x}}:{})}});
 const pc1=k.add('workstation','PC-1',600,700,{...mk(PC),net:dhcp({user:'alice',password:'Lab-Pass1'}) as never});
 const pc2=k.add('workstation','PC-2',780,700,{...mk(PC),net:dhcp({user:'bob',password:'Guess-123'}) as never});
 const phone=k.add('phone','PHONE-1',960,700,{...mk(PHONE),net:dhcp() as never});
 const prn=k.add('workstation','PRN-1',1140,700,{...mk(PC),net:dhcp() as never});

 const L=(a:string,z:string)=>k.link(a,z,['cat6-ethernet'],{conA:['RJ45'],conZ:['RJ45']});
 const up=L(acc,core),lr=L(radius,core),ls=L(srv,core);
 const lp=[pc1,pc2,phone,prn].map(h=>({h,l:L(h,acc)}));
 k.run('ACC-1','CORE-1','cat6-ethernet','The access switch trunks every VLAN — including guest and critical — to the core, which routes them.');
 k.run('PCs, phone, printer','ACC-1','cat6-ethernet','Every endpoint port starts unauthorised: nothing but EAPOL passes until 802.1X or MAB succeeds.');

 // ── core: VLAN gateways, DHCP, and a guest VLAN that can reach nothing internal
 const vlans=[VL.DATA,VL.VOICE,VL.DEVICES,VL.SERVERS,VL.MGMT,VL.GUEST,VL.CRITICAL];
 const vdef=vlans.flatMap(v=>[`vlan ${v}`,`name ${NAMES[v]}`,'exit']);
 const pools=[VL.DATA,VL.VOICE,VL.DEVICES,VL.GUEST,VL.CRITICAL].flatMap(v=>[`ip dhcp excluded-address ${net(v)}.1 ${net(v)}.9`,`ip dhcp pool ${NAMES[v]}`,`network ${net(v)}.0 255.255.255.0`,`default-router ${net(v)}.1`,'exit']);
 typeConfig(k,core,['ip routing',...vdef,...pools,
  // the guest gateway stays reachable (DHCP renewals, a portal, the "you are on guest" test); every other internal address does not
  'ip access-list extended GUEST-IN',`permit ip any host ${net(VL.GUEST)}.1`,'deny ip any 10.0.0.0 0.255.255.255','permit ip any any','exit',
  ...vlans.flatMap(v=>[`interface Vlan${v}`,`description ${NAMES[v]} gateway`,`ip address ${net(v)}.1 255.255.255.0`,...(v===VL.GUEST?['ip access-group GUEST-IN in']:[]),'no shutdown','exit']),
  `interface ${ifName(k,core,up.pz)}`,'description trunk to ACC-1','switchport mode trunk',`switchport trunk allowed vlan ${vlans.join(',')}`,'no shutdown','exit',
  `interface ${ifName(k,core,lr.pz)}`,'description RADIUS-1','switchport mode access',`switchport access vlan ${VL.MGMT}`,'no shutdown','exit',
  `interface ${ifName(k,core,ls.pz)}`,'description SRV-1','switchport mode access',`switchport access vlan ${VL.SERVERS}`,'no shutdown','exit']);

 // ── access: AAA towards RADIUS-1, then every endpoint port 802.1X first, MAB second, guest on failure
 const portAuth=(port:string,desc:string,multi=false)=>[`interface ${ifName(k,acc,port)}`,`description ${desc}`,'switchport mode access',`switchport access vlan ${VL.DATA}`,
  ...(multi?[`switchport voice vlan ${VL.VOICE}`,'authentication host-mode multi-domain']:[]),
  'authentication order dot1x mab','authentication priority dot1x mab',
  `authentication event fail action authorize vlan ${VL.GUEST}`,`authentication event no-response action authorize vlan ${VL.GUEST}`,`authentication event server dead action authorize vlan ${VL.CRITICAL}`,
  'authentication port-control auto','mab','dot1x pae authenticator','no shutdown','exit'];
 const accLines=()=>['aaa new-model','radius server RADIUS-1','address ipv4 10.0.99.20 auth-port 1812 acct-port 1813',`key ${RADIUS_KEY}`,'exit',
  'aaa group server radius NAC','server name RADIUS-1','exit','aaa authentication dot1x default group NAC','aaa authorization network default group NAC','dot1x system-auth-control',
  ...vdef,`interface Vlan${VL.MGMT}`,'description switch management (RADIUS source)','ip address 10.0.99.2 255.255.255.0','no shutdown','exit',`ip default-gateway 10.0.99.1`,
  `interface ${ifName(k,acc,up.pa)}`,'description trunk to CORE-1','switchport mode trunk',`switchport trunk allowed vlan ${vlans.join(',')}`,'no shutdown','exit',
  ...portAuth(lp[0].l.pz,'PC-1'),...portAuth(lp[1].l.pz,'PC-2'),...portAuth(lp[2].l.pz,'PHONE-1 (IP phone, MAB)'),...portAuth(lp[3].l.pz,'PRN-1 (printer)')];
 if(JUN){
  // Junos: VLANs by name, ethernet-switching on every port (the phone and printer ports sit in their VLANs: this lab
  // applies RADIUS-assigned VLANs on Junos only to 802.1X logins, not to MAB), an access profile pointing at RADIUS, and per-port 802.1X
  // with MAB (mac-radius), the guest VLAN for no supplicant, the reject VLAN for a failed login and the server-fail VLAN
  const N=(port:string)=>ifName(k,acc,port),ports=lp.map(x=>x.l.pz);
  typeConfig(k,acc,[...vlans.map(v=>`set vlans ${NAMES[v]} vlan-id ${v}`),`set vlans MGMT l3-interface irb.${VL.MGMT}`,
   `set interfaces irb unit ${VL.MGMT} family inet address 10.0.99.2/24`,'set routing-options static route 0.0.0.0/0 next-hop 10.0.99.1',
   `set interfaces ${N(up.pa)} description "trunk to CORE-1"`,`set interfaces ${N(up.pa)} unit 0 family ethernet-switching interface-mode trunk`,...vlans.map(v=>`set interfaces ${N(up.pa)} unit 0 family ethernet-switching vlan members ${NAMES[v]}`),
   ...ports.flatMap((p,i)=>[`set interfaces ${N(p)} description "${['PC-1','PC-2','PHONE-1 (IP phone, MAB)','PRN-1 (printer)'][i]}"`,`set interfaces ${N(p)} unit 0 family ethernet-switching interface-mode access`,`set interfaces ${N(p)} unit 0 family ethernet-switching vlan members ${['DATA','DATA','VOICE','DEVICES'][i]}`]),
   `set access radius-server 10.0.99.20 secret "${RADIUS_KEY}"`,'set access profile NAC authentication-order radius','set access profile NAC radius authentication-server 10.0.99.20',
   'set protocols dot1x authenticator authentication-profile-name NAC',
   ...ports.flatMap(p=>{const J=`set protocols dot1x authenticator interface ${N(p)}.0`;return [`${J} supplicant single`,`${J} mac-radius`,`${J} guest-vlan GUEST`,`${J} server-reject-vlan GUEST`,`${J} server-fail vlan-name CRITICAL`];})],{flavor:'junos'});
 }else typeConfig(k,acc,accLines());

 // ── the RADIUS server learns the phone's and the printer's MAC addresses: read them as the switch sees them
 // the design records the VLAN each port ends up in, so the lab's own health check reads the same answer the
 // switch gives (`show authentication sessions`) instead of the static access VLAN underneath it
 const sess=createNetRuntime().authSessions?.(k.b,acc)??[];
 const macAt=(port:string)=>sess.find(s=>s.port===port)?.mac??'';
 const rdev=k.b.devices.find(d=>d.id===radius)!;
 (rdev.net as {services:{radius:{mab:{mac:string;vlan?:number}[]}}}).services.radius.mab=[{mac:macAt(lp[2].l.pz),vlan:VL.VOICE},{mac:macAt(lp[3].l.pz),vlan:VL.DEVICES}].filter(m=>m.mac);
 {// re-read the sessions now that the MAB entries exist, and park each endpoint port in the VLAN it is authorised into
  const after=createNetRuntime().authSessions?.(k.b,acc)??[];
  for(const s2 of after)if(s2.vlan&&s2.vlan!==VL.DATA)k.access(acc,s2.port,s2.vlan);}

 for(const rk of k.b.racks)k.powerRack(rk.id);
 k.finishPower();k.opticItems();
 k.item('Core switch','switch',mk(SW),1,'Gateways and DHCP for every VLAN, and the guest ACL that keeps VLAN 900 out of the internal network.');
 k.item('Access switch','switch',mk(ACC),1,'802.1X then MAB on every endpoint port, RADIUS-assigned VLANs, guest and critical fallbacks.');
 k.item('RADIUS server','server',mk(SRV),1,'User accounts (802.1X) and MAC entries (MAB), each with the VLAN to assign.');
 k.item('File server','server',mk(SRV),1,'What an authorised user can reach and a guest cannot.');
 k.item('Desktop / printer stand-in','workstation',mk(PC),3,'PC-1 (valid account), PC-2 (unknown account) and PRN-1 (no supplicant; the catalog has no printer).');
 k.item('IP phone','phone',mk(PHONE),1,'No supplicant: let in by MAB, into the voice VLAN.');

 dr.title='Campus 802.1X network access control';
 dr.summary='Every access port authenticates before it forwards. PC-1 passes 802.1X and RADIUS places it in VLAN 10; the phone and the printer have no supplicant and are let in by MAB to VLAN 20 and VLAN 40; PC-2 is rejected and falls back to the guest / auth-fail VLAN 900, which cannot reach any internal address. When RADIUS stops answering, new sessions land in the critical VLAN instead of being locked out.';
 dr.topology='PC-1, PC-2, PHONE-1, PRN-1 ⇄ ACC-1 (802.1X / MAB) ⇄ CORE-1 ⇄ RADIUS-1, SRV-1';
 dr.vlans=vlans.map(v=>({id:v,name:NAMES[v],subnet:`${net(v)}.0/24`,gateway:`${net(v)}.1`,purpose:
  v===VL.DATA?'Authenticated users (assigned by RADIUS)':v===VL.VOICE?'IP phones (MAB)':v===VL.DEVICES?'Printers and other headless devices (MAB)':v===VL.SERVERS?'Servers':v===VL.MGMT?'Switch management and RADIUS':v===VL.GUEST?'Guest / auth-fail: a rejected or unknown endpoint lands here — its gateway only, no internal access':'Critical VLAN when RADIUS is unreachable'}));
 dr.rationale.push(
  '`authentication order dot1x mab` tries 802.1X first and falls back to MAB only when the endpoint never answers EAPOL — a PC with a supplicant is never let in by its MAC.',
  'The VLAN comes from RADIUS (Tunnel-Private-Group-ID), not from the port: move PC-1 to any port and it still lands in VLAN 10.',
  'A rejected login goes to the guest / auth-fail VLAN (900) rather than being shut out: the user can still reach a portal or a helpdesk, but the guest ACL keeps them off every internal subnet.',
  'The critical VLAN is the answer to "what if RADIUS is down?": without it, an outage of one server would stop every new login on the campus.',
  'MAB is the weakest method (a MAC can be copied), so MAB devices get their own VLANs with only the access they need.',
  'On a real desk the PC often plugs into the phone, and the port runs `authentication host-mode multi-domain` with a voice VLAN: one session for the phone (voice domain) and one for the PC (data domain). Here the phone has a port of its own.');
 dr.config.push(
  'ACC-1: `aaa new-model`, `radius server RADIUS-1` / `address ipv4 10.0.99.20 auth-port 1812 acct-port 1813` / `key …`, `aaa group server radius NAC`, `aaa authentication dot1x default group NAC`, `aaa authorization network default group NAC`, `dot1x system-auth-control`.',
  'ACC-1 endpoint ports: `authentication order dot1x mab`, `authentication event fail action authorize vlan 900`, `… server dead action authorize vlan 950`, `authentication port-control auto`, `mab`, `dot1x pae authenticator`; the phone takes VLAN 20 from RADIUS as its access VLAN.',
  'CORE-1: an SVI and a DHCP pool per VLAN, `ip access-group GUEST-IN in` on VLAN 900.',
  'RADIUS-1: client 10.0.99.2 with the shared key, user alice → VLAN 10, the phone\'s MAC → VLAN 20, the printer\'s MAC → VLAN 40.');
 dr.warnings.push('EAP is modelled as the outcome of the exchange (accept or reject); certificates, posture checks and change-of-authorisation are not simulated.');
 dr.scale={maxUsers:40,uplinkGbps:1,oversubscription:'1 Gb/s access uplink'};
 dr.dhcp.push(pc1,pc2,phone,prn);
 dr.probes.push(
  {label:'PC-1 (802.1X, VLAN 10) reaches the file server',from:pc1,to:{dev:srv},expect:'reach'},
  {label:'PC-2 (rejected into guest / auth-fail VLAN 900) cannot reach the file server',from:pc2,to:{dev:srv},expect:'block'},
  {label:'PRN-1 (MAB, VLAN 40) reaches its gateway',from:prn,to:`${net(VL.DEVICES)}.1`,expect:'reach'});
 const byName=(b:Board,n:string)=>b.devices.find(d=>d.name===n)?.id??'';
 const chk=(label:string,ok:boolean,detail:string):Check=>({label:ok?label:`${label} — ${detail}`,ok});
 const extra=(b:Board):Check[]=>{
  const s=createNetRuntime().authSessions?.(b,byName(b,'ACC-1'))??[];
  const at=(n:string)=>{const c=b.cables.find(x=>x.a.device===byName(b,n)||x.b.device===byName(b,n));const p=c?(c.a.device===byName(b,n)?c.b.port:c.a.port):'';return s.find(x=>x.port===p);};
  const one=(n:string,method:string,vlan:number,status='authorized')=>{const x=at(n);return chk(`${n}: ${method==='dot1x'?'802.1X':'MAB'} ${status} in VLAN ${vlan}`,Boolean(x&&x.method===method&&x.status===status&&x.vlan===vlan),x?`${x.method} ${x.status} VLAN ${x.vlan??'—'} (${x.reason})`:'no session');};
  const g=at('PC-2');
  return [one('PC-1','dot1x',VL.DATA),one('PHONE-1','mab',VL.VOICE),one('PRN-1','mab',VL.DEVICES),
   chk(`PC-2: rejected and placed in the guest / auth-fail VLAN ${VL.GUEST}`,Boolean(g&&g.vlan===VL.GUEST),g?`${g.method} ${g.status} VLAN ${g.vlan??'—'} (${g.reason})`:'no session')];};
 return Object.assign(dr,{extra});
}
export const DOT1X_NAC_DEVICES=['CORE-1','ACC-1','RADIUS-1','SRV-1','PC-1','PC-2','PHONE-1','PRN-1'] as const;
