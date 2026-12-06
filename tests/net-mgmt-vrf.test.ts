/* Out-of-band management: mgmt0 (Mgmt0 jack) lives in the management VRF — reachable from the OOB network, invisible to the
   data-plane routing table and vice versa. */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createNetRuntime} from '../src/net/engine.ts';
import {buildCtx,mgmtIfName} from '../src/net/topology.ts';
import {newLab,place,cable,type Lab} from './scenario-net-kit.ts';
import type {Cable} from '../src/board.ts';

const dev=(L:Lab,id:string)=>L.b.devices.find(d=>d.id===id)!;
function lab():Lab{const L=newLab();place(L,'switch','S1','c9300-48p');place(L,'switch','OOB','c9300-48p');place(L,'workstation','JUMP','optiplex-7010t');place(L,'workstation','PC','optiplex-7010t');
 cable(L,'jump','Cu1','oob','Cu1');cable(L,'pc','Cu1','s1','Cu1');
 // mgmt0 is an RJ-45 jack on the faceplate; a plain copper patch lead into the OOB switch
 L.b={...L.b,cables:[...L.b.cables,{id:'oob-s1',a:{device:'s1',port:'Mgmt0'},b:{device:'oob',port:'Cu2'},media:'copper'} as Cable]};
 dev(L,'s1').portProfiles={Cu1:{mode:'access',vlan:10}};dev(L,'s1').net={ipRouting:true,vlans:{'10':'DATA'},svis:{'10':{ip:'10.0.10.1',mask:'255.255.255.0'}},mgmt:{ip:'192.168.99.11',mask:'255.255.255.0',gateway:'192.168.99.1'}} as never;
 dev(L,'jump').net={host:{mode:'static',ip:'192.168.99.50',mask:'255.255.255.0',gateway:'192.168.99.1'}} as never;
 dev(L,'pc').net={host:{mode:'static',ip:'10.0.10.10',mask:'255.255.255.0',gateway:'10.0.10.1'}} as never;return L;}

test('mgmt0 answers on the OOB network; its subnet is not in the global routing table; data hosts cannot reach it',()=>{
 const L=lab(),rt=createNetRuntime();assert.equal(mgmtIfName(dev(L,'s1')),'GigabitEthernet0/0');
 const i=buildCtx(L.b).ifs.get('s1')!.find(x=>x.vrf==='management')!;assert.ok(i&&i.up&&i.ip==='192.168.99.11');
assert.ok(rt.ping(L.b,'jump','192.168.99.11',{count:3}).ok,'OOB jump host reaches mgmt0');
 assert.ok(!rt.routes(L.b,'s1').some(r=>r.prefix==='192.168.99.0'),'not in the global table');
 assert.ok(rt.ping(L.b,'s1','192.168.99.50',{count:3,vrf:'management'}).ok,'ping vrf management works');
 assert.equal(rt.ping(L.b,'s1','192.168.99.50',{count:2}).ok,false,'global table has no route to the OOB network');
 assert.equal(rt.ping(L.b,'pc','192.168.99.11',{count:2}).ok,false,'the data plane cannot reach the management VRF');
 assert.ok(rt.ping(L.b,'pc','10.0.10.1',{count:2}).ok,'data plane unaffected');});
