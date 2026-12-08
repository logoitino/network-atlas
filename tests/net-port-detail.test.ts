/* v40 port detail: the hover card / show interfaces data, as accurate as real gear. */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {blank,make,type Board,type Device} from '../src/board.ts';
import {createNetRuntime} from '../src/net/engine.ts';
import {portDetail,burnedInMac} from '../src/net/portDetail.ts';
import '../src/cli/firmware.ts';
import {LAB_PRESETS} from '../src/labs.ts';
import {planScenario} from '../src/planner/index.ts';

const cab=(id:string,a:string,ap:string,z:string,zp:string,type='cat6-ethernet',media='copper',x:Record<string,unknown>={})=>({id,a:{device:a,port:ap},b:{device:z,port:zp},media,type,...x} as never);
const SW=(id:string,n:number,model:string,extra:Partial<Device>={})=>({...make('switch',n),id,name:id.toUpperCase(),modelKey:model,...extra} as Device);

test('copper access port on a Catalyst: IOS media/hardware strings, auto-negotiation 1G full, vendor burned-in MAC, STP, CDP neighbor, PoE for the phone',()=>{
 const b=LAB_PRESETS.find(l=>l.id==='campus')!.make();const ph=b.devices.find(d=>d.kind==='phone')!;const c=b.cables.find(x=>x.a.device===ph.id||x.b.device===ph.id)!;const sw=c.a.device===ph.id?c.b:c.a;
 const p=portDetail(b,createNetRuntime(),sw.device,sw.port)!;
 assert.equal(p.hw.type,'Gigabit Ethernet');assert.equal(p.phy.media,'10/100/1000BaseTX');assert.deepEqual(p.phy.capabilities.local,[1000,100,10]);
 assert.deepEqual([p.phy.negotiated.speed,p.phy.negotiated.duplex,p.phy.negotiated.autoneg],[1000,'full','on']);assert.equal(p.phy.mdix,'auto');assert.equal(p.phy.fec.mode,'off');
 assert.match(p.hw.bia,/^00:2a:6a:/,'Cisco OUI');assert.equal(p.hw.mac,p.hw.bia);assert.equal(p.hw.bandwidthKbit,1_000_000);assert.equal(p.hw.delayUsec,10);
 assert.equal(p.switching?.mode,'access');assert.ok(p.switching?.accessVlan===20||p.switching?.voiceVlan===20,'phone in the voice VLAN');assert.ok(p.stp?.perVlan.length);
 assert.deepEqual([p.poe?.oper,p.poe?.cls,p.poe?.allocatedW],['on',2,7]);assert.ok(p.poe!.consumedW>6&&p.poe!.consumedW<7);assert.ok(p.poe!.switchBudget.usedW>0);
 assert.equal(p.neighbor?.protocol,'CDP');assert.equal(p.neighbor?.platform,'cisco CP-8841');assert.ok(p.neighbor?.capabilities.includes('Phone'));assert.equal(p.neighbor?.poe?.cls,2);});

test('duplex mismatch: the auto end that hears a hard-set peer falls back to half duplex (late collisions there), the full-duplex end counts CRC/runts',()=>{
 const b=blank();b.devices.push(SW('a',0,'c9300-48p',{net:{ifaces:{Cu1:{speed:'100',duplex:'full'}}} as never}),SW('z',1,'c9300-48p'));b.cables.push(cab('1','a','Cu1','z','Cu1'));
 const rt=createNetRuntime();const auto=portDetail(b,rt,'z','Cu1')!,hard=portDetail(b,rt,'a','Cu1')!;
 assert.equal(auto.phy.negotiated.autoneg,'failed');assert.equal(auto.phy.negotiated.duplex,'half');assert.equal(auto.phy.negotiated.speed,100);assert.match(auto.phy.negotiated.detail,/must assume half duplex/);
 assert.ok(auto.counters.lateCollisions>0&&auto.counters.collisions>0);assert.equal(hard.phy.negotiated.autoneg,'off');assert.ok(hard.counters.crc>0&&hard.counters.runts>0);assert.equal(hard.counters.lateCollisions,0);});

test('optics: SFP-10GBase-SR with DOM readings and SFF-8472-style thresholds; a dirty connector lowers Rx; 100G CWDM4 runs RS-FEC; a DAC has no DOM',()=>{
 const mk=(dirty:boolean)=>{const b=blank();b.devices.push(SW('a',0,'c9300-48p',{optics:{Fo1:'SR'},...(dirty?{hw:{dirty:{Fo1:true}}}:{})} as never),SW('z',1,'c9300-48p',{optics:{Fo1:'SR'}} as never));b.cables.push(cab('1','a','Fo1','z','Fo1','om4-lc-lc','fiber',{lengthM:80}));return b;};
 const clean=portDetail(mk(false),undefined,'a','Fo1')!,dirty=portDetail(mk(true),undefined,'a','Fo1')!;
 assert.equal(clean.phy.media,'SFP-10GBase-SR');assert.equal(clean.transceiver?.pn,'SFP-10G-SR');assert.equal(clean.transceiver?.wavelengthNm,850);assert.ok(clean.transceiver?.dom?.supported);
 const rx=clean.transceiver!.dom!.lanes[0].rxPowerDbm;assert.equal(rx.unit,'dBm');assert.ok(rx.lowAlarm<rx.lowWarn&&rx.lowWarn<rx.highWarn&&rx.highWarn<rx.highAlarm);assert.equal(clean.transceiver!.dom!.temperature.highAlarm,75);
 assert.ok(dirty.transceiver!.dom!.lanes[0].rxPowerDbm.value<rx.value,'dirty end costs light');assert.equal(dirty.phy.cable?.dirtyEnds,1);
 const q=blank();q.devices.push(SW('a',0,'nexus-9336c-fx2',{optics:{Fo1:'CWDM4'}} as never),SW('z',1,'nexus-9336c-fx2',{optics:{Fo1:'CWDM4'}} as never));q.cables.push(cab('1','a','Fo1','z','Fo1','os2-lc-lc','fiber',{lengthM:300}));
 const c4=portDetail(q,undefined,'a','Fo1')!;assert.equal(c4.phy.media,'QSFP-100G-CWDM4');assert.equal(c4.hw.type,'Hundred Gigabit Ethernet');assert.equal(c4.phy.fec.mode,'rs');assert.match(c4.phy.fec.reason,/cl91/);assert.equal(c4.transceiver!.dom!.lanes.length,4);
 const dq=blank();dq.devices.push(SW('a',0,'nexus-9336c-fx2'),SW('z',1,'nexus-9336c-fx2'));dq.cables.push(cab('1','a','Fo1','z','Fo1','qsfp28-dac','fiber',{lengthM:3}));
 const dac=portDetail(dq,undefined,'a','Fo1')!;assert.match(dac.phy.media,/^QSFP-100G-CU3M$/);if(dac.transceiver?.dom)assert.equal(dac.transceiver.dom.supported,false);});

test('err-disabled by BPDU guard: oper err-disabled with cause and the errdisable-recovery timer; port security state; Dual ISP Po member shows the bundle',()=>{
 const b=blank();b.devices.push(SW('a',0,'c9300-48p',{net:{ifaces:{Cu1:{portfast:true,bpduguard:true}},errdisable:{recovery:{causes:['bpduguard'],interval:300}}} as never}),SW('z',1,'c9300-48p'));b.cables.push(cab('1','a','Cu1','z','Cu1'));
 const p=portDetail(b,createNetRuntime(),'a','Cu1')!;assert.equal(p.status.oper,'err-disabled');assert.equal(p.status.errDisabled?.cause,'bpduguard');assert.equal(p.status.errDisabled?.recovery?.enabled,true);
 assert.ok((p.status.errDisabled?.recovery?.remainingS??-1)>=0&&(p.status.errDisabled!.recovery!.remainingS!)<=300);assert.equal(p.status.lineProtocol,'down');
 const d=planScenario('dual-isp-campus').board,s1=d.devices.find(x=>x.name==='D-SW1')!;const po=portDetail(d,createNetRuntime(),s1.id,'Cu3')!;
 assert.equal(po.switching?.channel?.protocol,'LACP');assert.match(po.switching!.channel!.state,/bundled/);assert.equal(po.neighbor?.deviceId.startsWith('D-SW2'),true);
 assert.equal(burnedInMac(s1,'Cu3'),po.hw.bia);});

test('hardware follow-ups: giants only when the peer\'s real default MTU is larger; copper SFP PID GLC-TE; capability labels; vendor-specific media names',()=>{
 const b=blank();b.devices.push(SW('a',0,'c9300-48p',{optics:{Fo1:'T1G'}} as never),SW('z',1,'c9300-48p',{optics:{Fo1:'T1G'}} as never));b.cables.push(cab('1','a','Fo1','z','Fo1','cat6-ethernet','copper'));
 const p=portDetail(b,undefined,'a','Fo1')!;assert.equal(p.transceiver?.pn,'GLC-TE');assert.equal(p.counters.giants,0,'same platform default MTU: no giants');assert.equal(p.transceiver?.dom?.supported,false,'copper SFP has no DOM');
 const cu=LAB_PRESETS.find(l=>l.id==='campus')!.make();const sw=cu.devices.find(d=>d.name==='access-1')!;const lab=portDetail(cu,undefined,sw.id,'Cu3')!.phy.capabilities.labels;
 assert.equal(lab.type,'10/100/1000BaseTX');assert.equal(lab.speed,'10,100,1000,auto');assert.equal(lab.duplex,'half,full,auto');
 const e=blank();e.devices.push(SW('a',0,'arista-7280sr3-48yc8',{optics:{Fo1:'SR'}} as never),SW('z',1,'arista-7280sr3-48yc8',{optics:{Fo1:'SR'}} as never));e.cables.push(cab('1','a','Fo1','z','Fo1','om4-lc-lc','fiber'));
 assert.match(portDetail(e,undefined,'a','Fo1')!.phy.media,/^(10|25)GBASE-SR$/,'Arista prints IEEE PMD names');assert.match(portDetail(e,undefined,'a','Fo1')!.hw.bia,/^28:99:3a:/,'Arista OUI');});

test('CLI follow-ups: vendor short names, clear counters, PoE on every PoE model, BPDU counts',async()=>{
 const {clearCounters}=await import('../src/cli/physical.ts');
 const b=planScenario('dual-isp-campus').board,s1=b.devices.find(x=>x.name==='D-SW1')!;const p=portDetail(b,undefined,s1.id,'Cu3')!;
 assert.equal(p.shortName,'Gi1/0/3');const d=p.stp!.perVlan[0];assert.ok(d.bpdu.sent>0||d.bpdu.received>0);
 clearCounters(s1,'Cu3');const q=portDetail(b,undefined,s1.id,'Cu3')!;assert.notEqual(q.counters.lastClearing,'never');assert.ok(q.counters.inPackets<=p.counters.inPackets);
 const e=blank();e.devices.push(SW('a',0,'c9200l-24p-4x'),{...make('phone',1),id:'ph',name:'PH',modelKey:'cp-8841'} as Device);e.cables.push(cab('1','a','Cu1','ph','Cu1'));
 const pp=portDetail(e,undefined,'a','Cu1')!;assert.ok(pp.poe?.capable,'c9200l-24p-4x is PoE+');assert.equal(pp.poe?.standard,'802.3at');
 const n=blank();n.devices.push(SW('a',0,'nexus-9336c-fx2'),SW('z',1,'nexus-9336c-fx2'));n.cables.push(cab('1','a','Fo1','z','Fo1','qsfp28-dac','fiber',{lengthM:1}));assert.match(portDetail(n,undefined,'a','Fo1')!.shortName,/^Eth1\//);});

test('v41 QA: one cable length everywhere (card row, card TDR, CLI TDR within ±1 m), through patch panels; CDP letters match the card',async()=>{
 const {tdrReading,cdpCapabilities,cdpCapabilityLetters}=await import('../src/net/portDetail.ts');const {tdrOf}=await import('../src/cli/physical.ts');
 for(const b of [planScenario('campus').board,LAB_PRESETS.find(l=>l.id==='campus')!.make()]){let n=0;
  for(const c of b.cables){if(c.media!=='copper'||!String(c.type??'cat').startsWith('cat'))continue;const d=b.devices.find(x=>x.id===c.a.device)!;if(d.kind==='patch')continue;
   const p=portDetail(b,undefined,d.id,c.a.port)!;const L=p.phy.cable!.lengthM;const t=tdrReading(b,d.id,c.a.port),cli=tdrOf(b,d,c.a.port);
   assert.equal(t.lengthM,Math.max(1,Math.round(L)),'TDR = card length');assert.equal(cli.lengthM,t.lengthM,'CLI TDR = card TDR');for(const x of cli.pairs)assert.ok(Math.abs(x.lengthM-L)<=1.5,`pair ±1 m (${x.lengthM} vs ${L})`);
   if(p.phy.cable!.viaPanels.length){assert.ok(p.phy.cable!.segmentsM!.length>1);assert.ok(Math.abs(p.phy.cable!.segmentsM!.reduce((s,v)=>s+v,0)-L)<0.3,'channel = sum of segments');}
   if(++n>40)break;}}
 const core=planScenario('campus').board.devices.find(d=>d.kind==='switch'&&d.net?.ipRouting)!;assert.deepEqual(cdpCapabilities(core),['Router','Switch','IGMP']);assert.equal(cdpCapabilityLetters(core),'R S I');});
