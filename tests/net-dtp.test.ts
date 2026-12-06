/* DTP is resolved by the engine itself (src/net/dtp.ts): dynamic desirable/auto ports negotiate trunk vs access from the neighbour. */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildCtx} from '../src/net/topology.ts';
import {createNetRuntime} from '../src/net/engine.ts';
import {newLab,place,cable,type Lab} from './scenario-net-kit.ts';

const dev=(L:Lab,id:string)=>L.b.devices.find(d=>d.id===id)!;
function lab(a:Record<string,unknown>,b:Record<string,unknown>,bTrunk=false):Lab{const L=newLab();place(L,'switch','S1','c9300-48p');place(L,'switch','S2','c9300-48p');place(L,'workstation','P1','optiplex-7010t');place(L,'workstation','P2','optiplex-7010t');
 cable(L,'s1','Cu1','s2','Cu1');cable(L,'p1','Cu1','s1','Cu2');cable(L,'p2','Cu1','s2','Cu2');
 dev(L,'s1').portProfiles={Cu2:{mode:'access',vlan:20}};dev(L,'s1').net={vlans:{'20':'V20'},ifaces:{Cu1:a}} as never;
 dev(L,'s2').portProfiles={Cu2:{mode:'access',vlan:20},...(bTrunk?{Cu1:{mode:'trunk',allowed:[1,20]}}:{})};dev(L,'s2').net={vlans:{'20':'V20'},ifaces:{Cu1:b}} as never;
 dev(L,'p1').net={host:{mode:'static',ip:'10.20.0.1',mask:'255.255.255.0'}} as never;dev(L,'p2').net={host:{mode:'static',ip:'10.20.0.2',mask:'255.255.255.0'}} as never;return L;}
const mode=(L:Lab,id:string)=>buildCtx(L.b).b.devices.find(d=>d.id===id)!.portProfiles?.Cu1?.mode;

test('DTP: desirable+auto → trunk (VLAN 20 crosses); auto+auto → access (VLAN 20 stranded); nonegotiate trunk ↔ desirable → no trunk',()=>{
 const t=lab({dtp:'desirable'},{dtp:'auto'});assert.equal(mode(t,'s1'),'trunk');assert.equal(mode(t,'s2'),'trunk');assert.ok(createNetRuntime().ping(t.b,'p1','10.20.0.2',{count:2}).ok);
 const a=lab({dtp:'auto'},{dtp:'auto'});assert.equal(mode(a,'s1'),'access');assert.equal(createNetRuntime().ping(a.b,'p1','10.20.0.2',{count:2}).ok,false);
 const n=lab({dtp:'desirable'},{nonegotiate:true},true);assert.equal(mode(n,'s1'),'access','a nonegotiate trunk sends no DTP');
 assert.equal(dev(t,'s1').portProfiles?.Cu1,undefined,'the stored board is untouched: only the operational view changes');});
