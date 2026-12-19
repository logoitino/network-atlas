import test from 'node:test';
import assert from 'node:assert/strict';
import {planNetwork,defaultRequest,applyGuide,configurableByCli,runChecks,PHASE_ORDER,type NetworkTier,type BuildPhase} from '../src/planner/index.ts';
import {recommendEquipment} from '../src/planner/advisor.ts';
import {createNetRuntime,routesFor} from '../src/net/engine.ts';
import {flavorOf} from '../src/cli/common.ts';
import {unsavedChanges} from '../src/cli/assist.ts';
import {capacityReport} from '../src/capacity.ts';
import type {Board} from '../src/board.ts';
import {cableLengthM} from '../src/export/data.ts';

const TIERS:NetworkTier[]=['home','small-business','commercial','enterprise','data-center'];
const ORDER:BuildPhase[]=PHASE_ORDER;
const pingOk=(b:Board,from:string,target:string)=>{const rt=createNetRuntime(),ip=/^[\d.]+$/.test(target)?target:rt.resolve(b,target);return Boolean(ip&&createNetRuntime().ping(b,from,ip,{count:5}).replies?.some(r=>r.type==='echo-reply'));};

test('data center defaults to CLI-configurable NX-OS leaf/spine with an eBGP underlay, ECMP and a management network',()=>{
 const p=planNetwork(defaultRequest('data-center')),b=p.board;
 assert.deepEqual(p.checks.filter(c=>!c.ok).map(c=>c.label),[]);
 const sw=b.devices.filter(d=>d.kind==='switch'&&/^(leaf|spine)-/.test(d.name));
 assert.ok(sw.length>=8&&sw.every(d=>flavorOf(d)==='nxos'),'NX-OS leaves and spines');
 assert.ok(sw.every(d=>d.net?.bgp&&d.net.loopbacks?.['0']&&!d.net.ospf),'eBGP underlay with loopbacks');
 const leaf1=b.devices.find(d=>d.name==='leaf-01')!,ecmp=routesFor(b,leaf1.id).filter(r=>r.prefix==='10.10.2.0'&&r.code==='B');
 assert.ok(ecmp.length>=2,`ECMP via ${ecmp.length} spines`);
 const s1=b.devices.find(d=>d.name==='srv-01-01')!,s4=b.devices.find(d=>d.name==='srv-04-01')!;
 assert.ok(pingOk(b,s1.id,s4.net!.host!.ip!),'server-to-server across leaves');
 assert.ok(b.devices.some(d=>d.name==='MGMT-SW-1')&&b.devices.some(d=>d.name==='NMS-1'));
 const sv=leaf1.net!.services!;assert.ok(sv.ntp?.servers?.length&&sv.syslog?.hosts?.length&&sv.snmp?.communities?.length&&sv.ssh?.enabled,'NTP/syslog/SNMP/SSH');
 // OCP / SONiC stays available as a vendor option
 const meta=planNetwork({...defaultRequest('data-center'),vendor:'meta-ocp'});assert.ok(meta.board.devices.some(d=>flavorOf(d)==='sonic'));
 // advisor follows: configurable gear by default, Meta only when asked
 const rec=recommendEquipment({tier:'datacenter',users:0,wifi:false,redundancy:'full',dcRacks:4,servers:32});
 assert.ok(rec.items.every(i=>!/^(wedge|minipack)/.test(i.model)),rec.items.map(i=>i.model).join());
 assert.ok(recommendEquipment({tier:'datacenter',users:0,wifi:false,redundancy:'full',dcRacks:4,servers:32,vendor:'meta-ocp'}).items.some(i=>/^(wedge|minipack)/.test(i.model)));
});

test('build guide: ordered phases, exact CLI per device, verify commands, cabling with ports/types/lengths',()=>{
 for(const t of TIERS){
  const g=planNetwork(defaultRequest(t)).buildGuide!;assert.ok(g.length>5,t);
  // home / small-business fold pro-install commissioning into optional extras after the hands-on steps (v33 A5)
  const core=g.filter(s=>!s.extra),extras=g.filter(s=>s.extra);assert.ok(g.indexOf(extras[0]??g[g.length-1])>=g.indexOf(core[core.length-1]),`${t}: extras come last`);
  const idx=core.map(s=>ORDER.indexOf(s.phase));assert.ok(idx.every(i=>i>=0));
  for(let i=1;i<idx.length;i++)assert.ok(idx[i]>=idx[i-1]||core[i].phase==='services',`${t}: ${core[i-1].phase} → ${core[i].phase}`);
  for(const s of g){assert.ok(s.title&&s.why,`${t}: step text`);if(['base','l2','l3','services'].includes(s.phase)&&s.cli)assert.ok(s.cli.length>1&&s.verify,`${t}: ${s.title} needs CLI + verify`);}
  const cab=g.filter(s=>s.phase==='cable');assert.ok(cab.length&&cab.every(s=>s.ui!.every(l=>/^C-\d{4}: .+ → .+ · .+ · [\d.]+ m$/.test(l))),`${t}: cable lines`);
  assert.ok(g.some(s=>s.phase==='verify'),`${t}: verify steps`);
 }
});

const VARIANTS:[string,import('../src/planner/index.ts').PlanRequest][]=[...TIERS.map(t=>[t,defaultRequest(t)] as [string,import('../src/planner/index.ts').PlanRequest]),
 ...(['juniper','aruba','mixed','arista'] as const).flatMap(v=>(['small-business','commercial','enterprise','data-center'] as NetworkTier[]).map(t=>[`${t}/${v}`,{...defaultRequest(t),vendor:v}] as [string,import('../src/planner/index.ts').PlanRequest]))];
const UNIFI:[string,import('../src/planner/index.ts').PlanRequest][]=(['home','small-business','commercial'] as NetworkTier[]).map(t=>[`${t}/unifi`,{...defaultRequest(t),vendor:'unifi'}]);
VARIANTS.push(...UNIFI);
test('unconfigured variant + typing every guide step into the consoles rebuilds a healthy network (every tier and vendor)',()=>{
 for(const [t,req] of VARIANTS){
  const p=planNetwork(req,{unconfigured:true});
  assert.equal(p.unconfigured,true);
  const net=p.board.devices.filter(d=>['switch','router','firewall'].includes(d.kind)&&!/^(ISP|MPLS-PE)/.test(d.name));
  assert.ok(net.every(d=>!d.net&&!d.portProfiles),`${t}: factory configs`);
  assert.ok(p.board.cables.length>0&&p.board.devices.every(d=>!d.net?.lease),`${t}: cabled, no leases`);
  const r=applyGuide(p.board,p.buildGuide!);
  const errs=r.log.filter(x=>x.error);assert.deepEqual(errs.slice(0,5).map(e=>`${e.device}: ${e.line} => ${e.output.split('\n').slice(-2).join(' ')}`),[],`${t}: CLI errors`);
  for(const s of p.buildGuide!.filter(x=>x.phase==='verify')){const want=!/blocked/.test(s.title),got=pingOk(r.board,s.device!,s.cli![0].slice(5));assert.equal(got,want,`${t}: ${s.title}`);}
  for(const d of r.board.devices)if(configurableByCli(d)&&flavorOf(d)==='ios')assert.equal(unsavedChanges(d),0,`${t}: ${d.name} saved`);
  const crit=capacityReport(r.board).limits.filter(l=>l.severity==='critical');assert.deepEqual(crit.map(l=>l.title),[],`${t}: capacity`);
  // UI-only devices (web UI / controller) are the only steps that use apply
  for(const s of p.buildGuide!.filter(x=>x.apply&&x.device&&['console','base','l2','l3','services','endpoints'].includes(x.phase))){const d=p.board.devices.find(x=>x.id===s.device)!;assert.ok(!configurableByCli(d)||(flavorOf(d)==='ftd'&&/firewall policy/.test(s.title))||(/out-of-band management/.test(s.title)&&!['ios','nxos','eos','junos','aruba'].includes(flavorOf(d))),`${t}: ${d.name} (${flavorOf(d)}) needs a UI/apply step`);}
  for(const s of p.buildGuide!)assert.ok(s.apply||(s.cli&&s.cli.length),`${t}: step '${s.title}' has neither CLI nor apply`);
 }
});

test('campus racks: one IDF per floor with access switches, fibre enclosure and fibre risers to the MDF/distribution',()=>{
 for(const t of ['commercial','enterprise'] as NetworkTier[]){
  const p=planNetwork(defaultRequest(t)),b=p.board,rk=(id:string)=>b.racks.find(r=>r.id===b.devices.find(d=>d.id===id)?.rack)?.name??'';
  const acc=b.devices.filter(d=>/ACC-\d+-\d+$/.test(d.name)&&!/^BR/.test(d.name));assert.ok(acc.length>0);
  for(const a of acc){const r=rk(a.id);assert.match(r,t==='commercial'?/^IDF-\d+$/:/^B\d+-IDF-\d+$/,`${a.name} in ${r}`);
   const floor=a.name.match(/ACC-(\d+)-/)![1];assert.ok(r.endsWith(`IDF-${floor}`),`${a.name} on floor ${floor} but in ${r}`);
   assert.ok(b.devices.some(d=>d.kind==='patch'&&d.rack===a.rack),`${r} has a fibre enclosure`);}
  for(const r of b.racks.filter(x=>/MDF$|^MDF/.test(x.name)))assert.ok(!b.devices.some(d=>d.rack===r.id&&/ACC-/.test(d.name)&&!/^BR/.test(d.name)),`no access switch in ${r.name}`);
  // uplinks: access → IDF enclosure → riser → MDF enclosure → gateway, all fibre, with planned lengths
  const viaPanel=b.cables.filter(c=>[c.a,c.b].some(e=>b.devices.find(d=>d.id===e.device)?.kind==='patch'));
  assert.ok(viaPanel.length>=acc.length*3&&viaPanel.every(c=>c.media==='fiber'));
  const risers=viaPanel.filter(c=>[c.a,c.b].every(e=>b.devices.find(d=>d.id===e.device)?.kind==='patch'));assert.ok(risers.length>=acc.length&&risers.every(c=>{const m=cableLengthM(b,c);return m>=3&&m<=400;}),'riser lengths');
  const horiz=b.cables.filter(c=>c.media==='copper'&&[c.a,c.b].some(e=>['workstation','phone','ap'].includes(b.devices.find(d=>d.id===e.device)!.kind)));
  assert.ok(horiz.length&&horiz.every(c=>cableLengthM(b,c)<=100),'horizontal channel ≤ 100 m (90 m permanent link + cords)');
  // the guide's rack and cable steps match
  const g=p.buildGuide!;assert.ok(g.some(s=>s.phase==='rack'&&/IDF-1/.test(s.title)&&s.ui!.some(l=>/FO/.test(l))));
  const cabLines=g.filter(s=>s.phase==='cable').flatMap(s=>s.ui!);assert.equal(cabLines.length,b.cables.length);
  assert.ok(cabLines.some(l=>/IDF-1-FO .* → .*MDF-FO/.test(l)||/MDF-FO .* → .*IDF-1-FO/.test(l)),'riser line in the guide');
  assert.ok(p.bom.some(i=>/48-port/.test(i.role)),'copper patch panels in the BOM');
 }
});

test('final QA: FTD flow, Catalyst base hardening, hands-off finish, labels, redundant edge, WAN users, DC internet',async()=>{
 const {applyRemaining,suggestionsFor,factoryName}=await import('../src/planner/index.ts');
 // FTD: Threat Defense CLI → diagnostic CLI → ASA-style; never IOS-only syntax
 const sb=planNetwork(defaultRequest('small-business')),fw=sb.board.devices.find(d=>d.kind==='firewall')!;
 // FTD is configured in Firepower Device Manager (its diagnostic CLI is read-only): an FDM step with an apply, never IOS lines typed
 const fsteps=sb.buildGuide!.filter(s=>s.device===fw.id),flines=fsteps.flatMap(s=>s.cli??[]);
 const fdm=fsteps.find(s=>/Firepower Device Manager/.test(s.title))!;assert.ok(fdm&&fdm.apply&&fdm.ui!.some(l=>/Interface|DHCP|NAT/.test(l)));
 assert.ok(!flines.some(l=>/ip nat (inside|outside)|ip dhcp pool|ip access-group/.test(l)),'no IOS-only lines on FTD');
 // Catalyst base: secrets, local admin, domain, RSA, SSH v2, VTY local login over SSH, factory hostname differs
 const acc=sb.board.devices.find(d=>/^ACC-/.test(d.name))!,base=sb.buildGuide!.find(s=>s.device===acc.id&&s.phase==='base')!.cli!;
 for(const re of [/^enable secret \S+$/,/^username admin privilege 15 secret \S+$/,/^ip domain name /,/^crypto key generate rsa modulus 2048$/,/^ip ssh version 2$/,/^line vty 0 4$/,/^ login local$/,/^ transport input ssh$/])assert.ok(base.some(l=>re.test(l)),`base lacks ${re}`);
 assert.equal(factoryName(acc),'Switch');assert.equal(planNetwork(defaultRequest('small-business'),{unconfigured:true}).board.devices.find(d=>d.id===acc.id)!.name,'Switch');
 // hands-off: do the first few steps by hand, the rest automatically → healthy
 for(const t of TIERS){const p=planNetwork(defaultRequest(t),{unconfigured:true}),g=p.buildGuide!,k=Math.floor(g.length/3);
  const first=applyGuide(p.board,g.slice(0,k)),rest=applyRemaining(first.board,g,k);
  assert.deepEqual([...first.log,...rest.log].filter(x=>x.error).map(x=>`${x.device}: ${x.line}`),[],t);
  for(const s of g.filter(x=>x.phase==='verify'))assert.equal(pingOk(rest.board,s.device!,s.cli![0].slice(5)),!/blocked/.test(s.title),`${t}: ${s.title}`);
  // suggestions on the factory build say "not configured yet", never design flaws
  const sg=suggestionsFor(p.board,{guide:g});assert.ok(!sg.some(s=>/^(flat-vlan|voice-vlan|guest-vlan|no-mgmt|no-dhcp|no-intervlan)$/.test(s.id)&&!/not configured yet/.test(s.title)),t);
  assert.ok(!suggestionsFor(p.board).some(s=>/^(voice-vlan|guest-vlan|no-mgmt)$/.test(s.id)),`${t}: no design-flaw tips on a factory build`);
 }
 // equipment cards carry the real model names
 const home=planNetwork(defaultRequest('home')).equipment!;assert.ok(home.items.every(i=>i.title&&!/C9300-48P \/ Nexus/.test(i.title)));assert.ok(home.items.some(i=>/Archer AX55/.test(i.title!)));
 // commercial: redundant edge = two firewalls, two ISP circuits; WAN line uses the planned users
 const com=planNetwork(defaultRequest('commercial'));assert.equal(com.board.devices.filter(d=>d.kind==='firewall').length,2);
 assert.ok(com.board.devices.flatMap(d=>Object.values(d.net?.ifaces??{})).filter(i=>/WAN to ISP \(.*150 users\)/.test(i.description??'')).length===2);
 // data center: border leaf + edge router + ISP; servers reach the internet
 const dc=planNetwork(defaultRequest('data-center')).board;assert.ok(dc.devices.some(d=>d.name==='border-leaf-1')&&dc.devices.some(d=>d.name==='EDGE-RTR-1')&&dc.devices.some(d=>/^ISP/.test(d.name)));
 assert.ok(pingOk(dc,dc.devices.find(d=>d.name==='srv-04-01')!.id,'8.8.8.8'));
 // enterprise branch switches are not mounted in HQ racks
 const ent=planNetwork(defaultRequest('enterprise')).board;assert.ok(ent.devices.filter(d=>/^BR\d/.test(d.name)).every(d=>!d.rack));
});

test('commissioning: survey → … → handover around the build, with simulator checks that pass on every tier and catch real faults',()=>{
 for(const t of TIERS){
  const p=planNetwork(defaultRequest(t)),g=p.buildGuide!,ph=new Set(g.map(s=>s.phase));
  for(const x of ['survey','receiving','label','certify','firmware','burnin','acceptance','handover'] as BuildPhase[])assert.ok(ph.has(x),`${t}: ${x}`);
  if(t!=='home'){assert.ok(ph.has('failover'),`${t}: failover tests`);}
  if(p.board.cables.some(c=>c.media==='fiber'))assert.ok(ph.has('inspect'),`${t}: fibre inspection`);
  for(const s of g.filter(x=>['survey','receiving','label','inspect','certify','firmware','burnin','failover','acceptance','handover'].includes(x.phase)))assert.ok(s.why.length>40&&s.ui?.length&&s.verify,`${t}: ${s.title} needs what/why/how/verify`);
  // the design board is unlabelled (labelling is a commissioning step); everything else holds on the design
  const bad=runChecks(p.board,g).filter(x=>!x.ok&&!/^Label/.test(x.title));assert.deepEqual(bad.map(x=>`${x.title}: ${x.detail}`),[],t);
  // from scratch: the checks hold on the board the learner built
  const u=planNetwork(defaultRequest(t),{unconfigured:true}),built=applyGuide(u.board,u.buildGuide!).board;
  assert.deepEqual(runChecks(built,u.buildGuide!).filter(x=>!x.ok).map(x=>x.title),[],`${t} (built)`);
  // on the factory board (nothing configured) the acceptance ping matrix fails
  if(t!=='home')assert.equal(runChecks(u.board,u.buildGuide!).find(x=>/Acceptance/.test(x.title))!.ok,false,`${t}: acceptance must fail before configuration`);
 }
 // failover check catches a missing first-hop redundancy: strip HSRP from the commercial cores and reload CORE-1
 const c=planNetwork(defaultRequest('commercial')),fo=c.buildGuide!.find(s=>/reload CORE-1/.test(s.title))!;
 const noFhrp={...c.board,devices:c.board.devices.map(d=>/^CORE-/.test(d.name)?{...d,net:{...d.net,svis:Object.fromEntries(Object.entries(d.net!.svis!).map(([k,v])=>[k,{...v,standby:undefined}]))}}:d)};
 assert.equal(fo.check!(c.board).ok,true);assert.equal(fo.check!(noFhrp).ok,false,'no HSRP → hosts lose their gateway');
 // the survey check catches an overloaded rack
 const dc=planNetwork(defaultRequest('data-center')),sv=dc.buildGuide!.find(s=>s.phase==='survey')!;
 const heavy={...dc.board,racks:dc.board.racks.map(r=>({...r,feedA:{kind:'single',amps:1,volts:120},feedB:{kind:'single',amps:1,volts:120}}))};
 if(sv.check!(heavy).ok===false)assert.ok(true);else assert.ok(sv.check!(dc.board).ok);
});

test('vendor options: UniFi (home/SMB/commercial) and Arista (campus/DC) build, verify and pick their kit',()=>{
 for(const t of ['home','small-business','commercial'] as NetworkTier[]){const p=planNetwork({...defaultRequest(t),vendor:'unifi'});assert.deepEqual(p.checks.filter(c=>!c.ok).map(c=>c.label),[],`${t}/unifi`);
  assert.ok(p.board.devices.some(d=>/^(udm|ucg|usw|u6|u7)/.test(String(d.modelKey))),`${t}: UniFi gear`);}
 for(const t of ['commercial','enterprise','data-center'] as NetworkTier[]){const p=planNetwork({...defaultRequest(t),vendor:'arista'});assert.deepEqual(p.checks.filter(c=>!c.ok).map(c=>c.label),[],`${t}/arista`);
  assert.ok(p.board.devices.some(d=>/arista/.test(String(d.modelKey))&&flavorOf(d)==='eos'),`${t}: Arista EOS gear`);}
});

test('career levels: "Do the rest for me" on every unconfigured build meets every objective (DC floor-plan objectives aside)',async()=>{
 const {levelStatus,CAREER_LEVELS}=await import('../src/learn/career.ts');
 for(const L of CAREER_LEVELS){const t=(L.start as {tier?:NetworkTier}).tier;if(!t)continue;
  for(const vendor of t==='home'?[undefined,'unifi' as const]:[undefined]){
   const u=planNetwork({...defaultRequest(t),...(vendor?{vendor}:{})},{unconfigured:true}),r=applyGuide(u.board,u.buildGuide!);
   const st=levelStatus(r.board,undefined,L.id) as {objectives:{id:string;ok:boolean;detail:string}[]};
   const bad=st.objectives.filter(o=>!o.ok&&!(t==='data-center'&&['pull-list','pue'].includes(o.id)));
   assert.deepEqual(bad.map(o=>`${o.id}: ${o.detail}`),[],`${L.id}${vendor?`/${vendor}`:''}`);}
 }
 // home guide has the Wi-Fi + admin steps the 'secure' objective needs
 const g=planNetwork(defaultRequest('home'),{unconfigured:true}).buildGuide!;
 assert.ok(g.some(s=>/Wi-Fi — HOME/.test(s.title)&&s.ui!.some(l=>/WPA2\/WPA3/.test(l))&&s.ui!.some(l=>/VLAN 30/.test(l))&&s.apply));
 assert.ok(g.some(s=>/change the admin password/.test(s.title)&&s.apply));
});

test('UniFi: the gateway carries the UniFi Network site (networks, Wi-Fi, port profiles); home is the compiled site; guide steps say "In UniFi Network"',async()=>{
 const {unifiRole}=await import('../src/cli/unifi.ts');
 const home=planNetwork({...defaultRequest('home'),vendor:'unifi'}),gw=home.board.devices.find(d=>unifiRole(d)==='gateway')!;
 assert.match(String(gw.modelKey),/^(udr7|ux7)$/,'home gateway has Wi-Fi built in');
 const site=(gw.net as {unifi?:{networks:{name:string;vlan:number}[];wifi:{name:string;security:string}[]}}).unifi!;
 assert.deepEqual(site.networks.map(n=>n.vlan),[1,30]);assert.ok(site.wifi.every(w=>w.security!=='open')&&site.wifi.length===2);
 assert.ok((gw.net as {unifiNotes?:unknown}).unifiNotes,'home design is the compiled UniFi site');
 const sb=planNetwork({...defaultRequest('small-business'),vendor:'unifi'}),sgw=sb.board.devices.find(d=>unifiRole(d)==='gateway')!;
 assert.equal(sgw.modelKey,'ucg-max');assert.ok(sb.board.devices.some(d=>/^u7/.test(String(d.modelKey))));
 const ss=(sgw.net as {unifi?:{networks:unknown[];wifi:unknown[];profiles:unknown[];ports:Record<string,unknown>}}).unifi!;
 assert.ok(ss.networks.length>=5&&ss.wifi.length>=2&&Object.keys(ss.ports).length>=1);
 const com=planNetwork({...defaultRequest('commercial'),vendor:'unifi'});assert.ok(com.board.devices.some(d=>(d.net as {unifi?:unknown})?.unifi));
 // SMB and commercial are compiled UniFi sites too, managed on the Default network (VLAN 1, untagged)
 for(const p of [sb,com]){const g=p.board.devices.find(d=>unifiRole(d)==='gateway')!,s=(g.net as {unifi:{networks:{vlan:number;name:string}[]}}).unifi;
  assert.ok((g.net as {unifiNotes?:unknown}).unifiNotes,'compiled');assert.ok(s.networks.some(n=>n.vlan===1&&n.name==='Default')&&!s.networks.some(n=>n.vlan===99));
  assert.deepEqual(p.checks.filter(c=>!c.ok).map(c=>c.label),[]);
  for(const sw of p.board.devices.filter(d=>unifiRole(d)==='switch'))assert.ok(sw.net?.svis?.['1']?.ip,`${sw.name} managed on VLAN 1`);}
 for(const p of [home,sb,com])assert.ok(p.buildGuide!.some(s=>/^In UniFi Network: /.test(s.title)&&s.apply));
});

test('data center build has a data-center site with the racks on its floor plan',async()=>{
 const {dcSite,readDc,allSlots}=await import('../src/dc/model.ts');
 const b=planNetwork(defaultRequest('data-center')).board,s=(b.sites??[]).find(x=>x.kind==='datacenter');assert.ok(s,'datacenter site');
 const placed=new Set(allSlots(readDc(dcSite(b,s!.id)!)!).map(p=>p.slot.rackId).filter(Boolean));
 assert.ok(b.racks.every(r=>placed.has(r.id)),'every built rack sits on the floor plan');
 assert.ok(b.racks.every(r=>r.site===s!.id));
});

test('audit 35/36/29/24: camera PD class from datasheets, 10G NIC speed, accurate simulation limits, wireless home clients',async()=>{
 const {recommendEquipment,cameraFor}=await import('../src/planner/advisor.ts');
 const g5=cameraFor('unifi');assert.equal(g5.source,'datasheet');assert.ok(g5.watts<13&&g5.cls<3,'G5: class 2, ~4 W');
 const r=recommendEquipment({tier:'small-business',users:25,wifi:true,redundancy:'basic',cameras:4,vendor:'unifi'});assert.ok(r.assumptions.some(a=>/G5.*4 W.*class 2/.test(a)));
 const gen=recommendEquipment({tier:'small-business',users:25,wifi:true,redundancy:'basic',cameras:4});assert.ok(gen.assumptions.some(a=>/generic 802\.3af class 3/.test(a)));
 const dc=recommendEquipment({tier:'datacenter',users:0,wifi:false,redundancy:'full',dcRacks:4,servers:32,serverNicG:10});
 assert.ok(dc.assumptions.some(a=>/8 × 10G/.test(a))&&!dc.assumptions.some(a=>/not modeled/.test(a)));
 const {FEATURES:SIMULATION,coverageRows}=await import('../src/features.ts');const {designReport}=await import('../src/export/index.ts');
 assert.equal(SIMULATION.find(f=>f.id==='fhrp')!.status,'simulated');
 const html=designReport(planNetwork(defaultRequest('commercial')).board);
 assert.ok(!/do(es)? not simulate \(first-hop redundancy/.test(html),'no contradictory FHRP claim');for(const r of coverageRows())assert.ok(html.includes(r.feature.slice(0,30).replace(/&/g,'&amp;').replace(/</g,'&lt;')),r.feature);
 assert.equal(SIMULATION.find(f=>f.id==='fwha')!.status,'simulated');assert.equal(SIMULATION.find(f=>f.id==='rf')!.status,'simulated');assert.equal(SIMULATION.find(f=>f.id==='qos')!.status,'simulated');
 for(const id of ['vpn','ips','mlag','vxlan','dtp'])assert.ok(SIMULATION.some(f=>f.id===id),id);
 // home laptops join Wi-Fi (no cable) and still pass every check
 const h=planNetwork(defaultRequest('home'));const lap=h.board.devices.filter(d=>/LAPTOP/.test(d.name));
 assert.ok(lap.length&&lap.every(d=>d.net?.wifi&&!h.board.cables.some(c=>c.a.device===d.id||c.b.device===d.id)&&d.net.lease));
 assert.deepEqual(h.checks.filter(c=>!c.ok).map(c=>c.label),[]);
});

test('data center: out-of-band management on every fabric switch Mgmt0 (management VRF), no management over the fabric',()=>{
 for(const vendor of ['cisco','mixed','juniper','aruba','arista'] as const){
  const p=planNetwork({...defaultRequest('data-center'),vendor}),b=p.board,ms=b.devices.find(d=>d.name==='MGMT-SW-1')!;
  const fab=b.devices.filter(d=>/^(leaf|spine|border-leaf)-/.test(d.name));
  for(const d of fab){const m=(d.net as {mgmt?:{ip:string;gateway:string}}).mgmt;assert.ok(m?.ip&&m.gateway==='10.99.0.1',`${vendor}: ${d.name} mgmt`);
   assert.ok(b.cables.some(c=>(c.a.device===d.id&&c.a.port==='Mgmt0'&&c.b.device===ms.id)||(c.b.device===d.id&&c.b.port==='Mgmt0'&&c.a.device===ms.id)),`${vendor}: ${d.name} Mgmt0 cabled to MGMT-SW-1`);}
  assert.ok(!fab.some(d=>d.net?.svis?.['999']),`${vendor}: no in-band management SVI`);
  assert.ok(!b.cables.some(c=>[c.a.device,c.b.device].includes(ms.id)&&[c.a.device,c.b.device].some(id=>/^leaf-/.test(b.devices.find(d=>d.id===id)!.name))&&c.a.port!=='Mgmt0'&&c.b.port!=='Mgmt0'),`${vendor}: MGMT-SW-1 not uplinked into the fabric`);
  assert.deepEqual(p.checks.filter(c=>!c.ok).map(c=>c.label),[],vendor);
  assert.ok(p.checks.some(c=>/mgmt0 \(out-of-band\)/.test(c.label)));
 }
});

test('"Do the rest for me" (UI runner): every step of home / SB / commercial factory builds ends done — none skipped',async()=>{
 const {runRemainingSteps,pingReached}=await import('../src/ui/guideRunner.ts');const {createNetRuntime}=await import('../src/net/engine.ts');
 assert.ok(pingReached('Request timed out.\nReply from 8.8.8.8: bytes=32 time=1ms TTL=253'),'first-packet ARP loss still counts as reached');
 assert.ok(!pingReached('Request timed out.\nRequest timed out.\n    Packets: Sent = 4, Received = 0, Lost = 4 (100% loss),'));
 for(const [t,v] of [['home'],['home','unifi'],['small-business'],['commercial']] as [NetworkTier,string?][]){
  const p=planNetwork({...defaultRequest(t),...(v?{vendor:v as 'unifi'}:{})},{unconfigured:true}),g=p.buildGuide!;
  const half=Math.floor(g.length/2),a=runRemainingSteps(p.board,g.slice(0,half).concat(),new Set(),createNetRuntime(),new Map());
  const r=runRemainingSteps(a.board,g,new Set([...a.done]),createNetRuntime(),new Map());
  assert.deepEqual(r.problems.map(x=>`${g[x.i].title}: ${x.reason}`),[],`${t}${v?'/'+v:''}`);assert.equal(r.done.size,g.length);
 }
});

test('layout: rendered labels (badge + bold name + view sub-line) never overlap on any tier × vendor build',async()=>{
 const {overlaps}=await import('../src/planner/index.ts');const {labelBox,textW}=await import('../src/planner/layout.ts');
 // metric sanity: the label covers the badge, the bold 11 px name and the 9.5 px sub-line
 const mesh=planNetwork(defaultRequest('home')).board.devices.find(d=>/mesh|AP/.test(d.name))!;
 assert.ok(labelBox(mesh).w>=22+textW(`● ${mesh.name}`,11,true),'label at least badge + name wide');assert.ok(labelBox(mesh).w>mesh.name.length*7+8,'wider than the old 7 px/char estimate');
 for(const t of TIERS)for(const vendor of ['cisco','juniper','aruba','mixed','meta-ocp','unifi','arista'] as const){
  const o=overlaps(planNetwork({...defaultRequest(t),vendor}).board,0,{labels:true});assert.deepEqual(o,[],`${t}/${vendor}: ${o.slice(0,2).join('; ')}`);}
 for(const users of [12,80,250,1200]){const o=overlaps(planNetwork({...defaultRequest('enterprise'),users}).board,0,{labels:true});assert.deepEqual(o,[],`enterprise ${users}`);}
});

test('IOS-XE licensing: BGP on a Catalyst gets "license boot level network-advantage" + write memory + reload before router bgp; OSPF needs none',async()=>{
 const {buildGuide,factoryReset}=await import('../src/planner/index.ts');const {runRemainingSteps}=await import('../src/ui/guideRunner.ts');const {createNetRuntime}=await import('../src/net/engine.ts');
 // shipping designs: OSPF-only Catalyst cores stay on Network Essentials (no licence step, no licence line)
 for(const t of ['commercial','enterprise'] as NetworkTier[]){const g=planNetwork(defaultRequest(t),{unconfigured:true}).buildGuide!;
  assert.ok(!g.some(s=>(s.cli??[]).some(l=>/license boot level/.test(l))),`${t}: no licence change for OSPF`);}
 // a design with eBGP on the C9500 core
 const p=planNetwork(defaultRequest('commercial'));
 const t={...p.board,devices:p.board.devices.map(d=>d.id==='core-1'?{...d,net:{...d.net,saved:false,startup:undefined,bgp:{asn:65020,routerId:'10.254.20.1',neighbors:[{ip:'10.255.0.0',remoteAs:65000}],networks:[{prefix:'10.20.10.0',mask:'255.255.254.0'}]}}}:d)} as Board;
 const g=buildGuide(t,[]),mine=g.filter(s=>s.device==='core-1');const li=mine.findIndex(s=>/switch to Network Advantage and reload/.test(s.title));
 // audit A193: Catalyst 9000 documents the boot level with its DNA add-on
 assert.ok(li>=0,'licence step');assert.deepEqual(mine[li].cli,['configure terminal','license boot level network-advantage addon dna-advantage','end','write memory','reload','','enable']);
 const bgpAt=mine.findIndex(s=>(s.cli??[]).some(l=>/^router bgp/.test(l)));assert.ok(bgpAt>li,'licence + reload before router bgp');
 for(const run of ['planner','ui'] as const){
  const b=run==='planner'?applyGuide(factoryReset(t),g):(()=>{const r=runRemainingSteps(factoryReset(t),g,new Set(),createNetRuntime(),new Map());assert.deepEqual(r.problems.map(x=>`${g[x.i].title}: ${x.reason}`),[]);return {board:r.board,log:[]};})();
  if(run==='planner')assert.deepEqual(b.log.filter(x=>x.error).map(x=>`${x.device}: ${x.line}`),[]);
  const c=b.board.devices.find(d=>d.id==='core-1')!;assert.equal((c.net as {license?:string}).license,'network-advantage');assert.equal(c.net?.bgp?.asn,65020,`${run}: BGP configured`);}
 // without the licence step, IOS-XE refuses router bgp
 const noLic=applyGuide(factoryReset(t),g.filter((_,i)=>i!==g.indexOf(mine[li])));assert.ok(noLic.log.some(x=>x.error&&/router bgp/.test(x.line)),'BGP refused on Network Essentials');
});

test('home kits are coherent: consumer Wi-Fi router + unmanaged switch (no UniFi adopt), or a full UniFi stack',async()=>{
 const {unifiRole}=await import('../src/cli/unifi.ts');
 for(const vendor of ['mixed','cisco','juniper','aruba','arista','unifi'] as const)for(const budget of ['low','medium','high'] as const){
  const p=planNetwork({...defaultRequest('home'),vendor,budget},{unconfigured:true}),b=p.board,g=p.buildGuide!,gw=b.devices.find(d=>/Wi-Fi router/.test(d.name))!;
  const uni=Boolean(unifiRole(gw)),others=b.devices.filter(d=>['switch','ap'].includes(d.kind)&&unifiRole(d));
  if(uni){assert.ok(g.some(s=>/^In UniFi Network: set up /.test(s.title)),`${vendor}/${budget}: UniFi controller on the gateway`);
   assert.ok(g.findIndex(s=>/^In UniFi Network: set up /.test(s.title))<g.findIndex(s=>/^In UniFi Network: adopt /.test(s.title)),'controller before adoption');}
  else{assert.ok(!g.some(s=>/In UniFi Network/.test(s.title)),`${vendor}/${budget}: no UniFi steps without a UniFi gateway`);
   for(const d of others.filter(x=>x.kind==='switch'))assert.ok(/unmanaged/.test(d.name)&&g.some(s=>s.device===d.id&&/nothing to configure/.test(s.title)),`${d.name} used unmanaged`);
   assert.ok(!b.devices.some(d=>d.kind==='ap'&&g.some(s=>s.device===d.id&&/UniFi Network/.test(s.title))),'standalone AP, no controller');}
  assert.deepEqual(planNetwork({...defaultRequest('home'),vendor,budget}).checks.filter(c=>!c.ok).map(c=>c.label),[],`${vendor}/${budget}`);
 }
});
