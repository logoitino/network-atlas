/* v49 full build — host side: Linux nmcli / netplan / resolvectl / dig / journalctl / ls / files, DHCP+DNS roles, host firewalls;
   Windows PowerShell core cmdlets, Windows Server DHCP/DNS roles, netsh interface show / advfirewall / netsh errors */
import test from 'node:test';import assert from 'node:assert/strict';
import {make,blank,type Board,type Device} from '../src/board.ts';
import {runHostSession,} from '../src/manage.ts';
import {hostPrompt} from '../src/hostShell.ts';
import {createNetRuntime} from '../src/net/engine.ts';
type Any=any; // eslint-disable-line @typescript-eslint/no-explicit-any
const srv=(os?:string):Device=>({...make('server',0),id:'s',name:'SRV1',net:{setupDone:true,...(os?{host:{os}}:{})}} as Any);
const pc=():Device=>({...make('workstation',0),id:'s',name:'PC1',net:{setupDone:true}} as Any);
function sh(d:Device,lines:string[]){const rt:Any=createNetRuntime();let b:Board={...blank(),devices:[d]} as Any;let s:Any={};const o:string[]=[];for(const l of lines){const r=runHostSession(b,rt,'s',s,l);b=r.board;s=r.session;o.push(r.output);}return {b,o,n:b.devices[0].net as Any,d:b.devices[0]};}
const nic=(d:Device)=>{const r=sh(d,['ip -br link']);return r.o[0].split('\n').map(l=>l.split(/\s+/)[0]).find(x=>/^en|^eth/.test(x))!;};

test('Linux nmcli: ethernet static IP / gateway / DNS, VLAN and bond connections apply through the host stack',()=>{const d=srv();const e=nic(d);
 const r=sh(d,[`nmcli con add type ethernet con-name LAN ifname ${e} ipv4.method manual ipv4.addresses 10.0.0.10/24 ipv4.gateway 10.0.0.1 ipv4.dns 10.0.0.53`,'nmcli con show','ip -br addr',`nmcli con add type vlan con-name V10 dev ${e} id 10 ipv4.method manual ipv4.addresses 10.10.0.10/24`,'nmcli dev status']);
 assert.match(r.o[0],/Connection 'LAN' \(.*\) successfully added\./);assert.doesNotMatch(r.o[0],/Error/);assert.equal(r.n.host.ip,'10.0.0.10');assert.equal(r.n.host.gateway,'10.0.0.1');assert.equal(r.n.host.dns,'10.0.0.53');
 assert.match(r.o[1],/LAN\s+\S+\s+ethernet/);assert.ok((r.n.hostExtra.vlans??[]).some((v:Any)=>v.vlan===10&&v.ip==='10.10.0.10'),JSON.stringify(r.n.hostExtra));assert.match(r.o[4],new RegExp(`${e}\\.10\\s+vlan\\s+connected`));
 const bad=sh(d,['nmcli con add type ethernet con-name X ifname eth9 ipv4.addresses 10.0.0.9/24']).o[0];assert.match(bad,/device 'eth9' not found/);});

test('Linux netplan apply (yaml written with tee), resolvectl, dig @server, ls, cat',()=>{const d=srv();const e=nic(d);
 const y=`network:\\n  version: 2\\n  ethernets:\\n    ${e}:\\n      addresses: [10.0.0.20/24]\\n      routes:\\n        - to: default\\n          via: 10.0.0.1\\n      nameservers:\\n        addresses: [10.0.0.53]`;
 const r=sh(d,[`printf "${y}" | sudo tee /etc/netplan/01-lab.yaml`,'ls /etc/netplan','sudo netplan apply','resolvectl dns '+e+' 10.0.0.54','resolvectl status','cat /etc/netplan/01-lab.yaml']);
 assert.equal(r.o[1],'01-lab.yaml');assert.equal(r.o[2],'',r.o[2]);assert.equal(r.n.host.ip,'10.0.0.20');assert.equal(r.n.host.gateway,'10.0.0.1');assert.equal(r.n.host.dns,'10.0.0.54');assert.match(r.o[4],/DNS Servers: 10\.0\.0\.54/);assert.match(r.o[5],/addresses: \[10\.0\.0\.20\/24\]/);});

test('Linux DHCP role: isc-dhcp-server needs the package and a subnet block; then services.dhcp scopes; stop disables; journalctl shows it',()=>{
 const r=sh(srv(),['sudo systemctl enable --now isc-dhcp-server','sudo apt install isc-dhcp-server','sudo systemctl enable --now isc-dhcp-server','journalctl -u isc-dhcp-server',
  'echo "subnet 10.0.0.0 netmask 255.255.255.0 { range 10.0.0.100 10.0.0.200; option routers 10.0.0.1; option domain-name-servers 10.0.0.53; }" | sudo tee /etc/dhcp/dhcpd.conf','sudo systemctl restart isc-dhcp-server','systemctl is-active isc-dhcp-server']);
 assert.match(r.o[0],/Unit isc-dhcp-server\.service not found/);assert.match(r.o[2],/failed/);assert.match(r.o[3],/No subnet declaration/);assert.equal(r.o[6],'active');
 assert.deepEqual(r.n.services.dhcp,{enabled:true,scopes:[{name:'DHCPD1',network:'10.0.0.0',mask:'255.255.255.0',range:{start:'10.0.0.100',end:'10.0.0.200'},router:'10.0.0.1',dns:['10.0.0.53']}]});
 const st=sh(r.d,['sudo systemctl stop isc-dhcp-server']);assert.equal(st.n.services.dhcp.enabled,false);});

test('Linux DHCP/DNS roles: kea, dnsmasq (dhcp-range, address=, server=), bind zone + forwarders → services.dhcp / services.dns',()=>{
 const k=sh(srv(),['sudo apt install kea-dhcp4-server','echo \'{"Dhcp4":{"subnet4":[{"subnet":"10.1.0.0/24","pools":[{"pool":"10.1.0.50 - 10.1.0.99"}],"option-data":[{"name":"routers","data":"10.1.0.1"}]}]}}\' | sudo tee /etc/kea/kea-dhcp4.conf','sudo systemctl restart kea-dhcp4-server']);
 assert.deepEqual(k.n.services.dhcp.scopes[0],{name:'KEA1',network:'10.1.0.0',mask:'255.255.255.0',range:{start:'10.1.0.50',end:'10.1.0.99'},router:'10.1.0.1'});
 const m=sh(srv(),['sudo dnf install dnsmasq','printf "dhcp-range=10.2.0.100,10.2.0.150,255.255.255.0,12h\\ndhcp-option=3,10.2.0.1\\naddress=/web.corp.lan/10.2.0.80\\nserver=8.8.8.8" | sudo tee /etc/dnsmasq.conf','sudo systemctl enable --now dnsmasq']);
 assert.equal(m.n.services.dhcp.scopes[0].range.start,'10.2.0.100');assert.deepEqual(m.n.services.dns,{enabled:true,records:[{name:'web.corp.lan',type:'A',value:'10.2.0.80'}],forwarders:['8.8.8.8']});
 const z=sh(srv(),['sudo apt install bind9','printf "\\$ORIGIN corp.lan.\\nsrv1 IN A 10.0.0.10\\nwww IN CNAME srv1" | sudo tee /etc/bind/db.corp.lan','echo "options { forwarders { 1.1.1.1; }; };" | sudo tee /etc/bind/named.conf.options','sudo systemctl restart bind9']);
 assert.deepEqual(z.n.services.dns.records,[{name:'srv1.corp.lan',type:'A',value:'10.0.0.10'},{name:'www.corp.lan',type:'CNAME',value:'srv1.corp.lan'}]);assert.deepEqual(z.n.services.dns.forwarders,['1.1.1.1']);});

test('Linux host firewalls: ufw, firewall-cmd (permanent + reload), iptables, nft → net.hostFirewall',()=>{
 const u=sh(srv(),['sudo ufw default deny incoming','sudo ufw allow 22/tcp','sudo ufw allow from 10.0.0.0/24 to any port 161 proto udp','sudo ufw enable','sudo ufw status numbered']);
 assert.equal(u.n.hostFirewall.enabled,true);assert.equal(u.n.hostFirewall.default,'deny');assert.deepEqual(u.n.hostFirewall.rules.filter((r:Any)=>r.name!=='before.rules'),[{action:'allow',dir:'in',proto:'tcp',port:'22'},{action:'allow',dir:'in',proto:'udp',port:'161',src:'10.0.0.0/24'}]);assert.match(u.o[4],/\[ 1\] 22\/tcp/);
 const f=sh(srv(),['sudo firewall-cmd --permanent --add-service=http','sudo firewall-cmd --list-services','sudo firewall-cmd --reload','sudo firewall-cmd --list-services']);assert.equal(f.o[1],'');assert.equal(f.o[3],'http');assert.equal(f.n.hostFirewall.rules[0].port,'80');
 const i=sh(srv(),['sudo iptables -A INPUT -m conntrack --ctstate ESTABLISHED,RELATED -j ACCEPT','sudo iptables -A INPUT -p tcp --dport 22 -j ACCEPT','sudo iptables -P INPUT DROP','sudo iptables -L -n']);assert.equal(i.n.hostFirewall.default,'deny');assert.match(i.o[3],/Chain INPUT \(policy DROP\)[\s\S]*tcp dpt:22/);
 const n=sh(srv(),['sudo nft add table inet filter','sudo nft add chain inet filter input { type filter hook input priority 0 ; policy drop ; }','sudo nft add rule inet filter input tcp dport { 22, 443 } accept','sudo nft list ruleset']);assert.deepEqual(n.n.hostFirewall.rules.map((r:Any)=>r.port),['22','443']);assert.match(n.o[3],/policy drop/);});

test('Windows: PowerShell mode + core cmdlets (address, DNS, VLAN, team, Resolve-DnsName, firewall rules/profiles, Rename-Computer)',()=>{
 const r=sh(pc(),['powershell','New-NetIPAddress -InterfaceAlias Ethernet -IPAddress 10.0.0.30 -PrefixLength 24 -DefaultGateway 10.0.0.1','Set-DnsClientServerAddress -InterfaceAlias Ethernet -ServerAddresses 10.0.0.53','Get-NetIPConfiguration','Set-NetAdapter -Name Ethernet -VlanID 20',
  'New-NetFirewallRule -DisplayName "Allow RDP" -Direction Inbound -Protocol TCP -LocalPort 3389 -Action Allow','Get-NetFirewallProfile','Get-Bogus','exit','Get-NetIPConfiguration']);
 assert.match(r.o[0],/Windows PowerShell/);assert.equal(r.n.host.ip,'10.0.0.30');assert.equal(r.n.host.dns,'10.0.0.53');assert.match(r.o[3],/IPv4Address\s+: 10\.0\.0\.30[\s\S]*DNSServer\s+: 10\.0\.0\.53/);assert.equal(r.n.host.vlanTag,20);
 assert.deepEqual(r.n.hostFirewall.rules,[{action:'allow',dir:'in',proto:'tcp',port:'3389',name:'Allow RDP'}]);assert.equal(r.n.hostFirewall.default,'deny');assert.match(r.o[6],/DefaultInboundAction\s+: Block/);
 assert.match(r.o[7],/The term 'Get-Bogus' is not recognized as the name of a cmdlet/);assert.match(r.o[9],/is not recognized as an internal or external command/,'back in cmd after exit');});

test('Windows netsh: interface show interface, advfirewall add/show/delete rule, profile state; netsh\'s own error otherwise',()=>{
 const r=sh(pc(),['netsh interface show interface','netsh advfirewall firewall add rule name=ICMP dir=in action=allow protocol=icmpv4','netsh advfirewall firewall show rule name=ICMP','netsh advfirewall set allprofiles state off','netsh advfirewall show allprofiles','netsh bogus thing']);
 assert.match(r.o[0],/Admin State\s+State\s+Type\s+Interface Name[\s\S]*Ethernet/);assert.equal(r.o[1],'Ok.\n');assert.match(r.o[2],/Rule Name:\s+ICMP[\s\S]*Protocol:\s+ICMP/);assert.equal(r.n.hostFirewall.enabled,false);assert.match(r.o[4],/State\s+OFF/);assert.equal(r.o[5],'The following command was not found: bogus thing.');});

test('Windows Server (server with host.os windows): DHCP/DNS roles via PowerShell → services.dhcp / services.dns; Windows 11 refuses them',()=>{
 const r=sh(srv('windows'),['powershell','Add-DhcpServerv4Scope -Name LAN -StartRange 10.0.0.100 -EndRange 10.0.0.200 -SubnetMask 255.255.255.0','Install-WindowsFeature DHCP -IncludeManagementTools','Add-DhcpServerv4Scope -Name LAN -StartRange 10.0.0.100 -EndRange 10.0.0.200 -SubnetMask 255.255.255.0','Set-DhcpServerv4OptionValue -ScopeId 10.0.0.0 -Router 10.0.0.1 -DnsServer 10.0.0.53 -DnsDomain corp.lan','Add-DhcpServerv4ExclusionRange -ScopeId 10.0.0.0 -StartRange 10.0.0.150 -EndRange 10.0.0.160',
  'Install-WindowsFeature DNS','Add-DnsServerPrimaryZone -Name corp.lan -ZoneFile corp.lan.dns','Add-DnsServerResourceRecordA -ZoneName corp.lan -Name srv1 -IPv4Address 10.0.0.10','Add-DnsServerForwarder -IPAddress 8.8.8.8','Stop-Service DHCPServer']);
 assert.match(r.o[1],/Install the DHCP role first/);assert.deepEqual(r.n.services.dhcp,{enabled:false,scopes:[{name:'LAN',network:'10.0.0.0',mask:'255.255.255.0',range:{start:'10.0.0.100',end:'10.0.0.200'},router:'10.0.0.1',dns:['10.0.0.53'],domain:'corp.lan',excluded:['10.0.0.150-10.0.0.160']}]});
 assert.deepEqual(r.n.services.dns,{enabled:true,records:[{name:'srv1.corp.lan',type:'A',value:'10.0.0.10'}],forwarders:['8.8.8.8']});assert.match(hostPrompt(r.d),/^PS C:/);
 assert.match(sh(pc(),['powershell','Install-WindowsFeature DHCP']).o[1],/Windows client-based operating system/);});

test('echo/printf > / >> FILE (with or without sudo): dnsmasq address= → DNS records, dhcp-range keeps the classic handler, netplan / resolv.conf by redirect; LBFO modes',()=>{
 const r=sh(srv(),['echo "dhcp-range=LAN,10.0.0.100,10.0.0.200,255.255.255.0" >> /etc/dnsmasq.conf','echo "address=/server.campus.lab/192.168.4.10" >> /etc/dnsmasq.conf','sudo echo "address=/web.campus.lab/192.168.4.11" >> /etc/dnsmasq.conf','systemctl enable --now dnsmasq','cat /etc/dnsmasq.conf','echo "nameserver 10.9.9.9" > /etc/resolv.conf']);
 for(const o of r.o.slice(0,4))assert.doesNotMatch(o,/not found|Error|rejected/i,o);assert.ok(r.n.services.dns.records.some((x:Any)=>x.name==='server.campus.lab'&&x.value==='192.168.4.10'));assert.ok(r.n.services.dns.records.some((x:Any)=>x.name==='web.campus.lab'));assert.equal(r.n.services.dns.enabled,true);
 assert.ok((r.n.dhcpPools??[]).some((p:Any)=>p.network==='10.0.0.0'),'classic dhcp-range handler still runs');assert.match(r.o[4],/dhcp-range=[\s\S]*address=\/server\.campus\.lab\/192\.168\.4\.10/);assert.equal(r.n.host.dns,'10.9.9.9');
 for(const [mode,want] of [['SwitchIndependent','active-backup'],['Lacp','802.3ad'],['Static','balance-xor']] as const){const w=sh(srv('windows'),['powershell',`New-NetLbfoTeam -Name T1 -TeamMembers Ethernet -TeamingMode ${mode}`]);assert.equal(w.n.hostExtra.bond.mode,want);assert.ok(w.n.hostExtra.bond.members.every((p:string)=>!/Ethernet/.test(p)),'slot ids');}});

test('Windows Server: NIC team is an adapter (addressing + Get-NetAdapter), -TeamMembers arrays keep every member, address change keeps host.os; roles open their firewall ports; IIS',()=>{
 const r=sh(srv('windows'),['powershell','New-NetLbfoTeam -Name Team0 -TeamMembers "Ethernet 2","Ethernet 3" -TeamingMode SwitchIndependent -Confirm:$false','New-NetIPAddress -InterfaceAlias Team0 -IPAddress 10.0.60.10 -PrefixLength 24 -DefaultGateway 10.0.60.1','Get-NetAdapter','Set-DnsClientServerAddress -InterfaceAlias Team0 -ServerAddresses 10.0.10.10',
  'Install-WindowsFeature DHCP','New-NetFirewallRule -DisplayName "Allow ICMPv4-In" -Protocol ICMPv4 -IcmpType 8 -Direction Inbound -Action Allow','Install-WindowsFeature Web-Server -IncludeManagementTools','Get-WindowsFeature','Get-Service W3SVC']);
 assert.equal(r.n.hostExtra.bond.members.length,2);assert.equal(r.n.host.ip,'10.0.60.10');assert.equal(r.n.host.os,'windows');assert.match(r.o[3],/Team0\s+Microsoft Network Adapter Multiplexor/);assert.doesNotMatch(r.o[4],/No MSFT_NetAdapter/);assert.equal(r.n.host.dns,'10.0.10.10');
 const ports=r.n.hostFirewall.rules.map((x:Any)=>`${x.proto}/${x.port??''}`);assert.ok(ports.includes('udp/67')&&ports.includes('tcp/80')&&ports.includes('icmp/'),ports.join(','));
 assert.equal(r.n.services.http.enabled,true);assert.match(r.o[8],/\[X\] Web Server \(IIS\)\s+Web-Server\s+Installed/);assert.match(r.o[9],/Running\s+W3SVC/);});
