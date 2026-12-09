/* v45 BGP traffic engineering: best-path order with reasons, route reflection, next-hop-self, local-pref, MED, AS-path
   prepending, weight, communities (no-export, send-community on IOS) — and the data plane follows the chosen exit. */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {bgpLab as lab} from './net-v45-labs.ts';
import {createNetRuntime} from '../src/net/engine.ts';
import {newLab,rtr,wire,lo,ospf,bgp,nbr,patchNet,type Lab} from './net-v45-kit.ts';


const T='203.0.113.0';
const paths=(L:Lab,id:string,p=T)=>(L.rt.bgpTable!(L.b,id).find(x=>x.prefix===p)?.paths??[]);
const bestOf=(L:Lab,id:string,p=T)=>paths(L,id,p).find(x=>x.best);
const exitOf=(L:Lab,from:string)=>{const r=L.rt.ping(L.b,from,'203.0.113.1',{count:2,source:'Loopback0'});return {ok:r.ok,isp:[...new Set(r.events.map(e=>e.device))].find(d=>d.startsWith('isp-'))};};

test('next-hop-self: the eBGP next hop is carried unchanged into iBGP — unreachable in the IGP until the edge sets next-hop-self',()=>{
 const L=lab();const p=paths(L,'r1');assert.equal(p.length,2,'R1 receives both iBGP paths');
 for(const x of p){assert.equal(x.valid,false);assert.match(x.reason,/next hop (192\.0\.2\.1|198\.51\.100\.1) is not reachable.*next-hop-self/);}
 assert.equal(L.rt.routes(L.b,'r1').some(r=>r.prefix===T),false,'no BGP route installed on R1');
 const M=lab({nhs:true});const q=paths(M,'r1');assert.ok(q.every(x=>x.valid),'valid with next-hop-self');assert.deepEqual(q.map(x=>x.nextHop).sort(),['1.1.1.2','1.1.1.3']);
 const b=bestOf(M,'r1')!;assert.equal(b.nextHop,'1.1.1.2');assert.match(b.reason,/router-id 1\.1\.1\.2 \(step 11\)/); /* Cisco numbering: 10 = oldest eBGP path, 11 = router-id (AUDIT A014) */
 assert.ok(M.rt.routes(M.b,'r1').some(r=>r.prefix===T&&r.code==='B'&&r.ad===200));assert.equal(exitOf(M,'r1').isp,'isp-a');});

test('route reflection: without route-reflector-client R3 never learns R2\'s path (iBGP split horizon); with it the reflected path carries ORIGINATOR_ID and CLUSTER_LIST',()=>{
 const L=lab({nhs:true});assert.equal(paths(L,'r3').length,1,'only its own eBGP path');assert.equal(paths(L,'r3')[0].ibgp,false);
 const M=lab({nhs:true,rr:true});const p=paths(M,'r3');assert.equal(p.length,2);const refl=p.find(x=>x.ibgp)!;
 assert.equal(refl.originator,'1.1.1.2');assert.deepEqual(refl.clusterList,['1.1.1.1']);assert.equal(refl.nextHop,'1.1.1.2');
 const b=bestOf(M,'r3')!;assert.equal(b.ibgp,false);assert.match(b.reason,/eBGP preferred over iBGP \(step 7\)/);assert.match(refl.reason,/^lost: eBGP preferred over iBGP \(step 7\)/);
 assert.ok(paths(M,'r1').every(x=>x.fromRrClient),'R1 marks paths from its clients');
 // R1 does not reflect a client's path back to the same client
 assert.ok(!paths(M,'r2').some(x=>x.originator==='1.1.1.2'));});

test('local preference: set local-pref 200 inbound on R3 — the whole AS (R1, and R2 over its own eBGP path) exits via ISP-B',()=>{
 const L=lab({nhs:true,rr:true});patchNet(L,'r3',n=>{n.routeMaps={...(n.routeMaps??{}),'FROM-ISPB':[{seq:10,action:'permit',set:{localPref:200}}] as never};});nbr(L,'r3','198.51.100.1',{routeMapIn:'FROM-ISPB'});
 const b1=bestOf(L,'r1')!;assert.equal(b1.nextHop,'1.1.1.3');assert.equal(b1.localPref,200);
 /* R2's best is now the iBGP path, so it withdraws its own eBGP path from R1 (BGP advertises only best paths): R1 holds one path */
 assert.equal(paths(L,'r1').length,1);
 const b2=bestOf(L,'r2')!;assert.equal(b2.ibgp,true,'R2 prefers the iBGP path with higher local-pref over its own eBGP path');assert.equal(b2.localPref,200);
 assert.match(paths(L,'r2').find(x=>!x.ibgp)!.reason,/^lost: local-pref 200 > 100 \(step 2\)/);
 assert.equal(exitOf(L,'r1').isp,'isp-b');assert.equal(exitOf(L,'r2').isp,'isp-b','R2 sends its own traffic across the AS to R3');});

test('weight beats local preference (step 1, local to the router)',()=>{
 const L=lab({nhs:true,rr:true});patchNet(L,'r3',n=>{n.routeMaps={'LP':[{seq:10,action:'permit',set:{localPref:300}}] as never};});nbr(L,'r3','198.51.100.1',{routeMapIn:'LP'});nbr(L,'r1','1.1.1.2',{weight:500});
 const b=bestOf(L,'r1')!;assert.equal(b.nextHop,'1.1.1.2');assert.equal(b.weight,500);assert.match(b.reason,/weight 500 > 0 \(step 1\)/);
 assert.equal(bestOf(L,'r3')!.localPref,300,'weight is not advertised: R3 still prefers its LP-300 path');});

test('AS-path prepending: ISP-A prepends twice outbound → R1 prefers ISP-B (shorter AS path, step 4)',()=>{
 const L=lab({nhs:true});patchNet(L,'isp-a',n=>{n.routeMaps={'PREPEND':[{seq:10,action:'permit',set:{asPathPrepend:[200,200]}}] as never};});nbr(L,'isp-a','192.0.2.2',{routeMapOut:'PREPEND'});
 const viaA=paths(L,'r1').find(x=>x.nextHop==='1.1.1.2')!;assert.deepEqual(viaA.asPath,[200,200,200]);
 const b=bestOf(L,'r1')!;assert.equal(b.nextHop,'1.1.1.3');assert.match(b.reason,/shorter AS-path 1 < 3 \(step 4\)/);assert.equal(exitOf(L,'r1').isp,'isp-b');});

test('MED: compared only between paths from the same neighbouring AS (or with always-compare-med)',()=>{
 const set=(L:Lab,id:string,ip:string,med:number)=>{patchNet(L,id,n=>{n.routeMaps={'MED':[{seq:10,action:'permit',set:{med}}] as never};});nbr(L,id,ip,{routeMapOut:'MED'});};
 const L=lab({nhs:true,ispBAs:200});set(L,'isp-a','192.0.2.2',50);set(L,'isp-b','198.51.100.2',10);
 const b=bestOf(L,'r1')!;assert.equal(b.nextHop,'1.1.1.3');assert.equal(b.metric,10);assert.match(b.reason,/lower MED 10 < 50 \(step 6\)/);
 const M=lab({nhs:true});set(M,'isp-a','192.0.2.2',50);set(M,'isp-b','198.51.100.2',10);
 assert.match(bestOf(M,'r1')!.reason,/router-id/,'different neighbour ASes: MED ignored, falls through to router-id');assert.equal(bestOf(M,'r1')!.nextHop,'1.1.1.2');
 patchNet(M,'r1',n=>{(n.bgp as {alwaysCompareMed?:boolean}).alwaysCompareMed=true;});assert.equal(bestOf(M,'r1')!.nextHop,'1.1.1.3','bgp always-compare-med');});

test('communities: no-export stops ISP-A\'s prefix at the AS edge — but an IOS hop without send-community strips it and the prefix leaks to ISP-B',()=>{
 const L=lab({nhs:true,rr:true});patchNet(L,'isp-a',n=>{n.prefixLists={'P114':[{seq:5,action:'permit',prefix:'203.0.114.0/24'}]} as never;n.routeMaps={'TAG':[{seq:10,action:'permit',match:{prefixList:'P114'},set:{community:['no-export']}},{seq:20,action:'permit'}] as never};});nbr(L,'isp-a','192.0.2.2',{routeMapOut:'TAG'});
 assert.deepEqual(bestOf(L,'r3','203.0.114.0')!.communities,['no-export'],'carried across iBGP (send-community on every iBGP neighbor)');
 assert.equal(paths(L,'isp-b','203.0.114.0').length,0,'R3 does not export a no-export route to eBGP');
 assert.ok(paths(L,'isp-b','203.0.113.0').length>0);
 nbr(L,'r1','1.1.1.3',{sendCommunity:undefined}); /* IOS default: communities are not sent */
 assert.deepEqual(bestOf(L,'r3','203.0.114.0')!.communities,[]);assert.equal(paths(L,'isp-b','203.0.114.0').length,1,'leaked: the community was stripped by R1');});

test('rt.bgpTable shape and neighbor prefix counts agree',()=>{
 const L=lab({nhs:true,rr:true});const t=L.rt.bgpTable!(L.b,'r1');const row=t.find(x=>x.prefix===T)!;assert.equal(row.len,24);
 const p=row.paths[0];for(const k of ['nextHop','metric','localPref','weight','asPath','origin','communities','ibgp','valid','best','reason','routerId','igpMetric'])assert.ok(k in p,k);
 assert.equal(t.find(x=>x.prefix==='10.100.0.0')!.paths[0].local,true);assert.equal(t.find(x=>x.prefix==='10.100.0.0')!.paths[0].weight,32768);
 const rt=createNetRuntime();void rt;const nb=L.rt.bgpNeighbors?.(L.b,'r1')??[];if(nb.length){const n2=nb.find(n=>n.peer==='1.1.1.2')!;assert.equal(n2.pfxRcd,paths(L,'r1').filter(x=>x.from==='1.1.1.2').length+L.rt.bgpTable!(L.b,'r1').filter(x=>x.prefix!==T&&x.paths.some(y=>y.from==='1.1.1.2')).length);}});
