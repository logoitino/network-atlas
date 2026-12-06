/* v29: firewall / gateway HA active-passive (FortiGate FGCP, PAN-OS, UniFi Shadow Mode): election, failover on power and
   monitored-link loss, session pickup, split brain. */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createNetRuntime,type NetRuntimeX} from '../src/net/engine.ts';
import {diagnose} from '../src/net/doctor.ts';
import {newLab,place,cable,type Lab} from './scenario-net-kit.ts';
import type {Board} from '../src/board.ts';

const dev=(L:Lab|{b:Board},id:string)=>L.b.devices.find(d=>d.id===id)!;
const M24='255.255.255.0';
let gid=0;
function cluster(ha:Record<string,unknown>={}):Lab{const group=`FGT-HA-${++gid}`;
 const L=newLab();for(const id of ['FW1','FW2'])place(L,'firewall',id,'fortigate-100f');place(L,'switch','SWI','c9300-48p');place(L,'switch','SWO','c9300-48p');place(L,'router','ISP','c8300');place(L,'workstation','PC','optiplex-7010t');place(L,'workstation','INET','optiplex-7010t');
 cable(L,'fw1','Cu1','swo','Cu1');cable(L,'fw2','Cu1','swo','Cu2');cable(L,'isp','Cu1','swo','Cu3');cable(L,'fw1','Cu2','swi','Cu1');cable(L,'fw2','Cu2','swi','Cu2');cable(L,'pc','Cu1','swi','Cu3');cable(L,'fw1','Cu5','fw2','Cu5');cable(L,'isp','Cu2','inet','Cu1');
 dev(L,'isp').net={ifaces:{Cu1:{ip:'203.0.113.6',mask:'255.255.255.248'},Cu2:{ip:'198.51.100.1',mask:M24}}} as never;
 for(const [id,pr] of [['fw1',200],['fw2',100]] as const)dev(L,id).net={ifaces:{Cu1:{ip:'203.0.113.1',mask:'255.255.255.248',nat:'outside'},Cu2:{ip:'10.1.0.1',mask:M24,nat:'inside'}},acls:{'1':{type:'standard',rules:[{seq:10,action:'permit',src:'10.1.0.0',srcWild:'0.0.0.255'}]}},nat:{overload:{acl:'1',iface:'Cu1'}},routes:[{prefix:'0.0.0.0',mask:'0.0.0.0',nextHop:'203.0.113.6'}],
  ha:{mode:'active-passive',group,priority:pr,hbPorts:['Cu5'],monitorPorts:['Cu1','Cu2'],vendor:'fortios',password:'ha-pass',...ha}} as never;
 dev(L,'pc').net={host:{mode:'static',ip:'10.1.0.10',mask:M24,gateway:'10.1.0.1'}} as never;dev(L,'inet').net={host:{mode:'static',ip:'198.51.100.10',mask:M24,gateway:'198.51.100.1'}} as never;return L;}
const rtx=()=>createNetRuntime() as NetRuntimeX;
const via=(r:ReturnType<NetRuntimeX['ping']>)=>[...new Set(r.events.filter(e=>/NAT: inside local/.test(e.summary)).map(e=>e.device))];

test('election by priority; only the active unit forwards; shared addresses are not duplicate IPs',()=>{
 const L=cluster(),rt=rtx();assert.equal(rt.haStatus(L.b,'fw1').role,'primary');assert.equal(rt.haStatus(L.b,'fw2').role,'secondary');assert.equal(rt.haStatus(L.b,'fw2').state,'in-sync');
 const r=rt.ping(L.b,'pc','198.51.100.10',{count:3});assert.ok(r.ok,r.output.join('|'));assert.deepEqual(via(r),['fw1']);
 assert.ok(!diagnose(L.b).findings.some(f=>f.id.startsWith('l3:dup-ip')));});

test('failover: active powered off or a monitored port down → the standby takes over and traffic continues',()=>{
 const L=cluster(),rt=rtx();rt.ping(L.b,'pc','198.51.100.10',{count:2});
 dev(L,'fw1').power=false;assert.equal(rt.haStatus(L.b,'fw2').role,'primary');const r=rt.ping(L.b,'pc','198.51.100.10',{count:3});assert.ok(r.ok);assert.deepEqual(via(r),['fw2']);assert.ok((rt.haStatus(L.b,'fw2').failovers??0)>=1);
 const M=cluster();dev(M,'fw1').disabled=['Cu1'];const rm=rtx();assert.equal(rm.haStatus(M.b,'fw1').role,'secondary');assert.match(rm.haStatus(M.b,'fw1').reason??'',/monitored port Cu1 down/);assert.ok(rm.ping(M.b,'pc','198.51.100.10',{count:3}).ok);});

test('preempt: without it the unit that took over keeps the role when the higher-priority unit returns',()=>{
 const L=cluster(),rt=rtx();assert.equal(rt.haStatus(L.b,'fw1').role,'primary');dev(L,'fw1').power=false;assert.equal(rt.haStatus(L.b,'fw2').role,'primary');
 dev(L,'fw1').power=true;assert.equal(rt.haStatus(L.b,'fw2').role,'primary','no preempt');
 const P=cluster({preempt:true}),rp=rtx();rp.haStatus(P.b,'fw1');dev(P,'fw1').power=false;rp.haStatus(P.b,'fw2');dev(P,'fw1').power=true;assert.equal(rp.haStatus(P.b,'fw1').role,'primary','preempt');});

test('session pickup: NAT sessions survive failover only when the session table is synchronised',()=>{
 for(const pickup of [true,false]){const L=cluster({sessionPickup:pickup}),rt=rtx();assert.ok(rt.ping(L.b,'pc','198.51.100.10',{count:3}).ok);
  const before=rt.natTranslations!(L.b,'fw1').length;assert.ok(before>0);dev(L,'fw1').power=false;
  const after=rt.natTranslations!(L.b,'fw2').length;if(pickup)assert.equal(after,before,'synced sessions');else assert.equal(after,0,'sessions lost: clients reconnect');}});

test('split brain: heartbeat down or password mismatch → both active, doctor error',()=>{
 const L=cluster();L.b.cables=L.b.cables.filter(c=>!(c.a.port==='Cu5'&&c.b.port==='Cu5'));const rt=rtx();
 assert.equal(rt.haStatus(L.b,'fw1').state,'out-of-sync');assert.equal(rt.haStatus(L.b,'fw2').role,'primary');assert.ok(diagnose(L.b).findings.some(f=>f.id.startsWith('ha:split:FGT-HA')));
 const P=cluster();(dev(P,'fw2').net!.ha as {password:string}).password='other';assert.match(rtx().haStatus(P.b,'fw1').reason??'',/password mismatch/);});
