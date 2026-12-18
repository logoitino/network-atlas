import test from 'node:test';
import assert from 'node:assert/strict';
import {explainChange,TRY_NEXT_MAX,type TeachingCard} from '../src/learn/moments.ts';
import {quizFor,topicsFromCard,resetQuiz,QUIZ,QUIZ_TOPICS} from '../src/learn/quiz.ts';
import {levelPolicy,LEARNER_LEVELS,shouldQuiz} from '../src/learn/levels.ts';
import {TOUR_STEPS} from '../src/learn/tour.ts';
import {board,dev,host,wire,plug,patch,seat} from '../src/exercises/kit.ts';
import {runLiveCli,initialCli} from '../src/manage.ts';
import {runHostCommand} from '../src/hostShell.ts';
import {createNetRuntime} from '../src/net/engine.ts';
import type {Board} from '../src/board.ts';

const base=()=>board([dev('sw1','switch','SW1',400,200,{net:{setupDone:true}}),dev('r1','router','R1',700,200,{net:{setupDone:true}}),host('pc1','PC1',300,450,'10.0.10.11','255.255.255.0','10.0.10.1'),host('pc2','PC2',500,450,'10.0.10.12','255.255.255.0','10.0.10.1')],
 [wire('c1','pc1','Cu1','sw1','Cu1','cat6-ethernet'),wire('c3','sw1','Cu24','r1','Cu1','cat6-ethernet')]);
function cli(b:Board,d:string,lines:string[]):Board{let s=initialCli;const rt=createNetRuntime();for(const l of ['configure terminal',...lines,'end']){const r=runLiveCli(b,d,s,l,rt);b=r.board;s=r.session;}return b;}
const SEEN:TeachingCard[]=[];
function expectCard(c:TeachingCard|null,layer:number,re:RegExp,topic?:string){
 if(c)SEEN.push(c);
 assert.ok(c,'expected a teaching card');assert.equal(c!.layer,layer,`${c!.title}: layer`);assert.match(c!.title,re);
 assert.ok(c!.what.length>5&&c!.why.length>15,`${c!.title}: what/why`);if(topic)assert.ok(topicsFromCard(c!).includes(topic),`${c!.title}: topic ${topic} in ${topicsFromCard(c!)}`);
 assert.ok(quizFor(c!,0),`${c!.title}: has a quiz question`);
}

test('no change → no card',()=>{const b=base();assert.equal(explainChange(b,structuredClone(b)),null);});
test('cables: added (with type and try-next ping) and removed',()=>{
 const b=base(),a=plug(b,'pc2','Cu1','sw1','Cu2','cat6-ethernet');const c=explainChange(b,a);expectCard(c,1,/Cable connected: Cat6/,'cabling');assert.match(c!.what,/PC2 .* ↔ SW1 Gi1\/0\/2/);assert.equal(c!.tryNext,'Ping 10.0.10.1 from PC2');
 expectCard(explainChange(a,b),1,/Cable removed/);
 const f=board([dev('s1','switch','S1',100,100),dev('s2','switch','S2',300,100)]);expectCard(explainChange(f,plug(f,'s1','Fo1','s2','Fo1','os2-lc-lc')),1,/OS2|single-mode/i,'optics');
});
test('hardware: power, PSU, fan, optic, shutdown/no shutdown',()=>{
 const b=base();
 expectCard(explainChange(b,patch(b,'sw1',d=>({...d,power:false}))),1,/powered off/,'hardware');
 expectCard(explainChange(b,patch(b,'sw1',d=>({...d,psus:[true,false]}))),1,/Power supplies/,'hardware');
 expectCard(explainChange(b,patch(b,'sw1',d=>({...d,hw:{fans:[{slot:1,installed:true,failed:true}]}}))),1,/Fan/,'hardware');
 expectCard(explainChange(b,seat(b,'sw1','Fo1','LR')),1,/Transceiver changed in SW1 Te1\/1\/1/,'optics');
 const s=cli(b,'sw1',['interface GigabitEthernet1/0/1','shutdown']);expectCard(explainChange(b,s),1,/shut down/,'interfaces');expectCard(explainChange(s,cli(s,'sw1',['interface GigabitEthernet1/0/1','no shutdown'])),1,/enabled/,'interfaces');
});
test('Layer 2: VLAN create, access VLAN, trunk, allowed list, native, STP, EtherChannel, port security',()=>{
 const b=base();
 const v=cli(b,'sw1',['vlan 10','name SALES']);const c=explainChange(b,v);expectCard(c,2,/VLAN 10 created/,'vlan');assert.match(c!.what,/SALES/);
 const ac=cli(v,'sw1',['interface Gi1/0/1','switchport mode access','switchport access vlan 10']);expectCard(explainChange(v,ac),2,/VLAN 10/,'vlan');
 const tr=cli(ac,'sw1',['interface Gi1/0/24','switchport mode trunk','switchport trunk allowed vlan 10,20']);expectCard(explainChange(ac,tr),2,/trunk/,'trunk');
 expectCard(explainChange(tr,cli(tr,'sw1',['interface Gi1/0/24','switchport trunk allowed vlan 10'])),2,/Allowed VLANs/,'trunk');
 expectCard(explainChange(tr,cli(tr,'sw1',['interface Gi1/0/24','switchport trunk native vlan 99'])),2,/Native VLAN 99/,'trunk');
 expectCard(explainChange(b,cli(b,'sw1',['spanning-tree vlan 1 priority 4096'])),2,/Spanning-tree/,'stp');
 expectCard(explainChange(b,cli(b,'sw1',['interface Gi1/0/1','spanning-tree portfast'])),2,/Edge-port/,'stp');
 expectCard(explainChange(b,cli(b,'sw1',['interface range Gi1/0/23 - 24','channel-group 1 mode active'])),2,/Port-channel 1/,'etherchannel');
 expectCard(explainChange(b,cli(b,'sw1',['interface Gi1/0/1','switchport mode access','switchport port-security'])),2,/Port security|VLAN/);
});
test('Layer 3: host IP/gateway, interface IP, sub-interface, SVI, ip routing, static/default routes, OSPF, NAT',()=>{
 const b=base();
 const h=runHostCommand(b,createNetRuntime(),'pc1','netsh interface ip set address "Ethernet" static 10.0.10.11 255.255.255.0 10.0.10.254').board;const c=explainChange(b,h);expectCard(c,3,/PC1 IP settings/,'gateway');assert.match(c!.tryNext??'',/ping 10\.0\.10\.254/i);
 expectCard(explainChange(b,cli(b,'r1',['interface Gi0/0/1','ip address 192.168.1.1 255.255.255.0'])),3,/has address 192\.168\.1\.1/,'ip-addressing');
 expectCard(explainChange(b,cli(b,'r1',['interface Gi0/0/0.10','encapsulation dot1Q 10','ip address 10.0.10.1 255.255.255.0'])),3,/Subinterface/,'routing');
 const r=cli(b,'sw1',['ip routing']);expectCard(explainChange(b,r),3,/IP routing enabled/,'routing');
 expectCard(explainChange(r,cli(r,'sw1',['interface vlan 10','ip address 10.0.10.1 255.255.255.0'])),3,/Interface Vlan10/,'routing');
 expectCard(explainChange(b,cli(b,'r1',['ip route 0.0.0.0 0.0.0.0 10.0.0.2'])),3,/Default route/,'gateway');
 expectCard(explainChange(b,cli(b,'r1',['ip route 192.168.3.0 255.255.255.0 10.0.0.2'])),3,/Static route to 192\.168\.3\.0/,'static-route');
 expectCard(explainChange(b,cli(b,'r1',['router ospf 1','network 10.0.0.0 0.0.0.255 area 0'])),3,/OSPF/,'ospf');
 expectCard(explainChange(b,cli(b,'r1',['interface Gi0/0/0','ip nat inside'])),3,/NAT inside/,'nat');
});
test('services: DHCP pool + relay, ACL, SSH, DNS/HTTP services, hostname, saved config',()=>{
 const b=base();
 expectCard(explainChange(b,cli(b,'r1',['ip dhcp pool USERS','network 10.0.10.0 255.255.255.0','default-router 10.0.10.1'])),7,/DHCP pool USERS/,'dhcp');
 const rr=cli(b,'sw1',['ip routing','interface vlan 10','ip address 10.0.10.1 255.255.255.0']);expectCard(explainChange(rr,cli(rr,'sw1',['interface vlan 10','ip helper-address 10.0.0.1'])),7,/DHCP relay/,'dhcp');
 expectCard(explainChange(b,cli(b,'r1',['access-list 110 permit tcp any any eq 443'])),4,/Access list/,'acl');
 expectCard(explainChange(b,cli(b,'r1',['interface Gi0/0/0','ip access-group 110 in'])),4,/Access list applied/,'acl');
 expectCard(explainChange(b,cli(b,'sw1',['username admin privilege 15 secret Str0ng!Lab'])),7,/Remote access/,'ssh');
 expectCard(explainChange(b,cli(b,'r1',['ip dns server'])),7,/Services|Remote/);
 expectCard(explainChange(b,cli(b,'sw1',['hostname ACC-SW1'])),7,/Hostname is now ACC-SW1/,'save-config');
 const s=cli(b,'sw1',['hostname ACC-SW1']);let ss=initialCli;const sv=runLiveCli(s,'sw1',ss,'copy running-config startup-config').board;expectCard(explainChange(s,sv),7,/saved/,'save-config');
});
test('deviceId restricts the explanation to one device',()=>{
 const b=base(),a=cli(plug(b,'pc2','Cu1','sw1','Cu2','cat6-ethernet'),'r1',['ip route 0.0.0.0 0.0.0.0 10.0.0.2']);
 expectCard(explainChange(b,a,'r1'),3,/Default route/);expectCard(explainChange(b,a,'pc2'),1,/Cable connected/);
});

test('quiz bank: ≥40 questions over ≥20 topics, well-formed',()=>{
 const all=Object.values(QUIZ).flat();assert.ok(all.length>=40,`${all.length} questions`);assert.ok(QUIZ_TOPICS.length>=20,`${QUIZ_TOPICS.length} topics`);
 assert.equal(new Set(all.map(q=>q.q)).size,all.length,'no duplicate questions');
 for(const q of all){assert.ok(q.choices.length>=2&&q.answer>=0&&q.answer<q.choices.length&&q.explain.length>10,q.q);assert.equal(new Set(q.choices).size,q.choices.length,q.q);}
});
test('quiz: deterministic by seed, never the same question twice in a row, null for unknown topics',()=>{
 resetQuiz();const a=quizFor('vlan',3);resetQuiz();assert.deepEqual(quizFor('vlan',3),a);
 resetQuiz();let prev='';for(let i=0;i<60;i++){const t=QUIZ_TOPICS[i%QUIZ_TOPICS.length];for(const seed of [0,0,1,1]){const q=quizFor(t,seed)!;assert.notEqual(q.q,prev,`${t} repeated`);prev=q.q;}}
 assert.equal(quizFor('no-such-topic'),null);
 const card:TeachingCard={title:'Native VLAN 99 on SW1 Te1/1/1',what:'x',why:'y',layer:2};assert.deepEqual(topicsFromCard(card).includes('nat'),false);assert.ok(topicsFromCard(card).includes('trunk'));
});

test('levels: beginner shows the most help, expert the least',()=>{
 const [b,i,e]=LEARNER_LEVELS.map(levelPolicy);
 assert.ok(b.showWhy&&b.showConcept&&b.cliTips&&b.explainToasts&&b.autoQuiz==='often');
 assert.ok(!e.showWhy&&!e.showConcept&&!e.explainToasts&&e.autoQuiz==='never');
 assert.ok(b.hintAfterFails<=i.hintAfterFails&&i.hintAfterFails<=e.hintAfterFails);assert.ok(b.suggestionsLimit<=i.suggestionsLimit&&i.suggestionsLimit<=e.suggestionsLimit);
 assert.equal(i.autoQuiz,'sometimes');assert.ok(shouldQuiz('beginner',2)&&!shouldQuiz('expert',2)&&shouldQuiz('intermediate',5)&&!shouldQuiz('intermediate',4));
});

test('tour: covers the required areas with unique ids and valid placements',()=>{
 const ids=TOUR_STEPS.map(s=>s.id);assert.equal(new Set(ids).size,ids.length);
 for(const need of ['menu','tray','add-device','connections','auto-cable','select','inspector','work-link','link-chip','assistant','health','exercises','undo','osi','export'])assert.ok(ids.includes(need),need);
 for(const s of TOUR_STEPS){assert.ok(s.target&&s.title&&s.body.length>20,s.id);assert.ok(['top','bottom','left','right','auto'].includes(s.placement));if(s.requires)assert.ok(ids.indexOf(s.requires)>=0&&ids.indexOf(s.requires)<ids.indexOf(s.id),`${s.id} requires an earlier step`);}
 assert.match(TOUR_STEPS.find(s=>s.id==='assistant')!.title,/\(L\)/);assert.match(TOUR_STEPS.find(s=>s.id==='health')!.title,/\(K\)/);assert.match(TOUR_STEPS.find(s=>s.id==='osi')!.title,/\(O\)/);assert.match(TOUR_STEPS.find(s=>s.id==='export')!.title,/Ctrl\+E/);
});

test('several changes at once → one summary card led by the most important layer',()=>{
 const b=base();
 const a=cli(b,'r1',['interface GigabitEthernet0/0/0','ip address 10.0.10.1 255.255.255.0','no shutdown']);
 const before=structuredClone(b);before.devices.find(d=>d.id==='r1')!.disabled=['Cu1'];
 const c=explainChange(before,a,'r1')!;SEEN.push(c);
 assert.equal(c.title,'Configured Gi0/0/0: address 10.0.10.1/24, enabled');assert.equal(c.layer,3);
 assert.match(c.what,/Address 10\.0\.10\.1\/24; Enabled\./);
 const many=cli(b,'sw1',['vlan 10','vlan 20','hostname ACC-SW1','spanning-tree vlan 1 priority 4096','ip routing','interface GigabitEthernet1/0/5','shutdown','interface GigabitEthernet1/0/2','switchport mode access','switchport access vlan 10']);
 const m=explainChange(b,many,'sw1')!;SEEN.push(m);
 assert.equal(m.layer,3,'ip routing (L3) leads');assert.match(m.title,/^Configured ACC-SW1: /);assert.match(m.title,/\+\d+ more$/);assert.match(m.what,/ — and \d+ more \(see Details\)\.$/);
 assert.ok(m.what.split('; ').length<=2,'at most two facts in the body (v33 A10)');assert.ok(m.details&&m.details.length>2,'the rest is behind Details');assert.ok(m.title.length<=80,m.title);
});
test('tryNext always fits on a button (≤ 42 chars, imperative); longer text goes to tryWhy',()=>{
 assert.ok(SEEN.length>30,`${SEEN.length} cards collected`);
 for(const c of SEEN){if(!c.tryNext)continue;assert.ok(c.tryNext.length<=TRY_NEXT_MAX,`${c.title}: "${c.tryNext}" is ${c.tryNext.length} chars`);
  assert.match(c.tryNext,/^[A-Z]/,c.tryNext);assert.doesNotMatch(c.tryNext,/[.:]$/,c.tryNext);}
 assert.ok(SEEN.some(c=>c.tryWhy&&c.tryWhy.length>10));
});

test('placement moments name what each device really is (console server, power gear, passives, sleds, PoE)',async()=>{
 const {explainChange,placedRole,TRY_NEXT_MAX}=await import('../src/learn/moments.ts');
 const {applianceModels}=await import('../src/references.ts');
 const {blank,make}=await import('../src/board.ts');
 const add=(kind:string,modelKey:string)=>{const d={...make(kind as never,0),id:'n1',name:'NEW-1',modelKey:modelKey as never};return explainChange(blank(),{...blank(),devices:[d]})!;};
 const cs=add('server','opengear-cm8148');assert.match(cs.what,/console server/i);assert.match(cs.tryWhy!,/rollover|USB-C/);assert.match(cs.tryWhy!,/OOB/);assert.doesNotMatch(cs.what,/new server/i);
 assert.match(add('power','orv3-power-shelf').what,/busbar/);assert.match(add('power','orv3-bbu-shelf').what,/Battery/);assert.match(add('power','pdu-0u-ap8868').title,/feed/);
 assert.match(add('patch','blank-1u-toolless').what,/Blanking/);assert.match(add('patch','hcm-1u').what,/Horizontal/);assert.match(add('patch','vcm-6in').what,/Vertical/);assert.match(add('patch','shelf-1u-cantilever').what,/shelf/);
 assert.match(add('server','yosemite-v3').what,/busbar/);assert.match(add('workstation','g5-bullet').what,/PoE camera/);assert.match(add('server','unvr').what,/video recorder/);
 // every catalog model gets a card whose wording does not mismatch its kind
 for(const [kind,models] of Object.entries(applianceModels))for(const m of models){const r=placedRole({...make(kind as never,0),modelKey:m.key as never});
  assert.ok(r.tryNext.length<=TRY_NEXT_MAX&&!/[.!]$/.test(r.tryNext),`${m.key}: ${r.tryNext}`);
  if(kind==='patch'||kind==='power')assert.doesNotMatch(r.tryNext+r.what,/Cable it to a switch|New (server|switch)/,m.key);
  if(m.key==='opengear-cm8148'||/power-shelf|bbu|^pdu/.test(m.key))assert.doesNotMatch(r.what,/^New /,m.key);}
});
