/* SD-WAN path steering (v38): FortiOS-style members / performance SLAs / service rules and IOS policy routing with IP SLA
   track, deciding the egress of forwarded traffic in both the packet engine and the traffic model. */
import assert from 'node:assert/strict';
import {blank,make,type Board,type Device} from '../src/board.ts';
import {createNetRuntime} from '../src/net/engine.ts';
import {simulateTraffic,type Flow} from '../src/net/traffic.ts';
import type {NetConfig,Sdwan} from '../src/net/types.ts';

const M='255.255.255.0',P='255.255.255.252';
const R=(id:string,name:string,n:number,net:Partial<NetConfig>,model='c8300-2n2s-4t2x',kind:'router'|'firewall'='router'):Device=>({...make(kind,n),id,name,modelKey:model,net} as Device);
const host=(id:string,kind:'workstation'|'server',n:number,ip:string,gw:string):Device=>({...make(kind,n),id,name:id.toUpperCase(),net:{host:{mode:'static',ip,mask:M,gateway:gw}}} as Device);
const cab=(id:string,a:string,ap:string,z:string,zp:string)=>({id,a:{device:a,port:ap},b:{device:z,port:zp},media:'copper',type:'cat6-ethernet'} as never);
const SDWAN:Sdwan={enabled:true,vendor:'fortios',
 members:[{id:1,iface:'Cu2',gateway:'203.0.113.1',cost:0},{id:2,iface:'Cu3',gateway:'198.51.100.1',cost:10}],
 healthChecks:[{name:'HQ',server:['10.0.0.10'],protocol:'ping',members:[1,2],sla:[{id:1,latencyMs:100,jitterMs:30,lossPct:2}]}],
 rules:[{id:1,name:'VOICE',app:['voice'],mode:'sla',members:[1,2],healthCheck:'HQ',slaIds:[1]},
  {id:2,name:'PING',proto:'icmp',mode:'sla',members:[1,2],healthCheck:'HQ'},
  {id:3,name:'BULK',dst:['10.0.0.0/16'],mode:'load-balance',members:[1,2],healthCheck:'HQ'}]};
/** branch FortiGate with two ISPs to an HQ router; HQ returns via ISP-A, ISP-B as the floating backup */
function lab(sd:Sdwan|undefined=SDWAN,ispA:Partial<NetConfig['ifaces']>={}):Board{const b=blank();
 b.devices.push(R('fgt','BR-FGT',0,{ifaces:{Cu1:{ip:'10.11.1.1',mask:M},Cu2:{ip:'203.0.113.2',mask:P},Cu3:{ip:'198.51.100.2',mask:P}},routes:[{prefix:'10.0.0.0',mask:'255.255.0.0',nextHop:'203.0.113.1'},{prefix:'10.0.0.0',mask:'255.255.0.0',nextHop:'198.51.100.1',ad:10}],...(sd?{sdwan:sd}:{})},'fortigate-100f','firewall'),
  R('ia','ISP-A',1,{ifaces:{Cu1:{ip:'203.0.113.1',mask:P,...(ispA as Record<string,unknown>).Cu1 as object},Cu2:{ip:'192.0.2.1',mask:P}},routes:[{prefix:'10.0.0.0',mask:'255.255.0.0',nextHop:'192.0.2.2'},{prefix:'10.11.0.0',mask:'255.255.0.0',nextHop:'203.0.113.2'}]}),
  R('ib','ISP-B',2,{ifaces:{Cu1:{ip:'198.51.100.1',mask:P},Cu2:{ip:'192.0.2.5',mask:P}},routes:[{prefix:'10.0.0.0',mask:'255.255.0.0',nextHop:'192.0.2.6'},{prefix:'10.11.0.0',mask:'255.255.0.0',nextHop:'198.51.100.2'}]}),
  R('hq','HQ-RTR',3,{ifaces:{Cu1:{ip:'192.0.2.2',mask:P},Cu2:{ip:'192.0.2.6',mask:P},Cu3:{ip:'10.0.0.1',mask:M}},routes:[{prefix:'10.11.0.0',mask:'255.255.0.0',nextHop:'192.0.2.1'},{prefix:'10.11.0.0',mask:'255.255.0.0',nextHop:'192.0.2.5',ad:10}]}),
  host('pc','workstation',4,'10.11.1.10','10.11.1.1'),host('srv','server',5,'10.0.0.10','10.0.0.1'));
 b.cables.push(cab('l','pc','Cu1','fgt','Cu1'),cab('a','fgt','Cu2','ia','Cu1'),cab('b','fgt','Cu3','ib','Cu1'),cab('a2','ia','Cu2','hq','Cu1'),cab('b2','ib','Cu2','hq','Cu2'),cab('s','srv','Cu1','hq','Cu3'));return b;}
const voice:Flow={id:'v',src:'pc',dst:'srv',proto:'udp',dport:16384,rateMbps:0.1,app:'voice',dscp:46};
const via=(b:Board,f:Flow)=>simulateTraffic(b,[f]).flows[0].path.map(h=>h.device);

const b=lab(SDWAN,{Cu1:{impair:{latencyMs:90,jitterMs:25,lossPct:4}}});const p=createNetRuntime().ping(b,'pc','10.0.0.10',{count:2});
console.log(p.events.map(e=>e.device+' '+e.action+' '+e.summary.slice(0,90)+(e.reason?' :: '+e.reason:'')).join('\n'));
