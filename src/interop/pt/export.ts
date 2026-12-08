/* Network Atlas board → Packet Tracer XML: only what Packet Tracer can represent, plus the list of what was dropped
   (optics, racks/PDUs/power, data-center floor, sites, vendor configs PT cannot run, features PT lacks). */
import {at,ports,type Board,type Device} from '../../board.ts';
import {flavorOf,longIf} from '../../cli/common.ts';
import {runningConfig} from '../../cli/ios.ts';
import {hostAddressOf} from '../../net/topology.ts';
import {FEATURES} from '../../features.ts';
import {writePt,type PtDevice,type PtFile,type PtLink} from './schema.ts';
import {ptModelFor,ptPortName,hostPort,GENERIC} from './models.ts';
import {ptCableFor} from './cables.ts';
import {writePtServices} from './services.ts';
import {PT_SCALE} from './import.ts';

export type ExportResult={xml:string;dropped:string[]};
const DROP_CFG=/^(Building configuration|Current configuration|version |end$|!|license |platform |transceiver |hardware |memory |diagnostic |redundancy|license udi|boot-)/;

/** The device's running-config minus what a factory unit of the same model already has (blocks identical to the
    factory rendering are left out), so the export carries only what was configured. */
function changedConfig(d:Device):string[]{
 const blocks=(t:string)=>{const out:string[][]=[];for(const l of t.split('\n')){if(!l.trim()||DROP_CFG.test(l.trim()))continue;if(/^\s/.test(l)&&out.length)out[out.length-1].push(l);else out.push([l]);}return out;};
 const fac=new Set(blocks(runningConfig({...d,net:undefined,portProfiles:undefined,disabled:[]} as Device)).map(b=>b.join('\n').replace(/^hostname .*/,'')));
 // secrets: Network Atlas renders type-9 hashes with a fresh salt; Packet Tracer re-hashes on load, so the configured
 // secret is written as typed (keeps the export deterministic and loadable)
 const n=(d.net??{}) as {enableSecret?:string;users?:{name:string;secret?:string}[]};
 const plain=(l:string)=>{const e=l.match(/^enable secret \d+ \S+$/);if(e&&n.enableSecret&&!/^\$/.test(n.enableSecret))return `enable secret ${n.enableSecret}`;
  const u=l.match(/^username (\S+)(.*) secret \d+ \S+$/);const x=u&&(n.users??[]).find(y=>y.name===u[1]);return x?.secret&&!/^\$/.test(x.secret)?`username ${u![1]}${u![2]} secret ${x.secret}`:l;};
 // serial ports carry PT names (Serial0/1/N) in the exported config too
 const se=ports(d).filter(p=>/^Se\d+$/.test(p)).map(p=>[new RegExp(`\\b${longIf(d,p).replace(/[/.]/g,'\\$&')}\\b`,'g'),ptPortName(d,p)] as const);
 return blocks(runningConfig(d)).filter(b=>/^hostname /.test(b[0])||!fac.has(b.join('\n'))).flat().map(plain).map(l=>se.reduce((x,[re,to])=>x.replace(re,to),l));
}
/** `vlan N` / ` name X` blocks the running-config does not already carry, for every VLAN this switch uses. */
function vlanLines(d:Device,running:string[]):string[]{
 if(d.kind!=='switch')return [];
 const have=new Set(running.filter(l=>/^vlan \d+$/.test(l)).map(l=>Number(l.slice(5))));
 const named=(d.net?.vlans??{}) as Record<string,string>,want=new Map<number,string>();
 const usable=(n:number)=>n>1&&n<1002; // 1002-1005 are the reserved default VLANs; IOS refuses them
 for(const [id,name] of Object.entries(named)){const n=Number(id);if(usable(n)&&!have.has(n))want.set(n,name);}
 for(const p of Object.values(d.portProfiles??{})){const vs=p.mode==='access'?[p.vlan??1]:[...(p.allowed??[])];
  for(const v of vs)if(usable(v)&&!have.has(v)&&!want.has(v))want.set(v,named[String(v)]??`VLAN${String(v).padStart(4,'0')}`);}
 return [...want].sort((a,z)=>a[0]-z[0]).flatMap(([n,name])=>[`vlan ${n}`,` name ${name}`]);
}

/** Does this board use the feature? Keeps the dropped list to what the person would actually miss. */
function usesFeature(b:Board,id:string):boolean{
 const nets=b.devices.map(d=>d.net).filter(Boolean) as NonNullable<Device['net']>[];
 const has=(f:(n:NonNullable<Device['net']>)=>unknown)=>nets.some(n=>{const v=f(n);return Array.isArray(v)?v.length>0:v!==undefined&&v!==false;});
 switch(id){
  case 'poe':return b.devices.some(d=>['ap','phone'].includes(d.kind)||/camera|g5-/.test(String(d.modelKey)));
  case 'power':return b.racks.length>0||(b.serviceCables??[]).some(c=>c.media==='power');
  case 'mlag':return has(n=>(n as {mlag?:unknown}).mlag);
  case 'vxlan':return has(n=>(n as {vxlan?:unknown}).vxlan);
  case 'fwha':return b.devices.filter(d=>d.kind==='firewall').length>1;
  case 'rf':return b.devices.some(d=>d.kind==='ap');
  case 'qos':case 'nbar':return has(n=>(n as {qosMqc?:unknown}).qosMqc);
  case 'traffic':return false; // an estimate, not something a lab configures
  default:return false;
 }
}

export function exportPtXml(b:Board,o:{version?:string;activity?:boolean}={}):ExportResult{
 const dropped:string[]=[],out:PtDevice[]=[],names=new Map<string,string>();
 for(const d of b.devices){const pm=ptModelFor(d);if(!pm){dropped.push(`${d.name} (${d.kind}${d.modelKey?` ${d.modelKey}`:''}): no Packet Tracer equivalent`);continue;}
  if(pm.note)dropped.push(pm.note);names.set(d.id,d.name);
  const f=flavorOf(d),ios=f==='ios'&&d.kind!=='firewall';
  let running:string[]=[];
  if(ios){try{running=changedConfig(d);}catch{running=[];}if(running.some(l=>/^(enable secret|username \S+ .*secret) (?!\d+ )/.test(l)))dropped.push('Secrets are written as typed (Packet Tracer hashes them on load) — keep the exported file private');}
  else if(d.net&&['switch','router','firewall'].includes(d.kind)&&!/^(ISP|MPLS-PE)/.test(d.name)&&Object.keys(d.net).some(k=>!['saved','startup'].includes(k)))dropped.push(`${d.name}: ${f} configuration is not portable to Packet Tracer (re-enter it there)`);
  const saved=Boolean((d.net as {saved?:boolean}|undefined)?.saved);
  const isHost=['workstation','server','phone','ap'].includes(d.kind),h=isHost?hostAddressOf(d):undefined,hm=d.net?.host;
  const host=isHost&&hm?{...(hm.mode==='static'&&h?.ip?{ip:h.ip,mask:h.mask??'255.255.255.0',...(hm.gateway?{gateway:hm.gateway}:{}),...(hm.dns?{dns:hm.dns}:{})}:{}),...(hm.mode==='dhcp'?{dhcp:true}:{})}:undefined;
  // the whole port complement of the mapped device, not just the cabled ports: Packet Tracer draws the device from
  // this list, and a link can only land on a port the file declares
  const portList=isHost?[{name:ptPortName(d,hostPort(d)??'Cu1'),type:'eCopperFastEthernet'}]
   :ports(d).filter(p=>p!=='Mgmt0').map(p=>({name:ptPortName(d,p),type:/^Se\d/.test(p)?'eSerial':/^Fo/.test(p)?'eFiberGigabitEthernet':'eCopperGigabitEthernet'}));
  if(!isHost&&ports(d).includes('Mgmt0'))dropped.push(`${d.name}: the out-of-band management port (Packet Tracer has no management VRF)`);
  // the VLAN database: PT creates a VLAN implicitly when a port is assigned, with its own name, so send ours
  const vdb=vlanLines(d,running);if(vdb.length)running=[...vdb,...running];
  const sv=d.net?.services||d.net?.dhcpPools?.length?{...(d.net.services?{services:d.net.services}:{}),...(d.net.dhcpPools?.length?{dhcpPools:d.net.dhcpPools}:{})}:undefined;
  if(sv)dropped.push(...writePtServices(d.net).dropped.map(x=>`${d.name}: ${x}`));
  out.push({...(sv??{}),type:pm.type,model:pm.model,atlasModel:String(d.reference??d.modelKey??`${GENERIC}${d.kind}`),name:d.name,x:Math.round(d.x/PT_SCALE*100)/100,y:Math.round(d.y/PT_SCALE*100)/100,ports:portList,running,startup:saved?running:[],...(host?{host}:{})});
 }
 const links:PtLink[]=[];
 // passive patch panels / fibre enclosures have no PT equivalent: a run a → panel → … → panel → z becomes one link a ⇄ z
 const isPatch=(id:string)=>at(b,id)?.kind==='patch',other=(c:Board['cables'][number],id:string,p:string)=>c.a.device===id&&c.a.port===p?c.b:c.a;
 // a panel's front and rear ports pair up two by two, whatever they are named
 const partner=(id:string,port:string)=>{const d=at(b,id);if(!d)return undefined;const ps=ports(d),i=ps.indexOf(port);return i<0?undefined:ps[i%2?i-1:i+1];};
 const through=(id:string,port:string,seen:Set<string>):{device:string;port:string}|undefined=>{for(let i=0;i<8;i++){if(!isPatch(id))return {device:id,port};const pp=partner(id,port);if(!pp)return undefined;
   const nx=b.cables.find(x=>!seen.has(x.id)&&((x.a.device===id&&x.a.port===pp)||(x.b.device===id&&x.b.port===pp)));if(!nx)return undefined;seen.add(nx.id);const o=other(nx,id,pp);id=o.device;port=o.port;}return undefined;};
 const done=new Set<string>();let collapsed=0;
 // walk the runs that start outside a panel first; whatever is left is panel-to-panel riser and goes away with them
 const ends=b.cables.filter(c=>!isPatch(c.a.device)||!isPatch(c.b.device));
 const cables=ends.flatMap(c=>{if(done.has(c.id))return [];done.add(c.id);if(!isPatch(c.a.device)&&!isPatch(c.b.device))return [c];
  const [far,near]=isPatch(c.a.device)?[c.a,c.b]:[c.b,c.a];const end=through(far.device,far.port,done);if(!end||isPatch(end.device))return [];collapsed++;
  return [{...c,a:near,b:end}];});
 if(collapsed)dropped.push(`${collapsed} structured-cabling run(s) through patch panels exported as direct links (panels and riser cables are not in PT)`);
 for(const c of cables){const a=at(b,c.a.device),z=at(b,c.b.device);if(!a||!z||!names.has(a.id)||!names.has(z.id)){continue;}
  const like=(x:Device)=>['switch'].includes(x.kind)?'sw':['router','firewall'].includes(x.kind)?'rt':'host';const cb=ptCableFor(c.type,c.media,like(a)===like(z));if(cb.note)dropped.push(`${a.name} ⇄ ${z.name}: ${cb.note}`);
  const dceB=cb.pt==='eSerialDCE'&&(c as {dce?:string}).dce!=='a';// PT: the FROM end of an eSerialDCE cable is the DCE
  if(dceB){links.push({from:z.name,fromPort:ptPortName(z,c.b.port),to:a.name,toPort:ptPortName(a,c.a.port),cable:cb.pt,...(c.type?{atlasCable:c.type}:{})});continue;}
  links.push({from:a.name,fromPort:ptPortName(a,c.a.port),to:z.name,toPort:ptPortName(z,c.b.port),cable:cb.pt,...(c.type?{atlasCable:c.type}:{})});}
 const lost=cables.filter(c=>!names.has(c.a.device)||!names.has(c.b.device)).length;if(lost)dropped.push(`${lost} cable(s) to devices Packet Tracer cannot hold`);
 if((b.serviceCables??[]).length)dropped.push(`${b.serviceCables!.length} console / power cable(s) (service plane)`);
 if(b.racks.length)dropped.push(`${b.racks.length} rack(s), rack units and PDUs (PT physical view is not mapped)`);
 if(b.devices.some(d=>d.optics&&Object.keys(d.optics).length))dropped.push('Seated optics (SR/LR/DAC types) — PT ports have fixed media');
 if(b.sites?.length)dropped.push(`${b.sites.length} site(s) / world view, floor plans and data-center construction`);
 // only the features this board actually uses — a flat list of everything Packet Tracer lacks is noise
 for(const f of FEATURES.filter(f=>f.status!=='not-simulated'&&f.pt!==true))if(usesFeature(b,f.id))dropped.push(`${f.feature} — not modelled in Packet Tracer`);
 const file:PtFile={activity:Boolean(o.activity),version:o.version??'8.2.2.0400',devices:out,links,notes:(b.notes??[]).filter(n=>n.view==='network').map(n=>({x:Math.round(n.x/PT_SCALE*100)/100,y:Math.round(n.y/PT_SCALE*100)/100,text:n.text})),ignored:[]};
 return {xml:writePt(file),dropped:[...new Set(dropped)]};
}
