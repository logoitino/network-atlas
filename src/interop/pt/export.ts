/* Network Atlas board → Packet Tracer XML: only what Packet Tracer can represent, plus the list of what was dropped
   (optics, racks/PDUs/power, data-center floor, sites, vendor configs PT cannot run, features PT lacks). */
import {at,type Board,type Device} from '../../board.ts';
import {flavorOf} from '../../cli/common.ts';
import {runningConfig} from '../../cli/ios.ts';
import {hostAddressOf} from '../../net/topology.ts';
import {FEATURES} from '../../features.ts';
import {writePt,type PtDevice,type PtFile,type PtLink} from './schema.ts';
import {ptModelFor,ptPortName,hostPort} from './models.ts';
import {ptCableFor} from './cables.ts';
import {PT_SCALE} from './import.ts';

export type ExportResult={xml:string;dropped:string[]};
const DROP_CFG=/^(Building configuration|Current configuration|version |end$|!|license |platform |transceiver |hardware |memory |diagnostic |redundancy|license udi|boot-)/;

export function exportPtXml(b:Board,o:{version?:string;activity?:boolean}={}):ExportResult{
 const dropped:string[]=[],out:PtDevice[]=[],names=new Map<string,string>();
 for(const d of b.devices){const pm=ptModelFor(d);if(!pm){dropped.push(`${d.name} (${d.kind}${d.modelKey?` ${d.modelKey}`:''}): no Packet Tracer equivalent`);continue;}
  if(pm.note)dropped.push(pm.note);names.set(d.id,d.name);
  const f=flavorOf(d),ios=f==='ios'&&d.kind!=='firewall';
  let running:string[]=[];
  if(ios){try{running=runningConfig(d).split('\n').filter(l=>l.trim()&&!DROP_CFG.test(l.trim()));}catch{running=[];}}
  else if(d.net&&['switch','router','firewall'].includes(d.kind)&&!/^(ISP|MPLS-PE)/.test(d.name)&&Object.keys(d.net).some(k=>!['saved','startup'].includes(k)))dropped.push(`${d.name}: ${f} configuration is not portable to Packet Tracer (re-enter it there)`);
  const saved=Boolean((d.net as {saved?:boolean}|undefined)?.saved);
  const isHost=['workstation','server','phone','ap'].includes(d.kind),h=isHost?hostAddressOf(d):undefined,hm=d.net?.host;
  const host=isHost&&hm?{...(hm.mode==='static'&&h?.ip?{ip:h.ip,mask:h.mask??'255.255.255.0',...(hm.gateway?{gateway:hm.gateway}:{}),...(hm.dns?{dns:hm.dns}:{})}:{}),...(hm.mode==='dhcp'?{dhcp:true}:{})}:undefined;
  const used=b.cables.flatMap(c=>c.a.device===d.id?[c.a.port]:c.b.device===d.id?[c.b.port]:[]);
  const ports=isHost?[{name:ptPortName(d,hostPort(d)??'Cu1'),type:'eCopperFastEthernet'}]:[...new Set(used)].sort().map(p=>({name:ptPortName(d,p),type:/^Fo/.test(p)?'eFiberGigabitEthernet':'eCopperGigabitEthernet'}));
  out.push({type:pm.type,model:pm.model,name:d.name,x:Math.round(d.x/PT_SCALE*100)/100,y:Math.round(d.y/PT_SCALE*100)/100,ports,running,startup:saved?running:[],...(host?{host}:{})});
 }
 const links:PtLink[]=[];
 for(const c of b.cables){const a=at(b,c.a.device),z=at(b,c.b.device);if(!a||!z||!names.has(a.id)||!names.has(z.id)){continue;}
  const like=(x:Device)=>['switch'].includes(x.kind)?'sw':['router','firewall'].includes(x.kind)?'rt':'host';const cb=ptCableFor(c.type,c.media,like(a)===like(z));if(cb.note)dropped.push(`${a.name} ⇄ ${z.name}: ${cb.note}`);
  links.push({from:a.name,fromPort:ptPortName(a,c.a.port),to:z.name,toPort:ptPortName(z,c.b.port),cable:cb.pt});}
 const lost=b.cables.filter(c=>!names.has(c.a.device)||!names.has(c.b.device)).length;if(lost)dropped.push(`${lost} cable(s) to devices Packet Tracer cannot hold`);
 if((b.serviceCables??[]).length)dropped.push(`${b.serviceCables!.length} console / power cable(s) (service plane)`);
 if(b.racks.length)dropped.push(`${b.racks.length} rack(s), rack units and PDUs (PT physical view is not mapped)`);
 if(b.devices.some(d=>d.optics&&Object.keys(d.optics).length))dropped.push('Seated optics (SR/LR/DAC types) — PT ports have fixed media');
 if(b.sites?.length)dropped.push(`${b.sites.length} site(s) / world view, floor plans and data-center construction`);
 const noPt=FEATURES.filter(f=>f.status!=='not-simulated'&&f.pt!==true).map(f=>f.feature);dropped.push(`Network Atlas features Packet Tracer does not model: ${noPt.join('; ')}`);
 const file:PtFile={activity:Boolean(o.activity),version:o.version??'8.2.2.0400',devices:out,links,notes:(b.notes??[]).filter(n=>n.view==='network').map(n=>({x:Math.round(n.x/PT_SCALE*100)/100,y:Math.round(n.y/PT_SCALE*100)/100,text:n.text})),ignored:[]};
 return {xml:writePt(file),dropped:[...new Set(dropped)]};
}
