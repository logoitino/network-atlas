/* v45 multicast: IGMPv2 joins, IGMP snooping and PIM-SM ((*,G) to the RP, register, SPT (S,G)) with RPF checks. */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mlab} from './net-v45-labs.ts';
import {newLab,rtr,host,wire,lo,ospf,ifc,patchNet,setDev,type Lab} from './net-v45-kit.ts';
import {place,cable} from './scenario-net-kit.ts';

const G='239.1.1.1';

const send=(L:Lab)=>{L.rt.ping(L.b,'src','10.3.0.11',{count:1});return L.rt.mcastSend!(L.b,'src',G,{count:1});};

test('PIM-SM: the stream reaches every member (RX3 on the source LAN, RX1/RX2 two routers away); the non-member on SW-B never sees it (IGMP snooping)',()=>{
 const L=mlab();const r=send(L);assert.deepEqual(r.receivers.sort(),['rx1','rx2','rx3']);assert.ok(r.ok,r.output.join('\n'));
 assert.ok(!r.events.some(e=>e.device==='nm'),'snooping kept the stream off NM\'s port');
 const s=r.events.map(e=>`${e.device}: ${e.summary}`);assert.ok(s.some(x=>/^r1: R1: \(10\.1\.0\.10, 239\.1\.1\.1\) iif GigabitEthernet0\/0\/1 → OIL GigabitEthernet0\/0\/0/.test(x)),s.join('\n'));
 assert.ok(s.some(x=>/^r3: R3: \(10\.1\.0\.10, 239\.1\.1\.1\) iif GigabitEthernet0\/0\/0 → OIL GigabitEthernet0\/0\/1/.test(x)));});

test('mroute / IGMP / snooping / PIM neighbor tables',()=>{
 const L=mlab();send(L);
 const m3=L.rt.mroutes!(L.b,'r3');const sg=m3.find(x=>x.source==='*'&&x.group===G)!;assert.equal(sg.rp,'2.2.2.2');assert.equal(sg.rpfNbr,'10.0.23.1');assert.deepEqual(sg.outgoing,['GigabitEthernet0/0/1']);assert.match(sg.flags,/S.*C|C.*S/);
 const sp=m3.find(x=>x.source==='10.1.0.10')!;assert.equal(sp.incoming,'GigabitEthernet0/0/0');assert.match(sp.flags,/T/);
 const rp=L.rt.mroutes!(L.b,'r2').find(x=>x.source==='*')!;assert.equal(rp.incoming,'Null','the RP is the root of the shared tree');
 const fh=L.rt.mroutes!(L.b,'r1').find(x=>x.source==='10.1.0.10')!;assert.match(fh.flags,/F/);assert.equal(fh.incoming,'GigabitEthernet0/0/1');
 const ig=L.rt.igmpGroups!(L.b,'r3');assert.deepEqual(ig.map(x=>[x.group,x.iface,x.dr]),[[G,'GigabitEthernet0/0/1',true]]);
 const sn=L.rt.igmpSnoopingGroups!(L.b,'sw-b');assert.deepEqual(sn.map(x=>[x.vlan,x.group,x.ports]),[[1,G,['Cu1','Cu2']]]);
 const pn=L.rt.pimNeighbors!(L.b,'r2');assert.deepEqual(pn.map(x=>x.neighborName).sort(),['R1','R3']);});

test('IGMP snooping off on SW-B: the group is flooded — NM receives the frames and discards them',()=>{
 const L=mlab({snoopB:false});const r=send(L);assert.ok(r.ok);const d=r.events.find(e=>e.device==='nm'&&/not a member/.test(e.summary))!;assert.equal(d.action,'drop');});

test('no RP on the last-hop router: no (*,G) join, RX1/RX2 miss the stream (RX3 on the source LAN still gets it); the issue names it',()=>{
 const L=mlab({rp3:false});const r=send(L);assert.equal(r.ok,false);assert.deepEqual(r.receivers,['rx3']);
 assert.ok(L.rt.mcastIssues!(L.b).some(x=>x.kind==='no-rp'&&/R3 has no RP for 239\.1\.1\.1/.test(x.text)));assert.match(r.missed[0].why,/no RP/);});

test('PIM missing on R2 toward R3: R3\'s join finds no PIM neighbor on its RPF interface — RPF failure, members behind R3 miss the stream',()=>{
 const L=mlab({pimR2toR3:false});const r=send(L);assert.deepEqual(r.receivers,['rx3']);
 assert.ok(L.rt.mcastIssues!(L.b).some(x=>/RPF failure on R3: no PIM neighbor at 10\.0\.23\.1/.test(x.text)),JSON.stringify(L.rt.mcastIssues!(L.b)));
 assert.equal(L.rt.pimNeighbors!(L.b,'r3').length,0);});
