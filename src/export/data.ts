/* Design data views over a board: bill of materials, IP plan, interface addresses, cabling schedule,
   VLAN list and per-device configuration files. All pure and deterministic (no clocks, no random ids):
   rows are ordered by device name and port order, never by internal ids. */
import {CABLE_TYPES,at,deviceUnits,floorRows,ports,rackLabel,rackStandard,rackRow,type Board,type Cable,type CableType,type Device} from '../board.ts';
import {hasDualPsu,linkDetail,portOptic,psuBays,transceivers,type OpticKind} from '../hardware.ts';
import {moduleInstalled,moduleSlots} from '../anatomy.ts';
import {physicalPortForSlot} from '../physicalPorts.ts';
import {portMedium} from '../board.ts';
import {QSFP_OPTICS,isQsfpOptic} from '../optics.ts';
import {deviceModelLabel} from '../references.ts';
import {powerProfile,BTU_PER_W} from '../power.ts';
import {ROLE_STYLE,deviceRole} from '../roles.ts';
import {hostAddressOf} from '../net/topology.ts';
import {cliName,flavorOf} from '../cli/common.ts';
import {runningConfig} from '../cli/ios.ts';
import {junosSet} from '../cli/junos.ts';

const byName=(a:Device,b:Device)=>a.name.localeCompare(b.name,'en',{numeric:true})||a.id.localeCompare(b.id);
const ip2n=(ip:string)=>ip.split('.').reduce((a,o)=>a*256+Number(o),0);
const n2ip=(n:number)=>[24,16,8,0].map(s=>Math.floor(n/2**s)%256).join('.');
const maskLen=(m:string)=>{const s=ip2n(m).toString(2).padStart(32,'0'),i=s.indexOf('0');return i<0?32:i;};
const isIp=(s:unknown):s is string=>typeof s==='string'&&/^(\d{1,3}\.){3}\d{1,3}$/.test(s)&&s.split('.').every(o=>Number(o)<=255);
const netOf=(ip:string,len:number)=>{const size=2**(32-len);return n2ip(Math.floor(ip2n(ip)/size)*size);};
export const modelKeyOf=(d:Device)=>String(d.reference??d.modelKey??d.kind);
const price=(b:Board,key:string)=>{const p=b.project?.prices?.[key];return typeof p==='number'&&Number.isFinite(p)?p:undefined;};
export const portName=(d:Device,p:string)=>{try{return cliName(d,p);}catch{return p;}};

/* ======================================================================== cable length */
const STD_PATCH=[0.5,1,1.5,2,3];
/** Estimated length: in-rack 0.5–3 m patch by U distance; between racks 3 m + 0.6 m per rack position and +3 m per row;
    otherwise map distance (≈ 40 map units per metre, minimum 2 m) — rounded up to 0.5 m. */
export function cableLengthM(b:Board,c:Cable):number{
 const a=at(b,c.a.device),z=at(b,c.b.device);if(!a||!z)return 2;
 const ra=b.racks.find(r=>r.id===a.rack),rz=b.racks.find(r=>r.id===z.rack);
 const up=(m:number)=>Math.ceil(m*2)/2;
 if(ra&&ra===rz){const per=rackStandard(ra)==='orv3'?0.048:0.0445,m=Math.abs(a.unit-z.unit)*per+0.6;return STD_PATCH.find(s=>s>=m)??3;}
 if(ra&&rz){
  const rows=floorRows(b),ri=(r:typeof ra)=>rows.findIndex(x=>x.row===rackRow(r)),pi=(r:typeof ra)=>rows[ri(r)]?.racks.findIndex(x=>x.id===r.id)??0;
  return up(3+0.6*Math.abs(pi(ra)-pi(rz))+3*Math.abs(ri(ra)-ri(rz)));
 }
 return up(Math.max(2,Math.hypot(a.x-z.x,a.y-z.y)/40));
}

/* ======================================================================== BOM */
export type BomRow={category:'Chassis'|'Modules'|'Power supplies'|'Optics'|'Cables'|'Racks & power';item:string;model:string;qty:number;ru?:number;
 /** Typical watts per unit and for the line (= each × qty); powerTypW is the line total (kept for older callers). */
 wEach?:number;wTotal?:number;powerTypW?:number;powerMaxW?:number;unitPrice?:number;total?:number;notes?:string;key?:string};
export type Bom={rows:BomRow[];totals:{devices:number;ru:number;powerTypW:number;powerMaxW:number;heatBtu:number;cost?:number;priced:number;unpriced:number;currency?:string}};
const DAC_OPTICS=new Set<string>(['DAC','DAC100','DAC200','DAC400','AOC100']);
/** Orderable part numbers for the models this lab simulates (vendor SKUs where a single base SKU exists). */
const SKU:Record<string,string>={'c9300-48p':'C9300-48P','c9200l-24p-4x':'C9200L-24P-4X','c9500-48y4c':'C9500-48Y4C','ex4300-48p':'EX4300-48P','cx6300m-48p':'JL661A','c8300-2n2s-4t2x':'C8300-2N2S-4T2X','mx204':'MX204',
 'r760':'PowerEdge R760','r660':'PowerEdge R660','dl380-g11':'ProLiant DL380 Gen11','fpr-1140':'FPR1140-NGFW-K9','pa-3220':'PA-3220','fortigate-100f':'FG-100F','cch-01u':'CCH-01U','precision-5680':'Precision 5680','optiplex-7010t':'OptiPlex 7010 Tower',
 'cw9166i':'CW9166I','ap-635':'AP-635','cp-8841':'CP-8841-K9','wedge100s-32x':'Wedge 100S-32X','wedge400':'Wedge 400','minipack':'Minipack','minipack2':'Minipack2','backpack':'Backpack','arista-7368x4':'DCS-7368X4',
 'yosemite-v3':'Yosemite V3','tioga-pass':'Tioga Pass','grand-teton':'Grand Teton','bryce-canyon':'Bryce Canyon','orv3-power-shelf':'ORv3 power shelf','orv3-bbu-shelf':'ORv3 BBU shelf',
 'nexus-93180yc-fx3':'N9K-C93180YC-FX3','qfx5120-48y':'QFX5120-48Y-AFO','cx-8325-jl625a':'JL625A'};
export const skuOf=(d:Device)=>SKU[modelKeyOf(d)]??modelKeyOf(d);
const descOf=(d:Device)=>deviceModelLabel(d).replace(/^(Cisco|Juniper|HPE Aruba|HPE|Dell|Fortinet|Palo Alto Networks|Corning|Arista|Meta · OCP|OCP)\s+/,'');
/** Transceiver part by optic kind and cage: Cisco SKUs in Cisco cages, IEEE names elsewhere. */
function opticPart(d:Device,p:string,o:string):{model:string;item:string}{
 const conn=String(physicalPortForSlot(d,p)?.connector??''),cisco=flavorOf(d)==='ios'||flavorOf(d)==='nxos';
 if(isQsfpOptic(o)){const q=QSFP_OPTICS[o];return {model:`${q.cls}-${q.rate}G-${o.replace(/-\d+$/,'')}`,item:q.label};}
 const rate=conn==='SFP28'?25:conn==='SFP'?1:10;
 if(o==='SR')return rate===1?{model:cisco?'GLC-SX-MMD':'1000BASE-SX SFP',item:'1G SX SFP · 850 nm multimode'}:{model:cisco?(rate===25?'SFP-25G-SR-S':'SFP-10G-SR'):`${rate}GBASE-SR SFP${rate===25?'28':'+'}`,item:`${rate}G SR SFP${rate===25?'28':'+'} · 850 nm multimode`};
 if(o==='LR')return rate===1?{model:cisco?'GLC-LH-SMD':'1000BASE-LX SFP',item:'1G LX SFP · 1310 nm single-mode'}:{model:cisco?(rate===25?'SFP-25G-LR-S':'SFP-10G-LR'):`${rate}GBASE-LR SFP${rate===25?'28':'+'}`,item:`${rate}G LR SFP${rate===25?'28':'+'} · 1310 nm single-mode`};
 return {model:o,item:transceivers[o as OpticKind]?.label??o};
}
export function bom(b:Board):Bom{
 const rows:BomRow[]=[],add=(r:BomRow)=>{const p=r.key?price(b,r.key)??price(b,r.model):price(b,r.model);rows.push({...r,...(p!==undefined?{unitPrice:p,total:Math.round(p*r.qty*100)/100}:{})});};
 const tally=<T,>(m:Map<string,T&{qty:number;names:string[]}>,k:string,init:T,name:string)=>{const e=m.get(k)??(m.set(k,{...init,qty:0,names:[]}),m.get(k)!);e.qty++;e.names.push(name);};
 const names=(list:string[])=>list.length<=6?list.join(', '):`${list.slice(0,4).join(', ')} … (+${list.length-4})`;
 // chassis (everything except rack power) grouped by role + exact model
 const groups=new Map<string,Device[]>();
 for(const d of [...b.devices].sort(byName)){if(d.kind==='power')continue;const k=deviceRole(d,b)+'|'+modelKeyOf(d);(groups.get(k)??groups.set(k,[]).get(k)!).push(d);}
 const order=Object.keys(ROLE_STYLE);
 for(const [,list] of [...groups].sort((x,y)=>order.indexOf(x[0].split('|')[0])-order.indexOf(y[0].split('|')[0])||x[0].localeCompare(y[0]))){
  const d=list[0],p=powerProfile(d),u=deviceUnits(d);
  add({category:'Chassis',item:`${ROLE_STYLE[deviceRole(d,b)].label} — ${descOf(d)}`,model:skuOf(d),qty:list.length,...(u?{ru:u*list.length}:{}),wEach:p.typicalW,wTotal:p.typicalW*list.length,powerTypW:p.typicalW*list.length,powerMaxW:p.maxW*list.length,key:modelKeyOf(d),notes:names(list.map(x=>x.name))});
 }
 // installed expansion modules (anatomy module bays; empty NIM/SM bays are not hardware)
 const mods=new Map<string,{model:string;item:string;qty:number;names:string[]}>();
 for(const d of [...b.devices].sort(byName))for(const s of moduleSlots(d)){if(!moduleInstalled(d,s.slot))continue;const raw=d.hw?.modules?.find(x=>x.slot===s.slot)?.model??s.model;if(/\(empty\)/i.test(raw))continue;
  const m=raw.match(/^(\S+)\s*\((.*)\)\s*$/),model=m?m[1]:raw,item=m?`${m[2]} module for ${skuOf(d)}`:`Module for ${skuOf(d)}`;tally(mods,model+'|'+item,{model,item},`${d.name} ${s.slot}`);}
 for(const [,e] of [...mods].sort())add({category:'Modules',item:e.item,model:e.model,qty:e.qty,key:e.model,notes:names(e.names)});
 // installed power supplies (busbar-fed sleds and PoE devices have none)
 const psus=new Map<string,{model:string;item:string;qty:number;names:string[]}>();
 for(const d of [...b.devices].sort(byName)){if(!hasDualPsu(d.kind))continue;const bays=powerProfile(d).psuCount;for(const bay of psuBays(d)){if(!bay.installed||(bays>0&&bay.slot>bays))continue;const model=bay.model??`${bay.ratingW} W AC PSU`;tally(psus,model+'|'+skuOf(d),{model,item:`${bay.ratingW} W power supply for ${skuOf(d)}`},`${d.name} PSU${bay.slot}`);}}
 for(const [,e] of [...psus].sort())add({category:'Power supplies',item:e.item,model:e.model,qty:e.qty,key:e.model,notes:`${names(e.names)}${/^\d+ W AC PSU$/.test(e.model)?' · vendor part number not in lab data':''}`});
 // optics seated in cages (both ends counted); DAC/AOC plugs are part of their cable assemblies
 const optics=new Map<string,{model:string;item:string;qty:number;names:string[]}>();let dacEnds=0;
 const cabled=new Set(b.cables.flatMap(c=>[c.a.device+'|'+c.a.port,c.b.device+'|'+c.b.port]));
 for(const d of [...b.devices].sort(byName)){if(d.kind==='patch')continue;
  for(const p of ports(d)){
   const explicit=d.optics?.[p],conn=physicalPortForSlot(d,p)?.connector;
   // a cabled transceiver cage holds its (default or seated) module; an uncabled cage counts only if a module was seated
   if(!explicit&&!(cabled.has(d.id+'|'+p)&&portMedium(d,p)==='fiber'&&conn!=='LC'&&conn!=='bay'))continue;
   const o=explicit??portOptic(d,p);if(!o||o==='empty')continue;
   if(DAC_OPTICS.has(o)){dacEnds++;continue;}
   const part=opticPart(d,p,o);tally(optics,part.model,part,`${d.name} ${portName(d,p)}`);
  }}
 for(const [,e] of [...optics].sort())add({category:'Optics',item:e.item,model:e.model,qty:e.qty,key:e.model,notes:`Seated in ${names(e.names)}`});
 // cables by type with total length
 const cables=new Map<string,{qty:number;m:number;lens:number[]}>();
 for(const c of b.cables){const t=c.type??(c.media==='fiber'?'om4-lc-lc':'cat6-ethernet'),m=cableLengthM(b,c),e=cables.get(t)??{qty:0,m:0,lens:[]};e.qty++;e.m+=m;e.lens.push(m);cables.set(t,e);}
 for(const [t,e] of [...cables].sort((x,y)=>x[0].localeCompare(y[0]))){
  const spec=CABLE_TYPES[t as CableType];const byLen=new Map<number,number>();for(const l of e.lens)byLen.set(l,(byLen.get(l)??0)+1);
  add({category:'Cables',item:`${spec?.label??t} (${spec?.connector??''})`,model:t,qty:e.qty,key:t,notes:`Total ${Math.round(e.m*10)/10} m (${[...byLen].sort((a,z)=>a[0]-z[0]).map(([l,n])=>`${n}×${l} m`).join(', ')})${/dac|aoc/.test(t)?'; plugs included':''}`});
 }
 if(dacEnds)rows.push({category:'Optics',item:'DAC/AOC plug ends (part of the cable assembly — not ordered separately)',model:'—',qty:dacEnds,notes:'Counted under Cables.'});
 // racks, PDUs, rack power shelves — only what the design has
 const racks=new Map<string,{model:string;qty:number;names:string[]}>();for(const r of b.racks){const orv3=rackStandard(r)==='orv3',k=orv3?`ORv3-${r.units}OU`:`EIA19-${r.units}U`;tally(racks,k,{model:k},r.name);}
 for(const [k,e] of [...racks].sort())add({category:'Racks & power',item:k.startsWith('ORv3')?`Open Rack V3 21-inch rack, ${k.split('-')[1]}`:`19-inch EIA rack, ${k.split('-')[1]}`,model:e.model,qty:e.qty,key:k.startsWith('ORv3')?'orv3-rack':'eia19-rack',notes:names(e.names)});
 const acRacks=b.racks.filter(r=>b.devices.some(d=>d.rack===r.id&&powerProfile(d).feed==='ac'));
 if(acRacks.length)add({category:'Racks & power',item:'Rack PDU, 208 V 30 A single-phase (A/B feeds, 4.99 kW each after 80 % derating)',model:'PDU-208V-30A',qty:acRacks.length*2,key:'pdu',notes:`Two per rack with AC-powered gear: ${names(acRacks.map(r=>r.name))}`});
 const pw=new Map<string,Device[]>();for(const d of [...b.devices].sort(byName))if(d.kind==='power')(pw.get(modelKeyOf(d))??pw.set(modelKeyOf(d),[]).get(modelKeyOf(d))!).push(d);
 for(const [k,list] of pw)add({category:'Racks & power',item:descOf(list[0]),model:skuOf(list[0]),qty:list.length,ru:deviceUnits(list[0])*list.length,wEach:0,wTotal:0,key:k,notes:names(list.map(x=>x.name))});
 const powerTypW=rows.reduce((s,r)=>s+(r.wTotal??0),0),powerMaxW=rows.reduce((s,r)=>s+(r.powerMaxW??0),0);
 const priced=rows.filter(r=>r.total!==undefined),unpriced=rows.filter(r=>r.key&&r.total===undefined).length;
 return {rows,totals:{devices:b.devices.length,ru:rows.reduce((s,r)=>s+(r.ru??0),0),powerTypW,powerMaxW,heatBtu:Math.round(powerTypW*BTU_PER_W),...(priced.length?{cost:Math.round(priced.reduce((s,r)=>s+r.total!,0)*100)/100}:{}),priced:priced.length,unpriced,...(b.project?.currency?{currency:b.project.currency}:{})}};
}

/* ======================================================================== addresses */
export type IfaceRow={device:string;interface:string;ip:string;prefix:number;cidr:string;vlan?:number;kind:'host'|'routed'|'svi'|'subinterface'|'loopback';description?:string;method?:'static'|'dhcp'};
export function interfaceTable(b:Board):IfaceRow[]{
 const out:IfaceRow[]=[];
 for(const d of [...b.devices].sort(byName)){
  const n=d.net;if(!n)continue;
  if(['workstation','server','ap','phone'].includes(d.kind)){
   const h=hostAddressOf(d);if(isIp(h.ip)&&isIp(h.mask)){const nic=ports(d).find(p=>b.cables.some(c=>(c.a.device===d.id&&c.a.port===p)||(c.b.device===d.id&&c.b.port===p)))??ports(d)[0];const len=maskLen(h.mask);out.push({device:d.name,interface:portName(d,nic),ip:h.ip,prefix:len,cidr:`${h.ip}/${len}`,kind:'host',method:h.mode==='dhcp'?'dhcp':'static'});}
   continue;
  }
  for(const p of ports(d)){const c=n.ifaces?.[p];if(!c)continue;
   if(isIp(c.ip)&&isIp(c.mask)){const len=maskLen(c.mask);out.push({device:d.name,interface:portName(d,p),ip:c.ip,prefix:len,cidr:`${c.ip}/${len}`,kind:'routed',...(c.description?{description:c.description}:{})});}
   for(const [k,s] of Object.entries(c.sub??{}))if(isIp(s.ip)&&isIp(s.mask)){const len=maskLen(s.mask);out.push({device:d.name,interface:`${portName(d,p)}.${k}`,ip:s.ip,prefix:len,cidr:`${s.ip}/${len}`,vlan:s.vlan,kind:'subinterface'});}
  }
  for(const [k,s] of Object.entries(n.svis??{}).sort((x,y)=>Number(x[0])-Number(y[0])))if(isIp(s.ip)&&isIp(s.mask)){const len=maskLen(s.mask);out.push({device:d.name,interface:`Vlan${k}`,ip:s.ip,prefix:len,cidr:`${s.ip}/${len}`,vlan:Number(k),kind:'svi',...(s.description?{description:s.description}:{})});}
  for(const [k,s] of Object.entries(n.loopbacks??{}))if(isIp(s.ip)){const len=isIp(s.mask)?maskLen(s.mask):32;out.push({device:d.name,interface:`Loopback${k}`,ip:s.ip,prefix:len,cidr:`${s.ip}/${len}`,kind:'loopback'});}
 }
 return out;
}
export type IpPlanRow={vlan?:number;name?:string;subnet:string;gateway?:string;dhcp?:string;hosts:number;used:string[];free:number};
export function ipPlan(b:Board):IpPlanRow[]{
 const ifs=interfaceTable(b),nets=new Map<string,{len:number;net:string;rows:IfaceRow[]}>();
 for(const r of ifs){const net=netOf(r.ip,r.prefix),k=`${net}/${r.prefix}`;(nets.get(k)??nets.set(k,{len:r.prefix,net,rows:[]}).get(k)!).rows.push(r);}
 const vlanName=(v:number)=>{for(const d of [...b.devices].sort(byName)){const n=d.net?.vlans?.[String(v)];if(n)return n;}return undefined;};
 const pools=b.devices.flatMap(d=>(d.net?.dhcpPools??[]).map(p=>({p,d})));
 const out:IpPlanRow[]=[];
 for(const [k,e] of [...nets].sort((x,y)=>ip2n(x[1].net)-ip2n(y[1].net)||x[1].len-y[1].len)){
  const size=2**(32-e.len),hosts=e.len>=31?size:size-2;
  const vlan=e.rows.find(r=>r.vlan!==undefined)?.vlan;
  const gwVotes=new Map<string,number>();for(const d of b.devices){const h=d.net?.host?.gateway??d.net?.lease?.gateway;if(isIp(h)&&netOf(h,e.len)===e.net)gwVotes.set(h,(gwVotes.get(h)??0)+1);}
  const gateway=[...gwVotes].sort((x,y)=>y[1]-x[1]||ip2n(x[0])-ip2n(y[0]))[0]?.[0]??(e.len<=30?e.rows.filter(r=>r.kind!=='host').sort((x,y)=>ip2n(x.ip)-ip2n(y.ip))[0]?.ip:undefined);
  const pool=pools.find(x=>isIp(x.p.network)&&isIp(x.p.mask)&&maskLen(x.p.mask)===e.len&&netOf(x.p.network,e.len)===e.net);
  let dhcp:string|undefined;
  if(pool){const ex=(pool.p.excluded??[]).flatMap(s=>{const [a,z]=s.split('-').map(t=>t.trim());return isIp(a)?[[ip2n(a),isIp(z)?ip2n(z):ip2n(a)]]:[];});const base=ip2n(e.net);let first=base+1;while(ex.some(([a,z])=>first>=a&&first<=z))first++;dhcp=`${pool.p.name} on ${pool.d.name}: ${n2ip(first)}–${n2ip(base+size-2)}`;}
  const used=[...new Map(e.rows.map(r=>[`${r.device}:${r.ip}`,r])).values()].sort((x,y)=>ip2n(x.ip)-ip2n(y.ip)).map(r=>`${r.device}:${r.ip}`);
  const name=vlan!==undefined?vlanName(vlan)??(vlan===1?'default':`VLAN${String(vlan).padStart(4,'0')}`):e.len===32?'loopback':e.len>=30?'point-to-point':pool?.p.name;
  out.push({...(vlan!==undefined?{vlan}:{}),...(name?{name}:{}),subnet:k,...(gateway?{gateway}:{}),...(dhcp?{dhcp}:{}),hosts,used,free:Math.max(0,hosts-used.length)});
 }
 return out;
}
export type VlanRow={id:number;name:string;devices:string[];subnets:string[]};
export function vlanTable(b:Board):VlanRow[]{
 const m=new Map<number,{name?:string;devices:Set<string>}>(),get=(v:number)=>m.get(v)??m.set(v,{devices:new Set()}).get(v)!;
 for(const d of b.devices){
  for(const [k,n] of Object.entries(d.net?.vlans??{})){const e=get(Number(k));e.name??=n;e.devices.add(d.name);}
  for(const p of Object.values(d.portProfiles??{})){for(const v of p.mode==='access'?[p.vlan]:p.allowed.length>64?[]:p.allowed)get(v).devices.add(d.name);}
  for(const k of Object.keys(d.net?.svis??{}))get(Number(k)).devices.add(d.name);
 }
 const plan=ipPlan(b);
 return [...m].filter(([id])=>Number.isInteger(id)&&id>=1&&id<=4094).sort((x,y)=>x[0]-y[0]).map(([id,e])=>({id,name:e.name??(id===1?'default':`VLAN${String(id).padStart(4,'0')}`),devices:[...e.devices].sort((x,y)=>x.localeCompare(y,'en',{numeric:true})),subnets:plan.filter(r=>r.vlan===id).map(r=>r.subnet)}));
}

/* ======================================================================== cabling schedule */
export type CableEnd={device:string;port:string;rack?:string;unit?:number};
export type CableRow={id:string;from:CableEnd;to:CableEnd;/** Human label, e.g. 'Cat6 Ethernet' */type:string;/** Cable type key, e.g. 'cat6-ethernet' */typeKey:string;length_m:number;label:string;status:'up'|'down';cable:string};
const RANK:Record<string,number>={router:0,firewall:1,switch:2,patch:3,server:4,ap:5,phone:6,workstation:7,power:8};
export function cablingSchedule(b:Board):CableRow[]{
 const end=(e:Cable['a']):CableEnd&{d:Device;idx:number}=>{const d=at(b,e.device)!,r=b.racks.find(x=>x.id===d?.rack);return {d,idx:ports(d).indexOf(e.port),device:d.name,port:portName(d,e.port),...(r?{rack:rackLabel(b,r.id)||r.name,unit:d.unit}:{})};};
 const rows=b.cables.filter(c=>at(b,c.a.device)&&at(b,c.b.device)).map(c=>{
  let x=end(c.a),y=end(c.b);
  const kx=[RANK[x.d.kind]??9,x.d.name,x.idx] as const,ky=[RANK[y.d.kind]??9,y.d.name,y.idx] as const;
  if(ky[0]<kx[0]||(ky[0]===kx[0]&&(String(ky[1]).localeCompare(String(kx[1]),'en',{numeric:true})<0||(ky[1]===kx[1]&&ky[2]<kx[2]))))[x,y]=[y,x];
  return {c,x,y};
 }).sort((p,q)=>(RANK[p.x.d.kind]??9)-(RANK[q.x.d.kind]??9)||p.x.device.localeCompare(q.x.device,'en',{numeric:true})||p.x.idx-q.x.idx||p.y.device.localeCompare(q.y.device,'en',{numeric:true})||p.y.idx-q.y.idx);
 const strip=({d,idx,...e}:CableEnd&{d:Device;idx:number}):CableEnd=>{void d;void idx;return e;};
 return rows.map(({c,x,y},i)=>{const id=`C-${String(i+1).padStart(4,'0')}`,type=c.type??(c.media==='fiber'?'om4-lc-lc':'cat6-ethernet');
  return {id,from:strip(x),to:strip(y),type:CABLE_TYPES[type as CableType]?.label??type,typeKey:type,length_m:cableLengthM(b,c),label:`${id} ${x.device} ${x.port} ⇄ ${y.device} ${y.port}`,status:linkDetail(b,c).up?'up' as const:'down' as const,cable:c.id};});
}

/* ======================================================================== device configs */
const safe=(s:string)=>s.trim().replace(/[^A-Za-z0-9._-]+/g,'_').replace(/^_+|_+$/g,'')||'device';
function fbossConfig(b:Board,d:Device):string{
 const n=d.net??{},portsCfg=ports(d).filter(p=>n.ifaces?.[p]||d.portProfiles?.[p]||b.cables.some(c=>(c.a.device===d.id&&c.a.port===p)||(c.b.device===d.id&&c.b.port===p))).map(p=>{const c=n.ifaces?.[p]??{},pr=d.portProfiles?.[p];
  return {name:portName(d,p),state:d.disabled.includes(p)?'DISABLED':'ENABLED',...(d.optics?.[p]?{transceiver:d.optics[p]}:{}),...(c.ip?{ipv4:`${c.ip}/${maskLen(c.mask??'255.255.255.255')}`}:{}),...(pr?pr.mode==='access'?{ingressVlan:pr.vlan}:{vlans:pr.allowed}:{}),...(c.description?{description:c.description}:{})};});
 const cfg={'#':'Network Atlas export — FBOSS agent config summary (simulated; production uses the full agent.conf thrift JSON)',hostname:d.name,model:deviceModelLabel(d),ports:portsCfg,
  vlans:Object.entries(n.vlans??{}).map(([id,name])=>({id:Number(id),name})),interfaces:Object.entries(n.svis??{}).map(([id,s])=>({vlanID:Number(id),ipAddresses:s.ip&&s.mask?[`${s.ip}/${maskLen(s.mask)}`]:[]})),
  staticRoutesWithNhops:(n.routes??[]).map(r=>({prefix:`${r.prefix}/${maskLen(r.mask)}`,nexthops:[r.nextHop]})),
  ...(n.loopbacks?{loopbacks:Object.entries(n.loopbacks).map(([k,l])=>({name:`lo${k}`,ip:`${l.ip}/${maskLen(l.mask||'255.255.255.255')}`}))}:{}),
  ...(n.bgp?{bgp:{localAs:n.bgp.asn,routerId:n.bgp.routerId,peers:n.bgp.neighbors.map(x=>({peerAddr:x.ip,remoteAs:x.remoteAs})),networks:n.bgp.networks.map(x=>`${x.prefix}/${maskLen(x.mask)}`)}}:{}),
  ...(n.ospf?{ospf:n.ospf}:{})};
 return JSON.stringify(cfg,null,2)+'\n';
}
function hostConfig(b:Board,d:Device,ifs:IfaceRow[]):string{
 const h=hostAddressOf(d),nic=ifs.find(r=>r.device===d.name);
 const lines=[`# ${d.name} — ${deviceModelLabel(d)}`,`# Network Atlas export (host network settings)`,`interface: ${nic?.interface??'eth0'}`,`addressing: ${h.mode}`,...(h.ip?[`address: ${h.ip}/${maskLen(h.mask??'255.255.255.0')}`]:[]),...(h.gateway?[`gateway: ${h.gateway}`]:[]),...(h.dns?[`dns: ${h.dns}`]:[]),`vlan (switch port): ${d.vlan}`];
 return lines.join('\n')+'\n';
}
export type ConfigFile={device:string;filename:string;text:string;flavor:string};
export function deviceConfigs(b:Board):ConfigFile[]{
 const out:ConfigFile[]=[],names=new Set<string>();let ifs:IfaceRow[]|undefined;
 for(const d of [...b.devices].sort(byName)){
  if(d.kind==='patch'||d.kind==='power')continue;
  const f=flavorOf(d);let text:string;
  try{
   if(f==='fboss')text=fbossConfig(b,d);
   else if(f==='junos')text=[`# ${d.name} — ${deviceModelLabel(d)} (Junos set format, Network Atlas export)`,...junosSet(d)].join('\n')+'\n';
   else if(f==='host'){if(!d.net)continue;text=hostConfig(b,d,ifs??=interfaceTable(b));}
   else{const rc=runningConfig(d).replace(/^!Running configuration last done at: .*$/m,'!Running configuration exported by Network Atlas');text=rc.endsWith('\n')?rc:rc+'\n';}
  }catch(e){text=`! ${d.name}: configuration could not be rendered (${(e as Error).message})\n`;}
  let fn=`${safe(d.name)}.txt`,i=2;while(names.has(fn))fn=`${safe(d.name)}-${i++}.txt`;names.add(fn);
  out.push({device:d.name,filename:fn,text,flavor:f});
 }
 return out;
}
