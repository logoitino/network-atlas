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

/* engine-protocols-2: ECMP diamond. R4 (last hop) reaches the RP/source behind R1 over two equal OSPF paths, via R2 and via R3.
   Without `ip multicast multipath`, RPF picks the PIM neighbor with the highest IP address (Why "rpf", citation A331, Cisco). */
function diamond(hiVia:'R2'|'R3'):Lab{const L=newLab();for(const n of ['R1','R2','R3','R4'])rtr(L,n);
 place(L,'switch','SW-S','c9300-48p' as never);place(L,'switch','SW-R','c9300-48p' as never);host(L,'SRC','10.1.0.10','10.1.0.1');host(L,'RX','10.4.0.11','10.4.0.1');
 cable(L,'src','Cu1','sw-s','Cu1');cable(L,'r1','Cu3','sw-s','Cu24');cable(L,'rx','Cu1','sw-r','Cu1');cable(L,'r4','Cu3','sw-r','Cu24');
 const P={pim:'sparse-mode'};wire(L,'R2','Cu1','R1','Cu1','10.0.12.0',P);wire(L,'R3','Cu1','R1','Cu2','10.0.13.0',P);
 /* R2 or R3 gets the higher address on its link to R4 (the neighbor R4 sees) */
 wire(L,'R2','Cu2','R4','Cu1',hiVia==='R2'?'10.0.99.0':'10.0.24.0',P);wire(L,'R3','Cu2','R4','Cu2',hiVia==='R3'?'10.0.99.0':'10.0.34.0',P);
 ifc(L,'r1','Cu3',{ip:'10.1.0.1',mask:'255.255.255.0',...P});ifc(L,'r4','Cu3',{ip:'10.4.0.1',mask:'255.255.255.0',...P});
 for(const [id,rid] of [['r1','1.1.1.1'],['r2','2.2.2.2'],['r3','3.3.3.3'],['r4','4.4.4.4']]){lo(L,id,'0',rid,'255.255.255.255',id==='r1'?P:{});ospf(L,id,rid,[['10.0.0.0','0.255.255.255'],[rid,'0.0.0.0']]);}
 for(const id of ['r1','r2','r3','r4'])patchNet(L,id,n=>{n.multicastRouting=true;n.pimRp={address:'1.1.1.1'};});
 patchNet(L,'rx',n=>{(n.host as Record<string,unknown>).igmpJoins=[G];});return L;}

test('engine-protocols-2: RPF over ECMP picks the highest-addressed PIM neighbor (not a flow hash); show ip rpf agrees with the tree',async()=>{
 const {runLiveCli,initialCli}=await import('../src/manage.ts');
 for(const hi of ['R2','R3'] as const){const L=diamond(hi);const want='10.0.99.1'; /* the neighbor on the 10.0.99.0/30 link, whichever router holds it */
  assert.equal(L.rt.routes(L.b,'r4').filter(r=>r.prefix==='1.1.1.1').length,2,`${hi}: two equal-cost routes to the RP`);
  L.rt.ping(L.b,'src','10.4.0.11',{count:1});const r=L.rt.mcastSend!(L.b,'src',G,{count:1});assert.deepEqual(r.receivers,['rx'],r.output.join('\n'));
  const m4=L.rt.mroutes!(L.b,'r4');assert.equal(m4.find(x=>x.source==='*')!.rpfNbr,want,`${hi}: (*,G) RPF neighbor`);assert.equal(m4.find(x=>x.source==='10.1.0.10')!.rpfNbr,want,`${hi}: (S,G) RPF neighbor`);
  const out=runLiveCli(L.b,'r4',initialCli,'show ip rpf 1.1.1.1',L.rt).output;assert.match(out,/RPF neighbor: \? \(10\.0\.99\.1\)/,`${hi}: ${out}`);}});
