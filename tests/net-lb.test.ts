/* Server load balancing (v38): FortiGate virtual server (VIP type server-load-balance) — methods, health monitors, session
   pinning with replies translated back to the VIP, standby servers. */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {blank,make,type Board,type Device} from '../src/board.ts';
import {createNetRuntime} from '../src/net/engine.ts';
import type {LoadBalancer,NetConfig} from '../src/net/types.ts';

const M='255.255.255.0';
const host=(id:string,kind:'workstation'|'server',n:number,ip:string,gw:string,extra:Partial<NetConfig>={}):Device=>({...make(kind,n),id,name:id.toUpperCase(),net:{host:{mode:'static',ip,mask:M,gateway:gw},...extra}} as Device);
const cab=(id:string,a:string,ap:string,z:string,zp:string)=>({id,a:{device:a,port:ap},b:{device:z,port:zp},media:'copper',type:'cat6-ethernet'} as never);
const WEB:LoadBalancer={name:'WEB',vip:'203.0.113.10',proto:'tcp',port:80,method:'round-robin',servers:[{ip:'10.10.10.11'},{ip:'10.10.10.12'}],monitor:{name:'HTTP-HC',type:'http',port:80,path:'/'}};
function lab(lb:LoadBalancer=WEB,web1:Partial<NetConfig>={services:{http:{enabled:true}}} as never):Board{const b=blank();
 b.devices.push({...make('firewall',0),id:'fgt',name:'EDGE-FGT',modelKey:'fortigate-100f',net:{ifaces:{Cu1:{ip:'203.0.113.2',mask:M},Cu2:{ip:'10.10.10.1',mask:M}},routes:[{prefix:'0.0.0.0',mask:'0.0.0.0',nextHop:'203.0.113.1'}],nat:{loadBalancers:[lb]}}} as Device,
  {...make('router',1),id:'isp',name:'ISP',modelKey:'c8300-2n2s-4t2x',net:{ifaces:{Cu1:{ip:'203.0.113.1',mask:M},Cu2:{ip:'198.51.100.1',mask:M}}}} as Device,{...make('switch',2),id:'sw',name:'DMZ-SW'} as Device,
  host('c1','workstation',3,'198.51.100.10','198.51.100.1'),host('c2','workstation',4,'198.51.100.11','198.51.100.1'),{...make('switch',7),id:'isw',name:'NET-SW'} as Device,
  host('w1','server',5,'10.10.10.11','10.10.10.1',web1),host('w2','server',6,'10.10.10.12','10.10.10.1',{services:{http:{enabled:true}}} as never));
 b.cables.push(cab('1','fgt','Cu1','isp','Cu1'),cab('2','fgt','Cu2','sw','Cu1'),cab('3','w1','Cu1','sw','Cu2'),cab('4','w2','Cu1','sw','Cu3'),cab('5','isp','Cu2','isw','Cu1'),cab('6','c1','Cu1','isw','Cu2'),cab('7','c2','Cu1','isw','Cu3'));return b;}
const served=(r:{events:{summary:string}[]})=>r.events.map(e=>e.summary.match(/virtual server WEB: \S+ → (\S+):/)?.[1]).find(Boolean);

test('virtual server: round-robin spreads connections to VIP:80 over the real servers; replies come back from the VIP',()=>{
 const b=lab(),rt=createNetRuntime();const seen:string[]=[];
 for(const c of ['c1','c2','c1','c2']){const r=rt.request(b,c,{app:'http',target:'203.0.113.10'});assert.ok(r.app.ok,r.output.join(' | '));seen.push(served(r)!);
  assert.ok(r.events.some(e=>/NAT|translat/i.test(e.summary)&&/10\.10\.10\.1[12]:80 → 203\.0\.113\.10:80|203\.0\.113\.10:80/.test(e.summary)),'reply source translated back to the VIP');}
 assert.deepEqual(seen,['10.10.10.11','10.10.10.12','10.10.10.11','10.10.10.12']);
 const st=rt.lbStatus!(b,'fgt')[0];assert.deepEqual(st.servers.map(s=>s.up),[true,true]);});

test('health monitor: a server whose web service is down is skipped (HTTP monitor); all down → the VIP refuses with the reason; standby takes over',()=>{
 const b=lab(WEB,{services:{http:{enabled:false}}} as never),rt=createNetRuntime();const st=rt.lbStatus!(b,'fgt')[0];assert.equal(st.servers[0].up,false);assert.match(st.servers[0].why,/refuses the connection \(no HTTP service\)/);
 for(const c of ['c1','c2','c1'])assert.equal(served(rt.request(b,c,{app:'http',target:'203.0.113.10'})),'10.10.10.12');
 const dead={...b,cables:b.cables.filter(x=>(x as {id:string}).id!=='4')};const r=createNetRuntime().request(dead,'c1',{app:'http',target:'203.0.113.10'});assert.equal(r.app.ok,false);
 assert.ok(r.events.some(e=>/no healthy real server/.test(e.reason??'')),r.output.join(' | '));
 const sb=lab({...WEB,servers:[{ip:'10.10.10.11'},{ip:'10.10.10.12',status:'standby'}]},{services:{http:{enabled:false}}} as never);assert.equal(served(createNetRuntime().request(sb,'c1',{app:'http',target:'203.0.113.10'})),'10.10.10.12','standby used when every active server fails');
 const ping=lab({...WEB,monitor:{type:'ping'}},{services:{http:{enabled:false}}} as never);assert.equal(createNetRuntime().lbStatus!(ping,'fgt')[0].servers[0].up,true,'a ping monitor cannot see a dead service');});

test('methods: source-ip pins a client; weighted follows the weights; first-alive uses the first healthy server',()=>{
 const rt=createNetRuntime();const b=lab({...WEB,method:'source-ip'});const a=[0,1,2].map(()=>served(rt.request(b,'c1',{app:'http',target:'203.0.113.10'})));assert.equal(new Set(a).size,1);
 const w=lab({...WEB,method:'weighted',servers:[{ip:'10.10.10.11',weight:3},{ip:'10.10.10.12',weight:1}]}),r2=createNetRuntime();
 const ws=[0,1,2,3,4,5,6,7].map(i=>served(r2.request(w,i%2?'c1':'c2',{app:'http',target:'203.0.113.10'})));assert.equal(ws.filter(x=>x==='10.10.10.11').length,6);
 const f=lab({...WEB,method:'first-alive'});assert.equal(served(createNetRuntime().request(f,'c2',{app:'http',target:'203.0.113.10'})),'10.10.10.11');});

test('traffic model: flows to the VIP reach real servers (stable per flow, weights and health respected), shown on the path',async()=>{
 const {simulateTraffic}=await import('../src/net/traffic.ts');const fl=(n:number)=>Array.from({length:n},(_,i)=>({id:'f'+i,src:i%2?'c1':'c2',dst:'203.0.113.10',proto:'tcp' as const,dport:80,rateMbps:5}));
 const r=simulateTraffic(lab(),fl(10));assert.ok(r.flows.every(f=>f.ok),r.flows.map(f=>f.reason).join('|'));const to=r.flows.map(f=>f.path.at(-1)!.device);assert.ok(to.includes('w1')&&to.includes('w2'),to.join(','));
 assert.ok(r.flows[0].path.some(h=>/virtual server WEB: 203\.0\.113\.10:80 → 10\.10\.10\.1[12]:80/.test(h.steer??'')));
 const down=simulateTraffic(lab(WEB,{services:{http:{enabled:false}}} as never),fl(6));assert.ok(down.flows.every(f=>f.path.at(-1)!.device==='w2'));});

test('stateful zones: the DNAT\'d (VIP / load-balanced) connection opens a session, so the server\'s SYN-ACK into a stateful DMZ zone passes; a VIP extip that is not the interface address answers ARP',()=>{
 const dmz={'ZONE-dmz':{type:'extended',stateful:true,rules:[{seq:10,action:'deny',src:'any',dst:'any'}]}};
 const b=lab();const f=b.devices.find(d=>d.id==='fgt')!;f.net={...f.net,acls:dmz as never};f.net.ifaces!.Cu2={...f.net.ifaces!.Cu2,aclIn:'ZONE-dmz'} as never;
 const r=createNetRuntime().request(b,'c1',{app:'http',target:'203.0.113.10'});assert.ok(r.app.ok,r.output.join(' | '));
 // a server-initiated connection is still denied by the zone (no session)
 assert.equal(createNetRuntime().request(b,'w1',{app:'http',target:'198.51.100.10'}).app.ok,false);
 // port-forward VIP on a secondary public address
 const pf=lab();const g=pf.devices.find(d=>d.id==='fgt')!;g.net={...g.net,nat:{forwards:[{proto:'tcp',outsidePort:80,inside:'10.10.10.12',insidePort:80,outside:'203.0.113.20'}]}};
 g.net.ifaces!.Cu1={...g.net.ifaces!.Cu1,nat:'outside'} as never;g.net.ifaces!.Cu2={...g.net.ifaces!.Cu2,nat:'inside'} as never;
 const p=createNetRuntime().request(pf,'c2',{app:'http',target:'203.0.113.20'});assert.ok(p.app.ok,p.output.join(' | '));assert.ok(p.events.some(e=>/ARP reply: 203\.0\.113\.20 is at/.test(e.summary)));});
