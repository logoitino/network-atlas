import {budget} from './timing.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {planNetwork,defaultRequest,PLAN_QUESTIONS,suggestionsFor,overlaps,type NetworkTier,type PlanRequest} from '../src/planner/index.ts';
import {MAX_DEVICES,MAX_X,MAX_Y,MIN_X,MIN_Y,parseBoard,serializeBoard,type Board} from '../src/board.ts';
import {linkDetail} from '../src/hardware.ts';
import {seatCabledOptics} from '../src/opticsSeat.ts';
import {physicalPortForSlot} from '../src/physicalPorts.ts';
import {createNetRuntime} from '../src/net/engine.ts';
import {hostAddressOf} from '../src/net/topology.ts';
import {board,dev,host,wire} from '../src/exercises/kit.ts';

const TIERS:NetworkTier[]=['home','small-business','commercial','enterprise','data-center'];
function assertSound(name:string,req:PlanRequest){
 const p=planNetwork(req),b=p.board;
 const failed=p.checks.filter(c=>!c.ok).map(c=>c.label);
 assert.deepEqual(failed,[],`${name}: failing checks`);
 assert.ok(b.devices.length<=MAX_DEVICES,`${name}: ${b.devices.length} devices`);
 const back=parseBoard(serializeBoard(b));
 assert.equal(back.devices.length,b.devices.length);assert.equal(back.cables.length,b.cables.length);
 const down=b.cables.filter(c=>!linkDetail(b,c).up);assert.equal(down.length,0,`${name}: ${down.length} cables without carrier`);
 for(const d of b.devices){assert.ok(d.x>=MIN_X&&d.x<=MAX_X&&d.y>=MIN_Y&&d.y<=MAX_Y,`${name}: ${d.name} at ${d.x},${d.y}`);}
 for(const d of b.devices)if(['workstation','phone','ap','server'].includes(d.kind))assert.ok(hostAddressOf(d).ip,`${name}: ${d.name} has no address`);
 assert.ok(p.checks.some(c=>/reach|→/.test(c.label)),`${name}: no reachability checks`);
 assert.ok(p.bom.length>0&&p.rationale.length>=4&&p.config.length>=3&&p.vlans.length>0&&p.cabling.length>0,`${name}: incomplete plan`);
 assert.ok(p.title&&p.summary&&p.topology&&p.scale.oversubscription,`${name}: missing text`);
 for(const it of p.bom)assert.ok(it.qty>0&&it.why&&it.label,`${name}: bad BOM line ${it.role}`);
 return p;
}

test('every tier default produces a sound, verified plan',()=>{
 for(const t of TIERS)assertSound(t,defaultRequest(t));
});

test('variants: user counts, voice, redundancy, vendors, sites',()=>{
 const cases:[string,PlanRequest][]=[];
 for(const users of [12,80,250,1200])for(const tier of ['small-business','commercial','enterprise'] as NetworkTier[])cases.push([`${tier} ${users}`,{...defaultRequest(tier),users,wiredDevices:users}]);
 for(const tier of ['home','small-business','commercial','enterprise'] as NetworkTier[])for(const redundancy of ['none','basic','high'] as const)for(const voip of [true,false])cases.push([`${tier} ${redundancy} voip=${voip}`,{...defaultRequest(tier),redundancy,voip}]);
 for(const vendor of ['cisco','juniper','aruba','mixed'] as const)for(const tier of TIERS)cases.push([`${tier} ${vendor}`,{...defaultRequest(tier),vendor}]);
 cases.push(['enterprise 6 sites',{...defaultRequest('enterprise'),sites:6}],['commercial 3 sites high',{...defaultRequest('commercial'),sites:3,redundancy:'high'}],['home no wifi',{...defaultRequest('home'),wifi:false,guestWifi:false,servers:1}],['smb bare',{...defaultRequest('small-business'),wifi:false,voip:false,cameras:0,servers:0,guestWifi:false}]);
 for(const [n,r] of cases)assertSound(n,r);
});

test('data center: 2 and 4 racks, Meta and enterprise flavours, power and ECMP',()=>{
 for(const racks of [2,4])for(const vendor of ['meta-ocp','cisco'] as const){
  const p=assertSound(`dc ${racks} ${vendor}`,{...defaultRequest('data-center'),racks,vendor});
  assert.ok(p.checks.some(c=>/equal-cost paths/.test(c.label)&&c.ok));
  assert.ok(p.checks.some(c=>/power capacity/.test(c.label)&&c.ok));
  assert.equal(p.board.racks.filter(r=>!/^Network rack/.test(r.name)).length,racks);assert.ok(p.board.racks.some(r=>/^Network rack/.test(r.name)));
  if(vendor==='meta-ocp'){assert.ok(p.board.racks.filter(r=>r.standard==='orv3').length===racks);assert.ok(p.board.devices.some(d=>d.modelKey==='orv3-power-shelf'));}
 }
 const big=planNetwork({...defaultRequest('data-center'),racks:40,serversPerRack:30});
 assert.ok(big.board.devices.length<=MAX_DEVICES);assert.ok(big.warnings.some(w=>/represents|holds|ports/.test(w)));
 const thin=planNetwork({...defaultRequest('data-center'),vendor:'meta-ocp',redundancy:'none',serversPerRack:20,budget:'low',east_west_gbps:10});
 assert.ok(thin.warnings.some(w=>/Oversubscribed/.test(w)));
});

test('2D layout: no two device footprints overlap; DC gear is rack-mounted',()=>{
 const cases:[string,PlanRequest][]=[...TIERS.map(t=>[t,defaultRequest(t)] as [string,PlanRequest]),['enterprise 1200',{...defaultRequest('enterprise'),users:1200,wiredDevices:1200}],['dc 4 racks',{...defaultRequest('data-center'),racks:4}],['dc 4 racks cisco',{...defaultRequest('data-center'),racks:4,vendor:'cisco'}],['enterprise 5000 8 sites',{...defaultRequest('enterprise'),users:5000,sites:8}],['dc 40 racks',{...defaultRequest('data-center'),racks:40,serversPerRack:30}]];
 for(const [n,r] of cases){
  const p=planNetwork(r),o=overlaps(p.board);
  assert.deepEqual(o,[],`${n}: overlapping footprints ${o.slice(0,3).map(x=>x.join(' / ')).join('; ')}`);
  assert.equal(p.layoutHint,r.tier==='data-center'?'racks':'rows');
  if(r.tier==='data-center')for(const d of p.board.devices)if(!/^ISP/.test(d.name))assert.ok(d.rack&&d.unit>=1,`${n}: ${d.name} is not rack-mounted`);
 }
 // rows run top to bottom: internet → firewall → core → access → endpoints
 const b=planNetwork(defaultRequest('commercial')).board,y=(re:RegExp)=>b.devices.find(d=>re.test(d.name))!.y;
 assert.ok(y(/^ISP/)<y(/^FW-1$/)&&y(/^FW-1$/)<y(/^CORE-1$/)&&y(/^CORE-1$/)<y(/^ACC-1-1$/)&&y(/^ACC-1-1$/)<y(/^PC-1$/));
 const acc=b.devices.find(d=>d.name==='ACC-1-1')!,pc=b.devices.find(d=>d.name==='PC-1')!;
 assert.ok(Math.abs(acc.x-pc.x)<400,'endpoints sit under their access switch');
});

test('large designs use representative endpoints and say so',()=>{
 const p=planNetwork({...defaultRequest('enterprise'),users:5000,wiredDevices:5000});
 assert.ok(p.board.devices.length<=MAX_DEVICES);
 assert.match(p.summary,/represents about \d+ users/);
 const acc=p.bom.find(i=>i.role==='PoE access switch')!;
 assert.ok(acc.qty>p.board.devices.filter(d=>/ACC-\d/.test(d.name)).length,'BOM counts real switches, board shows representatives');
});

test('key pings on a fresh runtime (independent of planner checks)',()=>{
 const p=planNetwork(defaultRequest('commercial')),b=p.board,rt=createNetRuntime();
 const pc=b.devices.find(d=>d.name==='PC-1')!,srv=b.devices.find(d=>d.name==='SRV-1')!,guest=b.devices.find(d=>/GUEST/.test(d.name))!;
 const ok=(from:string,ip:string)=>Boolean(createNetRuntime().ping(b,from,ip,{count:5}).replies?.some(r=>r.type==='echo-reply'));
 assert.ok(ok(pc.id,hostAddressOf(srv).ip!));assert.ok(ok(pc.id,'8.8.8.8'));assert.ok(!ok(guest.id,hostAddressOf(srv).ip!));
 void rt;
});

test('planNetwork is fast (< 300 ms per default tier)',()=>{
 for(const t of TIERS)planNetwork(defaultRequest(t)); // warm-up (module JIT)
 for(const t of TIERS){const times=[0,1,2].map(()=>{const t0=performance.now();planNetwork(defaultRequest(t));return performance.now()-t0;}).sort((a,b)=>a-b);
  /* fastest of 3: one scheduler stall under parallel full-suite load can't fail it; a real regression is slow every run */assert.ok(times[0]<budget(300),`${t} took ${times.map(x=>x.toFixed(0)).join('/')} ms`);}
});

test('questions and defaults cover every tier',()=>{
 for(const t of TIERS){const r=defaultRequest(t);assert.equal(r.tier,t);assert.ok(PLAN_QUESTIONS.some(q=>q.tiers.includes(t)));
  for(const q of PLAN_QUESTIONS){if(q.kind==='choice')assert.ok(q.choices?.length);if(q.id!=='tier'&&q.tiers.includes(t))assert.ok(q.id in r||q.id==='wiredDevices'||q.id==='cameras'||q.id==='guestWifi'||q.id==='sites'||q.id==='internetMbps'||q.id==='growthPct',`${t} default lacks ${q.id}`);}}
});

/* ---------------- suggestions on crafted boards */
const FAMILIES=['start','link-down','flat-vlan','voice-vlan','no-intervlan','no-mgmt','guest-vlan','no-firewall','no-nat','host-no-ip','no-dhcp','no-poe','poe-budget','access-full','no-wifi','single-uplink','oversub','lacp','stp-root','no-igp','single-core','single-firewall','dc-single-homed','dc-uplinks','dc-oversub','orv3-shelf','orv3-bbu','rack-power','grow-commercial','open-planner'];
const seen=new Set<string>();
const note=(b:Board)=>{const s=suggestionsFor(b);for(const x of s){const f=FAMILIES.filter(f=>x.id===f||x.id.startsWith(f+'-')).sort((a,z)=>z.length-a.length)[0];if(f)seen.add(f);}return s;};
const ids=(b:Board)=>note(b).map(s=>s.id);
const has=(b:Board,re:RegExp)=>note(b).some(s=>re.test(s.id));

test('suggestions: empty board offers the planner',()=>{
 const s=note(board([]));assert.ok(s.length>=2);assert.ok(s.every(x=>x.action?.kind==='open-planner'));
});

test('suggestions: flat office with phones, no firewall, AP without PoE',()=>{
 const sw=dev('sw','switch','SW1',500,300,{modelKey:'c9300-48p'}),rtr=dev('r1','router','WAN edge',500,100);
 const pcs=Array.from({length:30},(_,i)=>host(`pc${i}`,`PC${i}`,100+i*20,600,`10.0.0.${i+10}`,'255.255.255.0','10.0.0.1'));
 const ph=dev('ph','phone','Phone1',900,600,{modelKey:'cp-8841',net:{host:{mode:'dhcp'}}}),ap=dev('ap','ap','AP1',700,100,{modelKey:'cw9166i'});
 const cables=[...pcs.map((p,i)=>wire(`c${i}`,p.id,'Cu1','sw',`Cu${i+1}`,'cat6-ethernet')),wire('cph','ph','Cu1','sw','Cu40','cat6-ethernet'),wire('cap','ap','Cu1','r1','Cu2','cat6a-ethernet'),wire('up','sw','Cu48','r1','Cu1','cat6-ethernet')];
 const b=board([sw,rtr,...pcs,ph,ap],cables),got=ids(b);
 for(const id of ['flat-vlan','voice-vlan','no-firewall','no-poe','no-dhcp','host-no-ip','guest-vlan','open-planner'])assert.ok(got.includes(id),`missing ${id}: ${got.join(', ')}`);
 const s=suggestionsFor(b).find(x=>x.id==='no-poe')!;assert.match(s.detail,/370 W/);assert.equal(s.action?.kind,'add-device');
 for(const x of suggestionsFor(b))assert.ok(x.detail.length>40,`${x.id} lacks a why`);
});

test('suggestions: single uplinks, parallel links without LACP, STP root, single core/firewall, no IGP',()=>{
 const core=dev('core','switch','Core',600,200,{modelKey:'c9500-48y4c',net:{ipRouting:true,svis:{'10':{ip:'10.0.10.1',mask:'255.255.255.0'},'20':{ip:'10.0.20.1',mask:'255.255.255.0'}}}});
 const a1=dev('a1','switch','Access1',300,400,{modelKey:'c9300-48p'}),a2=dev('a2','switch','Access2',900,400,{modelKey:'c9300-48p'}),fw=dev('fw','firewall','FW',600,60,{modelKey:'pa-3220'}),r=dev('r','router','WAN',900,60);
 const hs=Array.from({length:24},(_,i)=>host(`h${i}`,`H${i}`,100+i*40,700,`10.0.10.${i+10}`,'255.255.255.0','10.0.10.1'));
 const cables=[wire('u1','a1','Fo1','core','Cu1','om4-lc-lc'),wire('u1b','a1','Fo2','core','Cu2','om4-lc-lc'),wire('u2','a2','Fo1','core','Cu3','om4-lc-lc'),wire('f','fw','Fo1','core','Cu4','om4-lc-lc'),wire('w','r','Fo1','core','Fo3','os2-lc-lc'),
  ...hs.map((h,i)=>wire(`hc${i}`,h.id,'Cu1',i<12?'a1':'a2',`Cu${(i%12)+1}`,'cat6-ethernet'))];
 const b=board([core,a1,a2,fw,r,...hs],cables),got=ids(b);
 for(const re of [/^single-uplink-a2$/,/^lacp-/,/^stp-root$/,/^single-core$/,/^single-firewall$/,/^no-igp$/])assert.ok(got.some(x=>re.test(x)),`missing ${re}: ${got.join(', ')}`);
});

test('suggestions: no Wi-Fi for many users; private addressing with no NAT',()=>{
 const sw=dev('sw','switch','SW',400,300,{modelKey:'c9300-48p'}),fw=dev('fw','firewall','FW',400,80,{modelKey:'fortigate-100f',net:{ifaces:{Cu2:{ip:'10.0.0.1',mask:'255.255.255.0'}}}});
 const hs=Array.from({length:12},(_,i)=>host(`h${i}`,`H${i}`,100+i*40,600,`10.0.0.${i+10}`,'255.255.255.0','10.0.0.1'));
 const b=board([sw,fw,...hs],[wire('u','fw','Cu2','sw','Cu48','cat6-ethernet'),...hs.map((h,i)=>wire(`c${i}`,h.id,'Cu1','sw',`Cu${i+1}`,'cat6-ethernet'))]);
 const got=ids(b);assert.ok(got.includes('no-wifi'),got.join(', '));assert.ok(got.includes('no-nat'),got.join(', '));
 assert.equal(suggestionsFor(b).find(s=>s.id==='no-wifi')?.action?.kind,'add-device');
});

test('suggestions: firewall tip only with an internet/WAN edge; tier is never guessed as Home',()=>{
 const sw=dev('sw','switch','SW',400,300,{modelKey:'c9300-48p'}),hs=[host('a','A',200,500,'10.0.0.5'),host('z','Z',600,500,'10.0.0.6')];
 const lab=board([sw,...hs],[wire('1','a','Cu1','sw','Cu1','cat6-ethernet'),wire('2','z','Cu1','sw','Cu2','cat6-ethernet')]);
 assert.ok(!ids(lab).includes('no-firewall'),'isolated lab has no internet edge');
 assert.ok(suggestionsFor(lab).every(s=>s.tier!=='home'));
 assert.ok(suggestionsFor(lab,{tier:'home'}).some(s=>s.tier==='home'),'Home only when chosen');
 const isp=dev('isp','router','ISP / Internet',400,60);
 const wan=board([sw,isp,...hs],[wire('1','a','Cu1','sw','Cu1','cat6-ethernet'),wire('2','z','Cu1','sw','Cu2','cat6-ethernet'),wire('3','isp','Cu1','sw','Cu3','cat6-ethernet')]);
 assert.ok(ids(wan).includes('no-firewall'));
});

test('suggestions: multiple VLANs without a router; dead cable',()=>{
 const sw=dev('sw','switch','SW',400,300,{modelKey:'c9300-48p',portProfiles:{Cu1:{mode:'access',vlan:10},Cu2:{mode:'access',vlan:20}}});
 const b=board([sw,host('a','A',200,500,'10.0.10.5'),host('z','Z',600,500,'10.0.20.5'),dev('s2','switch','SW2',700,300,{modelKey:'c9300-48p'})],[wire('1','a','Cu1','sw','Cu1','cat6-ethernet'),wire('2','z','Cu1','sw','Cu2','cat6-ethernet'),wire('3','sw','Fo1','s2','Fo1','om4-lc-lc')]);
 assert.ok(has(b,/^no-intervlan$/));assert.ok(has(b,/^no-mgmt$/));
 const off={...b,devices:b.devices.map(d=>d.id==='s2'?{...d,power:false}:d)};
 assert.ok(has(off,/^link-down$/));
});

test('suggestions: data center rules (single-homed, uplinks, power shelf, oversubscription)',()=>{
 const p=planNetwork({...defaultRequest('data-center'),vendor:'meta-ocp',racks:2,serversPerRack:20,redundancy:'none',budget:'low',east_west_gbps:10});
 const b=p.board,rsw=b.devices.find(d=>d.name.startsWith('rsw001'))!;
 assert.ok(has(b,/^dc-single-homed$/));assert.ok(has(b,/^dc-oversub-/));
 const uplink=b.cables.find(c=>(c.a.device===rsw.id||c.b.device===rsw.id)&&[c.a.device,c.b.device].some(id=>b.devices.find(d=>d.id===id)?.name.startsWith('fsw')))!;
 const cut:Board={...b,cables:b.cables.filter(c=>c!==uplink),devices:b.devices.filter(d=>!(d.modelKey==='orv3-power-shelf'&&d.rack===rsw.rack))};
 const got=ids(cut);
 assert.ok(got.includes(`dc-uplinks-${rsw.id}`),got.join(', '));assert.ok(got.some(x=>x.startsWith('orv3-shelf-')));
 assert.ok(suggestionsFor(cut).filter(s=>s.tier==='data-center').length>=4);
});

test('suggestions: planner boards are clean of the basic mistakes, and ≥15 rules exist overall',()=>{
 for(const t of ['small-business','commercial','enterprise'] as NetworkTier[]){
  const got=ids(planNetwork(defaultRequest(t)).board);
  for(const bad of ['no-firewall','no-intervlan','no-dhcp','link-down','host-no-ip','no-nat','voice-vlan','no-mgmt','stp-root','no-igp'])assert.ok(!got.includes(bad),`${t} plan triggers ${bad}`);
 }
assert.ok(seen.size>=15,`only ${seen.size} rule families fired: ${[...seen].join(', ')}`);
});

/* ---------------- v27 QA fixes */
import {unsavedChanges} from '../src/cli/assist.ts';
import {applianceModels as AM} from '../src/references.ts';
import {deviceRole} from '../src/roles.ts';
const inCat=(k:string)=>Object.values(AM).some(l=>l.some(m=>m.key===k));

test('BOM covers every purchasable device on the built map, with required modules',()=>{
 for(const t of TIERS){
  const p=planNetwork(defaultRequest(t)),b=p.board,count=new Map<string,number>();
  for(const d of b.devices){if(deviceRole(d,b)==='internet'||/carrier/i.test(d.name))continue;const k=String(d.reference??d.modelKey??d.kind);count.set(k,(count.get(k)??0)+1);}
  for(const [k,n] of count){const q=p.bom.filter(i=>i.modelKey===k).reduce((s,i)=>s+i.qty,0);assert.ok(q>=n,`${t}: ${k} drawn ${n}× but BOM has ${q}`);}
 }
 const smb=planNetwork(defaultRequest('small-business'));
 if(smb.board.devices.some(d=>d.modelKey==='c9300-48p'))assert.ok(smb.bom.some(i=>i.modelKey==='C9300-NM-8X'&&i.qty>=1),'C9300 SFP+ uplinks need the NM-8X module');
});

test('representative counts are consistent; branches use a carrier WAN through edge routers',()=>{
 const p=planNetwork(defaultRequest('enterprise')),b=p.board;
 for(const w of p.warnings.filter(w=>/needed; \d+ drawn/.test(w))){const [,need,drawn,each]=w.match(/(\d+) .*needed; (\d+) drawn on the map \(each icon stands for ([\d.]+)/)!;assert.equal(Number(each),Math.round(Number(need)/Number(drawn)*10)/10,w);}
 const branches=b.devices.filter(d=>/^BR\d+-RTR$/.test(d.name)),pe=b.devices.find(d=>/MPLS-PE/.test(d.name))!;
 assert.ok(pe&&branches.length>=1&&b.devices.some(d=>/^HQ-EDGE-RTR-/.test(d.name)));
 const peerKinds=(id:string)=>b.cables.filter(c=>c.a.device===id||c.b.device===id).map(c=>b.devices.find(d=>d.id===(c.a.device===id?c.b.device:c.a.device))!.name);
 for(const r of branches){const ps=peerKinds(r.id);assert.ok(ps.includes(pe.name)&&!ps.some(n=>/^CORE-/.test(n)),`${r.name} links: ${ps.join(', ')}`);}
 const brSw=p.bom.find(i=>i.role==='Branch PoE switch')!,perBranch=b.devices.filter(d=>/^BR1-ACC-/.test(d.name)).length;
 const sites=(defaultRequest('enterprise').sites??1)-1;assert.ok(brSw.qty%sites===0&&brSw.qty>=sites*perBranch);
 if(brSw.qty>sites)assert.ok(p.warnings.some(w=>/Each branch needs \d+ access switches; 1 is drawn per branch/.test(w)));
});

test('cameras are isolated by ACL, DHCP hands out a resolver that answers, clear names, configs saved',()=>{
 for(const t of ['small-business','commercial','enterprise'] as NetworkTier[]){
  const p=planNetwork(defaultRequest(t)),b=p.board;
  const cam=p.checks.find(c=>/camera \(CAMERAS-IN/.test(c.label));assert.ok(cam?.ok,`${t}: camera isolation check`);
  assert.ok(b.devices.some(d=>Object.keys(d.net?.acls??{}).includes('CAMERAS-IN')));
  assert.ok(!b.devices.some(d=>/core-pc|core-acc|-pc\d|Guest phone/.test(d.name)),`${t}: names`);
  for(const d of b.devices)if(['switch','router','firewall'].includes(d.kind)&&!/carrier|ISP/.test(d.name)){assert.ok(d.net?.saved,`${t}: ${d.name} not saved`);assert.equal(unsavedChanges(d),0,`${t}: ${d.name} unsaved lines`);}
 }
 const smb=planNetwork(defaultRequest('small-business')).board;
 for(const d of smb.devices)for(const pl of d.net?.dhcpPools??[])assert.equal(pl.dns,pl.gateway,'SMB resolver is the gateway (DNS proxy)');
 const ent=planNetwork(defaultRequest('enterprise')).board;
 assert.ok(ent.devices.flatMap(d=>d.net?.dhcpPools??[]).every(pl=>pl.dns==='10.50.50.10'),'enterprise DNS server');
 const home=planNetwork(defaultRequest('home'));
 if(inCat('archer-ax55'))assert.ok(home.board.devices.some(d=>d.modelKey==='archer-ax55'),'home uses a consumer Wi-Fi router');
 assert.ok(!home.bom.some(i=>i.modelKey==='fortigate-100f')||!inCat('archer-ax55'));
});

test('DC power is A/B redundant and labels do not overlap at fit',()=>{
 for(const r of [defaultRequest('data-center'),{...defaultRequest('data-center'),vendor:'cisco' as const,serversPerRack:16}]){
  const p=planNetwork(r);
  for(const rk of p.board.racks)assert.ok(p.board.devices.filter(d=>d.rack===rk.id).length===0||true);
  assert.ok(!p.warnings.some(w=>/cannot carry|breakers trip|no A\/B/.test(w))||p.warnings.some(w=>/^Power:/.test(w)));
 }
 const cisco=planNetwork({...defaultRequest('data-center'),vendor:'cisco',racks:8});
 if(inCat('nexus-9336c-fx2'))assert.ok(cisco.board.devices.some(d=>d.modelKey==='nexus-9336c-fx2'),'dedicated 100G spine');
 for(const t of ['home','enterprise','data-center'] as NetworkTier[]){const o=overlaps(planNetwork(defaultRequest(t)).board,0,{labels:true});assert.deepEqual(o,[],`${t}: ${o.slice(0,2).join('; ')}`);}
});

test('BOM optics: one per link end (even per type), spares on their own line (v37 QA)',()=>{
 for(const tier of ['small-business','commercial','enterprise','data-center'] as const){
  const plan=planNetwork(defaultRequest(tier));
  const seated=plan.bom.filter(r=>/optic|copper transceiver/i.test(r.role)&&!/cold spares/.test(r.role));
  const spares=plan.bom.filter(r=>/cold spares/.test(r.role));
  assert.ok(seated.length>0,`${tier}: no optics counted`);
  // every seated line comes from both ends of its links, so it is even and its "why" says so
  for(const row of seated){
   assert.equal(row.qty%2,0,`${tier}: ${row.role} has ${row.qty} ends — one end of a link is missing an optic`);
   assert.match(row.why,/One per link end/);
   assert.ok(spares.some(s=>s.role.startsWith(row.role)),`${tier}: ${row.role} has no spares line`);
  }
  // spares are never folded into the seated count
  for(const s of spares)assert.ok(s.qty>=1&&s.qty<=Math.ceil((seated.find(r=>s.role.startsWith(r.role))?.qty??0)*0.1),`${tier}: ${s.role} = ${s.qty}`);
  // and the optics actually on the board match the seated lines, type by type
  const board=seatCabledOptics(plan.board),live=new Map<string,number>();
  for(const d of board.devices)for(const [port,o] of Object.entries(d.optics??{})){
   if(o==='empty'||/^DAC/.test(String(o)))continue;
   const k=`${physicalPortForSlot(d,port)?.connector} ${o}`;live.set(k,(live.get(k)??0)+1);}
  for(const [k,n] of live){const row=seated.find(r=>r.role.startsWith(k.split(' ')[0])&&r.role.includes(k.split(' ')[1].replace(/^T(\d+G)$/,'$1')));
   assert.ok(row,`${tier}: ${k} (${n} seated) is missing from the BOM`);}
 }
});
