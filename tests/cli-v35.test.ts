/* v35: completion engine for every vendor, quick commands, AP CLIs (CW9166I pointer, AP-635 AOS 10 running-config),
   console-AAA exit, Opengear console server with serial bridging, port names from labels (710P, EX4300/EX4400). */
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {ports,type Board} from '../src/board.ts';
import {dev,board,cli,show,newRt} from './enterprise-kit.ts';
import {runLiveCli,consoleStartCli,cliPrompt,autocompleteCli} from '../src/manage.ts';
import {complete,completeLine,quickCommands} from '../src/cli/complete.ts';
import {cliName,resolveIf} from '../src/cli/common.ts';
import {plugService} from '../src/service.ts';

test('complete(): every vendor completes the last token without duplicating words; quickCommands are vendor-correct',()=>{
 const cases:[string,string,string,string][]=[['ios','exec','show ver','show version '],['ios','exec','sh','show '],['junos','exec','show int','show interfaces '],['aruba','exec','show im','show images '],['fortios','exec','exe','execute '],['panos','exec','show sys','show system '],
  ['nvue','exec','nv action fe','nv action fetch '],['sonic','exec','show interfaces st','show interfaces status '],['iosxr','exec','show ipv4 interface br','show ipv4 interface brief '],['ciena','exec','software sh','software show '],['nodegrid','exec','show /system/ab','show /system/about/ '],['opengear','exec','ogcli get po','ogcli get ports '],['ap','exec','show cap','show capwap ']];
 for(const [f,m,l,want] of cases)assert.equal(completeLine(f as never,m,l),want,`${f}: ${l}`);
 assert.deepEqual(complete('ios','exec','show ver').candidates,['version']);assert.equal(complete('nxos','exec','show int').replace,'interface');
 assert.doesNotMatch(completeLine('ios','exec','show ver'),/show show/);
 const qc=(f:string)=>quickCommands(f).map(q=>q.cmd);assert.ok(qc('junos').includes('show vlans')&&!qc('junos').includes('show vlan brief'));assert.ok(qc('fortios').includes('get system status'));assert.ok(qc('panos').includes('show system info'));assert.ok(qc('aruba').includes('show images'));
 const d=dev('switch','a','A','cx6300m-48p');assert.equal(autocompleteCli(d,{mode:'exec',port:''},'show im'),'show images ');
});

test('port names come from the jack label: Arista 710P Ethernet1, EX4300/EX4400 rear et-0/1/x',()=>{
 const a=dev('switch','a','A','arista-710p-16p');assert.equal(cliName(a,'Cu1'),'Ethernet1');assert.equal(resolveIf(a,'Ethernet1'),'Cu1');
 const r=cli(board([a]),'a',['enable','configure terminal','interface Ethernet1','description uplink','no shutdown','end'],newRt());assert.deepEqual(r.errors,[]);
 const e3=dev('switch','e','E','ex4300-48p');assert.ok(ports(e3).some(p=>cliName(e3,p)==='et-0/1/0'));const e4=dev('switch','f','F','ex4400-48p');assert.ok(ports(e4).some(p=>cliName(e4,p)==='et-0/1/1'));
});

test('APs: CW9166I config commands point to the controller/Config tab; AP-635 show running-config is AOS 10 Instant format with pipes',()=>{
 const rt=newRt();const b=board([dev('ap','c','CW','cw9166i'),dev('ap','r','AR','ap-635')]);
 const c=runLiveCli(b,'c',{mode:'exec',port:''},'configure terminal',rt).output;assert.match(c,/lightweight \(CAPWAP\) mode[\s\S]*Config tab/);assert.doesNotMatch(c,/Invalid input/);
 assert.match(runLiveCli(b,'c',{mode:'exec',port:''},'show capwap client rcb',rt).output,/OperationState\s+: UP/);
 const rc=runLiveCli(b,'r',{mode:'exec',port:''},'show running-config',rt).output;assert.match(rc,/^version 10\.6\.0\.0-10\.6\.0\.3$/m);assert.match(rc,/^virtual-controller-country US$/m);assert.match(rc,/^name AR$/m);
 assert.equal(runLiveCli(b,'r',{mode:'exec',port:''},'show running-config | include ^name',rt).output,'name AR');assert.equal(runLiveCli(b,'r',{mode:'exec',port:''},'enable',rt).output,'');
 assert.match(runLiveCli(b,'r',{mode:'exec',port:''},'show version',rt).output,/Version 10\.6\.0\.3/);
});

test('console AAA: exit ends the console session — Press RETURN, then User Access Verification / Username again',()=>{
 const rt=newRt();let b=board([dev('router','r','R1','c8300-2n2s-4t2x')]);b=cli(b,'r',['configure terminal','username admin privilege 15 secret Pa55','aaa new-model','aaa authentication login default local','end'],rt).b;const id=b.devices[0].id;
 let r=runLiveCli(b,id,consoleStartCli(b.devices[0]),'admin',rt);r=runLiveCli(b,id,r.session,'Pa55',rt);assert.equal(r.session.mode,'exec');
 r=runLiveCli(b,id,r.session,'exit',rt);assert.match(r.output,/Press RETURN to get started\./);assert.equal(cliPrompt(b.devices[0],r.session),'');
 r=runLiveCli(b,id,r.session,'',rt);assert.match(r.output,/User Access Verification\n\nUsername: $/);assert.equal(r.session.confirm,'conuser');
});

test('Opengear CM8148: ogcli ports, baud mismatch garbles, pmshell bridges a cabled serial port to the device console until ~.',()=>{
 const rt=newRt();let b:Board=board([dev('switch','o','OG','opengear-cm8148'),dev('switch','s','CORE1','c9300-48p'),dev('switch','x','CX1','cx-8325-jl625a')]); /* v40: the CX 6300 has only a USB-C console; the 8325 has an RJ-45 one */
 const og=b.devices[0];for(const [port,to] of [['Ser1','s'],['Ser2','x']] as const){const q=plugService(b,{device:og.id,port},{device:to,port:'Con1'},'console-rollover');assert.ok(q.board,q.reason);b=q.board!;}
 assert.equal((b.serviceCables??[]).length,2,'two console cables');
 assert.match(cliPrompt(og,{mode:'exec',port:''}),/^root@og:~#$/);
 let r=runLiveCli(b,og.id,{mode:'exec',port:''},'ogcli get ports',rt);assert.match(r.output,/ports\[0\]\.connected_device="CORE1 \(RJ-45 console\)"/);
 r=runLiveCli(b,og.id,{mode:'exec',port:''},'pmshell -l port01',rt);assert.match(r.output,/Connected to port 1: 9600 8N1/);let s=r.session;
 assert.equal(cliPrompt(og,s),'CORE1>');r=runLiveCli(b,og.id,s,'enable',rt);s=r.session;r=runLiveCli(b,og.id,s,'show version | include IOS XE',rt);assert.match(r.output,/Cisco IOS XE Software/);s=r.session;
 r=runLiveCli(b,og.id,s,'~.',rt);assert.match(r.output,/Disconnected from port 1/);s=r.session;assert.match(cliPrompt(og,s),/^root@og/);
 r=runLiveCli(b,og.id,s,'pmshell -l port02',rt);assert.match(r.output,/garbled[\s\S]*expects 115200/);
 r=runLiveCli(r.board,og.id,{mode:'exec',port:''},'ogcli update port "ports-2" baudrate=\\"115200\\" label=\\"cx1\\"',rt);b=r.board;r=runLiveCli(b,og.id,{mode:'exec',port:''},'pmshell -l port02',rt);assert.doesNotMatch(r.output,/garbled/);assert.match(r.output,/\(cx1\)/);
 assert.match(runLiveCli(b,og.id,{mode:'exec',port:''},'pmshell -l port07',rt).output,/nothing is cabled to Serial 7/);
 const pf=runLiveCli(b,og.id,{mode:'exec',port:''},'ogcli get physifs',rt).output;for(const n of ['net1','net2','net3','net4'])assert.match(pf,new RegExp(`device="${n}"`));assert.match(pf,/physifs\[2\]\.description="SFP\+? 1?0?G uplink"/);assert.match(runLiveCli(b,og.id,{mode:'exec',port:''},'ifconfig',rt).output,/^net4: [\s\S]*SFP/m);
});

test('quick-command backends: FTD show conn lists the engine sessions; NVUE nv show vrf default router rib ipv4 route; NX-OS chip is show port-channel summary',()=>{
 const rt=newRt();const f=board([dev('firewall','f','FW','fpr-1140')]);const fd=f.devices[0];
 const fake=Object.assign(Object.create(rt),{fwSessions:()=>[{dev:fd.id,proto:'tcp',src:'10.1.1.20',dst:'93.184.216.34',sport:51514,dport:443,ingress:'Cu2',t:Date.now()-5000,fp:'',acl:''}]});
 const c=runLiveCli(f,fd.id,consoleStartCli(fd),'show conn',fake).output;assert.match(c,/^1 in use, 1 most used/);assert.match(c,/TCP outside  93\.184\.216\.34:443 inside  10\.1\.1\.20:51514, idle 0:00:0\d, bytes \d+, flags UIO N1/);
 assert.match(runLiveCli(f,fd.id,consoleStartCli(fd),'show conn count',rt).output,/^0 in use/);
 let n=board([dev('switch','n','LEAF','sn5600')]);n=cli(n,'n',['nv set interface swp1 ip address 10.5.5.1/24','nv set interface eth0 ip address 192.168.200.10/24','nv set vrf mgmt router static 0.0.0.0/0 via 192.168.200.1','nv config apply'],rt).b;
 const r=runLiveCli(n,'n',{mode:'exec',port:''},'nv show vrf default router rib ipv4 route',rt).output;assert.match(r,/^Route\s+Protocol\s+Distance/m);
 assert.match(runLiveCli(n,'n',{mode:'exec',port:''},'nv show vrf mgmt router rib ipv4 route',rt).output,/0\.0\.0\.0\/0\s+static\s+1\s+192\.168\.200\.1/);
 assert.ok(quickCommands('nxos').some(q=>q.cmd==='show port-channel summary'));assert.ok(!quickCommands('nxos').some(q=>/vpc/.test(q.cmd)));
});
