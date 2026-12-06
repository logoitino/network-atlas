import test from 'node:test';
import assert from 'node:assert/strict';
import {planNetwork,defaultRequest,applyGuide,configurableByCli,type NetworkTier,type BuildPhase} from '../src/planner/index.ts';
import {recommendEquipment} from '../src/planner/advisor.ts';
import {createNetRuntime,routesFor} from '../src/net/engine.ts';
import {flavorOf} from '../src/cli/common.ts';
import {unsavedChanges} from '../src/cli/assist.ts';
import {capacityReport} from '../src/capacity.ts';
import type {Board} from '../src/board.ts';
import {cableLengthM} from '../src/export/data.ts';

const TIERS:NetworkTier[]=['home','small-business','commercial','enterprise','data-center'];
const ORDER:BuildPhase[]=['rack','power','cable','console','base','l2','l3','services','endpoints','verify','save'];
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
 // Meta F16 stays available as a vendor option
 const meta=planNetwork({...defaultRequest('data-center'),vendor:'meta-ocp'});assert.ok(meta.board.devices.some(d=>flavorOf(d)==='fboss'));
 // advisor follows: configurable gear by default, Meta only when asked
 const rec=recommendEquipment({tier:'datacenter',users:0,wifi:false,redundancy:'full',dcRacks:4,servers:32});
 assert.ok(rec.items.every(i=>!/^(wedge|minipack)/.test(i.model)),rec.items.map(i=>i.model).join());
 assert.ok(recommendEquipment({tier:'datacenter',users:0,wifi:false,redundancy:'full',dcRacks:4,servers:32,vendor:'meta-ocp'}).items.some(i=>/^(wedge|minipack)/.test(i.model)));
});

test('build guide: ordered phases, exact CLI per device, verify commands, cabling with ports/types/lengths',()=>{
 for(const t of TIERS){
  const g=planNetwork(defaultRequest(t)).buildGuide!;assert.ok(g.length>5,t);
  const idx=g.map(s=>ORDER.indexOf(s.phase));assert.ok(idx.every(i=>i>=0));
  for(let i=1;i<idx.length;i++)assert.ok(idx[i]>=idx[i-1]||g[i].phase==='services',`${t}: ${g[i-1].phase} → ${g[i].phase}`);
  for(const s of g){assert.ok(s.title&&s.why,`${t}: step text`);if(['base','l2','l3','services'].includes(s.phase)&&s.cli)assert.ok(s.cli.length>1&&s.verify,`${t}: ${s.title} needs CLI + verify`);}
  const cab=g.filter(s=>s.phase==='cable');assert.ok(cab.length&&cab.every(s=>s.ui!.every(l=>/^C-\d{4}: .+ → .+ · .+ · [\d.]+ m$/.test(l))),`${t}: cable lines`);
  assert.ok(g.some(s=>s.phase==='verify'),`${t}: verify steps`);
 }
});

const VARIANTS:[string,import('../src/planner/index.ts').PlanRequest][]=[...TIERS.map(t=>[t,defaultRequest(t)] as [string,import('../src/planner/index.ts').PlanRequest]),
 ...(['juniper','aruba','mixed'] as const).flatMap(v=>(['small-business','commercial','enterprise','data-center'] as NetworkTier[]).map(t=>[`${t}/${v}`,{...defaultRequest(t),vendor:v}] as [string,import('../src/planner/index.ts').PlanRequest]))];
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
  for(const s of p.buildGuide!.filter(x=>x.apply)){const d=p.board.devices.find(x=>x.id===s.device)!;assert.ok(!configurableByCli(d),`${t}: ${d.name} (${flavorOf(d)}) needs a UI/apply step`);}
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
