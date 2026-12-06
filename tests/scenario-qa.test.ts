/* Browser-QA fixes: public DNS + DNS forwarding, single ARP loss on routed paths, advisor/doctor accuracy,
   DHCP defaults for phones/APs, OSPF transit on core pairs, MAC tables respect trunk allowed lists. */
import {test} from 'node:test';
import {newLab,place,cable,cli,sh,addr,ifn,assert} from './scenario-net-kit.ts';
import {planNetwork} from '../src/planner/index.ts';
import {defaultRequest} from '../src/planner/types.ts';
import {diagnose} from '../src/net/doctor.ts';
import {nextBestActions} from '../src/net/advisor.ts';
import {createNetRuntime,hostAddressOf,isHostDev,publicIpFor} from '../src/net/engine.ts';
import {make,blank} from '../src/board.ts';
import {runLiveCli,initialCli} from '../src/manage.ts';

const lease=(b:ReturnType<typeof blank>,rt:ReturnType<typeof createNetRuntime>)=>{for(const h of b.devices.filter(isHostDev))if(!hostAddressOf(h).ip){const r=rt.dhcpRenew(b,h.id);if(r.result.ok)b=r.board;}return b;};

test('public DNS out of the box: planner hosts resolve and browse www.google.com via their DHCP DNS (forwarded to 8.8.8.8)',()=>{
 for(const t of ['home','small-business','commercial','enterprise'] as const){const rt=createNetRuntime();const b=lease(planNetwork(defaultRequest(t)).board,rt);
  const pc=b.devices.find(d=>d.kind==='workstation'&&!/cam|guest/i.test(d.name))!;const dns=hostAddressOf(pc).dns!;
  const r=rt.request(b,pc.id,{app:'dns',target:dns,name:'www.google.com'});assert.equal(r.app.ok,true,`${t}: ${r.app.summary}`);assert.equal(r.app.details!.address,publicIpFor('www.google.com'));
  const w=rt.request(b,pc.id,{app:'http',target:'example.com'});assert.equal(w.app.ok,true,`${t}: ${w.app.summary}`);
  rt.ping(b,pc.id,publicIpFor('example.com'),{count:1});assert.ok(rt.ping(b,pc.id,publicIpFor('example.com')).ok,`${t}: public IP answers ICMP`);
  assert.match(rt.request(b,pc.id,{app:'dns',target:dns,name:'nothing.corp.lan'}).app.summary,/NXDOMAIN/,'internal names are not invented');}
});

test('home router with ip dns server + ip name-server forwards unknown names upstream (DNS proxy), CLI only',()=>{
 const L=newLab(),I=(d:string,s:string)=>ifn(L,d,s);place(L,'router','ISP','c8300-2n2s-4t2x');place(L,'router','GW','c8300-2n2s-4t2x');place(L,'workstation','PC','optiplex-7010t');
 cable(L,'gw','Cu1','isp','Cu1');cable(L,'pc','Cu1','gw','Cu2');
 cli(L,'isp',['configure terminal','hostname ISP',`interface ${I('isp','Cu1')}`,'ip address 203.0.113.1 255.255.255.252','no shutdown','interface Loopback0','ip address 8.8.8.8 255.255.255.255','end']);
 cli(L,'gw',['configure terminal',`interface ${I('gw','Cu1')}`,'ip address 203.0.113.2 255.255.255.252','ip nat outside','no shutdown',`interface ${I('gw','Cu2')}`,'ip address 192.168.1.1 255.255.255.0','ip nat inside','no shutdown','exit',
  'ip route 0.0.0.0 0.0.0.0 203.0.113.1','access-list 1 permit 192.168.1.0 0.0.0.255',`ip nat inside source list 1 interface ${I('gw','Cu1')} overload`,'ip dhcp pool LAN','network 192.168.1.0 255.255.255.0','default-router 192.168.1.1','dns-server 192.168.1.1','exit','ip dns server','ip host nas.home.lan 192.168.1.50','end']);
 sh(L,'pc','ipconfig /renew');assert.match(sh(L,'pc','nslookup nas.home.lan').out,/192\.168\.1\.50/);
 assert.doesNotMatch(sh(L,'pc','nslookup www.wikipedia.org').out,/151\.101\./,'no upstream configured yet');
 cli(L,'gw',['configure terminal','ip name-server 8.8.8.8','end']);
 assert.match(sh(L,'pc','nslookup www.wikipedia.org').out,new RegExp(publicIpFor('www.wikipedia.org').replace(/\./g,'\\.')));
 assert.match(sh(L,'pc','curl http://www.wikipedia.org').out,/www\.wikipedia\.org/);
});

test('only the first echo is lost to ARP across a multi-router path ("Request timed out." once)',()=>{
 const rt=createNetRuntime();const b=lease(planNetwork(defaultRequest('commercial')).board,rt);const guest=b.devices.find(d=>/guest/i.test(d.name))!;
 const p=rt.ping(b,guest.id,'8.8.8.8');assert.equal(p.replies!.filter(r=>r.type==='echo-reply').length,3,p.output.join('\n'));
});

test('advisor and doctor accuracy: no access-mode advice for AP trunks, no web-server advice when HTTP is served, LACP uplinks are redundant, tips do not lower the score',()=>{
 for(const t of ['home','small-business','commercial','enterprise'] as const){const b=planNetwork(defaultRequest(t)).board;
  const adv=nextBestActions(b,{limit:80});assert.ok(!adv.some(a=>/an access port/.test(a.title)&&b.devices.find(d=>d.id===a.target.device)?.portProfiles?.[a.target.port??'']?.mode==='trunk'),`${t}: never turn a designed trunk into an access port`);
  assert.ok(!adv.some(a=>a.id.startsWith('svc:http')),`${t}: servers already answer HTTP`);
  const d=diagnose(b);if(d.findings.every(f=>f.severity==='tip'))assert.equal(d.score,100,`${t}: tips alone keep 100`);}
 const b=blank(),sw=make('switch',0),up=make('switch',1),pc=make('workstation',2);sw.id='acc';up.id='dist';pc.id='pc';b.devices.push(sw,up,pc);
 const w=(a:string,p:string,z:string,q:string,id:string)=>b.cables.push({id,a:{device:a,port:p},b:{device:z,port:q},media:'copper',type:'cat6-ethernet'});
 w('pc','Cu1','acc','Cu1','c1');w('acc','Cu3','dist','Cu3','c2');w('acc','Cu4','dist','Cu4','c3');
 for(const d of [sw,up])d.net={ifaces:{Cu3:{channelGroup:{id:1,mode:'active'}},Cu4:{channelGroup:{id:1,mode:'active'}}}};
 assert.ok(!diagnose(b).findings.some(f=>f.id==='design:single-uplink:acc'),'2-link LACP bundle is a redundant uplink');
 // phones and APs ship as DHCP clients
 assert.equal(make('phone',3).net?.host?.mode,'dhcp');assert.equal(make('ap',4).net?.host?.mode,'dhcp');
});

test('core pair peers over a transit VLAN, never over the management SVI; MAC tables respect trunk allowed lists',()=>{
 const b=planNetwork(defaultRequest('commercial')).board,rt=createNetRuntime();const core=b.devices.find(d=>/^CORE-1$/i.test(d.name))!;
 const nb=rt.ospfNeighbors(b,core.id);assert.ok(nb.length>0&&!nb.some(n=>/^Vlan(99|10|20|30|40)$/.test(n.iface)),JSON.stringify(nb));assert.ok(nb.some(n=>n.iface==='Vlan900'));
 const e=lease(planNetwork(defaultRequest('enterprise')).board,rt);
 for(const s of e.devices.filter(d=>d.kind==='switch'&&/ACC/.test(d.name))){const out=runLiveCli(e,s.id,initialCli,'show mac address-table',rt).output;
  for(const line of out.split('\n')){const m=line.match(/^\s*(\d+)\s+\S+\s+\S+\s+(\S+)$/);if(!m)continue;const v=Number(m[1]);if(v===1)continue;
   const port=Object.entries(s.portProfiles??{}).find(([p])=>line.trim().endsWith(' '+p))?.[1];void port;
   const carried=Object.values(s.portProfiles??{}).some(pr=>pr.mode==='access'?pr.vlan===v:pr.allowed.includes(v));assert.ok(carried,`${s.name}: VLAN ${v} MAC on a switch that does not carry VLAN ${v}: ${line}`);}}
});
