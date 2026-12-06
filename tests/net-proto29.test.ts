/* v29 protocol realism: HSRP/VRRP version/auth/interval mismatch → two actives; BGP loopback peering needs update-source
   (and ebgp-multihop for eBGP), next hop resolved recursively; native VLAN mismatch blocks (PVID inconsistent). */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createNetRuntime} from '../src/net/engine.ts';
import {buildCtx} from '../src/net/topology.ts';
import {diagnose} from '../src/net/doctor.ts';
import {newLab,place,cable,type Lab} from './scenario-net-kit.ts';

const dev=(L:Lab,id:string)=>L.b.devices.find(d=>d.id===id)!;
const M24='255.255.255.0',M30='255.255.255.252';
function hsrp(a:Record<string,unknown>,b:Record<string,unknown>):Lab{
 const L=newLab();place(L,'router','R1','c8300');place(L,'router','R2','c8300');place(L,'switch','SW','c9300-48p');place(L,'workstation','PC','optiplex-7010t');
 cable(L,'r1','Cu1','sw','Cu1');cable(L,'r2','Cu1','sw','Cu2');cable(L,'pc','Cu1','sw','Cu3');
 dev(L,'r1').net={ifaces:{Cu1:{ip:'10.0.0.2',mask:M24,standby:{'10':{ip:'10.0.0.1',priority:110,...a}}}}} as never;
 dev(L,'r2').net={ifaces:{Cu1:{ip:'10.0.0.3',mask:M24,standby:{'10':{ip:'10.0.0.1',priority:100,...b}}}}} as never;
 dev(L,'pc').net={host:{mode:'static',ip:'10.0.0.10',mask:M24,gateway:'10.0.0.1'}} as never;return L;}
const vipOwners=(L:Lab)=>[...buildCtx(L.b).ifs.values()].flat().filter(i=>i.vip&&i.ip==='10.0.0.1').map(i=>i.dev.id).sort();

test('HSRP/VRRP: matching peers elect one active; version, authentication or VRRP interval mismatch → both active + doctor error',()=>{
 assert.deepEqual(vipOwners(hsrp({},{})),['r1']);assert.ok(!diagnose(hsrp({},{}).b).findings.some(f=>f.id.startsWith('l3:fhrp-split')));
 for(const [a,b,why] of [[{version:2},{},/version mismatch/],[{auth:'s3cret'},{auth:'other'},/authentication mismatch/],[{proto:'vrrp',adv:1},{proto:'vrrp',adv:3},/advertisement interval/]] as const){
  const L=hsrp(a,b);assert.deepEqual(vipOwners(L),['r1','r2'],JSON.stringify(a));const f=diagnose(L.b).findings.find(x=>x.id.startsWith('l3:fhrp-split'));assert.ok(f&&why.test(f.detail),f?.detail);}
 const v2=hsrp({version:2},{version:2});const mac=[...buildCtx(v2.b).ifs.values()].flat().find(i=>i.vip)!.mac;assert.match(mac,/^00:00:0c:9f:f0:0a$/,'HSRPv2 virtual MAC');
 assert.equal(hsrp({hello:1,hold:3},{}).b&&vipOwners(hsrp({hello:1,hold:3},{})).length,1,'HSRP timers are learned from the active: no split');});

function ibgp(us:boolean,ebgp=false,multihop=false):Lab{
 const L=newLab();place(L,'router','R1','c8300');place(L,'router','R2','c8300');cable(L,'r1','Cu1','r2','Cu1');
 const nb=(ip:string,asn:number)=>({ip,remoteAs:asn,...(us?{updateSource:'Loopback0'}:{}),...(multihop?{ebgpMultihop:2}:{})});
 dev(L,'r1').net={ifaces:{Cu1:{ip:'10.12.0.1',mask:M30}},loopbacks:{'0':{ip:'1.1.1.1',mask:'255.255.255.255'},'1':{ip:'192.168.1.1',mask:M24}},routes:[{prefix:'2.2.2.2',mask:'255.255.255.255',nextHop:'10.12.0.2'}],
  bgp:{asn:65001,neighbors:[nb('2.2.2.2',ebgp?65002:65001)],networks:[{prefix:'192.168.1.0',mask:M24}]}} as never;
 dev(L,'r2').net={ifaces:{Cu1:{ip:'10.12.0.2',mask:M30}},loopbacks:{'0':{ip:'2.2.2.2',mask:'255.255.255.255'}},routes:[{prefix:'1.1.1.1',mask:'255.255.255.255',nextHop:'10.12.0.1'}],
  bgp:{asn:ebgp?65002:65001,neighbors:[nb('1.1.1.1',65001)],networks:[]}} as never;return L;}
const est=(L:Lab)=>(createNetRuntime() as unknown as {bgpNeighbors?:(b:unknown,d:string)=>{state:string}[]}).bgpNeighbors?.(L.b,'r2')?.[0]?.state??(createNetRuntime().routes(L.b,'r2').some(r=>r.code==='B')?'Established':'Active');

test('BGP loopback peering: update-source is required (session stays Active without it), eBGP also needs ebgp-multihop; next hop resolves recursively',()=>{
 assert.notEqual(est(ibgp(false)),'Established','no update-source: the peer sees the physical address, rejects the session');
 const ok=ibgp(true);assert.equal(est(ok),'Established');const r=createNetRuntime().routes(ok.b,'r2').find(x=>x.code==='B'&&x.prefix==='192.168.1.0')!;assert.equal(r.nextHop,'1.1.1.1');assert.equal(r.via,'10.12.0.1','recursive next hop');
 assert.notEqual(est(ibgp(true,true,false)),'Established','eBGP to a loopback without multihop');assert.equal(est(ibgp(true,true,true)),'Established');});

test('native VLAN mismatch on a trunk: PVST blocks the port in both VLANs (PVID inconsistent) instead of leaking frames',()=>{
 const L=newLab();place(L,'switch','S1','c9300-48p');place(L,'switch','S2','c9300-48p');cable(L,'s1','Fo1','s2','Fo1');
 for(const [id,nat] of [['s1',10],['s2',20]] as const){const d=dev(L,id);d.portProfiles={Fo1:{mode:'trunk',allowed:[10,20]}};d.net={ifaces:{Fo1:{nativeVlan:nat}}} as never;}
 const st=createNetRuntime().stp(L.b).ports.filter(p=>p.port==='Fo1'&&(p.vlan===10||p.vlan===20));assert.ok(st.length>=2&&st.every(p=>p.state!=='forwarding'),JSON.stringify(st));
 assert.ok(diagnose(L.b).findings.some(f=>/native/i.test(f.id+f.title)));});
