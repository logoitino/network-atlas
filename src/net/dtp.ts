/* DTP (Cisco Dynamic Trunking Protocol): `switchport mode dynamic auto|desirable` ports become trunks or access ports
   depending on the neighbour's mode — resolved from the cabling on every topology build (shared by the engine and the CLI). */
import type {Board,Device} from '../board.ts';
/** Operational port profiles for DTP ports: desirable+desirable/auto/trunk or auto+desirable/trunk → trunk (all VLANs);
    otherwise access (dtpAccessVlan, default 1). A `nonegotiate` trunk sends no DTP frames, so a dynamic neighbour stays access. Returns `b` itself when nothing changes. */
function dtpResolveRaw(b:Board):Board{let out=b;
 const mode=(d:Device,p:string):'auto'|'desirable'|'trunk'|'trunk-nonegotiate'|'access'|'none'=>{if(d.kind!=='switch')return 'none';const x=d.net?.ifaces?.[p] as {dtp?:string;nonegotiate?:boolean;routed?:boolean}|undefined;if(x?.routed)return 'none';if(x?.dtp)return x.dtp as 'auto'|'desirable';
  const pf=d.portProfiles?.[p];if(pf?.mode==='trunk')return x?.nonegotiate?'trunk-nonegotiate':'trunk';return 'access';};
 for(const d of b.devices){const dyn=Object.entries(d.net?.ifaces??{}).filter(([,x])=>(x as {dtp?:string}).dtp);if(!dyn.length)continue;const pp={...(out.devices.find(z=>z.id===d.id)!.portProfiles??{})};let changed=false;
  for(const [p,x] of dyn){const c=b.cables.find(k=>(k.a.device===d.id&&k.a.port===p)||(k.b.device===d.id&&k.b.port===p));const far=c?(c.a.device===d.id?c.b:c.a):undefined;const fd=far?b.devices.find(z=>z.id===far.device):undefined;
   const me=(x as {dtp:string}).dtp,them=fd&&fd.power!==false&&!fd.disabled.includes(far!.port)?mode(fd,far!.port):'none';
   const trunk=(me==='desirable'&&['desirable','auto','trunk'].includes(them))||(me==='auto'&&['desirable','trunk'].includes(them));
   const av=(x as {dtpAccessVlan?:number}).dtpAccessVlan??1;const want=trunk?{mode:'trunk' as const,allowed:Array.from({length:4094},(_,i)=>i+1)}:{mode:'access' as const,vlan:av};
   if(JSON.stringify(pp[p])!==JSON.stringify(want)){pp[p]=want;changed=true;}}
  if(changed)out={...out,devices:out.devices.map(z=>z.id===d.id?{...z,portProfiles:pp}:z)};}
 return out;}
export function dtpResolve(b:Board):Board{if(!b.devices.some(d=>Object.values(d.net?.ifaces??{}).some(x=>(x as {dtp?:string}).dtp)))return b;return dtpResolveRaw(b);}
