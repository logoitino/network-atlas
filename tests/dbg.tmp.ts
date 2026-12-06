import {planNetwork} from '../src/planner/index.ts';
import {defaultRequest} from '../src/planner/types.ts';
import {buildGuide,factoryReset} from '../src/planner/guide.ts';
import {flavorOf} from '../src/cli/common.ts';
import {runLiveCli,consoleStartCli} from '../src/manage.ts';
import {at,type Board,type Device} from '../src/board.ts';
const key=(x:Device|undefined)=>{const n=x?.net??{};return {ifs:Object.entries(n.ifaces??{}).filter(([,c])=>c.ip).map(([p,c])=>`${p}=${c.ip}/${c.mask}`).sort(),svis:Object.entries(n.svis??{}).filter(([,v])=>v.ip).map(([k,v])=>`${k}=${v.ip}`).sort(),pp:Object.entries(x?.portProfiles??{}).map(([p,v])=>`${p}:${v.mode==='access'?v.vlan:v.allowed.join(',')}`).sort(),
 routes:(n.routes??[]).map(r=>`${r.prefix}/${r.mask}>${r.nextHop}`).sort(),acl:[...Object.entries(n.ifaces??{}).flatMap(([p,c])=>[c.aclIn?`${p}<${c.aclIn}`:'',c.nativeVlan&&c.nativeVlan!==1?`${p}#${c.nativeVlan}`:'',...Object.entries(c.sub??{}).map(([k,v])=>(v as any).aclIn?`${p}.${k}<${(v as any).aclIn}`:'')]),...Object.entries(n.svis??{}).map(([k,v])=>(v as any).aclIn?`v${k}<${(v as any).aclIn}`:'')].filter(Boolean).sort(),dhcp:(n.dhcpPools??[]).map(p=>p.network).sort(),nat:Boolean(n.nat?.overload),ospf:(n.ospf?.networks??[]).map(x=>`${x.net}/${x.wildcard}`).sort(),bgp:(n.bgp?.neighbors??[]).map(x=>`${x.ip}:${x.remoteAs}`).sort(),routing:Boolean(n.ipRouting)};};
const cases=process.argv.slice(2);
for(const c of cases){const [t,v,dn]=c.split('/');const target=planNetwork({...defaultRequest(t as any),vendor:v as any}).board;const steps=buildGuide(target);
 const d=target.devices.find(x=>x.name===dn)!;let b:Board=factoryReset(target);let ss=consoleStartCli(at(b,d.id)!);const lines:string[]=[];
 for(const st of steps.filter(x=>x.device===d.id&&x.cli&&x.shell!=='host'&&x.phase!=='verify'))for(const line of st.cli!){const r=runLiveCli(b,d.id,ss,line);b=r.board;ss=r.session;lines.push(line+(r.output&&/error|%|Invalid|not/i.test(r.output)?'   !!'+r.output.replace(/\n/g,' | ').slice(0,150):''));}
 const g=key(at(b,d.id)),w=key(d);console.log('=====',c,flavorOf(d));
 for(const k of Object.keys(w) as (keyof typeof w)[]){const a=JSON.stringify(g[k]),z=JSON.stringify(w[k]);if(a!==z){const gs=new Set(Array.isArray(g[k])?g[k] as any:[g[k]]),ws=new Set(Array.isArray(w[k])?w[k] as any:[w[k]]);console.log(k,'missing:',Array.isArray(w[k])?[...ws].filter(x=>!gs.has(x)).slice(0,8):w[k],'extra:',Array.isArray(g[k])?[...gs].filter(x=>!ws.has(x)).slice(0,8):g[k]);}}
 if(process.env.SHOW)console.log(lines.join('\n'));
}
