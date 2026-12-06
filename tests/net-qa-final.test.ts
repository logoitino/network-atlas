/* Final QA fixes: AI job robustness/consistency, Health ↔ Path agreement, provider gear, role labels, live guide. */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {gb300Nvl72PodPreset} from '../src/presets.ts';
import {createNetRuntime} from '../src/net/engine.ts';
import {cliName} from '../src/cli/common.ts';
import {diagnose} from '../src/net/doctor.ts';
import {nextBestActions} from '../src/net/advisor.ts';
import {wantedProfile} from '../src/builderGuide.ts';
import {planNetwork} from '../src/planner/index.ts';
import {defaultRequest} from '../src/planner/types.ts';
import {importAsSiteDetailed} from '../src/world/sites.ts';
import {blank,type Board} from '../src/board.ts';
import {newLab,place,cable} from './scenario-net-kit.ts';
import * as live from '../src/liveGuide.ts';

const swp=(b:Board,name:string,cli:string)=>{const d=b.devices.find(x=>x.name===name)!;return {d,p:Object.keys(d.net?.ifaces??{}).find(k=>cliName(d,k)===cli)!};};

test('GB300 pod: one leaf uplink down → finite, slower job (BGP withdraws, rails rehash); deterministic; util capped, offered load reported; swp names',()=>{
 const b0=gb300Nvl72PodPreset(),r0=createNetRuntime().aiJob(b0,{sizeMB:1024});
 assert.ok(r0.ok);assert.equal(r0.gpus,144);assert.equal(r0.maxGpus,144,'default = every GPU host');assert.equal(r0.domains.length,2);
 assert.ok(r0.bottleneck.util!<=1,'util never above 100 %');assert.ok(r0.offeredX>1,'offered load reported separately');assert.match(r0.bottleneck.detail,/swp\d+/);assert.match(r0.bottleneck.detail,/offered load [\d.]+× its capacity/);
 const again=createNetRuntime().aiJob(gb300Nvl72PodPreset(),{sizeMB:1024});assert.equal(again.jctMs,r0.jctMs,'same answer on every load (hashing by names, not generated ids)');
 const {d,p}=swp(b0,'leaf1.spx','swp41');const b1={...b0,devices:b0.devices.map(x=>x.id===d.id?{...x,disabled:[...x.disabled,p]}:x)};
 const r1=createNetRuntime().aiJob(b1,{sizeMB:1024});assert.ok(r1.ok&&Number.isFinite(r1.jctMs));assert.ok(r1.jctMs>r0.jctMs,`${r1.jctMs} > ${r0.jctMs}`);assert.equal(r1.domains.length,2);assert.equal(r1.gpus,144);});

test('GB300 pod: a leaf that lost its addresses → readable failure that keeps the GPU/domain counts (no raw flow ids)',()=>{
 const b0=gb300Nvl72PodPreset();const leaf=b0.devices.find(x=>x.name==='leaf1.spx')!;
 const b1={...b0,devices:b0.devices.map(x=>x.id===leaf.id?{...x,net:{...x.net,svis:{},ifaces:Object.fromEntries(Object.entries(x.net?.ifaces??{}).map(([k,v])=>[k,{...v,ip:undefined,mask:undefined}]))}}:x)};
 const r=createNetRuntime().aiJob(b1,{sizeMB:256});
 if(!r.ok){assert.doesNotMatch(r.reason!,/[0-9a-f]{8}-[0-9a-f]{4}|#\d/,'no uuids or rail ids');assert.match(r.reason!,/gpu\d+\.r\d\.nvl72/);assert.equal(r.gpus,144);assert.equal(r.domains.length,2);}
 else{assert.ok(Number.isFinite(r.jctMs));}
 for(const u of r.unrouted)assert.doesNotMatch(u,/[0-9a-f]{8}-[0-9a-f]{4}/);});

test('Health ↔ Path: oversubscription above design targets (campus access 20:1, DC leaf 3:1)',()=>{
 const L=newLab();place(L,'switch','ACC','c9300-48p');place(L,'switch','DIST','c9300-48p');cable(L,'acc','Cu48','dist','Cu1');
 for(let i=1;i<=24;i++){place(L,'workstation',`PC${i}`,'optiplex-7010t');cable(L,`pc${i}`,'Cu1','acc',`Cu${i}`);}
 const f=diagnose(L.b).findings.find(x=>x.id==='design:oversub:acc');assert.ok(f&&/24:1 \(target ≤ 20:1\)/.test(f.title),f?.title);
 const D=newLab();place(D,'switch','LEAF','c9500-48y4c');place(D,'switch','SPINE','c9500-48y4c');cable(D,'leaf','Cu1','spine','Cu1'); // one 25G uplink
 D.b.devices.forEach(d=>{if(d.kind==='switch')d.net={ipRouting:true};});for(let i=1;i<=4;i++){place(D,'server',`S${i}`,'r760');cable(D,`s${i}`,'Fo1','leaf',`Fo${i+6}`);}
 const g=diagnose(D.b).findings.find(x=>x.id==='design:oversub:leaf');assert.ok(g&&/4:1 \(target ≤ 3:1\)/.test(g.title),g?.title);});

test('Health ↔ Path: single point of failure on the internet path when the design is otherwise redundant',()=>{
 const b0=planNetwork(defaultRequest('commercial')).board;assert.ok(!diagnose(b0).findings.some(x=>x.id.startsWith('design:spof-internet:')),'planner commercial: two firewalls, two cores');
 const fw2=b0.devices.find(d=>d.name==='FW-2')!;const b:Board={...b0,devices:b0.devices.filter(d=>d!==fw2),cables:b0.cables.filter(c=>c.a.device!==fw2.id&&c.b.device!==fw2.id)};
 const f=diagnose(b).findings.find(x=>x.id.startsWith('design:spof-internet:'));assert.ok(f,'FW-2 removed: FW-1 carries everything');assert.match(f!.title,/FW-1 is a single point of failure on the internet path/);
 const h=planNetwork(defaultRequest('home')).board;assert.ok(!diagnose(h).findings.some(x=>x.id.startsWith('design:spof')),'home claims no redundancy');});

test('no configuration or security advice for provider-owned gear (ISP / Internet, MPLS-PE, carrier)',()=>{
 let w=blank();for(const [t,n] of [['enterprise','ENT'],['home','H']] as const)w=importAsSiteDetailed(w,planNetwork(defaultRequest(t)).board,t,{name:n}).board;
 const prov=w.devices.filter(d=>/ISP|MPLS-PE|carrier|internet|POP/i.test(d.name)).map(d=>d.id);
 const bad=diagnose(w).findings.filter(f=>/^(sec:|design:hostname)/.test(f.id)&&f.devices.some(id=>prov.includes(id)));assert.deepEqual(bad.map(f=>f.title),[]);
 assert.ok(!nextBestActions(w,{limit:60}).some(a=>/enable secret|SSH/i.test(a.title)&&prov.includes(a.target.device)));});

test('STP root advice names the root by its role (core/distribution), never "access switch" for a distribution switch',()=>{
 const b=planNetwork(defaultRequest('enterprise')).board;for(const f of diagnose(b).findings.filter(x=>x.id.startsWith('design:stp-root:')))assert.doesNotMatch(f.title,/access switch .*DIST/);
 const L=newLab();place(L,'switch','A1','c9300-48p');place(L,'switch','A2','c9300-48p');place(L,'switch','CORE','c9300-48p');cable(L,'a1','Fo1','core','Fo1');cable(L,'a2','Fo1','core','Fo2');cable(L,'a1','Fo2','a2','Fo2');
 place(L,'workstation','P','optiplex-7010t');cable(L,'p','Cu1','a1','Cu1');const f=diagnose(L.b).findings.find(x=>x.id.startsWith('design:stp-root:'));if(f)assert.match(f.title,/is (switch|core) /i);});

test('live guide: routed / NVUE fabric ports and engine-addressed hosts count as configured; cross-site hosts are explained as routed',()=>{
 const pod=gb300Nvl72PodPreset();const {d,p}=swp(pod,'leaf1.spx','swp1');assert.equal(wantedProfile(pod,d,p),undefined,'GPU host port on the NVUE leaf is configured');
 for(const [k,c] of Object.entries(d.net?.ifaces??{}))if((c as {routed?:boolean}).routed)assert.equal(wantedProfile(pod,d,k),undefined,'routed 800G fabric port');
 let w=blank();for(const [t,n] of [['home','H1'],['home','H2']] as const)w=importAsSiteDetailed(w,planNetwork(defaultRequest(t)).board,t,{name:n}).board;
 const r=live.liveSuggestion(w,{});assert.doesNotMatch(r.body??'',/No cabled Layer 2 path/);
 const pc=w.devices.find(d=>d.site&&/PC-1/.test(d.name))!;for(const it of live.deviceChecklist(w,pc))assert.doesNotMatch(it.detail??'',/No cabled Layer 2 path/,'the PC is only compared with hosts in its own site');});
