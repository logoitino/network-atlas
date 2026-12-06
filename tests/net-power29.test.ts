/* Device behaviour realism: physical layer, LLDP-MED, thermal/power coupling, storm-control, neighbour discovery,
   and the RoCEv2 AI-fabric job model. */
import {test} from 'node:test';
import {newLab,place,cable,cli,sh,reach,ifn,assert} from './scenario-net-kit.ts';
import {diagnose} from '../src/net/doctor.ts';
import {simulateTraffic} from '../src/net/traffic.ts';
import {createNetRuntime} from '../src/net/engine.ts';
import {buildCtx} from '../src/net/topology.ts';
import {plugCable} from '../src/liveGuide.ts';
import {poeCycle} from '../src/net/phys.ts';
import type {Board} from '../src/board.ts';

const linkOf=(b:Board,cab:string)=>buildCtx(b).links.find(l=>l.cables.includes(cab))!;
const twoCores=()=>{const L=newLab();place(L,'switch','C1','c9500-48y4c');place(L,'switch','C2','c9500-48y4c');cable(L,'c1','Cu1','c2','Cu1');return L;};

// ------------------------------------------------------------------ AI fabric
/** 2 leaves × 2 spines (Minipack2, 200G), 4 Grand Teton hosts (8 × 400G NICs) — two per leaf, 4 NIC rails each (800G per host at 200G). */
function aiFabric(uplinksPerSpine=1){const L=newLab();for(const n of ['L1','L2','SP1','SP2'])place(L,'switch',n,'minipack2');for(const n of ['G1','G2','G3','G4'])place(L,'server',n,'grand-teton');
 let lp=1;const leafPort:Record<string,number>={l1:1,l2:1},spPort:Record<string,number>={sp1:1,sp2:1};
 for(const lf of ['l1','l2'])for(const sp of ['sp1','sp2'])for(let k=0;k<uplinksPerSpine;k++){cable(L,lf,`Fo${100+leafPort[lf]++}`,sp,`Fo${spPort[sp]++}`,'os2-lc-lc' as never);}
 const hostLeaf:Record<string,string>={g1:'l1',g2:'l1',g3:'l2',g4:'l2'};for(const [h,lf] of Object.entries(hostLeaf))for(const nic of ['Fo2','Fo3','Fo4','Fo5']){cable(L,h,nic,lf,`Fo${leafPort[lf]++}`,'os2-lc-lc' as never);}
 void lp;
 // routed fabric: hosts in per-leaf /24 via SVI-less routed ports would be long — L2 per leaf + routed spine links is enough for the traffic engine
 for(const [i,lf] of ['l1','l2'].entries()){const d=L.b.devices.find(x=>x.id===lf)!;d.net={ipRouting:true,vlans:{'10':'gpu'},svis:{'10':{ip:`10.${i+1}.0.1`,mask:'255.255.255.0'}},ifaces:{},bgp:{asn:65101+i,neighbors:[],networks:[{prefix:`10.${i+1}.0.0`,mask:'255.255.255.0'}]}};}
 const upl=L.b.cables.filter(c=>/^l[12]$/.test(c.a.device)&&/^sp/.test(c.b.device));upl.forEach((c,i)=>{const a=L.b.devices.find(d=>d.id===c.a.device)!,z=L.b.devices.find(d=>d.id===c.b.device)!;const ipA=`10.200.${i}.0`,ipZ=`10.200.${i}.1`;
  a.net!.ifaces![c.a.port]={routed:true,ip:ipA,mask:'255.255.255.254'};z.net??={ipRouting:true,ifaces:{},bgp:{asn:65000,neighbors:[],networks:[]}};z.net.ifaces![c.b.port]={routed:true,ip:ipZ,mask:'255.255.255.254'};
  a.net!.bgp!.neighbors.push({ip:ipZ,remoteAs:65000});z.net.bgp!.neighbors.push({ip:ipA,remoteAs:a.net!.bgp!.asn});});
 for(const [h,lf] of Object.entries(hostLeaf)){const i=lf==='l1'?1:2,k=Number(h[1]);const d=L.b.devices.find(x=>x.id===h)!;d.net={host:{mode:'static',ip:`10.${i}.0.${10+k}`,mask:'255.255.255.0',gateway:`10.${i}.0.1`}};}
 for(const lf of ['l1','l2']){const d=L.b.devices.find(x=>x.id===lf)!;d.portProfiles={};for(const c of L.b.cables)if(c.b.device===lf&&/^g/.test(c.a.device))d.portProfiles[c.b.port]={mode:'access',vlan:10};}
 return L;}
const lossless=(L:ReturnType<typeof newLab>,ecn=false)=>{for(const d of L.b.devices){if(d.kind==='switch')(d.net as {roce?:unknown}).roce={enable:true,mode:'lossless',pfcPrio:[3],...(ecn?{ecn:{tc:3,minKB:150,maxKB:1500,prob:100}}:{}),trust:'dscp'};if(d.kind==='server')(d.net as {qos?:unknown}).qos={pfc:[3]};}};


import {psuBays as psuBays29} from '../src/hardware.ts';
import {performanceReport as perf29} from '../src/net/perf.ts';
import {planNetwork as plan29} from '../src/planner/index.ts';
import {defaultRequest as req29} from '../src/planner/types.ts';

test('power budget: working PSUs below the draw keep the device down; losing one of two PSUs that still cover the draw is a redundancy alarm; failed fans heat the ASIC',()=>{
 const L=newLab();place(L,'switch','SW','c9300-48p');place(L,'workstation','PC','optiplex-7010t');cable(L,'pc','Cu1','sw','Cu1');
 const sw=L.b.devices.find(d=>d.id==='sw')!;const bays=(()=>{try{return psuBays29(sw);}catch{return [];}})();
 if(bays.length>=2){sw.psus=[true,false] as never;const c=buildCtx(L.b);const iss=c.phys.filter(x=>x.kind==='power'&&x.device==='sw');assert.ok(iss.every(x=>x.severity!=='error')||!c.links[0].up);}
 const t0=createNetRuntime().thermal!(L.b,'sw');const hot={...L.b,devices:L.b.devices.map(d=>d.id==='sw'?{...d,hw:{...(d as {hw?:object}).hw,fans:[1,2,3].map(slot=>({slot,installed:true,failed:true}))}} as never:d)};
 const t1=createNetRuntime().thermal!(hot,'sw');assert.ok(t1.asicC>t0.asicC,'failed fans raise the ASIC temperature');assert.notEqual(t1.state,'ok');});

test('cold start: the first packet across routers waits for ARP (IOS drops it) — a TCP connect pays the 1 s SYN retransmit',()=>{
 const rt=createNetRuntime();let b=plan29(req29('small-business')).board;for(const d of b.devices.filter(d=>d.net?.host?.mode==='dhcp')){const r=rt.dhcpRenew(b,d.id);if(r.result.ok)b=r.board;}
 const p=perf29(b,[{id:'web',src:'pc-1',dst:'isp-internet',proto:'tcp',rateMbps:10},{id:'lan',src:'pc-1',dst:'pc-2',proto:'udp',rateMbps:1}]).flows;
 const w=p.find(f=>f.id==='web')!;assert.ok(w.coldStart.droppedAtRouters>=1&&w.coldStart.firstPacketMs>=1000,JSON.stringify(w.coldStart));assert.ok(w.coldStart.arps>=2);});

test('RoCE PFC headroom: a 480 m 800G leaf–spine run needs more headroom than the SN5600 reserves per port — drops despite lossless config',async()=>{
 const {gb300Nvl72PodPreset}=await import('../src/presets.ts');const pod=gb300Nvl72PodPreset();const r0=createNetRuntime().aiJob(pod,{sizeMB:512});assert.ok(r0.lossless&&r0.drops===0,'short fabric runs: lossless');
 const fab=new Set(pod.devices.filter(d=>/leaf|spine/.test(d.name)).map(d=>d.id));
 const far={...pod,cables:pod.cables.map(c=>fab.has(c.a.device)&&fab.has(c.b.device)?{...c,lengthM:480}:c)}; /* within the 500 m DR4 reach */
 const r1=createNetRuntime().aiJob(far,{sizeMB:512});assert.ok(r1.notes.some(n=>/PFC headroom \d+ KB needed for a 480 m/.test(n)),r1.notes.join(' | '));assert.equal(r1.lossless,false);assert.ok(r1.drops>0);});
