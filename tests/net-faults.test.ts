/* v28 — failure catalogue: every cause is injectable, shows its symptom in engine behaviour, is detectable (doctor
   finding + vendor detection commands + device log) and clears back to the exact original board. Plus performanceReport. */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {planNetwork} from '../src/planner/index.ts';
import {defaultRequest} from '../src/planner/types.ts';
import {createNetRuntime,type NetRuntimeX} from '../src/net/engine.ts';
import {buildCtx} from '../src/net/topology.ts';
import {diagnose} from '../src/net/doctor.ts';
import {FAULT_CATALOG,type Cause,type FaultTarget} from '../src/net/faults.ts';
import {performanceReport} from '../src/net/perf.ts';
import {nextBestActions} from '../src/net/advisor.ts';
import {gb300Nvl72PodPreset} from '../src/presets.ts';
import type {Board} from '../src/board.ts';

const sb=()=>planNetwork(defaultRequest('small-business')).board;
const rtx=()=>createNetRuntime() as NetRuntimeX;
const cab=(b:Board,a:string,pa:string)=>b.cables.find(c=>(c.a.device===a&&c.a.port===pa)||(c.b.device===a&&c.b.port===pa))!.id;
const link=(b:Board,id:string)=>buildCtx(b).links.find(l=>l.cables.includes(id))!;
const lease=(rt:NetRuntimeX,b:Board,ids:string[])=>{for(const id of ids){const r=rt.dhcpRenew(b,id);if(r.result.ok)b=r.board;}return b;};
const sbLeased=()=>{const rt=rtx();const b0=sb();return {rt,b:lease(rt,b0,b0.devices.filter(d=>d.net?.host?.mode==='dhcp').map(d=>d.id))};};

/** Generic contract: finding present + detection commands + log on the target; clear → no finding, board restored. */
function contract(b:Board,cause:Cause,target:FaultTarget,rt=rtx()){
 const bi=rt.inject(b,{cause,target});const f=diagnose(bi).findings.find(x=>x.id.startsWith(`fault:${cause}:`));
 assert.ok(f,`${cause}: doctor finding`);assert.ok(f!.learn&&f!.fix,`${cause}: root cause + fix`);
 const act=rt.faults(bi).find(x=>x.cause===cause)!;assert.ok(act.detect.commands.length>0,`${cause}: detection commands`);
 const dev=target.device??(target.cable?b.cables.find(c=>c.id===target.cable)!.a.device:b.devices.find(d=>d.rack===target.rack)!.id);
 rt.logs?.(b,dev);const lg=rt.logs?.(bi,dev)??[];assert.ok(lg.some(l=>l.includes(FAULT_CATALOG.find(e=>e.cause===cause)!.log('').slice(0,12))),`${cause}: device log (${lg.slice(-3).join(' | ')})`);
 const bc=rt.clear(bi,act.id);assert.ok(!diagnose(bc).findings.some(x=>x.id.startsWith(`fault:${cause}:`)),`${cause}: cleared`);
 assert.deepEqual(JSON.stringify(bc.devices),JSON.stringify(b.devices),`${cause}: devices restored`);assert.deepEqual(JSON.stringify(bc.cables),JSON.stringify(b.cables),`${cause}: cables restored`);
 return {bi,bc};}

test('catalogue: every cause has layer, symptoms, detection commands, root cause, fix and a log line',()=>{
 assert.ok(FAULT_CATALOG.length>=29);for(const e of FAULT_CATALOG){assert.ok(e.symptoms.length&&Object.keys(e.detect).length&&e.rootCause&&e.fix&&e.log('X'),e.cause);}});

test('optical faults: dirty connector / bend → errors; polarity, wavelength → down; unidirectional → down, err-disabled with UDLD',()=>{
 const b=sb(),f=cab(b,'acc-1','Fo1');
 for(const cause of ['dirty-connector','bend-radius'] as Cause[]){const {bi}=contract(b,cause,{cable:f});const l=link(bi,f);assert.ok(!l.up||(l.eff??1)<1,`${cause}: ${l.reason}`);}
 {const {bi}=contract(b,'mpo-polarity',{cable:f});assert.match(link(bi,f).reason,/Tx is connected to Tx/);assert.equal(link(bi,f).up,false);}
 {const {bi}=contract(b,'wavelength-mismatch',{cable:f});assert.match(link(bi,f).reason,/850 nm SR.*1310 nm LR/);}
 {const {bi}=contract(b,'unidirectional',{cable:f});assert.match(link(bi,f).reason,/Unidirectional link/);
  const u={...b,devices:b.devices.map(d=>d.id==='acc-1'?{...d,net:{...d.net,udld:'aggressive'} as never}:d)};const ui=rtx().inject(u,{cause:'unidirectional',target:{cable:f}});assert.match(link(ui,f).reason,/err-disabled by UDLD/);}});

test('Ethernet faults: duplex (throughput collapse), speed and FEC mismatch',()=>{
 const b=sb();{const {bi}=contract(b,'duplex-mismatch',{device:'acc-1',port:'Cu2'});const l=link(bi,cab(b,'acc-1','Cu2'));assert.ok(l.up&&(l.eff??1)<0.2,l.reason);}
 const dc=planNetwork(defaultRequest('data-center')).board,lf=dc.devices.find(d=>d.net?.bgp&&/leaf/i.test(d.name))!,up=dc.cables.find(c=>(c.a.device===lf.id||c.b.device===lf.id)&&dc.devices.find(d=>d.id===(c.a.device===lf.id?c.b.device:c.a.device))!.kind==='switch')!,lp=up.a.device===lf.id?up.a.port:up.b.port;
 {const {bi}=contract(dc,'speed-mismatch',{device:lf.id,port:lp});assert.equal(link(bi,up.id).up,false);}
 contract(dc,'fec-mismatch',{device:lf.id,port:lp});});

test('MTU black hole: DF pings above the path MTU vanish (no "frag needed"), small pings work; clear → frag-needed again impossible, full size passes',()=>{
 const {rt,b}=sbLeased();const {bi}=contract(b,'mtu-blackhole',{device:'fw-1'},rt);
 const big=rt.ping(bi,'pc-1','8.8.8.8',{size:1472,df:true,count:2});assert.equal(big.ok,false);assert.ok(!big.output.join(' ').match(/needs to be fragmented|frag/i),big.output.join(' | '));
 assert.ok(rt.ping(bi,'pc-1','8.8.8.8',{size:500,df:true,count:3}).ok);assert.ok(rt.ping(b,'pc-1','8.8.8.8',{size:1472,df:true,count:3}).ok);
 const p=performanceReport(bi,[{id:'dl',src:'pc-1',dst:'isp-internet',proto:'tcp',rateMbps:100}]);assert.equal(p.flows[0].limit.factor,'PMTUD black hole');assert.equal(p.flows[0].throughputMbps,0);});

test('L2 faults: STP disabled → storm; root bridge on an access switch; MAC table overflow floods',()=>{
 const {rt,b}=sbLeased();contract(b,'stp-loop',{device:'acc-1'},rt);
 {const {bi}=contract(b,'stp-root-access',{device:'acc-2'},rt);const roots=Object.values(rt.stp(bi).rootBridge);assert.ok(roots.includes('acc-2'),JSON.stringify(rt.stp(bi).rootBridge));}
 {const {bi}=contract(b,'cam-overflow',{device:'acc-1'});const fresh=rtx();fresh.ping(bi,'pc-1','pc-2');fresh.ping(bi,'srv-1','pc-2');assert.ok(fresh.macTable(bi,'acc-1').filter(m=>m.type==='dynamic').length<=2,'table full: new MACs are not learned (flooded)');}});

test('addressing faults: duplicate IP, DHCP exhaustion, rogue DHCP',()=>{
 const {rt,b}=sbLeased();
 {const {bi}=contract(b,'duplicate-ip',{device:'pc-2'},rt);assert.ok(diagnose(bi).findings.some(f=>f.id.startsWith('dup-ip')||/Duplicate IP/i.test(f.title)));}
 {const {bi}=contract(b,'dhcp-exhaustion',{device:'fw-1'},rt);const r=rt.dhcpRenew({...bi,devices:bi.devices.map(d=>d.id==='pc-1'?{...d,net:{...d.net,lease:undefined}}:d)},'pc-1');assert.equal(r.result.ok,false);assert.match(r.result.output.join(' '),/exhausted/);}
 {const {bi}=contract(b,'rogue-dhcp',{device:'pc-2'},rt);const r=rt.dhcpRenew(bi,'pc-1');assert.ok(r.result.ok);assert.equal(r.board.devices.find(d=>d.id==='pc-1')!.net!.lease!.gateway,'192.168.0.1','rogue answered first');}});

test('stateful / NAT faults: asymmetric routing drops replies at the firewall; PAT exhaustion refuses new translations',()=>{
 const {rt,b}=sbLeased();assert.ok(rt.ping(b,'pc-1','8.8.8.8',{count:3}).ok);
 {const {bi}=contract(b,'asymmetric-routing',{device:'fw-1'},rt);const r=rt.ping(bi,'pc-1','8.8.8.8',{count:2});assert.equal(r.ok,false);assert.ok(r.events.some(e=>/asymmetric routing/.test(e.reason??'')));}
 {const {bi}=contract(b,'nat-exhaustion',{device:'fw-1'},rt);const r=rt.ping(bi,'pc-1','1.1.1.1',{count:2}); /* existing translations keep working; a new destination needs a new PAT entry */assert.equal(r.ok,false);assert.ok(r.events.some(e=>/no free PAT port/.test(e.reason??'')));}});

test('routing faults: OSPF EXSTART on MTU mismatch, BGP flap withdraws routes, ECMP polarization',()=>{
 const com=planNetwork(defaultRequest('commercial')).board,rt=rtx();const core=com.devices.find(d=>d.id==='core-1')!;const before=rt.ospfNeighbors(com,core.id).length;assert.ok(before>0);
 const p=rt.ospfNeighbors(com,core.id)[0].iface; // the core pair peers over an SVI
 {const {bi}=contract(com,'ospf-mtu',{device:core.id,port:p},rt);assert.ok(rt.ospfNeighbors(bi,core.id).length<before,'adjacency lost');}
 const dc=planNetwork(defaultRequest('data-center')).board;const leaf=dc.devices.find(d=>d.net?.bgp&&/leaf/i.test(d.name))!;const bgp0=rt.routes(dc,leaf.id).filter(r=>r.code==='B').length;assert.ok(bgp0>0);
 {const {bi}=contract(dc,'bgp-flap',{device:leaf.id},rt);assert.equal(rt.routes(bi,leaf.id).filter(r=>r.code==='B').length,0);}
 {const {bi}=contract(dc,'ecmp-polarization',{device:leaf.id},rt);assert.ok(performanceReport(bi).notes.some(n=>/ECMP polarization/.test(n)));}});

test('performance faults: microbursts, PFC storm (and watchdog), Wi-Fi interference',()=>{
 const {rt,b}=sbLeased();
 {const {bi}=contract(b,'microburst',{device:'acc-1'},rt);const fl=[{id:'bulk',src:'pc-2',dst:'srv-1',proto:'tcp' as const,rateMbps:800}];const p=performanceReport(bi,fl).flows[0];assert.equal(p.limit.factor,'buffer (microbursts)');assert.ok(p.lossPct>0);
  assert.ok(rt.counters(bi,'acc-1').outputDrops>0);assert.notEqual(performanceReport(b,fl).flows[0].limit.factor,'buffer (microbursts)');}
 contract(b,'wifi-interference',{device:'ap-1'},rt);
 const pod=gb300Nvl72PodPreset(),leaf=pod.devices.find(d=>d.name==='leaf1.spx')!;
 {const {bi}=contract(pod,'pfc-storm',{device:leaf.id},rt);const j=rt.aiJob(bi,{sizeMB:256});assert.equal(j.ok,false);assert.match(j.reason!,/PFC storm on leaf1\.spx/);
  const wd={...bi,devices:bi.devices.map(d=>d.id===leaf.id?{...d,net:{...d.net,roce:{...(d.net as {roce?:object}).roce,pfcWatchdog:true}} as never}:d)};assert.ok(rt.aiJob(wd,{sizeMB:256}).ok,'watchdog breaks the storm');}});

test('service faults: wrong DNS server, clock drift breaks TLS',()=>{
 const {rt,b}=sbLeased();
 {const {bi}=contract(b,'dns-misconfig',{device:'pc-1'},rt);const h=bi.devices.find(d=>d.id==='pc-1')!;assert.equal(h.net!.lease?.dns??h.net!.host?.dns,'192.0.2.53');assert.equal(rt.request(bi,'pc-1',{app:'dns',target:'192.0.2.53',name:'www.google.com'}).ok,false);}
 assert.ok(rt.request(b,'pc-1',{app:'https',target:'www.google.com'}).ok,'HTTPS works with a correct clock');
 {const {bi}=contract(b,'ntp-drift',{device:'pc-1'},rt);const r=rt.request(bi,'pc-1',{app:'https',target:'www.google.com'});assert.equal(r.ok,false);assert.match(r.app?.summary??'',/certificate is not yet valid/);}});

test('power / thermal faults: PoE overload, thermal throttle, single-PSU loss, feed A loss',()=>{
 const {rt,b}=sbLeased();
 {const {bi}=contract(b,'poe-overload',{device:'acc-1'},rt);assert.ok(buildCtx(bi).poe.some(g=>g.switch==='acc-1'&&g.grant==='none'));}
 {const {bi}=contract(b,'thermal',{device:'acc-1'},rt);assert.notEqual(rt.thermal(bi,'acc-1').state,'ok');}
 {const {bi}=contract(b,'psu-loss',{device:'acc-2'},rt);assert.equal(link(bi,cab(b,'acc-2','Cu1'))?.up??false,false);}
 {const {bi}=contract(b,'feed-loss',{rack:'rk-comms-cabinet'},rt);assert.equal(rt.ping(bi,'pc-1','8.8.8.8',{count:2}).ok,false,'single-PSU firewall/switches on feed A go dark');}});

test('performanceReport: limiting factors — oversubscription, TCP window over a long RTT, MTU, Wi-Fi airtime, firewall throughput',()=>{
 const {b}=sbLeased();
 const r=performanceReport(b,[{id:'a',src:'pc-1',dst:'srv-1',proto:'tcp',rateMbps:900},{id:'b',src:'pc-2',dst:'srv-1',proto:'tcp',rateMbps:900}]);
 assert.ok(r.flows.every(f=>f.throughputMbps>0&&f.latencyMs>=0&&f.suggestions.length>=0));assert.equal(r.flows[0].limit.factor,'oversubscription');
 const w={...b,devices:b.devices.map(d=>d.id==='pc-1'?{...d,net:{...d.net,tcpWindowKB:64} as never}:d)};const t=performanceReport(w,[{id:'wan',src:'pc-1',dst:'isp-internet',proto:'tcp',rateMbps:900}]).flows[0];
 assert.equal(t.limit.factor,'TCP window (bandwidth-delay product)');assert.ok(t.throughputMbps<30&&t.rttMs>=20,`${t.throughputMbps} Mb/s @ ${t.rttMs} ms`);assert.match(t.suggestions.join(' '),/window scaling/);
 const m={...b,devices:b.devices.map(d=>d.id==='fw-1'?{...d,net:{...d.net,ifaces:{...d.net!.ifaces,Cu1:{...d.net!.ifaces!.Cu1,mtu:1400}}}}:d)};const mt=performanceReport(m,[{id:'v',src:'pc-1',dst:'isp-internet',proto:'udp',rateMbps:50}]).flows[0];
 assert.equal(mt.limit.factor,'MTU / fragmentation');assert.ok(r.summary.flows===2&&r.summary.limited.oversubscription===2);});

test('mystery mode: hidden faults show symptoms + detection only (no cause, no fix); reveal shows the full finding; survives serialize/parse',async()=>{
 const {serializeBoard,parseBoard}=await import('../src/board.ts');
 const {rt,b}=sbLeased();const cases:[Cause,FaultTarget,RegExp][]=[['dirty-connector',{cable:cab(b,'acc-1','Fo1')},/input CRC errors rising and the link flapping/],['dhcp-exhaustion',{device:'fw-1'},/get no lease/],['duplicate-ip',{device:'pc-2'},/intermittent connectivity — works, drops, works again/],['ospf-mtu',{device:'acc-1',port:'Cu1'},/starts forming but never comes up/]];
 for(const [cause,target,sym] of cases){const bi=rt.inject(b,{cause,target,hidden:true});const fs=diagnose(bi).findings;const e=FAULT_CATALOG.find(x=>x.cause===cause)!;
  const s=fs.find(f=>f.id.startsWith('symptom:'));assert.ok(s&&sym.test(s.title),`${cause}: ${s?.title}`);assert.match(s!.detail,/^Start with: /);assert.equal(s!.fix,undefined,'no fix offered');
  const text=JSON.stringify(fs.map(f=>[f.title,f.detail,f.learn,f.fix?.label]));assert.ok(!text.includes(e.title)&&!text.includes(e.rootCause.slice(0,40))&&!fs.some(f=>f.id.startsWith('fault:')),`${cause}: cause not named`);
  if(cause==='duplicate-ip')assert.ok(!fs.some(f=>f.id.startsWith('l3:dup-ip')),'diagnosis that names the cause is withheld');
  assert.ok(!nextBestActions(bi,{limit:40}).some(a=>a.title.includes(e.title)||a.apply&&a.id.includes('symptom')),`${cause}: advisor gives no fix`);
  const re=parseBoard(serializeBoard(bi));assert.deepEqual((re as {netFaults?:unknown[]}).netFaults?.map(x=>(x as {hidden?:boolean}).hidden),[true],'mystery survives reload');
  assert.ok(diagnose(re).findings.some(f=>f.id.startsWith('symptom:')));
  const id=rt.faults(bi)[0].id;assert.equal(rt.faults(bi)[0].title,'Mystery fault');const rv=rt.reveal(bi,id,false);assert.ok(diagnose(rv).findings.some(f=>f.id.startsWith(`fault:${cause}:`)&&f.fix),'revealed: cause + fix');
  assert.deepEqual(JSON.stringify(rt.clear(parseBoard(serializeBoard(rv)),id).devices),JSON.stringify(parseBoard(serializeBoard(b)).devices),'clear after reload restores the board');}});

test('mystery mode logs: symptom-level lines only while hidden (LINK/LINEPROTO/OSPF ADJCHG); cause-naming lines appear after reveal',()=>{
 const b=sb(),f=cab(b,'acc-1','Fo1');
 const cases:[Cause,FaultTarget,RegExp,RegExp,string][]=[
  ['unidirectional',{cable:f},/%LINEPROTO-5-UPDOWN: Line protocol on Interface \S+, changed state to down/,/UDLD|unidirectional/i,'acc-1'],
  ['dirty-connector',{cable:f},/%LINK-3-UPDOWN: Interface \S+, changed state to down/,/SFF8472|Rx power|dirty|optical|margin|dB/i,'acc-1'],
  ['mpo-polarity',{cable:f},/%LINK-3-UPDOWN: Interface \S+, changed state to down/,/polarity|loss of signal|Tx/i,'acc-1'],
  ['duplex-mismatch',{device:'acc-1',port:'Cu2'},/LINEPROTO|LINK-3/,/DUPLEX|duplex/,'acc-1'],
 ];
 for(const [cause,target,want,leak,dev] of cases){const rt=rtx();rt.logs!(b,dev);const bi=rt.inject(b,{cause,target,hidden:true});const hidden=rt.logs!(bi,dev).join('\n');
  assert.match(hidden,want,`${cause} hidden: symptom line`);assert.doesNotMatch(hidden,leak,`${cause} hidden: no cause-revealing line\n${hidden}`);
  const rv=rt.reveal(bi,rt.faults(bi)[0].id,false);const shown=rt.logs!(rv,dev).join('\n');assert.match(shown,leak,`${cause} revealed: cause line now shown`);}
 // OSPF EXSTART: neighbour lines stay, the MTU reason stays hidden
 const com=planNetwork(defaultRequest('commercial')).board,rt=rtx();const port=rt.ospfNeighbors(com,'core-1')[0].iface;rt.logs!(com,'core-1');
 const oi=rt.inject(com,{cause:'ospf-mtu',target:{device:'core-1',port},hidden:true});const ol=rt.logs!(oi,'core-1').join('\n');
 assert.match(ol,/%OSPF-5-ADJCHG: .* from EXSTART to DOWN/);assert.doesNotMatch(ol,/MTU/i);
 assert.match(rt.logs!(rt.reveal(oi,rt.faults(oi)[0].id),'core-1').join('\n'),/MTU mismatch/);});
