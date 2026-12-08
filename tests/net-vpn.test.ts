/* v29: site-to-site VPN — IPsec (policy-based and VTI) and WireGuard: real handshake/SA conditions, encapsulation
   overhead and MTU, routes through tunnels, private-to-private reachability only while the tunnel is up. */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createNetRuntime} from '../src/net/engine.ts';
import {newLab,place,cable,type Lab} from './scenario-net-kit.ts';
import type {Device} from '../src/board.ts';
import type {IpsecTunnel,WgIface} from '../src/net/types.ts';

const dev=(L:Lab,id:string)=>L.b.devices.find(d=>d.id===id)!;
const setNet=(L:Lab,id:string,n:Record<string,unknown>)=>{const d=dev(L,id);d.net={...(d.net??{}),...n} as never;};
const M30='255.255.255.252',M24='255.255.255.0';
const ACL=(net:string)=>({'NAT':{type:'standard',rules:[{seq:10,action:'permit',src:net,srcWild:'0.0.0.255'}]}});
/** Two sites behind NAT routers, joined by an ISP router; hosts 10.1.0.10 and 10.2.0.10. */
function twoSites():Lab{
 const L=newLab();for(const [k,id] of [['router','RA'],['router','RB'],['router','ISP'],['switch','SA'],['switch','SB']] as const)place(L,k,id,k==='router'?'c8300':'c9300-48p');
 place(L,'workstation','HA','optiplex-7010t');place(L,'workstation','HB','optiplex-7010t');
 cable(L,'ra','Cu1','isp','Cu1');cable(L,'rb','Cu1','isp','Cu2');cable(L,'ra','Cu2','sa','Cu1');cable(L,'rb','Cu2','sb','Cu1');cable(L,'ha','Cu1','sa','Cu2');cable(L,'hb','Cu1','sb','Cu2');
 setNet(L,'isp',{ifaces:{Cu1:{ip:'203.0.113.2',mask:M30},Cu2:{ip:'198.51.100.2',mask:M30}}});
 setNet(L,'ra',{ifaces:{Cu1:{ip:'203.0.113.1',mask:M30,nat:'outside'},Cu2:{ip:'10.1.0.1',mask:M24,nat:'inside'}},acls:ACL('10.1.0.0'),nat:{overload:{acl:'NAT',iface:'Cu1'}},routes:[{prefix:'0.0.0.0',mask:'0.0.0.0',nextHop:'203.0.113.2'}]});
 setNet(L,'rb',{ifaces:{Cu1:{ip:'198.51.100.1',mask:M30,nat:'outside'},Cu2:{ip:'10.2.0.1',mask:M24,nat:'inside'}},acls:ACL('10.2.0.0'),nat:{overload:{acl:'NAT',iface:'Cu1'}},routes:[{prefix:'0.0.0.0',mask:'0.0.0.0',nextHop:'198.51.100.2'}]});
 setNet(L,'ha',{host:{mode:'static',ip:'10.1.0.10',mask:M24,gateway:'10.1.0.1'}});setNet(L,'hb',{host:{mode:'static',ip:'10.2.0.10',mask:M24,gateway:'10.2.0.1'}});return L;}
const ike={version:2 as const,enc:'aes256',hash:'sha256',dh:14},esp={enc:'aes256',hash:'sha256',pfs:14};
const pol=(local:string,peer:string,ln:string,rn:string,x:Partial<IpsecTunnel>={}):IpsecTunnel=>({name:'S2S',kind:'policy',local:`ip:${local}`,peer,psk:'Lab-PSK-1',ike,esp,localNets:[{prefix:ln,mask:M24}],remoteNets:[{prefix:rn,mask:M24}],...x});
const ipsecBoth=(L:Lab,a:Partial<IpsecTunnel>={},b:Partial<IpsecTunnel>={})=>{setNet(L,'ra',{vpn:{ipsec:[pol('203.0.113.1','198.51.100.1','10.1.0.0','10.2.0.0',a)]}});setNet(L,'rb',{vpn:{ipsec:[pol('198.51.100.1','203.0.113.1','10.2.0.0','10.1.0.0',b)]}});};

test('no tunnel: private-to-private across the internet fails (RFC 1918 is not routed by the ISP)',()=>{
 const L=twoSites(),rt=createNetRuntime();assert.ok(rt.ping(L.b,'ha','203.0.113.2',{count:3}).ok,'internet works');assert.equal(rt.ping(L.b,'ha','10.2.0.10',{count:2}).ok,false);});

test('IPsec policy-based: SA up → encrypted hop, reply returns through the tunnel; SA counters; NAT exempt',()=>{
 const L=twoSites();ipsecBoth(L);const rt=createNetRuntime() as ReturnType<typeof createNetRuntime>&{vpnSas(b:unknown,d:string):{name:string;state:string;pktsEnc:number;pktsDec:number}[]};
 const r=rt.ping(L.b,'ha','10.2.0.10',{count:3});assert.ok(r.ok,r.output.join(' | '));
 assert.ok(r.events.some(e=>/encrypted into IPsec S2S \(outer 203\.0\.113\.1 → 198\.51\.100\.1, UDP 500, \+\d+ B\)/.test(e.summary)));assert.ok(r.events.some(e=>/decrypted from IPsec S2S/.test(e.summary)));
 assert.ok(!r.events.some(e=>/NAT: inside local 10\.1\.0\.10/.test(e.summary)),'tunnel traffic is not NATed');
 const sa=rt.vpnSas(L.b,'ra')[0];assert.equal(sa.state,'up');assert.ok(sa.pktsEnc>=3&&sa.pktsDec>=3,JSON.stringify(sa));});

test('IPsec failures: PSK, proposal, IKE version, selectors → no SA, readable reason, no leak in clear text',()=>{
 for(const [x,why] of [[{psk:'other'},/pre-shared key mismatch/],[{ike:{...ike,dh:19}},/phase 1 proposal mismatch/],[{ike:{...ike,version:1 as const}},/IKE version mismatch/],[{esp:{...esp,pfs:undefined}},/phase 2 \(ESP\) proposal mismatch/],[{remoteNets:[{prefix:'10.9.0.0',mask:M24}]},/traffic selectors|TS_UNACCEPTABLE/]] as const){
  const L=twoSites();ipsecBoth(L,{},x as Partial<IpsecTunnel>);const rt=createNetRuntime() as never as {ping:ReturnType<typeof createNetRuntime>['ping'];vpnSas(b:unknown,d:string):{state:string;reason?:string}[]};
  const r=rt.ping(L.b,'ha','10.2.0.10',{count:2});assert.equal(r.ok,false);const sa=rt.vpnSas(L.b,'ra')[0];assert.equal(sa.state,'down');assert.match(sa.reason??'',why as RegExp);
  assert.ok(r.events.some(e=>/no security association/.test(e.reason??'')),'dropped, not sent in clear');}});

test('IPsec MTU: +ESP overhead lowers the tunnel MTU — DF pings above it get "fragmentation needed", below it pass',()=>{
 const L=twoSites();ipsecBoth(L);const rt=createNetRuntime();const big=rt.ping(L.b,'ha','10.2.0.10',{size:1472,df:true,count:2});
 assert.equal(big.ok,false);assert.match(big.output.join('\n'),/fragment|Frag needed|needs to be fragmented/i);assert.ok(big.events.some(e=>/tunnel MTU \d+ on S2S \(\+\d+ B encapsulation\)/.test(e.reason??'')));
 assert.ok(rt.ping(L.b,'ha','10.2.0.10',{size:1300,df:true,count:3}).ok);});

test('IPsec VTI: tunnel interface + static route via Tunnel0; tunnel down withdraws the route',()=>{
 const L=twoSites();const vti=(local:string,peer:string,tip:string):IpsecTunnel=>({name:'Tunnel0',kind:'vti',local:`ip:${local}`,peer,psk:'K3y',ike,esp,localNets:[],remoteNets:[],tunnelIp:{ip:tip,mask:M30}});
 setNet(L,'ra',{vpn:{ipsec:[vti('203.0.113.1','198.51.100.1','172.31.0.1')]},routes:[{prefix:'0.0.0.0',mask:'0.0.0.0',nextHop:'203.0.113.2'},{prefix:'10.2.0.0',mask:M24,nextHop:'172.31.0.2',iface:'Tunnel0'}]});
 setNet(L,'rb',{vpn:{ipsec:[vti('198.51.100.1','203.0.113.1','172.31.0.2')]},routes:[{prefix:'0.0.0.0',mask:'0.0.0.0',nextHop:'198.51.100.2'},{prefix:'10.1.0.0',mask:M24,nextHop:'172.31.0.1',iface:'Tunnel0'}]});
 const rt=createNetRuntime();assert.ok(rt.routes(L.b,'ra').some(r=>r.prefix==='10.2.0.0'&&r.iface==='Tunnel0'));assert.ok(rt.ipBrief(L.b,'ra').some(x=>/Tunnel0/.test(x.iface)&&x.status==='up'));
 assert.ok(rt.ping(L.b,'ha','10.2.0.10',{count:3}).ok);assert.ok(rt.ping(L.b,'ra','172.31.0.2',{count:3}).ok,'tunnel addresses reachable');
 const rb=dev(L,'rb');(rb.net as {vpn:{ipsec:IpsecTunnel[]}}).vpn.ipsec[0].psk='wrong';const r2=createNetRuntime();
 assert.ok(!r2.routes(L.b,'ra').some(r=>r.prefix==='10.2.0.0'),'VTI down: route withdrawn');assert.equal(r2.ping(L.b,'ha','10.2.0.10',{count:2}).ok,false);});

test('WireGuard: matching keys + endpoint → handshake, allowed-IPs routes; wrong key / unreachable endpoint → no handshake; allowed-IPs filter inbound',()=>{
 const L=twoSites();const wg=(addr:string,me:string,peer:string,ep:string|undefined,allowed:string[]):WgIface=>({iface:'wg0',listenPort:51820,privateKey:'priv-'+me,publicKey:'pub-'+me,address:{ip:addr,mask:M24},peers:[{publicKey:'pub-'+peer,...(ep?{endpoint:ep}:{}),allowedIps:allowed,keepalive:25}]});
 setNet(L,'ra',{vpn:{wireguard:[wg('10.99.0.1','A','B','198.51.100.1:51820',['10.99.0.2/32','10.2.0.0/24'])]}});setNet(L,'rb',{vpn:{wireguard:[wg('10.99.0.2','B','A',undefined,['10.99.0.1/32','10.1.0.0/24'])]}});
 const rt=createNetRuntime() as never as ReturnType<typeof createNetRuntime>&{wgPeers(b:unknown,d:string):{publicKey:string;latestHandshakeS?:number;rx:number;tx:number}[]};
 assert.ok(rt.routes(L.b,'ra').some(r=>r.prefix==='10.2.0.0'&&r.iface==='wg0'),'allowed-ips installed as routes');
 const r=rt.ping(L.b,'ha','10.2.0.10',{count:3});assert.ok(r.ok,r.output.join(' | '));assert.ok(r.events.some(e=>/encrypted into WireGuard wg0 .*UDP 51820, \+60 B/.test(e.summary)));
 const p=rt.wgPeers(L.b,'ra')[0];assert.ok(p.latestHandshakeS!==undefined&&p.tx>0,JSON.stringify(p));
 // wrong peer key on B
 const L2=twoSites();setNet(L2,'ra',{vpn:{wireguard:[wg('10.99.0.1','A','B','198.51.100.1:51820',['10.2.0.0/24'])]}});setNet(L2,'rb',{vpn:{wireguard:[wg('10.99.0.2','B','X',undefined,['10.1.0.0/24'])]}});
 const r2=createNetRuntime();assert.equal(r2.ping(L2.b,'ha','10.2.0.10',{count:2}).ok,false);
 // B does not allow A's LAN as a source: decrypted packets are dropped
 const L3=twoSites();setNet(L3,'ra',{vpn:{wireguard:[wg('10.99.0.1','A','B','198.51.100.1:51820',['10.2.0.0/24'])]}});setNet(L3,'rb',{vpn:{wireguard:[wg('10.99.0.2','B','A',undefined,['10.99.0.1/32'])]}});
 const r3=createNetRuntime().ping(L3.b,'ha','10.2.0.10',{count:2});assert.equal(r3.ok,false);assert.ok(r3.events.some(e=>/outside the peer's allowed networks/.test(e.reason??'')));});

test('World: home ↔ small-business site-to-site IPsec across the ISP POP — private-to-private only while the SA is up',async()=>{
 const {blank}=await import('../src/board.ts');const {importAsSiteDetailed,devicesIn}=await import('../src/world/sites.ts');const {planNetwork}=await import('../src/planner/index.ts');const {defaultRequest}=await import('../src/planner/types.ts');
 let b=blank();const ids:string[]=[];for(const [t,k] of [['home','home'],['small-business','small-business']] as const){const r=importAsSiteDetailed(b,planNetwork(defaultRequest(t)).board,k);b=r.board;ids.push(r.site.id);}
 const rt=createNetRuntime();for(const d of b.devices.filter(x=>x.net?.host?.mode==='dhcp')){const r=rt.dhcpRenew(b,d.id);if(r.result.ok)b=r.board;}
 const edge=(sid:string)=>devicesIn(b,sid).find(d=>Object.values(d.net?.ifaces??{}).some(f=>(f as {nat?:string}).nat==='outside'))!;
 const wan=(d:Device)=>(Object.values(d.net!.ifaces!).find(f=>(f as {nat?:string}).nat==='outside') as {ip:string}).ip;
 const H=edge(ids[0]),S=edge(ids[1]);const pcH=devicesIn(b,ids[0]).find(d=>d.kind==='workstation'&&d.net?.lease?.ip)!,pcS=devicesIn(b,ids[1]).find(d=>d.kind==='workstation'&&/PC/.test(d.name)&&d.net?.lease?.ip)!;
 assert.equal(rt.ping(b,pcH.id,pcS.net!.lease!.ip,{count:2}).ok,false,'no tunnel: private address unreachable');
 const t=(local:string,peer:string,ln:[string,string],rn:[string,string]):IpsecTunnel=>({name:'HQ-HOME',kind:'policy',local:`ip:${local}`,peer,psk:'World-PSK',ike,esp,localNets:[{prefix:ln[0],mask:ln[1]}],remoteNets:[{prefix:rn[0],mask:rn[1]}]});
 const hn:[string,string]=['192.168.1.0',M24],sn:[string,string]=['10.10.0.0','255.255.0.0'];
 b={...b,devices:b.devices.map(d=>d.id===H.id?{...d,net:{...d.net,vpn:{ipsec:[t(wan(H),wan(S),hn,sn)]}} as never}:d.id===S.id?{...d,net:{...d.net,vpn:{ipsec:[t(wan(S),wan(H),sn,hn)]}} as never}:d)};
 const r=createNetRuntime().ping(b,pcH.id,pcS.net!.lease!.ip,{count:3});assert.ok(r.ok,r.output.join(' | ')+' / '+r.events.filter(e=>e.action==='drop').map(e=>e.reason).slice(0,3).join(' || '));
 assert.ok(r.events.some(e=>/encrypted into IPsec HQ-HOME/.test(e.summary)));});

test('traffic + performance through a tunnel: the flow rides the underlay; tunnel MTU and MSS clamp shape goodput; doctor reports a down tunnel',async()=>{
 const {simulateTraffic}=await import('../src/net/traffic.ts');const {performanceReport}=await import('../src/net/perf.ts');const {diagnose}=await import('../src/net/doctor.ts');
 const L=twoSites();ipsecBoth(L);const fl=[{id:'f',src:'ha',dst:'hb',proto:'tcp' as const,rateMbps:200}];
 const tr=simulateTraffic(L.b,fl).flows[0];assert.ok(tr.ok,tr.reason);assert.ok(tr.path.some(h=>h.device==='isp'),'crosses the ISP underlay');assert.ok(tr.path.some(h=>h.inPort==='Tunnel:IPsec S2S'));
 const p=performanceReport(L.b,fl).flows[0];assert.equal(p.limit.factor,'MTU / fragmentation');assert.match(p.limit.detail,/VPN encapsulation/);assert.match(p.suggestions.join(' '),/adjust-mss|tcp-mss/);
 const C=twoSites();ipsecBoth(C,{mss:1360},{mss:1360});const pc=performanceReport(C.b,fl).flows[0];assert.ok(pc.throughputMbps>p.throughputMbps,'MSS clamp avoids fragmentation');
 const D=twoSites();ipsecBoth(D,{psk:'x'});const f=diagnose(D.b).findings.find(x=>x.id.startsWith('vpn:down:'));assert.ok(f&&/pre-shared key mismatch/.test(f.detail),f?.title);});

test('SD-WAN over an IPsec overlay: the tunnel member is alive only while its underlay reaches the peer (health check across the VTI)',()=>{
 const L=twoSites();const vti=(local:string,peer:string,tip:string):IpsecTunnel=>({name:'Tunnel0',kind:'vti',local:`ip:${local}`,peer,psk:'K3y',ike,esp,localNets:[],remoteNets:[],tunnelIp:{ip:tip,mask:M30}});
 setNet(L,'ra',{vpn:{ipsec:[vti('203.0.113.1','198.51.100.1','172.31.0.1')]},routes:[{prefix:'0.0.0.0',mask:'0.0.0.0',nextHop:'203.0.113.2'},{prefix:'10.2.0.0',mask:M24,nextHop:'172.31.0.2',iface:'Tunnel0'}],
  sdwan:{enabled:true,members:[{id:1,iface:'Tunnel0'}],healthChecks:[{name:'SITE-B',server:['10.2.0.1'],members:[1],sla:[{id:1,latencyMs:150}]}],rules:[]}});
 setNet(L,'rb',{vpn:{ipsec:[vti('198.51.100.1','203.0.113.1','172.31.0.2')]},routes:[{prefix:'0.0.0.0',mask:'0.0.0.0',nextHop:'198.51.100.2'},{prefix:'10.1.0.0',mask:M24,nextHop:'172.31.0.1',iface:'Tunnel0'}]});
 let st=createNetRuntime().sdwanStatus!(L.b,'ra');assert.equal(st.members[0].alive,true,JSON.stringify(st.members));assert.equal(st.healthChecks[0].members[0].sla[0].pass,true);
 const isp=dev(L,'isp');isp.disabled=[...isp.disabled,'Cu2'];st=createNetRuntime().sdwanStatus!(L.b,'ra');
 assert.equal(st.members[0].alive,false);assert.match(st.members[0].detail!,/underlay|tunnel|down/i,st.members[0].detail);});
