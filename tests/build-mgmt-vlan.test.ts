/* The build plan builds the management network the planner draws (docs/PLAN-mgmt-vlan.md; Ian, 2026-12-11): VLAN 99 in every
   campus block with a managed access switch or AP, the gateway owns 10.<block>.99.1, every managed access switch gets a management
   address (.11 upward) and a default route to .1, and APs are managed on native VLAN 99 (they lease from a MGMT pool). UniFi below
   enterprise manages on VLAN 1, as the planner's mgVlan says. Before, a from-scratch campus had no management VLAN at all. */
import test from 'node:test';import assert from 'node:assert/strict';
import {make,blank,type Board,type Device} from '../src/board.ts';
import {planNetwork} from '../src/planner/index.ts';
import {defaultRequest} from '../src/planner/types.ts';
import {buildPlan} from '../src/net/build.ts';
import {portProfile} from '../src/switching.ts';
import {createNetRuntime} from '../src/net/engine.ts';
import {runLiveCli,consoleStartCli} from '../src/manage.ts';
import {flavorOf} from '../src/cli/common.ts';
type Any=any; // eslint-disable-line @typescript-eslint/no-explicit-any
const tier=(t:string,v:string,u=false)=>planNetwork({...defaultRequest(t as never),vendor:v} as never,u?{unconfigured:true}:undefined).board;
function built(b0:Board){let b=b0;const rt=createNetRuntime();for(let i=0;i<400;i++){const st=buildPlan(b).steps.find(s=>!s.done&&s.apply);if(!st)break;b=st.apply!(b);}
 for(const d of b.devices)if(d.net?.host?.mode==='dhcp')b=rt.dhcpRenew(b,d.id).board;return {b,rt};}
const n2=(s:string)=>s.split('.').map(Number);const inNet=(ip:string,net:string)=>n2(ip).slice(0,3).join('.')===n2(net).slice(0,3).join('.');
const defRoute=(d:Device)=>(d.net as Any)?.defaultGateway??((d.net?.routes??[]) as Any[]).find(r=>r.prefix==='0.0.0.0'&&r.mask==='0.0.0.0')?.nextHop;

test('small business (Cisco): VLAN 99 end to end: firewall sub-interface .1, both switches managed at .11/.12, the AP on native 99 with a MGMT lease, a PC reaches the far switch',()=>{
 const names=tier('small-business','cisco'),{b,rt}=built(tier('small-business','cisco',true));const by=(n:string)=>b.devices.find(d=>d.id===names.devices.find(x=>x.name===n)!.id)!;
 const a1=by('ACC-1'),a2=by('ACC-2'),ap=by('AP-1'),pc=by('PC-1');
 const ips=[a1,a2].map(s=>(s.net?.svis?.['99'] as Any)?.ip);assert.ok(ips.every(Boolean),`management SVIs: ${ips}`);const net99=ips[0].replace(/\.\d+$/,'.0');
 for(const s of [a1,a2])assert.equal(defRoute(s),ips[0].replace(/\.\d+$/,'.1'),`${s.name} default gateway`);
 const fw=b.devices.find(d=>d.kind==='firewall'&&Object.values(d.net?.ifaces??{}).some(i=>Object.values(i.sub??{}).some(x=>x.vlan===99)));assert.ok(fw,'the firewall owns VLAN 99');
 const c=b.cables.find(x=>x.a.device===ap.id||x.b.device===ap.id)!;const sw=b.devices.find(d=>d.id===(c.a.device===ap.id?c.b.device:c.a.device))!;const port=c.a.device===ap.id?c.b.port:c.a.port;
 const pp=portProfile(sw,port) as Any;assert.equal(pp.mode,'trunk');assert.ok(pp.allowed.includes(99)&&pp.allowed.includes(10),JSON.stringify(pp));assert.equal(sw.net?.ifaces?.[port]?.nativeVlan,99,'AP port native 99');
 const lease=rt.hostAddress(b,ap.id);assert.ok(lease.ip&&inNet(lease.ip,net99),`AP lease ${lease.ip} in ${net99}`);
 /* VLAN 99 is reached only from the management and server networks (Ian, 2026-12-13: block, and teach allow; tests/open-items-12-13.test.ts) */
 const srv=b.devices.find(d=>d.kind==='server'&&(rt.hostAddress(b,d.id).ip??'').includes('.50.'))!;assert.ok(rt.ping(b,srv.id,ips[1],{count:2}).ok,`a server reaches ACC-2's management address ${ips[1]}`);
 const no=rt.ping(b,pc.id,ips[1],{count:2});assert.ok(!no.ok,'PC-1 is refused');assert.match(no.output.join('\n'),/PROTECT-MGMT on .* To allow this host for the lab/);
});

test('every campus tier and vendor: each managed access switch has a VLAN 99 address and a default route to the block gateway, which owns .1',()=>{
 for(const t of ['small-business','commercial','enterprise'])for(const v of ['cisco','arista','juniper','aruba','mixed']){const names=tier(t,v),{b,rt}=built(tier(t,v,true));
  const plan=buildPlan(tier(t,v,true));const blocks=plan.design.blocks.filter((k:Any)=>k.mgmt);assert.ok(blocks.length>=1,`${t}/${v}: a management block`);
  for(const k of blocks as Any[]){const gw=`10.${k.idx}.99.1`;
   for(const id of k.sws){const s=b.devices.find(d=>d.id===id)!;const nm=names.devices.find(d=>d.id===id)!.name;
    if(k.gws.some((g:Device)=>g.id===id)||/unmanaged/i.test(nm)||['unifi','webui','none','fboss'].includes(flavorOf(s)))continue; /* gateways own .1/.2/.3; GUI / unmanaged switches have no CLI management address */
    const sv=(s.net?.svis?.['99'] as Any)?.ip;assert.ok(sv&&inNet(sv,`10.${k.idx}.99.0`),`${t}/${v} ${nm}: VLAN 99 address (${sv})`);assert.equal(defRoute(s),gw,`${t}/${v} ${nm}: default route`);
    assert.ok(rt.ping(b,k.gws[0].id,sv,{count:2}).ok,`${t}/${v}: ${names.devices.find(d=>d.id===k.gws[0].id)!.name} reaches ${nm} at ${sv}`);
    /* from another subnet too: the switch answers through its default route (EOS / AOS-CX use a static default route with routing off) */
    /* VLAN 99 admits only the management and server networks (2026-12-13): a server reaches the switch through its default route, a user PC is refused */
    const srv=b.devices.find(d=>d.kind==='server'&&/\.50\./.test(rt.hostAddress(b,d.id).ip??''));if(srv)assert.ok(rt.ping(b,srv.id,sv,{count:2}).ok,`${t}/${v}: ${srv.name} (servers) reaches ${nm} at ${sv}`);
    const pc=b.devices.find(d=>d.kind==='workstation'&&(rt.hostAddress(b,d.id).ip??'').startsWith(`10.${k.idx}.10.`));if(pc)assert.ok(!rt.ping(b,pc.id,sv,{count:2}).ok,`${t}/${v}: ${pc.name} (VLAN 10) is refused at ${nm}`);}}}
});

test('UniFi below enterprise manages on VLAN 1 (the Default network), as the planner does: no VLAN 99 in the build',()=>{
 for(const t of ['small-business','commercial']){const p=buildPlan(tier(t,'unifi',true));assert.ok(!p.design.blocks.some((k:Any)=>k.vlans.includes(99)),`${t}/unifi`);
  assert.ok(!p.steps.some(s=>/^build:mgmtip:/.test(s.id)),`${t}/unifi: no management-address step`);}
});

test('each management-address step: the lines typed into that switch\'s CLI store exactly what Apply stores (SVI 99 and the default route)',()=>{
 let n=0;for(const v of ['cisco','arista','juniper','aruba','mixed'])for(const t of ['small-business','commercial']){const b0=tier(t,v,true);
  for(const st of buildPlan(b0).steps.filter(s=>/^build:mgmtip:/.test(s.id))){const d0=b0.devices.find(d=>d.id===st.device)!;n++;
   let b:Board={...blank(),devices:[structuredClone(d0)]};let s:Any=consoleStartCli(b.devices[0]);if(s.setup){const r=runLiveCli(b,d0.id,s,'no');b=r.board;s=r.session;}
   const out:string[]=[];for(const l of ['enable',...st.cli[0].lines]){const r=runLiveCli(b,d0.id,s,l);b=r.board;s=r.session;if(l!=='enable')out.push(r.output);} /* Junos has no `enable` (as net-build.test skips it) */
   assert.ok(!out.some(o=>/% Invalid|% Incomplete|Command fail|syntax error|Unknown command|unknown command|Invalid input/.test(o)),`${t}/${v} ${st.title}: ${out.join(' | ').slice(0,400)}`);
   const typed=b.devices[0],ap=st.apply!({...blank(),devices:[structuredClone(d0)]}).devices[0];
   assert.deepEqual({ip:(typed.net?.svis?.['99'] as Any)?.ip,mask:(typed.net?.svis?.['99'] as Any)?.mask},{ip:(ap.net?.svis?.['99'] as Any)?.ip,mask:(ap.net?.svis?.['99'] as Any)?.mask},`${t}/${v} ${st.title}: SVI`);
   /* checker round 1: every field the lines touch, not just the address (AOS-CX / Junos turn routing on with an SVI address) */
   const pick=(d:Device)=>{const x=d.net as Any;return {svi:x?.svis?.['99']?{ip:x.svis['99'].ip,mask:x.svis['99'].mask}:undefined,dg:x?.defaultGateway,routes:(x?.routes??[]).map((r:Any)=>`${r.prefix}/${r.mask}>${r.nextHop}`).sort(),ipRouting:!!x?.ipRouting,vlan99:x?.vlans?.['99']};};
   assert.deepEqual(pick(ap),pick(typed),`${t}/${v} ${st.title}: Apply stores what the CLI stores`);
   }}
 assert.ok(n>=10,`checked ${n} steps`);
});

/* a guard (passes before the change too): applying the new steps never knocks the plan out of `consistent()` */
test('the plan keeps driving the advisor while the management steps are applied, and every step ends done',()=>{
 for(const v of ['cisco','juniper']){let b=tier('commercial',v,true);for(let i=0;i<400;i++){const p=buildPlan(b);const st=p.steps.find(s=>!s.done&&s.apply);if(!st)break;assert.ok(p.active,`${v}: plan active before ${st.title}`);b=st.apply!(b);}
  assert.ok(buildPlan(b).steps.every(s=>s.done),`${v}: all done`);}
});
void make;

test('checker round 1: the planner\'s access switches have a management gateway too, so a PC reaches them (before: an address and no way back)',()=>{
 const rt=createNetRuntime();
 for(const t of ['small-business','commercial','enterprise'])for(const v of ['cisco','arista','juniper','aruba','mixed']){let b=tier(t,v);for(const d of b.devices)if(d.net?.host?.mode==='dhcp')b=rt.dhcpRenew(b,d.id).board;
  const pc=b.devices.find(d=>d.kind==='workstation'&&/(^|-)PC-1$/.test(d.name))!;const acc=b.devices.filter(d=>d.kind==='switch'&&/ACC-/.test(d.name)&&!['unifi'].includes(flavorOf(d))&&(d.net?.svis?.['99'] as Any)?.ip);
  assert.ok(acc.length,`${t}/${v}: access switches with a VLAN 99 address`);
  /* the planner draws PROTECT-MGMT too (2026-12-13): a server reaches the access switches through their gateway, a user PC is refused */
  const srv=b.devices.find(d=>d.kind==='server'&&/\.50\./.test(rt.hostAddress(b,d.id).ip??''));
  for(const s of acc){assert.ok(defRoute(s),`${t}/${v} ${s.name}: a management gateway`);const ip=(s.net!.svis!['99'] as Any).ip;if(srv)assert.ok(rt.ping(b,srv.id,ip,{count:2}).ok,`${t}/${v}: ${srv.name} reaches ${s.name}`);assert.ok(!rt.ping(b,pc.id,ip,{count:2}).ok,`${t}/${v}: ${pc.name} is refused at ${s.name}`);}}
});
