/* v45 802.1X / MAB / RADIUS: real RADIUS reachability through the network, Access-Accept with dynamic VLAN, auth-fail /
   guest / critical VLANs, MAB for devices without a supplicant, and an unauthorized port forwarding nothing but EAPOL. */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {nacLab} from './net-v45-labs.ts';
import {newLab,host,setDev,ifc,patchNet,type Lab} from './net-v45-kit.ts';
import {place,cable} from './scenario-net-kit.ts';


const sess=(L:Lab,p:string)=>L.rt.authSessions!(L.b,'sw').find(s=>s.port===p)!;
const ok=(L:Lab,a:string,ip:string)=>{L.rt.ping(L.b,a,ip,{count:1});return L.rt.ping(L.b,a,ip,{count:2});};

test('802.1X: alice is accepted and RADIUS assigns VLAN 20; bob is rejected into the auth-fail VLAN; the printer passes MAB; an unknown device lands in the guest VLAN',()=>{
 const L=nacLab();
 const a=sess(L,'Cu1');assert.equal(a.status,'authorized');assert.equal(a.method,'dot1x');assert.equal(a.user,'alice');assert.equal(a.vlan,20);assert.equal(a.server,'ISE');assert.match(a.reason,/Access-Accept from ISE — VLAN 20 assigned/);
 assert.ok(ok(L,'pc1','10.100.0.10').ok,'PC1 (VLAN 20 by RADIUS) reaches the server');
 const b=sess(L,'Cu2');assert.equal(b.status,'auth-fail');assert.equal(b.vlan,99);assert.match(b.reason,/Access-Reject from ISE: wrong password for bob/);assert.ok(ok(L,'pc2','10.99.0.1').ok,'auth-fail VLAN gateway');
 const p=sess(L,'Cu3');assert.equal(p.status,'authorized');assert.equal(p.method,'mab');assert.match(p.mac,/^[0-9a-f:.]+$/i);assert.ok(ok(L,'pr','10.100.0.10').ok);
 const g=sess(L,'Cu4');assert.equal(g.status,'guest');assert.equal(g.vlan,99);assert.match(g.reason,/no 802\.1X supplicant .*EAPOL timed out.*Access-Reject.*not in the MAB database.*guest VLAN 99/);assert.ok(ok(L,'pc4','10.99.0.1').ok);});

test('unauthorized port forwards nothing but EAPOL: the frame is dropped at the switch port with the 802.1X reason',()=>{
 const L=nacLab();patchNet(L,'ise',n=>{(n.services as {radius:{users:{user:string;password:string}[]}}).radius.users=(n.services as {radius:{users:{user:string;password:string}[]}}).radius.users.filter(u=>u.user!=='carol');});
 const s=sess(L,'Cu5');assert.equal(s.status,'unauthorized');assert.equal(s.cause,'unknown-user');
 const r=ok(L,'pc5','10.10.10.1');assert.equal(r.ok,false);const d=r.events.find(e=>e.action==='drop'&&e.device==='sw')!;assert.match(d.reason!,/^802\.1X: port unauthorized — Access-Reject from ISE: unknown user carol \(only EAPOL is forwarded\)/);});

test('RADIUS shared-secret mismatch: the server silently discards the requests — every port fails as if the server were dead (critical VLAN if configured)',()=>{
 const L=nacLab({key:'typo'});const a=sess(L,'Cu1');assert.equal(a.status,'unauthorized');assert.equal(a.cause,'radius-key');assert.match(a.tries![0].why!,/shared secret mismatch between SW and ISE/);
 ifc(L,'sw','Cu1',{auth:{control:'auto',dot1x:true,criticalVlan:10}});const c=sess(L,'Cu1');assert.equal(c.status,'critical');assert.equal(c.vlan,10);});

test('RADIUS server unreachable (its switch port shut): critical VLAN keeps business running; the reason names the routing failure',()=>{
 const L=nacLab();setDev(L,'sw',d=>{d.disabled=[...d.disabled,'Cu24'];});ifc(L,'sw','Cu1',{auth:{control:'auto',dot1x:true,criticalVlan:20}});
 const a=sess(L,'Cu1');assert.equal(a.status,'critical');assert.equal(a.cause,'radius-unreachable');assert.match(a.reason,/no RADIUS server answered \(ISE: unreachable/);assert.equal(a.vlan,20);
 assert.equal(sess(L,'Cu5').status,'unauthorized');});

test('dot1x system-auth-control off: 802.1X never runs — PC1 falls to MAB (unknown → unauthorized); no aaa authorization network: the RADIUS VLAN is ignored',()=>{
 const L=nacLab({sysAuth:false});const a=sess(L,'Cu1');assert.notEqual(a.status,'authorized');assert.match(a.reason,/not in the MAB database|system-auth-control/);
 const M=nacLab({authz:false});const b=sess(M,'Cu1');assert.equal(b.status,'authorized');assert.equal(b.vlan,10,'configured access VLAN');assert.match(b.reason,/VLAN 20 ignored: no aaa authorization network/);});

test('boards without 802.1X are untouched (same context, no auth sessions)',()=>{const L=newLab();place(L,'switch','S2','c9300-48p' as never);assert.deepEqual(L.rt.authSessions!(L.b,'s2'),[]);});

test('engine-protocols-5: the EAPOL timeout in the session reason follows the configured tx-period (3 × tx-period; 3 × 30 s by default)',async()=>{
 const S=await import('./scenario-net-kit.ts');const L=nacLab();
 assert.match(sess(L,'Cu4').reason,/EAPOL timed out \(3 × 30 s\)/,'default tx-period 30');
 S.cli(L as never,'sw',['configure terminal',`interface ${S.ifn(L as never,'sw','Cu4')}`,'dot1x timeout tx-period 3','end']);
 assert.match(S.cli(L as never,'sw',['show dot1x all']),/TxPeriod\s+= 3/);
 const g=sess(L,'Cu4');assert.equal(g.status,'guest');assert.match(g.reason,/EAPOL timed out \(3 × 3 s\)/);assert.doesNotMatch(g.reason,/30 s/);
 assert.match(S.cli(L as never,'sw',['show authentication sessions interface '+S.ifn(L as never,'sw','Cu4')+' details']),/Reason: .*EAPOL timed out \(3 × 3 s\)/);});
