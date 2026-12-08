import test from 'node:test';
import assert from 'node:assert/strict';
import {planNetwork,defaultRequest} from '../src/planner/index.ts';
import {buildGuide,stepsDoneOnBoard,levelStartSummary,phaseLabel,simpleBuild} from '../src/planner/guide.ts';
import {liveSuggestion,deviceChecklist,isWifiClient} from '../src/liveGuide.ts';
import {explainChange} from '../src/learn/moments.ts';
import {glossTerms,firstUse,guideGlosses} from '../src/learn/glossary.ts';
import {TOUR_STEPS,TOUR_FOOTER} from '../src/learn/tour.ts';
import {LAB_PRESETS} from '../src/labs.ts';

const home=()=>{const p=planNetwork(defaultRequest('home'),{unconfigured:true});const t=planNetwork(defaultRequest('home'));return {board:p.board,target:t.board,steps:t.buildGuide!};};

test('A1: Wi-Fi laptops are never told to plug in a cable',()=>{
 const {board,target}=home();
 for(const b of [board,target])for(const v of ['builder','dc'] as const){const s=liveSuggestion(b,{view:v});assert.doesNotMatch(s.title+s.body,/LAPTOP-\d+ isn't connected|Plug .* into .*LAPTOP/,`${v}: ${s.title}`);}
 const s=liveSuggestion(board,{});assert.match(s.title,/Wi-Fi/);assert.match(s.body,/no cable/);
 for(const d of board.devices.filter(x=>isWifiClient(x,board))){const l=deviceChecklist(board,d);assert.ok(!l.some(i=>/^Cable/.test(i.label)),d.name);assert.ok(l.some(i=>/Wi-Fi/.test(i.label)),d.name);}
 const laptop=target.devices.find(d=>d.name==='LAPTOP-1')!;assert.ok(deviceChecklist(target,laptop).some(i=>i.label==='On Wi-Fi HOME'&&i.done));
});

test('A2/A3/A5/A6: home guide — honest start state, ISP edge, hands-on first, consumer wording',()=>{
 const {board,steps}=home();
 const done=stepsDoneOnBoard(board,steps);
 for(const ph of ['rack','power','cable'])assert.ok(steps.every((s,i)=>s.phase!==ph||!s.check||done.has(i)),`${ph} steps already true on the pre-cabled build are detected`);
 const msg=levelStartSummary(board,steps);assert.match(msg,/Already placed, powered, cabled \(6 links\)/);assert.match(msg,/First task: /);assert.doesNotMatch(msg,/Every device is placed and cabled/);
 const drop=steps.find(s=>/ISP fiber drop/.test(s.title))!;assert.ok(drop,'ISP drop step');assert.match(drop.ui!.join(' '),/ISP fiber → ISP ONT \(carrier\) PON · SC\/APC/);assert.doesNotMatch(drop.ui!.join(' '),/Ethernet0|Te0\/0\/4/);
 assert.match(drop.title,/^ISP fiber drop to the ONT \(your ISP installs it\)$/);assert.equal(drop.device,undefined,'no "Open CLI" on the carrier side');
 const ont=steps.find(s=>s.title==="Connect the ONT to the router's WAN (Internet) port")!;assert.ok(ont);assert.match(ont.ui!.join(' '),/LAN 1 → Wi-Fi router WAN · Internet · Cat6/);
 for(const s of steps.filter(x=>x.phase==='cable'))assert.doesNotMatch(s.verify??'',/lldp|show interfaces/,`home verify is consumer-level: ${s.title}`);
 assert.ok(simpleBuild(board));const firstExtra=steps.findIndex(s=>s.extra);assert.ok(firstExtra>0&&steps.slice(firstExtra).every(s=>s.extra),'pro-install extras come last');
 assert.ok(steps.filter(s=>s.extra).some(s=>/BOM|TIA-606|Burn-in/.test(s.title)));assert.ok(!steps.filter(s=>!s.extra).some(s=>/BOM|Burn-in|handover/i.test(s.title)));
 assert.equal(phaseLabel('console',board),'Connect to manage it');
 assert.ok(!steps.some(s=>/Adopt Wi-Fi router in its management app/.test(s.title)));assert.ok(steps.some(s=>/Set up Wi-Fi router in its web page or app/.test(s.title)));
 const big=planNetwork(defaultRequest('commercial'));assert.equal(simpleBuild(big.board),false);assert.ok(!big.buildGuide!.some(s=>s.extra));
});

test('A6: glossary explains jargon once, on first use',()=>{
 const t=glossTerms('Check the BOM, label per TIA-606, then adopt the switch; NAT and DHCP on the router; ONT PON light green');
 for(const term of ['BOM','TIA-606','adopt','NAT','DHCP','ONT','PON port'])assert.ok(t.some(g=>g.term===term),term);
 const f=firstUse(['VLAN 10 for staff','VLAN 20 for voice and DHCP']);assert.ok(f[0].some(g=>g.term==='VLAN'));assert.ok(!f[1].some(g=>g.term==='VLAN'));assert.ok(f[1].some(g=>g.term==='DHCP'));
 const {steps}=home();const gl=guideGlosses(steps).flat().map(g=>g.term);for(const term of ['ONT','SSID','DHCP','NAT'])assert.ok(gl.includes(term),`home guide glosses ${term}`);
 assert.equal(new Set(gl).size,gl.length,'each term glossed once per guide');
 assert.match(glossTerms('PDU A')[0].short,/never a PDU/,'PDU means power; the packet tool is a "test ping"');
});

test('A10: consumer router card is one sentence, two facts, no subinterface jargon',()=>{
 const {board,target}=home();const r=board.devices.find(d=>d.name==='Wi-Fi router')!,t=target.devices.find(d=>d.id===r.id)!;
 const after={...board,devices:board.devices.map(d=>d.id===r.id?{...d,net:structuredClone(t.net)}:d)};
 const c=explainChange(board,after,r.id)!;assert.ok(c);
 assert.match(c.title,/^Your Wi-Fi router now has an internet address and a home network$/);assert.doesNotMatch(c.title+c.what+(c.details??[]).join(' '),/Subinterface|\.\d+ for VLAN/);
 assert.ok(c.what.split('; ').length<=2);
});

test('A11/A17/A18/A22: wording — device tray, lab messages, no Tidy layout in DC, tour exit hint',()=>{
 const empty={version:1 as const,devices:[],racks:[],cables:[]};assert.match(liveSuggestion(empty,{}).body,/device tray.*Connections tab/);assert.doesNotMatch(liveSuggestion(empty,{}).body,/equipment library|palette/);
 const g=LAB_PRESETS.find(l=>l.id==='gb300-pod')!.make();const s=liveSuggestion(g,{view:'dc'});assert.doesNotMatch(s.body,/Tidy layout/);assert.ok(!s.actions.some(a=>a.kind==='tidy'));
 assert.ok(liveSuggestion(g,{view:'builder'}).actions.some(a=>a.kind==='tidy'));
 assert.doesNotMatch(LAB_PRESETS.find(l=>l.id==='meta-pod')!.message,/Open Data Center/);assert.match(LAB_PRESETS.find(l=>l.id==='routing')!.message,/test ping/);
 assert.match(TOUR_STEPS[0].body,/Esc/);assert.equal(TOUR_FOOTER,'Esc to exit');
});

test('QA33f: guide steps tick from real board state; laptops join Wi-Fi only by hand; badge needs verify steps',async()=>{
 const {guideVerified,stepsDoneOnBoard,buildGuide:bg}=await import('../src/planner/guide.ts');
 const {wifiScan,wifiConnect,wifiForget,hasWifiNic,runHostCommand}=await import('../src/hostShell.ts');
 const {createNetRuntime}=await import('../src/net/engine.ts');
 const {wifiAssociations}=await import('../src/net/topology.ts');
 const c=await import('../src/learn/career.ts');
 const t=planNetwork(defaultRequest('home'));const steps=t.buildGuide!;void bg;
 const {learnerWifi}=await import('../src/net/wifiClient.ts');
 const u=learnerWifi(planNetwork(defaultRequest('home'),{unconfigured:true}).board);
 // no auto-join on a learner-built level
 assert.equal(wifiAssociations(u).filter(a=>a.ap).length,0,'learner-built level: laptops do not auto-join');assert.ok(wifiAssociations(planNetwork(defaultRequest('home')).board).filter(a=>a.ap).length>=2,'automated builds keep auto-join');
 const lap=u.devices.find(d=>d.name==='LAPTOP-1')!;assert.ok(hasWifiNic(lap));
 const s=liveSuggestion(u,{device:lap.id});assert.match(s.title,/wi-fi/i);assert.doesNotMatch(s.title+s.body,/Cat6|isn't connected/);
 // the finished design: every check-bearing hands-on step passes (DHCP leases, Wi-Fi joined, verify pings)
 const done=stepsDoneOnBoard(t.board,steps);
 const dhcp=steps.map((x,i)=>[x,i] as const).filter(([x])=>/get an address by DHCP|join Wi-Fi/.test(x.title));assert.ok(dhcp.length>=4);
 for(const [x,i] of dhcp)assert.ok(done.has(i),`${x.title}: ${x.check!(t.board).detail}`);
 const v=guideVerified(t.board,steps);assert.ok(v.total>=2);assert.ok(v.ok,v.failing.join('; '));
 assert.equal(guideVerified(u,steps).ok,false,'factory board fails the verify pings');
 // a blocked check never passes on a broken network
 const blk=steps.find(x=>/Verify it's blocked/.test(x.title));if(blk)assert.equal(blk.check!(u).ok,false);
 // Wi-Fi app on a board with the SSIDs on the air: scan, wrong key, right key → associated + DHCP; forget
 const air={...t.board,devices:t.board.devices.map(d=>d.id===lap.id?{...d,net:{host:{mode:'dhcp' as const}}}:d)};
 const nets=wifiScan(air,air.devices.find(d=>d.id===lap.id)!);assert.ok(nets.some(n=>n.ssid==='HOME'&&n.security!=='open'));
 const rt=createNetRuntime(),me=air.devices.find(d=>d.id===lap.id)!;
 assert.equal(wifiConnect(air,rt,me,'HOME','wrong-pass').ok,false);
 const ok=wifiConnect(air,rt,me,'HOME',lap.net?.wifi?.psk??t.board.devices.find(d=>d.id===lap.id)!.net!.wifi!.psk);assert.ok(ok.ok,ok.message);
 const ji=steps.findIndex(x=>x.title==='LAPTOP-1: join Wi-Fi HOME');assert.ok(steps[ji].check!(ok.board).ok,'guide join step ticks');
 const di=steps.findIndex(x=>x.title==='LAPTOP-1: get an address by DHCP (over Wi-Fi)');assert.ok(steps[di].check!(ok.board).ok,'DHCP step ticks after connecting');
 assert.equal(steps[ji].check!(wifiForget(ok.board,ok.board.devices.find(d=>d.id===lap.id)!)).ok,false);
 assert.match(runHostCommand(air,rt,lap.id,'netsh wlan show networks').output,/SSID 1 : /);
 assert.match(steps[ji].ui!.join(' '),/Desktop → Wi-Fi → HOME → Connect/);
 // badge needs verify
 let p:import('../src/learn/career.ts').CareerProgress={exercises:{}};p=c.startLevel(p,'home',1);
 const st={level:'home' as const,objectives:[],done:0,total:0,complete:true};
 p=c.recordLevel(p,st,{now:2,verified:false,assistedSteps:0,totalSteps:26});assert.equal(p.career!.levels.home!.completedAt,undefined,'objectives alone are not enough');assert.equal(c.badgeEarned(p,'home'),false);
 p=c.recordLevel(p,st,{now:3,verified:true,assistedSteps:0,totalSteps:26});assert.equal(c.badgeEarned(p,'home'),true);
 // glossary partials
 const {glossTerms}=await import('../src/learn/glossary.ts');
 for(const [txt,term] of [['NAT on the router','NAT'],['LAPTOP-1: get an address by DHCP (over Wi-Fi)','DHCP over Wi-Fi'],["Verify it's blocked: Guest → PC 1",'blocked check']] as const)assert.ok(glossTerms(txt).some(g=>g.term===term),term);
});

test('POLISH37 LRN-3/5/6: plain step titles, consumer router menu names, plug-in step for the unmanaged switch',()=>{
 const {steps}=home();const t=steps.map(s=>s.title).join(' | ');
 assert.doesNotMatch(t,/\(\d+\)|\(carrier\)|\(unmanaged\)/,'no "(3)" counts or descriptive suffixes in titles');
 assert.ok(steps.some(s=>/^Patch \d+ devices into Home switch$/.test(s.title)));
 const sw=steps.find(s=>s.plugIn)!;assert.ok(sw,'plug-in step');assert.doesNotMatch(sw.why,/VLAN|adopt/i,'no jargon for a beginner');
 const r=steps.find(s=>/Set up Wi-Fi router/.test(s.title))!;const ui=r.ui!.join(' ; ');assert.match(ui,/^Internet \(WAN\): static/);assert.match(ui,/Guest network/);assert.doesNotMatch(ui,/Interface Ethernet|VLAN 30/);
});
