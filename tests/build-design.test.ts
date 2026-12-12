/* HANDOFF 8b (docs/PLAN-arista-campus-dc.md): the build design classes a board as a data-centre fabric only when its endpoints are
   servers, or when it has no user endpoints at all (a switches-only EOS / NX-OS / FBOSS fabric). Before, an all-Arista campus with
   PCs, phones and APs was built as an eBGP fabric because EOS is a DC flavour. */
import test from 'node:test';import assert from 'node:assert/strict';
import {planNetwork} from '../src/planner/index.ts';
import {defaultRequest} from '../src/planner/types.ts';
import {buildPlan} from '../src/net/build.ts';
import {LAB_PRESETS} from '../src/labs.ts';
import {isHostDev} from '../src/net/topology.ts';
type Any=any; // eslint-disable-line @typescript-eslint/no-explicit-any
const mode=(b:Any)=>(buildPlan(b).design as Any).mode as string;
const plan=(t:Any,v:string)=>planNetwork({...defaultRequest(t),vendor:v} as never,{unconfigured:true}).board;

test('an all-Arista campus (PCs, phones, APs) is a campus: no eBGP fabric steps, cores keep the gateway role',()=>{
 for(const t of ['commercial','enterprise'] as const){const b=plan(t,'arista');assert.equal(mode(b),'campus',`${t}/arista`);
  assert.ok(!buildPlan(b).steps.some(s=>/^build:bgp:/.test(s.id)),`${t}/arista: no build:bgp steps`);}
});

test('real data centres stay DC: every data-center tier, the Meta pod lab, and a switches-only EOS fabric',()=>{
 for(const v of ['cisco','arista','juniper','aruba','mixed'])assert.equal(mode(plan('data-center',v)),'dc',`data-center/${v}`);
 const pod=(LAB_PRESETS as Any[]).find(p=>p.id==='meta-pod');assert.equal(mode(pod.make()),'dc','meta-pod');
 const dc=plan('data-center','arista');const bare={...dc,devices:dc.devices.filter((d:Any)=>!isHostDev(d)),cables:dc.cables.filter((c:Any)=>[c.a.device,c.b.device].every(id=>!isHostDev(dc.devices.find((d:Any)=>d.id===id))))};
 assert.equal(mode(bare),'dc','an EOS leaf/spine drawn with no endpoints yet');
});

test('checker: a DC with a management PC on its out-of-band switch stays a DC (eBGP fabric, not an OSPF campus)',()=>{
 for(const v of ['arista','cisco','mixed']){const dc=plan('data-center',v);const pc={...dc,devices:dc.devices.map((d:Any)=>d.id==='nms-1'?{...d,kind:'workstation'}:d)};
  assert.equal(mode(pc),'dc',`data-center/${v} with a workstation on mgmt-sw-1`);assert.ok(buildPlan(pc).steps.some(s=>/^build:bgp:/.test(s.id)),`${v}: fabric eBGP steps kept`);}
});

test('an all-Nexus campus (the Cisco commercial plan on Nexus 93180s) is a campus too',()=>{
 const b=plan('commercial','cisco');const nx={...b,devices:b.devices.map((d:Any)=>d.kind==='switch'?{...d,modelKey:'nexus-93180yc-fx',reference:undefined}:d)};
 assert.equal(mode(nx),'campus');assert.ok((buildPlan(nx).design as Any).blocks.some((k:Any)=>k.vlans.includes(10)&&k.gws.length===2),'a campus user block on the core pair'); /* one block since HANDOFF 8b: the cores' servers share it (VLAN 50), as the planner draws it */
});

test('checker round 2: an Arista office whose firewall Mgmt port is patched into an access switch stays a campus (that switch has data uplinks, so it is not an OOB switch)',async()=>{
 const {ports}=await import('../src/board.ts');const MG=/^(Mgmt|Management)/i;
 const b0=plan('commercial','arista');const nb=(id:string)=>b0.cables.flatMap((c:Any)=>c.a.device===id?[c.b.device]:c.b.device===id?[c.a.device]:[]);
 const users=b0.devices.filter((h:Any)=>isHostDev(h)&&h.kind!=='server'&&nb(h.id).includes('acc-1-1')).map((h:Any)=>h.id);
 const keep=new Set(['core-1','core-2','acc-1-1',...users,...b0.devices.filter((d:Any)=>['router','firewall','power','patch'].includes(d.kind)).map((d:Any)=>d.id)]);
 const base={...b0,devices:b0.devices.filter((d:Any)=>keep.has(d.id)),cables:b0.cables.filter((c:Any)=>keep.has(c.a.device)&&keep.has(c.b.device))};
 const used=new Set(base.cables.flatMap((c:Any)=>[`${c.a.device}|${c.a.port}`,`${c.b.device}|${c.b.port}`]));
 const fw=base.devices.find((d:Any)=>d.kind==='firewall'&&ports(d).some((p:string)=>MG.test(p)))!,acc=base.devices.find((d:Any)=>d.id==='acc-1-1')!;
 const mp=ports(fw).find((p:string)=>MG.test(p)&&!used.has(`${fw.id}|${p}`))!,sp=ports(acc).find((p:string)=>!used.has(`${acc.id}|${p}`)&&!MG.test(p))!;
 const withM={...base,cables:[...base.cables,{...base.cables[0],id:'fw-mgmt',a:{device:fw.id,port:mp},b:{device:acc.id,port:sp},type:'cat6a-ethernet'}]};
 assert.equal(mode(base),'campus','three EOS switches with PCs / phones / AP');assert.equal(mode(withM),'campus',`+ ${fw.name} ${mp} into ACC-1-1 ${sp}`);
});
