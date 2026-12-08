/* v29: no-op audit (commands store + take effect or are refused like the OS), show reality, and VPN / HA CLIs on the engine's real tunnels. */
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {dev,board,link,cli,show,host,newRt} from './enterprise-kit.ts';
import {runLiveCli,consoleStartCli} from '../src/manage.ts';
import {runningConfig} from '../src/cli/ios.ts';
import {cliName} from '../src/cli/common.ts';
import {ports,type Board} from '../src/board.ts';
import {compileUnifi,defaultSite,newNetwork} from '../src/cli/unifi.ts';

const wan=(b:Board,rt:ReturnType<typeof newRt>)=>cli(b,'i',['configure terminal','interface Gi0/0/0','ip address 203.0.113.1 255.255.255.252','no shutdown','interface Gi0/0/1','ip address 198.51.100.1 255.255.255.252','no shutdown','end'],rt).b;
const iosVti=(b:Board,rt:ReturnType<typeof newRt>,id:string,me:string,gw:string,peer:string,tip:string,lo:string,rnet:string,psk='Lab-Secret-1')=>cli(b,id,['configure terminal','interface Gi0/0/0',`ip address ${me} 255.255.255.252`,'no shutdown','interface Loopback1',`ip address ${lo} 255.255.255.0`,'exit',`ip route 0.0.0.0 0.0.0.0 ${gw}`,
 'crypto isakmp policy 10','encryption aes 256','hash sha256','authentication pre-share','group 14','exit',`crypto isakmp key ${psk} address ${peer}`,'crypto ipsec transform-set TS esp-aes 256 esp-sha256-hmac','mode tunnel','exit','crypto ipsec profile VTI','set transform-set TS','exit',
 'interface Tunnel0',`ip address ${tip} 255.255.255.252`,'tunnel source Gi0/0/0','tunnel mode ipsec ipv4',`tunnel destination ${peer}`,'tunnel protection ipsec profile VTI','exit',`ip route ${rnet} 255.255.255.0 Tunnel0`,'end'],rt);

test('IOS IPsec VTI: config → engine SA, traffic through Tunnel0, show crypto, running-config; PSK mismatch keeps it down with the reason',()=>{
 const rt=newRt();let b=board([dev('router','a','HQ','c8300-2n2s-4t2x'),dev('router','i','ISP-X','c8300-2n2s-4t2x'),dev('router','z','BR','c8300-2n2s-4t2x')]);
 b=link(b,'a','Gi0/0/0','i','Gi0/0/0');b=link(b,'z','Gi0/0/0','i','Gi0/0/1');b=wan(b,rt);
 let r=iosVti(b,rt,'a','203.0.113.2','203.0.113.1','198.51.100.2','172.16.0.1','10.1.1.1','10.2.2.0');assert.deepEqual(r.errors,[]);b=r.b;
 r=iosVti(b,rt,'z','198.51.100.2','198.51.100.1','203.0.113.2','172.16.0.2','10.2.2.1','10.1.1.0','Wrong-Key-9');b=r.b;
 assert.match(show(b,'a','show crypto session',rt),/Session status: DOWN/);assert.match(show(b,'a','show interfaces tunnel 0',rt),/line protocol is down/);
 r=cli(b,'z',['configure terminal','crypto isakmp key Lab-Secret-1 address 203.0.113.2','end'],rt);b=r.b;
 assert.match(show(b,'a','show crypto isakmp sa',rt),/198\.51\.100\.2\s+203\.0\.113\.2\s+QM_IDLE/);rt.ping(b,'a','10.2.2.1',{count:1});assert.ok(rt.ping(b,'a','10.2.2.1').ok,'LAN to LAN over the VTI');
 assert.match(show(b,'a','show crypto ipsec sa',rt),/#pkts encaps: [1-9][\s\S]*current outbound spi: 0x[0-9A-F]+\n/);
 const run=runningConfig(b.devices[0]);for(const re of [/^crypto isakmp policy 10\n encr aes 256\n hash sha256\n authentication pre-share\n group 14/m,/^crypto ipsec transform-set TS esp-aes 256 esp-sha256-hmac\n mode tunnel/m,/^interface Tunnel0\n ip address 172\.16\.0\.1 255\.255\.255\.252\n tunnel source Gi0\/0\/0\n tunnel mode ipsec ipv4\n tunnel destination 198\.51\.100\.2\n tunnel protection ipsec profile VTI/m,/^ip route 10\.2\.2\.0 255\.255\.255\.0 Tunnel0$/m])assert.match(run,re);
 assert.match(cli(b,'a',['configure terminal','interface Tunnel0','tunnel protection ipsec profile NOPE'],rt).out,/IPsec profile NOPE does not exist/);
});

test('FortiOS route-based IPsec (phase1/phase2-interface) between two FortiGates: policies, routes via the tunnel, diagnose vpn tunnel list',()=>{
 const rt=newRt();let b=board([dev('firewall','a','FGT-A','fortigate-100f'),dev('router','i','ISP-X','c8300-2n2s-4t2x'),dev('firewall','z','FGT-B','fortigate-100f'),dev('workstation','pa','PCA','optiplex-7010t'),dev('workstation','pz','PCB','optiplex-7010t')]);
 const P=ports(b.devices[0]).map(p=>cliName(b.devices[0],p));b=link(b,'a',P[0],'i','Gi0/0/0');b=link(b,'z',P[0],'i','Gi0/0/1');b=link(b,'pa','Ethernet','a',P[1]);b=link(b,'pz','Ethernet','z',P[1]);b=wan(b,rt);
 const fg=(id:string,w:string,gw:string,peer:string,lan:string,rnet:string,tip:string)=>cli(b,id,['config system interface',`edit "${P[0]}"`,`set ip ${w} 255.255.255.252`,'set allowaccess ping','next',`edit "${P[1]}"`,`set ip ${lan}.1 255.255.255.0`,'set allowaccess ping','next','end',
  'config vpn ipsec phase1-interface','edit "vpn-peer"',`set interface "${P[0]}"`,'set ike-version 2','set proposal aes256-sha256','set dhgrp 14',`set remote-gw ${peer}`,'set psksecret Lab-Secret-1','next','end','config vpn ipsec phase2-interface','edit "vpn-peer-p2"','set phase1name "vpn-peer"','set proposal aes256-sha256','next','end',
  'config system interface','edit "vpn-peer"',`set ip ${tip} 255.255.255.255`,'next','end','config router static','edit 1',`set gateway ${gw}`,`set device "${P[0]}"`,'next','edit 2',`set dst ${rnet}.0 255.255.255.0`,'set device "vpn-peer"','next','end',
  'config firewall policy','edit 1','set name lan-to-vpn',`set srcintf "${P[1]}"`,'set dstintf "vpn-peer"','set srcaddr all','set dstaddr all','set action accept','set service ALL','set schedule always','next','edit 2','set name vpn-to-lan','set srcintf "vpn-peer"',`set dstintf "${P[1]}"`,'set srcaddr all','set dstaddr all','set action accept','set service ALL','set schedule always','next','end'],rt);
 let r=fg('a','203.0.113.2','203.0.113.1','198.51.100.2','10.1.1','10.2.2','169.254.1.1');assert.deepEqual(r.errors,[]);b=r.b;r=fg('z','198.51.100.2','198.51.100.1','203.0.113.2','10.2.2','10.1.1','169.254.1.2');b=r.b;
 b=host(b,'pa',['netsh interface ip set address "Ethernet" static 10.1.1.10 255.255.255.0 10.1.1.1'],rt).b;b=host(b,'pz',['netsh interface ip set address "Ethernet" static 10.2.2.10 255.255.255.0 10.2.2.1'],rt).b;
 host(b,'pa',['ping 10.2.2.10'],rt);assert.match(host(b,'pa',['ping 10.2.2.10'],rt).out,/Received = 4/);
 assert.match(show(b,'a','diagnose vpn tunnel list',rt),/name=vpn-peer ver=2[\s\S]*stat: rxp=[1-9]/);assert.match(show(b,'a','get vpn ipsec tunnel summary',rt),/'vpn-peer' 198\.51\.100\.2:0\s+selectors\(total,up\): 1\/1/);
 assert.match(show(b,'a','show vpn ipsec phase1-interface',rt)+show(b,'a','show',rt),/config vpn ipsec phase1-interface[\s\S]*set remote-gw 198\.51\.100\.2/);
});

test('PAN-OS IKE gateway + IPsec tunnel (tunnel.1) ↔ IOS VTI; show vpn ike-sa / ipsec-sa / flow',()=>{
 const rt=newRt();let b=board([dev('firewall','p','PA','pa-3220'),dev('router','i','ISP-X','c8300-2n2s-4t2x'),dev('router','z','BR','c8300-2n2s-4t2x'),dev('workstation','pa','PCA','optiplex-7010t')]);
 const P=ports(b.devices[0]).map(p=>cliName(b.devices[0],p)).filter(n=>/^ethernet\d/.test(n)); /* data ports only (HSCI / mgmt are not routed) */b=link(b,'p',P[0],'i','Gi0/0/0');b=link(b,'z','Gi0/0/0','i','Gi0/0/1');b=link(b,'pa','Ethernet','p',P[1]);b=wan(b,rt);
 let r=cli(b,'p',['configure',`set network interface ethernet ${P[0]} layer3 ip 203.0.113.2/30`,`set network interface ethernet ${P[1]} layer3 ip 10.1.1.1/24`,'set network interface tunnel units tunnel.1 ip 172.16.0.1/30',`set zone untrust network layer3 ${P[0]}`,`set zone trust network layer3 ${P[1]}`,'set zone vpn network layer3 tunnel.1',
  'set network ike crypto-profiles ike-crypto-profiles IKE-P encryption aes-256-cbc','set network ike crypto-profiles ike-crypto-profiles IKE-P hash sha256','set network ike crypto-profiles ike-crypto-profiles IKE-P dh-group group14','set network ike crypto-profiles ipsec-crypto-profiles ESP-P esp encryption aes-256-cbc','set network ike crypto-profiles ipsec-crypto-profiles ESP-P esp authentication sha256','set network ike crypto-profiles ipsec-crypto-profiles ESP-P dh-group no-pfs',
  'set network ike gateway BR-GW authentication pre-shared-key key Lab-Secret-1','set network ike gateway BR-GW protocol ikev1 ike-crypto-profile IKE-P',`set network ike gateway BR-GW local-address interface ${P[0]}`,'set network ike gateway BR-GW peer-address ip 198.51.100.2','set network tunnel ipsec BR auto-key ike-gateway BR-GW','set network tunnel ipsec BR auto-key ipsec-crypto-profile ESP-P','set network tunnel ipsec BR tunnel-interface tunnel.1',
  'set network virtual-router default routing-table ip static-route DEF destination 0.0.0.0/0 nexthop ip-address 203.0.113.1','set network virtual-router default routing-table ip static-route BR destination 10.2.2.0/24 interface tunnel.1',
  'set rulebase security rules out from trust to vpn source any destination any application any service any action allow','set rulebase security rules in from vpn to trust source any destination any application any service any action allow','commit'],rt);assert.deepEqual(r.errors,[]);b=r.b;
 b=iosVti(b,rt,'z','198.51.100.2','198.51.100.1','203.0.113.2','172.16.0.2','10.2.2.1','10.1.1.0').b;b=host(b,'pa',['netsh interface ip set address "Ethernet" static 10.1.1.10 255.255.255.0 10.1.1.1'],rt).b;
 host(b,'pa',['ping 10.2.2.1'],rt);assert.match(host(b,'pa',['ping 10.2.2.1'],rt).out,/Received = 4/);
 assert.match(show(b,'p','show vpn ike-sa',rt),/IKEv1 phase-1 SAs[\s\S]*198\.51\.100\.2\[500\][\s\S]*Established/);assert.match(show(b,'p','show vpn ipsec-sa',rt),/1 ipsec sa found/);assert.match(show(b,'p','show vpn flow',rt),/tunnel\.1\s+active/);
});

test('HA: FortiGate a-p cluster and PAN-OS active/passive (lower device-priority wins), engine roles in get system ha status / show high-availability state',()=>{
 const rt=newRt();let b=board([dev('firewall','a','FGT-A','fortigate-100f'),dev('firewall','z','FGT-B','fortigate-100f'),dev('firewall','p','PA1','pa-3220'),dev('firewall','q','PA2','pa-3220')]);
 const P=ports(b.devices[0]).map(p=>cliName(b.devices[0],p)),Q=ports(b.devices[2]).map(p=>cliName(b.devices[2],p));b=link(b,'a',P[5],'z',P[5]);b=link(b,'p',Q[6],'q',Q[6]);b=link(b,'p',Q[7],'q',Q[7]);
 for(const [id,pr] of [['a',200],['z',100]] as const)b=cli(b,id,['config system ha','set group-name FGT-HA','set mode a-p','set password Ha-Pass-1',`set hbdev "${P[5]}" 50`,'set session-pickup enable',`set priority ${pr}`,'end'],rt).b;
 const s1=show(b,'a','get system ha status',rt);assert.match(s1,/Mode: HA A-P[\s\S]*ses_pickup: enable[\s\S]*Primary: FGT-A[\s\S]*Secondary: FGT-B/);
 for(const [id,pr] of [['p',100],['q',110]] as const)b=cli(b,id,['configure','set deviceconfig high-availability enabled yes','set deviceconfig high-availability group group-id 1','set deviceconfig high-availability group mode active-passive',`set deviceconfig high-availability group election-option device-priority ${pr}`,`set deviceconfig high-availability interface ha1 port ${Q[6]}`,`set deviceconfig high-availability interface ha2 port ${Q[7]}`,'commit'],rt).b;
 assert.match(show(b,'p','show high-availability state',rt),/State: active[\s\S]*Priority: 100/);assert.match(show(b,'q','show high-availability state',rt),/State: passive/);
 assert.match(cli(b,'p',['configure','set deviceconfig system made-up-thing yes'],rt).out,/Invalid syntax/);
});

test('UniFi: per-port forwards, WireGuard server, site-to-site IPsec, IDS/IPS and Shadow Mode compile to engine config; WAN DHCP needs an upstream offer, PPPoE needs credentials',()=>{
 const rt=newRt();let b=board([dev('router','g','UDM','udm-pro'),dev('router','g2','UDM-2','udm-pro'),dev('router','isp','ISP-A','c8300-2n2s-4t2x'),dev('router','lab','LAB-RTR','c8300-2n2s-4t2x')]);
 b=link(b,'g','Cu9','isp','Gi0/0/0');b=link(b,'g','Fo1','lab','Gi0/0/0');b=link(b,'g','Cu8','g2','Cu8');
 b=cli(b,'isp',['configure terminal','interface Gi0/0/0','ip address 100.64.0.1 255.255.255.0','no shutdown','end'],rt).b;b=cli(b,'lab',['configure terminal','interface Gi0/0/0','ip address 192.0.2.1 255.255.255.0','no shutdown','end'],rt).b;
 const s=defaultSite(b,b.devices[0]);s.networks.push(newNetwork(s,'Servers',20,'10.20.0.1/24'));
 s.forwards=[{id:'f1',name:'web',wan:'wan1',proto:'tcp',port:443,dst:'10.20.0.10',enabled:true},{id:'f2',name:'ssh',wan:'wan1',proto:'tcp',port:2222,dst:'10.20.0.11',dstPort:22,enabled:true}];
 s.vpn={wireguard:{enabled:true,port:51820,subnet:'192.168.2.1/24',peers:[{name:'laptop',ip:'192.168.2.2'}]},siteToSite:[{name:'Branch',peer:'198.51.100.2',psk:'S2S-Key-1',remoteSubnets:['10.2.0.0/16'],enabled:true}],teleport:true};s.ids='block';s.ha={peer:'g2',port:'Cu8'};
 s.wan={wan1:{port:'Cu9',mode:'dhcp',name:'ISP'},wan2:{port:'Fo1',mode:'dhcp',name:'Lab'},mode:'failover'};
 let r=compileUnifi(b,'g',s);assert.deepEqual(r.problems,[]);const n=r.board.devices[0].net as never as {nat:{forwards:unknown[]};vpn:{wireguard:{iface:string;listenPort:number;peers:{allowedIps:string[]}[]}[];ipsec:{peer:string;remoteNets:unknown[]}[]};ips:{mode:string};ha:{peerDevice:string;sessionPickup:boolean};ifaces:Record<string,{ip?:string}>};
 assert.deepEqual(n.nat.forwards.map((f:never)=>[(f as {proto:string}).proto,(f as {outsidePort:number}).outsidePort,(f as {inside:string}).inside,(f as {insidePort?:number}).insidePort]),[['tcp',443,'10.20.0.10',undefined],['tcp',2222,'10.20.0.11',22]]);
 assert.equal(n.vpn.wireguard[0].iface,'wg0');assert.deepEqual(n.vpn.wireguard[0].peers[0].allowedIps,['192.168.2.2/32']);assert.equal(n.vpn.ipsec[0].peer,'198.51.100.2');assert.equal(n.ips.mode,'ips');assert.equal(n.ha.peerDevice,'g2');assert.equal(n.ha.sessionPickup,true);
 assert.match(n.ifaces.Cu9.ip??'',/^100\.64\.0\.\d+$/,'ISP DHCP lease on WAN1');assert.equal(n.ifaces.Fo1?.ip,undefined,'no DHCP server upstream on WAN2 → no lease');assert.ok(r.notes.some(x=>/WAN2 .*no DHCP offer/.test(x)));assert.ok(r.notes.some(x=>/Teleport/.test(x)));
 assert.equal((r.board.devices[1].net as {ha?:{priority:number}}).ha?.priority,100,'shadow gateway carries the standby HA config');
 s.wan.wan1={port:'Cu9',mode:'pppoe',name:'ISP'};r=compileUnifi(b,'g',s);assert.ok(r.notes.some(x=>/PPPoE needs the ISP username and password/.test(x)));
 s.wan.wan1.pppoe={user:'cust123',password:'p'};r=compileUnifi(b,'g',s);assert.ok(r.notes.some(x=>/PPPoE session \(cust123\)/.test(x)));
});

test('No-op audit: stored settings appear in running-config and take effect (DTP, nonegotiate, OSPF reference bandwidth, BGP options, errdisable recovery, logging, clock, SSH retries, DHCP domain)',()=>{
 const rt=newRt();let b=board([dev('switch','s1','SW1','c9300-48p'),dev('switch','s2','SW2','c9300-48p'),dev('router','r','R1','c8300-2n2s-4t2x'),dev('workstation','pc','PC','optiplex-7010t')]);
 b=link(b,'s1','Gi1/0/48','s2','Gi1/0/48');b=link(b,'pc','Ethernet','s1','Gi1/0/1');
 // DTP: desirable ↔ auto negotiates a trunk; auto ↔ auto stays access
 b=cli(b,'s1',['configure terminal','interface Gi1/0/48','switchport mode dynamic desirable','end'],rt).b;b=cli(b,'s2',['configure terminal','interface Gi1/0/48','switchport mode dynamic auto','end'],rt).b;
 assert.match(show(b,'s2','show interfaces Gi1/0/48 switchport',rt),/Administrative Mode: dynamic auto\nOperational Mode: trunk/);
 b=cli(b,'s1',['configure terminal','interface Gi1/0/48','switchport mode dynamic auto','end'],rt).b;assert.match(show(b,'s2','show interfaces Gi1/0/48 switchport',rt),/Operational Mode: static access/);
 assert.match(cli(b,'s1',['configure terminal','interface Gi1/0/2','switchport trunk encapsulation dot1q'],rt).out,/% Invalid input[\s\S]*802\.1Q/);
 b=cli(b,'s1',['configure terminal','interface Gi1/0/2','switchport mode trunk','switchport nonegotiate','exit','errdisable recovery cause psecure-violation','errdisable recovery interval 60','logging buffered 64000','no logging console','service timestamps log uptime','end'],rt).b;
 let run=runningConfig(b.devices[0]);for(const re of [/^ switchport mode dynamic auto$/m,/^ switchport nonegotiate$/m,/^errdisable recovery cause psecure-violation\nerrdisable recovery interval 60/m,/^logging buffered 64000$/m,/^no logging console$/m,/^service timestamps log uptime$/m])assert.match(run,re);
 assert.match(show(b,'s1','show errdisable recovery',rt),/psecure-violation\s+Enabled[\s\S]*Timer interval: 60 seconds/);
 assert.doesNotMatch(cli(b,'s1',['configure terminal','interface Gi1/0/3','shutdown','no shutdown','end'],rt).out,/%LINK-/,'no logging console hides syslog on the console');
 // OSPF reference bandwidth changes the computed cost; BGP redistribute connected advertises connected routes
 let r=cli(b,'r',['configure terminal','interface Gi0/0/0','ip address 10.0.0.1 255.255.255.0','no shutdown','exit','router ospf 1','network 10.0.0.0 0.0.0.255 area 0','auto-cost reference-bandwidth 100000','exit','router bgp 65001','neighbor 10.0.0.2 remote-as 65002','neighbor 10.0.0.2 description to-ISP','neighbor 10.0.0.2 update-source Loopback0','maximum-paths 4','redistribute connected','end'],rt);
 assert.match(r.out,/Reference bandwidth is changed/);b=r.b;run=runningConfig(b.devices[2]);for(const re of [/^ auto-cost reference-bandwidth 100000$/m,/^ neighbor 10\.0\.0\.2 description to-ISP$/m,/^ neighbor 10\.0\.0\.2 update-source Loopback0$/m,/^ maximum-paths 4$/m,/^ redistribute connected$/m])assert.match(run,re);
 // clock set moves the device clock; ip ssh retries limit logins; DHCP domain-name reaches the client
 b=cli(b,'r',['clock set 10:30:00 1 Jan 2030','configure terminal','ip ssh authentication-retries 1','ip ssh time-out 30','ip dhcp pool LAN','domain-name corp.lab','end'],rt).b;assert.match(show(b,'r','show clock',rt),/10:3\d:\d\d.*2030|Jan\s+1 2030/);assert.match(show(b,'r','show ip ssh',rt),/Authentication timeout: 30 secs; Authentication retries: 1/);
 assert.match(runningConfig(b.devices[2]),/^ip dhcp pool LAN\n(?: .*\n)* domain-name corp\.lab/m);
 // counters move with time and `clear counters` resets them
 const c0=show(b,'s1','show interfaces Gi1/0/1',rt);assert.match(c0,/Last clearing of "show interface" counters never/);runLiveCli(b,'s1',{mode:'exec',port:''},'clear counters Gi1/0/1',rt);assert.match(show(b,'s1','show interfaces Gi1/0/1',rt),/Last clearing of "show interface" counters 00:00:0\d/);
});

test('Read-only FTD diagnostic CLI, FBOSS config session, PAN-OS layer2 VLAN interface, realistic show version',()=>{
 const rt=newRt();let b=board([dev('firewall','f','FTD','fpr-1140'),dev('switch','w','RSW','wedge400'),dev('firewall','p','PA','pa-3220'),dev('workstation','pc','PC','optiplex-7010t'),dev('switch','n','N9K','nexus-9336c-fx2')]);
 let s=consoleStartCli(b.devices[0]);for(const l of ['system support diagnostic-cli','enable','']){s=runLiveCli(b,'f',s,l,rt).session;}
 assert.match(runLiveCli(b,'f',s,'configure terminal',rt).output,/read-only[\s\S]*Firepower Device Manager/);
 let r=runLiveCli(b,'w',{mode:'exec',port:''},'fboss2 config interface eth1/1/1 description uplink',rt);assert.match(r.output,/staged in config session/);assert.equal(r.board.devices[1].net?.ifaces?.Fo1?.description,undefined);
 assert.match(runLiveCli(r.board,'w',r.session,'fboss2 config session diff',rt).output,/\+.*"description": "uplink"/);r=runLiveCli(r.board,'w',r.session,'fboss2 config session commit',rt);assert.match(r.output,/committed[\s\S]*wedge_agent/);
 const P=ports(b.devices[2]).map(p=>cliName(b.devices[2],p));b=link(b,'pc','Ethernet','p',P[2]);
 const pr=cli(b,'p',['configure',`set network interface ethernet ${P[2]} layer2`,`set network vlan V10 interface ${P[2]}`,'set network vlan V10 virtual-interface interface vlan.10','set network interface vlan units vlan.10 ip 10.10.10.1/24','set network profiles interface-management-profile PING ping yes','set network interface vlan units vlan.10 interface-management-profile PING','set zone trust network layer3 vlan.10','commit'],rt);assert.deepEqual(pr.errors,[]);
 b=host(pr.b,'pc',['netsh interface ip set address "Ethernet" static 10.10.10.5 255.255.255.0 10.10.10.1'],rt).b;rt.ping(b,'pc','10.10.10.1',{count:1});assert.ok(rt.ping(b,'pc','10.10.10.1').ok,'PAN-OS vlan.10 virtual interface answers its layer2 member');
 assert.doesNotMatch(show(b,'n','show version',rt),/Simulated/);
});
