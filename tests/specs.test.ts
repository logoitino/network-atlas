import test from 'node:test';
import {seatCabledOptics} from '../src/opticsSeat.ts';
import assert from 'node:assert/strict';
import {applianceModels,references,type ApplianceKind} from '../src/references.ts';
import {make,type Board,type Device} from '../src/board.ts';
import {SPECS,specByKey,specFor,featureSupport,checkLimits,datasheetRows,compareSpecs,showVersionLines,showPlatformLines,showLicenseLines,faceplateCounts,dataJacks,portGroupFor} from '../src/specs/index.ts';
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
 const missing=catalogEntries().filter(e=>{const s=specByKey(e.key);return !s||!s.vendor||!s.model||!s.source?.title;}).map(e=>e.key);
 assert.deepEqual(missing,[],`models without a spec: ${missing.join(', ')}`);
 const split={datasheet:0,approx:0};for(const e of catalogEntries())split[specByKey(e.key)!.confidence]++;
 console.log(`specs: ${catalogEntries().length} catalog models · ${split.datasheet} datasheet · ${split.approx} approx`);
});

test('spec port groups match the modelled faceplate (connector and count)',()=>{
 const mismatches:string[]=[],flagged:string[]=[];
 for(const e of catalogEntries()){
  const {spec,panel}=faceplateCounts(e.dev);
  for(const c of new Set([...Object.keys(spec),...Object.keys(panel)]))if((spec[c]??0)!==(panel[c]??0))mismatches.push(`${e.key}: ${c} spec ${spec[c]??0} vs faceplate ${panel[c]??0}`);
  for(const g of specByKey(e.key)!.ports??[])if(g.faceplate===false||g.faceplateAs)flagged.push(`${e.key}: ${g.count} × ${g.connector}${g.faceplateAs?` drawn as ${g.faceplateAs}`:' not drawn'}${g.note?` (${g.note})`:''}`);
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
  if(specByKey(e.key)!.confidence==='approx')assert.ok(rows.some(r=>r.rows.some(([,v])=>/approx/i.test(v))),`${e.key} approx marker`);}
 const c=compareSpecs(['c9200l-24p-4x','c9300-48p','c9500-48y4c']);assert.equal(c.header.length,3);
 const mac=c.rows.find(r=>r.label==='MAC entries');assert.deepEqual(mac?.values.map(v=>v.replace(/ \(approx\)/,'')),['16,000','32,000','82,000']);
 const ios=showVersionLines({...dev('switch','c9300-48p'),name:'ACC-1'});assert.ok(ios.some(l=>/Cisco IOS XE Software/.test(l))&&ios.some(l=>/C9300-48P/.test(l)));
 assert.ok(showVersionLines({kind:'switch',reference:'nexus-93180yc-fx3'}).some(l=>/NXOS: version/.test(l)));
 assert.ok(showVersionLines({kind:'switch',modelKey:'arista-7050cx3-32s'}).some(l=>/Arista DCS-7050CX3-32S/.test(l)));
 assert.ok(showVersionLines({kind:'switch',modelKey:'ex4300-48p'}).some(l=>/^Junos:/.test(l)));
 assert.ok(showVersionLines({kind:'switch',modelKey:'cx6300m-48p'}).some(l=>/ArubaOS-CX/.test(l)));
 assert.ok(showPlatformLines({kind:'switch',modelKey:'c9300-48p'}).some(l=>/C9300-NM-8X/.test(l)));
 assert.ok(showLicenseLines({kind:'switch',modelKey:'c9300-48p'}).some(l=>/network-essentials/.test(l)));
 assert.equal(specFor({kind:'workstation'})?.model,'Precision 5680');
});

test('QA round: PoE/stacking derivation, MLAG audit, PSU PIDs, licence pairing, seated-optic inventory',async()=>{
 const {psuInventory,showInventoryLines,transceiverPid,licenceOf}=await import('../src/specs/index.ts');
 for(const k of ['c9300-48p','c9200l-24p-4x','usw-pro-24-poe','ex2300-48p','ex4300-48p','cx6300m-48p','c9300x-48hx','c9200-48p'])assert.equal(featureSupport(k,'PoE').supported,true,`${k} PoE`);
 assert.equal(featureSupport('c9500-48y4c','PoE').supported,false);assert.match(featureSupport('cw9166i','PoE').note??'',/Powered device/);
 assert.equal(featureSupport('c9200l-24p-4x','Stacking').supported,true);assert.equal(featureSupport('ex2300-48p','stacking').supported,true);
 // MLAG audit
 const mlag=(k:string)=>featureSupport(k,'MLAG').supported;
 assert.deepEqual(['ex2300-48p','ex4400-48p','c9300-48p','c9200l-24p-4x','cx6300m-48p','cx6100-48g','fs-148f-poe','usw-pro-24-poe','ms120-48lp'].filter(mlag),[]);
 assert.deepEqual(['nexus-93180yc-fx3','nexus-9336c-fx2','arista-7050cx3-32s','arista-7280sr3-48yc8','cx-8325-jl625a','c9500-48y4c','c9407r'].filter(k=>!mlag(k)),[]);
 assert.match(featureSupport('ex2300-48p','mc-lag').note??'',/Virtual Chassis/);
 // PSU PIDs follow the bays
 const c93=dev('switch','c9300-48p');assert.ok(psuInventory(c93).length===2&&psuInventory(c93).every(p=>/^PWR-C1-715WAC/.test(p.pid)));
 assert.ok(showPlatformLines(c93).some(l=>/PWR-C1-715WAC/.test(l))&&!showPlatformLines(c93).some(l=>/350WAC/.test(l)));
 const c92=dev('switch','c9200l-24p-4x');assert.ok(psuInventory(c92).every(p=>/^PWR-C5-/.test(p.pid)));
 assert.equal(psuInventory(dev('switch','cx6300m-48p'))[0].pid,'JL087A');
 const fpr=psuInventory(dev('firewall','fpr-1140'));assert.equal(fpr.length,1);assert.match(SPECS['fpr-1140'].psu!.redundancy!,/single/);
 // licence pairing: default essentials+dna-essentials; advantage pairs with dna-advantage, consistent across show version / show license
 const ess=dev('switch','c9200l-24p-4x');assert.deepEqual(licenceOf(ess),{level:'network-essentials',addon:'dna-essentials'});
 const both=(d:Device)=>[...showVersionLines(d),...showLicenseLines(d)].join('\n');
 assert.ok(!/network-advantage|dna-advantage/.test(both(ess)));
 const adv=dev('switch','c9300-48p',{net:{license:'network-advantage'} as never});assert.ok(/network-advantage/.test(both(adv))&&/dna-advantage/.test(both(adv))&&!/essentials/.test(both(adv)));
 // inventory: only seated optics, correct PIDs per cage
 const nx:Device={...dev('switch'),modelKey:undefined,reference:'nexus-93180yc-fx3'},srv=dev('server','r760');
 const b:Board=seatCabledOptics({version:1,devices:[nx,srv],racks:[],cables:[{id:'c1',a:{device:nx.id,port:'Cu1'},b:{device:srv.id,port:'Fo1'},media:'fiber',type:'om4-lc-lc'}]}); /* plug mode seats the SR optics */
 const inv=showInventoryLines(b,nx).join('\n');assert.match(inv,/SFP-25G-SR-S/);assert.equal((inv.match(/SFP-25G-SR-S|QSFP-100G/g)??[]).length,1,'only the cabled port has an optic');
 const fw=dev('firewall','fpr-1140');const sfp=dataJacks(fw).find(j=>j.conn==='SFP')!.slot!;assert.equal(transceiverPid({...fw,optics:{[sfp]:'SR'}},sfp)?.pid,'GLC-SX-MMD');assert.equal(transceiverPid(fw,sfp),undefined,'an unseated SFP cage is empty');
 const q=dataJacks(nx).find(j=>j.conn==='QSFP28')!.slot!;assert.equal(transceiverPid({...nx,optics:{[q]:'SR4'}},q)?.pid,'QSFP-100G-SR4-S');assert.equal(transceiverPid(nx,q),undefined,'an unseated QSFP28 cage is empty');
});

test('NVIDIA AI fabric: features, cooling, NVUE/NVOS CLI text',()=>{
 assert.equal(featureSupport('sn5600','RoCE').supported,true);assert.equal(featureSupport('sn5600','PFC').supported,true);assert.equal(featureSupport('sn5600','ECN').supported,true);
 assert.equal(featureSupport('sn5600','adaptive routing').supported,true);assert.equal(featureSupport('sn5600','SHARP').supported,false);
 assert.equal(featureSupport('q3400','SHARP').supported,true);assert.equal(featureSupport('q3400','adaptive routing').supported,true);assert.equal(featureSupport('q3400','BGP').supported,false);
 assert.equal(featureSupport('gb300-nvswitch-tray','NVLink').supported,true);assert.equal(featureSupport('gb300-compute-tray','NVLink').supported,true);
 assert.equal(SPECS['gb300-compute-tray'].cooling?.type,'liquid');assert.ok((SPECS['gb300-compute-tray'].cooling?.liquidShare??0)>=0.8);
 assert.ok(datasheetRows('gb300-compute-tray').some(s=>s.rows.some(([k,v])=>k==='Cooling'&&/liquid/.test(v))));
 const sn={kind:'switch' as const,modelKey:'sn5600' as const,name:'leaf1'},q={kind:'switch' as const,modelKey:'q3400' as const};
 assert.ok(showVersionLines(sn).some(l=>/Cumulus Linux/.test(l)));assert.ok(showPlatformLines(sn).some(l=>/Spectrum-4/.test(l)));
 assert.ok(showVersionLines(q).some(l=>/NVOS/.test(l)));assert.ok(showPlatformLines(q).some(l=>/Quantum-X800/.test(l)));
 assert.ok(showLicenseLines(sn).some(l=>/no feature licence/.test(l)));
});

test('physical handling data: weight, depth, RU and rails for every catalog model; lift rule',async()=>{
 const {liftInfo,TEAM_LIFT_KG}=await import('../src/specs/index.ts');
 const {deviceUnits}=await import('../src/board.ts');
 const {MODULE_CARDS}=await import('../src/panels.ts');
 const gaps:string[]=[],ru:string[]=[];
 for(const e of catalogEntries()){const s=specByKey(e.key)!;
  if(s.weightKg===undefined)gaps.push(`${e.key}: weight`);if(s.dimensionsMm?.d===undefined)gaps.push(`${e.key}: depth`);if(s.rackUnits===undefined)gaps.push(`${e.key}: RU`);if(!s.rails)gaps.push(`${e.key}: rails`);
  const u=deviceUnits(e.dev as never);if(s.rackUnits!==u)ru.push(`${e.key}: datasheet ${s.rackUnits}U vs lab ${u}U`);}
 assert.deepEqual(gaps,[]);
 if(ru.length)console.log('RU DIFFERENCES FOR HARDWARE AGENT:\n  '+ru.join('\n  '));
 assert.deepEqual(ru,[],'datasheet RU must match the lab RU');
 for(const k of Object.keys(MODULE_CARDS))assert.ok(specByKey(k)?.weightKg!==undefined,`${k} weight`);
 assert.equal(TEAM_LIFT_KG,18);
 assert.equal(liftInfo('c9300-48p').teamLift,false);
 for(const k of ['nexus-9508','c9407r','arista-7804r4','q3400','minipack2','r760','dl380-g11','gb300-compute-tray','gb300-power-shelf','arista-7060x6-64pe','sn5600','c8300-2n2s-4t2x'])assert.equal(liftInfo(k).teamLift,true,`${k} two-person`);
 assert.equal(liftInfo('nexus-9508',{loaded:true}).weightKg,150);assert.equal(liftInfo('nexus-9508').mechanicalLift,true);
 assert.equal(specByKey('q3400')!.weightKg,60);assert.equal(specByKey('mx204')!.weightKg,10.3);assert.equal(specByKey('c9407r')!.weightKg,28.58);
 assert.ok(datasheetRows('nexus-9508').some(s=>s.rows.some(([k,v])=>k==='Lift'&&/Mechanical/.test(v))));
});
