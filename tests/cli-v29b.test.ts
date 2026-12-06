/* v29b: LACP rate / min-links, MLAG heartbeat, Wi-Fi 802.11r/k/v + band steering + radio channels, NAT port forwards, IPS, NAT loopback. */
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {dev,board,link,cli,show,newRt} from './enterprise-kit.ts';
import {runLiveCli,consoleStartCli} from '../src/manage.ts';
import {runningConfig} from '../src/cli/ios.ts';
import {cliName} from '../src/cli/common.ts';
import {ports,type Board,type Device} from '../src/board.ts';
import {compileUnifi,defaultSite,newWifi} from '../src/cli/unifi.ts';

const run=(b:Board,id:string,lines:string[])=>{const d=b.devices.find(x=>x.id===id)!;let s=consoleStartCli(d);let out='';for(const l of lines){const r=runLiveCli(b,id,s,l);b=r.board;s=r.session;out+=r.output+'\n';}return {b,out};};
const ifx=(d:Device,p:string)=>d.net?.ifaces?.[p] as {lacpRate?:string;channelGroup?:{id:number}}|undefined;
const pc=(d:Device,id:string)=>(d.net?.portChannels as Record<string,{minLinks?:number}>|undefined)?.[id];

test('LACP rate fast + min-links on IOS, NX-OS, EOS, Junos and AOS-CX — stored for the engine and shown in running-config / show lacp',()=>{
 const rt=newRt();let b=board([dev('switch','c','CAT','c9300-48p'),dev('switch','n','N9K','nexus-93180yc-fx3'),dev('switch','e','EOS','arista-7050cx3-32s'),dev('switch','j','EX','ex4300-48p'),dev('switch','a','CX','cx-8325-jl625a')]);
 const C=b.devices[0];b=cli(b,'c',['configure terminal','interface range Gi1/0/47-48','channel-group 1 mode active','lacp rate fast','exit','interface port-channel 1','port-channel min-links 2','end'],rt).b;C.id;
 let d=b.devices[0];assert.equal(ifx(d,'Cu47')?.lacpRate,'fast');assert.equal(pc(d,'1')?.minLinks,2);
 let rc=runningConfig(d);assert.match(rc,/^interface Port-channel1\n port-channel min-links 2/m);assert.match(rc,/ channel-group 1 mode active\n lacp rate fast/);
 assert.match(show(b,'c','show lacp internal',rt),/Channel group 1 \(min-links 2\)[\s\S]*Gi1\/0\/47\s+FA/);
 assert.match(cli(b,'c',['configure terminal','interface Gi1/0/1','port-channel min-links 2'],rt).out,/min-links is set on the port-channel interface/);
 const N=b.devices[1],np=ports(N).slice(0,2).map(p=>cliName(N,p));b=cli(b,'n',['configure terminal','feature lacp',`interface ${np[0]}`,'channel-group 5 mode active','lacp rate fast','exit','interface port-channel 5','lacp min-links 2','end'],rt).b;
 assert.equal(pc(b.devices[1],'5')?.minLinks,2);assert.match(runningConfig(b.devices[1]),/^interface port-channel5\n lacp min-links 2/m);
 const E=b.devices[2],ep=cliName(E,ports(E)[0]);b=cli(b,'e',['enable','configure terminal',`interface ${ep}`,'channel-group 7 mode active','lacp rate fast','exit','interface Port-Channel7','port-channel min-links 1','end'],rt).b;
 assert.equal(pc(b.devices[2],'7')?.minLinks,1);assert.match(runningConfig(b.devices[2]),/^interface Port-Channel7\n port-channel min-links 1/m);
 const J=b.devices[3],jp=cliName(J,ports(J)[0]);b=cli(b,'j',['configure',`set interfaces ${jp} ether-options 802.3ad ae0`,'set interfaces ae0 aggregated-ether-options lacp active','set interfaces ae0 aggregated-ether-options lacp periodic fast','set interfaces ae0 aggregated-ether-options minimum-links 1','set chassis aggregated-devices ethernet device-count 1','commit'],rt).b;
 assert.equal(pc(b.devices[3],'0')?.minLinks,1);assert.equal(ifx(b.devices[3],ports(J)[0])?.lacpRate,'fast');assert.match(show(b,'j','show configuration | display set',rt),/aggregated-ether-options lacp periodic fast[\s\S]*minimum-links 1|minimum-links 1[\s\S]*periodic fast/);
 const A=b.devices[4],ap=cliName(A,ports(A)[0]);b=cli(b,'a',['configure terminal',`interface ${ap}`,'lag 3','exit','interface lag 3','lacp mode active','lacp rate fast','end'],rt).b;
 assert.equal(ifx(b.devices[4],ports(A)[0])?.lacpRate,'fast');assert.match(runningConfig(b.devices[4]),/^interface lag 3\n    no shutdown\n(?:.*\n)*?    lacp mode active\n    lacp rate fast/m);
});

test('EOS MLAG peer-address heartbeat (dual-primary detection) is stored for the engine and shown',()=>{
 const rt=newRt();let b=board([dev('switch','e','L1','arista-7050cx3-32s')]);
 b=cli(b,'e',['enable','configure terminal','mlag configuration','domain-id M1','peer-address heartbeat 192.168.0.2 vrf mgmt','dual-primary detection delay 10 action errdisable all-interfaces','end'],rt).b;
 const x=(b.devices[0].net as {eos?:{mlag?:{heartbeat?:string}}}).eos;assert.equal(x?.mlag?.heartbeat,'192.168.0.2');
 assert.match(runningConfig(b.devices[0]),/   peer-address heartbeat 192\.168\.0\.2 vrf mgmt\n   dual-primary detection delay 10 action errdisable all-interfaces/);
 assert.match(show(b,'e','show mlag',rt),/peer-address heartbeat\s+:\s+192\.168\.0\.2[\s\S]*dual-primary detection\s+:\s+Configured/);
});

test('Wi-Fi: 802.11r/k/v, band steering and 5 GHz channel on Cisco AP (config wlan / 802.11a) and Aruba Instant (ssid-profile)',()=>{
 let b=board([dev('ap','c','AP1','cw9166i'),dev('ap','a','IAP','ap-635')]);
 let r=run(b,'c',['enable','config wlan create 1 CORP CORP','config wlan interface 1 10','config wlan security wpa akm psk set-key ascii Corp-Pass-1 1','config wlan security ft enable 1','config wlan assisted-roaming neighbor-list enable 1','config wlan bss-transition enable 1','config wlan band-select allow enable 1','config wlan enable 1','config 802.11a channel ap AP1 52']);b=r.b;
 const ss=(b.devices[0].net?.ssids??[])[0] as {ft?:boolean;rrm?:boolean;btm?:boolean;bandSteering?:boolean};assert.deepEqual([ss.ft,ss.rrm,ss.btm,ss.bandSteering],[true,true,true,true]);
 assert.equal((b.devices[0].net as {radio?:{ch5?:number}}).radio?.ch5,52);assert.match(run(b,'c',['enable','show wlan 1']).out,/FT Support\.+ Enabled[\s\S]*802\.11k\)\.+ Enabled[\s\S]*802\.11v\)\.+ Enabled[\s\S]*Band Select\.+ Enabled/);
 assert.match(run(b,'c',['enable','show running-config']).out,/ security ft\n assisted-roaming neighbor-list\n bss-transition\n band-select[\s\S]*dot11 5ghz channel 52/);
 assert.match(run(b,'c',['enable','config 802.11a channel ap AP1 7']).out,/not valid/);
 r=run(b,'a',['configure terminal','wlan ssid-profile STAFF','essid STAFF','vlan 20','opmode wpa2-psk-aes','wpa-passphrase Staff-Pass-1','dot11r','dot11k','dot11v','band-steering-mode prefer-5ghz','enable','exit','a-channel 149']);b=r.b;
 const s2=(b.devices[1].net?.ssids??[])[0] as {ft?:boolean;rrm?:boolean;btm?:boolean;bandSteering?:boolean};assert.deepEqual([s2.ft,s2.rrm,s2.btm,s2.bandSteering],[true,true,true,true]);assert.equal((b.devices[1].net as {radio?:{ch5?:number}}).radio?.ch5,149);
 assert.match(run(b,'a',['show running-config']).out,/a-channel 149[\s\S]*wlan ssid-profile STAFF[\s\S]* dot11r\n dot11k\n dot11v\n band-steering-mode prefer-5ghz/);
});

test('UniFi: per-SSID Fast Roaming / 11k / BSS Transition / band steering, per-AP channels and NAT loopback compile to the engine',()=>{
 let b=board([dev('router','g','UDM','udm-pro'),dev('ap','u','U7','u7-pro')]);const s=defaultSite(b,b.devices[0]);
 const w=newWifi('Office',s.networks[0].id,'Office-Pass-1',['2.4','5','6'],'wpa3');w.fastRoaming=true;w.rrm=true;w.bssTransition=true;w.bandSteering=false;s.wifi.push(w);s.radios={u:{ch5:100,ch24:6}};
 const r=compileUnifi(b,'g',s);assert.deepEqual(r.problems,[]);const ap=r.board.devices[1];const ss=(ap.net?.ssids??[])[0] as {ft?:boolean;rrm?:boolean;btm?:boolean;bandSteering?:boolean};
 assert.deepEqual([ss.ft,ss.rrm,ss.btm,ss.bandSteering],[true,true,true,false]);assert.deepEqual((ap.net as {radio?:object}).radio,{ch5:100,ch24:6});
 assert.equal(r.board.devices[0].net?.nat?.hairpin,true);s.natLoopback=false;assert.equal(compileUnifi(b,'g',s).board.devices[0].net?.nat?.hairpin,false);
});

test('Port forwarding on IOS (ip nat inside source static tcp), FortiOS VIP and PAN-OS destination NAT → nat.forwards; IPS from FortiOS sensors / PAN-OS vulnerability profiles',()=>{
 const rt=newRt();let b=board([dev('router','r','R1','c8300-2n2s-4t2x'),dev('firewall','f','FGT','fortigate-100f'),dev('firewall','p','PA','pa-3220')]);
 b=cli(b,'r',['configure terminal','interface Gi0/0/0','ip address 203.0.113.2 255.255.255.0','ip nat outside','interface Gi0/0/1','ip address 10.0.0.1 255.255.255.0','ip nat inside','exit','ip nat inside source static tcp 10.0.0.10 80 interface Gi0/0/0 8080','ip nat inside source static udp 10.0.0.11 53 203.0.113.5 53','end'],rt).b;
 assert.deepEqual(b.devices[0].net?.nat?.forwards?.map(f=>[f.proto,f.outsidePort,f.inside,f.insidePort]),[['tcp',8080,'10.0.0.10',80],['udp',53,'10.0.0.11',53]]);
 assert.match(runningConfig(b.devices[0]),/^ip nat inside source static tcp 10\.0\.0\.10 80 interface GigabitEthernet0\/0\/0 8080$/m);assert.match(runningConfig(b.devices[0]),/^ip nat inside source static udp 10\.0\.0\.11 53 203\.0\.113\.5 53$/m);
 const F=b.devices[1],P=ports(F).map(p=>cliName(F,p));
 let r=cli(b,'f',['config system interface',`edit "${P[0]}"`,'set ip 198.51.100.2 255.255.255.0','next',`edit "${P[1]}"`,'set ip 10.1.1.1 255.255.255.0','next','end','config firewall vip','edit "web"','set extip 198.51.100.2',`set extintf "${P[0]}"`,'set portforward enable','set mappedip "10.1.1.10"','set extport 8443','set mappedport 443','next','end',
  'config firewall policy','edit 1','set name inbound-web',`set srcintf "${P[0]}"`,`set dstintf "${P[1]}"`,'set srcaddr all','set dstaddr "web"','set action accept','set service HTTPS','set schedule always','set utm-status enable','set ips-sensor "default"','next','end'],rt);assert.deepEqual(r.errors,[]);b=r.b;
 assert.deepEqual(b.devices[1].net?.nat?.forwards?.map(f=>[f.proto,f.outsidePort,f.inside,f.insidePort,f.outside]),[['tcp',8443,'10.1.1.10',443,'198.51.100.2']]);assert.equal(b.devices[1].net?.ips?.mode,'ips');
 assert.match(show(b,'f','get firewall vip',rt),/name: web\s+extip: 198\.51\.100\.2\s+mappedip: 10\.1\.1\.10\s+portforward: enable\s+protocol: tcp\s+extport: 8443\s+mappedport: 443/);
 const Q=ports(b.devices[2]).map(p=>cliName(b.devices[2],p));
 r=cli(b,'p',['configure',`set network interface ethernet ${Q[0]} layer3 ip 192.0.2.2/24`,`set network interface ethernet ${Q[1]} layer3 ip 10.2.2.1/24`,`set zone untrust network layer3 ${Q[0]}`,`set zone trust network layer3 ${Q[1]}`,'set service svc-ssh2222 protocol tcp port 2222',
  'set rulebase nat rules ssh-in from untrust to untrust source any destination 192.0.2.2 service svc-ssh2222 destination-translation translated-address 10.2.2.20 translated-port 22',
  'set rulebase security rules allow-ssh from untrust to trust source any destination any application any service any action allow profile-setting profiles vulnerability strict','commit'],rt);assert.deepEqual(r.errors,[]);b=r.b;
 assert.deepEqual(b.devices[2].net?.nat?.forwards?.map(f=>[f.proto,f.outsidePort,f.inside,f.insidePort,f.outside]),[['tcp',2222,'10.2.2.20',22,'192.0.2.2']]);assert.equal(b.devices[2].net?.ips?.mode,'ips');
});

test('IPS disabled signatures: FortiOS sensor entries (status disable / action pass per rule), PAN-OS vulnerability threat-exceptions, UniFi signature suppression → ips.disabled',()=>{
 const rt=newRt();let b=board([dev('firewall','f','FGT','fortigate-100f'),dev('firewall','p','PA','pa-3220'),dev('router','g','UDM','udm-pro')]);
 const P=ports(b.devices[0]).map(p=>cliName(b.devices[0],p));
 let r=cli(b,'f',['config system interface',`edit "${P[0]}"`,'set ip 198.51.100.2 255.255.255.0','next',`edit "${P[1]}"`,'set ip 10.1.1.1 255.255.255.0','next','end',
  'config ips sensor','edit "lab"','config entries','edit 1','set severity high critical','set action block','next','edit 2','set rule 2019284','set status disable','next','edit 3','set rule 2010935','set action pass','next','end','next','end',
  'config firewall policy','edit 1','set name out',`set srcintf "${P[1]}"`,`set dstintf "${P[0]}"`,'set srcaddr all','set dstaddr all','set action accept','set service ALL','set schedule always','set utm-status enable','set ips-sensor "lab"','next','end'],rt);assert.deepEqual(r.errors,[]);b=r.b;
 assert.deepEqual(b.devices[0].net?.ips,{mode:'ips',disabled:['ssh.bruteforce','telnet.inbound']});
 const Q=ports(b.devices[1]).map(p=>cliName(b.devices[1],p));
 r=cli(b,'p',['configure',`set network interface ethernet ${Q[0]} layer3 ip 192.0.2.2/24`,`set network interface ethernet ${Q[1]} layer3 ip 10.2.2.1/24`,`set zone untrust network layer3 ${Q[0]}`,`set zone trust network layer3 ${Q[1]}`,
  'set profiles vulnerability LAB-VP rules block-all action reset-both','set profiles vulnerability LAB-VP threat-exception 2001219 action allow',
  'set rulebase security rules out from trust to untrust source any destination any application any service any action allow profile-setting profiles vulnerability LAB-VP','commit'],rt);assert.deepEqual(r.errors,[]);b=r.b;
 assert.deepEqual(b.devices[1].net?.ips,{mode:'ips',disabled:['scan.portsweep']});
 assert.match(cli(b,'p',['configure','set rulebase security rules out profile-setting profiles vulnerability NOPE','commit'],rt).out,/vulnerability 'NOPE' is not a valid reference/);
 const s=defaultSite(b,b.devices[2]);s.ids='block';s.idsSuppress=['rdp.bruteforce'];const c=compileUnifi(b,'g',s);assert.deepEqual(c.board.devices[2].net?.ips,{mode:'ips',disabled:['rdp.bruteforce']});
});
