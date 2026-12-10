import {budget} from './timing.ts';
import assert from 'node:assert/strict';import {test} from 'node:test';
import {blank,make,type Board,type Device,type Cable} from '../src/board.ts';
import {nextBestActions} from '../src/net/advisor.ts';
import {createNetRuntime} from '../src/net/engine.ts';

let n=0;const M='255.255.255.0';
const dev=(b:Board,kind:Device['kind'],name:string,extra:Partial<Device>={}):Device=>{const d={...make(kind,n++),id:`${kind}-${name}`,name,...extra};b.devices.push(d);return d;};
const wire=(b:Board,x:Device,p:string,y:Device,q:string)=>{const c:Cable={id:`c${b.cables.length+1}`,a:{device:x.id,port:p},b:{device:y.id,port:q},media:'copper',type:'cat6-ethernet'};b.cables.push(c);return c;};
function office(){const b=blank(),r=dev(b,'router','R1'),s=dev(b,'switch','SW1'),a=dev(b,'workstation','PC1'),z=dev(b,'workstation','PC2');wire(b,a,'Cu1',s,'Cu1');wire(b,z,'Cu1',s,'Cu2');wire(b,s,'Cu4',r,'Cu1');return {b,r,s,a,z};}

test('empty office lab: advice follows the build order until verification, every apply is pure, and the result really pings',()=>{
 let {b}=office();const seq:string[]=[];
 for(let i=0;i<15;i++){const top=nextBestActions(b,{})[0];seq.push(top.id);if(top.kind==='verify')break;assert.ok(top.apply,`${top.id} has no apply`);assert.ok(top.title.length<=60&&top.why.length>10);
  const before=JSON.stringify(b),next=top.apply!(b);assert.equal(JSON.stringify(b),before,`${top.id} apply mutated the board`);b=next;}
 const idx=(p:string)=>seq.findIndex(s=>s.startsWith(p));
 assert.deepEqual(seq.map(s=>s.replace(/:.*$/,'')),['l3','l3','l3','verify'],seq.join('\n'));
 assert.deepEqual(seq.slice(0,3),['l3:router-ip:router-R1:Cu1','l3:host-static:workstation-PC1','l3:host-static:workstation-PC2']);
 assert.ok(idx('l3:router-ip')<idx('l3:host-static')&&idx('l3:host-static')<idx('verify:ping-gw'));
 const v=nextBestActions(b,{})[0];assert.match(v.verify!.command,/^ping 192\.168\.10\.1$/);
 const rt=createNetRuntime(),pc1=b.devices.find(d=>d.name==='PC1')!;rt.ping(b,pc1.id,'192.168.10.1');assert.equal(rt.ping(b,pc1.id,'192.168.10.1').ok,true);
 assert.ok(nextBestActions(b,{limit:40}).some(a=>a.id.startsWith('save:')&&a.cli![0].lines[0]==='copy running-config startup-config'));
 const all=nextBestActions(b,{limit:40}),es=all.findIndex(x=>x.id==='doctor:sec:enable-secret:router-R1');
 assert.ok(es>all.findIndex(x=>x.id.startsWith('verify:ping-gw')),'identity comes after verification');
 const secret=all[es].apply!(b).devices.find(d=>d.id==='router-R1')!.net!.enableSecret!;assert.equal(secret,'Ch@ngeMe-Lab1');assert.notEqual(secret.toLowerCase(),'changeme');
 const saved=nextBestActions(b,{limit:40}).find(a=>a.id==='save:router-R1')!.apply!(b);assert.ok(!nextBestActions(saved,{limit:40}).some(a=>a.id==='save:router-R1'));});
test('selected port first: a host in the VLAN 20 subnet on an access port in VLAN 1 → "Make Gi1/0/2 an access port in VLAN 20"; trunk to router-on-a-stick',()=>{
 const {b,s,r}=office();r.net={ifaces:{Cu1:{sub:{'10':{vlan:10,ip:'10.0.10.1',mask:M},'20':{vlan:20,ip:'10.0.20.1',mask:M}}}}};
 b.devices.find(d=>d.name==='PC1')!.net={host:{mode:'static',ip:'10.0.10.11',mask:M,gateway:'10.0.10.1'}};b.devices.find(d=>d.name==='PC2')!.net={host:{mode:'static',ip:'10.0.20.11',mask:M,gateway:'10.0.20.1'}};
 const top=nextBestActions(b,{device:s.id,port:'Cu2'})[0];assert.equal(top.title,'Make Gi1/0/2 an access port in VLAN 20');assert.deepEqual(top.target,{device:s.id,port:'Cu2'});assert.equal(top.verify!.command,'show vlan brief');
 let bb=top.apply!(b);bb=nextBestActions(bb,{device:s.id,port:'Cu1'})[0].apply!(bb);
 const tr=nextBestActions(bb,{device:s.id,port:'Cu4'})[0];assert.match(tr.title,/^Make Gi1\/0\/4 a trunk \(VLANs 10,20\)$/);bb=tr.apply!(bb);
 const rt=createNetRuntime(),pc1=bb.devices.find(d=>d.name==='PC1')!;rt.ping(bb,pc1.id,'10.0.20.11');assert.equal(rt.ping(bb,pc1.id,'10.0.20.11').ok,true);
 assert.equal(nextBestActions(bb,{device:pc1.id})[0].target.device,pc1.id,'device selection ranks that device first');});
test('services and router-on-a-stick: DHCP pool for DHCP hosts, then DHCP on the host; missing subinterface for a VLAN with hosts',()=>{
 const {b,r,a}=office();r.net={ifaces:{Cu1:{ip:'192.168.50.1',mask:M}}};a.net={host:{mode:'dhcp'}};
 const p=nextBestActions(b,{device:a.id}).find(x=>x.id.startsWith('svc:pool'))!;assert.match(p.title,/Create DHCP pool for 192\.168\.50\.0\/24 on R1/);const b2=p.apply!(b);
 assert.equal(createNetRuntime().dhcpRenew(b2,a.id).result.ok,true);
 const o=office();o.r.net={ifaces:{Cu1:{sub:{'10':{vlan:10,ip:'10.0.10.1',mask:M}}}}};o.s.portProfiles={Cu1:{mode:'access',vlan:10},Cu2:{mode:'access',vlan:30},Cu4:{mode:'trunk',allowed:[10,30]}};
 const sub=nextBestActions(o.b,{device:o.r.id}).find(x=>x.id.startsWith('l3:roas-sub'))!;assert.match(sub.title,/Add subinterface Gi0\/0\/0\.30 for VLAN 30/);assert.ok(sub.apply!(o.b).devices.find(d=>d.id===o.r.id)!.net!.ifaces!.Cu1.sub!['30']);});
test('improve suggestions (PortFast, uplink descriptions) and doctor reuse; fast on 60 devices',()=>{
 const {b,s}=office();const l=nextBestActions(b,{device:s.id,limit:50});assert.ok(l.some(x=>x.id==='improve:portfast:switch-SW1:Cu1'));assert.ok(l.some(x=>x.id==='improve:desc:switch-SW1:Cu4'));
 s.disabled=['Cu1'];assert.equal(nextBestActions(b,{})[0].id.startsWith('doctor:phys:down'),true);assert.match(nextBestActions(b,{})[0].title,/No shutdown/i);
 const big=blank(),core=dev(big,'switch','C60');for(let i=0;i<6;i++){const e=dev(big,'switch','E'+i);wire(big,core,i<4?'Cu'+(i+1):'Fo'+(i-3),e,'Fo1');for(let k=1;k<=4;k++)wire(big,dev(big,'workstation',`H${i}${k}`),'Cu1',e,'Cu'+k);}
 while(big.devices.length<60)dev(big,'workstation','X'+big.devices.length);nextBestActions(big,{});const best=Math.min(...[0,1,2].map(()=>{const t=performance.now();nextBestActions(big,{device:core.id});return performance.now()-t;}));assert.ok(best<budget(40),`${best.toFixed(1)}ms (budget 40 ms on 60 devices, best of 3 on a shared box)`);});
test('cold start: PC, switch, router and server on an empty canvas — top advice alone reaches a working ping and web page',()=>{
 let b=blank();const pc=dev(b,'workstation','PC1'),sw=dev(b,'switch','SW1'),r=dev(b,'router','R1'),sv=dev(b,'server','SRV1');void sw;void r;
 const seq:string[]=[];
 for(let i=0;i<20;i++){const top=nextBestActions(b,{})[0];seq.push(top.id);if(top.kind==='verify')break;assert.ok(top.apply,top.id);if(top.id.startsWith('cable:'))assert.ok(top.link&&top.link.type,'cabling advice names port + cable type');
  const before=JSON.stringify(b);const next=top.apply!(b);assert.equal(JSON.stringify(b),before,`${top.id} not pure`);b=next;}
 assert.deepEqual(seq.filter(s=>s.startsWith('cable:')).length,3,seq.join('\n'));assert.ok(seq.some(s=>s.startsWith('l3:router-ip')));assert.ok(seq.some(s=>s===`l3:host-static:${sv.id}`),'server gets an address');assert.ok(!seq.includes(`svc:http:${sv.id}`),'servers already answer HTTP by default');
 const t=nextBestActions(b,{limit:30}),browse=t.find(a=>a.id===`verify:browse:${pc.id}:${sv.id}`)!;assert.match(browse.verify!.command,/^curl http:\/\/192\.168\.10\.\d+$/);
 const rt=createNetRuntime(),sip=b.devices.find(d=>d.id===sv.id)!.net!.host!.ip!;rt.ping(b,pc.id,sip);assert.equal(rt.ping(b,pc.id,sip).ok,true);
 const web=rt.request(b,pc.id,{app:'http',target:sip});assert.equal(web.app.ok,true,web.app.summary);assert.match(web.app.summary,/200 OK/);});
test('advice targets the device that owns the change; short names; enable secret shows its value',()=>{
 const {b,r,s}=office();r.disabled=['Cu1'];const a=nextBestActions(b,{})[0];assert.equal(a.target.device,r.id);assert.equal(a.title,'Bring up Gi0/0/0 (no shutdown)');void s;
 const es=nextBestActions(b,{limit:50}).find(x=>x.id.startsWith('doctor:sec:enable-secret'))!;assert.equal(es.title,'Set enable secret (Ch@ngeMe-Lab1)');assert.match(es.why,/Ch@ngeMe-Lab1/);});
test('host without an IP: its VLAN setting drives the access-port advice (subnet inference wins when both exist)',()=>{
 const {b,s,a}=office();a.vlan=20;s.portProfiles={Cu1:{mode:'access',vlan:10}};
 const top=nextBestActions(b,{device:s.id,port:'Cu1'})[0];assert.equal(top.title,'Make Gi1/0/1 an access port in VLAN 20');assert.equal(top.priority,78);assert.deepEqual(top.target,{device:s.id,port:'Cu1'});
 assert.deepEqual(top.cli![0].lines,['configure terminal','interface GigabitEthernet1/0/1',' switchport mode access',' switchport access vlan 20','end']);
 assert.deepEqual(top.apply!(b).devices.find(d=>d.id===s.id)!.portProfiles!.Cu1,{mode:'access',vlan:20});
 s.net={ipRouting:true,svis:{'30':{ip:'10.0.30.1',mask:M}}};a.net={host:{mode:'static',ip:'10.0.30.11',mask:M,gateway:'10.0.30.1'}};
 assert.equal(nextBestActions(b,{device:s.id,port:'Cu1'})[0].title,'Make Gi1/0/1 an access port in VLAN 30');});
