import test from 'node:test';
import assert from 'node:assert/strict';
import {planNetwork,defaultRequest} from '../src/planner/index.ts';
import {buildGuide,stepsDoneOnBoard,levelStartSummary,phaseLabel,simpleBuild} from '../src/planner/guide.ts';
import {liveSuggestion,deviceChecklist,isWifiClient} from '../src/liveGuide.ts';
import {explainChange} from '../src/learn/moments.ts';
import {glossTerms,firstUse,guideGlosses} from '../src/learn/glossary.ts';
import {TOUR_STEPS,TOUR_FOOTER} from '../src/learn/tour.ts';
import {LAB_PRESETS} from '../src/labs.ts';

const home=()=>{const p=planNetwork(defaultRequest('home'),{unconfigured:true});const t=planNetwork(defaultRequest('home'));return {board:p.board,target:t.board,steps:buildGuide(t.board,t.probes??[])};};

test('A1: Wi-Fi laptops are never told to plug in a cable',()=>{
 const {board,target}=home();
 for(const b of [board,target])for(const v of ['builder','dc'] as const){const s=liveSuggestion(b,{view:v});assert.doesNotMatch(s.title+s.body,/LAPTOP-\d+ isn't connected|Plug .* into .*LAPTOP/,`${v}: ${s.title}`);}
 const s=liveSuggestion(board,{});assert.match(s.title,/Wi-Fi HOME/);assert.match(s.body,/no cable/);
 for(const d of board.devices.filter(isWifiClient)){const l=deviceChecklist(board,d);assert.ok(!l.some(i=>/^Cable/.test(i.label)),d.name);assert.ok(l.some(i=>/Wi-Fi/.test(i.label)),d.name);}
 const laptop=target.devices.find(d=>d.name==='LAPTOP-1')!;assert.ok(deviceChecklist(target,laptop).some(i=>i.label==='On Wi-Fi HOME'&&i.done));
});

test('A2/A3/A5/A6: home guide — honest start state, ISP edge, hands-on first, consumer wording',()=>{
 const {board,steps}=home();
 const done=stepsDoneOnBoard(board,steps);
 for(const ph of ['rack','power','cable'])assert.ok(steps.every((s,i)=>s.phase!==ph||!s.check||done.has(i)),`${ph} steps already true on the pre-cabled build are detected`);
 const msg=levelStartSummary(board,steps);assert.match(msg,/Already placed, powered, cabled \(6 links\)/);assert.match(msg,/First task: /);assert.doesNotMatch(msg,/Every device is placed and cabled/);
 const drop=steps.find(s=>/ISP fiber drop/.test(s.title))!;assert.ok(drop,'ISP drop step');assert.match(drop.ui!.join(' '),/ISP fiber → ISP ONT \(carrier\) PON · SC\/APC/);assert.doesNotMatch(drop.ui!.join(' '),/Ethernet0|Te0\/0\/4/);
 assert.match(drop.title,/installed by your ISP/);assert.equal(drop.device,undefined,'no "Open CLI" on the carrier side');
 const ont=steps.find(s=>/Connect ISP ONT .* internet port/.test(s.title))!;assert.ok(ont);assert.match(ont.ui!.join(' '),/LAN 1 → Wi-Fi router Internet · Cat6/);
 for(const s of steps.filter(x=>x.phase==='cable'))assert.doesNotMatch(s.verify??'',/lldp|show interfaces/,`home verify is consumer-level: ${s.title}`);
 assert.ok(simpleBuild(board));const firstExtra=steps.findIndex(s=>s.extra);assert.ok(firstExtra>0&&steps.slice(firstExtra).every(s=>s.extra),'pro-install extras come last');
 assert.ok(steps.filter(s=>s.extra).some(s=>/BOM|TIA-606|Burn-in/.test(s.title)));assert.ok(!steps.filter(s=>!s.extra).some(s=>/BOM|Burn-in|handover/i.test(s.title)));
 assert.equal(phaseLabel('console',board),'Connect to manage it');
 assert.ok(!steps.some(s=>/Adopt Wi-Fi router in its management app/.test(s.title)));assert.ok(steps.some(s=>/Set up Wi-Fi router in its web page or app/.test(s.title)));
 const big=planNetwork(defaultRequest('commercial'));assert.equal(simpleBuild(big.board),false);assert.ok(!buildGuide(big.board,big.probes??[]).some(s=>s.extra));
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
