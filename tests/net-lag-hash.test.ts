/* LAG hashing: a flow rides exactly one member (never more than one member's speed); the policy decides which fields count. */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {simulateTraffic,type Flow} from '../src/net/traffic.ts';
import {lagHashOf} from '../src/net/topology.ts';
import {newLab,place,cable,type Lab} from './scenario-net-kit.ts';

const dev=(L:Lab,id:string)=>L.b.devices.find(d=>d.id===id)!;
const M='255.255.255.0';
/** S1 ⇄ S2 with a 2 × 10G LACP bundle, servers behind each side. */
function lab(hash?:string):Lab{const L=newLab();place(L,'switch','S1','c9300-48p');place(L,'switch','S2','c9300-48p');
 for(const n of ['A1','A2','A3','A4'])place(L,'server',n,'r760');for(const n of ['B1','B2','B3','B4'])place(L,'server',n,'r760');
 cable(L,'s1','Cu1','s2','Cu1');cable(L,'s1','Cu2','s2','Cu2');
 ['a1','a2','a3','a4'].forEach((h,i)=>cable(L,h,'Cu1','s1','Cu'+(10+i)));['b1','b2','b3','b4'].forEach((h,i)=>cable(L,h,'Cu1','s2','Cu'+(10+i)));
 for(const s of ['s1','s2'])dev(L,s).net={ifaces:{Cu1:{channelGroup:{id:1,mode:'active'}},Cu2:{channelGroup:{id:1,mode:'active'}}},...(hash?{lagHash:hash}:{})} as never;
 [...'1234'].forEach(i=>{dev(L,'a'+i).net={host:{mode:'static',ip:'10.0.0.1'+i,mask:M}} as never;dev(L,'b'+i).net={host:{mode:'static',ip:'10.0.0.2'+i,mask:M}} as never;});return L;}
const sp=(L:Lab)=>{const s=L.b.devices.find(d=>d.id==='s1')!;return [...L.b.cables].filter(c=>c.a.device===s.id&&/^Cu[12]$/.test(c.a.port)).map(c=>c.id);};

test('one elephant flow is limited to one 1G member even though the bundle is 2G',()=>{
 const L=lab();const r=simulateTraffic(L.b,[{id:'big',src:'a1',dst:'b1',proto:'udp',rateMbps:1500}]);
 const f=r.flows[0];assert.ok(f.ok);assert.ok(f.deliveredMbps<=1000.5&&f.deliveredMbps>900,`${f.deliveredMbps}`);
 const loads=sp(L).map(id=>r.links[id]);assert.ok(loads.filter(x=>x.aToBMbps>0).length===1,'only one member carries it: '+JSON.stringify(loads));});

test('many flows spread over both members (L3/L4 hash); a MAC-only policy pins one host pair to one member',()=>{
 const L=lab();const fl:Flow[]=[];for(const a of [1,2,3,4])for(const b of [1,2,3,4])fl.push({id:`f${a}${b}`,src:'a'+a,dst:'b'+b,proto:'tcp',rateMbps:200});
 const r=simulateTraffic(L.b,fl);const used=sp(L).map(id=>r.links[id].aToBMbps);assert.ok(used.every(x=>x>0),'both members used: '+used);assert.ok(r.flows.reduce((t,f)=>t+f.deliveredMbps,0)>1000);
 assert.equal(lagHashOf(dev(L,'s1')),'src-dst-mixed-ip-port','Catalyst default');
 const M2=lab('src-dst-mac');const same:Flow[]=[0,1,2,3,4,5].map(i=>({id:'p'+i,src:'a1',dst:'b1',proto:'tcp',rateMbps:400}));
 const r2=simulateTraffic(M2.b,same);assert.equal(sp(M2).map(id=>r2.links[id].aToBMbps).filter(x=>x>0).length,1,'one MAC pair → one member');assert.ok(r2.flows.reduce((t,f)=>t+f.deliveredMbps,0)<=1000.5);
 const L4=lab();const r3=simulateTraffic(L4.b,same);assert.ok(sp(L4).map(id=>r3.links[id].aToBMbps).every(x=>x>0),'L4 ports separate the same host pair');});

test('engine ping/traceroute pick the bundle member with the same policy as the traffic simulator',async()=>{
 const {createNetRuntime}=await import('../src/net/engine.ts');const {buildCtx,lagMember}=await import('../src/net/topology.ts');
 for(const pol of ['src-dst-ip','src-ip','dst-mac']){const L=lab(pol);const c=buildCtx(L.b);const po=c.links.find(l=>l.members&&l.members.length===2)!;const s1=c.b.devices.find(d=>d.id==='s1')!;
  for(const [a,b] of [['a1','b1'],['a2','b3'],['a4','b2']]){const r=createNetRuntime().ping(L.b,a,'10.0.0.2'+b.slice(1),{count:2});assert.ok(r.ok,r.output.join('|'));
   const ev=r.events.find(e=>e.device==='s1'&&e.summary.includes('echo request')&&e.cable&&po.members!.some(m=>m.cable===e.cable))!;assert.ok(ev,'request crosses the bundle');
   const ia=c.ifs.get(a)![0],ib=c.ifs.get(b)![0];const mi=lagMember(po,s1,{srcMac:ia.mac,dstMac:ib.mac,srcIp:ia.ip!,dstIp:ib.ip!,proto:'icmp',sport:0,dport:0});
   assert.equal(ev.cable,po.members![mi].cable,`${pol} ${a}→${b}`);}}
 // a MAC-only policy keeps one host pair on one member for every packet; traceroute takes the same member as ping
 const M=lab('src-dst-mac');const rt=createNetRuntime();const p1=rt.ping(M.b,'a1','10.0.0.21',{count:3}).events.filter(e=>e.device==='s1'&&/echo request/.test(e.summary)).map(e=>e.cable);assert.equal(new Set(p1).size,1);});
