/* Situations and worked examples (Ian, 2026-12-29). The point of a situation is that it is real: every exhibit is output of its own
   board, and what the answers claim is done on that board here. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {ALL_EXAM_ITEMS,EXAM_TRACKS,applyChoiceOrder,buildChoiceOrders,examItemsForTrack} from '../src/learn/examCenter.ts';
import {SITUATIONS,configure,situationBoard,situationById} from '../src/learn/situationBoards.ts';
import {WORKED_EXAMPLES,exampleFor} from '../src/learn/workedExamples.ts';
import {parseBoard,type Board} from '../src/board.ts';
import {runHostCommand} from '../src/hostShell.ts';
import {initialCli,runLiveCli} from '../src/manage.ts';
import {createNetRuntime} from '../src/net/engine.ts';
import {cliOut,reach,svc} from '../src/exercises/kit.ts';

const items=ALL_EXAM_ITEMS.filter(i=>i.situation);
const B=(id:string,after?:Record<string,string>)=>{const s=situationById(id);assert.ok(s,`situation ${id}`);const b=situationBoard(s);return after?configure(b,after):b;};
const isHost=(b:Board,id:string)=>['workstation','server'].includes(b.devices.find(d=>d.id===id)!.kind);
const norm=(l:string)=>l.replace(/\d\d:\d\d:\d\d/g,'TIME').replace(/\s+/g,' ').trim();
const cut=(b:Board,x:string,y:string):Board=>({...b,cables:b.cables.filter(c=>!((c.a.device===x&&c.b.device===y)||(c.a.device===y&&c.b.device===x)))});

test('every situation builds, loads as a saved board, and is explained',()=>{
 assert.equal(new Set(SITUATIONS.map(s=>s.id)).size,SITUATIONS.length);
 for(const s of SITUATIONS){
  const b=situationBoard(s);
  assert.ok(b.devices.length>=2&&b.cables.length>=1,s.id);
  assert.equal(parseBoard(JSON.stringify(b)).cables.length,b.cables.length,`${s.id} survives save and load`);
  assert.ok(s.story.length>80&&s.facts.length>=2,`${s.id} has a story and facts`);
  assert.ok(items.some(i=>i.situation===s.id),`${s.id} is used`);
 }
});

test('every exhibit of a situation question is real output of its board',()=>{
 for(const i of items){
  if(!i.exhibit){assert.ok(!i.shows,`${i.id} names a command but shows nothing`);continue;}
  assert.ok(i.shows,`${i.id} says where its exhibit comes from`);
  let b=B(i.situation!,i.shows!.after);const rt=createNetRuntime();
  const run=(d:string,l:string)=>{const r=isHost(b,d)?runHostCommand(b,rt,d,l):runLiveCli(b,d,initialCli,l,rt);b=r.board??b;return r.output;};
  for(const [d,l] of i.shows!.run??[])run(d,l);
  const out=run(i.shows!.device,i.shows!.cmd).split('\n').map(norm),[prompt,...lines]=i.exhibit.split('\n');
  assert.ok(prompt.endsWith(i.shows!.cmd),`${i.id}: ${prompt}`);
  // the ping number is chosen per run; what matters is that the two differ
  for(const l of lines.map(norm).filter(Boolean)){
   const ok=/^icmp /.test(l)?out.some(o=>o.replace(/:\d+/g,'')===l.replace(/:\d+/g,'')):/^[23] 10\./.test(l)?out.some(o=>o.startsWith(l[0])&&o.endsWith(l.slice(2))):/^C:|^1 /.test(l)?out.some(o=>o.startsWith(l[0])):out.some(o=>o===l||(l.length>25&&o.startsWith(l))||o.endsWith(l));
   assert.ok(ok,`${i.id}: "${l}" is not in the output of ${i.shows!.cmd}:\n${out.join('\n')}`);
  }
 }
});

test('situation questions explain every wrong answer and do not give the right one away',()=>{
 for(const i of items){
  if(i.format==='match')continue;
  const right=i.format==='single'?[i.answer!]:i.answers!;
  assert.equal(i.whyNot?.length,i.choices!.length,i.id);
  i.choices!.forEach((_,k)=>assert.equal(i.whyNot![k]==='',right.includes(k),`${i.id} choice ${k}`));
  for(const t of Object.values(i.tips))for(const k of right)assert.ok(!t.includes(i.choices![k]),`${i.id}: a tip names the answer`);
 }
 const singles=items.filter(i=>i.format==='single'),longest=singles.filter(i=>i.choices!.every((c,k)=>k===i.answer||c.length<=i.choices![i.answer!].length)).length;
 assert.ok(longest/singles.length<=0.42,`the right answer is the longest in ${longest} of ${singles.length}`);
});

/* The older banks still have this weakness; docs/LEARNING-PLAN.md gives the finish line (40%). These numbers may only go down. */
test('the right answer is not more often the longest choice than it was on 2026-12-29',()=>{
 const max:Record<string,number>={'ccna-200-301':77,'ccnp-encor-350-401':57,'ccnp-enarsi-300-410':57,'arista-ace-a':33,'arista-ace-p':36};
 for(const t of EXAM_TRACKS){const s=examItemsForTrack(t.id).filter(i=>i.format==='single'),n=s.filter(i=>i.choices!.every((c,k)=>k===i.answer||c.length<=i.choices![i.answer!].length)).length;
  assert.ok(n/s.length<=Math.max(.4,max[t.id]/{'ccna-200-301':114,'ccnp-encor-350-401':78,'ccnp-enarsi-300-410':68,'arista-ace-a':48,'arista-ace-p':47}[t.id]!),`${t.id}: ${n} of ${s.length}`);}
});

test('shuffling the choices moves the reasons with them',()=>{
 for(const i of items.filter(x=>x.whyNot)){const s=applyChoiceOrder(i,buildChoiceOrders([i],7)[i.id]);
  s.choices!.forEach((c,k)=>assert.equal(s.whyNot![k],i.whyNot![i.choices!.indexOf(c)],i.id));}
});

test('every question has a worked example for its topic',()=>{
 for(const i of ALL_EXAM_ITEMS)assert.ok(exampleFor(i),`${i.id} (${i.topic}, ${i.track})`);
 for(const e of WORKED_EXAMPLES){assert.ok(e.steps.length>=3&&e.steps.length<=5,e.id);assert.ok(e.setup.length>40&&e.answer.length>10&&e.remember.length>10,e.id);}
 assert.equal(new Set(WORKED_EXAMPLES.map(e=>e.id)).size,WORKED_EXAMPLES.length);
});

const cfg=(l:string)=>`configure terminal\n${l}\nend`;
test('Cisco situations: the fault is there, and the taught repair works',()=>{
 let b=B('office-trunk');assert.equal(reach(b,'hb','10.1.20.10'),false);assert.equal(reach(b,'sb','10.1.10.11'),true);
 const add=configure(b,{sw2:cfg('interface te1/1/1\nswitchport trunk allowed vlan add 20')});assert.ok(reach(add,'hb','10.1.20.10')&&reach(add,'sb','10.1.10.11'));
 const repl=configure(b,{sw2:cfg('interface te1/1/1\nswitchport trunk allowed vlan 20')});assert.ok(reach(repl,'hb','10.1.20.10')&&!reach(repl,'sb','10.1.10.11'),'replacing the list cuts Sales off');
 b=B('wrong-gateway');assert.deepEqual([reach(b,'pc1','192.168.1.20'),reach(b,'pc1','192.168.3.10'),reach(b,'pc2','192.168.3.10')],[true,false,true]);
 b=B('no-way-back');assert.equal(reach(b,'pc1','192.168.3.10'),false);assert.equal(reach(b,'r2','192.168.3.10'),true);
 assert.ok(reach(configure(b,{r3:cfg('ip route 192.168.1.0 255.255.255.0 10.0.23.1')}),'pc1','192.168.3.10'));
 const timers=configure(configure(B('ospf-quiet'),{r2:cfg('router ospf 1\nno network 10.0.12.0 0.0.0.3 area 1\nnetwork 10.0.12.0 0.0.0.3 area 0')}),{});assert.match(cliOut(timers,'r1','show ip ospf neighbor'),/2\.2\.2\.2\s+1\s+FULL\/DR/);
 const hello=configure(timers,{r2:cfg('interface gi0/0/0\nip ospf hello-interval 5')});assert.doesNotMatch(cliOut(hello,'r1','show ip ospf neighbor'),/2\.2\.2\.2/);assert.match(cliOut(hello,'r2','show ip ospf interface gi0/0/0'),/Hello 5, Dead 20/);
 b=B('ospf-quiet');assert.doesNotMatch(cliOut(b,'r1','show ip ospf neighbor'),/2\.2\.2\.2/);
 b=B('bundle-uplink');assert.match(cliOut(b,'sw1','show etherchannel summary'),/Po1\(SU\)/);
 assert.doesNotMatch(cliOut(configure(b,{sw2:cfg('interface range gi1/0/23 - 24\nno channel-group\nchannel-group 1 mode passive')}),'sw1','show etherchannel summary'),/\(P\)/);
 assert.ok(reach({...b,cables:b.cables.filter(c=>c.id!=='c2')},'pc1','10.0.0.12'));
});

test('ENCOR situations: failover, summary, best path and separation behave as the answers say',()=>{
 const st=cliOut(cut(B('stp-triangle'),'d1','a2'),'a2','show spanning-tree vlan 10');assert.match(st,/Cost\s+4/);assert.match(st,/Te1\/1\/2\s+Root FWD/);
 const h=B('hsrp-uplink'),track=(n:number)=>configure(h,{r1:cfg(`track 1 interface gi0/0/1 line-protocol\ninterface gi0/0/0\nstandby 10 track 1 decrement ${n}\ninterface gi0/0/1\nshutdown`)});
 assert.match(cliOut(configure(h,{r1:cfg('interface gi0/0/1\nshutdown')}),'r2','show standby brief'),/Standby/,'no tracking: R1 stays');
 assert.match(cliOut(track(20),'r2','show standby brief'),/100 P Active/);assert.match(cliOut(track(5),'r2','show standby brief'),/100 P Standby/);
 const o=configure(B('ospf-areas'),{abr:cfg('router ospf 1\narea 10 range 10.10.0.0 255.255.252.0')}),rt=cliOut(o,'core','show ip route ospf');assert.match(rt,/10\.10\.0\.0\/22/);assert.doesNotMatch(rt,/10\.10\.2\.1/);
 assert.match(cliOut(configure(o,{br:cfg('interface loopback 2\nshutdown')}),'core','show ip route ospf'),/10\.10\.0\.0\/22/);
 const p=cut(B('two-providers'),'ea','ia');assert.match(cliOut(p,'ea','show ip route bgp'),/8\.8\.8\.0\/24 \[200\/0\] via 10\.0\.0\.2/);
 const v=B('twin-tenants');assert.deepEqual([reach(v,'rp','10.30.30.10'),reach(v,'bp','10.30.30.10')],[true,false]);
 assert.match(cliOut(v,'r1','ping vrf RED 10.30.30.10'),/!!!/);assert.doesNotMatch(cliOut(v,'r1','ping 10.30.30.10'),/!/);
 assert.ok(reach(B('branch-tunnel'),'p1','10.2.2.10'));
 const a=B('server-acl');assert.ok(svc(a,'u','http','10.0.0.10').ok);assert.match(svc(a,'u','ssh','10.0.0.10').detail,/110|access.list|ACL|denied/i);assert.notEqual(svc(a,'adm','ssh','10.0.0.10').detail.replace(/\d+\.\d+\.\d+\.\d+/g,''),svc(a,'u','ssh','10.0.0.10').detail.replace(/\d+\.\d+\.\d+\.\d+/g,''));
 const late=configure(a,{r1:cfg('access-list 110 deny tcp 192.168.1.0 0.0.0.255 host 10.0.0.10 eq 80')});assert.ok(svc(late,'u','http','10.0.0.10').ok,'a line after permit ip any any changes nothing');
});

test('ENARSI situations: next hop, stub area, DHCP relay and variance behave as the answers say',()=>{
 const n=B('ibgp-next-hop');assert.doesNotMatch(cliOut(n,'core','show ip route'),/8\.8\.8\.0/);
 for(const fix of [{edge:cfg('router bgp 65010\nneighbor 10.0.0.1 next-hop-self')},{core:cfg('ip route 198.51.100.0 255.255.255.252 10.0.0.2')}])assert.match(cliOut(configure(n,fix as unknown as Record<string,string>),'core','show ip route'),/B\s+8\.8\.8\.0/);
 const abr=cfg('router ospf 1\narea 10 stub no-summary'),both=configure(B('ospf-areas'),{abr,br:cfg('router ospf 1\narea 10 stub')});
 const r=cliOut(both,'br','show ip route ospf');assert.match(r,/O\*IA\s+0\.0\.0\.0\/0/);assert.doesNotMatch(r,/172\.16\.0\.0\/30/);
 assert.doesNotMatch(cliOut(configure(B('ospf-areas'),{abr}),'abr','show ip ospf neighbor'),/3\.3\.3\.3/);
 const d=configure(B('dhcp-far-server'),{ds:cfg('interface vlan 10\nip helper-address 10.1.0.1')}),renew=(b:Board)=>runHostCommand(b,createNetRuntime(),'pc1','ipconfig /renew').output;
 assert.match(renew(d),/10\.1\.10\.\d+/);assert.doesNotMatch(renew(configure(d,{r1:cfg('no ip route 10.1.10.0 255.255.255.0 10.1.0.2')})),/IPv4 Address.*10\.1\.10\./);
 const e=configure(B('eigrp-backup'),{r1:cfg('router eigrp 100\nvariance 2')});assert.match(cliOut(e,'r1','show ip route'),/10\.50\.0\.0\/24 \[90\/131072\] via 10\.0\.12\.2[\s\S]{0,90}\[90\/154112\] via 10\.0\.13\.2/);
});

test('Arista situations: EOS distances, one path by default, MLAG counts, own AS and VNI behave as the answers say',()=>{
 const c=B('eos-clos'),rt=(b:Board)=>cliOut(b,'l1','show ip route');assert.match(rt(c),/\[200\/0\] via 10\.0\.11\.0[\s\S]*via 10\.0\.21\.0/);assert.ok(reach(c,'a','10.1.2.10'));
 assert.doesNotMatch(rt(configure(c,{l1:cfg('router bgp 65101\nno maximum-paths')})),/via 10\.0\.21\.0/);
 assert.ok(reach({...c,devices:c.devices.map(d=>d.id==='s1'?{...d,power:false}:d)},'a','10.1.2.10'));
 const ospf=(id:number)=>cfg(`router ospf 1\nrouter-id 10.255.0.${id}\nnetwork 10.0.0.0/8 area 0`);assert.match(rt(configure(c,{s1:ospf(1),s2:ospf(2),l1:ospf(11),l2:ospf(12)})),/O\s+10\.1\.2\.0\/24 \[110\//);
 const same=configure(c,{l2:cfg('no router bgp 65102\nrouter bgp 65101\nrouter-id 10.255.0.12\nneighbor 10.0.12.0 remote-as 65000\nneighbor 10.0.22.0 remote-as 65000\nnetwork 10.1.2.0/24'),s1:cfg('router bgp 65000\nneighbor 10.0.12.1 remote-as 65101'),s2:cfg('router bgp 65000\nneighbor 10.0.22.1 remote-as 65101')});
 assert.match(cliOut(same,'s1','show ip route'),/10\.1\.2\.0\/24/,'the spine still learns it');assert.doesNotMatch(rt(same),/10\.1\.2\.0\/24/);
 const m=cliOut({...B('eos-mlag'),cables:B('eos-mlag').cables.filter(x=>x.id!=='c4')},'l1','show mlag');assert.match(m,/Active-partial\s+:\s+1/);assert.match(m,/Active-full\s+:\s+0/);
 assert.doesNotMatch(cliOut(configure(B('eos-mlag'),{l2:cfg('mlag configuration\ndomain-id RACK-1')}),'l1','show mlag'),/state\s+:\s+Active/);
 assert.ok(reach(B('eos-vxlan'),'a','10.10.10.12'));
 const v=B('eos-vni');assert.equal(reach(v,'a','10.10.10.12'),false);assert.ok(reach(configure(v,{l2:cfg('interface Vxlan1\nvxlan vlan 10 vni 10010')}),'a','10.10.10.12'));
});
