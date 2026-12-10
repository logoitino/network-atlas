import {budget} from './timing.ts';
import assert from 'node:assert/strict';import {test} from 'node:test';
import {blank,make,type Board,type Device,type Cable} from '../src/board.ts';
import {metaPodPreset} from '../src/presets.ts';
import {simulateTraffic,defaultFlows,presetMix,type Flow} from '../src/net/traffic.ts';

let n=0;
const dev=(b:Board,kind:Device['kind'],name:string,extra:Partial<Device>={}):Device=>{const d={...make(kind,n++),id:`${kind}-${name}`,name,...extra};b.devices.push(d);return d;};
const wire=(b:Board,x:Device,p:string,y:Device,q:string)=>{const c:Cable={id:`c${b.cables.length+1}`,a:{device:x.id,port:p},b:{device:y.id,port:q},media:'copper',type:'cat6-ethernet'};b.cables.push(c);return c;};
const pc=(b:Board,name:string,ip:string,gw?:string,kind:Device['kind']='workstation')=>dev(b,kind,name,{net:{host:{mode:'static',ip,mask:'255.255.255.0',gateway:gw}}});
const pod=()=>{const b=metaPodPreset(),f=(p:string)=>b.devices.find(d=>d.name.startsWith(p))!;return {b,f};};
const planeOf=(b:Board,r:{path:{device:string}[]})=>r.path.map(h=>b.devices.find(d=>d.id===h.device)!.name).find(nm=>nm.startsWith('fsw'));

test('ECMP spreads 8 east-west flows across the 4 fabric planes; deterministic; < 30 ms for 50 flows',()=>{
 const {b,f}=pod(),src=['twshared101','twshared102','twshared103'].map(f),dst=['twshared201','twshared202','twshared203'].map(f);
 const flows:Flow[]=Array.from({length:8},(_,i)=>({id:`ew${i}`,src:src[i%3].id,dst:dst[(i*2)%3].id,...presetMix('east-west'),rateMbps:1000}));
 const r=simulateTraffic(b,flows);assert.ok(r.flows.every(x=>x.ok),JSON.stringify(r.flows.find(x=>!x.ok)));
 assert.equal(new Set(r.flows.map(x=>planeOf(b,x))).size,4,r.flows.map(x=>planeOf(b,x)).join());
 assert.ok(r.flows.every(x=>x.hops===3&&x.lossPct===0&&x.deliveredMbps===1000));
 assert.deepEqual(simulateTraffic(b,flows).flows.map(x=>planeOf(b,x)),r.flows.map(x=>planeOf(b,x)));
 const many=Array.from({length:50},(_,i)=>({...flows[i%8],id:'m'+i}));simulateTraffic(b,many);
 const t0=performance.now();simulateTraffic(metaPodPreset(),many);assert.ok(performance.now()-t0<budget(30),`${performance.now()-t0}ms`);
 assert.ok(defaultFlows(b).some(x=>x.app==='backup')&&defaultFlows(b).some(x=>x.app==='storage'));
});

test('a shut fabric link moves flows to the remaining planes',()=>{
 const {b,f}=pod(),flows:Flow[]=Array.from({length:8},(_,i)=>({id:`ew${i}`,src:f('twshared10'+(1+i%3)).id,dst:f('twshared20'+(1+(i*2)%3)).id,...presetMix('east-west'),rateMbps:500}));
 const before=simulateTraffic(b,flows);const rsw=f('rsw001');rsw.disabled=['Fo5'];
 const after=simulateTraffic(b,flows);assert.ok(after.flows.every(x=>x.ok));
 const p1=f('fsw001').name;assert.ok(before.flows.some(x=>planeOf(b,x)===p1));assert.ok(after.flows.every(x=>planeOf(b,x)!==p1));
});

function lan(){const b=blank(),s1=dev(b,'switch','S1',{portProfiles:{Cu1:{mode:'access',vlan:10},Cu2:{mode:'access',vlan:10},Cu3:{mode:'access',vlan:10},Cu4:{mode:'access',vlan:10}}}),s2=dev(b,'switch','S2',{portProfiles:{Cu1:{mode:'access',vlan:10},Cu2:{mode:'access',vlan:10},Cu3:{mode:'access',vlan:10},Cu4:{mode:'access',vlan:10}}});
 const up=wire(b,s1,'Cu4',s2,'Cu4');const a=[pc(b,'A1','10.0.0.1'),pc(b,'A2','10.0.0.2'),pc(b,'A3','10.0.0.3')],z=[pc(b,'Z1','10.0.0.11','','server'),pc(b,'Z2','10.0.0.12','','server'),pc(b,'Z3','10.0.0.13','','server')];
 a.forEach((h,i)=>wire(b,h,'Cu1',s1,'Cu'+(i+1)));z.forEach((h,i)=>wire(b,h,'Cu2',s2,'Cu'+(i+1)));return {b,up,a,z,s1,s2};}

test('oversubscribed 1G uplink caps UDP throughput and reports loss; voice warnings',()=>{
 const {b,up,a,z}=lan();
 const flows:Flow[]=[{id:'u1',src:a[0].id,dst:z[0].id,proto:'udp',rateMbps:800},{id:'u2',src:a[1].id,dst:z[1].id,proto:'udp',rateMbps:700},{id:'v',src:a[2].id,dst:z[2].id,...presetMix('voice'),label:'PC3→PHONE'}];
 const r=simulateTraffic(b,flows),L=r.links[up.id];
 assert.equal(L.capacityMbps,1000);assert.ok(L.aToBMbps<=1000+1e-6);assert.ok(L.util>1.4);assert.ok(L.dropsPps>0);
 const sum=r.flows.reduce((s,x)=>s+x.deliveredMbps,0);assert.ok(Math.abs(sum-1000)<0.01,String(sum));
 assert.ok(r.flows[0].lossPct>30);assert.equal(r.flows[0].bottleneck!.cable,up.id);assert.ok(r.flows[0].latencyMs>10);
 assert.ok(r.warnings.some(w=>/Voice flow PC3→PHONE sees .*% loss.*calls will break up/.test(w)),r.warnings.join('\n'));
 assert.ok(r.warnings.some(w=>/oversubscribed/.test(w)));
 assert.ok(r.ports[`${a[0].id}:Cu1`].outBps===800e6);
});

test('TCP flows share a bottleneck max-min fairly; a small flow keeps its demand',()=>{
 const {b,up,a,z}=lan();
 const r=simulateTraffic(b,[{id:'t1',src:a[0].id,dst:z[0].id,proto:'tcp',rateMbps:900},{id:'t2',src:a[1].id,dst:z[1].id,proto:'tcp',rateMbps:900},{id:'t3',src:a[2].id,dst:z[2].id,proto:'tcp',rateMbps:100}]);
 assert.deepEqual(r.flows.map(x=>x.deliveredMbps),[450,450,100]);assert.ok(r.links[up.id].util<=1.0001);
 assert.ok(r.warnings.some(w=>/TCP flow .* throttled to 450/.test(w)));
});

test('STP-blocked link carries 0; failures carry clear reasons',()=>{
 const {b,a,z,s1,s2}=lan();
 // second inter-switch copper link: move Z3 off s2 Cu3 and use that port for a redundant uplink
 b.cables=b.cables.filter(c=>!(c.a.device===z[2].id));const red=wire(b,s1,'Cu3',s2,'Cu3');b.cables=b.cables.filter(c=>!(c.a.device===a[2].id));
 const r=simulateTraffic(b,[{id:'t',src:a[0].id,dst:z[0].id,proto:'udp',rateMbps:300},{id:'t2',src:a[1].id,dst:z[1].id,proto:'udp',rateMbps:300}]);
 assert.ok(r.flows.every(x=>x.ok));
 const loads=[r.links[red.id],r.links[b.cables.find(c=>c.a.port==='Cu4'&&c.a.device===s1.id)!.id]];
 assert.equal(loads.filter(l=>l.aToBMbps+l.bToAMbps===0).length,1,JSON.stringify(loads));
 s1.net={};z[1].power=false;a[0].disabled=['Cu1'];
 const f=simulateTraffic(b,[{id:'x',src:a[0].id,dst:z[0].id,proto:'tcp',rateMbps:10},{id:'y',src:a[1].id,dst:z[1].id,proto:'tcp',rateMbps:10},{id:'q',src:a[1].id,dst:'172.16.0.1',proto:'icmp',rateMbps:1}]);
 assert.ok(f.flows.every(x=>!x.ok&&x.reason));assert.match(f.flows[0].reason!,/link down/);assert.match(f.flows[2].reason!,/default gateway/);
});
