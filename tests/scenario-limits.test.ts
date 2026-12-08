/* Former limitations, now modelled: voice VLAN + phone passthrough, OSPF default-information originate,
   ICMP errors through NAT (traceroute), 1G SFP in SFP+/SFP28 cages, IP phone port names, Wi-Fi SSIDs/association.
   Everything configured through the real CLIs / host shells. */
import {test} from 'node:test';
import {newLab,place,cable,cli,sh,addr,reach,ifn,dev,assert} from './scenario-net-kit.ts';
import {diagnose} from '../src/net/doctor.ts';
import {nextBestActions} from '../src/net/advisor.ts';
import {simulateTraffic} from '../src/net/traffic.ts';
import {cliName} from '../src/cli/common.ts';
import {portStat} from '../src/portTelemetry.ts';
import {linkDetail} from '../src/hardware.ts';
import {make} from '../src/board.ts';

const l3switch=(L:ReturnType<typeof newLab>,id:string,vlans:[number,string][],extra:string[]=[])=>cli(L,id,['configure terminal',`hostname ${id.toUpperCase()}`,'ip routing',
 ...vlans.flatMap(([v,n])=>[`vlan ${v}`,`name ${n}`]),'exit',...vlans.flatMap(([v])=>[`interface Vlan${v}`,`ip address 10.0.${v}.1 255.255.255.0`,'no shutdown','exit']),
 ...vlans.flatMap(([v,n])=>[`ip dhcp excluded-address 10.0.${v}.1 10.0.${v}.9`,`ip dhcp pool ${n}`,`network 10.0.${v}.0 255.255.255.0`,`default-router 10.0.${v}.1`,'exit']),...extra,'end']);

test('voice VLAN: phone tags voice VLAN 20, the PC behind its PC port stays in data VLAN 10; doctor/advisor suggest it',()=>{
 const L=newLab();place(L,'switch','SW','c9300-48p');place(L,'phone','PHONE','cp-8841');place(L,'workstation','PC','optiplex-7010t');
 cable(L,'phone','Cu1','sw','Cu2');cable(L,'pc','Cu1','phone','Cu2');
 l3switch(L,'sw',[[10,'DATA'],[20,'VOICE']],['interface GigabitEthernet1/0/2','switchport mode access','switchport access vlan 10','spanning-tree portfast']);
 // without a voice VLAN the doctor and advisor point it out
 sh(L,'phone','renew');const d0=diagnose(L.b).findings.find(f=>f.id.startsWith('l2:voice-vlan'));assert.ok(d0,'doctor flags the missing voice VLAN');assert.deepEqual(d0!.fix!.cli![0].lines.slice(1,3),['interface GigabitEthernet1/0/2',' switchport voice vlan 20']);
 cli(L,'sw',['configure terminal','interface GigabitEthernet1/0/2','switchport voice vlan 20','end']);
 assert.ok(!diagnose(L.b).findings.some(f=>f.id.startsWith('l2:voice-vlan')));
 sh(L,'phone','renew');sh(L,'pc','ipconfig /renew');
 assert.match(addr(L,'phone').ip!,/^10\.0\.20\./,'phone in the voice VLAN');assert.match(addr(L,'pc').ip!,/^10\.0\.10\./,'PC behind the phone in the data VLAN');
 assert.ok(reach(L,'phone','10.0.20.1')&&reach(L,'pc','10.0.10.1')&&reach(L,'pc',addr(L,'phone').ip!),'both reach their gateways and each other (routed)');
 assert.match(cli(L,'sw',['show running-config interface GigabitEthernet1/0/2']),/switchport voice vlan 20/);
 assert.match(cli(L,'sw',['show interfaces GigabitEthernet1/0/2 switchport']),/Voice VLAN: 20 \(VOICE\)/);
 assert.match(cli(L,'sw',['show vlan brief']),/20\s+VOICE\s+active\s+Gi1\/0\/2/);
 const tagged=L.rt.ping(L.b,'phone','10.0.20.1').events.some(e=>e.headers?.some(h=>h.layer==='Ethernet 802.1Q'&&h.fields.some(f=>f[0]==='VID'&&f[1]==='20')));assert.ok(tagged,'phone frames carry 802.1Q VID 20');
 // phone port names are distinct; the PC port is a working passthrough
 assert.equal(cliName(dev(L,'phone'),'Cu1'),'SW');assert.equal(cliName(dev(L,'phone'),'Cu2'),'PC'); /* the phone's printed port names (src/portNames.ts) */
 const adv=nextBestActions((()=>{const b=structuredClone(L.b);delete b.devices.find(x=>x.id==='sw')!.net!.ifaces!.Cu2.voiceVlan;return b;})(),{device:'sw',port:'Cu2'});assert.match(adv[0].title,/^Add voice VLAN 20 on Gi1\/0\/2/);
});

test('OSPF default-information originate: the core learns O*E2 0.0.0.0/0 from the edge router',()=>{
 const L=newLab(),I=(d:string,s:string)=>ifn(L,d,s);place(L,'router','ISP','c8300-2n2s-4t2x');place(L,'router','EDGE','c8300-2n2s-4t2x');place(L,'switch','CORE','c9300-48p');place(L,'workstation','PC','optiplex-7010t');
 cable(L,'edge','Cu1','isp','Cu1');cable(L,'edge','Cu2','core','Cu1');cable(L,'pc','Cu1','core','Cu2');
 cli(L,'isp',['configure terminal',`interface ${I('isp','Cu1')}`,'ip address 203.0.113.1 255.255.255.252','no shutdown','interface Loopback0','ip address 8.8.8.8 255.255.255.255','exit','ip route 10.0.0.0 255.0.0.0 203.0.113.2','end']);
 cli(L,'edge',['configure terminal',`interface ${I('edge','Cu1')}`,'ip address 203.0.113.2 255.255.255.252','no shutdown',`interface ${I('edge','Cu2')}`,'ip address 10.255.0.1 255.255.255.252','no shutdown','exit',
  'ip route 0.0.0.0 0.0.0.0 203.0.113.1','router ospf 1','router-id 1.1.1.1','network 10.255.0.0 0.0.0.3 area 0','default-information originate','end']);
 l3switch(L,'core',[[10,'USERS']],['interface GigabitEthernet1/0/1','no switchport','ip address 10.255.0.2 255.255.255.252','no shutdown','exit','interface GigabitEthernet1/0/2','switchport mode access','switchport access vlan 10','exit','router ospf 1','router-id 2.2.2.2','network 10.0.0.0 0.255.255.255 area 0']);
 const def=L.rt.routes(L.b,'core').find(r=>r.prefix==='0.0.0.0');assert.ok(def&&def.code==='O'&&def.nextHop==='10.255.0.1'&&def.ad===110,JSON.stringify(def));
 assert.match(cli(L,'core',['show ip route']),/O\*E2\s+0\.0\.0\.0\/0 \[110\/\d+\] via 10\.255\.0\.1/);
 sh(L,'pc','ipconfig /renew');assert.ok(reach(L,'pc','8.8.8.8'),'host reaches the internet via the OSPF default');
 cli(L,'edge',['configure terminal','no ip route 0.0.0.0 0.0.0.0 203.0.113.1','end']);assert.ok(!L.rt.routes(L.b,'core').some(r=>r.prefix==='0.0.0.0'),'no default to advertise without always');
 cli(L,'edge',['configure terminal','router ospf 1','default-information originate always','end']);assert.ok(L.rt.routes(L.b,'core').some(r=>r.prefix==='0.0.0.0'),'always advertises anyway');
});

test('traceroute through NAT: TTL-exceeded from routers beyond the NAT is translated back to the inside host',()=>{
 const L=newLab(),I=(d:string,s:string)=>ifn(L,d,s);
 place(L,'router','ISP','c8300-2n2s-4t2x');place(L,'router','TRANSIT','c8300-2n2s-4t2x');place(L,'router','EDGE','c8300-2n2s-4t2x');place(L,'workstation','PC','optiplex-7010t');place(L,'switch','SW','c9300-48p');
 cable(L,'edge','Cu1','isp','Cu1');cable(L,'isp','Cu2','transit','Cu1');cable(L,'edge','Cu2','sw','Cu1');cable(L,'pc','Cu1','sw','Cu2');
 cli(L,'transit',['configure terminal',`interface ${I('transit','Cu1')}`,'ip address 198.51.100.2 255.255.255.252','no shutdown','interface Loopback0','ip address 8.8.8.8 255.255.255.255','exit','ip route 203.0.113.0 255.255.255.252 198.51.100.1','end']);
 cli(L,'isp',['configure terminal',`interface ${I('isp','Cu1')}`,'ip address 203.0.113.1 255.255.255.252','no shutdown',`interface ${I('isp','Cu2')}`,'ip address 198.51.100.1 255.255.255.252','no shutdown','exit','ip route 8.8.8.8 255.255.255.255 198.51.100.2','end']);
 cli(L,'edge',['configure terminal',`interface ${I('edge','Cu1')}`,'ip address 203.0.113.2 255.255.255.252','ip nat outside','no shutdown',`interface ${I('edge','Cu2')}`,'ip address 192.168.1.1 255.255.255.0','ip nat inside','no shutdown','exit','ip route 0.0.0.0 0.0.0.0 203.0.113.1','access-list 1 permit 192.168.1.0 0.0.0.255',`ip nat inside source list 1 interface ${I('edge','Cu1')} overload`,'end']);
 sh(L,'pc','netsh interface ip set address "Ethernet" static 192.168.1.10 255.255.255.0 192.168.1.1');
 const t=L.rt.traceroute(L.b,'pc','8.8.8.8');assert.deepEqual(t.hops!.map(h=>h.from),['192.168.1.1','203.0.113.1','8.8.8.8'],t.output.join('\n'));
 assert.ok(t.events.some(e=>e.headers?.[0]?.layer==='NAT'&&!!e.headers.some(h=>h.layer==='ICMP'&&h.fields.some(f=>f[0]==='Type'&&f[1]==='11'))),'NAT rewrote the ICMP error');
});

test('1G SFP optic in a 10/25G SFP28 cage: FPR-1140 → C9500 links at 1 Gb/s and the step-down is visible',()=>{
 const L=newLab();place(L,'firewall','FW','fpr-1140');place(L,'switch','CORE','c9500-48y4c');
 const t=cable(L,'fw','Fo1','core','Cu1');assert.equal(t,'om4-lc-lc');
 const cb=L.b.cables[0];assert.equal(linkDetail(L.b,cb).up,true);
 assert.equal(portStat(L.b,dev(L,'core'),'Cu1').speed,1000,'the 25G port runs at 1 Gb/s');
 const tip=diagnose(L.b).findings.find(f=>f.id.startsWith('phys:speed-step'));assert.ok(tip,'doctor shows the speed step-down');assert.match(tip!.title,/runs at 1 Gb\/s \(one end supports 25 Gb\/s\)/);
 cli(L,'fw',['configure terminal',`interface ${ifn(L,'fw','Fo1')}`,'ip address 10.9.9.1 255.255.255.252','no shutdown','end']);
 cli(L,'core',['configure terminal','interface TwentyFiveGigE1/0/1','no switchport','ip address 10.9.9.2 255.255.255.252','no shutdown','end']);
 assert.ok(reach(L,'fw','10.9.9.2'),'traffic crosses the 1G link');
});

test('Wi-Fi: AP maps SSIDs to VLANs; clients join by SSID + PSK, get DHCP in that VLAN; wrong PSK fails; AP load guidance',()=>{
 const L=newLab();place(L,'switch','SW','c9300-48p');place(L,'ap','AP1','cw9166i');place(L,'workstation','LAPTOP','precision-5680');place(L,'server','TABLET','r760');place(L,'workstation','DESK','optiplex-7010t');
 cable(L,'ap1','Cu1','sw','Cu1');cable(L,'desk','Cu1','sw','Cu2');
 l3switch(L,'sw',[[10,'CORP'],[30,'GUEST'],[99,'MGMT']],['interface GigabitEthernet1/0/1','switchport mode trunk','switchport trunk native vlan 99','switchport trunk allowed vlan 10,30,99','exit','interface GigabitEthernet1/0/2','switchport mode access','switchport access vlan 10','exit']);
 sh(L,'ap1','ip address dhcp');assert.match(addr(L,'ap1').ip!,/^10\.0\.99\./,'AP management in native VLAN 99');
 assert.match(sh(L,'ap1','wlan CORP 10 wpa2 Corp-Pass-123').out,/WLAN CORP → VLAN 10 \(WPA2\)/);sh(L,'ap1','wlan GUEST 30 open');
 assert.match(sh(L,'ap1','wlan BAD 10 wpa2 short').out,/at least 8/);
 // wrong key: no association, doctor explains and offers the fix
 assert.match(sh(L,'laptop','netsh wlan connect name=CORP key=Wrong-Key-1').out,/wrong pre-shared key/);
 const f=diagnose(L.b).findings.find(x=>x.id==='svc:wifi-assoc:laptop');assert.ok(f&&f.fix);
 const ok=sh(L,'laptop','netsh wlan connect name=CORP key=Corp-Pass-123');assert.match(ok.out,/completed successfully.*associated to AP1/);
 assert.match(addr(L,'laptop').ip!,/^10\.0\.10\./,'laptop leased in the CORP VLAN');
 sh(L,'desk','ipconfig /renew');assert.ok(reach(L,'laptop','10.0.10.1')&&reach(L,'laptop',addr(L,'desk').ip!),'wireless ↔ wired in the same VLAN');
 assert.match(sh(L,'tablet','nmcli dev wifi connect GUEST').out,/successfully activated/);assert.match(addr(L,'tablet').ip!,/^10\.0\.30\./,'guest client in VLAN 30');
 assert.match(sh(L,'ap1','show clients').out,/Number of clients: 2/);assert.match(sh(L,'ap1','show wlan summary').out,/CORP\s+10\s+WPA2\s+1/);
 const tr=simulateTraffic(L.b,[{id:'w',src:'laptop',dst:'desk',proto:'tcp',rateMbps:100}]).flows[0];assert.equal(tr.ok,true,tr.reason);assert.ok(tr.path.some(h=>h.device==='ap1'));
 assert.ok(L.rt.ping(L.b,'laptop','10.0.10.1').events.some(e=>e.layers.out.some(x=>/802\.11ax radio, SSID CORP/.test(x))||e.toPort==='WLAN'),'radio hop in the simulation');
 // 31 more clients on one AP → load warning; a second AP spreads them
 for(let i=0;i<31;i++){const c={...make('workstation',100+i),id:`sta${i}`,name:`STA${i}`,net:{host:{mode:'dhcp' as const},wifi:{ssid:'GUEST'}}};L.b={...L.b,devices:[...L.b.devices,c]};}
 assert.ok(diagnose(L.b).findings.some(x=>x.id==='design:ap-load:ap1'),'more than 30 clients on AP1');
 place(L,'ap','AP2','cw9166i');cable(L,'ap2','Cu1','sw','Cu3');cli(L,'sw',['configure terminal','interface GigabitEthernet1/0/3','switchport mode trunk','switchport trunk native vlan 99','switchport trunk allowed vlan 10,30,99','end']);sh(L,'ap2','wlan GUEST 30 open');
 assert.ok(!diagnose(L.b).findings.some(x=>x.id.startsWith('design:ap-load')),'clients spread across two APs');
});
