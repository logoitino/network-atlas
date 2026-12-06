/* Storm-control limits a loop's broadcast rate (per port or per VLAN); what still circulates is punted to the CPU.
   Past ~90 % CPU, OSPF hellos are missed and the adjacency drops; CoPP protects the control plane. */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createNetRuntime,type NetRuntimeX} from '../src/net/engine.ts';
import {buildCtx} from '../src/net/topology.ts';
import {diagnose} from '../src/net/doctor.ts';
import {newLab,place,cable,type Lab} from './scenario-net-kit.ts';

const dev=(L:Lab,id:string)=>L.b.devices.find(d=>d.id===id)!;
function loop(storm?:{broadcast?:number;vlans?:Record<string,number>},copp=false):Lab{const L=newLab();for(const n of ['S1','S2','S3'])place(L,'switch',n,'c9300-48p');
 cable(L,'s1','Cu1','s2','Cu1');cable(L,'s2','Cu2','s3','Cu2');cable(L,'s3','Cu3','s1','Cu3');
 for(const [id,ip] of [['s1','10.0.10.1'],['s2','10.0.10.2'],['s3','']] as const){const d=dev(L,id);d.portProfiles={Cu1:{mode:'access',vlan:10},Cu2:{mode:'access',vlan:10},Cu3:{mode:'access',vlan:10}};
  d.net={vlans:{'10':'DATA'},stp:{disabledVlans:[10]},ifaces:Object.fromEntries(['Cu1','Cu2','Cu3'].map(p=>[p,storm?{storm}:{}])),...(copp?{copp:{arpPps:500}}:{}),
   ...(ip?{ipRouting:true,svis:{'10':{ip,mask:'255.255.255.0'}},ospf:{pid:1,networks:[{net:'10.0.10.0',wildcard:'0.0.0.255',area:0}]}}:{})} as never;}
 return L;}
const full=(L:Lab)=>(buildCtx(L.b).adj.get('s1')??[]).some(a=>a.nbr.dev.id==='s2'&&a.state==='FULL');

test('storm-control at 0.5 % keeps the CPU manageable and OSPF up; at 20 % the punted broadcasts saturate the CPU and the adjacency drops',()=>{
 const lo=loop({broadcast:0.5});const rt=createNetRuntime() as NetRuntimeX;assert.ok(rt.cpu(lo.b,'s1').pct<90,JSON.stringify(rt.cpu(lo.b,'s1')));assert.ok(full(lo),'OSPF FULL');
 const hi=loop({broadcast:20});const c=rt.cpu(hi.b,'s1');assert.ok(c.pct>=90&&/storm-control/.test(c.reason),JSON.stringify(c));assert.ok(!full(hi),'hellos missed → adjacency down');
 assert.ok(diagnose(hi.b).findings.some(f=>f.id==='l2:storm-cpu:s1'&&f.severity==='error'));
 const none=loop();assert.equal(rt.cpu(none.b,'s1').pct,100);});

test('per-VLAN storm-control level overrides the port level; CoPP polices the punt and keeps OSPF up',()=>{
 const pv=loop({broadcast:20,vlans:{'10':0.5}});assert.ok(full(pv),'per-VLAN 0.5 % wins');
 const cp=loop({broadcast:20},true);assert.ok(full(cp),'CoPP keeps the control plane alive');assert.ok((createNetRuntime() as NetRuntimeX).cpu(cp.b,'s1').reason.includes('CoPP'));});

test('CLI shapes: Junos device-level per-VLAN storm control; IOS-XE MQC CoPP class for ARP; NX-OS CoPP profile',async()=>{
 const {coppArpPps}=await import('../src/net/topology.ts');
 const j=loop({broadcast:20});for(const id of ['s1','s2','s3'])(dev(j,id).net as {storm?:unknown}).storm={vlans:{'10':{broadcast:0.5,multicast:1}}};
 // the port level (20 %) is still set on these ports, but per-VLAN settings live on the device: remove the port level as Junos would
 for(const id of ['s1','s2','s3'])for(const p of ['Cu1','Cu2','Cu3'])delete (dev(j,id).net!.ifaces![p] as {storm?:unknown}).storm;assert.ok(full(j),'Junos per-VLAN 0.5 % keeps OSPF up');
 assert.equal(coppArpPps({policy:'COPP',classes:{'CLASS-ARP':{pps:300,match:['protocol:arp']},'class-default':{pps:5000}}}),300);
 assert.equal(coppArpPps({policy:'COPP',classes:{'class-default':{bps:672000}}}),1000);assert.equal(coppArpPps({profile:'strict'}),400);
 const m=loop({broadcast:20});for(const id of ['s1','s2','s3'])(dev(m,id).net as {copp?:unknown}).copp={policy:'COPP',classes:{'CLASS-ARP':{pps:300,match:['protocol:arp']}}};assert.ok(full(m),'MQC CoPP polices the punt');});

test('CPU overload is gradual: below 70 % no hellos are missed; between 70 and 100 % an adjacency survives or drops by the chance of missing a whole dead interval (deterministic per pair)',()=>{
 const rt=createNetRuntime() as NetRuntimeX;
 const mild=loop({broadcast:2.4});const c1=rt.cpu(mild.b,'s1').pct;assert.ok(c1>=60&&c1<75,`${c1} %`);assert.ok(full(mild),'a few missed hellos never kill the adjacency');
 const heavy=loop({broadcast:3.6});const c2=rt.cpu(heavy.b,'s1').pct;assert.ok(c2>=90&&c2<100,`${c2} %`);const a=full(heavy),b2=full(loop({broadcast:3.6}));assert.equal(a,b2,'same board → same outcome');
 assert.equal(full(loop({broadcast:20})),false,'100 % CPU: every hello lost');});
