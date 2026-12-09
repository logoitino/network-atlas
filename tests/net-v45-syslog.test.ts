/* v45 syslog: BGP (wrong AS, hold time, interface flap, VRF peers), LDP, 802.1X / MAB session manager, RADIUS liveness and
   PIM neighbor changes — emitted on real state changes, rendered per vendor (Junos rpd / dot1xd, NX-OS pim). */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {bgpLab,l3vpn,nacLab,mlab} from './net-v45-labs.ts';
import {setDev,nbr,ifc} from './net-v45-kit.ts';
import {makeEvent} from '../src/net/events.ts';
import type {Lab} from './scenario-net-kit.ts';
import type {Device} from '../src/board.ts';

const touch=(L:Lab)=>{L.rt.routes(L.b,L.b.devices[0].id);};
const since=(L:Lab,id:string,n:number)=>L.rt.syslog(id).slice(n);

test('BGP: wrong remote AS → NOTIFICATION 2/2 (peer in wrong AS); interface down on an eBGP link → Down Interface flap; iBGP over loopbacks → hold time expired',()=>{
 const L=bgpLab({nhs:true});touch(L);let n=L.rt.syslog('isp-a').length;
 nbr(L,'r2','192.0.2.1',{remoteAs:201});touch(L);const a=since(L,'isp-a',n);
 const r2=L.rt.syslog('r2').join('\n');assert.match(r2,/%BGP-3-NOTIFICATION: sent to neighbor 192\.0\.2\.1 passive 2\/2 \(peer in wrong AS\) 2 bytes 00C8/,r2);assert.match(r2,/%BGP-5-ADJCHANGE: neighbor 192\.0\.2\.1 Down/);void a;
 nbr(L,'r2','192.0.2.1',{remoteAs:200});touch(L);assert.match(L.rt.syslog('r2').slice(-3).join('\n'),/%BGP-5-ADJCHANGE: neighbor 192\.0\.2\.1 Up/);
 n=L.rt.syslog('r3').length;setDev(L,'r3',d=>{d.disabled=[...d.disabled,'Cu3'];});touch(L);assert.match(since(L,'r3',n).join('\n'),/%BGP-5-ADJCHANGE: neighbor 198\.51\.100\.1 Down Interface flap/);
 n=L.rt.syslog('r1').length;setDev(L,'r3',d=>{d.disabled=[...d.disabled,'Cu1','Cu2'];});touch(L);const r1=since(L,'r1',n).join('\n');
 assert.match(r1,/%BGP-3-NOTIFICATION: sent to neighbor 1\.1\.1\.3 4\/0 \(hold time expired\) 0 bytes\n.*%BGP-5-ADJCHANGE: neighbor 1\.1\.1\.3 Down BGP Notification sent/,r1);});

test('L3VPN: PE–CE session in a VRF logs "vpn vrf A"; a core link down logs LDP NBRCHG DOWN, back up logs UP',()=>{
 const L=l3vpn();touch(L);let n=L.rt.syslog('pe1').length;setDev(L,'pe1',d=>{d.disabled=[...d.disabled,'Cu2'];});touch(L);
 assert.match(since(L,'pe1',n).join('\n'),/%BGP-5-ADJCHANGE: neighbor 172\.16\.1\.2 vpn vrf A Down/);
 n=L.rt.syslog('pe1').length;setDev(L,'pe1',d=>{d.disabled=d.disabled.filter(p=>p!=='Cu2');});touch(L);assert.match(since(L,'pe1',n).join('\n'),/%BGP-5-ADJCHANGE: neighbor 172\.16\.1\.2 vpn vrf A Up/);
 n=L.rt.syslog('p').length;ifc(L,'pe2','Cu1',{mpls:false});touch(L);assert.match(since(L,'p',n).join('\n'),/%LDP-5-NBRCHG: LDP Neighbor 2\.2\.2\.2:0 \(\d\) is DOWN \(Session KeepAlive Timer expired\)/);
 n=L.rt.syslog('p').length;ifc(L,'pe2','Cu1',{mpls:true});touch(L);assert.match(since(L,'p',n).join('\n'),/%LDP-5-NBRCHG: LDP Neighbor 2\.2\.2\.2:0 \(\d\) is UP/);});

test('802.1X / MAB: session manager start → method success → VLAN assignment → authorization; a wrong RADIUS key marks the server dead and the ports fail',()=>{
 const L=nacLab();touch(L);const s=L.rt.syslog('sw').join('\n');
 const mac=L.rt.authSessions!(L.b,'sw').find(x=>x.port==='Cu1')!.mac.toLowerCase().replace(/[^0-9a-f]/g,'');const dm=`${mac.slice(0,4)}.${mac.slice(4,8)}.${mac.slice(8)}`;
 assert.match(s,new RegExp(`%SESSION_MGR-5-START: Starting 'dot1x' for client \\(${dm.replace(/\./g,'\\.')}\\) on Interface Gi1/0/1 AuditSessionID [0-9A-F]+\\n.*%DOT1X-5-SUCCESS: Authentication successful for client \\(${dm.replace(/\./g,'\\.')}\\) on Interface Gi1/0/1.*\\n.*%AUTHMGR-5-VLANASSIGN: VLAN 20 assigned to Interface Gi1/0/1.*\\n.*%SESSION_MGR-5-SUCCESS: Authorization succeeded`),s);
 assert.match(s,/%MAB-5-SUCCESS: Authentication successful for client \(\S+\) on Interface Gi1\/0\/3/);
 assert.match(s,/%DOT1X-5-FAIL: Authentication failed for client \(\S+\) on Interface Gi1\/0\/2[^\n]*\n[^\n]*%AUTHMGR-5-VLANASSIGN: VLAN 99 assigned to Interface Gi1\/0\/2/,'auth-fail VLAN');
 const n=L.rt.syslog('sw').length;setDev(L,'sw',d=>{(d.net as {radius:{servers:{key:string}[]}}).radius.servers[0].key='typo';});touch(L);const t=since(L,'sw',n).join('\n');
 assert.match(t,/%RADIUS-4-RADIUS_DEAD: RADIUS server 10\.100\.0\.10:1812,1813 is not responding\./);assert.match(t,/%SESSION_MGR-5-FAIL: Authorization failed or unapplied for client \(\S+\) on Interface Gi1\/0\/1 AuditSessionID [0-9A-F]+ Failure Reason: Authc fail\./);
 const m=L.rt.syslog('sw').length;setDev(L,'sw',d=>{(d.net as {radius:{servers:{key:string}[]}}).radius.servers[0].key='S3cret';});touch(L);assert.match(since(L,'sw',m).join('\n'),/%RADIUS-4-RADIUS_ALIVE: RADIUS server 10\.100\.0\.10:1812,1813 is being marked alive\./);
 const ev=L.rt.events!(L.b,'sw').filter(e=>/SESSION_MGR|RADIUS|MAB/.test(e.message));assert.ok(ev.length&&ev.every(e=>e.kind==='security'),JSON.stringify(ev.slice(0,2)));});

test('PIM neighbor DOWN/UP on the interface; Junos and NX-OS renderings; LDP/PIM classed as routing',()=>{
 const L=mlab();touch(L);let n=L.rt.syslog('r3').length;setDev(L,'r2',d=>{d.disabled=[...d.disabled,'Cu2'];});touch(L);assert.match(since(L,'r3',n).join('\n'),/%PIM-5-NBRCHG: neighbor 10\.0\.23\.1 DOWN on interface GigabitEthernet0\/0\/0/);
 n=L.rt.syslog('r3').length;setDev(L,'r2',d=>{d.disabled=d.disabled.filter(p=>p!=='Cu2');});touch(L);assert.match(since(L,'r3',n).join('\n'),/%PIM-5-NBRCHG: neighbor 10\.0\.23\.1 UP on interface GigabitEthernet0\/0\/0/);
 const jx={...L.b.devices.find(d=>d.id==='r3')!,modelKey:'mx204'} as Device,nx={...L.b.devices.find(d=>d.id==='r3')!,modelKey:'n9k-c93180yc-fx'} as Device;
 const j=makeEvent(jx,0,'%PIM-5-NBRCHG: neighbor 10.0.23.1 UP on interface ge-0/0/0',1)!;
 assert.match(j.text,/RPD_PIM_NBRUP: Instance PIM\.master: PIM new neighbor 10\.0\.23\.1 interface ge-0\/0\/0/);
 assert.equal(j.vendor,'junos');
 const l=makeEvent(jx,0,'%LDP-5-NBRCHG: LDP Neighbor 2.2.2.9:0 (1) is DOWN (Session KeepAlive Timer expired)',2)!;assert.match(l.text,/RPD_LDP_NBRDOWN: LDP neighbor 2\.2\.2\.9/);
 const x=makeEvent(nx,0,'%PIM-5-NBRCHG: neighbor 10.0.23.1 UP on interface Ethernet1/1',3)!;assert.equal(x.vendor,'nxos');assert.match(x.text,/%PIM-5-NBRCHG: pim \[\d+\] neighbor 10\.0\.23\.1 UP on interface Ethernet1\/1/);
 assert.equal(makeEvent(L.b.devices.find(d=>d.id==='r3')!,0,'%LDP-5-NBRCHG: LDP Neighbor 2.2.2.9:0 (1) is UP',4)!.kind,'routing');assert.equal(j.kind,'routing');});
