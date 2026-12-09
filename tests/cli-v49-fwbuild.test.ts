/* v49 full build — firewalls: FortiOS iprange / addrgrp / service custom+group / ippool / diagnose debug flow / failed-block recovery;
   PAN-OS ip-range / fqdn / address-group / service ports / show log; VIP ICMP honours the policy; IOS lines → FortiOS / PAN-OS equivalents; host-firewall-allow intent */
import test from 'node:test';import assert from 'node:assert/strict';
import {make,blank,type Board,type Device} from '../src/board.ts';
import {runLiveCli,consoleStartCli} from '../src/manage.ts';
import {commandsFor} from '../src/cli/intents.ts';
import {createNetRuntime} from '../src/net/engine.ts';
type Any=any; // eslint-disable-line @typescript-eslint/no-explicit-any
const fw=(mk:string):Device=>({...make('firewall',0),id:'f',name:'FW-1',modelKey:mk,net:{setupDone:true}} as Any);
function cli(d:Device,lines:string[],rt?:Any){let b:Board={...blank(),devices:[d]} as Any;let s:Any=consoleStartCli(d);const o:string[]=[];const fails:string[]=[];for(const l of lines){const r=runLiveCli(b,'f',s,l,rt);b=r.board;s=r.session;o.push(r.output);if(r.failure)fails.push(`${l} ⇒ ${r.output.split('\n')[0]}`);}return {b,o,fails,n:b.devices[0].net as Any};}
const FG_BASE=['config system interface','edit port1','set ip 10.0.0.1 255.255.255.0','set allowaccess ping https ssh','next','edit wan1','set ip 203.0.113.2 255.255.255.0','next','end','config router static','edit 1','set gateway 203.0.113.1','set device wan1','next','end'];

test('FortiOS: iprange address, addrgrp, service custom + group, ippool + policy poolname — accepted and compiled',()=>{
 const r=cli(fw('fortigate-100f'),[...FG_BASE,'config firewall address','edit SRV','set subnet 10.0.0.10 255.255.255.255','next','edit RANGE','set type iprange','set start-ip 10.0.0.100','set end-ip 10.0.0.131','next','end',
  'config firewall addrgrp','edit SERVERS','set member SRV RANGE','next','end','config firewall service custom','edit WEB8080','set tcp-portrange 8080','next','end','config firewall service group','edit WEBS','set member HTTP WEB8080','next','end',
  'config firewall ippool','edit P1','set type overload','set startip 203.0.113.20','set endip 203.0.113.20','next','end',
  'config firewall policy','edit 1','set name out','set srcintf port1','set dstintf wan1','set srcaddr SERVERS','set dstaddr all','set action accept','set schedule always','set service WEBS','set nat enable','set ippool enable','set poolname P1','next','end']);
 assert.deepEqual(r.fails,[]);const m=r.n.fwModel;const p=m.policies.find((x:Any)=>x.name==='out');
 assert.deepEqual(p.src,['SRV','RANGE#0','RANGE#1','RANGE#2','RANGE#3']);assert.equal(m.addresses['RANGE#0'],'10.0.0.100/30');assert.equal(m.addresses['RANGE#2'],'10.0.0.112/28');assert.equal(m.addresses['RANGE#3'],'10.0.0.128/30');assert.ok(p.svc.includes('HTTP')&&p.svc.includes('tcp/8080'),p.svc.join(','));
 assert.deepEqual(r.n.nat.overload.pool,{name:'P1',start:'203.0.113.20',end:'203.0.113.20',type:'overload'});});

test('FortiOS: a failed config block is skipped (no cascade of parse errors); bad references still refused',()=>{
 const r=cli(fw('fortigate-100f'),['config firewall addrgrpx','edit G','set member SRV','next','end','get system status','config firewall addrgrp','edit G','set member NOPE']);
 assert.match(r.o[0],/command parse error before/);assert.deepEqual(r.o.slice(1,4),['','','']);assert.match(r.o[4],/skipped the rest of the failed config block/);assert.match(r.o[5],/Version: /);assert.match(r.o[8],/entry not found in datasource/);});

test('FortiOS: diagnose debug flow trace shows the route and the allowing policy',()=>{const rt:Any=createNetRuntime();
 const r=cli(fw('fortigate-100f'),[...FG_BASE,'config firewall policy','edit 1','set name out','set srcintf port1','set dstintf wan1','set srcaddr all','set dstaddr all','set action accept','set schedule always','set service ALL','set nat enable','next','end',
  'diagnose debug flow filter addr 8.8.8.8','diagnose debug flow show function-name enable','diagnose debug flow trace start 10','diagnose debug enable'],rt);
 const t=r.o.at(-1)!;assert.match(t,/received a packet\(proto=1, 10\.0\.0\.\d+:1->8\.8\.8\.8:2048\) .*from port1/);assert.match(t,/find a route: flag=04000000 gw-203\.0\.113\.1 via wan1/);assert.match(t,/Allowed by Policy-out: SNAT/);});

test('VIP: ICMP to the published address is permitted when the policy allows PING/ALL to the VIP (FortiOS)',()=>{
 const base=[...FG_BASE,'config firewall vip','edit WEB','set extip 203.0.113.10','set extintf wan1','set mappedip 10.0.0.10','set portforward enable','set extport 443','set mappedport 443','next','end'];
 const pol=(svc:string)=>['config firewall policy','edit 2','set name in','set srcintf wan1','set dstintf port1','set srcaddr all','set dstaddr WEB','set action accept','set schedule always',`set service ${svc}`,'next','end'];
 const allow=(x:Any)=>Object.values(x.acls??{}).some((a:Any)=>a.rules.some((r:Any)=>r.action==='permit'&&r.proto==='icmp'&&r.dst==='host 203.0.113.10'));
 assert.ok(allow(cli(fw('fortigate-100f'),[...base,...pol('ALL')]).n),'ALL admits ping to the VIP');assert.ok(allow(cli(fw('fortigate-100f'),[...base,...pol('PING HTTPS')]).n),'PING admits ping');assert.ok(!allow(cli(fw('fortigate-100f'),[...base,...pol('HTTPS')]).n),'HTTPS only: no ping');});

test('PAN-OS: ip-range / fqdn addresses, address-group, multi-port service resolve in security rules; show log traffic|system',()=>{
 const r=cli(fw('pa-3220'),['configure','set network interface ethernet ethernet1/1 layer3 ip 10.0.0.1/24','set network interface ethernet ethernet1/2 layer3 ip 203.0.113.2/24','set zone trust network layer3 ethernet1/1','set zone untrust network layer3 ethernet1/2',
  'set address RANGE ip-range 10.0.0.100-10.0.0.103','set address UPD fqdn updates.example.com','set address SRV ip-netmask 10.0.0.10/32','set address-group G static [ SRV RANGE ]','set service WEB protocol tcp port 8080,8443',
  'set rulebase security rules R1 from trust to untrust source G destination any application any service WEB action allow','commit','exit','show log traffic','show log system']);
 assert.deepEqual(r.fails,[]);const p=r.n.fwModel.policies.find((x:Any)=>x.name==='R1');assert.deepEqual(p.src,['SRV','RANGE#0']);assert.deepEqual(p.svc,['tcp/8080','tcp/8443']);assert.equal(r.n.fwModel.addresses['RANGE#0'],'10.0.0.100/30');
 assert.match(r.o.at(-2)!,/Time\s+App\s+From\s+Src Port\s+Source/);assert.match(r.o.at(-1)!,/Commit job succeeded|PAN-OS started/);});

test('failure hook: IOS lines on FortiOS / PAN-OS get the object-based equivalent',()=>{
 const f=cli(fw('fortigate-100f'),['hostname EDGE1','ip route 0.0.0.0 0.0.0.0 203.0.113.1']);assert.ok((runLiveCli({...blank(),devices:[fw('fortigate-100f')]} as Any,'f',consoleStartCli(fw('fortigate-100f')),'hostname EDGE1').failure as Any)?.recovery?.equivalent?.includes('    set hostname EDGE1'));
 assert.match(f.o[1],/config router static[\s\S]*set gateway 203\.0\.113\.1/);
 const p=runLiveCli({...blank(),devices:[fw('pa-3220')]} as Any,'f',consoleStartCli(fw('pa-3220')),'ip address 10.0.0.1 255.255.255.0');assert.ok(((p.failure as Any)?.recovery?.equivalent??[]).some((l:string)=>/layer3 ip 10\.0\.0\.1\/24/.test(l)),JSON.stringify(p.failure));});

test('host-firewall-allow intent renders per host OS / tool',()=>{
 const lin:Any={...make('server',0),id:'s',name:'S',net:{setupDone:true}};const win:Any={...make('workstation',0),id:'w',name:'W',net:{setupDone:true}};
 assert.ok((commandsFor(lin,'host-firewall-allow',{dir:'in',proto:'tcp',port:22,action:'allow',name:'ssh'} as Any) as Any).lines.includes('sudo ufw allow 22/tcp'));
 assert.ok((commandsFor({...lin,net:{setupDone:true,hostFirewall:{tool:'firewalld',rules:[]}}},'host-firewall-allow',{proto:'tcp',port:443} as Any) as Any).lines.includes('sudo firewall-cmd --permanent --add-port=443/tcp'));
 const w=(commandsFor(win,'host-firewall-allow',{dir:'in',proto:'icmp',name:'Ping'} as Any) as Any).lines;assert.ok(w.some((l:string)=>/New-NetFirewallRule -DisplayName "Ping" -Direction Inbound -Protocol ICMPv4 -IcmpType 8 -Action Allow/.test(l)),w.join('|'));});
