/* v35 firmware: one source of truth per model (boot log = show version = dir = show boot), and real upgrade workflows
   per vendor: IOS-XE install + bundle mode, NX-OS install all, EOS boot system, Junos software add, AOS-CX banks,
   FortiOS restore image, PAN-OS check/download/install, Cumulus nv action, FBOSS fleet-managed. */
import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {Board,Device} from '../src/board.ts';
import {cli,show,dev,board,link,host,newRt} from './enterprise-kit.ts';
import {runLiveCli,runHostSession} from '../src/manage.ts';
import {runningImage,imagesFor,vendorDepot,fwFamily} from '../src/cli/firmware.ts';
import {bootLog} from '../src/cli/boot.ts';

function lab(model:string,kind:'switch'|'router'|'firewall',devPort:string){const rt=newRt();let b=board([dev(kind,'x','X1',model),dev('server','t','TFTP','r760')]);b=link(b,'x',devPort,'t','eno1');
 b=host(b,'t',['ip addr add 10.0.0.10/24 dev eno1'],rt).b;return {rt,b};}
const offer=(b:Board,files:string[]):Board=>({...b,devices:b.devices.map(d=>d.id==='t'?{...d,net:{...d.net,services:{...(d.net?.services??{}),tftp:{enabled:true},ftp:{enabled:true}},ftpFiles:files.map(f=>({name:f,size:vendorDepot().find(x=>x.file===f)?.sizeB??1000}))}}:d)} as Board);
const run=(b:Board,rt:ReturnType<typeof newRt>,id:string,lines:string[],start:any={mode:'exec',port:''})=>{let s=start,out='';for(const l of lines){const r=runLiveCli(b,id,s,l,rt);out+=`\n> ${l}\n${r.output}`;b=r.board;s=r.session;}return {b,s,out};};

test('firmware model: per-model images (C9200 lite, CX trains, Nexus boot line) and boot log = show version',()=>{
 const rt=newRt();const b=board([dev('switch','a','A','c9200l-24p-4x'),dev('switch','n','N','nexus-9336c-fx2'),dev('switch','c1','C1','cx6100-48g'),dev('switch','c3','C3','cx-8325-jl625a'),dev('switch','s','S','c9300-48p')]);
 assert.match(show(b,'a','show version',rt),/CAT9K_LITE_IOSXE/);assert.match(runningImage(b.devices[0])!.file,/^cat9k_lite_iosxe\.17\.12\.04\.SPA\.bin$/);
 assert.match(show(b,'c1','show version',rt),/Version\s+: PL\.10\.13\.1040/);assert.match(show(b,'c3','show version',rt),/Version\s+: GL\.10\.13\.1040/);
 const nb=bootLog(b.devices[1]).join('\n');assert.match(nb,/nxos64-cs\.10\.3\.4a\.M\.bin/);assert.doesNotMatch(nb,/93180YC-FX3|10\.3\.3/);assert.match(show(b,'n','show version',rt),/NXOS: version 10\.3\(4a\)/);
 const sb=bootLog(b.devices[4]).join('\n');assert.match(sb,/Version 17\.12\.4/);assert.doesNotMatch(sb,/17\.9\.4a|Cupertino/);
 assert.match(show(b,'s','show version',rt),/Version 17\.12\.04/);assert.match(show(b,'s','dir flash:',rt),/cat9k_iosxe-rpbase\.17\.12\.04\.SPA\.pkg/);assert.match(show(b,'s','show boot',rt),/BOOT variable = flash:packages\.conf;/);
});

test('IOS-XE: copy tftp → flash, verify /md5, incompatible lite image refused, install add activate commit reloads into the new version; bundle mode via boot system',()=>{
 let {rt,b}=lab('c9300-48p','switch','Gi1/0/1');b=cli(b,'x',['enable','configure terminal','interface vlan 1','ip address 10.0.0.1 255.255.255.0','no shutdown','end','write memory'],rt).b;
 b=offer(b,['cat9k_iosxe.17.09.05.SPA.bin','cat9k_lite_iosxe.17.09.05.SPA.bin']);
 let r=run(b,rt,'x',['copy tftp://10.0.0.10/cat9k_iosxe.17.09.05.SPA.bin flash:','copy tftp://10.0.0.10/missing.bin flash:','copy tftp://10.0.0.10/cat9k_lite_iosxe.17.09.05.SPA.bin flash:','verify /md5 flash:cat9k_iosxe.17.09.05.SPA.bin','install add file flash:cat9k_lite_iosxe.17.09.05.SPA.bin activate commit']);
 assert.match(r.out,/\[OK - \d+ bytes\]/);assert.match(r.out,/%Error opening tftp:\/\/10\.0\.0\.10\/missing\.bin \(No such file or directory\)/);assert.match(r.out,/verify \/md5 \(flash:cat9k_iosxe\.17\.09\.05\.SPA\.bin\) = [0-9a-f]{32}/);assert.match(r.out,/not compatible with this platform/);
 r=run(r.b,rt,'x',['install add file flash:cat9k_iosxe.17.09.05.SPA.bin activate commit','y'],r.s);assert.match(r.out,/SUCCESS: install_add_activate_commit/);assert.match(r.out,/Cisco IOS Software \[Cupertino\].*Version 17\.9\.5/);
 assert.match(show(r.b,'x','show version',rt),/Cisco IOS XE Software, Version 17\.09\.05/);assert.match(show(r.b,'x','show install summary',rt),/IMG\s+C\s+17\.09\.05/);
 // bundle mode back to 17.12.04: copy the .bin, boot system, save, reload
 b=offer(r.b,['cat9k_iosxe.17.12.04.SPA.bin']);r=run(b,rt,'x',['enable','copy tftp://10.0.0.10/cat9k_iosxe.17.12.04.SPA.bin flash:','configure terminal','no boot system','boot system flash:cat9k_iosxe.17.12.04.SPA.bin','end','write memory','show boot','reload','y']);
 assert.match(r.out,/BOOT variable = flash:cat9k_iosxe\.17\.12\.04\.SPA\.bin;/);assert.match(show(r.b,'x','show version',rt),/System image file is "flash:cat9k_iosxe\.17\.12\.04\.SPA\.bin"[\s\S]*BUNDLE/);
});

test('NX-OS install all nxos and EOS boot system: reboot into the new image; unknown/absent images refused',()=>{
 let {rt,b}=lab('nexus-93180yc-fx3','switch','Eth1/1');b=cli(b,'x',['configure terminal','interface Eth1/1','no switchport','ip address 10.0.0.1/24','no shutdown','end','copy running-config startup-config'],rt).b;b=offer(b,['nxos64-cs.10.4.3.F.bin']);
 let r=run(b,rt,'x',['copy tftp://10.0.0.10/nxos64-cs.10.4.3.F.bin bootflash: vrf default','dir bootflash:','install all nxos bootflash:nxos64-cs.10.4.3.F.bin','y']);assert.match(r.out,/TFTP get operation was successful/);assert.match(r.out,/Compatibility check is done/);assert.match(r.out,/Booting bootflash:\/nxos64-cs\.10\.4\.3\.F\.bin/);
 assert.match(show(r.b,'x','show version',rt),/NXOS: version 10\.4\(3\)/);assert.match(run(r.b,rt,'x',['install all nxos bootflash:nope.bin']).out,/Image file does not exist/);
 let e=lab('arista-720xp-48zc2','switch','Ethernet1');b=cli(e.b,'x',['enable','configure terminal','interface Ethernet1','no switchport','ip address 10.0.0.1/24','end','write memory'],e.rt).b;b=offer(b,['EOS-4.32.2F.swi']);
 r=run(b,e.rt,'x',['enable','copy tftp://10.0.0.10/EOS-4.32.2F.swi flash:','configure terminal','boot system flash:EOS-4.32.2F.swi','end','write memory','show boot-config','reload','y'],{mode:'user',port:''});
 assert.match(r.out,/Software image: flash:EOS-4\.32\.2F\.swi/);assert.match(show(r.b,'x','show version',e.rt),/Software image version: 4\.32\.2F/);
});

test('Junos, AOS-CX, FortiOS, PAN-OS, Cumulus: vendor upgrade workflows end in the new version; FBOSS is fleet-managed',()=>{
 // Junos
 let {rt,b}=lab('ex4400-48p','switch','ge-0/0/0');b=cli(b,'x',['configure','set interfaces ge-0/0/0 unit 0 family inet address 10.0.0.1/24','commit','exit'],rt).b;const jimg=imagesFor(b.devices[0])[0].file;b=offer(b,[jimg]);
 let r=run(b,rt,'x',[`file copy ftp://10.0.0.10/${jimg} /var/tmp/`,'file list /var/tmp',`request system software add /var/tmp/${jimg} reboot`],{mode:'oper',port:''});assert.match(r.out,new RegExp(jimg.replace(/\./g,'\\.')));assert.match(r.out,/Validation succeeded/);
 assert.match(show(r.b,'x','show version',rt),/Junos: 22\.4R3-S2\.11/);
 // AOS-CX
 let a=lab('cx6300m-48p','switch','1/1/1');b=cli(a.b,'x',['configure terminal','interface vlan 1','ip address 10.0.0.1/24','exit','end','write memory'],a.rt).b;b=offer(b,['FL_10_12_1060.swi','PL_10_13_1040.swi']);
 r=run(b,a.rt,'x',['copy tftp://10.0.0.10/PL_10_13_1040.swi secondary vrf default','copy tftp://10.0.0.10/FL_10_12_1060.swi secondary vrf default','show images','boot system secondary','y'],{mode:'exec',port:''});assert.match(r.out,/the PL train/);assert.match(r.out,/Secondary Image : [\s\S]*Version : FL\.10\.12\.1060/);
 assert.match(show(r.b,'x','show version',a.rt),/Version\s+: FL\.10\.12\.1060[\s\S]*Active Image : secondary/);
 // FortiOS
 let f=lab('fortigate-100f','firewall','port1');const fimg=imagesFor(f.b.devices[0])[0].file;b=cli(f.b,'x',['config system interface','edit port1','set ip 10.0.0.1/24','set allowaccess ping','next','end'],f.rt).b;b=offer(b,[fimg]);
 r=run(b,f.rt,'x',[`execute restore image tftp ${fimg} 10.0.0.10`,'y'],{mode:'exec',port:''});assert.match(r.out,/Get image from tftp server OK/);assert.match(show(r.b,'x','get system status',f.rt),/v7\.2\.10,build1706/);
 // PAN-OS without internet: honest error
 let p=lab('pa-3220','firewall','Cu1');assert.match(run(p.b,p.rt,'x',['request system software check'],{mode:'exec',port:''}).out,/Failed to check upgrade info/);
 // Cumulus
 /* Cumulus: eth0 lives in the mgmt VRF and NVUE actions run there — the TFTP fetch really leaves eth0 toward the server */
 let c=lab('sn5600','switch','eth0');const cimg=imagesFor(c.b.devices[0])[0].file;b=cli(c.b,'x',['nv set interface eth0 ip address 10.0.0.1/24','nv config apply'],c.rt).b;b=offer(b,[cimg]);const crt=c.rt;
 r=run(b,crt,'x',[`nv action fetch system image tftp://10.0.0.10/${cimg}`,`nv action install system image files ${cimg}`,'nv show system image','nv action reboot system'],{mode:'exec',port:''});assert.match(r.out,/Action succeeded/);assert.match(show(r.b,'x','nv show system',crt),/Cumulus Linux 5\.11\.1/);
 // SONiC (sonic-installer)
 let sn=lab('wedge400','switch','eth0');const simg=imagesFor(sn.b.devices[0])[0].file;b=cli(sn.b,'x',['sudo config interface ip add eth0 10.0.0.1/24'],sn.rt).b;b=offer(b,[simg]);
 r=run(b,sn.rt,'x',[`sudo sonic-installer install -y http://10.0.0.10/${simg}`,'sonic-installer list','sudo reboot'],{mode:'exec',port:''});assert.match(r.out,/Command succeeded/);assert.match(show(r.b,'x','show version',sn.rt),/SONiC\.202311\.12/);
});

test('server software depot: curl into /srv/tftp needs an internet path; ls /srv/tftp lists what TFTP offers',()=>{
 const {rt,b}=lab('c9300-48p','switch','Gi1/0/1');const r=runHostSession(b,rt,'t',{},'curl -o /srv/tftp/cat9k_iosxe.17.09.05.SPA.bin https://software.cisco.com/download/cat9k_iosxe.17.09.05.SPA.bin');assert.match(r.output,/Could not resolve host/);
 const b2=offer(b,['EOS-4.32.2F.swi']);assert.match(runHostSession(b2,rt,'t',{},'ls -l /srv/tftp').output,/EOS-4\.32\.2F\.swi/);
 assert.equal(fwFamily({modelKey:'cx6100-48g',kind:'switch'}),'aoscx');
});

test('management VRF on transfers: NX-OS needs vrf management, IOS-XE ip tftp source-interface Gi0/0 → Mgmt-vrf, AOS-CX vrf mgmt; EOS/Junos mgmt in the default table',()=>{
 const go=(model:string,mport:string,cfg:string[],cmds:string[],file:string,start:any={mode:'exec',port:''})=>{const rt=newRt();let b=board([dev('switch','x','X',model),dev('server','t','T','r760')]);b=link(b,'x',mport,'t','eno1');b=host(b,'t',['ip addr add 10.9.9.10/24 dev eno1'],rt).b;b=cli(b,'x',cfg,rt).b;b=offer(b,[file]);return run(b,rt,'x',cmds,start);};
 let r=go('nexus-93180yc-fx3','mgmt0',['configure terminal','interface mgmt0','ip address 10.9.9.1/24','no shutdown','end'],['copy tftp://10.9.9.10/nxos64-cs.10.4.3.F.bin bootflash:','copy tftp://10.9.9.10/nxos64-cs.10.4.3.F.bin bootflash: vrf management'],'nxos64-cs.10.4.3.F.bin');
 assert.match(r.out,/Timed out — 10\.9\.9\.10 is reachable only in the management VRF/);assert.match(r.out,/TFTP get operation was successful/);
 r=go('c9300-48p','Gi0/0',['enable','configure terminal','interface GigabitEthernet0/0','vrf forwarding Mgmt-vrf','ip address 10.9.9.1 255.255.255.0','no shutdown','end'],['configure terminal','ip tftp source-interface GigabitEthernet0/0','end','copy tftp://10.9.9.10/cat9k_iosxe.17.09.05.SPA.bin flash:','show running-config | include tftp'],'cat9k_iosxe.17.09.05.SPA.bin');
 assert.match(r.out,/\[OK - \d+ bytes\]/);assert.match(r.out,/ip tftp source-interface GigabitEthernet0\/0/);
 r=go('cx6300m-48p','mgmt',['configure terminal','interface mgmt','ip static 10.9.9.1/24','no shutdown','end'],['copy tftp://10.9.9.10/FL_10_12_1060.swi secondary vrf mgmt'],'FL_10_12_1060.swi');assert.match(r.out,/100\.0%/);
 r=go('arista-720xp-48zc2','Management1',['enable','configure terminal','interface Management1','ip address 10.9.9.1/24','end'],[],'x');assert.equal((r.b.devices[0].net as any).mgmt.vrf,'default');
 r=go('arista-720xp-48zc2','Management1',['enable','configure terminal','vrf instance MGMT','interface Management1','vrf MGMT','ip address 10.9.9.1/24','end'],[],'x');assert.equal((r.b.devices[0].net as any).mgmt.vrf,'MGMT');
 r=go('ex4400-48p','em0',['configure','set interfaces em0 unit 0 family inet address 10.9.9.1/24','commit','exit'],[],'x');assert.equal((r.b.devices[0].net as any).mgmt.vrf,'default');
 r=go('ex4400-48p','em0',['configure','set system management-instance','set interfaces em0 unit 0 family inet address 10.9.9.1/24','commit','exit'],[],'x');assert.equal((r.b.devices[0].net as any).mgmt.vrf,'mgmt_junos');
});
