import test from 'node:test';
import assert from 'node:assert/strict';
import {applianceModels,references,type ApplianceKind} from '../src/references.ts';
import {make,type Board,type Device} from '../src/board.ts';
import {SPECS,specFor,featureSupport,checkLimits,datasheetRows,compareSpecs,showVersionLines,showPlatformLines,showLicenseLines,faceplateCounts,dataJacks,portGroupFor} from '../src/specs/index.ts';
import {planNetwork,defaultRequest,type NetworkTier} from '../src/planner/index.ts';
import {createNetRuntime} from '../src/net/engine.ts';

type Entry={key:string;dev:Pick<Device,'kind'|'modelKey'|'reference'>};
const catalogEntries=():Entry[]=>[
 ...(Object.keys(applianceModels) as ApplianceKind[]).flatMap(kind=>applianceModels[kind].map(m=>({key:m.key as string,dev:{kind,modelKey:m.key}}))),
 ...Object.keys(references).map(r=>({key:r,dev:{kind:'switch' as const,reference:r as keyof typeof references}})),
];
const dev=(kind:Device['kind'],modelKey?:string,extra:Partial<Device>={}):Device=>({...make(kind,0),...(modelKey?{modelKey:modelKey as Device['modelKey']}:{}),...extra});
const cable=(a:Device,ap:string,b:Device,bp:string)=>({id:`c-${a.id}-${ap}-${b.id}`.slice(0,64).replace(/[^a-zA-Z0-9-]/g,''),a:{device:a.id,port:ap},b:{device:b.id,port:bp},media:'copper' as const,type:'cat6-ethernet' as const});
const rjSlot=(d:Device,n=0)=>dataJacks(d).filter(j=>j.conn==='RJ45')[n].slot!;

test('every catalog model has a datasheet spec with vendor, model and source',()=>{
 const missing=catalogEntries().filter(e=>{const s=SPECS[e.key];return !s||!s.vendor||!s.model||!s.source?.title;}).map(e=>e.key);
 assert.deepEqual(missing,[],`models without a spec: ${missing.join(', ')}`);
 const split={datasheet:0,approx:0};for(const e of catalogEntries())split[SPECS[e.key].confidence]++;
 console.log(`specs: ${catalogEntries().length} catalog models · ${split.datasheet} datasheet · ${split.approx} approx`);
});

test('spec port groups match the modelled faceplate (connector and count)',()=>{
 const mismatches:string[]=[],flagged:string[]=[];
 for(const e of catalogEntries()){
  const {spec,panel}=faceplateCounts(e.dev);
  for(const c of new Set([...Object.keys(spec),...Object.keys(panel)]))if((spec[c]??0)!==(panel[c]??0))mismatches.push(`${e.key}: ${c} spec ${spec[c]??0} vs faceplate ${panel[c]??0}`);
  for(const g of SPECS[e.key].ports??[])if(g.faceplate===false||g.faceplateAs)flagged.push(`${e.key}: ${g.count} × ${g.connector}${g.faceplateAs?` drawn as ${g.faceplateAs}`:' not drawn'}${g.note?` (${g.note})`:''}`);
 }
 if(flagged.length)console.log('FLAGGED FOR HARDWARE AGENT (real ports the faceplate omits or draws differently):\n  '+flagged.join('\n  '));
 assert.deepEqual(mismatches,[],'faceplate vs datasheet mismatches');
});

test('featureSupport answers licence and platform questions',()=>{
 const c9200l={kind:'switch' as const,modelKey:'c9200l-24p-4x' as const},c9300={kind:'switch' as const,modelKey:'c9300-48p' as const};
 assert.equal(featureSupport(c9200l,'BGP').supported,false);
 assert.deepEqual([featureSupport(c9300,'bgp').supported,featureSupport(c9300,'BGP').licence],[true,'Network Advantage']);
 assert.match(featureSupport(c9300,'VXLAN').licence??'',/Network Advantage/);
 const ml=featureSupport(c9300,'MLAG');assert.equal(ml.supported,false);assert.match(ml.note??'',/StackWise Virtual/);
 assert.equal(featureSupport({kind:'switch',modelKey:'c9500-48y4c'},'StackWise Virtual').supported,true);
 assert.equal(featureSupport({kind:'switch',reference:'nexus-93180yc-fx3'},'vPC').supported,true);
 assert.equal(featureSupport({kind:'switch',modelKey:'cx6100-48g'},'OSPF').supported,false);
 assert.equal(featureSupport({kind:'firewall',modelKey:'pa-3220'},'URL filtering').licence,'Advanced URL Filtering subscription');
 assert.equal(featureSupport({kind:'switch',modelKey:'c9300-48p'},'teleportation').supported,false);
});

test('checkLimits flags crafted violations',()=>{
 const ids=(b:Board,d:Device)=>checkLimits(b,d).map(x=>x.id);
 // too many VLANs on a 1,000-VLAN UniFi switch + a reserved/out-of-range VLAN
 const usw=dev('switch','usw-pro-24-poe',{net:{vlans:Object.fromEntries(Array.from({length:1100},(_,i)=>[String(i+2),`v${i}`]))}});
 assert.ok(ids({version:1,devices:[usw],racks:[],cables:[]},usw).includes('vlans'));
 const cat=dev('switch','c9300-48p',{net:{vlans:{'1003':'x'}}});assert.ok(ids({version:1,devices:[cat],racks:[],cables:[]},cat).includes('vlan-id:1003'));
 // BGP on C9200L → critical; BGP on C9300 → licence info
 const l=dev('switch','c9200l-24p-4x',{net:{bgp:{asn:65001,neighbors:[],networks:[]}}});
 const lb={version:1 as const,devices:[l],racks:[],cables:[]};const bgp=checkLimits(lb,l).find(x=>x.id==='feature:bgp');
 assert.equal(bgp?.severity,'critical');
 const n=dev('switch','c9300-48p',{net:{bgp:{asn:65001,neighbors:[],networks:[]}}});assert.equal(checkLimits({version:1,devices:[n],racks:[],cables:[]},n).find(x=>x.id==='feature:bgp')?.severity,'info');
 // 802.3bt AP on an 802.3at port → reduced power; same AP on UPOE+ → clean
 const sw=dev('switch','c9200l-24p-4x'),ap=dev('ap','ap-635');
 const b1:Board={version:1,devices:[sw,ap],racks:[],cables:[cable(sw,rjSlot(sw),ap,'Cu1')]};
 const poe=checkLimits(b1,sw).find(x=>x.id.startsWith('poe-class'));assert.equal(poe?.severity,'warning');assert.match(poe!.title,/reduced-power/);
 const mg=dev('switch','c9300x-48hx'),b2:Board={version:1,devices:[mg,ap],racks:[],cables:[cable(mg,rjSlot(mg),ap,'Cu1')]};
 assert.equal(checkLimits(b2,mg).filter(x=>x.id.startsWith('poe')).length,0);
 assert.equal(portGroupFor(mg,rjSlot(mg))?.poe,'UPOE+');
 // UniFi: ports 17–24 are PoE++ (802.3bt), 1–16 PoE+
 const u=dev('switch','usw-pro-24-poe');assert.equal(portGroupFor(u,rjSlot(u,0))?.poe,'802.3at');assert.equal(portGroupFor(u,rjSlot(u,20))?.poe,'802.3bt-t3');
 // LAG members exceed (C9300: 8 per port-channel)
 const lagSw=dev('switch','c9300-48p');lagSw.net={ifaces:Object.fromEntries(dataJacks(lagSw).filter(j=>j.conn==='RJ45').slice(0,9).map(j=>[j.slot!,{channelGroup:{id:1,mode:'active' as const}}]))};
 assert.ok(ids({version:1,devices:[lagSw],racks:[],cables:[]},lagSw).includes('lag-members:1'));
 // MTU too big (C9300 jumbo 9198)
 const mtu=dev('switch','c9300-48p',{net:{ifaces:{Cu1:{mtu:9216} as never}}});assert.ok(ids({version:1,devices:[mtu],racks:[],cables:[]},mtu).includes('mtu:Cu1'));
 // PoE over budget: 20 × CW9166I (25.5 W) on one 715 W C9300-48P (437 W budget with one PSU)
 const big=dev('switch','c9300-48p',{hw:{psus:[{slot:1,installed:true},{slot:2,installed:false}]}});const aps=Array.from({length:20},()=>dev('ap','cw9166i'));
 const b3:Board={version:1,devices:[big,...aps],racks:[],cables:aps.map((a,i)=>cable(big,rjSlot(big,i),a,'Cu1'))};
 const over=checkLimits(b3,big).find(x=>x.id==='poe-budget');assert.ok(over,'PoE budget violation');assert.equal(over!.limit,437);assert.ok(over!.actual>437);
 // with both PSUs the budget is 1,152 W → clean
 const both={...big,hw:undefined};assert.equal(checkLimits({...b3,devices:[both,...aps]},both).some(x=>x.id==='poe-budget'),false);
 // stack too tall on StackWise-80 isn't reachable (max 8 = MAX_STACK), but a non-stackable model in a stack is
 const n1=dev('switch','nexus-9336c-fx2'),n2=dev('switch','nexus-9336c-fx2',{stackOn:n1.id});
 assert.ok(ids({version:1,devices:[n1,n2],racks:[],cables:[]},n2).includes('stack'));
});

test('checkLimits is clean on the planner default board for every tier',()=>{
 const tiers:NetworkTier[]=['home','small-business','commercial','enterprise','data-center'];
 for(const t of tiers){const p=planNetwork(defaultRequest(t)),rt=createNetRuntime();
  const bad=p.board.devices.flatMap(d=>checkLimits(p.board,d,rt).filter(x=>x.severity!=='info').map(x=>`${d.name} (${d.modelKey??d.reference??d.kind}): ${x.title}`));
  assert.deepEqual(bad,[],`${t}: limit violations on the planner's default board`);}
});

test('datasheet rows, comparison and CLI text',()=>{
 for(const e of catalogEntries()){const rows=datasheetRows(e.dev);assert.ok(rows.find(r=>r.section==='Identity')&&rows.find(r=>r.section==='Source'),e.key);
  if(SPECS[e.key].confidence==='approx')assert.ok(rows.some(r=>r.rows.some(([,v])=>/approx/i.test(v))),`${e.key} approx marker`);}
 const c=compareSpecs(['c9200l-24p-4x','c9300-48p','c9500-48y4c']);assert.equal(c.header.length,3);
 const mac=c.rows.find(r=>r.label==='MAC entries');assert.deepEqual(mac?.values.map(v=>v.replace(/ \(approx\)/,'')),['16,000','32,000','82,000']);
 const ios=showVersionLines({...dev('switch','c9300-48p'),name:'ACC-1'});assert.ok(ios.some(l=>/Cisco IOS XE Software/.test(l))&&ios.some(l=>/C9300-48P/.test(l)));
 assert.ok(showVersionLines({kind:'switch',reference:'nexus-93180yc-fx3'}).some(l=>/NXOS: version/.test(l)));
 assert.ok(showVersionLines({kind:'switch',modelKey:'arista-7050cx3-32s'}).some(l=>/Arista DCS-7050CX3-32S/.test(l)));
 assert.ok(showVersionLines({kind:'switch',modelKey:'ex4300-48p'}).some(l=>/^Junos:/.test(l)));
 assert.ok(showVersionLines({kind:'switch',modelKey:'cx6300m-48p'}).some(l=>/ArubaOS-CX/.test(l)));
 assert.ok(showPlatformLines({kind:'switch',modelKey:'c9300-48p'}).some(l=>/C9300-NM-8X/.test(l)));
 assert.ok(showLicenseLines({kind:'switch',modelKey:'c9300-48p'}).some(l=>/network-advantage/.test(l)));
 assert.equal(specFor({kind:'workstation'})?.model,'Precision 5680');
});
