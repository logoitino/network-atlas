/* Incremental topology (v33): a new board revision rebuilds only what its edit touched — independent components (racks, sites
   with no shared control plane), routing when router inputs changed, floods per L2 island, return routes per routing signature —
   and must give exactly the result of a full rebuild. Property test: random edits (unplug, replug, cross-connect, shut, VLAN change,
   power, drag), incremental vs full (caches off, fresh objects) compared field by field: links (in order), interfaces, RIBs, OSPF
   adjacencies, STP (per-port state, roots), channels, PoE, physical issues, BGP, CPU, MLAG, MAC owners, doctor findings and advice. */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {blank,make} from '../src/board.ts';
import {addDcSite} from '../src/dc/model.ts';
import {planNetwork} from '../src/planner/index.ts';
import {defaultRequest} from '../src/planner/types.ts';
import {importAsSiteDetailed} from '../src/world/sites.ts';
import {componentStats} from '../src/net/topology.ts';
import type {Board,Device,Cable} from '../src/board.ts';
import {buildCtx,setIncrementalTopology,type Ctx} from '../src/net/topology.ts';
import {diagnose} from '../src/net/doctor.ts';
import {nextBestActions} from '../src/net/advisor.ts';
function dumpCtx(c:Ctx){const J=JSON.stringify,ep=(e:{dev:Device;port:string})=>e.dev.id+':'+e.port;
 const srt=(a:string[])=>[...a].sort();
 return {
  links:c.links.map(l=>J([l.id,l.up,l.reason,l.speed,l.eff,ep(l.a),ep(l.b),l.cables,l.wifi,l.stack,l.members?.map(m=>m.a+m.b+m.cable)])),
  ifs:[...c.ifs].map(([k,v])=>k+'='+J(v.map(i=>[i.key,i.name,i.kind,i.ip,i.mask,i.up,i.admin,i.vlan,i.vip,i.vrf,i.speed,i.cost,i.mac,i.method,i.dev.id]))),
  rib:[...c.rib].map(([k,v])=>k+'='+J(v)),adj:[...c.adj].map(([k,v])=>k+'='+J(v.map(a=>[a.me.key,a.nbr.key,a.state,a.area]))),rid:J([...c.rid]),
  stp:srt([...c.stp].map(([k,v])=>k+J(v))),root:J(c.stpRes.rootBridge),rows:srt(c.stpRes.ports.map(r=>J(r))),vlans:J(c.vlans),
  chans:srt(c.channels.map(x=>J(x))),err:srt([...c.errDisabled]),bgp:J([...c.bgpUp]),bgpi:J([...c.bgpInfo]),poe:c.poe.map(x=>J(x)),phys:srt(c.phys.map(x=>J(x))),
  pvid:srt(c.pvidMismatch.map(x=>J(x))),cpu:J([...(c.cpu??[])]),mlag:J([...(c.mlag??[])].map(([k,v])=>[k,{...v,peerLinkPorts:[...v.peerLinkPorts],mlagPorts:[...v.mlagPorts]}])),
  mu:srt([...c.memberUp].map(x=>J(x))),dead:srt([...(c.deadRuns??[])].map(x=>J(x))),peer:srt([...c.peer].map(([k,v])=>k+'>'+v.link.id+ep(v.peer))),
  mac:srt([...c.macOwners].map(([k,v])=>k+v.map(i=>i.key).join())),ovf:J([...c.ribOverflow].map(([k,v])=>[k,v.limit,v.dropped.length])),
 };}
function dumpAll(b:Board){const c=buildCtx(b);const d=diagnose(b);const a=nextBestActions(b,{});
 return {...dumpCtx(c),findings:d.findings.map(f=>JSON.stringify([f.id,f.severity,f.title,f.detail])),advice:a.map(x=>JSON.stringify([x.id,x.title]))};}
function compare(b:Board):string[]{setIncrementalTopology(true);const inc=dumpAll(b);setIncrementalTopology(false);const full=dumpAll(structuredClone(b));setIncrementalTopology(true);
 const diffs:string[]=[];for(const k of Object.keys(full) as (keyof typeof full)[]){const x=inc[k],y=full[k];const xs=Array.isArray(x)?x:[x],ys=Array.isArray(y)?y:[y];
  if(xs.length!==ys.length){diffs.push(`${k}: ${xs.length} vs ${ys.length}`);continue;}for(let i=0;i<xs.length;i++)if(xs[i]!==ys[i]){diffs.push(`${k}[${i}]: ${String(xs[i]).slice(0,240)}\n   full: ${String(ys[i]).slice(0,240)}`);break;}}
 return diffs;}
/** deterministic random edits (immutable revisions, like the UI) */
function rng(seed:number){let s=seed>>>0||1;return ()=>{s^=s<<13;s>>>=0;s^=s>>17;s^=s<<5;s>>>=0;return s/4294967296;};}
function edit(b:Board,r:()=>number,n:number):{b:Board;what:string}{const pick=<T,>(a:T[])=>a[Math.floor(r()*a.length)];const k=Math.floor(r()*7);
 const setDev=(d:Device,nd:Device)=>({...b,devices:b.devices.map(x=>x===d?nd:x)});
 if(k===0&&b.cables.length){const c=pick(b.cables);return {b:{...b,cables:b.cables.filter(x=>x!==c)},what:'unplug '+c.id};}
 if(k===1&&b.cables.length){const c=pick(b.cables);return {b:{...b,cables:[...b.cables.filter(x=>x!==c),{...c,id:c.id+'~'+n}]},what:'replug '+c.id};}
 if(k===2){const d=pick(b.devices.filter(x=>x.kind==='switch'));if(d){const p=pick(b.cables.filter(c=>c.a.device===d.id||c.b.device===d.id).map(c=>c.a.device===d.id?c.a.port:c.b.port));if(p){const on=d.disabled.includes(p);return {b:setDev(d,{...d,disabled:on?d.disabled.filter(x=>x!==p):[...d.disabled,p]}),what:(on?'enable ':'shut ')+d.id+' '+p};}}}
 if(k===3){const d=pick(b.devices.filter(x=>x.kind==='switch'));if(d){const p=pick(b.cables.filter(c=>c.a.device===d.id||c.b.device===d.id).map(c=>c.a.device===d.id?c.a.port:c.b.port));if(p){const v=pick([10,20,30,99]);return {b:setDev(d,{...d,portProfiles:{...(d.portProfiles??{}),[p]:{mode:'access',vlan:v} as never}}),what:`vlan ${v} on ${d.id} ${p}`};}}}
 if(k===4){const d=pick(b.devices.filter(x=>x.kind!=='patch'));return {b:setDev(d,{...d,power:!d.power}),what:'power '+d.id};}
 if(k===5){const d=pick(b.devices);return {b:setDev(d,{...d,x:d.x+Math.round(r()*400-200),y:d.y+Math.round(r()*300-150)}),what:'move '+d.id};}
 const cs=b.cables;if(cs.length>1){const c1=pick(cs),c2=pick(cs);if(c1!==c2){return {b:{...b,cables:[...cs.filter(x=>x!==c1&&x!==c2),{...c1,id:'x'+n,b:c2.b} as Cable]},what:`cross ${c1.id}/${c2.id}`};}}
 return {b,what:'noop'};}

function dc400():Board{const {board}=addDcSite(blank(),'DC',{halls:2,rowsPerHall:10,racksPerRow:20,kWPerRack:8,maxBoardRacks:400});const b=board;let n=0;
 for(let i=0;i<b.racks.length;i++){b.devices.push({...make('switch',n++),id:`tor${i}`,name:`tor${i}`,modelKey:'c9300-48p',rack:b.racks[i].id,unit:40} as never);
  for(let k=0;k<4;k++){b.devices.push({...make('server',n++),id:`s${i}-${k}`,name:`s${i}-${k}`,modelKey:'r760',rack:b.racks[i].id,unit:1+k*2} as never);b.cables.push({id:`c${i}-${k}`,a:{device:`s${i}-${k}`,port:'Cu1'},b:{device:`tor${i}`,port:`Cu${k+1}`},media:'copper',type:'cat6-ethernet'} as Cable);}}
 return b;}
const TIERS=['home','small-business','commercial','enterprise','data-center'] as const;
function world():Board{let b=blank();for(let i=0;i<5;i++){const t=TIERS[i];b=importAsSiteDetailed(b,planNetwork(defaultRequest(t)).board,t==='data-center'?'datacenter':t,{name:`${t}-${i}`}).board;}return b;}
function dcs():Board{let b=blank();for(let i=0;i<3;i++)b=importAsSiteDetailed(b,planNetwork(defaultRequest('data-center')).board,'datacenter',{name:`DC-${i}`}).board;return b;}
function run(name:string,b0:Board,seed:number,steps:number){let b=b0;const r=rng(seed);let d=compare(b);assert.deepEqual(d,[],`${name} base`);
 for(let i=0;i<steps;i++){const e=edit(b,r,i);b=e.b;d=compare(b);assert.deepEqual(d,[],`${name} after ${e.what}`);}}

test('400-rack DC: random edits — incremental (per-rack components) == full rebuild, and only the edited component rebuilds',()=>{
 const b=dc400();run('dc400',b,11,6);
 const s0={...componentStats};setIncrementalTopology(true);const c=b.cables[7];const nb={...b,cables:[...b.cables.filter(x=>x!==c),{...c,id:'re-plug'}]};dumpAll(nb);
 assert.equal(componentStats.built-s0.built,1,'one component rebuilt');assert.ok(componentStats.reused-s0.reused>=399);});
test('5-site world (single-build path: routing / flood / return-route reuse): random edits — incremental == full',()=>run('world',world(),7,6));
test('three planner data centres (spine-leaf, eBGP; component path): random edits — incremental == full',()=>run('dcs',dcs(),3,6));
test('an earlier board edited in place never leaks into a later equal-content board',()=>{
 const a=dc400();dumpAll(a);const sw=a.devices.find(d=>d.id==='tor5')!;sw.power=false; /* in place, after its context was cached */
 const fresh=dc400();assert.deepEqual(compare(fresh),[]);assert.ok(dumpAll(fresh).links.some(l=>l.includes('"c5-0",true')),'fresh board: rack 5 links up');});
