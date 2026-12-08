/* Breakout cables (one QSFP head → 4×25G / 2×100G legs, each its own interface) and StackWise/VC stacking cables
   (members become one logical switch: shared L2, member-numbered ports, cross-member EtherChannel, half-ring survival). */
import {test} from 'node:test';
import {newLab,place,cable,cli,sh,reach,ifn,assert} from './scenario-net-kit.ts';
import {simulateTraffic} from '../src/net/traffic.ts';
import {etherChannels} from '../src/net/engine.ts';
import {ifName} from '../src/net/topology.ts';
import {plugCable} from '../src/liveGuide.ts';
import type {Board} from '../src/board.ts';

const plug=(b:Board,a:string,pa:string,z:string,pz:string,t:Parameters<typeof plugCable>[3])=>{const r=plugCable(b,{device:a,port:pa},{device:z,port:pz},t);assert.ok(r.board,r.reason);return r.board!;};

test('breakout: a 100G QSFP28 head fans out to 4 × 25G servers; each lane is its own routed interface',()=>{
 const L=newLab();place(L,'switch','LEAF','c9500-48y4c');for(const k of [1,2,3,4])place(L,'server',`S${k}`,'r760');
 for(const k of [1,2,3,4])L.b=plug(L.b,`s${k}`,'Fo1','leaf','Fo45','qsfp28-4x25g-dac');
 assert.deepEqual(L.b.cables.map(c=>c.lane),[1,2,3,4]);
 const leaf=L.b.devices.find(d=>d.id==='leaf')!;assert.deepEqual([1,2,3,4].map(k=>ifName(leaf,`Fo45/${k}`)),[1,2,3,4].map(k=>`HundredGigE1/0/49/${k}`));
 // each lane gets its own /30 through the engine's per-lane interface config (CLI naming of lanes belongs to the CLI agent)
 /* Catalyst keeps the QSFP head one port until `hw-module breakout` (net.breakout) is configured */
 leaf.net={ipRouting:true,breakout:{Fo45:{legs:4,speed:'25g'}},ifaces:Object.fromEntries([1,2,3,4].map(k=>[`Fo45/${k}`,{routed:true,ip:`10.1.${k}.1`,mask:'255.255.255.252'}]))} as never;
 for(const k of [1,2,3,4]){sh(L,`s${k}`,`ip addr add 10.1.${k}.2/30 dev ens3f0`);sh(L,`s${k}`,`ip route add default via 10.1.${k}.1`);}
 assert.ok(reach(L,'s1','10.1.4.2'),'server on lane 1 → server on lane 4, routed by the leaf');
 const brief=L.rt.ipBrief(L.b,'leaf');for(const k of [1,2,3,4])assert.ok(brief.some(r=>r.iface===`HundredGigE1/0/49/${k}`&&r.ip===`10.1.${k}.1`&&r.status==='up'),`lane ${k} in show ip interface brief`);
 const t=simulateTraffic(L.b,[{id:'u',src:'s1',dst:'s2',proto:'udp',rateMbps:40000}]);assert.equal(t.flows[0].deliveredMbps,25000,'each leg is a 25G link');
 const L2=newLab();place(L2,'switch','A','c9500-48y4c');place(L2,'switch','B','c9500-48y4c');place(L2,'switch','C','c9500-48y4c');
 L2.b=plug(L2.b,'b','Cu1','a','Fo45','qsfp28-4x25g-dac');L2.b=plug(L2.b,'c','Cu1','a','Fo45','qsfp28-4x25g-dac');
 const a=L2.b.devices.find(d=>d.id==='a')!;a.portProfiles={'Fo45/1':{mode:'access',vlan:10},'Fo45/2':{mode:'access',vlan:20}};
 const st=L2.rt.stp(L2.b);assert.ok(st.ports.some(p=>p.device==='a'&&p.port==='Fo45/1'&&p.vlan===10),'lane 1 runs STP in VLAN 10 on its own');assert.ok(st.ports.some(p=>p.device==='a'&&p.port==='Fo45/2'&&p.vlan===20));
});

test('stacking cables: two C9300s become one logical switch — shared L2, member-numbered ports, cross-member LACP, half ring survives',()=>{
 const L=newLab();place(L,'switch','SW1','c9300-48p');place(L,'switch','SW2','c9300-48p');place(L,'switch','SW3','c9300-48p');place(L,'switch','DIST','c9300-48p');
 place(L,'workstation','PC1','optiplex-7010t');place(L,'workstation','PC3','optiplex-7010t');
 // ring: SW1-SW2, SW2-SW3, SW3-SW1
 L.b=plug(L.b,'sw1','Sk2','sw2','Sk1','stack-cable');L.b=plug(L.b,'sw2','Sk2','sw3','Sk1','stack-cable');L.b=plug(L.b,'sw3','Sk2','sw1','Sk1','stack-cable');
 cable(L,'pc1','Cu1','sw1','Cu1');cable(L,'pc3','Cu1','sw3','Cu1');
 sh(L,'pc1','netsh interface ip set address "Ethernet" static 10.0.0.1 255.255.255.0');sh(L,'pc3','netsh interface ip set address "Ethernet" static 10.0.0.3 255.255.255.0');
 assert.ok(reach(L,'pc1','10.0.0.3'),'hosts on different members share L2 through the stack');
 const names=['sw1','sw2','sw3'].map(id=>ifName(L.b.devices.find(d=>d.id===id)!,'Cu1')).sort();assert.deepEqual(names,['GigabitEthernet1/0/1','GigabitEthernet2/0/1','GigabitEthernet3/0/1'],'member-numbered ports');
 // half ring: one stack cable lost, the stack stays up through the remaining path
 const cut={...L.b,cables:L.b.cables.filter(c=>!(c.type==='stack-cable'&&c.a.device==='sw3'&&c.b.device==='sw1'))};L.b=cut;assert.ok(reach(L,'pc1','10.0.0.3'),'half ring still forwards');
 // cross-member EtherChannel to the distribution switch: one Po, STP blocks nothing
 cable(L,'sw1','Cu24','dist','Cu1');cable(L,'sw2','Cu24','dist','Cu2');
 for(const [id,ports] of [['sw1','GigabitEthernet1/0/24'],['sw2','GigabitEthernet1/0/24'],['dist','GigabitEthernet1/0/1-2']] as const)cli(L,id,['configure terminal',`interface range ${ports}`,'channel-group 1 mode active','end']);
 assert.deepEqual(etherChannels(L.b,'dist')[0].members.map(m=>m.state),['P','P'],'both links bundle although they land on two stack members');
 assert.equal(L.rt.stp(L.b).ports.filter(p=>p.state==='blocking').length,0,'one logical link: no STP block');
 void ifn;});
