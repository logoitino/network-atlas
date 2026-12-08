/* v37 polish (CLI): one VLAN database for shows/running-config/forwarding, inventory PIDs, ip int brief rows,
   EOS route table, show logging buffer, Opengear pmshell input, NX-OS install impact, single IOS error line. */
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {dev,board,cli,show,link,newRt} from './enterprise-kit.ts';
import {LAB_PRESETS} from '../src/labs.ts';
import {createNetRuntime} from '../src/net/engine.ts';
import {runLiveCli,consoleStartCli} from '../src/manage.ts';

test('Inter-VLAN lab: show vlan brief, running-config, trunk and STP agree with forwarding (VLAN 10/20)',()=>{
 const b=LAB_PRESETS.find(x=>x.id==='routing')!.make();const sw=b.devices.find(d=>d.kind==='switch')!;const rt=createNetRuntime();
 assert.ok(sw.net?.vlans?.['10']&&sw.net.vlans['20'],'preset carries its VLANs');
 const run=(l:string)=>runLiveCli(b,sw.id,{mode:'exec',port:''},l,rt).output;
 assert.match(run('show vlan brief'),/^10\s+VLAN0010\s+active\s+Gi1\/0\/1\s*$/m);assert.match(run('show vlan brief'),/^1\s+default\s+active\s+Gi1\/0\/3, Gi1\/0\/5/m); /* unconfigured ports stay in VLAN 1 */assert.match(run('show vlan brief'),/^20\s+VLAN0020\s+active\s+Gi1\/0\/2/m);
 assert.match(run('show running-config'),/\nvlan 10\n!\nvlan 20\n/);
 const tr=run('show interfaces trunk');assert.match(tr,/allowed and active in management domain\nGi1\/0\/4\s+10,20/);assert.match(tr,/forwarding state and not pruned\nGi1\/0\/4\s+10,20/);
 assert.match(run('show spanning-tree vlan 20'),/VLAN0020[\s\S]*Gi1\/0\/2\s+Desg FWD/);assert.match(run('show spanning-tree summary'),/rapid-pvst[\s\S]*Root bridge for: VLAN0001, VLAN0010, VLAN0020/);
});

test('VLAN database edits: access vlan auto-creates, no vlan N → vlansRemoved (inactive), vlan 1002–1005 accepted, default VLANs not deletable',()=>{
 const rt=newRt();let b=board([dev('switch','s','SW','c9300-48p')]);
 let r=cli(b,'s',['enable','configure terminal','interface GigabitEthernet1/0/5','switchport access vlan 77','exit','vlan 1002','exit','no vlan 1003'],rt);
 assert.match(r.out,/% Access VLAN does not exist\. Creating vlan 77/);assert.match(r.out,/%Default VLAN 1003 may not be deleted\./);assert.ok(!/Invalid input/.test(r.out));assert.equal(r.b.devices[0].net!.vlans!['77'],'VLAN0077');
 r=cli(r.b,'s',['enable','configure terminal','no vlan 77','end'],rt);assert.match(show(r.b,'s','show interfaces GigabitEthernet1/0/5 switchport',rt),/Access Mode VLAN: 77 \(Inactive\)/);assert.doesNotMatch(show(r.b,'s','show vlan brief',rt),/Gi1\/0\/5\b/);assert.deepEqual((r.b.devices[0].net as {vlansRemoved?:number[]}).vlansRemoved,[77]);assert.doesNotMatch(show(r.b,'s','show vlan brief',rt),/^77 /m);
 r=cli(r.b,'s',['enable','configure terminal','vlan 77','end'],rt);assert.equal((r.b.devices[0].net as {vlansRemoved?:number[]}).vlansRemoved,undefined);assert.match(show(r.b,'s','show vlan brief',rt),/^77\s+VLAN0077\s+active\s+Gi1\/0\/5/m);
});

test('show inventory PIDs are orderable PIDs; fan SNs vendor-style; ip int brief one row per interface with YES unset',()=>{
 const rt=newRt();
 for(const [m,k,pid] of [['c9300-48p','switch','C9300-48P'],['c8300-2n2s-4t2x','router','C8300-2N2S-4T2X'],['nexus-93180yc-fx3','switch','N9K-C93180YC-FX3']] as const){const b=board([dev(k,'x','X',m)]);const t=show(b,'x','show inventory',rt);assert.match(t,new RegExp(`PID: ${pid}\\s+,`));assert.doesNotMatch(t,/PID: (Catalyst|Nexus)/);assert.doesNotMatch(t,/SN: fan/);}
 assert.match(show(board([dev('switch','a','A','arista-7050cx3-32s')]),'a','show inventory',rt),/DCS-7050CX3-32S/);
 const b=board([dev('switch','x','X','c9300-48p')]);const t=show(b,'x','show ip interface brief',createNetRuntime());
 const te=t.split('\n').filter(l=>/^TenGigabitEthernet1\/1\/1 /.test(l));assert.equal(te.length,1);assert.doesNotMatch(t,/^Sk\d/m);assert.match(t,/GigabitEthernet1\/0\/1\s+unassigned\s+YES unset/);
});

test('EOS show ip route uses the EOS format; IOS show logging buffer holds the boot messages it counts',()=>{
 const rt=newRt();let b=board([dev('switch','e','E','arista-720xp-48zc2'),dev('server','t','T','r760')]);b=link(b,'e','Ethernet1','t','eno1');
 b=cli(b,'e',['enable','configure terminal','ip routing','interface Ethernet1','no switchport','ip address 10.0.0.1/24','exit','ip route 0.0.0.0/0 10.0.0.254','end'],rt).b;
 const r=show(b,'e','show ip route',rt);assert.match(r,/VRF: default/);assert.match(r,/B I - iBGP, B E - eBGP/);assert.doesNotMatch(r,/OMP|LISP|NHRP/);assert.match(r,/ C\s+10\.0\.0\.0\/24 is directly connected, Ethernet1/);assert.match(r,/Gateway of last resort:\n S\s+0\.0\.0\.0\/0 \[1\/0\] via 10\.0\.0\.254/);
 const sb=LAB_PRESETS.find(x=>x.id==='routing')!.make();const sw=sb.devices.find(d=>d.kind==='switch')!;const lg=runLiveCli(sb,sw.id,{mode:'exec',port:''},'show logging',createNetRuntime()).output;
 const n=Number(lg.match(/Buffer logging:\s+level debugging, (\d+) messages logged/)![1]);const buf=lg.split('Log Buffer (102400 bytes):')[1].split('\n').filter(l=>/%[A-Z]+-\d-/.test(l));
 assert.ok(n>0);assert.equal(buf.length,n);assert.match(lg,/%SYS-5-RESTART: System restarted/);assert.match(lg,/%LINK-3-UPDOWN: Interface GigabitEthernet1\/0\/1, changed state to up/);
});

test('Opengear pmshell rejects non-numeric input by name; prompts carry no trailing space; NX-OS install impact; IOS bad interface = real error + tip only',()=>{
 const rt=newRt();const b=board([dev('server','o','OG','opengear-cm8148')]);const og=b.devices[0];
 let r=runLiveCli(b,'o',consoleStartCli(og),'pmshell',rt);r=runLiveCli(r.board,'o',r.session,'show',rt);assert.match(r.output,/pmshell: invalid port 'show'/);assert.doesNotMatch(r.output,/NaN/);
 assert.match(runLiveCli(b,'o',consoleStartCli(og),'pmshell',rt).output,/console-rollover/);
 const nb=board([dev('switch','n','N','nexus-93180yc-fx3')]);const imp=show(nb,'n','show install all impact nxos bootflash:nxos64-cs.10.3.4a.M.bin',rt);
 assert.match(imp,/Compatibility check is done:[\s\S]*Module\s+bootable\s+Impact\s+Install-type/);assert.match(imp,/non-disruptive|disruptive/);
 const ib=board([dev('switch','s','SW','c9300-48p')]);const o=cli(ib,'s',['enable','configure terminal','interface gi1/0/99'],rt).out;assert.match(o,/% Invalid input detected at '\^' marker\./);assert.doesNotMatch(o,/not found — still in/);
});

test('factory IOS-XE: boot banner waits at "Press RETURN to get started!"; RETURN opens the setup dialog; scripted yes/no still answers it',()=>{
 const b=board([dev('switch','s','Switch','c9300-48p')]);const d={...b.devices[0],name:'Switch',net:undefined} as never;const bb={...b,devices:[d]};
 const s0=consoleStartCli(d);assert.ok((s0 as {setup?:{wait?:boolean}}).setup?.wait);
 let r=runLiveCli(bb,'s',s0,'',newRt());assert.match(r.output,/--- System Configuration Dialog ---\n\nWould you like to enter the initial configuration dialog\? \[yes\/no\]: $/);
 r=runLiveCli(r.board,'s',r.session,'no',newRt());assert.match(r.output,/terminate autoinstall|Press RETURN to get started/);
 const q=runLiveCli(bb,'s',consoleStartCli(d),'no',newRt());assert.doesNotMatch(q.output,/Please answer/);
});
