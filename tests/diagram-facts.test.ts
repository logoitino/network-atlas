import {budget} from './timing.ts';
/* v39 logical Diagram facts: addressing first (routed subnets, interface IPs, SVIs + HSRP active, loopbacks, hosts, NAT
   public addresses, VLAN → subnet), then VLANs per link end / device / host, tiers, port-channels — on the built-in labs. */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {LAB_PRESETS,routingLab} from '../src/labs.ts';
import {diagramFacts,type DiagramFacts} from '../src/diagram/facts.ts';
import {createNetRuntime} from '../src/net/engine.ts';
import {planNetwork} from '../src/planner/index.ts';
import {defaultRequest} from '../src/planner/types.ts';
import {planScenario} from '../src/planner/index.ts';
import {blank,catalog,make,type Board,type Device} from '../src/board.ts';
import {buildModel,groupSimilar} from '../src/diagram/model.ts';
import {autoLayout} from '../src/diagram/layout.ts';

const lab=(id:string)=>LAB_PRESETS.find(l=>l.id===id)!.make();
const dev=(f:DiagramFacts,n:string)=>f.devices.find(d=>d.name===n)!;
const link=(f:DiagramFacts,a:string,b:string)=>f.links.filter(l=>{const x=dev(f,a).id,y=dev(f,b).id;return (l.a.device===x&&l.b.device===y)||(l.a.device===y&&l.b.device===x);});
const endOf=(f:DiagramFacts,l:DiagramFacts['links'][number],n:string)=>l.a.device===dev(f,n).id?l.a:l.b;

test('Inter-VLAN (router-on-a-stick): trunk carries each subinterface subnet; hosts with IP/gateway/VLAN via their switch port; VLAN → interfaces',()=>{
 const f=diagramFacts(routingLab(),createNetRuntime());
 assert.deepEqual(f.tiers,['edge','access','endpoint']);
 const t=link(f,'SW1','R1')[0];assert.equal(t.type,'trunk');assert.deepEqual(t.vlans,[10,20]);assert.equal(t.native,1);assert.deepEqual(t.subnets,['10.0.10.0/24','10.0.20.0/24']);
 assert.equal(endOf(f,t,'SW1').mode,'trunk');assert.deepEqual(endOf(f,t,'SW1').allowed,[10,20]);assert.equal(endOf(f,t,'R1').mode,'routed');
 const r1=dev(f,'R1');assert.deepEqual(r1.ifaces.filter(i=>i.kind==='sub').map(i=>[i.portName,i.addr?.ip,i.addr?.prefix,i.vlan]),[['Gi0/0/0.10','10.0.10.1',24,10],['Gi0/0/0.20','10.0.20.1',24,20]]);
 const pc1=dev(f,'PC1');assert.deepEqual([pc1.host?.addr?.ip,pc1.host?.addr?.prefix,pc1.host?.gateway,pc1.host?.vlan,pc1.host?.via?.portName,pc1.host?.mode],['10.0.10.11',24,'10.0.10.1',10,'Gi1/0/1','static']);
 const a=link(f,'SW1','PC1')[0];assert.equal(a.type,'access');assert.equal(a.vlan,10);assert.equal(endOf(f,a,'SW1').accessVlan,10);assert.equal(endOf(f,a,'PC1').addr?.host,'.11');
 const v10=dev(f,'SW1').vlans.find(v=>v.vlan===10)!;assert.deepEqual([v10.access,v10.trunks],[['Gi1/0/1'],['Gi1/0/4']]);
 assert.deepEqual(f.vlanSubnets.map(v=>[v.vlan,v.subnet,v.gateways.map(g=>g.ip)]),[[10,'10.0.10.0/24',['10.0.10.1']],[20,'10.0.20.0/24',['10.0.20.1']]]);});

test('Campus: SVIs on the core (VLAN n: IP/prefix), voice VLAN on the phone port, trunks with allowed/native, STP root, tiers',()=>{
 const f=diagramFacts(lab('campus'));const core=dev(f,'core-1');
 assert.equal(core.icon,'l3switch');assert.deepEqual(core.svis.map(s=>`VLAN ${s.vlan}: ${s.addr.ip}/${s.addr.prefix}`),['VLAN 10: 10.10.10.1/24','VLAN 20: 10.10.20.1/24','VLAN 30: 10.10.30.1/24']);
 assert.equal(dev(f,'access-1').icon,'switch');assert.equal(dev(f,'access-1').tier,'access');
 const up=link(f,'access-1','core-1')[0];assert.equal(up.type,'trunk');assert.deepEqual(up.vlans,[10,20,30]);
 const ph=dev(f,'phone-1f-01');assert.equal(ph.host?.vlan,20);assert.equal(ph.host?.addr?.ip,'10.10.20.11');
 assert.ok(f.devices.some(d=>d.roles.some(r=>r.kind==='stp-root')));
 assert.deepEqual(f.vlanSubnets.map(v=>v.subnet),['10.10.10.0/24','10.10.20.0/24','10.10.30.0/24']);});

test('Dual ISP · HSRP · EtherChannel campus (planner scenario dualisp.ts = the reference picture): every routed link subnet with both ends\' addresses, NAT public addresses, ISP clouds with 8.8.8.8, SVIs with HSRP VIP and the active switch, the LACP pair',()=>{
 const f=diagramFacts(planScenario('dual-isp-campus').board,createNetRuntime());assert.equal(JSON.stringify(diagramFacts(lab('dual-isp-campus')).vlanSubnets),JSON.stringify(f.vlanSubnets),'the lab preset is the same scenario');
 assert.deepEqual(f.tiers.slice(0,3),['internet','edge','distribution']);
 // the provider circuits are /30s in RFC 5737 documentation space (v49 QA)
 const want:[string,string,string,string,string][]=[['ISP-1','R1','198.51.100.0/30','198.51.100.1','198.51.100.2'],['ISP-2','R2','198.51.100.8/30','198.51.100.9','198.51.100.10'],['ISP-1','R2','198.51.100.12/30','198.51.100.13','198.51.100.14'],['ISP-2','R1','198.51.100.4/30','198.51.100.5','198.51.100.6'],
  ['R1','D-SW1','10.1.1.0/24','10.1.1.1','10.1.1.2'],['R2','D-SW2','10.1.2.0/24','10.1.2.1','10.1.2.2'],['R1','D-SW2','10.1.3.0/24','10.1.3.1','10.1.3.2'],['R2','D-SW1','10.1.4.0/24','10.1.4.1','10.1.4.2']];
 for(const [x,y,net,ix,iy] of want){const l=link(f,x,y)[0];assert.ok(l,`${x}–${y}`);assert.equal(l.type,'routed');assert.equal(l.subnet,net,`${x}–${y}`);assert.equal(endOf(f,l,x).addr?.ip,ix);assert.equal(endOf(f,l,y).addr?.ip,iy);assert.equal(endOf(f,l,y).addr?.host,`.${iy.split('.').at(-1)}`);}
 assert.ok(dev(f,'ISP-1').ifaces.some(i=>i.addr?.ip==='8.8.8.8'));assert.equal(dev(f,'ISP-1').icon,'cloud');assert.ok(dev(f,'ISP-1').roles.some(r=>r.kind==='isp'));
 for(const r of ['R1','R2']){const d=dev(f,r);assert.ok(d.roles.some(x=>x.label==='NAT'));assert.ok(d.natPublic?.length);}assert.deepEqual(dev(f,'R1').natPublic,['198.51.100.2','198.51.100.6']);
 const s1=dev(f,'D-SW1'),s2=dev(f,'D-SW2');
 assert.deepEqual(s1.svis.filter(s=>s.vlan<99).map(s=>`VLAN ${s.vlan}: ${s.addr.ip}`),['VLAN 10: 192.168.1.254','VLAN 20: 192.168.2.254','VLAN 30: 192.168.3.254','VLAN 40: 192.168.4.254']);
 assert.deepEqual(s2.svis.filter(s=>s.vlan<99).map(s=>s.addr.ip),['192.168.1.253','192.168.2.253','192.168.3.253','192.168.4.253']);
 assert.ok(s1.svis.filter(s=>s.fhrp).length>=4&&s1.svis.filter(s=>s.fhrp).every(s=>s.fhrp!.active)&&s2.svis.filter(s=>s.fhrp).every(s=>!s.fhrp!.active),'D-SW1 is HSRP active');
 assert.ok(s1.roles.some(r=>r.kind==='stp-root'&&/10,20,30,40/.test(r.label)),'STP root aligned with the HSRP active switch');assert.equal(s1.svis[0].fhrp!.vip,'192.168.1.1');
 const v10=f.vlanSubnets.find(v=>v.vlan===10)!;assert.equal(v10.subnet,'192.168.1.0/24');assert.deepEqual(v10.gateways.map(g=>[g.ip,!!g.vip]),[['192.168.1.1',true],['192.168.1.254',false],['192.168.1.253',false]],'the VIP (the hosts\' gateway) first, then the active router');assert.equal(v10.gateways[0].device,s1.id);
 const sv99=dev(f,'A-SW1').svis.find(x=>x.vlan===99);if(sv99&&!sv99.up){assert.ok(sv99.why);assert.ok(!f.vlanSubnets.some(v=>v.vlan===99&&v.gateways.some(g=>g.device===dev(f,'A-SW1').id)),'a dead SVI is not a gateway');}
 const po=link(f,'D-SW1','D-SW2');assert.equal(po.length,2);assert.ok(po.every(l=>endOf(f,l,'D-SW1').channel===l.channel!.id&&endOf(f,l,'D-SW2').channel!==undefined),'both ends name their Po');assert.deepEqual(po.map(l=>endOf(f,l,'D-SW1').portName).sort(),['Gi1/0/3','Gi1/0/4']);assert.ok(po.every(l=>l.channel&&l.channel.protocol==='LACP'&&l.channel.key===po[0].channel!.key&&l.type==='trunk'));
 for(const [pc,ip,vl] of [['PC1','192.168.1.11',10],['PC5','192.168.2.15',20],['PC2','192.168.2.12',20],['PC3','192.168.3.13',30],['PC4','192.168.4.14',40],['Server','192.168.4.10',40]] as const){const h=dev(f,pc).host!;assert.equal(h.addr?.ip,ip);assert.equal(h.vlan,vl);assert.equal(h.gateway,`192.168.${ip.split('.')[2]}.1`);}
 assert.equal(dev(f,'A-SW1').icon,'switch','an SVI for management does not make a multilayer switch');
 const a1=dev(f,'A-SW1').vlans;assert.deepEqual(a1.find(v=>v.vlan===10)!.access.length,1);assert.equal(a1.find(v=>v.vlan===10)!.trunks.length,2);});

test('trunk ends report inactive VLANs (allowed but missing from the database); DHCP hosts show their lease from the runtime; fast on Enterprise',()=>{
 const b=routingLab();const sw=b.devices.find(d=>d.name==='SW1')!;const p=Object.entries(sw.portProfiles).find(([,x])=>x.mode==='trunk')![0];sw.portProfiles[p]={mode:'trunk',allowed:[10,20,77]};
 const t=link(diagramFacts(b),'SW1','R1')[0];assert.deepEqual(endOf(diagramFacts(b),t,'SW1').inactive,[77]);assert.deepEqual(t.vlans,[10,20]);
 const e=planNetwork(defaultRequest('enterprise')).board;diagramFacts(e);const e2={...e,devices:[...e.devices]};const t0=performance.now();const f=diagramFacts(e2);const ms=performance.now()-t0;
 assert.ok(ms<budget(150),`${ms} ms`);assert.ok(f.devices.some(d=>d.host?.mode==='dhcp'&&d.host.leased&&d.host.addr),'leased hosts');assert.ok(f.links.length>50);});

test('pings report the failure that decided the lost echo (cold ARP at a router), not a flood copy STP held back',()=>{
 const b=planScenario('dual-isp-campus').board,rt=createNetRuntime(),pc=b.devices.find(d=>d.name==='PC1')!;
 const r=rt.ping(b,pc.id,'8.8.8.8',{count:1});if(!r.ok){assert.match(r.reason??'',/ARP/);assert.doesNotMatch(r.reason??'',/STP/);}
 const r2=rt.ping(b,pc.id,'8.8.8.8',{count:1});assert.ok(r2.ok);assert.equal(r2.reason,undefined);});

test('SVIs carry up/down and VLAN existence: an SVI for a VLAN missing from the database is down with the reason and is not a gateway',()=>{
 const b=routingLab();const sw=b.devices.find(d=>d.name==='SW1')!;sw.net={...sw.net,svis:{...(sw.net?.svis??{}),'99':{ip:'10.0.99.2',mask:'255.255.255.0'}}} as never;
 const f=diagramFacts(b);const s=dev(f,'SW1').svis.find(x=>x.vlan===99)!;assert.equal(s.up,false);assert.equal(s.vlanExists,false);assert.match(s.why!,/VLAN 99 does not exist/);
 assert.ok(!f.vlanSubnets.some(v=>v.vlan===99));assert.equal(dev(f,'SW1').vlans.find(v=>v.vlan===99)?.exists,false);});

test('diagram inventory includes every board kind and uses model-aware symbols without relying on labels',()=>{
 const kinds=Object.keys(catalog) as (keyof typeof catalog)[];
 const extras:[Device['kind'],Device['modelKey'],string][]=[['workstation','precision-5680','laptop'],['workstation','g5-dome','camera'],['patch','hcm-1u','manager'],['patch','pon-splitter-1x32','splitter'],['power','pdu-0u-ap8868','pdu'],['power','orv3-bbu-shelf','battery']];
 const b={...blank(),devices:[...kinds.map((k,i)=>({...make(k,i),id:k,name:k})),...extras.map(([k,modelKey,icon],i)=>({...make(k,i),id:icon,name:`Renamed device ${i}`,modelKey}))]};
 const f=diagramFacts(b);assert.deepEqual(f.devices.map(d=>d.id),b.devices.map(d=>d.id));
 assert.equal(new Set(kinds.map(k=>dev(f,k).icon)).size,kinds.length);
 for(const [,,icon] of extras)assert.equal(f.devices.find(d=>d.id===icon)?.icon,icon);
 assert.ok(f.devices.filter(d=>d.tier==='facility').every(d=>!d.host&&d.roles.length===0&&d.ifaces.length===0));
 assert.equal(autoLayout(f).size,b.devices.length);
});

test('transparent patch path preserves the logical trunk and lists each real cord separately (even when it is open)',()=>{
 const mk=(kind:Device['kind'],id:string)=>({...make(kind,0),id,name:id});
 const s=mk('switch','switch'),p=mk('patch','panel'),r=mk('router','router'),pdu={...mk('power','pdu'),modelKey:'pdu-0u-ap8868' as const};
 s.optics={Fo1:'SR'};r.optics={Fo1:'SR'};s.portProfiles={Fo1:{mode:'trunk',allowed:[1]}};
 const b:Board={...blank(),devices:[s,p,r,pdu],cables:[
  {id:'jumper-a',a:{device:s.id,port:'Fo1'},b:{device:p.id,port:'Fo1'},type:'om4-lc-lc',media:'fiber'},
  {id:'jumper-b',a:{device:p.id,port:'Fo2'},b:{device:r.id,port:'Fo1'},type:'om4-lc-lc',media:'fiber'},
 ],serviceCables:[{id:'ac',a:{device:pdu.id,port:'Out1'},b:{device:s.id,port:'Pwr1'},type:'pwr-c13-c14',media:'power'}]};
 const f=diagramFacts(b);assert.equal(f.links.length,1);const trunk=link(f,'switch','router')[0];assert.equal(trunk.type,'trunk');assert.deepEqual(trunk.vlans,[1]);
 assert.deepEqual(trunk.cableIds,['jumper-a','jumper-b']);
 assert.deepEqual(f.physicalLinks.map(l=>[l.cableId,l.kind,l.a.device,l.b.device]),[['jumper-a','patch','switch','panel'],['jumper-b','patch','panel','router'],['ac','power','pdu','switch']]);
 const m=groupSimilar(buildModel(b),1);assert.deepEqual(m.links.filter(l=>l.cableId).map(l=>l.cableId),['jumper-a','jumper-b','ac']);
 assert.deepEqual(m.links.find(l=>l.type==='trunk')?.cableIds,['jumper-a','jumper-b']);
 assert.ok(m.links.filter(l=>l.cableId).every(l=>l.subnet===undefined&&l.vlan===undefined&&l.vlans===undefined&&l.channel===undefined));
 const open=diagramFacts({...b,cables:[b.cables[0]]});assert.equal(open.links.length,0);assert.equal(open.physicalLinks[0].cableId,'jumper-a');
});
