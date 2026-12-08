/* v38: one port-naming helper. No person-facing port name is ever an internal slot id (Cu1, Fo3, Sk1, Pwr1, Out7, Con1, Mpo2…). */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {make,blank,type Board,type Device,type Cable} from '../src/board.ts';
import {applianceModels,references,realPortName} from '../src/references.ts';
import {portDisplayName,allPortIds,INTERNAL_PORT_ID,portTitle} from '../src/portNames.ts';
import {servicePorts} from '../src/service.ts';
import {cliName} from '../src/cli/common.ts';
import {cableEndLabels,cableCompatibilityProblem} from '../src/cabling.ts';

const catalog=():Device[]=>{const all:Device[]=[];for(const [k,list] of Object.entries(applianceModels as Record<string,{key:string}[]>))for(const m of list)all.push({...make(k as never,0),id:`${k}-${m.key}`,modelKey:m.key} as Device);
 for(const r of Object.keys(references))all.push({...make('switch',0),id:`ref-${r}`,reference:r} as Device);
 for(const k of ['switch','router','firewall','server','workstation','ap','phone','patch'] as const)all.push({...make(k,0),id:`gen-${k}`} as Device);return all;};

test('every catalog port × every context has a real name (never an internal slot id)',()=>{
 const bad:string[]=[];
 for(const d of catalog())for(const p of new Set([...allPortIds(d),...servicePorts(d).map(s=>s.port)])){
  for(const c of ['short','long','cli','label','aria'] as const){const n=portDisplayName(d,p,c);const head=c==='aria'?n.slice(d.name.length+1):n;if(INTERNAL_PORT_ID.test(head)||!head.trim())bad.push(`${d.id} ${p} ${c}: "${n}"`);}
  if(INTERNAL_PORT_ID.test(realPortName(d,p)))bad.push(`${d.id} ${p} realPortName "${realPortName(d,p)}"`);
  if(!/^(Pwr|Out|Usb)\d/.test(p)&&INTERNAL_PORT_ID.test(cliName(d,p)))bad.push(`${d.id} ${p} cliName "${cliName(d,p)}"`);}
 assert.deepEqual(bad.slice(0,20),[]);
});

test('catalog names: StackPort, VC ports, BMC/LOM/OCP, PoE In, NIC1, SW/PC, WAN, LAN n, Outlet n, PSU n, cassette rear',()=>{
 const d=(k:string,m:string)=>({...make(k as never,0),id:m,modelKey:m}) as Device;
 assert.deepEqual(['Sk1','Sk2'].map(p=>portDisplayName(d('switch','c9300-48p'),p)),['StackPort1','StackPort2']);
 assert.equal(portDisplayName(d('switch','ex4300-48p'),'Sk1'),'et-0/1/0');
 assert.deepEqual(['Cu1','Cu2','Cu3','Fo1','Fo2'].map(p=>portDisplayName(d('server','r760'),p)),['idrac','eno1','eno2','ens3f0','ens3f1']);
 assert.equal(realPortName(d('server','r760'),'Cu3').split(' · ')[0],'eno2','no legacy override');
 assert.equal(portDisplayName(d('ap','u6-pro'),'Cu1'),'PoE In');assert.equal(portDisplayName(d('workstation','optiplex-7010t'),'Cu1'),'NIC1');
 assert.deepEqual(['Cu1','Cu2'].map(p=>portDisplayName(d('phone','cp-8841'),p)),['SW','PC']);assert.deepEqual(['Cu1','Cu2'].map(p=>portDisplayName(d('phone','cp-8841'),p,'long')),['SW · network port','PC · PC port']); /* printed SW / PC; the description after ' · ' */
 assert.deepEqual(['Cu1','Cu2'].map(p=>portDisplayName(d('router','archer-ax55'),p)),['WAN','LAN 1']);
 const pdu=d('power','pdu-1u-c13c19');assert.equal(portDisplayName(pdu,'Out7'),'Outlet 7');assert.equal(portDisplayName(d('switch','c9300-48p'),'Pwr1'),'PSU 1');
 assert.equal(portDisplayName(d('patch','fhd-1u-4cas'),'Mpo1'),'Cassette 1 rear');assert.equal(portDisplayName(d('patch','fhd-1u-4cas'),'Fo3','label'),'03');
 assert.equal(portDisplayName(d('switch','c9300-48p'),'Cu1','label'),'Gi1/0/1');
});

test("'label' = the printed short name as one token (CX8-1, NIC1, Gi1/0/1, eno1); patch panels 01…; collision-free per device across the catalog",()=>{
 const tray={...make('server',0),id:'t',modelKey:'gb300-compute-tray'} as Device,pc={...make('workstation',0),id:'p',modelKey:'optiplex-7010t'} as Device;
 assert.deepEqual(['Fo1','Fo2','Fo5','Cu1'].map(p=>portDisplayName(tray,p,'label')),['CX8-1','CX8-2','DPU-p0','BMC']);assert.equal(portDisplayName(pc,'Cu1','label'),'NIC1');
 const col:string[]=[];for(const d of catalog()){if(d.kind==='patch')continue;const seen=new Map<string,string>();for(const p of new Set([...allPortIds(d),...servicePorts(d).map(s=>s.port)])){if(/shared media/.test(portDisplayName(d,p,'long')))continue; /* RJ-45/SFP shared-media pairs are one interface */const t=portDisplayName(d,p,'label');if(seen.has(t))col.push(`${d.id}: ${seen.get(t)} and ${p} both "${t}"`);else seen.set(t,p);}}
 assert.deepEqual(col,[]);
});

test('messages and cable tags use display names: cableEndLabels, cable-compatibility reasons, service-cord reasons',()=>{
 const sw={...make('switch',0),id:'sw',name:'SW1'} as Device,pc={...make('workstation',1),id:'pc',name:'PC1'} as Device;
 const c:Cable={id:'c',a:{device:'sw',port:'Cu1'},b:{device:'pc',port:'Cu1'},media:'copper',type:'cat6-ethernet'};
 const b:Board={...blank(),devices:[sw,pc],cables:[c]};const [l]=cableEndLabels(b,c);
 assert.ok(!/:Cu1\b/.test(l),l);assert.match(l,/^SW1:Gi1\/0\/1 \/ PC1:/);
 const n:Device={...make('switch',2),id:'n',name:'Leaf',reference:'nexus-93180yc-fx3'} as Device;
 const bad:Board={...blank(),devices:[n,pc],cables:[{id:'x',a:{device:'pc',port:'Cu1'},b:{device:'n',port:'Cu1'},media:'copper'}]};
 const why=cableCompatibilityProblem(bad,bad.cables[0]);assert.ok(why&&!/\bCu1\b/.test(why),why);
 assert.equal(portTitle(sw,'Cu1'),'SW1 Gi1/0/1');
});

test('no raw slot id in the person-facing strings of the hardware/cabling files (source scan)',()=>{
 const files=['src/cabling.ts','src/service.ts','src/hardware.ts','src/liveGuide.ts','src/explain.ts','src/tools/instruments/common.ts','src/tools/instruments/copper.ts','src/tools/instruments/fiber.ts','src/ui/instruments/index.tsx','src/ChassisViewer.tsx'];
 const raw=/\$\{[A-Za-z.!?]*name\}\s+\$\{(?:[a-z]+\.)?(?:port|slot|inPort|outPort)\}/;
 for(const f of files){const s=readFileSync(new URL(`../${f}`,import.meta.url),'utf8');const hit=s.split('\n').findIndex(l=>raw.test(l));assert.equal(hit,-1,`${f}:${hit+1} builds a person-facing string from a raw port id — use portDisplayName/portTitle`);}
});

test('no device has two data slots with the same CLI interface name (combo/shared-media ports are one interface)',()=>{
 const bad:string[]=[];
 for(const d of catalog()){if(d.kind==='patch'||d.kind==='power')continue;const seen=new Map<string,string>();
  for(const p of new Set(allPortIds(d))){if(/^(Pwr|Out|Con|Usb)\d/.test(p))continue;const n=cliName(d,p);if(seen.has(n))bad.push(`${d.id}: ${seen.get(n)} and ${p} both "${n}"`);else seen.set(n,p);}}
 assert.deepEqual(bad,[]);
});
