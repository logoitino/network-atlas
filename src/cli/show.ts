/* Show-command renderers shared by IOS-XE, NX-OS and EOS flavours. Pure: (board, device, runtime) → text. */
import {seatedOptic} from './opticinfo.ts';
import {cdpCapabilityLetters} from '../net/portDetail.ts';
import {vlanDatabase,stpIsMst,stpPriority} from '../net/topology.ts';
import {stpModeOf,stpModeName} from '../net/stpMode.ts';
import {runningImage,shortVer} from './firmware.ts';
import {specFor,showInventoryLines} from '../specs/index.ts';
import {carrier,medium,type Board,type Device} from '../board.ts';
import {portOptic,portTransceiverLabel,psuPair,hasDualPsu} from '../hardware.ts';
import {portProfile} from '../switching.ts';
import {portStat,fmtMac,macFor,deviceHealth,hash} from '../portTelemetry.ts';
import type {NetRuntime,RouteEntry,IpBriefRow,ArpEntry,MacEntry} from '../net/types.ts';
import {resolveIf,cliName,longIf,extOf,flavorOf,hostLabel,pidOf,serialOf,uptimeOf,mask2len,netOf,classfulLen,len2mask,isIp,inSubnet,ip2n,n2ip,maskToWild,cableOn,linkUp,at,curBoard,type NetExt} from './common.ts';
import {portMedium} from '../board.ts';
import {panelSpec} from '../panels.ts';
import {orderedPorts as ports} from './common.ts';

export const vlanName=(d:Device,v:number)=>extOf(d).vlans?.[String(v)]??(v===1?'default':`VLAN${String(v).padStart(4,'0')}`);
export function compressVlans(vs:number[]):string{const s=[...new Set(vs)].sort((a,b)=>a-b),out:string[]=[];for(let i=0;i<s.length;){let j=i;while(j+1<s.length&&s[j+1]===s[j]+1)j++;out.push(j>i?`${s[i]}-${s[j]}`:String(s[i]));i=j+1;}return out.join(',');}
export function expandVlans(t:string):number[]{const out:number[]=[];for(const p of t.split(',')){const [a,b]=p.split('-').map(Number);for(let v=a;v<=(b||a);v++)out.push(v);}return out;}
const isL3Port=(d:Device,p:string)=>d.kind!=='switch'||Boolean(extOf(d).ifaces?.[p]?.routed);

export function computeBrief(b:Board,d:Device):IpBriefRow[]{
 const n=extOf(d),rows:IpBriefRow[]=[];
 for(const p of ports(d)){const st=portStat(b,d,p),c=n.ifaces?.[p];const idle=routerIdle(b,d,p);const status=st.state==='disabled'||idle?'administratively down':st.state==='up'?'up':'down';
  rows.push({iface:p,ip:c?.ip??'unassigned',ok:c?.ip?'YES':'NO',method:c?.ip?'manual':'unset',status,protocol:st.state==='up'?'up':'down'});
  for(const [k,s] of Object.entries(c?.sub??{}))rows.push({iface:`${p}.${k}`,ip:s.ip||'unassigned',ok:s.ip?'YES':'NO',method:s.ip?'manual':'unset',status,protocol:st.state==='up'?'up':'down'});}
 for(const [k,l] of Object.entries(n.loopbacks??{}))rows.push({iface:`Loopback${k}`,ip:l.ip||'unassigned',ok:l.ip?'YES':'NO',method:l.ip?'manual':'unset',status:l.shutdown?'administratively down':'up',protocol:l.shutdown?'down':'up'});
 if(d.kind==='switch'){const svis={...(n.svis??{})};if(!svis['1'])svis['1']={shutdown:true};
  for(const [v,s] of Object.entries(svis).sort((a,b)=>Number(a[0])-Number(b[0]))){const members=ports(d).some(p=>{const pr=portProfile(d,p);return linkUp(b,d,p)&&(pr.mode==='access'?pr.vlan===Number(v):pr.allowed.includes(Number(v)));});
   rows.push({iface:`Vlan${v}`,ip:s.ip??'unassigned',ok:s.ip?'YES':'NO',method:s.ip?'manual':'unset',status:s.shutdown?'administratively down':'up',protocol:!s.shutdown&&members?'up':'down'});}}
 return rows;
}
export const ifDisplay=(d:Device,key:string,long=true)=>{if(/^(Vlan|Loopback)\d+$/i.test(key))return flavorOf(d)==='nxos'?key.replace('Loopback','loopback').replace('Vlan','Vlan'):key;if(/^lo\d+$/.test(key))return 'Loopback'+key.slice(2);const [p,sub]=key.split('.');const known=ports(d).includes(p);const nm=known?(long?longIf(d,p):cliName(d,p)):key;return sub&&known?`${nm}.${sub}`:nm;};
export function showIpIntBrief(b:Board,d:Device,rt?:NetRuntime):string{
 const local=computeBrief(b,d);let rows=rt?[...rt.ipBrief(b,d.id)]:local;
 /* one row per interface: runtime rows carry CLI names, local rows slot ids — compare on the slot; stack ports are not interfaces */
 const ps=ports(d),pSet=new Set(ps),pIdx=new Map(ps.map((p,idx)=>[p,idx])),kMemo=new Map<string,string>();
 const keyOf=(n:string)=>{let v=kMemo.get(n);if(v!==undefined)return v;v=pSet.has(n)?n:(resolveIf(d,n)??n.toLowerCase());kMemo.set(n,v);return v;};
 rows=rows.filter(r=>!/^Sk\d/.test(r.iface));
 const idxByKey=new Map<string,number>();rows.forEach((x,idx)=>{const k=keyOf(x.iface);if(!idxByKey.has(k))idxByKey.set(k,idx);});
 if(rt)for(const r of local)if((/^(Vlan|Loopback)/.test(r.iface)||pSet.has(r.iface))&&!/^Sk\d/.test(r.iface)){const k=keyOf(r.iface),i=idxByKey.get(k)??-1;if(i<0){idxByKey.set(k,rows.length);rows.push(r);}
  /* a broken-out EOS head the runtime still lists as one port (no cable fitted yet) shares lane 1's name (Ethernet1/1): keep lane 1's address */
  else if((!rows[i].ip||rows[i].ip==='unassigned')&&r.ip&&r.ip!=='unassigned')rows[i]={...rows[i],ip:r.ip,ok:r.ok,method:r.method,...((r as {mask?:string}).mask?{mask:(r as {mask?:string}).mask}:{})};}
 {const seen=new Set<string>();rows=rows.filter(r=>{const k=keyOf(r.iface);if(seen.has(k))return false;seen.add(k);return true;});} /* physical ports the runtime omits (e.g. a PPPoE-client port) still list */
 {const dl=(extOf(d) as {dialers?:Record<string,{ip:string}>}).dialers??{};rows=rows.map(r=>{const m=/^Dialer(\d+)$/.exec(r.iface);return m&&dl[m[1]]?.ip==='negotiated'?{...r,method:'IPCP' as never}:r;});}
 const order=(k:string)=>/^Dialer/.test(k)?3e6+Number(k.slice(6)):/^Vlan/.test(k)?2e6+Number(k.slice(4)):/^Loopback/.test(k)?1e6+Number(k.slice(8)):(pIdx.get(k.split('.')[0])??-1)*1000+Number(k.split('.')[1]??0);
 rows=rows.slice().map(r=>pSet.has(r.iface)&&routerIdle(b,d,r.iface)?{...r,status:'administratively down' as const,protocol:'down' as const}:r).sort((x,y)=>order(x.iface)-order(y.iface)).map(r=>r.ip==='unassigned'||!r.ip?{...r,ip:'unassigned',ok:'YES' as const,method:'unset' as const}:r); /* IOS prints `unassigned YES unset` */
 if(flavorOf(d)==='nxos'){
  const l3=rows.filter(r=>r.ip!=='unassigned');
  return ['IP Interface Status for VRF "default"(1)','Interface            IP Address      Interface Status',...l3.map(r=>`${ifDisplay(d,r.iface,false).padEnd(20)} ${r.ip.padEnd(15)} protocol-${r.protocol}/link-${r.status==='up'?'up':'down'}/admin-${r.status==='administratively down'?'down':'up'}`)].join('\n');
 }
 if(flavorOf(d)==='eos'){/* EOS lists only interfaces with an address, CIDR form, with MTU */const l3=rows.filter(r=>r.ip!=='unassigned');const len=(r:typeof rows[number])=>{const m=(r as {mask?:string}).mask;return m?mask2len(m):(()=>{const v=/^Vlan(\d+)$/.exec(r.iface);const sv=v?extOf(d).svis?.[v[1]]:undefined;const lp=/^Loopback(\d+)$/.exec(r.iface);const lb=lp?(extOf(d) as {loopbacks?:Record<string,{mask:string}>}).loopbacks?.[lp[1]]:undefined;const pk=ports(d).includes(r.iface)?r.iface:(resolveIf(d,r.iface)??r.iface);const pc=extOf(d).ifaces?.[pk]??Object.values(extOf(d).ifaces??{}).find(x=>x.ip===r.ip);const mk=sv?.mask??lb?.mask??pc?.mask;return mk?mask2len(mk):32;})();};
  return ['                                                                         Address','Interface         IP Address            Status       Protocol           MTU    Owner','----------------- --------------------- ------------ -------------- ---------- -------',...l3.map(r=>`${ifDisplay(d,r.iface,false).padEnd(17)} ${`${r.ip}/${len(r)}`.padEnd(21)} ${(r.status==='administratively down'?'disabled':r.status).padEnd(12)} ${(r.protocol==='up'?'up':'lowerlayerdown').padEnd(14)} ${'1500'.padStart(10)}`)].join('\n');}
 return ['Interface              IP-Address      OK? Method Status                Protocol',...rows.map(r=>`${ifDisplay(d,r.iface).padEnd(22)} ${r.ip.padEnd(15)} ${r.ok.padEnd(3)} ${r.method.padEnd(6)} ${r.status.padEnd(21)} ${r.protocol}`)].join('\n');
}

export function computeRoutes(b:Board,d:Device):RouteEntry[]{
 const n=extOf(d),out:RouteEntry[]=[];
 const add=(ip:string,mask:string,iface:string,up:boolean)=>{if(!up)return;out.push({code:'C',prefix:netOf(ip,mask),mask,iface,ad:0,metric:0},{code:'L',prefix:ip,mask:'255.255.255.255',iface,ad:0,metric:0});};
 for(const p of ports(d)){const c=n.ifaces?.[p];const up=linkUp(b,d,p);if(c?.ip&&c.mask&&isL3Port(d,p))add(c.ip,c.mask,p,up);for(const [k,s] of Object.entries(c?.sub??{}))if(s.ip)add(s.ip,s.mask,`${p}.${k}`,up);}
 for(const [v,s] of Object.entries(n.svis??{}))if(s.ip&&s.mask&&!s.shutdown)add(s.ip,s.mask,`Vlan${v}`,true);
 for(const [k,l] of Object.entries(n.loopbacks??{}))if(l.ip&&l.mask&&!l.shutdown)add(l.ip,l.mask,`Loopback${k}`,true);
 for(const r of n.routes??[])if(out.some(e=>e.code==='C'&&inSubnet(r.nextHop,e.prefix,e.mask)))out.push({code:r.prefix==='0.0.0.0'&&r.mask==='0.0.0.0'?'S*':'S',prefix:r.prefix,mask:r.mask,nextHop:r.nextHop,ad:r.ad??1,metric:0});
 return out;
}
const IOS_CODES=`Codes: L - local, C - connected, S - static, R - RIP, M - mobile, B - BGP
       D - EIGRP, EX - EIGRP external, O - OSPF, IA - OSPF inter area 
       N1 - OSPF NSSA external type 1, N2 - OSPF NSSA external type 2
       E1 - OSPF external type 1, E2 - OSPF external type 2, m - OMP
       n - NAT, Ni - NAT inside, No - NAT outside, Nd - NAT DIA
       i - IS-IS, su - IS-IS summary, L1 - IS-IS level-1, L2 - IS-IS level-2
       ia - IS-IS inter area, * - candidate default, U - per-user static route
       H - NHRP, G - NHRP registered, g - NHRP registration summary
       o - ODR, P - periodic downloaded static route, l - LISP
       a - application route
       + - replicated route, % - next hop override, p - overrides from PfR
       & - replicated local route overrides by connected`;
export function showIpRoute(b:Board,d:Device,rt?:NetRuntime,filter?:(r:RouteEntry)=>boolean):string{
 if(d.kind==='switch'&&!extOf(d).ipRouting&&flavorOf(d)==='ios'){
  const gw=extOf(d).defaultGateway??extOf(d).host?.gateway;return gw?`Default gateway is ${gw}\n\nHost               Gateway           Last Use    Total Uses  Interface\nICMP redirect cache is empty`:'Default gateway is not set\n\nHost               Gateway           Last Use    Total Uses  Interface\nICMP redirect cache is empty';
 }
 const rs=(rt?rt.routes(b,d.id):computeRoutes(b,d)).filter(r=>!filter||filter(r)).sort((x,y)=>ip2n(x.prefix)-ip2n(y.prefix)||mask2len(x.mask)-mask2len(y.mask));
 const nm=(i?:string)=>i?ifDisplay(d,i):'';
 if(flavorOf(d)==='nxos'){
  const lines=['IP Route Table for VRF "default"',"'*' denotes best ucast next-hop","'**' denotes best mcast next-hop","'[x/y]' denotes [preference/metric]","'%<string>' in via output denotes VRF <string>",''];
  for(const r of rs){lines.push(`${r.prefix}/${mask2len(r.mask)}, ubest/mbest: 1/0${r.code==='C'?', attached':''}`);lines.push(`    *via ${r.nextHop??(r.code==='L'||r.code==='C'?(at(b,d.id)&&ipOfIface(d,r.iface)):'')}${r.iface?`, ${nm(r.iface)}`:''}, [${r.ad}/${r.metric}], 1d02h, ${({C:'direct',L:'local',S:'static','S*':'static',O:'ospf-1, intra',B:'bgp'} as Record<string,string>)[r.code]}`);}
  return lines.join('\n');
 }
 if(flavorOf(d)==='eos'){/* Arista EOS format: VRF header, EOS legend, flat list, no classful grouping */
  const df=rs.find(r=>r.prefix==='0.0.0.0'&&r.mask==='0.0.0.0');const ecode=(r:RouteEntry)=>{const dflt=r.prefix==='0.0.0.0'&&r.mask==='0.0.0.0';const c=r.code.replace('*','');return c==='O'?(r.ia?'O IA':'O'):c==='O E2'?'O E2':c==='O E1'?'O E1':c==='O N2'?'O N2':c==='B'?(dflt?'B E':'B E'):c==='S'?'S':c==='C'?'C':c==='R'?'R':c==='D'||c==='D EX'?'S':c;};
  const L=['','VRF: default','Codes: C - connected, S - static, K - kernel,','       O - OSPF, IA - OSPF inter area, E1 - OSPF external type 1,','       E2 - OSPF external type 2, N1 - OSPF NSSA external type 1,','       N2 - OSPF NSSA external type2, B - Other BGP Routes,','       B I - iBGP, B E - eBGP, R - RIP, I L1 - IS-IS level 1,','       I L2 - IS-IS level 2, O3 - OSPFv3, A B - BGP Aggregate,','       A O - OSPF Summary, NG - Nexthop Group Static Route,','       V - VXLAN Control Service, M - Martian,','       DH - DHCP client installed default route,','       DP - Dynamic Policy Route, L - VRF Leaked,','       G  - gRIBI, RC - Route Cache Route','',filter?'':df?`Gateway of last resort:\n ${ecode(df)}        0.0.0.0/0 [${df.ad}/${df.metric}] via ${df.nextHop}, ${nm(df.iface)}`:'Gateway of last resort is not set',''];
  let prev='';for(const r of rs){if(r.code==='L')continue;const pfx=`${r.prefix}/${mask2len(r.mask)}`;const c=ecode(r).padEnd(8);
   /* ECMP: further next hops of the same prefix print as indented `via` lines under the first (EOS) */
   if(r.code!=='C'&&prev===pfx+r.code){const head=` ${c} ${pfx} [${r.ad}/${r.metric}] `;L.push(`${' '.repeat(head.length)}via ${r.nextHop??''}${r.iface?`, ${nm(r.iface)}`:''}`);continue;}prev=pfx+r.code;
   L.push(r.code==='C'||(!r.nextHop&&r.iface==='Null0')?` ${c} ${pfx} is directly connected, ${nm(r.iface)}`:` ${c} ${pfx} [${r.ad}/${r.metric}] via ${r.nextHop??''}${r.iface?`, ${nm(r.iface)}`:''}`);}
  return L.join('\n');}
 const def=rs.find(r=>r.code==='S*'||(r.prefix==='0.0.0.0'&&r.mask==='0.0.0.0'));
 const lines=[IOS_CODES,'',filter?'':def?`Gateway of last resort is ${def.nextHop??'0.0.0.0'} to network 0.0.0.0`:'Gateway of last resort is not set',''];
 const groups=new Map<string,RouteEntry[]>();
 for(const r of rs){const cl=classfulLen(r.prefix),k=r.prefix==='0.0.0.0'&&r.mask==='0.0.0.0'?'default':`${netOf(r.prefix,len2mask(cl))}/${cl}`;groups.set(k,[...(groups.get(k)??[]),r]);}
 const line=(r:RouteEntry,indent:string)=>{const dflt=r.prefix==='0.0.0.0'&&r.mask==='0.0.0.0';const code=(r.code==='O'&&dflt?(r.ia?'O*IA':'O*E2'):r.code==='O'&&r.ia?'O IA':r.code==='B'&&dflt?'B*':r.code).padEnd(2);const pfx=`${r.prefix}/${mask2len(r.mask)}`;const sp=code.length>2&&indent.length>code.length-2?indent.slice(code.length-2):indent;
  if(r.code==='C'||r.code==='L')return `${code}${sp}${pfx} is directly connected, ${nm(r.iface)}`;
  if(!r.nextHop&&r.iface==='Null0')return r.code==='D'?`${code}${sp}${pfx} is a summary, 00:01:12, Null0`:`${code}${sp}${pfx} is directly connected, Null0`;
  return `${code}${sp}${pfx} [${r.ad}/${r.metric}] via ${r.nextHop}${r.code==='O'||r.code.startsWith('i')?', 00:01:12':''}${r.iface&&r.code!=='S'&&r.code!=='S*'?`, ${nm(r.iface)}`:''}`;};
 const merge=(list:RouteEntry[])=>{const out:string[]=[];let prev='';for(const r of list){const key=`${r.code}${r.prefix}/${r.mask}`;if(key===prev&&r.nextHop){out.push(`[${r.ad}/${r.metric}] via ${r.nextHop}${r.code==='O'?', 00:01:12':''}${r.iface&&r.code!=='S'&&r.code!=='S*'?`, ${nm(r.iface)}`:''}`);}else out.push('');prev=key;}return out;};
 for(const [k,list] of groups){
  const emit=(ind:string)=>{const m=merge(list);list.forEach((r,i)=>{if(m[i]){const base=line(r,ind);lines.push(' '.repeat(base.indexOf('['))+m[i]);}else lines.push(line(r,ind));});};
  if(k==='default'){emit('    ');continue;}
  const cl=Number(k.split('/')[1]);const allClassful=list.every(r=>mask2len(r.mask)===cl);
  if(allClassful){emit('    ');continue;}
  const masks=new Set(list.map(r=>r.mask)).size,subnets=new Set(list.map(r=>r.prefix+'/'+r.mask)).size;
  /* one mask for the whole group: IOS prints that mask on the heading (10.0.0.0/24 is subnetted), else the classful one */
  lines.push(`      ${masks>1?k:`${k.split('/')[0]}/${mask2len(list[0].mask)}`} is ${masks>1?`variably subnetted, ${subnets} subnets, ${masks} masks`:`subnetted, ${subnets} subnets`}`);
  emit('       ');
 }
 return lines.join('\n');
}
function ipOfIface(d:Device,key?:string){if(!key)return '';const n=extOf(d);const m=key.match(/^Vlan(\d+)$/i);if(m)return n.svis?.[m[1]]?.ip??'';const [p,s]=key.split('.');return s?n.ifaces?.[p]?.sub?.[s]?.ip??'':n.ifaces?.[p]?.ip??'';}

export function showArp(b:Board,d:Device,rt?:NetRuntime):string{
 const rows:ArpEntry[]=rt?rt.arp(b,d.id):[];
 const n=extOf(d),self:ArpEntry[]=[];
 for(const p of ports(d)){const c=n.ifaces?.[p];if(c?.ip&&!rows.some(r=>r.ip===c.ip))self.push({ip:c.ip,mac:macFor(d.id,p),iface:p,age:0,type:'self'});}
 for(const [v,s] of Object.entries(n.svis??{}))if(s.ip&&!rows.some(r=>r.ip===s.ip))self.push({ip:s.ip,mac:macFor(d.id,'vlan'+v),iface:`Vlan${v}`,age:0,type:'self'});
 const all=[...rows,...self].sort((x,y)=>ip2n(x.ip)-ip2n(y.ip));
 if(flavorOf(d)==='nxos')return ['Flags: * - Adjacencies learnt on non-active FHRP router','','IP ARP Table for context default',`Total number of entries: ${all.length}`,'Address         Age       MAC Address     Interface       Flags',...all.map(r=>`${r.ip.padEnd(15)} ${(r.type==='self'?'   -    ':'00:0'+Math.min(9,r.age)+':12').padEnd(9)} ${fmtMac(r.mac,'cisco')}  ${ifDisplay(d,r.iface,false)}`)].join('\n');
 /* AUDIT-2 A370: EOS layout — Address / Age (sec) / Hardware Addr / Interface; an SVI entry names the SVI and the port the MAC was learned on ("Vlan2, Ethernet2") */
 if(flavorOf(d)==='eos'){let mt:{vlan:number;mac:string;port:string}[]=[];try{mt=(rt as unknown as {macTable?:(b:Board,id:string)=>{vlan:number;mac:string;port:string}[]})?.macTable?.(b,d.id)??[];}catch{mt=[];}
  const hms=(sec:number)=>`${Math.floor(sec/3600)}:${String(Math.floor(sec/60)%60).padStart(2,'0')}:${String(sec%60).padStart(2,'0')}`;
  const ifc=(r:ArpEntry)=>{const vm=/^vlan(\d+)$/i.exec(String(r.iface));const nm=ifDisplay(d,r.iface).replace(/^Vl(an)?/i,'Vlan').replace(/^Et(h(ernet)?)?(?=\d)/i,'Ethernet');if(!vm||r.type==='self')return nm;const e=mt.find(x=>x.vlan===+vm[1]&&x.mac.replace(/[.:-]/g,'').toLowerCase()===r.mac.replace(/[.:-]/g,'').toLowerCase());return e?`Vlan${vm[1]}, ${longIf(d,e.port)}`:`Vlan${vm[1]}, not learned`;};
  return ['Address         Age (sec)  Hardware Addr   Interface',...all.filter(r=>r.type!=='self').map(r=>`${r.ip.padEnd(15)} ${hms(Math.max(0,Math.round(Number(r.age)||0)*60)).padStart(9)}  ${fmtMac(r.mac,'cisco')}  ${ifc(r)}`)].join('\n');}
 return ['Protocol  Address          Age (min)  Hardware Addr   Type   Interface',...all.map(r=>`Internet  ${r.ip.padEnd(16)} ${(r.type==='self'?'-':String(r.age)).padStart(9)}   ${fmtMac(r.mac,'cisco')}  ARPA   ${ifDisplay(d,r.iface)}`)].join('\n');
}

import {egressTag} from '../net/topology.ts';
import {discoveryOn} from '../net/phys.ts';
export function macRows(b:Board,d:Device,rt?:NetRuntime):MacEntry[]{
 const out:MacEntry[]=rt?[...rt.macTable(b,d.id)]:[];
 /* synthetic 'already learned' neighbours only where the port really carries that VLAN (trunk allowed list / access VLAN) */
 for(const p of ports(d))for(const m of portStat(b,d,p).macs)if(egressTag(d,p,m.vlan)!==undefined&&!out.some(e=>e.mac===m.mac))out.push({vlan:m.vlan,mac:m.mac,port:p,type:'dynamic'});
 return out.sort((x,y)=>x.vlan-y.vlan||x.mac.localeCompare(y.mac));
}
export function showMac(b:Board,d:Device,rt?:NetRuntime):string{
 if(d.kind!=='switch')return '% MAC address table is available on switches.';
 const rows=macRows(b,d,rt);
 if(flavorOf(d)==='nxos')return ['Legend: ','        * - primary entry, G - Gateway MAC, (R) - Routed MAC, O - Overlay MAC','        age - seconds since last seen,+ - primary entry using vPC Peer-Link','   VLAN     MAC Address      Type      age     Secure NTFY Ports','---------+-----------------+--------+---------+------+----+------------------',...rows.map(r=>`*  ${String(r.vlan).padStart(4)}     ${fmtMac(r.mac,'cisco')}   ${r.type.padEnd(8)} 0         F      F    ${ifDisplay(d,r.port,false)}`)].join('\n');
 /* AUDIT-2 A371: EOS adds Moves / Last Move columns (Arista advisory 0103 sample output) */
 if(flavorOf(d)==='eos'){const lm=(m:string)=>{const s2=hash(m)%600+5;return `${Math.floor(s2/3600)}:${String(Math.floor(s2/60)%60).padStart(2,'0')}:${String(s2%60).padStart(2,'0')} ago`;};
  return ['          Mac Address Table','------------------------------------------------------------------','','Vlan    Mac Address       Type        Ports      Moves   Last Move','----    -----------       ----        -----      -----   ---------',...rows.map(r=>`${String(r.vlan).padStart(4)}    ${fmtMac(r.mac,'cisco')}    ${r.type.toUpperCase().padEnd(11)} ${ifDisplay(d,r.port,false).replace(/^Ethernet/,'Et').padEnd(10)} ${r.type==='static'?'':`${'1'.padEnd(7)} ${lm(r.mac)}`}`.trimEnd()),`Total Mac Addresses for this criterion: ${rows.length}`].join('\n');}
 return ['          Mac Address Table','-------------------------------------------','','Vlan    Mac Address       Type        Ports','----    -----------       --------    -----',...rows.map(r=>`${String(r.vlan).padStart(4)}    ${fmtMac(r.mac,'cisco')}    ${r.type.toUpperCase().padEnd(11)} ${ifDisplay(d,r.port,false)}`),`Total Mac Addresses for this criterion: ${rows.length}`].join('\n');
}

/** VLAN database in effect: with VTP server/client the engine's propagated database (rt.vtpStatus), else the local one */
/** One VLAN-database rule for every show command and the running-config, matching what the engine forwards:
    the configured VLANs plus every VLAN an access/voice port uses (IOS creates it on `switchport access vlan N`:
    "% Access VLAN does not exist. Creating vlan N"). With VTP explicitly in use (a domain, or client mode) the
    VTP-propagated database from the engine is authoritative, and a client never creates VLANs locally. */
export function vlanDb(d:Device,b?:Board,rt?:NetRuntime):Record<string,string>{const n=extOf(d);const v=(n as {vtp?:{mode?:string;domain?:string}}).vtp;
 const vtpOn=!!v&&(v.mode==='client'||(v.mode==='server'&&!!v.domain));
 if(vtpOn&&b&&rt){const st=(rt as unknown as {vtpStatus?:(b:Board,id:string)=>{vlans:Record<string,string>}})?.vtpStatus?.(b,d.id);if(st&&(Object.keys(st.vlans).length||v!.mode==='client'))return {...st.vlans};}
 /* the engine's rule (src/net/topology.ts vlanDatabase): configured VLANs + VLANs created by port assignment, minus `no vlan N` */
 const db:Record<string,string>={};for(const [id,e] of vlanDatabase(d))db[String(id)]=e.name;return db;}
/** kept for callers: the VTP-aware database, or undefined when only the local rule applies */
export function effVlans(d:Device,b?:Board,rt?:NetRuntime):Record<string,string>|undefined{if(d.kind!=='switch'||flavorOf(d)!=='ios')return undefined;return vlanDb(d,b,rt);}
export function vlanMembers(b:Board,d:Device,rt?:NetRuntime):Map<number,string[]>{
 const m=new Map<number,string[]>();m.set(1,[]);const eff=effVlans(d,b,rt);
 for(const v of Object.keys(eff??vlanDb(d,b,rt)))if(!['1002','1003','1004','1005'].includes(v))m.set(Number(v),[]);
 for(const p of ports(d)){if(isL3Port(d,p))continue;const pr=portProfile(d,p);if(pr.mode==='access'&&!m.has(pr.vlan))continue; /* access VLAN not in the database: port inactive, not listed */if(pr.mode==='access'){m.set(pr.vlan,[...(m.get(pr.vlan)??[]),cliName(d,p)]);const vv=extOf(d).ifaces?.[p]?.voiceVlan;if(vv&&vv!==pr.vlan)m.set(vv,[...(m.get(vv)??[]),cliName(d,p)]);}}
 return new Map([...m].sort((a,b)=>a[0]-b[0]));
}
export function showVlanBrief(b:Board,d:Device,rt?:NetRuntime):string{
 const eff=effVlans(d,b,rt);const vname=(v:number)=>eff?.[String(v)]??vlanName(d,v);
 if(d.kind!=='switch')return "% Invalid input detected at '^' marker.\n% Tip: this is a router — VLANs are only modeled on switches; real IOS-XE refuses this command on a router.";
 const wrap=(ps:string[])=>{const out:string[]=[];let cur='';for(const p of ps){const nx=cur?`${cur}, ${p}`:p;if(nx.length>31&&cur){out.push(cur+',');cur=p;}else cur=nx;}out.push(cur);return out;};
 if(flavorOf(d)==='nxos'){const lines=['','VLAN Name                             Status    Ports','---- -------------------------------- --------- -------------------------------'];for(const [v,ps] of vlanMembers(b,d,rt)){const w=wrap(ps);lines.push(`${String(v).padEnd(4)} ${vname(v).padEnd(32)} active    ${w[0]}`,...w.slice(1).map(x=>' '.repeat(48)+x));}return lines.join('\n');}
 const lines=['','VLAN Name                             Status    Ports','---- -------------------------------- --------- -------------------------------'];
 for(const [v,ps] of vlanMembers(b,d,rt)){const w=wrap(ps);lines.push(`${String(v).padEnd(4)} ${vname(v).padEnd(32)} active    ${w[0]}`,...w.slice(1).map(x=>' '.repeat(48)+x));}
 if(flavorOf(d)==='ios')lines.push('1002 fddi-default                     act/unsup ','1003 token-ring-default               act/unsup ','1004 fddinet-default                  act/unsup ','1005 trnet-default                    act/unsup ');
 return lines.join('\n');
}
const nativeOf=(d:Device,p:string)=>extOf(d).ifaces?.[p]?.nativeVlan??1;
export function showTrunk(b:Board,d:Device,rt?:NetRuntime):string{
 if(d.kind!=='switch')return "% Invalid input detected at '^' marker.\n% Tip: this is a router — trunking is only modeled on switches; real IOS-XE refuses this command on a router.";
 const t=ports(d).filter(p=>!isL3Port(d,p)&&portProfile(d,p).mode==='trunk');
 if(!t.length)return '';
 const al=(p:string)=>{const pr=portProfile(d,p);return pr.mode==='trunk'?compressVlans(pr.allowed):'';};
 const db=vlanDb(d,b,rt),stp=rt?.stp(b);const act=(p:string)=>{const pr=portProfile(d,p);return pr.mode==='trunk'?compressVlans(pr.allowed.filter(v=>v===1||db[String(v)]))||'none':'';};
 /* forwarding and not pruned: active VLANs whose STP state on this port is forwarding (engine), else all active */
 const fwd=(p:string)=>{const pr=portProfile(d,p);if(pr.mode!=='trunk')return '';const L=pr.allowed.filter(v=>v===1||db[String(v)]).filter(v=>{const r=stp?.ports.find(x=>x.device===d.id&&x.port===p&&x.vlan===v);return !r||r.state==='forwarding';});return compressVlans(L)||'none';};
 const n=(p:string)=>cliName(d,p).padEnd(11);
 return ['',`Port        Mode             Encapsulation  Status        Native vlan`,...t.map(p=>`${n(p)} on               802.1q         ${(linkUp(b,d,p)?'trunking':'not-trunking').padEnd(13)} ${nativeOf(d,p)}`),'',
  'Port        Vlans allowed on trunk',...t.map(p=>`${n(p)} ${al(p)}`),'',
  /* only operationally trunking ports appear in the active / forwarding tables (real IOS) */
  'Port        Vlans allowed and active in management domain',...t.filter(p=>linkUp(b,d,p)).map(p=>`${n(p)} ${act(p)}`),'',
  'Port        Vlans in spanning tree forwarding state and not pruned',...t.filter(p=>linkUp(b,d,p)).map(p=>`${n(p)} ${fwd(p)}`)].join('\n');
}
const CAGE_G:Record<string,number>={'SFP':1,'SFP+':10,'SFP28':25,'SFP56':50,'QSFP':40,'QSFP+':40,'QSFP28':100,'QSFP56':200,'QSFP112':400,'QSFP-DD':400,'QSFP-DD800':800,'OSFP':800,'OSFP-RHS':800};
/** Transceiver/media type of a port as each NOS prints it, from the real cage, the seated optic and the jack label. */
export function xcvrType(d:Device,p:string,style:'ios'|'eos'|'nxos'|'aruba'|'junos'='ios'):string{
 const b=curBoard()??{version:1,devices:[d],racks:[],cables:[]} as unknown as Board;const st=portStat(b,d,p);const lab=String(panelSpec(d).jacks.find(j=>j.slot===p)?.label??'');
 if(portMedium(d,p)!=='fiber'){
  const sp=[...lab.matchAll(/(\d+(?:\.\d+)?)\s*(G|M)(?:bE|BASE-T|b)/gi)].map(m=>Number(m[1])*(m[2].toUpperCase()==='G'?1000:1));const max=Math.max(1000,...sp.filter(x=>x<=10000));
  const grp=(()=>{const gs=(specFor(d)?.ports??[]).filter((x:{connector:string})=>x.connector==='RJ45') as {count:number;speedsG:number[]}[];if(!gs.length)return 0;const cu=ports(d).filter(x=>portMedium(d,x)!=='fiber'&&!/^(Mg|Con|Sk)/.test(x));let i=cu.indexOf(p);for(const g2 of gs){if(i<g2.count)return Math.max(...g2.speedsG)*1000;i-=g2.count;}return 0;})();
  const max2=Math.max(max,Math.min(10000,grp));
  const g=max2>=10000?'10':max2>=5000?'5':max2>=2500?'2.5':'';
  if(style==='eos')return g?`${g}GBASE-T`:'10/100/1000';if(style==='aruba')return g?`${g==='2.5'?'2.5G':g+'G'}bT`:'1GbT';if(style==='nxos')return g?`${g}Gbase-T`:'1000base-T';
  return g?`100/1000/2.5G${+g>=5?'/5G':''}${+g>=10?'/10G':''}BaseTX`:st.connector==='RJ45'||st.connector==='—'?'10/100/1000BaseTX':st.connector;}
 const op=String(portOptic(d,p));const cab=b.cables?.some(c=>(c.a.device===d.id&&c.a.port===p)||(c.b.device===d.id&&c.b.port===p));
 if(op==='empty'||(!d.optics?.[p]&&!cab))return style==='eos'?'Not Present':style==='aruba'?'--':style==='nxos'?'--':'Not Present';
 /* AUDIT-2 A372: copper SFP modules (T1G = 1000BASE-T, T10G = 10GBASE-T) name their own standard, never the cage's SR fallback */
 {const cu=op.match(/^T(1|10|2\.5|5)G$/i);if(cu){const g=cu[1];const one=g==='1';
  return style==='eos'||style==='junos'?(one?'1000BASE-T':`${g}GBASE-T`):style==='nxos'?(one?'1000base-T':`${g}Gbase-T`):style==='aruba'?(one?'SFP1GbT':`SFP+${g}GbT`):(one?'1000BaseT':`${g}GBaseT`);}}
 const cage=String(st.connector??'SFP+').toUpperCase().replace('QSFP-DD800','QSFP-DD800');const bidi=op.match(/^BIDI(\d+)?$/i);const m=bidi?null:op.match(/^(2x)?([A-Za-z]+?)(\d*)(?:-(\w+))?$/i);const twin=Boolean(m?.[1]);const fam=bidi?'SRBD':(m?.[2]??'SR').toUpperCase();const lanesInName=bidi?'':m?.[3]??'';
 let sp=Number(bidi?.[1])||(/^\d+$/.test(m?.[4]??'')?Number(m![4]):0)||Number(String(portTransceiverLabel(d,p)).match(/\((\d+) Gb\/s\)/)?.[1])||CAGE_G[cage]||10;
 /* the generic SR / LR placeholder is whichever module fits the far end (A372): when the link runs below the cage rate, name the
    standard it actually runs (10GBASE-SR, or 1000BASE-SX / -LX) instead of the cage's 25GBASE-SR; a named part (opticPn) keeps its own */
 const gen=(op==='SR'||op==='LR')&&!(d as {opticPn?:Record<string,string>}).opticPn?.[p];
 if(gen&&st.state==='up'&&st.speed>0&&st.speed<sp*1000){if(st.speed<=1000){const x=op==='SR'?'SX':'LX';return style==='eos'||style==='junos'?`1000BASE-${x}`:style==='nxos'?`1000base-${x}`:style==='aruba'?`SFP1G${x}`:`1000Base${x}`;}sp=st.speed/1000;}
 const multi=sp>=40&&!twin;const lanes=lanesInName||(multi?(sp>=800?'8':'4'):'');
 const med=fam==='SRBD'?'SRBD':fam==='DAC'?`CR${sp>=40?(sp>=800?'8':'4'):''}`:fam==='AOC'?`AOC`:`${fam}${lanes}`;
 if(style==='eos')return `${sp}GBASE-${twin?'2x':''}${med}`;
 if(style==='aruba')return `${cage.replace('-','')}${med}`;
 if(style==='junos')return `${sp}GBASE-${med}`;
 if(cage.startsWith('SFP'))return fam==='DAC'?`SFP-H${sp}GB-CU1M`:`SFP-${sp}GBase-${med}`;
 return fam==='DAC'?`${cage}-${sp}G-CU1M`:`${cage==='OSFP'?'OSFP':cage==='QSFP-DD'?'QDD':'QSFP'}-${sp}G-${twin?'2':''}${med}`;}
export function typeCol(d:Device,p:string):string{const f=flavorOf(d);return xcvrType(d,p,f==='eos'?'eos':f==='nxos'?'nxos':'ios');}
export function showIntStatus(b:Board,d:Device):string{
 const n=extOf(d);
 const rows=ports(d).map(p=>{const st=portStat(b,d,p),c=n.ifaces?.[p];
  const status=st.state==='disabled'?'disabled':st.state==='up'?'connected':st.state==='off'?'notconnect':st.state==='down'?'notconnect':'notconnect';
  const pr=portProfile(d,p),vlan=d.kind!=='switch'||isL3Port(d,p)?'routed':pr.mode==='trunk'?'trunk':String(pr.vlan);
  const dup=c?.duplex&&c.duplex!=='auto'?c.duplex:st.state==='up'?'a-full':'auto';
  const sp=c?.speed&&c.speed!=='auto'?String(c.speed):st.state==='up'?`a-${flavorOf(d)==='eos'?(st.speed>=1000?st.speed/1000+'G':st.speed+'M'):st.speed>=10000?st.speed/1000+'G':st.speed}`:'auto'; /* AUDIT-2 A357: IOS prints a-100 / a-1000 / a-10G; EOS keeps a-1G / a-10G */
  return `${cliName(d,p).padEnd(12)} ${(c?.description??'').slice(0,18).padEnd(18)} ${status.padEnd(12)} ${vlan.padEnd(10)} ${dup.padEnd(6)} ${sp.padEnd(6)} ${typeCol(d,p)}`;});
 if(flavorOf(d)==='nxos')return ['','--------------------------------------------------------------------------------','Port          Name               Status    Vlan      Duplex  Speed   Type','--------------------------------------------------------------------------------',...rows].join('\n');
 /* EOS adds Flags and Encapsulation columns (AUDIT A372; Arista 7200S interface guide) — no flags / untagged on these ports */
 if(flavorOf(d)==='eos'){const hd=`${'Port'.padEnd(12)} ${'Name'.padEnd(18)} ${'Status'.padEnd(12)} ${'Vlan'.padEnd(10)} ${'Duplex'.padEnd(6)} ${'Speed'.padEnd(6)} ${'Type'.padEnd(16)} ${'Flags'.padEnd(5)} Encapsulation`;
  return ['',hd,...rows.map(r=>r.padEnd(hd.length-'Flags'.length-'Encapsulation'.length-2))].join('\n');}
 return ['','Port         Name               Status       Vlan       Duplex Speed  Type',...rows].join('\n');
}
export function showIntBriefNx(b:Board,d:Device):string{
 const rows=ports(d).map(p=>{const st=portStat(b,d,p),pr=portProfile(d,p),l3=isL3Port(d,p);
  const reason=st.state==='up'?'none':st.state==='disabled'?'Administratively down':'Link not connected';
  return `${cliName(d,p).replace('Ethernet','Eth').padEnd(13)} ${(l3?'--':pr.mode==='trunk'?'1':String(pr.vlan)).padEnd(6)} eth  ${(l3?'routed':pr.mode==='trunk'?'trunk':'access').padEnd(6)} ${(st.state==='up'?'up':'down').padEnd(6)} ${reason.padEnd(26)} ${st.state==='up'?(st.speed>=1000?st.speed/1000+'G':st.speed)+'(D)':'auto(D)'}  --`;});
 return ['','--------------------------------------------------------------------------------','Ethernet      VLAN    Type Mode   Status  Reason                   Speed     Port','Interface                                                                    Ch #','--------------------------------------------------------------------------------',...rows].join('\n');
}

/** the bridge's root, root path cost and message age, walked root port by root port (the BPDUs in a protocol-hellos capture
    carry the same numbers); falls back to the largest piece's root and the root port's own cost on a runtime without it */
const rootPath=(b:Board,d:Device,v:number,rt?:NetRuntime)=>(rt as {stpRootPath?:(b:Board,id:string,v:number)=>{cost:number;age:number;root:string}}|undefined)?.stpRootPath?.(b,d.id,v);
export function showSpanningTree(b:Board,d:Device,rt?:NetRuntime,only?:number):string{
 if(d.kind!=='switch')return "% Invalid input detected at '^' marker.\n% Tip: this is a router — spanning tree is only modeled on switches; real IOS-XE refuses this command on a router.";
 const n=extOf(d),mode=stpModeOf(d) /* one mode rule (net/stpMode) */,dis=new Set(((n.stp??{}) as {disabledVlans?:number[]}).disabledVlans??[]),vlans=[...vlanMembers(b,d,rt).keys()].filter(v=>(only===undefined||v===only)&&!dis.has(v));
 const res=rt?.stp(b);const out:string[]=[];
 if(only!==undefined&&!vlans.length)return `Spanning tree instance(s) for vlan ${only} does not exist.`;
 /* AUDIT-2 A373: EOS defaults to MSTP — one MST0 instance, "protocol mstp"; rapid-pvst prints "protocol rapid-pvst" ("ieee" is the IOS PVST+ label)
    (https://www.arista.com/en/um-eos/eos-spanning-tree-protocol) */
 /* any MST bridge (IOS `spanning-tree mode mst` too, not only EOS) prints one MST0 instance with the instance-0 priority and
    sys-id-ext 0, read from the lowest VLAN mapped to instance 0 — the same values its BPDUs carry (protocol hellos) */
 const eos=flavorOf(d)==='eos',eosMst=stpIsMst(d); /* the engine's MST rule (net/topology stpIsMst): one fact */
 const mstSeen=new Set<number>(),hasMstInsts=Object.keys((n as {mst?:{instances?:Record<string,unknown>}}).mst?.instances??{}).length>0;
 const ist=(v:number)=>stpPriority(d,v,undefined,b).inst,vlansOrd=eosMst?[...vlans].sort((x,y)=>ist(x)-ist(y)||x-y):vlans;
 for(const v of vlansOrd){
  const inst=eosMst?(eos&&!hasMstInsts?0:stpPriority(d,v,undefined,b).inst):v;
  if(eosMst&&mstSeen.has(inst))continue;
  const prio=(x:Device)=>eosMst?stpPriority(x,v,inst).prio+inst:stpPriority(x,v,undefined,b).prio+v; /* with the board, as the election (Junos RSTP-only in a VSTP VLAN) */
  const myP=prio(d),myMac=fmtMac(macFor(d.id,''),'cisco');
  const rp0=rootPath(b,d,v,rt),rootId=rp0?.root??res?.rootBridge[v]??d.id,root=at(b,rootId)??d;
  const portsHere=(res?.ports??[]).filter(r=>r.device===d.id&&r.vlan===v);
  const rows0=(portsHere.length?portsHere.map(r=>({p:r.port,role:r.role,state:r.state,cost:r.cost})):ports(d).filter(p=>linkUp(b,d,p)&&!isL3Port(d,p)&&(()=>{const pr=portProfile(d,p);return pr.mode==='access'?pr.vlan===v:pr.allowed.includes(v);})()).map(p=>({p,role:'designated' as const,state:'forwarding' as const,cost:4})));
  const rows=rows0.slice().sort((x,y)=>ports(d).indexOf(x.p)-ports(d).indexOf(y.p));
  if(!rows.length)continue;
  const rootPort=rows.find(r=>r.role==='root');
  if(eosMst)mstSeen.add(inst);
  out.push(eosMst?`MST${inst}`:`VLAN${String(v).padStart(4,'0')}`,`  Spanning tree enabled protocol ${eosMst?'mstp':eos&&mode==='rapid-pvst'?'rapid-pvst':mode==='rapid-pvst'?'rstp':'ieee'}`,
   `  Root ID    Priority    ${prio(root)}`,`             Address     ${fmtMac(macFor(root.id,''),'cisco')}`,
   ...(root.id===d.id?['             This bridge is the root']:[`             Cost        ${rp0?.cost??rootPort?.cost??4}`,`             Port        ${rootPort?ports(d).indexOf(rootPort.p)+1:1} (${rootPort?longIf(d,rootPort.p):''})`]),
   '             Hello Time   2 sec  Max Age 20 sec  Forward Delay 15 sec','',
   `  Bridge ID  Priority    ${myP}  (priority ${myP-inst} sys-id-ext ${inst})`,`             Address     ${myMac}`,'             Hello Time   2 sec  Max Age 20 sec  Forward Delay 15 sec','             Aging Time  300 sec','',
   'Interface           Role Sts Cost      Prio.Nbr Type','------------------- ---- --- --------- -------- --------------------------------',
   ...rows.map(r=>`${cliName(d,r.p).padEnd(19)} ${({root:'Root',designated:'Desg',alternate:'Altn',disabled:'Disb'} as Record<string,string>)[r.role]} ${({forwarding:'FWD',blocking:'BLK',learning:'LRN',disabled:'DIS'} as Record<string,string>)[r.state]} ${String(r.cost).padEnd(9)} 128.${ports(d).indexOf(r.p)+1}    P2p${n.ifaces?.[r.p]?.portfast?' Edge':''}`),'');
 }
 return out.length?out.join('\n'):'No spanning tree instance exists.';
}

/** the Port ID a neighbour advertises in CDP/LLDP: its interface name; an IP phone sends Port 1 (SW) / Port 2 (PC) */
const peerPortId=(x:Device,p:string)=>x.kind==='phone'?(p==='Cu2'?'Port 2':'Port 1'):longIf(x,p);
export function neighbors(b:Board,d:Device){
 return ports(d).map(p=>({p,st:portStat(b,d,p)})).filter(x=>x.st.neighbor).map(({p,st})=>{const nb=st.neighbor!,peer=at(b,nb.device)!;return {p,peer,peerPort:nb.port,model:pidOf(peer),cisco:/cisco|catalyst|nexus/i.test(nb.model)};});
}
const capOf=(x:Device)=>cdpCapabilityLetters(x); /* same capability list as the port card (net/portDetail) */
export function showCdp(b:Board,d:Device,detail=false):string{
 const ns=neighbors(b,d).filter(n=>n.cisco&&discoveryOn('cdp',d,n.p,n.peer,n.peerPort));
 if(detail)return ns.map(n=>[`-------------------------`,`Device ID: ${hostLabel(n.peer)}`,'Entry address(es): ',...(ipAny(n.peer)?[`  IP address: ${ipAny(n.peer)}`]:[]),`Platform: cisco ${n.model},  Capabilities: ${capOf(n.peer).replace(/ /g,' ')}`,`Interface: ${longIf(d,n.p)},  Port ID (outgoing port): ${peerPortId(n.peer,n.peerPort)}`,'Holdtime : 163 sec','','Version :','Cisco IOS Software, Version 17.9.4a','','advertisement version: 2','Native VLAN: 1','Duplex: full',''].join('\n')).join('\n')+(ns.length?'':'')+`\nTotal cdp entries displayed : ${ns.length}`;
 return ['Capability Codes: R - Router, T - Trans Bridge, B - Source Route Bridge','                  S - Switch, H - Host, I - IGMP, r - Repeater, P - Phone, ','                  D - Remote, C - CVTA, M - Two-port Mac Relay ','','Device ID        Local Intrfce     Holdtme    Capability  Platform  Port ID',
  ...ns.map(n=>`${hostLabel(n.peer)}\n                 ${cliName(d,n.p).padEnd(17)} 163        ${capOf(n.peer).padEnd(11)} ${n.model.slice(0,9).padEnd(9)} ${peerPortId(n.peer,n.peerPort)}`),'',`Total cdp entries displayed : ${ns.length}`].join('\n');
}
export const ipAny=(x:Device):string|undefined=>{const n=extOf(x);return n.host?.ip??n.lease?.ip??Object.values(n.svis??{}).find(s=>s.ip)?.ip??Object.values(n.ifaces??{}).find(s=>s.ip)?.ip;};
export function showLldp(b:Board,d:Device,detail=false):string{
 const ns=neighbors(b,d).filter(n=>discoveryOn('lldp',d,n.p,n.peer,n.peerPort));const cap=(x:Device)=>x.kind==='router'?'R':x.kind==='switch'?'B'+(extOf(x).ipRouting?',R':''):x.kind==='phone'?'B,T':x.kind==='ap'?'W':'S';
 if(detail)return ns.map(n=>['------------------------------------------------',`Local Intf: ${cliName(d,n.p)}`,`Chassis id: ${fmtMac(macFor(n.peer.id,''),'cisco')}`,`Port id: ${peerPortId(n.peer,n.peerPort)}`,`Port Description: ${peerPortId(n.peer,n.peerPort)}`,`System Name: ${hostLabel(n.peer)}`,'','System Description: ',`${n.model}`,'',`Time remaining: 101 seconds`,`System Capabilities: ${cap(n.peer)}`,`Enabled Capabilities: ${cap(n.peer)}`,'Management Addresses:',`    IP: ${ipAny(n.peer)??'not advertised'}`,'Auto Negotiation - supported, enabled',''].join('\n')).join('\n')+`\n\nTotal entries displayed: ${ns.length}`;
 return ['Capability codes:','    (R) Router, (B) Bridge, (T) Telephone, (C) DOCSIS Cable Device','    (W) WLAN Access Point, (P) Repeater, (S) Station, (O) Other','','Device ID           Local Intf     Hold-time  Capability      Port ID',
  ...ns.map(n=>`${hostLabel(n.peer).padEnd(19)} ${cliName(d,n.p).padEnd(14)} 120        ${cap(n.peer).padEnd(15)} ${peerPortId(n.peer,n.peerPort)}`),'',`Total entries displayed: ${ns.length}`].join('\n');
}

export function showVersion(b:Board,d:Device):string{
 const f=flavorOf(d),u=uptimeOf(d),pid=pidOf(d),h=hostLabel(d),fw=runningImage(d);
 if(f==='nxos')return ['Cisco Nexus Operating System (NX-OS) Software','TAC support: http://www.cisco.com/tac','','Software',`  BIOS: version ${fw?.rom??'05.47'}`,`  NXOS: version ${fw?.version??'10.3(4a)'} [${fw?.train??'Maintenance Release'}]`,`  NXOS image file is: bootflash:///${fw?.file??''}`,'','Hardware',`  cisco Nexus9000 ${pid} Chassis`,`  Intel(R) Xeon(R) CPU D-1526 @ 1.80GHz with 32803236 kB of memory.`,`  Processor Board ID ${serialOf(d,'FDO')}`,'',`  Device name: ${h}`,'  bootflash:   53298520 kB','',`Kernel uptime is ${u.days} day(s), ${u.h} hour(s), ${u.m} minute(s), 12 second(s)`,''].join('\n');
 if(f==='eos')return [`Arista ${pid}`,'Hardware version: 11.02',`Serial number: ${serialOf(d,'JPE')}`,`Hardware MAC address: ${fmtMac(macFor(d.id,''),'cisco')}`,'',`Software image version: ${fw?.version??'4.31.2F'}`,'Architecture: x86_64',`Internal build version: ${fw?.version??'4.31.2F'}-35442176.${(fw?.version??'4312F').replace(/\./g,'')}`,`Uptime: ${u.days} days, ${u.h} hours and ${u.m} minutes`,'Total memory: 32603456 kB',''].join('\n');
 const isSw=d.kind==='switch',nPorts=ports(d).length;
 return [`Cisco IOS XE Software, Version ${fw?.version??'17.12.04'}`,`Cisco IOS Software [${fw?.codename??'Dublin'}], ${fw?.platform??(isSw?'Catalyst L3 Switch Software (CAT9K_IOSXE)':'c8000be Software (X86_64_LINUX_IOSD-UNIVERSALK9-M)')}, Version ${shortVer(fw?.version??'17.12.04')}, RELEASE SOFTWARE (fc5)`,'Technical Support: http://www.cisco.com/techsupport','Copyright (c) 1986-2023 by Cisco Systems, Inc.','Compiled Fri 20-Oct-23 10:44 by mcpre','','',
  'ROM: IOS-XE ROMMON',`BOOTLDR: System Bootstrap, Version ${(fw?.rom??'17.12.1r').replace(/\[.*$/,'')}, RELEASE SOFTWARE (P)`,'',`${h} uptime is ${u.text}`,'Uptime for this control processor is '+u.text,'System returned to ROM by Reload Command','System image file is "flash:packages.conf"','Last reload reason: Reload Command','',
  `cisco ${pid} (X86) processor with 1338934K/6147K bytes of memory.`,`Processor board ID ${serialOf(d)}`,`${nPorts} Ethernet interfaces`,'2048K bytes of non-volatile configuration memory.','8388608K bytes of physical memory.','',`Base Ethernet MAC Address          : ${fmtMac(macFor(d.id,''),'colon')}`,`Model Number                       : ${pid}`,`System Serial Number               : ${serialOf(d)}`,'',
  ...(isSw?['Switch Ports Model              SW Version        SW Image              Mode   ','------ ----- -----              ----------        ----------            ----   ',`*    1 ${String(nPorts).padEnd(5)} ${pid.padEnd(18)} ${fw?.version??'17.12.04'}         CAT9K_IOSXE           INSTALL`,'']:[]),
  `Configuration register is 0x102`].join('\n');
}
export function showInventory(b:Board,d:Device):string{
 if(specFor(d))return showInventoryLines(b,d,p=>longIf(d,p)).join('\n');
 const pid=pidOf(d),out=[`NAME: "${d.kind==='switch'?'Switch 1':'Chassis'}", DESCR: "${pid} chassis"`,`PID: ${pid.padEnd(18)}, VID: V02  , SN: ${serialOf(d)}`,''];
 if(hasDualPsu(d.kind))psuPair(d).forEach((ok,i)=>{if(ok)out.push(`NAME: "Power Supply ${'AB'[i]}", DESCR: "${d.kind==='switch'?'Switch 1 - Power Supply '+'AB'[i]:'Power Supply Module '+i}"`,`PID: ${d.kind==='switch'?'PWR-C1-715WAC-P':'PWR-CH1-750WACR'}   , VID: V01  , SN: ${serialOf({...d,id:d.id+'psu'+i},'DCB')}`,'');});
 for(const p of ports(d))if(portMedium(d,p)==='fiber'){const o=portOptic(d,p);if(o==='empty')continue;const so=seatedOptic(d,p);out.push(`NAME: "${longIf(d,p)}", DESCR: "${so?so.descr:portTransceiverLabel(d,p)}"`,`PID: ${so?so.pn.padEnd(18):(o==='DAC'?'SFP-H25G-CU1M':o==='LR'?'SFP-10G-LR':'SFP-10G-SR')+'      '} , VID: V02  , SN: ${so?so.serial:serialOf({...d,id:d.id+p},'AVD')}`,'');}
 return out.join('\n');
}
export function showEnvironment(b:Board,d:Device):string{
 const [p1,p2]=psuPair(d),hl=deviceHealth(b,d);
 if(!hasDualPsu(d.kind))return 'Single integrated supply: OK\nPassive / internal cooling nominal';
 return [`Switch   FAN     Speed   State   Airflow direction`,'---------------------------------------------------',...[1,2,3].map(i=>`  1      ${i}     ${d.pulledFan===i?'    0':'14240'}   ${d.pulledFan===i?'NOT PRESENT':'OK'}     Front to Back`),'FAN PS-1 is '+(p1?'OK':'NOT PRESENT'),'FAN PS-2 is '+(p2?'OK':'NOT PRESENT'),
  `Switch 1: SYSTEM TEMPERATURE is ${d.pulledFan?'YELLOW':'OK'}`,`Inlet Temperature Value: ${d.pulledFan?39:24} Degree Celsius`,`Hotspot Temperature Value: ${hl.temp} Degree Celsius`,'',
  'SW  PID                 Serial#     Status           Sys Pwr  PoE Pwr  Watts','--  ------------------  ----------  ---------------  -------  -------  -----',
  ...[p1,p2].map((ok,i)=>`1${'AB'[i]}  ${ok?'PWR-C1-715WAC-P   ':'Not Present       '}  ${ok?serialOf({...d,id:d.id+'psu'+i},'DCB'):'          '}  ${ok?'OK             ':'Not Present    '}  ${ok?'Good   ':'       '}  ${ok?'Good   ':'       '}  ${ok?715:''}`),
  ...(!p1||!p2?['','%PLATFORM_PM-6-MODULE_REMOVED: power supply redundancy lost (simulated)']:[])].join('\n');
}
export function wildOk(w:string){return isIp(w)&&maskToWild(n2ip(0xffffffff-ip2n(w)))===w;}
export {cableOn,carrier};
export type {NetExt};

export function routeDetail(b:Board,d:Device,rt:NetRuntime|undefined,ip:string):string{
 const rs=(rt?rt.routes(b,d.id):computeRoutes(b,d)).filter(r=>inSubnet(ip,r.prefix,r.mask)).sort((x,y)=>mask2len(y.mask)-mask2len(x.mask));
 const r=rs[0];if(!r)return '% Network not in table';
 const src:Record<string,string>={C:'"connected"',L:'"connected"',S:'"static"','S*':'"static"',O:`"ospf ${extOf(d).ospf?.pid??1}"`,B:'"bgp"'};
 return [`Routing entry for ${r.prefix}/${mask2len(r.mask)}`,`  Known via ${src[r.code]}, distance ${r.ad}, metric ${r.metric}${r.code==='S*'?', candidate default path':''}`,'  Routing Descriptor Blocks:',`  * ${r.nextHop??`directly connected, via ${ifDisplay(d,r.iface??'')}`}${r.nextHop&&r.iface?`, via ${ifDisplay(d,r.iface)}`:''}`,`      Route metric is ${r.metric}, traffic share count is 1`].join('\n');
}
const ospfIfs=(d:Device)=>{const n=extOf(d),o=n.ospf;if(!o)return [];const out:{key:string;ip:string;mask:string;area:number;cost:number}[]=[];
 const oaNum=(raw:unknown):number|undefined=>typeof raw==='number'?raw:raw&&typeof raw==='object'&&'area' in raw?Number((raw as {area:number}).area):undefined;
 const cands:[string,string|undefined,string|undefined,number|undefined,unknown][]=[
  ...ports(d).map(p=>[p,n.ifaces?.[p]?.ip,n.ifaces?.[p]?.mask,n.ifaces?.[p]?.ospfCost,n.ifaces?.[p]?.ospfArea] as [string,string|undefined,string|undefined,number|undefined,unknown]),
  ...Object.entries(n.svis??{}).map(([v,x])=>[`Vlan${v}`,x.ip,x.mask,undefined,(x as {ospfArea?:unknown}).ospfArea] as [string,string|undefined,string|undefined,number|undefined,unknown]),
  ...Object.entries(n.loopbacks??{}).map(([k,x])=>[`Loopback${k}`,x.ip,x.mask,1,(x as {ospfArea?:unknown}).ospfArea] as [string,string|undefined,string|undefined,number|undefined,unknown]),
 ];
 for(const [key,ip,mask,cost,rawOa] of cands){if(!ip||!mask)continue;const ifArea=oaNum(rawOa);if(ifArea!==undefined){out.push({key,ip,mask,area:ifArea,cost:cost??1});continue;}const nw=o.networks.find(x=>{const m=n2ip(0xffffffff-ip2n(x.wildcard));return netOf(ip,m)===netOf(x.net,m);});if(nw)out.push({key,ip,mask,area:nw.area,cost:cost??1});}
 return out;};
export function ospfIfBrief(b:Board,d:Device):string{const o=extOf(d).ospf;if(!o)return '';
 return ['Interface    PID   Area            IP Address/Mask    Cost  State Nbrs F/C',...ospfIfs(d).map(x=>`${ifDisplay(d,x.key,false).padEnd(12)} ${String(o.pid).padEnd(5)} ${String(x.area).padEnd(15)} ${`${x.ip}/${mask2len(x.mask)}`.padEnd(18)} ${String(x.cost).padEnd(5)} ${(/^Loopback/.test(x.key)?'LOOP':o.passive?.includes(x.key)?'DR':'DR').padEnd(5)} 0/0`)].join('\n');}
export function ospfDatabase(b:Board,d:Device,rt?:NetRuntime):string{const o=extOf(d).ospf;if(!o)return '';
 const rid=(x:Device)=>extOf(x).ospf?.routerId??[...Object.values(extOf(x).loopbacks??{}).map(l=>l.ip),...Object.values(extOf(x).ifaces??{}).map(i=>i.ip)].filter((v):v is string=>Boolean(v)).sort((p,q)=>ip2n(q)-ip2n(p))[0]??'0.0.0.0';
 const me=rid(d),nbr=(rt?.ospfNeighbors(b,d.id)??[]).map(x=>x.routerId);const areas=[...new Set([...o.networks.map(x=>x.area),...ospfIfs(d).map(x=>x.area)])];
 const routers=[me,...nbr.filter(x=>x!==me)];
 return [`
            OSPF Router with ID (${me}) (Process ID ${o.pid})`,...areas.flatMap(a=>['',`		Router Link States (Area ${a})`,'','Link ID         ADV Router      Age         Seq#       Checksum Link count',...routers.map(r=>`${r.padEnd(15)} ${r.padEnd(15)} ${String(100+hash(r)%1500).padEnd(11)} 0x8000000${hash(r)%9+1} 0x00${(hash(r+'c')%0xffff).toString(16).toUpperCase().padStart(4,'0')}   ${r===me?ospfIfs(d).filter(x=>x.area===a).length:1}`)])].join('\n');}
export function stpRoot(b:Board,d:Device,rt?:NetRuntime):string{const res=rt?.stp(b);
 const rows=[...vlanMembers(b,d,rt).keys()].map(v=>{const w=rootPath(b,d,v,rt),rootId=w?.root??res?.rootBridge[v]??d.id,root=at(b,rootId)??d,sp=stpPriority(root,v,undefined,b),pr=sp.prio+sp.inst; /* sys-id-ext = MST instance on an MST bridge, VLAN in PVST (the engine's election; checker N5) */const rp=(res?.ports??[]).find(x=>x.device===d.id&&x.vlan===v&&x.role==='root');
  return `VLAN${String(v).padStart(4,'0')}         ${String(pr).padStart(5)} ${fmtMac(macFor(root.id,''),'cisco')}  ${String(w?.cost??rp?.cost??0).padStart(9)}    2   20  15  ${rp?cliName(d,rp.port):''}`;});
 return ['                                        Root    Hello Max Fwd','Vlan                   Root ID          Cost    Time  Age Dly  Root Port','---------------- -------------------- --------- ----- --- ---  ------------',...rows].join('\n');}
export function stpSummary(b:Board,d:Device):string{const n=extOf(d),mode=stpModeName(d);const vs=[...vlanMembers(b,d)];
 const pf=ports(d).filter(p=>n.ifaces?.[p]?.portfast).length,bg=ports(d).filter(p=>n.ifaces?.[p]?.bpduguard).length;
 return [`Switch is in ${mode} mode`,`Root bridge for: ${vs.map(([v])=>`VLAN${String(v).padStart(4,'0')}`).join(', ')||'none'}`,'Extended system ID                      is enabled',`Portfast Default                        is disabled`,`Portfast Edge BPDU Guard Default        is disabled`,`Portfast ports configured               : ${pf}`,`BPDU Guard ports configured             : ${bg}`,'Loopguard Default                       is disabled','EtherChannel misconfig guard            is enabled','UplinkFast                              is disabled','BackboneFast                            is disabled','Pathcost method used                    is short','','Name                   Blocking Listening Learning Forwarding STP Active','---------------------- -------- --------- -------- ---------- ----------',...vs.map(([v,ps])=>`VLAN${String(v).padStart(4,'0')}                      0         0        0 ${String(ps.length).padStart(10)} ${String(ps.length).padStart(10)}`)].join('\n');}

/** IOS routers ship with interfaces shut: an unconfigured, uncabled router port reads administratively down until `no shutdown`. */
export function routerIdle(b:Board,d:Device,p:string):boolean{if(d.kind!=='router'||flavorOf(d)!=='ios')return false;const c=extOf(d).ifaces?.[p] as {ip?:string;noShut?:boolean;sub?:object}|undefined;return !c?.ip&&!c?.noShut&&!c?.sub&&!cableOn(b,d.id,p);}
export function transceiverTable(b:Board,d:Device):string|undefined{
 const rows=ports(d).filter(p=>d.optics?.[p]||cableOn(b,d.id,p)).map(p=>({p,st:portStat(b,d,p)})).filter(x=>x.st.dom);
 if(!rows.length)return;
 return ['If device is externally calibrated, only calibrated values are printed.','++ : high alarm, +  : high warning, -  : low warning, -- : low alarm.','NA or N/A: not applicable, Tx: transmit, Rx: receive.','mA: milliamperes, dBm: decibels (milliwatts).','','                                           Optical   Optical','            Temperature  Voltage  Current   Tx Power  Rx Power','Port        (Celsius)    (Volts)  (mA)      (dBm)     (dBm)','---------   -----------  -------  --------  --------  --------',
  ...rows.map(({p,st})=>{const D=st.dom!,rx=D.rx<=-30?-40:D.rx,fl=(v:number)=>v<=D.lowAlarm?' --':v<D.lowWarn?' -':v>D.highWarn?' +':'';return `${cliName(d,p).padEnd(11)} ${D.temp.toFixed(1).padStart(8)}     ${D.volt.toFixed(2).padStart(7)}  ${D.bias.toFixed(1).padStart(8)}  ${(D.tx.toFixed(1)+fl(D.tx)).padStart(8)}  ${(rx.toFixed(1)+fl(rx)).padStart(8)}`;})].join('\n');
}
/** One spanning-tree instance the way single-instance switches report it (Junos RSTP, AOS-CX MSTP CIST): the engine's roles
    for the lowest VLAN this switch carries. Used by Junos `show spanning-tree bridge|interface` and AOS-CX `show spanning-tree`. */
export function stpInstance(b:Board,d:Device,rt?:NetRuntime){const res=rt?.stp(b);const mine=new Set((res?.ports??[]).filter(r=>r.device===d.id).map(r=>r.vlan));const v=[...vlanMembers(b,d,rt).keys()].find(x=>mine.has(x))??[...mine].sort((x,y)=>x-y)[0]??1; /* the lowest VLAN the engine ran STP on for this switch */const prio=(x:Device)=>stpPriority(x,v,undefined,b).prio; /* per-VLAN (PVST) or MST priority, as the engine elects (checker F4) */
 const w=rootPath(b,d,v,rt),root=at(b,w?.root??res?.rootBridge[v]??d.id)??d;const rows=(res?.ports??[]).filter(r=>r.device===d.id&&r.vlan===v).sort((x,y)=>ports(d).indexOf(x.port)-ports(d).indexOf(y.port));
 return {vlan:v,root,rootPrio:prio(root),myPrio:prio(d),rootPort:rows.find(r=>r.role==='root'),rootCost:w?.cost??rows.find(r=>r.role==='root')?.cost??0,msgAge:w?.age??(root.id===d.id?0:1),rows,mac:(x:Device)=>fmtMac(macFor(x.id,''))};}
